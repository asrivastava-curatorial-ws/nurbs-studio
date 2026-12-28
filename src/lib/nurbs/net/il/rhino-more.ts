/**
 * More of Rhino for plugins: blocks and materials, lights, views kept by name, the lists of
 * patterns and styles, commands that only select or move things, what is drawn over the model,
 * a plugin's own kinds of object, and Rhino's own settings.
 */
import { applyMatrix, type Matrix, multiply, type Vec3 } from '../../core';
import { PATTERNS } from '../../hatch-patterns';
import type { Material as ModelMaterial } from '../../model';
import { BoundingBox, Brep, brepOf, Color, Curve, Mesh, type MeshingParameters, matrix, meshed, now, Plane, Point3d, PointObject, Shape, Transform, Vector3d, xyz } from '../geometry';
import { give } from '../kinds';
import { settings as meshSettings } from '../more-meshes';
import { InstanceReference, type Light } from '../more-things';
import { composite, Dict, each, fail, type HostType, makeEnum, Net, NetEnum, text } from '../runtime';
import type { Special } from './glue';
import { toGraph } from './grasshopper';
import {
  Attributes,
  type BlockLook,
  type BlockPart,
  blockId,
  COLOURS,
  CommandBase,
  DocObject,
  Document,
  DrawArgs,
  type Drawn,
  type Eye,
  GetObject,
  GetPoint,
  idOf,
  NO_ID,
  type ObjectFilter,
  ObjectTable,
  ObjRef,
  Pen,
  result,
  type Stage,
  ViewTable,
} from './rhino';
import { Hollow } from './soft';
import type { IlObject } from './vm';

type Fn = (...a: unknown[]) => unknown;
type Cell = { v: unknown };
/** A thing of the app's behind one of a plugin's own making. */
const rooted = (x: unknown): unknown => (x !== null && typeof x === 'object' && '$h' in x ? (x as { $h: unknown }).$h : x);
const missing = (what: string, i: unknown): never => fail('ArgumentOutOfRangeException', `There is no ${what} ${text(i)}.`) as never;

/* ------------------------------------------------------------------ blocks -- */

/** A thing inside a block: it is in the document only by way of the block. */
class Inner extends DocObject {
  constructor(
    doc: Document,
    private readonly part: BlockPart,
  ) {
    super(doc, part.look, doc.types);
  }
  protected override read(): unknown {
    const { instance, v } = this.part;
    if (instance) return new InstanceReference(blockId(instance.block), new Transform(instance.matrix));
    const x = v === null ? null : this.Document.$shape(v);
    return x;
  }
  override get IsInstanceDefinitionGeometry(): boolean {
    return true;
  }
  $instance(): BlockPart['instance'] {
    return this.part.instance;
  }
}
export class Definition extends Net {
  readonly $n = 'InstanceDefinition';
  constructor(
    private readonly doc: Document,
    readonly $b: BlockLook,
    readonly Index: number,
  ) {
    super();
  }
  override $eq(o: unknown): boolean {
    return o instanceof Definition && o.$b.name === this.$b.name;
  }
  get Name(): string {
    return this.$b.name;
  }
  get Id(): string {
    return blockId(this.$b.name);
  }
  get Description(): string {
    return this.$b.about;
  }
  get Url(): string {
    return '';
  }
  get SourceArchive(): string {
    return this.$b.file ?? '';
  }
  get IsLinkedType(): boolean {
    return this.$b.file !== null;
  }
  get IsDeleted(): boolean {
    return !this.doc.$desk.blocks().some((b) => b.name === this.$b.name);
  }
  get IsReference(): boolean {
    return false;
  }
  get IsTenuous(): boolean {
    return false;
  }
  get ObjectCount(): number {
    return this.$b.parts.length;
  }
  GetObjects(): unknown[] {
    return this.$b.parts.map((p) => new Inner(this.doc, p));
  }
  Object(i: unknown): unknown {
    return this.GetObjects()[Number(i)] ?? null;
  }
  GetObjectIds(): string[] {
    return this.$b.parts.map((p) => p.look.id);
  }
  /** Where it is placed: in the model (0), or there and in other blocks too. */
  GetReferences(_where: unknown): unknown[] {
    const { $desk } = this.doc;
    return $desk
      .objects()
      .filter((o) => o.kind === 'instance' && $desk.instance(o.id)?.block === this.$b.name)
      .map((o) => this.doc.$wrap(o));
  }
  GetContainers(): unknown[] {
    return tableOf(this.doc)
      .$all()
      .filter((d) => d.$b.parts.some((p) => p.instance?.block === this.$b.name));
  }
  InUse(_where: unknown): boolean {
    return this.GetReferences(0).length > 0;
  }
  UseCount(top?: unknown, nested?: unknown): number {
    const [a, b] = [this.GetReferences(0).length, this.GetContainers().length];
    if (top) (top as Cell).v = a;
    if (nested) (nested as Cell).v = b;
    return a + b;
  }
  UsesDefinition(i: unknown): number {
    const other = tableOf(this.doc).$all()[Number(i)];
    const deep = (d: Definition, level: number): number => {
      if (other && d.$b.name === other.$b.name) return level;
      for (const p of d.$b.parts) {
        const inner = p.instance && tableOf(this.doc).Find(p.instance.block);
        const at = inner ? deep(inner, level + 1) : 0;
        if (at) return at;
      }
      return 0;
    };
    return deep(this, 1);
  }
  UsesLayer(i: unknown): boolean {
    const name = this.doc.$desk.layers()[Number(i)]?.name;
    return this.$b.parts.some((p) => p.look.layer === name);
  }
  override ToString(): string {
    return this.$b.name;
  }
}
export class DefinitionTable extends Net {
  readonly $n = 'InstanceDefinitionTable';
  constructor(private readonly doc: Document) {
    super();
  }
  $all(): Definition[] {
    return this.doc.$desk.blocks().map((b, i) => new Definition(this.doc, b, i));
  }
  $each(): unknown[] {
    return this.$all();
  }
  $get(i: unknown): Definition {
    return this.$all()[Number(i)] ?? missing('block', i);
  }
  get Document(): Document {
    return this.doc;
  }
  get Count(): number {
    return this.doc.$desk.blocks().length;
  }
  get ActiveCount(): number {
    return this.Count;
  }
  GetList(_ignore: unknown): unknown[] {
    return this.$all();
  }
  Find(name: unknown, ..._a: unknown[]): Definition | null {
    const s = text(name).replace(/^block:/, '');
    return this.$all().find((d) => d.$b.name.toLowerCase() === s.toLowerCase()) ?? null;
  }
  FindId(id: unknown): Definition | null {
    return this.Find(id);
  }
  FindName(name: unknown): Definition | null {
    return this.Find(name);
  }
  InstanceDefinitionIndex(id: unknown, _ignore: unknown): number {
    return this.Find(id)?.Index ?? -1;
  }
  Add(name: unknown, about: unknown, ...a: unknown[]): number {
    // (An address and its name may stand between; then the point, the shapes, their looks.)
    const at = a.findIndex((x) => x instanceof Point3d);
    const [base, shapes, looks] = [a[at], a[at + 1], a[at + 2]];
    // (Asked once: when this call is made again, the block it makes is there.)
    if (now().told(() => this.Find(name) !== null) && a[at + 3] !== true) return -1;
    return this.put(text(name), about === null ? '' : text(about), xyz(base), shapes, looks) ? (this.Find(name)?.Index ?? -1) : -1;
  }
  private put(name: string, about: string, base: Vec3, shapes: unknown, looks: unknown): boolean {
    const list = (shapes instanceof Shape ? [shapes] : each(shapes)) as unknown[];
    const worn = looks === undefined || looks === null ? [] : looks instanceof Attributes ? [looks] : (each(looks) as Attributes[]);
    const edit = this.doc.$edit();
    const parts = list.map((g, i) => ({
      v: toGraph(g),
      look: worn[i]?.$look(this.doc) ?? {},
      instance: g instanceof InstanceReference ? { block: text(g.ParentIdefId).replace(/^block:/, ''), matrix: matrix(g.Xform as Transform) } : null,
    }));
    return now().later(() => edit.block(name, about, base, parts));
  }
  Modify(which: unknown, name: unknown, about: unknown, ..._a: unknown[]): boolean {
    const d = which instanceof Definition ? which : this.$get(which);
    this.doc.$edit().renameBlock(d.$b.name, text(name), about === null ? '' : text(about));
    return true;
  }
  ModifyGeometry(i: unknown, shapes: unknown, looks?: unknown): boolean {
    const d = this.$get(i);
    return this.put(d.$b.name, d.$b.about, [0, 0, 0], shapes, looks);
  }
  Delete(which: unknown, instances: unknown = true, _quiet?: unknown): boolean {
    const d = which instanceof Definition ? which : this.$get(which);
    return this.doc.$edit().dropBlock(d.$b.name, instances !== false);
  }
  Purge(i: unknown): boolean {
    return this.Delete(i, true);
  }
  PurgeUnused(): number {
    const idle = this.$all().filter((d) => !d.InUse(0) && !d.GetContainers().length);
    for (const d of idle) this.Delete(d, false);
    return idle.length;
  }
  GetUnusedInstanceDefinitionName(root: unknown = 'Block', first: unknown = 1): string {
    for (let i = Number(first); ; i++) {
      const name = `${text(root)} ${String(i).padStart(2, '0')}`;
      if (!this.Find(name)) return name;
    }
  }
}
const TABLES = new WeakMap<Document, DefinitionTable>();
const tableOf = (d: Document): DefinitionTable => {
  let t = TABLES.get(d);
  if (!t) {
    t = new DefinitionTable(d);
    TABLES.set(d, t);
  }
  return t;
};
/** Everything placed by an instance, down through blocks in blocks, each with the way it is moved. */
function piecesOf(doc: Document, block: string, m: Matrix, through: boolean, out: { o: Inner; m: Matrix }[] = [], depth = 0): { o: Inner; m: Matrix }[] {
  const d = tableOf(doc).Find(block);
  if (!d || depth > 40) return out;
  for (const p of d.$b.parts) {
    if (p.instance && through) piecesOf(doc, p.instance.block, multiply(m, p.instance.matrix), true, out, depth + 1);
    else out.push({ o: new Inner(doc, p), m });
  }
  return out;
}
give(DocObject, {
  /** For a block placed in the model: how it is moved, where it stands, and which block it is. */
  $placed(): { readonly block: string; readonly matrix: Matrix } | null {
    return this instanceof Inner ? this.$instance() : this.$o.kind === 'instance' ? this.Document.$desk.instance(this.$o.id) : null;
  },
  get InstanceXform(): Transform {
    return new Transform((this as unknown as { $placed(): { matrix: Matrix } | null }).$placed()?.matrix);
  },
  get InsertionPoint(): Point3d {
    const m = (this as unknown as { $placed(): { matrix: Matrix } | null }).$placed()?.matrix;
    return new Point3d(...(m ? applyMatrix(m, [0, 0, 0]) : ([0, 0, 0] as Vec3)));
  },
  get InstanceDefinition(): Definition | null {
    const x = (this as unknown as { $placed(): { block: string } | null }).$placed();
    return x ? tableOf(this.Document).Find(x.block) : null;
  },
  UsesDefinition(i: unknown, level: unknown): boolean {
    const own = (this as unknown as { InstanceDefinition: Definition | null }).InstanceDefinition;
    const at = own?.UsesDefinition(i) ?? 0;
    (level as Cell).v = at;
    return at > 0;
  },
  GetSubObjects(): unknown[] {
    const x = (this as unknown as { $placed(): { block: string; matrix: Matrix } | null }).$placed();
    return x ? piecesOf(this.Document, x.block, x.matrix, false).map((p) => p.o) : [];
  },
  Explode(...a: unknown[]): void {
    const x = (this as unknown as { $placed(): { block: string; matrix: Matrix } | null }).$placed();
    const outs = a.filter((v): v is Cell => v !== null && typeof v === 'object');
    const list = x ? piecesOf(this.Document, x.block, x.matrix, a.filter((v) => typeof v === 'boolean').at(-1) === true) : [];
    const [pieces, looks, moves] = outs.slice(-3) as [Cell, Cell, Cell];
    pieces.v = list.map((p) => p.o);
    looks.v = list.map((p) => p.o.Attributes);
    moves.v = list.map((p) => new Transform(p.m));
  },
  get LightGeometry(): unknown {
    return this.Geometry;
  },
  DuplicateLightGeometry(): unknown {
    return this.DuplicateGeometry();
  },
  get HatchGeometry(): unknown {
    return this.Geometry;
  },
  get TextGeometry(): unknown {
    return this.Geometry;
  },
  get AnnotationGeometry(): unknown {
    return this.Geometry;
  },
  get DisplayText(): string {
    return text((this.Geometry as { PlainText?: string } | null)?.PlainText ?? '');
  },
  get ExtrusionGeometry(): unknown {
    return this.Geometry;
  },
  get SurfaceGeometry(): unknown {
    return this.Geometry;
  },
  get SubDGeometry(): unknown {
    return this.Geometry;
  },
  get HasUserData(): boolean {
    return userOf(this.$o.id).Count > 0;
  },
  get UserData(): UserDataList {
    return userOf(this.$o.id);
  },
  get UserDictionary(): unknown {
    return (this.Geometry as { UserDictionary?: unknown } | null)?.UserDictionary ?? null;
  },
  get IsDeletable(): boolean {
    return !this.$o.locked;
  },
  get GroupCount(): number {
    return this.$o.group === null ? 0 : 1;
  },
  GetGroupList(): number[] | null {
    return this.Attributes.GetGroupList();
  },
  get HasDynamicTransform(): boolean {
    return false;
  },
  get HasHistoryRecord(): boolean {
    return false;
  },
  HasHistoryRecord_(): boolean {
    return false;
  },
  HistoryParents(): unknown[] {
    return [];
  },
  HistoryChildren(): unknown[] {
    return [];
  },
  UnselectAllSubObjects(): number {
    return 0;
  },
  GetSelectedSubObjects(): unknown[] {
    return [];
  },
  GetHighlightedSubObjects(): unknown[] {
    return [];
  },
  SelectSubObject(..._a: unknown[]): number {
    return 0;
  },
  get GripsOn(): boolean {
    return false;
  },
  set GripsOn(_on: unknown) {
    // Control points are shown by PointsOn, for what is selected.
  },
  GetGrips(): unknown[] {
    return [];
  },
  GetRenderMeshParameters(_standard?: unknown): MeshingParameters {
    return this.Document.$meshing();
  },
  SetRenderMeshParameters(_p: unknown): boolean {
    return false;
  },
  MeshCount(..._a: unknown[]): number {
    return (this as unknown as { GetMeshes(k: unknown): unknown[] }).GetMeshes(0).length;
  },
  IsMeshable(_k: unknown): boolean {
    return ['brep', 'surface', 'subd', 'mesh'].includes(this.$o.kind);
  },
  GetMeshes(_kind: unknown): unknown[] {
    const g = this.Geometry;
    return g instanceof Mesh ? [g] : g instanceof Shape && ['brep', 'surface', 'subd'].includes(this.$o.kind) ? meshesOf(g) : [];
  },
  /** Zebra stripes and curvature are ways the window shows a thing (its Zebra and CurvatureAnalysis commands), not of single objects. */
  EnableVisualAnalysisMode(_mode: unknown, _on: unknown): boolean {
    return false;
  },
  InVisualAnalysisMode(_mode?: unknown): boolean {
    return false;
  },
  GetActiveVisualAnalysisModes(): unknown[] {
    return [];
  },
  GetMaterial(..._a: unknown[]): Material {
    const m = this.$o.material;
    return m ? Material.of(m, this.Document.$materialIndex(m)) : new Material();
  },
  get RenderMaterial(): Hollow {
    return new Hollow('RenderMaterial');
  },
  MemoryEstimate(): number {
    return 1000;
  },
  Dispose(): void {
    // Nothing is held.
  },
});
const meshesOf = (g: Shape): Mesh[] => [meshed(brepOf(g))];

/* -------------------------------------------------------------- user data -- */

/** What a plugin hangs on objects, of a kind of its own; it lasts while the program runs. */
export class UserData extends Net {
  readonly $n = 'UserData';
  $of?: IlObject;
  Transform: unknown = new Transform();
  get Description(): string {
    return 'RhinoCommon UserData';
  }
  get ShouldWrite(): boolean {
    return false;
  }
  OnTransform(x: unknown): void {
    this.Transform = (x as Transform).$op('*', x, this.Transform) ?? this.Transform;
  }
  OnDuplicate(_source: unknown): void {
    // It is the plugin's own to do.
  }
  Dispose(): void {
    // Nothing is held.
  }
}
export class UserDataList extends Net {
  readonly $n = 'UserDataList';
  readonly $a: unknown[] = [];
  get Count(): number {
    return this.$a.length;
  }
  $each(): unknown[] {
    return this.$a;
  }
  $get(i: unknown): unknown {
    return this.$a[Number(i)] ?? missing('user data', i);
  }
  Add(d: unknown): boolean {
    this.$a.push(d);
    return true;
  }
  Remove(d: unknown): boolean {
    const i = this.$a.indexOf(d);
    if (i >= 0) this.$a.splice(i, 1);
    return i >= 0;
  }
  Purge(): void {
    this.$a.length = 0;
  }
}
const USER = new Map<string, UserDataList>();
const userOf = (id: string): UserDataList => {
  let l = USER.get(id);
  if (!l) {
    l = new UserDataList();
    USER.set(id, l);
  }
  return l;
};
const HUNG = new WeakMap<object, UserDataList>();
const hungOn = (o: object): UserDataList => {
  let l = HUNG.get(o);
  if (!l) {
    l = new UserDataList();
    HUNG.set(o, l);
  }
  return l;
};
give(Attributes, {
  get UserData(): UserDataList {
    return this.ObjectId === NO_ID ? hungOn(this) : userOf(this.ObjectId);
  },
  get HasUserData(): boolean {
    return (this as unknown as { UserData: UserDataList }).UserData.Count > 0;
  },
  get UserDictionary(): Dict {
    let d = WORDS.get(this);
    if (!d) {
      d = new Dict();
      WORDS.set(this, d);
    }
    return d;
  },
  Transform(_x: unknown): boolean {
    return true;
  },
  HasDisplayModeOverride(_v: unknown): boolean {
    return false;
  },
  get HasMapping(): boolean {
    return false;
  },
  CopyFrom(o: unknown): void {
    Object.assign(this, (o as Attributes).Duplicate());
  },
});
const WORDS = new WeakMap<object, Dict>();
give(Shape, {
  get UserData(): UserDataList {
    return hungOn(this);
  },
});

/* -------------------------------------------------------------- materials -- */

const hex = (c: unknown): string => (c as Color).$text().slice(0, 7);
export class Material extends Net {
  readonly $n = 'Material';
  Name: unknown = '';
  DiffuseColor: unknown = new Color(255, 201, 207, 214);
  AmbientColor: unknown = new Color(255, 0, 0, 0);
  EmissionColor: unknown = new Color(255, 0, 0, 0);
  SpecularColor: unknown = new Color(255, 255, 255, 255);
  ReflectionColor: unknown = new Color(255, 255, 255, 255);
  TransparentColor: unknown = new Color(255, 255, 255, 255);
  Transparency: unknown = 0;
  Shine: unknown = 0;
  Reflectivity: unknown = 0;
  ReflectionGlossiness: unknown = 0;
  RefractionGlossiness: unknown = 0;
  IndexOfRefraction: unknown = 1;
  FresnelReflections: unknown = false;
  FresnelIndexOfRefraction: unknown = 1.56;
  DisableLighting: unknown = false;
  AlphaTransparency: unknown = false;
  RenderPlugInId: unknown = NO_ID;
  RenderMaterialInstanceId: unknown = NO_ID;
  MaterialIndex = -1;
  $doc: Document | null = null;
  $was: ModelMaterial | null = null;
  static of(m: ModelMaterial, i: number, doc: Document | null = null): Material {
    const x = new Material();
    const c = COLOURS(m.colour);
    Object.assign(x, { Name: m.name ?? '', DiffuseColor: c, Transparency: m.clear ?? 0, Shine: (1 - m.rough) * 255, Reflectivity: m.metal, MaterialIndex: i, $doc: doc, $was: m });
    if (m.glow) x.EmissionColor = c;
    return x;
  }
  $material(name: string): ModelMaterial {
    const glow = this.EmissionColor as Color;
    return {
      ...(this.$was ?? {}),
      colour: hex(this.DiffuseColor),
      metal: Math.max(0, Math.min(1, Number(this.Reflectivity))),
      rough: Math.max(0, Math.min(1, 1 - Number(this.Shine) / 255)),
      name: text(this.Name) || name,
      ...(Number(this.Transparency) > 0 ? { clear: Math.min(1, Number(this.Transparency)) } : {}),
      ...(glow.R + glow.G + glow.B > 0 ? { glow: Math.max(glow.R, glow.G, glow.B) / 255 } : {}),
    };
  }
  get Id(): string {
    return `material:${text(this.Name)}`;
  }
  get IsDeleted(): boolean {
    return false;
  }
  get IsReference(): boolean {
    return false;
  }
  get IsDefaultMaterial(): boolean {
    return this.MaterialIndex < 0;
  }
  get IsPhysicallyBased(): boolean {
    return false;
  }
  get PreviewColor(): unknown {
    return this.DiffuseColor;
  }
  CopyFrom(o: unknown): void {
    const { MaterialIndex, $doc } = this;
    Object.assign(this, o, { MaterialIndex, $doc });
  }
  Default(): void {
    this.CopyFrom(new Material());
  }
  CommitChanges(): boolean {
    if (!this.$doc || this.MaterialIndex < 0) return false;
    this.$doc.$setMaterial(this.MaterialIndex, this.$material(`Material ${this.MaterialIndex + 1}`));
    return true;
  }
  /** Pictures come from files, which are out of reach. */
  SetBitmapTexture(..._a: unknown[]): boolean {
    return false;
  }
  SetBumpTexture(..._a: unknown[]): boolean {
    return false;
  }
  SetEnvironmentTexture(..._a: unknown[]): boolean {
    return false;
  }
  SetTransparencyTexture(..._a: unknown[]): boolean {
    return false;
  }
  GetBitmapTexture(): null {
    return null;
  }
  GetBumpTexture(): null {
    return null;
  }
  GetTextures(): unknown[] {
    return [];
  }
  Dispose(): void {
    // Nothing is held.
  }
}
export class MaterialTable extends Net {
  readonly $n = 'MaterialTable';
  constructor(private readonly doc: Document) {
    super();
  }
  $each(): unknown[] {
    return this.doc.$materials().map((m, i) => Material.of(m, i, this.doc));
  }
  $get(i: unknown): Material {
    const m = this.doc.$material(Number(i));
    return m ? Material.of(m, Number(i), this.doc) : missing('material', i);
  }
  get Count(): number {
    return this.doc.$materials().length;
  }
  get CurrentMaterialIndex(): number {
    return -1;
  }
  FindIndex(i: unknown): Material | null {
    return this.doc.$material(Number(i)) ? this.$get(i) : null;
  }
  Add(m?: unknown, _reference?: unknown): number {
    const i = this.Count;
    this.doc.$setMaterial(i, (m instanceof Material ? m : new Material()).$material(`Material ${i + 1}`));
    return i;
  }
  Find(x: unknown, _ignore?: unknown): number {
    const name = x instanceof Material ? text(x.Name) : text(x).replace(/^material:/, '');
    return this.doc.$materials().findIndex((m) => (m.name ?? '').toLowerCase() === name.toLowerCase());
  }
  Modify(m: unknown, i: unknown, _quiet?: unknown): boolean {
    this.doc.$setMaterial(Number(i), (m as Material).$material(this.doc.$material(Number(i))?.name ?? `Material ${Number(i) + 1}`));
    return true;
  }
  ResetMaterial(i: unknown): boolean {
    return this.Modify(new Material(), i);
  }
  DeleteAt(_i: unknown): boolean {
    return false;
  }
}

/* ------------------------------------------------------------ other tables -- */

/** A list Rhino keeps with a document, of things that have a name. */
abstract class Table<X extends Net> extends Net {
  constructor(protected readonly doc: Document) {
    super();
  }
  abstract $all(): X[];
  $each(): unknown[] {
    return this.$all();
  }
  $get(i: unknown): X {
    return this.$all()[Number(i)] ?? missing('entry', i);
  }
  get Document(): Document {
    return this.doc;
  }
  get Count(): number {
    return this.$all().length;
  }
  get ActiveCount(): number {
    return this.Count;
  }
  $named(name: unknown): number {
    return this.$all().findIndex((x) => text((x as unknown as { Name: unknown }).Name).toLowerCase() === text(name).toLowerCase());
  }
  FindIndex(i: unknown): X | null {
    return this.$all()[Number(i)] ?? null;
  }
  FindName(name: unknown, ..._a: unknown[]): X | null {
    return this.$all()[this.$named(name)] ?? null;
  }
}
export class LightTable extends Table<DocObject> {
  readonly $n = 'LightTable';
  $all(): DocObject[] {
    return this.doc.$desk
      .objects()
      .filter((o) => o.kind === 'light')
      .map((o) => this.doc.$wrap(o));
  }
  Add(l: unknown, a?: unknown): number {
    const id = this.doc.$edit().light((l as Light).$light(), { ...(a instanceof Attributes ? a.$look(this.doc) : {}), ...(text((l as Light).Name) ? { name: text((l as Light).Name) } : {}) });
    return this.$all().findIndex((o) => o.$o.id === id);
  }
  Modify(which: unknown, l: unknown): boolean {
    const o = typeof which === 'string' ? this.$all().find((x) => x.$o.id === which) : this.$all()[Number(which)];
    if (!o) return false;
    this.doc.$edit().light((l as Light).$light(), {}, o.$o.id);
    return true;
  }
  Delete(which: unknown, _quiet?: unknown): boolean {
    const o = which instanceof DocObject ? which : this.$all()[Number(which)];
    if (o) this.doc.$edit().remove([o.$o.id]);
    return Boolean(o);
  }
  Find(id: unknown, _ignore?: unknown): number {
    return this.$all().findIndex((o) => o.$o.id === text(id));
  }
  get Sun(): Hollow {
    return new Hollow('Sun');
  }
  get Skylight(): Hollow {
    return new Hollow('Skylight');
  }
}
/** A view that is kept under a name; or how the one worked in stands. */
export class ViewInfo extends Net {
  readonly $n = 'ViewInfo';
  constructor(
    public Name: string,
    readonly $eye: Eye,
  ) {
    super();
  }
  get Viewport(): ViewportInfo {
    return new ViewportInfo(this.$eye);
  }
}
export class ViewportInfo extends Net {
  readonly $n = 'ViewportInfo';
  constructor(private e: Eye) {
    super();
  }
  get CameraLocation(): Point3d {
    return new Point3d(...this.e.eye);
  }
  get TargetPoint(): Point3d {
    return new Point3d(...this.e.target);
  }
  get CameraDirection(): Vector3d {
    return new Vector3d(...(this.e.target.map((t, i) => t - (this.e.eye[i] as number)) as [number, number, number]));
  }
  get CameraUp(): Vector3d {
    return new Vector3d(...this.e.up);
  }
  get IsParallelProjection(): boolean {
    return this.e.parallel;
  }
  get IsPerspectiveProjection(): boolean {
    return !this.e.parallel;
  }
  get Camera35mmLensLength(): number {
    return this.e.lens;
  }
}
export class NamedViews extends Table<ViewInfo> {
  readonly $n = 'NamedViewTable';
  $all(): ViewInfo[] {
    return Object.entries(this.doc.$desk.views()).map(([name, e]) => new ViewInfo(name, e));
  }
  FindByName(name: unknown): number {
    return this.$named(name);
  }
  Add(v: unknown, _viewport?: unknown): number {
    const [name, eye] = v instanceof ViewInfo ? [v.Name, v.$eye] : [text(v), this.doc.$desk.view()];
    if (!eye) return -1;
    this.doc.$edit().nameView(name, eye);
    return this.$named(name);
  }
  Restore(i: unknown, ..._a: unknown[]): boolean {
    const v = this.$all()[Number(i)];
    if (v) this.doc.$desk.setView(v.$eye);
    return Boolean(v);
  }
  RestoreAnimated(i: unknown, ..._a: unknown[]): boolean {
    return this.Restore(i);
  }
  RestoreWithAspectRatio(i: unknown, ..._a: unknown[]): boolean {
    return this.Restore(i);
  }
  Rename(which: unknown, name: unknown): boolean {
    const v = this.$all()[typeof which === 'number' ? which : this.$named(which)];
    if (!v) return false;
    this.doc.$edit().nameView(v.Name, null);
    this.doc.$edit().nameView(text(name), v.$eye);
    return true;
  }
  Delete(which: unknown): boolean {
    const v = this.$all()[typeof which === 'number' ? which : this.$named(which)];
    if (v) this.doc.$edit().nameView(v.Name, null);
    return Boolean(v);
  }
}
/** A plane to draw on, with its name and grid. */
export class DrawingPlane extends Net {
  readonly $n = 'ConstructionPlane';
  GridSpacing: unknown = 1;
  SnapSpacing: unknown = 1;
  GridLineCount: unknown = 70;
  ThickLineFrequency: unknown = 5;
  DepthBuffered: unknown = true;
  ShowGrid: unknown = true;
  ShowAxes: unknown = true;
  ShowZAxis: unknown = false;
  constructor(
    public Plane: unknown,
    public Name: unknown = '',
  ) {
    super();
  }
}
export class NamedPlanes extends Table<DrawingPlane> {
  readonly $n = 'NamedConstructionPlaneTable';
  $all(): DrawingPlane[] {
    return Object.entries(this.doc.$desk.planes()).map(([name, p]) => new DrawingPlane(new Plane({ o: [...p.o], x: [...p.x], y: [...p.y], z: [...p.z] } as never), name));
  }
  Find(name: unknown): number {
    return this.$named(name);
  }
  Add(name: unknown, p: unknown): number {
    const q = p instanceof DrawingPlane ? (p.Plane as Plane) : (p as Plane);
    this.doc.$edit().namePlane(text(name), { o: q.o, x: q.x, y: q.y, z: q.z });
    return this.$named(name);
  }
  Delete(which: unknown): boolean {
    const v = this.$all()[typeof which === 'number' ? which : this.$named(which)];
    if (v) this.doc.$edit().namePlane(text(v.Name), null);
    return Boolean(v);
  }
}
class Named extends Net {
  constructor(
    override readonly $n: string,
    readonly Name: string,
    readonly Index: number,
    readonly Description = '',
  ) {
    super();
  }
  get Id(): string {
    return `${this.$n}:${this.Name}`;
  }
  get IsDeleted(): boolean {
    return false;
  }
  get IsReference(): boolean {
    return false;
  }
  get FillType(): number {
    return this.Index === 0 ? 0 : 1;
  }
  get PatternName(): string {
    return this.Name;
  }
}
export class HatchPatterns extends Table<Named> {
  readonly $n = 'HatchPatternTable';
  CurrentHatchPatternIndex: unknown = 0;
  $all(): Named[] {
    return PATTERNS.map((p, i) => new Named('HatchPattern', p.name, i, p.description));
  }
  Find(name: unknown, _ignore?: unknown): number {
    return this.$named(name);
  }
}
const LINETYPES = ['Continuous', 'Hidden', 'Dashed', 'Center', 'Border', 'Dots', 'DashDot'];
export class Linetypes extends Table<Named> {
  readonly $n = 'LinetypeTable';
  $all(): Named[] {
    return LINETYPES.map((n, i) => new Named('Linetype', n, i));
  }
  Find(name: unknown, _ignore?: unknown): number {
    return typeof name === 'number' ? name : this.$named(name);
  }
  get ContinuousLinetypeName(): string {
    return 'Continuous';
  }
  get CurrentLinetypeIndex(): number {
    return 0;
  }
  LinetypeIndexForObject(o: unknown): number {
    return Math.max(0, Number((o as DocObject).Attributes.LinetypeIndex));
  }
  LoadDefaultLinetypes(..._a: unknown[]): number {
    return 0;
  }
}
/** How notes are written: Rhino's dimension style, as far as the app has one. */
export class NoteLook extends Net {
  readonly $n = 'DimensionStyle';
  Name: unknown = 'Default';
  Index = 0;
  TextHeight: unknown = 2.5;
  ArrowLength: unknown = 2.5;
  LeaderArrowLength: unknown = 2.5;
  CentermarkSize: unknown = 0.5;
  DimensionScale: unknown = 1;
  TextGap: unknown = 0.5;
  LengthResolution: unknown = 2;
  AngleResolution: unknown = 2;
  ExtensionLineExtension: unknown = 0.5;
  ExtensionLineOffset: unknown = 0.5;
  Font: unknown = null;
  get Id(): string {
    return `style:${text(this.Name)}`;
  }
}
export class NoteLooks extends Table<NoteLook> {
  readonly $n = 'DimStyleTable';
  private readonly one = new NoteLook();
  $all(): NoteLook[] {
    return [this.one];
  }
  get Current(): NoteLook {
    return this.one;
  }
  get CurrentDimensionStyle(): NoteLook {
    return this.one;
  }
  get CurrentDimensionStyleIndex(): number {
    return 0;
  }
  get CurrentId(): string {
    return this.one.Id;
  }
  Find(name: unknown, ..._a: unknown[]): NoteLook | null {
    return this.$named(name) >= 0 ? this.one : null;
  }
  FindRoot(_id: unknown, ..._a: unknown[]): NoteLook {
    return this.one;
  }
}
export class Fonts extends Net {
  readonly $n = 'FontTable';
  get Count(): number {
    return 1;
  }
  get CurrentIndex(): number {
    return 0;
  }
  FindOrCreate(..._a: unknown[]): number {
    return 0;
  }
}
/** How a render is set up; the app's own Render panel has it, and what is changed here is only read back here. */
export class RenderLook extends Net {
  readonly $n = 'RenderSettings';
  AmbientLight: unknown = new Color(255, 0, 0, 0);
  BackgroundColorTop: unknown = new Color(255, 160, 160, 160);
  BackgroundColorBottom: unknown = new Color(255, 160, 160, 160);
  BackgroundStyle: unknown = null;
  UseHiddenLights: unknown = false;
  DepthCue: unknown = false;
  FlatShade: unknown = false;
  RenderBackfaces: unknown = true;
  RenderPoints: unknown = false;
  RenderCurves: unknown = false;
  RenderIsoparams: unknown = false;
  RenderMeshEdges: unknown = false;
  RenderAnnotations: unknown = false;
  UseViewportSize: unknown = true;
  ScaleBackgroundToFit: unknown = false;
  TransparentBackground: unknown = false;
  ImageDpi: unknown = 72;
  ShadowmapLevel: unknown = 0;
  NamedView: unknown = '';
  SpecificViewport: unknown = '';
  Duplicate(): RenderLook {
    return Object.assign(new RenderLook(), this);
  }
}
const LOOKS = new WeakMap<Document, { render: unknown; style: unknown; notes: NoteLooks; hatches: HatchPatterns }>();
const lookOf = (d: Document) => {
  let l = LOOKS.get(d);
  if (!l) {
    l = { render: new RenderLook(), style: null, notes: new NoteLooks(d), hatches: new HatchPatterns(d) };
    LOOKS.set(d, l);
  }
  return l;
};
const STYLE = makeEnum('MeshingParameterStyle', ['None', 'Fast', 'Quality', 'Custom', 'PerObject'], [0, 1, 2, 9, 10]);
/** What a document has besides its objects, layers and groups. */
give(Document, {
  get InstanceDefinitions(): DefinitionTable {
    return tableOf(this);
  },
  get Materials(): MaterialTable {
    return new MaterialTable(this);
  },
  get Lights(): LightTable {
    return new LightTable(this);
  },
  get NamedViews(): NamedViews {
    return new NamedViews(this);
  },
  get NamedConstructionPlanes(): NamedPlanes {
    return new NamedPlanes(this);
  },
  get HatchPatterns(): HatchPatterns {
    return lookOf(this).hatches;
  },
  get Linetypes(): Linetypes {
    return new Linetypes(this);
  },
  get DimStyles(): NoteLooks {
    return lookOf(this).notes;
  },
  get Fonts(): Fonts {
    return new Fonts();
  },
  get RenderSettings(): unknown {
    return lookOf(this).render;
  },
  set RenderSettings(r: unknown) {
    lookOf(this).render = r;
  },
  get MeshingParameterStyle(): unknown {
    return lookOf(this).style ?? STYLE.own?.Fast;
  },
  set MeshingParameterStyle(s: unknown) {
    lookOf(this).style = s;
  },
  GetMeshingParameters(_style: unknown): MeshingParameters {
    return this.$meshing();
  },
  GetCurrentMeshingParameters(): MeshingParameters {
    return this.$meshing();
  },
  GetAnalysisMeshingParameters(): MeshingParameters {
    return meshSettings([]);
  },
  SetCustomMeshingParameters(p: unknown): void {
    this.$finely = p as MeshingParameters;
  },
  get Notes(): string {
    return '';
  },
  get ModelBasepoint(): Point3d {
    return new Point3d(0, 0, 0);
  },
  get ActiveSpace(): NetEnum {
    return new NetEnum('ActiveSpace', 'ModelSpace', 1);
  },
  get IsLocked(): boolean {
    return false;
  },
  get IsReadOnly(): boolean {
    return false;
  },
  get IsOpening(): boolean {
    return false;
  },
  get IsClosing(): boolean {
    return false;
  },
  get IsCommandRunning(): boolean {
    return true;
  },
  get IsSendingMail(): boolean {
    return false;
  },
  get InGet(): boolean {
    return false;
  },
  get IsCreating(): boolean {
    return false;
  },
  get UndoActive(): boolean {
    return false;
  },
  get RedoActive(): boolean {
    return false;
  },
  get CurrentUndoRecordSerialNumber(): number {
    return 1;
  },
  AddCustomUndoEvent(..._a: unknown[]): boolean {
    return true;
  },
  ClearRedoRecords(): void {
    // The steps are the person's own.
  },
  Undo(): boolean {
    return false;
  },
  Redo(): boolean {
    return false;
  },
  ExtractPreviewImage(): null {
    return null;
  },
  FormatNumber(n: unknown, ..._a: unknown[]): string {
    return Number(n).toFixed(this.$desk.precision());
  },
  Dispose(): void {
    // It is the window's.
  },
});

/* ------------------------------------------- the table of objects, wider -- */

/** What a plugin wants done again when what a thing was made from changes.  Things are made; they are not made again. */
class HistoryNote extends Net {
  constructor(override readonly $n: string) {
    super();
  }
  CopyOnReplaceObject: unknown = false;
  HistoryVersion = 0;
  SetHistoryVersion(v: unknown): boolean {
    this.HistoryVersion = Number(v);
    return true;
  }
  get Results(): unknown[] {
    return [];
  }
}
for (const k of [
  'Bool',
  'Bools',
  'Int',
  'Ints',
  'Double',
  'Doubles',
  'Point3d',
  'Point3ds',
  'Vector3d',
  'Vector3ds',
  'Transorm',
  'Transform',
  'Color',
  'Colors',
  'Guid',
  'Guids',
  'String',
  'Strings',
  'ObjRef',
  'Point3dOnObject',
  'Curve',
  'Surface',
  'Brep',
  'Mesh',
])
  (HistoryNote.prototype as unknown as Record<string, Fn>)[`Set${k}`] = () => true;
for (const k of ['Bool', 'Int', 'Ints', 'Double', 'Doubles', 'Point3d', 'Point3dOnObject', 'Vector3d', 'Transform', 'Color', 'Guid', 'Guids', 'String'])
  (HistoryNote.prototype as unknown as Record<string, Fn>)[`TryGet${k}`] = () => false;
for (const k of [
  'Point',
  'PointCloud',
  'Curve',
  'Line',
  'Polyline',
  'Arc',
  'Circle',
  'Ellipse',
  'Sphere',
  'Surface',
  'Brep',
  'Extrusion',
  'Mesh',
  'SubD',
  'Text',
  'TextDot',
  'Leader',
  'Hatch',
  'LinearDimension',
  'RadialDimension',
  'AngularDimension',
])
  (HistoryNote.prototype as unknown as Record<string, Fn>)[`UpdateTo${k}`] = () => false;
Object.assign(HistoryNote.prototype, { GetRhinoObjRef: () => null, UpdateResultArray: () => undefined, AppendHistoryResult: () => new HistoryNote('ReplayHistoryResult') });

/** An object of a kind of a plugin's own: in the model it is its plain shape. */
export class OwnObject extends Net {
  $of?: IlObject;
  $g: Shape | null;
  $id = NO_ID;
  Attributes: unknown = null;
  constructor(
    override readonly $n: string,
    a: readonly unknown[],
  ) {
    super();
    const g = a[0];
    this.$g = g instanceof Point3d ? new PointObject(xyz(g)) : g instanceof Shape ? ((g as unknown as { Duplicate?(): Shape }).Duplicate?.() ?? g) : null;
  }
  get Id(): string {
    return this.$id;
  }
  get Geometry(): Shape | null {
    return this.$g;
  }
  DuplicateGeometry(): unknown {
    return (this.$g as unknown as { Duplicate?(): unknown } | null)?.Duplicate?.() ?? this.$g;
  }
  SetCurve(c: unknown): Shape | null {
    const was = this.$g;
    this.$g = c as Shape;
    return was;
  }
  get UserData(): UserDataList {
    return hungOn(this);
  }
  ShortDescription(_many: unknown): string {
    return 'object';
  }
  CommitChanges(): boolean {
    return true;
  }
}
for (const [k, on] of [
  ['CurveGeometry', false],
  ['MeshGeometry', false],
  ['BrepGeometry', false],
  ['PointGeometry', false],
  ['SetMesh', true],
  ['SetBrep', true],
  ['SetPoint', true],
] as const)
  Object.defineProperty(
    OwnObject.prototype,
    k,
    on
      ? { configurable: true, value: OwnObject.prototype.SetCurve }
      : {
          configurable: true,
          get(this: OwnObject) {
            return this.$g;
          },
        },
  );
give(ObjectTable, {
  AddRhinoObject(x: unknown, ...a: unknown[]): void {
    const o = rooted(x) as OwnObject;
    const g = a.find((v): v is Shape => v instanceof Shape) ?? o.$g;
    if (!g) return;
    o.$g = g;
    o.$id = this.Add(g, o.Attributes);
  },
  AddInstanceObject(i: unknown, x: unknown, ...a: unknown[]): string {
    const d = this.Document as unknown as Document;
    const b = typeof i === 'number' ? tableOf(d).$all()[i] : null;
    return b ? this.Add(new InstanceReference(b.Id, x), ...a) : NO_ID;
  },
  AddOrderedPointCloud(..._a: unknown[]): string {
    return NO_ID;
  },
  FindByFilter(f: unknown): unknown[] {
    return (f as ObjectFilter).$of(this.Document);
  },
  FindByCrossingWindowRegion(..._a: unknown[]): unknown[] {
    return [];
  },
  FindByDrawColor(c: unknown, _lights: unknown): unknown[] {
    const want = hex(c);
    const d = this.Document as unknown as Document;
    const layers = new Map(d.$desk.layers().map((l) => [l.name, l.colour]));
    return (this.$each() as DocObject[]).filter((o) => (o.$o.colour ?? layers.get(o.$o.layer) ?? '#000000').slice(0, 7).toLowerCase() === want.toLowerCase());
  },
  GetFilteredObjects(f: unknown, ..._a: unknown[]): unknown[] {
    const refs = _a.at(-1) as Cell | undefined;
    const list = (f as ObjectFilter).$of(this.Document);
    if (refs && typeof refs === 'object') refs.v = list;
    return list;
  },
  Undelete(_x: unknown): boolean {
    return false;
  },
  Purge(x: unknown): boolean {
    return this.Delete(x, true) === true;
  },
  ObjectRef(id: unknown): ObjRef {
    return new ObjRef(this.Document, idOf(id));
  },
  get GripCount(): number {
    return 0;
  },
});
give(ViewTable, {
  RedrawEnabled_(): void {
    // Kept as a plain switch.
  },
  Add(..._a: unknown[]): null {
    // Views are laid out in the window (4View, SplitViewport…).
    return null;
  },
  FourViewLayout(_match: unknown): void {
    now().later(() => (this.ActiveView.Document as Document).$desk.run('4View'));
  },
  ThreeViewLayout(_match: unknown): void {
    now().later(() => (this.ActiveView.Document as Document).$desk.run('3View'));
  },
  DefaultViewLayout(): void {
    now().later(() => (this.ActiveView.Document as Document).$desk.run('4View'));
  },
});

/* ------------------------------------- commands that select, and that move -- */

/** A command that says of each object whether it is meant; Rhino selects them. */
export class Selecting extends CommandBase {
  TestLights: unknown = false;
  TestGrips: unknown = false;
  BeQuiet: unknown = false;
  constructor(stage: Stage) {
    super(stage, 'SelCommand');
  }
  RunCommand(doc: unknown, _mode?: unknown): NetEnum {
    const d = doc as Document;
    const { $of } = this;
    const list = (d.Objects.$each() as DocObject[]).filter((o) => !o.$o.locked && !o.$o.selected && $of?.$call('SelFilter', o) === true);
    if (list.length) d.Objects.Select(list.map((o) => o.Id));
    if (this.BeQuiet !== true) this.stage?.print(list.length === 0 ? 'No objects added to selection.\n' : `${list.length} object${list.length === 1 ? '' : 's'} added to selection.\n`);
    return result('Success');
  }
  SelFilter(_o: unknown): boolean {
    return false;
  }
  SelSubObjectFilter(..._a: unknown[]): boolean {
    return false;
  }
}
/** The objects that are to be moved, and how they are shown on the way. */
export class MoveList extends Net {
  readonly $n = 'TransformObjectList';
  readonly $list: DocObject[] = [];
  DisplayFeedbackEnabled: unknown = false;
  $shown: Transform | null = null;
  $each(): unknown[] {
    return this.$list;
  }
  get Count(): number {
    return this.$list.length;
  }
  get GripCount(): number {
    return 0;
  }
  get GripOwnerCount(): number {
    return 0;
  }
  Add(o: unknown): void {
    const x = o instanceof ObjRef ? o.Object() : (o as DocObject | null);
    if (x) this.$list.push(x);
  }
  AddObjects(go: unknown, _grips: unknown): number {
    for (const r of (go as GetObject).Objects()) this.Add(r);
    return this.$list.length;
  }
  Clear(): void {
    this.$list.length = 0;
  }
  ObjectArray(): unknown[] {
    return [...this.$list];
  }
  GripArray(): unknown[] {
    return [];
  }
  GripOwnerArray(): unknown[] {
    return [];
  }
  GetBoundingBox(regular: unknown, _grips: unknown): BoundingBox {
    return BoundingBox.of(regular === false ? [] : this.$list.flatMap((o) => (o.Geometry instanceof Shape ? o.Geometry.$reach() : [])));
  }
  UpdateDisplayFeedbackTransform(x: unknown): boolean {
    this.$shown = x as Transform;
    return true;
  }
  /** Lines and curves that stand for them while they move: solids by their edges. */
  $lines(): Curve[] {
    return this.$list.flatMap((o) => {
      const g = o.Geometry;
      if (g instanceof Curve) return [g];
      if (g instanceof Brep) return (g as unknown as { DuplicateEdgeCurves(): Curve[] }).DuplicateEdgeCurves().map((e) => new Curve(e.c));
      return [];
    });
  }
  Dispose(): void {
    // Nothing is held.
  }
}
export class Moving extends CommandBase {
  constructor(stage: Stage) {
    super(stage, 'TransformCommand');
  }
  SelectObjects(prompt: unknown, ...a: unknown[]): NetEnum {
    const g = new GetObject(this.stage as Stage);
    g.SetCommandPrompt(prompt);
    if (a.length > 1) g.GeometryFilter = a[0];
    const r = g.GetMultiple(1, 0);
    if (r.name === 'Object') (a.at(-1) as MoveList).AddObjects(g, false);
    return g.CommandResult();
  }
  TransformObjects(list: unknown, x: unknown, copy: unknown, _history: unknown): void {
    for (const o of (list as MoveList).$list) o.Document.Objects.Transform(o, x, copy !== true);
  }
  DuplicateObjects(list: unknown): void {
    for (const o of (list as MoveList).$list) o.Document.Objects.Duplicate(o);
  }
  ResetGrips(_list: unknown): void {
    // Control points move with their object.
  }
}
/** A question for a point that says how things are moved: the plugin reckons it from each place the pointer is at. */
export class GetMove extends GetPoint {
  HaveTransform = false;
  Transform: unknown = new Transform();
  ObjectList = new MoveList();
  AddTransformObjects(l: unknown): void {
    this.ObjectList = l as MoveList;
  }
  CalculateTransform(_viewport: unknown, _p: unknown): Transform {
    return new Transform();
  }
  private at(p: Vec3): Transform {
    const own = this.$of?.$call('CalculateTransform', this.stage.doc?.Views.ActiveView.ActiveViewport ?? null, new Point3d(...p));
    return own instanceof Transform ? own : new Transform();
  }
  GetXform(): NetEnum {
    const lines = this.ObjectList.$lines();
    this.$extra = (p) => {
      const m = matrix(this.at([...p] as Vec3));
      return lines.map((c): Drawn => ({ v: { t: 'crv', c: { ...c.c, points: c.c.points.map((q) => applyMatrix(m, q)) } }, colour: null, width: 1 }));
    };
    const r = this.Get();
    if (r.name === 'Point') {
      this.Transform = this.at(xyz(this.Point()));
      this.HaveTransform = true;
    }
    return r;
  }
}

/* --------------------------------------------- what is drawn over the model -- */

/** Something of a plugin's that draws over the model for as long as it is switched on. */
export class Conduit extends Net {
  readonly $n = 'DisplayConduit';
  $of?: IlObject;
  SpaceFilter: unknown = 0;
  GeometryFilter: unknown = 0;
  constructor(private readonly stage: Stage) {
    super();
  }
  get Enabled(): boolean {
    return this.stage.conduits.has(this);
  }
  set Enabled(on: unknown) {
    if (on === true) this.stage.conduits.add(this);
    else this.stage.conduits.delete(this);
  }
  $drawn(): readonly Drawn[] {
    const { $of } = this;
    if (!$of) return [];
    const pen = new Pen();
    for (const k of ['PreDrawObjects', 'PostDrawObjects', 'DrawForeground', 'DrawOverlay']) if ($of.$has(k, 1)) $of.$call(k, new DrawArgs('DrawEventArgs', pen));
    return pen.$drawn;
  }
  SetObjectIdFilter(..._a: unknown[]): void {
    // It draws for the model as a whole.
  }
  SetSelectionFilter(..._a: unknown[]): void {
    // It draws for the model as a whole.
  }
}
for (const k of [
  'CalculateBoundingBox',
  'CalculateBoundingBoxZoomExtents',
  'PreDrawObjects',
  'PreDrawObject',
  'PostDrawObject',
  'PostDrawObjects',
  'DrawForeground',
  'DrawOverlay',
  'ObjectCulling',
  'PreDrawTransparentObjects',
  'OnEnable',
])
  (Conduit.prototype as unknown as Record<string, Fn>)[k] = () => undefined;

/* -------------------------------------------------- what is written down -- */

/** Lines written one after another, further in or out (TextLog). */
export class Lines extends Net {
  readonly $n = 'TextLog';
  private s = '';
  private depth = 0;
  IndentSize: unknown = 4;
  constructor(private readonly out: ((s: string) => void) | null = null) {
    super();
  }
  PushIndent(): void {
    this.depth++;
  }
  PopIndent(): void {
    this.depth = Math.max(0, this.depth - 1);
  }
  Print(s: unknown, ...a: unknown[]): void {
    const fresh = this.s === '' || this.s.endsWith('\n');
    const said = a.length ? composite(text(s), a) : text(s);
    const line = `${fresh ? ' '.repeat(this.depth * Number(this.IndentSize)) : ''}${said}`;
    if (this.out) this.out(line);
    this.s += line;
  }
  PrintWrappedText(s: unknown, _width: unknown): void {
    this.Print(`${text(s)}\n`);
  }
  override ToString(): string {
    return this.s;
  }
  Dispose(): void {
    // Nothing is held.
  }
}

/* ------------------------------------------------------- Rhino's settings -- */

const c = (r: number, g: number, b: number): Color => new Color(255, r, g, b);
/** Buttons at rest (from, to, border), under the pointer, pressed; words that can be used and that cannot. */
const PAINT = [
  c(248, 248, 248),
  c(240, 240, 240),
  c(200, 200, 200),
  c(229, 243, 255),
  c(204, 232, 255),
  c(153, 209, 255),
  c(204, 232, 255),
  c(153, 209, 255),
  c(90, 160, 220),
  c(0, 0, 0),
  c(109, 109, 109),
];
/** Settings of Rhino's appearance, as they are when nobody has changed them. */
const LOOK: Readonly<Record<string, unknown>> = {
  DefaultFontFaceName: 'Segoe UI',
  DefaultLayerColor: c(0, 0, 0),
  DefaultObjectColor: c(0, 0, 0),
  SelectedObjectColor: c(255, 255, 0),
  LockedObjectColor: c(100, 100, 100),
  WorldCoordIconXAxisColor: c(150, 75, 75),
  WorldCoordIconYAxisColor: c(75, 150, 75),
  WorldCoordIconZAxisColor: c(0, 0, 150),
  GridXAxisLineColor: c(150, 75, 75),
  GridYAxisLineColor: c(75, 150, 75),
  GridZAxisLineColor: c(0, 0, 150),
  GridThinLineColor: c(142, 150, 158),
  GridThickLineColor: c(116, 124, 132),
  FeedbackColor: c(0, 0, 0),
  TrackingColor: c(255, 255, 255),
  CrosshairColor: c(0, 0, 0),
  FrameBackgroundColor: c(160, 160, 160),
  ViewportBackgroundColor: c(157, 163, 170),
  PageviewPaperColor: c(255, 255, 255),
  CurrentLayerBackgroundColor: c(255, 255, 255),
  CommandPromptTextColor: c(0, 0, 0),
  CommandPromptHypertextColor: c(0, 0, 255),
  CommandPromptBackgroundColor: c(255, 255, 255),
  EchoPromptsToHistoryWindow: true,
  EchoCommandsToHistoryWindow: true,
  ShowFullPathInTitleBar: false,
  ShowCrosshairs: false,
  ShowSideBar: true,
  ShowOsnapBar: true,
  ShowStatusBar: true,
  MenuVisible: true,
  LanguageIdentifier: 1033,
  PreviousLanguageIdentifier: 1033,
  UsePaintColors: true,
  CommandPromptFontName: 'Segoe UI',
  CommandPromptHeight: 13,
  GetPaintColor: (k: unknown) => PAINT[k instanceof NetEnum ? k.value : Number(k)] ?? c(240, 240, 240),
  DefaultPaintColor: (k: unknown) => PAINT[k instanceof NetEnum ? k.value : Number(k)] ?? c(240, 240, 240),
  SetPaintColor: () => undefined,
};
/** One of Rhino's groups of settings, as something with a state that can be read and put back. */
const group = (name: string, values: Readonly<Record<string, unknown>>, live: object = {}): HostType[] => {
  const own: Record<string, unknown> = { ...values };
  Object.defineProperties(own, Object.getOwnPropertyDescriptors(live));
  const state = (from: Readonly<Record<string, unknown>>): Net => Object.assign(new Hollow(`${name}State`), from);
  Object.assign(own, {
    GetCurrentState: () => state(Object.fromEntries(Object.keys(own).flatMap((k) => (typeof own[k] === 'function' ? [] : [[k, own[k]]])))),
    GetDefaultState: () => state(values),
    RestoreDefaults: () => void Object.assign(own, values),
    UpdateFromState: (s: unknown) => {
      for (const k of Object.keys(own)) if (typeof own[k] !== 'function' && k in (s as object)) own[k] = (s as Record<string, unknown>)[k];
    },
  });
  return [
    { name, is: () => false, own },
    { name: `${name}State`, is: (v) => v instanceof Net && v.$n === `${name}State` },
  ];
};

/** The types for plugins; `stage` says which document they find open. */
export function rhinoMore(stage: Stage): { types: HostType[]; specials: Record<string, Special> } {
  const switched = (names: Readonly<Record<string, string>>): object => {
    const out = {};
    for (const [k, flag] of Object.entries(names))
      Object.defineProperty(out, k, { configurable: true, enumerable: true, get: () => stage.doc?.$desk.flag(flag) ?? false, set: (on: unknown) => stage.doc?.$desk.setFlag(flag, on === true) });
    return out;
  };
  const kind = (name: string, cls: abstract new (...a: never[]) => Net, make?: (a: unknown[]) => unknown): HostType => ({ name, is: (v) => v instanceof cls, ...(make ? { make } : {}) });
  const noted = (name: string): HostType => ({ name, is: (v) => v instanceof HistoryNote && v.$n === name, make: () => new HistoryNote(name) });
  const types: HostType[] = [
    kind('InstanceDefinition', Definition),
    kind('InstanceDefinitionTable', DefinitionTable),
    kind('Material', Material, (a) => {
      const m = new Material();
      if (a[0] instanceof Material) m.CopyFrom(a[0]);
      return m;
    }),
    kind('MaterialTable', MaterialTable),
    kind('LightTable', LightTable),
    kind('NamedViewTable', NamedViews),
    kind('ViewInfo', ViewInfo, () => new ViewInfo('', stage.doc?.$desk.view() ?? { eye: [0, 0, 100], target: [0, 0, 0], up: [0, 1, 0], parallel: false, lens: 50 })),
    kind('ViewportInfo', ViewportInfo),
    kind('ConstructionPlane', DrawingPlane, () => new DrawingPlane(new Plane())),
    kind('NamedConstructionPlaneTable', NamedPlanes),
    kind('HatchPatternTable', HatchPatterns),
    kind('LinetypeTable', Linetypes),
    { name: 'HatchPattern', is: (v) => v instanceof Named && v.$n === 'HatchPattern' },
    { name: 'Linetype', is: (v) => v instanceof Named && v.$n === 'Linetype' },
    kind('DimensionStyle', NoteLook, () => new NoteLook()),
    kind('DimStyleTable', NoteLooks),
    kind('FontTable', Fonts),
    { ...kind('RenderSettings', RenderLook, (a) => (a[0] instanceof RenderLook ? a[0].Duplicate() : new RenderLook())) },
    noted('HistoryRecord'),
    noted('ReplayHistoryData'),
    noted('ReplayHistoryResult'),
    kind('SelCommand', Selecting, () => new Selecting(stage)),
    kind('TransformCommand', Moving, () => new Moving(stage)),
    kind('TransformObjectList', MoveList, () => new MoveList()),
    kind('GetTransform', GetMove, () => new GetMove(stage, penOf, 'GetTransform')),
    kind('DisplayConduit', Conduit, () => new Conduit(stage)),
    { ...kind('TextLog', Lines, () => new Lines()), own: { NewCommandLine: () => new Lines(stage.print) } },
    kind('UserData', UserData, () => new UserData()),
    kind('UserDataList', UserDataList),
    { name: 'GetPointMouseEventArgs', is: (v) => v instanceof DrawArgs },
    ...['CustomCurveObject', 'CustomMeshObject', 'CustomBrepObject', 'CustomPointObject'].map(
      (name): HostType => ({ name, is: (v) => v instanceof OwnObject && v.$n === name, make: (a) => new OwnObject(name, a) }),
    ),
    STYLE,
    {
      name: 'HostUtils',
      is: () => false,
      own: {
        RunningOnOSX: false,
        RunningOnWindows: true,
        RunningOnLinux: false,
        RunningOniOS: false,
        RunningOnServer: false,
        RunningInRhino: true,
        RunningInMono: false,
        RunningInNetCore: true,
        RunningInNetFramework: false,
        RunningInDarkMode: false,
        RunningAsRhinoInside: false,
        IsPreRelease: false,
        SendDebugToCommandLine: false,
        DeviceName: '',
        DeviceId: NO_ID,
        ComputerSerialNumber: '',
        OperatingSystemVersion: '10.0',
        OperatingSystemEdition: '',
        OperatingSystemProductName: '',
        CurrentOSLanguage: 1033,
        GetSystemProcessorCount: () => 1,
        GetAssemblySearchPaths: () => [],
        ExceptionReport: (...a: unknown[]) => stage.print(`${a.map((x) => (x instanceof Net && 'Message' in x ? text((x as { Message: unknown }).Message) : text(x))).join(': ')}\n`),
        DebugString: () => undefined,
        CheckForRdk: () => false,
        DescribeGeometry: (g: unknown) => (g instanceof Net ? g.$n : text(g)),
      },
    },
    ...group('AppearanceSettings', LOOK),
    ...group(
      'ModelAidSettings',
      {
        SnapToLocked: true,
        UseHorizontalDialog: true,
        OrthoAngle: 90,
        NudgeKeyStep: 1,
        CtrlNudgeKeyStep: 0.1,
        ShiftNudgeKeyStep: 10,
        OsnapPickboxRadius: 15,
        NudgeMode: 0,
        OsnapModes: new NetEnum('OsnapModes', 'None', 0),
        PlanarSnapToCPlane: false,
        DisplayControlPolygon: true,
        HighlightControlPolygon: true,
        AltPlusArrow: true,
        MousePickboxRadius: 5,
        PointDisplay: 0,
      },
      switched({ GridSnap: 'gridsnap', Ortho: 'ortho', Planar: 'planar', Osnap: 'osnap', ProjectSnapToCPlane: 'project', AutoGumballEnabled: 'gumball' }),
    ),
    ...group('FileSettings', {
      AutoSaveEnabled: false,
      AutoSaveInterval: 20,
      AutoSaveFile: '',
      AutoSaveMeshes: false,
      SaveViewChanges: false,
      CreateBackupFiles: false,
      TemplateFile: '',
      TemplateFolder: '',
      WorkingFolder: '',
      ExecutableFolder: '',
      InstallFolder: '',
      HelpFilePath: '',
      DefaultRuiFile: '',
      LocalProfileDataFolder: '',
    }),
    ...group('ViewSettings', {
      PanScreenFraction: 0.5,
      PanReverseKeyboardAction: false,
      AlwaysPanParallelViews: false,
      ZoomScale: 0.9,
      RotateCircleIncrement: 60,
      RotateReverseKeyboard: false,
      RotateToView: true,
      DefinedViewSetCPlane: false,
      DefinedViewSetProjection: true,
      SingleClickMaximize: false,
      LinkedViewports: false,
      ZoomExtentsParallelViewBorder: 1.1,
      ZoomExtentsPerspectiveViewBorder: 1,
    }),
    ...group('SmartTrackSettings', {
      UseSmartTrack: false,
      UseDottedLines: true,
      SmartOrtho: false,
      SmartTangents: false,
      ActivationDelayMilliseconds: 300,
      MaxSmartPoints: 10,
      LineColor: c(255, 255, 255),
      PointColor: c(0, 0, 0),
    }),
    ...group('HistorySettings', { UpdateEnabled: true, ObjectLockingEnabled: false, BrokenRecordWarningEnabled: true }, switched({ RecordingEnabled: 'history' })),
    ...group('GeneralSettings', {
      MouseSelectMode: 0,
      MaximumPopupMenuLines: 20,
      MinimumUndoSteps: 100,
      MaximumUndoMemoryMb: 256,
      NewObjectIsoparmCount: 1,
      MiddleMouseMode: 0,
      UseExtrusions: true,
      EnableContextMenu: true,
      AutoUpdateCommandHelp: true,
    }),
    ...group('ShortcutKeySettings', {}),
    ...group('CommandAliasList', {}),
    ...group('CurvatureAnalysisSettings', { Style: 0, GaussRange: 0, MeanRange: 0, MinRadiusRange: 0, MaxRadiusRange: 0 }),
    ...group('ZebraAnalysisSettings', { VerticalStripes: false, ShowIsoCurves: true, StripeColor: c(0, 0, 0), StripeThickness: 0 }),
    ...group('EdgeAnalysisSettings', { ShowEdgeColor: c(255, 0, 255), ShowEdges: 0 }),
  ];
  return {
    types,
    specials: {
      'UserDataList.Find': (_t, glue) => (list, type) => {
        const want = (type as { t?: unknown } | null)?.t;
        return (list as UserDataList).$a.find((x) => want && glue.isInstance(x as never, want as never)) ?? null;
      },
      'Material.DefaultMaterial': () => () => new Material(),
    },
  };
  function penOf(told: readonly unknown[], self: unknown, p: readonly [number, number, number]): readonly Drawn[] {
    const d = new Pen();
    const args = new DrawArgs('GetPointDrawEventArgs', d, new Point3d(...p), self);
    for (const f of told) (f as Fn)(self, args);
    return d.$drawn;
  }
}
