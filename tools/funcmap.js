// Builds a function map (Ghidra-style CSV: Name,Start,End,Size) for a stripped PS2 ELF.
// Usage: node funcmap.js <elf> <out.csv> [names.csv]
// Method: seed from entry point, JAL/J targets and code pointers in data; walk each function linearly,
// extending past forward branches and jump-table targets; then sweep the gaps between functions.
const fs = require('fs');
const [, , elfPath, outPath, namesPath] = process.argv;
const f = fs.readFileSync(elfPath);
const segs = [];
{
  const po = f.readUInt32LE(28), n = f.readUInt16LE(44);
  for (let i = 0; i < n; i++) {
    const q = po + 32 * i;
    if (f.readUInt32LE(q) !== 1 || !f.readUInt32LE(q + 16)) continue;
    segs.push({ off: f.readUInt32LE(q + 4), va: f.readUInt32LE(q + 8), size: f.readUInt32LE(q + 16) });
  }
}
const seg = segs[0], base = seg.va, end = seg.va + seg.size;
const entry = f.readUInt32LE(24);
const W = a => (a >= base && a + 4 <= end) ? f.readUInt32LE(a - base + seg.off) : 0;
const hex = a => '0x' + a.toString(16).padStart(8, '0');
const sx = w => (w << 16) >> 16;

// --- instruction validity (coarse R5900 opcode check) ---
const badOp = new Set([0x13, 0x1d, 0x32, 0x34, 0x35, 0x38, 0x3a, 0x3b, 0x3c, 0x3d]);
const badSpecial = new Set([0x01, 0x05, 0x0e, 0x15, 0x1c, 0x1d, 0x1e, 0x1f, 0x35, 0x37, 0x39, 0x3d]);
function valid(w) {
  const op = w >>> 26;
  if (badOp.has(op)) return false;
  if (op === 0 && badSpecial.has(w & 63)) return false;
  if (op === 1) { const r = (w >>> 16) & 31; return r < 4 || (r >= 8 && r <= 12) || r === 14 || (r >= 16 && r <= 19) || r === 24 || r === 25; }
  return true;
}
// --- text range: the runs of 4 KiB pages that hold function returns and decode cleanly ---
const PAGE = 0x1000, pages = [];
for (let p = base; p < end; p += PAGE) {
  let ra = 0, bad = 0, n = 0;
  for (let a = p; a < p + PAGE && a < end; a += 4) { const w = W(a); n++; if (w === 0x03e00008) ra++; if (!valid(w)) bad++; }
  pages.push({ p, ra, bad: bad / n });
}
let last = 0;
for (let i = 0, gap = 0; i < pages.length; i++) {
  if (pages[i].bad < 0.02 && pages[i].ra) { last = i; gap = 0; } else if (++gap > 24) break;
}
const textStart = base;
let textEnd = pages[last].p + PAGE;
// trim to just after the last return
for (let a = textEnd - 4; a > textEnd - PAGE; a -= 4) if (W(a) === 0x03e00008) { textEnd = a + 8; break; }
// The code normally ends partway through a page whose remainder is data, so that page fails the check above:
// carry on instruction by instruction, up to a long run of padding or a word that is no instruction.
for (let a = textEnd, zeros = 0; a < end && valid(W(a)) && zeros < 64; a += 4) { zeros = W(a) ? 0 : zeros + 1; if (W(a) === 0x03e00008) textEnd = a + 8; }
// The last functions may end in a jump to another one instead of a return.
for (let found = true; found;) {
  found = false; let a = textEnd; while (a < textEnd + 16 && W(a) === 0) a += 4;
  for (let n = 0; n < 8 && a < end && valid(W(a)) && W(a) !== 0; n++, a += 4) {
    const target = (W(a) & 0x03ffffff) << 2;
    if (W(a) >>> 26 === 2 && target >= textStart && target < textEnd && valid(W(a + 4))) { textEnd = a + 8; found = true; break; }
  }
}
// C++ static initialisers may sit in a separate code block after the data, directly followed by their
// pointer table: look for the longest ascending run of pointers whose targets lie just before the run.
const ranges = [[textStart, textEnd]];
let ctors = null;
for (let a = textEnd & ~3; a < end; a += 4) {
  let b = a, prev = 0;
  while (b < end && W(b) > prev && W(b) >= textEnd && W(b) < a && !(W(b) & 3) && valid(W(W(b))) && W(W(b)) !== 0) { prev = W(b); b += 4; }
  const n = (b - a) / 4;
  if (n >= 16 && (!ctors || n > ctors.n)) {
    let ra = 0, bad = 0; for (let c = W(a); c < a; c += 4) { if (W(c) === 0x03e00008) ra++; if (!valid(W(c))) bad++; }
    if (ra >= n / 2 && !bad) ctors = { table: a, n, start: W(a), end: a };
  }
  if (b > a) a = b - 4;
}
if (ctors) { let e = ctors.end; while (W(e - 4) === 0) e -= 4; ranges.push([ctors.start, e]); }
const inText = a => !(a & 3) && ranges.some(([s, e]) => a >= s && a < e);
const rangeEnd = a => ranges.find(([s, e]) => a >= s && a < e)[1];
const eachText = fn => { for (const [s, e] of ranges) for (let a = s; a < e; a += 4) fn(a); };
const eachData = fn => { for (let a = textEnd & ~3; a < end; a += 4) if (!inText(a)) fn(a); };

const isB = w => { const op = w >>> 26; return (op >= 4 && op <= 7) || (op >= 0x14 && op <= 0x17) || (op === 1 && ((w >>> 16) & 31) < 4) || (op === 1 && ((w >>> 16) & 31) >= 16 && ((w >>> 16) & 31) <= 19) || ((op === 0x11 || op === 0x12 || op === 0x10) && ((w >>> 21) & 31) === 8); };
const bTarget = (a, w) => a + 4 + (sx(w) << 2);
const isUncond = w => (w >>> 16) === 0x1000; // beq zero,zero
const jTarget = (a, w) => ((a & 0xf0000000) | ((w & 0x03ffffff) << 2)) >>> 0;

// --- seeds ---
const seeds = new Map(); // addr -> reason
const add = (a, why) => { if (inText(a) && !seeds.has(a)) seeds.set(a, why); };
add(entry, 'entry');
eachText(a => { const w = W(a); if (w >>> 26 === 3) add(jTarget(a, w), 'jal'); });
if (ctors) for (let i = 0; i < ctors.n; i++) add(W(ctors.table + 4 * i), 'ctor');
const jalCount = seeds.size;

// --- jump tables: jr rX (not ra) preceded by lw rX, lo(tbl)(rY) with a lui, bounded by sltiu ---
function jumpTable(jr, fstart) {
  const r = (W(jr) >>> 21) & 31; let lo = null, hi = null, bound = null, baseReg = -1;
  for (let a = jr - 4, k = 0; a >= Math.max(fstart, jr - 80) && k < 20; a -= 4, k++) {
    const w = W(a), op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31;
    if (lo === null && op === 0x23 && rt === r) { lo = sx(w); baseReg = rs; }
    else if (lo !== null && op === 9 && hi === null) { lo += sx(w); }
    else if (lo !== null && op === 15 && hi === null) hi = w << 16 >>> 0;
    if (op === 11 && bound === null) bound = w & 0xffff;
    if (hi !== null && bound !== null) break;
  }
  if (hi === null || lo === null) return null;
  const t = (hi + lo) >>> 0; if (t < base || t >= end || (t & 3)) return null;
  const out = [];
  for (let i = 0; i < (bound === null ? 512 : bound); i++) { const x = W(t + 4 * i); if (!inText(x)) break; out.push(x); }
  return out.length ? { table: t, targets: out, bound } : null;
}

const tables = [];
function branchesInto(from, limit, lo, hi) {
  for (let a = from; a < Math.min(limit, from + 0x1000); a += 4) {
    const w = W(a), t = isB(w) ? bTarget(a, w) : (w >>> 26) === 2 ? jTarget(a, w) : 0;
    if (t >= lo && t < hi) return true;
  }
  return false;
}
// Walk one function from s; stop at `limit` (next known start).
function walk(s, limit) {
  let far = s, a = s;
  while (a < limit) {
    const w = W(a);
    if (isB(w)) {
      const t = bTarget(a, w);
      if (t > far && t < limit) far = t;
      if (isUncond(w) && a + 8 > far) return a + 8;
      a += 4; continue;
    }
    if ((w >>> 26) === 2) { // j
      const t = jTarget(a, w);
      // A forward `j` is local when code after it is still reachable, or when the target branches back over the
      // jump (loop entered at its condition). Otherwise it is a tail call into a later function.
      const local = t > s && t < limit && (t <= a || far > a + 8 || branchesInto(t, limit, a + 8, t));
      if (local) { if (t > far) far = t; } else if (inText(t)) add(t, 'tail');
      if (a + 8 > far) return a + 8;
      a += 4; continue;
    }
    if ((w & 0xfc1fffff) === 8) { // jr
      if (((w >>> 21) & 31) !== 31) {
        const jt = jumpTable(a, s);
        if (jt) { tables.push({ jr: a, ...jt }); for (const t of jt.targets) if (t > far && t < limit) far = t; }
      }
      if (a + 8 > far) return a + 8;
    }
    if (w === 0x42000018 && a + 4 > far) return a + 4; // eret
    a += 4;
  }
  return limit;
}

// --- code pointers in data and lui/addiu pairs: accepted when they land on a plausible start ---
const plausible = a => { // previous instruction slot ends a function, or is padding
  if (!inText(a) || !valid(W(a)) || W(a) === 0) return false;
  if ((W(a) & 0xffff8000) >>> 0 === 0x27bd8000) return true; // opens a stack frame; a leftover of the compiler may come before it
  let p = a - 4; while (p > textStart && W(p) === 0) p -= 4;
  const e = q => { const w = W(q); return w === 0x03e00008 || (w >>> 26) === 2 || isUncond(w) || w === 0x42000018 || (w & 0xfc1fffff) === 8; };
  if (e(p) || e(p - 4) || seeds.has(a)) return true;
  // Unreachable leftovers of the compiler, each one instruction and a nop, may stand between the two functions.
  for (let q = a - 8, k = 0; k < 64 && q > textStart + 8 && !(a & 7) && W(q + 4) === 0; q -= 8, k++) {
    const w = W(q); if (isB(w) || (w >>> 26) === 2 || (w >>> 26) === 3 || (w >>> 26 === 0 && (w & 0x3e) === 8)) break;
    if (e(q - 4) || e(q - 8)) return true;
  }
  return false;
};
const ptrs = new Map();
eachData(a => { const x = W(a); if (plausible(x)) ptrs.set(x, 'data'); });
eachText(a => {
  const w = W(a); if (w >>> 26 !== 15) return;
  const rt = (w >>> 16) & 31, hi = w << 16 >>> 0;
  for (let b = a + 4; b < a + 32; b += 4) { const v = W(b); if (v >>> 26 === 9 && ((v >>> 21) & 31) === rt) { const x = (hi + sx(v)) >>> 0; if (plausible(x)) ptrs.set(x, 'lui'); break; } }
});
// True when some branch or jump table inside [s,e) crosses x, i.e. x is a block of that function, not a start.
function crossed(s, e, x) {
  for (let a = s; a < e; a += 4) {
    const w = W(a); let t = null;
    if (isB(w)) t = bTarget(a, w); else if (w >>> 26 === 2) t = jTarget(a, w);
    if (t !== null && t >= s && t < e && (a < x) !== (t < x)) return true;
  }
  for (const j of tables) if (j.jr >= s && j.jr < e) for (const t of j.targets) if ((j.jr < x) !== (t < x)) return true;
  return false;
}

// --- iterate to a fixed point: walk everything, then sweep gaps ---
let fns;
for (let pass = 0; pass < 40; pass++) {
  const before = seeds.size; tables.length = 0; fns = [];
  const st = [...seeds.keys()].sort((x, y) => x - y);
  for (let i = 0; i < st.length; i++) fns.push([st[i], walk(st[i], Math.min(i + 1 < st.length ? st[i + 1] : end, rangeEnd(st[i])))]);
  for (let i = 0; i < fns.length; i++) {
    let g = fns[i][1]; const lim = Math.min(i + 1 < fns.length ? fns[i + 1][0] : end, rangeEnd(fns[i][0]));
    for (;;) { // chain through the whole gap, one function after another
      while (g < lim && W(g) === 0) g += 4;
      if (g >= lim) break;
      add(g, 'gap'); g = walk(g, lim);
    }
  }
  if (seeds.size === before) { // stable: split only where a referenced address is a clean boundary
    let k = 0;
    const xs = [...ptrs.keys()].sort((x, y) => x - y);
    for (const x of xs) {
      while (k < fns.length && fns[k][1] <= x) k++;
      if (k < fns.length && x > fns[k][0] && !seeds.has(x) && !crossed(fns[k][0], fns[k][1], x)) add(x, ptrs.get(x));
    }
    if (seeds.size === before) break;
  }
}

// A gap fragment that runs into the next function (stray `jr ra` whose delay slot is that function's first
// instruction) is unreachable padding, not code.
fns = fns.filter(([s, e], i) => !(i + 1 < fns.length && e > fns[i + 1][0] && seeds.get(s) === 'gap' && !ptrs.has(s)));
const names = new Map();
if (namesPath && fs.existsSync(namesPath)) for (const l of fs.readFileSync(namesPath, 'utf8').split(/\r?\n/)) { const [n, s] = l.split(','); if (s) names.set(parseInt(s), n); }
const out = ['Name,Start,End,Size'];
let bytes = 0, badFns = 0; const why = {};
for (const [s, e] of fns) {
  let bad = 0; for (let a = s; a < e; a += 4) if (!valid(W(a))) bad++;
  if (bad) badFns++;
  bytes += e - s; const r = seeds.get(s); why[r] = (why[r] || 0) + 1;
  out.push(`${names.get(s) || (s === entry ? '_start' : 'sub_' + s.toString(16).toUpperCase().padStart(8, '0'))},${hex(s)},${hex(e)},${e - s}`);
}
fs.writeFileSync(outPath, out.join('\n') + '\n');
console.log(`text ${ranges.map(([s, e]) => hex(s) + '-' + hex(e)).join(' + ')}  static initialisers ${ctors ? ctors.n + ' @' + hex(ctors.table) : 'none'}  image end ${hex(end)}  entry ${hex(entry)}`);
console.log(`functions ${fns.length} (from calls ${jalCount})`, why);
console.log(`covered ${bytes} of ${ranges.reduce((n, [s, e]) => n + e - s, 0)} text bytes; functions with undecodable words: ${badFns}; jump tables: ${tables.length} (unbounded ${tables.filter(t => t.bound === null).length})`);
