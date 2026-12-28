/** What Rhino's curves can do besides, and their knots and control points. */
import {
  add,
  arc,
  type NurbsCurve as CoreCurve,
  type NurbsSurface as CoreSurface,
  closestParam,
  cross,
  curvature,
  curveDerivs,
  curveDomain,
  curveFillet,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  dot,
  insertKnot,
  interpolate,
  joinCurves,
  length,
  lerp,
  curve as makeCurve,
  polyline,
  reverseCurve,
  scale,
  sub,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from '../core';
import { anotherPace, arcsAndLines, circleOf, clampEnds, fair, fitWithKnots, makePeriodic, refit } from '../extra';
import { textOutlines } from '../font';
import { closestOnMesh, rayMesh, type TriMesh } from '../mesh';
import {
  alike,
  blendCurve,
  catenary,
  containment,
  curveCurveIntersections,
  curvePlane,
  curvePlaneIntersections,
  extendCurve,
  extendTo,
  fitPlane,
  fromPlane,
  isClosedCurve,
  joints,
  matchCurve,
  paramAtLength,
  planeFromNormal,
  pullCurve,
  reparam,
  samples,
  shatter,
  subCurve,
  surfaceClosest,
  toPlane,
  tweenCurves,
  tweenSampled,
} from '../more';
import type { OcShape } from '../occt';
import { simplified } from '../refit';
import { eigen } from '../round';
import { extendToPoint, offsetWith } from '../shaping';
import { splineThrough } from '../splines';
import { extendOnSurface } from '../srfedit';
import {
  Arc,
  asKept,
  asTold,
  BoundingBox,
  Brep,
  type Circle,
  type ControlPoint,
  Curve,
  CurvePoints,
  curveOf,
  DRAWN,
  Ellipse,
  enumValue,
  Interval,
  interval,
  Knots,
  Line,
  meshOf,
  n,
  now,
  Plane,
  Point2d,
  Point3d,
  PolyCurve,
  Polyline,
  planeOf,
  points,
  pt,
  type Rectangle3d,
  run,
  Surface,
  smoothAt,
  surfaceOf,
  TAU,
  UNSET,
  Vector3d,
  xyz,
} from './geometry';
import { meets } from './geometry-names';
import { BezierCurve, give, type Out, Point4d } from './kinds';
import { OWN_SHAPES } from './more-shapes';
import { canEach, each, fail, List, makeEnum, Net, NetEnum, text } from './runtime';

/** One curve of a run put in order, and whether it is turned round there. */
export class SortedSegment extends Net {
  readonly $n = 'SortedSegment';
  constructor(
    readonly CurveId: number,
    readonly Reversed: boolean,
  ) {
    super();
  }
}
export const REGIONS = makeEnum('RegionContainment', ['Disjoint', 'MutualIntersection', 'AInsideB', 'BInsideA']);
const outs = (a: readonly unknown[]): Out[] => a.filter((x): x is Out => x !== null && typeof x === 'object' && Object.keys(x).length === 1 && 'v' in x);
const named = (c: CoreCurve): Curve => new Curve(c);
/** Which end is meant: the start, the end, or both. */
const ends = (side: unknown): { start: boolean; end: boolean } => {
  const s = side instanceof NetEnum ? side.name : 'Both';
  return { start: s === 'Start' || s === 'Both', end: s === 'End' || s === 'Both' };
};
/** A curve drawn over a mesh, or dropped on it: points of it carried there one by one, as close together as it takes. */
function onMesh(c: CoreCurve, there: (p: Vec3) => Vec3 | null, tolerance: number): Vec3[][] {
  const [a, b] = curveDomain(c);
  const stops = [a, ...new Set(c.knots.filter((k) => k > a && k < b)), b];
  const out: Vec3[][] = [];
  let run_: Vec3[] = [];
  const add_ = (p: Vec3 | null): void => {
    if (p) run_.push(p);
    else if (run_.length) {
      out.push(run_);
      run_ = [];
    }
  };
  const between = (t0: number, p0: Vec3 | null, t1: number, p1: Vec3 | null, deep: number): void => {
    const t = (t0 + t1) / 2;
    const p = there(curvePoint(c, t));
    const near = p && p0 && p1 ? new Line(p0, p1).DistanceTo(pt(p)) <= tolerance : !p && !p0 && !p1;
    if (deep >= 5 && (near || deep > 14)) return;
    between(t0, p0, t, p, deep + 1);
    add_(p);
    between(t, p, t1, p1, deep + 1);
  };
  let [t0, p0] = [a, there(curvePoint(c, a))];
  add_(p0);
  for (const t1 of stops.slice(1)) {
    const p1 = there(curvePoint(c, t1));
    between(t0, p0, t1, p1, stops.length > 24 ? 3 : 0);
    add_(p1);
    [t0, p0] = [t1, p1];
  }
  if (run_.length) out.push(run_);
  // Places a straight side goes through need not all be told.
  return out
    .map((l) => new Polyline(l))
    .map((l) => {
      l.ReduceSegments(tolerance / 4);
      return l.$p();
    })
    .filter((l) => l.length > 1);
}
/** The curve a thing ends at when it is carried on: what it meets first, straight or round. */
function until(c: CoreCurve, end: 'start' | 'end', how: 'Line' | 'Arc' | 'Smooth', to: unknown): CoreCurve | null {
  const things = canEach(to) && !(to instanceof Polyline) ? each(to) : [to];
  const reach = things.flatMap((g) => (g as { $reach?: () => Vec3[] }).$reach?.() ?? []);
  const from = end === 'start' ? (c.points[0] as Vec3) : (c.points.at(-1) as Vec3);
  const far = 2 * Math.max(1e-6, ...reach.map((p) => dist(p, from))) + 1e-3;
  const long = extendCurve(c, how === 'Arc' ? far * 4 : far, end, how);
  const [a, b] = curveDomain(long);
  // Where it leaves the curve it was, by length.
  const more = curveLength(long) - curveLength(c);
  const leave = end === 'end' ? paramAtLength(long, curveLength(long) - more) : paramAtLength(long, more);
  const hits = things.flatMap((g): number[] => {
    if (g instanceof Curve) return curveCurveIntersections(long, g.c, 1e-4).map((h) => h.ua);
    if (g instanceof Plane) return curvePlaneIntersections(long, g);
    if (!(g instanceof Brep || g instanceof Surface)) return [];
    return meets(new Curve(long), g).points.map((p) => closestParam(long, p));
  });
  const e = (b - a) * 1e-9;
  const beyond = hits.filter((t) => (end === 'end' ? t > leave + e : t < leave - e));
  if (!beyond.length) return null;
  return end === 'end' ? subCurve(long, a, Math.min(...beyond)) : subCurve(long, Math.max(...beyond), b);
}
/** A curve's spans, each by itself; and the curve with every knot so many times that they show. */
const inner = (c: CoreCurve): number[] => {
  const [a, b] = curveDomain(c);
  return [...new Set(c.knots)].filter((x) => x > a + 1e-12 && x < b - 1e-12);
};
export const spanCurves = (c: CoreCurve): CoreCurve[] => shatter(c, inner(c));
const insertedKnots = (c: CoreCurve): CoreCurve => inner(c).reduce((k, u) => insertKnot(k, u, Math.max(0, c.degree - c.knots.filter((x) => Math.abs(x - u) < 1e-12).length)), c);
const howOf = (x: unknown): 'Line' | 'Arc' | 'Smooth' => (x instanceof NetEnum && (x.name === 'Line' || x.name === 'Arc') ? x.name : 'Smooth');
const cornerOf = (x: unknown): 'Sharp' | 'Round' | 'Smooth' | 'Chamfer' => (x instanceof NetEnum && ['Round', 'Smooth', 'Chamfer'].includes(x.name) ? (x.name as 'Round') : 'Sharp');
/** Places of a curve carried sideways over a surface, by distances told along it. */
function besides(c: CoreCurve, s: CoreSurface, far: (t: number) => number): CoreCurve {
  const [a, b] = curveDomain(c);
  const count = Math.max(16, Math.min(400, (c.points.length - c.degree) * 8));
  const moved = Array.from({ length: count + 1 }, (_, i): Vec3 => {
    const t = a + ((b - a) * i) / count;
    let [u, v] = surfaceClosest(s, curvePoint(c, t));
    let p = surfacePoint(s, u, v);
    let side = unit(cross(surfaceNormal(s, u, v), curveTangent(c, t)));
    for (let k = 0; k < 12; k++) {
      [u, v] = surfaceClosest(s, add(p, scale(side, far(t) / 12)));
      p = surfacePoint(s, u, v);
      const z = surfaceNormal(s, u, v);
      const on = sub(side, scale(z, dot(side, z)));
      side = length(on) < 1e-12 ? side : unit(on);
    }
    return p;
  });
  return interpolate(moved, 3);
}
/** Where two curves run in one another, as stretches of both. */
export function overlaps(p: CoreCurve, q: CoreCurve, tolerance: number): { a: [number, number]; b: [number, number]; ends: [Vec3, Vec3] }[] {
  const off = (t: number): number => dist(curvePoint(q, closestParam(q, curvePoint(p, t))), curvePoint(p, t));
  const box = (c: CoreCurve) => BoundingBox.of(samples(c, 8).map((s) => s.p));
  const [x, y] = [box(p), box(q)];
  if (x.lo.some((v, i) => v > (y.hi[i] as number) + tolerance || (y.lo[i] as number) > (x.hi[i] as number) + tolerance)) return [];
  const [a, b] = curveDomain(p);
  const own = [a, ...p.knots.filter((k, i, all) => k > a && k < b && k !== all[i - 1]), b];
  const of = [curvePoint(q, curveDomain(q)[0]), curvePoint(q, curveDomain(q)[1])].map((v) => closestParam(p, v));
  const stops = [...own, ...of].sort((m, k) => m - k).filter((t, i, all) => i === 0 || t - (all[i - 1] as number) > (b - a) * 1e-9);
  const out: { a: [number, number]; b: [number, number]; ends: [Vec3, Vec3] }[] = [];
  let from: number | null = null;
  const close = (to: number): void => {
    if (from === null) return;
    const [s, e] = [curvePoint(p, from), curvePoint(p, to)];
    if (curveLength(p, from, to) > Math.max(tolerance * 4, 1e-6)) out.push({ a: [from, to], b: [closestParam(q, s), closestParam(q, e)], ends: [s, e] });
    from = null;
  };
  for (let i = 1; i < stops.length; i++) {
    const [s, e] = [stops[i - 1] as number, stops[i] as number];
    const steps = p.degree === 1 ? 4 : 8;
    const on = Array.from({ length: steps + 1 }, (_, k) => off(s + ((e - s) * k) / steps) <= tolerance);
    if (on.every(Boolean)) {
      from ??= s;
      continue;
    }
    // One that leaves within the stretch: where, by halving.
    const edge = (lo: number, hi: number): number => {
      let [l, h] = [lo, hi];
      for (let k = 0; k < 40; k++) {
        const m = (l + h) / 2;
        if (off(m) <= tolerance) l = m;
        else h = m;
      }
      return l;
    };
    for (let k = 0; k < steps; k++) {
      const [t0, t1] = [s + ((e - s) * k) / steps, s + ((e - s) * (k + 1)) / steps];
      // (Where one of them ends the run begins there, not a tolerance before it.)
      const by = (u: number, v: number): boolean => curveLength(p, Math.min(u, v), Math.max(u, v)) <= tolerance * 2.5;
      if (on[k] && on[k + 1]) from ??= t0;
      else if (on[k]) {
        from ??= t0;
        const at = edge(t0, t1);
        close(k === 0 && by(t0, at) ? t0 : at);
      } else if (on[k + 1]) {
        const at = edge(t1, t0);
        from = k + 1 === steps && by(at, t1) ? t1 : at;
      }
    }
    if (!on[steps]) close(e);
  }
  close(b);
  return out;
}

/** The curves one was joined from, each of its own kind. */
const pieces = (c: Curve): Curve[] => (c instanceof PolyCurve ? c.$pieces() : c.$segments().map((k) => new Curve(k)));
give(Curve, {
  get Dimension(): number {
    return (this as unknown as { $flat?: boolean }).$flat ? 2 : 3;
  },
  ChangeDimension(d: unknown): boolean {
    if (Number(d) !== 2 && Number(d) !== 3) return false;
    if (Number(d) === 2) this.c = { ...this.c, points: this.c.points.map((p) => [p[0], p[1], 0] as Vec3) };
    (this as unknown as { $flat?: boolean }).$flat = Number(d) === 2;
    return true;
  },
  get PointAtMid(): Point3d {
    const [a, b] = curveDomain(this.c);
    return this.PointAt((a + b) / 2);
  },
  Reparameterize(c?: unknown): Curve | boolean {
    const [a, b] = curveDomain(this.c);
    const make = (k: CoreCurve): CoreCurve => ({ ...k, knots: k.knots.map((x) => (x - a) / (b - a)) });
    if (typeof c !== 'number') return new Curve(make(this.c));
    // By a number: the same curve, gone along at another pace, its weights changed for it.
    if (!(c > 0)) return false;
    this.c = anotherPace(this.c, c);
    return true;
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    const q = curveOf(o);
    const near = (x: readonly number[], y: readonly number[]) => x.length === y.length && x.every((v, i) => Math.abs(v - (y[i] as number)) <= n(e));
    return q.degree === this.c.degree && near(this.c.knots, q.knots) && near(this.c.points.flat(), q.points.flat()) && near(this.c.weights, q.weights);
  },
  /* -- what it is -- */
  TryGetEllipse(...a: unknown[]): boolean {
    const out = outs(a)[0] as Out;
    const e = ellipseOf(this.c, (a.find((x) => typeof x === 'number') as number | undefined) ?? 1e-6);
    out.v = e ?? new Ellipse();
    return e !== null;
  },
  IsEllipse(...a: unknown[]): boolean {
    return (this as unknown as { TryGetEllipse(...x: unknown[]): boolean }).TryGetEllipse(...a, { v: null });
  },
  TryGetArc(...a: unknown[]): boolean {
    const out = outs(a)[0] as Out;
    const pl = a.find((x) => x instanceof Plane) as Plane | undefined;
    const r = circleOf(this.c, (a.find((x) => typeof x === 'number') as number | undefined) ?? 1e-6);
    out.v = DRAWN.get(this.c)?.$copy() ?? new Arc(new Plane(r?.plane), r?.radius ?? 0, r?.a0 ?? 0, r?.a1 ?? 0);
    return r !== null && (!pl || lies(this.c, pl));
  },
  get IsCompleteCircle(): boolean {
    return circleOf(this.c)?.closed ?? false;
  },
  get AngleRadians(): number {
    return this.Arc.Angle;
  },
  get AngleDegrees(): number {
    return this.Arc.AngleDegrees;
  },
  IsClosable(t: unknown, least: unknown = 0, share: unknown = 10): boolean {
    // By the way over six of its places: longer than the least, and so many times as long as the gap.
    const [a, b] = curveDomain(this.c);
    const p = [0, 1, 2, 3, 4, 5].map((i) => curvePoint(this.c, a + ((b - a) * i) / 5));
    const gap = dist(p[0] as Vec3, p[5] as Vec3);
    const size = p.slice(1).reduce((s, q, i) => s + dist(q, p[i] as Vec3), 0);
    return gap <= n(t) && (!(n(least) > 0) || size >= n(least)) && (!(n(share) > 1) || size >= n(share) * gap);
  },
  IsContinuous(kind: unknown, t: unknown): boolean {
    return this.$n === 'ArcCurve' || smoothAt(this.c, n(t), kind instanceof NetEnum ? kind.value : n(kind));
  },
  /** Two when its parameter runs another way than that of the NURBS curve it makes. */
  HasNurbsForm(): number {
    return this.$n === 'ArcCurve' ? 2 : 1;
  },
  IsDuplicate(o: unknown, ..._a: unknown[]): boolean {
    return (this as unknown as { EpsilonEquals(o: unknown, e: number): boolean }).EpsilonEquals(o, 0);
  },
  GetCurveParameterFromNurbsFormParameter(t: unknown, out: unknown): boolean {
    (out as Out).v = this.$out(n(t));
    return true;
  },
  GetNurbsFormParameterFromCurveParameter(t: unknown, out: unknown): boolean {
    (out as Out).v = this.$in(n(t));
    return true;
  },
  get HasBezierSpans(): boolean {
    const { knots: k, degree: d } = this.c;
    const [a, b] = curveDomain(this.c);
    return [...new Set(k)].every((x) => x <= a || x >= b || k.filter((y) => y === x).length >= d);
  },
  /** With full knots everywhere; and, when asked, with weights of one where its pieces meet (it is the same curve, at another pace). */
  MakePiecewiseBezier(ends?: unknown): boolean {
    this.c = insertedKnots(this.c);
    if (ends !== true || this.c.weights.every((w) => w === 1)) return true;
    const { degree: d, points: p } = this.c;
    const w = [...this.c.weights];
    for (let i = 0; i + d < p.length; i += d) {
      const [a, b] = [this.c.weights[i] as number, this.c.weights[i + d] as number];
      const r = (a / b) ** (1 / d);
      for (let k = 0; k <= d; k++) w[i + k] = ((this.c.weights[i + k] as number) * r ** k) / a;
    }
    this.c = { ...this.c, weights: w };
    return true;
  },
  GrevilleParameter(i: unknown): number {
    return (this.GrevilleParameters() as number[])[Number(i)] ?? UNSET;
  },
  GrevillePoint(i: unknown): Point3d {
    // (Of one that runs round without an end, a place before its beginning is one before its end.)
    const [a, b] = curveDomain(this.c);
    const t = n((this.GrevilleParameters() as number[])[Number(i)]);
    return this.PointAt(this.IsPeriodic && (t < a || t > b) ? a + ((((t - a) % (b - a)) + (b - a)) % (b - a)) : t);
  },
  SpanVector(): number[] {
    return this.$spans();
  },
  /** One span of it as a curve by itself: they are counted from knot to knot, those between two alike being none. */
  ConvertSpanToBezier(i: unknown): BezierCurve | null {
    const at = this.c.knots.slice(this.c.degree, this.c.knots.length - this.c.degree);
    const [from, to] = [at[Number(i)], at[Number(i) + 1]];
    if (from === undefined || to === undefined || !(to > from)) return null;
    const k = shatter(this.c, this.$spans().slice(1, -1)).find((p) => Math.abs(curveDomain(p)[0] - from) < 1e-12);
    return k ? new BezierCurve([...k.points] as Vec3[], [...k.weights]) : null;
  },
  ControlPolygon(): Polyline {
    return new Polyline(this.c.points);
  },
  /* -- places -- */
  NormalizedLengthParameters(s: unknown, ...more: unknown[]): number[] {
    const { from, long } = this.$run(more);
    return each(s).map((x) => this.$out(paramAtLength(this.c, from + n(x) * long)));
  },
  DivideAsContour(from: unknown, to: unknown, step: unknown): Point3d[] {
    const [p, q] = [xyz(from), xyz(to)];
    const count = Math.floor(dist(p, q) / n(step) + 1e-9);
    const d = unit(sub(q, p));
    return Array.from({ length: count + 1 }, (_, i) => curvePlaneIntersections(this.c, planeFromNormal(add(p, scale(d, i * n(step))), d)).map((t) => pt(curvePoint(this.c, t)))).flat();
  },
  InflectionPoints(out?: unknown): Point3d[] {
    const at = bendsAt(this.c, 'turn');
    if (out) (out as Out).v = at.map((t) => this.$out(t));
    return at.map((t) => pt(curvePoint(this.c, t)));
  },
  MaxCurvaturePoints(out?: unknown): Point3d[] {
    const at = bendsAt(this.c, 'most');
    if (out) (out as Out).v = at.map((t) => this.$out(t));
    return at.map((t) => pt(curvePoint(this.c, t)));
  },
  ExtremeParameters(way: unknown): number[] {
    const d = xyz(way);
    const list = samples(this.c, 32);
    const f = (t: number) => dot(curveDerivs(this.c, t, 1)[1] as Vec3, d);
    const out: number[] = [];
    for (let i = 1; i < list.length; i++) {
      let [a, b] = [(list[i - 1] as { u: number }).u, (list[i] as { u: number }).u];
      if (f(a) === 0) out.push(a);
      if (!(f(a) * f(b) < 0)) continue;
      for (let k = 0; k < 60; k++) {
        const m = (a + b) / 2;
        if (f(a) * f(m) <= 0) b = m;
        else a = m;
      }
      out.push((a + b) / 2);
    }
    return out.map((t) => this.$out(t));
  },
  LocalClosestPoint(p: unknown, seed: unknown, out: unknown): boolean {
    // Downhill from where it is told to look.
    const q = xyz(p);
    const [a, b] = curveDomain(this.c);
    let t = this.$in(Math.max(a, Math.min(b, n(seed))));
    for (let i = 0; i < 60; i++) {
      const [c, d, e] = curveDerivs(this.c, t, 2) as [Vec3, Vec3, Vec3];
      const r = sub(c, q);
      const [g, h] = [dot(r, d), dot(d, d) + dot(r, e)];
      const step = h > 0 ? g / h : Math.sign(g) * (b - a) * 0.01;
      const next = Math.max(a, Math.min(b, t - Math.max(-(b - a) * 0.1, Math.min((b - a) * 0.1, step))));
      if (Math.abs(next - t) < 1e-14 * (b - a)) break;
      t = next;
    }
    (out as Out).v = this.$out(t);
    return true;
  },
  TorsionAt(t: unknown): number {
    const [, d, e, f] = curveDerivs(this.c, this.$in(n(t)), 3) as [Vec3, Vec3, Vec3, Vec3];
    const k = cross(d, e);
    return dot(k, k) > 0 ? dot(k, f) / dot(k, k) : 0;
  },
  /* -- made otherwise -- */
  RemoveShortSegments(t: unknown): boolean {
    const parts = shatter(this.c, this.c.degree === 1 ? this.$spans().slice(1, -1) : joints(this.c));
    const kept = parts.filter((p) => curveLength(p) > n(t));
    if (kept.length === parts.length || !kept.length) return false;
    const made = joinCurves(kept, n(t) * 1.01);
    if (made.length !== 1) return false;
    this.c = made[0] as CoreCurve;
    return true;
  },
  CombineShortSegments(t: unknown): boolean {
    return (this as unknown as { RemoveShortSegments(t: unknown): boolean }).RemoveShortSegments(t);
  },
  Extend(...a: unknown[]): Curve | null {
    const [side, second, third] = a;
    if (side instanceof Interval || typeof side === 'number') {
      const [t0, t1] = side instanceof Interval ? [side.T0, side.T1] : [side, n(second)];
      const [d0, d1] = curveDomain(this.c);
      let c = t1 > d1 ? extendTo(this.c, t1) : this.c;
      if (t0 < d0) c = reverseCurve(extendTo(reverseCurve(c), curveDomain(reverseCurve(c))[1] + (d0 - t0)));
      const k = new Curve(c);
      k.Domain = new Interval(Math.min(t0, d0), Math.max(t1, d1));
      return k;
    }
    const { start, end } = ends(side);
    let { c } = this;
    if (typeof second === 'number') {
      const how = howOf(third);
      if (start) c = extendCurve(c, second, 'start', how);
      if (end) c = extendCurve(c, second, 'end', how);
      return new Curve(c);
    }
    const how = howOf(second);
    if (third instanceof Point3d) return new Curve(extendToPoint(c, start ? 'start' : 'end', how, xyz(third)));
    for (const side_ of ['start', 'end'] as const) {
      if (!(side_ === 'start' ? start : end)) continue;
      const made = until(c, side_, how, third);
      if (!made) return null;
      c = made;
    }
    return new Curve(c);
  },
  ExtendByLine(side: unknown, to: unknown): Curve | null {
    return this.Extend(side, new NetEnum('CurveExtensionStyle', 'Line', 0), to);
  },
  ExtendByArc(side: unknown, to: unknown): Curve | null {
    return this.Extend(side, new NetEnum('CurveExtensionStyle', 'Arc', 1), to);
  },
  ExtendOnSurface(side: unknown, s: unknown): Curve {
    const { start, end } = ends(side);
    return new Curve(extendOnSurface(this.c, surfaceOf(s), start && end ? 'Both' : start ? 'Start' : 'End'));
  },
  Simplify(how: unknown, t: unknown, _angle?: unknown): Curve | null {
    const all = how instanceof NetEnum ? how.value : 63;
    const c = simplified(this.c, n(t), ~all & 63);
    return c && new Curve(c);
  },
  /** The last two pieces at one end, or at both, made simpler; the rest stays as it is. */
  SimplifyEnd(end: unknown, how: unknown, t: unknown, _angle?: unknown): Curve | null {
    const pieces = (this.DuplicateSegments() as Curve[]).map((k) => k.c);
    const which = ends(end);
    const all = how instanceof NetEnum ? how.value : 63;
    let some = false;
    const at = (list: readonly CoreCurve[]): readonly CoreCurve[] => {
      const whole = joinCurves(list, 1e-6);
      const c = whole.length === 1 ? simplified(whole[0] as CoreCurve, n(t), ~all & 63) : null;
      if (c) some = true;
      return c ? [c] : list;
    };
    let parts: readonly CoreCurve[] = pieces;
    if (which.end) parts = [...parts.slice(0, -2), ...at(parts.slice(-2))];
    if (which.start) parts = [...at(parts.slice(0, 2)), ...parts.slice(2)];
    const made = some ? joinCurves(parts, 1e-6)[0] : undefined;
    return made ? new Curve(made) : null;
  },
  Fair(t: unknown, _angle: unknown, a: unknown, b: unknown, times: unknown): Curve {
    return new Curve(fair(this.c, n(t), Math.max(1, Number(times ?? 10)), Number(a ?? 0), Number(b ?? 0)));
  },
  /** Every control point drawn towards the middle of its neighbours: in the directions told, of the world or of a plane. */
  Smooth(k: unknown, x: unknown, y: unknown, z: unknown, fixed: unknown, ...more: unknown[]): Curve {
    const own = more.find((v): v is Plane => v instanceof Plane);
    const inside = own ? this.c.points.map((q) => toPlane(own, q)) : this.c.points;
    const p = inside;
    const last = p.length - 1;
    return new Curve({
      ...this.c,
      points: p.map((q, i): Vec3 => {
        const free = fixed === false && !isClosedCurve(this.c);
        if ((i === 0 || i === last) && !free) return own ? fromPlane(own, q) : q;
        const m = i === 0 ? lerp(q, p[1] as Vec3, 0.5) : i === last ? lerp(q, p[last - 1] as Vec3, 0.5) : scale(add(p[i - 1] as Vec3, p[i + 1] as Vec3), 0.5);
        const to = q.map((v, j) => ([x, y, z][j] === false ? v : v + ((m[j] as number) - v) * n(k))) as unknown as Vec3;
        return own ? fromPlane(own, to) : to;
      }),
    });
  },
  Rebuild(count: unknown, degree: unknown, keep?: unknown): Curve {
    const c = new Curve(refitTo(this.c, Number(count), Number(degree)), 'NurbsCurve');
    if (keep !== true || c.c.points.length < 4) return c;
    // The first and last side of the control points turned to run as the curve did.
    const [a, b] = curveDomain(this.c);
    const p = c.c.points.map((q) => [...q] as Vec3);
    p[1] = add(p[0] as Vec3, scale(curveTangent(this.c, a), dist(p[0] as Vec3, p[1] as Vec3)));
    p[p.length - 2] = sub(p.at(-1) as Vec3, scale(curveTangent(this.c, b), dist(p.at(-1) as Vec3, p.at(-2) as Vec3)));
    return new Curve({ ...c.c, points: p }, 'NurbsCurve');
  },
  ToArcsAndLines(t: unknown, _angle: unknown, least?: unknown, most?: unknown): Curve {
    const made = new PolyCurve();
    for (const k of arcsAndLines(this.c, Math.max(1e-9, n(t)), n(least ?? 0), n(most ?? 0))) made.AppendSegment(new Curve(k, k.degree === 1 ? 'LineCurve' : null));
    return made;
  },
  Split(at: unknown, tolerance?: unknown, ..._a: unknown[]): Curve[] {
    let cuts: number[];
    if (typeof at === 'number') cuts = [this.$in(at)];
    else if (at instanceof Plane) cuts = curvePlaneIntersections(this.c, at);
    else if (at instanceof Brep || at instanceof Surface) {
      cuts = meets(new Curve(this.c), at).points.map((p) => closestParam(this.c, p));
    } else cuts = each(at).map((t) => this.$in(n(t)));
    void tolerance;
    const parts = shatter(this.c, cuts);
    // Every piece keeps its stretch of the parameter.
    if (this.$n === 'ArcCurve') for (const [i, p] of parts.entries()) parts[i] = reparam(p, ...(curveDomain(p).map((t) => this.$out(t)) as [number, number]));
    // A closed curve cut in several places is in one piece where it begins and ends.
    if (cuts.length > 1 && parts.length > 2 && isClosedCurve(this.c) && !cuts.some((t) => curveDomain(this.c).some((e) => Math.abs(e - t) < 1e-9)))
      parts.push(joinCurves([parts.pop() as CoreCurve, parts.shift() as CoreCurve], 1e-6)[0] as CoreCurve);
    return parts.map((p) => new Curve(p, this.$n === 'NurbsCurve' ? 'NurbsCurve' : null));
  },
  TrimInterval(a: unknown, b?: unknown): boolean {
    if (!((a instanceof Interval ? a.Length : n(b) - n(a)) > 0)) return false;
    const c = this.Trim(a, b);
    if (c) this.c = c.c;
    return c !== null;
  },
  /* -- on and off surfaces -- */
  Offset(...a: unknown[]): Curve[] {
    const by = a.filter((x): x is number => typeof x === 'number');
    const corner = a.find((x) => x instanceof NetEnum && x.$n === 'CurveOffsetCornerStyle');
    if (a[0] instanceof Point3d && !(a[0] instanceof Vector3d)) {
      // To the side a point lies on.
      const pl = planeFromNormal(curvePlane(this.c)?.o ?? (this.c.points[0] as Vec3), xyz(a[1]));
      const t = closestParam(this.c, xyz(a[0]));
      const side = dot(cross(xyz(a[1]), curveTangent(this.c, t)), sub(xyz(a[0]), curvePoint(this.c, t)));
      const d = Math.abs(by[0] as number) * (side >= 0 ? -1 : 1);
      return offsetWith(this.c, d, pl, cornerOf(corner)).map(named);
    }
    const p = a[0] instanceof Plane ? a[0] : new Plane(curvePlane(this.c) ?? undefined);
    return offsetWith(this.c, by[0] as number, p, cornerOf(corner)).map(named);
  },
  OffsetOnSurface(s: unknown, how: unknown, ...a: unknown[]): Curve[] {
    const srf = surfaceOf(s);
    if (typeof how === 'number') return [new Curve(besides(this.c, srf, () => how))];
    if (how instanceof Point2d) {
      // Through a place of the surface: as far as that lies from the curve.
      const q = surfacePoint(srf, how.X, how.Y);
      const t = closestParam(this.c, q);
      const side = dot(cross(surfaceNormal(srf, how.X, how.Y), curveTangent(this.c, t)), sub(q, curvePoint(this.c, t)));
      return [new Curve(besides(this.c, srf, () => dist(q, curvePoint(this.c, t)) * Math.sign(side || 1)))];
    }
    const [ts, ds] = [each(how).map(n), each(a[0]).map(n)];
    return [
      new Curve(
        besides(this.c, srf, (t) => {
          const i = ts.findIndex((x) => x >= t);
          if (i < 0) return ds.at(-1) as number;
          if (i === 0) return ds[0] as number;
          const [t0, t1] = [ts[i - 1] as number, ts[i] as number];
          return (ds[i - 1] as number) + ((ds[i] as number) - (ds[i - 1] as number)) * ((t - t0) / (t1 - t0 || 1));
        }),
      ),
    ];
  },
  OffsetNormalToSurface(s: unknown, h: unknown): Curve {
    const srf = surfaceOf(s);
    const p = samples(this.c, 12).map((k) => add(k.p, scale(surfaceNormal(srf, ...surfaceClosest(srf, k.p)), n(h))));
    return new Curve(interpolate(p, 3));
  },
  OffsetTangentToSurface(s: unknown, h: unknown): Curve {
    const srf = surfaceOf(s);
    const p = samples(this.c, 12).map((k) => add(k.p, scale(unit(cross(surfaceNormal(srf, ...surfaceClosest(srf, k.p)), curveTangent(this.c, k.u))), n(h))));
    return new Curve(interpolate(p, 3));
  },
  PullToBrepFace(f: unknown, _t?: unknown): Curve[] {
    return [new Curve(pullCurve(this.c, surfaceOf(f)))];
  },
  PullToMesh(m: unknown, t: unknown, ..._a: unknown[]): Curve | null {
    const tri = meshOf(m).$tri();
    const p = onMesh(this.c, (q) => closestOnMesh(tri, q).point, Math.max(1e-6, n(t)))[0];
    return p ? new Curve(polyline(p), 'PolylineCurve') : null;
  },
  /* -- as curves joined from others -- */
  get SegmentCount(): number {
    return this.$segments().length;
  },
  SegmentCurve(i: unknown): Curve | null {
    return pieces(this)[Number(i)]?.DuplicateCurve() ?? null;
  },
  Explode(): Curve[] {
    return pieces(this).map((k) => k.DuplicateCurve());
  },
  get IsNested(): boolean {
    return false;
  },
  get HasGap(): boolean {
    return this instanceof PolyCurve && this.FindNextGap(0) > 0;
  },
  RemoveNesting(): boolean {
    return false;
  },
  /* -- of straight sides -- */
  Parameter(i: unknown): number {
    return curveKnots(this.c)[Number(i)] ?? UNSET;
  },
  SetParameter(i: unknown, t: unknown): void {
    const k = curveKnots(this.c).map((x, j) => (j === Number(i) ? n(t) : x));
    // (They must go up: any other is not taken.)
    if (this.c.degree !== 1 || k.some((x, j) => j > 0 && !(x > (k[j - 1] as number)))) return;
    this.c = { ...this.c, knots: [k[0] as number, ...k, k.at(-1) as number] };
  },
  /** Its parameter the way from its start. */
  SetArcLengthParameterization(_t?: unknown): void {
    if (this.c.degree !== 1) return;
    const k = [0];
    for (const [i, p] of this.c.points.slice(1).entries()) k.push((k.at(-1) as number) + dist(p, this.c.points[i] as Vec3));
    this.c = { ...this.c, knots: [0, ...k, k.at(-1) as number] };
  },
  ToArray(): Point3d[] {
    return this.c.points.map((p) => pt([...p] as Vec3));
  },
  SegmentDomain(i: unknown): Interval {
    const k = this.$marks();
    return new Interval(k[Number(i)], k[Number(i) + 1]);
  },
  SegmentIndex(t: unknown): number {
    const k = this.$marks();
    return Math.max(
      0,
      Math.min(
        k.length - 2,
        k.findLastIndex((x) => x <= n(t)),
      ),
    );
  },
  SegmentIndexes(d: unknown, a: unknown, b: unknown): number {
    const at = (t: number) => (this as unknown as { SegmentIndex(t: number): number }).SegmentIndex(t);
    const [i, last] = [at(interval(d).T0), at(interval(d).T1)];
    // (Where it stops at the very beginning of a piece, that one is not in it.)
    const j = last > i && Math.abs((this.$marks()[last] as number) - interval(d).T1) < 1e-12 ? last - 1 : last;
    // (The second is the one after the last.)
    [(a as Out).v, (b as Out).v] = [i, j + 1];
    return j - i + 1;
  },
  SegmentCurveParameter(t: unknown): number {
    const k = this.$marks();
    const i = Math.max(
      0,
      Math.min(
        k.length - 2,
        k.findLastIndex((x) => x <= n(t)),
      ),
    );
    const { T0, T1 } = (pieces(this)[i] as Curve).Domain as Interval;
    return T0 + new Interval(k[i], k[i + 1]).NormalizedParameterAt(t) * (T1 - T0);
  },
  PolyCurveParameter(i: unknown, t: unknown): number {
    const k = this.$marks();
    const { T0, T1 } = (pieces(this)[Number(i)] as Curve).Domain as Interval;
    return new Interval(k[Number(i)], k[Number(i) + 1]).ParameterAt((n(t) - T0) / (T1 - T0));
  },
  DuplicatePolyCurve(): Curve {
    return this.DuplicateCurve();
  },
  CleanUp(): Curve | null {
    return null;
  },
  GetSubCurves(): Curve[] {
    return this.DuplicateSegments() as Curve[];
  },
  GetConicSectionType(...a: unknown[]): NetEnum {
    const round = circleOf(this.c);
    const e: Conic | null = round ? { kind: 'Circle', centre: round.plane.o, foci: [round.plane.o, round.plane.o] } : conicOf(this.c);
    const [f1, f2, centre] = outs(a);
    if (f1 && f2 && centre) [f1.v, f2.v, centre.v] = e ? [pt(e.foci[0]), pt(e.foci[1]), pt(e.centre)] : [new Point3d(), new Point3d(), new Point3d()];
    const kind = e?.kind ?? 'Unknown';
    return new NetEnum('ConicSectionType', kind, ['Unknown', 'Circle', 'Ellipse', 'Hyperbola', 'Parabola'].indexOf(kind));
  },
});
/** Where a flat curve changes the way it bends, or bends the most. */
function bendsAt(c: CoreCurve, what: 'turn' | 'most'): number[] {
  const list = samples(c, 32).map((s) => s.u);
  const pl = curvePlane(c);
  const k = (t: number): number => {
    const v = curvature(c, t);
    return what === 'most' || !pl ? length(v) : dot(cross(curveTangent(c, t), v), pl.z);
  };
  const out: number[] = [];
  if (what === 'turn') {
    if (!pl) return out;
    for (let i = 1; i < list.length; i++) {
      let [a, b] = [list[i - 1] as number, list[i] as number];
      if (!(k(a) * k(b) < 0)) continue;
      for (let j = 0; j < 60; j++) {
        const m = (a + b) / 2;
        if (k(a) * k(m) <= 0) b = m;
        else a = m;
      }
      out.push((a + b) / 2);
    }
    return out;
  }
  for (let i = 1; i + 1 < list.length; i++) {
    let [a, b] = [list[i - 1] as number, list[i + 1] as number];
    const m = k(list[i] as number);
    if (!(m > k(a) * (1 + 1e-9) && m >= k(b) * (1 + 1e-9))) continue;
    for (let j = 0; j < 80; j++) {
      const [p, q] = [a + (b - a) / 3, b - (b - a) / 3];
      if (k(p) < k(q)) a = p;
      else b = q;
    }
    out.push((a + b) / 2);
  }
  return out;
}
interface Conic {
  readonly kind: 'Circle' | 'Ellipse' | 'Hyperbola' | 'Parabola';
  /** (Of a parabola its foremost point.) */
  readonly centre: Vec3;
  readonly foci: readonly [Vec3, Vec3];
}
/** The curve of the second degree a flat curve is a piece of: Ax² + Bxy + Cy² + Dx + Ey + F = 0 at every place of it. */
export function conicOf(c: CoreCurve, t = 1e-6): Conic | null {
  const pl = curvePlane(c);
  if (!pl || c.degree < 2) return null;
  const flat = samples(c, 16).map((s) => toPlane(pl, s.p));
  const [mx, my] = [0, 1].map((k) => flat.reduce((s, p) => s + (p[k] as number), 0) / flat.length) as [number, number];
  const size = Math.max(...flat.map((p) => Math.hypot(p[0] - mx, p[1] - my)));
  if (!(size > 0)) return null;
  const at = flat.map((p) => [(p[0] - mx) / size, (p[1] - my) / size] as const);
  const rows = at.map(([x, y]) => [x * x, x * y, y * y, x, y, 1]);
  const six = [0, 1, 2, 3, 4, 5];
  const least = eigen(six.map((i) => six.map((j) => rows.reduce((s, r) => s + (r[i] as number) * (r[j] as number), 0))));
  // A straight one lies on many of them.
  if ((least[1]?.value as number) < 1e-12) return null;
  const [A, B, C, D, E, F] = (least[0] as { vector: readonly number[] }).vector as [number, number, number, number, number, number];
  for (const [x, y] of at) {
    const steep = Math.hypot(2 * A * x + B * y + D, B * x + 2 * C * y + E);
    if (Math.abs(A * x * x + B * x * y + C * y * y + D * x + E * y + F) * size > t * Math.max(steep, 1e-9)) return null;
  }
  const back = (x: number, y: number): Vec3 => add(pl.o, add(scale(pl.x, x * size + mx), scale(pl.y, y * size + my)));
  const axes = eigen([
    [A, B / 2],
    [B / 2, C],
  ]).sort((p, q) => Math.abs(p.value) - Math.abs(q.value)) as { value: number; vector: [number, number] }[];
  const [low, high] = axes as [{ value: number; vector: [number, number] }, { value: number; vector: [number, number] }];
  if (Math.abs(low.value) < 1e-7 * Math.abs(high.value)) {
    // One way only does it bend: along the other it runs on, faster and faster.
    const [u, w, l] = [low.vector, high.vector, high.value];
    const [e, d] = [D * u[0] + E * u[1], D * w[0] + E * w[1]];
    if (Math.abs(e) < 1e-12) return null;
    const [w0, u0] = [-d / (2 * l), -(F - (d * d) / (4 * l)) / e];
    const p = -e / l / 4;
    const spot = (k: number) => back(u[0] * k + w[0] * w0, u[1] * k + w[1] * w0);
    return { kind: 'Parabola', centre: spot(u0), foci: [spot(u0 + p), spot(u0 + p)] };
  }
  const det = 4 * A * C - B * B;
  const [x, y] = [(B * E - 2 * C * D) / det, (B * D - 2 * A * E) / det];
  const rest = F + (D * x + E * y) / 2;
  const half = axes.map((a) => -rest / a.value);
  if (half.every((h) => h <= 0) || Math.abs(rest) < 1e-12) return null;
  const kind = half.every((h) => h > 0) ? 'Ellipse' : 'Hyperbola';
  // The longer way of an ellipse; the way a hyperbola meets.
  const k = (half[0] as number) > (half[1] as number) ? 0 : 1;
  const far = Math.sqrt(Math.abs((half[k] as number) - (half[1 - k] as number)));
  const way = (axes[k] as { vector: [number, number] }).vector;
  return { kind, centre: back(x, y), foci: [back(x + way[0] * far, y + way[1] * far), back(x - way[0] * far, y - way[1] * far)] };
}
/** The whole ellipse a closed curve is, when it is one. */
function ellipseOf(c: CoreCurve, t: number): Ellipse | null {
  const round = circleOf(c, t);
  if (round) {
    // Of an arc the first of its ways goes to where it begins.
    const { o, x, y, z } = round.plane;
    const at = add(scale(x, Math.cos(round.a0)), scale(y, Math.sin(round.a0)));
    return new Ellipse(new Plane({ o, x: at, y: cross(z, at), z }), round.radius, round.radius);
  }
  if (!isClosedCurve(c) || c.degree < 2) return null;
  const out: Out = { v: null };
  const p = samples(c, 16).map((s) => pt(s.p));
  const fitted = (OWN_SHAPES.Ellipse as { TryFitEllipseToPoints(l: unknown, out: Out): boolean }).TryFitEllipseToPoints;
  if (!fitted(p, out)) return null;
  const e = out.v as Ellipse;
  const on = e.$curve();
  return p.every((q) => dist(curvePoint(on, closestParam(on, xyz(q))), xyz(q)) <= Math.max(t, 1e-9)) ? e : null;
}
/** Laid anew with so many control points: evenly along its length. */
function refitTo(c: CoreCurve, count: number, degree: number): CoreCurve {
  const inner = Math.max(0, count - degree - 1);
  const [a, b] = curveDomain(c);
  const knots = [
    ...new Array<number>(degree + 1).fill(a),
    ...Array.from({ length: inner }, (_, i) => paramAtLength(c, ((i + 1) / (inner + 1)) * curveLength(c))),
    ...new Array<number>(degree + 1).fill(b),
  ];
  return refit(c, knots, degree);
}

/* ------------------------------------------------------ control points, knots -- */

give(CurvePoints, {
  get ControlPolygonLength(): number {
    const p = (this.$each() as ControlPoint[]).map((q) => q.p);
    return p.slice(1).reduce((s, q, i) => s + dist(q, p[i] as Vec3), 0);
  },
  EnsurePrivateCopy(): void {
    // Every curve has its own already.
  },
  ChangeEndWeights(a: unknown, b: unknown): boolean {
    // By the pace the two are gone at, and all of them as many times as large.
    const c = (this as unknown as { c: Curve }).c;
    const { weights: w, degree } = c.c;
    const k = (n(a) / (w[0] as number) / (n(b) / (w.at(-1) as number))) ** (1 / degree);
    if (!(k > 0)) return false;
    const made = anotherPace(c.c, k);
    const f = n(a) / (made.weights[0] as number);
    c.c = { ...made, weights: made.weights.map((x) => x * f) };
    return true;
  },
  MakeRational(): boolean {
    ((this as unknown as { c: Curve }).c as { $weighed?: boolean }).$weighed = true;
    return true;
  },
  MakeNonRational(): boolean {
    // (The weights are dropped, as openNURBS does it: a circle is a circle no more.)
    const c = (this as unknown as { c: Curve }).c;
    c.c = { ...c.c, weights: c.c.weights.map(() => 1) };
    (c as { $weighed?: boolean }).$weighed = false;
    return true;
  },
  GetPoint(i: unknown, out?: unknown): boolean | Point3d {
    const p = this.$get(i) as ControlPoint;
    if (!out) return p.Location;
    // With its weight when four numbers are asked for (all of them times the weight, as openNURBS keeps them).
    (out as Out).v = (out as Out).v instanceof Point4d ? new Point4d(p.Location.X * p.Weight, p.Location.Y * p.Weight, p.Location.Z * p.Weight, p.Weight) : p.Location;
    return true;
  },
  GetWeight(i: unknown): number {
    return (this.$get(i) as ControlPoint).Weight;
  },
  /** Which control points lie on the one before them, and which nearly do. */
  ValidateSpacing(near: unknown, on: unknown, close: unknown, stacked: unknown): boolean {
    const p = (this as unknown as { c: Curve }).c.c.points;
    const [a, b]: [number[], number[]] = [[], []];
    for (let i = 1; i < p.length; i++) {
      const d = dist(p[i - 1] as Vec3, p[i] as Vec3);
      if (d <= n(on)) b.push(i);
      else if (d <= n(near)) a.push(i);
    }
    [(close as Out).v, (stacked as Out).v] = [a, b];
    return a.length + b.length > 0;
  },
});
give(Knots, {
  EnsurePrivateCopy(): void {
    // Every curve has its own already.
  },
  KnotMultiplicity(i: unknown): number {
    const k = this.$each() as number[];
    return k.filter((x) => x === k[Number(i)]).length;
  },
  get IsClampedStart(): boolean {
    const { knots, degree } = (this as unknown as { c: Curve }).c.c;
    return knots.filter((x) => Math.abs(x - (knots[degree] as number)) < 1e-12).length >= degree;
  },
  get IsClampedEnd(): boolean {
    const { knots, degree } = (this as unknown as { c: Curve }).c.c;
    return knots.filter((x) => Math.abs(x - (knots[knots.length - 1 - degree] as number)) < 1e-12).length >= degree;
  },
  ClampEnd(which: unknown): boolean {
    const own = (this as unknown as { c: Curve }).c;
    const { start, end } = ends(which);
    own.c = clampEnds(own.c, start, end);
    return true;
  },
  /** The knot openNURBS leaves out and others keep. */
  SuperfluousKnot(start: unknown): number {
    const { knots } = (this as unknown as { c: Curve }).c.c;
    return (start === true ? knots[0] : knots.at(-1)) as number;
  },
  CreatePeriodicKnots(step: unknown): boolean {
    const own = (this as unknown as { c: Curve }).c;
    own.c = { ...own.c, knots: own.c.knots.map((_, i) => (i - own.c.degree) * n(step)) };
    return true;
  },
  get KnotStyle(): NetEnum {
    const own = (this as unknown as { c: Curve }).c.c;
    const { degree: k, knots } = own;
    // (The two openNURBS leaves out are left out here too.)
    const all = knots.slice(1, -1);
    const inner = knots.slice(k, knots.length - k);
    const even = (l: readonly number[]) => l.slice(1).every((x, i) => Math.abs(x - (l[i] as number) - ((l[1] as number) - (l[0] as number))) <= 1e-8 * Math.abs((l[1] as number) - (l[0] as number)));
    const held = (l: readonly number[]) => l.every((x) => Math.abs(x - (l[0] as number)) < 1e-12);
    const clamped = held(all.slice(0, k)) && held(all.slice(-k));
    const full = inner.slice(1, -1).every((x) => inner.filter((y) => Math.abs(x - y) < 1e-12).length >= k);
    const which = !clamped ? (even(all) ? 1 : 5) : inner.length === 2 ? 3 : even(inner) ? 2 : full ? 3 : 4;
    return new NetEnum('KnotStyle', ['Unknown', 'Uniform', 'QuasiUniform', 'PiecewiseBezier', 'ClampedEnd', 'NonUniform'][which] as string, which);
  },
});

/** The parameters of the corners of a polyline. */
const curveKnots = (c: CoreCurve): number[] => (c.degree === 1 ? c.knots.slice(1, -1) : []);

/* ------------------------------------------------- what belongs to curves at large -- */

const lies = (c: CoreCurve, pl: Plane): boolean => samples(c, 8).every((s) => Math.abs(toPlane(pl, s.p)[2]) < 1e-6);
const flatIn = (c: CoreCurve, pl: Plane): CoreCurve => ({ ...c, points: c.points.map((p) => fromPlane(pl, [toPlane(pl, p)[0], toPlane(pl, p)[1], 0])) });
const meshes = (l: unknown): TriMesh[] => (canEach(l) ? each(l) : [l]).map((m) => meshOf(m).$tri());
const listed = (l: unknown): CoreCurve[] => (canEach(l) && !(l instanceof Polyline) ? each(l) : [l]).map(curveOf);
const across = (dir: Vec3) => (t: TriMesh) => (p: Vec3) => rayMesh(t, p, dir)?.point ?? rayMesh(t, p, scale(dir, -1))?.point ?? null;
/** A chain that hangs between two points, along the way told, and where it hangs lowest. */
function chain(a: unknown, b: unknown, axis: unknown, l: unknown, corners: boolean, count: number, more: readonly unknown[]): Curve {
  const [p, q] = [xyz(a), xyz(b)];
  // The axis tells the way the chain opens to: against the pull.
  const up = axis instanceof Point3d && length(xyz(axis)) > 0 ? xyz(axis) : ([0, 0, 1] as Vec3);
  const c = new Curve(catenary(p, q, n(l), up), 'NurbsCurve');
  if (corners && count > 1) c.c = polyline((c.DivideByCount(count - 1, true) as number[]).map((t) => curvePoint(c.c, t)));
  const g = unit(up);
  const list = samples(c.c, 24);
  const lowest = list.reduce((m, s) => (dot(s.p, g) < dot(m.p, g) - 1e-12 ? s : m));
  let t = lowest.u;
  if (c.c.degree > 1) {
    const i = list.indexOf(lowest);
    let [lo, hi] = [(list[Math.max(0, i - 1)] as { u: number }).u, (list[Math.min(list.length - 1, i + 1)] as { u: number }).u];
    for (let k = 0; k < 90; k++) {
      const [x, y] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
      if (dot(curvePoint(c.c, x), g) < dot(curvePoint(c.c, y), g)) hi = y;
      else lo = x;
    }
    t = (lo + hi) / 2;
  }
  const [apex, at, long, off] = outs(more);
  if (apex) apex.v = pt(curvePoint(c.c, t));
  if (at) at.v = t;
  if (long) long.v = curveLength(c.c);
  if (off) off.v = Math.abs(curveLength(c.c) - n(l));
  return c;
}
export const OWN_CURVES: Readonly<Record<string, object>> = {
  Curve: {
    CreateTweenCurvesWithMatching: (a: unknown, b: unknown, k: unknown) => tweenCurves(curveOf(a), curveOf(b), Number(k)).map(named),
    CreateTweenCurvesWithSampling: (a: unknown, b: unknown, k: unknown, places: unknown) => tweenSampled(curveOf(a), curveOf(b), Number(k), Number(places)).map(named),
    CreateBlendCurve: (...a: unknown[]) => {
      const at = (x: unknown): 0 | 1 | 2 => (x instanceof NetEnum ? (Math.min(2, x.value) as 0 | 1 | 2) : 1);
      if (typeof a[1] === 'number') {
        // From a place of each: the part before it stays when it is not turned round.
        const part = (c: unknown, t: unknown, back: unknown): [CoreCurve, 'start' | 'end'] => {
          const k = curveOf(c);
          const [d0, d1] = curveDomain(k);
          const u = Math.max(d0, Math.min(d1, asKept(c, t)));
          return back === true ? [u >= d1 ? k : subCurve(k, u, d1), u >= d1 ? 'end' : 'start'] : [u <= d0 ? k : subCurve(k, d0, u), u <= d0 ? 'start' : 'end'];
        };
        const [p, e] = part(a[0], a[1], a[2]);
        const [q, f] = part(a[4], a[5], a[6]);
        return new Curve(blendCurve(p, e, q, f, [at(a[3]), at(a[7])]));
      }
      return new Curve(blendCurve(curveOf(a[0]), 'end', curveOf(a[1]), 'start', at(a[2]), a[3] === undefined ? 1 : n(a[3]), a[4] === undefined ? 1 : n(a[4])));
    },
    CreateMatchCurve: (a: unknown, backA: unknown, how: unknown, b: unknown, backB: unknown, ..._more: unknown[]) => [
      new Curve(matchCurve(curveOf(a), backA === true ? 'start' : 'end', curveOf(b), backB === true ? 'start' : 'end', how instanceof NetEnum ? (Math.min(2, how.value) as 0 | 1 | 2) : 1)),
    ],
    CreateArcBlend: (p: unknown, d: unknown, q: unknown, e: unknown, ratio: unknown) => {
      const [a, s, b, t] = [xyz(p), unit(xyz(d)), xyz(q), unit(xyz(e))];
      // Two arcs that meet: the middle where the sides of both, in the ratio told, are as long as they touch.
      const v = sub(b, a);
      const k = Math.max(1e-9, n(ratio));
      const [A, B, C] = [2 * k * (dot(s, t) - 1), 2 * (dot(v, add(scale(s, 1), scale(t, k))) * -1), dot(v, v)];
      const root = Math.abs(A) < 1e-12 ? -C / B : (-B - Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
      const l = root > 0 ? root : (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
      if (!(l > 0)) return null;
      const [m, w] = [add(a, scale(s, l)), sub(b, scale(t, l * k))];
      const mid = add(m, scale(sub(w, m), 1 / (1 + k)));
      const joined = joinCurves([arcThrough(a, s, mid), reverseCurve(arcThrough(b, scale(t, -1), mid))], 1e-6);
      return joined.length === 1 ? new Curve(joined[0] as CoreCurve) : null;
    },
    CreateSoftEditCurve: (c: unknown, t: unknown, by: unknown, reach: unknown, fixed: unknown) => {
      const k = curveOf(c);
      const l = curveLength(k);
      const mid = curveLength(k, curveDomain(k)[0], asKept(c, t));
      // As many control points as it takes to bend softly within the reach.
      const count = Math.min(400, Math.max(k.points.length, Math.ceil((l / Math.max(1e-9, n(reach))) * 12)));
      const fine = refitTo(k, count, Math.max(3, k.degree));
      const [d0, d1] = curveDomain(fine);
      const share = (i: number): number => {
        const g = fine.points.length > 1 ? new Curve(fine) : null;
        const u = g ? ((g.GrevilleParameters() as number[])[i] as number) : d0;
        const at = curveLength(k, d0, Math.max(d0, Math.min(d1, u)));
        if (fixed === true && (i === 0 || i === fine.points.length - 1)) return 0;
        const x = Math.abs(at - mid) / Math.max(1e-9, n(reach));
        return x >= 1 ? 0 : (1 - x * x) ** 2;
      };
      return new Curve({ ...fine, points: fine.points.map((p, i) => add(p, scale(xyz(by), share(i)))) });
    },
    CreatePeriodicCurve: (c: unknown, _smooth?: unknown) => (isClosedCurve(curveOf(c)) ? new Curve(makePeriodic(curveOf(c)), 'NurbsCurve') : null),
    CreateArcCornerRectangle: (r: unknown, radius: unknown) => new Curve(roundedRectangle(r as Rectangle3d, n(radius), null)),
    CreateConicCornerRectangle: (r: unknown, rho: unknown) => new Curve(roundedRectangle(r as Rectangle3d, Math.min((r as Rectangle3d).Width, (r as Rectangle3d).Height) / 4, n(rho))),
    CreateCatenaryCurveFromLength: (a: unknown, b: unknown, axis: unknown, l: unknown, smooth?: unknown, count?: unknown, ...m: unknown[]) =>
      chain(a, b, axis, l, smooth === false, Number(count ?? 0), m),
    CreateRevisionCloud: (c: unknown, k: unknown, angle: unknown, flip?: unknown) => {
      const p = c instanceof Curve ? (new Curve(c.c).DivideByCount(k, true) as number[]).map((t) => curvePoint(c.c, t)) : points(c);
      const [turn, back] = c instanceof Curve ? [n(angle), flip === true] : [n(k), angle === true];
      const ring = c instanceof Curve && isClosedCurve(c.c) ? [...p, p[0] as Vec3] : p;
      const z = fitPlane(ring)?.z ?? ([0, 0, 1] as Vec3);
      const parts = ring.slice(1).map((q, i) => {
        const a = ring[i] as Vec3;
        const [m, d] = [scale(add(a, q), 0.5), sub(q, a)];
        const out = scale(unit(cross(d, z)), (length(d) / 2) * Math.tan(turn / 4) * (back ? -1 : 1));
        return arcBy(a, add(m, out), q);
      });
      return new Curve(joinCurves(parts, 1e-6)[0] as CoreCurve);
    },
    MakeEndsMeet: (a: unknown, startA: unknown, b: unknown, startB: unknown) => {
      const [p, q] = [a as Curve, b as Curve];
      const end = (c: Curve, start: unknown) => (start === true ? (c.c.points[0] as Vec3) : (c.c.points.at(-1) as Vec3));
      const m = scale(add(end(p, startA), end(q, startB)), 0.5);
      for (const [c, start] of [
        [p, startA],
        [q, startB],
      ] as const)
        if (start === true) c.SetStartPoint(pt(m));
        else c.SetEndPoint(pt(m));
      return true;
    },
    GetFilletPoints: (a: unknown, b: unknown, r: unknown, s: unknown, t: unknown, outS: unknown, outT: unknown, plane: unknown) => {
      const [p, q] = [curveOf(a), curveOf(b)];
      const { arc: made } = curveFillet(p, curvePoint(p, asKept(a, s)), q, curvePoint(q, asKept(b, t)), n(r));
      if (!made) return false;
      const [e, f] = [made.points[0] as Vec3, made.points.at(-1) as Vec3];
      const first = dist(curvePoint(p, closestParam(p, e)), e) <= dist(curvePoint(p, closestParam(p, f)), f);
      (outS as Out).v = asTold(a, closestParam(p, first ? e : f));
      (outT as Out).v = asTold(b, closestParam(q, first ? f : e));
      const c = circleOf(made);
      (plane as Out).v = new Plane(c?.plane);
      return true;
    },
    CreateFilletCurves: (a: unknown, at: unknown, b: unknown, bt: unknown, r: unknown, join: unknown, trim: unknown, ..._m: unknown[]) => {
      const [p, q] = [curveOf(a), curveOf(b)];
      const f = curveFillet(p, xyz(at), q, xyz(bt), n(r));
      const parts = trim === false ? [p, q] : [f.a, f.b];
      const all = [...parts, ...(f.arc ? [f.arc] : [])];
      return (join === true ? joinCurves(all, 1e-4) : all).map(named);
    },
    ProjectToMesh: (c: unknown, m: unknown, dir: unknown, t: unknown, ..._a: unknown[]) => {
      const tris = meshes(m);
      const drop = across(unit(xyz(dir)));
      return listed(c).flatMap((k) => tris.flatMap((tri) => onMesh(k, drop(tri), Math.max(1e-6, n(t))).map((p) => new Curve(polyline(p), 'PolylineCurve'))));
    },
    GetDistancesBetweenCurves: (a: unknown, b: unknown, _t: unknown, far: unknown, farA: unknown, farB: unknown, near: unknown, nearA: unknown, nearB: unknown) => {
      const [p, q] = [curveOf(a), curveOf(b)];
      let [most, least] = [
        { d: -1, a: 0, b: 0 },
        { d: Infinity, a: 0, b: 0 },
      ];
      for (const [x, y, turned] of [
        [p, q, false],
        [q, p, true],
      ] as const)
        for (const s of samples(x, 24)) {
          const u = closestParam(y, s.p);
          const d = dist(s.p, curvePoint(y, u));
          const hit = turned ? { d, a: u, b: s.u } : { d, a: s.u, b: u };
          if (d > most.d) most = hit;
          if (d < least.d) least = hit;
        }
      for (const [o, v] of [
        [far, most.d],
        [farA, asTold(a, most.a)],
        [farB, asTold(b, most.b)],
        [near, least.d],
        [nearA, asTold(a, least.a)],
        [nearB, asTold(b, least.b)],
      ] as const)
        (o as Out).v = v;
      return true;
    },
    PlanarClosedCurveRelationship: (a: unknown, b: unknown, plane: unknown, t: unknown) => {
      const pl = planeOf(plane);
      const [p, q] = [flatIn(curveOf(a), pl), flatIn(curveOf(b), pl)];
      const crossed = curveCurveIntersections(p, q, Math.max(1e-7, n(t))).length > 0;
      const inside = (x: CoreCurve, y: CoreCurve) => samples(x, 6).every((s) => containment(y, s.p, pl) !== 0);
      const name = inside(p, q) ? 'AInsideB' : inside(q, p) ? 'BInsideA' : crossed ? 'MutualIntersection' : 'Disjoint';
      return enumValue(REGIONS, name);
    },
    CreateTextOutlines: (s: unknown, _font: unknown, height: unknown, _style: unknown, _loops: unknown, plane: unknown, ..._a: unknown[]) => {
      const pl = planeOf(plane);
      const made = now().later(() => textOutlines(text(s), n(height)));
      return made.curves.map((c) => new Curve({ ...c, points: c.points.map((p) => fromPlane(pl, p)) }));
    },
    CreateCurve2View: (a: unknown, b: unknown, u: unknown, v: unknown, ..._t: unknown[]) => {
      // The two curves drawn out along their directions, and where the two walls meet.
      const wall = (c: unknown, d: unknown) => {
        const far = 10 * Math.max(1, ...[a, b].flatMap((k) => (k as Curve).$reach().map((p) => length(p))));
        const way = scale(unit(xyz(d)), far);
        const k = curveOf(c);
        const p = { ...k, points: k.points.map((q) => sub(q, way)) };
        return new Brep((run<OcShape[]>('extrudeShape', { curves: [p], vector: scale(way, 2) })[0] ?? fail('InvalidOperationException', 'Nothing came of it.')) as OcShape);
      };
      return meets(wall(a, u), wall(b, v)).curves.map(named);
    },
    /** Curves put in order, end to end: for each run which of them follow one another, and which of those are turned round. */
    SortCurves: (l: unknown, t: unknown, out: unknown): boolean => {
      const c = (canEach(l) ? each(l) : [l]).map(curveOf);
      const near = (p: Vec3, q: Vec3) => dist(p, q) <= Math.max(1e-9, n(t));
      const tips = c.map((k) => [curvePoint(k, curveDomain(k)[0]), curvePoint(k, curveDomain(k)[1])] as [Vec3, Vec3]);
      const left = new Set(c.keys());
      const runs: SortedSegment[][] = [];
      for (const first of c.keys()) {
        if (!left.delete(first)) continue;
        const run = [new SortedSegment(first, false)];
        let [start, end] = tips[first] as [Vec3, Vec3];
        for (let more = !near(start, end); more; ) {
          more = false;
          for (const i of left) {
            const [a, b] = tips[i] as [Vec3, Vec3];
            if (near(end, a) || near(end, b)) {
              const back = !near(end, a);
              run.push(new SortedSegment(i, back));
              end = back ? a : b;
            } else if (near(start, b) || near(start, a)) {
              const back = !near(start, b);
              run.unshift(new SortedSegment(i, back));
              start = back ? b : a;
            } else continue;
            left.delete(i);
            more = !near(start, end);
            break;
          }
        }
        runs.push(run);
      }
      (out as Out).v = new List(runs.map((r) => new List(r)));
      return runs.length > 0;
    },
  },
  NurbsCurve: {
    CreateSpiral: (...a: unknown[]) => {
      const rail = a[0] instanceof Curve ? a[0].c : null;
      if (!rail) {
        const [start, axis, from, pitch, turns, r0, r1] = a;
        const [o, z] = [xyz(start), unit(xyz(axis))];
        const p = sub(xyz(from), o);
        const x = unit(sub(p, scale(z, dot(p, z))));
        return new Curve(
          coil(
            (t) => add(o, scale(z, t * n(pitch) * n(turns))),
            () => [x, cross(z, x)],
            n(r0),
            n(r1),
            n(turns),
          ),
          'NurbsCurve',
        );
      }
      const [, t0, t1, from, _pitch, turns, r0, r1] = a;
      const [s, e] = [n(t0), n(t1)];
      const first = curveTangent(rail, s);
      const p = sub(xyz(from), curvePoint(rail, s));
      const x0 = sub(p, scale(first, dot(p, first)));
      const frames = new Curve(rail).GetPerpendicularFrames(Array.from({ length: 65 }, (_, i) => s + ((e - s) * i) / 64)) as Plane[];
      const base = frames[0] as Plane;
      const turn = length(x0) > 1e-12 ? Math.atan2(dot(x0, base.y), dot(x0, base.x)) : 0;
      return new Curve(
        coil(
          (t) => curvePoint(rail, s + (e - s) * t),
          (t) => {
            const f = frames[Math.round(t * 64)] as Plane;
            const [c, d] = [Math.cos(turn), Math.sin(turn)];
            return [add(scale(f.x, c), scale(f.y, d)), sub(scale(f.y, c), scale(f.x, d))];
          },
          n(r0),
          n(r1),
          n(turns) || 1,
        ),
        'NurbsCurve',
      );
    },
    /** Alike in every control point and weight within a tolerance; and in their knots, unless the pace does not matter. */
    IsDuplicate: (a: unknown, b: unknown, pace?: unknown, t?: unknown) => {
      const [p, q] = [curveOf(a), curveOf(b)];
      const e = Math.max(0, n(t ?? 0));
      const share = (c: CoreCurve) => {
        const [from, to] = curveDomain(c);
        return pace === true ? c.knots.map((k) => (k - from) / (to - from)) : c.knots;
      };
      const [k, l] = [share(p), share(q)];
      return (
        p.degree === q.degree &&
        p.points.length === q.points.length &&
        p.points.every((x, i) => dist(x, q.points[i] as Vec3) <= e && Math.abs((p.weights[i] as number) - (q.weights[i] as number)) <= e) &&
        k.every((x, i) => Math.abs(x - (l[i] as number)) <= Math.max(e, 1e-12))
      );
    },
    /** An arc without weights: so many control points, as near as they allow. */
    CreateFromArc: (a: unknown, degree?: unknown, count?: unknown) => {
      const [arc, d, k] = [a as Arc, Number(degree), Number(count)];
      if (degree === undefined) return arc.ToNurbsCurve();
      if (d < 1 || k <= d) return null;
      // Fitted to places at even angles.
      const [t0, t1] = [arc.a0, arc.a1];
      const at = Array.from({ length: 16 * k + 1 }, (_, i) => t0 + ((t1 - t0) * i) / (16 * k));
      const knots = [...new Array<number>(d).fill(t0), ...Array.from({ length: k - d + 1 }, (_, i) => t0 + ((t1 - t0) * i) / (k - d)), ...new Array<number>(d).fill(t1)];
      return new Curve(
        fitWithKnots(
          at.map((t) => xyz(arc.PointAt(t))),
          at,
          d,
          knots,
        ),
        'NurbsCurve',
      );
    },
    /** A circle without weights: control points evenly round a larger one, so that the curve between them comes as near as it can. */
    CreateFromCircle: (c: unknown, degree?: unknown, count?: unknown) => {
      if (degree === undefined) return (c as Circle).ToNurbsCurve();
      const [d, k] = [Number(degree), Number(count)];
      if (d < 1 || k < Math.max(3, d + 1)) return null;
      const { Plane: pl, Radius: r } = c as Circle;
      const ringOf = (size: number): CoreCurve => {
        const at = Array.from({ length: k }, (_, i) => {
          // (So that it begins where the circle does.)
          const angle = ((i - (d - 1) / 2) / k) * TAU;
          return fromPlane(pl, [size * Math.cos(angle), size * Math.sin(angle), 0]);
        });
        return { degree: d, knots: Array.from({ length: k + 2 * d + 1 }, (_, i) => i - d), points: [...at, ...at.slice(0, d)], weights: new Array<number>(k + d).fill(1) };
      };
      const one = ringOf(1);
      const far = [0, 0.25, 0.5, 0.75].map((x) => dist(curvePoint(one, 1 + x), pl.o));
      return new Curve(ringOf((r * 2) / (Math.min(...far) + Math.max(...far))), 'NurbsCurve');
    },
    /** With the same degree and the same knots, so that their control points match one for one; rebuilt first when a number of points is told. */
    MakeCompatible: (l: unknown, from?: unknown, to?: unknown, _how?: unknown, count?: unknown) => {
      const given = listed(l);
      const same = alike(Number(count ?? 0) > 3 ? given.map((c) => refitTo(c, Number(count), 3)) : given).map((c) => reparam(c, ...curveDomain(given[0] as CoreCurve)));
      const told = (p: unknown): p is Point3d => p instanceof Point3d && p.IsValid;
      const ends = [...(told(from) ? [polyline([xyz(from), xyz(from)])] : []), ...same, ...(told(to) ? [polyline([xyz(to), xyz(to)])] : [])];
      return ends.map((c) => new Curve(c, 'NurbsCurve'));
    },
    CreateHSpline: (l: unknown, a?: unknown, b?: unknown) => {
      const way = (v: unknown): Vec3 | null => (v instanceof Point3d && v.IsValid && length(xyz(v)) > 0 ? xyz(v) : null);
      return new Curve(splineThrough(points(l), { start: way(a), end: way(b), style: 'chord' }), 'NurbsCurve');
    },
    CreateParabolaFromVertex: (v: unknown, s: unknown, e: unknown) => {
      const [m, a, b] = [xyz(v), xyz(s), xyz(e)];
      const mid = scale(add(a, b), 0.5);
      return new Curve(makeCurve(2, [a, sub(scale(m, 2), mid), b]), 'NurbsCurve');
    },
    CreateParabolaFromPoints: (s: unknown, i: unknown, e: unknown) => {
      const [a, m, b] = [xyz(s), xyz(i), xyz(e)];
      return new Curve(makeCurve(2, [a, sub(scale(m, 2), scale(add(a, b), 0.5)), b]), 'NurbsCurve');
    },
  },
  ArcCurve: {},
};
/** An arc that leaves a point one way and arrives at another. */
function arcThrough(p: Vec3, way: Vec3, q: Vec3): CoreCurve {
  const d = sub(q, p);
  const z = cross(way, d);
  if (length(z) < 1e-9 * length(d)) return polyline([p, q]);
  const y = unit(cross(unit(z), way));
  const r = dot(d, d) / (2 * dot(d, y));
  const c = add(p, scale(y, r));
  const x = unit(sub(p, c));
  const e = sub(q, c);
  let a = Math.atan2(dot(e, way), dot(e, x));
  if (a <= 0) a += 2 * Math.PI;
  return arc(c, x, way, Math.abs(r), 0, a);
}
/** An arc by three points on it. */
function arcBy(a: Vec3, m: Vec3, b: Vec3): CoreCurve {
  const z = cross(sub(m, a), sub(b, m));
  if (length(z) < 1e-12) return polyline([a, b]);
  const [u, v] = [sub(m, a), sub(b, a)];
  const w = cross(u, v);
  const c = add(a, scale(add(scale(cross(w, u), dot(v, v)), scale(cross(v, w), dot(u, u))), 1 / (2 * dot(w, w))));
  const x = unit(sub(a, c));
  const y = cross(unit(w), x);
  const e = sub(b, c);
  let t = Math.atan2(dot(e, y), dot(e, x));
  if (t <= 0) t += 2 * Math.PI;
  return arc(c, x, y, dist(a, c), 0, t);
}
function coil(at: (t: number) => Vec3, sides: (t: number) => readonly [Vec3, Vec3], r0: number, r1: number, turns: number): CoreCurve {
  const count = Math.max(16, Math.ceil(Math.abs(turns) * 24));
  return interpolate(
    Array.from({ length: count + 1 }, (_, i) => {
      const t = i / count;
      const [x, y] = sides(t);
      const [r, a] = [r0 + (r1 - r0) * t, 2 * Math.PI * turns * t];
      return add(at(t), add(scale(x, r * Math.cos(a)), scale(y, r * Math.sin(a))));
    }),
    3,
  );
}
function roundedRectangle(r: Rectangle3d, radius: number, rho: number | null): CoreCurve {
  const c = r.$corners();
  const parts: CoreCurve[] = [];
  const cut = (i: number, j: number): Vec3 => add(c[i] as Vec3, scale(unit(sub(c[j] as Vec3, c[i] as Vec3)), radius));
  for (let i = 0; i < 4; i++) {
    const [p, q] = [(i + 3) % 4, (i + 1) % 4];
    const [a, b] = [cut(i, p), cut(i, q)];
    const w = rho === null ? Math.SQRT1_2 : rho / (1 - rho);
    parts.push(makeCurve(2, [a, c[i] as Vec3, b], [1, w, 1]), polyline([b, cut(q, i)]));
  }
  return joinCurves(parts, 1e-7)[0] as CoreCurve;
}
