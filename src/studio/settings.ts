/**
 * What a person sets up to their liking and keeps between models: the theme, aliases, keys,
 * snaps, saved macros and where outside programs are.  Kept in the browser's local storage.
 */

import type { WindowLayout } from './commands/window';
import type { Exchange } from './exchange';
import { DEFAULT_TOOLBARS, type Toolbar } from './toolbars';
import type { ViewColours } from './view';

/** Colours of one's own, each as #rrggbb; those left out are the theme's. */
export interface Appearance extends ViewColours {
  readonly locked?: string;
  readonly newLayer?: string;
  /** What ShowEdges draws open edges in. */
  readonly edges?: string;
}

export interface Macro {
  readonly name: string;
  readonly text: string;
}

export interface Settings {
  readonly theme: 'dark' | 'light';
  /** Words typed in place of commands: "ze" for "ZoomExtents". */
  readonly aliases: Readonly<Record<string, string>>;
  /** Keys (with Ctrl, or function keys) and the command line each runs. */
  readonly shortcuts: Readonly<Record<string, string>>;
  readonly snaps: readonly string[];
  readonly grid: number;
  readonly gumball: boolean;
  /** Whether the status bar shows world coordinates instead of the construction plane's. */
  readonly worldCoords: boolean;
  readonly macros: readonly Macro[];
  /** The Python script last worked on in the script editor. */
  readonly script?: string;
  /** The RhinoScript last worked on in its editor. */
  readonly rhinoscript?: string;
  /** Where Blender is, for rendering; empty lets the app look for it. */
  readonly blender: string;
  /** What Render makes pictures with (SetCurrentRenderPlugIn): the Cycles packed with the app, a Blender of one's own, or the views themselves. */
  readonly renderer: 'Cycles' | 'Blender' | 'Views';
  /** The folder plugins, macros and renderings are kept in (desktop app); empty uses the app's own. */
  readonly folder: string;
  /** How many pixels of this screen make a millimetre, once Zoom1To1Calibrate has measured it. */
  readonly pxPerMm?: number;
  /** Toolbars and menus of one's own (Toolbar), the pop-up menu's favourites (PopupMenu), and arrangements of the window by name (WindowLayout). */
  readonly toolbars: readonly Toolbar[];
  readonly favourites: readonly string[];
  readonly windowLayouts: readonly WindowLayout[];
  /** Which parts of the window show, where that is not as in a new one. */
  readonly parts: Readonly<Record<string, boolean>>;
  /** Folders to take parts and pictures from (Libraries). */
  readonly libraries: readonly { readonly name: string; readonly path: string }[];
  /** Questions told not to be asked again, each with the answer it was given. */
  readonly quiet: Readonly<Record<string, string>>;
  /** When to tell that long work has ended, and how (Alerter). */
  readonly alerter: { readonly on: boolean; readonly seconds: number; readonly sound: boolean; readonly notice: boolean };
  /** How files of other programs are read and written (see exchange.ts). */
  readonly exchange: Exchange;
  readonly colours: Appearance;
  /** Whether ShowEdges shows every edge, or only the open ones. */
  readonly allEdges: boolean;
  /** Folders that files are looked for in by name (AddSearchPath). */
  readonly searchPaths: readonly string[];
  /** Whether the model is kept in this computer's own storage by itself: after every change (0), or every so many minutes; and the name it is kept under. */
  readonly autosave: { readonly on: boolean; readonly minutes: number; readonly name: string };
  /** What new models can start from (SaveAsTemplate), the one New offers first (none for an empty model), and a folder with more of them. */
  readonly templates: readonly { readonly name: string; readonly model: string }[];
  readonly template: string;
  readonly templateFolder: string;
}

/** The name the model is kept under until another is given. */
export const KEPT_AS = 'current-model';

/** Rhino's own aliases, for hands that know them. */
export const DEFAULT_ALIASES: Readonly<Record<string, string>> = {
  c: 'SelCrossing',
  w: 'SelWindow',
  m: 'Move',
  u: 'Undo',
  o: 'Ortho',
  s: 'Snap',
  p: 'Planar',
  pon: 'PointsOn',
  poff: 'PointsOff',
  con: 'CurvatureGraph',
  coff: 'CurvatureGraphOff',
  z: 'Zoom',
  ze: 'ZoomExtents',
  zea: 'ZoomExtentsAll',
  zs: 'ZoomSelected',
  zsa: 'ZoomSelectedAll',
  selpolysurface: 'SelPolysrf',
};

/** Rhino's own keys.  Letters are with Ctrl; "shift+" and "alt+" go in front. */
export const DEFAULT_SHORTCUTS: Readonly<Record<string, string>> = {
  z: 'Undo',
  y: 'Redo',
  s: 'Save',
  o: 'Open',
  n: 'New',
  p: 'Print',
  a: 'SelAll',
  c: 'CopyToClipboard',
  v: 'Paste',
  x: 'Cut',
  g: 'Group',
  'shift+g': 'Ungroup',
  h: 'Hide',
  'alt+h': 'Show',
  'shift+h': 'HideSwap',
  l: 'Lock',
  'alt+l': 'Unlock',
  j: 'Join',
  t: 'Trim',
  'shift+s': 'Split',
  i: 'Insert',
  b: 'Block',
  w: 'ZoomWindow',
  'shift+e': 'ZoomExtents',
  'alt+e': 'ZoomExtentsAll',
  m: 'MaxViewport',
  f1: 'Help',
  f2: 'CommandHistory',
  f3: 'Properties',
  f6: 'Camera',
  f7: 'Grid',
  f8: "'Ortho",
  f9: "'GridSnap",
  f10: 'PointsOn',
  f11: 'PointsOff',
};

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  aliases: DEFAULT_ALIASES,
  shortcuts: DEFAULT_SHORTCUTS,
  snaps: ['end', 'mid', 'cen', 'point', 'int', 'quad', 'vertex', 'grid'],
  grid: 1,
  gumball: true,
  worldCoords: false,
  macros: [],
  blender: '',
  renderer: 'Cycles',
  folder: '',
  toolbars: DEFAULT_TOOLBARS,
  favourites: [],
  windowLayouts: [],
  parts: {},
  libraries: [],
  quiet: {},
  alerter: { on: false, seconds: 10, sound: true, notice: true },
  exchange: {},
  colours: {},
  allEdges: false,
  searchPaths: [],
  autosave: { on: true, minutes: 0, name: KEPT_AS },
  templates: [],
  template: '',
  templateFolder: '',
};

const KEY = 'nurbs-studio:settings';

export function loadSettings(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Settings> | null;
    if (!stored || typeof stored !== 'object') return DEFAULT_SETTINGS;
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      autosave: { ...DEFAULT_SETTINGS.autosave, ...stored.autosave },
      aliases: { ...(stored.aliases ?? DEFAULT_ALIASES) },
      shortcuts: { ...(stored.shortcuts ?? DEFAULT_SHORTCUTS) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // A full or closed store only means the settings last for this sitting.
  }
}

const USAGE = 'nurbs-studio:usage';
/** How often each command was run in this browser or app (PopupPopular). */
export function loadUsage(): Record<string, number> {
  try {
    const stored = JSON.parse(localStorage.getItem(USAGE) ?? '{}') as unknown;
    return stored && typeof stored === 'object' ? Object.fromEntries(Object.entries(stored).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0)) : {};
  } catch {
    return {};
  }
}
export function saveUsage(usage: Readonly<Record<string, number>>): void {
  try {
    localStorage.setItem(USAGE, JSON.stringify(usage));
  } catch {
    // Counted for this sitting only.
  }
}

/** "name = command line" on each line, as the Options page shows aliases and keys. */
export function parsePairs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split('\n')) {
    const at = raw.indexOf('=');
    if (at < 1) continue;
    const key = raw.slice(0, at).trim().toLowerCase();
    const value = raw.slice(at + 1).trim();
    if (key && value) out[key] = value;
  }
  return out;
}

export const pairsText = (pairs: Readonly<Record<string, string>>): string =>
  Object.entries(pairs)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k} = ${v}`)
    .join('\n');
