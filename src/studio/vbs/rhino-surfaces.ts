/**
 * Rhino's methods for surfaces, solids and meshes: making them, measuring them and changing
 * them.
 *
 * What a script makes from curves and points is an untrimmed surface, and can be measured at
 * once (EvaluateSurface, SurfaceNormal…).  Solids, and surfaces that have been trimmed, are
 * kept by OpenCascade: they are measured as wholes (area, volume, the nearest point).
 */
import {
  add,
  circle,
  closestParam,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  dot,
  edgeSurface,
  extrude,
  isoCurveU,
  isoCurveV,
  joinCurves,
  type NurbsCurve,
  type NurbsSurface,
  planeSurface,
  rebuildCurve,
  rebuildSurface,
  revolve,
  rotation,
  scale,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  transposeSurface,
  uniformKnots,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import {
  closestOnMesh,
  faceCount,
  isClosedMesh,
  meshArea,
  meshBoolean,
  meshVolume,
  nakedEdges,
  offsetMesh,
  rayMesh,
  splitDisjoint,
  type TriMesh,
  unifyNormals,
  vertexCount,
  vertexNormals,
  vertices,
} from '../../lib/nurbs/mesh';
import { type FacedMesh, facesAlone, facesJoined, facesOf, facesTogether, facesTurned } from '../../lib/nurbs/mesh-parts';
import { DEFAULT_MATERIAL, type ModelObject, make, refOf } from '../../lib/nurbs/model';
import {
  curveCurveIntersections,
  extendSurface,
  extrudeAlong,
  extrudeToPoint,
  fitPlane,
  flipSurface,
  fromPlane,
  gridSurface,
  loftExact,
  networkSurface,
  offsetSurface,
  type Plane,
  planeMatrix,
  pullCurve,
  subSurface,
  surfaceArea,
  surfaceBorder,
  surfaceClosest,
  surfaceCurvature,
} from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { sweepAlong, sweepBetween } from '../../lib/nurbs/sweeps';
import { gridThrough } from '../../lib/nurbs/through';
import { trianglesOf } from '../commands/kit';
import { type Ctx, group, len, type Method, NONE, rad } from './rhino';
import { channels } from './rhino-more';
import { isArr } from './values';

const out = (v: readonly number[]): number[] => [v[0] as number, v[1] as number, v[2] as number];
const putSrf = (c: Ctx, s: NurbsSurface): string => c.add1(make('surface', c.ui.layer(), { surface: s }));
const putSolid = (c: Ctx, b: OcShape): string => c.add1(make('brep', c.ui.layer(), { brep: b, material: DEFAULT_MATERIAL }));
const srfObj = (c: Ctx, v: unknown, what?: string): ModelObject & { surface: NurbsSurface } => {
  const o = c.obj(v, what);
  if (!o.surface) throw NONE;
  return o as ModelObject & { surface: NurbsSurface };
};
const curves = (c: Ctx, v: unknown, what: string, least: number): NurbsCurve[] => {
  const list = c
    .objs(v, what)
    .map((o) => o.curve)
    .filter((x): x is NurbsCurve => Boolean(x));
  if (list.length < least) throw NONE;
  return list;
};
/** Two numbers on a surface: given as an array, or one after the other. */
function uv(c: Ctx, s: NurbsSurface, a: unknown[], from: number): [number, number] {
  const pair = isArr(a[from]) ? (a[from] as unknown[]) : [a[from], a[from + 1]];
  const [u, v] = [c.num(pair[0], 'u'), c.num(pair[1], 'v')];
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
  if (u < u0 - 1e-9 || u > u1 + 1e-9 || v < v0 - 1e-9 || v > v1 + 1e-9) throw NONE;
  return [Math.max(u0, Math.min(u1, u)), Math.max(v0, Math.min(v1, v))];
}
const meshOf = (c: Ctx, v: unknown): ModelObject & { mesh: NonNullable<ModelObject['mesh']> } => {
  const o = c.obj(v);
  if (!o.mesh || o.kind !== 'mesh') throw NONE;
  return o as ModelObject & { mesh: NonNullable<ModelObject['mesh']> };
};
const tri = (o: ModelObject): TriMesh => trianglesOf(o);

/** What the solid modeller finds nearest a point on a solid or a trimmed surface. */
export interface Near {
  /** The point of its faces nearest the point. */
  readonly point: Vec3;
  readonly distance: number;
  /** The normal of the face there, out of a solid; null where the face has none (the pole of a sphere). */
  readonly normal: Vec3 | null;
  /** Whether the point is within a solid (on its faces counts). */
  readonly inside: boolean;
}
/** The point of a solid or trimmed surface nearest a point: exact, measured on the shape and not on its mesh. */
export const nearestOn = (o: ModelObject, p: Vec3): Promise<Near> => occt<Near>('nearest', { item: { brep: (o.brep as OcShape).brep }, point: [...p] });
/** The normal at such a point: the face's own, or the way from the point to it. */
function normalNear(near: Near, p: Vec3): Vec3 {
  if (near.normal) return near.normal;
  const away = sub(p, near.point);
  return len(away) > 1e-9 ? unit(near.inside ? scale(away, -1) : away) : [0, 0, 1];
}
const putMesh = (c: Ctx, m: FacedMesh, like?: ModelObject): string =>
  c.add1(
    make(
      'mesh',
      like?.layer ?? c.ui.layer(),
      {
        mesh: { positions: [...m.positions], indices: [...m.indices], ...(m.faces ? { faces: m.faces } : {}), ...(m.colours ? { colours: m.colours } : {}) },
        material: like?.material ?? DEFAULT_MATERIAL,
      },
      like?.name ?? '',
    ),
  );
const corner = (m: TriMesh, i: number): Vec3 => [m.positions[i * 3] as number, m.positions[i * 3 + 1] as number, m.positions[i * 3 + 2] as number];
/**
 * True for a mesh that closes in a volume.  One whose edges all meet in pairs does; so does one
 * that only looks open because an edge of one face runs along two of its neighbours (as cutting
 * meshes leaves them): its volume comes out the same reckoned from any point, which no open
 * mesh's does.
 */
function sealed(m: TriMesh): boolean {
  if (isClosedMesh(m)) return true;
  if (m.indices.length < 12) return false;
  const pts = vertices(m);
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k] as number))) as Vec3;
  const hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k] as number))) as Vec3;
  const size = Math.max(dist(lo, hi), 1e-9);
  const volume = (o: Vec3): number => {
    let six = 0;
    for (let i = 0; i + 2 < m.indices.length; i += 3)
      six += dot(sub(corner(m, m.indices[i] as number), o), cross(sub(corner(m, m.indices[i + 1] as number), o), sub(corner(m, m.indices[i + 2] as number), o)));
    return six / 6;
  };
  const [v1, v2] = [volume(sub(lo, [size, size, size])), volume(add(hi, [1.3 * size, 0.7 * size, 2.1 * size]))];
  return Math.abs(v1) > 1e-12 * size ** 3 && Math.abs(v1 - v2) <= 1e-9 * size ** 3;
}
/** The faces of a mesh as Rhino lists them: four corners each, the last two the same for a triangle. */
function faceList(o: ModelObject & { mesh: NonNullable<ModelObject['mesh']> }): number[][] {
  if (o.mesh.faces?.length) return o.mesh.faces.map((f) => (f.length === 3 ? [f[0] as number, f[1] as number, f[2] as number, f[2] as number] : [...f]));
  const faces: number[][] = [];
  for (let i = 0; i + 2 < o.mesh.indices.length; i += 3) faces.push([o.mesh.indices[i] as number, o.mesh.indices[i + 1] as number, o.mesh.indices[i + 2] as number, o.mesh.indices[i + 2] as number]);
  return faces;
}
/** A grid of points from a flat list, counted along u then v. */
function grid(c: Ctx, count: unknown, points: unknown): Vec3[][] {
  if (!isArr(count) || count.length !== 2) throw new Error('The count is an array of two numbers: how many points along u and along v.');
  const [nu, nv] = [c.int(count[0], 'The count along u'), c.int(count[1], 'The count along v')];
  const pts = c.pts(points);
  if (nu < 2 || nv < 2 || pts.length !== nu * nv) throw new Error(`${nu} by ${nv} points make ${nu * nv}; ${pts.length} are given.`);
  return Array.from({ length: nu }, (_, i) => pts.slice(i * nv, (i + 1) * nv));
}
const fullKnots = (knots: number[], count: number, degree: number): number[] => (knots.length === count + degree + 1 ? knots : [knots[0] as number, ...knots, knots[knots.length - 1] as number]);
/** A solid standing on a plane other than the ground. */
async function onPlane(shape: OcShape, pl: Plane): Promise<OcShape> {
  const m = planeMatrix(pl);
  return occt<OcShape>('transform', { brep: shape.brep, matrix: [...m] });
}
async function boolean(c: Ctx, kind: 'union' | 'difference' | 'intersection', first: ModelObject[], second: ModelObject[], remove: boolean): Promise<string[]> {
  const solids = (list: ModelObject[]) => list.filter((o) => o.brep);
  const [x, y] = [solids(first), solids(second)];
  if (!x.length || !y.length) throw NONE;
  const parts = await occt<OcShape[][]>('booleanSets', { kind, a: x.map((o) => (o.brep as OcShape).brep), b: y.map((o) => (o.brep as OcShape).brep) });
  const made = parts.flatMap((shapes, i) => shapes.map((shape) => make('brep', x[i]?.layer ?? '', { brep: shape, material: x[i]?.material ?? DEFAULT_MATERIAL }, x[i]?.name)));
  if (!made.length) throw NONE;
  const ids = c.add(made);
  if (remove) c.ui.remove([...x, ...y]);
  c.created = ids;
  return ids;
}
/**
 * A ray is first met with the mesh an object is drawn with, which is only near a curved face.
 * Here the point met is brought onto the surface or solid itself: the ray is cut with the plane
 * that touches the shape nearest the point, a few times over.  Flat faces are exact at once.
 */
async function onShape(o: ModelObject, d: Vec3, met: Vec3): Promise<{ point: Vec3; normal: Vec3 | null }> {
  if (o.kind === 'mesh' || (!o.surface && !o.brep)) return { point: met, normal: null };
  let at = met;
  let normal: Vec3 | null = null;
  for (let round = 0; round < 5; round++) {
    let near: { point: Vec3; normal: Vec3 | null };
    if (o.surface) {
      const [u, v] = surfaceClosest(o.surface, at);
      near = { point: surfacePoint(o.surface, u, v), normal: surfaceNormal(o.surface, u, v) };
    } else near = await nearestOn(o, at);
    normal = near.normal;
    if (!near.normal || dist(near.point, at) < 1e-10) break;
    const slope = dot(d, near.normal);
    // A ray that only grazes is left where the mesh put it.
    if (Math.abs(slope) < 1e-6) break;
    at = add(at, scale(d, dot(sub(near.point, at), near.normal) / slope));
  }
  return { point: at, normal };
}
/** The first point a ray meets on some objects, on the shapes themselves. */
async function firstMet(objects: readonly ModelObject[], meshes: readonly TriMesh[], from: Vec3, d: Vec3): Promise<{ point: Vec3; normal: Vec3 } | null> {
  let best: { point: Vec3; distance: number; face: number; index: number } | null = null;
  meshes.forEach((m, index) => {
    const hit = rayMesh(m, from, d);
    if (hit && (!best || hit.distance < best.distance)) best = { ...hit, index };
  });
  const found = best as { point: Vec3; distance: number; face: number; index: number } | null;
  if (!found) return null;
  const m = meshes[found.index] as TriMesh;
  const k = found.face * 3;
  const [a, b, e] = [corner(m, m.indices[k] as number), corner(m, m.indices[k + 1] as number), corner(m, m.indices[k + 2] as number)];
  const flat = unit(cross(sub(b, a), sub(e, a)));
  const exact = await onShape(objects[found.index] as ModelObject, d, found.point);
  return { point: exact.point, normal: exact.normal ?? flat };
}
/** Every point where a ray meets objects, bouncing off them as light does off a mirror. */
async function shoot(objects: readonly ModelObject[], from: Vec3, towards: Vec3, bounces: number): Promise<Vec3[]> {
  const meshes = objects.map(tri);
  const path: Vec3[] = [from];
  let [p, d] = [from, unit(towards)];
  for (let i = 0; i < bounces; i++) {
    // The ray starts a hair off what it has just left.
    const met = await firstMet(objects, meshes, add(p, scale(d, 1e-6)), d);
    if (!met) break;
    path.push(met.point);
    d = unit(sub(d, scale(met.normal, 2 * dot(d, met.normal))));
    p = met.point;
  }
  return path;
}

const SF = group('Surfaces and solids');
const ME = group('Meshes');

export const SURFACE_METHODS: readonly Method[] = [
  // ------------------------------------------------------------------ making
  SF.m('AddSrfPt', 'points', 'Adds a surface between three or four corners.', (c, a) => {
    const p = c.pts(a[0], 'The corners', 3);
    if (p.length > 4) throw NONE;
    // With three corners the last edge is drawn to a point.
    return putSrf(c, planeSurface(p[0] as Vec3, p[1] as Vec3, p[2] as Vec3, (p[3] ?? p[2]) as Vec3));
  }),
  SF.m('AddPlaneSurface', 'plane, u_dir, v_dir', 'Adds a flat rectangle in a plane, from its origin: so long along x, so long along y.', (c, a) => {
    const pl = c.plane(a[0]);
    const [w, h] = [c.num(a[1], 'The length along x'), c.num(a[2], 'The length along y')];
    if (Math.abs(w) < 1e-12 || Math.abs(h) < 1e-12) throw NONE;
    return putSrf(c, planeSurface(pl.o, fromPlane(pl, [w, 0, 0]), fromPlane(pl, [w, h, 0]), fromPlane(pl, [0, h, 0])));
  }),
  SF.m(
    'AddSrfPtGrid',
    'count, points [, degree [, closed]]',
    'Adds a surface that passes through a grid of points (told row by row: along u, then v). Two True or False close it along u and along v with no kink.',
    (c, a) => {
      const g = grid(c, a[0], a[1]);
      const d = isArr(a[2]) ? [c.int(a[2][0], 'The degree', 3), c.int(a[2][1], 'The degree', 3)] : [3, 3];
      const round = isArr(a[3]) ? [c.bool(a[3][0], false), c.bool(a[3][1], false)] : [false, false];
      const [nu, nv] = [g.length, (g[0] as Vec3[]).length];
      if ((round[0] && nu < 3) || (round[1] && nv < 3)) throw NONE;
      if (round[0] || round[1]) return putSrf(c, gridThrough(g, d as [number, number], round as [boolean, boolean]));
      return putSrf(c, gridSurface(g, Math.min(d[0] as number, nu - 1), Math.min(d[1] as number, nv - 1)));
    },
  ),
  SF.m('AddSrfControlPtGrid', 'count, points [, degree]', 'Adds a surface drawn by a grid of control points (told row by row: along u, then v).', (c, a) => {
    const g = grid(c, a[0], a[1]);
    const d = isArr(a[2]) ? [c.int(a[2][0], 'The degree', 3), c.int(a[2][1], 'The degree', 3)] : [3, 3];
    const [du, dv] = [Math.max(1, Math.min(d[0] as number, g.length - 1)), Math.max(1, Math.min(d[1] as number, (g[0] as Vec3[]).length - 1))];
    return putSrf(c, { degreeU: du, degreeV: dv, knotsU: uniformKnots(g.length, du), knotsV: uniformKnots((g[0] as Vec3[]).length, dv), points: g, weights: g.map((row) => row.map(() => 1)) });
  }),
  SF.m('AddNurbsSurface', 'point_count, points, knots_u, knots_v, degree [, weights]', 'Adds a NURBS surface from its control points, knots, degrees and weights.', (c, a) => {
    const g = grid(c, a[0], a[1]);
    if (!isArr(a[2]) || !isArr(a[3]) || !isArr(a[4]) || a[4].length !== 2) throw new Error('The knots along u and v are arrays of numbers, and the degree an array of two.');
    const [du, dv] = [c.int(a[4][0], 'The degree along u'), c.int(a[4][1], 'The degree along v')];
    const [nu, nv] = [g.length, (g[0] as Vec3[]).length];
    if (du < 1 || dv < 1 || du >= nu || dv >= nv) throw NONE;
    const knots = (v: unknown[], n: number, d: number, what: string) => {
      const k = v.map((x, i) => c.num(x, `${what} ${i}`));
      if (k.length !== n + d - 1 && k.length !== n + d + 1) throw new Error(`${n} points of degree ${d} take ${n + d - 1} knots; ${k.length} are given for ${what}.`);
      return fullKnots(k, n, d);
    };
    const flat = c.given(a[5]) ? (a[5] as unknown[]).map((w, i) => c.num(w, `Weight ${i}`)) : null;
    if (flat && flat.length !== nu * nv) throw new Error('There must be one weight for each point.');
    const weights = g.map((row, i) => row.map((_, j) => (flat ? (flat[i * nv + j] as number) : 1)));
    return putSrf(c, { degreeU: du, degreeV: dv, knotsU: knots(a[2], nu, du, 'the knots along u'), knotsV: knots(a[3], nv, dv, 'the knots along v'), points: g, weights });
  }),
  SF.m(
    'AddLoftSrf',
    'object_ids [, start [, end [, loft_type [, simplify_method [, value [, closed]]]]]]',
    'Adds a surface through curves, one after another: passing through them (loft type 0), pulled by them (1), straight between them (2), or keeping closer to them (3); from a point and to a point when these are given. The curves can first be rebuilt with a number of points (1); with True for the last it goes on from the last curve to the first.',
    (c, a) => {
      let list = curves(c, a[0], 'The curves', 1);
      if (c.int(a[4], 'The method', 0) === 1) list = list.map((k) => rebuildCurve(k, Math.max(4, c.int(a[5], 'The number of points', 10)), 3));
      const tip = (v: unknown): NurbsCurve => {
        const p = c.pt(v);
        const like = list[0] as NurbsCurve;
        return { ...like, points: like.points.map(() => p) };
      };
      if (c.given(a[1])) list = [tip(a[1]), ...list];
      if (c.given(a[2])) list = [...list, tip(a[2])];
      const closed = c.bool(a[6], false) && list.length > 2;
      if (list.length < 2) throw NONE;
      const style = (['Normal', 'Loose', 'Straight', 'Tight'] as const)[c.int(a[3], 'The loft type', 0)];
      if (!style) throw NONE;
      return [putSrf(c, loftExact(list, style, closed))];
    },
  ),
  SF.m('AddRevSrf', 'curve_id, axis [, start_angle [, end_angle]]', 'Adds the surface a curve sweeps when turned about an axis (a line, as its two ends), between two angles in degrees.', (c, a) => {
    const profile = c.curve(a[0]);
    if (!isArr(a[1]) || a[1].length !== 2) throw new Error('The axis is a line: an array of its two ends.');
    const [p, q] = [c.pt(a[1][0], 'The start of the axis'), c.pt(a[1][1], 'The end of the axis')];
    const [from, to] = [c.num(a[2], 'The start angle', 0), c.num(a[3], 'The end angle', 360)];
    if (dist(p, q) < 1e-12 || Math.abs(to - from) < 1e-9 || Math.abs(to - from) > 360 + 1e-9) throw NONE;
    const start = Math.abs(from) < 1e-12 ? profile : transformCurve(profile, rotation(p, sub(q, p), rad(from)));
    return putSrf(c, revolve(start, p, sub(q, p), rad(to - from)));
  }),
  SF.m('AddSweep1', 'rail, shapes [, closed]', 'Adds the surface shape curves sweep along a rail, from each to the next.', (c, a) => {
    return [putSrf(c, sweepAlong(c.curve(a[0], 'The rail'), curves(c, a[1], 'The shape curves', 1)))];
  }),
  SF.m('AddSweep2', 'rails, shapes [, closed]', 'Adds the surface shape curves sweep along two rails, from each to the next.', (c, a) => {
    const rails = curves(c, a[0], 'The rails', 2);
    if (rails.length !== 2) throw new Error('two rails are needed.');
    return [putSrf(c, sweepBetween(rails[0] as NurbsCurve, rails[1] as NurbsCurve, curves(c, a[1], 'The shape curves', 1)))];
  }),
  SF.m('AddEdgeSrf', 'curve_ids', 'Adds a surface between two, three or four curves that are its edges.', (c, a) => {
    const edges = curves(c, a[0], 'The curves', 2);
    if (edges.length > 4) throw NONE;
    return putSrf(c, edgeSurface(edges));
  }),
  SF.m(
    'AddNetworkSrf',
    'curves [, continuity [, edge_tolerance [, interior_tolerance [, angle_tolerance]]]]',
    'Adds a surface through a net of curves: some one way, the others across them. It passes through all of them exactly, so continuity and tolerances change nothing.',
    (c, a) => {
      const all = curves(c, a[0], 'The curves', 4);
      // Those that cross the first curve run the other way; the rest run its way.
      const first = all[0] as NurbsCurve;
      const across = all.filter((x) => x !== first && curveCurveIntersections(first, x, c.tolerance() * 10).length > 0);
      const along = all.filter((x) => !across.includes(x));
      if (along.length < 2 || across.length < 2) throw NONE;
      return putSrf(c, networkSurface(along, across));
    },
  ),
  SF.m('ExtrudeCurveStraight', 'curve_id, start_point, end_point', 'Adds the surface a curve sweeps when moved straight from one point to another.', (c, a) => {
    const d = sub(c.pt(a[2], 'The end'), c.pt(a[1], 'The start'));
    if (len(d) < 1e-12) throw NONE;
    return putSrf(c, extrude(c.curve(a[0]), d));
  }),
  SF.m('ExtrudeCurve', 'curve_id, path_id', 'Adds the surface a curve sweeps when moved along a path curve.', (c, a) => putSrf(c, extrudeAlong(c.curve(a[0]), c.curve(a[1], 'The path')))),
  SF.m('ExtrudeCurvePoint', 'curve_id, point', 'Adds the surface between a curve and a point: a cone of sorts.', (c, a) => putSrf(c, extrudeToPoint(c.curve(a[0]), c.pt(a[1])))),
  SF.w(
    'OffsetSurface',
    'surface_id, distance [, tolerance [, both_sides [, create_solid]]]',
    'Adds a surface or polysurface a distance off another: on both sides with True, and with True for the last the gap between is filled into a solid.',
    async (c, a) => {
      const o = c.obj(a[0]);
      if (!o.surface && !o.brep) throw NONE;
      const d = c.num(a[1], 'The distance');
      if (Math.abs(d) < 1e-12) throw NONE;
      const solid = c.bool(a[4], false);
      const ids: string[] = [];
      for (const by of c.bool(a[3], false) ? [d, -d] : [d])
        if (o.surface && !solid) ids.push(putSrf(c, offsetSurface(o.surface, by)));
        else ids.push(c.add1(make('brep', o.layer, { brep: await occt<OcShape>('offsetShape', { item: refOf(o), distance: by, solid }), material: o.material ?? DEFAULT_MATERIAL })));
      c.created = ids;
      return ids.length > 1 ? ids : ids[0];
    },
  ),
  SF.m('ExtractIsoCurve', 'surface_id, parameter, direction', 'Adds the curves of a surface through a point of it: direction 0 along u, 1 along v, 2 both.', (c, a) => {
    const s = c.surface(a[0]);
    const [u, v] = uv(c, s, [a[1]], 0);
    const which = c.int(a[2], 'The direction');
    const made: NurbsCurve[] = [];
    if (which === 0 || which === 2) made.push(isoCurveU(s, v));
    if (which === 1 || which === 2) made.push(isoCurveV(s, u));
    if (!made.length) throw NONE;
    return c.add(made.map((crv) => make('curve', c.ui.layer(), { curve: crv })));
  }),
  SF.w('DuplicateSurfaceBorder', 'surface_id [, type]', 'Adds the border of a surface or open polysurface as curves: all of it (0), the outer edge (1) or those of holes (2).', async (c, a) => {
    const o = c.obj(a[0]);
    const which = c.int(a[1], 'The type', 0);
    let rims: NurbsCurve[];
    if (o.surface)
      rims = joinCurves(
        surfaceBorder(o.surface).filter(
          (e) => dist(curvePoint(e, e.knots[0] as number), curvePoint(e, e.knots[e.knots.length - 1] as number)) > 1e-9 || e.points.some((p) => dist(p, e.points[0] as Vec3) > 1e-9),
        ),
        c.tolerance(),
      );
    else if (o.brep) rims = joinCurves(await occt<NurbsCurve[]>('borders', { brep: o.brep.brep }), c.tolerance());
    else throw NONE;
    // The longest way round is the outer edge; the others are holes.
    const longest = rims.reduce((m, k) => Math.max(m, curveLength(k)), 0);
    const kept = which === 0 || (o.brep && (o.brep.faces ?? 0) > 1) ? rims : rims.filter((k) => curveLength(k) >= longest - 1e-9 === (which === 1));
    if (!kept.length) throw NONE;
    return c.add(kept.map((crv) => make('curve', c.ui.layer(), { curve: crv })));
  }),
  SF.m('PullCurve', 'surface, curve [, delete_input]', 'Adds a curve pulled onto a surface: each point of it brought to the nearest point of the surface.', (c, a) => {
    const o = c.obj(a[1], 'The curve');
    if (!o.curve) throw NONE;
    const made = [c.add1(make('curve', o.layer, { curve: pullCurve(o.curve, c.surface(a[0])) }, o.name))];
    if (c.bool(a[2], false)) c.ui.remove([o]);
    return made;
  }),
  SF.w('AddBox', 'corners', 'Adds a box from its eight corners: the bottom four, going round, then the top four.', async (c, a) => {
    const p = c.pts(a[0], 'The corners', 8);
    const [x, y, z] = [sub(p[1] as Vec3, p[0] as Vec3), sub(p[3] as Vec3, p[0] as Vec3), sub(p[4] as Vec3, p[0] as Vec3)];
    if (len(x) < 1e-12 || len(y) < 1e-12 || len(z) < 1e-12 || Math.abs(dot(unit(cross(x, y)), unit(z))) < 1e-9) throw NONE;
    const up = dot(cross(x, y), z) > 0;
    // Built square on the ground, then laid on the plane of its first three corners.
    const box = await occt<OcShape>('box', { min: [0, 0, up ? 0 : -len(z)], max: [len(x), len(y), up ? len(z) : 0] });
    return putSolid(c, await onPlane(box, { o: p[0] as Vec3, x: unit(x), y: unit(sub(y, scale(unit(x), dot(y, unit(x))))), z: unit(cross(x, y)) }));
  }),
  SF.w('AddSphere', 'center_or_plane, radius', 'Adds a sphere.', async (c, a) => {
    const r = c.num(a[1], 'The radius');
    if (r <= 0) throw NONE;
    return putSolid(c, await occt<OcShape>('sphere', { center: c.plane(a[0], 'The centre').o, radius: r }));
  }),
  SF.w('AddCylinder', 'base, height, radius [, cap]', 'Adds a cylinder standing on a point or plane; with False, only its wall.', async (c, a) => {
    const pl = c.plane(a[0], 'The base');
    const [h, r] = [c.num(a[1], 'The height'), c.num(a[2], 'The radius')];
    if (Math.abs(h) < 1e-12 || r <= 0) throw NONE;
    if (!c.bool(a[3], true)) return putSrf(c, extrude(circle(pl.o, pl.z, r), scale(pl.z, h)));
    return putSolid(c, await occt<OcShape>('cylinder', { base: h > 0 ? pl.o : add(pl.o, scale(pl.z, h)), axis: pl.z, radius: r, height: Math.abs(h) }));
  }),
  SF.w('AddCone', 'base, height, radius [, cap]', 'Adds a cone with its tip at a point (or a plane’s origin), opening along z to a circle of the radius at the height.', async (c, a) => {
    const pl = c.plane(a[0], 'The base');
    const [h, r] = [c.num(a[1], 'The height'), c.num(a[2], 'The radius')];
    if (Math.abs(h) < 1e-12 || r <= 0) throw NONE;
    const centre = add(pl.o, scale(pl.z, h));
    if (!c.bool(a[3], true)) return putSrf(c, extrudeToPoint(circle(centre, pl.z, r), pl.o));
    return putSolid(c, await occt<OcShape>('cone', { base: centre, axis: scale(pl.z, -Math.sign(h)), radius: r, topRadius: 0, height: Math.abs(h) }));
  }),
  SF.w('AddTorus', 'base, major_radius, minor_radius [, direction]', 'Adds a torus about a point or plane: the radius of the ring, and of its tube.', async (c, a) => {
    const base = c.plane(a[0], 'The base');
    const [major, minor] = [c.num(a[1], 'The radius of the ring'), c.num(a[2], 'The radius of the tube')];
    if (major <= 0 || minor <= 0 || minor >= major) throw NONE;
    const torus = await occt<OcShape>('torus', { center: [0, 0, 0], major, minor });
    const z = c.given(a[3]) ? unit(sub(c.pt(a[3], 'The direction'), base.o)) : base.z;
    const helper: Vec3 = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const x = c.given(a[3]) ? unit(cross(helper, z)) : base.x;
    return putSolid(c, await onPlane(torus, { o: base.o, x, y: unit(cross(z, x)), z }));
  }),
  SF.w('BooleanUnion', 'input [, delete_input]', 'Joins solids into one; the solids joined are deleted unless False is given.', async (c, a) => {
    const list = c.objs(a[0]).filter((o) => o.brep);
    if (list.length < 2) throw NONE;
    return boolean(c, 'union', [list[0] as ModelObject], list.slice(1), c.bool(a[1], true));
  }),
  SF.w('BooleanDifference', 'input0, input1 [, delete_input]', 'Cuts the second solids out of the first; the solids used are deleted unless False is given.', async (c, a) =>
    boolean(c, 'difference', c.objs(a[0]), c.objs(a[1]), c.bool(a[2], true)),
  ),
  SF.w('BooleanIntersection', 'input0, input1 [, delete_input]', 'Keeps what the first and second solids share; the solids used are deleted unless False is given.', async (c, a) =>
    boolean(c, 'intersection', c.objs(a[0]), c.objs(a[1]), c.bool(a[2], true)),
  ),
  SF.w('CapPlanarHoles', 'surface_id', 'Closes the flat openings of a surface or polysurface, making it a solid where that can be done.', async (c, a) => {
    const o = c.obj(a[0]);
    const ref = refOf(o);
    if (!ref || 'curve' in ref) throw NONE;
    const shape = 'brep' in ref ? ref.brep : (await occt<OcShape>('fromSurfaces', { surfaces: [ref.surface], solid: false })).brep;
    let capped: OcShape | undefined;
    try {
      capped = (await occt<{ shapes: OcShape[] }>('cap', { brep: shape, tolerance: c.tolerance() })).shapes[0];
    } catch {
      // No open edges, or none that is flat: nothing was capped.
      return false;
    }
    if (!capped) return false;
    c.put(o, { ...o, kind: 'brep', brep: capped, surface: undefined, material: o.material ?? DEFAULT_MATERIAL });
    return true;
  }),
  SF.w('AddPlanarSrf', 'object_ids', 'Adds flat surfaces inside closed flat curves.', async (c, a) => {
    const made = await c.command(
      `PlanarSrf ${c
        .objs(a[0])
        .map((o) => o.id)
        .join(' ')} Enter`,
    );
    if (!made.length) throw NONE;
    return made.map((o) => o.id);
  }),
  SF.w(
    'AddPipe',
    'curve_id, parameters, radii [, blend_type [, cap [, fit]]]',
    'Adds a pipe along a curve with a radius at each of the parameters given (between 0 at its start and 1 at its end, or in the curve’s own domain). It holds near each and changes between them (blend 0), or goes evenly from one to the next (1); its ends are left open (cap 0), flat (1) or round (2). It is always made as few surfaces as can be, so the last changes nothing.',
    async (c, a) => {
      const o = c.obj(a[0]);
      if (!o.curve) throw NONE;
      const list = (v: unknown, what: string): number[] => (isArr(v) ? v : [v]).map((r) => c.num(r, what));
      const [ts, radii] = [list(a[1], 'The parameter'), list(a[2], 'The radius')];
      if (ts.length !== radii.length || radii.some((r) => r <= 0)) throw NONE;
      const [t0, t1] = curveDomain(o.curve);
      const whole = curveLength(o.curve);
      // Parameters past 1 are the curve's own.
      const own = ts.some((t) => t > 1 + 1e-9 || t < -1e-9);
      const places = ts
        .map((t, i): [number, number] => {
          const u = Math.min(t1, Math.max(t0, own ? t : t0 + (t1 - t0) * t));
          return [curveLength(o.curve as NurbsCurve, t0, u) / whole, radii[i] as number];
        })
        .sort((x, y) => x[0] - y[0]);
      const cap = c.int(a[4], 'The cap', 0);
      const [first, last] = [places[0] as [number, number], places[places.length - 1] as [number, number]];
      const shape = await occt<OcShape>('pipe', {
        curve: o.curve,
        radius: first[1],
        radius2: last[1],
        between: places,
        ...(c.int(a[3], 'The blend', 0) === 0 ? { local: true } : {}),
        ...(cap > 0 ? { cap: true } : {}),
        ...(cap === 2 ? { round: true } : {}),
      });
      return c.add([make('brep', c.ui.layer(), { brep: shape, material: DEFAULT_MATERIAL })]);
    },
  ),
  SF.w(
    'JoinSurfaces',
    'object_ids [, delete_input [, return_all]]',
    'Joins surfaces and polysurfaces that meet along edges into one polysurface. Where they do not all meet the answer is Null, unless True is given for the last: then whatever joined is added, and the answer is an array.',
    async (c, a) => {
      const list = c.objs(a[0]).filter((o) => o.brep || o.surface);
      if (list.length < 2) throw NONE;
      const refs = list.map((o) => refOf(o)).filter(Boolean);
      const joined = await occt<{ shape: OcShape }[]>('join', { items: refs, tolerance: c.tolerance() });
      const every = c.bool(a[2], false);
      // Surfaces that do not all meet along edges are left as they are.
      if (joined.length !== 1 && (!every || joined.length >= list.length)) throw NONE;
      const first = list[0] as ModelObject;
      const ids = c.add(joined.map((j) => make('brep', first.layer, { brep: j.shape, material: first.material ?? DEFAULT_MATERIAL }, first.name)));
      if (c.bool(a[1], false)) c.ui.remove(list);
      c.created = ids;
      return every ? ids : (ids[0] as string);
    },
  ),
  SF.w('ExplodePolysurfaces', 'object_ids [, delete_input]', 'Parts polysurfaces into their faces; with True, the polysurfaces parted are deleted.', async (c, a) => {
    const made: string[] = [];
    const parted: ModelObject[] = [];
    for (const o of c.objs(a[0])) {
      if (!o.brep || (o.brep.faces ?? 2) < 2) continue;
      const faces = await occt<OcShape[]>('explode', { brep: o.brep.brep });
      made.push(...c.add(faces.map((f) => make('brep', o.layer, { brep: f, material: o.material ?? DEFAULT_MATERIAL }, o.name))));
      parted.push(o);
    }
    if (!made.length) throw NONE;
    if (c.bool(a[1], false)) c.ui.remove(parted);
    c.created = made;
    return made;
  }),

  // --------------------------------------------------------------- measuring
  SF.m('IsSurface', 'object_id', 'True for a surface: untrimmed, or a trimmed one of a single face.', (c, a) => {
    const o = c.obj(a[0]);
    return Boolean(o.surface) || o.brep?.faces === 1;
  }),
  SF.m('IsPolysurface', 'object_id', 'True for a polysurface: more faces than one, joined.', (c, a) => {
    const o = c.obj(a[0]);
    return Boolean(o.brep) && o.brep?.faces !== 1;
  }),
  SF.m('IsPolysurfaceClosed', 'object_id', 'True for a polysurface that closes in a volume: a solid.', (c, a) => Boolean(c.obj(a[0]).brep?.solid)),
  SF.m('IsBrep', 'object_id', 'True for a surface or polysurface.', (c, a) => {
    const o = c.obj(a[0]);
    return Boolean(o.surface || o.brep);
  }),
  SF.m('IsSurfaceTrimmed', 'surface_id', 'True for a surface that has been cut by curves. The single skin of a round solid, such as a sphere, is not.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.surface && !o.brep) throw NONE;
    return Boolean(o.brep) && !(o.brep?.faces === 1 && o.brep.solid);
  }),
  SF.m('IsSurfaceClosed', 'surface_id, direction', 'True for a surface that closes on itself along u (0) or v (1).', (c, a) => {
    const s = c.surface(a[0]);
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
    // Its two ends, looked at in eleven places.
    return Array.from({ length: 11 }, (_, i) => i / 10).every((t) =>
      c.int(a[1], 'The direction') === 0
        ? dist(surfacePoint(s, u0, v0 + (v1 - v0) * t), surfacePoint(s, u1, v0 + (v1 - v0) * t)) <= c.tolerance()
        : dist(surfacePoint(s, u0 + (u1 - u0) * t, v0), surfacePoint(s, u0 + (u1 - u0) * t, v1)) <= c.tolerance(),
    );
  }),
  SF.m('IsSurfacePlanar', 'surface_id [, tolerance]', 'True for a surface that is flat.', (c, a) => {
    const pts = c.surface(a[0]).points.flat();
    const pl = fitPlane(pts);
    const tol = c.num(a[1], 'The tolerance', c.tolerance());
    return !pl || pts.every((p) => Math.abs(dot(sub(p, pl.o), pl.z)) <= tol);
  }),
  SF.m('IsSurfaceRational', 'surface_id', 'True for a surface whose control points do not all weigh the same.', (c, a) => {
    const w = c.surface(a[0]).weights.flat();
    return w.some((x) => Math.abs(x - (w[0] as number)) > 1e-12);
  }),
  SF.m('IsSurfaceSingular', 'surface_id, direction', 'True for a surface one of whose edges is drawn to a point: 0 south, 1 east, 2 north, 3 west.', (c, a) => {
    const s = c.surface(a[0]);
    const g = s.points;
    const edge = [g.map((row) => row[0] as Vec3), g[g.length - 1] as readonly Vec3[], g.map((row) => row[row.length - 1] as Vec3), g[0] as readonly Vec3[]][c.int(a[1], 'The edge')];
    if (!edge) throw NONE;
    return edge.every((p) => dist(p, edge[0] as Vec3) <= 1e-9);
  }),
  SF.w('IsPointOnSurface', 'object_id, point', 'True for a point that lies on a surface or on the faces of a solid, within the tolerance of the model.', async (c, a) => {
    const o = c.obj(a[0]);
    const p = c.pt(a[1]);
    if (o.surface) {
      const [u, v] = surfaceClosest(o.surface, p);
      return dist(surfacePoint(o.surface, u, v), p) <= c.tolerance();
    }
    if (!o.brep) throw NONE;
    return (await nearestOn(o, p)).distance <= c.tolerance();
  }),
  SF.w(
    'IsPointInSurface',
    'object_id, point [, strictly_in [, tolerance]]',
    'True for a point inside a solid. A point on its faces counts as inside, unless strictly_in is True: then it must be inside by more than the tolerance.',
    async (c, a) => {
      const o = c.obj(a[0]);
      if (!o.brep?.solid) throw NONE;
      const near = await nearestOn(o, c.pt(a[1]));
      const tolerance = c.given(a[3]) ? Math.abs(c.num(a[3], 'The tolerance')) : c.tolerance();
      if (near.distance <= tolerance) return !c.bool(a[2], false);
      return near.inside;
    },
  ),
  SF.m('SurfaceDomain', 'surface_id, direction', 'The parameters a surface runs between along u (0) or v (1).', (c, a) => {
    const s = c.surface(a[0]);
    const d = c.int(a[1], 'The direction');
    if (d !== 0 && d !== 1) throw NONE;
    return [...(d === 0 ? surfaceDomainU(s) : surfaceDomainV(s))];
  }),
  SF.m('SurfaceDegree', 'surface_id [, direction]', 'The degree of a surface along u (0) or v (1); both without a direction (or with 2).', (c, a) => {
    const s = c.surface(a[0]);
    const d = c.int(a[1], 'The direction', 2);
    return d === 0 ? s.degreeU : d === 1 ? s.degreeV : [s.degreeU, s.degreeV];
  }),
  SF.m('SurfacePointCount', 'surface_id', 'How many control points a surface has along u and along v.', (c, a) => {
    const s = c.surface(a[0]);
    return [s.points.length, (s.points[0] as readonly Vec3[]).length];
  }),
  SF.m(
    'SurfacePoints',
    'surface_id [, return_all]',
    'The control points of a surface, row by row: along u, then v. With False, those that come twice on a surface that closes on itself are given once.',
    (c, a) => {
      const s = c.surface(a[0]);
      if (c.bool(a[1], true)) return s.points.flat().map(out);
      const again = (g: NurbsSurface): number => {
        const [n, p] = [g.points.length, g.degreeU];
        const alike = (i: number, j: number) => (g.points[i] as readonly Vec3[]).every((x, k) => dist(x, (g.points[j] as readonly Vec3[])[k] as Vec3) < 1e-9);
        if (n > p + 1 && Array.from({ length: p }, (_, k) => alike(k, n - p + k)).every(Boolean)) return p;
        return n > 1 && alike(0, n - 1) ? 1 : 0;
      };
      const [du, dv] = [again(s), again(transposeSurface(s))];
      return s.points
        .slice(0, s.points.length - du)
        .flatMap((row) => row.slice(0, row.length - dv))
        .map(out);
    },
  ),
  SF.m('SurfaceWeights', 'object_id', 'The weights of a surface’s control points, row by row.', (c, a) => c.surface(a[0]).weights.flat()),
  SF.m('SurfaceKnotCount', 'surface_id', 'How many knots a surface has along u and along v, as Rhino counts them (one fewer at each end).', (c, a) => {
    const s = c.surface(a[0]);
    return [s.knotsU.length - 2, s.knotsV.length - 2];
  }),
  SF.m('SurfaceKnots', 'surface_id', 'The knots of a surface along u and along v, as Rhino lists them (one fewer at each end).', (c, a) => {
    const s = c.surface(a[0]);
    return [s.knotsU.slice(1, -1), s.knotsV.slice(1, -1)];
  }),
  SF.m('EvaluateSurface', 'surface_id, u, v', 'The point of a surface at two parameters (given one after the other, or as an array).', (c, a) => {
    const s = c.surface(a[0]);
    const [u, v] = uv(c, s, a, 1);
    return out(surfacePoint(s, u, v));
  }),
  SF.m('SurfaceNormal', 'surface_id, uv_parameter', 'The direction square to a surface at two parameters.', (c, a) => {
    const s = c.surface(a[0]);
    const [u, v] = uv(c, s, a, 1);
    return out(surfaceNormal(s, u, v));
  }),
  SF.m('SurfaceFrame', 'surface_id, uv_parameter', 'The plane that touches a surface at two parameters: its x axis along u, its z axis square to the surface.', (c, a) => {
    const s = c.surface(a[0]);
    const [u, v] = uv(c, s, a, 1);
    const [p, du] = surfaceDerivs(s, u, v);
    const n = surfaceNormal(s, u, v);
    if (len(du) < 1e-12) throw NONE;
    const x = unit(du);
    return c.planeOut({ o: p, x, y: unit(cross(n, x)), z: n });
  }),
  SF.m(
    'SurfaceCurvature',
    'surface_id, parameter',
    'How a surface bends at two parameters: the point, the normal, the greatest curvature and its direction, the least and its direction, then the Gaussian and the mean curvature.',
    (c, a) => {
      const s = c.surface(a[0]);
      const [u, v] = uv(c, s, a, 1);
      const k = surfaceCurvature(s, u, v);
      return [out(k.point), out(k.normal), k.k1, out(k.d1), k.k2, out(k.d2), k.gauss, k.mean];
    },
  ),
  SF.m('SurfaceClosestPoint', 'surface_id, test_point', 'The two parameters of the point of a surface nearest a point.', (c, a) => [...surfaceClosest(c.surface(a[0]), c.pt(a[1], 'The test point'))]),
  SF.w('BrepClosestPoint', 'object_id, point', 'The point of a surface or polysurface nearest a point, with (for an untrimmed surface) its two parameters, and the normal there.', async (c, a) => {
    const o = c.obj(a[0]);
    const p = c.pt(a[1]);
    if (o.surface) {
      const [u, v] = surfaceClosest(o.surface, p);
      return [out(surfacePoint(o.surface, u, v)), [u, v], [3, 0], out(surfaceNormal(o.surface, u, v))];
    }
    if (!o.brep) throw NONE;
    const near = await nearestOn(o, p);
    return [out(near.point), [0, 0], [3, 0], out(normalNear(near, p))];
  }),
  SF.m('SurfaceParameter', 'surface_id, parameter', 'The parameters of a surface for two numbers from 0 to 1.', (c, a) => {
    const s = c.surface(a[0]);
    if (!isArr(a[1]) || a[1].length < 2) throw new Error('The parameter is an array of two numbers.');
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
    return [u0 + (u1 - u0) * c.num(a[1][0], 'u'), v0 + (v1 - v0) * c.num(a[1][1], 'v')];
  }),
  SF.m('SurfaceNormalizedParameter', 'surface_id, parameter', 'Two parameters of a surface as numbers from 0 to 1.', (c, a) => {
    const s = c.surface(a[0]);
    if (!isArr(a[1]) || a[1].length < 2) throw new Error('The parameter is an array of two numbers.');
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
    return [(c.num(a[1][0], 'u') - u0) / (u1 - u0), (c.num(a[1][1], 'v') - v0) / (v1 - v0)];
  }),
  SF.m('SurfaceArea', 'object_id', 'The area of a surface or polysurface, and how far off that may be.', (c, a) => {
    const o = c.obj(a[0]);
    const area = o.surface ? surfaceArea(o.surface).area : o.brep?.area;
    if (area === undefined) throw NONE;
    return [area, area * 1e-6];
  }),
  SF.m('SurfaceVolume', 'object_id', 'The volume of a solid, and how far off that may be.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.brep?.solid) throw NONE;
    return [o.brep.volume, o.brep.volume * 1e-6];
  }),
  SF.w('SurfaceAreaCentroid', 'object_id', 'The centre of the area of a surface or polysurface, and how far off that may be.', async (c, a) => {
    const o = c.obj(a[0]);
    if (o.surface) return [out(surfaceArea(o.surface).centroid), [0, 0, 0]];
    const ref = refOf(o);
    if (!o.brep || !ref) throw NONE;
    const found = await occt<{ areaCentre: Vec3 | null }>('properties', { item: ref });
    if (!found.areaCentre) throw NONE;
    return [out(found.areaCentre), [0, 0, 0]];
  }),
  SF.w('SurfaceVolumeCentroid', 'object_id', 'The centre of the volume of a solid, and how far off that may be.', async (c, a) => {
    const o = c.obj(a[0]);
    const ref = refOf(o);
    if (!o.brep?.solid || !ref) throw NONE;
    const found = await occt<{ volumeCentre: Vec3 | null }>('properties', { item: ref });
    if (!found.volumeCentre) throw NONE;
    return [out(found.volumeCentre), [0, 0, 0]];
  }),
  SF.w(
    'ShootRay',
    'surface_ids, start_point, direction [, reflections]',
    'The points a ray meets on surfaces and solids, bouncing off them as light does off a mirror: the start, then each point met.',
    async (c, a) => {
      const path = await shoot(c.objs(a[0]), c.pt(a[1], 'The start'), c.pt(a[2], 'The direction'), Math.max(1, c.int(a[3], 'The number of reflections', 10)));
      if (path.length < 2) throw NONE;
      return path.map(out);
    },
  ),
  SF.w('ProjectPointToSurface', 'points, surface_ids, direction', 'The points where points, moved along a direction (either way), first meet surfaces and solids.', async (c, a) => {
    const list = c.objs(a[1]);
    const d = unit(c.pt(a[2], 'The direction'));
    const meshes = list.map(tri);
    const found: number[][] = [];
    for (const p of isArr(a[0]) && !isArr(a[0][0]) ? [c.pt(a[0])] : c.pts(a[0]))
      for (let i = 0; i < list.length; i++)
        for (const way of [d, scale(d, -1)]) {
          const met = await firstMet([list[i] as ModelObject], [meshes[i] as TriMesh], p, way);
          if (met) found.push(out(met.point));
        }
    if (!found.length) throw NONE;
    return found;
  }),
  SF.w('PullPoints', 'object_id, points', 'Points brought to the nearest points of a surface, solid or mesh.', async (c, a) => {
    const o = c.obj(a[0]);
    const pts = c.pts(a[1]);
    if (o.surface) {
      const s = o.surface;
      return pts.map((p) => out(surfacePoint(s, ...surfaceClosest(s, p))));
    }
    if (o.brep) {
      const pulled: number[][] = [];
      for (const p of pts) pulled.push(out((await nearestOn(o, p)).point));
      return pulled;
    }
    const m = tri(o);
    return pts.map((p) => out(closestOnMesh(m, p).point));
  }),
  SF.w('PointClosestObject', 'point, object_ids', 'Which of some objects comes nearest a point: its id, and the point of it.', async (c, a) => {
    const p = c.pt(a[0]);
    let best: [string, Vec3, number] | null = null;
    for (const o of c.objs(a[1])) {
      let q: Vec3 | null = null;
      if (o.point) q = o.point;
      else if (o.curve) q = curvePoint(o.curve, closestParam(o.curve, p));
      else if (o.surface) q = surfacePoint(o.surface, ...surfaceClosest(o.surface, p));
      else if (o.brep) q = (await nearestOn(o, p)).point;
      else if (o.mesh) q = closestOnMesh(tri(o), p).point;
      if (q && (!best || dist(p, q) < best[2])) best = [o.id, q, dist(p, q)];
    }
    if (!best) throw NONE;
    return [best[0], out(best[1])];
  }),

  // ---------------------------------------------------------------- changing
  SF.m(
    'FlipSurface',
    'surface_id [, flip]',
    'Whether a script has turned a surface inside out; given True or False, turns it (or turns it back), and answers with how it was. A surface counts as not turned when a script starts.',
    (c, a) => {
      const o = srfObj(c, a[0]);
      const key = `flipped:${o.id}`;
      const before = c.notes.has(key);
      if (c.given(a[1]) && c.bool(a[1], false) !== before) {
        c.put(o, { ...o, surface: flipSurface(o.surface) });
        if (before) c.notes.delete(key);
        else c.notes.set(key, '');
      }
      return before;
    },
  ),
  SF.m('ReverseSurface', 'surface_id, direction', 'Reverses a surface: 1 along u, 2 along v, 4 swaps u and v.', (c, a) => {
    const o = srfObj(c, a[0]);
    const how = c.int(a[1], 'The direction');
    let s = o.surface;
    if (how & 1) s = reversedU(s);
    if (how & 2) s = transposeSurface(reversedU(transposeSurface(s)));
    if (how & 4) s = transposeSurface(s);
    c.put(o, { ...o, surface: s });
    return true;
  }),
  SF.m('RebuildSurface', 'object_id [, degree [, pointcount]]', 'Makes a surface anew with a number of control points each way, evenly laid.', (c, a) => {
    const o = srfObj(c, a[0]);
    const degree = isArr(a[1]) ? c.int(a[1][0], 'The degree', 3) : c.int(a[1], 'The degree', 3);
    const counts = isArr(a[2]) ? [c.int(a[2][0], 'The count along u'), c.int(a[2][1], 'The count along v')] : [10, 10];
    if (degree < 1 || (counts[0] as number) <= degree || (counts[1] as number) <= degree) return false;
    c.put(o, { ...o, surface: rebuildSurface(o.surface, counts[0] as number, counts[1] as number, degree) });
    return true;
  }),
  SF.m('TrimSurface', 'surface_id, direction, interval [, delete_input]', 'Keeps the part of a surface between parameters: direction 0 along u, 1 along v, 2 both (then two intervals).', (c, a) => {
    const o = srfObj(c, a[0]);
    const which = c.int(a[1], 'The direction');
    let [[u0, u1], [v0, v1]] = [surfaceDomainU(o.surface), surfaceDomainV(o.surface)];
    const pair = (v: unknown): [number, number] => {
      if (!isArr(v) || v.length !== 2) throw new Error('An interval is an array of two parameters.');
      const [x, y] = [c.num(v[0], 'The start'), c.num(v[1], 'The end')];
      return [Math.min(x, y), Math.max(x, y)];
    };
    if (which === 0) [u0, u1] = pair(a[2]);
    else if (which === 1) [v0, v1] = pair(a[2]);
    else if (which === 2 && isArr(a[2])) [[u0, u1], [v0, v1]] = [pair(a[2][0]), pair(a[2][1])];
    else throw NONE;
    const kept = subSurface(o.surface, u0, u1, v0, v1);
    if (!c.bool(a[3], true)) return putSrf(c, kept);
    c.put(o, { ...o, surface: kept });
    return o.id;
  }),
  SF.m('ExtendSurface', 'surface_id, parameter, length [, smooth]', 'Makes a surface larger by a length at the edge nearest two parameters.', (c, a) => {
    const o = srfObj(c, a[0]);
    const [u, v] = uv(c, o.surface, [a[1]], 0);
    const by = c.num(a[2], 'The length');
    if (by <= 0) throw NONE;
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(o.surface), surfaceDomainV(o.surface)];
    const near: [number, 'u0' | 'u1' | 'v0' | 'v1'][] = [
      [(u - u0) / (u1 - u0), 'u0'],
      [(u1 - u) / (u1 - u0), 'u1'],
      [(v - v0) / (v1 - v0), 'v0'],
      [(v1 - v) / (v1 - v0), 'v1'],
    ];
    near.sort((x, y) => x[0] - y[0]);
    c.put(o, { ...o, surface: extendSurface(o.surface, (near[0] as [number, 'u0'])[1], by) });
    return true;
  }),

  // ------------------------------------------------------------------ meshes
  ME.m(
    'AddMesh',
    'vertices, face_vertices [, vertex_normals [, texture_coordinates [, vertex_colors]]]',
    'Adds a mesh from its corners and its faces (each face three or four numbers of corners), with a place on a texture and a colour for each corner when these are given. Normals are worked out from the faces, so those given are only counted.',
    (c, a) => {
      const pts = c.pts(a[0], 'The vertices', 3);
      if (!isArr(a[1]) || !a[1].length) throw new Error('The faces are an array of arrays: the numbers of the corners of each face.');
      const faces = a[1].map((f, i) => {
        if (!isArr(f) || f.length < 3) throw new Error(`Face ${i} is not an array of three or four numbers.`);
        const ids = f.map((x) => c.int(x, `A corner of face ${i}`));
        if (ids.some((x) => x < 0 || x >= pts.length)) throw new Error(`Face ${i} names a corner that is not among the ${pts.length} vertices.`);
        return ids.length === 4 && ids[3] === ids[2] ? ids.slice(0, 3) : ids;
      });
      const each1 = (v: unknown, what: string): unknown[] | null => {
        if (!c.given(v)) return null;
        if (!isArr(v) || v.length !== pts.length) throw new Error(`The ${what} are not as many as the ${pts.length} vertices.`);
        return v;
      };
      each1(a[2], 'normals');
      const uv = each1(a[3], 'texture coordinates')?.flatMap((t) => {
        const q = c.pt(t, 'A texture coordinate');
        return [q[0], q[1]];
      });
      const colours = each1(a[4], 'colours')?.flatMap((v) => channels(c.colour(v)));
      const indices = faces.flatMap((f) => (f.length === 3 ? f : [f[0], f[1], f[2], f[0], f[2], f[3]])) as number[];
      return c.add1(make('mesh', c.ui.layer(), { mesh: { positions: pts.flat(), indices, faces, ...(uv ? { uv } : {}), ...(colours ? { colours } : {}) }, material: DEFAULT_MATERIAL }));
    },
  ),
  ME.m('IsMesh', 'object_id', 'True for a mesh.', (c, a) => c.obj(a[0]).kind === 'mesh'),
  ME.m('IsMeshClosed', 'object_id', 'True for a mesh that closes in a volume.', (c, a) => sealed(tri(meshOf(c, a[0])))),
  ME.m('MeshVertexCount', 'object_id', 'How many corners a mesh has.', (c, a) => vertexCount(tri(meshOf(c, a[0])))),
  ME.m('MeshFaceCount', 'object_id', 'How many faces a mesh has.', (c, a) => faceList(meshOf(c, a[0])).length),
  ME.m('MeshTriangleCount', 'object_id', 'How many of a mesh’s faces are triangles.', (c, a) => faceList(meshOf(c, a[0])).filter((f) => f[2] === f[3]).length),
  ME.m('MeshQuadCount', 'object_id', 'How many of a mesh’s faces have four corners.', (c, a) => faceList(meshOf(c, a[0])).filter((f) => f[2] !== f[3]).length),
  ME.m('MeshVertices', 'object_id', 'The corners of a mesh.', (c, a) => vertices(tri(meshOf(c, a[0]))).map(out)),
  ME.m('MeshFaceVertices', 'object_id', 'The faces of a mesh, each as the numbers of its four corners (the last two the same for a triangle).', (c, a) => faceList(meshOf(c, a[0]))),
  ME.m('MeshFaces', 'object_id [, face_type]', 'The corners of every face of a mesh, one after another: four to a face (three, with False, each face cut into triangles).', (c, a) => {
    const o = meshOf(c, a[0]);
    const m = tri(o);
    if (!c.bool(a[1], true)) return m.indices.map((i) => out(corner(m, i)));
    return faceList(o).flatMap((f) => f.slice(0, 4).map((i) => out(corner(m, i))));
  }),
  ME.m('MeshFaceCenters', 'mesh_id', 'The middle of each face of a mesh.', (c, a) => {
    const o = meshOf(c, a[0]);
    const m = tri(o);
    return faceList(o).map((f) => {
      const pts = [...new Set(f)].map((i) => corner(m, i));
      return out(
        scale(
          pts.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
          1 / pts.length,
        ),
      );
    });
  }),
  ME.m('MeshFaceNormals', 'mesh_id', 'The direction each face of a mesh looks.', (c, a) => {
    const o = meshOf(c, a[0]);
    const m = tri(o);
    return faceList(o).map((f) => out(unit(cross(sub(corner(m, f[1] as number), corner(m, f[0] as number)), sub(corner(m, f[2] as number), corner(m, f[0] as number))))));
  }),
  ME.m('MeshVertexNormals', 'mesh_id', 'The direction a mesh looks at each of its corners.', (c, a) => vertexNormals(tri(meshOf(c, a[0]))).map(out)),
  ME.m('MeshHasFaceNormals', 'object_id', 'True: the direction each face looks is always known.', (c, a) => Boolean(meshOf(c, a[0]))),
  ME.m('MeshHasVertexNormals', 'object_id', 'True: the direction a mesh looks at its corners is always known.', (c, a) => Boolean(meshOf(c, a[0]))),
  ME.m('MeshHasTextureCoordinates', 'object_id', 'True for a mesh that carries its own places in a picture.', (c, a) => Boolean(meshOf(c, a[0]).mesh.uv?.length)),
  ME.m('MeshHasVertexColors', 'object_id', 'True for a mesh that has a colour of its own at each corner.', (c, a) => Boolean(meshOf(c, a[0]).mesh.colours?.length)),
  ME.m('MeshArea', 'object_ids', 'The area of meshes: how many were measured, their area together, and how far off that may be.', (c, a) => {
    const list = c.objs(a[0]).filter((o) => o.kind === 'mesh');
    if (!list.length) throw NONE;
    const total = list.reduce((s, o) => s + meshArea(tri(o)), 0);
    return [list.length, total, total * 1e-9];
  }),
  ME.m('MeshVolume', 'object_ids', 'The volume of closed meshes: how many were measured, their volume together, and how far off that may be.', (c, a) => {
    const list = c.objs(a[0]).filter((o) => o.kind === 'mesh' && sealed(tri(o)));
    if (!list.length) throw NONE;
    const total = list.reduce((s, o) => s + Math.abs(meshVolume(tri(o)).volume), 0);
    return [list.length, total, total * 1e-9];
  }),
  ME.m('MeshVolumeCentroid', 'object_id', 'The centre of the volume of a closed mesh.', (c, a) => {
    const m = tri(meshOf(c, a[0]));
    if (!sealed(m)) throw NONE;
    return out(meshVolume(m).centroid);
  }),
  ME.m('MeshAreaCentroid', 'object_id', 'The centre of the area of a mesh.', (c, a) => {
    const m = tri(meshOf(c, a[0]));
    let [sum, total]: [Vec3, number] = [[0, 0, 0], 0];
    for (let i = 0; i + 2 < m.indices.length; i += 3) {
      const [p, q, r] = [corner(m, m.indices[i] as number), corner(m, m.indices[i + 1] as number), corner(m, m.indices[i + 2] as number)];
      const area = len(cross(sub(q, p), sub(r, p))) / 2;
      sum = add(sum, scale(add(add(p, q), r), area / 3));
      total += area;
    }
    if (total < 1e-18) throw NONE;
    return out(scale(sum, 1 / total));
  }),
  ME.m(
    'MeshClosestPoint',
    'object_id, point [, maximum_distance]',
    'The point of a mesh nearest a point, and the number of the face it is on; Null when it is farther than the greatest distance.',
    (c, a) => {
      const hit = closestOnMesh(tri(meshOf(c, a[0])), c.pt(a[1]));
      if (c.given(a[2]) && hit.distance > c.num(a[2], 'The greatest distance')) throw NONE;
      return [out(hit.point), hit.face];
    },
  ),
  ME.m('IsPointOnMesh', 'object_id, point', 'True for a point that lies on a mesh.', (c, a) => closestOnMesh(tri(meshOf(c, a[0])), c.pt(a[1])).distance <= c.tolerance()),
  ME.m('MeshNakedEdgePoints', 'object_id', 'For each corner of a mesh, True when it lies on an open edge.', (c, a) => {
    const m = tri(meshOf(c, a[0]));
    const open = nakedEdges(m).flat();
    return vertices(m).map((p) => open.some((q) => dist(p, q) < 1e-9));
  }),
  ME.m('DisjointMeshCount', 'object_id', 'How many separate pieces a mesh is made of.', (c, a) => splitDisjoint(tri(meshOf(c, a[0]))).length),
  ME.m('SplitDisjointMesh', 'object_id [, delete_input]', 'Adds each separate piece of a mesh as a mesh of its own; with True, the mesh parted is deleted.', (c, a) => {
    const o = meshOf(c, a[0]);
    const pieces = facesTogether(o.mesh, 'places');
    if (pieces.length < 2) throw NONE;
    const made = pieces.map((p) => putMesh(c, facesAlone(o.mesh, p), o));
    if (c.bool(a[1], false)) c.ui.remove([o]);
    c.created = made;
    return made;
  }),
  ME.m('JoinMeshes', 'object_ids [, delete_input]', 'Adds meshes as one mesh; with True, the meshes joined are deleted.', (c, a) => {
    const list = c.objs(a[0]).filter((o) => o.kind === 'mesh');
    if (list.length < 2) throw NONE;
    const made = putMesh(c, facesJoined(list.map((o) => o.mesh as FacedMesh)), list[0]);
    if (c.bool(a[1], false)) c.ui.remove(list);
    c.created = [made];
    return made;
  }),
  ME.m('MeshOffset', 'mesh_id, distance', 'Adds a mesh a distance off a mesh.', (c, a) => {
    const o = meshOf(c, a[0]);
    return putMesh(c, offsetMesh(tri(o), c.num(a[1], 'The distance')), o);
  }),
  ME.m('UnifyMeshNormals', 'object_id', 'Turns the faces of a mesh to look the same way round; answers with how many were turned.', (c, a) => {
    const o = meshOf(c, a[0]);
    const before = tri(o);
    const after = unifyNormals(before);
    // A face is turned when the first of the triangles it is filled with is.
    const turned = new Set<number>();
    let t = 0;
    for (const [i, f] of facesOf(o.mesh).entries()) {
      if (before.indices[3 * t + 1] !== after.indices[3 * t + 1]) turned.add(i);
      t += f.length - 2;
    }
    if (turned.size) c.put(o, { ...o, mesh: { ...o.mesh, ...facesTurned(o.mesh, (i) => turned.has(i)) } });
    return turned.size;
  }),
  ME.m('MeshQuadsToTriangles', 'object_id', 'Cuts the four-cornered faces of a mesh into triangles.', (c, a) => {
    const o = meshOf(c, a[0]);
    if (!o.mesh.faces?.some((f) => f.length > 3)) return false;
    c.put(o, { ...o, mesh: { ...o.mesh, faces: undefined } });
    return true;
  }),
  ME.m('FlipMesh', 'object_id', 'Turns a mesh inside out.', (c, a) => {
    const o = meshOf(c, a[0]);
    c.put(o, { ...o, mesh: { ...o.mesh, ...facesTurned(o.mesh) } });
    return true;
  }),
  ME.w('MeshBooleanUnion', 'mesh_ids [, delete_input]', 'Joins closed meshes into one; the meshes joined are deleted unless False is given.', async (c, a) => {
    const list = c.objs(a[0]).filter((o) => o.kind === 'mesh');
    if (list.length < 2) throw NONE;
    let m = tri(list[0] as ModelObject);
    for (const o of list.slice(1)) m = await meshBoolean(m, tri(o), 'union');
    const made = putMesh(c, m, list[0]);
    if (c.bool(a[1], true)) c.ui.remove(list);
    c.created = [made];
    return [made];
  }),
  ME.w('MeshBooleanDifference', 'input0, input1 [, delete_input [, tolerance]]', 'Cuts the second closed meshes out of the first; the meshes used are deleted unless False is given.', async (c, a) =>
    meshBooleans(c, a, 'difference'),
  ),
  ME.w('MeshBooleanIntersection', 'input0, input1 [, delete_input]', 'Keeps what the first and second closed meshes share; the meshes used are deleted unless False is given.', async (c, a) =>
    meshBooleans(c, a, 'intersection'),
  ),
];

async function meshBooleans(c: Ctx, a: unknown[], kind: 'difference' | 'intersection'): Promise<string[]> {
  const [first, second] = [c.objs(a[0]).filter((o) => o.kind === 'mesh'), c.objs(a[1]).filter((o) => o.kind === 'mesh')];
  if (!first.length || !second.length) throw NONE;
  const made: string[] = [];
  for (const o of first) {
    let m = tri(o);
    for (const t of second) m = await meshBoolean(m, tri(t), kind);
    if (faceCount(m)) made.push(putMesh(c, m, o));
  }
  if (!made.length) throw NONE;
  if (c.bool(a[2], true)) c.ui.remove([...first, ...second]);
  c.created = made;
  return made;
}
/** A surface with its u running the other way. */
function reversedU(s: NurbsSurface): NurbsSurface {
  const [lo, hi] = [s.knotsU[0] as number, s.knotsU[s.knotsU.length - 1] as number];
  return { ...s, knotsU: [...s.knotsU].reverse().map((k) => lo + hi - k), points: [...s.points].reverse(), weights: [...s.weights].reverse() };
}
