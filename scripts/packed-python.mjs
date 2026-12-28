/**
 * The Python packages that come with the app (vendor/python): what each is, which modules it
 * gives and what it needs, for the list the app reads (pyodide/packed.json).  A wheel has to be
 * the one Pyodide's own list names, by its checksum.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';

const read = (file) => {
  const names = [];
  const files = unzipSync(new Uint8Array(readFileSync(file)), {
    filter: (f) => {
      names.push(f.name);
      return /^[^/]+\.dist-info\/(?:licenses\/.+|LICEN[CS]E[^/]*|COPYING[^/]*|METADATA)$/i.test(f.name);
    },
  });
  return { names, files };
};

/** What `pyodide/packed.json` says. */
export function packedPython(folder, lockFile) {
  const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
  const version = JSON.parse(readFileSync(join(lockFile, '../package.json'), 'utf8')).version;
  const packages = readdirSync(folder)
    .filter((n) => n.endsWith('.whl'))
    .sort()
    .map((file) => {
      const bytes = readFileSync(join(folder, file));
      const entry = Object.values(lock.packages).find((p) => p.file_name === file);
      if (!entry) throw new Error(`vendor/python/${file} is not a package of Pyodide ${version}: its version has to be the one in pyodide-lock.json.`);
      if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error(`vendor/python/${file} is not the file Pyodide's list names: its checksum differs.`);
      const { names } = read(join(folder, file));
      const modules = [...new Set(names.filter((n) => /\.(py|so)$/.test(n) && /^[A-Za-z_]\w*(\/|\.)/.test(n) && !/\.(dist-info|data)\//.test(n)).map((n) => n.split(/[/.]/)[0]))].sort();
      return { name: entry.name, version: entry.version, file, modules, needs: entry.depends, size: bytes.length };
    });
  return { pyodide: version, packages };
}

/** Each package with the words of its licences, for the notice. */
export function packedPythonLicenses(folder) {
  return readdirSync(folder)
    .filter((n) => n.endsWith('.whl'))
    .sort()
    .map((file) => {
      const { files } = read(join(folder, file));
      const word = (b) => new TextDecoder().decode(b);
      const metadata = word(Object.entries(files).find(([n]) => /\/METADATA$/.test(n))?.[1] ?? new Uint8Array());
      const field = (name) => new RegExp(`^${name}:\\s*(.+)$`, 'mi').exec(metadata)?.[1]?.trim() ?? '';
      return {
        name: field('Name'),
        version: field('Version'),
        license: field('License-Expression') || field('License').split('\n')[0],
        text: Object.entries(files)
          .filter(([n]) => !/\/METADATA$/.test(n))
          .map(([n, b]) => `--- ${n.replace(/^[^/]+\.dist-info\//, '')} ---\n\n${word(b).trim()}`)
          .join('\n\n'),
      };
    });
}
