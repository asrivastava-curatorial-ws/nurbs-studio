/**
 * Folders of the computer, looked into by the files panel: only those the person has chosen in
 * the system's own window, and what lies inside them.  The desktop app reads them by itself; a
 * browser lends them to the page (where it can keep them, it asks again before the next use), or
 * hands over the files of a folder once.
 */
import { invoke } from '@tauri-apps/api/core';
import { loadDocument, saveDocument } from '../lib/kv-store';
import { isDesktop } from './index';

export interface FolderEntry {
  readonly name: string;
  readonly folder: boolean;
  /** In bytes, where it is known without opening the file. */
  readonly size?: number;
}
export interface OpenFolder {
  readonly path: string;
  list(): Promise<FolderEntry[]>;
  file(name: string): Promise<File>;
  into(name: string): Promise<OpenFolder>;
  /** The folder around it; null at the one that was chosen. */
  up(): OpenFolder | null;
}

const inOrder = (all: readonly FolderEntry[]): FolderEntry[] =>
  [...all].sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

/* -- the desktop app -- */

const SEPARATOR = /[\\/]/;
const joined = (path: string, name: string): string => `${path.replace(/[\\/]+$/, '')}${path.includes('\\') && !path.includes('/') ? '\\' : '/'}${name}`;
function onDisk(path: string, above: OpenFolder | null): OpenFolder {
  const me: OpenFolder = {
    path,
    list: async () => inOrder(await invoke<FolderEntry[]>('list_folder', { path })),
    file: async (name) => new File([await invoke<ArrayBuffer>('folder_file', { path: joined(path, name) })], name),
    into: async (name) => onDisk(joined(path, name), me),
    up: () => above,
  };
  return me;
}

/* -- a browser that lends folders to pages -- */

interface Handle {
  readonly kind: 'file' | 'directory';
  readonly name: string;
  values(): AsyncIterable<Handle>;
  getFile(): Promise<File>;
  getFileHandle(name: string): Promise<Handle>;
  getDirectoryHandle(name: string): Promise<Handle>;
  queryPermission?(o: { mode: 'read' }): Promise<string>;
  requestPermission?(o: { mode: 'read' }): Promise<string>;
}
type Picker = (o?: { mode?: 'read'; id?: string }) => Promise<Handle>;
const picker = (): Picker | undefined => (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker;
const KEPT = 'nurbs-studio-folder:';

function lent(handle: Handle, path: string, above: OpenFolder | null): OpenFolder {
  const me: OpenFolder = {
    path,
    list: async () => {
      const all: FolderEntry[] = [];
      for await (const h of handle.values()) if (!h.name.startsWith('.')) all.push({ name: h.name, folder: h.kind === 'directory' });
      return inOrder(all);
    },
    file: async (name) => (await handle.getFileHandle(name)).getFile(),
    into: async (name) => lent(await handle.getDirectoryHandle(name), `${path}/${name}`, me),
    up: () => above,
  };
  return me;
}

/* -- any other browser: the files of a folder, handed over once -- */

function handed(files: ReadonlyMap<string, File>, path: string, above: OpenFolder | null): OpenFolder {
  const inside = `${path}/`;
  const me: OpenFolder = {
    path,
    list: async () => {
      const all = new Map<string, FolderEntry>();
      for (const [at, f] of files) {
        if (!at.startsWith(inside)) continue;
        const [name = '', ...rest] = at.slice(inside.length).split('/');
        if (name.startsWith('.')) continue;
        all.set(name, rest.length ? { name, folder: true } : { name, folder: false, size: f.size });
      }
      return inOrder([...all.values()]);
    },
    file: async (name) => {
      const f = files.get(inside + name);
      if (!f) throw new Error(`${name} is not in this folder any more.`);
      return f;
    },
    into: async (name) => handed(files, inside + name, me),
    up: () => above,
  };
  return me;
}
/** Folders handed over in this sitting, by the path they were kept as a library under. */
const sitting = new Map<string, OpenFolder>();

function askForFiles(): Promise<OpenFolder | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    (input as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const files = new Map([...(input.files ?? [])].map((f) => [f.webkitRelativePath || f.name, f]));
      const top = [...files.keys()][0]?.split('/')[0];
      const made = top ? handed(files, top, null) : null;
      if (made) sitting.set(made.path, made);
      resolve(made);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve(null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

/* ---------------------------------------------------------------- for the panel -- */

/** Asks for a folder to look into; null when the person chose none. */
export async function chooseFolder(start = ''): Promise<OpenFolder | null> {
  if (isDesktop) {
    const path = await invoke<string | null>('choose_folder', { start });
    return path === null ? null : onDisk(path, null);
  }
  const ask = picker();
  if (!ask) return askForFiles();
  try {
    const handle = await ask({ mode: 'read', id: 'nurbs-studio' });
    await saveDocument(KEPT + handle.name, handle).catch(() => undefined);
    return lent(handle, handle.name, null);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

/** Opens a folder kept as a library.  A browser may ask whether the page may read it again. */
export async function openLibrary(path: string): Promise<OpenFolder> {
  if (isDesktop) return onDisk(path, null);
  const once = sitting.get(path);
  if (once) return once;
  const [top = '', ...rest] = path.split(SEPARATOR);
  const handle = await loadDocument<Handle>(KEPT + top);
  if (!handle?.values) throw new Error(`${path} has to be chosen again: this browser does not keep folders for a page.`);
  if ((await handle.queryPermission?.({ mode: 'read' })) !== 'granted' && (await handle.requestPermission?.({ mode: 'read' })) !== 'granted')
    throw new Error(`The browser was not allowed to read ${path}.`);
  let at = lent(handle, top, null);
  for (const name of rest) at = await at.into(name);
  return at;
}
