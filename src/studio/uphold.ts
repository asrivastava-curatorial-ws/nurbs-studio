/**
 * What some objects are held to, kept after every change to the model: a SubD made symmetric
 * stays symmetric when its points are moved, and a SubD-friendly curve keeps its ends free of
 * curvature.  The session passes every new state of the model through here.
 */
import { curvePoint, divideByLength, interpolate, type NurbsCurve, type Vec3 } from '../lib/nurbs/core';
import type { ModelObject } from '../lib/nurbs/model';
import { keepSymmetric } from '../lib/nurbs/poly-tools';
import type { Doc } from './types';

/** Whether a curve is of the kind SubD edges are: degree 3, not rational, with even knots, and long enough to have ends to hold. */
export function isFriendlyShape(c: NurbsCurve): boolean {
  if (c.degree !== 3 || c.points.length < 5 || c.weights.some((w) => Math.abs(w - 1) > 1e-12)) return false;
  const inner = c.knots.slice(3, c.knots.length - 3);
  const step = (inner[1] as number) - (inner[0] as number);
  return inner.every((k, i) => i === 0 || Math.abs(k - (inner[i - 1] as number) - step) <= 1e-9 * Math.max(1, Math.abs(step)));
}
const third = (end: Vec3, inner: Vec3): Vec3 => [(2 * end[0] + inner[0]) / 3, (2 * end[1] + inner[1]) / 3, (2 * end[2] + inner[2]) / 3];
/** Whether the ends of such a curve are free of curvature: each second point a third of the way from the end to the point after. */
export function hasFreeEnds(c: NurbsCurve, tolerance = 1e-9): boolean {
  const p = c.points;
  const n = p.length;
  const near = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tolerance * Math.max(1, Math.hypot(...(p[0] as Vec3)), Math.hypot(...(p[n - 1] as Vec3)));
  return near(p[1] as Vec3, third(p[0] as Vec3, p[2] as Vec3)) && near(p[n - 2] as Vec3, third(p[n - 1] as Vec3, p[n - 3] as Vec3));
}
/** The curve with its second and last-but-one points put where its ends are free of curvature. */
export function withFreeEnds(c: NurbsCurve): NurbsCurve {
  const points = c.points.map((q) => [...q] as Vec3);
  const n = points.length;
  points[1] = third(points[0] as Vec3, points[2] as Vec3);
  points[n - 2] = third(points[n - 1] as Vec3, points[n - 3] as Vec3);
  return { ...c, points };
}

/** A curve made again as a degree 3 curve of so many points with even knots and ends free of curvature: the kind SubD edges are. */
export function friendlyCurve(c: NurbsCurve, count: number): NurbsCurve {
  const n = Math.max(5, Math.round(count));
  const knots = [0, 0, 0, 0, ...Array.from({ length: n - 4 }, (_, i) => i + 1), n - 3, n - 3, n - 3, n - 3].map((k) => k / (n - 3));
  // Through points of the curve at the places the new control points govern, measured along its length.
  const params = Array.from({ length: n }, (_, i) => ((knots[i + 1] as number) + (knots[i + 2] as number) + (knots[i + 3] as number)) / 3);
  const us = divideByLength(c, 240);
  const at = (share: number) => {
    const x = Math.min(239.999999, Math.max(0, share * 240));
    const i = Math.floor(x);
    return curvePoint(c, (us[i] as number) + ((us[i + 1] as number) - (us[i] as number)) * (x - i));
  };
  return withFreeEnds(interpolate(params.map(at), 3, params, knots));
}

/** The model with what is held kept: `before` is the model as it was. */
export function uphold(before: Doc, after: Doc): Doc {
  if (!after.objects.some((o) => o.friendly || o.subd?.symmetry)) return after;
  let was: Map<string, ModelObject> | null = null;
  let changed = false;
  const objects = after.objects.map((o) => {
    if (!o.friendly && !o.subd?.symmetry) return o;
    was ??= new Map(before.objects.map((x) => [x.id, x] as const));
    const old = was.get(o.id);
    if (o.friendly && o.curve && o.curve !== old?.curve) {
      // A curve that is no longer of the kind is no longer held.
      if (!isFriendlyShape(o.curve)) {
        changed = true;
        const { friendly: _, ...free } = o;
        return free;
      }
      if (!hasFreeEnds(o.curve)) {
        changed = true;
        return { ...o, curve: withFreeEnds(o.curve) };
      }
      return o;
    }
    const sym = o.subd?.symmetry;
    // Moved as a whole, its symmetry moved with it: only points moved on their own are followed by their images.
    if (sym && old?.subd && old.subd.symmetry === sym && old.subd.cage !== o.subd?.cage && o.subd) {
      const cage = keepSymmetric(old.subd.cage, o.subd.cage, sym, Math.max(after.tolerance, 1e-9));
      if (cage !== o.subd.cage) {
        changed = true;
        return { ...o, subd: { ...o.subd, cage } };
      }
    }
    return o;
  });
  return changed ? { ...after, objects } : after;
}
