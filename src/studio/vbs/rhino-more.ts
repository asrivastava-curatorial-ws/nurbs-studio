/**
 * More of Rhino's methods for geometry: curves on surfaces and meshes, where things meet, regions,
 * what round surfaces are, moments, cutting and unrolling; control points as grips; clouds,
 * clipping planes and pictures standing in the model.
 */
import {
  add,
  cross,
  curveDerivs,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  dot,
  greville,
  insertKnot,
  interpolate,
  isoCurveU,
  isoCurveV,
  joinCurves,
  type NurbsCurve,
  type NurbsSurface,
  polyline,
  rebuildSurface,
  scale,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { alongSurface, geodesic, isPeriodic, makePeriodic, removeKnot } from '../../lib/nurbs/extra';
import { closestOnMesh, faceCount, meshBoolean, rayMesh, type TriMesh } from '../../lib/nurbs/mesh';
import { nakedRings, polyOf } from '../../lib/nurbs/mesh-edit';
import { meshIntersections, triangle } from '../../lib/nurbs/mesh-more';
import { type FacedMesh, facesAlone, facesTogether } from '../../lib/nurbs/mesh-parts';
import { boundsOf, DEFAULT_MATERIAL, type ModelObject, make, refOf } from '../../lib/nurbs/model';
import {
  curveEndPoint,
  curvePlane,
  curveStartPoint,
  elevateSurface,
  extendCurve,
  fromPlane,
  isClosedCurve,
  type Plane,
  planeFrom,
  planeFromNormal,
  subCurve,
  surfaceClosest,
  toPlane,
  toPolyline,
  WORLD_XY,
} from '../../lib/nurbs/more';
import { triangulate } from '../../lib/nurbs/notes';
import { type OcShape, occt, type ShapeRef } from '../../lib/nurbs/occt';
import { type Round, roundOf, solveLeast } from '../../lib/nurbs/round';
import { trianglesOf } from '../commands/kit';
import { patched, unrolled } from '../commands/surfaces';
import { gripKey, gripPoints, parseGrip, withGripPoints } from '../grips';
import { type Ctx, group, len, type Method, NONE } from './rhino';
import { inView } from './rhino-app';
import { isArr } from './values';

const out = (v: readonly number[]): number[] => [v[0] as number, v[1] as number, v[2] as number];
const putCurves = (c: Ctx, list: readonly NurbsCurve[]): string[] => c.add(list.map((crv) => make('curve', c.ui.layer(), { curve: crv })));
const putBreps = (c: Ctx, list: readonly OcShape[], like?: ModelObject): string[] =>
  c.add(list.map((b) => ({ ...make('brep', like?.layer ?? c.ui.layer(), { brep: b, material: like?.material ?? DEFAULT_MATERIAL }), ...(like?.colour ? { colour: like.colour } : {}) })));
const put1 = (ids: readonly string[]): string => ids[0] as string;
/** A point as a command takes it, in the world's numbers whatever plane is in use. */
const typed = (p: readonly number[]): string =>
  `w${p
    .slice(0, 3)
    .map((v) => Number(v.toFixed(12)))
    .join(',')}`;
const reachOf = (c: Ctx): number => c.ui.modelSize() * 4 + 10;
const refFor = (o: ModelObject): ShapeRef => {
  const r = refOf(o);
  if (!r) throw NONE;
  return r;
};
const sheet = (c: Ctx, v: unknown, what?: string): ModelObject => {
  const o = c.obj(v, what);
  if (!o.surface && !o.brep) throw NONE;
  return o;
};
const meshObject = (c: Ctx, v: unknown, what?: string): ModelObject & { mesh: NonNullable<ModelObject['mesh']> } => {
  const o = c.obj(v, what);
  if (!o.mesh) throw NONE;
  return o as ModelObject & { mesh: NonNullable<ModelObject['mesh']> };
};
/** The surface itself, or the one under a face that has been trimmed. */
async function under(c: Ctx, v: unknown): Promise<NurbsSurface> {
  const o = sheet(c, v);
  if (o.surface) return o.surface;
  if (o.brep?.faces !== 1) throw NONE;
  const [s] = await occt<NurbsSurface[]>('untrim', { item: refFor(o) });
  if (!s) throw NONE;
  return s;
}

const CU = group('Curves on and through things');
const CB = group('Curves');
const SU = group('Surfaces: what they are and where they meet');
const ME = group('Meshes');
const GP = group('Control points as grips');
const PC = group('Points, text and boxes');
const PI = group('Finding and picking objects');

/* ------------------------------------------------------------------- curves -- */

const round9 = (v: number): number => Number(v.toFixed(12));
/** An ellipse through a closed curve of any making: its middle, its two directions and radii; null when it is none. */
function ellipseOf(c: NurbsCurve, tolerance: number): { centre: Vec3; plane: Plane; a: number; b: number } | null {
  if (c.points.length < 3 || c.degree < 2) return null;
  const pl = curvePlane(c);
  if (!pl) return null;
  const [t0, t1] = curveDomain(c);
  const pts = Array.from({ length: 48 }, (_, i) => toPlane(pl, curvePoint(c, t0 + ((t1 - t0) * i) / 48)));
  const size = Math.max(...pts.map((p) => Math.hypot(p[0], p[1])), 1e-12);
  const near = pts.map((p) => [p[0] / size, p[1] / size] as const);
  const k = solveLeast(
    near.map(([x, y]) => [x * x, x * y, y * y, x, y]),
    near.map(() => 1),
  );
  // The plane may stand at the curve itself, where such an equation has no answer: it is asked again from beside it.
  const from = k?.every(Number.isFinite) ? { k, dx: 0 } : null;
  const shifted =
    from ??
    (() => {
      const m = solveLeast(
        near.map(([x, y]) => [(x + 3) ** 2, (x + 3) * y, y * y, x + 3, y]),
        near.map(() => 1),
      );
      return m ? { k: m, dx: 3 } : null;
    })();
  if (!shifted) return null;
  const [A, B, C, D, E] = shifted.k as [number, number, number, number, number];
  const det = 4 * A * C - B * B;
  if (!(det > 1e-12)) return null;
  const [x0, y0] = [(B * E - 2 * C * D) / det, (B * D - 2 * A * E) / det];
  const F = 1 + A * x0 * x0 + B * x0 * y0 + C * y0 * y0;
  const turn = 0.5 * Math.atan2(B, A - C);
  const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
  const [p, q] = [A * cs * cs + B * cs * sn + C * sn * sn, A * sn * sn - B * cs * sn + C * cs * cs];
  if (!(F / p > 0) || !(F / q > 0)) return null;
  const [a, b] = [Math.sqrt(F / p) * size, Math.sqrt(F / q) * size];
  const middle: Vec3 = [(x0 - shifted.dx) * size, y0 * size, 0];
  const off = pts.every((r) => {
    const [dx, dy] = [r[0] - middle[0], r[1] - middle[1]];
    const [u, v] = [dx * cs + dy * sn, -dx * sn + dy * cs];
    const g = Math.hypot(u / a, v / b);
    return Math.abs(g - 1) * Math.min(a, b) <= tolerance;
  });
  if (!off) return null;
  const x = add(scale(pl.x, cs), scale(pl.y, sn));
  const y = add(scale(pl.x, -sn), scale(pl.y, cs));
  const centre = fromPlane(pl, middle);
  // The longer way first, as ellipses are told.
  return a >= b ? { centre, plane: { o: centre, x, y, z: pl.z }, a, b } : { centre, plane: { o: centre, x: y, y: scale(x, -1), z: pl.z }, a: b, b: a };
}
/** Where a curve goes through the triangles of a mesh, each to the last digit on the curve itself. */
function curveMesh(c: NurbsCurve, m: TriMesh): { t: number; point: Vec3; face: number }[] {
  const [t0, t1] = curveDomain(c);
  const steps = Math.max(200, c.points.length * 24);
  const at = (i: number) => t0 + ((t1 - t0) * i) / steps;
  const pts = Array.from({ length: steps + 1 }, (_, i) => curvePoint(c, at(i)));
  const found: { t: number; point: Vec3; face: number }[] = [];
  for (let f = 0; f < faceCount(m); f++) {
    const [a, b, d] = triangle(m, f);
    const n0 = cross(sub(b, a), sub(d, a));
    if (len(n0) < 1e-14) continue;
    const n = unit(n0);
    const lo = [0, 1, 2].map((k) => Math.min(a[k] as number, b[k] as number, d[k] as number));
    const hi = [0, 1, 2].map((k) => Math.max(a[k] as number, b[k] as number, d[k] as number));
    const h = (p: Vec3) => dot(sub(p, a), n);
    for (let i = 0; i < steps; i++) {
      const [p, q] = [pts[i] as Vec3, pts[i + 1] as Vec3];
      const [hp, hq] = [h(p), h(q)];
      if (hp * hq > 0 || (hp === 0 && hq === 0)) continue;
      const room = dist(p, q);
      if ([0, 1, 2].some((k) => Math.max(p[k] as number, q[k] as number) < (lo[k] as number) - room || Math.min(p[k] as number, q[k] as number) > (hi[k] as number) + room)) continue;
      let [low, high, side] = [at(i), at(i + 1), hp];
      for (let k = 0; k < 60; k++) {
        const mid = (low + high) / 2;
        const v = h(curvePoint(c, mid));
        if (v * side > 0 || (side === 0 && v !== 0 && Math.sign(v) !== Math.sign(hq))) [low, side] = [mid, v];
        else high = mid;
      }
      const t = (low + high) / 2;
      const x = curvePoint(c, t);
      const inside = [
        [a, b],
        [b, d],
        [d, a],
      ].every(([s, e]) => dot(cross(sub(e as Vec3, s as Vec3), sub(x, s as Vec3)), n) >= -1e-9 * dist(s as Vec3, e as Vec3));
      if (inside && !found.some((g) => dist(g.point, x) < 1e-7)) found.push({ t, point: x, face: f });
    }
  }
  return found.sort((p, q) => p.t - q.t);
}
const curveMethods: readonly Method[] = [
  CU.m('AddInterpCrvOnSrf', 'surface_id, points', 'Adds a smooth curve that lies on a surface and passes through points on it.', (c, a) => {
    const s = c.surface(a[0]);
    return put1(
      putCurves(c, [
        through(
          s,
          c.pts(a[1], 'The points', 2).map((p) => surfaceClosest(s, p)),
        ),
      ]),
    );
  }),
  CU.m('AddInterpCrvOnSrfUV', 'surface_id, parameters', 'Adds a smooth curve that lies on a surface and passes through the points of it at pairs of parameters.', (c, a) => {
    const s = c.surface(a[0]);
    const pairs = a[1];
    if (!isArr(pairs) || pairs.length < 2) throw NONE;
    return put1(
      putCurves(c, [
        through(
          s,
          pairs.map((p) => (isArr(p) ? ([c.num(p[0], 'u'), c.num(p[1], 'v')] as [number, number]) : fail('Each pair is an array of two numbers.'))),
        ),
      ]),
    );
  }),
  CU.m('ShortPath', 'surface_id, start, end', 'Adds the shortest curve on a surface between two points of it.', (c, a) =>
    put1(putCurves(c, [geodesic(c.surface(a[0]), c.pt(a[1], 'The start'), c.pt(a[2], 'The end'))])),
  ),
  CU.w(
    'OffsetCurveOnSurface',
    'curve_id, surface_id, distance',
    'Adds a copy of a curve that lies on a surface, so far to one side along the surface (less than nought for the other side).',
    async (c, a) => {
      const made = await c.command(`OffsetCrvOnSrf ${c.obj(a[0]).id} ${c.obj(a[1]).id} ${c.num(a[2], 'The distance')}`);
      if (!made.length) throw NONE;
      return made.map((o) => o.id);
    },
  ),
  CU.w('ProjectCurveToSurface', 'curve_ids, surface_ids, direction', 'Adds curves thrown onto surfaces and polysurfaces along a direction.', async (c, a) => {
    const curves = c.objs(a[0]).flatMap((o) => (o.curve ? [o.curve] : []));
    const targets = c.objs(a[1]).filter((o) => o.surface || o.brep);
    if (!curves.length || !targets.length) throw NONE;
    const made = await occt<NurbsCurve[]>('project', { curves, targets: targets.map(refFor), direction: c.pt(a[2], 'The direction'), size: reachOf(c) });
    if (!made.length) throw NONE;
    return putCurves(c, made);
  }),
  CU.m('ProjectCurveToMesh', 'curve_ids, mesh_ids, direction', 'Adds curves thrown onto meshes along a direction: polylines that follow the faces.', (c, a) => {
    const curves = c.objs(a[0]).flatMap((o) => (o.curve ? [o.curve] : []));
    const meshes = c.objs(a[1]).flatMap((o) => (o.mesh ? [trianglesOf(o)] : []));
    const way = c.pt(a[2], 'The direction');
    if (!curves.length || !meshes.length || len(way) < 1e-12) throw NONE;
    const far = scale(unit(way), reachOf(c));
    const made: Vec3[][] = [];
    for (const k of curves) {
      const line = toPolyline(k, Math.max(1e-4, curveLength(k) * 1e-3));
      // The curve swept both ways along the direction, as a strip of triangles: where it goes through the mesh is the curve thrown onto it.
      const strip: TriMesh = { positions: line.flatMap((p) => [...sub(p, far), ...add(p, far)]), indices: line.slice(1).flatMap((_, i) => [2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2]) };
      for (const m of meshes) made.push(...meshIntersections(strip, m));
    }
    const lines = made.filter((l) => l.length > 1);
    if (!lines.length) throw NONE;
    return putCurves(
      c,
      lines.map((l) => polyline(l)),
    );
  }),
  CU.m('PullCurveToMesh', 'mesh_id, curve_id', 'Adds the curve pulled onto a mesh: a polyline through the points of the mesh nearest the curve’s.', (c, a) => {
    const m = trianglesOf(meshObject(c, a[0], 'The mesh'));
    const k = c.curve(a[1]);
    const [t0, t1] = curveDomain(k);
    const n = Math.max(48, k.points.length * 8);
    const pts = Array.from({ length: n + 1 }, (_, i) => closestOnMesh(m, curvePoint(k, t0 + ((t1 - t0) * i) / n)).point).filter((p, i, all) => i === 0 || dist(p, all[i - 1] as Vec3) > 1e-9);
    if (pts.length < 2) throw NONE;
    return put1(putCurves(c, [polyline(pts)]));
  }),
  CU.m('CurveMeshIntersection', 'curve_id, mesh_id [, return_faces]', 'The points where a curve goes through a mesh; with True each with the number of the face.', (c, a) => {
    const hits = curveMesh(c.curve(a[0]), trianglesOf(meshObject(c, a[1])));
    if (!hits.length) throw NONE;
    return c.bool(a[2], false) ? hits.map((h) => [out(h.point), h.face]) : hits.map((h) => out(h.point));
  }),
  CU.w(
    'CurveSurfaceIntersection',
    'curve_id, surface_id [, tolerance [, angle_tolerance]]',
    'Where a curve meets a surface, trimmed or not (the whole of it counts). For each place: 1 for a point or 2 for a stretch along the surface, its first and last point on the curve, the same on the surface, the first and last parameter on the curve, and the u and v of both ends.',
    async (c, a) => {
      const k = c.curve(a[0]);
      const s = await under(c, a[1]);
      const met = await occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [{ curve: k }, { surface: s }] });
      const { closestParam } = await import('../../lib/nurbs/core');
      const place = (p: Vec3) => ({ t: closestParam(k, p), uv: surfaceClosest(s, p) });
      const events = [...met.points.map((p) => [p, p] as const), ...met.curves.map((q) => [curveStartPoint(q), curveEndPoint(q)] as const)].map(([p, q], i) => {
        const [x, y] = [place(p), place(q)].sort((m, n) => m.t - n.t) as [ReturnType<typeof place>, ReturnType<typeof place>];
        return [
          i < met.points.length ? 1 : 2,
          out(curvePoint(k, x.t)),
          out(curvePoint(k, y.t)),
          out(surfacePoint(s, ...x.uv)),
          out(surfacePoint(s, ...y.uv)),
          x.t,
          y.t,
          x.uv[0],
          x.uv[1],
          y.uv[0],
          y.uv[1],
        ];
      });
      if (!events.length) throw NONE;
      return events.sort((x, y) => (x[5] as number) - (y[5] as number));
    },
  ),
  CU.w(
    'CurveBrepIntersect',
    'curve_id, brep_id [, tolerance]',
    'Adds what a curve and a surface or polysurface have in common, as trimmed: points where it goes through, curves where it lies on it.',
    async (c, a) => {
      const met = await occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [{ curve: c.curve(a[0]) }, refFor(sheet(c, a[1]))] });
      return c.add([...met.curves.map((k) => make('curve', c.ui.layer(), { curve: k })), ...met.points.map((p) => make('point', c.ui.layer(), { point: p }))]);
    },
  ),
  region('CurveBooleanUnion', 'curve_ids [, tolerance]', 'Adds the outline of closed flat curves put together.', 'union'),
  region('CurveBooleanDifference', 'curve_id_0, curve_id_1 [, tolerance]', 'Adds the outline of a closed flat curve with others taken out of it.', 'difference'),
  region('CurveBooleanIntersection', 'curve_id_0, curve_id_1 [, tolerance]', 'Adds the outline of what closed flat curves have in common.', 'intersection'),
  CB.m('CurveArrows', 'curve_id [, style]', 'The arrowheads of a curve: 0 none, 1 at its start, 2 at its end, 3 at both; given a number, changes them.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.curve) throw NONE;
    const now = (o.arrows?.start ? 1 : 0) + (o.arrows?.end ? 2 : 0);
    if (c.given(a[1])) {
      const n = c.int(a[1], 'The style');
      if (n < 0 || n > 3) throw NONE;
      const { arrows: _, ...rest } = o;
      c.put(
        o,
        n ? { ...rest, arrows: { ...(n & 1 ? { start: true } : {}), ...(n & 2 ? { end: true } : {}), size: o.arrows?.size ?? Math.max(1e-6, curveLength(o.curve) / 20) } } : (rest as ModelObject),
      );
    }
    return now;
  }),
  CB.m('IsEllipse', 'object_id [, segment_index]', 'True for a curve in the shape of an ellipse, whole or in part.', (c, a) => Boolean(ellipseOf(c.curve(a[0]), Math.max(c.tolerance(), 1e-6)))),
  CB.m('EllipseCenterPoint', 'curve_id', 'The middle of an ellipse.', (c, a) => out(ellipse(c, a[0]).centre)),
  CB.m('EllipseQuadPoints', 'curve_id', 'The four points of an ellipse at the ends of its two axes.', (c, a) => {
    const e = ellipse(c, a[0]);
    return [fromPlane(e.plane, [e.a, 0, 0]), fromPlane(e.plane, [-e.a, 0, 0]), fromPlane(e.plane, [0, e.b, 0]), fromPlane(e.plane, [0, -e.b, 0])].map(out);
  }),
  CB.w(
    'ExtendCurve',
    'curve_id, type, side, boundary_ids',
    'Lengthens an open curve until it meets one of the boundary objects: straight (0), as an arc (1) or smoothly (2), at its start (0), its end (1) or both (2).',
    async (c, a) => {
      const o = c.obj(a[0]);
      if (!o.curve || isClosedCurve(o.curve, 1e-9)) throw NONE;
      const kind = (['Line', 'Arc', 'Smooth'] as const)[c.int(a[1], 'The type')];
      const side = c.int(a[2], 'The side');
      if (!kind || side < 0 || side > 2) throw NONE;
      const bounds = c.objs(a[3], 'The boundary').map(refFor);
      let next = o.curve;
      let done = false;
      for (const end of side === 2 ? (['start', 'end'] as const) : side === 0 ? (['start'] as const) : (['end'] as const)) {
        const met = await grown(next, end, kind, bounds, reachOf(c));
        if (met) [next, done] = [met, true];
      }
      if (!done) throw NONE;
      c.put(o, { ...o, curve: next });
      return o.id;
    },
  ),
  CB.m(
    'CurveFilletPoints',
    'curve_id_0, curve_id_1 [, radius [, base_point_0 [, base_point_1 [, return_points]]]]',
    'Where to cut two flat curves so that an arc of a radius fits between them: the point on each, the middle of the arc, and the x, y and z axes of its plane. With False for the last, the parameters of the two points in place of the points.',
    (c, a) => {
      const [p, q] = [c.curve(a[0]), c.curve(a[1])];
      const r = c.num(a[2], 'The radius', 1);
      const found = filletAt(p, q, r, c.given(a[3]) ? c.pt(a[3]) : null, c.given(a[4]) ? c.pt(a[4]) : null);
      if (!found) throw NONE;
      const [x, y] = [unit(sub(found.p, found.centre)), unit(sub(found.q, found.centre))];
      const z = unit(cross(x, y));
      const points = c.bool(a[5], true);
      return [points ? out(found.p) : found.t, points ? out(found.q) : found.s, out(found.centre), out(x), out(cross(z, x)), out(z)];
    },
  ),
];
function fail(why: string): never {
  throw new Error(why);
}
const ellipse = (c: Ctx, v: unknown) => {
  const e = ellipseOf(c.curve(v), Math.max(c.tolerance(), 1e-6));
  if (!e) throw NONE;
  return e;
};
/** A smooth curve on a surface through pairs of parameters. */
function through(s: NurbsSurface, pairs: readonly (readonly [number, number])[]): NurbsCurve {
  const flat = interpolate(
    pairs.map(([u, v]) => [u, v, 0] as Vec3),
    3,
  );
  const [t0, t1] = curveDomain(flat);
  const n = Math.max(32, pairs.length * 12);
  const list = Array.from({ length: n + 1 }, (_, i) => {
    const p = curvePoint(flat, t0 + ((t1 - t0) * i) / n);
    return surfacePoint(s, Math.min(surfaceDomainU(s)[1], Math.max(surfaceDomainU(s)[0], p[0])), Math.min(surfaceDomainV(s)[1], Math.max(surfaceDomainV(s)[0], p[1])));
  });
  return interpolate(list, 3);
}
/** The curve carried on from one end until it first meets something; null when it meets nothing as far as the model reaches. */
async function grown(c: NurbsCurve, end: 'start' | 'end', kind: 'Line' | 'Arc' | 'Smooth', bounds: readonly ShapeRef[], most: number): Promise<NurbsCurve | null> {
  const { closestParam } = await import('../../lib/nurbs/core');
  const [t0, t1] = curveDomain(c);
  const own = curveLength(c);
  for (let by = Math.max(own * 0.5, 1e-6); by <= most * 2; by *= 2) {
    const long = extendCurve(c, by, end, kind);
    const [s0, s1] = curveDomain(long);
    // The part that is new: from where the curve ended.
    const joint = closestParam(long, end === 'end' ? curvePoint(c, t1) : curvePoint(c, t0));
    const fresh = end === 'end' ? subCurve(long, joint, s1) : subCurve(long, s0, joint);
    const met = await occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [{ curve: fresh }, ...bounds] });
    const hits = [...met.points, ...met.curves.map(curveStartPoint)]
      .map((p) => ({ t: closestParam(long, p), p }))
      .filter((h) => dist(curvePoint(long, h.t), h.p) < 1e-4 && Math.abs(h.t - joint) > 1e-9 * (s1 - s0) && dist(h.p, curvePoint(long, joint)) > 1e-7);
    if (!hits.length) continue;
    const near = hits.sort((x, y) => Math.abs(x.t - joint) - Math.abs(y.t - joint))[0] as { t: number };
    return end === 'end' ? subCurve(long, s0, near.t) : subCurve(long, near.t, s1);
  }
  return null;
}
/** Where a circle of a radius touches two flat curves: the place nearest the points given (or nearest where they come closest). */
function filletAt(p: NurbsCurve, q: NurbsCurve, r: number, near0: Vec3 | null, near1: Vec3 | null): { p: Vec3; q: Vec3; t: number; s: number; centre: Vec3 } | null {
  const pl = curvePlane(p) ?? curvePlane(q) ?? WORLD_XY;
  const lined = (c: NurbsCurve) => {
    const [t0, t1] = curveDomain(c);
    return Array.from({ length: 400 }, (_, i) => t0 + ((t1 - t0) * i) / 399);
  };
  const normal = (c: NurbsCurve, t: number, way: number): { at: Vec3; to: Vec3 } | null => {
    const [at, d] = curveDerivs(c, t, 1) as [Vec3, Vec3];
    const n = cross(pl.z, d);
    return len(n) < 1e-12 ? null : { at, to: add(at, scale(unit(n), way * r)) };
  };
  const { closest } = { closest: (c: NurbsCurve, x: Vec3) => nearestParam(c, x) };
  let best: { p: Vec3; q: Vec3; t: number; s: number; centre: Vec3; score: number } | null = null;
  for (const way of [1, -1]) {
    // The middles of the circles that touch the first curve on this side: as far from the second as the radius, where it fits.
    const gap = (t: number): number => {
      const n = normal(p, t, way);
      return n ? dist(curvePoint(q, closest(q, n.to)), n.to) - r : Number.NaN;
    };
    const ts = lined(p);
    let before = gap(ts[0] as number);
    for (let i = 1; i < ts.length; i++) {
      const now = gap(ts[i] as number);
      if (before * now <= 0 && Number.isFinite(before) && Number.isFinite(now)) {
        let [a, b, fa] = [ts[i - 1] as number, ts[i] as number, before];
        for (let k = 0; k < 60; k++) {
          const m = (a + b) / 2;
          const fm = gap(m);
          if (fm * fa > 0) [a, fa] = [m, fm];
          else b = m;
        }
        const t = (a + b) / 2;
        const n = normal(p, t, way);
        if (n) {
          const s = closest(q, n.to);
          const on = curvePoint(q, s);
          const [s0, s1] = curveDomain(q);
          // It must touch the second curve along it, not only reach its end.
          const touches = Math.abs(dot(unit(sub(n.to, on)), unit((curveDerivs(q, s, 1) as [Vec3, Vec3])[1]))) < 1e-4;
          if (touches && s > s0 + 1e-9 && s < s1 - 1e-9) {
            const score = (near0 ? dist(n.at, near0) : 0) + (near1 ? dist(on, near1) : 0) + (near0 || near1 ? 0 : dist(n.at, on));
            if (!best || score < best.score) best = { p: n.at, q: on, t, s, centre: n.to, score };
          }
        }
      }
      before = now;
    }
  }
  return best;
}
function nearestParam(c: NurbsCurve, x: Vec3): number {
  const [t0, t1] = curveDomain(c);
  const n = Math.max(24, c.points.length * 6);
  let [best, at] = [Number.POSITIVE_INFINITY, t0];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const d = dist(curvePoint(c, t), x);
    if (d < best) [best, at] = [d, t];
  }
  let step = (t1 - t0) / n;
  for (let k = 0; k < 50; k++) {
    for (const t of [at - step, at + step]) {
      const u = Math.min(t1, Math.max(t0, t));
      const d = dist(curvePoint(c, u), x);
      if (d < best) [best, at] = [d, u];
    }
    step *= 0.62;
  }
  return at;
}
function region(name: string, params: string, help: string, kind: 'union' | 'difference' | 'intersection'): Method {
  return CB.w(name, params, help, async (c, a) => {
    const flat = (v: unknown) => c.objs(v).flatMap((o) => (o.curve ? [o.curve] : []));
    const all = kind === 'union' ? flat(a[0]) : [...flat(a[0]), ...flat(a[1])];
    if (all.length < 2 || all.some((k) => !isClosedCurve(k, 1e-6) || !curvePlane(k))) throw NONE;
    const first = kind === 'union' ? all.slice(0, 1) : flat(a[0]);
    const rest = kind === 'union' ? all.slice(1) : flat(a[1]);
    const made = (await occt<{ curves: NurbsCurve[] }>('regionBoolean', { a: first, b: rest, kind })).curves;
    if (!made.length) throw NONE;
    return putCurves(c, made);
  });
}

/* ----------------------------------------------------------------- surfaces -- */

const roundFor = async (c: Ctx, v: unknown): Promise<Round | null> => {
  const o = c.obj(v);
  if (!o.surface && !(o.brep && o.brep.faces === 1)) return null;
  return roundOf(await under(c, v), Math.max(c.tolerance() * 0.1, 1e-6));
};
const isRound = (name: string, what: string, kind: Round['kind']): Method =>
  SU.w(name, 'object_id', `True for a surface that is a piece of ${what}, whatever it was made with.`, async (c, a) => (await roundFor(c, a[0]))?.kind === kind);
const definition = <K extends Round['kind']>(name: string, help: string, kind: K, tell: (r: Extract<Round, { kind: K }>, c: Ctx) => unknown): Method =>
  SU.w(name, 'surface_id', help, async (c, a) => {
    const r = await roundFor(c, a[0]);
    if (r?.kind !== kind) throw NONE;
    return tell(r as Extract<Round, { kind: K }>, c);
  });
/** The derivatives of a surface at a point, up to an order: S, Su, Sv, Suu, Suv, Svv, and so on. */
function derivatives(s: NurbsSurface, u: number, v: number, order: number): Vec3[] {
  // Along v exactly, by the curve of constant u; along u by differences of those, set so close that they agree to eight places.
  const [u0, u1] = surfaceDomainU(s);
  const alongV = (x: number): Vec3[] => {
    const d = curveDerivs(isoCurveV(s, Math.min(u1, Math.max(u0, x))), v, order) as Vec3[];
    return Array.from({ length: order + 1 }, (_, i) => d[i] ?? [0, 0, 0]);
  };
  const alongU = curveDerivs(isoCurveU(s, v), u, order) as Vec3[];
  const h = (u1 - u0) * 1e-3;
  const at = Math.min(u1 - 4 * h, Math.max(u0 + 4 * h, u));
  // Five values either side of the place, and the weights that give a derivative of any order from them.
  const nodes = Array.from({ length: 9 }, (_, i) => at + (i - 4) * h);
  const rows = nodes.map(alongV);
  const weights = (k: number): number[] => {
    // Fornberg's weights for the k-th derivative at u from values at the nodes.
    const n = nodes.length;
    const c = Array.from({ length: n }, () => new Array<number>(k + 1).fill(0));
    let [c1, c4] = [1, (nodes[0] as number) - u];
    (c[0] as number[])[0] = 1;
    for (let i = 1; i < n; i++) {
      const mn = Math.min(i, k);
      let c2 = 1;
      const c5 = c4;
      c4 = (nodes[i] as number) - u;
      for (let j = 0; j < i; j++) {
        const c3 = (nodes[i] as number) - (nodes[j] as number);
        c2 *= c3;
        const [ci, cj, cp] = [c[i] as number[], c[j] as number[], c[i - 1] as number[]];
        if (j === i - 1) for (let m = mn; m >= 0; m--) ci[m] = (c1 * ((m ? m * (cp[m - 1] as number) : 0) - c5 * (cp[m] as number))) / c2;
        for (let m = mn; m >= 0; m--) cj[m] = (c4 * (cj[m] as number) - (m ? m * (cj[m - 1] as number) : 0)) / c3;
      }
      c1 = c2;
    }
    return c.map((r) => r[k] as number);
  };
  const list: Vec3[] = [];
  for (let n = 0; n <= order; n++)
    for (let j = 0; j <= n; j++) {
      const i = n - j;
      if (j === 0) list.push(alongU[i] ?? [0, 0, 0]);
      else if (i === 0) list.push(alongV(u)[j] as Vec3);
      else {
        const w = weights(i);
        list.push([0, 1, 2].map((k) => rows.reduce((q, r, m) => q + (w[m] as number) * ((r[j] as Vec3)[k] as number), 0)) as unknown as Vec3);
      }
    }
  return list;
}
/** The moments of a shape as Rhino lists them: each with how far it may be off. */
async function moments(c: Ctx, v: unknown, volume: boolean): Promise<unknown> {
  const o = sheet(c, v);
  if (volume && !o.brep?.solid) throw NONE;
  const m = await occt<{ mass: number; centre: Vec3; inertia: number[][] }>('moments', { item: refFor(o), volume });
  const { mass, centre: g } = m;
  const I = (i: number, j: number) => (m.inertia[i] as number[])[j] as number;
  const second = (k: number) => (I(0, 0) + I(1, 1) + I(2, 2)) / 2 - I(k, k);
  const first = g.map((x) => x * mass);
  const seconds = [0, 1, 2].map((k) => second(k) + mass * (g[k] as number) ** 2);
  const products = (
    [
      [0, 1],
      [1, 2],
      [2, 0],
    ] as const
  ).map(([i, j]) => mass * (g[i] as number) * (g[j] as number) - I(i, j));
  const world = [0, 1, 2].map((k) => I(k, k) + mass * (dot(g, g) - (g[k] as number) ** 2));
  const own = [0, 1, 2].map((k) => I(k, k));
  const radii = (list: readonly number[]) => list.map((x) => Math.sqrt(Math.max(0, x) / mass));
  return [first, seconds, products, world, radii(world), own, radii(own)].flatMap((list) => [list.map(round9), list.map((x) => Math.abs(x) * 1e-9)]);
}
/** The pieces of a shape cut by a cutter that lie behind it: on the side its faces look away from. */
async function behind(target: ModelObject, cutter: ModelObject, size: number): Promise<OcShape[]> {
  const pieces = (await occt<{ shapes: OcShape[] }>('split', { target: refFor(target), cutters: [refFor(cutter)], size })).shapes;
  const kept: OcShape[] = [];
  for (const piece of pieces) {
    const faces = await occt<{ middle: Vec3; area: number }[]>('faces', { item: { brep: piece.brep } });
    // The largest face speaks for the piece: a place on it well off the cut.
    const place = faces.sort((x, y) => y.area - x.area)[0]?.middle;
    if (!place) continue;
    const near = await occt<{ point: Vec3; normal: Vec3 | null; inside: boolean }>('nearest', { item: refFor(cutter), point: place });
    const back = cutter.brep?.solid ? near.inside : near.normal ? dot(sub(place, near.point), near.normal) < 0 : false;
    if (back) kept.push(piece);
  }
  return kept;
}
const surfaceMethods: readonly Method[] = [
  isRound('IsPlaneSurface', 'a plane', 'plane'),
  isRound('IsSphere', 'a ball', 'sphere'),
  isRound('IsCylinder', 'a cylinder', 'cylinder'),
  isRound('IsCone', 'a cone', 'cone'),
  isRound('IsTorus', 'a ring', 'torus'),
  definition('SurfaceSphere', 'The ball a surface is a piece of: the plane through its middle, and its radius.', 'sphere', (r, c) => [c.planeOut(r.plane), r.radius]),
  definition('SurfaceCylinder', 'The cylinder a surface is a piece of: the plane of its foot, its height and its radius.', 'cylinder', (r, c) => [c.planeOut(r.plane), r.height, r.radius]),
  definition('SurfaceCone', 'The cone a surface is a piece of: the plane at its apex (its z runs down the middle), its height, and the radius of its foot.', 'cone', (r, c) => [
    c.planeOut(r.plane),
    r.height,
    r.radius,
  ]),
  definition('SurfaceTorus', 'The ring a surface is a piece of: its plane, the radius of the ring and that of its tube.', 'torus', (r, c) => [c.planeOut(r.plane), r.major, r.minor]),
  SU.m('IsSurfacePeriodic', 'surface_id, direction', 'True for a surface that closes on itself smoothly in u (0) or v (1).', (c, a) => {
    const s = c.surface(a[0]);
    const v = c.int(a[1], 'The direction') === 1;
    return isPeriodic(v ? isoCurveV(s, surfaceDomainU(s)[0]) : isoCurveU(s, surfaceDomainV(s)[0]));
  }),
  SU.m(
    'MakeSurfacePeriodic',
    'surface_id, direction [, delete]',
    'Makes a surface close on itself smoothly in u (0) or v (1); its shape changes near the seam. With True it takes the place of the surface it was made from.',
    (c, a) => {
      const o = c.obj(a[0]);
      if (!o.surface) throw NONE;
      const next = alongSurface(o.surface, c.int(a[1], 'The direction') === 1, makePeriodic);
      if (c.bool(a[2], false)) {
        c.put(o, { ...o, surface: next });
        return o.id;
      }
      return c.add1(make('surface', o.layer, { surface: next }));
    },
  ),
  SU.m(
    'InsertSurfaceKnot',
    'surface_id, parameters, v_direction [, symmetrical]',
    'Adds a knot to a surface at a pair of parameters, in u (False) or v (True); its shape stays exactly as it is. With True for the last, another as far from the other end.',
    (c, a) => {
      const o = c.obj(a[0]);
      if (!o.surface || !isArr(a[1])) throw NONE;
      const v = c.bool(a[2], false);
      const [t0, t1] = v ? surfaceDomainV(o.surface) : surfaceDomainU(o.surface);
      const at = c.num((a[1] as unknown[])[v ? 1 : 0], 'The parameter');
      if (at <= t0 || at >= t1) return false;
      const all = c.bool(a[3], false) && Math.abs(t0 + t1 - 2 * at) > 1e-9 ? [at, t0 + t1 - at] : [at];
      c.put(o, { ...o, surface: alongSurface(o.surface, v, (k) => all.reduce((q, t) => insertKnot(q, t), k)) });
      return true;
    },
  ),
  SU.m(
    'RemoveSurfaceKnot',
    'surface_id, parameters, v_direction',
    'Takes out the knot nearest a pair of parameters, in u (False) or v (True), and refits the surface; its shape changes a little.',
    (c, a) => {
      const o = c.obj(a[0]);
      if (!o.surface || !isArr(a[1])) throw NONE;
      const v = c.bool(a[2], false);
      const at = c.num((a[1] as unknown[])[v ? 1 : 0], 'The parameter');
      c.put(o, { ...o, surface: alongSurface(o.surface, v, (k) => removeKnot(k, at)) });
      return true;
    },
  ),
  SU.m('ChangeSurfaceDegree', 'surface_id, degree', 'Changes the degree of a surface, given as one number or as those of u and v: raising it keeps the shape exactly, lowering it refits.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.surface) throw NONE;
    const [du, dv] = isArr(a[1]) ? [c.int((a[1] as unknown[])[0], 'The degree in u'), c.int((a[1] as unknown[])[1], 'The degree in v')] : [c.int(a[1], 'The degree'), c.int(a[1], 'The degree')];
    if (du < 1 || dv < 1 || du > 11 || dv > 11) throw NONE;
    let s = o.surface;
    if (du < s.degreeU || dv < s.degreeV) s = rebuildSurface(s, Math.max(s.points.length, du + 1), Math.max((s.points[0] as Vec3[]).length, dv + 1), Math.min(du, dv, Math.max(s.degreeU, s.degreeV)));
    if (du > s.degreeU || dv > s.degreeV) s = elevateSurface(s, Math.max(du, s.degreeU), Math.max(dv, s.degreeV));
    c.put(o, { ...o, surface: s });
    return true;
  }),
  SU.m('SurfaceEditPoints', 'surface_id [, return_parameters [, return_all]]', 'The edit points of a surface: those on it that go with its control points. With True, their parameters.', (c, a) => {
    const s = c.surface(a[0]);
    const us = greville({ degree: s.degreeU, knots: [...s.knotsU], points: s.points.map((r) => r[0] as Vec3), weights: s.weights.map((r) => r[0] as number) });
    const vs = greville({ degree: s.degreeV, knots: [...s.knotsV], points: [...(s.points[0] as Vec3[])], weights: [...(s.weights[0] as number[])] });
    // On a closed surface the last of a row lies where the first does; False leaves those out.
    const all = c.bool(a[2], true);
    const closed = (n: readonly number[], at: (t: number) => Vec3) => !all && n.length > 1 && dist(at(n[0] as number), at(n[n.length - 1] as number)) < 1e-9;
    const [uu, vv] = [closed(us, (u) => surfacePoint(s, u, vs[0] as number)) ? us.slice(0, -1) : us, closed(vs, (v) => surfacePoint(s, us[0] as number, v)) ? vs.slice(0, -1) : vs];
    return uu.flatMap((u) => vv.map((v) => (c.bool(a[1], false) ? [u, v] : out(surfacePoint(s, u, v)))));
  }),
  SU.m('SurfaceEvaluate', 'surface_id, parameters, order', 'The point of a surface at a pair of parameters and its derivatives there up to an order: S, Su, Sv, Suu, Suv, Svv and so on.', (c, a) => {
    const s = c.surface(a[0]);
    if (!isArr(a[1])) throw NONE;
    const [u, v] = [c.num((a[1] as unknown[])[0], 'u'), c.num((a[1] as unknown[])[1], 'v')];
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
    if (u < u0 - 1e-9 || u > u1 + 1e-9 || v < v0 - 1e-9 || v > v1 + 1e-9) throw NONE;
    return derivatives(s, u, v, Math.min(6, Math.max(0, c.int(a[2], 'The order', 1)))).map(out);
  }),
  SU.m('SurfaceIsocurveDensity', 'surface_id [, density]', 'How many isocurves a surface is drawn with between its edges (−1 none, 0 only the edges); given a number, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.surface) throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, isocurves: Math.max(-1, Math.min(200, c.int(a[1], 'The number'))) });
    return o.isocurves ?? 3;
  }),
  SU.w(
    'SurfaceAreaMoments',
    'surface_id',
    'The area moments of a surface or polysurface: the first moments, the second moments, the products, the moments of inertia about the world’s axes and their radii of gyration, and both again about axes through the centre; after each how far it may be off.',
    (c, a) => moments(c, a[0], false),
  ),
  SU.w('SurfaceVolumeMoments', 'surface_id', 'The volume moments of a solid, listed as SurfaceAreaMoments lists those of an area.', (c, a) => moments(c, a[0], true)),
  SU.w(
    'AddPatch',
    'object_ids, spans_or_surface [, tolerance [, trim [, point_spacing [, flexibility [, surface_pull [, fix_edges]]]]]]',
    'Adds a surface fitted through curves, points, clouds and the points of meshes, cut off at the curves that go round it unless False is given for trim. The second is the spans each way (one number, or those of u and v), or a surface of about the right shape to set out from. How closely the curves are sampled and how stiff the surface is are the kernel’s own choice: the last four change nothing.',
    async (c, a) => {
      const objs = c.objs(a[0]).filter((o) => o.curve || o.point || o.cloud || o.mesh);
      if (!objs.length) throw NONE;
      const start = typeof a[1] === 'string' ? c.surface(a[1], 'The starting surface') : null;
      const spans = isArr(a[1]) ? Math.max(...(a[1] as unknown[]).map((n) => c.int(n, 'The spans'))) : typeof a[1] === 'number' ? c.int(a[1], 'The spans') : 10;
      const made = await patched(objs, { spans, trim: c.bool(a[3], true), ...(start ? { start } : {}) });
      return c.add1(made.brep ? make('brep', c.ui.layer(), { brep: made.brep, material: DEFAULT_MATERIAL }) : make('surface', c.ui.layer(), { surface: made.surface as NurbsSurface }));
    },
  ),
  SU.w('AddRailRevSrf', 'profile, rail, axis [, scale_height]', 'Adds a surface made by turning a profile about an axis (an array of two points) while its end follows a rail curve.', async (c, a) => {
    const axis = c.pts(a[2], 'The axis', 2);
    const made = await c.command(`RailRevolve ${c.obj(a[0]).id} ${c.obj(a[1]).id} ${typed(axis[0] as Vec3)} ${typed(axis[1] as Vec3)}`);
    if (!made.length) throw NONE;
    return (made[0] as ModelObject).id;
  }),
  SU.w('AddCutPlane', 'object_ids, start, end [, normal]', 'Adds a flat surface through objects, standing on a line: square to the construction plane, or along a direction given.', async (c, a) => {
    const objs = c.objs(a[0]);
    const [p, q] = [c.pt(a[1], 'The start'), c.pt(a[2], 'The end')];
    if (dist(p, q) < 1e-12) throw NONE;
    const up = unit(c.given(a[3]) ? c.pt(a[3], 'The normal') : c.ui.cplane().z);
    const x = unit(sub(q, p));
    if (len(cross(x, up)) < 1e-9) throw NONE;
    const box = boundsOf(objs);
    if (!box) throw NONE;
    const pl = planeFrom(p, x, up);
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => toPlane(pl, [k & 1 ? box.max[0] : box.min[0], k & 2 ? box.max[1] : box.min[1], k & 4 ? box.max[2] : box.min[2]]));
    const [x0, x1, y0, y1] = [Math.min(...corners.map((v) => v[0])), Math.max(...corners.map((v) => v[0])), Math.min(...corners.map((v) => v[1])), Math.max(...corners.map((v) => v[1]))];
    const { planeSurface } = await import('../../lib/nurbs/core');
    return c.add1(make('surface', c.ui.layer(), { surface: planeSurface(fromPlane(pl, [x0, y0, 0]), fromPlane(pl, [x1, y0, 0]), fromPlane(pl, [x1, y1, 0]), fromPlane(pl, [x0, y1, 0])) }));
  }),
  SU.w(
    'AddSrfContourCrvs',
    'object_id, points_or_plane [, interval]',
    'Adds the curves where a surface or polysurface is cut by planes: by one plane, or by planes square to the line between two points, an interval apart.',
    async (c, a) => {
      const o = c.obj(a[0]);
      const given = a[1];
      const two = isArr(given) && given.length === 2;
      let planes: Plane[];
      if (two) {
        const [p, q] = c.pts(given, 'The points', 2) as [Vec3, Vec3];
        const step = c.num(a[2], 'The interval');
        if (dist(p, q) < 1e-12 || step <= 0) throw NONE;
        const d = unit(sub(q, p));
        planes = Array.from({ length: Math.min(2000, Math.floor(dist(p, q) / step + 1e-9) + 1) }, (_, k) => planeFromNormal(add(p, scale(d, k * step)), d));
      } else planes = [c.plane(given, 'The plane')];
      const made = (await occt<{ curves: NurbsCurve[] }[]>('sections', { items: [refFor(o)], planes, size: reachOf(c) })).flatMap((s) => s.curves);
      if (!made.length) throw NONE;
      return putCurves(c, made);
    },
  ),
  SU.w('DuplicateEdgeCurves', 'object_id [, select]', 'Adds the edges of a surface or polysurface as curves.', async (c, a) => {
    const kinds = await occt<{ naked: NurbsCurve[]; interior: NurbsCurve[]; nonManifold: NurbsCurve[] }>('edgeKinds', { item: refFor(sheet(c, a[0])) });
    const ids = putCurves(c, [...kinds.naked, ...kinds.interior, ...kinds.nonManifold]);
    if (c.bool(a[1], false)) c.ui.select(ids);
    return ids;
  }),
  SU.w('ExtractSurface', 'object_id, faces [, copy]', 'Takes faces of a polysurface out of it, by their numbers; with True, copies of them.', async (c, a) => {
    const o = c.obj(a[0]);
    if (!o.brep) throw NONE;
    const faces = (isArr(a[1]) ? a[1] : [a[1]]).map((f) => c.int(f, 'The face'));
    if (faces.some((f) => f < 0 || f >= (o.brep?.faces ?? 0))) throw NONE;
    const cut = await occt<{ extracted: OcShape[]; rest: OcShape[] }>('extract', { brep: o.brep.brep, faces });
    if (!c.bool(a[2], false))
      c.ui.replace(
        [o],
        cut.rest.map((b, i) => (i === 0 ? { ...o, brep: b } : { ...make('brep', o.layer, { brep: b, material: o.material ?? DEFAULT_MATERIAL }), name: o.name })),
      );
    return putBreps(c, cut.extracted, o);
  }),
  SU.w('ExtrudeSurface', 'surface_id, curve_id [, cap]', 'Adds the solid a surface sweeps when it is moved along a curve; with False only its sides (for a straight curve).', async (c, a) => {
    const s = sheet(c, a[0]);
    const path = c.curve(a[1]);
    if (c.bool(a[2], true)) {
      const made = await c.command(`ExtrudeSrfAlongCrv ${s.id} Enter ${c.obj(a[1]).id}`);
      if (!made.length) throw NONE;
      return (made[0] as ModelObject).id;
    }
    const way = sub(curveEndPoint(path), curveStartPoint(path));
    if (Math.abs(len(way) - curveLength(path)) > 1e-6 * len(way)) throw new Error('Without its ends a surface can be extruded along a straight curve only.');
    const rims = await occt<NurbsCurve[]>('borders', { brep: s.brep?.brep ?? (await occt<OcShape>('fromSurfaces', { surfaces: [s.surface], solid: false })).brep });
    const walls = await occt<OcShape[]>('extrudeShape', { curves: rims, vector: way });
    return put1(putBreps(c, walls, s));
  }),
  SU.w(
    'FilletSurfaces',
    'surface_0, surface_1, radius [, parameters_0 [, parameters_1]]',
    'Adds the rounding of a radius between two surfaces that meet or cross; the surfaces stay as they are. The parameters say on which part of each it lies.',
    async (c, a) => {
      const [p, q] = [c.obj(a[0]), c.obj(a[1])];
      if (!p.surface || !q.surface) throw NONE;
      const at = (s: NurbsSurface, v: unknown): Vec3 => {
        const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
        return isArr(v) ? surfacePoint(s, c.num(v[0], 'u'), c.num(v[1], 'v')) : surfacePoint(s, (u0 + u1) / 2, (v0 + v1) / 2);
      };
      const r = c.num(a[2], 'The radius');
      const parts = await occt<OcShape[]>('filletSurfaces', { a: { surface: p.surface }, b: { surface: q.surface }, pickA: at(p.surface, a[3]), pickB: at(q.surface, a[4]), r1: r, r2: r });
      // Of what comes back, the faces that lie on neither surface are the rounding.
      const rounding: OcShape[] = [];
      for (const b of parts) {
        const faces = await occt<{ middle: Vec3 }[]>('faces', { item: { brep: b.brep } });
        const own = faces.flatMap((f, i) =>
          [p.surface, q.surface].every((s) => dist(surfacePoint(s as NurbsSurface, ...surfaceClosest(s as NurbsSurface, f.middle)), f.middle) > r * 1e-3) ? [i] : [],
        );
        if (own.length === faces.length) rounding.push(b);
        else if (own.length) rounding.push(...(await occt<{ extracted: OcShape[] }>('extract', { brep: b.brep, faces: own })).extracted);
      }
      if (!rounding.length) throw NONE;
      return putBreps(c, rounding, p);
    },
  ),
  SU.w('IntersectBreps', 'brep_0, brep_1 [, tolerance]', 'Adds the curves and points where two surfaces or polysurfaces meet, as they are trimmed.', async (c, a) => {
    const met = await occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [refFor(sheet(c, a[0])), refFor(sheet(c, a[1]))] });
    return c.add([...joinCurves(met.curves, 1e-6).map((k) => make('curve', c.ui.layer(), { curve: k })), ...met.points.map((p) => make('point', c.ui.layer(), { point: p }))]);
  }),
  SU.m('IntersectSpheres', 'plane_0, radius_0, plane_1, radius_1', 'Where two balls meet: 0 and a point, 1 and the plane of a circle with its radius, or 2 when they are the same ball.', (c, a) => {
    const [p, q] = [c.plane(a[0]).o, c.plane(a[2]).o];
    const [r, s] = [c.num(a[1], 'The first radius'), c.num(a[3], 'The second radius')];
    if (r <= 0 || s <= 0) throw NONE;
    const d = dist(p, q);
    const tol = 1e-9 * Math.max(r, s, 1);
    if (d < tol) {
      if (Math.abs(r - s) < tol) return [2];
      throw NONE;
    }
    if (d > r + s + tol || d < Math.abs(r - s) - tol) throw NONE;
    const way = unit(sub(q, p));
    const h = (d * d + r * r - s * s) / (2 * d);
    const at = add(p, scale(way, h));
    const w = Math.sqrt(Math.max(0, r * r - h * h));
    return w < Math.sqrt(tol) ? [0, out(at)] : [1, c.planeOut(planeFromNormal(at, way)), w];
  }),
  SU.w('ShrinkTrimmedSurface', 'object_id [, copy]', 'Cuts the surfaces under trimmed faces down to what the faces use. True when it did, or with True for the copy its id.', async (c, a) => {
    const o = c.obj(a[0]);
    if (!o.brep) return false;
    const [next] = (await occt<{ shapes: OcShape[]; shrunk: number }>('shrink', { item: refFor(o) })).shapes;
    if (!next) return false;
    if (c.bool(a[1], false)) return put1(putBreps(c, [next], o));
    c.put(o, { ...o, brep: next });
    return true;
  }),
  SU.w('SplitBrep', 'brep_id, cutter_id [, delete]', 'Cuts a surface or polysurface with another and adds the pieces; with True the one cut goes.', async (c, a) => {
    const [o, k] = [sheet(c, a[0]), sheet(c, a[1])];
    let pieces: OcShape[];
    try {
      pieces = (await occt<{ shapes: OcShape[] }>('split', { target: refFor(o), cutters: [refFor(k)], size: reachOf(c) })).shapes;
    } catch {
      throw NONE;
    }
    const ids = putBreps(c, pieces, o);
    if (c.bool(a[2], false)) c.ui.remove([o]);
    return ids;
  }),
  SU.w(
    'TrimBrep',
    'object_id, cutter [, tolerance]',
    'Cuts a surface or polysurface with another (or a plane) and keeps what lies behind the cutter: inside a solid, or on the side a surface looks away from.',
    async (c, a) => {
      const o = sheet(c, a[0]);
      let cutter: ModelObject;
      if (typeof a[1] === 'string') cutter = sheet(c, a[1], 'The cutter');
      else {
        const pl = c.plane(a[1], 'The cutter');
        const r = reachOf(c) * 2;
        const { planeSurface } = await import('../../lib/nurbs/core');
        cutter = make('surface', '', { surface: planeSurface(fromPlane(pl, [-r, -r, 0]), fromPlane(pl, [r, -r, 0]), fromPlane(pl, [r, r, 0]), fromPlane(pl, [-r, r, 0])) });
      }
      let kept: OcShape[];
      try {
        kept = await behind(o, cutter, reachOf(c));
      } catch {
        throw NONE;
      }
      if (!kept.length) throw NONE;
      c.ui.replace(
        [o],
        kept.map((b, i) =>
          i === 0 ? { ...o, kind: 'brep' as const, surface: undefined, brep: b } : { ...make('brep', o.layer, { brep: b, material: o.material ?? DEFAULT_MATERIAL }), name: o.name },
        ),
      );
      return c.ui.last().length
        ? [
            o.id,
            ...c.ui
              .all()
              .filter((x) => x.layer === o.layer && x.name === o.name && x.id !== o.id && kept.some((b) => b === x.brep))
              .map((x) => x.id),
          ]
        : [o.id];
    },
  ),
  SU.w(
    'UnrollSurface',
    'surface_id [, explode [, following [, absolute_tolerance [, relative_tolerance]]]]',
    'Adds a surface or polysurface laid out flat, its faces joined along their folds unless the second is True. Given curves and points that lie on it, these are laid out too, and the answer is two arrays: the sheets, and what followed.',
    async (c, a) => {
      const following = c.given(a[2]) ? c.objs(a[2]).filter((o) => o.curve || o.point) : [];
      const made = await unrolled(
        c.ui,
        sheet(c, a[0]),
        { explode: c.bool(a[1], false), marks: following, ...(c.given(a[3]) ? { tolerance: Math.max(1e-9, c.num(a[3], 'The tolerance')) } : {}) },
        c.ui.cplane(),
      );
      const sheets = c.add(made.sheets);
      if (!c.given(a[2])) return sheets;
      return [sheets, c.add(made.marks.flatMap((m) => m.objects))];
    },
  ),
];

/* ------------------------------------------------------------------- meshes -- */

/** The flat faces that fill closed flat curves, those inside others as holes. */
function filled(curves: readonly NurbsCurve[]): TriMesh {
  const pl = curvePlane(curves[0] as NurbsCurve);
  if (!pl || curves.some((k) => !isClosedCurve(k, 1e-6))) throw NONE;
  const loops = curves.map((k) =>
    toPolyline(k, Math.max(1e-4, curveLength(k) * 5e-4))
      .slice(0, -1)
      .map((p) => toPlane(pl, p))
      .map((p) => [p[0], p[1]] as [number, number]),
  );
  const t = triangulate(loops[0] as [number, number][], loops.slice(1));
  return { positions: t.points.flatMap((p) => fromPlane(pl, [p[0], p[1], 0])), indices: t.triangles };
}
const putMesh = (c: Ctx, m: FacedMesh, like?: ModelObject): string =>
  c.add1({
    ...make('mesh', like?.layer ?? c.ui.layer(), {
      mesh: { positions: [...m.positions], indices: [...m.indices], ...(m.faces ? { faces: m.faces } : {}), ...(m.colours ? { colours: m.colours } : {}) },
      material: like?.material ?? DEFAULT_MATERIAL,
    }),
    ...(like?.colour ? { colour: like.colour } : {}),
  });
const meshMethods: readonly Method[] = [
  ME.m('AddPlanarMesh', 'object_id [, delete]', 'Adds the flat mesh that fills a closed flat curve; with True the curve goes.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.curve) throw NONE;
    const id = putMesh(c, filled([o.curve]), o);
    if (c.bool(a[1], false)) c.ui.remove([o]);
    return id;
  }),
  ME.m('MeshPolyline', 'polyline_id', 'Adds a mesh that fills a closed polyline, with its corners for corners.', (c, a) => {
    const k = c.curve(a[0]);
    if (k.degree !== 1 || !isClosedCurve(k, 1e-9)) throw NONE;
    return putMesh(c, filled([k]));
  }),
  ME.m('DuplicateMeshBorder', 'mesh_id', 'Adds the open edges of a mesh as polylines.', (c, a) => {
    const p = polyOf(meshObject(c, a[0]).mesh);
    const rings = nakedRings(p).filter((r) => r.length > 1);
    if (!rings.length) throw NONE;
    return putCurves(
      c,
      rings.map((r) => polyline([...r, r[0] as number].map((v) => p.vertices[v] as Vec3))),
    );
  }),
  ME.m('ExplodeMeshes', 'mesh_ids [, delete]', 'Adds the parts of meshes that hang together by welded edges, each as a mesh of its own; with True the meshes themselves go.', (c, a) => {
    const objs = c.objs(a[0]).filter((o) => o.mesh);
    const ids = objs.flatMap((o) => {
      const m = o.mesh as FacedMesh;
      const parts = facesTogether(m, 'edges');
      return parts.length < 2 ? [] : parts.map((faces) => putMesh(c, facesAlone(m, faces), o));
    });
    if (!ids.length) throw NONE;
    if (c.bool(a[1], false)) c.ui.remove(objs);
    c.created = ids;
    return ids;
  }),
  ME.m('IsMeshManifold', 'object_id', 'True for a mesh of which no edge has more than two faces.', (c, a) => {
    const m = trianglesOf(meshObject(c, a[0]));
    const place = (v: number) => [0, 1, 2].map((k) => Math.round((m.positions[3 * v + k] as number) * 1e7)).join();
    const uses = new Map<string, number>();
    for (let i = 0; i < m.indices.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const key = [place(m.indices[i + k] as number), place(m.indices[i + ((k + 1) % 3)] as number)].sort().join('|');
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    return [...uses.values()].every((n) => n <= 2);
  }),
  ME.w(
    'MeshBooleanSplit',
    'input_0, input_1 [, delete]',
    'Cuts closed meshes with others and adds both parts of each: what lies outside the others and what lies inside. The meshes cut go unless told to stay.',
    async (c, a) => {
      const [first, second] = [c.objs(a[0]).filter((o) => o.mesh), c.objs(a[1]).filter((o) => o.mesh)];
      if (!first.length || !second.length) throw NONE;
      const ids: string[] = [];
      for (const o of first) {
        let [outside, inside]: [TriMesh | null, TriMesh[]] = [trianglesOf(o), []];
        for (const k of second) {
          if (!outside) break;
          const common = await meshBoolean(outside, trianglesOf(k), 'intersection');
          if (!common.indices.length) continue;
          inside = [...inside, common];
          const rest = await meshBoolean(outside, trianglesOf(k), 'difference');
          outside = rest.indices.length ? rest : null;
        }
        if (inside.length) for (const m of [...(outside ? [outside] : []), ...inside]) ids.push(putMesh(c, m, o));
      }
      if (!ids.length) throw NONE;
      if (c.bool(a[2], true)) c.ui.remove(first);
      c.created = ids;
      return ids;
    },
  ),
  ME.m('MeshMeshIntersection', 'mesh_0, mesh_1 [, tolerance]', 'Where two meshes go through each other: for each run its corners, as an array of points.', (c, a) => {
    const runs = meshIntersections(trianglesOf(meshObject(c, a[0])), trianglesOf(meshObject(c, a[1])));
    if (!runs.length) throw NONE;
    return runs.map((r) => r.map(out));
  }),
  ME.w('MeshOutline', 'object_ids [, view]', 'Adds the outlines of meshes as the view sees them, on its construction plane.', async (c, a) => {
    const made = await inView(c, c.given(a[1]) ? viewNumber(c, a[1]) : c.ui.view.active(), () =>
      c.command(
        `MeshOutline ${c
          .objs(a[0])
          .map((o) => o.id)
          .join(' ')} Enter`,
      ),
    );
    if (!made.length) throw NONE;
    return made.map((o) => o.id);
  }),
  ME.w(
    'MeshToNurb',
    'object_id [, trimmed_triangles [, delete]]',
    'Adds the polysurface made of the faces of a mesh, a solid when the mesh is closed; with True for the last the mesh goes.',
    async (c, a) => {
      const o = meshObject(c, a[0]);
      const made = await c.command(`MeshToNURB ${o.id} Enter`);
      if (!made.length) throw NONE;
      if (c.bool(a[2], false)) c.ui.remove(c.ui.all().filter((x) => x.id === o.id));
      return made.map((x) => x.id);
    },
  ),
  ME.m('MeshVertexColors', 'mesh_id [, colors]', 'The colours at the vertices of a mesh; given as many colours, changes them, and given Null for none takes them off.', (c, a) => {
    const o = meshObject(c, a[0]);
    const now = o.mesh.colours;
    // (0 is what Rhino's Python has for "none told".)
    if (a.length > 1 && a[1] !== undefined && a[1] !== 0) {
      const { colours: _, ...bare } = o.mesh;
      if (a[1] === null) c.put(o, { ...o, mesh: bare });
      else {
        const list = isArr(a[1]) ? a[1] : fail('The colours are an array, one for each vertex.');
        if (list.length !== o.mesh.positions.length / 3) throw NONE;
        c.put(o, { ...o, mesh: { ...bare, colours: list.flatMap((v) => channels(c.colour(v))) } });
      }
    }
    if (!now?.length) {
      if (a.length > 1 && a[1] !== 0) return null;
      throw NONE;
    }
    return Array.from({ length: now.length / 3 }, (_, i) => c.colourOut(hexOf(now, i)));
  }),
  ME.m('MeshVertexFaces', 'mesh_id, vertex', 'The numbers of the faces that share a vertex of a mesh.', (c, a) => {
    const m = meshObject(c, a[0]).mesh;
    const v = c.int(a[1], 'The vertex');
    if (v < 0 || v >= m.positions.length / 3) throw NONE;
    const faces = m.faces ?? Array.from({ length: m.indices.length / 3 }, (_, i) => m.indices.slice(3 * i, 3 * i + 3));
    return faces.flatMap((f, i) => (f.includes(v) ? [i] : []));
  }),
  ME.m('ProjectPointToMesh', 'points, mesh_ids, direction', 'Points thrown onto meshes along a direction, both ways: all the places they strike.', (c, a) => {
    const points = isArr(a[0]) && isArr((a[0] as unknown[])[0]) ? c.pts(a[0]) : [c.pt(a[0])];
    const meshes = c.objs(a[1]).flatMap((o) => (o.mesh ? [trianglesOf(o)] : []));
    const way = c.pt(a[2], 'The direction');
    if (!meshes.length || len(way) < 1e-12) throw NONE;
    const hits = points.flatMap((p) => meshes.flatMap((m) => strikes(m, p, unit(way))));
    if (!hits.length) throw NONE;
    return hits.map(out);
  }),
];
/** Every place a line strikes a mesh, in order along it. */
function strikes(m: TriMesh, p: Vec3, d: Vec3): Vec3[] {
  const list: Vec3[] = [];
  let far = 1;
  for (let i = 0; i < m.positions.length; i += 3) far = Math.max(far, dist(p, m.positions.slice(i, i + 3) as unknown as Vec3));
  let from = sub(p, scale(d, far * 2));
  for (let k = 0; k < 1000; k++) {
    const hit = rayMesh(m, from, d);
    if (!hit) break;
    if (!list.length || dist(list[list.length - 1] as Vec3, hit.point) > 1e-9 * far) list.push(hit.point);
    from = add(hit.point, scale(d, 1e-7 * far));
  }
  return list;
}
export const channels = (hex: string): number[] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
const hexOf = (list: readonly number[], i: number): string =>
  `#${[0, 1, 2]
    .map((k) =>
      Math.round(Math.min(1, Math.max(0, list[3 * i + k] ?? 0)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const viewNumber = (c: Ctx, v: unknown): number => {
  const name = c.str(v, 'The view').toLowerCase();
  for (let i = 0; i < c.ui.view.count(); i++) if (c.ui.view.name(i).toLowerCase() === name) return i;
  throw NONE;
};

/* -------------------------------------------------------------------- grips -- */

const gripsOf = (c: Ctx, v: unknown): { o: ModelObject; points: Vec3[] } => {
  const o = c.obj(v);
  const points = gripPoints(o);
  if (!points) throw NONE;
  return { o, points };
};
const gripsOn = (c: Ctx, o: ModelObject): boolean => c.ui.pointsFor().includes(o.id);
const gripAt = (c: Ctx, points: readonly Vec3[], v: unknown): number => {
  const i = c.int(v, 'The number of the control point');
  if (i < 0 || i >= points.length) throw NONE;
  return i;
};
/** The control point next to one along a curve, or along a surface's u (0) or v (1). */
const stepGrip = (c: Ctx, a: unknown[], by: 1 | -1): number => {
  const { o, points } = gripsOf(c, a[0]);
  const i = gripAt(c, points, a[1]);
  let next = i + by;
  if (o.surface) {
    const nv = (o.surface.points[0] as Vec3[]).length;
    const [row, column] = [Math.floor(i / nv), i % nv];
    if (c.int(a[2], 'The direction', 0) === 1) next = column + by >= 0 && column + by < nv ? i + by : -1;
    else next = row + by >= 0 && row + by < points.length / nv ? i + by * nv : -1;
  } else if (o.curve && isClosedCurve(o.curve, 1e-9)) next = (next + points.length) % points.length;
  if (next < 0 || next >= points.length) throw NONE;
  if (c.bool(a[3], true) && !gripsOn(c, o)) c.ui.pointsFor([...c.ui.pointsFor(), o.id]);
  return next;
};
/** Asks for a control point: the one shown nearest the point that is clicked or typed. */
async function askGrip(c: Ctx, message: string, taken: ReadonlySet<string>, last: boolean): Promise<{ id: string; index: number; point: Vec3 } | null> {
  const shown = c.ui.all().filter((o) => gripsOn(c, o) || (c.ui.flag('points') && c.ui.selection().some((s) => s.id === o.id)));
  const all = shown.flatMap((o) => (gripPoints(o) ?? []).map((point, index) => ({ id: o.id, index, point })));
  if (!all.length) throw new Error('No control points are shown: Rhino.EnableObjectGrips shows those of an object.');
  const p = await c.ui.point(message, { optional: last });
  if (!p) return null;
  const free = all.filter((g) => !taken.has(gripKey(g.id, g.index)));
  return free.sort((x, y) => dist(x.point, p) - dist(y.point, p))[0] ?? null;
}
const gripMethods: readonly Method[] = [
  GP.m('EnableObjectGrips', 'object_id [, on]', 'Shows the control points of an object, or with False hides them.', (c, a) => {
    const { o } = gripsOf(c, a[0]);
    const rest = c.ui.pointsFor().filter((id) => id !== o.id);
    const on = c.bool(a[1], true);
    c.ui.pointsFor(on ? [...rest, o.id] : rest);
    if (!on)
      c.ui.grips(
        c.ui.grips().filter((k) => parseGrip(k).id !== o.id),
        'set',
      );
    return true;
  }),
  GP.m('ObjectGripsOn', 'object_id', 'True while the control points of an object are shown.', (c, a) => gripsOn(c, c.obj(a[0]))),
  GP.m('ObjectGripCount', 'object_id', 'How many control points an object has.', (c, a) => gripsOf(c, a[0]).points.length),
  GP.m('ObjectGripLocation', 'object_id, index [, point]', 'Where a control point is; given a point, moves it there, and the shape with it.', (c, a) => {
    const { o, points } = gripsOf(c, a[0]);
    const i = gripAt(c, points, a[1]);
    if (c.given(a[2])) {
      const to = c.pt(a[2]);
      c.put(
        o,
        withGripPoints(
          o,
          points.map((p, k) => (k === i ? to : p)),
        ),
      );
    }
    return out(points[i] as Vec3);
  }),
  GP.m('ObjectGripLocations', 'object_id [, points]', 'Where the control points of an object are; given as many points, moves them there.', (c, a) => {
    const { o, points } = gripsOf(c, a[0]);
    if (c.given(a[1])) {
      const to = c.pts(a[1]);
      if (to.length !== points.length) throw NONE;
      c.put(o, withGripPoints(o, to));
    }
    return points.map(out);
  }),
  GP.m('SelectObjectGrip', 'object_id, index', 'Selects one control point of an object; False when they are not shown.', (c, a) => {
    const { o, points } = gripsOf(c, a[0]);
    const i = gripAt(c, points, a[1]);
    if (!gripsOn(c, o)) return false;
    c.ui.grips([gripKey(o.id, i)], 'add');
    return true;
  }),
  GP.m('SelectObjectGrips', 'object_id', 'Selects all the control points of an object, and answers with how many; Null when they are not shown.', (c, a) => {
    const { o, points } = gripsOf(c, a[0]);
    if (!gripsOn(c, o)) throw NONE;
    c.ui.grips(
      points.map((_, i) => gripKey(o.id, i)),
      'add',
    );
    return points.length;
  }),
  GP.m('SelectedObjectGrips', 'object_id', 'The numbers of the control points of an object that are selected.', (c, a) => {
    const { o } = gripsOf(c, a[0]);
    const picked = c.ui
      .grips()
      .map(parseGrip)
      .flatMap((g) => (g.id === o.id ? [g.index] : []));
    if (!picked.length) throw NONE;
    return picked.sort((x, y) => x - y);
  }),
  GP.m('ObjectGripsSelected', 'object_id', 'True when a control point of an object is selected.', (c, a) => {
    const { o } = gripsOf(c, a[0]);
    return c.ui.grips().some((k) => parseGrip(k).id === o.id);
  }),
  GP.m('UnselectObjectGrip', 'object_id, index', 'Unselects one control point of an object.', (c, a) => {
    const { o, points } = gripsOf(c, a[0]);
    const key = gripKey(o.id, gripAt(c, points, a[1]));
    if (!c.ui.grips().includes(key)) return false;
    c.ui.grips(
      c.ui.grips().filter((k) => k !== key),
      'set',
    );
    return true;
  }),
  GP.m('UnselectObjectGrips', 'object_id', 'Unselects the control points of an object, and answers with how many were selected.', (c, a) => {
    const { o } = gripsOf(c, a[0]);
    const picked = c.ui.grips();
    const rest = picked.filter((k) => parseGrip(k).id !== o.id);
    c.ui.grips(rest, 'set');
    return picked.length - rest.length;
  }),
  GP.m('NextObjectGrip', 'object_id, index [, direction [, on]]', 'The number of the control point after one: along a curve, or along a surface’s u (0) or v (1).', (c, a) => stepGrip(c, a, 1)),
  GP.m('PrevObjectGrip', 'object_id, index [, direction [, on]]', 'The number of the control point before one: along a curve, or along a surface’s u (0) or v (1).', (c, a) => stepGrip(c, a, -1)),
  GP.w('GetObjectGrip', '[message [, preselect [, select]]]', 'Asks for a control point that is shown, by a click on it: the id of its object, its number, and where it is.', async (c, a) => {
    const g = await askGrip(c, c.str(a[0], 'The message', 'Select a control point'), new Set(), false);
    if (!g) throw NONE;
    if (c.bool(a[2], false)) c.ui.grips([gripKey(g.id, g.index)], 'add');
    return [g.id, g.index, out(g.point)];
  }),
  GP.w(
    'GetObjectGrips',
    '[message [, preselect [, select]]]',
    'Asks for control points that are shown, by clicks on them until Enter: for each the id of its object, its number, and where it is.',
    async (c, a) => {
      const picked: { id: string; index: number; point: Vec3 }[] = [];
      for (;;) {
        const g = await askGrip(
          c,
          `${c.str(a[0], 'The message', 'Select control points')}${picked.length ? ` (${picked.length} so far; Enter to finish)` : ''}`,
          new Set(picked.map((p) => gripKey(p.id, p.index))),
          picked.length > 0,
        );
        if (!g) break;
        picked.push(g);
      }
      if (c.bool(a[2], false))
        c.ui.grips(
          picked.map((g) => gripKey(g.id, g.index)),
          'add',
        );
      return picked.map((g) => [g.id, g.index, out(g.point)]);
    },
  ),
];

/* ------------------------------------------------------- clouds and the rest -- */

const cloudOf = (c: Ctx, v: unknown): { o: ModelObject; points: Vec3[]; cloud: NonNullable<ModelObject['cloud']> } => {
  const o = c.obj(v);
  if (!o.cloud) throw NONE;
  const list = o.cloud.points;
  return { o, cloud: o.cloud, points: Array.from({ length: list.length / 3 }, (_, i) => list.slice(3 * i, 3 * i + 3) as unknown as Vec3) };
};
/** The points to look from: one, or several. */
const needles = (c: Ctx, v: unknown): Vec3[] => (isArr(v) && isArr((v as unknown[])[0]) ? c.pts(v) : [c.pt(v)]);
const otherMethods: readonly Method[] = [
  PC.m('PointCloudHasPointColors', 'object_id', 'True for a point cloud whose points have colours of their own.', (c, a) => Boolean(cloudOf(c, a[0]).cloud.colours?.length)),
  PC.m('PointCloudPointColors', 'object_id [, colors]', 'The colours of the points of a cloud; given as many colours, changes them, and given Null takes them off.', (c, a) => {
    const { o, cloud, points } = cloudOf(c, a[0]);
    const now = cloud.colours;
    if (told(a[1])) {
      const { colours: _, ...bare } = cloud;
      const list = a[1] === null ? null : isArr(a[1]) ? a[1] : fail('The colours are an array, one for each point.');
      if (list && list.length !== points.length) throw NONE;
      c.put(o, { ...o, cloud: list ? { ...bare, colours: list.flatMap((v) => channels(c.colour(v))) } : bare });
    }
    if (!now?.length) {
      if (told(a[1])) return null;
      throw NONE;
    }
    return points.map((_, i) => c.colourOut(hexOf(now, i)));
  }),
  PC.m('PointCloudHasHiddenPoints', 'object_id', 'True for a point cloud some points of which are not shown.', (c, a) => Boolean(cloudOf(c, a[0]).cloud.hidden?.length)),
  PC.m('PointCloudHidePoints', 'object_id [, hidden]', 'Which points of a cloud are hidden, as an array of True and False; given one, hides and shows them so, and given Null shows all.', (c, a) => {
    const { o, cloud, points } = cloudOf(c, a[0]);
    const now = new Set(cloud.hidden ?? []);
    if (told(a[1])) {
      const { hidden: _, ...bare } = cloud;
      const list = a[1] === null ? [] : isArr(a[1]) ? a[1] : fail('What is hidden is an array of True and False, one for each point.');
      if (list.length && list.length !== points.length) throw NONE;
      const hidden = list.flatMap((v, i) => (c.bool(v, false) ? [i] : []));
      c.put(o, { ...o, cloud: hidden.length ? { ...bare, hidden } : bare });
    }
    return points.map((_, i) => now.has(i));
  }),
  PC.m(
    'PointCloudKNeighbors',
    'cloud, points [, amount]',
    'The numbers of the points of a cloud (an id, or an array of points) nearest to others: one for each, or as many as asked for in an array for each.',
    (c, a) => {
      const cloud = typeof a[0] === 'string' ? cloudOf(c, a[0]).points : c.pts(a[0], 'The cloud');
      const n = Math.max(1, c.int(a[2], 'The number', 1));
      if (n > cloud.length) throw NONE;
      const near = needles(c, a[1]).map((p) =>
        cloud
          .map((q, i) => ({ i, d: dist(p, q) }))
          .sort((x, y) => x.d - y.d || x.i - y.i)
          .slice(0, n)
          .map((x) => x.i),
      );
      return n === 1 ? near.map((l) => l[0]) : near;
    },
  ),
  PC.m('PointCloudClosestPoints', 'cloud, points, distance', 'For each of some points the numbers of those of a cloud (an id, or an array of points) no farther from it than a distance.', (c, a) => {
    const cloud = typeof a[0] === 'string' ? cloudOf(c, a[0]).points : c.pts(a[0], 'The cloud');
    const reach = c.num(a[2], 'The distance');
    return needles(c, a[1]).map((p) => cloud.flatMap((q, i) => (dist(p, q) <= reach ? [i] : [])));
  }),
  PC.m('AddClippingPlane', 'plane, u_length, v_length [, views]', 'Adds a clipping plane: what lies on the side its z points to is hidden, in every view.', (c, a) => {
    const pl = c.plane(a[0]);
    const [u, v] = [c.num(a[1], 'The length'), c.num(a[2], 'The length')];
    if (u <= 0 || v <= 0) throw NONE;
    return c.add1(make('clip', c.ui.layer(), { clip: { plane: pl, size: Math.max(u, v) } }));
  }),
  PC.w(
    'AddPictureFrame',
    'plane, picture [, width [, height [, self_illumination [, embed [, use_alpha [, make_mesh]]]]]]',
    'Stands a picture in the model, its lower left corner at the plane’s origin: one the model keeps, by name, or one from a file, which is asked for. Without a width it is one unit to ten pixels. It is always kept in the model, with its clear parts clear. With True for the last it is a mesh that wears the picture as its material, which gives light of its own unless False is given for self_illumination.',
    async (c, a) => {
      const pl = c.plane(a[0]);
      const base = (s: string) =>
        s
          .replace(/^.*[\\/]/, '')
          .replace(/\.[^.]+$/, '')
          .toLowerCase();
      const name = c.str(a[1], 'The picture');
      let kept = (c.ui.doc().images ?? []).find((p) => base(p.name) === base(name));
      if (!kept) {
        const { pickPicture } = await import('../commands/textures');
        kept = (await pickPicture(c.ui)) ?? undefined;
      }
      if (!kept) throw NONE;
      const [w0, h0] = [c.num(a[2], 'The width', 0), c.num(a[3], 'The height', 0)];
      const ratio = kept.height / kept.width || 1;
      const w = w0 > 0 ? w0 : h0 > 0 ? h0 / ratio : kept.width / 10;
      const h = h0 > 0 ? h0 : w * ratio;
      const corner = (x: number, y: number) => fromPlane(pl, [x, y, 0]);
      const { planeSurface } = await import('../../lib/nurbs/core');
      if (c.bool(a[7], false)) {
        const positions = [corner(0, 0), corner(w, 0), corner(w, h), corner(0, h)].flat();
        const glow = c.bool(a[4], true) ? { glow: 1 } : {};
        return c.add1(
          make(
            'mesh',
            c.ui.layer(),
            { mesh: { positions, indices: [0, 1, 2, 0, 2, 3], faces: [[0, 1, 2, 3]], uv: [0, 0, 1, 0, 1, 1, 0, 1] }, material: { colour: '#ffffff', metal: 0, rough: 1, texture: kept.id, ...glow } },
            kept.name,
          ),
        );
      }
      return c.add1(make('picture', c.ui.layer(), { surface: planeSurface(corner(0, 0), corner(w, 0), corner(w, h), corner(0, h)), picture: { image: kept.id } }, kept.name));
    },
  ),
  PI.w(
    'GetCurveObject',
    '[message [, preselect [, select]]]',
    'Asks for one curve by a click on it: its id, whether it was selected beforehand, how it was picked (1), where, the parameter there, and the view.',
    async (c, a) => {
      const hit = await c.ui.pickOn(c.str(a[0], 'The message', 'Select a curve'), ['curve'], { optional: true });
      if (!hit) throw NONE;
      if (c.bool(a[2], false)) c.ui.select([hit.object.id]);
      return [hit.object.id, false, 1, out(hit.point), nearestParam(hit.object.curve as NurbsCurve, hit.point), c.ui.view.name()];
    },
  ),
  PI.w(
    'GetSurfaceObject',
    '[message [, preselect [, select]]]',
    'Asks for one surface by a click on it: its id, whether it was selected beforehand, how it was picked (1), where, the two parameters there, and the view.',
    async (c, a) => {
      const hit = await c.ui.pickOn(c.str(a[0], 'The message', 'Select a surface'), ['surface', 'brep'], { optional: true });
      if (!hit || (hit.object.brep && hit.object.brep.faces !== 1)) throw NONE;
      if (c.bool(a[2], false)) c.ui.select([hit.object.id]);
      const s = await under(c, hit.object.id);
      return [hit.object.id, false, 1, out(hit.point), [...surfaceClosest(s, hit.point)], c.ui.view.name()];
    },
  ),
];

/** Whether something is told for each point of a cloud: an empty array is what Rhino's Python has for nothing. */
const told = (v: unknown): boolean => v !== undefined && !(isArr(v) && v.length === 0);

export const MORE_METHODS: readonly Method[] = [...curveMethods, ...surfaceMethods, ...meshMethods, ...gripMethods, ...otherMethods];
