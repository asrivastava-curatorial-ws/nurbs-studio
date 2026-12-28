/**
 * What the parts of NURBS Studio agree on: the document, the questions a command may put to
 * the person (through the command line and the viewports), what a command is, and what the
 * window lends to commands (views, files, pictures).
 */

import type { Animation, Eye } from '../lib/nurbs/animate';
import type { Vec3 } from '../lib/nurbs/core';
import type { NodeData, SolveContext } from '../lib/nurbs/graph';
import type { HatchPattern } from '../lib/nurbs/hatch-patterns';
import type { HistoryMap } from '../lib/nurbs/history';
import type { Meshing } from '../lib/nurbs/meshing';
import type { Block, Layer, Look, Material, ModelObject, ObjectKind } from '../lib/nurbs/model';
import type { Plane } from '../lib/nurbs/more';
import type { NoteStyle } from '../lib/nurbs/notes';
import type { PythonDone, PythonJob } from '../lib/nurbs/py/host';
import type { GraphDoc } from '../ui/nodes';
import type { Pane } from './aim';
import type { Layout } from './layout';
import type { Reach } from './reach';
import type { Analysis, CameraState, DisplayMode, ViewName, ViewPart, Wallpaper } from './view';

export type Units = 'mm' | 'cm' | 'm' | 'in' | 'ft';

export interface Named {
  readonly views: Readonly<Record<string, CameraState>>;
  readonly cplanes: Readonly<Record<string, Plane>>;
  readonly selections: Readonly<Record<string, readonly string[]>>;
  /** Layer states: which layers were on, locked and what colour, kept under a name. */
  readonly layers?: Readonly<Record<string, readonly Layer[]>>;
  /** Named positions: objects as they stood, kept under a name, to be put back so. */
  readonly positions?: Readonly<Record<string, readonly ModelObject[]>>;
}

/** A model: everything saved in a .nurbs.json file. */
/** The ways a viewport can show the model, and what each is called. */
export const DISPLAY_MODES: readonly (readonly [DisplayMode, string])[] = [
  ['wireframe', 'Wireframe'],
  ['shaded', 'Shaded'],
  ['rendered', 'Rendered'],
  ['ghosted', 'Ghosted'],
  ['xray', 'X-Ray'],
  ['technical', 'Technical'],
  ['pen', 'Pen'],
  ['arctic', 'Arctic'],
];

export interface Doc {
  readonly version: 2;
  readonly title: string;
  readonly units: Units;
  /** Absolute tolerance, in model units: how near counts as touching. */
  readonly tolerance: number;
  /** The angle, in degrees, below which directions count as the same when curves are refitted (1 unless told). */
  readonly angleTolerance?: number;
  /** Kept with the model for Rhino's sake; nothing is measured by it. */
  readonly relativeTolerance?: number;
  /** With how many decimals lengths and coordinates are shown; each place has its own number when none is told. */
  readonly precision?: number;
  readonly objects: readonly ModelObject[];
  readonly layers: readonly Layer[];
  /** The current layer: where new objects go. */
  readonly layer: string;
  readonly blocks: readonly Block[];
  readonly history: HistoryMap;
  readonly named: Named;
  readonly graph: GraphDoc<NodeData>;
  readonly layouts: readonly Layout[];
  /** Free notes kept with the model (the Notes panel). */
  readonly notes: string;
  /** How long dashes are drawn: 1 is as the linetypes are defined. */
  readonly linetypeScale?: number;
  /** Text kept with the model under keys of one's own choosing (SetDocumentUserText). */
  readonly user?: Readonly<Record<string, string>>;
  /** How shapes are made into the triangles they are drawn and exported with; none for the kernel's own quick way. */
  readonly meshing?: Meshing;
  /** Which program and version of a file the model was opened from ("Rhino 8"). */
  readonly origin?: { readonly format: string; readonly version: string };
  /** How renders are set up: size, samples, sun, floor and background (see render.ts). */
  readonly render?: unknown;
  /** Pictures kept inside the model: textures, pictures standing in the model, a view's backdrop. */
  readonly images?: readonly DocImage[];
  /** Materials kept by name, to give to objects and layers. */
  readonly materials?: readonly Material[];
  /** How an animation is set up (see commands/animation.ts): what moves, the view it was set up from, and the frame shown. */
  readonly animation?: Animation & { readonly base: Eye; readonly at: number; readonly strength: number };
  /** Models lent to this one (Worksession): each by name, with whether it is shown. */
  readonly attached?: readonly { readonly name: string; readonly hidden?: boolean }[];
  /** Only what of the lent models touches this box is shown; the rest is kept aside (LimitReferenceModel). */
  readonly refLimit?: { readonly min: Vec3; readonly max: Vec3; readonly aside: readonly ModelObject[] };
  /** Annotation styles: how text, leaders and dimensions are drawn; new ones take the current style. */
  readonly styles?: readonly NoteStyle[];
  readonly style?: string;
  /** Hatch patterns of its own, beside those that come with the app, and the one hatches take when none is named. */
  readonly hatchPatterns?: readonly HatchPattern[];
  readonly hatchPattern?: string;
  /** A block opened for editing where one of its instances stands: its objects are in the model as ordinary objects until it is closed (BlockEdit). */
  readonly blockEdit?: { readonly block: string; readonly instance: string; readonly ids: readonly string[]; readonly matrix: readonly number[] };
  /** The point of the model that is put at the insertion point when the model is placed in another as a block (ModelBasepoint). */
  readonly basepoint?: Vec3;
  /** The layer new dimensions are put on, whatever layer is current (SetDimensionLayer). */
  readonly dimLayer?: string;
  /** The IGES level each layer is written on (SetIgesLayerLevelMap). */
  readonly igesLevels?: Readonly<Record<string, number>>;
  /** Where on the Earth the model stands, for the sun: degrees north and east, and which way north lies (degrees round from the y axis towards x). */
  readonly place?: { readonly latitude: number; readonly longitude: number; readonly north: number; readonly zone: number };
}

/** The angle below which directions count as the same, in degrees. */
export const angleTolerance = (d: Pick<Doc, 'angleTolerance'>): number => d.angleTolerance ?? 1;

/** A picture kept inside the model. */
export interface DocImage {
  readonly id: string;
  readonly name: string;
  readonly mime: string;
  /** The file's bytes, as base64. */
  readonly data: string;
  readonly width: number;
  readonly height: number;
}

export type Ask =
  | {
      readonly kind: 'point';
      readonly prompt: string;
      readonly from: Vec3 | null;
      readonly optional: boolean;
      readonly preview?: (p: Vec3) => Look[];
      /** The point lies on the line this way from the point before: a number typed is a distance along it. */
      readonly along?: Vec3;
      /** Words that may be typed or clicked instead of giving a point, as Rhino's command-line options are. */
      readonly options?: readonly string[];
      readonly resolve: (p: Vec3 | string | null) => void;
    }
  | {
      readonly kind: 'number';
      readonly prompt: string;
      readonly value: number;
      readonly min?: number;
      readonly max?: number;
      readonly options?: readonly string[];
      readonly resolve: (n: number | string) => void;
    }
  | { readonly kind: 'choice'; readonly prompt: string; readonly choices: readonly string[]; readonly value: string; readonly resolve: (c: string) => void }
  | { readonly kind: 'text'; readonly prompt: string; readonly value: string; readonly resolve: (t: string) => void }
  | {
      readonly kind: 'objects';
      readonly prompt: string;
      readonly kinds: readonly ObjectKind[];
      readonly min: number;
      readonly max: number;
      readonly picked: readonly string[];
      /** Members of groups are picked one by one, not the whole group at a click. */
      readonly apart?: boolean;
      /** Words that may be typed or clicked while picking. */
      readonly options?: readonly string[];
      readonly resolve: (o: ModelObject[] | string) => void;
    }
  | { readonly kind: 'pick'; readonly prompt: string; readonly kinds: readonly ObjectKind[]; readonly optional: boolean; readonly resolve: (r: { object: ModelObject; point: Vec3 } | null) => void }
  | { readonly kind: 'edges'; readonly prompt: string; readonly target: string | null; readonly picked: readonly number[]; readonly resolve: (r: { object: ModelObject; edges: number[] }) => void }
  | { readonly kind: 'faces'; readonly prompt: string; readonly target: string; readonly picked: readonly number[]; readonly resolve: (faces: number[]) => void };

/** The views, as commands see them.  `view` left out means the one last worked in. */
export interface ViewControl {
  active(): number;
  name(view?: number): ViewName;
  set(name: ViewName, view?: number): void;
  isParallel(view?: number): boolean;
  setParallel(parallel: boolean, view?: number): void;
  cplane(view?: number): Plane;
  setCPlane(plane: Plane, scope?: 'active' | 'all'): void;
  camera(view?: number): CameraState;
  setCamera(state: CameraState, view?: number): void;
  /** Fills views with a box of the model; null zooms to everything shown. */
  zoom(box: { min: Vec3; max: Vec3 } | null, scope?: 'active' | 'all'): void;
  orbit(angle: number, view?: number): void;
  grid(on: boolean): void;
  maximise(view: number | null): void;
  /** Makes a view the one worked in. */
  activate(view: number): void;
  /** Moves a view sideways and up by parts of its width and height. */
  pan(dx: number, dy: number, view?: number): void;
  /** Magnifies a view about its middle: 2 shows half as much. */
  magnify(factor: number, view?: number): void;
  /** Ids of the objects drawn inside (or touching) the rectangle between two model points, as the view sees them; null without a window. */
  inWindow(a: Vec3, b: Vec3, crossing: boolean): string[] | null;
  /** Where a model point falls in a view, in pixels; null when it cannot be told. */
  screenOf(p: Vec3, view?: number): readonly [number, number] | null;
  /** How big a view is on the screen, in pixels across and down. */
  size(view?: number): readonly [number, number];
  /** How many viewports there are. */
  count(): number;
  /** Where each viewport sits in the view area (left, top, width, height from 0 to 1), and whether it floats over the others. */
  panes(): readonly Pane[];
  /** Lays the viewports out anew: views are added (looking as the view `from` does) or the last ones closed until there is one for each pane. */
  setPanes(panes: readonly Pane[], from?: number): void;
  /** Closes one viewport; those after it move up one. */
  close(view: number): void;
  /** Keeps a viewport as it is against the mouse (LockViewport); with no `on`, says whether it is kept. */
  locked(view?: number, on?: boolean): boolean;
  /** Goes back to where the view's camera stood before its last change (or forward again); false when there is nowhere to go. */
  undoView(view?: number): boolean;
  redoView(view?: number): boolean;
  /** A background of two colours for a viewport, top and bottom; null takes it away.  Called with a view alone it reads. */
  background(view?: number, colours?: readonly [string, string] | null): readonly [string, string] | null;
  /** Shows a viewport as a picture of depth; with no `on`, says whether it is shown so. */
  depth(view?: number, on?: boolean): boolean;
  /** How much room zooming to the model leaves round it: 1 fills the view to its edge. */
  zoomBorder(factor?: number): number;
  /** How a view is drawn: the active one unless another is named. */
  display(view?: number): DisplayMode;
  /** Draws the active view, another, or all of them another way. */
  setDisplay(mode: DisplayMode, view?: number | 'all'): void;
  analysis(a: Analysis): void;
  analysisRange(): [number, number] | null;
  picture(view: number, width: number, height: number): Promise<Blob | null>;
  /** Whether a part of one view is shown (its grid, the axes of the grid, the world's axes, its title); with `on`, shows or hides it. */
  shows(part: ViewPart, view?: number, on?: boolean): boolean;
  /** What a view is called: the side it looks from, until it is given a name of its own. */
  title(view?: number, title?: string): string;
  /** The picture behind everything in a view; null takes it away.  Called with a view alone it reads. */
  wallpaper(view?: number, w?: Wallpaper | null): Wallpaper | null;
  /** The model point under a point of a view (pixels from its upper left corner), on the plane facing the eye just before the model. */
  worldAt(x: number, y: number, view?: number): Vec3;
  /** Where the pointer is: the view it is over, the pixels from that view's upper left corner and from the screen's, and the model point it gives; null while it is over none. */
  pointer(): { readonly view: number; readonly x: number; readonly y: number; readonly screen: readonly [number, number]; readonly point: Vec3 } | null;
  /** Draws a view at once and waits until that is done; false without a window. */
  draw(view?: number): boolean;
}

export interface CommandUI {
  /** With `along` the point is held to the line that way from the point before, and a number typed is a distance along it. */
  point(prompt: string, o?: { from?: Vec3 | null; preview?: (p: Vec3) => Look[]; optional?: boolean; along?: Vec3 }): Promise<Vec3 | null>;
  /** A point, or one of the options typed or clicked instead (returned as its name). */
  pointOr<T extends string>(prompt: string, options: readonly T[], o?: { from?: Vec3 | null; preview?: (p: Vec3) => Look[]; optional?: boolean; along?: Vec3 }): Promise<Vec3 | T | null>;
  number(prompt: string, value: number, o?: { min?: number; max?: number }): Promise<number>;
  /** A number, or one of the options typed or clicked instead (returned as its name). */
  numberOr<T extends string>(prompt: string, value: number, options: readonly T[], o?: { min?: number; max?: number }): Promise<number | T>;
  choice<T extends string>(prompt: string, choices: readonly T[], value: T): Promise<T>;
  /** Objects picked, typed or selected beforehand.  `words` may be typed or clicked meanwhile: `said` does what each asks for and the picking goes on, unless it answers true; `state` tells how they stand. */
  objects(
    prompt: string,
    kinds: readonly ObjectKind[],
    o?: { min?: number; max?: number; apart?: boolean; words?: readonly string[]; said?: (word: string) => unknown; state?: () => string },
  ): Promise<ModelObject[]>;
  /** An object clicked and the point on it where it was clicked; null when Enter ends an optional pick. */
  pickOn(prompt: string, kinds: readonly ObjectKind[], o?: { optional?: boolean }): Promise<{ object: ModelObject; point: Vec3 } | null>;
  /** Edges of one polysurface or solid: clicked, typed by number, or "all" (an empty list). */
  edges(prompt: string): Promise<{ object: ModelObject; edges: number[] }>;
  /** Faces of a polysurface, clicked or typed by number. */
  faces(prompt: string, object: ModelObject): Promise<number[]>;
  /** Which way the view last worked in looks: what Trim, Split and Project cut along. */
  viewDirection(): Vec3;
  /** About how big the model is, so cutters made from curves reach right through it. */
  modelSize(): number;
  text(prompt: string, value: string): Promise<string>;
  add(objects: readonly ModelObject[]): void;
  replace(old: readonly ModelObject[], next: readonly ModelObject[]): void;
  remove(objects: readonly ModelObject[]): void;
  message(text: string): void;
  /** While it is on, what commands say is not written in the command history (for scripts that use them). */
  hush(on: boolean): void;
  /** What the command history holds, oldest first; with `clear`, forgets it after. */
  history(clear?: boolean): readonly string[];
  /** How many commands are running, one inside another. */
  running(): number;
  layer(): string;
  busy<T>(label: string, job: Promise<T>): Promise<T>;
  /** Hand a picture or file to the person. */
  save(name: string, data: string | Uint8Array, mime: string): Promise<void>;
  setDisplay(mode: string): void;
  zoomExtents(): void;
  maximise(view: number | null): void;
  undo(): void;
  redo(): void;
  select(ids: readonly string[]): void;
  selection(): ModelObject[];
  all(): ModelObject[];
  setPoints(on: boolean): void;
  setMaterial(objects: readonly ModelObject[], m: Material): void;
  picture(): Promise<void>;
  /** Runs a script in Python; what it asks of Rhino is done by what the context has for it. */
  python(job: PythonJob, ctx: SolveContext): Promise<PythonDone>;
  /** Takes the answers still waiting on the typed line, for a script's own questions.  Given words, it puts them back at the front of the line instead. */
  typed(back?: readonly string[]): string[];
  /** Makes all that the running command changes one step of Undo, however many changes it makes. */
  oneStep(): void;
  /** How often the window draws while a script works: now and then ('paced'), not until it is told to ('held'), or after each change (null).  Answers whether it drew at all before. */
  drawing(how?: 'paced' | 'held' | null): boolean;
  /** True when there is a command of that name (its own name or another it goes by). */
  hasCommand(name: string): boolean;
  /** True for what is thrown when a question is cancelled (Esc): it ends the command, and is no mistake of it. */
  cancelled(error: unknown): boolean;
  /** Takes the script handed over by the script editor, if one was. */
  scriptText(): string | null;
  /** True once Esc was pressed while the command runs: commands that are busy for long without asking look at it. */
  stopped(): boolean;
  /** Waits so many thousandths of a second (between the frames of an animation, say). */
  wait(ms: number): Promise<void>;
  /** The construction plane of the view last worked in: where flat things are drawn. */
  cplane(): Plane;
  readonly view: ViewControl;
  /** The whole model, to read. */
  doc(): Doc;
  /** Changes the model (layers, blocks, units, named views…); one step of Undo unless told otherwise. */
  change(edit: (d: Doc) => Doc, remember?: boolean): void;
  /** Remembers how objects were made, so they are made again when what they came from changes (History). */
  record(children: readonly ModelObject[], op: string, inputs: readonly ModelObject[], args?: Readonly<Record<string, unknown>>): void;
  pickFile(accept: string): Promise<File | null>;
  /** Opens one of the window's dialogs or panels (options, macros, layouts, plugins, render…). */
  open(what: string, detail?: unknown): void;
  /** Runs a command line as if typed, and waits for it: "Line 0,0,0 10,0,0". */
  run(line: string): Promise<void>;
  /** The objects made by the command that ran last. */
  last(): ModelObject[];
  /** Things drawn over the model that are not part of it (naked edges, directions, graphs); null takes them away. */
  overlay(key: string, looks: readonly Look[] | null): void;
  /** Modes that are on or off: ortho, gridsnap, planar, osnap, gumball, grid, history, flat… */
  flag(name: string): boolean;
  setFlag(name: string, on: boolean): void;
  /** Settings that are numbers: grid (the snap spacing), gridlines, nudge… */
  value(name: string): number;
  setValue(name: string, v: number): void;
  /** Something a command wants to find again next time it runs in this window (the plane before, the last radius…). */
  memo<T>(key: string, value?: T): T | undefined;
  /** The kinds of object that may be picked; null lets all be.  Called with a value it sets the filter. */
  filter(kinds?: readonly ObjectKind[] | null): readonly ObjectKind[] | null;
  /** Objects kept for Paste. */
  clipboard(objects?: readonly ModelObject[]): readonly ModelObject[];
  /** What was selected before the selection last changed (SelPrev). */
  previous(): readonly string[];
  /** Objects whose picture in the active view lies inside (or, crossing, touches) the rectangle between two points. */
  inWindow(a: Vec3, b: Vec3, crossing: boolean): ModelObject[];
  /** Control points picked one by one, as "<object id>#<number>".  Called with keys it sets, adds to or toggles the pick. */
  grips(keys?: readonly string[], how?: 'set' | 'add' | 'toggle'): readonly string[];
  /** Objects whose control points stay shown when they are not selected.  Called with ids it sets them. */
  pointsFor(ids?: readonly string[]): readonly string[];
  /** Control points hidden from view and from picking.  Called with keys it sets them. */
  hiddenGrips(keys?: readonly string[]): readonly string[];
  /** Faces, edges and vertices of meshes and SubD cages picked, by object id.  Called with a map it sets them. */
  parts(next?: ReadonlyMap<string, Parts>): ReadonlyMap<string, Parts>;
  /** Where a model point falls in the view worked in, in pixels from the view's top left; null without a window. */
  screenOf(p: Vec3): readonly [number, number] | null;
  /** Forgets every step of Undo and Redo; answers with how many there were. */
  clearUndo(): number;
  /** The command that ran last (not counting Repeat). */
  lastCommand(): string | null;
  /** The commands run in this window, each once, the latest first. */
  usedCommands(): readonly string[];
  /** How often each command was run, by name. */
  usage(): Readonly<Record<string, number>>;
  /** Asks before something is lost.  A question told not to be asked again is answered as it was then; where there is no window the first choice is taken. */
  question(id: string, q: Question): Promise<string>;
  /** Before the model is put aside for another: asks whether to save it first, if it has changes that are in no file. */
  leave(): Promise<void>;
  /** The model as it was before each step that Undo can take back, oldest first. */
  past(): readonly Doc[];
  /** Puts every mode and number setting back as a new window has it (Reset). */
  resetSwitches(): void;
  /** What the person has set up to their liking, where the window keeps such things; null where it does not. */
  settings(): NonNullable<Host['settings']> | null;
  /** The computer the window stands on: its folders, clipboard, screen and the plugins loaded; null where there is no window. */
  computer(): Computer | null;
  /** The files that scripts and plugins in C# and Visual Basic may use, and what they have written. */
  reach(): Reach;
}

/**
 * Parts of one object picked: faces by number, and corners by number.  Edges of a mesh or SubD cage are
 * named by the numbers of their two ends (`edges`), those of a solid by a number of their own (`rims`).
 */
export interface Parts {
  readonly faces?: readonly number[];
  readonly edges?: readonly (readonly [number, number])[];
  readonly rims?: readonly number[];
  readonly vertices?: readonly number[];
}

export type CommandGroup = 'Curve' | 'Surface' | 'Solid' | 'Trim' | 'SubD' | 'Mesh' | 'Transform' | 'Drafting' | 'Edit' | 'Select' | 'View' | 'Analyze' | 'Render' | 'Tools' | 'Plugins';

export interface Command {
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly group: CommandGroup;
  /** The submenu it sits in within its group's menu. */
  readonly menu?: string;
  readonly help: string;
  run(ui: CommandUI): Promise<void>;
}

/** What a session can reach of the computer through the window. */
export interface Computer {
  /** Asks for a folder, in the system's own window; null when none was chosen.  What is chosen can be looked into from then on. */
  chooseFolder(start?: string): Promise<string | null>;
  /** The files of a folder that was chosen, by name; an error for one that was not. */
  files(folder: string): Promise<readonly string[]>;
  /** One file of a folder that was chosen. */
  file(folder: string, name: string): Promise<File>;
  /** Asks for files, several at once. */
  pickFiles(accept: string): Promise<File[]>;
  /** The folder that saving windows open in; given one, sets it. */
  workingFolder(folder?: string): string;
  /** The folder the program is in; null in a browser. */
  programFolder(): Promise<string | null>;
  readClipboard(): Promise<string>;
  writeClipboard(text: string): Promise<void>;
  /** The width and height of the screen, in pixels. */
  screen(): readonly [number, number];
  /** What the program runs on. */
  readonly system: { readonly name: string; readonly processor: string };
  plugins(): readonly { readonly id: string; readonly name: string; readonly on: boolean }[];
  usePlugin(id: string, on: boolean): Promise<void>;
}

/** What the window lends to a session: the views, files and pictures.  Tests use a stand-in. */
export interface Host {
  readonly view: ViewControl;
  viewDirection(): Vec3;
  /** Saves a file; false when the person chose not to after all. */
  save(name: string, data: string | Uint8Array, mime: string): Promise<unknown>;
  pickFile(accept: string): Promise<File | null>;
  setPoints(on: boolean): void;
  open(what: string, detail?: unknown): void;
  /** What the person has set up to their liking (theme, aliases, keys, snaps…), to read and to put back (OptionsExport, OptionsImport, Reset). */
  readonly computer?: Computer;
  settings?: { get(): Readonly<Record<string, unknown>>; set(next: Readonly<Record<string, unknown>>): void; reset(): void };
  /** Python, where the window (or a test) has it to give. */
  python?(job: PythonJob, ctx: SolveContext): Promise<PythonDone>;
  /** Asks something in a window of its own, with a box to tick for "do not ask again". */
  question?(q: Question): Promise<{ readonly answer: string | null; readonly quiet: boolean }>;
  /** Told of each notice as it is made, with how many seconds were worked (Alerter). */
  noticed?(notice: Notice, seconds: number): void;
}

/** Something to tell once it has happened: long work ended, a file saved, something gone wrong. */
export interface Notice {
  readonly at: number;
  readonly text: string;
  readonly kind: 'done' | 'problem' | 'file';
}
/** A question the window asks before something is lost.  The first choice is what is done where nobody can be asked. */
export interface Question {
  readonly title: string;
  readonly text: string;
  readonly choices: readonly string[];
}
