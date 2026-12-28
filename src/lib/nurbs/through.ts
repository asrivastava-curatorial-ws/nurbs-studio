/**
 * Curves through points with more said about them: how the points are spaced along the curve,
 * which way it leaves the first and reaches the last, and whether it closes smoothly.
 */
import { averagedKnots, basisFuns, chordParams, curve, curveDerivs, dist, findSpan, interpolate, length, type NurbsCurve, type NurbsSurface, scale, solve, unit, type Vec3 } from './core';

export type Spacing = 'Chord' | 'Uniform' | 'SqrtChord';
export interface ThroughOptions {
  readonly degree?: number;
  readonly spacing?: Spacing;
  /** Directions at the ends; their lengths do not count. */
  readonly start?: Vec3;
  readonly end?: Vec3;
  /** The curve goes on from the last point to the first and closes with no kink. */
  readonly closed?: boolean;
}
const paramsOf = (points: readonly Vec3[], spacing: Spacing): number[] =>
  spacing === 'Uniform' ? points.map((_, i) => i / Math.max(1, points.length - 1)) : chordParams(points, spacing === 'SqrtChord');

export function curveVia(points: readonly Vec3[], o: ThroughOptions = {}): NurbsCurve {
  const spacing = o.spacing ?? 'Chord';
  if (o.closed) return ringThrough(points, spacing);
  const degree = Math.max(1, Math.min(o.degree ?? 3, points.length - 1 + (o.start ? 1 : 0) + (o.end ? 1 : 0)));
  if (!o.start && !o.end) return interpolate(points, degree, paramsOf(points, spacing));
  // Cubic, with a control point more for each direction that is asked for.
  const t = paramsOf(points, spacing);
  const total = points.slice(1).reduce((s, p, i) => s + dist(p, points[i] as Vec3), 0);
  const p = 3;
  const count = points.length + (o.start ? 1 : 0) + (o.end ? 1 : 0);
  if (count < 4) {
    // Too few for a cubic by themselves: the direction left out is that of the parabola through what is told.
    const other = scale(unit([0, 1, 2].map((k) => ((points[points.length - 1] as Vec3)[k] as number) - ((points[0] as Vec3)[k] as number)) as unknown as Vec3), 1);
    return curveVia(points, { ...o, start: o.start ?? other, end: o.end ?? other });
  }
  // The knots are averages of the parameters, those at the ends counted twice where a direction is told there.
  const wide = [...(o.start ? [t[0] as number] : []), ...t, ...(o.end ? [t[t.length - 1] as number] : [])];
  const knots = averagedKnots(wide, p);
  const n = count - 1;
  const A: number[][] = [];
  const B: number[][] = [];
  const row = (u: number, slope: boolean): number[] => {
    const r = new Array<number>(count).fill(0);
    if (!slope) {
      const span = findSpan(n, p, u, knots);
      basisFuns(span, u, p, knots).forEach((v, j) => {
        r[span - p + j] = v;
      });
    } else {
      // The slope at an end hangs on its first two control points alone.
      const at = u === 0 ? 0 : count - 2;
      const step = u === 0 ? (knots[p + 1] as number) - (knots[1] as number) : (knots[count + p - 1] as number) - (knots[count - 1] as number);
      r[at] = -p / step;
      r[at + 1] = p / step;
    }
    return r;
  };
  for (const [i, q] of points.entries()) {
    A.push(row(t[i] as number, false));
    B.push([...q]);
  }
  if (o.start && length(o.start) > 1e-12) {
    A.push(row(0, true));
    B.push([...scale(unit(o.start), total)]);
  }
  if (o.end && length(o.end) > 1e-12) {
    A.push(row(1, true));
    B.push([...scale(unit(o.end), total)]);
  }
  const P = solve(A, B).map((q) => [q[0], q[1], q[2]] as unknown as Vec3);
  return { degree: p, knots, points: P, weights: P.map(() => 1) };
}

/** A cubic that closes on itself smoothly through points: as many control points as there are points, round and round. */
export function ringThrough(given: readonly Vec3[], spacing: Spacing, told?: readonly number[]): NurbsCurve {
  // The first point told again at the end is one point; where their places are told, all count.
  const points = !told && given.length > 2 && dist(given[0] as Vec3, given[given.length - 1] as Vec3) < 1e-9 ? given.slice(0, -1) : given;
  const n = points.length;
  if (n < 3) throw new Error('A closed curve needs three points at least.');
  // Where each point lies along the way round, from 0 to 1 (back at the first).
  const round = told ?? paramsOf([...points, points[0] as Vec3], spacing);
  const at = (i: number): number => (round[((i % n) + n) % n] as number) + Math.floor(i / n);
  const p = 3;
  // Knots at the points themselves, going on before the start and after the end as if the curve were run through again.
  const knots = Array.from({ length: n + 2 * p + 1 }, (_, i) => at(i - p));
  const A = points.map((_, k) => {
    const r = new Array<number>(n).fill(0);
    const u = at(k);
    basisFuns(k + p, u, p, knots).forEach((v, j) => {
      r[(k + j) % n] = (r[(k + j) % n] as number) + v;
    });
    return r;
  });
  const P = solve(
    A,
    points.map((q) => [...q]),
  ).map((q) => [q[0], q[1], q[2]] as unknown as Vec3);
  return curve(p, [...P, ...P.slice(0, p)], undefined, knots);
}
/** A surface through a grid of points that closes on itself, along u, v or both, with no kink. */
export function gridThrough(grid: readonly (readonly Vec3[])[], [degreeU, degreeV]: readonly [number, number], [closedU, closedV]: readonly [boolean, boolean]): NurbsSurface {
  /** Where the points of several rows lie along them, on the whole. */
  const mean = (rows: readonly (readonly Vec3[])[], closed: boolean): number[] => {
    const all = rows.map((r) => chordParams(closed ? [...r, r[0] as Vec3] : r));
    return (all[0] as number[]).map((_, k) => all.reduce((s, l) => s + (l[k] as number), 0) / all.length);
  };
  const across = (grid[0] as readonly Vec3[]).map((_, j) => grid.map((r) => r[j] as Vec3));
  const [pu, pv] = [mean(across, closedU), mean(grid, closedV)];
  const run = (pts: readonly Vec3[], degree: number, closed: boolean, at: readonly number[]): NurbsCurve => {
    if (closed) return ringThrough(pts, 'Chord', at);
    const p = Math.max(1, Math.min(degree, pts.length - 1));
    return interpolate(pts, p, at, averagedKnots(at, p));
  };
  const rows = grid.map((r) => run(r, degreeV, closedV, pv));
  const columns = (rows[0] as NurbsCurve).points.map((_, j) =>
    run(
      rows.map((c) => c.points[j] as Vec3),
      degreeU,
      closedU,
      pu,
    ),
  );
  const [r, c] = [rows[0] as NurbsCurve, columns[0] as NurbsCurve];
  const points = c.points.map((_, i) => columns.map((k) => k.points[i] as Vec3));
  return { degreeU: c.degree, degreeV: r.degree, knotsU: c.knots, knotsV: r.knots, points, weights: points.map((row) => row.map(() => 1)) };
}

/** Which way a curve goes at a parameter, as a direction (for tests, and for options that show it). */
export const directionAt = (c: NurbsCurve, t: number): Vec3 => unit((curveDerivs(c, t, 1) as [Vec3, Vec3])[1]);
