// node art.js <disc.iso> <game folder> <out folder> [ffmpeg.exe]: takes the launcher's pictures of a game from the player's own disc.
// The game's game.json says where they are. Writes background.png and either logo.png (see-through) or tile.png (the part of
// the background with the logo in it).
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process'), { textures, png } = require('./trb.js');

function readFile(iso, name, limit = Infinity) {
  const fd = fs.openSync(iso, 'r'), read = (offset, size) => { const b = Buffer.alloc(size); fs.readSync(fd, b, 0, size, offset); return b; };
  const list = (base, lba, size) => {
    const b = read(base + lba * 2048, size), files = [];
    for (let p = 0; p + 33 < b.length;) { if (!b[p]) { p = (Math.floor(p / 2048) + 1) * 2048; continue; } files.push({ name: b.toString('latin1', p + 33, p + 33 + b[p + 32]).split(';')[0], lba: b.readUInt32LE(p + 2), size: b.readUInt32LE(p + 10) }); p += b[p]; }
    return files;
  };
  const top = base => { const v = read(base + 32768, 2048); return list(base, v.readUInt32LE(158), v.readUInt32LE(166)); };
  const find = (base, files) => { let file; const parts = name.split('/'); for (const [i, part] of parts.entries()) { file = files.find(f => f.name === part); if (!file) return null; if (i + 1 < parts.length) files = list(base, file.lba, file.size); } return file; };
  try {
    let base = 0, files = top(0), file = find(0, files); const inner = files.find(f => f.name === 'DATA.ISO');
    if (!file && inner) { base = inner.lba * 2048; file = find(base, top(base)); } // most of these games keep a second image on the disc
    if (!file) throw new Error(`${name} is not on this disc`); return read(base + file.lba * 2048, Math.min(file.size, limit));
  } finally { fs.closeSync(fd); }
}

function crop(p, x, y, width, height) { const rgba = Buffer.alloc(width * height * 4); for (let r = 0; r < height; r++) p.rgba.copy(rgba, r * width * 4, ((y + r) * p.width + x) * 4, ((y + r) * p.width + x + width) * 4); return { width, height, rgba }; }
function trim(p) { // cuts off the see-through edges
  let l = p.width, t = p.height, r = 0, b = 0; for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (p.rgba[(y * p.width + x) * 4 + 3] > 8) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); }
  return crop(p, l, t, r - l, b - t);
}

function joined(iso, { file, names, columns, height }) { // large pictures are stored in pieces
  const parts = textures(readFile(iso, file)).filter(p => new RegExp(names).test(p.name)).sort((a, b) => a.name < b.name ? -1 : 1); if (!parts.length || parts.length % columns) throw new Error(`${file}: ${parts.length} pieces found`);
  const width = parts.slice(0, columns).reduce((sum, p) => sum + p.width, 0), row = parts[0].height, all = row * parts.length / columns, rgba = Buffer.alloc(width * all * 4);
  let x = 0, y = 0; for (const [i, p] of parts.entries()) { if (i && i % columns === 0) x = 0, y += row; for (let r = 0; r < p.height; r++) p.rgba.copy(rgba, ((y + r) * width + x) * 4, r * p.width * 4, (r + 1) * p.width * 4); x += p.width; }
  return crop({ width, height: all, rgba }, 0, 0, width, height || all);
}

function frame(iso, { video, time, width, height }, ffmpeg) {
  if (!ffmpeg) throw new Error('FFmpeg is not here yet');
  const r = spawnSync(ffmpeg, ['-loglevel', 'error', '-i', '-', '-an', '-ss', String(time), '-frames:v', '1', '-s', `${width}x${height}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { input: readFile(iso, video, 1 << 24), windowsHide: true, maxBuffer: 1 << 26 });
  if (!r.stdout || r.stdout.length < width * height * 4) throw new Error('the video could not be read'); return { width, height, rgba: r.stdout };
}

function makeArt(iso, folder, out, ffmpeg) {
  const { art } = JSON.parse(fs.readFileSync(path.join(folder, 'game.json'), 'utf8')); if (!art) return false;
  const save = (name, p) => fs.writeFileSync(path.join(out, name), png(p.width, p.height, p.rgba)), background = art.background.video ? frame(iso, art.background, ffmpeg) : joined(iso, art.background);
  for (let i = 3; i < background.rgba.length; i += 4) background.rgba[i] = 255;
  fs.mkdirSync(out, { recursive: true });
  if (art.logo) save('logo.png', trim(joined(iso, art.logo))); if (art.tile) save('tile.png', crop(background, ...art.tile)); save('background.png', background); return true; // the background last: it says that all is there
}
module.exports = { makeArt };
if (require.main === module) { const [, , iso, folder, out, ffmpeg] = process.argv; makeArt(iso, folder, out, ffmpeg); }
