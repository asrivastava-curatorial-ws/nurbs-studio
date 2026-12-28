/**
 * Rhino's methods that only reckon: with points and vectors, planes, lines, transformations,
 * numbers, colours and arrays.  None of them touches the model.
 */
import { add, applyMatrix, cross, dist, dot, IDENTITY, type Matrix, mirror, multiply, rotation, scale, scaling, sub, translation, unit, type Vec3 } from '../../lib/nurbs/core';
import { fitPlane, fromPlane, invert, type Plane, planeFrom, planeFromNormal, planeMatrix, planeToPlane, toPlane, transformPlane, WORLD_XY, WORLD_YZ } from '../../lib/nurbs/more';
import { between, type Ctx, deg, direction, group, len, type Method, NONE, rad } from './rhino';
import { compare, isArr, numText, text } from './values';

const P = (c: Ctx, v: unknown, what?: string): Vec3 => c.pt(v, what);
const out = (v: Vec3): number[] => [v[0], v[1], v[2]];
const tiny = (v: Vec3): boolean => len(v) < 1e-12;
/** A line as scripts give it: an array of its two ends. */
const lineOf = (c: Ctx, v: unknown, what = 'The line'): [Vec3, Vec3] => {
  if (!isArr(v) || v.length !== 2) throw new Error(`${what} is not a line: a line is an array of its two ends, as Array(arrStart, arrEnd).`);
  return [c.pt(v[0], `${what}: its start`), c.pt(v[1], `${what}: its end`)];
};
const numbers = (c: Ctx, v: unknown, what: string): number[] => {
  if (!isArr(v)) throw new Error(`${what} is not an array of numbers.`);
  return v.map((x, i) => c.num(x, `${what}: element ${i}`));
};
/** The foot of a point on the line through a and b, as a share of the way from a to b. */
const along = (a: Vec3, b: Vec3, p: Vec3): number => {
  const d = sub(b, a);
  const l = dot(d, d);
  return l < 1e-24 ? 0 : dot(sub(p, a), d) / l;
};
const zx: Plane = { o: [0, 0, 0], x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] };
function det4(m: Matrix): number {
  const d3 = (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number): number => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const [a0, a1, a2, a3, b0, b1, b2, b3, c0, c1, c2, c3, d0, d1, d2, e3] = m as number[] as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return a0 * d3(b1, b2, b3, c1, c2, c3, d1, d2, e3) - a1 * d3(b0, b2, b3, c0, c2, c3, d0, d2, e3) + a2 * d3(b0, b1, b3, c0, c1, c3, d0, d1, e3) - a3 * d3(b0, b1, b2, c0, c1, c2, d0, d1, d2);
}
/** The eight corners of the box that holds the points, in the plane's own directions: the bottom four, then the top four. */
export function boxAround(points: readonly Vec3[], pl: Plane = WORLD_XY, inWorld = true): number[][] | null {
  if (!points.length) return null;
  const local = points.map((p) => toPlane(pl, p));
  const lo = [0, 1, 2].map((k) => Math.min(...local.map((p) => p[k] as number)));
  const hi = [0, 1, 2].map((k) => Math.max(...local.map((p) => p[k] as number)));
  const corner = (x: number, y: number, z: number): number[] => {
    const q: Vec3 = [x ? (hi[0] as number) : (lo[0] as number), y ? (hi[1] as number) : (lo[1] as number), z ? (hi[2] as number) : (lo[2] as number)];
    return out(inWorld ? fromPlane(pl, q) : q);
  };
  return [corner(0, 0, 0), corner(1, 0, 0), corner(1, 1, 0), corner(0, 1, 0), corner(0, 0, 1), corner(1, 0, 1), corner(1, 1, 1), corner(0, 1, 1)];
}
const hls = (r: number, g: number, b: number): [number, number, number] => {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const [hi, lo] = [Math.max(x, y, z), Math.min(x, y, z)];
  const l = (hi + lo) / 2;
  if (hi === lo) return [0, l, 0];
  const d = hi - lo;
  const s = l > 0.5 ? d / (2 - hi - lo) : d / (hi + lo);
  const h = hi === x ? (y - z) / d + (y < z ? 6 : 0) : hi === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h / 6, l, s];
};
const rgb = (h: number, l: number, s: number): number => {
  const hue = (p: number, q: number, t: number): number => {
    const u = ((t % 1) + 1) % 1;
    return u < 1 / 6 ? p + (q - p) * 6 * u : u < 1 / 2 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const part = (t: number) => Math.round((s === 0 ? l : hue(p, q, t)) * 255);
  return part(h + 1 / 3) + part(h) * 256 + part(h - 1 / 3) * 65536;
};

const V = group('Points and vectors');
const PL = group('Planes');
const L = group('Lines');
const X = group('Transformations');
const M = group('Numbers');
const U = group('Utilities');

export const MATHS_METHODS: readonly Method[] = [
  // ------------------------------------------------------- points and vectors
  V.m('PointAdd', 'point1, point2', 'The sum of two points (or a point moved by a vector).', (c, a) => out(add(P(c, a[0]), P(c, a[1])))),
  V.m('PointSubtract', 'point1, point2', 'The first point less the second.', (c, a) => out(sub(P(c, a[0]), P(c, a[1])))),
  V.m('PointScale', 'point, scale', 'The point with each of its numbers multiplied.', (c, a) => out(scale(P(c, a[0]), c.num(a[1], 'The scale')))),
  V.m('PointDivide', 'point, divide', 'The point with each of its numbers divided.', (c, a) => {
    const d = c.num(a[1], 'The divisor');
    if (d === 0) throw NONE;
    return out(scale(P(c, a[0]), 1 / d));
  }),
  V.m('PointCompare', 'point1, point2 [, tolerance]', 'True when two points are the same, within the tolerance.', (c, a) => dist(P(c, a[0]), P(c, a[1])) <= c.num(a[2], 'The tolerance', 1e-12)),
  V.m('PointTransform', 'point, xform', 'The point after a transformation.', (c, a) => out(applyMatrix(c.xform(a[1]), P(c, a[0])))),
  V.m('PointArrayTransform', 'points, xform', 'The points after a transformation.', (c, a) => {
    const m = c.xform(a[1]);
    return c.pts(a[0]).map((p) => out(applyMatrix(m, p)));
  }),
  V.m('PointArrayClosestPoint', 'points, test_point', 'Which of the points is nearest the test point: its place in the array.', (c, a) => {
    const t = P(c, a[1], 'The test point');
    const pts = c.pts(a[0]);
    let best = 0;
    pts.forEach((p, i) => {
      if (dist(p, t) < dist(pts[best] as Vec3, t)) best = i;
    });
    return best;
  }),
  V.m('PointsAreCoplanar', 'points [, tolerance]', 'True when the points lie in one plane.', (c, a) => {
    const pts = c.pts(a[0], 'The points', 3);
    const pl = fitPlane(pts);
    if (!pl) return true;
    const tol = c.num(a[1], 'The tolerance', 1e-9);
    return pts.every((p) => Math.abs(dot(sub(p, pl.o), pl.z)) <= tol);
  }),
  V.m('PointArrayBoundingBox', 'points [, plane [, in_world_coords]]', 'The eight corners of the box that holds the points.', (c, a) =>
    boxAround(c.pts(a[0]), c.given(a[1]) ? c.plane(a[1]) : WORLD_XY, c.bool(a[2], true)),
  ),
  V.m('VectorCreate', 'to_point, from_point', 'The vector from one point to another.', (c, a) => out(sub(P(c, a[0]), P(c, a[1])))),
  V.m('VectorAdd', 'vector1, vector2', 'The sum of two vectors.', (c, a) => out(add(P(c, a[0]), P(c, a[1])))),
  V.m('VectorSubtract', 'vector1, vector2', 'The first vector less the second.', (c, a) => out(sub(P(c, a[0]), P(c, a[1])))),
  V.m('VectorScale', 'vector, scale', 'The vector made longer or shorter.', (c, a) => out(scale(P(c, a[0]), c.num(a[1], 'The scale')))),
  V.m('VectorDivide', 'vector, divide', 'The vector with each of its numbers divided.', (c, a) => {
    const d = c.num(a[1], 'The divisor');
    if (d === 0) throw NONE;
    return out(scale(P(c, a[0]), 1 / d));
  }),
  V.m('VectorLength', 'vector', 'How long the vector is.', (c, a) => len(P(c, a[0]))),
  V.m('VectorUnitize', 'vector', 'The vector at length 1; Null for one of no length.', (c, a) => {
    const v = P(c, a[0]);
    if (tiny(v)) throw NONE;
    return out(unit(v));
  }),
  V.m('VectorReverse', 'vector', 'The vector turned to point the other way.', (c, a) => out(scale(P(c, a[0]), -1))),
  V.m('VectorDotProduct', 'vector1, vector2', 'The dot product of two vectors.', (c, a) => dot(P(c, a[0]), P(c, a[1]))),
  V.m('VectorMultiply', 'vector1, vector2', 'The dot product of two vectors (as VectorDotProduct).', (c, a) => dot(P(c, a[0]), P(c, a[1]))),
  V.m('VectorCrossProduct', 'vector1, vector2', 'The cross product of two vectors: square to both.', (c, a) => out(cross(P(c, a[0]), P(c, a[1])))),
  V.m('VectorAngle', 'vector1, vector2', 'The angle between two vectors, in degrees.', (c, a) => {
    const [x, y] = [P(c, a[0]), P(c, a[1])];
    if (tiny(x) || tiny(y)) throw NONE;
    return between(x, y);
  }),
  V.m('VectorCompare', 'vector1, vector2', '-1, 0 or 1 as the first vector comes before, is the same as or comes after the second (by x, then y, then z).', (c, a) => {
    const [x, y] = [P(c, a[0]), P(c, a[1])];
    for (let k = 0; k < 3; k++) if (x[k] !== y[k]) return (x[k] as number) < (y[k] as number) ? -1 : 1;
    return 0;
  }),
  V.m('VectorRotate', 'vector, angle_degrees, axis', 'The vector turned about an axis.', (c, a) => {
    const axis = P(c, a[2], 'The axis');
    if (tiny(axis)) throw NONE;
    return out(direction(rotation([0, 0, 0], axis, rad(c.num(a[1], 'The angle'))), P(c, a[0])));
  }),
  V.m('VectorTransform', 'vector, xform', 'The vector after a transformation (which moves no vector: only turns and scales it).', (c, a) => out(direction(c.xform(a[1]), P(c, a[0])))),
  V.m('IsVectorParallelTo', 'vector1, vector2', '1 when two vectors run the same way, -1 when they run opposite ways, 0 otherwise.', (c, a) => {
    const [x, y] = [P(c, a[0]), P(c, a[1])];
    if (tiny(x) || tiny(y)) return 0;
    const d = dot(unit(x), unit(y));
    return d > 1 - 1e-12 ? 1 : d < -1 + 1e-12 ? -1 : 0;
  }),
  V.m('IsVectorPerpendicularTo', 'vector1, vector2', 'True when two vectors are square to one another.', (c, a) => {
    const [x, y] = [P(c, a[0]), P(c, a[1])];
    return !tiny(x) && !tiny(y) && Math.abs(dot(unit(x), unit(y))) < 1e-9;
  }),
  V.m('IsVectorTiny', 'vector', 'True for a vector too short to give a direction.', (c, a) => len(P(c, a[0])) < 1e-12),
  V.m('IsVectorZero', 'vector', 'True for the vector 0, 0, 0.', (c, a) => P(c, a[0]).every((x) => x === 0)),

  // ------------------------------------------------------------------ planes
  PL.m('WorldXYPlane', '', 'The world’s plane of x and y.', (c) => c.planeOut(WORLD_XY)),
  PL.m('WorldYZPlane', '', 'The world’s plane of y and z.', (c) => c.planeOut(WORLD_YZ)),
  PL.m('WorldZXPlane', '', 'The world’s plane of z and x.', (c) => c.planeOut(zx)),
  PL.m('PlaneFromFrame', 'origin, x_axis, y_axis', 'A plane from an origin and two axes.', (c, a) => c.planeOut(c.plane([a[0], a[1], a[2]]))),
  PL.m('PlaneFromNormal', 'origin, normal [, xaxis]', 'A plane through a point, square to a direction.', (c, a) => {
    const [o, n] = [P(c, a[0], 'The origin'), P(c, a[1], 'The normal')];
    if (tiny(n)) throw NONE;
    if (!c.given(a[2])) return c.planeOut(planeFromNormal(o, n));
    // The x axis asked for, laid flat in the plane.
    const x = P(c, a[2], 'The x axis');
    const flat = sub(x, scale(unit(n), dot(x, unit(n))));
    if (tiny(flat)) throw NONE;
    return c.planeOut(planeFrom(o, flat, cross(n, flat)));
  }),
  PL.m('PlaneFromPoints', 'origin, x, y', 'A plane through three points: the origin, one on its x axis, one on the side of its y axis.', (c, a) => {
    const [o, x, y] = [P(c, a[0], 'The origin'), P(c, a[1]), P(c, a[2])];
    if (tiny(cross(sub(x, o), sub(y, o)))) throw NONE;
    return c.planeOut(planeFrom(o, sub(x, o), sub(y, o)));
  }),
  PL.m('PlaneFitFromPoints', 'points', 'The plane that lies best through the points.', (c, a) => {
    const pl = fitPlane(c.pts(a[0], 'The points', 3));
    if (!pl) throw NONE;
    return c.planeOut(pl);
  }),
  PL.m('MovePlane', 'plane, origin', 'The plane with its origin moved.', (c, a) => c.planeOut({ ...c.plane(a[0]), o: P(c, a[1], 'The origin') })),
  PL.m('RotatePlane', 'plane, angle_degrees, axis', 'The plane turned about an axis through its origin.', (c, a) => {
    const pl = c.plane(a[0]);
    return c.planeOut(transformPlane(pl, rotation(pl.o, P(c, a[2], 'The axis'), rad(c.num(a[1], 'The angle')))));
  }),
  PL.m('PlaneTransform', 'plane, xform', 'The plane after a transformation.', (c, a) => c.planeOut(transformPlane(c.plane(a[0]), c.xform(a[1])))),
  PL.m('PlaneClosestPoint', 'plane, point [, return_point]', 'The point of the plane nearest a point; or, with False, its two numbers in the plane.', (c, a) => {
    const pl = c.plane(a[0]);
    const q = toPlane(pl, P(c, a[1]));
    return c.bool(a[2], true) ? out(fromPlane(pl, [q[0], q[1], 0])) : [q[0], q[1]];
  }),
  PL.m('DistanceToPlane', 'plane, point', 'How far a point is from the plane: below it, less than 0.', (c, a) => toPlane(c.plane(a[0]), P(c, a[1]))[2]),
  PL.m('EvaluatePlane', 'plane, parameter', 'The point of the plane at two numbers along its axes.', (c, a) => {
    if (!isArr(a[1]) || a[1].length < 2) throw new Error('The parameter is an array of two numbers, as Array(u, v).');
    return out(fromPlane(c.plane(a[0]), [c.num(a[1][0], 'u'), c.num(a[1][1], 'v'), 0]));
  }),
  PL.m('PlaneEquation', 'plane', 'The four numbers A, B, C, D of the plane’s equation Ax + By + Cz + D = 0.', (c, a) => {
    const pl = c.plane(a[0]);
    return [pl.z[0], pl.z[1], pl.z[2], -dot(pl.z, pl.o)];
  }),
  PL.m('IntersectPlanes', 'plane1, plane2, plane3', 'The point where three planes meet.', (c, a) => {
    const [p, q, r] = [c.plane(a[0]), c.plane(a[1]), c.plane(a[2])];
    const d = dot(p.z, cross(q.z, r.z));
    if (Math.abs(d) < 1e-12) throw NONE;
    const sum = add(add(scale(cross(q.z, r.z), dot(p.z, p.o)), scale(cross(r.z, p.z), dot(q.z, q.o))), scale(cross(p.z, q.z), dot(r.z, r.o)));
    return out(scale(sum, 1 / d));
  }),
  PL.m('PlanePlaneIntersection', 'plane1, plane2', 'The line where two planes meet, as two points of it.', (c, a) => {
    const [p, q] = [c.plane(a[0]), c.plane(a[1])];
    const along2 = cross(p.z, q.z);
    if (tiny(along2)) throw NONE;
    // The point of the line nearest the first plane's origin: where a third plane, square to the line, cuts it.
    const d = dot(p.z, cross(q.z, along2));
    const at = scale(add(add(scale(cross(q.z, along2), dot(p.z, p.o)), scale(cross(along2, p.z), dot(q.z, q.o))), scale(cross(p.z, q.z), dot(along2, p.o))), 1 / d);
    return [out(at), out(add(at, unit(along2)))];
  }),
  PL.m('PlaneSphereIntersection', 'plane, sphere_plane, sphere_radius', 'Where a plane cuts a sphere: (0, point) where it only touches, (1, plane of the circle, radius) where it cuts.', (c, a) => {
    const pl = c.plane(a[0]);
    const centre = c.plane(a[1], 'The plane of the sphere').o;
    const r = c.num(a[2], 'The radius');
    const h = dot(sub(centre, pl.o), pl.z);
    if (Math.abs(h) > r + 1e-12) throw NONE;
    const foot = sub(centre, scale(pl.z, h));
    if (Math.abs(Math.abs(h) - r) < 1e-12) return [0, out(foot)];
    return [1, c.planeOut({ ...pl, o: foot }), Math.sqrt(r * r - h * h)];
  }),

  // ------------------------------------------------------------------- lines
  L.m('LineClosestPoint', 'line, testpoint', 'The point of the line (run on without end) nearest a point.', (c, a) => {
    const [s, e] = lineOf(c, a[0]);
    return out(add(s, scale(sub(e, s), along(s, e, P(c, a[1])))));
  }),
  L.m('LineLineIntersection', 'lineA, lineB', 'Where two lines (run on without end) come nearest: the point on each; Null for lines that run the same way.', (c, a) => {
    const [[p, p2], [q, q2]] = [lineOf(c, a[0], 'The first line'), lineOf(c, a[1], 'The second line')];
    const [u, v, w] = [sub(p2, p), sub(q2, q), sub(p, q)];
    const [A, B, C, D, E] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
    const den = A * C - B * B;
    if (Math.abs(den) < 1e-12 * Math.max(1, A * C)) throw NONE;
    const [s, t] = [(B * E - C * D) / den, (A * E - B * D) / den];
    return [out(add(p, scale(u, s))), out(add(q, scale(v, t)))];
  }),
  L.m('LinePlaneIntersection', 'line, plane', 'Where a line (run on without end) meets a plane.', (c, a) => {
    const [s, e] = lineOf(c, a[0]);
    const pl = c.plane(a[1]);
    const d = dot(sub(e, s), pl.z);
    if (Math.abs(d) < 1e-12) throw NONE;
    return out(add(s, scale(sub(e, s), dot(sub(pl.o, s), pl.z) / d)));
  }),
  L.m('LineSphereIntersection', 'line, sphere_center, sphere_radius', 'The points where a line (run on without end) meets a sphere: none, one or two.', (c, a) => {
    const [s, e] = lineOf(c, a[0]);
    const centre = P(c, a[1], 'The centre');
    const r = c.num(a[2], 'The radius');
    const d = unit(sub(e, s));
    const foot = add(s, scale(d, dot(sub(centre, s), d)));
    const h = dist(foot, centre);
    if (h > r + 1e-12) return [];
    if (Math.abs(h - r) < 1e-12) return [out(foot)];
    const k = Math.sqrt(r * r - h * h);
    return [out(sub(foot, scale(d, k))), out(add(foot, scale(d, k)))];
  }),
  L.m(
    'LineCylinderIntersection',
    'line, cylinder_plane, cylinder_height, cylinder_radius',
    'The points where a line (run on without end) meets the wall of a cylinder standing on a plane.',
    (c, a) => {
      const [s, e] = lineOf(c, a[0]);
      const pl = c.plane(a[1], 'The plane of the cylinder');
      const [h, r] = [c.num(a[2], 'The height'), c.num(a[3], 'The radius')];
      const [p, d] = [toPlane(pl, s), sub(toPlane(pl, e), toPlane(pl, s))];
      const [A, B, C] = [d[0] * d[0] + d[1] * d[1], 2 * (p[0] * d[0] + p[1] * d[1]), p[0] * p[0] + p[1] * p[1] - r * r];
      if (A < 1e-24) return [];
      const disc = B * B - 4 * A * C;
      if (disc < 0) return [];
      const ts = disc < 1e-18 ? [-B / (2 * A)] : [(-B - Math.sqrt(disc)) / (2 * A), (-B + Math.sqrt(disc)) / (2 * A)];
      return ts
        .map((t) => add(p, scale(d, t)))
        .filter((q) => q[2] >= Math.min(0, h) - 1e-9 && q[2] <= Math.max(0, h) + 1e-9)
        .map((q) => out(fromPlane(pl, q)));
    },
  ),
  L.m('LineMinDistanceTo', 'line, point_or_line', 'The least distance from a line (between its ends) to a point or another line.', (c, a) => lineDistances(c, a)[0]),
  L.m('LineMaxDistanceTo', 'line, point_or_line', 'The greatest distance from a line (between its ends) to a point or another line.', (c, a) => lineDistances(c, a)[1]),
  L.m(
    'LineIsFartherThan',
    'line, distance, point_or_line',
    'True when a line is farther than a distance from a point or another line.',
    (c, a) => (lineDistances(c, [a[0], a[2]])[0] as number) > c.num(a[1], 'The distance'),
  ),
  L.m('LinePlane', 'line', 'A plane that holds the line, with its origin at the line’s start and its x axis along it.', (c, a) => {
    const [s, e] = lineOf(c, a[0]);
    if (tiny(sub(e, s))) throw NONE;
    const x = unit(sub(e, s));
    const helper: Vec3 = Math.abs(x[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    return c.planeOut(planeFrom(s, x, cross(cross(x, helper), x)));
  }),
  L.m('LineTransform', 'line, xform', 'The line after a transformation.', (c, a) => {
    const m = c.xform(a[1]);
    return lineOf(c, a[0]).map((p) => out(applyMatrix(m, p)));
  }),

  // --------------------------------------------------------- transformations
  X.m('XformIdentity', '', 'The transformation that changes nothing.', (c) => c.xformOut(IDENTITY)),
  X.m('XformZero', '', 'The transformation of all zeros.', (c) => c.xformOut(new Array<number>(16).fill(0))),
  X.m('XformDiagonal', 'diagonal_value', 'A transformation with one number down its diagonal.', (c, a) => {
    const d = c.num(a[0], 'The value');
    return c.xformOut([d, 0, 0, 0, 0, d, 0, 0, 0, 0, d, 0, 0, 0, 0, d]);
  }),
  X.m('XformTranslation', 'vector', 'The transformation that moves by a vector.', (c, a) => c.xformOut(translation(P(c, a[0], 'The vector')))),
  X.m('XformScale', 'scale [, point]', 'The transformation that scales, evenly or by three numbers, about a point (the origin without one).', (c, a) => {
    const at = c.given(a[1]) ? P(c, a[1]) : ([0, 0, 0] as Vec3);
    if (isArr(a[0])) {
      const k = P(c, a[0], 'The scale');
      return c.xformOut(scaling(at, k[0], k[1], k[2]));
    }
    return c.xformOut(scaling(at, c.num(a[0], 'The scale')));
  }),
  X.m('XformRotation', 'angle_degrees, axis, center_point', 'The transformation that turns by an angle about an axis through a point.', (c, a) =>
    c.xformOut(rotation(P(c, a[2], 'The centre'), P(c, a[1], 'The axis'), rad(c.num(a[0], 'The angle')))),
  ),
  X.m('XformRotation1', 'initial_plane, final_plane', 'The transformation that carries one plane onto another.', (c, a) => c.xformOut(planeToPlane(c.plane(a[0]), c.plane(a[1])))),
  X.m('XformRotation2', 'angle_degrees, rotation_axis, center_point', 'The transformation that turns by an angle about an axis through a point.', (c, a) =>
    c.xformOut(rotation(P(c, a[2], 'The centre'), P(c, a[1], 'The axis'), rad(c.num(a[0], 'The angle')))),
  ),
  X.m('XformRotation3', 'start_direction, end_direction, center_point', 'The transformation that turns one direction onto another, about a point.', (c, a) => {
    const [s, e] = [unit(P(c, a[0])), unit(P(c, a[1]))];
    const axis = cross(s, e);
    if (tiny(axis)) return c.xformOut(dot(s, e) > 0 ? IDENTITY : rotation(P(c, a[2]), Math.abs(s[2]) < 0.9 ? cross(s, [0, 0, 1]) : cross(s, [1, 0, 0]), Math.PI));
    return c.xformOut(rotation(P(c, a[2], 'The centre'), axis, Math.acos(Math.max(-1, Math.min(1, dot(s, e))))));
  }),
  X.m('XformRotation4', 'x0, y0, z0, x1, y1, z1', 'The transformation that turns one set of three axes onto another.', (c, a) =>
    c.xformOut(planeToPlane({ o: [0, 0, 0], x: P(c, a[0]), y: P(c, a[1]), z: P(c, a[2]) }, { o: [0, 0, 0], x: P(c, a[3]), y: P(c, a[4]), z: P(c, a[5]) })),
  ),
  X.m('XformMirror', 'mirror_plane_point, mirror_plane_normal', 'The transformation that mirrors in a plane.', (c, a) => c.xformOut(mirror(P(c, a[0]), P(c, a[1], 'The normal')))),
  X.m('XformShear', 'plane, x, y, z', 'The transformation that carries the plane’s three axes onto three vectors.', (c, a) => {
    const pl = c.plane(a[0]);
    const to: Matrix = planeMatrix({ o: pl.o, x: P(c, a[1]), y: P(c, a[2]), z: P(c, a[3]) });
    const back = invert(planeMatrix(pl));
    if (!back) throw NONE;
    return c.xformOut(multiply(to, back));
  }),
  X.m('XformPlanarProjection', 'plane', 'The transformation that drops everything square onto a plane.', (c, a) => {
    const pl = c.plane(a[0]);
    const flat: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    const back = invert(planeMatrix(pl));
    if (!back) throw NONE;
    return c.xformOut(multiply(planeMatrix(pl), multiply(flat, back)));
  }),
  X.m('XformChangeBasis', 'initial_plane, final_plane', 'The transformation that gives, for a point told in one plane’s numbers, its numbers in another’s.', (c, a) => {
    const back = invert(planeMatrix(c.plane(a[1])));
    if (!back) throw NONE;
    return c.xformOut(multiply(back, planeMatrix(c.plane(a[0]))));
  }),
  X.m('XformChangeBasis2', 'x0, y0, z0, x1, y1, z1', 'As XformChangeBasis, between two sets of three axes.', (c, a) => {
    const back = invert(planeMatrix({ o: [0, 0, 0], x: P(c, a[3]), y: P(c, a[4]), z: P(c, a[5]) }));
    if (!back) throw NONE;
    return c.xformOut(multiply(back, planeMatrix({ o: [0, 0, 0], x: P(c, a[0]), y: P(c, a[1]), z: P(c, a[2]) })));
  }),
  X.m('XformMultiply', 'xform1, xform2', 'Two transformations as one: the second is done first.', (c, a) => c.xformOut(multiply(c.xform(a[0]), c.xform(a[1])))),
  X.m('XformInverse', 'xform', 'The transformation that undoes one; Null for one that cannot be undone.', (c, a) => {
    const back = invert(c.xform(a[0]));
    if (!back) throw NONE;
    return c.xformOut(back);
  }),
  X.m('XformDeterminant', 'xform', 'The determinant of a transformation: 0 for one that cannot be undone.', (c, a) => det4(c.xform(a[0]))),
  X.m('XformCompare', 'xform1, xform2', '-1, 0 or 1 as the first transformation comes before, is the same as or comes after the second.', (c, a) => {
    const [x, y] = [c.xform(a[0]), c.xform(a[1])];
    for (let k = 0; k < 16; k++) if (x[k] !== y[k]) return (x[k] as number) < (y[k] as number) ? -1 : 1;
    return 0;
  }),
  X.m('IsXformIdentity', 'xform', 'True for the transformation that changes nothing.', (c, a) => c.xform(a[0]).every((v, i) => Math.abs(v - (IDENTITY[i] as number)) < 1e-12)),
  X.m('IsXformZero', 'xform', 'True for the transformation of all zeros.', (c, a) => c.xform(a[0]).every((v) => v === 0)),
  X.m('IsXformSimilarity', 'xform', 'True for a transformation that keeps shapes: it moves, turns, mirrors and scales evenly.', (c, a) => {
    const m = c.xform(a[0]);
    const cols = [0, 1, 2].map((k): Vec3 => [m[k] as number, m[4 + k] as number, m[8 + k] as number]);
    const l = cols.map(len);
    if ((l[0] as number) < 1e-12) return false;
    const even = l.every((v) => Math.abs(v - (l[0] as number)) < 1e-9 * (l[0] as number));
    const square = Math.abs(dot(cols[0] as Vec3, cols[1] as Vec3)) + Math.abs(dot(cols[0] as Vec3, cols[2] as Vec3)) + Math.abs(dot(cols[1] as Vec3, cols[2] as Vec3)) < 1e-9 * (l[0] as number) ** 2;
    return even && square && [m[12], m[13], m[14]].every((v) => v === 0);
  }),
  X.m('XformCPlaneToWorld', 'point, plane', 'A point told in a plane’s numbers, as the world sees it.', (c, a) => out(fromPlane(c.plane(a[1]), P(c, a[0])))),
  X.m('XformWorldToCPlane', 'point, plane', 'A point of the world, told in a plane’s numbers.', (c, a) => out(toPlane(c.plane(a[1]), P(c, a[0])))),
  X.m('XformWorldToScreen', 'point [, view [, screen_coordinates]]', 'Where a point of the model falls in the view worked in, in pixels from its top left; Null without a window.', (c, a) => {
    const at = c.ui.screenOf(P(c, a[0]));
    if (!at) throw NONE;
    return [at[0], at[1]];
  }),

  // ----------------------------------------------------------------- numbers
  M.m('Pi', '', 'The number π.', () => Math.PI),
  M.m('ToRadians', 'degrees', 'An angle in degrees, in radians.', (c, a) => rad(c.num(a[0], 'The angle'))),
  M.m('ToDegrees', 'radians', 'An angle in radians, in degrees.', (c, a) => deg(c.num(a[0], 'The angle'))),
  M.m('ACos', 'number', 'The angle whose cosine is a number, in radians.', (c, a) => one(c, a, Math.acos, (x) => x >= -1 && x <= 1)),
  M.m('ASin', 'number', 'The angle whose sine is a number, in radians.', (c, a) => one(c, a, Math.asin, (x) => x >= -1 && x <= 1)),
  M.m('ATan2', 'y, x', 'The angle of the point x, y from the x axis, in radians.', (c, a) => Math.atan2(c.num(a[0], 'y'), c.num(a[1], 'x'))),
  M.m('ACosH', 'number', 'The inverse hyperbolic cosine.', (c, a) => one(c, a, Math.acosh, (x) => x >= 1)),
  M.m('ASinH', 'number', 'The inverse hyperbolic sine.', (c, a) => one(c, a, Math.asinh)),
  M.m('ATanH', 'number', 'The inverse hyperbolic tangent.', (c, a) => one(c, a, Math.atanh, (x) => x > -1 && x < 1)),
  M.m('CosH', 'number', 'The hyperbolic cosine.', (c, a) => one(c, a, Math.cosh)),
  M.m('SinH', 'number', 'The hyperbolic sine.', (c, a) => one(c, a, Math.sinh)),
  M.m('TanH', 'number', 'The hyperbolic tangent.', (c, a) => one(c, a, Math.tanh)),
  M.m('Ceil', 'number', 'The least whole number not below a number.', (c, a) => one(c, a, Math.ceil)),
  M.m('Floor', 'number', 'The greatest whole number not above a number.', (c, a) => one(c, a, Math.floor)),
  M.m('Log10', 'number', 'The logarithm to base 10.', (c, a) => one(c, a, Math.log10, (x) => x > 0)),
  M.m('Hypot', 'x, y', 'The long side of a right triangle with the short sides x and y.', (c, a) => Math.hypot(c.num(a[0], 'x'), c.num(a[1], 'y'))),
  M.m('Max', 'numbers', 'The greatest of an array of numbers.', (c, a) => Math.max(...some(c, a[0]))),
  M.m('Min', 'numbers', 'The least of an array of numbers.', (c, a) => Math.min(...some(c, a[0]))),
  M.m('Sum', 'numbers', 'The sum of an array of numbers.', (c, a) => numbers(c, a[0], 'The numbers').reduce((x, y) => x + y, 0)),
  M.m('Mean', 'numbers', 'The mean of an array of numbers.', (c, a) => some(c, a[0]).reduce((x, y) => x + y, 0) / some(c, a[0]).length),
  M.m('Median', 'numbers', 'The middle one of an array of numbers.', (c, a) => {
    const s = some(c, a[0]).sort((x, y) => x - y);
    return s.length % 2 ? s[(s.length - 1) / 2] : ((s[s.length / 2 - 1] as number) + (s[s.length / 2] as number)) / 2;
  }),

  // --------------------------------------------------------------- utilities
  U.m('Distance', 'point1, point2', 'The distance between two points; given an array of points as the second, the distance to each.', (c, a) => {
    const from = P(c, a[0], 'The first point');
    if (isArr(a[1]) && isArr(a[1][0])) return c.pts(a[1]).map((p) => dist(from, p));
    return dist(from, P(c, a[1], 'The second point'));
  }),
  U.m(
    'Angle',
    'point1, point2 [, plane]',
    'The angle of the line between two points: its angle in the plane from the x axis and its angle of rise, in degrees, and the three differences. The plane may also be True for the world’s, or False for the construction plane.',
    (c, a) => {
      const pl = a[2] === false ? c.ui.cplane() : c.given(a[2]) && a[2] !== true ? c.plane(a[2]) : WORLD_XY;
      const d = sub(toPlane(pl, P(c, a[1], 'The second point')), toPlane(pl, P(c, a[0], 'The first point')));
      if (tiny(d)) throw NONE;
      return [deg(Math.atan2(d[1], d[0])), deg(Math.atan2(d[2], Math.hypot(d[0], d[1]))), d[0], d[1], d[2]];
    },
  ),
  U.m('Angle2', 'line1, line2', 'The angle between two lines, in degrees, and the angle that with it makes a full turn.', (c, a) => {
    const [[p, p2], [q, q2]] = [lineOf(c, a[0], 'The first line'), lineOf(c, a[1], 'The second line')];
    if (tiny(sub(p2, p)) || tiny(sub(q2, q))) throw NONE;
    const inner = between(sub(p2, p), sub(q2, q));
    return [inner, 360 - inner];
  }),
  U.m('Polar', 'point, angle_degrees, distance [, plane]', 'The point at an angle and distance from a point, in the plane.', (c, a) => {
    const pl = c.given(a[3]) ? c.plane(a[3]) : WORLD_XY;
    const [t, d] = [rad(c.num(a[1], 'The angle')), c.num(a[2], 'The distance')];
    return out(add(P(c, a[0]), add(scale(pl.x, d * Math.cos(t)), scale(pl.y, d * Math.sin(t)))));
  }),
  U.m('Str2Pt', 'point', 'A point from its text, "x,y,z".', (c, a) => {
    const parts = c.str(a[0], 'The text').split(',');
    if (parts.length !== 3 || parts.some((p) => p.trim() === '' || Number.isNaN(Number(p)))) throw NONE;
    return parts.map(Number);
  }),
  U.m('Pt2Str', 'point [, precision]', 'A point as text, "x,y,z".', (c, a) => {
    const p = P(c, a[0]);
    const places = c.given(a[1]) ? c.int(a[1], 'The precision') : -1;
    return p.map((x) => (places >= 0 ? x.toFixed(places) : numText(x))).join(',');
  }),
  U.m('SortPoints', 'points [, ascending [, order]]', 'The points in order: by x, then y, then z (or another of the six orders, 0 to 5).', (c, a) => {
    const order = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ][c.int(a[2], 'The order', 0)] ?? [0, 1, 2];
    const sign = c.bool(a[1], true) ? 1 : -1;
    return c
      .pts(a[0])
      .sort((p, q) => {
        for (const k of order) if (p[k] !== q[k]) return sign * ((p[k] as number) - (q[k] as number));
        return 0;
      })
      .map(out);
  }),
  U.m('SortPointList', 'points [, tolerance]', 'The points put in the order of a walk: each followed by the nearest one not yet taken.', (c, a) => {
    const left = c.pts(a[0]);
    const walk: Vec3[] = [];
    let at = left.shift();
    while (at) {
      walk.push(at);
      const here: Vec3 = at;
      let best = -1;
      left.forEach((p, i) => {
        if (best < 0 || dist(p, here) < dist(left[best] as Vec3, here)) best = i;
      });
      at = best < 0 ? undefined : left.splice(best, 1)[0];
    }
    return walk.map(out);
  }),
  U.m('CullDuplicatePoints', 'points [, tolerance]', 'The points with those that fall on an earlier one taken out.', (c, a) => {
    const tol = c.within(a[1]);
    const kept: Vec3[] = [];
    for (const p of c.pts(a[0])) if (!kept.some((q) => dist(p, q) <= tol)) kept.push(p);
    return kept.map(out);
  }),
  U.m('CullDuplicateNumbers', 'numbers [, tolerance]', 'The numbers with those equal to an earlier one taken out.', (c, a) => {
    const tol = c.num(a[1], 'The tolerance', 1e-12);
    const kept: number[] = [];
    for (const n of numbers(c, a[0], 'The numbers')) if (!kept.some((k) => Math.abs(k - n) <= tol)) kept.push(n);
    return kept;
  }),
  U.m('CullDuplicateStrings', 'strings [, ignore_case]', 'The texts with those equal to an earlier one taken out.', (c, a) => {
    if (!isArr(a[0])) throw new Error('The texts are not an array.');
    const fold = c.bool(a[1], true);
    const seen = new Set<string>();
    return a[0]
      .map((s) => text(s))
      .filter((s) => {
        const key = fold ? s.toLowerCase() : s;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }),
  U.m('SortNumbers', 'numbers [, ascending]', 'The numbers in order.', (c, a) => {
    const sign = c.bool(a[1], true) ? 1 : -1;
    return numbers(c, a[0], 'The numbers').sort((x, y) => sign * (x - y));
  }),
  U.m('SortStrings', 'strings [, ascending [, ignore_case]]', 'The texts in order.', (c, a) => {
    if (!isArr(a[0])) throw new Error('The texts are not an array.');
    const sign = c.bool(a[1], true) ? 1 : -1;
    const fold = c.bool(a[2], true);
    return a[0].map((s) => text(s)).sort((x, y) => sign * (compare(fold ? x.toLowerCase() : x, fold ? y.toLowerCase() : y) ?? 0));
  }),
  U.m('JoinArrays', 'array1, array2', 'Two arrays as one, the second after the first.', (_c, a) => {
    if (!isArr(a[0]) || !isArr(a[1])) throw new Error('Two arrays are needed.');
    return [...a[0], ...a[1]];
  }),
  U.m('SimplifyArray', 'points', 'An array of points as one flat array of numbers.', (c, a) => c.pts(a[0]).flat()),
  U.m('ColorRedValue', 'rgb', 'The red of a colour, 0 to 255.', (c, a) => c.colourIn(a[0]) & 255),
  U.m('ColorGreenValue', 'rgb', 'The green of a colour, 0 to 255.', (c, a) => (c.colourIn(a[0]) >> 8) & 255),
  U.m('ColorBlueValue', 'rgb', 'The blue of a colour, 0 to 255.', (c, a) => (c.colourIn(a[0]) >> 16) & 255),
  U.m('ColorRGBToHLS', 'rgb', 'A colour as hue, lightness and saturation, each 0 to 1.', (c, a) => {
    const n = c.colourIn(a[0]);
    return hls(n & 255, (n >> 8) & 255, (n >> 16) & 255);
  }),
  U.m('ColorHLSToRGB', 'hls', 'A colour from hue, lightness and saturation, each 0 to 1.', (c, a) => {
    const v = numbers(c, a[0], 'The colour');
    if (v.length < 3) throw new Error('Hue, lightness and saturation are three numbers.');
    return rgb(v[0] as number, v[1] as number, v[2] as number);
  }),
  U.m('ColorAdjustLuma', 'rgb, luma [, scale]', 'A colour made lighter or darker: by thousandths of its lightness, or (with True) of what lightness it has left to gain or lose.', (c, a) => {
    const n = c.colourIn(a[0]);
    const [h, l, s] = hls(n & 255, (n >> 8) & 255, (n >> 16) & 255);
    const by = c.num(a[1], 'The change') / 1000;
    const next = c.bool(a[2], false) ? (by > 0 ? l + (1 - l) * by : l + l * by) : l + by;
    return rgb(h, Math.max(0, Math.min(1, next)), s);
  }),
  U.m('CreatePoint', 'point [, y [, z]]', 'A point from three numbers, or from a point.', (c, a) =>
    isArr(a[0]) || typeof a[0] === 'string' ? out(P(c, a[0])) : [c.num(a[0], 'x'), c.num(a[1], 'y', 0), c.num(a[2], 'z', 0)],
  ),
  U.m('CreateVector', 'vector [, y [, z]]', 'A vector from three numbers, or from a vector.', (c, a) =>
    isArr(a[0]) || typeof a[0] === 'string' ? out(P(c, a[0])) : [c.num(a[0], 'x'), c.num(a[1], 'y', 0), c.num(a[2], 'z', 0)],
  ),
  U.m(
    'CreatePlane',
    'plane_or_origin [, x_axis [, y_axis [, z_axis]]]',
    'A plane from an origin and two axes, or from a plane. The z axis is square to the two, so one given for it is not looked at.',
    (c, a) => c.planeOut(c.given(a[1]) ? c.plane([a[0], a[1], a[2]]) : c.plane(a[0])),
  ),
  U.m('CreateXform', 'xform', 'A transformation from four rows of four numbers.', (c, a) => c.xformOut(c.xform(a[0]))),
  U.m('CreateColor', 'color [, g [, b [, a]]]', 'A colour from red, green and blue, each 0 to 255.', (c, a) => c.colourOut(c.colour(c.given(a[1]) ? [a[0], a[1], a[2]] : a[0]))),
  U.m('CreateInterval', 'interval [, y]', 'A pair of numbers: a stretch from one to the other.', (c, a) =>
    isArr(a[0]) ? [c.num(a[0][0], 'The start'), c.num(a[0][1], 'The end')] : [c.num(a[0], 'The start'), c.num(a[1], 'The end')],
  ),
  U.m('ContextIsRhino', '', 'True: scripts here are run as Rhino runs them.', () => true),
  U.m('ContextIsGrasshopper', '', 'False: a script run by RunScript is not inside a graph.', () => false),
];

function one(c: Ctx, a: unknown[], fn: (x: number) => number, ok: (x: number) => boolean = () => true): number {
  const x = c.num(a[0], 'The number');
  if (!ok(x)) throw NONE;
  return fn(x);
}
function some(c: Ctx, v: unknown): number[] {
  const list = numbers(c, v, 'The numbers');
  if (!list.length) throw NONE;
  return list;
}
/** The least and greatest distance from a line (between its ends) to a point or the ends of another line. */
function lineDistances(c: Ctx, a: unknown[]): [number, number] {
  const [s, e] = lineOf(c, a[0]);
  const toSegment = (p: Vec3): number => dist(p, add(s, scale(sub(e, s), Math.max(0, Math.min(1, along(s, e, p))))));
  const far = (p: Vec3): number => Math.max(dist(p, s), dist(p, e));
  if (isArr(a[1]) && a[1].length === 2 && isArr(a[1][0])) {
    const [q, q2] = lineOf(c, a[1], 'The other line');
    // Between two lines the least distance is found along them, the greatest at their ends.
    const [u, v, w] = [sub(e, s), sub(q2, q), sub(s, q)];
    const [A, B, C, D, E] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
    const den = A * C - B * B;
    const clamp = (t: number) => Math.max(0, Math.min(1, t));
    let least = Math.min(toSegment(q), toSegment(q2), dist(s, add(q, scale(v, clamp(along(q, q2, s))))), dist(e, add(q, scale(v, clamp(along(q, q2, e))))));
    if (den > 1e-12) {
      const [sa, ta] = [(B * E - C * D) / den, (A * E - B * D) / den];
      if (sa >= 0 && sa <= 1 && ta >= 0 && ta <= 1) least = Math.min(least, dist(add(s, scale(u, sa)), add(q, scale(v, ta))));
    }
    return [least, Math.max(far(q), far(q2))];
  }
  const p = c.pt(a[1], 'The point');
  return [toSegment(p), far(p)];
}

export { lineOf, numbers };
