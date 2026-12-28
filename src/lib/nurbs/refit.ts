/**
 * Curves made simpler without changing where they run: refitted with fewer control points
 * between their corners, or taken apart into the lines and arcs they really are and put together
 * again (FitCrv, SimplifyCrv).
 */
import { curveDomain, curveTangent, dist, dot, joinCurves, line, type NurbsCurve, polyline, type Vec3 } from './core';
import { circleOf, lineOf } from './extra';
import { arcIn, curveEndPoint, curveStartPoint, fitCurve, joints, kinks, samples, shatter, simplifyPolyline } from './more';

/** A curve with as few control points as keep it within a tolerance; corners that turn by more than an angle (radians) stay corners, and 0 smooths them all. */
export function refitted(c: NurbsCurve, degree: number, tolerance: number, corner: number): NurbsCurve {
  const [a, b] = curveDomain(c);
  const cuts =
    corner <= 0
      ? []
      : c.degree === 1
        ? c.knots.slice(2, -2).filter((k, i, all) => k > a + 1e-9 && k < b - 1e-9 && (i === 0 || k > (all[i - 1] as number) + 1e-12) && turnAt(c, k) > corner)
        : kinks(c, corner);
  const pieces = (cuts.length ? shatter(c, cuts) : [c]).map((p) => {
    if (p.degree === 1 && p.points.length === 2) return p;
    const pts = samples(p, 16).map((s) => s.p);
    return fitCurve(pts, Math.max(1, Math.min(degree, pts.length - 1)), tolerance);
  });
  return pieces.length === 1 ? (pieces[0] as NurbsCurve) : whole(pieces, c);
}
const turnAt = (c: NurbsCurve, t: number): number => {
  const [a, b] = curveDomain(c);
  const e = (b - a) * 1e-7;
  return Math.acos(Math.max(-1, Math.min(1, dot(curveTangent(c, t - e), curveTangent(c, t + e)))));
};
/** Pieces in a row as one curve again; the curve they came from where they no longer meet. */
const whole = (pieces: readonly NurbsCurve[], from: NurbsCurve): NurbsCurve => {
  const joined = joinCurves(pieces, 1e-6);
  return joined.length === 1 ? (joined[0] as NurbsCurve) : from;
};

/** What SimplifyCurve can be told not to do, as numbers that are added together. */
export const KEEP = { knots: 1, lines: 2, arcs: 4, weights: 8, joins: 16, merge: 32 } as const;

/** A curve as the lines and arcs it is made of where it is, neighbours that go on in one line or round one circle made one; null when it is as simple as it can be. */
export function simplified(c: NurbsCurve, tolerance: number, keep = 0): NurbsCurve | null {
  if (c.degree === 1) {
    if (keep & KEEP.merge) return null;
    const fewer = simplifyPolyline([...c.points], tolerance);
    // A closed one may go straight on through where it starts.
    if (fewer.length > 3 && dist(fewer[0] as Vec3, fewer[fewer.length - 1] as Vec3) < 1e-9) {
      const [before, at, after] = [fewer[fewer.length - 2] as Vec3, fewer[0] as Vec3, fewer[1] as Vec3];
      if (simplifyPolyline([before, at, after], tolerance).length === 2) fewer.splice(0, fewer.length, ...[...fewer.slice(1, -1), after]);
    }
    return fewer.length < c.points.length && fewer.length > 1 ? polyline(fewer) : null;
  }
  const cuts = keep & KEEP.knots ? [] : joints(c);
  const pieces = cuts.length ? shatter(c, cuts) : [c];
  let changed = false;
  type Piece = { curve: NurbsCurve; line?: true; arc?: { centre: Vec3; radius: number; normal: Vec3 } };
  const plain = pieces.map((p): Piece => {
    const straight = keep & KEEP.lines ? null : lineOf(p, tolerance);
    if (straight) {
      if (p.degree !== 1 || p.points.length !== 2) changed = true;
      return { curve: line(...straight), line: true };
    }
    const round = keep & KEEP.arcs ? null : circleOf(p, tolerance);
    if (round) {
      const made = arcIn(round.plane, round.radius, round.a0, round.a1);
      if (p.degree !== 2 || p.points.length !== made.points.length) changed = true;
      return { curve: made, arc: { centre: round.plane.o, radius: round.radius, normal: round.plane.z } };
    }
    const w = p.weights[0] as number;
    if (!(keep & KEEP.weights) && w !== 1 && p.weights.every((x) => Math.abs(x - w) < 1e-12)) {
      changed = true;
      return { curve: { ...p, weights: p.weights.map(() => 1) } };
    }
    return { curve: p };
  });
  if (!(keep & KEEP.merge))
    for (let i = 0; i + 1 < plain.length; ) {
      const [p, q] = [plain[i] as Piece, plain[i + 1] as Piece];
      let one: Piece | null = null;
      if (p.line && q.line) {
        const [a, b] = [curveStartPoint(p.curve), curveEndPoint(q.curve)];
        if (dist(a, b) > tolerance && simplifyPolyline([a, curveEndPoint(p.curve), b], tolerance).length === 2) one = { curve: line(a, b), line: true };
      } else if (p.arc && q.arc && dist(p.arc.centre, q.arc.centre) < tolerance && Math.abs(p.arc.radius - q.arc.radius) < tolerance && dot(p.arc.normal, q.arc.normal) > 1 - 1e-9) {
        const both = circleOf(whole([p.curve, q.curve], p.curve), tolerance);
        if (both) one = { curve: arcIn(both.plane, both.radius, both.a0, both.a1), arc: p.arc };
      }
      if (one) {
        plain.splice(i, 2, one);
        changed = true;
      } else i++;
    }
  if (!changed) return null;
  const made =
    plain.length === 1
      ? (plain[0] as Piece).curve
      : whole(
          plain.map((p) => p.curve),
          c,
        );
  // Lines and arcs joined to one curve are kept in one degree: it may be what it was all along.
  const same =
    made.degree === c.degree &&
    made.points.length === c.points.length &&
    made.points.every((p, k) => dist(p, c.points[k] as Vec3) < 1e-9 && Math.abs((made.weights[k] as number) - (c.weights[k] as number)) < 1e-9);
  return same ? null : made;
}
