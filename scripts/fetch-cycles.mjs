#!/usr/bin/env node
/**
 * Fetches the render engine that is packed into the installers: a private Python
 * (python-build-standalone) and Blender's engine module (bpy, which holds Cycles) from PyPI,
 * every file checked against a checksum kept in src-tauri/cycles/.
 *
 *   node scripts/fetch-cycles.mjs                     into src-tauri/resources/cycles
 *   node scripts/fetch-cycles.mjs --out DIR           somewhere else
 *   node scripts/fetch-cycles.mjs --python /usr/bin/python3.13
 *                                                     use a Python 3.13 already on this computer
 *                                                     (for trying things out; not for installers)
 *
 * Needs tar on the PATH (Linux, macOS and Windows 10 and later all have it).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PINS = JSON.parse(readFileSync(join(ROOT, 'src-tauri/cycles/pins.json'), 'utf8'));
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = resolve(option('--out') ?? join(ROOT, 'src-tauri/resources/cycles'));
const ownPython = option('--python');
const platform = `${process.platform}-${process.arch}`;
const windows = process.platform === 'win32';

const sha256 = (file) =>
  new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => done(hash.digest('hex')))
      .on('error', fail);
  });

async function download(url, file, wanted) {
  if (existsSync(file) && (await sha256(file)) === wanted) return;
  console.log(`Fetching ${url}`);
  const answer = await fetch(url, { redirect: 'follow' });
  if (!answer.ok || !answer.body) throw new Error(`${url} answered ${answer.status}`);
  await pipeline(Readable.fromWeb(answer.body), createWriteStream(file));
  const got = await sha256(file);
  if (got !== wanted) {
    rmSync(file, { force: true });
    throw new Error(`${url} is not the file that was pinned (sha256 ${got}, wanted ${wanted}).`);
  }
}

const build = PINS.python.builds[platform];
if (!build && !ownPython) {
  console.log(`No render engine is pinned for ${platform}; the app will render with an installed Blender there.`);
  process.exit(0);
}

mkdirSync(out, { recursive: true });
const pythonFolder = join(out, 'python');
const site = join(out, 'site');
for (const stale of [pythonFolder, site]) rmSync(stale, { recursive: true, force: true });

let python;
if (ownPython) {
  const version = execFileSync(ownPython, ['-I', '-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' }).trim();
  if (version !== PINS.python.version.split('.').slice(0, 2).join('.')) throw new Error(`${ownPython} is Python ${version}; the engine needs ${PINS.python.version.split('.').slice(0, 2).join('.')}.`);
  mkdirSync(join(pythonFolder, 'bin'), { recursive: true });
  python = join(pythonFolder, 'bin', 'python3');
  symlinkSync(resolve(ownPython), python);
} else {
  const cache = join(ROOT, 'src-tauri/target/cycles-downloads');
  mkdirSync(cache, { recursive: true });
  const archive = join(cache, build.file);
  await download(`${PINS.python.from}/${PINS.python.release}/${encodeURIComponent(build.file)}`, archive, build.sha256);
  // The archive holds one folder, python/.  On Windows its own tar: another one found first (Git's) takes "C:" for the name of a computer.
  const tar = windows ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-xzf', archive, '-C', out], { stdio: 'inherit' });
  python = windows ? join(pythonFolder, 'python.exe') : join(pythonFolder, 'bin', 'python3');
  if (!existsSync(python)) throw new Error(`The Python archive did not unpack as expected (${python} is missing).`);
}

const install = (...more) =>
  execFileSync(
    python,
    [
      '-I',
      '-m',
      'pip',
      'install',
      '--disable-pip-version-check',
      '--no-input',
      '--no-deps',
      '--only-binary=:all:',
      '--require-hashes',
      '--no-compile',
      ...more,
      '--target',
      site,
      '-r',
      join(ROOT, 'src-tauri/cycles/requirements.txt'),
    ],
    { stdio: 'inherit', env: { ...process.env, PIP_ROOT_USER_ACTION: 'ignore' } },
  );
console.log(`Installing ${PINS.engine} with ${python}`);
try {
  install();
} catch {
  // Blender's older versions leave PyPI after some years and stay on its own server; the checksums are the same.
  console.log('Not all of it is on PyPI; trying the server of Blender as well.');
  rmSync(site, { recursive: true, force: true });
  install('--extra-index-url', 'https://download.blender.org/pypi/');
}

// What a render never uses: pip itself, test suites, Tk, and the helper programs wheels bring.
const prune = (folder, names) => {
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder)) if (names.some((n) => (n instanceof RegExp ? n.test(name) : n === name))) rmSync(join(folder, name), { recursive: true, force: true });
};
prune(site, ['bin', 'Scripts']);
if (!ownPython) {
  const lib = windows ? join(pythonFolder, 'Lib') : join(pythonFolder, 'lib', `python${PINS.python.version.split('.').slice(0, 2).join('.')}`);
  prune(lib, ['test', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip']);
  prune(join(lib, 'site-packages'), [/^pip($|-)/, /^setuptools($|-)/]);
  prune(windows ? join(pythonFolder, 'tcl') : join(pythonFolder, 'lib'), [/^(tcl|tk|itcl|thread)\d/i, /^libtcl/, /^libtk/]);
  prune(pythonFolder, ['share', 'include']);
}

for (const name of ['engine.py', 'NOTICE.txt', 'GPL-3.0.txt']) copyFileSync(join(ROOT, 'src-tauri/cycles', name), join(out, name));
writeFileSync(join(out, 'VERSION'), `${PINS.engine}\n`);

const said = execFileSync(python, ['-I', '-B', join(out, 'engine.py')], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .pop();
if (!said?.startsWith('Blender ')) throw new Error(`The engine did not start: ${said}`);
const size = (folder) => readdirSync(folder, { withFileTypes: true, recursive: true }).reduce((sum, e) => (e.isFile() ? sum + statSync(join(e.parentPath, e.name)).size : sum), 0);
console.log(`${said} is ready in ${out} (${Math.round((size(site) + (ownPython ? 0 : size(pythonFolder))) / 1e6)} MB).`);
