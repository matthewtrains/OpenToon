// The displays on the screen, as rounded metal, enamel and glass: each point of the picture gets the direction that the surface has there, and is lit from that.
// Everything stands where it does in the game's own small picture; the measures are in its pixels.
module.exports = ({ mix, step, layers }) => {
  const SAMPLES = 3, clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, bump = (x, at, width) => Math.exp(-(((x - at) / width) ** 2));
  const copper = [168, 112, 101], steel = [176, 170, 236], green = [58, 160, 78], teal = [70, 158, 190];
  const N = 512, grain = new Float32Array(N * N); for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) grain[i] = layers(x / N, y / N, 8, 7, 5) - 0.5;
  const noise = (x, y) => grain[((y * 9 | 0) & N - 1) * N + ((x * 9 | 0) & N - 1)];
  const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

  // The "bmovie" displays look like an old 3D film: blue light from the left, red from the right, green from below
  let film = false;
  const tinted = (c, nx, ny) => { if (!film) return c; const s = clamp(nx * 1.5, -1, 1), low = step(0.05, 0.75, ny) * (1 - Math.abs(s) * 0.5), r = 1 + 0.5 * s, b = 1 - 0.5 * s, side = Math.abs(s); return [c[0] * r * (1 - 0.72 * low) + 60 * Math.max(0, s), c[1] * (1 - 0.55 * side) * (1 + 0.12 * low), c[2] * b * (1 - 0.72 * low) + 70 * Math.max(0, -s)]; };

  // Polished metal mirrors a bright sky with a lamp, a dark horizon and light ground
  function metal(tone, [nx, ny, nz], x, y, rough = 1) {
    const nx0 = nx, ny0 = ny;
    const w = noise(x * 0.35, y * 2.2) * 0.10 * rough; ny += w; nx += noise(x * 2, y * 0.6 + 9) * 0.06 * rough;
    const up = -2 * nz * ny, side = 2 * nz * nx, sky = 0.62 + 0.42 * step(-0.1, 0.55, up) + 0.62 * bump(up, 0.74, 0.17) * (1 - 0.35 * Math.abs(side)) - 0.34 * bump(up, -0.26, 0.20) + 0.30 * bump(up, -0.88, 0.16), edge = 0.55 + 0.45 * step(0.02, 0.45, nz), shine = Math.max(0, bump(up, 0.76, 0.07)) * 0.42;
    const v = (sky + noise(x * 1.3, y * 1.3 + 4) * 0.16 * rough) * edge; return tinted(tone.map(c => c * v + 255 * shine * edge), tone === green ? 0 : nx0, ny0);
  }
  // Enamel and paint: their own colour, with a soft lamp on top
  function paint(tone, [nx, ny, nz], gloss = 0.5) { const light = 0.70 + 0.34 * nz - 0.30 * ny - 0.05 * nx, up = -2 * nz * ny, shine = bump(up, 0.62, 0.13) * bump(2 * nz * nx, 0, 0.75) * gloss; return tone.map(c => c * light * (1 - shine) + 255 * shine); }

  // --- Parts. Each looks at a point and gives [cover, colour], or nothing ---
  // A length of pipe from x0 to x1; its ends are bent like those of a pipe seen a little from the side
  const pipe = (x0, x1, y0, y1, tone, { bend = 0, round = 0, wide = 0, near = [] } = {}) => (x, y) => {
    const flare = wide ? wide * clamp((x - x0) / (x1 - x0)) : 0, m = (y0 + y1) / 2, r = (y1 - y0) / 2 + flare, t = (y - m) / r; if (Math.abs(t) >= 1) return;
    const z = Math.sqrt(1 - t * t), a = x - (x0 + bend * z), b = x1 + bend * z - x; if (a < 0 || b < 0) return;
    const e = round && Math.min(a, b) < round ? 1 - Math.min(a, b) / round : 0, tilt = e * e * (a < b ? -0.8 : 0.8) - (wide && !film ? 0.25 : 0); let c = metal(tone, unit(tilt, t, z), x, y);
    let dark = 1; for (const n of near) { const d = Math.abs(x - (n + bend * z)); dark *= 1 - 0.55 * Math.exp(-d / 1.6); } return [1, c.map(v => v * dark)];
  };
  // A line pressed into a pipe, which has a dark and a light side
  const seam = (x0, x1, y0) => (x, y) => { if (x < x0 || x > x1) return; const d = y - y0; if (Math.abs(d) > 0.9) return; return d < 0.15 ? [0.75 * step(0.9, 0.2, -d), [30, 18, 22]] : [0.45 * step(0.9, 0.3, d), [255, 225, 220]]; };
  const bolts = (list, r, tone) => (x, y) => { for (const [a, b] of list) { const dx = (x - a) / r, dy = (y - b) / r, d = Math.hypot(dx, dy); if (d < 1) return [1, metal(tone, unit(dx, dy, Math.sqrt(1 - d * d) + 0.15), x, y, 0.3)]; const s = Math.hypot(x - a - 0.25, y - b - 0.55) / r; if (s < 1.75) return [0.6 * step(1.75, 0.9, s), [18, 10, 20]]; } };
  // A round bar bent into a ring
  const ring = (cx, cy, inner, outer, tone) => (x, y) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy); if (d < inner || d > outer) return; const t = (d - (inner + outer) / 2) / ((outer - inner) / 2), z = Math.sqrt(Math.max(0, 1 - t * t)); return [1, metal(tone, unit(dx / d * t, dy / d * t, z), Math.atan2(dy, dx) * 12, d * 2, 0.5)]; };
  const shadow = (inside, x, y) => { let s = 0; for (const [a, b, w] of [[0, 1, 0.3], [0.5, 1.8, 0.2], [-0.5, 1.8, 0.2], [0, 2.6, 0.15], [0, 0.4, 0.15]]) if (inside(x - a, y - b)) s += w; return s; };

  // --- The displays ---
  const arm = first => [pipe(65, 128, 18, 42.6, steel, { near: [67.4, 82, 108.4] }), pipe(56, 67.4, 17, 44.8, copper, { round: 1.4 }), pipe(82, 107, 16, 43.8, copper, { bend: 1.3, round: 1.6 }), seam(83.4, 107.4, 31.4), bolts([[91, 35], [96, 35], [101, 35], [64, 34.4]], 1.15, copper)];
  const dialTone = angle => { // clockwise from the top, in degrees
    const near = (a, w) => Math.abs((angle - a + 540) % 360 - 180) < w; if (near(47, 9.5) || near(133, 9.5) || near(313, 9.5)) return [226, 26, 24]; if (near(231, 5)) return [26, 24, 30]; if (near(221, 6)) return [190, 24, 22];
    if (angle > 235 && angle < 304) return [mix(240, 246, 1), mix(74, 138, bump(angle, 256, 16)), 34]; return [236, 244, 240]; };
  const marks = [[0, 0], [22, 0], [-22, 0], [70, 0], [91, 0], [112, 0], [248, 1], [270, 1], [290, 1]];
  const dial = (cx, cy) => (x, y) => {
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy); if (d > 26.4) return; const angle = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
    if (d < 13.6) { // the middle: a shallow bowl of pale enamel
      const c = paint([190, 196, 244], unit(-dx * 0.018, -dy * 0.018, 1), 0), dark = 1 - 0.42 * step(4.5, 0, 13.6 - d) * (0.55 - 0.45 * dy / 13.6), glow = 0.16 * step(12, 0, Math.hypot(dx, dy - 7)); return [1, c.map(v => mix(v * dark, 255, glow))]; }
    if (d < 14.8) return [1, metal([92, 60, 96], unit(dx * (d - 14.2), dy * (d - 14.2), 12), x, y, 0.2)];
    const t = (d - 20.3) / 6.1, z = Math.sqrt(Math.max(0.03, 1 - t * t * 0.86)); let tone = dialTone(angle);
    for (const [a, light] of marks) { const w = (angle - a + 540) % 360 - 180, across = Math.abs(d * Math.sin(w * Math.PI / 180)); if (Math.abs(w) < 20 && d > 18.6 && d < 24.6 && across < 0.95) tone = light ? [255, 246, 236] : across < 0.8 ? [122, 12, 26] : tone; }
    const c = paint(tone, unit(dx / d * t * 0.92, dy / d * t * 0.92, z), 0.75), rim = 1 - 0.62 * step(2.6, 0, 26.4 - d) * (0.65 - 0.35 * dy / 26); return [1, c.map(v => v * rim)];
  };
  // A screen with the swirls of the original, sharp, behind glass. "edge" gives the distance to the rim
  function screen(t, inside, edge, x0, y0, x1, y1) {
    const { width: w, height: h, rgba: a } = t, red = (i, j) => a[(clamp(j, 0, h - 1) * w + clamp(i, 0, w - 1)) * 4], cubic = t => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
    return (x, y) => { if (!inside(x, y)) return; const e = edge(x, y), px = clamp(x, x0, x1) - 0.5, py = clamp(y, y0, y1) - 0.5, i = Math.floor(px), j = Math.floor(py), p = cubic(px - i), q = cubic(py - j); let r = 0; for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) r += red(i + u - 1, j + v - 1) * p[u] * q[v];
      const k = step(80, 118, r), v = (y - y0) / (y1 - y0), u = (x - x0) / (x1 - x0), deep = 0.55 + 0.45 * step(0, 5.5, e), light = 0.92 + 0.20 * v, low = 0.16 * bump(v, 1.02, 0.22), band = v < 0.46 + 0.05 * Math.cos(u * 3.1) ? 0.17 * (1 - v) + 0.04 : 0, corner = 0.10 * step(0.02, 0, Math.abs(u - 0.16 - (0.5 - v) * 0.12) - 0.035);
      return [1, [mix(60, 134, k), mix(66, 72, k), 255].map(c => mix(c * deep * light, 255, (band + low + corner) * step(0, 1.6, e)))]; }; }
  const box = (x0, y0, x1, y1, width) => (x, y) => { // a frame of four round bars that meet in the corners
    const a = x - x0, b = x1 - x, c = y - y0, d = y1 - y, m = Math.min(a, b, c, d); if (m < 0 || m > width) return; const t = m / width * 2 - 1, z = Math.sqrt(Math.max(0.02, 1 - t * t * 0.94)), s = t * 0.97, n = m === a ? [s, 0] : m === b ? [-s, 0] : m === c ? [0, s] : [0, -s], corner = Math.abs([a, b, c, d].sort((p, q) => p - q)[1] - m); return [1, metal(steel, unit(n[0], n[1], z), x, y, 0.7).map(v => v * mix(0.62, 1, step(0, 0.5, corner)))]; };

  const inShape = p => { let odd = false; return (x, y) => { odd = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd; return odd; }; };
  const toEdge = (p, x, y) => { let best = 1e9, n = [0, 0]; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, ay] = p[j], [bx, by] = p[i], dx = bx - ax, dy = by - ay, k = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)), u = ax + dx * k - x, v = ay + dy * k - y, d = Math.hypot(u, v); if (d < best) { best = d; n = [u / (d || 1), v / (d || 1)]; } } return [best, n]; };
  const solid = (p, tone, bevel, gloss) => { const inside = inShape(p); return (x, y) => { if (!inside(x, y)) return; const [d, n] = toEdge(p, x, y), s = d < bevel ? Math.cos(d / bevel * Math.PI / 2) * 0.85 : 0; return [1, paint(tone, unit(n[0] * s, n[1] * s, Math.sqrt(1 - s * s)), gloss)]; }; };

  const zee = [[98.4, 24.6], [106.2, 23.8], [107.6, 26.4], [103.6, 32.6], [108, 33.2], [107.2, 36.4], [99, 36.8], [98.2, 34.2], [102.8, 28], [98.8, 27.8]];
  const plumbing = badge => [
    pipe(0, 10, 16, 48.2, steel, { near: [8.6] }), pipe(44, 82, 16, 47.8, steel, { near: [45.4, 81.4] }), pipe(8, 44, 13.6, 51.8, copper, { bend: 0.8, round: 2 }), pipe(81, 95.5, 13, 50, copper, { bend: 1.4, round: 1.6 }), pipe(95.5, 103, 14, 49.4, [120, 116, 176], { bend: 1.5 }), pipe(97.4, 101.6, 13, 50, [214, 212, 255], { bend: 1.6, round: 1.6 }),
    pipe(103.2, 117.6, 14.6, 47.6, copper, { bend: 2, round: 2.2, wide: 5 }), seam(9, 44.4, 45.7), seam(105, 118, 44), seam(46, 81.4, 23.6),
    bolts([[15, 42.6], [22.4, 42.6], [29.8, 42.6], [37, 42.6], [19, 48.4], [26.4, 48.4], [33.4, 48.4], [108.8, 40.6], [114.4, 41.4], [110.4, 47]], 1.25, [204, 140, 126]), bolts([[50.6, 20.4], [58.8, 20.4], [67, 20.4], [75.6, 20.4], [54.4, 27], [63, 27], [72, 27]], 1.25, steel),
    ...(badge ? [(x, y) => { const d = Math.hypot(x - 102.6, y - 31.6); return d < 11.4 ? [0.55 * step(11.4, 8.6, d), [8, 6, 14]] : undefined; }, (x, y) => { const d = Math.hypot(x - 102.6, y - 30.2); return d < 8 ? [1, paint([44, 40, 40], unit(-(x - 102.6) * 0.05, -(y - 30.2) * 0.05, 1), 0).map(v => v * (0.5 + 0.5 * step(8, 4, d)))] : undefined; }, ring(102.6, 30.2, 7, 9.7, green), solid(zee.map(([x, y]) => [x + 0.3, y + 0.9]), [20, 14, 6], 0.1, 0), solid(zee, [255, 226, 20], 1.3, 0.35)] : [])];
  const point = [[1.9, 3.9], [61, 14.6], [1.9, 27.4]];
  const needle = (x, y) => { const inside = inShape(point); if (!inside(x, y)) return; const middle = mix(15.6, 14.6, (x - 2) / 59), [d] = toEdge(point, x, y), above = y < middle, ridge = Math.abs(y - middle); if (x < 7) return [1, metal([120, 200, 226], unit(x < 3.2 ? -0.7 : x > 6 ? 0.7 : 0, (y - 15.6) / 13, 0.75), x, y, 0.4)];
    let c = metal(teal, unit(0.05, above ? -0.36 : 0.52, 0.8), x, y, 1.2); const line = 0.75 * step(0.9, 0.1, ridge), rim = step(1.1, 0.4, d); c = c.map((v, i) => mix(mix(v * (above ? 1.05 : 0.72), [214, 248, 255][i], line), above ? [190, 240, 250][i] : 12, rim * 0.6)); return [1, c]; };
  // Glass: hardly there in the middle, bright at the rim, where it mirrors most, with two windows on it
  const bubble = (x, y) => { const cx = 32, cy = 32.2, r = 28.6, dx = (x - cx) / r, dy = (y - cy) / r, d = Math.hypot(dx, dy); if (d >= 1) return; const z = Math.sqrt(1 - d * d), rim = (1 - z) ** 2.2, turn = Math.atan2(dy, dx), film = 0.5 + 0.5 * Math.sin(turn * 2 + z * 7);
    const pane = (px, py, sx, sy, tilt) => { const a = dx - px, b = dy - py, u = a * Math.cos(tilt) + b * Math.sin(tilt), v = b * Math.cos(tilt) - a * Math.sin(tilt) + u * u * 0.5; return step(1.08, 0.92, Math.max(Math.abs(u) / sx, Math.abs(v) / sy)) * (Math.abs(u) < 0.014 ? 0.45 : 1); };
    const lamp = 0.92 * pane(0.30, -0.60, 0.25, 0.15, 0.42), low = 0.42 * step(0.17, 0.03, Math.hypot(dx + 0.42, (dy - 0.66) * 1.5)), arc = 0.55 * bump(d, 0.86, 0.055) * step(0.1, 0.9, dy), dot = 0.8 * step(0.07, 0.035, Math.hypot(dx + 0.28, dy + 0.78)), light = Math.max(lamp, low, arc, dot), alpha = clamp(0.13 + 0.62 * rim + light * 0.75, 0, 0.94);
    const k = clamp(light * 1.2), tint = [mix(120, 214, film * rim), mix(222, 190, film * rim), 250].map(c => c * (0.62 + 0.5 * rim)); return [alpha, tint.map(c => mix(c, 255, k))]; };

  const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) < r;
  const displays = {
    hud_speedo: () => [...arm(), dial(31.2, 32.4), ring(31.2, 32, 25.8, 30.1, copper)],
    hud_lapdial: t => [...arm(), screen(t, disc(31.2, 32, 26.6), (x, y) => 26 - Math.hypot(x - 31.2, y - 32), 10, 10, 52, 54), ring(31.2, 32, 25.8, 30.1, copper)],
    hud_timerbar: t => [pipe(110, 128, 18, 42.6, steel, { near: [117.4] }), pipe(108, 117.4, 17, 44.8, copper, { round: 1.4 }), bolts([[114.6, 34.4]], 1.15, copper), screen(t, (x, y) => x > 6 && x < 108 && y > 14 && y < 48, (x, y) => Math.min(x - 6.6, 107.4 - x, y - 14.8, 47.2 - y), 9, 17, 105, 45), box(2.1, 10, 111.8, 52, 4.8)],
    hud_timerbar_extender: () => [pipe(-9, 80, 18, 42.6, steel, { near: [17.8, 44.6] }), pipe(17.6, 43.4, 16, 45, copper, { bend: 1, round: 1.6 }), seam(19, 43.8, 31)],
    hud_pipe1: () => plumbing(false), hud_pipe1_zeepickup: () => plumbing(true), hud_pipe1_bmovie: () => plumbing(true), hud_newneedle: () => [needle], hud_bubble: () => [bubble],
  };
  return (t, scale) => {
    film = /bmovie/.test(t.name);
    const parts = displays[t.name](t), W = t.width * scale, H = t.height * scale, out = Buffer.alloc(W * H * 4), opaque = (x, y) => parts.some(p => (p(x, y) || [0])[0] === 1), casts = t.name !== 'hud_bubble', S2 = SAMPLES * SAMPLES;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < S2; k++) { const X = (x + (k % SAMPLES + 0.5) / SAMPLES) / scale, Y = (y + (Math.floor(k / SAMPLES) + 0.5) / SAMPLES) / scale; let c = [0, 0, 0], f = 0;
        for (const p of parts) { const hit = p(X, Y); if (!hit) continue; const [o, tone] = hit, all = o + f * (1 - o); if (!all) continue; c = c.map((v, i) => (tone[i] * o + v * f * (1 - o)) / all); f = all; }
        r += clamp(c[0], 0, 255) * f; g += clamp(c[1], 0, 255) * f; b += clamp(c[2], 0, 255) * f; a += f; }
      const o = (y * W + x) * 4; let cover = a / S2; if (casts && cover < 0.99) { const s = 0.55 * shadow(opaque, (x + 0.5) / scale, (y + 0.5) / scale); cover = a / S2 + s * (1 - a / S2); a = cover * S2; }
      if (a > 0) { out[o] = r / a + 0.5; out[o + 1] = g / a + 0.5; out[o + 2] = b / a + 0.5; } out[o + 3] = Math.round(cover * 128);
    }
    return { width: W, height: H, data: out };
  };
};
