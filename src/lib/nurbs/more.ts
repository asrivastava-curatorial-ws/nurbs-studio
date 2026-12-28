/**
 * More NURBS work for NURBS Studio, beside core.ts: construction planes, ellipses, conics, spirals,
 * extending, blending, matching and tweening curves, offsets, fitting, intersections, and for
 * surfaces curvature, exact lofts, network (Gordon) surfaces, blends, offsets, splitting,
 * extending and unrolling.
 */
import {
  add,
  applyMatrix,
  arc,
  averagedKnots,
  basisFuns,
  chordParams,
  closestParam,
  cross,
  curvature,
  curveDerivs,
  curveDomain,
  curveLength,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  dot,
  elevateDegree,
  findSpan,
  insertKnot,
  interpolate,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  lerp,
  line,
  type Matrix,
  multiply,
  type NurbsCurve,
  type NurbsSurface,
  perpendicular,
  polyline,
  reverseCurve,
  scale,
  solve,
  splitCurve,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  transposeSurface,
  unit,
  type Vec3,
} from './core';
import { ringThrough } from './through';

/* -------------------------------------------------------------- planes -- */

/** A construction plane: an origin and three unit axes at right angles (z = x × y). */
export interface Plane {
  readonly o: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
}

export const WORLD_XY: Plane = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
export const WORLD_XZ: Plane = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] };
export const WORLD_YZ: Plane = { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] };

/** A plane from an origin, an x direction and a hint of where y lies. */
export function planeFrom(o: readonly number[], xDir: readonly number[], yHint: readonly number[]): Plane {
  const x = unit(xDir);
  let z = unit(cross(x, yHint));
  if (length(z) < 1e-12) z = perpendicular(x);
  return { o: [o[0] as number, o[1] as number, o[2] as number], x, y: unit(cross(z, x)), z };
}

/** A plane through a point with a given normal; x is kept as near the world's x (or y) as it can be. */
export function planeFromNormal(o: readonly number[], normal: readonly number[]): Plane {
  const z = unit(normal);
  if (length(z) < 1e-12) return { ...WORLD_XY, o: [o[0] as number, o[1] as number, o[2] as number] };
  const x = perpendicular(z);
  return { o: [o[0] as number, o[1] as number, o[2] as number], x, y: unit(cross(z, x)), z };
}
/** The same, with its x lying level. */
export function levelPlane(o: readonly number[], normal: readonly number[]): Plane {
  const z = unit(normal);
  const side = cross([0, 0, 1], z);
  if (length(side) < 1e-9) return planeFromNormal(o, normal);
  const x = unit(side);
  return { o: [o[0] as number, o[1] as number, o[2] as number], x, y: unit(cross(z, x)), z };
}

export const planeThrough = (a: Vec3, b: Vec3, c: Vec3): Plane => planeFrom(a, sub(b, a), sub(c, a));

/** A world point in a plane's own coordinates. */
export const toPlane = (pl: Plane, p: readonly number[]): Vec3 => {
  const d = sub(p, pl.o);
  return [dot(d, pl.x), dot(d, pl.y), dot(d, pl.z)];
};

/** A point given in a plane's coordinates, in the world. */
export const fromPlane = (pl: Plane, q: readonly number[]): Vec3 => add(pl.o, add(add(scale(pl.x, q[0] as number), scale(pl.y, q[1] as number)), scale(pl.z, (q[2] as number) ?? 0)));

/** The matrix that carries plane coordinates into the world. */
export const planeMatrix = (pl: Plane): Matrix => [pl.x[0], pl.y[0], pl.z[0], pl.o[0], pl.x[1], pl.y[1], pl.z[1], pl.o[1], pl.x[2], pl.y[2], pl.z[2], pl.o[2], 0, 0, 0, 1];

/** The matrix that carries the world into plane coordinates. */
export const planeInverse = (pl: Plane): Matrix => [pl.x[0], pl.x[1], pl.x[2], -dot(pl.x, pl.o), pl.y[0], pl.y[1], pl.y[2], -dot(pl.y, pl.o), pl.z[0], pl.z[1], pl.z[2], -dot(pl.z, pl.o), 0, 0, 0, 1];

/** Moves things lying in one plane so they lie the same way in another (Orient). */
export const planeToPlane = (from: Plane, to: Plane): Matrix => multiply(planeMatrix(to), planeInverse(from));

export const movePlane = (pl: Plane, o: readonly number[]): Plane => ({ ...pl, o: [o[0] as number, o[1] as number, o[2] as number] });

export function transformPlane(pl: Plane, m: Matrix): Plane {
  const o = applyMatrix(m, pl.o);
  return planeFrom(o, sub(applyMatrix(m, add(pl.o, pl.x)), o), sub(applyMatrix(m, add(pl.o, pl.y)), o));
}

/** The inverse of a 4 × 4 matrix (row by row), or null when it has none. */
export function invert(m: Matrix): Matrix | null {
  const a = [0, 1, 2, 3].map((r) => [m[r * 4] as number, m[r * 4 + 1] as number, m[r * 4 + 2] as number, m[r * 4 + 3] as number]);
  try {
    const inv = solve(a, [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ]);
    return inv.flat();
  } catch {
    return null;
  }
}

/** A shear: points move along `direction` in proportion to their height above the plane through `origin`. */
export function shear(origin: readonly number[], normal: readonly number[], direction: readonly number[], amount: number): Matrix {
  const n = unit(normal);
  const d = scale(unit(direction), amount);
  const k = -dot(n, origin);
  return [1 + d[0] * n[0], d[0] * n[1], d[0] * n[2], d[0] * k, d[1] * n[0], 1 + d[1] * n[1], d[1] * n[2], d[1] * k, d[2] * n[0], d[2] * n[1], 1 + d[2] * n[2], d[2] * k, 0, 0, 0, 1];
}

/** Scaling by different amounts along a plane's three axes, about its origin. */
export function scalingIn(pl: Plane, kx: number, ky: number, kz: number): Matrix {
  const s: Matrix = [kx, 0, 0, 0, 0, ky, 0, 0, 0, 0, kz, 0, 0, 0, 0, 1];
  return multiply(planeMatrix(pl), multiply(s, planeInverse(pl)));
}

/** Flattening onto a plane (ProjectToCPlane). */
export const projection = (pl: Plane): Matrix => scalingIn(pl, 1, 1, 0);

/** The plane that lies nearest a set of points (by their covariance), or null for fewer than three apart. */
export function fitPlane(points: readonly Vec3[]): Plane | null {
  if (points.length < 3) return null;
  const c = scale(
    points.reduce<Vec3>((s, p) => add(s, p), [0, 0, 0]),
    1 / points.length,
  );
  // How the points spread about their middle: the plane's normal is the way they spread least.
  let [xx, xy, xz, yy, yz, zz] = [0, 0, 0, 0, 0, 0];
  for (const p of points) {
    const d = sub(p, c);
    xx += d[0] * d[0];
    xy += d[0] * d[1];
    xz += d[0] * d[2];
    yy += d[1] * d[1];
    yz += d[1] * d[2];
    zz += d[2] * d[2];
  }
  // Three guesses at the normal, each sound unless the plane stands edge-on to one axis; the
  // stronger a guess, the more it counts (after Emil Ernerfeldt's plane fit).
  const guesses: [number, Vec3][] = [
    [yy * zz - yz * yz, [yy * zz - yz * yz, xz * yz - xy * zz, xy * yz - xz * yy]],
    [xx * zz - xz * xz, [xz * yz - xy * zz, xx * zz - xz * xz, xy * xz - yz * xx]],
    [xx * yy - xy * xy, [xy * yz - xz * yy, xy * xz - yz * xx, xx * yy - xy * xy]],
  ];
  let n: Vec3 = [0, 0, 0];
  for (const [det, direction] of guesses) {
    const weight = det * det * (dot(n, direction) < 0 ? -1 : 1);
    n = add(n, scale(direction, weight));
  }
  const size = xx + yy + zz;
  if (length(n) < 1e-12 * Math.max(1e-300, size ** 6) || !Number.isFinite(length(n))) return null;
  n = unit(n);
  // Points given in order round a loop turn anticlockwise about the normal (Newell's rule); a cloud has no such order.
  let round: Vec3 = [0, 0, 0];
  for (let i = 0; i < points.length; i++) round = add(round, cross(sub(points[i] as Vec3, c), sub(points[(i + 1) % points.length] as Vec3, c)));
  if (dot(round, n) < 0) n = scale(n, -1);
  return planeFromNormal(c, n);
}

/* --------------------------------------------------------- new curves -- */

export const reparam = (c: NurbsCurve, a = 0, b = 1): NurbsCurve => {
  // (Of one that runs round without an end the outer knots lie beyond its range.)
  const [u0, u1] = curveDomain(c);
  const f = (b - a) / (u1 - u0 || 1);
  return { ...c, knots: c.knots.map((k) => a + (k - u0) * f) };
};
export const unitDomain = (c: NurbsCurve): NurbsCurve => reparam(c, 0, 1);

export const circleIn = (pl: Plane, radius: number, center: readonly number[] = pl.o): NurbsCurve => arc(center, pl.x, pl.y, radius, 0, 2 * Math.PI);
export const arcIn = (pl: Plane, radius: number, a0: number, a1: number, center: readonly number[] = pl.o): NurbsCurve => arc(center, pl.x, pl.y, radius, a0, a1);

/** An ellipse (or part of one) in a plane: a circle stretched, so it is exact. */
export function ellipse(pl: Plane, rx: number, ry: number, a0 = 0, a1 = 2 * Math.PI): NurbsCurve {
  const c = arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 1, a0, a1);
  return { ...c, points: c.points.map((p) => fromPlane(pl, [p[0] * rx, p[1] * ry, 0])) };
}

/** A rectangle in a plane between two of its corners (given in the world), with rounded corners when asked. */
export function rectangleIn(pl: Plane, a: Vec3, b: Vec3, radius = 0): NurbsCurve {
  const p = toPlane(pl, a);
  const q = toPlane(pl, b);
  const [x0, x1] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])];
  const [y0, y1] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
  const at = (x: number, y: number) => fromPlane(pl, [x, y, p[2]]);
  const r = Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2);
  if (r <= 1e-9) return polyline([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)]);
  const corner = (cx: number, cy: number, start: number) => arc(at(cx, cy), pl.x, pl.y, r, start, start + Math.PI / 2);
  const parts = [
    line(at(x0 + r, y0), at(x1 - r, y0)),
    corner(x1 - r, y0 + r, -Math.PI / 2),
    line(at(x1, y0 + r), at(x1, y1 - r)),
    corner(x1 - r, y1 - r, 0),
    line(at(x1 - r, y1), at(x0 + r, y1)),
    corner(x0 + r, y1 - r, Math.PI / 2),
    line(at(x0, y1 - r), at(x0, y0 + r)),
    corner(x0 + r, y0 + r, Math.PI),
  ].filter((c) => curveLength(c) > 1e-9);
  return joinCurves(parts, 1e-6)[0] as NurbsCurve;
}

/** A regular polygon in a plane; `inside` puts the corners on the circle, otherwise the sides touch it. */
export function polygonIn(pl: Plane, center: readonly number[], radius: number, sides: number, towards?: readonly number[], inside = true): NurbsCurve {
  const start = towards ? Math.atan2(dot(sub(towards, center), pl.y), dot(sub(towards, center), pl.x)) : Math.PI / 2;
  const r = inside ? radius : radius / Math.cos(Math.PI / sides);
  const pts: Vec3[] = [];
  for (let i = 0; i <= sides; i++) {
    const a = start + (2 * Math.PI * (i % sides)) / sides + (inside ? 0 : Math.PI / sides);
    pts.push(add(center, add(scale(pl.x, r * Math.cos(a)), scale(pl.y, r * Math.sin(a)))));
  }
  return polyline(pts);
}

/** A star: corners alternately on an outer and an inner circle. */
export function starIn(pl: Plane, center: readonly number[], outer: number, inner: number, points: number): NurbsCurve {
  const pts: Vec3[] = [];
  for (let i = 0; i <= points * 2; i++) {
    const a = Math.PI / 2 + (Math.PI * (i % (points * 2))) / points;
    const r = i % 2 === 0 ? outer : inner;
    pts.push(add(center, add(scale(pl.x, r * Math.cos(a)), scale(pl.y, r * Math.sin(a)))));
  }
  return polyline(pts);
}

/** A helix or spiral about a plane's z axis: radius from r0 to r1 while it rises by `height` over `turns`. */
export function spiral(pl: Plane, r0: number, r1: number, height: number, turns: number, clockwise = false): NurbsCurve {
  const steps = Math.max(12, Math.round(Math.abs(turns) * 24));
  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = 2 * Math.PI * turns * t * (clockwise ? -1 : 1);
    const r = r0 + (r1 - r0) * t;
    pts.push(fromPlane(pl, [r * Math.cos(a), r * Math.sin(a), height * t]));
  }
  return interpolate(pts, 3);
}

/** A conic from a to b whose tangents meet at `apex`; rho 0.5 is a parabola, less an ellipse, more a hyperbola. */
export function conic(a: Vec3, apex: Vec3, b: Vec3, rho = 0.5): NurbsCurve {
  const r = Math.max(0.01, Math.min(0.99, rho));
  return { degree: 2, knots: [0, 0, 0, 1, 1, 1], points: [a, apex, b], weights: [1, r / (1 - r), 1] };
}

/** A parabola by its vertex and focus, running `extent` to either side of the axis. */
export function parabola(vertex: Vec3, focus: Vec3, extent: number, normal: readonly number[] = [0, 0, 1]): NurbsCurve {
  const axis = unit(sub(focus, vertex));
  const f = dist(focus, vertex);
  const side = unit(cross(normal, axis));
  const at = (x: number): Vec3 => add(vertex, add(scale(side, x), scale(axis, (x * x) / (4 * f))));
  // The tangents at ±extent meet on the axis as far behind the vertex as the ends are in front.
  return conic(at(-extent), add(vertex, scale(axis, -(extent * extent) / (4 * f))), at(extent), 0.5);
}

/** A hanging chain from a to b of a given length (gravity along −up). */
export function catenary(a: Vec3, b: Vec3, chain: number, up: readonly number[] = [0, 0, 1]): NurbsCurve {
  const g = unit(up);
  const span = sub(b, a);
  const v = dot(span, g);
  const flat = sub(span, scale(g, v));
  const h = length(flat);
  if (h < 1e-9 || chain <= dist(a, b) * (1 + 1e-9)) return line(a, b);
  // Solve sqrt(L² − v²) = 2a·sinh(h / 2a) for a by bisection on r = h / 2a.
  const target = Math.sqrt(chain * chain - v * v) / h;
  let lo = 1e-6;
  let hi = 1;
  while (Math.sinh(hi) / hi < target) hi *= 2;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (Math.sinh(mid) / mid < target) lo = mid;
    else hi = mid;
  }
  const A = h / (2 * ((lo + hi) / 2));
  const x0 = h / 2 - A * Math.atanh(v / chain);
  const y0 = -A * Math.cosh(-x0 / A);
  const dir = unit(flat);
  const pts: Vec3[] = [];
  for (let i = 0; i <= 32; i++) {
    const x = (h * i) / 32;
    pts.push(add(a, add(scale(dir, x), scale(g, A * Math.cosh((x - x0) / A) + y0))));
  }
  return interpolate(pts, 3);
}

/* ------------------------------------------------ measuring and frames -- */

export const curveStartPoint = (c: NurbsCurve): Vec3 => curvePoint(c, curveDomain(c)[0]);
export const curveEndPoint = (c: NurbsCurve): Vec3 => curvePoint(c, curveDomain(c)[1]);
export const isClosedCurve = (c: NurbsCurve, tol = 1e-6): boolean => dist(curveStartPoint(c), curveEndPoint(c)) <= tol;

/** Points along a curve close enough to stand for it when measuring. */
export function samples(c: NurbsCurve, perSpan = 12): { u: number; p: Vec3 }[] {
  const [a, b] = curveDomain(c);
  const breaks = [...new Set(c.knots)].filter((k) => k >= a && k <= b);
  const out: { u: number; p: Vec3 }[] = [];
  const steps = c.degree === 1 ? 1 : perSpan;
  for (let i = 0; i + 1 < breaks.length; i++)
    for (let k = 0; k < steps; k++) {
      const u = (breaks[i] as number) + (((breaks[i + 1] as number) - (breaks[i] as number)) * k) / steps;
      out.push({ u, p: curvePoint(c, u) });
    }
  out.push({ u: b, p: curvePoint(c, b) });
  return out;
}

/** The plane a curve lies in, or null when it is not flat (or is a straight line). */
export function curvePlane(c: NurbsCurve, tol = 1e-6): Plane | null {
  const pts = samples(c, 8).map((s) => s.p);
  const pl = fitPlane(isClosedCurve(c) ? pts.slice(0, -1) : pts);
  if (!pl) return null;
  const size = Math.max(1e-9, ...pts.map((p) => dist(p, pl.o)));
  return pts.every((p) => Math.abs(toPlane(pl, p)[2]) <= tol * Math.max(1, size)) ? pl : null;
}

/** The parameter at a length along the curve from its start. */
export function paramAtLength(c: NurbsCurve, s: number): number {
  const [a, b] = curveDomain(c);
  if (s <= 0) return a;
  // The stretch between two knots it falls in, by the lengths of those before it.
  const breaks = [a, ...new Set(c.knots.filter((k) => k > a && k < b)), b];
  let before = 0;
  let [lo, hi] = [a, b];
  let whole = 0;
  let found = false;
  for (let i = 0; i + 1 < breaks.length && !found; i++) {
    [lo, hi] = [breaks[i] as number, breaks[i + 1] as number];
    whole = curveLength(c, lo, hi);
    if (before + whole > s) found = true;
    else before += whole;
  }
  if (!found) return b;
  // Newton's steps, held between ends that close in.
  const from = lo;
  let u = lo + (hi - lo) * ((s - before) / whole);
  for (let i = 0; i < 80; i++) {
    const over = before + curveLength(c, from, u) - s;
    if (Math.abs(over) <= 2 * Number.EPSILON * s) return u;
    if (over < 0) lo = u;
    else hi = u;
    const step = u - over / Math.hypot(...(curveDerivs(c, u, 1)[1] as Vec3));
    const to = step > lo && step < hi ? step : (lo + hi) / 2;
    if (to === u) return u;
    u = to;
  }
  return u;
}

/** Parameters every `step` of length along a curve, from its start (the end is left out unless it lands there). */
export function divideByStep(c: NurbsCurve, step: number): number[] {
  const total = curveLength(c);
  const out: number[] = [];
  for (let s = 0; s <= total + 1e-9 && out.length < 100000; s += step) out.push(paramAtLength(c, s));
  return out;
}

/** Parameters of points a straight-line distance apart along a curve. */
export function divideByDistance(c: NurbsCurve, d: number): number[] {
  const [a, b] = curveDomain(c);
  const out = [a];
  let u = a;
  for (let guard = 0; guard < 100000; guard++) {
    const from = curvePoint(c, u);
    if (dist(from, curvePoint(c, b)) < d && curveLength(c, u, b) < d * 1.5) break;
    // March until the chord is long enough, then bisect.
    let lo = u;
    let hi = u;
    const stepU = (b - a) / 512;
    while (hi < b && dist(from, curvePoint(c, hi)) < d) hi = Math.min(b, hi + stepU);
    if (dist(from, curvePoint(c, hi)) < d) break;
    lo = Math.max(u, hi - stepU);
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (dist(from, curvePoint(c, mid)) < d) lo = mid;
      else hi = mid;
    }
    u = (lo + hi) / 2;
    out.push(u);
  }
  return out;
}

/** Tangent, normal and binormal at a parameter (the normal falls back to any perpendicular on straight runs). */
export function curveFrame(c: NurbsCurve, u: number): Plane {
  const t = curveTangent(c, u);
  const k = curvature(c, u);
  const n = length(k) > 1e-12 ? unit(k) : perpendicular(t);
  return { o: curvePoint(c, u), x: t, y: n, z: unit(cross(t, n)) };
}

/** A plane square to the curve at a parameter (z along the tangent), lying as level as it can. */
export function perpFrame(c: NurbsCurve, u: number): Plane {
  return levelPlane(curvePoint(c, u), curveTangent(c, u));
}

/** The part of a curve between two parameters. */
export function subCurve(c: NurbsCurve, u0: number, u1: number): NurbsCurve {
  const [a, b] = curveDomain(c);
  const lo = Math.max(a, Math.min(u0, u1));
  const hi = Math.min(b, Math.max(u0, u1));
  let out = c;
  if (hi < b - 1e-12) out = splitCurve(out, hi)[0];
  if (lo > a + 1e-12) out = splitCurve(out, lo)[1];
  return out;
}

/** A curve cut at parameters into pieces. */
export function shatter(c: NurbsCurve, params: readonly number[]): NurbsCurve[] {
  const [a, b] = curveDomain(c);
  // Two knots of a joined curve may be one place written two ways, a hair apart: one cut is made there, not two.
  const cuts = params
    .filter((u) => u > a + 1e-9 && u < b - 1e-9)
    .sort((x, y) => x - y)
    .filter((u, i, all) => i === 0 || u - (all[i - 1] as number) > 1e-9);
  const out: NurbsCurve[] = [];
  let rest = c;
  for (const u of cuts) {
    const [l, r] = splitCurve(rest, u);
    out.push(l);
    rest = r;
  }
  out.push(rest);
  return out;
}

/** Where a curve's direction breaks: parameters of its kinks. */
export function kinks(c: NurbsCurve, angle = 1e-3): number[] {
  const [a, b] = curveDomain(c);
  const out: number[] = [];
  for (const k of new Set(c.knots)) {
    if (k <= a + 1e-12 || k >= b - 1e-12) continue;
    const mult = c.knots.filter((x) => Math.abs(x - k) < 1e-12).length;
    if (mult < c.degree) continue;
    const e = (b - a) * 1e-7;
    const t0 = unit(sub(curvePoint(c, k), curvePoint(c, k - e)));
    const t1 = unit(sub(curvePoint(c, k + e), curvePoint(c, k)));
    if (Math.acos(Math.max(-1, Math.min(1, dot(t0, t1)))) > angle) out.push(k);
  }
  return out;
}

/**
 * Where a curve was joined from several: at its corners, and where it goes on without one but
 * bends differently from there on (a line that runs into an arc).  A circle, though drawn in
 * quarters, is one.
 */
export function joints(c: NurbsCurve, angle = 1e-3): number[] {
  const [a, b] = curveDomain(c);
  const size = Math.max(1e-12, curveLength(c));
  const out: number[] = [];
  const bend = (t: number): Vec3 => {
    const [, d, e] = curveDerivs(c, t, 2) as [Vec3, Vec3, Vec3];
    const l = length(d);
    return l < 1e-14 ? [0, 0, 0] : scale(cross(d, e ?? [0, 0, 0]), 1 / l ** 3);
  };
  const corners = new Set(kinks(c, angle));
  for (const k of new Set(c.knots)) {
    if (k <= a + 1e-12 || k >= b - 1e-12) continue;
    if (corners.has(k)) out.push(k);
    else if (c.knots.filter((x) => Math.abs(x - k) < 1e-12).length >= c.degree) {
      const e = (b - a) * 1e-6;
      if (dist(bend(k - e), bend(k + e)) * size > 1e-2) out.push(k);
    }
  }
  return out;
}

/** Where to look within a piece, and how much each place counts (Gauss and Legendre's rule of ten): exact for curves of degree 19. */
const GAUSS: readonly (readonly [number, number])[] = [
  [0.1488743389816312, 0.2955242247147529],
  [0.4333953941292472, 0.2692667193099963],
  [0.6794095682990244, 0.219086362515982],
  [0.8650633666889845, 0.1494513491505806],
  [0.9739065285171717, 0.0666713443086881],
];

/** Gauss points over the pieces between knots: parameter and weight. */
function quadrature(knots: readonly number[], a: number, b: number, pieces = 1): [number, number][] {
  const breaks = [a, ...[...new Set(knots)].filter((k) => k > a && k < b), b];
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < breaks.length; i++)
    for (let q = 0; q < pieces; q++) {
      const lo = (breaks[i] as number) + (((breaks[i + 1] as number) - (breaks[i] as number)) * q) / pieces;
      const hi = (breaks[i] as number) + (((breaks[i + 1] as number) - (breaks[i] as number)) * (q + 1)) / pieces;
      const [half, mid] = [(hi - lo) / 2, (lo + hi) / 2];
      for (const [x, w] of GAUSS) out.push([mid - half * x, half * w], [mid + half * x, half * w]);
    }
  return out;
}

/** Area and centroid of a closed flat curve (by Green's theorem, in its own plane). */
export function curveArea(c: NurbsCurve): { area: number; centroid: Vec3; plane: Plane } | null {
  const pl = curvePlane(c, 1e-4);
  if (!pl || !isClosedCurve(c, 1e-4)) return null;
  const [u0, u1] = curveDomain(c);
  let a = 0;
  let mx = 0;
  let my = 0;
  for (const [u, w] of quadrature(c.knots, u0, u1, 2)) {
    const [p, d] = curveDerivs(c, u, 1) as [Vec3, Vec3];
    const q = toPlane(pl, p);
    const dx = dot(d, pl.x);
    const dy = dot(d, pl.y);
    a += ((q[0] * dy - q[1] * dx) / 2) * w;
    mx += ((q[0] * q[0] * dy) / 2) * w;
    my += ((-q[1] * q[1] * dx) / 2) * w;
  }
  if (Math.abs(a) < 1e-14) return null;
  return { area: Math.abs(a), centroid: fromPlane(pl, [mx / a, my / a, 0]), plane: pl };
}

/** Whether a point lies inside a closed flat curve: 2 inside, 1 on it, 0 outside. */
export function containment(c: NurbsCurve, p: Vec3, pl?: Plane): 0 | 1 | 2 {
  const plane = pl ?? curvePlane(c, 1e-4) ?? WORLD_XY;
  const pts = curvePolyline(c, 32).map((q) => toPlane(plane, q));
  const [x, y] = toPlane(plane, p);
  let inside = false;
  // (Round to the first point again: the end of a circle may lie a hair beside its start, and a point between the two.)
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i] as Vec3, pts[(i + 1) % pts.length] as Vec3];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / Math.max(1e-18, dx * dx + dy * dy)));
    if (Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) < 1e-7) return 1;
    if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * dx) inside = !inside;
  }
  return inside ? 2 : 0;
}

/* ------------------------------------------------------ intersections -- */

/** The nearest parameter to a point, starting near u0 (Newton's method, kept inside the curve). */
export function refineClosest(c: NurbsCurve, p: readonly number[], u0: number): number {
  const [a, b] = curveDomain(c);
  let u = Math.max(a, Math.min(b, u0));
  for (let i = 0; i < 30; i++) {
    const [q, d1, d2] = curveDerivs(c, u, 2) as [Vec3, Vec3, Vec3];
    const r = sub(q, p);
    const f = dot(r, d1);
    const g = dot(d1, d1) + dot(r, d2);
    if (Math.abs(g) < 1e-18) break;
    const next = Math.max(a, Math.min(b, u - f / g));
    if (Math.abs(next - u) < 1e-13 * Math.max(1, b - a)) {
      u = next;
      break;
    }
    u = next;
  }
  return u;
}

const segmentClosest = (p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): { s: number; t: number; d: number } => {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;
  if (a > 1e-18 && e > 1e-18) {
    const b = dot(d1, d2);
    const c = dot(d1, r);
    const den = a * e - b * b;
    s = den > 1e-18 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0;
    t = (b * s + f) / e;
    if (t < 0) {
      t = 0;
      s = Math.max(0, Math.min(1, -c / a));
    } else if (t > 1) {
      t = 1;
      s = Math.max(0, Math.min(1, (b - c) / a));
    }
  } else if (a > 1e-18) s = Math.max(0, Math.min(1, -dot(d1, r) / a));
  else if (e > 1e-18) t = Math.max(0, Math.min(1, f / e));
  return { s, t, d: dist(add(p1, scale(d1, s)), add(p2, scale(d2, t))) };
};

/** Where two curves come nearest each other. */
export function curveCurveClosest(a: NurbsCurve, b: NurbsCurve): { ua: number; ub: number; distance: number; pa: Vec3; pb: Vec3 } {
  const sa = samples(a, 8);
  const sb = samples(b, 8);
  let best = { ua: sa[0]?.u ?? 0, ub: sb[0]?.u ?? 0, d: Number.POSITIVE_INFINITY };
  for (let i = 0; i + 1 < sa.length; i++)
    for (let j = 0; j + 1 < sb.length; j++) {
      const [p1, q1, p2, q2] = [sa[i], sa[i + 1], sb[j], sb[j + 1]] as [{ u: number; p: Vec3 }, { u: number; p: Vec3 }, { u: number; p: Vec3 }, { u: number; p: Vec3 }];
      const c = segmentClosest(p1.p, q1.p, p2.p, q2.p);
      if (c.d < best.d) best = { ua: p1.u + (q1.u - p1.u) * c.s, ub: p2.u + (q2.u - p2.u) * c.t, d: c.d };
    }
  let { ua, ub } = best;
  for (let i = 0; i < 40; i++) {
    const nb = refineClosest(b, curvePoint(a, ua), ub);
    const na = refineClosest(a, curvePoint(b, nb), ua);
    const moved = Math.abs(na - ua) + Math.abs(nb - ub);
    ua = na;
    ub = nb;
    if (moved < 1e-13) break;
  }
  const pa = curvePoint(a, ua);
  const pb = curvePoint(b, ub);
  return { ua, ub, distance: dist(pa, pb), pa, pb };
}

/** Where two curves cross (within a tolerance): the point and each curve's parameter there. */
export function curveCurveIntersections(a: NurbsCurve, b: NurbsCurve, tol = 1e-6): { point: Vec3; ua: number; ub: number }[] {
  const sa = samples(a, 10);
  const sb = samples(b, 10);
  const span = Math.max(1e-9, ...sa.map((s) => dist(s.p, sa[0]?.p as Vec3)), ...sb.map((s) => dist(s.p, sb[0]?.p as Vec3)));
  const near = span * 0.02;
  const found: { point: Vec3; ua: number; ub: number }[] = [];
  for (let i = 0; i + 1 < sa.length; i++)
    for (let j = 0; j + 1 < sb.length; j++) {
      const [p1, q1, p2, q2] = [sa[i], sa[i + 1], sb[j], sb[j + 1]] as [{ u: number; p: Vec3 }, { u: number; p: Vec3 }, { u: number; p: Vec3 }, { u: number; p: Vec3 }];
      const c = segmentClosest(p1.p, q1.p, p2.p, q2.p);
      if (c.d > near) continue;
      let ua = p1.u + (q1.u - p1.u) * c.s;
      let ub = p2.u + (q2.u - p2.u) * c.t;
      for (let k = 0; k < 40; k++) {
        const nb = refineClosest(b, curvePoint(a, ua), ub);
        const na = refineClosest(a, curvePoint(b, nb), ua);
        const moved = Math.abs(na - ua) + Math.abs(nb - ub);
        ua = na;
        ub = nb;
        if (moved < 1e-13) break;
      }
      const pa = curvePoint(a, ua);
      const pb = curvePoint(b, ub);
      if (dist(pa, pb) > tol * Math.max(1, span)) continue;
      const point = lerp(pa, pb, 0.5);
      if (!found.some((f) => dist(f.point, point) < 1e-5 * Math.max(1, span))) found.push({ point, ua, ub });
    }
  return found.sort((x, y) => x.ua - y.ua);
}

/** Parameters where a curve passes through a plane. */
export function curvePlaneIntersections(c: NurbsCurve, pl: Plane): number[] {
  const s = samples(c, 12);
  const h = (u: number) => toPlane(pl, curvePoint(c, u))[2];
  const out: number[] = [];
  const push = (u: number) => {
    if (!out.some((x) => Math.abs(x - u) < 1e-9)) out.push(u);
  };
  for (let i = 0; i + 1 < s.length; i++) {
    let [lo, hi] = [s[i]?.u as number, s[i + 1]?.u as number];
    const [a, b] = [h(lo), h(hi)];
    if (Math.abs(a) < 1e-12) push(lo);
    if (a * b >= 0) continue;
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      if (h(lo) * h(mid) <= 0) hi = mid;
      else lo = mid;
    }
    push((lo + hi) / 2);
  }
  const last = s[s.length - 1]?.u as number;
  if (Math.abs(h(last)) < 1e-12) push(last);
  return out;
}

/* -------------------------------------------- changing a curve's shape -- */

/** Curves made alike exactly: the same degree and the same knots, each still its own shape. */
export function alike(curves: readonly NurbsCurve[]): NurbsCurve[] {
  const degree = Math.max(...curves.map((c) => c.degree));
  let cs = curves.map((c) => unitDomain(c.degree < degree ? elevateDegree(c, degree) : c));
  const wanted = new Map<number, number>();
  for (const c of cs) {
    const count = new Map<number, number>();
    for (const k of c.knots.slice(degree + 1, c.knots.length - degree - 1)) {
      const key = [...count.keys()].find((x) => Math.abs(x - k) < 1e-9) ?? k;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    for (const [k, n] of count) {
      const key = [...wanted.keys()].find((x) => Math.abs(x - k) < 1e-9) ?? k;
      wanted.set(key, Math.max(wanted.get(key) ?? 0, n));
    }
  }
  cs = cs.map((c) => {
    let out = c;
    for (const [k, n] of wanted) {
      const has = out.knots.filter((x) => Math.abs(x - k) < 1e-9).length;
      if (has < n) out = insertKnot(out, out.knots.find((x) => Math.abs(x - k) < 1e-9) ?? k, n - has);
    }
    return out;
  });
  const knots = (cs[0] as NurbsCurve).knots;
  return cs.map((c) => ({ ...c, knots }));
}

/** Curves between two curves (Tween): `count` of them, evenly spread. */
export function tweenCurves(a: NurbsCurve, b: NurbsCurve, count: number): NurbsCurve[] {
  const [x, y] = alike([a, b]) as [NurbsCurve, NurbsCurve];
  const out: NurbsCurve[] = [];
  for (let k = 1; k <= count; k++) {
    const t = k / (count + 1);
    out.push({ ...x, points: x.points.map((p, i) => lerp(p, y.points[i] as Vec3, t)), weights: x.weights.map((w, i) => w + ((y.weights[i] as number) - w) * t) });
  }
  return out;
}

/** Curves between two through points between as many places evenly along both. */
export function tweenSampled(a: NurbsCurve, b: NurbsCurve, count: number, places: number): NurbsCurve[] {
  const n = Math.max(2, places);
  const along = (c: NurbsCurve): Vec3[] => {
    const l = curveLength(c);
    return Array.from({ length: n }, (_, i) => curvePoint(c, paramAtLength(c, (l * i) / (n - 1))));
  };
  const [p, q] = [along(a), along(b)];
  return Array.from({ length: count }, (_, k) =>
    interpolate(
      p.map((x, i) => lerp(x, q[i] as Vec3, (k + 1) / (count + 1))),
      Math.min(3, n - 1),
    ),
  );
}

/** The mean of two curves. */
export const meanCurve = (a: NurbsCurve, b: NurbsCurve): NurbsCurve => tweenCurves(a, b, 1)[0] as NurbsCurve;

/** A curve through points nearly: `count` control points fitted by least squares, ends held (A9.6). */
export function approximate(points: readonly Vec3[], degree: number, count: number): NurbsCurve {
  const m = points.length - 1;
  const n = Math.min(count, points.length) - 1;
  const p = Math.min(degree, n);
  if (n >= m) return interpolate(points, p);
  const t = chordParams(points);
  const knots: number[] = new Array(p + 1).fill(0);
  const d = (m + 1) / (n - p + 1);
  for (let j = 1; j <= n - p; j++) {
    const i = Math.floor(j * d);
    const alpha = j * d - i;
    knots.push((1 - alpha) * (t[i - 1] as number) + alpha * (t[i] as number));
  }
  for (let i = 0; i <= p; i++) knots.push(1);
  const N: number[][] = [];
  for (let k = 0; k <= m; k++) {
    const row = new Array<number>(n + 1).fill(0);
    const span = findSpan(n, p, t[k] as number, knots);
    const b = basisFuns(span, t[k] as number, p, knots);
    for (let j = 0; j <= p; j++) row[span - p + j] = b[j] as number;
    N.push(row);
  }
  const first = points[0] as Vec3;
  const last = points[m] as Vec3;
  if (n < 2) return { degree: p, knots, points: [first, last], weights: [1, 1] };
  const A: number[][] = Array.from({ length: n - 1 }, () => new Array<number>(n - 1).fill(0));
  const B: number[][] = Array.from({ length: n - 1 }, () => [0, 0, 0]);
  for (let k = 1; k < m; k++) {
    const row = N[k] as number[];
    const r = sub(sub(points[k] as Vec3, scale(first, row[0] as number)), scale(last, row[n] as number));
    for (let i = 1; i < n; i++) {
      const ni = row[i] as number;
      if (ni === 0) continue;
      for (let j = 1; j < n; j++) (A[i - 1] as number[])[j - 1] = ((A[i - 1] as number[])[j - 1] as number) + ni * (row[j] as number);
      for (let c = 0; c < 3; c++) (B[i - 1] as number[])[c] = ((B[i - 1] as number[])[c] as number) + ni * (r[c] as number);
    }
  }
  const inner = solve(A, B);
  const pts: Vec3[] = [first, ...inner.map((q) => [q[0], q[1], q[2]] as Vec3), last];
  return { degree: p, knots, points: pts, weights: pts.map(() => 1) };
}

/** A curve near points: as few control points as keep it within a tolerance of them. */
export function fitCurve(points: readonly Vec3[], degree = 3, tolerance = 0.01): NurbsCurve {
  const t = chordParams(points);
  let best: NurbsCurve | null = null;
  for (let count = degree + 1; count < points.length; count = Math.ceil(count * 1.5)) {
    try {
      best = approximate(points, degree, count);
    } catch {
      continue;
    }
    const c = best;
    let worst = 0;
    points.forEach((q, k) => {
      worst = Math.max(worst, dist(q, curvePoint(c, refineClosest(c, q, t[k] as number))));
    });
    if (worst <= tolerance) return best;
  }
  return best && points.length > 200 ? best : interpolate(points, Math.min(degree, points.length - 1));
}

/** A polyline with the points left out that lie within a tolerance of the line between their neighbours. */
export function simplifyPolyline(points: readonly Vec3[], tolerance: number): Vec3[] {
  if (points.length < 3) return [...points];
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number];
    const [p, q] = [points[a] as Vec3, points[b] as Vec3];
    const d = sub(q, p);
    const l2 = dot(d, d);
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const r = sub(points[i] as Vec3, p);
      const t = l2 > 0 ? Math.max(0, Math.min(1, dot(r, d) / l2)) : 0;
      const off = dist(points[i] as Vec3, add(p, scale(d, t)));
      if (off > worst) {
        worst = off;
        at = i;
      }
    }
    if (worst > tolerance && at > 0) {
      keep[at] = true;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Points along a curve so that straight pieces between them stay within a tolerance of it. */
export function toPolyline(c: NurbsCurve, tolerance: number): Vec3[] {
  if (c.degree === 1) return c.points.map((p) => [...p] as Vec3);
  return simplifyPolyline(curvePolyline(c, 64), tolerance);
}

/**
 * A curve as a polyline: no side strays further than a tolerance from it, turns by more than an
 * angle or is longer than a greatest length; none is halved below a least length.  0 leaves a limit out.
 */
export function polylineOf(c: NurbsCurve, tolerance: number, angle = 0, least = 0, most = 0): Vec3[] {
  if (!angle && !least && !most) return toPolyline(c, tolerance);
  const [u0, u1] = curveDomain(c);
  const stops = [...new Set([u0, ...[...new Set(c.knots)].filter((k) => k > u0 && k < u1), u1])];
  const at = (u: number) => curvePoint(c, u);
  const out: Vec3[] = [at(u0)];
  const e = (u1 - u0) * 1e-7;
  const part = (a: number, b: number, depth: number): void => {
    const [p, q] = [at(a), at(b)];
    const l = dist(p, q);
    const off = [0.25, 0.5, 0.75].reduce((worst, f) => {
      const m = at(a + (b - a) * f);
      const along = l > 1e-12 ? Math.max(0, Math.min(1, dot(sub(m, p), sub(q, p)) / (l * l))) : 0;
      return Math.max(worst, dist(m, lerp(p, q, along)));
    }, 0);
    const turn = Math.acos(Math.max(-1, Math.min(1, dot(curveTangent(c, a + e), curveTangent(c, b - e)))));
    const wants = off > tolerance || (angle > 0 && turn > angle) || (most > 0 && l > most);
    if (depth < 18 && wants && (least <= 0 || curveLength(c, a, b) >= 2 * least)) {
      part(a, (a + b) / 2, depth + 1);
      part((a + b) / 2, b, depth + 1);
    } else out.push(q);
  };
  stops.slice(1).forEach((b, i) => {
    part(stops[i] as number, b, 0);
  });
  return out;
}
/** Where a curve's bending changes at once, its corners among them. */
export function breaks(c: NurbsCurve): number[] {
  const [a, b] = curveDomain(c);
  const corners = kinks(c);
  const e = (b - a) * 1e-6;
  const jump = [...new Set(c.knots)].filter((k) => {
    if (k <= a + 1e-12 || k >= b - 1e-12 || corners.some((x) => Math.abs(x - k) < 1e-12)) return false;
    if (c.knots.filter((x) => Math.abs(x - k) < 1e-12).length < c.degree - 1) return false;
    const [before, after] = [curvature(c, k - e), curvature(c, k + e)];
    return dist(before, after) > 1e-3 * Math.max(1e-9, length(before), length(after));
  });
  return [...corners, ...jump].sort((p, q) => p - q);
}
/** Curves joined end to start only, none of them turned round. */
export function joinForward(curves: readonly NurbsCurve[], tol = 1e-6): NurbsCurve[] {
  const left = [...curves];
  const chains: NurbsCurve[][] = [];
  while (left.length) {
    const chain = [left.shift() as NurbsCurve];
    for (;;) {
      const [first, last] = [chain[0] as NurbsCurve, chain[chain.length - 1] as NurbsCurve];
      if (chain.length > 1 && dist(curveStartPoint(first), curveEndPoint(last)) <= tol) break;
      const next = left.findIndex((c) => dist(curveStartPoint(c), curveEndPoint(last)) <= tol);
      const before = next < 0 ? left.findIndex((c) => dist(curveEndPoint(c), curveStartPoint(first)) <= tol) : -1;
      if (next >= 0) chain.push(...left.splice(next, 1));
      else if (before >= 0) chain.unshift(...left.splice(before, 1));
      else break;
    }
    chains.push(chain);
  }
  // Pieces already in line are joined as they stand.
  return chains.flatMap((chain) => (chain.length === 1 ? chain : joinCurves(chain, tol)));
}
/** The map that lays everything on a plane along a direction. */
export function obliqueProjection(pl: Plane, along: Vec3): Matrix {
  const k = dot(along, pl.z);
  const row = (i: 0 | 1 | 2) => [0, 1, 2].map((j) => (i === j ? 1 : 0) - ((along[i] as number) * (pl.z[j] as number)) / k).concat(((along[i] as number) * dot(pl.o, pl.z)) / k);
  return [...row(0), ...row(1), ...row(2), 0, 0, 0, 1] as unknown as Matrix;
}

/** A copy of a curve at a distance in a plane; corners of polylines stay sharp. */
export function offsetCurve(c: NurbsCurve, d: number, pl: Plane, cap: 'sharp' | 'round' = 'sharp'): NurbsCurve {
  const closed = isClosedCurve(c);
  const side = (t: Vec3): Vec3 => unit(cross(t, pl.z));
  if (c.degree === 1) {
    const pts = c.points.map((p) => [...p] as Vec3);
    const n = pts.length;
    const dirs: Vec3[] = [];
    for (let i = 0; i + 1 < n; i++) dirs.push(unit(sub(pts[i + 1] as Vec3, pts[i] as Vec3)));
    const out: Vec3[] = [];
    const corner = (i: number, before: Vec3, after: Vec3) => {
      const [n0, n1] = [side(before), side(after)];
      const bis = unit(add(n0, n1));
      const cos = dot(bis, n0);
      // Very sharp corners are cut short, as mitres are.
      if (cap === 'round' || cos < 0.2) out.push(add(pts[i] as Vec3, scale(n0, d)), add(pts[i] as Vec3, scale(n1, d)));
      else out.push(add(pts[i] as Vec3, scale(bis, d / cos)));
    };
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        if (closed) corner(0, dirs[n - 2] as Vec3, dirs[0] as Vec3);
        else out.push(add(pts[0] as Vec3, scale(side(dirs[0] as Vec3), d)));
      } else if (i === n - 1) {
        if (closed) out.push([...(out[0] as Vec3)] as Vec3);
        else out.push(add(pts[i] as Vec3, scale(side(dirs[i - 1] as Vec3), d)));
      } else corner(i, dirs[i - 1] as Vec3, dirs[i] as Vec3);
    }
    return polyline(out);
  }
  // A circle or arc stays one: its control points move out from the centre.
  const s = samples(c, 4);
  const first = s[0]?.p as Vec3;
  const three = [first, s[Math.floor(s.length / 3)]?.p as Vec3, s[Math.floor((2 * s.length) / 3)]?.p as Vec3] as const;
  const round = c.degree === 2 && c.weights.some((w) => Math.abs(w - 1) > 1e-9) ? circleOf(three[0], three[1], three[2]) : null;
  if (round && s.every((x) => Math.abs(dist(x.p, round.center) - round.radius) < 1e-7 * Math.max(1, round.radius))) {
    const out = dot(side(curveTangent(c, curveDomain(c)[0])), sub(first, round.center)) > 0 ? 1 : -1;
    const r = round.radius + out * d;
    if (r <= 1e-9) throw new Error('That distance is more than the radius.');
    const k = r / round.radius;
    return { ...c, points: c.points.map((p) => add(round.center, scale(sub(p, round.center), k))) };
  }
  const pieces = shatter(c, kinks(c));
  const offs = pieces.map((piece) => {
    const us = samples(piece, 16);
    return interpolate(
      us.map(({ u, p }) => add(p, scale(side(curveTangent(piece, u)), d))),
      3,
    );
  });
  if (offs.length === 1) return offs[0] as NurbsCurve;
  // Pieces are met with straight runs where a corner opened a gap.
  const bridged: NurbsCurve[] = [];
  offs.forEach((o, i) => {
    bridged.push(o);
    const next = offs[(i + 1) % offs.length] as NurbsCurve;
    if ((i + 1 < offs.length || closed) && dist(curveEndPoint(o), curveStartPoint(next)) > 1e-7) bridged.push(line(curveEndPoint(o), curveStartPoint(next)));
  });
  return joinCurves(bridged, 1e-6)[0] as NurbsCurve;
}

function circleOf(a: Vec3, b: Vec3, c: Vec3): { center: Vec3; radius: number } | null {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const n = cross(ab, ac);
  const n2 = dot(n, n);
  if (n2 < 1e-18) return null;
  const center = add(a, scale(add(scale(cross(n, ab), dot(ac, ac)), scale(cross(ac, n), dot(ab, ab))), 1 / (2 * n2)));
  return { center, radius: dist(center, a) };
}

/** The first part [0, t] of a Bézier given in homogeneous points; t beyond 1 carries the curve on. */
function bezierLeft(pw: readonly (readonly number[])[], t: number): number[][] {
  let level = pw.map((q) => [...q]);
  const out: number[][] = [[...(level[0] as number[])]];
  while (level.length > 1) {
    const next: number[][] = [];
    for (let i = 0; i + 1 < level.length; i++) next.push((level[i] as number[]).map((v, k) => (1 - t) * v + t * ((level[i + 1] as number[])[k] as number)));
    out.push([...(next[0] as number[])]);
    level = next;
  }
  return out;
}

/** A curve made longer at one end: straight on, round on (keeping its bend), or as the curve itself would go. */
export function extendCurve(c: NurbsCurve, by: number, end: 'start' | 'end', kind: 'Line' | 'Arc' | 'Smooth' = 'Smooth'): NurbsCurve {
  if (by <= 0) return c;
  if (end === 'start') return reverseCurve(extendCurve(reverseCurve(c), by, 'end', kind));
  const [, b] = curveDomain(c);
  const e = curvePoint(c, b);
  const t = curveTangent(c, b);
  const k = curvature(c, b);
  if (c.degree === 1) {
    const pts = c.points.map((p) => [...p] as Vec3);
    if (kind !== 'Arc') {
      pts[pts.length - 1] = add(e, scale(t, by));
      return { ...c, points: pts };
    }
  }
  if (kind === 'Line' || (kind === 'Arc' && length(k) < 1e-9)) return joinCurves([c, line(e, add(e, scale(t, by)))], 1e-7)[0] as NurbsCurve;
  if (kind === 'Arc') {
    const r = 1 / length(k);
    const centre = add(e, scale(unit(k), r));
    return joinCurves([c, arc(centre, unit(sub(e, centre)), t, r, 0, Math.min(2 * Math.PI - 1e-6, by / r))], 1e-7)[0] as NurbsCurve;
  }
  // How far past its end that is: only the last span grows, so only that is measured.
  const last = lastSpan(c)[1];
  const base = curveLength(last);
  const [a] = curveDomain(last);
  let lo = 0;
  let hi = by / Math.max(1e-9, base);
  const grown = (f: number): number => curveLength(extendTo(last, b + f * (b - a))) - base;
  for (let i = 0; i < 40 && grown(hi) < by; i++) hi *= 2;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (grown(mid) < by) lo = mid;
    else hi = mid;
  }
  return extendTo(c, b + ((lo + hi) / 2) * (b - a));
}
/** A curve's last span, and what comes before it. */
function lastSpan(c: NurbsCurve): [NurbsCurve | null, NurbsCurve] {
  const [a, b] = curveDomain(c);
  const inner = [...new Set(c.knots)].filter((x) => x > a + 1e-12 && x < b - 1e-12);
  const at = inner[inner.length - 1];
  return at === undefined ? [null, c] : splitCurve(c, at);
}
/** A curve carried on as it would go by itself, to a parameter past its end. */
export function extendTo(c: NurbsCurve, to: number): NurbsCurve {
  const [, b] = curveDomain(c);
  if (to <= b) return c;
  // The last span as a Bézier, carried on past its end.
  const [head, tail] = lastSpan(c);
  const pw = tail.points.map((q, i) => [q[0] * (tail.weights[i] as number), q[1] * (tail.weights[i] as number), q[2] * (tail.weights[i] as number), tail.weights[i] as number]);
  const grown = (s: number): NurbsCurve => {
    const q = bezierLeft(pw, s);
    return {
      degree: tail.degree,
      knots: tail.knots,
      points: q.map((h) => [(h[0] as number) / (h[3] as number), (h[1] as number) / (h[3] as number), (h[2] as number) / (h[3] as number)] as Vec3),
      weights: q.map((h) => h[3] as number),
    };
  };
  const from = tail.knots[0] as number;
  const out = grown((to - from) / ((tail.knots[tail.knots.length - 1] as number) - from));
  const p = c.degree;
  if (!head) return { ...out, knots: [...new Array<number>(p + 1).fill(from), ...new Array<number>(p + 1).fill(to)] };
  // Put back as one curve with the knot where the last span began.
  return {
    degree: p,
    knots: [...head.knots.slice(0, -1), ...new Array<number>(p + 1).fill(to)],
    points: [...head.points, ...out.points.slice(1)],
    weights: [...head.weights, ...out.weights.slice(1)],
  };
}

/** A curve joining the ends of two others smoothly: tangent (1) or tangent and curvature (2) kept at both. */
export function blendCurve(a: NurbsCurve, endA: 'start' | 'end', b: NurbsCurve, endB: 'start' | 'end', kept: 0 | 1 | 2 | readonly [0 | 1 | 2, 0 | 1 | 2] = 2, bulge = 1, bulgeB = bulge): NurbsCurve {
  const [atA, atB] = typeof kept === 'number' ? [kept, kept] : kept;
  const continuity = Math.max(atA, atB);
  const at = (c: NurbsCurve, end: 'start' | 'end') => {
    const [u0, u1] = curveDomain(c);
    const u = end === 'start' ? u0 : u1;
    // Leaving the curve: along it at its end, against it at its start.
    const sign = end === 'start' ? -1 : 1;
    return { p: curvePoint(c, u), t: scale(curveTangent(c, u), sign), k: curvature(c, u) };
  };
  const A = at(a, endA);
  const B = at(b, endB);
  if (continuity === 0) return line(A.p, B.p);
  // An end kept in place only sets out straight for the other, with no bend of its own.
  const across = unit(sub(B.p, A.p));
  if (atA === 0) A.t = across;
  if (atB === 0) B.t = scale(across, -1);
  if (atA < 2) A.k = [0, 0, 0];
  if (atB < 2) B.k = [0, 0, 0];
  const reach = (dist(A.p, B.p) / 3) * bulge;
  const reachB = (dist(A.p, B.p) / 3) * bulgeB;
  if (continuity === 1) return { degree: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], points: [A.p, add(A.p, scale(A.t, reach)), add(B.p, scale(B.t, reachB)), B.p], weights: [1, 1, 1, 1] };
  // Degree 5: C′(0) = 5(P1 − P0), C″(0) = 20(P2 − 2P1 + P0); curvature κ = C″⊥ / |C′|².
  const ctrl = (E: { p: Vec3; t: Vec3; k: Vec3 }, way: number): [Vec3, Vec3, Vec3] => {
    const s = way * (5 / 3);
    const p1 = add(E.p, scale(E.t, s / 5));
    const p2 = add(add(E.p, scale(E.t, (2 * s) / 5)), scale(E.k, (s * s) / 20));
    return [E.p, p1, p2];
  };
  const [a0, a1, a2] = ctrl(A, reach);
  const [b0, b1, b2] = ctrl(B, reachB);
  return { degree: 5, knots: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], points: [a0, a1, a2, b2, b1, b0], weights: [1, 1, 1, 1, 1, 1] };
}

/** A curve's end changed to meet another curve's end: in place (0), in direction (1) or in curvature too (2). */
export function matchCurve(c: NurbsCurve, end: 'start' | 'end', target: NurbsCurve, targetEnd: 'start' | 'end', continuity: 0 | 1 | 2 = 1): NurbsCurve {
  if (end === 'end') return reverseCurve(matchCurve(reverseCurve(c), 'start', target, targetEnd, continuity));
  const [t0, t1] = curveDomain(target);
  const u = targetEnd === 'start' ? t0 : t1;
  const sign = targetEnd === 'start' ? -1 : 1;
  const P = curvePoint(target, u);
  // The curve leaves the target the way the target was going.
  const T = scale(curveTangent(target, u), sign);
  const K = curvature(target, u);
  const pts = c.points.map((p) => [...p] as Vec3);
  const p = c.degree;
  if (pts.length < 2) return c;
  const d1 = Math.max(1e-9, dist(pts[1] as Vec3, pts[0] as Vec3));
  pts[0] = P;
  if (continuity >= 1) pts[1] = add(P, scale(T, d1));
  if (continuity >= 2 && p >= 2 && pts.length >= 3 && c.weights.every((w) => Math.abs(w - 1) < 1e-12)) {
    const [a] = curveDomain(c);
    const u1 = (c.knots[p + 1] as number) - a;
    const u2 = (c.knots[p + 2] as number) - a;
    const speed = (p / u1) * d1;
    // C″(0)⊥ = p(p−1)/(u1·u2) · (P2 − P1)⊥ must be κ·|C′|².
    const want = scale(K, (speed * speed * u1 * u2) / (p * (p - 1)));
    const old = sub(pts[2] as Vec3, pts[1] as Vec3);
    const along = dot(old, T);
    pts[2] = add(pts[1] as Vec3, add(scale(T, along), want));
  }
  return { ...c, points: pts };
}

/** Changes a closed curve's seam to a parameter. */
export function seam(c: NurbsCurve, u: number): NurbsCurve {
  const [a, b] = curveDomain(c);
  if (!isClosedCurve(c) || u <= a + 1e-9 || u >= b - 1e-9) return c;
  const [l, r] = splitCurve(c, u);
  return joinCurves([r, l], 1e-6)[0] as NurbsCurve;
}

/** A corner between two lines' ends cut off straight: the two lines shortened and the chamfer between them. */
export function chamferCurves(a: NurbsCurve, pickA: Vec3, b: NurbsCurve, pickB: Vec3, da: number, db = da): { a: NurbsCurve; chamfer: NurbsCurve; b: NurbsCurve } {
  const hit =
    curveCurveIntersections(a, b, 1e-6)[0] ??
    (() => {
      const c = curveCurveClosest(a, b);
      return { point: lerp(c.pa, c.pb, 0.5), ua: c.ua, ub: c.ub };
    })();
  const cut = (c: NurbsCurve, at: number, pick: Vec3, d: number): { kept: NurbsCurve; end: Vec3 } => {
    const [u0, u1] = curveDomain(c);
    const keepStart = closestParam(c, pick) < at;
    // March the distance away from the corner along the side kept.
    const total = keepStart ? curveLength(c, u0, at) : curveLength(c, at, u1);
    if (d >= total) throw new Error('The distance is longer than the curve.');
    const u = keepStart ? paramAtLength(c, total - d) : paramAtLength(c, curveLength(c, u0, at) + d);
    const kept = keepStart ? subCurve(c, u0, u) : subCurve(c, u, u1);
    return { kept, end: curvePoint(c, u) };
  };
  const ka = cut(a, hit.ua, pickA, da);
  const kb = cut(b, hit.ub, pickB, db);
  return { a: ka.kept, chamfer: line(ka.end, kb.end), b: kb.kept };
}

/* ------------------------------------------------------------ surfaces -- */

/** One of a surface's four edges as a curve. */
export function surfaceEdge(s: NurbsSurface, edge: 'u0' | 'u1' | 'v0' | 'v1'): NurbsCurve {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  return edge === 'u0' ? isoCurveV(s, u0) : edge === 'u1' ? isoCurveV(s, u1) : edge === 'v0' ? isoCurveU(s, v0) : isoCurveU(s, v1);
}

/** The four edges in order round the surface. */
export const surfaceBorder = (s: NurbsSurface): NurbsCurve[] => [surfaceEdge(s, 'v0'), surfaceEdge(s, 'u1'), reverseCurve(surfaceEdge(s, 'v1')), reverseCurve(surfaceEdge(s, 'u0'))];

/** The edge nearest a point, and where along it. */
export function nearestEdge(s: NurbsSurface, p: Vec3): 'u0' | 'u1' | 'v0' | 'v1' {
  const names = ['u0', 'u1', 'v0', 'v1'] as const;
  let best: (typeof names)[number] = 'u0';
  let d = Number.POSITIVE_INFINITY;
  for (const n of names) {
    const c = surfaceEdge(s, n);
    const here = dist(curvePoint(c, closestParam(c, p)), p);
    if (here < d) {
      d = here;
      best = n;
    }
  }
  return best;
}

/** Second derivatives by differences, and from them the surface's curvatures at a point. */
export function surfaceCurvature(s: NurbsSurface, u: number, v: number): { point: Vec3; normal: Vec3; gauss: number; mean: number; k1: number; k2: number; d1: Vec3; d2: Vec3 } {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const hu = (u1 - u0) * 1e-3;
  const hv = (v1 - v0) * 1e-3;
  const uc = Math.max(u0 + hu, Math.min(u1 - hu, u));
  const vc = Math.max(v0 + hv, Math.min(v1 - hv, v));
  const P = (a: number, b: number) => surfacePoint(s, a, b);
  const [p, su, sv] = surfaceDerivs(s, uc, vc);
  const suu = scale(add(sub(P(uc + hu, vc), scale(p, 2)), P(uc - hu, vc)), 1 / (hu * hu));
  const svv = scale(add(sub(P(uc, vc + hv), scale(p, 2)), P(uc, vc - hv)), 1 / (hv * hv));
  const suv = scale(sub(add(P(uc + hu, vc + hv), P(uc - hu, vc - hv)), add(P(uc + hu, vc - hv), P(uc - hu, vc + hv))), 1 / (4 * hu * hv));
  const n = unit(cross(su, sv));
  const E = dot(su, su);
  const F = dot(su, sv);
  const G = dot(sv, sv);
  const L = dot(suu, n);
  const M = dot(suv, n);
  const N = dot(svv, n);
  const den = E * G - F * F;
  const point = surfacePoint(s, u, v);
  if (den < 1e-18) return { point, normal: n, gauss: 0, mean: 0, k1: 0, k2: 0, d1: unit(su), d2: unit(sv) };
  const gauss = (L * N - M * M) / den;
  const mean = (E * N - 2 * F * M + G * L) / (2 * den);
  const root = Math.sqrt(Math.max(0, mean * mean - gauss));
  const k1 = mean + root;
  const k2 = mean - root;
  // The first principal direction solves (L − k1·E)a + (M − k1·F)b = 0.
  let a = M - k1 * F;
  let b = -(L - k1 * E);
  if (Math.abs(a) + Math.abs(b) < 1e-12) {
    a = N - k1 * G;
    b = -(M - k1 * F);
  }
  const d1 = Math.abs(a) + Math.abs(b) < 1e-12 ? unit(su) : unit(add(scale(su, a), scale(sv, b)));
  return { point, normal: n, gauss, mean, k1, k2, d1, d2: unit(cross(n, d1)) };
}

/** The parameters of the surface point nearest a point. */
export function surfaceClosest(s: NurbsSurface, p: readonly number[]): [number, number] {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const n = 16;
  let best: [number, number] = [u0, v0];
  let d = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const u = u0 + ((u1 - u0) * i) / n;
      const v = v0 + ((v1 - v0) * j) / n;
      const here = dist(surfacePoint(s, u, v), p);
      if (here < d) {
        d = here;
        best = [u, v];
      }
    }
  let [u, v] = best;
  for (let k = 0; k < 40; k++) {
    const [q, su, sv] = surfaceDerivs(s, u, v);
    const r = sub(p, q);
    const E = dot(su, su);
    const F = dot(su, sv);
    const G = dot(sv, sv);
    const den = E * G - F * F;
    if (den < 1e-18) break;
    const a = dot(r, su);
    const b = dot(r, sv);
    const du = (G * a - F * b) / den;
    const dv = (E * b - F * a) / den;
    const nu = Math.max(u0, Math.min(u1, u + du));
    const nv = Math.max(v0, Math.min(v1, v + dv));
    const moved = Math.abs(nu - u) + Math.abs(nv - v);
    u = nu;
    v = nv;
    if (moved < 1e-12) break;
  }
  return [u, v];
}

/** The surface with its u direction turned round, so its normals point the other way. */
export function flipSurface(s: NurbsSurface): NurbsSurface {
  const [a, b] = [s.knotsU[0] as number, s.knotsU[s.knotsU.length - 1] as number];
  return { ...s, knotsU: [...s.knotsU].reverse().map((k) => a + b - k), points: [...s.points].reverse(), weights: [...s.weights].reverse() };
}

/** Applies a curve operation to every line of control points running along u. */
function alongU(s: NurbsSurface, f: (c: NurbsCurve) => NurbsCurve): NurbsSurface {
  const nv = (s.points[0] as Vec3[]).length;
  const lines: NurbsCurve[] = [];
  for (let j = 0; j < nv; j++) lines.push(f({ degree: s.degreeU, knots: s.knotsU, points: s.points.map((row) => row[j] as Vec3), weights: s.weights.map((row) => row[j] as number) }));
  const first = lines[0] as NurbsCurve;
  return {
    degreeU: first.degree,
    degreeV: s.degreeV,
    knotsU: first.knots,
    knotsV: s.knotsV,
    points: first.points.map((_, i) => lines.map((l) => l.points[i] as Vec3)),
    weights: first.points.map((_, i) => lines.map((l) => l.weights[i] as number)),
  };
}
const alongV = (s: NurbsSurface, f: (c: NurbsCurve) => NurbsCurve): NurbsSurface => transposeSurface(alongU(transposeSurface(s), f));

const withKnots = (c: NurbsCurve, knots: readonly number[]): NurbsCurve => {
  let out = c;
  const seen = new Map<number, number>();
  for (const k of knots) {
    const key = [...seen.keys()].find((x) => Math.abs(x - k) < 1e-9) ?? k;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const [k, n] of seen) {
    const has = out.knots.filter((x) => Math.abs(x - k) < 1e-9).length;
    if (has < n) out = insertKnot(out, out.knots.find((x) => Math.abs(x - k) < 1e-9) ?? k, n - has);
  }
  return out;
};

/** Adds knots to a surface without changing its shape. */
export const refineSurface = (s: NurbsSurface, knotsU: readonly number[], knotsV: readonly number[]): NurbsSurface =>
  alongV(
    alongU(s, (c) => withKnots(c, knotsU)),
    (c) => withKnots(c, knotsV),
  );

/** Raises a surface's degrees without changing its shape. */
export function elevateSurface(s: NurbsSurface, degreeU: number, degreeV: number): NurbsSurface {
  let out = s;
  if (degreeU > out.degreeU) out = alongU(out, (c) => elevateDegree(c, degreeU));
  if (degreeV > out.degreeV) out = alongV(out, (c) => elevateDegree(c, degreeV));
  return out;
}

/** A surface cut in two at a u (or v) parameter. */
export function splitSurface(s: NurbsSurface, direction: 'u' | 'v', at: number): [NurbsSurface, NurbsSurface] {
  if (direction === 'v') {
    const [a, b] = splitSurface(transposeSurface(s), 'u', at);
    return [transposeSurface(a), transposeSurface(b)];
  }
  return [alongU(s, (c) => splitCurve(c, at)[0]), alongU(s, (c) => splitCurve(c, at)[1])];
}

/** The part of a surface between parameters (Isotrim). */
export function subSurface(s: NurbsSurface, u0: number, u1: number, v0: number, v1: number): NurbsSurface {
  return alongV(
    alongU(s, (c) => subCurve(c, u0, u1)),
    (c) => subCurve(c, v0, v1),
  );
}

/** A surface carried on past one of its edges by a length (measured along its middle). */
export function extendSurface(s: NurbsSurface, edge: 'u0' | 'u1' | 'v0' | 'v1', by: number): NurbsSurface {
  if (edge.startsWith('v')) return transposeSurface(extendSurface(transposeSurface(s), edge === 'v0' ? 'u0' : 'u1', by));
  const nv = (s.points[0] as Vec3[]).length;
  const mid: NurbsCurve = { degree: s.degreeU, knots: s.knotsU, points: s.points.map((row) => row[Math.floor(nv / 2)] as Vec3), weights: s.weights.map((row) => row[Math.floor(nv / 2)] as number) };
  // Every line of control points is carried on by the same amount of parameter: the amount that
  // lengthens the middle one by what was asked.
  const end = edge === 'u0' ? 'start' : 'end';
  const base = curveLength(mid);
  const gain = (f: number) => curveLength(extendByFactor(mid, f, end)) - base;
  let lo = 1;
  let hi = 1 + by / Math.max(1e-9, base);
  for (let i = 0; i < 40 && gain(hi) < by; i++) hi = 1 + (hi - 1) * 2;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (gain(m) < by) lo = m;
    else hi = m;
  }
  const factor = (lo + hi) / 2;
  return alongU(s, (c) => extendByFactor(c, factor, edge === 'u0' ? 'start' : 'end'));
}

function extendByFactor(c: NurbsCurve, factor: number, end: 'start' | 'end'): NurbsCurve {
  if (end === 'start') return reverseCurve(extendByFactor(reverseCurve(c), factor, 'end'));
  const [a, b] = curveDomain(c);
  const inner = [...new Set(c.knots)].filter((x) => x > a + 1e-12 && x < b - 1e-12);
  const lastKnot = inner[inner.length - 1];
  const [head, tail] = lastKnot === undefined ? [null, c] : splitCurve(c, lastKnot);
  const span = (tail.knots[tail.knots.length - 1] as number) - (tail.knots[0] as number);
  // The whole curve grows by (factor − 1) of its domain, all of it in the last span.
  const t = 1 + ((b - a) * (factor - 1)) / span;
  const pw = tail.points.map((q, i) => [q[0] * (tail.weights[i] as number), q[1] * (tail.weights[i] as number), q[2] * (tail.weights[i] as number), tail.weights[i] as number]);
  const q = bezierLeft(pw, t);
  const pts = q.map((h) => [(h[0] as number) / (h[3] as number), (h[1] as number) / (h[3] as number), (h[2] as number) / (h[3] as number)] as Vec3);
  const ws = q.map((h) => h[3] as number);
  const end2 = (tail.knots[0] as number) + span * t;
  const p = c.degree;
  if (!head) return { degree: p, knots: [...new Array<number>(p + 1).fill(a), ...new Array<number>(p + 1).fill(end2)], points: pts, weights: ws };
  return {
    degree: p,
    knots: [...head.knots.slice(0, -1), ...new Array<number>(p + 1).fill(end2)],
    points: [...head.points, ...pts.slice(1)],
    weights: [...head.weights, ...ws.slice(1)],
  };
}

/**
 * A surface through section curves exactly as they are (Loft): Normal passes through them, Tight
 * does and keeps closer to them between, Loose is pulled by them, Straight is ruled.  A closed
 * one goes on from the last to the first with no kink.
 */
export function loftExact(sections: readonly NurbsCurve[], style: 'Normal' | 'Tight' | 'Loose' | 'Straight' = 'Normal', closed = false): NurbsSurface {
  if (sections.length < 2) throw new Error('Loft needs two curves at least.');
  const list = closed ? [...sections, sections[0] as NurbsCurve] : [...sections];
  const cs = alike(list);
  const first = cs[0] as NurbsCurve;
  const n = first.points.length;
  const d: number[] = [0];
  for (let k = 1; k < cs.length; k++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += dist((cs[k] as NurbsCurve).points[i] as Vec3, (cs[k - 1] as NurbsCurve).points[i] as Vec3);
    const step = Math.max(1e-9, sum / n);
    d.push((d[k - 1] as number) + (style === 'Tight' ? Math.sqrt(step) : step));
  }
  const total = d[d.length - 1] as number;
  const params = d.map((x) => x / total);
  const q = style === 'Straight' ? 1 : Math.min(3, cs.length - 1);
  const points: Vec3[][] = [];
  const weights: number[][] = [];
  let knotsV: readonly number[] = [];
  const ring = closed && sections.length > 2 && (style === 'Normal' || style === 'Tight');
  for (let i = 0; i < n; i++) {
    // Each line across the sections, in homogeneous terms so arcs and circles stay true.
    const hw = cs.map((c) => scale(c.points[i] as Vec3, c.weights[i] as number));
    const ww = cs.map((c) => [c.weights[i] as number, 0, 0] as Vec3);
    let colP: readonly Vec3[];
    let colW: readonly Vec3[];
    if (ring) {
      const cp = ringThrough(hw.slice(0, -1), 'Chord', params);
      const cw = ringThrough(ww.slice(0, -1), 'Chord', params);
      knotsV = cp.knots;
      colP = cp.points;
      colW = cw.points;
    } else if (style === 'Loose') {
      knotsV = looseKnots(cs.length, q);
      colP = hw;
      colW = ww;
    } else if (q === 1) {
      knotsV = [0, ...params, 1];
      colP = hw;
      colW = ww;
    } else {
      const kv = averagedKnots(params, q);
      const cp = interpolate(hw, q, params, kv);
      const cw = interpolate(ww, q, params, kv);
      knotsV = cp.knots;
      colP = cp.points;
      colW = cw.points;
    }
    const ws = colW.map((w) => (Math.abs(w[0]) > 1e-9 ? w[0] : 1));
    points.push(colP.map((p, k) => scale(p, 1 / (ws[k] as number))));
    weights.push(ws);
  }
  return { degreeU: first.degree, degreeV: ring ? 3 : q, knotsU: first.knots, knotsV, points, weights };
}

function looseKnots(count: number, degree: number): number[] {
  const inner = count - degree - 1;
  const knots: number[] = new Array(degree + 1).fill(0);
  for (let i = 1; i <= inner; i++) knots.push(i / (inner + 1));
  for (let i = 0; i <= degree; i++) knots.push(1);
  return knots;
}

/** A profile carried along a path without turning (extrude along a curve): exact. */
export function extrudeAlong(profile: NurbsCurve, path: NurbsCurve): NurbsSurface {
  const start = path.points[0] as Vec3;
  return {
    degreeU: profile.degree,
    degreeV: path.degree,
    knotsU: profile.knots,
    knotsV: path.knots,
    points: profile.points.map((p) => path.points.map((q) => add(p, sub(q, start)))),
    weights: profile.weights.map((w) => path.weights.map((v) => w * v)),
  };
}

/** A curve drawn in to a point (a cone over the curve). */
export function extrudeToPoint(profile: NurbsCurve, apex: Vec3): NurbsSurface {
  return {
    degreeU: profile.degree,
    degreeV: 1,
    knotsU: profile.knots,
    knotsV: [0, 0, 1, 1],
    points: profile.points.map((p) => [p, apex]),
    weights: profile.weights.map((w) => [w, w]),
  };
}

/** A surface through a grid of points exactly (grid[i][j]: i along u, j along v), with parameters shared by every row: those given, or by how far apart the points lie. */
export function gridSurface(grid: readonly (readonly Vec3[])[], degreeU = 3, degreeV = 3, atU?: readonly number[], atV?: readonly number[]): NurbsSurface {
  const nu = grid.length;
  const nv = (grid[0] as readonly Vec3[]).length;
  const mean = (lists: number[][]) => (lists[0] as number[]).map((_, k) => lists.reduce((sum, l) => sum + (l[k] as number), 0) / lists.length);
  const pu = atU ? [...atU] : mean(Array.from({ length: nv }, (_, j) => chordParams(grid.map((r) => r[j] as Vec3))));
  const pv = atV ? [...atV] : mean(grid.map((r) => chordParams(r as Vec3[])));
  const du = Math.min(degreeU, nu - 1);
  const dv = Math.min(degreeV, nv - 1);
  const ku = averagedKnots(pu, du);
  const kv = averagedKnots(pv, dv);
  const rows = grid.map((r) => interpolate(r as Vec3[], dv, pv, kv));
  const columns = (rows[0] as NurbsCurve).points.map((_, j) =>
    interpolate(
      rows.map((c) => c.points[j] as Vec3),
      du,
      pu,
      ku,
    ),
  );
  return {
    degreeU: du,
    degreeV: dv,
    knotsU: ku,
    knotsV: kv,
    points: (columns[0] as NurbsCurve).points.map((_, i) => columns.map((c) => c.points[i] as Vec3)),
    weights: (columns[0] as NurbsCurve).points.map(() => columns.map(() => 1)),
  };
}

/** A surface a distance from another along its normals, through a grid of offset points (exact for flat ones). */
export function offsetSurface(s: NurbsSurface, d: number, count = 0): NurbsSurface {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const flat = s.degreeU === 1 && s.degreeV === 1 && s.points.length === 2 && (s.points[0] as Vec3[]).length === 2;
  const nu = flat ? 2 : count || Math.max(8, Math.min(40, s.points.length * 3));
  const nv = flat ? 2 : count || Math.max(8, Math.min(40, (s.points[0] as Vec3[]).length * 3));
  const grid: Vec3[][] = [];
  for (let i = 0; i < nu; i++) {
    const row: Vec3[] = [];
    for (let j = 0; j < nv; j++) {
      const fu = i / (nu - 1);
      const fv = j / (nv - 1);
      const [p, su, sv] = surfaceDerivs(s, u0 + (u1 - u0) * fu, v0 + (v1 - v0) * fv);
      let n = unit(cross(su, sv));
      // At a pole one derivative vanishes: take the normal just inside.
      if (length(n) < 1e-9) {
        const [, a, b] = surfaceDerivs(s, u0 + (u1 - u0) * Math.max(0.001, Math.min(0.999, fu)), v0 + (v1 - v0) * Math.max(0.001, Math.min(0.999, fv)));
        n = unit(cross(a, b));
      }
      row.push(add(p, scale(n, d)));
    }
    grid.push(row);
  }
  return gridSurface(grid, flat ? 1 : 3, flat ? 1 : 3);
}

/** A smooth map through rising points (Fritsch–Carlson), used to line curves' parameters up. */
function monotone(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const n = xs.length;
  if (n === 1) return () => ys[0] as number;
  const d: number[] = [];
  for (let i = 0; i + 1 < n; i++) d.push(((ys[i + 1] as number) - (ys[i] as number)) / Math.max(1e-15, (xs[i + 1] as number) - (xs[i] as number)));
  const m: number[] = [d[0] as number];
  for (let i = 1; i + 1 < n; i++) m.push((d[i - 1] as number) * (d[i] as number) <= 0 ? 0 : ((d[i - 1] as number) + (d[i] as number)) / 2);
  m.push(d[n - 2] as number);
  for (let i = 0; i + 1 < n; i++) {
    if (Math.abs(d[i] as number) < 1e-15) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = (m[i] as number) / (d[i] as number);
    const b = (m[i + 1] as number) / (d[i] as number);
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * (d[i] as number);
      m[i + 1] = t * b * (d[i] as number);
    }
  }
  return (x: number) => {
    let i = 0;
    while (i + 2 < n && x > (xs[i + 1] as number)) i++;
    const h = (xs[i + 1] as number) - (xs[i] as number);
    const t = Math.max(0, Math.min(1, (x - (xs[i] as number)) / Math.max(1e-15, h)));
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * (ys[i] as number) + (t3 - 2 * t2 + t) * h * (m[i] as number) + (-2 * t3 + 3 * t2) * (ys[i + 1] as number) + (t3 - t2) * h * (m[i + 1] as number);
  };
}

/**
 * A surface through a network of curves (NetworkSrf): curves one way crossed by curves the other
 * way.  A Gordon surface: the loft through one family, plus the loft through the other, less the
 * surface through their crossings.
 */
export function networkSurface(first: readonly NurbsCurve[], second: readonly NurbsCurve[], tolerance = 1e-3): NurbsSurface {
  if (first.length < 2 || second.length < 2) throw new Error('Two curves each way at least.');
  let us = first.map(unitDomain);
  let vs = second.map(unitDomain);
  const size = Math.max(...us.map((c) => curveLength(c)), ...vs.map((c) => curveLength(c)));
  const cross2 = (a: NurbsCurve, b: NurbsCurve) => {
    const c = curveCurveClosest(a, b);
    if (c.distance > tolerance * Math.max(1, size)) throw new Error('Every curve one way must cross every curve the other way.');
    return c;
  };
  // Order the second family along the first curve of the first, and the first along the first of the second.
  const along0 = vs.map((v) => cross2(us[0] as NurbsCurve, v).ua);
  vs = vs
    .map((v, i) => ({ v, at: along0[i] as number }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.v);
  const across0 = us.map((u) => cross2(u, vs[0] as NurbsCurve).ub);
  us = us
    .map((u, i) => ({ u, at: across0[i] as number }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.u);
  const K = us.length;
  const L = vs.length;
  // Every curve runs the same way as the first of its family.
  us = us.map((u) => (cross2(u, vs[0] as NurbsCurve).ua > cross2(u, vs[L - 1] as NurbsCurve).ua ? reverseCurve(u) : u)).map(unitDomain);
  vs = vs.map((v) => (cross2(us[0] as NurbsCurve, v).ub > cross2(us[K - 1] as NurbsCurve, v).ub ? reverseCurve(v) : v)).map(unitDomain);
  const s: number[][] = [];
  const t: number[][] = [];
  const Q: Vec3[][] = [];
  for (let k = 0; k < K; k++) {
    s.push([]);
    t.push([]);
    Q.push([]);
    for (let l = 0; l < L; l++) {
      const c = cross2(us[k] as NurbsCurve, vs[l] as NurbsCurve);
      (s[k] as number[]).push(c.ua);
      (t[k] as number[]).push(c.ub);
      (Q[k] as Vec3[]).push(lerp(c.pa, c.pb, 0.5));
    }
  }
  // Shared parameters of the crossings, from 0 at the first curve to 1 at the last.
  const norm = (row: readonly number[]) => row.map((x) => (x - (row[0] as number)) / Math.max(1e-12, (row[row.length - 1] as number) - (row[0] as number)));
  const sN = s.map(norm);
  const tN: number[][] = Array.from({ length: K }, () => []);
  for (let l = 0; l < L; l++) {
    const col = norm(t.map((row) => row[l] as number));
    col.forEach((x, k) => {
      (tN[k] as number[]).push(x);
    });
  }
  const uBar = Array.from({ length: L }, (_, l) => sN.reduce((sum, row) => sum + (row[l] as number), 0) / K);
  const vBar = Array.from({ length: K }, (_, k) => (tN[k] as number[]).reduce((sum, x) => sum + x, 0) / L);
  uBar[0] = 0;
  uBar[L - 1] = 1;
  vBar[0] = 0;
  vBar[K - 1] = 1;
  const grid = (bars: readonly number[], per: number) => {
    const out: number[] = [];
    for (let i = 0; i + 1 < bars.length; i++) for (let k = 0; k < per; k++) out.push((bars[i] as number) + (((bars[i + 1] as number) - (bars[i] as number)) * k) / per);
    out.push(1);
    return out;
  };
  const gu = grid(uBar, Math.max(4, Math.ceil(24 / (L - 1))));
  const gv = grid(vBar, Math.max(4, Math.ceil(24 / (K - 1))));
  const ku = averagedKnots(gu, 3);
  const kv = averagedKnots(gv, 3);
  // Each curve again, through points taken where the shared parameter says, so the crossings line up.
  const uCurves = us.map((c, k) => {
    const map = monotone(uBar, s[k] as number[]);
    return interpolate(
      gu.map((g) => curvePoint(c, Math.max(0, Math.min(1, map(g))))),
      3,
      gu,
      ku,
    );
  });
  const vCurves = vs.map((c, l) => {
    const map = monotone(
      vBar,
      t.map((row) => row[l] as number),
    );
    return interpolate(
      gv.map((g) => curvePoint(c, Math.max(0, Math.min(1, map(g))))),
      3,
      gv,
      kv,
    );
  });
  const q = Math.min(3, K - 1);
  const p2 = Math.min(3, L - 1);
  const kq = averagedKnots(vBar, q);
  const kp = averagedKnots(uBar, p2);
  // Through the first family, across.
  const colsA = (uCurves[0] as NurbsCurve).points.map((_, i) =>
    interpolate(
      uCurves.map((c) => c.points[i] as Vec3),
      q,
      vBar,
      kq,
    ),
  );
  let A: NurbsSurface = { degreeU: 3, degreeV: q, knotsU: ku, knotsV: kq, points: colsA.map((c) => c.points as Vec3[]), weights: colsA.map((c) => c.points.map(() => 1)) };
  // Through the second family, along.
  const rowsB = (vCurves[0] as NurbsCurve).points.map((_, j) =>
    interpolate(
      vCurves.map((c) => c.points[j] as Vec3),
      p2,
      uBar,
      kp,
    ),
  );
  let B: NurbsSurface = {
    degreeU: p2,
    degreeV: 3,
    knotsU: kp,
    knotsV: kv,
    points: (rowsB[0] as NurbsCurve).points.map((_, i) => rowsB.map((r) => r.points[i] as Vec3)),
    weights: (rowsB[0] as NurbsCurve).points.map(() => rowsB.map(() => 1)),
  };
  // Through the crossings.
  const rowsT = Q.map((row) => interpolate(row, p2, uBar, kp));
  const colsT = (rowsT[0] as NurbsCurve).points.map((_, i) =>
    interpolate(
      rowsT.map((r) => r.points[i] as Vec3),
      q,
      vBar,
      kq,
    ),
  );
  let T: NurbsSurface = { degreeU: p2, degreeV: q, knotsU: kp, knotsV: kq, points: colsT.map((c) => c.points as Vec3[]), weights: colsT.map((c) => c.points.map(() => 1)) };
  A = elevateSurface(A, 3, 3);
  B = elevateSurface(B, 3, 3);
  T = elevateSurface(T, 3, 3);
  const inner = (k: readonly number[]) => k.slice(4, k.length - 4);
  const allU = [...inner(A.knotsU), ...inner(B.knotsU), ...inner(T.knotsU)];
  const allV = [...inner(A.knotsV), ...inner(B.knotsV), ...inner(T.knotsV)];
  const merged = (list: readonly number[], lists: readonly (readonly number[])[]) => {
    // Each knot as many times as the surface that has it most.
    const out: number[] = [];
    const keys: number[] = [];
    for (const k of list) if (!keys.some((x) => Math.abs(x - k) < 1e-9)) keys.push(k);
    for (const k of keys) {
      const most = Math.max(...lists.map((l) => l.filter((x) => Math.abs(x - k) < 1e-9).length));
      for (let i = 0; i < most; i++) out.push(k);
    }
    return out;
  };
  const wantU = merged(allU, [inner(A.knotsU), inner(B.knotsU), inner(T.knotsU)]);
  const wantV = merged(allV, [inner(A.knotsV), inner(B.knotsV), inner(T.knotsV)]);
  A = refineSurface(A, wantU, wantV);
  B = refineSurface(B, wantU, wantV);
  T = refineSurface(T, wantU, wantV);
  return {
    ...A,
    points: A.points.map((row, i) => row.map((p, j) => sub(add(p, (B.points[i] as Vec3[])[j] as Vec3), (T.points[i] as Vec3[])[j] as Vec3))),
    weights: A.points.map((row) => row.map(() => 1)),
  };
}

/** The line of control points along an edge of a surface and the line next inside it. */
/** An edge of an untrimmed surface as a curve, and the row of control points next to it. */
export function edgeRows(s: NurbsSurface, edge: 'u0' | 'u1' | 'v0' | 'v1'): { edge: NurbsCurve; inner: NurbsCurve } {
  const t = edge.startsWith('u') ? transposeSurface(s) : s;
  // Now the edge runs along u, at the first or last v.
  const nv = (t.points[0] as Vec3[]).length;
  const at = edge.endsWith('0') ? 0 : nv - 1;
  const next = edge.endsWith('0') ? Math.min(1, nv - 1) : Math.max(0, nv - 2);
  const row = (j: number): NurbsCurve => ({ degree: t.degreeU, knots: t.knotsU, points: t.points.map((r) => r[j] as Vec3), weights: t.weights.map((r) => r[j] as number) });
  return { edge: row(at), inner: row(next) };
}

/** A surface joining an edge of one surface to an edge of another, leaving each in its tangent plane (BlendSrf). */
export function blendSurface(a: NurbsSurface, edgeA: 'u0' | 'u1' | 'v0' | 'v1', b: NurbsSurface, edgeB: 'u0' | 'u1' | 'v0' | 'v1', bulge = 1): NurbsSurface {
  const ra = edgeRows(a, edgeA);
  let rb = edgeRows(b, edgeB);
  // The two edges must run the same way.
  const straight = dist(curveStartPoint(ra.edge), curveStartPoint(rb.edge)) + dist(curveEndPoint(ra.edge), curveEndPoint(rb.edge));
  const crossed = dist(curveStartPoint(ra.edge), curveEndPoint(rb.edge)) + dist(curveEndPoint(ra.edge), curveStartPoint(rb.edge));
  if (crossed < straight) rb = { edge: reverseCurve(rb.edge), inner: reverseCurve(rb.inner) };
  const [a0, a1, b1, b0] = alike([ra.edge, ra.inner, rb.inner, rb.edge]) as [NurbsCurve, NurbsCurve, NurbsCurve, NurbsCurve];
  const gap = a0.points.reduce((sum, p, i) => sum + dist(p, b0.points[i] as Vec3), 0) / a0.points.length;
  // Each second row leaves its surface along the way the surface was going at its edge.
  const leave = (edge: NurbsCurve, inner: NurbsCurve) =>
    edge.points.map((p, i) => {
      const d = sub(p, inner.points[i] as Vec3);
      const l = length(d);
      return l < 1e-12 ? ([...p] as Vec3) : add(p, scale(d, ((gap / 3) * bulge) / l));
    });
  const rows = [a0.points as Vec3[], leave(a0, a1), leave(b0, b1), b0.points as Vec3[]];
  return {
    degreeU: a0.degree,
    degreeV: 3,
    knotsU: a0.knots,
    knotsV: [0, 0, 0, 0, 1, 1, 1, 1],
    points: a0.points.map((_, i) => rows.map((r) => r[i] as Vec3)),
    weights: a0.points.map((_, i) => [a0.weights[i] as number, a0.weights[i] as number, b0.weights[i] as number, b0.weights[i] as number]),
  };
}

/** A surface's area and the centre of it (Gauss quadrature between the knots). */
export function surfaceArea(s: NurbsSurface): { area: number; centroid: Vec3 } {
  const us = quadrature(s.knotsU, ...surfaceDomainU(s));
  const vs = quadrature(s.knotsV, ...surfaceDomainV(s));
  let area = 0;
  let c: Vec3 = [0, 0, 0];
  for (const [u, wu] of us)
    for (const [v, wv] of vs) {
      const [p, su, sv] = surfaceDerivs(s, u, v);
      const da = length(cross(su, sv)) * wu * wv;
      area += da;
      c = add(c, scale(p, da));
    }
  return { area, centroid: area > 0 ? scale(c, 1 / area) : c };
}

/** The moments of a whole surface: its area, the centre of it, and its inertia about that centre. */
export function surfaceMoments(s: NurbsSurface): { mass: number; centre: Vec3; inertia: number[][] } {
  const us = quadrature(s.knotsU, ...surfaceDomainU(s));
  const vs = quadrature(s.knotsV, ...surfaceDomainV(s));
  const { area: mass, centroid: centre } = surfaceArea(s);
  const sq = [0, 1, 2].map(() => [0, 0, 0]);
  for (const [u, wu] of us)
    for (const [v, wv] of vs) {
      const [p, su, sv] = surfaceDerivs(s, u, v);
      const da = length(cross(su, sv)) * wu * wv;
      const d = sub(p, centre);
      for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) (sq[i] as number[])[j] = ((sq[i] as number[])[j] as number) + da * (d[i] as number) * (d[j] as number);
    }
  const all = [0, 1, 2].reduce((t, i) => t + ((sq[i] as number[])[i] as number), 0);
  return { mass, centre, inertia: sq.map((r, i) => r.map((x, j) => (i === j ? all : 0) - x)) };
}

/**
 * A surface that is straight one way (a developable one) laid flat: its two long edges unrolled
 * triangle by triangle, keeping every length.  Returns the flat surface and its outline.
 */
export function unroll(s: NurbsSurface, pl: Plane = WORLD_XY, count = 64): { surface: NurbsSurface; outline: NurbsCurve } {
  // Take the straight direction as v.
  const straightV = s.degreeV === 1 && (s.points[0] as Vec3[]).length === 2;
  const straightU = s.degreeU === 1 && s.points.length === 2;
  if (!straightV && !straightU) throw new Error('Only surfaces that are straight one way (extrusions, ruled lofts, cones, cylinders) can be unrolled.');
  const t = straightV ? s : transposeSurface(s);
  const [u0, u1] = surfaceDomainU(t);
  const [v0, v1] = surfaceDomainV(t);
  const A: Vec3[] = [];
  const B: Vec3[] = [];
  for (let i = 0; i <= count; i++) {
    const u = u0 + ((u1 - u0) * i) / count;
    A.push(surfacePoint(t, u, v0));
    B.push(surfacePoint(t, u, v1));
  }
  // Lay the first ruling along the plane's y, then add each triangle keeping its side lengths.
  const fa: [number, number][] = [[0, 0]];
  const fb: [number, number][] = [[0, dist(A[0] as Vec3, B[0] as Vec3)]];
  const place = (p: [number, number], q: [number, number], dp: number, dq: number, left: boolean): [number, number] => {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < 1e-12) return [p[0] + dp, p[1]];
    const x = (dp * dp - dq * dq + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, dp * dp - x * x));
    const ex = (q[0] - p[0]) / d;
    const ey = (q[1] - p[1]) / d;
    return left ? [p[0] + ex * x - ey * h, p[1] + ey * x + ex * h] : [p[0] + ex * x + ey * h, p[1] + ey * x - ex * h];
  };
  for (let i = 0; i < count; i++) {
    const [pa, pb] = [fa[i] as [number, number], fb[i] as [number, number]];
    // The next point on A from the triangle A[i], B[i], A[i+1]; then B[i+1] from A[i+1], B[i], B[i+1].
    const na = place(pa, pb, dist(A[i] as Vec3, A[i + 1] as Vec3), dist(B[i] as Vec3, A[i + 1] as Vec3), false);
    const nb = place(na, pb, dist(A[i + 1] as Vec3, B[i + 1] as Vec3), dist(B[i] as Vec3, B[i + 1] as Vec3), false);
    fa.push(na);
    fb.push(nb);
  }
  const lift = (p: [number, number]) => fromPlane(pl, [p[0], p[1], 0]);
  // A side that is all one point (a cone's tip) stays a point.
  const side = (flat: [number, number][], other?: NurbsCurve): NurbsCurve => {
    const pts = flat.map(lift);
    if (pts.every((p) => dist(p, pts[0] as Vec3) < 1e-9)) return other ? { ...other, points: other.points.map(() => [...(pts[0] as Vec3)] as Vec3) } : polyline([pts[0] as Vec3, pts[0] as Vec3]);
    return interpolate(pts, 3);
  };
  const first = side(fa);
  const cb = side(fb, first.degree === 3 ? first : undefined);
  const ca = first.degree === 3 ? first : side(fa, cb);
  const surface = loftExact([ca, cb], 'Straight');
  const outline = joinCurves(
    [ca, line(curveEndPoint(ca), curveEndPoint(cb)), reverseCurve(cb), line(curveStartPoint(cb), curveStartPoint(ca))].filter((c) => curveLength(c) > 1e-9),
    1e-6,
  )[0] as NurbsCurve;
  return { surface, outline };
}

/** A surface from heights on a grid (Heightfield): rows × columns of heights over a rectangle in a plane. */
export function heightfield(heights: readonly (readonly number[])[], pl: Plane, width: number, depth: number): NurbsSurface {
  const rows = heights.length;
  const cols = (heights[0] as readonly number[]).length;
  const grid: Vec3[][] = [];
  for (let i = 0; i < cols; i++) {
    const line2: Vec3[] = [];
    for (let j = 0; j < rows; j++) line2.push(fromPlane(pl, [(width * i) / Math.max(1, cols - 1), (depth * j) / Math.max(1, rows - 1), (heights[j] as readonly number[])[i] as number]));
    grid.push(line2);
  }
  return gridSurface(grid, 3, 3);
}

/** Moves a curve's control points with a function of where they are (for Twist, Bend, Taper, Flow). */
export const morphCurve = (c: NurbsCurve, f: (p: Vec3) => Vec3): NurbsCurve => ({ ...c, points: c.points.map((p) => f(p)) });
export const morphSurface = (s: NurbsSurface, f: (p: Vec3) => Vec3): NurbsSurface => ({ ...s, points: s.points.map((row) => row.map((p) => f(p))) });

/** A curve given more control points (without changing its shape), so that morphing it bends it smoothly. */
export function refineCurve(c: NurbsCurve, spans: number): NurbsCurve {
  const [a, b] = curveDomain(c);
  let out = c;
  for (let i = 1; i < spans; i++) {
    const u = a + ((b - a) * i) / spans;
    if (!out.knots.some((k) => Math.abs(k - u) < 1e-9)) out = insertKnot(out, u, 1);
  }
  return out;
}

export function refineSurfaceEvenly(s: NurbsSurface, spans: number): NurbsSurface {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const ku: number[] = [];
  const kv: number[] = [];
  for (let i = 1; i < spans; i++) {
    const u = u0 + ((u1 - u0) * i) / spans;
    const v = v0 + ((v1 - v0) * i) / spans;
    if (!s.knotsU.some((k) => Math.abs(k - u) < 1e-9)) ku.push(u);
    if (!s.knotsV.some((k) => Math.abs(k - v) < 1e-9)) kv.push(v);
  }
  return refineSurface(s, ku, kv);
}

/** Where a point goes when the space between two planes is twisted about an axis. */
export function twist(axisStart: Vec3, axisEnd: Vec3, angle: number, infinite = false): (p: Vec3) => Vec3 {
  const axis = unit(sub(axisEnd, axisStart));
  const len = dist(axisStart, axisEnd);
  return (p) => {
    const d = sub(p, axisStart);
    const t = infinite ? dot(d, axis) / len : Math.max(0, Math.min(1, dot(d, axis) / len));
    const a = angle * t;
    const along = scale(axis, dot(d, axis));
    const r = sub(d, along);
    return add(axisStart, add(along, add(scale(r, Math.cos(a)), scale(cross(axis, r), Math.sin(a)))));
  };
}

/** Where a point goes when things narrow (or widen) along an axis: by `start` at one end, `end` at the other. */
export function taper(axisStart: Vec3, axisEnd: Vec3, start: number, end: number, o: { readonly flat?: boolean; readonly infinite?: boolean } = {}): (p: Vec3) => Vec3 {
  const axis = unit(sub(axisEnd, axisStart));
  // One way across the axis, level with the ground where it can be.
  const wide = unit(Math.abs(axis[2]) < 1 - 1e-9 ? cross([0, 0, 1], axis) : [1, 0, 0]);
  const len = dist(axisStart, axisEnd);
  return (p) => {
    const d = sub(p, axisStart);
    const t = o.infinite ? dot(d, axis) / len : Math.max(0, Math.min(1, dot(d, axis) / len));
    const k = start + (end - start) * t;
    if (o.flat) return add(p, scale(wide, dot(d, wide) * (k - 1)));
    const along = scale(axis, dot(d, axis));
    return add(axisStart, add(along, scale(sub(d, along), k)));
  };
}

/** Where a point goes when a straight spine is bent into an arc through a point. */
export function bend(spineStart: Vec3, spineEnd: Vec3, through: Vec3): (p: Vec3) => Vec3 {
  const axis = unit(sub(spineEnd, spineStart));
  const len = dist(spineStart, spineEnd);
  const off = sub(through, spineStart);
  const side = sub(off, scale(axis, dot(off, axis)));
  const h = length(side);
  if (h < 1e-9 || len < 1e-9) return (p) => p;
  const n = unit(side);
  // The arc starts along the spine and passes through the point: its angle from chord and height.
  const chord = length(off);
  const alpha = 2 * Math.atan2(h, dot(off, axis));
  const radius = chord / (2 * Math.sin(alpha / 2));
  const total = (len / radius) * 1;
  const centre = add(spineStart, scale(n, radius));
  const b = cross(axis, n);
  return (p) => {
    const d = sub(p, spineStart);
    const x = dot(d, axis);
    const y = dot(d, n);
    const z = dot(d, b);
    if (x <= 0) return p;
    const a = Math.min(x, len) / radius;
    const r = radius - y;
    const base = add(centre, add(scale(n, -r * Math.cos(a)), scale(axis, r * Math.sin(a))));
    // Past the end of the spine things carry straight on along the arc's last direction.
    const beyond = Math.max(0, x - len);
    const dir = add(scale(axis, Math.cos(total)), scale(n, Math.sin(total)));
    return add(add(base, scale(b, z)), scale(dir, beyond));
  };
}

/** Where a point goes when what lay along one curve is made to lie along another (Flow). */
export function flow(base: NurbsCurve, target: NurbsCurve, stretch = false): (p: Vec3) => Vec3 {
  const lb = curveLength(base);
  const lt = curveLength(target);
  return (p) => {
    const u = closestParam(base, p);
    const [b0] = curveDomain(base);
    const s = curveLength(base, b0, u);
    const fb = stableFrame(base, u);
    const d = sub(p, fb.o);
    const local: Vec3 = [dot(d, fb.y), dot(d, fb.z), dot(d, fb.x)];
    const ut = paramAtLength(target, stretch ? (s / lb) * lt : Math.min(s, lt));
    const ft = stableFrame(target, ut);
    return add(ft.o, add(add(scale(ft.y, local[0]), scale(ft.z, local[1])), scale(ft.x, local[2])));
  };
}

/** A frame on a curve that does not flip where the curve straightens: its side stays as level as it can. */
function stableFrame(c: NurbsCurve, u: number): Plane {
  const t = curveTangent(c, u);
  let side = cross([0, 0, 1], t);
  if (length(side) < 1e-6) side = cross([0, 1, 0], t);
  const y = unit(side);
  return { o: curvePoint(c, u), x: t, y, z: unit(cross(t, y)) };
}

/** Curves cut from a surface at even steps of u and v (ExtractIsocurve, ExtractWireframe). */
export function isoCurves(s: NurbsSurface, countU: number, countV: number): NurbsCurve[] {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const out: NurbsCurve[] = [];
  for (let i = 0; i < countU; i++) out.push(isoCurveV(s, u0 + ((u1 - u0) * i) / Math.max(1, countU - 1)));
  for (let j = 0; j < countV; j++) out.push(isoCurveU(s, v0 + ((v1 - v0) * j) / Math.max(1, countV - 1)));
  return out;
}

/** A curve laid on a surface from points in its parameter space, each given as [u, v] between 0 and 1. */
export function curveOnSurface(s: NurbsSurface, uv: readonly (readonly [number, number])[]): NurbsCurve {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  return interpolate(
    uv.map(([u, v]) => surfacePoint(s, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v)),
    3,
  );
}

/** A curve pulled onto a surface: each point moved to the nearest point of the surface (Pull). */
export function pullCurve(c: NurbsCurve, s: NurbsSurface): NurbsCurve {
  const pts = samples(c, 12).map(({ p }) => {
    const [u, v] = surfaceClosest(s, p);
    return surfacePoint(s, u, v);
  });
  return interpolate(pts, 3);
}

/** Corners of a polyline rounded with arcs of one radius (smaller where the sides are too short). */
export function roundCorners(list: readonly Vec3[], radius: number, closed: boolean): NurbsCurve[] {
  const n = list.length;
  const out: NurbsCurve[] = [];
  const cut: { before: Vec3; after: Vec3; arc: NurbsCurve | null }[] = list.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return { before: p, after: p, arc: null };
    const prev = list[(i + n - 1) % n] as Vec3;
    const next = list[(i + 1) % n] as Vec3;
    const [u, v] = [unit(sub(prev, p)), unit(sub(next, p))];
    const phi = angleBetween(u, v);
    if (phi < 1e-6 || Math.PI - phi < 1e-6) return { before: p, after: p, arc: null };
    const reach = Math.min(radius / Math.tan(phi / 2), dist(prev, p) / 2, dist(next, p) / 2);
    const r = reach * Math.tan(phi / 2);
    const [a, b] = [add(p, scale(u, reach)), add(p, scale(v, reach))];
    const centre = add(p, scale(unit(add(u, v)), r / Math.sin(phi / 2)));
    const x = unit(sub(a, centre));
    const normal = unit(cross(x, sub(b, centre)));
    return { before: a, after: b, arc: arc(centre, x, cross(normal, x), r, 0, angleBetween(sub(a, centre), sub(b, centre))) };
  });
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const [from, to] = [cut[i] as (typeof cut)[number], cut[(i + 1) % n] as (typeof cut)[number]];
    if (i === 0 && from.arc && closed) out.push(from.arc);
    if (dist(from.after, to.before) > 1e-9) out.push(line(from.after, to.before));
    if (to.arc && !(closed && (i + 1) % n === 0)) out.push(to.arc);
  }
  return joinCurves(out, 1e-7);
}

export const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, Math.max(-1, dot(unit(a), unit(b)))));

/** A surface cut apart wherever full knots let it fold; the surface itself, alone, when it has no crease. */
export function splitAtCreases(given: NurbsSurface): NurbsSurface[] {
  let parts = [given];
  for (const way of ['u', 'v'] as const) {
    parts = parts.flatMap((s) => {
      const [knots, p] = way === 'u' ? [s.knotsU, s.degreeU] : [s.knotsV, s.degreeV];
      const [a, b] = [knots[p] as number, knots[knots.length - p - 1] as number];
      const creases = [...new Set(knots.filter((k) => k > a + 1e-12 && k < b - 1e-12 && knots.filter((x) => Math.abs(x - k) < 1e-12).length >= p))];
      const out: NurbsSurface[] = [];
      let rest = s;
      for (const k of creases) {
        const [left, right] = splitSurface(rest, way, k);
        out.push(left);
        rest = right;
      }
      return [...out, rest];
    });
  }
  return parts;
}
