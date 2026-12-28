/**
 * The rest of Rhino's geometry: morphs, words and dimensions, hatches, lights, blocks as
 * geometry, what every geometry has in common, and more ways for things to meet.
 */

import { sunInSky } from '../animate';
import { add, applyMatrix, type NurbsCurve as CoreCurve, cross, dist, dot, joinCurves, length, type Matrix, perpendicular, polyline, rotation, scale, sub, unit, type Vec3 } from '../core';
import { textOutlines } from '../font';
import { warped } from '../graph-solids';
import { PATTERNS } from '../hatch-patterns';
import { rayMesh } from '../mesh';
import type { Light as ModelLight } from '../model';
import { bend, curveCurveIntersections, curvePlane, flow, fromPlane, planeFrom, planeFromNormal, surfaceClosest, taper, toPlane, transformPlane, twist } from '../more';
import { maelstrom, type Rule, splop, sporph, stretching } from '../morphs';
import { type Note, noteLook } from '../notes';
import {
  Arc,
  asTold,
  BoundingBox,
  Brep,
  type BrepFace,
  brepOf,
  type Circle,
  Color,
  Curve,
  type Cylinder,
  curveOf,
  curvesOf,
  enumValue,
  IntersectionEvent,
  Interval,
  Line,
  lineOf,
  Mesh,
  n,
  now,
  Plane,
  Point2d,
  Point3d,
  PointCloud,
  PointObject,
  Polyline,
  planar,
  planeOf,
  points,
  pt,
  Shape,
  SubD,
  Surface,
  surfaceOf,
  Things,
  Transform,
  UNSET,
  Vector3d,
  vec,
  xyz,
} from './geometry';
import { events, fromValue, meets, notes, toValue } from './geometry-names';
import { ComponentIndex, give, type Out, type Ray3d } from './kinds';
import { overlaps } from './more-curves';
import { faceOfTriangle } from './more-meshes';
import { useDots } from './more-solids';
import { Dict, each, fail, type HostType, makeEnum, Net, NetEnum, text } from './runtime';

type Told = { $has(name: string, count: number): unknown; $call(name: string, ...a: unknown[]): unknown };
/** What a shape is, put in the place of another that stays the same object. */
function refill(g: unknown, v: unknown): boolean {
  if (g instanceof Curve && v instanceof Curve) g.c = v.c;
  else if (g instanceof Brep) g.b = brepOf(v).b;
  else if (g instanceof Surface && v instanceof Surface) g.s = v.s;
  else if (g instanceof Mesh && v instanceof Mesh) [g.v, g.f] = [v.v, v.f];
  else if (g instanceof SubD && v instanceof SubD) g.v = v.v;
  else if (g instanceof PointCloud && v instanceof PointCloud) g.p = v.p;
  else if (g instanceof PointObject) g.p = xyz(v);
  else return false;
  return true;
}

/* ------------------------------------------------------------------ morphs -- */

/** A rule that carries every point somewhere; plugins make their own by saying where one goes. */
export class SpaceMorph extends Net {
  readonly $n: string = 'SpaceMorph';
  $of?: Told;
  Tolerance: unknown = 0;
  QuickPreview: unknown = false;
  PreserveStructure: unknown = false;
  /** Rhino's own morphs have a rule; those of plugins are asked. */
  protected rule(): Rule {
    const { $of } = this;
    if (!$of) return fail('NotImplementedException', 'This morph does not say where a point goes.') as never;
    return (p) => xyz($of.$call('MorphPoint', pt(p)));
  }
  get IsValid(): boolean {
    return true;
  }
  MorphPoint(p: unknown): Point3d {
    return pt(this.rule()(xyz(p)));
  }
  Morph(g: unknown): boolean {
    const rule = this.rule();
    if (g !== null && typeof g === 'object' && 'v' in g && !(g instanceof Net)) {
      // A plane, handed over to be changed: its origin carried, and its axes as they turn there.
      const p = planeOf((g as Out).v);
      const o = rule(p.o);
      const at = (d: Vec3) => sub(rule(add(p.o, scale(d, 1e-4))), o);
      (g as Out).v = new Plane(planeFrom(o, at(p.x), at(p.y)));
      return true;
    }
    const v = toValue(g);
    const { ctx } = now();
    const made = now().later(() => warped(v, rule, ctx));
    return refill(g, fromValue(made));
  }
}
const kindOf = (name: string, make: (a: readonly unknown[]) => Rule): [string, HostType] => {
  class Made extends SpaceMorph {
    override readonly $n: string = name;
    constructor(readonly a: readonly unknown[]) {
      super();
    }
    protected override rule(): Rule {
      return make(this.a);
    }
    override get IsValid(): boolean {
      try {
        make(this.a);
        return true;
      } catch {
        return false;
      }
    }
  }
  return [name, { name, is: (v) => v instanceof Made, make: (a) => new Made(a) }];
};
/** One that is told its axis and its angle after it is made. */
export class TwistMorph extends SpaceMorph {
  override readonly $n: string = 'TwistSpaceMorph';
  TwistAxis: unknown = new Line([0, 0, 0], [0, 0, 1]);
  TwistAngleRadians: unknown = 0;
  InfiniteTwist: unknown = false;
  protected override rule(): Rule {
    const l = this.TwistAxis as Line;
    return twist(l.a, l.b, n(this.TwistAngleRadians), this.InfiniteTwist === true);
  }
}
const half = (s: unknown): readonly number[] => {
  void s;
  return [0.5, 0.5];
};
const shareOf = (s: unknown, p: unknown): readonly number[] => {
  const srf = new Surface(surfaceOf(s));
  const q = p as Point2d;
  return [srf.Domain(0).NormalizedParameterAt(q.X), srf.Domain(1).NormalizedParameterAt(q.Y)];
};
const MORPHS: readonly HostType[] = [
  { name: 'SpaceMorph', is: (v) => v instanceof SpaceMorph, make: () => new SpaceMorph(), own: { IsMorphable: (g: unknown) => g instanceof Shape && !(g instanceof Annotation) } },
  { name: 'TwistSpaceMorph', is: (v) => v instanceof TwistMorph, make: () => new TwistMorph() },
  kindOf('BendSpaceMorph', (a) => bend(xyz(a[0]), xyz(a[1]), xyz(a[2])))[1],
  kindOf('TaperSpaceMorph', (a) => taper(xyz(a[0]), xyz(a[1]), n(a[2]), n(a[3]), { flat: a[4] === true, infinite: a[5] === true }))[1],
  kindOf('MaelstromSpaceMorph', (a) => maelstrom(planeOf(a[0]), n(a[1]), n(a[2]), n(a[3])))[1],
  kindOf('StretchSpaceMorph', (a) => {
    const [p, q] = [xyz(a[0]), xyz(a[1])];
    return stretching(p, q, typeof a[2] === 'number' ? a[2] : dot(sub(xyz(a[2]), p), unit(sub(q, p))));
  })[1],
  kindOf('SporphSpaceMorph', (a) => sporph(surfaceOf(a[0]), a[2] ? shareOf(a[0], a[2]) : half(a[0]), surfaceOf(a[1]), a[3] ? shareOf(a[1], a[3]) : half(a[1])))[1],
  kindOf('FlowSpaceMorph', (a) => {
    const back = (c: unknown, on: unknown): CoreCurve => {
      const k = new Curve(curveOf(c));
      if (on === true) k.Reverse();
      return k.c;
    };
    return a.length > 3 ? flow(back(a[0], a[2]), back(a[1], a[3]), a[4] !== true) : flow(curveOf(a[0]), curveOf(a[1]), a[2] !== true);
  })[1],
  kindOf('SplopSpaceMorph', (a) => splop(planeOf(a[0]), surfaceOf(a[1]), shareOf(a[1], a[2]), a[4] === undefined ? 0 : n(a[4]), a[3] === undefined ? 1 : n(a[3])))[1],
];

/* ------------------------------------------------------------ words and measures -- */

/** Something written into the model: words, a dot, a dimension, a hatch. */
export abstract class Annotation extends Shape {
  abstract $note(): Note;
  get IsAnnotation(): boolean {
    return true;
  }
}
const CENTRE = ['Left', 'Center', 'Right'];
export class TextDot extends Annotation {
  readonly $n = 'TextDot';
  Point: unknown;
  FontHeight: unknown = 14;
  FontFace: unknown = 'Arial';
  SecondaryText: unknown = '';
  constructor(
    public Text: unknown = '',
    p: unknown = new Point3d(),
  ) {
    super();
    this.Point = pt(xyz(p));
  }
  $note(): Note {
    return { type: 'dot', at: xyz(this.Point), text: text(this.Text), ...(Number(this.FontHeight) !== 14 ? { size: Number(this.FontHeight) } : {}) };
  }
  $move(m: Matrix): void {
    this.Point = pt(applyMatrix(m, xyz(this.Point)));
  }
  $reach(): Vec3[] {
    return [xyz(this.Point)];
  }
  Duplicate(): TextDot {
    return Object.assign(new TextDot(this.Text, this.Point), { FontHeight: this.FontHeight, FontFace: this.FontFace });
  }
}
/** What every annotation of Rhino's has beside its own points: words, a plane, a height. */
export abstract class Written extends Annotation {
  Plane: unknown = new Plane();
  Text: unknown = '';
  TextHeight: unknown = 1;
  FontIndex: unknown = 0;
  Font: unknown = null;
  MaskEnabled: unknown = false;
  MaskUsesViewportColor: unknown = false;
  MaskColor: unknown = new Color(255, 255, 255, 255);
  MaskOffset: unknown = 0;
  DimensionStyleId: unknown = '00000000-0000-0000-0000-000000000000';
  DimensionScale: unknown = 1;
  Index: unknown = 0;
  AnnotativeScalingEnabled: unknown = false;
  Bold = false;
  Italic = false;
  Underline = false;
  get PlainText(): string {
    return text(this.Text);
  }
  set PlainText(s: unknown) {
    this.Text = s;
  }
  get RichText(): string {
    return text(this.Text);
  }
  set RichText(s: unknown) {
    this.Text = s;
  }
  get TextFormula(): string {
    return text(this.Text);
  }
  set TextFormula(s: unknown) {
    this.Text = s;
  }
  SetBold(on: unknown): boolean {
    this.Bold = on === true;
    return true;
  }
  SetItalic(on: unknown): boolean {
    this.Italic = on === true;
    return true;
  }
  SetUnderline(on: unknown): boolean {
    this.Underline = on === true;
    return true;
  }
  protected style(): object {
    return { ...(this.Bold ? { bold: true } : {}), ...(this.Italic ? { italic: true } : {}), ...(this.Underline ? { underline: true } : {}) };
  }
  protected at(p: Point2d): Vec3 {
    return fromPlane(planeOf(this.Plane), [p.X, p.Y, 0]);
  }
  $move(m: Matrix): void {
    this.Plane = new Plane(transformPlane(planeOf(this.Plane), m));
  }
  $reach(): Vec3[] {
    return [planeOf(this.Plane).o];
  }
}
export class TextEntity extends Written {
  readonly $n = 'TextEntity';
  Justification: unknown = new NetEnum('TextJustification', 'Left', 1);
  TextHorizontalAlignment: unknown = null;
  TextVerticalAlignment: unknown = null;
  $note(): Note {
    const p = planeOf(this.Plane);
    const side = this.TextHorizontalAlignment instanceof NetEnum ? this.TextHorizontalAlignment.name : CENTRE[[1, 2, 4].findIndex((b) => ((this.Justification as NetEnum).value & b) !== 0)];
    return {
      type: 'text',
      at: p.o,
      text: text(this.Text),
      height: n(this.TextHeight),
      plane: { o: p.o, x: p.x, y: p.y, z: p.z },
      ...(side === 'Center' ? { align: 'middle' as const } : side === 'Right' ? { align: 'end' as const } : {}),
      ...this.style(),
    } as Note;
  }
  Duplicate(): TextEntity {
    return Object.assign(new TextEntity(), this, { Plane: planeOf(this.Plane).$copy() });
  }
  /** The outlines of its letters. */
  Explode(): Curve[] {
    const [words, h, p] = [text(this.Text), n(this.TextHeight), planeOf(this.Plane)];
    const { curves, width } = now().later(() => textOutlines(words, h));
    const { align } = this.$note() as { align?: 'middle' | 'end' };
    const back = align === 'middle' ? width / 2 : align === 'end' ? width : 0;
    return curves.map((c) => new Curve({ ...c, points: c.points.map((q) => fromPlane(p, [q[0] - back, q[1], 0])) }));
  }
  CreateCurves(..._a: unknown[]): Curve[] {
    return this.Explode();
  }
  CreateSurfaces(..._a: unknown[]): Brep[] {
    return planar(this.Explode());
  }
}
export class LinearDimension extends Written {
  readonly $n = 'LinearDimension';
  ExtensionLine1End: unknown;
  ExtensionLine2End: unknown;
  DimensionLinePoint: unknown;
  Aligned: unknown = false;
  constructor(p = new Plane(), a = new Point2d(), b = new Point2d(), c = new Point2d()) {
    super();
    this.Plane = p.$copy();
    [this.ExtensionLine1End, this.ExtensionLine2End, this.DimensionLinePoint] = [a.$copy(), b.$copy(), c.$copy()];
  }
  static through(a: Vec3, b: Vec3, c: Vec3): LinearDimension {
    // Its plane's x runs from the first point to the second.
    const p = new Plane(planeFrom(a, sub(b, a), length(cross(sub(b, a), sub(c, a))) > 1e-12 ? sub(c, a) : perpendicular(sub(b, a))));
    const flat = (q: Vec3): Point2d => new Point2d(...(toPlane(p, q).slice(0, 2) as [number, number]));
    return Object.assign(new LinearDimension(p, flat(a), flat(b), flat(c)), { Aligned: true });
  }
  get NumericValue(): number {
    return Math.abs((this.ExtensionLine2End as Point2d).X - (this.ExtensionLine1End as Point2d).X);
  }
  get DistanceBetweenArrowTips(): number {
    return this.NumericValue;
  }
  get Arrowhead1End(): Point2d {
    return new Point2d((this.ExtensionLine1End as Point2d).X, (this.DimensionLinePoint as Point2d).Y);
  }
  get Arrowhead2End(): Point2d {
    return new Point2d((this.ExtensionLine2End as Point2d).X, (this.DimensionLinePoint as Point2d).Y);
  }
  get TextPosition(): Point2d {
    const [a, b] = [this.Arrowhead1End, this.Arrowhead2End];
    return new Point2d((a.X + b.X) / 2, a.Y);
  }
  SetLocations(a: unknown, b: unknown, c: unknown): void {
    [this.ExtensionLine1End, this.ExtensionLine2End, this.DimensionLinePoint] = [a, b, c];
  }
  Get3dPoints(...o: unknown[]): boolean {
    const list = [this.ExtensionLine1End, this.ExtensionLine2End, this.Arrowhead1End, this.Arrowhead2End, this.DimensionLinePoint, this.TextPosition] as Point2d[];
    for (const [i, x] of o.entries()) if (list[i]) (x as Out).v = pt(this.at(list[i]));
    return true;
  }
  $note(): Note {
    const p = planeOf(this.Plane);
    const own = text(this.Text);
    return {
      type: 'linear',
      a: this.at(this.ExtensionLine1End as Point2d),
      b: this.at(this.ExtensionLine2End as Point2d),
      line: this.at(this.DimensionLinePoint as Point2d),
      plane: { o: p.o, x: p.x, y: p.y, z: p.z },
      axis: 'x',
      height: n(this.TextHeight),
      ...(own && own !== '<>' ? { text: own } : {}),
    };
  }
}
export class RadialDimension extends Written {
  readonly $n = 'RadialDimension';
  constructor(
    readonly IsDiameterDimension: boolean,
    p: Plane,
    readonly centre: Vec3,
    readonly on: Vec3,
    readonly line: Vec3,
  ) {
    super();
    this.Plane = p.$copy();
  }
  get NumericValue(): number {
    return dist(this.centre, this.on) * (this.IsDiameterDimension ? 2 : 1);
  }
  $note(): Note {
    const p = planeOf(this.Plane);
    return {
      type: this.IsDiameterDimension ? 'diameter' : 'radius',
      center: this.centre,
      on: this.on,
      at: this.line,
      plane: { o: p.o, x: p.x, y: p.y, z: p.z },
      height: n(this.TextHeight),
    } as unknown as Note;
  }
}
export class AngularDimension extends Written {
  readonly $n = 'AngularDimension';
  constructor(
    p: Plane,
    readonly centre: Vec3,
    readonly a: Vec3,
    readonly b: Vec3,
    readonly line: Vec3,
  ) {
    super();
    this.Plane = p.$copy();
  }
  get NumericValue(): number {
    const [u, v] = [sub(this.a, this.centre), sub(this.b, this.centre)];
    return Math.atan2(length(cross(u, v)), dot(u, v));
  }
  $note(): Note {
    const p = planeOf(this.Plane);
    return { type: 'angle', center: this.centre, a: this.a, b: this.b, at: this.line, plane: { o: p.o, x: p.x, y: p.y, z: p.z }, height: n(this.TextHeight) };
  }
}
export class Leader extends Written {
  readonly $n = 'Leader';
  constructor(
    p: Plane,
    readonly points: Vec3[],
  ) {
    super();
    this.Plane = p.$copy();
  }
  get Points3D(): Point3d[] {
    return this.points.map(pt);
  }
  get Curve(): Curve {
    return new Curve(polyline(this.points), 'NurbsCurve');
  }
  override $reach(): Vec3[] {
    return this.points;
  }
  $note(): Note {
    const p = planeOf(this.Plane);
    return { type: 'leader', points: this.points, text: text(this.Text), height: n(this.TextHeight), plane: { o: p.o, x: p.x, y: p.y, z: p.z } };
  }
}
/** Filled or lined flat shapes. */
export class Hatch extends Annotation {
  readonly $n = 'Hatch';
  constructor(
    readonly loops: CoreCurve[],
    public Plane: unknown,
    public PatternIndex: unknown = 0,
    public PatternRotation: unknown = 0,
    public PatternScale: unknown = 1,
  ) {
    super();
  }
  BasePoint: unknown = null;
  $move(m: Matrix): void {
    this.Plane = new Plane(transformPlane(planeOf(this.Plane), m));
    this.loops.splice(0, this.loops.length, ...this.loops.map((c) => ({ ...c, points: c.points.map((p) => applyMatrix(m, p)) })));
  }
  $reach(): Vec3[] {
    return this.loops.flatMap((c) => new Curve(c).$reach());
  }
  $note(): Note {
    const p = planeOf(this.Plane);
    const pattern = PATTERNS[Number(this.PatternIndex)]?.name ?? 'Solid';
    return {
      type: 'hatch',
      loops: this.loops.map((c) => (c.degree === 1 ? c.points.map((q) => [...q] as Vec3) : (new Curve(c).ToPolyline(0.01) as Curve).c.points.map((q) => [...q] as Vec3))),
      plane: { o: p.o, x: p.x, y: p.y, z: p.z },
      pattern,
      angle: (n(this.PatternRotation) * 180) / Math.PI,
      spacing: n(this.PatternScale),
      ...(this.BasePoint ? { base: xyz(this.BasePoint) } : {}),
    };
  }
  Get3dCurves(outer: unknown): Curve[] {
    return (outer === true ? this.loops.slice(0, 1) : this.loops.slice(1)).map((c) => new Curve(c));
  }
  Get2dCurves(outer: unknown): Curve[] {
    const p = planeOf(this.Plane);
    return this.Get3dCurves(outer).map((c) => new Curve({ ...c.c, points: c.c.points.map((q) => [toPlane(p, q)[0], toPlane(p, q)[1], 0] as Vec3) }));
  }
  /** Solid ones as a flat surface, lined ones as their lines. */
  Explode(): Shape[] {
    const lines = strokes(this);
    return lines.length ? lines.map(([a, b]) => new Curve(polyline([a, b]), 'LineCurve')) : [this.ToBrep()];
  }
  ToBrep(): Brep {
    return planar(this.loops.map((c) => new Curve(c)))[0] as Brep;
  }
  CreateDisplayGeometry(_pattern: unknown, _scale: unknown, bounds: unknown, lines: unknown, solid: unknown): void {
    const l = strokes(this);
    (bounds as Out).v = this.loops.map((c) => new Curve(c));
    (lines as Out).v = l.map(([a, b]) => new Line(a, b));
    (solid as Out).v = l.length ? null : this.ToBrep();
  }
}
/** The lines a hatch is drawn with: what is drawn of it, less its borders. */
const strokes = (h: Hatch): [Vec3, Vec3][] =>
  noteLook(h.$note())
    .lines.slice(h.loops.length)
    .map((l) => [l[0] as Vec3, l.at(-1) as Vec3]);
function hatches(curves: unknown, index: unknown, turn: unknown, size: unknown): Hatch[] {
  const list = curvesOf(curves);
  return planar(list.map((c) => new Curve(c))).map((b) => {
    // Which of the curves bound this piece: those whose points lie on its border.
    const own = list.filter((c) => (b.DuplicateNakedEdgeCurves() as Curve[]).some((e) => dist(xyz(e.$near(pt(c.points[0] as Vec3))), c.points[0] as Vec3) < 1e-4));
    const size_ = (c: CoreCurve) => {
      const box = BoundingBox.of(new Curve(c).$reach());
      return dist(box.lo, box.hi);
    };
    own.sort((x, y) => size_(y) - size_(x));
    const pl = curvePlane(own[0] as CoreCurve);
    return new Hatch(own, new Plane(pl ?? undefined), Number(index), n(turn), n(size));
  });
}
/** A note of the model as the thing a plugin knows; null for those it has no name for. */
function noted(x: Note): Annotation | null {
  const plane = (p: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 } | undefined, at: Vec3) => new Plane(p ?? planeFromNormal(at, [0, 0, 1]));
  switch (x.type) {
    case 'dot':
      return Object.assign(new TextDot(x.text, pt(x.at)), { FontHeight: x.size ?? 14 });
    case 'text': {
      const p = plane(x.plane, x.at);
      p.o = x.at;
      const align = x.align === 'middle' ? ['Center', 2] : x.align === 'end' ? ['Right', 4] : ['Left', 1];
      return Object.assign(new TextEntity(), {
        Text: x.text,
        TextHeight: x.height,
        Plane: p,
        Justification: new NetEnum('TextJustification', align[0] as string, align[1] as number),
        Bold: x.bold === true,
        Italic: x.italic === true,
      });
    }
    case 'linear': {
      const p = plane(x.plane, x.a);
      if (x.axis === 'y') [p.x, p.y] = [p.y, scale(p.x, -1)];
      if (x.axis === 'aligned') return Object.assign(LinearDimension.through(x.a, x.b, x.line), { Text: x.text ?? '<>', TextHeight: x.height });
      const flat = (q: Vec3): Point2d => new Point2d(...(toPlane(p, q).slice(0, 2) as [number, number]));
      return Object.assign(new LinearDimension(p, flat(x.a), flat(x.b), flat(x.line)), { Text: x.text ?? '<>', TextHeight: x.height });
    }
    case 'angle':
      return Object.assign(new AngularDimension(plane(x.plane, x.center), x.center, x.a, x.b, x.at), { TextHeight: x.height, Text: x.text ?? '<>' });
    case 'radius':
    case 'diameter': {
      const r = x as unknown as { center: Vec3; on: Vec3; at: Vec3; plane?: Plane; height: number };
      return Object.assign(new RadialDimension(x.type === 'diameter', plane(r.plane, r.center), r.center, r.on, r.at), { TextHeight: r.height });
    }
    case 'leader':
      return Object.assign(
        new Leader(
          plane(x.plane, x.points[0] as Vec3),
          x.points.map((p) => [...p] as Vec3),
        ),
        { Text: x.text, TextHeight: x.height },
      );
    case 'hatch':
      return new Hatch(
        x.loops.map((l) => polyline(dist(l[0] as Vec3, l.at(-1) as Vec3) < 1e-9 ? [...l] : [...l, l[0] as Vec3])),
        new Plane(x.plane),
        Math.max(
          0,
          PATTERNS.findIndex((p) => p.name === x.pattern),
        ),
        (x.angle * Math.PI) / 180,
        x.spacing,
      );
    default:
      return null;
  }
}
/** What a thing was made from, and what it says of itself then: one that nobody changed goes back as it came. */
const WAS = new WeakMap<object, { readonly note: Note; readonly as: string }>();
notes.of = (x) => {
  const made = noted(x);
  if (made) WAS.set(made, { note: x, as: JSON.stringify(made.$note()) });
  return made;
};
notes.from = (v) => {
  if (!(v instanceof Annotation)) return null;
  const now = v.$note();
  const was = WAS.get(v);
  return !was ? now : was.as === JSON.stringify(now) ? was.note : ({ ...was.note, ...now } as Note);
};

/* ------------------------------------------------------------------- lights -- */

const STYLES: Readonly<Record<string, number>> = { WorldDirectional: 7, WorldPoint: 8, WorldSpot: 9, WorldLinear: 11, WorldRectangular: 12 };
const styled = (k: string): NetEnum => new NetEnum('LightStyle', k, STYLES[k] ?? 0);
export class Light extends Shape {
  readonly $n = 'Light';
  IsEnabled: unknown = true;
  LightStyle: unknown = styled('WorldPoint');
  Location: unknown = new Point3d();
  Direction: unknown = new Vector3d(0, 0, -1);
  Intensity: unknown = 1;
  PowerWatts: unknown = 0;
  PowerLumens: unknown = 0;
  PowerCandela: unknown = 0;
  Ambient: unknown = new Color(255, 0, 0, 0);
  Diffuse: unknown = new Color(255, 255, 255, 255);
  Specular: unknown = new Color(255, 255, 255, 255);
  AttenuationVector: unknown = new Vector3d(1, 0, 0);
  SpotAngleRadians: unknown = Math.PI / 4;
  SpotExponent: unknown = 1;
  HotSpot: unknown = 0.5;
  Length: unknown = new Vector3d();
  Width: unknown = new Vector3d();
  ShadowIntensity: unknown = 1;
  Radius: unknown = 0;
  Name: unknown = '';
  Id: unknown = '00000000-0000-0000-0000-000000000000';
  private is(...k: string[]): boolean {
    return k.includes((this.LightStyle as NetEnum).name);
  }
  get SpotLightShadowIntensity(): unknown {
    return this.ShadowIntensity;
  }
  set SpotLightShadowIntensity(x: unknown) {
    this.ShadowIntensity = x;
  }
  get IsPointLight(): boolean {
    return this.is('WorldPoint', 'CameraPoint');
  }
  get IsDirectionalLight(): boolean {
    return this.is('WorldDirectional', 'CameraDirectional');
  }
  get IsSpotLight(): boolean {
    return this.is('WorldSpot', 'CameraSpot');
  }
  get IsLinearLight(): boolean {
    return this.is('WorldLinear');
  }
  get IsRectangularLight(): boolean {
    return this.is('WorldRectangular');
  }
  get IsSunLight(): boolean {
    return false;
  }
  get PerpendicularDirection(): Vector3d {
    return vec(perpendicular(xyz(this.Direction)));
  }
  SetAttenuation(a: unknown, b: unknown, c: unknown): void {
    this.AttenuationVector = new Vector3d(n(a), n(b), n(c));
  }
  GetAttenuation(d: unknown): number {
    const [a, b, c] = xyz(this.AttenuationVector);
    const k = a + b * n(d) + c * n(d) ** 2;
    return k > 0 ? 1 / k : 1;
  }
  GetSpotLightRadii(inner: unknown, outer: unknown): boolean {
    if (!this.IsSpotLight) return false;
    const r = length(xyz(this.Direction)) * Math.tan(n(this.SpotAngleRadians));
    [(inner as Out).v, (outer as Out).v] = [r * n(this.HotSpot), r];
    return true;
  }
  $move(m: Matrix): void {
    const at = xyz(this.Location);
    const turn = (v: unknown) => vec(sub(applyMatrix(m, add(at, xyz(v))), applyMatrix(m, at)));
    [this.Direction, this.Length, this.Width] = [turn(this.Direction), turn(this.Length), turn(this.Width)];
    this.Location = pt(applyMatrix(m, at));
  }
  $reach(): Vec3[] {
    return [xyz(this.Location)];
  }
  Duplicate(): Light {
    return Object.assign(new Light(), this);
  }
  /** As the model keeps lights. */
  $light(): ModelLight {
    const [p, d] = [xyz(this.Location), xyz(this.Direction)];
    const type = this.IsDirectionalLight ? 'sun' : this.IsSpotLight ? 'spot' : this.IsRectangularLight ? 'area' : this.IsLinearLight ? 'tube' : 'point';
    const [w, l] = [xyz(this.Width), xyz(this.Length)];
    const middle = type === 'area' ? add(p, scale(add(w, l), 0.5)) : p;
    return {
      type,
      position: middle,
      ...(type === 'point' ? {} : { target: type === 'tube' ? add(p, l) : add(middle, d) }),
      colour: (this.Diffuse as Color).$text().slice(0, 7),
      power: n(this.Intensity),
      ...(type === 'spot' ? { angle: (2 * n(this.SpotAngleRadians) * 180) / Math.PI, soft: 1 - n(this.HotSpot), shadow: n(this.ShadowIntensity) } : {}),
      ...(type === 'area' ? { size: [length(w), length(l)] as const, across: unit(w) } : {}),
      ...(this.IsEnabled === false ? { on: false } : {}),
    };
  }
  static of(l: ModelLight, name: string): Light {
    const x = new Light();
    const to = l.target ?? add(l.position, [0, 0, -1]);
    const d = sub(to, l.position);
    x.LightStyle = styled({ sun: 'WorldDirectional', spot: 'WorldSpot', area: 'WorldRectangular', tube: 'WorldLinear', point: 'WorldPoint' }[l.type]);
    x.Location = pt(l.position);
    x.Direction = vec(d);
    x.Name = name;
    x.Intensity = l.power;
    x.IsEnabled = l.on !== false;
    const c = Number.parseInt(l.colour.slice(1, 7), 16);
    x.Diffuse = new Color(255, (c >> 16) & 255, (c >> 8) & 255, c & 255);
    if (l.angle !== undefined) x.SpotAngleRadians = (l.angle * Math.PI) / 360;
    if (l.soft !== undefined) x.HotSpot = 1 - l.soft;
    if (l.type === 'tube') x.Length = vec(d);
    if (l.type === 'area' && l.size) {
      const w = scale(l.across ?? perpendicular(d), l.size[0]);
      const h = scale(unit(cross(d, w)), l.size[1]);
      [x.Width, x.Length] = [vec(w), vec(h)];
      x.Location = pt(sub(l.position, scale(add(w, h), 0.5)));
    }
    return x;
  }
}

/* ------------------------------------------------------------ blocks as geometry -- */

export class InstanceReference extends Shape {
  readonly $n = 'InstanceReferenceGeometry';
  Xform: unknown;
  constructor(
    readonly ParentIdefId: unknown,
    x: unknown = new Transform(),
  ) {
    super();
    this.Xform = x;
  }
  $move(m: Matrix): void {
    const x = new Transform(m);
    this.Xform = x.$op('*', x, this.Xform) ?? this.Xform;
  }
  $reach(): Vec3[] {
    return [applyMatrix((this.Xform as Transform).m as unknown as Matrix, [0, 0, 0])];
  }
  Duplicate(): InstanceReference {
    return new InstanceReference(this.ParentIdefId, (this.Xform as Transform).$copy());
  }
}

/* --------------------------------------------------- what all geometry has in common -- */

/** Anything kept under a name with a shape: numbers, words, points, lists of them. */
export class Kept extends Dict {
  override get $n(): string {
    return 'ArchivableDictionary';
  }
  Version: unknown = 0;
  Name: unknown = '';
  Set(k: unknown, v: unknown): boolean {
    this.$set(k, v);
    return true;
  }
  private as(k: unknown, fits: (v: unknown) => boolean, given: readonly unknown[], what: string): unknown {
    const has = this.ContainsKey(k);
    const v = has ? this.$get(k) : undefined;
    if (has && fits(v)) return v;
    return given.length ? given[0] : fail(has ? 'InvalidCastException' : 'KeyNotFoundException', has ? `"${text(k)}" is not a ${what}.` : `There is nothing kept as "${text(k)}".`);
  }
  GetString(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => typeof v === 'string', d, 'text');
  }
  GetBool(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => typeof v === 'boolean', d, 'yes or no');
  }
  GetInteger(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => Number.isInteger(v), d, 'whole number');
  }
  Getint(k: unknown, ...d: unknown[]): unknown {
    return this.GetInteger(k, ...d);
  }
  GetDouble(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => typeof v === 'number', d, 'number');
  }
  GetFloat(k: unknown, ...d: unknown[]): unknown {
    return this.GetDouble(k, ...d);
  }
  GetGuid(k: unknown, ...d: unknown[]): unknown {
    return this.GetString(k, ...d);
  }
  GetPoint3d(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => v instanceof Point3d, d, 'point');
  }
  GetVector3d(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => v instanceof Vector3d, d, 'vector');
  }
  GetPlane(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => v instanceof Plane, d, 'plane');
  }
  GetDictionary(k: unknown, ...d: unknown[]): unknown {
    return this.as(k, (v) => v instanceof Kept, d, 'dictionary');
  }
  private tried(k: unknown, out: unknown, fits: (v: unknown) => boolean): boolean {
    const v = this.ContainsKey(k) ? this.$get(k) : undefined;
    if (!fits(v)) return false;
    (out as Out).v = v;
    return true;
  }
  TryGetString(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => typeof v === 'string');
  }
  TryGetBool(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => typeof v === 'boolean');
  }
  TryGetInteger(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => Number.isInteger(v));
  }
  TryGetDouble(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => typeof v === 'number');
  }
  TryGetGuid(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => typeof v === 'string');
  }
  TryGetPoint3d(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => v instanceof Point3d);
  }
  TryGetVector3d(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => v instanceof Vector3d);
  }
  TryGetPlane(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => v instanceof Plane);
  }
  TryGetDictionary(k: unknown, out: unknown): boolean {
    return this.tried(k, out, (v) => v instanceof Kept);
  }
}
const KEPT = new WeakMap<Shape, Kept>();
give(Shape, {
  get UserDictionary(): Kept {
    let k = KEPT.get(this);
    if (!k) {
      k = new Kept();
      KEPT.set(this, k);
    }
    return k;
  },
  get HasUserData(): boolean {
    return (KEPT.get(this)?.Count ?? 0) > 0;
  },
  get IsDocumentControlled(): boolean {
    return false;
  },
  get IsDeformable(): boolean {
    return true;
  },
  get HasBrepForm(): boolean {
    return this instanceof Brep || this instanceof Surface || this instanceof SubD;
  },
  get Disposed(): boolean {
    return false;
  },
  get IsShallowDuplicate(): boolean {
    return false;
  },
  MakeDeformable(): boolean {
    return true;
  },
  EnsurePrivateCopy(): void {
    // Every thing has its own already.
  },
  DuplicateShallow(): unknown {
    return (this as unknown as { Duplicate?(): unknown }).Duplicate?.() ?? this;
  },
  MemoryEstimate(): number {
    return 64 * this.$reach().length;
  },
  IsValidWithLog(log: unknown): boolean {
    (log as Out).v = this.IsValid ? '' : 'It holds numbers that are none, or nothing at all.';
    return this.IsValid;
  },
  ComponentIndex(): ComponentIndex {
    const x = this as { FaceIndex?: number; EdgeIndex?: number; LoopIndex?: number; TrimIndex?: number };
    if (x.FaceIndex !== undefined) return ComponentIndex.of('BrepFace', x.FaceIndex);
    if (x.EdgeIndex !== undefined) return ComponentIndex.of('BrepEdge', x.EdgeIndex);
    if (x.LoopIndex !== undefined) return ComponentIndex.of('BrepLoop', x.LoopIndex);
    if (x.TrimIndex !== undefined) return ComponentIndex.of('BrepTrim', x.TrimIndex);
    return new ComponentIndex();
  },
  GetUserStrings(): Dict {
    const d = new Dict();
    for (const [k, v] of Object.entries(this.$user ?? {})) d.$set(k, v);
    return d;
  },
  DeleteAllUserStrings(): void {
    this.$user = null;
  },
});

/* ------------------------------------------------------------- where things meet -- */

/** Where two things meet along a stretch, not at a point. */
export class OverlapEvent extends IntersectionEvent {
  constructor(
    private readonly o: { a: [number, number]; b: [number, number]; ends: [Vec3, Vec3] },
    private readonly uv: { u: [number, number]; v: [number, number] } | null = null,
  ) {
    super(o.ends[0], o.a[0], o.b[0]);
  }
  override get IsPoint(): boolean {
    return false;
  }
  override get IsOverlap(): boolean {
    return true;
  }
  get PointA2(): Point3d {
    return pt(this.o.ends[1]);
  }
  get PointB2(): Point3d {
    return pt(this.o.ends[1]);
  }
  get OverlapA(): Interval {
    return new Interval(...this.o.a);
  }
  get OverlapB(): Interval {
    return new Interval(...this.o.b);
  }
  SurfaceOverlapParameter(u: unknown, v: unknown): void {
    [(u as Out).v, (v as Out).v] = [new Interval(...(this.uv?.u ?? [UNSET, UNSET])), new Interval(...(this.uv?.v ?? [UNSET, UNSET]))];
  }
}
give(IntersectionEvent, {
  get PointA2(): Point3d {
    return this.PointA;
  },
  get PointB2(): Point3d {
    return this.PointB;
  },
  get OverlapA(): Interval {
    return new Interval(this.ParameterA, this.ParameterA);
  },
  get OverlapB(): Interval {
    return new Interval(this.ParameterB, this.ParameterB);
  },
  SurfacePointParameter(u: unknown, v: unknown): void {
    const at = (this as unknown as { $uv?: readonly [number, number] }).$uv ?? [UNSET, UNSET];
    [(u as Out).v, (v as Out).v] = at;
  },
  SurfaceOverlapParameter(u: unknown, v: unknown): void {
    [(u as Out).v, (v as Out).v] = [new Interval(UNSET, UNSET), new Interval(UNSET, UNSET)];
  },
});
/** Where two curves cross, and where they run in one another. */
function crossed(a: unknown, b: unknown, t: unknown): Things {
  const [p, q] = [curveOf(a), curveOf(b)];
  const tol = Math.max(1e-6, typeof t === 'number' && t > 0 ? t : 1e-6);
  const runs = overlaps(p, q, tol);
  const inside = (u: number) => runs.some((r) => u >= r.a[0] - 1e-6 && u <= r.a[1] + 1e-6);
  const hits = curveCurveIntersections(p, q, tol).filter((h) => !inside(h.ua));
  // (An arc is known by a parameter that runs evenly with its angle.)
  const own = hits.map((h) => ({ ...h, ua: asTold(a, h.ua), ub: asTold(b, h.ub) }));
  const both = (r: (typeof runs)[number]) => ({ ...r, a: r.a.map((u) => asTold(a, u)) as [number, number], b: r.b.map((u) => asTold(b, u)) as [number, number] });
  const list = [...(events(own).$each() as IntersectionEvent[]), ...runs.map((r) => new OverlapEvent(both(r)))];
  return new Things(
    'CurveIntersections',
    list.sort((x, y) => x.ParameterA - y.ParameterA),
  );
}
const HITS = makeEnum('LineCylinderIntersection', ['None', 'Single', 'Multiple', 'Overlap']);
const CUTS = makeEnum('PlaneCircleIntersection', ['None', 'Tangent', 'Secant', 'Parallel', 'Coincident']);
const RINGS = makeEnum('CircleCircleIntersection', ['None', 'Single', 'Multiple', 'Overlap']);
const ARCS = makeEnum('ArcArcIntersection', ['None', 'Single', 'Multiple', 'Overlap']);
const met = (r: { curves: readonly CoreCurve[]; points: readonly Vec3[] }, c: unknown, p: unknown): boolean => {
  (c as Out).v = r.curves.map((k) => new Curve(k));
  (p as Out).v = r.points.map(pt);
  return r.curves.length + r.points.length > 0;
};
const ringsMeet = (a: Circle | Arc, b: Circle | Arc, kinds: HostType, p: unknown, q: unknown): NetEnum => {
  const hits = curveCurveIntersections(curveOf(a), curveOf(b), 1e-7).map((h) => h.point);
  const own = hits.filter((x, i) => hits.findIndex((y) => dist(x, y) < 1e-6) === i);
  const lost: Vec3 = [UNSET, UNSET, UNSET];
  [(p as Out).v, (q as Out).v] = [pt(own[0] ?? lost), pt(own[1] ?? own[0] ?? lost)];
  const same = dist(a.Plane.o, b.Plane.o) < 1e-9 && Math.abs(a.Radius - b.Radius) < 1e-9 && Math.abs(Math.abs(dot(a.Plane.z, b.Plane.z)) - 1) < 1e-9;
  if (same) [(p as Out).v, (q as Out).v] = [pt(lost), pt(lost)];
  return enumValue(kinds, same ? 'Overlap' : own.length === 0 ? 'None' : own.length === 1 ? 'Single' : 'Multiple');
};
export const OWN_THINGS: Readonly<Record<string, object>> = {
  Intersection: {
    CurveCurve: (a: unknown, b: unknown, _t?: unknown, over?: unknown) => crossed(a, b, over),
    CurveLine: (a: unknown, l: unknown, _t?: unknown, over?: unknown) => {
      // The line goes on past its ends here: as far as the curve reaches.
      const [c, k] = [curveOf(a), lineOf(l)];
      const d = sub(k.b, k.a);
      const at = new Curve(c).$reach().map((p) => dot(sub(p, k.a), d) / (dot(d, d) || 1));
      const [lo, hi] = [Math.min(0, ...at) - 0.1, Math.max(1, ...at) + 0.1];
      const e = crossed(new Curve(c), new Line(add(k.a, scale(d, lo)), add(k.a, scale(d, hi))), over);
      const back = (u: number) => lo + u * (hi - lo);
      return new Things(
        'CurveIntersections',
        (e.$each() as IntersectionEvent[]).map((x) =>
          x instanceof OverlapEvent
            ? new OverlapEvent({ a: [x.OverlapA.T0, x.OverlapA.T1], b: [back(x.OverlapB.T0), back(x.OverlapB.T1)], ends: [xyz(x.PointA), xyz(x.PointA2)] })
            : new IntersectionEvent(xyz(x.PointA), x.ParameterA, back(x.ParameterB)),
        ),
      );
    },
    CurveSurface: (a: unknown, ...m: unknown[]) => {
      const s = m.find((x) => x instanceof Surface || x instanceof Brep) as Surface;
      const c = m[0] instanceof Interval ? new Curve(curveOf(a)).Trim(m[0]) : new Curve(curveOf(a));
      if (!c) return new Things('CurveIntersections', []);
      const r = meets(c, new Surface(surfaceOf(s)).ToBrep());
      const srf = surfaceOf(s);
      const own = c.c;
      const near = (p: Vec3): number => {
        const o = { v: 0 as unknown };
        new Curve(own).ClosestPoint(pt(p), o);
        return o.v as number;
      };
      const hits = r.points.map((p) => Object.assign(new IntersectionEvent(p, near(p), 0), { $uv: surfaceClosest(srf, p) }));
      const runs = r.curves.map((k) => {
        const [p, q] = [k.points[0] as Vec3, k.points.at(-1) as Vec3];
        const [t0, t1] = [near(p), near(q)].sort((x, y) => x - y) as [number, number];
        const [u, v] = [surfaceClosest(srf, p), surfaceClosest(srf, q)];
        return new OverlapEvent({ a: [t0, t1], b: [0, 0], ends: [p, q] }, { u: [u[0], v[0]], v: [u[1], v[1]] });
      });
      return new Things(
        'CurveIntersections',
        [...hits, ...runs].sort((x, y) => x.ParameterA - y.ParameterA),
      );
    },
    CurveBrepFace: (c: unknown, f: unknown, _t: unknown, curves: unknown, p: unknown) => met(meets(new Curve(curveOf(c)), (f as BrepFace).DuplicateFace()), curves, p),
    CurveBrep: (c: unknown, b: unknown, _t: unknown, ...o: unknown[]) => {
      const k = new Curve(curveOf(c));
      const r = meets(k, b);
      const ts = r.points.map((p) => {
        const x = { v: 0 as unknown };
        k.ClosestPoint(pt(p), x);
        return x.v as number;
      });
      // With only a place for the parameters, that is all it gives.
      const outs = o.filter((x): x is Out => x !== null && typeof x === 'object');
      if (outs.length === 1) {
        (outs[0] as Out).v = ts;
        return ts.length > 0;
      }
      if (outs[2]) outs[2].v = ts;
      return met(r, outs[0], outs[1]);
    },
    PlaneCircle: (p: unknown, c: unknown, t0: unknown, t1: unknown) => {
      const [pl, k] = [planeOf(p), c as Circle];
      const [h, x, y] = [toPlane(pl, k.Plane.o)[2], dot(k.Plane.x, pl.z), dot(k.Plane.y, pl.z)];
      const reach = Math.hypot(x, y) * k.Radius;
      [(t0 as Out).v, (t1 as Out).v] = [UNSET, UNSET];
      if (reach < 1e-9) return enumValue(CUTS, Math.abs(h) < 1e-9 ? 'Coincident' : 'Parallel');
      if (Math.abs(h) > reach + 1e-9) return enumValue(CUTS, 'None');
      const [m, w] = [Math.atan2(y, x), Math.acos(Math.max(-1, Math.min(1, -h / reach)))];
      const turn = (a: number) => (a + 4 * Math.PI) % (2 * Math.PI);
      [(t0 as Out).v, (t1 as Out).v] = [turn(m - w), turn(m + w)];
      return enumValue(CUTS, Math.abs(Math.abs(h) - reach) <= 1e-9 ? 'Tangent' : 'Secant');
    },
    LineCylinder: (l: unknown, c: unknown, a: unknown, b: unknown) => {
      const [k, y] = [lineOf(l), c as Cylinder];
      const pl = y.base.Plane;
      const [p, q] = [toPlane(pl, k.a), toPlane(pl, k.b)];
      const d = sub(q, p);
      const [A, B, C] = [d[0] ** 2 + d[1] ** 2, p[0] * d[0] + p[1] * d[1], p[0] ** 2 + p[1] ** 2 - y.Radius ** 2];
      [(a as Out).v, (b as Out).v] = [new Point3d(), new Point3d()];
      if (A < 1e-18) return enumValue(HITS, Math.abs(C) < 1e-9 ? 'Overlap' : 'None');
      const disc = B * B - A * C;
      if (disc < -1e-12) return enumValue(HITS, 'None');
      const root = Math.sqrt(Math.max(0, disc));
      const on = [(-B - root) / A, (-B + root) / A].filter((t) => y.h0 === y.h1 || (p[2] + d[2] * t >= Math.min(y.h0, y.h1) - 1e-9 && p[2] + d[2] * t <= Math.max(y.h0, y.h1) + 1e-9));
      if (!on.length) return enumValue(HITS, 'None');
      [(a as Out).v, (b as Out).v] = [k.PointAt(on[0]), k.PointAt(on.at(-1))];
      return enumValue(HITS, on.length === 2 && root > 1e-9 ? 'Multiple' : 'Single');
    },
    CircleCircle: (a: unknown, b: unknown, p: unknown, q: unknown) => ringsMeet(a as Circle, b as Circle, RINGS, p, q),
    ArcArc: (a: unknown, b: unknown, p: unknown, q: unknown) => ringsMeet(a as Arc, b as Arc, ARCS, p, q),
    PlaneBoundingBox: (p: unknown, b: unknown, out: unknown) => {
      const pl = planeOf(p);
      const cuts: Vec3[] = [];
      for (const e of (b as BoundingBox).GetEdges() as Line[]) {
        const [x, y] = [toPlane(pl, e.a)[2], toPlane(pl, e.b)[2]];
        if (x * y <= 0 && x !== y) cuts.push(add(e.a, scale(sub(e.b, e.a), x / (x - y))));
      }
      const own = cuts.filter((x, i) => cuts.findIndex((y) => dist(x, y) < 1e-9) === i);
      if (own.length < 3) return false;
      const m = scale(
        own.reduce((s, x) => add(s, x), [0, 0, 0] as Vec3),
        1 / own.length,
      );
      const round = own.map((x) => ({ x, a: Math.atan2(dot(sub(x, m), pl.y), dot(sub(x, m), pl.x)) })).sort((x, y) => x.a - y.a);
      (out as Out).v = new Polyline([...round.map((r) => r.x), (round[0] as { x: Vec3 }).x]);
      return true;
    },
    /** A ray thrown back by what it strikes, as light by mirrors. */
    RayShoot: (r: unknown, things: unknown, most: unknown) => {
      const ray = r as Ray3d;
      let [o, d] = [xyz(ray.Position), unit(xyz(ray.Direction))];
      const list = each(things).map((g) => (g instanceof Mesh ? { g, m: g.$tri() } : { g, m: null }));
      const out: Point3d[] = [];
      for (let k = 0; k < Number(most); k++) {
        const far = 1e5;
        let best: { p: Vec3; n: Vec3; d: number } | null = null;
        for (const { g, m } of list) {
          if (g instanceof Mesh) {
            const h = m ? rayMesh(m, o, d) : null;
            if (h && (!best || h.distance < best.d)) best = { p: h.point, n: xyz(g.FaceNormals.$get(faceOfTriangle(g)[h.face] ?? 0)), d: h.distance };
            continue;
          }
          const b = brepOf(g);
          for (const p of meets(new Line(add(o, scale(d, 1e-6)), add(o, scale(d, far))), b).points) {
            const l = dist(p, o);
            if (l < 1e-6 || (best && l >= best.d)) continue;
            const f = (b.Faces.$each() as BrepFace[]).map((x) => {
              const [u, v] = surfaceClosest(x.s, p);
              return { x, u, v, d: x.PointAt(u, v).DistanceTo(pt(p)) };
            });
            const on = f.reduce((s, x) => (x.d < s.d ? x : s));
            best = { p, n: xyz(on.x.NormalAt(on.u, on.v)), d: l };
          }
        }
        if (!best) break;
        out.push(pt(best.p));
        [o, d] = [best.p, unit(sub(d, scale(best.n, 2 * dot(d, best.n))))];
      }
      return out;
    },
    ProjectPointsToBrepsEx: (l: unknown, p: unknown, d: unknown, _t: unknown, which: unknown) => {
      const way = unit(xyz(d));
      const [out, from]: [Point3d[], number[]] = [[], []];
      for (const [i, q] of points(p).entries())
        for (const b of each(l)) {
          const hits = meets(new Line(sub(q, scale(way, 1e5)), add(q, scale(way, 1e5))), brepOf(b)).points;
          for (const h of hits) {
            out.push(pt(h));
            from.push(i);
          }
        }
      (which as Out).v = from;
      return out;
    },
  },
  TextEntity: {
    Create: (s: unknown, p: unknown, ...how: unknown[]) => written(text(s), p, how),
    CreateWithRichText: (s: unknown, p: unknown, ...how: unknown[]) => written(plainOf(text(s)), p, how),
  },
  Leader: { Create: (s: unknown, p: unknown, _style: unknown, l: unknown) => Object.assign(new Leader(planeOf(p), points(l)), { Text: s }) },
  LinearDimension: {
    FromPoints: (a: unknown, b: unknown, c: unknown) => LinearDimension.through(xyz(a), xyz(b), xyz(c)),
    /** Along the line between the points, or level, or turned by an angle: by its kind. */
    Create: (k: unknown, _style: unknown, p: unknown, x: unknown, a: unknown, b: unknown, c: unknown, turn?: unknown) => {
      if (k instanceof NetEnum && k.name === 'Aligned') return LinearDimension.through(xyz(a), xyz(b), xyz(c));
      const z = planeOf(p).z;
      const way = applyMatrix(rotation([0, 0, 0], z, n(turn ?? 0)), unit(xyz(x)));
      const pl = new Plane(planeFrom(xyz(a), way, cross(z, way)));
      const flat = (q: unknown): Point2d => new Point2d(...(toPlane(pl, xyz(q)).slice(0, 2) as [number, number]));
      return new LinearDimension(pl, flat(a), flat(b), flat(c));
    },
  },
  Hatch: {
    Create: (...a: unknown[]) => {
      if (a[0] instanceof Plane) return new Hatch([curveOf(a[1]), ...curvesOf(a[2])], a[0].$copy(), Number(a[3]), n(a[4]), n(a[5]));
      return hatches(a[0], a[1], a[2], a[3]);
    },
    CreateFromBrep: (b: unknown, f: unknown, i: unknown, turn: unknown, size: unknown, at?: unknown) => {
      const face = (brepOf(b).Faces.$get(f) as BrepFace).DuplicateFace();
      const rings = joinCurves(
        (face.DuplicateNakedEdgeCurves() as Curve[]).map((e) => e.c),
        1e-6,
      );
      const h = hatches(
        rings.map((c) => new Curve(c)),
        i,
        turn,
        size,
      )[0];
      if (h && at) h.BasePoint = at;
      return h ?? null;
    },
  },
  Light: {
    get ConstantAttenuationVector() {
      return new Vector3d(1, 0, 0);
    },
    get LinearAttenuationVector() {
      return new Vector3d(0, 1, 0);
    },
    get InverseSquaredAttenuationVector() {
      return new Vector3d(0, 0, 1);
    },
    /** By where the sun stands; or by the time and the place, which says where that is. */
    CreateSunLight: (north: unknown, when: unknown, height: unknown, east?: unknown) => {
      let [azimuth, altitude] = [when, height] as [unknown, unknown];
      if (typeof when !== 'number') {
        const t = when as { Year: number; Month: number; Day: number; Hour: number; Minute: number; Second: number; Kind?: { name?: string } };
        const hours = t.Hour + t.Minute / 60 + t.Second / 3600;
        const zone = t.Kind?.name === 'Utc' ? 0 : -new Date(t.Year, t.Month - 1, t.Day, t.Hour).getTimezoneOffset() / 60;
        const sun = sunInSky({ latitude: n(height), longitude: n(east), zone }, [t.Year, t.Month, t.Day], hours);
        [azimuth, altitude] = [sun.bearing, sun.altitude];
      }
      const [a, h] = [((n(azimuth) + n(north)) * Math.PI) / 180, (n(altitude) * Math.PI) / 180];
      return Object.assign(new Light(), { LightStyle: styled('WorldDirectional'), Direction: new Vector3d(-Math.sin(a) * Math.cos(h), -Math.cos(a) * Math.cos(h), -Math.sin(h)) });
    },
  },
};
/** Words in a plane; turned in it, and broken into lines no wider than told. */
function written(s: string, p: unknown, [, wrapped, width, turn]: readonly unknown[]): TextEntity {
  const pl = planeOf(p);
  const angle = n(turn ?? 0);
  const own = angle ? new Plane({ o: pl.o, x: applyMatrix(rotation([0, 0, 0], pl.z, angle), pl.x), y: applyMatrix(rotation([0, 0, 0], pl.z, angle), pl.y), z: pl.z }) : pl.$copy();
  const t = Object.assign(new TextEntity(), { Text: s, Plane: own });
  if (wrapped !== true || !(n(width ?? 0) > 0)) return t;
  // (A letter is taken to be six tenths as wide as it is high.)
  const most = Math.max(1, Math.floor(n(width) / (0.6 * Math.max(1e-9, n((t as unknown as { TextHeight: number }).TextHeight ?? 1)))));
  const lines = s.split('\n').flatMap((line) => {
    const out = [''];
    for (const w of line.split(' ')) {
      const last = out.at(-1) as string;
      if (last && last.length + 1 + w.length > most) out.push(w);
      else out[out.length - 1] = last ? `${last} ${w}` : w;
    }
    return out;
  });
  return Object.assign(t, { Text: lines.join('\n') });
}
/** The words of a text in Rich Text Format, without how they look. */
export const plainOf = (s: string): string =>
  s.startsWith('{\\rtf')
    ? s
        .replace(/\{\\(fonttbl|colortbl|stylesheet|info)[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '')
        .replace(/\\par[d]? ?/g, (m) => (m.startsWith('\\pard') ? '' : '\n'))
        .replace(/\\'([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
        .replace(/\\u(-?\d+) ?\??/g, (_, k: string) => String.fromCharCode((Number(k) + 65536) % 65536))
        .replace(/\\[a-z]+-?\d* ?/gi, '')
        .replace(/[{}]/g, '')
        .trim()
    : s;
useDots((p, words) => new TextDot(words, pt(p)));
export const THING_KINDS: readonly HostType[] = [
  ...MORPHS,
  HITS,
  CUTS,
  RINGS,
  ARCS,
  { name: 'TextDot', is: (v) => v instanceof TextDot, make: (a) => new TextDot(a[0], a[1]) },
  { name: 'TextEntity', is: (v) => v instanceof TextEntity, make: () => new TextEntity() },
  { name: 'AnnotationBase', is: (v) => v instanceof Written },
  { name: 'Leader', is: (v) => v instanceof Leader, make: () => new Leader(new Plane(), []) },
  { name: 'Dimension', is: (v) => v instanceof LinearDimension || v instanceof RadialDimension || v instanceof AngularDimension },
  {
    name: 'LinearDimension',
    is: (v) => v instanceof LinearDimension,
    make: (a) => new LinearDimension(...((a.length ? [planeOf(a[0]), a[1] as Point2d, a[2] as Point2d, a[3] as Point2d] : []) as [])),
  },
  {
    name: 'RadialDimension',
    is: (v) => v instanceof RadialDimension,
    make: (a) => {
      const k = a[0] instanceof NetEnum ? a.slice(1) : a;
      return new RadialDimension(a[0] instanceof NetEnum && a[0].name === 'Diameter', planeOf(k[0]), xyz(k[1]), xyz(k[2]), xyz(k[3]));
    },
  },
  {
    name: 'AngularDimension',
    is: (v) => v instanceof AngularDimension,
    make: (a) => {
      if (a[0] instanceof Arc)
        return new AngularDimension(a[0].Plane, a[0].Plane.o, xyz(a[0].StartPoint), xyz(a[0].EndPoint), add(xyz(a[0].MidPoint), scale(unit(sub(xyz(a[0].MidPoint), a[0].Plane.o)), n(a[1]))));
      const k = a[1] instanceof Vector3d ? a.slice(2) : a.slice(1);
      return new AngularDimension(planeOf(a[0]), xyz(k[0]), xyz(k[1]), xyz(k[2]), xyz(k[3]));
    },
  },
  { name: 'Hatch', is: (v) => v instanceof Hatch },
  { name: 'Light', is: (v) => v instanceof Light, make: () => new Light() },
  { name: 'InstanceReferenceGeometry', is: (v) => v instanceof InstanceReference, make: (a) => new InstanceReference(a[0], a[1]) },
  { name: 'ArchivableDictionary', is: (v) => v instanceof Kept, make: () => new Kept() },
  { name: 'CommonObject', is: (v) => v instanceof Shape || (v instanceof Net && (v.$n === 'ObjectAttributes' || v.$n === 'Layer')) },
];
