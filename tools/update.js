// node update.js --check  : says "@update <version>" if there is a newer release on GitHub.
//                          "@current" if there is none, and "@unreachable" if GitHub gave no answer.
// node update.js --install: puts it in place of this copy. "@progress <0..1>", "@error <text>", then "@updated <version>".
// A release is a zip file made by tools/release.js. Disc images, built games and settings are not part of it and stay as they are.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');
const root = process.env.OPENTOON_ROOT || path.join(__dirname, '..'), work = path.join(root, '.update'), say = (...x) => console.log(...x);
const address = process.env.OPENTOON_RELEASES || 'https://api.github.com/repos/matthewtrains/OpenToon/releases/latest'; // the first one is for testing
const parts = ['OpenToon.exe', 'Build launcher.cmd', 'LICENSE', 'README.md', 'version.txt', 'games', 'launcher', 'patches', 'tools'];
class Problem extends Error {}
const numbers = text => /^v?\d+(\.\d+)*$/.test(text) ? text.replace(/^v/, '').split('.').map(Number) : null;
function newer(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return false; }
const remove = f => { try { fs.rmSync(f, { recursive: true, force: true }); } catch { } }; // the old program may still be closing

async function release() {
  const r = await fetch(address, { headers: { 'User-Agent': 'OpenToon-updater', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) }).catch(() => null); if (!r || !r.ok) return undefined;
  const found = await r.json(), version = numbers(String(found.tag_name)), own = numbers(fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim()), file = (found.assets || []).find(a => /^OpenToon.*\.zip$/i.test(a.name));
  return version && own && file && newer(version, own) ? { version: version.join('.'), url: file.browser_download_url, size: file.size, digest: file.digest } : null;
}

async function install() {
  if (fs.existsSync(path.join(root, '.git'))) throw new Problem('This copy is a Git checkout: update it with "git pull".');
  const found = await release(); if (!found) throw new Problem('There is no newer version.');
  if (!/^sha256:[0-9a-f]{64}$/.test(found.digest || '')) throw new Problem('The new version has no checksum, so it was not installed.');
  const r = await fetch(found.url, { headers: { 'User-Agent': 'OpenToon-updater' } }).catch(() => null); if (!r || !r.ok) throw new Problem('The new version could not be downloaded.');
  const chunks = [], sum = crypto.createHash('sha256'); let size = 0; try { for await (const c of r.body) { chunks.push(c); sum.update(c); size += c.length; say('@progress', Math.min(0.9, size / (found.size || size) * 0.9).toFixed(3)); } } catch { throw new Problem('The download was interrupted. Nothing was changed.'); }
  if ('sha256:' + sum.digest('hex') !== found.digest) throw new Problem('The download was damaged. Nothing was changed.');
  const fresh = path.join(work, 'new'), old = path.join(work, 'old'); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(fresh, { recursive: true }); fs.mkdirSync(old); fs.writeFileSync(path.join(work, 'new.zip'), Buffer.concat(chunks));
  const tar = spawnSync(path.join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'), ['-xf', path.join(work, 'new.zip'), '-C', fresh], { windowsHide: true });
  if (tar.status !== 0 || !parts.every(p => fs.existsSync(path.join(fresh, p))) || fs.readFileSync(path.join(fresh, 'version.txt'), 'utf8').trim() !== found.version) throw new Problem('The new version is incomplete. Nothing was changed.');
  const moved = []; const move = (from, to) => { fs.renameSync(from, to); moved.push([from, to]); };
  try { for (const p of parts) { const here = path.join(root, p); if (fs.existsSync(here)) move(here, path.join(old, p)); move(path.join(fresh, p), here); } } // a running program can be moved, not replaced
  catch (e) { for (const [from, to] of moved.reverse()) fs.renameSync(to, from); throw new Problem(`The new version could not be put in place (${e.code || e.message}). Nothing was changed.`); }
  say('@progress 1'); say('@updated', found.version);
}

(async () => {
  try {
    if (process.argv[2] === '--install') return await install();
    remove(work); const found = await release(); say(...(found ? ['@update', found.version] : [found === null ? '@current' : '@unreachable']));
  } catch (e) { say('@error', e instanceof Problem ? e.message : e.stack); process.exitCode = 1; }
})();
