// Reads the engine's resource files (.trb, .ttl). node trb.js <file> <out folder>: writes its textures as PNG
// "BTEC": literals and copies of earlier output. One block per section, one after the other.
function unpackAll(b) {
  const blocks = []; let p = 0;
  while (p + 16 <= b.length && b.toString('latin1', p, p + 4) === 'BTEC') { const head = b.readUInt32LE(p + 4) >= 0x10003 ? 20 : 16, end = p + head + b.readUInt32LE(p + 8); blocks.push(unpack(b.subarray(p, end), head)); p = end; }
  if (!blocks.length) throw new Error('unknown compression'); return Buffer.concat(blocks);
}
function unpack(b, start) {
  const size = b.readUInt32LE(12), out = Buffer.alloc(size), mask = start === 20 ? b[16] : 0; let p = start, o = 0;
  while (o < size) {
    const head = b[p++]; let n = head & 0x3f; if (head & 0x40) n = n << 8 | b[p++]; n++;
    if (head & 0x80) { for (; n > 0; n--) out[o++] = b[p++] ^ mask; continue; }
    let back = b[p++]; if (back & 0x80) back = (back & 0x7f) << 8 | b[p++]; back++; if (back > o) throw new Error('bad copy at ' + o);
    for (; n > 0; n--, o++) out[o] = out[o - back];
  }
  return out;
}
function sections(b) {
  if (b.toString('latin1', 0, 4) !== 'TSFL') throw new Error('not a resource file');
  const list = []; let data = null;
  for (let p = 12; p + 8 <= b.length;) {
    const name = b.toString('latin1', p, p + 4), size = b.readUInt32LE(p + 4), at = p + 8;
    if (name === 'HDRX') for (let i = 0, n = b.readUInt32LE(at + 4); i < n; i++) list.push({ flags: b.readUInt32LE(at + 8 + i * 16), size: b.readUInt32LE(at + 12 + i * 16) });
    else if (name === 'SECT') data = b.subarray(at, at + size); else if (name === 'SECC') data = unpackAll(b.subarray(at, at + size));
    p = at + (size + 3 & ~3);
  }
  let o = 0; for (const s of list) { s.offset = o; s.data = data.subarray(o, o + s.size); o += s.size; } list.all = data; return list;
}
const text = (b, o) => b.toString('latin1', o, b.indexOf(0, o));

// -> [{ name, width, height, rgba }], top row first, alpha 0..255
function textures(b) {
  const parts = sections(b), found = [];
  const add = (name, width, height, data, type) => {
    const count = width * height, rgba = Buffer.alloc(count * 4);
    if (type === 7) { // one index per 2x2 block, then the blocks' colours
      const cells = count / 4, codes = data.subarray(cells), bytes = codes.length % 4096 && codes.length % 3 === 0 ? 3 : 4;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const from = (data[(y >> 1) * (width / 2) + (x >> 1)] * 4 + (y & 1) * 2 + (x & 1)) * bytes, to = (y * width + x) * 4;
        rgba[to] = codes[from]; rgba[to + 1] = codes[from + 1]; rgba[to + 2] = codes[from + 2]; rgba[to + 3] = bytes === 4 ? codes[from + 3] : 128;
      }
    } else if (data.length === count * 4) data.copy(rgba);
    else {
      const wide = data.length >= count + 1024, pixels = wide ? count : count / 2, palette = data.subarray(pixels);
      if (palette.length < (wide ? 1024 : 64)) return;
      for (let i = 0; i < count; i++) {
        let c = wide ? data[i] : data[i >> 1] >> (i & 1) * 4 & 15;
        palette.copy(rgba, i * 4, c * 4, c * 4 + 4);
      }
    }
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = Math.min(255, rgba[i] * 2); // 128 is opaque on the PS2
    found.push({ name: name.toLowerCase(), width, height, rgba });
  };
  for (let i = 0; i + 1 < parts.length; i++) { // Globs of Doom, Toybots: a 528-byte header, then the picture
    const head = parts[i].data; if (parts[i].size !== 0x210 || !(parts[i + 1].flags & 0x800000)) continue;
    add(text(head, 0x1f8), head.readUInt32LE(12), head.readUInt32LE(16), parts[i + 1].data, head.readUInt32LE(8));
  }
  const all = parts.all; if (parts.length === 1 && all.readUInt32LE(4) === 16) // Volcano Island: a list of pictures
    for (let i = 0, n = all.readUInt32LE(0); i < n; i++) { const e = 16 + i * 44, at = k => all.readUInt32LE(e + k); const cells = at(0) === 0x10f, data = all.subarray(at(20), at(20) + at(24)); add(text(all, at(4)), at(8), at(12), cells ? Buffer.concat([data, all.subarray(at(28), at(28) + at(32) * at(36))]) : data, cells ? 7 : 0); }
  return found;
}

function png(width, height, rgba) {
  const zlib = require('zlib'), rows = Buffer.alloc((width * 4 + 1) * height); for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const chunk = (name, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(name, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
module.exports = { sections, textures, png };

if (require.main === module) { const fs = require('fs'), [, , file, out] = process.argv; fs.mkdirSync(out, { recursive: true }); for (const t of textures(fs.readFileSync(file))) { fs.writeFileSync(out + '/' + t.name.replace(/\.\w+$/, '.png'), png(t.width, t.height, t.rgba)); console.log(t.name, t.width + 'x' + t.height); } }
