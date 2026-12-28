/**
 * NURBS Studio's window: menus, the command line, the viewports, panels and the status bar,
 * drawn from a session (session.ts) that holds the model and runs the commands.  The window
 * passes the session what is typed and clicked, and lends it the views.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { attachWindow } from '../automation/desktop';
import { loadDocument, saveDocument } from '../lib/kv-store';
import { add, applyMatrix, type Matrix, multiply, rotation, scale, scaling, sub, translation, unit, type Vec3 } from '../lib/nurbs/core';
import { boundsOf, edgeLook, faceLook, KIND_NAMES, LINETYPES, type Look, lookOf, type Material, type ModelObject, ownMaterial, solidCorners, transformLook } from '../lib/nurbs/model';
import { invert, type Plane, planeMatrix, toPlane, WORLD_XY } from '../lib/nurbs/more';
import { occt } from '../lib/nurbs/occt';
import { shownPlaces } from '../lib/nurbs/places';
import {
  chooseWorkingFolder,
  copyText,
  isDesktop,
  keepWorkingFolder,
  openLink,
  openManual,
  pickFile,
  pickFiles,
  programFolder,
  readClipboardText,
  saveFile,
  startupFile,
  windowState,
  workingFolder,
} from '../platform';
import { chooseFolder, openLibrary } from '../platform/folders';
import { type Menu, MenuBar, type MenuItem } from '../ui/parts';
import { Segmented } from '../ui/shared';
import { attempt, notify } from '../ui/toast';
import { type DragMode, dragAlongPolygon, dragNormal, dragPoint, dragStrength, FOUR_PANES, type Frame, type Guide, type GumballAlignment, gumballFrame } from './aim';
import { COMMAND_BY_NAME, COMMANDS, findCommands } from './commands';
import { normalNear, transform } from './commands/kit';
import { alignCPlane, walked } from './commands/viewports';
import { PARTS } from './commands/window';
import { type DialogName, Dialogs, takePlugins } from './dialogs';
import { extrudedObjects, workParts } from './direct';
import { EXHIBITS } from './examples/exhibits';
import { setExchange } from './exchange';
import { EXPORT_FORMATS, exportAs, MESH_FORMATS, OPEN_TYPES, openInto, UNIT_MM } from './files';
import { type GraphLooks, GraphPane } from './GraphPane';
import { gripKey, gripPoints, parseGrip } from './grips';
import { type GumballPlace, ownFrame, pickPart, pickSolidPart, polygonWays } from './handles';
import { penFor } from './layout-draw';
import { type SideName, SidePanel } from './panels';
import { partFrame, partLooks, partsBox } from './parts';
import { PluginHost, type StoredPlugin } from './plugins';
import { runPythonScript } from './python';
import { renderSettings } from './render';
import { headlessHost, Session, START_FLAGS, validDoc } from './session';
import { DEFAULT_SETTINGS, KEPT_AS, loadSettings, loadUsage, type Settings, saveSettings, saveUsage } from './settings';
import { type ToolButton, type Toolbar, toolbarsFrom } from './toolbars';
import type { Ask, Command, CommandGroup, Host, ViewControl } from './types';
import { type Computer, DISPLAY_MODES, type Question } from './types';
import { type Analysis, type DisplayMode, type GumballHit, type Scene3D, type Snapping, VIEW_NAMES } from './view';
import { actionsFor, GumballNumber, Popup, type PopupMenuState, QuestionDialog, SelectionMenu, ToolbarStrip } from './window-parts';

export const GROUPS: readonly CommandGroup[] = ['Curve', 'Surface', 'Solid', 'Trim', 'SubD', 'Mesh', 'Transform', 'Drafting', 'Edit', 'Select', 'View', 'Analyze', 'Render', 'Tools', 'Plugins'];
const SNAPS = ['end', 'near', 'point', 'mid', 'cen', 'int', 'perp', 'tan', 'quad', 'knot', 'vertex', 'grid'] as const;
const SNAP_NAMES: Readonly<Record<(typeof SNAPS)[number], string>> = {
  end: 'End',
  mid: 'Mid',
  cen: 'Cen',
  point: 'Point',
  quad: 'Quad',
  knot: 'Knot',
  vertex: 'Vertex',
  near: 'Near',
  int: 'Int',
  perp: 'Perp',
  tan: 'Tan',
  grid: 'Grid',
};
const PLUGINS_KEY = 'plugins';

const fmt = (p: Vec3) => p.map((v) => Number(v.toFixed(shownPlaces(3)))).join(', ');

/** The question as the command line words it. */
function promptOf(ask: Ask | null): string {
  if (!ask) return 'Command';
  if (ask.kind === 'number' || ask.kind === 'choice') return `${ask.prompt} <${ask.value}>`;
  if (ask.kind === 'text') return ask.value ? `${ask.prompt} <${ask.value}>` : ask.prompt;
  if (ask.kind === 'objects') return `${ask.prompt} (click, or type a name, last or all; ${ask.picked.length} picked${ask.picked.length >= ask.min ? ', Enter when done' : ''})`;
  if (ask.kind === 'edges') return `${ask.prompt} (${ask.picked.length} picked; Enter when done, or type all)`;
  if (ask.kind === 'faces') return `${ask.prompt} (${ask.picked.length} picked; Enter when done)`;
  if (ask.kind === 'pick') return ask.optional ? `${ask.prompt} (Enter to skip)` : ask.prompt;
  return ask.optional ? `${ask.prompt} (Enter when done)` : ask.prompt;
}

/** A group's commands as a menu: those with a submenu gathered under it. */
function commandMenu(group: CommandGroup, run: (name: string) => void, all: readonly Command[] = COMMANDS): (MenuItem | null)[] {
  const list = all.filter((c) => c.group === group);
  const plain = list.filter((c) => !c.menu);
  const subs = new Map<string, Command[]>();
  for (const c of list) if (c.menu) subs.set(c.menu, [...(subs.get(c.menu) ?? []), c]);
  const item = (c: Command): MenuItem => ({ label: c.name, run: () => run(c.name) });
  // A submenu with one command in it is no help: such commands stand in the menu itself.
  const single = [...subs].filter(([, cs]) => cs.length === 1).flatMap(([, cs]) => cs);
  const many = [...subs].filter(([, cs]) => cs.length > 1);
  const loose = [...plain, ...single];
  return [...many.map(([label, cs]) => ({ label, items: cs.map(item) })), ...(many.length && loose.length ? [null] : []), ...loose.map(item)];
}

/** A group's commands in the clusters the ribbon shows them in: those of one submenu together, under its name. */
function clusters(group: CommandGroup, all: readonly Command[]): [string, Command[]][] {
  const out = new Map<string, Command[]>();
  for (const c of all) if (c.group === group) out.set(c.menu ?? '', [...(out.get(c.menu ?? '') ?? []), c]);
  // A kind with one command in it needs no name of its own: such commands lead the row together.
  const alone = [...out].filter(([label, list]) => label === '' || list.length === 1).flatMap(([, list]) => list);
  const named = [...out].filter(([label, list]) => label !== '' && list.length > 1);
  return [...(alone.length ? [['', alone] as [string, Command[]]] : []), ...named];
}

/** Two short notes, rising when work has ended well and falling when it has not. */
function chime(well: boolean): void {
  try {
    const sound = new AudioContext();
    for (const [i, hz] of (well ? [660, 880] : [440, 330]).entries()) {
      const [tone, loud] = [sound.createOscillator(), sound.createGain()];
      const at = sound.currentTime + i * 0.16;
      tone.frequency.value = hz;
      loud.gain.setValueAtTime(0.0001, at);
      loud.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
      tone.connect(loud).connect(sound.destination);
      tone.start(at);
      tone.stop(at + 0.16);
    }
    setTimeout(() => void sound.close(), 800);
  } catch {
    // A computer without sound tells by the notice alone.
  }
}

/** A point so far along a direction from another. */
const add3 = (p: Vec3, d: Vec3, k: number): Vec3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];

/** Where the pointer is in the model: what it was caught by, the view it is in, and the lines it is held to. */
interface PointerPlace {
  readonly p: Vec3;
  readonly snap: string | null;
  readonly view: number;
  readonly lines?: readonly Guide[];
}

/** A handle of the gumball taken hold of: where, and what it works on (no ids: the parts and control points picked). */
interface GumballDrag {
  readonly hit: GumballHit;
  readonly start: Vec3;
  readonly angle: number;
  readonly pivot: Vec3;
  readonly ids: string[];
  readonly frame: Frame;
}

/** What the menu of one view offers, as command lines: they act on the view it was opened in. */
const viewMenu = (shown: DisplayMode): readonly (ToolButton | null)[] => [
  ...DISPLAY_MODES.map(([, label]) => ({ label: DISPLAY_MODES.find(([m]) => m === shown)?.[1] === label ? `${label} ✓` : label, line: `SetDisplayMode ${label.replace(/[^A-Za-z]/g, '')}` })),
  null,
  ...(['Top', 'Bottom', 'Front', 'Back', 'Right', 'Left', 'Perspective'] as const).map((side) => ({
    label: side === 'Perspective' ? 'Perspective' : `Look from ${side.toLowerCase()}`,
    line: `SetView World ${side}`,
  })),
  null,
  { label: 'Fit the model', line: 'Zoom Extents' },
  { label: 'Fit what is selected', line: 'Zoom Selected' },
  { label: 'Alone, or all views', line: 'MaxViewport' },
  { label: 'Construction plane to an object', line: 'CPlane Object' },
  { label: 'Construction plane as it was', line: 'CPlane World Top' },
  { label: 'More…', line: 'ViewportProperties' },
];

export function Studio() {
  const session = useMemo(() => new Session(COMMAND_BY_NAME, headlessHost(), (op, args) => occt(op, args), findCommands), []);
  const plugins = useMemo(() => new PluginHost(session), [session]);
  const [, bumpBy] = useReducer((n: number, _by: number) => n + 1, 0);
  const bump = () => bumpBy(1);
  const [ready, setReady] = useState(false);
  const [settings, setSettingsRaw] = useState<Settings>(loadSettings);
  const [mode, setMode] = useState<DisplayMode>('shaded');
  const [single, setSingle] = useState<number | null>(null);
  // The bar Zoom1To1Calibrate draws to be measured: so many pixels long, or none.
  const [calibrate, setCalibrate] = useState(0);
  const [tab, setTab] = useState<'model' | 'graph'>('model');
  const [side, setSide] = useState<SideName>('properties');
  const [group, setGroup] = useState<CommandGroup>('Curve');
  const [snapKinds, setSnapKinds] = useState<ReadonlySet<string>>(new Set(settings.snaps.filter((k) => k !== 'grid')));
  // The snap spacing lives with the session, so commands (SnapSize, Grid) can set it; it starts from the settings.
  const gridSeeded = useRef(false);
  if (!gridSeeded.current) {
    gridSeeded.current = true;
    session.values = { ...session.values, grid: settings.grid };
    session.flags = { ...session.flags, ...settings.parts };
    session.usage = loadUsage();
    setExchange(settings.exchange);
  }
  const gridStep = session.values.grid ?? 1;
  const setGridStep = (grid: number) => session.ui.setValue('grid', grid);
  const [input, setInput] = useState('');
  const [cursor, drawCursor] = useState<PointerPlace | null>(null);
  // Where the pointer is just now: known at once, before the window is drawn again.
  const pointer = useRef<PointerPlace | null>(null);
  const setCursor = (next: PointerPlace | null) => {
    pointer.current = next;
    drawCursor(next);
  };
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [analysis, setAnalysis] = useState<Analysis>({ kind: 'none' });
  const [dialog, setDialog] = useState<{ name: DialogName; detail?: unknown } | null>(null);
  const [question, setQuestion] = useState<{ q: Question; resolve: (answer: string | null, quiet: boolean) => void } | null>(null);
  const [popup, setPopup] = useState<PopupMenuState | null>(null);
  // Files dropped on the window, while it is asked what to do with them.
  const [dropped, setDropped] = useState<{ files: File[]; x: number; y: number } | null>(null);
  const pointerAt = useRef({ x: 200, y: 200 });
  const [graphLooks, setGraphLooks] = useState<GraphLooks>([]);
  const [tick, setTick] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene3D | null>(null);
  const worn = useRef(new WeakMap<ModelObject, { material: Material; object: ModelObject }>());
  const lastView = useRef(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const commandLine = useRef<HTMLInputElement>(null);
  const dragState = useRef<{
    x: number;
    y: number;
    nav: boolean;
    gumball?: GumballDrag;
    /** Selected objects, or picked control points, taken hold of to be dragged by hand. */
    hand?: { start: Vec3; normal: Vec3; ids: string[]; grips: boolean; along: Vec3[] | null; to: Vec3 | null };
  } | null>(null);
  // Several things under one click, and the one whose name the pointer is on; a handle of the gumball that waits for a number.
  const [choices, setChoices] = useState<{ at: { x: number; y: number }; ids: string[]; keys: { shift: boolean; ctrl: boolean } } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ at: { x: number; y: number }; drag: GumballDrag } | null>(null);
  // Where the gumball stands and how it is turned, as it was last drawn.
  const gumballNow = useRef<{ at: Vec3; frame: Frame } | null>(null);

  // Commands may change the settings twice before the window is drawn again: what counts is the latest.
  const settingsNow = useRef(settings);
  const setSettings = (next: Settings) => {
    settingsNow.current = next;
    setSettingsRaw(next);
    saveSettings(next);
    setExchange(next.exchange);
  };
  session.aliases = settings.aliases;
  const flags = session.flags;
  const points = Boolean(flags.points);
  const snapping: Snapping = {
    on: Boolean(flags.osnap),
    kinds: new Set([...snapKinds, ...(flags.gridsnap ? ['grid'] : [])]) as Snapping['kinds'],
    grid: gridStep,
    ortho: Boolean(flags.ortho),
    planar: Boolean(flags.planar),
    project: Boolean(flags.projectosnap),
    orthoAngle: session.values.orthoangle || 90,
    orthoZ: Boolean(flags.orthoz),
    meshes: Boolean(flags.snapmeshes),
    seenOnly: flags.snapoccluded === false,
    // Locked objects, and those on locked layers, are left out of snapping when SnapToLocked is off.
    ...(flags.snaplocked === false ? { skip: new Set(session.doc.objects.filter((o) => o.locked || session.layerLocked(o.layer)).map((o) => o.id)) } : {}),
    ...(session.recall<{ id: string; offset: number } | null>('snap-object') ? { onObject: session.recall<{ id: string; offset: number }>('snap-object') as { id: string; offset: number } } : {}),
    ...(session.recall<readonly Guide[]>('guides')?.length ? { guides: session.recall<readonly Guide[]>('guides') as readonly Guide[] } : {}),
    ...(flags.smarttrack && session.trail.length ? { track: session.trail } : {}),
    ...(session.ask?.kind === 'point' && session.ask.along && session.ask.from
      ? { along: { origin: session.ask.from, direction: session.ask.along } }
      : session.ask?.kind === 'point' && session.hold?.along
        ? { along: session.hold.along, showAlong: true }
        : {}),
    ...(session.ask?.kind === 'point' && session.hold?.angle ? { ortho: true, orthoAngle: session.hold.angle } : {}),
    ...(session.ask?.kind === 'point' && session.hold?.snaps ? { on: session.hold.snaps.length > 0, kinds: new Set(session.hold.snaps) as Snapping['kinds'] } : {}),
  };
  /** While a point is picked, Shift turns Ortho round for the moment and Alt the object snaps. */
  const snappingWith = (e: { readonly shiftKey: boolean; readonly altKey: boolean }): Snapping =>
    session.ask?.kind === 'point' && (e.shiftKey || e.altKey) ? { ...snapping, ortho: snapping.ortho !== e.shiftKey, on: snapping.on !== e.altKey } : snapping;
  const toggle = (name: string) => session.setFlag(name, !session.flags[name]);
  useEffect(() => session.listen(bump), [session]);
  // Plugins kept from before start with the program; the list is kept again whenever it changes.
  useEffect(() => {
    let restored = false;
    const stop = plugins.listen(() => {
      bump();
      if (restored) void saveDocument(PLUGINS_KEY, plugins.stored());
    });
    void loadDocument<StoredPlugin[]>(PLUGINS_KEY)
      .then((kept) => (Array.isArray(kept) ? plugins.restore(kept) : undefined))
      .catch(() => undefined)
      .finally(() => {
        restored = true;
      });
    return stop;
  }, [plugins]);
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);
  session.longWork = settings.alerter.on ? settings.alerter.seconds : 5;
  useEffect(() => saveUsage(session.usage), [session.usage]);
  // Which parts of the window show is kept for the next time.
  const partsNow = Object.values(PARTS)
    .filter((f) => Boolean(session.flags[f]) !== Boolean(START_FLAGS[f]))
    .map((f) => `${f}:${session.flags[f] ? 1 : 0}`)
    .join(',');
  useEffect(() => {
    const parts = Object.fromEntries(
      partsNow
        .split(',')
        .filter(Boolean)
        .map((w) => [w.split(':')[0] as string, w.endsWith('1')]),
    );
    if (JSON.stringify(parts) !== JSON.stringify(settingsNow.current.parts)) setSettings({ ...settingsNow.current, parts });
  }, [partsNow]);
  // WindowLayout keeps which panel is open; the pop-up menus come up where the pointer is.
  useEffect(() => session.remember('window-side', side), [side, session]);
  useEffect(() => {
    const at = (e: PointerEvent) => {
      pointerAt.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointermove', at, { passive: true });
    window.addEventListener('pointerdown', at, { passive: true, capture: true });
    return () => {
      window.removeEventListener('pointermove', at);
      window.removeEventListener('pointerdown', at, { capture: true });
    };
  }, []);
  // What Zoom1To1Calibrate measured of this screen is known to the commands from the start.
  useEffect(() => {
    if (settings.pxPerMm && settings.pxPerMm > 0 && session.values.pxpermm !== settings.pxPerMm) session.ui.setValue('pxpermm', settings.pxPerMm);
  }, [settings.pxPerMm, session]);

  // Other programs drive this window's own session through the API (the desktop app only).
  useEffect(() => attachWindow(session, plugins), [session, plugins]);

  // A test hook: only when the page asked for it beforehand.
  useEffect(() => {
    const g = globalThis as { __nurbsStudio?: unknown };
    if ('__nurbsStudio' in g) g.__nurbsStudio = { session, scene: () => scene.current };
  }, [session]);

  /* ------------------------------------------------------- the model kept -- */

  useEffect(() => {
    let live = true;
    // Kept under the name the settings give; one never written opens what was kept before.
    void loadDocument<unknown>(settingsNow.current.autosave.name || KEPT_AS).then((stored) => {
      if (!live) return;
      const doc = stored === undefined ? null : validDoc(stored);
      if (doc) session.load(doc);
      setReady(true);
      // A model the desktop app was started with takes the place of the one kept from last time.
      void startupFile()
        .then(async (file) => {
          if (!file || !live) return;
          await openInto(session, file, false);
          setTimeout(() => {
            const bounds = boundsOf(session.visible());
            if (bounds) scene.current?.zoomExtents(bounds.min, bounds.max);
          }, 80);
        })
        .catch((error: unknown) => session.say(error instanceof Error ? error.message : String(error)));
    });
    return () => {
      live = false;
    };
  }, [session]);
  const doc = session.doc;
  const keptAt = useRef(Date.now());
  useEffect(() => {
    if (!ready) return;
    const { on, minutes, name } = settings.autosave;
    if (!on) return;
    const wait = minutes * 60_000;
    const keep = () => {
      keptAt.current = Date.now();
      void saveDocument(name || KEPT_AS, doc);
    };
    // After every change, or once so many minutes have gone by since it was last kept.
    const t = setTimeout(keep, Math.max(400, keptAt.current + wait - Date.now()));
    // A window closed at once after a change still keeps it.
    window.addEventListener('pagehide', keep);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pagehide', keep);
    };
  }, [doc, ready, settings.autosave]);

  /* ------------------------------------------------------------ the views -- */

  /** What one command does to a view is one step of UndoView, and what the next one does another. */
  const viewTurn = useRef(-1);
  const stepOf = (v: number) => {
    if (viewTurn.current !== session.turn) scene.current?.apart(v);
    viewTurn.current = session.turn;
  };
  const view: ViewControl = {
    active: () => lastView.current,
    name: (v = lastView.current) => scene.current?.viewName(v) ?? VIEW_NAMES[v] ?? 'Perspective',
    set: (name, v = lastView.current) => {
      scene.current?.setView(v, name);
      setTick((n) => n + 1);
    },
    isParallel: (v = lastView.current) => scene.current?.isParallel(v) ?? true,
    setParallel: (on, v = lastView.current) => {
      scene.current?.setParallel(v, on);
      setTick((n) => n + 1);
    },
    cplane: (v = lastView.current) => scene.current?.cplane(v) ?? WORLD_XY,
    setCPlane: (plane, scope = 'active') => {
      for (let i = 0; i < (scene.current?.count() ?? 4); i++) if (scope === 'all' || i === lastView.current) scene.current?.setCPlane(i, plane);
      setTick((n) => n + 1);
    },
    camera: (v = lastView.current) => scene.current?.camera(v) ?? { name: 'Perspective', position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0], half: 10, parallel: false, lens: 33 },
    setCamera: (state, v = lastView.current) => {
      scene.current?.setCamera(v, state);
      setTick((n) => n + 1);
    },
    zoom: (b, scope = 'all') => {
      const bounds = b ?? boundsOf(session.visible());
      if (bounds) scene.current?.zoomExtents(bounds.min, bounds.max, scope === 'all' ? undefined : lastView.current);
    },
    orbit: (angle, v = lastView.current) => {
      stepOf(v);
      scene.current?.orbitBy(v, angle);
    },
    grid: (on) => scene.current?.showGrid(on),
    maximise: (v) => setSingle(v),
    activate: (v) => {
      lastView.current = Math.max(0, Math.min((scene.current?.count() ?? 4) - 1, v));
      setTick((n) => n + 1);
    },
    count: () => scene.current?.count() ?? 4,
    panes: () => scene.current?.panes() ?? FOUR_PANES,
    setPanes: (panes, from = lastView.current) => {
      scene.current?.setPanes(panes, from);
      lastView.current = Math.min(lastView.current, panes.length - 1);
      setSingle(null);
      setTick((n) => n + 1);
    },
    close: (v) => {
      scene.current?.closeView(v);
      const left = (scene.current?.count() ?? 4) - 1;
      if (lastView.current > v || lastView.current > left) lastView.current = Math.max(0, lastView.current - 1);
      setSingle(null);
      setTick((n) => n + 1);
    },
    locked: (v = lastView.current, on) => {
      if (on !== undefined) {
        scene.current?.lockView(v, on);
        setTick((n) => n + 1);
      }
      return scene.current?.isLocked(v) ?? false;
    },
    undoView: (v = lastView.current) => {
      const went = scene.current?.undoView(v) ?? false;
      if (went) setTick((n) => n + 1);
      return went;
    },
    redoView: (v = lastView.current) => {
      const went = scene.current?.redoView(v) ?? false;
      if (went) setTick((n) => n + 1);
      return went;
    },
    background: (v = lastView.current, colours) => {
      if (colours !== undefined) scene.current?.setBackground(v, colours);
      return scene.current?.background(v) ?? null;
    },
    depth: (v = lastView.current, on) => {
      if (on !== undefined) scene.current?.setDepth(v, on);
      return scene.current?.isDepth(v) ?? false;
    },
    zoomBorder: (factor) => {
      if (factor !== undefined) {
        scene.current?.setZoomBorder(factor);
        session.ui.setValue('zoomborder', factor);
      }
      return session.values.zoomborder || 1.15;
    },
    pan: (dx, dy, v = lastView.current) => {
      stepOf(v);
      scene.current?.pan(v, dx, dy);
    },
    magnify: (factor, v = lastView.current) => {
      stepOf(v);
      scene.current?.magnify(v, factor);
    },
    screenOf: (p, v = lastView.current) => scene.current?.screenOf(v, p) ?? null,
    size: (v = lastView.current) => scene.current?.viewSize(v) ?? [800, 600],
    inWindow: (a, b, crossing) => {
      const s = scene.current;
      const p = s?.screenOf(lastView.current, a);
      const q = s?.screenOf(lastView.current, b);
      return s && p && q ? s.pickBox(p[0], p[1], q[0], q[1], crossing) : null;
    },
    display: (v = lastView.current) => scene.current?.display(v) ?? modeRef.current,
    setDisplay: (m, v = lastView.current) => {
      if (v === 'all' || !scene.current) {
        modeRef.current = m;
        scene.current?.displayAll(m);
        setMode(m);
      } else scene.current.display(v, m);
      setTick((n) => n + 1);
    },
    analysis: (a) => setAnalysis(a),
    analysisRange: () => scene.current?.analysisRange() ?? null,
    picture: async (v, w, h) => (scene.current ? scene.current.picture(v, w, h) : null),
    shows: (part, v = lastView.current, on) => {
      const shown = scene.current?.shows(v, part, on) ?? true;
      if (on !== undefined) setTick((n) => n + 1);
      return shown;
    },
    title: (v = lastView.current, title) => {
      const name = scene.current?.viewTitle(v, title) ?? 'Perspective';
      if (title !== undefined) setTick((n) => n + 1);
      return name;
    },
    wallpaper: (v = lastView.current, w) => scene.current?.wallpaper(v, w) ?? null,
    worldAt: (x, y, v = lastView.current) => scene.current?.worldAt(v, x, y) ?? [0, 0, 0],
    pointer: () => {
      const s = scene.current;
      const box = canvas.current?.getBoundingClientRect();
      if (!s || !box) return null;
      const { x, y } = pointerAt.current;
      const v = s.viewAt(x - box.left, y - box.top);
      if (v < 0) return null;
      const point = s.world(x - box.left, y - box.top, snapping, null)?.point ?? [0, 0, 0];
      const pane = single === null ? s.panes()[v] : { x: 0, y: 0 };
      return { view: v, x: x - box.left - (pane?.x ?? 0) * box.width, y: y - box.top - (pane?.y ?? 0) * box.height, screen: [window.screenX + x, window.screenY + y], point };
    },
    draw: (v = lastView.current) => {
      scene.current?.drawNow(v);
      return Boolean(scene.current);
    },
  };
  const computer: Computer = {
    chooseFolder: async (start) => (await chooseFolder(start))?.path ?? null,
    files: async (folder) => (await (await openLibrary(folder)).list()).filter((f) => !f.folder).map((f) => f.name),
    file: async (folder, name) => (await openLibrary(folder)).file(name),
    pickFiles: (accept) => pickFiles(accept),
    workingFolder: (folder) => {
      const before = workingFolder();
      if (folder !== undefined) keepWorkingFolder(folder);
      return before;
    },
    programFolder: () => programFolder(),
    readClipboard: () => readClipboardText(),
    writeClipboard: (text) => copyText(text),
    screen: () => [Math.round(window.screen.width * devicePixelRatio), Math.round(window.screen.height * devicePixelRatio)],
    system: {
      name: /Windows/.test(navigator.userAgent) ? 'Windows' : /Mac OS/.test(navigator.userAgent) ? 'macOS' : /Android/.test(navigator.userAgent) ? 'Android' : 'Linux',
      processor: /aarch64|arm64/i.test(navigator.userAgent) ? 'arm64' : 'x64',
    },
    plugins: () => plugins.list().map((p) => ({ id: p.id, name: p.name, on: p.enabled })),
    usePlugin: (id, on) => plugins.enable(id, on),
  };
  const host: Host = {
    view,
    computer,
    settings: {
      get: () => settingsNow.current as unknown as Readonly<Record<string, unknown>>,
      set: (next) => {
        const merged = { ...settingsNow.current, ...(next as Partial<Settings>) };
        setSettings(merged);
        setSnapKinds(new Set(merged.snaps.filter((k) => k !== 'grid')));
      },
      reset: () => {
        setSettings(DEFAULT_SETTINGS);
        setSnapKinds(new Set(DEFAULT_SETTINGS.snaps.filter((k) => k !== 'grid')));
      },
    },
    viewDirection: () => scene.current?.viewDirection(lastView.current) ?? [0, 0, 1],
    save: async (name, data, mime) => {
      const out = await saveFile(name, data, mime);
      if (out.saved) notify(`Saved to ${out.location}.`);
      return out.saved;
    },
    question: (q) => new Promise((resolve) => setQuestion({ q, resolve: (answer, quiet) => resolve({ answer, quiet }) })),
    noticed: (n, seconds) => {
      const a = settingsNow.current.alerter;
      if (!a.on || n.kind === 'file' || seconds < a.seconds) return;
      if (a.sound) chime(n.kind === 'done');
      if (a.notice) {
        notify(n.text, n.kind === 'done' ? 'info' : 'error');
        if (document.hidden && 'Notification' in globalThis && Notification.permission === 'granted') new Notification('NURBS Studio', { body: n.text });
      }
    },
    pickFile: (accept) => pickFile(accept),
    python: runPythonScript,
    setPoints: () => undefined,
    open: (what, detail) => {
      if (what === 'graph') setTab('graph');
      else if (what === 'model') setTab('model');
      else if (what === 'panel:commands') setSide('help');
      else if (what.startsWith('panel:')) {
        if (what === 'panel:files' && typeof detail === 'string' && detail) session.remember('library-asked', detail);
        setTab('model');
        setSide(what.slice(6) as SideName);
      } else if (what === 'popup') {
        const { title, buttons } = detail as { title: string; buttons: PopupMenuState['buttons'] };
        setPopup({ title, buttons, x: pointerAt.current.x, y: pointerAt.current.y });
      } else if (what === 'type') {
        // Words a script leaves on the command line for the person to go on with.
        setInput(typeof detail === 'string' ? detail : '');
      } else if (what === 'alerter:allow') {
        if ('Notification' in globalThis && Notification.permission === 'default') void Notification.requestPermission().catch(() => undefined);
      } else if (what === 'help') void attempt(() => openManual());
      else if (what === 'url' && typeof detail === 'string') void attempt(() => openLink(detail));
      else if (what === 'fullscreen') void attempt(async () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
      else if (what === 'window:maximize' || what === 'window:minimize' || what === 'window:restore')
        void attempt(async () => {
          const said = await windowState(what.slice(7) as 'maximize' | 'minimize' | 'restore');
          if (said) session.say(said);
        });
      else if (what === 'reset:layout') {
        setSingle(null);
        setSide('properties');
        setTab('model');
      } else if (what === 'folder:working')
        void attempt(async () => {
          session.say(await chooseWorkingFolder());
        });
      else if (what === 'calibrate') setCalibrate(typeof detail === 'number' && detail > 0 ? detail : 0);
      else if (what === 'render:close') setDialog((d) => (d?.name === 'render' ? null : d));
      else if (what === 'textures:refresh') {
        scene.current?.refreshImages();
        setTick((n) => n + 1);
      } else if (what === 'autosave')
        void attempt(async () => {
          await saveDocument(settingsNow.current.autosave.name || KEPT_AS, session.doc);
          session.say('The model is kept in this computer’s own storage; it opens again as it is now.');
        });
      else if (what === 'exit') {
        if (isDesktop) window.close();
        else session.say('Close the browser tab to leave; the model is kept and opens again as it is.');
      } else setDialog({ name: what as DialogName, detail });
    },
  };
  session.host = host;

  useEffect(() => {
    if (!ready || !canvas.current) return;
    let live = true;
    const el = canvas.current;
    void import('./view')
      .then(({ createScene }) => {
        if (!live) return;
        try {
          scene.current = createScene(el, document.documentElement.dataset.theme !== 'light');
          const b = boundsOf(session.doc.objects);
          if (b) scene.current.zoomExtents(b.min, b.max);
          setTick((n) => n + 1);
        } catch {
          notify('The viewports need WebGL, which this system does not offer.', 'error');
        }
      })
      .catch(() => notify('The viewports could not be loaded.', 'error'));
    return () => {
      live = false;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [ready, session, settings.theme]);

  const layerOf = useMemo(() => new Map(doc.layers.map((l) => [l.name, l])), [doc.layers]);
  const visible = useMemo(() => doc.objects.filter((o) => !o.hidden && !layerOf.get(o.layer)?.hidden), [doc.objects, layerOf]);
  const selected = session.selected;
  const clipKey = visible
    .filter((o) => o.clip)
    .map((o) => `${o.id}:${o.clip?.plane.o.join(',')}:${o.clip?.plane.z.join(',')}`)
    .join('|');

  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.setClips(visible.filter((o) => o.clip).map((o) => (o.clip as { plane: Plane }).plane));
  }, [clipKey, tick]);
  const sunOf = useMemo(() => renderSettings(doc.render), [doc.render]);
  // The model's pictures go to the views before the objects that wear them are drawn; one that arrives later has them drawn again.
  const pictureList = useMemo(() => (doc.images ?? []).map((i) => ({ id: i.id, url: `data:${i.mime};base64,${i.data}` })), [doc.images]);
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.onPictures(bump);
    s.setImages(pictureList);
  }, [pictureList, tick]);
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.setAnalysis(analysis);
    const dark = settings.theme === 'dark';
    // Black ink on dark paper (and white on light) would vanish: such colours are drawn in the theme's own ink.
    const lightness = (c: string): number => {
      const n = Number.parseInt(c.slice(1), 16);
      return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114;
    };
    const seen = (c: string, m: DisplayMode) => {
      if (m === 'pen') return c;
      // Rendered views have the background of renders, Arctic ones white paper, whatever the theme.
      const darkPaper = m === 'rendered' ? lightness(sunOf.background) < 128 : m === 'arctic' ? false : dark;
      return darkPaper && lightness(c) < 40 ? '#c9d1d9' : !darkPaper && lightness(c) > 235 ? '#1f2328' : c;
    };
    // SetRedrawOff leaves the views as they are until SetRedrawOn, so that long macros run faster.
    if (flags.noredraw) return;
    s.setColours(settings.colours);
    s.showGrid(Boolean(flags.grid));
    s.setFlat(Boolean(flags.flat));
    s.setShadeSelected(Boolean(flags.shadeselected));
    // PrintDisplay shows each line as its pen draws it: a millimetre of paper is so many pixels of this screen, times the thickness chosen.
    const thick = (settings.pxPerMm ?? 96 / 25.4) * (session.values.printthickness || 1);
    s.setPens(
      flags.printdisplay
        ? (o) => {
            const pen = penFor(o, layerOf.get(o.layer));
            return { ink: pen.colour ?? '#111111', width: pen.width && Math.max(1, Math.round(pen.width * thick * 4) / 4) };
          }
        : null,
    );
    s.setCullPoints(Boolean(flags.cullpoints));
    s.setZoomBorder(session.values.zoomborder || 1.15);
    // Dashes on the screen: a unit of the pattern is a millimetre of glass.
    s.setLinetypeScreen(flags.linetypescreen ? session.values.pxpermm || 96 / 25.4 : 0);
    s.setSun({ azimuth: sunOf.sunAzimuth, altitude: sunOf.sunAltitude, strength: sunOf.sunStrength, background: sunOf.background, ground: sunOf.ground, shadows: sunOf.shadows });
    const scale = doc.linetypeScale || 1;
    // An object without a material of its own wears its layer's; the same stand-in is used each time, so that it is not drawn anew.
    const wear = (o: ModelObject): ModelObject => {
      const material = ownMaterial(o) ? undefined : layerOf.get(o.layer)?.material;
      if (!material) return o;
      const known = worn.current.get(o);
      if (known?.material === material) return known.object;
      const object = { ...o, material };
      worn.current.set(o, { material, object });
      return object;
    };
    s.update(
      visible.map(wear),
      (o, m) =>
        settings.colours.locked && (o.locked || session.layerLocked(o.layer))
          ? settings.colours.locked
          : seen(o.colour ?? (o.material && m !== 'wireframe' && o.kind === 'curve' ? o.material.colour : (layerOf.get(o.layer)?.colour ?? '#000000')), m),
      selected,
      mode,
      // Control points show on the objects asked for, and on what is selected while points are on.
      new Set(visible.filter((o) => session.pointsShown(o)).map((o) => o.id)),
      (o) => {
        // A pattern of the object's own comes before its linetype's.
        const pattern = o.dashes?.length ? o.dashes : LINETYPES[o.linetype ?? layerOf.get(o.layer)?.linetype ?? 'Continuous'];
        return pattern.length ? pattern.map((v) => v * scale) : null;
      },
    );
  }, [
    visible,
    selected,
    mode,
    points,
    tick,
    layerOf,
    analysis,
    clipKey,
    settings.theme,
    flags.grid,
    flags.flat,
    flags.shadeselected,
    flags.cullpoints,
    flags.linetypescreen,
    flags.printdisplay,
    doc.linetypeScale,
    pictureList,
    sunOf,
    session.values.pxpermm,
    session.values.printthickness,
    settings.pxPerMm,
    settings.colours,
  ]);
  useEffect(() => {
    scene.current?.layout(tab === 'graph' ? 3 : single);
  }, [single, tab, tick]);

  // The gumball sits on the middle of the selection when no command runs: turned as its alignment says, or where it was put by hand.
  const gumballPlaced = session.recall<GumballPlace | null>('gumball-place') ?? null;
  const gumballAligned = session.recall<GumballAlignment>('gumball-align') ?? 'World';
  const gumballScales = session.recall<string>('gumball-scalemode') ?? 'Relative';
  useEffect(() => {
    const sel = visible.filter((o) => selected.has(o.id));
    // With no object selected, it stands on the parts and control points that are picked.
    const parts = sel.length ? [] : session.pickedParts();
    const grips = sel.length || parts.length ? [] : session.gripObjects();
    const wanted = flags.gumball && !session.active;
    const b = !wanted ? null : sel.length ? boundsOf(sel) : parts.length ? partsBox(parts) : grips.length ? boundsOf(grips) : null;
    const s = scene.current;
    if (!s || !b) {
      gumballNow.current = null;
      s?.gumball(null);
      return;
    }
    // Moved by hand (GumballRelocate), it stays where it was put for as long as the same things are selected.
    const key = sel.length ? [...selected].sort().join() : 'parts';
    const mine = sel.length && gumballPlaced && gumballPlaced.key === key ? gumballPlaced : null;
    const frame = mine?.frame ?? partFrame(parts) ?? gumballFrame(gumballAligned, s.cplane(lastView.current), s.viewFrame(lastView.current), sel.length === 1 ? ownFrame(sel[0] as ModelObject) : null);
    const at: Vec3 = mine?.origin ?? [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    // Scale handles that go by the object's size stand where the selection ends along each arrow.
    const reach = (axis: Vec3): number => {
      let far = 0;
      for (let k = 0; k < 8; k++) {
        const corner: Vec3 = [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]];
        far = Math.max(far, Math.abs((corner[0] - at[0]) * axis[0] + (corner[1] - at[1]) * axis[1] + (corner[2] - at[2]) * axis[2]));
      }
      return far;
    };
    gumballNow.current = { at, frame };
    s.gumball(at, {
      frame,
      size: session.values.gumballsize || 70,
      rotate: flags.gumballrotate !== false,
      scale: flags.gumballscale !== false,
      scaleAt: gumballScales === 'Absolute' ? [reach(frame[0]), reach(frame[1]), reach(frame[2])] : null,
    });
  }, [
    selected,
    visible,
    session.active,
    session.parts,
    session.grips,
    tick,
    flags.gumball,
    flags.gumballrotate,
    flags.gumballscale,
    session.values.gumballsize,
    gumballPlaced,
    gumballAligned,
    gumballScales,
  ]);

  /* -------------------------------------------------------------- preview -- */

  const ask = session.ask;
  useEffect(() => {
    const extra: Look[] = [];
    if (ask?.kind === 'point' && ask.preview && cursor) {
      try {
        extra.push(...ask.preview(cursor.p));
      } catch {
        // A preview that cannot be drawn for this point is simply not drawn.
      }
    }
    if (cursor?.snap) extra.push({ lines: [], mesh: null, points: [cursor.p] });
    // What SmartTrack or a guide lined the pointer up with: a stretch of each line about the point.
    if (cursor?.lines?.length) {
      const far = Math.max(1, (scene.current?.pixelSize(cursor.view, cursor.p) ?? 0.05) * 4000);
      for (const g of cursor.lines) extra.push({ lines: [[add3(cursor.p, g.direction, -far), add3(cursor.p, g.direction, far)]], mesh: null, points: [g.origin], colour: '#8b949e' });
    }
    const meant = over ? session.doc.objects.find((o) => o.id === over) : null;
    if (meant) extra.push({ ...lookOf(meant), colour: '#e8590c' });
    // Picked edges and faces show in the pick colour.
    const target = ask && (ask.kind === 'edges' || ask.kind === 'faces') && ask.target ? session.doc.objects.find((o) => o.id === ask.target) : null;
    if (target && ask?.kind === 'edges') for (const edge of ask.picked) extra.push(edgeLook(target, edge));
    if (target && ask?.kind === 'faces') for (const face of ask.picked) extra.push(faceLook(target, face));
    // Control points picked one by one, and picked faces, edges and vertices of meshes, show in yellow.
    if (session.grips.size) {
      const points = session.gripObjects().flatMap((g) => (g.point ? [g.point] : []));
      if (points.length) extra.push({ lines: [], mesh: null, points, colour: '#f2c200' });
    }
    for (const [id, part] of session.parts) {
      const owner = session.doc.objects.find((o) => o.id === id);
      if (owner) extra.push(...partLooks(owner, part));
    }
    scene.current?.preview([...[...session.overlays.values()].flat(), ...extra]);
  }, [cursor, ask, tick, session, session.overlays, session.parts, session.grips, over]);
  // The graph's results show while the graph is open, as Grasshopper's preview does.
  useEffect(() => scene.current?.made(tab === 'graph' ? graphLooks : []), [graphLooks, tab, tick]);

  /* ------------------------------------------------------------- commands -- */

  const run = (name: string) => {
    setInput('');
    void session.run(name).then(() => setCursor(null));
  };
  const submit = (text: string) => {
    setInput('');
    // A distance typed goes towards the pointer, when it rests in a view.
    session.aimed = pointer.current?.p ?? null;
    session.submit(text);
    session.aimed = null;
  };

  /* -------------------------------------------------------------- pointer -- */

  const local = (e: { clientX: number; clientY: number }) => {
    const r = (canvas.current as HTMLCanvasElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** What the pointer would take hold of to drag by hand: picked control points under it, or a selected object under it. */
  const handAt = (x: number, y: number): NonNullable<NonNullable<typeof dragState.current>['hand']> | null => {
    const s = scene.current;
    const v = s?.viewAt(x, y) ?? -1;
    if (!s || v < 0) return null;
    const mode = session.recall<DragMode>('dragmode') ?? 'CPlane';
    const towards = s.viewFrame(v).towards;
    const grip = gripAt(x, y);
    if (grip && session.grips.has(grip)) {
      const { id, index } = parseGrip(grip);
      const owner = session.doc.objects.find((o) => o.id === id);
      const point = owner ? gripPoints(owner)?.[index] : undefined;
      if (!owner || !point) return null;
      // By the surface: its normal there.  Along the control polygon: the ways the polygon runs at the point.
      const normal = dragNormal(mode, s.cplane(v), towards, mode === 'UVN' && owner.surface ? normalNear(owner, point).normal : null);
      const along = mode === 'ControlPolygon' ? polygonWays(owner, index) : null;
      return { start: point, normal, ids: [], grips: true, along: along?.length ? along : null, to: null };
    }
    const hit = s.pickHit(x, y);
    if (!hit || !session.selected.has(hit.id) || session.grips.size) return null;
    return {
      start: hit.point,
      normal: dragNormal(mode === 'UVN' || mode === 'ControlPolygon' ? 'CPlane' : mode, s.cplane(v), towards),
      ids: [...session.selected],
      grips: false,
      along: null,
      to: null,
    };
  };
  /** How much of the pointer's way a drag takes (DragStrength). */
  const strength = () => dragStrength(session.values.dragstrength ?? 100);
  /** The change a gumball drag has made so far. */
  const gumballMatrix = (g: NonNullable<NonNullable<typeof dragState.current>['gumball']>, x: number, y: number, shift: boolean): Matrix | null => {
    const s = scene.current;
    if (!s) return null;
    // The arrow taken hold of, as the gumball is turned.
    const axis = g.frame[g.hit.axis] as Vec3;
    const weak = strength();
    if (g.hit.kind === 'rotate') {
      const a = s.dragAngle(g.hit.axis, g.pivot, x, y);
      if (a === null) return null;
      let turn = (a - g.angle) * weak;
      // Shift turns in steps of fifteen degrees.
      if (shift) turn = Math.round(turn / (Math.PI / 12)) * (Math.PI / 12);
      return rotation(g.pivot, axis, turn);
    }
    if (g.hit.kind === 'slide') {
      const to = s.dragPlane(g.hit.axis, g.pivot, x, y);
      return to ? translation(sub(to, g.start).map((v) => v * weak) as Vec3) : null;
    }
    const p = s.dragAlong(g.hit.axis, g.pivot, x, y);
    if (!p) return null;
    if (g.hit.kind === 'move') return translation(sub(p, g.start).map((v) => v * weak) as Vec3);
    const along = (q: Vec3) => (q[0] - g.pivot[0]) * axis[0] + (q[1] - g.pivot[1]) * axis[1] + (q[2] - g.pivot[2]) * axis[2];
    const from = along(g.start);
    const to = along(p);
    if (Math.abs(from) < 1e-9) return null;
    const k = Math.max(0.01, 1 + (to / from - 1) * weak);
    // Shift scales every way alike.  One way only, the scaling is along the gumball's own arrow, however it is turned.
    return stretched(g, k, shift);
  };
  /** Stretched from the gumball: along the arrow taken hold of, however it is turned, or every way alike. */
  const stretched = (g: GumballDrag, k: number, all: boolean): Matrix | null => {
    if (all) return scaling(g.pivot, k);
    const stand = planeMatrix({ o: g.pivot, x: g.frame[0], y: g.frame[1], z: g.frame[2] });
    const back = invert(stand);
    return back ? multiply(stand, multiply(scaling([0, 0, 0], g.hit.axis === 0 ? k : 1, g.hit.axis === 1 ? k : 1, g.hit.axis === 2 ? k : 1), back)) : null;
  };
  /** What a gumball works on: the objects that were selected when it was taken hold of, else the parts and control points picked. */
  const gumballObjects = (g: GumballDrag): ModelObject[] => {
    const ids = new Set(g.ids);
    return ids.size ? session.doc.objects.filter((o) => ids.has(o.id)) : session.gripObjects();
  };
  /** Does what a handle of the gumball was dragged to, or what was typed for it. */
  const gumballDone = (g: GumballDrag, m: Matrix, how: { readonly copy: boolean; readonly pull: boolean }) => {
    const objs = gumballObjects(g);
    if (!objs.length) return;
    // Where the gumball itself goes with the drag: moved and turned, never stretched.
    const key = [...session.selected].sort().join();
    const carried = (): GumballPlace => {
      const origin = applyMatrix(m, g.pivot);
      const turned = g.frame.map((axis) => unit(sub(applyMatrix(m, add(g.pivot, axis)), origin)));
      return { key, origin, frame: g.hit.kind === 'scale' ? g.frame : (turned as unknown as Frame) };
    };
    // GumballDynamicRelocate: this one drag moves the gumball and leaves the objects where they are.
    if (flags.gumballrelocate) {
      session.remember('gumball-place', g.hit.kind === 'scale' ? { key, origin: g.pivot, frame: g.frame } : carried());
      session.setFlag('gumballrelocate', false);
      session.say('The gumball was moved. GumballReset puts it back.');
      return;
    }
    const way = sub(applyMatrix(m, g.pivot), g.pivot);
    void attempt(async () => {
      if (!g.ids.length && session.pickedParts().length) {
        // Parts: moved with the object round them following; copied out of it; or, with Ctrl, pulled out with new faces round them.
        await workParts(session, how.pull ? { pull: way } : how.copy ? { copy: m } : { by: m });
        return;
      }
      if (how.pull) {
        const made = await session.ui.busy('Extruding…', extrudedObjects(objs, way));
        if (!made.length) throw new Error('Curves and surfaces can be pulled out, and picked faces; whole solids cannot.');
        session.ui.add(made);
        session.select(made.map((o) => o.id));
        return;
      }
      // Kept as it was turned when it does not reset itself; else it stands as its alignment says again.
      if (g.ids.length) session.remember('gumball-place', flags.gumballautoreset === false ? carried() : null);
      await transform(session.ui, objs, m, how.copy);
      await session.mended();
    });
  };
  /** A number typed for a handle of the gumball that was clicked. */
  const gumballBy = (g: GumballDrag, n: number) => {
    const axis = g.frame[g.hit.axis] as Vec3;
    const m = g.hit.kind === 'move' ? translation(scale(axis, n)) : g.hit.kind === 'rotate' ? rotation(g.pivot, axis, (n * Math.PI) / 180) : n > 0 ? stretched(g, n, false) : null;
    if (m) gumballDone(g, m, { copy: Boolean(flags.dragcopy), pull: false });
  };
  /** Moves what is selected a step with the keys: along the construction plane, or up and down. */
  const nudge = (by: Vec3) => {
    const objs = session.selection();
    const m = translation(by);
    void attempt(async () => {
      if (objs.length) await transform(session.ui, objs, m, false);
      else if (session.pickedParts().length) await workParts(session, { by: m });
      else if (session.gripObjects().length) await transform(session.ui, session.gripObjects(), m, false);
      await session.mended();
    });
  };

  const onDown = (e: PointerEvent) => {
    const s = scene.current;
    if (!s) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (s.pointer(e, 'down')) {
      dragState.current = { x: e.clientX, y: e.clientY, nav: true };
      return;
    }
    if (e.button !== 0) return;
    const { x, y } = local(e);
    if (!session.ask) {
      const hit = s.gumballHit(x, y);
      const ids = [...session.selected];
      const stands = hit ? gumballNow.current : null;
      if (hit && stands) {
        const pivot = stands.at;
        const start = (hit.kind === 'slide' ? s.dragPlane(hit.axis, pivot, x, y) : s.dragAlong(hit.axis, pivot, x, y)) ?? pivot;
        dragState.current = { x: e.clientX, y: e.clientY, nav: false, gumball: { hit, start, angle: s.dragAngle(hit.axis, pivot, x, y) ?? 0, pivot, ids, frame: stands.frame } };
        return;
      }
      // A picked control point, or a selected object, under the pointer is taken hold of to be dragged by hand.
      const hand = handAt(x, y);
      if (hand) {
        dragState.current = { x: e.clientX, y: e.clientY, nav: false, hand };
        return;
      }
    }
    dragState.current = { x: e.clientX, y: e.clientY, nav: false };
  };

  const onMove = (e: PointerEvent) => {
    const s = scene.current;
    if (!s) return;
    if (dragState.current?.nav) {
      s.pointer(e, 'move');
      return;
    }
    const { x, y } = local(e);
    const d = dragState.current;
    if (d?.gumball) {
      const m = gumballMatrix(d.gumball, x, y, e.shiftKey);
      if (m) {
        const parts = d.gumball.ids.length ? [] : session.pickedParts();
        s.preview(
          (parts.length ? parts.flatMap((p) => partLooks(p.object, p.part)) : gumballObjects(d.gumball).map(lookOf)).map((l) => transformLook(l, m)),
          '#f2c200',
        );
      }
      return;
    }
    const a = session.ask;
    if (d?.hand) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 4) return;
      const ray = s.rayAt(x, y);
      const to = ray ? (d.hand.along ? dragAlongPolygon(ray, d.hand.start, d.hand.along, d.hand.normal, strength()) : dragPoint(ray, d.hand.start, d.hand.normal, strength())) : null;
      d.hand.to = to;
      if (!to) return;
      const m = translation(sub(to, d.hand.start));
      const ids = new Set(d.hand.ids);
      // Objects show where they are going; control points show the way they have come.
      s.preview(d.hand.grips ? [{ lines: [[d.hand.start, to]], mesh: null, points: [to] }] : session.doc.objects.filter((o) => ids.has(o.id)).map((o) => transformLook(lookOf(o), m)), '#f2c200');
      return;
    }
    if (d && (!a || a.kind === 'objects') && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) {
      const start = local({ clientX: d.x, clientY: d.y });
      setBox({ x0: start.x, y0: start.y, x1: x, y1: y });
      return;
    }
    const hit = s.world(x, y, snappingWith(e), a?.kind === 'point' ? a.from : null);
    setCursor(hit ? { p: hit.point, snap: hit.snap, view: hit.view, ...(hit.lines ? { lines: hit.lines } : {}) } : null);
  };

  /** Control points shown in the view under a canvas point, each with where it falls there. */
  const shownGrips = (x: number, y: number): { key: string; at: readonly [number, number] }[] => {
    const s = scene.current;
    const v = s?.viewAt(x, y) ?? -1;
    if (!s || v < 0) return [];
    const out: { key: string; at: readonly [number, number] }[] = [];
    for (const o of visible) {
      if (!session.pointsShown(o) || !session.pickable(o)) continue;
      (gripPoints(o) ?? []).forEach((p, i) => {
        const key = gripKey(o.id, i);
        if (session.hiddenGrips.has(key)) return;
        // Culled, control points behind shaded faces can be neither seen nor picked.
        if (flags.cullpoints && !s.visibleAt(v, p)) return;
        const at = s.screenOf(v, p);
        if (at) out.push({ key, at });
      });
    }
    return out;
  };
  const gripAt = (x: number, y: number): string | null => {
    let best: string | null = null;
    let nearest = 9;
    for (const g of shownGrips(x, y)) {
      const d = Math.hypot(g.at[0] - x, g.at[1] - y);
      if (d < nearest) {
        nearest = d;
        best = g.key;
      }
    }
    return best;
  };
  const gripsIn = (x0: number, y0: number, x1: number, y1: number): string[] =>
    shownGrips((x0 + x1) / 2, (y0 + y1) / 2)
      .filter((g) => g.at[0] >= x0 && g.at[0] <= x1 && g.at[1] >= y0 && g.at[1] <= y1)
      .map((g) => g.key);

  const onUp = (e: PointerEvent) => {
    const s = scene.current;
    const d = dragState.current;
    dragState.current = null;
    if (!s || !d) return;
    if (d.nav) {
      s.pointer(e, 'up');
      // The middle button, pressed and let go in one place, brings up the menu of favourites and recent commands.
      if (e.button === 1 && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 4 && !session.active) {
        void session.runLine('PopupMenu Show');
        return;
      }
      // The right button, pressed and let go in one place, is the Enter key: it answers, ends a picking, or does the last command again.
      if (e.button === 2 && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 4) return submit(input);
      // Auto CPlane: the construction plane of a perspective view turns to face the eye once the view has been turned.
      const turned = s.viewAt(local(e).x, local(e).y);
      if (flags.autocplane && turned >= 0 && !s.isParallel(turned)) {
        lastView.current = turned;
        const facing = alignCPlane(view);
        if (facing) session.say(`The construction plane is the ${facing} plane now.`);
      }
      return;
    }
    const { x, y } = local(e);
    if (d.gumball) {
      // Clicked, not dragged: a handle asks for a number.
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 2) {
        if (d.gumball.hit.kind !== 'slide') setAsked({ at: { x: e.clientX, y: e.clientY }, drag: d.gumball });
        return;
      }
      const m = gumballMatrix(d.gumball, x, y, e.shiftKey);
      s.preview([]);
      // Alt (or DragCopy) leaves the original where it was and moves a copy; Ctrl on an arrow pulls out: curves into surfaces, surfaces into solids, faces into more of them.
      if (m) gumballDone(d.gumball, m, { copy: e.altKey || Boolean(flags.dragcopy), pull: (e.ctrlKey || e.metaKey) && (d.gumball.hit.kind === 'move' || d.gumball.hit.kind === 'slide') });
      return;
    }
    if (d.hand) {
      s.preview([]);
      const to = d.hand.to;
      if (to && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) {
        const from = d.hand.start;
        if (d.hand.grips) {
          // Control points go by Move, which moves the ones that are picked.
          const w = (p: Vec3) => `w${p.map((v) => Number(v.toPrecision(15))).join(',')}`;
          void session.runLine(`Move ${w(from)} ${w(to)}`);
        } else {
          const ids = new Set(d.hand.ids);
          const objs = session.doc.objects.filter((o) => ids.has(o.id));
          void attempt(async () => void (await transform(session.ui, objs, translation(sub(to, from)), e.altKey || Boolean(flags.dragcopy))));
        }
        return;
      }
      // Not dragged after all: a click, which goes on as clicks do.
    }
    const v = s.viewAt(x, y);
    if (v >= 0) lastView.current = v;
    if (box) {
      const ids = s.pickBox(box.x0, box.y0, box.x1, box.y1, box.x1 < box.x0);
      setBox(null);
      // Control points inside the window are picked with it.
      if (!session.ask) {
        const inside = gripsIn(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1), Math.max(box.x0, box.x1), Math.max(box.y0, box.y1));
        if (inside.length || session.grips.size) session.ui.grips(inside, e.shiftKey ? 'add' : 'set');
      }
      session.giveBox(ids, e.shiftKey);
      return;
    }
    const a = session.ask;
    if (a?.kind === 'point') {
      const hit = s.world(x, y, snappingWith(e), a.from);
      if (!hit) return;
      // Ctrl and a click: this is only where the point stands; the next click, or a number, says how high above it.
      if ((e.ctrlKey || e.metaKey) && !a.along && !session.hold?.along) {
        session.holdTo({ along: { origin: hit.point, direction: s.cplane(hit.view).z } });
        session.say('Straight up from there: click how high, or type it.');
        return;
      }
      session.givePoint(hit.point);
      return;
    }
    if (a?.kind === 'edges') {
      const hit = s.pickEdge(x, y, a.target);
      const object = hit ? session.doc.objects.find((o) => o.id === hit.id) : null;
      if (hit && object?.brep) session.giveObject(object.id, { edge: object.brep.mesh.edgeIds?.[hit.line] ?? hit.line });
      return;
    }
    if (a?.kind === 'pick' || a?.kind === 'faces') {
      const hit = s.pickHit(x, y);
      if (hit) session.giveObject(hit.id, { point: hit.point, face: hit.face });
      return;
    }
    // Ctrl and Shift together pick a part: a corner, an edge or a face of a solid, a mesh or a SubD's cage.
    if (!a && e.shiftKey && (e.ctrlKey || e.metaKey)) {
      const hit = s.pickHit(x, y);
      const owner = hit ? session.doc.objects.find((o) => o.id === hit.id) : null;
      const rim = s.pickEdge(x, y, owner?.brep ? owner.id : null);
      const solid = owner?.brep ? owner : rim ? session.doc.objects.find((o) => o.id === rim.id) : null;
      if (solid?.brep && session.pickable(solid)) {
        // The corner nearest the pointer, where one is near that can be seen; then the edge; then the face.
        let corner: number | null = null;
        let nearest = 9;
        for (const [i, p] of solidCorners(solid.brep).entries()) {
          const at = s.screenOf(v, p);
          const far = at ? Math.hypot(at[0] - x, at[1] - y) : Number.POSITIVE_INFINITY;
          if (far < nearest && (view.display(v) === 'wireframe' || s.visibleAt(v, p))) [nearest, corner] = [far, i];
        }
        const picked = pickSolidPart(session, solid, { corner, rim: rim ? (solid.brep.mesh.edgeIds?.[rim.line] ?? rim.line) : null, face: hit?.id === solid.id ? hit.face : null });
        if (picked) session.say(picked);
        return;
      }
      if (hit && owner && (owner.mesh || owner.subd) && session.pickable(owner)) {
        const picked = pickPart(session, owner, hit.point, s.pixelSize(hit.view, hit.point) * 9);
        if (picked) session.say(picked);
        return;
      }
    }
    // A control point under the pointer is picked before the object it belongs to.
    if (!a) {
      const grip = gripAt(x, y);
      if (grip) {
        session.pickGrip(grip, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
        return;
      }
    }
    const keys = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
    // Where lines and points of several things lie on one another, a list asks which is meant.
    const under = flags.selectionmenu === false ? [] : session.choicesOf(s.pickAll(x, y));
    if (under.length > 1) {
      setChoices({ at: { x: e.clientX, y: e.clientY }, ids: under, keys });
      return;
    }
    session.giveObject(s.pick(x, y), {}, keys);
  };

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      scene.current?.wheel(e);
    };
    const noMenu = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', noMenu);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', noMenu);
    };
  }, [ready]);

  /* ---------------------------------------------------------------- files -- */

  const openFile = (merge: boolean) =>
    attempt(async () => {
      if (!merge) await session.leave();
      const file = await pickFile(OPEN_TYPES);
      if (!file) return;
      await openInto(session, file, merge);
      if (!merge) session.remember('saved-doc', session.doc);
      setTimeout(() => view.zoom(null, 'all'), 60);
    });
  const exportTo = (format: string) =>
    attempt(async () => {
      const objs = session.selected.size ? session.selection() : session.visible();
      session.busy = `Writing ${format.toUpperCase()}…`;
      bump();
      try {
        // Solids and surfaces go to the mesh formats as triangles fine enough to print (a hundredth of a millimetre).
        const out = await exportAs(session, format, objs, MESH_FORMATS.includes(format) ? { tolerance: 0.01 / UNIT_MM[session.doc.units] } : {});
        await host.save(out.name, out.data, out.mime);
        session.say(`Exported ${objs.length} object${objs.length === 1 ? '' : 's'} as ${format.toUpperCase()}.${out.note ? ` ${out.note}` : ''}`);
      } finally {
        session.busy = null;
        bump();
      }
    });
  /** Hands files to a command, one after another. */
  const useFiles = (files: readonly File[], command: string) =>
    attempt(async () => {
      for (const file of files) {
        if (command === 'graph') {
          await openInto(session, file, false);
          setTab('graph');
          continue;
        }
        session.handed = [file];
        await session.runLine(command);
        session.handed = [];
      }
    });
  const onDrop = (e: DragEvent) => {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    // Plugins made for Rhino or Grasshopper, with the libraries dropped along with them.
    if (files.some((f) => /\.(gha|rhp|yak|rhi)$/i.test(f.name))) {
      void takePlugins(plugins, files)
        .then((lines) => {
          for (const line of lines) session.say(line);
          setDialog({ name: 'plugins' });
        })
        .catch((error: unknown) => session.say(error instanceof Error ? error.message : String(error)));
      return;
    }
    // Files of a kind that can be used, all of the first one's kind: they are used together.
    const known = files.filter((f) => actionsFor(f.name).length);
    const kind = known[0] ? actionsFor(known[0].name).map(([, command]) => command) : [];
    const alike = known.filter((f) => actionsFor(f.name)[0]?.[1] === kind[0]);
    for (const f of files) if (!known.includes(f)) session.say(`${f.name} is of no kind that can be read here.`);
    if (alike.length) setDropped({ files: alike, x: e.clientX, y: e.clientY });
  };
  const saveModel = () => run('Save');
  const newModel = () => run('New');
  /** What a button of a toolbar runs: a command line, or several. */
  const runLines = (text: string) => void attempt(async () => void (await session.macro(text)));
  const bars = useMemo(() => toolbarsFrom(settings.toolbars), [settings.toolbars]);
  const barsNow = (next: readonly Toolbar[]) => setSettings({ ...settingsNow.current, toolbars: next });
  const barsAt = (place: Toolbar['place']) => bars.filter((t) => t.place === place);

  /* ------------------------------------------------------------------ keys -- */

  // A hidden command prompt comes up with the first letter typed, and goes again once the command is done.
  const promptShown = flags.commandprompt !== false || input !== '' || Boolean(session.ask) || Boolean(session.active);
  useEffect(() => {
    if (!promptShown && document.activeElement === commandLine.current) commandLine.current?.blur();
  }, [promptShown]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || popup || choices || dropped || document.querySelector('dialog[open]')) return;
      const t = e.target as HTMLElement | null;
      const inField = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') {
        if (session.ask || session.active) session.cancel();
        else session.select([]);
        setInput('');
        return;
      }
      if (inField && t !== commandLine.current) return;
      if (tab !== 'model') {
        const what = mod && !e.altKey ? settings.shortcuts[`${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`] : undefined;
        const work = { Undo: () => session.undo(), Redo: () => session.redo(), Save: () => saveModel(), Open: () => void openFile(false), New: () => newModel() }[what ?? ''];
        if (work) {
          e.preventDefault();
          work();
        }
        return;
      }
      const typed = t === commandLine.current && (commandLine.current?.value ?? '') !== '';
      // Tab holds the point to the way the pointer lies from the point before, until a click; Tab again lets it go.
      if (e.key === 'Tab' && !typed && session.ask?.kind === 'point' && !session.ask.along) {
        const from = session.ask.from;
        const way = from && pointer.current ? sub(pointer.current.p, from) : null;
        if (session.hold?.along) session.holdTo(null);
        else if (from && way && Math.hypot(...way) > 1e-12) session.holdTo({ along: { origin: from, direction: unit(way) } });
        else return;
        e.preventDefault();
        return;
      }
      // Alt and an arrow key moves what is selected a step (Page Up and Page Down: up and down); ten with Shift, a tenth with Ctrl.
      if (e.altKey && !session.active && !typed && (session.selected.size || session.parts.size || session.grips.size)) {
        const cp = view.cplane();
        const ways: Readonly<Record<string, Vec3>> = {
          ArrowLeft: scale(cp.x, -1),
          ArrowRight: cp.x,
          ArrowDown: scale(cp.y, -1),
          ArrowUp: cp.y,
          PageUp: cp.z,
          PageDown: scale(cp.z, -1),
        };
        const way = ways[e.key];
        if (way) {
          e.preventDefault();
          nudge(scale(way, (session.values.nudge || 1) * (e.shiftKey ? 10 : mod ? 0.1 : 1)));
          return;
        }
      }
      // Walking about: the arrow keys walk and turn, Page Up and Page Down rise and sink, until WalkAbout Off.
      if (flags.walkabout && !typed && !mod && !session.ask) {
        const step = Math.max((gridStep || 1) * 2, 1e-6);
        const steps: Readonly<Record<string, Parameters<typeof walked>[1]>> = { ArrowUp: 'Forward', ArrowDown: 'Back', ArrowLeft: 'TurnLeft', ArrowRight: 'TurnRight', PageUp: 'Up', PageDown: 'Down' };
        const how = steps[e.key];
        if (how) {
          e.preventDefault();
          view.setCamera(walked(view.camera(), how, how === 'TurnLeft' || how === 'TurnRight' ? 5 : e.shiftKey ? step * 5 : step));
          return;
        }
      }
      const key = e.key.toLowerCase();
      const shortcut =
        !typed && mod ? (settings.shortcuts[`${e.shiftKey ? 'shift+' : ''}${e.altKey ? 'alt+' : ''}${key}`] ?? null) : !mod && /^f\d+$/i.test(e.key) ? (settings.shortcuts[key] ?? null) : null;
      if (shortcut) {
        e.preventDefault();
        if (shortcut === 'Undo') session.undo();
        else if (shortcut === 'Redo') session.redo();
        else if (shortcut === 'Save') saveModel();
        else if (shortcut === 'Open') void openFile(false);
        else if (shortcut === 'New') newModel();
        else if (shortcut === "'Ortho") toggle('ortho');
        else if (shortcut === "'GridSnap") toggle('gridsnap');
        else void session.runLine(shortcut);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !session.ask && !session.active && !typed && (session.selected.size || session.parts.size || session.grips.size)) {
        e.preventDefault();
        // What is picked goes: objects, or without any the faces and control points.
        if (session.selection().length) session.ui.remove(session.selection());
        else void session.runLine('Delete');
        return;
      }
      if (t !== commandLine.current && e.key.length === 1 && !mod && !e.altKey) commandLine.current?.focus();
      if (t !== commandLine.current && (e.key === 'Enter' || (e.key === ' ' && !session.ask))) {
        e.preventDefault();
        submit('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ------------------------------------------------------------------- UI -- */

  if (!ready) return <p class="ns-loading tone-muted">Opening…</p>;

  const added = session.addedCommands();
  const everyCommand = added.length ? [...COMMANDS, ...added] : COMMANDS;
  const typedWord = input.trim().split(/\s+/)[0] ?? '';
  const suggestions = !ask && !session.active && typedWord ? [...findCommands(typedWord), ...added.filter((c) => c.name.toLowerCase().startsWith(typedWord.toLowerCase()))] : [];
  const paneList = scene.current?.panes() ?? FOUR_PANES;
  const viewNames = paneList.map((_, i) => scene.current?.viewTitle(i) ?? VIEW_NAMES[i] ?? 'Perspective');
  // A script may write a point or a distance here (Rhino.StatusBarPoint).
  const told = session.recall<{ point?: Vec3 | null; distance?: number | null }>('status-told');
  const shownCursor = cursor ? (settings.worldCoords ? cursor.p : toPlane(scene.current?.cplane(cursor.view) ?? WORLD_XY, cursor.p)) : null;
  const toggleSnap = (k: (typeof SNAPS)[number]) => {
    if (k === 'grid') return toggle('gridsnap');
    const next = new Set(snapKinds);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setSnapKinds(next);
    setSettings({ ...settings, snaps: [...next] });
  };

  const menus: Menu[] = [
    {
      label: 'File',
      items: [
        { label: 'New', keys: 'Ctrl+N', run: newModel },
        { label: 'Open…', keys: 'Ctrl+O', run: () => void openFile(false) },
        { label: 'Import…', run: () => void openFile(true) },
        { label: 'Examples', items: EXHIBITS.map((e) => ({ label: e.title, run: () => void session.runLine(`Examples ${e.id}`) })) },
        null,
        { label: 'Save', keys: 'Ctrl+S', run: saveModel },
        { label: 'Export', items: EXPORT_FORMATS.map((f) => ({ label: f.name, run: () => void exportTo(f.id) })) },
        null,
        { label: 'Layouts…', run: () => setDialog({ name: 'layouts' }) },
        { label: 'Print…', keys: 'Ctrl+P', run: () => run('Print') },
        { label: 'Render…', run: () => setDialog({ name: 'render' }) },
        { label: 'Texture lay-out…', run: () => setDialog({ name: 'uveditor' }) },
        null,
        { label: 'Notes…', run: () => setSide('notes') },
        { label: 'Options…', run: () => setDialog({ name: 'options' }) },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', keys: 'Ctrl+Z', run: () => session.undo(), off: !session.canUndo() },
        { label: 'Redo', keys: 'Ctrl+Y', run: () => session.redo(), off: !session.canRedo() },
        null,
        ...commandMenu('Edit', run),
        null,
        { label: 'Select', items: commandMenu('Select', run) },
      ],
    },
    { label: 'View', items: [...commandMenu('View', run), null, { label: 'Display', items: DISPLAY_MODES.map(([m, label]) => ({ label, on: mode === m, run: () => view.setDisplay(m) })) }] },
    ...(['Curve', 'Surface', 'Solid', 'SubD', 'Mesh', 'Drafting', 'Transform', 'Analyze', 'Render'] as const).map((g) => ({
      label: g === 'Drafting' ? 'Dimension' : g,
      items: g === 'Surface' ? [...commandMenu('Surface', run), null, ...commandMenu('Trim', run)] : commandMenu(g, run),
    })),
    {
      label: 'Tools',
      items: [
        { label: 'Macro editor…', run: () => setDialog({ name: 'macro' }) },
        { label: 'Python script…', run: () => setDialog({ name: 'python' }) },
        { label: 'RhinoScript…', run: () => setDialog({ name: 'rhinoscript' }) },
        { label: 'Plugins…', run: () => setDialog({ name: 'plugins' }) },
        { label: 'Options…', run: () => setDialog({ name: 'options' }) },
        null,
        ...commandMenu('Tools', run),
      ],
    },
    { label: 'Plugins', items: commandMenu('Plugins', run, everyCommand) },
    // Menus of one's own (Menus, Toolbar).
    ...barsAt('Menu').map((t) => ({ label: t.name, items: t.buttons.map((q) => ({ label: q.label, run: () => runLines(q.line) })) })),
    {
      label: 'Help',
      items: [
        { label: 'Manual', keys: 'F1', run: () => host.open('help') },
        { label: 'Command list', run: () => setSide('help') },
        { label: 'Command history…', keys: 'F2', run: () => setDialog({ name: 'history' }) },
        { label: 'Examples', items: EXHIBITS.map((e) => ({ label: e.title, run: () => void session.runLine(`Examples ${e.id}`) })) },
        null,
        { label: 'About NURBS Studio', run: () => setDialog({ name: 'about' }) },
      ],
    },
  ].filter((m) => m.items.length > 0);

  return (
    <div
      class="ns-app"
      data-testid="studio"
      data-state={session.busy ? 'busy' : session.active ? 'asking' : 'done'}
      onDragOver={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()}
      onDrop={onDrop}
    >
      <header class="ns-top">
        <span class="ns-brand">NURBS Studio</span>
        <MenuBar label="Menus" menus={menus} />
        <span class="ns-grow" />
        <input class="input input-small ns-title" aria-label="Model name" value={doc.title} onChange={(e) => session.setDoc((d) => ({ ...d, title: e.currentTarget.value }), false)} />
        <Segmented
          label="Workspace"
          value={tab}
          choices={[
            { value: 'model', label: 'Model' },
            { value: 'graph', label: 'Graph' },
          ]}
          onChange={setTab}
        />
        <button type="button" class="button button-small button-quiet" title="Light or dark" onClick={() => setSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })}>
          {settings.theme === 'dark' ? 'Light' : 'Dark'}
        </button>
      </header>

      {tab === 'model' && (
        <>
          <div class={`ns-cli${promptShown ? '' : ' is-away'}`}>
            <div class="ns-history" aria-live="polite" data-testid="ns-history">
              {(session.values.promptlines === 0 ? [] : session.log.slice(-(session.values.promptlines ?? 3))).map((h, i) => (
                <div key={`${session.log.length}-${i}`}>{h}</div>
              ))}
            </div>
            <form
              class="ns-prompt"
              onSubmit={(e) => {
                e.preventDefault();
                submit(input);
              }}
            >
              <label class="ns-prompt-label" for="ns-command-line">
                {promptOf(ask)}:
              </label>
              <input
                id="ns-command-line"
                ref={commandLine}
                class="input input-small ns-command-line"
                autoComplete="off"
                spellcheck={false}
                value={input}
                data-testid="ns-command-line"
                onInput={(e) => setInput(e.currentTarget.value)}
              />
              {ask?.kind === 'choice' &&
                ask.choices.map((c) => (
                  <button key={c} type="button" class={`button button-small${c === ask.value ? '' : ' button-quiet'}`} onClick={() => ask.resolve(c)}>
                    {c}
                  </button>
                ))}
              {(ask?.kind === 'point' || ask?.kind === 'number' || ask?.kind === 'objects') &&
                ask.options?.map((o) => (
                  <button key={o} type="button" class="button button-small button-quiet ns-option" onClick={() => submit(o.replace(/=.*$/, ''))}>
                    {o}
                  </button>
                ))}
              {(ask || session.active) && (
                <button type="button" class="button button-small button-quiet" onClick={() => session.cancel()}>
                  Cancel (Esc)
                </button>
              )}
              {session.busy && <span class="ns-busy">{session.busy}</span>}
            </form>
            {suggestions.length > 0 && (
              <ul class="ns-suggest" role="listbox" aria-label="Commands">
                {suggestions.map((c) => (
                  <li key={c.name}>
                    <button type="button" onClick={() => run(c.name)}>
                      <strong>{c.name}</strong> <span class="tone-muted">{c.help}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div class="ns-tabs" role="tablist" aria-label="Command groups" hidden={flags.ribbon === false}>
            {GROUPS.filter((g) => everyCommand.some((c) => c.group === g)).map((g) => (
              <button key={g} type="button" role="tab" aria-selected={group === g} class={`ns-tab${group === g ? ' is-on' : ''}`} onClick={() => setGroup(g)}>
                {g}
              </button>
            ))}
          </div>
          <div class="ns-commands" data-testid="ns-commands" hidden={flags.ribbon === false}>
            {clusters(group, everyCommand).map(([label, list]) => (
              <span class="ns-cluster" key={label}>
                {label && <span class="ns-cluster-name">{label}</span>}
                {list.map((c) => (
                  <button key={c.name} type="button" class={`ns-cmd${session.active === c.name ? ' is-on' : ''}`} title={c.help} onClick={() => run(c.name)} data-testid={`ns-cmd-${c.name}`}>
                    {c.name}
                  </button>
                ))}
              </span>
            ))}
          </div>
          {barsAt('Top').length > 0 && (
            <div class="ns-toolbars">
              {barsAt('Top').map((t) => (
                <ToolbarStrip key={t.name} bar={t} run={runLines} />
              ))}
            </div>
          )}
        </>
      )}

      <div class={`ns-main${tab === 'graph' ? ' is-graph' : flags.sidebar === false ? ' has-no-side' : ''}${tab === 'model' && flags.leftbar ? ' has-left' : ''}`}>
        {tab === 'graph' && <GraphPane session={session} onLooks={setGraphLooks} />}
        {tab === 'model' && flags.leftbar && (
          <aside class="ns-left" aria-label="Left sidebar" data-testid="ns-left">
            {barsAt('Left').map((t) => (
              <ToolbarStrip key={t.name} bar={t} run={runLines} />
            ))}
            {!barsAt('Left').length && <p class="tone-muted">ShowToolbar puts a toolbar here.</p>}
          </aside>
        )}
        <div class="ns-views">
          <canvas
            ref={canvas}
            class="ns-canvas3d"
            data-testid="ns-viewports"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={() => setCursor(null)}
            onDblClick={(e) => {
              const i = scene.current?.viewAt(local(e).x, local(e).y) ?? -1;
              if (i >= 0 && tab === 'model') setSingle((s) => (s === null ? i : null));
            }}
          />
          {tab === 'model' &&
            (single === null ? paneList.map((_, i) => i) : [single])
              .filter((i) => scene.current?.shows(i, 'title') !== false)
              .map((i) => {
                const pane = paneList[i] ?? FOUR_PANES[0];
                return (
                  <button
                    key={i}
                    type="button"
                    class={`ns-view-label${lastView.current === i ? ' is-active' : ''}${pane?.floating ? ' is-floating' : ''}`}
                    style={
                      single === null
                        ? { left: `calc(${(pane?.x ?? 0) * 100}% + 6px)`, top: `calc(${(pane?.y ?? 0) * 100}% + 6px)`, zIndex: pane?.floating ? 3 + (pane.z ?? 0) : 2 }
                        : { left: '6px', top: '6px' }
                    }
                    onClick={() => {
                      lastView.current = i;
                      setSingle((s) => (s === null ? i : null));
                    }}
                    title={single === null ? 'Show this view alone' : 'Show all the views'}
                  >
                    {viewNames[i]}
                    {scene.current?.isLocked(i) ? ' (locked)' : ''}
                  </button>
                );
              })}
          {tab === 'model' &&
            (single === null ? paneList.map((_, i) => i) : [single])
              .filter((i) => scene.current?.shows(i, 'title') !== false)
              .map((i) => {
                const pane = paneList[i] ?? FOUR_PANES[0];
                const shown = view.display(i);
                return (
                  <button
                    key={`menu-${i}`}
                    type="button"
                    class="ns-view-menu"
                    data-testid={`ns-view-menu-${i}`}
                    aria-haspopup="menu"
                    title="How this view is drawn, where it looks from, its construction plane"
                    style={
                      single === null
                        ? { left: `calc(${((pane?.x ?? 0) + (pane?.w ?? 1)) * 100}% - 8px)`, top: `calc(${(pane?.y ?? 0) * 100}% + 6px)`, zIndex: pane?.floating ? 3 + (pane.z ?? 0) : 2 }
                        : { left: 'calc(100% - 8px)', top: '6px' }
                    }
                    onClick={(e) => {
                      lastView.current = i;
                      setTick((n) => n + 1);
                      setPopup({ title: `${viewNames[i]}`, buttons: viewMenu(shown), x: e.clientX, y: e.clientY });
                    }}
                  >
                    {DISPLAY_MODES.find(([m]) => m === shown)?.[1] ?? shown} ▾
                  </button>
                );
              })}
          {tab === 'model' &&
            single === null &&
            paneList.map((pane, i) =>
              pane.floating ? (
                // A floating viewport is set off from what lies under it by a frame.
                <div
                  key={`frame-${i}`}
                  class="ns-view-frame"
                  style={{ left: `${pane.x * 100}%`, top: `${pane.y * 100}%`, width: `${pane.w * 100}%`, height: `${pane.h * 100}%`, zIndex: 2 + (pane.z ?? 0) }}
                />
              ) : null,
            )}
          {tab === 'model' && flags.viewporttabs && (
            <div class="ns-view-tabs" role="tablist" aria-label="Viewports" data-testid="ns-view-tabs">
              {viewNames.map((name, i) => (
                <button
                  key={`${name}-${i}`}
                  type="button"
                  role="tab"
                  aria-selected={lastView.current === i}
                  class={`ns-view-tab${lastView.current === i ? ' is-on' : ''}`}
                  onClick={() => {
                    // A tab brings its viewport forward alone; the tab of the one shown alone brings them all back.
                    setSingle((s) => (s === i ? null : i));
                    lastView.current = i;
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {box && (
            <div
              class={`ns-box${box.x1 < box.x0 ? ' is-crossing' : ''}`}
              style={{ left: `${Math.min(box.x0, box.x1)}px`, top: `${Math.min(box.y0, box.y1)}px`, width: `${Math.abs(box.x1 - box.x0)}px`, height: `${Math.abs(box.y1 - box.y0)}px` }}
            />
          )}
        </div>
        {tab === 'model' && flags.sidebar !== false && (
          <SidePanel
            session={session}
            side={side}
            onSide={setSide}
            mode={mode}
            view={view}
            analysis={analysis}
            onAnalysis={setAnalysis}
            run={run}
            settings={settings}
            onSettings={setSettings}
            openGraph={async (f) => {
              await openInto(session, f, false);
              setTab('graph');
            }}
          />
        )}
      </div>

      {calibrate > 0 && (
        <div class="ns-calibrate" data-testid="ns-calibrate" role="img" aria-label={`A bar ${calibrate} pixels long, to measure with a ruler`}>
          <span style={{ width: `${calibrate}px` }} />
          <small>Measure this bar on the screen with a ruler, and type its length in millimetres.</small>
        </div>
      )}
      {tab === 'model' &&
        barsAt('Floating').map((t) => (
          <ToolbarStrip
            key={t.name}
            bar={t}
            run={runLines}
            locked={Boolean(flags.toolbarlock)}
            onMove={(x, y) => barsNow(bars.map((b) => (b.name === t.name ? { ...b, x, y } : b)))}
            onHide={() => barsNow(bars.map((b) => (b.name === t.name ? { ...b, place: 'Hidden' } : b)))}
          />
        ))}
      <footer class="ns-status" data-testid="ns-status" hidden={flags.statusbar === false}>
        <button
          type="button"
          class="ns-coords"
          data-testid="ns-coords"
          title="Click to change between the construction plane's coordinates and the world's"
          onClick={() => setSettings({ ...settings, worldCoords: !settings.worldCoords })}
        >
          {settings.worldCoords ? 'World' : 'CPlane'} {shownCursor ? `${cursor?.snap ? `${SNAP_NAMES[cursor.snap as keyof typeof SNAP_NAMES] ?? cursor.snap}: ` : ''}${fmt(shownCursor)}` : 'x, y, z'}
        </button>
        <span class="tone-muted">{doc.units}</span>
        {ask?.kind === 'point' && ask.from && cursor && (
          <span class="ns-coords" data-testid="ns-far" title="How far the pointer is from the point before">
            ↦ {Number(Math.hypot(cursor.p[0] - ask.from[0], cursor.p[1] - ask.from[1], cursor.p[2] - ask.from[2]).toFixed(4))}
          </span>
        )}
        {(told?.point || typeof told?.distance === 'number') && (
          <span class="ns-coords" data-testid="ns-told" title="Written by a script">
            {told.point ? fmt(told.point) : ''} {typeof told.distance === 'number' ? Number(told.distance.toPrecision(7)) : ''}
          </span>
        )}
        <label class="ns-check">
          Layer
          <select class="select select-small" value={doc.layer} onChange={(e) => session.setDoc((d) => ({ ...d, layer: e.currentTarget.value }), false)}>
            {doc.layers.map((l) => (
              <option key={l.name} value={l.name}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <span class="ns-snaps" role="group" aria-label="Object snaps" hidden={flags.osnapbar === false}>
          <button type="button" class={`ns-snap${snapping.on ? ' is-on' : ''}`} aria-pressed={snapping.on} onClick={() => toggle('osnap')}>
            Osnap
          </button>
          {SNAPS.map((k) => (
            <button
              key={k}
              type="button"
              class={`ns-snap${snapping.kinds.has(k) ? ' is-on' : ''}`}
              aria-pressed={snapping.kinds.has(k)}
              title={k === 'grid' ? undefined : 'With the right button, while a point is asked for: only this one, for that point'}
              onClick={() => toggleSnap(k)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (k !== 'grid' && session.ask?.kind === 'point') session.submit(k);
              }}
            >
              {SNAP_NAMES[k]}
            </button>
          ))}
          {(
            [
              ['ortho', 'Ortho'],
              ['planar', 'Planar'],
              ['gumball', 'Gumball'],
              ['history', 'History'],
            ] as const
          ).map(([name, label]) => (
            <button key={name} type="button" class={`ns-snap${flags[name] ? ' is-on' : ''}`} aria-pressed={Boolean(flags[name])} onClick={() => toggle(name)}>
              {label}
            </button>
          ))}
        </span>
        <label class="ns-check">
          Grid
          <input
            class="input input-small ns-num-input"
            type="number"
            min={0.001}
            step={0.5}
            value={gridStep}
            onChange={(e) => {
              const grid = Math.max(0.001, Number(e.currentTarget.value) || 1);
              setGridStep(grid);
              setSettings({ ...settings, grid });
            }}
          />
        </label>
        {session.kindFilter && (
          <button
            type="button"
            class="ns-snap is-on"
            data-testid="ns-filter"
            title="Only these kinds of object can be picked. Click to pick anything again."
            onClick={() => void session.runLine('SelectionFilterNone')}
          >
            Filter: {session.kindFilter.join(', ')} ×
          </button>
        )}
        <span class="ns-grow" />
        <button
          type="button"
          class={`ns-snap${points ? ' is-on' : ''}`}
          aria-pressed={points}
          title="Show the control points of what is selected (F10, F11)"
          onClick={() => session.setFlag('points', !points)}
        >
          Points
        </button>
        <select
          class="select select-small"
          aria-label="Display"
          title="How all the views draw the model (each view’s own menu, beside its name, is for that view alone)"
          value={view.display()}
          data-testid="ns-display"
          onChange={(e) => view.setDisplay(e.currentTarget.value as DisplayMode, 'all')}
        >
          {DISPLAY_MODES.map(([m, label]) => (
            <option key={m} value={m}>
              {label}
            </option>
          ))}
        </select>
        <span class="tone-muted" data-testid="ns-count">
          {doc.objects.length} {doc.objects.length === 1 ? 'object' : 'objects'}
          {selected.size ? `, ${selected.size} selected` : ''}
        </span>
      </footer>

      {popup && <Popup popup={popup} run={runLines} onClose={() => setPopup(null)} />}
      {dropped && (
        <Popup
          popup={{
            title: `What to do with ${dropped.files.map((f) => f.name).join(', ')}`,
            buttons: actionsFor(dropped.files[0]?.name ?? '').map(([label, command]) => ({
              label: dropped.files.length > 1 ? `${label}: ${dropped.files.length} files` : `${label}: ${dropped.files[0]?.name}`,
              line: command,
            })),
            x: dropped.x,
            y: dropped.y,
          }}
          run={(command) => void useFiles(command === 'Open' ? dropped.files.slice(0, 1) : dropped.files, command)}
          onClose={() => setDropped(null)}
        />
      )}
      {choices && (
        <SelectionMenu
          at={choices.at}
          items={choices.ids.flatMap((id) => {
            const o = doc.objects.find((x) => x.id === id);
            return o ? [{ id, label: `${o.name || KIND_NAMES[o.kind]}, on ${o.layer}`, colour: o.colour ?? layerOf.get(o.layer)?.colour ?? '#8b949e' }] : [];
          })}
          onOver={setOver}
          onPick={(id) => {
            const { keys } = choices;
            setChoices(null);
            setOver(null);
            if (id) session.giveObject(id, {}, keys);
          }}
        />
      )}
      {asked && asked.drag.hit.kind !== 'slide' && <GumballNumber at={asked.at} kind={asked.drag.hit.kind} onClose={() => setAsked(null)} onGive={(n) => gumballBy(asked.drag, n)} />}
      {question && (
        <QuestionDialog
          q={question.q}
          onAnswer={(answer, quiet) => {
            question.resolve(answer, quiet);
            setQuestion(null);
          }}
        />
      )}
      {dialog && <Dialogs dialog={dialog} session={session} plugins={plugins} settings={settings} onSettings={setSettings} onClose={() => setDialog(null)} />}
    </div>
  );
}
