/**
 * Where Python's packages are kept: a folder of the app's own data on the desktop
 * (src-tauri/src/python.rs, which also fetches them), the browser's own store elsewhere, where
 * packages come from files only.
 */
import { invoke } from '@tauri-apps/api/core';
import type { KeptPackage, PackageFile, PyPiProject } from '../lib/nurbs/py/packages';
import { isDesktop } from './index';

const LIST = 'packages.json';

export interface PythonStore {
  get(name: string): Promise<Uint8Array | null>;
  put(name: string, bytes: Uint8Array): Promise<void>;
  drop(name: string): Promise<void>;
  /** What PyPI says of a project, or of one version of it; null when it knows none. */
  project(name: string, version?: string): Promise<PyPiProject | null>;
  /** Fetches a package and keeps it. */
  fetch(p: PackageFile): Promise<Uint8Array>;
}

const desktop: PythonStore = {
  get: async (name) => {
    const bytes = new Uint8Array(await invoke<ArrayBuffer>('python_get', { name }));
    return bytes.length ? bytes : null;
  },
  put: (name, bytes) => invoke('python_put', bytes, { headers: { 'X-File-Name': encodeURIComponent(name) } }),
  drop: (name) => invoke('python_drop', { name }),
  project: async (name, version) => {
    const text = await invoke<string | null>('python_project', { url: `https://pypi.org/pypi/${encodeURIComponent(name)}/${version ? `${encodeURIComponent(version)}/` : ''}json` });
    return text ? (JSON.parse(text) as PyPiProject) : null;
  },
  fetch: async (p) => new Uint8Array(await invoke<ArrayBuffer>('python_fetch', { url: p.url, name: p.file, sha256: p.sha256 })),
};

const NO_NETWORK = 'In a web browser packages come from files only (PythonPackages, File): the NURBS Studio app fetches them itself.';
function browser(): PythonStore {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const r = indexedDB.open('nurbs-studio-python', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(new Error('The browser keeps nothing here: packages cannot be added.'));
    });
  const work = async <T>(mode: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const t = db.transaction('files', mode);
        const r = what(t.objectStore('files'));
        t.oncomplete = () => resolve(r.result);
        t.onerror = () => reject(new Error(`The browser could not keep the package: ${t.error?.message ?? 'no room'}.`));
      });
    } finally {
      db.close();
    }
  };
  return {
    get: async (name) => ((await work('readonly', (s) => s.get(name))) as Uint8Array | undefined) ?? null,
    put: async (name, bytes) => void (await work('readwrite', (s) => s.put(bytes, name))),
    drop: async (name) => void (await work('readwrite', (s) => s.delete(name))),
    project: () => Promise.reject(new Error(NO_NETWORK)),
    fetch: () => Promise.reject(new Error(NO_NETWORK)),
  };
}

let store: PythonStore | null = null;
/** Takes another store (tests). */
export function usePythonStore(s: PythonStore | null): void {
  store = s;
}
export function pythonStore(): PythonStore {
  store ??= isDesktop ? desktop : browser();
  return store;
}

/** The packages that were added, as the list of them says. */
export async function addedPackages(): Promise<KeptPackage[]> {
  try {
    const bytes = await pythonStore().get(LIST);
    const list = bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as unknown) : [];
    return Array.isArray(list) ? (list as KeptPackage[]).filter((p) => p && typeof p.file === 'string' && Array.isArray(p.modules)) : [];
  } catch {
    return [];
  }
}
export const keepList = (list: readonly KeptPackage[]): Promise<void> => pythonStore().put(LIST, new TextEncoder().encode(JSON.stringify(list, null, 1)));
