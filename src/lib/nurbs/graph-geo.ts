/**
 * What the newer graph components share about geometry of any kind: the points a value is
 * made of, the box round it, the point of it nearest another, and its triangles.
 */
import { add, closestParam, cross, curvePoint, curvePolyline, dist, dot, type NurbsCurve, scale, sub, surfacePoint, tessellate, unit, type Vec3 } from './core';
import { boxCorners, type Dom, describe, type Plane, type SolveContext, type Value } from './graph';
import { closestOnMesh, type TriMesh, weld } from './mesh';
import { collapseShortEdges, type PolyMesh, polyOf, toMeshData, triangulated } from './mesh-edit';
import { finerThan } from './mesh-shape';
import { surfaceClosest } from './more';
import { notePoints } from './notes';
import type { OcShape } from './occt';
import { type Cage, cageMesh, smooth } from './subd';

export const xyz = (coordinates: readonly number[]): Vec3[] =>
  Array.from({ length: coordinates.length / 3 }, (_, i) => [coordinates[i * 3] as number, coordinates[i * 3 + 1] as number, coordinates[i * 3 + 2] as number]);

/** The smooth surface of a SubD as triangles: its cage divided so many times. */
export function subdMesh(cage: Cage, level = 2): TriMesh {
  const m = cageMesh(smooth(cage, level));
  return { positions: Array.from(m.positions), indices: Array.from(m.indices) };
}

/** The twelve triangles of a box of eight corners (round the foot, then round the top). */
export function boxMeshOf(c: readonly Vec3[]): TriMesh {
  const quads = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ];
  return { positions: c.flatMap((p) => [...p]), indices: quads.flatMap((q) => [q[0], q[1], q[2], q[0], q[2], q[3]] as number[]) };
}
/** The twelve edges of a box of eight corners. */
export const boxEdgesOf = (c: readonly Vec3[]): [Vec3, Vec3][] =>
  [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ].map(([i, j]) => [c[i as number] as Vec3, c[j as number] as Vec3]);

/** The triangles a shape was drawn with before, for as long as the shape is kept: they are asked for again and again. */
const drawn = new WeakMap<object, TriMesh>();
function drawnOnce(shape: object, draw: () => TriMesh): TriMesh {
  let m = drawn.get(shape);
  if (!m) {
    m = draw();
    drawn.set(shape, m);
  }
  return m;
}
/** The triangles of anything that has a skin: a mesh, a solid, a surface, a SubD, a box. */
export function trianglesOf(v: Value): TriMesh | null {
  if (typeof v !== 'object') return null;
  switch (v.t) {
    case 'mesh':
      return v.m;
    case 'brep':
      return drawnOnce(v.b, () => ({ positions: Array.from(v.b.mesh.vertices), indices: Array.from(v.b.mesh.triangles) }));
    case 'srf':
      return drawnOnce(v.s, () => {
        const m = tessellate(v.s, 1);
        return { positions: Array.from(m.positions), indices: Array.from(m.indices) };
      });
    case 'subd':
      return drawnOnce(v.cage, () => subdMesh(v.cage));
    case 'box':
      return boxMeshOf(boxCorners(v));
    case 'tbox':
      return boxMeshOf(v.c);
    case 'shown':
      return trianglesOf(v.v);
    default:
      return null;
  }
}

/** The points a value is made of or drawn with: enough to find the box round it. */
export function valuePoints(v: Value): Vec3[] {
  if (typeof v !== 'object') return [];
  switch (v.t) {
    case 'pt':
      return [v.p];
    case 'line':
      return [v.a, v.b];
    case 'plane':
      return [v.o];
    case 'crv':
      return v.c.degree === 1 ? v.c.points.map((p) => [...p] as Vec3) : curvePolyline(v.c, 16);
    case 'cloud':
      return xyz(v.p);
    case 'group':
      return v.items.flatMap(valuePoints);
    case 'note':
      return notePoints(v.n);
    case 'box':
      return boxCorners(v);
    case 'tbox':
      return [...v.c];
    case 'subd':
      return [...v.cage.vertices];
    case 'shown':
      return valuePoints(v.v);
    default: {
      const m = trianglesOf(v);
      return m ? xyz(m.positions) : [];
    }
  }
}

export function boundsOf(values: readonly Value[]): { min: Vec3; max: Vec3 } | null {
  const min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const v of values)
    for (const p of valuePoints(v))
      for (let k = 0; k < 3; k++) {
        if ((p[k] as number) < (min[k] as number)) min[k] = p[k] as number;
        if ((p[k] as number) > (max[k] as number)) max[k] = p[k] as number;
      }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

export const onSegment = (p: Vec3, a: Vec3, b: Vec3): Vec3 => {
  const d = sub(b, a);
  const l = dot(d, d);
  return l < 1e-24 ? a : add(a, scale(d, Math.max(0, Math.min(1, dot(sub(p, a), d) / l))));
};

/** The point of a value nearest a point; solids are measured on themselves, not on their triangles. */
export async function closestOn(v: Value, p: Vec3, ctx: SolveContext): Promise<Vec3> {
  if (typeof v === 'object') {
    switch (v.t) {
      case 'pt':
        return v.p;
      case 'line':
        return onSegment(p, v.a, v.b);
      case 'plane':
        return sub(p, scale(v.z, dot(sub(p, v.o), v.z)));
      case 'crv':
        return curvePoint(v.c, closestParam(v.c, p));
      case 'srf': {
        const [u, w] = surfaceClosest(v.s, p);
        return surfacePoint(v.s, u, w);
      }
      case 'brep':
        return (await ctx.occt<{ point: Vec3 }>('nearest', { item: { brep: v.b.brep }, point: p })).point;
      case 'cloud': {
        let best: Vec3 | null = null;
        for (const q of xyz(v.p)) if (!best || dist(q, p) < dist(best, p)) best = q;
        if (best) return best;
        break;
      }
      case 'group': {
        let best: Vec3 | null = null;
        for (const item of v.items) {
          const q = await closestOn(item, p, ctx);
          if (!best || dist(q, p) < dist(best, p)) best = q;
        }
        if (best) return best;
        break;
      }
      case 'shown':
        return closestOn(v.v, p, ctx);
      default: {
        const m = trianglesOf(v);
        if (m?.indices.length) return closestOnMesh(m, p).point;
      }
    }
  }
  throw new Error(`There is no nearest point on ${describe(v)}.`);
}

/** A closed polyline of four square corners, as the plane it lies in and its extent along the plane's x and y. */
export function rectangleOf(c: NurbsCurve, tolerance = 1e-6): { plane: Plane; x: Dom; y: Dom } | null {
  if (c.degree !== 1 || c.points.length !== 5 || dist(c.points[0] as Vec3, c.points[4] as Vec3) > tolerance) return null;
  const [a, b, cc, d] = c.points as unknown as [Vec3, Vec3, Vec3, Vec3];
  const [ex, ey] = [sub(b, a), sub(d, a)];
  const [lx, ly] = [Math.hypot(...ex), Math.hypot(...ey)];
  if (lx < tolerance || ly < tolerance) return null;
  if (Math.abs(dot(ex, ey)) > tolerance * lx * ly * 1e3 || dist(add(add(a, ex), ey), cc) > tolerance * (1 + lx + ly)) return null;
  const x = unit(ex);
  const z = unit(cross(ex, ey));
  return { plane: { t: 'plane', o: a, x, y: cross(z, x), z }, x: { a: 0, b: lx }, y: { a: 0, b: ly } };
}

/** Red, green and blue from 0 to 1 for a colour given as #rrggbb. */
export const rgb01 = (c: { r: number; g: number; b: number }): [number, number, number] => [c.r / 255, c.g / 255, c.b / 255];

/** A mesh of faces of any number of corners, as a value; and back. */
export function polyValue(p: PolyMesh, colours?: readonly number[]): Value {
  const d = toMeshData(p);
  return { t: 'mesh', m: { positions: d.positions, indices: d.indices }, ...(d.faces ? { faces: d.faces } : {}), ...(colours?.length === d.positions.length ? { colours } : {}) };
}
export function polyOfValue(v: Value): PolyMesh {
  if (typeof v === 'object' && v.t === 'shown') return polyOfValue(v.v);
  if (typeof v === 'object' && v.t === 'mesh') return polyOf({ positions: v.m.positions, indices: v.m.indices, ...(v.faces ? { faces: v.faces } : {}) });
  const m = trianglesOf(v);
  if (!m) throw new Error(`Expected a mesh, got ${describe(v)}.`);
  return polyOf({ positions: m.positions, indices: m.indices });
}
/** The faces of a mesh drawn in pairs of triangles, two for each four-sided face as every grid here is; null when they do not pair. */
export function pairedFaces(m: TriMesh): number[][] | null {
  const faces: number[][] = [];
  for (let k = 0; k < m.indices.length; ) {
    const [a, b, c, d, e, f] = m.indices.slice(k, k + 6) as [number, number, number, number, number, number];
    if (d === a && e === c && f !== undefined && f !== b) {
      faces.push([a, b, c, f]);
      k += 6;
    } else {
      faces.push([a, b, c]);
      k += 3;
    }
  }
  return faces.some((f) => f.length === 4) ? faces : null;
}
/** A mesh made of such pairs, with its four-sided faces. */
export const quadsOf = (m: TriMesh): Value => {
  const faces = pairedFaces(m);
  return { t: 'mesh', m, ...(faces ? { faces } : {}) };
};
/** The colours a mesh carries, one for each corner, or none. */
export const coloursOf = (v: Value): readonly number[] | undefined => (typeof v !== 'object' ? undefined : v.t === 'shown' ? coloursOf(v.v) : v.t === 'mesh' ? v.colours : undefined);

/** How a solid is made a mesh, as the Settings components say it. */
export interface MeshSettings {
  /** How far the triangles may stray from the shape; 0 takes `relative` times the shape's size instead. */
  readonly distance: number;
  readonly relative: number;
  /** The angle between neighbouring triangles on round faces; 0 leaves it to go with the distance. */
  readonly angle: number;
  readonly min: number;
  readonly max: number;
}
export const settingsText = (s: MeshSettings): string => `mesh:distance=${s.distance};relative=${s.relative};angle=${s.angle};min=${s.min};max=${s.max}`;
export function meshSettings(v: Value): MeshSettings {
  // Rhino's two ready-made ones, by number or by name: quick and rough, or slower and smooth.
  if (v === 0 || (typeof v === 'string' && /^\s*(0|default|speed|jagged.*|draft)\s*$/i.test(v))) return { distance: 0, relative: 0.01, angle: Math.PI / 6, min: 0, max: 0 };
  if (v === 1 || (typeof v === 'string' && /^\s*(1|quality|smooth.*)\s*$/i.test(v))) return { distance: 0, relative: 0.00025, angle: Math.PI / 36, min: 0, max: 0 };
  const m = typeof v === 'string' ? /^mesh:distance=([\d.e+-]+);relative=([\d.e+-]+);angle=([\d.e+-]+);min=([\d.e+-]+);max=([\d.e+-]+)$/.exec(v.trim()) : null;
  if (!m) throw new Error('The settings of a mesh come from one of the Settings components.');
  const [distance, relative, angle, min, max] = m.slice(1).map(Number) as [number, number, number, number, number];
  return { distance, relative, angle, min, max };
}
/** A solid as a mesh made by settings. */
export async function meshedBy(shape: OcShape, s: MeshSettings, ctx: SolveContext): Promise<TriMesh> {
  const b = boundsOf([{ t: 'brep', b: shape }]);
  const size = b ? dist(b.min, b.max) : 1;
  const tolerance = Math.max(1e-6, s.distance > 0 ? s.distance : size * s.relative);
  const fine = (await ctx.occt<OcShape>('shade', { brep: shape.brep, tolerance, ...(s.angle > 0 ? { angle: s.angle } : {}) })).mesh;
  let m = weld({ positions: Array.from(fine.vertices), indices: Array.from(fine.triangles) }, 1e-7);
  if (s.max > 0) m = finerThan(m, s.max);
  if (s.min > 0) {
    const less = collapseShortEdges(polyOf(m), s.min).mesh;
    m = { positions: less.vertices.flat(), indices: triangulated(less).faces.flat() };
  }
  return m;
}

/** A place on a mesh as text: the triangle, and how much of each of its corners. */
const placeText = (face: number, w: readonly number[]): string => `${face}[${w.map((x) => Number(x.toPrecision(12))).join(';')}]`;
/** How much of each corner of a triangle a point of it is. */
export function weightsIn(p: Vec3, a: Vec3, b: Vec3, c: Vec3): [number, number, number] {
  const n = cross(sub(b, a), sub(c, a));
  const nn = dot(n, n);
  if (nn < 1e-30) return [1, 0, 0];
  const u = dot(cross(sub(c, b), sub(p, b)), n) / nn;
  const v = dot(cross(sub(a, c), sub(p, c)), n) / nn;
  return [u, v, 1 - u - v];
}

/** Where the point of a mesh nearest another lies, as a place Mesh Eval reads. */
export function closestPlace(m: TriMesh, p: Vec3): { point: Vec3; face: number; distance: number; place: string } {
  const r = closestOnMesh(m, p);
  const [a, b, c] = m.indices.slice(r.face * 3, r.face * 3 + 3).map((i) => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]] as Vec3) as [Vec3, Vec3, Vec3];
  return { ...r, place: placeText(r.face, weightsIn(r.point, a, b, c)) };
}

export type BoxValue = Extract<Value, { t: 'box' }>;
const WORLD_XY: Plane = { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
/** A box from what was given: a box as it is, anything else as the box round it, square to the world. */
export async function boxOf(v: Value | undefined, ctx: SolveContext): Promise<BoxValue> {
  if (v && typeof v === 'object') {
    if (v.t === 'box') return v;
    if (v.t === 'shown') return boxOf(v.v, ctx);
    const b = v.t === 'brep' ? await ctx.occt<{ min: Vec3; max: Vec3 }>('bounds', { item: { brep: v.b.brep } }) : boundsOf([v]);
    if (b) return { t: 'box', plane: WORLD_XY, x: { a: b.min[0], b: b.max[0] }, y: { a: b.min[1], b: b.max[1] }, z: { a: b.min[2], b: b.max[2] } };
  }
  throw new Error(`Expected a box, got ${describe(v)}.`);
}
