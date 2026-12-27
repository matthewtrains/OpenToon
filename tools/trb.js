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

// Colours come as 32, 24 or 16 bits; 128 is opaque on the PS2
function colours(b, count) {
  const bytes = b.length / count, out = Buffer.alloc(count * 4); if (![2, 3, 4].includes(bytes)) return null;
  for (let i = 0; i < count; i++) {
    if (bytes === 2) { const v = b.readUInt16LE(i * 2), up = c => (c & 31) * 255 / 31 + 0.5 | 0; out[i * 4] = up(v); out[i * 4 + 1] = up(v >> 5); out[i * 4 + 2] = up(v >> 10); out[i * 4 + 3] = v >> 15 ? 255 : 0; }
    else { for (let c = 0; c < 3; c++) out[i * 4 + c] = b[i * bytes + c]; out[i * 4 + 3] = bytes === 3 ? 255 : Math.min(255, b[i * 4 + 3] * 2); }
  }
  return out;
}

// -> [{ name, type, width, height, rgba, data, palette }], top row first, alpha 0..255. data and palette are as the game
// uploads them. Types: 0 32-bit, 1 24-bit, 3 256 colours, 4 16 colours, 7 an index for each block of 2x2 pixels.
function textures(b) {
  const parts = sections(b), found = [];
  const add = (name, width, height, type, all, entries) => {
    const count = width * height; if (!count || !/^[\w .+-]+$/.test(name) || width > 1024 || height > 1024 || all.length > count * 4 + 1024) return;
    const indices = { 3: count, 4: count / 2, 7: count / 4 }[type] || 0, data = indices ? all.subarray(0, indices) : all, palette = all.subarray(indices);
    const table = colours(palette, !indices ? count : type === 7 ? entries * 4 : entries); if (!table) return;
    let rgba = table; if (indices) {
      rgba = Buffer.alloc(count * 4);
      for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
        const c = type === 3 ? data[i] : type === 4 ? data[i >> 1] >> (i & 1) * 4 & 15 : data[(y >> 1) * (width / 2) + (x >> 1)] * 4 + (y & 1) * 2 + (x & 1);
        table.copy(rgba, i * 4, c * 4, c * 4 + 4);
      }
    }
    found.push({ name: name.toLowerCase(), type, width, height, rgba, data, palette: indices ? palette : null });
  };
  for (let i = 0; i + 1 < parts.length; i++) { // Globs of Doom, Toybots: a header of about 528 bytes that ends with the name, then the picture
    const head = parts[i].data; if (parts[i].size < 0x200 || parts[i].size > 0x240 || head.length !== parts[i].size || !(parts[i + 1].flags & 0x800000)) continue;
    add(text(head, 0x1f8), head.readUInt32LE(12), head.readUInt32LE(16), head.readUInt32LE(8), parts[i + 1].data, head.readUInt32LE(32));
  }
  const all = parts.all; if (parts.length === 1 && all.length > 16 && all.readUInt32LE(4) === 16) // Volcano Island: a list of pictures; smaller versions follow the first one
    for (let i = 0, n = all.readUInt32LE(0); i < n && 60 + i * 44 <= all.length; i++) {
      const at = k => all.readUInt32LE(16 + i * 44 + k), code = at(0), type = code >= 0x10e ? 7 : code >= 0x107 ? 4 : code >= 0x104 ? 3 : 0; // each with colours of 32, 24 or 16 bits
      const count = at(8) * at(12), data = all.subarray(at(20), at(20) + (type ? count / { 3: 1, 4: 2, 7: 4 }[type] : at(24)));
      add(text(all, at(4)).replace(/^.*\\/, ""), at(8), at(12), type, type ? Buffer.concat([data, all.subarray(at(28), at(28) + at(32) * at(36))]) : data, at(32));
    }
  return found;
}

function png(width, height, rgba) {
  const zlib = require('zlib'), rows = Buffer.alloc((width * 4 + 1) * height); for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const chunk = (name, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(name, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
module.exports = { sections, textures, png, colours };

if (require.main === module) { const fs = require('fs'), [, , file, out] = process.argv; fs.mkdirSync(out, { recursive: true }); for (const t of textures(fs.readFileSync(file))) { fs.writeFileSync(out + '/' + t.name.replace(/\.\w+$/, '.png'), png(t.width, t.height, t.rgba)); console.log(t.name, t.width + 'x' + t.height); } }
