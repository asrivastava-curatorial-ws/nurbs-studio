/**
 * What NURBS Studio's commands share: making objects on the current layer, previews, asking
 * for points one after another, and handing shapes to OpenCascade.
 */
import { closestParam, cross, curvePolyline, dist, type Matrix, type NurbsCurve, type NurbsSurface, sub, type Vec3 } from '../../lib/nurbs/core';
import { closestOnMesh } from '../../lib/nurbs/mesh';
import {
  ALL_KINDS,
  DEFAULT_MATERIAL,
  GEOMETRY_KINDS,
  KIND_NAMES,
  kindName,
  type Look,
  lookOf,
  type ModelObject,
  make,
  type ObjectKind,
  refOf,
  transformObject,
  withMappingMoved,
} from '../../lib/nurbs/model';
import { curveEndPoint, curvePlane, curveStartPoint, fromPlane, movePlane, type Plane, planeMatrix, refineClosest, toPlane } from '../../lib/nurbs/more';
import { type OcShape, occt, type ShapeRef, surfacesToBrep } from '../../lib/nurbs/occt';
import { shownPlaces } from '../../lib/nurbs/places';
import type { Command, CommandGroup, CommandUI } from '../types';

export type { Command, CommandGroup, CommandUI };

export const curveObj = (ui: CommandUI, c: NurbsCurve, name = '') => make('curve', ui.layer(), { curve: c }, name);
export const surfObj = (ui: CommandUI, s: NurbsSurface, name = '') => make('surface', ui.layer(), { surface: s }, name);
export const brepObj = (ui: CommandUI, b: OcShape, name = '') => make('brep', ui.layer(), { brep: b, material: DEFAULT_MATERIAL }, name);
export const look = (c: NurbsCurve): Look => ({ lines: [curvePolyline(c)], mesh: null, points: [] });
export const lineLook = (a: Vec3, b: Vec3): Look => ({ lines: [[a, b]], mesh: null, points: [] });

export async function needPoint(ui: CommandUI, prompt: string, o?: Parameters<CommandUI['point']>[1]): Promise<Vec3> {
  const p = await ui.point(prompt, o);
  if (!p) throw new Error('A point is needed.');
  return p;
}

/** Points picked one after another until Enter. */
export async function pickMany(ui: CommandUI, prompt: string, min: number, make: (pts: Vec3[]) => Look[]): Promise<Vec3[]> {
  const pts: Vec3[] = [];
  for (;;) {
    const p = await ui.point(`${prompt} (${pts.length} so far${pts.length >= min ? '; Enter to finish' : ''})`, {
      from: pts[pts.length - 1] ?? null,
      optional: pts.length >= min,
      preview: (h) => make([...pts, h]),
    });
    if (!p) break;
    pts.push(p);
  }
  return pts;
}

/**
 * Points picked one after another until Enter, with words that may be typed or clicked between
 * them; `said` does what a word asks for, and answers true when nothing more is to be picked.
 */
export async function pointsOr<T extends string>(
  ui: CommandUI,
  prompt: string,
  min: number,
  words: readonly T[],
  make: (pts: Vec3[]) => Look[],
  said: (word: T, pts: readonly Vec3[]) => Promise<boolean>,
): Promise<Vec3[]> {
  const pts: Vec3[] = [];
  for (;;) {
    const p = await ui.pointOr(`${prompt} (${pts.length} so far${pts.length >= min ? '; Enter to finish' : ''})`, words, {
      from: pts[pts.length - 1] ?? null,
      optional: pts.length >= min,
      preview: (h) => make([...pts, h]),
    });
    if (p === null) break;
    if (typeof p === 'string') {
      if (await said(p as T, pts)) break;
    } else pts.push(p as Vec3);
  }
  return pts;
}

/** The objects as B-reps for OpenCascade: solids as they are, surfaces made into faces. */
export async function toBrep(o: ModelObject): Promise<OcShape> {
  if (o.brep) return o.brep;
  if (o.surface) return surfacesToBrep([o.surface], false);
  throw new Error(`${KIND_NAMES[o.kind]}s cannot be used here; make a solid first.`);
}

export function needRef(o: ModelObject): ShapeRef {
  const r = refOf(o);
  if (!r) throw new Error(`${kindName(o)}s cannot be cut or joined; use curves, surfaces and polysurfaces.`);
  return r;
}

export type Cut = { curves: NurbsCurve[]; shapes: OcShape[] };

/** The objects a cut gave back, on the layer and with the look of the object cut. */
export const fromCut = (from: ModelObject, out: Cut): ModelObject[] => [
  ...out.curves.map((c) => make('curve', from.layer, { curve: c, ...(from.material ? { material: from.material } : {}) }, from.name)),
  ...out.shapes.map((b) => make('brep', from.layer, { brep: b, material: from.material ?? DEFAULT_MATERIAL }, from.name)),
];

/**
 * Which way a curve cuts, as in Rhino: in a parallel view along the line of sight; in a perspective
 * view a flat curve square to its own plane, any other along the z of the construction plane.
 */
export function cutDirection(ui: CommandUI, c: NurbsCurve): Vec3 {
  return ui.view.isParallel() ? ui.viewDirection() : (curvePlane(c)?.z ?? ui.cplane().z);
}

export const cutArgs = (ui: CommandUI, target: ModelObject, cutters: readonly ModelObject[], along?: Vec3) => ({
  target: needRef(target),
  cutters: cutters.filter((c) => c.id !== target.id).map((c) => (c.curve ? { curve: c.curve, direction: along ?? cutDirection(ui, c.curve) } : needRef(c))),
  direction: along ?? ui.viewDirection(),
  size: ui.modelSize(),
});

export const box3 = (a: Vec3, b: Vec3): [Vec3, Vec3] => [
  [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
  [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
];

export async function transform(ui: CommandUI, objects: readonly ModelObject[], m: Matrix, copy: boolean): Promise<ModelObject[]> {
  const out: ModelObject[] = [];
  for (const o of objects) {
    if (o.brep) {
      const moved = await ui.busy('Moving the solid…', occt<OcShape>('transform', { brep: o.brep.brep, matrix: [...m] }));
      out.push(withMappingMoved({ ...o, brep: moved }, m));
    } else out.push(transformObject(o, m));
  }
  const made = copy ? out.map((o) => ({ ...o, id: make(o.kind, o.layer, {}).id })) : out;
  if (copy) ui.add(made);
  else ui.replace(objects, made);
  // As in Rhino, what was moved, turned or copied stays selected.
  ui.select(made.map((o) => o.id));
  return made;
}

/* ------------------------------------------------- shorter ways to say it -- */

/** A command, said on one line: name, group, submenu, help, what it does, other names. */
export const cmd = (name: string, group: CommandGroup, menu: string, help: string, run: Command['run'], aliases?: readonly string[]): Command => ({
  name,
  group,
  menu,
  help,
  run,
  ...(aliases?.length ? { aliases } : {}),
});

export const GEO: readonly ObjectKind[] = GEOMETRY_KINDS;
export const ANY: readonly ObjectKind[] = ALL_KINDS;
export const SHEETS: readonly ObjectKind[] = ['surface', 'brep'];
export const rad = (degrees: number): number => (degrees * Math.PI) / 180;
export const deg = (radians: number): number => (radians * 180) / Math.PI;
/** A number as the command line shows it: four places at most (or as many as the model says), no trailing zeros. */
export const fmt = (n: number, places = shownPlaces(4)): string => {
  const t = Number(n.toFixed(places));
  return String(Object.is(t, -0) ? 0 : t);
};
/** A length, an area or a volume that was asked for: six places, or as many as the model says. */
export const measured = (n: number): string => fmt(n, shownPlaces(6));
export const fmtPoint = (p: readonly number[]): string => p.map((v) => fmt(v, shownPlaces(3))).join(', ');
export const ptObj = (ui: CommandUI, p: Vec3, name = '') => make('point', ui.layer(), { point: p }, name);
export const meshObj = (ui: CommandUI, m: { positions: readonly number[]; indices: readonly number[] }, name = '') =>
  make('mesh', ui.layer(), { mesh: { positions: [...m.positions], indices: [...m.indices] }, material: DEFAULT_MATERIAL }, name);
export const linesLook = (lines: Vec3[][], colour?: string): Look => ({ lines, mesh: null, points: [], ...(colour ? { colour } : {}) });
export const pointsLook = (points: Vec3[], colour?: string): Look => ({ lines: [], mesh: null, points, ...(colour ? { colour } : {}) });

/** One object of the kinds asked for. */
export async function one(ui: CommandUI, prompt: string, kinds: readonly ObjectKind[]): Promise<ModelObject> {
  const [o] = await ui.objects(prompt, kinds, { min: 1, max: 1 });
  if (!o) throw new Error('Nothing was picked.');
  return o;
}
export const crv = (o: ModelObject | undefined): NurbsCurve => {
  if (!o?.curve) throw new Error('A curve is needed.');
  return o.curve;
};
export const srf = (o: ModelObject | undefined): NurbsSurface => {
  if (!o?.surface) throw new Error('An untrimmed surface is needed here; trimmed surfaces and polysurfaces will not do.');
  return o.surface;
};
export const yes = async (ui: CommandUI, prompt: string, value = false): Promise<boolean> => (await ui.choice(prompt, ['No', 'Yes'] as const, value ? 'Yes' : 'No')) === 'Yes';

/** Replaces each object picked by what a function makes of it (null leaves it alone). */
export async function each(
  ui: CommandUI,
  objs: readonly ModelObject[],
  f: (o: ModelObject) => ModelObject | readonly ModelObject[] | null | Promise<ModelObject | readonly ModelObject[] | null>,
): Promise<number> {
  const old: ModelObject[] = [];
  const next: ModelObject[] = [];
  for (const o of objs) {
    const made = await f(o);
    if (made === null) continue;
    old.push(o);
    next.push(...(Array.isArray(made) ? (made as readonly ModelObject[]) : [made as ModelObject]));
  }
  if (old.length) ui.replace(old, next);
  return old.length;
}

/** A point in the construction plane's own coordinates, and back. */
export const local = (ui: CommandUI, p: readonly number[]): Vec3 => toPlane(ui.cplane(), p);
export const world = (ui: CommandUI, q: readonly number[]): Vec3 => fromPlane(ui.cplane(), q);
/** The construction plane moved to a point. */
export const planeAt = (ui: CommandUI, p: readonly number[]): Plane => movePlane(ui.cplane(), p);
/** The parameter of a curve nearest a point, found carefully. */
export const paramNear = (c: NurbsCurve, p: readonly number[]): number => refineClosest(c, p, closestParam(c, p));
/** Which end of a curve a point is nearer to. */
export const endNear = (c: NurbsCurve, p: readonly number[]): 'start' | 'end' => (dist(curveStartPoint(c), p) <= dist(curveEndPoint(c), p) ? 'start' : 'end');
/** A surface, or a one-face polysurface, as an OpenCascade shape. */
export const sheet = async (o: ModelObject): Promise<OcShape> => toBrep(o);
/** The triangles an object is drawn with, as a mesh. */
export function trianglesOf(o: ModelObject): { positions: number[]; indices: number[] } {
  if (o.mesh) return { positions: [...o.mesh.positions], indices: [...o.mesh.indices] };
  const m = lookOf(o).mesh;
  if (!m) throw new Error(`${kindName(o)}s have no faces to mesh.`);
  return { positions: Array.from(m.positions), indices: Array.from(m.indices) };
}

/** Objects asked for with switches that can be turned meanwhile, shown in brackets as Rhino shows them. */
export const objectsWith = <K extends string>(
  ui: CommandUI,
  prompt: string,
  kinds: readonly ObjectKind[],
  flags: Record<K, boolean>,
  o: { min?: number; max?: number; apart?: boolean } = {},
): Promise<ModelObject[]> => {
  const names = Object.keys(flags) as K[];
  return ui.objects(prompt, kinds, {
    ...o,
    words: names,
    said: (w) => {
      flags[w as K] = !flags[w as K];
    },
    state: () => names.map((k) => `${k}=${flags[k] ? 'Yes' : 'No'}`).join(' '),
  });
};

/**
 * A number asked for with yes/no options beside it, as Rhino shows them on the command line:
 * typing or clicking an option's name flips it and asks again.
 */
export async function numberWith<K extends string>(ui: CommandUI, prompt: string, value: number, flags: Record<K, boolean>, o?: { min?: number; max?: number }): Promise<number> {
  const names = Object.keys(flags) as K[];
  for (;;) {
    const state = names.map((k) => `${k}=${flags[k] ? 'Yes' : 'No'}`).join(' ');
    const v = await ui.numberOr(`${prompt} (${state})`, value, names, o);
    if (typeof v === 'number') return v;
    flags[v] = !flags[v];
  }
}

/** An OpenCascade shape made on the world's XY plane, moved to stand on another plane. */
export async function onPlane(shape: OcShape, pl: Plane): Promise<OcShape> {
  const m = planeMatrix(pl);
  const same = m.every((v, i) => Math.abs(v - ([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1][i] as number)) < 1e-12);
  return same ? shape : occt<OcShape>('transform', { brep: shape.brep, matrix: [...m] });
}
/** A reference OpenCascade understands for any curve, surface or polysurface. */
export const ref = (o: ModelObject): ShapeRef => needRef(o);
/** The unit normal of a face of a mesh nearest a point, and the point on it. */
export function normalNear(o: ModelObject, p: Vec3): { point: Vec3; normal: Vec3 } {
  const m = trianglesOf(o);
  const hit = closestOnMesh(m, p);
  const i = hit.face * 3;
  const v = (k: number): Vec3 => [
    m.positions[(m.indices[i + k] as number) * 3] as number,
    m.positions[(m.indices[i + k] as number) * 3 + 1] as number,
    m.positions[(m.indices[i + k] as number) * 3 + 2] as number,
  ];
  const [a, b, c2] = [v(0), v(1), v(2)];
  const n = cross(sub(b, a), sub(c2, a));
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return { point: hit.point, normal: [n[0] / l, n[1] / l, n[2] / l] };
}

/** An object as it would be after a move, turn, mirror or even scaling; solids go through OpenCascade. */
export async function moved(o: ModelObject, m: Matrix): Promise<ModelObject> {
  if (o.brep) return withMappingMoved({ ...o, brep: await occt<OcShape>('transform', { brep: o.brep.brep, matrix: [...m] }) }, m);
  return transformObject(o, m);
}
/** The same object under a new id. */
export const fresh = (o: ModelObject): ModelObject => ({ ...o, id: make(o.kind, o.layer, {}).id });
