/**
 * Turns a script read from C# or Visual Basic (./ast.ts) into functions and runs it.
 *
 * Nothing is handed to the browser to evaluate: every expression becomes a small function, and
 * names lead only to what the script defines or what runtime.ts and geometry.ts offer.  Types
 * are followed as far as is needed to reckon as .NET does (7 / 2 is 3 between whole numbers),
 * and a loop that never ends is stopped.
 */
import {
  ARRAY,
  type Arg,
  type ArrayItems,
  BOOL,
  DOUBLE,
  type Expr,
  type Field,
  INT,
  type Init,
  type Method,
  NetError,
  type NetType,
  OBJECT,
  type Pattern,
  type Property,
  type Source,
  STRING,
  type Stmt,
  T,
  type TypeDecl,
  VOID,
} from './ast';
import { parseCSharp } from './csharp';
import {
  compare,
  convert,
  Dict,
  each,
  equal,
  fail,
  formatted,
  Grid,
  getAt,
  type HostType,
  isNumber,
  isWhole,
  List,
  member,
  Net,
  NetEnum,
  NetException,
  NetThrow,
  NetTypeName,
  Seq,
  setAt,
  setMember,
  Tuple,
  text,
  useCallObject,
  useObjectCompare,
  useObjectEqual,
  useObjectKey,
  useObjectText,
  val,
} from './runtime';

interface Frame {
  /** The variables of the function running; those that inner functions share are in cells of their own. */
  v: unknown[];
  self: Obj | null;
  r: unknown;
  y: unknown[] | null;
}
type Run = (f: Frame) => unknown;
/** What a statement says to the one round it: go on, or leave a loop, go round again, or leave the function. */
enum Sig {
  On = 0,
  Break = 1,
  Again = 2,
  Return = 3,
  BreakFor = 4,
  BreakDo = 5,
  AgainFor = 6,
  AgainDo = 7,
}
type Do = (f: Frame) => Sig;
interface Code {
  readonly t: NetType;
  readonly run: Run;
  /** Puts a value there, where that can be done. */
  readonly set?: (f: Frame, v: unknown) => void;
  /** It names something kept somewhere: what is handed over by value must be copied. */
  readonly kept?: boolean;
}
type Ent =
  | { readonly k: 'code'; readonly c: Code }
  | { readonly k: 'type'; readonly t: NetType; readonly host?: HostType; readonly cls?: Cls }
  | { readonly k: 'space'; readonly name: string }
  | { readonly k: 'group'; readonly name: string; readonly list: readonly Made[]; readonly self: Run | null };
interface Var {
  readonly slot: number;
  readonly t: NetType;
  readonly cell: boolean;
  readonly fn?: Method;
}
interface Ctx {
  slots: number;
  /** Its variables live in cells, because a function inside it shares them. */
  readonly cells: boolean;
  readonly cls: Cls | null;
  readonly fixed: boolean;
  readonly returns: NetType;
  readonly generic: ReadonlySet<string>;
}
class Scope {
  readonly vars = new Map<string, Var>();
  constructor(
    readonly up: Scope | null,
    readonly ctx: Ctx,
  ) {}
}
interface Made {
  readonly m: Method;
  readonly cls: Cls | null;
  run?: (self: Obj | null, args: unknown[]) => unknown;
}
interface Prop {
  readonly p: Property;
  readonly get?: Made;
  readonly set?: Made;
}
interface Cls {
  readonly decl: TypeDecl;
  readonly name: string;
  base: Cls | null;
  readonly outer: Cls | null;
  readonly fields: Map<string, Field>;
  readonly props: Map<string, Prop>;
  readonly methods: Map<string, Made[]>;
  readonly makers: Made[];
  readonly own: Record<string, unknown>;
  readonly value: boolean;
  readonly host?: HostType;
  ready: boolean;
}
/** An object of a type the script defines. */
class Obj {
  readonly $f: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  constructor(
    readonly $c: Cls,
    readonly $m: Machine,
  ) {}
  get $v(): boolean {
    return this.$c.value;
  }
  $copy(): Obj {
    const o = new Obj(this.$c, this.$m);
    for (const k of Object.keys(this.$f)) o.$f[k] = val(this.$f[k]);
    return o;
  }
}
// Objects of the scripts' own types, met by the ready-made lists and texts, ask the script they come from.
useObjectText((v) => (v as Obj).$m.textOf(v as Obj));
useObjectEqual((a, b) => (a as Obj).$m.sameObject(a as Obj, b));
useObjectKey((v) => (v instanceof Obj ? v.$m.keyOf(v) : v));
useObjectCompare((a, b) => (a instanceof Obj ? a.$m.compared(a, b) : null));
useCallObject((x, name, args) => {
  if (x instanceof Obj) return x.$m.call(x, name, args);
  const f = member(x, name);
  return typeof f === 'function' ? (f as (...a: unknown[]) => unknown)(...args) : fail('InvalidOperationException', `A ${nameOf(x)} has no method "${name}" here.`);
});

/** The time a script may take is up: nothing in the script can catch it. */
class TimeUp extends Error {}

export interface Options {
  readonly types: readonly HostType[];
  /** How long it may run, in milliseconds. */
  readonly limit: number;
  readonly now: () => number;
  /** Names do not mind capitals (Visual Basic). */
  readonly loose?: boolean;
  /** What any function of the script can use by its bare name: Print, Component, RhinoDocument. */
  readonly also?: HostType;
  /** Names loose statements can use without asking for them: the inputs and outputs of the component. */
  readonly names?: readonly { readonly name: string; readonly type: NetType }[];
}

const SPACES = new Set([
  'System',
  'Collections',
  'Generic',
  'Linq',
  'Rhino',
  'Geometry',
  'Drawing',
  'Text',
  'Diagnostics',
  'Globalization',
  'Grasshopper',
  'Kernel',
  'Data',
  'Types',
  'Intersect',
  'global',
  'My',
  'Microsoft',
  'VisualBasic',
  'ObjectModel',
  'Windows',
  'Forms',
  'Special',
  'Display',
  'DocObjects',
  'IO',
  'Collections3d',
]);
const REFERENCE_NAMES: Readonly<Record<string, string>> = {
  Int32: 'int',
  Int64: 'long',
  Int16: 'short',
  Byte: 'byte',
  SByte: 'sbyte',
  UInt32: 'uint',
  UInt64: 'ulong',
  UInt16: 'ushort',
  Double: 'double',
  Single: 'float',
  Decimal: 'decimal',
  Boolean: 'bool',
  String: 'string',
  Char: 'char',
  Object: 'object',
  dynamic: 'object',
  Nullable: '?',
};
const SEQ = new Set(['List', 'IEnumerable', 'IList', 'ICollection', 'IReadOnlyList', 'IOrderedEnumerable', 'HashSet', 'ISet', 'SortedSet', 'Queue', 'Stack', 'RhinoList', 'IQueryable']);
const DICT = new Set(['Dictionary', 'IDictionary', 'SortedDictionary', 'SortedList']);
const LINQ_SAME = new Set([
  'Where',
  'OrderBy',
  'OrderByDescending',
  'ThenBy',
  'ThenByDescending',
  'Order',
  'OrderDescending',
  'Reverse',
  'Take',
  'Skip',
  'TakeLast',
  'SkipLast',
  'TakeWhile',
  'SkipWhile',
  'Concat',
  'Append',
  'Prepend',
  'Distinct',
  'DistinctBy',
  'Union',
  'Intersect',
  'Except',
  'DefaultIfEmpty',
  'AsEnumerable',
  'AsParallel',
]);
const LINQ_ONE = new Set([
  'First',
  'FirstOrDefault',
  'Last',
  'LastOrDefault',
  'Single',
  'SingleOrDefault',
  'ElementAt',
  'ElementAtOrDefault',
  'MinBy',
  'MaxBy',
  'Find',
  'FindLast',
  'Dequeue',
  'Pop',
  'Peek',
]);
const LINQ_BOOL = new Set(['Any', 'All', 'Contains', 'SequenceEqual', 'Exists', 'TrueForAll']);
const LINQ_INT = new Set(['Count', 'LongCount', 'FindIndex', 'FindLastIndex', 'RemoveAll', 'IndexOf']);
/** Methods whose functions take the elements of what they are asked of. */
const TAKES_TWO = new Set(['Sort', 'Aggregate']);

const same = (a: NetType, b: NetType): boolean => a.n === b.n && a.a.length === b.a.length && a.a.every((x, i) => same(x, b.a[i] as NetType));
const known = (t: NetType): boolean => t.n !== 'object' && t.n !== 'var' && t.n !== 'null' && t.n !== 'anonymous';
const plain = (t: NetType): NetType => (t.n === '?' ? (t.a[0] as NetType) : t);

/** Whether functions stand inside: then the variables round them must be shared. */
const looked = new WeakMap<object, boolean>();
function holdsFunctions(x: unknown): boolean {
  if (x === null || typeof x !== 'object') return false;
  const was = looked.get(x);
  if (was !== undefined) return was;
  looked.set(x, false);
  const o = x as Record<string, unknown>;
  const found = o.k === 'lambda' || o.k === 'func' || Object.values(o).some(holdsFunctions);
  looked.set(x, found);
  return found;
}
/** Whether a function gives its answers one by one (yield return), not counting functions inside it. */
function yields(x: unknown): boolean {
  if (x === null || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  if (o.k === 'yield') return true;
  if (o.k === 'lambda' || o.k === 'func') return false;
  return Object.values(o).some(yields);
}

export class Machine {
  private readonly hosts = new Map<string, HostType>();
  private readonly classes = new Map<string, Cls>();
  private readonly given = new Map<string, Map<string, NetType>>();
  private line = 0;
  private count = 0;
  private depth = 0;
  private until = 0;
  readonly loose: boolean;
  /** What stands outside any type: the script's own functions, fields and properties. */
  private readonly main: Cls;
  /** The one object the script itself is. */
  readonly me: Obj;
  private readonly names: Scope;
  private readonly body: Do | null;
  private readonly slots: Ctx;
  private readonly runner: Made | null;

  constructor(
    readonly src: Source,
    private readonly o: Options,
  ) {
    this.loose = o.loose ?? false;
    for (const t of o.types) this.hosts.set(this.key(t.name), t);
    if (o.also) this.hosts.set(this.key(o.also.name), o.also);
    for (const d of src.types) this.declare(d, null);
    // A class with a RunScript of its own is the script (Script_Instance); otherwise what stands loose is.
    const holder = [...this.classes.values()].find((c) => c.decl.methods.some((m) => this.key(m.name) === this.key('RunScript')));
    // What stands beside a RunScript of its own are its fields: it may keep things in them from run to run.
    const loose =
      !holder && src.methods.some((m) => this.key(m.name) === this.key('RunScript'))
        ? src.body.flatMap((x): Field[] => (x.k === 'local' ? x.list.map((d) => ({ name: d.name, type: x.t, fixed: false, line: x.line, ...(d.init ? { init: d.init } : {}) })) : []))
        : [];
    const rest = loose.length ? src.body.filter((x) => x.k !== 'local') : src.body;
    this.main =
      holder ??
      this.declare(
        { kind: 'class', name: '$script', generic: [], base: [], fields: [...src.fields, ...loose], methods: src.methods, makers: [], props: src.props, names: [], inner: [], line: 0 },
        null,
      );
    for (const c of this.classes.values()) this.link(c);
    this.me = new Obj(this.main, this);
    this.slots = { slots: 0, cells: holdsFunctions(rest) || src.methods.length > 0, cls: this.main, fixed: false, returns: OBJECT, generic: new Set() };
    this.names = new Scope(null, this.slots);
    for (const n of o.names ?? []) this.local(this.names, n.name, n.type);
    this.runner = this.find(this.main, 'RunScript')?.[0] ?? null;
    // Functions that stand among loose statements see the variables there.
    this.body = rest.length ? this.block([...src.methods.filter((m) => m.body).map((f): Stmt => ({ k: 'func', f, line: f.line })), ...rest], this.names) : null;
  }

  private key(name: string): string {
    return this.loose ? name.toLowerCase() : name;
  }

  /* ----------------------------------------------------------------- types -- */

  private declare(d: TypeDecl, outer: Cls | null): Cls {
    const c: Cls = {
      decl: d,
      name: d.name,
      base: null,
      outer,
      fields: new Map(d.fields.map((f) => [this.key(f.name), f])),
      props: new Map(),
      methods: new Map(),
      makers: [],
      own: Object.create(null) as Record<string, unknown>,
      value: d.kind === 'struct',
      ready: false,
      ...(d.kind === 'enum' ? { host: this.enumHost(d) } : {}),
    };
    if (this.classes.has(this.key(d.name))) throw new NetError(`There are two types called ${d.name}.`, d.line);
    this.classes.set(this.key(d.name), c);
    for (const p of d.props) {
      const made = (name: string, body: readonly Stmt[], params: Method['params'], returns: NetType): Made => ({
        cls: c,
        m: { name, params, returns, body, fixed: p.fixed, line: p.line, generic: [] },
      });
      c.props.set(this.key(p.name), {
        p,
        ...(p.get && p.get !== 'auto' ? { get: made(`get ${p.name}`, p.get, p.params ?? [], p.type) } : {}),
        ...(p.set && p.set !== 'auto' ? { set: made(`set ${p.name}`, p.set, [...(p.params ?? []), { name: 'value', type: p.type, mode: '' }], VOID) } : {}),
      });
    }
    for (const m of d.methods) {
      const k = this.key(m.name);
      const made = { m, cls: c };
      if (c.methods.has(k)) c.methods.get(k)?.push(made);
      else c.methods.set(k, [made]);
    }
    for (const m of d.makers) c.makers.push({ m, cls: c });
    for (const i of d.inner) this.declare(i, c);
    return c;
  }
  private enumHost(d: TypeDecl): HostType {
    let next = 0;
    const own: Record<string, NetEnum> = {};
    for (const n of d.names) {
      if (n.e) next = this.constant(n.e, own);
      own[n.name] = new NetEnum(d.name, n.name, next++);
    }
    const first = Object.values(own).find((e) => e.value === 0) ?? new NetEnum(d.name, '0', 0);
    return { name: d.name, own, is: (v) => v instanceof NetEnum && v.type === d.name, zero: () => first, gives: d.names.map((n) => `${n.name}:${d.name}`).join(',') };
  }
  private constant(e: Expr, own: Record<string, NetEnum>): number {
    if (e.k === 'lit' && typeof e.v === 'number') return e.v;
    if (e.k === 'un' && e.op === '-') return -this.constant(e.e, own);
    if (e.k === 'name' && own[e.name]) return (own[e.name] as NetEnum).value;
    if (e.k === 'bin') {
      const [a, b] = [this.constant(e.a, own), this.constant(e.b, own)];
      if (e.op === '|') return a | b;
      if (e.op === '<<') return a << b;
      if (e.op === '+') return a + b;
    }
    throw new NetError('The values of an enumeration are whole numbers.', e.line);
  }
  private link(c: Cls): void {
    const t = c.decl.base[0];
    if (!t) return;
    const base = this.classes.get(this.key(t.n));
    if (base && base.decl.kind !== 'interface') c.base = base;
  }
  /** Checks a type, and gives it by its plain name. */
  private type(t: NetType, ctx: Ctx, line: number): NetType {
    const a = t.a.map((x) => this.type(x, ctx, line));
    if (t.n === '[]' || t.n === '?') return { ...t, a };
    if (ctx.generic.has(t.n)) return OBJECT;
    const n = this.loose ? (Object.keys(REFERENCE_NAMES).find((k) => k.toLowerCase() === t.n.toLowerCase()) ?? t.n) : t.n;
    const usual = REFERENCE_NAMES[n] ?? t.n;
    if (usual === '?') return { n: '?', a };
    if (['var', 'void', 'null', 'anonymous'].includes(usual)) return { n: usual, a };
    const cls = this.classes.get(this.key(usual));
    if (cls) return cls.decl.generic.length || !a.length ? { n: cls.name, a } : T(cls.name);
    const host = this.hosts.get(this.key(usual));
    if (host) return { n: host.name, a };
    throw new NetError(`There is no type "${t.n}" here.`, line);
  }
  private hostOf(t: NetType): HostType | undefined {
    return this.classes.get(this.key(t.n))?.host ?? this.hosts.get(this.key(t.n));
  }
  private clsOf(t: NetType): Cls | undefined {
    const c = this.classes.get(this.key(t.n));
    return c && !c.host ? c : undefined;
  }
  private gives(t: NetType, name: string): NetType | null {
    const host = this.hostOf(t);
    if (!host?.gives) return null;
    let m = this.given.get(host.name);
    if (!m) {
      m = new Map();
      for (const part of splitTop(host.gives)) {
        const i = part.indexOf(':');
        m.set(this.key(part.slice(0, i)), readType(part.slice(i + 1)));
      }
      this.given.set(host.name, m);
    }
    return m.get(this.key(name)) ?? null;
  }
  /** What a list, an array or a dictionary is made of. */
  private elem(t: NetType): NetType {
    const u = plain(t);
    if (u.n === '[]') return u.a[0] as NetType;
    if (u.n === 'string') return T('char');
    if (DICT.has(u.n)) return T('KeyValuePair', u.a[0] ?? OBJECT, u.a[1] ?? OBJECT);
    if (u.n === 'IGrouping') return u.a[1] ?? OBJECT;
    return this.gives(u, '$elem') ?? (SEQ.has(u.n) ? (u.a[0] ?? OBJECT) : OBJECT);
  }
  private zero(t: NetType): Run {
    if (isNumber(t)) return () => 0;
    if (t.n === 'bool') return () => false;
    if (t.n === '?' || t.n === '[]') return () => null;
    const c = this.clsOf(t);
    if (c?.value) return () => this.blank(c);
    const z = this.hostOf(t)?.zero;
    return z ? () => z() : () => null;
  }
  /** Whether a value is of a type; `asked` when the script itself wants to know, and gets the answer Rhino would give. */
  private test(t: NetType, asked = false): (v: unknown) => boolean {
    if (t.n === 'object') return (v) => v !== null;
    if (t.n === '?') return this.test(t.a[0] as NetType, asked);
    if (t.n === '[]') return (t.dims ?? 1) > 1 ? (v) => v instanceof Grid : (v) => Array.isArray(v);
    if (isWhole(t)) return (v) => typeof v === 'number' && Number.isInteger(v);
    const cls = this.classes.get(this.key(t.n));
    if (cls && !cls.host) return (v) => v instanceof Obj && this.isA(v.$c, cls);
    const h = this.hostOf(t);
    if (!h) return () => false;
    const suits = (asked && h.strict) || h.is;
    return (v) => v !== null && suits(v);
  }
  private isA(c: Cls, of: Cls): boolean {
    for (let k: Cls | null = c; k; k = k.base) if (k === of || k.decl.base.some((b) => this.key(b.n) === this.key(of.name))) return true;
    return false;
  }
  /** Turns a value into a type when it is put into something of that type; `asked` when the script says so with a cast. */
  private fitter(t: NetType, from: NetType, asked: boolean, line: number): ((v: unknown) => unknown) | null {
    const to = plain(t);
    const was = plain(from);
    if (to.n === 'object' || to.n === 'var' || to.n === 'null') return null;
    if (isWhole(to)) {
      if (isWhole(was)) return to.n === was.n || !asked ? null : narrowed(to.n);
      if (was.n === 'char') return (v) => (v === null ? v : typeof v === 'string' ? v.charCodeAt(0) : v);
      if (!asked && isNumber(was)) throw new NetError(`A ${was.n} does not become an ${to.n} by itself: write (${to.n}) before it, or round it.`, line);
      const cut = narrowed(to.n);
      return (v) =>
        typeof v === 'number'
          ? Number.isInteger(v) && !asked
            ? v
            : cut(v)
          : v === null && t.n === '?'
            ? null
            : v instanceof NetEnum
              ? v.value
              : typeof v === 'boolean' || typeof v === 'string' || v === null || v === undefined
                ? fail('InvalidCastException', `${v === null || v === undefined ? 'Nothing' : `"${text(v)}"`} is not a number: Convert.ToInt32 turns text into one.`)
                : fail('InvalidCastException', `A ${nameOf(v)} is not a number.`);
    }
    if (isNumber(to)) {
      if (isNumber(was)) return to.n === 'float' && was.n !== 'float' ? (v) => (v === null ? v : Math.fround(v as number)) : null;
      return (v) =>
        typeof v === 'number'
          ? v
          : v === null && t.n === '?'
            ? null
            : typeof v === 'string' && v.length === 1 && was.n === 'char'
              ? v.charCodeAt(0)
              : v instanceof NetEnum
                ? v.value
                : fail(
                    'InvalidCastException',
                    `${v === null || v === undefined ? 'Nothing' : `A ${nameOf(v)}`} is not a number${typeof v === 'string' ? ': Convert.ToDouble turns text into one' : ''}.`,
                  );
    }
    if (to.n === 'char') return isNumber(was) || !known(was) ? (v) => (typeof v === 'number' ? String.fromCharCode(v) : v) : null;
    if (to.n === 'string')
      return asked && !known(was) ? (v) => (v === null || typeof v === 'string' ? v : fail('InvalidCastException', `A ${nameOf(v)} is not a text: ToString() writes it as one.`)) : null;
    if (to.n === 'bool') return known(was) ? null : (v) => (typeof v === 'boolean' ? v : fail('InvalidCastException', `${v === null ? 'Nothing' : `"${text(v)}"`} is neither true nor false.`));
    if (same(to, was)) return null;
    const own = this.casts(to, was);
    if (own) return own;
    const test = this.test(to);
    const h = this.hostOf(to);
    if (this.classes.get(this.key(to.n))?.host) return (v) => (typeof v === 'number' ? (Object.values(h?.own ?? {}).find((e) => (e as NetEnum).value === v) ?? new NetEnum(to.n, String(v), v)) : v);
    if (!h?.from && !asked) return null;
    return (v) => {
      if (v === null || v === undefined || test(v)) return v ?? null;
      const made = h?.from?.(v);
      if (made !== undefined) return made;
      return asked ? fail('InvalidCastException', `A ${nameOf(v)} is not a ${typeText(to)}.`) : v;
    };
  }
  /** Casts the script's own types define (implicit operator). */
  private casts(to: NetType, was: NetType): ((v: unknown) => unknown) | null {
    for (const c of [this.clsOf(to), this.clsOf(was)]) {
      const m = c?.methods.get(this.key('operator cast'))?.find((k) => k.m.returns.n === to.n && (!known(was) || k.m.params[0]?.type.n === was.n));
      if (m) return (v) => (this.test(to)(v) ? v : this.invoke(m, null, [v]));
    }
    return null;
  }

  /* --------------------------------------------------------------- objects -- */

  /** An object with its fields at nought. */
  private blank(c: Cls): Obj {
    const o = new Obj(c, this);
    for (let k: Cls | null = c; k; k = k.base) {
      const ctx = this.ctxOf(k, false);
      for (const f of k.fields.values()) if (!f.fixed && !(this.key(f.name) in o.$f)) o.$f[this.key(f.name)] = this.zero(this.type(f.type, ctx, f.line))(NO);
      for (const p of k.props.values())
        if (!p.p.fixed && (p.p.get === 'auto' || p.p.set === 'auto') && !(this.key(p.p.name) in o.$f)) o.$f[this.key(p.p.name)] = this.zero(this.type(p.p.type, ctx, p.p.line))(NO);
    }
    return o;
  }
  private ctxOf(c: Cls | null, fixed: boolean): Ctx {
    const generic = new Set<string>();
    for (let k = c; k; k = k.outer) for (const g of k.decl.generic) generic.add(g);
    return { slots: 0, cells: true, cls: c, fixed, returns: VOID, generic };
  }
  /** Fields as they are written: `int n = 5;` */
  private fill(o: Obj, c: Cls): void {
    if (c.base) this.fill(o, c.base);
    const ctx = this.ctxOf(c, false);
    const s = new Scope(null, ctx);
    const f: Frame = { v: [], self: o, r: undefined, y: null };
    for (const d of [...c.fields.values(), ...[...c.props.values()].map((p) => p.p)]) if (!d.fixed && d.init) o.$f[this.key(d.name)] = this.into(this.type(d.type, ctx, d.line), d.init, s).run(f);
  }
  private make(c: Cls, args: unknown[], line: number): Obj {
    if (c.decl.kind === 'interface') throw new NetError(`${c.name} is an interface: something that has it is to be made.`, line);
    this.prepare(c);
    const o = this.blank(c);
    this.fill(o, c);
    this.start(o, c, args, line);
    return o;
  }
  private start(o: Obj, c: Cls, args: unknown[], line: number): void {
    const makers = c.makers.filter((m) => !m.m.fixed);
    if (!makers.length) {
      if (args.length) throw new NetError(`${c.name} is made without anything in the brackets.`, line);
      if (c.base) this.start(o, c.base, [], line);
      return;
    }
    // A struct can always be made with nothing said.
    if (!args.length && c.value && !makers.some((m) => m.m.params.length === 0)) return;
    const m = this.choose(makers, args, c.name, line);
    const first = m.m.first;
    if (first) {
      const ctx: Ctx = { ...this.ctxOf(c, false) };
      const s = new Scope(null, ctx);
      const f: Frame = { v: [], self: o, r: undefined, y: null };
      m.m.params.forEach((p, i) => {
        const v = this.local(s, p.name, this.type(p.type, ctx, line));
        f.v[v.slot] = { v: args[i] ?? null };
      });
      this.start(
        o,
        first.to === 'this' ? c : (c.base ?? c),
        first.args.map((a) => this.value(a.e, s).run(f)),
        line,
      );
    } else if (c.base) this.start(o, c.base, [], line);
    this.invoke(m, o, args);
  }
  /** Static fields are worked out the first time a type is used. */
  private prepare(c: Cls): void {
    if (c.ready) return;
    c.ready = true;
    const ctx = this.ctxOf(c, true);
    const s = new Scope(null, ctx);
    const f: Frame = { v: [], self: null, r: undefined, y: null };
    const list = [...c.fields.values(), ...[...c.props.values()].map((p) => p.p)].filter((d) => d.fixed);
    for (const d of list) c.own[this.key(d.name)] = this.zero(this.type(d.type, ctx, d.line))(f);
    for (const d of list) if (d.init) c.own[this.key(d.name)] = this.into(this.type(d.type, ctx, d.line), d.init, s).run(f);
    for (const m of c.makers) if (m.m.fixed) this.invoke(m, null, []);
  }
  private find(c: Cls | null, name: string): Made[] | null {
    const out: Made[] = [];
    for (let k = c; k; k = k.base) {
      for (const m of k.methods.get(this.key(name)) ?? [])
        if (m.m.body && !out.some((o) => o.m.params.length === m.m.params.length && o.m.params.every((p, i) => same(p.type, (m.m.params[i] as { type: NetType }).type)))) out.push(m);
    }
    return out.length ? out : null;
  }
  private field(c: Cls | null, name: string): { c: Cls; f?: Field; p?: Prop } | null {
    for (let k = c; k; k = k.base) {
      const f = k.fields.get(this.key(name));
      if (f) return { c: k, f };
      const p = k.props.get(this.key(name));
      if (p) return { c: k, p };
    }
    return null;
  }
  textOf(o: Obj): string {
    const m = this.find(o.$c, 'ToString')?.find((k) => k.m.params.length === 0);
    if (m) return text(this.invoke(m, o, []));
    if (o.$c.decl.kind === 'record') return `${o.$c.name} { ${[...o.$c.props.values()].map((p) => `${p.p.name} = ${text(o.$f[this.key(p.p.name)])}`).join(', ')} }`;
    return o.$c.name;
  }
  compared(a: Obj, b: unknown): number | null {
    return this.find(a.$c, 'CompareTo') ? Number(this.call(a, 'CompareTo', [b])) : null;
  }
  sameObject(a: Obj, b: unknown): boolean {
    if (!(b instanceof Obj)) return false;
    const m = this.find(a.$c, 'Equals')?.find((k) => k.m.params.length === 1);
    if (m) return Boolean(this.invoke(m, a, [b]));
    if (!a.$c.value && a.$c.decl.kind !== 'record') return false;
    return a.$c === b.$c && Object.keys(a.$f).every((k) => equal(a.$f[k], b.$f[k]));
  }
  keyOf(v: object): unknown {
    if (!(v instanceof Obj)) return v;
    const m = this.find(v.$c, 'GetHashCode');
    if (m?.[0]) return `$h:${v.$c.name}:${text(this.invoke(m[0], v, []))}`;
    return v.$c.value || v.$c.decl.kind === 'record'
      ? `$o:${v.$c.name}:${Object.keys(v.$f)
          .map((k) => text(v.$f[k]))
          .join('|')}`
      : v;
  }

  /* ------------------------------------------------------------- functions -- */

  private choose(list: readonly Made[], args: readonly unknown[], name: string, line: number): Made {
    const fits = list.filter(({ m }) => {
      const least = m.params.filter((p) => !p.init && !p.rest).length;
      return args.length >= least && (args.length <= m.params.length || m.params.some((p) => p.rest));
    });
    if (!fits.length) throw new NetError(`${name} is not made for ${args.length} ${args.length === 1 ? 'thing' : 'things'} in its brackets.`, line);
    if (fits.length === 1) return fits[0] as Made;
    // Of several the one whose types suit the values best.
    const score = ({ m }: Made): number =>
      args.reduce<number>(
        (s, v, i) => {
          const p = m.params[Math.min(i, m.params.length - 1)];
          if (!p || p.mode) return s;
          if (v === null) return s + 1;
          if (p.type.n === 'object') return s + 1;
          if (p.type.n === 'double' && typeof v === 'number') return s + (Number.isInteger(v) ? 2 : 4);
          if (isWhole(p.type) && typeof v === 'number') return s + (Number.isInteger(v) ? 3 : -50);
          return s + (this.test(p.type)(v) ? 4 : -50);
        },
        m.params.some((p) => p.rest) ? -1 : 0,
      );
    return fits.reduce((a, b) => (score(b) > score(a) ? b : a));
  }
  private invoke(m: Made, self: Obj | null, args: unknown[]): unknown {
    m.run ??= this.build(m);
    if (++this.depth > 1500) {
      this.depth = 0;
      throw new NetError(`${m.m.name} calls itself without end.`, this.line);
    }
    try {
      return m.run(self, args);
    } finally {
      this.depth--;
    }
  }
  private build(made: Made): (self: Obj | null, args: unknown[]) => unknown {
    const { m, cls } = made;
    if (!m.body) throw new NetError(`${m.name} has no body.`, m.line);
    const generic = new Set([...m.generic, ...this.ctxOf(cls, false).generic]);
    const ctx: Ctx = { slots: 0, cells: holdsFunctions(m.body), cls, fixed: m.fixed, returns: VOID, generic };
    const returns = this.type(m.returns, ctx, m.line);
    const own: Ctx = { ...ctx, returns };
    const s = new Scope(null, own);
    const params = m.params.map((p) => ({ p, v: this.local(s, p.name, this.type(p.type, own, m.line), p.mode !== '') }));
    const body = this.block(m.body, s);
    const inits = params.map(({ p, v }) => (p.init ? this.into(v.t, p.init, new Scope(null, own)).run : this.zero(v.t)));
    const fits = params.map(({ v }) => this.fitter(v.t, OBJECT, false, m.line));
    const yielding = yields(m.body);
    return (self, args) => {
      const f: Frame = { v: new Array(own.slots), self, r: undefined, y: yielding ? [] : null };
      for (let i = 0; i < params.length; i++) {
        const { p, v } = params[i] as (typeof params)[number];
        if (p.mode) {
          const cell = args[i];
          f.v[v.slot] = cell !== null && typeof cell === 'object' && 'v' in (cell as object) ? cell : { v: cell };
          continue;
        }
        let a: unknown;
        if (p.rest) {
          const rest = args.slice(i);
          a = rest.length === 1 && (Array.isArray(rest[0]) || rest[0] === null) ? rest[0] : rest;
        } else if (i < args.length && args[i] !== undefined) a = fits[i] ? (fits[i] as (x: unknown) => unknown)(args[i]) : args[i];
        else a = (inits[i] as Run)(f);
        f.v[v.slot] = v.cell ? { v: a } : a;
      }
      body(f);
      return f.y ? new Seq(f.y) : f.r;
    };
  }
  private local(s: Scope, name: string, t: NetType, ref = false, fn?: Method): Var {
    const v: Var = { slot: s.ctx.slots++, t, cell: s.ctx.cells || ref, ...(fn ? { fn } : {}) };
    s.vars.set(this.key(name), v);
    return v;
  }
  private seek(s: Scope, name: string): Var | null {
    const k = this.key(name);
    for (let p: Scope | null = s; p; p = p.up) {
      const v = p.vars.get(k);
      if (v) return v;
    }
    return null;
  }
  private varCode(v: Var): Code {
    const { slot, t } = v;
    return v.cell
      ? {
          t,
          kept: true,
          run: (f) => (f.v[slot] as { v: unknown }).v,
          set: (f, x) => {
            (f.v[slot] as { v: unknown }).v = x;
          },
        }
      : {
          t,
          kept: true,
          run: (f) => f.v[slot],
          set: (f, x) => {
            f.v[slot] = x;
          },
        };
  }

  /** Calls a method of an object, or of anything else, by its name. */
  call(v: unknown, name: string, args: unknown[]): unknown {
    if (v instanceof Obj) {
      const list = this.find(v.$c, name);
      if (list) return this.invoke(this.choose(list, args, name, this.line), v, args);
      const f = this.read(v, name);
      if (typeof f === 'function') return (f as (...a: unknown[]) => unknown)(...args);
    }
    const f = this.memberOf(v, name);
    if (typeof f !== 'function') throw new NetError(`A ${nameOf(v)} has no method "${name}" here.`, this.line);
    return (f as (...a: unknown[]) => unknown)(...args);
  }
  private memberOf(v: unknown, name: string): unknown {
    const x = member(v, name);
    if (x !== undefined || !this.loose || v === null || typeof v !== 'object') return x;
    // Visual Basic minds no capitals: the member meant is looked for among those there are.
    const want = name.toLowerCase();
    for (let p: object | null = v; p && p !== Object.prototype; p = Object.getPrototypeOf(p))
      for (const k of Object.getOwnPropertyNames(p)) if (k.toLowerCase() === want && k !== name) return member(v, k);
    return undefined;
  }
  /** A member of a value, by its name: a field, a property, or a method as something to call. */
  private read(v: unknown, name: string): unknown {
    if (v instanceof Obj) {
      const at = this.field(v.$c, name);
      if (at) {
        if (at.p?.get) return this.invoke(at.p.get, v, []);
        return at.f?.fixed || at.p?.p.fixed ? at.c.own[this.key(name)] : v.$f[this.key(name)];
      }
      const list = this.find(v.$c, name);
      if (list) return (...a: unknown[]) => this.invoke(this.choose(list, a, name, this.line), v, a);
      if (name === 'ToString') return () => this.textOf(v);
      if (name === 'Equals') return (o: unknown) => equal(v, o);
      if (name === 'GetHashCode') return () => text(this.keyOf(v)).length;
      if (name === 'GetType') return () => new NetTypeName(T(v.$c.name));
      if (name === 'MemberwiseClone') return () => v.$copy();
      const also = v === this.me ? this.helper(name) : undefined;
      if (also !== undefined) return this.o.also?.own?.[also];
      throw new NetError(`${v.$c.name} has no member "${name}".`, this.line);
    }
    const x = this.memberOf(v, name);
    if (x === undefined) throw new NetError(`A ${nameOf(v)} has no member "${name}" here.`, this.line);
    return x;
  }
  private write(v: unknown, name: string, to: unknown): void {
    if (v instanceof Obj) {
      const at = this.field(v.$c, name);
      if (!at) throw new NetError(`${v.$c.name} has no member "${name}".`, this.line);
      if (at.p?.set) this.invoke(at.p.set, v, [to]);
      else if (at.f?.fixed || at.p?.p.fixed) at.c.own[this.key(name)] = to;
      else v.$f[this.key(name)] = to;
      return;
    }
    if (!setMember(v, name, to)) throw new NetError(`"${name}" of a ${nameOf(v)} cannot be set here.`, this.line);
  }

  /* ----------------------------------------------------------- expressions -- */

  /** An expression as a value of a type: what is put into a variable, a field or an argument. */
  private into(t: NetType, e: Expr, s: Scope): Code {
    const c = this.value(e, s, t);
    const f = this.fitter(t, c.t, false, e.line);
    const run = c.kept ? (x: Frame) => val(c.run(x)) : c.run;
    return { t: known(t) ? t : c.t, run: f ? (x) => f(run(x)) : run };
  }
  private value(e: Expr, s: Scope, want: NetType = OBJECT, hand = false): Code {
    const x = this.entity(e, s, want);
    if (x.k === 'code') return x.c;
    // In Visual Basic a function's name alone calls it (AddressOf hands it on).
    if (x.k === 'group' && this.loose && !hand) return this.groupCall(x, [], s, e.line);
    if (x.k === 'group') {
      // The name of a function as something to hand on.
      const { list, self, name } = x;
      const line = e.line;
      return {
        t: T('Func', OBJECT),
        run: (f) => {
          const me = self ? (self(f) as Obj | null) : null;
          return (...a: unknown[]) => this.invoke(this.choose(list, a, name, line), me, a);
        },
      };
    }
    if (x.k === 'type') throw new NetError(`${typeText(x.t)} is a type: a value is needed here.`, e.line);
    throw new NetError(`The name "${x.name}" does not exist here.`, e.line);
  }
  private code(t: NetType, run: Run): Ent {
    return { k: 'code', c: { t, run } };
  }

  private entity(e: Expr, s: Scope, want: NetType = OBJECT): Ent {
    switch (e.k) {
      case 'lit': {
        const v = e.v;
        return this.code(e.t, () => v);
      }
      case 'name':
        return this.named(e, s);
      case 'this':
        if (s.ctx.fixed) throw new NetError('There is no object here for "this" to be: the function is static.', e.line);
        return this.code(s.ctx.cls ? T(s.ctx.cls.name) : OBJECT, (f) => f.self);
      case 'base':
        return this.code(s.ctx.cls?.base ? T(s.ctx.cls.base.name) : OBJECT, (f) => f.self);
      case 'member':
        return this.membered(e, s);
      case 'index':
        return { k: 'code', c: this.indexed(this.value(e.o, s), e.args, s, e.maybe ?? false, e.line) };
      case 'call':
      case 'apply':
        return { k: 'code', c: this.called(e, s, want) };
      case 'new':
        return { k: 'code', c: this.creation(e, s, want) };
      case 'array':
        return { k: 'code', c: this.array(e, s, want) };
      case 'un':
        return { k: 'code', c: this.unary(e, s) };
      case 'step': {
        const c = this.value(e.e, s);
        if (!c.set) throw new NetError('That cannot be counted up or down: it is not a variable.', e.line);
        const put = c.set;
        const { by, after } = e;
        return this.code(c.t, (f) => {
          const was = c.run(f);
          const now = typeof was === 'number' ? was + by : typeof was === 'string' ? String.fromCharCode(was.charCodeAt(0) + by) : this.reckon('+', was, by);
          put(f, now);
          return after ? was : now;
        });
      }
      case 'bin':
        return { k: 'code', c: this.binary(e.op, this.value(e.a, s), () => this.value(e.b, s), e.line) };
      case 'set':
        return { k: 'code', c: this.assign(e, s) };
      case 'cond': {
        const [c, a, b] = [this.truth(e.c, s), this.value(e.a, s, want), this.value(e.b, s, want)];
        const t = a.t.n === 'null' ? b.t : b.t.n === 'null' ? a.t : isNumber(a.t) && isNumber(b.t) ? promoted(a.t, b.t) : a.t;
        return { k: 'code', c: { t, kept: a.kept || b.kept || false, run: (f) => (c(f) ? a.run(f) : b.run(f)) } };
      }
      case 'cast': {
        const t = this.type(e.t, s.ctx, e.line);
        const c = this.value(e.e, s, t);
        if (e.soft) {
          const test = this.test(t, true);
          return this.code(t, (f) => {
            const v = c.run(f);
            return v !== null && v !== undefined && test(v) ? v : null;
          });
        }
        const f = this.fitter(t, c.t, true, e.line);
        return { k: 'code', c: { t, kept: c.kept ?? false, run: f ? (x) => f(c.run(x)) : c.run } };
      }
      case 'is': {
        const c = this.value(e.e, s);
        const suits = this.pattern(e.p, c.t, s, e.line);
        return this.code(BOOL, (f) => suits(f, c.run(f)));
      }
      case 'lambda':
        return { k: 'code', c: this.lambda(e, s, want) };
      case 'words': {
        const parts = e.parts.map((p) => (typeof p === 'string' ? p : { run: this.value(p.e, s).run, width: p.width, format: p.format }));
        return this.code(STRING, (f) => parts.map((p) => (typeof p === 'string' ? p : formatted(p.run(f), p.format, p.width))).join(''));
      }
      case 'typeof': {
        const v = new NetTypeName(this.type(e.t, s.ctx, e.line));
        return this.code(T('Type'), () => v);
      }
      case 'default': {
        const t = e.t ? this.type(e.t, s.ctx, e.line) : want;
        return this.code(t, this.zero(t));
      }
      case 'tuple': {
        const wants = plain(want).n === 'ValueTuple' ? plain(want).a : [];
        const list = e.items.map((i, k) => this.into(wants[k] ?? OBJECT, i.e, s));
        const names = e.items.map((i) => i.name ?? (i.e.k === 'name' ? i.e.name : i.e.k === 'member' ? i.e.name : undefined));
        return this.code(
          T('ValueTuple', ...list.map((c) => c.t)),
          (f) =>
            new Tuple(
              list.map((c) => c.run(f)),
              names,
            ),
        );
      }
      case 'choose': {
        const c = this.value(e.e, s);
        const arms = e.arms.map((a) => {
          const inner = new Scope(s, s.ctx);
          const test = this.pattern(a.p, c.t, inner, e.line);
          return { suits: test, when: a.when ? this.truth(a.when, inner) : null, v: this.value(a.e, inner, want) };
        });
        return this.code(
          arms.map((a) => a.v.t).reduce((a, b) => (isNumber(a) && isNumber(b) ? promoted(a, b) : a.n === 'null' ? b : a), T('null')),
          (f) => {
            const v = c.run(f);
            for (const a of arms) if (a.suits(f, v) && (!a.when || a.when(f))) return a.v.run(f);
            return fail('InvalidOperationException', `None of the cases fits ${text(v)}.`);
          },
        );
      }
      case 'throw': {
        const c = this.value(e.e, s);
        const line = e.line;
        return this.code(T('null'), (f) => this.throws(c.run(f), line));
      }
      case 'declare': {
        const v = this.local(s, e.name, e.t.n === 'var' ? OBJECT : this.type(e.t, s.ctx, e.line));
        const c = this.varCode(v);
        const { slot, cell } = v;
        return {
          k: 'code',
          c: {
            ...c,
            set: (f, x) => {
              f.v[slot] = cell ? { v: x } : x;
            },
          },
        };
      }
    }
  }
  private throws(v: unknown, line: number): never {
    if (v instanceof NetException) throw new NetThrow(v, line);
    if (v instanceof Obj) {
      // An exception of a type of the script's own carries itself along.
      const ex = new NetException(v.$c.name, v.$f[this.key('Message')] ?? this.textOf(v));
      ex.Data = v;
      throw new NetThrow(ex, line);
    }
    throw new NetError('Only an exception can be thrown.', line);
  }
  private truth(e: Expr, s: Scope): (f: Frame) => boolean {
    const c = this.value(e, s);
    if (c.t.n === 'bool') return c.run as (f: Frame) => boolean;
    if (known(plain(c.t)) && !this.loose && plain(c.t).n !== 'bool') throw new NetError(`A ${typeText(c.t)} is neither true nor false: a comparison is needed here.`, e.line);
    return (f) => {
      const v = c.run(f);
      return typeof v === 'boolean' ? v : this.loose ? convert.toBool(v) : fail('InvalidCastException', `"${text(v)}" is neither true nor false.`);
    };
  }

  private named(e: Extract<Expr, { k: 'name' }>, s: Scope): Ent {
    const { name, line } = e;
    const v = this.seek(s, name);
    if (v) return { k: 'code', c: this.varCode(v) };
    for (let c = s.ctx.cls; c; c = c.outer) {
      const here = c === s.ctx.cls;
      const at = this.field(c, name);
      if (at) return { k: 'code', c: this.fieldCode(at, name, here && !s.ctx.fixed ? (f) => f.self : null, line) };
      const list = this.find(c, name);
      if (list) return { k: 'group', name, list, self: here && !s.ctx.fixed ? (f) => f.self : c === this.main ? () => this.me : null };
    }
    if (this.main !== s.ctx.cls) {
      // Types that stand beside the script's own functions can use them.
      const at = this.field(this.main, name);
      if (at) return { k: 'code', c: this.fieldCode(at, name, () => this.me, line) };
      const list = this.find(this.main, name);
      if (list) return { k: 'group', name, list, self: () => this.me };
    }
    const also = this.helper(name);
    if (also !== undefined) return { k: 'code', c: { t: this.gives(T((this.o.also as HostType).name), also) ?? OBJECT, run: () => this.o.also?.own?.[also] } };
    if (s.ctx.generic.has(name)) return { k: 'type', t: OBJECT };
    const t = this.typeNamed(name, e.args ?? [], s.ctx, line);
    if (t) return t;
    if (SPACES.has(name) || (this.loose && [...SPACES].some((x) => x.toLowerCase() === name.toLowerCase()))) return { k: 'space', name };
    throw new NetError(`The name "${name}" does not exist here.`, line);
  }
  /** The name of something every script can use, as it is written there. */
  private helper(name: string): string | undefined {
    const own = this.o.also?.own;
    if (!own) return undefined;
    return Object.hasOwn(own, name) ? name : this.loose ? Object.keys(own).find((k) => k.toLowerCase() === name.toLowerCase()) : undefined;
  }
  private typeNamed(name: string, args: readonly NetType[], ctx: Ctx, line: number): Extract<Ent, { k: 'type' }> | null {
    const usual = REFERENCE_NAMES[name] ?? name;
    const cls = this.classes.get(this.key(usual));
    const a = args.map((x) => this.type(x, ctx, line));
    if (cls) return { k: 'type', t: { n: cls.name, a }, ...(cls.host ? { host: cls.host } : { cls }) };
    const host = this.hosts.get(this.key(usual));
    return host ? { k: 'type', t: { n: host.name, a }, host } : null;
  }
  private fieldCode(at: { c: Cls; f?: Field; p?: Prop }, name: string, self: Run | null, line: number, still = false): Code {
    const d = (at.f ?? at.p?.p) as Field | Property;
    const t = this.type(d.type, this.ctxOf(at.c, false), d.line);
    const k = this.key(name);
    if (d.fixed) {
      const c = at.c;
      if (at.p?.get) {
        const get = at.p.get;
        const set = at.p.set;
        return { t, run: () => this.invoke(get, null, []), ...(set ? { set: (_f: Frame, x: unknown) => void this.invoke(set, null, [x]) } : {}) };
      }
      return {
        t,
        kept: true,
        run: () => {
          this.prepare(c);
          return c.own[k];
        },
        set: (_f, x) => {
          this.prepare(c);
          c.own[k] = x;
        },
      };
    }
    if (!self) throw new NetError(`"${name}" belongs to an object: a static function has none.`, line);
    if (at.p) {
      const { get, set, p } = at.p;
      if (!still && (get || set) && this.replaced(at.c, name))
        return {
          t,
          run: (f) => {
            const o = self(f) as Obj;
            const q = this.field(o.$c, name)?.p?.get;
            return q ? this.invoke(q, o, []) : o.$f[k];
          },
          set: (f, x) => {
            const o = self(f) as Obj;
            const q = this.field(o.$c, name)?.p?.set;
            if (q) this.invoke(q, o, [x]);
            else o.$f[k] = x;
          },
        };
      return {
        t,
        kept: !get,
        run: get ? (f) => this.invoke(get, self(f) as Obj, []) : (f) => (self(f) as Obj).$f[k],
        set: set
          ? (f, x) => void this.invoke(set, self(f) as Obj, [x])
          : (f, x) => {
              if (p.get && p.get !== 'auto') throw new NetError(`"${name}" cannot be set.`, line);
              (self(f) as Obj).$f[k] = x;
            },
      };
    }
    return {
      t,
      kept: true,
      run: (f) => (self(f) as Obj).$f[k],
      set: (f, x) => {
        (self(f) as Obj).$f[k] = x;
      },
    };
  }

  private membered(e: Extract<Expr, { k: 'member' }>, s: Scope): Ent {
    const { name, line } = e;
    const o = this.entity(e.o, s);
    if (o.k === 'space') {
      const t = this.typeNamed(name, e.args ?? [], s.ctx, line);
      if (t) return t;
      if (SPACES.has(name) || this.loose) return { k: 'space', name };
      throw new NetError(`There is nothing called "${name}" in ${o.name} here.`, line);
    }
    if (o.k === 'type') {
      if (o.cls) {
        const c = o.cls;
        const at = this.field(c, name);
        if (at && (at.f?.fixed || at.p?.p.fixed)) return { k: 'code', c: this.fieldCode(at, name, null, line) };
        const list = this.find(c, name)?.filter((m) => m.m.fixed);
        if (list?.length) return { k: 'group', name, list, self: null };
        const inner = c.decl.inner.find((d) => this.key(d.name) === this.key(name));
        if (inner) return this.typeNamed(inner.name, [], s.ctx, line) as Ent;
        throw new NetError(`The type ${c.name} has no "${name}" of its own.`, line);
      }
      const own = o.host?.own ?? {};
      const found = Object.hasOwn(own, name) ? name : this.loose ? Object.keys(own).find((k) => k.toLowerCase() === name.toLowerCase()) : undefined;
      if (found === undefined) {
        const t = this.typeNamed(name, e.args ?? [], s.ctx, line);
        if (t) return t;
        throw new NetError(`The type ${typeText(o.t)} has no "${name}" here.`, line);
      }
      const t = this.gives(o.t, found) ?? (o.t.n === 'Enumerable' ? T('IEnumerable', OBJECT) : OBJECT);
      return { k: 'code', c: { t, kept: true, run: () => own[found] } };
    }
    if (o.k === 'group') throw new NetError(`"${o.name}" is a function: brackets are missing after it.`, line);
    const c = o.c;
    const isBase = e.o.k === 'base';
    const cls = this.clsOf(plain(c.t));
    if (cls) {
      const at = this.field(cls, name);
      if (at && !e.maybe) return { k: 'code', c: this.fieldCode(at, name, (f) => c.run(f) ?? fail('NullReferenceException', `The thing ".${name}" is asked of is null.`), line, isBase) };
      const list = this.find(cls, name);
      if (list && isBase) return { k: 'group', name, list, self: (f) => f.self };
    }
    const t = this.memberType(c.t, name);
    const run = c.run;
    const bare = this.loose;
    const get: Run = (f) => {
      const v = run(f);
      this.line = line;
      if (name === 'HasValue') return v !== null && v !== undefined;
      if (e.maybe && (v === null || v === undefined)) return null;
      const x = this.read(v, name);
      // In Visual Basic a method's name alone calls it.
      return bare && typeof x === 'function' ? (x as () => unknown)() : x;
    };
    return {
      k: 'code',
      c: {
        t,
        kept: true,
        run: get,
        set: (f, x) => {
          const v = run(f);
          this.line = line;
          this.write(v, name, x);
        },
      },
    };
  }
  /** The type of a member, as far as it is known. */
  private memberType(of: NetType, name: string): NetType {
    const t = plain(of);
    const cls = this.clsOf(t);
    if (cls) {
      const at = this.field(cls, name);
      const d = at ? (at.f ?? at.p?.p) : undefined;
      return at && d ? this.type(d.type, this.ctxOf(at.c, false), 0) : OBJECT;
    }
    if (of.n === '?' && name === 'Value') return t;
    if (name === 'HasValue') return BOOL;
    if (t.n === '[]') return name === 'Length' || name === 'Rank' ? INT : OBJECT;
    if (t.n === 'KeyValuePair' || t.n === 'IGrouping') return name === 'Key' ? (t.a[0] ?? OBJECT) : name === 'Value' ? (t.a[1] ?? OBJECT) : OBJECT;
    if (t.n === 'ValueTuple' || t.n === 'Tuple') return t.a[Number(/^Item(\d+)$/.exec(name)?.[1] ?? 0) - 1] ?? OBJECT;
    if (DICT.has(t.n) && (name === 'Keys' || name === 'Values')) return T('List', t.a[name === 'Keys' ? 0 : 1] ?? OBJECT);
    if ((t.n === 'SortedSet' || t.n === 'HashSet') && (name === 'Min' || name === 'Max')) return t.a[0] ?? OBJECT;
    return this.gives(t, name) ?? OBJECT;
  }

  private indexed(o: Code, args: readonly Expr[], s: Scope, maybe: boolean, line: number): Code {
    const t = plain(o.t);
    const cls = this.clsOf(t);
    const ix = args.map((a) => (a.k === 'un' && a.op === 'end' ? { end: true, run: this.value(a.e, s).run } : { end: false, run: this.value(a, s).run }));
    const at = (f: Frame, v: unknown): unknown[] => ix.map((i) => (i.end ? each(v).length - Number(i.run(f)) : i.run(f)));
    if (cls) {
      const p = this.field(cls, 'this')?.p;
      if (!p) throw new NetError(`The type ${cls.name} has no elements.`, line);
      return {
        t: this.type(p.p.type, this.ctxOf(cls, false), line),
        run: (f) => (p.get ? this.invoke(p.get, o.run(f) as Obj, at(f, null)) : fail('InvalidOperationException', 'Its elements cannot be read.')),
        set: (f, x) => void (p.set ? this.invoke(p.set, o.run(f) as Obj, [...at(f, null), x]) : fail('InvalidOperationException', 'Its elements cannot be set.')),
      };
    }
    const elem = DICT.has(t.n) ? (t.a[1] ?? OBJECT) : this.elem(t);
    const one = ix.length === 1 && !(ix[0] as { end: boolean }).end ? (ix[0] as { run: Run }).run : null;
    return {
      t: elem,
      kept: true,
      run: (f) => {
        const v = o.run(f);
        this.line = line;
        if (maybe && (v === null || v === undefined)) return null;
        if (v instanceof Obj) return this.objAt(v, at(f, v));
        // The commonest first: one number into an array or a list.
        if (one) {
          const i = one(f);
          if (typeof i === 'number' && Array.isArray(v) && i >= 0 && i < v.length && Number.isInteger(i)) return v[i];
          return getAt(v, [i]);
        }
        return getAt(v, at(f, v));
      },
      set: (f, x) => {
        const v = o.run(f);
        this.line = line;
        if (v instanceof Obj) {
          const p = this.field(v.$c, 'this')?.p?.set;
          if (!p) throw new NetError(`The elements of a ${v.$c.name} cannot be set.`, line);
          this.invoke(p, v, [...at(f, v), x]);
        } else setAt(v, at(f, v), x);
      },
    };
  }
  private objAt(v: Obj, ix: unknown[]): unknown {
    const p = this.field(v.$c, 'this')?.p?.get;
    if (!p) throw new NetError(`A ${v.$c.name} has no elements.`, this.line);
    return this.invoke(p, v, ix);
  }

  /** What is handed over in the brackets of a call: values, and for ref and out something to put a value back into. */
  private args(list: readonly Arg[], s: Scope, wants: readonly (NetType | undefined)[] = [], modes: readonly string[] = []): (f: Frame) => unknown[] {
    const codes = list.map((a, i) => {
      if (a.mode || modes[i]) {
        const c = this.value(a.e, s);
        if (!c.set) return { ref: false as const, run: c.run };
        const { run, set } = c;
        const line = a.e.line;
        const fitted_ = this.fitter(c.t, wants[i] ?? OBJECT, false, line);
        const fresh = a.e.k === 'declare';
        return {
          ref: true as const,
          run: (f: Frame) => {
            // A variable declared in the call is there from now on.
            if (fresh) set(f, null);
            return {
              get v() {
                return run(f);
              },
              set v(x: unknown) {
                set(f, fitted_ ? fitted_(x) : x);
              },
            };
          },
        };
      }
      return { ref: false as const, run: this.into(wants[i] ?? OBJECT, a.e, s).run };
    });
    return (f) => codes.map((c) => c.run(f));
  }

  private called(e: Extract<Expr, { k: 'call' | 'apply' }>, s: Scope, want: NetType): Code {
    const { line } = e;
    void want;
    // A function by its name: a variable that holds one, one defined inside, one of the type's own.
    if (e.f.k === 'name') {
      const v = this.seek(s, e.f.name);
      if (v) {
        if (v.fn) return this.localCall(v, e.args, s, line);
        if (e.k === 'apply' && !['Func', 'Action', 'Predicate', 'Comparison', 'Converter'].includes(plain(v.t).n) && (known(v.t) || this.loose)) {
          const c = this.varCode(v);
          const at = this.indexed(
            c,
            e.args.map((a) => a.e),
            s,
            false,
            line,
          );
          return {
            ...at,
            run: (f) => {
              const x = c.run(f);
              return typeof x === 'function' ? (x as (...a: unknown[]) => unknown)(...this.argsNow(e.args, s)(f)) : at.run(f);
            },
          };
        }
        const c = this.varCode(v);
        const fn = plain(v.t);
        const wants = fn.n === 'Func' ? fn.a.slice(0, -1) : fn.n === 'Comparison' ? [fn.a[0], fn.a[0]] : fn.a;
        const args = this.args(e.args, s, wants);
        const name = e.f.name;
        return {
          t: fn.n === 'Func' ? (fn.a.at(-1) ?? OBJECT) : fn.n === 'Predicate' ? BOOL : fn.n === 'Comparison' ? INT : OBJECT,
          run: (f) => {
            const x = c.run(f);
            this.line = line;
            if (typeof x !== 'function') return fail('NullReferenceException', `"${name}" holds no function.`);
            return (x as (...a: unknown[]) => unknown)(...args(f));
          },
        };
      }
      const g = this.named(e.f, s);
      if (g.k === 'group') return this.groupCall(g, e.args, s, line, e.f.args);
      if (g.k === 'type') {
        // Visual Basic converts by the name of a type: Integer.Parse aside, Point3d(…) is a mistake.
        throw new NetError(`${typeText(g.t)} is a type: "new" is missing before it.`, line);
      }
      if (g.k === 'code') return e.k === 'apply' ? this.applied(g.c, e.args, s, line) : this.valueCall(g.c, e.args, s, line);
    }
    if (e.f.k === 'member') {
      const { name } = e.f;
      const o = this.entity(e.f.o, s);
      if (o.k === 'type' && o.host && !o.cls) return this.hostCall(o.t, o.host, name, e, s);
      if (o.k === 'code') {
        const cls = this.clsOf(plain(o.c.t));
        const list = cls ? this.find(cls, name) : null;
        if (list && e.f.o.k === 'base') return this.groupCall({ k: 'group', name, list, self: (f) => f.self }, e.args, s, line, undefined, true);
        if (list) {
          // The method of the object's own type, found when it is called: that is how one type stands in for another.
          const m = this.best(list, e.args, s, name, line);
          const args = this.args(
            e.args,
            s,
            m.m.params.map((p) => this.type(p.type, this.genericCtx(m), line)),
            m.m.params.map((p) => p.mode),
          );
          const run = o.c.run;
          const maybe = e.f.maybe;
          return {
            t: this.returned(m, e.args, s, e.f.args),
            run: (f) => {
              const v = run(f) as Obj | null;
              if (v === null || v === undefined) return maybe ? null : fail('NullReferenceException', `The thing "${name}" is asked of is null.`);
              const a = args(f);
              this.line = line;
              return this.invoke(this.over(m, v), v, a);
            },
          };
        }
        return this.memberCall(o.c, name, e, s);
      }
      if (o.k === 'type' && o.cls) {
        const g = this.membered(e.f, s);
        if (g.k === 'group') return this.groupCall(g, e.args, s, line, e.f.args);
        if (g.k === 'code') return e.k === 'apply' ? this.applied(g.c, e.args, s, line) : this.valueCall(g.c, e.args, s, line);
      }
      const g = this.membered(e.f, s);
      if (g.k === 'code') return this.valueCall(g.c, e.args, s, line);
    }
    const c = this.value(e.f, s);
    return e.k === 'apply' ? this.applied(c, e.args, s, line) : this.valueCall(c, e.args, s, line);
  }
  private argsNow(list: readonly Arg[], s: Scope): (f: Frame) => unknown[] {
    return this.args(list, s);
  }
  private valueCall(c: Code, list: readonly Arg[], s: Scope, line: number): Code {
    const args = this.args(list, s);
    return {
      t: plain(c.t).n === 'Func' ? (plain(c.t).a.at(-1) ?? OBJECT) : OBJECT,
      run: (f) => {
        const x = c.run(f);
        const a = args(f);
        this.line = line;
        if (typeof x !== 'function') return fail('InvalidOperationException', 'That is not a function: it cannot be called.');
        return (x as (...v: unknown[]) => unknown)(...a);
      },
    };
  }
  /** Brackets after a value in Visual Basic: a call when it is a function, an element when it is not. */
  private applied(c: Code, list: readonly Arg[], s: Scope, line: number): Code {
    const at = this.indexed(
      c,
      list.map((a) => a.e),
      s,
      false,
      line,
    );
    const args = this.args(list, s);
    return {
      ...at,
      run: (f) => {
        const x = c.run(f);
        return typeof x === 'function' ? (x as (...v: unknown[]) => unknown)(...args(f)) : at.run(f);
      },
    };
  }
  private genericCtx(m: Made): Ctx {
    const c = this.ctxOf(m.cls, false);
    return { ...c, generic: new Set([...c.generic, ...m.m.generic]) };
  }
  /** The type a call gives: for Max<T>(a, b) that of what is handed over. */
  private returned(m: Made, args: readonly Arg[], s: Scope, given?: readonly NetType[]): NetType {
    const r = m.m.returns;
    if (m.m.generic.length) {
      const bound = new Map<string, NetType>(m.m.generic.flatMap((g, i) => (given?.[i] ? [[g, given[i] as NetType] as const] : [])));
      const unify = (p: NetType, a: NetType) => {
        if (m.m.generic.includes(p.n)) {
          if (!bound.has(p.n) && known(a)) bound.set(p.n, a);
        } else if (p.a.length === 1 && (p.n === '[]' || SEQ.has(p.n))) unify(p.a[0] as NetType, this.elem(a));
        else
          p.a.forEach((x, i) => {
            if (a.a[i]) unify(x, a.a[i] as NetType);
          });
      };
      if (!given?.length)
        m.m.params.forEach((p, i) => {
          const a = args[i];
          if (a && a.e.k !== 'lambda' && a.e.k !== 'declare') unify(p.type, this.value(a.e, s).t);
        });
      const put = (t: NetType): NetType => bound.get(t.n) ?? { ...t, a: t.a.map(put) };
      return this.type(put(r), this.genericCtx(m), m.m.line);
    }
    return this.type(r, this.genericCtx(m), m.m.line);
  }
  /** Of several functions of one name, the one whose parameters suit what is handed over. */
  private best(list: readonly Made[], args: readonly Arg[], s: Scope, name: string, line: number): Made {
    const n = args.length;
    const fits = list.filter(({ m }) => {
      const least = m.params.filter((p) => !p.init && !p.rest).length;
      return n >= least && (n <= m.params.length || m.params.some((p) => p.rest)) && args.every((a) => !a.name || m.params.some((p) => this.key(p.name) === this.key(a.name as string)));
    });
    if (!fits.length) {
      const counts = [...new Set(list.map((m) => m.m.params.length))].sort((a, b) => a - b);
      throw new NetError(`${name} takes ${counts.join(' or ')} ${counts.length === 1 && counts[0] === 1 ? 'thing' : 'things'} in its brackets, not ${n}.`, line);
    }
    if (fits.length === 1) return fits[0] as Made;
    const types = args.map((a) => (a.e.k === 'lambda' ? T('Func') : a.e.k === 'declare' ? a.e.t : this.value(a.e, s).t));
    const score = (m: Made): number =>
      types.reduce((sum, t, i) => {
        const p = m.m.params[Math.min(i, m.m.params.length - 1)];
        if (!p) return sum - 9;
        const to = this.type(p.type, this.genericCtx(m), line);
        if (same(to, t)) return sum + 6;
        if (isNumber(to) && isNumber(t)) return sum + (isWhole(t) && !isWhole(to) ? 3 : isWhole(to) && !isWhole(t) ? -9 : 4);
        if (to.n === 'object') return sum + 1;
        if (!known(t)) return sum + 2;
        const [a, b] = [this.clsOf(t), this.clsOf(to)];
        if (a && b) return sum + (this.isA(a, b) ? 4 : -9);
        if (SEQ.has(to.n) && (SEQ.has(t.n) || t.n === '[]')) return sum + 4;
        return sum - 9;
      }, 0);
    return fits.reduce((a, b) => (score(b) > score(a) ? b : a));
  }
  /** Whether a type made from another has a property of the same name in its place. */
  private replaced(c: Cls, name: string): boolean {
    return [...this.classes.values()].some((k) => k !== c && this.isA(k, c) && k.props.has(this.key(name)));
  }
  /** What is handed to a function, in the order it takes it: arguments given by name are put in their places, and those left out keep what the function gives them. */
  private handed(m: Method, ctx: Ctx, list: readonly Arg[], s: Scope, line: number): (f: Frame) => unknown[] {
    const params = m.params;
    const places = list.map((a, i) => (a.name ? params.findIndex((p) => this.key(p.name) === this.key(a.name as string)) : i));
    const wants = list.map((_, i) => {
      const p = params[Math.min(places[i] as number, params.length - 1)];
      if (!p) return undefined;
      const t = this.type(p.type, ctx, line);
      return p.rest && t.n === '[]' && !(list.length === params.length && (list[i] as Arg).e.k === 'array') ? (list.length === params.length ? OBJECT : (t.a[0] as NetType)) : t;
    });
    const args = this.args(
      list,
      s,
      wants,
      list.map((_, i) => params[places[i] as number]?.mode ?? ''),
    );
    if (!places.some((p, i) => p !== i)) return args;
    if (places.includes(-1)) throw new NetError(`${m.name} takes nothing called "${list[places.indexOf(-1)]?.name}".`, line);
    return (f) => {
      const a = args(f);
      const put: unknown[] = new Array(Math.max(...places) + 1).fill(undefined);
      for (const [i, p] of places.entries()) put[p] = a[i];
      return put;
    };
  }
  /** The method an object's own type has in place of one: that is how one type stands in for another. */
  private over(m: Made, v: Obj): Made {
    if (v.$c === m.cls || m.m.fixed) return m;
    return this.find(v.$c, m.m.name)?.find((k) => k.m.params.length === m.m.params.length && k.m.params.every((p, i) => same(p.type, m.m.params[i]?.type ?? OBJECT))) ?? m;
  }
  private groupCall(g: Extract<Ent, { k: 'group' }>, list: readonly Arg[], s: Scope, line: number, given?: readonly NetType[], still = false): Code {
    const m = this.best(g.list, list, s, g.name, line);
    const args = this.handed(m.m, this.genericCtx(m), list, s, line);
    const self = g.self;
    if (!m.m.fixed && !self) throw new NetError(`"${g.name}" belongs to an object: a static function has none.`, line);
    return {
      t: this.returned(m, list, s, given),
      run: (f) => {
        const a = args(f);
        this.line = line;
        const me = self ? (self(f) as Obj | null) : null;
        return this.invoke(me && !still ? this.over(m, me) : m, me, a);
      },
    };
  }
  private localCall(v: Var, list: readonly Arg[], s: Scope, line: number): Code {
    const m = v.fn as Method;
    const c = this.varCode(v);
    const ctx: Ctx = { ...s.ctx, generic: new Set([...s.ctx.generic, ...m.generic]) };
    const args = this.handed(m, ctx, list, s, line);
    const least = m.params.filter((p) => !p.init && !p.rest).length;
    if (list.length < least || (list.length > m.params.length && !m.params.some((p) => p.rest)))
      throw new NetError(`${m.name} takes ${m.params.length} things in its brackets, not ${list.length}.`, line);
    return {
      t: this.returned({ m, cls: s.ctx.cls }, list, s),
      run: (f) => {
        const a = args(f);
        this.line = line;
        return (c.run(f) as (...x: unknown[]) => unknown)(...a);
      },
    };
  }

  /** A function of a ready-made type: Math.Min(…), Curve.JoinCurves(…). */
  private hostCall(t: NetType, host: HostType, name: string, e: Extract<Expr, { k: 'call' | 'apply' }>, s: Scope): Code {
    const own = host.own ?? {};
    const found = Object.hasOwn(own, name) ? name : this.loose ? Object.keys(own).find((k) => k.toLowerCase() === name.toLowerCase()) : undefined;
    const fn = found === undefined ? undefined : own[found];
    const line = e.line;
    if (typeof fn !== 'function') {
      if (found !== undefined && e.k === 'apply') return this.applied({ t: OBJECT, run: () => fn }, e.args, s, line);
      throw new NetError(`The type ${typeText(t)} has no function "${name}" here.`, line);
    }
    // Enumerable.Select(list, f): the list says what the function takes.
    const first = e.args[0] && t.n === 'Enumerable' && found !== 'Range' && found !== 'Repeat' ? this.value(e.args[0].e, s).t : null;
    const codes: Code[] = [];
    const args = this.args(
      e.args,
      s,
      e.args.map((a) => (a.e.k === 'lambda' && first ? T('Func', this.elem(first), OBJECT) : undefined)),
    );
    for (const a of e.args) if (a.e.k !== 'lambda' && a.e.k !== 'declare' && !a.mode) codes.push(this.value(a.e, s));
    const numeric = t.n === 'Math' && ['Abs', 'Min', 'Max', 'Clamp'].includes(found as string) && codes.length > 0;
    const type = numeric
      ? codes.map((c) => (isNumber(c.t) ? c.t : DOUBLE)).reduce(promoted)
      : first
        ? this.linqType(first, found as string, e.args.slice(1), s)
        : t.n === 'Enumerable' && found === 'Repeat'
          ? T('IEnumerable', codes[0]?.t ?? OBJECT)
          : t.n === 'Tuple' || t.n === 'ValueTuple' || t.n === 'KeyValuePair'
            ? T(t.n, ...codes.map((c) => c.t))
            : (this.gives(t, found as string) ?? OBJECT);
    const f = fn as (...a: unknown[]) => unknown;
    return {
      t: type,
      run: (x) => {
        const a = args(x);
        this.line = line;
        return f(...a) ?? null;
      },
    };
  }
  /** A method of a ready-made thing, or of something whose type is not known. */
  private memberCall(o: Code, name: string, e: Extract<Expr, { k: 'call' | 'apply' }>, s: Scope): Code {
    const line = e.line;
    const elem = this.elem(o.t);
    const two = TAKES_TWO.has(name);
    const wants = e.args.map((a, i) => {
      if (a.e.k !== 'lambda') return name === 'Add' && SEQ.has(plain(o.t).n) && i === 0 && known(elem) ? elem : DICT.has(plain(o.t).n) && name === 'Add' ? plain(o.t).a[i] : undefined;
      const n = a.e.params.length;
      if (name === 'Aggregate' && e.args.length > 1 && i > 0) return T('Func', this.value((e.args[0] as Arg).e, s).t, elem, OBJECT);
      if (name === 'Zip') return T('Func', elem, OBJECT, OBJECT);
      return T('Func', elem, ...(two ? [elem] : n > 1 ? [INT] : []), OBJECT);
    });
    const args = this.args(e.args, s, wants);
    const maybe = (e.f as Extract<Expr, { k: 'member' }>).maybe;
    const given = (e.f as Extract<Expr, { k: 'member' }>).args;
    const type = given?.length && (name === 'Cast' || name === 'OfType') ? T('IEnumerable', this.type(given[0] as NetType, s.ctx, line)) : this.linqType(o.t, name, e.args, s);
    // OfType<T> and Cast<T> ask for a type.
    const only = given?.length && name === 'OfType' ? this.test(this.type(given[0] as NetType, s.ctx, line), true) : null;
    const cast = given?.length && name === 'Cast' ? this.fitter(this.type(given[0] as NetType, s.ctx, line), OBJECT, true, line) : null;
    const apply = e.k === 'apply';
    return {
      t: type,
      run: (f) => {
        const v = o.run(f);
        if (maybe && (v === null || v === undefined)) return null;
        this.line = line;
        if (only) return new Seq(each(v).filter(only));
        if (cast) return new Seq(each(v).map(cast));
        if (v instanceof Obj) return this.call(v, name, args(f));
        const m = this.memberOf(v, name);
        const a = args(f);
        this.line = line;
        if (typeof m !== 'function') {
          if (apply && m !== undefined) return a.length ? getAt(m, a) : m;
          throw new NetError(m === undefined ? `A ${nameOf(v)} has no method "${name}" here.` : `"${name}" of a ${nameOf(v)} is not a method: the brackets are too many.`, line);
        }
        return (m as (...x: unknown[]) => unknown)(...a) ?? null;
      },
    };
  }
  /** The type of what a method gives: the queries keep hold of what the list is made of. */
  private linqType(of: NetType, name: string, args: readonly Arg[], s: Scope): NetType {
    const t = plain(of);
    const elem = this.elem(t);
    const known_ = this.gives(t, name);
    const listy = t.n === '[]' || t.n === 'string' || SEQ.has(t.n) || DICT.has(t.n) || t.n === 'IGrouping' || this.gives(t, '$elem') !== null;
    const body = (i: number, ...types: NetType[]): NetType => {
      const a = args[i]?.e;
      return a?.k === 'lambda' ? (this.lambda(a, s, T('Func', ...types, OBJECT)).t.a.at(-1) ?? OBJECT) : OBJECT;
    };
    if (known_ && !(listy && LINQ_ONE.has(name))) return known_;
    if (name === 'ToString') return STRING;
    if (name === 'CompareTo' || name === 'GetHashCode') return INT;
    if (name === 'Equals') return BOOL;
    if (!listy) return OBJECT;
    if (LINQ_SAME.has(name)) return T('IEnumerable', elem);
    if (LINQ_ONE.has(name)) return elem;
    if (LINQ_BOOL.has(name)) return BOOL;
    if (LINQ_INT.has(name)) return INT;
    if (name === 'ToList' || name === 'FindAll' || name === 'GetRange') return T('List', elem);
    if (name === 'ToArray') return ARRAY(elem);
    if (name === 'ToHashSet') return T('HashSet', elem);
    if (name === 'Clone') return t;
    if (name === 'Select') return T('IEnumerable', body(0, elem, INT));
    if (name === 'ConvertAll') return T('List', body(0, elem));
    if (name === 'SelectMany') return T('IEnumerable', this.elem(body(0, elem)));
    if (name === 'Sum' || name === 'Min' || name === 'Max') return args.length ? body(0, elem) : elem;
    if (name === 'Average') return DOUBLE;
    if (name === 'GroupBy' || name === 'ToLookup') return T('IEnumerable', T('IGrouping', body(0, elem), args.length > 1 ? body(1, elem) : elem));
    if (name === 'ToDictionary') return T('Dictionary', body(0, elem), args.length > 1 ? body(1, elem) : elem);
    if (name === 'Aggregate') return args.length > 1 && args[0] ? this.value(args[0].e, s).t : elem;
    if (name === 'Zip')
      return T('IEnumerable', args[1] ? body(1, elem, args[0] ? this.elem(this.value(args[0].e, s).t) : OBJECT) : T('ValueTuple', elem, args[0] ? this.elem(this.value(args[0].e, s).t) : OBJECT));
    return OBJECT;
  }

  private lambda(e: Extract<Expr, { k: 'lambda' }>, s: Scope, want: NetType): Code {
    const w = plain(want);
    const inner = new Scope(s, s.ctx);
    // What it is to take, from the type it is put into or the list it is used on.
    const takes = w.n === 'Predicate' ? [w.a[0]] : w.n === 'Comparison' ? [w.a[0], w.a[0]] : w.n === 'Action' ? w.a : w.n === 'Func' ? w.a.slice(0, -1) : w.n === 'Converter' ? [w.a[0]] : [];
    const params = e.params.map((p, i) => this.local(inner, p.name, p.type ? this.type(p.type, s.ctx, e.line) : (takes[i] ?? OBJECT)));
    let run: Run;
    let t: NetType = OBJECT;
    if (Array.isArray(e.body)) {
      const found: NetType[] = [];
      const body = this.block(e.body as readonly Stmt[], inner, found);
      t = found.length ? found.reduce((a, b) => (isNumber(a) && isNumber(b) ? promoted(a, b) : a.n === 'null' ? b : a)) : VOID;
      run = (f) => {
        body(f);
        return f.r;
      };
    } else {
      const c = this.value(e.body as Expr, inner, w.n === 'Func' ? (w.a.at(-1) as NetType) : OBJECT);
      t = c.t;
      run = c.kept ? (f) => val(c.run(f)) : c.run;
    }
    const result = w.n === 'Func' && w.a.length ? (w.a.at(-1) as NetType) : null;
    const fitted_ = result && known(result) && isWhole(result) ? this.fitter(result, t, false, e.line) : null;
    return {
      t: T('Func', ...params.map((p) => p.t), t),
      run: (f) => {
        const shared = f.v.slice();
        const self = f.self;
        return (...a: unknown[]) => {
          const g: Frame = { v: shared.slice(), self, r: undefined, y: null };
          for (let i = 0; i < params.length; i++) g.v[(params[i] as Var).slot] = { v: a[i] ?? null };
          if (++this.depth > 1500) {
            this.depth = 0;
            throw new NetError('A function calls itself without end.', this.line);
          }
          try {
            const r = run(g);
            return fitted_ ? fitted_(r) : r;
          } finally {
            this.depth--;
          }
        };
      },
    };
  }

  private creation(e: Extract<Expr, { k: 'new' }>, s: Scope, want: NetType): Code {
    const { line } = e;
    const t = e.t ? this.type(e.t, s.ctx, line) : plain(want);
    if (t.n === 'anonymous') {
      const list = (e.init as Extract<Init, { k: 'members' }>).list.map((m) => ({ name: m.name, run: this.value(m.e as Expr, s) }));
      return {
        t: T('anonymous'),
        run: (f) =>
          new Tuple(
            list.map((m) => m.run.run(f)),
            list.map((m) => m.name),
          ),
      };
    }
    if (!known(t)) throw new NetError('The type is missing after "new".', line);
    if (t.n === '[]') return this.array({ k: 'array', t: t.a[0] as NetType, sizes: [], items: (e.init as Extract<Init, { k: 'items' }> | undefined)?.list.map((l) => l[0] as Expr) ?? [], line }, s, t);
    const init = e.init ? this.initial(e.init, t, s, line) : null;
    const done = (make: Run): Code => ({
      t,
      run: init
        ? (f) => {
            const o = make(f);
            init(f, o);
            return o;
          }
        : make,
    });
    const cls = this.clsOf(t);
    if (cls) {
      const makers = cls.makers.filter((m) => !m.m.fixed);
      const m =
        makers.length && (e.args.length || !cls.value) && (e.args.length || makers.some((k) => k.m.params.every((p) => p.init || p.rest))) ? this.best(makers, e.args, s, cls.name, line) : null;
      if (makers.length && !m && !cls.value) throw new NetError(`${cls.name} needs something in its brackets to be made.`, line);
      const args = this.args(e.args, s, m ? m.m.params.map((p) => this.type(p.type, this.ctxOf(cls, false), line)) : [], m ? m.m.params.map((p) => p.mode) : []);
      return done((f) => {
        const a = args(f);
        this.line = line;
        return this.make(cls, a, line);
      });
    }
    const host = this.hostOf(t);
    const make = host?.make;
    if (!make) throw new NetError(`A ${typeText(t)} cannot be made here with "new".`, line);
    const elem = SEQ.has(t.n) ? t.a[0] : undefined;
    const args = this.args(
      e.args,
      s,
      e.args.map((a) => (a.e.k === 'lambda' ? t : undefined)),
    );
    void elem;
    return done((f) => {
      const a = args(f);
      this.line = line;
      return make(a, t.a);
    });
  }
  /** What stands in braces after new …: members set, or things added. */
  private initial(i: Init, t: NetType, s: Scope, line: number): (f: Frame, o: unknown) => void {
    if (i.k === 'members') {
      const list = i.list.map((m) => {
        const mt = this.memberType(t, m.name);
        if ('list' in m.e) return { name: m.name, inner: this.initial(m.e as Init, mt, s, line), run: null };
        return { name: m.name, inner: null, run: this.into(mt, m.e as Expr, s).run };
      });
      return (f, o) => {
        for (const m of list)
          if (m.inner) m.inner(f, this.read(o, m.name));
          else this.write(o, m.name, (m.run as Run)(f));
      };
    }
    if (i.k === 'pairs') {
      const list = i.list.map((p) => [this.value(p.key, s).run, this.into(plain(t).a[1] ?? OBJECT, p.e, s).run] as const);
      return (f, o) => {
        for (const [k, v] of list) setAt(o, [k(f)], v(f));
      };
    }
    const wants = DICT.has(t.n) ? t.a : [this.elem(t)];
    const list = i.list.map((l) => l.map((x, k) => this.into(l.length === 1 ? (wants[0] ?? OBJECT) : (wants[k] ?? OBJECT), x, s).run));
    return (f, o) => {
      for (const l of list)
        this.call(
          o,
          'Add',
          l.map((r) => r(f)),
        );
    };
  }
  private array(e: Extract<Expr, { k: 'array' }>, s: Scope, want: NetType): Code {
    const { line } = e;
    const w = plain(want);
    let elem = e.t ? this.type(e.t, s.ctx, line) : w.n === '[]' || SEQ.has(w.n) ? this.elem(w) : null;
    if (e.items) {
      // Rows of rows fill an array found by several numbers.
      if (e.items.some((x) => Array.isArray(x)) || e.sizes.length > 1) {
        const rows = e.items as readonly ArrayItems[];
        const dims: number[] = [];
        for (let r: ArrayItems | Expr | undefined = e.items; Array.isArray(r); r = r[0]) dims.push(r.length);
        const flat: Expr[] = [];
        const walk = (r: ArrayItems, d: number) => {
          if (r.length !== dims[d]) throw new NetError('The rows of the array are not equally long.', line);
          for (const x of r)
            if (Array.isArray(x)) walk(x as ArrayItems, d + 1);
            else flat.push(x as Expr);
        };
        walk(rows, 0);
        const codes = flat.map((x) => this.into(elem ?? OBJECT, x, s));
        elem ??= codes[0]?.t ?? OBJECT;
        return {
          t: ARRAY(elem, dims.length),
          run: (f) => {
            const g = new Grid(dims, () => null);
            for (const [i, c] of codes.entries()) g.$a[i] = c.run(f);
            return g;
          },
        };
      }
      const list = (e.items as readonly Expr[]).map((x) => this.into(elem ?? OBJECT, x, s));
      const t = elem ?? (list.length ? list.map((c) => c.t).reduce((a, b) => (isNumber(a) && isNumber(b) ? promoted(a, b) : a.n === 'null' ? b : same(a, b) ? a : OBJECT)) : OBJECT);
      // A collection written [1, 2] goes into whatever takes it.
      const asList = !e.t && SEQ.has(w.n) && w.n === 'List';
      return {
        t: asList ? T('List', t) : ARRAY(t),
        run: (f) => {
          const a = list.map((c) => c.run(f));
          return asList ? new List(a) : a;
        },
      };
    }
    const sizes = e.sizes.map((x) => this.value(x, s).run);
    const zero = this.zero(elem ?? OBJECT);
    const more = e.upper ? 1 : 0;
    const count = (v: unknown): number => {
      const n = Number(v) + more;
      if (!(n >= 0) || n > 50_000_000) fail('OverflowException', `An array cannot have ${text(v)} elements.`);
      return n;
    };
    if (sizes.length === 1) {
      const size = sizes[0] as Run;
      return { t: ARRAY(elem ?? OBJECT), run: (f) => Array.from({ length: count(size(f)) }, () => zero(f)) };
    }
    return {
      t: ARRAY(elem ?? OBJECT, sizes.length),
      run: (f) =>
        new Grid(
          sizes.map((z) => count(z(f))),
          () => zero(f),
        ),
    };
  }

  private unary(e: Extract<Expr, { k: 'un' }>, s: Scope): Code {
    if (e.op === 'addressof') {
      const x = this.entity(e.e, s);
      if (x.k !== 'code') return this.value(e.e, s, OBJECT, true);
      if (e.e.k !== 'member') return x.c;
      const o = this.value(e.e.o, s);
      const { name } = e.e;
      return { t: T('Func', OBJECT), run: (f) => this.read(o.run(f), name) };
    }
    const c = this.value(e.e, s);
    if (e.op === '!') {
      if (c.t.n === 'bool') return { t: BOOL, run: (f) => !c.run(f) };
      return {
        t: this.loose && isWhole(c.t) ? c.t : BOOL,
        run: (f) => {
          const v = c.run(f);
          if (typeof v === 'boolean') return !v;
          if (this.loose && typeof v === 'number') return ~v;
          return this.own('!1', v, undefined) ?? fail('InvalidCastException', `"${text(v)}" is neither true nor false.`);
        },
      };
    }
    if (e.op === '+') return c;
    if (e.op === '~') return { t: c.t, run: (f) => (typeof c.run(f) === 'number' ? ~(c.run(f) as number) : fail('InvalidOperationException', '~ is for whole numbers.')) };
    const t = c.t.n === 'char' ? INT : c.t;
    return {
      t,
      run: (f) => {
        const v = c.run(f);
        if (typeof v === 'number') return isWhole(t) ? 0 - v : -v;
        const own = this.own('-1', v, undefined);
        if (own !== undefined) return own;
        if (v instanceof Net) {
          const x = v.$op('neg', v, undefined);
          if (x !== undefined) return x;
        }
        return fail('InvalidOperationException', `A ${nameOf(v)} has no opposite.`);
      },
    };
  }
  /** An operator of the script's own types. */
  private own(op: string, a: unknown, b: unknown): unknown {
    for (const v of [a, b])
      if (v instanceof Obj) {
        const list = this.find(v.$c, `operator ${op}`);
        if (list) return this.invoke(this.choose(list, b === undefined ? [a] : [a, b], `operator ${op}`, this.line), null, b === undefined ? [a] : [a, b]);
      }
    return undefined;
  }
  /** An operator between two values whose types are not known beforehand. */
  private reckon(op: string, a: unknown, b: unknown): unknown {
    if (typeof a === 'number' && typeof b === 'number') return onNumbers(op, a, b);
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return text(a) + text(b);
    if (typeof a === 'boolean' && typeof b === 'boolean') {
      if (op === '&') return a && b;
      if (op === '|') return a || b;
      if (op === '^') return a !== b;
    }
    const own = this.own(op, a, b);
    if (own !== undefined) return own;
    for (const v of [a, b])
      if (v instanceof Net) {
        const x = v.$op(op, a, b);
        if (x !== undefined) return x;
      }
    if (a === null || b === null || a === undefined || b === undefined)
      return op === '<' || op === '>' || op === '<=' || op === '>=' ? false : fail('NullReferenceException', `One side of "${op}" is null.`);
    if (typeof a === 'string' && typeof b === 'string' && ['<', '>', '<=', '>='].includes(op)) return onNumbers(op, a < b ? -1 : a > b ? 1 : 0, 0);
    if (this.loose) {
      const [x, y] = [a, b].map((v) => (typeof v === 'string' || typeof v === 'boolean' ? convert.toNumber(v) : v));
      if (typeof x === 'number' && typeof y === 'number') return onNumbers(op, x, y);
    }
    return fail('InvalidOperationException', `"${op}" does nothing between a ${nameOf(a)} and a ${nameOf(b)}.`);
  }
  private binary(op: string, a: Code, second: () => Code, line: number): Code {
    if (op === '&&' || op === '||') {
      const b = second();
      const need = (c: Code): Run =>
        c.t.n === 'bool'
          ? c.run
          : (f) => {
              const v = c.run(f);
              return typeof v === 'boolean' ? v : this.loose ? convert.toBool(v) : fail('InvalidCastException', `"${text(v)}" is neither true nor false.`);
            };
      const [x, y] = [need(a), need(b)];
      return { t: BOOL, run: op === '&&' ? (f) => (x(f) as boolean) && (y(f) as boolean) : (f) => (x(f) as boolean) || (y(f) as boolean) };
    }
    const b = second();
    if (op === '??') return { t: a.t.n === 'null' ? b.t : plain(a.t).n === 'object' ? b.t : plain(a.t), kept: true, run: (f) => a.run(f) ?? b.run(f) };
    if (op === '==' || op === '!=') {
      const no = op === '!=';
      const [x, y] = this.asNumbers(a, b);
      if (isNumber(x.t) && isNumber(y.t)) return { t: BOOL, run: no ? (f) => x.run(f) !== y.run(f) : (f) => x.run(f) === y.run(f) };
      const user = [a, b].some((c) => {
        const k = this.clsOf(plain(c.t));
        return k ? this.find(k, 'operator ==') !== null : !known(c.t);
      });
      return {
        t: BOOL,
        run: (f) => {
          const [p, q] = [x.run(f), y.run(f)];
          this.line = line;
          if (user && p !== null && q !== null) {
            const own = this.own(op, p, q);
            if (own !== undefined) return own;
          }
          // Two objects of a class are one only when they are the same one.
          if (p instanceof Obj && q instanceof Obj && !p.$c.value && p.$c.decl.kind !== 'record') return (p === q) !== no;
          return equal(p ?? null, q ?? null) !== no;
        },
      };
    }
    if (op === '+' && (a.t.n === 'string' || b.t.n === 'string')) return { t: STRING, run: (f) => text(a.run(f)) + text(b.run(f)) };
    if (op === 'concat') return { t: STRING, run: (f) => text(a.run(f)) + text(b.run(f)) };
    const [x, y] = this.asNumbers(a, b);
    if (op === '**') return { t: DOUBLE, run: (f) => Number(x.run(f)) ** Number(y.run(f)) };
    if (op === 'over') {
      if (isNumber(x.t) && isNumber(y.t)) return { t: x.t.n === 'decimal' || y.t.n === 'decimal' ? T('decimal') : DOUBLE, run: (f) => (x.run(f) as number) / (y.run(f) as number) };
      const [p, q] = [x.run, y.run];
      return {
        t: this.operatorType('/', a.t, b.t, line),
        run: (f) => {
          const [m, n] = [p(f), q(f)];
          this.line = line;
          return this.reckon('/', m, n);
        },
      };
    }
    const order = op === '<' || op === '>' || op === '<=' || op === '>=';
    if (isNumber(x.t) && isNumber(y.t)) {
      const [p, q] = [x.run as (f: Frame) => number, y.run as (f: Frame) => number];
      if (order) return { t: BOOL, run: op === '<' ? (f) => p(f) < q(f) : op === '>' ? (f) => p(f) > q(f) : op === '<=' ? (f) => p(f) <= q(f) : (f) => p(f) >= q(f) };
      const t = promoted(x.t, y.t);
      const whole = isWhole(t);
      const short = t.n === 'int';
      const zero = () => {
        this.line = line;
        return fail('DivideByZeroException', 'Attempted to divide by zero.') as never;
      };
      switch (op) {
        case '+':
          return { t, run: short ? (f) => (p(f) + q(f)) | 0 : (f) => p(f) + q(f) };
        case '-':
          return { t, run: short ? (f) => (p(f) - q(f)) | 0 : (f) => p(f) - q(f) };
        case '*':
          return { t, run: short ? (f) => Math.imul(p(f), q(f)) : (f) => p(f) * q(f) };
        case '/':
          return {
            t,
            run: whole
              ? (f) => {
                  const [m, n] = [p(f), q(f)];
                  return n === 0 ? zero() : Math.trunc(m / n) + 0;
                }
              : (f) => p(f) / q(f),
          };
        case 'div':
          return {
            t: whole ? t : T('long'),
            run: (f) => {
              const [m, n] = [Math.round(p(f)), Math.round(q(f))];
              return n === 0 ? zero() : Math.trunc(m / n) + 0;
            },
          };
        case '%':
          return {
            t,
            run: whole
              ? (f) => {
                  const [m, n] = [p(f), q(f)];
                  return n === 0 ? zero() : (m % n) + 0;
                }
              : (f) => p(f) % q(f),
          };
        case '&':
          return { t, run: (f) => p(f) & q(f) };
        case '|':
          return { t, run: (f) => p(f) | q(f) };
        case '^':
          return { t, run: (f) => p(f) ^ q(f) };
        case '<<':
          return { t: x.t, run: (f) => (isLong(x.t) ? p(f) * 2 ** q(f) : p(f) << q(f)) };
        case '>>':
          return { t: x.t, run: (f) => (isLong(x.t) ? Math.floor(p(f) / 2 ** q(f)) : p(f) >> q(f)) };
      }
    }
    if (a.t.n === 'bool' && b.t.n === 'bool' && (op === '&' || op === '|' || op === '^'))
      return {
        t: BOOL,
        run: (f) => {
          const [p, q] = [a.run(f), b.run(f)];
          return op === '&' ? (p as boolean) && (q as boolean) : op === '|' ? (p as boolean) || (q as boolean) : p !== q;
        },
      };
    if (order && a.t.n === 'char' && b.t.n === 'char') return { t: BOOL, run: (f) => onNumbers(op, (a.run(f) as string).charCodeAt(0), (b.run(f) as string).charCodeAt(0)) };
    return {
      t: order ? BOOL : this.operatorType(op, a.t, b.t, line),
      run: (f) => {
        const [p, q] = [x.run(f), y.run(f)];
        this.line = line;
        return this.reckon(op === 'div' ? 'div' : op, p, q);
      },
    };
  }
  /** A letter beside a number is its code. */
  private asNumbers(a: Code, b: Code): [Code, Code] {
    const number = (c: Code): Code =>
      c.t.n === 'char'
        ? {
            t: INT,
            run: (f) => {
              const v = c.run(f);
              return typeof v === 'string' ? v.charCodeAt(0) : v;
            },
          }
        : c;
    if (a.t.n === 'char' && isNumber(b.t)) return [number(a), b];
    if (b.t.n === 'char' && isNumber(a.t)) return [a, number(b)];
    if (a.t.n === 'char' && b.t.n === 'char') return [number(a), number(b)];
    return [a, b];
  }
  /** What an operator gives between two ready-made things, or the script's own. */
  private operatorType(op: string, a: NetType, b: NetType, line: number): NetType {
    for (const t of [a, b]) {
      const c = this.clsOf(t);
      const m = c ? this.find(c, `operator ${op}`) : null;
      if (m) {
        const best = m.find((k) => k.m.params[0] && k.m.params[1] && k.m.params[0].type.n === a.n && k.m.params[1].type.n === b.n) ?? m[0];
        if (best) return this.type(best.m.returns, this.genericCtx(best), line);
      }
    }
    return this.gives(a, `${op}${b.n}`) ?? this.gives(b, `${a.n}${op}`) ?? (isNumber(a) && !known(b) ? OBJECT : known(a) && !isNumber(a) ? OBJECT : OBJECT);
  }

  private assign(e: Extract<Expr, { k: 'set' }>, s: Scope): Code {
    const { line } = e;
    if (e.to.k === 'tuple' && !e.op) {
      // (a, b) = (b, a): all of the right side first.
      const from = this.value(e.v, s);
      const types = plain(from.t).a;
      const to = e.to.items.map((i, k) => {
        if (i.e.k === 'name' && i.e.name === '_') return null;
        const c = i.e.k === 'declare' && i.e.t.n === 'var' ? this.value({ ...i.e, t: types[k] ?? OBJECT }, s) : this.value(i.e, s);
        if (!c.set) throw new NetError('One of the names on the left cannot be set.', line);
        return c.set;
      });
      return {
        t: from.t,
        run: (f) => {
          const v = from.run(f);
          const list =
            v instanceof Tuple
              ? v.$a
              : v instanceof Net && 'Key' in v
                ? [(v as { Key: unknown }).Key, (v as unknown as { Value: unknown }).Value]
                : (fail('InvalidOperationException', 'What stands on the right cannot be taken apart.') as never);
          for (const [i, set] of to.entries()) set?.(f, val(list[i]));
          return v;
        },
      };
    }
    // x(i) = v in Visual Basic: an element.
    const target: Expr = e.to.k === 'apply' || e.to.k === 'call' ? { k: 'index', o: e.to.f, args: e.to.args.map((a) => a.e), line: e.to.line } : e.to;
    const to = this.value(target, s);
    if (!to.set) throw new NetError('What stands on the left of "=" cannot be set.', line);
    const put = to.set;
    if (!e.op) {
      const v = this.into(to.t, e.v, s);
      return {
        t: to.t,
        run: (f) => {
          const x = v.run(f);
          put(f, x);
          return x;
        },
      };
    }
    if (e.op === '??') {
      const v = this.into(to.t, e.v, s);
      return {
        t: to.t,
        run: (f) => {
          const was = to.run(f);
          if (was !== null && was !== undefined) return was;
          const x = v.run(f);
          put(f, x);
          return x;
        },
      };
    }
    const made = this.binary(e.op, to, () => this.value(e.v, s), line);
    const fitted_ = isWhole(to.t) && !isWhole(made.t) ? narrowed(to.t.n) : null;
    return {
      t: to.t,
      run: (f) => {
        const x = made.run(f);
        const v = fitted_ && typeof x === 'number' ? fitted_(x) : x;
        put(f, v);
        return v;
      },
    };
  }

  private pattern(p: Pattern, t: NetType, s: Scope, line: number): (f: Frame, v: unknown) => boolean {
    switch (p.k) {
      case 'any':
        return () => true;
      case 'var': {
        const v = this.local(s, p.name, t);
        return (f, x) => {
          f.v[v.slot] = v.cell ? { v: x } : x;
          return true;
        };
      }
      case 'const': {
        const c = this.value(p.e, s, t);
        const char = t.n === 'char' || c.t.n === 'char';
        return (f, x) => {
          const y = c.run(f);
          return char && typeof x !== typeof y ? false : equal(x ?? null, y ?? null);
        };
      }
      case 'rel': {
        const c = this.value(p.e, s, t);
        return (f, x) => x !== null && Boolean(this.reckon(p.op, x, c.run(f)));
      }
      case 'not': {
        const q = this.pattern(p.p, t, s, line);
        return (f, x) => !q(f, x);
      }
      case 'and':
      case 'or': {
        const [a, b] = [this.pattern(p.a, t, s, line), this.pattern(p.b, t, s, line)];
        return p.k === 'and' ? (f, x) => a(f, x) && b(f, x) : (f, x) => a(f, x) || b(f, x);
      }
      case 'type': {
        // A lone name may be a constant after all: case Red, x is limit.
        if (!p.name && !p.type.a.length && !this.classes.has(this.key(p.type.n)) && !this.hosts.has(this.key(REFERENCE_NAMES[p.type.n] ?? p.type.n))) {
          return this.pattern({ k: 'const', e: { k: 'name', name: p.type.n, line } }, t, s, line);
        }
        const type = this.type(p.type, s.ctx, line);
        const test = this.test(type, true);
        if (!p.name || p.name === '_') return (_f, x) => x !== null && x !== undefined && test(x);
        const v = this.local(s, p.name, type);
        return (f, x) => {
          if (x === null || x === undefined || !test(x)) return false;
          f.v[v.slot] = v.cell ? { v: x } : x;
          return true;
        };
      }
    }
  }

  /* ------------------------------------------------------------ statements -- */

  private guard(): void {
    if ((++this.count & 1023) === 0 && this.o.now() > this.until) throw new TimeUp();
  }
  private block(list: readonly Stmt[], up: Scope, returns?: NetType[]): Do {
    const s = new Scope(up, up.ctx);
    // Functions defined inside can be called from anywhere in the block.
    const inner: { v: Var; m: Method }[] = [];
    for (const x of list) if (x.k === 'func') inner.push({ v: this.local(s, x.f.name, T('Func', OBJECT), false, x.f), m: x.f });
    const makes = inner.map(({ v, m }) => ({ slot: v.slot, cell: v.cell, make: this.inner(m, s) }));
    const all: Do[] = [];
    for (const x of list) if (x.k !== 'func') all.push(this.stmt(x, s, returns));
    const n = all.length;
    const run: Do = (f) => {
      for (let i = 0; i < n; i++) {
        const r = (all[i] as Do)(f);
        if (r !== Sig.On) return r;
      }
      return Sig.On;
    };
    if (!makes.length) return n === 1 ? (all[0] as Do) : run;
    return (f) => {
      for (const m of makes) f.v[m.slot] = m.cell ? { v: m.make(f) } : m.make(f);
      return run(f);
    };
  }
  /** A function defined inside another: it sees the variables round it as they are when it is called. */
  private inner(m: Method, s: Scope): Run {
    const ctx: Ctx = { ...s.ctx, generic: new Set([...s.ctx.generic, ...m.generic]) };
    // The places of its variables go on from those of the function round it.
    Object.defineProperty(ctx, 'slots', {
      get: () => s.ctx.slots,
      set: (n: number) => {
        s.ctx.slots = n;
      },
    });
    const own: Ctx = Object.create(ctx, { returns: { value: this.type(m.returns, ctx, m.line) } }) as Ctx;
    const scope = new Scope(s, own);
    const params = m.params.map((p) => ({ p, v: this.local(scope, p.name, this.type(p.type, own, m.line), p.mode !== '') }));
    let body: Do | null = null;
    const inits = params.map(({ p, v }) => (p.init ? this.into(v.t, p.init, scope).run : this.zero(v.t)));
    const fits = params.map(({ v }) => this.fitter(v.t, OBJECT, false, m.line));
    const yielding = yields(m.body);
    return (outer) =>
      (...args: unknown[]) => {
        // Read when it is first called: by then the variables round it are known.
        body ??= this.block(m.body ?? [], scope);
        const f: Frame = { v: outer.v.slice(), self: outer.self, r: undefined, y: yielding ? [] : null };
        for (const [i, { p, v }] of params.entries()) {
          if (p.mode) {
            f.v[v.slot] = args[i];
            continue;
          }
          const a = p.rest ? args.slice(i) : i < args.length && args[i] !== undefined ? (fits[i] ? (fits[i] as (x: unknown) => unknown)(args[i]) : args[i]) : (inits[i] as Run)(f);
          f.v[v.slot] = { v: a };
        }
        if (++this.depth > 1500) {
          this.depth = 0;
          throw new NetError(`${m.name} calls itself without end.`, this.line);
        }
        try {
          body(f);
        } finally {
          this.depth--;
        }
        return f.y ? new Seq(f.y) : f.r;
      };
  }
  private stmt(x: Stmt, s: Scope, returns?: NetType[]): Do {
    const line = x.line;
    const inner = (list: readonly Stmt[]) => this.block(list, s, returns);
    switch (x.k) {
      case 'block':
        return inner(x.body);
      case 'expr': {
        const c = this.value(x.e, s);
        // In Visual Basic a lone name calls the function.
        const call = this.loose && x.e.k === 'name';
        return (f) => {
          this.line = line;
          const v = c.run(f);
          if (call && typeof v === 'function') (v as () => unknown)();
          return Sig.On;
        };
      }
      case 'local': {
        const list = x.list.map((d) => {
          const isVar = x.t.n === 'var';
          const t = isVar ? null : this.type(x.t, s.ctx, line);
          // The value is worked out before the name is there: int x = x + 1 is a mistake.
          const c = d.init ? this.into(t ?? OBJECT, d.init, s) : null;
          if (isVar && !c) throw new NetError(`"${d.name}" needs a value: var takes its type from it.`, line);
          const v = this.local(s, d.name, t ?? (c as Code).t);
          return { slot: v.slot, cell: v.cell, run: c ? c.run : this.zero(v.t) };
        });
        return (f) => {
          this.line = line;
          for (const d of list) {
            const v = d.run(f);
            f.v[d.slot] = d.cell ? { v } : v;
          }
          return Sig.On;
        };
      }
      case 'if': {
        const within = new Scope(s, s.ctx);
        const c = this.truth(x.c, within);
        const a = this.block(x.a, within, returns);
        const b = x.b ? this.block(x.b, within, returns) : null;
        // What a pattern names in the test is there afterwards too: if (!(v is Curve c)) return;
        for (const [k, v] of within.vars) if (!s.vars.has(k)) s.vars.set(k, v);
        return (f) => {
          this.line = line;
          return c(f) ? a(f) : b ? b(f) : Sig.On;
        };
      }
      case 'while': {
        const within = new Scope(s, s.ctx);
        const c = this.truth(x.c, within);
        const body = this.block(x.body, within, returns);
        const { until, after } = x;
        return (f) => {
          this.line = line;
          if (after) {
            do {
              this.guard();
              const r = body(f);
              if (r === Sig.Break || r === Sig.BreakDo) return Sig.On;
              if (r !== Sig.On && r !== Sig.Again && r !== Sig.AgainDo) return r;
              this.line = line;
            } while (c(f) !== Boolean(until));
            return Sig.On;
          }
          while (c(f) !== Boolean(until)) {
            this.guard();
            const r = body(f);
            if (r === Sig.Break || r === Sig.BreakDo) return Sig.On;
            if (r !== Sig.On && r !== Sig.Again && r !== Sig.AgainDo) return r;
            this.line = line;
          }
          return Sig.On;
        };
      }
      case 'for': {
        const within = new Scope(s, s.ctx);
        const init = x.init.map((k) => this.stmt(k, within));
        const c = x.c ? this.truth(x.c, within) : () => true;
        const step = x.step.map((e) => this.value(e, within).run);
        const body = this.block(x.body, within, returns);
        return (f) => {
          this.line = line;
          for (const i of init) i(f);
          while (c(f)) {
            this.guard();
            const r = body(f);
            if (r === Sig.Break || r === Sig.BreakFor) return Sig.On;
            if (r !== Sig.On && r !== Sig.Again && r !== Sig.AgainFor) return r;
            for (const k of step) k(f);
          }
          return Sig.On;
        };
      }
      case 'count': {
        const within = new Scope(s, s.ctx);
        const [from, to] = [this.value(x.from, s), this.value(x.to, s)];
        const by = x.by ? this.value(x.by, s) : { t: INT, run: () => 1 };
        const was = x.t ? null : this.seek(s, x.name);
        const t = x.t ? this.type(x.t, s.ctx, line) : (was?.t ?? [from.t, to.t, by.t].map((k) => (isNumber(k) ? k : DOUBLE)).reduce(promoted));
        const v = was ?? this.local(within, x.name, t);
        const body = this.block(x.body, within, returns);
        const fitted_ = this.fitter(t, OBJECT, false, line);
        const n = (c: { run: Run }, f: Frame) => Number(fitted_ ? fitted_(typeof c.run(f) === 'number' && isWhole(t) ? convert.round(c.run(f)) : c.run(f)) : c.run(f));
        return (f) => {
          this.line = line;
          const [a, b, d] = [n(from, f), n(to, f), n(by, f)];
          if (d === 0) throw new NetError('A step of nought never comes to an end.', line);
          const put = (i: number) => {
            if (was?.cell) (f.v[v.slot] as { v: unknown }).v = i;
            else f.v[v.slot] = v.cell ? { v: i } : i;
          };
          const read = () => Number(v.cell ? (f.v[v.slot] as { v: unknown }).v : f.v[v.slot]);
          for (let i = a; d > 0 ? i <= b : i >= b; i = read() + d) {
            put(i);
            this.guard();
            const r = body(f);
            if (r === Sig.Break || r === Sig.BreakFor) return Sig.On;
            if (r !== Sig.On && r !== Sig.Again && r !== Sig.AgainFor) return r;
          }
          return Sig.On;
        };
      }
      case 'each': {
        const within = new Scope(s, s.ctx);
        const of = this.value(x.of, s);
        const elem = this.elem(of.t);
        const t = x.t ? this.type(x.t, s.ctx, line) : elem;
        const parts = x.also ? [x.name, ...x.also].map((name, i) => this.local(within, name, plain(elem).a[i] ?? OBJECT)) : null;
        const v = parts ? null : this.local(within, x.name, t);
        const fitted_ = this.fitter(t, elem, true, line);
        const body = this.block(x.body, within, returns);
        return (f) => {
          this.line = line;
          const list = each(of.run(f));
          for (const item of list.slice()) {
            this.guard();
            if (parts) {
              const a = item instanceof Tuple ? item.$a : [(item as { Key: unknown }).Key, (item as { Value: unknown }).Value];
              for (const [i, p] of parts.entries()) f.v[p.slot] = p.cell ? { v: a[i] } : a[i];
            } else {
              const y = val(fitted_ ? fitted_(item) : item);
              f.v[(v as Var).slot] = (v as Var).cell ? { v: y } : y;
            }
            const r = body(f);
            if (r === Sig.Break || r === Sig.BreakFor) return Sig.On;
            if (r !== Sig.On && r !== Sig.Again && r !== Sig.AgainFor) return r;
          }
          return Sig.On;
        };
      }
      case 'switch': {
        const c = this.value(x.e, s);
        const arms = x.arms.map((a) => {
          const within = new Scope(s, s.ctx);
          const tests = a.tests.map((k) => ({ suits: this.pattern(k.p, c.t, within, line), when: k.when ? this.truth(k.when, within) : null }));
          return { tests, otherwise: a.otherwise, body: this.block(a.body, within, returns) };
        });
        return (f) => {
          this.line = line;
          const v = c.run(f);
          const arm = arms.find((a) => a.tests.some((k) => k.suits(f, v) && (!k.when || k.when(f)))) ?? arms.find((a) => a.otherwise);
          if (!arm) return Sig.On;
          const r = arm.body(f);
          return r === Sig.Break ? Sig.On : r;
        };
      }
      case 'return': {
        if (!x.e) return () => Sig.Return;
        const c = returns ? this.value(x.e, s) : this.into(known(s.ctx.returns) && s.ctx.returns.n !== 'void' ? s.ctx.returns : OBJECT, x.e, s);
        returns?.push(c.t);
        return (f) => {
          this.line = line;
          f.r = c.kept ? val(c.run(f)) : c.run(f);
          return Sig.Return;
        };
      }
      case 'break': {
        const r = x.of === 'for' ? Sig.BreakFor : x.of === 'do' ? Sig.BreakDo : Sig.Break;
        return () => r;
      }
      case 'continue': {
        const r = x.of === 'for' ? Sig.AgainFor : x.of === 'do' ? Sig.AgainDo : Sig.Again;
        return () => r;
      }
      case 'throw': {
        if (!x.e)
          return (f) => {
            const e = (f as { caught?: unknown }).caught;
            throw e ?? new NetError('There is no exception to throw again here.', line);
          };
        const c = this.value(x.e, s);
        return (f) => {
          this.line = line;
          return this.throws(c.run(f), line);
        };
      }
      case 'try': {
        const body = inner(x.body);
        const catches = x.catches.map((c) => {
          const within = new Scope(s, s.ctx);
          const t = c.t ? this.type(c.t, s.ctx, line) : T('Exception');
          const v = c.name ? this.local(within, c.name, t) : null;
          return { suits: this.test(t), any: !c.t || c.t.n === 'Exception' || c.t.n === 'object', v, when: c.when ? this.truth(c.when, within) : null, body: this.block(c.body, within, returns) };
        });
        const last = x.last ? inner(x.last) : null;
        return (f) => {
          let r: Sig = Sig.On;
          const depth = this.depth;
          try {
            r = body(f);
          } catch (e) {
            if (e instanceof TimeUp || isWait(e) || (e instanceof NetError && !(e instanceof NetThrow))) throw e;
            this.depth = depth;
            const ex =
              e instanceof NetThrow
                ? e.ex
                : e instanceof RangeError
                  ? new NetException('StackOverflowException', 'The functions call each other without end.')
                  : new NetException('Exception', e instanceof Error ? e.message : String(e));
            const what = ex.Data instanceof Obj ? ex.Data : ex;
            let done = false;
            for (const c of catches) {
              if (!c.any && !c.suits(what)) continue;
              if (c.v) f.v[c.v.slot] = c.v.cell ? { v: what } : what;
              if (c.when && !c.when(f)) continue;
              const was = (f as { caught?: unknown }).caught;
              (f as { caught?: unknown }).caught = e;
              r = c.body(f);
              (f as { caught?: unknown }).caught = was;
              done = true;
              break;
            }
            if (!done) throw e;
          } finally {
            if (last) {
              const k = last(f);
              if (k !== Sig.On) r = k;
            }
          }
          return r;
        };
      }
      case 'yield': {
        if (!x.e) return () => Sig.Return;
        const c = this.value(x.e, s);
        return (f) => {
          (f.y as unknown[]).push(val(c.run(f)));
          if ((f.y as unknown[]).length > 5_000_000) throw new TimeUp();
          return Sig.On;
        };
      }
      case 'with': {
        const within = new Scope(s, s.ctx);
        const c = this.value(x.e, s);
        const v = this.local(within, x.name, c.t);
        const body = this.block(x.body, within, returns);
        return (f) => {
          const y = c.run(f);
          f.v[v.slot] = v.cell ? { v: y } : y;
          return body(f);
        };
      }
      case 'redim': {
        const v = this.value({ k: 'name', name: x.name, line }, s);
        if (!v.set) throw new NetError(`"${x.name}" cannot be made larger or smaller.`, line);
        const put = v.set;
        const sizes = x.sizes.map((e) => this.value(e, s).run);
        const zero = this.zero(this.elem(v.t));
        return (f) => {
          this.line = line;
          const was = v.run(f);
          const dims = sizes.map((z) => Number(z(f)) + 1);
          if (dims.length > 1) put(f, new Grid(dims, () => zero(f)));
          else
            put(
              f,
              Array.from({ length: dims[0] as number }, (_, i) => (x.keep && Array.isArray(was) && i < was.length ? was[i] : zero(f))),
            );
          return Sig.On;
        };
      }
      case 'func':
        return () => Sig.On;
    }
  }

  /* --------------------------------------------------------------- running -- */

  private begun = false;
  /** Whether anything of the script lasts from one run to the next: fields of its own, or of its types. */
  get lasts(): boolean {
    return this.main.fields.size > 0 || this.main.props.size > 0 || [...this.classes.values()].some((c) => [...c.fields.values()].some((f) => f.fixed) || [...c.props.values()].some((p) => p.p.fixed));
  }
  /** What lasts, as it is now: a script left half way begins again from there. */
  remember(): unknown {
    const seen = new Map<object, unknown>();
    return { begun: this.begun, me: fieldsCopied(this.me.$f, seen), classes: [...this.classes.values()].map((c) => ({ c, ready: c.ready, own: fieldsCopied(c.own, seen) })) };
  }
  recall(what: unknown): void {
    const seen = new Map<object, unknown>();
    const was = what as { begun: boolean; me: Record<string, unknown>; classes: { c: Cls; ready: boolean; own: Record<string, unknown> }[] };
    const put = (to: Record<string, unknown>, from: Record<string, unknown>) => {
      for (const k of Object.keys(to)) delete to[k];
      Object.assign(to, fieldsCopied(from, seen));
    };
    this.begun = was.begun;
    put(this.me.$f, was.me);
    for (const { c, ready, own } of was.classes) {
      c.ready = ready;
      put(c.own, own);
    }
  }

  /** The names RunScript takes and puts its answers into, when the script has one. */
  get signature(): Method | null {
    return this.runner?.m ?? null;
  }

  /**
   * Runs it.  `inputs` are values by name; what comes back are the values the names hold
   * afterwards.  Inputs arrive as they are, and are fitted to the types the script asks for.
   */
  run(inputs: ReadonlyMap<string, unknown>, fitted: (v: unknown, t: NetType) => unknown, part: { readonly first?: boolean; readonly last?: boolean } = {}): Map<string, unknown> {
    this.until = this.o.now() + this.o.limit;
    this.count = 0;
    this.depth = 0;
    const out = new Map<string, unknown>();
    try {
      if (!this.begun) {
        this.prepare(this.main);
        const fresh = this.blank(this.main);
        Object.assign(this.me.$f, fresh.$f);
        this.fill(this.me, this.main);
        this.begun = true;
      }
      const now = (name: string) => {
        const m = this.find(this.main, name)?.find((k) => k.m.params.length === 0);
        if (m) this.invoke(m, this.me, []);
      };
      if (part.first) now('BeforeRunScript');
      if (this.runner) {
        const m = this.runner.m;
        const ctx = this.ctxOf(this.main, false);
        const cells = m.params.map((p) => {
          const t = this.type(p.type, ctx, m.line);
          const given = [...inputs].find(([k]) => this.key(k) === this.key(p.name));
          // Nothing at all is, for a number or a yes-or-no, what one of them is to begin with.
          const v = given && given[1] !== null && given[1] !== undefined ? fitted(given[1], t) : p.mode ? null : this.zero(t)(NO);
          return { p, cell: { v } };
        });
        const r = this.invoke(
          this.runner,
          this.me,
          cells.map(({ p, cell }) => (p.mode ? cell : cell.v)),
        );
        for (const { p, cell } of cells) if (p.mode) out.set(p.name, cell.v);
        if (r !== undefined && r !== null) out.set('$return', r);
        if (part.last) now('AfterRunScript');
        return out;
      }
      const f: Frame = { v: new Array(this.slots.slots), self: this.me, r: undefined, y: null };
      for (const n of this.o.names ?? []) {
        const v = this.seek(this.names, n.name) as Var;
        const given = inputs.has(n.name) ? fitted(inputs.get(n.name), n.type) : null;
        f.v[v.slot] = v.cell ? { v: given } : given;
      }
      this.body?.(f);
      for (const n of this.o.names ?? []) {
        const v = this.seek(this.names, n.name) as Var;
        out.set(n.name, v.cell ? (f.v[v.slot] as { v: unknown }).v : f.v[v.slot]);
      }
      if (f.r !== undefined) out.set('$return', f.r);
      return out;
    } catch (e) {
      if (isWait(e)) throw e;
      if (e instanceof TimeUp) throw new NetError(`The script ran for more than ${Math.round(this.o.limit / 1000)} seconds and was stopped.`, this.line);
      if (e instanceof NetThrow) throw new NetError(`${e.ex.kind === 'Exception' ? '' : `${e.ex.kind}: `}${e.ex.Message}`, e.line || this.line);
      if (e instanceof NetError) throw e.line ? e : new NetError(e.message, this.line);
      if (e instanceof RangeError) throw new NetError('The functions call each other without end.', this.line);
      throw new NetError(e instanceof Error ? e.message : String(e), this.line);
    }
  }
}

/** A copy of things that change and all they hold; what never changes is shared. */
function copied(x: unknown, seen: Map<object, unknown>): unknown {
  if (x === null || typeof x !== 'object') return x;
  const was = seen.get(x);
  if (was !== undefined) return was;
  if (Array.isArray(x)) {
    if (typeof x[0] === 'number') return x.slice();
    const a: unknown[] = [];
    seen.set(x, a);
    for (const v of x) a.push(copied(v, seen));
    return a;
  }
  if (x instanceof Map) {
    const m = new Map<unknown, unknown>();
    seen.set(x, m);
    for (const [k, v] of x) m.set(copied(k, seen), copied(v, seen));
    return m;
  }
  if (x instanceof Set) {
    const s = new Set<unknown>();
    seen.set(x, s);
    for (const v of x) s.add(copied(v, seen));
    return s;
  }
  // Curves, surfaces and solids are plain data that nothing writes into.
  if (!(x instanceof Net) && !(x instanceof Obj)) return x;
  const o = Object.create(Object.getPrototypeOf(x) as object) as Record<string, unknown>;
  seen.set(x, o);
  for (const [k, v] of Object.entries(x))
    o[k] = k === '$c' || k === '$m' ? v : k === '$f' ? Object.assign(Object.create(null) as object, fieldsCopied(v as Record<string, unknown>, seen)) : copied(v, seen);
  return o;
}
const fieldsCopied = (r: Record<string, unknown>, seen: Map<object, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, copied(v, seen)]));

/** Thrown by what needs the modeller: the script is run again from its beginning once the answer is there. */
export class Wait extends Error {
  constructor(readonly work: Promise<unknown>) {
    super('waiting');
  }
}
const isWait = (e: unknown): boolean => e instanceof Wait;

const NO: Frame = { v: [], self: null, r: undefined, y: null };
const isLong = (t: NetType): boolean => t.n === 'long' || t.n === 'ulong';
function promoted(a: NetType, b: NetType): NetType {
  for (const n of ['decimal', 'double', 'float', 'ulong', 'long']) if (a.n === n || b.n === n) return n === 'float' && (a.n === 'double' || b.n === 'double') ? DOUBLE : T(n);
  if (a.n === 'uint' || b.n === 'uint') return a.n === b.n ? T('uint') : T('long');
  return INT;
}
/** A number cut to a whole one of a size, towards nought, as a cast does. */
function narrowed(n: string): (v: unknown) => unknown {
  const cut = (v: unknown) => (typeof v === 'number' ? Math.trunc(v) + 0 : v);
  switch (n) {
    case 'int':
      return (v) => (typeof v === 'number' ? (Math.abs(v) < 2147483648 ? Math.trunc(v) + 0 : -2147483648) : v);
    case 'byte':
      return (v) => (typeof v === 'number' ? Math.trunc(v) & 255 : v);
    case 'sbyte':
      return (v) => (typeof v === 'number' ? (Math.trunc(v) << 24) >> 24 : v);
    case 'short':
      return (v) => (typeof v === 'number' ? (Math.trunc(v) << 16) >> 16 : v);
    case 'ushort':
      return (v) => (typeof v === 'number' ? Math.trunc(v) & 65535 : v);
    case 'uint':
      return (v) => (typeof v === 'number' ? Math.trunc(v) >>> 0 : v);
    default:
      return cut;
  }
}
function onNumbers(op: string, a: number, b: number): unknown {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return a / b;
    case 'div':
      return b === 0 ? fail('DivideByZeroException', 'Attempted to divide by zero.') : Math.trunc(Math.round(a) / Math.round(b)) + 0;
    case '%':
      return a % b;
    case '**':
      return a ** b;
    case '<':
      return a < b;
    case '>':
      return a > b;
    case '<=':
      return a <= b;
    case '>=':
      return a >= b;
    case '&':
      return a & b;
    case '|':
      return a | b;
    case '^':
      return a ^ b;
    case '<<':
      return a << b;
    case '>>':
      return a >> b;
  }
  return fail('InvalidOperationException', `"${op}" does nothing between numbers.`);
}
/** What a value is, for what is said when it does not do. */
export function nameOf(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return Number.isInteger(v) ? 'number' : 'double';
  if (typeof v === 'string') return 'string';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'function') return 'function';
  if (Array.isArray(v)) return 'array';
  if (v instanceof Obj) return v.$c.name;
  if (v instanceof Dict || v instanceof Net) return (v as Net).$n;
  return 'object';
}
export const typeText = (t: NetType): string =>
  t.n === '[]' ? `${typeText(t.a[0] as NetType)}[${','.repeat((t.dims ?? 1) - 1)}]` : t.n === '?' ? `${typeText(t.a[0] as NetType)}?` : t.a.length ? `${t.n}<${t.a.map(typeText).join(', ')}>` : t.n;
/** 'A:int,B:List<int>' cut at the commas that stand outside brackets. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '<' && /\w/.test(s[i - 1] ?? '')) depth++;
    else if (s[i] === '>' && depth) depth--;
    else if (s[i] === ',' && !depth) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  if (from < s.length) out.push(s.slice(from));
  return out;
}
const readTypes = new Map<string, NetType>();
/** A type as C# writes it: List<Point3d>. */
export function readType(s: string): NetType {
  let t = readTypes.get(s);
  if (!t) {
    const [d] = parseCSharp(`class Holder { ${s} x; }`).types;
    t = (d as TypeDecl).fields[0]?.type ?? OBJECT;
    readTypes.set(s, t);
  }
  return t;
}
export { compare };
