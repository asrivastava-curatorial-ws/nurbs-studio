/**
 * Graph components of the Intersect tab that the first batches left out: lines and curves
 * against surfaces, solids and meshes, sections of point clouds, what can be seen from a
 * place, clashes and collisions, curves split and trimmed by solids and regions, volumes
 * between boundaries, and slits by which plates and boxes are slotted together.
 */

import { type Convex, clipConvex, clipRing, convexBox } from './cells';
import { cloudSections } from './cloud';
import {
  add,
  closestParam,
  cross,
  curveDomain,
  curvePoint,
  curveTangent,
  dist,
  dot,
  joinCurves,
  length,
  lerp,
  type NurbsCurve,
  type NurbsSurface,
  polyline,
  scale,
  sub,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from './core';
import { boxCorners, type ComponentDef, crv, type Plane, pt, refOfValue, type SolveContext, solidOf, type Value } from './graph';
import { boundsOf, boxOf, closestOn, trianglesOf, xyz } from './graph-geo';
import {
  type Args,
  asCloud,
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
  CL,
  comp,
  compW,
  curve,
  G,
  I,
  int,
  items,
  LN,
  lineAt,
  M,
  many,
  maybe,
  meshOf,
  N,
  num,
  nums,
  O,
  P,
  PL,
  plane,
  point,
  pts,
  S,
  surface,
  V,
  vecOf,
} from './graph-kit';
import { corners, libPlane } from './graph-shapes';
import { cutsOf, reach, uvAt } from './graph-solids';
import { insideMesh, isClosedMesh, type TriMesh, weld } from './mesh';
import { meshGap, threadOf, throughTriangle } from './mesh-gap';
import { cutMeshBy, triangle } from './mesh-more';
import { containment, curveCurveIntersections, curvePlane, curvePlaneIntersections, fromPlane, isClosedCurve, planeFromNormal, seam, shatter, surfaceClosest, toPlane } from './more';
import type { OcShape, ShapeRef } from './occt';

const vec = (a: Args, i: number): Vec3 => point(a, i);

/* ------------------------------------------------------------- lines and curves -- */

/** A line carried on far enough both ways to go right through a shape. */
function throughout(l: { a: Vec3; b: Vec3 }, v: Value): NurbsCurve {
  const d = sub(l.b, l.a);
  const size = length(d);
  if (size < 1e-15) throw new Error('The line has no length: there is no telling which way it goes.');
  const way = scale(d, 1 / size);
  const along = reach(v).map((p) => dot(sub(p, l.a), way));
  const [lo, hi] = [Math.min(0, ...along), Math.max(size, ...along)];
  const more = (hi - lo) * 0.01 + 1e-3;
  return polyline([add(l.a, scale(way, lo - more)), add(l.a, scale(way, hi + more))]);
}

/** Where a curve meets a line that has no end, as parameters of the curve. */
export function curveMeetsLine(c: NurbsCurve, l: { a: Vec3; b: Vec3 }, tolerance = 1e-6): number[] {
  const way = unit(sub(l.b, l.a));
  const side = unit(cross(way, Math.abs(way[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const near = tolerance * (1 + Math.max(...c.points.map((p) => dist(p, l.a))));
  const off = (p: Vec3) => length(cross(sub(p, l.a), way));
  const found: number[] = [];
  // Any meeting lies on every plane through the line; a curve that lies in one of them is found by the other.
  for (const n of [side, unit(cross(way, side)), unit(add(side, cross(way, side)))])
    for (const u of curvePlaneIntersections(c, planeFromNormal(l.a, n))) {
      const p = curvePoint(c, u);
      if (off(p) <= near && !found.some((k) => dist(curvePoint(c, k), p) <= near)) found.push(u);
    }
  return found.sort((p, q) => p - q);
}

/** The place of a point on a surface, as shares of u and v. */
const shareOf = (s: NurbsSurface, p: Vec3): { at: [number, number]; share: Vec3 } => {
  const at = surfaceClosest(s, p);
  const [[u0, v0], [u1, v1]] = [uvAt(s, 0, 0), uvAt(s, 1, 1)];
  return { at, share: [(at[0] - u0) / (u1 - u0 || 1), (at[1] - v0) / (v1 - v0 || 1), 0] };
};

const meets = async (v: Value, c: NurbsCurve, ctx: SolveContext): Promise<{ curves: NurbsCurve[]; points: Vec3[] }> =>
  ctx.occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [refOfValue(await solidOf(v, ctx)), { curve: c }] });

/** Heights from the offsets given, or from distances that add up. */
function heightsOf(offsets: readonly number[], steps: readonly number[]): number[] {
  if (offsets.length) return [...offsets];
  let h = 0;
  return steps.map((d) => {
    h += d;
    return h;
  });
}

/* --------------------------------------------------------------- what is seen -- */

/** What each obstacle is, cut by the plane the rays lie in. */
async function outlinesIn(obstacles: readonly Value[], pl: Plane, ctx: SolveContext): Promise<NurbsCurve[][]> {
  const size = Math.max(10, ...obstacles.flatMap((v) => reach(v).map((p) => dist(p, pl.o)))) * 4;
  return Promise.all(
    obstacles.map(async (raw) => {
      const v = bare(raw);
      if (typeof v === 'object' && v.t === 'crv') return [v.c];
      if (typeof v === 'object' && v.t === 'line') return [polyline([v.a, v.b])];
      return ((await cutsOf(v, [libPlane(pl)], size, ctx))[0] ?? []).flatMap((c) => (typeof c === 'object' && c.t === 'crv' ? [c.c] : []));
    }),
  );
}
/** How far a ray goes before it meets one of the curves in its plane: the first met, or none within reach. */
function firstMet(from: Vec3, way: Vec3, far: number, curves: readonly (readonly NurbsCurve[])[]): { distance: number; index: number } {
  let best = { distance: far, index: -1 };
  for (const [i, list] of curves.entries())
    for (const c of list)
      for (const u of curveMeetsLine(c, { a: from, b: add(from, way) })) {
        const d = dot(sub(curvePoint(c, u), from), way);
        if (d > 1e-9 && d < best.distance) best = { distance: d, index: i };
      }
  return best;
}

/* ------------------------------------------------------- clashes and collisions -- */

const isMeshLike = (v: Value): boolean => typeof v === 'object' && (v.t === 'mesh' || v.t === 'subd');
/** A thing as triangles, for measuring: curves as lines without width, points as points. */
function measurable(v: Value): TriMesh {
  if (typeof v === 'object') {
    if (v.t === 'pt') return threadOf([v.p]);
    if (v.t === 'line') return threadOf([v.a, v.b]);
    if (v.t === 'crv') return threadOf(corners(v.c));
    if (v.t === 'cloud') return { positions: [...v.p], indices: Array.from({ length: v.p.length / 3 }, (_, i) => [i, i, i]).flat() };
  }
  const m = trianglesOf(v);
  if (!m) throw new Error('Clashes and collisions are looked for between curves, surfaces, solids and meshes.');
  return m;
}

/**
 * The least distance between two things, and where on each; solids count as filled.  Exact
 * between curves, surfaces and solids; meshes are measured triangle by triangle.
 */
export async function gapBetween(one: Value, two: Value, ctx: SolveContext, within = Infinity): Promise<{ distance: number; a: Vec3; b: Vec3 } | null> {
  const [a, b] = [bare(one), bare(two)];
  const [ba, bb] = [boundsOf([a]), boundsOf([b])];
  if (!ba || !bb) throw new Error('Clashes and collisions are looked for between things that have a place in space.');
  // Boxes further apart than asked about need no measuring.
  const boxes = Math.hypot(...[0, 1, 2].map((k) => Math.max((ba.min[k] as number) - (bb.max[k] as number), (bb.min[k] as number) - (ba.max[k] as number), 0)));
  if (boxes > within + 1e-9 * (1 + boxes)) return null;
  const isPoint = (v: Value): v is Extract<Value, { t: 'pt' }> => typeof v === 'object' && v.t === 'pt';
  if (isPoint(a) || isPoint(b)) {
    if (isPoint(a) && isPoint(b)) return { distance: dist(a.p, b.p), a: a.p, b: b.p };
    const [p, other] = isPoint(a) ? [a.p, b] : [(b as Extract<Value, { t: 'pt' }>).p, a];
    if (typeof other === 'object' && other.t === 'mesh' && isClosedMesh(weld(other.m, 1e-9)) && insideMesh(weld(other.m, 1e-9), p)) return { distance: 0, a: p, b: p };
    const q = await closestOn(other, p, ctx);
    return isPoint(a) ? { distance: dist(p, q), a: p, b: q } : { distance: dist(p, q), a: q, b: p };
  }
  if (!isMeshLike(a) && !isMeshLike(b) && !(typeof a === 'object' && a.t === 'cloud') && !(typeof b === 'object' && b.t === 'cloud'))
    return ctx.occt<{ distance: number; a: Vec3; b: Vec3 }>('distance', { a: refOfValue(await solidOf(a, ctx)), b: refOfValue(await solidOf(b, ctx)) });
  const [ma, mb] = [measurable(a), measurable(b)];
  // One wholly inside the other is a clash though their skins do not meet.
  const firstOf = (m: TriMesh): Vec3 => [m.positions[0] as number, m.positions[1] as number, m.positions[2] as number];
  for (const [outer, inner] of [
    [ma, mb],
    [mb, ma],
  ] as const) {
    const w = weld(outer, 1e-9);
    if (isClosedMesh(w) && insideMesh(w, firstOf(inner))) return { distance: 0, a: firstOf(inner), b: firstOf(inner) };
  }
  return meshGap(ma, mb, within);
}
const collide = async (a: Value, b: Value, ctx: SolveContext): Promise<boolean> => {
  const g = await gapBetween(a, b, ctx, 1e-6);
  return g !== null && g.distance <= 1e-6;
};

/* ------------------------------------------------------ curves split and trimmed -- */

/** A curve cut at parameters: a closed one into as many pieces as cuts, wherever its own start lies. */
export function cutAt(c: NurbsCurve, params: readonly number[]): NurbsCurve[] {
  const [u0, u1] = curveDomain(c);
  const span = u1 - u0;
  const cuts = [...params]
    .filter((u) => Number.isFinite(u))
    .sort((p, q) => p - q)
    .filter((u, i, all) => i === 0 || u - (all[i - 1] as number) > 1e-9 * span);
  if (!cuts.length) return [c];
  const ends = (u: number) => u - u0 < 1e-9 * span || u1 - u < 1e-9 * span;
  if (!isClosedCurve(c)) return shatter(c, cuts);
  const inner = cuts.filter((u) => !ends(u));
  // Cut at its own start (or nowhere else) a closed curve comes apart there.
  if (inner.length < cuts.length || !inner.length) return inner.length ? shatter(c, inner) : [c];
  const pieces = shatter(c, inner);
  if (pieces.length < 2) return [seam(c, inner[0] as number)];
  // The piece that runs over the start is the last and the first joined.
  const over = joinCurves([pieces[pieces.length - 1] as NurbsCurve, pieces[0] as NurbsCurve], 1e-6);
  return [...pieces.slice(1, -1), ...over];
}

/** Where curves cross the skins of solids, as parameters; and where they run along them, the ends of that. */
async function crossings(c: NurbsCurve, solids: readonly OcShape[], ctx: SolveContext): Promise<{ params: number[]; points: Vec3[] }> {
  const points: Vec3[] = [];
  for (const s of solids) {
    const found = await meets(brepOf(s), c, ctx);
    for (const p of [...found.points, ...found.curves.flatMap((k) => [curvePoint(k, curveDomain(k)[0]), curvePoint(k, curveDomain(k)[1])])]) if (!points.some((q) => dist(p, q) < 1e-7)) points.push(p);
  }
  const at = points.map((p) => ({ p, u: closestParam(c, p) })).sort((x, y) => x.u - y.u);
  return { params: at.map((x) => x.u), points: at.map((x) => x.p) };
}
const middleOf = (c: NurbsCurve): Vec3 => curvePoint(c, (curveDomain(c)[0] + curveDomain(c)[1]) / 2);

async function trimmedBySolids(c: NurbsCurve, solids: readonly OcShape[], ctx: SolveContext): Promise<[Value[], Value[]]> {
  if (!solids.length) throw new Error('Give a solid to trim the curve with.');
  for (const s of solids) if (!s.solid) throw new Error('Only a closed solid has an inside to trim with.');
  const { params } = await crossings(c, solids, ctx);
  const [inside, outside]: [Value[], Value[]] = [[], []];
  for (const piece of cutAt(c, params)) {
    let within = false;
    for (const s of solids) if (!within) within = (await ctx.occt<{ inside: boolean }>('nearest', { item: { brep: s.brep }, point: middleOf(piece) })).inside;
    (within ? inside : outside).push(crv(piece));
  }
  return [inside, outside];
}

/** A curve trimmed by flat regions, all of them seen square to a plane. */
function trimmedByRegions(c: NurbsCurve, regions: readonly NurbsCurve[], given: Plane | undefined): [Value[], Value[]] {
  for (const r of regions) if (!isClosedCurve(r)) throw new Error('A region is bounded by a closed curve.');
  const pl = given ? libPlane(given) : curvePlane(regions[0] as NurbsCurve);
  if (!pl) throw new Error('The region is not flat: give the plane it is to be seen on.');
  const flat = (k: NurbsCurve): NurbsCurve => ({
    ...k,
    points: k.points.map((p) => {
      const q = toPlane(pl, p);
      return fromPlane(pl, [q[0], q[1], 0]);
    }),
  });
  const [line, rims] = [flat(c), regions.map(flat)];
  // Flattened, a curve keeps its parameters: where the flat one is cut, the curve itself is.
  const params = rims.flatMap((r) => curveCurveIntersections(line, r).map((h) => h.ua));
  const [inside, outside]: [Value[], Value[]] = [[], []];
  for (const piece of cutAt(c, params)) (rims.some((r) => containment(r, middleOf(flat(piece)), pl) > 0) ? inside : outside).push(crv(piece));
  return [inside, outside];
}

/* ---------------------------------------------------------------------- slits -- */

/** The stretches of a line that lie within a flat region, as distances along it. */
function stretches(region: NurbsCurve, o: Vec3, way: Vec3): [number, number][] {
  const at = curveMeetsLine(region, { a: o, b: add(o, way) }, 1e-7)
    .map((u) => dot(sub(curvePoint(region, u), o), way))
    .sort((p, q) => p - q);
  const pl = curvePlane(region);
  if (!pl) return [];
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < at.length; i++) {
    const [s, e] = [at[i] as number, at[i + 1] as number];
    if (e - s > 1e-7 && containment(region, add(o, scale(way, (s + e) / 2)), pl) === 2) {
      const last = out[out.length - 1];
      if (last && Math.abs(last[1] - s) < 1e-9) last[1] = e;
      else out.push([s, e]);
    }
  }
  return out;
}

/** A box as eight corners, made wider by so much along each of its own directions. */
const spread = (b: { plane: Plane; x: { a: number; b: number }; y: { a: number; b: number }; z: { a: number; b: number } }, by: readonly [number, number, number]) => ({
  ...b,
  x: { a: b.x.a - by[0], b: b.x.b + by[0] },
  y: { a: b.y.a - by[1], b: b.y.b + by[1] },
  z: { a: b.z.a - by[2], b: b.z.b + by[2] },
});

const CUTS = [O('Curves', 'C', 'curve'), O('Points', 'P', 'point')];
const SIDES = [O('Inside', 'Ci', 'curve'), O('Outside', 'Co', 'curve')];

export const INTERSECT2_COMPONENTS: readonly ComponentDef[] = [
  /* ----------------------------------------------------------- mathematical -- */
  compW(
    'i.bl',
    'Brep | Line',
    'Intersect',
    'Where a line, carried on without end, goes through a solid or surface: the points, and any stretches where it runs along it.',
    [G('Brep', 'B'), LN()],
    CUTS,
    async (a, ctx) => {
      const found = await meets(a[0] as Value, throughout(lineAt(a, 1), a[0] as Value), ctx);
      return [found.curves.map(crv), pts(found.points)];
    },
  ),
  comp(
    'i.cl',
    'Curve | Line',
    'Intersect',
    'Where a curve meets a line that is carried on without end: the points, the curve\u2019s parameters there, and how many there are.',
    [C(), LN(), B('First', 'F', false)],
    [O('Points', 'P', 'point'), O('Parameters', 't', 'number'), O('Count', 'N', 'integer')],
    (a) => {
      const c = curve(a, 0);
      let us = curveMeetsLine(c, lineAt(a, 1));
      if (bool(a, 2)) us = us.slice(0, 1);
      return [us.map((u) => pt(curvePoint(c, u))), us, us.length];
    },
  ),
  compW(
    'i.sl',
    'Surface | Line',
    'Intersect',
    'Where a line, carried on without end, goes through a surface: the points, their places on the surface (shares of u and v) and the way it faces there, and any stretches where the line runs along it.',
    [S(), LN(), B('First', 'F', false)],
    [...CUTS, O('UV', 'uv', 'point'), O('Normals', 'N', 'vector')],
    async (a, ctx) => {
      const [s, l] = [surface(a, 0), lineAt(a, 1)];
      const found = await meets({ t: 'srf', s }, throughout(l, { t: 'srf', s }), ctx);
      const way = sub(l.b, l.a);
      let at = [...found.points].sort((p, q) => dot(p, way) - dot(q, way));
      if (bool(a, 2)) at = at.slice(0, 1);
      const places = at.map((p) => shareOf(s, p));
      return [found.curves.map(crv), pts(at), places.map((k) => pt(k.share)), places.map((k) => vecOf(surfaceNormal(s, ...k.at)))];
    },
  ),
  compW(
    'i.contourex',
    'Contour (ex)',
    'Intersect',
    'Curves cut through a solid, surface or mesh by planes that lie level with a base plane: at given heights above it, or at heights that step up by given distances. A branch for each plane.',
    [G('Shape', 'S'), PL(), maybe(many(N('Offsets', 'O'))), maybe(many(N('Distances', 'D')))],
    [O('Contours', 'C', 'curve')],
    async (a, ctx) => {
      const pl = plane(a, 1);
      const heights = heightsOf(nums(a, 2), nums(a, 3));
      if (!heights.length) throw new Error('Give the heights of the planes, or the distances between them.');
      const size = Math.max(10, ...reach(a[0] as Value).map((p) => dist(p, pl.o))) * 4;
      return [
        branches(
          await cutsOf(
            a[0] as Value,
            heights.map((h) => ({ ...libPlane(pl), o: add(pl.o, scale(pl.z, h)) })),
            size,
            ctx,
          ),
        ),
      ];
    },
  ),
  comp(
    'i.planeregion',
    'Plane Region',
    'Intersect',
    'The part of a plane round its origin that other planes shut in: the outline of the region.',
    [PL(), many(PL('Bounds', 'B'))],
    [O('Region', 'R', 'curve')],
    (a) => {
      const pl = plane(a, 0);
      const bounds = items(a, 1).map((_, i) => plane(items(a, 1), i));
      const far = 1e6 * (1 + Math.max(1, ...bounds.map((b) => Math.abs(dot(sub(b.o, pl.o), b.z)))));
      let ring: Vec3[] = [
        [-far, -far],
        [far, -far],
        [far, far],
        [-far, far],
      ].map(([x, y]) => add(pl.o, add(scale(pl.x, x as number), scale(pl.y, y as number))));
      for (const b of bounds) {
        const h = dot(sub(pl.o, b.o), b.z);
        if (Math.abs(h) < 1e-12) throw new Error('One of the bounds goes right through the origin of the plane: the region would have no side to be on.');
        // The side the origin is on stays.
        const n = h > 0 ? scale(b.z, -1) : b.z;
        ring = clipRing(ring, n, dot(n, b.o));
      }
      if (ring.some((p) => dist(p, pl.o) > far * 0.99)) throw new Error('Those planes do not shut in a region: it runs on without end.');
      return [crv(polyline([...ring, ring[0] as Vec3]))];
    },
  ),
  comp(
    'i.cloudsection',
    'Point Cloud Section',
    'Intersect',
    'Curves drawn through the points of a cloud that lie near a plane: a section through a scan. Points further apart than the gap are not joined (0: they always are).',
    [CL(), PL(), N('Thickness', 'T', 0.1), N('Gap', 'D', 0)],
    [O('Curves', 'C', 'curve')],
    (a) => [cloudSections(xyz(asCloud(a[0] as Value).p), libPlane(plane(a, 1)), num(a, 2), num(a, 3)).map((l) => crv(polyline(l)))],
  ),
  comp(
    'i.cloudcontour',
    'Point Cloud Contour',
    'Intersect',
    'Sections through a point cloud by planes a set distance apart, square to a direction, starting from a point: a branch for each plane.',
    [CL(), P('Start', 'P', [0, 0, 0]), V('Direction', 'N', [0, 0, 1]), N('Distance', 'D', 1), N('Thickness', 'T', 0.1), N('Gap', 'G', 0)],
    [O('Contours', 'C', 'curve')],
    (a) => {
      const all = xyz(asCloud(a[0] as Value).p);
      const [n, step] = [unit(vec(a, 2)), Math.max(1e-9, num(a, 3))];
      const heights = all.map((p) => dot(sub(p, point(a, 1)), n));
      const out: Value[][] = [];
      for (let k = Math.ceil(Math.min(...heights) / step - 1e-9); k * step <= Math.max(...heights) + 1e-9 && out.length < 100000; k++)
        out.push(cloudSections(all, planeFromNormal(add(point(a, 1), scale(n, k * step)), n), num(a, 4), num(a, 5)).map((l) => crv(polyline(l))));
      return [branches(out)];
    },
  ),
  compW(
    'i.isovist',
    'IsoVist',
    'Intersect',
    'What can be seen from a place: rays sent out evenly round the origin of a plane, each as far as the first obstacle in its way or as the radius. Obstacles are outlines in the plane, or solids and meshes it cuts through.',
    [PL(), I('Count', 'N', 100), N('Radius', 'R', 100), many(G('Obstacles', 'O'))],
    [O('Points', 'P', 'point'), O('Distances', 'D', 'number'), O('Index', 'I', 'integer')],
    async (a, ctx) => {
      const pl = plane(a, 0);
      const curves = await outlinesIn(items(a, 3), pl, ctx);
      const n = Math.max(1, int(a, 1));
      const hits = Array.from({ length: n }, (_, k) => {
        const t = (2 * Math.PI * k) / n;
        const way = add(scale(pl.x, Math.cos(t)), scale(pl.y, Math.sin(t)));
        return { way, ...firstMet(pl.o, way, num(a, 2), curves) };
      });
      return [hits.map((h) => pt(add(pl.o, scale(h.way, h.distance)))), hits.map((h) => h.distance), hits.map((h) => h.index)];
    },
  ),
  compW(
    'i.isovistray',
    'IsoVist Ray',
    'Intersect',
    'How far one ray goes: from the start of a line the way it points, to the first obstacle in its way or as far as the radius.',
    [LN('Sample', 'S'), N('Radius', 'R', 100), many(G('Obstacles', 'O'))],
    [O('Point', 'P', 'point'), O('Distance', 'D', 'number'), O('Index', 'I', 'integer')],
    async (a, ctx) => {
      const l = lineAt(a, 0);
      const [way, far] = [unit(sub(l.b, l.a)), num(a, 1)];
      const ray = polyline([l.a, add(l.a, scale(way, far))]);
      let best = { distance: far, index: -1 };
      for (const [i, raw] of items(a, 2).entries()) {
        const v = bare(raw);
        let at: Vec3[];
        if (typeof v === 'object' && (v.t === 'crv' || v.t === 'line')) {
          const c = v.t === 'crv' ? v.c : polyline([v.a, v.b]);
          at = curveMeetsLine(c, l).map((u) => curvePoint(c, u));
        } else if (isMeshLike(v)) at = curveThroughMesh(asMesh(v), ray).map((h) => h.point);
        else {
          const found = await meets(v, ray, ctx);
          at = [...found.points, ...found.curves.flatMap((c) => [curvePoint(c, curveDomain(c)[0]), curvePoint(c, curveDomain(c)[1])])];
        }
        for (const p of at) {
          const d = dot(sub(p, l.a), way);
          if (d > 1e-9 && d < best.distance) best = { distance: d, index: i };
        }
      }
      return [pt(add(l.a, scale(way, best.distance))), best.distance, best.index];
    },
  ),

  /* --------------------------------------------------------------- physical -- */
  compW(
    'i.sc',
    'Surface | Curve',
    'Intersect',
    'Where a curve goes through a surface: the points, their places on the surface (shares of u and v), the way it faces there, the curve\u2019s parameters and directions, and any stretches where the curve runs along it.',
    [S(), C()],
    [...CUTS, O('UV', 'uv', 'point'), O('Normals', 'N', 'vector'), O('Parameters', 't', 'number'), O('Tangents', 'T', 'vector')],
    async (a, ctx) => {
      const [s, c] = [surface(a, 0), curve(a, 1)];
      const found = await meets({ t: 'srf', s }, c, ctx);
      const hits = found.points.map((p) => ({ p, u: closestParam(c, p), ...shareOf(s, p) })).sort((x, y) => x.u - y.u);
      return [
        found.curves.map(crv),
        hits.map((h) => pt(h.p)),
        hits.map((h) => pt(h.share)),
        hits.map((h) => vecOf(surfaceNormal(s, ...h.at))),
        hits.map((h) => h.u),
        hits.map((h) => vecOf(curveTangent(c, h.u))),
      ];
    },
  ),
  compW('i.srfsplit', 'Surface Split', 'Intersect', 'A surface cut into pieces by curves that lie on it.', [S(), many(C('Curves', 'C'))], [O('Fragments', 'F', 'brep')], async (a, ctx) => {
    const s = surface(a, 0);
    const list = items(a, 1).map((v) => (typeof v === 'object' && v.t === 'line' ? polyline([v.a, v.b]) : curve([v], 0)));
    if (!list.length) return [[{ t: 'srf', s } as Value]];
    const off = Math.max(
      ...list
        .flatMap((c) => [0.1, 0.35, 0.6, 0.9].map((t) => curvePoint(c, curveDomain(c)[0] + (curveDomain(c)[1] - curveDomain(c)[0]) * t)))
        .map((p) => dist(p, surfacePoint(s, ...surfaceClosest(s, p)))),
    );
    const size = Math.max(1, ...s.points.flat().map((p) => dist(p, (s.points[0] as Vec3[])[0] as Vec3)));
    if (off > size * 1e-3) throw new Error('The curves must lie on the surface: Pull Curve or Project lays them there.');
    const cut = await ctx.occt<{ shapes: OcShape[] }>('splitAlong', { target: { surface: s }, curves: list });
    return [cut.shapes.map(brepOf)];
  }),
  comp(
    'i.mc',
    'Mesh | Curve',
    'Intersect',
    'Where a curve goes through a mesh: the points, and the triangle each lies on.',
    [M(), C()],
    [O('Points', 'X', 'point'), O('Faces', 'F', 'integer')],
    (a) => {
      const hits = curveThroughMesh(asMesh(a[0] as Value), curve(a, 1));
      return [hits.map((h) => pt(h.point)), hits.map((h) => h.face)];
    },
  ),
  compW(
    'i.clash',
    'Clash',
    'Intersect',
    'Where things of one set come nearer to things of another than a distance: a place between them, half the gap there (nought where they meet), and which two they are.',
    [many(G('First', 'A')), many(G('Second', 'B')), N('Distance', 'D', 0), I('Limit', 'L', 1000)],
    [O('Points', 'P', 'point'), O('Radii', 'R', 'number'), O('First index', 'i', 'integer'), O('Second index', 'j', 'integer')],
    async (a, ctx) => {
      const out: { p: Vec3; r: number; i: number; j: number }[] = [];
      const near = Math.max(0, num(a, 2));
      for (const [i, first] of items(a, 0).entries())
        for (const [j, second] of items(a, 1).entries()) {
          if (out.length >= Math.max(1, int(a, 3))) break;
          const g = await gapBetween(first, second, ctx, near + 1e-6);
          if (g && g.distance <= near + 1e-6) out.push({ p: lerp(g.a, g.b, 0.5), r: g.distance <= 1e-9 ? 0 : g.distance / 2, i, j });
        }
      return [out.map((c) => pt(c.p)), out.map((c) => c.r), out.map((c) => c.i), out.map((c) => c.j)];
    },
  ),
  compW(
    'i.collide1',
    'Collision One|Many',
    'Intersect',
    'Whether a thing meets any of several others, and the first it meets (-1 for none). Solids count as filled, and touching counts.',
    [G('Collider', 'C'), many(G('Obstacles', 'O'))],
    [O('Collision', 'C', 'boolean'), O('Index', 'I', 'integer')],
    async (a, ctx) => {
      for (const [i, o] of items(a, 1).entries()) if (await collide(a[0] as Value, o, ctx)) return [true, i];
      return [false, -1];
    },
  ),
  compW(
    'i.collide',
    'Collision Many|Many',
    'Intersect',
    'Which of several things meet any of the rest, and for each the first it meets (-1 for none). Solids count as filled, and touching counts.',
    [many(G('Colliders', 'C'))],
    [O('Collision', 'C', 'boolean'), O('Index', 'I', 'integer')],
    async (a, ctx) => {
      const list = items(a, 0);
      const first: number[] = list.map(() => -1);
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          if (first[i] !== -1 && first[j] !== -1) continue;
          if (!(await collide(list[i] as Value, list[j] as Value, ctx))) continue;
          if (first[i] === -1) first[i] = j;
          if (first[j] === -1) first[j] = i;
        }
      return [first.map((k) => k >= 0), first];
    },
  ),

  /* ----------------------------------------------------------------- region -- */
  compW('i.splitbrep1', 'Split with Brep', 'Intersect', 'A curve cut where it goes through the skin of a solid or surface: the pieces, and the points.', [C(), BR()], CUTS, async (a, ctx) => {
    const { params, points } = await crossings(curve(a, 0), [brep(a, 1)], ctx);
    return [cutAt(curve(a, 0), params).map(crv), pts(points)];
  }),
  compW(
    'i.splitbreps',
    'Split with Breps',
    'Intersect',
    'A curve cut where it goes through the skins of several solids or surfaces: the pieces, and the points.',
    [C(), many(BR('Breps', 'B'))],
    CUTS,
    async (a, ctx) => {
      const { params, points } = await crossings(
        curve(a, 0),
        items(a, 1).map((_, i) => brep(items(a, 1), i)),
        ctx,
      );
      return [cutAt(curve(a, 0), params).map(crv), pts(points)];
    },
  ),
  compW('i.trimbrep1', 'Trim with Brep', 'Intersect', 'A curve trimmed by a solid: the pieces inside it, and the pieces outside.', [C(), BR()], SIDES, async (a, ctx) =>
    trimmedBySolids(curve(a, 0), [brep(a, 1)], ctx),
  ),
  compW(
    'i.trimbreps',
    'Trim with Breps',
    'Intersect',
    'A curve trimmed by several solids: the pieces inside any of them, and the pieces outside them all.',
    [C(), many(BR('Breps', 'B'))],
    SIDES,
    async (a, ctx) =>
      trimmedBySolids(
        curve(a, 0),
        items(a, 1).map((_, i) => brep(items(a, 1), i)),
        ctx,
      ),
  ),
  comp(
    'i.trimregion1',
    'Trim with Region',
    'Intersect',
    'A curve trimmed by a closed flat curve: the pieces inside it, and the pieces outside, as seen square to a plane (the region\u2019s own when none is given).',
    [C(), C('Region', 'R'), maybe(PL())],
    SIDES,
    (a) => trimmedByRegions(curve(a, 0), [curve(a, 1)], a[2] === undefined ? undefined : plane(a, 2)),
  ),
  comp(
    'i.trimregions',
    'Trim with Regions',
    'Intersect',
    'A curve trimmed by several closed flat curves: the pieces inside any of them, and the pieces outside them all, as seen square to a plane (the first region\u2019s own when none is given).',
    [C(), many(C('Regions', 'R')), maybe(PL())],
    SIDES,
    (a) =>
      trimmedByRegions(
        curve(a, 0),
        items(a, 1).map((_, i) => curve(items(a, 1), i)),
        a[2] === undefined ? undefined : plane(a, 2),
      ),
  ),

  /* ------------------------------------------------------------------ shape -- */
  compW(
    'i.volume',
    'Boundary Volume',
    'Intersect',
    'The solid that surfaces and polysurfaces shut in between them; what sticks out beyond it is trimmed away.',
    [many(G('Boundaries', 'B'))],
    [O('Solid', 'S', 'brep')],
    async (a, ctx) => {
      const list = await Promise.all(items(a, 0).map(async (v) => refOfValue(await solidOf(v, ctx))));
      const made = await ctx.occt<{ shapes: OcShape[] }>('regions', { items: list, merge: true });
      if (!made.shapes.length) throw new Error('Those boundaries do not shut in any space.');
      return [brepOf(made.shapes[0] as OcShape)];
    },
  ),
  compW(
    'i.splitmany',
    'Split Brep Multiple',
    'Intersect',
    'A solid or surface cut into pieces by several others.',
    [G('Brep', 'B'), many(G('Cutters', 'C'))],
    [O('Result', 'R', 'brep')],
    async (a, ctx) => {
      const cutters = await Promise.all(items(a, 1).map(async (v) => refOfValue(await solidOf(v, ctx))));
      if (!cutters.length) return [[a[0] as Value]];
      const cut = await ctx.occt<{ shapes: OcShape[] }>('split', { target: refOfValue(await solidOf(a[0] as Value, ctx)), cutters });
      return [cut.shapes.map(brepOf)];
    },
  ),
  compW(
    'i.trimsolid',
    'Trim Solid',
    'Intersect',
    'Holes cut into the skin of a shape: every part of it that lies within one of the solid cutters is taken away, and the openings are left open. (Solid Difference closes them.)',
    [G('Shape', 'S'), many(BR('Cutters', 'T'))],
    [O('Result', 'R', 'brep')],
    async (a, ctx) => {
      const target = refOfValue(await solidOf(a[0] as Value, ctx));
      const cutters = items(a, 1).map((_, i) => brep(items(a, 1), i));
      if (!cutters.length) return [a[0] as Value];
      for (const c of cutters) if (!c.solid) throw new Error('The cutters must be closed solids.');
      const left = await ctx.occt<{ shapes: OcShape[] }>('trimWithin', { target, cutters: cutters.map((c): ShapeRef => ({ brep: c.brep })) });
      if (!left.shapes.length) throw new Error('The cutters take all of the shape away.');
      return [left.shapes.map(brepOf)];
    },
  ),
  comp('i.meshsplit', 'Mesh Split', 'Intersect', 'A mesh cut into pieces by other meshes.', [M(), many(M('Splitters', 'S'))], [O('Results', 'R', 'mesh')], (a) => {
    let pieces: TriMesh[] = [asMesh(a[0] as Value)];
    for (const s of items(a, 1)) pieces = pieces.flatMap((p) => cutMeshBy(p, asMesh(s)));
    return [pieces.map(meshOf)];
  }),
  compW(
    'i.boxslits',
    'Box Slits',
    'Intersect',
    'Plates that cross made to slot together: where two boxes meet, a slit is cut half way through each, from opposite ends. The gap makes the slits so much wider and deeper. The second answer says which boxes each one meets.',
    [many(BX('Boxes', 'B')), N('Gap', 'G', 0)],
    [O('Boxes', 'B', 'brep'), O('Topology', 'T', 'integer')],
    async (a, ctx) => {
      const boxes = await Promise.all(items(a, 0).map((v) => boxOf(v, ctx)));
      const gap = num(a, 1);
      const solids = await Promise.all(boxes.map((b) => solidOf(b, ctx)));
      const met: number[][] = boxes.map(() => []);
      const tools: Convex[][] = boxes.map(() => []);
      const axes = (b: (typeof boxes)[number]) => [b.plane.x, b.plane.y, b.plane.z] as const;
      const sizes = (b: (typeof boxes)[number]) => [b.x.b - b.x.a, b.y.b - b.y.a, b.z.b - b.z.a] as const;
      const planesOf = (c: readonly Vec3[]) => convexBox(c).map((f) => ({ n: unit(cross(sub(f[1] as Vec3, f[0] as Vec3), sub(f[2] as Vec3, f[1] as Vec3))), p: f[0] as Vec3 }));
      const clipped = (shape: Convex, by: readonly { n: Vec3; p: Vec3 }[]): Convex => by.reduce<Convex>((s, k) => (s.length ? clipConvex(s, k.n, dot(k.n, k.p)) : s), shape);
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const [p, q] = [boxes[i] as (typeof boxes)[number], boxes[j] as (typeof boxes)[number]];
          const common = clipped(convexBox(boxCorners(p)), planesOf(boxCorners(q)));
          if (common.length < 4) continue;
          // Each plate is thinnest across itself; the slit runs along the line both plates share.
          const thin = (b: (typeof boxes)[number]) => sizes(b).indexOf(Math.min(...sizes(b)));
          const [tp, tq] = [thin(p), thin(q)];
          const way = cross(axes(p)[tp] as Vec3, axes(q)[tq] as Vec3);
          if (length(way) < 1e-6) continue;
          const d = unit(way);
          const along = common.flat().map((x) => dot(x, d));
          const middle = (Math.min(...along) + Math.max(...along)) / 2;
          met[i]?.push(j);
          met[j]?.push(i);
          const far = 2 * Math.max(...[...boxCorners(p), ...boxCorners(q)].map((x) => dist(x, p.plane.o))) + 1;
          // The other plate, made so much thicker and carried on along the slit, up to the middle.
          const tool = (other: typeof p, t: number, up: boolean): Convex => {
            const by = [0, 1, 2].map((k) => (k === t ? gap / 2 : Math.abs(dot(axes(other)[k] as Vec3, d)) > 0.5 ? far : gap / 2)) as [number, number, number];
            const whole = convexBox(boxCorners(spread(other, by)));
            return up ? clipConvex(whole, scale(d, -1), -(middle - gap / 2)) : clipConvex(whole, d, middle + gap / 2);
          };
          (tools[i] as Convex[]).push(tool(q, tq, false));
          (tools[j] as Convex[]).push(tool(p, tp, true));
        }
      const out: Value[] = [];
      for (const [i, s] of solids.entries()) {
        const cut = tools[i] as Convex[];
        if (!cut.length) {
          out.push(s);
          continue;
        }
        const made = await ctx.occt<OcShape[]>('polyhedra', { shapes: cut });
        const body = (s as Extract<Value, { t: 'brep' }>).b;
        const left = await ctx.occt<OcShape>('boolean', { kind: 'difference', a: body.brep, b: made.map((m) => m.brep) });
        out.push(brepOf(left));
      }
      return [out, branches(met)];
    },
  ),
  compW(
    'i.regionslits',
    'Region Slits',
    'Intersect',
    'Flat regions that cross in space made to slot together: along the line where two of them meet, a slit so wide is cut half way into each, from opposite ends. The gap makes the slits so much deeper. The second answer says which regions each one meets.',
    [many(C('Regions', 'R')), N('Width', 'W', 1), N('Gap', 'G', 0)],
    [O('Regions', 'R', 'curve'), O('Topology', 'T', 'integer')],
    async (a, ctx) => {
      const list = items(a, 0).map((_, i) => curve(items(a, 0), i));
      const planes = list.map((c) => {
        const pl = isClosedCurve(c) ? curvePlane(c) : null;
        if (!pl) throw new Error('Regions are closed flat curves.');
        return pl;
      });
      const [width, gap] = [num(a, 1), num(a, 2)];
      if (!(width > 0)) throw new Error('The slits need some width.');
      const met: number[][] = list.map(() => []);
      const tools: NurbsCurve[][] = list.map(() => []);
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const [p, q] = [planes[i] as (typeof planes)[number], planes[j] as (typeof planes)[number]];
          const way = cross(p.z, q.z);
          if (length(way) < 1e-9) continue;
          const d = unit(way);
          // A point on both planes.
          const side = cross(d, p.z);
          const o = add(p.o, scale(side, dot(sub(q.o, p.o), q.z) / dot(side, q.z)));
          const [mine, theirs] = [stretches(list[i] as NurbsCurve, o, d), stretches(list[j] as NurbsCurve, o, d)];
          let found = false;
          for (const [s0, e0] of mine)
            for (const [s1, e1] of theirs) {
              const [s, e] = [Math.max(s0, s1), Math.min(e0, e1)];
              if (e - s < 1e-7) continue;
              found = true;
              const middle = (s + e) / 2;
              const beyond = width + 1;
              const slit = (z: Vec3, from: number, to: number): NurbsCurve => {
                const across = scale(unit(cross(z, d)), width / 2);
                const at = (t: number, k: number) => add(add(o, scale(d, t)), scale(across, k));
                return polyline([at(from, -1), at(to, -1), at(to, 1), at(from, 1), at(from, -1)]);
              };
              (tools[i] as NurbsCurve[]).push(slit(p.z, s0 - beyond, middle + gap / 2));
              (tools[j] as NurbsCurve[]).push(slit(q.z, middle - gap / 2, e1 + beyond));
            }
          if (found) {
            met[i]?.push(j);
            met[j]?.push(i);
          }
        }
      const out: Value[] = [];
      for (const [i, c] of list.entries()) {
        const cut = tools[i] as NurbsCurve[];
        if (!cut.length) out.push(crv(c));
        else out.push(...(await ctx.occt<{ curves: NurbsCurve[] }>('regionBoolean', { a: [c], b: cut, kind: 'difference' })).curves.map(crv));
      }
      return [out, branches(met)];
    },
  ),
];

/** Where a curve goes through the triangles of a mesh, in order along the curve. */
export function curveThroughMesh(m: TriMesh, c: NurbsCurve): { point: Vec3; face: number; u: number }[] {
  const straight = c.degree === 1;
  const [u0, u1] = curveDomain(c);
  const us = straight
    ? [...new Set(c.knots)].filter((u) => u >= u0 && u <= u1)
    : Array.from({ length: Math.max(64, c.points.length * 24) + 1 }, (_, i) => u0 + ((u1 - u0) * i) / Math.max(64, c.points.length * 24));
  const found: { point: Vec3; face: number; u: number }[] = [];
  const ps = us.map((u) => curvePoint(c, u));
  const count = m.indices.length / 3;
  const near = 1e-9 * (1 + Math.max(...ps.map((p) => dist(p, ps[0] as Vec3))));
  for (let f = 0; f < count; f++) {
    const t = triangle(m, f);
    const n = cross(sub(t[1], t[0]), sub(t[2], t[0]));
    const lo = [0, 1, 2].map((k) => Math.min(...t.map((v) => v[k] as number)));
    const hi = [0, 1, 2].map((k) => Math.max(...t.map((v) => v[k] as number)));
    for (let i = 0; i + 1 < ps.length; i++) {
      const [p, q] = [ps[i] as Vec3, ps[i + 1] as Vec3];
      // A curve bends off its chord: the boxes are looked at with some room to spare.
      const room = straight ? near : dist(p, q) * 0.25;
      if ([0, 1, 2].some((k) => Math.min(p[k] as number, q[k] as number) - room > (hi[k] as number) || Math.max(p[k] as number, q[k] as number) + room < (lo[k] as number))) continue;
      let [x, y] = [us[i] as number, us[i + 1] as number];
      const h = (u: number) => dot(sub(curvePoint(c, u), t[0]), n);
      let hx = h(x);
      const hy = h(y);
      if (hx * hy > 0 || hx === hy) continue;
      for (let k = 0; k < 80 && y - x > 1e-15 * (u1 - u0); k++) {
        const mid = (x + y) / 2;
        const hm = h(mid);
        if (hx * hm <= 0) y = mid;
        else {
          x = mid;
          hx = hm;
        }
      }
      const u = (x + y) / 2;
      const at = curvePoint(c, u);
      const hit = throughTriangle(add(at, scale(unit(n), 1)), sub(at, scale(unit(n), 1)), t);
      if (hit && !found.some((k) => dist(k.point, at) <= near * 10)) found.push({ point: at, face: f, u });
    }
  }
  return found.sort((p, q) => p.u - q.u);
}
