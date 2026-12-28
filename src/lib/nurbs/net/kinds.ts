/**
 * Small things of Rhino's geometry that stand by themselves: numbers for the parts of a shape,
 * points with a weight, turns as four numbers, rays, Bezier curves, particles.
 */
import { add, type NurbsCurve as CoreCurve, cross, curveDerivs, curveDomain, curvePoint, dist, dot, length, curve as makeCurve, scale, solve, sub, unit, type Vec3 } from '../core';
import { breaks, shatter } from '../more';
import { BoundingBox, Color, Curve, curveOf, n, PART_OF, Plane, Point2d, Point3d, pt, Transform, UNSET, Vector3d, vec, xyz } from './geometry';
import { canEach, each, fail, type HostType, makeEnum, Net, NetEnum, numberText } from './runtime';

export type Out = { v: unknown };

/** Adds to a class what its things can do besides; kept apart from it for its size. */
export function give<T extends object>(cls: { readonly prototype: T }, more: Readonly<Record<string, unknown>> & ThisType<T>): void {
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(more))) Object.defineProperty(cls.prototype, k, { ...d, configurable: true, enumerable: false });
}
const near = (a: readonly number[], b: readonly number[], e: unknown): boolean => a.every((x, i) => Math.abs(x - (b[i] as number)) <= n(e));

/* --------------------------------------------------------- parts by number -- */

export const PART = makeEnum(
  'ComponentIndexType',
  [
    'InvalidType',
    'BrepVertex',
    'BrepEdge',
    'BrepFace',
    'BrepTrim',
    'BrepLoop',
    'MeshVertex',
    'MeshTopologyVertex',
    'MeshTopologyEdge',
    'MeshFace',
    'MeshNgon',
    'InstanceDefinitionPart',
    'PolycurveSegment',
    'PointCloudPoint',
    'GroupMember',
    'ExtrusionBottomProfile',
    'ExtrusionTopProfile',
    'ExtrusionWallEdge',
    'ExtrusionWallSurface',
    'ExtrusionCapSurface',
    'ExtrusionPath',
    'SubdVertex',
    'SubdEdge',
    'SubdFace',
    'DimLinearPoint',
    'NoType',
  ],
  [0, 1, 2, 3, 4, 5, 11, 12, 13, 14, 15, 21, 31, 41, 51, 61, 62, 63, 64, 65, 66, 71, 72, 73, 100, 4294967295],
);
/** Which part of a shape is meant: of what sort, and its number. */
export class ComponentIndex extends Net {
  readonly $n = 'ComponentIndex';
  constructor(
    readonly ComponentIndexType: NetEnum = PART.own?.InvalidType as NetEnum,
    readonly Index = -1,
  ) {
    super();
  }
  static of(kind: string, i: number): ComponentIndex {
    return new ComponentIndex(PART.own?.[kind] as NetEnum, i);
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): ComponentIndex {
    return this;
  }
  override $eq(o: unknown): boolean {
    return o instanceof ComponentIndex && o.Index === this.Index && o.ComponentIndexType.value === this.ComponentIndexType.value;
  }
  IsUnset(): boolean {
    return this.Index === -1;
  }
  CompareTo(o: unknown): number {
    const c = o as ComponentIndex;
    return Math.sign(this.ComponentIndexType.value - c.ComponentIndexType.value || this.Index - c.Index);
  }
  override ToString(): string {
    return `${this.ComponentIndexType.name}: ${this.Index}`;
  }
}

/* --------------------------------------------------------- points and turns -- */

/** A point with a weight. */
export class Point4d extends Net {
  readonly $n = 'Point4d';
  constructor(
    public X = 0,
    public Y = 0,
    public Z = 0,
    public W = 0,
  ) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  $4(): [number, number, number, number] {
    return [this.X, this.Y, this.Z, this.W];
  }
  override $copy(): Point4d {
    return new Point4d(...this.$4());
  }
  override $eq(o: unknown): boolean {
    return o instanceof Point4d && o.$4().every((x, i) => x === this.$4()[i]);
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    // Added and taken away as points of a rational curve are: their weights with them.
    if (a instanceof Point4d && b instanceof Point4d) {
      if (op === '*') return a.$4().reduce((s, x, i) => s + x * (b.$4()[i] as number), 0);
      const k = op === '+' ? 1 : op === '-' ? -1 : 0;
      return k ? new Point4d(a.X + k * b.X, a.Y + k * b.Y, a.Z + k * b.Z, a.W + k * b.W) : undefined;
    }
    const [p, k] = a instanceof Point4d ? [a, b] : [b as Point4d, a];
    if (typeof k !== 'number' || (op !== '*' && op !== '/')) return undefined;
    const f = op === '*' ? k : 1 / k;
    return new Point4d(...(p.$4().map((x) => x * f) as [number, number, number, number]));
  }
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return near(this.$4(), (o as Point4d).$4(), e);
  }
  get IsValid(): boolean {
    return this.$4().every((x) => Number.isFinite(x) && x !== UNSET);
  }
  Transform(x: unknown): void {
    const m = (x as Transform).m;
    const p = this.$4();
    [this.X, this.Y, this.Z, this.W] = [0, 1, 2, 3].map((r) => p.reduce((s, v, c) => s + v * (m[r * 4 + c] as number), 0)) as [number, number, number, number];
  }
  override ToString(): string {
    return this.$4().map(numberText).join(',');
  }
}
/** A turn (and a size) as four numbers. */
export class Quaternion extends Net {
  readonly $n = 'Quaternion';
  constructor(
    public A = 0,
    public B = 0,
    public C = 0,
    public D = 0,
  ) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  $4(): [number, number, number, number] {
    return [this.A, this.B, this.C, this.D];
  }
  override $copy(): Quaternion {
    return new Quaternion(...this.$4());
  }
  override $eq(o: unknown): boolean {
    return o instanceof Quaternion && o.$4().every((x, i) => x === this.$4()[i]);
  }
  static product(p: Quaternion, q: Quaternion): Quaternion {
    return new Quaternion(
      p.A * q.A - p.B * q.B - p.C * q.C - p.D * q.D,
      p.A * q.B + p.B * q.A + p.C * q.D - p.D * q.C,
      p.A * q.C - p.B * q.D + p.C * q.A + p.D * q.B,
      p.A * q.D + p.B * q.C - p.C * q.B + p.D * q.A,
    );
  }
  static about(angle: number, axis: Vec3): Quaternion {
    const [s, u] = [Math.sin(angle / 2), length(axis) > 0 ? unit(axis) : ([0, 0, 0] as Vec3)];
    return new Quaternion(Math.cos(angle / 2), s * u[0], s * u[1], s * u[2]);
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (a instanceof Quaternion && b instanceof Quaternion) {
      if (op === '*') return Quaternion.product(a, b);
      const k = op === '+' ? 1 : op === '-' ? -1 : 0;
      return k ? new Quaternion(a.A + k * b.A, a.B + k * b.B, a.C + k * b.C, a.D + k * b.D) : undefined;
    }
    if (!(a instanceof Quaternion) || typeof b !== 'number') return undefined;
    const f = op === '*' ? b : op === '/' ? 1 / b : null;
    return f === null ? undefined : new Quaternion(...(a.$4().map((x) => x * f) as [number, number, number, number]));
  }
  Set(a: unknown, b: unknown, c: unknown, d: unknown): void {
    [this.A, this.B, this.C, this.D] = [n(a), n(b), n(c), n(d)];
  }
  SetRotation(...a: unknown[]): void {
    let q: Quaternion;
    if (a[0] instanceof Plane) {
      // The turn that takes one plane's axes to another's.
      const [p, r] = [a[0], a[1] as Plane];
      const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (r.x[i] as number) * (p.x[j] as number) + (r.y[i] as number) * (p.y[j] as number) + (r.z[i] as number) * (p.z[j] as number)));
      q = Quaternion.ofMatrix(m);
    } else q = Quaternion.about(n(a[0]), xyz(a[1]));
    [this.A, this.B, this.C, this.D] = q.$4();
  }
  static ofMatrix(m: readonly (readonly number[])[]): Quaternion {
    const at = (i: number, j: number) => (m[i] as readonly number[])[j] as number;
    const t = at(0, 0) + at(1, 1) + at(2, 2);
    if (t > 0) {
      const s = 2 * Math.sqrt(t + 1);
      return new Quaternion(s / 4, (at(2, 1) - at(1, 2)) / s, (at(0, 2) - at(2, 0)) / s, (at(1, 0) - at(0, 1)) / s);
    }
    const i = at(0, 0) > at(1, 1) ? (at(0, 0) > at(2, 2) ? 0 : 2) : at(1, 1) > at(2, 2) ? 1 : 2;
    const [j, k] = [(i + 1) % 3, (i + 2) % 3];
    const s = 2 * Math.sqrt(1 + at(i, i) - at(j, j) - at(k, k));
    const v = [0, 0, 0];
    v[i] = s / 4;
    v[j] = (at(j, i) + at(i, j)) / s;
    v[k] = (at(k, i) + at(i, k)) / s;
    return new Quaternion((at(k, j) - at(j, k)) / s, ...(v as [number, number, number]));
  }
  GetRotation(...out: unknown[]): boolean {
    const l = this.Length;
    if (!(l > 0)) return false;
    const v: Vec3 = [this.B / l, this.C / l, this.D / l];
    if (out.length === 1) {
      const m = this.$matrix();
      const first = out[0] as Out;
      // As a plane (its axes turned) or as a matrix, by what it is to be put in.
      first.v =
        first.v instanceof Transform
          ? new Transform([...(m[0] as number[]), 0, ...(m[1] as number[]), 0, ...(m[2] as number[]), 0, 0, 0, 0, 1])
          : new Plane({ o: [0, 0, 0], ...(Object.fromEntries(['x', 'y', 'z'].map((k, c) => [k, [0, 1, 2].map((r) => (m[r] as number[])[c])])) as { x: Vec3; y: Vec3; z: Vec3 }) });
      return true;
    }
    (out[0] as Out).v = 2 * Math.atan2(length(v), this.A / l);
    (out[1] as Out).v = vec(length(v) > 0 ? unit(v) : [0, 0, 0]);
    return true;
  }
  $matrix(): number[][] {
    const l = this.Length || 1;
    const [a, b, c, d] = this.$4().map((x) => x / l) as [number, number, number, number];
    return [
      [1 - 2 * (c * c + d * d), 2 * (b * c - a * d), 2 * (b * d + a * c)],
      [2 * (b * c + a * d), 1 - 2 * (b * b + d * d), 2 * (c * d - a * b)],
      [2 * (b * d - a * c), 2 * (c * d + a * b), 1 - 2 * (b * b + c * c)],
    ];
  }
  MatrixForm(): Transform {
    const m = this.$matrix();
    return new Transform([...(m[0] as number[]), 0, ...(m[1] as number[]), 0, ...(m[2] as number[]), 0, 0, 0, 0, 1]);
  }
  Rotate(v: unknown): Vector3d {
    const [m, p] = [this.$matrix(), xyz(v)];
    return vec([0, 1, 2].map((r) => dot(m[r] as unknown as Vec3, p)) as Vec3);
  }
  get Length(): number {
    return Math.hypot(...this.$4());
  }
  get LengthSquared(): number {
    return this.$4().reduce((s, x) => s + x * x, 0);
  }
  get Conjugate(): Quaternion {
    return new Quaternion(this.A, -this.B, -this.C, -this.D);
  }
  get Inverse(): Quaternion {
    const k = this.LengthSquared;
    return k > 0 ? new Quaternion(this.A / k, -this.B / k, -this.C / k, -this.D / k) : new Quaternion();
  }
  Invert(): boolean {
    if (!(this.LengthSquared > 0)) return false;
    [this.A, this.B, this.C, this.D] = this.Inverse.$4();
    return true;
  }
  Unitize(): boolean {
    const l = this.Length;
    if (!(l > 0)) return false;
    [this.A, this.B, this.C, this.D] = this.$4().map((x) => x / l) as [number, number, number, number];
    return true;
  }
  DistanceTo(o: unknown): number {
    return Math.hypot(...(o as Quaternion).$4().map((x, i) => x - (this.$4()[i] as number)));
  }
  get Vector(): Vector3d {
    return new Vector3d(this.B, this.C, this.D);
  }
  get Scalar(): number {
    return this.A;
  }
  get IsValid(): boolean {
    return this.$4().every(Number.isFinite);
  }
  get IsZero(): boolean {
    return this.$4().every((x) => x === 0);
  }
  get IsScalar(): boolean {
    return this.B === 0 && this.C === 0 && this.D === 0;
  }
  get IsVector(): boolean {
    return this.A === 0 && !this.IsScalar;
  }
  GetYawPitchRoll(yaw: unknown, pitch: unknown, roll: unknown): boolean {
    return (this.MatrixForm() as unknown as { GetYawPitchRoll(a: unknown, b: unknown, c: unknown): boolean }).GetYawPitchRoll(yaw, pitch, roll);
  }
  GetEulerZYZ(a: unknown, b: unknown, c: unknown): boolean {
    return (this.MatrixForm() as unknown as { GetEulerZYZ(a: unknown, b: unknown, c: unknown): boolean }).GetEulerZYZ(a, b, c);
  }
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return near(this.$4(), (o as Quaternion).$4(), e);
  }
  override ToString(): string {
    return this.$4().map(numberText).join(',');
  }
}
/** A line that sets out from a point and does not end. */
export class Ray3d extends Net {
  readonly $n = 'Ray3d';
  readonly Position: Point3d;
  readonly Direction: Vector3d;
  constructor(p: unknown = new Point3d(), d: unknown = new Vector3d()) {
    super();
    [this.Position, this.Direction] = [pt(xyz(p)), vec(xyz(d))];
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Ray3d {
    return this;
  }
  override $eq(o: unknown): boolean {
    return o instanceof Ray3d && o.Position.$eq(this.Position) && o.Direction.$eq(this.Direction);
  }
  PointAt(t: unknown): Point3d {
    return pt(add(xyz(this.Position), scale(xyz(this.Direction), n(t))));
  }
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return this.Position.EpsilonEquals((o as Ray3d).Position, e) && this.Direction.EpsilonEquals((o as Ray3d).Direction, e);
  }
}

/* ---------------------------------------------------- one span, and numbers -- */

PART_OF.of = (kind, i) => ComponentIndex.of(kind, i);
/** From one turn to another at an even pace, the shorter way round. */
function between(a: Quaternion, b: Quaternion, k: number): Quaternion {
  const p = a.$4();
  let q = b.$4();
  let c = p.reduce((s, x, i) => s + x * (q[i] as number), 0);
  if (c < 0) [q, c] = [q.map((x) => -x) as typeof q, -c];
  const w = Math.acos(Math.min(1, c));
  const [u, v] = w < 1e-9 ? [1 - k, k] : [Math.sin((1 - k) * w) / Math.sin(w), Math.sin(k * w) / Math.sin(w)];
  return new Quaternion(...(p.map((x, i) => u * x + v * (q[i] as number)) as [number, number, number, number]));
}
/** Turns about the axes of the world (0 for x, 1 for y, 2 for z), the last of them first. */
const inTurn = (...l: readonly (readonly [number, number])[]): Quaternion =>
  l.map(([angle, axis]) => Quaternion.about(angle, [0, 1, 2].map((i) => (i === axis ? 1 : 0)) as unknown as Vec3)).reduce((p, q) => Quaternion.product(p, q));

/** A curve of one span, by its control points. */
export class BezierCurve extends Net {
  readonly $n = 'BezierCurve';
  constructor(
    public p: Vec3[],
    public w: number[] = p.map(() => 1),
  ) {
    super();
  }
  static of(l: unknown): BezierCurve {
    const list = each(l);
    const plain = list.map((x): Vec3 => (x instanceof Point4d ? scale([x.X, x.Y, x.Z], 1 / (x.W || 1)) : x instanceof Point2d ? [x.X, x.Y, 0] : xyz(x)));
    return new BezierCurve(
      plain,
      list.map((x) => (x instanceof Point4d ? x.W : 1)),
    );
  }
  $curve(): CoreCurve {
    const d = this.p.length - 1;
    return makeCurve(d, this.p, this.w, [...new Array<number>(d + 1).fill(0), ...new Array<number>(d + 1).fill(1)]);
  }
  get Dimension(): number {
    return 3;
  }
  /** Cut in two at a place. */
  Split(t: unknown, left: { v: unknown }, right: { v: unknown }): boolean {
    const k = n(t);
    if (!(k > 0 && k < 1)) return false;
    let row = this.p.map((q, i) => [...scale(q, this.w[i] as number), this.w[i] as number]);
    const [a, b]: [number[][], number[][]] = [[row[0] as number[]], [row.at(-1) as number[]]];
    while (row.length > 1) {
      row = row.slice(1).map((q, i) => q.map((x, c) => (1 - k) * ((row[i] as number[])[c] as number) + k * x));
      a.push(row[0] as number[]);
      b.unshift(row.at(-1) as number[]);
    }
    const made = (l: number[][]) =>
      new BezierCurve(
        l.map((q) => scale(q as unknown as Vec3, 1 / (q[3] as number)).slice(0, 3) as unknown as Vec3),
        l.map((q) => q[3] as number),
      );
    [left.v, right.v] = [made(a), made(b)];
    return true;
  }
  /** The curve its derivative runs along (of one without weights). */
  Derivative(): BezierCurve | null {
    const d = this.p.length - 1;
    if (d < 1 || this.IsRational) return null;
    return new BezierCurve(this.p.slice(1).map((q, i) => scale(sub(q, this.p[i] as Vec3), d)));
  }
  get IsValid(): boolean {
    return this.p.length > 1;
  }
  PointAt(t: unknown): Point3d {
    return pt(curvePoint(this.$curve(), n(t)));
  }
  TangentAt(t: unknown): Vector3d {
    const d = curveDerivs(this.$curve(), n(t), 1)[1] as Vec3;
    return vec(length(d) > 0 ? unit(d) : d);
  }
  CurvatureAt(t: unknown): Vector3d {
    return new Curve(this.$curve()).CurvatureAt(t);
  }
  GetBoundingBox(..._a: unknown[]): BoundingBox {
    return BoundingBox.of(this.p);
  }
  ToNurbsCurve(): Curve {
    return new Curve(this.$curve(), 'NurbsCurve');
  }
  get IsRational(): boolean {
    return this.w.some((x) => x !== this.w[0]);
  }
  get ControlVertexCount(): number {
    return this.p.length;
  }
  GetControlVertex2d(i: unknown): Point2d {
    const p = this.p[Number(i)] as Vec3;
    return new Point2d(p[0], p[1]);
  }
  GetControlVertex3d(i: unknown): Point3d {
    return pt(this.p[Number(i)] as Vec3);
  }
  GetControlVertex4d(i: unknown): Point4d {
    const [p, w] = [this.p[Number(i)] as Vec3, this.w[Number(i)] as number];
    return new Point4d(p[0] * w, p[1] * w, p[2] * w, w);
  }
  MakeRational(): boolean {
    return true;
  }
  MakeNonRational(): boolean {
    this.w = this.p.map(() => 1);
    return true;
  }
  IncreaseDegree(d: unknown): boolean {
    while (this.p.length - 1 < Number(d)) {
      const [k, P, W] = [this.p.length, this.p, this.w];
      const h = P.map((q, i) => [...scale(q, W[i] as number), W[i] as number]);
      const up = Array.from({ length: k + 1 }, (_, i) => [0, 1, 2, 3].map((c) => (i / k) * ((h[i - 1]?.[c] ?? 0) as number) + (1 - i / k) * ((h[i]?.[c] ?? 0) as number)));
      this.w = up.map((q) => q[3] as number);
      this.p = up.map((q) => scale(q as unknown as Vec3, 1 / (q[3] as number)));
    }
    return this.p.length - 1 === Number(d);
  }
  ChangeDimension(d: unknown): boolean {
    if (Number(d) === 2) this.p = this.p.map((q) => [q[0], q[1], 0]);
    return true;
  }
}
/** Numbers in a row, and what lies between them. */
export class Interpolator extends Net {
  readonly $n = 'Interpolator';
  Cyclical: unknown = false;
  readonly list: number[];
  constructor(l: readonly number[] = []) {
    super();
    this.list = [...l];
  }
  get Count(): number {
    return this.list.length;
  }
  $each(): unknown[] {
    return this.list;
  }
  $get(i: unknown): number {
    return this.list[Number(i)] ?? (fail('ArgumentOutOfRangeException', `There are ${this.list.length} numbers.`) as never);
  }
  $set(i: unknown, v: unknown): void {
    this.$get(i);
    this.list[Number(i)] = n(v);
  }
  Add(v: unknown): void {
    this.list.push(n(v));
  }
  private at(i: number): number {
    const k = this.list.length;
    return this.list[this.Cyclical === true ? ((i % k) + k) % k : Math.max(0, Math.min(k - 1, i))] as number;
  }
  InterpolateNearestNeighbour(t: unknown): number {
    return this.at(Math.round(n(t)));
  }
  InterpolateLinear(t: unknown): number {
    const [i, f] = [Math.floor(n(t)), n(t) - Math.floor(n(t))];
    return this.at(i) * (1 - f) + this.at(i + 1) * f;
  }
  InterpolateCosine(t: unknown): number {
    const i = Math.floor(n(t));
    const f = (1 - Math.cos((n(t) - i) * Math.PI)) / 2;
    return this.at(i) * (1 - f) + this.at(i + 1) * f;
  }
  InterpolateCubic(t: unknown): number {
    const i = Math.floor(n(t));
    const f = n(t) - i;
    const [a, b, c, d] = [this.at(i - 1), this.at(i), this.at(i + 1), this.at(i + 2)];
    const p = d - c - (a - b);
    return p * f ** 3 + (a - b - p) * f * f + (c - a) * f + b;
  }
  InterpolateCatmullRom(t: unknown): number {
    const i = Math.floor(n(t));
    const f = n(t) - i;
    const [a, b, c, d] = [this.at(i - 1), this.at(i), this.at(i + 1), this.at(i + 2)];
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3);
  }
}
/** A point that moves, one of a crowd. */
export class Particle extends Net {
  readonly $n: string = 'Particle';
  $of?: { $has(name: string, count: number): unknown; $call(name: string, ...a: unknown[]): unknown };
  ParentSystem: ParticleSystem | null = null;
  Index: unknown = -1;
  Location: unknown = new Point3d();
  Size: unknown = 0;
  Color: unknown = new Color(255, 0, 0, 0);
  DisplayBitmapIndex: unknown = -1;
  Update(): void {
    // Each plugin's own particles move their own way.
  }
}
export class ParticleSystem extends Net {
  readonly $n = 'ParticleSystem';
  readonly list: unknown[] = [];
  DrawRequiresDepthSorting: unknown = false;
  DisplaySizesInWorldUnits: unknown = true;
  $each(): unknown[] {
    return this.list;
  }
  get BoundingBox(): BoundingBox {
    return BoundingBox.of(this.list.map((p) => xyz(((p as { $h?: Particle }).$h ?? (p as Particle)).Location)));
  }
  Add(p: unknown): boolean {
    const own = ((p as { $h?: Particle }).$h ?? p) as Particle;
    [own.ParentSystem, own.Index] = [this, this.list.push(p) - 1];
    return true;
  }
  Remove(p: unknown): void {
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
  }
  Clear(): void {
    this.list.length = 0;
  }
  Update(): void {
    for (const p of [...this.list]) (p as { $call?: (name: string) => unknown }).$call?.('Update');
  }
}

const innerKnots = (c: CoreCurve): number[] => {
  const [a, b] = curveDomain(c);
  return [...new Set(c.knots)].filter((x) => x > a + 1e-12 && x < b - 1e-12);
};

/* -------------------------------------------------------------- their names -- */

const four = (a: readonly unknown[]): [number, number, number, number] => [n(a[0] ?? 0), n(a[1] ?? 0), n(a[2] ?? 0), n(a[3] ?? 0)];
const flat = (name: 'Point2d' | 'Vector2d') => ({
  get Unset() {
    return new Point2d(UNSET, UNSET, name);
  },
  get Origin() {
    return new Point2d(0, 0, name);
  },
  get Zero() {
    return new Point2d(0, 0, name);
  },
  Add: (a: unknown, b: unknown) => (a as Point2d).$op('+', a, b),
  Subtract: (a: unknown, b: unknown) => (a as Point2d).$op('-', a, b),
  Multiply: (a: unknown, b: unknown) => (a instanceof Point2d && b instanceof Point2d ? a.X * b.X + a.Y * b.Y : a instanceof Point2d ? a.$op('*', a, b) : (b as Point2d).$op('*', b, a)),
  Divide: (a: unknown, b: unknown) => (a as Point2d).$op('/', a, b),
});
export const FLAT = { Point2d: flat('Point2d'), Vector2d: flat('Vector2d') };
const kind = (name: string, cls: abstract new (...a: never[]) => Net, make: HostType['make'], own?: object, zero?: () => unknown, gives?: string): HostType => ({
  name,
  is: (v) => v instanceof cls,
  ...(make ? { make } : {}),
  ...(own ? { own: own as Readonly<Record<string, unknown>> } : {}),
  ...(zero ? { zero } : {}),
  ...(gives ? { gives } : {}),
});
export const KINDS: readonly HostType[] = [
  PART,
  kind(
    'ComponentIndex',
    ComponentIndex,
    (a) =>
      new ComponentIndex(...((a.length ? [a[0] instanceof NetEnum ? a[0] : (Object.values(PART.own ?? {}).find((e) => (e as NetEnum).value === Number(a[0])) as NetEnum), Number(a[1])] : []) as [])),
    {
      get Unset() {
        return new ComponentIndex();
      },
    },
    () => new ComponentIndex(PART.own?.InvalidType as NetEnum, 0),
    'Index:int',
  ),
  kind(
    'Point4d',
    Point4d,
    (a) => (a.length === 1 ? new Point4d(...xyz(a[0]), 1) : new Point4d(...four(a))),
    {
      get Unset() {
        return new Point4d(UNSET, UNSET, UNSET, UNSET);
      },
      Add: (a: unknown, b: unknown) => (a as Point4d).$op('+', a, b),
      Subtract: (a: unknown, b: unknown) => (a as Point4d).$op('-', a, b),
      Multiply: (a: unknown, b: unknown) => (a as Point4d).$op('*', a, b),
    },
    () => new Point4d(),
    'X:double,Y:double,Z:double,W:double',
  ),
  kind(
    'Quaternion',
    Quaternion,
    (a) => new Quaternion(...four(a)),
    {
      get Zero() {
        return new Quaternion();
      },
      get Identity() {
        return new Quaternion(1);
      },
      get I() {
        return new Quaternion(0, 1);
      },
      get J() {
        return new Quaternion(0, 0, 1);
      },
      get K() {
        return new Quaternion(0, 0, 0, 1);
      },
      Rotation: (...a: unknown[]) => {
        const q = new Quaternion();
        q.SetRotation(...a);
        return q;
      },
      Distance: (a: unknown, b: unknown) => (a as Quaternion).DistanceTo(b),
      Product: (a: unknown, b: unknown) => Quaternion.product(a as Quaternion, b as Quaternion),
      CrossProduct: (a: unknown, b: unknown) => {
        const c = cross(xyz((a as Quaternion).Vector), xyz((b as Quaternion).Vector));
        return new Quaternion(0, ...c);
      },
      /** Straight from one to the other, and made of length one. */
      Lerp: (a: unknown, b: unknown, t: unknown) => {
        const [p, q, k] = [(a as Quaternion).$4(), (b as Quaternion).$4(), n(t)];
        const r = new Quaternion(...(p.map((x, i) => (1 - k) * x + k * (q[i] as number)) as [number, number, number, number]));
        r.Unitize();
        return r;
      },
      /** From one towards the other, by so much of a turn at most. */
      RotateTowards: (a: unknown, b: unknown, most: unknown) => {
        const [p, q] = [a as Quaternion, b as Quaternion];
        const c = Math.abs(p.$4().reduce((s, x, i) => s + x * (q.$4()[i] as number), 0));
        const angle = 2 * Math.acos(Math.min(1, c));
        return angle < 1e-15 ? q.$copy() : between(p, q, Math.min(1, n(most) / angle));
      },
      CreateFromRotationZYX: (yaw: unknown, pitch: unknown, roll: unknown) => inTurn([n(yaw), 2], [n(pitch), 1], [n(roll), 0]),
      CreateFromRotationZYZ: (a: unknown, b: unknown, c: unknown) => inTurn([n(a), 2], [n(b), 1], [n(c), 2]),
      Slerp: (a: unknown, b: unknown, t: unknown) => between(a as Quaternion, b as Quaternion, n(t)),
    },
    () => new Quaternion(),
    'A:double,B:double,C:double,D:double,Length:double',
  ),
  kind(
    'Ray3d',
    Ray3d,
    (a) => new Ray3d(a[0], a[1]),
    undefined,
    () => new Ray3d(),
    'Position:Point3d,Direction:Vector3d,PointAt:Point3d',
  ),
  kind('BezierCurve', BezierCurve, (a) => BezierCurve.of(a[0]), {
    /** Through all of the points, at even steps of its parameter. */
    CreateLoftedBezier: (l: unknown) => {
      const { p } = BezierCurve.of(l);
      const d = p.length - 1;
      if (d < 1) return null;
      const choose = (k: number): number => Array.from({ length: k }, (_, i) => (d - i) / (i + 1)).reduce((s, x) => s * x, 1);
      const rows = p.map((_, i) => p.map((_q, k) => choose(k) * (i / d) ** k * (1 - i / d) ** (d - k)));
      return new BezierCurve(
        solve(
          rows,
          p.map((q) => [...q]),
        ) as unknown as Vec3[],
      );
    },
    CreateBeziers: (c: unknown) => shatter(curveOf(c), innerKnots(curveOf(c))).map((b) => new BezierCurve([...b.points] as Vec3[], [...b.weights])),
    /** Pieces of degree three that follow a curve as closely as asked: its spans, cut until each does. */
    CreateCubicBeziers: (c: unknown, far: unknown, _kink?: unknown) => {
      const k = curveOf(c);
      const out: BezierCurve[] = [];
      const piece = (a: number, b: number, deep: number): void => {
        const h = (b - a) / 3;
        const [p, dp] = curveDerivs(k, a, 1) as [Vec3, Vec3];
        const [q, dq] = curveDerivs(k, b, 1) as [Vec3, Vec3];
        const z = new BezierCurve([p, add(p, scale(dp, h)), sub(q, scale(dq, h)), q]);
        const off = Math.max(...[1, 2, 3, 4, 5].map((i) => dist(xyz(z.PointAt(i / 6)), curvePoint(k, a + ((b - a) * i) / 6))));
        if (off > n(far) && deep < 12) {
          piece(a, (a + b) / 2, deep + 1);
          piece((a + b) / 2, b, deep + 1);
        } else out.push(z);
      };
      const at = [curveDomain(k)[0], ...breaks(k), curveDomain(k)[1]].filter((x, i, all) => i === 0 || x > (all[i - 1] as number) + 1e-12);
      for (let i = 1; i < at.length; i++) piece(at[i - 1] as number, at[i] as number, 0);
      return out;
    },
  }),
  kind('Interpolator', Interpolator, (a) => new Interpolator(canEach(a[0]) ? each(a[0]).map(n) : typeof a[1] === 'number' ? new Array<number>(Number(a[0])).fill(n(a[1])) : [])),
  kind('Particle', Particle, () => new Particle()),
  kind('ParticleSystem', ParticleSystem, () => new ParticleSystem()),
];

/* ------------------------------------------------------ what the flat ones do -- */

give(Point2d, {
  get IsValid(): boolean {
    return [this.X, this.Y].every((x) => Number.isFinite(x) && x !== UNSET);
  },
  get MinimumCoordinate(): number {
    return Math.min(Math.abs(this.X), Math.abs(this.Y));
  },
  get MaximumCoordinate(): number {
    return Math.max(Math.abs(this.X), Math.abs(this.Y));
  },
  get SquareLength(): number {
    return this.X ** 2 + this.Y ** 2;
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return near([this.X, this.Y], [(o as Point2d).X, (o as Point2d).Y], e);
  },
  Transform(m: unknown): void {
    const p = pt([this.X, this.Y, 0]);
    p.Transform(m);
    [this.X, this.Y] = [p.X, p.Y];
  },
  DistanceToSquared(o: unknown): number {
    return this.DistanceTo(o) ** 2;
  },
  Unitize(): boolean {
    const l = this.Length;
    if (!(l > 0)) return false;
    [this.X, this.Y] = [this.X / l, this.Y / l];
    return true;
  },
  Rotate(angle: unknown): boolean {
    const [c, s] = [Math.cos(n(angle)), Math.sin(n(angle))];
    [this.X, this.Y] = [this.X * c - this.Y * s, this.X * s + this.Y * c];
    return true;
  },
  CompareTo(o: unknown): number {
    return Math.sign(this.X - (o as Point2d).X || this.Y - (o as Point2d).Y);
  },
});
