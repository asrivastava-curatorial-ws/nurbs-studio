/**
 * Circles that touch curves, and spheres through points: what the Tangent, FitPoints and 4Point
 * ways of drawing round things are worked out with.
 */
import { add, circleThrough, closestParam, curveDerivs, curveDomain, curvePoint, dist, dot, length, type NurbsCurve, scale, sub, unit, type Vec3 } from './core';
import { fromPlane, type Plane, toPlane } from './more';
import { solveLeast } from './round';

export interface Touching {
  readonly centre: Vec3;
  readonly radius: number;
  /** Where it touches each curve. */
  readonly at: readonly Vec3[];
}

/**
 * The circle in a plane that touches curves near the points they were picked at: three curves;
 * two and a radius; or two, the first exactly where it was picked (`hold`).
 */
export function circleTouching(curves: readonly NurbsCurve[], picks: readonly Vec3[], pl: Plane, o: { readonly radius?: number; readonly hold?: boolean } = {}): Touching | null {
  const flat = curves.map((c): NurbsCurve => ({ ...c, points: c.points.map((p) => [toPlane(pl, p)[0], toPlane(pl, p)[1], 0] as Vec3) }));
  const near = picks.map((p): Vec3 => [toPlane(pl, p)[0], toPlane(pl, p)[1], 0]);
  const t0 = flat.map((c, i) => closestParam(c, near[i] as Vec3));
  const feet = flat.map((c, i) => curvePoint(c, t0[i] as number));
  const size = Math.max(1e-9, ...feet.map((p) => dist(p, feet[0] as Vec3)), ...flat.flatMap((c) => c.points.map((p) => dist(p, c.points[0] as Vec3))));
  const starts: [number, number, number][] = [];
  if (feet.length >= 3) {
    const c = circleThrough(feet[0] as Vec3, feet[1] as Vec3, feet[2] as Vec3);
    if (c) starts.push([c.center[0], c.center[1], c.radius]);
    const m = scale(
      feet.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
      1 / feet.length,
    );
    starts.push([m[0], m[1], feet.reduce((s, p) => s + dist(p, m), 0) / feet.length]);
  } else {
    // Off the first curve on either side, by the radius asked for or by what lies between the picks.
    const r = o.radius ?? Math.max(size * 0.01, dist(feet[0] as Vec3, feet[1] as Vec3) / 2);
    const [, d] = curveDerivs(flat[0] as NurbsCurve, t0[0] as number, 1) as [Vec3, Vec3];
    const n: Vec3 = length(d) > 1e-12 ? unit([-d[1], d[0], 0]) : [0, 1, 0];
    for (const s of [1, -1]) starts.push([(feet[0] as Vec3)[0] + n[0] * r * s, (feet[0] as Vec3)[1] + n[1] * r * s, r]);
    const m = scale(add(feet[0] as Vec3, feet[1] as Vec3), 0.5);
    for (const s of [1, -1]) starts.push([m[0] + n[0] * r * s, m[1] + n[1] * r * s, r]);
  }
  let best: { found: Touching; far: number } | null = null;
  for (const start of starts) {
    // Unknown: the centre, the radius when it is not told, and where along each curve it touches.
    const x = [start[0], start[1], ...(o.radius === undefined ? [start[2]] : []), ...t0.filter((_, i) => !(o.hold && i === 0))];
    const read = (v: readonly number[]) => {
      let k = 2;
      const r = o.radius ?? (v[k++] as number);
      const ts = t0.map((t, i) => (o.hold && i === 0 ? t : (v[k++] as number)));
      return { c: [v[0] as number, v[1] as number, 0] as Vec3, r, ts };
    };
    const off = (v: readonly number[]): number[] => {
      const { c, r, ts } = read(v);
      return ts.flatMap((t, i) => {
        const k = flat[i] as NurbsCurve;
        const [a, b] = curveDomain(k);
        const [p, d] = curveDerivs(k, Math.min(b, Math.max(a, t)), 1) as [Vec3, Vec3];
        const l = length(d) || 1;
        return [dot(sub(c, p), d) / l, dist(c, p) - r];
      });
    };
    let f = off(x);
    const sum = (v: readonly number[]) => v.reduce((s, q) => s + q * q, 0);
    for (let step = 0; step < 60 && sum(f) > (1e-12 * size) ** 2; step++) {
      const J: number[][] = f.map(() => []);
      for (let k = 0; k < x.length; k++) {
        const span = k < x.length - t0.length + (o.hold ? 1 : 0) ? size : 1;
        const h = 1e-7 * span;
        const up = off(x.map((q, i) => (i === k ? q + h : q)));
        const down = off(x.map((q, i) => (i === k ? q - h : q)));
        for (const [i, row] of J.entries()) row.push(((up[i] as number) - (down[i] as number)) / (2 * h));
      }
      const move = solveLeast(
        J,
        f.map((q) => -q),
      );
      if (!move) break;
      let k = 1;
      let next = x.map((q, i) => q + (move[i] as number));
      let g = off(next);
      while (sum(g) > sum(f) && k > 1e-4) {
        k /= 2;
        next = x.map((q, i) => q + k * (move[i] as number));
        g = off(next);
      }
      if (sum(g) >= sum(f)) break;
      next.forEach((q, i) => {
        x[i] = q;
      });
      f = g;
    }
    if (Math.sqrt(sum(f)) > 1e-7 * size) continue;
    const { c, r, ts } = read(x);
    if (!(r > 1e-9 * size) || r > 1e6 * size) continue;
    const at = ts.map((t, i) => {
      const [a, b] = curveDomain(flat[i] as NurbsCurve);
      return curvePoint(flat[i] as NurbsCurve, Math.min(b, Math.max(a, t)));
    });
    const far = at.reduce((s, p, i) => s + dist(p, near[i] as Vec3), 0);
    if (!best || far < best.far - 1e-9) best = { found: { centre: fromPlane(pl, c), radius: r, at: at.map((p) => fromPlane(pl, p)) }, far };
  }
  return best?.found ?? null;
}

/** The sphere nearest a set of points (through all of them when there are four). */
export function sphereThrough(points: readonly Vec3[]): { centre: Vec3; radius: number; off: number } | null {
  if (points.length < 4) return null;
  const m = scale(
    points.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
    1 / points.length,
  );
  const size = Math.max(...points.map((p) => dist(p, m)));
  if (size < 1e-12) return null;
  const q = points.map((p) => scale(sub(p, m), 1 / size));
  const x = solveLeast(
    q.map((p) => [2 * p[0], 2 * p[1], 2 * p[2], 1]),
    q.map((p) => dot(p, p)),
  );
  if (!x) return null;
  const c: Vec3 = [x[0] as number, x[1] as number, x[2] as number];
  const r2 = (x[3] as number) + dot(c, c);
  // Points of one plane lie on spheres without end.
  if (!(r2 > 0) || !Number.isFinite(r2) || Math.sqrt(r2) > 1e5) return null;
  const [centre, radius] = [add(m, scale(c, size)), Math.sqrt(r2) * size];
  return { centre, radius, off: Math.max(...points.map((p) => Math.abs(dist(p, centre) - radius))) };
}
