/** Cubic curves through points, with the ways they set out and arrive, or closed all the way round. */
import { add, basisFuns, dist, dot, interpolate, type NurbsCurve, scale, sub, unit, type Vec3 } from './core';
import { closedThrough } from './extra';

/** How the parameters are spaced from point to point: evenly, by distance, or by the root of the distance. */
export type KnotStyle = 'uniform' | 'chord' | 'root';

const spacing = (p: readonly Vec3[], style: KnotStyle): number[] => {
  const u = [0];
  for (let i = 1; i < p.length; i++) {
    const d = dist(p[i] as Vec3, p[i - 1] as Vec3);
    u.push((u[i - 1] as number) + Math.max(1e-12, style === 'uniform' ? 1 : style === 'root' ? Math.sqrt(d) : d));
  }
  return u;
};

/** A curve of a degree through points, its parameters spaced in one of three ways (0 even, 1 by distance, 2 by its root); periodic, it closes on itself without a kink. */
export function curveThrough(points: readonly Vec3[], degree: number, periodic: boolean, style: number): NurbsCurve {
  const p = points.filter((q, i) => i === 0 || dist(q, points[i - 1] as Vec3) > 1e-12);
  if (periodic) {
    const round = p.length > 1 && dist(p[0] as Vec3, p[p.length - 1] as Vec3) < 1e-9 ? p.slice(0, -1) : p;
    if (round.length < 3) throw new Error('A curve that runs round needs three different points at least.');
    return closedThrough(round, Math.max(2, degree));
  }
  const u = spacing(p, style === 0 ? 'uniform' : style === 2 ? 'root' : 'chord');
  const last = u[u.length - 1] as number;
  return interpolate(
    p,
    Math.max(1, degree),
    u.map((t) => t / last),
  );
}

/** Solves a·x(i−1) + b·x(i) + c·x(i+1) = d for points. */
function threeWide(a: number[], b: number[], c: number[], d: Vec3[]): Vec3[] {
  const n = d.length;
  const [cc, dd] = [new Array<number>(n).fill(0), new Array<Vec3>(n)];
  for (let i = 0; i < n; i++) {
    const m = (b[i] as number) - (i ? (a[i] as number) * (cc[i - 1] as number) : 0);
    cc[i] = (c[i] as number) / m;
    dd[i] = scale(i ? sub(d[i] as Vec3, scale(dd[i - 1] as Vec3, a[i] as number)) : (d[i] as Vec3), 1 / m);
  }
  for (let i = n - 2; i >= 0; i--) dd[i] = sub(dd[i] as Vec3, scale(dd[i + 1] as Vec3, cc[i] as number));
  return dd;
}

/**
 * The cubic through points whose bending runs on smoothly at each.  `start` and `end` are the
 * ways it sets out and arrives; an end without one is left straight.
 */
export function splineThrough(points: readonly Vec3[], o: { readonly start?: Vec3 | null; readonly end?: Vec3 | null; readonly style?: KnotStyle } = {}): NurbsCurve {
  const p = points.filter((q, i) => i === 0 || dist(q, points[i - 1] as Vec3) > 1e-12);
  const n = p.length;
  if (n < 2) throw new Error('Two points at least are needed.');
  const u = spacing(p, o.style ?? 'chord');
  const last = u[n - 1] as number;
  const U = [0, 0, 0, ...u, last, last, last];
  const way = (v: Vec3, a: number, b: number): Vec3 => {
    // As fast as the curve goes there on the whole: the distance over the parameters.
    const d = dist(p[a] as Vec3, p[b] as Vec3) / Math.abs((u[b] as number) - (u[a] as number));
    return scale(unit(v), d);
  };
  const [a, b, c, d]: [number[], number[], number[], Vec3[]] = [[0], [1], [0], []];
  const [q0, q1] = [p[0] as Vec3, p[n - 1] as Vec3];
  const h0 = u[1] as number;
  const h1 = last - (u[n - 2] as number);
  if (o.start && dot(o.start, o.start) > 0) d.push(add(q0, scale(way(o.start, 0, 1), h0 / 3)));
  else {
    // No bending at the end: (P2 − P1)/(u2 − u0) = (P1 − P0)/(u1 − u0).
    const l = (u[Math.min(2, n - 1)] as number) || h0;
    b[0] = 1 / l + 1 / h0;
    c[0] = -1 / l;
    d.push(scale(q0, 1 / h0));
  }
  for (let k = 1; k < n - 1; k++) {
    const N = basisFuns(3 + k, u[k] as number, 3, U);
    a.push(N[0] as number);
    b.push(N[1] as number);
    c.push(N[2] as number);
    d.push(p[k] as Vec3);
  }
  a.push(0);
  b.push(1);
  c.push(0);
  if (o.end && dot(o.end, o.end) > 0) d.push(sub(q1, scale(way(o.end, n - 1, n - 2), h1 / 3)));
  else {
    const l = last - (u[Math.max(0, n - 3)] as number) || h1;
    a[n - 1] = -1 / l;
    b[n - 1] = 1 / l + 1 / h1;
    d.push(scale(q1, 1 / h1));
  }
  const inner = threeWide(a, b, c, d);
  const all = [q0, ...inner, q1];
  return { degree: 3, knots: U, points: all, weights: all.map(() => 1) };
}
