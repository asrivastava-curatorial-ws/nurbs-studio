/**
 * What Rhino's small shapes can do besides: domains, planes, lines, polylines, circles, arcs,
 * rectangles, boxes, round solids, transformations and matrices.
 */
import {
  add,
  applyMatrix,
  type NurbsCurve as CoreCurve,
  cross,
  curveDomain,
  curvePoint,
  curveTangent,
  dist,
  dot,
  IDENTITY,
  length,
  type Matrix,
  multiply,
  rebuildCurve,
  rotation,
  scale,
  scaling,
  sub,
  translation,
  unit,
  type Vec3,
} from '../core';
import { fitPlane, fromPlane, isClosedCurve, planeFrom, planeFromNormal, planeInverse, planeMatrix, reparam, toPlane, transformPlane } from '../more';
import { eigen } from '../round';
import { circleTouching, sphereThrough } from '../tangents';
import {
  Arc,
  BoundingBox,
  Box,
  Circle,
  Cone,
  ControlPoint,
  Curve,
  Cylinder,
  curveOf,
  Drawn,
  Ellipse,
  enumValue,
  INSIDE,
  Interval,
  interval,
  Line,
  MeshFace,
  matrix,
  NumberTable,
  n,
  Plane,
  Point2d,
  Point3d,
  Polyline,
  planeOf,
  points,
  pt,
  Rectangle3d,
  Shape,
  Sphere,
  Surface,
  TAU,
  Torus,
  Transform,
  UNSET,
  Vector3d,
  vec,
  xyz,
} from './geometry';
import { give, type Out, Point4d, Quaternion } from './kinds';
import { each, type HostType, makeEnum, type Net, type NetEnum } from './runtime';

const close = (a: readonly number[], b: readonly number[], e: unknown): boolean => a.length === b.length && a.every((x, i) => x === b[i] || Math.abs(x - (b[i] as number)) <= n(e));
/** An angle told as itself, or as its sine and cosine; and what was told after it. */
const turned = (a: readonly unknown[]): [number, unknown[]] => (typeof a[1] === 'number' ? [Math.atan2(n(a[0]), a[1]), a.slice(2)] : [n(a[0]), a.slice(1)]);
const none = (): Vec3 => [UNSET, UNSET, UNSET];
const nowhere = (): Plane => new Plane({ o: none(), x: none(), y: none(), z: none() });
/** The least numbers' solution of many lines a·x = b, for up to four unknowns. */
export function leastSquares(rows: readonly (readonly number[])[], right: readonly number[]): number[] | null {
  const k = (rows[0] as readonly number[]).length;
  const m = new NumberTable(k, k);
  const r = new Array<number>(k).fill(0);
  for (const [i, row] of rows.entries())
    for (let a = 0; a < k; a++) {
      r[a] = (r[a] as number) + (row[a] as number) * (right[i] as number);
      for (let b = 0; b < k; b++) m.$set(a, b, m.$get(a, b) + (row[a] as number) * (row[b] as number));
    }
  if (!m.Invert(1e-14)) return null;
  return r.map((_, a) => r.reduce((s, x, b) => s + m.$get(a, b) * x, 0));
}

/* ----------------------------------------------------------- domains, planes -- */

give(Interval, {
  ParameterIntervalAt(i: unknown): Interval {
    return new Interval(this.ParameterAt(interval(i).T0), this.ParameterAt(interval(i).T1));
  },
  NormalizedIntervalAt(i: unknown): Interval {
    return new Interval(this.NormalizedParameterAt(interval(i).T0), this.NormalizedParameterAt(interval(i).T1));
  },
  Expand(by: unknown): void {
    // (One that runs backwards is turned round first.)
    [this.T0, this.T1] = [this.Min - n(by), this.Max + n(by)];
  },
  IncludesInterval(o: unknown, strict?: unknown): boolean {
    return this.IncludesParameter(interval(o).T0, strict) && this.IncludesParameter(interval(o).T1, strict);
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return close([this.T0, this.T1], [interval(o).T0, interval(o).T1], e);
  },
  CompareTo(o: unknown): number {
    return Math.sign(this.T0 - interval(o).T0 || this.T1 - interval(o).T1);
  },
});
/** How far a box reaches both ways along a plane. */
function reachIn(p: Plane, box: unknown): [Interval, Interval] {
  const q = (box as BoundingBox | Box).$reach().map((c) => toPlane(p, c));
  const both = (k: 0 | 1) => new Interval(Math.min(...q.map((c) => c[k])), Math.max(...q.map((c) => c[k])));
  return [both(0), both(1)];
}
give(Plane, {
  ValueAt(p: unknown): number {
    return this.DistanceTo(p) as number;
  },
  UpdateEquation(): boolean {
    this.z = unit(cross(this.x, this.y));
    return true;
  },
  IsCoplanar(o: unknown, t: unknown = 1e-9): boolean {
    const p = planeOf(o);
    return Math.abs(Math.abs(dot(p.z, this.z)) - 1) <= n(t) && Math.abs(toPlane(this, p.o)[2]) <= Math.max(n(t), 1e-9);
  },
  ExtendThroughBox(box: unknown, s: unknown, t: unknown): boolean {
    [(s as Out).v, (t as Out).v] = reachIn(this, box);
    return true;
  },
  DistanceTo(p: unknown, lo?: unknown, hi?: unknown): number | boolean {
    if (!(p instanceof BoundingBox)) return toPlane(this, xyz(p))[2];
    const d = p.$reach().map((c) => toPlane(this, c)[2]);
    [(lo as Out).v, (hi as Out).v] = [Math.min(...d), Math.max(...d)];
    return true;
  },
  Rotate(...a: unknown[]): boolean {
    const [angle, [axis, centre]] = turned(a);
    const p = transformPlane(this, rotation(centre === undefined ? this.o : xyz(centre), xyz(axis), angle));
    [this.o, this.x, this.y, this.z] = [p.o, p.x, p.y, p.z];
    return true;
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    const p = planeOf(o);
    return close([...this.o, ...this.x, ...this.y, ...this.z], [...p.o, ...p.x, ...p.y, ...p.z], e);
  },
});
give(Vector3d, {
  Rotate(...a: unknown[]): boolean {
    const [angle, [axis]] = turned(a);
    [this.X, this.Y, this.Z] = applyMatrix(rotation([0, 0, 0], xyz(axis), angle), xyz(this));
    return true;
  },
});
give(Shape, {
  Rotate(...a: unknown[]): boolean {
    const [angle, [axis, centre]] = turned(a);
    this.$move(rotation(centre === undefined ? [0, 0, 0] : xyz(centre), xyz(axis), angle));
    return true;
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return close(this.$reach().flat(), (o as Shape).$reach().flat(), e);
  },
});

/* ------------------------------------------------------------ lines, polylines -- */

give(Line, {
  /** As far as the corners of a box lie along it, and by so much more at both ends. */
  ExtendThroughBox(box: unknown, more: unknown = 0): boolean {
    const d = sub(this.b, this.a);
    if (!(length(d) > 0)) return false;
    const t = (box as BoundingBox | Box).$reach().map((c) => dot(sub(c, this.a), d) / dot(d, d));
    const k = n(more) / length(d);
    const [lo, hi, at] = [Math.min(...t) - k, Math.max(...t) + k, this.a];
    [this.a, this.b] = [add(at, scale(d, lo)), add(at, scale(d, hi))];
    return true;
  },
  get MaximumCoordinate(): number {
    return Math.max(...[...this.a, ...this.b].map(Math.abs));
  },
  IsFartherThan(d: unknown, o: unknown): boolean {
    return this.MinimumDistanceTo(o) > n(d);
  },
});
give(Polyline, {
  Trim(d: unknown): Polyline {
    const [p, i] = [this.$p(), interval(d)];
    const [a, b] = [Math.max(0, i.Min), Math.min(p.length - 1, i.Max)];
    const inner = p.filter((_, k) => k > a + 1e-12 && k < b - 1e-12);
    return new Polyline([xyz(this.PointAt(a)), ...inner, xyz(this.PointAt(b))]);
  },
  CollapseShortSegments(t: unknown): number {
    // The two ends of a side that is too short meet at its middle; the polyline's own ends stay.
    const p = this.$p();
    const was = p.length;
    for (;;) {
      let [best, at] = [n(t), -1];
      for (let i = 1; i < p.length; i++) {
        const d = dist(p[i - 1] as Vec3, p[i] as Vec3);
        if (d < best) [best, at] = [d, i];
      }
      if (at < 0 || p.length <= 2) break;
      const [a, b] = [p[at - 1] as Vec3, p[at] as Vec3];
      p.splice(at - 1, 2, at === 1 ? a : at === p.length - 1 ? b : scale(add(a, b), 0.5));
    }
    this.$a = p.map(pt);
    return was - p.length;
  },
  RemoveNearlyEqualSubsequentPoints(t: unknown): void {
    const kept: Vec3[] = [];
    for (const q of this.$p()) if (!kept.length || dist(q, kept.at(-1) as Vec3) > n(t)) kept.push(q);
    this.$a = kept.map(pt);
  },
  BreakAtAngles(angle: unknown): Polyline[] {
    const p = this.$p();
    const out: Vec3[][] = [[p[0] as Vec3]];
    for (let i = 1; i < p.length; i++) {
      const q = p[i] as Vec3;
      (out.at(-1) as Vec3[]).push(q);
      if (i === p.length - 1) break;
      const [a, b] = [sub(p[i - 1] as Vec3, q), sub(p[i + 1] as Vec3, q)];
      if (Math.atan2(length(cross(a, b)), dot(a, b)) <= n(angle) + 1e-12) out.push([q]);
    }
    return out.map((l) => new Polyline(l));
  },
  /** Triangles that fill a closed polyline, by its corners' numbers: ears are cut off one after another. */
  TriangulateClosedPolyline(): MeshFace[] | null {
    if (!this.IsClosed) return null;
    const p = this.$p().slice(0, -1);
    const pl = fitPlane(p);
    if (!pl || p.length < 3) return null;
    const q = p.map((v) => toPlane(pl, v));
    const turn = (a: Vec3, b: Vec3, c: Vec3) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const ring = q.map((_, i) => i);
    const area = q.reduce((s, a, i) => s + a[0] * (q[(i + 1) % q.length] as Vec3)[1] - (q[(i + 1) % q.length] as Vec3)[0] * a[1], 0);
    if (area < 0) ring.reverse();
    const out: MeshFace[] = [];
    for (let guard = 0; ring.length > 3 && guard < p.length * p.length; guard++) {
      const i = ring.findIndex((v, k) => {
        const [a, b, c] = [q[ring[(k + ring.length - 1) % ring.length] as number], q[v], q[ring[(k + 1) % ring.length] as number]] as [Vec3, Vec3, Vec3];
        if (turn(a, b, c) <= 0) return false;
        return ring.every((w) => {
          const x = q[w] as Vec3;
          return x === a || x === b || x === c || turn(a, b, x) <= 0 || turn(b, c, x) <= 0 || turn(c, a, x) <= 0;
        });
      });
      const at = Math.max(0, i);
      out.push(new MeshFace([ring[(at + ring.length - 1) % ring.length] as number, ring[at] as number, ring[(at + 1) % ring.length] as number]));
      ring.splice(at, 1);
    }
    out.push(new MeshFace([...ring]));
    return out;
  },
  DerivativeAt(t: unknown): Vector3d {
    return this.SegmentAt(Math.max(0, Math.min(this.SegmentCount - 1, Math.floor(n(t))))).Direction;
  },
  SegmentDirection(i: unknown): Vector3d {
    return this.SegmentAt(i).Direction;
  },
  SegmentTangent(i: unknown): Vector3d {
    return this.SegmentAt(i).UnitTangent;
  },
  IsValidWithinTolerance(t: unknown): boolean {
    return this.$a.length > 1 && (this.GetSegments() as Line[]).every((s) => s.Length > n(t));
  },
  IsConvexLoop(strictly: unknown): boolean {
    if (!this.IsClosed) return false;
    // Every corner turns the way the first does: it need not be flat.
    const p = this.$p().slice(0, -1);
    if (p.length < 3) return false;
    const sides = p.map((a, i) => sub(p[(i + 1) % p.length] as Vec3, a));
    const size = Math.max(...sides.map((d) => dot(d, d)));
    if (sides.some((d) => dot(d, d) <= 1e-24 * size)) return false;
    const turns = sides.map((d, i) => ({ d, e: sides[(i + 1) % p.length] as Vec3 })).map(({ d, e }) => ({ back: dot(d, e) < 0, z: cross(d, e) }));
    const first = turns.find((t) => length(t.z) > 1e-12 * size);
    if (!first) return false;
    return turns.every((t) => {
      if (length(t.z) <= 1e-12 * size) return !t.back && strictly !== true;
      const k = dot(t.z, first.z);
      return k > 1e-12 * size * size || (k >= -1e-12 * size * size && strictly !== true);
    });
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return close(this.$p().flat(), (o as Polyline).$p().flat(), e);
  },
});

/* ------------------------------------------------------------- circles and arcs -- */

give(Drawn, {
  IsInPlane(p: unknown, t: unknown): boolean {
    return this.$reach().every((q) => Math.abs(toPlane(planeOf(p), q)[2]) <= n(t));
  },
  ToNurbsCurve(degree?: unknown, count?: unknown): Curve {
    const c = this.$curve();
    return new Curve(reparam(count === undefined ? c : rebuildCurve(c, Number(count), Number(degree)), ...this.$range()), 'NurbsCurve');
  },
});
const derived = (p: Plane, r: number, k: unknown, t: unknown): Vector3d => {
  const a = n(t) + (Number(k) * Math.PI) / 2;
  return vec(add(scale(p.x, r * Math.cos(a)), scale(p.y, r * Math.sin(a))));
};
/** Turned about its own middle, unless another place is told. */
const turnedHere = {
  Rotate(this: Circle | Sphere, ...a: unknown[]): boolean {
    const [angle, [axis, centre]] = turned(a);
    this.$move(rotation(centre === undefined ? this.Plane.o : xyz(centre), xyz(axis), angle));
    return true;
  },
};
give(Circle, turnedHere);
give(Sphere, turnedHere);
give(Circle, {
  DerivativeAt(k: unknown, t: unknown): Vector3d {
    return derived(this.Plane, this.Radius, k, t);
  },
});
give(Arc, {
  get Diameter(): number {
    return 2 * this.Radius;
  },
  set Diameter(d: unknown) {
    this.Radius = n(d) / 2;
  },
  get Circumference(): number {
    return TAU * this.Radius;
  },
  get Normal(): Vector3d {
    return this.Plane.Normal;
  },
  get StartAngleDegrees(): number {
    return (this.a0 * 180) / Math.PI;
  },
  set StartAngleDegrees(d: unknown) {
    this.a0 = (n(d) * Math.PI) / 180;
  },
  get EndAngleDegrees(): number {
    return (this.a1 * 180) / Math.PI;
  },
  set EndAngleDegrees(d: unknown) {
    this.a1 = (n(d) * Math.PI) / 180;
  },
  Trim(d: unknown): boolean {
    const { T0, T1 } = interval(d);
    if (!(T0 < T1) || T1 - T0 > TAU + 1e-9) return false;
    [this.a0, this.a1] = [T0, T1];
    return true;
  },
  ClosestParameter(p: unknown): number {
    const q = toPlane(this.Plane, xyz(p));
    const [lo, hi] = [Math.min(this.a0, this.a1), Math.max(this.a0, this.a1)];
    // From the middle, where every place is as near, the angle is nought.
    let t = Math.hypot(q[0], q[1]) < 1e-15 * Math.max(1, this.Radius) ? 0 : Math.atan2(q[1], q[0]);
    while (t < lo) t += TAU;
    while (t > lo + TAU) t -= TAU;
    if (t <= hi) return t;
    // Beyond both ends: the nearer of them.
    return t - hi < lo + TAU - t ? hi : lo;
  },
  Reverse(): void {
    const p = this.Plane;
    this.Plane = new Plane({ o: p.o, x: p.x, y: scale(p.y, -1), z: scale(p.z, -1) });
    [this.a0, this.a1] = [-this.a1, -this.a0];
  },
  DerivativeAt(k: unknown, t: unknown): Vector3d {
    return derived(this.Plane, this.Radius, k, t);
  },
  IsLinear(t: unknown): boolean {
    const [a, b] = [xyz(this.StartPoint), xyz(this.EndPoint)];
    return this.$reach().every((q) => new Line(a, b).DistanceTo(pt(q)) <= n(t));
  },
  get SectorArea(): number {
    return (this.Radius ** 2 * Math.abs(this.Angle)) / 2;
  },
  get SegmentArea(): number {
    return (this.Radius ** 2 * (Math.abs(this.Angle) - Math.sin(Math.abs(this.Angle)))) / 2;
  },
  get SectorAreaCentroid(): Point3d {
    const a = Math.abs(this.Angle);
    const d = a > 0 ? (4 * this.Radius * Math.sin(a / 2)) / (3 * a) : 0;
    const m = (this.a0 + this.a1) / 2;
    return this.Plane.PointAt(d * Math.cos(m), d * Math.sin(m));
  },
  get SegmentAreaCentroid(): Point3d {
    const a = Math.abs(this.Angle);
    const k = a - Math.sin(a);
    const d = k > 0 ? (4 * this.Radius * Math.sin(a / 2) ** 3) / (3 * k) : this.Radius;
    const m = (this.a0 + this.a1) / 2;
    return this.Plane.PointAt(d * Math.cos(m), d * Math.sin(m));
  },
});
give(Ellipse, {
  get Center(): Point3d {
    return this.Plane.Origin;
  },
  set Center(p: unknown) {
    this.Plane.o = xyz(p);
  },
  get FocalDistance(): number {
    return Math.sqrt(Math.abs(this.Radius1 ** 2 - this.Radius2 ** 2));
  },
  GetFoci(a: unknown, b: unknown): void {
    const d = scale(this.Radius1 >= this.Radius2 ? this.Plane.x : this.Plane.y, Math.sqrt(Math.abs(this.Radius1 ** 2 - this.Radius2 ** 2)));
    [(a as Out).v, (b as Out).v] = [pt(add(this.Plane.o, d)), pt(sub(this.Plane.o, d))];
  },
});
give(Rectangle3d, {
  MakeIncreasing(): void {
    this.X.MakeIncreasing();
    this.Y.MakeIncreasing();
  },
  /** The plane's origin put at a corner, or anywhere else on it; the rectangle stays where it is. */
  RecenterPlane(at: unknown): void {
    const q = toPlane(this.Plane, xyz(typeof at === 'number' ? this.Corner(at) : at));
    this.Plane.o = fromPlane(this.Plane, [q[0], q[1], 0]);
    [this.X, this.Y] = [new Interval(this.X.T0 - q[0], this.X.T1 - q[0]), new Interval(this.Y.T0 - q[1], this.Y.T1 - q[1])];
  },
  ClosestPoint(p: unknown, inside: unknown = true): Point3d {
    const q = toPlane(this.Plane, xyz(p));
    const [u, v] = [Math.max(this.X.Min, Math.min(this.X.Max, q[0])), Math.max(this.Y.Min, Math.min(this.Y.Max, q[1]))];
    return inside === false && u === q[0] && v === q[1] ? this.ToPolyline().ClosestPoint(p) : this.Plane.PointAt(u, v);
  },
  Contains(p: unknown, y?: unknown): NetEnum {
    const [u, v] = y === undefined ? toPlane(this.Plane, xyz(p)) : [n(p), n(y)];
    const e = 1e-9 * Math.max(1, this.Width, this.Height);
    const in_ = (t: number, i: Interval) => (t < i.Min - e || t > i.Max + e ? 0 : t <= i.Min + e || t >= i.Max - e ? 1 : 2);
    const k = Math.min(in_(u as number, this.X), in_(v as number, this.Y));
    return enumValue(INSIDE, k === 0 ? 'Outside' : k === 1 ? 'Coincident' : 'Inside');
  },
});

/* ------------------------------------------------------------------------ boxes -- */

const farthest = (corners: readonly Vec3[], p: unknown): Point3d => pt(corners.reduce((a, b) => (dist(b, xyz(p)) > dist(a, xyz(p)) ? b : a)));
/** Where a point outside is nearest a box; one inside stays, or goes to the nearest side. */
const toBox = (q: Vec3, lo: Vec3, hi: Vec3, inside: boolean): Vec3 => {
  const c = q.map((x, i) => Math.max(lo[i] as number, Math.min(hi[i] as number, x))) as unknown as Vec3;
  if (inside || dist(c, q) > 0) return c;
  let [best, at, to] = [Infinity, 0, 0];
  for (let i = 0; i < 3; i++) for (const side of [lo[i] as number, hi[i] as number]) if (Math.abs((q[i] as number) - side) < best) [best, at, to] = [Math.abs((q[i] as number) - side), i, side];
  return q.map((x, i) => (i === at ? to : x)) as unknown as Vec3;
};
give(BoundingBox, {
  FurthestPoint(p: unknown): Point3d {
    return farthest(this.$reach(), p);
  },
  ClosestPoint(p: unknown, inside: unknown = true): Point3d {
    return pt(toBox(xyz(p), this.lo, this.hi, inside !== false));
  },
  MinimumDistanceTo(p: unknown): number {
    return dist(toBox(xyz(p), this.lo, this.hi, true), xyz(p));
  },
  MaximumDistanceTo(p: unknown): number {
    return dist(xyz(farthest(this.$reach(), p)), xyz(p));
  },
  MakeValid(): boolean {
    const [a, b] = [this.lo, this.hi];
    [this.lo, this.hi] = [a.map((x, i) => Math.min(x, b[i] as number)) as unknown as Vec3, a.map((x, i) => Math.max(x, b[i] as number)) as unknown as Vec3];
    return this.IsValid;
  },
  Corner(x: unknown, y: unknown, z: unknown): Point3d {
    return pt([x, y, z].map((least, i) => (least === true ? this.lo : this.hi)[i]) as unknown as Vec3);
  },
  /** 0 for a box, 1 when it is flat, 2 when it is a line, 3 when it is a point, 4 when it is none. */
  IsDegenerate(t: unknown): number {
    if (!this.IsValid) return 4;
    const d = sub(this.hi, this.lo);
    const e = n(t) < 0 || n(t) === UNSET ? Math.max(...d) * 1.4901161193847656e-8 : n(t);
    return d.filter((x) => x <= e).length;
  },
  IsDisjoint(o: unknown, t: unknown = 0): boolean {
    const b = o as BoundingBox;
    return this.lo.some((x, i) => x > (b.hi[i] as number) + n(t) || (b.lo[i] as number) > (this.hi[i] as number) + n(t));
  },
});
give(Box, {
  FurthestPoint(p: unknown): Point3d {
    return farthest(this.$reach(), p);
  },
  ClosestPoint(p: unknown, inside: unknown = true): Point3d {
    const all = [this.X, this.Y, this.Z];
    const q = toBox(toPlane(this.Plane, xyz(p)), all.map((i) => i.Min) as unknown as Vec3, all.map((i) => i.Max) as unknown as Vec3, inside !== false);
    return this.Plane.PointAt(...q);
  },
  /** Made larger to hold a point, or another box. */
  Union(o: unknown): void {
    const q = (o instanceof Box || o instanceof BoundingBox ? o.$reach() : [xyz(o)]).map((p) => toPlane(this.Plane, p));
    for (const [k, i] of [this.X, this.Y, this.Z].entries()) for (const p of q) i.Grow(p[k]);
  },
  Contains(o: unknown, strict: unknown = false): boolean {
    const p = o instanceof Box || o instanceof BoundingBox ? o.$reach() : [xyz(o)];
    return p.every((v) => {
      const q = toPlane(this.Plane, v);
      return this.X.IncludesParameter(q[0], strict) && this.Y.IncludesParameter(q[1], strict) && this.Z.IncludesParameter(q[2], strict);
    });
  },
  MakeValid(): boolean {
    for (const i of [this.X, this.Y, this.Z]) i.MakeIncreasing();
    return this.IsValid;
  },
  RepositionBasePlane(o: unknown): void {
    const q = toPlane(this.Plane, xyz(o));
    this.Plane.o = xyz(o);
    [this.X, this.Y, this.Z] = [this.X, this.Y, this.Z].map((i, k) => new Interval(i.T0 - (q[k] as number), i.T1 - (q[k] as number))) as [Interval, Interval, Interval];
  },
  Clone(): Box {
    return this.$copy();
  },
});

/* ------------------------------------------------------------------ round solids -- */

/** One turned round an axis: what was turned is an arc of a ball and of a ring. */
const kinded = (s: Surface, arc: boolean, p: Plane): Surface => new Surface(s.s, 'RevSurface', [true, arc], { axis: [p.o, add(p.o, p.z)], from: 0, to: TAU });
give(Sphere, {
  get EquitorialPlane(): Plane {
    return this.Plane;
  },
  set EquitorialPlane(p: unknown) {
    this.Plane = planeOf(p).$copy();
  },
  get EquatorialPlane(): Plane {
    return this.Plane;
  },
  set EquatorialPlane(p: unknown) {
    this.Plane = planeOf(p).$copy();
  },
  get NorthPole(): Point3d {
    return this.Plane.PointAt(0, 0, this.Radius);
  },
  get SouthPole(): Point3d {
    return this.Plane.PointAt(0, 0, -this.Radius);
  },
  LatitudeRadians(a: unknown): Circle {
    const p = this.Plane.$copy();
    p.o = xyz(this.Plane.PointAt(0, 0, this.Radius * Math.sin(n(a))));
    return new Circle(p, this.Radius * Math.cos(n(a)));
  },
  LatitudeDegrees(a: unknown): Circle {
    return (this as unknown as { LatitudeRadians(a: number): Circle }).LatitudeRadians((n(a) * Math.PI) / 180);
  },
  LongitudeRadians(a: unknown): Circle {
    return new Circle(new Plane(planeFrom(this.Plane.o, sub(xyz(this.PointAt(a, 0)), this.Plane.o), this.Plane.z)), this.Radius);
  },
  LongitudeDegrees(a: unknown): Circle {
    return (this as unknown as { LongitudeRadians(a: number): Circle }).LongitudeRadians((n(a) * Math.PI) / 180);
  },
  NormalAt(lon: unknown, lat: unknown): Vector3d {
    return vec(unit(sub(xyz(this.PointAt(lon, lat)), this.Plane.o)));
  },
  ClosestParameter(p: unknown, lon: unknown, lat: unknown): boolean {
    const q = toPlane(this.Plane, xyz(p));
    if (!(length(q) > 0)) return false;
    (lon as Out).v = (Math.atan2(q[1], q[0]) + TAU) % TAU;
    (lat as Out).v = Math.atan2(q[2], Math.hypot(q[0], q[1]));
    return true;
  },
  ToRevSurface(): Surface {
    return kinded(this.ToNurbsSurface(), true, this.Plane);
  },
});
give(Cylinder, {
  get IsFinite(): boolean {
    return this.h0 !== this.h1;
  },
  get Height1(): number {
    return this.h0;
  },
  set Height1(h: unknown) {
    this.h0 = n(h);
  },
  get Height2(): number {
    return this.h1;
  },
  set Height2(h: unknown) {
    this.h1 = n(h);
  },
  get BasePlane(): Plane {
    return this.base.Plane;
  },
  set BasePlane(p: unknown) {
    this.base.Plane = planeOf(p).$copy();
  },
  CircleAt(h: unknown): Circle {
    const p = this.base.Plane.$copy();
    p.o = xyz(this.base.Plane.PointAt(0, 0, n(h)));
    return new Circle(p, this.Radius);
  },
  LineAt(a: unknown): Line {
    const at = (h: number) => xyz(this.base.Plane.PointAt(this.Radius * Math.cos(n(a)), this.Radius * Math.sin(n(a)), h));
    return new Line(at(this.h0), at(this.h1));
  },
  ToRevSurface(): Surface {
    return kinded(this.ToNurbsSurface(), false, this.base.Plane);
  },
});
give(Cone, {
  get Axis(): Vector3d {
    return this.Plane.Normal;
  },
  AngleInRadians(): number {
    return this.Height === 0 ? (this.Radius === 0 ? 0 : Math.PI / 2) : Math.atan(this.Radius / this.Height);
  },
  AngleInDegrees(): number {
    return ((this as unknown as { AngleInRadians(): number }).AngleInRadians() * 180) / Math.PI;
  },
  ToRevSurface(): Surface {
    return kinded(this.ToNurbsSurface(), false, this.Plane);
  },
});
give(Torus, {
  ToRevSurface(): Surface {
    return kinded(this.ToNurbsSurface(), true, this.Plane);
  },
});

/* ------------------------------------------------- transformations and matrices -- */

export const SIMILAR = makeEnum('TransformSimilarityType', ['OrientationReversing', 'NotSimilarity', 'OrientationPreserving'], [-1, 0, 1]);
const RIGID = makeEnum('TransformRigidType', ['RigidReversing', 'NotRigid', 'Rigid'], [-1, 0, 1]);
const part = (m: readonly number[]): Vec3[] => [0, 1, 2].map((c) => [0, 1, 2].map((r) => m[r * 4 + c] as number) as unknown as Vec3);
/** By how much a transformation makes everything larger, all ways alike; null when it does not. */
function evenly(m: readonly number[], e = 1e-9): number | null {
  const [x, y, z] = part(m) as [Vec3, Vec3, Vec3];
  const k = length(x);
  const same = [length(y), length(z)].every((l) => Math.abs(l - k) <= e * Math.max(1, k));
  const square = [dot(x, y), dot(y, z), dot(x, z)].every((d) => Math.abs(d) <= e * Math.max(1, k * k));
  return k > 0 && same && square && Math.abs(m[12] as number) + Math.abs(m[13] as number) + Math.abs(m[14] as number) === 0 ? k : null;
}
/** One that only turns, by its three rows. */
const squared = (m: readonly (readonly number[])[]): Transform => new Transform([...m.flatMap((r) => [...r, 0]), 0, 0, 0, 1]);
const turns = (t: Transform): boolean => [3, 7, 11, 12, 13, 14].every((i) => t.m[i] === 0) && Math.abs((evenly(t.m) ?? 0) - 1) < 1e-9 && t.Determinant > 0;
give(Transform, {
  get SimilarityType(): NetEnum {
    return enumValue(SIMILAR, evenly(this.m) === null ? 'NotSimilarity' : this.Determinant > 0 ? 'OrientationPreserving' : 'OrientationReversing');
  },
  IsSimilarity(t: unknown): NetEnum {
    return enumValue(SIMILAR, evenly(this.m, n(t)) === null ? 'NotSimilarity' : this.Determinant > 0 ? 'OrientationPreserving' : 'OrientationReversing');
  },
  get RigidType(): NetEnum {
    return enumValue(RIGID, Math.abs((evenly(this.m) ?? 0) - 1) > 1e-9 ? 'NotRigid' : this.Determinant > 0 ? 'Rigid' : 'RigidReversing');
  },
  IsRigid(t: unknown): NetEnum {
    return enumValue(RIGID, Math.abs((evenly(this.m, n(t)) ?? 0) - 1) > n(t) ? 'NotRigid' : this.Determinant > 0 ? 'Rigid' : 'RigidReversing');
  },
  DecomposeSimilarity(move: unknown, size: unknown, turn: unknown, t: unknown): NetEnum {
    const k = evenly(this.m, n(t));
    if (k === null) return enumValue(SIMILAR, 'NotSimilarity');
    const s = this.Determinant < 0 ? -k : k;
    (move as Out).v = vec([this.m[3], this.m[7], this.m[11]] as unknown as Vec3);
    (size as Out).v = s;
    (turn as Out).v = new Transform(this.m.map((x, i) => (i % 4 === 3 || i > 11 ? (i === 15 ? 1 : 0) : x / s)));
    return enumValue(SIMILAR, s > 0 ? 'OrientationPreserving' : 'OrientationReversing');
  },
  DecomposeRigid(move: unknown, turn: unknown, t: unknown): NetEnum {
    const k = evenly(this.m, n(t));
    if (k === null || Math.abs(k - 1) > n(t)) return enumValue(RIGID, 'NotRigid');
    (move as Out).v = vec([this.m[3], this.m[7], this.m[11]] as unknown as Vec3);
    (turn as Out).v = new Transform(this.m.map((x, i) => (i % 4 === 3 || i > 11 ? (i === 15 ? 1 : 0) : x)));
    return enumValue(RIGID, this.Determinant > 0 ? 'Rigid' : 'RigidReversing');
  },
  /** A move after the rest, or before it: as it was asked for.  With four, the rest as a turn after a stretch along ways square to each other. */
  DecomposeAffine(a: unknown, b: unknown, c?: unknown, d?: unknown): boolean {
    if (this.m[12] || this.m[13] || this.m[14] || this.m[15] !== 1) return false;
    const [t, rest] = [[this.m[3], this.m[7], this.m[11]] as unknown as Vec3, new Transform(this.m.map((x, i) => (i % 4 === 3 && i < 12 ? 0 : x)))];
    if (c && d) {
      const [x, y, z] = part(this.m) as [Vec3, Vec3, Vec3];
      const s = eigen(
        [x, y, z].map((p) => [x, y, z].map((q) => dot(p, q))),
        false,
      );
      if (s.some((e) => e.value <= 0)) return false;
      const sign = this.Determinant < 0 ? -1 : 1;
      const size = s.map((e) => sign * Math.sqrt(e.value));
      // The turn is what is left when the stretch is taken back.
      const back = [0, 1, 2].map((i) => [0, 1, 2].map((j) => s.reduce((sum, e, k) => sum + ((e.vector[i] as number) * (e.vector[j] as number)) / (size[k] as number), 0)));
      const turn = [0, 1, 2].map((i) => [0, 1, 2].map((j) => [0, 1, 2].reduce((sum, k) => sum + (rest.m[i * 4 + k] as number) * ((back[k] as number[])[j] as number), 0)));
      (a as Out).v = vec(t);
      (b as Out).v = squared(turn);
      (c as Out).v = squared([0, 1, 2].map((i) => s.map((e) => e.vector[i] as number)));
      (d as Out).v = vec(size as unknown as Vec3);
      return true;
    }
    if (!((a as Out).v instanceof Transform)) {
      [(a as Out).v, (b as Out).v] = [vec(t), rest];
      return true;
    }
    const undo: Out = { v: null };
    if (!rest.TryGetInverse(undo)) return false;
    [(a as Out).v, (b as Out).v] = [rest, vec(applyMatrix(matrix(undo.v), t))];
    return true;
  },
  /** A symmetric one: a stretch along three ways square to each other. */
  DecomposeSymmetric(q: unknown, d: unknown): boolean {
    const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => this.m[i * 4 + j] as number));
    const linear = [3, 7, 11, 12, 13, 14].every((i) => this.m[i] === 0) && this.m[15] === 1;
    const alike = m.every((r, i) => r.every((x, j) => Math.abs(x - ((m[j] as number[])[i] as number)) <= 1e-9 * Math.max(1, Math.abs(x))));
    if (!linear || !alike) return false;
    const s = eigen(m, false);
    (q as Out).v = squared([0, 1, 2].map((i) => s.map((e) => e.vector[i] as number)));
    (d as Out).v = vec(s.map((e) => e.value) as unknown as Vec3);
    return true;
  },
  /** By how much it moves, how often it repeats and how it turns a texture. */
  DecomposeTextureMapping(offset: unknown, repeat: unknown, turn: unknown): void {
    const rows = [0, 1, 2].map((i) => this.m.slice(i * 4, i * 4 + 3) as unknown as Vec3);
    const size = rows.map(length) as unknown as Vec3;
    const r = squared(rows.map((x, i) => [...scale(x, 1 / ((size[i] as number) || 1))]));
    const at = rows.map((_, i) => (this.m[i * 4 + 3] as number) / ((size[i] as number) || 1)) as unknown as Vec3;
    const move = [0, 1, 2].map((j) => -[0, 1, 2].reduce((s, i) => s + (r.m[i * 4 + j] as number) * (at[i] as number), 0));
    const [yaw, pitch, roll]: [Out, Out, Out] = [{ v: 0 }, { v: 0 }, { v: 0 }];
    (r as unknown as { GetYawPitchRoll(a: Out, b: Out, c: Out): boolean }).GetYawPitchRoll(yaw, pitch, roll);
    [(offset as Out).v, (repeat as Out).v, (turn as Out).v] = [vec(move as unknown as Vec3), vec(size), new Vector3d(n(roll.v), n(pitch.v), n(yaw.v))];
  },
  /** The angles about z, then y, then x that it is made of. */
  GetYawPitchRoll(yaw: unknown, pitch: unknown, roll: unknown): boolean {
    if (!turns(this)) return false;
    const m = this.m as readonly number[] as readonly [number, number, number, number, number, number, number, number, number, number, number];
    const flat = Math.abs(m[8]) > 1 - 1e-12;
    (pitch as Out).v = Math.asin(Math.max(-1, Math.min(1, -m[8])));
    (yaw as Out).v = flat ? Math.atan2(-m[1], m[5]) : Math.atan2(m[4], m[0]);
    (roll as Out).v = flat ? 0 : Math.atan2(m[9], m[10]);
    return true;
  },
  /** The angles about z, then y, then z again. */
  GetEulerZYZ(a: unknown, b: unknown, c: unknown): boolean {
    if (!turns(this)) return false;
    const m = this.m as readonly number[] as readonly [number, number, number, number, number, number, number, number, number, number, number];
    const flat = Math.abs(m[10]) > 1 - 1e-12;
    (b as Out).v = Math.acos(Math.max(-1, Math.min(1, m[10])));
    (a as Out).v = flat ? Math.atan2(m[10] > 0 ? m[4] : -m[4], m[10] > 0 ? m[0] : -m[0]) : Math.atan2(m[6], m[2]);
    (c as Out).v = flat ? 0 : Math.atan2(m[9], -m[8]);
    return true;
  },
  /** Its turning part made square and of one size again. */
  Orthogonalize(_t?: unknown): boolean {
    const [x, y, z] = part(this.m) as [Vec3, Vec3, Vec3];
    const u = unit(x);
    const v = unit(sub(y, scale(u, dot(y, u))));
    const w = scale(cross(u, v), dot(cross(u, v), z) < 0 ? -1 : 1);
    if (length(u) < 0.5 || length(v) < 0.5) return false;
    for (const [j, c] of [u, v, w].entries()) for (let i = 0; i < 3; i++) this.m[i * 4 + j] = c[i] as number;
    return true;
  },
  IsUniformlyScaled(): boolean {
    return evenly(this.m, 1e-9) !== null;
  },
  IsZeroTransformationWithTolerance(t: unknown): boolean {
    return this.m.every((x, i) => (i === 15 ? x === 1 : Math.abs(x) <= n(t)));
  },
  IsZeroTransformaton(t: unknown): boolean {
    return this.m.every((x, i) => (i === 15 ? x === 1 : Math.abs(x) <= n(t)));
  },
  IsTranslationWithTolerance(t: unknown): boolean {
    return this.m.every((x, i) => (i % 4 === 3 && i < 12) || Math.abs(x - ((IDENTITY as readonly number[])[i] as number)) <= n(t));
  },
  CompareTo(o: unknown): number {
    const i = this.m.findIndex((x, k) => x !== (o as Transform).m[k]);
    return i < 0 ? 0 : (this.m[i] as number) < ((o as Transform).m[i] as number) ? -1 : 1;
  },
  /** (The last number of all may be anything.) */
  get IsZero(): boolean {
    return this.m.every((x, i) => i === 15 || x === 0);
  },
  get IsZero4x4(): boolean {
    return this.m.every((x) => x === 0);
  },
  get IsZeroTransformation(): boolean {
    return this.m.every((x, i) => (i === 15 ? x === 1 : x === 0));
  },
  get IsTranslation(): boolean {
    return this.m.every((x, i) => (i % 4 === 3 && i < 12) || x === (IDENTITY as readonly number[])[i]);
  },
  get IsAffine(): boolean {
    return this.m[12] === 0 && this.m[13] === 0 && this.m[14] === 0 && this.m[15] === 1;
  },
  get IsLinear(): boolean {
    return [3, 7, 11, 12, 13, 14].every((i) => this.m[i] === 0) && this.m[15] === 1;
  },
  get IsRotation(): boolean {
    return [3, 7, 11, 12, 13, 14].every((i) => this.m[i] === 0) && Math.abs((evenly(this.m) ?? 0) - 1) < 1e-9 && this.Determinant > 0;
  },
  GetQuaternion(out: unknown): boolean {
    (out as Out).v = Quaternion.ofMatrix([0, 1, 2].map((r) => this.m.slice(r * 4, r * 4 + 3)));
    return Math.abs((evenly(this.m) ?? 0) - 1) < 1e-6;
  },
  Affineize(): void {
    for (const [i, x] of [
      [12, 0],
      [13, 0],
      [14, 0],
      [15, 1],
    ] as const)
      this.m[i] = x;
  },
  Linearize(): void {
    for (const i of [3, 7, 11, 12, 13, 14]) this.m[i] = 0;
    this.m[15] = 1;
  },
  TransformBoundingBox(b: unknown): BoundingBox {
    return BoundingBox.of((b as BoundingBox).$reach().map((p) => applyMatrix(matrix(this), p)));
  },
  TransformList(l: unknown): Point3d[] {
    return points(l).map((p) => pt(applyMatrix(matrix(this), p)));
  },
  ToFloatArray(rows: unknown): number[] {
    return (rows === false ? this.Transpose() : this).m.map(Math.fround);
  },
  ToDoubleArray(rows: unknown): number[] {
    return [...(rows === false ? this.Transpose() : this).m];
  },
  Clone(): Transform {
    return this.$copy();
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return close(this.m, (o as Transform).m, e);
  },
});
give(NumberTable, {
  get IsValid(): boolean {
    return this.RowCount > 0 && this.ColumnCount > 0;
  },
  /** In place, rows for columns. */
  Transpose(): boolean {
    const t = new NumberTable(this.ColumnCount, this.RowCount);
    for (let i = 0; i < this.RowCount; i++) for (let j = 0; j < this.ColumnCount; j++) t.$set(j, i, this.$get(i, j));
    Object.assign(this, { RowCount: t.RowCount, ColumnCount: t.ColumnCount, v: t.v });
    return true;
  },
  SwapColumns(a: unknown, b: unknown): boolean {
    for (let i = 0; i < this.RowCount; i++) {
      const t = this.$get(i, a);
      this.$set(i, a, this.$get(i, b));
      this.$set(i, b, t);
    }
    return true;
  },
  /** By steps to a staircase, the way Gauss did; what stands to the right (one column) goes along. Gives how many rows are left. */
  RowReduce(zero: unknown, ...a: unknown[]): number {
    const right = a.find((x) => Array.isArray(x)) as unknown[] | undefined;
    let row = 0;
    let least = Number.MAX_VALUE;
    let det = 1;
    for (let c = 0; c < this.ColumnCount && row < this.RowCount; c++) {
      let p = row;
      for (let r = row + 1; r < this.RowCount; r++) if (Math.abs(this.$get(r, c)) > Math.abs(this.$get(p, c))) p = r;
      const x = this.$get(p, c);
      if (Math.abs(x) <= n(zero)) {
        det = 0;
        continue;
      }
      least = Math.min(least, Math.abs(x));
      det *= p === row ? x : -x;
      this.SwapRows(p, row);
      if (right) {
        [right[p], right[row]] = [right[row], right[p]];
        right[row] = (right[row] as Net).$op ? ((right[row] as Net).$op('/', right[row], x) ?? right[row]) : (right[row] as number) / x;
      }
      for (let j = c; j < this.ColumnCount; j++) this.$set(row, j, this.$get(row, j) / x);
      for (let r = row + 1; r < this.RowCount; r++) {
        const f = this.$get(r, c);
        if (!f) continue;
        for (let j = c; j < this.ColumnCount; j++) this.$set(r, j, this.$get(r, j) - f * this.$get(row, j));
        if (right) {
          const [u, v] = [right[r], right[row]];
          right[r] = typeof u === 'number' ? u - f * (v as number) : pt(sub(xyz(u), scale(xyz(v), f)));
        }
      }
      row++;
    }
    const outs = a.filter((x): x is Out => x !== null && typeof x === 'object' && !Array.isArray(x) && 'v' in x);
    if (outs.length === 2) [(outs[0] as Out).v, (outs[1] as Out).v] = [det, least];
    else if (outs[0]) outs[0].v = least;
    return row;
  },
  /** What the unknowns are, from a staircase and its right side. */
  BackSolve(zero: unknown, b: unknown): unknown[] | null {
    const right = each(b);
    const k = this.ColumnCount;
    if (k > this.RowCount || right.length < k) return null;
    const x = new Array<unknown>(k);
    for (let i = k - 1; i >= 0; i--) {
      if (Math.abs(this.$get(i, i)) <= n(zero)) return null;
      const point = right[i] instanceof Point3d;
      let s: unknown = right[i];
      for (let j = i + 1; j < k; j++) s = point ? pt(sub(xyz(s), scale(xyz(x[j]), this.$get(i, j)))) : (s as number) - this.$get(i, j) * (x[j] as number);
      x[i] = point ? pt(scale(xyz(s), 1 / this.$get(i, i))) : (s as number) / this.$get(i, i);
    }
    return x;
  },
  BackSolvePoints(zero: unknown, b: unknown): unknown[] | null {
    return (this as unknown as { BackSolve(z: unknown, b: unknown): unknown[] | null }).BackSolve(zero, b);
  },
  get IsRowOrthogonal(): boolean {
    return squareRows(this, false, false);
  },
  get IsColumnOrthogonal(): boolean {
    return squareRows(this, true, false);
  },
  get IsRowOrthoNormal(): boolean {
    return squareRows(this, false, true);
  },
  get IsColumnOrthoNormal(): boolean {
    return squareRows(this, true, true);
  },
});
function squareRows(m: NumberTable, columns: boolean, unitLong: boolean): boolean {
  const [a, b] = columns ? [m.ColumnCount, m.RowCount] : [m.RowCount, m.ColumnCount];
  const at = (i: number, j: number) => (columns ? m.$get(j, i) : m.$get(i, j));
  for (let i = 0; i < a; i++)
    for (let k = i; k < a; k++) {
      const s = Array.from({ length: b }, (_, j) => at(i, j) * at(k, j)).reduce((x, y) => x + y, 0);
      if (i !== k ? Math.abs(s) > 1e-9 : unitLong && Math.abs(s - 1) > 1e-9) return false;
    }
  return true;
}

/* ---------------------------------------------------- what the types themselves do -- */

const xyzOf = (a: number, b: number, c: number): Vec3 => [a, b, c];
const square = (x: Vec3, y: Vec3, z: Vec3): boolean => [dot(x, y), dot(y, z), dot(z, x)].every((d) => Math.abs(d) < 1e-9);
/** A plane by its origin and two ways in it, or none when they run one way. */
const framed = (o: Vec3, x: Vec3, y: Vec3): Plane => (length(cross(unit(x), unit(y))) < 1e-12 ? nowhere() : new Plane(planeFrom(o, x, y)));
export const OWN_SHAPES: Readonly<Record<string, object>> = {
  Point3d: {
    Negate: (p: unknown) => pt(scale(xyz(p), -1)),
    FromPoint3f: (p: unknown) => pt(xyz(p)),
  },
  Vector3d: {
    AreOrthogonal: (x: unknown, y: unknown, z: unknown) => square(xyz(x), xyz(y), xyz(z)),
    AreOrthonormal: (x: unknown, y: unknown, z: unknown) => square(xyz(x), xyz(y), xyz(z)) && [x, y, z].every((v) => Math.abs(length(xyz(v)) - 1) < 1e-9),
    AreRighthanded: (x: unknown, y: unknown, z: unknown) => square(xyz(x), xyz(y), xyz(z)) && [x, y, z].every((v) => Math.abs(length(xyz(v)) - 1) < 1e-9) && dot(cross(xyz(x), xyz(y)), xyz(z)) > 0,
    /** How much of each of two ways another in their plane is made of. */
    Decompose: (v: unknown, a: unknown, b: unknown, x: unknown, y: unknown) => {
      const [w, p, q] = [xyz(v), xyz(a), xyz(b)];
      const [pp, pq, qq, wp, wq] = [dot(p, p), dot(p, q), dot(q, q), dot(w, p), dot(w, q)];
      const den = pp * qq - pq * pq;
      [(x as Out).v, (y as Out).v] = [0, 0];
      if (Math.abs(den) < 1e-14 * pp * qq || !(pp * qq > 0)) return false;
      [(x as Out).v, (y as Out).v] = [(wp * qq - wq * pq) / den, (wq * pp - wp * pq) / den];
      return true;
    },
  },
  Point2d: {
    Negate: (p: unknown) => new Point2d(-(p as Point2d).X, -(p as Point2d).Y),
  },
  Vector2d: {
    Negate: (p: unknown) => new Point2d(-(p as Point2d).X, -(p as Point2d).Y, 'Vector2d'),
  },
  Interval: {
    get ZeroToOne() {
      return new Interval(0, 1);
    },
    get ZeroToTwoPi() {
      return new Interval(0, TAU);
    },
  },
  Plane: {
    CreateFromFrame: (o: unknown, x: unknown, y: unknown) => framed(xyz(o), xyz(x), xyz(y)),
    CreateFromNormal: (o: unknown, z: unknown) => (length(xyz(z)) > 0 ? new Plane(planeFromNormal(xyz(o), xyz(z))) : nowhere()),
    CreateFromNormalYup: (o: unknown, z: unknown, y: unknown) => {
      const w = unit(xyz(z));
      const x = cross(xyz(y), w);
      if (length(x) < 1e-12) return nowhere();
      return new Plane({ o: xyz(o), x: unit(x), y: cross(w, unit(x)), z: w });
    },
    CreateFromPoints: (o: unknown, x: unknown, y: unknown) => framed(xyz(o), sub(xyz(x), xyz(o)), sub(xyz(y), xyz(o))),
  },
  Line: {
    /** The line that is shortest between two curves, or square to one or both, near the places told. */
    /** From one curve to another, square to each of them or touching it, near the places told first. */
    TryCreateBetweenCurves: (a: unknown, b: unknown, t0: unknown, t1: unknown, square: unknown, other: unknown, out: unknown) => {
      const [p, q] = [curveOf(a), curveOf(b)];
      const [dp, dq] = [curveDomain(p), curveDomain(q)];
      const off = (c: CoreCurve, t: number, d: Vec3, right: boolean): number => {
        const k = curveTangent(c, t);
        const w = unit(d);
        return right ? dot(k, w) : length(cross(k, w)) * (dot(cross(k, w), [0.31, 0.47, 0.82]) < 0 ? -1 : 1);
      };
      const at = (u: number, v: number): [number, number] => {
        const d = sub(curvePoint(q, v), curvePoint(p, u));
        return [off(p, u, d, square === true), off(q, v, d, other === true)];
      };
      // (Newton's way, from where it is told to begin.)
      let [u, v] = [Number((t0 as Out).v ?? (dp[0] + dp[1]) / 2), Number((t1 as Out).v ?? (dq[0] + dq[1]) / 2)];
      const [hu, hv] = [(dp[1] - dp[0]) * 1e-6, (dq[1] - dq[0]) * 1e-6];
      const wrap = (t: number, [lo, hi]: readonly [number, number], c: CoreCurve): number =>
        isClosedCurve(c) ? lo + ((((t - lo) % (hi - lo)) + (hi - lo)) % (hi - lo)) : Math.max(lo, Math.min(hi, t));
      for (let i = 0; i < 60; i++) {
        const [f, g] = at(u, v);
        if (Math.hypot(f, g) < 1e-12) break;
        const [fu, gu] = at(u + hu, v);
        const [fv, gv] = at(u, v + hv);
        const [A, B, C, D] = [(fu - f) / hu, (fv - f) / hv, (gu - g) / hu, (gv - g) / hv];
        const det = A * D - B * C;
        if (Math.abs(det) < 1e-300) break;
        const most = [(dp[1] - dp[0]) / 8, (dq[1] - dq[0]) / 8] as const;
        const step = [(D * f - B * g) / det, (A * g - C * f) / det].map((x, k) => Math.max(-(most[k] as number), Math.min(most[k] as number, x))) as [number, number];
        [u, v] = [wrap(u - step[0], dp, p), wrap(v - step[1], dq, q)];
      }
      const [f, g] = at(u, v);
      const found = Math.hypot(f, g) < 1e-6;
      if (found) [(t0 as Out).v, (t1 as Out).v] = [u, v];
      (out as Out).v = found ? new Line(curvePoint(p, u), curvePoint(q, v)) : new Line();
      return found;
    },
  },
  Polyline: {
    CreateStarPolygon: (c: unknown, r: unknown, k: unknown) => {
      const { Plane: p, Radius } = c as Circle;
      const at = (i: number) => (i * Math.PI) / Number(k);
      const ring = Array.from({ length: 2 * Number(k) }, (_, i) => xyz(p.PointAt((i % 2 ? n(r) : Radius) * Math.cos(at(i)), (i % 2 ? n(r) : Radius) * Math.sin(at(i)))));
      return new Polyline([...ring, ring[0] as Vec3]);
    },
  },
  Circle: {
    get Unset() {
      return new Circle(nowhere(), UNSET);
    },
    TryFitCircleTT: (a: unknown, b: unknown, s: unknown, t: unknown) => touching([a, b], [s, t]),
    TryFitCircleTTT: (a: unknown, b: unknown, c: unknown, r: unknown, s: unknown, t: unknown) => touching([a, b, c], [r, s, t]),
    /** The least circle that holds points of a plane, by three of them at most. */
    TrySmallestEnclosingCircle: (l: unknown, _t: unknown, out: unknown, which: unknown) => {
      const p = each(l).map((q) => xyzOf((q as { X: number }).X, (q as { Y: number }).Y, 0));
      if (!p.length) return false;
      let best: { c: Vec3; r: number; on: number[] } = { c: p[0] as Vec3, r: 0, on: [0] };
      const holds = (q: Vec3) => dist(q, best.c) <= best.r * (1 + 1e-12) + 1e-12;
      const two = (i: number, j: number) => ({ c: scale(add(p[i] as Vec3, p[j] as Vec3), 0.5), r: dist(p[i] as Vec3, p[j] as Vec3) / 2, on: [i, j] });
      const three = (i: number, j: number, k: number) => {
        const [a, b, c] = [p[i], p[j], p[k]] as [Vec3, Vec3, Vec3];
        const d = 2 * ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
        if (Math.abs(d) < 1e-300) return best;
        const [u, v] = [dot(sub(b, a), sub(b, a)), dot(sub(c, a), sub(c, a))];
        const m = add(a, xyzOf(((c[1] - a[1]) * u - (b[1] - a[1]) * v) / d, ((b[0] - a[0]) * v - (c[0] - a[0]) * u) / d, 0));
        return { c: m, r: dist(m, a), on: [i, j, k] };
      };
      for (let i = 1; i < p.length; i++) {
        if (holds(p[i] as Vec3)) continue;
        best = { c: p[i] as Vec3, r: 0, on: [i] };
        for (let j = 0; j < i; j++) {
          if (holds(p[j] as Vec3)) continue;
          best = two(i, j);
          for (let k = 0; k < j; k++) if (!holds(p[k] as Vec3)) best = three(i, j, k);
        }
      }
      (out as Out).v = new Circle(new Plane(planeFromNormal(best.c, [0, 0, 1])), best.r);
      if (which) (which as Out).v = best.on;
      return true;
    },
  },
  Arc: {
    get Unset() {
      return new Arc(nowhere(), UNSET, 0, 0);
    },
  },
  Ellipse: {
    TryFitEllipseToPoints: (l: unknown, out: unknown) => {
      const p = points(l);
      const pl = fitPlane(p);
      const e = pl && ellipseThrough(p.map((q) => toPlane(pl, q)));
      if (!pl || !e) return false;
      (out as Out).v = new Ellipse(
        new Plane(planeFrom(fromPlane(pl, [e.x, e.y, 0]), sub(fromPlane(pl, [Math.cos(e.turn), Math.sin(e.turn), 0]), pl.o), sub(fromPlane(pl, [-Math.sin(e.turn), Math.cos(e.turn), 0]), pl.o))),
        e.a,
        e.b,
      );
      return true;
    },
  },
  Rectangle3d: {
    get Unset() {
      return new Rectangle3d(nowhere(), new Interval(UNSET, UNSET), new Interval(UNSET, UNSET));
    },
    CreateFromPolyline: (l: unknown, far?: unknown, angle?: unknown) => {
      const p = points(l);
      const c = p.length > 4 ? p.slice(0, 4) : p;
      if (c.length < 4) return new Rectangle3d(nowhere(), new Interval(UNSET, UNSET), new Interval(UNSET, UNSET));
      const [a, b, d, e] = c as [Vec3, Vec3, Vec3, Vec3];
      const x = add(sub(b, a), sub(d, e));
      const y = add(sub(e, a), sub(d, b));
      const m = scale(add(add(a, b), add(d, e)), 0.25);
      const pl = new Plane(planeFrom(m, x, y));
      const [w, h] = [length(x) / 2, length(y) / 2];
      const r = new Rectangle3d(pl, new Interval(-w / 2, w / 2), new Interval(-h / 2, h / 2));
      if (far) (far as Out).v = Math.max(...r.$corners().map((q, i) => dist(q, c[i] as Vec3)));
      if (angle) {
        const off = c.map((q, i) => {
          const [u, v] = [sub(c[(i + 3) % 4] as Vec3, q), sub(c[(i + 1) % 4] as Vec3, q)];
          return Math.abs(Math.PI / 2 - Math.atan2(length(cross(u, v)), dot(u, v)));
        });
        (angle as Out).v = Math.max(...off);
      }
      return r;
    },
  },
  Box: {
    get Empty() {
      return new Box(new Plane(), new Interval(1, -1), new Interval(), new Interval());
    },
    get Unset() {
      return new Box(nowhere(), new Interval(UNSET, UNSET), new Interval(UNSET, UNSET), new Interval(UNSET, UNSET));
    },
  },
  Sphere: {
    get Unset() {
      return new Sphere(nowhere(), UNSET);
    },
    FitSphereToPoints: (l: unknown) => {
      const s = sphereThrough(points(l));
      return s ? new Sphere(new Plane(planeFromNormal(s.centre, [0, 0, 1])), s.radius) : new Sphere(nowhere(), UNSET);
    },
  },
  Cylinder: {
    get Unset() {
      return new Cylinder(new Circle(nowhere(), UNSET), UNSET, UNSET);
    },
  },
  Cone: {
    get Unset() {
      return new Cone(nowhere(), UNSET, UNSET);
    },
  },
  Torus: {
    get Unset() {
      return new Torus(nowhere(), UNSET, UNSET);
    },
  },
  Transform: {
    get Unset() {
      return new Transform(new Array<number>(16).fill(UNSET));
    },
    /** A texture moved, turned about x, y and z, and repeated. */
    TextureMapping: (offset: unknown, repeat: unknown, turn: unknown) => {
      const [t, k, r] = [xyz(offset), xyz(repeat), xyz(turn)];
      const about = (axis: Vec3, a: number) => rotation([0, 0, 0], axis, a);
      const all = multiply(multiply(about([0, 0, 1], r[2]), about([0, 1, 0], r[1])), about([1, 0, 0], r[0]));
      return new Transform(multiply(multiply(scaling([0, 0, 0], ...k), all), translation(scale(t, -1))));
    },
    Diagonal: (x: unknown, y?: unknown, z?: unknown) => new Transform(scaling([0, 0, 0], ...(y === undefined ? xyz(x) : xyzOf(n(x), n(y), n(z))))),
    /** Turned about x by the roll, then y by the pitch, then z by the yaw. */
    RotationZYX: (yaw: unknown, pitch: unknown, roll: unknown) =>
      new Transform(multiply(multiply(rotation([0, 0, 0], [0, 0, 1], n(yaw)), rotation([0, 0, 0], [0, 1, 0], n(pitch))), rotation([0, 0, 0], [1, 0, 0], n(roll)))),
    RotationZYZ: (a: unknown, b: unknown, c: unknown) =>
      new Transform(multiply(multiply(rotation([0, 0, 0], [0, 0, 1], n(a)), rotation([0, 0, 0], [0, 1, 0], n(b))), rotation([0, 0, 0], [0, 0, 1], n(c)))),
    ChangeBasis: (...a: unknown[]) => {
      if (a.length === 2) return new Transform(multiply(planeInverse(planeOf(a[1])), planeMatrix(planeOf(a[0]))));
      const k = a.length === 8 ? 4 : 3;
      const frame = (l: readonly unknown[]): Matrix => {
        const [o, x, y, z] = (l.length === 4 ? l : [new Point3d(), ...l]).map(xyz) as [Vec3, Vec3, Vec3, Vec3];
        return [x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2], 0, 0, 0, 1];
      };
      const back = new Transform(frame(a.slice(k)));
      const out = { v: null as unknown };
      return back.TryGetInverse(out) ? new Transform(multiply(matrix(out.v), frame(a.slice(0, k)))) : new Transform(new Array<number>(16).fill(UNSET));
    },
  },
  ControlPoint: {
    get Unset() {
      return new ControlPoint([UNSET, UNSET, UNSET], UNSET);
    },
  },
  Point3f: {
    get Origin() {
      return new Point3d();
    },
    get Unset() {
      return new Point3d(UNSET, UNSET, UNSET);
    },
    Subtract: (a: unknown, b: unknown) => vec(sub(xyz(a), xyz(b))),
  },
  Vector3f: {
    get Zero() {
      return new Vector3d();
    },
    get XAxis() {
      return new Vector3d(1, 0, 0);
    },
    get YAxis() {
      return new Vector3d(0, 1, 0);
    },
    get ZAxis() {
      return new Vector3d(0, 0, 1);
    },
    get Unset() {
      return new Vector3d(UNSET, UNSET, UNSET);
    },
    Add: (a: unknown, b: unknown) => vec(add(xyz(a), xyz(b))),
    Multiply: (a: unknown, b: unknown) => (typeof a === 'number' ? vec(scale(xyz(b), a)) : typeof b === 'number' ? vec(scale(xyz(a), b)) : dot(xyz(a), xyz(b))),
    CrossProduct: (a: unknown, b: unknown) => vec(cross(xyz(a), xyz(b))),
  },
};
/** The circle that touches curves near places on them, when there is one. */
function touching(curves: readonly unknown[], at: readonly unknown[]): Circle {
  const c = curves.map(curveOf);
  const picks = c.map((k, i) => curvePoint(k, n(at[i])));
  const pl = fitPlane(c.flatMap((k) => new Curve(k).$reach())) ?? new Plane();
  // Between two curves: as large as their distance apart, touching where they are nearest the places told.
  const radius = c.length === 2 ? dist(picks[0] as Vec3, picks[1] as Vec3) / 2 : undefined;
  const t = circleTouching(c, picks, pl, radius === undefined ? {} : { radius });
  return t ? new Circle(new Plane({ ...pl, o: t.centre }), t.radius) : new Circle(nowhere(), UNSET);
}
/** An ellipse through points of a plane, by least squares. */
function ellipseThrough(q: readonly Vec3[]): { x: number; y: number; a: number; b: number; turn: number } | null {
  if (q.length < 5) return null;
  // Ax² + Bxy + Cy² + Dx + Ey = 1, about the middle of the points and by their size.
  const m = scale(
    q.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
    1 / q.length,
  );
  const size = Math.max(...q.map((p) => dist(p, m))) || 1;
  const rows = q.map((p) => {
    const [x, y] = [(p[0] - m[0]) / size, (p[1] - m[1]) / size];
    return [x * x, x * y, y * y, x, y];
  });
  const k = leastSquares(
    rows,
    rows.map(() => 1),
  );
  if (!k) return null;
  const [A, B, C, D, E] = k as [number, number, number, number, number];
  const den = 4 * A * C - B * B;
  if (!(den > 0)) return null;
  const [x, y] = [(B * E - 2 * C * D) / den, (B * D - 2 * A * E) / den];
  const f = 1 + A * x * x + B * x * y + C * y * y;
  const turn = Math.abs(B) < 1e-12 && A <= C ? 0 : Math.atan2(C - A - Math.hypot(A - C, B), B);
  const along = (t: number) => A * Math.cos(t) ** 2 + B * Math.cos(t) * Math.sin(t) + C * Math.sin(t) ** 2;
  const [p, r] = [f / along(turn), f / along(turn + Math.PI / 2)];
  if (!(p > 0 && r > 0)) return null;
  return { x: m[0] + x * size, y: m[1] + y * size, a: Math.sqrt(p) * size, b: Math.sqrt(r) * size, turn };
}

export const SHAPE_KINDS: readonly HostType[] = [SIMILAR, RIGID];
/** A control point, by whatever it is told with. */
export const makeControl = (a: readonly unknown[]): ControlPoint => {
  if (a[0] instanceof Point4d) return new ControlPoint([a[0].X / (a[0].W || 1), a[0].Y / (a[0].W || 1), a[0].Z / (a[0].W || 1)], a[0].W);
  // (Four numbers are the place times its weight, and the weight.)
  if (typeof a[0] === 'number') return new ControlPoint(scale([a[0], n(a[1]), n(a[2])], a[3] === undefined ? 1 : 1 / n(a[3])), a[3] === undefined ? 1 : n(a[3]));
  return a.length ? new ControlPoint(xyz(a[0]), a[1] === undefined ? 1 : n(a[1])) : new ControlPoint([0, 0, 0], 0);
};
