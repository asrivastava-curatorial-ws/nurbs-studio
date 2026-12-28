/** Rules that carry every point of space somewhere else: swirls, wrappings onto surfaces, stretchings. */
import { add, dot, length, type NurbsSurface, scale, sub, surfaceDerivs, surfaceNormal, surfacePoint, type Vec3 } from './core';
import { uvAt } from './graph-solids';
import { fromPlane, type Plane, surfaceClosest, toPlane } from './more';

export type Rule = (p: Vec3) => Vec3;

/** A point over a surface by shares of u and v and a height off it; past its edges it runs on straight. */
export function overSurface(s: NurbsSurface, u: number, v: number, h: number): Vec3 {
  const inside = (t: number) => Math.max(0, Math.min(1, t));
  const [a, b] = uvAt(s, inside(u), inside(v));
  let p = surfacePoint(s, a, b);
  const n = surfaceNormal(s, a, b);
  if (u < 0 || u > 1 || v < 0 || v > 1) {
    const [, su, sv] = surfaceDerivs(s, a, b);
    const [u0] = uvAt(s, 0, 0);
    const [u1] = uvAt(s, 1, 0);
    const [, v0] = uvAt(s, 0, 0);
    const [, v1] = uvAt(s, 0, 1);
    p = add(p, add(scale(su, (u - inside(u)) * (u1 - u0)), scale(sv, (v - inside(v)) * (v1 - v0))));
  }
  return add(p, scale(n, h));
}

/** Swirled about a plane's origin: by the whole angle within the first radius, less and less from there to the second, not at all beyond. */
export function maelstrom(pl: Plane, r0: number, r1: number, angle: number): Rule {
  if (Math.abs(r1 - r0) < 1e-12) throw new Error('The two radii must differ.');
  return (p) => {
    const q = toPlane(pl, p);
    const t = Math.max(0, Math.min(1, (Math.hypot(q[0], q[1]) - r0) / (r1 - r0)));
    const w = angle * (1 - t * t * (3 - 2 * t));
    return fromPlane(pl, [q[0] * Math.cos(w) - q[1] * Math.sin(w), q[0] * Math.sin(w) + q[1] * Math.cos(w), q[2]]);
  };
}
/** How long a surface's whole u and v would be, if it ran on everywhere as it does at a place. */
const sizes = (s: NurbsSurface, p: readonly number[]): [number, number] => {
  const [, su, sv] = surfaceDerivs(s, ...uvAt(s, p[0] as number, p[1] as number));
  const [[u0, v0], [u1, v1]] = [uvAt(s, 0, 0), uvAt(s, 1, 1)];
  return [(length(su) || 1) * (u1 - u0), (length(sv) || 1) * (v1 - v0)];
};
/** What lies round a plane's origin laid over a surface, from a place of it on (shares of u and v), turned and sized. */
export function splop(pl: Plane, s: NurbsSurface, at: readonly number[], turn: number, size: number): Rule {
  const [lu, lv] = sizes(s, at);
  return (p) => {
    const q = toPlane(pl, p);
    const [x, y] = [(q[0] * Math.cos(turn) - q[1] * Math.sin(turn)) * size, (q[0] * Math.sin(turn) + q[1] * Math.cos(turn)) * size];
    return overSurface(s, (at[0] as number) + x / lu, (at[1] as number) + y / lv, q[2] * size);
  };
}
/** What lies along one surface laid along another, a place of the first going to a place of the second. */
export function sporph(s0: NurbsSurface, p0: readonly number[], s1: NurbsSurface, p1: readonly number[]): Rule {
  const [a0, a1] = [sizes(s0, p0), sizes(s1, p1)];
  const [[u0, v0], [u1, v1]] = [uvAt(s0, 0, 0), uvAt(s0, 1, 1)];
  return (p) => {
    const [u, v] = surfaceClosest(s0, p);
    const h = dot(sub(p, surfacePoint(s0, u, v)), surfaceNormal(s0, u, v));
    const [fu, fv] = [(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)];
    return overSurface(s1, (p1[0] as number) + ((fu - (p0[0] as number)) * a0[0]) / a1[0], (p1[1] as number) + ((fv - (p0[1] as number)) * a0[1]) / a1[1], h);
  };
}
/** What lies along a line made so long; what lies beyond its end moves on by the difference. */
export function stretching(p0: Vec3, p1: Vec3, to: number): Rule {
  const l = length(sub(p1, p0));
  if (l < 1e-12) throw new Error('The axis has no length.');
  const d = scale(sub(p1, p0), 1 / l);
  const k = to / l;
  return (p) => add(p, scale(d, (k - 1) * Math.max(0, Math.min(l, dot(sub(p, p0), d)))));
}
