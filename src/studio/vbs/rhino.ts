/**
 * Rhino's methods for scripts (`Rhino.AddLine`, `Rhino.GetPoint`, `Rhino.CurveLength`…), done
 * on the model as it stands: what a script makes is there at once to be measured, and what it
 * asks is asked there and then.
 *
 * The methods keep RhinoScript's names, the order of what they are given, and what they give
 * back: points and vectors as arrays of three numbers, planes as arrays of an origin and three
 * axes, colours as numbers (as RGB gives), objects by their ids, and Null where something is
 * not there or cannot be done.
 */
import { applyMatrix, cross, dot, type Matrix, type NurbsCurve, type NurbsSurface, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import type { ModelObject, ObjectKind } from '../../lib/nurbs/model';
import { type Plane, planeFrom, WORLD_XY } from '../../lib/nurbs/more';
import { GRIP, gripKey, gripPoints, parseGrip } from '../grips';
import type { CommandUI } from '../types';
import type { HostMethod, ScriptHost } from './run';
import { isArr, num, roundEven, text, truth } from './values';

/** Thrown where RhinoScript answers Null: no such object, not that kind of object, nothing found. */
export const NONE: unique symbol = Symbol('Null');

export interface Method {
  readonly name: string;
  readonly group: string;
  /** What it is given, as its documentation writes it: "start, end [, degree]". */
  readonly params: string;
  readonly help: string;
  /** True when it may take time: it asks, runs a command or builds a solid. */
  readonly wait: boolean;
  readonly run: (c: Ctx, a: unknown[]) => unknown;
}

/** Makers of methods for one group: `m` for those that answer at once, `w` for those that take time. */
export function group(name: string) {
  const make =
    (wait: boolean) =>
    (method: string, params: string, help: string, run: Method['run']): Method => ({ name: method, group: name, params, help, wait, run });
  return { m: make(false), w: make(true) };
}

const given = (v: unknown): boolean => v !== undefined && v !== null;
const isVec = (v: unknown): v is number[] =>
  isArr(v) && (v.length === 3 || v.length === 2) && v.every((x) => typeof x === 'number' || (typeof x === 'string' && x.trim() !== '' && !Number.isNaN(Number(x))));

/** Kinds of object by the numbers RhinoScript knows them by. */
const TYPE: Readonly<Partial<Record<ObjectKind, number>>> = {
  point: 1,
  cloud: 2,
  curve: 4,
  surface: 8,
  brep: 16,
  mesh: 32,
  light: 256,
  note: 512,
  instance: 4096,
  subd: 262144,
  clip: 536870912,
  cage: 134217728,
  picture: 8,
};

export function typeOf(o: ModelObject): number {
  if (o.kind === 'brep') return o.brep?.faces === 1 ? 8 : 16;
  if (o.kind === 'note') return o.note?.type === 'dot' ? 8192 : o.note?.type === 'hatch' ? 65536 : 512;
  return TYPE[o.kind] ?? 0;
}

/** What a script works with: the model, and ways to read what methods are given. */
export class Ctx {
  /** What the making call before made (LastCreatedObjects). */
  created: string[] = [];
  /** The command Rhino.Command ran last, and how it went: 0 well, 3 it failed, 4 there is no such command. */
  ran: { name: string; result: number } | null = null;
  /** What scripts keep between one another while the program runs (GetSettings-like stores are not files here). */
  readonly notes = new Map<string, string>();
  constructor(
    readonly ui: CommandUI,
    readonly out: (line: string) => void,
    readonly unitName: string,
    readonly hasCommand: (name: string) => boolean,
  ) {}

  // ------------------------------------------------------- what is given

  given = given;
  num(v: unknown, what: string, fallback?: number): number {
    if (!given(v)) {
      if (fallback === undefined) throw new Error(`${what} is missing: a number is needed.`);
      return fallback;
    }
    if (isArr(v)) throw new Error(`${what} is an array, where a number is needed.`);
    const n = num(v);
    if (!Number.isFinite(n)) throw new Error(`${what} is not a number that can be used.`);
    return n;
  }
  int(v: unknown, what: string, fallback?: number): number {
    return roundEven(this.num(v, what, fallback));
  }
  bool(v: unknown, fallback: boolean): boolean {
    return given(v) ? truth(v) : fallback;
  }
  str(v: unknown, what: string, fallback?: string): string {
    if (!given(v)) {
      if (fallback === undefined) throw new Error(`${what} is missing: a text is needed.`);
      return fallback;
    }
    if (isArr(v)) throw new Error(`${what} is an array, where a text is needed.`);
    return text(v);
  }
  /** A point or vector: an array of three numbers (or two, on the ground), or "x,y,z". */
  pt(v: unknown, what = 'The point'): Vec3 {
    if (typeof v === 'string' && /^\s*-?[\d.]/.test(v)) v = v.split(',');
    if (!isVec(v)) throw new Error(`${what} is not a point: a point is an array of three numbers, as Array(1, 2, 3)${v === null ? ' (there is Null: was something cancelled, or not found?)' : ''}.`);
    return [Number(v[0]), Number(v[1]), v.length === 3 ? Number(v[2]) : 0];
  }
  pts(v: unknown, what = 'The points', least = 1): Vec3[] {
    if (!isArr(v)) throw new Error(`${what} are not an array of points${v === null ? ' (there is Null: was something cancelled, or not found?)' : ''}.`);
    const out = v.map((p, i) => this.pt(p, `${what}: element ${i}`));
    // Too few to make anything of: Null to the script, as Rhino answers.
    if (out.length < least) throw NONE;
    return out;
  }
  /** A plane: an array of an origin and two or three axes; a lone point stands for the world's plane moved there. */
  plane(v: unknown, what = 'The plane'): Plane {
    if (isVec(v)) return { ...WORLD_XY, o: this.pt(v) };
    if (isArr(v) && v.length >= 3 && v.slice(0, 3).every(isVec)) {
      const [o, x, y] = [this.pt(v[0]), this.pt(v[1]), this.pt(v[2])];
      if (Math.hypot(...cross(x, y)) < 1e-12) throw new Error(`${what} has axes that run the same way.`);
      return planeFrom(o, x, y);
    }
    throw new Error(`${what} is not a plane: a plane is an array of an origin and its x and y axes (Rhino.WorldXYPlane gives one).`);
  }
  planeOut(p: Plane): Vec3[] {
    return [[...p.o], [...p.x], [...p.y], [...p.z]];
  }
  /** A 4×4 transformation: an array of four rows of four numbers. */
  xform(v: unknown, what = 'The transformation'): Matrix {
    if (!isArr(v) || v.length !== 4 || !v.every((r) => isArr(r) && r.length === 4))
      throw new Error(`${what} is not a transformation: one is an array of four rows of four numbers (Rhino.XformTranslation gives one).`);
    return (v as unknown[][]).flat().map((x) => num(x));
  }
  xformOut(m: Matrix): number[][] {
    return [0, 4, 8, 12].map((i) => m.slice(i, i + 4));
  }
  /** One id or several, as a list. */
  ids(v: unknown, what = 'The objects'): string[] {
    if (typeof v === 'string') return [v];
    if (isArr(v) && v.every((x) => typeof x === 'string')) return v as string[];
    throw new Error(`${what} are not given by their ids${v === null ? ' (there is Null: was something cancelled, or not found?)' : ''}.`);
  }
  /** A colour as '#rrggbb', from the number RGB gives (or an array of red, green and blue). */
  colour(v: unknown, what = 'The colour'): string {
    const two = (n: number) =>
      Math.max(0, Math.min(255, Math.round(n)))
        .toString(16)
        .padStart(2, '0');
    if (isArr(v) && v.length >= 3) return `#${two(num(v[0]))}${two(num(v[1]))}${two(num(v[2]))}`;
    const n = this.int(v, what);
    return `#${two(n & 255)}${two((n >> 8) & 255)}${two((n >> 16) & 255)}`;
  }
  /** A colour as the number RGB gives, from that number or from an array of red, green and blue. */
  colourIn(v: unknown, what = 'The colour'): number {
    return this.colourOut(this.colour(v, what));
  }
  colourOut(hex: string | undefined): number {
    const h = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex ?? '');
    return h ? Number.parseInt(h[1] as string, 16) + Number.parseInt(h[2] as string, 16) * 256 + Number.parseInt(h[3] as string, 16) * 65536 : 0;
  }

  // ------------------------------------------------------------ the model

  all(): ModelObject[] {
    return this.ui.all().filter((o) => !o.ref);
  }
  find(id: unknown): ModelObject | undefined {
    if (typeof id !== 'string') return undefined;
    if (id.startsWith(GRIP)) return this.grip(id);
    return this.known().get(id) ?? this.loose.get(id);
  }
  /** A control point by its own id, as a point that can be asked about and moved. */
  private grip(id: string): ModelObject | undefined {
    const at = parseGrip(id.slice(GRIP.length));
    const owner = this.known().get(at.id);
    const point = owner ? gripPoints(owner)?.[at.index] : undefined;
    return owner && point ? { id, name: '', layer: owner.layer, kind: 'point', point } : undefined;
  }
  /** The control points that are shown, each as a point of its own. */
  grips(): ModelObject[] {
    const shown = new Set(this.ui.pointsFor());
    if (this.ui.flag('points')) for (const o of this.ui.selection()) shown.add(o.id);
    return this.ui
      .doc()
      .objects.flatMap((o) => (shown.has(o.id) ? (gripPoints(o) ?? []).map((point, i): ModelObject => ({ id: GRIP + gripKey(o.id, i), name: '', layer: o.layer, kind: 'point', point })) : []));
  }
  /** Things methods are asked about that are in no model: a piece of a curve, or geometry of a Python script. */
  readonly loose = new Map<string, ModelObject>();
  loosely(o: ModelObject): string {
    this.loose.set(o.id, o);
    return o.id;
  }
  private index: { of: readonly ModelObject[]; map: Map<string, ModelObject> } | null = null;
  /** The objects of the model by id, looked through once for as long as the model stays as it is. */
  private known(): Map<string, ModelObject> {
    const all = this.ui.doc().objects;
    if (this.index?.of !== all) this.index = { of: all, map: new Map(all.map((o) => [o.id, o])) };
    return this.index.map;
  }
  /** The object of that id; Null to the script when there is none. */
  obj(v: unknown, what = 'The object'): ModelObject {
    if (typeof v !== 'string')
      throw new Error(`${what} is not given by its id${v === null ? ' (there is Null: was something cancelled, or not found?)' : isArr(v) ? ' (there is an array: one object is needed)' : ''}.`);
    const o = this.find(v);
    if (!o) throw NONE;
    return o;
  }
  objs(v: unknown, what = 'The objects'): ModelObject[] {
    const wanted = this.ids(v, what);
    const out = wanted.map((id) => this.find(id)).filter((o): o is ModelObject => Boolean(o));
    if (!out.length) throw NONE;
    return out;
  }
  curve(v: unknown, what = 'The curve'): NurbsCurve {
    const o = this.obj(v, what);
    if (!o.curve) throw NONE;
    return o.curve;
  }
  surface(v: unknown, what = 'The surface'): NurbsSurface {
    const o = this.obj(v, what);
    if (!o.surface) throw NONE;
    return o.surface;
  }
  /** Adds objects to the model, and gives their ids. */
  add(objects: readonly ModelObject[]): string[] {
    if (!objects.length) throw NONE;
    this.ui.add(objects);
    this.created = objects.map((o) => o.id);
    return this.created;
  }
  add1(o: ModelObject): string {
    return this.add([o])[0] as string;
  }
  /** Puts an object in the place of the one it was made from, under the same id. */
  put(old: ModelObject, next: ModelObject): void {
    this.ui.replace([old], [{ ...next, id: old.id }]);
  }
  /** Changes what is recorded of objects (names, layers, colours), as one change. */
  edit(ids: ReadonlySet<string>, change: (o: ModelObject) => ModelObject): void {
    this.ui.change((d) => ({ ...d, objects: d.objects.map((o) => (ids.has(o.id) ? change(o) : o)) }));
  }
  /** Runs a command line as if typed, with nothing of the script's own answers given to it; answers with what it made. What it says stays unsaid, unless the script itself asked for the command. */
  async command(line: string, quiet = true): Promise<ModelObject[]> {
    const mine = this.ui.typed();
    const before = new Set(this.ui.all().map((o) => o.id));
    if (quiet) this.ui.hush(true);
    try {
      await this.ui.run(line);
    } finally {
      if (quiet) this.ui.hush(false);
      // Words of the line the command did not take are dropped; the script's own answers go back.
      this.ui.typed();
      this.ui.typed(mine);
    }
    const made = this.ui.all().filter((o) => !before.has(o.id));
    if (made.length) this.created = made.map((o) => o.id);
    return made;
  }
  /** The kinds of object a number of RhinoScript's stands for (4 curves, 8 surfaces, 16 polysurfaces…); none for all. */
  kinds(mask: number): ObjectKind[] {
    if (!mask) return [];
    const out = new Set<ObjectKind>();
    for (const [kind, bit] of Object.entries(TYPE) as [ObjectKind, number][]) if (mask & bit) out.add(kind);
    // A surface may be a trimmed one, which is kept as a polysurface of one face; text dots and hatches are notes.
    if (mask & 8) out.add('brep');
    if (mask & (8192 | 65536)) out.add('note');
    return [...out];
  }
  fits(o: ModelObject, mask: number): boolean {
    return !mask || (typeOf(o) & mask) !== 0;
  }
  tolerance(): number {
    return this.ui.doc().tolerance || 0.001;
  }
  /** A tolerance that may be told; left out, or less than nothing (as Rhino's Python has it), it is the model's. */
  within(v: unknown, what = 'The tolerance'): number {
    const t = this.num(v, what, -1);
    return t < 0 ? this.tolerance() : t;
  }
}

export const deg = (r: number): number => (r * 180) / Math.PI;
export const rad = (d: number): number => (d * Math.PI) / 180;
export const vec = (v: readonly number[]): Vec3 => [v[0] as number, v[1] as number, v[2] as number];
export const len = (v: readonly number[]): number => Math.hypot(v[0] as number, v[1] as number, v[2] as number);
/** The angle between two directions, in degrees. */
export const between = (a: Vec3, b: Vec3): number => {
  const [x, y] = [unit(a), unit(b)];
  return deg(Math.acos(Math.max(-1, Math.min(1, dot(x, y)))));
};
export const applyTo = (m: Matrix, p: Vec3): Vec3 => applyMatrix(m, p);
export const direction = (m: Matrix, v: Vec3): Vec3 => sub(applyMatrix(m, v), applyMatrix(m, [0, 0, 0]));

/** The methods, and the model they work on, as a script's Rhino. */
export class RhinoHost implements ScriptHost {
  private readonly table = new Map<string, Method>();
  /** The methods a script called, by name: so that tests can tell which were never tried. */
  readonly used = new Set<string>();

  constructor(
    readonly ctx: Ctx,
    methods: readonly Method[],
    private readonly stopsOn: (e: unknown) => boolean,
  ) {
    for (const m of methods) this.table.set(m.name.toLowerCase(), m);
  }

  object(name: string): boolean {
    return name === 'rhino';
  }

  method(_object: string, name: string): HostMethod | null {
    const m = this.table.get(name.toLowerCase());
    if (!m) return null;
    const failed = (e: unknown): null => {
      if (e === NONE) return null;
      if (this.stopsOn(e)) throw e;
      throw new Error(`Rhino.${m.name}: ${e instanceof Error ? e.message : String(e)}`);
    };
    if (m.wait)
      return {
        wait: true,
        run: async (args) => {
          this.used.add(m.name);
          try {
            return await m.run(this.ctx, args);
          } catch (e) {
            return failed(e);
          }
        },
      };
    return {
      wait: false,
      run: (args) => {
        this.used.add(m.name);
        try {
          return m.run(this.ctx, args);
        } catch (e) {
          return failed(e);
        }
      },
    };
  }

  async breathe(): Promise<void> {
    await this.ctx.ui.wait(0);
    if (this.ctx.ui.stopped()) throw new ScriptHalt();
  }

  stops(e: unknown): boolean {
    return e instanceof ScriptHalt || this.stopsOn(e);
  }
}

/** Esc pressed while a script was busy. */
export class ScriptHalt extends Error {
  constructor() {
    super('The script was stopped.');
  }
}
