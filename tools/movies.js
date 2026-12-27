// node movies.js <disc.iso> <out folder> <work folder> <realesrgan folder> <ffmpeg.exe> [name...]: makes the disc's movies 4x as large,
// <out folder>/<name>.mp4, pictures only (the sound stays the game's own). The game shows picture n where the disc's movie has its picture n.
// Works in pieces, since the single pictures of a whole movie would take tens of gigabytes. A stopped run goes on where it was.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), PIECE = 240;
const run = (program, args) => new Promise((done, fail) => { let text = ''; const p = spawn(program, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); p.stderr.on('data', d => { text = (text + d).slice(-4000); }); p.on('error', fail); p.on('exit', code => code ? fail(new Error(`${path.basename(program)}: ${text.trim().split('\n').slice(-3).join(' ')}`)) : done(text)); });
const empty = folder => { fs.rmSync(folder, { recursive: true, force: true }); fs.mkdirSync(folder, { recursive: true }); };

(async () => {
  const [, , iso, out, work, tool, ffmpeg, ...only] = process.argv, disc = require('./upscale.js').pictures(iso), start = Date.now(), say = text => console.log(`[${((Date.now() - start) / 1000).toFixed(0)}s] ${text}`);
  const movies = disc.all.filter(f => /\.PSS$/i.test(f.name) && (!only.length || only.includes(path.basename(f.name, '.PSS')))); fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(work, { recursive: true });
  // The encoder of the graphics card, or the one that comes with Windows
  const quality = { hevc_nvenc: ['-preset', 'p5', '-rc', 'vbr', '-cq', '21', '-b:v', '0'], h264_mf: ['-b:v', '40M'] }; let encoder = 'hevc_nvenc';
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=640x448', '-frames:v', '1', '-pix_fmt', 'yuv420p', '-c:v', encoder, '-f', 'null', '-']).catch(() => { encoder = 'h264_mf'; });
  const total = movies.reduce((n, f) => n + f.size, 0); let before = 0;
  for (const movie of movies) {
    const name = path.basename(movie.name, '.PSS').toUpperCase(), result = path.join(out, name + '.mp4'); if (fs.existsSync(result)) { before += movie.size; continue; }
    const source = path.join(work, name + '.pss'), fd = fs.openSync(source, 'w'); for (let p = 0; p < movie.size; p += 1 << 24) fs.writeSync(fd, disc.read(movie.at + p, Math.min(1 << 24, movie.size - p))); fs.closeSync(fd);
    const count = +(/frame=\s*(\d+)\D*$/.exec((await run(ffmpeg, ['-hide_banner', '-i', source, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'])).replace(/fps=[\s\S]*?(?=frame=|$)/g, '')) || [0, 0])[1], pieces = [];
    if (!count) throw new Error(`${name} could not be read`);
    for (let first = 0, n = 0; first < count; first += PIECE, n++) {
      const piece = path.join(work, `${name}_${n}.mp4`); pieces.push(piece); if (fs.existsSync(piece)) continue;
      const small = path.join(work, 'in'), large = path.join(work, 'out'); empty(small); empty(large);
      await run(ffmpeg, ['-v', 'error', '-i', source, '-map', '0:v:0', '-vf', `select=between(n\\,${first}\\,${first + PIECE - 1})`, '-fps_mode', 'passthrough', path.join(small, '%05d.png')]);
      await run(path.join(tool, 'realesrgan-ncnn-vulkan.exe'), ['-i', small, '-o', large, '-m', path.join(tool, 'models'), '-n', 'realesr-animevideov3', '-s', '4', '-f', 'jpg', '-j', '4:4:4']);
      if (fs.readdirSync(large).length !== fs.readdirSync(small).length) throw new Error(`${name}: the upscaler left out pictures`);
      await run(ffmpeg, ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(large, '%05d.jpg'), '-vf', 'scale=out_color_matrix=bt601:out_range=tv', '-pix_fmt', 'yuv420p', '-c:v', encoder, ...quality[encoder], '-g', '30', '-bf', '0', '-colorspace', 'smpte170m', '-color_range', 'tv', piece + '.part.mp4']);
      fs.renameSync(piece + '.part.mp4', piece); console.log('@progress ' + ((before + movie.size * Math.min(1, (first + PIECE) / count)) / total).toFixed(3));
    }
    const list = path.join(work, 'list.txt'); fs.writeFileSync(list, pieces.map(p => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
    await run(ffmpeg, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', result + '.part.mp4']); fs.renameSync(result + '.part.mp4', result);
    for (const p of [...pieces, source]) fs.unlinkSync(p); before += movie.size; say(`${name}: ${count} pictures, ${(fs.statSync(result).size / 1e6).toFixed(0)} MB`);
  }
  for (const d of ['in', 'out']) fs.rmSync(path.join(work, d), { recursive: true, force: true });
})().catch(e => { console.error('error: ' + e.message); process.exit(1); });
