/**
 * Packages for Python, as pip would add them: found, fetched once, kept with the app, and
 * handed to Python when a script imports them.  numpy comes with the app.
 */
import { unzipSync } from 'fflate';
import { type KeptPackage, modulesOf, type PyodideLock, packagesFor, plainName, planPackages, requirement, suits, wheelName } from '../lib/nurbs/py/packages';
import { addedPackages, keepList, pythonStore } from '../platform/python-store';

/** Where Python's own files lie beside the app. */
let own = async (file: string): Promise<Uint8Array> => {
  const answer = await fetch(new URL(`pyodide/${file}`, document.baseURI));
  if (!answer.ok) throw new Error(`${file} is missing from the app.`);
  return new Uint8Array(await answer.arrayBuffer());
};
/** Takes Python's own files from elsewhere (tests). */
export function usePythonFiles(read: (file: string) => Promise<Uint8Array>): void {
  own = read;
  lock = packed = null;
}

let lock: Promise<PyodideLock & { readonly pyodide?: string }> | null = null;
let packed: Promise<{ readonly pyodide: string; readonly packages: readonly KeptPackage[] }> | null = null;
const json = async (file: string): Promise<unknown> => JSON.parse(new TextDecoder().decode(await own(file)));
const readLock = (): Promise<PyodideLock> => (lock ??= json('pyodide-lock.json') as Promise<PyodideLock>);
/** The packages that come with the app. */
const readPacked = () => (packed ??= json('packed.json') as NonNullable<typeof packed>);

export interface ListedPackage extends KeptPackage {
  /** It came with the app and cannot be removed. */
  readonly packed: boolean;
}
/** All that scripts can import besides Python's own library; what was added goes before what came with the app. */
export async function pythonPackages(): Promise<ListedPackage[]> {
  const [mine, theirs] = await Promise.all([addedPackages(), readPacked().catch(() => ({ packages: [] as KeptPackage[] }))]);
  const names = new Set(mine.map((p) => plainName(p.name)));
  return [...mine.map((p) => ({ ...p, packed: false })), ...theirs.packages.filter((p) => !names.has(plainName(p.name))).map((p) => ({ ...p, packed: true }))].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

const bytesOf = async (p: ListedPackage): Promise<Uint8Array> => {
  const bytes = p.packed ? await own(p.file) : await pythonStore().get(p.file);
  if (!bytes) throw new Error(`The package ${p.name} is no longer where it was kept: add it again (PythonPackages, Install).`);
  return bytes;
};

/** The wheels a script needs that Python does not have yet, those that others need first. */
export async function wheelsFor(modules: readonly string[], names: readonly string[], loaded: readonly string[]): Promise<{ file: string; bytes: Uint8Array }[]> {
  const all = await pythonPackages();
  for (const n of names) {
    const r = requirement(n);
    const have = all.find((p) => plainName(p.name) === plainName(r?.name ?? n));
    if (!have) throw new Error(`This script asks for the package ${n}, which is not here yet. "PythonPackages Install ${n}" fetches it once; after that it works without the internet.`);
  }
  const wanted = packagesFor(
    all,
    modules,
    names.map((n) => requirement(n)?.name ?? n),
  ) as ListedPackage[];
  const out: { file: string; bytes: Uint8Array }[] = [];
  for (const p of wanted) if (!loaded.includes(p.file)) out.push({ file: p.file, bytes: await bytesOf(p) });
  return out;
}

const about = (bytes: Uint8Array): { modules: string[]; needs: string[] } => {
  const names: string[] = [];
  let needs: string[] = [];
  const files = unzipSync(bytes, {
    filter: (f) => {
      names.push(f.name);
      return /^[^/]+\.dist-info\/METADATA$/.test(f.name);
    },
  });
  const metadata = Object.values(files)[0];
  if (metadata)
    needs = [
      // (What stands above the first empty line; below it is the description.)
      ...(new TextDecoder().decode(metadata).split(/\r?\n\r?\n/)[0] ?? '').matchAll(/^Requires-Dist:\s*(.+)$/gm),
    ].map((m) => m[1] as string);
  return { modules: modulesOf(names), needs };
};

/** Fetches packages by name, with all they need, and keeps them. */
export async function installPackages(asked: readonly string[], say: (words: string) => void = () => undefined): Promise<KeptPackage[]> {
  const [l, p, have] = await Promise.all([readLock(), readPacked(), pythonPackages()]);
  const store = pythonStore();
  say(`Looking for ${asked.join(', ')}…`);
  const plan = await planPackages(asked, { lock: l, pyodide: p.pyodide, have, project: (name, version) => store.project(name, version) });
  const added: KeptPackage[] = [];
  for (const [i, f] of plan.entries()) {
    say(`Fetching ${f.name} ${f.version} (${i + 1} of ${plan.length})…`);
    const bytes = await store.fetch(f);
    added.push({ name: f.name, version: f.version, file: f.file, modules: about(bytes).modules, needs: f.needs, size: bytes.length });
  }
  await take(added);
  return added;
}

/** Keeps new packages in the list; an older version of the same one goes. */
async function take(added: readonly KeptPackage[]): Promise<void> {
  const before = await addedPackages();
  const names = new Set(added.map((a) => plainName(a.name)));
  const files = new Set(added.map((a) => a.file));
  await keepList([...before.filter((b) => !names.has(plainName(b.name))), ...added]);
  for (const b of before) if (names.has(plainName(b.name)) && !files.has(b.file)) await pythonStore().drop(b.file);
}

/** Keeps a package from a wheel the person has; says what it needs that is not here. */
export async function addWheel(name: string, bytes: Uint8Array): Promise<{ added: KeptPackage; lacking: string[] }> {
  const w = wheelName(name);
  if (!w) throw new Error(`${name} is not a wheel: packages come as files whose names end in .whl.`);
  const l = await readLock();
  if (!suits(name, l.info))
    throw new Error(
      `${name} was built for another Python or another kind of computer. Wheels that work here end in "-py3-none-any.whl", or in "cp${l.info.python.split('.').slice(0, 2).join('')}-pyemscripten_${l.info.abi_version}_wasm32.whl".`,
    );
  let read: ReturnType<typeof about>;
  try {
    read = about(bytes);
  } catch {
    throw new Error(`${name} is damaged: it could not be opened.`);
  }
  const { markerHolds, markerValues } = await import('../lib/nurbs/py/packages');
  const needs = read.needs.flatMap((t) => {
    const r = requirement(t);
    return r && markerHolds(r.marker, markerValues(l.info.python)) ? [plainName(r.name)] : [];
  });
  const added: KeptPackage = { name: w.name, version: w.version, file: name, modules: read.modules, needs: [...new Set(needs)], size: bytes.length };
  await pythonStore().put(name, bytes);
  await take([added]);
  const have = new Set((await pythonPackages()).map((p) => plainName(p.name)));
  return { added, lacking: added.needs.filter((n) => !have.has(n)) };
}

/** Takes packages away again; says which others still need them. */
export async function removePackages(names: readonly string[]): Promise<{ removed: string[]; needed: string[] }> {
  const before = await addedPackages();
  const wanted = new Set(names.map(plainName));
  const gone = before.filter((p) => wanted.has(plainName(p.name)));
  const missing = [...wanted].filter((n) => !gone.some((p) => plainName(p.name) === n));
  if (missing.length) {
    const own = (await pythonPackages()).filter((p) => p.packed && missing.includes(plainName(p.name)));
    throw new Error(own.length ? `${own.map((p) => p.name).join(', ')} came with the app and stays.` : `${missing.join(', ')} is not among the packages that were added.`);
  }
  const rest = before.filter((p) => !gone.includes(p));
  await keepList(rest);
  for (const p of gone) await pythonStore().drop(p.file);
  return { removed: gone.map((p) => p.name), needed: rest.filter((p) => p.needs.some((n) => wanted.has(plainName(n)))).map((p) => p.name) };
}

/** Which package gives a module, where its name is not the module's own. */
export async function packageOf(module: string): Promise<string | null> {
  try {
    const l = await readLock();
    const hit = Object.values(l.packages).find((p) => p.package_type === 'package' && p.imports.includes(module));
    return hit?.name ?? null;
  } catch {
    return null;
  }
}
