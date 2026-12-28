/**
 * A surface laid over points like a thin sheet: as near to them as it can be, and between them as
 * smooth as they allow.  What it starts from is the plane that lies best among them, or a surface.
 */
import { add, basisFuns, dot, findSpan, type NurbsSurface, planeSurface, scale, solve, sub, surfaceDomainU, surfaceDomainV, surfacePoint, type Vec3 } from './core';
import { fitPlane, fromPlane, type Plane, surfaceClosest, toPlane } from './more';

const DEGREE = 3;
/** Knots that lie evenly over a range, full at both ends. */
const evenly = (spans: number, a: number, b: number): number[] => [
  ...new Array<number>(DEGREE + 1).fill(a),
  ...Array.from({ length: spans - 1 }, (_, i) => a + ((b - a) * (i + 1)) / spans),
  ...new Array<number>(DEGREE + 1).fill(b),
];
/** Which control points a parameter hangs on, and how much on each. */
function weightsAt(knots: readonly number[], t: number): { first: number; w: number[] } {
  const n = knots.length - DEGREE - 2;
  const i = findSpan(n, DEGREE, t, knots);
  return { first: i - DEGREE, w: basisFuns(i, t, DEGREE, knots) };
}
/** The same surface with other knots: through itself at as many places as it gets control points. */
function carried(s: NurbsSurface, U: readonly number[], V: readonly number[]): Vec3[][] {
  const mean = (k: readonly number[], i: number): number => ((k[i + 1] as number) + (k[i + 2] as number) + (k[i + 3] as number)) / 3;
  const [nu, nv] = [U.length - DEGREE - 1, V.length - DEGREE - 1];
  const [us, vs] = [Array.from({ length: nu }, (_, i) => mean(U, i)), Array.from({ length: nv }, (_, j) => mean(V, j))];
  const rowsOf = (k: readonly number[], at: readonly number[], n: number): number[][] =>
    at.map((t) => {
      const row = new Array<number>(n).fill(0);
      const { first, w } = weightsAt(k, t);
      for (const [j, x] of w.entries()) row[first + j] = x;
      return row;
    });
  // First along v for every u, then along u.
  const alongV = us.map((u) =>
    solve(
      rowsOf(V, vs, nv),
      vs.map((v) => [...surfacePoint(s, u, v)]),
    ),
  );
  const out: Vec3[][] = Array.from({ length: nu }, () => []);
  for (let j = 0; j < nv; j++) {
    const column = solve(
      rowsOf(U, us, nu),
      alongV.map((r) => [...(r[j] as number[])]),
    );
    for (let i = 0; i < nu; i++) (out[i] as Vec3[])[j] = column[i] as unknown as Vec3;
  }
  return out;
}

/** Solves for three columns at once where the matrix is symmetric and positive (Cholesky). */
function settled(A: Float64Array, n: number, B: Float64Array): Float64Array {
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < j; k++) {
      const l = A[j * n + k] as number;
      if (l !== 0) for (let i = j; i < n; i++) A[i * n + j] = (A[i * n + j] as number) - (A[i * n + k] as number) * l;
    }
    const d = Math.sqrt(Math.max(1e-300, A[j * n + j] as number));
    for (let i = j; i < n; i++) A[i * n + j] = (A[i * n + j] as number) / d;
  }
  const X = B.slice();
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) {
      let s = X[i * 3 + c] as number;
      for (let k = 0; k < i; k++) s -= (A[i * n + k] as number) * (X[k * 3 + c] as number);
      X[i * 3 + c] = s / (A[i * n + i] as number);
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = X[i * 3 + c] as number;
      for (let k = i + 1; k < n; k++) s -= (A[k * n + i] as number) * (X[k * 3 + c] as number);
      X[i * 3 + c] = s / (A[i * n + i] as number);
    }
  }
  return X;
}

/** The plane turned so that the points fit in the smallest rectangle along its axes. */
function alongside(pl: Plane, points: readonly Vec3[]): Plane {
  const p = points.map((q) => toPlane(pl, q)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // The corners round them, one half after the other.
  const turn = (o: Vec3, a: Vec3, b: Vec3): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (l: readonly Vec3[]): Vec3[] => {
    const out: Vec3[] = [];
    for (const q of l) {
      while (out.length > 1 && turn(out.at(-2) as Vec3, out.at(-1) as Vec3, q) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  const round = [...half(p), ...half([...p].reverse())];
  let best = { area: Number.POSITIVE_INFINITY, angle: 0 };
  for (const [i, a] of round.entries()) {
    const b = round[(i + 1) % round.length] as Vec3;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-12) continue;
    // (Turned by less than a quarter: which side is called the first does not matter.)
    const quarter = Math.PI / 2;
    const angle = ((((Math.atan2(b[1] - a[1], b[0] - a[0]) + quarter / 2) % quarter) + quarter) % quarter) - quarter / 2;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const [x, y] = [round.map((q) => q[0] * c + q[1] * s), round.map((q) => q[1] * c - q[0] * s)];
    const area = (Math.max(...x) - Math.min(...x)) * (Math.max(...y) - Math.min(...y));
    if (area < best.area * (1 - 1e-9)) best = { area, angle };
  }
  const [c, s] = [Math.cos(best.angle), Math.sin(best.angle)];
  return { o: pl.o, x: add(scale(pl.x, c), scale(pl.y, s)), y: add(scale(pl.y, c), scale(pl.x, -s)), z: pl.z };
}

export function sheetOver(points: readonly Vec3[], spansU: number, spansV: number, start?: NurbsSurface, stiffness = 1): NurbsSurface {
  let base = start;
  if (!base) {
    const flat = fitPlane(points);
    const pl = flat && alongside(flat, points);
    if (!pl || points.length < 3) throw new Error('A patch needs three points at least that do not lie in a line.');
    const at = points.map((p) => toPlane(pl, p));
    const side = (k: 0 | 1): [number, number] => {
      const [lo, hi] = [Math.min(...at.map((q) => q[k])), Math.max(...at.map((q) => q[k]))];
      return [lo - (hi - lo) * 0.05, hi + (hi - lo) * 0.05];
    };
    const [[x0, x1], [y0, y1]] = [side(0), side(1)];
    if (!(x1 - x0 > 1e-9) || !(y1 - y0 > 1e-9)) throw new Error('A patch needs three points at least that do not lie in a line.');
    base = planeSurface(fromPlane(pl, [x0, y0, 0]), fromPlane(pl, [x1, y0, 0]), fromPlane(pl, [x1, y1, 0]), fromPlane(pl, [x0, y1, 0]));
  }
  const spans = [spansU, spansV].map((k) => Math.max(1, Math.min(40, Math.round(k)))) as [number, number];
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(base), surfaceDomainV(base)];
  const [U, V] = [evenly(spans[0], u0, u1), evenly(spans[1], v0, v1)];
  const net = carried(base, U, V);
  const [nu, nv] = [net.length, (net[0] as Vec3[]).length];
  const n = nu * nv;
  const A = new Float64Array(n * n);
  const B = new Float64Array(n * 3);
  const first: NurbsSurface = { degreeU: DEGREE, degreeV: DEGREE, knotsU: U, knotsV: V, points: net, weights: net.map((r) => r.map(() => 1)) };
  for (const p of points) {
    const [u, v] = surfaceClosest(first, p);
    const off = sub(p, surfacePoint(first, u, v));
    const [a, b] = [weightsAt(U, u), weightsAt(V, v)];
    const row = a.w.flatMap((x, i) => b.w.map((y, j) => [(a.first + i) * nv + b.first + j, x * y] as const));
    for (const [i, x] of row) {
      for (const [j, y] of row) if (j <= i) A[i * n + j] = (A[i * n + j] as number) + x * y;
      for (let c = 0; c < 3; c++) B[i * 3 + c] = (B[i * 3 + c] as number) + x * (off[c] as number);
    }
  }
  // How a sheet resists: every three control points in a row want to lie in a line, every four in a square not to twist.
  const hold = 1e-5 * Math.max(0.001, stiffness) * Math.max(1, points.length / n);
  const bend = (parts: readonly (readonly [number, number])[], by: number): void => {
    for (const [i, x] of parts) for (const [j, y] of parts) if (j <= i) A[i * n + j] = (A[i * n + j] as number) + by * x * y;
  };
  const at = (i: number, j: number): number => i * nv + j;
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      if (i > 0 && i < nu - 1)
        bend(
          [
            [at(i - 1, j), 1],
            [at(i, j), -2],
            [at(i + 1, j), 1],
          ],
          hold,
        );
      if (j > 0 && j < nv - 1)
        bend(
          [
            [at(i, j - 1), 1],
            [at(i, j), -2],
            [at(i, j + 1), 1],
          ],
          hold,
        );
      if (i > 0 && j > 0)
        bend(
          [
            [at(i, j), 1],
            [at(i - 1, j), -1],
            [at(i, j - 1), -1],
            [at(i - 1, j - 1), 1],
          ],
          hold * 2,
        );
      // (A hair of pull towards where it began, so that no part hangs on nothing.)
      A[at(i, j) * n + at(i, j)] = (A[at(i, j) * n + at(i, j)] as number) + hold * 1e-6;
    }
  const X = settled(A, n, B);
  return { ...first, points: net.map((r, i) => r.map((p, j) => [0, 1, 2].map((c) => (p[c] as number) + (X[at(i, j) * 3 + c] as number)) as unknown as Vec3)) };
}
/** How far a sheet passes from the points it was laid over, at most. */
export const missedBy = (s: NurbsSurface, points: readonly Vec3[]): number =>
  Math.sqrt(
    points.reduce((most, p) => {
      const d = sub(surfacePoint(s, ...surfaceClosest(s, p)), p);
      return Math.max(most, dot(d, d));
    }, 0),
  );
