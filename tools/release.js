// node release.js <output folder>: makes OpenToon-<version>-portable.zip, the file that tools/update.js expects in a GitHub release tagged v<version>.
// Takes only what is committed, plus the launcher itself.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process'), root = path.join(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim(), version = fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim();
const changes = git('status', '--porcelain'); if (changes) { console.error('error: commit the changes first:\n' + changes); process.exit(1); }
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'opentoon-')), zip = path.join(out, `OpenToon-${version}-portable.zip`), tar = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'); fs.mkdirSync(out, { recursive: true });
for (const f of git('ls-files', '-z').split('\0').filter(Boolean)) if (!/^(\.git|(installer|dev)\/)/.test(f)) { const to = path.join(temp, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(root, f), to); }
fs.copyFileSync(path.join(root, 'OpenToon.exe'), path.join(temp, 'OpenToon.exe')); fs.rmSync(zip, { force: true });
execFileSync(tar, ['-a', '-cf', zip, '-C', temp, ...fs.readdirSync(temp)]); fs.rmSync(temp, { recursive: true, force: true }); console.log(zip, fs.statSync(zip).size);
