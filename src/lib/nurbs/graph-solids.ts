/**
 * Graph components for surfaces, solids, meshes, intersections, transforms and colours (the
 * second batch; the first is in graph.ts).  Names and inputs follow Grasshopper's.
 */
import {
  add,
  circle,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  dot,
  isoCurveU,
  isoCurveV,
  length,
  type Matrix,
  mirror,
  multiply,
  type NurbsCurve,
  type NurbsSurface,
  planeSurface,
  polyline,
  reverseCurve,
  rotation,
  ruled,
  scale,
  scaling,
  sub,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  translation,
  unit,
  type Vec3,
} from './core';
import { circleOf, selfIntersections } from './extra';
import { asPoint, type ComponentDef, describe, type Plane as GraphPlane, moveValue, pt, refOfValue, type SolveContext, solidOf, srf, type Value, XY } from './graph';
import { type BoxValue, boxOf, closestPlace, coloursOf, meshedBy, meshSettings, polyOfValue, polyValue, quadsOf, rectangleOf, rgb01, valuePoints } from './graph-geo';
import {
  asColour,
  asDomain2,
  asFace,
  asMesh,
  B,
  BR,
  BX,
  bare,
  bool,
  branches,
  brep,
  brepOf,
  C,
  COL,
  colourText,
  comp,
  compW,
  curve,
  curves,
  D,
  D2,
  FC,
  faceOf,
  G,
  I,
  int,
  items,
  lineOf,
  M,
  many,
  maybe,
  mesh,
  meshOf,
  N,
  num,
  nums,
  O,
  P,
  PL,
  plane,
  planeOf,
  point,
  points,
  pts,
  rows,
  S,
  surface,
  T,
  text,
  UV,
  V,
  vecOf,
} from './graph-kit';
import {
  closestOnMesh,
  convexHull,
  cylinderMesh,
  delaunay,
  fillHoles,
  hullOrder,
  icoSphere,
  insideMesh,
  isClosedMesh,
  meshArea,
  meshBoolean,
  meshEdges,
  meshEdgesBy,
  meshSection,
  meshVolume,
  nakedEdges,
  offsetMesh,
  planeMesh,
  rayMesh,
  reduceMesh,
  sizeOf,
  smoothMesh,
  sphereMesh,
  splitDisjoint,
  subdivideMesh,
  type TriMesh,
  torusMesh,
  unifyNormals,
  vertexNormals,
  vertices,
  voronoi,
  weld,
} from './mesh';
import { unweldAt, weldAt } from './mesh-edit';
import { extrudeMesh, faceCentre, faceNormalOf, facesOnly, meshIntersections, triangle } from './mesh-more';
import {
  bend,
  curveArea,
  curveCurveIntersections,
  curveEndPoint,
  curvePlaneIntersections,
  curveStartPoint,
  extendSurface,
  extrudeAlong,
  extrudeToPoint,
  fitPlane,
  flipSurface,
  flow,
  fromPlane,
  isClosedCurve,
  morphCurve,
  networkSurface,
  offsetSurface,
  type Plane,
  paramAtLength,
  planeFromNormal,
  planeToPlane,
  projection,
  refineCurve,
  samples,
  scalingIn,
  shear,
  subSurface,
  surfaceArea,
  surfaceBorder,
  surfaceClosest,
  surfaceCurvature,
  taper,
  toPlane,
  twist,
  unroll,
} from './more';
import type { OcShape } from './occt';
import { mapSolid, mapSurface } from './solid-map';
import { devLoft, fitSurface } from './srftools';
import { sweepBetween } from './sweeps';

const crv = (c: NurbsCurve): Value => ({ t: 'crv', c });
const libPlane = (p: GraphPlane) => ({ o: p.o, x: p.x, y: p.y, z: p.z });
const vec = (a: readonly (Value | readonly Value[])[], i: number): Vec3 => point(a, i);
/** A surface's own parameters from fractions of 0 to 1. */
export const uvAt = (s: NurbsSurface, u: number, v: number): [number, number] => {
  const [u0, u1] = [s.knotsU[s.degreeU] as number, s.knotsU[s.points.length] as number];
  const [v0, v1] = [s.knotsV[s.degreeV] as number, s.knotsV[(s.points[0] as Vec3[]).length] as number];
  return [u0 + (u1 - u0) * Math.min(1, Math.max(0, u)), v0 + (v1 - v0) * Math.min(1, Math.max(0, v))];
};
/** A box between two corners given in a plane's own coordinates. */
async function boxBetween(pl: Plane, p: Vec3, q: Vec3, ctx: SolveContext): Promise<Value> {
  if (p.some((v, k) => Math.abs(v - (q[k] as number)) < 1e-9)) throw new Error('A box needs some size each way: the two corners must differ along x, y and z.');
  const [min, max] = [[0, 1, 2].map((k) => Math.min(p[k] as number, q[k] as number)), [0, 1, 2].map((k) => Math.max(p[k] as number, q[k] as number))];
  const made = await ctx.occt<OcShape>('box', { min, max });
  const matrix: Matrix = [pl.x[0], pl.y[0], pl.z[0], pl.o[0], pl.x[1], pl.y[1], pl.z[1], pl.o[1], pl.x[2], pl.y[2], pl.z[2], pl.o[2], 0, 0, 0, 1];
  const level = matrix.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-12);
  return brepOf(level ? made : await ctx.occt<OcShape>('transform', { brep: made.brep, matrix: [...matrix] }));
}
/** The two sides of a rectangle, from its first corner. */
function cellOf(c: NurbsCurve): [Vec3, Vec3] {
  const p = c.points;
  if (c.degree !== 1 || p.length !== 5) throw new Error('The cell must be a rectangle.');
  return [sub(p[1] as Vec3, p[0] as Vec3), sub(p[3] as Vec3, p[0] as Vec3)];
}
/** The corners of a box that holds a value. */
export function reach(v: Value): Vec3[] {
  if (typeof v !== 'object') return [];
  switch (v.t) {
    case 'pt':
      return [v.p];
    case 'crv':
      return curvePolyline(v.c, 8);
    case 'line':
      return [v.a, v.b];
    case 'srf': {
      const out: Vec3[] = [];
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) out.push(surfacePoint(v.s, ...uvAt(v.s, i / 12, j / 12)));
      return out;
    }
    case 'brep': {
      const m = v.b.mesh.vertices;
      const out: Vec3[] = [];
      for (let i = 0; i + 2 < m.length; i += 3) out.push([m[i] as number, m[i + 1] as number, m[i + 2] as number]);
      return out;
    }
    case 'mesh':
      return vertices(v.m);
    case 'plane':
      return [v.o];
    default:
      return [];
  }
}
/** Geometry carried by a rule for points (twists, bends): curves and surfaces are refined first so that they follow, and solids are taken apart, bent face by face and joined again. */
export async function warped(v: Value, f: (p: Vec3) => Vec3, ctx: SolveContext): Promise<Value> {
  if (typeof v !== 'object') return v;
  const all = (xs: readonly number[]): number[] => {
    const out: number[] = [];
    for (let i = 0; i + 2 < xs.length; i += 3) out.push(...f([xs[i] as number, xs[i + 1] as number, xs[i + 2] as number]));
    return out;
  };
  switch (v.t) {
    case 'pt':
      return pt(f(v.p));
    case 'line':
      return crv(morphCurve(refineCurve(polyline([v.a, v.b]), 16), f));
    case 'crv':
      return crv(morphCurve(refineCurve(v.c, 4), f));
    case 'srf':
      return srf(mapSurface(v.s, f, 16));
    case 'mesh':
      return { ...v, m: { positions: all(v.m.positions), indices: v.m.indices } };
    case 'cloud':
      return { ...v, p: all(v.p) };
    case 'subd':
      return { t: 'subd', cage: { ...v.cage, vertices: v.cage.vertices.map(f) } };
    case 'brep':
      return { t: 'brep', b: await mapSolid(ctx.occt, v.b, f) };
    case 'box':
    case 'tbox':
      return warped(await solidOf(v, ctx), f, ctx);
    case 'group':
      return { ...v, items: await Promise.all(v.items.map((item) => warped(item, f, ctx))) };
    case 'shown':
      return { ...v, v: await warped(v.v, f, ctx) };
    case 'plane': {
      // A plane goes where its origin goes and turns as the space round it does.
      const h = 1e-4;
      const o = f(v.o);
      const x = unit(sub(f(add(v.o, scale(v.x, h))), o));
      const z = unit(cross(x, sub(f(add(v.o, scale(v.y, h))), o)));
      return { t: 'plane', o, x, y: cross(z, x), z };
    }
    case 'note':
      throw new Error('Text and dimensions cannot be bent.');
    default:
      return v;
  }
}
/** The curves in which each of several planes cuts a shape: exact for solids and surfaces, polylines for meshes. */
export async function cutsOf(v: Value, planes: readonly { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }[], size: number, ctx: SolveContext): Promise<Value[][]> {
  const solid = await solidOf(bare(v), ctx);
  if (typeof solid === 'object' && (solid.t === 'mesh' || solid.t === 'subd')) {
    const m = weld(asMesh(solid), 1e-9);
    return planes.map((pl) =>
      meshSection(m, pl)
        .filter((l) => l.length > 1)
        .map((l) => crv(polyline(l))),
    );
  }
  const cuts = await ctx.occt<{ curves: NurbsCurve[] }[]>('sections', { items: [ref(solid)], planes, size });
  return cuts.map((c) => c.curves.map(crv));
}
const COPIES_OUT = [O('Geometry', 'G', 'geometry'), O('Transform', 'X', 'transform')];
/** Copies of a value carried by several matrices, and those matrices. */
const copiesOf = async (v: Value, list: readonly Matrix[], ctx: SolveContext): Promise<[Value[], Value[]]> => [
  await Promise.all(list.map((m) => moveValue(v, m, ctx))),
  list.map((m): Value => ({ t: 'xform', m })),
];
export const moved = (id: string, name: string, help: string, inputs: Parameters<typeof compW>[4], matrix: (a: readonly (Value | readonly Value[])[]) => Matrix): ComponentDef =>
  compW(`t.${id}`, name, 'Transform', help, [G(), ...inputs], [O('Geometry', 'G', 'geometry'), O('Transform', 'X', 'transform')], async (a, ctx) => {
    const m = matrix(a);
    return [await moveValue(a[0] as Value, m, ctx), { t: 'xform', m }];
  });
const hex = (r: number, g: number, b: number): string =>
  `#${[r, g, b]
    .map((c) =>
      Math.round(Math.min(255, Math.max(0, c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const rgbOf = (colour: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(colour.trim());
  if (!m) throw new Error(`"${colour}" is not a colour; write it like #1971c2.`);
  return [Number.parseInt(m[1] as string, 16), Number.parseInt(m[2] as string, 16), Number.parseInt(m[3] as string, 16)];
};
/** Blue, green, yellow, orange, red: the colours a gradient runs through. */
const STOPS: readonly [number, number, number][] = [
  [45, 85, 200],
  [40, 170, 120],
  [235, 215, 60],
  [240, 140, 40],
  [215, 45, 45],
];
const ref = (v: Value) => refOfValue(v);
const occtCurves = async (ctx: SolveContext, op: string, args: Record<string, unknown>): Promise<{ curves: NurbsCurve[]; points: Vec3[] }> =>
  ctx.occt<{ curves: NurbsCurve[]; points: Vec3[] }>(op, args);
/** A mesh's triangles kept where a test passes. */
const keepFaces = (m: TriMesh, keep: (f: number) => boolean): TriMesh => facesOnly(m, keep);

/** How a pipe's ends are closed: 0 not at all, 1 flat, 2 round, by number, by name or by yes and no. */
export function capsOf(v: Value | undefined): 0 | 1 | 2 {
  if (typeof v === 'string' && !/^\s*[\d.]+\s*$/.test(v)) return /^\s*round/i.test(v) ? 2 : /^\s*(none|false|open)/i.test(v) ? 0 : 1;
  const n = typeof v === 'boolean' ? Number(v) : Number(v ?? 1);
  return n >= 2 ? 2 : n >= 1 ? 1 : 0;
}

/** A mesh as it is, with its faces and colours; anything else with a skin as the triangles it is drawn with. */
const asFaced = (v: Value): Extract<Value, { t: 'mesh' }> =>
  typeof v === 'object' && v.t === 'mesh' ? v : typeof v === 'object' && v.t === 'shown' ? asFaced(v.v) : (meshOf(asMesh(v)) as Extract<Value, { t: 'mesh' }>);
/** A mesh changed without its triangles being put in another order, with the faces of four corners and more it had before. */
function regrouped(before: Value, m: TriMesh): Value {
  const faces = typeof before === 'object' && before.t === 'mesh' ? before.faces : undefined;
  if (!faces) return meshOf(m);
  let t = 0;
  const next = faces.map((f) => {
    const face = [m.indices[3 * t] as number, m.indices[3 * t + 1] as number];
    for (let k = 2; k < f.length; k++) face.push(m.indices[3 * t++ + 2] as number);
    return face;
  });
  return 3 * t === m.indices.length ? { t: 'mesh', m, faces: next } : meshOf(m);
}
/** Meshes made one, face for face. */
function joinFaced(list: readonly Extract<Value, { t: 'mesh' }>[]): Value {
  const vertices: Vec3[] = [];
  const faces: number[][] = [];
  for (const v of list) {
    const from = vertices.length;
    const poly = polyOfValue(v);
    for (const p of poly.vertices) vertices.push(p);
    for (const f of poly.faces) faces.push(f.map((k) => k + from));
  }
  return polyValue({ vertices, faces }, list.length && list.every((v) => v.colours) ? list.flatMap((v) => [...(v.colours ?? [])]) : undefined);
}
/** A box as it is, or the box round a thing's points along the world's axes. */
function boxRound(v: Value): BoxValue {
  if (typeof v === 'object' && v.t === 'box') return v;
  const list = valuePoints(v);
  if (!list.length) throw new Error(`Expected a box, got ${describe(v)}.`);
  const span = (k: 0 | 1 | 2) => ({ a: Math.min(...list.map((p) => p[k])), b: Math.max(...list.map((p) => p[k])) });
  return { t: 'box', plane: XY, x: span(0), y: span(1), z: span(2) };
}
/** From 0 to 1 in so many equal steps. */
const equalParts = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => i / n);
/** From 0 to 1 in so many steps that are equally long along the line `at` draws. */
function evenParts(n: number, at: (part: number) => Vec3): number[] {
  const fine = equalParts(400);
  const places = fine.map(at);
  const run = [0];
  for (let i = 1; i < places.length; i++) run.push((run[i - 1] as number) + dist(places[i - 1] as Vec3, places[i] as Vec3));
  const whole = run[run.length - 1] as number;
  if (whole <= 0) return equalParts(n);
  return equalParts(n).map((part) => {
    const wanted = part * whole;
    const next = Math.max(
      1,
      run.findIndex((r) => r >= wanted - 1e-12 * whole),
    );
    const [from, to] = [run[next - 1] as number, run[next] as number];
    const between = to > from ? (wanted - from) / (to - from) : 0;
    return Math.max(0, Math.min(1, (next - 1 + between) / 400));
  });
}

export const SOLID_COMPONENTS: readonly ComponentDef[] = [
  /* ------------------------------------------------------------ surfaces -- */
  comp('p.surface', 'Surface', 'Params', 'A surface, passed on.', [S()], [O('Surface', 'S', 'surface')], (a) => [srf(surface(a, 0))]),
  comp('p.brep', 'Brep', 'Params', 'A solid or polysurface, passed on.', [BR()], [O('Brep', 'B', 'brep')], (a) => [brepOf(brep(a, 0))]),
  comp('p.mesh', 'Mesh', 'Params', 'A mesh, passed on (a solid is taken as the triangles it is drawn with).', [M()], [O('Mesh', 'M', 'mesh')], (a) => [asFaced(a[0] as Value)]),
  comp(
    'f.4pt',
    '4Point Surface',
    'Surface',
    'A surface between four corners (or three: a triangle).',
    [P('Corner A', 'A'), P('Corner B', 'B'), P('Corner C', 'C'), maybe(P('Corner D', 'D'))],
    [O('Surface', 'S', 'surface')],
    (a) => [srf(planeSurface(point(a, 0), point(a, 1), point(a, 2), a[3] === undefined ? point(a, 2) : point(a, 3)))],
  ),
  comp('f.ruled', 'Ruled Surface', 'Surface', 'The surface of straight lines between two curves.', [C('Curve A', 'A'), C('Curve B', 'B')], [O('Surface', 'S', 'surface')], (a) => [
    srf(ruled(curve(a, 0), curve(a, 1))),
  ]),
  comp('f.sum', 'Sum Surface', 'Surface', 'One curve carried along another without turning.', [C('Curve A', 'A'), C('Curve B', 'B')], [O('Surface', 'S', 'surface')], (a) => [
    srf(extrudeAlong(curve(a, 0), curve(a, 1))),
  ]),
  comp('f.extrudept', 'Extrude Point', 'Surface', 'A curve drawn in to a point: a cone on any base.', [C('Base', 'B'), P('Tip', 'P')], [O('Extrusion', 'E', 'surface')], (a) => [
    srf(extrudeToPoint(curve(a, 0), point(a, 1))),
  ]),
  comp(
    'f.network',
    'Network Surface',
    'Surface',
    'A surface through curves that run one way and curves that cross them.',
    [many(C('Curves U', 'U')), many(C('Curves V', 'V'))],
    [O('Surface', 'S', 'surface')],
    (a) => [srf(networkSurface(curves(a, 0), curves(a, 1)))],
  ),
  comp(
    'f.sweep2',
    'Sweep2',
    'Surface',
    'Sections carried between two rails, stretched to span them; with Same Height on, they are stretched across only.',
    [C('Rail 1', 'R1'), C('Rail 2', 'R2'), many(C('Sections', 'S')), B('Same Height', 'H', false)],
    [O('Surface', 'S', 'surface')],
    (a) => [srf(sweepBetween(curve(a, 0), curve(a, 1), curves(a, 2), bool(a, 3)))],
  ),
  comp(
    'f.devloft',
    'Developable Loft',
    'Surface',
    'A surface between two curves that can be unrolled flat without stretching.',
    [C('Curve A', 'A'), C('Curve B', 'B')],
    [O('Surface', 'S', 'surface')],
    (a) => [srf(devLoft(curve(a, 0), curve(a, 1)))],
  ),
  comp('f.offset', 'Offset Surface', 'Surface', 'A surface a set distance from another, along its normals.', [S(), N('Distance', 'D', 1)], [O('Surface', 'S', 'surface')], (a) => [
    srf(offsetSurface(surface(a, 0), num(a, 1))),
  ]),
  comp(
    'f.flip',
    'Flip',
    'Surface',
    'A surface with its normals turned to point the other way; with a guide (another surface, or a direction), only if they point against it. Whether it was turned.',
    [S(), maybe(D('Guide', 'G'))],
    [O('Surface', 'S', 'surface'), O('Result', 'R', 'boolean')],
    (a) => {
      const s = surface(a, 0);
      const guide = a[1] as Value | undefined;
      const normal = (x: NurbsSurface) => surfaceNormal(x, ...uvAt(x, 0.5, 0.5));
      const way = guide === undefined ? null : typeof guide === 'object' && guide.t === 'srf' ? normal(guide.s) : asPoint(guide);
      const turn = way === null || dot(normal(s), way) < 0;
      return [srf(turn ? flipSurface(s) : s), turn];
    },
  ),
  comp(
    'f.isotrim',
    'Isotrim',
    'Surface',
    'The part of a surface within a domain of its u and v (0 to 1 each way), as Divide Domain² gives them.',
    [S(), D2('Domain', 'D')],
    [O('Surface', 'S', 'surface')],
    (a) => {
      const s = surface(a, 0);
      const d = asDomain2(a[1] as Value);
      const [u0, v0] = uvAt(s, Math.min(d.u.a, d.u.b), Math.min(d.v.a, d.v.b));
      const [u1, v1] = uvAt(s, Math.max(d.u.a, d.u.b), Math.max(d.v.a, d.v.b));
      if (u1 - u0 < 1e-12 || v1 - v0 < 1e-12) throw new Error('The domain has no width one way: give two different fractions, from 0 to 1, each way.');
      return [srf(subSurface(s, u0, u1, v0, v1))];
    },
  ),
  comp(
    'f.extend',
    'Extend Surface',
    'Surface',
    'A surface carried on beyond one of its four edges (0 and 1 where u starts and ends, 2 and 3 where v does).',
    [S(), I('Edge', 'E', 1), N('Length', 'L', 1)],
    [O('Surface', 'S', 'surface')],
    (a) => [srf(extendSurface(surface(a, 0), (['u0', 'u1', 'v0', 'v1'] as const)[Math.min(3, Math.max(0, int(a, 1)))] ?? 'u1', num(a, 2)))],
  ),
  comp('f.fit', 'Fit Surface', 'Surface', 'A simpler surface that follows another within a tolerance.', [S(), N('Tolerance', 'T', 0.01), I('Degree', 'D', 3)], [O('Surface', 'S', 'surface')], (a) => [
    srf(fitSurface(surface(a, 0), Math.max(1e-9, num(a, 1)), Math.max(1, int(a, 2)))),
  ]),
  comp(
    'f.unroll',
    'Unroll',
    'Surface',
    'A surface laid out flat on a plane, with its outline (true to size only for surfaces that bend one way).',
    [S(), PL()],
    [O('Flat surface', 'S', 'surface'), O('Outline', 'C', 'curve')],
    (a) => {
      const flat = unroll(surface(a, 0), libPlane(plane(a, 1)));
      return [srf(flat.surface), crv(flat.outline)];
    },
  ),
  compW(
    'f.area',
    'Area',
    'Surface',
    'The area of a surface, a solid, a mesh or a closed flat curve, and the middle of that area.',
    [G()],
    [O('Area', 'A', 'number'), O('Centroid', 'C', 'point')],
    async (a, ctx) => {
      const v = await solidOf(a[0] as Value, ctx);
      if (typeof v === 'object' && v.t === 'srf') {
        const r = surfaceArea(v.s);
        return [r.area, pt(r.centroid)];
      }
      if (typeof v === 'object' && v.t === 'crv') {
        const r = curveArea(v.c);
        if (!r || !isClosedCurve(v.c, 1e-6)) throw new Error('Only a closed, flat curve has an area.');
        return [r.area, pt(r.centroid)];
      }
      if (typeof v === 'object' && v.t === 'mesh') {
        let weighted: Vec3 = [0, 0, 0];
        let total = 0;
        for (let f = 0; f < v.m.indices.length / 3; f++) {
          const [p, q, r] = triangle(v.m, f);
          const area = length(cross(sub(q, p), sub(r, p))) / 2;
          weighted = add(weighted, scale(faceCentre(v.m, f), area));
          total += area;
        }
        return [total, pt(scale(weighted, 1 / Math.max(total, 1e-18)))];
      }
      if (typeof v === 'object' && v.t === 'brep') {
        const p = await ctx.occt<{ areaCentre: Vec3 | null }>('properties', { item: { brep: v.b.brep } });
        return [v.b.area, p.areaCentre ? pt(p.areaCentre) : undefined];
      }
      throw new Error('Area is for surfaces, solids, meshes and closed flat curves.');
    },
  ),
  comp(
    'f.closest',
    'Surface Closest Point',
    'Surface',
    'The point of a surface nearest to a point, its u and v there (as fractions), and the distance.',
    [P('Point', 'P'), S()],
    [O('Point', 'P', 'point'), O('UV', 'uvP', 'point'), O('Distance', 'D', 'number')],
    (a) => {
      const s = surface(a, 1);
      const [u, v] = surfaceClosest(s, point(a, 0));
      const p = surfacePoint(s, u, v);
      const [u0, v0] = uvAt(s, 0, 0);
      const [u1, v1] = uvAt(s, 1, 1);
      return [pt(p), pt([(u - u0) / (u1 - u0 || 1), (v - v0) / (v1 - v0 || 1), 0]), dist(p, point(a, 0))];
    },
  ),
  comp(
    'f.curvature',
    'Surface Curvature',
    'Surface',
    'How a surface bends at fractions of its u and v: a frame there, the Gaussian curvature (the product of the two principal curvatures) and the mean (their average).',
    [S(), UV],
    [O('Frame', 'F', 'plane'), O('Gaussian', 'G', 'number'), O('Mean', 'M', 'number'), O('Curvature 1', 'K1', 'number'), O('Curvature 2', 'K2', 'number')],
    (a) => {
      const k = surfaceCurvature(surface(a, 0), ...uvAt(surface(a, 0), point(a, 1)[0], point(a, 1)[1]));
      return [planeOf(planeFromNormal(k.point, k.normal)), k.gauss, k.mean, k.k1, k.k2];
    },
  ),
  comp(
    'f.dim',
    'Dimensions',
    'Surface',
    'About how far a surface runs along u and along v: the lengths of its middle curves.',
    [S()],
    [O('U dimension', 'U', 'number'), O('V dimension', 'V', 'number')],
    (a) => {
      const s = surface(a, 0);
      const [u, v] = uvAt(s, 0.5, 0.5);
      return [curveLength(isoCurveU(s, v)), curveLength(isoCurveV(s, u))];
    },
  ),
  comp(
    'f.frames',
    'Surface Frames',
    'Surface',
    'Planes on a surface at a grid of places, each with its z along the surface’s normal: a branch for each row.',
    [S(), I('U count', 'U', 5), I('V count', 'V', 5)],
    [O('Frames', 'F', 'plane'), O('UV', 'uv', 'point')],
    (a) => {
      const s = surface(a, 0);
      const frames: Value[] = [];
      const uv: Value[] = [];
      const [nu, nv] = [Math.max(1, int(a, 1)), Math.max(1, int(a, 2))];
      for (let i = 0; i <= nu; i++)
        for (let j = 0; j <= nv; j++) {
          const [u, v] = uvAt(s, i / nu, j / nv);
          frames.push(planeOf(planeFromNormal(surfacePoint(s, u, v), surfaceNormal(s, u, v))));
          uv.push(pt([i / nu, j / nv, 0]));
        }
      return [rows(frames, nv + 1), rows(uv, nv + 1)];
    },
  ),
  comp(
    'f.points',
    'Surface Points',
    'Surface',
    'A surface’s control points row by row, their weights, and how many there are each way.',
    [S()],
    [O('Points', 'P', 'point'), O('Weights', 'W', 'number'), O('U count', 'U', 'integer'), O('V count', 'V', 'integer')],
    (a) => {
      const s = surface(a, 0);
      return [pts(s.points.flat()), s.weights.flat(), s.points.length, (s.points[0] as Vec3[]).length];
    },
  ),
  comp('f.edges', 'Surface Edges', 'Surface', 'The four edges of a surface, as curves.', [S()], [O('Edges', 'E', 'curve')], (a) => [surfaceBorder(surface(a, 0)).map(crv)]),
  comp('f.isplanar', 'Is Planar', 'Surface', 'Whether a surface is flat, and the plane it lies in (or nearest to).', [S()], [O('Planar', 'p', 'boolean'), O('Plane', 'P', 'plane')], (a) => {
    const sampled = reach(srf(surface(a, 0)));
    const pl = fitPlane(sampled);
    if (!pl) return [false, undefined];
    return [Math.max(...sampled.map((p) => Math.abs(toPlane(pl, p)[2]))) < 1e-6, planeOf(pl)];
  }),
  comp(
    'f.normal',
    'Surface Normal',
    'Surface',
    'The point of a surface at fractions of its u and v, and the direction the surface faces there.',
    [S(), N('U', 'u', 0.5), N('V', 'v', 0.5)],
    [O('Point', 'P', 'point'), O('Normal', 'N', 'vector')],
    (a) => {
      const [u, v] = uvAt(surface(a, 0), num(a, 1), num(a, 2));
      return [pt(surfacePoint(surface(a, 0), u, v)), vecOf(surfaceNormal(surface(a, 0), u, v))];
    },
  ),
  comp(
    'f.isocurves',
    'Iso Curves',
    'Surface',
    'Curves of a surface at equal steps of u and of v.',
    [S(), I('U count', 'U', 5), I('V count', 'V', 5)],
    [O('U curves', 'U', 'curve'), O('V curves', 'V', 'curve')],
    (a) => {
      const s = surface(a, 0);
      const [nu, nv] = [Math.max(1, int(a, 1)), Math.max(1, int(a, 2))];
      return [Array.from({ length: nv + 1 }, (_, j) => crv(isoCurveU(s, uvAt(s, 0, j / nv)[1]))), Array.from({ length: nu + 1 }, (_, i) => crv(isoCurveV(s, uvAt(s, i / nu, 0)[0])))];
    },
  ),

  /* -------------------------------------------------------------- solids -- */
  compW(
    'b.box2',
    'Box 2Pt',
    'Solid',
    'A box between two opposite corners, square to a plane (the world’s when none is given).',
    [P('Point A', 'A', [0, 0, 0]), P('Point B', 'B', [10, 10, 10]), PL()],
    [O('Box', 'B', 'brep')],
    async (a, ctx) => {
      const pl = libPlane(plane(a, 2));
      return [await boxBetween(pl, toPlane(pl, point(a, 0)), toPlane(pl, point(a, 1)), ctx)];
    },
  ),
  compW(
    'b.bounds',
    'Bounding Box',
    'Solid',
    'The box, square to a plane (the world’s when none is given), that just holds some geometry: the box (a flat sheet when all of it lies in one plane), its two opposite corners, and its size each way.',
    [many(G('Content', 'C')), PL()],
    [O('Box', 'B', 'brep'), O('Minimum', 'Min', 'point'), O('Maximum', 'Max', 'point'), O('Size', 'S', 'vector')],
    async (a, ctx) => {
      const pl = libPlane(plane(a, 1));
      const all = items(a, 0)
        .flatMap(reach)
        .map((q) => toPlane(pl, q));
      if (!all.length) throw new Error('There is nothing to measure.');
      const min = [0, 1, 2].map((k) => Math.min(...all.map((p) => p[k] as number))) as Vec3;
      const max = [0, 1, 2].map((k) => Math.max(...all.map((p) => p[k] as number))) as Vec3;
      const thin = [0, 1, 2].filter((k) => (max[k] as number) - (min[k] as number) < 1e-9);
      const round = async (): Promise<Value | undefined> => {
        if (!thin.length) return boxBetween(pl, min, max, ctx);
        if (thin.length > 1) return undefined;
        const [u, v] = [0, 1, 2].filter((k) => k !== thin[0]) as [number, number];
        const corner = (a2: Vec3, b2: Vec3) => fromPlane(pl, [0, 1, 2].map((k) => (k === u ? a2 : k === v ? b2 : min)[k] as number) as Vec3);
        return srf(planeSurface(corner(min, min), corner(max, min), corner(max, max), corner(min, max)));
      };
      return [await round(), pt(fromPlane(pl, min)), pt(fromPlane(pl, max)), vecOf(sub(max, min))];
    },
  ),
  compW(
    'b.torus',
    'Torus',
    'Solid',
    'A ring on a plane: the radius of the ring and of its tube.',
    [PL('Base', 'B'), N('Radius', 'R', 5), N('Tube radius', 'r', 1)],
    [O('Torus', 'T', 'brep')],
    async (a, ctx) => {
      const made = await ctx.occt<OcShape>('torus', { center: [0, 0, 0], major: num(a, 1), minor: num(a, 2) });
      const pl = libPlane(plane(a, 0));
      const here: Matrix = [pl.x[0], pl.y[0], pl.z[0], pl.o[0], pl.x[1], pl.y[1], pl.z[1], pl.o[1], pl.x[2], pl.y[2], pl.z[2], pl.o[2], 0, 0, 0, 1];
      return [await moveValue(brepOf(made), here, ctx)];
    },
  ),
  compW(
    'b.pipe',
    'Pipe',
    'Solid',
    'A round tube along a curve. Its ends are left open (0 or None), closed flat (1 or Flat) or round (2 or Round).',
    [C(), N('Radius', 'R', 1), I('Caps', 'E', 1)],
    [O('Pipe', 'P', 'brep')],
    async (a, ctx) => {
      const ends = capsOf(a[2] as Value | undefined);
      return [brepOf(await ctx.occt<OcShape>('pipe', { curve: curve(a, 0), radius: num(a, 1), cap: ends > 0, round: ends === 2 }))];
    },
  ),
  compW(
    'b.boundary',
    'Boundary Surfaces',
    'Solid',
    'Flat faces filling closed flat curves; curves inside others become holes.',
    [many(C('Edges', 'E'))],
    [O('Surfaces', 'S', 'brep')],
    async (a, ctx) => [(await ctx.occt<OcShape[]>('planarCurves', { curves: curves(a, 0) })).map(brepOf)],
  ),
  compW(
    'b.extrude',
    'Extrude Capped',
    'Solid',
    'Closed flat curves pulled along a vector into solids.',
    [many(C('Base', 'B')), V('Direction', 'D', [0, 0, 1])],
    [O('Extrusion', 'E', 'brep')],
    async (a, ctx) => [(await ctx.occt<OcShape[]>('extrudeShape', { curves: curves(a, 0), vector: vec(a, 1), solid: true })).map(brepOf)],
  ),
  compW(
    'b.patch',
    'Patch',
    'Solid',
    'A surface fitted to curves round its edge and to points it should pass through.',
    [many(maybe(C('Curves', 'C'))), many(maybe(P('Points', 'P'))), I('Spans', 'S', 10)],
    [O('Patch', 'P', 'brep')],
    async (a, ctx) => [brepOf(await ctx.occt<OcShape>('patch', { curves: curves(a, 0), points: points(a, 1), spans: int(a, 2) }))],
  ),
  compW(
    'b.offset',
    'Offset Brep',
    'Solid',
    'A surface or polysurface moved off along its normals; or, thickened, made a solid that deep.',
    [BR(), N('Distance', 'D', 1), B('Solid', 'S', false)],
    [O('Brep', 'B', 'brep')],
    async (a, ctx) => [brepOf(await ctx.occt<OcShape>('offsetShape', { item: ref(a[0] as Value), distance: num(a, 1), solid: bool(a, 2) }))],
  ),
  compW('b.chamfer', 'Chamfer Edges', 'Solid', 'A solid with every edge cut off flat to a distance.', [BR(), N('Distance', 'D', 1)], [O('Brep', 'B', 'brep')], async (a, ctx) => [
    brepOf(await ctx.occt<OcShape>('chamfer', { brep: brep(a, 0).brep, distance: num(a, 1), edges: [] })),
  ]),
  compW(
    'b.merge',
    'Merge Faces',
    'Solid',
    'Faces that lie on the same surface made one face again; and how many there were before and after.',
    [BR()],
    [O('Brep', 'B', 'brep'), O('Before', 'N0', 'integer'), O('After', 'N1', 'integer')],
    async (a, ctx) => {
      const r = await ctx.occt<{ shape: OcShape; before: number; after: number }>('mergeFaces', { brep: brep(a, 0).brep });
      return [brepOf(r.shape), r.before, r.after];
    },
  ),
  compW(
    'b.edges',
    'Brep Edges',
    'Solid',
    'The edges of a polysurface by kind: open ones (on one face), those between two faces, and those shared by more.',
    [BR()],
    [O('Naked', 'En', 'curve'), O('Interior', 'Ei', 'curve'), O('Non-manifold', 'Em', 'curve')],
    async (a, ctx) => {
      const r = await ctx.occt<{ naked: NurbsCurve[]; interior: NurbsCurve[]; nonManifold: NurbsCurve[] }>('edgeKinds', { item: ref(a[0] as Value) });
      return [r.naked.map(crv), r.interior.map(crv), r.nonManifold.map(crv)];
    },
  ),
  compW(
    'b.topology',
    'Brep Topology',
    'Solid',
    'How the faces and edges of a polysurface hang together: for each face the faces it touches and the edges round it, for each edge the faces that use it (all by number).',
    [BR()],
    [O('Face | Face', 'FF', 'integer'), O('Face | Edge', 'FE', 'integer'), O('Edge | Face', 'EF', 'integer')],
    async (a, ctx) => {
      const edges = await ctx.occt<{ faces: number[] }[]>('edgeUsers', { brep: brep(a, 0).brep });
      const count = brep(a, 0).faces ?? 1 + Math.max(0, ...edges.flatMap((e) => e.faces));
      const touching = Array.from({ length: count }, () => new Set<number>());
      const round = Array.from({ length: count }, () => [] as number[]);
      for (const [i, e] of edges.entries())
        for (const f of e.faces) {
          round[f]?.push(i);
          for (const other of e.faces) if (other !== f) touching[f]?.add(other);
        }
      return [branches(touching.map((s) => [...s].sort((p, q) => p - q))), branches(round), branches(edges.map((e) => e.faces))];
    },
  ),
  compW(
    'b.check',
    'Check Brep',
    'Solid',
    'What a polysurface is made of: whether it is sound and a closed solid, and how many faces, edges and open edges it has.',
    [BR()],
    [O('Valid', 'V', 'boolean'), O('Solid', 'S', 'boolean'), O('Faces', 'F', 'integer'), O('Edges', 'E', 'integer'), O('Naked edges', 'N', 'integer')],
    async (a, ctx) => {
      const r = await ctx.occt<{ valid: boolean; faces: number; edges: number; naked: number; solid: boolean }>('check', { item: ref(a[0] as Value) });
      return [r.valid, r.solid, r.faces, r.edges, r.naked];
    },
  ),
  comp(
    'b.inside',
    'Point In Brep',
    'Solid',
    'Whether a point lies inside a closed solid (judged on the triangles the solid is drawn with); one on its skin is inside unless Strict says otherwise.',
    [BR(), P('Point', 'P'), B('Strict', 'S', false)],
    [O('Inside', 'I', 'boolean')],
    (a) => {
      if (!brep(a, 0).solid) throw new Error('Only a closed solid has an inside.');
      const m = weld(asMesh(a[0] as Value), 1e-7);
      const near = closestOnMesh(m, point(a, 1)).distance < 1e-6 * Math.max(1, sizeOf(m));
      return [near ? !bool(a, 2) : insideMesh(m, point(a, 1))];
    },
  ),
  ...(
    [
      ['b.regionunion', 'Region Union', 'The outline of closed flat curves taken together. A plane given is what they are laid flat on first.', 'union'],
      ['b.regiondiff', 'Region Difference', 'The outline of closed flat curves with others cut out of them. A plane given is what they are laid flat on first.', 'difference'],
      ['b.regionint', 'Region Intersection', 'The outline of what two sets of closed flat curves both cover. A plane given is what they are laid flat on first.', 'intersection'],
    ] as const
  ).map(([id, name, help, kind]) =>
    compW(
      id,
      name,
      'Solid',
      help,
      kind === 'union' ? [many(C('Curves', 'C')), maybe(PL())] : [many(C('Curves A', 'A')), many(C('Curves B', 'B')), maybe(PL())],
      [O('Result', 'R', 'curve')],
      async (a, ctx) => {
        const at = kind === 'union' ? 1 : 2;
        const lay = a[at] === undefined ? (c: NurbsCurve) => c : (c: NurbsCurve) => transformCurve(c, projection(libPlane(plane(a, at))));
        const made = await ctx.occt<{ curves: NurbsCurve[] }>('regionBoolean', { a: curves(a, 0).map(lay), b: kind === 'union' ? [] : curves(a, 1).map(lay), kind });
        return [made.curves.map(crv)];
      },
    ),
  ),

  /* -------------------------------------------------------------- meshes -- */
  comp(
    'h.box',
    'Mesh Box',
    'Mesh',
    'A box as a mesh of four-sided faces, so many along each of its sides.',
    [
      { ...BX('Base', 'B'), optional: true, default: { t: 'box', plane: XY, x: { a: -5, b: 5 }, y: { a: -5, b: 5 }, z: { a: -5, b: 5 } } },
      I('X Count', 'X', 1),
      I('Y Count', 'Y', 1),
      I('Z Count', 'Z', 1),
    ],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const b = boxRound(a[0] as Value);
      const [nx, ny, nz] = [1, 2, 3].map((k) => Math.max(1, Math.min(500, int(a, k)))) as [number, number, number];
      const vertices: Vec3[] = [];
      const known = new Map<string, number>();
      // Corners are counted along the box, so that neighbouring sides share those on their common edge.
      const corner = (i: number, j: number, k: number): number => {
        const key = `${i},${j},${k}`;
        const had = known.get(key);
        if (had !== undefined) return had;
        const along = (d: { a: number; b: number }, part: number) => d.a + (d.b - d.a) * part;
        const inPlane = add(scale(b.plane.x, along(b.x, i / nx)), scale(b.plane.y, along(b.y, j / ny)));
        vertices.push(add(b.plane.o, add(inPlane, scale(b.plane.z, along(b.z, k / nz)))));
        known.set(key, vertices.length - 1);
        return vertices.length - 1;
      };
      const faces: number[][] = [];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < ny; j++) {
          faces.push([corner(i, j, 0), corner(i, j + 1, 0), corner(i + 1, j + 1, 0), corner(i + 1, j, 0)]);
          faces.push([corner(i, j, nz), corner(i + 1, j, nz), corner(i + 1, j + 1, nz), corner(i, j + 1, nz)]);
        }
      for (let i = 0; i < nx; i++)
        for (let k = 0; k < nz; k++) {
          faces.push([corner(i, 0, k), corner(i + 1, 0, k), corner(i + 1, 0, k + 1), corner(i, 0, k + 1)]);
          faces.push([corner(i, ny, k), corner(i, ny, k + 1), corner(i + 1, ny, k + 1), corner(i + 1, ny, k)]);
        }
      for (let j = 0; j < ny; j++)
        for (let k = 0; k < nz; k++) {
          faces.push([corner(0, j, k), corner(0, j, k + 1), corner(0, j + 1, k + 1), corner(0, j + 1, k)]);
          faces.push([corner(nx, j, k), corner(nx, j + 1, k), corner(nx, j + 1, k + 1), corner(nx, j, k + 1)]);
        }
      return [polyValue({ vertices, faces })];
    },
  ),
  comp(
    'h.sphere',
    'Mesh Sphere',
    'Mesh',
    'A ball of triangles in rows and columns, like a globe.',
    [PL('Base', 'B'), N('Radius', 'R', 5), I('U count', 'U', 24), I('V count', 'V', 12)],
    [O('Mesh', 'M', 'mesh')],
    (a) => [quadsOf(sphereMesh(libPlane(plane(a, 0)), num(a, 1), Math.max(3, int(a, 2)), Math.max(2, int(a, 3))))],
  ),
  comp(
    'h.ico',
    'Mesh Icosphere',
    'Mesh',
    'A ball of triangles all nearly alike, from an icosahedron divided a number of times.',
    [PL('Base', 'B'), N('Radius', 'R', 5), I('Level', 'L', 2)],
    [O('Mesh', 'M', 'mesh')],
    (a) => [meshOf(icoSphere(libPlane(plane(a, 0)), num(a, 1), Math.min(6, Math.max(0, int(a, 2)))))],
  ),
  comp(
    'h.plane',
    'Mesh Plane',
    'Mesh',
    'A rectangle as a mesh of four-sided faces, so many along its width and its height; and its area. A plane is taken as a rectangle of ten by ten round its origin.',
    [{ ...PL('Boundary', 'B'), kind: 'rectangle' }, I('Width count', 'W', 10), I('Height count', 'H', 10)],
    [O('Mesh', 'M', 'mesh'), O('Area', 'A')],
    (a) => {
      const v = a[0];
      const r = v === undefined || (typeof v === 'object' && 't' in v && (v.t === 'plane' || v.t === 'pt')) ? { plane: plane(a, 0), x: { a: -5, b: 5 }, y: { a: -5, b: 5 } } : rectangleOf(curve(a, 0));
      if (!r) throw new Error('The boundary must be a rectangle, or a plane.');
      const [w, h] = [r.x.b - r.x.a, r.y.b - r.y.a];
      const base = libPlane(r.plane);
      const at = { ...base, o: add(base.o, add(scale(base.x, r.x.a), scale(base.y, r.y.a))) };
      return [quadsOf(planeMesh(at, w, h, Math.max(1, Math.min(2000, int(a, 1))), Math.max(1, Math.min(2000, int(a, 2))))), Math.abs(w * h)];
    },
  ),
  comp(
    'h.cylinder',
    'Mesh Cylinder',
    'Mesh',
    'A cylinder (or cone, with two radii) of triangles.',
    [PL('Base', 'B'), N('Bottom radius', 'R0', 5), N('Top radius', 'R1', 5), N('Height', 'H', 10), I('Around', 'N', 24), B('Caps', 'C', true)],
    [O('Mesh', 'M', 'mesh')],
    (a) => [quadsOf(cylinderMesh(libPlane(plane(a, 0)), num(a, 1), num(a, 2), num(a, 3), Math.max(3, int(a, 4)), bool(a, 5)))],
  ),
  comp(
    'h.torus',
    'Mesh Torus',
    'Mesh',
    'A ring of triangles.',
    [PL('Base', 'B'), N('Radius', 'R', 5), N('Tube radius', 'r', 1), I('Around', 'N', 32), I('Round the tube', 'n', 16)],
    [O('Mesh', 'M', 'mesh')],
    (a) => [quadsOf(torusMesh(libPlane(plane(a, 0)), num(a, 1), num(a, 2), Math.max(3, int(a, 3)), Math.max(3, int(a, 4))))],
  ),
  comp(
    'h.construct',
    'Construct Mesh',
    'Mesh',
    'A mesh from its corners, its faces (from Mesh Triangle and Mesh Quad, or as corner numbers, three for each triangle) and, when given, colours for the corners.',
    [many(P('Vertices', 'V')), many(maybe(FC('Faces', 'F'))), maybe(many(COL('Colours', 'C')))],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const list = points(a, 0);
      const given = items(a, 1);
      const colours = items(a, 2).map((v) => rgb01(asColour(v)));
      let faces: number[][];
      if (!given.length) faces = list.length === 4 ? [[0, 1, 2, 3]] : list.length === 3 ? [[0, 1, 2]] : [];
      else if (given.every((v) => typeof v === 'number')) {
        const flat = nums(a, 1).map(Math.round);
        if (flat.length % 3) throw new Error('Give three corner numbers for every triangle, each the place of a vertex in the list.');
        faces = Array.from({ length: flat.length / 3 }, (_, f) => flat.slice(f * 3, f * 3 + 3));
      } else faces = given.map((v) => [...asFace(v)]);
      if (!faces.length) throw new Error('There are no faces.');
      if (faces.some((f) => f.some((k) => !Number.isInteger(k) || k < 0 || k >= list.length))) throw new Error('Give three corner numbers for every triangle, each the place of a vertex in the list.');
      return [polyValue({ vertices: list, faces }, colours.length ? list.flatMap((_, k) => colours[Math.min(k, colours.length - 1)] as [number, number, number]) : undefined)];
    },
  ),
  comp(
    'h.de',
    'Deconstruct Mesh',
    'Mesh',
    'The corners of a mesh, its faces (for Deconstruct Face or Construct Mesh), the colours of its corners when it has any, and the way it faces at each of them.',
    [M()],
    [O('Vertices', 'V', 'point'), O('Faces', 'F', 'face'), O('Colours', 'C', 'colour'), O('Normals', 'N', 'vector')],
    (a) => {
      const p = polyOfValue(a[0] as Value);
      const c = coloursOf(a[0] as Value);
      return [
        p.vertices.map(pt),
        p.faces.map((f) => faceOf(f)),
        c ? p.vertices.map((_, k) => colourText({ r: (c[k * 3] as number) * 255, g: (c[k * 3 + 1] as number) * 255, b: (c[k * 3 + 2] as number) * 255 })) : [],
        vertexNormals(mesh(a, 0)).map(vecOf),
      ];
    },
  ),
  comp(
    'h.surface',
    'Mesh Surface',
    'Mesh',
    'A surface as a mesh of four-sided faces, so many each way. With Equalize they are spread to be about as long as each other along the surface, instead of by its own u and v.',
    [S(), I('U count', 'U', 10), I('V count', 'V', 10), B('Overhang', 'H', false), B('Equalize', 'Q', false)],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const s = surface(a, 0);
      const [nu, nv] = [Math.max(1, int(a, 1)), Math.max(1, int(a, 2))];
      const place = (u: number, v: number): Vec3 => surfacePoint(s, ...uvAt(s, u, v));
      const [us, vs] = bool(a, 4) ? [evenParts(nu, (f) => place(f, 0.5)), evenParts(nv, (f) => place(0.5, f))] : [equalParts(nu), equalParts(nv)];
      const vertices = us.flatMap((u) => vs.map((v) => place(u, v)));
      const faces: number[][] = [];
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
          const k = i * (nv + 1) + j;
          faces.push([k, k + nv + 1, k + nv + 2, k + 1]);
        }
      return [polyValue({ vertices, faces })];
    },
  ),
  compW(
    'h.brep',
    'Mesh Brep',
    'Mesh',
    'A solid or polysurface as triangles that stray from it no further than a tolerance. Settings, from one of the Settings components, say more and go before it.',
    [BR(), N('Tolerance', 'T', 0.05), maybe(T('Settings', 'S'))],
    [O('Mesh', 'M', 'mesh')],
    async (a, ctx) => {
      if (a[2] !== undefined) return [meshOf(await meshedBy(brep(a, 0), meshSettings(a[2] as Value), ctx))];
      const fine = (await ctx.occt<OcShape>('mesh', { brep: brep(a, 0).brep, tolerance: Math.max(1e-6, num(a, 1)) })).mesh;
      return [meshOf(weld({ positions: Array.from(fine.vertices), indices: Array.from(fine.triangles) }, 1e-7))];
    },
  ),
  comp(
    'h.delaunay',
    'Delaunay Mesh',
    'Mesh',
    'Triangles joining points as seen on a plane, none thinner than it need be.',
    [many(P('Points', 'P')), PL('Plane', 'Pl')],
    [O('Mesh', 'M', 'mesh')],
    (a) => [meshOf(delaunay(points(a, 0), libPlane(plane(a, 1))))],
  ),
  comp(
    'h.delaunayedges',
    'Delaunay Edges',
    'Mesh',
    'The edges of the triangles joining points as seen on a plane, and for each point the places of those it is joined to, in a branch of its own.',
    [many(P('Points', 'P')), PL('Plane', 'Pl')],
    [O('Connectivity', 'C', 'integer'), O('Edges', 'E', 'line')],
    (a) => {
      const all = points(a, 0);
      const m = delaunay(all, libPlane(plane(a, 1)));
      const near: Set<number>[] = all.map(() => new Set());
      for (let k = 0; k < m.indices.length; k += 3)
        for (const [i, j] of [
          [0, 1],
          [1, 2],
          [2, 0],
        ] as const) {
          const [p, q] = [m.indices[k + i] as number, m.indices[k + j] as number];
          near[p]?.add(q);
          near[q]?.add(p);
        }
      return [branches(near.map((s) => [...s].sort((p, q) => p - q))), meshEdges(m).map(([p, q]) => lineOf(p, q))];
    },
  ),
  compW(
    'h.voronoi',
    'Voronoi',
    'Mesh',
    'The cell of each point: all of a plane that is nearer to it than to any other, within a boundary (a closed flat curve, or a rectangle well round the points when none is given) and within a radius of the point, if one is given.',
    [many(P('Points', 'P')), maybe(N('Radius', 'R')), maybe(C('Boundary', 'B')), PL('Plane', 'Pl')],
    [O('Cells', 'C', 'curve')],
    async (a, ctx) => {
      const pl = libPlane(plane(a, 3));
      const all = points(a, 0);
      const border = a[2] === undefined ? null : curve(a, 2);
      const flat = [...all.map((p) => toPlane(pl, p)), ...(border ? samples(border, 24).map((q) => toPlane(pl, q.p)) : [])];
      const [lo, hi] = [0, 1].map((k) => flat.map((q) => q[k] as number)).map((l) => [Math.min(...l), Math.max(...l)] as const) as [readonly [number, number], readonly [number, number]];
      const wide = Math.max(lo[1] - lo[0], hi[1] - hi[0], 1e-6);
      const radius = a[1] === undefined ? 0 : Math.max(0, num(a, 1));
      const room = radius || (border ? wide * 0.01 : wide / Math.max(1, Math.sqrt(all.length)));
      const cells = voronoi(all, pl, [lo[0] - room, hi[0] - room], [lo[1] + room, hi[1] + room]).map((cell) => (cell.length > 2 ? polyline([...cell, cell[0] as Vec3]) : null));
      if (!border && !radius) return [cells.filter((c): c is NurbsCurve => c !== null).map(crv)];
      const out: Value[] = [];
      for (const [i, cell] of cells.entries()) {
        let kept = cell ? [cell] : [];
        // Cut down to what the radius and the boundary leave of it.
        for (const by of [radius ? circle(fromPlane(pl, [...toPlane(pl, all[i] as Vec3)].map((v, k) => (k === 2 ? 0 : v)) as unknown as Vec3), pl.z, radius) : null, border])
          if (by && kept.length) kept = (await ctx.occt<{ curves: NurbsCurve[] }>('regionBoolean', { a: kept, b: [by], kind: 'intersection' })).curves;
        out.push(...kept.map(crv));
      }
      return [out];
    },
  ),
  comp(
    'h.hull2',
    'Convex Hull',
    'Mesh',
    'The smallest shape without dents that holds a set of points as seen on a plane: as a polyline on the plane, as one through the points themselves, and the places of those points in the list.',
    [many(P('Points', 'P')), PL('Plane', 'Pl')],
    [O('Hull', 'H', 'curve'), O('Hull (z)', 'Hz', 'curve'), O('Indices', 'I', 'integer')],
    (a) => {
      const all = points(a, 0);
      const pl = libPlane(plane(a, 1));
      const flat = all.map((p) => toPlane(pl, p));
      const order = hullOrder(flat.map((p) => [p[0], p[1]]));
      if (order.length < 3) throw new Error('A hull needs three points at least, not all in a line.');
      const ring = (f: (i: number) => Vec3) => crv(polyline([...order, order[0] as number].map(f)));
      return [ring((i) => fromPlane(pl, [(flat[i] as Vec3)[0], (flat[i] as Vec3)[1], 0])), ring((i) => all[i] as Vec3), order];
    },
  ),
  comp('h.hull', 'Convex Hull 3D', 'Mesh', 'The smallest shape without dents that holds a set of points in space, as a mesh.', [many(P('Points', 'P'))], [O('Hull', 'H', 'mesh')], (a) => [
    meshOf(convexHull(points(a, 0))),
  ]),
  comp('h.join', 'Mesh Join', 'Mesh', 'Several meshes made one; their colours stay when all of them have some.', [many(M('Meshes', 'M'))], [O('Mesh', 'M', 'mesh')], (a) => [
    joinFaced(items(a, 0).map(asFaced)),
  ]),
  comp('h.disjoint', 'Disjoint Mesh', 'Mesh', 'A mesh as its separate pieces.', [M()], [O('Meshes', 'M', 'mesh')], (a) => [splitDisjoint(weld(mesh(a, 0), 1e-9)).map(meshOf)]),
  comp(
    'h.weld',
    'Weld Mesh',
    'Mesh',
    'A mesh whose faces share their corners again wherever they meet at no more than an angle (in radians): shaded as one smooth surface there.',
    [M(), N('Angle', 'A', Math.PI / 8)],
    [O('Result', 'R', 'mesh')],
    (a) => {
      const w = weldAt(mesh(a, 0), num(a, 1));
      return [regrouped(a[0] as Value, { positions: w.positions, indices: w.indices })];
    },
  ),
  comp(
    'h.unweld',
    'Unweld Mesh',
    'Mesh',
    'A mesh whose faces no longer share corners where they meet at more than an angle (radians), so that its creases show sharp; at 0 every face stands by itself.',
    [M(), N('Angle', 'A', 0)],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      if (num(a, 1) > 0) return [regrouped(a[0] as Value, unweldAt(mesh(a, 0), num(a, 1)))];
      const poly = polyOfValue(a[0] as Value);
      let next = 0;
      return [polyValue({ vertices: poly.faces.flatMap((f) => f.map((v) => poly.vertices[v] as Vec3)), faces: poly.faces.map((f) => f.map(() => next++)) })];
    },
  ),
  comp('h.flip', 'Flip Mesh', 'Mesh', 'A mesh turned inside out.', [M()], [O('Mesh', 'M', 'mesh')], (a) => {
    const poly = polyOfValue(a[0] as Value);
    return [polyValue({ vertices: poly.vertices, faces: poly.faces.map((f) => [f[0] as number, ...f.slice(1).reverse()]) }, coloursOf(a[0] as Value))];
  }),
  comp('h.unify', 'Unify Mesh', 'Mesh', 'A mesh with all its triangles facing the same way as their neighbours.', [M()], [O('Mesh', 'M', 'mesh')], (a) => [meshOf(unifyNormals(mesh(a, 0)))]),
  comp(
    'h.smooth',
    'Smooth Mesh',
    'Mesh',
    'A mesh with each corner drawn towards the middle of its neighbours, a number of times; none further than a limit, if one is given.',
    [M(), N('Strength', 'S', 0.5), B('Skip naked', 'N', true), I('Iterations', 'I', 5), maybe(N('Displacement limit', 'L'))],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const m = weld(mesh(a, 0), 1e-9 * Math.max(1, sizeOf(mesh(a, 0))));
      const made = smoothMesh(m, Math.max(1, int(a, 3)), Math.min(1, Math.max(0, num(a, 1))), bool(a, 2));
      if (a[4] === undefined || made.positions.length !== m.positions.length) return [meshOf(made)];
      const most = Math.max(0, num(a, 4));
      const positions = [...made.positions];
      for (let i = 0; i < positions.length; i += 3) {
        const d: Vec3 = [0, 1, 2].map((k) => (positions[i + k] as number) - (m.positions[i + k] as number)) as Vec3;
        const l = length(d);
        if (l > most) for (let k = 0; k < 3; k++) positions[i + k] = (m.positions[i + k] as number) + ((d[k] as number) * most) / l;
      }
      return [meshOf({ ...made, positions })];
    },
  ),
  comp('h.subdivide', 'Subdivide Mesh', 'Mesh', 'A mesh with every triangle cut into four.', [M(), I('Times', 'N', 1)], [O('Mesh', 'M', 'mesh')], (a) => {
    let m = mesh(a, 0);
    for (let k = 0; k < Math.min(5, Math.max(1, int(a, 1))); k++) m = subdivideMesh(m);
    return [meshOf(m)];
  }),
  comp(
    'h.offset',
    'Offset Mesh',
    'Mesh',
    'A mesh moved off along its normals; or, as a solid, with the space between closed.',
    [M(), N('Distance', 'D', 1), B('Solid', 'S', false)],
    [O('Mesh', 'M', 'mesh')],
    (a) => [meshOf(offsetMesh(weld(mesh(a, 0), 1e-9), num(a, 1), bool(a, 2)))],
  ),
  comp('h.extrude', 'Mesh Extrude', 'Mesh', 'A mesh pulled along a vector into a closed shape.', [M(), V('Direction', 'D', [0, 0, 1])], [O('Mesh', 'M', 'mesh')], (a) => [
    meshOf(extrudeMesh(weld(mesh(a, 0), 1e-9), vec(a, 1))),
  ]),
  comp('h.fill', 'Fill Mesh Holes', 'Mesh', 'A mesh with its holes closed by triangles.', [M()], [O('Mesh', 'M', 'mesh')], (a) => [meshOf(fillHoles(weld(mesh(a, 0), 1e-9)))]),
  {
    id: 'h.reduce',
    name: 'Reduce Mesh',
    category: 'Mesh',
    help: 'A mesh with fewer triangles: the share to keep, from 0 to 1.',
    inputs: [M(), N('Keep', 'K', 0.5)],
    outputs: [O('Mesh', 'M', 'mesh')],
    solve: async (a) => [meshOf(await reduceMesh(weld(mesh(a, 0), 1e-9), Math.min(1, Math.max(0.01, num(a, 1)))))],
  },
  comp('h.area', 'Mesh Area', 'Mesh', 'The area of all a mesh’s triangles.', [M()], [O('Area', 'A', 'number')], (a) => [meshArea(mesh(a, 0))]),
  comp(
    'h.volume',
    'Mesh Volume',
    'Mesh',
    'The volume a closed mesh holds, the middle of that volume, and whether the mesh is closed.',
    [M()],
    [O('Volume', 'V', 'number'), O('Centroid', 'C', 'point'), O('Closed', 'c', 'boolean')],
    (a) => {
      const m = weld(mesh(a, 0), 1e-9);
      const v = meshVolume(m);
      return [Math.abs(v.volume), pt(v.centroid), isClosedMesh(m)];
    },
  ),
  comp(
    'h.edges',
    'Mesh Edges',
    'Mesh',
    'The edges of a mesh by how many faces meet at each: one (its open border, as polylines round each opening), two, or more; and all of them.',
    [M()],
    [O('Naked edges', 'E1', 'curve'), O('Interior edges', 'E2', 'line'), O('Non-manifold edges', 'E3', 'line'), O('All edges', 'E', 'line')],
    (a) => {
      const m = weld(mesh(a, 0), 1e-9);
      const used = meshEdgesBy(m);
      const lines = (keep: (n: number) => boolean) => used.filter((e) => keep(e.count)).map((e) => lineOf(e.a, e.b));
      return [nakedEdges(m).map((loop) => crv(polyline(loop))), lines((n) => n === 2), lines((n) => n > 2), lines(() => true)];
    },
  ),
  comp('h.facenormals', 'Face Normals', 'Mesh', 'The middle of each triangle of a mesh, and the way it faces.', [M()], [O('Centres', 'C', 'point'), O('Normals', 'N', 'vector')], (a) => {
    const m = mesh(a, 0);
    const n = m.indices.length / 3;
    return [Array.from({ length: n }, (_, f) => pt(faceCentre(m, f))), Array.from({ length: n }, (_, f) => vecOf(faceNormalOf(m, f)))];
  }),
  comp('h.faceboundaries', 'Face Boundaries', 'Mesh', 'Each triangle of a mesh as a closed polyline.', [M()], [O('Boundaries', 'B', 'curve')], (a) => {
    const m = mesh(a, 0);
    return [Array.from({ length: m.indices.length / 3 }, (_, f) => crv(polyline([...triangle(m, f), triangle(m, f)[0]])))];
  }),
  comp(
    'h.closest',
    'Mesh Closest Point',
    'Mesh',
    'The point of a mesh nearest to a point, which triangle it is on, the distance, and the place on the mesh as Mesh Eval reads it.',
    [P('Point', 'P'), M()],
    [O('Point', 'P', 'point'), O('Index', 'I', 'integer'), O('Distance', 'D', 'number'), O('Parameter', 'Pa', 'text')],
    (a) => {
      const r = closestPlace(mesh(a, 1), point(a, 0));
      return [pt(r.point), r.face, r.distance, r.place];
    },
  ),
  comp(
    'h.inside',
    'Mesh Inclusion',
    'Mesh',
    'Whether a point lies inside a closed mesh; one on its skin is inside unless Strict says otherwise.',
    [M(), P('Point', 'P'), B('Strict', 'S', false)],
    [O('Inside', 'I', 'boolean')],
    (a) => {
      const m = weld(mesh(a, 0), 1e-9);
      const near = closestOnMesh(m, point(a, 1)).distance < 1e-6 * Math.max(1, sizeOf(m));
      return [near ? !bool(a, 2) : insideMesh(m, point(a, 1))];
    },
  ),
  comp(
    'h.cull',
    'Cull Faces',
    'Mesh',
    'A mesh with triangles left out by a pattern of true (keep) and false, repeated along its faces.',
    [M(), many(B('Cull pattern', 'P', true))],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const pattern = items(a, 1).map((v) => v === true || v === 1 || v === 'true' || v === 'True');
      return [meshOf(keepFaces(mesh(a, 0), (f) => pattern[f % Math.max(1, pattern.length)] ?? true))];
    },
  ),
  {
    id: 'h.union',
    name: 'Mesh Union',
    category: 'Mesh',
    help: 'Two closed meshes made one, with what was inside both taken out.',
    inputs: [M('Mesh A', 'A'), M('Mesh B', 'B')],
    outputs: [O('Result', 'R', 'mesh')],
    solve: async (a) => [meshOf(await meshBoolean(weld(mesh(a, 0), 1e-9), weld(mesh(a, 1), 1e-9), 'union'))],
  },
  {
    id: 'h.difference',
    name: 'Mesh Difference',
    category: 'Mesh',
    help: 'A closed mesh with another cut out of it.',
    inputs: [M('Mesh A', 'A'), M('Mesh B', 'B')],
    outputs: [O('Result', 'R', 'mesh')],
    solve: async (a) => [meshOf(await meshBoolean(weld(mesh(a, 0), 1e-9), weld(mesh(a, 1), 1e-9), 'difference'))],
  },
  {
    id: 'h.intersection',
    name: 'Mesh Intersection',
    category: 'Mesh',
    help: 'What two closed meshes both hold.',
    inputs: [M('Mesh A', 'A'), M('Mesh B', 'B')],
    outputs: [O('Result', 'R', 'mesh')],
    solve: async (a) => [meshOf(await meshBoolean(weld(mesh(a, 0), 1e-9), weld(mesh(a, 1), 1e-9), 'intersection'))],
  },

  /* ------------------------------------------------------- intersections -- */
  comp(
    'i.cc',
    'Curve | Curve',
    'Intersect',
    'Where two curves cross: the points, and the parameter of each curve there.',
    [C('Curve A', 'A'), C('Curve B', 'B')],
    [O('Points', 'P', 'point'), O('Parameters A', 'tA', 'number'), O('Parameters B', 'tB', 'number')],
    (a) => {
      const hits = curveCurveIntersections(curve(a, 0), curve(a, 1));
      return [hits.map((h) => pt(h.point)), hits.map((h) => h.ua), hits.map((h) => h.ub)];
    },
  ),
  comp('i.self', 'Curve | Self', 'Intersect', 'Where a curve crosses itself: the points, and the two parameters at each.', [C()], [O('Points', 'P', 'point'), O('Parameters', 't', 'number')], (a) => {
    const hits = selfIntersections(curve(a, 0));
    return [hits.map((h) => pt(h.point)), hits.flatMap((h) => [h.ua, h.ub])];
  }),
  comp(
    'i.mcx',
    'Multiple Curves',
    'Intersect',
    'Where any two of a set of curves cross: the points, and which two curves meet at each.',
    [many(C('Curves', 'C'))],
    [O('Points', 'P', 'point'), O('Index A', 'iA', 'integer'), O('Index B', 'iB', 'integer'), O('Param A', 'tA', 'number'), O('Param B', 'tB', 'number')],
    (a) => {
      const list = curves(a, 0);
      const out: [Value[], number[], number[], number[], number[]] = [[], [], [], [], []];
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++)
          for (const h of curveCurveIntersections(list[i] as NurbsCurve, list[j] as NurbsCurve)) {
            out[0].push(pt(h.point));
            out[1].push(i);
            out[2].push(j);
            out[3].push(h.ua);
            out[4].push(h.ub);
          }
      return out;
    },
  ),
  comp(
    'i.cp',
    'Curve | Plane',
    'Intersect',
    'Where a curve passes through a plane: the points, the curve’s parameters, and the points’ coordinates in the plane.',
    [C(), PL()],
    [O('Points', 'P', 'point'), O('Parameters', 't', 'number'), O('UV', 'uv', 'point')],
    (a) => {
      const pl = libPlane(plane(a, 1));
      const t = curvePlaneIntersections(curve(a, 0), pl);
      const hits = t.map((u) => curvePoint(curve(a, 0), u));
      return [pts(hits), t, hits.map((p) => pt([toPlane(pl, p)[0], toPlane(pl, p)[1], 0]))];
    },
  ),
  comp(
    'i.ll',
    'Line | Line',
    'Intersect',
    'Where two lines (carried on without end) come nearest: how far along each, and the points; they cross if the points are the same.',
    [C('Line 1', 'A'), C('Line 2', 'B')],
    [O('Parameter A', 'tA', 'number'), O('Parameter B', 'tB', 'number'), O('Point A', 'pA', 'point'), O('Point B', 'pB', 'point')],
    (a) => {
      const [p1, p2] = curveDomain(curve(a, 0)).map((u) => curvePoint(curve(a, 0), u)) as [Vec3, Vec3];
      const [q1, q2] = curveDomain(curve(a, 1)).map((u) => curvePoint(curve(a, 1), u)) as [Vec3, Vec3];
      const [d1, d2, r] = [sub(p2, p1), sub(q2, q1), sub(p1, q1)];
      const [aa, bb, cc, dd, ee] = [dot(d1, d1), dot(d1, d2), dot(d2, d2), dot(d1, r), dot(d2, r)];
      const den = aa * cc - bb * bb;
      if (Math.abs(den) < 1e-18) throw new Error('The lines run the same way and never come nearer.');
      const s = (bb * ee - cc * dd) / den;
      const t = (aa * ee - bb * dd) / den;
      return [s, t, pt(add(p1, scale(d1, s))), pt(add(q1, scale(d2, t)))];
    },
  ),
  comp(
    'i.lp',
    'Line | Plane',
    'Intersect',
    'Where a line (carried on without end) meets a plane: the point, how far along the line it is, and its coordinates in the plane.',
    [C('Line', 'L'), PL()],
    [O('Point', 'P', 'point'), O('Parameter', 't', 'number'), O('UV', 'uv', 'point')],
    (a) => {
      const [p, q] = curveDomain(curve(a, 0)).map((u) => curvePoint(curve(a, 0), u)) as [Vec3, Vec3];
      const pl = libPlane(plane(a, 1));
      const along = dot(sub(q, p), pl.z);
      if (Math.abs(along) < 1e-15) throw new Error('The line runs along the plane and never meets it.');
      const t = dot(sub(pl.o, p), pl.z) / along;
      const hit = add(p, scale(sub(q, p), t));
      return [pt(hit), t, pt([toPlane(pl, hit)[0], toPlane(pl, hit)[1], 0])];
    },
  ),
  comp('i.pp', 'Plane | Plane', 'Intersect', 'The line in which two planes meet.', [PL('Plane A', 'A'), PL('Plane B', 'B')], [O('Line', 'L', 'curve')], (a) => {
    const [p, q] = [plane(a, 0), plane(a, 1)];
    const d = cross(p.z, q.z);
    if (length(d) < 1e-12) throw new Error('The planes are parallel and never meet.');
    // A point on both planes, nearest the first plane's origin.
    const side = cross(d, p.z);
    const t = dot(sub(q.o, p.o), q.z) / dot(side, q.z);
    const at = add(p.o, scale(side, t));
    return [crv(polyline([sub(at, scale(unit(d), 50)), add(at, scale(unit(d), 50))]))];
  }),
  comp('i.ppp', 'Plane | Plane | Plane', 'Intersect', 'The point where three planes meet.', [PL('Plane A', 'A'), PL('Plane B', 'B'), PL('Plane C', 'C')], [O('Point', 'Pt', 'point')], (a) => {
    const [p, q, r] = [plane(a, 0), plane(a, 1), plane(a, 2)];
    const den = dot(p.z, cross(q.z, r.z));
    if (Math.abs(den) < 1e-12) throw new Error('The three planes do not meet in one point.');
    const sum = add(add(scale(cross(q.z, r.z), dot(p.o, p.z)), scale(cross(r.z, p.z), dot(q.o, q.z))), scale(cross(p.z, q.z), dot(r.o, r.z)));
    return [pt(scale(sum, 1 / den))];
  }),
  compW('i.bp', 'Brep | Plane', 'Intersect', 'The curves in which a plane cuts a solid or surface.', [G('Brep', 'B'), PL()], [O('Curves', 'C', 'curve'), O('Points', 'P', 'point')], async (a, ctx) => {
    const size = Math.max(10, ...reach(a[0] as Value).map((p) => dist(p, plane(a, 1).o))) * 4;
    const [cut] = await ctx.occt<{ curves: NurbsCurve[]; points: Vec3[] }[]>('sections', { items: [ref(a[0] as Value)], planes: [libPlane(plane(a, 1))], size });
    return [(cut?.curves ?? []).map(crv), pts(cut?.points ?? [])];
  }),
  compW(
    'i.bc',
    'Brep | Curve',
    'Intersect',
    'Where a curve passes through a solid or surface: the points, and any stretches where it runs along it.',
    [G('Brep', 'B'), C()],
    [O('Curves', 'C', 'curve'), O('Points', 'P', 'point')],
    async (a, ctx) => {
      const found = await occtCurves(ctx, 'intersect', { items: [ref(a[0] as Value), { curve: curve(a, 1) }] });
      return [found.curves.map(crv), pts(found.points)];
    },
  ),
  compW(
    'i.contour',
    'Contour',
    'Intersect',
    'Curves cut through a solid, surface or mesh by planes a set distance apart, square to a direction, starting from a point: a branch for each plane.',
    [G('Shape', 'S'), P('Start', 'P', [0, 0, 0]), V('Direction', 'N', [0, 0, 1]), N('Distance', 'D', 1)],
    [O('Contours', 'C', 'curve')],
    async (a, ctx) => {
      const n = unit(vec(a, 2));
      const step = Math.max(1e-9, num(a, 3));
      const all = reach(a[0] as Value);
      const heights = all.map((p) => dot(sub(p, point(a, 1)), n));
      const planes = [];
      for (let k = Math.ceil(Math.min(...heights) / step - 1e-9); k * step <= Math.max(...heights) + 1e-9 && planes.length < 2000; k++)
        planes.push(planeFromNormal(add(point(a, 1), scale(n, k * step)), n));
      const size = Math.max(10, ...all.map((p) => dist(p, point(a, 1)))) * 4;
      return [branches(await cutsOf(a[0] as Value, planes, size, ctx))];
    },
  ),
  comp('i.mp', 'Mesh | Plane', 'Intersect', 'The polylines in which a plane cuts a mesh.', [M(), PL()], [O('Sections', 'S', 'curve')], (a) => [
    meshSection(weld(mesh(a, 0), 1e-9), libPlane(plane(a, 1)))
      .filter((l) => l.length > 1)
      .map((l) => crv(polyline(l))),
  ]),
  comp(
    'i.mr',
    'Mesh | Ray',
    'Intersect',
    'Where a ray from a point in a direction first strikes a mesh: the point, whether it struck, and how far it went.',
    [M(), P('Point', 'P'), V('Direction', 'D', [0, 0, -1])],
    [O('Point', 'X', 'point'), O('Hit', 'H', 'boolean'), O('Distance', 'd', 'number')],
    (a) => {
      const hit = rayMesh(mesh(a, 0), point(a, 1), unit(vec(a, 2)));
      return [hit ? pt(hit.point) : undefined, Boolean(hit), hit?.distance ?? 0];
    },
  ),
  comp('i.mm', 'Mesh | Mesh', 'Intersect', 'The polylines in which two meshes cut each other.', [M('Mesh A', 'A'), M('Mesh B', 'B')], [O('Intersections', 'X', 'curve')], (a) => [
    meshIntersections(mesh(a, 0), mesh(a, 1))
      .filter((l) => l.length > 1)
      .map((l) => crv(polyline(l))),
  ]),
  comp(
    'i.meshcontour',
    'Mesh Contour',
    'Intersect',
    'Polylines cut through a mesh by planes a set distance apart, square to a direction, starting from a point: a branch for each plane.',
    [M(), P('Start', 'P', [0, 0, 0]), V('Direction', 'N', [0, 0, 1]), N('Distance', 'D', 1)],
    [O('Contours', 'C', 'curve')],
    (a) => {
      const m = weld(mesh(a, 0), 1e-9);
      const n = unit(vec(a, 2));
      const step = Math.max(1e-9, num(a, 3));
      const heights = vertices(m).map((p) => dot(sub(p, point(a, 1)), n));
      const out: Value[][] = [];
      for (let k = Math.ceil(Math.min(...heights) / step - 1e-9); k * step <= Math.max(...heights) + 1e-9 && out.length < 100000; k++)
        out.push(
          meshSection(m, planeFromNormal(add(point(a, 1), scale(n, k * step)), n))
            .filter((loop) => loop.length > 1)
            .map((loop) => crv(polyline(loop))),
        );
      return [branches(out)];
    },
  ),

  /* ---------------------------------------------------------- transforms -- */
  moved('orient', 'Orient', 'Geometry carried from one plane to another, as if the first plane were laid on the second.', [PL('Source', 'A'), PL('Target', 'B')], (a) =>
    planeToPlane(libPlane(plane(a, 1)), libPlane(plane(a, 2))),
  ),
  moved(
    'rotate3d',
    'Rotate 3D',
    'Geometry turned about an axis through a point, by an angle in radians.',
    [N('Angle', 'A', Math.PI / 2), P('Centre', 'C', [0, 0, 0]), V('Axis', 'X', [0, 0, 1])],
    (a) => rotation(point(a, 2), vec(a, 3), num(a, 1)),
  ),
  moved('rotaxis', 'Rotate Axis', 'Geometry turned about a line, by an angle in radians.', [N('Angle', 'A', Math.PI / 2), C('Axis', 'X')], (a) => {
    const [p, q] = curveDomain(curve(a, 2)).map((u) => curvePoint(curve(a, 2), u)) as [Vec3, Vec3];
    return rotation(p, sub(q, p), num(a, 1));
  }),
  moved(
    'rotdir',
    'Rotate Direction',
    'Geometry turned about a point so that one direction comes to lie along another.',
    [P('Centre', 'C', [0, 0, 0]), V('From', 'F', [1, 0, 0]), V('To', 'T', [0, 1, 0])],
    (a) => {
      const [f, t] = [unit(vec(a, 2)), unit(vec(a, 3))];
      const axis = cross(f, t);
      if (length(axis) < 1e-12) return dot(f, t) > 0 ? translation([0, 0, 0]) : rotation(point(a, 1), Math.abs(f[2]) < 0.9 ? cross(f, [0, 0, 1]) : cross(f, [1, 0, 0]), Math.PI);
      return rotation(point(a, 1), axis, Math.acos(Math.min(1, Math.max(-1, dot(f, t)))));
    },
  ),
  moved(
    'scalenu',
    'Scale NU',
    'Geometry stretched by a different factor along each axis of a plane (solids only by the same factor every way).',
    [PL(), N('Scale X', 'X', 1), N('Scale Y', 'Y', 1), N('Scale Z', 'Z', 1)],
    (a) => scalingIn(libPlane(plane(a, 1)), num(a, 2), num(a, 3), num(a, 4)),
  ),
  moved(
    'shear',
    'Shear',
    'Geometry leaned over: a plane stays put, a point off it (the grip) goes to another (the target) as far from the plane, and everything goes with it.',
    [PL('Base', 'P'), P('Grip', 'Gr', [0, 0, 1]), P('Target', 'T', [1, 0, 1])],
    (a) => {
      const { o, z } = plane(a, 1);
      const [from, to] = [point(a, 2), point(a, 3)];
      const height = dot(sub(from, o), z);
      if (Math.abs(height) < 1e-12) throw new Error('The grip must lie off the plane.');
      const slide = sub(to, from);
      const flat = sub(slide, scale(z, dot(slide, z)));
      return shear(o, z, length(flat) > 1e-12 ? unit(flat) : unit(plane(a, 1).x), length(flat) / height);
    },
  ),
  moved('project', 'Project', 'Geometry laid flat on a plane.', [PL()], (a) => projection(libPlane(plane(a, 1)))),
  moved('projectalong', 'Project Along', 'Geometry moved along a direction until it lies on a plane.', [PL(), V('Direction', 'D', [0, 0, 1])], (a) => {
    const pl = plane(a, 1);
    const d = unit(vec(a, 2));
    const along = dot(d, pl.z);
    if (Math.abs(along) < 1e-12) throw new Error('The direction runs along the plane and never meets it.');
    // p' = p − d · ((p − o) · n) / (d · n)
    const m: number[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) m.push((r === c ? 1 : 0) - ((d[r] as number) * (pl.z[c] as number)) / along);
      m.push(((d[r] as number) * dot(pl.o, pl.z)) / along);
    }
    return [...m, 0, 0, 0, 1];
  }),
  moved(
    'obscura',
    'Camera Obscura',
    'Geometry turned upside down and back to front through a point, as a pinhole throws a picture, and sized by a factor.',
    [P('Point', 'P', [0, 0, 0]), N('Factor', 'F', 1)],
    (a) => scaling(point(a, 1), -num(a, 2)),
  ),
  compW(
    't.rectarray',
    'Rectangular Array',
    'Transform',
    'Copies of geometry in rows and columns, as far apart as the sides of a rectangle (the cell).',
    [G(), C('Cell', 'C'), I('X count', 'X', 3), I('Y count', 'Y', 3)],
    COPIES_OUT,
    async (a, ctx) => {
      const [x, y] = cellOf(curve(a, 1));
      const list: Matrix[] = [];
      for (let i = 0; i < Math.max(1, int(a, 2)); i++) for (let j = 0; j < Math.max(1, int(a, 3)); j++) list.push(translation(add(scale(x, i), scale(y, j))));
      return copiesOf(a[0] as Value, list, ctx);
    },
  ),
  compW(
    't.boxarray',
    'Box Array',
    'Transform',
    'Copies of geometry in rows, columns and layers, as far apart as the sides of a box (the cell).',
    [G(), BX('Cell', 'C'), I('X count', 'X', 2), I('Y count', 'Y', 2), I('Z count', 'Z', 2)],
    COPIES_OUT,
    async (a, ctx) => {
      const { plane: pl, x, y, z } = await boxOf(a[1] as Value, ctx);
      const [dx, dy, dz] = [scale(pl.x, x.b - x.a), scale(pl.y, y.b - y.a), scale(pl.z, z.b - z.a)];
      const list: Matrix[] = [];
      for (let i = 0; i < Math.max(1, int(a, 2)); i++)
        for (let j = 0; j < Math.max(1, int(a, 3)); j++) for (let k = 0; k < Math.max(1, int(a, 4)); k++) list.push(translation(add(add(scale(dx, i), scale(dy, j)), scale(dz, k))));
      return copiesOf(a[0] as Value, list, ctx);
    },
  ),
  compW(
    't.curvearray',
    'Curve Array',
    'Transform',
    'Copies of geometry set out along a curve at equal steps of its length, each moved as the curve’s start moves to that place.',
    [G(), C(), I('Count', 'N', 10)],
    COPIES_OUT,
    async (a, ctx) => {
      const c = curve(a, 1);
      const total = curveLength(c);
      const n = Math.max(2, int(a, 2));
      const start = curvePoint(c, curveDomain(c)[0]);
      return copiesOf(
        a[0] as Value,
        Array.from({ length: n }, (_, k) => translation(sub(curvePoint(c, paramAtLength(c, (total * k) / (n - 1))), start))),
        ctx,
      );
    },
  ),
  compW(
    't.kaleidoscope',
    'Kaleidoscope',
    'Transform',
    'Geometry repeated round a plane’s z axis, every other copy mirrored, as in a kaleidoscope.',
    [G(), PL(), I('Segments', 'S', 6)],
    COPIES_OUT,
    async (a, ctx) => {
      const pl = plane(a, 1);
      const n = Math.max(1, int(a, 2));
      const list: Matrix[] = [];
      for (let k = 0; k < n; k++) {
        const turn = rotation(pl.o, pl.z, (2 * Math.PI * k) / n);
        // The mirror stands along the plane's x axis, turned half a segment on.
        list.push(turn, multiply(turn, mirror(pl.o, pl.y)));
      }
      return copiesOf(a[0] as Value, list, ctx);
    },
  ),
  compW(
    't.twist',
    'Twist',
    'Transform',
    'Geometry twisted about an axis: nothing at the axis’s start, the whole angle (in radians) at its end. What lies beyond the ends goes with them, or with Infinite twists on.',
    [G(), C('Axis', 'X'), N('Angle', 'A', Math.PI / 2), B('Infinite', 'I', false)],
    [O('Geometry', 'G', 'geometry')],
    async (a, ctx) => {
      const [p, q] = curveDomain(curve(a, 1)).map((u) => curvePoint(curve(a, 1), u)) as [Vec3, Vec3];
      return [await warped(a[0] as Value, twist(p, q, num(a, 2), bool(a, 3)), ctx)];
    },
  ),
  compW(
    't.taper',
    'Taper',
    'Transform',
    'Geometry narrowed or widened along an axis, by its size round the axis at the start and at the end. Flat does it one way only, across the axis; with Infinite it goes on beyond the ends.',
    [G(), C('Axis', 'X'), N('Start radius', 'R0', 1), N('End radius', 'R1', 0.5), B('Flat', 'F', false), B('Infinite', 'I', false)],
    [O('Geometry', 'G', 'geometry')],
    async (a, ctx) => {
      const [p, q] = curveDomain(curve(a, 1)).map((u) => curvePoint(curve(a, 1), u)) as [Vec3, Vec3];
      const start = num(a, 2);
      if (Math.abs(start) < 1e-12) throw new Error('The start radius cannot be nothing.');
      return [await warped(a[0] as Value, taper(p, q, 1, num(a, 3) / start, { flat: bool(a, 4), infinite: bool(a, 5) }), ctx)];
    },
  ),
  compW(
    't.bend',
    'Bend Deform',
    'Transform',
    'Geometry bent: the straight line between the ends of an arc is curved into that arc, and the geometry goes with it.',
    [G(), C('Bending arc', 'B')],
    [O('Geometry', 'G', 'geometry')],
    async (a, ctx) => {
      const c = curve(a, 1);
      const info = circleOf(c, 1e-5);
      if (!info || info.closed) throw new Error('The bending arc must be an arc.');
      // The spine is as long as the arc and sets out along it, so that nothing is stretched.
      const from = curveStartPoint(c);
      const to = add(from, scale(curveTangent(c, curveDomain(c)[0]), curveLength(c)));
      return [await warped(a[0] as Value, bend(from, to, curveEndPoint(c)), ctx)];
    },
  ),
  compW(
    't.flow',
    'Flow',
    'Transform',
    'Geometry carried from along one curve to along another; either can be taken from its other end, and Stretch makes the one curve’s length fill the other’s.',
    [G(), C('Base Curve', 'C0'), C('Target Curve', 'C1'), B('Reverse Base', 'R0', false), B('Reverse Target', 'R1', false), B('Stretch', 'S', false)],
    [O('Geometry', 'G', 'geometry')],
    async (a, ctx) => {
      const way = (k: number, turned: number) => (bool(a, turned) ? reverseCurve(curve(a, k)) : curve(a, k));
      return [await warped(a[0] as Value, flow(way(1, 3), way(2, 4), bool(a, 5)), ctx)];
    },
  ),
  compW(
    't.movetoplane',
    'Move To Plane',
    'Transform',
    'Geometry moved straight towards a plane until it touches it: down onto it when it lies above (unless Above is off), up to it when it lies below (unless Below is off). What already touches the plane stays.',
    [G(), PL('Plane', 'P'), B('Above', 'A', true), B('Below', 'B', true)],
    [O('Geometry', 'G', 'geometry'), O('Transform', 'X', 'transform')],
    async (a, ctx) => {
      const pl = plane(a, 1);
      const v = a[0] as Value;
      const heights = valuePoints(v).map((p) => dot(sub(p, pl.o), pl.z));
      if (!heights.length) throw new Error('That has no place in space to be moved from.');
      const [lo, hi] = [Math.min(...heights), Math.max(...heights)];
      const m = translation(scale(pl.z, lo > 0 && bool(a, 2) ? -lo : hi < 0 && bool(a, 3) ? -hi : 0));
      return [await moveValue(v, m, ctx), { t: 'xform', m }];
    },
  ),

  /* -------------------------------------------------------------- colours -- */
  comp(
    'd.rgb',
    'Colour RGB',
    'Display',
    'A colour from red, green and blue, and how solid it is (alpha), each from 0 to 255.',
    [N('Alpha', 'A', 255), N('Red', 'R', 255), N('Green', 'G', 128), N('Blue', 'B', 0)],
    [O('Colour', 'C', 'colour')],
    (a) => [colourText({ a: num(a, 0), r: num(a, 1), g: num(a, 2), b: num(a, 3) })],
  ),
  comp(
    'd.hsl',
    'Colour HSL',
    'Display',
    'A colour from its hue, saturation and lightness, and how solid it is (alpha), each from 0 to 1.',
    [N('Alpha', 'A', 1), N('Hue', 'H', 0.6), N('Saturation', 'S', 0.8), N('Lightness', 'L', 0.5)],
    [O('Colour', 'C', 'colour')],
    (a) => {
      const [h, s, l] = [((num(a, 1) % 1) + 1) % 1, Math.min(1, Math.max(0, num(a, 2))), Math.min(1, Math.max(0, num(a, 3)))];
      const f = (n: number) => {
        const k = (n + h * 12) % 12;
        return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      };
      return [colourText({ r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a: Math.min(1, Math.max(0, num(a, 0))) * 255 })];
    },
  ),
  comp(
    'd.split',
    'Split RGB',
    'Display',
    'A colour as its red, green and blue, each from 0 to 255.',
    [T('Colour', 'C', '#1971c2')],
    [O('Red', 'R', 'integer'), O('Green', 'G', 'integer'), O('Blue', 'B', 'integer')],
    (a) => [...rgbOf(text(a, 0))],
  ),
  comp(
    'd.blend',
    'Blend Colours',
    'Display',
    'A colour between two others: at factor 0 the first, at 1 the second.',
    [T('Colour A', 'A', '#1971c2'), T('Colour B', 'B', '#e03131'), N('Factor', 'F', 0.5)],
    [O('Colour', 'C', 'text')],
    (a) => {
      const [x, y] = [rgbOf(text(a, 0)), rgbOf(text(a, 1))];
      const t = Math.min(1, Math.max(0, num(a, 2)));
      return [hex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t)];
    },
  ),
  comp(
    'd.gradient',
    'Gradient',
    'Display',
    'A colour for a number between two limits: from blue at the lower through green and yellow to red at the upper.',
    [N('Lower limit', 'L0', 0), N('Upper limit', 'L1', 1), N('Parameter', 't', 0.5)],
    [O('Colour', 'C', 'text')],
    (a) => {
      const span = num(a, 1) - num(a, 0);
      const t = Math.min(1, Math.max(0, span === 0 ? 0 : (num(a, 2) - num(a, 0)) / span)) * (STOPS.length - 1);
      const i = Math.min(STOPS.length - 2, Math.floor(t));
      const [lo, hi] = [STOPS[i] as [number, number, number], STOPS[i + 1] as [number, number, number]];
      return [hex(lo[0] + (hi[0] - lo[0]) * (t - i), lo[1] + (hi[1] - lo[1]) * (t - i), lo[2] + (hi[2] - lo[2]) * (t - i))];
    },
  ),
  comp('d.describe', 'Describe', 'Display', 'Anything, in words: what a panel would show for it.', [D('Data', 'D')], [O('Text', 'T', 'text')], (a) => [text(a, 0)]),
];
