// Builds installer/Windowwasher-installer.exe: everything another PC needs, without your own data.
// Required: Inno Setup 6 (winget install JRSoftware.InnoSetup).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
// Prepare in a short folder: Inno Setup cannot handle very long paths.
const work = mkdtempSync(join(tmpdir(), 'ww-')), app = join(work, 'content');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });

const iscc = [process.env.ISCC, join(process.env.LOCALAPPDATA ?? '', 'Programs/Inno Setup 6/ISCC.exe'), join(process.env['ProgramFiles(x86)'] ?? '', 'Inno Setup 6/ISCC.exe')]
  .find((p) => p && existsSync(p));
if (!iscc) throw new Error('Inno Setup 6 was not found. Install it with: winget install JRSoftware.InnoSetup');

run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn']);
run('cmd.exe', ['/c', 'windows\\build.cmd']);

// Only what is listed here is included; so never data/ or the log.
mkdirSync(app);
const copy = (from, to = from) => cpSync(join(root, from), join(app, to), { recursive: true });
for (const f of ['server', 'shared', 'dist', 'package.json', 'Windowwasher.exe', 'Windowwasher.ico', 'node_modules/ws']) copy(f);
copy('node_modules/ws/LICENSE', 'licenses/ws.txt');
copy('node_modules/three/LICENSE', 'licenses/three.txt');
cpSync(process.execPath, join(app, 'node/node.exe'));

writeFileSync(join(app, 'licenses/node.txt'), `Node.js ${process.version}, https://nodejs.org\nLicense: https://github.com/nodejs/node/blob/${process.version}/LICENSE\n`);
cpSync(join(root, 'windows/installer.iss'), join(work, 'installer.iss'));

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
run(iscc, ['/Qp', `/DAppVer=${version}`, `/O${work}`, join(work, 'installer.iss')]);
const file = join(root, 'installer/Windowwasher-installer.exe');
mkdirSync(join(root, 'installer'), { recursive: true });
cpSync(join(work, 'Windowwasher-installer.exe'), file);
if (process.argv.includes('--keep')) console.log(`Prepared in ${work}`);
else rmSync(work, { recursive: true, force: true });
console.log(`\nDone: ${file} (${Math.round(statSync(file).size / 1048576)} MB)`);
