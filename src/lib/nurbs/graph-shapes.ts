/**
 * Graph components for vectors, points, planes, grids and curves (the second batch; the first
 * is in graph.ts).  Names and inputs follow Grasshopper's.
 */
import {
  add,
  applyMatrix,
  arc,
  circle,
  circleThrough,
  closestParam,
  cross,
  curvature,
  curveDomain,
  curveLength,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  divideByLength,
  dot,
  helix,
  interpolate,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  lerp,
  line,
  curve as makeCurve,
  type NurbsCurve,
  polyline,
  railFrames,
  rotation,
  scale,
  sub,
  transformCurve,
  unit,
  type Vec3,
} from './core';
import { biarc, circleOf, closedThrough, fair, geodesic, lineOf } from './extra';
import { type ComponentDef, type Plane as GraphPlane, NULL, openRing, pt, refOfValue, solidOf, type Value } from './graph';
import { boxOf, trianglesOf } from './graph-geo';
import {
  B,
  BX,
  bool,
  branches,
  C,
  comp,
  compW,
  curve,
  curves,
  D,
  DOM,
  domOf,
  G,
  I,
  int,
  items,
  lineOf as lineValue,
  many,
  maybe,
  N,
  num,
  nums,
  O,
  type Outs,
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
import { domainOfValue } from './graph-maths';
import { rayMesh, sizeOf, type TriMesh } from './mesh';
import { meshIntersections } from './mesh-more';
import {
  alike,
  angleBetween,
  arcIn,
  blendCurve,
  breaks,
  catenary,
  circleIn,
  containment,
  curveArea,
  curveCurveClosest,
  curveEndPoint,
  curveFrame,
  curveOnSurface,
  curvePlane,
  curvePlaneIntersections,
  curveStartPoint,
  divideByDistance,
  divideByStep,
  ellipse,
  extendCurve,
  fitCurve,
  fitPlane,
  fromPlane,
  isClosedCurve,
  joinForward,
  joints,
  kinks,
  obliqueProjection,
  offsetCurve,
  paramAtLength,
  perpFrame,
  planeFrom,
  planeFromNormal,
  planeThrough,
  polylineOf,
  projection,
  pullCurve,
  rectangleIn,
  reparam,
  roundCorners,
  samples,
  seam,
  shatter,
  simplifyPolyline,
  spiral,
  starIn,
  subCurve,
  toPlane,
  toPolyline,
} from './more';
import { splineThrough } from './splines';

const crv = (c: NurbsCurve): Value => ({ t: 'crv', c });
const vec = (a: readonly (Value | readonly Value[])[], i: number): Vec3 => point(a, i);
/** Which coordinates the letters of a mask stand for; anything but x, y and z passes one over. */
const axesOf = (mask: string): number[] => {
  const axes = [...mask.trim().toLowerCase()].map((c) => 'xyz'.indexOf(c));
  if (!axes.some((k) => k >= 0)) throw new Error('The mask is made of x, y and z.');
  return axes;
};
/** Points made one after another, each the furthest from those before it of a handful tried. */
function evenly(count: number, taken: readonly Vec3[], make: () => Vec3): Vec3[] {
  const n = Math.max(0, Math.min(20_000, count));
  const all = [...taken];
  for (let i = 0; i < n; i++) {
    // Beyond a few thousand they fall as chance has it.
    let best = make();
    let gap = -1;
    for (let k = 0; k < (n <= 2500 ? 8 : 0); k++) {
      const q = make();
      let near = Number.POSITIVE_INFINITY;
      for (const p of all) near = Math.min(near, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
      if (near > gap) [best, gap] = [q, near];
    }
    all.push(best);
  }
  return all.slice(taken.length);
}
/** What a curve leaves on a mesh when it is sent along a direction, both ways. */
function dropOnMesh(c: NurbsCurve, m: TriMesh, d: Vec3): NurbsCurve[] {
  const line = toPolyline(c, 1e-4 * Math.max(1e-9, sizeOf(m)));
  const reach = 2 * (sizeOf(m) + dist(line[0] as Vec3, [m.positions[0] ?? 0, m.positions[1] ?? 0, m.positions[2] ?? 0]));
  const positions = line.flatMap((p) => [...sub(p, scale(d, reach)), ...add(p, scale(d, reach))]);
  const indices = line.slice(1).flatMap((_, i) => [2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2]);
  return meshIntersections({ positions, indices }, m).map((l) => polyline(l));
}
export const rnd = (seed: number): (() => number) => {
  let s = (Math.round(seed) >>> 0) + 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
/** A normalised parameter (0 to 1) as the curve's own. */
export const at = (c: NurbsCurve, t: number): number => {
  const [u0, u1] = curveDomain(c);
  return u0 + (u1 - u0) * Math.min(1, Math.max(0, t));
};
export const mean = (list: readonly Vec3[]): Vec3 =>
  scale(
    list.reduce<Vec3>((s, p) => add(s, p), [0, 0, 0]),
    1 / Math.max(1, list.length),
  );
/** The direction a cloud of points is longest in, by repeated multiplying. */
export function mainDirection(list: readonly Vec3[]): { centre: Vec3; direction: Vec3 } {
  const centre = mean(list);
  let d: Vec3 = [1, 0.5, 0.25];
  for (let k = 0; k < 60; k++) {
    let next: Vec3 = [0, 0, 0];
    for (const p of list) {
      const r = sub(p, centre);
      next = add(next, scale(r, dot(r, d)));
    }
    if (length(next) < 1e-18) break;
    d = unit(next);
  }
  return { centre, direction: d };
}
/** The circle that best fits points lying about a plane (Kåsa's least squares). */
export function fitCircle(list: readonly Vec3[]): { plane: GraphPlane; radius: number; deviation: number } {
  const pl = fitPlane(list);
  if (!pl || list.length < 3) throw new Error('A circle needs three points at least, not all in a line.');
  const q = list.map((p) => toPlane(pl, p));
  let [sx, sy, sxx, syy, sxy, sxz, syz, sz] = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of q) {
    const z = p[0] * p[0] + p[1] * p[1];
    sx += p[0];
    sy += p[1];
    sxx += p[0] * p[0];
    syy += p[1] * p[1];
    sxy += p[0] * p[1];
    sxz += p[0] * z;
    syz += p[1] * z;
    sz += z;
  }
  const n = q.length;
  // Solve the three normal equations for the centre (a, b) and c = r² − a² − b².
  const m = [
    [sxx, sxy, sx, sxz],
    [sxy, syy, sy, syz],
    [sx, sy, n, sz],
  ];
  for (let i = 0; i < 3; i++) {
    let pivot = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs((m[r] as number[])[i] as number) > Math.abs((m[pivot] as number[])[i] as number)) pivot = r;
    [m[i], m[pivot]] = [m[pivot] as number[], m[i] as number[]];
    const row = m[i] as number[];
    if (Math.abs(row[i] as number) < 1e-18) throw new Error('These points do not make a circle.');
    for (let r = 0; r < 3; r++) {
      if (r === i) continue;
      const other = m[r] as number[];
      const f = (other[i] as number) / (row[i] as number);
      for (let k = i; k < 4; k++) other[k] = (other[k] as number) - f * (row[k] as number);
    }
  }
  const [a2, b2, c] = [0, 1, 2].map((i) => ((m[i] as number[])[3] as number) / ((m[i] as number[])[i] as number)) as [number, number, number];
  const [cx, cy] = [a2 / 2, b2 / 2];
  const radius = Math.sqrt(Math.max(0, c + cx * cx + cy * cy));
  const centre = fromPlane(pl, [cx, cy, 0]);
  const deviation = Math.max(...list.map((p) => Math.abs(dist(p, centre) - radius)));
  return { plane: planeOf({ ...pl, o: centre }), radius, deviation };
}
/** A polyline's corners (a curve of degree 1), or the curve sampled finely. */
export const corners = (c: NurbsCurve): Vec3[] => (c.degree === 1 ? c.points.map((p) => [...p] as Vec3) : curvePolyline(c, 12));
export const libPlane = (p: GraphPlane) => ({ o: p.o, x: p.x, y: p.y, z: p.z });
/** Where on a curve it reaches furthest along a direction (and least far). */
export function extreme(c: NurbsCurve, direction: Vec3, sign: 1 | -1): number {
  const [u0, u1] = curveDomain(c);
  const n = Math.max(64, c.points.length * 16);
  let best = u0;
  let bestValue = -Infinity;
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    const v = sign * dot(curvePoint(c, u), direction);
    if (v > bestValue) {
      bestValue = v;
      best = u;
    }
  }
  // Narrowed down between its neighbours.
  let [lo, hi] = [Math.max(u0, best - (u1 - u0) / n), Math.min(u1, best + (u1 - u0) / n)];
  for (let k = 0; k < 50; k++) {
    const [m1, m2] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
    if (sign * dot(curvePoint(c, m1), direction) < sign * dot(curvePoint(c, m2), direction)) lo = m1;
    else hi = m2;
  }
  return (lo + hi) / 2;
}

export const SHAPE_COMPONENTS: readonly ComponentDef[] = [
  /* ------------------------------------------------------------ vectors -- */
  comp('p.point', 'Point', 'Params', 'A point, passed on.', [P('Point', 'P', [0, 0, 0])], [O('Point', 'P', 'point')], (a) => [pt(point(a, 0))]),
  comp('p.vector', 'Vector', 'Params', 'A vector, passed on.', [V('Vector', 'V', [0, 0, 1])], [O('Vector', 'V', 'vector')], (a) => [vecOf(vec(a, 0))]),
  comp('p.plane', 'Plane', 'Params', 'A plane, passed on; left unwired it is the world’s XY plane.', [PL()], [O('Plane', 'P', 'plane')], (a) => [plane(a, 0)]),
  comp('p.curve', 'Curve', 'Params', 'A curve, passed on.', [C()], [O('Curve', 'C', 'curve')], (a) => [crv(curve(a, 0))]),
  comp('v.unit', 'Unit Vector', 'Vector', 'A vector made one long, keeping its direction.', [V('Vector', 'V', [1, 0, 0])], [O('Vector', 'V', 'vector')], (a) => [vecOf(unit(vec(a, 0)))]),
  comp('v.length', 'Vector Length', 'Vector', 'How long a vector is.', [V('Vector', 'V', [1, 0, 0])], [O('Length', 'L', 'number')], (a) => [length(vec(a, 0))]),
  comp('v.reverse', 'Reverse', 'Vector', 'A vector turned to point the other way.', [V('Vector', 'V', [1, 0, 0])], [O('Vector', 'V', 'vector')], (a) => [vecOf(scale(vec(a, 0), -1))]),
  comp('v.mul', 'Multiply', 'Vector', 'A vector made a number of times as long.', [V('Vector', 'V', [1, 0, 0]), N('Factor', 'F', 2)], [O('Vector', 'V', 'vector'), O('Length', 'L', 'number')], (a) => {
    const v = scale(vec(a, 0), num(a, 1));
    return [vecOf(v), length(v)];
  }),
  comp('v.div', 'Divide', 'Vector', 'A vector divided by a number.', [V('Vector', 'V', [1, 0, 0]), N('Factor', 'F', 2)], [O('Vector', 'V', 'vector'), O('Length', 'L', 'number')], (a) => {
    const v = scale(vec(a, 0), 1 / num(a, 1));
    return [vecOf(v), length(v)];
  }),
  comp(
    'v.sub',
    'Vector Subtraction',
    'Vector',
    'A − B, and optionally made one long.',
    [V('Vector A', 'A', [1, 0, 0]), V('Vector B', 'B', [0, 1, 0]), B('Unitize', 'U', false)],
    [O('Vector', 'V', 'vector'), O('Length', 'L', 'number')],
    (a) => {
      const v = sub(vec(a, 0), vec(a, 1));
      return [vecOf(bool(a, 2) ? unit(v) : v), length(v)];
    },
  ),
  comp(
    'v.angle',
    'Angle',
    'Vector',
    'The angle between two vectors in radians, and the rest of the turn. With a plane, measured anticlockwise in it.',
    [V('Vector A', 'A', [1, 0, 0]), V('Vector B', 'B', [0, 1, 0]), maybe(PL())],
    [O('Angle', 'A', 'number'), O('Reflex', 'R', 'number')],
    (a) => {
      if (a[2] === undefined) {
        const angle = angleBetween(vec(a, 0), vec(a, 1));
        return [angle, 2 * Math.PI - angle];
      }
      const pl = plane(a, 2);
      const [p, q] = [toPlane({ ...libPlane(pl), o: [0, 0, 0] }, vec(a, 0)), toPlane({ ...libPlane(pl), o: [0, 0, 0] }, vec(a, 1))];
      const angle = (Math.atan2(q[1], q[0]) - Math.atan2(p[1], p[0]) + 4 * Math.PI) % (2 * Math.PI);
      return [angle, 2 * Math.PI - angle];
    },
  ),
  comp(
    'v.rotate',
    'Rotate',
    'Vector',
    'A vector turned about an axis by an angle in radians.',
    [V('Vector', 'V', [1, 0, 0]), V('Axis', 'X', [0, 0, 1]), N('Angle', 'A', Math.PI / 2)],
    [O('Vector', 'V', 'vector')],
    (a) => [vecOf(applyMatrix(rotation([0, 0, 0], vec(a, 1), num(a, 2)), vec(a, 0)))],
  ),
  comp(
    'v.cyl',
    'Point Cylindrical',
    'Vector',
    'A point by its angle round a plane’s z axis, its distance from the axis, and its height.',
    [PL(), N('Angle', 'A', 0), N('Radius', 'R', 1), N('Elevation', 'E', 0)],
    [O('Point', 'Pt', 'point')],
    (a) => [pt(fromPlane(libPlane(plane(a, 0)), [num(a, 2) * Math.cos(num(a, 1)), num(a, 2) * Math.sin(num(a, 1)), num(a, 3)]))],
  ),
  comp(
    'v.polar',
    'Point Polar',
    'Vector',
    'A point by its angle in a plane, its angle above the plane, and its distance from the origin.',
    [PL(), N('Phi', 'xy', 0), N('Theta', 'z', 0), N('Offset', 'd', 1)],
    [O('Point', 'Pt', 'point')],
    (a) => [pt(fromPlane(libPlane(plane(a, 0)), [num(a, 3) * Math.cos(num(a, 2)) * Math.cos(num(a, 1)), num(a, 3) * Math.cos(num(a, 2)) * Math.sin(num(a, 1)), num(a, 3) * Math.sin(num(a, 2))]))],
  ),
  comp('v.oriented', 'Point Oriented', 'Vector', 'A point by its coordinates in a plane.', [PL(), N('U', 'U', 0), N('V', 'V', 0), N('W', 'W', 0)], [O('Point', 'Pt', 'point')], (a) => [
    pt(fromPlane(libPlane(plane(a, 0)), [num(a, 1), num(a, 2), num(a, 3)])),
  ]),
  comp(
    'v.topolar',
    'To Polar',
    'Vector',
    'A point as its angle in a plane, its angle above it and its distance from the origin.',
    [P('Point', 'P'), PL('System', 'S')],
    [O('Phi', 'P', 'number'), O('Theta', 'T', 'number'), O('Radius', 'R', 'number')],
    (a) => {
      const q = toPlane(libPlane(plane(a, 1)), point(a, 0));
      const r = length(q);
      return [Math.atan2(q[1], q[0]), r > 0 ? Math.asin(q[2] / r) : 0, r];
    },
  ),
  comp(
    'v.n2p',
    'Numbers to Points',
    'Vector',
    'A list of numbers taken in turn as the coordinates of points; the mask says which each is (xyz, or yx, or x_z to pass one over).',
    [many(N('Numbers', 'N')), T('Mask', 'M', 'xyz')],
    [O('Points', 'P', 'point')],
    (a) => {
      const list = nums(a, 0);
      const mask = axesOf(text(a, 1));
      const out: Value[] = [];
      for (let i = 0; i + mask.length <= list.length; i += mask.length) {
        const p: [number, number, number] = [0, 0, 0];
        mask.forEach((axis, k) => {
          if (axis >= 0) p[axis] = list[i + k] as number;
        });
        out.push(pt(p));
      }
      return [out];
    },
  ),
  comp(
    'v.p2n',
    'Points to Numbers',
    'Vector',
    'The coordinates of points as one list of numbers; the mask says which, and in what order (xyz, or zx).',
    [many(P('Points', 'P')), T('Mask', 'M', 'xyz')],
    [O('Numbers', 'N', 'number')],
    (a) => {
      const mask = axesOf(text(a, 1)).filter((k) => k >= 0);
      return [points(a, 0).flatMap((p) => mask.map((k) => p[k] as number))];
    },
  ),
  comp(
    'v.closest',
    'Closest Point',
    'Vector',
    'The point of a cloud nearest to a point: the point, its place in the cloud, and how far it is.',
    [P('Point', 'P'), many(P('Cloud', 'C'))],
    [O('Closest point', 'P', 'point'), O('Index', 'i', 'integer'), O('Distance', 'D', 'number')],
    (a) => {
      const cloud = points(a, 1);
      if (!cloud.length) return [undefined, -1, 0];
      let best = 0;
      cloud.forEach((q, i) => {
        if (dist(q, point(a, 0)) < dist(cloud[best] as Vec3, point(a, 0))) best = i;
      });
      return [pt(cloud[best] as Vec3), best, dist(cloud[best] as Vec3, point(a, 0))];
    },
  ),
  comp(
    'v.closestn',
    'Closest Points',
    'Vector',
    'The points of a cloud nearest to a point, nearest first.',
    [P('Point', 'P'), many(P('Cloud', 'C')), I('Count', 'N', 3)],
    [O('Closest points', 'P', 'point'), O('Indices', 'i', 'integer'), O('Distances', 'D', 'number')],
    (a) => {
      const cloud = points(a, 1);
      const order = cloud
        .map((_, i) => i)
        .sort((i, j) => dist(cloud[i] as Vec3, point(a, 0)) - dist(cloud[j] as Vec3, point(a, 0)))
        .slice(0, Math.max(0, int(a, 2)));
      return [order.map((i) => pt(cloud[i] as Vec3)), order, order.map((i) => dist(cloud[i] as Vec3, point(a, 0)))];
    },
  ),
  comp(
    'v.sortpts',
    'Sort Points',
    'Vector',
    'Points in order of x, then y, then z; and where each came from.',
    [many(P('Points', 'P'))],
    [O('Points', 'P', 'point'), O('Indices', 'I', 'integer')],
    (a) => {
      const list = points(a, 0);
      const order = list.map((_, i) => i).sort((i, j) => (list[i] as Vec3)[0] - (list[j] as Vec3)[0] || (list[i] as Vec3)[1] - (list[j] as Vec3)[1] || (list[i] as Vec3)[2] - (list[j] as Vec3)[2]);
      return [order.map((i) => pt(list[i] as Vec3)), order];
    },
  ),
  comp('v.sortalong', 'Sort Along Curve', 'Vector', 'Points in the order they come along a curve.', [many(P('Points', 'P')), C()], [O('Points', 'P', 'point'), O('Indices', 'I', 'integer')], (a) => {
    const list = points(a, 0);
    const c = curve(a, 1);
    const t = list.map((p) => closestParam(c, p));
    const order = list.map((_, i) => i).sort((i, j) => (t[i] as number) - (t[j] as number));
    return [order.map((i) => pt(list[i] as Vec3)), order];
  }),
  comp(
    'v.culldup',
    'Cull Duplicates',
    'Vector',
    'Points with those that lie within a tolerance of an earlier one left out; which kept point each stands for, and how many each stands for.',
    [many(P('Points', 'P')), N('Tolerance', 'T', 0.001)],
    [O('Points', 'P', 'point'), O('Indices', 'I', 'integer'), O('Valence', 'V', 'integer')],
    (a) => {
      const kept: Vec3[] = [];
      const valence: number[] = [];
      const map = points(a, 0).map((p) => {
        let i = kept.findIndex((q) => dist(p, q) <= num(a, 1));
        if (i < 0) {
          kept.push(p);
          valence.push(0);
          i = kept.length - 1;
        }
        valence[i] = (valence[i] as number) + 1;
        return i;
      });
      return [pts(kept), map, valence];
    },
  ),
  comp('v.mean', 'Average Point', 'Vector', 'The middle of a set of points: the mean of their coordinates.', [many(P('Points', 'P'))], [O('Point', 'P', 'point')], (a) => [pt(mean(points(a, 0)))]),
  comp(
    'v.project',
    'Project Point',
    'Vector',
    'A point sent along a direction onto shapes (planes among them): where it first meets one, and which. One that meets none gives a null and −1.',
    [P('Point', 'P'), V('Direction', 'D', [0, 0, -1]), many(G('Geometry', 'G'))],
    [O('Projected Point', 'P', 'point'), O('Index', 'I', 'integer')],
    (a) => {
      const p = point(a, 0);
      const d = unit(vec(a, 1));
      let best: { q: Vec3; i: number; t: number } | null = null;
      items(a, 2).forEach((g, i) => {
        let t = Number.NaN;
        if (typeof g === 'object' && g.t === 'plane') t = dot(sub(g.o, p), g.z) / dot(d, g.z);
        else {
          const m = trianglesOf(g);
          if (!m) return;
          const reach = 2 * (sizeOf(m) + dist(p, [m.positions[0] ?? 0, m.positions[1] ?? 0, m.positions[2] ?? 0]));
          // From behind the point as well: what is projected may lie on either side.
          const hit = rayMesh(m, p, d) ?? rayMesh(m, sub(p, scale(d, reach)), d);
          if (hit) t = dot(sub(hit.point, p), d);
        }
        if (Number.isFinite(t) && (!best || Math.abs(t) < Math.abs(best.t))) best = { q: add(p, scale(d, t)), i, t };
      });
      const got = best as { q: Vec3; i: number } | null;
      return got ? [pt(got.q), got.i] : [NULL, -1];
    },
  ),
  comp('v.dehom', 'Deconstruct Vector', 'Vector', 'The three numbers of a vector.', [V('Vector', 'V', [0, 0, 1])], [O('X', 'X', 'number'), O('Y', 'Y', 'number'), O('Z', 'Z', 'number')], (a) => [
    ...vec(a, 0),
  ]),

  /* ------------------------------------------------------------- planes -- */
  comp('pl.origin', 'Plane Origin', 'Vector', 'A plane moved to a new origin, facing as before.', [PL('Base', 'B'), P('Origin', 'O', [0, 0, 0])], [O('Plane', 'Pl', 'plane')], (a) => [
    planeOf({ ...plane(a, 0), o: point(a, 1) }),
  ]),
  comp(
    'pl.3pt',
    'Plane 3Pt',
    'Vector',
    'The plane through three points: its origin at the first, its x axis towards the second.',
    [P('Point A', 'A', [0, 0, 0]), P('Point B', 'B', [1, 0, 0]), P('Point C', 'C', [0, 1, 0])],
    [O('Plane', 'Pl', 'plane')],
    (a) => [planeOf(planeThrough(point(a, 0), point(a, 1), point(a, 2)))],
  ),
  comp('pl.offset', 'Plane Offset', 'Vector', 'A plane moved along its own z axis.', [PL('Base plane', 'P'), N('Offset', 'O', 1)], [O('Plane', 'Pl', 'plane')], (a) => {
    const pl = plane(a, 0);
    return [planeOf({ ...pl, o: add(pl.o, scale(pl.z, num(a, 1))) })];
  }),
  comp('pl.rotate', 'Rotate Plane', 'Vector', 'A plane turned about its own z axis by an angle in radians.', [PL(), N('Angle', 'A', Math.PI / 2)], [O('Plane', 'Pl', 'plane')], (a) => {
    const pl = plane(a, 0);
    const m = rotation([0, 0, 0], pl.z, num(a, 1));
    return [planeOf({ o: pl.o, x: applyMatrix(m, pl.x), y: applyMatrix(m, pl.y), z: pl.z })];
  }),
  comp(
    'pl.de',
    'Deconstruct Plane',
    'Vector',
    'A plane’s origin and its three axes.',
    [PL()],
    [O('Origin', 'O', 'point'), O('X axis', 'X', 'vector'), O('Y axis', 'Y', 'vector'), O('Z axis', 'Z', 'vector')],
    (a) => {
      const pl = plane(a, 0);
      return [pt(pl.o), vecOf(pl.x), vecOf(pl.y), vecOf(pl.z)];
    },
  ),
  comp(
    'pl.coords',
    'Plane Coordinates',
    'Vector',
    'A point’s coordinates in a plane.',
    [P('Point', 'P'), PL('System', 'S')],
    [O('X', 'X', 'number'), O('Y', 'Y', 'number'), O('Z', 'Z', 'number')],
    (a) => [...toPlane(libPlane(plane(a, 1)), point(a, 0))],
  ),
  comp(
    'pl.flip',
    'Flip Plane',
    'Vector',
    'A plane with its x axis reversed, its y axis reversed, or the two swapped (each of which turns its z axis over).',
    [PL(), B('Reverse X', 'X', false), B('Reverse Y', 'Y', false), B('Swap axes', 'S', false)],
    [O('Plane', 'P', 'plane')],
    (a) => {
      const pl = plane(a, 0);
      let [x, y] = [bool(a, 1) ? scale(pl.x, -1) : pl.x, bool(a, 2) ? scale(pl.y, -1) : pl.y];
      if (bool(a, 3)) [x, y] = [y, x];
      return [planeOf({ o: pl.o, x, y, z: cross(x, y) })];
    },
  ),
  comp('pl.adjust', 'Adjust Plane', 'Vector', 'A plane turned to face a new normal, with as little other turning as may be.', [PL(), V('Normal', 'N', [0, 0, 1])], [O('Plane', 'P', 'plane')], (a) => {
    const pl = plane(a, 0);
    const z = unit(vec(a, 1));
    const flat = sub(pl.x, scale(z, dot(pl.x, z)));
    return [planeOf(length(flat) > 1e-9 ? planeFrom(pl.o, flat, cross(z, flat)) : planeFromNormal(pl.o, z))];
  }),
  comp(
    'pl.align',
    'Align Plane',
    'Vector',
    'A plane turned about its z axis so that its x axis points as nearly along a direction as it can; and the angle turned.',
    [PL(), V('Direction', 'D', [1, 0, 0])],
    [O('Plane', 'P', 'plane'), O('Angle', 'A', 'number')],
    (a) => {
      const pl = plane(a, 0);
      const q = toPlane({ ...libPlane(pl), o: [0, 0, 0] }, vec(a, 1));
      const angle = Math.atan2(q[1], q[0]);
      const m = rotation([0, 0, 0], pl.z, angle);
      return [planeOf({ o: pl.o, x: applyMatrix(m, pl.x), y: applyMatrix(m, pl.y), z: pl.z }), angle];
    },
  ),
  comp(
    'pl.closest',
    'Plane Closest Point',
    'Vector',
    'The point of a plane nearest to a point: the point, its coordinates in the plane, and the distance (below the plane it is negative).',
    [P('Point', 'S'), PL()],
    [O('Point', 'P', 'point'), O('UV', 'uv', 'point'), O('Distance', 'D', 'number')],
    (a) => {
      const q = toPlane(libPlane(plane(a, 1)), point(a, 0));
      return [pt(fromPlane(libPlane(plane(a, 1)), [q[0], q[1], 0])), pt([q[0], q[1], 0]), q[2]];
    },
  ),
  comp(
    'pl.fit',
    'Plane Fit',
    'Vector',
    'The plane that lies closest to a set of points, and how far the furthest point is from it.',
    [many(P('Points', 'P'))],
    [O('Plane', 'Pl', 'plane'), O('Deviation', 'dx', 'number')],
    (a) => {
      const list = points(a, 0);
      const pl = fitPlane(list);
      if (!pl) throw new Error('A plane needs three points at least, not all in a line.');
      return [planeOf(pl), Math.max(...list.map((p) => Math.abs(toPlane(pl, p)[2])))];
    },
  ),
  comp(
    'pl.linept',
    'Line + Pt',
    'Vector',
    'The plane through a line and a point: its origin at the line’s start, its x axis along the line.',
    [C('Line', 'L'), P('Point', 'P')],
    [O('Plane', 'Pl', 'plane')],
    (a) => [planeOf(planeThrough(curveStartPoint(curve(a, 0)), curveEndPoint(curve(a, 0)), point(a, 1)))],
  ),
  comp(
    'pl.grid.square',
    'Square',
    'Vector',
    'A square grid on a plane: the cells as outlines, and their corners, a branch for each column.',
    [PL(), N('Size', 'S', 1), I('Extent X', 'Ex', 5), I('Extent Y', 'Ey', 5)],
    [O('Cells', 'C', 'curve'), O('Points', 'P', 'point')],
    (a) => grid(plane(a, 0), num(a, 1), num(a, 1), int(a, 2), int(a, 3)),
  ),
  comp(
    'pl.grid.rect',
    'Rectangular',
    'Vector',
    'A grid of rectangles on a plane: the cells as outlines, and their corners, a branch for each column.',
    [PL(), N('Size X', 'Sx', 2), N('Size Y', 'Sy', 1), I('Extent X', 'Ex', 5), I('Extent Y', 'Ey', 5)],
    [O('Cells', 'C', 'curve'), O('Points', 'P', 'point')],
    (a) => grid(plane(a, 0), num(a, 1), num(a, 2), int(a, 3), int(a, 4)),
  ),
  comp(
    'pl.grid.hex',
    'Hexagonal',
    'Vector',
    'A honeycomb on a plane: the cells as outlines, and their middles, a branch for each column.',
    [PL(), N('Size', 'S', 1), I('Extent X', 'Ex', 5), I('Extent Y', 'Ey', 5)],
    [O('Cells', 'C', 'curve'), O('Points', 'P', 'point')],
    (a) => {
      const pl = libPlane(plane(a, 0));
      const r = num(a, 1);
      const cells: Value[] = [];
      const middles: Value[] = [];
      for (let i = 0; i < Math.max(1, int(a, 2)); i++)
        for (let j = 0; j < Math.max(1, int(a, 3)); j++) {
          const c: Vec3 = [i * 1.5 * r, (j + (i % 2) / 2) * Math.sqrt(3) * r, 0];
          const ring = Array.from({ length: 7 }, (_, k) => fromPlane(pl, [c[0] + r * Math.cos((Math.PI * k) / 3), c[1] + r * Math.sin((Math.PI * k) / 3), 0]));
          cells.push(crv(polyline(ring)));
          middles.push(pt(fromPlane(pl, c)));
        }
      const each = Math.max(1, int(a, 3));
      return [rows(cells, each), rows(middles, each)];
    },
  ),
  comp(
    'pl.grid.tri',
    'Triangular',
    'Vector',
    'A grid of triangles on a plane: the cells as outlines, and their middles, a branch for each row.',
    [PL(), N('Size', 'S', 1), I('Extent X', 'Ex', 5), I('Extent Y', 'Ey', 5)],
    [O('Cells', 'C', 'curve'), O('Points', 'P', 'point')],
    (a) => {
      const pl = libPlane(plane(a, 0));
      const s = num(a, 1);
      const h = (s * Math.sqrt(3)) / 2;
      const cells: Value[] = [];
      const middles: Value[] = [];
      for (let j = 0; j < Math.max(1, int(a, 3)); j++)
        for (let i = 0; i < Math.max(1, int(a, 2)) * 2; i++) {
          // Triangles point up and down by turns along each row.
          const x = (i * s) / 2 + ((j % 2) * s) / 2;
          const up = i % 2 === 0;
          const tri: Vec3[] = up
            ? [
                [x, j * h, 0],
                [x + s, j * h, 0],
                [x + s / 2, (j + 1) * h, 0],
              ]
            : [
                [x + s / 2, j * h, 0],
                [x + s, (j + 1) * h, 0],
                [x, (j + 1) * h, 0],
              ];
          cells.push(crv(polyline([...tri, tri[0] as Vec3].map((p) => fromPlane(pl, p)))));
          middles.push(pt(fromPlane(pl, mean(tri))));
        }
      const each = Math.max(1, int(a, 2)) * 2;
      return [rows(cells, each), rows(middles, each)];
    },
  ),
  comp(
    'pl.grid.radial',
    'Radial',
    'Vector',
    'Points on rings round a plane’s origin, a branch for each ring, and the rings as circles.',
    [PL(), N('Size', 'S', 1), I('Extent R', 'Er', 5), I('Extent P', 'Ep', 12)],
    [O('Cells', 'C', 'curve'), O('Points', 'P', 'point')],
    (a) => {
      const pl = libPlane(plane(a, 0));
      const rings: Value[] = [];
      const list: Value[] = [];
      for (let r = 1; r <= Math.max(1, int(a, 2)); r++) {
        rings.push(crv(circleIn(pl, r * num(a, 1))));
        for (let k = 0; k < Math.max(3, int(a, 3)); k++)
          list.push(pt(fromPlane(pl, [r * num(a, 1) * Math.cos((2 * Math.PI * k) / Math.max(3, int(a, 3))), r * num(a, 1) * Math.sin((2 * Math.PI * k) / Math.max(3, int(a, 3))), 0])));
      }
      return [rings, rows(list, Math.max(3, int(a, 3)))];
    },
  ),
  comp(
    'pl.populate2',
    'Populate 2D',
    'Vector',
    'Points spread evenly but at random within a region: any closed flat curve (a square of side 10 when none is given). The same seed gives the same points; points given beforehand are kept clear of.',
    [maybe(C('Region', 'R')), I('Count', 'N', 100), I('Seed', 'S', 1), maybe(many(P('Points', 'P')))],
    [O('Population', 'P', 'point')],
    (a) => {
      const region = a[0] === undefined ? rectangleIn({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, [0, 0, 0], [10, 10, 0]) : curve(a, 0);
      const pl = curvePlane(region, 1e-4);
      if (!pl || !isClosedCurve(region, 1e-6)) throw new Error('The region must be a closed, flat curve.');
      const flat = samples(region, 32).map((q) => toPlane(pl, q.p));
      const [lo, hi] = [0, 1].map((k) => flat.map((q) => q[k] as number)).map((l) => [Math.min(...l), Math.max(...l)] as const) as [readonly [number, number], readonly [number, number]];
      const r = rnd(int(a, 2));
      return [
        pts(
          evenly(int(a, 1), points(a, 3), () => {
            for (let k = 0; k < 10_000; k++) {
              const q = fromPlane(pl, [lo[0] + r() * (lo[1] - lo[0]), hi[0] + r() * (hi[1] - hi[0]), 0]);
              if (containment(region, q, pl) > 0) return q;
            }
            throw new Error('The region has no room for points.');
          }),
        ),
      ];
    },
  ),
  compW(
    'pl.populate3',
    'Populate 3D',
    'Vector',
    'Points spread evenly but at random within a box (of side 10 when none is given). The same seed gives the same points; points given beforehand are kept clear of.',
    [maybe(BX('Region', 'R')), I('Count', 'N', 100), I('Seed', 'S', 1), maybe(many(P('Points', 'P')))],
    [O('Population', 'P', 'point')],
    async (a, ctx) => {
      const b = a[0] === undefined ? null : await boxOf(a[0] as Value, ctx);
      const r = rnd(int(a, 2));
      const span = (d: { a: number; b: number }) => d.a + r() * (d.b - d.a);
      return [pts(evenly(int(a, 1), points(a, 3), () => (b ? fromPlane(libPlane(b.plane), [span(b.x), span(b.y), span(b.z)]) : [r() * 10, r() * 10, r() * 10])))];
    },
  ),

  /* --------------------------------------------------- curves: primitives -- */
  comp('c.fitline', 'Fit Line', 'Curve', 'The straight line that lies closest to a set of points, as long as the points reach.', [many(P('Points', 'P'))], [O('Line', 'L', 'curve')], (a) => {
    const list = points(a, 0);
    if (list.length < 2) throw new Error('A line needs two points at least.');
    const { centre, direction } = mainDirection(list);
    const t = list.map((p) => dot(sub(p, centre), direction));
    return [crv(line(add(centre, scale(direction, Math.min(...t))), add(centre, scale(direction, Math.max(...t)))))];
  }),
  comp(
    'c.circle3',
    'Circle 3Pt',
    'Curve',
    'The circle through three points; its plane and its radius.',
    [P('Point A', 'A'), P('Point B', 'B'), P('Point C', 'C')],
    [O('Circle', 'C', 'curve'), O('Plane', 'P', 'plane'), O('Radius', 'R', 'number')],
    (a) => {
      const c = circleThrough(point(a, 0), point(a, 1), point(a, 2));
      if (!c) throw new Error('The three points lie in a line.');
      return [crv(circle(c.center, c.normal, c.radius)), planeOf(planeFromNormal(c.center, c.normal)), c.radius];
    },
  ),
  comp(
    'c.circlefit',
    'Circle Fit',
    'Curve',
    'The circle that lies closest to a set of points, its radius, and how far the furthest point is from it.',
    [many(P('Points', 'P'))],
    [O('Circle', 'C', 'curve'), O('Radius', 'R', 'number'), O('Deviation', 'D', 'number')],
    (a) => {
      const f = fitCircle(points(a, 0));
      return [crv(circleIn(libPlane(f.plane), f.radius)), f.radius, f.deviation];
    },
  ),
  comp(
    'c.incircle',
    'InCircle',
    'Curve',
    'The circle inside a triangle that touches all three sides; its plane and radius.',
    [P('Point A', 'A'), P('Point B', 'B'), P('Point C', 'C')],
    [O('Circle', 'C', 'curve'), O('Plane', 'P', 'plane'), O('Radius', 'R', 'number')],
    (a) => {
      const [A, Bp, Cp] = [point(a, 0), point(a, 1), point(a, 2)];
      const [la, lb, lc] = [dist(Bp, Cp), dist(A, Cp), dist(A, Bp)];
      const perimeter = la + lb + lc;
      const centre = scale(add(add(scale(A, la), scale(Bp, lb)), scale(Cp, lc)), 1 / perimeter);
      const area = length(cross(sub(Bp, A), sub(Cp, A))) / 2;
      if (area < 1e-12) throw new Error('The three points lie in a line.');
      const pl = { ...planeThrough(A, Bp, Cp), o: centre };
      return [crv(circleIn(pl, (2 * area) / perimeter)), planeOf(pl), (2 * area) / perimeter];
    },
  ),
  comp(
    'c.ellipse',
    'Ellipse',
    'Curve',
    'An ellipse on a plane, by its two radii; and its two foci.',
    [PL(), N('Radius 1', 'R1', 2), N('Radius 2', 'R2', 1)],
    [O('Ellipse', 'E', 'curve'), O('Focus 1', 'F1', 'point'), O('Focus 2', 'F2', 'point')],
    (a) => {
      const pl = libPlane(plane(a, 0));
      const [r1, r2] = [num(a, 1), num(a, 2)];
      const f = Math.sqrt(Math.abs(r1 * r1 - r2 * r2));
      const along = r1 >= r2 ? ([f, 0, 0] as Vec3) : ([0, f, 0] as Vec3);
      return [crv(ellipse(pl, r1, r2)), pt(fromPlane(pl, along)), pt(fromPlane(pl, scale(along, -1)))];
    },
  ),
  comp(
    'c.arc',
    'Arc',
    'Curve',
    'An arc on a plane, by its radius and the angles it runs between, in radians.',
    [PL(), N('Radius', 'R', 1), maybe(DOM('Angle', 'A'))],
    [O('Arc', 'A', 'curve'), O('Length', 'L', 'number')],
    (a) => {
      const d = a[2] === undefined ? { a: 0, b: Math.PI } : domainIn(a, 2);
      const c = arcIn(libPlane(plane(a, 0)), num(a, 1), d.a, d.b);
      return [crv(c), Math.abs(d.b - d.a) * num(a, 1)];
    },
  ),
  comp(
    'c.arcsed',
    'Arc SED',
    'Curve',
    'The arc from one point to another that leaves the first in a given direction.',
    [P('Start', 'S'), P('End', 'E'), V('Direction', 'D', [1, 0, 0])],
    [O('Arc', 'A', 'curve'), O('Plane', 'P', 'plane'), O('Radius', 'R', 'number')],
    (a) => {
      const [s, e, d] = [point(a, 0), point(a, 1), unit(vec(a, 2))];
      const chord = sub(e, s);
      const normal = cross(d, chord);
      if (length(normal) < 1e-12) return [crv(line(s, e)), undefined, 0];
      // The centre lies square to the direction at the start, and the same distance from both ends.
      const towards = unit(cross(unit(normal), d));
      const r = dot(chord, chord) / (2 * dot(chord, towards));
      const centre = add(s, scale(towards, r));
      const x = unit(sub(s, centre));
      const y = scale(d, Math.sign(r) || 1);
      const end = sub(e, centre);
      const sweep = (Math.atan2(dot(end, y), dot(end, x)) + 2 * Math.PI) % (2 * Math.PI);
      return [crv(arc(centre, x, y, Math.abs(r), 0, sweep)), planeOf(planeFrom(centre, x, y)), Math.abs(r)];
    },
  ),
  comp(
    'c.biarc',
    'BiArc',
    'Curve',
    'Two arcs that join smoothly, from a point and direction to a point and direction; the ratio (between 0 and 1) gives more of the way to the one or to the other.',
    [P('Start', 'S'), V('Start tangent', 'Ts', [1, 0, 0]), P('End', 'E'), V('End tangent', 'Te', [1, 0, 0]), N('Ratio', 'R', 0.5)],
    [O('First arc', 'A1', 'curve'), O('Second arc', 'A2', 'curve'), O('BiArc', 'B', 'curve')],
    (a) => {
      const arcs = biarc(point(a, 0), unit(vec(a, 1)), point(a, 2), unit(vec(a, 3)), num(a, 4));
      if (!arcs || arcs.length < 2) throw new Error('No two arcs join these points in these directions.');
      return [crv(arcs[0] as NurbsCurve), crv(arcs[1] as NurbsCurve), joinCurves(arcs, 1e-6).map(crv)];
    },
  ),
  comp(
    'c.rect2',
    'Rectangle 2Pt',
    'Curve',
    'A rectangle on a plane between two opposite corners, with its corners rounded if a radius is given; and its length.',
    [PL(), P('Point A', 'A', [0, 0, 0]), P('Point B', 'B', [10, 5, 0]), N('Radius', 'R', 0)],
    [O('Rectangle', 'R', 'curve'), O('Length', 'L', 'number')],
    (a) => {
      const c = rectangleIn(libPlane(plane(a, 0)), point(a, 1), point(a, 2), num(a, 3));
      return [crv(c), curveLength(c)];
    },
  ),
  comp(
    'c.star',
    'Star',
    'Curve',
    'A star on a plane: how many points, and how far the tips and the dents are from the middle.',
    [PL(), N('Outer radius', 'R', 2), N('Inner radius', 'r', 1), I('Points', 'N', 5)],
    [O('Star', 'S', 'curve')],
    (a) => {
      const pl = libPlane(plane(a, 0));
      return [crv(starIn(pl, pl.o, num(a, 1), num(a, 2), Math.max(2, int(a, 3))))];
    },
  ),
  comp(
    'c.spiral',
    'Spiral',
    'Curve',
    'A spiral on a plane, from one radius to another over a number of turns, rising to a height.',
    [PL(), N('Start radius', 'R0', 1), N('End radius', 'R1', 5), N('Height', 'H', 0), N('Turns', 'T', 3)],
    [O('Spiral', 'S', 'curve')],
    (a) => [crv(spiral(libPlane(plane(a, 0)), num(a, 1), num(a, 2), num(a, 3), num(a, 4)))],
  ),
  comp(
    'c.helix',
    'Helix',
    'Curve',
    'A helix about the upright through a point: its radius, the rise of one turn, and the number of turns.',
    [P('Centre', 'C', [0, 0, 0]), N('Radius', 'R', 1), N('Pitch', 'P', 1), N('Turns', 'T', 5)],
    [O('Helix', 'H', 'curve')],
    (a) => [crv(helix(point(a, 0), num(a, 1), num(a, 2), num(a, 3)))],
  ),
  comp(
    'c.catenary',
    'Catenary',
    'Curve',
    'The curve a chain of a given length hangs in between two points.',
    [P('Point A', 'A', [0, 0, 0]), P('Point B', 'B', [10, 0, 0]), N('Length', 'L', 12), V('Gravity', 'G', [0, 0, -1])],
    [O('Catenary', 'C', 'curve')],
    (a) => [crv(catenary(point(a, 0), point(a, 1), num(a, 2), scale(unit(vec(a, 3)), -1)))],
  ),
  comp(
    'c.bezier',
    'Bezier Span',
    'Curve',
    'A cubic curve from a point and tangent to a point and tangent; its length.',
    [P('Start', 'A'), V('Start tangent', 'At', [1, 0, 0]), P('End', 'B'), V('End tangent', 'Bt', [1, 0, 0])],
    [O('Curve', 'C', 'curve'), O('Length', 'L', 'number'), O('Domain', 'D', 'domain')],
    (a) => {
      const c = makeCurve(3, [point(a, 0), add(point(a, 0), scale(vec(a, 1), 1 / 3)), sub(point(a, 2), scale(vec(a, 3), 1 / 3)), point(a, 2)]);
      return [crv(c), curveLength(c), domOf(...curveDomain(c))];
    },
  ),
  comp(
    'c.closedinterp',
    'Interpolate Closed',
    'Curve',
    'A smooth closed curve through points.',
    [many(P('Vertices', 'V')), I('Degree', 'D', 3)],
    [O('Curve', 'C', 'curve'), O('Length', 'L', 'number')],
    (a) => {
      const c = closedThrough(points(a, 0), Math.max(1, int(a, 1)));
      return [crv(c), curveLength(c)];
    },
  ),
  comp(
    'c.tween',
    'Tween Curve',
    'Curve',
    'A curve between two curves: at factor 0 it is the first, at 1 the second.',
    [C('Curve A', 'A'), C('Curve B', 'B'), N('Factor', 'F', 0.5)],
    [O('Tween', 'T', 'curve')],
    (a) => {
      const [x, y] = alike([curve(a, 0), curve(a, 1)]) as [NurbsCurve, NurbsCurve];
      const t = num(a, 2);
      return [crv({ ...x, points: x.points.map((p, i) => lerp(p, y.points[i] as Vec3, t)), weights: x.weights.map((w, i) => w + ((y.weights[i] as number) - w) * t) })];
    },
  ),
  comp(
    'c.blend',
    'Blend Curve',
    'Curve',
    'A curve that joins the end of one curve to the start of another, keeping position (0), direction (1) or curvature (2).',
    [C('Curve A', 'A'), C('Curve B', 'B'), N('Bulge A', 'Fa', 1), N('Bulge B', 'Fb', 1), I('Continuity', 'C', 1)],
    [O('Blend', 'B', 'curve')],
    (a) => [crv(blendCurve(curve(a, 0), 'end', curve(a, 1), 'start', Math.min(2, Math.max(0, int(a, 4))) as 0 | 1 | 2, num(a, 2), num(a, 3)))],
  ),
  comp(
    'c.connect',
    'Connect Curves',
    'Curve',
    'Curves joined into one by blends between each end and the next start.',
    [many(C('Curves', 'C')), I('Continuity', 'G', 1), B('Close', 'L', false), N('Bulge', 'B', 1)],
    [O('Curve', 'C', 'curve')],
    (a) => {
      const list = curves(a, 0);
      const g = Math.min(2, Math.max(0, int(a, 1))) as 0 | 1 | 2;
      const all: NurbsCurve[] = [];
      list.forEach((c, i) => {
        all.push(c);
        const next = list[i + 1] ?? (bool(a, 2) ? list[0] : undefined);
        if (next && dist(curveEndPoint(c), curveStartPoint(next)) > 1e-9) all.push(blendCurve(c, 'end', next, 'start', g, num(a, 3)));
      });
      return [joinCurves(all, 1e-6).map(crv)];
    },
  ),
  comp('c.iso', 'Iso Curve', 'Curve', 'The two curves of a surface that pass through a place on it: along u and along v.', [S(), UV], [O('U curve', 'U', 'curve'), O('V curve', 'V', 'curve')], (a) => {
    const s = surface(a, 0);
    const u = s.knotsU[s.degreeU] as number;
    const u1 = s.knotsU[s.points.length] as number;
    const v = s.knotsV[s.degreeV] as number;
    const v1 = s.knotsV[(s.points[0] as Vec3[]).length] as number;
    const at = point(a, 1);
    return [crv(isoCurveU(s, v + (v1 - v) * at[1])), crv(isoCurveV(s, u + (u1 - u) * at[0]))];
  }),
  comp('c.geodesic', 'Geodesic', 'Curve', 'The shortest way over a surface from one point to another.', [S(), P('Start', 'A'), P('End', 'B')], [O('Geodesic', 'G', 'curve')], (a) => [
    crv(geodesic(surface(a, 0), point(a, 1), point(a, 2))),
  ]),
  comp('c.sub', 'Sub Curve', 'Curve', 'The part of a curve between two parameters.', [C('Base curve', 'C'), DOM('Domain', 'D')], [O('Curve', 'C', 'curve')], (a) => {
    const d = domainIn(a, 1);
    return [crv(subCurve(curve(a, 0), Math.min(d.a, d.b), Math.max(d.a, d.b)))];
  }),
  comp(
    'c.onsrf',
    'Curve On Surface',
    'Curve',
    'A smooth curve on a surface through places given as u and v (the x and y of points); Closed brings it round to the first of them.',
    [S(), many(P('UV points', 'uv')), B('Closed', 'C', false)],
    [O('Curve', 'C', 'curve'), O('Length', 'L', 'number'), O('Domain', 'D', 'domain')],
    (a) => {
      const at = points(a, 1).map((p) => [p[0], p[1]] as const);
      const c = curveOnSurface(surface(a, 0), bool(a, 2) && at.length > 2 ? [...at, at[0] as readonly [number, number]] : at);
      return [crv(c), curveLength(c), domOf(...curveDomain(c))];
    },
  ),

  /* ---------------------------------------------------- curves: analysis -- */
  comp(
    'c.domain',
    'Curve Domain',
    'Curve',
    'The parameters a curve runs between; with a domain given, the curve made to run between those.',
    [C(), maybe(DOM('Domain', 'D'))],
    [O('Curve', 'C', 'curve'), O('Domain', 'D', 'domain')],
    (a) => {
      const c = a[1] === undefined ? curve(a, 0) : reparam(curve(a, 0), domainOfValue(a[1] as Value).a, domainOfValue(a[1] as Value).b);
      return [crv(c), domOf(...curveDomain(c))];
    },
  ),
  comp('c.mid', 'Curve Middle', 'Curve', 'The point half way along a curve, by its length.', [C()], [O('Midpoint', 'M', 'point')], (a) => [
    pt(curvePoint(curve(a, 0), paramAtLength(curve(a, 0), curveLength(curve(a, 0)) / 2))),
  ]),
  comp(
    'c.pointon',
    'Point On Curve',
    'Curve',
    'The point a fraction of the way along a curve’s parameter: 0 at its start, 1 at its end.',
    [C(), N('Fraction', 't', 0.5)],
    [O('Point', 'P', 'point')],
    (a) => [pt(curvePoint(curve(a, 0), at(curve(a, 0), num(a, 1))))],
  ),
  comp(
    'c.evallen',
    'Evaluate Length',
    'Curve',
    'The point a length along a curve (or a fraction of its length), with the direction and parameter there.',
    [C(), N('Length', 'L', 0.5), B('Normalized', 'N', true)],
    [O('Point', 'P', 'point'), O('Tangent', 'T', 'vector'), O('Parameter', 't', 'number')],
    (a) => {
      const c = curve(a, 0);
      const u = paramAtLength(c, bool(a, 2) ? num(a, 1) * curveLength(c) : num(a, 1));
      return [pt(curvePoint(c, u)), vecOf(curveTangent(c, u)), u];
    },
  ),
  comp(
    'c.lenparam',
    'Length Parameter',
    'Curve',
    'How long a curve is up to a parameter, and from there on.',
    [C(), N('Parameter', 'P', 0.5)],
    [O('Length before', 'L-', 'number'), O('Length after', 'L+', 'number')],
    (a) => {
      const c = curve(a, 0);
      const [u0, u1] = curveDomain(c);
      const u = Math.min(u1, Math.max(u0, num(a, 1)));
      return [curveLength(c, u0, u), curveLength(c, u, u1)];
    },
  ),
  comp(
    'c.curvature',
    'Curvature',
    'Curve',
    'How sharply a curve bends at a parameter: the point, the curvature vector (towards the centre, 1 ÷ radius long), and the circle that fits the bend.',
    [C(), N('Parameter', 't', 0.5)],
    [O('Point', 'P', 'point'), O('Curvature', 'K', 'vector'), O('Circle', 'C', 'curve')],
    (a) => {
      const c = curve(a, 0);
      const k = curvature(c, num(a, 1));
      const p = curvePoint(c, num(a, 1));
      const size = length(k);
      if (size < 1e-12) return [pt(p), vecOf(k), undefined];
      const r = 1 / size;
      const normal = cross(curveTangent(c, num(a, 1)), unit(k));
      return [pt(p), vecOf(k), crv(circle(add(p, scale(unit(k), r)), normal, r))];
    },
  ),
  comp(
    'c.frame',
    'Curve Frame',
    'Curve',
    'The plane that rides a curve at a parameter: x along the curve, y towards the inside of the bend.',
    [C(), N('Parameter', 't', 0.5)],
    [O('Frame', 'F', 'plane')],
    (a) => [planeOf(curveFrame(curve(a, 0), num(a, 1)))],
  ),
  comp('c.perpframe', 'Perp Frame', 'Curve', 'The plane square to a curve at a parameter.', [C(), N('Parameter', 't', 0.5)], [O('Frame', 'F', 'plane')], (a) => [
    planeOf(perpFrame(curve(a, 0), num(a, 1))),
  ]),
  comp(
    'c.horizframe',
    'Horizontal Frame',
    'Curve',
    'A level plane at a parameter of a curve, with its x axis along the curve as seen from above.',
    [C(), N('Parameter', 't', 0.5)],
    [O('Frame', 'F', 'plane')],
    (a) => [planeOf(levelFrame(curve(a, 0), num(a, 1)))],
  ),
  comp('c.closed', 'Closed', 'Curve', 'Whether a curve ends where it starts, and whether it does so without a corner.', [C()], [O('Closed', 'C', 'boolean'), O('Periodic', 'P', 'boolean')], (a) => {
    const c = curve(a, 0);
    const closed = isClosedCurve(c, 1e-6);
    const [u0, u1] = curveDomain(c);
    return [closed, closed && angleBetween(curveTangent(c, u0), curveTangent(c, u1)) < 1e-4];
  }),
  comp(
    'c.planar',
    'Planar',
    'Curve',
    'Whether a curve lies flat; the plane it lies in (or nearest to), and how far it strays from it.',
    [C()],
    [O('Planar', 'p', 'boolean'), O('Plane', 'P', 'plane'), O('Deviation', 'D', 'number')],
    (a) => {
      const c = curve(a, 0);
      const sampled = curvePolyline(c, 8);
      const pl = curvePlane(c, 1e-6) ?? fitPlane(sampled);
      if (!pl) return [true, undefined, 0];
      const deviation = Math.max(...sampled.map((p) => Math.abs(toPlane(pl, p)[2])));
      return [deviation < 1e-6, planeOf(pl), deviation];
    },
  ),
  comp(
    'c.cps',
    'Control Points',
    'Curve',
    'A curve’s control points, their weights, and its knots.',
    [C()],
    [O('Points', 'P', 'point'), O('Weights', 'W', 'number'), O('Knots', 'K', 'number')],
    (a) => [pts(curve(a, 0).points), [...curve(a, 0).weights], [...curve(a, 0).knots]],
  ),
  comp('c.cpolygon', 'Control Polygon', 'Curve', 'The polyline through a curve’s control points.', [C()], [O('Polygon', 'C', 'curve'), O('Points', 'P', 'point')], (a) => [
    crv(polyline(curve(a, 0).points)),
    pts(curve(a, 0).points),
  ]),
  comp(
    'c.deriv',
    'Derivatives',
    'Curve',
    'The point of a curve at a parameter and its first derivative there: the direction and speed of travel.',
    [C(), N('Parameter', 't', 0.5)],
    [O('Point', 'P', 'point'), O('First derivative', '1', 'vector')],
    (a) => {
      const c = curve(a, 0);
      const [u0, u1] = curveDomain(c);
      const h = (u1 - u0) * 1e-6;
      const u = Math.min(u1 - h, Math.max(u0 + h, num(a, 1)));
      return [pt(curvePoint(c, num(a, 1))), vecOf(scale(sub(curvePoint(c, u + h), curvePoint(c, u - h)), 1 / (2 * h)))];
    },
  ),
  comp(
    'c.disc',
    'Discontinuity',
    'Curve',
    'Where a curve breaks off: at a corner (level 1), or also where only its bending changes at once (level 2). The points and the parameters.',
    [C(), I('Level', 'L', 1)],
    [O('Points', 'P', 'point'), O('Parameters', 't', 'number')],
    (a) => {
      const c = curve(a, 0);
      const t = int(a, 1) >= 2 ? breaks(c) : kinks(c);
      return [t.map((u) => pt(curvePoint(c, u))), t];
    },
  ),
  comp('c.extremes', 'Extremes', 'Curve', 'The highest and lowest points of a curve, as measured up a plane’s z axis.', [C(), PL()], [O('Highest', 'H', 'point'), O('Lowest', 'L', 'point')], (a) => {
    const c = curve(a, 0);
    const z = plane(a, 1).z;
    return [pt(curvePoint(c, extreme(c, z, 1))), pt(curvePoint(c, extreme(c, z, -1)))];
  }),
  comp(
    'c.prox',
    'Curve Proximity',
    'Curve',
    'Where two curves come nearest to each other: the point on each, and the distance.',
    [C('Curve A', 'A'), C('Curve B', 'B')],
    [O('Point A', 'A', 'point'), O('Point B', 'B', 'point'), O('Distance', 'D', 'number')],
    (a) => {
      const r = curveCurveClosest(curve(a, 0), curve(a, 1));
      return [pt(r.pa), pt(r.pb), r.distance];
    },
  ),
  comp(
    'c.dearc',
    'Deconstruct Arc',
    'Curve',
    'An arc or circle as its plane, its radius, and the angles it runs between.',
    [C('Arc', 'A')],
    [O('Base plane', 'B', 'plane'), O('Radius', 'R', 'number'), O('Angle', 'A', 'domain')],
    (a) => {
      const info = circleOf(curve(a, 0), 1e-5);
      if (!info) throw new Error('This curve is not an arc or a circle.');
      return [planeOf(info.plane), info.radius, domOf(info.a0, info.a1)];
    },
  ),
  comp(
    'c.deline',
    'Deconstruct Line',
    'Curve',
    'A line as its two ends, its direction and its length.',
    [C('Line', 'L')],
    [O('Start', 'S', 'point'), O('End', 'E', 'point'), O('Direction', 'D', 'vector'), O('Length', 'L', 'number')],
    (a) => {
      const ends = lineOf(curve(a, 0), 1e-6) ?? [curveStartPoint(curve(a, 0)), curveEndPoint(curve(a, 0))];
      return [pt(ends[0]), pt(ends[1]), vecOf(sub(ends[1], ends[0])), dist(ends[0], ends[1])];
    },
  ),
  comp(
    'c.polycenter',
    'Polygon Center',
    'Curve',
    'Three middles of a closed polyline: of its corners, of its sides (weighted by length), and of its area.',
    [C('Polyline', 'P')],
    [O('Centre of vertices', 'Cv', 'point'), O('Centre of edges', 'Ce', 'point'), O('Centre of area', 'Ca', 'point')],
    (a) => {
      const c = curve(a, 0);
      let list = corners(c);
      if (list.length > 1 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9) list = list.slice(0, -1);
      let total = 0;
      let edge: Vec3 = [0, 0, 0];
      list.forEach((p, i) => {
        const q = list[(i + 1) % list.length] as Vec3;
        edge = add(edge, scale(lerp(p, q, 0.5), dist(p, q)));
        total += dist(p, q);
      });
      return [pt(mean(list)), pt(scale(edge, 1 / Math.max(total, 1e-18))), pt(curveArea(c)?.centroid ?? mean(list))];
    },
  ),
  comp(
    'c.contain',
    'Point In Curve',
    'Curve',
    'Whether a point lies inside a closed flat curve: 0 outside, 1 on it, 2 inside; and the point as laid on the curve’s plane.',
    [P('Point', 'P'), C()],
    [O('Relationship', 'R', 'integer'), O('Point', "P'", 'point')],
    (a) => {
      const c = curve(a, 1);
      const pl = curvePlane(c, 1e-4);
      const p = point(a, 0);
      return [containment(c, p, pl ?? undefined), pt(pl ? applyMatrix(projection(pl), p) : p)];
    },
  ),
  comp(
    'c.side',
    'Curve Side',
    'Curve',
    'Which side of a curve a point is on, looking down a plane’s z axis along the curve’s direction.',
    [C(), P('Point', 'P'), PL('Plane', 'Pl')],
    [O('Side', 'S', 'integer'), O('Left', 'L', 'boolean'), O('Right', 'R', 'boolean')],
    (a) => {
      const c = curve(a, 0);
      const u = closestParam(c, point(a, 1));
      const side = dot(cross(curveTangent(c, u), sub(point(a, 1), curvePoint(c, u))), plane(a, 2).z);
      const s = Math.abs(side) < 1e-9 ? 0 : side > 0 ? -1 : 1;
      return [s, s === -1, s === 1];
    },
  ),
  comp(
    'c.seglen',
    'Segment Lengths',
    'Curve',
    'The shortest and the longest side of a polyline, and where they are.',
    [C()],
    [O('Shortest length', 'Sl', 'number'), O('Shortest index', 'Sd', 'integer'), O('Longest length', 'Ll', 'number'), O('Longest index', 'Ld', 'integer')],
    (a) => {
      const list = corners(curve(a, 0));
      const lens = list.slice(1).map((p, i) => dist(p, list[i] as Vec3));
      if (!lens.length) return [0, -1, 0, -1];
      const [lo, hi] = [Math.min(...lens), Math.max(...lens)];
      return [lo, lens.indexOf(lo), hi, lens.indexOf(hi)];
    },
  ),

  /* ---------------------------------------------------- curves: division -- */
  comp(
    'c.divlen',
    'Divide Length',
    'Curve',
    'Points along a curve a set length apart, with the directions and parameters there.',
    [C(), N('Length', 'L', 1)],
    [O('Points', 'P', 'point'), O('Tangents', 'T', 'vector'), O('Parameters', 't', 'number')],
    (a) => {
      const t = openRing(curve(a, 0), divideByStep(curve(a, 0), Math.max(1e-9, num(a, 1))));
      return [t.map((u) => pt(curvePoint(curve(a, 0), u))), t.map((u) => vecOf(curveTangent(curve(a, 0), u))), t];
    },
  ),
  comp(
    'c.divdist',
    'Divide Distance',
    'Curve',
    'Points along a curve each a set distance from the last, measured straight across.',
    [C(), N('Distance', 'D', 1)],
    [O('Points', 'P', 'point'), O('Tangents', 'T', 'vector'), O('Parameters', 't', 'number')],
    (a) => {
      const t = divideByDistance(curve(a, 0), Math.max(1e-9, num(a, 1)));
      return [t.map((u) => pt(curvePoint(curve(a, 0), u))), t.map((u) => vecOf(curveTangent(curve(a, 0), u))), t];
    },
  ),
  comp('c.frames', 'Curve Frames', 'Curve', 'Planes riding a curve at equal steps of its length.', [C(), I('Count', 'N', 10)], [O('Frames', 'F', 'plane'), O('Parameters', 't', 'number')], (a) => {
    const t = openRing(curve(a, 0), divideByLength(curve(a, 0), Math.max(1, int(a, 1))));
    return [t.map((u) => planeOf(curveFrame(curve(a, 0), u))), t];
  }),
  comp(
    'c.perpframes',
    'Perp Frames',
    'Curve',
    'Planes square to a curve at equal steps of its length, turning as little as they can from one to the next.',
    [C(), I('Count', 'N', 10)],
    [O('Frames', 'F', 'plane')],
    (a) => {
      const frames = railFrames(curve(a, 0), Math.max(1, int(a, 1)) + 1);
      const round = dist((frames[0] as { origin: Vec3 }).origin, (frames[frames.length - 1] as { origin: Vec3 }).origin) < 1e-9;
      return [(round && frames.length > 1 ? frames.slice(0, -1) : frames).map((f) => planeOf({ o: f.origin, x: f.normal, y: f.binormal, z: f.tangent }))];
    },
  ),
  comp(
    'c.horizframes',
    'Horizontal Frames',
    'Curve',
    'Level planes along a curve at equal steps of its length.',
    [C(), I('Count', 'N', 10)],
    [O('Frames', 'F', 'plane'), O('Parameters', 't', 'number')],
    (a) => {
      const t = openRing(curve(a, 0), divideByLength(curve(a, 0), Math.max(1, int(a, 1))));
      return [t.map((u) => planeOf(levelFrame(curve(a, 0), u))), t];
    },
  ),
  comp('c.shatter', 'Shatter', 'Curve', 'A curve cut into pieces at parameters.', [C(), many(N('Parameters', 't'))], [O('Segments', 'S', 'curve')], (a) => [shatter(curve(a, 0), nums(a, 1)).map(crv)]),
  comp(
    'c.dash',
    'Dash Pattern',
    'Curve',
    'A curve cut into dashes and gaps: lengths of dash, gap, dash, gap… repeated along it.',
    [C(), many(N('Pattern', 'Pt', 1))],
    [O('Dashes', 'D', 'curve'), O('Gaps', 'G', 'curve')],
    (a) => {
      const c = curve(a, 0);
      const pattern = nums(a, 1).filter((v) => v > 1e-9);
      if (!pattern.length) return [[crv(c)], []];
      const total = curveLength(c);
      const out: [Value[], Value[]] = [[], []];
      let s = 0;
      for (let k = 0; s < total - 1e-9 && k < 100000; k++) {
        const next = Math.min(total, s + (pattern[k % pattern.length] as number));
        const [u0, u1] = [paramAtLength(c, s), paramAtLength(c, next)];
        if (u1 - u0 > 1e-12) out[k % 2 === 0 ? 0 : 1].push(crv(subCurve(c, u0, u1)));
        s = next;
      }
      return out;
    },
  ),
  comp(
    'c.contour',
    'Contour',
    'Curve',
    'Where a curve crosses planes a set distance apart, square to a direction, starting from a point: a branch for each plane.',
    [C(), P('Start', 'P', [0, 0, 0]), V('Direction', 'N', [0, 0, 1]), N('Distance', 'D', 1)],
    [O('Points', 'C', 'point'), O('Parameters', 't', 'number')],
    (a) => {
      const c = curve(a, 0);
      const n = unit(vec(a, 2));
      const step = Math.max(1e-9, num(a, 3));
      const heights = curvePolyline(c, 8).map((p) => dot(sub(p, point(a, 1)), n));
      const params: number[][] = [];
      for (let k = Math.ceil(Math.min(...heights) / step - 1e-9); k * step <= Math.max(...heights) + 1e-9 && params.length < 100000; k++)
        params.push(curvePlaneIntersections(c, planeFromNormal(add(point(a, 1), scale(n, k * step)), n)));
      return [branches(params.map((us) => us.map((u) => pt(curvePoint(c, u))))), branches(params)];
    },
  ),

  /* -------------------------------------------------------- curves: util -- */
  comp(
    'c.explode',
    'Explode',
    'Curve',
    'A curve as its pieces between corners, and the corners.',
    [C(), B('Recursive', 'R', true)],
    [O('Segments', 'S', 'curve'), O('Vertices', 'V', 'point')],
    (a) => {
      const c = curve(a, 0);
      const pieces = c.degree === 1 ? c.points.slice(1).map((p, i) => line(c.points[i] as Vec3, p)) : shatter(c, joints(c));
      return [pieces.map(crv), pts([...pieces.map(curveStartPoint), curveEndPoint(pieces[pieces.length - 1] ?? c)])];
    },
  ),
  comp(
    'c.join',
    'Join Curves',
    'Curve',
    'Curves that touch end to end, made into as few curves as may be; Preserve joins only those that run on the same way round.',
    [many(C('Curves', 'C')), B('Preserve', 'P', false), N('Tolerance', 'T', 1e-6)],
    [O('Curves', 'C', 'curve')],
    (a) => [(bool(a, 1) ? joinForward(curves(a, 0), Math.max(1e-12, num(a, 2))) : joinCurves(curves(a, 0), Math.max(1e-12, num(a, 2)))).map(crv)],
  ),
  comp(
    'c.offset',
    'Offset Curve',
    'Curve',
    'A curve a set distance to one side of another, in a plane (a negative distance goes to the other side).',
    [C(), N('Distance', 'D', 1), PL(), I('Corners', 'K', 1)],
    [O('Curve', 'C', 'curve')],
    (a) => [
      crv(offsetCurve(curve(a, 0), num(a, 1), libPlane(a[2] === undefined ? planeOf(curvePlane(curve(a, 0), 1e-4) ?? libPlane(plane(a, 2))) : plane(a, 2)), int(a, 3) === 2 ? 'round' : 'sharp')),
    ],
  ),
  comp(
    'c.extend',
    'Extend Curve',
    'Curve',
    'A curve made longer at its start and its end, on as a line (0), an arc (1) or smoothly (2).',
    [C(), I('Type', 'T', 0), N('Start', 'L0', 0), N('End', 'L1', 1)],
    [O('Curve', 'C', 'curve')],
    (a) => {
      const kind = (['Line', 'Arc', 'Smooth'] as const)[Math.min(2, Math.max(0, int(a, 1)))] ?? 'Line';
      let c = curve(a, 0);
      if (num(a, 2) > 0) c = extendCurve(c, num(a, 2), 'start', kind);
      if (num(a, 3) > 0) c = extendCurve(c, num(a, 3), 'end', kind);
      return [crv(c)];
    },
  ),
  comp('c.fillet', 'Fillet', 'Curve', 'A polyline with every corner rounded by an arc of one radius.', [C(), N('Radius', 'R', 1)], [O('Curve', 'C', 'curve')], (a) => {
    const c = curve(a, 0);
    let list = corners(c);
    const closed = list.length > 2 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9;
    if (closed) list = list.slice(0, -1);
    return [roundCorners(list, Math.max(0, num(a, 1)), closed).map(crv)];
  }),
  comp(
    'c.filletat',
    'Fillet at Parameter',
    'Curve',
    'A polyline with one corner, the one nearest a parameter (a fraction of the curve), rounded by an arc; and where along the new curve the middle of the arc lies.',
    [C(), N('Parameter', 't', 0), N('Radius', 'R', 1)],
    [O('Curve', 'C', 'curve'), O('Parameter', 't')],
    (a) => {
      const c = curve(a, 0);
      let list = corners(c);
      const closed = list.length > 2 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9;
      if (closed) list = list.slice(0, -1);
      const [u0, u1] = curveDomain(c);
      const at = curvePoint(c, u0 + Math.max(0, Math.min(1, num(a, 1))) * (u1 - u0));
      let k = closed ? 0 : 1;
      for (let i = k; i < (closed ? list.length : list.length - 1); i++) if (dist(list[i] as Vec3, at) < dist(list[k] as Vec3, at)) k = i;
      const n = list.length;
      const [before, corner, after] = [list[(k + n - 1) % n], list[k], list[(k + 1) % n]] as [Vec3 | undefined, Vec3 | undefined, Vec3 | undefined];
      const r = Math.max(0, num(a, 2));
      if (n < 3 || !before || !corner || !after || !r) return [crv(c), num(a, 1)];
      const parts = roundCorners([before, corner, after], r, false);
      // The rest of the corners stay as they are, the rounded one takes the place of its corner.
      const [head, tail] = closed ? [[] as Vec3[], [...list.slice(k + 1), ...list.slice(0, k)]] : [list.slice(0, k), list.slice(k + 1)];
      const pieces: NurbsCurve[] = [];
      if (head.length > 1) pieces.push(polyline(head));
      pieces.push(...parts);
      if (tail.length > 1) pieces.push(polyline(tail));
      const made = joinForward(pieces)[0] as NurbsCurve;
      const arcPart = parts.find((p) => p.degree > 1);
      if (!arcPart) return [crv(made), num(a, 1)];
      const [v0, v1] = curveDomain(made);
      const [w0, w1] = curveDomain(arcPart);
      return [crv(made), (closestParam(made, curvePoint(arcPart, (w0 + w1) / 2)) - v0) / (v1 - v0)];
    },
  ),
  comp(
    'c.reduce',
    'Reduce',
    'Curve',
    'A polyline with the corners that matter least left out, straying no further than a tolerance; and how many were left out.',
    [C('Polyline', 'P'), N('Tolerance', 'T', 0.01)],
    [O('Polyline', 'P', 'curve'), O('Reduction', 'R', 'integer')],
    (a) => {
      const list = corners(curve(a, 0));
      const kept = simplifyPolyline(list, Math.max(0, num(a, 1)));
      return [crv(polyline(kept)), list.length - kept.length];
    },
  ),
  comp(
    'c.fit',
    'Fit Curve',
    'Curve',
    'A smooth curve of a given degree that follows another within a tolerance, with as few control points as will do.',
    [C(), I('Degree', 'D', 3), N('Tolerance', 'Ft', 0.01)],
    [O('Curve', 'C', 'curve')],
    (a) => [crv(fitCurve(curvePolyline(curve(a, 0), 16), Math.max(1, int(a, 1)), Math.max(1e-9, num(a, 2))))],
  ),
  comp(
    'c.topoly',
    'Curve To Polyline',
    'Curve',
    'A curve as a polyline that strays from it no further than a tolerance and turns no more than an angle (radians) at each corner, its sides between a least and a greatest length where these are given; and how many sides it has.',
    [C(), N('Tolerance (distance)', 'Td', 0.01), maybe(N('Tolerance (angle)', 'Ta')), maybe(N('MinEdge', 'E-')), maybe(N('MaxEdge', 'E+'))],
    [O('Polyline', 'P', 'curve'), O('Segments', 'S', 'integer')],
    (a) => {
      const optional = (k: number) => (a[k] === undefined ? 0 : num(a, k));
      const list = polylineOf(curve(a, 0), Math.max(1e-9, num(a, 1)), optional(2), optional(3), optional(4));
      return [crv(polyline(list)), list.length - 1];
    },
  ),
  comp(
    'c.smooth',
    'Smooth Polyline',
    'Curve',
    'A polyline with each corner drawn towards the middle of its neighbours, a number of times.',
    [C('Polyline', 'P'), N('Strength', 'S', 0.5), I('Times', 'T', 1)],
    [O('Polyline', 'P', 'curve')],
    (a) => {
      let list = corners(curve(a, 0));
      const closed = list.length > 2 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9;
      const s = Math.min(1, Math.max(0, num(a, 1)));
      for (let pass = 0; pass < Math.max(1, int(a, 2)); pass++) {
        const n = closed ? list.length - 1 : list.length;
        const next = list.map((p, i) => {
          if (!closed && (i === 0 || i === list.length - 1)) return p;
          const [before, after] = [list[(i - 1 + n) % n] as Vec3, list[(i + 1) % n] as Vec3];
          return lerp(p, lerp(before, after, 0.5), s);
        });
        if (closed) next[next.length - 1] = next[0] as Vec3;
        list = next;
      }
      return [crv(polyline(list))];
    },
  ),
  comp(
    'c.fair',
    'Fair Curve',
    'Curve',
    'A curve with its small wobbles smoothed out, no control point moving further than a tolerance.',
    [C(), N('Tolerance', 'T', 0.1), I('Passes', 'P', 10)],
    [O('Curve', 'C', 'curve')],
    (a) => [crv(fair(curve(a, 0), Math.max(0, num(a, 1)), Math.max(1, int(a, 2))))],
  ),
  compW(
    'c.project',
    'Project',
    'Curve',
    'A curve sent along a direction onto a surface, a solid or a mesh, or laid flat on a plane: what it leaves there.',
    [C(), G('Brep', 'B'), V('Direction', 'D', [0, 0, 1])],
    [O('Projected curves', 'C', 'curve')],
    async (a, ctx) => {
      const c = curve(a, 0);
      const onto = a[1] as Value;
      const d = unit(vec(a, 2));
      if (typeof onto === 'object' && onto.t === 'plane') {
        const along = dot(d, onto.z);
        if (Math.abs(along) < 1e-12) throw new Error('The direction runs along the plane and never meets it.');
        return [crv(transformCurve(c, obliqueProjection(libPlane(onto), d)))];
      }
      if (typeof onto === 'object' && onto.t === 'mesh') return [dropOnMesh(c, onto.m, d).map(crv)];
      const list = await ctx.occt<NurbsCurve[]>('project', { curves: [c], targets: [refOfValue(await solidOf(onto, ctx))], direction: d });
      return [list.map(crv)];
    },
  ),
  comp('c.pull', 'Pull Curve', 'Curve', 'A curve drawn onto a surface: each point of it moved to the nearest point of the surface.', [C(), S()], [O('Curve', 'C', 'curve')], (a) => [
    crv(pullCurve(curve(a, 0), surface(a, 1))),
  ]),
  comp('c.seam', 'Seam', 'Curve', 'A closed curve made to start and end at another parameter.', [C(), N('Seam', 't', 0.5)], [O('Curve', 'C', 'curve')], (a) => [crv(seam(curve(a, 0), num(a, 1)))]),
  comp(
    'c.endtangents',
    'End Tangents',
    'Curve',
    'The direction a curve leaves its start in and arrives at its end in.',
    [C()],
    [O('Start tangent', 'S', 'vector'), O('End tangent', 'E', 'vector')],
    (a) => {
      const [u0, u1] = curveDomain(curve(a, 0));
      return [vecOf(curveTangent(curve(a, 0), u0)), vecOf(curveTangent(curve(a, 0), u1))];
    },
  ),
  comp(
    'c.linepts',
    'Line 2Pt Length',
    'Curve',
    'A line from a point towards another, of a set length.',
    [P('Start', 'S', [0, 0, 0]), P('Towards', 'T', [1, 0, 0]), N('Length', 'L', 1)],
    [O('Line', 'L', 'curve')],
    (a) => [lineValue(point(a, 0), add(point(a, 0), scale(unit(sub(point(a, 1), point(a, 0))), num(a, 2))))],
  ),
  comp('c.text', 'Describe Curve', 'Curve', 'A curve in words: what it is, its degree and how many control points it has, and whether it is closed.', [C()], [O('Description', 'D', 'text')], (a) => {
    const c = curve(a, 0);
    const kind = lineOf(c, 1e-6) ? 'Line' : circleOf(c, 1e-6) ? (isClosedCurve(c, 1e-6) ? 'Circle' : 'Arc') : c.degree === 1 ? 'Polyline' : 'Curve';
    return [`${kind}, degree ${c.degree}, ${c.points.length} control points, ${isClosedCurve(c, 1e-6) ? 'closed' : 'open'}, ${Number(curveLength(c).toFixed(4))} long`];
  }),
  comp(
    'c.interpt',
    'Interpolate (t)',
    'Curve',
    'A smooth curve through points that sets out along one direction and arrives along another. The knots are spaced evenly (0), by the distance from point to point (1) or by the root of it (2).',
    [many(P('Vertices', 'V')), maybe(V('Tangent Start', 'Ts')), maybe(V('Tangent End', 'Te')), I('Knot Style', 'K', 1)],
    [O('Curve', 'C', 'curve'), O('Length', 'L', 'number'), O('Domain', 'D', 'domain')],
    (a) => {
      const way = (k: number): Vec3 | null => (a[k] === undefined ? null : vec(a, k));
      const c = splineThrough(points(a, 0), { start: way(1), end: way(2), style: int(a, 3) === 0 ? 'uniform' : int(a, 3) === 2 ? 'root' : 'chord' });
      const [t0, t1] = curveDomain(c);
      return [crv(c), curveLength(c), { t: 'dom', a: t0, b: t1 }];
    },
  ),
  comp(
    'c.interpp',
    'Interpolate at Parameters',
    'Curve',
    'A curve through points, each reached at a parameter given for it.',
    [many(P('Vertices', 'V')), many(N('Parameters', 't')), I('Degree', 'D', 3)],
    [O('Curve', 'C', 'curve')],
    (a) => {
      const list = points(a, 0);
      const t = nums(a, 1);
      if (t.length !== list.length) throw new Error('Give one parameter for each point.');
      if (t.some((v, i) => i > 0 && v <= (t[i - 1] as number))) throw new Error('The parameters must rise from each point to the next.');
      return [crv(interpolate(list, Math.max(1, int(a, 2)), t))];
    },
  ),
  comp(
    'c.data',
    'Curve Data',
    'Curve',
    'A list of things kept only where a matching curve is closed (and, from the other output, where it is open).',
    [many(C('Curves', 'C')), many(maybe(D('Data', 'D')))],
    [O('Closed', 'C'), O('Open', 'O')],
    (a) => {
      const list = curves(a, 0);
      const data = items(a, 1);
      const out: [Value[], Value[]] = [[], []];
      list.forEach((c, i) => {
        out[isClosedCurve(c, 1e-6) ? 0 : 1].push(data[i] ?? crv(c));
      });
      return out;
    },
  ),
  comp('p.label', 'Text Label', 'Params', 'Words, typed in here; a place to keep a name or a note in a definition.', [T('Text', 'T', '')], [O('Text', 'T', 'text')], (a) => [text(a, 0)]),
];

/** A level plane at a curve's parameter: z up, x along the curve as seen from above. */
function levelFrame(c: NurbsCurve, u: number) {
  const t = curveTangent(c, u);
  const flat: Vec3 = [t[0], t[1], 0];
  const x = length(flat) > 1e-9 ? unit(flat) : ([1, 0, 0] as Vec3);
  return { o: curvePoint(c, u), x, y: cross([0, 0, 1], x), z: [0, 0, 1] as Vec3 };
}
/** A grid of cells on a plane, as outlines and corner points. */
function grid(pl: GraphPlane, sx: number, sy: number, nx: number, ny: number): Outs {
  const p = libPlane(pl);
  const cells: Value[] = [];
  const list: Value[] = [];
  const [cx, cy] = [Math.max(1, nx), Math.max(1, ny)];
  for (let i = 0; i <= cx; i++) for (let j = 0; j <= cy; j++) list.push(pt(fromPlane(p, [i * sx, j * sy, 0])));
  for (let i = 0; i < cx; i++)
    for (let j = 0; j < cy; j++)
      cells.push(
        crv(
          polyline(
            (
              [
                [i, j],
                [i + 1, j],
                [i + 1, j + 1],
                [i, j + 1],
                [i, j],
              ] as const
            ).map(([u, v]) => fromPlane(p, [u * sx, v * sy, 0])),
          ),
        ),
      );
  return [rows(cells, cy), rows(list, cy + 1)];
}
/** A domain input as its two ends. */
function domainIn(a: readonly (Value | readonly Value[])[], i: number): { a: number; b: number } {
  const v = a[i] as Value | undefined;
  if (v && typeof v === 'object' && v.t === 'dom') return v;
  if (typeof v === 'number') return { a: 0, b: v };
  if (typeof v === 'string') {
    const m = /^\s*(-?[\d.]+)\s*(?:to|,|\.\.)\s*(-?[\d.]+)\s*$/i.exec(v);
    if (m) return { a: Number(m[1]), b: Number(m[2]) };
  }
  throw new Error('Expected a domain, such as "0 to 1".');
}
