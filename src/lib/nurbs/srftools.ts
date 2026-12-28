/**
 * Surface tools the commands need beyond `more.ts`: matching and merging untrimmed surfaces
 * along an edge, developable lofts, surfaces in between two, and refitting to a tolerance.
 */
import {
  add,
  averagedKnots,
  cross,
  curvePoint,
  curveTangent,
  dist,
  divideByLength,
  dot,
  interpolate,
  length,
  lerp,
  type NurbsCurve,
  type NurbsSurface,
  rebuildSurface,
  scale,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  transposeSurface,
  unit,
  type Vec3,
} from './core';
import { refit } from './extra';
import { curveEndPoint, curveStartPoint, elevateSurface, flipSurface, refineSurface, surfaceClosest, surfaceEdge } from './more';

export type Edge = 'u0' | 'u1' | 'v0' | 'v1';

/** The same surface with its parameters running 0 to 1 both ways. */
export function unitSurface(s: NurbsSurface): NurbsSurface {
  const map = (knots: readonly number[], p: number) => {
    const [a, b] = [knots[p] as number, knots[knots.length - p - 1] as number];
    return knots.map((k) => (k - a) / (b - a || 1));
  };
  return { ...s, knotsU: map(s.knotsU, s.degreeU), knotsV: map(s.knotsV, s.degreeV) };
}

/** The surface turned so the edge named is its first row (u = start); `back` undoes it. */
export function edgeFirst(s: NurbsSurface, edge: Edge): { surface: NurbsSurface; back: (t: NurbsSurface) => NurbsSurface } {
  if (edge === 'u0') return { surface: s, back: (t) => t };
  if (edge === 'u1') return { surface: flipSurface(s), back: flipSurface };
  if (edge === 'v0') return { surface: transposeSurface(s), back: transposeSurface };
  return { surface: flipSurface(transposeSurface(s)), back: (t) => transposeSurface(flipSurface(t)) };
}

/** The direction out of a surface across one of its edges, at a point on that edge. */
function outward(s: NurbsSurface, edge: Edge, p: Vec3): Vec3 {
  const [u, v] = surfaceClosest(s, p);
  const [, du, dv] = surfaceDerivs(s, u, v);
  return unit(edge === 'u0' ? scale(du, -1) : edge === 'u1' ? du : edge === 'v0' ? scale(dv, -1) : dv);
}

/**
 * Moves an edge of an untrimmed surface onto an edge of another, as closely as the surface's
 * control points allow, and with `tangent` makes it leave that edge in the other's direction.
 */
export function matchSurface(s: NurbsSurface, edge: Edge, target: NurbsSurface, targetEdge: Edge, tangent: boolean): NurbsSurface {
  const { surface: w, back } = edgeFirst(s, edge);
  const mine: NurbsCurve = { degree: w.degreeV, knots: w.knotsV, points: w.points[0] as Vec3[], weights: w.weights[0] as number[] };
  let theirs = surfaceEdge(target, targetEdge);
  if (dist(curveStartPoint(mine), curveEndPoint(theirs)) < dist(curveStartPoint(mine), curveStartPoint(theirs)))
    theirs = {
      ...theirs,
      points: [...theirs.points].reverse(),
      weights: [...theirs.weights].reverse(),
      knots: [...theirs.knots].reverse().map((k) => (theirs.knots[0] as number) + (theirs.knots[theirs.knots.length - 1] as number) - k),
    };
  const row0 = refit(theirs, mine.knots, mine.degree, 16).points;
  const points = w.points.map((row) => [...row]);
  const old0 = w.points[0] as Vec3[];
  const old1 = w.points[1] as Vec3[];
  points[0] = [...row0];
  if (tangent && w.points.length > 2) points[1] = row0.map((p, j) => add(p, scale(outward(target, targetEdge, p), dist(old0[j] as Vec3, old1[j] as Vec3))));
  return back({ ...w, points, weights: w.weights.map((row, i) => (i === 0 ? row.map(() => 1) : row)) });
}

/** Two untrimmed surfaces that share an edge, as one surface (with a kink line where they met). */
export function mergeSurfaces(a: NurbsSurface, edgeA: Edge, b: NurbsSurface, edgeB: Edge): NurbsSurface {
  // A ends at the shared edge, B starts there, and both run the same way along it.
  let A = unitSurface(flipSurface(edgeFirst(a, edgeA).surface));
  let B = unitSurface(edgeFirst(b, edgeB).surface);
  const lastA = A.points[A.points.length - 1] as Vec3[];
  const firstB = B.points[0] as Vec3[];
  if (dist(lastA[0] as Vec3, firstB[firstB.length - 1] as Vec3) < dist(lastA[0] as Vec3, firstB[0] as Vec3)) B = unitSurface(transposeSurface(flipSurface(transposeSurface(B))));
  const pu = Math.max(A.degreeU, B.degreeU);
  const pv = Math.max(A.degreeV, B.degreeV);
  A = elevateSurface(A, pu, pv);
  B = elevateSurface(B, pu, pv);
  const inner = (k: readonly number[], p: number) => k.slice(p + 1, k.length - p - 1);
  const [ka, kb] = [inner(A.knotsV, pv), inner(B.knotsV, pv)];
  A = refineSurface(A, [], kb);
  B = refineSurface(B, [], ka);
  const gap = Math.max(...(A.points[A.points.length - 1] as Vec3[]).map((p, j) => dist(p, (B.points[0] as Vec3[])[j] as Vec3)));
  const size = dist((A.points[0] as Vec3[])[0] as Vec3, (B.points[B.points.length - 1] as Vec3[])[0] as Vec3) || 1;
  if (gap > 1e-3 * size) throw new Error('Those two edges do not lie on each other closely enough to merge the surfaces.');
  const knotsU = [...A.knotsU.slice(0, A.knotsU.length - pu - 1), ...new Array<number>(pu).fill(1), ...B.knotsU.slice(pu + 1).map((k) => k + 1)];
  return { degreeU: pu, degreeV: pv, knotsU, knotsV: A.knotsV, points: [...A.points, ...B.points.slice(1)], weights: [...A.weights, ...B.weights.slice(1)] };
}

/**
 * A strip between two curves that unrolls flat, as nearly as they allow: its straight rulings
 * join points where the two curves' tangents and the ruling lie in one plane.
 */
export function devLoft(a: NurbsCurve, b: NurbsCurve, n = 40): NurbsSurface {
  const at = (c: NurbsCurve) => divideByLength(c, n).map((u) => ({ p: curvePoint(c, u), t: curveTangent(c, u) }));
  const A = at(a);
  let B = at(b);
  if (dist(A[0]?.p as Vec3, B[n]?.p as Vec3) + dist(A[n]?.p as Vec3, B[0]?.p as Vec3) < dist(A[0]?.p as Vec3, B[0]?.p as Vec3) + dist(A[n]?.p as Vec3, B[n]?.p as Vec3))
    B = [...B].reverse().map((x) => ({ p: x.p, t: scale(x.t, -1) }));
  const cost = (i: number, j: number): number => {
    const r = sub(B[j]?.p as Vec3, A[i]?.p as Vec3);
    return Math.abs(dot(cross(A[i]?.t as Vec3, B[j]?.t as Vec3), r)) / (length(r) || 1);
  };
  // The cheapest way from the first pair of points to the last, stepping along one curve or both.
  const D = Array.from({ length: n + 1 }, () => new Array<number>(n + 1).fill(Number.POSITIVE_INFINITY));
  const from = Array.from({ length: n + 1 }, () => new Array<number>(n + 1).fill(0));
  (D[0] as number[])[0] = cost(0, 0);
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      if (i === 0 && j === 0) continue;
      const here = cost(i, j);
      const steps: [number, number, number][] = [
        [1, 1, 0],
        [1, 0, 0.02],
        [0, 1, 0.02],
      ];
      for (const [di, dj, toll] of steps) {
        if (i - di < 0 || j - dj < 0) continue;
        const total = ((D[i - di] as number[])[j - dj] as number) + here + toll;
        if (total < ((D[i] as number[])[j] as number)) {
          (D[i] as number[])[j] = total;
          (from[i] as number[])[j] = di * 2 + dj;
        }
      }
    }
  }
  const path: [number, number][] = [];
  for (let i = n, j = n; ; ) {
    path.unshift([i, j]);
    if (i === 0 && j === 0) break;
    const f = (from[i] as number[])[j] as number;
    i -= f >> 1;
    j -= f & 1;
  }
  const params = path.map((_, k) => k / (path.length - 1));
  const knots = averagedKnots(params, 3);
  const ca = interpolate(
    path.map(([i]) => A[i]?.p as Vec3),
    3,
    params,
    knots,
  );
  const cb = interpolate(
    path.map(([, j]) => B[j]?.p as Vec3),
    3,
    params,
    knots,
  );
  return { degreeU: 1, degreeV: 3, knotsU: [0, 0, 1, 1], knotsV: ca.knots, points: [ca.points, cb.points], weights: [ca.weights, cb.weights] };
}

/** Surfaces in between two surfaces: both rebuilt alike, then their control points blended. */
export function tweenSurfaces(a: NurbsSurface, b: NurbsSurface, count: number): NurbsSurface[] {
  const nu = Math.max(a.points.length, b.points.length, 4);
  const nv = Math.max((a.points[0] as Vec3[]).length, (b.points[0] as Vec3[]).length, 4);
  const [ra, rb] = [rebuildSurface(a, nu, nv, 3), rebuildSurface(b, nu, nv, 3)];
  return Array.from({ length: count }, (_, k) => {
    const t = (k + 1) / (count + 1);
    return { ...ra, points: ra.points.map((row, i) => row.map((p, j) => lerp(p, (rb.points[i] as Vec3[])[j] as Vec3, t))) };
  });
}

/** How far a surface strays from another, sampled on a grid of the first. */
export function surfaceDeviation(a: NurbsSurface, b: NurbsSurface, n = 12): number {
  const [u0, u1] = surfaceDomainU(a);
  const [v0, v1] = surfaceDomainV(a);
  let worst = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const p = surfacePoint(a, u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * j) / n);
      const [u, v] = surfaceClosest(b, p);
      worst = Math.max(worst, dist(p, surfacePoint(b, u, v)));
    }
  }
  return worst;
}

/** A surface refitted with as few control points as keep it within a tolerance of where it was. */
export function fitSurface(s: NurbsSurface, tolerance: number, degree = 3): NurbsSurface {
  for (let n = degree + 1; n <= 48; n += n < 12 ? 1 : 4) {
    const t = rebuildSurface(s, n, n, degree);
    if (surfaceDeviation(s, t, 10) <= tolerance) return t;
  }
  return rebuildSurface(s, 48, 48, degree);
}
