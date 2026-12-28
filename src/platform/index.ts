/**
 * The few things that differ between the desktop shell and a plain browser: the clipboard,
 * saving and opening files, opening links, and the programs on the computer that the app can
 * hand work to (Blender, for rendering).  Everything else is ordinary web code, which is what
 * keeps the app testable without the shell.
 */
import { invoke } from '@tauri-apps/api/core';

export const isDesktop: boolean = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function copyText(text: string): Promise<void> {
  if (isDesktop) {
    try {
      const { writeText } = await import('@tauri-apps/plugin-clipboard-manager');
      await writeText(text);
      return;
    } catch {
      // fall through to the web APIs
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // fall through to the legacy command
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('The clipboard is not available. Select the text and press Ctrl+C instead.');
}

export async function readClipboardText(): Promise<string> {
  if (isDesktop) {
    try {
      const { readText } = await import('@tauri-apps/plugin-clipboard-manager');
      return await readText();
    } catch {
      // fall through to the web API
    }
  }
  try {
    return await navigator.clipboard.readText();
  } catch {
    throw new Error('Clipboard access was not allowed.');
  }
}

export type SaveOutcome = { readonly saved: true; readonly location: string } | { readonly saved: false };

/** Saves through a native "Save as" dialog on the desktop, or as a download in a browser. */
export async function saveFile(name: string, data: string | Uint8Array | Blob, mime = 'application/octet-stream'): Promise<SaveOutcome> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
  if (isDesktop) {
    // The bytes travel as a raw IPC body (no Base64 or JSON overhead); the name goes in a header.
    const folder = workingFolder();
    const path = await invoke<string | null>('save_file', bytes, { headers: { 'X-File-Name': encodeURIComponent(name), ...(folder ? { 'X-Folder': encodeURIComponent(folder) } : {}) } });
    return path === null ? { saved: false } : { saved: true, location: path };
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { saved: true, location: 'your downloads folder' };
}

const FOLDER_KEY = 'nurbs-studio:working-folder';

/** The folder the saving windows open in (desktop app); empty for the documents folder. */
export function workingFolder(): string {
  try {
    return localStorage.getItem(FOLDER_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Has the saving windows open in a folder from now on (the desktop app). */
export function keepWorkingFolder(folder: string): void {
  try {
    localStorage.setItem(FOLDER_KEY, folder);
  } catch {
    // Kept for this run only when the storage cannot be written.
  }
}

/** The folder the program is in; null in a browser. */
export const programFolder = async (): Promise<string | null> => (isDesktop ? invoke<string | null>('program_folder') : null);

/** Asks for the folder the saving windows open in, and keeps it.  Answers with what to tell the person. */
export async function chooseWorkingFolder(): Promise<string> {
  if (!isDesktop) return 'A browser saves files where its own settings say (the downloads folder, as a rule): the page cannot choose the folder. The desktop app can.';
  const picked = await invoke<string | null>('choose_folder', { start: workingFolder() });
  if (picked === null) return workingFolder() ? `The working folder stays ${workingFolder()}.` : 'No working folder was chosen: saving starts in your documents folder.';
  keepWorkingFolder(picked);
  return `Saving now starts in ${picked}.`;
}

/**
 * Makes the window fill the screen, puts it away, or brings it back.  A browser tab can only go
 * full screen and come back; what it cannot do is said in the answer.
 */
export async function windowState(what: 'maximize' | 'minimize' | 'restore'): Promise<string> {
  if (isDesktop) {
    await invoke('window_state', { what });
    return '';
  }
  if (what === 'maximize') {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    return '';
  }
  if (what === 'restore') {
    if (document.fullscreenElement) await document.exitFullscreen();
    return '';
  }
  return 'A browser tab cannot put itself away: use the browser’s own button. The desktop app can.';
}

function pick(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    if (accept !== '') input.accept = accept;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(Array.from(input.files ?? []));
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** Opens the system file picker for several files.  Resolves with an empty list when dismissed. */
export const pickFiles = (accept = ''): Promise<File[]> => pick(accept, true);

/** Opens the system file picker.  Resolves with `null` when the dialog is dismissed. */
export const pickFile = (accept = ''): Promise<File | null> => pick(accept, false).then((files) => files[0] ?? null);

export const MAX_TEXT_FILE = 64 * 1024 * 1024;

export async function readTextFile(file: File): Promise<string> {
  if (file.size > MAX_TEXT_FILE) throw new Error(`"${file.name}" is too large to open as text (the limit is 64 MB).`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Old DXF and IGES files are often in a one-byte encoding.
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^\uFEFF/, '');
}

/** Opens a web or e-mail link in the system's browser or mail program. */
export async function openLink(url: string): Promise<void> {
  if (!/^(https?:|mailto:)/i.test(url.trim())) throw new Error('Only web (http, https) and e-mail links can be opened.');
  if (!isDesktop) {
    window.open(url.trim(), '_blank', 'noopener,noreferrer');
    return;
  }
  await invoke('open_link', { url: url.trim() });
}

/** Shows the manual shipped beside the app: in a window of its own on the desktop, in a new tab in a browser. */
export async function openManual(): Promise<void> {
  if (isDesktop) {
    await invoke('show_manual');
    return;
  }
  window.open(new URL('manual.html', document.baseURI).href, '_blank', 'noopener');
}

/** The model the desktop app was started with ("Open with" in a file manager), if it was started with one. */
export async function startupFile(): Promise<File | null> {
  if (!isDesktop) return null;
  const names = await invoke<string[]>('startup_files');
  const name = names[0];
  if (name === undefined) return null;
  return new File([await invoke<ArrayBuffer>('startup_file', { index: 0 })], name);
}

/* --------------------------------------------------------------- rendering -- */

/** Something that can ray-trace: the Cycles engine packed with the desktop app, or a Blender installed on the computer. */
export interface RenderEngine {
  readonly kind: 'packed' | 'blender';
  /** The Blender program; empty for the packed engine. */
  readonly path: string;
  /** As "Blender 5.2.6 LTS" for the packed engine, "4.2.3" for an installed Blender. */
  readonly version: string;
}

/**
 * What can render here, best first (the desktop app only): the engine packed with the app, then a
 * Blender at the place given, on the PATH, or where it is usually installed.
 */
export async function renderEngines(hint = ''): Promise<RenderEngine[]> {
  if (!isDesktop) return [];
  return invoke<RenderEngine[]>('render_engines', { hint });
}

/** Renders a scene with a script and answers with the picture (PNG).  The desktop app only. */
export async function renderWith(engine: RenderEngine, glb: Uint8Array, script: string, film = false): Promise<Uint8Array> {
  if (!isDesktop) throw new Error('A render can only be started from the desktop app. Save a render kit instead and run Blender on it.');
  await invoke('render_put', glb, { headers: { 'X-File-Name': 'scene.glb' } });
  await invoke('render_put', new TextEncoder().encode(script), { headers: { 'X-File-Name': 'render.py' } });
  // A picture (PNG), or for an animation its film (MP4).
  return new Uint8Array(await invoke<ArrayBuffer>('render_run', { kind: engine.kind, blender: engine.path, film }));
}

/** Stops the render that is running, if one is. */
export async function cancelRender(): Promise<void> {
  if (isDesktop) await invoke('render_cancel');
}
