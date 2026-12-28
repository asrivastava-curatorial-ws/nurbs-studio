/**
 * What plugins find of Rhino itself: the document with its objects and layers, the questions a
 * command asks (a point, a number, objects to pick), the attributes things have, and the command
 * and the plug-in theirs are made from.  The names are RhinoCommon's, the working is the app's.
 */
import type { Matrix } from '../../core';
import { add, cross, sub, unit } from '../../core';
import type { Value } from '../../graph';
import type { Light, Material } from '../../model';
import { fromPlane, toPlane } from '../../more';
import {
  BoundingBox,
  Box,
  Brep,
  Circle,
  Color,
  Curve,
  Interval,
  Line,
  Mesh,
  type MeshingParameters,
  now,
  Plane,
  Point2d,
  Point3d,
  PointCloud,
  PointObject,
  Polyline,
  planeOf,
  Shape,
  SubD,
  Surface,
  Transform,
  Vector3d,
  xyz,
} from '../geometry';
import { makeArc, notes } from '../geometry-names';
import { ComponentIndex } from '../kinds';
import { settings } from '../more-meshes';
import { InstanceReference, Light as NetLight, TextDot } from '../more-things';
import { rhinoEnums } from '../rhino-enums';
import { canEach, Dict, each, equal, fail, type HostType, List, makeEnum, Net, NetEnum, text } from '../runtime';
import type { Special } from './glue';
import { ofGraph, toGraph } from './grasshopper';
import { Spot } from './hollow';
import { Hollow } from './soft';
import type { IlObject } from './vm';

type Fn = (...a: unknown[]) => unknown;
type Cell = { v: unknown };
type V3 = readonly [number, number, number];

/* ------------------------------------------------ what a document stands on -- */

export interface ObjectLook {
  readonly name: string;
  readonly layer: string;
  readonly hidden: boolean;
  readonly locked: boolean;
  /** A colour of its own (#rrggbb), and none when it takes its layer's. */
  readonly colour: string | null;
  readonly user: Readonly<Record<string, string>>;
  readonly group: string | null;
  /** A material of its own; null when it takes its layer's. */
  readonly material?: Material | null;
}
/** Where an eye stands in a view, and which way it looks. */
export interface Eye {
  readonly eye: V3;
  readonly target: V3;
  readonly up: V3;
  readonly parallel: boolean;
  readonly lens: number;
}
/** A block: its name, and what it is made of. */
export interface BlockLook {
  readonly name: string;
  readonly about: string;
  readonly file: string | null;
  readonly parts: readonly BlockPart[];
}
export interface BlockPart {
  readonly look: Placed;
  readonly v: Value | null;
  readonly instance: { readonly block: string; readonly matrix: Matrix } | null;
}
export interface Placed extends ObjectLook {
  readonly id: string;
  /** What kind of thing it is: point, curve, surface, brep, mesh, subd, cloud, note, instance … */
  readonly kind: string;
  readonly selected: boolean;
}
export interface LayerLook {
  readonly name: string;
  readonly colour: string;
  readonly hidden: boolean;
  readonly locked: boolean;
}
export interface Picked {
  readonly id: string;
  readonly point: V3 | null;
  /** A part of it that was meant: which kind of part, and its number. */
  readonly part?: { readonly kind: PartKind; readonly index: number } | null;
}
export type PartKind = 'BrepFace' | 'BrepEdge' | 'BrepVertex' | 'BrepLoop' | 'MeshFace' | 'MeshVertex' | 'MeshTopologyEdge' | 'PointCloudPoint';
/** Something drawn while a point is looked for. */
export interface Drawn {
  readonly v: Value;
  readonly colour: string | null;
  readonly width: number;
}
export interface Edits {
  add(v: Value, look: Partial<ObjectLook>): Promise<readonly string[]>;
  replace(id: string, v: Value): Promise<boolean>;
  change(id: string, look: Partial<ObjectLook>): void;
  remove(ids: readonly string[]): void;
  select(ids: readonly string[], on: boolean): void;
  layer(name: string, look: Partial<LayerLook>): void;
  renameLayer(from: string, to: string): void;
  removeLayer(name: string): boolean;
  current(layer: string): void;
  units(name: string): void;
  tolerance(v: number): void;
  precision(places: number): void;
  /** Makes a block, or changes the one of that name; answers whether it could. */
  block(
    name: string,
    about: string,
    base: V3,
    parts: readonly { readonly v: Value; readonly look: Partial<ObjectLook>; readonly instance: { readonly block: string; readonly matrix: Matrix } | null }[],
  ): Promise<boolean>;
  renameBlock(from: string, to: string, about: string): void;
  dropBlock(name: string, instances: boolean): boolean;
  instance(block: string, matrix: Matrix, look: Partial<ObjectLook>): string;
  light(l: Light, look: Partial<ObjectLook>, id?: string): string;
  /** Keeps a material under its name, in place of the one that had it. */
  material(m: Material): void;
  /** Keeps a view, or a plane, under a name; null takes it away. */
  nameView(name: string, v: Eye | null): void;
  namePlane(name: string, p: { readonly o: V3; readonly x: V3; readonly y: V3; readonly z: V3 } | null): void;
}
/** The questions a command can ask; each gives null when it was called off (Esc). */
export interface Questions {
  point(
    prompt: string,
    o: { from: V3 | null; optional: boolean; words: readonly string[]; along: V3 | null; preview: ((p: V3) => readonly Drawn[]) | null; number: boolean },
  ): Promise<{ p: V3 } | { word: string } | { nothing: true } | null>;
  number(prompt: string, value: number, o: { min: number | null; max: number | null; words: readonly string[] }): Promise<{ n: number } | { word: string } | null>;
  text(prompt: string, value: string): Promise<{ s: string } | null>;
  choice(prompt: string, words: readonly string[], value: string): Promise<{ word: string } | null>;
  objects(
    prompt: string,
    kinds: readonly string[],
    o: { min: number; max: number; words: readonly string[]; before: boolean },
  ): Promise<{ list: readonly Picked[] } | { word: string } | { nothing: true } | null>;
  /** One object clicked, and where on it. */
  pick(prompt: string, kinds: readonly string[], optional: boolean): Promise<Picked | { nothing: true } | null>;
  colour(value: string): Promise<{ s: string } | null>;
  tell(message: string): void;
}
/** The window's model as a plugin's document has it; without `edit` it can only be read. */
export interface RhinoDesk {
  name(): string;
  path(): string | null;
  units(): string;
  tolerance(): number;
  objects(): readonly Placed[];
  geometry(id: string): Value | null;
  layers(): readonly LayerLook[];
  layer(): string;
  cplane(): { readonly o: V3; readonly x: V3; readonly y: V3; readonly z: V3 };
  view(): (Eye & { readonly name: string }) | null;
  setView(v: Partial<Eye> & { readonly name?: string }): void;
  /** Where a point falls in the view, in pixels from its upper left, and how large the view is. */
  screenOf(p: V3): readonly [number, number] | null;
  viewSize(): readonly [number, number];
  setPlane(p: { readonly o: V3; readonly x: V3; readonly y: V3; readonly z: V3 }): void;
  views(): Readonly<Record<string, Eye>>;
  planes(): Readonly<Record<string, { readonly o: V3; readonly x: V3; readonly y: V3; readonly z: V3 }>>;
  blocks(): readonly BlockLook[];
  instance(id: string): { readonly block: string; readonly matrix: Matrix } | null;
  light(id: string): Light | null;
  materials(): readonly Material[];
  precision(): number;
  /** Modes of the window that are on or off: gridsnap, ortho, planar, osnap … */
  flag(name: string): boolean;
  setFlag(name: string, on: boolean): void;
  /** What a plugin's conduits draw over the model; none takes it away. */
  overlay(drawn: readonly Drawn[]): void;
  strings(): Readonly<Record<string, string>>;
  setString(key: string, value: string | null): void;
  redraw(): void;
  zoom(box?: { readonly lo: V3; readonly hi: V3 } | 'selected'): void;
  run(line: string): Promise<boolean>;
  readonly edit: Edits | null;
  readonly ask: Questions | null;
}

/* ----------------------------------------------------------- enumerations -- */

export const RESULT = makeEnum('Result', ['Success', 'Cancel', 'Nothing', 'Failure', 'UnknownCommand', 'CancelModelessDialog', 'ExitRhino'], [0, 1, 2, 3, 4, 5, 268435455]);
const GET = makeEnum('GetResult', [
  'NoResult',
  'Cancel',
  'Nothing',
  'Option',
  'Number',
  'Color',
  'Undo',
  'Miss',
  'Point',
  'Point2d',
  'Line2d',
  'Rectangle2d',
  'Object',
  'String',
  'CustomMessage',
  'Timeout',
  'Circle',
  'Plane',
  'Cylinder',
  'Sphere',
  'Angle',
  'Distance',
  'Direction',
  'Frame',
]);
const UNITS = rhinoEnums().find((h) => h.name === 'UnitSystem') as HostType;
const UNIT_NAMES = Object.keys(UNITS.own ?? {});
/** How many metres each is. */
const METRES: Readonly<Record<string, number>> = {
  Microns: 1e-6,
  Millimeters: 1e-3,
  Centimeters: 1e-2,
  Meters: 1,
  Kilometers: 1e3,
  Microinches: 2.54e-8,
  Mils: 2.54e-5,
  Inches: 0.0254,
  Feet: 0.3048,
  Miles: 1609.344,
  Angstroms: 1e-10,
  Nanometers: 1e-9,
  Decimeters: 0.1,
  Dekameters: 10,
  Hectometers: 100,
  Megameters: 1e6,
  Gigameters: 1e9,
  Yards: 0.9144,
  PrinterPoints: 0.0254 / 72,
  PrinterPicas: 0.0254 / 6,
  NauticalMiles: 1852,
  AstronomicalUnits: 149597870700,
  LightYears: 9.4607304725808e15,
  Parsecs: 3.08567758e16,
};
const own = (h: HostType, name: string): NetEnum => h.own?.[name] as NetEnum;
const unitOf = (name: string): NetEnum => own(UNITS, UNIT_NAMES.find((u) => u.toLowerCase() === name.toLowerCase().replace('metres', 'meters')) ?? 'Millimeters');
const MATERIAL_SOURCE = makeEnum('ObjectMaterialSource', ['MaterialFromLayer', 'MaterialFromObject', 'MaterialFromParent'], [0, 1, 3]);
const COLOUR_SOURCE = makeEnum('ObjectColorSource', ['ColorFromLayer', 'ColorFromObject', 'ColorFromMaterial', 'ColorFromParent']);

/* ---------------------------------------------------------------- objects -- */

export const NO_ID = '00000000-0000-0000-0000-000000000000';
export const COLOURS = (c: string | null): Color => {
  const n = Number.parseInt((c ?? '#000000').slice(1, 7), 16) || 0;
  return new Color(255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
};
export class Attributes extends Net {
  readonly $n = 'ObjectAttributes';
  Name: unknown = null;
  LayerIndex: unknown = -1;
  Visible: unknown = true;
  ObjectColor: unknown = new Color(255, 0, 0, 0);
  ColorSource: unknown = own(COLOUR_SOURCE, 'ColorFromLayer');
  PlotColor: unknown = new Color(255, 0, 0, 0);
  PlotColorSource: unknown = 0;
  PlotWeight: unknown = 0;
  PlotWeightSource: unknown = 0;
  LinetypeIndex: unknown = -1;
  LinetypeSource: unknown = 0;
  MaterialIndex: unknown = -1;
  MaterialSource: unknown = 0;
  WireDensity: unknown = 1;
  Mode: unknown = 0;
  Space: unknown = 0;
  ViewportId: unknown = NO_ID;
  DisplayOrder: unknown = 0;
  ObjectDecoration: unknown = 0;
  Url: unknown = '';
  ObjectId: string = NO_ID;
  $user: Record<string, string> = {};
  $group: string | null = null;
  constructor(private readonly doc: Document | null = null) {
    super();
  }
  static of(doc: Document, o: Placed): Attributes {
    const a = new Attributes(doc);
    a.Name = o.name || null;
    a.LayerIndex = doc.$layerIndex(o.layer);
    a.Visible = !o.hidden;
    a.ObjectId = o.id;
    a.Mode = o.locked ? 1 : o.hidden ? 1 : 0;
    a.$user = { ...o.user };
    a.$group = o.group;
    if (o.colour) {
      a.ObjectColor = COLOURS(o.colour);
      a.ColorSource = own(COLOUR_SOURCE, 'ColorFromObject');
    }
    if (o.material) {
      a.MaterialIndex = doc.$materialIndex(o.material);
      a.MaterialSource = own(MATERIAL_SOURCE, 'MaterialFromObject');
    }
    return a;
  }
  $look(doc: Document): Partial<ObjectLook> {
    const layer = doc.$desk.layers()[Number(this.LayerIndex)]?.name;
    const byObject = (this.ColorSource instanceof NetEnum ? this.ColorSource.value : Number(this.ColorSource)) === 1;
    const worn = (this.MaterialSource instanceof NetEnum ? this.MaterialSource.value : Number(this.MaterialSource)) === 1 ? doc.$material(Number(this.MaterialIndex)) : null;
    return {
      name: this.Name === null ? '' : text(this.Name),
      ...(layer ? { layer } : {}),
      hidden: this.Visible === false,
      colour: byObject ? (this.ObjectColor as Color).$text().slice(0, 7) : null,
      user: this.$user,
      group: this.$group,
      ...(worn ? { material: worn } : {}),
    };
  }
  Duplicate(): Attributes {
    const a = new Attributes(this.doc);
    Object.assign(a, this, { $user: { ...this.$user } });
    return a;
  }
  Dispose(): void {
    // Nothing is held.
  }
  SetUserString(k: unknown, v: unknown): boolean {
    if (v === null) delete this.$user[text(k)];
    else this.$user[text(k)] = text(v);
    return true;
  }
  GetUserString(k: unknown): string | null {
    return this.$user[text(k)] ?? null;
  }
  GetUserStrings(): Dict {
    const d = new Dict();
    for (const [k, v] of Object.entries(this.$user)) d.$set(k, v);
    return d;
  }
  DeleteUserString(k: unknown): boolean {
    const had = text(k) in this.$user;
    delete this.$user[text(k)];
    return had;
  }
  DeleteAllUserStrings(): void {
    this.$user = {};
  }
  get UserStringCount(): number {
    return Object.keys(this.$user).length;
  }
  get GroupCount(): number {
    return this.$group === null ? 0 : 1;
  }
  GetGroupList(): number[] | null {
    return this.$group === null || !this.doc ? null : [this.doc.Groups.$index(this.$group)];
  }
  AddToGroup(i: unknown): void {
    this.$group = this.doc?.Groups.$name(Number(i)) ?? null;
  }
  RemoveFromGroup(_i: unknown): void {
    this.$group = null;
  }
  RemoveFromAllGroups(): void {
    this.$group = null;
  }
  DrawColor(..._a: unknown[]): Color {
    return this.ObjectColor as Color;
  }
}
const TYPE_OF: Readonly<Record<string, string>> = {
  light: 'Light',
  point: 'Point',
  curve: 'Curve',
  surface: 'Surface',
  brep: 'Brep',
  mesh: 'Mesh',
  subd: 'SubD',
  cloud: 'PointSet',
  note: 'Annotation',
  instance: 'InstanceReference',
  clip: 'ClipPlane',
};
const CLASS_OF: Readonly<Record<string, string>> = {
  point: 'PointObject',
  curve: 'CurveObject',
  surface: 'BrepObject',
  brep: 'BrepObject',
  mesh: 'MeshObject',
  subd: 'SubDObject',
  cloud: 'PointCloudObject',
  note: 'AnnotationObjectBase',
  instance: 'InstanceObject',
  clip: 'ClippingPlaneObject',
  light: 'LightObject',
};
/** A block's number, for as long as it has its name. */
export const blockId = (name: string): string => `block:${name}`;
/** Geometry as Rhino has it in a document: a point is a thing of its own there. */
const shapeOf = (v: Value | null): unknown => {
  const x = v === null ? null : ofGraph(v);
  return x instanceof Point3d ? new PointObject(xyz(x)) : x;
};
export class DocObject extends Net {
  private attributes: Attributes | null = null;
  private shape: unknown;
  constructor(
    readonly Document: Document,
    readonly $o: Placed,
    /** The object types plugins compare with. */
    private readonly types: HostType | undefined,
  ) {
    super();
  }
  get $n(): string {
    return CLASS_OF[this.$o.kind] ?? 'RhinoObject';
  }
  override $eq(o: unknown): boolean {
    return o instanceof DocObject && o.$o.id === this.$o.id;
  }
  get Id(): string {
    return this.$o.id;
  }
  get Name(): string | null {
    return this.$o.name || null;
  }
  get Attributes(): Attributes {
    this.attributes ??= Attributes.of(this.Document, this.$o);
    return this.attributes;
  }
  set Attributes(a: Attributes) {
    this.attributes = a;
  }
  get ObjectType(): unknown {
    const g = this.$o.kind === 'note' ? this.Geometry : null;
    const own_ = g instanceof Net && (g.$n === 'TextDot' || g.$n === 'Hatch') ? g.$n : null;
    return this.types?.own?.[own_ ?? TYPE_OF[this.$o.kind] ?? 'None'] ?? null;
  }
  /** What it is, read anew. */
  protected read(): unknown {
    const { $desk } = this.Document;
    if (this.$o.kind === 'light') {
      const l = $desk.light(this.$o.id);
      return l ? NetLight.of(l, this.$o.name) : null;
    }
    if (this.$o.kind === 'instance') {
      const x = $desk.instance(this.$o.id);
      return x ? new InstanceReference(blockId(x.block), new Transform(x.matrix)) : null;
    }
    return shapeOf($desk.geometry(this.$o.id));
  }
  get Geometry(): unknown {
    this.shape ??= this.read();
    return this.shape ?? null;
  }
  DuplicateGeometry(): unknown {
    return this.read();
  }
  get CurveGeometry(): unknown {
    return this.Geometry;
  }
  DuplicateCurveGeometry(): unknown {
    return this.DuplicateGeometry();
  }
  get BrepGeometry(): unknown {
    return this.Geometry;
  }
  get MeshGeometry(): unknown {
    return this.Geometry;
  }
  get PointGeometry(): unknown {
    return this.Geometry;
  }
  get PointCloudGeometry(): unknown {
    return this.Geometry;
  }
  get IsValid(): boolean {
    return true;
  }
  get IsDeleted(): boolean {
    return !this.Document.$desk.objects().some((o) => o.id === this.$o.id);
  }
  get IsHidden(): boolean {
    return this.$o.hidden;
  }
  get IsLocked(): boolean {
    return this.$o.locked;
  }
  get IsNormal(): boolean {
    return !this.$o.hidden && !this.$o.locked;
  }
  get IsSolid(): boolean {
    return (this.Geometry as { IsSolid?: boolean }).IsSolid === true;
  }
  get IsReference(): boolean {
    return false;
  }
  get IsInstanceDefinitionGeometry(): boolean {
    return false;
  }
  get RuntimeSerialNumber(): number {
    return this.Document.$desk.objects().findIndex((o) => o.id === this.$o.id) + 1;
  }
  IsSelected(_sub?: unknown): number {
    return this.Document.$desk.objects().find((o) => o.id === this.$o.id)?.selected ? 1 : 0;
  }
  Select(on: unknown, ..._a: unknown[]): number {
    this.Document.$edit().select([this.$o.id], on !== false);
    return on === false ? 0 : 1;
  }
  Highlight(_on: unknown): boolean {
    return true;
  }
  IsSelectable(..._a: unknown[]): boolean {
    return this.IsNormal;
  }
  ShortDescription(many: unknown): string {
    const kind = (TYPE_OF[this.$o.kind] ?? 'object').toLowerCase();
    return many === true ? `${kind}s` : kind;
  }
  CommitChanges(): boolean {
    const { Document: d } = this;
    if (this.attributes) d.$edit().change(this.$o.id, this.attributes.$look(d));
    const { shape } = this;
    if (shape instanceof NetLight) d.$edit().light(shape.$light(), {}, this.$o.id);
    else if (shape !== undefined && shape !== null && !(shape instanceof InstanceReference)) now().later(() => d.$edit().replace(this.$o.id, toGraph(shape)));
    return true;
  }
  GetMeshes(_kind: unknown): unknown[] {
    const g = this.Geometry;
    return g instanceof Mesh ? [g] : [];
  }
  GetRenderMeshes(..._a: unknown[]): unknown[] {
    return this.GetMeshes(0);
  }
  CreateMeshes(..._a: unknown[]): number {
    return 0;
  }
  GetSubObjects(): unknown[] {
    return [];
  }
}
/** What a pick gives: the object, and where on it. */
export class ObjRef extends Net {
  readonly $n = 'ObjRef';
  readonly $o: DocObject | null;
  constructor(
    doc: Document | null,
    id: string,
    readonly at: V3 | null = null,
    /** The part of it that was picked, where one was. */
    readonly $part: { readonly kind: PartKind; readonly index: number } | null = null,
  ) {
    super();
    this.$o = doc?.$object(id) ?? null;
    this.ObjectId = id;
  }
  readonly ObjectId: string;
  get RuntimeSerialNumber(): number {
    return this.$o?.RuntimeSerialNumber ?? 0;
  }
  Object(): DocObject | null {
    return this.$o;
  }
  private whole(): unknown {
    return this.$o?.Geometry ?? null;
  }
  get GeometryComponentIndex(): ComponentIndex {
    return this.$part ? ComponentIndex.of(this.$part.kind, this.$part.index) : new ComponentIndex();
  }
  Geometry(): unknown {
    const g = this.whole();
    if (this.$part && g instanceof Brep) {
      if (this.$part.kind === 'BrepFace') return this.Face();
      if (this.$part.kind === 'BrepEdge') return this.Edge();
    }
    return g;
  }
  private as<X>(cls: abstract new (...a: never[]) => X): X | null {
    const g = this.whole();
    return g instanceof cls ? g : null;
  }
  Curve(): Curve | null {
    return (this.Edge() as Curve | null) ?? this.as(Curve as unknown as abstract new (...a: never[]) => Curve);
  }
  Surface(): Surface | null {
    return this.as(Surface as unknown as abstract new (...a: never[]) => Surface) ?? (this.Face() as Surface | null);
  }
  /** The face that was picked; the only one there is, or the one the pointer was on. */
  Face(): unknown {
    const b = this.Brep();
    if (!b) return null;
    const faces = each((b as unknown as { Faces: unknown }).Faces) as {
      ClosestPoint(p: unknown, u: Cell, v: Cell): boolean;
      PointAt(u: unknown, v: unknown): Point3d;
      IsPointOnFace(u: unknown, v: unknown): NetEnum;
    }[];
    if (this.$part) return this.$part.kind === 'BrepFace' ? (faces[this.$part.index] ?? null) : null;
    if (faces.length < 2 || !this.at) return faces[0] ?? null;
    const p = new Point3d(...this.at);
    const far = faces.map((f) => {
      const [u, v] = [{ v: 0 as unknown }, { v: 0 as unknown }];
      f.ClosestPoint(p, u, v);
      return f.PointAt(u.v, v.v).DistanceTo(p) + (f.IsPointOnFace(u.v, v.v).value === 0 ? 1e6 : 0);
    });
    return faces[far.indexOf(Math.min(...far))] ?? null;
  }
  Edge(): unknown {
    if (this.$part?.kind !== 'BrepEdge') return null;
    const b = this.Brep();
    return b ? (each((b as unknown as { Edges: unknown }).Edges)[this.$part.index] ?? null) : null;
  }
  Trim(): unknown {
    const e = this.Edge() as { TrimIndices(): unknown[]; Brep: { Trims: unknown } } | null;
    const i = e ? Number(e.TrimIndices()[0] ?? -1) : -1;
    return e && i >= 0 ? (each(e.Brep.Trims)[i] ?? null) : null;
  }
  Brep(): Brep | null {
    const g = this.whole();
    return g instanceof Brep ? g : g instanceof Surface ? ((g as unknown as { ToBrep(): Brep }).ToBrep() as Brep) : null;
  }
  Mesh(): Mesh | null {
    return this.as(Mesh as unknown as abstract new (...a: never[]) => Mesh);
  }
  SubD(): SubD | null {
    return this.as(SubD as unknown as abstract new (...a: never[]) => SubD);
  }
  Point(): PointObject | null {
    return this.as(PointObject as unknown as abstract new (...a: never[]) => PointObject);
  }
  PointCloud(): PointCloud | null {
    return this.as(PointCloud as unknown as abstract new (...a: never[]) => PointCloud);
  }
  Light(): unknown {
    return this.$o?.$o.kind === 'light' ? this.whole() : null;
  }
  Hatch(): unknown {
    return this.kindOf('Hatch');
  }
  TextDot(): unknown {
    return this.kindOf('TextDot');
  }
  TextEntity(): unknown {
    return this.kindOf('TextEntity');
  }
  ClippingPlaneSurface(): unknown {
    return null;
  }
  private kindOf(name: string): unknown {
    const g = this.whole();
    return g instanceof Net && g.$n === name ? g : null;
  }
  SelectionPoint(): Point3d {
    return this.at ? new Point3d(...this.at) : new Point3d(-1.23432101234321e308, -1.23432101234321e308, -1.23432101234321e308);
  }
  SelectionMethod(): number {
    return this.at ? 1 : 0;
  }
  SelectionView(): unknown {
    return this.$o?.Document.Views.ActiveView ?? null;
  }
  SetSelectionComponent(_c: unknown): void {
    // It is the one it is.
  }
  CurveParameter(out: Cell): Curve | null {
    const c = this.Curve();
    if (!c) return null;
    const t = { v: 0 as unknown };
    if (this.at) (c as unknown as { ClosestPoint(p: unknown, t: Cell): boolean }).ClosestPoint(new Point3d(...this.at), t);
    out.v = t.v;
    return c;
  }
  SurfaceParameter(u: Cell, v: Cell): Surface | null {
    const s = this.Surface();
    if (s && this.at) (s as unknown as { ClosestPoint(p: unknown, u: Cell, v: Cell): boolean }).ClosestPoint(new Point3d(...this.at), u, v);
    return s;
  }
  Dispose(): void {
    // Nothing is held.
  }
}

/* ---------------------------------------------------------------- tables -- */

export const idOf = (x: unknown): string => (x instanceof ObjRef ? x.ObjectId : x instanceof DocObject ? x.$o.id : text(x));
const looks = (d: Document, a: readonly unknown[]): Partial<ObjectLook> => a.find((x): x is Attributes => x instanceof Attributes)?.$look(d) ?? {};
export class ObjectTable extends Net {
  readonly $n = 'ObjectTable';
  constructor(private readonly doc: Document) {
    super();
  }
  get Document(): Document {
    return this.doc;
  }
  get Count(): number {
    return this.doc.$desk.objects().length;
  }
  $each(): unknown[] {
    // What is hidden is not gone through unless it is asked for.
    return this.doc.$desk
      .objects()
      .filter((o) => !o.hidden)
      .map((o) => this.doc.$wrap(o));
  }
  private add(v: unknown, a: readonly unknown[]): string {
    if (v === null || v === undefined) return NO_ID;
    const look = looks(this.doc, a);
    if (v instanceof NetLight) return this.doc.$edit().light(v.$light(), look);
    if (v instanceof InstanceReference) return this.doc.$edit().instance(text(v.ParentIdefId).replace(/^block:/, ''), (v.Xform as Transform).m as unknown as Matrix, look);
    const note = notes.from(v);
    if (note) return this.place({ t: 'note', n: note }, look);
    const user = v instanceof Shape && v.$user ? { user: { ...v.$user, ...look.user } } : {};
    return this.place(toGraph(v), { ...look, ...user });
  }
  private place(v: Value, look: Partial<ObjectLook>): string {
    const edit = this.doc.$edit();
    return now().later(() => edit.add(v, look))[0] ?? NO_ID;
  }
  Add(v: unknown, ...a: unknown[]): string {
    return this.add(v, a);
  }
  AddPoint(...a: unknown[]): string {
    return typeof a[0] === 'number' ? this.add(new Point3d(...(a.slice(0, 3) as [number, number, number])), a) : this.add(new Point3d(...xyz(a[0])), a);
  }
  AddPoints(l: unknown, ...a: unknown[]): List {
    return new List(each(l).map((p) => this.AddPoint(p, ...a)));
  }
  AddLine(...a: unknown[]): string {
    return this.add(a[0] instanceof Line ? a[0] : new Line(xyz(a[0]) as never, xyz(a[1]) as never), a);
  }
  AddPolyline(l: unknown, ...a: unknown[]): string {
    return this.add(l instanceof Polyline ? l : new Polyline(each(l).map(xyz)), a);
  }
  AddPointCloud(l: unknown, ...a: unknown[]): string {
    return this.add(l instanceof PointCloud ? l : new PointCloud(each(l).map((p) => xyz(p) as never)), a);
  }
  AddText(...a: unknown[]): string {
    // Its words, the plane it is on, how high, the typeface, bold, slanted.
    const [s, plane, height] = a;
    if (typeof s !== 'string') return this.add(s, a);
    const p = planeOf(plane);
    const at = xyz(p.Origin);
    return this.place({ t: 'note', n: { type: 'text', at, text: s, height: Number(height ?? 1), plane: { o: at, x: xyz(p.XAxis), y: xyz(p.YAxis), z: xyz(p.ZAxis) } } }, looks(this.doc, a));
  }
  AddTextDot(s: unknown, p: unknown, ...a: unknown[]): string {
    if (s instanceof TextDot) return this.add(s, [p, ...a]);
    return this.place({ t: 'note', n: { type: 'dot', text: text(s), at: xyz(p) } }, looks(this.doc, a));
  }
  AddExtrusion(v: unknown, ...a: unknown[]): string {
    return this.add(v, a);
  }
  Delete(x: unknown, ..._a: unknown[]): boolean | number {
    const list = canEach(x) && typeof x !== 'string' ? each(x) : [x];
    const have = new Set(this.doc.$desk.objects().map((o) => o.id));
    const ids = list.map(idOf).filter((i) => have.has(i));
    if (ids.length) this.doc.$edit().remove(ids);
    return canEach(x) && typeof x !== 'string' ? ids.length : ids.length > 0;
  }
  Find(id: unknown): DocObject | null {
    return this.doc.$object(idOf(id));
  }
  FindId(id: unknown): DocObject | null {
    return this.Find(id);
  }
  private where(f: (o: Placed) => boolean): DocObject[] {
    return this.doc.$desk
      .objects()
      .filter(f)
      .map((o) => this.doc.$wrap(o));
  }
  FindByLayer(l: unknown): DocObject[] {
    const name = l instanceof Layer ? l.FullPath : text(l);
    return this.where((o) => o.layer === name || o.layer.split('::').pop() === name);
  }
  FindByGroup(i: unknown): DocObject[] {
    const name = this.doc.Groups.$name(Number(i));
    return this.where((o) => o.group !== null && o.group === name);
  }
  FindByUserString(k: unknown, v: unknown, ..._a: unknown[]): DocObject[] {
    const like = (s: string, p: string) =>
      new RegExp(
        `^${p
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replaceAll('*', '.*')
          .replaceAll('?', '.')}$`,
        'i',
      ).test(s);
    return this.where((o) => Object.entries(o.user).some(([a, b]) => like(a, text(k)) && like(b, text(v))));
  }
  FindByObjectType(t: unknown): DocObject[] {
    const n = t instanceof NetEnum ? t.value : Number(t);
    return this.GetObjectList(n) as DocObject[];
  }
  GetObjectList(how: unknown): unknown[] {
    if (how instanceof ObjectFilter) return how.$of(this.doc);
    if (typeof how === 'number' || how instanceof NetEnum) {
      const n = (how instanceof NetEnum ? how.value : how) >>> 0;
      return (this.$each() as DocObject[]).filter((o) => ((o.ObjectType as NetEnum | null)?.value ?? 0) & n || (n & 16 && o.$o.kind === 'surface'));
    }
    return this.$each();
  }
  GetSelectedObjects(..._a: unknown[]): unknown[] {
    return this.where((o) => o.selected);
  }
  GetSelectedObjectTypes(..._a: unknown[]): unknown[] {
    return this.where((o) => o.selected).map((o) => o.ObjectType);
  }
  ObjectCount(_f: unknown): number {
    return this.Count;
  }
  MostRecentObject(): DocObject | null {
    const o = this.doc.$desk.objects().at(-1);
    return o ? this.doc.$wrap(o) : null;
  }
  Select(x: unknown, on: unknown = true, ..._a: unknown[]): boolean | number {
    const list = canEach(x) && typeof x !== 'string' ? each(x) : [x];
    this.doc.$edit().select(list.map(idOf), on !== false);
    return canEach(x) && typeof x !== 'string' ? list.length : true;
  }
  UnselectAll(..._a: unknown[]): number {
    const ids = this.doc.$desk
      .objects()
      .filter((o) => o.selected)
      .map((o) => o.id);
    if (ids.length) this.doc.$edit().select(ids, false);
    return ids.length;
  }
  Replace(x: unknown, v: unknown, ..._a: unknown[]): boolean {
    const id = idOf(x);
    if (!this.doc.$object(id)) return false;
    const [edit, value] = [this.doc.$edit(), toGraph(v instanceof Point3d ? new Point3d(...xyz(v)) : v)];
    return now().later(() => edit.replace(id, value));
  }
  Transform(x: unknown, m: unknown, remove: unknown): string {
    const o = this.doc.$object(idOf(x));
    if (!o) return NO_ID;
    const g = o.DuplicateGeometry() as Shape;
    g.Transform(m);
    if (remove === true) {
      this.Replace(x, g);
      return o.Id;
    }
    return this.add(g, [o.Attributes]);
  }
  Duplicate(x: unknown): string {
    const o = this.doc.$object(idOf(x));
    return o ? this.add(o.DuplicateGeometry(), [o.Attributes]) : NO_ID;
  }
  ModifyAttributes(x: unknown, a: unknown, ..._a: unknown[]): boolean {
    const id = idOf(x);
    if (!this.doc.$object(id)) return false;
    this.doc.$edit().change(id, (a as Attributes).$look(this.doc));
    return true;
  }
  private look(x: unknown, l: Partial<ObjectLook>): boolean {
    const id = idOf(x);
    if (!this.doc.$object(id)) return false;
    this.doc.$edit().change(id, l);
    return true;
  }
  Hide(x: unknown, ..._a: unknown[]): boolean {
    return this.look(x, { hidden: true });
  }
  Show(x: unknown, ..._a: unknown[]): boolean {
    return this.look(x, { hidden: false });
  }
  Lock(x: unknown, ..._a: unknown[]): boolean {
    return this.look(x, { locked: true });
  }
  Unlock(x: unknown, ..._a: unknown[]): boolean {
    return this.look(x, { locked: false });
  }
  FlashObjects(..._a: unknown[]): void {
    // Nothing flashes here.
  }
}
for (const k of [
  'Curve',
  'Circle',
  'Arc',
  'Ellipse',
  'Rectangle',
  'Surface',
  'Brep',
  'Mesh',
  'SubD',
  'Sphere',
  'Box',
  'Hatch',
  'Cylinder',
  'Cone',
  'Torus',
  'Leader',
  'LinearDimension',
  'RadialDimension',
  'AngularDimension',
])
  (ObjectTable.prototype as unknown as Record<string, Fn>)[`Add${k}`] = function (this: ObjectTable, v: unknown, ...a: unknown[]): string {
    return this.Add(v, ...a);
  };
/** Which objects are wanted (ObjectEnumeratorSettings). */
export class ObjectFilter extends Net {
  readonly $n = 'ObjectEnumeratorSettings';
  NormalObjects: unknown = true;
  LockedObjects: unknown = true;
  HiddenObjects: unknown = false;
  DeletedObjects: unknown = false;
  ActiveObjects: unknown = true;
  ReferenceObjects: unknown = false;
  IncludeLights: unknown = false;
  IncludeGrips: unknown = false;
  IdefObjects: unknown = false;
  VisibleFilter: unknown = false;
  SelectedObjectsFilter: unknown = false;
  ObjectTypeFilter: unknown = 0;
  LayerIndexFilter: unknown = -1;
  NameFilter: unknown = null;
  ClassTypeFilter: unknown = null;
  $of(doc: Document): DocObject[] {
    const kinds = this.ObjectTypeFilter instanceof NetEnum ? this.ObjectTypeFilter.value : Number(this.ObjectTypeFilter);
    const layer = Number(this.LayerIndexFilter) >= 0 ? doc.$desk.layers()[Number(this.LayerIndexFilter)]?.name : undefined;
    return doc.$desk
      .objects()
      .filter((o) => (this.NormalObjects === true || o.locked || o.hidden) && (this.LockedObjects === true || !o.locked) && (this.HiddenObjects === true || !o.hidden))
      .filter((o) => this.SelectedObjectsFilter !== true || o.selected)
      .filter((o) => layer === undefined || o.layer === layer)
      .filter((o) => this.NameFilter === null || o.name.toLowerCase() === text(this.NameFilter).toLowerCase())
      .map((o) => doc.$wrap(o))
      .filter((o) => !kinds || ((o.ObjectType as NetEnum | null)?.value ?? 0) & kinds || (kinds & 16 && o.$o.kind === 'surface'));
  }
}
export class Layer extends Net {
  readonly $n = 'Layer';
  Color: unknown;
  IsVisible: unknown;
  IsLocked: unknown;
  Name: unknown;
  ParentLayerId: unknown = NO_ID;
  PlotColor: unknown = new Color(255, 0, 0, 0);
  PlotWeight: unknown = 0;
  LinetypeIndex: unknown = -1;
  RenderMaterialIndex: unknown = -1;
  IsExpanded: unknown = true;
  IgesLevel: unknown = -1;
  private readonly was: string;
  constructor(
    private readonly doc: Document | null = null,
    look: LayerLook | null = null,
    readonly Index = -1,
  ) {
    super();
    this.was = look?.name ?? '';
    this.Name = this.was.split('::').pop() ?? '';
    this.Color = COLOURS(look?.colour ?? null);
    this.IsVisible = !look?.hidden;
    this.IsLocked = look?.locked ?? false;
    const parent = this.was.split('::').slice(0, -1).join('::');
    if (parent) this.ParentLayerId = `layer:${parent}`;
  }
  get LayerIndex(): number {
    return this.Index;
  }
  get Id(): string {
    return this.was ? `layer:${this.was}` : NO_ID;
  }
  get FullPath(): string {
    const parent = text(this.ParentLayerId).replace(/^layer:/, '');
    return parent && parent !== NO_ID ? `${parent}::${text(this.Name)}` : text(this.Name);
  }
  get IsDeleted(): boolean {
    return false;
  }
  get IsReference(): boolean {
    return false;
  }
  get IsValid(): boolean {
    return true;
  }
  get HasIndex(): boolean {
    return this.Index >= 0;
  }
  $look(): Partial<LayerLook> {
    return { colour: (this.Color as Color).$text().slice(0, 7), hidden: this.IsVisible === false, locked: this.IsLocked === true };
  }
  CommitChanges(): boolean {
    if (!this.doc) return false;
    const e = this.doc.$edit();
    const name = this.FullPath;
    if (this.was && name !== this.was) e.renameLayer(this.was, name);
    e.layer(name, this.$look());
    return true;
  }
  SetPersistentVisibility(_v: unknown): void {
    // There is one way for a layer to be seen here.
  }
  SetPersistentLocking(_v: unknown): void {
    // There is one way for a layer to be locked here.
  }
  GetChildren(): unknown[] {
    return (this.doc?.$desk.layers() ?? []).flatMap((l, i) => (l.name.startsWith(`${this.was}::`) && !l.name.slice(this.was.length + 2).includes('::') ? [new Layer(this.doc, l, i)] : []));
  }
  override ToString(): string {
    return this.FullPath;
  }
}
export class LayerTable extends Net {
  readonly $n = 'LayerTable';
  constructor(private readonly doc: Document) {
    super();
  }
  $each(): unknown[] {
    return this.doc.$desk.layers().map((l, i) => new Layer(this.doc, l, i));
  }
  get Count(): number {
    return this.doc.$desk.layers().length;
  }
  get ActiveCount(): number {
    return this.Count;
  }
  $get(i: unknown): Layer {
    const l = this.doc.$desk.layers()[Number(i)];
    return l ? new Layer(this.doc, l, Number(i)) : (fail('IndexOutOfRangeException', `There is no layer ${text(i)}.`) as never);
  }
  get CurrentLayerIndex(): number {
    return this.doc.$layerIndex(this.doc.$desk.layer());
  }
  get CurrentLayer(): Layer {
    return this.$get(Math.max(0, this.CurrentLayerIndex));
  }
  SetCurrentLayerIndex(i: unknown, _q?: unknown): boolean {
    const l = this.doc.$desk.layers()[Number(i)];
    if (!l) return false;
    this.doc.$edit().current(l.name);
    return true;
  }
  Find(name: unknown, ...a: unknown[]): number {
    const s = text(name);
    if (s.startsWith('layer:')) return this.doc.$layerIndex(s.slice(6));
    const i = this.doc.$desk.layers().findIndex((l) => l.name.toLowerCase() === s.toLowerCase() || l.name.split('::').pop()?.toLowerCase() === s.toLowerCase());
    return i < 0 ? (a.find((x): x is number => typeof x === 'number') ?? -1) : i;
  }
  FindName(name: unknown, ..._a: unknown[]): Layer | null {
    const i = this.Find(name);
    return i < 0 ? null : this.$get(i);
  }
  FindIndex(i: unknown): Layer | null {
    return this.doc.$desk.layers()[Number(i)] ? this.$get(i) : null;
  }
  FindId(id: unknown): Layer | null {
    return this.FindName(id);
  }
  FindByFullPath(path: unknown, ...a: unknown[]): number {
    const i = this.doc.$layerIndex(text(path));
    return i < 0 ? (a.find((x): x is number => typeof x === 'number') ?? -1) : i;
  }
  Add(l?: unknown, colour?: unknown): number {
    const e = this.doc.$edit();
    if (l === undefined) {
      const name = this.GetUnusedLayerName(false);
      e.layer(name, {});
      return this.doc.$layerIndex(name);
    }
    const name = l instanceof Layer ? l.FullPath : text(l);
    if (!name || this.doc.$layerIndex(name) >= 0) return -1;
    e.layer(name, l instanceof Layer ? l.$look() : { colour: (colour as Color).$text().slice(0, 7) });
    return this.doc.$layerIndex(name);
  }
  AddPath(path: unknown, colour?: unknown): number {
    const parts = text(path).split('::');
    for (let i = 1; i <= parts.length; i++) {
      const name = parts.slice(0, i).join('::');
      if (this.doc.$layerIndex(name) < 0) this.doc.$edit().layer(name, colour instanceof Color ? { colour: colour.$text().slice(0, 7) } : {});
    }
    return this.doc.$layerIndex(text(path));
  }
  Modify(l: unknown, i: unknown, _q?: unknown): boolean {
    const was = this.doc.$desk.layers()[typeof i === 'number' ? i : this.Find(i)];
    if (!was) return false;
    const k = l as Layer;
    if (k.FullPath && k.FullPath !== was.name) this.doc.$edit().renameLayer(was.name, k.FullPath);
    this.doc.$edit().layer(k.FullPath || was.name, k.$look());
    return true;
  }
  Delete(l: unknown, _q?: unknown): boolean {
    const name = l instanceof Layer ? l.FullPath : (this.doc.$desk.layers()[typeof l === 'number' ? l : this.Find(l)]?.name ?? '');
    return name !== '' && this.doc.$edit().removeLayer(name);
  }
  Purge(l: unknown, _q?: unknown): boolean {
    return this.Delete(l);
  }
  GetUnusedLayerName(_a?: unknown): string {
    for (let i = 1; ; i++) {
      const name = `Layer ${String(i).padStart(2, '0')}`;
      if (this.doc.$layerIndex(name) < 0) return name;
    }
  }
  GetSelected(_out: unknown): boolean {
    return false;
  }
  Undelete(_i: unknown): boolean {
    return false;
  }
}
export class GroupTable extends Net {
  readonly $n = 'GroupTable';
  /** Groups that were made and have nothing in them yet. */
  private readonly made: string[] = [];
  constructor(private readonly doc: Document) {
    super();
  }
  private names(): string[] {
    return [...new Set([...this.doc.$desk.objects().flatMap((o) => (o.group === null ? [] : [o.group])), ...this.made])];
  }
  $index(name: string): number {
    return this.names().indexOf(name);
  }
  $name(i: number): string | null {
    return this.names()[i] ?? null;
  }
  get Count(): number {
    return this.names().length;
  }
  Add(...a: unknown[]): number {
    let k = this.names().length + 1;
    while (this.names().includes(`Group${String(k).padStart(2, '0')}`)) k++;
    const name = typeof a[0] === 'string' ? a[0] : `Group${String(k).padStart(2, '0')}`;
    this.made.push(name);
    const ids = a.find((x) => canEach(x) && typeof x !== 'string');
    if (ids) for (const id of each(ids)) this.doc.$edit().change(idOf(id), { group: name });
    return this.$index(name);
  }
  AddToGroup(i: unknown, ids: unknown): boolean {
    const name = this.$name(Number(i));
    if (name === null) return false;
    for (const id of canEach(ids) && typeof ids !== 'string' ? each(ids) : [ids]) this.doc.$edit().change(idOf(id), { group: name });
    return true;
  }
  GroupMembers(i: unknown): unknown[] {
    return this.doc.Objects.FindByGroup(i);
  }
  GroupObjectCount(i: unknown): number {
    return this.GroupMembers(i).length;
  }
  GroupName(i: unknown): string | null {
    return this.$name(Number(i));
  }
  GroupNames(_d?: unknown): string[] {
    return this.names();
  }
  Find(name: unknown, ..._a: unknown[]): number {
    return this.$index(text(name));
  }
  Delete(i: unknown): boolean {
    for (const o of this.doc.Objects.FindByGroup(i)) this.doc.$edit().change(o.Id, { group: null });
    return true;
  }
}
const SIDES = ['Top', 'Bottom', 'Left', 'Right', 'Front', 'Back', 'Perspective'];
/** A view: where it is looked from. */
export class Viewport extends Net {
  readonly $n = 'RhinoViewport';
  constructor(private readonly doc: Document) {
    super();
  }
  private get v(): Eye & { readonly name: string } {
    return this.doc.$desk.view() ?? { eye: [0, 0, 100], target: [0, 0, 0], up: [0, 1, 0], parallel: false, lens: 50, name: 'Perspective' };
  }
  get Name(): string {
    return this.v.name;
  }
  set Name(s: unknown) {
    this.doc.$desk.setView({ name: text(s) });
  }
  get CameraLocation(): Point3d {
    return new Point3d(...this.v.eye);
  }
  get CameraTarget(): Point3d {
    return new Point3d(...this.v.target);
  }
  get CameraDirection(): Vector3d {
    const [a, b] = [this.v.eye, this.v.target];
    return new Vector3d(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  get CameraUp(): Vector3d {
    return this.CameraY;
  }
  set CameraUp(v: unknown) {
    this.doc.$desk.setView({ up: xyz(v) });
  }
  /** To the right, up and back towards the eye, each of length one. */
  private get frame(): readonly [V3, V3, V3] {
    const { eye, target, up } = this.v;
    const z = unit(sub([...eye], [...target]));
    const x = unit(cross([...up], z));
    return [x, cross(z, x), z];
  }
  get CameraX(): Vector3d {
    return new Vector3d(...this.frame[0]);
  }
  get CameraY(): Vector3d {
    return new Vector3d(...this.frame[1]);
  }
  get CameraZ(): Vector3d {
    return new Vector3d(...this.frame[2]);
  }
  get Camera35mmLensLength(): number {
    return this.v.lens;
  }
  set Camera35mmLensLength(n: unknown) {
    this.doc.$desk.setView({ lens: Number(n) });
  }
  private move(eye: V3, target: V3): void {
    this.doc.$desk.setView({ eye, target });
  }
  SetCameraLocation(p: unknown, together?: unknown): void {
    const [e, t, q] = [this.v.eye, this.v.target, xyz(p)];
    this.move(q, together === true ? add(q, sub([...t], [...e])) : t);
  }
  SetCameraTarget(p: unknown, together?: unknown): void {
    const [e, t, q] = [this.v.eye, this.v.target, xyz(p)];
    this.move(together === true ? add(q, sub([...e], [...t])) : e, q);
  }
  SetCameraLocations(target: unknown, eye: unknown): void {
    this.move(xyz(eye), xyz(target));
  }
  SetCameraDirection(d: unknown, _target?: unknown): void {
    this.move(this.v.eye, add([...this.v.eye], xyz(d)));
  }
  ChangeToParallelProjection(_s?: unknown): boolean {
    this.doc.$desk.setView({ parallel: true });
    return true;
  }
  ChangeToPerspectiveProjection(..._a: unknown[]): boolean {
    this.doc.$desk.setView({ parallel: false });
    return true;
  }
  SetProjection(which: unknown, name: unknown, _plane?: unknown): boolean {
    const side = text(which);
    if (!SIDES.includes(side)) return false;
    now().later(() => this.doc.$desk.run(`View ${side}`));
    if (name) this.doc.$desk.setView({ name: text(name) });
    return true;
  }
  SetConstructionPlane(p: unknown): void {
    const q = p instanceof Plane ? p : ((p as { Plane?: Plane }).Plane as Plane);
    this.doc.$desk.setPlane({ o: q.o, x: q.x, y: q.y, z: q.z });
  }
  PushConstructionPlane(p: unknown): void {
    this.SetConstructionPlane(p);
  }
  get Size(): Spot {
    return new Spot('Size', 0, 0, ...this.doc.$desk.viewSize());
  }
  get Bounds(): Spot {
    return new Spot('Rectangle', 0, 0, ...this.doc.$desk.viewSize());
  }
  WorldToClient(p: unknown): Point2d {
    const q = this.doc.$desk.screenOf(xyz(p)) ?? [0, 0];
    return new Point2d(q[0], q[1]);
  }
  get IsPlanView(): boolean {
    return Math.abs(this.frame[2][2]) > 1 - 1e-9;
  }
  IsVisible(..._a: unknown[]): boolean {
    return true;
  }
  PushViewProjection(): void {
    // Going back is the window's own.
  }
  PopViewProjection(): boolean {
    now().later(() => this.doc.$desk.run('UndoView'));
    return true;
  }
  ConstructionPlane(): Plane {
    return this.doc.$plane();
  }
  GetConstructionPlane(): Net {
    return Object.assign(new Hollow('ConstructionPlane'), { Plane: this.doc.$plane() });
  }
  get IsParallelProjection(): boolean {
    return this.v.parallel;
  }
  get IsPerspectiveProjection(): boolean {
    return !this.IsParallelProjection;
  }
  ZoomExtents(): boolean {
    this.doc.$desk.zoom();
    return true;
  }
  ZoomExtentsSelected(): boolean {
    this.doc.$desk.zoom('selected');
    return true;
  }
  ZoomBoundingBox(b: unknown): boolean {
    const x = b as { lo?: V3; hi?: V3 };
    if (x.lo && x.hi) this.doc.$desk.zoom({ lo: x.lo, hi: x.hi });
    return true;
  }
  get Id(): string {
    return `view:${this.v.name}`;
  }
}
export class View extends Net {
  readonly $n = 'RhinoView';
  readonly ActiveViewport: Viewport;
  constructor(private readonly doc: Document) {
    super();
    this.ActiveViewport = new Viewport(doc);
  }
  get MainViewport(): Viewport {
    return this.ActiveViewport;
  }
  get Document(): Document {
    return this.doc;
  }
  get RuntimeSerialNumber(): number {
    return 1;
  }
  get ActiveViewportID(): string {
    return this.ActiveViewport.Id;
  }
  get Size(): Spot {
    return this.ActiveViewport.Size;
  }
  get Bounds(): Spot {
    return this.ActiveViewport.Bounds;
  }
  get ClientRectangle(): Spot {
    return this.ActiveViewport.Bounds;
  }
  get ScreenRectangle(): Spot {
    return this.ActiveViewport.Bounds;
  }
  Redraw(): void {
    this.doc.$desk.redraw();
  }
  Maximized: unknown = false;
  TitleVisible: unknown = true;
  Floating: unknown = false;
  EnableDrawing: unknown = true;
  Close(): boolean {
    return false;
  }
}
export class ViewTable extends Net {
  readonly $n = 'ViewTable';
  private readonly one: View;
  constructor(private readonly doc: Document) {
    super();
    this.one = new View(doc);
  }
  get ActiveView(): View {
    return this.one;
  }
  $each(): unknown[] {
    return [this.one];
  }
  GetViewList(..._a: unknown[]): unknown[] {
    return [this.one];
  }
  Find(..._a: unknown[]): View | null {
    return this.one;
  }
  Redraw(): void {
    this.doc.$desk.redraw();
  }
  EnableRedraw(..._a: unknown[]): void {
    // It is drawn when it has something to show.
  }
  RedrawEnabled: unknown = true;
  GetStandardRhinoViews(): unknown[] {
    return [this.one];
  }
  GetPageViews(): unknown[] {
    return [];
  }
  $get(i: unknown): View {
    return Number(i) === 0 ? this.one : (fail('ArgumentOutOfRangeException', 'There is one view.') as never);
  }
  get Count(): number {
    return 1;
  }
  set ActiveView(_v: unknown) {
    // There is only the one worked in.
  }
}
/** Words kept with the model. */
export class StringTable extends Net {
  readonly $n = 'StringTable';
  constructor(private readonly doc: Document) {
    super();
  }
  private key = (a: readonly unknown[]): string => a.map((x) => text(x)).join('\\');
  get Count(): number {
    return Object.keys(this.doc.$desk.strings()).length;
  }
  GetValue(...a: unknown[]): string | null {
    if (typeof a[0] === 'number') return Object.values(this.doc.$desk.strings())[a[0]] ?? null;
    return this.doc.$desk.strings()[this.key(a)] ?? null;
  }
  GetKey(i: unknown): string | null {
    return Object.keys(this.doc.$desk.strings())[Number(i)] ?? null;
  }
  SetString(...a: unknown[]): string | null {
    const k = this.key(a.slice(0, -1));
    const was = this.doc.$desk.strings()[k] ?? null;
    const v = a.at(-1);
    this.doc.$desk.setString(k, v === null ? null : text(v));
    return was;
  }
  Delete(...a: unknown[]): void {
    this.doc.$desk.setString(this.key(a), null);
  }
}

/** The model as a plugin's document. */
export class Document extends Net {
  readonly $n = 'RhinoDoc';
  readonly Objects: ObjectTable;
  readonly Layers: LayerTable;
  readonly Groups: GroupTable;
  readonly Views: ViewTable;
  readonly Strings: StringTable;
  constructor(
    readonly $desk: RhinoDesk,
    readonly types: HostType | undefined,
  ) {
    super();
    this.Objects = new ObjectTable(this);
    this.Layers = new LayerTable(this);
    this.Groups = new GroupTable(this);
    this.Views = new ViewTable(this);
    this.Strings = new StringTable(this);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Document;
  }
  $edit(): Edits {
    return this.$desk.edit ?? (fail('NotSupportedException', 'A component cannot change the model here: bake what it gives.') as never);
  }
  $wrap(o: Placed): DocObject {
    return new DocObject(this, o, this.types);
  }
  $object(id: string): DocObject | null {
    const o = this.$desk.objects().find((x) => x.id === id);
    return o ? this.$wrap(o) : null;
  }
  $layerIndex(name: string): number {
    return this.$desk.layers().findIndex((l) => l.name === name);
  }
  /** The materials plugins count by: those kept by name, and those only one object has, found as they are asked for. */
  private readonly worn: Material[] = [];
  $materials(): readonly Material[] {
    const kept = this.$desk.materials();
    for (const m of kept) if (!this.worn.some((x) => x.name === m.name)) this.worn.push(m);
    return this.worn;
  }
  $material(i: number): Material | null {
    return this.$materials()[i] ?? null;
  }
  $materialIndex(m: Material): number {
    const [all, key] = [this.$materials(), JSON.stringify(m)];
    const i = all.findIndex((x) => (m.name ? x.name === m.name : JSON.stringify(x) === key));
    return i >= 0 ? i : this.worn.push(m) - 1;
  }
  $setMaterial(i: number, m: Material): void {
    this.worn[i] = m;
    this.$edit().material(m);
  }
  /** A value of the model's as the thing Rhino has for it. */
  $shape(v: Value): unknown {
    return shapeOf(v);
  }
  /** How finely shapes are made into meshes; Rhino's plain way unless a plugin has set it. */
  $finely: MeshingParameters | null = null;
  $meshing(): MeshingParameters {
    return this.$finely ?? settings([]);
  }
  $plane(): Plane {
    const p = this.$desk.cplane();
    return new Plane({ o: [...p.o], x: [...p.x], y: [...p.y], z: [...p.z] } as never);
  }
  get Name(): string {
    return this.$desk.name();
  }
  get Path(): string | null {
    return this.$desk.path();
  }
  get ModelAbsoluteTolerance(): number {
    return this.$desk.tolerance();
  }
  set ModelAbsoluteTolerance(v: unknown) {
    this.$edit().tolerance(Number(v));
  }
  get ModelRelativeTolerance(): number {
    return 0.01;
  }
  get ModelAngleToleranceRadians(): number {
    return Math.PI / 180;
  }
  get ModelAngleToleranceDegrees(): number {
    return 1;
  }
  get PageAbsoluteTolerance(): number {
    return this.$desk.tolerance();
  }
  get ModelUnitSystem(): unknown {
    return unitOf(this.$desk.units());
  }
  set ModelUnitSystem(v: unknown) {
    this.$edit().units(text(v));
  }
  get ModelDistanceDisplayPrecision(): number {
    return this.$desk.precision();
  }
  set ModelDistanceDisplayPrecision(n: unknown) {
    this.$edit().precision(Number(n));
  }
  CreateDefaultAttributes(): Attributes {
    const a = new Attributes(this);
    a.LayerIndex = this.$layerIndex(this.$desk.layer());
    return a;
  }
  get PageUnitSystem(): unknown {
    return own(UNITS, 'Millimeters');
  }
  AdjustModelUnitSystem(v: unknown, _scale: unknown): void {
    this.$edit().units(text(v));
  }
  GetUnitSystemName(..._a: unknown[]): string {
    return text(this.ModelUnitSystem).toLowerCase();
  }
  get RuntimeSerialNumber(): number {
    return 1;
  }
  get DocumentId(): number {
    return 1;
  }
  Modified: unknown = true;
  UndoRecordingEnabled: unknown = true;
  BeginUndoRecord(_s: unknown): number {
    return 1;
  }
  EndUndoRecord(_n: unknown): boolean {
    return true;
  }
  ClearUndoRecords(..._a: unknown[]): void {
    // The steps are the person's own.
  }
  get IsHeadless(): boolean {
    return false;
  }
  get IsAvailable(): boolean {
    return true;
  }
}

/* ------------------------------------------------------------- questions -- */

/** Settings a plugin keeps: plain values under names, and more of the same under others. */
export interface Bag {
  values: Record<string, unknown>;
  children: Record<string, Bag>;
}
/** The document commands run on now, and whether a question of theirs was called off. */
export class Stage {
  doc: Document | null = null;
  /** Each plugin's own PlugIn object, by the name of its file. */
  readonly plugins = new Map<string, unknown>();
  /** What plugins want kept from one day to the next, by the names of their files; and who is to be told when it changes. */
  readonly kept = new Map<string, Bag>();
  changed: ((plugin: string) => void) | null = null;
  /** Conduits that are switched on: they draw over the model. */
  readonly conduits = new Set<{ $drawn(): readonly Drawn[] }>();
  hadConduits = false;
  bag(plugin: string): Bag {
    const had = this.kept.get(plugin);
    if (had) return had;
    const made: Bag = { values: {}, children: {} };
    this.kept.set(plugin, made);
    return made;
  }
  /** Set when the person pressed Esc: a command that gives "Cancel" after that was called off, and did not fail. */
  off = false;
  print: (s: string) => void = () => undefined;
  ask(): Questions {
    return this.doc?.$desk.ask ?? (fail('NotSupportedException', 'Nothing can be asked here.') as never);
  }
}
export const result = (n: string): NetEnum => own(RESULT, n);
export const got = (n: string): NetEnum => own(GET, n);
const kindsOf = (filter: unknown): string[] => {
  const n = (filter instanceof NetEnum ? filter.value : Number(filter ?? 0)) >>> 0;
  if (!n || n === 4294967295) return [];
  const has = (bit: number): boolean => (n & bit) !== 0;
  return [
    ...(has(1) ? ['point'] : []),
    ...(has(2) ? ['cloud'] : []),
    ...(has(4) || has(4194304) ? ['curve'] : []),
    ...(has(8) ? ['surface'] : []),
    ...(has(16) || has(8) || has(2097152) || has(1073741824) ? ['brep', 'surface'] : []),
    ...(has(32) ? ['mesh'] : []),
    ...(has(262144) ? ['subd'] : []),
    ...(has(512) || has(8192) || has(65536) ? ['note'] : []),
    ...(has(4096) ? ['instance'] : []),
  ].filter((k, i, all) => all.indexOf(k) === i);
};

/** The parts of objects a filter asks for by name: one is found where the pointer was. */
const partsOf = (filter: unknown): PartKind[] => {
  const n = (filter instanceof NetEnum ? filter.value : Number(filter ?? 0)) >>> 0;
  if (!n || n === 4294967295) return [];
  const has = (bit: number): boolean => (n & bit) !== 0;
  return [
    ...(has(4194304) || has(8388608) ? (['BrepEdge'] as const) : []),
    ...(has(524288) ? (['BrepLoop'] as const) : []),
    ...(has(1048576) ? (['BrepVertex'] as const) : []),
    ...(has(8) && !has(16) && !has(2097152) ? (['BrepFace'] as const) : []),
    ...(has(67108864) ? (['MeshFace'] as const) : []),
    ...(has(33554432) ? (['MeshTopologyEdge'] as const) : []),
    ...(has(16777216) ? (['MeshVertex'] as const) : []),
    ...(has(2) ? (['PointCloudPoint'] as const) : []),
  ];
};
/** What was picked, with the part of it nearest to where the pointer was, when parts are wanted. */
function partAt(doc: Document | null, p: Picked, wanted: readonly PartKind[]): ObjRef {
  const whole = new ObjRef(doc, p.id, p.point, p.part ?? null);
  if (p.part || !p.point || !wanted.length) return whole;
  const at = new Point3d(...p.point);
  const g = whole.$o?.Geometry;
  const nearest = (list: readonly { d: number; i: number }[]): number => (list.length ? list.reduce((a, b) => (b.d < a.d ? b : a)).i : -1);
  const far = (l: readonly { ClosestPoint(p: unknown, t: Cell): boolean; PointAt(t: unknown): Point3d }[]): { d: number; i: number }[] =>
    l.map((c, i) => {
      const t = { v: 0 as unknown };
      c.ClosestPoint(at, t);
      return { d: c.PointAt(t.v).DistanceTo(at), i };
    });
  const found = (kind: PartKind, index: number): ObjRef => (index >= 0 ? new ObjRef(doc, p.id, p.point, { kind, index }) : whole);
  if (g instanceof Mesh) {
    const kind = wanted.find((k) => /^Mesh/.test(k));
    if (kind === 'MeshVertex') return found(kind, nearest(g.v.map((q, i) => ({ d: new Point3d(...q).DistanceTo(at), i }))));
    if (kind === 'MeshTopologyEdge') {
      const edges = (g as unknown as { TopologyEdges: { Count: number; EdgeLine(i: number): Line } }).TopologyEdges;
      return found(kind, nearest(Array.from({ length: edges.Count }, (_, i) => ({ d: edges.EdgeLine(i).DistanceTo(at, true), i }))));
    }
    if (kind === 'MeshFace') return found(kind, (g as unknown as { ClosestMeshPoint(p: unknown): { FaceIndex: number } | null }).ClosestMeshPoint(at)?.FaceIndex ?? -1);
    return whole;
  }
  if (g instanceof PointCloud && wanted.includes('PointCloudPoint')) return found('PointCloudPoint', nearest(g.p.map((q, i) => ({ d: new Point3d(...q).DistanceTo(at), i }))));
  if (!(g instanceof Brep)) return whole;
  if (wanted.includes('BrepEdge')) return found('BrepEdge', nearest(far(each((g as unknown as { Edges: unknown }).Edges) as never)));
  if (wanted.includes('BrepVertex'))
    return found('BrepVertex', nearest((each((g as unknown as { Vertices: unknown }).Vertices) as { Location: Point3d }[]).map((v, i) => ({ d: v.Location.DistanceTo(at), i }))));
  if (wanted.includes('BrepLoop')) return found('BrepLoop', nearest(far((each((g as unknown as { Loops: unknown }).Loops) as { To3dCurve(): unknown }[]).map((l) => l.To3dCurve()) as never)));
  if (wanted.includes('BrepFace')) {
    const face = whole.Face() as { FaceIndex: number } | null;
    return face ? found('BrepFace', face.FaceIndex) : whole;
  }
  return whole;
}

/** A number, a tick or a colour that an option of a command holds. */
export class Holder extends Net {
  CurrentValue: unknown;
  readonly InitialValue: unknown;
  constructor(
    override readonly $n: string,
    readonly $a: readonly unknown[],
  ) {
    super();
    this.CurrentValue = $a[0];
    this.InitialValue = $a[0];
  }
}
interface Option {
  readonly name: string;
  readonly holder: Holder | null;
  readonly list: readonly string[] | null;
  chosen: number;
  value: string;
}
/** What Rhino's own questions are made from: a prompt, options, and what may be answered. */
/** Between what an option's number has to lie: from and to, or one limit and which end it is. */
const limitsOf = (h: { readonly $a: readonly unknown[] }): [number | null, number | null] => {
  const [, a, b] = h.$a;
  if (typeof a === 'boolean') return a ? [Number(b), null] : [null, Number(b)];
  return [a === undefined ? null : Number(a), b === undefined ? null : Number(b)];
};
export class Getter extends Net {
  protected prompt = '';
  protected standard: unknown = null;
  protected nothing = false;
  protected readonly options: Option[] = [];
  protected answer: NetEnum = got('NoResult');
  protected chosen = -1;
  protected p: V3 | null = null;
  protected n = 0;
  protected s = '';
  $events?: Map<string, unknown[]>;
  constructor(
    override readonly $n: string,
    protected readonly stage: Stage,
  ) {
    super();
  }
  SetCommandPrompt(s: unknown): void {
    this.prompt = text(s);
  }
  SetCommandPromptDefault(s: unknown): void {
    this.standard ??= s;
  }
  SetDefaultPoint(p: unknown): void {
    this.standard = p;
  }
  SetDefaultNumber(n: unknown): void {
    this.standard = n;
  }
  SetDefaultInteger(n: unknown): void {
    this.standard = n;
  }
  SetDefaultString(s: unknown): void {
    this.standard = s;
  }
  SetDefaultColor(c: unknown): void {
    this.standard = c;
  }
  SetWaitDuration(_ms: unknown): void {
    // It waits as long as it takes.
  }
  AcceptNothing(on: unknown): void {
    this.nothing = on === true;
  }
  AcceptEnterWhenDone(on: unknown): void {
    this.nothing = on === true;
  }
  protected takesNumber = false;
  protected takesText = false;
  protected takesPoint = false;
  AcceptNumber(on: unknown, ..._a: unknown[]): void {
    this.takesNumber = on === true;
  }
  AcceptString(on: unknown): void {
    this.takesText = on === true;
  }
  AcceptPoint(on: unknown): void {
    this.takesPoint = on === true;
  }
  AcceptUndo(_on: unknown): void {
    // Undo is the window's own.
  }
  AcceptColor(_on: unknown): void {
    // A colour is asked for by itself.
  }
  AcceptCustomMessage(_on: unknown): void {
    // Nothing sends any.
  }
  EnableTransparentCommands(_on: unknown): void {
    // The window lets them run or not by itself.
  }
  private put(name: unknown, holder: Holder | null, list: readonly string[] | null = null, chosen = 0, value = ''): number {
    const plain = typeof name === 'string' ? name : ((name as { EnglishName?: string } | null)?.EnglishName ?? text(name));
    this.options.push({ name: plain, holder, list, chosen, value });
    return this.options.length;
  }
  AddOption(name: unknown, value?: unknown, _hidden?: unknown): number {
    return this.put(name, null, null, 0, value === undefined ? '' : text(value));
  }
  AddOptionDouble(name: unknown, cell: unknown, _p?: unknown): number {
    return this.put(name, (cell as Cell).v as Holder);
  }
  AddOptionInteger(name: unknown, cell: unknown, _p?: unknown): number {
    return this.put(name, (cell as Cell).v as Holder);
  }
  AddOptionToggle(name: unknown, cell: unknown): number {
    return this.put(name, (cell as Cell).v as Holder);
  }
  AddOptionColor(name: unknown, cell: unknown, _p?: unknown): number {
    return this.put(name, (cell as Cell).v as Holder);
  }
  AddOptionList(name: unknown, list: unknown, chosen: unknown): number {
    return this.put(name, null, each(list).map(text), Number(chosen));
  }
  $enumList(name: unknown, all: readonly string[], chosen: number): number {
    return this.put(name, null, all, chosen);
  }
  ClearCommandOptions(): void {
    this.options.length = 0;
  }
  ClearDefault(): void {
    this.standard = null;
  }
  OptionIndex(): number {
    return this.chosen + 1;
  }
  Option(): Net | null {
    const o = this.options[this.chosen];
    if (!o) return null;
    return Object.assign(new Chosen(), { Index: this.chosen + 1, EnglishName: o.name, LocalName: o.name, CurrentListOptionIndex: o.chosen, StringOptionValue: o.value });
  }
  Result(): NetEnum {
    return this.answer;
  }
  CommandResult(): NetEnum {
    const { name } = this.answer;
    return result(name === 'Cancel' ? 'Cancel' : name === 'Nothing' && !this.nothing ? 'Nothing' : name === 'NoResult' ? 'Failure' : 'Success');
  }
  Point(): Point3d {
    return this.p ? new Point3d(...this.p) : new Point3d();
  }
  Number(): number {
    return this.n;
  }
  StringResult(): string {
    return this.s;
  }
  Color(): Color {
    return COLOURS(this.s || null);
  }
  View(): unknown {
    return this.stage.doc?.Views.ActiveView ?? null;
  }
  GotDefault(): boolean {
    return this.standard !== null;
  }
  Vector(): Vector3d {
    return this.p ? new Vector3d(...this.p) : new Vector3d();
  }
  Dispose(): void {
    // Nothing is held.
  }
  /** The options as they are shown: with how each is set, where it can be. */
  protected words(): string[] {
    return this.options.map((o) => {
      const h = o.holder;
      const now = o.list
        ? (o.list[o.chosen] ?? '')
        : h
          ? h.$n === 'OptionToggle'
            ? text(h.$a[h.CurrentValue === true ? 2 : 1])
            : h.$n === 'OptionColor'
              ? (h.CurrentValue as Color).$text()
              : text(h.CurrentValue)
          : '';
      return now ? `${o.name}=${now}` : o.name;
    });
  }
  /** What a word typed or clicked instead does: its number is asked for, its tick changed, its list gone on. */
  protected async take(word: string): Promise<NetEnum> {
    const [name, set] = [word.replace(/=.*$/, ''), /=(.*)$/.exec(word)?.[1]];
    const i = this.options.findIndex((o) => o.name.toLowerCase() === name.toLowerCase());
    this.chosen = i;
    const o = this.options[i];
    const ask = this.stage.ask();
    if (o && set !== undefined && this.settle(o, set)) return got('Option');
    if (o?.list) {
      const c = await ask.choice(o.name, o.list, o.list[o.chosen] ?? (o.list[0] as string));
      if (c) o.chosen = Math.max(0, o.list.indexOf(c.word));
    } else if (o?.holder) {
      const h = o.holder;
      if (h.$n === 'OptionToggle') h.CurrentValue = h.CurrentValue !== true;
      else if (h.$n === 'OptionColor') {
        const c = await ask.colour((h.CurrentValue as Color).$text());
        if (c) h.CurrentValue = COLOURS(c.s);
      } else {
        const [min, max] = limitsOf(h);
        const c = await ask.number(o.name, Number(h.CurrentValue), { min, max, words: [] });
        if (c && 'n' in c) h.CurrentValue = h.$n === 'OptionInteger' ? Math.round(c.n) : c.n;
      }
    }
    return got('Option');
  }
  /** Sets an option to what was typed for it (Solid=No); false when that fits none of its values. */
  private settle(
    o: { readonly list?: readonly string[] | null; chosen: number; readonly holder?: { $n: string; readonly $a: readonly unknown[]; CurrentValue: unknown } | null },
    to: string,
  ): boolean {
    const like = (x: unknown): boolean => text(x).toLowerCase().startsWith(to.toLowerCase());
    if (o.list) {
      const k = o.list.findIndex(like);
      if (k >= 0) o.chosen = k;
      return k >= 0;
    }
    const h = o.holder;
    if (!h) return false;
    if (h.$n === 'OptionToggle') {
      const k = like(h.$a[1]) ? false : like(h.$a[2]) ? true : null;
      if (k === null) return false;
      h.CurrentValue = k;
      return true;
    }
    const n = Number(to);
    const [min, max] = limitsOf(h);
    if (h.$n === 'OptionColor' || !Number.isFinite(n) || (min !== null && n < min) || (max !== null && n > max)) return false;
    h.CurrentValue = h.$n === 'OptionInteger' ? Math.round(n) : n;
    return true;
  }
  protected end(r: NetEnum): NetEnum {
    this.answer = r;
    if (r.name === 'Cancel') this.stage.off = true;
    return r;
  }
  /** Asks, waits, and gives what was answered. */
  protected wait(work: () => Promise<NetEnum>): NetEnum {
    this.chosen = -1;
    const kept = now().later(async () => {
      const r = await work();
      return { r, p: this.p, n: this.n, s: this.s, chosen: this.chosen };
    });
    // (Held up and asked again, it finds the answers it had.)
    [this.p, this.n, this.s, this.chosen] = [kept.p, kept.n, kept.s, kept.chosen];
    return this.end(kept.r);
  }
}
export class Chosen extends Net {
  readonly $n = 'CommandLineOption';
  Index: number = 0;
  EnglishName: string = '';
  LocalName: string = '';
  CurrentListOptionIndex: number = 0;
  StringOptionValue: string = '';
}
export class GetPoint extends Getter {
  protected from: V3 | null = null;
  protected along: V3 | null = null;
  protected draws: ((p: V3) => readonly Drawn[]) | null = null;
  private line = false;
  /** What the point is held to: a curve, a surface, a solid, a mesh, a plane. */
  private hold: unknown = null;
  private readonly snaps: unknown[] = [];
  DynamicDrawColor: unknown = new Color(255, 0, 0, 0);
  $of?: IlObject;
  /** What is shown besides as the pointer moves. */
  $extra: ((p: V3) => readonly Drawn[]) | null = null;
  constructor(
    stage: Stage,
    protected readonly pen: (f: readonly unknown[], self: unknown, p: V3) => readonly Drawn[],
    name = 'GetPoint',
  ) {
    super(name, stage);
  }
  TryGetBasePoint(out: Cell): boolean {
    if (!this.from) return false;
    out.v = new Point3d(...this.from);
    return true;
  }
  SetBasePoint(p: unknown, _show?: unknown): void {
    this.from = xyz(p);
  }
  DrawLineFromPoint(p: unknown, _show?: unknown): void {
    this.from = xyz(p);
    this.line = true;
  }
  EnableDrawLineFromPoint(on: unknown): void {
    this.line = on === true;
  }
  Constrain(...a: unknown[]): boolean {
    const l = a[0];
    if (l instanceof Line) {
      this.from = xyz((l as unknown as { From: unknown }).From);
      this.along = xyz((l as unknown as { Direction: unknown }).Direction);
    } else if (l instanceof Point3d && a[1] instanceof Point3d) {
      const [p, q] = [xyz(l), xyz(a[1])];
      this.from = p;
      this.along = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    } else this.hold = l instanceof ObjRef ? l.Geometry() : l;
    return true;
  }
  /** The nearest point of what it is held to. */
  private held(p: V3): V3 {
    const h = this.hold as { ClosestPoint?(p: unknown, ...o: unknown[]): unknown; PointAt?(...t: unknown[]): unknown } | null;
    if (!h?.ClosestPoint) return p;
    const q = new Point3d(...p);
    if (h instanceof Curve) {
      const t = { v: 0 as unknown };
      h.ClosestPoint(q, t);
      return xyz(h.PointAt(t.v));
    }
    if (h instanceof Surface) {
      const [u, v] = [{ v: 0 as unknown }, { v: 0 as unknown }];
      h.ClosestPoint(q, u, v);
      return xyz(h.PointAt(u.v, v.v));
    }
    const near = h.ClosestPoint(q);
    return near instanceof Point3d ? xyz(near) : p;
  }
  ConstrainToConstructionPlane(..._a: unknown[]): boolean {
    return true;
  }
  ConstrainDistanceFromBasePoint(_d: unknown): void {
    // A distance typed is taken by the question itself.
  }
  ConstrainToTargetPlane(): void {
    // The plane it is drawn on is the construction plane.
  }
  AddSnapPoints(l: unknown): number {
    this.snaps.push(...each(l));
    return this.snaps.length;
  }
  GetSnapPoints(): unknown[] {
    return [...this.snaps];
  }
  ClearSnapPoints(): void {
    this.snaps.length = 0;
  }
  ClearConstructionPoints(): void {
    // There are none.
  }
  NumberPreview(out: Cell): boolean {
    out.v = 0;
    return false;
  }
  Point2d(): Spot {
    const q = this.p && this.stage.doc?.$desk.screenOf(this.p);
    return new Spot('Point', q?.[0] ?? 0, q?.[1] ?? 0);
  }
  ClearConstraints(): void {
    this.hold = null;
    this.along = null;
  }
  PermitObjectSnap(_on: unknown): void {
    // Snaps are the window's own.
  }
  PermitOrthoSnap(_on: unknown): void {
    // Snaps are the window's own.
  }
  PermitTabMode(_on: unknown): void {
    // Keys are the window's own.
  }
  PermitElevatorMode(_n: unknown): void {
    // Keys are the window's own.
  }
  PermitConstraintOptions(_on: unknown): void {
    // Typed limits are the window's own.
  }
  AddSnapPoint(p: unknown): number {
    return this.snaps.push(p);
  }
  AddConstructionPoint(_p: unknown): number {
    return 0;
  }
  EnableObjectSnapCursors(_on: unknown): void {
    // Snaps are the window's own.
  }
  FullFrameRedrawDuringGet: unknown = false;
  Tag: unknown = null;
  Get(..._a: unknown[]): NetEnum {
    const own_ = this.$of;
    // What the plugin's own kind of question does as the pointer moves, and what was asked to be told of it.
    const told = [
      ...['MouseMove', 'DynamicDraw'].flatMap((k) => (this.$events?.get(k) ?? []).map((f) => ({ k, f: f as Fn }))),
      ...(own_ ? ['OnMouseMove', 'OnDynamicDraw'].flatMap((k) => (own_.$has(k, 1) ? [{ k: k.slice(2), f: ((_s: unknown, e: unknown) => own_.$call(k, e)) as Fn }] : [])) : []),
    ].sort((a, b) => (a.k === b.k ? 0 : a.k === 'MouseMove' ? -1 : 1));
    const { $extra } = this;
    this.draws =
      told.length || $extra
        ? (p) => {
            const q = this.held(p);
            return [
              ...this.pen(
                told.map((x) => x.f),
                this,
                q,
              ),
              ...($extra?.(q) ?? []),
            ];
          }
        : null;
    const r = this.wait(async () => {
      for (;;) {
        const x = await this.stage.ask().point(this.prompt || 'Point', {
          from: this.from,
          optional: this.nothing || this.standard !== null,
          words: this.words(),
          along: this.along,
          preview: this.draws,
          number: this.takesNumber,
        });
        if (!x) return got('Cancel');
        if ('word' in x) {
          if (this.takesNumber && x.word.trim() !== '' && Number.isFinite(Number(x.word))) {
            this.n = Number(x.word);
            return got('Number');
          }
          return this.take(x.word);
        }
        if ('nothing' in x) {
          if (this.standard instanceof Point3d) this.p = xyz(this.standard);
          else if (typeof this.standard === 'number') {
            this.n = this.standard;
            return got('Number');
          } else return got('Nothing');
        } else this.p = x.p;
        return got('Point');
      }
    });
    if (r.name === 'Point' && this.p && this.hold) this.p = this.held(this.p);
    return r;
  }
  /** Those who asked to be told of these are told as the pointer moves. */
  OnDynamicDraw(_e: unknown): void {
    // Nothing more is drawn.
  }
  OnPostDrawObjects(_e: unknown): void {
    // Nothing more is drawn.
  }
  OnMouseMove(_e: unknown): void {
    // Nothing more is done.
  }
  OnMouseDown(_e: unknown): void {
    // Nothing more is done.
  }
  PointOnObject(): null {
    return null;
  }
  PointOnCurve(out: Cell): unknown {
    out.v = 0;
    if (!(this.hold instanceof Curve) || !this.p) return null;
    (this.hold as unknown as { ClosestPoint(p: unknown, t: Cell): boolean }).ClosestPoint(new Point3d(...this.p), out);
    return this.hold;
  }
  PointOnSurface(u: Cell, v: Cell): unknown {
    [u.v, v.v] = [0, 0];
    if (!(this.hold instanceof Surface) || !this.p) return null;
    (this.hold as unknown as { ClosestPoint(p: unknown, u: Cell, v: Cell): boolean }).ClosestPoint(new Point3d(...this.p), u, v);
    return this.hold;
  }
  get ShowsLine(): boolean {
    return this.line;
  }
}
export class GetObject extends Getter {
  GeometryFilter: unknown = 0;
  GeometryAttributeFilter: unknown = 0;
  GroupSelect: unknown = false;
  SubObjectSelect: unknown = true;
  OneByOnePostSelect: unknown = false;
  DeselectAllBeforePostSelect: unknown = true;
  AlreadySelectedObjectSelect: unknown = false;
  ReferenceObjectSelect: unknown = true;
  BottomObjectPreference: unknown = false;
  ProxyBrepFromSubD: unknown = false;
  private refs: ObjRef[] = [];
  private before = true;
  private own_: ((o: DocObject) => boolean) | null = null;
  constructor(stage: Stage) {
    super('GetObject', stage);
  }
  EnablePreSelect(on: unknown, _ignore?: unknown): void {
    this.before = on === true;
  }
  DisablePreSelect(): void {
    this.before = false;
  }
  EnableUnselectObjectsOnExit(_on: unknown): void {
    // What was picked stays as the window has it.
  }
  EnableClearObjectsOnEntry(_on: unknown): void {
    // It begins with nothing each time.
  }
  EnableHighlight(_on: unknown): void {
    // What is picked shows.
  }
  EnableSelPrevious(_on: unknown): void {
    // The window's own.
  }
  EnablePressEnterWhenDonePrompt(_on: unknown): void {
    // The question says so.
  }
  EnableIgnoreGrips(_on: unknown): void {
    // Control points are not picked here.
  }
  EnablePostSelect(_on: unknown): void {
    // Objects can always be picked.
  }
  EnableSelectionInDetail(_on: unknown): void {
    // Objects are picked in the model.
  }
  SetPressEnterWhenDonePrompt(_s: unknown): void {
    // The question says so.
  }
  SetCustomGeometryFilter(f: unknown): void {
    this.own_ = typeof f === 'function' ? (o) => (f as Fn)(o, o.Geometry, null) === true : null;
  }
  CustomGeometryFilter(..._a: unknown[]): boolean {
    return true;
  }
  get ObjectsWerePreselected(): boolean {
    return false;
  }
  get ObjectCount(): number {
    return this.refs.length;
  }
  Object(i: unknown): ObjRef {
    return this.refs[Number(i)] ?? (fail('ArgumentOutOfRangeException', `There is no object ${text(i)}.`) as never);
  }
  Objects(): unknown[] {
    return [...this.refs];
  }
  ClearObjects(): void {
    this.refs = [];
  }
  Get(..._a: unknown[]): NetEnum {
    return this.GetMultiple(1, 1);
  }
  /** The question for objects one by one, each with the place it was picked at: for a part of one, or where the place matters. */
  private async oneByOne(kinds: readonly string[], least: number, most: number): Promise<Picked[] | NetEnum> {
    const out: Picked[] = [];
    while (out.length < most) {
      const done = out.length >= least;
      const x = await this.stage.ask().pick(this.prompt || 'Object', kinds, done || this.nothing);
      if (!x) return got('Cancel');
      if ('nothing' in x) {
        if (done || out.length) break;
        return got('Nothing');
      }
      out.push(x);
    }
    return out;
  }
  GetMultiple(min: unknown, max: unknown): NetEnum {
    const { doc } = this.stage;
    let picked: readonly Picked[] = [];
    const parts = partsOf(this.GeometryFilter);
    const r = this.wait(async () => {
      const most = Number(max);
      const kinds = kindsOf(this.GeometryFilter);
      const ready = this.before && !parts.length && (doc?.$desk.objects().some((o) => o.selected && (!kinds.length || kinds.includes(o.kind))) ?? false);
      if (!ready && !this.options.length && (parts.length || most === 1)) {
        const list = await this.oneByOne(
          [...new Set([...kinds, ...parts.map((p) => (/^Mesh/.test(p) ? 'mesh' : p === 'PointCloudPoint' ? 'cloud' : 'brep')), ...(parts.includes('BrepFace') ? ['surface'] : [])])],
          Math.max(1, Number(min)),
          most > 0 ? most : Number.POSITIVE_INFINITY,
        );
        if (list instanceof NetEnum) return list;
        this.s = JSON.stringify(list);
        return got('Object');
      }
      const x = await this.stage.ask().objects(this.prompt || 'Objects', kindsOf(this.GeometryFilter), {
        min: this.nothing ? 0 : Math.max(0, Number(min)),
        max: most > 0 ? most : Number.POSITIVE_INFINITY,
        words: this.words(),
        before: this.before,
      });
      if (!x) return got('Cancel');
      if ('word' in x) return this.take(x.word);
      if ('nothing' in x) return got('Nothing');
      picked = x.list;
      this.s = JSON.stringify(picked);
      return got('Object');
    });
    if (r.name === 'Object') {
      this.refs = (JSON.parse(this.s) as Picked[]).map((p) => partAt(doc, p, parts)).filter((o) => !this.own_ || (o.$o !== null && this.own_(o.$o)));
      if (!this.refs.length) return this.end(this.nothing ? got('Nothing') : got('Cancel'));
    }
    return r;
  }
}
export class GetNumber extends Getter {
  private low: number | null = null;
  private high: number | null = null;
  constructor(
    stage: Stage,
    private readonly whole: boolean,
  ) {
    super(whole ? 'GetInteger' : 'GetNumber', stage);
  }
  SetLowerLimit(n: unknown, _strict: unknown): void {
    this.low = Number(n);
  }
  SetUpperLimit(n: unknown, _strict: unknown): void {
    this.high = Number(n);
  }
  Get(..._a: unknown[]): NetEnum {
    return this.wait(async () => {
      const x = await this.stage.ask().number(this.prompt || 'Number', Number(this.standard ?? 0), { min: this.low, max: this.high, words: this.words() });
      if (!x) return got('Cancel');
      if ('word' in x) return this.take(x.word);
      this.n = this.whole ? Math.round(x.n) : x.n;
      return got('Number');
    });
  }
}
export class GetText extends Getter {
  constructor(stage: Stage) {
    super('GetString', stage);
  }
  Get(..._a: unknown[]): NetEnum {
    return this.wait(async () => {
      if (this.options.length) {
        const c = await this.stage.ask().choice(this.prompt || 'Choose', this.words(), this.words()[0] as string);
        return c ? this.take(c.word) : got('Cancel');
      }
      const x = await this.stage.ask().text(this.prompt || 'Text', text(this.standard ?? ''));
      if (!x) return got('Cancel');
      if (x.s === '' && this.standard === null) return got('Nothing');
      this.s = x.s;
      return got('String');
    });
  }
  GetLiteralString(): NetEnum {
    return this.Get();
  }
}
export class GetOption extends Getter {
  constructor(stage: Stage) {
    super('GetOption', stage);
  }
  Get(..._a: unknown[]): NetEnum {
    return this.wait(async () => {
      const words = this.words();
      if (!words.length) return got('Nothing');
      const c = await this.stage.ask().choice(this.prompt || 'Choose', this.nothing ? [...words, 'Done'] : words, this.nothing ? 'Done' : (words[0] as string));
      if (!c) return got('Cancel');
      return c.word === 'Done' && this.nothing ? got('Nothing') : this.take(c.word);
    });
  }
}

/* ------------------------------------------------- what is drawn meanwhile -- */

/** Takes down what a plugin draws. */
export class Pen extends Net {
  readonly $n = 'DisplayPipeline';
  readonly $drawn: Drawn[] = [];
  private put(v: unknown, colour: unknown, width: unknown = 1): void {
    if (v === null || v === undefined) return;
    this.$drawn.push({ v: toGraph(v), colour: colour instanceof Color ? colour.$text().slice(0, 7) : null, width: typeof width === 'number' && width > 0 ? width : 1 });
  }
  private any(a: readonly unknown[]): void {
    const colour = a.find((x) => x instanceof Color);
    const width = a.slice(1).find((x) => typeof x === 'number');
    this.put(a[0], colour, width);
  }
  DrawLine(...a: unknown[]): void {
    if (a[0] instanceof Line) this.any(a);
    else this.any([new Line(xyz(a[0]) as never, xyz(a[1]) as never), ...a.slice(2)]);
  }
  DrawLines(l: unknown, ...a: unknown[]): void {
    for (const x of each(l)) this.any([x, ...a]);
  }
  DrawDottedLine(...a: unknown[]): void {
    this.DrawLine(...a);
  }
  DrawPatternedLine(...a: unknown[]): void {
    this.DrawLine(...a);
  }
  DrawArrow(...a: unknown[]): void {
    this.DrawLine(...a);
    const l = a[0] as { To: unknown; Direction: unknown; Length: number };
    if (!(a[0] instanceof Line) || !(l.Length > 0)) return;
    // Its head: four short lines.
    const [p, d] = [xyz(l.To), xyz(l.Direction)];
    const n = Math.hypot(...d) || 1;
    const u = d.map((x) => x / n) as [number, number, number];
    const side: V3 = Math.abs(u[2]) < 0.9 ? [-u[1], u[0], 0] : [0, -u[2], u[1]];
    const k = Math.hypot(...side) || 1;
    const size = l.Length * 0.12;
    for (const s of [1, -1]) {
      const q: V3 = [p[0] - u[0] * size + (s * side[0] * size) / (2.5 * k), p[1] - u[1] * size + (s * side[1] * size) / (2.5 * k), p[2] - u[2] * size + (s * side[2] * size) / (2.5 * k)];
      this.any([new Line(p as never, q as never), ...a.slice(1)]);
    }
  }
  DrawArrows(l: unknown, ...a: unknown[]): void {
    for (const x of each(l)) this.DrawArrow(x, ...a);
  }
  DrawPolyline(l: unknown, ...a: unknown[]): void {
    this.any([l instanceof Polyline ? l : new Polyline(each(l).map(xyz)), ...a]);
  }
  DrawPolygon(l: unknown, ...a: unknown[]): void {
    const p = each(l);
    if (p.length) this.DrawPolyline([...p, p[0]], ...a);
  }
  DrawPoint(p: unknown, ...a: unknown[]): void {
    this.any([p, ...a.filter((x) => x instanceof Color)]);
  }
  DrawPoints(l: unknown, ...a: unknown[]): void {
    for (const p of each(l)) this.DrawPoint(p, ...a);
  }
  DrawPointCloud(c: unknown, ..._a: unknown[]): void {
    this.put(c, null);
  }
  DrawDot(...a: unknown[]): void {
    const p = a.find((x) => x instanceof Point3d);
    if (p) this.DrawPoint(p, ...a.filter((x) => x instanceof Color));
  }
  DrawBox(b: unknown, ...a: unknown[]): void {
    this.any([b, ...a]);
  }
  DrawBoxCorners(b: unknown, ...a: unknown[]): void {
    this.any([b, ...a]);
  }
  DrawConstructionPlane(..._a: unknown[]): void {
    // The window draws its own.
  }
  DrawDirectionArrow(p: unknown, d: unknown, ...a: unknown[]): void {
    const [o, v] = [xyz(p), xyz(d)];
    this.DrawArrow(new Line(o as never, [o[0] + v[0], o[1] + v[1], o[2] + v[2]] as never), ...a);
  }
  Draw2dText(..._a: unknown[]): void {
    // Words on the screen itself: there is no screen to a graph.
  }
  Draw3dText(..._a: unknown[]): void {
    // Words in the model are its own notes.
  }
  DrawObject(o: unknown, ..._a: unknown[]): void {
    if (o instanceof DocObject) this.put(o.Geometry, null);
  }
  get Viewport(): null {
    return null;
  }
  PushDepthTesting(_x: unknown): void {
    // Everything is drawn as it stands.
  }
  PopDepthTesting(): void {
    // Everything is drawn as it stands.
  }
  EnableDepthTesting(_x: unknown): void {
    // Everything is drawn as it stands.
  }
  EnableDepthWriting(_x: unknown): void {
    // Everything is drawn as it stands.
  }
  PushModelTransform(_x: unknown): void {
    // Everything is drawn as it stands.
  }
  PopModelTransform(): void {
    // Everything is drawn as it stands.
  }
}
for (const k of [
  'Curve',
  'Circle',
  'Arc',
  'Surface',
  'BrepWires',
  'BrepShaded',
  'MeshWires',
  'MeshShaded',
  'MeshVertices',
  'MeshFalseColors',
  'Sphere',
  'Cone',
  'Cylinder',
  'Torus',
  'SubDWires',
  'Extrusion',
  'ExtrusionWires',
  'Hatch',
  'Rectangle',
])
  (Pen.prototype as unknown as Record<string, Fn>)[`Draw${k}`] = function (this: Pen, ...a: unknown[]): void {
    (this as unknown as { any(a: unknown[]): void }).any(a);
  };
/** What a function that draws is handed. */
export class DrawArgs extends Net {
  constructor(
    override readonly $n: string,
    readonly Display: Pen,
    readonly CurrentPoint: Point3d | null = null,
    readonly Source: unknown = null,
  ) {
    super();
  }
  readonly WireColour = new Color(255, 150, 0, 0);
  readonly WireColour_Selected = new Color(255, 0, 150, 0);
  readonly ShadeMaterial = new Hollow('DisplayMaterial');
  readonly ShadeMaterial_Selected = new Hollow('DisplayMaterial');
  readonly DefaultCurveThickness = 1;
  readonly MeshingParameters = null;
  get Viewport(): null {
    return null;
  }
  get Point(): Point3d | null {
    return this.CurrentPoint;
  }
}
/** What a component draws of its own (DrawViewportWires, DrawViewportMeshes). */
export function drawnBy(o: IlObject): readonly Drawn[] {
  const pen = new Pen();
  for (const name of ['DrawViewportMeshes', 'DrawViewportWires']) if (o.$has(name, 1)) o.$call(name, new DrawArgs('IGH_PreviewArgs', pen));
  return pen.$drawn;
}

/* ------------------------------------------------------- commands, plug-ins -- */

const fileOf = (o: IlObject | undefined): string => o?.$l.type.asm.pe.name ?? '';
export class CommandBase extends Net {
  $of?: IlObject;
  constructor(
    protected readonly stage: Stage | null = null,
    override readonly $n: string = 'Command',
  ) {
    super();
  }
  get EnglishName(): string {
    return this.$of?.$l.type.short ?? '';
  }
  get LocalName(): string {
    return this.$of?.$has('get_EnglishName', 0) ? text(this.$of.$call('get_EnglishName')) : '';
  }
  get Id(): string {
    return NO_ID;
  }
  get PlugIn(): unknown {
    return this.stage?.plugins.get(fileOf(this.$of)) ?? null;
  }
  get Settings(): Settings {
    const bag = this.stage?.bag(fileOf(this.$of)) ?? { values: {}, children: {} };
    const key = `command:${this.LocalName}`;
    const own_ = bag.children[key] ?? { values: {}, children: {} };
    bag.children[key] = own_;
    return new Settings(own_, () => this.stage?.changed?.(fileOf(this.$of)));
  }
  ReplayHistory(_d: unknown): boolean {
    return false;
  }
  OnHelp(): void {
    // Its help is the plugin's own.
  }
}
export class PlugInBase extends Net {
  $of?: IlObject;
  constructor(
    override readonly $n: string,
    private readonly stage: Stage | null = null,
  ) {
    super();
  }
  get Id(): string {
    return NO_ID;
  }
  get Name(): string {
    return fileOf(this.$of);
  }
  get Version(): string {
    return this.$of?.$l.type.asm.pe.version ?? '';
  }
  get Settings(): Settings {
    return new Settings(this.stage?.bag(fileOf(this.$of)) ?? { values: {}, children: {} }, () => this.stage?.changed?.(fileOf(this.$of)));
  }
  get WindowPositionSettings(): Settings {
    return this.Settings.AddChild('WindowPositions');
  }
  CommandSettings(name: unknown): Settings {
    return this.Settings.AddChild(`command:${text(name)}`);
  }
  SaveSettings(): void {
    // They are kept as they change.
  }
  GetCommands(): unknown[] {
    return [];
  }
  get SettingsDirectory(): string {
    return '';
  }
  get Assembly(): null {
    return null;
  }
  OnLoad(_e: unknown): number {
    return 1;
  }
  OnShutdown(): void {
    // Nothing is left open.
  }
  CreateCommands(): void {
    // They are found in its file.
  }
  RegisterCommand(_c: unknown): boolean {
    return true;
  }
  ObjectPropertiesPages(_l: unknown): void {
    // There are no such pages here.
  }
  OptionsDialogPages(_l: unknown): void {
    // There are no such pages here.
  }
  DocumentPropertiesDialogPages(_d: unknown, _l: unknown): void {
    // There are no such pages here.
  }
}

/* --------------------------------------- what a plugin wants remembered -- */

/** Values under names, that a plugin finds again the next time (PersistentSettings). */
export class Settings extends Net {
  readonly $n = 'PersistentSettings';
  private readonly standard = new Map<string, unknown>();
  constructor(
    private readonly bag: Bag,
    private readonly changed: () => void,
  ) {
    super();
  }
  get Keys(): List {
    return new List(Object.keys(this.bag.values));
  }
  get ChildKeys(): List {
    return new List(Object.keys(this.bag.children));
  }
  HiddenFromUserInterface: unknown = false;
  $put(k: unknown, v: unknown): void {
    this.bag.values[text(k)] = v;
    this.changed();
  }
  $look<X>(k: unknown, a: readonly unknown[], read: (v: unknown) => X | undefined): X {
    const [name, given, older] = [text(k), a[0], a[1]];
    // Names it once went by are looked under too.
    const had = [name, ...(older === undefined || older === null ? [] : each(older).map(text))].find((n) => n in this.bag.values);
    const v = had === undefined ? undefined : read(this.bag.values[had]);
    if (v !== undefined) return v;
    if (a.length) return given as X;
    if (this.standard.has(name)) return this.standard.get(name) as X;
    return fail('KeyNotFoundException', name) as never;
  }
  $tried<X>(k: unknown, out: Cell, read: (v: unknown) => X | undefined): boolean {
    const v = text(k) in this.bag.values ? read(this.bag.values[text(k)]) : undefined;
    if (v === undefined) return false;
    out.v = v;
    return true;
  }
  SetDefault(k: unknown, v: unknown): void {
    this.standard.set(text(k), v);
  }
  TryGetDefault(k: unknown, out: Cell): boolean {
    if (!this.standard.has(text(k))) return false;
    out.v = this.standard.get(text(k));
    return true;
  }
  DeleteItem(k: unknown): void {
    delete this.bag.values[text(k)];
    this.changed();
  }
  AddChild(k: unknown): Settings {
    const child = this.bag.children[text(k)] ?? { values: {}, children: {} };
    this.bag.children[text(k)] = child;
    return new Settings(child, this.changed);
  }
  GetChild(k: unknown): Settings {
    return this.bag.children[text(k)] ? this.AddChild(k) : (fail('KeyNotFoundException', text(k)) as never);
  }
  TryGetChild(k: unknown, out: Cell): boolean {
    if (!this.bag.children[text(k)]) return false;
    out.v = this.AddChild(k);
    return true;
  }
  DeleteChild(k: unknown): void {
    delete this.bag.children[text(k)];
    this.changed();
  }
  ContainsKey(k: unknown): boolean {
    return text(k) in this.bag.values;
  }
  ContainsChangedValues(): boolean {
    return false;
  }
  Load(): boolean {
    return true;
  }
  SetEnumValue(...a: unknown[]): void {
    const [k, v] = a.length > 1 ? a : [(a[0] as NetEnum).type, a[0]];
    this.$put(k, v instanceof NetEnum ? v.value : Number(v));
  }
  GetEnumValue(...a: unknown[]): unknown {
    const [k, given] = a.length > 1 ? a : [(a[0] as NetEnum).type, a[0]];
    return this.$look(k, [given], (v) => (typeof v === 'number' ? v : undefined));
  }
}
const SETTING: Readonly<Record<string, readonly [(v: unknown) => unknown, (v: unknown) => unknown]>> = {
  Bool: [(v) => v === true, (v) => (typeof v === 'boolean' ? v : undefined)],
  Byte: [Number, (v) => (typeof v === 'number' ? v : undefined)],
  Char: [text, (v) => (typeof v === 'string' ? v : undefined)],
  Integer: [Number, (v) => (typeof v === 'number' ? v : undefined)],
  UnsignedInteger: [Number, (v) => (typeof v === 'number' ? v : undefined)],
  Double: [Number, (v) => (typeof v === 'number' ? v : undefined)],
  String: [(v) => (v === null ? '' : text(v)), (v) => (typeof v === 'string' ? v : undefined)],
  Guid: [text, (v) => (typeof v === 'string' ? v : undefined)],
  StringList: [(v) => each(v).map(text), (v) => (Array.isArray(v) ? [...v] : undefined)],
  Color: [
    (v) => {
      const c = v as Color;
      return { argb: [c.A, c.R, c.G, c.B] };
    },
    (v) => {
      const c = (v as { argb?: [number, number, number, number] } | null)?.argb;
      return c ? new Color(...c) : undefined;
    },
  ],
  Point3d: [
    (v) => ({ xyz: [...xyz(v)] }),
    (v) => {
      const p = (v as { xyz?: V3 } | null)?.xyz;
      return p ? new Point3d(...p) : undefined;
    },
  ],
};
for (const [name, [write, read]] of Object.entries(SETTING)) {
  const all = Settings.prototype as unknown as Record<string, Fn>;
  all[`Set${name}`] = function (this: Settings, k: unknown, v: unknown): void {
    this.$put(k, write(v));
  };
  all[`Get${name}`] = function (this: Settings, k: unknown, ...a: unknown[]): unknown {
    return this.$look(k, a, read);
  };
  all[`TryGet${name}`] = function (this: Settings, k: unknown, out: unknown): boolean {
    return this.$tried(k, out as Cell, read);
  };
}
const PLUGINS = ['PlugIn', 'FileImportPlugIn', 'FileExportPlugIn', 'RenderPlugIn', 'DigitizerPlugIn', 'UtilityPlugIn'];

/** Rhino's own types for plugins; `stage` says which document they find open. */
export function rhino(stage: Stage): { types: HostType[]; specials: Record<string, Special> } {
  const pen = (told: readonly unknown[], self: unknown, p: V3): readonly Drawn[] => {
    const d = new Pen();
    const args = new DrawArgs('GetPointDrawEventArgs', d, new Point3d(...p), self);
    for (const f of told) (f as Fn)(self, args);
    return d.$drawn;
  };
  const getter = (name: string, cls: abstract new (...a: never[]) => Net, make: () => Net): HostType => ({ name, is: (v) => v instanceof cls, make });
  const doc = (): Document | null => stage.doc;
  const types: HostType[] = [
    RESULT,
    GET,
    UNITS,
    COLOUR_SOURCE,
    makeEnum('RunMode', ['Interactive', 'Scripted']),
    makeEnum('LoadReturnCode', ['ErrorShowDialog', 'Success', 'ErrorNoDialog'], [0, 1, -1]),
    makeEnum('PlugInLoadTime', ['Disabled', 'AtStartup', 'WhenNeeded', 'WhenNeededIgnoreDockingBars', 'WhenNeededOrOptionsDialog', 'WhenNeededOrTabbedDockBar'], [0, 1, 2, 6, 10, 18]),
    makeEnum('ActiveSpace', ['None', 'ModelSpace', 'PageSpace']),
    makeEnum('ObjectMode', ['Normal', 'Hidden', 'Locked', 'InstanceDefinitionObject']),
    MATERIAL_SOURCE,
    makeEnum('SelectionMethod', ['Other', 'MousePick', 'WindowBox', 'CrossingBox']),
    makeEnum('PointStyle', ['Simple', 'ControlPoint', 'ActivePoint', 'X']),
    {
      name: 'RhinoDoc',
      is: (v) => v instanceof Document,
      own: {
        get ActiveDoc() {
          return doc();
        },
        FromRuntimeSerialNumber: () => doc(),
        OpenDocuments: () => [doc()],
        SelectObjectsInFileExplorer: () => false,
      },
    },
    { name: 'ObjectTable', is: (v) => v instanceof ObjectTable },
    { name: 'LayerTable', is: (v) => v instanceof LayerTable },
    { name: 'GroupTable', is: (v) => v instanceof GroupTable },
    { name: 'ViewTable', is: (v) => v instanceof ViewTable },
    { name: 'StringTable', is: (v) => v instanceof StringTable },
    { name: 'RhinoView', is: (v) => v instanceof View },
    { name: 'RhinoViewport', is: (v) => v instanceof Viewport },
    { name: 'Layer', is: (v) => v instanceof Layer, make: () => new Layer(), own: { PathSeparator: '::', GetDefaultLayerProperties: () => new Layer() } },
    { name: 'ObjectAttributes', is: (v) => v instanceof Attributes, make: () => new Attributes(doc()) },
    { name: 'ObjectEnumeratorSettings', is: (v) => v instanceof ObjectFilter, make: () => new ObjectFilter() },
    { name: 'ObjRef', is: (v) => v instanceof ObjRef, make: (a) => new ObjRef(doc(), idOf(a.find((x) => typeof x === 'string' || x instanceof DocObject))) },
    {
      name: 'RhinoObject',
      is: (v) => v instanceof DocObject,
      own: {
        /** The number the next object will have: they are counted as they stand in the model. */
        get NextRuntimeSerialNumber() {
          return (doc()?.$desk.objects().length ?? 0) + 1;
        },
        FromRuntimeSerialNumber: (i: unknown) => {
          const o = doc()?.$desk.objects()[Number(i) - 1];
          return o ? (doc()?.$wrap(o) ?? null) : null;
        },
        GetTightBoundingBox: (l: unknown, ...a: unknown[]) => {
          const box = BoundingBox.of((each(l) as DocObject[]).flatMap((o) => (o.Geometry instanceof Shape ? o.Geometry.$reach() : [])));
          (a.at(-1) as Cell).v = box;
          return true;
        },
        MeshObjects: (l: unknown, ...a: unknown[]) => {
          const outs = a.filter((x): x is Cell => x !== null && typeof x === 'object' && 'v' in x && !(x instanceof Net)).slice(-2);
          const list = (each(l) as DocObject[]).flatMap((o) => ((o as unknown as { GetMeshes(k: unknown): Mesh[] }).GetMeshes(0) ?? []).map((m) => ({ m, a: o.Attributes })));
          if (outs[0]) outs[0].v = list.map((x) => x.m);
          if (outs[1]) outs[1].v = list.map((x) => x.a);
          return result('Success');
        },
        GetRenderMeshes: (l: unknown) => (each(l) as DocObject[]).filter((o) => (o as unknown as { GetMeshes(k: unknown): Mesh[] }).GetMeshes(0).length > 0).map((o) => new ObjRef(doc(), o.$o.id)),
      },
    },
    { name: 'ModelComponent', is: (v) => v instanceof DocObject || v instanceof Layer },
    ...[...new Set(Object.values(CLASS_OF)), 'ExtrusionObject', 'SurfaceObject', 'LightObject', 'GripObject'].map((name): HostType => ({ name, is: (v) => v instanceof DocObject && v.$n === name })),
    getter('GetPoint', GetPoint, () => new GetPoint(stage, pen)),
    getter('GetObject', GetObject, () => new GetObject(stage)),
    getter('GetNumber', GetNumber, () => new GetNumber(stage, false)),
    getter('GetInteger', GetNumber, () => new GetNumber(stage, true)),
    getter('GetString', GetText, () => new GetText(stage)),
    getter('GetOption', GetOption, () => new GetOption(stage)),
    { name: 'GetBaseClass', is: (v) => v instanceof Getter },
    { name: 'CommandLineOption', is: (v) => v instanceof Chosen },
    ...['OptionDouble', 'OptionInteger', 'OptionToggle', 'OptionColor'].map((name): HostType => ({ name, is: (v) => v instanceof Holder && v.$n === name, make: (a) => new Holder(name, a) })),
    { name: 'LocalizeStringPair', is: (v) => v instanceof Pairing, make: (a) => new Pairing(text(a[0]), text(a[1])) },
    { name: 'DisplayPipeline', is: (v) => v instanceof Pen },
    ...['GetPointDrawEventArgs', 'DrawEventArgs', 'IGH_PreviewArgs', 'GH_PreviewWireArgs', 'GH_PreviewMeshArgs', 'CalculateBoundingBoxEventArgs'].map(
      (name): HostType => ({ name, is: (v) => v instanceof DrawArgs }),
    ),
    {
      name: 'Command',
      is: (v) => v instanceof CommandBase,
      make: () => new CommandBase(stage),
      own: { IsValidCommandName: (s: unknown) => /^[A-Za-z]\w*$/.test(text(s)), InCommand: () => true, InScriptRunnerCommand: () => false },
    },
    { name: 'ScriptCommand', is: (v) => v instanceof CommandBase, make: () => new CommandBase(stage) },
    { name: 'PersistentSettings', is: (v) => v instanceof Settings },
    ...PLUGINS.map(
      (name): HostType => ({
        name,
        is: (v) => v instanceof PlugInBase,
        make: () => new PlugInBase(name, stage),
        own: {
          PathFromId: () => '',
          IdFromName: () => NO_ID,
          PlugInExists: () => false,
          GetInstalledPlugInNames: () => [],
          GetInstalledPlugIns: () => new Dict(),
          Find: () => null,
          LoadPlugIn: () => false,
        },
      }),
    ),
    {
      name: 'RhinoGet',
      is: () => false,
      own: {
        GetPoint: (prompt: unknown, nothing: unknown, out: Cell) =>
          quick(new GetPoint(stage, pen), prompt, nothing, (g) => {
            out.v = g.Point();
          }),
        GetNumber: (prompt: unknown, nothing: unknown, out: Cell, low?: unknown, high?: unknown) => number(stage, false, prompt, nothing, out, low, high),
        GetInteger: (prompt: unknown, nothing: unknown, out: Cell, low?: unknown, high?: unknown) => number(stage, true, prompt, nothing, out, low, high),
        GetString: (prompt: unknown, nothing: unknown, out: Cell) => {
          const g = new GetText(stage);
          g.SetDefaultString(out.v);
          return quick(g, prompt, nothing, () => {
            out.v = g.StringResult();
          });
        },
        GetBool: (prompt: unknown, _nothing: unknown, off: unknown, on: unknown, out: Cell) => {
          const r = now().later(() => stage.ask().choice(text(prompt), [text(off), text(on)], out.v === true ? text(on) : text(off)));
          if (!r) return called(stage);
          out.v = r.word === text(on);
          return result('Success');
        },
        GetOneObject: (prompt: unknown, nothing: unknown, filter: unknown, out: Cell) => {
          const g = new GetObject(stage);
          g.GeometryFilter = filter;
          return quick(g, prompt, nothing, () => {
            out.v = g.ObjectCount ? g.Object(0) : null;
          });
        },
        GetMultipleObjects: (prompt: unknown, nothing: unknown, filter: unknown, out: Cell) => {
          const g = new GetObject(stage);
          g.GeometryFilter = filter;
          g.SetCommandPrompt(prompt);
          g.AcceptNothing(nothing);
          const r = g.GetMultiple(1, 0);
          if (r.name === 'Object') out.v = g.Objects();
          return g.CommandResult();
        },
        GetColor: (prompt: unknown, _nothing: unknown, out: Cell) => {
          void prompt;
          const r = now().later(() => stage.ask().colour((out.v as Color).$text()));
          if (!r) return called(stage);
          out.v = COLOURS(r.s);
          return result('Success');
        },
        GetAngle: (prompt: unknown, _base: unknown, _ref: unknown, standard: unknown, out: Cell) => {
          const r = now().later(() => stage.ask().number(text(prompt), (Number(standard) * 180) / Math.PI, { min: null, max: null, words: [] }));
          if (!r || !('n' in r)) return called(stage);
          out.v = (r.n * Math.PI) / 180;
          return result('Success');
        },
        GetLine: (out: Cell) =>
          two(stage, ['Start of line', 'End of line'], (a, b) => {
            out.v = new Line(a as never, b as never);
          }),
        GetPolyline: (out: Cell) => {
          const pts = many(stage, 'Next point of polyline. Press Enter when done');
          if (!pts || pts.length < 2) return called(stage);
          out.v = new Polyline(pts.map((p) => [...p] as [number, number, number]));
          return result('Success');
        },
        GetCircle: (out: Cell) =>
          two(stage, ['Centre of circle', 'Radius'], (a, b) => {
            const plane = stage.doc?.$plane() as Plane;
            plane.Origin = new Point3d(...a) as never;
            out.v = new Circle(plane as never, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) as never);
          }),
        GetPlane: (out: Cell) => {
          const p = now().later(() => stage.ask().point('Origin', { from: null, optional: false, words: [], along: null, preview: null, number: false }));
          if (!p || !('p' in p)) return called(stage);
          const plane = stage.doc?.$plane() as Plane;
          plane.Origin = new Point3d(...p.p) as never;
          out.v = plane;
          return result('Success');
        },
        GetRectangle: (...a: unknown[]) => {
          const out = a.at(-1) as Cell;
          return two(stage, ['First corner', 'Other corner'], (p, q) => {
            out.v = [new Point3d(...p), new Point3d(q[0], p[1], p[2]), new Point3d(...q), new Point3d(p[0], q[1], p[2])];
          });
        },
        GetBox: (...a: unknown[]) => {
          const out = a[0] as Cell;
          const at = (prompt: string, from: V3 | null, along: V3 | null = null) => {
            const p = now().later(() => stage.ask().point(prompt, { from, optional: false, words: [], along, preview: null, number: false }));
            return p && 'p' in p ? p.p : null;
          };
          const p = at('First corner of base', null);
          const q = p && at('Other corner of base', p);
          const plane = stage.doc?.$plane() as Plane;
          const r = q && at('Height', q, plane.z);
          if (!p || !q || !r) return called(stage);
          plane.o = [...p];
          const [u, v] = [toPlane(plane, [...q]), toPlane(plane, [...r])];
          const c = [
            [0, 0, 0],
            [u[0], 0, 0],
            [u[0], u[1], 0],
            [0, u[1], 0],
          ].flatMap((x) => [x]);
          const up = (h: number) => c.map((x) => new Point3d(...fromPlane(plane, [x[0] as number, x[1] as number, h])));
          // As its eight corners, or as a box, whichever is asked for.
          const corners = [...up(0), ...up(v[2])];
          out.v =
            a.length > 1
              ? new Box(plane, new Interval(Math.min(0, u[0]), Math.max(0, u[0])), new Interval(Math.min(0, u[1]), Math.max(0, u[1])), new Interval(Math.min(0, v[2]), Math.max(0, v[2])))
              : corners;
          return result('Success');
        },
        GetArc: (out: Cell) => {
          const pts = ['Start of arc', 'End of arc', 'Point on arc'].map((prompt) =>
            now().later(() => stage.ask().point(prompt, { from: null, optional: false, words: [], along: null, preview: null, number: false })),
          );
          if (pts.some((p) => !p || !('p' in p))) return called(stage);
          const [p, q, m] = pts.map((x) => new Point3d(...(x as { p: V3 }).p));
          out.v = makeArc([p, m, q]);
          return result('Success');
        },
        GetView: (_prompt: unknown, out: Cell) => {
          out.v = stage.doc?.Views.ActiveView ?? null;
          return result(out.v ? 'Success' : 'Failure');
        },
        InGet: () => false,
        InGetPoint: () => false,
      },
    },
    {
      name: 'RhinoApp',
      is: () => false,
      own: {
        RunScript: (line: unknown, ..._a: unknown[]) => {
          const d = stage.doc;
          return d ? now().later(() => d.$desk.run(text(typeof line === 'number' ? _a[0] : line))) : false;
        },
        ExecuteCommand: (_d: unknown, line: unknown) => {
          const d = stage.doc;
          return result(d && now().later(() => d.$desk.run(text(line))) ? 'Success' : 'Failure');
        },
        SetCommandPrompt: () => undefined,
        SetCommandPromptMessage: () => undefined,
        ClearCommandHistoryWindow: () => undefined,
        CommandHistoryWindowText: '',
        CommandPrompt: '',
        Wait: () => undefined,
        ExeVersion: 8,
        SchemeName: '',
        IsRunningHeadless: false,
        IsClosing: false,
        IsExiting: false,
        CurrentRhinoId: NO_ID,
        MainWindowHandle: () => 0,
        MainApplicationWindow: null,
        SendKeystrokes: () => undefined,
        Exit: () => undefined,
        GetPlugInObject: () => null,
        OutputDebugString: () => undefined,
        EscapeKeyPressed: null,
        get Version() {
          return '8.0.0.0';
        },
      },
    },
    {
      name: 'Dialogs',
      is: () => false,
      own: {
        ShowMessageBox: (message: unknown, title?: unknown, ..._a: unknown[]) => {
          stage.ask().tell(title ? `${text(title)}: ${text(message)}` : text(message));
          return new NetEnum('DialogResult', 'OK', 1);
        },
        ShowTextDialog: (message: unknown, title?: unknown) => stage.ask().tell(title ? `${text(title)}: ${text(message)}` : text(message)),
        ShowEditBox: (title: unknown, message: unknown, standard: unknown, _lines: unknown, out: Cell) => {
          const r = now().later(() => stage.ask().text(`${text(title)}: ${text(message)}`, text(standard)));
          if (r) out.v = r.s;
          return r !== null;
        },
        ShowNumberBox: (title: unknown, message: unknown, out: Cell, low?: unknown, high?: unknown) => {
          const r = now().later(() =>
            stage.ask().number(`${text(title)}: ${text(message)}`, Number(out.v), { min: low === undefined ? null : Number(low), max: high === undefined ? null : Number(high), words: [] }),
          );
          if (r && 'n' in r) out.v = r.n;
          return r !== null;
        },
        ShowListBox: (title: unknown, message: unknown, list: unknown, chosen?: unknown) => {
          const all = each(list);
          const words = all.map(text);
          const r = now().later(() => stage.ask().choice(`${text(title)}: ${text(message)}`, words, chosen === undefined || chosen === null ? (words[0] as string) : text(chosen)));
          return r ? (all[words.indexOf(r.word)] ?? null) : null;
        },
        ShowComboListBox: (title: unknown, message: unknown, list: unknown) => {
          const all = each(list);
          const words = all.map(text);
          const r = now().later(() => stage.ask().choice(`${text(title)}: ${text(message)}`, words, words[0] as string));
          return r ? (all[words.indexOf(r.word)] ?? null) : null;
        },
        ShowColorDialog: (out: Cell, ..._a: unknown[]) => {
          const r = now().later(() => stage.ask().colour((out.v as Color).$text()));
          if (r) out.v = COLOURS(r.s);
          return r !== null;
        },
        ShowSelectLayerDialog: (out: Cell, title: unknown, ..._a: unknown[]) => {
          const names = stage.doc?.$desk.layers().map((l) => l.name) ?? [];
          const r = now().later(() => stage.ask().choice(text(title), names, stage.doc?.$desk.layer() ?? (names[0] as string)));
          if (r) out.v = names.indexOf(r.word);
          return r !== null;
        },
        KillSplash: () => undefined,
        SetCustomColorDialog: () => undefined,
      },
    },
  ];
  const scale: Special = () => (a, b) => (METRES[text(a)] ?? 1) / (METRES[text(b)] ?? 1);
  return {
    types,
    specials: {
      'RhinoMath.UnitScale': scale,
      'GetBaseClass.AddOptionEnumList': (t, glue) => (g, name, v, _list) => {
        const all = Object.values(glue.u.host((t.own[0] as { n: string }).n)?.own ?? {}).filter((x): x is NetEnum => x instanceof NetEnum);
        const names = t.own[0]?.il ? t.own[0].il.fields.filter((f) => f.isLiteral).map((f) => f.name) : all.map((e) => e.name);
        return (g as Getter).$enumList(name, names, Math.max(0, names.indexOf(text(v))));
      },
      'RhinoObject.get_Attributes': () => (o) => (o as DocObject).Attributes,
      'RhinoDoc.op_Equality': () => (a, b) => equal(a, b),
      'Transform.op_Equality': () => (a, b) => a instanceof Transform && equal(a, b),
    },
  };
}
export class Pairing extends Net {
  readonly $n = 'LocalizeStringPair';
  constructor(
    readonly English: string,
    readonly Local: string,
  ) {
    super();
  }
  override ToString(): string {
    return this.English;
  }
}
const called = (stage: Stage): NetEnum => {
  stage.off = true;
  return result('Cancel');
};
function quick(g: Getter & { Get(): NetEnum }, prompt: unknown, nothing: unknown, take: (g: Getter) => void): NetEnum {
  g.SetCommandPrompt(prompt);
  g.AcceptNothing(nothing);
  const r = g.Get();
  if (r.name !== 'Cancel' && r.name !== 'Nothing') take(g);
  return g.CommandResult();
}
function number(stage: Stage, whole: boolean, prompt: unknown, nothing: unknown, out: Cell, low?: unknown, high?: unknown): NetEnum {
  const g = new GetNumber(stage, whole);
  g.SetDefaultNumber(out.v);
  if (low !== undefined) g.SetLowerLimit(low, false);
  if (high !== undefined) g.SetUpperLimit(high, false);
  return quick(g, prompt, nothing, () => {
    out.v = g.Number();
  });
}
function two(stage: Stage, prompts: readonly [string, string], take: (a: V3, b: V3) => void): NetEnum {
  const at = (prompt: string, from: V3 | null) => {
    const p = now().later(() => stage.ask().point(prompt, { from, optional: false, words: [], along: null, preview: null, number: false }));
    return p && 'p' in p ? p.p : null;
  };
  const a = at(prompts[0], null);
  const b = a && at(prompts[1], a);
  if (!a || !b) return called(stage);
  take(a, b);
  return result('Success');
}
function many(stage: Stage, prompt: string): V3[] | null {
  const pts: V3[] = [];
  for (;;) {
    const from = pts.at(-1) ?? null;
    const p = now().later(() => stage.ask().point(pts.length ? prompt : 'Start of polyline', { from, optional: pts.length > 1, words: [], along: null, preview: null, number: false }));
    if (!p) return null;
    if (!('p' in p)) return pts;
    pts.push(p.p);
  }
}
