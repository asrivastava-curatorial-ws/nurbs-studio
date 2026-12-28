/**
 * The finer ways of shaping curves and surfaces that commands offer as options: offsets with
 * round, smooth or cut corners, corners inside one curve rounded or cut, curves lengthened to a
 * point or to a boundary, and surfaces matched and blended with their bend as well as their
 * direction.
 */
import {
  add,
  arc,
  closestParam,
  cross,
  curveDomain,
  curveFillet,
  curvePoint,
  curveTangent,
  dist,
  dot,
  joinCurves,
  length,
  line,
  type NurbsCurve,
  type NurbsSurface,
  reverseCurve,
  scale,
  splitCurve,
  sub,
  unit,
  type Vec3,
} from './core';
import {
  alike,
  blendCurve,
  chamferCurves,
  curveCurveIntersections,
  curveEndPoint,
  curveStartPoint,
  edgeRows,
  extendCurve,
  isClosedCurve,
  joints,
  offsetCurve,
  type Plane,
  shatter,
  surfaceClosest,
  surfaceCurvature,
} from './more';
import { type Edge, edgeFirst, matchSurface } from './srftools';

export type Corner = 'Sharp' | 'Round' | 'Smooth' | 'Chamfer';
/** A curve in the pieces it was joined from: arcs among them stay arcs. */
const between = (c: NurbsCurve): NurbsCurve[] => {
  const cuts = c.degree === 1 ? c.knots.slice(2, -2) : joints(c);
  return cuts.length ? shatter(c, cuts) : [c];
};

/** A copy of a curve at a distance in a plane, its outer corners sharp, round, smooth or cut across; inner ones end where the pieces cross. */
export function offsetWith(c: NurbsCurve, d: number, pl: Plane, how: Corner = 'Sharp'): NurbsCurve[] {
  const pieces = between(c);
  if (pieces.length === 1) return [offsetCurve(c, d, pl)];
  const closed = isClosedCurve(c);
  const offs: (NurbsCurve | null)[] = pieces.map((p) => {
    try {
      return offsetCurve(p, d, pl);
    } catch {
      // An arc smaller than the distance goes: its neighbours meet instead.
      return null;
    }
  });
  const alive = offs.flatMap((o, i) => (o ? [{ curve: o, piece: pieces[i] as NurbsCurve }] : []));
  if (!alive.length) throw new Error('That distance is more than the curve has room for on that side.');
  const out: NurbsCurve[] = [];
  const n = alive.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < n; i++) out.push((alive[i] as { curve: NurbsCurve }).curve);
  const fills: (NurbsCurve | null)[] = new Array(n).fill(null);
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    if (i === j) break;
    const [a, b] = [out[i] as NurbsCurve, out[j] as NurbsCurve];
    const [pa, pb] = [(alive[i] as { piece: NurbsCurve }).piece, (alive[j] as { piece: NurbsCurve }).piece];
    const at = curveEndPoint(pa);
    const [t0, t1] = [curveTangent(pa, curveDomain(pa)[1]), curveTangent(pb, curveDomain(pb)[0])];
    const [e, s] = [curveEndPoint(a), curveStartPoint(b)];
    if (dist(e, s) < 1e-9) continue;
    // d goes to the right of the curve: that is the outside of a corner that turns left.
    const outer = dot(cross(t0, t1), pl.z) * d > 0;
    if (!outer) {
      const hit = curveCurveIntersections(a, b, 1e-7).sort((x, y) => dist(x.point, at) - dist(y.point, at))[0];
      if (hit) {
        const [ta, tb] = [closestParam(a, hit.point), closestParam(b, hit.point)];
        const [a0, a1] = curveDomain(a);
        const [b0, b1] = curveDomain(b);
        if (ta > a0 + 1e-9 && ta < a1 - 1e-9) out[i] = splitCurve(a, ta)[0];
        if (tb > b0 + 1e-9 && tb < b1 - 1e-9) out[j] = splitCurve(b, tb)[1];
        continue;
      }
    }
    if (outer && how === 'Round') {
      const x = unit(sub(e, at));
      const turn = Math.atan2(dot(cross(x, sub(s, at)), pl.z), dot(x, sub(s, at)));
      fills[i] = turn >= 0 ? arc(at, x, cross(pl.z, x), Math.abs(d), 0, turn) : arc(at, x, cross(x, pl.z), Math.abs(d), 0, -turn);
    } else if (outer && how === 'Smooth') fills[i] = blendCurve(a, 'end', b, 'start', 1);
    else if (outer && how === 'Sharp') {
      // Straight on from both until they meet, but no further than five times the distance.
      const w = sub(s, e);
      const det = dot(cross(t0, t1), pl.z);
      const k = Math.abs(det) < 1e-12 ? Number.NaN : dot(cross(w, t1), pl.z) / det;
      if (Number.isFinite(k) && k > 0 && k < Math.abs(d) * 5) {
        const m = add(e, scale(t0, k));
        fills[i] = joinCurves([line(e, m), line(m, s)], 1e-9)[0] ?? line(e, s);
      } else fills[i] = line(e, s);
    } else fills[i] = line(e, s);
  }
  return joinCurves(
    out.flatMap((o, i) => (fills[i] ? [o, fills[i] as NurbsCurve] : [o])),
    1e-6,
  );
}

/** One corner of a curve that was picked by its two sides: the curve with that corner rounded or cut, put together again. */
export function cornerInside(c: NurbsCurve, pickA: Vec3, pickB: Vec3, make: (a: NurbsCurve, b: NurbsCurve) => { a: NurbsCurve; between: NurbsCurve | null; b: NurbsCurve }): NurbsCurve[] {
  const cuts = c.degree === 1 ? c.knots.slice(2, -2) : joints(c);
  const pieces = cuts.length ? shatter(c, cuts) : [c];
  const near = (p: Vec3) =>
    pieces.reduce((best, k, i) => (dist(curvePoint(k, closestParam(k, p)), p) < dist(curvePoint(pieces[best] as NurbsCurve, closestParam(pieces[best] as NurbsCurve, p)), p) - 1e-12 ? i : best), 0);
  let [i, j] = [near(pickA), near(pickB)];
  const n = pieces.length;
  const closed = isClosedCurve(c);
  if (i === j) throw new Error('Click two pieces of the curve that meet in a corner.');
  if ((j + 1) % n === i && (j + 1 < n || closed)) {
    [i, j] = [j, i];
    [pickA, pickB] = [pickB, pickA];
  }
  if ((i + 1) % n !== j || (i + 1 === n && !closed)) throw new Error('Those two pieces of the curve do not meet.');
  const made = make(pieces[i] as NurbsCurve, pieces[j] as NurbsCurve);
  pieces[i] = made.a;
  pieces[j] = made.b;
  return joinCurves(
    pieces.flatMap((p, k) => (k === i && made.between ? [p, made.between] : [p])),
    1e-6,
  );
}
export const roundInside = (c: NurbsCurve, pickA: Vec3, pickB: Vec3, r: number): NurbsCurve[] =>
  cornerInside(c, pickA, pickB, (a, b) => {
    const m = (k: NurbsCurve) => curvePoint(k, (curveDomain(k)[0] + curveDomain(k)[1]) / 2);
    const f = curveFillet(a, m(a), b, m(b), r);
    return { a: f.a, between: f.arc, b: f.b };
  });
export const cutInside = (c: NurbsCurve, pickA: Vec3, pickB: Vec3, d1: number, d2: number): NurbsCurve[] =>
  cornerInside(c, pickA, pickB, (a, b) => {
    const m = (k: NurbsCurve) => curvePoint(k, (curveDomain(k)[0] + curveDomain(k)[1]) / 2);
    const f = chamferCurves(a, m(a), b, m(b), d1, d2);
    return { a: f.a, between: f.chamfer, b: f.b };
  });

/** A curve made longer at one end until it comes as near a point as it can. */
export function extendToPoint(c: NurbsCurve, end: 'start' | 'end', kind: 'Line' | 'Arc' | 'Smooth', to: Vec3): NurbsCurve {
  const from = end === 'start' ? curveStartPoint(c) : curveEndPoint(c);
  const reach = dist(from, to);
  if (reach < 1e-12) return c;
  const off = (by: number): number => {
    const k = by <= 0 ? c : extendCurve(c, by, end, kind);
    return dist(end === 'start' ? curveStartPoint(k) : curveEndPoint(k), to);
  };
  // The best of some lengths, then closer and closer round it.
  const most = reach * 4;
  let best = 0;
  for (let i = 1; i <= 64; i++) if (off((most * i) / 64) < off(best)) best = (most * i) / 64;
  let step = most / 64;
  for (let k = 0; k < 60; k++) {
    step *= 0.6;
    for (const by of [best - step, best + step]) if (by > 0 && off(by) < off(best)) best = by;
  }
  return best <= 0 ? c : extendCurve(c, best, end, kind);
}

/** The bend of a surface in a direction at the point of it nearest another: which way, and how strongly. */
function bendAlong(s: NurbsSurface, p: Vec3, way: Vec3): Vec3 {
  const [u, v] = surfaceClosest(s, p);
  const k = surfaceCurvature(s, u, v);
  const [a, b] = [dot(way, k.d1), dot(way, k.d2)];
  const l = a * a + b * b;
  return l < 1e-18 ? [0, 0, 0] : scale(k.normal, (k.k1 * a * a + k.k2 * b * b) / l);
}

/** An edge of an untrimmed surface moved onto an edge of another, in place (0), in direction (1) or in bend too (2), as closely as its control points allow. */
export function matchSurfaceTo(s: NurbsSurface, edge: Edge, target: NurbsSurface, targetEdge: Edge, continuity: 0 | 1 | 2): NurbsSurface {
  const first = matchSurface(s, edge, target, targetEdge, continuity > 0);
  if (continuity < 2) return first;
  const { surface: w, back } = edgeFirst(first, edge);
  const p = w.degreeU;
  if (p < 2 || w.points.length < 3) return first;
  const a = w.knotsU[p] as number;
  const [u1, u2] = [(w.knotsU[p + 1] as number) - a, (w.knotsU[p + 2] as number) - a];
  const [r0, r1, r2] = [w.points[0], w.points[1], w.points[2]] as [readonly Vec3[], readonly Vec3[], readonly Vec3[]];
  const row = r2.map((old, j) => {
    const step = sub(r1[j] as Vec3, r0[j] as Vec3);
    const l = length(step);
    if (l < 1e-12) return old;
    const T = scale(step, 1 / l);
    const speed = (p / u1) * l;
    // C″(0) across must be the bend times the speed squared, as for a curve.
    const want = scale(bendAlong(target, r0[j] as Vec3, T), (speed * speed * u1 * u2) / (p * (p - 1)));
    const along = dot(sub(old, r1[j] as Vec3), T);
    return add(r1[j] as Vec3, add(scale(T, along), want));
  });
  return back({ ...w, points: w.points.map((q, i) => (i === 2 ? row : q)) });
}

/** A surface joining two edges, each left in place only (0), in direction (1) or in bend too (2), with a bulge of its own. */
export function blendSurfaceWith(
  a: NurbsSurface,
  edgeA: Edge,
  b: NurbsSurface,
  edgeB: Edge,
  o: { readonly continuity: readonly [0 | 1 | 2, 0 | 1 | 2]; readonly bulge: readonly [number, number] },
): NurbsSurface {
  const ra = edgeRows(a, edgeA);
  let rb = edgeRows(b, edgeB);
  const straight = dist(curveStartPoint(ra.edge), curveStartPoint(rb.edge)) + dist(curveEndPoint(ra.edge), curveEndPoint(rb.edge));
  const crossed = dist(curveStartPoint(ra.edge), curveEndPoint(rb.edge)) + dist(curveEndPoint(ra.edge), curveStartPoint(rb.edge));
  if (crossed < straight) rb = { edge: reverseCurve(rb.edge), inner: reverseCurve(rb.inner) };
  const [a0, a1, b1, b0] = alike([ra.edge, ra.inner, rb.inner, rb.edge]) as [NurbsCurve, NurbsCurve, NurbsCurve, NurbsCurve];
  const gap = a0.points.reduce((sum, p, i) => sum + dist(p, b0.points[i] as Vec3), 0) / a0.points.length;
  const five = Math.max(...o.continuity) === 2;
  const degree = five ? 5 : 3;
  /** The rows of control points next to an edge, from it inwards. */
  const rows = (edge: NurbsCurve, inner: NurbsCurve, other: NurbsCurve, s: NurbsSurface, k: 0 | 1 | 2, bulge: number): Vec3[][] => {
    const first: Vec3[] = [];
    const second: Vec3[] = [];
    for (const [i, p] of edge.points.entries()) {
      const across = sub(other.points[i] as Vec3, p);
      const d = sub(p, inner.points[i] as Vec3);
      const T = k === 0 || length(d) < 1e-12 ? unit(across) : unit(d);
      const reach = k === 0 ? length(across) : gap * bulge * (degree / 3);
      const c1 = scale(T, reach);
      // C′(0) = n(P1 − P0); C″(0) = n(n − 1)(P2 − 2P1 + P0).
      const p1 = add(p, scale(c1, 1 / degree));
      first.push(p1);
      const bend = k === 2 ? scale(bendAlong(s, p, T), reach * reach) : ([0, 0, 0] as Vec3);
      second.push(add(sub(scale(p1, 2), p), scale(bend, 1 / (degree * (degree - 1)))));
    }
    return five ? [[...edge.points], first, second] : [[...edge.points], first];
  };
  const A = rows(a0, a1, b0, a, o.continuity[0], o.bulge[0]);
  const B = rows(b0, b1, a0, b, o.continuity[1], o.bulge[1]).reverse();
  const all = [...A, ...B];
  return {
    degreeU: a0.degree,
    degreeV: degree,
    knotsU: a0.knots,
    knotsV: [...new Array<number>(degree + 1).fill(0), ...new Array<number>(degree + 1).fill(1)],
    points: a0.points.map((_, i) => all.map((r) => r[i] as Vec3)),
    weights: a0.points.map((_, i) => all.map((_r, k) => (k < A.length ? (a0.weights[i] as number) : (b0.weights[i] as number)))),
  };
}
