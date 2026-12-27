// Textures of the Enhanced preset that are drawn as shapes, traced over the game's own small picture, whose colours and light they keep.
// The positions of the shapes are in pixels of that picture.
module.exports = ({ mix, step, layers, random }) => {
  // Noise in a square that repeats, made once
  const tiles = new Map(), tile = (n, seed, count) => { const key = [n, seed, count].join(); if (!tiles.has(key)) { const a = new Float32Array(1 << 20); for (let y = 0, i = 0; y < 1024; y++) for (let x = 0; x < 1024; x++, i++) a[i] = layers(x / 1024, y / 1024, n, seed, count); tiles.set(key, a); } return tiles.get(key); };
  const at = (a, x, y) => { x = (x % 1 + 1) % 1 * 1024; y = (y % 1 + 1) % 1 * 1024; const i = Math.floor(x) & 1023, j = Math.floor(y) & 1023, u = x % 1, v = y % 1, k = i + 1 & 1023, l = (j + 1 & 1023) << 10, m = j << 10; return mix(mix(a[m | i], a[m | k], u), mix(a[l | i], a[l | k], u), v); };
  // A smooth look into a picture of w x h, without repeating it
  const cubic = t => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  function look(a, w, h, n, x, y, out) { x -= 0.5; y -= 0.5; const i = Math.floor(x), j = Math.floor(y), p = cubic(x - i), q = cubic(y - j); for (let c = 0; c < n; c++) out[c] = 0; for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) { const f = p[u] * q[v], o = (Math.min(h - 1, Math.max(0, j + v - 1)) * w + Math.min(w - 1, Math.max(0, i + u - 1))) * n; for (let c = 0; c < n; c++) out[c] += a[o + c] * f; } return out; }
  const byte = v => v < 0 ? 0 : v > 255 ? 255 : v + 0.5 | 0;

  // --- START, on cloth ---
  const letters = [
    [[[268, 418], [240, 422], [228, 388], [212, 363], [189, 361], [179, 382], [181, 418], [196, 446], [232, 463], [262, 487], [275, 530], [280, 592], [274, 662], [261, 697], [234, 716], [195, 728], [164, 714], [127, 692], [125, 560], [150, 560], [156, 602], [177, 638], [208, 648], [218, 620], [216, 572], [204, 547], [166, 525], [130, 502], [126, 402], [130, 316], [160, 289], [200, 279], [226, 291], [242, 322], [258, 368]]],
    [[[290, 284], [410, 284], [428, 304], [430, 356], [391, 360], [385, 382], [388, 500], [392, 600], [398, 716], [322, 716], [325, 600], [328, 470], [326, 387], [314, 371], [290, 380]]],
    [[[458, 284], [515, 284], [530, 390], [548, 500], [565, 610], [581, 719], [522, 719], [512, 642], [504, 608], [486, 608], [478, 642], [472, 720], [417, 720], [425, 620], [438, 500], [448, 400]], [[497, 392], [488, 450], [484, 499], [499, 512], [514, 499], [510, 440]]],
    [[[600, 292], [626, 283], [700, 284], [729, 302], [743, 346], [746, 410], [736, 460], [713, 510], [716, 546], [735, 576], [742, 612], [745, 690], [763, 717], [750, 736], [728, 730], [692, 718], [690, 640], [682, 596], [667, 575], [659, 600], [663, 714], [602, 714], [602, 500]], [[671, 364], [686, 364], [690, 420], [690, 491], [675, 504], [662, 494], [662, 400]]],
    [[[765, 283], [880, 283], [906, 326], [903, 360], [870, 363], [862, 386], [865, 500], [870, 600], [877, 716], [800, 716], [803, 600], [801, 460], [799, 373], [765, 379], [763, 320]]],
  ];
  // Sharp corners a little rounded, like a brush leaves them
  const round = p => { for (let k = 0; k < 3; k++) { const o = [], cut = k ? 0.25 : 0.16; p.forEach((a, i) => { const b = p[(i + 1) % p.length]; o.push([mix(a[0], b[0], cut), mix(a[1], b[1], cut)], [mix(a[0], b[0], 1 - cut), mix(a[1], b[1], 1 - cut)]); }); p = o; } return p; };
  function banner(t, scale) {
    const N = 128, W = N * scale, G = 1024, far = 40, field = new Float32Array(G * G).fill(-far);
    for (const letter of letters) {
      const rings = letter.map(round), all = rings.flat(), [x0, x1] = [Math.min, Math.max].map(f => f(...all.map(p => p[0]))), [y0, y1] = [Math.min, Math.max].map(f => f(...all.map(p => p[1])));
      for (let y = Math.floor(y0 - far); y < y1 + far; y++) for (let x = Math.floor(x0 - far); x < x1 + far; x++) {
        const X = x + 0.5, Y = y + 0.5; let best = 1e9, inside = false;
        for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, ay] = r[j], [bx, by] = r[i], dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy || 1))), d = (X - ax - dx * k) ** 2 + (Y - ay - dy * k) ** 2; if (d < best) best = d; if (ay > Y !== by > Y && X < ax + (Y - ay) / dy * dx) inside = !inside; }
        const d = Math.min(far, Math.sqrt(best)) * (inside ? 1 : -1), o = y * G + x; if (x >= 0 && y >= 0 && x < G && y < G && d > field[o]) field[o] = d;
      }
    }
    // The cloth without the letters, and the pink without its surroundings, both without the grain of the 16 or 256 colours
    const parts = [0, 1].map(kind => {
      let a = new Float32Array(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const d = field[(y * 8 + 4) * G + x * 8 + 4], use = kind ? d > 11 : d < -27, o = (y * N + x) * 4; if (use) { for (let c = 0; c < 3; c++) a[o + c] = t.rgba[o + c]; a[o + 3] = 1; } }
      const source = a, fill = new Float32Array(N * N * 3); // each pixel from the nearest ones that count
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (let r = kind ? 2 : 1.1; ; r *= 1.6) { let sum = 0; const s = [0, 0, 0], R = Math.ceil(r * 2.5); for (let v = Math.max(0, y - R); v <= Math.min(N - 1, y + R); v++) for (let u = Math.max(0, x - R); u <= Math.min(N - 1, x + R); u++) { const o = (v * N + u) * 4; if (!source[o + 3]) continue; const f = Math.exp(-((u - x) ** 2 + (v - y) ** 2) / (r * r)); sum += f; for (let c = 0; c < 3; c++) s[c] += source[o + c] * f; } if (sum > 0.6) { for (let c = 0; c < 3; c++) fill[(y * N + x) * 3 + c] = s[c] / sum; break; } }
      return fill;
    });
    const out = Buffer.alloc(W * W * 4), wide = tile(5, 31, 4), fine = tile(48, 41, 3), threads = tile(256, 51, 1), brush = tile(7, 61, 5), cloth = [0, 0, 0], pink = [0, 0, 0], one = [0];
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, v = (y + 0.5) / W, X = u * N, Y = v * N, wobble = (at(brush, u * 3, v * 3) - 0.5) * 5 + (at(fine, u * 2, v * 2) - 0.5) * 2.2;
      const d = look(field, G, G, 1, u * G, v * G, one)[0] + wobble, o = (y * W + x) * 4;
      // Cloth: a plain weave, seen from close by, over the folds of the original
      const tx = u * 340, ty = v * 240, over = (Math.floor(tx) + Math.floor(ty) & 1), weave = over ? Math.sin(Math.PI * (tx % 1)) : Math.sin(Math.PI * (ty % 1)), thread = at(threads, over ? u * 1.3 : u * 0.08, over ? v * 0.08 : v * 1.3), fold = at(wide, u + 0.13 * Math.sin(v * 7), v * 1.4) - 0.5;
      const grain = 0.86 + 0.17 * weave + 0.12 * (thread - 0.5) + 0.05 * (at(fine, u * 3, v * 3) - 0.5); look(parts[0], N, N, 3, X, Y, cloth); const lum = (cloth[0] + cloth[1] + cloth[2]) / 3, crisp = 1 + (lum - 72) / 72 * 0.24 + fold * 0.22;
      // Paint: soaks into the weave a little; long strokes along the letters
      look(parts[1], N, N, 3, X, Y, pink); const stroke = at(brush, u * 9, v * 1.6) - 0.5, bristle = at(threads, u * 2.6, v * 0.22) - 0.5, shade = 0.99 + 0.17 * stroke + 0.12 * bristle + 0.055 * (weave - 0.6);
      const white = step(-7.6, -6.2, d), fill = step(5.2, 6.8, d + (at(fine, u * 5, v * 5) - 0.5) * 1.6), under = 1 - 0.42 * step(-26, -5, look(field, G, G, 1, u * G - 5, v * G - 8, one)[0]) * (1 - white), rim = 1 - 0.13 * (1 - step(6, 17, d));
      const paper = 246 + 26 * bristle + 9 * (weave - 0.6);
      for (let c = 0; c < 3; c++) out[o + c] = byte(mix(mix(cloth[c] * grain * crisp * under, paper - (c === 1 ? 5 : 0), white), pink[c] * shade * rim, fill));
      out[o + 3] = 128;
    }
    return { width: W, height: W, data: out };
  }

  // --- The checkered wall of metal plates ---
  const seams = [[0, 64, 128, 64], [0, 2.3, 121.5, 0], [0, 16, 16.5, 16], [16.5, 16, 16.5, 64], [86.9, 17.8, 90.3, 88.5], [86.9, 17.8, 128, 16.5], [90.3, 88.5, 120.3, 89], [120.3, 89, 121.5, 128], [47.8, 64, 48.5, 102.8], [26.5, 102.8, 63.5, 102.8], [26.5, 102.8, 24.5, 128], [24.5, 128, 63.5, 128]];
  const rivets = [[10.3, 6.5], [27.8, 6.5], [11.5, 19.6], [21.5, 19.6], [44, 6.5], [76.5, 6.5], [91.5, 6.5], [107.8, 6.5], [92.8, 20.3], [109, 20.9], [20.3, 36.5], [20.3, 51.5], [11.5, 69], [27.1, 69], [41, 69.6], [51.5, 69.6], [67.1, 69], [83.3, 69], [94, 68.4], [93.4, 84], [52.8, 84], [52.3, 97.1], [44.5, 107.1], [58.6, 107.8], [125.3, 107.8], [124.8, 122.8], [93.4, 37.3], [93.4, 52], [125.3, 20.9], [125.3, 69]];
  function wall(t, scale) {
    const N = 128, W = N * scale, lines = [0, 32, 64, 96, 128], wear = tile(9, 71, 5), fine = tile(64, 81, 3), scratch = tile(200, 91, 2), H = new Float32Array(W * W), groove = new Float32Array(W * W), out = Buffer.alloc(W * W * 4);
    const near = (x, y) => { let best = 9; for (const [a, b, c, d] of seams) { const dx = c - a, dy = d - b, k = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy))), e = Math.hypot(x - a - dx * k, y - b - dy * k); if (e < best) best = e; } return best; };
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const X = (x + 0.5) / scale, Y = (y + 0.5) / scale, d = near(X, Y); let h = 0.55 * step(0.18, 0.95, d) + (at(wear, X / N * 0.6, Y / N * 0.6) - 0.5) * 0.9;
      for (const [a, b] of rivets) { const e = Math.hypot(X - a, Y - b); if (e < 2.4) h += e < 1.25 ? 0.75 * Math.sqrt(1 - (e / 1.3) ** 2) : -0.16 * step(2.3, 1.3, e); }
      H[y * W + x] = h; groove[y * W + x] = d;
    }
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, u = (x + 0.5) / W, v = (y + 0.5) / W, X = u * N, Y = v * N, l = (H[i] - H[y * W + Math.max(0, x - 1)]) * scale, m = (H[i] - H[Math.max(0, y - 1) * W + x]) * scale;
      const side = q => Math.min(...lines.map(l => Math.abs(q - l))), place = q => lines.filter(l => q > l).length, ragged = (at(fine, u * 2, v * 2) - 0.5) * 0.5, gap = Math.min(side(X), side(Y)) + ragged;
      const square = place(X) + place(Y) & 1, w = at(wear, u, v), f = at(fine, u * 3, v * 3), brushed = at(scratch, u * 0.05, v * 1.5) - 0.5, run = at(wear, u * 2.2, v * 0.14);
      const chipped = step(0.70, 0.77, at(wear, u * 2 + 0.3, v * 2) + 0.10 * (1 - step(0, 2.2, groove[i])) + 0.05 * (1 - step(0, 1.5, gap))) * step(0.42, 0.55, f);
      const paint = square ? [222, 230, 234] : [113, 130, 137], bare = [142, 148, 150];
      const light = 1 + 0.30 * m + 0.20 * l, clean = 1 - 0.20 * step(0.52, 0.78, run) - 0.16 * step(0.5, 0.75, w) + 0.10 * brushed + 0.07 * (f - 0.5), dark = mix(0.40, 1, step(0.05, 0.55, groove[i])) * mix(0.90, 1, step(0.05, 0.4, gap)), o = i * 4;
      for (let c = 0; c < 3; c++) { const tint = c === 0 ? 1 + 0.03 * step(0.5, 0.8, run) : 1; out[o + c] = byte(mix(paint[c], bare[c], chipped * 0.55) * Math.max(0.45, Math.min(1.45, light)) * clean * dark * tint); }
      out[o + 3] = 128;
    }
    return { width: W, height: W, data: out };
  }

  // --- A wisp of fire ---
  // The game adds dozens of these on top of each other. Hardly any blue and less green than red: where few overlap that gives red and
  // orange, where many do yellow, and white only in the middle.
  function fire(t, scale) {
    const W = t.width * scale, out = Buffer.alloc(W * W * 4), bend = tile(3, 311, 4), curl = tile(4, 317, 4), thread = tile(7, 331, 4);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, v = (y + 0.5) / W, X = u + (at(bend, u, v) - 0.5) * 0.42, Y = v + (at(curl, u, v) - 0.5) * 0.42;
      const far = Math.hypot(X - 0.5, Y - 0.5) / 0.46, edge = step(1, 0.90, Math.hypot(u - 0.5, v - 0.5) / 0.5);
      const threads = step(0.30, 0.72, at(thread, X * 0.9 + 0.1, Y * 0.9 + 0.3)), heat = Math.max(0, 1 - far) * (0.35 + 0.95 * threads) * edge, o = (y * W + x) * 4;
      const hot = Math.min(1, heat * 1.3); out[o] = byte(mix(150, 255, hot)); out[o + 1] = byte(mix(28, 128, hot)); out[o + 2] = byte(mix(3, 26, hot * hot)); out[o + 3] = Math.round(128 * Math.min(1, heat * 0.78));
    }
    return { width: W, height: W, data: out };
  }
  return { banner, wall, fire };
};
