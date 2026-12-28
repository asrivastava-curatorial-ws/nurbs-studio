/**
 * A working session of NURBS Studio without its window: the model, what is selected, undo and
 * redo, and the running of commands with their questions and answers.  The window draws what
 * the session holds and passes it typing and clicks; tests drive it with typed answers alone,
 * which is how every command is exercised without a screen.
 */

import type { NurbsSurface, Vec3 } from '../lib/nurbs/core';
import { add, closestParam, curveDomain, curveLength, curvePoint, dot, length, scale, sub, unit } from '../lib/nurbs/core';
import { upgradeGraph } from '../lib/nurbs/graph-upgrade';
import { setHatchPatterns } from '../lib/nurbs/hatch-patterns';
import { type HistoryMap, historyAfterReplace, type Occt, pruneHistory, refreshHistory } from '../lib/nurbs/history';
import { layersLocked, layersOff } from '../lib/nurbs/layer-tree';
import { typedNumber } from '../lib/nurbs/measures';
import { gridFor, meshingKey } from '../lib/nurbs/meshing';
import { boundsOf, DEFAULT_LAYERS, KIND_NAMES, type Layer, type Look, type Material, type ModelObject, make, parsePointIn, setBlocks, snapPointsOf } from '../lib/nurbs/model';
import { type Plane, paramAtLength, refineClosest, splitAtCreases, toPlane, WORLD_XY, WORLD_XZ, WORLD_YZ } from '../lib/nurbs/more';
import { setNoteStyles } from '../lib/nurbs/notes';
import type { OcMesh, OcShape } from '../lib/nurbs/occt-ops';
import { showPlaces } from '../lib/nurbs/places';
import { FOUR_PANES, type Pane } from './aim';
import { normalNear } from './commands/kit';
import { reshaped } from './direct';
import { exampleGraph } from './example';
import { GRIP, gripKey, gripPoints, isGripObject, parseGrip, withGripPoints, withoutGrips } from './grips';
import { anyPart, partGrips, partsAgain } from './parts';
import { reachOf } from './reach';
import type { Ask, Command, CommandUI, Computer, Doc, Host, Notice, Parts, ViewControl } from './types';
import { uphold } from './uphold';
import type { Analysis, CameraState, DisplayMode, ViewName, Wallpaper } from './view';
import { followWidgets } from './widgets';

export class Cancelled extends Error {}

type PointAsk = { from?: Vec3 | null; preview?: (p: Vec3) => Look[]; optional?: boolean; along?: Vec3 };

export const starter = (): Doc => ({
  version: 2,
  title: 'Untitled',
  units: 'mm',
  tolerance: 0.001,
  objects: [],
  layers: DEFAULT_LAYERS,
  layer: 'Default',
  blocks: [],
  history: {},
  named: { views: {}, cplanes: {}, selections: {} },
  graph: exampleGraph(),
  layouts: [],
  notes: '',
});

/** A stored or opened model made whole: older files (version 1, from Benchtop) gain what they lack. */
export function validDoc(stored: unknown): Doc | null {
  const version = (stored as { version?: unknown } | null)?.version;
  const d = stored as Partial<Doc> | null;
  if (!d || (version !== 1 && version !== 2) || !Array.isArray(d.objects)) return null;
  const base = starter();
  return {
    ...base,
    ...d,
    version: 2,
    layers: d.layers?.length ? d.layers : base.layers,
    blocks: d.blocks ?? [],
    history: d.history ?? {},
    named: { views: d.named?.views ?? {}, cplanes: d.named?.cplanes ?? {}, selections: d.named?.selections ?? {} },
    graph: d.graph ? upgradeGraph(d.graph) : base.graph,
    layouts: d.layouts ?? [],
    notes: d.notes ?? '',
    units: d.units ?? 'mm',
    tolerance: d.tolerance ?? 0.001,
  } as Doc;
}

const CAMERA: CameraState = { name: 'Perspective', position: [-20, -28, 20], target: [0, 0, 0], up: [0, 0, 1], half: 12, parallel: false, lens: 33 };

/** The construction plane each standard view starts with. */
export const STANDARD_PLANES: Readonly<Record<ViewName, Plane>> = {
  Top: WORLD_XY,
  Perspective: WORLD_XY,
  Front: WORLD_XZ,
  Right: WORLD_YZ,
  Bottom: { o: [0, 0, 0], x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] },
  Back: { o: [0, 0, 0], x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] },
  Left: { o: [0, 0, 0], x: [0, -1, 0], y: [0, 0, 1], z: [-1, 0, 0] },
};

/** Views for a session with no window: one view from above, nothing drawn. */
export function headlessView(): ViewControl & { readonly log: string[] } {
  let display: DisplayMode = 'shaded';
  const displays = new Map<number, DisplayMode>();
  let camera = CAMERA;
  let active = 3;
  const names: ViewName[] = ['Top', 'Front', 'Right', 'Perspective'];
  const planes: Plane[] = names.map((n) => STANDARD_PLANES[n]);
  const others: (CameraState | undefined)[] = [];
  let panes: readonly Pane[] = FOUR_PANES;
  const lockedViews = new Set<number>();
  const backgrounds = new Map<number, readonly [string, string]>();
  const depths = new Set<number>();
  const unseen = new Set<string>();
  const titles = new Map<number, string>();
  const wallpapers = new Map<number, Wallpaper>();
  let border = 1.15;
  // Where the camera of the view worked in stood before each change, and what RedoView goes forward to.
  const past: CameraState[] = [];
  const future: CameraState[] = [];
  const keep = () => {
    past.push(camera);
    future.length = 0;
  };
  // What was asked of the views, for tests to read: "zoom:extents:all", "pan:0.25,0"…
  const log: string[] = [];
  return {
    log,
    active: () => active,
    name: (v = active) => names[v] ?? 'Perspective',
    set: (name, v = active) => {
      names[v] = name;
      planes[v] = STANDARD_PLANES[name];
      if (v !== active) return;
      keep();
      camera = { ...camera, name, parallel: name !== 'Perspective' };
    },
    isParallel: (v = active) => (v === active ? camera.parallel : (others[v]?.parallel ?? (names[v] ?? 'Top') !== 'Perspective')),
    setParallel: (parallel) => {
      camera = { ...camera, parallel };
    },
    cplane: (v = active) => planes[v] ?? WORLD_XY,
    setCPlane: (p, scope = 'active') => {
      if (scope === 'all') planes.fill(p);
      else planes[active] = p;
      log.push(`cplane:${scope}`);
    },
    // The view worked in has the camera tests read; the other three stand as the standard parallel views until they are set.
    camera: (v = active) =>
      v === active ? camera : (others[v] ?? { ...camera, name: names[v] ?? 'Top', parallel: (names[v] ?? 'Top') !== 'Perspective', position: [0, 0, 100], target: [0, 0, 0], up: [0, 1, 0] }),
    setCamera: (s, v = active) => {
      // Another side to look from gives the view its name.
      if (s.name !== (v === active ? camera.name : others[v]?.name)) names[v] = s.name;
      if (v === active) {
        keep();
        camera = s;
      } else others[v] = s;
    },
    zoom: (box, scope = 'active') => void log.push(`zoom:${box ? 'box' : 'extents'}:${scope}`),
    orbit: (angle) => void log.push(`orbit:${angle}`),
    grid: (on) => void log.push(`grid:${on}`),
    maximise: (v) => void log.push(`max:${v}`),
    activate: (v) => {
      active = v;
    },
    pan: (dx, dy) => void log.push(`pan:${dx},${dy}`),
    magnify: (f) => void log.push(`magnify:${f}`),
    inWindow: () => null,
    // Without a window, a point is seen from above, one pixel to the unit: enough for brushes and lassos to be tried.
    screenOf: (p) => [p[0], -p[1]],
    size: () => [800, 600],
    count: () => panes.length,
    panes: () => panes,
    setPanes: (next, from = active) => {
      // New views look as the view they are copied from does.
      for (let i = panes.length; i < next.length; i++) {
        names[i] = names[from] ?? 'Perspective';
        planes[i] = planes[from] ?? WORLD_XY;
        others[i] = from === active ? camera : others[from];
      }
      names.length = next.length;
      planes.length = next.length;
      others.length = next.length;
      panes = next;
      if (active >= next.length) active = next.length - 1;
      log.push(`panes:${next.length}`);
    },
    close: (v) => {
      if (panes.length < 2) return;
      // The view worked in keeps its camera when a view before it goes.
      const heir = v === panes.length - 1 ? v - 1 : v + 1;
      if (v === active) camera = others[heir] ?? { ...camera, name: names[heir] ?? 'Top' };
      names.splice(v, 1);
      planes.splice(v, 1);
      others.splice(v, 1);
      panes = panes.filter((_, i) => i !== v);
      if (active > v || active >= panes.length) active = Math.max(0, active - 1);
      log.push(`close:${v}`);
    },
    locked: (v = active, on) => {
      if (on === true) lockedViews.add(v);
      if (on === false) lockedViews.delete(v);
      return lockedViews.has(v);
    },
    undoView: () => {
      const back = past.pop();
      if (!back) return false;
      future.push(camera);
      camera = back;
      return true;
    },
    redoView: () => {
      const on = future.pop();
      if (!on) return false;
      past.push(camera);
      camera = on;
      return true;
    },
    background: (v = active, colours) => {
      if (colours === null) backgrounds.delete(v);
      else if (colours) backgrounds.set(v, colours);
      return backgrounds.get(v) ?? null;
    },
    depth: (v = active, on) => {
      if (on === true) depths.add(v);
      if (on === false) depths.delete(v);
      return depths.has(v);
    },
    zoomBorder: (factor) => {
      if (factor !== undefined) border = factor;
      return border;
    },
    display: (v = active) => displays.get(v) ?? display,
    setDisplay: (m, v = active) => {
      if (v !== 'all') {
        displays.set(v, m);
        return;
      }
      display = m;
      displays.clear();
    },
    analysis: (a: Analysis) => void log.push(`analysis:${a.kind}`),
    analysisRange: () => null,
    picture: async () => null,
    shows: (part, v = active, on) => {
      const key = `${part}:${v}`;
      if (on === true) unseen.delete(key);
      if (on === false) unseen.add(key);
      return !unseen.has(key);
    },
    title: (v = active, title) => {
      if (title !== undefined) titles.set(v, title);
      return titles.get(v) || (names[v] ?? 'Perspective');
    },
    wallpaper: (v = active, w) => {
      if (w === null) wallpapers.delete(v);
      else if (w) wallpapers.set(v, w);
      return wallpapers.get(v) ?? null;
    },
    // The other way round from screenOf.
    worldAt: (x, y) => [x, -y, 0],
    pointer: () => null,
    draw: () => false,
  };
}

/** A stand-in for the window: files saved are kept in `saved`, files to open come from `files`. */
/** What a stand-in for the window has of a computer: one folder with files in it, a clipboard, a screen. */
function headlessComputer(): Computer & { readonly folders: Map<string, File[]>; clip: string; toPick: File[]; readonly loaded: { id: string; name: string; on: boolean }[] } {
  let working = '';
  const folders = new Map<string, File[]>();
  const own = (folder: string): File[] => {
    const files = folders.get(folder);
    if (!files) throw new Error(`${folder} is not a folder that was chosen.`);
    return files;
  };
  const me = {
    folders,
    clip: '',
    toPick: [] as File[],
    loaded: [] as { id: string; name: string; on: boolean }[],
    chooseFolder: async () => [...folders.keys()][0] ?? null,
    files: async (folder: string) => own(folder).map((f) => f.name),
    file: async (folder: string, name: string) => {
      const file = own(folder).find((f) => f.name === name);
      if (!file) throw new Error(`There is no ${name} in ${folder}.`);
      return file;
    },
    pickFiles: async () => me.toPick,
    workingFolder: (folder?: string) => {
      const before = working;
      if (folder !== undefined) working = folder;
      return folder === undefined ? working : before;
    },
    programFolder: async () => null,
    readClipboard: async () => me.clip,
    writeClipboard: async (text: string) => {
      me.clip = text;
    },
    screen: () => [1920, 1080] as const,
    system: { name: 'Linux', processor: 'x64' },
    plugins: () => me.loaded,
    usePlugin: async (id: string, on: boolean) => {
      for (const p of me.loaded) if (p.id === id) p.on = on;
    },
  };
  return me;
}

export function headlessHost(): Host & {
  readonly computer: ReturnType<typeof headlessComputer>;
  readonly view: ReturnType<typeof headlessView>;
  readonly settings: NonNullable<Host['settings']>;
  readonly saved: { name: string; data: string | Uint8Array; mime: string }[];
  files: File[];
  readonly opened: string[];
} {
  const saved: { name: string; data: string | Uint8Array; mime: string }[] = [];
  const opened: string[] = [];
  let settings: Readonly<Record<string, unknown>> = {};
  const host = {
    view: headlessView(),
    computer: headlessComputer(),
    settings: {
      get: () => settings,
      set: (next: Readonly<Record<string, unknown>>) => {
        settings = next;
      },
      reset: () => {
        settings = {};
      },
    },
    // Straight down but for the parallel views that look another way.
    viewDirection: (): Vec3 => (host.view.isParallel() ? STANDARD_PLANES[host.view.name()].z : [0, 0, 1]),
    save: async (name: string, data: string | Uint8Array, mime: string) => {
      saved.push({ name, data, mime });
    },
    files: [] as File[],
    pickFile: async () => host.files.shift() ?? null,
    setPoints: () => undefined,
    open: (what: string) => {
      opened.push(what);
    },
    saved,
    opened,
  };
  return host;
}

/** A command line cut into words; "quoted words" stay together. */
export function tokens(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  for (let m = re.exec(line); m; m = re.exec(line)) out.push(m[1] ?? (m[2] as string));
  return out;
}

const isEnter = (word: string) => /^_?enter$/i.test(word);

/** The modes a new window starts with. */
/** Snaps that can be typed while a point is asked for, to count for that one point. */
const ONCE: Readonly<Record<string, string>> = {
  end: 'end',
  near: 'near',
  point: 'point',
  mid: 'mid',
  cen: 'cen',
  center: 'cen',
  int: 'int',
  perp: 'perp',
  tan: 'tan',
  quad: 'quad',
  knot: 'knot',
  vertex: 'vertex',
  none: 'none',
};
/** Ways to find a point by others, typed while it is asked for. */
const WAYS = ['Between', 'From', 'AlongLine', 'AlongParallel', 'OnCrv', 'OnSrf', 'Percent'] as const;

export const START_FLAGS: Readonly<Record<string, boolean>> = {
  ortho: false,
  gridsnap: true,
  planar: false,
  osnap: true,
  gumball: true,
  selectionmenu: true,
  grid: true,
  history: true,
  flat: false,
  projectosnap: false,
  points: false,
  // The panels at the right, and the row of snaps in the status bar.
  sidebar: true,
  osnapbar: true,
  leftbar: false,
  // Surfaces a command makes with a crease in them stay whole, or are cut there and joined (CreaseSplitting).
  creasesplitting: false,
  ribbon: true,
  commandprompt: true,
  statusbar: true,
  // Snaps reach locked objects and points hidden behind faces, as they always have, until told otherwise.
  snaplocked: true,
  snapoccluded: true,
  // The gumball shows its arcs and scale handles, and stands as it did again after every drag.
  gumballrotate: true,
  gumballscale: true,
  gumballautoreset: true,
};
export const START_VALUES: Readonly<Record<string, number>> = { grid: 1, nudge: 1, textheight: 2.5, orthoangle: 90, dragstrength: 100, gumballsize: 70, promptlines: 3 };

/** While a script runs, the views are drawn again this long after they were drawn last, in milliseconds. */
const BETWEEN = 120;

/** Tells the parts that draw and measure what blocks, annotation styles, hatch patterns and decimal places there are: those of the model at hand. */
export function shareDoc(d: Doc): void {
  setBlocks(d.blocks);
  setNoteStyles(d.styles);
  setHatchPatterns(d.hatchPatterns);
  showPlaces(d.precision);
}

/** The name of an option that shows how it is set (Solid=Yes). */
const nameOf = (option: string): string => option.replace(/=.*$/, '');
/**
 * Which of a question's options was typed: by its name or the beginning of it.  One that shows how it
 * is set gives its name alone, and is to be changed; typed with a value (Solid=No) it gives that too.
 */
/** Options of Rhino's that go by another name here. */
const RHINO_OPTIONS: Readonly<Record<string, string>> = { 'maintainheight=yes': 'Kept', 'maintainheight=no': 'Stretched' };
function optionOf(options: readonly string[] | undefined, t: string): string | undefined {
  if (!options || !t) return undefined;
  const word = t.toLowerCase();
  // (3Point is one by its whole name; what begins with a digit may be a number all the same.)
  const whole = options.find((x) => x.toLowerCase() === word);
  if (whole) return nameOf(whole);
  if (!/^[a-z]/i.test(t)) return undefined;
  const m = /^([a-z]\w*)=(.+)$/i.exec(t);
  const set = m && options.find((o) => o.toLowerCase().startsWith(`${(m[1] as string).toLowerCase()}=`));
  if (m && set) return `${nameOf(set)}=${m[2]}`;
  const o = options.find((x) => x.toLowerCase().startsWith(word));
  return o && nameOf(o);
}

export class Session {
  doc: Doc = starter();
  selected: ReadonlySet<string> = new Set();
  /** Control points picked one by one: "<object id>#<number>". */
  grips: ReadonlySet<string> = new Set();
  /** Objects whose control points stay shown when they are not selected. */
  pointsFor: ReadonlySet<string> = new Set();
  /** Control points hidden from view and from picking. */
  hiddenGrips: ReadonlySet<string> = new Set();
  /** Faces, edges and vertices of meshes picked, by object. */
  parts: ReadonlyMap<string, Parts> = new Map();
  ask: Ask | null = null;
  /** The command running, if any. */
  active: string | null = null;
  busy: string | null = null;
  /** What the command line has said, newest last. */
  log: string[] = [];
  /** A graph has just been opened: once it is worked out, the views show all it makes. */
  fitGraph = false;
  /** How many lines it has said in all (the log itself keeps only the newest). */
  said = 0;
  /**
   * Where files go to and come from while another program drives the session (the command
   * line, the API), in place of the window's own dialogs.
   */
  io: { save?(name: string, data: string | Uint8Array, mime: string): Promise<unknown>; pickFile?(accept: string): Promise<File | null> } | null = null;
  lastPoint: Vec3 | null = null;
  /** The points picked so far in the command that is running, newest last: what SmartTrack lines the pointer up with. */
  trail: Vec3[] = [];
  lastCommand: string | null = null;
  lastMade: string[] = [];
  /** Words waiting to answer the questions to come (the rest of a typed line or macro). */
  queue: string[] = [];
  /** Words to run instead of what was typed: "c" for Circle, say. */
  aliases: Readonly<Record<string, string>> = {};
  /** Things drawn over the model that are not part of it. */
  overlays: ReadonlyMap<string, readonly Look[]> = new Map();
  /** Modes that are on or off. */
  flags: Readonly<Record<string, boolean>> = START_FLAGS;
  /** Settings that are numbers. */
  values: Readonly<Record<string, number>> = START_VALUES;
  /** The modes and numbers as a new window has them (Reset). */
  resetSwitches(): void {
    this.flags = START_FLAGS;
    this.values = START_VALUES;
    this.host.setPoints(false);
    this.tell();
  }
  /** A question left to the person by Pause or MultiPause in a typed line: the words after it wait until it is answered. */
  private paused: { ask: unknown; multi: boolean; ended?: boolean } | null = null;
  /** The kinds of object that may be picked now; null lets all be (SelectionFilter). */
  kindFilter: readonly ModelObject['kind'][] | null = null;
  private kept: readonly ModelObject[] = [];
  private memos = new Map<string, unknown>();
  /** The commands run, each once, the latest first; and how often each was. */
  used: readonly string[] = [];
  /** How many commands were begun, one after another: what a view does within one of them is one step for UndoView. */
  turn = 0;
  usage: Readonly<Record<string, number>> = {};
  /** What there was to tell, newest last (Notifications). */
  get notices(): readonly Notice[] {
    return (this.memos.get('notices') as readonly Notice[] | undefined) ?? [];
  }
  private notice(kind: Notice['kind'], text: string, seconds = 0): void {
    const n: Notice = { at: Date.now(), text, kind };
    this.memos.set('notices', [...this.notices.slice(-199), n]);
    this.host.noticed?.(n, seconds);
  }
  /** How long questions have stood open in the running command, in thousandths of a second: that is not work. */
  private asked = 0;
  private askedAt = 0;
  /** Whether the model has changes that are in no file yet. */
  unsaved(): boolean {
    const [now, kept] = [this.doc, this.memos.get('saved-doc') as Doc | undefined];
    // A model with nothing in it but the graph every new one starts with is not worth a question.
    if (!now.objects.length && !now.blocks.length && JSON.stringify(now.graph) === JSON.stringify(starter().graph)) return false;
    return !kept || (['objects', 'blocks', 'layouts', 'graph', 'notes', 'layers', 'materials', 'styles'] as const).some((k) => now[k] !== kept[k]);
  }
  /** Before the model is put aside for another: asks whether to save it first, if it has changes that are in no file. */
  async leave(): Promise<void> {
    if (!this.unsaved()) return;
    const title = this.doc.title || 'This model';
    const answer = await this.ui.question('leave-model', {
      title: 'Save this model first?',
      text: `${title} has changes that are not in a file yet.`,
      choices: ['Go on without saving', 'Save first'],
    });
    if (answer !== 'Save first') return;
    await this.commandNamed('Save')?.run(this.ui);
  }
  /** Something a command left for the window to read (the details picked on a layout, the guides…). */
  recall<T>(key: string): T | undefined {
    return this.memos.get(key) as T | undefined;
  }
  /** The window's own word in what commands remember (a detail ticked in the layouts window, say). */
  remember(key: string, value: unknown): void {
    this.memos.set(key, value);
    this.tell();
  }
  private before: readonly string[] = [];
  /** What commands say is not written while this is on. */
  private hushed = false;
  /** How many commands are running, one inside another. */
  private nested = 0;

  private readonly listeners = new Set<() => void>();
  private undoStack: Doc[] = [];
  private redoStack: Doc[] = [];
  private reject: ((e: Error) => void) | null = null;
  private readonly seen = new Map<string, readonly ModelObject[]>();
  private refreshing = false;
  private dirty = false;
  private idle: Promise<void> = Promise.resolve();

  constructor(
    private readonly commands: ReadonlyMap<string, Command>,
    public host: Host,
    readonly occt: Occt,
    private readonly find: (text: string) => readonly Command[] = () => [],
  ) {
    shareDoc(this.doc);
  }

  /* ---------------------------------------------- commands added later -- */

  /** Commands added while the program runs (by plugins), under their names and aliases in small letters. */
  private readonly added = new Map<string, Command>();
  private commandNamed(name: string): Command | undefined {
    return this.commands.get(name.toLowerCase()) ?? this.added.get(name.toLowerCase());
  }
  /** Adds a command; a name that is taken already is refused, so nothing built in can be replaced. */
  addCommand(command: Command): void {
    if (this.commandNamed(command.name)) throw new Error(`There is already a command called ${command.name}.`);
    this.added.set(command.name.toLowerCase(), command);
    for (const alias of command.aliases ?? []) if (!this.commandNamed(alias)) this.added.set(alias.toLowerCase(), command);
    this.tell();
  }
  removeCommands(names: readonly string[]): void {
    const gone = new Set(names.map((n) => n.toLowerCase()));
    for (const [key, command] of this.added) if (gone.has(command.name.toLowerCase())) this.added.delete(key);
    this.tell();
  }
  addedCommands(): Command[] {
    return [...new Set(this.added.values())];
  }

  /* --------------------------------------------------------- listeners -- */

  listen(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  private tell(): void {
    // A script changes the model a thousand times where a person does once: the window hears of it now and then, or not until it asks.
    if (this.pace && !this.ask) {
      if (this.pace === 'held' || this.due) return;
      const wait = this.drawn + BETWEEN - performance.now();
      if (wait === Number.POSITIVE_INFINITY) {
        this.missed = true;
        return;
      }
      if (wait > 0) {
        this.due = setTimeout(() => this.toldNow(), wait);
        return;
      }
    }
    this.toldNow();
  }
  private toldNow(): void {
    if (this.due) clearTimeout(this.due);
    this.due = null;
    for (const fn of this.listeners) fn();
    // The time runs from when the window has drawn, not from when it was told.
    if (this.pace) {
      this.drawn = Number.POSITIVE_INFINITY;
      setTimeout(() => {
        this.drawn = performance.now();
        if (this.pace === 'paced' && this.missed) this.tell();
        this.missed = false;
      }, 0);
    }
  }
  /** How a script lets the window know: each time (null), now and then, or not at all until it is told to again. */
  private pace: 'paced' | 'held' | null = null;
  private due: ReturnType<typeof setTimeout> | null = null;
  private drawn = 0;
  private missed = false;
  setPace(to: 'paced' | 'held' | null): void {
    const held = this.pace === 'held';
    this.pace = to;
    if (to === null || (held && to === 'paced')) this.toldNow();
  }

  /** Saves a file a command made: through the window, or to whatever drives the session from outside. */
  private async saveOut(name: string, data: string | Uint8Array, mime: string): Promise<void> {
    const done = await (this.io?.save ? this.io.save(name, data, mime) : this.host.save(name, data, mime));
    // The person closed the "Save as" window: nothing was written, and nothing is to be said to be.
    if (done === false) throw new Cancelled('Cancelled.');
    this.notice('file', `${name} was saved.`);
  }

  say(text: string): void {
    // NoEcho keeps what commands say out of the history until Echo.
    if (this.flags.noecho) return;
    this.log = [...this.log.slice(-2000), text];
    this.said++;
    this.tell();
  }

  /* ------------------------------------------------------------- model -- */

  /** Replaces the model; `remember` makes it a step of Undo. */
  setDoc(next: Doc | ((d: Doc) => Doc), remember = true): void {
    const made = typeof next === 'function' ? next(this.doc) : next;
    if (made === this.doc) return;
    // What objects are held to (a SubD's symmetry, a friendly curve's ends) is kept through every change.
    const value = followWidgets(this.doc, uphold(this.doc, made));
    if (remember) {
      this.undoStack.push(this.doc);
      // (While a command runs other commands the steps are counted; they become one step when it ends.)
      if (this.undoStack.length > 100 && !this.nestedRuns) this.undoStack.shift();
      this.redoStack = [];
    }
    const before = this.doc;
    this.doc = value;
    shareDoc(value);
    this.followPlane(before);
    this.tell();
    this.followHistory();
  }

  /** The views' construction planes follow the plane tied to an object when the object has moved (MPlane). */
  private followPlane(before: Doc): void {
    const tied = this.memos.get('mplane') as { id: string } | null | undefined;
    if (!tied) return;
    const now = this.doc.objects.find((o) => o.id === tied.id)?.mplane;
    const was = before.objects.find((o) => o.id === tied.id)?.mplane;
    if (now && now !== was) this.host.view.setCPlane(now, 'all');
  }

  /** Opens a model in place of the one there (not a step of Undo). */
  load(doc: Doc): void {
    this.undoStack = [];
    this.redoStack = [];
    this.seen.clear();
    this.doc = doc;
    this.selected = new Set();
    this.grips = new Set();
    this.pointsFor = new Set();
    this.hiddenGrips = new Set();
    this.parts = new Map();
    shareDoc(doc);
    this.tell();
    this.followHistory();
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return this.say('Nothing to undo.');
    const before = this.doc;
    this.redoStack.push(this.doc);
    this.doc = prev;
    shareDoc(prev);
    this.followPlane(before);
    this.tell();
    this.followHistory();
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return this.say('Nothing to redo.');
    const before = this.doc;
    this.undoStack.push(this.doc);
    this.doc = next;
    shareDoc(next);
    this.followPlane(before);
    this.tell();
    this.followHistory();
  }

  canUndo = (): boolean => this.undoStack.length > 0;
  canRedo = (): boolean => this.redoStack.length > 0;

  /** Objects made from others are made again when those change; one pass at a time. */
  private followHistory(): void {
    if (!Object.keys(this.doc.history).length) return;
    this.dirty = true;
    if (this.refreshing) return;
    this.refreshing = true;
    this.idle = (async () => {
      try {
        while (this.dirty) {
          this.dirty = false;
          const before = this.doc;
          const out = await refreshHistory(before.objects, before.history, this.seen, this.occt);
          if (!out) continue;
          for (const f of out.failed) this.say(`History: ${f}`);
          // Something else changed the model meanwhile: look again rather than write over it.
          if (this.doc !== before) {
            this.dirty = true;
            continue;
          }
          if (out.remade || out.history !== before.history) {
            this.doc = { ...before, objects: out.objects, history: out.history };
            this.tell();
            if (out.remade) this.dirty = true;
          }
        }
        if (this.doc.meshing && !this.active) await this.drawnBySettings();
      } finally {
        this.refreshing = false;
      }
    })();
  }

  /** Resolves when History has caught up (tests wait on this). */
  settled(): Promise<void> {
    return this.idle;
  }

  layerHidden(name: string): boolean {
    return layersOff(this.doc.layers).has(name);
  }
  layerLocked(name: string): boolean {
    return layersLocked(this.doc.layers).has(name);
  }
  /** What is shown: not hidden, and on a layer that is on. */
  visible(): ModelObject[] {
    const hidden = layersOff(this.doc.layers);
    return this.doc.objects.filter((o) => !o.hidden && !hidden.has(o.layer));
  }
  /** Whether an object may be picked: shown, and neither it nor its layer locked. */
  pickable(o: ModelObject): boolean {
    return (!this.kindFilter || this.kindFilter.includes(o.kind)) && !o.hidden && !o.locked && !this.layerHidden(o.layer) && !this.layerLocked(o.layer);
  }

  /* --------------------------------------------------------- selection -- */

  /** Ids with the rest of their groups: grouped objects are picked together. */
  withGroups(ids: readonly string[]): string[] {
    const groups = new Set<string>();
    const byId = new Map(this.doc.objects.map((o) => [o.id, o]));
    for (const id of ids) {
      const g = byId.get(id)?.group;
      if (g) groups.add(g);
    }
    if (!groups.size) return [...new Set(ids)];
    const out = new Set(ids);
    for (const o of this.doc.objects) if (o.group && groups.has(o.group) && this.pickable(o)) out.add(o.id);
    return [...out];
  }

  select(ids: readonly string[], how: 'set' | 'add' | 'toggle' = 'set'): void {
    const all = this.withGroups(ids);
    if (this.selected.size) this.before = [...this.selected];
    // Picking nothing lets go of control points and parts too.
    if (how === 'set' && !all.length && (this.grips.size || this.parts.size)) {
      this.grips = new Set();
      this.parts = new Map();
    }
    if (how === 'set') this.selected = new Set(all);
    else if (how === 'add') this.selected = new Set([...this.selected, ...all]);
    else {
      const next = new Set(this.selected);
      const off = all.every((id) => next.has(id));
      for (const id of all) {
        if (off) next.delete(id);
        else next.add(id);
      }
      this.selected = next;
    }
    this.tell();
  }

  selection(): ModelObject[] {
    return this.doc.objects.filter((o) => this.selected.has(o.id));
  }

  /** With CheckNewObjects on: says so when a solid or polysurface just made is not sound. */
  private async checkNew(objects: readonly ModelObject[]): Promise<void> {
    for (const o of objects) {
      if (!o.brep) continue;
      try {
        const k = (await this.occt('check', { item: { brep: o.brep.brep } })) as { valid: boolean };
        if (!k.valid) this.say(`Check: the ${KIND_NAMES[o.kind].toLowerCase()} just made${o.name ? ` (${o.name})` : ''} is not sound. Check tells more.`);
      } catch {
        // A check that cannot be made says nothing.
      }
    }
  }

  /** Whether an object's control points are shown: asked for, or points are on and it is selected. */
  pointsShown(o: ModelObject): boolean {
    return this.pointsFor.has(o.id) || (Boolean(this.flags.points) && this.selected.has(o.id));
  }

  /** What parts of objects are picked, each with the object it belongs to. */
  pickedParts(): { object: ModelObject; part: Parts }[] {
    if (!this.parts.size) return [];
    return this.doc.objects.flatMap((object) => {
      const part = this.parts.get(object.id);
      return part && anyPart(part) && this.pickable(object) && !object.ref ? [{ object, part }] : [];
    });
  }

  /** The picked control points, and the corners of the picked parts, as point objects of their own, for commands to move. */
  gripObjects(): ModelObject[] {
    const keys = new Set(this.grips);
    for (const { object, part } of this.pickedParts()) for (const i of partGrips(object, part)) keys.add(gripKey(object.id, i));
    if (!keys.size) return [];
    const byId = new Map(this.doc.objects.map((o) => [o.id, o]));
    const points = new Map<string, Vec3[] | null>();
    const out: ModelObject[] = [];
    for (const key of keys) {
      if (this.hiddenGrips.has(key)) continue;
      const { id, index } = parseGrip(key);
      const owner = byId.get(id);
      if (!owner || !this.pickable(owner) || owner.ref) continue;
      if (!points.has(id)) points.set(id, gripPoints(owner));
      const p = points.get(id)?.[index];
      if (p) out.push({ id: GRIP + key, name: '', layer: owner.layer, kind: 'point', point: p });
    }
    return out;
  }

  /** A click on a control point (null: on none). */
  pickGrip(key: string | null, keys: { shift?: boolean; ctrl?: boolean } = {}): void {
    const next = new Set(keys.shift || keys.ctrl ? this.grips : []);
    if (key) {
      if (keys.ctrl || (keys.shift && next.has(key))) next.delete(key);
      else next.add(key);
    }
    this.grips = next;
    this.tell();
  }

  /** Writes moved control points back into the objects they belong to. */
  private putGrips(moved: readonly ModelObject[]): void {
    const byOwner = new Map<string, { index: number; point: Vec3 }[]>();
    for (const g of moved) {
      if (!g.point) continue;
      const { id, index } = parseGrip(g.id.slice(GRIP.length));
      byOwner.set(id, [...(byOwner.get(id) ?? []), { index, point: g.point }]);
    }
    const old: ModelObject[] = [];
    const next: ModelObject[] = [];
    for (const [id, changes] of byOwner) {
      const owner = this.doc.objects.find((o) => o.id === id);
      const points = owner ? gripPoints(owner) : null;
      if (!owner || !points) continue;
      if (owner.brep) {
        this.bend(owner, new Map(changes.map((c) => [c.index, c.point])));
        continue;
      }
      for (const c of changes) if (points[c.index]) points[c.index] = c.point;
      old.push(owner);
      next.push(withGripPoints(owner, points));
    }
    if (!old.length) return;
    const ids = new Map(old.map((o, i) => [o.id, next[i] as ModelObject]));
    this.setDoc((d) => ({ ...d, objects: d.objects.map((o) => ids.get(o.id) ?? o) }));
    this.tell();
    this.followHistory();
  }

  /** Solids being made again after their corners were moved: a command ends when they are done. */
  private mending: Promise<void> = Promise.resolve();
  private spoilt: unknown = null;
  /** Makes a solid again with some of its corners moved, and keeps the parts picked of it picked. */
  private bend(o: ModelObject, moved: ReadonlyMap<number, Vec3>): void {
    const part = this.parts.get(o.id);
    this.mending = this.mending
      .then(async () => {
        const { shapes, went } = await this.ui.busy('Making the solid again…', reshaped(o, moved, part, Math.max(this.doc.tolerance, 1e-6)));
        const [first, ...more] = shapes;
        if (!first || !this.doc.objects.some((x) => x.id === o.id)) return;
        const pieces = [{ ...o, brep: first }, ...more.map((brep) => ({ ...o, id: make(o.kind, o.layer, {}).id, brep }))];
        this.setDoc((d) => ({ ...d, objects: d.objects.flatMap((x) => (x.id === o.id ? pieces : [x])), history: pruneHistory(d.objects, historyAfterReplace(d.history, [o], pieces)) }));
        this.lastMade = pieces.map((x) => x.id);
        this.madeNow.push(...this.lastMade);
        const again = new Map(this.parts);
        if (part) again.set(o.id, partsAgain(o.brep as OcShape, part, went, first));
        this.ui.parts(again);
        // Control points picked by hand are numbered anew: they are found again where they went.
        const mine = [...this.grips].filter((key) => parseGrip(key).id === o.id);
        if (mine.length) {
          const vertices = partsAgain(o.brep as OcShape, { vertices: mine.map((key) => parseGrip(key).index) }, went, first).vertices ?? [];
          this.grips = new Set([...[...this.grips].filter((key) => parseGrip(key).id !== o.id), ...vertices.map((v) => gripKey(o.id, v))]);
          this.tell();
        }
      })
      .catch((error: unknown) => {
        this.spoilt = error;
      });
  }
  /** Waits until solids whose parts were moved are made again; says why when one could not be. */
  async mended(): Promise<void> {
    await this.mending;
    const why = this.spoilt;
    this.spoilt = null;
    if (why) throw why;
  }

  /** Whether parts picked beforehand answer the question now asked: yes, unless the typed line names parts itself ("all", "0,3"). An Enter waiting there is used up. */
  private takesPicked(): boolean {
    const word = this.queue[0];
    if (word !== undefined && isEnter(word)) this.queue.shift();
    return word === undefined || isEnter(word) || /^-?[\d.]+$/.test(word);
  }
  /** Lets go of the parts picked of one object. */
  private letGo(id: string): void {
    this.ui.parts(new Map([...this.parts].filter(([key]) => key !== id)));
  }

  /** Takes picked control points out of the objects they belong to, where that can be done. */
  private dropGrips(grips: readonly ModelObject[]): void {
    const byOwner = new Map<string, number[]>();
    for (const g of grips) {
      const { id, index } = parseGrip(g.id.slice(GRIP.length));
      byOwner.set(id, [...(byOwner.get(id) ?? []), index]);
    }
    const changed = new Map<string, ModelObject>();
    for (const [id, indices] of byOwner) {
      const owner = this.doc.objects.find((o) => o.id === id);
      const without = owner ? withoutGrips(owner, indices) : null;
      if (owner && without) changed.set(id, without);
      else if (owner) this.say(`Control points cannot be taken out of ${owner.name || KIND_NAMES[owner.kind].toLowerCase()} one by one.`);
    }
    if (changed.size) this.setDoc((d) => ({ ...d, objects: d.objects.map((o) => changed.get(o.id) ?? o) }));
    this.grips = new Set([...this.grips].filter((key) => !byOwner.has(parseGrip(key).id)));
    this.tell();
  }

  /* ---------------------------------------------------------- questions -- */

  /**
   * What the next point is held to besides what its question says, for this one point: a line through
   * the point before (Tab) or straight up from a point (Ctrl and a click), or steps of an angle from
   * the point before ("<45").
   */
  hold: { readonly along?: { readonly origin: Vec3; readonly direction: Vec3 }; readonly angle?: number; readonly snaps?: readonly string[] } | null = null;
  holdTo(hold: Session['hold']): void {
    this.hold = hold;
    this.tell();
  }
  /** Where the pointer is in a view while the person types: a distance typed by hand goes that way. */
  aimed: Vec3 | null = null;
  /** A word was used without answering the question ("<45"). */
  private wordUsed = false;

  private finishAsk(): void {
    if (this.askedAt) this.asked += Date.now() - this.askedAt;
    this.askedAt = 0;
    this.ask = null;
    this.hold = null;
    this.reject = null;
  }

  private request<T>(a: Omit<Ask, 'resolve'>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const full = {
        ...a,
        resolve: (v: T) => {
          this.finishAsk();
          this.tell();
          resolve(v);
        },
      } as unknown as Ask;
      this.ask = full;
      this.askedAt = Date.now();
      this.reject = reject;
      this.tell();
      this.pump();
    });
  }

  private pumping = false;

  /**
   * Feeds the question the next word waiting from the typed line or macro.  A word that is
   * taken (the question is answered, or one more thing is picked) is followed by the next; a
   * word that is refused ends the feeding, so the person can answer instead.
   */
  private pump(): void {
    if (this.pumping || !this.ask || !this.queue.length) return;
    if (this.paused) {
      // The question left to the person is still open; or, after MultiPause, the person has not yet ended with Enter.
      if (this.ask === this.paused.ask) return;
      if (this.paused.multi && !this.paused.ended) {
        this.paused = { ...this.paused, ask: this.ask };
        return;
      }
      this.paused = null;
    }
    this.pumping = true;
    queueMicrotask(() => {
      this.pumping = false;
      const before = this.ask;
      if (!before || !this.queue.length) return;
      const word = this.queue.shift() as string;
      // Pause leaves this question to the person; MultiPause leaves it for as often as it is asked.
      if (/^_?(multi)?pause$/i.test(word)) {
        this.paused = { ask: before, multi: /multi/i.test(word) };
        this.tell();
        return;
      }
      // EnterEnd answers this question and every one after it with Enter, as far as the command lets it.
      if (/^_?enterend$/i.test(word)) {
        this.queue.unshift(word);
        this.submit('');
        if (this.ask === before) {
          this.queue = [];
          this.tell();
        } else this.pump();
        return;
      }
      this.wordUsed = false;
      if (this.passedOver(before, word)) return this.pump();
      this.submit(isEnter(word) ? '' : word);
      if (this.ask === before && !this.wordUsed) {
        this.queue = [];
        this.tell();
      } else this.pump();
    });
  }

  /**
   * An option of Rhino's own macros (`_Simplify=_None`) that the command does not have here: it is told and passed
   * over, so that the macro goes on.  Without the underscore a word that fits nothing is a mistake, and stops the line.
   */
  private passedOver(a: Ask, word: string): boolean {
    const m = /^_([A-Za-z]\w*)=_?(\S+)$/.exec(word);
    if (!m || a.kind === 'text') return false;
    const own = a.kind === 'choice' ? a.choices : 'options' in a ? a.options : undefined;
    if (optionOf(own, `${m[1]}=${m[2]}`)) return false;
    const same = RHINO_OPTIONS[`${m[1]}=${m[2]}`.toLowerCase()];
    if (same && own?.includes(same)) {
      this.queue.unshift(same);
      return true;
    }
    this.say(`(${this.active ?? 'This'} has no option ${m[1]} here: ${m[1]}=${m[2]} is passed over.)`);
    return true;
  }

  /** A script the script editor hands to RunPythonScript, which takes it. */
  pendingScript: string | null = null;
  /** Files handed to the next command that asks for one (the files panel). */
  handed: File[] = [];
  /** Work of so many seconds without a question is told of when it ends. */
  longWork = 5;
  /** Set when Esc is pressed: a command that is busy without asking anything looks at it to know when to stop. */
  private halted = false;

  /** Stops the command that is running (Esc). */
  cancel(): void {
    this.halted = true;
    this.queue = [];
    const reject = this.reject;
    this.finishAsk();
    this.tell();
    if (reject) reject(new Cancelled('Cancelled.'));
  }

  /** A point clicked in a view, when one is wanted. */
  givePoint(p: Vec3): boolean {
    if (this.ask?.kind !== 'point') return false;
    this.ask.resolve(p);
    return true;
  }

  /** The question's picked list, changed in place of the old one. */
  private repick(next: Ask): void {
    this.ask = next;
    this.tell();
  }

  /**
   * A click on an object (or on nothing) in a view.  While a command asks for objects, edges or
   * faces it answers the question; otherwise it changes the selection.
   */
  giveObject(id: string | null, hit: { point?: Vec3; face?: number | null; edge?: number | null } = {}, keys: { shift?: boolean; ctrl?: boolean } = {}): void {
    const a = this.ask;
    const obj = id ? (this.doc.objects.find((o) => o.id === id) ?? null) : null;
    if (a?.kind === 'pick') {
      if (obj && this.pickable(obj) && a.kinds.includes(obj.kind) && hit.point) a.resolve({ object: obj, point: hit.point });
      return;
    }
    if (a?.kind === 'edges') {
      if (!obj?.brep || !this.pickable(obj) || hit.edge === undefined || hit.edge === null) return;
      if (a.target && a.target !== obj.id) return;
      const edge = hit.edge;
      const picked = a.picked.includes(edge) ? a.picked.filter((n) => n !== edge) : [...a.picked, edge];
      this.repick({ ...a, target: obj.id, picked });
      return;
    }
    if (a?.kind === 'faces') {
      if (!obj || obj.id !== a.target || hit.face === undefined || hit.face === null) return;
      const face = hit.face;
      const picked = a.picked.includes(face) ? a.picked.filter((n) => n !== face) : [...a.picked, face];
      this.repick({ ...a, picked });
      return;
    }
    if (a?.kind === 'objects') {
      if (!obj || !this.pickable(obj) || !a.kinds.includes(obj.kind)) return;
      const members = (a.apart ? [obj.id] : this.withGroups([obj.id])).filter((m) => a.kinds.includes((this.doc.objects.find((o) => o.id === m) as ModelObject).kind));
      const has = a.picked.includes(obj.id);
      const picked = (has ? a.picked.filter((p) => !members.includes(p)) : [...new Set([...a.picked, ...members])]).slice(0, Number.isFinite(a.max) ? a.max : undefined);
      this.selected = new Set(picked);
      this.repick({ ...a, picked });
      if (picked.length >= a.max) a.resolve(this.inOrder(picked));
      return;
    }
    if (a) return;
    if (!obj || !this.pickable(obj)) {
      if (!keys.shift && !keys.ctrl) this.select([]);
      return;
    }
    if (keys.ctrl) {
      const drop = new Set(this.withGroups([obj.id]));
      this.selected = new Set([...this.selected].filter((s) => !drop.has(s)));
      this.tell();
    } else this.select([obj.id], keys.shift ? 'add' : 'set');
  }

  /** Of what lies under a click, the likeliest first, what it could mean now: things of one group count as one. */
  choicesOf(ids: readonly string[]): string[] {
    const a = this.ask;
    const groups = new Set<string>();
    return ids.filter((id) => {
      const o = this.doc.objects.find((x) => x.id === id);
      if (!o || !this.pickable(o) || (a?.kind === 'objects' && !a.kinds.includes(o.kind)) || (a && a.kind !== 'objects')) return false;
      if (!o.group) return true;
      if (groups.has(o.group)) return false;
      groups.add(o.group);
      return true;
    });
  }

  /** Objects caught in a selection window. */
  giveBox(ids: readonly string[], add: boolean): void {
    const a = this.ask;
    const usable = ids.filter((id) => {
      const o = this.doc.objects.find((x) => x.id === id);
      return o && this.pickable(o) && (a?.kind !== 'objects' || a.kinds.includes(o.kind));
    });
    if (a?.kind === 'objects') {
      const picked = [...new Set([...a.picked, ...(a.apart ? usable : this.withGroups(usable))])].slice(0, Number.isFinite(a.max) ? a.max : undefined);
      this.selected = new Set(picked);
      this.repick({ ...a, picked });
      if (picked.length >= a.max) a.resolve(this.inOrder(picked));
      return;
    }
    if (a) return;
    this.select(usable, add ? 'add' : 'set');
  }

  /** Enter in the command line: a command when none runs, otherwise an answer. */
  submit(text: string) {
    // After MultiPause, an Enter of the person's that a question takes ends the pause: the words that waited go on.
    const held = this.paused?.multi && !text.trim() ? this.ask : null;
    this.answer(text);
    if (held && this.ask !== held && this.paused) this.paused = { ...this.paused, ended: true };
  }

  private answer(text: string) {
    const a = this.ask;
    const t = text.trim();
    if (!a) {
      if (this.active) return;
      if (t) void this.runLine(t);
      else if (this.lastCommand) void this.run(this.lastCommand);
      return;
    }
    if (a.kind === 'point') {
      if (!t) {
        if (a.optional) a.resolve(null);
        return;
      }
      const option = optionOf(a.options, t);
      if (option) return a.resolve(option);
      const cp = this.host.view.cplane();
      // The name of a snap: only that one counts, for this one point.
      const snap = ONCE[t.toLowerCase()];
      if (snap) {
        this.wordUsed = true;
        this.holdTo({ ...(this.hold ?? {}), snaps: snap === 'none' ? [] : [snap] });
        return this.say(snap === 'none' ? 'No object snap for this point.' : `Only ${t.toLowerCase()} is caught for this point.`);
      }
      const byWay = WAYS.find((w) => w.toLowerCase() === t.toLowerCase());
      if (byWay && !a.along) {
        this.wordUsed = true;
        void this.byWayOf(byWay, a);
        return;
      }
      // "<45": the point lies at a multiple of that angle from the point before, wherever the pointer goes.
      const turn = /^<\s*(-?\d+(?:\.\d+)?)$/.exec(t);
      if (turn && a.from && !a.along) {
        const angle = Math.abs(Number(turn[1])) || 90;
        this.wordUsed = true;
        this.holdTo({ angle });
        return this.say(`The next point lies at a multiple of ${angle}° from the last one: click it, or type how far.`);
      }
      // A bare number is a distance from the point before: towards the pointer when it is typed by hand, else along the construction plane's x ("Circle 0,0,0 5").
      const start = this.hold?.along?.origin ?? a.from;
      const far = start && !t.includes(',') ? typedNumber(t, this.doc.units) : null;
      // A radius is the same whichever way it points, and is measured in the plane of the circle: the pointer has no say in it.
      const off = this.aimed && a.from && !/\bradius\b/i.test(a.prompt) ? sub(this.aimed, a.from) : null;
      const angled = this.hold?.angle ? add(scale(cp.x, Math.cos((this.hold.angle * Math.PI) / 180)), scale(cp.y, Math.sin((this.hold.angle * Math.PI) / 180))) : cp.x;
      const way = a.along ?? this.hold?.along?.direction ?? (off && length(off) > 1e-12 ? unit(off) : angled);
      const p = far !== null && start ? add(start, scale(unit(way), far)) : parsePointIn(t, this.lastPoint, cp, this.doc.units);
      if (!p)
        return this.say(
          'Type a point as x,y,z (or @dx,dy from the last point, @r<angle, w for world coordinates, or a distance from the point before). Mid, End, Cen, Int and the other snaps count for this one point; Between, From, AlongLine, AlongParallel, OnCrv, OnSrf and Percent find it by way of others.',
        );
      a.resolve(p);
    } else if (a.kind === 'number') {
      const option = optionOf(a.options, t);
      if (option) return a.resolve(option);
      const n = t ? (typedNumber(t, this.doc.units) ?? Number.NaN) : a.value;
      if (!Number.isFinite(n)) return this.say('Type a number: 12.5, a sum such as 2*(3+4) or 1/3, or a length with its unit such as 25mm or 3in.');
      if ((a.min !== undefined && n < a.min) || (a.max !== undefined && n > a.max)) return this.say(`Between ${a.min ?? '−∞'} and ${a.max ?? '∞'}, please.`);
      a.resolve(n);
    } else if (a.kind === 'choice') {
      const word = t.toLowerCase();
      const set = /=/.test(t) ? optionOf(a.choices, t) : undefined;
      if (set) return a.resolve(set);
      // Of numbered ones (1:Top) the name alone will do, when only one has it.
      const named = a.choices.filter((x) => /^\d+:/.test(x) && x.toLowerCase().replace(/^\d+:/, '').startsWith(word));
      const c = t ? (a.choices.find((x) => x.toLowerCase() === word) ?? a.choices.find((x) => x.toLowerCase().startsWith(word)) ?? (named.length === 1 ? named[0] : undefined)) : a.value;
      if (!c) return this.say(`One of: ${a.choices.join(', ')}.`);
      a.resolve(c);
    } else if (a.kind === 'text') a.resolve(t || (text === '' ? a.value : t));
    else if (a.kind === 'pick') {
      if (!t) {
        if (a.optional) a.resolve(null);
        else this.say('Click the object.');
        return;
      }
      // Typed: an object's name or "last", then where on it as a point after a semicolon ("last;5,0,0").
      const [who, where] = t.split(';');
      const found = this.named((who ?? '').trim(), a.kinds)[0];
      const by = found ? null : this.selecting(t);
      if (by) {
        this.wordUsed = true;
        void this.bySelecting(by, a);
        return;
      }
      if (!found) return this.say(`Nothing to pick called "${who}".`);
      const at = where ? parsePointIn(where, this.lastPoint, this.host.view.cplane()) : (snapPointsOf(found)[0]?.at ?? null);
      if (!at) return this.say('Give the point on it after a semicolon: name;x,y,z.');
      a.resolve({ object: found, point: at });
    } else if (a.kind === 'edges') {
      // Typed: the numbers alone, for the solid that is selected or was made last; or an object and its edges, "#2;0,3".
      const [who, list] = t.includes(';') ? [t.slice(0, t.indexOf(';')).trim(), t.slice(t.indexOf(';') + 1).trim()] : [null, t];
      const told = who === null ? null : (this.named(who, ['brep'])[0] ?? null);
      if (who !== null && !told) return this.say(`Nothing with edges is called "${who}".`);
      const target = told
        ? told
        : a.target
          ? (this.doc.objects.find((o) => o.id === a.target) ?? null)
          : (this.selection().find((o) => o.kind === 'brep') ?? this.doc.objects.filter((o) => this.lastMade.includes(o.id)).find((o) => o.kind === 'brep') ?? null);
      if (list.toLowerCase() === 'all') {
        if (!target) return this.say('Click an edge of the object first, then type all.');
        return a.resolve({ object: target, edges: [] });
      }
      if (t) {
        const typed = list
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 0);
        if (!target) return this.say('Click an edge of the object first.');
        if (typed.length) return a.resolve({ object: target, edges: [...new Set([...a.picked, ...typed])] });
        return this.say('Type edge numbers such as 0,3,5, or all.');
      }
      if (!target || !a.picked.length) return this.say('Click the edges first (or type all).');
      a.resolve({ object: target, edges: [...a.picked] });
    } else if (a.kind === 'faces') {
      if (t) {
        const typed = t
          .split(/[\s,]+/)
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 0);
        if (!typed.length) return this.say('Type face numbers such as 0,2, or click the faces.');
        return a.resolve([...new Set([...a.picked, ...typed])]);
      }
      a.resolve([...a.picked]);
    } else if (a.kind === 'objects') {
      if (t) {
        const word = a.options?.find((o) => o.toLowerCase() === t.toLowerCase() || o.toLowerCase().startsWith(`${t.toLowerCase()}=`)) ?? (/=/.test(t) ? optionOf(a.options, t) : undefined);
        if (word) return a.resolve(/=/.test(t) ? word : nameOf(word));
        const found = this.named(t, a.kinds);
        const by = found.length ? null : this.selecting(t);
        if (by) {
          this.wordUsed = true;
          void this.bySelecting(by, a);
          return;
        }
        if (!found.length) return this.say(`Nothing to pick called "${t}". Click objects, or type a name, "last", "sel" or "all", or a command that selects (SelCrv).`);
        const picked = [...new Set([...a.picked, ...found.map((o) => o.id)])].slice(0, Number.isFinite(a.max) ? a.max : undefined);
        this.selected = new Set(picked);
        this.repick({ ...a, picked });
        if (picked.length >= a.max) a.resolve(this.inOrder(picked));
        return;
      }
      if (a.picked.length < a.min) return this.say(`Pick ${a.min - a.picked.length} more.`);
      a.resolve(this.inOrder(a.picked));
    }
  }

  /** A command that selects, typed where objects are asked for: its whole name, with or without what Rhino's macros put before it. */
  private selecting(word: string): string | null {
    const name = word.replace(/^[_'!-]+/, '');
    return /^(sel|invert$|lasso$)/i.test(name) ? (this.commandNamed(name)?.name ?? null) : null;
  }
  /** Runs one while the question waits: what is selected after it is what is picked. */
  private async bySelecting(name: string, a: Extract<Ask, { kind: 'objects' | 'pick' }>): Promise<void> {
    const reject = this.reject;
    const had = a.kind === 'objects' ? a.picked : [];
    this.ask = null;
    this.selected = new Set(had);
    try {
      await this.run(name, true);
    } catch (error) {
      if (error instanceof Cancelled) return reject?.(error);
      this.say(error instanceof Error ? error.message : String(error));
    }
    const now = this.selection()
      .filter((o) => a.kinds.includes(o.kind))
      .map((o) => o.id);
    this.reject = reject;
    if (a.kind === 'pick') {
      const one = this.doc.objects.find((o) => now.includes(o.id));
      const at = one ? snapPointsOf(one)[0]?.at : undefined;
      if (one && at) return a.resolve({ object: one, point: at });
      this.say('Nothing of the kind asked for was selected.');
      this.repick(a);
      return this.pump();
    }
    const kept = had.filter((id) => now.includes(id));
    const picked = [...kept, ...now.filter((id) => !kept.includes(id))].slice(0, Number.isFinite(a.max) ? a.max : undefined);
    if (!picked.length && !/none$/i.test(name)) this.say('Nothing of the kind asked for was selected.');
    this.selected = new Set(picked);
    this.repick({ ...a, picked });
    if (picked.length >= a.max) return a.resolve(this.inOrder(picked));
    this.pump();
  }

  /**
   * A point found by way of others, typed while one is asked for: the question waits while the others are
   * picked, and is then answered, or stands again with the pointer held to what they gave.
   */
  private async byWayOf(word: (typeof WAYS)[number], a: Extract<Ask, { kind: 'point' }>): Promise<void> {
    const reject = this.reject;
    const point = (prompt: string, from: Vec3 | null = null) => this.askPoint<never>(prompt, undefined, { from }) as Promise<Vec3>;
    /** The question asked again, from another point or with the pointer held. */
    const again = (from: Vec3 | null, hold: Session['hold']) => {
      this.ask = { ...a, from };
      this.reject = reject;
      this.hold = hold;
      this.tell();
      this.pump();
    };
    try {
      if (word === 'Between') {
        const p = await point('Between: first point');
        const q = await point('Between: second point', p);
        return a.resolve(scale(add(p, q), 0.5));
      }
      if (word === 'From') return again(await point('From: the point to measure from'), null);
      if (word === 'AlongLine' || word === 'AlongParallel') {
        const p = await point(`${word}: start of the line`);
        const q = await point(`${word}: end of the line`, p);
        if (length(sub(q, p)) < 1e-12) throw new Error('The two points of the line are one.');
        const origin = word === 'AlongLine' ? p : (a.from ?? p);
        return again(a.from, { along: { origin, direction: unit(sub(q, p)) } });
      }
      const hit = await this.ui.pickOn(word === 'OnSrf' ? 'OnSrf: the surface, polysurface or mesh' : `${word}: the curve`, word === 'OnSrf' ? ['surface', 'brep', 'mesh', 'subd'] : ['curve']);
      if (!hit) return again(a.from, null);
      const c = hit.object.curve;
      if (word === 'Percent' && c) {
        const whole = curveLength(c);
        const t = closestParam(c, hit.point);
        // Counted from the end nearer to where the curve was clicked.
        const fromEnd = curveLength(c, curveDomain(c)[0], t) > whole / 2;
        const percent = await this.ui.number('Percent of its length, from the end nearer the click', 50, { min: 0, max: 100 });
        const s = (whole * percent) / 100;
        return a.resolve(curvePoint(c, paramAtLength(c, fromEnd ? whole - s : s)));
      }
      const p = await point(`${word}: a point near it`, a.from);
      return a.resolve(c ? curvePoint(c, refineClosest(c, p, closestParam(c, p))) : normalNear(hit.object, p).point);
    } catch (error) {
      if (error instanceof Cancelled) return reject?.(error);
      this.say(error instanceof Error ? error.message : String(error));
      again(a.from, null);
    }
  }

  /** Objects by id, in the order they were picked. */
  private inOrder(ids: readonly string[]): ModelObject[] {
    const byId = new Map(this.doc.objects.map((o) => [o.id, o]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /** Objects by a typed word: a name, "last" (the newest made), "all", or an id. */
  /** Whether a typed word stands for objects: all, last, prev, #3, or the name of one. */
  private namesObjects(word: string | undefined, kinds: readonly string[]): boolean {
    if (word === undefined) return false;
    return /^(all|last|prev|sel|#-?\d+)$/i.test(word) || this.named(word, kinds).length > 0;
  }

  private named(word: string, kinds: readonly string[]): ModelObject[] {
    const pool = this.doc.objects.filter((o) => kinds.includes(o.kind) && this.pickable(o));
    const w = word.toLowerCase();
    if (w === 'all') return pool;
    if (w === 'last') return pool.filter((o) => this.lastMade.includes(o.id));
    if (w === 'prev' || w === 'sel') return pool.filter((o) => this.before.includes(o.id));
    // #3 is the third object in the model, #-1 the newest: handy in macros, where nothing has a name yet.
    const nth = /^#(-?\d+)$/.exec(w);
    if (nth) {
      const n = Number(nth[1]);
      const o = n > 0 ? this.doc.objects[n - 1] : this.doc.objects[this.doc.objects.length + n];
      return o && pool.includes(o) ? [o] : [];
    }
    const byName = pool.filter((o) => o.name.toLowerCase() === w);
    return byName.length ? byName : pool.filter((o) => o.id === word);
  }

  /* ----------------------------------------------------------- commands -- */

  readonly ui: CommandUI = {
    point: (prompt, o) => this.askPoint<never>(prompt, undefined, o) as Promise<Vec3 | null>,
    pointOr: <T extends string>(prompt: string, options: readonly T[], o?: PointAsk) => this.askPoint<T>(prompt, options, o),
    numberOr: <T extends string>(prompt: string, value: number, options: readonly T[], o?: { min?: number; max?: number }) =>
      this.request<number | T>({ kind: 'number', prompt, value, options, ...(o?.min !== undefined ? { min: o.min } : {}), ...(o?.max !== undefined ? { max: o.max } : {}) } as Omit<Ask, 'resolve'>),
    number: (prompt, value, o) =>
      this.request<number>({ kind: 'number', prompt, value, ...(o?.min !== undefined ? { min: o.min } : {}), ...(o?.max !== undefined ? { max: o.max } : {}) } as Omit<Ask, 'resolve'>),
    choice: <T extends string>(prompt: string, choices: readonly T[], value: T) => this.request<T>({ kind: 'choice', prompt, choices, value } as Omit<Ask, 'resolve'>),
    text: (prompt, value) => this.request<string>({ kind: 'text', prompt, value } as Omit<Ask, 'resolve'>),
    objects: async (prompt, kinds, o) => {
      const min = o?.min ?? 1;
      const max = o?.max ?? Number.POSITIVE_INFINITY;
      const chosen = this.doc.objects.filter((x) => this.selected.has(x.id) && kinds.includes(x.kind) && this.pickable(x));
      // Control points picked beforehand go to the command as points of their own, and stay picked.
      const grips = kinds.includes('point') && !o?.apart && !this.namesObjects(this.queue[0], kinds) ? this.gripObjects() : [];
      // One object asked for, and parts of just one picked: that is the one meant, and its parts answer what is asked of it next.
      const owners = max === 1 && !chosen.length && !this.namesObjects(this.queue[0], kinds) ? this.pickedParts().filter((p) => kinds.includes(p.object.kind)) : [];
      const pre = owners.length === 1 ? owners.map((p) => p.object) : [...chosen, ...grips];
      // What was selected is used once: the next question starts with nothing picked.
      if (this.selected.size) this.before = [...this.selected];
      this.selected = new Set();
      // A selection made beforehand answers the question; an empty one does not, even when none is needed.
      // Objects named on the typed line win over the selection.
      if (pre.length > 0 && pre.length >= min && pre.length <= max && !o?.apart && !this.namesObjects(this.queue[0], kinds)) {
        this.tell();
        return pre;
      }
      let picked: ModelObject[] | string = [];
      let sofar: readonly string[] = [];
      for (;;) {
        const state = o?.state?.();
        picked = await this.request<ModelObject[] | string>({
          kind: 'objects',
          prompt: state ? `${prompt} (${state})` : prompt,
          kinds,
          min,
          max,
          picked: sofar,
          ...(o?.apart ? { apart: true } : {}),
          ...(o?.words?.length ? { options: o.words } : {}),
        } as Omit<Ask, 'resolve'>);
        if (typeof picked !== 'string') break;
        // A word: done, and the picking goes on where it was.
        sofar = [...this.selected];
        if (await o?.said?.(picked)) {
          picked = this.inOrder(sofar);
          break;
        }
        this.selected = new Set(sofar);
      }
      this.selected = new Set();
      this.tell();
      return picked;
    },
    pickOn: (prompt, kinds, o) => this.request({ kind: 'pick', prompt, kinds, optional: Boolean(o?.optional) } as Omit<Ask, 'resolve'>),
    edges: async (prompt) => {
      // A single solid or polysurface already selected is the one whose edges are clicked.
      const pre = this.doc.objects.filter((x) => this.selected.has(x.id) && x.kind === 'brep');
      if (this.selected.size) this.before = [...this.selected];
      this.selected = new Set();
      // Edges picked beforehand are the ones meant.
      const rims = this.pickedParts().filter((p) => p.object.brep && p.part.rims?.length);
      const [only] = rims;
      if (rims.length === 1 && only && this.takesPicked()) {
        const edges = [...(only.part.rims ?? [])];
        this.letGo(only.object.id);
        return { object: only.object, edges };
      }
      return this.request({ kind: 'edges', prompt, target: pre.length === 1 ? (pre[0] as ModelObject).id : null, picked: [] } as Omit<Ask, 'resolve'>);
    },
    faces: async (prompt, object) => {
      const own = this.parts.get(object.id)?.faces;
      if (own?.length && this.takesPicked()) {
        const faces = [...own];
        this.letGo(object.id);
        return faces;
      }
      return this.request({ kind: 'faces', prompt, target: object.id, picked: [] } as Omit<Ask, 'resolve'>);
    },
    viewDirection: () => this.host.viewDirection(),
    modelSize: () => {
      const b = boundsOf(this.doc.objects);
      return b ? Math.max(100, 4 * Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])) : 100;
    },
    add: (given) => {
      // A copy of a control point is a point of its own.
      const objects = given.filter((o) => !isGripObject(o));
      if (!objects.length) return;
      this.setDoc((d) => ({ ...d, objects: [...d.objects, ...objects.map((o) => (o.layer ? o : { ...o, layer: d.layer }))] }));
      this.lastMade = objects.map((o) => o.id);
      this.madeNow.push(...this.lastMade);
      if (this.flags.checknew) void this.checkNew(objects);
      // As in Rhino, what a command makes is not selected; SelLast picks it.
      this.tell();
    },
    replace: (oldAll, nextAll) => {
      // Control points that were moved go back into the objects they belong to.
      if (oldAll.some(isGripObject) || nextAll.some(isGripObject)) this.putGrips(nextAll.filter(isGripObject));
      // What is lent from another model is never changed.
      const lent = oldAll.filter((o) => o.ref && !isGripObject(o));
      if (lent.length)
        this.say(
          `${lent.length} object${lent.length === 1 ? ' is' : 's are'} lent from another model and stay${lent.length === 1 ? 's' : ''} as ${lent.length === 1 ? 'it is' : 'they are'} (Worksession).`,
        );
      const lentIds = new Set(lent.map((o) => o.id));
      const old = oldAll.filter((o) => !isGripObject(o) && !o.ref);
      const next = nextAll.filter((o) => !isGripObject(o) && !lentIds.has(o.id));
      if (!old.length && !next.length) return;
      const ids = new Set(old.map((o) => o.id));
      // Objects changed while selected (in the panels, by the gumball) stay selected.
      const wasSelected = old.some((o) => this.selected.has(o.id));
      this.setDoc((d) => {
        const kept = d.objects.filter((o) => !ids.has(o.id));
        // Replacements take the place of the first object replaced.
        const at = d.objects.findIndex((o) => ids.has(o.id));
        const objects = [...kept];
        objects.splice(at < 0 ? objects.length : Math.min(at, objects.length), 0, ...next);
        const history = pruneHistory(objects, historyAfterReplace(d.history, old, next));
        return { ...d, objects, history };
      });
      this.lastMade = next.map((o) => o.id);
      this.madeNow.push(...this.lastMade);
      this.selected = wasSelected ? new Set(next.map((o) => o.id)) : new Set([...this.selected].filter((id) => !ids.has(id)));
      this.tell();
    },
    remove: (given) => {
      if (given.some(isGripObject)) this.dropGrips(given.filter(isGripObject));
      // What is lent from another model is not this model's to delete.
      const lent = given.filter((o) => o.ref && !isGripObject(o));
      if (lent.length)
        this.say(`${lent.length} object${lent.length === 1 ? ' is' : 's are'} lent from another model and stay${lent.length === 1 ? 's' : ''} (Worksession Detach takes a lent model away).`);
      const objects = given.filter((o) => !isGripObject(o) && !o.ref);
      if (!objects.length) return;
      const ids = new Set(objects.map((o) => o.id));
      this.setDoc((d) => {
        const left = d.objects.filter((o) => !ids.has(o.id));
        return { ...d, objects: left, history: pruneHistory(left, d.history) };
      });
      this.selected = new Set([...this.selected].filter((id) => !ids.has(id)));
      this.tell();
    },
    message: (text) => {
      if (!this.hushed) this.say(text);
    },
    hush: (on) => {
      this.hushed = on;
    },
    history: (clear = false) => {
      const lines = this.log;
      if (clear) {
        this.log = [];
        this.tell();
      }
      return lines;
    },
    running: () => this.nested,
    computer: () => this.host.computer ?? null,
    reach: () => reachOf(this),
    layer: () => this.doc.layer,
    busy: async (label, job) => {
      this.busy = label;
      this.tell();
      try {
        return await job;
      } finally {
        this.busy = null;
        this.tell();
      }
    },
    save: (name, data, mime) => this.saveOut(name, data, mime),
    setDisplay: (m) => this.host.view.setDisplay(m as DisplayMode),
    zoomExtents: () => this.host.view.zoom(null, 'all'),
    maximise: (v) => this.host.view.maximise(v),
    undo: () => this.undo(),
    redo: () => this.redo(),
    select: (ids) => this.select(ids),
    selection: () => this.selection(),
    all: () => [...this.doc.objects],
    setPoints: (on) => this.setFlag('points', on),
    grips: (keys, how = 'set') => {
      if (keys) {
        const next = new Set(how === 'set' ? [] : this.grips);
        for (const key of keys) {
          if (how === 'toggle' && next.has(key)) next.delete(key);
          else next.add(key);
        }
        this.grips = next;
        this.tell();
      }
      return [...this.grips];
    },
    pointsFor: (ids) => {
      if (ids) {
        this.pointsFor = new Set(ids);
        this.tell();
      }
      return [...this.pointsFor];
    },
    hiddenGrips: (keys) => {
      if (keys) {
        this.hiddenGrips = new Set(keys);
        this.grips = new Set([...this.grips].filter((key) => !this.hiddenGrips.has(key)));
        this.tell();
      }
      return [...this.hiddenGrips];
    },
    parts: (next) => {
      if (next) {
        this.parts = new Map([...next].filter(([, p]) => anyPart(p)));
        this.tell();
      }
      return this.parts;
    },
    screenOf: (p) => this.host.view.screenOf(p),
    clearUndo: () => {
      const steps = this.undoStack.length + this.redoStack.length;
      this.undoStack = [];
      this.redoStack = [];
      this.tell();
      return steps;
    },
    lastCommand: () => this.lastCommand,
    usedCommands: () => this.used,
    usage: () => this.usage,
    leave: () => this.leave(),
    question: async (id, q) => {
      const first = q.choices[0] as string;
      // Nobody sits before the window while it is driven from outside.
      if (this.io || !this.host.question) return first;
      const kept = this.host.settings?.get().quiet;
      const quiet = (kept && typeof kept === 'object' ? kept : {}) as Readonly<Record<string, string>>;
      const before = quiet[id];
      if (before !== undefined && q.choices.includes(before)) return before;
      const { answer, quiet: hush } = await this.host.question(q);
      if (answer === null) throw new Cancelled('Cancelled.');
      if (hush) this.host.settings?.set({ ...this.host.settings.get(), quiet: { ...quiet, [id]: answer } });
      return answer;
    },
    past: () => this.undoStack,
    settings: () => this.host.settings ?? null,
    resetSwitches: () => this.resetSwitches(),
    python: (job, ctx) => {
      if (!this.host.python) throw new Error('Python is not at hand here.');
      return this.host.python(job, ctx);
    },
    typed: (back) => {
      if (back) {
        this.queue = [...back, ...this.queue];
        return [];
      }
      const rest = this.queue;
      this.queue = [];
      return rest;
    },
    // Counted as a command run by the command: its steps of Undo are made one when it ends.
    oneStep: () => void this.nestedRuns++,
    drawing: (how) => {
      const before = this.pace !== 'held';
      if (how !== undefined) this.setPace(how);
      return before;
    },
    hasCommand: (name) => Boolean(this.commandNamed(name)),
    cancelled: (error) => error instanceof Cancelled,
    scriptText: () => {
      const text = this.pendingScript;
      this.pendingScript = null;
      return text;
    },
    stopped: () => this.halted,
    wait: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    setMaterial: (objs, m: Material) => {
      const ids = new Set(objs.map((o) => o.id));
      this.setDoc((d) => ({ ...d, objects: d.objects.map((o) => (ids.has(o.id) ? { ...o, material: m } : o)) }));
    },
    picture: async () => {
      const view = this.host.view;
      const before = view.display();
      view.setDisplay('rendered');
      await new Promise((r) => setTimeout(r, 120));
      const blob = await view.picture(view.active(), 1920, 1080);
      view.setDisplay(before);
      if (!blob) return this.say('There is no view to take a picture of.');
      await this.saveOut(`${this.doc.title || 'render'}.png`, new Uint8Array(await blob.arrayBuffer()), 'image/png');
      this.say('Saved a 1920 × 1080 rendering of the view.');
    },
    cplane: () => this.host.view.cplane(),
    view: undefined as unknown as ViewControl,
    doc: () => this.doc,
    change: (edit, remember = true) => {
      const before = new Set(this.doc.objects.map((o) => o.id));
      this.setDoc(edit, remember);
      // Objects that came with the change count as made by the command ("last").
      const added = this.doc.objects.filter((o) => !before.has(o.id)).map((o) => o.id);
      if (added.length) {
        this.lastMade = added;
        this.madeNow.push(...added);
      }
    },
    record: (children, op, inputs, args = {}) => {
      if (!children.length || !inputs.length || !this.flags.history) return;
      const history: Record<string, HistoryMap[string]> = { ...this.doc.history };
      for (const c of children) history[c.id] = { op, inputs: inputs.map((i) => i.id), args };
      // Recording is part of the step that made the objects, not a step of its own.
      this.doc = { ...this.doc, history };
      this.tell();
      this.followHistory();
    },
    pickFile: async (accept) => this.handed.shift() ?? (this.io?.pickFile ? this.io.pickFile(accept) : this.host.pickFile(accept)),
    open: (what, detail) => this.host.open(what, detail),
    run: (line) => {
      this.nestedRuns++;
      return this.runLine(line, true);
    },
    last: () => this.doc.objects.filter((o) => this.lastMade.includes(o.id)),
    overlay: (key, looks) => {
      const next = new Map(this.overlays);
      if (looks?.length) next.set(key, looks);
      else next.delete(key);
      this.overlays = next;
      this.tell();
    },
    flag: (name) => Boolean(this.flags[name.toLowerCase()]),
    setFlag: (name, on) => this.setFlag(name, on),
    value: (name) => this.values[name.toLowerCase()] ?? 0,
    setValue: (name, v) => {
      this.values = { ...this.values, [name.toLowerCase()]: v };
      this.tell();
    },
    memo: <T>(key: string, value?: T) => {
      if (value !== undefined) {
        this.memos.set(key, value);
        this.tell();
      }
      return this.memos.get(key) as T | undefined;
    },
    filter: (kinds) => {
      if (kinds !== undefined) {
        this.kindFilter = kinds;
        this.tell();
      }
      return this.kindFilter;
    },
    clipboard: (objects) => {
      if (objects) this.kept = [...objects];
      return this.kept;
    },
    previous: () => this.before,
    inWindow: (a, b, crossing) => {
      const seen = this.host.view.inWindow(a, b, crossing);
      if (seen) return this.doc.objects.filter((o) => seen.includes(o.id) && this.pickable(o));
      // Without a window: by each object's box, as it lies over the construction plane.
      const pl = this.host.view.cplane();
      const [p, q] = [toPlane(pl, a), toPlane(pl, b)];
      const [x0, x1, y0, y1] = [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1])];
      return this.visible().filter((o) => {
        if (!this.pickable(o)) return false;
        const box = boundsOf([o]);
        if (!box) return false;
        const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => toPlane(pl, [k & 1 ? box.max[0] : box.min[0], k & 2 ? box.max[1] : box.min[1], k & 4 ? box.max[2] : box.min[2]]));
        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        const inside = Math.min(...xs) >= x0 && Math.max(...xs) <= x1 && Math.min(...ys) >= y0 && Math.max(...ys) <= y1;
        const touches = Math.max(...xs) >= x0 && Math.min(...xs) <= x1 && Math.max(...ys) >= y0 && Math.min(...ys) <= y1;
        return inside || (crossing && touches);
      });
    },
  };

  private askPoint<T extends string>(prompt: string, options: readonly T[] | undefined, o?: PointAsk): Promise<Vec3 | T | null> {
    const from = o?.from === undefined ? this.lastPoint : o.from;
    // Held to a line: whatever is picked is brought on to it.
    const way = o?.along && from ? unit(o.along) : null;
    const held = (p: Vec3): Vec3 => (way && from ? add(from, scale(way, dot(sub(p, from), way))) : p);
    return this.request<Vec3 | T | null>({
      kind: 'point',
      prompt,
      from,
      optional: Boolean(o?.optional),
      ...(options ? { options } : {}),
      ...(way ? { along: way } : {}),
      ...(o?.preview ? { preview: (p: Vec3) => o.preview?.(held(p)) ?? [] } : {}),
    } as Omit<Ask, 'resolve'>).then((given) => {
      const p = given && typeof given !== 'string' ? held(given) : given;
      if (p && typeof p !== 'string') {
        this.lastPoint = p;
        this.trail = [...this.trail, p].slice(-4);
      }
      return p;
    });
  }

  setFlag(name: string, on: boolean): void {
    const key = name.toLowerCase();
    if (Boolean(this.flags[key]) === on) return;
    this.flags = { ...this.flags, [key]: on };
    if (key === 'points') this.host.setPoints(on);
    this.tell();
  }

  /** Ids made or changed by the command running now. */
  private madeNow: string[] = [];
  /** How many command lines the running command has run itself. */
  private nestedRuns = 0;

  /** Surfaces just made that fold along a crease become polysurfaces of the smooth pieces between the creases. */
  private async cutCreases(before: Doc): Promise<void> {
    const old = new Set(before.objects.map((o) => o.id));
    const made = this.doc.objects.filter((o) => o.surface && !old.has(o.id) && !o.ref);
    let cut = 0;
    for (const o of made) {
      const pieces = splitAtCreases(o.surface as NurbsSurface);
      if (pieces.length < 2) continue;
      const brep = (await this.occt('fromSurfaces', { surfaces: pieces, solid: false })) as OcShape;
      const { surface: _, ...rest } = o;
      this.setDoc(
        (d) => ({ ...d, objects: d.objects.map((x) => (x.id === o.id ? { ...rest, kind: 'brep', brep } : x)), history: Object.fromEntries(Object.entries(d.history).filter(([id]) => id !== o.id)) }),
        false,
      );
      cut++;
    }
    if (cut) this.say(`${cut} surface${cut === 1 ? ' was' : 's were'} cut along ${cut === 1 ? 'its' : 'their'} creases and joined (CreaseSplitting).`);
  }

  /** Runs a command by name and waits for it to finish. */
  async run(name: string, nested = false): Promise<void> {
    const cmd = this.commandNamed(name);
    if (!cmd) {
      this.say(`Unknown command: ${name}`);
      this.lastError = `Unknown command: ${name}`;
      return;
    }
    this.nested++;
    if (!nested) {
      if (this.active) this.cancel();
      this.halted = false;
      this.active = cmd.name;
      this.turn++;
      // Repeat (and Enter, which is the same asked for by name) runs the command before it, not itself.
      if (cmd.name !== 'Repeat' && cmd.name !== 'Enter') this.lastCommand = cmd.name;
      this.used = [cmd.name, ...this.used.filter((n) => n !== cmd.name)].slice(0, 60);
      this.usage = { ...this.usage, [cmd.name]: (this.usage[cmd.name] ?? 0) + 1 };
      this.asked = 0;
      this.paused = null;
      this.trail = [];
      this.nestedRuns = 0;
      this.say(`Command: ${cmd.name}`);
    }
    // What this command makes is counted on its own, so that "last" means the same after a
    // command run by another command as after one typed.
    const outerMade = this.madeNow;
    this.madeNow = [];
    const depth = this.undoStack.length;
    const before = this.doc;
    const began = Date.now();
    // The view control is the window's, read each time so a new window is picked up.
    (this.ui as { view: ViewControl }).view = this.host.view;
    try {
      await cmd.run(this.ui);
      await this.mended();
      if (!nested) await this.drawnBySettings();
      if (this.flags.creasesplitting && !nested) await this.cutCreases(before);
    } catch (error) {
      if (nested) throw error;
      if (error instanceof Cancelled) this.say(`${cmd.name} cancelled.`);
      else this.say(`${cmd.name}: ${error instanceof Error ? error.message : String(error)}`);
      this.lastError = error instanceof Cancelled ? null : error instanceof Error ? error.message : String(error);
      this.queue = [];
    } finally {
      this.nested--;
      if (!nested) this.hushed = false;
      // "last" is everything the command made that is still there.
      const made = new Set(this.madeNow);
      if (made.size) this.lastMade = this.doc.objects.filter((o) => made.has(o.id)).map((o) => o.id);
      if (nested) this.madeNow = [...outerMade, ...this.madeNow];
      else {
        if (this.nestedRuns && this.undoStack.length > depth + 1) {
          // A command that ran other commands is still one step of Undo.
          this.undoStack.length = depth;
          if (this.undoStack[this.undoStack.length - 1] !== before) this.undoStack.push(before);
        }
        this.nestedRuns = 0;
        while (this.undoStack.length > 100) this.undoStack.shift();
        this.active = null;
        this.finishAsk();
        const seconds = (Date.now() - began - this.asked) / 1000;
        if (this.lastError) this.notice('problem', `${cmd.name}: ${this.lastError}`, seconds);
        else if (seconds >= this.longWork)
          this.notice('done', `${cmd.name} has ended, after ${seconds < 90 ? `${Number(seconds.toPrecision(2))} seconds` : `${Math.round(seconds / 60)} minutes`} of work.`, seconds);
        this.tell();
      }
    }
  }

  /** Has every shape drawn by the model's mesh settings, where they are not yet (or no longer) as those say. */
  private async drawnBySettings(): Promise<void> {
    const { meshing } = this.doc;
    const by = meshingKey(meshing);
    const stale = this.doc.objects.filter((o) => (o.brep && o.brep.mesh.by !== by) || (o.surface && o.drawn?.by !== by));
    if (!stale.length) return;
    const next = new Map<string, ModelObject>();
    for (const o of stale) {
      if (this.halted) break;
      if (o.surface) {
        const { drawn: _, ...plain } = o;
        next.set(o.id, by && meshing ? { ...plain, drawn: { by, grid: gridFor(o.surface, meshing) } } : plain);
      } else if (o.brep) {
        const mesh = by
          ? await this.ui.busy('Meshing…', this.occt<OcMesh>('drawn', { brep: o.brep.brep, settings: meshing }))
          : (await this.ui.busy('Meshing…', this.occt<OcShape>('mesh', { brep: o.brep.brep }))).mesh;
        next.set(o.id, { ...o, brep: { ...o.brep, mesh: by ? { ...mesh, by } : mesh } });
      }
    }
    // The shapes are what they were: this is no step of Undo of its own, and nothing made from them is made again.
    const was = new Map(stale.map((o) => [o, next.get(o.id) ?? o]));
    for (const [key, list] of this.seen)
      if (list.some((o) => was.has(o)))
        this.seen.set(
          key,
          list.map((o) => was.get(o) ?? o),
        );
    this.doc = { ...this.doc, objects: this.doc.objects.map((o) => was.get(o) ?? o) };
    this.tell();
  }

  /** What went wrong in the command that ran last, or null. */
  lastError: string | null = null;

  /** Runs a typed line: a command and, after it, answers to its questions ("Line 0,0,0 10,0,0"). */
  async runLine(line: string, nested = false): Promise<void> {
    const words = tokens(line);
    const first = (words[0] ?? '').replace(/^[_!\-']+/, '');
    if (!first) return;
    const alias = this.aliases[first.toLowerCase()];
    if (alias && !nested) {
      const expanded = tokens(alias);
      return this.runLine([...expanded, ...words.slice(1)].map((w) => (/\s/.test(w) ? `"${w}"` : w)).join(' '), nested);
    }
    const name = this.commandNamed(first) ? first : (this.find(first)[0]?.name ?? this.addedCommands().find((c) => c.name.toLowerCase().startsWith(first.toLowerCase()))?.name ?? first);
    if (!nested) this.lastError = null;
    // The rest of the line answers the command's questions; what was queued before waits behind it.
    this.queue = [...words.slice(1), ...(nested ? this.queue : [])];
    await this.run(name, nested);
    if (!nested) this.queue = [];
    // An EnterEnd ends the command it was typed for, not the one that ran it.
    else if (/^_?enterend$/i.test(this.queue[0] ?? '')) this.queue.shift();
  }

  /**
   * Runs lines one after another: a macro.  Lines starting with ; or // are remarks.  Stops at
   * the first line that fails.
   */
  async macro(text: string): Promise<boolean> {
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith(';') || line.startsWith('//')) continue;
      await this.runLine(line);
      await this.settled();
      if (this.lastError) return false;
    }
    return true;
  }

  /** Layers as commands change them. */
  setLayers(layers: readonly Layer[], current?: string): void {
    this.setDoc((d) => ({ ...d, layers, layer: current ?? (layers.some((l) => l.name === d.layer) ? d.layer : (layers[0]?.name ?? 'Default')) }));
  }
}
