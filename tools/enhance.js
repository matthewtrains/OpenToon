// node enhance.js <disc.iso> <enhanced.pack> [folder for PNGs]: makes the textures of the Enhanced preset, which replace the upscaled ones.
// They are drawn here, not enlarged: a new surface, with the shapes and colours of the game's own texture on top.
const fs = require('fs'), path = require('path'), { hash, uploaded, uploadedPalette, bc7, pictures } = require('./upscale.js'), SCALE = 8;

// What to draw, by the name of the texture on the disc
const recipes = [
  { names: /^hotrod_(roadtexture|road_line|roadmarkings|roadlines|road_start|roadsideturns|roadsideturnstga)$/, base: [99, 105, 107], surface: asphalt, wet: damp },
  { names: /^hotrod_sand(texture|edge)$/, base: [118, 160, 60], whole: grass }, // the pale ground beside the road, which the game tints green
  { names: /^hotrod_start_banner$/, scale: 32, shapes: 'banner' },
  { names: /^hud_(speedo|lapdial|timerbar|timerbar_extender|pipe1|pipe1_zeepickup|pipe1_bmovie|newneedle|bubble)$/, shapes: 'display' },
  { names: /^hotrod_greymetal_check$/, scale: 16, shapes: 'wall' },
  { names: /^newzees(_red|_gold_glow)?$/, shapes: 'pickup' },
  { names: /^spark hot$/, shapes: 'fire' }, // the fire of the rockets
];


// The things that give light, with how much. Their light has the colour of the texture.
const lights = [
  { names: /^(hotrod_(red_flame|windflames|wallredflames|flameeffect|greenflame|flamered)|t_hotrod_(torchflames|flames2)|t_carfire_flame|t_rocket[_ ]flame.*|t_explosionfire.*|freefall_torch_flame01|t_comichero_torchflames)$/, strength: 1.3 },
  { names: /^(hotrod_carflame_alt|hotrod_boost|t_chase_tankglow_fx|t_hotrod_tyre_bounce_spark|spark vhot|testsprk2)$/, strength: 1.6 },
  { names: /^spark hot$/, strength: 0.4 },
];

const mix = (a, b, t) => a + (b - a) * t, clamp = v => Math.max(0, Math.min(1, v)), step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const random = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
// Noise from 0 to 1 that repeats after n cells, for x and y from 0 to 1
function noise(x, y, n, s) { const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y), f = X - i, g = Y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), at = (a, b) => random((i + a) % n, (j + b) % n, s); return mix(mix(at(0, 0), at(1, 0), u), mix(at(0, 1), at(1, 1), u), v); }
const layers = (x, y, n, s, count) => { let sum = 0, size = 0.5, total = 0; for (let k = 0; k < count; k++, n *= 2, size /= 2) { sum += size * noise(x, y, n, s + k); total += size; } return sum / total; };
// Stones in a grid of n: the distance to the nearest one, and its number
function stones(x, y, n, s) { const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y); let best = 9, id = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const c = (i + a + n) % n, d = (j + b + n) % n, dx = i + a + random(c, d, s) - X, dy = j + b + random(c, d, s + 1) - Y, r = dx * dx + dy * dy; if (r < best) { best = r; id = random(c, d, s + 2); } } return [Math.sqrt(best), id]; }

// Brightness (1 = the original's), and how much paint has worn off there. Repeats at the edges, so that all parts of the road fit together.
// No cracks or other single marks: the game mirrors the texture in the middle of the road, which turns them into figures.
function asphalt(x, y) {
  const [d, id] = stones(x, y, 150, 11), [e, small] = stones(x, y, 330, 21), wide = layers(x, y, 3, 31, 4), rough = layers(x, y, 24, 41, 3);
  let light = 0.80 + 0.20 * (wide - 0.5) + 0.26 * (rough - 0.5);
  light += (step(0.62, 0.20, d) * (0.10 + 0.62 * (id - 0.42)) + 0.20 * (small - 0.5) * step(0.7, 0.2, e)); light *= 1 - 0.38 * step(0.50, 0.85, d);
  if (id > 0.93) light += 0.30 * step(0.45, 0.15, d); // a few pale ones
  return [Math.max(0.12, light), clamp(step(0.56, 0.78, rough * 0.6 + wide * 0.4 + 0.22 * (small - 0.5)))];
}

// Short blades, lying in all directions, the later ones over the earlier. Kept near the base colour, as the game tints it. Repeats at the edges.
let lawn; function grass(px, py) {
  const N = 1024; if (!lawn) {
    lawn = new Float32Array(N * N * 3); const count = 42000, tone = (x, y) => 0.86 + 0.28 * layers(x, y, 4, 81, 3);
    for (let i = 0; i < N * N; i++) { const l = 0.42 * tone(i % N / N, Math.floor(i / N) / N); lawn[i * 3] = l * 0.9; lawn[i * 3 + 1] = l; lawn[i * 3 + 2] = l * 0.9; }
    for (let k = 0; k < count; k++) {
      const r = c => random(k, c, 91), x = r(0) * N, y = r(1) * N, clump = noise(x / N, y / N, 14, 95) * 9, angle = clump + (r(2) - 0.5) * 2.4, length = 26 + 40 * r(3), bend = (r(4) - 0.5) * 1.3, wide = 2.0 + 1.8 * r(5), top = tone(x / N, y / N) * (0.72 + 0.62 * r(6)) * (0.75 + 0.4 * k / count);
      const dry = r(7) > 0.965, colour = dry ? [1.32, 1.02, 0.72] : [0.86 + 0.26 * r(8), 1.0 + 0.05 * r(9), 0.72 + 0.3 * r(10)]; let X = x, Y = y;
      for (let s = 0; s <= length; s++) { const u = s / length, a = angle + bend * u, half = wide * (1 - u * u) + 0.4; X += Math.cos(a); Y += Math.sin(a);
        for (let q = -Math.ceil(half); q <= half; q++) { const cover = Math.min(1, half - Math.abs(q) + 0.3); if (cover <= 0) continue; const o = ((Math.round(Y + Math.cos(a) * q) + N) % N * N + (Math.round(X - Math.sin(a) * q) + N) % N) * 3, l = top * (0.45 + 0.75 * u) * (q < 0 ? 1.07 : 0.90) * (Math.abs(q) < 0.6 ? 0.94 : 1); for (let c = 0; c < 3; c++) lawn[o + c] = mix(lawn[o + c], l * colour[c], cover); } }
    }
    for (let c = 0; c < 3; c++) { let sum = 0; for (let i = c; i < lawn.length; i += 3) sum += lawn[i]; const even = N * N / sum; for (let i = c; i < lawn.length; i += 3) lawn[i] = mix(1, lawn[i] * even, 0.75); } // on average the base colour
  }
  const o = (py % N * N + px % N) * 3; return [lawn[o], lawn[o + 1], lawn[o + 2]];
}

// How wet the road is there, from 0 to 1: a few flat patches with soft edges, and otherwise a trace.
function damp(x, y) { const bend = layers(x, y, 6, 205, 3) - 0.5, v = layers((x + bend * 0.12 + 1) % 1, (y + bend * 0.12 + 1) % 1, 2, 211, 4); return 0.12 + 0.88 * step(0.665, 0.74, v); }

function draw(t, recipe) {
  if (recipe.shapes) return art[recipe.shapes](t, recipe.scale || SCALE);
  const { width: w, height: h, rgba } = t, W = w * SCALE, H = h * SCALE, out = Buffer.alloc(W * H * 4), n = w * h, paint = new Float32Array(n), see = new Float32Array(n), full = 255;
  for (let i = 0; i < n; i++) { const c = [0, 1, 2].map(k => rgba[i * 4 + k] - recipe.base[k]); paint[i] = step(26, 46, Math.max(...c.map(Math.abs))); see[i] = rgba[i * 4 + 3] / full; }
  const wrap = (v, m) => (v + m) % m, clear = see.some(v => v < 0.95), soft = clear && !see.some(v => v > 0.3), k = [-1, 0, 1, 2];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = (x + 0.5) / SCALE - 0.5, Y = (y + 0.5) / SCALE - 0.5, i = Math.floor(X), j = Math.floor(Y); let p = 0, a = 0, sum = 0, near = 0, r = 0, g = 0, b = 0;
    for (const v of k) for (const u of k) { const q = wrap(j + v, h) * w + wrap(i + u, w), dx = i + u - X, dy = j + v - Y, f = Math.exp(-(dx * dx + dy * dy) * 1.1); sum += f; p += f * paint[q]; a += f * see[q]; const c = f * paint[q] + 1e-9; near += c; r += c * rgba[q * 4]; g += c * rgba[q * 4 + 1]; b += c * rgba[q * 4 + 2]; }
    p /= sum; a /= sum; if (recipe.whole) { const o = (y * W + x) * 4; recipe.whole(x, y).forEach((l, z) => { out[o + z] = Math.round(Math.max(0, Math.min(255, recipe.base[z] * l))); }); out[o + 3] = Math.round(128 * (clear ? step(0.35, 0.65, a) : a)); continue; }
    const [light, worn] = recipe.surface((x + 0.5) / W, (y + 0.5) / H), covered = step(0.40, 0.60, p) * (1 - 0.8 * worn * step(60, 120, (r + g + b) / near / 3)), grain = 0.90 + 0.22 * (light - 0.8), o = (y * W + x) * 4;
    [r, g, b].forEach((c, z) => { out[o + z] = Math.round(Math.max(0, Math.min(255, mix(recipe.base[z] * light, c / near * grain, covered)))); });
    if (recipe.wet && (!clear || !soft && a > 0.9)) { out[o + 3] = 129 + Math.round(6 * recipe.wet((x + 0.5) / W, (y + 0.5) / H)); continue; } // see scene_gather.comp
    out[o + 3] = Math.round(128 * (clear && !soft ? step(0.35, 0.65, a) : a)); // 128 is opaque on the PS2
  }
  return { width: W, height: H, data: out };
}
const half = (p, w, h) => { const W = w >> 1, H = h >> 1, o = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) { const i = (y * 2 * w + x * 2) * 4 + c; o[(y * W + x) * 4 + c] = p[i] + p[i + 4] + p[i + w * 4] + p[i + w * 4 + 4] + 2 >> 2; } return o; };
// The PS2 picks the smaller version for its own resolution, which leaves these a little too sharp from the second one on.
const calm = (p, w, h) => { const o = Buffer.alloc(p.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let s = 0; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) s += p[(((y + v + h) % h) * w + (x + u + w) % w) * 4 + c] * (2 - Math.abs(u)) * (2 - Math.abs(v)); o[(y * w + x) * 4 + c] = s + 8 >> 4; } return o; };

const art = { ...require('./enhance-art.js')({ mix, step, layers, random }), display: require('./enhance-hud.js')({ mix, step, layers }), pickup: require('./enhance-pickup.js') };

module.exports = { recipes, draw, tools: { mix, step, layers, random } };
if (require.main === module) {
  const [, , iso, out, show] = process.argv, disc = pictures(iso), made = new Map(); if (show) fs.mkdirSync(show, { recursive: true });
  for (const f of disc.files) { const recipe = recipes.find(r => r.names.test(f.name)); if (!recipe) continue;
    for (const t of f.textures(disc.read(f.at, f.size))) { const id = [...hash(uploaded(t)), ...hash(uploadedPalette(t))], key = id.join(); if (made.has(key)) continue;
      let { width: w, height: h, data: p } = draw(t, recipe); if (show) fs.writeFileSync(path.join(show, t.name + '.png'), require('./trb.js').png(w, h, Buffer.from(p.map((v, i) => i % 4 === 3 ? 255 : v))));
      const levels = []; for (;;) { levels.push(bc7(levels.length ? calm(p, w, h) : p, w, h)); if (w <= 4 || h <= 4) break; p = half(p, w, h); w >>= 1; h >>= 1; }
      made.set(key, { t, id, levels, scale: recipe.scale || SCALE }); console.log(t.name); } }
  const lamps = new Map();
  for (const f of disc.files) { const l = lights.find(l => l.names.test(f.name)); if (!l) continue; for (const t of f.textures(disc.read(f.at, f.size))) { const sum = [0, 0, 0]; for (let i = 0; i < t.rgba.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += t.rgba[i + c] * t.rgba[i + 3] * Math.max(t.rgba[i], t.rgba[i + 1], t.rgba[i + 2]); const top = Math.max(...sum, 1);
    lamps.set([...hash(uploaded(t)), ...hash(uploadedPalette(t))].map(v => (v >>> 0).toString(16).padStart(8, "0")).join(""), sum.map(v => (v / top * l.strength).toFixed(3)).join(" ") + " " + t.name); } }
  fs.writeFileSync(path.join(path.dirname(out), "enhanced.lights"), [...lamps].map(e => e.join(" ")).join("\n") + "\n");
  const list = [...made.values()]; let at = 16 + list.length * 40; const head = Buffer.alloc(at); head.write('OTTX'); head.writeUInt32LE(1, 4); head.writeUInt32LE(list.length, 8);
  list.forEach(({ t, id, levels, scale }, i) => { const o = 16 + i * 40, size = levels.reduce((s, l) => s + l.length, 0); id.forEach((v, k) => head.writeUInt32LE(v >>> 0, o + k * 4)); head.writeUInt16LE(t.width, o + 16); head.writeUInt16LE(t.height, o + 18); head.writeUInt16LE(scale, o + 20); head.writeUInt16LE(levels.length, o + 22); head.writeBigUInt64LE(BigInt(at), o + 24); head.writeUInt32LE(size, o + 32); head.writeUInt32LE(t.type, o + 36); at += size; });
  fs.writeFileSync(out + '.part', Buffer.concat([head, ...list.flatMap(m => m.levels)])); fs.renameSync(out + '.part', out); console.log(`${list.length} textures, ${(at / 1e6).toFixed(0)} MB`);
}
