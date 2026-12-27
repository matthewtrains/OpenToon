// vurecomp.js <elf> <programs.txt> <out.cpp>
// Static recompiler for VU1 microprograms. Finds the MPG uploads stored in the executable and turns the programs
// listed in programs.txt ("<elf address> <entry> <entry>...", hex; "auto" adds the places that look like entry points) into C++ with SSE intrinsics.
// The timing rules (stalls, flag and Q latency, branch reads) follow VU1Interpreter, which stays the reference:
// all of it is worked out here, so the generated code only does the arithmetic.
'use strict';
const fs = require('fs');
const [, , elfPath, listPath, outPath] = process.argv;
const elf = fs.readFileSync(elfPath);

// ---- executable: address map and MPG uploads
const loads = [];
for (let k = 0, ph = elf.readUInt32LE(28); k < elf.readUInt16LE(44); k++) {
  const o = ph + k * 32;
  if (elf.readUInt32LE(o) === 1) loads.push({ off: elf.readUInt32LE(o + 4), va: elf.readUInt32LE(o + 8), size: elf.readUInt32LE(o + 16) });
}
const toFile = va => { const l = loads.find(l => va >= l.va && va < l.va + l.size); if (!l) throw Error('address outside the executable: ' + va.toString(16)); return va - l.va + l.off; };
function uploadAt(va) { // consecutive MPG chunks starting with the payload at va
  let p = toFile(va), v = elf.readUInt32LE(p - 4);
  if (v >>> 24 !== 0x4A) throw Error('no MPG before ' + va.toString(16));
  const image = Buffer.alloc(16384), start = (v & 0xffff) * 8; let at = start;
  for (;;) {
    const n = ((v >>> 16) & 255) || 256;
    elf.copy(image, at, p, p + n * 8); at += n * 8; p += n * 8;
    let q = p, found = false;
    for (; q < p + 64; q += 4) { v = elf.readUInt32LE(q); if (v >>> 24 === 0x4A && (v & 0xffff) * 8 === at) { found = true; break; } }
    if (!found) return { image, start, end: at };
    p = q + 4;
  }
}

// ---- decoding (mirrors VU1Interpreter::decodeUpperUsage / decodeLowerUsage)
const hex = (n, w = 0) => n.toString(16).padStart(w, '0');
const lane = c => 8 >> c;                 // component index -> dest bit
const lanesOf = m => [0, 1, 2, 3].filter(c => m & lane(c));
const blendMask = d => lanesOf(d).reduce((m, c) => m | 1 << c, 0);
const PRODUCT_SUM = new Set([0x21, 0x23, 0x25, 0x27, 0x29, 0x2d]);
class Unsupported extends Error {}
function decodeUpper(u) {
  const op = u & 63, d = { raw: u, dest: (u >>> 21) & 15, ft: (u >>> 16) & 31, fs: (u >>> 11) & 31, fd: (u >>> 6) & 31, reads: [], accRead: 0, accWrite: 0, write: null, kind: 'nop' };
  const f = op < 0x3c ? op : (u & 3) | ((u >>> 4) & 0x7c), special = op >= 0x3c;
  if (special && (f === 0x2f || f === 0x30)) return d;
  if (special && f === 0x1f) return Object.assign(d, { kind: 'clip', reads: [[d.fs, 14], [d.ft, 1]] });
  if (special && (f >= 0x10 && f <= 0x17 || f === 0x1d))
    return Object.assign(d, { kind: f === 0x1d ? 'abs' : f < 0x14 ? 'itof' : 'ftoi', shift: [0, 4, 12, 15][f & 3], reads: [[d.fs, d.dest]], write: [d.ft, d.dest] });
  if (!special && op >= 0x30) throw new Unsupported('upper ' + hex(u));
  if (special && (f > 0x2e || f === 0x2b)) throw new Unsupported('upper ' + hex(u));
  const maxmin = !special && (f >= 0x10 && f <= 0x17 || f === 0x1d || f === 0x1f || f === 0x2b || f === 0x2f);
  if (maxmin) { d.kind = f >= 0x14 && f <= 0x17 || f === 0x1f || f === 0x2f ? 'mini' : 'max'; }
  else if (f === 0x2e) d.kind = special ? 'opmula' : 'opmsub';
  else {
    const k = f < 0x20 ? ['add', 'sub', 'madd', 'msub', '', '', 'mul', 'mul'][f >> 2] : ['add', 'madd', 'add', 'madd', 'sub', 'msub', 'sub', 'msub', 'add', 'madd', 'mul', '', 'sub', 'msub'][f & 15];
    if (!k) throw new Unsupported('upper ' + hex(u));
    d.kind = k;
  }
  d.fmac = !maxmin;
  // second operand: broadcast, Q, I or the full register
  d.src = f < 0x1c && !(f >= 0x1c) ? 'bc' : f === 0x1c ? 'q' : f <= 0x1f ? 'i' : f < 0x28 ? (f & 2 ? 'i' : 'q') : 'vt';
  d.bc = f & 3;
  d.reads.push([d.fs, f === 0x2e && special ? d.dest : d.dest]);
  if (d.src === 'bc') d.reads.push([d.ft, lane(d.bc)]);
  if (d.src === 'vt') d.reads.push([d.ft, f === 0x2e ? 14 : d.dest]);
  if (d.kind === 'madd' || d.kind === 'msub' || d.kind === 'opmsub') d.accRead = d.dest;
  if (special) d.accWrite = d.dest; else d.write = [d.fd, d.dest];
  return d;
}
function decodeLower(l) {
  const d = { raw: l, kind: 'nop', dest: (l >>> 21) & 15, vt: (l >>> 16) & 31, vs: (l >>> 11) & 31, it: (l >>> 16) & 15, is: (l >>> 11) & 15, id: (l >>> 6) & 15, imm: ((l & 0x7ff) << 21) >> 21, reads: [], viRead: [], viWrite: 0, viLat: 1, write: null, delay: false };
  const S = o => Object.assign(d, o);
  if (l === 0 || l === 0x8000033c) return d;
  const op = l >>> 25;
  switch (op) {
    case 0x00: return S({ kind: 'lq', viRead: [d.is], write: [d.vt, d.dest] });
    case 0x01: return S({ kind: 'sq', viRead: [d.it], reads: [[d.vs, d.dest]] });
    case 0x04: return S({ kind: 'ilw', viRead: [d.is], viWrite: d.it, viLat: 4 });
    case 0x05: return S({ kind: 'isw', viRead: [d.is, d.it] });
    case 0x08: case 0x09: return S({ kind: 'iaddiu', viRead: [d.is], viWrite: d.it, delay: true, imm: ((l & 0x7ff) | ((l >>> 10) & 0x7800)) * (op === 9 ? -1 : 1) });
    case 0x10: case 0x12: case 0x13: return S({ kind: 'fcread', viWrite: 1, how: op, imm: l & 0xffffff });
    case 0x11: return S({ kind: 'fcset', imm: l & 0xffffff });
    case 0x18: case 0x1a: case 0x1b: return S({ kind: 'fmread', viRead: [d.is], viWrite: d.it, how: op });
    case 0x1c: return S({ kind: 'fcget', viWrite: d.it });
    case 0x20: return S({ kind: 'b', branch: true });
    case 0x21: return S({ kind: 'bal', branch: true, viWrite: d.it });
    case 0x24: return S({ kind: 'jr', branch: true, viRead: [d.is] });
    case 0x25: return S({ kind: 'jalr', branch: true, viRead: [d.is], viWrite: d.it });
    case 0x28: case 0x29: return S({ kind: 'ib', branch: true, viRead: [d.is, d.it], cmp: op === 0x28 ? '==' : '!=' });
    case 0x2c: case 0x2d: case 0x2e: case 0x2f: return S({ kind: 'ibz', branch: true, viRead: [d.is], cmp: ['<', '>', '<=', '>='][op & 3] });
    case 0x40: break;
    default: throw new Unsupported('lower ' + hex(l));
  }
  const f = l & 63, g = (l & 3) | ((l >>> 4) & 0x7c), fsf = (l >>> 21) & 3, ftf = (l >>> 23) & 3;
  if (f < 0x3c) {
    if (f === 0x32) return S({ kind: 'iaddiu', viRead: [d.is], viWrite: d.it, delay: true, imm: (((l >>> 6) & 31) << 27) >> 27 });
    const o = { 0x30: '+', 0x31: '-', 0x34: '&', 0x35: '|' }[f];
    if (!o) throw new Unsupported('lower ' + hex(l));
    return S({ kind: 'ialu', op: o, viRead: [d.is, d.it], viWrite: d.id, delay: true });
  }
  switch (g) {
    case 0x30: return S({ kind: 'move', reads: [[d.vs, d.dest]], write: [d.vt, d.dest] });
    case 0x31: return S({ kind: 'mr32', reads: [[d.vs, 15]], write: [d.vt, d.dest] });
    case 0x34: case 0x36: return S({ kind: g === 0x34 ? 'lqi' : 'lqd', viRead: [d.is], viWrite: d.is, write: [d.vt, d.dest], delay: true });
    case 0x35: case 0x37: return S({ kind: g === 0x35 ? 'sqi' : 'sqd', viRead: [d.it], viWrite: d.it, reads: [[d.vs, d.dest]], delay: true });
    case 0x38: case 0x3a: return S({ kind: g === 0x38 ? 'div' : 'rsqrt', fdiv: g === 0x38 ? 7 : 13, fsf, ftf, reads: [[d.vs, lane(fsf)], [d.vt, lane(ftf)]] });
    case 0x39: return S({ kind: 'sqrt', fdiv: 7, ftf, reads: [[d.vt, lane(ftf)]] });
    case 0x3b: return S({ kind: 'waitq' });
    case 0x3c: return S({ kind: 'mtir', fsf, reads: [[d.vs, lane(fsf)]], viWrite: d.it, delay: true });
    case 0x3d: return S({ kind: 'mfir', viRead: [d.is], write: [d.vt, d.dest] });
    case 0x3e: return S({ kind: 'ilwr', viRead: [d.is], viWrite: d.it, viLat: 4 });
    case 0x3f: return S({ kind: 'iswr', viRead: [d.is, d.it] });
    case 0x64: return S({ kind: 'mfp', write: [d.vt, d.dest] });
    case 0x70: case 0x71: case 0x72: case 0x73: return S({ kind: 'efu', efu: [11, 18, 18, 24][g & 3], fn: ['vuEsadd', 'vuErsadd', 'vuEleng', 'vuErleng'][g & 3], reads: [[d.vs, 14]] });
    case 0x7b: return S({ kind: 'waitp' });
    case 0x68: case 0x69: return S({ kind: g === 0x68 ? 'xtop' : 'xitop', viWrite: d.it });
    case 0x6c: return S({ kind: 'xgkick', viRead: [d.is] });
    default: throw new Unsupported('lower ' + hex(l)); // the rest of the EFU, the R register and status flags have not been needed yet
  }
}

// Code addresses a jump register is loaded with ("iaddiu vi15, vi0, n"), for returns that no BAL sets up.
function linkConstants(code) {
  const { image, start, end } = code, regs = new Set(), found = new Map();
  const op = pc => image.readUInt32LE(pc + 4) >>> 31 ? -1 : image.readUInt32LE(pc) >>> 25;
  for (let pc = start; pc < end; pc += 8) if (op(pc) === 0x24 || op(pc) === 0x25) regs.add((image.readUInt32LE(pc) >>> 11) & 15);
  for (let pc = start; pc < end; pc += 8) {
    const l = image.readUInt32LE(pc), it = (l >>> 16) & 15, to = ((l & 0x7ff) | ((l >>> 10) & 0x7800)) * 8;
    if (op(pc) !== 8 || (l >>> 11) & 15 || !regs.has(it) || to <= start || to >= end) continue;
    try { new Program(code, to, '', true); } catch (e) { if (e instanceof Unsupported) continue; throw e; } // a number, not an address
    if (!found.has(it)) found.set(it, new Set());
    found.get(it).add(to);
  }
  return found;
}
// Programs start at the beginning, and behind code that ends or jumps away where no branch leads.
function likelyEntries(code) {
  const { image, start, end } = code, targets = new Set(), after = [start];
  if ([0x800006bd, 0x800006bc].includes((image.readUInt32LE(start) & 0xfe0007ff) >>> 0)) after.push(start + 8); // a caller that has the buffer address skips the XTOP or XITOP
  for (let pc = start; pc < end; pc += 8) {
    const l = image.readUInt32LE(pc), u = image.readUInt32LE(pc + 4), op = u >>> 31 ? -1 : l >>> 25;
    if (op >= 0x20 && op <= 0x2f && op !== 0x24 && op !== 0x25) targets.add((pc + 8 + (((l & 0x7ff) << 21) >> 21) * 8) & 0x3fff);
    if (op === 0x20 || op === 0x24 || u & 0x40000000) after.push(pc + 16);
  }
  return after.filter(pc => pc < end && !targets.has(pc));
}

// ---- one program: blocks are keyed by address and by what is still in flight when they start
class Program {
  constructor(code, entry, name, trial = false) {
    Object.assign(this, { code, entry, name });
    this.pairs = new Map(); this.leaders = new Set([entry]); this.links = new Map(); this.blocks = new Map(); this.order = [];
    this.scan();
    if (trial) return;
    const empty = { vf: {}, vi: {}, acc: {}, mac: [], p: [], clip: [], q: 0, delay: 0, last: 0 };
    const queue = [this.block(entry, empty)];
    while (queue.length) {
      const b = queue.pop();
      if (b.done) continue;
      b.done = true; this.order.push(b);
      this.walk(b, null);
      for (const s of b.next) if (!s.done) queue.push(s);
      if (this.blocks.size > 20000) throw new Unsupported('too many blocks');
    }
    // lanes known to hold ordinary numbers (exponent below 255) on every path into a block
    for (const b of this.order) b.known = b === this.order[0] ? new Uint8Array(33) : new Uint8Array(33).fill(15);
    for (let changed = true; changed;) {
      changed = false;
      for (const b of this.order) {
        const out = this.walk(b, null);
        for (const s of b.next) for (let r = 0; r < 33; r++) { const v = s.known[r] & out[r]; if (v !== s.known[r]) { s.known[r] = v; changed = true; } }
      }
    }
  }
  pair(pc) {
    let p = this.pairs.get(pc);
    if (!p) {
      if (pc < this.code.start || pc >= this.code.end) throw new Unsupported('leaves the program at ' + hex(pc));
      const l = this.code.image.readUInt32LE(pc), u = this.code.image.readUInt32LE(pc + 4);
      p = { pc, e: !!(u & 0x40000000), i: u >>> 31, imm: l, dt: (u >>> 27) & 3, u: decodeUpper(u), l: u >>> 31 ? decodeLower(0) : decodeLower(l) };
      if (p.dt) throw new Unsupported('D or T bit');
      this.pairs.set(pc, p);
    }
    return p;
  }
  targets(p) { return p.l.kind === 'jr' || p.l.kind === 'jalr' ? [...new Set([...(this.links.get(p.l.is) || []), ...((this.code.links || new Map()).get(p.l.is) || [])])] : [(p.pc + 8 + p.l.imm * 8) & 0x3fff]; }
  scan() { // reachable pairs, branch targets and return addresses; repeated because returns add targets
    for (let before = -1; before !== this.leaders.size + this.pairs.size;) {
      before = this.leaders.size + this.pairs.size;
      const seen = new Set(), queue = [...this.leaders];
      while (queue.length) {
        for (let pc = queue.pop(); !seen.has(pc); pc += 8) {
          seen.add(pc);
          const p = this.pair(pc);
          if (p.e) { const s = this.pair(pc + 8); if (p.l.branch || s.l.branch) throw new Unsupported('branch at the end bit'); seen.add(pc + 8); break; }
          if (!p.l.branch) continue;
          const slot = this.pair(pc + 8);
          if (slot.l.branch || slot.e) throw new Unsupported('branch or end bit in a delay slot');
          if ((p.l.kind === 'bal' || p.l.kind === 'jalr') && p.l.viWrite) { if (!this.links.has(p.l.viWrite)) this.links.set(p.l.viWrite, new Set()); this.links.get(p.l.viWrite).add(pc + 16); this.leaders.add(pc + 16); queue.push(pc + 16); }
          for (const t of this.targets(p)) { this.leaders.add(t); queue.push(t); }
          if (p.l.kind === 'ib' || p.l.kind === 'ibz') { this.leaders.add(pc + 16); queue.push(pc + 16); }
          break;
        }
      }
    }
  }
  block(pc, state) {
    const key = hex(pc) + JSON.stringify(state);
    let b = this.blocks.get(key);
    if (!b) { b = { pc, state, id: this.blocks.size, next: [] }; this.blocks.set(key, b); }
    return b;
  }
  // Follows a block with exact timing. Fills b.next, or with out also writes its C++.
  walk(b, out) {
    const st = b.state, known = b.known ? Uint8Array.from(b.known) : new Uint8Array(33); known[0] = 15;
    const vfReady = Object.assign({}, st.vf), viReady = Object.assign({}, st.vi), accReady = Object.assign({}, st.acc); // absolute, block starts at 0
    let mac = 'mac', macQ = st.mac.map(r => [r, 'mp' + r]), clip = 'clip', clipQ = st.clip.map(r => [r, 'cp' + r]), clipWork = 'clipw';
    let P = 'P', pQ = st.p.map((r, i) => [r, 'Pp' + i]); let q = 'Q', qp = st.q ? [st.q, 'Qp'] : null, last = st.last, delay = st.delay ? [st.delay, 'viold'] : null, imm = 'I';
    let t = 0, tmp = 0, cond = null, branch = null; const emit = s => out && out.push('    ' + s);
    const next = []; const norm = (e, r, lanes) => (known[r] & lanes) === lanes ? e : `vuN(${e})`;
    const commit = () => {
      while (macQ.length && macQ[0][0] <= t) mac = macQ.shift()[1];
      while (clipQ.length && clipQ[0][0] <= t) clip = clipQ.shift()[1];
      if (qp && qp[0] <= t) { q = qp[1]; qp = null; }
      while (pQ.length && pQ[0][0] <= t) P = pQ.shift()[1];
    };
    const finish = () => { // moves what is in flight into the variables the next block expects
      const moves = [], rel = (o, keep) => { const r = {}; for (const k of Object.keys(o).sort()) if (o[k] > t && keep) r[k] = o[k] - t; return r; };
      commit();
      const set = (v, e) => { if (v !== e) moves.push([v, e]); };
      set('mac', mac); for (const [r, n] of macQ) set('mp' + (r - t), n);
      set('clip', clip); for (const [r, n] of clipQ) set('cp' + (r - t), n); set('clipw', clipWork);
      set('Q', q); if (qp) set('Qp', qp[1]); set('P', P); pQ.forEach(([, n], i) => set('Pp' + i, n)); if (delay) set('viold', delay[1]); set('I', imm);
      if (moves.length === 1) emit(`${moves[0][0]} = ${moves[0][1]};`);
      else if (moves.length) emit('{ ' + moves.map(([v, e], i) => `const auto s${i} = ${e}; `).join('') + moves.map(([v], i) => `${v} = s${i};`).join(' ') + ' }');
      if (t) emit(`cyc += ${t};`);
      return { vf: rel(vfReady, 1), vi: rel(viReady, 1), acc: rel(accReady, 1), mac: macQ.map(m => m[0] - t), p: pQ.map(m => m[0] - t), clip: clipQ.map(m => m[0] - t), q: qp ? qp[0] - t : 0, delay: delay ? delay[0] : 0, last: Math.max(0, last - t) };
    };
    let ending = false;
    for (let pc = b.pc; ; pc += 8) {
      if (pc !== b.pc && this.leaders.has(pc) && !branch && !ending) { const s = this.block(pc, finish()); next.push(s); emit(`goto B${s.id};`); break; }
      const p = this.pair(pc), { u, l } = p;
      // stalls
      for (const [r, m] of [...u.reads, ...l.reads]) for (const c of lanesOf(m)) t = Math.max(t, vfReady[r * 4 + c] || 0);
      for (const r of l.viRead) t = Math.max(t, viReady[r] || 0);
      for (const c of lanesOf(u.accRead)) t = Math.max(t, accReady[c] || 0);
      if ((l.fdiv || l.kind === 'waitq') && qp) t = Math.max(t, qp[0]);
      if (l.kind === 'efu' && pQ.length) t = Math.max(t, pQ[pQ.length - 1][0] - 1); // the next one may start a cycle before the result
      if (l.kind === 'waitp' && pQ.length) t = Math.max(t, pQ[pQ.length - 1][0]);
      commit();
      emit(`// ${hex(pc, 4)}: ${hex(u.raw >>> 0, 8)} ${hex(p.i ? p.imm : l.raw, 8)}  ${u.kind} | ${p.i ? 'loi' : l.kind}`);
      if (l.kind === 'xgkick') emit(`cyc += k.waitKick(cyc + ${t});`);
      // upper
      const id = tmp++; let result = null, resultKnown = 0, newClip = null;
      const vs = () => norm(`vf${u.fs}`, u.fs, u.dest);
      if (u.kind === 'max' || u.kind === 'mini') { // compare the bits: programs also copy whole numbers with MAX vf, vf
        const B = u.src === 'bc' ? `vuBC<${u.bc}>(vf${u.ft})` : u.src === 'i' ? `_mm_set1_ps(${imm})` : `vf${u.ft}`;
        result = `${u.kind === 'max' ? 'vuMax' : 'vuMin'}(vf${u.fs}, ${B})`;
        const other = u.src === 'bc' ? ((known[u.ft] & lane(u.bc)) ? 15 : 0) : u.src === 'i' ? 0 : known[u.ft];
        resultKnown = u.dest & known[u.fs] & other;
      } else if (u.fmac) {
        const a = vs(), B = u.src === 'bc' ? `vuBC<${u.bc}>(${norm(`vf${u.ft}`, u.ft, lane(u.bc))})` : u.src === 'q' ? `_mm_set1_ps(${q})` : u.src === 'i' ? `_mm_set1_ps(${imm})` : norm(`vf${u.ft}`, u.ft, u.dest);
        const mul = () => `_mm_mul_ps(${a}, ${B})`;
        const cross = () => `_mm_mul_ps(vuYZX(${norm(`vf${u.fs}`, u.fs, 14)}), vuZXY(${norm(`vf${u.ft}`, u.ft, 14)}))`;
        result = { add: () => `_mm_add_ps(${a}, ${B})`, sub: () => `_mm_sub_ps(${a}, ${B})`, mul, madd: () => `_mm_add_ps(acc, ${mul()})`, msub: () => `_mm_sub_ps(acc, ${mul()})`,
          opmula: () => `vuXYZ0(${cross()})`, opmsub: () => `vuXYZ0(_mm_sub_ps(acc, ${cross()}))` }[u.kind]();
        resultKnown = u.dest;
      } else if (u.kind === 'abs') { result = `_mm_and_ps(${vs()}, vuAbsMask())`; resultKnown = u.dest; }
      else if (u.kind === 'itof') { result = `vuItof<${u.shift}>(vf${u.fs})`; resultKnown = u.dest; }
      else if (u.kind === 'ftoi') result = `vuFtoi<${u.shift}>(${vs()})`;
      else if (u.kind === 'clip') { newClip = `c${id}`; emit(`const uint32_t c${id} = ((${clipWork} << 6) | vuClip(vf${u.fs}, vf${u.ft})) & 0xFFFFFFu;`); }
      const upperUsed = result && u.dest && ((u.write && u.write[0]) || u.accWrite || u.fmac);
      if (upperUsed) emit(`const __m128 u${id} = ${u.fmac ? `vuExact(${result})` : result};`);
      // lower; reads the registers as they were before the pair
      const lowerWrites = l.write && l.write[0] && l.write[1] && !(u.write && u.write[0] === l.write[0] && u.write[1]); let lowerValue = null, lowerKnown = 0, viNew = null;
      const addr = (r, o) => `((static_cast<uint32_t>(${r ? 'vi' + r : '0'}${o ? ` + ${o}` : ''}) & 0x3FFu) * 16u)`, vi = r => r ? 'vi' + r : '0';
      const branchVi = r => delay && delay[0] === r && r ? delay[1] : vi(r);
      const store = (a, v, m) => emit(m === 15 ? `vuStore(k.data + ${a}, ${v});` : m ? `vuStore<${blendMask(m)}>(k.data + ${a}, ${v});` : '');
      const linkValue = `static_cast<int32_t>(((k.base + 0x${hex(pc + 16)}u) & 0x3FFFu) / 8u)`; // a module can lie anywhere
      switch (l.kind) {
        case 'lq': lowerValue = `vuLoad(k.data + ${addr(l.is, l.imm)})`; break;
        case 'lqi': lowerValue = `vuLoad(k.data + ${addr(l.is, 0)})`; viNew = `static_cast<int16_t>(${vi(l.is)} + 1)`; break;
        case 'lqd': lowerValue = `vuLoad(k.data + ${addr(l.is, l.is ? -1 : 0)})`; viNew = `static_cast<int16_t>(${vi(l.is)} - 1)`; break;
        case 'sq': store(addr(l.it, l.imm), `vf${l.vs}`, l.dest); break;
        case 'sqi': store(addr(l.it, 0), `vf${l.vs}`, l.dest); viNew = `static_cast<int16_t>(${vi(l.it)} + 1)`; break;
        case 'sqd': store(addr(l.it, l.it ? -1 : 0), `vf${l.vs}`, l.dest); viNew = `static_cast<int16_t>(${vi(l.it)} - 1)`; break;
        case 'ilw': case 'ilwr': viNew = `vuLoadInt(k.data + ${addr(l.is, l.kind === 'ilw' ? l.imm : 0)} + ${4 * (l.dest & 8 ? 0 : l.dest & 4 ? 1 : l.dest & 2 ? 2 : 3)})`; break;
        case 'isw': case 'iswr': store(addr(l.is, l.kind === 'isw' ? l.imm : 0), `_mm_castsi128_ps(_mm_set1_epi32(${vi(l.it)} & 0xFFFF))`, l.dest); break;
        case 'iaddiu': viNew = `static_cast<int16_t>(${vi(l.is)} + ${l.imm})`; break;
        case 'ialu': viNew = `static_cast<int16_t>(${vi(l.is)} ${l.op} ${vi(l.it)})`; break;
        case 'fcread': viNew = l.how === 0x10 ? `(${clip} & 0xFFFFFFu) == ${l.imm}u` : l.how === 0x12 ? `(${clip} & ${l.imm}u) != 0u` : `(${clip} | ${l.imm}u) == 0xFFFFFFu`; break;
        case 'fcget': viNew = `static_cast<int32_t>(${clip} & 0xFFFu)`; break;
        case 'fcset': newClip = l.imm + 'u'; break;
        case 'fmread': viNew = l.how === 0x18 ? `(${mac} & 0xFFFFu) == static_cast<uint16_t>(${vi(l.is)})` : `static_cast<int16_t>(${mac} ${l.how === 0x1a ? '&' : '|'} static_cast<uint16_t>(${vi(l.is)}))`; break;
        case 'move': lowerValue = `vf${l.vs}`; lowerKnown = known[l.vs] & l.dest; break;
        case 'mr32': lowerValue = `_mm_shuffle_ps(vf${l.vs}, vf${l.vs}, _MM_SHUFFLE(0, 3, 2, 1))`; break;
        case 'mtir': viNew = `static_cast<int16_t>(_mm_extract_epi16(_mm_castps_si128(vf${l.vs}), ${l.fsf * 2}))`; break;
        case 'mfp': lowerValue = `_mm_set1_ps(${P})`; lowerKnown = l.dest; break;
        case 'efu': emit(`const float p${id} = ${l.fn}(vf${l.vs});`); break;
        case 'mfir': lowerValue = `_mm_castsi128_ps(_mm_set1_epi32(static_cast<int16_t>(${vi(l.is)})))`; break;
        case 'xtop': viNew = 'static_cast<int32_t>(k.state.top & 0x3FFu)'; break;
        case 'xitop': viNew = 'static_cast<int32_t>(k.state.itop & 0x3FFu)'; break;
        case 'xgkick': emit(`k.kick(static_cast<uint16_t>(${vi(l.is)}), cyc + ${t});`); break;
        case 'div': emit(`const float q${id} = vuDiv(vuLane<${l.fsf}>(vf${l.vs}), vuLane<${l.ftf}>(vf${l.vt}));`); break;
        case 'sqrt': emit(`const float q${id} = vuSqrt(vuLane<${l.ftf}>(vf${l.vt}));`); break;
        case 'rsqrt': emit(`const float q${id} = vuRsqrt(vuLane<${l.fsf}>(vf${l.vs}), vuLane<${l.ftf}>(vf${l.vt}));`); break;
        case 'ib': emit(`const bool taken = static_cast<int16_t>(${branchVi(l.is)}) ${l.cmp} static_cast<int16_t>(${branchVi(l.it)});`); break;
        case 'ibz': emit(`const bool taken = static_cast<int16_t>(${branchVi(l.is)}) ${l.cmp} 0;`); break;
        case 'jr': case 'jalr': emit(`const uint32_t target = (static_cast<uint32_t>(static_cast<uint16_t>(${vi(l.is)})) * 8u) & 0x3FFFu;`); if (l.kind === 'jalr') viNew = linkValue; break;
        case 'bal': viNew = linkValue; break;
      }
      delay = null;
      // writes
      if (lowerWrites) { emit(`const __m128 l${id} = ${lowerValue};`); lowerValue = `l${id}`; } // before the base register moves on
      if (viNew !== null && l.viWrite) {
        if (l.delay) { emit(`const int32_t o${id} = vi${l.viWrite};`); delay = [l.viWrite, `o${id}`]; }
        emit(`vi${l.viWrite} = ${viNew};`); viReady[l.viWrite] = t + l.viLat; last = Math.max(last, t + l.viLat);
      }
      const put = (r, m, v) => { emit(`vf${r} = ${m === 15 ? v : `_mm_blend_ps(vf${r}, ${v}, ${blendMask(m)})`};`); for (const c of lanesOf(m)) vfReady[r * 4 + c] = t + 4; last = Math.max(last, t + 4); };
      if (lowerWrites) { put(l.write[0], l.write[1], lowerValue); known[l.write[0]] = known[l.write[0]] & ~l.write[1] | lowerKnown; }
      if (u.write && u.write[0] && u.dest) { put(u.write[0], u.dest, `u${id}`); known[u.write[0]] = known[u.write[0]] & ~u.dest | resultKnown; }
      if (u.accWrite) { emit(`acc = ${u.dest === 15 ? `u${id}` : `_mm_blend_ps(acc, u${id}, ${blendMask(u.dest)})`};`); for (const c of lanesOf(u.dest)) accReady[c] = t + 1; }
      if (u.fmac && u.dest) { emit(`const uint32_t m${id} = vuMac(u${id}, ${u.dest}u);`); macQ.push([t + 4, `m${id}`]); last = Math.max(last, t + 4); }
      if (newClip) { clipWork = newClip; clipQ.push([t + 4, newClip]); last = Math.max(last, t + 4); }
      if (l.fdiv) { qp = [t + l.fdiv, `q${id}`]; last = Math.max(last, t + l.fdiv); }
      if (l.efu) { pQ.push([t + l.efu, `p${id}`]); last = Math.max(last, t + l.efu); }
      if (p.i) imm = `vuBits(0x${hex((p.imm & 0x7f800000) === 0 ? (p.imm & 0x80000000) >>> 0 : (p.imm & 0x7f800000) === 0x7f800000 ? (p.imm & 0x80000000 | 0x7f7fffff) >>> 0 : p.imm)}u)`;
      if (/^s(q|w)|^is|^sq/.test(l.kind)) last = Math.max(last, t + 1);
      t++;
      if (ending) { // the pair after the end bit; everything in flight completes
        emit(`cyc += ${t};`); emit(`k.finish(cyc, ${Math.max(0, last - t)});`);
        const lastOf = (c, Q) => Q.length ? Q[Q.length - 1][1] : c;
        emit(`mac = ${lastOf(mac, macQ)}; clip = ${lastOf(clip, clipQ)}; Q = ${qp ? qp[1] : q}; P = ${lastOf(P, pQ)}; I = ${imm}; pc = (k.base + 0x${hex(pc + 8)}u) & 0x3FFFu; goto done;`); break;
      }
      if (branch) {
        const s = finish(), landed = (s.mac.length ? `mac = mp${s.mac[s.mac.length - 1]}; ` : '') + (s.q ? 'Q = Qp; ' : '') + (s.p.length ? `P = Pp${s.p.length - 1}; ` : ''), to = pc2 => { const n = this.block(pc2, s); next.push(n); return pc2 <= pc ? `{ if (cyc >= k.budgetEnd) { ${landed}pc = (k.base + 0x${hex(pc2)}u) & 0x3FFFu; goto leave; } goto B${n.id}; }` : `goto B${n.id};`; };
        const k = branch.l.kind;
        if (k === 'ib' || k === 'ibz') { emit(`if (taken) ${to(this.targets(branch)[0])}`); emit(to(branch.pc + 16)); }
        else if (k === 'b' || k === 'bal') emit(to(this.targets(branch)[0]));
        else { for (const x of this.targets(branch)) emit(`if (target == ((k.base + 0x${hex(x)}u) & 0x3FFFu)) ${to(x)}`); emit(`${landed}pc = target; goto leave;`); }
        break;
      }
      if (l.branch) branch = p;
      if (p.e) ending = true;
    }
    b.next = next;
    return known;
  }
  source() {
    const L = [], v = n => Array.from({ length: n }, (_, i) => i);
    L.push(`uint32_t ${this.name}(VU1NativeRun &k)`, '{');
    L.push('    VU1State &s = k.state;');
    for (const r of v(32)) L.push(r ? `    __m128 vf${r} = _mm_loadu_ps(s.vf[${r}]);` : '    const __m128 vf0 = _mm_set_ps(1.0f, 0.0f, 0.0f, 0.0f);');
    L.push('    __m128 acc = vuN(_mm_loadu_ps(s.acc));');
    L.push('    int32_t ' + v(16).slice(1).map(r => `vi${r} = s.vi[${r}]`).join(', ') + ', viold = 0;');
    L.push('    float Q = vuNormal(s.q), Qp = 0.0f, I = vuNormal(s.i), P = vuNormal(s.p), Pp0 = 0.0f, Pp1 = 0.0f;');
    L.push('    uint32_t mac = s.mac, mp1 = 0, mp2 = 0, mp3 = 0, mp4 = 0, clip = s.clip, clipw = s.clip, cp1 = 0, cp2 = 0, cp3 = 0, cp4 = 0, pc = 0, rest = 0;');
    L.push('    uint64_t cyc = k.cycle;', '    (void)vf0; (void)Qp; (void)Pp0; (void)Pp1; (void)viold; (void)mp1; (void)mp2; (void)mp3; (void)mp4; (void)cp1; (void)cp2; (void)cp3; (void)cp4;', '    goto B0;');
    for (const b of this.order) { const out = []; this.walk(b, out); L.push(`B${b.id}: // ${hex(b.pc, 4)}`, '{', ...out, '}'); }
    L.push('leave: // carry on in another module or in the interpreter', '    rest = 1;', '    goto done;', 'done:');
    for (const r of v(32).slice(1)) L.push(`    _mm_storeu_ps(s.vf[${r}], vf${r});`);
    L.push('    _mm_storeu_ps(s.acc, acc);', ...v(16).slice(1).map(r => `    s.vi[${r}] = vi${r};`), '    s.q = Q; s.p = P; s.i = I; s.mac = mac; s.clip = rest ? clipw : clip; s.pc = pc; k.cycle = cyc;', '    return rest;', '}');
    return L.join('\n');
  }
}

// Several files of about the same size, so that they compile side by side.
const parts = 6, files = Array.from({ length: parts }, () => ({ code: [], table: [], size: 0 }));
let table = 0; const codes = new Map(); let failed = 0;
for (const line of fs.readFileSync(listPath, 'utf8').split(/\r?\n/)) {
  const words = line.replace(/#.*/, '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) continue;
  const base = parseInt(words[0], 16), code = uploadAt(base);
  code.links = linkConstants(code);
  const listed = words.slice(1).filter(w => w !== 'auto').map(w => parseInt(w, 16)), extra = words.includes('auto') ? likelyEntries(code) : [];
  const entries = new Set([...listed, ...extra]);
  for (const entry of entries) { // grows: a call into another module comes back behind the call
    const name = `vu1_${hex(base)}_${hex(entry, 4)}`;
    try {
      const p = new Program(code, entry, name);
      for (const q of p.pairs.values()) if (q.l.kind === 'jalr') entries.add(q.pc + 16);
      const pcs = [...p.pairs.keys()].sort((a, b) => a - b), ranges = [];
      for (const pc of pcs) { const r = ranges[ranges.length - 1]; if (r && pc - r[1] <= 32) r[1] = pc + 8; else ranges.push([pc, pc + 8]); }
      for (const r of ranges) r[1] = Math.min(r[1], code.end);
      const file = files.reduce((a, b) => b.size < a.size ? b : a), out = file.code, text = p.source();
      file.size += text.length; out.push('', text);
      const body = ranges.map(([a, b]) => { const w = []; for (let i = a; i < b; i += 4) w.push('0x' + hex(code.image.readUInt32LE(i)) + 'u'); return `const uint32_t ${name}_code_${hex(a)}[] = {${w.join(',')}};`; });
      out.push(...body, `const VU1NativeRange ${name}_ranges[] = {${ranges.map(([a, b]) => `{0x${hex(a)}u, ${b - a}u, ${name}_code_${hex(a)}}`).join(', ')}};`);
      table++; file.table.push(`    {0x${hex(entry)}u, ${ranges.length}u, ${name}_ranges, ${name}, "${name}"},`);
      console.log(name, 'pairs', p.pairs.size, 'blocks', p.order.length);
    } catch (e) { if (!(e instanceof Unsupported)) throw e; if (listed.includes(entry)) failed++; console.log(name, listed.includes(entry) ? 'stays interpreted:' : 'is not an entry point:', e.message); }
  }
}
let size = 0;
files.forEach((file, i) => {
  const text = ['// Generated by tools/vu/vurecomp.js from the VU1 microprograms in the game\'s executable. Do not edit.',
    ...(file.table.length ? ['#include "runtime/vu1_native_ops.h"', '', 'namespace', '{', ...file.code, '', `const VU1NativeProgram kPrograms${i + 1}[] = {`, ...file.table, '};',
      `const bool kRegistered${i + 1} = registerVu1NativePrograms(kPrograms${i + 1}, sizeof(kPrograms${i + 1}) / sizeof(kPrograms${i + 1}[0]));`, '}'] : [])].join('\n') + '\n';
  const target = i ? outPath.replace(/\.cpp$/, `_${i + 1}.cpp`) : outPath;
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== text) fs.writeFileSync(target, text); // keep the time stamp when nothing changed
  size += text.length;
});
console.log(table, 'programs translated,', failed, 'left to the interpreter,', (size / 1e6).toFixed(1), 'MB');
