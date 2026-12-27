// Reads the textures of Blitz Games' engine (Creature from the Krusty Krab): ALLPAKS.PS2 holds packs, a pack holds files.
// node blitz.js <disc.iso> <out folder>: writes them as PNG
const { png, colours } = require('./trb.js');
const bits = (v, ...m) => m.reduce((r, [from, to]) => r | (v >> from & 1) << to, 0);
const at32 = (x, y, w) => ((y >> 5) * w + (x >> 6)) * 8192 + (bits(x >> 3, [0, 0], [1, 2], [2, 4]) | bits(y >> 3, [0, 1], [1, 3])) * 256 + (y >> 1 & 3) * 64 + (bits(x, [0, 0], [1, 2], [2, 3]) | (y & 1) << 1) * 4;

// Both levels have the same index: number of files, where the entries are, where the names are; counted in units of unit bytes
function index(read, base, unit) {
  const h = read(base, 48), count = h.readUInt32LE(12); if (h.readUInt32LE(4) !== unit || !count || count > 100000) return [];
  const list = read(base + h.readUInt32LE(16) * unit, count * 32), names = read(base + h.readUInt32LE(40) * unit, h.readUInt32LE(44)), files = [];
  for (let i = 0; i < count; i++) {
    const [at, id, size, name, kind, sub] = [0, 4, 8, 12, 16, 20].map(o => list.readUInt32LE(i * 32 + o));
    files.push({ at: base + at * unit, id, size, kind, sub, name: names.toString('latin1', name, names.indexOf(0, name)) });
  }
  return files;
}
const isFont = f => f.kind === 1 && f.sub === 4 && /font$/.test(f.name);
const isTexture = f => f.kind === 1 && f.sub === 0 && f.size > 320 && !f.name.includes('.');

// The pixels are stored the way they go to the graphics memory: as a 32-bit picture that is then read with 16, 8 or 4 bits.
// An animated texture has several pictures behind each other and one palette.
function textures(b, name) {
  const { at8, at4, at16 } = require('./upscale.js').places, lo = b.readUInt32LE(32), hi = b.readUInt32LE(36), psm = lo >>> 20 & 63, set = lo >>> 14 & 63, type = { 0: 0, 1: 1, 2: 2, 0x13: 3, 0x14: 4 }[psm];
  const width = b.readUInt16LE(64), height = b.readUInt16LE(66), start = b.readUInt32LE(76), end = b.readUInt32LE(80), direct = type < 3; if (type === undefined || !width || !height || start < 128 || start >= b.length) return [];
  const each = width * height * [4, 3, 2, 1, 0.5][type], last = direct ? b.length : end, count = Math.floor((last - start) / each), out = []; if (!count || !direct && (end <= start || end >= b.length)) return [];
  const wide = Math.max(set, width + 63 >> 6, type > 2 ? 2 : 1), across = b.readUInt16LE(236); let palette, seen; if (!direct) {
    const size = type === 3 ? 256 : 16, cpsm = hi >>> 19 & 15, bytes = cpsm === 0 ? 4 : 2; stored = type === 4 ? 64 : size * bytes; palette = b.subarray(end, end + stored); if (palette.length < stored) return []; // 16 colours go up as 8x2 of 32 bits, also when each takes 16
    const memory = Buffer.alloc(8192), w = type === 3 ? 16 : 8, h = palette.length / 4 / w; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) palette.copy(memory, at32(x, y, 1), i, i + 4);
    const plain = Buffer.alloc(size * bytes); for (let i = 0; i < size; i++) { const x = type === 3 ? i & 7 | (i >> 4 & 1) << 3 : i & 7, y = type === 3 ? i >> 5 << 1 | i >> 3 & 1 : i >> 3, a = (bytes === 4 ? at32 : at16)(x, y, 1); memory.copy(plain, i * bytes, a, a + bytes); }
    seen = colours(plain, size);
  }
  for (let n = 0; n < count; n++) {
    const data = b.subarray(start + n * each, start + (n + 1) * each); let rgba;
    if (type < 2) rgba = colours(data, width * height); else {
      const w = across, small = w + 63 >> 6, h = data.length / 4 / w; if (!w || h % 1) return out; // the size it goes up with
      const memory = Buffer.alloc((Math.ceil(h / 32) + 1) * small * 8192); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) data.copy(memory, at32(x, y, small), i, i + 4);
      if (type === 2) { const plain = Buffer.alloc(data.length); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const a = at16(x, y, wide); memory.copy(plain, (y * width + x) * 2, a, a + 2); } out.push({ name: count > 1 ? `${name}_${n}` : name, stored: true, type, width, height, data, rgba: colours(plain, width * height) }); continue; }
      rgba = Buffer.alloc(width * height * 4); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { let v; if (type === 3) v = memory[at8(x, y, wide)]; else { const a = at4(x, y, wide); v = memory[a >> 1] >> (a & 1) * 4 & 15; } seen.copy(rgba, (y * width + x) * 4, v * 4, v * 4 + 4); }
    }
    out.push({ name: count > 1 ? `${name}_${n}` : name, stored: true, type, width, height, data, palette, rgba });
  }
  return out;
}

// A list of the letters, with 8 bytes for each, and then a texture
function fontTextures(b, name) { const start = b.readUInt32LE(40), count = b.readUInt32LE(48); return start === 64 + count * 8 ? textures(b.subarray(start), name).map(t => ({ ...t, letters: true })) : []; }

// Every texture file of the disc once; the same ones are in many packs
function textureFiles(read, base) {
  const known = new Map(); for (const pack of index(read, base, 2048)) for (const f of index(read, pack.at, 16)) if ((isTexture(f) || isFont(f)) && !known.has(f.id + f.name)) known.set(f.id + f.name, { ...f, textures: b => (isFont(f) ? fontTextures : textures)(b, f.name) });
  return [...known.values()];
}

module.exports = { index, isTexture, textures, textureFiles };
if (require.main === module) {
  const fs = require('fs'), [, , iso, out] = process.argv, { pictures } = require('./upscale.js'), d = pictures(iso); fs.mkdirSync(out, { recursive: true });
  for (const f of d.files) { for (const t of f.textures(d.read(f.at, f.size))) fs.writeFileSync(`${out}/${t.name.replace(/[^\w-]/g, '_')}.png`, png(t.width, t.height, t.rgba)); }
}
