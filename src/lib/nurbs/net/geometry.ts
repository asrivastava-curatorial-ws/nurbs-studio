/**
 * Rhino.Geometry for scripts in C# and Visual Basic: points, planes, curves, surfaces, solids
 * and meshes with the names RhinoCommon gives them, on this app's own geometry.  What the solid
 * modeller has to work out is asked of it, and the script waits for it (see Modeller).
 * The names scripts find these under are in geometry-names.ts.
 */
import {
  add,
  applyMatrix,
  type NurbsCurve as CoreCurve,
  type NurbsSurface as CoreSurface,
  closestParam,
  cross,
  curvature,
  curveDerivs,
  curveDomain,
  curveLength,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  divideByLength,
  dot,
  elevateDegree,
  extrude,
  IDENTITY,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  lerp,
  type Matrix,
  multiply,
  perpendicular,
  polyline,
  rebuildCurve,
  rebuildSurface,
  reverseCurve,
  revolve,
  rotation,
  ruled,
  scale,
  scaling,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  transformSurface,
  translation,
  transposeSurface,
  unit,
  type Vec3,
} from '../core';
import { circleOf, clampEnds, isPeriodic, runOn } from '../extra';
import { boxCorners, COMPONENT_BY_ID, type ComponentDef, type Plane as GraphPlane, type SolveContext, solidOf, solveAsync, type Value } from '../graph';
import { polyOfValue, polyValue, trianglesOf } from '../graph-geo';
import { colourText } from '../graph-kit';
import { closestOnMesh, insideMesh, isClosedMesh, meshVolume, nakedEdges, type TriMesh, vertexNormals, weld } from '../mesh';
import type { Meshing } from '../meshing';
import {
  approximate,
  arcIn,
  type Plane as CorePlane,
  circleIn,
  containment,
  curveFrame,
  curveOnSurface,
  curvePlane,
  divideByDistance,
  divideByStep,
  ellipse,
  extendCurve,
  extendSurface,
  fitPlane,
  flipSurface,
  fromPlane,
  invert,
  isClosedCurve,
  joints,
  kinks,
  movePlane,
  offsetCurve,
  offsetSurface,
  paramAtLength,
  perpFrame,
  planeFrom,
  planeFromNormal,
  reparam,
  samples,
  shatter,
  simplifyPolyline,
  splitSurface,
  subCurve,
  subSurface,
  surfaceClosest,
  surfaceCurvature,
  toPlane,
  toPolyline,
  transformPlane,
} from '../more';
import type { OcShape } from '../occt';
import type { BrepParts } from '../rhino-brep';
import { framesAlong } from '../sweeps';
import { Wait } from './compile';
import { type PieceLoop, Pieces, type PieceTrim } from './pieces';
import { canEach, each, fail, formatNumber, type HostType, List, makeEnum, Net, NetEnum, numberText, order, Seq, Tuple, text, val } from './runtime';

/* ------------------------------------------------------- work that takes a while -- */

/**
 * What the modeller and the graph's components have answered so far.  A script runs straight
 * through; where it needs an answer that is not there yet it is left, and run again from its
 * beginning when it is, with the earlier answers at hand.
 */
export class Modeller {
  private readonly answers: Answer[] = [];
  private at = 0;
  private seen = new Map<object, Map<string, Seen>>();
  constructor(readonly ctx: SolveContext) {}
  begin(): void {
    this.at = 0;
    this.seen = new Map();
  }
  later<X>(work: () => Promise<X>): X {
    const i = this.at++;
    const known = this.answers[i];
    if (known) {
      if ('e' in known) return fail('Exception', known.e instanceof Error ? known.e.message : String(known.e)) as never;
      return known.v as X;
    }
    throw new Wait(
      work().then(
        (v) => {
          this.answers[i] = { v };
        },
        (e: unknown) => {
          this.answers[i] = { e };
        },
      ),
    );
  }
  /** Something done at once, that is not to be done a second time when the script is played over again. */
  told<X>(work: () => X): X {
    const i = this.at++;
    const known = this.answers[i];
    if (known) {
      if ('e' in known) throw known.e;
      return known.v as X;
    }
    try {
      const v = work();
      this.answers[i] = { v };
      return v;
    } catch (e) {
      this.answers[i] = { e };
      throw e;
    }
  }
  /** Something that takes a while, for a script that can be held up where it stands: known already, or promised. */
  promised<X>(work: () => Promise<X>): X | Promise<X> {
    const i = this.at++;
    const known = this.answers[i];
    if (known) {
      if ('e' in known) throw known.e;
      return known.v as X;
    }
    return work().then(
      (v) => {
        this.answers[i] = { v };
        return v;
      },
      (e: unknown) => {
        this.answers[i] = { e };
        throw e;
      },
    );
  }
  /** Where the script stands among the answers; and back to there, when a call is made once more. */
  get place(): number {
    return this.at;
  }
  back(place: number): void {
    this.at = place;
  }
  /** The same, asked only once in a run of the script about one thing (the faces of a solid, gone through in a loop). */
  once<X>(on: object, what: string, work: () => X): X {
    let m = this.seen.get(on);
    if (!m) {
      m = new Map();
      this.seen.set(on, m);
    }
    return this.kept(m, what, work);
  }
  pass(had: Seen): void {
    if (had.by === this && had.from === this.at) this.at = had.to;
  }
  /** Something a thing keeps once it is known.  Where a call is made once more, it passes over the answers that went into it. */
  kept<X>(m: Map<string, Seen>, what: string, work: () => X): X {
    const had = m.get(what);
    if (had) {
      this.pass(had);
      return had.v as X;
    }
    const from = this.at;
    const v = work();
    m.set(what, { v, by: this, from, to: this.at });
    return v;
  }
}
interface Answer {
  readonly v?: unknown;
  readonly e?: unknown;
}
/** What was found out, by which run, and which of its answers went into it. */
export interface Seen {
  readonly v: unknown;
  readonly by: Modeller;
  readonly from: number;
  readonly to: number;
}
let modeller: Modeller | null = null;
export function useModeller(m: Modeller | null): void {
  modeller = m;
}
export const now = (): Modeller => modeller ?? (fail('InvalidOperationException', 'The solid modeller is not at hand here.') as never);

type Given = Value | readonly Value[] | undefined;
/** What a component of the graph answers to values. */
export function component(id: string, ...given: Given[]): Given[] {
  const def = COMPONENT_BY_ID.get(id) as ComponentDef;
  const m = now();
  return m.later(async () => {
    const args = await Promise.all(
      def.inputs.map(async (p, i) => {
        const v = given[i] ?? (p.access === 'list' ? [] : (p.default as Value));
        if (p.kind !== 'brep' || v === undefined) return v;
        return Array.isArray(v) ? Promise.all((v as Value[]).map((x) => solidOf(x, m.ctx))) : solidOf(v as Value, m.ctx);
      }),
    );
    const node = { type: id };
    const out = def.solve ? await def.solve(args, node) : def.solveWith ? await def.solveWith(args, node, m.ctx) : await solveAsync(def, args, node, m.ctx);
    return out.map((r) => (r && typeof r === 'object' && 'lists' in r ? (r as unknown as { lists: Value[][] }).lists.flat() : r)) as Given[];
  });
}
/** What an operation of the solid modeller gives. */
export const run = <X>(op: string, args: Record<string, unknown>): X => {
  const m = now();
  return m.later(() => m.ctx.occt<X>(op, args));
};
export const listOf = (v: Given): readonly Value[] => (v === undefined ? [] : Array.isArray(v) ? (v as readonly Value[]) : [v as Value]);

/* ------------------------------------------------------------ points and vectors -- */

export const n = (v: unknown): number => (typeof v === 'number' ? v : (fail('InvalidCastException', `${v === null || v === undefined ? 'Nothing' : `"${text(v)}"`} is not a number.`) as never));
export const said = (v: unknown): string => (v === null || v === undefined ? 'null' : v instanceof Net ? `a ${v.$n}` : `"${text(v)}"`);
/** The three numbers of a point or a vector. */
export function xyz(v: unknown): Vec3 {
  if (v instanceof Point3d) return [v.X, v.Y, v.Z];
  if (v instanceof ControlPoint) return [...v.p] as Vec3;
  if (v instanceof PointObject) return xyz(v.Location);
  return fail('InvalidCastException', `A point or a vector is needed, not ${said(v)}.`) as never;
}
export const three = (p: Vec3): string => p.map(numberText).join(',');
export const UNSET = -1.23432101234321e308;

/** A point; a vector is one too, as far as its numbers go. */
export class Point3d extends Net {
  X: number;
  Y: number;
  Z: number;
  constructor(x = 0, y = 0, z = 0) {
    super();
    this.X = x;
    this.Y = y;
    this.Z = z;
  }
  get $n(): string {
    return 'Point3d';
  }
  override get $v(): boolean {
    return true;
  }
  protected like(p: Vec3): Point3d {
    return new Point3d(...p);
  }
  override $copy(): Point3d {
    return this.like([this.X, this.Y, this.Z]);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Point3d && o.X === this.X && o.Y === this.Y && o.Z === this.Z;
  }
  $get(i: unknown): number {
    return ([this.X, this.Y, this.Z] as const)[Number(i)] ?? (fail('IndexOutOfRangeException', 'A point has three numbers: 0, 1 and 2.') as never);
  }
  $set(i: unknown, v: unknown): void {
    if (Number(i) === 0) this.X = n(v);
    else if (Number(i) === 1) this.Y = n(v);
    else if (Number(i) === 2) this.Z = n(v);
    else fail('IndexOutOfRangeException', 'A point has three numbers: 0, 1 and 2.');
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (op === 'neg') return this.like([-this.X, -this.Y, -this.Z]);
    const [p, q] = [a instanceof Point3d ? a : null, b instanceof Point3d ? b : null];
    if (p && q) {
      const vectors = p instanceof Vector3d && q instanceof Vector3d;
      if (op === '+') return vectors ? vec(add(xyz(p), xyz(q))) : pt(add(xyz(p), xyz(q)));
      if (op === '-') return vectors || !(q instanceof Vector3d) ? vec(sub(xyz(p), xyz(q))) : pt(sub(xyz(p), xyz(q)));
      if (op === '*') return dot(xyz(p), xyz(q));
      return order(op, p.CompareTo(q), 0);
    }
    if (p && typeof b === 'number') return op === '*' ? p.like(scale(xyz(p), b)) : op === '/' ? p.like(scale(xyz(p), 1 / b)) : undefined;
    if (q && typeof a === 'number' && op === '*') return q.like(scale(xyz(q), a));
    return undefined;
  }
  get IsValid(): boolean {
    return [this.X, this.Y, this.Z].every((x) => Number.isFinite(x) && x !== UNSET);
  }
  get MaximumCoordinate(): number {
    return Math.max(Math.abs(this.X), Math.abs(this.Y), Math.abs(this.Z));
  }
  get MinimumCoordinate(): number {
    return Math.min(Math.abs(this.X), Math.abs(this.Y), Math.abs(this.Z));
  }
  DistanceTo(o: unknown): number {
    return dist(xyz(this), xyz(o));
  }
  DistanceToSquared(o: unknown): number {
    const d = sub(xyz(this), xyz(o));
    return dot(d, d);
  }
  Transform(x: unknown): void {
    [this.X, this.Y, this.Z] = applyMatrix(matrix(x), xyz(this));
  }
  Interpolate(a: unknown, b: unknown, t: unknown): void {
    [this.X, this.Y, this.Z] = lerp(xyz(a), xyz(b), n(t));
  }
  EpsilonEquals(o: unknown, e: unknown): boolean {
    return sub(xyz(this), xyz(o)).every((x) => Math.abs(x) <= n(e));
  }
  CompareTo(o: unknown): number {
    const [p, q] = [xyz(this), xyz(o)];
    for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return (p[i] as number) < (q[i] as number) ? -1 : 1;
    return 0;
  }
  override ToString(format?: unknown): string {
    return typeof format === 'string' && format
      ? xyz(this)
          .map((x) => formatNumber(x, format))
          .join(',')
      : three(xyz(this));
  }
}
export class Vector3d extends Point3d {
  override get $n(): string {
    return 'Vector3d';
  }
  protected override like(p: Vec3): Vector3d {
    return new Vector3d(...p);
  }
  get Length(): number {
    return length(xyz(this));
  }
  get SquareLength(): number {
    return dot(xyz(this), xyz(this));
  }
  get IsZero(): boolean {
    return this.X === 0 && this.Y === 0 && this.Z === 0;
  }
  get IsUnitVector(): boolean {
    return Math.abs(this.Length - 1) < 1e-10;
  }
  IsTiny(t: unknown = 1e-12): boolean {
    return [this.X, this.Y, this.Z].every((x) => Math.abs(x) <= n(t));
  }
  Unitize(): boolean {
    const l = this.Length;
    if (l < 1e-300) return false;
    this.X /= l;
    this.Y /= l;
    this.Z /= l;
    return true;
  }
  Reverse(): boolean {
    this.X = 0 - this.X;
    this.Y = 0 - this.Y;
    this.Z = 0 - this.Z;
    return true;
  }
  Rotate(angle: unknown, axis: unknown): boolean {
    [this.X, this.Y, this.Z] = applyMatrix(rotation([0, 0, 0], xyz(axis), n(angle)), xyz(this));
    return true;
  }
  /** A vector is turned and stretched, not moved. */
  override Transform(x: unknown): void {
    const m = matrix(x);
    [this.X, this.Y, this.Z] = sub(applyMatrix(m, xyz(this)), applyMatrix(m, [0, 0, 0]));
  }
  /** Square to a vector, or to the plane three points lie in. */
  PerpendicularTo(o: unknown, b?: unknown, c?: unknown): boolean {
    if (b !== undefined && c !== undefined) {
      const z = unit(cross(sub(xyz(b), xyz(o)), sub(xyz(c), xyz(o))));
      const some = length(z) > 0.5;
      [this.X, this.Y, this.Z] = some ? z : [0, 0, 0];
      return some;
    }
    const v = xyz(o);
    if (length(v) < 1e-300) return false;
    [this.X, this.Y, this.Z] = scale(perpendicular(v), Math.hypot(...[...v].sort((p, q) => Math.abs(q) - Math.abs(p)).slice(0, 2)));
    return true;
  }
  IsParallelTo(o: unknown, tolerance: unknown = Math.PI / 180): number {
    const [a, b] = [xyz(this), xyz(o)];
    const l = length(a) * length(b);
    if (l < 1e-300) return 0;
    const c = dot(a, b) / l;
    return c >= Math.cos(n(tolerance)) ? 1 : c <= -Math.cos(n(tolerance)) ? -1 : 0;
  }
  IsPerpendicularTo(o: unknown, tolerance: unknown = Math.PI / 180): boolean {
    const [a, b] = [xyz(this), xyz(o)];
    const l = length(a) * length(b);
    return l > 1e-300 && Math.abs(dot(a, b) / l) <= Math.sin(n(tolerance));
  }
}
export class Point2d extends Net {
  constructor(
    public X = 0,
    public Y = 0,
    readonly $n = 'Point2d',
  ) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Point2d {
    return new Point2d(this.X, this.Y, this.$n);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Point2d && o.X === this.X && o.Y === this.Y;
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (a instanceof Point2d && b instanceof Point2d) {
      if (op === '+') return new Point2d(a.X + b.X, a.Y + b.Y, a.$n);
      if (op === '-') return new Point2d(a.X - b.X, a.Y - b.Y, 'Vector2d');
    }
    if (a instanceof Point2d && typeof b === 'number') return op === '*' ? new Point2d(a.X * b, a.Y * b, a.$n) : op === '/' ? new Point2d(a.X / b, a.Y / b, a.$n) : undefined;
    return undefined;
  }
  get Length(): number {
    return Math.hypot(this.X, this.Y);
  }
  IsTiny(t: unknown = 1e-12): boolean {
    return Math.abs(this.X) <= n(t) && Math.abs(this.Y) <= n(t);
  }
  DistanceTo(o: unknown): number {
    return Math.hypot((o as Point2d).X - this.X, (o as Point2d).Y - this.Y);
  }
  override ToString(): string {
    return `${numberText(this.X)},${numberText(this.Y)}`;
  }
}
export const pt = (p: Vec3): Point3d => new Point3d(...p);
export const vec = (p: Vec3): Vector3d => new Vector3d(...p);
export const points = (v: unknown): Vec3[] => each(v).map(xyz);

/* ------------------------------------------------------------------ transforms -- */

export class Transform extends Net {
  readonly $n = 'Transform';
  readonly m: number[];
  constructor(m: readonly number[] = IDENTITY) {
    super();
    this.m = [...m];
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Transform {
    return new Transform(this.m);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Transform && o.m.every((x, i) => x === this.m[i]);
  }
  $get(i: unknown, j: unknown): number {
    return this.m[Number(i) * 4 + Number(j)] ?? (fail('IndexOutOfRangeException', 'A Transform has rows 0 to 3 and columns 0 to 3.') as never);
  }
  $set(i: unknown, j: unknown, v: unknown): void {
    this.$get(i, j);
    this.m[Number(i) * 4 + Number(j)] = n(v);
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (op !== '*' || !(a instanceof Transform)) return undefined;
    if (b instanceof Transform) return new Transform(multiply(matrix(a), matrix(b)));
    if (b instanceof Point3d) {
      const c = b.$copy();
      c.Transform(a);
      return c;
    }
    return undefined;
  }
  get IsValid(): boolean {
    return this.m.every(Number.isFinite);
  }
  get IsIdentity(): boolean {
    return this.m.every((x, i) => x === IDENTITY[i]);
  }
  get Determinant(): number {
    const m = this.m as unknown as Matrix;
    return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);
  }
  TryGetInverse(out: { v: unknown }): boolean {
    const i = invert(matrix(this));
    out.v = new Transform(i ?? IDENTITY);
    return i !== null;
  }
  Transpose(): Transform {
    return new Transform(this.m.map((_, i) => this.m[(i % 4) * 4 + Math.floor(i / 4)] as number));
  }
  override ToString(): string {
    return [0, 1, 2, 3]
      .map(
        (r) =>
          `R${r}=(${this.m
            .slice(r * 4, r * 4 + 4)
            .map(numberText)
            .join(',')})`,
      )
      .join(', ');
  }
}
for (let r = 0; r < 4; r++)
  for (let c = 0; c < 4; c++)
    Object.defineProperty(Transform.prototype, `M${r}${c}`, {
      configurable: true,
      get(this: Transform) {
        return this.m[r * 4 + c];
      },
      set(this: Transform, v: unknown) {
        this.m[r * 4 + c] = n(v);
      },
    });
export const matrix = (x: unknown): Matrix => (x instanceof Transform ? (x.m as unknown as Matrix) : (fail('InvalidCastException', `A Transform is needed, not ${said(x)}.`) as never));
/** How much longer things get, on the whole. */
const growth = (m: Matrix): number => Math.cbrt(Math.abs(new Transform(m).Determinant));

/** A table of numbers (Rhino.Geometry.Matrix). */
export class NumberTable extends Net {
  readonly $n = 'Matrix';
  constructor(
    readonly RowCount: number,
    readonly ColumnCount: number,
    public v: number[] = new Array<number>(RowCount * ColumnCount).fill(0),
  ) {
    super();
  }
  private at(i: unknown, j: unknown): number {
    const [r, c] = [Number(i), Number(j)];
    if (!(r >= 0 && r < this.RowCount && c >= 0 && c < this.ColumnCount)) fail('IndexOutOfRangeException', `The matrix has ${this.RowCount} rows and ${this.ColumnCount} columns.`);
    return r * this.ColumnCount + c;
  }
  $get(i: unknown, j: unknown): number {
    return this.v[this.at(i, j)] as number;
  }
  $set(i: unknown, j: unknown, x: unknown): void {
    this.v[this.at(i, j)] = n(x);
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (!(a instanceof NumberTable && b instanceof NumberTable)) return undefined;
    if (op === '+') {
      if (a.RowCount !== b.RowCount || a.ColumnCount !== b.ColumnCount) fail('ArgumentException', 'The two matrices are not of one size.');
      return new NumberTable(
        a.RowCount,
        a.ColumnCount,
        a.v.map((x, i) => x + (b.v[i] as number)),
      );
    }
    if (op !== '*') return undefined;
    if (a.ColumnCount !== b.RowCount) fail('ArgumentException', 'The first matrix must have as many columns as the second has rows.');
    const out = new NumberTable(a.RowCount, b.ColumnCount);
    for (let i = 0; i < a.RowCount; i++)
      for (let j = 0; j < b.ColumnCount; j++) {
        let s = 0;
        for (let k = 0; k < a.ColumnCount; k++) s += a.$get(i, k) * b.$get(k, j);
        out.$set(i, j, s);
      }
    return out;
  }
  get IsSquare(): boolean {
    return this.RowCount === this.ColumnCount;
  }
  Duplicate(): NumberTable {
    return new NumberTable(this.RowCount, this.ColumnCount, [...this.v]);
  }
  Zero(): void {
    this.v.fill(0);
  }
  SetDiagonal(d: unknown): void {
    this.Zero();
    for (let i = 0; i < Math.min(this.RowCount, this.ColumnCount); i++) this.$set(i, i, typeof d === 'number' ? d : each(d)[i]);
  }
  Scale(k: unknown): void {
    this.v = this.v.map((x) => x * n(k));
  }
  SwapRows(a: unknown, b: unknown): void {
    for (let j = 0; j < this.ColumnCount; j++) {
      const t = this.$get(a, j);
      this.$set(a, j, this.$get(b, j));
      this.$set(b, j, t);
    }
  }
  /** Turned upside down in place (Gauss and Jordan); false when it has no inverse. */
  Invert(tolerance: unknown): boolean {
    const k = this.RowCount;
    if (!this.IsSquare) return false;
    const m = Array.from({ length: k }, (_, i) => Array.from({ length: 2 * k }, (_x, j) => (j < k ? this.$get(i, j) : j - k === i ? 1 : 0)));
    for (let c = 0; c < k; c++) {
      let p = c;
      for (let r = c + 1; r < k; r++) if (Math.abs((m[r] as number[])[c] as number) > Math.abs((m[p] as number[])[c] as number)) p = r;
      const pivot = (m[p] as number[])[c] as number;
      if (Math.abs(pivot) <= n(tolerance)) return false;
      [m[c], m[p]] = [m[p] as number[], m[c] as number[]];
      m[c] = (m[c] as number[]).map((x) => x / pivot);
      for (let r = 0; r < k; r++) {
        const f = (m[r] as number[])[c] as number;
        if (r !== c && f !== 0) m[r] = (m[r] as number[]).map((x, j) => x - f * ((m[c] as number[])[j] as number));
      }
    }
    this.v = m.flatMap((r) => r.slice(k));
    return true;
  }
}

/* ------------------------------------------------------------- planes and lines -- */

const WORLD: CorePlane = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
export class Plane extends Net {
  readonly $n = 'Plane';
  o: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
  constructor(p: CorePlane = WORLD) {
    super();
    [this.o, this.x, this.y, this.z] = [p.o, p.x, p.y, p.z];
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Plane {
    return new Plane(this);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Plane && [...o.o, ...o.x, ...o.y].every((k, i) => k === [...this.o, ...this.x, ...this.y][i]);
  }
  get Origin(): Point3d {
    return pt(this.o);
  }
  set Origin(p: unknown) {
    this.o = xyz(p);
  }
  get OriginX(): number {
    return this.o[0];
  }
  get OriginY(): number {
    return this.o[1];
  }
  get OriginZ(): number {
    return this.o[2];
  }
  get XAxis(): Vector3d {
    return vec(this.x);
  }
  set XAxis(v: unknown) {
    this.x = xyz(v);
  }
  get YAxis(): Vector3d {
    return vec(this.y);
  }
  set YAxis(v: unknown) {
    this.y = xyz(v);
  }
  get ZAxis(): Vector3d {
    return vec(this.z);
  }
  set ZAxis(v: unknown) {
    this.z = xyz(v);
  }
  get Normal(): Vector3d {
    return vec(this.z);
  }
  get IsValid(): boolean {
    return Math.abs(dot(this.x, this.y)) < 1e-6 && Math.abs(length(this.x) - 1) < 1e-6 && Math.abs(length(this.y) - 1) < 1e-6;
  }
  PointAt(u: unknown, v: unknown, w: unknown = 0): Point3d {
    return pt(fromPlane(this, [n(u), n(v), n(w)]));
  }
  ClosestPoint(p: unknown): Point3d {
    const q = toPlane(this, xyz(p));
    return pt(fromPlane(this, [q[0], q[1], 0]));
  }
  ClosestParameter(p: unknown, s: { v: unknown }, t: { v: unknown }): boolean {
    [s.v, t.v] = toPlane(this, xyz(p));
    return true;
  }
  RemapToPlaneSpace(p: unknown, out: { v: unknown }): boolean {
    out.v = pt(toPlane(this, xyz(p)));
    return true;
  }
  DistanceTo(p: unknown): number {
    return toPlane(this, xyz(p))[2];
  }
  private put(p: CorePlane): boolean {
    [this.o, this.x, this.y, this.z] = [p.o, p.x, p.y, p.z];
    return true;
  }
  Rotate(angle: unknown, axis: unknown, centre?: unknown): boolean {
    return this.put(transformPlane(this, rotation(centre === undefined ? this.o : xyz(centre), xyz(axis), n(angle))));
  }
  Translate(v: unknown): boolean {
    this.o = add(this.o, xyz(v));
    return true;
  }
  Transform(x: unknown): boolean {
    return this.put(transformPlane(this, matrix(x)));
  }
  Flip(): void {
    [this.x, this.y, this.z] = [this.y, this.x, scale(this.z, -1)];
  }
  Clone(): Plane {
    return new Plane(this);
  }
  GetPlaneEquation(): number[] {
    return [...this.z, -dot(this.z, this.o)];
  }
  override ToString(): string {
    return `Origin=${three(this.o)} XAxis=${three(this.x)}, YAxis=${three(this.y)}, ZAxis=${three(this.z)}`;
  }
}
/** A plane out of what may stand for one: a plane, or a point for the level plane through it. */
export const planeOf = (v: unknown): Plane =>
  v instanceof Plane ? v : v instanceof Point3d ? new Plane(planeFromNormal(xyz(v), [0, 0, 1])) : (fail('InvalidCastException', `A Plane is needed, not ${said(v)}.`) as never);

export class Interval extends Net {
  readonly $n = 'Interval';
  T0: number;
  T1: number;
  constructor(a = 0, b = 0) {
    super();
    this.T0 = a;
    this.T1 = b;
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Interval {
    return new Interval(this.T0, this.T1);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Interval && o.T0 === this.T0 && o.T1 === this.T1;
  }
  $get(i: unknown): number {
    return Number(i) ? this.T1 : this.T0;
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (a instanceof Interval && typeof b === 'number') return op === '+' ? new Interval(a.T0 + b, a.T1 + b) : op === '-' ? new Interval(a.T0 - b, a.T1 - b) : undefined;
    return undefined;
  }
  get Min(): number {
    return Math.min(this.T0, this.T1);
  }
  get Max(): number {
    return Math.max(this.T0, this.T1);
  }
  get Mid(): number {
    return (this.T0 + this.T1) / 2;
  }
  get Length(): number {
    return this.T1 - this.T0;
  }
  get IsIncreasing(): boolean {
    return this.T0 < this.T1;
  }
  get IsDecreasing(): boolean {
    return this.T0 > this.T1;
  }
  get IsSingleton(): boolean {
    return this.T0 === this.T1;
  }
  get IsValid(): boolean {
    return [this.T0, this.T1].every((x) => Number.isFinite(x) && x !== UNSET);
  }
  ParameterAt(t: unknown): number {
    return this.T0 * (1 - n(t)) + this.T1 * n(t);
  }
  NormalizedParameterAt(t: unknown): number {
    return (n(t) - this.T0) / (this.T1 - this.T0);
  }
  IncludesParameter(t: unknown, strict: unknown = false): boolean {
    return strict ? n(t) > this.Min && n(t) < this.Max : n(t) >= this.Min && n(t) <= this.Max;
  }
  IncludesInterval(o: unknown): boolean {
    return this.IncludesParameter((o as Interval).T0) && this.IncludesParameter((o as Interval).T1);
  }
  Swap(): void {
    [this.T0, this.T1] = [this.T1, this.T0];
  }
  MakeIncreasing(): void {
    if (this.T0 > this.T1) this.Swap();
  }
  Reverse(): void {
    [this.T0, this.T1] = [0 - this.T1, 0 - this.T0];
  }
  Grow(t: unknown): void {
    this.MakeIncreasing();
    this.T0 = Math.min(this.T0, n(t));
    this.T1 = Math.max(this.T1, n(t));
  }
  override ToString(): string {
    return `${numberText(this.T0)},${numberText(this.T1)}`;
  }
}
export const interval = (v: unknown): Interval =>
  v instanceof Interval
    ? v
    : v instanceof Tuple
      ? new Interval(Number(v.$a[0]), Number(v.$a[1]))
      : typeof v === 'number'
        ? new Interval(0, v)
        : (fail('InvalidCastException', `An Interval is needed, not ${said(v)}.`) as never);

/** The kinds of object a model holds (Rhino.DocObjects.ObjectType). */
export const OBJECT_TYPE = makeEnum(
  'ObjectType',
  [
    'None',
    'Point',
    'PointSet',
    'Curve',
    'Surface',
    'Brep',
    'Mesh',
    'Light',
    'Annotation',
    'InstanceDefinition',
    'InstanceReference',
    'TextDot',
    'Grip',
    'Detail',
    'Hatch',
    'MorphControl',
    'SubD',
    'BrepLoop',
    'BrepVertex',
    'PolysrfFilter',
    'EdgeFilter',
    'PolyedgeFilter',
    'MeshVertex',
    'MeshEdge',
    'MeshFace',
    'Cage',
    'Phantom',
    'ClipPlane',
    'Extrusion',
    'AnyObject',
  ],
  [
    0, 1, 2, 4, 8, 16, 32, 256, 512, 2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576, 2097152, 4194304, 8388608, 16777216, 33554432, 67108864, 134217728, 268435456, 536870912,
    1073741824, 4294967295,
  ],
);

/** Moves, turns and scalings shared by all that has a shape. */
export abstract class Shape extends Net {
  /** Carried by a matrix, in place. */
  abstract $move(m: Matrix): void;
  /** Points that show how far it reaches. */
  abstract $reach(): Vec3[];
  Transform(x: unknown): boolean {
    this.$move(matrix(x));
    return true;
  }
  Translate(x: unknown, y?: unknown, z?: unknown): boolean {
    this.$move(translation(y === undefined ? xyz(x) : [n(x), n(y), n(z)]));
    return true;
  }
  Rotate(angle: unknown, axis: unknown, centre: unknown = new Point3d()): boolean {
    this.$move(rotation(xyz(centre), xyz(axis), n(angle)));
    return true;
  }
  Scale(k: unknown): boolean {
    this.$move(scaling([0, 0, 0], n(k)));
    return true;
  }
  get IsValid(): boolean {
    return this.$reach().every((p) => p.every((x) => Number.isFinite(x) && x !== UNSET));
  }
  GetBoundingBox(how: unknown = true, whole?: { v: unknown }): BoundingBox {
    if (how instanceof Plane) {
      const b = BoundingBox.of(this.$reach().map((p) => toPlane(how, p)));
      const [lo, hi] = [b.lo, b.hi];
      if (whole) whole.v = new Box(how, new Interval(lo[0], hi[0]), new Interval(lo[1], hi[1]), new Interval(lo[2], hi[2]));
      return b;
    }
    if (how instanceof Transform) return BoundingBox.of(this.$reach().map((p) => applyMatrix(matrix(how), p)));
    return BoundingBox.of(this.$reach());
  }
  Dispose(): void {
    // Nothing is held that must be let go.
  }
  /** Text kept with the shape under keys. */
  $user: Record<string, string> | null = null;
  SetUserString(key: unknown, value: unknown): boolean {
    if (value === null || value === undefined) delete this.$user?.[text(key)];
    else this.$user = { ...this.$user, [text(key)]: text(value) };
    return true;
  }
  GetUserString(key: unknown): string | null {
    return this.$user?.[text(key)] ?? null;
  }
  DeleteUserString(key: unknown): boolean {
    const had = this.$user !== null && text(key) in this.$user;
    if (had) this.SetUserString(key, null);
    return had;
  }
  get UserStringCount(): number {
    return Object.keys(this.$user ?? {}).length;
  }
  /** What kind of thing it is, as the model's objects are told apart. */
  get ObjectType(): NetEnum {
    const n = (this as { $n?: string }).$n ?? '';
    const kind =
      this instanceof Mesh
        ? 'Mesh'
        : this instanceof Brep
          ? 'Brep'
          : this instanceof SubD
            ? 'SubD'
            : this instanceof Surface
              ? 'Surface'
              : this instanceof PointObject
                ? 'Point'
                : n === 'PointCloud'
                  ? 'PointSet'
                  : 'Curve';
    return OBJECT_TYPE.own?.[kind] as NetEnum;
  }
}
/** A shape that is handed over by value. */
/** Whether two hold the same numbers. */
const oneAsOther = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => oneAsOther(x, b[i]));
  if (!(a instanceof Net) || !(b instanceof Net) || a.$n !== b.$n) return false;
  return Object.entries(a).every(([k, x]) => typeof x === 'function' || oneAsOther(x, (b as unknown as Record<string, unknown>)[k]));
};
export abstract class Figure extends Shape {
  override get $v(): boolean {
    return true;
  }
  override $eq(o: unknown): boolean {
    return oneAsOther(this, o);
  }
  get BoundingBox(): BoundingBox {
    return BoundingBox.of(this.$reach());
  }
}

/** A point among the geometry of a model (Rhino.Geometry.Point). */
export class PointObject extends Shape {
  readonly $n = 'Point';
  constructor(public p: Vec3 = [0, 0, 0]) {
    super();
  }
  $move(m: Matrix): void {
    this.p = applyMatrix(m, this.p);
  }
  $reach(): Vec3[] {
    return [this.p];
  }
  get Location(): Point3d {
    return pt(this.p);
  }
  set Location(v: unknown) {
    this.p = xyz(v);
  }
}

export class Line extends Figure {
  readonly $n = 'Line';
  constructor(
    public a: Vec3 = [0, 0, 0],
    public b: Vec3 = [0, 0, 0],
  ) {
    super();
  }
  override $copy(): Line {
    return new Line(this.a, this.b);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Line && [...o.a, ...o.b].every((k, i) => k === [...this.a, ...this.b][i]);
  }
  $move(m: Matrix): void {
    [this.a, this.b] = [applyMatrix(m, this.a), applyMatrix(m, this.b)];
  }
  $reach(): Vec3[] {
    return [this.a, this.b];
  }
  get From(): Point3d {
    return pt(this.a);
  }
  set From(p: unknown) {
    this.a = xyz(p);
  }
  get To(): Point3d {
    return pt(this.b);
  }
  set To(p: unknown) {
    this.b = xyz(p);
  }
  get FromX(): number {
    return this.a[0];
  }
  get FromY(): number {
    return this.a[1];
  }
  get FromZ(): number {
    return this.a[2];
  }
  get ToX(): number {
    return this.b[0];
  }
  get ToY(): number {
    return this.b[1];
  }
  get ToZ(): number {
    return this.b[2];
  }
  get Length(): number {
    return dist(this.a, this.b);
  }
  set Length(l: unknown) {
    this.b = add(this.a, scale(unit(sub(this.b, this.a)), n(l)));
  }
  get Direction(): Vector3d {
    return vec(sub(this.b, this.a));
  }
  get UnitTangent(): Vector3d {
    return vec(this.Length < 1e-300 ? [0, 0, 0] : unit(sub(this.b, this.a)));
  }
  PointAt(t: unknown): Point3d {
    return pt(lerp(this.a, this.b, n(t)));
  }
  PointAtLength(l: unknown): Point3d {
    return pt(add(this.a, scale(unit(sub(this.b, this.a)), n(l))));
  }
  ClosestParameter(p: unknown): number {
    const d = sub(this.b, this.a);
    return dot(sub(xyz(p), this.a), d) / (dot(d, d) || 1);
  }
  ClosestPoint(p: unknown, limit: unknown = true): Point3d {
    const t = this.ClosestParameter(p);
    return this.PointAt(limit ? Math.max(0, Math.min(1, t)) : t);
  }
  DistanceTo(p: unknown, limit: unknown = true): number {
    return this.ClosestPoint(p, limit).DistanceTo(p);
  }
  MinimumDistanceTo(p: unknown): number {
    return p instanceof Line ? closestLines(this, p, true).d : this.DistanceTo(p);
  }
  MaximumDistanceTo(p: unknown): number {
    const q = p instanceof Line ? [p.a, p.b] : [xyz(p)];
    return Math.max(...q.flatMap((k) => [dist(k, this.a), dist(k, this.b)]));
  }
  Extend(before: unknown, after: unknown): boolean {
    const d = unit(sub(this.b, this.a));
    [this.a, this.b] = [sub(this.a, scale(d, n(before))), add(this.b, scale(d, n(after)))];
    return true;
  }
  Flip(): void {
    [this.a, this.b] = [this.b, this.a];
  }
  ToNurbsCurve(): Curve {
    return new Curve(overLength(polyline([this.a, this.b])), 'NurbsCurve');
  }
  TryGetPlane(out: { v: unknown }): boolean {
    const d = sub(this.b, this.a);
    if (length(d) < 1e-300) {
      out.v = new Plane();
      return false;
    }
    // A level or an upright plane when there is one, whatever way the line runs in it.
    const tiny = d.map((x) => Math.abs(x) <= 1e-12) as [boolean, boolean, boolean];
    const [x, y, z]: [Vec3, Vec3, Vec3] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const [u, v] = tiny[2] ? [x, y] : tiny[0] ? [y, z] : tiny[1] ? [z, x] : [d, perpendicular(d)];
    out.v = new Plane(planeFrom(this.a, u, v));
    return true;
  }
  override get IsValid(): boolean {
    return this.Length > 0 && super.IsValid;
  }
  override ToString(): string {
    return `${three(this.a)},${three(this.b)}`;
  }
}
export const lineOf = (v: unknown): Line => {
  if (v instanceof Line) return v;
  if (v instanceof Curve) return new Line(...(curveDomain(v.c).map((u) => curvePoint(v.c, u)) as [Vec3, Vec3]));
  return fail('InvalidCastException', `A Line is needed, not ${said(v)}.`) as never;
};
export function closestLines(p: Line, q: Line, within: boolean): { s: number; t: number; d: number; ok: boolean } {
  const [u, v, w] = [sub(p.b, p.a), sub(q.b, q.a), sub(p.a, q.a)];
  const [a, b, c, d, e] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
  const den = a * c - b * b;
  const hold = (x: number) => (within ? Math.max(0, Math.min(1, x)) : x);
  let s = Math.abs(den) < 1e-14 * a * c ? 0 : hold((b * e - c * d) / den);
  const t = hold((b * s + e) / (c || 1));
  s = hold((b * t - d) / (a || 1));
  return { s, t, d: dist(lerp(p.a, p.b, s), lerp(q.a, q.b, t)), ok: Math.abs(den) >= 1e-14 * a * c };
}

/** A list of points that can be added by their numbers. */
export class PointList extends List {
  constructor(list: readonly Vec3[] = []) {
    super(list.map(pt));
  }
  override get $n(): string {
    return 'Point3dList';
  }
  $p(): Vec3[] {
    return this.$a.map(xyz);
  }
  override Add(x: unknown, y?: unknown, z?: unknown): void {
    this.$a.push(y === undefined ? pt(xyz(x)) : new Point3d(n(x), n(y), n(z)));
  }
  get BoundingBox(): BoundingBox {
    return BoundingBox.of(this.$p());
  }
  Transform(x: unknown): boolean {
    this.$a = this.$p().map((q) => pt(applyMatrix(matrix(x), q)));
    return true;
  }
}
/** Points one after another: a list of points that is a line too. */
export class Polyline extends PointList {
  override get $n(): string {
    return 'Polyline';
  }
  get Length(): number {
    const p = this.$p();
    return p.slice(1).reduce((s, q, i) => s + dist(q, p[i] as Vec3), 0);
  }
  get IsClosed(): boolean {
    return this.$a.length > 2 && dist(xyz(this.$a[0]), xyz(this.$a.at(-1))) === 0;
  }
  get IsValid(): boolean {
    return this.$a.length > 1;
  }
  get SegmentCount(): number {
    return Math.max(0, this.$a.length - 1);
  }
  get First(): unknown {
    return this.$a[0] ?? fail('InvalidOperationException', 'The polyline has no points.');
  }
  get Last(): unknown {
    return this.$a.at(-1) ?? fail('InvalidOperationException', 'The polyline has no points.');
  }
  IsClosedWithinTolerance(t: unknown): boolean {
    return this.$a.length > 2 && dist(xyz(this.$a[0]), xyz(this.$a.at(-1))) <= n(t);
  }
  GetSegments(): unknown[] {
    const p = this.$p();
    return p.slice(1).map((q, i) => new Line(p[i], q));
  }
  SegmentAt(i: unknown): Line {
    return (this.GetSegments()[Number(i)] as Line | undefined) ?? (fail('ArgumentOutOfRangeException', `The polyline has ${this.SegmentCount} segments.`) as never);
  }
  PointAt(t: unknown): Point3d {
    const p = this.$p();
    const i = Math.max(0, Math.min(p.length - 2, Math.floor(n(t))));
    return pt(lerp(p[i] as Vec3, p[i + 1] as Vec3, n(t) - i));
  }
  TangentAt(t: unknown): Vector3d {
    return this.SegmentAt(Math.max(0, Math.min(this.SegmentCount - 1, Math.floor(n(t))))).UnitTangent;
  }
  /** The parameter of the nearest point: whole numbers are its corners. */
  ClosestParameter(q: unknown, from?: unknown, to?: unknown): number {
    let best = { d: Infinity, t: 0 };
    for (const [i, s] of (this.GetSegments() as Line[]).entries()) {
      if (i < Number(from ?? 0) || i > Number(to ?? Infinity)) continue;
      const t = Math.max(0, Math.min(1, s.ClosestParameter(q)));
      const d = dist(lerp(s.a, s.b, t), xyz(q));
      if (d < best.d) best = { d, t: i + t };
    }
    return best.t;
  }
  ClosestPoint(q: unknown): Point3d {
    return this.PointAt(this.ClosestParameter(q));
  }
  CenterPoint(): Point3d {
    const p = this.$p();
    let s: Vec3 = [0, 0, 0];
    let l = 0;
    for (let i = 1; i < p.length; i++) {
      const d = dist(p[i] as Vec3, p[i - 1] as Vec3);
      s = add(s, scale(lerp(p[i] as Vec3, p[i - 1] as Vec3, 0.5), d));
      l += d;
    }
    return l > 0 ? pt(scale(s, 1 / l)) : pt(p[0] ?? [0, 0, 0]);
  }
  ToArray(): unknown[] {
    return this.$a.map(val);
  }
  ToNurbsCurve(): Curve {
    return new Curve(byCorner(this.$p()), 'NurbsCurve');
  }
  ToPolylineCurve(): Curve {
    return new Curve(byCorner(this.$p()), 'PolylineCurve');
  }
  Duplicate(): Polyline {
    return new Polyline(this.$p());
  }
  ReduceSegments(t: unknown): number {
    const was = this.$a.length;
    this.$a = simplifyPolyline(this.$p(), n(t)).map(pt);
    return was - this.$a.length;
  }
  DeleteShortSegments(t: unknown): number {
    const p = this.$p();
    const kept: Vec3[] = [];
    for (const [i, q] of p.entries()) if (i === 0 || i === p.length - 1 || dist(q, kept.at(-1) as Vec3) >= n(t)) kept.push(q);
    if (kept.length > 2 && dist(kept.at(-1) as Vec3, kept.at(-2) as Vec3) < n(t)) kept.splice(-2, 1);
    this.$a = kept.map(pt);
    return p.length - kept.length;
  }
  MergeColinearSegments(angle: unknown, seam?: unknown): number {
    const p = this.$p();
    const turns = (x: Vec3, q: Vec3, y: Vec3): boolean => Math.atan2(length(cross(sub(q, x), sub(y, q))), dot(sub(q, x), sub(y, q))) > n(angle);
    const kept = p.filter((q, i) => i === 0 || i === p.length - 1 || turns(p[i - 1] as Vec3, q, p[i + 1] as Vec3));
    // Where a closed one begins and ends in the middle of a straight side, it begins at the next corner instead.
    if (seam === true && this.IsClosed && kept.length > 3 && !turns(kept.at(-2) as Vec3, kept[0] as Vec3, kept[1] as Vec3)) {
      kept.splice(-1, 1);
      kept.splice(0, 1);
      kept.push(kept[0] as Vec3);
    }
    this.$a = kept.map(pt);
    return p.length - kept.length;
  }
  /** Each corner drawn towards the middle of its neighbours. */
  Smooth(k: unknown): boolean {
    const p = this.$p();
    const closed = this.IsClosed;
    const last = p.length - 1;
    const out = p.map((q, i) => {
      if (!closed && (i === 0 || i === last)) return q;
      const [a, b] = [p[i === 0 ? last - 1 : i - 1] as Vec3, p[i === last ? 1 : i + 1] as Vec3];
      // (By half of what is told, as Rhino has it.)
      return lerp(q, lerp(a, b, 0.5), n(k) / 2);
    });
    this.$a = out.map(pt);
    return true;
  }
}

export class BoundingBox extends Figure {
  readonly $n = 'BoundingBox';
  constructor(
    public lo: Vec3 = [0, 0, 0],
    public hi: Vec3 = [0, 0, 0],
  ) {
    super();
  }
  static of(p: readonly Vec3[]): BoundingBox {
    if (!p.length) return new BoundingBox([1, 0, 0], [-1, 0, 0]);
    const [lo, hi] = [[...(p[0] as Vec3)], [...(p[0] as Vec3)]];
    for (const q of p)
      for (let k = 0; k < 3; k++) {
        if ((q[k] as number) < (lo[k] as number)) lo[k] = q[k] as number;
        if ((q[k] as number) > (hi[k] as number)) hi[k] = q[k] as number;
      }
    return new BoundingBox(lo as unknown as Vec3, hi as unknown as Vec3);
  }
  override $copy(): BoundingBox {
    return new BoundingBox(this.lo, this.hi);
  }
  $move(m: Matrix): void {
    const b = BoundingBox.of(this.$reach().map((p) => applyMatrix(m, p)));
    [this.lo, this.hi] = [b.lo, b.hi];
  }
  $reach(): Vec3[] {
    const [a, b] = [this.lo, this.hi];
    return [a, [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]], b, [a[0], b[1], b[2]]];
  }
  $box(): Box {
    return new Box(new Plane(), ...(this.lo.map((x, i) => new Interval(x, this.hi[i])) as [Interval, Interval, Interval]));
  }
  get Min(): Point3d {
    return pt(this.lo);
  }
  set Min(p: unknown) {
    this.lo = xyz(p);
  }
  get Max(): Point3d {
    return pt(this.hi);
  }
  set Max(p: unknown) {
    this.hi = xyz(p);
  }
  get Center(): Point3d {
    return pt(lerp(this.lo, this.hi, 0.5));
  }
  get Diagonal(): Vector3d {
    return vec(sub(this.hi, this.lo));
  }
  get Area(): number {
    const d = sub(this.hi, this.lo);
    return 2 * (d[0] * d[1] + d[1] * d[2] + d[0] * d[2]);
  }
  get Volume(): number {
    const d = sub(this.hi, this.lo);
    return d[0] * d[1] * d[2];
  }
  override get IsValid(): boolean {
    return this.lo.every((x, i) => x <= (this.hi[i] as number));
  }
  Contains(o: unknown, strict: unknown = false): boolean {
    const inside = (p: Vec3) => p.every((x, i) => (strict ? x > (this.lo[i] as number) && x < (this.hi[i] as number) : x >= (this.lo[i] as number) && x <= (this.hi[i] as number)));
    return o instanceof BoundingBox ? inside(o.lo) && inside(o.hi) : inside(xyz(o));
  }
  Union(o: unknown): void {
    const more = o instanceof BoundingBox ? (o.IsValid ? [o.lo, o.hi] : []) : [xyz(o)];
    const b = BoundingBox.of([...(this.IsValid ? [this.lo, this.hi] : []), ...more]);
    [this.lo, this.hi] = [b.lo, b.hi];
  }
  Inflate(x: unknown, y: unknown = x, z: unknown = x): void {
    const d: Vec3 = [n(x), n(y), n(z)];
    [this.lo, this.hi] = [sub(this.lo, d), add(this.hi, d)];
  }
  PointAt(x: unknown, y: unknown, z: unknown): Point3d {
    return pt([n(x), n(y), n(z)].map((t, i) => (this.lo[i] as number) * (1 - t) + (this.hi[i] as number) * t) as unknown as Vec3);
  }
  ClosestPoint(p: unknown): Point3d {
    return pt(xyz(p).map((x, i) => Math.max(this.lo[i] as number, Math.min(this.hi[i] as number, x))) as unknown as Vec3);
  }
  GetCorners(): unknown[] {
    return this.$reach().map(pt);
  }
  GetEdges(): unknown[] {
    const c = this.$reach();
    return BOX_EDGES.map(([i, j]) => new Line(c[i], c[j]));
  }
  ToBrep(): Brep {
    return this.$box().ToBrep();
  }
  override ToString(): string {
    return `${three(this.lo)} - ${three(this.hi)}`;
  }
}
const BOX_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];
export class Box extends Figure {
  readonly $n = 'Box';
  Plane: Plane;
  X: Interval;
  Y: Interval;
  Z: Interval;
  constructor(p = new Plane(), x = new Interval(), y = new Interval(), z = new Interval()) {
    super();
    [this.Plane, this.X, this.Y, this.Z] = [p.$copy(), x.$copy(), y.$copy(), z.$copy()];
  }
  override $copy(): Box {
    return new Box(this.Plane, this.X, this.Y, this.Z);
  }
  $value(): Extract<Value, { t: 'box' }> {
    const d = (i: Interval) => ({ a: i.T0, b: i.T1 });
    return { t: 'box', plane: planeValue(this.Plane), x: d(this.X), y: d(this.Y), z: d(this.Z) };
  }
  $move(m: Matrix): void {
    const k = growth(m);
    this.Plane = new Plane(transformPlane(this.Plane, m));
    for (const i of [this.X, this.Y, this.Z]) [i.T0, i.T1] = [i.T0 * k, i.T1 * k];
  }
  $reach(): Vec3[] {
    return boxCorners(this.$value()).map((p) => [...p] as Vec3);
  }
  get Volume(): number {
    return Math.abs(this.X.Length * this.Y.Length * this.Z.Length);
  }
  get Area(): number {
    const [a, b, c] = [this.X, this.Y, this.Z].map((i) => Math.abs(i.Length)) as [number, number, number];
    return 2 * (a * b + b * c + a * c);
  }
  get Center(): Point3d {
    return this.Plane.PointAt(this.X.Mid, this.Y.Mid, this.Z.Mid);
  }
  PointAt(x: unknown, y: unknown, z: unknown): Point3d {
    return this.Plane.PointAt(this.X.ParameterAt(x), this.Y.ParameterAt(y), this.Z.ParameterAt(z));
  }
  ClosestPoint(p: unknown): Point3d {
    const q = toPlane(this.Plane, xyz(p));
    const hold = (x: number, i: Interval) => Math.max(i.Min, Math.min(i.Max, x));
    return this.Plane.PointAt(hold(q[0], this.X), hold(q[1], this.Y), hold(q[2], this.Z));
  }
  GetCorners(): unknown[] {
    return this.$reach().map(pt);
  }
  Contains(p: unknown): boolean {
    const q = toPlane(this.Plane, xyz(p));
    return this.X.IncludesParameter(q[0]) && this.Y.IncludesParameter(q[1]) && this.Z.IncludesParameter(q[2]);
  }
  Inflate(x: unknown, y: unknown = x, z: unknown = x): void {
    for (const [i, d] of [[this.X, n(x)] as const, [this.Y, n(y)] as const, [this.Z, n(z)] as const]) [i.T0, i.T1] = [i.T0 - d, i.T1 + d];
  }
  ToBrep(): Brep {
    const v = this.$value();
    const m = now();
    return new Brep(m.later(async () => (await solidOf(v, m.ctx)) as Extract<Value, { t: 'brep' }>).b);
  }
}

/* ------------------------------------------------------------- round and square -- */

export const TAU = 2 * Math.PI;
/** Shapes that stand on a plane and have a curve. */
/** The range Rhino gives a curve that is one line or one arc: from nought to its length. */
export const overLength = (c: CoreCurve): CoreCurve => reparam(c, 0, curveLength(c) || 1);
/** A curve through corners, each at a whole number. */
export const byCorner = (p: readonly Vec3[]): CoreCurve => reparam(polyline(p), 0, Math.max(1, p.length - 1));
/**
 * A round surface as Rhino has it: first round the axis, then along.  (Turning a profile gives it
 * the other way about, and over nought to one.)
 */
export const roundFirst = (s: CoreSurface, along: readonly [number, number]): CoreSurface => {
  const t = transposeSurface(s);
  const over = (k: readonly number[], [a, b]: readonly [number, number]): number[] => {
    const [lo, hi] = [k[0] as number, k.at(-1) as number];
    return k.map((x) => a + ((x - lo) / (hi - lo || 1)) * (b - a));
  };
  return { ...t, knotsU: over(t.knotsU, [0, TAU]), knotsV: over(t.knotsV, along) };
};
export abstract class Drawn extends Figure {
  abstract $curve(): CoreCurve;
  /** Over what range Rhino's own curve of it runs. */
  $range(): readonly [number, number] {
    return [0, TAU];
  }
  $reach(): Vec3[] {
    return reachOf(this.$curve());
  }
  ToNurbsCurve(): Curve {
    return new Curve(reparam(this.$curve(), ...this.$range()), 'NurbsCurve');
  }
}
export class Circle extends Drawn {
  readonly $n = 'Circle';
  Plane: Plane;
  Radius: number;
  constructor(p = new Plane(), r = 1) {
    super();
    this.Plane = p.$copy();
    this.Radius = r;
  }
  override $copy(): Circle {
    return new Circle(this.Plane, this.Radius);
  }
  $curve(): CoreCurve {
    return circleIn(this.Plane, this.Radius);
  }
  $move(m: Matrix): void {
    this.Radius *= growth(m);
    this.Plane = new Plane(transformPlane(this.Plane, m));
  }
  get Center(): Point3d {
    return this.Plane.Origin;
  }
  set Center(p: unknown) {
    this.Plane.o = xyz(p);
  }
  get Normal(): Vector3d {
    return this.Plane.Normal;
  }
  get Diameter(): number {
    return this.Radius * 2;
  }
  set Diameter(d: unknown) {
    this.Radius = n(d) / 2;
  }
  get Circumference(): number {
    return TAU * this.Radius;
  }
  set Circumference(d: unknown) {
    this.Radius = n(d) / TAU;
  }
  PointAt(t: unknown): Point3d {
    return this.Plane.PointAt(this.Radius * Math.cos(n(t)), this.Radius * Math.sin(n(t)));
  }
  TangentAt(t: unknown): Vector3d {
    return vec(add(scale(this.Plane.x, -Math.sin(n(t))), scale(this.Plane.y, Math.cos(n(t)))));
  }
  ClosestParameter(p: unknown, out: { v: unknown }): boolean {
    const q = toPlane(this.Plane, xyz(p));
    out.v = (Math.atan2(q[1], q[0]) + TAU) % TAU;
    return true;
  }
  ClosestPoint(p: unknown): Point3d {
    const q = toPlane(this.Plane, xyz(p));
    return this.PointAt(Math.atan2(q[1], q[0]));
  }
  Reverse(): void {
    const p = this.Plane;
    this.Plane = new Plane({ o: p.o, x: p.x, y: scale(p.y, -1), z: scale(p.z, -1) });
  }
}
export class Arc extends Drawn {
  readonly $n = 'Arc';
  Plane: Plane;
  Radius: number;
  a0: number;
  a1: number;
  constructor(p = new Plane(), r = 1, a0 = 0, a1 = TAU) {
    super();
    this.Plane = p.$copy();
    [this.Radius, this.a0, this.a1] = [r, a0, a1];
  }
  override $copy(): Arc {
    return new Arc(this.Plane, this.Radius, this.a0, this.a1);
  }
  $curve(): CoreCurve {
    return arcIn(this.Plane, this.Radius, this.a0, this.a1);
  }
  $move(m: Matrix): void {
    this.Radius *= growth(m);
    this.Plane = new Plane(transformPlane(this.Plane, m));
  }
  /** (Round all the way it is a circle.) */
  override $range(): readonly [number, number] {
    return Math.abs(this.a1 - this.a0 - TAU) < 1e-9 ? [0, TAU] : [this.a0, this.a1];
  }
  get Center(): Point3d {
    return this.Plane.Origin;
  }
  get Angle(): number {
    return this.a1 - this.a0;
  }
  set Angle(a: unknown) {
    this.a1 = this.a0 + n(a);
  }
  get AngleDegrees(): number {
    return (this.Angle * 180) / Math.PI;
  }
  get StartAngle(): number {
    return this.a0;
  }
  set StartAngle(a: unknown) {
    this.a0 = n(a);
  }
  get EndAngle(): number {
    return this.a1;
  }
  set EndAngle(a: unknown) {
    this.a1 = n(a);
  }
  get AngleDomain(): Interval {
    return new Interval(this.a0, this.a1);
  }
  get Length(): number {
    return Math.abs(this.Angle) * this.Radius;
  }
  get IsCircle(): boolean {
    return Math.abs(this.Angle) >= TAU - 1e-12;
  }
  get StartPoint(): Point3d {
    return this.PointAt(this.a0);
  }
  get MidPoint(): Point3d {
    return this.PointAt((this.a0 + this.a1) / 2);
  }
  get EndPoint(): Point3d {
    return this.PointAt(this.a1);
  }
  PointAt(t: unknown): Point3d {
    return this.Plane.PointAt(this.Radius * Math.cos(n(t)), this.Radius * Math.sin(n(t)));
  }
  TangentAt(t: unknown): Vector3d {
    return vec(add(scale(this.Plane.x, -Math.sin(n(t))), scale(this.Plane.y, Math.cos(n(t)))));
  }
  ClosestPoint(p: unknown): Point3d {
    return this.PointAt((this as unknown as { ClosestParameter(p: unknown): number }).ClosestParameter(p));
  }
}
export class Ellipse extends Drawn {
  readonly $n = 'Ellipse';
  Plane: Plane;
  Radius1: number;
  Radius2: number;
  constructor(p = new Plane(), a = 1, b = 1) {
    super();
    this.Plane = p.$copy();
    [this.Radius1, this.Radius2] = [a, b];
  }
  override $copy(): Ellipse {
    return new Ellipse(this.Plane, this.Radius1, this.Radius2);
  }
  $curve(): CoreCurve {
    return ellipse(this.Plane, this.Radius1, this.Radius2);
  }
  $move(m: Matrix): void {
    const k = growth(m);
    [this.Radius1, this.Radius2] = [this.Radius1 * k, this.Radius2 * k];
    this.Plane = new Plane(transformPlane(this.Plane, m));
  }
}
export class Rectangle3d extends Drawn {
  readonly $n = 'Rectangle3d';
  Plane: Plane;
  X: Interval;
  Y: Interval;
  constructor(p = new Plane(), x = new Interval(0, 1), y = new Interval(0, 1)) {
    super();
    [this.Plane, this.X, this.Y] = [p.$copy(), x.$copy(), y.$copy()];
  }
  override $copy(): Rectangle3d {
    return new Rectangle3d(this.Plane, this.X, this.Y);
  }
  override $range(): readonly [number, number] {
    return [0, 4];
  }
  $corners(): Vec3[] {
    const [x, y] = [this.X, this.Y];
    return (
      [
        [x.T0, y.T0],
        [x.T1, y.T0],
        [x.T1, y.T1],
        [x.T0, y.T1],
      ] as const
    ).map(([u, v]) => fromPlane(this.Plane, [u, v, 0]));
  }
  $curve(): CoreCurve {
    const c = this.$corners();
    return polyline([...c, c[0] as Vec3]);
  }
  $move(m: Matrix): void {
    const k = growth(m);
    this.Plane = new Plane(transformPlane(this.Plane, m));
    for (const i of [this.X, this.Y]) [i.T0, i.T1] = [i.T0 * k, i.T1 * k];
  }
  get Width(): number {
    return Math.abs(this.X.Length);
  }
  get Height(): number {
    return Math.abs(this.Y.Length);
  }
  get Area(): number {
    return this.Width * this.Height;
  }
  get Circumference(): number {
    return 2 * (this.Width + this.Height);
  }
  get Center(): Point3d {
    return this.Plane.PointAt(this.X.Mid, this.Y.Mid);
  }
  Corner(i: unknown): Point3d {
    return pt(this.$corners()[Number(i)] ?? (fail('ArgumentOutOfRangeException', 'A rectangle has corners 0 to 3.') as never));
  }
  PointAt(x: unknown, y?: unknown): Point3d {
    if (y !== undefined) return this.Plane.PointAt(this.X.ParameterAt(x), this.Y.ParameterAt(y));
    // By one number it runs round: 0 to 1 the first side, 1 to 2 the second.
    return this.ToPolyline().PointAt(x);
  }
  ClosestPoint(p: unknown): Point3d {
    return this.ToPolyline().ClosestPoint(p);
  }
  Contains(p: unknown): NetEnum {
    return this.ToNurbsCurve().Contains(p);
  }
  ToPolyline(): Polyline {
    const c = this.$corners();
    return new Polyline([...c, c[0] as Vec3]);
  }
}
export class Sphere extends Figure {
  readonly $n = 'Sphere';
  Plane: Plane;
  Radius: number;
  constructor(p = new Plane(), r = 1) {
    super();
    this.Plane = p.$copy();
    this.Radius = r;
  }
  override $copy(): Sphere {
    return new Sphere(this.Plane, this.Radius);
  }
  $move(m: Matrix): void {
    this.Radius *= growth(m);
    this.Plane = new Plane(transformPlane(this.Plane, m));
  }
  $reach(): Vec3[] {
    const [c, r]: [Vec3, Vec3] = [this.Plane.o, [this.Radius, this.Radius, this.Radius]];
    return [sub(c, r), add(c, r)];
  }
  get Center(): Point3d {
    return this.Plane.Origin;
  }
  set Center(p: unknown) {
    this.Plane.o = xyz(p);
  }
  get Diameter(): number {
    return this.Radius * 2;
  }
  PointAt(lon: unknown, lat: unknown): Point3d {
    const [a, b, r] = [n(lon), n(lat), this.Radius];
    return this.Plane.PointAt(r * Math.cos(b) * Math.cos(a), r * Math.cos(b) * Math.sin(a), r * Math.sin(b));
  }
  ClosestPoint(p: unknown): Point3d {
    // (From the middle every place is as near: it stays where it is.)
    const d = sub(xyz(p), this.Plane.o);
    return pt(length(d) < 1e-300 ? this.Plane.o : add(this.Plane.o, scale(unit(d), this.Radius)));
  }
  ToBrep(): Brep {
    return new Brep(run<OcShape>('sphere', { center: this.Plane.o, radius: this.Radius }));
  }
  ToNurbsSurface(): Surface {
    const p = this.Plane;
    return new Surface(roundFirst(revolve(arcIn({ o: p.o, x: p.x, y: p.z, z: scale(p.y, -1) }, this.Radius, -Math.PI / 2, Math.PI / 2), p.o, p.z), [-Math.PI / 2, Math.PI / 2]));
  }
}
export class Cylinder extends Figure {
  readonly $n = 'Cylinder';
  base: Circle;
  constructor(
    base = new Circle(),
    public h0 = 0,
    public h1 = 1,
  ) {
    super();
    this.base = base.$copy();
  }
  override $copy(): Cylinder {
    return new Cylinder(this.base, this.h0, this.h1);
  }
  $move(m: Matrix): void {
    const k = growth(m);
    this.base.$move(m);
    [this.h0, this.h1] = [this.h0 * k, this.h1 * k];
  }
  $reach(): Vec3[] {
    return [this.h0, this.h1].flatMap((h) => this.base.$reach().map((p) => add(p, scale(this.base.Plane.z, h))));
  }
  get Radius(): number {
    return this.base.Radius;
  }
  get TotalHeight(): number {
    return Math.abs(this.h1 - this.h0);
  }
  get Axis(): Vector3d {
    return this.base.Plane.Normal;
  }
  get Center(): Point3d {
    return this.base.Center;
  }
  ToBrep(bottom: unknown = true, top: unknown = true): Brep {
    const z = this.base.Plane.z;
    if (bottom && top) return new Brep(run<OcShape>('cylinder', { base: add(this.base.Plane.o, scale(z, Math.min(this.h0, this.h1))), axis: z, radius: this.Radius, height: this.TotalHeight }));
    if (!bottom && !top) return this.ToNurbsSurface().ToBrep();
    const lid = transformCurve(this.base.$curve(), translation(scale(z, bottom ? this.h0 : this.h1)));
    return joinBreps([this.ToNurbsSurface().ToBrep(), ...planar(new Curve(lid))])[0] as Brep;
  }
  ToNurbsSurface(): Surface {
    const at = (h: number) => transformCurve(this.base.$curve(), translation(scale(this.base.Plane.z, h)));
    const [lo, hi] = this.h0 <= this.h1 ? [this.h0, this.h1] : [this.h1, this.h0];
    const s = ruled(at(lo), at(hi));
    // (A strip between two curves runs along them first already.)
    return new Surface(roundFirst(transposeSurface(s), [lo, hi]));
  }
}
export class Cone extends Figure {
  readonly $n = 'Cone';
  Plane: Plane;
  Height: number;
  Radius: number;
  constructor(p = new Plane(), h = 1, r = 1) {
    super();
    this.Plane = p.$copy();
    [this.Height, this.Radius] = [h, r];
  }
  override $copy(): Cone {
    return new Cone(this.Plane, this.Height, this.Radius);
  }
  $move(m: Matrix): void {
    const k = growth(m);
    [this.Height, this.Radius] = [this.Height * k, this.Radius * k];
    this.Plane = new Plane(transformPlane(this.Plane, m));
  }
  /** The tip stands at the plane's origin, the foot at the height. */
  get ApexPoint(): Point3d {
    return this.Plane.Origin;
  }
  get BasePoint(): Point3d {
    return this.Plane.PointAt(0, 0, this.Height);
  }
  $reach(): Vec3[] {
    return [this.Plane.o, ...reachOf(circleIn(movePlane(this.Plane, xyz(this.BasePoint)), this.Radius))];
  }
  ToBrep(cap: unknown = true): Brep {
    if (!cap) return this.ToNurbsSurface().ToBrep();
    return new Brep(run<OcShape>('cone', { base: xyz(this.BasePoint), axis: scale(this.Plane.z, this.Height < 0 ? 1 : -1), radius: this.Radius, height: Math.abs(this.Height) }));
  }
  ToNurbsSurface(): Surface {
    // From the tip to the foot, or the other way when it stands below: the smaller height first.
    const ends = [this.Plane.o, xyz(this.Plane.PointAt(this.Radius, 0, this.Height))];
    const up = this.Height >= 0;
    return new Surface(roundFirst(revolve(polyline(up ? ends : ends.reverse()), this.Plane.o, this.Plane.z), up ? [0, this.Height] : [this.Height, 0]));
  }
}
export class Torus extends Figure {
  readonly $n = 'Torus';
  Plane: Plane;
  MajorRadius: number;
  MinorRadius: number;
  constructor(p = new Plane(), a = 2, b = 1) {
    super();
    this.Plane = p.$copy();
    [this.MajorRadius, this.MinorRadius] = [a, b];
  }
  override $copy(): Torus {
    return new Torus(this.Plane, this.MajorRadius, this.MinorRadius);
  }
  $move(m: Matrix): void {
    const k = growth(m);
    [this.MajorRadius, this.MinorRadius] = [this.MajorRadius * k, this.MinorRadius * k];
    this.Plane = new Plane(transformPlane(this.Plane, m));
  }
  $reach(): Vec3[] {
    return [-this.MinorRadius, this.MinorRadius].flatMap((h) => reachOf(circleIn(movePlane(this.Plane, xyz(this.Plane.PointAt(0, 0, h))), this.MajorRadius + this.MinorRadius)));
  }
  ToNurbsSurface(): Surface {
    const p = this.Plane;
    const s = new Surface(roundFirst(revolve(circleIn({ o: xyz(p.PointAt(this.MajorRadius, 0)), x: p.x, y: p.z, z: scale(p.y, -1) }, this.MinorRadius), p.o, p.z), [0, TAU * this.MinorRadius]));
    // (It runs over the lengths round it both ways.)
    s.SetDomain(0, new Interval(0, TAU * this.MajorRadius));
    return s;
  }
  ToBrep(): Brep {
    return brepFrom(component('b.torus', planeValue(this.Plane), this.MajorRadius, this.MinorRadius)[0]);
  }
}

/* ---------------------------------------------------------------------- curves -- */

export const reachOf = (c: CoreCurve): Vec3[] => (c.degree === 1 ? c.points.map((p) => [...p] as Vec3) : samples(c, 16).map((s) => s.p));
export const INSIDE = makeEnum('PointContainment', ['Unset', 'Inside', 'Outside', 'Coincident']);
export const TURNS = makeEnum('CurveOrientation', ['Clockwise', 'Undefined', 'CounterClockwise'], [-1, 0, 1]);
export const enumValue = (h: HostType, name: string): NetEnum => h.own?.[name] as NetEnum;

export class ControlPoint extends Net {
  readonly $n = 'ControlPoint';
  constructor(
    public p: Vec3,
    public Weight = 1,
  ) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): ControlPoint {
    return new ControlPoint(this.p, this.Weight);
  }
  get Location(): Point3d {
    return pt(this.p);
  }
  set Location(v: unknown) {
    this.p = xyz(v);
  }
  /** (X, Y and Z are those of the four numbers openNURBS keeps: the place times its weight.) */
  get X(): number {
    return this.p[0] * this.Weight;
  }
  set X(x: unknown) {
    this.p = [n(x) / this.Weight, this.p[1], this.p[2]];
  }
  get Y(): number {
    return this.p[1] * this.Weight;
  }
  set Y(y: unknown) {
    this.p = [this.p[0], n(y) / this.Weight, this.p[2]];
  }
  get Z(): number {
    return this.p[2] * this.Weight;
  }
  set Z(z: unknown) {
    this.p = [this.p[0], this.p[1], n(z) / this.Weight];
  }
  override ToString(): string {
    return `${three(this.p)},${numberText(this.Weight)}`;
  }
}
/** The control points of a curve, as something to read and set. */
export class CurvePoints extends Net {
  readonly $n = 'NurbsCurvePointList';
  constructor(readonly c: Curve) {
    super();
  }
  get Count(): number {
    return this.c.c.points.length;
  }
  $each(): unknown[] {
    return this.c.c.points.map((p, i) => new ControlPoint([...p] as Vec3, this.c.c.weights[i]));
  }
  private place(i: unknown): number {
    const k = Number(i);
    return k >= 0 && k < this.Count ? k : (fail('ArgumentOutOfRangeException', `The curve has ${this.Count} control points.`) as never);
  }
  $get(i: unknown): unknown {
    return this.$each()[this.place(i)];
  }
  $set(i: unknown, v: unknown): void {
    this.SetPoint(i, v);
  }
  SetPoint(i: unknown, x: unknown, y?: unknown, z?: unknown, w?: unknown): boolean {
    const k = this.place(i);
    const four = x as { $n?: string; X: number; Y: number; Z: number; W: number } | null;
    if (four?.$n === 'Point4d') return this.SetPoint(i, new ControlPoint([four.X / (four.W || 1), four.Y / (four.W || 1), four.Z / (four.W || 1)], four.W));
    // Four numbers are the place times its weight, and the weight; a place alone weighs one.
    const by = w === undefined ? 1 : 1 / n(w);
    const p = x instanceof ControlPoint ? x.p : y === undefined || z === undefined ? xyz(x) : ([n(x) * by, n(y) * by, n(z) * by] as Vec3);
    const weight = x instanceof ControlPoint ? x.Weight : z === undefined && y !== undefined ? n(y) : w === undefined ? 1 : n(w);
    this.c.c = { ...this.c.c, points: this.c.c.points.map((q, j) => (j === k ? p : q)), weights: this.c.c.weights.map((q, j) => (j === k && weight !== undefined ? weight : q)) };
    return true;
  }
  SetWeight(i: unknown, w: unknown): boolean {
    const k = this.place(i);
    // Of the four numbers it is kept as only the last: the place goes with it.
    const was = this.c.c.weights[k] as number;
    this.c.c = { ...this.c.c, points: this.c.c.points.map((p, j) => (j === k ? scale(p, was / n(w)) : p)), weights: this.c.c.weights.map((q, j) => (j === k ? n(w) : q)) };
    return true;
  }
  ControlPolygon(): Polyline {
    return new Polyline(this.c.c.points);
  }
}
/** The knots of a curve as Rhino counts them: without the first and the last. */
export class Knots extends Net {
  readonly $n = 'NurbsCurveKnotList';
  constructor(readonly c: Curve) {
    super();
  }
  get Count(): number {
    return this.c.c.knots.length - 2;
  }
  $each(): unknown[] {
    return this.c.c.knots.slice(1, -1);
  }
  $get(i: unknown): unknown {
    return this.$each()[Number(i)] ?? fail('ArgumentOutOfRangeException', `The curve has ${this.Count} knots.`);
  }
  $set(i: unknown, v: unknown): void {
    this.$get(i);
    const k = [...this.c.c.knots];
    k[Number(i) + 1] = n(v);
    // The two Rhino leaves out go with their neighbours.
    [k[0], k[k.length - 1]] = [k[1] as number, k[k.length - 2] as number];
    this.c.c = { ...this.c.c, knots: k };
  }
  CreateUniformKnots(step: unknown): boolean {
    const { degree, points: p } = this.c.c;
    const spans = p.length - degree;
    this.c.c = { ...this.c.c, knots: Array.from({ length: p.length + degree + 1 }, (_, i) => Math.max(0, Math.min(spans, i - degree)) * n(step)) };
    return true;
  }
  InsertKnot(u: unknown, times: unknown = 1): boolean {
    const [a, b] = curveDomain(this.c.c);
    if (n(u) <= a || n(u) >= b) return false;
    this.c.$insert(n(u), Number(times));
    return true;
  }
}
/** Which of Rhino's kinds of curve one is, by its shape: straight, of straight sides, round, joined of several, or free. */
function sortOf(c: CoreCurve): string {
  const had = SORTS.get(c);
  if (had) return had;
  const uneven = c.weights.some((w) => w !== c.weights[0]);
  const sort = c.degree === 1 ? (c.points.length === 2 ? 'LineCurve' : 'PolylineCurve') : uneven && circleOf(c) ? 'ArcCurve' : kinks(c).length || jumps(c) ? 'PolyCurve' : 'NurbsCurve';
  SORTS.set(c, sort);
  return sort;
}
/** Whether pieces meet in it that run on into one another but bend differently, as a line and the arc after it. */
function jumps(c: CoreCurve): boolean {
  const [a, b] = curveDomain(c);
  const e = (b - a) * 1e-7;
  return [...new Set(c.knots)].some((k) => {
    if (k <= a + 1e-12 || k >= b - 1e-12 || c.knots.filter((x) => Math.abs(x - k) < 1e-12).length < c.degree) return false;
    const [p, q] = [curvature(c, k - e), curvature(c, k + e)];
    return length(sub(p, q)) > 1e-3 * Math.max(length(p), length(q), 1e-9);
  });
}
const SORTS = new WeakMap<CoreCurve, string>();
/** The arc a curve was made from: its plane and its angles, which the curve by itself does not tell. */
export const DRAWN = new WeakMap<CoreCurve, Arc>();
/** The nearest place of a shape to a point: for a curve, a point, or whatever answers to ClosestPoint. */
function nearestOn(x: unknown): (p: Vec3) => Vec3 | null {
  if (x instanceof PointObject) return () => xyz(x.Location);
  if (x instanceof Point3d) return () => xyz(x);
  if (x instanceof Curve || x instanceof Drawn || x instanceof Line || x instanceof Polyline) {
    const c = curveOf(x);
    return (p) => curvePoint(c, closestParam(c, p));
  }
  if (x instanceof Surface)
    return (p) => {
      const [u, v] = surfaceClosest(x.s, p);
      return surfacePoint(x.s, u, v);
    };
  const own = (x as { ClosestPoint?: (p: unknown) => unknown } | null)?.ClosestPoint;
  if (typeof own !== 'function') return () => null;
  return (p) => {
    const q = own.call(x, pt(p));
    return q instanceof Point3d ? xyz(q) : null;
  };
}
export class Curve extends Shape {
  constructor(
    public c: CoreCurve,
    private readonly kind: string | null = null,
  ) {
    super();
  }
  get $n(): string {
    return this.kind ?? sortOf(this.c);
  }
  $move(m: Matrix): void {
    const own = DRAWN.get(this.c);
    this.c = transformCurve(this.c, m);
    if (!own || !circleOf(this.c)) return;
    const arc = own.$copy();
    arc.$move(m);
    DRAWN.set(this.c, arc);
  }
  /**
   * Rhino lets the parameter of an arc run evenly with its angle.  The curve it is kept as here runs
   * a little faster in the middle of each piece than at its ends: from one to the other, and back.
   */
  $in(t: number): number {
    return this.$n === 'ArcCurve' ? evenly(this.c, t, true) : t;
  }
  $out(u: number): number {
    return this.$n === 'ArcCurve' ? evenly(this.c, u, false) : u;
  }
  /** A part of it, over the same stretch of its parameter. */
  $part(t0: number, t1: number): Curve {
    const c = subCurve(this.c, this.$in(t0), this.$in(t1));
    if (this.$n !== 'ArcCurve') return new Curve(c, this.kind === 'NurbsCurve' ? 'NurbsCurve' : null);
    const made = reparam(c, t0, t1);
    const own = DRAWN.get(this.c);
    const [a, b] = curveDomain(this.c);
    if (own) DRAWN.set(made, new Arc(own.Plane, own.Radius, own.a0 + ((t0 - a) / (b - a)) * own.Angle, own.a0 + ((t1 - a) / (b - a)) * own.Angle));
    return new Curve(made, 'ArcCurve');
  }
  /** The curves it was joined from. */
  $segments(): CoreCurve[] {
    const cuts = this.c.degree === 1 ? this.$spans().slice(1, -1) : joints(this.c);
    return cuts.length ? shatter(this.c, cuts) : [this.c];
  }
  /** Where each of these begins, and the last ends. */
  $marks(): number[] {
    const [a, b] = curveDomain(this.c);
    return [a, ...(this.c.degree === 1 ? this.$spans().slice(1, -1) : joints(this.c)), b];
  }
  $reach(): Vec3[] {
    return reachOf(this.c);
  }
  $near(p: unknown): Point3d {
    return pt(curvePoint(this.c, closestParam(this.c, xyz(p))));
  }
  $insert(u: number, times: number): void {
    const parts = shatter(this.c, [u]);
    if (parts.length === 2 && times >= this.c.degree) this.c = joinCurves(parts, 1e-9)[0] as CoreCurve;
    else this.c = inserted(this.c, u, times);
  }
  get Domain(): Interval {
    return new Interval(...curveDomain(this.c));
  }
  set Domain(d: unknown) {
    this.c = reparam(this.c, interval(d).T0, interval(d).T1);
  }
  get Degree(): number {
    return this.c.degree;
  }
  get Order(): number {
    return this.c.degree + 1;
  }
  get SpanCount(): number {
    return this.$spans().length - 1;
  }
  $spans(): number[] {
    const [a, b] = curveDomain(this.c);
    if (this.$n === 'ArcCurve') return [a, b];
    return this.c.knots
      .filter((k, i, all) => k >= a && k <= b && (i === 0 || k - (all[i - 1] as number) > 1e-12 * Math.max(1, Math.abs(b - a)) || k === a))
      .filter((k, i, all) => i === 0 || k !== all[i - 1]);
  }
  get IsClosed(): boolean {
    return isClosedCurve(this.c);
  }
  /** Whether it runs on over its end as if there were none: a circle, or a curve whose knots and control points repeat. */
  get IsPeriodic(): boolean {
    return isClosedCurve(this.c) && (this.$n === 'ArcCurve' || isPeriodic(this.c));
  }
  get IsRational(): boolean {
    return (this as { $weighed?: boolean }).$weighed === true || this.c.weights.some((w) => Math.abs(w - (this.c.weights[0] as number)) > 1e-12);
  }
  get PointAtStart(): Point3d {
    return pt(curvePoint(this.c, curveDomain(this.c)[0]));
  }
  get PointAtEnd(): Point3d {
    return pt(curvePoint(this.c, curveDomain(this.c)[1]));
  }
  get TangentAtStart(): Vector3d {
    return vec(curveTangent(this.c, curveDomain(this.c)[0]));
  }
  get TangentAtEnd(): Vector3d {
    return vec(curveTangent(this.c, curveDomain(this.c)[1]));
  }
  get Points(): CurvePoints {
    return new CurvePoints(this);
  }
  get Knots(): Knots {
    return new Knots(this);
  }
  get PointCount(): number {
    return this.c.points.length;
  }
  get Line(): Line {
    return lineOf(this);
  }
  get Radius(): number {
    return this.Arc.Radius;
  }
  get Arc(): Arc {
    const out = { v: null as unknown };
    return this.TryGetArc(out) ? (out.v as Arc) : (fail('InvalidOperationException', 'The curve is not an arc.') as never);
  }
  private hold(t: unknown): number {
    const [a, b] = curveDomain(this.c);
    return this.$in(Math.max(a, Math.min(b, n(t))));
  }
  PointAt(t: unknown): Point3d {
    return pt(curvePoint(this.c, this.hold(t)));
  }
  Point(i: unknown): Point3d {
    return (this.Points.$get(i) as ControlPoint).Location;
  }
  SetPoint(i: unknown, p: unknown): void {
    this.Points.SetPoint(i, p);
  }
  ToPolylineCurve(): Curve {
    return this.ToPolyline();
  }
  PointAtLength(l: unknown): Point3d {
    return pt(curvePoint(this.c, paramAtLength(this.c, n(l))));
  }
  PointAtNormalizedLength(s: unknown): Point3d {
    return this.PointAtLength(n(s) * curveLength(this.c));
  }
  TangentAt(t: unknown): Vector3d {
    return vec(curveTangent(this.c, this.hold(t)));
  }
  CurvatureAt(t: unknown): Vector3d {
    return vec(curvature(this.c, this.hold(t)));
  }
  DerivativeAt(t: unknown, k: unknown, side?: unknown): unknown[] {
    const most = Math.max(0, Number(k));
    const [a, b] = curveDomain(this.c);
    const round = this.$n === 'ArcCurve' ? circleOf(this.c) : null;
    if (round) {
      const w = (round.a1 - round.a0) / (b - a);
      const at = round.a0 + (Math.max(a, Math.min(b, n(t))) - a) * w;
      const { o, x, y } = round.plane;
      return Array.from({ length: most + 1 }, (_, i) => {
        const [f, r] = [at + (i * Math.PI) / 2, round.radius * w ** i];
        return vec(add(i ? [0, 0, 0] : o, add(scale(x, r * Math.cos(f)), scale(y, r * Math.sin(f)))));
      });
    }
    const u = this.hold(t);
    // At a knot the way it comes in, when that is asked for, not the way it goes on.
    if (side instanceof NetEnum && side.name === 'Below' && u > a && this.$spans().some((q) => Math.abs(q - u) < 1e-12)) return curveDerivs(subCurve(this.c, a, u), u, most).map(vec);
    return curveDerivs(this.c, u, most).map(vec);
  }
  FrameAt(t: unknown, out: { v: unknown }): boolean {
    out.v = new Plane(curveFrame(this.c, this.hold(t)));
    return true;
  }
  PerpendicularFrameAt(t: unknown, out: { v: unknown }): boolean {
    out.v = new Plane(perpFrame(this.c, this.hold(t)));
    return true;
  }
  /** Planes square to the curve that turn as little as they can from one to the next. */
  GetPerpendicularFrames(ts: unknown): unknown[] {
    return framesAlong(
      this.c,
      each(ts).map((t) => this.hold(t)),
    ).map((f) => new Plane(f));
  }
  GetLength(a?: unknown, b?: unknown): number {
    const i = a instanceof Interval ? a : b instanceof Interval ? b : null;
    return i ? curveLength(this.c, this.hold(i.T0), this.hold(i.T1)) : curveLength(this.c);
  }
  IsShort(t: unknown, part?: unknown): boolean {
    return this.$run([part]).long < n(t);
  }
  /** How long a stretch of it is, and how far along it begins: all of it when none is told. */
  $run(more: readonly unknown[]): { from: number; long: number } {
    const part = more.find((x): x is Interval => x instanceof Interval);
    if (!part) return { from: 0, long: curveLength(this.c) };
    const [a, b] = [this.$in(Math.min(part.T0, part.T1)), this.$in(Math.max(part.T0, part.T1))];
    return { from: curveLength(this.c, curveDomain(this.c)[0], a), long: curveLength(this.c, a, b) };
  }
  LengthParameter(l: unknown, out: { v: unknown }, ...more: unknown[]): boolean {
    const { from, long } = this.$run(more);
    out.v = this.$out(paramAtLength(this.c, from + n(l)));
    return n(l) >= 0 && n(l) <= long + 1e-9;
  }
  NormalizedLengthParameter(s: unknown, out: { v: unknown }, ...more: unknown[]): boolean {
    return this.LengthParameter(n(s) * this.$run(more).long, out, ...more);
  }
  ClosestPoint(p: unknown, out: { v: unknown }, most?: unknown): boolean {
    const t = closestParam(this.c, xyz(p));
    out.v = this.$out(t);
    return most === undefined || !(n(most) > 0) || dist(curvePoint(this.c, t), xyz(p)) <= n(most);
  }
  /** Of another curve, or of several shapes: then also which of them it is, and none that is further than a distance told. */
  ClosestPoints(o: unknown, a: { v: unknown }, b: { v: unknown }, which?: { v: unknown }, most?: unknown): boolean {
    const list = canEach(o) && !(o instanceof Net) ? each(o) : o instanceof Seq && !(o instanceof Polyline) ? each(o) : [o];
    // From many places along one, the nearest of the other, refined by going back and forth.
    let best = { d: Infinity, p: [0, 0, 0] as Vec3, q: [0, 0, 0] as Vec3, i: -1 };
    for (const [i, x] of list.entries()) {
      const nearest = nearestOn(x);
      for (const s of samples(this.c, 8)) {
        let p = s.p;
        let q = nearest(p);
        if (!q || dist(p, q) > best.d * 1.5) continue;
        for (let k = 0; k < 12; k++) {
          p = curvePoint(this.c, closestParam(this.c, q));
          q = nearest(p) ?? q;
        }
        if (dist(p, q) < best.d) best = { d: dist(p, q), p, q, i };
      }
    }
    const found = best.i >= 0 && (most === undefined || !(n(most) > 0) || best.d <= n(most));
    [a.v, b.v] = [pt(best.p), pt(best.q)];
    if (which) which.v = found ? best.i : -1;
    return found;
  }
  private divided(ts: number[], ends: unknown, out?: { v: unknown }): unknown[] {
    const closed = isClosedCurve(this.c);
    const list = closed ? (ends ? ts.slice(0, -1) : ts.slice(1, -1)) : ends ? ts : ts.slice(1, -1);
    if (out) out.v = list.map((t) => pt(curvePoint(this.c, t)));
    return list.map((t) => this.$out(t));
  }
  DivideByCount(k: unknown, ends: unknown = true, out?: { v: unknown }): unknown[] | null {
    return Number(k) < 1 ? null : this.divided(divideByLength(this.c, Number(k)), ends, out);
  }
  DivideByLength(l: unknown, ends: unknown = true, ...more: unknown[]): unknown[] | null {
    if (!(n(l) > 0) || n(l) > curveLength(this.c)) return null;
    const all = divideByStep(this.c, n(l));
    const closed = isClosedCurve(this.c) && all.length > 1 && dist(curvePoint(this.c, all[0] as number), curvePoint(this.c, all.at(-1) as number)) < 1e-9;
    const list = closed ? all.slice(0, -1) : all;
    const kept = ends === false ? list.slice(1) : list;
    const out = more.find((x): x is { v: unknown } => x !== null && typeof x === 'object' && 'v' in x);
    if (out) out.v = kept.map((t) => pt(curvePoint(this.c, t)));
    return kept.map((t) => this.$out(t));
  }
  DivideEquidistant(d: unknown, out?: { v: unknown }): unknown[] {
    const t = divideByDistance(this.c, n(d));
    if (out) out.v = t.map((x) => this.$out(x));
    return t.map((x) => pt(curvePoint(this.c, x)));
  }
  Split(at: unknown): unknown[] {
    const cuts = (typeof at === 'number' ? [at] : each(at).map(n)).map((t) => this.$in(t));
    const parts = shatter(this.c, cuts);
    // A closed curve cut in several places is in one piece where it begins and ends.
    if (cuts.length > 1 && parts.length > 2 && isClosedCurve(this.c) && !cuts.some((t) => curveDomain(this.c).some((e) => Math.abs(e - t) < 1e-9)))
      parts.push(joinCurves([parts.pop() as CoreCurve, parts.shift() as CoreCurve], 1e-6)[0] as CoreCurve);
    return parts.map((c) => new Curve(c));
  }
  Trim(a: unknown, b?: unknown): Curve | null {
    const [d0, d1] = curveDomain(this.c);
    let [t0, t1] = a instanceof Interval ? [a.T0, a.T1] : [0, 0];
    if (a instanceof NetEnum) {
      const l = curveLength(this.c);
      if (n(b) >= l) return null;
      [t0, t1] = [d0, d1];
      if (a.name !== 'End') t0 = this.$out(paramAtLength(this.c, n(b)));
      if (a.name !== 'Start') t1 = this.$out(paramAtLength(this.c, l - n(b)));
    } else if (!(a instanceof Interval)) [t0, t1] = [n(a), n(b)];
    if (t0 > t1 && isClosedCurve(this.c)) {
      // Over the seam: the end and the beginning in one, its parameter running on.
      const c = runOn(subCurve(this.c, this.$in(t0), d1), subCurve(this.c, d0, this.$in(t1)));
      return new Curve(reparam(c, t0, t1 + (d1 - d0)), this.kind === 'NurbsCurve' ? 'NurbsCurve' : null);
    }
    return t1 > t0 ? this.$part(Math.max(d0, t0), Math.min(d1, t1)) : null;
  }
  Extend(end: unknown, by: unknown, style?: unknown): Curve {
    if (end instanceof Interval || typeof end === 'number') return fail('NotSupportedException', 'Extend takes an end of the curve, a length and a style here.') as never;
    const how = style instanceof NetEnum && style.name !== 'Smooth' ? (style.name === 'Arc' ? 'Arc' : 'Line') : 'Smooth';
    let c = this.c;
    if (end instanceof NetEnum) {
      if (end.name !== 'End') c = extendCurve(c, n(by), 'start', how);
      if (end.name !== 'Start') c = extendCurve(c, n(by), 'end', how);
    }
    return new Curve(c);
  }
  Offset(pl: unknown, d: unknown, _tol?: unknown, corner?: unknown): unknown[] {
    const p = pl instanceof Plane ? pl : new Plane(curvePlane(this.c) ?? undefined);
    return [new Curve(offsetCurve(this.c, n(d), p, corner instanceof NetEnum && corner.name === 'Round' ? 'round' : 'sharp'))];
  }
  Rebuild(count: unknown, degree: unknown, _keep?: unknown): Curve {
    return new Curve(rebuildCurve(this.c, Number(count), Number(degree)));
  }
  Fit(degree: unknown, tolerance: unknown, _angle?: unknown): Curve {
    const p = samples(this.c, 24).map((s) => s.p);
    for (let k = Number(degree) + 1; k < 200; k = Math.ceil(k * 1.4)) {
      const c = approximate(p, Number(degree), Math.min(k, p.length));
      if (k >= p.length || p.every((q) => dist(q, curvePoint(c, closestParam(c, q))) <= n(tolerance))) return new Curve(c);
    }
    return new Curve(this.c);
  }
  IncreaseDegree(d: unknown): boolean {
    if (Number(d) < this.c.degree) return false;
    if (Number(d) > this.c.degree) this.c = elevateDegree(this.c, Number(d));
    return true;
  }
  /** The other way round; its parameter runs from less the end to less the beginning then. */
  Reverse(): boolean {
    const [a, b] = curveDomain(this.c);
    this.c = reparam(reverseCurve(this.c), -b, -a);
    return true;
  }
  ChangeClosedCurveSeam(t: unknown): boolean {
    if (!isClosedCurve(this.c)) return false;
    const [a, b] = curveDomain(this.c);
    const at = a + ((((n(t) - a) % (b - a)) + (b - a)) % (b - a));
    if (at === a) {
      this.c = reparam(this.c, n(t), n(t) + b - a);
      return true;
    }
    const u = this.$in(at);
    const own = DRAWN.get(this.c);
    const c = reparam(runOn(subCurve(this.c, u, b), subCurve(this.c, a, u)), n(t), n(t) + b - a);
    // (Of a circle its plane turns to where it begins now.)
    if (own) DRAWN.set(c, new Arc(own.Plane, own.Radius, own.a0 + ((at - a) / (b - a)) * own.Angle, own.a0 + ((at - a) / (b - a) + 1) * own.Angle));
    this.c = c;
    return true;
  }
  MakeClosed(tolerance: unknown): boolean {
    const p = this.c.points;
    if (isClosedCurve(this.c)) return true;
    if (dist(p[0] as Vec3, p.at(-1) as Vec3) > n(tolerance)) return false;
    this.c = { ...this.c, points: [...p.slice(0, -1), p[0] as Vec3] };
    return true;
  }
  SetStartPoint(p: unknown): boolean {
    return this.moveEnd(xyz(p), true);
  }
  SetEndPoint(p: unknown): boolean {
    return this.moveEnd(xyz(p), false);
  }
  private moveEnd(to: Vec3, start: boolean): boolean {
    const [a, b] = curveDomain(this.c);
    if (this.$n !== 'ArcCurve') {
      const c = clampEnds(this.c);
      this.c = { ...c, points: start ? [to, ...c.points.slice(1)] : [...c.points.slice(0, -1), to] };
      return true;
    }
    // An arc stays one: it leaves its other end the way it did.
    if (isClosedCurve(this.c)) return false;
    const from = curvePoint(this.c, start ? b : a);
    const way = scale(curveTangent(this.c, start ? b : a), start ? -1 : 1);
    const side = sub(to, from);
    const up = sub(side, scale(way, dot(side, way)));
    if (length(up) < 1e-12 * length(side)) return false;
    const r = dot(side, side) / (2 * length(up));
    const [x, y] = [scale(unit(up), -1), way];
    const o = add(from, scale(unit(up), r));
    const q = sub(to, o);
    const angle = (Math.atan2(dot(q, y), dot(q, x)) + TAU) % TAU;
    const made = new Arc(new Plane({ o, x, y, z: cross(x, y) }), r, 0, angle);
    const c = made.$curve();
    this.c = reparam(start ? reverseCurve(c) : c, a, b);
    return true;
  }
  DuplicateSegments(): unknown[] {
    const cuts = this.c.degree === 1 ? this.$spans().slice(1, -1) : joints(this.c);
    return shatter(this.c, cuts).map((c) => new Curve(c));
  }
  GetNextDiscontinuity(kind: unknown, from: unknown, to: unknown, ...more: unknown[]): boolean {
    const out = more.at(-1) as { v: unknown };
    const what = kind instanceof NetEnum ? kind.value : n(kind);
    const [a, b] = curveDomain(this.c);
    const t = this.$spans()
      .slice(1, -1)
      .find((u) => u > n(from) + 1e-9 * (b - a) && u < n(to) - 1e-9 * (b - a) && !smoothAt(this.c, u, what, more.length > 2 ? n(more[0]) : undefined));
    // Those that ask for the curve as a whole look at its end as well: an open one stops there, a closed one may go on over it.
    if (t === undefined && what >= 6 && what <= 10 && n(from) < b - 1e-9 * (b - a) && n(to) >= b - 1e-9 * (b - a) && !(isClosedCurve(this.c) && (this.$n === 'ArcCurve' || smoothOver(this.c, what)))) {
      out.v = b;
      return true;
    }
    out.v = t ?? UNSET;
    return t !== undefined;
  }
  DuplicateCurve(): Curve {
    return new Curve(this.c, this.kind);
  }
  Duplicate(): Curve {
    return this.DuplicateCurve();
  }
  ToNurbsCurve(part?: unknown): Curve {
    if (!(part instanceof Interval)) return new Curve(this.c, 'NurbsCurve');
    if (!(part.T1 > part.T0)) return null as unknown as Curve;
    return new Curve(this.$part(part.Min, part.Max).c, 'NurbsCurve');
  }
  IsLinear(t: unknown = 1e-6): boolean {
    const p = reachOf(this.c);
    const l = new Line(p[0], p.at(-1));
    return l.Length > 0 && p.every((q) => l.DistanceTo(pt(q)) <= n(t));
  }
  IsPlanar(t: unknown = 1e-6): boolean {
    return this.IsLinear(t) || curvePlane(this.c, n(t)) !== null;
  }
  IsInPlane(p: unknown, t: unknown = 1e-6): boolean {
    return reachOf(this.c).every((q) => Math.abs(toPlane(planeOf(p), q)[2]) <= n(t));
  }
  /** The plane it lies in: from its start, along it, towards the side it bends to; of a straight one a level or upright one when there is one. */
  TryGetPlane(out: { v: unknown }, t: unknown = 1e-6): boolean {
    if (this.IsLinear(t)) return lineOf(this).TryGetPlane(out);
    const own = DRAWN.get(this.c) ?? null;
    const p = own ? own.Plane : curvePlane(this.c, n(t));
    out.v = new Plane(p ?? undefined);
    if (!p || own) return p !== null;
    const [a, b] = curveDomain(this.c);
    const [o, x] = [curvePoint(this.c, a), curveTangent(this.c, a)];
    // The first place that lies off its first way tells the side.
    const off = [0.01, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9].map((k) => sub(curvePoint(this.c, a + (b - a) * k), o)).map((d) => sub(d, scale(x, dot(d, x))));
    const most = Math.max(...off.map(length));
    const y = off.find((d) => length(d) > 1e-3 * most);
    if (y) out.v = new Plane(planeFrom(o, x, y));
    return true;
  }
  IsPolyline(): boolean {
    return this.c.degree === 1;
  }
  TryGetPolyline(out: { v: unknown }, parameters?: { v: unknown }): boolean {
    out.v = this.c.degree === 1 ? new Polyline(this.c.points) : new Polyline();
    if (parameters) parameters.v = this.c.degree === 1 ? this.c.knots.slice(1, -1).map((t) => this.$out(t)) : null;
    return this.c.degree === 1;
  }
  /** Straight pieces within a tolerance: the first length among the arguments, a hundredth when none is given. */
  ToPolyline(...a: unknown[]): Curve {
    // One of straight sides, asked without more, gives its corners as a list of points.
    if (!a.length && this.$n === 'PolylineCurve') return new Polyline(this.c.points) as unknown as Curve;
    const t = a.find((x): x is number => typeof x === 'number' && x > 0);
    return new Curve(polyline(toPolyline(this.c, t ?? 0.01)), 'PolylineCurve');
  }
  IsCircle(_t?: unknown): boolean {
    return circleOf(this.c)?.closed ?? false;
  }
  IsArc(_t?: unknown): boolean {
    return circleOf(this.c) !== null;
  }
  IsEllipse(_t?: unknown): boolean {
    return this.IsArc();
  }
  TryGetCircle(out: { v: unknown }, _t?: unknown): boolean {
    const c = circleOf(this.c);
    out.v = new Circle(new Plane(c?.plane), c?.radius ?? 0);
    return c?.closed ?? false;
  }
  TryGetArc(out: { v: unknown }, _t?: unknown): boolean {
    const c = circleOf(this.c);
    out.v = new Arc(new Plane(c?.plane), c?.radius ?? 0, c?.a0 ?? 0, c?.a1 ?? 0);
    return c !== null;
  }
  Contains(p: unknown, pl?: unknown, _t?: unknown): NetEnum {
    if (!isClosedCurve(this.c)) return enumValue(INSIDE, 'Unset');
    const k = containment(this.c, xyz(p), pl instanceof Plane ? pl : (curvePlane(this.c) ?? undefined));
    return enumValue(INSIDE, k === 2 ? 'Inside' : k === 1 ? 'Coincident' : 'Outside');
  }
  /** Seen from where a vector points to, or a plane's normal; or as it lies on the world's plane once it is carried there. */
  ClosedCurveOrientation(from: unknown = new Vector3d(0, 0, 1)): NetEnum {
    const z = from instanceof Transform ? new Vector3d(0, 0, 1) : from;
    const p = curvePolyline(from instanceof Transform ? transformCurve(this.c, matrix(from)) : this.c, 16);
    let s: Vec3 = [0, 0, 0];
    for (let i = 1; i + 1 < p.length; i++) s = add(s, cross(sub(p[i] as Vec3, p[0] as Vec3), sub(p[i + 1] as Vec3, p[0] as Vec3)));
    const d = dot(s, z instanceof Plane ? z.z : xyz(z));
    return enumValue(TURNS, !isClosedCurve(this.c) || d === 0 ? 'Undefined' : d > 0 ? 'CounterClockwise' : 'Clockwise');
  }
  SpanDomain(i: unknown): Interval {
    const k = this.$spans();
    return new Interval(k[Number(i)], k[Number(i) + 1]);
  }
  GrevilleParameters(): unknown[] {
    return this.c.points.map((_, i) => {
      let s = 0;
      for (let k = 1; k <= this.c.degree; k++) s += this.c.knots[i + k] as number;
      return s / this.c.degree;
    });
  }
  /** (Of a closed curve, when not all are asked for, only those that are different places.) */
  GrevillePoints(all: unknown = true): unknown {
    const p = (this.GrevilleParameters() as number[]).map((u) => curvePoint(this.c, this.hold(u)));
    if (all === false && isClosedCurve(this.c)) while (p.length > 2 && p.slice(0, -1).some((q) => dist(q, p.at(-1) as Vec3) < 1e-9)) p.pop();
    return new PointList(p);
  }
  /** Another run on to its end; a curve of its own kind of number wherever it begins, any other only where the two meet. */
  Append(o: unknown): boolean {
    if (this.$n === 'NurbsCurve' && o instanceof Curve && o.$n === 'NurbsCurve') {
      this.c = runOn(this.c, o.c);
      return true;
    }
    const made = joinCurves([this.c, curveOf(o)], 1e-4);
    if (made.length !== 1) return false;
    this.c = made[0] as CoreCurve;
    return true;
  }
  override ToString(): string {
    return `Rhino.Geometry.${this.$n}`;
  }
}
interface Turn {
  readonly knots: readonly number[];
  /** The angle at each of them from the start, and by how much the last control point of the piece before outweighs its first. */
  readonly at: readonly number[];
  readonly lean: readonly number[];
}
const TURNED = new WeakMap<CoreCurve, Turn | null>();
/** How an arc turns from knot to knot, when it is made of conics as arcs are. */
function turning(c: CoreCurve): Turn | null {
  const had = TURNED.get(c);
  if (had !== undefined) return had;
  const round = c.degree === 2 ? circleOf(c) : null;
  let made: Turn | null = null;
  if (round) {
    const [a, b] = curveDomain(c);
    const knots = [...new Set(c.knots)].filter((k) => k >= a && k <= b).filter((k, i, all) => i === 0 || k - (all[i - 1] as number) > 1e-12 * Math.max(1, Math.abs(b)));
    const at = [0];
    const lean: number[] = [];
    const parts = shatter(c, knots.slice(1, -1));
    for (const p of parts) {
      const [u, , v] = p.points.map((q) => toPlane(round.plane, q)) as [Vec3, Vec3, Vec3];
      const by = Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]));
      at.push((at.at(-1) as number) + by);
      lean.push(Math.sqrt((p.weights[2] as number) / (p.weights[0] as number)));
    }
    if (parts.length === knots.length - 1 && parts.every((p) => p.points.length === 3) && (at.at(-1) as number) > 0) made = { knots, at, lean };
  }
  TURNED.set(c, made);
  return made;
}
/** Of an arc: from a parameter that runs evenly with the angle to the one of its conics, or back.  (In a piece they go by the tangent of half the angle.) */
function evenly(c: CoreCurve, x: number, to: boolean): number {
  const turn = turning(c);
  if (!turn) return x;
  const { knots, at, lean } = turn;
  const [a, b, whole] = [knots[0] as number, knots.at(-1) as number, at.at(-1) as number];
  if (x <= a || x >= b) return x;
  const marks = to ? at.map((f) => a + (f / whole) * (b - a)) : knots;
  let i = marks.findLastIndex((m) => m <= x);
  if (i < 0) i = 0;
  if (i >= lean.length) return x;
  const [k0, k1, f0, f1, r] = [knots[i] as number, knots[i + 1] as number, at[i] as number, at[i + 1] as number, lean[i] as number];
  const half = Math.tan((f1 - f0) / 4);
  if (to) {
    const m = Math.tan((((x - a) / (b - a)) * whole - (f0 + f1) / 2) / 2) / half;
    const s = (m + 1) / 2;
    return k0 + ((k1 - k0) * s) / (r * (1 - s) + s);
  }
  const q = (x - k0) / (k1 - k0);
  const s = (r * q) / (1 - q + r * q);
  const angle = (f0 + f1) / 2 + 2 * Math.atan((2 * s - 1) * half);
  return a + (angle / whole) * (b - a);
}
/** Whether a curve goes on at a knot as smoothly as is asked: the numbers are those of Rhino's Continuity. */
export function smoothAt(c: CoreCurve, u: number, what: number, cos = Math.cos(Math.PI / 180)): boolean {
  const [a, b] = curveDomain(c);
  if (what === 0 || !(u > a && u < b)) return true;
  const times = c.knots.filter((k) => Math.abs(k - u) < 1e-12 * Math.max(1, Math.abs(u))).length;
  if (!times) return true;
  const [l, r] = [curveDerivs(subCurve(c, a, u), u, 2), curveDerivs(subCurve(c, u, b), u, 2)] as [Vec3[], Vec3[]];
  const near = (p: Vec3, q: Vec3, e: number) => dist(p, q) <= e * Math.max(1, length(p), length(q));
  if (!near(l[0] as Vec3, r[0] as Vec3, 1e-9)) return false;
  const [p, q] = [l[1] as Vec3, r[1] as Vec3];
  // Whole: as if there were no knot at all.
  if (what === 11) {
    const most = c.degree + (c.weights.some((w) => w !== c.weights[0]) ? 2 : 0);
    const [x, y] = [curveDerivs(subCurve(c, a, u), u, most), curveDerivs(subCurve(c, u, b), u, most)];
    return x.every((d, i) => near(d, y[i] as Vec3, 1e-7));
  }
  if ([1, 6].includes(what)) return true;
  if ([2, 7, 3, 8].includes(what) && !near(p, q, 1e-8)) return false;
  if ([3, 8].includes(what)) return near(l[2] as Vec3, r[2] as Vec3, 1e-8);
  if ([2, 7].includes(what)) return true;
  // By the look of it: the way it goes, and how it bends.
  if (dot(unit(p), unit(q)) < cos - 1e-12) return false;
  if ([4, 9].includes(what)) return true;
  const bend = (d: readonly Vec3[]): Vec3 => {
    const [v, w] = [d[1] as Vec3, d[2] as Vec3];
    const s = dot(v, v);
    return s > 0 ? scale(sub(w, scale(v, dot(w, v) / s)), 1 / s) : [0, 0, 0];
  };
  const [k, m] = [bend(l), bend(r)];
  const [lo, hi] = [length(k), length(m)].sort((x, y) => x - y) as [number, number];
  // (For the eye it is enough that it bends the same way and not much less.)
  if (what === 12) return hi < 1e-9 || dist(k, m) <= 1e-6 * hi || (lo > 0.3 * hi && dot(k, m) >= Math.cos(Math.PI / 180) * lo * hi);
  return dist(k, m) <= 1e-8 + 1e-6 * hi;
}
/** Whether a closed curve goes on over its end as smoothly as is asked: seen with its seam moved to the other side. */
function smoothOver(c: CoreCurve, what: number): boolean {
  const [a, b] = curveDomain(c);
  const m = (a + b) / 2;
  // Its two halves, put together the other way round, meet where it ended.
  const turned = joinCurves([subCurve(c, m, b), subCurve(c, a, m)], 1e-6)[0] as CoreCurve;
  const [p, q] = [curveDerivs(c, b, 2), curveDerivs(c, a, 2)] as [Vec3[], Vec3[]];
  if (what === 6) return true;
  const near = (x: Vec3, y: Vec3) => dist(x, y) <= 1e-8 * Math.max(1, length(x), length(y));
  if (what === 7) return near(p[1] as Vec3, q[1] as Vec3);
  if (what === 8) return near(p[1] as Vec3, q[1] as Vec3) && near(p[2] as Vec3, q[2] as Vec3);
  const k = [...new Set(turned.knots)].reduce((x, y) => (dist(curvePoint(turned, y), p[0] as Vec3) < dist(curvePoint(turned, x), p[0] as Vec3) ? y : x));
  return smoothAt(turned, k, what);
}
/** A knot put in several times. */
function inserted(c: CoreCurve, u: number, times: number): CoreCurve {
  let d = c;
  for (let i = 0; i < times; i++) {
    // By Boehm: the points of the spans that feel the knot are cut at the knot's share.
    const { degree: p, knots: U, points: P, weights: W } = d;
    let k = U.length - 1;
    while (k > 0 && (U[k] as number) > u) k--;
    if (U.filter((x) => Math.abs(x - u) < 1e-12).length >= p) break;
    const H = P.map((q, j) => [...scale(q, W[j] as number), W[j] as number]);
    const Q = Array.from({ length: P.length + 1 }, (_, j) => {
      if (j <= k - p) return H[j] as number[];
      if (j > k) return H[j - 1] as number[];
      const a = (u - (U[j] as number)) / ((U[j + p] as number) - (U[j] as number) || 1);
      return (H[j] as number[] | undefined)?.map((x, m) => a * x + (1 - a) * ((H[j - 1] as number[])[m] as number)) ?? (H[j - 1] as number[]);
    });
    d = { degree: p, knots: [...U.slice(0, k + 1), u, ...U.slice(k + 1)], points: Q.map((q) => scale(q as unknown as Vec3, 1 / (q[3] as number))), weights: Q.map((q) => q[3] as number) };
  }
  return d;
}
/** Curves gathered end to end: what is added goes on where it stops. */
export class PolyCurve extends Curve {
  /** The curves it was given, as long as nothing else is done to it. */
  private parts: { of: CoreCurve; list: Curve[] } | null = null;
  constructor(from?: Curve) {
    super(
      from?.c ??
        polyline([
          [0, 0, 0],
          [0, 0, 0],
        ]),
      'PolyCurve',
    );
    if (from) this.parts = from instanceof PolyCurve ? { of: this.c, list: [...from.$pieces()] } : null;
    else this.parts = { of: this.c, list: [] };
  }
  /** What it is made of. */
  $pieces(): Curve[] {
    return this.parts?.of === this.c ? this.parts.list : super.$segments().map((c) => new Curve(c));
  }
  private put(list: Curve[]): boolean {
    this.c = list.length
      ? list.map((k) => k.c).reduce(runOn)
      : polyline([
          [0, 0, 0],
          [0, 0, 0],
        ]);
    this.parts = { of: this.c, list };
    return true;
  }
  /** (An arc in it is gone along evenly, as by itself.) */
  private inside(t: number, to: boolean): number {
    const list = this.parts?.of === this.c ? this.parts.list : null;
    if (!list?.length) return t;
    let from = curveDomain(this.c)[0];
    for (const k of list) {
      const [a, b] = curveDomain(k.c);
      if (t <= from + (b - a) || k === list.at(-1)) return from + ((to ? k.$in(a + t - from) : k.$out(a + t - from)) - a);
      from += b - a;
    }
    return t;
  }
  override $in(t: number): number {
    return this.inside(t, true);
  }
  override $out(u: number): number {
    return this.inside(u, false);
  }
  override DuplicateCurve(): Curve {
    return new PolyCurve(this);
  }
  override $move(m: Matrix): void {
    const list = this.$pieces().map((k) => {
      const c = k.DuplicateCurve();
      c.$move(m);
      return c;
    });
    this.put(list);
  }
  /** One more at its end, or at its beginning: what is added is moved there with that end. */
  private grow(o: unknown, front: boolean, match: boolean): boolean {
    const more = (o instanceof PolyCurve ? o.$pieces() : [o instanceof Curve ? o : new Curve(overLength(curveOf(o)))]).map((k) => k.DuplicateCurve());
    const list = this.$pieces();
    if (!list.length) return this.put(more);
    if (match && this.IsClosed) return false;
    const [mine, other] = front ? [this.PointAtStart, more.at(-1) as Curve] : [this.PointAtEnd, more[0] as Curve];
    const gap = dist(xyz(mine), xyz(front ? other.PointAtEnd : other.PointAtStart));
    if (match && gap > 0 && !(front ? other.SetEndPoint(mine) : other.SetStartPoint(mine))) return false;
    return this.put(front ? [...more, ...list] : [...list, ...more]);
  }
  override Append(o: unknown): boolean {
    return this.grow(o, false, true);
  }
  AppendSegment(o: unknown): boolean {
    return this.grow(o, false, false);
  }
  Prepend(o: unknown): boolean {
    return this.grow(o, true, true);
  }
  PrependSegment(o: unknown): boolean {
    return this.grow(o, true, false);
  }
  InsertSegment(i: unknown, o: unknown): boolean {
    const list = [...this.$pieces()];
    if (!(Number(i) >= 0 && Number(i) <= list.length)) return false;
    list.splice(Number(i), 0, new Curve(curveOf(o)).DuplicateCurve());
    return this.put(list);
  }
  RemoveSegment(i: unknown): boolean {
    const list = [...this.$pieces()];
    if (!(Number(i) >= 0 && Number(i) < list.length)) return false;
    list.splice(Number(i), 1);
    return this.put(list);
  }
  /** Whether one of its pieces ends elsewhere than the next begins. */
  HasGapAt(i: unknown): boolean {
    const list = this.$pieces();
    const [a, b] = [list[Number(i)], list[Number(i) + 1]];
    return a !== undefined && b !== undefined && dist(xyz(a.PointAtEnd), xyz(b.PointAtStart)) > 1e-10;
  }
  /** The number of the first piece after a gap beyond the one told, or nought. */
  FindNextGap(i: unknown): number {
    const list = this.$pieces();
    for (let k = Math.max(0, Number(i)); k + 1 < list.length; k++) if (this.HasGapAt(k)) return k + 1;
    return 0;
  }
  CloseGap(i: unknown): boolean {
    const [k, list] = [Number(i), this.$pieces()];
    if (!(k > 0 && k < list.length) || !this.HasGapAt(k - 1)) return false;
    const [a, b] = [list[k - 1] as Curve, list[k] as Curve];
    const m = pt(scale(add(xyz(a.PointAtEnd), xyz(b.PointAtStart)), 0.5));
    return a.SetEndPoint(m) && b.SetStartPoint(m) && this.put(list);
  }
  CloseGaps(): number {
    let done = 0;
    for (let k = this.FindNextGap(0); k > 0; k = this.FindNextGap(k)) {
      if (!this.CloseGap(k)) break;
      done++;
    }
    return done;
  }
  override $segments(): CoreCurve[] {
    return this.$pieces().map((k) => k.c);
  }
  override $marks(): number[] {
    if (this.parts?.of !== this.c) return super.$marks();
    const out = [curveDomain(this.c)[0]];
    for (const k of this.parts.list) {
      const [a, b] = curveDomain(k.c);
      out.push((out.at(-1) as number) + b - a);
    }
    return out;
  }
  override $spans(): number[] {
    if (this.parts?.of !== this.c || !this.parts.list.length) return super.$spans();
    // Those of its pieces, one after another.
    const out = [curveDomain(this.c)[0]];
    for (const k of this.parts.list) {
      const from = out.at(-1) as number;
      const s = k.$spans();
      out.push(...s.slice(1).map((x) => from + x - (s[0] as number)));
    }
    return out;
  }
}
/** A parameter of a curve as a script knows it, for the curve it is kept as; and back. */
export const asKept = (c: unknown, t: unknown): number => (c instanceof Curve ? c.$in(n(t)) : n(t));
export const asTold = (c: unknown, u: number): number => (c instanceof Curve ? c.$out(u) : u);
/** The curve something is, or stands for. */
export function curveOf(v: unknown): CoreCurve {
  if (v instanceof Curve) return v.c;
  if (v instanceof Line) return polyline([v.a, v.b]);
  if (v instanceof Polyline) return polyline(v.$p());
  if (v instanceof Drawn) return v.$curve();
  return fail('InvalidCastException', `A curve is needed, not ${said(v)}.`) as never;
}
export const curvesOf = (v: unknown): CoreCurve[] => (canEach(v) && !(v instanceof Polyline) ? each(v).map(curveOf) : [curveOf(v)]);
export const isCurved = (v: unknown): boolean => v instanceof Curve || v instanceof Line || v instanceof Polyline || v instanceof Drawn;
export const cv = (c: CoreCurve): Value => ({ t: 'crv', c });
export const curvesIn = (v: Given): Curve[] => listOf(v).flatMap((x) => (typeof x !== 'object' ? [] : x.t === 'crv' ? [new Curve(x.c)] : x.t === 'line' ? [new Curve(polyline([x.a, x.b]))] : []));

/* -------------------------------------------------------------------- surfaces -- */

export class SurfacePoints extends Net {
  readonly $n = 'NurbsSurfacePointList';
  constructor(private readonly s: Surface) {
    super();
  }
  get CountU(): number {
    return this.s.s.points.length;
  }
  get CountV(): number {
    return (this.s.s.points[0] as readonly Vec3[]).length;
  }
  $each(): unknown[] {
    return this.s.s.points.flatMap((r, i) => r.map((p, j) => new ControlPoint([...p] as Vec3, this.s.s.weights[i]?.[j])));
  }
  GetControlPoint(i: unknown, j: unknown): ControlPoint {
    const p = this.s.s.points[Number(i)]?.[Number(j)];
    return p
      ? new ControlPoint([...p] as Vec3, this.s.s.weights[Number(i)]?.[Number(j)])
      : (fail('ArgumentOutOfRangeException', `The surface has ${this.CountU} by ${this.CountV} control points.`) as never);
  }
  SetControlPoint(i: unknown, j: unknown, p: unknown): boolean {
    this.GetControlPoint(i, j);
    const s = this.s.s;
    const put = <X>(grid: readonly (readonly X[])[], x: X): X[][] => grid.map((r, a) => r.map((q, b) => (a === Number(i) && b === Number(j) ? x : q)));
    this.s.s = { ...s, points: put(s.points, xyz(p)), weights: p instanceof ControlPoint ? put(s.weights, p.Weight) : s.weights };
    return true;
  }
  SetPoint(i: unknown, j: unknown, p: unknown, y?: unknown, z?: unknown, w?: unknown): boolean {
    const four = p as { $n?: string; X: number; Y: number; Z: number; W: number } | null;
    if (four?.$n === 'Point4d') return this.SetControlPoint(i, j, new ControlPoint(scale([four.X, four.Y, four.Z], 1 / (four.W || 1)), four.W));
    if (z !== undefined) return this.SetControlPoint(i, j, new ControlPoint(scale([n(p), n(y), n(z)], w === undefined ? 1 : 1 / n(w)), w === undefined ? 1 : n(w)));
    return this.SetControlPoint(i, j, new ControlPoint(xyz(p), y === undefined ? 1 : n(y)));
  }
}
export class SurfaceCurvature extends Net {
  readonly $n = 'SurfaceCurvature';
  constructor(private readonly k: ReturnType<typeof surfaceCurvature>) {
    super();
  }
  get Gaussian(): number {
    return this.k.gauss;
  }
  get Mean(): number {
    return this.k.mean;
  }
  get Point(): Point3d {
    return pt(this.k.point);
  }
  get Normal(): Vector3d {
    return vec(this.k.normal);
  }
  Kappa(i: unknown): number {
    return Number(i) ? this.k.k2 : this.k.k1;
  }
  Direction(i: unknown): Vector3d {
    return vec(Number(i) ? this.k.d2 : this.k.d1);
  }
}
/** Of a piece of a plane: the plane, and how far it reaches in it both ways, whatever its parameters are. */
export const PLACED = new WeakMap<CoreSurface, { readonly pl: CorePlane; readonly e: readonly (readonly [number, number])[] }>();
export class Surface extends Shape {
  constructor(
    public s: CoreSurface,
    private readonly kind = 'NurbsSurface',
    /** Of a surface turned round an axis: that it is, and whether what was turned is an arc. */
    readonly arcs: readonly [true, boolean] | null = null,
    /** Of one turned round an axis: the axis, and from what angle to what. */
    readonly turned: { readonly axis: readonly [Vec3, Vec3]; readonly from: number; readonly to: number } | null = null,
  ) {
    super();
  }
  get $n(): string {
    return this.kind;
  }
  $move(m: Matrix): void {
    const own = PLACED.get(this.s);
    this.s = transformSurface(this.s, m);
    // (Only what stays as large and square is still told by the plane it was made in.)
    if (own && Math.abs(growth(m) - 1) < 1e-12) PLACED.set(this.s, { pl: transformPlane(own.pl, m), e: own.e });
  }
  /** One turned round an axis runs evenly with the angle, and along an arc it was drawn from evenly too: to the parameter it is kept with, or back. */
  $atU(t: unknown, to = true): number {
    const c = this.arcs ? this.round(0) : null;
    return c ? evenly(c, n(t), to) : n(t);
  }
  $atV(t: unknown, to = true): number {
    const c = this.arcs?.[1] ? this.round(1) : null;
    return c ? evenly(c, n(t), to) : n(t);
  }
  private readonly lines: { of: CoreSurface | null; c: [CoreCurve | null, CoreCurve | null] } = { of: null, c: [null, null] };
  private round(d: 0 | 1): CoreCurve | null {
    if (this.lines.of !== this.s) {
      const [[u0, u1], [v0, v1]] = [surfaceDomainU(this.s), surfaceDomainV(this.s)];
      const first = (l: CoreCurve[]) => l.find((c) => turning(c) !== null) ?? null;
      this.lines.of = this.s;
      this.lines.c = [first([0, 0.37, 1].map((k) => isoCurveU(this.s, v0 + (v1 - v0) * k))), first([0, 0.37].map((k) => isoCurveV(this.s, u0 + (u1 - u0) * k)))];
    }
    return this.lines.c[d];
  }
  $reach(): Vec3[] {
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(this.s), surfaceDomainV(this.s)];
    return Array.from({ length: 17 }, (_, i) => Array.from({ length: 17 }, (_x, j) => surfacePoint(this.s, u0 + ((u1 - u0) * i) / 16, v0 + ((v1 - v0) * j) / 16))).flat();
  }
  Domain(d: unknown): Interval {
    return new Interval(...(Number(d) ? surfaceDomainV(this.s) : surfaceDomainU(this.s)));
  }
  SetDomain(d: unknown, i: unknown): boolean {
    const { T0, T1 } = interval(i);
    if (!(T1 > T0)) return false;
    const [a, b] = Number(d) ? surfaceDomainV(this.s) : surfaceDomainU(this.s);
    const put = (k: readonly number[]) => k.map((x) => T0 + ((x - a) / (b - a)) * (T1 - T0));
    const own = PLACED.get(this.s);
    this.s = Number(d) ? { ...this.s, knotsV: put(this.s.knotsV) } : { ...this.s, knotsU: put(this.s.knotsU) };
    if (own) PLACED.set(this.s, own);
    return true;
  }
  Degree(d: unknown): number {
    return Number(d) ? this.s.degreeV : this.s.degreeU;
  }
  SpanCount(d: unknown): number {
    return new Set(Number(d) ? this.s.knotsV : this.s.knotsU).size - 1;
  }
  IsClosed(d: unknown): boolean {
    return isClosedCurve(Number(d) ? isoCurveV(this.s, surfaceDomainU(this.s)[0]) : isoCurveU(this.s, surfaceDomainV(this.s)[0]));
  }
  IsPlanar(t: unknown = 1e-6): boolean {
    const p = this.$reach();
    const pl = fitPlane(p);
    return pl !== null && p.every((q) => Math.abs(toPlane(pl, q)[2]) <= n(t));
  }
  /** The plane it lies in: its own when it is a piece of one, else as it stands at its middle. */
  TryGetPlane(out: { v: unknown }, t: unknown = 1e-6): boolean {
    out.v = new Plane();
    if (!this.IsPlanar(t)) return false;
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(this.s), surfaceDomainV(this.s)];
    const placed = this.kind === 'PlaneSurface' ? PLACED.get(this.s) : undefined;
    if (placed) {
      out.v = new Plane(placed.pl);
      return true;
    }
    const own = this.kind === 'PlaneSurface';
    const [u, v] = own ? [u0, v0] : [(u0 + u1) / 2, (v0 + v1) / 2];
    const [o, du, dv] = surfaceDerivs(this.s, u, v);
    if (length(cross(du, dv)) < 1e-300) {
      out.v = new Plane(fitPlane(this.$reach()) ?? undefined);
      return true;
    }
    out.v = new Plane(planeFrom(own ? sub(o, add(scale(du, u0), scale(dv, v0))) : o, du, dv));
    return true;
  }
  get Points(): SurfacePoints {
    return new SurfacePoints(this);
  }
  get OrderU(): number {
    return this.s.degreeU + 1;
  }
  get OrderV(): number {
    return this.s.degreeV + 1;
  }
  PointAt(u: unknown, v: unknown): Point3d {
    return pt(surfacePoint(this.s, this.$atU(u), this.$atV(v)));
  }
  NormalAt(u: unknown, v: unknown): Vector3d {
    return vec(surfaceNormal(this.s, this.$atU(u), this.$atV(v)));
  }
  FrameAt(u: unknown, v: unknown, out: { v: unknown }): boolean {
    const [o, du, dv] = surfaceDerivs(this.s, this.$atU(u), this.$atV(v));
    const z = surfaceNormal(this.s, this.$atU(u), this.$atV(v));
    // Where one of the ways is drawn together to a point, by the other.
    const x = length(du) > 1e-9 * length(dv) ? unit(du) : unit(cross(unit(dv), z));
    out.v = new Plane({ o, x, y: unit(cross(z, x)), z });
    return length(z) > 0.5;
  }
  CurvatureAt(u: unknown, v: unknown): SurfaceCurvature {
    return new SurfaceCurvature(surfaceCurvature(this.s, this.$atU(u), this.$atV(v)));
  }
  ClosestPoint(p: unknown, u: { v: unknown }, v: { v: unknown }): boolean {
    const [a, b] = surfaceClosest(this.s, xyz(p));
    [u.v, v.v] = [this.$atU(a, false), this.$atV(b, false)];
    return true;
  }
  /** The place, and as many rows of derivatives as asked for: by u and by v, then by uu, uv and vv. */
  Evaluate(u: unknown, v: unknown, many: unknown, p: { v: unknown }, d: { v: unknown }): boolean {
    const [x, y] = [this.$atU(u), this.$atV(v)];
    const [o, du, dv] = surfaceDerivs(this.s, x, y);
    p.v = pt(o);
    d.v = [...(n(many) > 0 ? [du, dv] : []), ...(n(many) > 1 ? bendings(this.s, x, y) : [])].map(vec);
    return true;
  }
  /** The curve along which one parameter runs while the other stays: 0 lets u run, 1 lets v. */
  IsoCurve(d: unknown, at: unknown): Curve {
    return new Curve(Number(d) ? isoCurveV(this.s, n(at)) : isoCurveU(this.s, n(at)));
  }
  InterpolatedCurveOnSurface(l: unknown, _tol?: unknown): Curve {
    // Drawn in the surface's own terms, through the places nearest the points.
    const [[u0, u1], [v0, v1]] = [surfaceDomainU(this.s), surfaceDomainV(this.s)];
    const at = points(l).map((p) => surfaceClosest(this.s, p));
    return new Curve(
      curveOnSurface(
        this.s,
        at.map(([u, v]) => [(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)] as const),
      ),
    );
  }
  Offset(d: unknown, _tol?: unknown): Surface {
    return new Surface(offsetSurface(this.s, n(d)));
  }
  Split(d: unknown, at: unknown): unknown[] {
    return splitSurface(this.s, Number(d) ? 'v' : 'u', n(at)).map((s) => new Surface(s));
  }
  Trim(u: unknown, v: unknown): Surface {
    const [a, b] = [interval(u), interval(v)];
    return new Surface(subSurface(this.s, a.Min, a.Max, b.Min, b.Max));
  }
  Extend(side: unknown, by: unknown, _smooth?: unknown): Surface {
    const e = side instanceof NetEnum ? ({ West: 'u0', East: 'u1', South: 'v0', North: 'v1' } as const)[side.name as 'West'] : undefined;
    return new Surface(extendSurface(this.s, e ?? 'u1', n(by)));
  }
  Rebuild(du: unknown, dv: unknown, nu: unknown, nv: unknown): Surface {
    return new Surface(rebuildSurface(this.s, Number(nu), Number(nv), Math.max(Number(du), Number(dv))));
  }
  Transpose(): Surface {
    return new Surface(transposeSurface(this.s));
  }
  Reverse(d: unknown, inPlace: unknown = false): Surface {
    const s = Number(d) ? transposeSurface(flipSurface(transposeSurface(this.s))) : flipSurface(this.s);
    const made = new Surface(s, this.kind === 'RevSurface' ? 'RevSurface' : 'NurbsSurface', this.arcs, this.turned);
    // Its parameter runs from less the end to less the beginning then.
    const { T0, T1 } = this.Domain(d);
    made.SetDomain(d, new Interval(-T1, -T0));
    if (inPlace) this.s = made.s;
    return made;
  }
  ToBrep(): Brep {
    return new Brep(run<OcShape>('fromSurfaces', { surfaces: [this.s] }));
  }
  ToNurbsSurface(): Surface {
    return new Surface(this.s);
  }
  Duplicate(): Surface {
    return new Surface(this.s, this.kind, this.arcs, this.turned);
  }
  override ToString(): string {
    return `Rhino.Geometry.${this.kind}`;
  }
}
/** The second derivatives of a surface: by u twice, by both, by v twice. */
function bendings(s: CoreSurface, u: number, v: number): [Vec3, Vec3, Vec3] {
  const [v0, v1] = surfaceDomainV(s);
  const h = (v1 - v0) * 1e-4;
  // How the first by u changes along v: by steps to both sides, or into the surface where it ends.
  const by = (k: number): Vec3 => surfaceDerivs(s, u, v + k * h)[1];
  const sum = (l: readonly (readonly [number, Vec3])[]): Vec3 =>
    scale(
      l.reduce((t, [k, d]) => add(t, scale(d, k)), [0, 0, 0] as Vec3),
      1 / (12 * h),
    );
  const [low, high] = [v - 2 * h < v0, v + 2 * h > v1];
  const side = low ? 1 : -1;
  const uv =
    low || high
      ? scale(sum([-25, 48, -36, 16, -3].map((k, i) => [k, by(side * i)] as const)), side)
      : sum([
          [1, by(-2)],
          [-8, by(-1)],
          [8, by(1)],
          [-1, by(2)],
        ]);
  return [curveDerivs(isoCurveU(s, v), u, 2)[2] as Vec3, uv, curveDerivs(isoCurveV(s, u), v, 2)[2] as Vec3];
}
export const surfaceOf = (v: unknown): CoreSurface => {
  if (v instanceof Surface) return v.s;
  if (v instanceof Brep && v.b.faces === 1) return (v.Faces.$get(0) as Surface).s;
  if (v instanceof Sphere || v instanceof Cylinder || v instanceof Cone || v instanceof Torus) return v.ToNurbsSurface().s;
  return fail('InvalidCastException', `A surface is needed, not ${said(v)}.`) as never;
};
export const surfaceIn = (v: Given): Surface => {
  const s = listOf(v)[0];
  if (typeof s === 'object' && s.t === 'srf') return new Surface(s.s);
  if (typeof s === 'object' && s.t === 'brep') return new Brep(s.b).Faces.$get(0) as Surface;
  return fail('InvalidOperationException', 'Nothing came of it.') as never;
};

/* ---------------------------------------------------------------------- solids -- */

/** Things found by number: the faces, edges and corners of a solid, or where two curves meet. */
export class Things extends Net {
  constructor(
    readonly $n: string,
    protected readonly list: unknown[],
  ) {
    super();
  }
  get Count(): number {
    return this.list.length;
  }
  $each(): unknown[] {
    return this.list;
  }
  $get(i: unknown): unknown {
    return this.list[Number(i)] ?? fail('ArgumentOutOfRangeException', `Index ${text(i)} is out of range: there are ${this.list.length}.`);
  }
}
export class BrepFace extends Surface {
  constructor(
    s: CoreSurface,
    private readonly b: Brep,
    readonly FaceIndex: number,
  ) {
    super(s, 'BrepFace');
  }
  get IsSurface(): boolean {
    return false;
  }
  UnderlyingSurface(): Surface {
    return new Surface(this.s);
  }
  DuplicateSurface(): Surface {
    return new Surface(this.s);
  }
  DuplicateFace(_shade?: unknown): Brep {
    const b = this.b.b;
    return new Brep(now().once(b, 'explode', () => run<OcShape[]>('explode', { brep: b.brep }))[this.FaceIndex] as OcShape);
  }
  AdjacentEdges(): unknown[] {
    return this.b.$users().flatMap((e, i) => (e.faces.includes(this.FaceIndex) ? [i] : []));
  }
  AdjacentFaces(): unknown[] {
    return [...new Set(this.b.$users().flatMap((e) => (e.faces.includes(this.FaceIndex) ? e.faces : [])))].filter((i) => i !== this.FaceIndex);
  }
  override ToBrep(): Brep {
    return this.DuplicateFace();
  }
  get Brep(): Brep {
    return this.b;
  }
}
export class BrepVertex extends Net {
  readonly $n = 'BrepVertex';
  constructor(
    readonly p: Vec3,
    readonly VertexIndex: number,
    readonly Brep: Brep | null = null,
  ) {
    super();
  }
  get Location(): Point3d {
    return pt(this.p);
  }
}
export class BrepEdge extends Curve {
  constructor(
    c: CoreCurve,
    readonly EdgeIndex: number,
    private readonly faces: number[],
    readonly Brep: Brep | null = null,
  ) {
    super(c, 'BrepEdge');
  }
  AdjacentFaces(): unknown[] {
    return [...this.faces];
  }
  get Valence(): NetEnum {
    const k = this.faces.length;
    return new NetEnum('EdgeAdjacency', k === 1 ? 'Naked' : k === 2 ? 'Interior' : k ? 'NonManifold' : 'None', Math.min(k, 3));
  }
}
/** The lists of a Brep's parts, which can be added to. */
export class BrepFaces extends Things {
  constructor(
    readonly b: Brep,
    list: unknown[],
  ) {
    super('BrepFaceList', list);
  }
}
export class BrepEdges extends Things {
  constructor(
    readonly b: Brep,
    list: unknown[],
  ) {
    super('BrepEdgeList', list);
  }
}
export class BrepVertices extends Things {
  constructor(
    readonly b: Brep,
    list: unknown[],
  ) {
    super('BrepVertexList', list);
  }
}
type Told = { v: unknown };
/** A piece of a shape by its kind and number; the kinds are put in place by what comes after this. */
export const PART_OF: { of: (kind: string, i: number) => unknown } = { of: () => null };
const partOf = (kind: string, i: number): unknown => PART_OF.of(kind, i);
export class Brep extends Shape {
  readonly $n: string = 'Brep';
  private made: OcShape | null;
  /** What it is put together from, when that was done by hand. */
  private built: Pieces | null = null;
  constructor(b: OcShape | null = null) {
    super();
    this.made = b;
    if (!b) this.built = new Pieces();
  }
  private readonly how = new Map<string, Seen>();
  private again(what: string): void {
    const had = this.how.get(what);
    if (had) modeller?.pass(had);
  }
  get b(): OcShape {
    if (!this.made) this.made = now().kept(this.how, 'made', () => this.$make());
    else this.again('made');
    return this.made;
  }
  set b(b: OcShape) {
    [this.made, this.built] = [b, null];
    this.how.clear();
  }
  protected $make(): OcShape {
    const { built } = this;
    if (!built?.faces.length) return fail('InvalidOperationException', 'The Brep has no faces yet.') as never;
    const parts = built.parts();
    return run<OcShape>('fromParts', { parts, tolerance: 1e-3 });
  }
  /** Its corners, edges, trims, loops and faces: to be read, not changed. */
  $pieces(): Pieces {
    if (this.built) {
      this.again('built');
      return this.built;
    }
    const { b } = this;
    return now().once(b, 'pieces', () => Pieces.of(run<BrepParts>('toParts', { brep: b.brep })));
  }
  /** The same, to be changed: the shape is made anew from it when it is next asked for. */
  $change(): Pieces {
    if (!this.built) this.built = now().kept(this.how, 'built', () => this.$pieces().copy());
    else this.again('built');
    this.made = null;
    this.how.delete('made');
    return this.built;
  }
  get $byHand(): boolean {
    return this.built !== null && this.made === null;
  }
  $move(m: Matrix): void {
    this.b = run<OcShape>('transform', { brep: this.b.brep, matrix: m });
  }
  $reach(): Vec3[] {
    const v = this.b.mesh.vertices;
    return Array.from({ length: v.length / 3 }, (_, i): Vec3 => [v[3 * i] as number, v[3 * i + 1] as number, v[3 * i + 2] as number]);
  }
  override GetBoundingBox(how: unknown = true, whole?: { v: unknown }): BoundingBox {
    if (how instanceof Plane || how instanceof Transform) return super.GetBoundingBox(how, whole);
    const p = this.$properties();
    return new BoundingBox(p.min, p.max);
  }
  $users(): { faces: number[]; start: Vec3 | null; end: Vec3 | null; curve: CoreCurve }[] {
    const b = this.b;
    return now().once(b, 'users', () => run('edgeUsers', { brep: b.brep }));
  }
  $properties(): { volume: number; volumeCentre: Vec3 | null; area: number; areaCentre: Vec3 | null; min: Vec3; max: Vec3 } {
    const b = this.b;
    return now().once(b, 'properties', () => run('properties', { item: { brep: b.brep } }));
  }
  get Faces(): Things {
    if (this.$byHand) {
      const p = this.$pieces();
      return new BrepFaces(
        this,
        p.faces.map((f, i) => new BrepFace(p.surfaces[f.surface] as CoreSurface, this, i)),
      );
    }
    const b = this.b;
    const s = now().once(b, 'faces', () => run<CoreSurface[]>('untrim', { item: { brep: b.brep } }));
    return new BrepFaces(
      this,
      s.map((k, i) => new BrepFace(k, this, i)),
    );
  }
  get Edges(): Things {
    if (this.$byHand) {
      const p = this.$pieces();
      return new BrepEdges(
        this,
        p.edges.map((e, i) => new BrepEdge(p.curves[e.curve] as CoreCurve, i, [...new Set(p.usersOf(i).map((t) => (p.loops[(p.trims[t] as PieceTrim).loop] as PieceLoop).face))], this)),
      );
    }
    return new BrepEdges(
      this,
      this.$users().map((e, i) => new BrepEdge(e.curve, i, e.faces, this)),
    );
  }
  get Vertices(): Things {
    if (this.$byHand) {
      return new BrepVertices(
        this,
        this.$pieces().vertices.map((p, i) => new BrepVertex(p, i, this)),
      );
    }
    const out: Vec3[] = [];
    for (const e of this.$users()) for (const p of [e.start, e.end]) if (p && !out.some((q) => dist(p, q) < 1e-7)) out.push(p);
    return new BrepVertices(
      this,
      out.map((p, i) => new BrepVertex(p, i, this)),
    );
  }
  get Surfaces(): Things {
    return this.Faces;
  }
  get IsSolid(): boolean {
    return this.b.solid;
  }
  get IsManifold(): boolean {
    return this.$users().every((e) => e.faces.length <= 2);
  }
  get IsSurface(): boolean {
    return this.b.faces === 1;
  }
  get SolidOrientation(): NetEnum {
    return new NetEnum('BrepSolidOrientation', this.b.solid ? 'Outward' : 'None', this.b.solid ? 1 : 0);
  }
  GetArea(..._a: unknown[]): number {
    return this.b.area;
  }
  GetVolume(..._a: unknown[]): number {
    return this.b.volume;
  }
  DuplicateBrep(): Brep {
    return new Brep(this.b);
  }
  Duplicate(): Brep {
    return new Brep(this.b);
  }
  ToBrep(_kinks?: unknown): Brep {
    return new Brep(this.b);
  }
  DuplicateSubBrep(faces: unknown): Brep {
    const b = this.b;
    const all = now().once(b, 'explode', () => run<OcShape[]>('explode', { brep: b.brep }));
    return joinBreps(each(faces).map((i) => new Brep(all[Number(i)] as OcShape)))[0] as Brep;
  }
  DuplicateEdgeCurves(naked: unknown = false): unknown[] {
    return this.$users()
      .filter((e) => !naked || e.faces.length === 1)
      .map((e) => new Curve(e.curve));
  }
  /** Those round the outside of faces, those round holes in them, or both. */
  DuplicateNakedEdgeCurves(outer: unknown = true, inner: unknown = true): unknown[] {
    if (outer !== false && inner !== false) return this.DuplicateEdgeCurves(true);
    return (this as unknown as { $nakedOf(type: number): unknown[] }).$nakedOf(outer !== false ? 1 : 2);
  }
  DuplicateVertices(): unknown[] {
    return this.Vertices.$each().map((v) => (v as BrepVertex).Location);
  }
  /** Its holes closed with flat faces; null when there is none that can be. */
  CapPlanarHoles(_t?: unknown): Brep | null {
    try {
      return brepFrom(component('caps', this.$value())[0]);
    } catch (e) {
      if (e instanceof Wait) throw e;
      return null;
    }
  }
  $value(): Value {
    return { t: 'brep', b: this.b };
  }
  /** The nearest place on it.  In Rhino's longer form also what it lies on, its two parameters there, and which way that looks. */
  ClosestPoint(p: unknown, ...more: unknown[]): unknown {
    const r = run<{ point: Vec3; distance: number; face: number }>('nearest', { item: { brep: this.b.brep }, point: xyz(p) });
    if (!more.length) return pt(r.point);
    const [at, ci, s, t, most, normal] = more as [Told, Told, Told, Told, unknown, Told];
    at.v = pt(r.point);
    if (n(most ?? 0) > 0 && r.distance > n(most)) return false;
    const near = 1e-7 * Math.max(1, ...r.point.map(Math.abs));
    const vertex = (this.Vertices.$each() as BrepVertex[]).findIndex((v) => dist(xyz(v.Location), r.point) <= near);
    const edges = this.Edges.$each() as Curve[];
    const edge = edges.findIndex((e) => dist(curvePoint(e.c, closestParam(e.c, r.point)), r.point) <= near);
    const face = r.face >= 0 ? (this.Faces.$get(r.face) as BrepFace) : null;
    const [u, v] = face ? surfaceClosest(face.s, r.point) : [UNSET, UNSET];
    [s.v, t.v] = [u, v];
    normal.v = face ? face.NormalAt(u, v) : new Vector3d();
    if (vertex >= 0) ci.v = partOf('BrepVertex', vertex);
    else if (edge >= 0) {
      const e = edges[edge] as Curve;
      const k = closestParam(e.c, r.point);
      ci.v = partOf('BrepEdge', edge);
      [s.v, t.v] = [e.$out(k), 0];
      // (Of an edge it is the way the edge runs.)
      normal.v = vec(curveTangent(e.c, k));
    } else ci.v = partOf('BrepFace', r.face);
    return true;
  }
  /** (Within the tolerance of its skin a point is in it, unless only what is truly within counts.) */
  IsPointInside(p: unknown, tol?: unknown, strict?: unknown): boolean {
    const r = run<{ inside: boolean; distance: number }>('nearest', { item: { brep: this.b.brep }, point: xyz(p) });
    return tol !== undefined && this.IsSolid && r.distance <= n(tol) ? strict !== true : r.inside;
  }
  /** By solids, surfaces or curves; curves drawn out through it along a direction when one is told. */
  Split(by: unknown, ...more: unknown[]): unknown[] {
    const raised = more.find((x): x is { v: unknown } => x !== null && typeof x === 'object' && !(x instanceof Net) && 'v' in x);
    if (raised) raised.v = false;
    const way = more.find((x): x is Vector3d => x instanceof Vector3d);
    let cutters = canEach(by) && !(by instanceof Polyline) ? each(by) : [by];
    if (way) {
      const d = unit(xyz(way));
      const size = (l: readonly Vec3[]) => Math.max(...l.map((q) => Math.abs(dot(q, d))));
      cutters = cutters.map((k) => {
        if (!isCurved(k)) return k;
        const c = curveOf(k);
        const far = 2 * (size(this.$reach()) + size(c.points)) + 1;
        return new Surface(extrude({ ...c, points: c.points.map((q) => sub(q, scale(d, far))) }, scale(d, 2 * far))).ToBrep();
      });
    }
    try {
      return brepsIn(
        component(
          'i.splitmany',
          this.$value(),
          cutters.map((k) => (isCurved(k) ? cv(curveOf(k)) : brepOf(k).$value())),
        )[0],
      );
    } catch (e) {
      if (e instanceof Wait) throw e;
      // Cutters that miss it leave it as it is.
      return [this.DuplicateBrep()];
    }
  }
  /** The parts of its skin that lie inside a solid, or behind a plane (its normal shows the side cut away); the cuts are left open. */
  Trim(by: unknown, _tol?: unknown): unknown[] {
    let cutter = by;
    if (by instanceof Plane) {
      const size = 4 * Math.max(1, ...this.$reach().map((p) => dist(p, by.o)));
      cutter = new Box(by, new Interval(-size, size), new Interval(-size, size), new Interval(-size, 0)).ToBrep();
    }
    return run<{ shapes: OcShape[] }>('trimWithin', { target: { brep: this.b.brep }, cutters: [{ brep: brepOf(cutter).b.brep }], inside: true }).shapes.map((b) => new Brep(b));
  }
  /** All of them, those round one face, or two: by how many numbers are told. */
  MergeCoplanarFaces(...a: unknown[]): boolean {
    const only = a.length === 3 ? [Number(a[0])] : a.length === 4 ? [Number(a[0]), Number(a[1])] : undefined;
    const r = run<{ shape: OcShape; before: number; after: number }>('mergeFaces', { brep: this.b.brep, only });
    this.b = r.shape;
    return r.after < r.before;
  }
  Flip(): void {
    this.b = run<OcShape>('reverse', { brep: this.b.brep });
  }
  Join(o: unknown, _tol?: unknown, _compact?: unknown): boolean {
    const made = joinBreps([this, brepOf(o)]);
    if (made.length !== 1) return false;
    this.b = (made[0] as Brep).b;
    return true;
  }
  Compact(): void {
    // Nothing is left over in it.
  }
  override ToString(): string {
    return 'Rhino.Geometry.Brep';
  }
}
export const brepsIn = (v: Given): Brep[] => listOf(v).flatMap((x) => (typeof x !== 'object' ? [] : x.t === 'brep' ? [new Brep(x.b)] : x.t === 'srf' ? [new Surface(x.s).ToBrep()] : []));
export const brepFrom = (v: Given): Brep => brepsIn(v)[0] ?? (fail('InvalidOperationException', 'Nothing came of it.') as never);
export function brepOf(v: unknown): Brep {
  if (v instanceof Brep) return v;
  if (v instanceof Surface || v instanceof Box || v instanceof BoundingBox || v instanceof Sphere || v instanceof Cylinder || v instanceof Cone || v instanceof Torus || v instanceof SubD)
    return v.ToBrep();
  return fail('InvalidCastException', `A Brep is needed, not ${said(v)}.`) as never;
}
export const solids = (v: unknown): Value[] => (canEach(v) ? each(v) : [v]).map((x) => brepOf(x).$value());
export const joinBreps = (list: readonly unknown[], tolerance = 1e-3): Brep[] =>
  run<{ shape: OcShape }[]>('join', { items: list.map((b) => ({ brep: brepOf(b).b.brep })), tolerance }).map((r) => new Brep(r.shape));
/** Closed flat curves filled. */
export const planar = (v: unknown): Brep[] => brepsIn(component('b.boundary', curvesOf(v).map(cv))[0]);

/** A subdivision surface. */
export class SubD extends Shape {
  readonly $n = 'SubD';
  constructor(public v: Extract<Value, { t: 'subd' }>) {
    super();
  }
  $move(m: Matrix): void {
    const x = component('t.apply', this.v, { t: 'xform', m })[0] as Value;
    this.v = x as Extract<Value, { t: 'subd' }>;
  }
  $reach(): Vec3[] {
    return polyOfValue(this.v).vertices.map((p) => [...p] as Vec3);
  }
  ToBrep(_o?: unknown): Brep {
    return brepFrom(component('sd.tobrep', this.v)[0]);
  }
  Duplicate(): SubD {
    return new SubD(this.v);
  }
}

/* ---------------------------------------------------------------------- meshes -- */

export class MeshFace extends Net {
  readonly $n = 'MeshFace';
  constructor(public v: number[] = [0, 0, 0]) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): MeshFace {
    return new MeshFace([...this.v]);
  }
  override $eq(o: unknown): boolean {
    return o instanceof MeshFace && o.v.join() === this.v.join();
  }
  get A(): number {
    return this.v[0] as number;
  }
  get B(): number {
    return this.v[1] as number;
  }
  get C(): number {
    return this.v[2] as number;
  }
  /** Of a triangle the fourth corner is the third again. */
  get D(): number {
    return this.v[3] ?? (this.v[2] as number);
  }
  $get(i: unknown): number {
    return [this.A, this.B, this.C, this.D][Number(i)] ?? (fail('IndexOutOfRangeException', 'A face has corners 0 to 3.') as never);
  }
  get IsTriangle(): boolean {
    return this.v.length < 4;
  }
  get IsQuad(): boolean {
    return this.v.length === 4;
  }
  Flip(): MeshFace {
    return new MeshFace([...this.v].reverse());
  }
  override ToString(): string {
    return this.IsQuad ? `Q(${this.v.join(', ')})` : `T(${this.v.join(', ')})`;
  }
}
export class MeshPart extends Net {
  constructor(
    readonly $n: string,
    readonly m: Mesh,
    private readonly size: () => number,
    readonly read: (i: number) => unknown,
  ) {
    super();
  }
  get Count(): number {
    return this.size();
  }
  $each(): unknown[] {
    return Array.from({ length: this.size() }, (_, i) => this.read(i));
  }
  $get(i: unknown): unknown {
    const k = Number(i);
    return k >= 0 && k < this.size() ? this.read(k) : fail('ArgumentOutOfRangeException', `Index ${text(i)} is out of range: there are ${this.size()}.`);
  }
}
export class MeshVertices extends MeshPart {
  Add(x: unknown, y?: unknown, z?: unknown): number {
    this.m.v.push(y === undefined ? xyz(x) : [n(x), n(y), n(z)]);
    return this.m.v.length - 1;
  }
  AddVertices(list: unknown): void {
    for (const p of points(list)) this.m.v.push(p);
  }
  SetVertex(i: unknown, x: unknown, y?: unknown, z?: unknown): boolean {
    if (Number(i) > this.m.v.length || Number(i) < 0) return false;
    this.m.v[Number(i)] = y === undefined ? xyz(x) : [n(x), n(y), n(z)];
    return true;
  }
  $set(i: unknown, p: unknown): void {
    this.$get(i);
    this.SetVertex(i, p);
  }
  Point3dAt(i: unknown): unknown {
    return this.$get(i);
  }
  ToPoint3dArray(): unknown[] {
    return this.m.v.map(pt);
  }
  GetVertexFaces(i: unknown): unknown[] {
    return this.m.f.flatMap((f, k) => (f.includes(Number(i)) ? [k] : []));
  }
  GetConnectedVertices(i: unknown): unknown[] {
    return [...new Set(this.m.f.flatMap((f) => f.flatMap((k, j) => (k === Number(i) ? [f[(j + 1) % f.length] as number, f[(j + f.length - 1) % f.length] as number] : []))))];
  }
  /** Corners in one place made one: whatever their normals and colours are, or only where those are alike.  (True when there were any.) */
  CombineIdentical(normals: unknown = true, colours: unknown = true): boolean {
    const was = this.m.v.length;
    if (normals !== false && colours !== false) this.m.$weld(1e-9);
    else {
      const [own, hue] = [this.m.Normals.$each().map(xyz), this.m.colours];
      const mark = (i: number): string => `${normals === false ? (own[i] as Vec3).map((x) => Math.round(x * 1e6)).join() : ''};${colours === false && hue[i] ? (hue[i] as Color).ToString() : ''}`;
      this.m.$weld(1e-9, mark);
    }
    return this.m.v.length < was;
  }
  CullUnused(): number {
    const used = [...new Set(this.m.f.flat())].sort((a, b) => a - b);
    const map = new Map(used.map((k, i) => [k, i]));
    const was = this.m.v.length;
    if (this.m.colours.length === was) this.m.colours = used.map((k) => this.m.colours[k] as Color);
    this.m.v = used.map((k) => this.m.v[k] as Vec3);
    this.m.f = this.m.f.map((f) => f.map((k) => map.get(k) as number));
    return was - this.m.v.length;
  }
  Clear(): void {
    this.m.v = [];
  }
}
export class MeshFaces extends MeshPart {
  private made(a: unknown, b?: unknown, c?: unknown, d?: unknown): number[] {
    return a instanceof MeshFace ? [...a.v] : d === undefined || d === c ? [Number(a), Number(b), Number(c)] : [Number(a), Number(b), Number(c), Number(d)];
  }
  /** (One whose corners are not all different is not taken.) */
  AddFace(a: unknown, b?: unknown, c?: unknown, d?: unknown): number {
    const f = this.made(a, b, c, d);
    if (new Set(f).size < f.length || f.some((k) => !(k >= 0))) return -1;
    return this.m.f.push(f) - 1;
  }
  AddFaces(list: unknown): void {
    for (const f of each(list)) this.AddFace(f);
  }
  SetFace(i: unknown, a: unknown, b?: unknown, c?: unknown, d?: unknown): boolean {
    this.$get(i);
    const f = this.made(a, b, c, d);
    if (new Set(f).size < f.length || f.some((k) => !(k >= 0))) return false;
    this.m.f[Number(i)] = f;
    return true;
  }
  $set(i: unknown, f: unknown): void {
    this.SetFace(i, f);
  }
  GetFace(i: unknown): unknown {
    return this.$get(i);
  }
  GetFaceVertices(i: unknown, a: { v: unknown }, b: { v: unknown }, c: { v: unknown }, d: { v: unknown }): boolean {
    const f = this.$get(i) as MeshFace;
    [a.v, b.v, c.v, d.v] = [f.A, f.B, f.C, f.D].map((k) => pt(this.m.v[k] as Vec3));
    return true;
  }
  GetFaceCenter(i: unknown): Point3d {
    const f = (this.$get(i) as MeshFace).v;
    return pt(
      scale(
        f.reduce<Vec3>((s, k) => add(s, this.m.v[k] as Vec3), [0, 0, 0]),
        1 / f.length,
      ),
    );
  }
  /** Faces that share an edge with one. */
  AdjacentFaces(i: unknown): unknown[] {
    const mine = new Set((this.$get(i) as MeshFace).v);
    return this.m.f.flatMap((f, k) => (k !== Number(i) && f.filter((x) => mine.has(x)).length >= 2 ? [k] : []));
  }
  get QuadCount(): number {
    return this.m.f.filter((f) => f.length === 4).length;
  }
  get TriangleCount(): number {
    return this.m.f.filter((f) => f.length === 3).length;
  }
  RemoveAt(i: unknown, compact?: unknown): void {
    this.$get(i);
    this.m.f.splice(Number(i), 1);
    if (compact !== false) this.m.Vertices.CullUnused();
  }
  /** (Corners no face uses any more go too, unless they are to stay.) */
  DeleteFaces(list: unknown, compact?: unknown): number {
    const gone = new Set(each(list).map(Number));
    const was = this.m.f.length;
    this.m.f = this.m.f.filter((_, i) => !gone.has(i));
    if (compact !== false) this.m.Vertices.CullUnused();
    return was - this.m.f.length;
  }
  CullDegenerateFaces(): number {
    const was = this.m.f.length;
    this.m.f = this.m.f.filter((f) => new Set(f).size > 2);
    return was - this.m.f.length;
  }
  ConvertQuadsToTriangles(): boolean {
    this.m.f = this.m.f.flatMap((f) => (f.length === 4 ? [[f[0], f[1], f[2]] as number[], [f[0], f[2], f[3]] as number[]] : [f]));
    return true;
  }
  Clear(): void {
    this.m.f = [];
  }
}
/** Normals, worked out afresh from the faces whenever they are asked for. */
export class MeshNormals extends MeshPart {
  ComputeNormals(): boolean {
    return true;
  }
  ComputeFaceNormals(): boolean {
    return true;
  }
  UnitizeNormals(): boolean {
    return true;
  }
  UnitizeFaceNormals(): boolean {
    return true;
  }
}
export class MeshColours extends MeshPart {
  Add(r: unknown, g?: unknown, b?: unknown): number {
    this.m.colours.push(r instanceof Color ? r : new Color(255, Number(r), Number(g), Number(b)));
    return this.m.colours.length - 1;
  }
  SetColor(i: unknown, r: unknown, g?: unknown, b?: unknown): boolean {
    this.m.colours[Number(i)] = r instanceof Color ? r : new Color(255, Number(r), Number(g), Number(b));
    return true;
  }
  SetColors(list: unknown): boolean {
    this.m.colours = each(list) as Color[];
    return true;
  }
  AppendColors(list: unknown): boolean {
    this.m.colours.push(...(each(list) as Color[]));
    return true;
  }
  $set(i: unknown, c: unknown): void {
    this.SetColor(i, c);
  }
  CreateMonotoneMesh(c: unknown): boolean {
    this.m.colours = this.m.v.map(() => c as Color);
    return true;
  }
  Clear(): void {
    this.m.colours = [];
  }
}
/** Two numbers that belong together. */
export class IndexPair extends Net {
  readonly $n = 'IndexPair';
  constructor(
    readonly I: number,
    readonly J: number,
  ) {
    super();
  }
  $get(i: unknown): number {
    return Number(i) ? this.J : this.I;
  }
}
/** Corners and edges of a mesh as they are in space: corners at one place are one. */
export class Topology {
  readonly at: number[] = [];
  readonly places: number[] = [];
  readonly edges: { a: number; b: number; faces: number[] }[] = [];
  private readonly found = new Map<string, number>();
  constructor(readonly m: Mesh) {
    const seen = new Map<string, number>();
    for (const [i, p] of m.v.entries()) {
      const k = p.map((x) => Math.round(x / 1e-9)).join();
      let t = seen.get(k);
      if (t === undefined) {
        t = this.places.push(i) - 1;
        seen.set(k, t);
      }
      this.at.push(t);
    }
    for (const [f, c] of m.f.entries())
      for (const [j, v] of c.entries()) {
        const [a, b] = [this.at[v] as number, this.at[c[(j + 1) % c.length] as number] as number];
        if (a === b) continue;
        const k = this.key(a, b);
        const e = this.found.get(k);
        if (e === undefined) this.found.set(k, this.edges.push({ a: Math.min(a, b), b: Math.max(a, b), faces: [f] }) - 1);
        else this.edges[e]?.faces.push(f);
      }
    // In the order openNURBS keeps them: by the lower of their two ends, then by the other.
    this.edges.sort((x, y) => x.a - y.a || x.b - y.b);
    for (const [i, e] of this.edges.entries()) this.found.set(this.key(e.a, e.b), i);
  }
  private key(a: number, b: number): string {
    return `${Math.min(a, b)},${Math.max(a, b)}`;
  }
  edge(a: number, b: number): number {
    return this.found.get(this.key(a, b)) ?? -1;
  }
}
export class TopologyVertices extends MeshPart {
  constructor(
    m: Mesh,
    private readonly t: Topology,
  ) {
    super(
      'MeshTopologyVertexList',
      m,
      () => t.places.length,
      (i) => pt(m.v[t.places[i] as number] as Vec3),
    );
  }
  TopologyVertexIndex(i: unknown): number {
    return this.t.at[Number(i)] ?? -1;
  }
  MeshVertexIndices(i: unknown): unknown[] {
    return this.t.at.flatMap((k, j) => (k === Number(i) ? [j] : []));
  }
  ConnectedTopologyVertices(i: unknown, _sorted?: unknown): unknown[] {
    return this.t.edges.flatMap((e) => (e.a === Number(i) ? [e.b] : e.b === Number(i) ? [e.a] : []));
  }
  ConnectedFaces(i: unknown): unknown[] {
    return this.m.f.flatMap((f, k) => (f.some((v) => this.t.at[v] === Number(i)) ? [k] : []));
  }
  ConnectedEdges(i: unknown): unknown[] {
    return this.t.edges.flatMap((e, k) => (e.a === Number(i) || e.b === Number(i) ? [k] : []));
  }
  ConnectedEdgesCount(i: unknown): number {
    return this.ConnectedEdges(i).length;
  }
  SortEdges(): boolean {
    return true;
  }
}
export class TopologyEdges extends MeshPart {
  constructor(
    m: Mesh,
    private readonly t: Topology,
  ) {
    super(
      'MeshTopologyEdgeList',
      m,
      () => t.edges.length,
      (i) => i,
    );
  }
  private one(i: unknown): Topology['edges'][number] {
    this.$get(i);
    return this.t.edges[Number(i)] as Topology['edges'][number];
  }
  private place(i: number): Vec3 {
    return this.m.v[this.t.places[i] as number] as Vec3;
  }
  EdgeLine(i: unknown): Line {
    const e = this.one(i);
    return new Line(this.place(e.a), this.place(e.b));
  }
  GetTopologyVertices(i: unknown): IndexPair {
    const e = this.one(i);
    return new IndexPair(e.a, e.b);
  }
  /** The faces at an edge; and of each, when asked, whether it runs along the edge the way the edge runs. */
  GetConnectedFaces(i: unknown, way?: { v: unknown }): unknown[] {
    const e = this.one(i);
    if (way)
      way.v = e.faces.map((f) => {
        const c = this.m.f[f] as number[];
        return c.some((v, j) => this.t.at[v] === e.a && this.t.at[c[(j + 1) % c.length] as number] === e.b);
      });
    return [...e.faces];
  }
  GetEdgeIndex(a: unknown, b: unknown): number {
    return this.t.edge(Number(a), Number(b));
  }
  GetEdgesForFace(i: unknown, way?: { v: unknown }): unknown[] {
    const c = this.m.f[Number(i)] ?? [];
    const all = c.map((v, j) => this.t.edge(this.t.at[v] as number, this.t.at[c[(j + 1) % c.length] as number] as number));
    if (way) way.v = all.map((k, j) => this.t.edges[k]?.a === this.t.at[c[j] as number]);
    return all;
  }
}
export class Mesh extends Shape {
  readonly $n = 'Mesh';
  v: Vec3[] = [];
  f: number[][] = [];
  colours: Color[] = [];
  static of(v: Value): Mesh {
    const m = new Mesh();
    const p = polyOfValue(v);
    m.v = p.vertices.map((q) => [...q] as Vec3);
    m.f = p.faces.map((k) => [...k]);
    const rgb = typeof v === 'object' && v.t === 'mesh' ? v.colours : undefined;
    const part = (x: number | undefined) => Math.round((x ?? 0) * 255);
    if (rgb) m.colours = m.v.map((_, i) => new Color(255, part(rgb[3 * i]), part(rgb[3 * i + 1]), part(rgb[3 * i + 2])));
    return m;
  }
  static from(t: TriMesh): Mesh {
    return Mesh.of({ t: 'mesh', m: t });
  }
  $value(): Value {
    for (const f of this.f) for (const i of f) if (!(i >= 0 && i < this.v.length)) fail('InvalidOperationException', `A face of the mesh asks for vertex ${i}, and there are ${this.v.length}.`);
    return polyValue({ vertices: this.v, faces: this.f }, this.colours.length === this.v.length && this.v.length ? this.colours.flatMap((c) => [c.R / 255, c.G / 255, c.B / 255]) : undefined);
  }
  $tri(): TriMesh {
    return trianglesOf(this.$value()) as TriMesh;
  }
  $put(v: Value | readonly Value[] | undefined): void {
    const s = Mesh.of(listOf(v)[0] as Value);
    [this.v, this.f, this.colours] = [s.v, s.f, s.colours];
  }
  $move(m: Matrix): void {
    this.v = this.v.map((p) => applyMatrix(m, p));
    if (new Transform(m).Determinant < 0) this.f = this.f.map((f) => [...f].reverse());
  }
  $reach(): Vec3[] {
    return this.v;
  }
  $weld(t: number, mark?: (i: number) => string): void {
    const kept: Vec3[] = [];
    const colours: Color[] = [];
    const seen = new Map<string, number>();
    const map = this.v.map((p, i) => {
      const key = p.map((x) => Math.round(x / t)).join() + (mark ? mark(i) : '');
      const at = seen.get(key) ?? kept.push(p) - 1;
      if (!seen.has(key) && this.colours[i]) colours.push(this.colours[i]);
      seen.set(key, at);
      return at;
    });
    this.v = kept;
    this.f = this.f.map((f) => f.map((i) => map[i] as number)).filter((f) => new Set(f).size > 2);
    this.colours = colours.length === kept.length ? colours : [];
  }
  private across(i: number): Vec3 {
    const f = this.f[i] as number[];
    const [a, b, c] = [this.v[f[0] as number], this.v[f[1] as number], this.v[f[2] as number]] as [Vec3, Vec3, Vec3];
    const d = f[3] === undefined ? null : (this.v[f[3]] as Vec3);
    const k = d ? cross(sub(c, a), sub(d, b)) : cross(sub(b, a), sub(c, a));
    return length(k) < 1e-300 ? [0, 0, 1] : unit(k);
  }
  get Vertices(): MeshVertices {
    return new MeshVertices(
      'MeshVertexList',
      this,
      () => this.v.length,
      (i) => pt(this.v[i] as Vec3),
    );
  }
  get Faces(): MeshFaces {
    return new MeshFaces(
      'MeshFaceList',
      this,
      () => this.f.length,
      (i) => new MeshFace([...(this.f[i] as number[])]),
    );
  }
  get FaceNormals(): MeshNormals {
    return new MeshNormals(
      'MeshFaceNormalList',
      this,
      () => this.f.length,
      (i) => vec(this.across(i)),
    );
  }
  get Normals(): MeshNormals {
    let sum: Vec3[] | null = null;
    return new MeshNormals(
      'MeshVertexNormalList',
      this,
      () => this.v.length,
      (i) => {
        if (!sum) {
          sum = this.v.map(() => [0, 0, 0] as Vec3);
          for (const [k, f] of this.f.entries()) for (const j of f) sum[j] = add(sum[j] as Vec3, this.across(k));
        }
        const s = sum[i] as Vec3;
        return vec(length(s) < 1e-300 ? [0, 0, 1] : unit(s));
      },
    );
  }
  get VertexColors(): MeshColours {
    return new MeshColours(
      'MeshVertexColorList',
      this,
      () => this.colours.length,
      (i) => this.colours[i],
    );
  }
  get TopologyVertices(): TopologyVertices {
    return new TopologyVertices(this, new Topology(this));
  }
  get TopologyEdges(): TopologyEdges {
    return new TopologyEdges(this, new Topology(this));
  }
  get IsClosed(): boolean {
    return isClosedMesh(weld(this.$tri(), 1e-9));
  }
  get DisjointMeshCount(): number {
    return this.SplitDisjointPieces().length;
  }
  Compact(): boolean {
    this.Vertices.CullUnused();
    return true;
  }
  RebuildNormals(): void {
    // Normals are always worked out from the faces.
  }
  Append(o: unknown): void {
    for (const m of canEach(o) ? each(o) : [o]) {
      const x = meshOf(m);
      const at = this.v.length;
      const coloured = this.colours.length === at && x.colours.length === x.v.length;
      this.v.push(...x.v);
      this.f.push(...x.f.map((f) => f.map((i) => i + at)));
      if (coloured) this.colours.push(...x.colours);
      else this.colours = [];
    }
  }
  Weld(_angle: unknown): void {
    this.$weld(1e-9);
  }
  /** How many faces look the other way than their neighbours; they are turned, unless they are only to be counted. */
  UnifyNormals(count?: unknown): number {
    const t = new Topology(this);
    const turn = new Array<boolean | undefined>(this.f.length).fill(undefined);
    const runs = (f: number, a: number, b: number): boolean => {
      const c = this.f[f] as number[];
      return c.some((v, j) => t.at[v] === a && t.at[c[(j + 1) % c.length] as number] === b);
    };
    const sides = this.f.map(() => [] as number[]);
    for (const [i, e] of t.edges.entries()) for (const f of e.faces) sides[f]?.push(i);
    for (const first of this.f.keys()) {
      if (turn[first] !== undefined) continue;
      turn[first] = false;
      const part = [first];
      let shut = true;
      for (const f of part)
        for (const i of sides[f] as number[]) {
          const e = t.edges[i] as Topology['edges'][number];
          if (e.faces.length !== 2) shut = false;
          for (const g of e.faces) {
            if (g === f || turn[g] !== undefined) continue;
            // (Two that are at one go along their edge in opposite directions.)
            turn[g] = runs(f, e.a, e.b) === runs(g, e.a, e.b) ? !turn[f] : turn[f];
            part.push(g);
          }
        }
      // A closed one is to look outwards; of an open one the fewer faces are turned.
      const volume = part.reduce((s, f) => {
        const c = (turn[f] ? [...(this.f[f] as number[])].reverse() : (this.f[f] as number[])).map((i) => this.v[i] as Vec3);
        return s + c.slice(2).reduce((x, p, i) => x + dot(c[0] as Vec3, cross(c[i + 1] as Vec3, p)), 0);
      }, 0);
      if (shut ? volume < 0 : part.filter((f) => turn[f]).length * 2 > part.length) for (const f of part) turn[f] = !turn[f];
    }
    if (count !== true) this.f = this.f.map((f, i) => (turn[i] ? [...f].reverse() : f));
    return turn.filter(Boolean).length;
  }
  /** Which of these are to be turned round: the normals kept at its corners, those of its faces, and the faces themselves. */
  Flip(corners: unknown = true, sides: unknown = true, faces: unknown = true, ..._a: unknown[]): void {
    const own = this as unknown as { $turned?(corners: boolean, sides: boolean): void };
    own.$turned?.(corners !== false, sides !== false);
    if (faces !== false) this.f = this.f.map((f) => [...f].reverse());
  }
  /**
   * Every corner drawn towards the middle of those round it: all of them or some, so many times,
   * in the directions told, of the world or of a plane; the open edges held or not.
   */
  Smooth(...a: unknown[]): boolean {
    const some = canEach(a[0]) ? new Set(each(a.shift()).map(Number)) : null;
    const [k, x = true, y = true, z = true, fixed = true] = a;
    const own = a.find((v): v is Plane => v instanceof Plane);
    const times = Math.max(1, Number(a.slice(5).find((v) => typeof v === 'number') ?? 1));
    const t = new Topology(this);
    const rim = new Set(t.edges.filter((e) => e.faces.length === 1).flatMap((e) => [e.a, e.b]));
    const round = t.places.map(() => [] as number[]);
    for (const e of t.edges) {
      round[e.a]?.push(e.b);
      round[e.b]?.push(e.a);
    }
    for (let i = 0; i < times; i++) {
      const p = t.places.map((v) => (own ? toPlane(own, this.v[v] as Vec3) : (this.v[v] as Vec3)));
      const to = p.map((q, j): Vec3 => {
        const near = rim.has(j) ? (round[j] as number[]).filter((o) => rim.has(o)) : (round[j] as number[]);
        if (!near.length || (rim.has(j) && fixed !== false)) return q;
        const m = scale(
          near.reduce((s, o) => add(s, p[o] as Vec3), [0, 0, 0] as Vec3),
          1 / near.length,
        );
        return q.map((v, c) => ([x, y, z][c] === false ? v : v + ((m[c] as number) - v) * n(k))) as unknown as Vec3;
      });
      this.v = this.v.map((v, j) => (some && !some.has(j) ? v : own ? fromPlane(own, to[t.at[j] as number] as Vec3) : (to[t.at[j] as number] as Vec3)));
    }
    return true;
  }
  /** Moved off along its normals or in a direction; closed to a solid when asked, and then which faces are its walls is told too. */
  Offset(d: unknown, solid: unknown = false, direction?: unknown, walls?: { v: unknown }): Mesh {
    const w = this.DuplicateMesh();
    w.$weld(1e-9);
    const way = direction instanceof Vector3d && length(xyz(direction)) > 1e-12 ? unit(xyz(direction)) : null;
    const normals = way ? null : vertexNormals(w.$tri());
    const moved = w.v.map((p, i) => add(p, scale(way ?? (normals?.[i] as Vec3), n(d))));
    const made = new Mesh();
    const turned = (l: readonly number[][]): number[][] => l.map((f) => [...f].reverse());
    if (solid !== true) {
      [made.v, made.f, made.colours] = [moved, w.f.map((f) => [...f]), [...w.colours]];
      if (walls) walls.v = new List([]);
      return made;
    }
    const k = w.v.length;
    const t = new Topology(w);
    const sides = w.f.flatMap((f) =>
      f.flatMap((a, i) => {
        const b = f[(i + 1) % f.length] as number;
        const e = t.edges[t.edge(t.at[a] as number, t.at[b] as number)];
        return e?.faces.length === 1 ? [[a, b, b + k, a + k]] : [];
      }),
    );
    // (Which side is the outside: that the sheet is drawn towards, seen from its faces.)
    const outwards = way ? w.f.reduce((s, _, i) => s + dot(xyz(w.FaceNormals.$get(i)), way), 0) * n(d) > 0 : n(d) > 0;
    const over = w.f.map((f) => f.map((i) => i + k));
    made.v = [...w.v, ...moved];
    made.f = [...(outwards ? turned(w.f) : w.f.map((f) => [...f])), ...(outwards ? over : turned(over)), ...(outwards ? sides : turned(sides))];
    if (walls) walls.v = new List(sides.map((_, i) => 2 * w.f.length + i));
    return made;
  }
  Reduce(count: unknown, ...more: unknown[]): boolean {
    const now_ = this.$tri().indices.length / 3;
    const said = more.find((x): x is { v: unknown } => x !== null && typeof x === 'object' && !(x instanceof Net) && 'v' in x);
    if (said) said.v = '';
    if (Number(count) >= now_) {
      if (said) said.v = 'It has no more faces than that.';
      return false;
    }
    this.$put(component('h.reduce', this.$value(), Math.max(1, Number(count)) / now_)[0]);
    return true;
  }
  SplitDisjointPieces(): unknown[] {
    const parent = this.v.map((_, i) => i);
    const find = (i: number): number => {
      let k = i;
      while (parent[k] !== k) {
        parent[k] = parent[parent[k] as number] as number;
        k = parent[k] as number;
      }
      return k;
    };
    for (const f of this.f) for (const k of f) parent[find(k)] = find(f[0] as number);
    const groups = new Map<number, Mesh>();
    for (const f of this.f) {
      const r = find(f[0] as number);
      let m = groups.get(r);
      if (!m) {
        m = new Mesh();
        m.v = [...this.v];
        m.colours = [...this.colours];
        groups.set(r, m);
      }
      m.f.push([...f]);
    }
    for (const m of groups.values()) m.Vertices.CullUnused();
    return [...groups.values()];
  }
  GetNakedEdges(): unknown[] {
    return nakedEdges(weld(this.$tri(), 1e-9)).map((p) => new Polyline(p));
  }
  GetNakedEdgePointStatus(): unknown[] {
    const t = new Topology(this);
    const open = new Set(t.edges.filter((e) => e.faces.length === 1).flatMap((e) => [e.a, e.b]));
    return this.v.map((_, i) => open.has(t.at[i] as number));
  }
  ClosestPoint(p: unknown): Point3d {
    return pt(closestOnMesh(this.$tri(), xyz(p)).point);
  }
  ClosestMeshPoint(p: unknown, _most?: unknown): MeshPoint {
    const t = this.$tri();
    const h = closestOnMesh(t, xyz(p));
    // Triangles back to the faces they were cut from.
    const from = this.f.flatMap((f, i) => new Array<number>(Math.max(1, f.length - 2)).fill(i));
    return new MeshPoint(h.point, from[h.face] ?? h.face);
  }
  IsPointInside(p: unknown, _t?: unknown, _strict?: unknown): boolean {
    return insideMesh(weld(this.$tri(), 1e-9), xyz(p));
  }
  Volume(): number {
    return meshVolume(this.$tri()).volume;
  }
  DuplicateMesh(): Mesh {
    const m = new Mesh();
    [m.v, m.f, m.colours] = [this.v.map((p) => [...p] as Vec3), this.f.map((f) => [...f]), [...this.colours]];
    return m;
  }
  Duplicate(): Mesh {
    return this.DuplicateMesh();
  }
  override ToString(): string {
    return `Mesh (V:${this.v.length} F:${this.f.length})`;
  }
}
export class MeshPoint extends Net {
  readonly $n = 'MeshPoint';
  constructor(
    private readonly p: Vec3,
    readonly FaceIndex: number,
  ) {
    super();
  }
  get Point(): Point3d {
    return pt(this.p);
  }
}
export const meshOf = (v: unknown): Mesh => (v instanceof Mesh ? v : (fail('InvalidCastException', `A Mesh is needed, not ${said(v)}.`) as never));

/* ---------------------------------------------------------------- odds and ends -- */

/** The names colours have, by their signs; told by the file that knows them. */
export const NAMED = new Map<string, string>();
export class Color extends Net {
  readonly $n = 'Color';
  constructor(
    readonly A = 255,
    readonly R = 0,
    readonly G = 0,
    readonly B = 0,
  ) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Color {
    return this;
  }
  override $eq(o: unknown): boolean {
    return o instanceof Color && o.A === this.A && o.R === this.R && o.G === this.G && o.B === this.B;
  }
  /** Its name where it has one, else its eight signs. */
  get Name(): string {
    const hex = (((this.A << 24) | (this.R << 16) | (this.G << 8) | this.B) >>> 0).toString(16);
    return NAMED.get(hex) ?? hex;
  }
  get IsNamedColor(): boolean {
    return NAMED.has(this.Name) || [...NAMED.values()].includes(this.Name);
  }
  get IsKnownColor(): boolean {
    return this.IsNamedColor;
  }
  get IsEmpty(): boolean {
    return this.A === 0 && this.R === 0 && this.G === 0 && this.B === 0;
  }
  ToArgb(): number {
    return (this.A << 24) | (this.R << 16) | (this.G << 8) | this.B;
  }
  private hsl(): [number, number, number] {
    const [r, g, b] = [this.R / 255, this.G / 255, this.B / 255];
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    const d = max - min;
    const l = (max + min) / 2;
    const h = d === 0 ? 0 : (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
    return [h, d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l];
  }
  GetHue(): number {
    return this.hsl()[0];
  }
  GetSaturation(): number {
    return this.hsl()[1];
  }
  GetBrightness(): number {
    return this.hsl()[2];
  }
  $text(): string {
    return colourText({ r: this.R, g: this.G, b: this.B, a: this.A });
  }
  override ToString(): string {
    return `Color [A=${this.A}, R=${this.R}, G=${this.G}, B=${this.B}]`;
  }
}
export class PointCloud extends Shape {
  readonly $n = 'PointCloud';
  colours: (Color | undefined)[] = [];
  constructor(public p: Vec3[] = []) {
    super();
  }
  $move(m: Matrix): void {
    this.p = this.p.map((q) => applyMatrix(m, q));
  }
  $reach(): Vec3[] {
    return this.p;
  }
  $value(): Value {
    const colours = this.colours.length === this.p.length && this.colours.every((c) => c) ? this.colours.flatMap((c) => [(c as Color).R / 255, (c as Color).G / 255, (c as Color).B / 255]) : undefined;
    return { t: 'cloud', p: this.p.flat(), ...(colours ? { colours } : {}) };
  }
  get Count(): number {
    return this.p.length;
  }
  $each(): unknown[] {
    return this.p.map((q) => new PointObject(q));
  }
  $get(i: unknown): unknown {
    return this.$each()[Number(i)] ?? fail('ArgumentOutOfRangeException', `The cloud has ${this.p.length} points.`);
  }
  Add(p: unknown, c?: unknown): void {
    this.p.push(xyz(p));
    if (c instanceof Color) this.colours[this.p.length - 1] = c;
  }
  AddRange(l: unknown): void {
    this.p.push(...points(l));
  }
  RemoveAt(i: unknown): void {
    this.$get(i);
    this.p.splice(Number(i), 1);
    this.colours.splice(Number(i), 1);
  }
  GetPoints(): unknown[] {
    return this.p.map(pt);
  }
  ClosestPoint(p: unknown): number {
    let [best, d] = [-1, Infinity];
    for (const [i, q] of this.p.entries()) if (dist(q, xyz(p)) < d) [best, d] = [i, dist(q, xyz(p))];
    return best;
  }
}
/** Places in space to be asked what lies near (RTree). */
export class Neighbours extends Net {
  readonly $n = 'RTree';
  readonly list: { box: BoundingBox; id: number }[] = [];
  get Count(): number {
    return this.list.length;
  }
  Insert(what: unknown, id: unknown): boolean {
    this.list.push({ box: what instanceof BoundingBox ? what.$copy() : BoundingBox.of([xyz(what)]), id: Number(id) });
    return true;
  }
  Remove(_what: unknown, id: unknown): boolean {
    const i = this.list.findIndex((x) => x.id === Number(id));
    if (i >= 0) this.list.splice(i, 1);
    return i >= 0;
  }
  Clear(): void {
    this.list.length = 0;
  }
  Search(where: unknown, found: unknown, tag: unknown = null): boolean {
    const args = new Found(where);
    args.$tag = tag;
    for (const x of [...this.list]) {
      const near =
        where instanceof Sphere
          ? x.box.ClosestPoint(where.Center).DistanceTo(where.Center) <= where.Radius
          : x.box.lo.every((lo, k) => lo <= ((where as BoundingBox).hi[k] as number) && (x.box.hi[k] as number) >= ((where as BoundingBox).lo[k] as number));
      if (!near) continue;
      args.Id = x.id;
      (found as (sender: unknown, e: unknown) => unknown)(this, args);
      if (args.Cancel) break;
    }
    return true;
  }
}
export class Found extends Net {
  readonly $n = 'RTreeEventArgs';
  Id = -1;
  Cancel: unknown = false;
  /** What was handed over with the question. */
  $tag: unknown = null;
  constructor(private readonly where: unknown) {
    super();
  }
  get SearchSphere(): unknown {
    return this.where;
  }
  set SearchSphere(s: unknown) {
    // Drawn in as nearer things are found.
    if (this.where instanceof Sphere && s instanceof Sphere) [this.where.Radius, this.where.Plane] = [s.Radius, s.Plane.$copy()];
  }
  get SearchBoundingBox(): unknown {
    return this.where;
  }
}
export class Path extends Net {
  readonly $n = 'GH_Path';
  constructor(readonly p: readonly number[] = [0]) {
    super();
  }
  override $eq(o: unknown): boolean {
    return o instanceof Path && o.p.join() === this.p.join();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Path {
    return this;
  }
  get Length(): number {
    return this.p.length;
  }
  get Indices(): unknown[] {
    return [...this.p];
  }
  $get(i: unknown): number {
    return this.p[Number(i)] ?? (fail('IndexOutOfRangeException', `The path has ${this.p.length} numbers.`) as never);
  }
  AppendElement(i: unknown): Path {
    return new Path([...this.p, Number(i)]);
  }
  PrependElement(i: unknown): Path {
    return new Path([Number(i), ...this.p]);
  }
  CullElement(): Path {
    return new Path(this.p.slice(0, -1));
  }
  override ToString(): string {
    return `{${this.p.join(';')}}`;
  }
}
export class DataTree extends Net {
  readonly $n = 'DataTree';
  readonly m = new Map<string, { path: Path; items: List }>();
  $at(p: Path): List {
    const k = p.ToString();
    let b = this.m.get(k);
    if (!b) {
      b = { path: p, items: new List([]) };
      this.m.set(k, b);
    }
    return b.items;
  }
  /** Branches in the order of their paths, as a tree of the graph has them. */
  $branches(): { path: Path; items: List }[] {
    return [...this.m.values()].sort((a, b) => {
      for (let i = 0; i < Math.max(a.path.p.length, b.path.p.length); i++) {
        const d = (a.path.p[i] ?? -1) - (b.path.p[i] ?? -1);
        if (d) return d;
      }
      return 0;
    });
  }
  get BranchCount(): number {
    return this.m.size;
  }
  get DataCount(): number {
    return this.$branches().reduce((s, b) => s + b.items.Count, 0);
  }
  get Paths(): List {
    return new List(this.$branches().map((b) => b.path));
  }
  get Branches(): List {
    return new List(this.$branches().map((b) => b.items));
  }
  $get(p: unknown, i?: unknown): unknown {
    const b = this.Branch(p) as List | null;
    return b === null ? fail('KeyNotFoundException', `The tree has no branch ${text(p)}.`) : i === undefined ? b : b.$get(i);
  }
  Add(v: unknown, p: unknown = new Path([0])): void {
    this.$at(p as Path).Add(v);
  }
  AddRange(v: unknown, p: unknown = new Path([0])): void {
    this.$at(p as Path).AddRange(v);
  }
  Insert(v: unknown, p: unknown, i: unknown): void {
    this.$at(p as Path).Insert(i, v);
  }
  EnsurePath(p: unknown): void {
    this.$at(p as Path);
  }
  RemovePath(p: unknown): boolean {
    return this.m.delete((p as Path).ToString());
  }
  PathExists(p: unknown): boolean {
    return this.m.has((p as Path).ToString());
  }
  Path(i: unknown): unknown {
    return this.Paths.$get(i);
  }
  Branch(p: unknown, ...more: unknown[]): unknown {
    if (more.length) return this.Branch(new Path([Number(p), ...more.map(Number)]));
    if (typeof p === 'number') return this.Branches.$get(p);
    return this.m.get((p as Path).ToString())?.items ?? null;
  }
  AllData(): List {
    return new List(this.$branches().flatMap((b) => b.items.$a));
  }
  Flatten(p: unknown = new Path([0])): void {
    const all = this.AllData();
    this.m.clear();
    this.$at(p as Path).AddRange(all);
  }
  Graft(): void {
    const was = this.$branches();
    this.m.clear();
    for (const b of was) for (const [i, x] of b.items.$a.entries()) this.$at(b.path.AppendElement(i)).Add(x);
  }
  MergeTree(o: unknown): void {
    for (const b of (o as DataTree).$branches()) this.$at(b.path).AddRange(b.items);
  }
  Clear(): void {
    this.m.clear();
  }
}
export class MassProperties extends Net {
  constructor(
    readonly $n: string,
    private readonly size: number,
    private readonly c: Vec3,
  ) {
    super();
  }
  get Area(): number {
    return this.$n === 'AreaMassProperties' ? this.size : (fail('InvalidOperationException', 'Of these ask the Volume; AreaMassProperties has an Area.') as never);
  }
  get Volume(): number {
    return this.$n === 'VolumeMassProperties' ? this.size : (fail('InvalidOperationException', 'Of these ask the Area; VolumeMassProperties has a Volume.') as never);
  }
  get Centroid(): Point3d {
    return pt(this.c);
  }
}
export class IntersectionEvent extends Net {
  readonly $n = 'IntersectionEvent';
  constructor(
    private readonly p: Vec3,
    readonly ParameterA: number,
    readonly ParameterB: number,
  ) {
    super();
  }
  get PointA(): Point3d {
    return pt(this.p);
  }
  get PointB(): Point3d {
    return pt(this.p);
  }
  get IsPoint(): boolean {
    return true;
  }
  get IsOverlap(): boolean {
    return false;
  }
}
/** How closely a mesh is to follow a solid. */
export class MeshingParameters extends Net {
  readonly $n = 'MeshingParameters';
  /** How far it may stray from the surface; nought leaves it to the app. */
  Tolerance: unknown = 0;
  MaximumEdgeLength: unknown = 0;
  /** All that is set beyond these two, as the app's own meshes take it; null when nothing is (told by more-meshes.ts, where the rest is). */
  $settings?(): Meshing | null;
  constructor(readonly fine = 0.05) {
    super();
  }
}
export const planeValue = (p: CorePlane): GraphPlane => ({ t: 'plane', o: p.o, x: p.x, y: p.y, z: p.z });
/** A solid as a mesh. */
export function meshed(b: Brep, how?: unknown): Mesh {
  const p = how instanceof MeshingParameters ? how : new MeshingParameters();
  const settings = p.$settings?.() ?? null;
  if (settings) {
    const o = run<{ vertices: readonly number[]; triangles: readonly number[] }>('drawn', { brep: b.b.brep, settings });
    return Mesh.from(weld({ positions: [...o.vertices], indices: [...o.triangles] }, 1e-7));
  }
  const [t, most] = [Number(p.Tolerance) > 0 ? Number(p.Tolerance) : p.fine, Number(p.MaximumEdgeLength)];
  const m = Mesh.from(weld(trianglesOf(listOf(component('h.brep', b.$value(), t)[0])[0] as Value) as TriMesh, 1e-7));
  if (!(most > 0)) return m;
  // Edges longer than asked are halved, longest first, on both sides alike.
  for (let round = 0; round < 24; round++) {
    const cut = new Map<string, number>();
    const mid = (a: number, c: number): number | null => {
      if (dist(m.v[a] as Vec3, m.v[c] as Vec3) <= most) return null;
      const k = `${Math.min(a, c)},${Math.max(a, c)}`;
      let i = cut.get(k);
      if (i === undefined) {
        i = m.v.push(lerp(m.v[a] as Vec3, m.v[c] as Vec3, 0.5)) - 1;
        cut.set(k, i);
      }
      return i;
    };
    const next: number[][] = [];
    for (const [a, c, d] of m.f as [number, number, number][]) {
      const [x, y, z] = [mid(a, c), mid(c, d), mid(d, a)];
      const n_ = [x, y, z].filter((i) => i !== null).length;
      if (n_ === 0) next.push([a, c, d]);
      else if (n_ === 3) next.push([a, x as number, z as number], [x as number, c, y as number], [z as number, y as number, d], [x as number, y as number, z as number]);
      else {
        // One or two sides: a fan from the corner between uncut sides.
        const ring = [a, x, c, y, d, z].filter((i): i is number => i !== null);
        const apex = n_ === 1 ? (x !== null ? d : y !== null ? a : c) : (x as number | null) !== null && y !== null ? (x as number) : y !== null && z !== null ? y : (z as number);
        const at = ring.indexOf(apex);
        for (let i = 1; i + 1 < ring.length; i++) next.push([apex, ring[(at + i) % ring.length] as number, ring[(at + i + 1) % ring.length] as number]);
      }
    }
    m.f = next;
    if (!cut.size) break;
    if (m.f.length > 2_000_000) fail('OutOfMemoryException', 'Edges that short would make millions of faces.');
  }
  return m;
}
