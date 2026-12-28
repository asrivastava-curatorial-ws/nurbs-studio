/**
 * NURBS Studio's graph, in the manner of Grasshopper: components joined by wires, each input a
 * tree of branches of items, matched the longest-list way, with sliders, panels, toggles and
 * references to modelled objects, and maths, lists, vectors, curves, surfaces, solids
 * (through OpenCascade), transforms and script components.  Evaluation is async because solids
 * and scripts run in workers.
 */

import {
  add,
  applyMatrix,
  arc,
  circle,
  circleThrough,
  closestParam,
  cross,
  curveDomain,
  curveEnds,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  divideByLength,
  dot,
  edgeSurface,
  extrude,
  length,
  line,
  loft,
  type Matrix,
  curve as makeCurve,
  mirror,
  type NurbsCurve,
  type NurbsSurface,
  perpendicular,
  planeSurface,
  polygon as polygonCurve,
  polyline,
  rebuildCurve,
  rebuildSurface,
  reverseCurve,
  revolve,
  rotation,
  scale,
  scaling,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  surfaceThroughPoints,
  transformCurve,
  transformSurface,
  translation,
  uniformKnots,
  unit,
  type Vec3,
} from './core';
import { makeNonPeriodic } from './extra';
import { changedOver, wantsOther } from './graph-swap';
import type { TriMesh } from './mesh';
import { meshVolume } from './mesh';
import type { Material } from './model';
import { kinks, rectangleIn, reparam, roundCorners } from './more';
import { type Note, transformNote } from './notes';
import type { OcShape } from './occt';
import type { Goal } from './physics';
import type { PythonDone, PythonJob } from './py/host';
import { curveThrough } from './splines';
import type { Cage } from './subd';
import { sweepAlong } from './sweeps';

/* ---------------------------------------------------------------- values -- */

export interface Plane {
  readonly t: 'plane';
  readonly o: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
}

/** A range of numbers. */
export interface Dom {
  readonly a: number;
  readonly b: number;
}

/** One source of a field of force; `bounds` is the box outside which it does nothing. */
export type FieldPart = { readonly bounds?: { readonly min: Vec3; readonly max: Vec3 } } & (
  | { readonly kind: 'point'; readonly at: Vec3; readonly charge: number; readonly decay: number }
  | { readonly kind: 'line'; readonly a: Vec3; readonly b: Vec3; readonly charge: number }
  | { readonly kind: 'spin'; readonly plane: Plane; readonly strength: number; readonly radius: number; readonly decay: number }
  | { readonly kind: 'vector'; readonly a: Vec3; readonly b: Vec3 }
);

export type Value =
  | number
  | string
  | boolean
  | { readonly t: 'pt'; readonly p: Vec3 }
  | { readonly t: 'vec'; readonly v: Vec3 }
  | { readonly t: 'crv'; readonly c: NurbsCurve }
  | { readonly t: 'srf'; readonly s: NurbsSurface }
  | { readonly t: 'brep'; readonly b: OcShape }
  | Plane
  | { readonly t: 'dom'; readonly a: number; readonly b: number }
  | { readonly t: 'line'; readonly a: Vec3; readonly b: Vec3 }
  /** A mesh; `colours` are red, green, blue (0 to 1) for each vertex, `faces` its faces of four or more corners when it has any. */
  | { readonly t: 'mesh'; readonly m: TriMesh; readonly colours?: readonly number[]; readonly faces?: readonly (readonly number[])[] }
  /** Nothing where something was expected (Grasshopper's null). */
  | { readonly t: 'null' }
  | { readonly t: 'cx'; readonly re: number; readonly im: number }
  /** A date and time of day, as milliseconds since the start of 1970, with no time zone to it. */
  | { readonly t: 'time'; readonly ms: number }
  /** A matrix of numbers, row after row. */
  | { readonly t: 'matrix'; readonly rows: number; readonly cols: number; readonly v: readonly number[] }
  /** A transformation: a move, a turn, a scaling or any mix of them. */
  | { readonly t: 'xform'; readonly m: Matrix }
  | { readonly t: 'dom2'; readonly u: Dom; readonly v: Dom }
  /** A box standing on a plane, by its extent along the plane's x, y and z. */
  | { readonly t: 'box'; readonly plane: Plane; readonly x: Dom; readonly y: Dom; readonly z: Dom }
  /** A box of eight free corners: four round the foot (x0y0, x1y0, x1y1, x0y1), then the four above them. */
  | { readonly t: 'tbox'; readonly c: readonly Vec3[] }
  /** Many points as one thing: x, y, z after x, y, z; `colours` are red, green, blue (0 to 1) for each. */
  | { readonly t: 'cloud'; readonly p: readonly number[]; readonly colours?: readonly number[] }
  | { readonly t: 'subd'; readonly cage: Cage }
  | { readonly t: 'field'; readonly parts: readonly FieldPart[] }
  | { readonly t: 'material'; readonly m: Material }
  | { readonly t: 'group'; readonly items: readonly Value[]; readonly name?: string }
  /** Text, a dimension, a leader, a dot or a hatch. */
  | { readonly t: 'note'; readonly n: Note }
  /** What a physics solver is asked to bring about. */
  | { readonly t: 'goal'; readonly g: Goal }
  /** A face of a mesh: three or four vertex numbers. */
  | { readonly t: 'face'; readonly v: readonly number[] }
  /** Something a plugin made that only plugins understand: carried from one of its components to the next as it is. */
  | { readonly t: 'thing'; readonly v: unknown; readonly name: string }
  /** Geometry with a look of its own in the viewports (Custom Preview), or with text kept under keys (which goes with it when it is baked). */
  | { readonly t: 'shown'; readonly v: Value; readonly colour?: string; readonly material?: Material; readonly width?: number; readonly user?: Readonly<Record<string, string>> };

export const NULL: Value = { t: 'null' };
export const isNull = (v: Value | undefined): boolean => v === undefined || (typeof v === 'object' && v.t === 'null');

export interface Branch {
  readonly path: readonly number[];
  readonly items: readonly Value[];
}
export type Tree = readonly Branch[];

export const single = (items: readonly Value[], path: readonly number[] = [0]): Tree => [{ path, items }];
export const pathKey = (p: readonly number[]) => `{${p.join(';')}}`;

export const pt = (p: Vec3): Value => ({ t: 'pt', p });
export const vec = (v: Vec3): Value => ({ t: 'vec', v });
export const crv = (c: NurbsCurve): Value => ({ t: 'crv', c });
export const srf = (s: NurbsSurface): Value => ({ t: 'srf', s });
export const XY: Plane = { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Text as a number: one written out, or a small sum such as -0.5 * PI, as Grasshopper takes them. */
export function reckoned(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  if (Number.isFinite(n)) return n;
  if (t.length > 200 || !/^[\d\s.()+\-*/^%,a-z]+$/i.test(t) || !/\d|\bpi\b/i.test(t)) return null;
  try {
    const v = evaluateExpression(t, {});
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}
/** Values turned into what an input wants (Grasshopper's casting). */
export const asNumber = (v: Value | undefined): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v && typeof v === 'object' && v.t === 'time') return v.ms / 86400000;
  if (v && typeof v === 'object' && v.t === 'cx' && v.im === 0) return v.re;
  if (typeof v === 'string') {
    const n = reckoned(v);
    if (n !== null) return n;
  }
  if (v && typeof v === 'object' && v.t === 'dom') return v.b - v.a;
  throw new Error(`Expected a number, got ${describe(v)}.`);
};
export const asBool = (v: Value | undefined): boolean => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : typeof v === 'string' ? /^(true|yes|1)$/i.test(v.trim()) : Boolean(v));
export function asPoint(v: Value | undefined): Vec3 {
  if (v && typeof v === 'object') {
    if (v.t === 'pt') return v.p;
    if (v.t === 'vec') return v.v;
    if (v.t === 'plane') return v.o;
  }
  if (typeof v === 'string') {
    const n = v
      .replace(/[{}()]/g, '')
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number);
    if (n.length >= 2 && n.every(Number.isFinite)) return [n[0] as number, n[1] as number, n[2] ?? 0];
  }
  if (typeof v === 'number') return [v, 0, 0];
  throw new Error(`Expected a point, got ${describe(v)}.`);
}
export const asVector = asPoint;
export function asCurve(v: Value | undefined): NurbsCurve {
  if (v && typeof v === 'object') {
    if (v.t === 'crv') return v.c;
    if (v.t === 'line') return line(v.a, v.b);
    if (v.t === 'shown') return asCurve(v.v);
  }
  throw new Error(`Expected a curve, got ${describe(v)}.`);
}
export function asSurface(v: Value | undefined): NurbsSurface {
  if (v && typeof v === 'object' && v.t === 'srf') return v.s;
  throw new Error(`Expected a surface, got ${v && typeof v === 'object' && v.t === 'brep' && v.b.faces === 1 ? 'a trimmed one (Untrim gives it whole)' : describe(v)}.`);
}
export function asPlane(v: Value | undefined): Plane {
  if (v && typeof v === 'object') {
    if (v.t === 'plane') return v;
    if (v.t === 'pt') return { ...XY, o: v.p };
  }
  if (v === undefined) return XY;
  throw new Error(`Expected a plane, got ${describe(v)}.`);
}
export function asDomain(v: Value | undefined): { a: number; b: number } {
  if (v && typeof v === 'object' && v.t === 'dom') return v;
  if (typeof v === 'number') return { a: 0, b: v };
  if (typeof v === 'string') {
    const m = /^\s*(-?[\d.]+)\s*(?:to|,|\.\.)\s*(-?[\d.]+)\s*$/i.exec(v);
    if (m) return { a: Number(m[1]), b: Number(m[2]) };
  }
  throw new Error(`Expected a domain, got ${describe(v)}.`);
}

export function describe(v: Value | undefined): string {
  if (v === undefined) return 'nothing';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toPrecision(6).replace(/\.?0+$/, '');
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  switch (v.t) {
    case 'pt':
      return `{${v.p.map((x) => Number(x.toFixed(4))).join(', ')}}`;
    case 'vec':
      return `⟨${v.v.map((x) => Number(x.toFixed(4))).join(', ')}⟩`;
    case 'crv':
      return `NURBS curve (degree ${v.c.degree}, ${v.c.points.length} points)`;
    case 'srf':
      return `NURBS surface (${v.s.points.length} × ${(v.s.points[0] as Vec3[]).length})`;
    case 'brep':
      return v.b.solid ? `Closed solid (volume ${v.b.volume.toFixed(3)})` : 'Open polysurface';
    case 'plane':
      return `Plane at {${v.o.map((x) => Number(x.toFixed(3))).join(', ')}}`;
    case 'dom':
      return `${v.a} to ${v.b}`;
    case 'line':
      return `Line (${dist(v.a, v.b).toFixed(3)})`;
    case 'mesh':
      return `Mesh (${v.m.positions.length / 3} corners, ${v.faces ? `${v.faces.length} faces` : `${v.m.indices.length / 3} triangles`}${v.colours ? ', coloured' : ''})`;
    case 'null':
      return 'Null';
    case 'cx':
      return `${describe(v.re)} ${v.im < 0 ? '-' : '+'} ${describe(Math.abs(v.im))}i`;
    case 'time':
      return timeText(v.ms);
    case 'matrix':
      return `Matrix (${v.rows} × ${v.cols})`;
    case 'xform':
      return 'Transform';
    case 'dom2':
      return `${v.u.a} to ${v.u.b} by ${v.v.a} to ${v.v.b}`;
    case 'box':
      return `Box (${[v.x, v.y, v.z].map((d) => Number(Math.abs(d.b - d.a).toFixed(4))).join(' × ')})`;
    case 'tbox':
      return 'Twisted box';
    case 'cloud':
      return `Point cloud (${v.p.length / 3} points)`;
    case 'subd':
      return `SubD (${v.cage.vertices.length} corners, ${v.cage.faces.length} faces)`;
    case 'field':
      return `Field (${v.parts.length} ${v.parts.length === 1 ? 'source' : 'sources'})`;
    case 'material':
      return `Material (${v.m.name ?? v.m.colour})`;
    case 'group':
      return `${v.name ? `${v.name}: group` : 'Group'} (${v.items.length} ${v.items.length === 1 ? 'object' : 'objects'})`;
    case 'note':
      return v.n.type === 'text' || v.n.type === 'dot' ? `${v.n.type === 'dot' ? 'Dot' : 'Text'} "${v.n.text}"` : `Annotation (${v.n.type})`;
    case 'goal':
      return `Goal: ${v.g.kind} (${v.g.p.length} ${v.g.p.length === 1 ? 'point' : 'points'}, strength ${Number(v.g.w.toPrecision(4))})`;
    case 'face':
      return `${v.v.length === 4 ? 'Q' : 'T'}{${v.v.join(';')}}`;
    case 'shown':
      return describe(v.v);
    case 'thing':
      return v.name;
  }
}

const two = (n: number) => String(n).padStart(2, '0');
/** A time as text: 2026-12-27 14:30:00 (the seconds left off when they are nought, the time of day when it is midnight). */
export function timeText(ms: number): string {
  if (!Number.isFinite(ms)) return 'No time';
  const d = new Date(ms);
  const day = `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
  const [h, m, s] = [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
  return h + m + s === 0 ? day : `${day} ${two(h)}:${two(m)}${s ? `:${two(s)}` : ''}`;
}

/* ------------------------------------------------------------ components -- */

export type Access = 'item' | 'list';

export interface Port {
  readonly name: string;
  readonly nick: string;
  /** What kind of thing it carries (a number, a point, a curve…), for checking and for help. */
  readonly kind?: string;
  readonly access?: Access;
  readonly optional?: boolean;
  readonly default?: Value;
}

export type Category = 'Params' | 'Maths' | 'Sets' | 'Vector' | 'Curve' | 'Surface' | 'Solid' | 'Mesh' | 'Intersect' | 'Transform' | 'Display' | 'Physics' | 'Script' | 'Plugins';

/** Places along a curve without the last when it is the first come round again. */
export const openRing = (c: NurbsCurve, us: readonly number[]): number[] =>
  us.length > 1 && dist(curvePoint(c, us[0] as number), curvePoint(c, us[us.length - 1] as number)) < 1e-9 * (1 + curveLength(c)) ? us.slice(0, -1) : [...us];

/** Several lists from one go of a component, with a branch for each: the rows of a grid, the cuts of each plane. */
export class Branches {
  constructor(readonly lists: readonly (readonly Value[])[]) {}
}
/** What a component answers at one of its outputs: one thing, a list, several lists, or nothing. */
export type Result = Value | readonly Value[] | Branches | undefined;

/** A setting kept in a component itself. */
export interface Setting {
  /** Where it is kept: a field of the node, one of its numbers, or one of its settings by name. */
  readonly key: 'value' | 'min' | 'max' | 'step' | 'text' | 'on' | 'choices' | 'name' | 'colour' | 'file' | 'code' | 'language' | `values.${number}` | `settings.${string}`;
  readonly label: string;
  /** How it is changed: a number, a word or a line, several lines, code, a tick, a button that sets off something, one of a few, a colour, a day, a time of day, or a file. */
  readonly kind: 'number' | 'text' | 'lines' | 'code' | 'check' | 'press' | 'choice' | 'colour' | 'day' | 'clock' | 'file';
  readonly choices?: readonly string[];
  /** The kinds of file it takes: .png,.jpg */
  readonly accept?: string;
  /** What it is until it is changed. */
  readonly fallback?: number | string | boolean;
  /** Shown on the component itself as well as beside the graph. */
  readonly body?: boolean;
}

export interface ComponentDef {
  readonly id: string;
  readonly name: string;
  readonly category: Category;
  readonly help: string;
  readonly inputs: readonly Port[];
  readonly outputs: readonly Port[];
  /** Turns one matched set of inputs into one value (or list) for each output. */
  readonly solve?: (args: readonly (Value | readonly Value[])[], node: NodeData) => Result[] | Promise<Result[]>;
  /** The same, for work that needs the solid modeller or the model. */
  readonly solveWith?: (args: readonly (Value | readonly Value[])[], node: NodeData, ctx: SolveContext) => Promise<Result[]>;
  /** Works on whole trees (tree operations). */
  readonly trees?: (inputs: readonly Tree[], node: NodeData) => Tree[];
  /** The same, for work that needs the solver itself (clusters). */
  readonly treesWith?: (inputs: readonly Tree[], node: NodeData, ctx: SolveContext) => Promise<Tree[] | { readonly trees: Tree[]; readonly failed?: string }>;
  /** Makes its output from its own settings while nothing is wired into it (sliders, panels, toggles, references); null when it has none, and it is worked out as any other. */
  readonly source?: (node: NodeData, ctx: SolveContext) => Tree[] | null | Promise<Tree[] | null>;
  /** Other names it goes by in Grasshopper, when its name here is not Grasshopper's. */
  readonly gh?: readonly string[];
  /** It takes nulls as they come; any other component answers a null with a null. */
  readonly nulls?: boolean;
  /** Objects of the model can be set in it (Set from selection). */
  readonly picks?: boolean;
  /** Settings of its own, changed on it or beside the graph. */
  readonly settings?: readonly Setting[];
  /** Ports after its fixed ones that can be added and taken away: the k-th of them, how many there are at first, and the fewest there can be. */
  readonly grows?: { readonly side: 'inputs' | 'outputs' | 'both'; readonly port: (k: number, data: NodeData) => Port; readonly first: number; readonly least: number };
  /** Where it stands among others of its group in the list of components (a plugin's tab and panel), its picture, and whether it is kept out of the list. */
  readonly shelf?: string;
  readonly icon?: string;
  readonly hidden?: boolean;
  /** The same with the ports a node of it has, for components whose ports go by what is kept with the node (those of plugins). */
  readonly shape?: (node: NodeData) => ComponentDef;
}

/** What is done to the data of a port on its way in or out, as Grasshopper's port menus have it. */
export interface PortMods {
  /** Every item in one branch. */
  readonly flatten?: boolean;
  /** Every item in a branch of its own. */
  readonly graft?: boolean;
  /** Paths without the indices all branches share. */
  readonly simplify?: boolean;
  /** Each branch's items the other way round. */
  readonly reverse?: boolean;
  /** A formula of x put over each number. */
  readonly expression?: string;
  /** Numbers come as degrees where the component takes radians. */
  readonly degrees?: boolean;
  /** True becomes false and false true. */
  readonly invert?: boolean;
  /** Vectors made one long. */
  readonly unitize?: boolean;
  /** Curves and surfaces made to run from 0 to 1. */
  readonly reparameterize?: boolean;
  /** Its branches decide how the results are laid out. */
  readonly principal?: boolean;
  /** Values of its own, a line for each, for while nothing is wired in. */
  readonly kept?: string;
}

export interface NodeData {
  readonly type: string;
  /** What is done to the data of its ports, by `in:NICK` and `out:NICK`. */
  readonly mods?: Readonly<Record<string, PortMods>>;
  /** Data kept inside its ports (internalised), by the port's short name, for while nothing is wired in. */
  readonly own?: Readonly<Record<string, Tree>>;
  /** Switched off: it works nothing out and gives nothing. */
  readonly off?: boolean;
  readonly value?: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly text?: string;
  readonly on?: boolean;
  readonly refs?: readonly string[];
  readonly code?: string;
  readonly preview?: boolean;
  readonly choices?: string;
  /** A name of its own (clusters, and components brought in from a Grasshopper file that have no match here). */
  readonly name?: string;
  /** The ports of a node that carries its own (a stand-in for a component this app does not have). */
  readonly ports?: { readonly ins: readonly string[]; readonly outs: readonly string[] };
  /** The graph inside a cluster. */
  readonly cluster?: ClusterData;
  /** How many ports it has beyond its fixed ones, where these can be added and taken away. */
  readonly grown?: number;
  /** Several numbers (a gene pool, a slider of two directions). */
  readonly values?: readonly number[];
  /** A colour picked (a swatch). */
  readonly colour?: string;
  /** A file kept inside the component: its name and its bytes as base64. */
  readonly file?: { readonly name: string; readonly data: string };
  /** The language of a script component. */
  readonly language?: string;
  /** Settings by name, for components with more of them than the fields above hold (the solvers). */
  readonly settings?: Readonly<Record<string, number | string | boolean>>;
}

/** A node as a graph keeps it: where it stands, what kind it is, its settings. */
export interface PlacedNode {
  readonly id: string;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly data: NodeData;
}

/** A graph of its own inside one node, with the ports that lead in and out of it. */
export interface ClusterData {
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly Wire[];
  /** Each input feeds one or more inputs inside. */
  readonly ins: readonly { readonly nick: string; readonly name: string; readonly targets: readonly { readonly node: string; readonly port: string }[] }[];
  /** Each output is one output inside. */
  readonly outs: readonly { readonly nick: string; readonly name: string; readonly node: string; readonly port: string }[];
  readonly groups?: readonly NodeGroup[];
}

/**
 * Rhino's methods as Python calls them (rhinoscriptsyntax): done by the window, on the model or
 * on a bench of their own (see studio/pyrhino.ts).
 */
export interface RhinoCalls {
  /** Has a method done, and answers with what it gives. */
  readonly ask: (name: string, args: readonly unknown[], line: number) => Promise<unknown>;
  /** The same, standing still until the answer has come; left out where a script cannot stand still. */
  readonly now?: (name: string, args: readonly unknown[], line: number) => unknown;
  /** Whether Python can be held up in the middle of a call (JavaScript Promise Integration): `ask` is then waited for where it stands. */
  readonly holds?: boolean;
  /** Has a method done and does not wait: what goes wrong is told with the next answer that is waited for. */
  readonly post: (name: string, args: readonly unknown[], line: number) => void;
  /** Does it on the spot, when it is only reckoning (vectors, planes, transforms); undefined when it is not. */
  readonly reckon?: (name: string, args: readonly unknown[]) => { readonly v: unknown } | undefined;
  /** What chance starts from in this run: played over again, a script has to do the same. */
  readonly seed?: number;
  /** Waits until all that was sent off is done, and throws what went wrong with it; answers with what is to be said of the run: a level (Warning, Remark) and words. */
  readonly settled?: () => Promise<readonly (readonly [string, string])[]>;
}

/** Files that scripts and plugins may use: those that were put within their reach. */
export interface FileReach {
  /** What a file holds; null when none of that name is within reach. */
  read(path: string): Promise<Uint8Array | null>;
  /** What is in a folder; null when it is not within reach. */
  list(folder: string): Promise<readonly { readonly name: string; readonly folder: boolean }[] | null>;
  /** Keeps what was written, for the person to save (a path that ends in a slash is a folder); null takes a file written here away again. False when it was not written here. */
  write(path: string, bytes: Uint8Array | null): boolean;
}
/** Which object of the model a value came from, for plugins that ask after it. */
export const CAME_FROM = new WeakMap<object, string>();
export interface SolveContext {
  /** Modelled objects referenced by id. */
  readonly lookup: (id: string) => Value | null;
  /** Solids, in OpenCascade. */
  readonly occt: <T>(op: string, args: Record<string, unknown>) => Promise<T>;
  /** Runs a script component's code on its inputs, in a worker. */
  readonly script: (code: string, inputs: Record<string, unknown>) => Promise<unknown>;
  /** Runs a Python component's code on its inputs; answers with what it left in `a` and what it printed. */
  readonly python?: (code: string, inputs: Record<string, unknown>) => Promise<{ a: unknown; out: string }>;
  /** Runs a script in Python that works on the app's geometry, with inputs and outputs of its own. */
  readonly pythonScript?: (job: PythonJob, ctx: SolveContext) => Promise<PythonDone>;
  /** What rhinoscriptsyntax asks of Rhino. */
  readonly rhino?: RhinoCalls;
  /** Makes a document of its own for one run of a script, which rhinoscriptsyntax then works on. */
  readonly bench?: () => RhinoCalls;
  /** The component being worked out, by the id of its node (set by the solver). */
  readonly at?: string;
  /** What components keep from one solution to the next (recorders, dams, solvers that carry on), by node id. */
  readonly state?: Map<string, unknown>;
  /** The time now, in milliseconds since the start of 1970, as the wall clock shows it. */
  readonly now?: () => number;
  /** The model the graph belongs to: its objects, layers, materials and the rest. */
  readonly model?: () => ModelView;
  /** Data kept by name between graphs and sessions (Data Output writes it, Data Input reads it). */
  readonly store?: { readonly get: (name: string) => string | null; readonly set: (name: string, text: string) => void };
  /** A picture kept as text (a data: address) as its points: red, green, blue and alpha from 0 to 255, row by row from the top. */
  readonly picture?: (source: string) => Promise<{ readonly width: number; readonly height: number; readonly rgba: Uint8Array | Uint8ClampedArray }>;
  /** The geometry a model file (.3dm, .step, .stl and the rest) holds, by its name and its bytes as base64. */
  readonly read?: (name: string, data: string) => Promise<{ readonly value: Value; readonly name: string; readonly layer: string }[]>;
  /** Files within reach of scripts and plugins in C# and Visual Basic. */
  readonly files?: FileReach;
  /** Has the graph worked out again after so many milliseconds: for solvers that are watched while they work. Left out where nobody watches. */
  readonly again?: (milliseconds: number) => void;
  /** Whether what is being worked out is no longer wanted (the graph has changed meanwhile). */
  readonly over?: () => boolean;
  /** What each component gave last time, to be used again while nothing it is made from has changed. */
  readonly cache?: SolveCache;
  /** Answers given beforehand to components that ask for something when a graph is played as a command, by node id. */
  readonly given?: ReadonlyMap<string, readonly Value[]>;
}

/** By the place of each component: what it was made from last time, and what it gave. */
export type SolveCache = Map<string, { readonly data: NodeData; readonly from: readonly Tree[]; readonly given: Solved; readonly loose: boolean }>;
interface Solved {
  readonly outputs: readonly Tree[];
  readonly error?: string;
  readonly waiting?: string;
}
/** What a component may read beyond its inputs that can change by itself: one that does is worked out every time. */
const LOOSE = ['state', 'now', 'model', 'store', 'given', 'lookup', 'files'] as const;
/** The context for one component, and whether it has read anything of that kind. */
function contextAt(outer: SolveContext, at: string): { ctx: SolveContext; loose: () => boolean } {
  let used = false;
  const ctx: Record<string, unknown> = {};
  for (const key of Object.keys(outer) as (keyof SolveContext)[]) {
    const own = (LOOSE as readonly string[]).includes(key);
    Object.defineProperty(ctx, key, {
      enumerable: true,
      configurable: true,
      get: () => {
        if (own) used = true;
        return outer[key];
      },
    });
  }
  Object.defineProperty(ctx, 'at', { enumerable: true, configurable: true, value: at });
  return { ctx: ctx as unknown as SolveContext, loose: () => used };
}
const alike = (a: Value, b: Value): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a.t !== b.t) return false;
  const [x, y] = [a, b] as unknown as [Record<string, unknown>, Record<string, unknown>];
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k]);
};
/** Whether two trees hold the same things in the same places. */
const sameTree = (a: Tree, b: Tree): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((x, i) => {
      const y = b[i] as Tree[number];
      return x.path.length === y.path.length && x.path.every((p, k) => p === y.path[k]) && x.items.length === y.items.length && x.items.every((v, k) => alike(v, y.items[k] as Value));
    }));

/** An object of the model, as the graph sees it. */
export interface ModelItem {
  readonly id: string;
  readonly name: string;
  readonly layer: string;
  readonly kind: string;
  readonly colour: string;
  readonly material?: Material;
  readonly hidden: boolean;
  readonly locked: boolean;
  readonly user: Readonly<Record<string, string>>;
  readonly group?: string;
  /** The block an instance is of. */
  readonly block?: string;
  readonly value: Value | null;
}

/** The model, as the graph sees it. */
export interface ModelView {
  readonly units: string;
  readonly tolerance: number;
  /** How far two directions may differ and still be one, in degrees. */
  readonly angleTolerance?: number;
  readonly objects: readonly ModelItem[];
  readonly layers: readonly {
    readonly name: string;
    readonly colour: string;
    readonly hidden: boolean;
    readonly locked: boolean;
    readonly linetype: string;
    readonly width: number;
    readonly material?: Material;
  }[];
  readonly materials: readonly Material[];
  readonly blocks: readonly { readonly name: string; readonly objects: number; readonly description: string }[];
  readonly styles: readonly { readonly name: string; readonly height: number; readonly font: string }[];
  readonly views: readonly { readonly name: string; readonly position: Vec3; readonly target: Vec3; readonly parallel: boolean; readonly lens: number }[];
  readonly layouts: readonly { readonly name: string; readonly width: number; readonly height: number; readonly details: number }[];
  readonly linetypes: readonly string[];
  readonly hatches: readonly string[];
  readonly displayModes: readonly string[];
  readonly lights: readonly { readonly name: string; readonly kind: string; readonly at: Vec3; readonly to: Vec3; readonly colour: string; readonly power: number; readonly on: boolean }[];
  /** What a render shows behind the model, those there are to choose from and the one chosen. */
  readonly environments: readonly string[];
  readonly environment: string;
  readonly place?: { readonly latitude: number; readonly longitude: number; readonly north: number };
  /** Text kept with the model under keys (document user text). */
  readonly user: Readonly<Record<string, string>>;
}

/** An input for a value of any kind, with a number for when it is left out. */
const any = (name: string, nick: string, d: number): Port => ({ name, nick, default: d, optional: true, kind: 'data' });
export const num = (name: string, nick: string, d?: number, access: Access = 'item'): Port => ({ name, nick, ...(d !== undefined ? { default: d, optional: true } : {}), access });
const optional = (p: Port): Port => ({ ...p, optional: true });
export const geo = (name: string, nick: string, access: Access = 'item', optional = false): Port => ({ name, nick, access, optional });
export const out = (name: string, nick: string): Port => ({ name, nick });

const toPlane = (o: Vec3, z: Vec3): Plane => {
  const n = unit(z);
  const x = perpendicular(n);
  return { t: 'plane', o, x, y: cross(n, x), z: n };
};

const inPlane = (p: Plane, x: number, y: number, z = 0): Vec3 => add(p.o, add(add(scale(p.x, x), scale(p.y, y)), scale(p.z, z)));

/** Geometry moved by a matrix, whatever it is (solids are moved by OpenCascade). */
export async function moveValue(v: Value, m: Matrix, ctx: SolveContext): Promise<Value> {
  if (typeof v !== 'object') return v;
  switch (v.t) {
    case 'pt':
      return pt(applyMatrix(m, v.p));
    case 'vec':
      return vec(sub(applyMatrix(m, v.v), applyMatrix(m, [0, 0, 0])));
    case 'crv':
      return crv(transformCurve(v.c, m));
    case 'srf':
      return srf(transformSurface(v.s, m));
    case 'line':
      return { t: 'line', a: applyMatrix(m, v.a), b: applyMatrix(m, v.b) };
    case 'plane': {
      const o = applyMatrix(m, v.o);
      return { t: 'plane', o, x: unit(sub(applyMatrix(m, add(v.o, v.x)), o)), y: unit(sub(applyMatrix(m, add(v.o, v.y)), o)), z: unit(sub(applyMatrix(m, add(v.o, v.z)), o)) };
    }
    case 'brep':
      return { t: 'brep', b: await ctx.occt<OcShape>('transform', { brep: v.b.brep, matrix: [...m] }) };
    case 'mesh':
      return { ...v, m: { positions: movedCoordinates(v.m.positions, m), indices: v.m.indices } };
    case 'cloud':
      return { ...v, p: movedCoordinates(v.p, m) };
    case 'subd':
      return { t: 'subd', cage: { ...v.cage, vertices: v.cage.vertices.map((p) => applyMatrix(m, p)) } };
    case 'tbox':
      return { t: 'tbox', c: v.c.map((p) => applyMatrix(m, p)) };
    case 'box': {
      // A box that is still square-cornered afterwards stays a box; any other becomes a twisted box.
      const corners = boxCorners(v).map((p) => applyMatrix(m, p));
      const o = corners[0] as Vec3;
      const [ex, ey, ez] = [sub(corners[1] as Vec3, o), sub(corners[3] as Vec3, o), sub(corners[4] as Vec3, o)];
      const [lx, ly, lz] = [length(ex), length(ey), length(ez)];
      const square = lx > 1e-12 && ly > 1e-12 && lz > 1e-12 && Math.abs(dot(ex, ey)) < 1e-9 * lx * ly && Math.abs(dot(ex, ez)) < 1e-9 * lx * lz && Math.abs(dot(ey, ez)) < 1e-9 * ly * lz;
      if (!square) return { t: 'tbox', c: corners };
      return { t: 'box', plane: { t: 'plane', o, x: unit(ex), y: unit(ey), z: unit(ez) }, x: { a: 0, b: lx }, y: { a: 0, b: ly }, z: { a: 0, b: lz } };
    }
    case 'group':
      return { ...v, items: await Promise.all(v.items.map((item) => moveValue(item, m, ctx))) };
    case 'note':
      return { t: 'note', n: transformNote(v.n, m) };
    case 'shown':
      return { ...v, v: await moveValue(v.v, m, ctx) };
    default:
      return v;
  }
}

function movedCoordinates(coordinates: readonly number[], m: Matrix): number[] {
  const out = new Array<number>(coordinates.length);
  for (let i = 0; i < out.length; i += 3) {
    const p = applyMatrix(m, [coordinates[i] as number, coordinates[i + 1] as number, coordinates[i + 2] as number]);
    out[i] = p[0];
    out[i + 1] = p[1];
    out[i + 2] = p[2];
  }
  return out;
}

/** The eight corners of a box: round the foot (x0y0, x1y0, x1y1, x0y1), then the four above them. */
export function boxCorners(b: { readonly plane: Plane; readonly x: Dom; readonly y: Dom; readonly z: Dom }): Vec3[] {
  const at = (x: number, y: number, z: number): Vec3 => add(b.plane.o, add(add(scale(b.plane.x, x), scale(b.plane.y, y)), scale(b.plane.z, z)));
  return [
    at(b.x.a, b.y.a, b.z.a),
    at(b.x.b, b.y.a, b.z.a),
    at(b.x.b, b.y.b, b.z.a),
    at(b.x.a, b.y.b, b.z.a),
    at(b.x.a, b.y.a, b.z.b),
    at(b.x.b, b.y.a, b.z.b),
    at(b.x.b, b.y.b, b.z.b),
    at(b.x.a, b.y.b, b.z.b),
  ];
}

/** A small, safe arithmetic evaluator for the Expression component (no code is run). */
export function evaluateExpression(text: string, vars: Readonly<Record<string, number>>): number {
  let i = 0;
  const s = text.replace(/\s+/g, '');
  const fns: Record<string, (...a: number[]) => number> = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    atan2: Math.atan2,
    sqrt: Math.sqrt,
    abs: Math.abs,
    log: Math.log10,
    ln: Math.log,
    exp: Math.exp,
    pow: Math.pow,
    min: Math.min,
    max: Math.max,
    floor: Math.floor,
    ceil: Math.ceil,
    ceiling: Math.ceil,
    fix: Math.trunc,
    int: Math.floor,
    round: Math.round,
    sign: Math.sign,
  };
  const peek = () => s[i] ?? '';
  const expect = (c: string) => {
    if (s[i] !== c) throw new Error(`Expected "${c}" at ${i + 1} in the expression.`);
    i++;
  };
  const primary = (): number => {
    const c = peek();
    if (c === '(') {
      i++;
      const v = expr();
      expect(')');
      return v;
    }
    if (c === '-') {
      i++;
      return -primary();
    }
    if (c === '+') {
      i++;
      return primary();
    }
    const n = /^(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)/i.exec(s.slice(i));
    if (n) {
      i += (n[0] as string).length;
      return Number(n[0]);
    }
    const id = /^[a-z_][a-z0-9_]*/i.exec(s.slice(i));
    if (id) {
      const name = (id[0] as string).toLowerCase();
      i += name.length;
      if (peek() === '(') {
        i++;
        const args: number[] = [];
        if (peek() !== ')')
          for (;;) {
            args.push(expr());
            if (peek() === ',') i++;
            else break;
          }
        expect(')');
        const f = fns[name];
        if (!f) throw new Error(`There is no function "${name}".`);
        return f(...args);
      }
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      const v = vars[name];
      if (v === undefined) throw new Error(`"${name}" has no value.`);
      return v;
    }
    throw new Error(`Unexpected "${c}" in the expression.`);
  };
  const power = (): number => {
    const b = primary();
    if (peek() === '^') {
      i++;
      return b ** power();
    }
    return b;
  };
  const term = (): number => {
    let v = power();
    for (;;) {
      const c = peek();
      if (c === '*') {
        i++;
        v *= power();
      } else if (c === '/') {
        i++;
        v /= power();
      } else if (c === '%') {
        i++;
        v %= power();
      } else return v;
    }
  };
  const expr = (): number => {
    let v = term();
    for (;;) {
      const c = peek();
      if (c === '+') {
        i++;
        v += term();
      } else if (c === '-') {
        i++;
        v -= term();
      } else return v;
    }
  };
  const v = expr();
  if (i < s.length) throw new Error(`Unexpected "${s[i]}" in the expression.`);
  return v;
}

/** How a loft is made when Loft Options says how; the options are set from graph-surfaces2.ts, which knows how to read them. */
let loftWith: (curves: readonly NurbsCurve[], options: string) => NurbsSurface = () => {
  throw new Error('Loft Options is not there to read the options.');
};
export const setLoftWith = (f: typeof loftWith): void => {
  loftWith = f;
};

const rng = (seed: number) => {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const list = (v: Value | readonly Value[]): readonly Value[] => (Array.isArray(v) ? (v as readonly Value[]) : [v as Value]);
const n1 =
  (f: (x: number) => number): ComponentDef['solve'] =>
  (a) => [f(asNumber(a[0] as Value))];
const n2 =
  (f: (x: number, y: number) => number): ComponentDef['solve'] =>
  (a) => [f(asNumber(a[0] as Value), asNumber(a[1] as Value))];

/* Sums of whatever kind of value: numbers, points and vectors, complex numbers, matrices, domains. */
const threeOf = (v: Value): Vec3 | null => (typeof v === 'object' && v.t === 'pt' ? v.p : typeof v === 'object' && v.t === 'vec' ? v.v : null);
const kindOf = (v: Value): string => (typeof v === 'object' ? v.t : 'number');
const complexOf = (v: Value) => (typeof v === 'object' && v.t === 'cx' ? v : { re: asNumber(v), im: 0 });
const cannot = (what: string, a: Value, b: Value): never => {
  throw new Error(`${describe(a)} and ${describe(b)} cannot be ${what}.`);
};
export function plus(a: Value, b: Value): Value {
  const [p, q] = [threeOf(a), threeOf(b)];
  // Either of them a point: the sum is a place. Two vectors: a vector.
  if (p && q) return kindOf(a) === 'vec' && kindOf(b) === 'vec' ? { t: 'vec', v: add(p, q) } : pt(add(p, q));
  const [x, y] = [kindOf(a), kindOf(b)];
  if (x === 'cx' || y === 'cx') {
    const [u, v] = [complexOf(a), complexOf(b)];
    return { t: 'cx', re: u.re + v.re, im: u.im + v.im };
  }
  if (typeof a === 'object' && typeof b === 'object') {
    if (a.t === 'matrix' && b.t === 'matrix' && a.rows === b.rows && a.cols === b.cols) return { ...a, v: a.v.map((n, i) => n + (b.v[i] as number)) };
    if (a.t === 'dom' && b.t === 'dom') return { t: 'dom', a: a.a + b.a, b: a.b + b.b };
    return cannot('added', a, b);
  }
  if (typeof b === 'object') return plus(b, a);
  if (typeof a === 'object') {
    const n = asNumber(b);
    if (a.t === 'dom') return { t: 'dom', a: a.a + n, b: a.b + n };
    if (a.t === 'time') return { t: 'time', ms: a.ms + n * 86400000 };
    if (p) return n === 0 ? a : cannot('added', a, b);
  }
  return asNumber(a) + asNumber(b);
}
export function minus(a: Value, b: Value): Value {
  if (kindOf(a) === 'pt' && kindOf(b) === 'pt') return { t: 'vec', v: sub(threeOf(a) as Vec3, threeOf(b) as Vec3) };
  if (typeof a === 'object' && a.t === 'time' && typeof b === 'object' && b.t === 'time') return (a.ms - b.ms) / 86400000;
  if (typeof a !== 'object' && typeof b !== 'object') return asNumber(a) - asNumber(b);
  if (typeof b === 'object' && b.t === 'time') return cannot('subtracted', a, b);
  return plus(a, times(b, -1));
}
export function times(a: Value, b: Value): Value {
  const [p, q] = [threeOf(a), threeOf(b)];
  if (p && q) return dot(p, q);
  const [x, y] = [kindOf(a), kindOf(b)];
  if (x === 'cx' || y === 'cx') {
    const [u, v] = [complexOf(a), complexOf(b)];
    return { t: 'cx', re: u.re * v.re - u.im * v.im, im: u.re * v.im + u.im * v.re };
  }
  if (typeof a === 'object' && typeof b === 'object') {
    if (a.t === 'matrix' && b.t === 'matrix' && a.cols === b.rows)
      return {
        t: 'matrix',
        rows: a.rows,
        cols: b.cols,
        v: Array.from({ length: a.rows * b.cols }, (_, n) => {
          const [r, c] = [Math.floor(n / b.cols), n % b.cols];
          let sum = 0;
          for (let k = 0; k < a.cols; k++) sum += (a.v[r * a.cols + k] as number) * (b.v[k * b.cols + c] as number);
          return sum;
        }),
      };
    return cannot('multiplied', a, b);
  }
  if (typeof b === 'object') return times(b, a);
  const n = asNumber(b);
  if (typeof a === 'object') {
    if (a.t === 'pt') return pt(scale(a.p, n));
    if (a.t === 'vec') return { t: 'vec', v: scale(a.v, n) };
    if (a.t === 'dom') return { t: 'dom', a: a.a * n, b: a.b * n };
    if (a.t === 'matrix') return { ...a, v: a.v.map((e) => e * n) };
  }
  return asNumber(a) * n;
}
export function over(a: Value, b: Value): Value {
  if (typeof a === 'object' && typeof b === 'object' && (a.t === 'cx' || b.t === 'cx')) {
    const v = complexOf(b);
    const size = v.re * v.re + v.im * v.im;
    return times(a, { t: 'cx', re: v.re / size, im: -v.im / size });
  }
  if (typeof b === 'object' && b.t === 'cx') return over({ t: 'cx', re: asNumber(a), im: 0 }, b);
  if (typeof a !== 'object') return asNumber(a) / asNumber(b);
  const n = asNumber(b);
  if (n === 0) throw new Error('Nothing can be divided by nought.');
  return times(a, 1 / n);
}

export const COMPONENTS: readonly ComponentDef[] = [
  /* ------------------------------------------------------------ params -- */
  {
    id: 'slider',
    name: 'Number Slider',
    category: 'Params',
    help: 'A number to drag between a smallest and a largest value.',
    inputs: [],
    outputs: [out('Number', 'N')],
    source: (n) => [single([n.value ?? 1])],
  },
  {
    id: 'panel',
    name: 'Panel',
    category: 'Params',
    help: 'Text typed in (one item a line), or shows what is wired into it.',
    inputs: [geo('Input', 'in', 'item', true)],
    outputs: [out('Output', 'out')],
    source: (n) => [single((n.text ?? '').split('\n').filter((l) => l.trim() !== ''))],
  },
  { id: 'toggle', name: 'Boolean Toggle', category: 'Params', help: 'True or false, with a click.', inputs: [], outputs: [out('Boolean', 'B')], source: (n) => [single([n.on ?? false])] },
  {
    id: 'valuelist',
    name: 'Value List',
    category: 'Params',
    help: 'One of a list of values (one a line in its settings).',
    inputs: [],
    outputs: [out('Value', 'V')],
    source: (n) => {
      const values = (n.choices ?? '').split('\n').filter(Boolean);
      return [single([values[Math.max(0, Math.min(values.length - 1, n.value ?? 0))] ?? ''])];
    },
  },
  {
    id: 'ref',
    name: 'Geometry',
    category: 'Params',
    help: 'Geometry of any kind: what is wired in, or else what is picked in the model (Set from selection).',
    inputs: [optional(geo('Geometry', 'G', 'list'))],
    outputs: [out('Geometry', 'G')],
    trees: ([t = []]) => [t],
    picks: true,
    source: (n, ctx) => [single((n.refs ?? []).map((id) => ctx.lookup(id)).filter((v): v is Value => v !== null))],
  },
  /* ------------------------------------------------------------- maths -- */
  {
    id: 'add',
    name: 'Addition',
    category: 'Maths',
    help: 'Values added up: A + B, and as many more as there are inputs. Numbers, points and vectors, complex numbers, matrices of one size; a number is added to both ends of a domain, and as days to a time.',
    inputs: [any('A', 'A', 0), any('B', 'B', 0)],
    outputs: [out('Result', 'R')],
    grows: { side: 'inputs', port: (k) => any(letter(k), letter(k), 0), first: 2, least: 2 },
    solve: (a) => [(a as Value[]).slice(1).reduce(plus, a[0] as Value)],
  },
  {
    id: 'sub',
    name: 'Subtraction',
    category: 'Maths',
    help: 'A − B: numbers, and all that Addition takes. A point less a point is the vector from B to A.',
    inputs: [any('A', 'A', 0), any('B', 'B', 0)],
    outputs: [out('Result', 'R')],
    solve: (a) => [minus(a[0] as Value, a[1] as Value)],
  },
  {
    id: 'mul',
    name: 'Multiplication',
    category: 'Maths',
    help: 'Values multiplied: A × B, and as many more as there are inputs. Numbers; a vector, point, domain or matrix by a number; matrices; two vectors give their dot product.',
    inputs: [any('A', 'A', 1), any('B', 'B', 1)],
    outputs: [out('Result', 'R')],
    grows: { side: 'inputs', port: (k) => any(letter(k), letter(k), 1), first: 2, least: 2 },
    solve: (a) => [(a as Value[]).slice(1).reduce(times, a[0] as Value)],
  },
  {
    id: 'div',
    name: 'Division',
    category: 'Maths',
    help: 'A ÷ B: numbers, or a vector, point, domain or matrix by a number.',
    inputs: [any('A', 'A', 1), any('B', 'B', 1)],
    outputs: [out('Result', 'R')],
    solve: (a) => [over(a[0] as Value, a[1] as Value)],
  },
  { id: 'pow', name: 'Power', category: 'Maths', help: 'A to the power B.', inputs: [num('A', 'A', 2), num('B', 'B', 2)], outputs: [out('Result', 'R')], solve: n2((a, b) => a ** b) },
  {
    id: 'mod',
    name: 'Modulus',
    category: 'Maths',
    help: 'The remainder of A ÷ B.',
    inputs: [num('A', 'A', 0), num('B', 'B', 2)],
    outputs: [out('Result', 'R')],
    solve: n2((a, b) => ((a % b) + b) % b),
  },
  {
    id: 'neg',
    name: 'Negative',
    category: 'Maths',
    help: '−x: of a number, or of a vector, point, domain or matrix.',
    inputs: [any('Value', 'x', 0)],
    outputs: [out('Result', 'y')],
    solve: (a) => [times(a[0] as Value, -1)],
  },
  { id: 'abs', name: 'Absolute', category: 'Maths', help: '|x|.', inputs: [num('Value', 'x', 0)], outputs: [out('Result', 'y')], solve: n1(Math.abs) },
  {
    id: 'round',
    name: 'Round',
    category: 'Maths',
    help: 'Nearest, floor and ceiling.',
    inputs: [num('Value', 'x', 0)],
    outputs: [out('Nearest', 'N'), out('Floor', 'F'), out('Ceiling', 'C')],
    solve: (a) => [Math.round(asNumber(a[0] as Value)), Math.floor(asNumber(a[0] as Value)), Math.ceil(asNumber(a[0] as Value))],
  },
  { id: 'sqrt', name: 'Square Root', category: 'Maths', help: '√x.', inputs: [num('Value', 'x', 1)], outputs: [out('Result', 'y')], solve: n1(Math.sqrt) },
  { id: 'sin', name: 'Sine', category: 'Maths', help: 'sin x (radians).', inputs: [num('Value', 'x', 0)], outputs: [out('Result', 'y')], solve: n1(Math.sin) },
  { id: 'cos', name: 'Cosine', category: 'Maths', help: 'cos x (radians).', inputs: [num('Value', 'x', 0)], outputs: [out('Result', 'y')], solve: n1(Math.cos) },
  { id: 'tan', name: 'Tangent', category: 'Maths', help: 'tan x (radians).', inputs: [num('Value', 'x', 0)], outputs: [out('Result', 'y')], solve: n1(Math.tan) },
  { id: 'rad', name: 'Radians', category: 'Maths', help: 'Degrees to radians.', inputs: [num('Degrees', 'D', 0)], outputs: [out('Radians', 'R')], solve: n1((d) => (d * Math.PI) / 180) },
  { id: 'deg', name: 'Degrees', category: 'Maths', help: 'Radians to degrees.', inputs: [num('Radians', 'R', 0)], outputs: [out('Degrees', 'D')], solve: n1((r) => (r * 180) / Math.PI) },
  { id: 'pi', name: 'Pi', category: 'Maths', help: 'π times a factor.', inputs: [num('Factor', 'N', 1)], outputs: [out('Output', 'y')], solve: n1((k) => Math.PI * k) },
  {
    id: 'expr',
    name: 'Expression',
    category: 'Maths',
    help: 'A formula of its inputs (its settings), with + − * / ^ % and sin, cos, sqrt, min, max, pi… The inputs can be more or fewer than x, y and z, and be given names of your own.',
    inputs: [num('x', 'x', 0), num('y', 'y', 0), num('z', 'z', 0)],
    outputs: [out('Result', 'R')],
    settings: [{ key: 'settings.names', label: 'Names of the inputs', kind: 'text', fallback: 'x, y, z' }],
    grows: { side: 'inputs', port: (k, data) => num(variableNames(data)[k] ?? letter(k).toLowerCase(), variableNames(data)[k] ?? letter(k).toLowerCase(), 0), first: 3, least: 1 },
    solve: (a, n) => [evaluateExpression(n.text || variableNames(n)[0] || 'x', Object.fromEntries(a.map((v, k) => [variableNames(n)[k] ?? letter(k).toLowerCase(), asNumber(v as Value)])))],
  },
  {
    id: 'domain',
    name: 'Construct Domain',
    category: 'Maths',
    help: 'A range from A to B.',
    inputs: [num('Start', 'A', 0), num('End', 'B', 1)],
    outputs: [out('Domain', 'I')],
    solve: (a) => [{ t: 'dom', a: asNumber(a[0] as Value), b: asNumber(a[1] as Value) }],
  },
  {
    id: 'remap',
    name: 'Remap Numbers',
    category: 'Maths',
    help: 'Numbers moved from one range to another; the second output keeps them inside it.',
    inputs: [num('Value', 'V', 0), { name: 'Source', nick: 'S', default: { t: 'dom', a: 0, b: 1 }, optional: true }, { name: 'Target', nick: 'T', default: { t: 'dom', a: 0, b: 1 }, optional: true }],
    outputs: [out('Mapped', 'R'), out('Clipped', 'C')],
    solve: (a) => {
      const s = asDomain(a[1] as Value);
      const t = asDomain(a[2] as Value);
      const f = (asNumber(a[0] as Value) - s.a) / (s.b - s.a || 1);
      return [t.a + f * (t.b - t.a), t.a + Math.max(0, Math.min(1, f)) * (t.b - t.a)];
    },
  },
  {
    id: 'bounds',
    name: 'Bounds',
    category: 'Maths',
    help: 'The range a list of numbers spans.',
    inputs: [num('Numbers', 'N', undefined, 'list')],
    outputs: [out('Domain', 'I')],
    solve: (a) => {
      const xs = list(a[0] as Value[]).map(asNumber);
      return [{ t: 'dom', a: Math.min(...xs), b: Math.max(...xs) }];
    },
  },
  /* -------------------------------------------------------------- sets -- */
  {
    id: 'series',
    name: 'Series',
    category: 'Sets',
    help: 'Numbers from a start, by a step, a count of them.',
    inputs: [num('Start', 'S', 0), num('Step', 'N', 1), num('Count', 'C', 10)],
    outputs: [out('Series', 'S')],
    solve: (a) => {
      const s = asNumber(a[0] as Value);
      const st = asNumber(a[1] as Value);
      const c = Math.max(0, Math.min(100000, Math.round(asNumber(a[2] as Value))));
      return [Array.from({ length: c }, (_, i) => s + st * i)];
    },
  },
  {
    id: 'range',
    name: 'Range',
    category: 'Sets',
    help: 'A domain cut into steps (steps + 1 numbers).',
    inputs: [{ name: 'Domain', nick: 'D', default: { t: 'dom', a: 0, b: 1 }, optional: true }, num('Steps', 'N', 10)],
    outputs: [out('Range', 'R')],
    solve: (a) => {
      const d = asDomain(a[0] as Value);
      const n = Math.max(1, Math.min(100000, Math.round(asNumber(a[1] as Value))));
      return [Array.from({ length: n + 1 }, (_, i) => d.a + ((d.b - d.a) * i) / n)];
    },
  },
  {
    id: 'random',
    name: 'Random',
    category: 'Sets',
    help: 'Random numbers in a range, the same ones for the same seed.',
    inputs: [{ name: 'Range', nick: 'R', default: { t: 'dom', a: 0, b: 1 }, optional: true }, num('Number', 'N', 10), num('Seed', 'S', 2)],
    outputs: [out('Random', 'R')],
    solve: (a) => {
      const d = asDomain(a[0] as Value);
      const r = rng(Math.round(asNumber(a[2] as Value)));
      return [Array.from({ length: Math.max(0, Math.min(100000, Math.round(asNumber(a[1] as Value)))) }, () => d.a + (d.b - d.a) * r())];
    },
  },
  {
    id: 'listitem',
    name: 'List Item',
    category: 'Sets',
    help: 'The item at an index, counted from 0; Wrap goes on round from the end to the start. More outputs give the items after it.',
    inputs: [geo('List', 'L', 'list'), num('Index', 'i', 0), { name: 'Wrap', nick: 'W', default: true }],
    outputs: [out('Item', 'i')],
    grows: { side: 'outputs', port: (k) => (k ? out(`Item +${k}`, `+${k}`) : out('Item', 'i')), first: 1, least: 1 },
    solve: (a, n) => {
      const l = list(a[0] as Value[]);
      const wrap = asBool(a[2] as Value);
      return Array.from({ length: Math.max(1, n.grown ?? 1) }, (_, k) => {
        const i = Math.round(asNumber(a[1] as Value)) + k;
        return l.length ? l[wrap ? ((i % l.length) + l.length) % l.length : i] : undefined;
      });
    },
  },
  { id: 'listlength', name: 'List Length', category: 'Sets', help: 'How many items.', inputs: [geo('List', 'L', 'list')], outputs: [out('Length', 'L')], solve: (a) => [list(a[0] as Value[]).length] },
  { id: 'reverse', name: 'Reverse List', category: 'Sets', help: 'Last first.', inputs: [geo('List', 'L', 'list')], outputs: [out('List', 'L')], solve: (a) => [[...list(a[0] as Value[])].reverse()] },
  {
    id: 'shift',
    name: 'Shift List',
    category: 'Sets',
    help: 'Items moved along: with Wrap those that leave one end come in at the other, without it they are left out.',
    inputs: [geo('List', 'L', 'list'), num('Shift', 'S', 1), { name: 'Wrap', nick: 'W', default: true }],
    outputs: [out('List', 'L')],
    solve: (a) => {
      const l = list(a[0] as Value[]);
      const by = Math.round(asNumber(a[1] as Value));
      if (!asBool(a[2] as Value)) return [by >= 0 ? l.slice(by) : l.slice(0, Math.max(0, l.length + by))];
      const k = ((by % (l.length || 1)) + (l.length || 1)) % (l.length || 1);
      return [[...l.slice(k), ...l.slice(0, k)]];
    },
  },
  {
    id: 'cull',
    name: 'Cull Pattern',
    category: 'Sets',
    help: 'Keeps the items where the pattern (repeated) is true.',
    inputs: [geo('List', 'L', 'list'), geo('Pattern', 'P', 'list')],
    outputs: [out('List', 'L')],
    solve: (a) => {
      const p = list(a[1] as Value[]).map(asBool);
      return [list(a[0] as Value[]).filter((_, i) => p[i % (p.length || 1)] ?? true)];
    },
  },
  {
    id: 'dispatch',
    name: 'Dispatch',
    category: 'Sets',
    help: 'Items split in two by a pattern.',
    inputs: [geo('List', 'L', 'list'), geo('Pattern', 'P', 'list')],
    outputs: [out('A', 'A'), out('B', 'B')],
    solve: (a) => {
      const p = list(a[1] as Value[]).map(asBool);
      const l = list(a[0] as Value[]);
      return [l.filter((_, i) => p[i % (p.length || 1)]), l.filter((_, i) => !p[i % (p.length || 1)])];
    },
  },
  {
    id: 'weave',
    name: 'Weave',
    category: 'Sets',
    help: 'Streams put together by a pattern of their numbers: 0, 1 takes them in turn. A stream that has run out is passed over.',
    inputs: [num('Pattern', 'P', undefined, 'list'), optional(geo('Stream 0', '0', 'list')), optional(geo('Stream 1', '1', 'list'))].map((p, i) => (i ? p : optional(p))),
    outputs: [out('Weave', 'W')],
    grows: { side: 'inputs', port: (k) => optional(geo(`Stream ${k}`, String(k), 'list')), first: 2, least: 1 },
    solve: (a) => {
      const streams = a.slice(1).map((s) => list((s ?? []) as Value[]));
      const given = list((a[0] ?? []) as Value[]).map((v) => Math.round(asNumber(v)));
      const pattern = given.length ? given : streams.map((_, k) => k);
      if (pattern.some((k) => k < 0 || k >= streams.length)) throw new Error(`The pattern may only name the streams there are: 0 to ${streams.length - 1}.`);
      const at = streams.map(() => 0);
      const w: Value[] = [];
      for (let left = pattern.reduce((n, k) => n + ((streams[k] as Value[]).length ? 1 : 0), 0); left; ) {
        left = 0;
        for (const k of pattern) {
          const s = streams[k] as Value[];
          const i = at[k] as number;
          if (i < s.length) {
            w.push(s[i] as Value);
            at[k] = i + 1;
            left++;
          }
        }
      }
      return [w];
    },
  },
  {
    id: 'sort',
    name: 'Sort List',
    category: 'Sets',
    help: 'Numbers smallest first, and any lists beside them put in the same order.',
    inputs: [num('Keys', 'K', undefined, 'list'), optional(geo('Values A', 'A', 'list'))],
    outputs: [out('Keys', 'K'), out('Values A', 'A')],
    grows: { side: 'both', port: (k) => optional(geo(`Values ${letter(k)}`, letter(k), 'list')), first: 1, least: 0 },
    solve: (a) => {
      const keys = list(a[0] as Value[]).map((v) => asNumber(v));
      const order = keys.map((_, i) => i).sort((i, j) => (keys[i] as number) - (keys[j] as number));
      return a.map((l, k) => (k === 0 ? order.map((i) => keys[i] as number) : order.map((i) => list((l ?? []) as Value[])[i]).filter((v): v is Value => v !== undefined)));
    },
  },
  {
    id: 'partition',
    name: 'Partition List',
    category: 'Sets',
    help: 'A list cut into lists of a size (as branches).',
    inputs: [geo('List', 'L', 'list'), num('Size', 'S', 2)],
    outputs: [out('Chunks', 'C')],
    trees: (inputs) => {
      const [l, s] = inputs as [Tree, Tree];
      const size = Math.max(1, Math.round(asNumber(s[0]?.items[0] ?? 2)));
      const outBranches: Branch[] = [];
      l.forEach((b) => {
        for (let i = 0; i * size < b.items.length; i++) outBranches.push({ path: [...b.path, i], items: b.items.slice(i * size, i * size + size) });
      });
      return [outBranches];
    },
  },
  {
    id: 'merge',
    name: 'Merge',
    category: 'Sets',
    help: 'Everything wired in, one input after another, in one list per branch.',
    inputs: [optional(geo('Data 1', 'D1', 'list')), optional(geo('Data 2', 'D2', 'list'))],
    outputs: [out('Result', 'R')],
    grows: { side: 'inputs', port: (k) => optional(geo(`Data ${k + 1}`, `D${k + 1}`, 'list')), first: 2, least: 1 },
    trees: (inputs) => [joinBranches(inputs)],
  },
  {
    id: 'graft',
    name: 'Graft Tree',
    category: 'Sets',
    help: 'Each item in a branch of its own.',
    inputs: [geo('Tree', 'T', 'list')],
    outputs: [out('Tree', 'T')],
    trees: (inputs) => [(inputs[0] ?? []).flatMap((b) => b.items.map((it, i) => ({ path: [...b.path, i], items: [it] })))],
  },
  {
    id: 'flatten',
    name: 'Flatten Tree',
    category: 'Sets',
    help: 'All items in one branch.',
    inputs: [geo('Tree', 'T', 'list')],
    outputs: [out('Tree', 'T')],
    trees: (inputs) => [single((inputs[0] ?? []).flatMap((b) => [...b.items]))],
  },
  {
    id: 'simplify',
    name: 'Simplify Tree',
    category: 'Sets',
    help: 'Paths without the indices all branches share, wherever they stand, or only at the front. A lone branch keeps its path.',
    inputs: [geo('Tree', 'T', 'list'), { name: 'Front', nick: 'F', default: false }],
    outputs: [out('Tree', 'T')],
    trees: ([t = [], front = []]) => {
      const first = t[0];
      if (t.length < 2 || !first) return [t];
      const depth = Math.min(...t.map((b) => b.path.length));
      const even = t.every((b) => b.path.length === depth);
      const shared = (k: number) => t.every((b) => b.path[k] === first.path[k]);
      let lead = 0;
      while (lead < depth - (even ? 0 : 1) && shared(lead)) lead++;
      const everywhere = even && !asBool(front[0]?.items[0] ?? false);
      return [t.map((b) => ({ ...b, path: b.path.filter((_, k) => (everywhere ? !shared(k) : k >= lead)) }))];
    },
  },
  /* ------------------------------------------------------------ vector -- */
  {
    id: 'pt',
    name: 'Construct Point',
    category: 'Vector',
    help: 'A point from x, y and z.',
    inputs: [num('X', 'X', 0), num('Y', 'Y', 0), num('Z', 'Z', 0)],
    outputs: [out('Point', 'Pt')],
    solve: (a) => [pt([asNumber(a[0] as Value), asNumber(a[1] as Value), asNumber(a[2] as Value)])],
  },
  {
    id: 'dept',
    name: 'Deconstruct',
    category: 'Vector',
    help: 'The x, y and z of a point.',
    inputs: [geo('Point', 'P')],
    outputs: [out('X', 'X'), out('Y', 'Y'), out('Z', 'Z')],
    solve: (a) => asPoint(a[0] as Value).map((v) => v as Value),
  },
  {
    id: 'vxyz',
    name: 'Vector XYZ',
    category: 'Vector',
    help: 'A vector from x, y and z.',
    inputs: [num('X', 'X', 0), num('Y', 'Y', 0), num('Z', 'Z', 0)],
    outputs: [out('Vector', 'V'), out('Length', 'L')],
    solve: (a) => {
      const v: Vec3 = [asNumber(a[0] as Value), asNumber(a[1] as Value), asNumber(a[2] as Value)];
      return [vec(v), length(v)];
    },
  },
  ...(['X', 'Y', 'Z'] as const).map(
    (axis, k): ComponentDef => ({
      id: `unit${axis.toLowerCase()}`,
      name: `Unit ${axis}`,
      category: 'Vector',
      help: `A vector along ${axis}, times a factor.`,
      inputs: [num('Factor', 'F', 1)],
      outputs: [out('Unit vector', 'V')],
      solve: (a) => [vec([0, 1, 2].map((j) => (j === k ? asNumber(a[0] as Value) : 0)) as Vec3)],
    }),
  ),
  {
    id: 'v2pt',
    name: 'Vector 2Pt',
    category: 'Vector',
    help: 'The vector from A to B, one long if Unitize says so, and its length.',
    inputs: [geo('Point A', 'A'), geo('Point B', 'B'), { name: 'Unitize', nick: 'U', default: false }],
    outputs: [out('Vector', 'V'), out('Length', 'L')],
    solve: (a) => vectorAnd(sub(asPoint(a[1] as Value), asPoint(a[0] as Value)), a[2] as Value),
  },
  {
    id: 'amp',
    name: 'Amplitude',
    category: 'Vector',
    help: 'A vector made a length.',
    inputs: [geo('Vector', 'V'), num('Amplitude', 'A', 1)],
    outputs: [out('Vector', 'V')],
    solve: (a) => [vec(scale(unit(asVector(a[0] as Value)), asNumber(a[1] as Value)))],
  },
  {
    id: 'dist',
    name: 'Distance',
    category: 'Vector',
    help: 'From A to B.',
    inputs: [geo('Point A', 'A'), geo('Point B', 'B')],
    outputs: [out('Distance', 'D')],
    solve: (a) => [dist(asPoint(a[0] as Value), asPoint(a[1] as Value))],
  },
  {
    id: 'vadd',
    name: 'Vector Addition',
    category: 'Vector',
    help: 'A + B (points or vectors), one long if Unitize says so, and its length.',
    inputs: [geo('A', 'A'), geo('B', 'B'), { name: 'Unitize', nick: 'U', default: false }],
    outputs: [out('Vector', 'V'), out('Length', 'L')],
    solve: (a) => {
      const r = add(asVector(a[0] as Value), asVector(a[1] as Value));
      const made = vectorAnd(r, a[2] as Value);
      // A point moved by a vector is a point.
      return typeof a[0] === 'object' && (a[0] as { t?: string }).t === 'pt' ? [pt(r), length(r)] : made;
    },
  },
  {
    id: 'xprod',
    name: 'Cross Product',
    category: 'Vector',
    help: 'A × B: the vector square to both, one long if Unitize says so, and its length.',
    inputs: [geo('A', 'A'), geo('B', 'B'), { name: 'Unitize', nick: 'U', default: false }],
    outputs: [out('Vector', 'V'), out('Length', 'L')],
    solve: (a) => vectorAnd(cross(asVector(a[0] as Value), asVector(a[1] as Value)), a[2] as Value),
  },
  {
    id: 'dprod',
    name: 'Dot Product',
    category: 'Vector',
    help: 'A · B; with Unitize, that of the two made one long (the cosine of the angle between them).',
    inputs: [geo('A', 'A'), geo('B', 'B'), { name: 'Unitize', nick: 'U', default: false }],
    outputs: [out('Dot', 'D')],
    solve: (a) => {
      const [p, q] = [asVector(a[0] as Value), asVector(a[1] as Value)];
      return [asBool(a[2] as Value) ? dot(unit(p), unit(q)) : dot(p, q)];
    },
  },
  ...(['XY', 'XZ', 'YZ'] as const).map(
    (p): ComponentDef => ({
      id: `plane${p.toLowerCase()}`,
      name: `${p} Plane`,
      category: 'Vector',
      help: `The ${p} plane through a point.`,
      inputs: [{ name: 'Origin', nick: 'O', default: pt([0, 0, 0]), optional: true }],
      outputs: [out('Plane', 'P')],
      solve: (a) => {
        const o = asPoint(a[0] as Value);
        return [p === 'XY' ? { ...XY, o } : p === 'XZ' ? { t: 'plane', o, x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] } : { t: 'plane', o, x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }];
      },
    }),
  ),
  {
    id: 'planenormal',
    name: 'Plane Normal',
    category: 'Vector',
    help: 'A plane through a point, square to a direction.',
    inputs: [
      { name: 'Origin', nick: 'O', default: pt([0, 0, 0]), optional: true },
      { name: 'Z axis', nick: 'Z', default: vec([0, 0, 1]), optional: true },
    ],
    outputs: [out('Plane', 'P')],
    solve: (a) => [toPlane(asPoint(a[0] as Value), asVector(a[1] as Value))],
  },
  {
    id: 'plane',
    name: 'Construct Plane',
    category: 'Vector',
    help: 'A plane from an origin and two directions.',
    inputs: [
      { name: 'Origin', nick: 'O', default: pt([0, 0, 0]), optional: true },
      { name: 'X axis', nick: 'X', default: vec([1, 0, 0]), optional: true },
      { name: 'Y axis', nick: 'Y', default: vec([0, 1, 0]), optional: true },
    ],
    outputs: [out('Plane', 'P')],
    solve: (a) => {
      const x = unit(asVector(a[1] as Value));
      const z = unit(cross(x, asVector(a[2] as Value)));
      return [{ t: 'plane', o: asPoint(a[0] as Value), x, y: cross(z, x), z }];
    },
  },
  /* ------------------------------------------------------------- curve -- */
  {
    id: 'line',
    name: 'Line',
    category: 'Curve',
    help: 'A line from A to B.',
    inputs: [geo('Start', 'A'), geo('End', 'B')],
    outputs: [out('Line', 'L')],
    solve: (a) => [crv(line(asPoint(a[0] as Value), asPoint(a[1] as Value)))],
  },
  {
    id: 'linesdl',
    name: 'Line SDL',
    category: 'Curve',
    help: 'A line from a start, a direction and a length.',
    inputs: [geo('Start', 'S'), { name: 'Direction', nick: 'D', default: vec([0, 0, 1]), optional: true }, num('Length', 'L', 1)],
    outputs: [out('Line', 'L')],
    solve: (a) => {
      const s = asPoint(a[0] as Value);
      return [crv(line(s, add(s, scale(unit(asVector(a[1] as Value)), asNumber(a[2] as Value)))))];
    },
  },
  {
    id: 'polyline',
    name: 'Polyline',
    category: 'Curve',
    help: 'Straight segments through points.',
    inputs: [geo('Vertices', 'V', 'list'), { name: 'Closed', nick: 'C', default: false, optional: true }],
    outputs: [out('Polyline', 'Pl')],
    solve: (a) => {
      const pts = list(a[0] as Value[]).map(asPoint);
      if (asBool(a[1] as Value) && pts.length > 2) pts.push(pts[0] as Vec3);
      return [crv(polyline(pts))];
    },
  },
  {
    id: 'interp',
    name: 'Interpolate',
    category: 'Curve',
    help: 'A smooth curve through points; Periodic runs on round to the first of them without a kink. The knots are spaced evenly (0), by the distance from point to point (1) or by the root of it (2).',
    inputs: [geo('Vertices', 'V', 'list'), num('Degree', 'D', 3), { name: 'Periodic', nick: 'P', default: false }, num('Knot Style', 'K', 1)],
    outputs: [out('Curve', 'C'), out('Length', 'L'), out('Domain', 'D')],
    solve: (a) => {
      const c = curveThrough(list(a[0] as Value[]).map(asPoint), Math.round(asNumber(a[1] as Value)), asBool(a[2] as Value), Math.round(asNumber(a[3] as Value)));
      const [t0, t1] = curveDomain(c);
      return [crv(c), curveLength(c), { t: 'dom', a: t0, b: t1 }];
    },
  },
  {
    id: 'nurbscrv',
    name: 'Nurbs Curve',
    category: 'Curve',
    help: 'A curve with these control points; Periodic runs on round to the first of them without a kink. Its length and its domain.',
    inputs: [geo('Vertices', 'V', 'list'), num('Degree', 'D', 3), { name: 'Periodic', nick: 'P', default: false }],
    outputs: [out('Curve', 'C'), out('Length', 'L'), out('Domain', 'D')],
    solve: (a) => {
      const p = list(a[0] as Value[]).map(asPoint);
      const degree = Math.max(1, Math.round(asNumber(a[1] as Value)));
      let c: NurbsCurve;
      if (asBool(a[2] as Value)) {
        const ring = p.length > 1 && dist(p[0] as Vec3, p[p.length - 1] as Vec3) < 1e-9 ? p.slice(0, -1) : p;
        if (ring.length < 3) throw new Error('A curve that runs round needs three different points at least.');
        const q = Math.min(degree, ring.length - 1);
        // The first few points come round again, on knots that never pile up.
        const points = [...ring, ...ring.slice(0, q)];
        c = makeNonPeriodic({ degree: q, points, weights: points.map(() => 1), knots: Array.from({ length: points.length + q + 1 }, (_, i) => i - q) });
      } else c = makeCurve(degree, p);
      const [t0, t1] = curveDomain(c);
      return [crv(c), curveLength(c), { t: 'dom', a: t0, b: t1 }];
    },
  },
  {
    id: 'circle',
    name: 'Circle',
    category: 'Curve',
    help: 'A circle on a plane.',
    inputs: [{ name: 'Plane', nick: 'P', default: XY, optional: true }, num('Radius', 'R', 1)],
    outputs: [out('Circle', 'C')],
    solve: (a) => {
      const p = asPlane(a[0] as Value);
      return [crv(circle(p.o, p.z, asNumber(a[1] as Value)))];
    },
  },
  {
    id: 'circlecnr',
    name: 'Circle CNR',
    category: 'Curve',
    help: 'A circle by centre, normal and radius.',
    inputs: [geo('Centre', 'C'), { name: 'Normal', nick: 'N', default: vec([0, 0, 1]), optional: true }, num('Radius', 'R', 1)],
    outputs: [out('Circle', 'C')],
    solve: (a) => [crv(circle(asPoint(a[0] as Value), asVector(a[1] as Value), asNumber(a[2] as Value)))],
  },
  {
    id: 'arc3',
    name: 'Arc 3Pt',
    category: 'Curve',
    help: 'An arc through three points, the plane it lies in and its radius.',
    inputs: [geo('A', 'A'), geo('B', 'B'), geo('C', 'C')],
    outputs: [out('Arc', 'A'), out('Plane', 'P'), out('Radius', 'R')],
    solve: (a) => {
      const [p, q, r] = [asPoint(a[0] as Value), asPoint(a[1] as Value), asPoint(a[2] as Value)];
      const c = circleThrough(p, q, r);
      if (!c) throw new Error('The points lie in a line.');
      const x = unit(sub(p, c.center));
      const y = unit(cross(c.normal, x));
      let end = Math.atan2(dot(sub(r, c.center), y), dot(sub(r, c.center), x));
      if (end <= 0) end += 2 * Math.PI;
      return [crv(arc(c.center, x, y, c.radius, 0, end)), { t: 'plane', o: c.center, x, y, z: c.normal }, c.radius];
    },
  },
  {
    id: 'rect',
    name: 'Rectangle',
    category: 'Curve',
    help: 'A rectangle on a plane: centred on its origin when its size each way is a number, or between the two ends of a domain. A radius rounds its corners. Its length too.',
    inputs: [{ name: 'Plane', nick: 'P', default: XY, optional: true }, num('X size', 'X', 2), num('Y size', 'Y', 1), num('Radius', 'R', 0)],
    outputs: [out('Rectangle', 'R'), out('Length', 'L')],
    solve: (a) => {
      const p = asPlane(a[0] as Value);
      const reach = (v: Value) => {
        if (typeof v === 'object' && v.t === 'dom') return [v.a, v.b] as const;
        const half = asNumber(v) / 2;
        return [-half, half] as const;
      };
      const [x, y] = [reach(a[1] as Value), reach(a[2] as Value)];
      const c = rectangleIn(p, inPlane(p, x[0], y[0]), inPlane(p, x[1], y[1]), Math.max(0, asNumber(a[3] as Value)));
      return [crv(c), curveLength(c)];
    },
  },
  {
    id: 'polygon',
    name: 'Polygon',
    category: 'Curve',
    help: 'A regular polygon on a plane, its corners rounded if a radius is given; its length too.',
    inputs: [{ name: 'Plane', nick: 'P', default: XY, optional: true }, num('Radius', 'R', 1), num('Segments', 'S', 6), num('Fillet Radius', 'Rf', 0)],
    outputs: [out('Polygon', 'P'), out('Length', 'L')],
    solve: (a) => {
      const p = asPlane(a[0] as Value);
      const plain = polygonCurve(p.o, asNumber(a[1] as Value), Math.max(3, Math.round(asNumber(a[2] as Value))), p.z);
      const r = asNumber(a[3] as Value);
      const c = r > 0 ? (roundCorners(plain.points.slice(0, -1) as Vec3[], r, true)[0] ?? plain) : plain;
      return [crv(c), curveLength(c)];
    },
  },
  {
    id: 'divide',
    name: 'Divide Curve',
    category: 'Curve',
    help: 'Points along a curve at equal steps of its length, with the directions and parameters there. A closed curve gives as many points as pieces, an open one one more. With Kinks its corners are among them.',
    inputs: [geo('Curve', 'C'), num('Count', 'N', 10), { name: 'Kinks', nick: 'K', default: false, optional: true }],
    outputs: [out('Points', 'P'), out('Tangents', 'T'), out('Parameters', 't')],
    solve: (a) => {
      const c = asCurve(a[0] as Value);
      let us = openRing(c, divideByLength(c, Math.max(1, Math.round(asNumber(a[1] as Value)))));
      if (a[2] !== undefined && asBool(a[2] as Value)) us = [...us, ...kinks(c).filter((k) => !us.some((u) => Math.abs(u - k) < 1e-9))].sort((p, q) => p - q);
      return [us.map((u) => pt(curvePoint(c, u))), us.map((u) => vec(curveTangent(c, u))), us];
    },
  },
  {
    id: 'evalcrv',
    name: 'Evaluate Curve',
    category: 'Curve',
    help: 'The point and tangent at a fraction (0 to 1) along a curve, and the angle there between the way in and the way out, in radians: 0 except at a corner.',
    inputs: [geo('Curve', 'C'), num('Parameter', 't', 0.5)],
    outputs: [out('Point', 'P'), out('Tangent', 'T'), out('Angle', 'A')],
    solve: (a) => {
      const c = asCurve(a[0] as Value);
      const [d0, d1] = curveDomain(c);
      const u = d0 + (d1 - d0) * Math.max(0, Math.min(1, asNumber(a[1] as Value)));
      const e = (d1 - d0) * 1e-7;
      const [into, away] = [curveTangent(c, Math.max(d0, u - e)), curveTangent(c, Math.min(d1, u + e))];
      const bend = Math.acos(Math.max(-1, Math.min(1, dot(into, away))));
      return [pt(curvePoint(c, u)), vec(curveTangent(c, u)), bend < 1e-4 ? 0 : bend];
    },
  },
  { id: 'crvlen', name: 'Length', category: 'Curve', help: 'The length of a curve.', inputs: [geo('Curve', 'C')], outputs: [out('Length', 'L')], solve: (a) => [curveLength(asCurve(a[0] as Value))] },
  {
    id: 'endpts',
    name: 'End Points',
    category: 'Curve',
    help: 'Where a curve starts and ends.',
    inputs: [geo('Curve', 'C')],
    outputs: [out('Start', 'S'), out('End', 'E')],
    solve: (a) => curveEnds(asCurve(a[0] as Value)).map(pt),
  },
  {
    id: 'closestpt',
    name: 'Curve Closest Point',
    category: 'Curve',
    help: 'The point on a curve nearest a point, how far along the curve it is (0 to 1), and how far away.',
    inputs: [geo('Point', 'P'), geo('Curve', 'C')],
    outputs: [out('Point', 'P'), out('Parameter', 't'), out('Distance', 'D')],
    solve: (a) => {
      const c = asCurve(a[1] as Value);
      const p = asPoint(a[0] as Value);
      const u = closestParam(c, p);
      const [d0, d1] = curveDomain(c);
      const q = curvePoint(c, u);
      return [pt(q), (u - d0) / (d1 - d0), dist(p, q)];
    },
  },
  {
    id: 'flip',
    name: 'Flip Curve',
    category: 'Curve',
    help: 'A curve turned round; with a guide, only if it runs against it. Whether it was turned.',
    inputs: [geo('Curve', 'C'), optional(geo('Guide', 'G'))],
    outputs: [out('Curve', 'C'), out('Flag', 'F')],
    solve: (a) => {
      const c = asCurve(a[0] as Value);
      if (a[1] === undefined) return [crv(reverseCurve(c)), true];
      const g = asCurve(a[1] as Value);
      const ends = (x: NurbsCurve): [Vec3, Vec3] => [curvePoint(x, curveDomain(x)[0]), curvePoint(x, curveDomain(x)[1])];
      const [[s, e], [gs, ge]] = [ends(c), ends(g)];
      // Closed curves have no ends to go by: their ways at the nearest places are compared.
      const against =
        dist(s, e) < 1e-9 || dist(gs, ge) < 1e-9 ? dot(curveTangent(c, curveDomain(c)[0]), curveTangent(g, closestParam(g, s))) < 0 : dist(s, ge) + dist(e, gs) < dist(s, gs) + dist(e, ge);
      return [crv(against ? reverseCurve(c) : c), against];
    },
  },
  {
    id: 'rebuildcrv',
    name: 'Rebuild Curve',
    category: 'Curve',
    help: 'A curve with a set number of control points; Tangents keeps the way it sets out and arrives.',
    inputs: [geo('Curve', 'C'), num('Degree', 'D', 3), num('Count', 'N', 10), { name: 'Tangents', nick: 'T', default: false }],
    outputs: [out('Curve', 'C')],
    solve: (a) => {
      const c = asCurve(a[0] as Value);
      const made = rebuildCurve(c, Math.max(4, Math.round(asNumber(a[2] as Value))), Math.round(asNumber(a[1] as Value)));
      if (!asBool(a[3] as Value)) return [crv(made)];
      // The control points beside the ends are what gives a curve its way there: they are set on the old tangents.
      const points = [...made.points];
      const [u0, u1] = curveDomain(c);
      const last = points.length - 1;
      points[1] = add(points[0] as Vec3, scale(curveTangent(c, u0), dist(points[0] as Vec3, points[1] as Vec3)));
      points[last - 1] = sub(points[last] as Vec3, scale(curveTangent(c, u1), dist(points[last] as Vec3, points[last - 1] as Vec3)));
      return [crv({ ...made, points })];
    },
  },
  /* ----------------------------------------------------------- surface -- */
  {
    id: 'loft',
    name: 'Loft',
    category: 'Surface',
    help: 'A surface through curves. Loft Options, wired into Options, says more about how it is made.',
    inputs: [geo('Curves', 'C', 'list'), { name: 'Straight', nick: 'S', default: false, optional: true }, { name: 'Options', nick: 'O', kind: 'text', optional: true }],
    outputs: [out('Loft', 'L')],
    solve: (a) => [srf(a[2] === undefined ? loft(list(a[0] as Value[]).map(asCurve), 3, asBool(a[1] as Value)) : loftWith(list(a[0] as Value[]).map(asCurve), String(a[2])))],
  },
  {
    id: 'revolve',
    name: 'Revolution',
    category: 'Surface',
    help: 'A curve turned round an axis (a line).',
    inputs: [geo('Curve', 'C'), geo('Axis', 'A'), num('Angle (degrees)', 'D', 360)],
    outputs: [out('Surface', 'S')],
    solve: (a) => {
      const [p, q] = curveEnds(asCurve(a[1] as Value));
      return [srf(revolve(asCurve(a[0] as Value), p, sub(q, p), (asNumber(a[2] as Value) * Math.PI) / 180))];
    },
  },
  {
    id: 'extrude',
    name: 'Extrude',
    category: 'Surface',
    help: 'A curve pulled along a vector.',
    inputs: [geo('Base', 'B'), { name: 'Direction', nick: 'D', default: vec([0, 0, 1]), optional: true }],
    outputs: [out('Extrusion', 'E')],
    solve: (a) => [srf(extrude(asCurve(a[0] as Value), asVector(a[1] as Value)))],
  },
  {
    id: 'sweep1',
    name: 'Sweep1',
    category: 'Surface',
    help: 'Sections carried along a rail: each counts where it stands on the rail, and the surface goes smoothly from one to the next.',
    inputs: [geo('Rail', 'R'), geo('Sections', 'S', 'list')],
    outputs: [out('Surface', 'S')],
    solve: (a) => [srf(sweepAlong(asCurve(a[0] as Value), (a[1] as Value[]).map(asCurve)))],
  },
  {
    id: 'edgesrf',
    name: 'Edge Surface',
    category: 'Surface',
    help: 'A surface from two, three or four edges.',
    inputs: [geo('Edge A', 'A'), geo('Edge B', 'B'), optional(geo('Edge C', 'C')), optional(geo('Edge D', 'D'))],
    outputs: [out('Surface', 'S')],
    solve: (a) => [srf(edgeSurface(a.flatMap((v) => (v === undefined ? [] : [asCurve(v as Value)]))))],
  },
  {
    id: 'srfpts',
    name: 'Surface From Points',
    category: 'Surface',
    help: 'A surface through a grid of points, row by row; or, without Interpolate, one that has them for its control points.',
    inputs: [geo('Points', 'P', 'list'), num('U count', 'U', 4), { name: 'Interpolate', nick: 'I', default: true }],
    outputs: [out('Surface', 'S')],
    solve: (a) => {
      const pts = list(a[0] as Value[]).map(asPoint);
      const u = Math.max(2, Math.round(asNumber(a[1] as Value)));
      if (pts.length % u || pts.length < 2 * u) throw new Error(`${pts.length} points cannot be laid out in rows of ${u}.`);
      const rows: Vec3[][] = [];
      for (let i = 0; i + u <= pts.length; i += u) rows.push(pts.slice(i, i + u));
      return [srf(asBool(a[2] as Value) ? surfaceThroughPoints(rows, 3, 3) : controlSurface(rows))];
    },
  },
  {
    id: 'planesrf',
    name: 'Plane Surface',
    category: 'Surface',
    help: 'A flat rectangle on a plane.',
    inputs: [{ name: 'Plane', nick: 'P', default: XY, optional: true }, num('X size', 'X', 2), num('Y size', 'Y', 2)],
    outputs: [out('Surface', 'S')],
    solve: (a) => {
      const p = asPlane(a[0] as Value);
      const x = asNumber(a[1] as Value) / 2;
      const y = asNumber(a[2] as Value) / 2;
      return [srf(planeSurface(inPlane(p, -x, -y), inPlane(p, x, -y), inPlane(p, x, y), inPlane(p, -x, y)))];
    },
  },
  {
    id: 'divsrf',
    name: 'Divide Surface',
    category: 'Surface',
    help: 'A grid of points on a surface, a branch for each row, with the way the surface faces at each and its place in u and v (shares from 0 to 1).',
    inputs: [geo('Surface', 'S'), num('U', 'U', 10), num('V', 'V', 10)],
    outputs: [out('Points', 'P'), out('Normals', 'N'), out('Parameters', 'uv')],
    solve: (a) => {
      const s = asSurface(a[0] as Value);
      const nu = Math.max(1, Math.round(asNumber(a[1] as Value)));
      const nv = Math.max(1, Math.round(asNumber(a[2] as Value)));
      const [u0, u1] = surfaceDomainU(s);
      const [v0, v1] = surfaceDomainV(s);
      const rows = <R extends Value>(f: (u: number, v: number, i: number, j: number) => R) =>
        new Branches(Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_x, j) => f(u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * j) / nv, i, j))));
      return [rows((u, v) => pt(surfacePoint(s, u, v))), rows((u, v) => vec(surfaceNormal(s, u, v))), rows((_u, _v, i, j) => pt([i / nu, j / nv, 0]))];
    },
  },
  {
    id: 'evalsrf',
    name: 'Evaluate Surface',
    category: 'Surface',
    help: 'What a surface is like at a place on it, given as a point whose x and y are u and v (0 to 1): the point, the normal, the ways u and v run, and the frame of the three.',
    inputs: [geo('Surface', 'S'), { name: 'Point', nick: 'uv', default: pt([0.5, 0.5, 0]), optional: true }],
    outputs: [out('Point', 'P'), out('Normal', 'N'), out('U direction', 'U'), out('V direction', 'V'), out('Frame', 'F')],
    solve: (a) => {
      const s = asSurface(a[0] as Value);
      const [u0, u1] = surfaceDomainU(s);
      const [v0, v1] = surfaceDomainV(s);
      const at = asPoint(a[1] as Value);
      const u = u0 + (u1 - u0) * at[0];
      const v = v0 + (v1 - v0) * at[1];
      const [o, n] = [surfacePoint(s, u, v), surfaceNormal(s, u, v)];
      const [, du, dv] = surfaceDerivs(s, u, v);
      const x = length(du) > 1e-12 ? unit(du) : unit(cross(dv, n));
      return [pt(o), vec(n), vec(du), vec(dv), { t: 'plane', o, x, y: unit(cross(n, x)), z: n }];
    },
  },
  {
    id: 'rebuildsrf',
    name: 'Rebuild Surface',
    category: 'Surface',
    help: 'A surface with a set number of control points.',
    inputs: [geo('Surface', 'S'), num('U count', 'U', 8), num('V count', 'V', 8)],
    outputs: [out('Surface', 'S')],
    solve: (a) => [srf(rebuildSurface(asSurface(a[0] as Value), Math.max(4, Math.round(asNumber(a[1] as Value))), Math.max(4, Math.round(asNumber(a[2] as Value)))))],
  },
  /* ------------------------------------------------------------- solid -- */
  {
    id: 'box',
    name: 'Center Box',
    category: 'Solid',
    help: 'A box centred on a plane’s origin.',
    inputs: [{ name: 'Base', nick: 'B', default: XY, optional: true }, num('X', 'X', 1), num('Y', 'Y', 1), num('Z', 'Z', 1)],
    outputs: [out('Box', 'B')],
  },
  {
    id: 'sphere',
    name: 'Sphere',
    category: 'Solid',
    help: 'A sphere standing round the origin of a plane (or round a point).',
    inputs: [{ name: 'Base', nick: 'B', default: XY, optional: true }, num('Radius', 'R', 1)],
    outputs: [out('Sphere', 'S')],
  },
  {
    id: 'cylinder',
    name: 'Cylinder',
    category: 'Solid',
    help: 'A cylinder on a plane.',
    inputs: [{ name: 'Base', nick: 'B', default: XY, optional: true }, num('Radius', 'R', 1), num('Length', 'L', 2)],
    outputs: [out('Cylinder', 'C')],
  },
  {
    id: 'cone',
    name: 'Cone',
    category: 'Solid',
    help: 'A cone on a plane.',
    inputs: [{ name: 'Base', nick: 'B', default: XY, optional: true }, num('Radius', 'R', 1), num('Length', 'L', 2)],
    outputs: [out('Cone', 'C'), out('Tip', 'T')],
  },
  { id: 'union', name: 'Solid Union', category: 'Solid', help: 'Solids joined into one.', inputs: [geo('Breps', 'B', 'list')], outputs: [out('Result', 'R')] },
  { id: 'difference', name: 'Solid Difference', category: 'Solid', help: 'A minus B.', inputs: [geo('Breps A', 'A'), geo('Breps B', 'B', 'list')], outputs: [out('Result', 'R')] },
  { id: 'intersection', name: 'Solid Intersection', category: 'Solid', help: 'Where A and B overlap.', inputs: [geo('Breps A', 'A'), geo('Breps B', 'B', 'list')], outputs: [out('Result', 'R')] },
  {
    id: 'fillet',
    name: 'Fillet Edges',
    category: 'Solid',
    help: 'The edges of a solid rounded: those whose numbers are given, or all of them.',
    inputs: [geo('Shape', 'S'), num('Radius', 'R', 0.2), optional(num('Edges', 'E', undefined, 'list'))],
    outputs: [out('Brep', 'B')],
  },
  {
    id: 'cap',
    name: 'Brep Join',
    category: 'Solid',
    help: 'Surfaces joined (and closed into a solid when they can be).',
    inputs: [geo('Surfaces', 'S', 'list')],
    outputs: [out('Breps', 'B'), out('Closed', 'C')],
  },
  {
    id: 'bbx',
    name: 'Brep | Brep',
    category: 'Solid',
    help: 'Curves where two surfaces or solids meet, and points where curves cross them.',
    inputs: [geo('Brep A', 'A'), geo('Brep B', 'B')],
    outputs: [out('Curves', 'C'), out('Points', 'P')],
  },
  {
    id: 'splitbrep',
    name: 'Split Brep',
    category: 'Solid',
    help: 'A surface, polysurface or curve cut into pieces by another (curves cut straight down, along Z).',
    inputs: [geo('Brep', 'B'), geo('Cutter', 'C')],
    outputs: [out('Pieces', 'P')],
  },
  { id: 'caps', name: 'Cap Holes', category: 'Solid', help: 'Flat openings of a polysurface filled, closing it into a solid where it can.', inputs: [geo('Brep', 'B')], outputs: [out('Brep', 'B')] },
  {
    id: 'debrep',
    name: 'Deconstruct Brep',
    category: 'Solid',
    help: 'The faces of a surface or polysurface, its edges as curves, and its corners.',
    inputs: [geo('Brep', 'B')],
    outputs: [out('Faces', 'F'), out('Edges', 'E'), out('Vertices', 'V')],
  },
  {
    id: 'volume',
    name: 'Volume',
    category: 'Solid',
    help: 'The volume of a closed solid or mesh, and the middle of that volume.',
    inputs: [geo('Geometry', 'G')],
    outputs: [out('Volume', 'V'), out('Centroid', 'C')],
    solveWith: async (a, _node, ctx) => {
      const b = await solidOf(a[0] as Value, ctx);
      if (typeof b === 'object' && b.t === 'brep') {
        const p = await ctx.occt<{ volumeCentre: Vec3 | null }>('properties', { item: { brep: b.b.brep } });
        return [b.b.volume, p.volumeCentre ? pt(p.volumeCentre) : undefined];
      }
      if (typeof b === 'object' && b.t === 'mesh') {
        const v = meshVolume(b.m);
        return [Math.abs(v.volume), pt(v.centroid)];
      }
      throw new Error('Expected a solid or a closed mesh.');
    },
  },
  /* --------------------------------------------------------- transform -- */
  {
    id: 'move',
    name: 'Move',
    category: 'Transform',
    help: 'Geometry moved by a vector.',
    inputs: [geo('Geometry', 'G'), { name: 'Motion', nick: 'T', default: vec([0, 0, 10]), optional: true }],
    outputs: [out('Geometry', 'G'), out('Transform', 'X')],
  },
  {
    id: 'rotate',
    name: 'Rotate',
    category: 'Transform',
    help: 'Geometry turned about a plane’s origin and normal.',
    inputs: [geo('Geometry', 'G'), num('Angle (radians)', 'A', Math.PI / 2), { name: 'Plane', nick: 'P', default: XY, optional: true }],
    outputs: [out('Geometry', 'G'), out('Transform', 'X')],
  },
  {
    id: 'scale',
    name: 'Scale',
    category: 'Transform',
    help: 'Geometry scaled about a centre.',
    inputs: [geo('Geometry', 'G'), { name: 'Centre', nick: 'C', default: pt([0, 0, 0]), optional: true }, num('Factor', 'F', 0.5)],
    outputs: [out('Geometry', 'G'), out('Transform', 'X')],
  },
  {
    id: 'mirror',
    name: 'Mirror',
    category: 'Transform',
    help: 'Geometry mirrored in a plane.',
    inputs: [geo('Geometry', 'G'), { name: 'Plane', nick: 'P', default: { ...XY, z: [1, 0, 0] } as Plane, optional: true }],
    outputs: [out('Geometry', 'G'), out('Transform', 'X')],
  },
  {
    id: 'array',
    name: 'Linear Array',
    category: 'Transform',
    help: 'Copies in a row.',
    inputs: [geo('Geometry', 'G'), { name: 'Direction', nick: 'D', default: vec([10, 0, 0]), optional: true }, num('Count', 'N', 5)],
    outputs: [out('Geometry', 'G'), out('Transform', 'X')],
  },
  {
    id: 'polararray',
    name: 'Polar Array',
    category: 'Transform',
    help: 'Copies round a plane’s origin.',
    inputs: [geo('Geometry', 'G'), { name: 'Plane', nick: 'P', default: XY, optional: true }, num('Count', 'N', 6), num('Angle (radians)', 'A', 2 * Math.PI)],
    outputs: [out('Geometry', 'G'), out('Transform', 'X')],
  },
  /* ------------------------------------------------------------ script -- */
  {
    id: 'script',
    name: 'JavaScript',
    category: 'Script',
    help: 'Your own code: x, y and z come in, whatever you put in "a" goes out (points as [x, y, z]).',
    inputs: [geo('x', 'x', 'list', true), geo('y', 'y', 'list', true), geo('z', 'z', 'list', true)],
    outputs: [out('a', 'a')],
  },
];

const byId = new Map(COMPONENTS.map((c) => [c.id, c]));
/** Every component by its id: those built in, and those plugins have added. */
export const COMPONENT_BY_ID: ReadonlyMap<string, ComponentDef> = byId;

/** Components added while the program runs, by who added them. */
const extras = new Map<string, readonly ComponentDef[]>();
let everything: readonly ComponentDef[] = COMPONENTS;
/** Sets the components one owner (a plugin) adds, in place of any it added before; an empty list takes them away. */
export function setExtraComponents(owner: string, defs: readonly ComponentDef[]): void {
  for (const old of extras.get(owner) ?? []) byId.delete(old.id);
  const fresh = defs.filter((d) => !byId.has(d.id));
  if (fresh.length) extras.set(owner, fresh);
  else extras.delete(owner);
  for (const d of fresh) byId.set(d.id, d);
  everything = extras.size ? [...COMPONENTS, ...[...extras.values()].flat()] : COMPONENTS;
}
/** The components plugins have added: each plugin's own, by its id. */
export const pluginComponents = (): ReadonlyMap<string, readonly ComponentDef[]> => new Map([...extras].filter(([owner]) => owner !== 'built in'));
/** Every component there is now. */
export const allComponents = (): readonly ComponentDef[] => everything;

/* -------------------------------------------- async (solids, transforms) -- */

export async function solveAsync(def: ComponentDef, a: readonly (Value | readonly Value[])[], node: NodeData, ctx: SolveContext): Promise<Result[]> {
  const brep = (o: OcShape): Value => ({ t: 'brep', b: o });
  /** The first input carried by a matrix, and the matrix; and copies of it carried by several. */
  const carried = async (m: Matrix) => [await moveValue(a[0] as Value, m, ctx), { t: 'xform', m } as Value];
  const copies = async (list: readonly Matrix[]) => [await Promise.all(list.map((m) => moveValue(a[0] as Value, m, ctx))), list.map((m): Value => ({ t: 'xform', m }))];
  const asBrep = async (v: Value): Promise<string> => {
    if (typeof v === 'object' && v.t === 'brep') return v.b.brep;
    if (typeof v === 'object' && v.t === 'srf') return (await ctx.occt<OcShape>('fromSurfaces', { surfaces: [v.s], solid: false })).brep;
    throw new Error('Expected a solid or a surface.');
  };
  switch (def.id) {
    case 'box': {
      const p = asPlane(a[0] as Value);
      const [x, y, z] = [asNumber(a[1] as Value) / 2, asNumber(a[2] as Value) / 2, asNumber(a[3] as Value) / 2];
      const b = await ctx.occt<OcShape>('box', { min: [p.o[0] - x, p.o[1] - y, p.o[2] - z], max: [p.o[0] + x, p.o[1] + y, p.o[2] + z] });
      return [brep(b)];
    }
    case 'sphere':
      return [brep(await ctx.occt<OcShape>('sphere', { center: asPlane(a[0] as Value).o, radius: asNumber(a[1] as Value) }))];
    case 'cylinder': {
      const p = asPlane(a[0] as Value);
      return [brep(await ctx.occt<OcShape>('cylinder', { base: p.o, axis: p.z, radius: asNumber(a[1] as Value), height: asNumber(a[2] as Value) }))];
    }
    case 'cone': {
      const p = asPlane(a[0] as Value);
      return [brep(await ctx.occt<OcShape>('cone', { base: p.o, axis: p.z, radius: asNumber(a[1] as Value), height: asNumber(a[2] as Value) })), pt(add(p.o, scale(p.z, asNumber(a[2] as Value))))];
    }
    case 'union': {
      const items = list(a[0] as Value[]);
      if (items.length < 2) return [items[0]];
      const all = await Promise.all(items.map(asBrep));
      return [brep(await ctx.occt<OcShape>('boolean', { a: all[0], b: all.slice(1), kind: 'union' }))];
    }
    case 'difference':
    case 'intersection': {
      const others = await Promise.all(list(a[1] as Value[]).map(asBrep));
      return [brep(await ctx.occt<OcShape>('boolean', { a: await asBrep(a[0] as Value), b: others, kind: def.id }))];
    }
    case 'fillet':
      return [
        brep(await ctx.occt<OcShape>('fillet', { brep: await asBrep(a[0] as Value), radius: asNumber(a[1] as Value), edges: list((a[2] ?? []) as Value[]).map((v) => Math.round(asNumber(v))) })),
      ];
    case 'cap': {
      const parts = list(a[0] as Value[]);
      // Bare surfaces are sewn at once; polysurfaces among them are joined by their edges.
      const made = parts.every((v) => typeof v === 'object' && v.t === 'srf')
        ? [await ctx.occt<OcShape>('fromSurfaces', { surfaces: parts.map(asSurface), solid: true })]
        : (await ctx.occt<{ shape: OcShape }[]>('join', { items: parts.map(refOfValue) })).map((m) => m.shape);
      return [made.map(brep), made.map((b) => b.solid)];
    }
    case 'bbx': {
      const found = await ctx.occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [refOfValue(a[0] as Value), refOfValue(a[1] as Value)] });
      return [found.curves.map(crv), found.points.map(pt)];
    }
    case 'splitbrep': {
      const cut = await ctx.occt<{ curves: NurbsCurve[]; shapes: OcShape[] }>('split', { target: refOfValue(a[0] as Value), cutters: [refOfValue(a[1] as Value)], direction: [0, 0, 1], size: 1e4 });
      return [[...cut.curves.map(crv), ...cut.shapes.map(brep)]];
    }
    case 'caps': {
      const capped = await ctx.occt<{ shapes: OcShape[] }>('cap', { brep: await asBrep(a[0] as Value) });
      return [capped.shapes.map(brep)];
    }
    case 'debrep': {
      const b = a[0] as Value;
      const shape = typeof b === 'object' && b.t === 'brep' ? b.b : typeof b === 'object' && b.t === 'srf' ? await ctx.occt<OcShape>('fromSurfaces', { surfaces: [b.s], solid: false }) : null;
      if (!shape) throw new Error('Expected a surface or polysurface.');
      const faces = await ctx.occt<OcShape[]>('explode', { brep: shape.brep });
      const edges = await ctx.occt<NurbsCurve[]>('edgeCurves', { brep: shape.brep, edges: [...new Set(shape.mesh.edgeIds ?? shape.mesh.edges.map((_, i) => i))] });
      const corners: Vec3[] = [];
      for (const e of edges) for (const u of curveDomain(e)) if (!corners.some((q) => dist(q, curvePoint(e, u)) < 1e-6)) corners.push(curvePoint(e, u));
      return [faces.map(brep), edges.map(crv), corners.map(pt)];
    }
    case 'move':
      return carried(translation(asVector(a[1] as Value)));
    case 'rotate': {
      const p = asPlane(a[2] as Value);
      return carried(rotation(p.o, p.z, asNumber(a[1] as Value)));
    }
    case 'scale':
      return carried(scaling(asPoint(a[1] as Value), asNumber(a[2] as Value)));
    case 'mirror': {
      const p = asPlane(a[1] as Value);
      return carried(mirror(p.o, p.z));
    }
    case 'array': {
      const d = asVector(a[1] as Value);
      const n = Math.max(1, Math.min(1000, Math.round(asNumber(a[2] as Value))));
      return copies(Array.from({ length: n }, (_, i) => translation(scale(d, i))));
    }
    case 'polararray': {
      const p = asPlane(a[1] as Value);
      const n = Math.max(1, Math.min(1000, Math.round(asNumber(a[2] as Value))));
      const total = asNumber(a[3] as Value);
      const step = Math.abs(total - 2 * Math.PI) < 1e-9 ? total / n : total / Math.max(1, n - 1);
      return copies(Array.from({ length: n }, (_, i) => rotation(p.o, p.z, step * i)));
    }
    case 'script': {
      const plain = (v: Value | readonly Value[]) => list(v).map(toPlain);
      const result = await ctx.script(node.code ?? 'a = x;', { x: plain(a[0] as Value[]), y: plain(a[1] as Value[]), z: plain(a[2] as Value[]) });
      return [fromPlain(result)];
    }
  }
  throw new Error(`${def.name} cannot be worked out.`);
}

/** A value as the OpenCascade operations take it. */
export function refOfValue(v: Value): { brep: string } | { surface: NurbsSurface } | { curve: NurbsCurve } {
  if (typeof v === 'object') {
    if (v.t === 'brep') return { brep: v.b.brep };
    if (v.t === 'srf') return { surface: v.s };
    if (v.t === 'crv') return { curve: v.c };
    if (v.t === 'line') return { curve: line(v.a, v.b) };
  }
  throw new Error(`Expected a curve, surface or polysurface, got ${describe(v)}.`);
}

/** Values as plain data for scripts (points as [x, y, z]). */
export function toPlain(v: Value): unknown {
  if (typeof v !== 'object') return v;
  if (v.t === 'pt' || v.t === 'vec') return [...(v.t === 'pt' ? v.p : v.v)];
  if (v.t === 'crv') return { degree: v.c.degree, points: v.c.points, weights: v.c.weights, knots: v.c.knots };
  if (v.t === 'mesh') return { positions: v.m.positions, indices: v.m.indices, ...(v.colours ? { colours: v.colours } : {}) };
  if (v.t === 'line') return [[...v.a], [...v.b]];
  if (v.t === 'null') return null;
  if (v.t === 'cx') return { re: v.re, im: v.im };
  if (v.t === 'time') return new Date(v.ms).toISOString();
  if (v.t === 'matrix') return Array.from({ length: v.rows }, (_, r) => v.v.slice(r * v.cols, (r + 1) * v.cols));
  if (v.t === 'xform') return { transform: [...v.m] };
  if (v.t === 'dom') return { a: v.a, b: v.b };
  if (v.t === 'plane') return { origin: [...v.o], x: [...v.x], y: [...v.y], z: [...v.z] };
  if (v.t === 'cloud') return { cloud: v.p };
  if (v.t === 'group') return { group: v.items.map(toPlain) };
  if (v.t === 'face') return { face: [...v.v] };
  if (v.t === 'shown') return toPlain(v.v);
  return describe(v);
}

export function fromPlain(x: unknown): Value | Value[] {
  if (Array.isArray(x)) {
    if (x.length === 3 && x.every((n) => typeof n === 'number')) return pt(x as Vec3);
    return x.map((y) => fromPlain(y) as Value);
  }
  if (typeof x === 'number' || typeof x === 'string' || typeof x === 'boolean') return x;
  if (x && typeof x === 'object' && Array.isArray((x as { positions?: unknown }).positions) && Array.isArray((x as { indices?: unknown }).indices)) {
    const m = x as { positions: number[]; indices: number[]; colours?: number[] };
    return {
      t: 'mesh',
      m: { positions: m.positions.map(Number), indices: m.indices.map(Number) },
      ...(Array.isArray(m.colours) && m.colours.length === m.positions.length ? { colours: m.colours.map(Number) } : {}),
    };
  }
  if (x && typeof x === 'object') {
    const o = x as {
      re?: unknown;
      im?: unknown;
      transform?: unknown;
      origin?: unknown;
      x?: unknown;
      y?: unknown;
      z?: unknown;
      cloud?: unknown;
      group?: unknown;
      face?: unknown;
      a?: unknown;
      b?: unknown;
    };
    const numbers = (list: unknown, count: number): list is number[] => Array.isArray(list) && list.length === count && list.every((n) => typeof n === 'number');
    if (typeof o.re === 'number' && typeof o.im === 'number') return { t: 'cx', re: o.re, im: o.im };
    if (numbers(o.transform, 16)) return { t: 'xform', m: o.transform as unknown as Matrix };
    if (numbers(o.origin, 3) && numbers(o.x, 3) && numbers(o.y, 3)) {
      const [px, py] = [unit(o.x as unknown as Vec3), unit(o.y as unknown as Vec3)];
      return { t: 'plane', o: o.origin as unknown as Vec3, x: px, y: py, z: unit(cross(px, py)) };
    }
    if (Array.isArray(o.cloud) && o.cloud.length % 3 === 0 && o.cloud.every((n) => typeof n === 'number')) return { t: 'cloud', p: o.cloud as number[] };
    if (Array.isArray(o.group)) return { t: 'group', items: o.group.flatMap((item) => fromPlain(item)) };
    if (Array.isArray(o.face) && (o.face.length === 3 || o.face.length === 4) && o.face.every((n) => Number.isInteger(n))) return { t: 'face', v: o.face as number[] };
    if (typeof o.a === 'number' && typeof o.b === 'number' && Object.keys(o).length === 2) return { t: 'dom', a: o.a, b: o.b };
  }
  if (x && typeof x === 'object' && Array.isArray((x as { points?: unknown }).points)) {
    const c = x as { degree?: number; points: Vec3[]; weights?: number[]; knots?: number[] };
    return crv(makeCurve(c.degree ?? 3, c.points, c.weights, c.knots));
  }
  return x === undefined ? '' : x === null ? NULL : JSON.stringify(x);
}

/* ------------------------------------------------------------- solving -- */

export interface Wire {
  readonly from: { readonly node: string; readonly port: string };
  readonly to: { readonly node: string; readonly port: string };
}

export interface GraphNode {
  readonly id: string;
  readonly data: NodeData;
}

export interface Solution {
  readonly outputs: ReadonlyMap<string, readonly Tree[]>;
  readonly errors: ReadonlyMap<string, string>;
  /** Components that wait for something: an input that is wired but brings nothing. */
  readonly waiting?: ReadonlyMap<string, string>;
}

/** How deep the paths of an input go. An input with nothing but the one path {0} says nothing about where results belong. */
const depthOf = (t: Tree): number => (t.length === 0 || (t.length === 1 && t[0]?.path.length === 1 && t[0].path[0] === 0) ? 0 : Math.max(...t.map((b) => b.path.length)));

/**
 * The paths results go to, as Grasshopper chooses them: those of the input whose paths go
 * deepest (of equals one that takes items before one that takes lists, then the first),
 * counted on at the end when another input has more branches.
 */
function resultPaths(def: ComponentDef, inputs: readonly Tree[], count: number, principal = -1): (readonly number[])[] {
  let lead: Tree = [];
  let best = 0;
  for (const [i, p] of def.inputs.entries()) {
    const weight = depthOf(inputs[i] ?? []) * 2 - (p.access === 'list' ? 1 : 0);
    if (weight > best) {
      best = weight;
      lead = inputs[i] as Tree;
    }
  }
  if (inputs[principal]?.length) lead = inputs[principal] as Tree;
  const last = lead[lead.length - 1]?.path ?? [0];
  return Array.from({ length: count }, (_, b) => {
    const known = lead[b]?.path;
    if (known) return known;
    const beyond = b - Math.max(0, lead.length - 1);
    return [...last.slice(0, -1), (last[last.length - 1] ?? 0) + beyond];
  });
}

/**
 * Runs a component over its inputs: branch by branch, and within a branch item by item, the
 * shorter lists going on with their last item.  Things given one by one lie at the path the
 * inputs came from; a list lies in a branch of its own, one for each go, whenever the
 * component takes any input item by item (so that dividing three curves gives three lists).
 * One go that fails leaves a null in its place and the rest stand.
 */
export async function matchAndSolve(def: ComponentDef, inputs: readonly Tree[], node: NodeData, ctx: SolveContext): Promise<{ trees: Tree[]; failed?: string }> {
  const branchCount = Math.max(1, ...inputs.map((t) => t.length));
  const paths = resultPaths(
    def,
    inputs,
    branchCount,
    def.inputs.findIndex((p) => node.mods?.[`in:${p.nick}`]?.principal),
  );
  const byItem = def.inputs.some((p) => p.access !== 'list');
  /** What each go gave; null where an input was null or the go failed. */
  const goes: { readonly branch: number; readonly k: number; readonly results: readonly Result[] | null }[] = [];
  const errors: unknown[] = [];
  let ran = 0;
  for (let b = 0; b < branchCount; b++) {
    const branches = inputs.map((t) => t[Math.min(b, t.length - 1)] ?? { path: [0], items: [] });
    const itemCount = Math.max(1, ...def.inputs.map((p, i) => (p.access === 'list' ? 1 : (branches[i]?.items.length ?? 0))));
    for (let k = 0; k < itemCount; k++) {
      const args = def.inputs.map((p, i) => {
        const items = branches[i]?.items ?? [];
        if (p.access === 'list') return items;
        return items.length ? (items[Math.min(k, items.length - 1)] as Value) : (p.default as Value);
      });
      if (def.inputs.some((p, i) => !p.optional && p.default === undefined && (p.access === 'list' ? (args[i] as readonly Value[]).length === 0 : args[i] === undefined))) continue;
      // A null among the items asked for is answered with nulls, as Grasshopper does.
      if (!def.nulls && def.inputs.some((p, i) => p.access !== 'list' && args[i] !== undefined && isNull(args[i] as Value))) {
        goes.push({ branch: b, k, results: null });
        continue;
      }
      ran++;
      try {
        // A box wired where a solid is wanted is made one.
        for (const [i, p] of def.inputs.entries()) {
          if (p.kind !== 'brep') continue;
          const given = args[i];
          if (Array.isArray(given)) {
            if ((given as readonly Value[]).some(isBoxLike)) args[i] = await Promise.all((given as readonly Value[]).map((v) => solidOf(v, ctx)));
          } else if (given !== undefined && isBoxLike(given as Value)) args[i] = await solidOf(given as Value, ctx);
        }
        goes.push({ branch: b, k, results: def.solve ? await def.solve(args, node) : def.solveWith ? await def.solveWith(args, node, ctx) : await solveAsync(def, args, node, ctx) });
      } catch (error) {
        errors.push(error);
        goes.push({ branch: b, k, results: null });
      }
    }
  }
  if (errors.length && errors.length === ran) throw errors[0];
  const trees = def.outputs.map((_, o): Tree => {
    const lists = goes.some((g) => Array.isArray(g.results?.[o]) || g.results?.[o] instanceof Branches);
    const made = new Map<string, { path: readonly number[]; items: Value[] }>();
    const at = (path: readonly number[]): Value[] => {
      const key = pathKey(path);
      let branch = made.get(key);
      if (!branch) {
        branch = { path, items: [] };
        made.set(key, branch);
      }
      return branch.items;
    };
    if (!lists) for (const path of paths) at(path);
    for (const g of goes) {
      const home = paths[g.branch] as readonly number[];
      const own = lists && byItem ? [...home, g.k] : home;
      const r = g.results?.[o];
      if (r instanceof Branches) for (const [i, items] of r.lists.entries()) at([...own, i]).push(...items);
      else if (Array.isArray(r)) at(own).push(...(r as readonly Value[]));
      else if (lists) at(own).push(...(r === undefined || r === null ? [] : [r as Value]));
      else at(own).push((r as Value | undefined) ?? NULL);
    }
    return [...made.values()];
  });
  if (!errors.length) return { trees };
  const why = errors[0] instanceof Error ? errors[0].message : String(errors[0]);
  return { trees, failed: `${errors.length} of ${ran} failed: ${why}` };
}

const isBoxLike = (v: Value): boolean => typeof v === 'object' && (v.t === 'box' || v.t === 'tbox');
const solids = new WeakMap<object, OcShape>();

/** A box (or a twisted box) as the solid it is; anything else as it comes. */
export async function solidOf(v: Value, ctx: SolveContext): Promise<Value> {
  if (typeof v !== 'object' || (v.t !== 'box' && v.t !== 'tbox')) return v;
  let shape = solids.get(v);
  if (!shape) {
    const c = v.t === 'box' ? boxCorners(v) : v.c;
    const face = (i: number, j: number, k: number, l: number) => planeSurface(c[i] as Vec3, c[j] as Vec3, c[k] as Vec3, c[l] as Vec3);
    shape = await ctx.occt<OcShape>('fromSurfaces', { surfaces: [face(0, 3, 2, 1), face(4, 5, 6, 7), face(0, 1, 5, 4), face(1, 2, 6, 5), face(2, 3, 7, 6), face(3, 0, 4, 7)], solid: true });
    solids.set(v, shape);
  }
  return { t: 'brep', b: shape };
}

/** Several trees as one (several wires into one input): their branches joined path by path. */
export function joinBranches(trees: readonly Tree[]): Tree {
  const merged = new Map<string, Branch>();
  for (const t of trees)
    for (const b of t) {
      const key = pathKey(b.path);
      const old = merged.get(key);
      merged.set(key, { path: b.path, items: [...(old?.items ?? []), ...b.items] });
    }
  return [...merged.values()];
}

/** The key of an input inside a cluster that is fed from outside it. */
const feedKey = (node: string, port: string) => `${node}\u0000${port}`;

/**
 * Works a graph out, node by node in the order given.  `feeds` are trees handed to inputs from
 * outside the graph (a cluster's own inputs), joined to whatever is wired to them inside.
 */
/** The value a line of text stands for: a number, true or false, a point (1, 2, 3), or the text itself. */
export function valueOfLine(line: string): Value {
  const s = line.trim();
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return Number(s);
  if (/^(true|yes)$/i.test(s)) return true;
  if (/^(false|no)$/i.test(s)) return false;
  const p = /^[{(⟨]?\s*([-+]?[\d.]+(?:e[-+]?\d+)?)\s*,\s*([-+]?[\d.]+(?:e[-+]?\d+)?)\s*(?:,\s*([-+]?[\d.]+(?:e[-+]?\d+)?))?\s*[})⟩]?$/i.exec(s);
  if (p) return pt([Number(p[1]), Number(p[2]), Number(p[3] ?? 0)]);
  const d = /^([-+]?[\d.]+)\s+to\s+([-+]?[\d.]+)$/i.exec(s);
  if (d) return { t: 'dom', a: Number(d[1]), b: Number(d[2]) };
  return line;
}
/** Lines of text as a tree: a value on each, and a path by itself ({0;1}) before those of another branch. */
export function treeOfLines(text: string): Tree {
  const out: { path: number[]; items: Value[] }[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const path = /^\s*\{(\d+(?:;\d+)*)\}\s*$/.exec(line);
    if (path) out.push({ path: (path[1] as string).split(';').map(Number), items: [] });
    else {
      if (!out.length) out.push({ path: [0], items: [] });
      (out[out.length - 1] as (typeof out)[number]).items.push(valueOfLine(line));
    }
  }
  return out;
}
/** Data put away inside a port: solids go without the triangles they are drawn with, which are made again when it is taken out. */
export const putAway = (t: Tree): Tree =>
  t.map((b) => ({
    path: b.path,
    items: b.items.map((v) => (typeof v === 'object' && v.t === 'brep' ? { ...v, b: { ...v.b, mesh: { vertices: [], normals: [], triangles: [], edges: [] } } } : v)),
  }));
const drawnAgain = new Map<string, OcShape>();
async function openedTree(t: Tree, ctx: SolveContext): Promise<Tree> {
  const bare = (v: Value): v is Extract<Value, { t: 'brep' }> => typeof v === 'object' && v.t === 'brep' && !v.b.mesh.triangles.length;
  if (!t.some((b) => b.items.some(bare))) return t;
  const out: { path: readonly number[]; items: Value[] }[] = [];
  for (const b of t) {
    const items: Value[] = [];
    for (const v of b.items) {
      if (!bare(v)) items.push(v);
      else {
        const made = drawnAgain.get(v.b.brep) ?? (await ctx.occt<OcShape>('shade', { brep: v.b.brep }));
        if (drawnAgain.size > 200) drawnAgain.clear();
        drawnAgain.set(v.b.brep, made);
        items.push({ t: 'brep', b: made });
      }
    }
    out.push({ path: b.path, items });
  }
  return out;
}
/** A tree as a port's settings leave it. */
export function shapeTree(t: Tree, m: PortMods | undefined): Tree {
  if (!m) return t;
  const each = (v: Value): Value => {
    // (What a panel or a file gives is text; for a formula or degrees it is the number it reads as.)
    let out = typeof v === 'string' && (m.expression?.trim() || m.degrees) && v.trim() && Number.isFinite(Number(v)) ? Number(v) : v;
    if (m.invert && typeof out === 'boolean') out = !out;
    if (m.expression?.trim() && typeof out === 'number') out = evaluateExpression(m.expression, { x: out });
    if (m.degrees && typeof out === 'number') out = (out * Math.PI) / 180;
    if (typeof out !== 'object') return out;
    if (m.unitize && out.t === 'vec') return vec(unit(out.v));
    if (m.reparameterize && out.t === 'crv') return crv(reparam(out.c, 0, 1));
    if (m.reparameterize && out.t === 'srf') {
      const run = (knots: readonly number[]) => {
        const [a, b] = [knots[0] as number, knots[knots.length - 1] as number];
        return knots.map((k) => (k - a) / (b - a || 1));
      };
      return srf({ ...out.s, knotsU: run(out.s.knotsU), knotsV: run(out.s.knotsV) });
    }
    return out;
  };
  let tree: Tree = m.invert || m.expression?.trim() || m.degrees || m.unitize || m.reparameterize ? t.map((b) => ({ path: b.path, items: b.items.map(each) })) : t;
  const by = (id: string): Tree => {
    const work = COMPONENT_BY_ID.get(id)?.trees;
    return work?.([tree], { type: id })[0] ?? tree;
  };
  if (m.flatten && tree.length) tree = by('flatten');
  else if (m.graft) tree = by('graft');
  if (m.simplify) tree = by('simplify');
  if (m.reverse) tree = tree.map((b) => ({ path: b.path, items: [...b.items].reverse() }));
  return tree;
}

export async function solveGraph(nodes: readonly GraphNode[], given: readonly Wire[], outer: SolveContext, givenOrder: readonly string[], feeds?: ReadonlyMap<string, Tree>): Promise<Solution> {
  const outputs = new Map<string, Tree[]>();
  const errors = new Map<string, string>();
  const waiting = new Map<string, string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // Jumps of one name are joined without a wire: each that nothing is wired into takes what the one that is wired passes on.
  const jumped = jumpWires(nodes, given);
  const wires = jumped.length ? [...given, ...jumped] : given;
  const order = jumped.length ? orderOf(nodes, wires) : givenOrder;
  for (const id of order) {
    // Given up: what is found so far is not what is wanted any more.
    if (outer.over?.()) break;
    const node = byId.get(id);
    if (!node) continue;
    const def = defOf(node.data);
    if (!def || node.data.off) continue;
    // Inside a cluster the place is the cluster's and then the component's, so that each keeps its own memory.
    const at = outer.at ? `${outer.at}/${id}` : id;
    const { ctx, loose } = contextAt(outer, at);
    // What comes in, wire by wire: while none of it is new and the component is as it was, neither is what it gives.
    const wired = def.inputs.map((p) => {
      const trees = wires
        .filter((w) => w.to.node === id && w.to.port === p.nick)
        .map((w) => {
          const from = byId.get(w.from.node);
          const index = (from ? defOf(from.data) : undefined)?.outputs.findIndex((o) => o.nick === w.from.port) ?? -1;
          return outputs.get(w.from.node)?.[index] ?? NOTHING;
        });
      const fed = feeds?.get(feedKey(id, p.nick));
      return fed ? [fed, ...trees] : trees;
    });
    const from = wired.flat();
    const had = outer.cache?.get(at);
    let done: Solved;
    if (had && !had.loose && had.data === node.data && had.from.length === from.length && had.from.every((t, i) => t === from[i])) done = had.given;
    else {
      done = await solveNode(node, def, wired, ctx).catch((error: unknown) => ({ outputs: def.outputs.map(() => []), error: error instanceof Error ? error.message : String(error) }));
      // One that is worked out every time but gives what it gave does not set off all that follows it.
      if (had) done = { ...done, outputs: done.outputs.map((t, i) => (had.given.outputs[i] && sameTree(t, had.given.outputs[i]) ? had.given.outputs[i] : t)) };
      outer.cache?.set(at, { data: node.data, from, given: done, loose: loose() });
    }
    outputs.set(id, [...done.outputs]);
    if (done.error !== undefined) errors.set(id, done.error);
    if (done.waiting !== undefined) waiting.set(id, done.waiting);
  }
  if (outer.cache && !outer.at) for (const key of outer.cache.keys()) if (!byId.has(key.split('/')[0] as string)) outer.cache.delete(key);
  return { outputs, errors, waiting };
}

const NOTHING: Tree = [];

/** Works one component out from what is wired to each of its inputs. */
async function solveNode(node: GraphNode, def: ComponentDef, wired: readonly (readonly Tree[])[], ctx: SolveContext): Promise<Solved> {
  const mods = node.data.mods ?? {};
  /** What it gives, as its outputs are set to hand it on. */
  const give = (trees: readonly Tree[], error?: string): Solved => ({ outputs: trees.map((t, i) => shapeTree(t, mods[`out:${def.outputs[i]?.nick ?? ''}`])), ...(error ? { error } : {}) });
  const has = (nick: string) => Boolean(node.data.own?.[nick]?.length || mods[`in:${nick}`]?.kept?.trim());
  if (def.source && (def.inputs.length === 0 || (wired.every((w) => !w.length) && !def.inputs.some((p) => has(p.nick))))) {
    const own = await def.source(node.data, ctx);
    if (own || !def.inputs.length) return give(own ?? def.outputs.map(() => []));
  }
  const inputs: Tree[] = [];
  for (const [i, p] of def.inputs.entries()) {
    const trees = [...(wired[i] as readonly Tree[])];
    const own = mods[`in:${p.nick}`];
    if (!trees.length) {
      const inside = node.data.own?.[p.nick];
      if (inside?.length) trees.push(await openedTree(inside, ctx));
      else if (own?.kept?.trim()) trees.push(treeOfLines(own.kept));
    }
    inputs.push(!trees.length ? [] : shapeTree(trees.length === 1 ? (trees[0] as Tree) : joinBranches(trees), own));
  }
  if (def.id === 'panel') return give([inputs[0] ?? []]);
  if (def.treesWith) {
    const done = await def.treesWith(inputs, node.data, ctx);
    return Array.isArray(done) ? give(done) : give(done.trees, done.failed);
  }
  if (def.trees) return give(def.trees(inputs, node.data));
  // An input something is wired to never falls back on its own value: with nothing coming in, there is nothing to work out.
  const dry = def.inputs.findIndex((p, i) => !(p.optional && p.default === undefined) && !(inputs[i] as Tree).some((b) => b.items.length) && Boolean(wired[i]?.length));
  if (dry >= 0) return { ...give(def.outputs.map(() => [])), waiting: `Nothing comes in at ${def.inputs[dry]?.name ?? ''}.` };
  /** One go; what fails altogether is told apart from what the component says of it. */
  const go = async (given: readonly Tree[]): Promise<{ trees: Tree[]; failed?: string; thrown?: unknown }> => {
    try {
      return await matchAndSolve(def, given, node.data, ctx);
    } catch (error) {
      return { trees: [], failed: error instanceof Error ? error.message : String(error), thrown: error };
    }
  };
  let done = await go(inputs);
  if (wantsOther(done.failed)) {
    // A surface where a polysurface was expected, or the other way round.
    const other = await changedOver(def, inputs, ctx);
    if (other) done = await go(other);
  }
  if (done.thrown) throw done.thrown;
  return give(done.trees, done.failed);
}

/** The wires that jumps of one name stand for. */
function jumpWires(nodes: readonly GraphNode[], wires: readonly Wire[]): Wire[] {
  const jumps = nodes.filter((n) => n.data.type === 'p.jump');
  if (jumps.length < 2) return [];
  const fed = new Set(wires.filter((w) => w.to.port === 'D').map((w) => w.to.node));
  const made: Wire[] = [];
  for (const to of jumps) {
    if (fed.has(to.id)) continue;
    const name = (to.data.name ?? '').trim().toLowerCase();
    const from = jumps.find((j) => j.id !== to.id && fed.has(j.id) && (j.data.name ?? '').trim().toLowerCase() === name);
    if (from) made.push({ from: { node: from.id, port: 'D' }, to: { node: to.id, port: 'D' } });
  }
  return made;
}

/** Everything a tree holds that can be seen, flattened. */
export function geometryOf(trees: readonly Tree[] | undefined): Value[] {
  return (trees ?? []).flatMap((t) => t.flatMap((b) => b.items.filter((v) => typeof v === 'object')));
}

/* --------------------------------------------- nodes with ports of their own -- */

/** The order in which to work a graph out: every node after the ones wired into it. */
export function orderOf(nodes: readonly { readonly id: string }[], wires: readonly Wire[]): string[] {
  const waiting = new Map(nodes.map((n) => [n.id, 0]));
  for (const w of wires) if (waiting.has(w.to.node) && waiting.has(w.from.node)) waiting.set(w.to.node, (waiting.get(w.to.node) as number) + 1);
  const ready = nodes.filter((n) => waiting.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift() as string;
    order.push(id);
    for (const w of wires) {
      if (w.from.node !== id || !waiting.has(w.to.node)) continue;
      const left = (waiting.get(w.to.node) as number) - 1;
      waiting.set(w.to.node, left);
      if (left === 0) ready.push(w.to.node);
    }
  }
  // Nodes wired in a ring have no order; they come last and fail for want of inputs.
  for (const n of nodes) if (!order.includes(n.id)) order.push(n.id);
  return order;
}

const clusterDefs = new WeakMap<ClusterData, ComponentDef>();

function clusterDef(name: string, cluster: ClusterData): ComponentDef {
  const known = clusterDefs.get(cluster);
  if (known && known.name === name) return known;
  const inner: GraphNode[] = cluster.nodes.map((n) => ({ id: n.id, data: { ...n.data, type: n.type } }));
  const order = orderOf(inner, cluster.edges);
  const def: ComponentDef = {
    id: 'cluster',
    name,
    category: 'Script',
    help: `A cluster: ${cluster.nodes.length} component${cluster.nodes.length === 1 ? '' : 's'} gathered into one.`,
    inputs: cluster.ins.map((p) => ({ name: p.name, nick: p.nick, access: 'list', optional: true })),
    outputs: cluster.outs.map((p) => ({ name: p.name, nick: p.nick })),
    treesWith: async (inputs, _node, ctx) => {
      const feeds = new Map<string, Tree>();
      cluster.ins.forEach((p, i) => {
        const tree = inputs[i] ?? [];
        if (tree.length) for (const t of p.targets) feeds.set(feedKey(t.node, t.port), tree);
      });
      const solution = await solveGraph(inner, cluster.edges, ctx, order, feeds);
      // What went wrong inside is said outside, when it left an output empty.
      const failed = [...solution.errors.entries()][0];
      const trees = cluster.outs.map((p) => {
        const from = inner.find((n) => n.id === p.node);
        const index = (from ? defOf(from.data) : undefined)?.outputs.findIndex((o) => o.nick === p.port) ?? -1;
        return solution.outputs.get(p.node)?.[index] ?? [];
      });
      if (failed && trees.every((t) => t.every((b) => b.items.length === 0))) {
        const at = inner.find((n) => n.id === failed[0]);
        throw new Error(`Inside the cluster, ${(at ? defOf(at.data)?.name : undefined) ?? 'a component'}: ${failed[1]}`);
      }
      return trees;
    },
  };
  clusterDefs.set(cluster, def);
  return def;
}

const standIns = new Map<string, ComponentDef>();

/** A stand-in for a component this app does not have: it keeps its place and its wires, and says what it is. */
function standInDef(name: string, ports: NonNullable<NodeData['ports']>, plugin = ''): ComponentDef {
  const key = JSON.stringify([name, ports.ins, ports.outs, plugin]);
  let def = standIns.get(key);
  if (!def) {
    def = {
      id: 'standin',
      name,
      category: 'Script',
      help: plugin
        ? `${name}, a component of the plugin ${plugin}. It keeps its place and its wires; load the plugin (Plugins) and open the definition again.`
        : `Grasshopper's ${name}, which NURBS Studio has no match for. It keeps its place and its wires; put components of this app in its place.`,
      inputs: ports.ins.map((nick) => ({ name: nick, nick, access: 'list', optional: true })),
      outputs: ports.outs.map((nick) => ({ name: nick, nick })),
      treesWith: async () => {
        throw new Error(plugin ? `${name} belongs to the plugin ${plugin}, which is not loaded, or does not have it here.` : `NURBS Studio has no match for Grasshopper's ${name}.`);
      },
    };
    if (standIns.size < 2000) standIns.set(key, def);
  }
  return def;
}

/** A surface with rows of points for its control points. */
function controlSurface(rows: readonly (readonly Vec3[])[]): NurbsSurface {
  const [nu, nv] = [(rows[0] as readonly Vec3[]).length, rows.length];
  const [degreeU, degreeV] = [Math.min(3, nu - 1), Math.min(3, nv - 1)];
  const points = Array.from({ length: nu }, (_, i) => rows.map((r) => r[i] as Vec3));
  return { degreeU, degreeV, knotsU: uniformKnots(nu, degreeU), knotsV: uniformKnots(nv, degreeV), points, weights: points.map((r) => r.map(() => 1)) };
}
/** A vector, one long if asked, and how long it was. */
const vectorAnd = (v: Vec3, unitize: Value): Result[] => {
  const l = length(v);
  return [vec(asBool(unitize) && l > 0 ? scale(v, 1 / l) : v), l];
};

/** Components whose inputs and outputs are what the node says (scripts), by id. */
export const OWN_PORTS = new Map<string, (data: NodeData) => ComponentDef>();

/** What a node is: one of the listed components, or a cluster or stand-in that carries its own ports. */
export function defOf(data: NodeData): ComponentDef | undefined {
  if (data.type === 'cluster' && data.cluster) return clusterDef(data.name?.trim() || 'Cluster', data.cluster);
  if (data.type === 'standin') return standInDef(data.name?.trim() || 'Unknown', data.ports ?? { ins: [], outs: [] }, String(data.settings?.plugin ?? ''));
  const own = OWN_PORTS.get(data.type);
  if (own) return own(data);
  const def = COMPONENT_BY_ID.get(data.type);
  if (def?.shape) return def.shape(data);
  return def?.grows ? grownDef(def, data) : def;
}
/** A component with as many of its growing ports as the node has. */
function grownDef(def: ComponentDef, data: NodeData): ComponentDef {
  const { side, port, first, least } = def.grows as NonNullable<ComponentDef['grows']>;
  const n = Math.max(least, Math.min(64, Math.round(data.grown ?? first)));
  const more = Array.from({ length: n }, (_, k) => port(k, data));
  const fixed = (all: readonly Port[]) => all.slice(0, all.length - first);
  return {
    ...def,
    inputs: side === 'outputs' ? def.inputs : [...fixed(def.inputs), ...more],
    outputs: side === 'inputs' ? def.outputs : [...fixed(def.outputs), ...more.map((p) => ({ name: p.name, nick: p.nick, ...(p.kind ? { kind: p.kind } : {}) }))],
  };
}
/** The names a formula's inputs go by. */
export const variableNames = (data: NodeData): string[] =>
  String(data.settings?.names ?? 'x, y, z, w, u, v, a, b, c, d')
    .split(/[\s,]+/)
    .filter((n) => /^[A-Za-z_]\w*$/.test(n));
/** The letters ports are called by, A to Z and on. */
export const letter = (k: number): string => (k < 26 ? String.fromCharCode(65 + k) : `${letter(Math.floor(k / 26) - 1)}${letter(k % 26)}`);

/** A graph as the canvas keeps it. */
/** A box drawn round components, to say that they belong together. */
export interface NodeGroup {
  readonly id: string;
  readonly name: string;
  readonly colour: string;
  readonly nodes: readonly string[];
}
export interface PlacedGraph {
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly Wire[];
  readonly groups?: readonly NodeGroup[];
}

const unusedNick = (wanted: string, taken: Set<string>): string => {
  const base = wanted.trim() || 'P';
  let nick = base;
  for (let n = 2; taken.has(nick); n++) nick = `${base}${n}`;
  taken.add(nick);
  return nick;
};

/**
 * Gathers some of a graph's nodes into one cluster.  Every wire that came into them from
 * outside becomes an input of the cluster (one for each place it came from), and every output
 * of theirs that was wired to the outside becomes an output.
 */
export function makeCluster(graph: PlacedGraph, ids: ReadonlySet<string>, name: string, clusterId: string): PlacedGraph {
  const inside = graph.nodes.filter((n) => ids.has(n.id));
  if (inside.length < 1) throw new Error('Mark the components to gather first (Shift and click each one).');
  // Cluster Input and Cluster Output say themselves what the ports are to be called.
  const hookName = (node: string, type: 'p.clusterin' | 'p.clusterout'): string | null => {
    const n = graph.nodes.find((x) => x.id === node);
    return n?.type === type ? (n.data.name ?? '').trim() || (type === 'p.clusterin' ? 'Input' : 'Output') : null;
  };
  const portName = (node: string, port: string, side: 'inputs' | 'outputs'): string => {
    const hook = hookName(node, side === 'inputs' ? 'p.clusterin' : 'p.clusterout');
    if (hook) return hook;
    const n = graph.nodes.find((x) => x.id === node);
    const def = n ? defOf({ ...n.data, type: n.type }) : undefined;
    return def?.[side].find((p) => p.nick === port)?.name ?? port;
  };
  const inNicks = new Set<string>();
  const outNicks = new Set<string>();
  const ins: { nick: string; name: string; from: string; targets: { node: string; port: string }[] }[] = [];
  const outs: { nick: string; name: string; node: string; port: string }[] = [];
  const edges: Wire[] = [];
  const kept: Wire[] = [];
  for (const e of graph.edges) {
    const fromIn = ids.has(e.from.node);
    const toIn = ids.has(e.to.node);
    if (fromIn && toIn) edges.push(e);
    else if (!fromIn && !toIn) kept.push(e);
    else if (toIn) {
      const from = feedKey(e.from.node, e.from.port);
      let port = ins.find((p) => p.from === from);
      if (!port) {
        port = { nick: unusedNick(hookName(e.to.node, 'p.clusterin') ?? e.to.port, inNicks), name: portName(e.to.node, e.to.port, 'inputs'), from, targets: [] };
        ins.push(port);
        kept.push({ from: e.from, to: { node: clusterId, port: port.nick } });
      }
      if (!port.targets.some((t) => t.node === e.to.node && t.port === e.to.port)) port.targets.push(e.to);
    } else {
      let port = outs.find((p) => p.node === e.from.node && p.port === e.from.port);
      if (!port) {
        port = { nick: unusedNick(hookName(e.from.node, 'p.clusterout') ?? e.from.port, outNicks), name: portName(e.from.node, e.from.port, 'outputs'), node: e.from.node, port: e.from.port };
        outs.push(port);
      }
      kept.push({ from: { node: clusterId, port: port.nick }, to: e.to });
    }
  }
  for (const n of inside) {
    const name = hookName(n.id, 'p.clusterin');
    if (name && !ins.some((p) => p.targets.some((t) => t.node === n.id)) && !edges.some((e) => e.to.node === n.id))
      ins.push({ nick: unusedNick(name, inNicks), name, from: '', targets: [{ node: n.id, port: 'D' }] });
    const given = hookName(n.id, 'p.clusterout');
    if (given && !outs.some((p) => p.node === n.id)) outs.push({ nick: unusedNick(given, outNicks), name: given, node: n.id, port: 'D' });
  }
  // An output nothing outside is wired to yet would be lost: the last components inside keep theirs, unless Cluster Outputs say which there are.
  for (const n of inside.some((x) => x.type === 'p.clusterout') ? [] : inside) {
    const def = defOf({ ...n.data, type: n.type });
    for (const p of def?.outputs ?? []) {
      const used = graph.edges.some((e) => e.from.node === n.id && e.from.port === p.nick);
      if (!used) outs.push({ nick: unusedNick(p.nick, outNicks), name: p.name, node: n.id, port: p.nick });
    }
  }
  const x = inside.reduce((sum, n) => sum + n.x, 0) / inside.length;
  const y = inside.reduce((sum, n) => sum + n.y, 0) / inside.length;
  // A box round what is gathered goes round the cluster now; one with nothing else in it goes inside.
  const whole = (graph.groups ?? []).filter((g) => g.nodes.length && g.nodes.every((n) => ids.has(n)));
  const cluster: ClusterData = { nodes: inside, edges, ins: ins.map(({ nick, name: label, targets }) => ({ nick, name: label, targets })), outs, ...(whole.length ? { groups: whole } : {}) };
  const node: PlacedNode = { id: clusterId, type: 'cluster', x: Math.round(x), y: Math.round(y), data: { type: 'cluster', name: name.trim() || 'Cluster', cluster } };
  const groups = graph.groups?.filter((g) => !whole.includes(g)).map((g) => (g.nodes.some((n) => ids.has(n)) ? { ...g, nodes: [...g.nodes.filter((n) => !ids.has(n)), clusterId] } : g));
  return { nodes: [...graph.nodes.filter((n) => !ids.has(n.id)), node], edges: kept, ...(groups ? { groups } : {}) };
}

/** Puts a cluster's components back on the canvas in its place, wired as the cluster was. */
export function explodeCluster(graph: PlacedGraph, clusterId: string, newId: () => string): PlacedGraph {
  const node = graph.nodes.find((n) => n.id === clusterId);
  const cluster = node?.data.cluster;
  if (!node || !cluster) throw new Error('That is not a cluster.');
  // A cluster copied about may hold components whose ids are already on the canvas.
  const taken = new Set(graph.nodes.map((n) => n.id));
  const renamed = new Map(cluster.nodes.map((n) => [n.id, taken.has(n.id) ? newId() : n.id]));
  const id = (old: string) => renamed.get(old) ?? old;
  const cx = cluster.nodes.reduce((sum, n) => sum + n.x, 0) / Math.max(1, cluster.nodes.length);
  const cy = cluster.nodes.reduce((sum, n) => sum + n.y, 0) / Math.max(1, cluster.nodes.length);
  const nodes = cluster.nodes.map((n) => ({ ...n, id: id(n.id), x: Math.round(n.x - cx + node.x), y: Math.round(n.y - cy + node.y) }));
  const edges: Wire[] = cluster.edges.map((e) => ({ from: { node: id(e.from.node), port: e.from.port }, to: { node: id(e.to.node), port: e.to.port } }));
  for (const e of graph.edges) {
    if (e.to.node === clusterId) for (const t of cluster.ins.find((p) => p.nick === e.to.port)?.targets ?? []) edges.push({ from: e.from, to: { node: id(t.node), port: t.port } });
    else if (e.from.node === clusterId) {
      const out = cluster.outs.find((p) => p.nick === e.from.port);
      if (out) edges.push({ from: { node: id(out.node), port: out.port }, to: e.to });
    } else edges.push(e);
  }
  const groups = [
    ...(graph.groups ?? []).map((g) => (g.nodes.includes(clusterId) ? { ...g, nodes: [...g.nodes.filter((n) => n !== clusterId), ...nodes.map((n) => n.id)] } : g)),
    ...(cluster.groups ?? []).map((g) => ({ ...g, nodes: g.nodes.map(id) })),
  ];
  return { nodes: [...graph.nodes.filter((n) => n.id !== clusterId), ...nodes], edges, ...(groups.length ? { groups } : {}) };
}
