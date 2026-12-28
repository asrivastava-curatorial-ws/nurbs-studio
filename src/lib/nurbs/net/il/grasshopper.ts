/**
 * What plugins for Grasshopper find of Grasshopper itself: the component they make theirs from,
 * its inputs and outputs, what hands them their data, the trees and the wrappers data comes in.
 * The names are Grasshopper's, the working is the app's own.
 */
import { NULL, type SolveContext, type Value } from '../../graph';
import { Color, DataTree, Path, Point3d, PointObject, Shape, xyz } from '../geometry';
import { fitTo, fromValue, Goo, toValue } from '../geometry-names';
import { canEach, Dict, each, equal, fail, type HostType, hashOf, List, makeEnum, Net, NetEnum, text } from '../runtime';
import type { Glue, Special } from './glue';
import { appendItem, appendSeparator, appendText } from './hollow';
import type { Picture } from './system';
import type { RT } from './types';
import { Boxed, IlObject } from './vm';

type Fn = (...a: unknown[]) => unknown;
type Cell = { v: unknown };
export type ParamAccess = 'item' | 'list' | 'tree';

export const ACCESS = makeEnum('GH_ParamAccess', ['item', 'list', 'tree']);
export const LEVEL = makeEnum('GH_RuntimeMessageLevel', ['Blank', 'Remark', 'Warning', 'Error'], [0, 1, 10, 20]);
export const EXPOSURE = makeEnum(
  'GH_Exposure',
  ['hidden', 'primary', 'secondary', 'tertiary', 'quarternary', 'quinary', 'senary', 'septenary', 'dropdown', 'obscure'],
  [-1, 2, 4, 8, 16, 32, 64, 128, 1024, 65536],
);

/* ----------------------------------------------------- inputs and outputs -- */

/** The kinds of input Grasshopper has, and what the app's own graph calls them. */
const KINDS: Readonly<Record<string, string>> = {
  Angle: 'number',
  Arc: 'curve',
  Boolean: 'boolean',
  Box: 'box',
  Brep: 'brep',
  Circle: 'curve',
  Colour: 'colour',
  Color: 'colour',
  ComplexNumber: 'complex',
  Culture: 'data',
  Curve: 'curve',
  Field: 'field',
  FilePath: 'text',
  Generic: 'data',
  Geometry: 'geometry',
  Group: 'data',
  Guid: 'text',
  Integer: 'integer',
  Interval: 'domain',
  Interval2D: 'domain2',
  LatLonLocation: 'data',
  Line: 'line',
  Material: 'material',
  Matrix: 'matrix',
  Mesh: 'mesh',
  MeshFace: 'face',
  MeshParameters: 'data',
  Number: 'number',
  Path: 'path',
  Plane: 'plane',
  Point: 'point',
  PointCloud: 'cloud',
  Rectangle: 'curve',
  ScriptVariable: 'data',
  String: 'text',
  StructurePath: 'path',
  SubD: 'subd',
  Surface: 'surface',
  Text: 'text',
  Time: 'time',
  Transform: 'transform',
  Vector: 'vector',
};
export class Param extends Net {
  Name: unknown = '';
  NickName: unknown = '';
  Description: unknown = '';
  Category: unknown = '';
  SubCategory: unknown = '';
  Access: unknown = ACCESS.own?.item;
  Optional: unknown = false;
  Hidden: unknown = false;
  Locked: unknown = false;
  DataMapping: unknown = 0;
  Simplify: unknown = false;
  Reverse: unknown = false;
  WireDisplay: unknown = 0;
  MutableNickName: unknown = true;
  InstanceGuid: string = crypto.randomUUID();
  Attributes: unknown = null;
  /** Values of its own for while nothing is wired in. */
  $given: unknown[] | null = null;
  /** Numbers that go by a name (a list to choose from). */
  readonly $named: { readonly name: string; readonly value: unknown }[] = [];
  /** What came in, or went out, the last time. */
  $data = new Structure();
  $wires = 0;
  $of?: IlObject;
  constructor(readonly kind: string) {
    super();
  }
  get $n(): string {
    return `Param_${this.kind}`;
  }
  get $kind(): string {
    return KINDS[this.kind] ?? 'data';
  }
  get $access(): ParamAccess {
    return this.Access instanceof NetEnum ? (this.Access.name as ParamAccess) : ((['item', 'list', 'tree'] as const)[Number(this.Access)] ?? 'item');
  }
  get TypeName(): string {
    return this.kind;
  }
  get Kind(): string {
    return 'input';
  }
  get SourceCount(): number {
    return this.$wires;
  }
  get Sources(): List {
    return new List(Array.from({ length: this.$wires }, () => this));
  }
  get Recipients(): List {
    return new List([]);
  }
  get VolatileData(): Structure {
    return this.$data;
  }
  get VolatileDataCount(): number {
    return this.$data.DataCount;
  }
  get PersistentData(): Structure {
    const s = new Structure();
    for (const v of this.$given ?? []) s.Append(gooOf(v));
    return s;
  }
  SetPersistentData(...a: unknown[]): void {
    this.$given = a.flatMap((x) => (Array.isArray(x) || x instanceof List ? each(x) : x instanceof DataTree ? x.AllData().$a : [x]));
  }
  AddNamedValue(name: unknown, v: unknown): void {
    this.$named.push({ name: text(name), value: v });
  }
  AddVolatileData(path: unknown, _i: unknown, v: unknown): boolean {
    this.$data.Append(gooOf(v), path);
    return true;
  }
  AddVolatileDataList(path: unknown, l: unknown): boolean {
    for (const v of each(l)) this.$data.Append(gooOf(v), path);
    return true;
  }
  AddVolatileDataTree(t: unknown): boolean {
    this.$data = Structure.of(t);
    return true;
  }
  ClearData(): void {
    this.$data = new Structure();
  }
  CollectData(): void {
    // It is there when the component is worked out.
  }
  ComputeData(): void {
    // It is there when the component is worked out.
  }
  AddSource(..._a: unknown[]): void {
    fail('NotSupportedException', 'A plugin cannot change the wires of the graph here.');
  }
  RemoveAllSources(): void {
    // Wires are the person's own here.
  }
  CreateAttributes(): void {
    // Nothing of its own is drawn here.
  }
  AddRuntimeMessage(..._a: unknown[]): void {
    // A component says what is wrong.
  }
  ExpireSolution(_x: unknown): void {
    // It is worked out with its component.
  }
  ExpirePreview(_x: unknown): void {
    // Drawn when the graph is.
  }
  OnObjectChanged(..._a: unknown[]): void {
    // Nobody else listens.
  }
}
/** What a component's inputs or outputs are registered with. */
export class ParamManager extends Net {
  constructor(
    override readonly $n: string,
    /** The component's own list: what is registered is there at once. */
    readonly $list: Param[] = [],
  ) {
    super();
  }
  get ParamCount(): number {
    return this.$list.length;
  }
  $get(i: unknown): Param {
    return this.$list[Number(i)] ?? (fail('ArgumentOutOfRangeException', `There is no parameter ${text(i)}.`) as never);
  }
  get_Param(i: unknown): Param {
    return this.$get(i);
  }
  /** (As a property with a number, that some compilers call by its name.) */
  Param(i: unknown): Param {
    return this.$get(i);
  }
  HideParameter(i: unknown): void {
    this.$get(i).Hidden = true;
  }
  AddParameter(p: unknown, ...a: unknown[]): number {
    const own = p instanceof IlObject ? (p.$h as Param) : (p as Param);
    if (a.length) [own.Name, own.NickName, own.Description] = a;
    if (a[3] !== undefined) own.Access = a[3];
    this.$list.push(own);
    return this.$list.length - 1;
  }
  $add(kind: string, a: unknown[]): number {
    const p = new Param(kind);
    [p.Name, p.NickName, p.Description] = [a[0] ?? kind, a[1] ?? kind[0], a[2] ?? ''];
    if (a[3] instanceof NetEnum) p.Access = a[3];
    const rest = a.slice(a[3] instanceof NetEnum ? 4 : 3).filter((x) => x !== null && x !== undefined);
    if (rest.length) p.SetPersistentData(rest[0]);
    return this.AddParameter(p);
  }
}
for (const kind of Object.keys(KINDS)) {
  const add = function (this: ParamManager, ...a: unknown[]): number {
    return this.$add(kind, a);
  };
  (ParamManager.prototype as unknown as Record<string, unknown>)[`Add${kind}Parameter`] = add;
  (ParamManager.prototype as unknown as Record<string, unknown>)[`Register_${kind}Param`] = add;
}
/** A component's inputs and outputs while it lives. */
export class ParamServer extends Net {
  readonly $n = 'GH_ComponentParamServer';
  readonly Input = new List([]);
  readonly Output = new List([]);
  $events?: Map<string, unknown[]>;
  /** Whether the plugin has changed them since they were last looked at. */
  $changed = false;
  RegisterInputParam(p: unknown, i?: unknown): boolean {
    this.put(this.Input, p, i);
    return true;
  }
  RegisterOutputParam(p: unknown, i?: unknown): boolean {
    this.put(this.Output, p, i);
    return true;
  }
  private put(l: List, p: unknown, i?: unknown): void {
    const own = p instanceof IlObject ? p.$h : p;
    if (i === undefined || Number(i) < 0) l.Add(own);
    else l.Insert(i, own);
    this.$changed = true;
  }
  UnregisterParameter(p: unknown, ..._a: unknown[]): boolean {
    return this.UnregisterInputParameter(p) || this.UnregisterOutputParameter(p);
  }
  UnregisterInputParameter(p: unknown, ..._a: unknown[]): boolean {
    this.$changed = true;
    return this.Input.Remove(p);
  }
  UnregisterOutputParameter(p: unknown, ..._a: unknown[]): boolean {
    this.$changed = true;
    return this.Output.Remove(p);
  }
  private find(l: List, name: unknown): number {
    return l.$a.findIndex((p) => (p as Param).Name === name || (p as Param).NickName === name);
  }
  IndexOfInputParam(name: unknown): number {
    return this.find(this.Input, name);
  }
  IndexOfOutputParam(name: unknown): number {
    return this.find(this.Output, name);
  }
  OnParametersChanged(): void {
    this.$changed = true;
  }
  EnsureUniqueNames(): void {
    // Names that are given twice are told apart where the component is shown.
  }
  SyncParameterInstanceIds(_a?: unknown): void {
    // They have their own.
  }
  get InputWidth(): number {
    return 40;
  }
  get OutputWidth(): number {
    return 40;
  }
}

/* ---------------------------------------------------------- components -- */

export interface Said {
  readonly level: string;
  readonly text: string;
}
/** What is around a component while it is worked out. */
export interface Around {
  readonly ctx: SolveContext | null;
  /** Has it worked out again after so many milliseconds. */
  readonly again: ((milliseconds: number) => void) | null;
}
/** The part of a plugin's component that is Grasshopper's: its names, its inputs and outputs, what it says. */
export class ComponentBase extends Net {
  $of!: IlObject;
  Name: unknown;
  NickName: unknown;
  Description: unknown;
  Category: unknown;
  SubCategory: unknown;
  Message: unknown = '';
  Locked: unknown = false;
  Hidden: unknown = false;
  MutableNickName: unknown = true;
  ValuesChanged: unknown = null;
  InPreSolve: unknown = false;
  readonly TaskList = new List([]);
  readonly InstanceGuid: string = crypto.randomUUID();
  readonly Params = new ParamServer();
  readonly $said: Said[] = [];
  private readonly kept = new Dict();
  $events?: Map<string, unknown[]>;
  $around: Around = { ctx: null, again: null };
  /** It has asked to be worked out again. */
  $expired = false;
  /** What it wants done before it is next worked out. */
  $before: Fn[] = [];
  $document: GraphDocument | null = null;
  constructor(
    override readonly $n: string,
    a: readonly unknown[],
  ) {
    super();
    [this.Name, this.NickName, this.Description, this.Category, this.SubCategory] = [a[0] ?? 'Component', a[1] ?? a[0] ?? 'Component', a[2] ?? '', a[3] ?? 'Plugins', a[4] ?? ''];
  }
  AddRuntimeMessage(level: unknown, what: unknown): void {
    this.$said.push({ level: level instanceof NetEnum ? level.name : 'Warning', text: text(what) });
  }
  ClearRuntimeMessages(): void {
    this.$said.length = 0;
  }
  RuntimeMessages(level: unknown): List {
    return new List(this.$said.filter((s) => s.level === (level as NetEnum).name).map((s) => s.text));
  }
  get RuntimeMessageLevel(): unknown {
    for (const k of ['Error', 'Warning', 'Remark']) if (this.$said.some((s) => s.level === k)) return LEVEL.own?.[k];
    return LEVEL.own?.Blank;
  }
  ExpireSolution(again: unknown): void {
    if (again === true) this.$expired = true;
  }
  ExpirePreview(_a: unknown): void {
    // It is drawn when it has been worked out.
  }
  OnDisplayExpired(_a: unknown): void {
    // It is drawn when it has been worked out.
  }
  OnPreviewExpired(_a: unknown): void {
    // It is drawn when it has been worked out.
  }
  OnSolutionExpired(_a: unknown): void {
    this.$expired = true;
  }
  OnAttributesChanged(): void {
    // Nothing of its own is drawn here.
  }
  OnObjectChanged(..._a: unknown[]): void {
    // Nobody else listens.
  }
  OnPingDocument(): GraphDocument {
    this.$document ??= new GraphDocument(this);
    return this.$document;
  }
  RecordUndoEvent(..._a: unknown[]): void {
    // The graph keeps its own steps.
  }
  TriggerAutoSave(..._a: unknown[]): void {
    // The graph is kept as it is.
  }
  CollectData(): void {
    // It is there when the component is worked out.
  }
  ComputeData(): void {
    // It is worked out with the graph.
  }
  ClearData(): void {
    // What it gave stays until it gives something else.
  }
  get Phase(): number {
    return 3;
  }
  get RunCount(): number {
    return 1;
  }
  get ProcessorTime(): number {
    return 0;
  }
  get IsPreviewCapable(): boolean {
    return true;
  }
  get IsBakeCapable(): boolean {
    return true;
  }
  get Obsolete(): boolean {
    return false;
  }
  get HasCategory(): boolean {
    return true;
  }
  get HasSubCategory(): boolean {
    return true;
  }
  get Keywords(): List {
    return new List([]);
  }
  GetValue(name: unknown, other: unknown): unknown {
    return this.kept.ContainsKey(name) ? this.kept.$get(name) : other;
  }
  SetValue(name: unknown, v: unknown): void {
    this.kept.$set(name, v);
  }
  /** What the plugin itself says at these points is nothing more than Grasshopper would. */
  BeforeSolveInstance(): void {
    // Nothing to be done before.
  }
  AfterSolveInstance(): void {
    // Nothing to be done after.
  }
  AddedToDocument(_d: unknown): void {
    // It is there.
  }
  RemovedFromDocument(_d: unknown): void {
    // It is gone.
  }
  DocumentContextChanged(..._a: unknown[]): void {
    // There is one graph.
  }
  MovedBetweenDocuments(..._a: unknown[]): void {
    // There is one graph.
  }
  CreateAttributes(): void {
    // Nothing of its own is drawn here.
  }
  DrawViewportWires(_a: unknown): void {
    // What it gives is drawn by the app.
  }
  DrawViewportMeshes(_a: unknown): void {
    // What it gives is drawn by the app.
  }
  AppendAdditionalMenuItems(_m: unknown): boolean {
    return true;
  }
  AppendAdditionalComponentMenuItems(_m: unknown): void {
    // Its menu is the app's.
  }
  AppendMenuItems(_m: unknown): boolean {
    return true;
  }
  VariableParameterMaintenance(): void {
    // Nothing to put right.
  }
  RegisterInputParams(_m: unknown): void {
    // It has none.
  }
  RegisterOutputParams(_m: unknown): void {
    // It has none.
  }
  Read(r: unknown): boolean {
    this.$restore(r as Kept);
    return true;
  }
  Write(_w: unknown): boolean {
    return true;
  }
  /** Its inputs and outputs as they are now, to be told apart from what they were and to be made again. */
  $shape(): string {
    const one = (p: unknown): unknown[] => {
      const x = (p instanceof IlObject ? p.$h : p) as Param;
      return [x.kind, text(x.Name), text(x.NickName), x.$access, x.Optional === true ? 1 : 0];
    };
    return JSON.stringify([this.Params.Input.$a.map(one), this.Params.Output.$a.map(one)]);
  }
  /** What they were when it was made. */
  $first = '';
  /** Puts back what is kept with the node besides what the plugin writes itself: its values, and its inputs and outputs. */
  $restore(r: Kept): void {
    const own = r.FindChunk('$own');
    if (!own) return;
    for (const [k, v] of own.items) if (k !== '$ports') this.kept.$set(k, v);
    const ports = own.items.get('$ports');
    if (typeof ports !== 'string' || ports === this.$shape()) return;
    const [ins, outs] = JSON.parse(ports) as [string, string, string, string, number][][];
    const put = (l: List, list: typeof ins): void => {
      // One that is there under its name stays the one it is; the others are made.
      const had = l.$a as unknown[];
      const as = (p: unknown): Param => (p instanceof IlObject ? p.$h : p) as Param;
      const next = (list ?? []).map(([kind, name, nick, access, optional], i) => {
        const same = had.find((p) => text(as(p).Name) === name && text(as(p).NickName) === nick) ?? (had.length === list?.length ? had[i] : undefined);
        const p = same ? as(same) : new Param(KINDS[kind] ? kind : 'GenericObject');
        [p.Name, p.NickName, p.Optional] = [name, nick, optional === 1];
        p.Access = ACCESS.own?.[access];
        return same ?? p;
      });
      l.$a.splice(0, l.$a.length, ...next);
    };
    put(this.Params.Input, ins);
    put(this.Params.Output, outs);
  }
  /** The same, to be kept; nothing when it has none of its own. */
  $keep(w: Kept): void {
    const shape = this.$shape();
    if (shape === this.$first && !this.kept.Count) return;
    const own = w.CreateChunk('$own');
    for (const p of this.kept.$each() as { Key: unknown; Value: unknown }[]) own.items.set(text(p.Key), p.Value);
    if (shape !== this.$first) own.items.set('$ports', shape);
  }
  GetSolveResults(_da: unknown, _out: unknown): boolean {
    // Work is not given out beforehand here: the component does it when it is asked.
    return false;
  }
  get CancelToken(): null {
    return null;
  }
  get Attributes(): null {
    return null;
  }
  set Attributes(_a: unknown) {
    // Nothing of its own is drawn here.
  }
  get m_attributes(): null {
    return null;
  }
  set m_attributes(_a: unknown) {
    // Nothing of its own is drawn here.
  }
  get ClippingBox(): null {
    return null;
  }
  get Icon(): null {
    return null;
  }
  get Exposure(): unknown {
    return EXPOSURE.own?.primary;
  }
  override ToString(): string {
    return text(this.Name);
  }
}
/** The graph a component stands in, as far as a plugin may reach it. */
export class GraphDocument extends Net {
  readonly $n = 'GH_Document';
  readonly DocumentID = crypto.randomUUID();
  FilePath: unknown = null;
  Enabled: unknown = true;
  IsModified: unknown = false;
  $events?: Map<string, unknown[]>;
  constructor(private readonly of: ComponentBase) {
    super();
  }
  ScheduleSolution(ms: unknown, f?: unknown): void {
    if (typeof f === 'function') this.of.$before.push(() => (f as Fn)(this));
    this.of.$around.again?.(Math.max(1, Number(ms)));
  }
  NewSolution(..._a: unknown[]): void {
    this.of.$expired = true;
  }
  ExpireSolution(): void {
    this.of.$expired = true;
  }
  get Objects(): List {
    return new List([this.of.$of]);
  }
  get ActiveObjects(): List {
    return new List([this.of.$of]);
  }
  get DisplayName(): string {
    return 'Graph';
  }
  get SolutionState(): number {
    return 1;
  }
  FindObject(..._a: unknown[]): null {
    return null;
  }
  AddObject(..._a: unknown[]): boolean {
    this.of.AddRuntimeMessage(LEVEL.own?.Remark, 'The plugin wanted to put something else on the canvas: that is yours to do here.');
    return false;
  }
  RemoveObject(..._a: unknown[]): boolean {
    return false;
  }
  AssociateWithRhinoDocument(): void {
    // It belongs to the model that is open.
  }
}
/** What a component keeps in the graph's file (GH_IWriter, GH_IReader): values by name. */
export class Kept extends Net {
  constructor(
    override readonly $n: string,
    readonly items: Map<string, unknown> = new Map(),
    readonly chunks: Map<string, Kept> = new Map(),
  ) {
    super();
  }
  private key = (name: unknown, i?: unknown): string => (typeof i === 'number' ? `${text(name)}[${i}]` : text(name));
  ItemExists(name: unknown, i?: unknown): boolean {
    return this.items.has(this.key(name, i));
  }
  ChunkExists(name: unknown, i?: unknown): boolean {
    return this.chunks.has(this.key(name, i));
  }
  FindChunk(name: unknown, i?: unknown): Kept | null {
    return this.chunks.get(this.key(name, i)) ?? null;
  }
  CreateChunk(name: unknown, i?: unknown): Kept {
    const c = new Kept('GH_IWriter');
    this.chunks.set(this.key(name, i), c);
    return c;
  }
  RemoveItem(name: unknown, i?: unknown): boolean {
    return this.items.delete(this.key(name, i));
  }
  get ItemCount(): number {
    return this.items.size;
  }
  get Name(): string {
    return '';
  }
  $read(a: unknown[]): unknown {
    const i = typeof a[1] === 'number' ? a[1] : undefined;
    return this.items.get(this.key(a[0], i));
  }
  $try(a: unknown[]): boolean {
    const v = this.$read(a);
    if (v !== undefined) (a.at(-1) as Cell).v = v;
    return v !== undefined;
  }
  $write(a: unknown[]): void {
    this.items.set(a.length > 2 ? this.key(a[0], a[1]) : text(a[0]), a.at(-1));
  }
  /** As text, to be kept with the node; and back. */
  $text(): string {
    const plain = (k: Kept): unknown => ({
      i: [...k.items].map(([n, v]) => [n, v instanceof Color ? { c: v.$text() } : v instanceof NetEnum ? v.value : Array.isArray(v) ? v : v instanceof Net ? text(v) : v]),
      c: [...k.chunks].map(([n, c]) => [n, plain(c)]),
    });
    return JSON.stringify(plain(this));
  }
  static of(s: string): Kept {
    const make = (p: { i: [string, unknown][]; c: [string, never][] }): Kept =>
      new Kept(
        'GH_IReader',
        new Map(p.i.map(([n, v]) => [n, v && typeof v === 'object' && 'c' in v ? fitTo((v as { c: string }).c, { n: 'Color', a: [] }) : v])),
        new Map(p.c.map(([n, c]) => [n, make(c)])),
      );
    return make(JSON.parse(s) as never);
  }
}
for (const k of [
  'Boolean',
  'Byte',
  'Int32',
  'Int64',
  'Single',
  'Double',
  'Decimal',
  'String',
  'Guid',
  'Date',
  'Path',
  'ByteArray',
  'DoubleArray',
  'DrawingColor',
  'DrawingPoint',
  'DrawingPointF',
  'DrawingRectangle',
  'DrawingBitmap',
  'Point3D',
  'Plane',
  'Line',
  'Interval1D',
  'BoundingBox',
]) {
  const p = Kept.prototype as unknown as Record<string, unknown>;
  p[`Get${k}`] = function (this: Kept, ...a: unknown[]): unknown {
    const v = this.$read(a);
    return v === undefined ? fail('ArgumentException', `Nothing is kept under "${text(a[0])}".`) : v;
  };
  p[`TryGet${k}`] = function (this: Kept, ...a: unknown[]): boolean {
    return this.$try(a);
  };
  p[`Set${k}`] = function (this: Kept, ...a: unknown[]): void {
    this.$write(a);
  };
}

/* ------------------------------------------------------- wrapped data -- */

const GEOMETRIC = new Set([
  'GH_Point',
  'GH_Vector',
  'GH_Plane',
  'GH_Line',
  'GH_Circle',
  'GH_Arc',
  'GH_Rectangle',
  'GH_Box',
  'GH_Curve',
  'GH_Surface',
  'GH_Brep',
  'GH_Mesh',
  'GH_SubD',
  'GH_PointCloud',
]);
const WRAPPER: Readonly<Record<string, string>> = {
  Point3d: 'GH_Point',
  Point: 'GH_Point',
  Vector3d: 'GH_Vector',
  Plane: 'GH_Plane',
  Line: 'GH_Line',
  Circle: 'GH_Circle',
  Arc: 'GH_Arc',
  Rectangle3d: 'GH_Rectangle',
  Box: 'GH_Box',
  Surface: 'GH_Surface',
  NurbsSurface: 'GH_Surface',
  Brep: 'GH_Brep',
  Mesh: 'GH_Mesh',
  SubD: 'GH_SubD',
  Interval: 'GH_Interval',
  Color: 'GH_Colour',
  Transform: 'GH_Transform',
  Matrix: 'GH_Matrix',
  DateTime: 'GH_Time',
  DisplayMaterial: 'GH_Material',
  MeshFace: 'GH_MeshFace',
  GH_Path: 'GH_StructurePath',
  PointCloud: 'GH_PointCloud',
};
/** A thing in the wrapper Grasshopper has for its kind. */
export function gooOf(v: unknown, integer = false): unknown {
  const x = v instanceof Boxed ? v.host : v;
  if (x === null || x === undefined || x instanceof Goo) return x ?? null;
  if (x instanceof IlObject) return isGoo(x) ? x : new Goo('GH_ObjectWrapper', x);
  if (typeof x === 'number') return new Goo(integer || (v instanceof Boxed && v.t.n !== 'float') ? 'GH_Integer' : 'GH_Number', x);
  if (typeof x === 'string') return new Goo('GH_String', x);
  if (typeof x === 'boolean') return new Goo('GH_Boolean', x);
  const name = x instanceof Net ? WRAPPER[x.$n] : undefined;
  if (name) return new Goo(name, x instanceof PointObject ? x.Location : x);
  if (x instanceof Shape) return new Goo('GH_Curve', x);
  return new Goo('GH_ObjectWrapper', x);
}
/** Whether an object of a plugin's is a wrapper of its own making. */
export const isGoo = (v: unknown): v is IlObject => v instanceof IlObject && v.$h instanceof Goo;
/** What is in a wrapper; anything else as it is. */
export function unwrap(v: unknown): unknown {
  if (v instanceof Boxed) return v.host;
  if (v instanceof Goo) return unwrap(v.Value);
  return v;
}

/** A tree of wrapped things. */
export class Structure extends DataTree {
  override readonly $n = 'GH_Structure' as 'DataTree';
  static of(t: unknown): Structure {
    const s = new Structure();
    if (t instanceof DataTree) for (const b of t.$branches()) for (const x of b.items.$a) s.Append(gooOf(x), b.path);
    return s;
  }
  private path(p: unknown): Path {
    return p instanceof Path ? p : new Path([0]);
  }
  Append(v: unknown, p?: unknown): void {
    this.$at(this.path(p ?? this.$branches().at(-1)?.path)).Add(v);
  }
  AppendRange(l: unknown, p?: unknown): void {
    this.$at(this.path(p ?? this.$branches().at(-1)?.path)).AddRange(l);
  }
  override Insert(v: unknown, p: unknown, i: unknown): void {
    const l = this.$at(p as Path);
    while (l.Count <= Number(i)) l.Add(null);
    l.$set(i, v);
  }
  get PathCount(): number {
    return this.m.size;
  }
  get IsEmpty(): boolean {
    return this.DataCount === 0;
  }
  get DataList(): List {
    return this.AllData();
  }
  override AllData(_skip?: unknown): List {
    const all = super.AllData();
    return _skip === true ? new List(all.$a.filter((x) => x !== null)) : all;
  }
  NonNulls(): List {
    return this.AllData(true);
  }
  get_Branch(p: unknown): unknown {
    return this.Branch(p);
  }
  /** (The branch of a path, as tree[path] asks for it.) */
  get_DataList(p?: unknown): unknown {
    return p === undefined ? this.AllData() : (this.Branch(p) ?? fail('ArgumentException', `The tree has no branch ${text(p)}.`));
  }
  get_Path(i: unknown): unknown {
    return this.Path(i);
  }
  get_DataItem(p: unknown, i: unknown): unknown {
    return this.DataItem(p, i);
  }
  DataItem(p: unknown, i: unknown): unknown {
    return (this.Branch(p) as List | null)?.$a[Number(i)] ?? null;
  }
  get_FirstItem(skip?: unknown): unknown {
    return this.AllData(skip).$a[0] ?? null;
  }
  ClearData(): void {
    for (const b of this.$branches()) b.items.$a.length = 0;
  }
  LongestPathIndex(): number {
    const b = this.$branches();
    let best = 0;
    for (const [i, x] of b.entries()) if (x.path.p.length > (b[best]?.path.p.length ?? 0)) best = i;
    return b.length ? best : -1;
  }
  ShortestPathIndex(): number {
    const b = this.$branches();
    let best = 0;
    for (const [i, x] of b.entries()) if (x.path.p.length < (b[best]?.path.p.length ?? 0)) best = i;
    return b.length ? best : -1;
  }
  get TopologyDescription(): string {
    const b = this.$branches();
    return [`Data with ${b.length} ${b.length === 1 ? 'branch' : 'branches'}`, ...b.map((x) => `${x.path.ToString()} (N = ${x.items.Count})`)].join('\r\n');
  }
  DataDescription(indices: unknown, paths: unknown): string {
    return this.$branches()
      .flatMap((b) => [...(paths === true ? [b.path.ToString()] : []), ...b.items.$a.map((x, i) => `${indices === true ? `${i}. ` : ''}${text(x)}`)])
      .join('\r\n');
  }
  RemoveData(v: unknown): boolean {
    for (const b of this.$branches()) if (b.items.Remove(v)) return true;
    return false;
  }
  MergeStructure(o: unknown): void {
    this.MergeTree(o);
  }
  Duplicate(): Structure {
    const s = new Structure();
    for (const b of this.$branches()) s.$at(b.path).AddRange(new List(b.items.$a.map((x) => (x instanceof Goo ? x.Duplicate() : x))));
    return s;
  }
  ShallowDuplicate(): Structure {
    const s = new Structure();
    for (const b of this.$branches()) s.$at(b.path).AddRange(b.items);
    return s;
  }
  DuplicateCast(f: unknown): Structure {
    const s = new Structure();
    for (const b of this.$branches()) s.$at(b.path).AddRange(new List(b.items.$a.map((x) => (f as Fn)(x))));
    return s;
  }
  Simplify(_mode?: unknown): void {
    const was = this.$branches();
    let k = 0;
    const least = Math.min(...was.map((b) => b.path.p.length));
    while (k < least - 1 && was.every((b) => b.path.p[k] === was[0]?.path.p[k])) k++;
    this.m.clear();
    for (const b of was) this.$at(new Path(b.path.p.slice(k))).AddRange(b.items);
  }
  Reverse(): void {
    for (const b of this.$branches()) b.items.Reverse();
  }
  RenumberPaths(): void {
    const was = this.$branches();
    this.m.clear();
    for (const [i, b] of was.entries()) this.$at(new Path([i])).AddRange(b.items);
  }
  TrimExcess(): void {
    // Nothing is kept in excess.
  }
}

/* ------------------------------------------------ handing data over -- */

/** Something a plugin made that the graph carries without knowing what it is. */
export const thing = (v: unknown): Value => ({ t: 'thing', v, name: v instanceof IlObject ? v.$l.type.short : v instanceof Net ? v.$n : 'object' });
/** What a plugin gives, as a value of the graph; for an output that takes one kind of thing, as that kind. */
export function toGraph(v: unknown, kind = 'data'): Value {
  const x = unwrap(v);
  if (x === null || x === undefined) return NULL;
  if (x instanceof IlObject) return thing(x);
  if (typeof x === 'bigint') return Number(x);
  let made: Value;
  try {
    made = toValue(x);
  } catch {
    return thing(x);
  }
  // What only plugins understand goes through as it is, and not as its name.
  if (typeof made === 'string' && x instanceof Net && !(x instanceof Color) && !(x instanceof NetEnum) && !(x instanceof Path)) return thing(x);
  if (kind === 'integer' && typeof made === 'number') return Math.round(made);
  if (kind === 'text' && typeof made !== 'string') return text(x);
  if (kind === 'number' && typeof made === 'boolean') return made ? 1 : 0;
  return made;
}
/** What the graph holds, as a plugin is given it. */
export const ofGraph = (v: Value | undefined): unknown => (typeof v === 'object' && v.t === 'thing' ? v.v : fromValue(v));

const ANY = new Set(['object', 'IGH_Goo', 'IGH_QuickCast']);
/** A thing as the type a plugin asks for; undefined when it cannot be made one. */
export function fitted(glue: Glue, v: unknown, t: RT, integer = false): unknown {
  if (v === null || v === undefined) return null;
  if (t.n === '?') return fitted(glue, v, t.a[0] as RT, integer);
  if (ANY.has(t.n)) return gooOf(v, integer);
  if (t.n === 'IGH_GeometricGoo') {
    const g = gooOf(v);
    return g instanceof Goo ? (GEOMETRIC.has(g.$n) ? g : undefined) : g;
  }
  if (t.il) {
    // One of the plugin's own: as it is, out of its wrapper, or cast by it.
    if (v instanceof IlObject && glue.isInstance(v, t)) return v;
    const inner = isGoo(v) ? inside(v) : unwrap(v);
    if (inner instanceof IlObject && glue.isInstance(inner, t)) return inner;
    if (glue.u.isEnum(t)) return typeof inner === 'number' ? glue.u.enumValue(t, inner) : undefined;
    const l = glue.u.layout(t);
    if (l.root?.n.startsWith('GH_') && !l.type.isAbstract && l.type.byName.get('.ctor')?.some((m) => !m.sig.params.length)) {
      const made = glue.vm.makeNow(l);
      if (made.$h instanceof Goo && made.$has('CastFrom', 1) && made.$call('CastFrom', gooOf(v)) === true) return made;
    }
    return undefined;
  }
  let x = isGoo(v) ? inside(v) : unwrap(v);
  if (x instanceof IlObject) {
    if (glue.isInstance(x, t)) return x;
    // A wrapper of the plugin's own may know how to become it.
    if (isGoo(v) && v.$has('CastTo', 1)) {
      const cell = { v: null as unknown };
      const own = v.$has('CastTo', 1);
      if (own?.m.sig.generics === 0 && v.$call('CastTo', cell) === true) return cell.v;
    }
    return t.n === 'string' ? text(x) : undefined;
  }
  if (t.n.startsWith('GH_') && t.n !== 'GH_Path') {
    if (t.n === 'GH_ObjectWrapper') return new Goo(t.n, x);
    const kind = GOO_TYPE[t.n];
    if (kind) x = tried(x, { n: kind, a: [] });
    return x === undefined || x === null ? undefined : new Goo(t.n, x);
  }
  if (t.n === 'GeometryBase') return x instanceof Point3d ? new PointObject(xyz(x)) : x instanceof Shape ? x : undefined;
  if (t.n === 'Guid') return typeof x === 'string' ? x : undefined;
  return tried(x, t);
}
const GOO_TYPE: Readonly<Record<string, string>> = {
  GH_Integer: 'int',
  GH_Number: 'double',
  GH_String: 'string',
  GH_Boolean: 'bool',
  GH_Point: 'Point3d',
  GH_Vector: 'Vector3d',
  GH_Plane: 'Plane',
  GH_Line: 'Line',
  GH_Circle: 'Circle',
  GH_Arc: 'Arc',
  GH_Rectangle: 'Rectangle3d',
  GH_Box: 'Box',
  GH_Curve: 'Curve',
  GH_Surface: 'Brep',
  GH_Brep: 'Brep',
  GH_Mesh: 'Mesh',
  GH_SubD: 'SubD',
  GH_Interval: 'Interval',
  GH_Colour: 'Color',
  GH_Transform: 'Transform',
};
function tried(x: unknown, t: { n: string; a: [] } | RT): unknown {
  try {
    const v = fitTo(x, t);
    return v === null ? undefined : v;
  } catch (e) {
    if (e instanceof Error && e.name === 'NetThrow') return undefined;
    throw e;
  }
}
/** What a wrapper of a plugin's own holds. */
const inside = (v: IlObject): unknown => {
  const own = v.$has('get_Value', 0);
  return own ? v.$call('get_Value') : (v.$h as Goo).Value;
};

/** What a component is handed when it is worked out: its data, and a place to put its answers. */
export class DataAccess extends Net {
  readonly $n = 'IGH_DataAccess';
  /** What each output is given: one thing, a list or a tree. */
  readonly $out: ({ item: Value } | { list: Value[] } | { tree: Structure | DataTree } | null)[];
  $abort = false;
  constructor(
    private readonly glue: Glue,
    private readonly of: ComponentBase,
    private readonly ins: readonly Param[],
    private readonly outs: readonly Param[],
    /** For each input the thing, the list or the tree that came in. */
    private readonly given: readonly (Value | readonly Value[] | DataTree | undefined)[],
    readonly Iteration: number,
    private readonly at: Path,
  ) {
    super();
    this.$out = outs.map(() => null);
  }
  private index(list: readonly Param[], k: unknown, what: string): number {
    const i = typeof k === 'number' ? k : list.findIndex((p) => p.Name === k || p.NickName === k);
    if (i < 0 || i >= list.length) fail('ArgumentException', `The component has no ${what} ${typeof k === 'number' ? k : `"${text(k)}"`}.`);
    return i;
  }
  private complain(p: Param, v: unknown, t: RT): void {
    this.of.AddRuntimeMessage(LEVEL.own?.Warning, `${text(p.Name)}: ${v instanceof Net ? `a ${v.$n}` : `"${text(v)}"`} cannot be made a ${t.n.split('.').pop() ?? t.n}.`);
  }
  $item(k: unknown, cell: Cell, t: RT): boolean {
    const i = this.index(this.ins, k, 'input');
    const p = this.ins[i] as Param;
    const g = this.given[i];
    const v = Array.isArray(g) ? (g as readonly Value[])[0] : g instanceof DataTree ? undefined : (g as Value | undefined);
    if (g instanceof DataTree) {
      const x = g.AllData().$a[0];
      if (x === undefined || x === null) return false;
      cell.v = fitted(this.glue, x, t) ?? cell.v;
      return true;
    }
    const x = v === undefined ? null : ofGraph(v);
    if (x === null) return false;
    const made = fitted(this.glue, x, t, p.kind === 'Integer');
    if (made === undefined || made === null) {
      this.complain(p, x, t);
      return false;
    }
    cell.v = made;
    return true;
  }
  $list(k: unknown, into: unknown, t: RT): boolean {
    const i = this.index(this.ins, k, 'input');
    const p = this.ins[i] as Param;
    const g = this.given[i];
    const all: unknown[] = g === undefined ? [] : g instanceof DataTree ? g.AllData().$a : Array.isArray(g) ? (g as readonly Value[]).map(ofGraph) : [ofGraph(g as Value)];
    if (!all.length) return false;
    const list = into as List;
    let wrong = false;
    for (const x of all) {
      const v = x === null ? null : fitted(this.glue, x, t, p.kind === 'Integer');
      if (v === undefined && !wrong) {
        wrong = true;
        this.complain(p, x, t);
      }
      list.Add(v ?? (t.value ? this.glue.u.hostZero(t)() : null));
    }
    return true;
  }
  $tree(k: unknown, out: Cell, t: RT): boolean {
    const i = this.index(this.ins, k, 'input');
    const g = this.given[i];
    const s = new Structure();
    const of = t.n === 'IGH_Structure' || !t.a.length ? null : (t.a[0] as RT);
    const put = (x: unknown, path: Path): void => s.Append(x === null ? null : of ? (fitted(this.glue, x, of) ?? null) : gooOf(x), path);
    if (g instanceof DataTree) {
      for (const b of g.$branches()) {
        s.EnsurePath(b.path);
        for (const x of b.items.$a) put(x, b.path);
      }
    } else for (const v of Array.isArray(g) ? (g as readonly Value[]) : g === undefined ? [] : [g as Value]) put(ofGraph(v), this.at);
    out.v = s;
    return s.DataCount > 0;
  }
  SetData(k: unknown, v: unknown, _i?: unknown): boolean {
    const i = this.index(this.outs, k, 'output');
    const p = this.outs[i] as Param;
    // A list handed over as one thing stays a list.
    const x = unwrap(v);
    if ((Array.isArray(x) || (x instanceof List && x.$n === 'List')) && p.$access !== 'item') return this.SetDataList(i, x);
    this.$out[i] = { item: toGraph(v, p.$kind) };
    return true;
  }
  SetDataList(k: unknown, l: unknown, _i?: unknown): boolean {
    const i = this.index(this.outs, k, 'output');
    if (l === null || l === undefined) return false;
    this.$out[i] = { list: each(l).map((x) => toGraph(x, (this.outs[i] as Param).$kind)) };
    return true;
  }
  SetDataTree(k: unknown, t: unknown): boolean {
    const i = this.index(this.outs, k, 'output');
    if (!(t instanceof DataTree)) return false;
    this.$out[i] = { tree: t };
    return true;
  }
  BlitData(k: unknown, t: unknown, _over: unknown): boolean {
    return this.SetDataTree(k, t);
  }
  ParameterTargetPath(_i: unknown): Path {
    return this.at;
  }
  ParameterTargetIndex(_i: unknown): number {
    return this.Iteration;
  }
  IncrementIteration(): void {
    // The next time comes by itself.
  }
  AbortComponentSolution(): void {
    this.$abort = true;
  }
  DisableGapLogic(..._a: unknown[]): void {
    // Gaps are left as they are.
  }
  Util_FirstNonNullItem(l: unknown): unknown {
    return each(l).find((x) => x !== null) ?? null;
  }
  Util_CountNonNullRefs(l: unknown): number {
    return each(l).filter((x) => x !== null).length;
  }
  Util_CountNullRefs(l: unknown): number {
    return each(l).filter((x) => x === null).length;
  }
  Util_RemoveNullRefs(l: unknown): List {
    return new List(each(l).filter((x) => x !== null));
  }
  Util_EnsureNonNullCount(l: unknown, n: unknown): boolean {
    return this.Util_CountNonNullRefs(l) >= Number(n);
  }
}

/** The settings plugins keep between one time and the next, by name. */
export class Settings extends Net {
  readonly $n = 'GH_SettingsServer';
  private readonly kept = new Dict();
  GetValue(name: unknown, other: unknown): unknown {
    return this.kept.ContainsKey(name) ? this.kept.$get(name) : other;
  }
  SetValue(name: unknown, v: unknown): void {
    this.kept.$set(name, v);
  }
  ConstainsEntry(name: unknown): boolean {
    return this.kept.ContainsKey(name);
  }
  DeleteValue(name: unknown): void {
    this.kept.Remove(name);
  }
  WritePersistentSettings(): void {
    // They last as long as the window.
  }
}
/** Where plugins tell the short names and the pictures of their tabs. */
export class ComponentServer extends Net {
  readonly $n = 'GH_ComponentServer';
  readonly icons = new Map<string, Picture>();
  readonly shorts = new Map<string, string>();
  AddCategoryIcon(name: unknown, icon: unknown): void {
    if (icon) this.icons.set(text(name), icon as Picture);
  }
  AddCategoryShortName(name: unknown, s: unknown): void {
    this.shorts.set(text(name), text(s));
  }
  AddCategorySymbolName(_name: unknown, _c: unknown): void {
    // One letter for a tab that is too narrow: tabs have room here.
  }
  get Libraries(): List {
    return new List([]);
  }
  get ObjectProxies(): List {
    return new List([]);
  }
  FindAssemblyByObject(..._a: unknown[]): null {
    return null;
  }
  FindAssembly(..._a: unknown[]): null {
    return null;
  }
  EmitObjectProxy(..._a: unknown[]): null {
    return null;
  }
  EmitObject(..._a: unknown[]): null {
    return null;
  }
}
/** The names a plugin gives for itself. */
export class AssemblyInfo extends Net {
  readonly $n = 'GH_AssemblyInfo';
  $of?: IlObject;
  get Name(): string {
    return '';
  }
  get Description(): string {
    return '';
  }
  get AuthorName(): string {
    return '';
  }
  get AuthorContact(): string {
    return '';
  }
  get Version(): string {
    return '';
  }
  get AssemblyVersion(): string {
    return '';
  }
  get License(): number {
    return 0;
  }
  get Icon(): null {
    return null;
  }
  get Id(): string {
    return '00000000-0000-0000-0000-000000000000';
  }
}
export class Plain extends Net {
  $of?: IlObject;
  constructor(override readonly $n: string) {
    super();
  }
}

/* ------------------------------------------------------------ the names -- */

const COMPONENTS = ['GH_Component', 'GH_TaskCapableComponent', 'GH_DocumentObject', 'GH_ActiveObject', 'GH_ScriptComponent'];
const PARAM_BASES = ['GH_Param', 'GH_PersistentParam', 'GH_PersistentGeometryParam', 'GH_ExpressionParam', 'GH_ParameterBase'];
/** What they stand for besides themselves, for "is" and "as". */
export const GH_ROOTS: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries(
    COMPONENTS.map((n) => [
      n,
      [
        'GH_Component',
        'GH_ActiveObject',
        'GH_DocumentObject',
        'GH_InstanceDescription',
        'IGH_Component',
        'IGH_ActiveObject',
        'IGH_DocumentObject',
        'IGH_InstanceDescription',
        'IGH_PreviewObject',
        'IGH_BakeAwareObject',
        'GH_ISerializable',
      ],
    ]),
  ),
  ...Object.fromEntries(
    PARAM_BASES.map((n) => [n, ['IGH_Param', 'IGH_ActiveObject', 'IGH_DocumentObject', 'IGH_InstanceDescription', 'GH_ISerializable', 'GH_DocumentObject', 'GH_ActiveObject', ...PARAM_BASES]]),
  ),
  GH_Goo: ['IGH_Goo', 'GH_ISerializable'],
  GH_GeometricGoo: ['IGH_Goo', 'IGH_GeometricGoo', 'GH_Goo', 'GH_ISerializable'],
};

const kindOfGoo = (n: string): string => {
  const k = n.replace(/^I?GH_/, '');
  return n === 'IGH_Goo' ? 'Generic' : n === 'IGH_GeometricGoo' ? 'Geometry' : k in KINDS ? k : 'Generic';
};
const converts: Record<string, string> = {
  ToDouble: 'double',
  ToDouble_Primary: 'double',
  ToInt32: 'int',
  ToInt32_Primary: 'int',
  ToBoolean: 'bool',
  ToBoolean_Primary: 'bool',
  ToString: 'string',
  ToString_Primary: 'string',
  ToPoint3d: 'Point3d',
  ToPoint3d_Primary: 'Point3d',
  ToVector3d: 'Vector3d',
  ToVector3d_Primary: 'Vector3d',
  ToPlane: 'Plane',
  ToPlane_Primary: 'Plane',
  ToLine: 'Line',
  ToCircle: 'Circle',
  ToArc: 'Arc',
  ToRectangle3d: 'Rectangle3d',
  ToBox: 'Box',
  ToCurve: 'Curve',
  ToCurve_Primary: 'Curve',
  ToSurface: 'Surface',
  ToBrep: 'Brep',
  ToBrep_Primary: 'Brep',
  ToMesh: 'Mesh',
  ToMesh_Primary: 'Mesh',
  ToSubD: 'SubD',
  ToInterval: 'Interval',
  ToColor: 'Color',
  ToTransform: 'Transform',
};

/** Types and special ways of a plugin's Grasshopper; `server` hears of its tabs. */
export function grasshopper(server: ComponentServer): { types: HostType[]; specials: Record<string, Special> } {
  const settings = new Settings();
  const types: HostType[] = [
    ACCESS,
    LEVEL,
    EXPOSURE,
    makeEnum('GH_LoadingInstruction', ['Proceed', 'Abort']),
    makeEnum('GH_LibraryLicense', ['unset', 'opensource', 'free', 'educational', 'beta', 'trial', 'commercial', 'expired', 'developer'], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
    makeEnum('GH_DataMapping', ['None', 'Flatten', 'Graft']),
    makeEnum('GH_Conversion', ['Primary', 'Secondary', 'Both'], [1, 2, 3]),
    makeEnum('GH_ParameterSide', ['Input', 'Output']),
    makeEnum('GH_ParamWireDisplay', ['default', 'faint', 'hidden']),
    makeEnum('GH_SolutionPhase', ['Blank', 'Collecting', 'Collected', 'Computing', 'Computed', 'Failed']),
    makeEnum('GH_IconDisplayMode', ['application', 'name', 'icon']),
    makeEnum('GH_ParamKind', ['unknown', 'floating', 'input', 'output']),
    makeEnum('GH_ParamData', ['void', 'remote', 'local'], [0, 1, 2]),
    makeEnum('GH_DocumentContext', ['None', 'Open', 'Loaded', 'Unloaded', 'Close', 'Lock', 'Unlock']),
    makeEnum('GH_SimplificationMode', ['CollapseLeadingOverlaps', 'CollapseAllOverlaps']),
    ...COMPONENTS.map((name): HostType => ({ name, is: (v) => v instanceof ComponentBase, make: (a) => new ComponentBase(name, a) })),
    ...[
      'GH_InstanceDescription',
      'IGH_Component',
      'IGH_ActiveObject',
      'IGH_DocumentObject',
      'IGH_InstanceDescription',
      'IGH_PreviewObject',
      'IGH_BakeAwareObject',
      'IGH_VariableParameterComponent',
      'IGH_TaskCapableComponent',
    ].map((name): HostType => ({ name, is: (v) => v instanceof ComponentBase || (v instanceof Param && /Instance|Object/.test(name)) })),
    { name: 'GH_InputParamManager', is: (v) => v instanceof ParamManager },
    { name: 'GH_OutputParamManager', is: (v) => v instanceof ParamManager },
    { name: 'GH_ParamManager', is: (v) => v instanceof ParamManager },
    { name: 'GH_ComponentParamServer', is: (v) => v instanceof ParamServer },
    { name: 'IGH_DataAccess', is: (v) => v instanceof DataAccess },
    { name: 'IGH_Param', is: (v) => v instanceof Param },
    ...PARAM_BASES.map((name): HostType => ({ name, is: (v) => v instanceof Param })),
    ...Object.keys(KINDS).map((k): HostType => ({ name: `Param_${k}`, is: (v) => v instanceof Param && v.kind === k, make: () => new Param(k) })),
    ...['Param_GenericObject', 'Param_StructurePath', 'Param_Colour', 'Param_FilePath', 'Param_OGLShader', 'Param_ScriptVariable'].map(
      (name): HostType => ({
        name,
        is: (v) => v instanceof Param,
        make: () => new Param(name === 'Param_GenericObject' || name === 'Param_OGLShader' ? 'Generic' : name.slice(6)),
      }),
    ),
    { name: 'GH_Structure', is: (v) => v instanceof Structure, make: (a) => (a[0] instanceof DataTree ? Structure.of(a[0]) : new Structure()) },
    { name: 'IGH_Structure', is: (v) => v instanceof DataTree },
    { name: 'IGH_DataTree', is: (v) => v instanceof DataTree },
    { name: 'IGH_Goo', is: (v) => v instanceof Goo },
    { name: 'IGH_QuickCast', is: (v) => v instanceof Goo },
    { name: 'IGH_GeometricGoo', is: (v) => v instanceof Goo && GEOMETRIC.has(v.$n) },
    { name: 'GH_Goo', is: (v) => v instanceof Goo, make: (a) => new Goo('GH_Goo', a[0] instanceof Goo ? a[0].Value : (a[0] ?? null)) },
    { name: 'GH_GeometricGoo', is: (v) => v instanceof Goo, make: (a) => new Goo('GH_GeometricGoo', a[0] instanceof Goo ? a[0].Value : (a[0] ?? null)) },
    { name: 'GH_SimpleGoo', is: (v) => v instanceof Goo, make: (a) => new Goo('GH_Goo', a[0] ?? null) },
    { name: 'GH_StructurePath', is: (v) => v instanceof Goo && v.$n === 'GH_StructurePath', make: (a) => new Goo('GH_StructurePath', a[0] ?? null) },
    { name: 'GH_PointCloud', is: (v) => v instanceof Goo && v.$n === 'GH_PointCloud', make: (a) => new Goo('GH_PointCloud', a[0] ?? null) },
    { name: 'GH_ComplexNumber', is: (v) => v instanceof Goo && v.$n === 'GH_ComplexNumber', make: (a) => new Goo('GH_ComplexNumber', a[0] ?? null) },
    { name: 'GH_AssemblyInfo', is: (v) => v instanceof AssemblyInfo, make: () => new AssemblyInfo() },
    { name: 'GH_AssemblyPriority', is: (v) => v instanceof Plain && v.$n === 'GH_AssemblyPriority', make: () => new Plain('GH_AssemblyPriority') },
    { name: 'GH_Document', is: (v) => v instanceof GraphDocument },
    { name: 'GH_ComponentServer', is: (v) => v instanceof ComponentServer },
    { name: 'GH_SettingsServer', is: (v) => v instanceof Settings, make: () => new Settings() },
    { name: 'GH_IReader', is: (v) => v instanceof Kept },
    { name: 'GH_IWriter', is: (v) => v instanceof Kept },
    { name: 'GH_ISerializable', is: (v) => v instanceof ComponentBase || v instanceof Goo },
    {
      // How the canvas is drawn; only what components ask about is here.
      name: 'CentralSettings',
      is: () => false,
      own: { CanvasFullNames: false, CanvasObsoleteTags: true, CanvasObjectIcons: false, CanvasFancyWires: true, PreviewMeshEdges: true, PreviewPlaneRadius: 5, PreviewGridWire: false },
    },
    {
      name: 'Instances',
      is: () => false,
      own: {
        ComponentServer: server,
        ActiveCanvas: null,
        DocumentEditor: null,
        DocumentServer: null,
        ActiveDocument: null,
        ActiveRhinoDoc: null,
        Settings: settings,
        InvalidateCanvas: () => undefined,
        RedrawAll: () => undefined,
        RedrawCanvas: () => undefined,
      },
    },
    { name: 'GH_Convert', is: () => false },
    { name: 'GH_ColourGradient', is: () => false },
  ];
  const plain =
    (f: Fn): Special =>
    () =>
      f;
  const made: Record<string, Special> = {
    'IGH_DataAccess.GetData': (t) => (da, k, cell) => (da as DataAccess).$item(k, cell as Cell, t.own[0] as RT),
    'IGH_DataAccess.GetDataList': (t) => (da, k, l) => (da as DataAccess).$list(k, l, t.own[0] as RT),
    'IGH_DataAccess.GetDataTree': (t) => (da, k, cell) =>
      (da as DataAccess).$tree(
        k,
        cell as Cell,
        (t.params[1]?.a[0] as RT | undefined)?.a[0]?.il || t.own.length ? ({ n: 'GH_Structure', a: t.own } as unknown as RT) : ((t.params[1]?.a[0] as RT) ?? (t.own[0] as RT)),
      ),
    'GH_DocumentObject.Menu_AppendItem': plain(appendItem),
    'GH_DocumentObject.Menu_AppendSeparator': plain(appendSeparator),
    'GH_DocumentObject.Menu_AppendTextItem': plain(appendText),
    'GH_DocumentObject.Menu_AppendGenericMenuItem': plain(appendItem),
    'GH_DocumentObject.Menu_AppendCustomItem': plain((m) => appendItem(m, '')),
    'GH_Structure.op_Implicit': plain((x) => x),
    'GH_Path..ctor': plain((...a) => (a.length === 1 && a[0] instanceof Path ? a[0] : new Path(a.length === 1 && canEach(a[0]) ? each(a[0]).map(Number) : a.map(Number)))),
    'GH_Path.get_Indices': (_t, glue) => (p) => glue.typed([...(p as Path).p], glue.u.prim('int')),
    'GH_Path.CompareTo': plain((a, b) => {
      const [p, q] = [(a as Path).p, (b as Path).p];
      for (let i = 0; i < Math.max(p.length, q.length); i++) if ((p[i] ?? -1) !== (q[i] ?? -1)) return (p[i] ?? -1) - (q[i] ?? -1) < 0 ? -1 : 1;
      return 0;
    }),
    'GH_Path.op_Equality': plain((a, b) => equal(a, b)),
    'GH_Path.op_Inequality': plain((a, b) => !equal(a, b)),
    'GH_Path.GetHashCode': plain((p) => hashOf(text(p))),
    'GH_Path.get_Valid': plain((p) => (p as Path).p.length > 0),
    'GH_Path.Increment': plain((p, i, by = 1) => new Path((p as Path).p.map((x, k) => (k === (Number(i) < 0 ? (p as Path).p.length + Number(i) : Number(i)) ? x + Number(by) : x)))),
    'GH_Path.IsAncestor': plain((a, b, out) => {
      const [p, q] = [(a as Path).p, (b as Path).p];
      const yes = p.length < q.length && p.every((x, i) => x === q[i]);
      if (out) (out as Cell).v = q.length - p.length;
      return yes;
    }),
    'GH_Path.ToString': plain((p) => text(p)),
    'DataTree..ctor':
      (_t, glue) =>
      (...a) => {
        const d = new DataTree();
        const from = a[0];
        if (from instanceof DataTree) d.MergeTree(from);
        else if (from !== null && from !== undefined && canEach(from)) d.AddRange(from, a[1] ?? new Path([0]));
        void glue;
        return d;
      },
    'RhinoApp.InvokeOnUiThread': plain((f, a) => (typeof f === 'function' ? (f as Fn)(...(Array.isArray(a) ? a : [])) : undefined)),
    'RhinoApp.InvokeAndWait': plain((f) => (f as Fn)()),
    'GH_Goo.get_Value': plain((g) => (g as Goo).Value),
    'IGH_Goo.CastTo': (t, glue) => (goo, cell) => {
      const v = fitted(glue, goo, (t.own[0] ?? t.params[0]?.a[0]) as RT);
      if (v === undefined || v === null) return false;
      (cell as Cell).v = v;
      return true;
    },
    'GH_Convert.ToGoo': plain((v) => gooOf(v)),
    'GH_Convert.ToGeometricGoo': plain((v) => {
      const g = gooOf(v);
      return g instanceof Goo && !GEOMETRIC.has(g.$n) ? null : g;
    }),
    'GH_Convert.ToGeometryBase': plain((v) => {
      const x = unwrap(v);
      return x instanceof Point3d ? new PointObject(xyz(x)) : x instanceof Shape ? x : null;
    }),
    'GH_Convert.ObjRefToGeometry': plain(() => null),
    'GH_Convert.ToVariantArray': plain((s) => each(s).map((x) => unwrap(x))),
    'GH_Convert.ToRectangle': plain((v) => v),
    'GH_Convert.ToPoint': plain((v) => v),
    'GH_Convert.ToSize': plain((v) => v),
  };
  for (const [name, n] of Object.entries(converts))
    made[`GH_Convert.${name}`] = (_t, glue) => (v, cell) => {
      const x = v === null ? undefined : fitted(glue, v, glue.u.named(n));
      if (x === undefined || x === null) return false;
      (cell as Cell).v = x;
      return true;
    };
  for (const name of COMPONENTS)
    made[`${name}..ctor`] =
      () =>
      (...a) => {
        const of = a.at(-1) instanceof IlObject ? (a.pop() as IlObject) : null;
        const c = new ComponentBase(name, a);
        if (!of) return c;
        c.$of = of;
        of.$h = c;
        for (const [method, manager, list] of [
          ['RegisterInputParams', 'GH_InputParamManager', c.Params.Input],
          ['RegisterOutputParams', 'GH_OutputParamManager', c.Params.Output],
        ] as const) {
          if (!of.$has(method, 1)) continue;
          of.$call(method, new ParamManager(manager, list.$a as Param[]));
        }
        c.Params.$changed = false;
        return c;
      };
  for (const name of PARAM_BASES)
    made[`${name}..ctor`] =
      (t) =>
      (...a) => {
        if (a.at(-1) instanceof IlObject) a.pop();
        const p = new Param(kindOfGoo((t.owner.a[0] as RT | undefined)?.n ?? 'IGH_Goo'));
        [p.Name, p.NickName, p.Description, p.Category, p.SubCategory] = a.filter((x) => typeof x === 'string');
        return p;
      };
  return { types, specials: made };
}
