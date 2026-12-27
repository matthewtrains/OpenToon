// The Z's to collect in Krusty Krab: a wheel of two bottle caps on a copper tube, with a Z in it. The game shows it as a flat
// picture of 4 x 4 angles, half a turn. Here the wheel is a solid shape, seen from the same 16 angles and lit from the same side.
const { Worker, isMainThread, workerData } = require('worker_threads'), os = require('os');
const clamp = v => Math.max(0, Math.min(1, v)), mix = (a, b, t) => a + (b - a) * t, step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const CAP = 0, TUBE = 1, LETTER = 2, TEETH = 17, EYE = 3.9, LIGHT = unit([0.62, 0.62, 0.48]);

// Distance to the nearest surface, with x and y across the wheel and z along its axis; `part` says which part it is
let part = 0;
const soft = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1 - h); };
const bar = (x, y, z, ax, ay, bx, by, r, s) => { const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)); return Math.hypot(x - ax - dx * t, y - ay - dy * t, z) - mix(r, s, t); };
function shape(x, y, z) {
  const r = Math.hypot(x, y), side = Math.abs(z), high = side - 0.32;
  const tube = Math.max(Math.abs(r - 0.655) - 0.028, side - 0.33) * 0.95;
  let cap = Math.hypot(Math.max(0, Math.abs(r - 0.71) - 0.10), high) - 0.10;
  if (cap < 0.12) { // teeth, bent outwards at their tips
    const a = Math.atan2(y, x) * TEETH / (2 * Math.PI) + (z > 0 ? 0 : 0.37), t = 0.5 + 0.5 * Math.cos(2 * Math.PI * a), outer = 0.778 + 0.075 * step(0.05, 0.95, t), bend = 0.35 + 0.04 * step(0.70, 0.85, r) * t - 0.03 * (1 - t) * step(0.68, 0.78, r);
    const u = Math.abs(r - (outer + 0.63) / 2) - (outer - 0.63) / 2 + 0.02, v = Math.abs(side - bend) - 0.012; cap = (Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(0, Math.max(u, v)) - 0.02) * 0.62;
    const lip = Math.hypot(r - 0.638, side - 0.372) - 0.032; cap = soft(cap, lip * 0.9, 0.02); }
  let letter = 9; if (r < 0.75 && side < 0.4) { const Z = z * 0.72;
    letter = soft(soft(bar(x, y, Z, -0.31, 0.31, 0.19, 0.36, 0.115, 0.150), bar(x, y, Z, 0.16, 0.34, -0.20, -0.33, 0.160, 0.160), 0.05), bar(x, y, Z, -0.20, -0.35, 0.34, -0.29, 0.155, 0.115), 0.05) * 0.95; }
  else letter = Math.max(0.05, Math.min(r - 0.6, 9));
  const near = Math.min(tube, cap, letter); part = near === cap ? CAP : near === tube ? TUBE : LETTER; return near;
}
// What a polished surface mirrors: a bright window up on the right, a paler sky above, and dark below
const mirror = d => { const w = dot(d, unit([0.45, 0.80, 0.42])), l = dot(d, unit([-0.85, 0.15, 0.5])); return 0.10 + 0.32 * step(-0.2, 0.9, d[1]) + 1.25 * step(0.86, 0.95, w) + 0.35 * step(0.90, 0.97, l); };
const grain = (x, n) => { const i = Math.floor(x * n), f = x * n - i, h = k => { const v = Math.sin((k % n + n) % n * 127.1 + n) * 43758.5453; return v - Math.floor(v); }; return mix(h(i), h(i + 1), f * f * (3 - 2 * f)); };

function paint(look, which, at, n, seen, open) {
  const lit = Math.max(0, dot(n, LIGHT)), half = unit([LIGHT[0] + seen[0], LIGHT[1] + seen[1], LIGHT[2] + seen[2]]), k = 2 * dot(n, seen), shine = mirror([k * n[0] - seen[0], k * n[1] - seen[1], k * n[2] - seen[2]]), edge = Math.pow(1 - Math.max(0, dot(n, seen)), 4);
  let base = look[which], metal = which === LETTER || look.gold ? 0.75 : which === TUBE ? 0.35 : 0, gloss = which === TUBE && !look.gold ? 30 : 90;
  if (which === TUBE) { const a = Math.atan2(at[1], at[0]) / (2 * Math.PI) + 0.5, streak = 0.55 * grain(a, 23) + 0.45 * grain(a, 90), paintEdge = step(0.10, 0.02, 0.33 - Math.abs(at[2]) + 0.05 * (streak - 0.5)); // paint has run onto the copper
    base = base.map((c, i) => mix(c * (0.72 + 0.56 * streak), look[CAP][i] * 0.8, paintEdge * 0.8)); }
  const light = (0.34 + 0.16 * n[1] + 0.86 * lit) * mix(0.45, 1, open), spot = Math.pow(Math.max(0, dot(n, half)), gloss) * (which === TUBE ? 0.35 : 0.8);
  return base.map(c => { const r = shine * open * (metal ? c / 255 * metal * 1.1 + 0.05 : 0.10 + 0.5 * edge); return c * light * (1 - 0.35 * metal) + 255 * (r + spot * open * (metal ? mix(1, c / 255, 0.4) : 1)); });
}

const looks = {
  newzees: { [CAP]: [48, 185, 90], [TUBE]: [128, 78, 44], [LETTER]: [255, 222, 40] },
  newzees_red: { [CAP]: [205, 36, 34], [TUBE]: [128, 78, 44], [LETTER]: [255, 222, 40] },
  newzees_gold_glow: { [CAP]: [250, 188, 30], [TUBE]: [176, 118, 22], [LETTER]: [255, 196, 28], gold: true },
};

// One angle in all colours: premultiplied colour and cover, `size` pixels wide, with 2 x 2 samples in each
function angle(i, size, names, put) {
  const turn = (i - 8) * Math.PI / 16, c = Math.cos(turn), s = Math.sin(turn), sub = 2, eye = [-s * EYE, 0, c * EYE], out = names.map(() => [0, 0, 0]);
  const sideways = (x, z) => [x * c - z * s, x * s + z * c]; // from the picture to the wheel
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let cover = 0; out.forEach(o => o.fill(0));
    for (let q = 0; q < sub * sub; q++) {
      const X = ((x + (q % sub + 0.5) / sub) / size * 2 - 1) * 1.06, Y = (1 - (y + (Math.floor(q / sub) + 0.5) / sub) / size * 2) * 1.06; if (X * X + Y * Y > 0.95) continue;
      const d0 = unit([X, Y, -EYE]), [dx, dz] = sideways(d0[0], d0[2]), dy = d0[1]; let t = EYE - 0.97, hit = false;
      for (let k = 0; k < 90 && t < EYE + 0.97; k++) { const v = shape(eye[0] + dx * t, dy * t, eye[2] + dz * t); if (v < 0.0012) { hit = true; break; } t += v; }
      if (!hit) continue; const px = eye[0] + dx * t, py = dy * t, pz = eye[2] + dz * t, which = (shape(px, py, pz), part), e = 0.003;
      const g = unit([shape(px + e, py, pz) - shape(px - e, py, pz), shape(px, py + e, pz) - shape(px, py - e, pz), shape(px, py, pz + e) - shape(px, py, pz - e)]);
      let open = 1; for (const h of [0.03, 0.08, 0.17]) open -= Math.max(0, h - shape(px + g[0] * h, py + g[1] * h, pz + g[2] * h)) * 0.55 / h * 0.7; open = clamp(open);
      const n = [g[0] * c + g[2] * s, g[1], -g[0] * s + g[2] * c], seen = [-d0[0], -d0[1], -d0[2]]; cover++;
      names.forEach((name, k) => { const v = paint(looks[name], which, [px, py, pz], n, seen, open); for (let z = 0; z < 3; z++) out[k][z] += Math.min(255, v[z]); });
    }
    put(x, y, cover, out);
  }
}

if (!isMainThread && workerData && workerData.wheel) {
  const { size, names, next, done, cells } = workerData, count = new Int32Array(next);
  for (let i; (i = Atomics.add(count, 0, 1)) < 16;) { const W = size * 4, X = i % 4 * size, Y = (i >> 2) * size;
    angle(i, size, names, (x, y, cover, out) => out.forEach((v, k) => { const o = ((Y + y) * W + X + x) * 4, p = cells[k]; for (let z = 0; z < 3; z++) p[o + z] = cover ? Math.round(v[z] / cover) : 0; p[o + 3] = Math.round(cover * 32); })); }
  Atomics.add(new Int32Array(done), 0, 1); Atomics.notify(new Int32Array(done), 0);
} else {
  let ready;
  module.exports = (t, scale) => {
    const names = Object.keys(looks), size = 64 * scale, W = size * 4;
    if (!ready) { const next = new SharedArrayBuffer(4), done = new SharedArrayBuffer(4), cells = names.map(() => new Uint8Array(new SharedArrayBuffer(W * W * 4))), many = Math.max(1, Math.min(8, os.cpus().length >> 1)), d = new Int32Array(done);
      for (let i = 0; i < many; i++) new Worker(__filename, { workerData: { wheel: true, size, names, next, done, cells } });
      for (let v; (v = Atomics.load(d, 0)) < many;) Atomics.wait(d, 0, v); ready = cells; }
    const data = Buffer.from(ready[names.indexOf(t.name)]), base = looks[t.name][CAP], w = t.width; // beside the wheel: the original's faint glow, and a fitting colour for the soft edge
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; if (data[o + 3] === 128) continue; const i = (Math.floor(y / scale) * w + Math.floor(x / scale)) * 4; if (!data[o + 3]) for (let z = 0; z < 3; z++) data[o + z] = base[z] * 0.45; }
    return { width: W, height: W, data };
  };
}
