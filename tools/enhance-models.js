// node enhance-models.js <disc.iso> <enhanced.models> [model name, as a pattern]: rounder models for the Enhanced preset (Creature from the Krusty Krab).
// A model is a list of batches of up to 64 points, as strips of triangles, which go to the vector unit as they are. For a batch with
// curved parts this makes new batches that take its place: edges between faces that meet at a small angle are bent and divided.
const fs = require('fs'), { pictures } = require('./upscale.js'), { index } = require('./blitz.js');
const STEPS = 4, MOST = 62, CORNER = Math.cos(40 * Math.PI / 180), BEND = 0.012; // parts of a curved edge, points per batch, the angle that stays sharp, how far from straight counts as curved
const leave = /_check|road|sand|rock|stain|portal|banner|flame|path|dirt|grass|water|shadow|glow|light|crowd|flag|sky|^\?/; // ground, pictures and things that lie on others

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], size = a => Math.hypot(a[0], a[1], a[2]), scale = (a, k) => a.map(v => v * k), unit = a => scale(a, 1 / (size(a) || 1)), mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// The batches of a model with their texture. Each material has an entry with the texture's number and its place in the graphics memory; the draws name the place.
function batches(b, names) {
  const u = o => b.readUInt32LE(o), list = [], places = new Map(); let place = 0, set = 0;
  for (let o = 0; o + 0x80 <= b.length; o += 16) if (u(o) === 0x10000006 && u(o + 12) === 0 && names.has(u(o + 8))) { const k = u(o + 0x34) & 0x3fff; places.set(k, [...places.get(k) || [], names.get(u(o + 8))]); }
  for (let o = 0; o + 96 <= b.length; o += 16) {
    if (u(o + 8) === 6 && u(o + 12) === 0 && u(o + 4) >>> 28 === 2) place = u(o) & 0x3fff;
    if ((u(o + 12) & 0xffff0000) !== 0x6c040000) continue; let p = o + 80, fine = true, end = 0; const uv = [], colour = [], pos = [], dir = [], other = [];
    while (p + 4 <= b.length) { const c = u(p), cmd = c >>> 24 & 127, n = c >>> 16 & 255; p += 4;
      if (cmd === 0x64) for (let i = 0; i < n; i++, p += 8) uv.push([b.readFloatLE(p), b.readFloatLE(p + 4)]); else if (cmd === 0x68) for (let i = 0; i < n; i++, p += 12) pos.push([0, 4, 8].map(k => b.readFloatLE(p + k)));
      else if (cmd === 0x6e) for (let i = 0; i < n; i++, p += 4) (pos.length ? dir : colour).push(pos.length ? [b.readInt8(p), b.readInt8(p + 1), b.readInt8(p + 2), b[p + 3]] : [...b.subarray(p, p + 4)]);
      else if (cmd === 20) { fine = fine && (c & 0xffff) === 7; end = p; break; } else if (cmd === 6) other.push(c); else if (cmd && cmd !== 1 && cmd !== 4) { fine = false; break; } }
    const n = pos.length; if (!fine || !end || !n || uv.length !== n || colour.length !== n || dir.length !== n || (b[o + 16 + 0x28] !== n)) continue;
    list.push({ at: o + 12, end, base: u(o + 12) & 0x3ff, head: b.subarray(o + 16, o + 80), other, names: places.get(place) || ['?'], points: pos.map((v, i) => ({ pos: v, uv: uv[i], colour: colour[i], dir: dir[i] })) });
  }
  return list;
}

function round(list) {
  const weld = new Map(), key = p => p.map(v => Math.round(v * 2)).join(), faces = [], edges = new Map();
  for (const t of list) { t.faces = []; const skip = t.names.some(n => leave.test(n)), q = t.points; for (const p of q) p.key = key(p.pos);
    for (let i = 2; i < q.length; i++) { if (q[i].dir[3]) continue; const c = [q[i - 2], q[i - 1], q[i]], [a, b, d] = c; if (a.key === b.key || b.key === d.key || a.key === d.key) continue; let n = cross(sub(b.pos, a.pos), sub(d.pos, a.pos)); const area = size(n); if (area < 1e-3) continue; n = scale(n, 1 / area);
      const facing = a.dir.map((v, k) => v + b.dir[k] + d.dir[k]); if (dot(n, facing) < 0) n = scale(n, -1); const f = { c, n, area, skip }; faces.push(f); t.faces.push(f);
      for (let k = 0; k < 3; k++) { const p = c[k], l = weld.get(p.key) || []; l.push(f); weld.set(p.key, l); const e = [p.key, c[(k + 1) % 3].key].sort().join('|'), m = edges.get(e) || []; m.push(f); edges.set(e, m); } } }
  // The direction of the curved surface at a corner of a face: from the faces there that hang together without a sharp corner
  const smooth = (f, k) => { const all = weld.get(k).filter(g => !g.skip), group = new Set([f]); for (let grown = true; grown;) { grown = false; for (const g of all) if (!group.has(g)) for (const h of group) if (dot(g.n, h.n) > CORNER && g.c.filter(p => h.c.some(q => q.key === p.key)).length > 1) { group.add(g); grown = true; break; } }
    const sum = [0, 0, 0]; for (const g of group) { const i = g.c.findIndex(p => p.key === k), a = unit(sub(g.c[(i + 1) % 3].pos, g.c[i].pos)), b = unit(sub(g.c[(i + 2) % 3].pos, g.c[i].pos)), w = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))); for (let z = 0; z < 3; z++) sum[z] += g.n[z] * w; } return unit(sum); };
  const open = new Map(); for (const [e, l] of edges) if (l.length === 1) for (const k of e.split('|')) open.set(k, [...open.get(k) || [], e]);
  const place = new Map(); for (const f of faces) for (const p of f.c) place.set(p.key, p.pos);
  const curves = new Map(), line = [1, 2].map(k => k);
  // The curve of an edge, always from the lower key to the higher, so that all its faces get the same one: its two middle control points, or null
  function curve(e) { if (curves.has(e)) return curves.get(e); const l = edges.get(e), [ka, kb] = e.split('|'), A = place.get(ka), B = place.get(kb), way = sub(B, A), long = size(way), dir = unit(way); let out = null;
    if (!l.some(f => f.skip)) { const ends = [[ka, dir], [kb, scale(dir, -1)]].map(([k, d]) => {
        const ns = []; for (const f of l) { const n = smooth(f, k); if (!ns.some(m => Math.abs(dot(m, n)) > 0.985)) ns.push(n); } let t = null;
        if (ns.length > 1) { t = unit(cross(ns[0], ns[1])); if (dot(t, d) < 0) t = scale(t, -1); }
        else if (l.length === 1) { const near = (open.get(k) || []).filter(x => x !== e); if (near.length === 1) { const other = near[0].split('|').find(x => x !== k), back = unit(sub(place.get(k), place.get(other))); if (dot(back, d) > CORNER) t = unit([0, 1, 2].map(z => back[z] / size(sub(place.get(k), place.get(other))) + d[z] / long)); } else return d; if (!t) return d; }
        else { t = unit(sub(d, scale(ns[0], dot(d, ns[0])))); }
        return dot(t, d) > 0.8 ? t : d; });
      const c = [ends[0], ends[1]].map((t, i) => { const from = i ? B : A, d = i ? scale(dir, -1) : dir; return from.map((v, z) => v + t[z] * long / 3 / Math.max(0.8, dot(t, d))); });
      const off = Math.max(...c.map(p => { const d = sub(p, A), along = dot(d, dir); return size(sub(d, scale(dir, along))); })); if (off > long * BEND) out = c; }
    curves.set(e, out); return out; }
  const on = (a, b, t) => { const e = [a.key, b.key].sort().join('|'), c = curve(e); if (!c || t === 0 || t === 1) return mix(a.pos, b.pos, t); const turned = !e.startsWith(a.key + '|') ; const [p, q] = turned ? [c[1], c[0]] : c, s = 1 - t; return a.pos.map((v, i) => v * s * s * s + 3 * p[i] * s * s * t + 3 * q[i] * s * t * t + b.pos[i] * t * t * t); };
  const blend = (a, b, t, pos) => ({ pos: pos || mix(a.pos, b.pos, t), uv: mix(a.uv, b.uv, t), colour: mix(a.colour, b.colour, t), dir: mix(a.dir, b.dir, t) });
  for (const t of list) { const out = []; let changed = false;
    for (const f of t.faces) { const bent = [0, 1, 2].map(k => !f.skip && !!curve([f.c[k].key, f.c[(k + 1) % 3].key].sort().join('|'))), n = bent.filter(Boolean).length; if (!n) { out.push(f.c); continue; } changed = true;
      if (n === 1) { const k = bent.indexOf(true), a = f.c[k], b = f.c[(k + 1) % 3], top = f.c[(k + 2) % 3]; let last = a; for (let i = 1; i <= STEPS; i++) { const p = i === STEPS ? b : blend(a, b, i / STEPS, on(a, b, i / STEPS)); out.push([last, p, top]); last = p; } }
      else if (n === 2) { const k = (bent.indexOf(false) + 2) % 3, top = f.c[k], a = f.c[(k + 1) % 3], b = f.c[(k + 2) % 3]; let p = top, q = top; for (let i = 1; i <= STEPS; i++) { const s = i / STEPS, r = i === STEPS ? a : blend(top, a, s, on(top, a, s)), w = i === STEPS ? b : blend(top, b, s, on(top, b, s)); if (i > 1) out.push([p, r, q]); out.push([r, w, q]); p = r; q = w; } }
      else { const [a, b, c] = f.c, grid = []; for (let i = 0; i <= STEPS; i++) { grid.push([]); for (let j = 0; j <= STEPS - i; j++) { const v = i / STEPS, w = j / STEPS, x = 1 - v - w; let p; // x of a, v of b, w of c
            const flat = blend(blend(a, b, v + x ? v / (v + x) : 0), c, w); if (w === 0) p = v === 1 ? b : v === 0 ? a : { ...flat, pos: on(a, b, v) }; else if (v === 0) p = w === 1 ? c : { ...flat, pos: on(a, c, w) }; else if (i + j === STEPS) p = { ...flat, pos: on(b, c, w) };
            else { const e = [[a, b, v, x], [a, c, w, x], [b, c, w, v]].map(([m, n, q, r]) => { const s = q / (q + r), d = sub(on(m, n, s), mix(m.pos, n.pos, s)); return scale(d, (q + r) * (q + r)); }); p = { ...flat, pos: flat.pos.map((z, k) => z + e[0][k] + e[1][k] + e[2][k]) }; } grid[i].push(p); } }
        for (let i = 0; i < STEPS; i++) for (let j = 0; j < STEPS - i; j++) { out.push([grid[i][j], grid[i + 1][j], grid[i][j + 1]]); if (i + j < STEPS - 1) out.push([grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]); } } }
    t.out = changed ? out : null; }
}

// Blades of grass on the ground beside the road: many close to it, fewer further away. They have the colour that the ground has there.
const meadows = [{ model: /^m_sb_race_hub$/, ground: /sandtexture|sandedge/, road: /road/, high: 56, wide: 17 }];
function grass(list, m) {
  let seed = 7; const random = () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; let h = Math.imul(seed ^ seed >>> 13, 0x297a2d39); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const CELL = 200, cells = new Map(), road = new Set(), at = v => Math.floor(v / CELL), flat = (f) => Math.abs(f.n[1]) > 0.9;
  const cover = (map, f, add) => { const xs = f.c.map(p => p.pos[0]), zs = f.c.map(p => p.pos[2]); for (let x = at(Math.min(...xs)); x <= at(Math.max(...xs)); x++) for (let z = at(Math.min(...zs)); z <= at(Math.max(...zs)); z++) add(x + ',' + z, f); };
  const inside = (f, x, z) => { let s = 0; for (let k = 0; k < 3; k++) { const a = f.c[k].pos, b = f.c[(k + 1) % 3].pos, v = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]); if (v > 0) s |= 1; if (v < 0) s |= 2; } return s < 3; };
  const edge = (f, x, z) => { let best = 1e9; for (let k = 0; k < 3; k++) { const a = f.c[k].pos, b = f.c[(k + 1) % 3].pos, dx = b[0] - a[0], dz = b[2] - a[2], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z)); } return best; };
  // What lies on the ground, by place, and the parts of the road
  const isGround = t => t.names.some(n => m.ground.test(n)), roads = []; for (const t of list) if (!isGround(t)) for (const f of t.faces) if (flat(f)) { cover(cells, f, (k, f) => (cells.get(k) || cells.set(k, []).get(k)).push(f)); if (t.names.some(n => m.road.test(n))) roads.push(f); }
  const REACH = 1000, wide = new Map(); for (const f of roads) { const xs = f.c.map(p => p.pos[0]), zs = f.c.map(p => p.pos[2]); for (let x = at(Math.min(...xs) - REACH); x <= at(Math.max(...xs) + REACH); x++) for (let z = at(Math.min(...zs) - REACH); z <= at(Math.max(...zs) + REACH); z++) { const k = x + ',' + z; (wide.get(k) || wide.set(k, []).get(k)).push(f); } }
  let count = 0; for (const t of list) { if (!isGround(t)) continue; const blades = [];
    for (const f of t.faces) { if (!flat(f)) continue; const [a, b, c] = f.c, tries = f.area / 2 / 380; for (let i = 0; i < tries || random() < tries - i; i++) { if (i >= tries) break;
        let u = random(), v = random(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const put = k => a[k].map((q, z) => q + (b[k][z] - q) * u + (c[k][z] - q) * v), p = put('pos'), key = at(p[0]) + ',' + at(p[2]), near = wide.get(key); if (!near) continue;
        let d = REACH; for (const r of near) if (Math.abs(r.c[0].pos[1] - p[1]) < 60) d = Math.min(d, edge(r, p[0], p[2])); if (d >= REACH || d < 4) continue; const share = d < 300 ? 1 : 0.06 + 0.94 * ((REACH - d) / (REACH - 300)) ** 2; if (random() > share) continue;
        if ((cells.get(key) || []).some(r => r.c[0].pos[1] >= p[1] - 1 && r.c[0].pos[1] < p[1] + 40 && inside(r, p[0], p[2]))) continue;
        const clump = 0.5 + 0.5 * Math.sin(p[0] * 0.021 + Math.sin(p[2] * 0.017) * 2) * Math.sin(p[2] * 0.024 + 1), high = m.high * (0.45 + 0.5 * random() + 0.4 * clump) * (d < 60 ? 0.55 + 0.45 * d / 60 : 1), way = random() * 6.283, lean = high * (0.12 + 0.42 * random()), bend = way + 1.2 + random(), w = m.wide * (0.7 + 0.6 * random()) * (share < 1 ? 1.35 : 1) / 2;
        const x = Math.cos(way) * w, z = Math.sin(way) * w, uv = [random(), random()], warm = random(), tone = put('colour'), tint = k => tone.map((q, i) => i > 2 ? 128 : Math.min(255, q * k * (i > 1 ? 0.36 : i ? 0.80 : k < 1 ? 0.62 : 0.72 + 0.34 * warm))), light = 1.0 + 0.38 * random();
        blades.push([[-x, -2, -z, 0.46 * light], [x, -2, z, 0.46 * light], [Math.cos(bend) * lean, high, Math.sin(bend) * lean, 1.50 * light]].map(([X, Y, Z, k], i) => ({ pos: [p[0] + X, p[1] + Y, p[2] + Z], uv: [uv[0] + i * 0.004, uv[1] + (i > 1 ? 0.02 : 0)], colour: tint(k), dir: [0, 127, 0, 0] })));
        if (random() < 0.02) { // a flower: a disc with a light middle, twice, at right angles, so that it shows from everywhere
          const kind = [[255, 175, 20], [255, 175, 20], [255, 95, 255], [255, 160, 255]][Math.floor(random() * 4)], r = 6 + 2.5 * random(), y = p[1] + high * 0.95, glow = Math.min(1, 0.35 + tone[1] / 128);
          const disc = (across, r, colour, out) => [[0, 1], [-0.87, 0.5], [0.87, 0.5], [-0.87, -0.5], [0.87, -0.5], [0, -1]].map(([h, v]) => ({ pos: [p[0] + (across ? h * r : out), y + v * r, p[2] + (across ? out : h * r)], uv, colour: [...colour.map(q => q * glow), 128], dir: [0, 127, 0, 0] }));
          for (const across of [false, true]) blades.push(disc(across, r, kind, 0), disc(across, r * 0.4, [255, 200, 200], 0.8), disc(across, r * 0.4, [255, 200, 200], -0.8)); } } }
    if (blades.length) { t.blades = blades; count += blades.length; } }
  return count;
}

// Triangles to strips, each as long as it gets
function strips(list) {
  const id = new Map(), num = p => { const k = [...p.pos.map(v => Math.round(v * 8)), ...p.uv.map(v => Math.round(v * 4096)), ...p.colour.map(Math.round)].join(); let n = id.get(k); if (n === undefined) { n = id.size; id.set(k, n); points.push(p); } return n; }, points = [], tris = list.map(t => t.map(num)).filter(t => t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]), sides = new Map(), used = new Array(tris.length).fill(false), out = [];
  const side = (a, b) => a < b ? a * 65536 + b : b * 65536 + a; tris.forEach((t, i) => { for (let k = 0; k < 3; k++) { const s = side(t[k], t[(k + 1) % 3]); (sides.get(s) || sides.set(s, []).get(s)).push(i); } });
  const run = (first, turn) => { const mine = new Set([first]), t = tris[first], s = [t[turn], t[(turn + 1) % 3], t[(turn + 2) % 3]]; for (;;) { const [a, b] = s.slice(-2), next = (sides.get(side(a, b)) || []).find(i => !used[i] && !mine.has(i)); if (next === undefined || s.length >= MOST) return [s, mine]; mine.add(next); s.push(tris[next].find(p => p !== a && p !== b)); } };
  const free = i => { let n = 0; for (let k = 0; k < 3; k++) n += (sides.get(side(tris[i][k], tris[i][(k + 1) % 3])) || []).filter(j => j !== i && !used[j]).length; return n; };
  for (;;) { let start = -1, least = 99; for (let i = 0; i < tris.length; i++) if (!used[i]) { const n = free(i); if (n < least) { least = n; start = i; if (n < 2) break; } } if (start < 0) break; let best = null; for (let k = 0; k < 3; k++) { const r = run(start, k); if (!best || r[0].length > best[0].length) best = r; } for (const i of best[1]) used[i] = true; out.push(best[0].map(n => points[n])); }
  return out;
}

function encode(t) {
  const groups = [[]]; let room = MOST; for (const s of strips(t.out || t.faces.map(f => f.c)).sort((a, b) => b.length - a.length)) { let g = groups.find(g => g.reduce((n, x) => n + x.length, 0) + s.length <= MOST); if (!g) groups.push(g = []); g.push(s); }
  if (t.blades) { const place = new Map(); for (const b of t.blades) { const k = Math.floor(b[0].pos[0] / 500) + ',' + Math.floor(b[0].pos[2] / 500), l = place.get(k) || []; l.push(b); place.set(k, l); } for (const l of place.values()) for (let i = 0; i < l.length;) { const g = []; for (let n = 0; i < l.length && n + l[i].length <= MOST; i++) { g.push(l[i]); n += l[i].length; } groups.push(g); }; }
  const words = [], w = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); words.push(b); }; for (const c of t.other) w(c);
  for (const g of groups) { const p = g.flatMap(s => s.map((v, i) => ({ ...v, first: i < 2 }))), n = p.length; if (!n) continue; const head = Buffer.from(t.head); for (let k = 0; k < 3; k++) { head.writeFloatLE(Math.min(...p.map(v => v.pos[k])), k * 4); head.writeFloatLE(Math.max(...p.map(v => v.pos[k])), 16 + k * 4); } head.writeUInt32LE(n, 0x28); head.writeUInt32LE((head.readUInt32LE(0x30) & ~0x7fff | n) >>> 0, 0x30);
    w(0x01000404); w(0x6c040000 | t.base); words.push(head); w(0x01000104); w(0x64000000 | n << 16 | t.base + 4); const f = l => { const b = Buffer.alloc(l.length * 4); l.forEach((v, i) => b.writeFloatLE(v, i * 4)); words.push(b); }, c = l => words.push(Buffer.from(l.map(v => Math.round(v) & 255)));
    f(p.flatMap(v => v.uv)); w(0x6e004000 | n << 16 | t.base + 5); c(p.flatMap(v => v.colour)); w(0x68000000 | n << 16 | t.base + 6); f(p.flatMap(v => v.pos)); w(0x6e000000 | n << 16 | t.base + 7); c(p.flatMap(v => [...scale(unit(v.dir.slice(0, 3)), 127), v.first ? 255 : 0])); w(0x04000000 | t.base); w(0x14000007); }
  return { bytes: Buffer.concat(words), points: groups.reduce((n, g) => n + g.reduce((m, s) => m + s.length, 0), 0) };
}

module.exports = { batches, round, encode };
if (require.main === module) {
  const [, , iso, out, pattern = '^m_sb_race'] = process.argv, d = pictures(iso), base = d.all.find(f => /ALLPAKS/.test(f.name)).at, names = new Map(d.files.map(f => [f.id >>> 0, f.name])), seen = new Set(), found = [], want = new RegExp(pattern);
  for (const pack of index(d.read, base, 2048)) for (const f of index(d.read, pack.at, 16)) { if (f.kind !== 1 || f.sub === 0 || !want.test(f.name) || seen.has(f.id + f.name)) continue; seen.add(f.id + f.name);
    const b = d.read(f.at, f.size), list = batches(b, names); round(list); const m = meadows.find(m => m.model.test(f.name)), blades = m ? grass(list, m) : 0; let before = 0, after = 0, n = 0; for (const t of list) if (t.out || t.blades) { const e = encode(t); n++; before += t.points.length; after += e.points; found.push([b.subarray(t.at, t.end), e.bytes]); } console.log(`${f.name}: ${n} of ${list.length} batches, ${before} -> ${after} points${blades ? `, ${blades} blades of grass` : ''}`); }
  // File: "OTMD", version, number; then for each its length, that of the replacement, and both
  const n = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; }; fs.writeFileSync(out, Buffer.concat([Buffer.from('OTMD'), n(1), n(found.length), ...found.flatMap(([a, b]) => [n(a.length), n(b.length), a, b])]));
}
