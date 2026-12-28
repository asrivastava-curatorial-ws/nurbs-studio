#!/usr/bin/env node
/**
 * Collects the licence texts of every production dependency (including
 * transitive ones) into one notice file.  Used by the Vite build, which ships
 * the result as THIRD-PARTY-LICENSES.txt; run directly to print it.
 *
 * Works with pnpm, npm and Yarn layouts: dependencies are found by walking up
 * from each package's real directory, the way Node itself resolves them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packedPythonLicenses } from './packed-python.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LICENSE_FILE = /^(?:licen[cs]e|copying|notice)(?:[.-].*)?$/i;

/** What a package holds without shipping the licence of it, keyed by that package; texts live in licenses/. */
const EMBEDDED = {
  rhino3dm: [
    {
      name: 'rhino3dm and the openNURBS it is built from (the licence the rhino3dm package names but does not include)',
      version: '9.2.0',
      license: 'MIT',
      repository: 'https://github.com/mcneel/rhino3dm',
      file: 'rhino3dm-LICENSE.txt',
    },
  ],
  'replicad-opencascadejs': [
    {
      name: 'Open CASCADE Technology (compiled into replicad-opencascadejs): the exception to its LGPL 2.1, which the package does not include',
      version: 'as built by replicad-opencascadejs 1.2.1',
      license: 'LGPL-2.1-only WITH OCCT-exception-1.0',
      repository: 'https://github.com/Open-Cascade-SAS/OCCT',
      file: 'occt-LGPL_EXCEPTION.txt',
    },
  ],
  pyodide: [
    {
      name: 'Pyodide (the licence the pyodide package names but does not include)',
      version: '314.0.8',
      license: 'MPL-2.0',
      repository: 'https://github.com/pyodide/pyodide',
      file: 'pyodide-MPL-2.0.txt',
    },
    {
      name: 'CPython and its standard library (compiled into Pyodide, which runs the Python scripts)',
      version: '3.14.2',
      license: 'PSF-2.0',
      repository: 'https://github.com/python/cpython',
      file: 'cpython-LICENSE.txt',
    },
  ],
};

/** What does not come from npm; texts live in licenses/. */
const BUNDLED = [
  {
    name: 'Blender with Cycles, the render engine (in the installers; a separate program)',
    version: '5.2.6',
    license: 'GPL-3.0',
    repository: 'https://projects.blender.org/blender/blender',
    file: 'cycles-NOTICE.txt',
  },
  {
    name: 'rhinoscriptsyntax (the names, parameters and defaults of its functions; what they do is written anew)',
    version: 'master, December 2026',
    license: 'MIT',
    repository: 'https://github.com/mcneel/rhinoscriptsyntax',
    file: 'rhinoscriptsyntax-LICENSE.txt',
  },
  {
    name: 'cadmpeg (the reader of SolidWorks, Inventor, Fusion, CATIA, NX and ACIS files, in cadmpeg.wasm)',
    version: '0.6.10',
    license: 'Apache-2.0',
    repository: 'https://github.com/cadmpeg/cadmpeg',
    file: 'cadmpeg-NOTICE.txt',
  },
  {
    name: 'mendeleev (figures of the chemical elements)',
    version: 'as published on PyPI in December 2026',
    license: 'MIT',
    repository: 'https://github.com/lmmentel/mendeleev',
    file: 'mendeleev-LICENSE.txt',
  },
];

/**
 * Rust crates compiled into the desktop program, with their licences and
 * where their source is published (crates.io).  Needs cargo; returns an empty
 * list without it, as in web-only builds.
 */
export function collectCrates(root = ROOT) {
  let meta;
  try {
    const out = execFileSync('cargo', ['metadata', '--format-version', '1', '--manifest-path', join(root, 'src-tauri', 'Cargo.toml')], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    meta = JSON.parse(out);
  } catch {
    return [];
  }
  const packages = new Map(meta.packages.map((pkg) => [pkg.id, pkg]));
  const nodes = new Map(meta.resolve.nodes.map((node) => [node.id, node]));
  const seen = new Set();
  const stack = [meta.resolve.root];
  while (stack.length > 0) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      // Only normal dependencies end up in the program.
      if (dep.dep_kinds.some((kind) => kind.kind === null)) stack.push(dep.pkg);
    }
  }
  seen.delete(meta.resolve.root);
  return [...seen]
    .map((id) => packages.get(id))
    .filter(Boolean)
    .map((pkg) => ({ name: pkg.name, version: pkg.version, license: pkg.license ?? 'see the crate', repository: pkg.repository ?? `https://crates.io/crates/${pkg.name}` }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

function findPackage(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(candidate)) return dirname(realpathSync(candidate));
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** The licence a package declares, or else the one its licence file is recognisably the text of. */
function licenseOf(pkg, texts = []) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((entry) => entry.type ?? entry).join(' OR ');
  const text = texts.join('\n');
  if (/Permission is hereby granted, free of charge/.test(text)) return 'MIT (from its licence file)';
  if (/Redistribution and use in source and binary forms/.test(text)) {
    return /Neither the name/.test(text) ? 'BSD-3-Clause (from its licence file)' : 'BSD-2-Clause (from its licence file)';
  }
  return 'UNKNOWN';
}

function repositoryOf(pkg) {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  return repo ? repo.replace(/^git\+/, '').replace(/\.git$/, '') : (pkg.homepage ?? '');
}

export function collectLicenses(root = ROOT) {
  const manifest = readJson(join(root, 'package.json'));
  const seen = new Map();
  const queue = Object.keys(manifest.dependencies ?? {}).map((name) => ({ name, from: root }));
  while (queue.length > 0) {
    const { name, from } = queue.shift();
    const dir = findPackage(name, from);
    if (!dir) continue; // An optional dependency that is not installed on this platform.
    const pkg = readJson(join(dir, 'package.json'));
    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) continue;
    const files = readdirSync(dir)
      .filter((file) => LICENSE_FILE.test(file))
      .sort();
    const texts = files.map((file) => readFileSync(join(dir, file), 'utf8').trim());
    seen.set(key, { name: pkg.name, version: pkg.version, license: licenseOf(pkg, texts), repository: repositoryOf(pkg), texts });
    for (const dependency of Object.keys(pkg.dependencies ?? {})) queue.push({ name: dependency, from: dir });
    for (const dependency of Object.keys(pkg.optionalDependencies ?? {})) queue.push({ name: dependency, from: dir });
  }
  // Software inside a package whose licence the package itself does not ship.
  for (const [parent, components] of Object.entries(EMBEDDED)) {
    if (![...seen.values()].some((pkg) => pkg.name === parent)) continue;
    for (const component of components) {
      seen.set(`${component.name}@${component.version}`, { ...component, texts: [readFileSync(join(root, 'licenses', component.file), 'utf8').trim()] });
    }
  }
  for (const component of BUNDLED) {
    seen.set(`${component.name}@${component.version}`, { ...component, texts: [readFileSync(join(root, 'licenses', component.file), 'utf8').trim()] });
  }
  // Python packages that come with the app, whose licences are inside them.
  for (const p of packedPythonLicenses(join(root, 'vendor', 'python'))) {
    seen.set(`${p.name}@${p.version}`, { name: `${p.name} (for Python scripts)`, version: p.version, license: p.license, repository: `https://pypi.org/project/${p.name}/`, texts: [p.text] });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

export function renderNotice(packages, crates = []) {
  const header = ['NURBS Studio includes the following open-source software.', 'Each component is distributed under the licence shown with it.', '', `${packages.length} packages.`, ''].join('\n');
  const body = packages
    .map((pkg) => {
      const title = `${pkg.name} ${pkg.version}`;
      const lines = [title, '-'.repeat(title.length), `Licence: ${pkg.license}`];
      if (pkg.repository) lines.push(`Source: ${pkg.repository}`);
      lines.push('', pkg.texts.length > 0 ? pkg.texts.join('\n\n') : `(No licence file is included in the package; it declares the ${pkg.license} licence.)`);
      return lines.join('\n');
    })
    .join('\n\n\n');
  const rust = crates.length
    ? `\n\n\nRust crates in the desktop program\n----------------------------------\nEach is published with its source and licence text at the address shown (crates.io).\n\n${crates.map((c) => `${c.name} ${c.version}: ${c.license} (${c.repository})`).join('\n')}\n`
    : '';
  return `${header}\n${body}\n${rust}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const packages = collectLicenses();
  if (process.argv.includes('--summary')) {
    const counts = new Map();
    for (const pkg of packages) counts.set(pkg.license, (counts.get(pkg.license) ?? 0) + 1);
    for (const [license, count] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(4)}  ${license}`);
  } else {
    process.stdout.write(renderNotice(packages, collectCrates()));
  }
}
