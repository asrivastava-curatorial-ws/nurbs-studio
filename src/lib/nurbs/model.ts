/**
 * NURBS Studio's model: objects (points, curves, surfaces, B-rep solids from OpenCascade,
 * meshes, SubD cages, drafting notes, block instances and clipping planes) on layers and in
 * groups, what each looks like on screen, where its snap points are, how it moves, and how it
 * goes to and from other files.
 */

import type { Units } from '../../studio/types';
import {
  add,
  applyMatrix,
  circleThrough,
  curveDomain,
  curvePoint,
  curvePolyline,
  isoCurveU,
  isoCurveV,
  type Matrix,
  type Mesh,
  multiply,
  type NurbsCurve,
  type NurbsSurface,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  tessellate,
  tessellationGrid,
  transformCurve,
  transformSurface,
  unit,
  type Vec3,
} from './core';
import { typedNumber, worked } from './measures';
import { pipeMesh } from './mesh-more';
import { fromPlane, type Plane, toPlane, transformPlane } from './more';
import { type Label, NOTE_NAMES, type Note, noteLook, notePoints, transformNote } from './notes';
import type { OcShape, ShapeRef } from './occt';
import { type Cage, cageMesh, smooth } from './subd';
import { mapMesh, mappingLines } from './uv';

export type ObjectKind = 'point' | 'curve' | 'surface' | 'brep' | 'mesh' | 'subd' | 'cloud' | 'note' | 'instance' | 'clip' | 'light' | 'cage' | 'picture';

/** How a curve's line is drawn. */
export type Linetype = 'Continuous' | 'Dashed' | 'Dotted' | 'DashDot' | 'Hidden' | 'Center' | 'Border';
export const LINETYPES: Readonly<Record<Linetype, readonly number[]>> = {
  Continuous: [],
  Dashed: [3, 1.5],
  Dotted: [0.2, 1],
  DashDot: [3, 1, 0.2, 1],
  Hidden: [1.5, 0.75],
  Center: [6, 1, 1, 1],
  Border: [4, 1, 4, 1, 0.2, 1],
};

/** Every kind that has a shape of its own to work on (not notes, instances or clipping planes). */
export const GEOMETRY_KINDS: readonly ObjectKind[] = ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud'];
export const ALL_KINDS: readonly ObjectKind[] = [...GEOMETRY_KINDS, 'note', 'instance', 'clip', 'light', 'cage', 'picture'];

export interface Material {
  readonly colour: string;
  /** 0 to 1. */
  readonly metal: number;
  readonly rough: number;
  /** A name of its own, when it is one of the model's named materials. */
  readonly name?: string;
  /** The picture laid over the colour: one of the model's images, by its id. */
  readonly texture?: string;
  /** 0 solid to 1 clear glass. */
  readonly clear?: number;
  /** Light of its own, 0 for none. */
  readonly glow?: number;
  /** Pictures of the model, by their ids: how high the surface stands (white high), how solid it is (white solid, black clear), and what it mirrors in place of the room. */
  readonly bump?: string;
  readonly clearMap?: string;
  readonly around?: string;
  /** The colour it mirrors in, when that is not its own (metal) or white. */
  readonly shine?: string;
}

/** The parts of a material that take a picture, and what each is for. */
export const MATERIAL_PICTURES = [
  ['texture', 'Colour'],
  ['bump', 'Bumps'],
  ['clearMap', 'Clearness'],
  ['around', 'Surroundings'],
] as const satisfies readonly (readonly [keyof Material, string])[];
/** Whether a material wears a picture anywhere. */
export const wearsPicture = (m: Material | undefined, picture: string): boolean => Boolean(m && MATERIAL_PICTURES.some(([k]) => m[k] === picture));
/** A material with a picture taken off it, wherever it was. */
export function withoutPicture(m: Material, picture: string): Material {
  const next = { ...m };
  for (const [k] of MATERIAL_PICTURES) if (next[k] === picture) delete (next as Record<string, unknown>)[k];
  return next;
}

export interface ModelObject {
  readonly id: string;
  readonly name: string;
  readonly layer: string;
  readonly kind: ObjectKind;
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly material?: Material;
  readonly point?: Vec3;
  readonly curve?: NurbsCurve;
  readonly surface?: NurbsSurface;
  readonly brep?: OcShape;
  readonly mesh?: {
    readonly positions: number[];
    readonly indices: number[];
    /** Faces of more than three corners (quads, n-gons), when the mesh has any: each a ring of vertex numbers.  The triangles in `indices` cover the same faces. */
    readonly faces?: readonly (readonly number[])[];
    /** Where each vertex sits on a texture: u, v after u, v (one pair for each vertex). */
    readonly uv?: readonly number[];
    /** A colour at each vertex: red, green, blue (0 to 1) after red, green, blue (ComputeVertexColors). */
    readonly colours?: readonly number[];
  };
  readonly subd?: {
    readonly cage: Cage;
    readonly level: number;
    /** A symmetry the cage is kept to when its points are moved (Reflect, Radiate; RemoveSymmetry takes it off). */
    readonly symmetry?: { readonly kind: 'mirror'; readonly origin: Vec3; readonly normal: Vec3 } | { readonly kind: 'radial'; readonly origin: Vec3; readonly axis: Vec3; readonly count: number };
    /** The pack each face is in, when the faces have been packed into grids (PackSubDFaces). */
    readonly packs?: readonly number[];
  };
  /** A dimension, leader, text, dot or hatch. */
  readonly note?: Note;
  /** A block placed in the model: which block, and where (definition coordinates to the world). */
  readonly instance?: { readonly block: string; readonly matrix: Matrix };
  /** A clipping plane: what lies on the side its z points to is hidden. */
  readonly clip?: {
    readonly plane: Plane;
    readonly size: number;
    /** A section has a letter to its name (A, B, C…). */
    readonly label?: string;
    /** A section's drawing: where on the world's XY plane it is laid, and what it shows. */
    readonly drawing?: { readonly at: Vec3; readonly background: boolean; readonly hatch: boolean; readonly title: boolean };
  };
  /** A part of the drawing of a section: the clipping plane it is drawn from, by its id. */
  readonly drawingOf?: string;
  /** Many points kept as one object: x, y, z after x, y, z. */
  readonly cloud?: {
    readonly points: number[];
    /** A colour at each point: red, green, blue (0 to 1) after red, green, blue. */
    readonly colours?: readonly number[];
    /** The numbers of points that are not shown. */
    readonly hidden?: readonly number[];
  };
  /** A surface drawn by the model's mesh settings: which, and in how many steps each way. */
  readonly drawn?: { readonly by: string; readonly grid: readonly [number, number] };
  /** How many isocurves a surface is drawn with between its edges, each way; 3 unless told, −1 for none. */
  readonly isocurves?: number;
  /** Objects in one group are picked together. */
  readonly group?: string;
  /** Text kept with the object under keys of one's own choosing (SetUserText). */
  readonly user?: Readonly<Record<string, string>>;
  /** How its lines are drawn; without one it takes its layer's. */
  readonly linetype?: Linetype;
  /** A widget: it stands for the mapping of an object (by its id) or for a named view, which changes when it is moved (MappingWidget, NamedViewWidget). */
  readonly widget?: { readonly what: 'mapping' | 'view'; readonly of: string };
  /** For a solid or surface that is an outline pushed straight: it is to count as a plain one (ConvertExtrusion). */
  readonly plain?: boolean;
  /** The object's own display colour; without one it takes its layer's. */
  readonly colour?: string;
  /** For a curve: the points shown and moved are points on it (edit points), not its control points. */
  readonly editPts?: boolean;
  /** For a curve: its second and last-but-one control points are held where its ends stay free of curvature, as the edges of a SubD are (MakeSubDFriendly; SubDUnfriend frees them). */
  readonly friendly?: boolean;
  /** On paper: a colour and a thickness of its own (see Layer). */
  readonly printColour?: string;
  readonly printWidth?: number;
  /** The display mode this object is drawn in, whatever the view's is (SetObjectDisplayMode). */
  readonly display?: 'wireframe' | 'shaded' | 'rendered' | 'ghosted' | 'xray' | 'technical' | 'pen' | 'arctic';
  /** A dash pattern of its own for its lines: dash, gap, dash, gap… in model units (SetCustomLinetype). */
  readonly dashes?: readonly number[];
  /** Colours of single faces of a polysurface or of a SubD's cage, by the face's number; null leaves a face its usual colour. */
  readonly faceColours?: readonly (string | null)[];
  /** A construction plane tied to the object: it moves and turns with it, and the views follow (MPlane). */
  readonly mplane?: Plane;
  /** For a curve: arrowheads drawn at its ends (Arrowhead), so long in model units. */
  readonly arrows?: { readonly start?: boolean; readonly end?: boolean; readonly size: number };
  /** For a curve: a round pipe drawn and rendered about it (ApplyCurvePiping); the object stays a curve. */
  readonly piping?: { readonly radius: number; readonly segments: number; readonly capped: boolean };
  /** A light for renders. */
  readonly light?: Light;
  /** A cage of control points that bends the objects held in it (CageEdit). */
  readonly ffd?: Ffd;
  /** Held in a cage: which cage, and the shape as it was before the cage bent it. */
  readonly captive?: { readonly cage: string; readonly original: Pick<ModelObject, 'curve' | 'surface' | 'mesh' | 'subd' | 'point' | 'cloud'> };
  /** How a texture is laid on the object. */
  readonly mapping?: Mapping;
  /** Lent from another model (Worksession): shown and snapped to, never changed. */
  readonly ref?: string;
  /** Where it stands among flat things drawn over one another: higher is nearer the eye. */
  readonly order?: number;
  /** A web address or file the object points to (Hyperlink). */
  readonly link?: string;
  /** A picture standing in the model: the image it shows (Picture). */
  /** A picture standing in the model; a backdrop is one to draw over, which renders and exports leave out. */
  readonly picture?: { readonly image: string; readonly backdrop?: boolean };
  /** The shape this flat pattern was made from, so that marks drawn on it can be put back (Squish). */
  readonly squish?: { readonly positions: readonly number[]; readonly flat: readonly number[]; readonly indices: readonly number[] };
}

/** A light: where it is, what kind, how strong, and for some kinds where it points and how large it is. */
export interface Light {
  readonly type: 'point' | 'spot' | 'sun' | 'area' | 'tube';
  readonly position: Vec3;
  /** Where a spotlight, sun, area or tube light points; a tube's far end. */
  readonly target?: Vec3;
  readonly colour: string;
  /**
   * How strongly it lights, as the Sun command counts strength (2 is a clear day). A sun lights everything so;
   * a lamp lights so what stands "far" away from it, more what is nearer and less what is farther, as lamps do.
   */
  readonly power: number;
  /** The distance at which a lamp lights with its strength. */
  readonly far?: number;
  /** A spotlight's cone, in degrees across. */
  readonly angle?: number;
  /** A spotlight: how much of its cone is taken up by the fading rim (0 sharp to 1); and how dark its shadows are (1 dark, 0 none). */
  readonly soft?: number;
  readonly shadow?: number;
  /** An area light's width and height; a point or tube light's radius. */
  readonly size?: readonly [number, number];
  /** The way an area light's width runs (square to where it points). */
  readonly across?: Vec3;
  readonly on?: boolean;
}

/** A cage: a box of control points, so many each way, in the order x fastest, then y, then z. */
export interface Ffd {
  readonly counts: readonly [number, number, number];
  /** The box the cage was made as (its corner, and its three edges): where the control points started. */
  readonly origin: Vec3;
  readonly axes: readonly [Vec3, Vec3, Vec3];
  readonly points: readonly Vec3[];
}

/** How a texture is laid on an object. */
export interface Mapping {
  readonly kind: 'planar' | 'box' | 'cylindrical' | 'spherical' | 'surface' | 'custom' | 'uv';
  /** The frame the mapping is set in: its origin and axes, with lengths that are one tile. */
  readonly plane?: Plane;
  readonly size?: Vec3;
  /** Tiles across and up, an offset in tiles, and a turn in degrees, applied after the mapping. */
  readonly repeat?: readonly [number, number];
  readonly offset?: readonly [number, number];
  readonly turn?: number;
  /**
   * For a custom mapping: the shape the texture is thrown from, kept as it was when the mapping was made
   * (its triangles, and a place on the picture at each of its vertices). Every point of the object takes the
   * place of the nearest point of this shape.
   */
  readonly source?: { readonly positions: readonly number[]; readonly indices: readonly number[]; readonly uv: readonly number[] };
}

/** A block: objects kept once and shown wherever an instance of it is placed. */
export interface Block {
  readonly name: string;
  readonly base: Vec3;
  readonly objects: readonly ModelObject[];
  /** A linked block: the file its objects were read from, and when.  It can be read again from that file (BlockManager Update). */
  readonly link?: { readonly file: string; readonly read: string };
  /** What is written about it. */
  readonly about?: string;
}

/** A block's object as one instance shows it: attribute text reads what the instance holds under its key. */
function forInstance(o: ModelObject, user: Readonly<Record<string, string>> | undefined): ModelObject {
  if (o.note?.type !== 'text' || !o.note.attr) return o;
  const said = user?.[o.note.attr.key];
  return said === undefined || said === o.note.text ? o : { ...o, note: { ...o.note, text: said } };
}

let blocks: ReadonlyMap<string, Block> = new Map();

/** Tells the model which blocks exist, so instances can be drawn, snapped to and measured. */
export function setBlocks(list: readonly Block[]): void {
  blocks = new Map(list.map((b) => [b.name, b]));
}
export const blockNamed = (name: string): Block | undefined => blocks.get(name);

export interface Layer {
  readonly name: string;
  readonly colour: string;
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly linetype?: Linetype;
  /** The render material of objects on the layer that have none of their own. */
  readonly material?: Material;
  /** On paper: the colour of its lines (black unless told) and how thick they are, in millimetres (0 as usual, less than 0 not printed at all). */
  readonly printColour?: string;
  readonly printWidth?: number;
  /** In the layers panel, the layers in it are folded away. */
  readonly folded?: boolean;
}

export const LAYER_COLOURS = ['#000000', '#c92a2a', '#1971c2', '#2f9e44', '#e67700', '#7048e8', '#0c8599', '#868e96'];

export const DEFAULT_LAYERS: readonly Layer[] = [
  { name: 'Default', colour: '#000000' },
  { name: 'Curves', colour: '#1971c2' },
  { name: 'Surfaces', colour: '#2f9e44' },
  { name: 'Solids', colour: '#7048e8' },
];

export const DEFAULT_MATERIAL: Material = { colour: '#c9cfd6', metal: 0, rough: 0.55 };
/**
 * The material an object has by its own choice. New solids, meshes and SubDs are born with the
 * plain one; that is no choice, so such an object still wears its layer's material when the layer has one.
 */
export function ownMaterial(o: { readonly material?: Material }): Material | undefined {
  const m = o.material;
  if (!m) return undefined;
  const plain =
    !m.name &&
    !m.texture &&
    !m.bump &&
    !m.clearMap &&
    !m.around &&
    !m.clear &&
    !m.glow &&
    m.colour === DEFAULT_MATERIAL.colour &&
    m.metal === DEFAULT_MATERIAL.metal &&
    m.rough === DEFAULT_MATERIAL.rough;
  return plain ? undefined : m;
}

let counter = 0;
export const newId = (): string => `o${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const KIND_NAMES: Readonly<Record<ObjectKind, string>> = {
  point: 'Point',
  curve: 'Curve',
  surface: 'Surface',
  brep: 'Polysurface',
  mesh: 'Mesh',
  subd: 'SubD',
  cloud: 'Point cloud',
  note: 'Annotation',
  instance: 'Block instance',
  clip: 'Clipping plane',
  light: 'Light',
  cage: 'Cage',
  picture: 'Picture',
};

export function make(kind: ObjectKind, layer: string, data: Partial<ModelObject>, name = ''): ModelObject {
  return { id: newId(), name, layer, kind, ...data };
}

/* ------------------------------------------------------------- drawing -- */

/** What an object looks like: lines (polylines), triangles and points, in world coordinates. */
export interface Look {
  readonly lines: Vec3[][];
  readonly mesh: Mesh | null;
  readonly points: Vec3[];
  /** A colour for each of the points: red, green, blue (0 to 1). */
  readonly pointColours?: Float32Array;
  /** Control points and their net, shown when points are on. */
  readonly control?: { readonly points: Vec3[]; readonly net: Vec3[][] };
  /** Text drawn facing the viewer: dimension text, notes and dots. */
  readonly labels?: readonly Label[];
  /** For things drawn over the model: the colour to draw this one in. */
  readonly colour?: string;
  /** The mesh's own edges, as pairs of vertex numbers, when they are not simply every triangle's (a mesh of quads or n-gons). */
  readonly wire?: readonly number[];
  /** A picture laid over the mesh: which of the model's images, and where each vertex sits on it (u, v after u, v). */
  readonly texture?: { readonly image: string; readonly uv: readonly number[] };
  /** A colour of its own at each vertex of the mesh: red, green, blue (0 to 1); a negative red means the vertex has none and takes the object's. */
  readonly colours?: Float32Array;
}

/** Looks of block instances, kept with the definition they were made from. */
const instanceLooks = new WeakMap<ModelObject, { def: Block; look: Look }>();
let nesting = 0;

/** A look moved by a matrix (for block instances). */
export function transformLook(look: Look, m: Matrix): Look {
  const t = (p: Vec3) => applyMatrix(m, p);
  const det =
    (m[0] as number) * ((m[5] as number) * (m[10] as number) - (m[6] as number) * (m[9] as number)) -
    (m[1] as number) * ((m[4] as number) * (m[10] as number) - (m[6] as number) * (m[8] as number)) +
    (m[2] as number) * ((m[4] as number) * (m[9] as number) - (m[5] as number) * (m[8] as number));
  const k = Math.cbrt(Math.abs(det)) || 1;
  let mesh: Mesh | null = null;
  if (look.mesh) {
    const positions = new Float32Array(look.mesh.positions.length);
    for (let i = 0; i < positions.length; i += 3) positions.set(t([look.mesh.positions[i] as number, look.mesh.positions[i + 1] as number, look.mesh.positions[i + 2] as number]), i);
    // A mirrored copy turns its triangles round so they still face out.
    const indices = det < 0 ? Uint32Array.from(look.mesh.indices, (_, i) => look.mesh?.indices[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i] as number) : look.mesh.indices;
    mesh = { positions, normals: new Float32Array(positions.length), indices };
  }
  return {
    lines: look.lines.map((l) => l.map(t)),
    points: look.points.map(t),
    mesh,
    ...(look.labels
      ? {
          labels: look.labels.map((l) => ({
            ...l,
            at: t(l.at),
            size: l.screen ? l.size : l.size * k,
            ...(l.x && l.y ? { x: unit(sub(t(add(l.at, l.x)), t(l.at))), y: unit(sub(t(add(l.at, l.y)), t(l.at))) } : {}),
          })),
        }
      : {}),
    ...(look.colours ? { colours: look.colours } : {}),
    ...(look.pointColours ? { pointColours: look.pointColours } : {}),
  };
}

/** Several looks as one. */
export function mergeLooks(list: readonly Look[]): Look {
  const meshes = list.map((l) => l.mesh).filter((m): m is Mesh => Boolean(m));
  let mesh: Mesh | null = null;
  if (meshes.length === 1) mesh = meshes[0] as Mesh;
  else if (meshes.length > 1) {
    const total = meshes.reduce((n, m) => n + m.positions.length, 0);
    const positions = new Float32Array(total);
    const normals = new Float32Array(total);
    const indices = new Uint32Array(meshes.reduce((n, m) => n + m.indices.length, 0));
    let at = 0;
    let ai = 0;
    for (const m of meshes) {
      positions.set(m.positions, at);
      normals.set(m.normals, at);
      for (let i = 0; i < m.indices.length; i++) indices[ai + i] = (m.indices[i] as number) + at / 3;
      at += m.positions.length;
      ai += m.indices.length;
    }
    mesh = { positions, normals, indices };
  }
  const labels = list.flatMap((l) => l.labels ?? []);
  // Colours of their own are kept when any part has them; the parts without take the object's.
  let colours: Float32Array | undefined;
  if (mesh && list.some((l) => l.colours)) {
    colours = new Float32Array(mesh.positions.length).fill(-1);
    let at = 0;
    for (const l of list) {
      if (!l.mesh) continue;
      if (l.colours) colours.set(l.colours, at);
      at += l.mesh.positions.length;
    }
  }
  return { lines: list.flatMap((l) => l.lines), points: list.flatMap((l) => l.points), mesh, ...(labels.length ? { labels } : {}), ...(colours ? { colours } : {}) };
}

const looks = new WeakMap<ModelObject, Look>();

function meshOf(positions: ArrayLike<number>, indices: ArrayLike<number>, normals?: ArrayLike<number>): Mesh {
  return { positions: Float32Array.from(positions), normals: normals ? Float32Array.from(normals) : new Float32Array(positions.length), indices: Uint32Array.from(indices) };
}

/** What an object is called, in Rhino's words: a polysurface of one face is a trimmed surface. */
export function kindName(o: ModelObject): string {
  if (o.kind === 'note' && o.note) return NOTE_NAMES[o.note.type];
  if (o.kind === 'instance' && o.instance) return `Block instance of ${o.instance.block}`;
  if (o.kind === 'brep' && o.brep) return o.brep.solid ? 'Closed polysurface' : o.brep.faces === 1 ? 'Trimmed surface' : 'Open polysurface';
  return KIND_NAMES[o.kind];
}

/** An object as the OpenCascade operations take it, or null for meshes, SubD and points. */
export function refOf(o: ModelObject): ShapeRef | null {
  if (o.brep) return { brep: o.brep.brep };
  if (o.surface) return { surface: o.surface };
  if (o.curve) return { curve: o.curve };
  return null;
}

/** A polysurface edge (by its number in the shape), drawn to show it is picked. */
export function edgeLook(o: ModelObject, edge: number): Look {
  const ids = o.brep?.mesh.edgeIds;
  const lines = lookOf(o).lines.filter((_, k) => (ids?.[k] ?? k) === edge);
  return { lines, mesh: null, points: [] };
}

const cornersKnown = new WeakMap<OcShape, Vec3[]>();
/** The corners of a solid or polysurface: where its edges begin and end, each once. */
export function solidCorners(b: OcShape): Vec3[] {
  const known = cornersKnown.get(b);
  if (known) return known;
  let far = 0;
  for (const v of b.mesh.vertices) far = Math.max(far, Math.abs(v));
  const eps = Math.max(1e-7, far * 1e-7);
  const out: Vec3[] = [];
  for (const line of b.mesh.edges)
    for (const i of line.length >= 3 ? [0, line.length - 3] : []) {
      const p: Vec3 = [line[i] as number, line[i + 1] as number, line[i + 2] as number];
      if (!out.some((q) => Math.abs(q[0] - p[0]) <= eps && Math.abs(q[1] - p[1]) <= eps && Math.abs(q[2] - p[2]) <= eps)) out.push(p);
    }
  cornersKnown.set(b, out);
  return out;
}

/** A polysurface face (by its number in the shape), drawn to show it is picked. */
export function faceLook(o: ModelObject, face: number): Look {
  const m = o.brep?.mesh;
  const groups = m?.faceGroups ?? [];
  const indices: number[] = [];
  for (let k = 0; k + 2 < groups.length; k += 3) if (groups[k + 2] === face) indices.push(...(m?.triangles.slice(groups[k] as number, (groups[k] as number) + (groups[k + 1] as number)) ?? []));
  return { lines: [], mesh: m && indices.length ? meshOf(m.vertices, indices) : null, points: [] };
}

/** Where on a curve each control point pulls hardest: the parameters of its edit points. */
export function editParameters(c: NurbsCurve): number[] {
  const p = c.degree;
  const [lo, hi] = [c.knots[p] as number, c.knots[c.knots.length - p - 1] as number];
  return c.points.map((_, i) => {
    let sum = 0;
    for (let k = 1; k <= p; k++) sum += c.knots[i + k] as number;
    return Math.min(hi, Math.max(lo, sum / p));
  });
}

/** A curve's edit points: one for each control point, lying on the curve. */
export const editPoints = (c: NurbsCurve): Vec3[] => editParameters(c).map((t) => curvePoint(c, t));

/** The curve moved so that it passes through new edit points, at the parameters the old ones were at. */
export function throughEditPoints(c: NurbsCurve, through: readonly Vec3[]): NurbsCurve {
  const n = c.points.length;
  const at = editParameters(c);
  // How much each control point counts at each edit point: found by letting one control point at a time be 1.
  const rows: number[][] = at.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    const one: NurbsCurve = { ...c, points: c.points.map((_, k) => (k === i ? [1, 0, 0] : [0, 0, 0]) as Vec3) };
    at.forEach((t, r) => {
      (rows[r] as number[])[i] = curvePoint(one, t)[0];
    });
  }
  // Solve rows · control = through, by elimination with the largest pivot first.
  const m = rows.map((row, r) => [...row, ...(through[r] as Vec3)]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs((m[r] as number[])[col] as number) > Math.abs((m[pivot] as number[])[col] as number)) pivot = r;
    if (Math.abs((m[pivot] as number[])[col] as number) < 1e-14) return c;
    [m[col], m[pivot]] = [m[pivot] as number[], m[col] as number[]];
    const lead = m[col] as number[];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const row = m[r] as number[];
      const k = (row[col] as number) / (lead[col] as number);
      if (k !== 0) for (let j = col; j < n + 3; j++) row[j] = (row[j] as number) - k * (lead[j] as number);
    }
  }
  return { ...c, points: m.map((row, r) => [0, 1, 2].map((k) => (row[n + k] as number) / (row[r] as number)) as Vec3) };
}

/** A light as it is drawn: a small star where it is, and lines towards what it lights. */
function lightLines(light: Light): Vec3[][] {
  const p = light.position;
  const t = light.target ?? ([p[0], p[1], p[2] - 1] as Vec3);
  const d: Vec3 = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
  const reach = Math.hypot(d[0], d[1], d[2]) || 1;
  const z: Vec3 = [d[0] / reach, d[1] / reach, d[2] / reach];
  const helper: Vec3 = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  // An area light keeps the way its width runs; the others are the same all round.
  const along = light.across ? light.across[0] * z[0] + light.across[1] * z[1] + light.across[2] * z[2] : 0;
  const kept: Vec3 | null = light.across ? [light.across[0] - z[0] * along, light.across[1] - z[1] * along, light.across[2] - z[2] * along] : null;
  const xr: Vec3 = kept && Math.hypot(kept[0], kept[1], kept[2]) > 1e-9 ? kept : [z[1] * helper[2] - z[2] * helper[1], z[2] * helper[0] - z[0] * helper[2], z[0] * helper[1] - z[1] * helper[0]];
  const xl = Math.hypot(xr[0], xr[1], xr[2]) || 1;
  const x: Vec3 = [xr[0] / xl, xr[1] / xl, xr[2] / xl];
  const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const at = (a: number, b: number, c: number): Vec3 => [p[0] + x[0] * a + y[0] * b + z[0] * c, p[1] + x[1] * a + y[1] * b + z[1] * c, p[2] + x[2] * a + y[2] * b + z[2] * c];
  const s = reach * 0.08;
  const star: Vec3[][] = [
    [at(-s, 0, 0), at(s, 0, 0)],
    [at(0, -s, 0), at(0, s, 0)],
    [at(0, 0, -s), at(0, 0, s)],
  ];
  if (light.type === 'point') return star;
  if (light.type === 'tube') return [[p, t], ...star];
  if (light.type === 'spot') {
    const r = reach * Math.tan((((light.angle ?? 45) / 2) * Math.PI) / 180);
    const ring = Array.from({ length: 25 }, (_, i) => at(r * Math.cos((i * Math.PI) / 12), r * Math.sin((i * Math.PI) / 12), reach));
    return [ring, [p, ring[0] as Vec3], [p, ring[6] as Vec3], [p, ring[12] as Vec3], [p, ring[18] as Vec3], [p, t]];
  }
  if (light.type === 'area') {
    const [w, h] = light.size ?? [reach * 0.5, reach * 0.5];
    return [
      [at(-w / 2, -h / 2, 0), at(w / 2, -h / 2, 0), at(w / 2, h / 2, 0), at(-w / 2, h / 2, 0), at(-w / 2, -h / 2, 0)],
      [p, at(0, 0, reach * 0.35)],
    ];
  }
  // A sun: three rays side by side.
  return [[p, t], [at(s * 2, 0, 0), at(s * 2, 0, reach)], [at(-s * 2, 0, 0), at(-s * 2, 0, reach)], ...star];
}

/** A colour written #rrggbb as red, green and blue from 0 to 1; null for none (or one that cannot be read). */
export function rgbOf(colour: string | null | undefined): [number, number, number] | null {
  const m = colour ? /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour.trim()) : null;
  return m ? [Number.parseInt(m[1] as string, 16) / 255, Number.parseInt(m[2] as string, 16) / 255, Number.parseInt(m[3] as string, 16) / 255] : null;
}

/** Arrowheads at the ends of a curve: two strokes back from each end, in the plane the curve leaves it in. */
function arrowLines(c: NurbsCurve, arrows: NonNullable<ModelObject['arrows']>): Vec3[][] {
  const pts = curvePolyline(c);
  const out: Vec3[][] = [];
  const at = (tip: Vec3, from: Vec3) => {
    const d = [from[0] - tip[0], from[1] - tip[1], from[2] - tip[2]] as Vec3;
    const l = Math.hypot(d[0], d[1], d[2]);
    if (l < 1e-12) return;
    const along: Vec3 = [d[0] / l, d[1] / l, d[2] / l];
    // Sideways: across the curve, lying in the world's XY plane when the curve does.
    let side: Vec3 = [along[1], -along[0], 0];
    const sl = Math.hypot(side[0], side[1]);
    side = sl < 1e-9 ? [1, 0, 0] : [side[0] / sl, side[1] / sl, 0];
    const back: Vec3 = [tip[0] + along[0] * arrows.size, tip[1] + along[1] * arrows.size, tip[2] + along[2] * arrows.size];
    const w = arrows.size / 4;
    out.push([[back[0] + side[0] * w, back[1] + side[1] * w, back[2] + side[2] * w], tip, [back[0] - side[0] * w, back[1] - side[1] * w, back[2] - side[2] * w]]);
  };
  // The direction is read a little way back along the curve, so a short last piece does not turn the arrow.
  const far = (from: number, step: number): Vec3 => {
    const tip = pts[from] as Vec3;
    for (let i = from + step; i >= 0 && i < pts.length; i += step) {
      const p = pts[i] as Vec3;
      if (Math.hypot(p[0] - tip[0], p[1] - tip[1], p[2] - tip[2]) >= arrows.size * 0.5) return p;
    }
    return pts[step > 0 ? pts.length - 1 : 0] as Vec3;
  };
  if (pts.length < 2) return out;
  if (arrows.start) at(pts[0] as Vec3, far(0, 1));
  if (arrows.end) at(pts[pts.length - 1] as Vec3, far(pts.length - 1, -1));
  return out;
}

export function lookOf(o: ModelObject): Look {
  if (o.kind === 'instance' && o.instance) {
    const def = blocks.get(o.instance.block);
    if (!def || nesting > 8) return { lines: [], mesh: null, points: [] };
    const kept = instanceLooks.get(o);
    if (kept && kept.def === def) return kept.look;
    nesting++;
    try {
      const look = transformLook(mergeLooks(def.objects.map((part) => lookOf(forInstance(part, o.user)))), o.instance.matrix);
      instanceLooks.set(o, { def, look });
      return look;
    } finally {
      nesting--;
    }
  }
  const known = looks.get(o);
  if (known) return known;
  let look: Look = { lines: [], mesh: null, points: [] };
  if (o.kind === 'point' && o.point) look = { lines: [], mesh: null, points: [o.point] };
  else if (o.widget?.what === 'mapping' && o.mapping) look = { lines: mappingLines(o.mapping, { min: [0, 0, 0], max: [1, 1, 1] }), mesh: null, points: [] };
  else if (o.kind === 'curve' && o.curve) {
    const c = o.curve;
    // Edit points lie on the curve; control points have their net drawn between them.
    const pipe = o.piping ? pipeMesh(c, o.piping.radius, o.piping.segments, o.piping.capped) : null;
    look = {
      lines: [curvePolyline(c), ...(o.arrows ? arrowLines(c, o.arrows) : [])],
      mesh: pipe ? meshOf(pipe.positions, pipe.indices) : null,
      points: [],
      control: o.editPts ? { points: editPoints(c), net: [] } : { points: c.points.map((p) => [...p] as Vec3), net: [c.points.map((p) => [...p] as Vec3)] },
    };
  } else if (o.kind === 'surface' && o.surface) {
    const s = o.surface;
    const [u0, u1] = surfaceDomainU(s);
    const [v0, v1] = surfaceDomainV(s);
    const lines: Vec3[][] = [];
    const iso = Math.max(0, Math.min(200, o.isocurves ?? 3)) + 1;
    for (let k = 0; k <= iso; k++) {
      lines.push(curvePolyline(isoCurveU(s, v0 + ((v1 - v0) * k) / iso)));
      lines.push(curvePolyline(isoCurveV(s, u0 + ((u1 - u0) * k) / iso)));
    }
    const net: Vec3[][] = [...s.points.map((row) => row.map((p) => [...p] as Vec3)), ...((s.points[0] as Vec3[]) ?? []).map((_, j) => s.points.map((row) => [...(row[j] as Vec3)] as Vec3))];
    look = { lines, mesh: tessellate(s, 1, o.drawn?.grid), points: [], control: { points: s.points.flat().map((p) => [...p] as Vec3), net } };
  } else if (o.kind === 'brep' && o.brep) {
    const m = o.brep.mesh;
    const lines = m.edges.map((e) => {
      const pts: Vec3[] = [];
      for (let i = 0; i + 2 < e.length; i += 3) pts.push([e[i] as number, e[i + 1] as number, e[i + 2] as number]);
      return pts;
    });
    look = { lines, mesh: meshOf(m.vertices, m.triangles, m.normals), points: [], control: { points: solidCorners(o.brep), net: [] } };
    if (o.faceColours?.some(Boolean) && m.faceGroups?.length) {
      // Every vertex of a coloured face takes the face's colour (the kernel gives each face vertices of its own).
      const colours = new Float32Array(m.vertices.length).fill(-1);
      for (let g = 0; g + 2 < m.faceGroups.length; g += 3) {
        const c = rgbOf(o.faceColours[m.faceGroups[g + 2] as number]);
        if (!c) continue;
        for (let i = m.faceGroups[g] as number; i < (m.faceGroups[g] as number) + (m.faceGroups[g + 1] as number); i++) colours.set(c, (m.triangles[i] as number) * 3);
      }
      look = { ...look, colours };
    }
  } else if (o.kind === 'mesh' && o.mesh) {
    const m = o.mesh;
    const count = m.positions.length / 3;
    // Control points for meshes small enough to pick vertices on by hand.
    const control =
      count <= 20000
        ? { points: Array.from({ length: count }, (_, i) => [m.positions[3 * i] as number, m.positions[3 * i + 1] as number, m.positions[3 * i + 2] as number] as Vec3), net: [] as Vec3[][] }
        : undefined;
    let wire: number[] | undefined;
    if (m.faces?.length) {
      // The edges of the faces as they are, without the diagonals of the triangles that fill them.
      const seen = new Set<number>();
      wire = [];
      for (const face of m.faces)
        for (let i = 0; i < face.length; i++) {
          const a = face[i] as number;
          const b = face[(i + 1) % face.length] as number;
          const key = a < b ? a * count + b : b * count + a;
          if (!seen.has(key)) {
            seen.add(key);
            wire.push(a, b);
          }
        }
    }
    // A texture is laid on further down, by the object's mapping: its own places (tuned), or a box and the like.
    look = {
      lines: [],
      mesh: meshOf(m.positions, m.indices),
      points: [],
      ...(control ? { control } : {}),
      ...(wire ? { wire } : {}),
      ...(m.colours && m.colours.length === m.positions.length ? { colours: Float32Array.from(m.colours) } : {}),
    };
  } else if (o.kind === 'light' && o.light) {
    look = { lines: lightLines(o.light), mesh: null, points: [o.light.position], colour: o.light.on === false ? '#6e7681' : '#e3b341' };
  } else if (o.kind === 'cage' && o.ffd) {
    const { counts, points } = o.ffd;
    const [nx, ny, nz] = counts;
    const at = (i: number, j: number, k: number) => [...(points[i + nx * (j + ny * k)] as Vec3)] as Vec3;
    const net: Vec3[][] = [];
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) net.push(Array.from({ length: nx }, (_, i) => at(i, j, k)));
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) net.push(Array.from({ length: ny }, (_, j) => at(i, j, k)));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) net.push(Array.from({ length: nz }, (_, k) => at(i, j, k)));
    look = { lines: net, mesh: null, points: [], control: { points: points.map((q) => [...q] as Vec3), net: [] } };
  } else if (o.kind === 'picture' && o.surface) {
    const sf = o.surface;
    const corners = [sf.points[0]?.[0], sf.points[sf.points.length - 1]?.[0], sf.points[sf.points.length - 1]?.[(sf.points[0]?.length ?? 1) - 1], sf.points[0]?.[(sf.points[0]?.length ?? 1) - 1]].map(
      (q) => [...(q as Vec3)] as Vec3,
    );
    const flat = meshOf(corners.flat(), [0, 1, 2, 0, 2, 3]);
    look = { lines: [[...corners, corners[0] as Vec3]], mesh: flat, points: [], ...(o.picture ? { texture: { image: o.picture.image, uv: [0, 0, 1, 0, 1, 1, 0, 1] } } : {}) };
  } else if (o.kind === 'subd' && o.subd) {
    const fine = smooth(o.subd.cage, o.subd.level);
    const cage = o.subd.cage;
    const net = cage.faces.map((f) => [...f, f[0] as number].map((i) => [...(cage.vertices[i] as Vec3)] as Vec3));
    look = { lines: [], mesh: cageMesh(fine), points: [], control: { points: o.subd.cage.vertices.map((p) => [...p] as Vec3), net } };
    if (o.faceColours?.some(Boolean) && look.mesh) {
      // Each face of the cage becomes so many small faces of the smooth mesh, in the cage's order: these are given
      // corners of their own, so that a colour ends at the edge of its face.
      let parents = cage.faces.flatMap((f, i) => f.map(() => i));
      for (let l = 1; l < o.subd.level; l++) parents = parents.flatMap((p) => [p, p, p, p]);
      if (o.subd.level > 0 && parents.length === fine.faces.length) {
        const from = look.mesh;
        const positions: number[] = [];
        const normals: number[] = [];
        const indices: number[] = [];
        const colours: number[] = [];
        fine.faces.forEach((f, k) => {
          const c = rgbOf(o.faceColours?.[parents[k] as number]) ?? [-1, -1, -1];
          const base = positions.length / 3;
          for (const v of f) {
            positions.push(from.positions[3 * v] as number, from.positions[3 * v + 1] as number, from.positions[3 * v + 2] as number);
            normals.push(from.normals[3 * v] as number, from.normals[3 * v + 1] as number, from.normals[3 * v + 2] as number);
            colours.push(c[0], c[1], c[2]);
          }
          for (let j = 1; j + 1 < f.length; j++) indices.push(base, base + j, base + j + 1);
        });
        look = { ...look, mesh: meshOf(positions, indices, normals), colours: Float32Array.from(colours) };
      }
    }
  } else if (o.kind === 'cloud' && o.cloud) {
    const { points, colours } = o.cloud;
    const pts: Vec3[] = [];
    const inks: number[] = [];
    const out = o.cloud.hidden?.length ? new Set(o.cloud.hidden) : null;
    const painted = colours?.length === points.length ? colours : null;
    for (let i = 0; i + 2 < points.length; i += 3) {
      if (out?.has(i / 3)) continue;
      pts.push([points[i] as number, points[i + 1] as number, points[i + 2] as number]);
      if (painted) inks.push(painted[i] as number, painted[i + 1] as number, painted[i + 2] as number);
    }
    look = { lines: [], mesh: null, points: pts, ...(painted ? { pointColours: Float32Array.from(inks) } : {}) };
  } else if (o.kind === 'note' && o.note) {
    const n = noteLook(o.note);
    look = { lines: n.lines, mesh: n.fill ? meshOf(n.fill.positions, n.fill.indices) : null, points: [], labels: n.labels };
  } else if (o.kind === 'clip' && o.clip) {
    const { plane, size } = o.clip;
    const c = (x: number, y: number) => fromPlane(plane, [x * size, y * size, 0]);
    // A square with a short arrow from its middle towards what it hides.
    look = {
      lines: [
        [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), c(-1, -1)],
        [c(-1, 0), c(1, 0)],
        [c(0, -1), c(0, 1)],
        [plane.o, fromPlane(plane, [0, 0, size * 0.4])],
      ],
      mesh: null,
      points: [],
      // A section shows its letter at both ends of its top edge, as on a drawing.
      ...(o.clip.label
        ? {
            labels: [
              { at: c(-1, 1), text: o.clip.label, size: 14, screen: true, dot: true },
              { at: c(1, 1), text: o.clip.label, size: 14, screen: true, dot: true },
            ],
          }
        : {}),
    };
  }
  if (look.mesh && !look.texture && (o.material?.texture || o.material?.bump || o.material?.clearMap) && o.kind !== 'picture') look = textured(o, look);
  looks.set(o, look);
  return look;
}

/** An object's own places on a texture, when it has them: a mesh's, or a single surface's own u and v. */
export function ownUv(o: ModelObject): number[] | null {
  if (o.mesh?.uv && o.mesh.uv.length === (o.mesh.positions.length / 3) * 2) return [...o.mesh.uv];
  if (o.kind === 'surface' && o.surface) {
    const [nu, nv] = tessellationGrid(o.surface);
    const uv: number[] = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) uv.push(i / nu, j / nv);
    return uv;
  }
  return null;
}

/** The mapping an object's texture is laid on with: its own, or for want of one its own places when it has them, or a box. */
export function mappingOf(o: ModelObject): Mapping {
  if (o.mapping) return o.mapping;
  return ownUv(o) ? { kind: o.kind === 'surface' ? 'surface' : 'uv' } : { kind: 'box' };
}

/** What is drawn of an object with a texture: its triangles with a place on the picture at every corner. */
function textured(o: ModelObject, look: Look): Look {
  const mesh = look.mesh as Mesh;
  const min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (let i = 0; i < mesh.positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3] as number, mesh.positions[i] as number);
    max[i % 3] = Math.max(max[i % 3] as number, mesh.positions[i] as number);
  }
  const own = ownUv(o);
  const mapped = mapMesh(mesh, mappingOf(o), { min, max }, own && own.length === (mesh.positions.length / 3) * 2 ? own : undefined);
  const normals = new Float32Array(mapped.positions.length);
  mapped.from.forEach((source, i) => {
    for (let k = 0; k < 3; k++) normals[3 * i + k] = mesh.normals[3 * source + k] ?? 0;
  });
  // Face edges are kept by vertex number; a mapping that gives every triangle corners of its own renumbers them.
  const firstOf = new Map<number, number>();
  mapped.from.forEach((source, i) => {
    if (!firstOf.has(source)) firstOf.set(source, i);
  });
  return {
    ...look,
    mesh: { positions: Float32Array.from(mapped.positions), normals, indices: Uint32Array.from(mapped.indices) },
    ...(look.wire ? { wire: look.wire.map((v) => firstOf.get(v) ?? 0) } : {}),
    // (Without a picture for the colour the places serve the bumps and the clearness.)
    texture: { image: (o.material as Material).texture ?? '', uv: mapped.uv },
  };
}

/* ------------------------------------------------------------- snaps -- */

export type SnapKind = 'end' | 'mid' | 'cen' | 'point' | 'quad' | 'knot' | 'vertex';

export interface SnapPoint {
  readonly at: Vec3;
  readonly kind: SnapKind;
}

const snaps = new WeakMap<ModelObject, SnapPoint[]>();

export function snapPointsOf(o: ModelObject): SnapPoint[] {
  const known = snaps.get(o);
  if (known) return known;
  const out: SnapPoint[] = [];
  if (o.point) out.push({ at: o.point, kind: 'point' });
  if (o.curve) {
    const c = o.curve;
    const [a, b] = curveDomain(c);
    const s = curvePoint(c, a);
    const e = curvePoint(c, b);
    out.push({ at: s, kind: 'end' }, { at: e, kind: 'end' }, { at: curvePoint(c, (a + b) / 2), kind: 'mid' });
    // Circles and arcs (rational, degree 2): their centre and quadrants.
    if (c.degree === 2 && c.weights.some((w) => Math.abs(w - 1) > 1e-9)) {
      const pts = [0, 0.25, 0.5, 0.75].map((t) => curvePoint(c, a + (b - a) * t));
      const circle = circleThrough(pts[0] as Vec3, pts[1] as Vec3, pts[2] as Vec3);
      if (circle) out.push({ at: circle.center, kind: 'cen' });
      out.push(...pts.map((p) => ({ at: p, kind: 'quad' as const })));
    }
    if (c.degree === 1) for (const p of c.points) out.push({ at: [...p] as Vec3, kind: 'end' });
  }
  if (o.surface) {
    const s = o.surface;
    const [u0, u1] = surfaceDomainU(s);
    const [v0, v1] = surfaceDomainV(s);
    for (const [u, v] of [
      [u0, v0],
      [u1, v0],
      [u0, v1],
      [u1, v1],
    ] as const)
      out.push({ at: surfacePoint(s, u, v), kind: 'end' });
  }
  if (o.brep) {
    for (const e of o.brep.mesh.edges) {
      if (e.length < 6) continue;
      out.push({ at: [e[0] as number, e[1] as number, e[2] as number], kind: 'vertex' }, { at: [e[e.length - 3] as number, e[e.length - 2] as number, e[e.length - 1] as number], kind: 'vertex' });
      const m = Math.floor(e.length / 6) * 3;
      out.push({ at: [e[m] as number, e[m + 1] as number, e[m + 2] as number], kind: 'mid' });
    }
  }
  if (o.subd) for (const v of o.subd.cage.vertices) out.push({ at: v, kind: 'vertex' });
  if (o.note) for (const p of notePoints(o.note).slice(0, 400)) out.push({ at: p, kind: 'point' });
  if (o.clip) out.push({ at: o.clip.plane.o, kind: 'point' });
  if (o.instance) {
    const def = blocks.get(o.instance.block);
    const m = o.instance.matrix;
    out.push({ at: applyMatrix(m, def?.base ?? [0, 0, 0]), kind: 'point' });
    if (def && nesting <= 8) {
      nesting++;
      try {
        for (const member of def.objects) for (const sp of snapPointsOf(member).slice(0, 200)) out.push({ at: applyMatrix(m, sp.at), kind: sp.kind });
      } finally {
        nesting--;
      }
    }
  }
  snaps.set(o, out);
  return out;
}

/* ------------------------------------------------------------- bounds -- */

export const boundsOf = (objects: readonly ModelObject[]): { min: Vec3; max: Vec3 } | null => boundsOfLooks(objects.map(lookOf));
export function boundsOfLooks(looks: readonly Look[]): { min: Vec3; max: Vec3 } | null {
  let min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  let max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const take = (p: ArrayLike<number>, i = 0) => {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] as number, p[i + k] as number);
      max[k] = Math.max(max[k] as number, p[i + k] as number);
    }
  };
  for (const look of looks) {
    for (const l of look.lines) for (const p of l) take(p);
    for (const p of look.points) take(p);
    if (look.mesh) for (let i = 0; i < look.mesh.positions.length; i += 3) take(look.mesh.positions, i);
  }
  if (!Number.isFinite(min[0])) return null;
  min = min.map((v) => v) as Vec3;
  max = max.map((v) => v) as Vec3;
  return { min, max };
}

/* ---------------------------------------------------------- transforms -- */

/** The object moved by a matrix (B-rep solids are moved by OpenCascade; see transformBrep). */
/** A texture mapping that is set in a frame of its own goes with the object when it is moved, turned or scaled. */
export function withMappingMoved(given: ModelObject, m: Matrix): ModelObject {
  // A construction plane tied to the object goes with it, turned as the object is and never stretched (MPlane).
  let o = given;
  if (given.mplane) {
    const from = given.mplane;
    const origin = applyMatrix(m, from.o);
    const way = (v: Vec3): Vec3 => {
      const p = applyMatrix(m, [from.o[0] + v[0], from.o[1] + v[1], from.o[2] + v[2]]);
      return [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
    };
    const norm = (v: Vec3): Vec3 => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const x = norm(way(from.x));
    const y0 = way(from.y);
    const z = norm([x[1] * y0[2] - x[2] * y0[1], x[2] * y0[0] - x[0] * y0[2], x[0] * y0[1] - x[1] * y0[0]]);
    const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    o = { ...given, mplane: { o: origin, x, y, z } };
  }
  if (o.mapping?.source) {
    // The shape a custom mapping is thrown from goes with the object.
    const moved: number[] = [];
    const from = o.mapping.source.positions;
    for (let i = 0; i + 2 < from.length; i += 3) moved.push(...applyMatrix(m, [from[i] as number, from[i + 1] as number, from[i + 2] as number]));
    return { ...o, mapping: { ...o.mapping, source: { ...o.mapping.source, positions: moved } } };
  }
  if (!o.mapping?.plane) return o;
  const origin = applyMatrix(m, [0, 0, 0]);
  const axis = (v: Vec3): Vec3 => {
    const p = applyMatrix(m, v);
    return [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  };
  const [ex, ey, ez] = [axis([1, 0, 0]), axis([0, 1, 0]), axis([0, 0, 1])];
  const k = Math.cbrt(Math.abs(ex[0] * (ey[1] * ez[2] - ey[2] * ez[1]) - ex[1] * (ey[0] * ez[2] - ey[2] * ez[0]) + ex[2] * (ey[0] * ez[1] - ey[1] * ez[0]))) || 1;
  return {
    ...o,
    mapping: { ...o.mapping, plane: transformPlane(o.mapping.plane, m), ...(o.mapping.size ? { size: [o.mapping.size[0] * k, o.mapping.size[1] * k, o.mapping.size[2] * k] as Vec3 } : {}) },
  };
}

export const transformObject = (o: ModelObject, m: Matrix): ModelObject => withMappingMoved(transformShape(o, m), m);

function transformShape(o: ModelObject, m: Matrix): ModelObject {
  if (o.point) return { ...o, point: applyMatrix(m, o.point) };
  if (o.curve) return { ...o, curve: transformCurve(o.curve, m) };
  if (o.surface) return { ...o, surface: transformSurface(o.surface, m) };
  if (o.mesh) {
    const positions = [...o.mesh.positions];
    for (let i = 0; i < positions.length; i += 3) positions.splice(i, 3, ...applyMatrix(m, [positions[i] as number, positions[i + 1] as number, positions[i + 2] as number]));
    return { ...o, mesh: { ...o.mesh, positions } };
  }
  if (o.subd) {
    // A symmetry goes with the cage: its mirror or its axis is moved the same way.
    const way = (v: Vec3): Vec3 => sub(applyMatrix(m, v), applyMatrix(m, [0, 0, 0]));
    const s = o.subd.symmetry;
    const symmetry = !s ? undefined : s.kind === 'mirror' ? { ...s, origin: applyMatrix(m, s.origin), normal: way(s.normal) } : { ...s, origin: applyMatrix(m, s.origin), axis: way(s.axis) };
    return { ...o, subd: { ...o.subd, cage: { ...o.subd.cage, vertices: o.subd.cage.vertices.map((v) => applyMatrix(m, v)) }, ...(symmetry ? { symmetry } : {}) } };
  }
  if (o.cloud) {
    const points = [...o.cloud.points];
    for (let i = 0; i + 2 < points.length; i += 3) points.splice(i, 3, ...applyMatrix(m, [points[i] as number, points[i + 1] as number, points[i + 2] as number]));
    return { ...o, cloud: { ...o.cloud, points } };
  }
  if (o.note) return { ...o, note: transformNote(o.note, m) };
  if (o.instance) return { ...o, instance: { ...o.instance, matrix: multiply(m, o.instance.matrix) } };
  if (o.clip) return { ...o, clip: { ...o.clip, plane: transformPlane(o.clip.plane, m) } };
  if (o.light) {
    const origin = applyMatrix(m, [0, 0, 0]);
    const turned = (v: Vec3): Vec3 => {
      const q = applyMatrix(m, v);
      return [q[0] - origin[0], q[1] - origin[1], q[2] - origin[2]];
    };
    const [ex, ey, ez] = [turned([1, 0, 0]), turned([0, 1, 0]), turned([0, 0, 1])];
    // How much larger everything is after the change: a lamp's own size grows with it.
    const k = Math.cbrt(Math.abs(ex[0] * (ey[1] * ez[2] - ey[2] * ez[1]) - ex[1] * (ey[0] * ez[2] - ey[2] * ez[0]) + ex[2] * (ey[0] * ez[1] - ey[1] * ez[0]))) || 1;
    return {
      ...o,
      light: {
        ...o.light,
        position: applyMatrix(m, o.light.position),
        ...(o.light.target ? { target: applyMatrix(m, o.light.target) } : {}),
        ...(o.light.across ? { across: turned(o.light.across) } : {}),
        ...(o.light.size ? { size: [o.light.size[0] * k, o.light.size[1] * k] as const } : {}),
        ...(o.light.far !== undefined ? { far: o.light.far * k } : {}),
      },
    };
  }
  if (o.ffd) return { ...o, ffd: { ...o.ffd, points: o.ffd.points.map((q) => applyMatrix(m, q)) } };
  return o;
}

/* --------------------------------------------------------------- files -- */

/** Meshes of everything that has a surface, for OBJ, STL and DXF. */
export function meshItems(objects: readonly ModelObject[]): { name: string; mesh: Mesh }[] {
  const out: { name: string; mesh: Mesh }[] = [];
  objects.forEach((o, i) => {
    const look = lookOf(o);
    if (look.mesh) out.push({ name: o.name || `${KIND_NAMES[o.kind]} ${i + 1}`, mesh: look.mesh });
  });
  return out;
}

/** "x,y,z", "x,y", "@dx,dy[,dz]" from the last point, "@r<angle" polar from it. */
export function parsePoint(text: string, last: Vec3 | null, units: Units = 'mm'): Vec3 | null {
  const t = text.trim();
  const rel = t.startsWith('@');
  const body = rel ? t.slice(1) : t;
  const base: Vec3 = rel && last ? last : [0, 0, 0];
  const polar = /^([^<,]+)<([^<,]+)$/.exec(body);
  if (polar) {
    const [r, turn] = [typedNumber(polar[1] as string, units), worked(polar[2] as string)];
    if (r === null || turn === null) return null;
    const a = (turn * Math.PI) / 180;
    return add(base, [r * Math.cos(a), r * Math.sin(a), 0]);
  }
  // Commas part the coordinates; without any, spaces do.
  const parts = (body.includes(',') ? body.split(',') : body.split(/\s+/)).filter((p) => p.trim()).map((p) => typedNumber(p, units) ?? Number.NaN);
  if (parts.length < 2 || parts.length > 3 || !parts.every(Number.isFinite)) return null;
  return add(base, [parts[0] as number, parts[1] as number, parts[2] ?? 0]);
}

/**
 * A typed point in a construction plane's terms, as Rhino reads them: "x,y,z" in the plane,
 * "@dx,dy" from the last point along the plane's axes, "@r<angle" polar in the plane, and a
 * leading "w" for world coordinates whatever the plane.
 */
export function parsePointIn(text: string, last: Vec3 | null, plane: Plane, units: Units = 'mm'): Vec3 | null {
  const t = text.trim();
  if (/^w/i.test(t)) return parsePoint(t.slice(1), last, units);
  const p = parsePoint(t.replace(/^r/i, '@'), last ? toPlane(plane, last) : null, units);
  return p ? fromPlane(plane, p) : null;
}

/** The meshes of an object by colour, where single faces or vertices have colours of their own: for files that carry colour by part. */
export function colourParts(o: ModelObject): { colour: string | null; positions: number[]; indices: number[] }[] | null {
  const look = lookOf(o);
  if (!look.colours || !look.mesh) return null;
  const hex = (r: number, g: number, b: number) =>
    `#${[r, g, b]
      .map((v) => Math.round(Math.max(0, Math.min(1, v)) * 15) * 17)
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')}`;
  const groups = new Map<string, number[]>();
  for (let t = 0; t + 2 < look.mesh.indices.length; t += 3) {
    const corner = [look.mesh.indices[t] as number, look.mesh.indices[t + 1] as number, look.mesh.indices[t + 2] as number];
    const own = corner.every((v) => (look.colours as Float32Array)[3 * v] !== undefined && ((look.colours as Float32Array)[3 * v] as number) >= 0);
    const c = look.colours as Float32Array;
    // A triangle's colour is the mean of its corners', to the nearest of sixteen steps a channel.
    const key = own ? hex(...([0, 1, 2].map((k) => corner.reduce((s, v) => s + (c[3 * v + k] as number), 0) / 3) as [number, number, number])) : '';
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  if (groups.size > 256) return null;
  return [...groups].map(([key, tris]) => {
    const renumber = new Map<number, number>();
    const positions: number[] = [];
    const indices: number[] = [];
    for (const t of tris)
      for (let k = 0; k < 3; k++) {
        const v = look.mesh?.indices[t + k] as number;
        let i = renumber.get(v);
        if (i === undefined) {
          i = positions.length / 3;
          renumber.set(v, i);
          positions.push(look.mesh?.positions[3 * v] as number, look.mesh?.positions[3 * v + 1] as number, look.mesh?.positions[3 * v + 2] as number);
        }
        indices.push(i);
      }
    return { colour: key || null, positions, indices };
  });
}
