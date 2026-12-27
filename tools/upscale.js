// node upscale.js <disc.iso> <out.pack> <work folder> <realesrgan folder>: makes the 4x texture pack from the player's own disc.
// The game recognises a texture by what it uploads to the PS2's graphics memory, so the pack is indexed by a hash of that.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), { Worker, isMainThread, workerData, parentPort } = require('worker_threads'), { textures, png } = require('./trb.js'), letters = require('./letters.js');
const zlib = require('zlib'), SCALE = 4, PAD = 16, os = require('os');

// The same as ContentHash in texture_replacer.cpp
function hash(b) { let x = 0x9E3779B1 | 0, y = 0x85EBCA77 | 0; for (let i = 0; i + 8 <= b.length; i += 8) { x = Math.imul(x ^ b.readInt32LE(i), 0x9E3779B1); x ^= x >>> 15; y = Math.imul(y ^ b.readInt32LE(i + 4) ^ x, 0x85EBCA77); y ^= y >>> 13; } return [x >>> 0, y >>> 0]; }

// Where pixels sit in the PS2's memory: [x, y, width in 64s] -> byte, or half byte for 16 colours
const bits = (v, ...m) => m.reduce((r, [from, to]) => r | (v >> from & 1) << to, 0);
const at32 = (x, y, w) => ((y >> 5) * w + (x >> 6)) * 8192 + (bits(x >> 3, [0, 0], [1, 2], [2, 4]) | bits(y >> 3, [0, 1], [1, 3])) * 256 + (y >> 1 & 3) * 64 + (bits(x, [0, 0], [1, 2], [2, 3]) | (y & 1) << 1) * 4;
const at16 = (x, y, w) => ((y >> 6) * w + (x >> 6)) * 8192 + (bits(y >> 3, [0, 0], [1, 2], [2, 4]) | bits(x >> 4, [0, 1], [1, 3])) * 256 + (y >> 1 & 3) * 64 + (bits(x, [3, 0], [0, 1], [1, 3], [2, 4]) | (y & 1) << 2) * 2;
const at8 = (x, y, w) => ((y >> 6) * (w >> 1) + (x >> 7)) * 8192 + (bits(x >> 4, [0, 0], [1, 2], [2, 4]) | bits(y >> 4, [0, 1], [1, 3])) * 256 + (y >> 2 & 3) * 64 + (bits(y, [1, 0], [0, 3]) | bits(x, [3, 1], [0, 2], [1, 4]) | ((x >> 2 ^ y >> 1 ^ y >> 2) & 1) << 5);
const at4 = (x, y, w) => (((y >> 7) * (w >> 1) + (x >> 7)) * 8192 + (bits(y >> 4, [0, 0], [1, 2], [2, 4]) | bits(x >> 5, [0, 1], [1, 3])) * 256 + (y >> 2 & 3) * 64) * 2 + (bits(y, [1, 0], [0, 4]) | bits(x, [3, 1], [4, 2], [0, 3], [1, 5]) | ((x >> 2 ^ y >> 1 ^ y >> 2) & 1) << 6);

// The game stores 256 colours through a 32-bit picture and 16 colours through a 16-bit one, each a quarter of the pixels
function uploaded(t) {
  if (t.stored) return t.data; // stored the way it goes up
  if (t.type === 7) return uploaded({ type: 3, width: t.width / 2, height: t.height / 2, data: t.data }); // the PS2 then unpacks it by drawing
  if (t.type !== 3 && t.type !== 4) return t.data;
  const { width: w, height: h, data } = t, wide = Math.max(2, w >> 6), small = Math.max(1, w >> 7), memory = Buffer.alloc((Math.ceil(h / (t.type === 4 ? 128 : 64)) * Math.ceil(w / 128) + 1) * 8192), size = t.type === 3 ? 4 : 2, out = Buffer.alloc(w * h / 4 * size);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (t.type === 3) memory[at8(x, y, wide)] = data[i]; else { const a = at4(x, y, wide); memory[a >> 1] |= (data[i >> 1] >> (i & 1) * 4 & 15) << (a & 1) * 4; }
  for (let y = 0, p = 0; y < h / 2; y++) for (let x = 0; x < w / 2; x++, p += size) { const a = (size === 4 ? at32 : at16)(x, y, small); memory.copy(out, p, a, a + size); }
  return out;
}
function uploadedPalette(t) { // 256 colours go up as 16x16, with the middle rows of each 32 swapped
  if (!t.palette || t.type === 7) return Buffer.alloc(0); if (t.type !== 3 || t.stored) return t.palette;
  const n = t.palette.length / 256, out = Buffer.alloc(t.palette.length); for (let i = 0; i < 256; i++) t.palette.copy(out, (i & ~24 | (i & 8) << 1 | (i & 16) >> 1) * n, i * n, i * n + n); return out;
}

function pictures(iso, file) { // every texture of the disc, once
  const fd = fs.openSync(iso, 'r'), read = (o, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, o); return b; };
  const files = [], walk = (base, lba, size, name) => { const b = read(base + lba * 2048, size); for (let p = 0; p + 33 < b.length;) { if (!b[p]) { p = (Math.floor(p / 2048) + 1) * 2048; continue; } const l = b.readUInt32LE(p + 2), n = b.readUInt32LE(p + 10), id = b.toString('latin1', p + 33, p + 33 + b[p + 32]).split(';')[0]; if (b[p + 32] > 1 || b[p + 33] > 1) { if (b[p + 25] & 2) walk(base, l, n, name + id + '/'); else files.push({ name: name + id, at: base + l * 2048, size: n }); } p += b[p]; } };
  const root = base => { const v = read(base + 32768, 2048); walk(base, v.readUInt32LE(158), v.readUInt32LE(166), ''); };
  root(0); const inner = files.find(f => f.name === 'DATA.ISO'); if (inner) root(inner.at);
  const packs = files.find(f => /ALLPAKS\.PS2$/i.test(f.name)); if (packs) return { read, all: files, files: require('./blitz.js').textureFiles(read, packs.at) };
  return { read, all: files, files: files.filter(f => /\.(TRB|TTL)$/i.test(f.name)).map(f => ({ ...f, textures })) };
}

// Colours of see-through pixels are never seen, but they would bleed into the edges: spread the visible ones over them
function spread(rgba, w, h) {
  const out = Buffer.from(rgba), known = new Uint8Array(w * h); let left = 0; for (let i = 0; i < w * h; i++) { known[i] = rgba[i * 4 + 3] > 8 ? 1 : 0; left += !known[i]; } if (left === w * h) return out;
  for (let round = 0; left && round < 64; round++) { const add = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (known[i]) continue; let r = 0, g = 0, b = 0, n = 0; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X = x + u, Y = y + v; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (known[j]) { r += out[j * 4]; g += out[j * 4 + 1]; b += out[j * 4 + 2]; n++; } } if (n) add.push(i, r / n, g / n, b / n); } if (!add.length) break; for (let k = 0; k < add.length; k += 4) { const i = add[k]; out[i * 4] = add[k + 1]; out[i * 4 + 1] = add[k + 2]; out[i * 4 + 2] = add[k + 3]; known[i] = 1; left--; } }
  return out;
}
// A texture that continues over its own edge gets that continuation as a border, others their edge pixels
function repeats(p, w, h, across) {
  const n = across ? h : w, len = across ? w : h, px = (i, k, c) => p[(across ? i * w + k : k * w + i) * 4 + c]; let seam = 0, inside = 0; if (len < 8) return false;
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { seam += Math.abs(px(i, 0, c) - px(i, len - 1, c)); for (const k of [0, len >> 2, len >> 1, len - 2]) inside += Math.abs(px(i, k, c) - px(i, k + 1, c)) / 4; }
  return seam <= inside * 1.6 + n * 2;
}
function bordered(p, w, h, wrapX, wrapY) {
  const W = w + PAD * 2, H = h + PAD * 2, out = Buffer.alloc(W * H * 4), pick = (v, n, wrap) => wrap ? ((v % n) + n) % n : Math.min(n - 1, Math.max(0, v));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = (pick(y - PAD, h, wrapY) * w + pick(x - PAD, w, wrapX)) * 4; p.copy(out, (y * W + x) * 4, s, s + 4); }
  return { width: W, height: H, rgba: out };
}
function unpng(b) { // 8-bit RGB or RGBA
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = b[25] === 6 ? 4 : 3, parts = []; if (b[24] !== 8 || b[25] !== 6 && b[25] !== 2) throw new Error('unexpected PNG'); for (let p = 8; p < b.length;) { const s = b.readUInt32BE(p); if (b.toString('latin1', p + 4, p + 8) === 'IDAT') parts.push(b.subarray(p + 8, p + 8 + s)); p += s + 12; }
  const d = zlib.inflateSync(Buffer.concat(parts)), row = w * n, out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) { const f = d[y * (row + 1)], s = y * (row + 1) + 1, o = y * row; for (let i = 0; i < row; i++) { const a = i >= n ? out[o + i - n] : 0, u = y ? out[o + i - row] : 0; let v = 0; if (f === 1) v = a; else if (f === 2) v = u; else if (f === 3) v = a + u >> 1; else if (f === 4) { const c = i >= n && y ? out[o + i - row - n] : 0, q = a + u - c, A = Math.abs(q - a), B = Math.abs(q - u), C = Math.abs(q - c); v = A <= B && A <= C ? a : B <= C ? u : c; } out[o + i] = d[s + i] + v; } }
  return { width: w, height: h, channels: n, data: out };
}

// BC7, always mode 6: one line of colours with 16 steps per 4x4 block. Alpha is kept exact where the whole block has the same.
function bc7(p, w, h) {
  const bw = Math.max(1, w + 3 >> 2), bh = Math.max(1, h + 3 >> 2), out = Buffer.alloc(bw * bh * 16), weight = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64], v = new Float64Array(64), idx = new Uint8Array(16), e = new Int32Array(8), m = new Float64Array(4), axis = new Float64Array(4), cov = new Float64Array(16);
  for (let by = 0, o = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++, o += 16) {
    m.fill(0); for (let i = 0; i < 16; i++) { const s = (Math.min(h - 1, by * 4 + (i >> 2)) * w + Math.min(w - 1, bx * 4 + (i & 3))) * 4; for (let c = 0; c < 4; c++) m[c] += v[i * 4 + c] = p[s + c]; } for (let c = 0; c < 4; c++) m[c] /= 16;
    cov.fill(0); for (let i = 0; i < 16; i++) for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) cov[a * 4 + b] += (v[i * 4 + a] - m[a]) * (v[i * 4 + b] - m[b]); for (let a = 0; a < 4; a++) for (let b = 0; b < a; b++) cov[a * 4 + b] = cov[b * 4 + a];
    let big = 0; for (let c = 1; c < 4; c++) if (cov[c * 5] > cov[big * 5]) big = c; for (let c = 0; c < 4; c++) axis[c] = cov[big * 4 + c];
    for (let k = 0; k < 6; k++) { let x = 0; const n = [0, 0, 0, 0]; for (let a = 0; a < 4; a++) { for (let b = 0; b < 4; b++) n[a] += cov[a * 4 + b] * axis[b]; x = Math.max(x, Math.abs(n[a])); } if (!x) break; for (let a = 0; a < 4; a++) axis[a] = n[a] / x; }
    const len = axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2 + axis[3] ** 2; let lo = 0, hi = 0; if (len > 0) for (let i = 0; i < 16; i++) { let t = 0; for (let c = 0; c < 4; c++) t += (v[i * 4 + c] - m[c]) * axis[c]; t /= len; lo = Math.min(lo, t); hi = Math.max(hi, t); }
    for (let side = 0; side < 2; side++) { const t = side ? hi : lo, f = [0, 1, 2, 3].map(c => Math.min(255, Math.max(0, m[c] + axis[c] * t))); let best = Infinity, bit = 0; for (let q = 0; q < 2; q++) { let err = 0; for (let c = 0; c < 4; c++) { const z = Math.min(127, Math.max(0, Math.round((f[c] - q) / 2))) * 2 + q; err += (z - f[c]) ** 2 * (c === 3 && cov[15] === 0 ? 1000 : 1); } if (err < best) { best = err; bit = q; } } for (let c = 0; c < 4; c++) e[side * 4 + c] = Math.min(127, Math.max(0, Math.round((f[c] - bit) / 2))) * 2 + bit; }
    let dl = 0; for (let c = 0; c < 4; c++) dl += (e[4 + c] - e[c]) ** 2;
    for (let i = 0; i < 16; i++) { let t = 0; if (dl) { for (let c = 0; c < 4; c++) t += (v[i * 4 + c] - e[c]) * (e[4 + c] - e[c]); t = Math.min(64, Math.max(0, t / dl * 64)); } let k = Math.min(15, Math.max(0, Math.round(t * 15 / 64))); if (k < 15 && Math.abs(weight[k + 1] - t) < Math.abs(weight[k] - t)) k++; if (k && Math.abs(weight[k - 1] - t) < Math.abs(weight[k] - t)) k--; idx[i] = k; }
    let A = 0, B = 4; if (idx[0] > 7) { A = 4; B = 0; for (let i = 0; i < 16; i++) idx[i] = 15 - idx[i]; }
    let pos = 0; const put = (x, n) => { for (let i = 0; i < n; i++, pos++) if (x >> i & 1) out[o + (pos >> 3)] |= 1 << (pos & 7); };
    put(64, 7); for (let c = 0; c < 4; c++) { put(e[A + c] >> 1, 7); put(e[B + c] >> 1, 7); } put(e[A] & 1, 1); put(e[B] & 1, 1); put(idx[0], 3); for (let i = 1; i < 16; i++) put(idx[i], 4);
  }
  return out;
}
function half(p, w, h) { const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), out = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) { const g = (u, v) => p[(Math.min(h - 1, y * 2 + v) * w + Math.min(w - 1, x * 2 + u)) * 4 + c]; out[(y * W + x) * 4 + c] = g(0, 0) + g(1, 0) + g(0, 1) + g(1, 1) + 2 >> 2; } return out; }

// The upscaler smooths fine grain (sand, stone) away and shifts colours a little. What its picture lacks against the original goes
// back in, except along strong edges, where that would bring the steps of the original back.
const CUBIC = [0, 1, 2, 3].map(i => { const t = ((i + 0.5) / SCALE + 0.5) % 1, a = -0.5; return [a * t ** 3 - 2 * a * t * t + a * t, (a + 2) * t ** 3 - (a + 3) * t * t + 1, -(a + 2) * t ** 3 + (2 * a + 3) * t * t - a * t, a * t * t - a * t ** 3]; });
function restore(big, original) {
  const { width: w, height: h } = original, n = original.channels, m = big.channels, low = new Float32Array(w * h * 3), lack = new Float32Array(w * h * 3), clamp = (v, e) => v < 0 ? 0 : v >= e ? e - 1 : v;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let v = 0; v < SCALE; v++) for (let u = 0; u < SCALE; u++) s += big.data[((y * SCALE + v) * big.width + x * SCALE + u) * m + c]; low[(y * w + x) * 3 + c] = s / SCALE ** 2; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let edge = 0; for (let c = 0; c < 3; c++) edge = Math.max(edge, Math.abs(low[(y * w + clamp(x + 1, w)) * 3 + c] - low[(y * w + clamp(x - 1, w)) * 3 + c]) + Math.abs(low[(clamp(y + 1, h) * w + x) * 3 + c] - low[(clamp(y - 1, h) * w + x) * 3 + c]));
    const share = 1 - Math.min(1, Math.max(0, (edge - 30) / 50)); for (let c = 0; c < 3; c++) { const i = (y * w + x) * 3 + c; lack[i] = (original.data[(y * w + x) * n + c] - low[i]) * share; }
  }
  for (let y = 0; y < big.height; y++) for (let x = 0; x < big.width; x++) {
    const X = Math.floor((x + 0.5) / SCALE - 0.5), Y = Math.floor((y + 0.5) / SCALE - 0.5), wx = CUBIC[x % SCALE], wy = CUBIC[y % SCALE]; let r = 0, g = 0, b = 0;
    for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) { const i = (clamp(Y + v - 1, h) * w + clamp(X + u - 1, w)) * 3, k = wx[u] * wy[v]; r += lack[i] * k; g += lack[i + 1] * k; b += lack[i + 2] * k; }
    const o = (y * big.width + x) * m; [r, g, b].forEach((v, c) => { big.data[o + c] = Math.min(255, Math.max(0, big.data[o + c] + v + 0.5)); });
  }
  return big;
}

module.exports = { hash, uploaded, uploadedPalette, unpng, bc7, pictures, places: { at8, at4, at16 } };
const cores = () => Math.max(2, Math.min(12, os.cpus().length >> 1));
const split = (job, data, each) => new Promise((done, fail) => { const n = cores(); let left = n; for (let i = 0; i < n; i++) new Worker(__filename, { workerData: { ...data, job, i, n } }).on('message', each).on('error', fail).on('exit', () => --left || done()); });
const alpha = t => { for (let i = 3; i < t.rgba.length; i += 4) if (t.rgba[i] < 255) return true; return false; };

if (!isMainThread && workerData.job) {
  const { job, i, n, iso, work, list, model } = workerData;
  if (job === 'read') { // -> the pictures the upscaler gets
    const disc = pictures(iso), seen = new Set();
    for (let k = i; k < disc.files.length; k += n) for (const t of (() => { try { return disc.files[k].textures(disc.read(disc.files[k].at, disc.files[k].size)); } catch { return []; } })()) {
      const a = hash(uploaded(t)), b = hash(uploadedPalette(t)), id = [...a, ...b].map(v => v.toString(16).padStart(8, '0')).join(''); if (seen.has(id)) continue; seen.add(id);
      if (t.letters) { // needs no upscaler
        const file = `${work}/out/${id}.png`; if (!fs.existsSync(file)) fs.writeFileSync(file, png(t.width * letters.SCALE, t.height * letters.SCALE, letters.outlines(t)));
        parentPort.postMessage({ id, name: t.name, type: t.type, width: t.width, height: t.height, scale: letters.SCALE }); continue;
      }
      const wrapX = repeats(t.rgba, t.width, t.height, true), wrapY = repeats(t.rgba, t.width, t.height, false), see = alpha(t), file = `${work}/in/${id}.png`; if (fs.existsSync(file)) { parentPort.postMessage({ id }); continue; }
      const solid = Buffer.from(see ? spread(t.rgba, t.width, t.height) : t.rgba); for (let q = 3; q < solid.length; q += 4) solid[q] = 255; const c = bordered(solid, t.width, t.height, wrapX, wrapY);
      if (see) { const g = Buffer.alloc(t.rgba.length); for (let q = 0; q < g.length; q += 4) { g[q] = g[q + 1] = g[q + 2] = t.rgba[q + 3]; g[q + 3] = 255; } const m = bordered(g, t.width, t.height, wrapX, wrapY); fs.writeFileSync(`${work}/in/${id}.a.png`, png(m.width, m.height, m.rgba)); }
      fs.writeFileSync(file, png(c.width, c.height, c.rgba)); parentPort.postMessage({ id, name: t.name, type: t.type, width: t.width, height: t.height, see, wrapX, wrapY });
    }
  } else for (let k = i; k < list.length; k += n) { // -> compressed, with smaller versions
    const t = list[k]; if (t.scale) { let p = unpng(fs.readFileSync(`${work}/out/${t.id}.png`)).data, w = t.width * t.scale, h = t.height * t.scale; for (let q = 3; q < p.length; q += 4) p[q] = Math.round(p[q] * 128 / 255); const levels = []; for (;;) { levels.push(bc7(p, w, h)); if (w <= 4 || h <= 4) break; p = half(p, w, h); w >>= 1; h >>= 1; } parentPort.postMessage({ id: t.id, levels }); continue; }
    const colour = restore(unpng(fs.readFileSync(`${work}/out/${t.id}.png`)), unpng(fs.readFileSync(`${work}/in/${t.id}.png`))), mask = t.see ? unpng(fs.readFileSync(`${work}/out/${t.id}.a.png`)) : null; let w = t.width * SCALE, h = t.height * SCALE, p = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y + PAD * SCALE) * colour.width + x + PAD * SCALE, d = (y * w + x) * 4; for (let c = 0; c < 3; c++) p[d + c] = colour.data[s * colour.channels + c]; let a = mask ? mask.data[s * mask.channels] : 255; a = a >= 250 ? 255 : a <= 5 ? 0 : a; p[d + 3] = Math.round(a * 128 / 255); } // 128 is opaque on the PS2
    const levels = []; for (;;) { levels.push(bc7(p, w, h)); if (w <= 4 || h <= 4) break; p = half(p, w, h); w >>= 1; h >>= 1; } parentPort.postMessage({ id: t.id, levels });
  }
} else if (require.main === module) (async () => {
  const [, , iso, out, work, tool, model = 'realesr-animevideov3'] = process.argv, progress = part => console.log('@progress ' + part.toFixed(3)); for (const d of ['in', 'out']) fs.mkdirSync(path.join(work, d), { recursive: true });
  const start = Date.now(), say = text => console.log(`[${((Date.now() - start) / 1000).toFixed(0)}s] ${text}`), found = new Map(); await split('read', { iso, work }, t => { if (t.name) found.set(t.id, t); else if (!found.has(t.id)) found.set(t.id, null); });
  const index = path.join(work, 'textures.json'), old = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index)) : []; for (const t of old) if (found.get(t.id) === null) found.set(t.id, t); const list = [...found.values()].filter(Boolean); fs.writeFileSync(index, JSON.stringify(list)); say(`${list.length} textures`);
  if (process.env.READ_ONLY) return;
  const missing = list.filter(t => !fs.existsSync(`${work}/out/${t.id}.png`) || t.see && !fs.existsSync(`${work}/out/${t.id}.a.png`));
  const wanted = missing.reduce((n, t) => n + (t.see ? 2 : 1), 0), had = fs.readdirSync(path.join(work, 'out')).length, watch = setInterval(() => progress(0.08 + 0.5 * Math.min(1, (fs.readdirSync(path.join(work, 'out')).length - had) / Math.max(1, wanted))), 1000); progress(0.08);
  if (missing.length) { const code = await new Promise(done => spawn(path.join(tool, 'realesrgan-ncnn-vulkan.exe'), ['-i', path.join(work, 'in'), '-o', path.join(work, 'out'), '-m', path.join(tool, 'models'), '-n', model, '-s', '4', '-t', '200', '-f', 'png'], { stdio: 'ignore', windowsHide: true }).on('exit', done)); if (code) throw new Error('the upscaler stopped with ' + code); }
  clearInterval(watch); const lost = list.filter(t => !fs.existsSync(`${work}/out/${t.id}.png`) || t.see && !fs.existsSync(`${work}/out/${t.id}.a.png`)); if (lost.length) throw new Error(`the upscaler left out ${lost.length} textures`); say('upscaled');
  const temp = out + '.part', fd = fs.openSync(temp, 'w'), entries = []; let at = 16 + list.length * 40; const byId = new Map(list.map(t => [t.id, t]));
  await split('pack', { work, list }, m => { const t = byId.get(m.id), e = Buffer.alloc(40), size = m.levels.reduce((s, l) => s + l.length, 0); Buffer.from(t.id, 'hex').swap32().copy(e, 0); e.writeUInt16LE(t.width, 16); e.writeUInt16LE(t.height, 18); e.writeUInt16LE(t.scale || SCALE, 20); e.writeUInt16LE(m.levels.length, 22); e.writeBigUInt64LE(BigInt(at), 24); e.writeUInt32LE(size, 32); e.writeUInt32LE(t.type, 36); entries.push(e); if (entries.length % 50 === 0) progress(0.58 + 0.42 * entries.length / list.length); for (const l of m.levels) { fs.writeSync(fd, l, 0, l.length, at); at += l.length; } });
  const head = Buffer.alloc(16); head.write('OTTX'); head.writeUInt32LE(1, 4); head.writeUInt32LE(entries.length, 8); fs.writeSync(fd, Buffer.concat([head, ...entries]), 0, 16 + entries.length * 40, 0); fs.closeSync(fd); fs.renameSync(temp, out); say(`${entries.length} packed, ${(at / 1e6).toFixed(0)} MB`);
})().catch(e => { console.error('error: ' + e.message); process.exit(1); });
