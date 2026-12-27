// node port.js <disc.iso> <work folder>: makes the PC version of a game from the player's own disc image.
// node port.js <disc.iso>              : only says which game it is.
// node port.js <disc.iso> --art <work folder>: takes the launcher's pictures from the disc, to <work folder>/art/<game>/.
// node port.js <disc.iso> --textures <work folder>: makes the upscaled textures, <work folder>/games/<game>/textures.pack,
//                                          and movies, <work folder>/games/<game>/movies/, for the games that can show them ("largeMovies" in game.json).
// node port.js --launcher <work folder>: builds the launcher, OpenToon.exe, next to tools/.
// The result is <work folder>/games/<game>/. Lines for the launcher: "@game <folder>", "@step <n>/<total> <text>",
// "@progress <0..1>", "@error <text>", "@done <folder>". Everything else is detail for the log.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn, spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), version = fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim(), [, , iso, workArg, artWork] = process.argv;
const say = (...x) => console.log(...x), slash = p => path.resolve(p).replace(/\\/g, '/');
class Problem extends Error {}

function readDisc(file) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { throw new Problem('The disc image could not be opened.'); }
  const read = (offset, size) => { const b = Buffer.alloc(size); let n = 0; while (n < size) { const r = fs.readSync(fd, b, n, size - n, offset + n); if (r <= 0) throw new Problem('The disc image is cut short.'); n += r; } return b; };
  if (fs.fstatSync(fd).size < 40960) throw new Problem('This is not a disc image.');
  const volume = read(32768, 2048); if (volume.toString('latin1', 1, 6) !== 'CD001') throw new Problem('This is not a disc image in ISO format.');
  const dir = read(volume.readUInt32LE(158) * 2048, volume.readUInt32LE(166)), files = new Map();
  for (let p = 0; p + 33 < dir.length;) {
    if (!dir[p]) { p = (Math.floor(p / 2048) + 1) * 2048; continue; }
    files.set(dir.toString('latin1', p + 33, p + 33 + dir[p + 32]).split(';')[0].toUpperCase(), { lba: dir.readUInt32LE(p + 2), size: dir.readUInt32LE(p + 10) }); p += dir[p];
  }
  const get = name => { const f = files.get(name); return f && read(f.lba * 2048, f.size); };
  const boot = /BOOT2\s*=\s*cdrom0:\\?([^;\s]+)/i.exec((get('SYSTEM.CNF') || '').toString('latin1'));
  if (!boot) throw new Problem('This is not a PlayStation 2 disc.');
  return { executable: boot[1].toUpperCase(), elf: get(boot[1].toUpperCase()) };
}

function findGame(disc) {
  for (const folder of fs.readdirSync(path.join(root, 'games'))) {
    const file = path.join(root, 'games', folder, 'game.json'); if (!fs.existsSync(file)) continue;
    const game = { folder, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; if (game.executable !== disc.executable) continue;
    if (!disc.elf || crypto.createHash('sha1').update(disc.elf).digest('hex') !== game.sha1) throw new Problem(`This is ${game.title}, but not the version that is supported, or the image is damaged.`);
    return game;
  }
  throw new Problem(`This game (${disc.executable}) is not supported.`);
}

// The compiler's environment, as vcvars64.bat sets it up
function compiler(clang = true) {
  const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
  const vs = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
  const llvm = path.join(vs, 'VC/Tools/Llvm/x64/bin');
  if (!vs || clang && !fs.existsSync(path.join(llvm, 'clang-cl.exe'))) throw new Problem('Visual Studio 2022 with "Desktop development with C++" and "C++ Clang tools for Windows" is needed to build the game.');
  const out = spawnSync('cmd.exe', ['/d', '/s', '/c', `"call "${path.join(vs, 'VC/Auxiliary/Build/vcvars64.bat')}" >nul && set"`], { encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 24, env: { ...process.env, VSCMD_SKIP_SENDTELEMETRY: '1' } }).stdout;
  const env = {}; for (const l of out.split(/\r?\n/)) { const i = l.indexOf('=', 1); if (i > 0) env[l.slice(0, i)] = l.slice(i + 1); }
  return { env, llvm: slash(llvm) };
}

let child = null;
function run(command, args, options = {}) {
  return new Promise((done, fail) => {
    child = spawn(command, args, { cwd: root, windowsHide: true, ...options, stdio: ['ignore', 'pipe', 'pipe'] }); let rest = '';
    const errors = []; const line = l => {
      const m = /^\[(\d+)\/(\d+)\]/.exec(l); if (m && options.progress) say('@progress', (m[1] / m[2]).toFixed(3));
      if (/ error[ :]|FAILED:|CMake Error|fatal error/.test(l)) errors.push(l); if (!m) say(l);
    };
    const data = b => { rest += b.toString('latin1'); const l = rest.split(/\r?\n/); rest = l.pop(); l.forEach(line); };
    child.stdout.on('data', data); child.stderr.on('data', data); child.on('error', e => fail(new Problem(`${path.basename(command)} could not be started: ${e.message}`)));
    child.on('close', code => { if (rest) line(rest); code === 0 ? done() : fail(new Problem(options.failure + (errors.length ? ` (${errors[0].trim().slice(0, 200)})` : ''))); });
  });
}

const libraries = [ // name, repository, version: as in PS2Recomp's CMakeLists.txt files
  ['raylib', 'https://github.com/raysan5/raylib.git', '5.5'], ['imgui', 'https://github.com/ocornut/imgui.git', 'v1.92.7-docking'], ['rlimgui', 'https://github.com/raylib-extras/rlImGui.git', 'Raylib_5_5'],
  ['elfio', 'https://github.com/serge1/ELFIO.git', 'Release_3.12'], ['toml11', 'https://github.com/ToruNiina/toml11.git', 'v4.4.0'], ['fmt', 'https://github.com/fmtlib/fmt.git', '12.1.0'],
  ['libdwarf', 'https://github.com/davea42/libdwarf-code.git', 'v2.2.0'], ['rabbitizer', 'https://github.com/Decompollaborate/rabbitizer.git', '1.14.3']];
// What this project builds on, fetched once. patches/ holds the changes to PS2Recomp (tools/make-patch.sh).
const sources = [{ name: 'PS2Recomp', url: 'https://github.com/ran-j/PS2Recomp.git', commit: 'd21b8ac6cdb50e76e9f5417619cc07d5b4b4dac9', patch: 'ps2recomp.patch' },
  { name: 'parallel-gs', url: 'https://github.com/Arntzen-Software/parallel-gs.git', commit: 'e687f142dfdbe5ce43539528a45496023f74fa2d', modules: ['Granite', 'Granite:third_party/volk', 'Granite:third_party/khronos/vulkan-headers'], patch: 'parallel-gs.patch' }];
// A folder is fetched again when another version is wanted than the one noted next to it. Without a note it is someone's own copy and stays.
const wanted = (to, key) => { const note = to + '.version'; if (!fs.existsSync(to)) return true; if (!fs.existsSync(note) || fs.readFileSync(note, 'utf8') === key) return false; fs.rmSync(to, { recursive: true, force: true }); return true; };
const arrived = (from, to, key) => { fs.writeFileSync(to + '.version', key); fs.renameSync(from, to); };
async function getSource(name) {
  const { url, commit, patch, modules = [] } = sources.find(s => s.name === name), to = path.join(root, name), part = to + '.part', key = commit + ' ' + crypto.createHash('sha1').update(fs.readFileSync(path.join(root, 'patches', patch))).digest('hex'); if (!wanted(to, key)) return;
  const git = (folder, ...a) => run('git', ['-c', 'advice.detachedHead=false', '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', '-C', folder, ...a], { failure: `${name} could not be downloaded.` });
  fs.rmSync(part, { recursive: true, force: true }); await git(root, 'clone', '--quiet', url, part); await git(part, 'checkout', '--quiet', commit);
  for (const m of modules) { const [module, inner] = m.split(':'); await git(inner ? path.join(part, module) : part, 'submodule', 'update', '--init', '--quiet', inner || module); }
  await git(part, 'apply', '--whitespace=nowarn', path.join(root, 'patches', patch)); arrived(part, to, key);
}

async function getLibrary([name, url, tag], deps) {
  const to = path.join(deps, name); if (!wanted(to, tag)) return;
  fs.rmSync(to + '.part', { recursive: true, force: true });
  await run('git', ['-c', 'advice.detachedHead=false', '-c', 'core.longpaths=true', 'clone', '--quiet', '--depth', '1', '--branch', tag, url, to + '.part'], { failure: `The library ${name} could not be downloaded.` }); arrived(to + '.part', to, tag);
}

async function buildLauncher(work) {
  const deps = path.join(work, 'libraries'), build = path.join(work, 'build', 'launcher'), used = libraries.slice(0, 3); fs.mkdirSync(deps, { recursive: true });
  const tool = { env: compiler(false).env }; await getSource('PS2Recomp'); for (const l of used) await getLibrary(l, deps);
  await run('cmake', ['-S', path.join(root, 'launcher'), '-B', build, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release', '-Wno-dev', ...used.map(([n]) => `-DFETCHCONTENT_SOURCE_DIR_${n.toUpperCase()}=${slash(path.join(deps, n))}`)], { ...tool, failure: 'The launcher could not be set up.' });
  await run('cmake', ['--build', build], { ...tool, failure: 'The launcher could not be built.' }); fs.copyFileSync(path.join(build, 'OpenToon.exe'), path.join(root, 'OpenToon.exe')); say('@done', root);
}
const ffmpeg = 'https://github.com/System233/ffmpeg-msvc-prebuilt/releases/download/n7.1-241205/ffmpeg-n7.1-241205-lgpl-amd64-shared.zip';

// For the one game whose logo is only in a video. Null until a first build has fetched FFmpeg.
function ffmpegProgram(work) {
  const builds = path.join(work, 'build'), to = path.join(builds, 'ffmpeg'), zip = path.join(work, 'libraries', path.basename(ffmpeg));
  const search = folder => { for (const e of fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : []) { const f = path.join(folder, e.name); if (e.isDirectory()) { const r = search(f); if (r) return r; } else if (e.name === 'ffmpeg.exe') return f; } return null; };
  for (const b of fs.existsSync(builds) ? fs.readdirSync(builds) : []) { const f = path.join(builds, b, 'objects/ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin/ffmpeg.exe'); if (fs.existsSync(f)) return f; }
  if (!search(to) && fs.existsSync(zip)) { fs.mkdirSync(to, { recursive: true }); spawnSync(path.join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'), ['-xf', zip, '-C', to], { windowsHide: true }); }
  return search(to);
}

async function port(game, disc, work) {
  const total = 7; let n = 1; const step = text => { say(`@step ${++n}/${total} ${text}`); say('@progress 0'); };
  const source = path.join(root, 'games', game.folder), build = path.join(work, 'build', game.folder), deps = path.join(work, 'libraries'), out = path.join(work, 'games', game.folder);
  const generated = path.join(build, 'recompiled'), objects = path.join(build, 'objects'), toolBuild = path.join(work, 'build', 'tools');
  for (const d of [build, generated, deps, out]) fs.mkdirSync(d, { recursive: true });
  const cc = compiler(); const tool = { env: cc.env };

  step('Getting the libraries');
  await getSource('PS2Recomp'); await getSource('parallel-gs');
  for (const [i, library] of libraries.entries()) { await getLibrary(library, deps); say('@progress', ((i + 1) / (libraries.length + 1)).toFixed(3)); }
  const zip = path.join(deps, path.basename(ffmpeg)); if (!fs.existsSync(zip)) {
    const r = await fetch(ffmpeg).catch(() => null); if (!r || !r.ok) throw new Problem('FFmpeg could not be downloaded.');
    fs.writeFileSync(zip + '.part', Buffer.from(await r.arrayBuffer())); fs.renameSync(zip + '.part', zip);
  }
  const folders = libraries.map(([name]) => `-DFETCHCONTENT_SOURCE_DIR_${name.toUpperCase()}=${slash(path.join(deps, name))}`);
  const common = ['-S', path.join(root, 'PS2Recomp'), '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release', '-DPS2X_BUILD_STUDIO=OFF', '-DPS2X_BUILD_TEST=OFF', '-DPS2X_BUILD_ANALYZER=OFF', '-DPS2X_ENABLE_LTO=OFF', '-Wno-dev', ...folders];

  step('Building the recompiler');
  await run('cmake', [...common, '-B', toolBuild, '-DPS2X_BUILD_RUNTIME=OFF'], { ...tool, failure: 'The recompiler could not be set up.' });
  await run('cmake', ['--build', toolBuild, '--target', 'ps2_recomp'], { ...tool, progress: true, failure: 'The recompiler could not be built.' });

  step('Recompiling the game');
  const elf = path.join(out, disc.executable), map = path.join(build, 'functions.csv'), config = path.join(build, 'config.toml'), node = (script, ...a) => run(process.execPath, [path.join(__dirname, script), ...a], { failure: `${script} failed.` });
  fs.writeFileSync(elf, disc.elf);
  await node('funcmap.js', elf, map); say('@progress 0.2');
  await node('genconfig.js', elf, map, path.join(source, 'analyzer.toml'), generated, config, path.join(source, 'stubs.txt'));
  await run(path.join(toolBuild, 'ps2xRecomp', 'ps2_recomp.exe'), [config], { failure: 'The game could not be recompiled.' }); say('@progress 0.8');
  await node('vu/vurecomp.js', elf, path.join(source, 'vu1.txt'), path.join(generated, 'vu1_programs.cpp'));
  const used = fs.readFileSync(path.join(generated, 'ps2_recompiled_functions.h'), 'utf8') + fs.readFileSync(path.join(generated, 'register_functions.cpp'), 'utf8');
  for (const f of fs.readdirSync(generated)) if (/^sub_.*\.cpp$/.test(f) && !used.includes(f.slice(0, -4))) fs.unlinkSync(path.join(generated, f));

  step('Setting up the build');
  await run('cmake', [...common, '-B', objects, `-DCMAKE_C_COMPILER=${cc.llvm}/clang-cl.exe`, `-DCMAKE_CXX_COMPILER=${cc.llvm}/clang-cl.exe`, `-DCMAKE_LINKER=${cc.llvm}/lld-link.exe`, '-DPS2X_BUILD_RECOMP=OFF',
    `-DPS2X_GAME_SOURCE_DIR=${slash(generated)}`, `-DPS2X_GAME_OVERRIDE_DIR=${slash(path.join(source, 'src'))}`, `-DPS2X_PARALLEL_GS_DIR=${slash(path.join(root, 'parallel-gs'))}`, `-DPS2X_FFMPEG_ARCHIVE=${slash(zip)}`,
    '-DCMAKE_EXE_LINKER_FLAGS_RELEASE=/DEBUG /INCREMENTAL:NO /OPT:REF /OPT:ICF', '-DPS2X_IOP_BUILD_TESTS=OFF', '-DPS2X_ENABLE_AGRESSIVE_LOGS=OFF', '-DPS2X_RUNNER_UNITY_BUILD_BATCH_SIZE=32'], { ...tool, failure: 'The game could not be set up for building.' });

  step('Compiling the game');
  await run('cmake', ['--build', objects, '--target', 'ps2EntryRunner'], { ...tool, progress: true, failure: 'The game could not be compiled.' });

  step('Finishing');
  const bin = path.join(objects, 'ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin');
  fs.copyFileSync(path.join(objects, 'ps2xRuntime/ps2EntryRunner.exe'), path.join(out, 'game.exe'));
  for (const f of fs.readdirSync(bin)) if (/^(avcodec|avformat|avutil|swresample|swscale|libwebp|libwebpmux|libsharpyuv|jxl|jxl_threads|jxl_cms|brotli\w+|zlib1)(-\d+)?\.dll$/.test(f)) fs.copyFileSync(path.join(bin, f), path.join(out, f));
  fs.writeFileSync(path.join(out, 'game.json'), JSON.stringify({ title: game.title, executable: disc.executable, disc: path.resolve(iso), version }, null, 2) + '\n');
  say('@done', out);
}

const upscaler = { url: 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip', // BSD licence
  files: { 'realesrgan-ncnn-vulkan.exe': '07e49f7cbb4ede01ae4dd4c399d3a7e5846e3d2085c3128eff881e55cb7b1a0c', 'models/realesr-animevideov3-x4.bin': '548a36f9c3f4ab8da56cd3b13badf23968bee207b396dad14d04b830e5f2ab2d', 'models/realesr-animevideov3-x4.param': '850a248e7c14c27e5bd8cf7265113a9441036a7db63963bb8aa5169d788a435e' } };
async function makeTextures(game, work) {
  const steps = game.largeMovies ? 4 : 3;
  const tool = path.join(work, 'upscaler', 'realesrgan'), out = path.join(work, 'games', game.folder), temp = path.join(work, 'build', game.folder, 'textures');
  const right = folder => Object.entries(upscaler.files).every(([f, sum]) => fs.existsSync(path.join(folder, f)) && crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, f))).digest('hex') === sum);
  if (!right(tool)) {
    say(`@step 2/${steps} Getting the upscaler`); const part = tool + '.part', zip = part + '.zip'; fs.rmSync(part, { recursive: true, force: true }); fs.mkdirSync(part, { recursive: true });
    const r = await fetch(upscaler.url).catch(() => null); if (!r || !r.ok) throw new Problem('The upscaler, Real-ESRGAN, could not be downloaded.'); fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    await run(path.join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'), ['-xf', zip, '-C', part], { failure: 'The upscaler could not be unpacked.' }); fs.unlinkSync(zip);
    if (!right(part)) throw new Problem('The upscaler that was downloaded is not the expected version.'); fs.rmSync(tool, { recursive: true, force: true }); fs.renameSync(part, tool);
  }
  fs.mkdirSync(out, { recursive: true });
  if (game.largeMovies) { // first, because the launcher takes the texture pack as the sign that everything is there
    const pieces = path.join(work, 'build', game.folder, 'movies'); say('@step 3/4 Upscaling the movies'); say('@progress 0');
    await run(process.execPath, [path.join(__dirname, 'movies.js'), iso, path.join(out, 'movies'), pieces, tool, ffmpegProgram(work)], { failure: 'The upscaled movies could not be made.' }); fs.rmSync(pieces, { recursive: true, force: true });
  }
  say(`@step ${steps}/${steps} Upscaling the textures`); say('@progress 0');
  await run(process.execPath, [path.join(__dirname, 'upscale.js'), iso, path.join(out, 'textures.pack'), temp, tool], { failure: 'The upscaled textures could not be made.' });
  if (game.enhanced) await run(process.execPath, [path.join(__dirname, 'enhance.js'), iso, path.join(out, 'enhanced.pack')], { failure: 'The Enhanced textures could not be made.' });
  fs.rmSync(temp, { recursive: true, force: true }); say('@done', out);
}

process.on('SIGTERM', () => { if (child) child.kill(); process.exit(1); });
(async () => {
  try {
    if (!iso) throw new Problem('Usage: node port.js <disc.iso> <work folder>');
    if (iso === '--launcher' && workArg) return await buildLauncher(path.resolve(workArg));
    if (workArg && !workArg.startsWith('--')) say('@step 1/7 Checking the disc and the compiler'); const disc = readDisc(iso), game = findGame(disc); if (workArg === '--textures') say(`@step 1/${game.largeMovies ? 4 : 3} Checking the disc`); say('@game', game.folder);
    if (workArg === '--art') { const work = path.resolve(artWork); require('./art.js').makeArt(iso, path.join(root, 'games', game.folder), path.join(work, 'art', game.folder), ffmpegProgram(work)); return; }
    if (game.status !== 'playable' && !process.env.OPENTOON_DEV) throw new Problem(`${game.title} is recognized, but there is no PC version of it yet.`);
    if (workArg === '--textures') return await makeTextures(game, path.resolve(artWork));
    if (workArg) await port(game, disc, path.resolve(workArg));
  } catch (e) { say('@error', e instanceof Problem ? e.message : e.stack); process.exitCode = 1; }
})();
