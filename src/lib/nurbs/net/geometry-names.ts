/**
 * The names scripts in C# and Visual Basic find geometry under (Point3d, Curve.JoinCurves,
 * Intersection.CurveCurve …), and the way between those things and the values of the graph.
 */
import {
  add,
  type NurbsCurve as CoreCurve,
  type NurbsSurface as CoreSurface,
  closestParam,
  compatible,
  cross,
  curveDomain,
  curveFillet,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  dot,
  extrude,
  IDENTITY,
  interpolate,
  joinCurves,
  length,
  loft,
  type Matrix,
  curve as makeCurve,
  mirror,
  multiply,
  perpendicular,
  planeSurface,
  polyline,
  reverseCurve,
  revolve,
  rotation,
  ruled,
  scale,
  scaling,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  surfaceThroughPoints,
  transformCurve,
  translation,
  unit,
  type Vec3,
} from '../core';
import { circleOf, periodicThrough, surfaceThroughGrid } from '../extra';
import { CAME_FROM, NULL, type Value } from '../graph';
import { asColour, colourText } from '../graph-kit';
import { corners } from '../graph-shapes';
import { meshArea, meshVolume, rayMesh, vertices } from '../mesh';
import type { Material } from '../model';
import {
  blendCurve,
  type Plane as CorePlane,
  curveArea,
  curveCurveIntersections,
  curvePlane,
  curvePlaneIntersections,
  fitPlane,
  fromPlane,
  isClosedCurve,
  movePlane,
  paramAtLength,
  planeFrom,
  planeFromNormal,
  planeInverse,
  planeMatrix,
  planeToPlane,
  projection,
  pullCurve,
  reparam,
  roundCorners,
  scalingIn,
  surfaceArea,
  surfaceClosest,
  toPlane,
  tweenCurves,
} from '../more';
import type { Note } from '../notes';
import type { OcShape } from '../occt';
import { splineThrough } from '../splines';
import { type NetType, T } from './ast';
import { Wait } from './compile';
import {
  Arc,
  asKept,
  asTold,
  BoundingBox,
  Box,
  Brep,
  BrepFace,
  BrepVertex,
  brepFrom,
  brepOf,
  brepsIn,
  byCorner,
  Circle,
  Color,
  Cone,
  ControlPoint,
  Curve,
  Cylinder,
  closestLines,
  component,
  curveOf,
  curvesIn,
  curvesOf,
  cv,
  DataTree,
  DRAWN,
  Ellipse,
  enumValue,
  INSIDE,
  IntersectionEvent,
  Interval,
  interval,
  isCurved,
  joinBreps,
  Line,
  lineOf,
  listOf,
  MassProperties,
  Mesh,
  MeshFace,
  MeshingParameters,
  matrix,
  meshed,
  meshOf,
  NAMED,
  Neighbours,
  NumberTable,
  n,
  now,
  OBJECT_TYPE,
  overLength,
  Path,
  PLACED,
  Plane,
  Point2d,
  Point3d,
  PointCloud,
  PointList,
  PointObject,
  PolyCurve,
  Polyline,
  planar,
  planeOf,
  planeValue,
  points,
  pt,
  Rectangle3d,
  roundFirst,
  run,
  Shape,
  Sphere,
  SubD,
  Surface,
  said,
  solids,
  surfaceIn,
  surfaceOf,
  TAU,
  Things,
  Torus,
  Transform,
  TURNS,
  UNSET,
  Vector3d,
  vec,
  xyz,
} from './geometry';
import { canEach, Dict, each, fail, type HostType, List, makeEnum, Net, NetDate, NetEnum, Seq, Tuple, text, val } from './runtime';

/* --------------------------------------------- between the graph and a script -- */

/** A value of the graph as a script finds it. */
/** The id of the model's object that a thing was made from. */
const ORIGIN = new WeakMap<object, string>();
const NOBODY = '00000000-0000-0000-0000-000000000000';
export function fromValue(v: Value | undefined): unknown {
  const made = madeOf(v);
  const from = typeof v === 'object' ? CAME_FROM.get(v) : undefined;
  if (from !== undefined && made !== null && typeof made === 'object') ORIGIN.set(made, from);
  return made;
}
function madeOf(v: Value | undefined): unknown {
  if (v === undefined) return null;
  if (typeof v !== 'object') return v;
  switch (v.t) {
    case 'pt':
      return pt(v.p);
    case 'vec':
      return vec(v.v);
    case 'plane':
      return new Plane(v);
    case 'line':
      return new Line(v.a, v.b);
    case 'crv':
      return new Curve(v.c);
    case 'srf':
      return new Surface(v.s);
    case 'brep':
      return new Brep(v.b);
    case 'mesh':
      return Mesh.of(v);
    case 'subd':
      return new SubD(v);
    case 'dom':
      return new Interval(v.a, v.b);
    case 'box': {
      const d = (x: { a: number; b: number }) => new Interval(x.a, x.b);
      return new Box(new Plane(v.plane), d(v.x), d(v.y), d(v.z));
    }
    case 'xform':
      return new Transform(v.m);
    case 'matrix':
      return new NumberTable(v.rows, v.cols, [...v.v]);
    case 'cloud': {
      const c = new PointCloud(Array.from({ length: v.p.length / 3 }, (_, i): Vec3 => [v.p[3 * i] as number, v.p[3 * i + 1] as number, v.p[3 * i + 2] as number]));
      const part = (x: number | undefined) => Math.round((x ?? 0) * 255);
      if (v.colours) c.colours = c.p.map((_, i) => new Color(255, part(v.colours?.[3 * i]), part(v.colours?.[3 * i + 1]), part(v.colours?.[3 * i + 2])));
      return c;
    }
    case 'face':
      return new MeshFace([...v.v]);
    case 'time':
      return new NetDate(v.ms);
    case 'group':
      return new List(v.items.map(fromValue));
    case 'shown': {
      const inner = fromValue(v.v);
      if (v.user && inner instanceof Shape) inner.$user = { ...v.user };
      return inner;
    }
    case 'null':
      return null;
    case 'material':
      return new DisplayMaterial(v.m);
    case 'thing':
      return v.v;
    default:
      // A script can pass on what it cannot look into: a note, a field, a goal.
      return (v.t === 'note' ? notes.of(v.n) : null) ?? new Held(v);
  }
}
/** How a note of the model becomes a text, a dimension or a hatch that a script can ask, and goes back: told by more-things.ts, which makes them. */
export const notes: { of: (n: Note) => unknown; from: (v: unknown) => Note | null } = { of: () => null, from: () => null };
/** Something of the graph's that a script holds without knowing its parts. */
export class Held extends Net {
  readonly $n = 'GH_ObjectWrapper';
  constructor(readonly v: Value) {
    super();
  }
  get Value(): Held {
    return this;
  }
}
/** The look of a thing in the viewport: its colours, how clear it is and how it shines. */
export class DisplayMaterial extends Net {
  readonly $n = 'DisplayMaterial';
  Diffuse: Color;
  Specular = new Color(255, 255, 255, 255);
  Ambient = new Color(255, 0, 0, 0);
  Emission: Color;
  Shine: number;
  Transparency: number;
  constructor(readonly m: Material = { colour: '#808080', metal: 0, rough: 0.5 }) {
    super();
    const c = asColour(m.colour);
    this.Diffuse = new Color(255, c.r, c.g, c.b);
    const glow = Math.max(0, Math.min(1, m.glow ?? 0));
    this.Emission = new Color(255, Math.round(c.r * glow), Math.round(c.g * glow), Math.round(c.b * glow));
    this.Shine = 1 - m.rough;
    this.Transparency = m.clear ?? 0;
  }
  $value(): Value {
    const lit = Math.max(this.Emission.R, this.Emission.G, this.Emission.B) / 255;
    return {
      t: 'material',
      m: {
        ...this.m,
        colour: colourText({ r: this.Diffuse.R, g: this.Diffuse.G, b: this.Diffuse.B }),
        rough: 1 - Math.max(0, Math.min(1, this.Shine)),
        ...(this.Transparency ? { clear: this.Transparency } : {}),
        ...(lit ? { glow: lit } : {}),
      },
    };
  }
}
/** What Grasshopper wraps its values in: the thing itself is its Value. */
export class Goo extends Net {
  constructor(
    readonly $n: string,
    public Value: unknown,
  ) {
    super();
  }
  get IsValid(): boolean {
    return this.Value !== null && this.Value !== undefined;
  }
  get TypeName(): string {
    return this.$n.replace(/^GH_/, '');
  }
  ScriptVariable(): unknown {
    return this.Value;
  }
  private ref: string | null = null;
  /** The object of the model it stands for; none (all noughts) when it was made in the graph. */
  get ReferenceID(): string {
    return this.ref ?? (this.Value !== null && typeof this.Value === 'object' ? ORIGIN.get(this.Value) : undefined) ?? NOBODY;
  }
  set ReferenceID(id: unknown) {
    this.ref = text(id);
  }
  get IsReferencedGeometry(): boolean {
    return this.ReferenceID !== NOBODY;
  }
  get IsGeometryLoaded(): boolean {
    return this.IsValid;
  }
  /** Fetches what it stands for from the model. */
  LoadGeometry(..._a: unknown[]): boolean {
    if (!this.IsReferencedGeometry) return this.IsValid;
    const v = now().ctx.lookup(this.ReferenceID);
    if (v) this.Value = fromValue(v);
    return v !== null;
  }
  ClearCaches(): void {
    // What it holds is what the model had when the graph was worked out.
  }
  Duplicate(): Goo {
    const copy = new Goo(this.$n, this.Value);
    copy.ref = this.ref;
    return copy;
  }
  override toString(): string {
    return text(this.Value);
  }
}
export const GOO_NAMES = [
  'Integer',
  'Number',
  'String',
  'Boolean',
  'Guid',
  'Point',
  'Vector',
  'Plane',
  'Line',
  'Circle',
  'Arc',
  'Rectangle',
  'Box',
  'Curve',
  'Surface',
  'Brep',
  'Mesh',
  'SubD',
  'Interval',
  'Interval2D',
  'Colour',
  'Transform',
  'Matrix',
  'Time',
  'Material',
  'MeshFace',
  'ObjectWrapper',
].map((k) => `GH_${k}`);
/** What a script leaves in an output, as a value of the graph; text kept with a shape goes along. */
export function toValue(v: unknown): Value {
  const made = plainValue(v);
  return v instanceof Shape && v.UserStringCount && typeof made === 'object' ? { t: 'shown', v: made, user: { ...v.$user } } : made;
}
function plainValue(v: unknown): Value {
  if (v === null || v === undefined) return NULL;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NULL;
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (v instanceof Vector3d) return { t: 'vec', v: xyz(v) };
  if (v instanceof Point3d || v instanceof ControlPoint || v instanceof PointObject) return { t: 'pt', p: xyz(v) };
  if (v instanceof BrepVertex) return { t: 'pt', p: v.p };
  if (v instanceof Point2d) return v.$n === 'Vector2d' ? { t: 'vec', v: [v.X, v.Y, 0] } : { t: 'pt', p: [v.X, v.Y, 0] };
  if (v instanceof Plane) return planeValue(v);
  if (v instanceof Line) return { t: 'line', a: v.a, b: v.b };
  if (isCurved(v)) return cv(curveOf(v));
  if (v instanceof BrepFace) return v.DuplicateFace().$value();
  if (v instanceof Surface) return { t: 'srf', s: v.s };
  if (v instanceof Brep || v instanceof Mesh || v instanceof Box || v instanceof PointCloud) return v.$value();
  if (v instanceof SubD) return v.v;
  if (v instanceof Sphere || v instanceof Cylinder || v instanceof Cone || v instanceof Torus) return v.ToBrep().$value();
  if (v instanceof BoundingBox) return v.$box().$value();
  if (v instanceof Interval) return { t: 'dom', a: v.T0, b: v.T1 };
  if (v instanceof Transform) return { t: 'xform', m: matrix(v) };
  if (v instanceof NumberTable) return { t: 'matrix', rows: v.RowCount, cols: v.ColumnCount, v: v.v };
  if (v instanceof Color) return v.$text();
  if (v instanceof MeshFace) return { t: 'face', v: v.v };
  if (v instanceof NetDate) return { t: 'time', ms: v.ms };
  if (v instanceof Goo) return toValue(v.Value);
  if (v instanceof DisplayMaterial) return v.$value();
  if (v instanceof Held) return v.v;
  if (typeof v === 'function') return fail('InvalidCastException', 'A function cannot leave the script: call it, or hand on what it gives.');
  const note = notes.from(v);
  return note ? { t: 'note', n: note } : text(v);
}
const isOne = (v: unknown): boolean => v instanceof Polyline || v instanceof PointCloud || typeof v === 'string' || !canEach(v);
/** The things an output holds, one after another: a list is taken apart. */
export function toValues(v: unknown): Value[] {
  if (v === null || v === undefined) return [NULL];
  if (v instanceof Tuple) return v.$a.map(toValue);
  if (isOne(v)) return [toValue(v)];
  return each(v).flatMap((x) => (isOne(x) ? [toValue(x)] : toValues(x)));
}

/** A value taken as the type a script asks for: a circle out of a curve, a colour out of text. */
export function fitTo(v: unknown, t: NetType): unknown {
  if (v === null || v === undefined) return null;
  if (t.n === '?') return fitTo(v, t.a[0] as NetType);
  if (LISTS.has(t.n)) {
    const list = (v instanceof Polyline || typeof v === 'string' || !canEach(v) ? [v] : each(v)).map((x) => fitTo(x, t.a[0] ?? T('object')));
    return t.n === '[]' ? list : new List(list);
  }
  const say = (): never => fail('InvalidCastException', `The script asks for a ${t.n}, and ${said(v)} came in.`) as never;
  const number = (): number => (typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : say());
  switch (t.n) {
    case 'object':
      return v;
    case 'double':
    case 'decimal':
      return number();
    case 'float':
      return Math.fround(number());
    case 'int':
    case 'long':
    case 'short':
    case 'byte':
    case 'uint':
      return Math.round(number());
    case 'string':
      return text(v);
    case 'char':
      return text(v).slice(0, 1);
    case 'bool':
      return typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : /^\s*true\s*$/i.test(text(v)) ? true : /^\s*false\s*$/i.test(text(v)) ? false : say();
  }
  const h = GEOMETRY.find((k) => k.name === t.n);
  if (!h || h.is(v)) return v;
  return h.from?.(v) ?? say();
}
const LISTS = new Set(['[]', 'List', 'IEnumerable', 'IList', 'ICollection', 'IReadOnlyList']);

/* ----------------------------------------------------------------- their names -- */

type Out = { v: unknown };
type Fn = (...a: unknown[]) => unknown;
const all = (v: unknown): unknown[] => (canEach(v) && !(v instanceof Polyline) ? each(v) : [v]);

const circleFrom = (v: unknown): Circle | undefined => {
  if (v instanceof Circle) return v;
  if (!(v instanceof Curve)) return undefined;
  const c = circleOf(v.c);
  return c?.closed ? new Circle(new Plane(c.plane), c.radius) : undefined;
};
const arcOf = (v: unknown): Arc | undefined => {
  if (v instanceof Arc) return v;
  const c = v instanceof Curve || v instanceof Circle ? circleOf(curveOf(v)) : null;
  return c ? new Arc(new Plane(c.plane), c.radius, c.a0, c.a1) : undefined;
};
/** The circle through three points: its plane begins at the first. */
const throughThree = (a: unknown, b: unknown, c: unknown): { plane: CorePlane; r: number } => {
  const [p, q, r] = [xyz(a), xyz(b), xyz(c)];
  const [ab, ac] = [sub(q, p), sub(r, p)];
  const k = cross(ab, ac);
  const l = dot(k, k);
  if (l < 1e-24) return fail('ArgumentException', 'The three points lie in a line: no circle goes through them.') as never;
  const o = add(p, scale(add(scale(cross(k, ab), dot(ac, ac)), scale(cross(ac, k), dot(ab, ab))), 1 / (2 * l)));
  const x = sub(p, o);
  return { plane: planeFrom(o, x, cross(unit(k), x)), r: dist(o, p) };
};
const turnTo = (pl: CorePlane, p: Vec3): number => {
  const e = toPlane(pl, p);
  const a = Math.atan2(e[1], e[0]);
  return a <= 1e-12 ? a + TAU : a;
};
export const makeArc = (a: unknown[]): Arc => {
  const [p, q, r, s] = a;
  if (!a.length) return new Arc();
  if (p instanceof Circle) return q instanceof Interval ? new Arc(p.Plane, p.Radius, q.T0, q.T1) : new Arc(p.Plane, p.Radius, 0, n(q));
  if (p instanceof Plane) return s === undefined ? new Arc(p, n(q), 0, n(r)) : new Arc(new Plane(movePlane(p, xyz(q))), n(r), 0, n(s));
  if (typeof q === 'number') return new Arc(new Plane(planeFromNormal(xyz(p), [0, 0, 1])), q, 0, n(r));
  if (q instanceof Vector3d) {
    // From a point, the way it sets out, to another point.
    const [from, way, to] = [xyz(p), unit(xyz(q)), xyz(r)];
    const d = sub(to, from);
    const side = sub(d, scale(way, dot(d, way)));
    if (length(side) < 1e-12) return fail('ArgumentException', 'The arc sets out straight at its end: it would be a line.') as never;
    const y = unit(side);
    const radius = dot(d, d) / (2 * dot(d, y));
    const o = add(from, scale(y, radius));
    const pl = planeFrom(o, sub(from, o), way);
    return new Arc(new Plane(pl), radius, 0, turnTo(pl, to));
  }
  const c = throughThree(p, q, r);
  return new Arc(new Plane(c.plane), c.r, 0, turnTo(c.plane, xyz(r)));
};
const makeCircle = (a: unknown[]): Circle => {
  if (!a.length) return new Circle();
  if (a.length === 1)
    return typeof a[0] === 'number'
      ? new Circle(new Plane(), a[0])
      : a[0] instanceof Arc
        ? new Circle(a[0].Plane, a[0].Radius)
        : (circleFrom(a[0]) ?? (fail('InvalidCastException', 'A radius, an arc or another circle is needed.') as never)).$copy();
  if (a.length === 2) return new Circle(planeOf(a[0]), n(a[1]));
  if (a[0] instanceof Plane) return new Circle(new Plane(movePlane(a[0], xyz(a[1]))), n(a[2]));
  const c = throughThree(a[0], a[1], a[2]);
  return new Circle(new Plane(c.plane), c.r);
};
const makePlane = (a: unknown[]): Plane => {
  if (!a.length) return new Plane();
  if (a.length === 1) return new Plane(planeOf(a[0]));
  if (a.length === 2) return new Plane(planeFromNormal(xyz(a[0]), xyz(a[1])));
  if (a.length === 4) {
    const z: Vec3 = [n(a[0]), n(a[1]), n(a[2])];
    return new Plane(planeFromNormal(scale(z, -n(a[3]) / dot(z, z)), z));
  }
  const o = xyz(a[0]);
  const to = (v: unknown) => (v instanceof Vector3d ? xyz(v) : sub(xyz(v), o));
  const [x, y] = [to(a[1]), to(a[2])];
  if (length(cross(x, y)) < 1e-300) return fail('ArgumentException', 'The two directions of the plane are one.') as never;
  return new Plane(planeFrom(o, x, y));
};
const makeBox = (a: unknown[]): Box => {
  if (!a.length) return new Box();
  if (a.length === 1) return a[0] instanceof BoundingBox ? a[0].$box() : a[0] instanceof Brep ? a[0].GetBoundingBox().$box() : (a[0] as Box).$copy();
  const p = planeOf(a[0]);
  if (a.length === 4) return new Box(p, interval(a[1]), interval(a[2]), interval(a[3]));
  const of = a[1];
  const b = of instanceof BoundingBox ? of : BoundingBox.of((of instanceof Shape ? of.$reach() : points(of)).map((q) => toPlane(p, q)));
  return new Box(p, ...(b.lo.map((x, i) => new Interval(x, b.hi[i])) as [Interval, Interval, Interval]));
};
const makeRectangle = (a: unknown[]): Rectangle3d => {
  const p = planeOf(a[0]);
  if (!(a[1] instanceof Point3d)) return new Rectangle3d(p, interval(a[1]), interval(a[2]));
  const [q, r] = [toPlane(p, xyz(a[1])), toPlane(p, xyz(a[2]))];
  return new Rectangle3d(p, new Interval(Math.min(q[0], r[0]), Math.max(q[0], r[0])), new Interval(Math.min(q[1], r[1]), Math.max(q[1], r[1])));
};
const rectangleFrom = (v: unknown): Rectangle3d | undefined => {
  const c = v instanceof Curve && v.c.degree === 1 ? v.c.points : v instanceof Polyline ? v.$p() : null;
  if (c?.length !== 5) return undefined;
  const [p, q, r, s] = c as unknown as [Vec3, Vec3, Vec3, Vec3];
  const [x, y] = [sub(q, p), sub(s, p)];
  return Math.abs(dot(unit(x), unit(y))) < 1e-6 && dist(add(p, add(x, y)), r) < 1e-6
    ? new Rectangle3d(new Plane(planeFrom(p, x, y)), new Interval(0, length(x)), new Interval(0, length(y)))
    : undefined;
};
const polygon = (c: Circle, k: number, by: number, on = 0): Polyline => {
  if (!(k >= 3)) return fail('ArgumentException', 'A polygon has three sides at least.') as never;
  const p = Array.from({ length: k }, (_, i) => xyz(c.Plane.PointAt(c.Radius * by * Math.cos((TAU * (i + on)) / k), c.Radius * by * Math.sin((TAU * (i + on)) / k))));
  return new Polyline([...p, p[0] as Vec3]);
};
const net = (l: unknown, u: unknown, v: unknown): Vec3[][] => {
  const [p, nu, nv] = [points(l), Number(u), Number(v)];
  if (p.length !== nu * nv) fail('ArgumentException', `${nu} by ${nv} points are needed: ${p.length} are given.`);
  return Array.from({ length: nu }, (_, i) => p.slice(i * nv, (i + 1) * nv));
};
/** A surface out of rows of control points, with even knots. */
const surfaceOn = (rows: Vec3[][], du: number, dv: number): CoreSurface => {
  const [nu, nv] = [rows.length, (rows[0] as Vec3[]).length];
  const knots = (count: number, degree: number) =>
    makeCurve(
      degree,
      Array.from({ length: count }, (_, i): Vec3 => [i, 0, 0]),
    ).knots;
  const [a, b] = [Math.min(du, nu - 1), Math.min(dv, nv - 1)];
  return { degreeU: a, degreeV: b, knotsU: knots(nu, a), knotsV: knots(nv, b), points: rows, weights: rows.map((r) => r.map(() => 1)) };
};
const patchOfPlane = (a: unknown[]): Surface => {
  const [p, x, y] = [planeOf(a[0]), interval(a[1]), interval(a[2])];
  const at = (u: number, v: number) => fromPlane(p, [u, v, 0]);
  const s = new Surface(planeSurface(at(x.T0, y.T0), at(x.T1, y.T0), at(x.T1, y.T1), at(x.T0, y.T1)), 'PlaneSurface');
  s.SetDomain(0, x);
  s.SetDomain(1, y);
  PLACED.set(s.s, {
    pl: { o: p.o, x: p.x, y: p.y, z: p.z },
    e: [
      [x.T0, x.T1],
      [y.T0, y.T1],
    ],
  });
  return s;
};

const areaOf = (v: unknown): MassProperties | null => {
  const m = (size: number, c: Vec3) => new MassProperties('AreaMassProperties', size, c);
  if (canEach(v) && !(v instanceof Polyline)) {
    const parts = each(v).flatMap((x) => areaOf(x) ?? []);
    const whole = parts.reduce((s, p) => s + p.Area, 0);
    return parts.length
      ? m(
          whole,
          scale(
            parts.reduce<Vec3>((s, p) => add(s, scale(xyz(p.Centroid), p.Area)), [0, 0, 0]),
            1 / (whole || 1),
          ),
        )
      : null;
  }
  if (v instanceof Mesh) {
    const t = v.$tri();
    const p = vertices(t);
    let s: Vec3 = [0, 0, 0];
    for (let i = 0; i < t.indices.length; i += 3) {
      const [x, y, z] = [p[t.indices[i] as number], p[t.indices[i + 1] as number], p[t.indices[i + 2] as number]] as [Vec3, Vec3, Vec3];
      s = add(s, scale(add(add(x, y), z), length(cross(sub(y, x), sub(z, x))) / 6));
    }
    const a = meshArea(t);
    return m(a, scale(s, 1 / (a || 1)));
  }
  if (v instanceof Surface && !(v instanceof BrepFace)) {
    const a = surfaceArea(v.s);
    return m(a.area, a.centroid);
  }
  if (isCurved(v)) {
    const a = curveArea(curveOf(v));
    return a ? m(a.area, a.centroid) : null;
  }
  const b = v instanceof BrepFace ? v.DuplicateFace() : brepOf(v);
  const p = b.$properties();
  return m(b.b.area, p.areaCentre ?? [0, 0, 0]);
};
const volumeOf = (v: unknown): MassProperties | null => {
  const m = (size: number, c: Vec3) => new MassProperties('VolumeMassProperties', size, c);
  if (v instanceof Mesh) {
    const k = meshVolume(v.$tri());
    return m(k.volume, k.centroid);
  }
  const b = brepOf(v);
  const p = b.$properties();
  return m(b.b.volume, p.volumeCentre ?? [0, 0, 0]);
};
export const events = (list: readonly { point: Vec3; ua: number; ub: number }[]): Things =>
  new Things(
    'CurveIntersections',
    list.map((h) => new IntersectionEvent(h.point, h.ua, h.ub)),
  );
export const hits = (a: unknown, b: unknown): Things => events(curveCurveIntersections(curveOf(a), curveOf(b)));
type Met = { curves: CoreCurve[]; points: Vec3[] };
export const meets = (a: unknown, b: unknown): Met => run('intersect', { items: [a, b].map((x) => (isCurved(x) ? { curve: curveOf(x) } : { brep: brepOf(x).b.brep })) });
const give = (r: Met | undefined, c?: unknown, p?: unknown): boolean => {
  if (c) (c as Out).v = (r?.curves ?? []).map((k) => new Curve(k));
  if (p) (p as Out).v = (r?.points ?? []).map(pt);
  return true;
};
export const cuts = (b: Brep, planes: readonly CorePlane[]): Met[] => {
  const reach = b.$reach();
  const size = 4 * Math.max(10, ...reach.map((x) => dist(x, (planes[0] as CorePlane).o)));
  return run('sections', { items: [{ brep: b.b.brep }], planes: planes.map((k) => ({ o: k.o, x: k.x, y: k.y, z: k.z })), size });
};
const planesFrom = (p: unknown, q: unknown, step: unknown): CorePlane[] => {
  if (p instanceof Plane) return [p];
  const [a, l] = [xyz(p), dist(xyz(p), xyz(q))];
  const z = unit(sub(xyz(q), a));
  if (!(n(step) > 0)) fail('ArgumentException', 'The distance between contours must be more than nought.');
  return Array.from({ length: Math.floor(l / n(step) + 1e-9) + 1 }, (_, i) => planeFromNormal(add(a, scale(z, i * n(step))), z));
};
const region = (kind: string, a: unknown, b?: unknown): Curve[] => curvesIn(b === undefined ? component(kind, curvesOf(a).map(cv))[0] : component(kind, curvesOf(a).map(cv), curvesOf(b).map(cv))[0]);
const sweep = (rail: unknown, a: unknown, b?: unknown): Brep[] =>
  brepsIn(b === undefined ? component('sweep1', cv(curveOf(rail)), curvesOf(a).map(cv))[0] : component('f.sweep2', cv(curveOf(rail)), cv(curveOf(a)), curvesOf(b).map(cv))[0]);
/** Sections run the way of the first, so that a loft does not twist. */
const oneWay = (list: CoreCurve[]): CoreCurve[] => {
  const out: CoreCurve[] = [];
  for (const c of list) {
    const was = out.at(-1);
    if (was && !isClosedCurve(c) && !isClosedCurve(was)) {
      const [a, b, p, q] = [...curveDomain(was).map((u) => curvePoint(was, u)), ...curveDomain(c).map((u) => curvePoint(c, u))] as [Vec3, Vec3, Vec3, Vec3];
      if (dist(a, p) + dist(b, q) > dist(a, q) + dist(b, p) + 1e-9) {
        out.push(reverseCurve(c));
        continue;
      }
    }
    out.push(c);
  }
  return out;
};
const COLOURS: Readonly<Record<string, string>> = {
  ...{
    Black: '#000000',
    White: '#ffffff',
    Red: '#ff0000',
    Lime: '#00ff00',
    Green: '#008000',
    Blue: '#0000ff',
    Yellow: '#ffff00',
    Cyan: '#00ffff',
    Aqua: '#00ffff',
    Magenta: '#ff00ff',
    Fuchsia: '#ff00ff',
  },
  ...{ Gray: '#808080', DarkGray: '#a9a9a9', DimGray: '#696969', LightGray: '#d3d3d3', Gainsboro: '#dcdcdc', Silver: '#c0c0c0', WhiteSmoke: '#f5f5f5', SlateGray: '#708090', DarkSlateGray: '#2f4f4f' },
  ...{
    Orange: '#ffa500',
    DarkOrange: '#ff8c00',
    OrangeRed: '#ff4500',
    Tomato: '#ff6347',
    Coral: '#ff7f50',
    Salmon: '#fa8072',
    Crimson: '#dc143c',
    Firebrick: '#b22222',
    DarkRed: '#8b0000',
    Maroon: '#800000',
    IndianRed: '#cd5c5c',
  },
  ...{ Gold: '#ffd700', Goldenrod: '#daa520', Khaki: '#f0e68c', Olive: '#808000', YellowGreen: '#9acd32', OliveDrab: '#6b8e23', Chartreuse: '#7fff00', LawnGreen: '#7cfc00', GreenYellow: '#adff2f' },
  ...{
    DarkGreen: '#006400',
    ForestGreen: '#228b22',
    SeaGreen: '#2e8b57',
    LimeGreen: '#32cd32',
    LightGreen: '#90ee90',
    PaleGreen: '#98fb98',
    SpringGreen: '#00ff7f',
    Teal: '#008080',
    DarkCyan: '#008b8b',
    Turquoise: '#40e0d0',
    Aquamarine: '#7fffd4',
  },
  ...{
    SkyBlue: '#87ceeb',
    DeepSkyBlue: '#00bfff',
    LightBlue: '#add8e6',
    SteelBlue: '#4682b4',
    CornflowerBlue: '#6495ed',
    DodgerBlue: '#1e90ff',
    RoyalBlue: '#4169e1',
    MediumBlue: '#0000cd',
    DarkBlue: '#00008b',
    Navy: '#000080',
    MidnightBlue: '#191970',
    SlateBlue: '#6a5acd',
  },
  ...{
    Purple: '#800080',
    Violet: '#ee82ee',
    DarkViolet: '#9400d3',
    BlueViolet: '#8a2be2',
    Indigo: '#4b0082',
    Orchid: '#da70d6',
    Plum: '#dda0dd',
    Lavender: '#e6e6fa',
    Pink: '#ffc0cb',
    LightPink: '#ffb6c1',
    HotPink: '#ff69b4',
    DeepPink: '#ff1493',
  },
  ...{
    Brown: '#a52a2a',
    SaddleBrown: '#8b4513',
    Sienna: '#a0522d',
    Chocolate: '#d2691e',
    Peru: '#cd853f',
    Tan: '#d2b48c',
    Wheat: '#f5deb3',
    Beige: '#f5f5dc',
    Ivory: '#fffff0',
    Snow: '#fffafa',
    Linen: '#faf0e6',
    Transparent: '#ffffff00',
  },
};
for (const [name, c] of Object.entries(COLOURS)) NAMED.set(`ff${c.slice(1).toLowerCase()}`, name);
const colourOf = (s: string): Color => {
  const c = asColour(s);
  return new Color(c.a, c.r, c.g, c.b);
};

const named = (name: string, make: HostType['make'], cls: abstract new (...a: never[]) => Net, more: Partial<HostType> = {}): HostType => ({
  name,
  ...(make ? { make } : {}),
  is: (v) => v instanceof cls,
  ...more,
});
const CURVE_GIVES =
  'Degree:int,Order:int,SpanCount:int,PointCount:int,IsClosed:bool,Domain:Interval,PointAt:Point3d,PointAtStart:Point3d,PointAtEnd:Point3d,PointAtLength:Point3d,PointAtNormalizedLength:Point3d,TangentAt:Vector3d,TangentAtStart:Vector3d,TangentAtEnd:Vector3d,CurvatureAt:Vector3d,GetLength:double,ClosestPoint:bool,FrameAt:bool,PerpendicularFrameAt:bool,GetPerpendicularFrames:Plane[],DivideByCount:double[],DivideByLength:double[],DivideEquidistant:Point3d[],Split:Curve[],Offset:Curve[],Trim:Curve,Extend:Curve,DuplicateCurve:Curve,DuplicateSegments:Curve[],Contains:PointContainment,ClosedCurveOrientation:CurveOrientation,IsPlanar:bool,IsLinear:bool,IsCircle:bool,IsArc:bool,IsPolyline:bool,TryGetPolyline:bool,TryGetCircle:bool,TryGetArc:bool,TryGetPlane:bool,GetBoundingBox:BoundingBox,LengthParameter:bool,NormalizedLengthParameter:bool,ToNurbsCurve:NurbsCurve,Transform:bool,Translate:bool,Rotate:bool,Scale:bool,Reverse:bool,SpanDomain:Interval,IsValid:bool';
const curveKind = (name: string, make?: HostType['make'], own?: Record<string, Fn>, gives = ''): HostType => ({
  name,
  ...(make ? { make } : {}),
  is: (v) => v instanceof Curve,
  ...(own ? { own } : {}),
  from: (v) => (isCurved(v) ? new Curve(curveOf(v)) : undefined),
  gives: `${CURVE_GIVES}${gives}`,
});
const SURFACE_GIVES =
  'Domain:Interval,PointAt:Point3d,NormalAt:Vector3d,Degree:int,SpanCount:int,OrderU:int,OrderV:int,IsClosed:bool,FrameAt:bool,ClosestPoint:bool,IsPlanar:bool,IsoCurve:Curve,ToBrep:Brep,SetDomain:bool,GetBoundingBox:BoundingBox,Transform:bool,Offset:Surface,Trim:Surface';
const isSolid = (v: unknown): boolean =>
  v instanceof Surface || v instanceof Box || v instanceof BoundingBox || v instanceof Sphere || v instanceof Cylinder || v instanceof Cone || v instanceof Torus || v instanceof SubD;

/** Something a function is to hand back by reference. */
export const isOut = (x: unknown): x is { v: unknown } => x !== null && typeof x === 'object' && !(x instanceof Net) && !Array.isArray(x) && 'v' in x && Object.keys(x).length === 1;
/** Of every result which of the things given are in it, by a place on each. */
const whence = (made: readonly Brep[], given: readonly Brep[]): List => {
  const at = given.map((b) => {
    const out: { v: unknown } = { v: null };
    return ((b.Faces.$get(0) as unknown as { TryGetInteriorPoint(o: unknown): boolean }).TryGetInteriorPoint(out) ? xyz(out.v) : (b.$reach()[0] as Vec3)) as Vec3;
  });
  return new List(made.map((m) => at.flatMap((p, i) => (dist(xyz(m.ClosestPoint(pt(p))), p) < 1e-5 ? [i] : []))));
};
const midPoint = (c: CoreCurve): Vec3 => curvePoint(c, paramAtLength(c, curveLength(c) / 2));
/** Which of several curves a point is nearest to. */
const nearestOf = (l: readonly CoreCurve[], p: Vec3): number => l.reduce((best, c, i) => ((d) => (d < best.d ? { d, i } : best))(dist(curvePoint(c, closestParam(c, p)), p)), { d: Infinity, i: -1 }).i;
/** Whether a point lies in a closed flat curve, or on it. */
const within = (c: CoreCurve, p: Vec3): boolean =>
  dist(curvePoint(c, closestParam(c, p)), p) < 1e-6 || new Curve(c).Contains(pt(p), new Plane(curvePlane(c) ?? { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] })).name === 'Inside';
/** Curves joined only where one ends and another begins, all running the way they ran. */
function inOrder(l: readonly CoreCurve[], tol: number): CoreCurve[] {
  const runs = l.map((c) => [c]);
  const from = (r: readonly CoreCurve[]) => curvePoint(r[0] as CoreCurve, curveDomain(r[0] as CoreCurve)[0]);
  const to = (r: readonly CoreCurve[]) => curvePoint(r.at(-1) as CoreCurve, curveDomain(r.at(-1) as CoreCurve)[1]);
  for (let more = true; more; ) {
    more = false;
    for (let i = 0; i < runs.length && !more; i++)
      for (let j = 0; j < runs.length && !more; j++)
        if (i !== j && dist(to(runs[i] as CoreCurve[]), from(runs[j] as CoreCurve[])) <= tol) {
          (runs[i] as CoreCurve[]).push(...(runs[j] as CoreCurve[]));
          runs.splice(j, 1);
          more = true;
        }
  }
  return runs.flatMap((r) => {
    const made = joinCurves(r, tol);
    return made.map((c) => (r.length > 1 && dist(curvePoint(c, curveDomain(c)[0]), from(r)) > tol ? reverseCurve(c) : c));
  });
}
const INTERPOLATE: Fn = (l, d = 3, knots?, start?, end?) => {
  const p = points(l);
  if (p.length < 2) return null;
  if (start !== undefined || end !== undefined) {
    // With the ways it is to set out and arrive.
    const [a, b] = [start, end].map((t) => (t instanceof Vector3d && t.IsValid && !t.IsZero ? xyz(t) : null));
    const style = knots instanceof NetEnum ? knots.name : 'Chord';
    if (a || b) return new Curve(splineThrough(p, { start: a, end: b, style: style.startsWith('Uniform') ? 'uniform' : style.startsWith('ChordSquareRoot') ? 'root' : 'chord' }));
  }
  if (knots instanceof NetEnum && knots.name.endsWith('Periodic')) return new Curve(periodicThrough(dist(p[0] as Vec3, p.at(-1) as Vec3) < 1e-9 ? p.slice(0, -1) : p));
  const style = knots instanceof NetEnum ? knots.name : 'Uniform';
  // A smooth one with its places evenly spaced, by the way between them, or by its square root: evenly when nothing is said.
  if (Number(d) === 3)
    return new Curve(p.length === 2 ? overLength(polyline(p)) : splineThrough(p, { style: style.startsWith('ChordSquareRoot') ? 'root' : style.startsWith('Chord') ? 'chord' : 'uniform' }));
  return new Curve(interpolate(p, Math.max(1, Math.min(Number(d), p.length - 1))));
};
const CONTROLS: Fn = (l, d = 3) => {
  const p = points(l);
  if (p.length < 2) return null;
  if (p.length === 2) return new Curve(overLength(polyline(p)), 'LineCurve');
  if (Number(d) === 1) return new Curve(byCorner(p), 'PolylineCurve');
  // It runs over the length of the line through its control points.
  const long = p.slice(1).reduce((sum, q, i) => sum + dist(q, p[i] as Vec3), 0);
  return new Curve(reparam(makeCurve(Math.min(Number(d), p.length - 1), p), 0, long || 1));
};

export const GEOMETRY: readonly HostType[] = [
  named('Point3d', (a) => (a.length === 1 ? pt(xyz(a[0])) : new Point3d(...((a.length ? [n(a[0]), n(a[1]), n(a[2] ?? 0)] : [0, 0, 0]) as Vec3))), Point3d, {
    is: (v) => v instanceof Point3d && !(v instanceof Vector3d),
    zero: () => new Point3d(),
    from: (v) => (v instanceof Vector3d || v instanceof ControlPoint || v instanceof PointObject ? pt(xyz(v)) : v instanceof Plane ? v.Origin : undefined),
    own: {
      get Origin() {
        return new Point3d();
      },
      get Unset() {
        return new Point3d(UNSET, UNSET, UNSET);
      },
      Add: (a: unknown, b: unknown) => pt(add(xyz(a), xyz(b))),
      Subtract: (a: unknown, b: unknown) => (b instanceof Vector3d ? pt : vec)(sub(xyz(a), xyz(b))),
      Multiply: (a: unknown, b: unknown) => (typeof a === 'number' ? pt(scale(xyz(b), a)) : pt(scale(xyz(a), n(b)))),
      Divide: (a: unknown, b: unknown) => pt(scale(xyz(a), 1 / n(b))),
      CullDuplicates: (l: unknown, t: unknown) => {
        const out: Vec3[] = [];
        for (const p of points(l)) if (!out.some((q) => dist(p, q) <= n(t))) out.push(p);
        return out.map(pt);
      },
      SortAndCullPointList: (l: unknown, t: unknown) => {
        const left = points(l).filter((p, i, list) => list.findIndex((q) => dist(p, q) <= n(t)) === i);
        const out = left.splice(0, 1);
        while (left.length) {
          const at = out.at(-1) as Vec3;
          out.push(
            left.splice(
              left.reduce((b, p, i) => (dist(p, at) < dist(left[b] as Vec3, at) ? i : b), 0),
              1,
            )[0] as Vec3,
          );
        }
        return out.map(pt);
      },
      ArePointsCoplanar: (l: unknown, t: unknown) => {
        const p = points(l);
        const pl = fitPlane(p);
        return !pl || p.every((q) => Math.abs(toPlane(pl, q)[2]) <= n(t));
      },
    },
    gives:
      'X:double,Y:double,Z:double,DistanceTo:double,DistanceToSquared:double,Origin:Point3d,Unset:Point3d,IsValid:bool,+Vector3d:Point3d,-Vector3d:Point3d,+Point3d:Point3d,-Point3d:Vector3d,*double:Point3d,*int:Point3d,/double:Point3d,/int:Point3d,double*:Point3d,int*:Point3d,CompareTo:int,EpsilonEquals:bool,CullDuplicates:Point3d[],SortAndCullPointList:Point3d[],Add:Point3d',
  }),
  named('Point3f', (a) => (a.length === 1 ? pt(xyz(a[0])) : new Point3d(...(a.map(n) as [number, number, number]))), Point3d, {
    zero: () => new Point3d(),
    gives: 'X:float,Y:float,Z:float,DistanceTo:double',
  }),
  named('Point', (a) => new PointObject(xyz(a[0])), PointObject, { from: (v) => (v instanceof Point3d ? new PointObject(xyz(v)) : undefined), gives: 'Location:Point3d' }),
  named('Vector3d', (a) => (a.length === 1 ? vec(xyz(a[0])) : new Vector3d(...((a.length ? [n(a[0]), n(a[1]), n(a[2] ?? 0)] : [0, 0, 0]) as Vec3))), Vector3d, {
    zero: () => new Vector3d(),
    from: (v) => (v instanceof Point3d ? vec(xyz(v)) : v instanceof Line ? v.Direction : undefined),
    own: {
      get XAxis() {
        return new Vector3d(1, 0, 0);
      },
      get YAxis() {
        return new Vector3d(0, 1, 0);
      },
      get ZAxis() {
        return new Vector3d(0, 0, 1);
      },
      get Zero() {
        return new Vector3d();
      },
      get Unset() {
        return new Vector3d(UNSET, UNSET, UNSET);
      },
      CrossProduct: (a: unknown, b: unknown) => vec(cross(xyz(a), xyz(b))),
      Multiply: (a: unknown, b: unknown) => (typeof a === 'number' ? vec(scale(xyz(b), a)) : typeof b === 'number' ? vec(scale(xyz(a), b)) : dot(xyz(a), xyz(b))),
      Add: (a: unknown, b: unknown) => vec(add(xyz(a), xyz(b))),
      Subtract: (a: unknown, b: unknown) => vec(sub(xyz(a), xyz(b))),
      Divide: (a: unknown, b: unknown) => vec(scale(xyz(a), 1 / n(b))),
      Negate: (a: unknown) => vec(scale(xyz(a), -1)),
      AreOrthogonal: (a: unknown, b: unknown, c: unknown) => [dot(xyz(a), xyz(b)), dot(xyz(b), xyz(c)), dot(xyz(a), xyz(c))].every((x) => Math.abs(x) < 1e-9),
      VectorAngle: (a: unknown, b: unknown, by?: unknown) => {
        // (In a plane it is the angle between what the two are there.)
        const flat = (v: Vec3): Vec3 => (by instanceof Plane ? sub(v, scale(by.z, dot(v, by.z))) : v);
        const [p, q] = [flat(xyz(a)), flat(xyz(b))];
        if (!(length(p) > 0 && length(q) > 0)) return UNSET;
        const angle = Math.atan2(length(cross(p, q)), dot(p, q));
        if (by === undefined) return angle;
        // Round a plane or an axis, anticlockwise, from nought to a whole turn.
        return dot(cross(p, q), by instanceof Plane ? by.z : xyz(by)) < 0 ? TAU - angle : angle;
      },
    },
    gives:
      'X:double,Y:double,Z:double,Length:double,SquareLength:double,IsParallelTo:int,IsPerpendicularTo:bool,Unitize:bool,Reverse:bool,Rotate:bool,IsZero:bool,IsTiny:bool,XAxis:Vector3d,YAxis:Vector3d,ZAxis:Vector3d,Zero:Vector3d,CrossProduct:Vector3d,VectorAngle:double,+Vector3d:Vector3d,-Vector3d:Vector3d,*double:Vector3d,*int:Vector3d,/double:Vector3d,/int:Vector3d,double*:Vector3d,int*:Vector3d,*Vector3d:double',
  }),
  named('Vector3f', (a) => (a.length === 1 ? vec(xyz(a[0])) : new Vector3d(...(a.map(n) as [number, number, number]))), Vector3d, {
    zero: () => new Vector3d(),
    gives: 'X:float,Y:float,Z:float,Length:double',
  }),
  named('Point2d', (a) => (a[0] instanceof Point3d ? new Point2d(a[0].X, a[0].Y) : new Point2d(...((a.length ? a.map(n) : [0, 0]) as [number, number]))), Point2d, {
    zero: () => new Point2d(),
    gives: 'X:double,Y:double,DistanceTo:double',
  }),
  named('Vector2d', (a) => new Point2d(...((a.length ? a.map(n) : [0, 0]) as [number, number]), 'Vector2d'), Point2d, {
    zero: () => new Point2d(0, 0, 'Vector2d'),
    gives: 'X:double,Y:double,Length:double',
  }),
  named('Plane', makePlane, Plane, {
    zero: () => new Plane(),
    from: (v) => (v instanceof Point3d ? new Plane(planeOf(v)) : undefined),
    own: {
      get WorldXY() {
        return new Plane();
      },
      get WorldYZ() {
        return new Plane({ o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] });
      },
      get WorldZX() {
        return new Plane({ o: [0, 0, 0], x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] });
      },
      get Unset() {
        const no = (): Vec3 => [UNSET, UNSET, UNSET];
        return new Plane({ o: no(), x: no(), y: no(), z: no() });
      },
      FitPlaneToPoints: (l: unknown, out: unknown, far?: unknown) => {
        const all = points(l);
        const p = fitPlane(all);
        (out as Out).v = new Plane(p ?? undefined);
        if (far) (far as Out).v = p ? Math.max(0, ...all.map((q) => Math.abs(toPlane(p, q)[2]))) : 0;
        return enumValue(FITS, p ? 'Success' : 'Failure');
      },
    },
    gives:
      'Origin:Point3d,OriginX:double,OriginY:double,OriginZ:double,XAxis:Vector3d,YAxis:Vector3d,ZAxis:Vector3d,Normal:Vector3d,PointAt:Point3d,ClosestPoint:Point3d,DistanceTo:double,WorldXY:Plane,WorldYZ:Plane,WorldZX:Plane,Rotate:bool,Translate:bool,Transform:bool,IsValid:bool,Clone:Plane',
  }),
  named('Interval', (a) => (a.length ? new Interval(n(a[0]), n(a[1])) : new Interval()), Interval, {
    zero: () => new Interval(),
    own: {
      get Unset() {
        return new Interval(UNSET, UNSET);
      },
      FromUnion: (a: unknown, b: unknown) => new Interval(Math.min(interval(a).Min, interval(b).Min), Math.max(interval(a).Max, interval(b).Max)),
      FromIntersection: (a: unknown, b: unknown) => {
        const [lo, hi] = [Math.max(interval(a).Min, interval(b).Min), Math.min(interval(a).Max, interval(b).Max)];
        return lo <= hi ? new Interval(lo, hi) : new Interval(UNSET, UNSET);
      },
    },
    gives: 'T0:double,T1:double,Min:double,Max:double,Mid:double,Length:double,ParameterAt:double,NormalizedParameterAt:double,IncludesParameter:bool,IsValid:bool',
  }),
  named(
    'Line',
    (a) => {
      if (a.length === 6) return new Line([n(a[0]), n(a[1]), n(a[2])], [n(a[3]), n(a[4]), n(a[5])]);
      if (a.length === 3) return new Line(xyz(a[0]), add(xyz(a[0]), scale(unit(xyz(a[1])), n(a[2]))));
      return a.length === 2 ? new Line(xyz(a[0]), a[1] instanceof Vector3d ? add(xyz(a[0]), xyz(a[1])) : xyz(a[1])) : new Line();
    },
    Line,
    {
      zero: () => new Line(),
      from: (v) => (v instanceof Curve && v.IsLinear() ? lineOf(v) : undefined),
      own: {
        get Unset() {
          return new Line([UNSET, UNSET, UNSET], [UNSET, UNSET, UNSET]);
        },
        TryFitLineToPoints: (l: unknown, out: unknown) => {
          const p = points(l);
          const pl = fitPlane(p);
          if (p.length < 2) return false;
          const c = scale(
            p.reduce((s, q) => add(s, q), [0, 0, 0] as Vec3),
            1 / p.length,
          );
          // The way the points spread most: by letting the spread act on a guess, over and over.
          let d = pl ? pl.x : sub(p.at(-1) as Vec3, p[0] as Vec3);
          for (let i = 0; i < 200; i++) {
            const e = p.reduce<Vec3>((s, q) => add(s, scale(sub(q, c), dot(sub(q, c), d))), [0, 0, 0]);
            if (length(e) < 1e-300) return false;
            d = unit(e);
          }
          const t = p.map((q) => dot(sub(q, c), d));
          (out as Out).v = new Line(add(c, scale(d, Math.min(...t))), add(c, scale(d, Math.max(...t))));
          return true;
        },
      },
      gives:
        'From:Point3d,To:Point3d,Length:double,Direction:Vector3d,UnitTangent:Vector3d,PointAt:Point3d,PointAtLength:Point3d,ClosestPoint:Point3d,DistanceTo:double,ClosestParameter:double,MinimumDistanceTo:double,MaximumDistanceTo:double,FromX:double,FromY:double,FromZ:double,ToX:double,ToY:double,ToZ:double,IsValid:bool,ToNurbsCurve:NurbsCurve,BoundingBox:BoundingBox,Extend:bool,Transform:bool',
    },
  ),
  named('Polyline', (a) => new Polyline(a.length && canEach(a[0]) ? points(a[0]) : []), Polyline, {
    from: (v) =>
      v instanceof Curve && v.c.degree === 1
        ? new Polyline(v.c.points)
        : v instanceof Rectangle3d
          ? v.ToPolyline()
          : v instanceof Line
            ? new Polyline([v.a, v.b])
            : v instanceof List
              ? new Polyline(points(v))
              : undefined,
    own: {
      CreateInscribedPolygon: (c: unknown, k: unknown) => polygon(c as Circle, Number(k), 1),
      // (The middle of a side lies where the circle begins.)
      CreateCircumscribedPolygon: (c: unknown, k: unknown) => polygon(c as Circle, Number(k), 1 / Math.cos(Math.PI / Number(k)), 0.5),
    },
    gives:
      '$elem:Point3d,Count:int,Length:double,SegmentCount:int,IsClosed:bool,IsValid:bool,PointAt:Point3d,TangentAt:Vector3d,ClosestPoint:Point3d,ClosestParameter:double,CenterPoint:Point3d,SegmentAt:Line,GetSegments:Line[],First:Point3d,Last:Point3d,IndexOf:int,ToNurbsCurve:NurbsCurve,ToPolylineCurve:PolylineCurve,BoundingBox:BoundingBox,Duplicate:Polyline',
  }),
  named('Point3dList', (a) => new PointList(a.length && canEach(a[0]) ? points(a[0]) : []), PointList, { gives: '$elem:Point3d,Count:int,BoundingBox:BoundingBox,IndexOf:int' }),
  named('Circle', makeCircle, Circle, {
    zero: () => new Circle(new Plane(), 0),
    from: circleFrom,
    own: {
      TryFitCircleToPoints: (l: unknown, out: unknown) => {
        const p = points(l);
        const pl = fitPlane(p);
        if (!pl || p.length < 3) return false;
        // Least squares in the plane of the points: x² + y² = 2ax + 2by + c.
        const q = p.map((k) => toPlane(pl, k));
        const s = new NumberTable(3, 3);
        const r = [0, 0, 0];
        for (const [x, y] of q) {
          const row = [2 * x, 2 * y, 1];
          for (let i = 0; i < 3; i++) {
            r[i] = (r[i] as number) + (row[i] as number) * (x * x + y * y);
            for (let j = 0; j < 3; j++) s.$set(i, j, s.$get(i, j) + (row[i] as number) * (row[j] as number));
          }
        }
        if (!s.Invert(1e-12)) return false;
        const [a, b, c] = [0, 1, 2].map((i) => [0, 1, 2].reduce((t, j) => t + s.$get(i, j) * (r[j] as number), 0)) as [number, number, number];
        (out as Out).v = new Circle(new Plane(movePlane(pl, fromPlane(pl, [a, b, 0]))), Math.sqrt(c + a * a + b * b));
        return true;
      },
    },
    gives:
      'Radius:double,Diameter:double,Circumference:double,Center:Point3d,Normal:Vector3d,Plane:Plane,PointAt:Point3d,TangentAt:Vector3d,ClosestPoint:Point3d,ClosestParameter:bool,ToNurbsCurve:NurbsCurve,BoundingBox:BoundingBox,Transform:bool',
  }),
  named('Arc', makeArc, Arc, {
    zero: () => new Arc(new Plane(), 0, 0, 0),
    from: arcOf,
    gives:
      'Radius:double,Angle:double,AngleDegrees:double,Length:double,StartAngle:double,EndAngle:double,StartPoint:Point3d,MidPoint:Point3d,EndPoint:Point3d,Center:Point3d,PointAt:Point3d,Plane:Plane,ToNurbsCurve:NurbsCurve,IsCircle:bool',
  }),
  named('Ellipse', (a) => new Ellipse(planeOf(a[0]), n(a[1]), n(a[2])), Ellipse, { gives: 'Radius1:double,Radius2:double,Plane:Plane,ToNurbsCurve:NurbsCurve' }),
  named('Rectangle3d', makeRectangle, Rectangle3d, {
    from: rectangleFrom,
    gives:
      'Width:double,Height:double,Area:double,Circumference:double,Center:Point3d,Corner:Point3d,PointAt:Point3d,Contains:PointContainment,Plane:Plane,X:Interval,Y:Interval,ToNurbsCurve:NurbsCurve,ToPolyline:Polyline',
  }),
  named(
    'BoundingBox',
    (a) =>
      a.length === 1
        ? BoundingBox.of(points(a[0]))
        : a.length === 2
          ? new BoundingBox(xyz(a[0]), xyz(a[1]))
          : a.length === 6
            ? new BoundingBox([n(a[0]), n(a[1]), n(a[2])], [n(a[3]), n(a[4]), n(a[5])])
            : new BoundingBox(),
    BoundingBox,
    {
      zero: () => new BoundingBox([1, 0, 0], [-1, 0, 0]),
      own: {
        get Empty() {
          return new BoundingBox([1, 0, 0], [-1, 0, 0]);
        },
        get Unset() {
          return new BoundingBox([UNSET, UNSET, UNSET], [UNSET, UNSET, UNSET]);
        },
        Union: (a: unknown, b: unknown) => {
          const c = (a as BoundingBox).$copy();
          c.Union(b);
          return c;
        },
        Intersection: (a: unknown, b: unknown) => {
          const [p, q] = [a as BoundingBox, b as BoundingBox];
          return new BoundingBox(p.lo.map((x, i) => Math.max(x, q.lo[i] as number)) as unknown as Vec3, p.hi.map((x, i) => Math.min(x, q.hi[i] as number)) as unknown as Vec3);
        },
      },
      gives:
        'Min:Point3d,Max:Point3d,Center:Point3d,Diagonal:Vector3d,Area:double,Volume:double,Contains:bool,IsValid:bool,PointAt:Point3d,ClosestPoint:Point3d,GetCorners:Point3d[],GetEdges:Line[],ToBrep:Brep,Empty:BoundingBox',
    },
  ),
  named('Box', makeBox, Box, {
    from: (v) => (v instanceof BoundingBox ? v.$box() : undefined),
    gives:
      'X:Interval,Y:Interval,Z:Interval,Plane:Plane,Volume:double,Area:double,Center:Point3d,PointAt:Point3d,ClosestPoint:Point3d,GetCorners:Point3d[],Contains:bool,ToBrep:Brep,BoundingBox:BoundingBox',
  }),
  named('Sphere', (a) => new Sphere(planeOf(a[0]), n(a[1])), Sphere, {
    gives: 'Radius:double,Diameter:double,Center:Point3d,PointAt:Point3d,ClosestPoint:Point3d,ToBrep:Brep,ToNurbsSurface:NurbsSurface,BoundingBox:BoundingBox',
  }),
  named(
    'Cylinder',
    (a) =>
      new Cylinder(
        circleFrom(a[0]) ?? (fail('InvalidCastException', 'A Cylinder stands on a Circle.') as never),
        Math.min(0, a[1] === undefined ? 0 : n(a[1])),
        Math.max(0, a[1] === undefined ? 1 : n(a[1])),
      ),
    Cylinder,
    { gives: 'Radius:double,TotalHeight:double,Center:Point3d,Axis:Vector3d,ToBrep:Brep' },
  ),
  named('Cone', (a) => new Cone(planeOf(a[0]), n(a[1]), n(a[2])), Cone, { gives: 'Radius:double,Height:double,ApexPoint:Point3d,BasePoint:Point3d,ToBrep:Brep' }),
  named('Torus', (a) => new Torus(planeOf(a[0]), n(a[1]), n(a[2])), Torus, { gives: 'MajorRadius:double,MinorRadius:double,ToNurbsSurface:NurbsSurface' }),
  named('Transform', (a) => new Transform(typeof a[0] === 'number' ? scaling([0, 0, 0], a[0]) : a[0] instanceof Transform ? a[0].m : IDENTITY), Transform, {
    zero: () => new Transform(new Array<number>(16).fill(0)),
    own: {
      get Identity() {
        return new Transform();
      },
      get ZeroTransformation() {
        return new Transform([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
      },
      Translation: (x: unknown, y?: unknown, z?: unknown) => new Transform(translation(y === undefined ? xyz(x) : [n(x), n(y), n(z)])),
      Scale: (p: unknown, x: unknown, y?: unknown, z?: unknown) => new Transform(p instanceof Plane ? scalingIn(p, n(x), n(y), n(z)) : scaling(xyz(p), n(x))),
      Rotation: (...a: unknown[]) => {
        if (a.length === 2) return new Transform(rotation(xyz(a[1]), [0, 0, 1], n(a[0])));
        if (a.length === 4) return new Transform(rotation(xyz(a[3]), xyz(a[2]), Math.atan2(n(a[0]), n(a[1]))));
        if (a.length === 6) return new Transform(planeToPlane({ o: [0, 0, 0], x: xyz(a[0]), y: xyz(a[1]), z: xyz(a[2]) }, { o: [0, 0, 0], x: xyz(a[3]), y: xyz(a[4]), z: xyz(a[5]) }));
        if (typeof a[0] === 'number') return new Transform(rotation(xyz(a[2]), xyz(a[1]), a[0]));
        const [from, to, c] = [unit(xyz(a[0])), unit(xyz(a[1])), xyz(a[2])];
        const axis = cross(from, to);
        return new Transform(rotation(c, length(axis) > 1e-12 ? axis : perpendicular(from), Math.atan2(length(axis), dot(from, to))));
      },
      Mirror: (p: unknown, z?: unknown) => new Transform(p instanceof Plane ? mirror(p.o, p.z) : mirror(xyz(p), xyz(z))),
      PlaneToPlane: (a: unknown, b: unknown) => new Transform(planeToPlane(planeOf(a), planeOf(b))),
      ChangeBasis: (a: unknown, b: unknown) => new Transform(multiply(planeInverse(planeOf(b)), planeMatrix(planeOf(a)))),
      PlanarProjection: (p: unknown) => new Transform(projection(planeOf(p))),
      ProjectAlong: (p: unknown, d: unknown) => {
        const [pl, w] = [planeOf(p), xyz(d)];
        const k = dot(w, pl.z);
        if (Math.abs(k) < 1e-15) fail('ArgumentException', 'The direction runs along the plane.');
        const m = [0, 1, 2].flatMap((i) => [...[0, 1, 2].map((j) => (i === j ? 1 : 0) - ((w[i] as number) * (pl.z[j] as number)) / k), ((w[i] as number) * dot(pl.o, pl.z)) / k]);
        return new Transform([...m, 0, 0, 0, 1]);
      },
      Shear: (p: unknown, x: unknown, y: unknown, z: unknown) => {
        const pl = planeOf(p);
        const [a, b, c] = [xyz(x), xyz(y), xyz(z)];
        return new Transform(multiply([a[0], b[0], c[0], pl.o[0], a[1], b[1], c[1], pl.o[1], a[2], b[2], c[2], pl.o[2], 0, 0, 0, 1], planeInverse(pl)));
      },
      Multiply: (a: unknown, b: unknown) => new Transform(multiply(matrix(a), matrix(b))),
    },
    gives:
      'Determinant:double,IsValid:bool,IsIdentity:bool,TryGetInverse:bool,Identity:Transform,Translation:Transform,Scale:Transform,Rotation:Transform,Mirror:Transform,PlaneToPlane:Transform,ChangeBasis:Transform,*Transform:Transform,*Point3d:Point3d,*Vector3d:Vector3d,$elem:double',
  }),
  named('Matrix', (a) => (a[0] instanceof Transform ? new NumberTable(4, 4, [...a[0].m]) : new NumberTable(Number(a[0]), Number(a[1]))), NumberTable, {
    gives: '$elem:double,RowCount:int,ColumnCount:int,Invert:bool,IsSquare:bool,Duplicate:Matrix,*Matrix:Matrix,+Matrix:Matrix',
  }),
  curveKind(
    'Curve',
    undefined,
    {
      CreateInterpolatedCurve: INTERPOLATE,
      CreateControlPointCurve: CONTROLS,
      /** Joined end to end; `keep`: only where one ends and the next begins, none turned round.  Which of the results each went into is told too. */
      JoinCurves: (l, t = 1e-3, keep?: unknown, ...more: unknown[]) => {
        const given = curvesOf(l);
        const tol = Math.max(1e-9, typeof t === 'number' ? t : 1e-3);
        const made = keep === true ? inOrder(given, tol) : joinCurves(given, tol);
        const key = more.find(isOut);
        if (key) key.v = given.map((c) => nearestOf(made, midPoint(c)));
        return made.map((c) => new Curve(c));
      },
      CreateBooleanUnion: (l, _t?: unknown, map?: unknown) => {
        const made = region('b.regionunion', l) as Curve[];
        if (isOut(map)) map.v = curvesOf(l).map((c) => made.findIndex((r) => within(r.c, midPoint(c))));
        return made;
      },
      CreateBooleanDifference: (a, b) => region('b.regiondiff', a, b),
      CreateBooleanIntersection: (a, b) => region('b.regionint', a, b),
      CreateTweenCurves: (a, b, k) => tweenCurves(curveOf(a), curveOf(b), Number(k)).map((c) => new Curve(c)),
      CreateMeanCurve: (a, b) => new Curve(tweenCurves(curveOf(a), curveOf(b), 1)[0] as CoreCurve),
      CreateBlendCurve: (a, b, how) => new Curve(blendCurve(curveOf(a), 'end', curveOf(b), 'start', how instanceof NetEnum ? (Math.min(2, how.value) as 0 | 1 | 2) : 1)),
      CreateFillet: (a, b, r, ta, tb) => {
        // Of each curve the side the parameter lies on is kept.
        const [p, q] = [curveOf(a), curveOf(b)];
        const { arc } = curveFillet(p, curvePoint(p, asKept(a, ta)), q, curvePoint(q, asKept(b, tb)), n(r));
        return arc ? (arcOf(new Curve(arc)) ?? null) : null;
      },
      CreateFilletCornersCurve: (c, r) => {
        const k = curveOf(c);
        const p = corners(k);
        return new Curve(joinCurves(roundCorners(isClosedCurve(k) ? p.slice(0, -1) : p, n(r), isClosedCurve(k)), 1e-6)[0] as CoreCurve);
      },
      ProjectToPlane: (c, p) => new Curve(transformCurve(curveOf(c), projection(planeOf(p)))),
      ProjectToBrep: (c, b, d, _t?: unknown, ...more: unknown[]) => {
        const cast = (l: readonly CoreCurve[], onto: readonly unknown[]): Curve[] =>
          run<CoreCurve[]>('project', { curves: l, targets: onto.map((x) => ({ brep: brepOf(x).b.brep })), direction: xyz(d) }).map((k) => new Curve(k));
        const told = more.filter(isOut);
        if (!told.length) return cast(curvesOf(c), all(b));
        // One by one, so that it can be told which curve on which solid each comes from.
        const found = curvesOf(c).flatMap((k, i) => all(b).flatMap((x, j) => cast([k], [x]).map((made) => ({ made, i, j }))));
        (told.at(-1) as { v: unknown }).v = found.map((f) => f.j);
        if (told.length > 1) (told[0] as { v: unknown }).v = found.map((f) => f.i);
        return found.map((f) => f.made);
      },
      PullToBrepFace: (c, f) => [new Curve(pullCurve(curveOf(c), surfaceOf(f)))],
      PlanarCurveCollision: (a, b) => curveCurveIntersections(curveOf(a), curveOf(b)).length > 0,
      DoDirectionsMatch: (a, b) => dot(curveTangent(curveOf(a), curveDomain(curveOf(a))[0]), curveTangent(curveOf(b), curveDomain(curveOf(b))[0])) > 0,
    },
    ',CreateInterpolatedCurve:Curve,CreateControlPointCurve:Curve,JoinCurves:Curve[],CreateBooleanUnion:Curve[],CreateBooleanDifference:Curve[],CreateBooleanIntersection:Curve[],CreateTweenCurves:Curve[],CreateFilletCornersCurve:Curve,ProjectToPlane:Curve,ProjectToBrep:Curve[],CreateBlendCurve:Curve',
  ),
  curveKind(
    'NurbsCurve',
    (a) => {
      if (a.length === 1) return new Curve(curveOf(a[0]));
      const [degree, count] = a.length >= 4 ? [Number(a[2]) - 1, Number(a[3])] : [Number(a[0]), Number(a[1])];
      if (!(count > degree && degree > 0)) return fail('ArgumentException', 'A curve needs more control points than its degree.');
      return new Curve(makeCurve(degree, new Array<Vec3>(count).fill([0, 0, 0])));
    },
    {
      Create: (periodic, d, l) => {
        const p = points(l);
        if (p.length <= Number(d)) return null;
        if (!periodic) return new Curve(reparam(makeCurve(Number(d), p), 0, p.length - Number(d)));
        // Smooth all the way round: the points are gone round once more by as many as its degree.
        const round = dist(p[0] as Vec3, p.at(-1) as Vec3) < 1e-9 ? p.slice(0, -1) : p;
        const [q, k] = [Number(d), round.length];
        const pts = [...round, ...round.slice(0, q)];
        return new Curve({ degree: q, knots: Array.from({ length: k + 2 * q + 1 }, (_, i) => i - q), points: pts, weights: pts.map(() => 1) });
      },
      CreateFromLine: (v) => (v as Line).ToNurbsCurve(),
      CreateFromArc: (v) => (v as Arc).ToNurbsCurve(),
      CreateFromCircle: (v) => (v as Circle).ToNurbsCurve(),
      CreateFromEllipse: (v) => (v as Ellipse).ToNurbsCurve(),
      CreateInterpolatedCurve: INTERPOLATE,
      CreateControlPointCurve: CONTROLS,
    },
    ',Create:NurbsCurve,CreateFromLine:NurbsCurve,CreateFromArc:NurbsCurve,CreateFromCircle:NurbsCurve',
  ),
  // A line or an arc with a range said, or over its length; another curve as it is.
  curveKind('LineCurve', (a) => {
    if (a[0] instanceof Curve) return new Curve(a[0].c, 'LineCurve');
    const c = a[0] instanceof Line ? curveOf(a[0]) : polyline([xyz(a[0]), xyz(a[1])]);
    return new Curve(a[0] instanceof Line && a.length === 3 ? reparam(c, n(a[1]), n(a[2])) : overLength(c), 'LineCurve');
  }),
  curveKind('ArcCurve', (a) => {
    if (a[0] instanceof Curve) return new Curve(a[0].c, 'ArcCurve');
    const c = a.length === 3 ? reparam(curveOf(a[0]), n(a[1]), n(a[2])) : overLength(curveOf(a[0]));
    DRAWN.set(c, a[0] instanceof Circle ? new Arc(a[0].Plane, a[0].Radius) : (a[0] as Arc).$copy());
    return new Curve(c, 'ArcCurve');
  }),
  curveKind('PolylineCurve', (a) => new Curve(a[0] instanceof Curve ? a[0].c : byCorner(points(a[0])), 'PolylineCurve')),
  curveKind('PolyCurve', () => new PolyCurve()),
  curveKind('BrepEdge'),
  OBJECT_TYPE,
  makeEnum('CurveEnd', ['None', 'Start', 'End', 'Both']),
  makeEnum('CurveExtensionStyle', ['Line', 'Arc', 'Smooth']),
  makeEnum('CurveOffsetCornerStyle', ['None', 'Sharp', 'Round', 'Smooth', 'Chamfer']),
  makeEnum('CurveKnotStyle', ['Uniform', 'Chord', 'ChordSquareRoot', 'UniformPeriodic', 'ChordPeriodic', 'ChordSquareRootPeriodic']),
  makeEnum('Continuity', [
    'None',
    'C0_continuous',
    'C1_continuous',
    'C2_continuous',
    'G1_continuous',
    'G2_continuous',
    'C0_locus_continuous',
    'C1_locus_continuous',
    'C2_locus_continuous',
    'G1_locus_continuous',
    'G2_locus_continuous',
    'Cinfinity_continuous',
    'Gsmooth_continuous',
  ]),
  makeEnum('BlendContinuity', ['Position', 'Tangency', 'Curvature', 'G3', 'G4']),
  makeEnum('IsoStatus', ['None', 'X', 'Y', 'West', 'South', 'East', 'North']),
  makeEnum('LoftType', ['Normal', 'Loose', 'Tight', 'Straight', 'Developable', 'Uniform']),
  makeEnum('PipeCapMode', ['None', 'Flat', 'Round']),
  makeEnum('EdgeAdjacency', ['None', 'Naked', 'Interior', 'NonManifold']),
  makeEnum('BrepSolidOrientation', ['None', 'Outward', 'Inward', 'Unknown'], [0, 1, -1, 2]),
  makeEnum('PlaneFitResult', ['Success', 'Inconclusive', 'Failure'], [0, 1, -1]),
  makeEnum('LineSphereIntersection', ['None', 'Single', 'Multiple']),
  makeEnum('LineCircleIntersection', ['None', 'Single', 'Multiple']),
  INSIDE,
  TURNS,
  {
    name: 'Surface',
    is: (v) => v instanceof Surface,
    from: (v) =>
      v instanceof Brep && v.b.faces === 1 ? new Surface(surfaceOf(v)) : v instanceof Sphere || v instanceof Cylinder || v instanceof Cone || v instanceof Torus ? v.ToNurbsSurface() : undefined,
    own: {
      CreateExtrusion: (c: unknown, d: unknown) => new Surface(extrude(curveOf(c), xyz(d))),
      CreateExtrusionToPoint: (c: unknown, p: unknown) => surfaceIn(component('f.extrudept', cv(curveOf(c)), { t: 'pt', p: xyz(p) })[0]),
    },
    gives: `${SURFACE_GIVES},CreateExtrusion:Surface,CreateExtrusionToPoint:Surface`,
  },
  {
    name: 'NurbsSurface',
    is: (v) => v instanceof Surface,
    from: (v) => (v instanceof Brep && v.b.faces === 1 ? new Surface(surfaceOf(v)) : undefined),
    own: {
      Create: (_dim: unknown, _rational: unknown, ou: unknown, ov: unknown, cu: unknown, cv_: unknown) =>
        new Surface(
          surfaceOn(
            Array.from({ length: Number(cu) }, (_, i) => Array.from({ length: Number(cv_) }, (_x, j): Vec3 => [i, j, 0])),
            Number(ou) - 1,
            Number(ov) - 1,
          ),
        ),
      CreateFromCorners: (a: unknown, b: unknown, c: unknown, d?: unknown) => new Surface(planeSurface(xyz(a), xyz(b), xyz(c), d === undefined || typeof d === 'number' ? xyz(c) : xyz(d))),
      CreateFromPoints: (l: unknown, u: unknown, v: unknown, du: unknown = 3, dv: unknown = 3) => new Surface(surfaceOn(net(l, u, v), Number(du), Number(dv))),
      CreateThroughPoints: (l: unknown, u: unknown, v: unknown, du: unknown = 3, dv: unknown = 3, roundU?: unknown, roundV?: unknown) =>
        new Surface(
          roundU === true || roundV === true
            ? surfaceThroughGrid(net(l, u, v), Math.min(Number(du), Number(u) - 1), Math.min(Number(dv), Number(v) - 1), roundU === true, roundV === true)
            : surfaceThroughPoints(net(l, u, v), Math.min(Number(du), Number(u) - 1), Math.min(Number(dv), Number(v) - 1)),
        ),
      /** Along the curves first, over the longer of their two ranges, and from the one to the other. */
      CreateRuledSurface: (a: unknown, b: unknown) => {
        const size = (c: unknown): number => {
          const [lo, hi] = curveDomain(curveOf(c));
          return hi - lo;
        };
        const s = new Surface(ruled(curveOf(a), curveOf(b)));
        s.SetDomain(0, new Interval(0, Math.max(size(a), size(b))));
        return s;
      },
      CreateNetworkSurface: (a: unknown, ...more: unknown[]) => {
        // (0 when it went well; else 1, and no surface.)
        const said = more.find(isOut);
        if (said) said.v = 0;
        // Rhino's shorter form takes all the curves together: they are sorted by which cross the first.
        const two = more.find((x) => canEach(x));
        const list = curvesOf(a);
        const first = list[0] as CoreCurve;
        const across = two ? [] : list.map((c, i) => i > 0 && curveCurveIntersections(first, c, 1e-3).length > 0);
        const [us, vs] = two ? [list, curvesOf(two)] : [list.filter((_, i) => !across[i]), list.filter((_, i) => across[i])];
        try {
          return surfaceIn(component('f.network', us.map(cv), vs.map(cv))[0]);
        } catch (e) {
          if (!said || e instanceof Wait) throw e;
          said.v = 1;
          return null;
        }
      },
    },
    gives: `${SURFACE_GIVES},CreateFromCorners:NurbsSurface,CreateFromPoints:NurbsSurface,CreateThroughPoints:NurbsSurface,CreateRuledSurface:NurbsSurface`,
  },
  { name: 'PlaneSurface', is: (v) => v instanceof Surface, make: patchOfPlane, gives: SURFACE_GIVES },
  {
    name: 'RevSurface',
    is: (v) => v instanceof Surface,
    own: {
      Create: (c: unknown, axis: unknown, a?: unknown, b?: unknown) => {
        const l = lineOf(axis);
        const way = sub(l.b, l.a);
        const k = a === undefined || n(a) === 0 ? curveOf(c) : transformCurve(curveOf(c), rotation(l.a, way, n(a)));
        return new Surface(roundFirst(revolve(k, l.a, way, b === undefined ? TAU : n(b) - n(a)), curveDomain(k)), 'RevSurface', [true, c instanceof Curve && c.$n === 'ArcCurve'], {
          axis: [l.a, l.b],
          from: a === undefined ? 0 : n(a),
          to: b === undefined ? TAU : n(b),
        });
      },
    },
    gives: `${SURFACE_GIVES},Create:RevSurface`,
  },
  {
    name: 'Extrusion',
    is: (v) => v instanceof Brep,
    own: {
      Create: (c: unknown, h: unknown, cap: unknown = true) => {
        const k = curveOf(c);
        const p = curvePlane(k);
        if (!p) return null;
        const d = scale(p.z, n(h));
        return cap && isClosedCurve(k) ? brepFrom(component('b.extrude', [cv(k)], { t: 'vec', v: d })[0]) : new Surface(extrude(k, d)).ToBrep();
      },
    },
    gives: 'ToBrep:Brep,Create:Extrusion',
  },
  named('Brep', undefined, Brep, {
    from: (v) => (isSolid(v) ? brepOf(v) : undefined),
    own: {
      CreateBooleanUnion: (l: unknown, ...more: unknown[]) => {
        // (Where edges are open, or solids touch badly: nothing to tell when it went well, and it fails when not.)
        for (const o of more.filter(isOut)) o.v = [];
        return brepsIn(component('union', solids(l))[0]);
      },
      CreateBooleanDifference: (a: unknown, b: unknown) => all(a).flatMap((x) => brepsIn(component('difference', brepOf(x).$value(), solids(b))[0])),
      CreateBooleanIntersection: (a: unknown, b: unknown) => all(a).flatMap((x) => brepsIn(component('intersection', brepOf(x).$value(), solids(b))[0])),
      CreateBooleanSplit: (a: unknown, b: unknown) => brepOf(a).Split(b),
      CreateFromLoft: (l: unknown, start?: unknown, end?: unknown, how?: unknown, closed: unknown = false) => {
        const type = how instanceof NetEnum ? how.name : 'Normal';
        const tips = [start, end].map((p) => (p instanceof Point3d && p.IsValid ? xyz(p) : null));
        const list = oneWay(curvesOf(l));
        if (tips.some((p) => p)) {
          // Drawn in to a point at an end: a section of no size there.
          const shaped = compatible(list);
          const point = (p: Vec3): CoreCurve => ({ ...(shaped[0] as CoreCurve), points: (shaped[0] as CoreCurve).points.map(() => p), weights: (shaped[0] as CoreCurve).weights });
          return [new Surface(loft([...(tips[0] ? [point(tips[0])] : []), ...shaped, ...(tips[1] ? [point(tips[1])] : [])], 3, type === 'Straight')).ToBrep()];
        }
        if (type === 'Developable') return brepsIn(component('f.devloft', cv(list[0] as CoreCurve), cv(list[1] as CoreCurve))[0]);
        return brepsIn(component('loft', list.map(cv), type === 'Loose' || type === 'Straight' ? type : 'Normal', closed ? `loft:${JSON.stringify({ closed: true })}` : undefined)[0]);
      },
      CreateFromSweep: (r: unknown, s: unknown, ...a: unknown[]) => (a[0] instanceof Curve || canEach(a[0]) ? sweep(r, s, a[0]) : sweep(r, s)),
      CreatePlanarBreps: (l: unknown) => planar(l),
      CreateTrimmedPlane: (p: unknown, c: unknown) => planar(new Curve(transformCurve(curveOf(c), projection(planeOf(p)))))[0],
      CreatePipe: (c: unknown, r: unknown, ...a: unknown[]) => {
        const cap = a.find((x): x is NetEnum => x instanceof NetEnum);
        const radii = typeof r === 'number' ? [r] : each(r).map(n);
        const rail = cv(curveOf(c));
        if (radii.length > 1)
          return brepsIn(
            component(
              'b.pipevar',
              rail,
              radii.map((_, i) => i / (radii.length - 1)),
              radii,
              cap && cap.name !== 'None' ? 1 : 0,
            )[0],
          );
        return brepsIn(component('b.pipe', rail, radii[0] as number, cap ? cap.name : 'Flat')[0]);
      },
      CreateFromBox: (b: unknown) => {
        if (!canEach(b)) return brepOf(b);
        const c = points(b);
        return new Brep(run<OcShape[]>('polyhedra', { shapes: [BOX_RINGS.map((f) => f.map((i) => c[i] as Vec3))] })[0] as OcShape);
      },
      CreateFromSphere: (s: unknown) => brepOf(s),
      CreateFromCylinder: (c: unknown, a: unknown = true, b: unknown = true) => (c as Cylinder).ToBrep(a, b),
      CreateFromCone: (c: unknown, cap: unknown = true) => (c as Cone).ToBrep(cap),
      CreateFromTorus: (t: unknown) => brepOf(t),
      CreateFromSurface: (s: unknown) => new Surface(surfaceOf(s)).ToBrep(),
      CreateFromCornerPoints: (a: unknown, b: unknown, c: unknown, d?: unknown) => new Surface(planeSurface(xyz(a), xyz(b), xyz(c), d instanceof Point3d ? xyz(d) : xyz(c))).ToBrep(),
      CreateFromMesh: (m: unknown) => {
        const x = meshOf(m);
        return new Brep((run<OcShape[]>('polyhedra', { shapes: [x.f.map((f) => f.map((i) => x.v[i] as Vec3))] })[0] ?? fail('InvalidOperationException', 'Nothing came of it.')) as OcShape);
      },
      CreateEdgeSurface: (l: unknown) => brepFrom(component('edgesrf', ...curvesOf(l).map(cv))[0]),
      /** Through curves, points, clouds and the corners of meshes; from a surface it begins as, with so many spans, trimmed or not. */
      CreatePatch: (l: unknown, ...more: unknown[]) => {
        const list = canEach(l) ? each(l) : [l];
        const places = list.flatMap((x): Vec3[] => (x instanceof Point3d || x instanceof PointObject ? [xyz(x)] : x instanceof PointCloud ? [...x.p] : x instanceof Mesh ? [...x.v] : []));
        const start = more.find((x): x is Surface => x instanceof Surface);
        const whole = more.filter((x) => typeof x === 'number');
        const spans = more.length === 2 && start ? [] : whole.slice(0, 2).map(Number);
        const made = new Brep(
          run<OcShape>('patch', {
            curves: list.filter((x) => !(x instanceof Point3d || x instanceof PointObject || x instanceof PointCloud || x instanceof Mesh)).map(curveOf),
            points: places,
            ...(start ? { start: start.s } : {}),
            ...(spans.length === 2 && Math.max(...spans) > 0 ? { spans: Math.max(...spans), spansUV: spans } : {}),
            // (How stiff the sheet is comes after how far apart curves are looked at.)
            ...(whole.length > 3 && Number(whole[3]) > 0 ? { stiffness: Number(whole[3]) } : {}),
          }),
        );
        // (The fourth of what is told says whether it is cut off at the curves round it.)
        const trim = more.length > 3 ? more[more[0] instanceof Surface || more[0] === null ? 3 : 2] : true;
        return trim === false ? ((made.Faces.$get(0) as BrepFace).UnderlyingSurface() as Surface).ToBrep() : made;
      },
      JoinBreps: (l: unknown, t?: unknown, ...more: unknown[]) => {
        const given = each(l).map(brepOf);
        const made = joinBreps(given, typeof t === 'number' && t > 0 ? t : undefined);
        const map = more.find(isOut);
        if (map) map.v = whence(made, given);
        return made;
      },
      MergeBreps: (l: unknown) => joinBreps(each(l))[0] ?? null,
      CreateOffsetBrep: (b: unknown, d: unknown, solid: unknown = false, ...more: unknown[]) => {
        const given = brepOf(b);
        const made = brepsIn(component('b.offset', given.$value(), n(d), Boolean(solid))[0]);
        const [blends, walls] = more.filter(isOut);
        if (blends) blends.v = [];
        // The walls: faces that stand on the open edges of what was given.
        if (walls) {
          const rim = given.IsSolid ? [] : (given.DuplicateEdgeCurves(true) as Curve[]).map((c) => midPoint(c.c));
          const lies = (s: CoreSurface, p: Vec3): boolean => dist(surfacePoint(s, ...surfaceClosest(s, p)), p) < 1e-6;
          const skin = given.Faces.$each() as BrepFace[];
          const spots = (s: CoreSurface): Vec3[] => {
            const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
            return [0.2, 0.5, 0.8].flatMap((i) => [0.2, 0.5, 0.8].map((j) => surfacePoint(s, u0 + (u1 - u0) * i, v0 + (v1 - v0) * j)));
          };
          const own = (f: BrepFace) => skin.some((g) => spots(f.s).every((p) => lies(g.s, p)));
          walls.v = made.flatMap((m) => (m.Faces.$each() as BrepFace[]).filter((f) => rim.some((p) => lies(f.s, p)) && !own(f)).map((f) => f.DuplicateFace()));
        }
        return made;
      },
      /** Each edge with its radius at either end: those that are alike together, one kind after another. */
      CreateFilletEdges: (b: unknown, edges: unknown, r: unknown, to?: unknown, kind?: unknown, ..._a: unknown[]) => {
        const which = each(edges).map(Number);
        const list = (x: unknown): number[] => (typeof x === 'number' ? which.map(() => x) : each(x).map(n));
        const first = list(r);
        const last = to === undefined || to === null || !(typeof to === 'number' || canEach(to)) ? first : list(to);
        let shape = brepOf(b);
        const own = shape.Edges.$each() as Curve[];
        const middles = which.map((i) => midPoint((own[i] ?? (fail('ArgumentOutOfRangeException', `There is no edge ${i}.`) as never)).c));
        const groups = new Map<string, number[]>();
        for (const i of which.keys()) {
          const k = `${first[i] ?? first.at(-1)},${last[i] ?? last.at(-1)}`;
          groups.set(k, [...(groups.get(k) ?? []), i]);
        }
        const cut = kind instanceof NetEnum && kind.name === 'Chamfer';
        for (const [k, l] of groups) {
          const [r1, r2] = k.split(',').map(Number) as [number, number];
          // (An edge has another number once others are rounded: it is known by its middle.)
          const now_ = shape.Edges.$each() as Curve[];
          const at = l.map((i) => {
            const p = middles[i] as Vec3;
            const far = now_.map((c) => dist(curvePoint(c.c, closestParam(c.c, p)), p));
            return far.indexOf(Math.min(...far));
          });
          const brep = shape.b.brep;
          shape = new Brep(
            cut
              ? run<OcShape>('chamfer', { brep, distance: r1, edges: at })
              : r1 === r2
                ? run<OcShape>('fillet', { brep, radius: r1, edges: at })
                : run<OcShape>('filletVariable', { brep, r1, r2, edges: at }),
          );
        }
        return [shape];
      },
      CreateContourCurves: (b: unknown, p: unknown, q?: unknown, step?: unknown) => {
        const shape = brepOf(b);
        return cuts(shape, planesFrom(p, q, step)).flatMap((r) => r.curves.map((c) => new Curve(c)));
      },
    },
    gives:
      'IsSolid:bool,IsValid:bool,IsManifold:bool,GetArea:double,GetVolume:double,ClosestPoint:Point3d,IsPointInside:bool,GetBoundingBox:BoundingBox,Transform:bool,DuplicateEdgeCurves:Curve[],DuplicateNakedEdgeCurves:Curve[],DuplicateVertices:Point3d[],DuplicateBrep:Brep,CapPlanarHoles:Brep,Split:Brep[],Trim:Brep[],Faces:BrepFaceList,Edges:BrepEdgeList,Vertices:BrepVertexList,CreateBooleanUnion:Brep[],CreateBooleanDifference:Brep[],CreateBooleanIntersection:Brep[],CreateFromLoft:Brep[],CreateFromSweep:Brep[],CreatePlanarBreps:Brep[],CreatePipe:Brep[],JoinBreps:Brep[],CreateContourCurves:Curve[],CreateFromBox:Brep,CreateFromSphere:Brep,CreateEdgeSurface:Brep,CreatePatch:Brep,CreateFilletEdges:Brep[],CreateOffsetBrep:Brep[],CreateFromCornerPoints:Brep',
  }),
  { name: 'BrepFace', is: (v) => v instanceof BrepFace, gives: `${SURFACE_GIVES},FaceIndex:int,DuplicateFace:Brep,AdjacentFaces:int[],AdjacentEdges:int[],UnderlyingSurface:Surface` },
  { name: 'BrepVertex', is: (v) => v instanceof BrepVertex, gives: 'Location:Point3d,VertexIndex:int' },
  { name: 'SweepOneRail', is: () => false, make: () => new Sweeper(1) },
  { name: 'SweepTwoRail', is: () => false, make: () => new Sweeper(2) },
  {
    name: 'GeometryBase',
    is: (v) => v instanceof Shape,
    from: (v) => (v instanceof Point3d ? new PointObject(xyz(v)) : undefined),
    gives: 'GetBoundingBox:BoundingBox,Transform:bool,Translate:bool,Rotate:bool,Scale:bool,IsValid:bool',
  },
  {
    name: 'SubD',
    is: (v) => v instanceof SubD,
    from: (v) => (v instanceof Mesh ? subdOf(v) : undefined),
    own: { CreateFromMesh: (m: unknown) => subdOf(meshOf(m)) },
    gives: 'ToBrep:Brep,GetBoundingBox:BoundingBox,CreateFromMesh:SubD',
  },
  named('Mesh', () => new Mesh(), Mesh, {
    from: (v) => (v instanceof Brep || isSolid(v) ? meshed(brepOf(v)) : undefined),
    own: {
      CreateFromBrep: (b: unknown, how?: unknown) => [meshed(brepOf(b), how)],
      CreateFromSurface: (s: unknown, how?: unknown) => meshed(new Surface(surfaceOf(s)).ToBrep(), how),
      CreateFromPlanarBoundary: (c: unknown, how?: unknown) => meshed(planar(c)[0] as Brep, how),
      CreateFromClosedPolyline: (p: unknown) => {
        const m = new Mesh();
        m.v = (p as Polyline).$p().slice(0, -1);
        m.f = [m.v.map((_, i) => i)];
        return m.v.length > 4 ? Mesh.from(m.$tri()) : m;
      },
      CreateFromBox: (b: unknown, x: unknown = 1, y: unknown = 1, z: unknown = 1) => {
        const k = b instanceof BoundingBox ? b.$box() : canEach(b) ? null : (b as Box);
        const c = k ? null : points(b);
        const at = (u: number, v: number, w: number): Vec3 => {
          if (k) return xyz(k.PointAt(u, v, w));
          const mix = (p: number, q: number, t: number) => add(scale((c as Vec3[])[p] as Vec3, 1 - t), scale((c as Vec3[])[q] as Vec3, t));
          const level = (o: number) => add(scale(mix(o, o + 1, u), 1 - v), scale(mix(o + 3, o + 2, u), v));
          return add(scale(level(0), 1 - w), scale(level(4), w));
        };
        return gridBox(at, Number(x), Number(y), Number(z));
      },
      CreateFromSphere: (s: unknown, x: unknown, y: unknown) => {
        const [k, nx, ny] = [s as Sphere, Math.max(3, Number(x)), Math.max(2, Number(y))];
        const m = new Mesh();
        m.v.push(xyz(k.PointAt(0, -Math.PI / 2)));
        for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) m.v.push(xyz(k.PointAt((TAU * i) / nx, -Math.PI / 2 + (Math.PI * j) / ny)));
        m.v.push(xyz(k.PointAt(0, Math.PI / 2)));
        const id = (j: number, i: number) => 1 + (j - 1) * nx + (i % nx);
        for (let i = 0; i < nx; i++) m.f.push([0, id(1, i + 1), id(1, i)]);
        for (let j = 1; j + 1 < ny; j++) for (let i = 0; i < nx; i++) m.f.push([id(j, i), id(j, i + 1), id(j + 1, i + 1), id(j + 1, i)]);
        for (let i = 0; i < nx; i++) m.f.push([m.v.length - 1, id(ny - 1, i), id(ny - 1, i + 1)]);
        return m;
      },
      CreateFromPlane: (p: unknown, a: unknown, b: unknown, x: unknown = 1, y: unknown = 1) => {
        const [pl, u, v, nx, ny] = [planeOf(p), interval(a), interval(b), Math.max(1, Number(x)), Math.max(1, Number(y))];
        const m = new Mesh();
        for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) m.v.push(xyz(pl.PointAt(u.ParameterAt(i / nx), v.ParameterAt(j / ny))));
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) m.f.push([j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i]);
        return m;
      },
      CreateContourCurves: (m: unknown, p: unknown, q?: unknown, step?: unknown) => planesFrom(p, q, step).flatMap((k) => curvesIn(component('i.mp', meshOf(m).$value(), planeValue(k))[0])),
    },
    gives:
      'IsClosed:bool,Volume:double,ClosestPoint:Point3d,IsPointInside:bool,DisjointMeshCount:int,GetBoundingBox:BoundingBox,Compact:bool,IsValid:bool,Vertices:MeshVertexList,Faces:MeshFaceList,Normals:MeshVertexNormalList,FaceNormals:MeshFaceNormalList,VertexColors:MeshVertexColorList,TopologyVertices:MeshTopologyVertexList,TopologyEdges:MeshTopologyEdgeList,GetNakedEdges:Polyline[],GetNakedEdgePointStatus:bool[],DuplicateMesh:Mesh,SplitDisjointPieces:Mesh[],Offset:Mesh,CreateFromBrep:Mesh[],CreateFromBox:Mesh,CreateFromSphere:Mesh,CreateFromPlane:Mesh,CreateBooleanUnion:Mesh[],CreateBooleanDifference:Mesh[],CreateBooleanIntersection:Mesh[]',
  }),
  named('MeshFace', (a) => new MeshFace(a.length ? a.map(Number) : [0, 0, 0]), MeshFace, { zero: () => new MeshFace(), gives: 'A:int,B:int,C:int,D:int,IsQuad:bool,IsTriangle:bool,$elem:int' }),
  ...(
    [
      ['MeshVertexList', '$elem:Point3d,Count:int,Add:int,GetVertexFaces:int[],GetConnectedVertices:int[],CullUnused:int,ToPoint3dArray:Point3d[]'],
      ['MeshFaceList', '$elem:MeshFace,Count:int,AddFace:int,GetFaceCenter:Point3d,GetFace:MeshFace,AdjacentFaces:int[],QuadCount:int,TriangleCount:int'],
      ['MeshVertexNormalList', '$elem:Vector3d,Count:int'],
      ['MeshFaceNormalList', '$elem:Vector3d,Count:int'],
      ['MeshVertexColorList', '$elem:Color,Count:int,Add:int'],
      [
        'MeshTopologyVertexList',
        '$elem:Point3d,Count:int,ConnectedTopologyVertices:int[],ConnectedFaces:int[],MeshVertexIndices:int[],TopologyVertexIndex:int,ConnectedEdges:int[],ConnectedEdgesCount:int',
      ],
      ['MeshTopologyEdgeList', 'Count:int,EdgeLine:Line,GetTopologyVertices:IndexPair,GetConnectedFaces:int[],GetEdgeIndex:int,GetEdgesForFace:int[]'],
      ['IndexPair', 'I:int,J:int,$elem:int'],
      ['MeshPoint', 'Point:Point3d,FaceIndex:int'],
      ['BrepFaceList', '$elem:BrepFace,Count:int'],
      ['BrepEdgeList', '$elem:BrepEdge,Count:int'],
      ['BrepVertexList', '$elem:BrepVertex,Count:int'],
      ['CurveIntersections', '$elem:IntersectionEvent,Count:int'],
      ['IntersectionEvent', 'PointA:Point3d,PointB:Point3d,ParameterA:double,ParameterB:double,IsPoint:bool,IsOverlap:bool'],
      ['NurbsCurvePointList', '$elem:ControlPoint,Count:int'],
      ['NurbsCurveKnotList', '$elem:double,Count:int'],
      ['ControlPoint', 'Location:Point3d,Weight:double,X:double,Y:double,Z:double'],
      ['SurfaceCurvature', 'Gaussian:double,Mean:double,Kappa:double,Direction:Vector3d,Point:Point3d,Normal:Vector3d'],
      ['RTreeEventArgs', 'Id:int,Cancel:bool'],
    ] as const
  ).map(([name, gives]): HostType => ({ name, is: (v) => v instanceof Net && v.$n === name, gives })),
  named('MeshingParameters', () => new MeshingParameters(), MeshingParameters, {
    own: {
      get Default() {
        return new MeshingParameters();
      },
      get FastRenderMesh() {
        return new MeshingParameters(0.2);
      },
      get Coarse() {
        return new MeshingParameters(0.2);
      },
      get Minimal() {
        return new MeshingParameters(0.5);
      },
      get QualityRenderMesh() {
        return new MeshingParameters(0.01);
      },
      get Smooth() {
        return new MeshingParameters(0.01);
      },
    },
  }),
  named('PointCloud', (a) => new PointCloud(a.length ? points(a[0]) : []), PointCloud, { gives: 'Count:int,ClosestPoint:int,GetPoints:Point3d[],$elem:Point' }),
  named('RTree', () => new Neighbours(), Neighbours, {
    own: {
      CreateFromPointArray: (l: unknown) => {
        const t = new Neighbours();
        for (const [i, p] of points(l).entries()) t.Insert(pt(p), i);
        return t;
      },
      Point3dKNeighbors: (hay: unknown, needles: unknown, k: unknown) => {
        const h = points(hay);
        return points(needles).map((p) =>
          h
            .map((q, i) => ({ i, d: dist(p, q) }))
            .sort((a, b) => a.d - b.d)
            .slice(0, Number(k))
            .map((x) => x.i),
        );
      },
      Point3dClosestPoints: (hay: unknown, needles: unknown, most: unknown) => {
        const h = points(hay);
        return points(needles).map((p) => h.flatMap((q, i) => (dist(p, q) <= n(most) ? [i] : [])));
      },
    },
    gives: 'Count:int,Insert:bool,Search:bool,CreateFromPointArray:RTree,Point3dKNeighbors:int[][],Point3dClosestPoints:int[][]',
  }),
  { name: 'AreaMassProperties', is: (v) => v instanceof MassProperties && v.$n === 'AreaMassProperties', own: { Compute: areaOf }, gives: 'Area:double,Centroid:Point3d,Compute:AreaMassProperties' },
  {
    name: 'VolumeMassProperties',
    is: (v) => v instanceof MassProperties && v.$n === 'VolumeMassProperties',
    own: { Compute: volumeOf },
    gives: 'Volume:double,Centroid:Point3d,Compute:VolumeMassProperties',
  },
  {
    name: 'Intersection',
    is: () => false,
    own: {
      CurveCurve: (a: unknown, b: unknown) => hits(a, b),
      CurveLine: (a: unknown, l: unknown) => hits(a, l),
      CurveSelf: (a: unknown) => {
        const c = curveOf(a);
        const [p, t] = component('i.self', cv(c));
        return events(
          listOf(p).map((q, i) => ({ point: (q as Extract<Value, { t: 'pt' }>).p, ua: Number(listOf(t)[i] ?? closestParam(c, (q as Extract<Value, { t: 'pt' }>).p)), ub: Number(listOf(t)[i] ?? 0) })),
        );
      },
      CurvePlane: (c: unknown, p: unknown) => {
        const k = curveOf(c);
        const us = curvePlaneIntersections(k, planeOf(p));
        return us.length ? events(us.map((u) => ({ point: curvePoint(k, u), ua: asTold(c, u), ub: 0 }))) : null;
      },
      LineLine: (a: unknown, b: unknown, s: unknown, t: unknown, ...more: unknown[]) => {
        const limit = typeof more[0] === 'boolean' ? more[0] : more[1] === true;
        const r = closestLines(lineOf(a), lineOf(b), limit);
        (s as Out).v = r.s;
        (t as Out).v = r.t;
        return r.ok && (typeof more[0] !== 'number' || more[0] <= 0 || r.d <= more[0]);
      },
      LinePlane: (l: unknown, p: unknown, t: unknown) => {
        const [k, pl] = [lineOf(l), planeOf(p)];
        const along = dot(sub(k.b, k.a), pl.z);
        (t as Out).v = Math.abs(along) < 1e-15 ? 0 : dot(sub(pl.o, k.a), pl.z) / along;
        return Math.abs(along) >= 1e-15;
      },
      PlanePlane: (a: unknown, b: unknown, out: unknown) => {
        const [p, q] = [planeOf(a), planeOf(b)];
        const d = cross(p.z, q.z);
        if (length(d) < 1e-12) {
          (out as Out).v = new Line();
          return false;
        }
        const side = cross(d, p.z);
        const o = add(p.o, scale(side, dot(sub(q.o, p.o), q.z) / dot(side, q.z)));
        (out as Out).v = new Line(o, add(o, unit(d)));
        return true;
      },
      PlanePlanePlane: (a: unknown, b: unknown, c: unknown, out: unknown) => {
        const [p, q, r] = [planeOf(a), planeOf(b), planeOf(c)];
        const den = dot(p.z, cross(q.z, r.z));
        (out as Out).v = new Point3d();
        if (Math.abs(den) < 1e-12) return false;
        (out as Out).v = pt(scale(add(add(scale(cross(q.z, r.z), dot(p.o, p.z)), scale(cross(r.z, p.z), dot(q.o, q.z))), scale(cross(p.z, q.z), dot(r.o, r.z))), 1 / den));
        return true;
      },
      PlaneSphere: (p: unknown, s: unknown, out: unknown) => {
        const [pl, k] = [planeOf(p), s as Sphere];
        const h = toPlane(pl, k.Plane.o)[2];
        const r = k.Radius ** 2 - h * h;
        (out as Out).v = new Circle(new Plane(movePlane(pl, sub(k.Plane.o, scale(pl.z, h)))), Math.sqrt(Math.max(0, r)));
        return enumValue(ROUND_FLAT, r < -1e-12 ? 'None' : r < 1e-12 ? 'Point' : 'Circle');
      },
      SphereSphere: (a: unknown, b: unknown, out: unknown) => {
        const [p, q] = [a as Sphere, b as Sphere];
        const d = sub(q.Plane.o, p.Plane.o);
        const l = length(d);
        const x = (l * l + p.Radius ** 2 - q.Radius ** 2) / (2 * l || 1);
        const r = p.Radius ** 2 - x * x;
        // The same one twice: they meet everywhere.
        if (l < 1e-12 && Math.abs(p.Radius - q.Radius) < 1e-12) {
          (out as Out).v = new Circle(new Plane(), 0);
          return enumValue(ROUND_BOTH, 'Overlap');
        }
        (out as Out).v = l < 1e-12 ? new Circle(new Plane(), 0) : new Circle(new Plane(planeFromNormal(add(p.Plane.o, scale(unit(d), x)), d)), Math.sqrt(Math.max(0, r)));
        return enumValue(ROUND_BOTH, l < 1e-12 || r < -1e-12 ? 'None' : r < 1e-12 ? 'Point' : 'Circle');
      },
      LineSphere: (l: unknown, s: unknown, a: unknown, b: unknown) => {
        const [k, c] = [lineOf(l), s as Sphere];
        const d = unit(sub(k.b, k.a));
        const m = add(k.a, scale(d, dot(sub(c.Plane.o, k.a), d)));
        const h = c.Radius ** 2 - dist(m, c.Plane.o) ** 2;
        const e = Math.sqrt(Math.max(0, h));
        (a as Out).v = pt(sub(m, scale(d, e)));
        (b as Out).v = pt(add(m, scale(d, e)));
        return enumValue(ROUND_HITS, h < -1e-12 ? 'None' : h < 1e-12 ? 'Single' : 'Multiple');
      },
      LineCircle: (l: unknown, c: unknown, ta: unknown, a: unknown, tb: unknown, b: unknown) => {
        const [k, r] = [lineOf(l), c as Circle];
        // In the circle's plane, where the line lies in it.
        const [p, q] = [toPlane(r.Plane, k.a), toPlane(r.Plane, k.b)];
        const d = sub(q, p);
        const [aa, bb, cc] = [d[0] ** 2 + d[1] ** 2, p[0] * d[0] + p[1] * d[1], p[0] ** 2 + p[1] ** 2 - r.Radius ** 2];
        const disc = bb * bb - aa * cc;
        const roots = aa < 1e-300 || disc < -1e-12 ? [] : [(-bb - Math.sqrt(Math.max(0, disc))) / aa, (-bb + Math.sqrt(Math.max(0, disc))) / aa];
        const on = roots.filter((t) => Math.abs(p[2] + d[2] * t) < 1e-6);
        const [s, e] = [on[0] ?? 0, on[1] ?? on[0] ?? 0];
        [(ta as Out).v, (tb as Out).v, (a as Out).v, (b as Out).v] = [s, e, k.PointAt(s), k.PointAt(e)];
        return enumValue(CIRCLE_HITS, on.length === 0 ? 'None' : on.length === 1 || Math.abs(s - e) < 1e-9 ? 'Single' : 'Multiple');
      },
      /** (The box is larger by the tolerance on every side.) */
      LineBox: (l: unknown, b: unknown, by: unknown, out: unknown) => {
        const more = Math.max(0, n(by));
        const k = lineOf(l);
        const box = b instanceof BoundingBox ? b.$box() : (b as Box);
        const [p, q] = [toPlane(box.Plane, k.a), toPlane(box.Plane, k.b)];
        let [lo, hi] = [-Infinity, Infinity];
        for (const [i, d] of [box.X, box.Y, box.Z].entries()) {
          const [o, w] = [p[i] as number, (q[i] as number) - (p[i] as number)];
          if (Math.abs(w) < 1e-300) {
            if (o < d.Min - more || o > d.Max + more) [lo, hi] = [1, 0];
            continue;
          }
          const [x, y] = [(d.Min - more - o) / w, (d.Max + more - o) / w];
          [lo, hi] = [Math.max(lo, Math.min(x, y)), Math.min(hi, Math.max(x, y))];
        }
        (out as Out).v = lo <= hi ? new Interval(lo, hi) : new Interval(UNSET, UNSET);
        return lo <= hi;
      },
      BrepPlane: (b: unknown, p: unknown, _t: unknown, c: unknown, q: unknown) => give(cuts(brepOf(b), [planeOf(p)])[0], c, q),
      BrepBrep: (a: unknown, b: unknown, _t: unknown, c: unknown, q: unknown) => give(meets(a, b), c, q),
      BrepSurface: (a: unknown, b: unknown, _t: unknown, c: unknown, q: unknown) => give(meets(a, new Surface(surfaceOf(b)).ToBrep()), c, q),
      SurfaceSurface: (a: unknown, b: unknown, _t: unknown, c: unknown, q: unknown) => give(meets(new Surface(surfaceOf(a)).ToBrep(), new Surface(surfaceOf(b)).ToBrep()), c, q),
      CurveBrep: (a: unknown, b: unknown, _t: unknown, c: unknown, q: unknown) => give(meets(a, b), c, q),
      CurveSurface: (a: unknown, b: unknown) => events(meets(a, new Surface(surfaceOf(b)).ToBrep()).points.map((p) => ({ point: p, ua: closestParam(curveOf(a), p), ub: 0 }))),
      MeshRay: (m: unknown, r: unknown) => {
        const ray = r as Tuple;
        const h = rayMesh(meshOf(m).$tri(), xyz(ray.$a[0]), unit(xyz(ray.$a[1])));
        return h ? h.distance / length(xyz(ray.$a[1])) : -1;
      },
      MeshLine: (m: unknown, l: unknown, faces?: unknown) => {
        const k = lineOf(l);
        const out = listOf(component('i.mc', meshOf(m).$value(), cv(polyline([k.a, k.b])))[0]).map((p) => pt((p as Extract<Value, { t: 'pt' }>).p));
        if (faces) (faces as Out).v = out.map((p) => meshOf(m).ClosestMeshPoint(p).FaceIndex);
        return out;
      },
      MeshPlane: (m: unknown, p: unknown) => all(p).flatMap((k) => curvesIn(component('i.mp', meshOf(m).$value(), planeValue(planeOf(k)))[0]).map((c) => new Polyline(c.c.points))),
      MeshMeshAccurate: (a: unknown, b: unknown) => curvesIn(component('i.mm', meshOf(a).$value(), meshOf(b).$value())[0]).map((c) => new Polyline(c.c.points)),
      MeshMeshFast: (a: unknown, b: unknown) => curvesIn(component('i.mm', meshOf(a).$value(), meshOf(b).$value())[0]).flatMap((c) => new Polyline(c.c.points).GetSegments()),
      ProjectPointsToBreps: (l: unknown, p: unknown, d: unknown) => projected(each(l).map(brepOf), points(p), xyz(d)),
      ProjectPointsToMeshes: (l: unknown, p: unknown, d: unknown) =>
        points(p).flatMap((q) =>
          each(l).flatMap((m) => {
            const t = meshOf(m).$tri();
            const h = rayMesh(t, q, unit(xyz(d))) ?? rayMesh(t, q, scale(unit(xyz(d)), -1));
            return h ? [pt(h.point)] : [];
          }),
        ),
    },
    gives:
      'CurveCurve:CurveIntersections,CurveLine:CurveIntersections,CurvePlane:CurveIntersections,CurveSelf:CurveIntersections,CurveSurface:CurveIntersections,LineLine:bool,LinePlane:bool,LineBox:bool,PlanePlane:bool,PlanePlanePlane:bool,BrepPlane:bool,BrepBrep:bool,CurveBrep:bool,SurfaceSurface:bool,MeshRay:double,MeshPlane:Polyline[],MeshLine:Point3d[],LineSphere:LineSphereIntersection,LineCircle:LineCircleIntersection,ProjectPointsToBreps:Point3d[],ProjectPointsToMeshes:Point3d[]',
  },
  { name: 'Ray3d', make: (a) => new Tuple([val(a[0]), val(a[1])], ['Position', 'Direction']), is: (v) => v instanceof Tuple, gives: 'Position:Point3d,Direction:Vector3d' },
  named('Color', undefined, Color, {
    zero: () => new Color(0),
    from: (v) => (typeof v === 'string' ? colourOf(COLOURS[v] ?? v) : v instanceof Vector3d ? undefined : undefined),
    own: {
      ...Object.fromEntries(Object.entries(COLOURS).map(([k, c]) => [k, colourOf(c)])),
      Empty: new Color(0),
      FromArgb: (...a: unknown[]) => {
        if (a.length === 1) return new Color((n(a[0]) >>> 24) & 255, (n(a[0]) >>> 16) & 255, (n(a[0]) >>> 8) & 255, n(a[0]) & 255);
        const part = (k: unknown): number =>
          Number.isInteger(k) && (k as number) >= 0 && (k as number) <= 255 ? (k as number) : (fail('ArgumentException', `${text(k)} is not a part of a colour: they run from 0 to 255.`) as never);
        if (a[1] instanceof Color) return new Color(part(a[0]), a[1].R, a[1].G, a[1].B);
        const [x, y, z, w] = a.map(part) as [number, number, number, number | undefined];
        return w === undefined ? new Color(255, x, y, z) : new Color(x, y, z, w);
      },
      FromName: (s: unknown) => colourOf(COLOURS[text(s)] ?? text(s)),
    },
    gives: `A:byte,R:byte,G:byte,B:byte,GetHue:float,GetSaturation:float,GetBrightness:float,FromArgb:Color,FromName:Color,ToArgb:int,${Object.keys(COLOURS)
      .map((k) => `${k}:Color`)
      .join(',')}`,
  }),
  {
    name: 'RhinoMath',
    is: () => false,
    own: {
      ToRadians: (d: unknown) => (n(d) * Math.PI) / 180,
      ToDegrees: (r: unknown) => (n(r) * 180) / Math.PI,
      UnsetValue: UNSET,
      ZeroTolerance: 2.3283064365386963e-10,
      SqrtEpsilon: 1.490116119385e-8,
      DefaultAngleTolerance: Math.PI / 180,
      DefaultDistanceToleranceMillimeters: 0.01,
      Clamp: (x: unknown, a: unknown, b: unknown) => Math.max(n(a), Math.min(n(b), n(x))),
      Wrap: (x: unknown, a: unknown, b: unknown) => {
        const l = n(b) - n(a);
        return n(a) + ((((n(x) - n(a)) % l) + l) % l);
      },
      IsValidDouble: (x: unknown) => Number.isFinite(x) && x !== UNSET,
      EpsilonEquals: (a: unknown, b: unknown, e: unknown) => Math.abs(n(a) - n(b)) <= n(e),
    },
    gives: 'ToRadians:double,ToDegrees:double,UnsetValue:double,ZeroTolerance:double,SqrtEpsilon:double,DefaultAngleTolerance:double,Clamp:double,Wrap:double,IsValidDouble:bool,EpsilonEquals:bool',
  },
  ...GOO_NAMES.map((name) =>
    named(name, (a) => new Goo(name, a[0] instanceof Goo ? a[0].Value : (a[0] ?? null)), Goo, {
      is: (v) => v instanceof Goo && (name === 'GH_ObjectWrapper' || v.$n === name),
      from: (v) => (v instanceof Goo ? new Goo(name, v.Value) : new Goo(name, v)),
      gives: `IsValid:bool,TypeName:string${name === 'GH_Integer' ? ',Value:int' : name === 'GH_Number' ? ',Value:double' : name === 'GH_String' ? ',Value:string' : name === 'GH_Boolean' ? ',Value:bool' : ''}`,
    }),
  ),
  named(
    'DisplayMaterial',
    (a) => {
      const m = new DisplayMaterial();
      const colours = a.filter((x): x is Color => x instanceof Color);
      const numbers = a.filter((x): x is number => typeof x === 'number');
      if (colours[0]) m.Diffuse = colours[0];
      if (colours.length >= 4) [m.Specular, m.Ambient, m.Emission] = [colours[1] as Color, colours[2] as Color, colours[3] as Color];
      // A colour and one number: how clear it is. With all its colours: how it shines, then how clear it is.
      if (colours.length >= 4) [m.Shine, m.Transparency] = [numbers[0] ?? 0, numbers[1] ?? 0];
      else if (numbers.length) m.Transparency = numbers[0] as number;
      return m;
    },
    DisplayMaterial,
    { gives: 'Diffuse:Color,Specular:Color,Ambient:Color,Emission:Color,Shine:double,Transparency:double' },
  ),
  named('GH_Path', (a) => new Path(a.length === 1 && canEach(a[0]) ? each(a[0]).map(Number) : a.map((x) => (x instanceof Path ? 0 : Number(x)))), Path, {
    gives: 'Length:int,AppendElement:GH_Path,CullElement:GH_Path,PrependElement:GH_Path,$elem:int,Indices:int[]',
  }),
  named('RhinoList', (a) => new List(canEach(a[0]) ? [...each(a[0])] : []), List, { gives: 'Count:int' }),
  named('DataTree', () => new DataTree(), DataTree, { gives: 'BranchCount:int,DataCount:int,PathExists:bool,Path:GH_Path' }),
];
const FITS = GEOMETRY.find((h) => h.name === 'PlaneFitResult') as HostType;
const ROUND_HITS = GEOMETRY.find((h) => h.name === 'LineSphereIntersection') as HostType;
const ROUND_BOTH = makeEnum('SphereSphereIntersection', ['None', 'Point', 'Circle', 'Overlap']);
const ROUND_FLAT = makeEnum('PlaneSphereIntersection', ['None', 'Point', 'Circle']);
const CIRCLE_HITS = GEOMETRY.find((h) => h.name === 'LineCircleIntersection') as HostType;
/** The rings of a box whose corners go round the foot, then round the top. */
const BOX_RINGS = [
  [3, 2, 1, 0],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [1, 2, 6, 5],
  [2, 3, 7, 6],
  [3, 0, 4, 7],
];
const first = (v: Value | readonly Value[] | undefined): Value => listOf(v)[0] ?? (fail('InvalidOperationException', 'Nothing came of it.') as never);
const subdOf = (m: Mesh): SubD => new SubD(first(component('sd.frommesh', m.$value())[0]) as Extract<Value, { t: 'subd' }>);
/** Where lines through points, one way, meet solids: the nearest place ahead first, then behind. */
function projected(breps: Brep[], list: Vec3[], way: Vec3): unknown[] {
  const reach = BoundingBox.of([...breps.flatMap((b) => b.$reach()), ...list]);
  const l = 2 * dist(reach.lo, reach.hi) + 1;
  const d = unit(way);
  return list.flatMap((p) => breps.flatMap((b) => meets(new Line(sub(p, scale(d, l)), add(p, scale(d, l))), b).points.map(pt)));
}
export class Sweeper extends Net {
  readonly $n: string;
  constructor(private readonly rails: 1 | 2) {
    super();
    this.$n = rails === 1 ? 'SweepOneRail' : 'SweepTwoRail';
  }
  PerformSweep(...a: unknown[]): unknown[] {
    return this.rails === 1 ? sweep(a[0], a[1]) : sweep(a[0], a[1], a[2]);
  }
}
/** The skin of a box as squares, so many each way. */
function gridBox(at: (u: number, v: number, w: number) => Vec3, nx: number, ny: number, nz: number): Mesh {
  const m = new Mesh();
  const side = (a: number, b: number, f: (i: number, j: number) => Vec3, turn: boolean) => {
    const from = m.v.length;
    for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) m.v.push(f(i / a, j / b));
    for (let j = 0; j < b; j++)
      for (let i = 0; i < a; i++) {
        const q = [from + j * (a + 1) + i, from + j * (a + 1) + i + 1, from + (j + 1) * (a + 1) + i + 1, from + (j + 1) * (a + 1) + i];
        m.f.push(turn ? q.reverse() : q);
      }
  };
  side(nx, ny, (u, v) => at(u, v, 0), true);
  side(nx, ny, (u, v) => at(u, v, 1), false);
  side(nx, nz, (u, w) => at(u, 0, w), false);
  side(nx, nz, (u, w) => at(u, 1, w), true);
  side(ny, nz, (v, w) => at(0, v, w), true);
  side(ny, nz, (v, w) => at(1, v, w), false);
  m.$weld(1e-9);
  return m;
}

export { Dict, type Matrix, Seq };
