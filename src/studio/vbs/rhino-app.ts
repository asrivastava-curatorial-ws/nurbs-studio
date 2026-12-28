/**
 * Rhino's methods for the program itself: aliases, search folders, autosave, plugins, snaps and
 * versions; for toolbars; for the model's render and mesh settings; for what things print and
 * render with; and for the views, their titles and wallpapers, and layouts with their details.
 */
import { add, applyMatrix, cross, curveDomain, curvePoint, type NurbsCurve, rotation, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import { isUnder } from '../../lib/nurbs/layer-tree';
import { closestOnMesh } from '../../lib/nurbs/mesh';
import { facesOf } from '../../lib/nurbs/mesh-parts';
import { CUSTOM, inForce, type Meshing } from '../../lib/nurbs/meshing';
import { boundsOf, DEFAULT_MATERIAL, type Material, type ModelObject, make, newId } from '../../lib/nurbs/model';
import { occt } from '../../lib/nurbs/occt';
import { encodePng } from '../../lib/nurbs/png';
import { previewOf3dm } from '../../lib/nurbs/rhino-preview';
import { trianglesOf } from '../commands/kit';
import { UNIT_MM } from '../files';
import { type Detail, type Layout, newLayout, PAPERS, sheetSize } from '../layout';
import { detailAxes, fitScale, shownObjects } from '../layout-draw';
import { renderSettings } from '../render';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { readRui, type Toolbar, writeRui } from '../toolbars';
import type { CameraState, ViewName } from '../view';
import { type Ctx, group, type Method, NONE } from './rhino';
import { materialNumber, materialsOf, wornBy, wornByLayer } from './rhino-notes';
import { isArr, text } from './values';

const out = (v: readonly number[]): number[] => [v[0] as number, v[1] as number, v[2] as number];
const rad = (d: number): number => (d * Math.PI) / 180;
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const AP = group('Commands and the program');
const TB = group('Toolbars');
const DO = group('The document');
const LA = group('Layers');
const OB = group('Objects');
const UI = group('Asking and telling');
const UT = group('Texts, files and numbers');
const VW = group('Views');
const LY = group('Layouts');
const TR = group('Transformations');

/* ----------------------------------------------------------------- the program -- */

const settingsOf = (c: Ctx): Settings => {
  const kept = c.ui.settings();
  if (!kept) throw NONE;
  return { ...DEFAULT_SETTINGS, ...kept.get() } as Settings;
};
const keep = (c: Ctx, change: Partial<Settings>): void => {
  const kept = c.ui.settings();
  if (!kept) throw NONE;
  kept.set({ ...kept.get(), ...change });
};
const computer = (c: Ctx) => {
  const it = c.ui.computer();
  if (!it) throw NONE;
  return it;
};
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';
/** The version of what plugins are given to work with (see plugins.ts). */
const PLUGIN_VERSION = 1;
const RENDERERS = ['Cycles', 'Blender', 'Views'] as const;
/** What RhinoScript numbers for the colours of the window stand for here; the rest have no colour of their own. */
const PAINTED: readonly (readonly [keyof Settings['colours'], string])[] = [
  ['background', '#1c2128'],
  ['gridMajor', '#484f58'],
  ['gridMinor', '#30363d'],
  ['xAxis', '#f85149'],
  ['yAxis', '#3fb950'],
  ['selected', '#f2c200'],
  ['locked', '#8b949e'],
  ['newLayer', '#000000'],
];
const SNAP_BITS: readonly (readonly [string, number])[] = [
  ['near', 2],
  ['cen', 32],
  ['vertex', 64],
  ['knot', 128],
  ['quad', 512],
  ['mid', 2048],
  ['int', 8192],
  ['end', 131072],
  ['perp', 524288],
  ['tan', 2097152],
  ['point', 134217728],
];
const aliasOf = (c: Ctx, v: unknown): [string, string] => {
  const name = c.str(v, 'The alias').trim().toLowerCase();
  const line = settingsOf(c).aliases[name];
  if (line === undefined) throw NONE;
  return [name, line];
};
/** A plugin by its id or its name. */
const pluginOf = (c: Ctx, v: unknown) => {
  const name = c.str(v, 'The plugin');
  const p = computer(c)
    .plugins()
    .find((x) => same(x.id, name) || same(x.name, name));
  if (!p) throw NONE;
  return p;
};
/** A folder and a file in it, from a path; the folder must be one that was chosen. */
const parted = (path: string): [string, string] => {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return at < 0 ? ['', path] : [path.slice(0, at), path.slice(at + 1)];
};
/** The text of a file the script was given, or of one in a folder the person chose. */
export async function textOfFile(c: Ctx, name: string): Promise<string> {
  const held = c.notes.get(`file:${name}`);
  if (held !== undefined) return held;
  const [folder, file] = parted(name);
  const it = c.ui.computer();
  if (!folder || !it) throw NONE;
  try {
    return await (await it.file(folder, file)).text();
  } catch {
    throw NONE;
  }
}

const programMethods: readonly Method[] = [
  AP.m('AliasCount', '', 'How many aliases there are: words typed in place of command lines.', (c) => Object.keys(settingsOf(c).aliases).length),
  AP.m('AliasNames', '', 'The aliases there are.', (c) => Object.keys(settingsOf(c).aliases).sort()),
  AP.m('IsAlias', 'alias', 'True when there is an alias of that name.', (c, a) => c.str(a[0], 'The alias').trim().toLowerCase() in settingsOf(c).aliases),
  AP.m('AliasMacro', 'alias [, macro]', 'The command line an alias stands for; given another, changes it.', (c, a) => {
    const [name, line] = aliasOf(c, a[0]);
    if (c.given(a[1])) keep(c, { aliases: { ...settingsOf(c).aliases, [name]: c.str(a[1], 'The command line') } });
    return line;
  }),
  AP.m('AddAlias', 'alias, macro', 'Makes an alias: a word typed in place of a command line. False when there is one of that name.', (c, a) => {
    const name = c.str(a[0], 'The alias').trim().toLowerCase();
    if (!name || /\s/.test(name) || name in settingsOf(c).aliases) return false;
    keep(c, { aliases: { ...settingsOf(c).aliases, [name]: c.str(a[1], 'The command line') } });
    return true;
  }),
  AP.m('DeleteAlias', 'alias', 'Forgets an alias.', (c, a) => {
    const name = c.str(a[0], 'The alias').trim().toLowerCase();
    const { [name]: gone, ...rest } = settingsOf(c).aliases;
    if (gone === undefined) return false;
    keep(c, { aliases: rest });
    return true;
  }),
  AP.m(
    'AppearanceColor',
    'item [, color]',
    'The colour of a part of the window: 0 the views, 1 and 2 every tenth and the other grid lines, 3 and 4 the x and y axis, 5 selected objects, 6 locked objects, 7 new layers; given a colour, changes it.',
    (c, a) => {
      const at = PAINTED[c.int(a[0], 'The item')];
      if (!at) throw NONE;
      const s = settingsOf(c);
      const now = s.colours[at[0]] ?? at[1];
      if (c.given(a[1])) keep(c, { colours: { ...s.colours, [at[0]]: c.colour(a[1]) } });
      return c.colourOut(now);
    },
  ),
  AP.m('EdgeAnalysisColor', '[color]', 'The colour ShowEdges draws open edges in; given one, changes it.', (c, a) => {
    const s = settingsOf(c);
    if (c.given(a[0])) keep(c, { colours: { ...s.colours, edges: c.colour(a[0]) } });
    return c.colourOut(s.colours.edges ?? '#d6249f');
  }),
  AP.m('EdgeAnalysisMode', '[mode]', 'Whether ShowEdges shows every edge (0) or the open ones (1); given a number, changes it.', (c, a) => {
    const s = settingsOf(c);
    if (c.given(a[0])) {
      const n = c.int(a[0], 'The mode');
      if (n !== 0 && n !== 1) throw NONE;
      keep(c, { allEdges: n === 0 });
    }
    return s.allEdges ? 0 : 1;
  }),
  AP.m('EnableAutosave', '[enable]', 'Whether the model is kept in this computer’s own storage by itself; given True or False, changes it. Without a value it is turned on.', (c, a) => {
    const { autosave } = settingsOf(c);
    keep(c, { autosave: { ...autosave, on: c.bool(a[0], true) } });
    return autosave.on;
  }),
  AP.m('AutosaveInterval', '[minutes]', 'How many minutes go by between one keeping of the model and the next (0 after every change); given a number, changes it.', (c, a) => {
    const { autosave } = settingsOf(c);
    if (c.given(a[0])) keep(c, { autosave: { ...autosave, minutes: Math.max(0, c.num(a[0], 'The minutes')) } });
    return autosave.minutes;
  }),
  AP.m('AutosaveFile', '[filename]', 'The name the model is kept under in this computer’s own storage; given one, changes it: from then on that is the model a new window opens with.', (c, a) => {
    const { autosave } = settingsOf(c);
    if (c.given(a[0])) {
      const name = c.str(a[0], 'The name').trim();
      if (!name) throw NONE;
      keep(c, { autosave: { ...autosave, name } });
    }
    return autosave.name;
  }),
  AP.m(
    'AddSearchPath',
    'folder [, index]',
    'Adds a folder to those that files are looked for in (FindFile), and answers with its place in the list. Only folders the person has chosen can be looked into: Rhino.BrowseForFolder asks for one.',
    (c, a) => {
      const folder = c.str(a[0], 'The folder').trim();
      const list = [...settingsOf(c).searchPaths];
      if (!folder) return -1;
      if (list.includes(folder)) return list.indexOf(folder);
      const at = c.given(a[1]) ? Math.max(0, Math.min(list.length, c.int(a[1], 'The place'))) : list.length;
      list.splice(at, 0, folder);
      keep(c, { searchPaths: list });
      return at;
    },
  ),
  AP.m('DeleteSearchPath', 'folder', 'Takes a folder off the list of those files are looked for in.', (c, a) => {
    const folder = c.str(a[0], 'The folder').trim();
    const list = settingsOf(c).searchPaths;
    if (!list.includes(folder)) return false;
    keep(c, { searchPaths: list.filter((f) => f !== folder) });
    return true;
  }),
  AP.m('SearchPathCount', '', 'How many folders files are looked for in.', (c) => settingsOf(c).searchPaths.length),
  AP.m('SearchPathList', '', 'The folders files are looked for in.', (c) => [...settingsOf(c).searchPaths]),
  AP.w(
    'FindFile',
    'filename',
    'Looks for a file by name in the working folder, the search folders and the libraries, and answers with where it is. Rhino.ReadTextFile reads one found so.',
    async (c, a) => {
      const [, name] = parted(c.str(a[0], 'The file name'));
      const it = computer(c);
      const s = settingsOf(c);
      for (const folder of new Set([it.workingFolder(), ...s.searchPaths, ...s.libraries.map((l) => l.path)])) {
        if (!folder) continue;
        const files = await it.files(folder).catch(() => [] as readonly string[]);
        const found = files.find((f) => f === name) ?? files.find((f) => same(f, name));
        if (found) return `${folder}/${found}`;
      }
      throw NONE;
    },
  ),
  AP.m('WorkingFolder', '[folder]', 'The folder saving windows open in (in the desktop app); given one, changes it.', (c, a) => {
    const it = computer(c);
    return c.given(a[0]) ? it.workingFolder(c.str(a[0], 'The folder')) : it.workingFolder();
  }),
  AP.m('TemplateFile', '[filename]', 'The template New offers first ("" for an empty model); given the name of one kept with Templates, makes it that one.', (c, a) => {
    const s = settingsOf(c);
    if (c.given(a[0])) {
      const name = c.str(a[0], 'The template').trim();
      const found = s.templates.find((t) => same(t.name, name));
      if (name && !found) throw NONE;
      keep(c, { template: found?.name ?? '' });
    }
    return s.template;
  }),
  AP.m('TemplateFolder', '[folder]', 'A folder whose models New offers as templates beside those kept here; given one (that the person has chosen), changes it.', (c, a) => {
    const s = settingsOf(c);
    if (c.given(a[0])) keep(c, { templateFolder: c.str(a[0], 'The folder').trim() });
    return s.templateFolder;
  }),
  AP.m('DefaultRenderer', '[renderer]', 'What Render makes pictures with: Cycles, Blender or Views; given one, changes it.', (c, a) => {
    const { renderer } = settingsOf(c);
    if (c.given(a[0])) {
      const next = RENDERERS.find((r) => same(r, c.str(a[0], 'The renderer')));
      if (!next) throw NONE;
      keep(c, { renderer: next });
    }
    return renderer;
  }),
  AP.m(
    'PlugIns',
    '[types [, status]]',
    'The names of the plugins: all, those running (1) or those switched off (2). A plugin here is a JavaScript file; all of them count as utilities (16).',
    (c, a) => {
      const [types, status] = [c.int(a[0], 'The kinds', 0), c.int(a[1], 'The state', 0)];
      if (types && !(types & 16)) return [];
      return computer(c)
        .plugins()
        .filter((p) => !status || p.on === (status === 1))
        .map((p) => p.name);
    },
  ),
  AP.m('IsPlugIn', 'plugin', 'True when there is a plugin of that name.', (c, a) =>
    computer(c)
      .plugins()
      .some((p) => same(p.name, c.str(a[0], 'The plugin')) || same(p.id, c.str(a[0], 'The plugin'))),
  ),
  AP.m('PlugInId', 'plugin', 'The id of a plugin, from its name.', (c, a) => pluginOf(c, a[0]).id),
  AP.w('EnablePlugIn', 'plugin [, enable]', 'Whether a plugin runs; given True or False, starts it or switches it off.', async (c, a) => {
    const p = pluginOf(c, a[0]);
    const before = p.on;
    if (c.given(a[1])) await computer(c).usePlugin(p.id, c.bool(a[1], before));
    return before;
  }),
  AP.m('BuildDate', '', 'The day this NURBS Studio was built, as year-month-day; Null when it is not known.', () => {
    if (typeof __BUILD_DATE__ !== 'string') throw NONE;
    return __BUILD_DATE__;
  }),
  AP.m('ExeVersion', '', 'The main number of NURBS Studio’s version.', () => Number(VERSION.split('.')[0])),
  AP.m('ExeServiceRelease', '', 'The second number of NURBS Studio’s version.', () => Number(VERSION.split('.')[1] ?? 0)),
  AP.m('SdkVersion', '', 'The version of what plugins are given to work with.', () => PLUGIN_VERSION),
  AP.m('ExePlatform', '', 'The processor the program runs on: x64 or arm64.', (c) => computer(c).system.processor),
  AP.w('ExeFolder', '', 'The folder the program is in; Null in a browser.', async (c) => (await computer(c).programFolder()) ?? fail()),
  AP.w('InstallFolder', '', 'The folder the program is in; Null in a browser.', async (c) => (await computer(c).programFolder()) ?? fail()),
  AP.m('IsRunningOnWindows', '', 'True on Windows.', (c) => computer(c).system.name === 'Windows'),
  AP.m('LocaleID', '', 'The language of the program, as Windows numbers them: 1033, English.', () => 1033),
  AP.m('ScreenSize', '', 'The width and height of the screen, in pixels.', (c) => [...computer(c).screen()]),
  AP.m('InCommand', '[ignore_runners]', 'How many commands are running, one inside another: those that run scripts are not counted, unless told to be.', (c, a) =>
    Math.max(0, c.ui.running() - (c.bool(a[0], true) ? 1 : 0)),
  ),
  AP.m('CommandHistory', '', 'What the command history holds, as one text.', (c) => c.ui.history().join('\n')),
  AP.m('ClearCommandHistory', '', 'Empties the command history.', (c) => void c.ui.history(true)),
  AP.m(
    'SendKeystrokes',
    '[keys [, add_return]]',
    'Types words on the command line: they answer the next questions asked, as if typed. With False they are only written there, for the person to go on with.',
    (c, a) => {
      const keys = c.str(a[0], 'The keys', '');
      if (!c.bool(a[1], true)) return void c.ui.open('type', keys);
      c.ui.typed([...keys.split(/\s+/).filter(Boolean), ...c.ui.typed()]);
    },
  ),
  AP.m('OsnapDialog', '[visible]', 'Whether the row of object snaps shows; given True or False, shows or hides it.', (c, a) => flagOf(c, 'osnapbar', a[0])),
  AP.m('ProjectOsnaps', '[enable]', 'Whether snapped points are dropped on the construction plane; given True or False, changes it.', (c, a) => flagOf(c, 'projectosnap', a[0])),
  AP.m(
    'OsnapMode',
    '[mode]',
    'The object snaps that are on, as numbers added together: 2 Near, 32 Cen, 64 Vertex, 128 Knot, 512 Quad, 2048 Mid, 8192 Int, 131072 End, 524288 Perp, 2097152 Tan, 134217728 Point; given such a number, sets them.',
    (c, a) => {
      const { snaps } = settingsOf(c);
      if (c.given(a[0])) {
        const n = c.int(a[0], 'The snaps');
        keep(c, { snaps: [...SNAP_BITS.filter(([, bit]) => (n & bit) !== 0).map(([k]) => k), ...snaps.filter((k) => !SNAP_BITS.some(([s]) => s === k))] });
      }
      return SNAP_BITS.filter(([k]) => snaps.includes(k)).reduce((s, [, bit]) => s + bit, 0);
    },
  ),
  AP.m('StatusBarPoint', '[point]', 'Writes a point in the status bar; without one, takes it away.', (c, a) => {
    c.ui.memo('status-told', { ...(c.ui.memo<object>('status-told') ?? {}), point: c.given(a[0]) ? c.pt(a[0]) : null });
  }),
  AP.m('StatusBarDistance', '[distance]', 'Writes a distance in the status bar; without one, takes it away.', (c, a) => {
    c.ui.memo('status-told', { ...(c.ui.memo<object>('status-told') ?? {}), distance: c.given(a[0]) ? c.num(a[0], 'The distance') : null });
  }),
  AP.m('Exit', '', 'Closes NURBS Studio (a browser tab is left for the person to close).', (c) => c.ui.open('exit')),
];
function fail(): never {
  throw NONE;
}
function flagOf(c: Ctx, name: string, v: unknown): boolean {
  const before = c.ui.flag(name);
  if (c.given(v)) c.ui.setFlag(name, c.bool(v, before));
  return before;
}

/* -------------------------------------------------------------------- toolbars -- */

const OWN = 'NURBS Studio';
const barsOf = (c: Ctx): readonly Toolbar[] => settingsOf(c).toolbars;
const homeOf = (t: Toolbar): string => t.from ?? OWN;
const collections = (c: Ctx): string[] => [...new Set([OWN, ...barsOf(c).map(homeOf)])];
const collectionOf = (c: Ctx, v: unknown): string => {
  const name = c.str(v, 'The collection');
  const found = collections(c).find((n) => same(n, name));
  if (!found) throw NONE;
  return found;
};
const barOf = (c: Ctx, collection: unknown, name: unknown): Toolbar => {
  const home = collectionOf(c, collection);
  const bar = barsOf(c).find((t) => homeOf(t) === home && same(t.name, c.str(name, 'The toolbar')));
  if (!bar) throw NONE;
  return bar;
};
const setBar = (c: Ctx, bar: Toolbar, change: Partial<Toolbar>): void => keep(c, { toolbars: barsOf(c).map((t) => (t === bar ? { ...t, ...change } : t)) });

const toolbarMethods: readonly Method[] = [
  TB.m('ToolbarCollectionCount', '', 'How many collections of toolbars are open: the window’s own, and one for each toolbar file read.', (c) => collections(c).length),
  TB.m('ToolbarCollectionNames', '', 'The names of the collections of toolbars.', (c) => collections(c)),
  TB.m('ToolbarCollectionPath', 'name', 'The name of the file a collection was read from; Null for the window’s own.', (c, a) => {
    const name = collectionOf(c, a[0]);
    if (name === OWN) throw NONE;
    return `${name}.rui`;
  }),
  TB.m('IsToolbarCollection', 'file', 'The name of the collection a toolbar file was read as; Null when it is not open.', (c, a) => {
    const [, file] = parted(c.str(a[0], 'The file'));
    return collectionOf(c, file.replace(/\.rui$/i, ''));
  }),
  TB.w(
    'OpenToolbarCollection',
    'file',
    'Reads a toolbar file of Rhino’s (.rui) as a collection, and answers with its name. The file is asked for, unless it is in a folder the person has chosen.',
    async (c, a) => {
      const wanted = c.str(a[0], 'The file', '');
      const [folder, name] = parted(wanted);
      const it = c.ui.computer();
      const file = folder && it ? await it.file(folder, name).catch(() => null) : await c.ui.pickFile('.rui');
      if (!file) throw NONE;
      const from = file.name.replace(/\.rui$/i, '') || 'Toolbars';
      if (collections(c).some((n) => same(n, from))) return from;
      const taken = new Set(barsOf(c).map((t) => t.name.toLowerCase()));
      const read = readRui(await file.text()).map((t): Toolbar => {
        let label = t.name;
        for (let n = 2; taken.has(label.toLowerCase()); n++) label = `${t.name} ${n}`;
        taken.add(label.toLowerCase());
        return { ...t, name: label, from };
      });
      if (!read.length) throw NONE;
      keep(c, { toolbars: [...barsOf(c), ...read] });
      return from;
    },
  ),
  TB.m('CloseToolbarCollection', 'name [, prompt]', 'Takes the toolbars of a file away again. The window’s own stay.', (c, a) => {
    const name = collectionOf(c, a[0]);
    if (name === OWN) return false;
    keep(c, { toolbars: barsOf(c).filter((t) => homeOf(t) !== name) });
    return true;
  }),
  TB.w('SaveToolbarCollection', 'name', 'Writes a collection as a toolbar file (.rui).', async (c, a) => saveBars(c, a[0], undefined)),
  TB.w('SaveToolbarCollectionAs', 'name, file', 'Writes a collection as a toolbar file (.rui) of another name.', async (c, a) => saveBars(c, a[0], a[1])),
  TB.m('ToolbarCount', 'name [, groups]', 'How many toolbars a collection has. Toolbars stand by themselves here, so its groups are the same.', (c, a) => {
    const name = collectionOf(c, a[0]);
    return barsOf(c).filter((t) => homeOf(t) === name).length;
  }),
  TB.m('ToolbarNames', 'name [, groups]', 'The names of the toolbars of a collection.', (c, a) => {
    const name = collectionOf(c, a[0]);
    return barsOf(c)
      .filter((t) => homeOf(t) === name)
      .map((t) => t.name);
  }),
  TB.m('IsToolbar', 'name, toolbar [, group]', 'True when a collection has a toolbar of that name.', (c, a) => {
    const name = collectionOf(c, a[0]);
    return barsOf(c).some((t) => homeOf(t) === name && same(t.name, c.str(a[1], 'The toolbar')));
  }),
  TB.m('IsToolbarVisible', 'name, toolbar_group', 'True for a toolbar that shows.', (c, a) => barOf(c, a[0], a[1]).place !== 'Hidden'),
  TB.m('IsToolbarDocked', 'name, toolbar_group', 'True for a toolbar that stands at the top or left of the window, or in its menus.', (c, a) =>
    ['Top', 'Left', 'Menu'].includes(barOf(c, a[0], a[1]).place),
  ),
  TB.m('ShowToolbar', 'name, toolbar_group', 'Shows a toolbar that is hidden, at the top of the window.', (c, a) => {
    const bar = barOf(c, a[0], a[1]);
    if (bar.place === 'Hidden') setBar(c, bar, { place: 'Top' });
    return true;
  }),
  TB.m('HideToolbar', 'name, toolbar_group', 'Hides a toolbar.', (c, a) => {
    setBar(c, barOf(c, a[0], a[1]), { place: 'Hidden' });
    return true;
  }),
];
async function saveBars(c: Ctx, collection: unknown, as: unknown): Promise<boolean> {
  const name = collectionOf(c, collection);
  const list = barsOf(c).filter((t) => homeOf(t) === name);
  if (!list.length) return false;
  const file = (c.given(as) ? parted(c.str(as, 'The file'))[1] : name).replace(/\.rui$/i, '');
  await c.ui.save(`${file}.rui`, writeRui(list, newId), 'application/xml');
  return true;
}

/* ---------------------------------------------------------------- the document -- */

/** A number of the model's mesh settings: read, or changed (which makes them one's own). */
const meshNumber = (name: string, key: 'density' | 'angle' | 'aspect' | 'minEdge' | 'maxEdge' | 'distance' | 'quads', what: string, most = Number.POSITIVE_INFINITY): Method =>
  DO.m(name, '[value]', `${what} given a number, changes it: the model’s mesh settings are then its own (custom).`, (c, a) => {
    const now = meshingOf(c);
    if (c.given(a[0])) {
      const v = c.num(a[0], 'The value');
      if (v < 0 || v > most) throw NONE;
      setMeshing(c, { ...now, quality: 'custom', [key]: key === 'quads' ? Math.round(v) : v });
    }
    return now[key];
  });
/** The settings in force; the quick way counts as the numbers it comes nearest to. */
const meshingOf = (c: Ctx): Meshing => {
  const m = c.ui.doc().meshing;
  return m ? inForce(m) : { ...CUSTOM, quality: 'fast', density: 0, angle: 17, aspect: 0, refine: false, simplePlanes: true };
};
const setMeshing = (c: Ctx, meshing: Meshing | undefined): void =>
  c.ui.change((d) => {
    const { meshing: _, ...rest } = d;
    return meshing ? { ...rest, meshing } : rest;
  });
const renderOf = (c: Ctx) => renderSettings(c.ui.doc().render);
const setRender = (c: Ctx, change: object): void => c.ui.change((d) => ({ ...d, render: { ...renderSettings(d.render), ...change } }));

const documentMethods: readonly Method[] = [
  DO.m('ReadFileVersion', '', 'The program and version of the file the model was opened from; Null for a model that is in none.', (c) => {
    const { origin } = c.ui.doc();
    if (!origin) throw NONE;
    return origin.version;
  }),
  DO.w('CreatePreviewImage', 'filename [, view [, size [, flags [, wireframe]]]]', 'Saves a picture of a view (PNG), of a width and height in pixels.', async (c, a) => {
    const v = c.given(a[1]) ? viewOf(c, a[1]) : c.ui.view.active();
    const [w, h] = isArr(a[2]) ? [c.int((a[2] as unknown[])[0], 'The width'), c.int((a[2] as unknown[])[1], 'The height')] : c.ui.view.size(v);
    const mode = c.ui.view.display(v);
    if (c.bool(a[4], false)) c.ui.view.setDisplay('wireframe', v);
    try {
      const blob = await c.ui.view.picture(v, Math.max(16, Math.round(w as number)), Math.max(16, Math.round(h as number)));
      if (!blob) return false;
      await c.ui.save(`${parted(c.str(a[0], 'The file name'))[1].replace(/\.[^.]+$/, '') || 'preview'}.png`, new Uint8Array(await blob.arrayBuffer()), 'image/png');
      return true;
    } finally {
      if (c.bool(a[4], false)) c.ui.view.setDisplay(mode, v);
    }
  }),
  DO.w(
    'ExtractPreviewImage',
    'filename [, modelname]',
    'Saves the small picture a Rhino file (.3dm) carries of its model, as PNG. The file is asked for, unless it is in a folder the person has chosen. False when it has none.',
    async (c, a) => {
      const [folder, name] = parted(c.str(a[1], 'The model', ''));
      const it = c.ui.computer();
      const file = folder && it ? await it.file(folder, name).catch(() => null) : await c.ui.pickFile('.3dm');
      if (!file) throw NONE;
      const p = previewOf3dm(new Uint8Array(await file.arrayBuffer()));
      if (!p) return false;
      await c.ui.save(`${parted(c.str(a[0], 'The file name'))[1].replace(/\.[^.]+$/, '') || 'preview'}.png`, encodePng(p.width, p.height, p.rgba), 'image/png');
      return true;
    },
  ),
  DO.m('RenderAntialias', '[style]', 'How smooth the edges in rendered pictures are: 0 rough, 1 good, 2 best (24, 96 and 384 samples to a dot); given a number, changes it.', (c, a) => {
    const { samples } = renderOf(c);
    if (c.given(a[0])) {
      const n = [24, 96, 384][c.int(a[0], 'The style')];
      if (!n) throw NONE;
      setRender(c, { samples: n });
    }
    return samples < 60 ? 0 : samples < 240 ? 1 : 2;
  }),
  DO.m('RenderColor', 'item [, color]', 'The colour of the light from all round (0) or of the background (1) in rendered pictures; given a colour, changes it.', (c, a) => {
    const s = renderOf(c);
    const item = c.int(a[0], 'The item');
    if (item !== 0 && item !== 1) throw NONE;
    if (c.given(a[1])) setRender(c, item === 0 ? { ambient: c.colour(a[1]) } : { ...(s.ambient ? {} : { ambient: s.background }), background: c.colour(a[1]) });
    return c.colourOut(item === 0 ? (s.ambient ?? s.background) : s.background);
  }),
  DO.m('RenderResolution', '[resolution]', 'The width and height of rendered pictures, in pixels; given two numbers, changes them.', (c, a) => {
    const s = renderOf(c);
    if (c.given(a[0])) {
      const r = a[0];
      if (!isArr(r) || r.length < 2) throw NONE;
      const [width, height] = [c.int(r[0], 'The width'), c.int(r[1], 'The height')];
      if (width < 16 || height < 16) throw NONE;
      setRender(c, { width, height });
    }
    return [s.width, s.height];
  }),
  DO.m(
    'RenderSettings',
    '[settings]',
    'What rendered pictures have in them, as numbers added together: 1 shadows, 2 light of lamps on layers that are off, 4 curves and isocurves, 8 dimensions and text; given such a number, sets it.',
    (c, a) => {
      const s = renderOf(c);
      if (c.given(a[0])) {
        const n = c.int(a[0], 'The settings');
        setRender(c, { shadows: (n & 1) !== 0, offLights: (n & 2) !== 0, curves: (n & 4) !== 0, notes: (n & 8) !== 0 });
      }
      return (s.shadows ? 1 : 0) + (s.offLights ? 2 : 0) + (s.curves ? 4 : 0) + (s.notes ? 8 : 0);
    },
  ),
  DO.m(
    'RenderMeshQuality',
    '[quality]',
    'How shapes are made into the triangles they are drawn, rendered and exported with: 0 quickly, 1 smoothly, 2 by the model’s own numbers; given one, changes it.',
    (c, a) => {
      const now = c.ui.doc().meshing;
      if (c.given(a[0])) {
        const n = c.int(a[0], 'The quality');
        if (n < 0 || n > 2) throw NONE;
        setMeshing(c, n === 0 ? undefined : n === 1 ? { ...CUSTOM, quality: 'smooth' } : { ...meshingOf(c), quality: 'custom', refine: true });
      }
      return !now || now.quality === 'fast' ? 0 : now.quality === 'smooth' ? 1 : 2;
    },
  ),
  DO.m(
    'RenderMeshSettings',
    '[settings]',
    'What else is asked of those triangles, as numbers added together: 1 cut further until every number holds, 2 each face by itself (jagged seams), 4 flat faces with as few as they can be; given such a number, sets it.',
    (c, a) => {
      const now = meshingOf(c);
      if (c.given(a[0])) {
        const n = c.int(a[0], 'The settings');
        setMeshing(c, { ...now, quality: 'custom', refine: (n & 1) !== 0, jagged: (n & 2) !== 0, simplePlanes: (n & 4) !== 0 });
      }
      return (now.refine ? 1 : 0) + (now.jagged ? 2 : 0) + (now.simplePlanes ? 4 : 0);
    },
  ),
  meshNumber('RenderMeshDensity', 'density', 'How closely those triangles follow a shape, from 0 to 1;', 1),
  meshNumber('RenderMeshMaxAngle', 'angle', 'The greatest angle between two neighbours of them on round faces, in degrees (0 for any);', 90),
  meshNumber('RenderMeshMaxAspectRatio', 'aspect', 'How many times longer than wide they may be (0 for any);'),
  meshNumber('RenderMeshMaxDistEdgeToSrf', 'distance', 'How far they may stray from the shape (0 leaves it to the density);'),
  meshNumber('RenderMeshMaxEdgeLength', 'maxEdge', 'Their longest edge (0 for any);'),
  meshNumber('RenderMeshMinEdgeLength', 'minEdge', 'The length edges are not cut shorter than;'),
  meshNumber('RenderMeshMinInitialGridQuads', 'quads', 'The least number of four-sided pieces to a face that is not flat;', 10000),
];

/* ------------------------------------------- layers, and what objects print and render with -- */

const layerOf = (c: Ctx, v: unknown) => {
  const name = c.str(v, 'The layer');
  const l = c.ui.doc().layers.find((x) => same(x.name, name));
  if (!l) throw NONE;
  return l;
};
const setLayer = (c: Ctx, name: string, change: (l: ReturnType<typeof layerOf>) => ReturnType<typeof layerOf>): void =>
  c.ui.change((d) => ({ ...d, layers: d.layers.map((l) => (l.name === name ? change(l) : l)) }));
/** Reads something of one object; or, given a value, changes it for one or several, answering with how it was or how many there were. */
const ofObjects = (name: string, params: string, help: string, read: (c: Ctx, o: ModelObject) => unknown, change: (c: Ctx, v: unknown) => (o: ModelObject) => ModelObject): Method =>
  OB.m(name, `object_ids [, ${params}]`, help, (c, a) => {
    const several = isArr(a[0]);
    const objs = several ? c.objs(a[0]) : [c.obj(a[0])];
    const before = several ? null : read(c, objs[0] as ModelObject);
    if (!c.given(a[1])) {
      if (several) throw NONE;
      return before;
    }
    c.edit(new Set(objs.map((o) => o.id)), change(c, a[1]));
    return several ? objs.length : before;
  });
const without = <T extends object, K extends keyof T>(o: T, key: K): Omit<T, K> => {
  const { [key]: _, ...rest } = o;
  return rest;
};
const inkOf = (c: Ctx, o: ModelObject): string => o.printColour ?? c.ui.doc().layers.find((l) => l.name === o.layer)?.printColour ?? '#000000';
const widthOf = (c: Ctx, o: ModelObject): number => o.printWidth ?? c.ui.doc().layers.find((l) => l.name === o.layer)?.printWidth ?? 0;
const ownMaterial = (o: ModelObject): Material | undefined =>
  o.material && (o.material.name || JSON.stringify({ ...o.material, name: undefined }) !== JSON.stringify({ ...DEFAULT_MATERIAL, name: undefined })) ? o.material : undefined;

const dressMethods: readonly Method[] = [
  LA.m(
    'ExpandLayer',
    'layer, expand',
    'Unfolds a layer in the layers panel so that the layers in it show, or with False folds them away. False when there are none in it, or it is so already.',
    (c, a) => {
      const l = layerOf(c, a[0]);
      const folded = !c.bool(a[1], true);
      if (Boolean(l.folded) === folded || !c.ui.doc().layers.some((x) => isUnder(x.name, l.name))) return false;
      setLayer(c, l.name, (x) => ({ ...x, folded }));
      return true;
    },
  ),
  LA.m('LayerMaterialIndex', 'layer [, index]', 'The number of a layer’s material among those of the model (−1 for none); given a number, gives it that one (−1 takes it off).', (c, a) => {
    const l = layerOf(c, a[0]);
    const before = l.material ? materialNumber(c, l.material, wornByLayer(c, l.name)) : -1;
    if (c.given(a[1])) {
      const n = c.int(a[1], 'The number');
      const m = materialsOf(c)[n];
      if (n >= 0 && !m) throw NONE;
      setLayer(c, l.name, (x) => (m ? { ...x, material: m } : without(x, 'material')));
    }
    return before;
  }),
  LA.m('LayerPrintColor', 'layer [, color]', 'The ink what is on a layer is printed with; given a colour, changes it.', (c, a) => {
    const l = layerOf(c, a[0]);
    if (c.given(a[1])) {
      const printColour = c.colour(a[1]);
      setLayer(c, l.name, (x) => ({ ...x, printColour }));
    }
    return c.colourOut(l.printColour ?? '#000000');
  }),
  LA.m('LayerPrintWidth', 'layer [, width]', 'How thick the lines on a layer are printed, in millimetres (0 as usual, −1 not at all); given a number, changes it.', (c, a) => {
    const l = layerOf(c, a[0]);
    if (c.given(a[1])) {
      const printWidth = Math.max(-1, c.num(a[1], 'The width'));
      setLayer(c, l.name, (x) => ({ ...x, printWidth }));
    }
    return l.printWidth ?? 0;
  }),
  ofObjects(
    'ObjectPrintColor',
    'color',
    'The ink an object is printed with; given a colour, gives it (or several objects) that one.',
    (c, o) => c.colourOut(inkOf(c, o)),
    (c, v) => {
      const printColour = c.colour(v);
      return (o) => ({ ...o, printColour });
    },
  ),
  ofObjects(
    'ObjectPrintColorSource',
    'source',
    'Where an object’s ink comes from: 0 its layer, 1 itself; given a number, changes it.',
    (_c, o) => (o.printColour ? 1 : 0),
    (c, v) => {
      const own = sourceOf(c, v);
      return (o) => (own ? { ...o, printColour: inkOf(c, o) } : without(o, 'printColour'));
    },
  ),
  ofObjects(
    'ObjectPrintWidth',
    'width',
    'How thick an object’s lines are printed, in millimetres (0 as usual, −1 not at all); given a number, changes it.',
    (c, o) => widthOf(c, o),
    (c, v) => {
      const printWidth = Math.max(-1, c.num(v, 'The width'));
      return (o) => ({ ...o, printWidth });
    },
  ),
  ofObjects(
    'ObjectPrintWidthSource',
    'source',
    'Where the thickness of an object’s lines on paper comes from: 0 its layer, 1 itself; given a number, changes it.',
    (_c, o) => (o.printWidth === undefined ? 0 : 1),
    (c, v) => {
      const own = sourceOf(c, v);
      return (o) => (own ? { ...o, printWidth: widthOf(c, o) } : without(o, 'printWidth'));
    },
  ),
  OB.m(
    'ObjectMaterialIndex',
    'object_id [, index]',
    'The number of an object’s own material among those of the model (−1 for none of its own); given a number, gives it that one (−1 takes it off).',
    (c, a) => {
      const o = c.obj(a[0]);
      const own = ownMaterial(o);
      const before = own ? materialNumber(c, own, wornBy(c, o.id)) : -1;
      if (c.given(a[1])) {
        const n = c.int(a[1], 'The number');
        const m = materialsOf(c)[n];
        if (n >= 0 && !m) throw NONE;
        c.edit(new Set([o.id]), (x) => (m ? { ...x, material: m } : without(x, 'material')));
      }
      return before;
    },
  ),
  ofObjects(
    'ObjectMaterialSource',
    'source',
    'Where an object’s material comes from: 0 its layer, 1 itself; given a number, changes it.',
    (_c, o) => (ownMaterial(o) ? 1 : 0),
    (c, v) => {
      const own = sourceOf(c, v);
      return (o) => {
        if (!own) return without(o, 'material');
        const worn = ownMaterial(o) ?? c.ui.doc().layers.find((l) => l.name === o.layer)?.material ?? { ...DEFAULT_MATERIAL, name: 'Plain' };
        return { ...o, material: worn };
      };
    },
  ),
  OB.m(
    'ObjectLayout',
    'object_id [, layout [, return_name]]',
    'The sheet an object is drawn on, by name (or by id, with False for the last); Null for one in the model. Given a layout, puts it on that sheet as it stands, in millimetres from its lower left corner; given Null, puts it back in the model.',
    (c, a) => {
      const id = c.str(a[0], 'The object');
      const { layouts, objects } = c.ui.doc();
      const home = layouts.find((l) => l.objects?.some((o) => o.id === id));
      const o = home?.objects?.find((x) => x.id === id) ?? objects.find((x) => x.id === id);
      if (!o) throw NONE;
      if (a.length > 1 && a[1] !== undefined) {
        const to = a[1] === null ? null : layoutOf(c, a[1]);
        c.ui.change((d) => ({
          ...d,
          objects: [...d.objects.filter((x) => x.id !== id), ...(to ? [] : [o])],
          layouts: d.layouts.map((l) => {
            const left = l.objects?.filter((x) => x.id !== id);
            const next = l.id === to?.id ? [...(left ?? []), o] : left;
            return l.objects || next ? { ...l, objects: next ?? [] } : l;
          }),
        }));
      }
      if (!home) return null;
      return c.bool(a[2], true) ? home.name : home.id;
    },
  ),
];
const sourceOf = (c: Ctx, v: unknown): boolean => {
  const n = c.int(v, 'The source');
  if (n !== 0 && n !== 1) throw NONE;
  return n === 1;
};

/* ----------------------------------------------------------- asking, and small things -- */

const picked = async (c: Ctx, message: unknown, fallback: string, o: ModelObject, least: number, most: number, number: (p: Vec3) => number): Promise<number[]> => {
  const found: number[] = [];
  const said = c.str(message, 'The message', fallback);
  while (!(most > 0 && found.length >= most)) {
    const hit = await c.ui.pickOn(found.length ? `${said} (${found.length} so far; Enter to finish)` : said, [o.kind], { optional: found.length >= least });
    if (!hit) break;
    if (hit.object.id !== o.id) continue;
    const n = number(hit.point);
    if (!found.includes(n)) found.push(n);
  }
  if (found.length < Math.max(1, least)) throw NONE;
  return found;
};
const meshObject = (c: Ctx, v: unknown): ModelObject & { mesh: NonNullable<ModelObject['mesh']> } => {
  const o = c.obj(v);
  if (!o.mesh) throw NONE;
  return o as ModelObject & { mesh: NonNullable<ModelObject['mesh']> };
};
const askMethods: readonly Method[] = [
  UI.w('GetMeshFaces', 'object_id [, message [, min_count [, max_count]]]', 'Asks for faces of a mesh by clicks on them, until Enter: their numbers.', async (c, a) => {
    const o = meshObject(c, a[0]);
    const tri = trianglesOf(o);
    // Which face each of the triangles that fill them belongs to.
    const owner = facesOf(o.mesh).flatMap((f, i) => Array.from({ length: f.length - 2 }, () => i));
    return picked(c, a[1], 'Click faces of the mesh', o, c.int(a[2], 'The least', 1), c.int(a[3], 'The most', 0), (p) => owner[closestOnMesh(tri, p).face] as number);
  }),
  UI.w('GetMeshVertices', 'object_id [, message [, min_count [, max_count]]]', 'Asks for corners of a mesh by clicks near them, until Enter: their numbers.', async (c, a) => {
    const o = meshObject(c, a[0]);
    const { positions } = o.mesh;
    return picked(c, a[1], 'Click near corners of the mesh', o, c.int(a[2], 'The least', 1), c.int(a[3], 'The most', 0), (p) => {
      let [best, at] = [Number.POSITIVE_INFINITY, 0];
      for (let i = 0; i + 2 < positions.length; i += 3) {
        const d = Math.hypot((positions[i] as number) - p[0], (positions[i + 1] as number) - p[1], (positions[i + 2] as number) - p[2]);
        if (d < best) [best, at] = [d, i / 3];
      }
      return at;
    });
  }),
  UI.w(
    'GetEdgeCurves',
    '[message [, min_count [, max_count [, select]]]]',
    'Asks for edges of a surface or polysurface, and adds them as curves: for each the id of the curve, that of its parent, and its middle.',
    async (c, a) => {
      const hit = await c.ui.edges(c.str(a[0], 'The message', 'Select edges'));
      const { brep } = hit.object;
      if (!brep) throw NONE;
      const curves = await occt<NurbsCurve[]>('edgeCurves', { brep: brep.brep, edges: hit.edges });
      const [least, most] = [c.int(a[1], 'The least', 1), c.int(a[2], 'The most', 0)];
      if (curves.length < least) throw NONE;
      const taken = most > 0 ? curves.slice(0, most) : curves;
      const ids = c.add(taken.map((k) => make('curve', c.ui.layer(), { curve: k })));
      if (c.bool(a[3], false)) c.ui.select(ids);
      return ids.map((id, i) => {
        const k = taken[i] as NurbsCurve;
        const [t0, t1] = curveDomain(k);
        return [id, hit.object.id, out(curvePoint(k, (t0 + t1) / 2))];
      });
    },
  ),
  UI.w('GetLayers', '[title [, show_new_button]]', 'Asks for layers by name, with commas between them (or All). With True a name that is not there yet makes the layer.', async (c, a) => {
    const names = c.ui.doc().layers.map((l) => l.name);
    const typed = (await c.ui.text(`${c.str(a[0], 'The title', 'Select layers')}: names with commas between them, or All`, c.ui.layer())).trim();
    if (!typed) throw NONE;
    if (/^all$/i.test(typed)) return names;
    const wanted = typed
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
    const found: string[] = [];
    for (const w of wanted) {
      const have = names.find((n) => same(n, w));
      if (have) found.push(have);
      else if (c.bool(a[1], false)) {
        c.ui.change((d) => ({ ...d, layers: [...d.layers, { name: w, colour: '#000000' }] }));
        found.push(w);
      } else throw new Error(`There is no layer called ${w}.`);
    }
    return found;
  }),
  UI.w(
    'PopupMenu',
    'items [, modes [, point [, view]]]',
    'Asks for one of some items, on the command line: the number of the one chosen, or −1. Items can be left out of the choice (1 or 3) or marked (2).',
    async (c, a) => {
      if (!isArr(a[0])) throw new Error('The items are not an array of texts.');
      const modes = isArr(a[1]) ? a[1].map((m) => c.int(m, 'A mode', 0)) : [];
      const shown = a[0].map((x, i) => ({ i, label: text(x ?? '').trim(), mode: modes[i] ?? 0 })).filter((x) => x.label && !(x.mode & 1));
      if (!shown.length) return -1;
      const words = shown.map((x) => `${x.label.replace(/\s+/g, '_')}${x.mode & 2 ? '*' : ''}`);
      const answer = await c.ui.choice('Choose', [...words, 'None'], 'None');
      const at = words.indexOf(answer);
      return at < 0 ? -1 : (shown[at] as { i: number }).i;
    },
  ),
  UI.w(
    'BrowseForFolder',
    '[folder [, message [, title]]]',
    'Asks for a folder, in the system’s own window. Files in it can be found (FindFile) and read (ReadTextFile) from then on.',
    async (c, a) => {
      const chosen = await computer(c).chooseFolder(c.str(a[0], 'The folder', ''));
      if (!chosen) throw NONE;
      return chosen;
    },
  ),
  UI.w(
    'OpenFileNames',
    '[title [, filter [, folder [, filename [, extension]]]]]',
    'Asks for files to open, several at once, and answers with their names; Rhino.ReadTextFile then gives the lines of each.',
    async (c, a) => {
      const ending = c.given(a[4]) ? `.${c.str(a[4], 'The extension').replace(/^\./, '')}` : (/\*(\.[A-Za-z0-9]+)/.exec(c.str(a[1], 'The filter', '')) ?? [])[1];
      const files = await computer(c).pickFiles(ending ?? '');
      if (!files.length) throw NONE;
      for (const f of files) c.notes.set(`file:${f.name}`, await f.text());
      return files.map((f) => f.name);
    },
  ),
  UI.m('GetCursorPos', '', 'Where the pointer is: the point it gives in the model, its place on the screen, the view it is over, and its place in that view; Null while it is over none.', (c) => {
    const p = c.ui.view.pointer();
    if (!p) throw NONE;
    return [out(p.point), [...p.screen], c.ui.view.title(p.view), [p.x, p.y]];
  }),
  UT.w('ClipboardText', '[text]', 'The text on the clipboard; given one, puts it there.', async (c, a) => {
    const it = computer(c);
    const before = await it.readClipboard().catch(() => '');
    if (c.given(a[0])) await it.writeClipboard(c.str(a[0], 'The text'));
    if (!before && !c.given(a[0])) throw NONE;
    return before;
  }),
  UT.w(
    'GetSettings',
    'filename [, section [, entry]]',
    'Reads a file of settings (.ini): the names of its sections, those of the entries of one, or what one entry says. The file is one Rhino.OpenFileName was given, or one in a folder the person has chosen.',
    async (c, a) => {
      const sections = new Map<string, Map<string, string>>();
      let now: Map<string, string> | null = null;
      for (const raw of (await textOfFile(c, c.str(a[0], 'The file name'))).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith(';') || line.startsWith('#')) continue;
        const head = /^\[(.+)\]$/.exec(line);
        if (head) {
          now = sections.get(head[1] as string) ?? new Map();
          sections.set(head[1] as string, now);
          continue;
        }
        const at = line.indexOf('=');
        if (at > 0 && now) now.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
      }
      if (!c.given(a[1])) return [...sections.keys()];
      const section = [...sections].find(([n]) => same(n, c.str(a[1], 'The section')))?.[1];
      if (!section) throw NONE;
      if (!c.given(a[2])) return [...section.keys()];
      const entry = [...section].find(([n]) => same(n, c.str(a[2], 'The entry')))?.[1];
      if (entry === undefined) throw NONE;
      return entry;
    },
  ),
  TR.m(
    'XformScreenToWorld',
    'point [, view [, screen_coordinates]]',
    'The model point under a point of a view, given in pixels from the view’s upper left corner (or, with True, the screen’s): on the plane facing the eye just before the model.',
    (c, a) => {
      const v = c.given(a[1]) ? viewOf(c, a[1]) : c.ui.view.active();
      const p = a[0];
      if (!isArr(p) || p.length < 2) throw NONE;
      let [x, y] = [c.num(p[0], 'x'), c.num(p[1], 'y')];
      if (c.bool(a[2], false)) {
        // How far the view's corner is from the screen's is known from where the pointer is in both.
        const at = c.ui.view.pointer();
        if (!at) throw NONE;
        const [mine, its] = [corner(c, v), corner(c, at.view)];
        x -= at.screen[0] - at.x + mine[0] - its[0];
        y -= at.screen[1] - at.y + mine[1] - its[1];
      }
      return out(c.ui.view.worldAt(x, y, v));
    },
  ),
];
/** Where a view's upper left corner stands in the view area, in pixels. */
const corner = (c: Ctx, v: number): [number, number] => {
  const p = c.ui.view.panes()[v];
  const [w, h] = c.ui.view.size(v);
  return p ? [(p.x / Math.max(p.w, 1e-9)) * w, (p.y / Math.max(p.h, 1e-9)) * h] : [0, 0];
};

/* ----------------------------------------------------------------------- views -- */

/** The number of the view of a title (the view worked in, without one); Null to the script for a title no view has. */
export function viewOf(c: Ctx, v: unknown): number {
  if (!c.given(v)) return c.ui.view.active();
  const wanted = c.str(v, 'The view');
  for (let i = 0; i < c.ui.view.count(); i++) if (same(c.ui.view.title(i), wanted) || same(c.ui.view.name(i), wanted) || same(viewId(i), wanted)) return i;
  throw NONE;
}
/** Something done in a view that need not be the current one; which one is current stays as it was. */
export function inView<T>(c: Ctx, v: number, run: () => T): T {
  const was = c.ui.view.active();
  if (v === was) return run();
  c.ui.view.activate(v);
  const back = () => c.ui.view.activate(was);
  let done: T;
  try {
    done = run();
  } catch (e) {
    back();
    throw e;
  }
  if (done instanceof Promise) return done.finally(back) as T;
  back();
  return done;
}
/** An identifier that stands for a view whatever its title is. */
export const viewId = (i: number): string => `6e757262-0000-4000-8000-${(i + 1).toString(16).padStart(12, '0')}`;
export const modeId = (mode: string): string => MODE_IDS[mode] ?? mode;
const turned = (axis: Vec3, angle: number, p: Vec3): Vec3 => applyMatrix(rotation([0, 0, 0], axis, angle), p);
/** Changes how a view looks by a direction (0 right, 1 left, 2 down, 3 up) and an angle in degrees: 6 unless told, a sixtieth of a turn. */
function turnView(c: Ctx, a: readonly unknown[], how: (cam: CameraState, direction: number, angle: number) => CameraState | null): boolean {
  const v = viewOf(c, a[0]);
  const direction = c.int(a[1], 'The direction', 0);
  if (direction < 0 || direction > 3) return false;
  const next = how(c.ui.view.camera(v), direction, rad(c.num(a[2], 'The angle', 6)));
  if (!next) return false;
  c.ui.view.setCamera(next, v);
  return true;
}
/** The view turned about what it looks at. */
function orbited(cam: CameraState, direction: number, angle: number): CameraState {
  const offset = sub(cam.position, cam.target);
  const right = unit(cross(cam.up, offset));
  const axis: Vec3 = direction < 2 ? [0, 0, 1] : right;
  const by = direction === 0 || direction === 3 ? (direction === 0 ? angle : -angle) : direction === 1 ? -angle : angle;
  return { ...cam, name: 'Perspective', position: add(cam.target, turned(axis, by, offset)), up: turned(axis, by, cam.up) };
}
const part = (name: string, what: string, key: 'gridaxes' | 'worldaxes'): Method =>
  VW.m(name, '[view [, show]]', `Whether ${what} show in a view; given True or False, shows or hides them.`, (c, a) => {
    const v = viewOf(c, a[0]);
    const before = c.ui.view.shows(key, v);
    if (c.given(a[1])) c.ui.view.shows(key, v, c.bool(a[1], before));
    return before;
  });
/** Ids of the display modes: they never change. */
const MODE_IDS: Readonly<Record<string, string>> = Object.fromEntries(
  ['wireframe', 'shaded', 'rendered', 'ghosted', 'xray', 'technical', 'pen', 'arctic'].map((m, i) => [m, `6e757262-7373-7475-6469-6f0000000${i + 1}00`]),
);
export const modeOfId = (id: string): string | undefined => Object.keys(MODE_IDS).find((m) => MODE_IDS[m] === id.toLowerCase());
const wallpaper = (name: string, params: string, help: string, key: 'grey' | 'hidden'): Method =>
  VW.m(name, params, help, (c, a) => {
    const v = viewOf(c, a[0]);
    const w = c.ui.view.wallpaper(v);
    if (!w) throw NONE;
    if (c.given(a[1])) c.ui.view.wallpaper(v, { ...w, [key]: c.bool(a[1], Boolean(w[key])) });
    return Boolean(w[key]);
  });

const viewMethods: readonly Method[] = [
  VW.m('RenameView', 'old_title, new_title', 'Gives a view another title, and answers with the one before.', (c, a) => {
    const v = viewOf(c, a[0]);
    const before = c.ui.view.title(v);
    const next = c.str(a[1], 'The new title').trim();
    if (!next) throw NONE;
    c.ui.view.title(v, next);
    return before;
  }),
  VW.m('IsViewTitleVisible', '[view]', 'True when the title of a view shows.', (c, a) => c.ui.view.shows('title', viewOf(c, a[0]))),
  VW.m('ShowViewTitle', '[view [, show]]', 'Shows the title of a view, or with False hides it.', (c, a) => {
    c.ui.view.shows('title', viewOf(c, a[0]), c.bool(a[1], true));
  }),
  part('ShowGridAxes', 'the axes of the grid', 'gridaxes'),
  part('ShowWorldAxes', 'the world’s axes, small in the lower left corner,', 'worldaxes'),
  VW.m('IsViewMaximized', '[view]', 'True when a view is shown alone.', (c, a) => c.ui.flag('maximised') && viewOf(c, a[0]) === c.ui.view.active()),
  VW.m('MaximizeRestoreView', '[view]', 'Shows a view alone, or all of them again.', (c, a) => {
    const v = viewOf(c, a[0]);
    const alone = c.ui.flag('maximised') && v === c.ui.view.active();
    c.ui.view.activate(v);
    c.ui.setFlag('maximised', !alone);
    c.ui.view.maximise(alone ? null : v);
  }),
  VW.m('RotateView', '[view [, direction [, angle]]]', 'Turns a view about what it looks at: right (0), left (1), down (2) or up (3), by degrees.', (c, a) => turnView(c, a, orbited)),
  VW.m('RotateCamera', '[view [, direction [, angle]]]', 'Turns the eye of a view where it stands: right (0), left (1), down (2) or up (3), by degrees.', (c, a) =>
    turnView(c, a, (cam, direction, angle) => {
      const look = sub(cam.target, cam.position);
      const axis: Vec3 = direction < 2 ? [0, 0, 1] : unit(cross(look, cam.up));
      const by = direction === 0 || direction === 2 ? -angle : angle;
      return { ...cam, name: 'Perspective', target: add(cam.position, turned(axis, by, look)), up: turned(axis, by, cam.up) };
    }),
  ),
  VW.m('TiltView', '[view [, direction [, angle]]]', 'Tilts a view about the line it looks along: right (0) or left (1), by degrees.', (c, a) =>
    turnView(c, a, (cam, direction, angle) => (direction > 1 ? null : { ...cam, name: 'Perspective', up: turned(sub(cam.target, cam.position), direction === 0 ? angle : -angle, cam.up) })),
  ),
  VW.m(
    'ViewDisplayModeId',
    'name',
    'The id of a display mode, from its name.',
    (c, a) =>
      MODE_IDS[
        c
          .str(a[0], 'The mode')
          .toLowerCase()
          .replace(/[^a-z]/g, '')
      ] ?? fail(),
  ),
  VW.m('ViewSize', '[view]', 'The width and height of a view, in pixels.', (c, a) => c.ui.view.size(viewOf(c, a[0])).map((n) => Math.round(n))),
  VW.m('ViewNearCorners', '[view]', 'The four corners of what a view shows, from its lower left round to its upper left, on the plane facing the eye just before the model.', (c, a) => {
    const v = viewOf(c, a[0]);
    const [w, h] = c.ui.view.size(v);
    return (
      [
        [0, h],
        [w, h],
        [w, 0],
        [0, 0],
      ] as const
    ).map(([x, y]) => out(c.ui.view.worldAt(x, y, v)));
  }),
  VW.w(
    'ViewSpeedTest',
    '[view [, frames [, freeze [, direction [, angle_degrees]]]]]',
    'How many seconds it takes to draw a view a number of times (100), turning it a little each time; Null without a window.',
    async (c, a) => {
      const v = viewOf(c, a[0]);
      const frames = Math.max(1, Math.min(10_000, c.int(a[1], 'The frames', 100)));
      const [direction, angle] = [c.int(a[3], 'The direction', 0), rad(c.num(a[4], 'The angle', 5))];
      const before = c.ui.view.camera(v);
      let cam = before;
      const from = performance.now();
      for (let i = 0; i < frames; i++) {
        cam = orbited(cam, direction, angle);
        c.ui.view.setCamera(cam, v);
        if (!c.ui.view.draw(v)) {
          c.ui.view.setCamera(before, v);
          throw NONE;
        }
        if (i % 20 === 19) await c.ui.wait(0);
      }
      const took = (performance.now() - from) / 1000;
      c.ui.view.setCamera(before, v);
      return took;
    },
  ),
  VW.m(
    'Wallpaper',
    '[view [, filename]]',
    'The picture behind everything in a view, by the name the model keeps it under (ImportTexture brings one in); given a name, changes it, and given "" takes it away.',
    (c, a) => {
      const v = viewOf(c, a[0]);
      const images = c.ui.doc().images ?? [];
      const now = c.ui.view.wallpaper(v);
      if (c.given(a[1])) {
        const name = c.str(a[1], 'The picture');
        const base = (s: string) => parted(s)[1].replace(/\.[^.]+$/, '');
        const p = images.find((x) => same(base(x.name), base(name)));
        if (name && !p) throw NONE;
        c.ui.view.wallpaper(v, p && name ? { ...now, image: p.id } : null);
      }
      if (!now) return c.given(a[1]) ? '' : fail();
      return images.find((x) => x.id === now.image)?.name ?? '';
    },
  ),
  VW.m('IsWallpaper', 'view', 'True for a view with a picture behind everything.', (c, a) => Boolean(c.ui.view.wallpaper(viewOf(c, a[0])))),
  wallpaper('WallpaperGrayScale', '[view [, grayscale]]', 'Whether the picture behind a view is shown in greys; given True or False, changes it.', 'grey'),
  wallpaper('WallpaperHidden', '[view [, hidden]]', 'Whether the picture behind a view is hidden; given True or False, changes it.', 'hidden'),
];

/* --------------------------------------------------------------------- layouts -- */

const layoutOf = (c: Ctx, v: unknown): Layout => {
  const name = c.str(v, 'The layout');
  const l = c.ui.doc().layouts.find((x) => x.id === name || same(x.name, name));
  if (!l) throw NONE;
  return l;
};
const detailOf = (c: Ctx, v: unknown): { layout: Layout; detail: Detail } => {
  const id = c.str(v, 'The detail');
  for (const layout of c.ui.doc().layouts) {
    const detail = layout.details.find((d) => d.id === id) ?? layout.details.find((d) => d.label && same(d.label, id));
    if (detail) return { layout, detail };
  }
  throw NONE;
};
const setDetail = (c: Ctx, layout: Layout, detail: Detail): void =>
  c.ui.change((d) => ({ ...d, layouts: d.layouts.map((l) => (l.id === layout.id ? { ...l, details: l.details.map((x) => (x.id === detail.id ? detail : x)) } : l)) }));
const PROJECTIONS: readonly ViewName[] = ['Top', 'Top', 'Bottom', 'Left', 'Right', 'Front', 'Back', 'Perspective'];

const layoutMethods: readonly Method[] = [
  LY.m('AddLayout', '[title [, size]]', 'Adds a sheet of paper for drawings, with nothing on it: its width and height in millimetres (A3 on its side, without them). Answers with its id.', (c, a) => {
    const taken = new Set(c.ui.doc().layouts.map((l) => l.name.toLowerCase()));
    let name = c.str(a[0], 'The title', '').trim();
    if (!name) for (let n = 1; !name || taken.has(name.toLowerCase()); n++) name = `Page ${n}`;
    if (taken.has(name.toLowerCase())) throw NONE;
    let l: Layout = newLayout(name, newId());
    if (c.given(a[1])) {
      const s = a[1];
      if (!isArr(s) || s.length < 2) throw NONE;
      const [w, h] = [c.num(s[0], 'The width'), c.num(s[1], 'The height')];
      if (!(w > 10) || !(h > 10)) throw NONE;
      const [low, high] = [Math.min(w, h), Math.max(w, h)];
      const known = Object.entries(PAPERS).find(([, [x, y]]) => Math.abs(x - low) < 0.6 && Math.abs(y - high) < 0.6)?.[0];
      l = { ...l, landscape: w > h, ...(known ? { paper: known } : { paper: 'Custom', width: low, height: high }) };
    }
    c.ui.change((d) => ({ ...d, layouts: [...d.layouts, l] }));
    return l.id;
  }),
  LY.m(
    'AddDetail',
    'layout_id, corner1, corner2 [, title [, projection]]',
    'Adds a view of the model to a sheet, between two corners in millimetres from its lower left: from the top (1), bottom (2), left (3), right (4), front (5), back (6), or in perspective (7), at a scale that fits. Answers with its id.',
    (c, a) => {
      const layout = layoutOf(c, a[0]);
      const [p, q] = [pair(c, a[1]), pair(c, a[2])];
      const [, high] = sheetSize(layout);
      const [w, h] = [Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])];
      const view = PROJECTIONS[c.int(a[4], 'The projection', 1)];
      if (!view || w < 1 || h < 1) throw NONE;
      const plain: Detail = {
        id: newId(),
        x: Math.min(p[0], q[0]),
        y: high - Math.max(p[1], q[1]),
        w,
        h,
        view,
        scale: 1,
        centre: null,
        hidden: 'dashed',
        border: true,
        label: c.str(a[3], 'The title', view),
      };
      const d = c.ui.doc();
      const detail = { ...plain, scale: fitScale(boundsOf(shownObjects(d)), detailAxes(plain), Math.max(1, w - 8), Math.max(1, h - 8), UNIT_MM[d.units]) };
      c.ui.change((x) => ({ ...x, layouts: x.layouts.map((l) => (l.id === layout.id ? { ...l, details: [...l.details, detail] } : l)) }));
      return detail.id;
    },
  ),
  LY.m('IsLayout', 'layout', 'True for a sheet, False for a view of the model; Null for what is neither.', (c, a) => {
    const name = c.str(a[0], 'The layout');
    if (c.ui.doc().layouts.some((l) => l.id === name || same(l.name, name))) return true;
    viewOf(c, name);
    return false;
  }),
  LY.m('IsDetail', 'layout, detail', 'True when a sheet has a detail of that id or title.', (c, a) => {
    const id = c.str(a[1], 'The detail');
    return layoutOf(c, a[0]).details.some((d) => d.id === id || same(d.label, id));
  }),
  LY.m(
    'CurrentDetail',
    'layout [, detail [, return_name]]',
    'The detail of a sheet that commands work on, by title (or id, with False for the last): the sheet’s own name when none is chosen; given one, chooses it.',
    (c, a) => {
      const layout = layoutOf(c, a[0]);
      const chosen = c.ui.memo<readonly string[]>('details') ?? [];
      const now = layout.details.find((d) => chosen.includes(d.id));
      if (c.given(a[1])) {
        const { detail } = detailOf(c, a[1]);
        if (!layout.details.includes(detail)) throw NONE;
        c.ui.memo('details', [detail.id]);
      }
      const name = c.bool(a[2], true);
      return now ? (name ? now.label || now.view : now.id) : name ? layout.name : layout.id;
    },
  ),
  LY.m('DetailLock', 'detail_id [, lock]', 'Whether the look of a detail (its side, its scale, its part of the model) is kept from being changed; given True or False, changes it.', (c, a) => {
    const { layout, detail } = detailOf(c, a[0]);
    if (c.given(a[1])) setDetail(c, layout, { ...detail, locked: c.bool(a[1], false) });
    return Boolean(detail.locked);
  }),
  LY.m(
    'DetailScale',
    'detail_id [, model_length, page_length]',
    'How long one unit of the model is on the sheet, in millimetres; given a length in the model and the one it is to have on paper, sets the scale.',
    (c, a) => {
      const { layout, detail } = detailOf(c, a[0]);
      const mm = UNIT_MM[c.ui.doc().units];
      if (c.given(a[1]) && c.given(a[2])) {
        const [model, page] = [c.num(a[1], 'The length in the model'), c.num(a[2], 'The length on paper')];
        if (!(model > 0) || !(page > 0) || detail.locked) throw NONE;
        setDetail(c, layout, { ...detail, scale: (model * mm) / page });
      }
      return Number((mm / detail.scale).toPrecision(12));
    },
  ),
];
const pair = (c: Ctx, v: unknown): [number, number] => {
  if (!isArr(v) || v.length < 2) throw NONE;
  return [c.num(v[0], 'x'), c.num(v[1], 'y')];
};

export const APP_METHODS: readonly Method[] = [...programMethods, ...toolbarMethods, ...documentMethods, ...dressMethods, ...askMethods, ...viewMethods, ...layoutMethods];
