/**
 * Surfaces rolled, cut and blended between other things, worked out point by point:
 * a fillet between a surface and a curve, a fillet from a rail on one surface to another
 * surface, the rails a chamfer or a blend runs between, and a surface made again between
 * one of its edges and a curve that crosses it.
 */
import {
  add,
  arc,
  cross,
  curveDomain,
  curvePoint,
  curveTangent,
  dist,
  dot,
  interpolate,
  type NurbsCurve,
  type NurbsSurface,
  perpendicular,
  scale,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from './core';
import { blendCurve, gridSurface, loftExact, surfaceClosest } from './more';

/** The point of a surface nearest a point. */
export function foot(s: NurbsSurface, p: readonly number[]): Vec3 {
  const [u, v] = surfaceClosest(s, p);
  return surfacePoint(s, u, v);
}

const evenly = (c: NurbsCurve, count: number): number[] => {
  const [a, b] = curveDomain(c);
  return Array.from({ length: count + 1 }, (_, i) => a + ((b - a) * i) / count);
};

/** An arc of a circle about a centre, from one point of it to another, the short way round. */
function arcBetween(centre: Vec3, from: Vec3, to: Vec3): NurbsCurve {
  const x = unit(sub(from, centre));
  const towards = sub(to, centre);
  const y = unit(sub(towards, scale(x, dot(towards, x))));
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(x, unit(towards)))));
  if (angle < 1e-9) throw new Error('The fillet has no width there.');
  return arc(centre, x, y, dist(from, centre), 0, angle);
}

/** A root of f between a and b, where it changes sign. */
function bisect(f: (x: number) => number, a: number, b: number): number {
  let [lo, hi, flo] = [a, b, f(a)];
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (fm === 0) return mid;
    if (fm > 0 === flo > 0) [lo, flo] = [mid, fm];
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * A fillet of one radius between a surface and a curve: at each place along the curve, the
 * arc of a circle that passes through the curve there and touches the surface.  `side` says
 * which of the circles that fit is meant: the one that touches the surface nearest it.
 */
export function filletToCurve(s: NurbsSurface, c: NurbsCurve, radius: number, side: Vec3, count = 32): NurbsSurface {
  const arcs: NurbsCurve[] = [];
  let before: Vec3 | null = null;
  for (const t of evenly(c, count)) {
    const p = curvePoint(c, t);
    const along = unit(curveTangent(c, t));
    const e1 = perpendicular(along);
    const e2 = cross(along, e1);
    const centre = (angle: number): Vec3 => add(p, add(scale(e1, radius * Math.cos(angle)), scale(e2, radius * Math.sin(angle))));
    // Where the circle's centre is as far from the surface as from the curve, the circle touches the surface.
    const off = (angle: number): number => dist(centre(angle), foot(s, centre(angle))) - radius;
    const found: Vec3[] = [];
    const steps = 96;
    let last = off(0);
    for (let k = 1; k <= steps; k++) {
      const angle = (2 * Math.PI * k) / steps;
      const now = off(angle);
      if (last > 0 !== now > 0) found.push(centre(bisect(off, (2 * Math.PI * (k - 1)) / steps, angle)));
      last = now;
    }
    if (!found.length) throw new Error('A circle of that radius through the curve does not reach the surface everywhere along it: try a larger radius.');
    // The first by the side asked for; the rest each by the one before, so that the fillet does not jump across.
    const want: Vec3 = before ?? side;
    const best = found.reduce((a, b) => ((before ? dist(b, want) : dist(foot(s, b), want)) < (before ? dist(a, want) : dist(foot(s, a), want)) ? b : a));
    before = best;
    arcs.push(arcBetween(best, p, foot(s, best)));
  }
  return loftExact(arcs, 'Normal', false);
}

/**
 * A fillet from a rail on one surface to another surface: at each place along the rail, the
 * arc of the ball that touches the first surface there and touches the second too.  Its
 * radius changes along the rail as it must.  Answers with the fillet and the radii it found.
 */
export function filletToRail(a: NurbsSurface, rail: NurbsCurve, b: NurbsSurface, reach: number, count = 32): { surface: NurbsSurface; least: number; most: number } {
  const arcs: NurbsCurve[] = [];
  let sign = 0;
  let [least, most] = [Number.POSITIVE_INFINITY, 0];
  for (const t of evenly(rail, count)) {
    const p = foot(a, curvePoint(rail, t));
    const [u, v] = surfaceClosest(a, p);
    const n = surfaceNormal(a, u, v);
    // The ball grows from the rail along the normal until it touches the other surface.
    const radiusAlong = (direction: number): number | null => {
      const gap = (r: number) => dist(add(p, scale(n, direction * r)), foot(b, add(p, scale(n, direction * r)))) - r;
      const steps = 200;
      let last = gap(reach * 1e-6);
      for (let k = 1; k <= steps; k++) {
        const r = (reach * k) / steps;
        const now = gap(r);
        if (last > 0 && now <= 0) return bisect(gap, (reach * (k - 1)) / steps || reach * 1e-6, r);
        last = now;
      }
      return null;
    };
    const tried: [number, number | null][] = sign
      ? [[sign, radiusAlong(sign)]]
      : [
          [1, radiusAlong(1)],
          [-1, radiusAlong(-1)],
        ];
    const fits = tried.filter((x): x is [number, number] => x[1] !== null);
    if (!fits.length) throw new Error('No ball that touches the first surface along the rail reaches the second surface: the two are too far apart there, or the rail lies on the second surface.');
    const [direction, radius] = fits.reduce((x, y) => (y[1] < x[1] ? y : x));
    sign = direction;
    const centre = add(p, scale(n, direction * radius));
    arcs.push(arcBetween(centre, p, foot(b, centre)));
    least = Math.min(least, radius);
    most = Math.max(most, radius);
  }
  return { surface: loftExact(arcs, 'Normal', false), least, most };
}

/**
 * The curve on a surface that keeps a set distance from another curve on it, to the side a
 * point is on: the rail of a chamfer or a blend.  The distance may change from one end to the
 * other.  Answers with the rail and, at the same places, the directions in the surface that
 * run from the rail back towards the first curve.
 */
export function railOn(s: NurbsSurface, along: NurbsCurve, d0: number, d1: number, side: Vec3, count = 32): { rail: NurbsCurve; points: Vec3[]; back: Vec3[]; edge: Vec3[] } {
  const ts = evenly(along, count);
  const at = ts.map((t) => curvePoint(along, t));
  // Which way across the first curve the side lies, told once at the place nearest it.
  let nearest = 0;
  at.forEach((p, i) => {
    if (dist(p, side) < dist(at[nearest] as Vec3, side)) nearest = i;
  });
  const across = (i: number): Vec3 => {
    const p = at[i] as Vec3;
    const [u, v] = surfaceClosest(s, p);
    return unit(cross(surfaceNormal(s, u, v), curveTangent(along, ts[i] as number)));
  };
  const turn = dot(across(nearest), sub(side, at[nearest] as Vec3)) >= 0 ? 1 : -1;
  const points: Vec3[] = [];
  const back: Vec3[] = [];
  at.forEach((p, i) => {
    const d = d0 + ((d1 - d0) * i) / count;
    const a = scale(across(i), turn);
    const q = foot(s, add(p, scale(a, d)));
    points.push(q);
    // Back along the surface: from the rail towards the first curve, with the surface's own slope at the rail.
    const [u, v] = surfaceClosest(s, q);
    const n = surfaceNormal(s, u, v);
    const towards = sub(p, q);
    back.push(unit(sub(towards, scale(n, dot(towards, n)))));
  });
  return { rail: interpolate(points, Math.min(3, points.length - 1)), points, back, edge: at };
}

/** A short curve on a surface that ends at a point of it, arriving along a direction: what a blend is made to run on from. */
function arriving(s: NurbsSurface, at: Vec3, heading: Vec3, length: number): NurbsCurve {
  const pts = [4, 3, 2, 1, 0].map((k) => (k === 0 ? at : foot(s, sub(at, scale(heading, (length * k) / 4)))));
  return interpolate(pts, 3);
}

/**
 * A blend between two rails, each on its own surface: sections that leave each surface in its
 * own direction and with its own curvature, lofted into one surface.
 */
export function blendBetween(
  a: NurbsSurface,
  railA: { points: readonly Vec3[]; back: readonly Vec3[] },
  b: NurbsSurface,
  railB: { points: readonly Vec3[]; back: readonly Vec3[] },
  bulge = 1,
): NurbsSurface {
  const sections = railA.points.map((p, i) => {
    const q = railB.points[i] as Vec3;
    const width = Math.max(1e-9, dist(p, q));
    const fromA = arriving(a, p, railA.back[i] as Vec3, width * 0.5);
    const fromB = arriving(b, q, railB.back[i] as Vec3, width * 0.5);
    return blendCurve(fromA, 'end', fromB, 'end', 2, bulge);
  });
  return loftExact(sections, 'Normal', false);
}

/**
 * Where a curve crosses a surface from one edge to the opposite one, as a height across the
 * surface for every place along it: v as a function of u (way 'u'), or u as a function of v.
 */
export function crossing(s: NurbsSurface, c: NurbsCurve): { way: 'u' | 'v'; at: (x: number) => number } {
  const ts = evenly(c, 16);
  const uv = ts.map((t) => surfaceClosest(s, curvePoint(c, t)));
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const span = (k: 0 | 1) => Math.max(...uv.map((q) => q[k])) - Math.min(...uv.map((q) => q[k]));
  const way: 'u' | 'v' = span(0) / (u1 - u0) >= span(1) / (v1 - v0) ? 'u' : 'v';
  const [k, other] = way === 'u' ? ([0, 1] as const) : ([1, 0] as const);
  const [lo, hi] = way === 'u' ? [u0, u1] : [v0, v1];
  const along = uv.map((q) => q[k]);
  if (Math.min(...along) > lo + (hi - lo) * 0.02 || Math.max(...along) < hi - (hi - lo) * 0.02) throw new Error('The curve must cross the surface from one edge right to the opposite edge.');
  const rising = (along[along.length - 1] as number) >= (along[0] as number);
  for (let i = 1; i < along.length; i++)
    if (((along[i] as number) - (along[i - 1] as number)) * (rising ? 1 : -1) < -1e-9 * (hi - lo))
      throw new Error('The curve doubles back across the surface: it must cross it once, without turning round.');
  // The height at a place is read off the curve itself: the place is found on it by halving, between the two samples it lies between.
  const known = new Map<number, number>();
  return {
    way,
    at: (x) => {
      const seen = known.get(x);
      if (seen !== undefined) return seen;
      const first = rising ? 0 : along.length - 1;
      const last = rising ? along.length - 1 : 0;
      let height: number;
      if (x <= (along[first] as number)) height = (uv[first] as [number, number])[other];
      else if (x >= (along[last] as number)) height = (uv[last] as [number, number])[other];
      else {
        let i = 1;
        while (i < along.length - 1 && (rising ? (along[i] as number) < x : (along[i] as number) > x)) i++;
        let [ta, tb] = [ts[i - 1] as number, ts[i] as number];
        let q = uv[i] as [number, number];
        for (let round = 0; round < 48; round++) {
          const t = (ta + tb) / 2;
          q = surfaceClosest(s, curvePoint(c, t));
          if (Math.abs(q[k] - x) <= 1e-12 * (hi - lo)) break;
          if (q[k] < x === rising) ta = t;
          else tb = t;
        }
        height = q[other];
      }
      known.set(x, height);
      return height;
    },
  };
}

/**
 * The part of a surface between two heights across it, each given for every place along it,
 * as an untrimmed surface of its own.  `way` is the direction the places run along.
 */
export function refitBetween(s: NurbsSurface, way: 'u' | 'v', lower: (x: number) => number, upper: (x: number) => number, finer = 1): NurbsSurface {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const [a, b] = way === 'u' ? [u0, u1] : [v0, v1];
  const spans = (knots: readonly number[]) => new Set(knots).size - 1;
  const nx = Math.max(12, (way === 'u' ? spans(s.knotsU) : spans(s.knotsV)) * 6) * finer;
  const ny = Math.max(8, (way === 'u' ? spans(s.knotsV) : spans(s.knotsU)) * 6);
  const grid: Vec3[][] = [];
  for (let i = 0; i <= nx; i++) {
    const x = a + ((b - a) * i) / nx;
    const [lo, hi] = [lower(x), upper(x)];
    const row: Vec3[] = [];
    for (let j = 0; j <= ny; j++) {
      const y = lo + ((hi - lo) * j) / ny;
      row.push(way === 'u' ? surfacePoint(s, x, y) : surfacePoint(s, y, x));
    }
    grid.push(row);
  }
  return gridSurface(grid, 3, 3);
}
