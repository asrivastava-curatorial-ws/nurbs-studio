/**
 * Snaps that depend on where things meet and on the point before: where two curves cross, the
 * foot of a perpendicular dropped on a curve, and where a line from a point touches one.
 */
import { cross, curveDerivs, curveDomain, curvePoint, dist, dot, length, type NurbsCurve, sub, type Vec3 } from './core';

const held = (t: number, a: number, b: number): number => Math.min(b, Math.max(a, t));

/** Where two curves come together near a parameter of each, and how far apart they still are there. */
export function meetNear(p: NurbsCurve, s0: number, q: NurbsCurve, t0: number): { point: Vec3; gap: number } {
  const [[a0, a1], [b0, b1]] = [curveDomain(p), curveDomain(q)];
  let [s, t] = [s0, t0];
  for (let k = 0; k < 40; k++) {
    const [x, dx] = curveDerivs(p, s, 1) as [Vec3, Vec3];
    const [y, dy] = curveDerivs(q, t, 1) as [Vec3, Vec3];
    const r = sub(x, y);
    // The nearest places of the two tangent lines (least squares), taken again until nothing moves.
    const [aa, ab, bb] = [dot(dx, dx), dot(dx, dy), dot(dy, dy)];
    const [u, v] = [-dot(dx, r), dot(dy, r)];
    const det = aa * bb - ab * ab;
    if (Math.abs(det) < 1e-18 * Math.max(1, aa * bb)) break;
    const [ds, dt] = [(u * bb + v * ab) / det, (v * aa + u * ab) / det];
    const [ns, nt] = [held(s + ds, a0, a1), held(t + dt, b0, b1)];
    const moved = Math.abs(ns - s) / (a1 - a0) + Math.abs(nt - t) / (b1 - b0);
    [s, t] = [ns, nt];
    if (moved < 1e-15) break;
  }
  const x = curvePoint(p, s);
  return { point: x, gap: dist(x, curvePoint(q, t)) };
}

function roots(c: NurbsCurve, f: (t: number) => number): number[] {
  const [t0, t1] = curveDomain(c);
  const n = Math.max(60, c.points.length * 16);
  const out: number[] = [];
  let [a, fa] = [t0, f(t0)];
  if (fa === 0) out.push(a);
  for (let i = 1; i <= n; i++) {
    const b = t0 + ((t1 - t0) * i) / n;
    const fb = f(b);
    if (fb === 0) out.push(b);
    else if (fa * fb < 0) {
      let [lo, hi, flo] = [a, b, fa];
      for (let k = 0; k < 60; k++) {
        const m = (lo + hi) / 2;
        const fm = f(m);
        if (fm * flo > 0) [lo, flo] = [m, fm];
        else hi = m;
      }
      out.push((lo + hi) / 2);
    }
    [a, fa] = [b, fb];
  }
  return out;
}
/** The points of a curve that a perpendicular from a point falls on. */
export const perpendicularFeet = (c: NurbsCurve, from: Vec3): Vec3[] =>
  roots(c, (t) => {
    const [p, d] = curveDerivs(c, t, 1) as [Vec3, Vec3];
    return dot(sub(p, from), d);
  }).map((t) => curvePoint(c, t));
/** The points where a line from a point touches a curve, seen along a direction. */
export const tangentPoints = (c: NurbsCurve, from: Vec3, along: Vec3): Vec3[] =>
  c.degree < 2
    ? []
    : roots(c, (t) => {
        const [p, d] = curveDerivs(c, t, 1) as [Vec3, Vec3];
        return dot(cross(sub(p, from), d), along);
      })
        .map((t) => curvePoint(c, t))
        .filter((p) => length(sub(p, from)) > 1e-9);

/** A straight piece of something drawn, near the pointer: its ends, and the curve it is a piece of (with the parameters of the ends) where there is one. */
export interface NearPiece {
  readonly line: number;
  readonly index: number;
  readonly a: Vec3;
  readonly b: Vec3;
  readonly curve?: NurbsCurve;
  readonly t?: readonly [number, number];
}
/** Where pieces cross near a place of the screen: the crossing nearest the pointer, exact where they are pieces of curves. */
export function crossingNear(pieces: readonly NearPiece[], onScreen: (p: Vec3) => readonly [number, number], x: number, y: number, reach: number, pixel: number): { at: Vec3; d: number } | null {
  let best: { at: Vec3; d: number } | null = null;
  const flat = pieces.map((p) => [onScreen(p.a), onScreen(p.b)] as const);
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  for (let i = 0; i < pieces.length; i++)
    for (let j = i + 1; j < pieces.length; j++) {
      const [p, q] = [pieces[i] as NearPiece, pieces[j] as NearPiece];
      if (p.line === q.line && Math.abs(p.index - q.index) < 2) continue;
      const [[a, b], [c, d]] = [flat[i] as (typeof flat)[number], flat[j] as (typeof flat)[number]];
      const det = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      if (Math.abs(det) < 1e-9) continue;
      const s = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / det;
      const t = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / det;
      if (s < -0.05 || s > 1.05 || t < -0.05 || t > 1.05) continue;
      const off = Math.hypot(mix(a[0], b[0], s) - x, mix(a[1], b[1], s) - y);
      if (off > reach || (best && off >= best.d)) continue;
      const on = (n: NearPiece, k: number): Vec3 => [0, 1, 2].map((e) => mix(n.a[e] as number, n.b[e] as number, k)) as unknown as Vec3;
      if (p.curve && q.curve && p.t && q.t) {
        const met = meetNear(p.curve, mix(p.t[0], p.t[1], held(s, 0, 1)), q.curve, mix(q.t[0], q.t[1], held(t, 0, 1)));
        if (met.gap <= Math.max(1e-7, pixel * 1e-3)) best = { at: met.point, d: off };
      } else if (dist(on(p, s), on(q, t)) <= pixel * 0.75) best = { at: on(p, s), d: off };
    }
  return best;
}
