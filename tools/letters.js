// Letters are one colour, and alpha says how much of each pixel they cover. That is enough to find their outline again, so they are
// not upscaled as a picture: this looks for the smoothest outline that covers the same pixels by the same amounts.
const WORK = 4, SCALE = 8, ROUNDS = 80, TOLERANCE = 0.3; // the game's letters only know quarters of a pixel, and mostly halves

// Along x or y: a small blur of radius 2
function blur(from, to, w, h, step) {
  const across = step === 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, at = across ? x : y, last = (across ? w : h) - 1, a = at > 0 ? i - step : i, b = at > 1 ? a - step : a, c = at < last ? i + step : i, d = at < last - 1 ? c + step : c;
    to[i] = from[i] * 0.375 + (from[a] + from[c]) * 0.25 + (from[b] + from[d]) * 0.0625;
  }
}
// Between the pixels, with straight lines
function enlarge(from, w, h, n, use) {
  for (let y = 0, i = 0; y < h * n; y++) {
    const Y = Math.max(0, (y + 0.5) / n - 0.5), j = Math.min(h - 1, Y | 0), k = Math.min(h - 1, j + 1), v = Math.min(1, Y - j);
    for (let x = 0; x < w * n; x++, i++) {
      const X = Math.max(0, (x + 0.5) / n - 0.5), l = Math.min(w - 1, X | 0), m = Math.min(w - 1, l + 1), u = Math.min(1, X - l);
      use(i, (from[j * w + l] * (1 - u) + from[j * w + m] * u) * (1 - v) + (from[k * w + l] * (1 - u) + from[k * w + m] * u) * v);
    }
  }
}

// t: a texture with letters -> its picture, SCALE times as large
function outlines(t) {
  const w = t.width; let h = t.height; let full = 1; for (let i = 3; i < t.rgba.length; i += 4) full = Math.max(full, t.rgba[i]);
  while (h > 8 && !t.rgba.subarray((h - 1) * w * 4, h * w * 4).some((v, i) => i % 4 === 3 && v)) h--; h = Math.min(t.height, h + 2);
  const cover = new Float32Array(w * h); for (let i = 0; i < w * h; i++) cover[i] = t.rgba[i * 4 + 3] / full;
  const W = w * WORK, H = h * WORK, shape = new Float32Array(W * H), other = new Float32Array(W * H), lack = new Float32Array(w * h); enlarge(cover, w, h, WORK, (i, v) => { shape[i] = v; });
  for (let round = 0; round < ROUNDS; round++) {
    blur(shape, other, W, H, 1); blur(other, shape, W, H, W);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0; for (let v = 0; v < WORK; v++) for (let u = 0; u < WORK; u++) sum += Math.min(1, Math.max(0, (shape[(y * WORK + v) * W + x * WORK + u] - 0.5) * 6 + 0.5));
      const d = cover[y * w + x] - sum / WORK ** 2, free = cover[y * w + x] < 0.01 || cover[y * w + x] > 0.99 ? 0.16 : TOLERANCE; lack[y * w + x] = Math.sign(d) * Math.max(0, Math.abs(d) - free);
    }
    enlarge(lack, w, h, WORK, (i, v) => { shape[i] = Math.min(1.2, Math.max(-0.2, shape[i] + v * 0.6)); });
  }
  blur(shape, other, W, H, 1); blur(other, shape, W, H, W);
  const out = Buffer.alloc(w * SCALE * t.height * SCALE * 4); for (let i = 0; i < out.length; i += 4) out[i] = t.rgba[0], out[i + 1] = t.rgba[1], out[i + 2] = t.rgba[2];
  // How steep it is there, so that the edge is one pixel wide everywhere
  const more = SCALE / WORK, edge = new Float32Array(W * H), steep = new Float32Array(W * H * more * more);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; edge[i] = Math.hypot(shape[i + 1] - shape[i - 1], shape[i + W] - shape[i - W]) / 2 / more; }
  enlarge(edge, W, H, more, (i, v) => { steep[i] = Math.max(0.01, v * 1.4); });
  enlarge(shape, W, H, more, (i, v) => { out[i * 4 + 3] = Math.round(full * Math.min(1, Math.max(0, (v - 0.5) / steep[i] + 0.5))); });
  return out;
}
module.exports = { outlines, SCALE };
