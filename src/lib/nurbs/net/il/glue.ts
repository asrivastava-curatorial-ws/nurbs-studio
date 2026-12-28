/**
 * Between the code of plugins and the app's own types: values are handed over both ways (true
 * is 1 in code and true here, a letter its number and a text of one letter), and what a plugin
 * calls of .NET, Rhino or Grasshopper is found among the app's by its name.
 */
import { canEach, compare, each, equal, fail, formatNumber, getAt, hashOf, List, member, Net, NetEnum, NetException, NetThrow, NetTypeName, Seq, setAt, setMember, Tuple, text, val } from '../runtime';
import type { Target } from './jit';
import { TABLE as T } from './pe';
import { Hollow, isHollow } from './soft';
import type { FieldInfo, Layout, RT, Universe, V } from './types';
import { assign, Boxed, IlObject, isKind, type MadeDelegate, Method, Ref, useNumberText, type Vm } from './vm';

type Convert = ((x: unknown) => unknown) | null;
type HostFn = (...args: unknown[]) => unknown;
/** Something of the app's under a .NET name, made for what a call says of its types. */
export type Special = (t: Target, glue: Glue) => HostFn;

useNumberText((x, a) => formatNumber(x as number, a[0] as string));

/** Goes through things one by one (foreach). */
export class Walker extends Net {
  readonly $n = 'Enumerator';
  private i = -1;
  constructor(private readonly list: readonly unknown[]) {
    super();
  }
  MoveNext(): boolean {
    return ++this.i < this.list.length;
  }
  get Current(): unknown {
    return this.list[this.i] ?? null;
  }
  get Key(): unknown {
    return (this.Current as { Key?: unknown }).Key ?? null;
  }
  get Value(): unknown {
    return (this.Current as { Value?: unknown }).Value ?? null;
  }
  get Entry(): unknown {
    return this.Current;
  }
  Reset(): void {
    this.i = -1;
  }
  Dispose(): void {
    // Nothing is held.
  }
}

const OPERATORS: Readonly<Record<string, string>> = {
  op_Addition: '+',
  op_Subtraction: '-',
  op_Multiply: '*',
  op_Division: '/',
  op_Modulus: '%',
  op_LessThan: '<',
  op_GreaterThan: '>',
  op_LessThanOrEqual: '<=',
  op_GreaterThanOrEqual: '>=',
  op_BitwiseAnd: '&',
  op_BitwiseOr: '|',
  op_ExclusiveOr: '^',
};
const DELEGATES = new Set([
  'Func',
  'Action',
  'Predicate',
  'Comparison',
  'Converter',
  'EventHandler',
  'Delegate',
  'MulticastDelegate',
  'ThreadStart',
  'ParameterizedThreadStart',
  'WaitCallback',
  'TimerCallback',
  'AsyncCallback',
  'ScheduleDelegate',
]);
const isDelegateName = (n: string): boolean => DELEGATES.has(n) || /(Handler|Delegate|Callback|Evaluator|HookEvent)$/.test(n);
/** Kinds of things a value of a plain type is taken for as an object. */
const VALUE_INTERFACES = new Set(['object', 'ValueType', 'IComparable', 'IConvertible', 'IFormattable', 'IEquatable']);
/** Lists and their like keep an object just as it is given to them. */
const KEEPERS = new Set(['ArrayList', 'Hashtable', 'IList', 'ICollection', 'IDictionary', 'Tuple', 'ValueTuple', 'List', 'Array', 'Interlocked', 'Stack', 'Queue']);
/** Whose last argument is a list of any number of things. */
const SPREAD = new Set(['WriteLine', 'Write', 'AppendFormat', 'Format', 'Combine', 'Create', 'Print', 'WhenAll', 'WaitAll', 'WhenAny', 'WaitAny']);
/** What an array's elements are, where it was made by a plugin. */
const ELEMENT = Symbol('element');

/** Kinds of numbers, each fitting into those after it without a word. */
const NUMBERS = ['sbyte', 'byte', 'short', 'ushort', 'int', 'uint', 'long', 'ulong', 'decimal', 'float', 'double'];
export class Glue {
  private readonly inners = new Map<RT, Convert>();
  private readonly outers = new Map<RT, Convert>();
  private readonly specials: Readonly<Record<string, Special>>;
  constructor(
    readonly vm: Vm,
    readonly u: Universe,
    specials: Readonly<Record<string, Special>> = {},
    /** What the app's own types are besides themselves: a component is a thing of the document too. */
    private readonly roots: Readonly<Record<string, readonly string[]>> = {},
  ) {
    this.specials = specials;
    vm.glue = this;
  }

  /* --------------------------------------------------- handing over -- */

  /** How a value of the app's becomes one of the code's; null when it is the same. */
  inner(t: RT): Convert {
    let c = this.inners.get(t);
    if (c === undefined) {
      c = this.makeInner(t);
      this.inners.set(t, c);
    }
    return c;
  }
  /** How a value of the code's becomes one of the app's; null when it is the same. */
  outer(t: RT): Convert {
    let c = this.outers.get(t);
    if (c === undefined) {
      c = this.makeOuter(t);
      this.outers.set(t, c);
    }
    return c;
  }
  into(t: RT, x: unknown): V {
    const c = this.inner(t);
    return c ? c(x) : (x ?? null);
  }
  outOf(t: RT, v: V): unknown {
    const c = this.outer(t);
    return c ? c(v) : v;
  }
  private makeInner(t: RT): Convert {
    const { u } = this;
    const number = (x: unknown): number => {
      if (typeof x === 'number') return x;
      if (typeof x === 'boolean') return x ? 1 : 0;
      if (x === null || x === undefined) return 0;
      if (x instanceof NetEnum) return x.value;
      if (x instanceof Boxed) return typeof x.v === 'number' ? x.v : number(x.host);
      if (typeof x === 'bigint') return Number(x);
      if (typeof x === 'string' && x.length === 1) return x.charCodeAt(0);
      return Number(x);
    };
    switch (u.kind(t)) {
      case 'i4':
        if (t.n === 'bool') return (x) => (x === true ? 1 : x === false || x === null || x === undefined ? 0 : number(x) ? 1 : 0);
        if (t.n === 'uint' || t.n === 'int') return (x) => (typeof x === 'number' ? x | 0 : number(x) | 0);
        return number;
      case 'i8':
        return (x) => (typeof x === 'bigint' ? x : BigInt.asIntN(64, BigInt(Math.trunc(Number.isFinite(number(x)) ? number(x) : 0))));
      case 'f':
        return t.n === 'float' ? (x) => Math.fround(number(x)) : (x) => (typeof x === 'number' ? x : number(x));
      case 'v': {
        if (t.n === '?') {
          const c = this.inner(t.a[0] as RT);
          return c ? (x) => (x === null || x === undefined ? null : c(x)) : (x) => x ?? null;
        }
        const zero = u.zero(t);
        const h = u.host(t.n);
        if (!u.isInPlace(t)) return (x) => (x === null || x === undefined ? zero() : x instanceof Boxed ? x.host : x);
        return (x) => {
          if (x === null || x === undefined) return zero();
          // A point where a vector is asked for, a colour as text.
          if (h?.from && !h.is(x)) return h.from(x) ?? val(x);
          return val(x);
        };
      }
      case '&':
        return null;
      default:
        break;
    }
    if (t.n === '[]' && (t.dims ?? 1) === 1) return (x) => (Array.isArray(x) || x === null || x === undefined ? (x ?? null) : canEach(x) ? [...each(x)] : x);
    if (t.n === 'List') return (x) => (Array.isArray(x) ? new List(x) : x instanceof Seq && !(x instanceof List) ? new List(x.$a) : (x ?? null));
    return null;
  }
  private makeOuter(t: RT): Convert {
    const { u } = this;
    if (t.n === 'bool') return (v) => v !== 0 && v !== null;
    if (t.n === 'char') return (v) => String.fromCharCode(v as number);
    if (t.n === 'uint') return (v) => (v as number) >>> 0;
    if (u.isEnum(t)) return (v) => (v instanceof NetEnum ? v : u.enumValue(t, Number(v)));
    if (u.kind(t) === 'i8') {
      const unsigned = t.n === 'ulong';
      return (v) => {
        const b = unsigned ? BigInt.asUintN(64, v as bigint) : (v as bigint);
        const n = Number(b);
        return Number.isSafeInteger(n) ? n : b;
      };
    }
    if (t.n === '?') {
      const c = this.outer(t.a[0] as RT);
      return c ? (v) => (v === null ? null : c(v)) : null;
    }
    return null;
  }

  /** A value taken as an object that knows what it is. */
  box(t: RT): (v: V) => V {
    const { u } = this;
    if (!t.value) return (v) => v;
    if (t.n === '?') {
      const b = this.box(t.a[0] as RT);
      return (v) => (v === null ? null : b(v));
    }
    if (u.isEnum(t)) return (v) => u.enumValue(t, Number(v));
    if (t.n === 'bool') return (v) => v !== 0;
    if (t.n === 'double') return (v) => v;
    const out = this.outer(t);
    if (u.kind(t) !== 'v' || t.n === 'Guid' || t.n === 'decimal') return (v) => new Boxed(t, v, out ? out(v) : v);
    return val;
  }
  unbox(t: RT): (v: V) => V {
    const { u } = this;
    if (!t.value) return (v) => this.cast(v, t);
    if (t.n === '?') {
      const b = this.unbox(t.a[0] as RT);
      return (v) => (v === null ? null : b(v));
    }
    const into = this.inner(t);
    const kind = u.kind(t);
    return (v) => {
      if (v === null || v === undefined) return fail('NullReferenceException', 'Object reference not set to an instance of an object.');
      if (v instanceof Boxed) return v.t === t ? v.v : u.kind(v.t) === kind || typeof v.host === 'number' ? (into ? into(v.host) : v.host) : this.wrong(v, t);
      if (kind !== 'v' && typeof v !== 'number' && typeof v !== 'boolean' && typeof v !== 'bigint' && !(v instanceof NetEnum)) return this.wrong(v, t);
      if (kind === 'v' && !this.isInstance(v, t)) {
        const other = u.host(t.n)?.from?.(v);
        return other === undefined || other === null ? this.wrong(v, t) : other;
      }
      return into ? into(v) : v;
    };
  }
  private wrong(v: V, t: RT): never {
    return fail('InvalidCastException', `Unable to cast object of type '${this.nameOf(v)}' to type '${t.full}'.`);
  }
  nameOf(v: V): string {
    return v === null || v === undefined ? 'null' : new NetTypeName(this.typeOf(v)).Name;
  }
  /** The type of a thing, as far as it can be told. */
  typeOf(v: V): RT {
    const { u } = this;
    if (v instanceof IlObject) return v.$l.t;
    if (v instanceof Boxed) return v.t;
    if (typeof v === 'number') return u.prim('double');
    if (typeof v === 'boolean') return u.prim('bool');
    if (typeof v === 'string') return u.prim('string');
    if (typeof v === 'bigint') return u.prim('long');
    if (Array.isArray(v)) return u.make('[]', [(v as unknown as { [ELEMENT]?: RT })[ELEMENT] ?? u.prim('object')]);
    if (v instanceof NetEnum) return u.byName(v.type) ?? u.make(v.type, [], { value: true });
    if (typeof v === 'function') return ((v as MadeDelegate).$d?.type as RT | undefined) ?? u.make('Delegate');
    if (v instanceof Net) return u.byName(v.$n) ?? u.make(v.$n);
    return u.prim('object');
  }

  isInstance(v: V, t: RT): boolean {
    const { u } = this;
    if (v === null || v === undefined) return false;
    if (t.n === 'object') return true;
    if (t.n === '?') return this.isInstance(v, t.a[0] as RT);
    if (v instanceof IlObject) {
      if (u.isA(v.$l, t)) return true;
      if (t.il) return false;
      if (v.$l.type.isValue && t.n === 'ValueType') return true;
      if (v.$h !== null && v.$h !== undefined && this.isInstance(v.$h, t)) return true;
      const { root } = v.$l;
      return root !== null && (root === t || this.isRoot(root.n, t.n));
    }
    if (v instanceof Boxed) return v.t === t || (VALUE_INTERFACES.has(t.n) && !t.il);
    if (typeof v === 'number') return t.n === 'double' || VALUE_INTERFACES.has(t.n);
    if (typeof v === 'boolean') return t.n === 'bool' || VALUE_INTERFACES.has(t.n);
    if (typeof v === 'string') return t.n === 'string' || t.n === 'IComparable' || t.n === 'IEnumerable' || t.n === 'IConvertible' || t.n === 'IEquatable' || t.n === 'ICloneable';
    if (v instanceof NetEnum) return v.type === t.n || t.n === 'Enum' || VALUE_INTERFACES.has(t.n);
    if (Array.isArray(v)) {
      if (t.n !== '[]') return ['Array', 'IList', 'ICollection', 'IEnumerable', 'IReadOnlyList', 'IReadOnlyCollection', 'ICloneable'].includes(t.n);
      const of = t.a[0] as RT;
      const has = (v as unknown as { [ELEMENT]?: RT })[ELEMENT];
      if (has) return has === of || (!has.value && !of.value && (of.n === 'object' || !of.il || !has.il || u.isA(u.layout(has), of)));
      const first = v.find((x) => x !== null && x !== undefined);
      if (first === undefined) return true;
      if (typeof first === 'number') return u.kind(of) !== 'o' && u.kind(of) !== 'v';
      return this.isInstance(first, of);
    }
    if (typeof v === 'function') {
      const own = (v as MadeDelegate).$d?.type as RT | undefined;
      return own ? own === t || t.n === 'Delegate' || t.n === 'MulticastDelegate' : this.isDelegate(t);
    }
    if (t.il) return false;
    if (v instanceof NetException) return isKind(v.kind, t.n);
    if (t.n === 'IDisposable') return typeof (v as { Dispose?: unknown }).Dispose === 'function';
    if (t.n === 'IEnumerable') return canEach(v);
    if (t.n === 'ValueType') return v instanceof Net && v.$v;
    const h = u.host(t.n);
    if (h) return (h.strict ?? h.is)(v);
    return v instanceof Net && v.$n === t.n;
  }
  /** How far a thing of the app's is from what a parameter takes: nought as it is, more the more it has to be turned, and without end when it does not fit. */
  far(x: unknown, t: RT): number {
    const NEVER = Number.POSITIVE_INFINITY;
    const v = x instanceof Boxed ? x.host : x;
    if (v === null || v === undefined) return t.value && t.n !== '?' ? NEVER : t.n === 'object' ? 1 : 0;
    if (t.n === 'object') return 6;
    if (t.n === '?') return this.far(x, t.a[0] as RT) + 0.25;
    const { u } = this;
    if (typeof v === 'number') {
      const kind = x instanceof Boxed ? x.t.n : Number.isInteger(v) ? 'int' : 'double';
      if (kind === t.n) return 0;
      const [a, b] = [NUMBERS.indexOf(kind), NUMBERS.indexOf(t.n)];
      return a < 0 || b < 0 || a > b ? NEVER : (b - a) / 10;
    }
    if (typeof v === 'string') return t.n === 'string' ? 0 : t.n === 'char' && v.length === 1 ? 0.1 : t.n === 'Guid' ? 1 : this.isInstance(v, t) ? 2 : NEVER;
    if (v instanceof IlObject) {
      let n = 0;
      for (let l: Layout | null = v.$l; l; l = l.base, n += 0.1) if (l.t === t) return n;
    }
    const inner = v instanceof NetEnum && u.isEnum(t) ? v.type === t.n : this.isInstance(v, t);
    return inner ? 1 : NEVER;
  }
  /** The type of a thing of the app's. */
  kindOf(x: unknown): RT {
    if (x instanceof Boxed) return x.t;
    return typeof x === 'number' ? this.u.prim(Number.isInteger(x) ? 'int' : 'double') : this.typeOf(x as V);
  }
  private isRoot(root: string, of: string): boolean {
    return this.roots[root]?.includes(of) ?? false;
  }
  /** What stands for an answer that nobody will look at: nought, nothing, or another thing that does nothing. */
  private hollow(t: RT): unknown {
    if (t.n === 'void') return undefined;
    if (t.value) return this.u.hostZero(t)();
    if (t.n === '[]') return [];
    return isHollow(t.full) ? new Hollow(t.n) : null;
  }
  cast(v: V, t: RT): V {
    if (v === null || v === undefined) return null;
    if (this.isInstance(v, t) || this.u.host(t.n)?.is(v)) return v;
    // What the app does not know is let through: it shows when something is asked of it.
    if (!t.il && !this.u.host(t.n) && !(v instanceof IlObject) && t.n !== '[]' && t.n !== 'string') return v;
    const made = this.u.host(t.n)?.from?.(v);
    if (made !== undefined && made !== null) return made;
    return this.wrong(v, t);
  }
  as(v: V, _t: RT): V {
    return v;
  }

  /** Remembers what an array's elements are. */
  typed(list: unknown[], t: RT): unknown[] {
    (list as unknown as { [ELEMENT]?: RT })[ELEMENT] = t;
    return list;
  }
  elementOf(list: readonly unknown[]): RT | undefined {
    return (list as unknown as { [ELEMENT]?: RT })[ELEMENT];
  }
  /** What a place in an array holds before anything is put there. */
  zeroOf(list: readonly unknown[]): () => unknown {
    const t = this.elementOf(list);
    if (t) return this.u.hostZero(t);
    const x = list.find((v) => v !== null && v !== undefined);
    return () => (typeof x === 'number' ? 0 : typeof x === 'boolean' ? false : null);
  }
  /** Another array with the same in it. */
  alike(a: unknown): unknown {
    if (!Array.isArray(a)) return (a as { Clone(): unknown }).Clone();
    const t = this.elementOf(a);
    const b = a.map(val);
    return t ? this.typed(b, t) : b;
  }
  /** Whether a type of the app's stands for another as well. */
  standsFor(a: string, b: string): boolean {
    return isKind(a, b) || this.isRoot(a, b);
  }
  typeValue(t: RT): NetTypeName {
    return new NetTypeName(t);
  }
  /** Fills an array from numbers written into the plugin's file. */
  fillArray(list: unknown[], handle: V, of: RT): void {
    const f = handle as FieldInfo;
    const p = f.type.asm.pe;
    let rva = 0;
    for (let i = 1; i <= p.rows(T.FieldRVA); i++) if (p.cell(T.FieldRVA, i, 1) === f.row) rva = p.cell(T.FieldRVA, i, 0);
    const size = ELEMENT_SIZE[of.n] ?? 4;
    const b = p.data(rva, size * list.length);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const out = this.outer(of);
    for (let i = 0; i < list.length; i++) {
      const at = i * size;
      let x: V;
      switch (of.n) {
        case 'double':
          x = v.getFloat64(at, true);
          break;
        case 'float':
          x = v.getFloat32(at, true);
          break;
        case 'long':
        case 'ulong':
          x = v.getBigInt64(at, true);
          break;
        case 'byte':
        case 'bool':
          x = v.getUint8(at);
          break;
        case 'sbyte':
          x = v.getInt8(at);
          break;
        case 'short':
          x = v.getInt16(at, true);
          break;
        case 'ushort':
        case 'char':
          x = v.getUint16(at, true);
          break;
        default:
          x = v.getInt32(at, true);
      }
      list[i] = out ? out(x) : x;
    }
  }

  /* ------------------------------------------------------- delegates -- */

  isDelegate(t: RT): boolean {
    return t.il ? t.il.isDelegate : !t.value && isDelegateName(t.n);
  }
  methodValue(t: Target): Method {
    return new Method(t.m, t.on, t.own, t.m ? null : this.resolve(t), t.params, t.returns, t.isStatic, t.name);
  }
  delegate(target: V, method: Method, type: RT): MadeDelegate {
    const { vm } = this;
    const { m } = method;
    let f: MadeDelegate;
    if (m) {
      const on = method.on as NonNullable<Method['on']>;
      const into = method.params.map((p) => this.inner(p));
      const back = this.outer(method.returns);
      const plain = method.returns.n === 'void';
      f = (...args) => {
        const code = vm.code(m, on.t.a, method.own);
        const list = new Array<V>(code.count);
        const own = into.length;
        const first = code.count - own;
        if (first === 1) list[0] = target;
        // (A static method may have been given its first argument beforehand.)
        const given = args.length < own && first === 0 && target !== null ? [target, ...args] : args;
        for (let i = 0; i < own; i++) {
          const c = into[i];
          const x = given[i];
          list[first + i] = c ? c(x) : (x ?? null);
        }
        const v = vm.callNow(code, list);
        return plain ? undefined : back ? back(v) : v;
      };
      f.$d = { method, target, type };
    } else {
      const h = method.host as HostFn;
      f = (...args) => (method.isStatic ? h(...args.slice(0, method.params.length)) : h(target, ...args.slice(0, method.params.length)));
      f.$d = { method, target, type };
    }
    return f;
  }

  /** What plugins want to be told of, by the type and the event: 'RhinoApp.Idle'. */
  readonly events = new Map<string, unknown[]>();

  /* ---------------------------------------------- what a call stands for -- */

  /** A function of the app's for what a call names, on things of the app's (with the object first); null when there is none. */
  find(t: Target): HostFn | null {
    const { u } = this;
    const { owner, name } = t;
    const special =
      this.specials[`${owner.n}.${name}/${t.params.length}`] ??
      this.specials[`${owner.n}.${name}`] ??
      (name === 'GetEnumerator' ? this.specials['*.GetEnumerator'] : undefined) ??
      (owner.n === 'object' || owner.n === 'ValueType' || owner.n === 'Enum' ? this.specials[`object.${name}`] : undefined);
    if (special) return special(t, this);
    const h = u.host(owner.n);
    if (name.startsWith('op_')) return this.operator(t);
    const soft = isHollow(owner.full);
    const get = name.startsWith('get_') ? name.slice(4) : null;
    const set = name.startsWith('set_') ? name.slice(4) : null;
    if (t.isStatic) {
      const own = h?.own ?? {};
      const nothing = soft ? () => this.hollow(t.returns) : null;
      const event = h && /^(add|remove)_(.+)/.exec(name);
      if (event && !Object.hasOwn(own, name)) {
        // Something of Rhino's a plugin wants to be told of: it is put down, and told where the app has it to tell.
        const key = `${owner.n}.${event[2]}`;
        return (f) => void this.events.set(key, event[1] === 'add' ? [...(this.events.get(key) ?? []), f] : (this.events.get(key) ?? []).filter((x) => !sameDelegate(x, f)));
      }
      if (get !== null && Object.hasOwn(own, get)) return () => own[get];
      if (set !== null)
        return Object.hasOwn(own, set)
          ? (v) => {
              (own as Record<string, unknown>)[set] = v;
            }
          : nothing;
      const f = Object.hasOwn(own, name) ? own[name] : undefined;
      return typeof f === 'function' ? (f as HostFn) : nothing;
    }
    if (h === undefined && !soft && !u.interfaces.has(owner.n) && owner.n !== 'object' && owner.n !== 'ValueType') return null;
    const missing = (o: unknown): unknown => {
      if (soft || o instanceof Hollow) return this.hollow(t.returns);
      u.missing.add(`${owner.full}.${name}`);
      return fail('MissingMethodException', `The plugin asks ${this.nameOf(o)} for "${get ?? set ?? name}", which this app has not.`);
    };
    if (get === 'Item' || name === 'get_Chars') return (o, ...ix) => getAt(o, ix);
    if (set === 'Item') return (o, ...ix) => setAt(o, ix.slice(0, -1), ix[ix.length - 1]);
    if ((get !== null && t.params.length > 0) || (set !== null && t.params.length > 1)) {
      // A property found by a number or a name.
      const k = (get ?? set) as string;
      return (o, ...ix) => {
        const own = o as Record<string, unknown>;
        const f = own[name] ?? own[k];
        if (typeof f === 'function') return (f as HostFn).apply(o, ix);
        const x = member(o, k);
        if (x === undefined) return missing(o);
        return get !== null ? getAt(x, ix) : setAt(x, ix.slice(0, -1), ix[ix.length - 1]);
      };
    }
    if (get !== null) {
      return (o) => {
        if (o instanceof Hollow) {
          if (!o.$bag.has(get)) o.$bag.set(get, this.hollow(t.returns));
          return o.$bag.get(get);
        }
        if (o instanceof Net) {
          const x = (o as unknown as Record<string, unknown>)[get];
          if (x !== undefined && typeof x !== 'function') return x;
        }
        const x = member(o, get);
        return x === undefined ? missing(o) : typeof x === 'function' && !(x as MadeDelegate).$d ? (x as HostFn)() : x;
      };
    }
    if (set !== null) return (o, v) => (o instanceof Hollow ? void o.$bag.set(set, v) : setMember(o, set, v) ? undefined : missing(o));
    // Things to be told when something happens: kept by name, and told when it does.
    if (/^(add|remove)_/.test(name)) {
      const event = name.replace(/^(add|remove)_/, '');
      const adds = name.startsWith('add_');
      return (o, f) => {
        const e = o as { $events?: Map<string, unknown[]> };
        e.$events ??= new Map();
        const list = e.$events.get(event) ?? [];
        e.$events.set(event, adds ? [...list, f] : list.filter((x) => !sameDelegate(x, f)));
      };
    }
    return (o, ...args) => {
      if (o instanceof Net) {
        const f = (o as unknown as Record<string, unknown>)[name];
        if (typeof f === 'function') return (f as HostFn).apply(o, args);
      }
      const f = member(o, name);
      return typeof f === 'function' ? (f as HostFn)(...args) : missing(o);
    };
  }
  /** Whether a type's own member (a static one, or the way one is made) is there. */
  has(t: Target): 'special' | 'yes' | null {
    const { owner, name } = t;
    const s = this.specials;
    if (s[`${owner.n}.${name}/${t.params.length}`] ?? s[`${owner.n}.${name}`]) return 'special';
    const h = this.u.host(owner.n);
    if (name === '.ctor') return h?.make ? 'yes' : null;
    if (!t.isStatic) return h ? 'yes' : null;
    const own = h?.own ?? {};
    return name.startsWith('op_') || Object.hasOwn(own, name.replace(/^[gs]et_/, '')) || Object.hasOwn(own, name) ? 'yes' : null;
  }
  /** What to say of something that is not there: a library that was not brought along, or a part of Rhino or .NET the app has not. */
  private lack(what: string, of: string): string {
    const file = this.u.from.get(of);
    const plain = what.replace(/`\d+/g, '');
    return file && !/^(mscorlib|netstandard|System|Microsoft|Rhino|Grasshopper|GH_|Eto|Windows|Presentation)/.test(file)
      ? `The plugin needs the file ${file}.dll, which was not loaded with it (for ${plain}).`
      : `The plugin uses ${plain}, which this app has not.`;
  }
  /** The same, but one that says what is missing when there is none. */
  resolve(t: Target): HostFn {
    const f = this.find(t);
    if (f) return f;
    const what = `${t.owner.full}.${t.name}`;
    this.u.missing.add(what);
    const why = this.lack(what, t.owner.full);
    return () => fail('MissingMethodException', why);
  }
  private operator(t: Target): HostFn | null {
    const { name, owner } = t;
    if (name === 'op_Equality') return (a, b) => equal(a, b);
    if (name === 'op_Inequality') return (a, b) => !equal(a, b);
    if (name === 'op_Implicit' || name === 'op_Explicit') {
      const to = t.returns;
      const from = t.params[0] as RT;
      const there = this.u.host(to.n);
      return (v) => {
        if (v === null || v === undefined || to === from) return v;
        if (to.n !== '[]' && there?.is(v) && this.u.kind(to) === 'v' && v instanceof Net && v.$n === to.n) return v;
        const made = there?.from?.(v);
        if (made !== undefined && made !== null) return made;
        if (there?.make && there.zero && v instanceof Net) {
          try {
            return there.make([v], to.a);
          } catch {
            // Left as it is.
          }
        }
        return v;
      };
    }
    const op = OPERATORS[name];
    if (name === 'op_UnaryNegation') return (a) => (typeof a === 'number' ? -a : a instanceof Net ? a.$op('neg', a, undefined) : fail('InvalidOperationException', `There is no minus of ${text(a)}.`));
    if (name === 'op_UnaryPlus') return (a) => a;
    if (name === 'op_Increment') return (a) => (a as number) + 1;
    if (name === 'op_Decrement') return (a) => (a as number) - 1;
    if (!op) return null;
    return (a, b) => {
      if (typeof a === 'number' && typeof b === 'number') return reckon(op, a, b);
      const x = a instanceof Net ? a.$op(op, a, b) : undefined;
      const y = x === undefined && b instanceof Net ? b.$op(op, a, b) : x;
      if (y !== undefined) return y;
      if (op === '<' || op === '>' || op === '<=' || op === '>=') {
        const c = compare(a, b);
        return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0;
      }
      return fail('InvalidOperationException', `${owner.n} has no ${op} for ${text(a)} and ${text(b)}.`);
    };
  }

  /** What a call of the app's does, on values as code has them: handed over, asked, and the answer handed back. */
  method(t: Target, virtual: boolean): (args: V[]) => V {
    const f = this.mild(t, this.resolve(t));
    const keeps = this.keeps(t);
    const out = t.params.map((p) => (p.n === '&' ? null : this.given(p, keeps)));
    const refs = t.params.map((p, i) => (p.n === '&' ? i : -1)).filter((i) => i >= 0);
    const into = t.returns.n === 'void' ? null : this.inner(t.returns);
    const nothing = t.returns.n === 'void';
    const self = t.isStatic ? null : this.selfOf(t, virtual);
    const first = t.isStatic ? 0 : 1;
    const spread = SPREAD.has(t.name) && t.params.at(-1)?.n === '[]' && (t.params.at(-1)?.dims ?? 1) === 1;
    const refInto = refs.map((i) => this.inner((t.params[i] as RT).a[0] as RT));
    const refOut = refs.map((i) => this.outer((t.params[i] as RT).a[0] as RT));
    return (args) => {
      const n = args.length;
      const list = new Array<unknown>(n);
      if (self) {
        const o = self(args[0]);
        if (o === DEFAULT) return into ? into(this.plain(t.name, args[0] as IlObject, args[1])) : this.plain(t.name, args[0] as IlObject, args[1]);
        list[0] = o;
      }
      for (let i = first; i < n; i++) {
        const c = out[i - first];
        list[i] = c ? c(args[i]) : args[i];
      }
      if (!refs.length) {
        const x = spread && Array.isArray(list[n - 1]) ? f(...list.slice(0, -1), ...(list[n - 1] as unknown[])) : f(...list);
        return nothing ? null : into ? into(x) : (x ?? null);
      }
      // What is handed over to be changed goes in a cell, and is put back where it stands.
      const cells = refs.map((i, k) => {
        const at = args[i + first];
        const v = at instanceof Ref ? at.get() : at;
        const c = refOut[k];
        const cell = { v: c ? c(v) : v };
        list[i + first] = cell;
        return { at, was: cell.v, cell, c: refInto[k] as Convert };
      });
      const x = f(...list);
      for (const [k, { at, was, cell, c }] of cells.entries()) {
        if (cell.v === was) {
          // What was not found is nothing, and not what stood there before.
          if (x !== false || !t.name.startsWith('Try')) continue;
          cell.v = this.u.hostZero((t.params[refs[k] as number] as RT).a[0] as RT)();
        }
        const v = c ? c(cell.v) : (cell.v ?? null);
        if (at instanceof Ref) at.set(v);
        else assign(at, v);
      }
      return nothing ? null : into ? into(x) : (x ?? null);
    };
  }
  /** Rhino gives nothing where a shape cannot be made, and says no more; plugins look for that. */
  private mild(t: Target, f: HostFn): HostFn {
    if (t.returns.value || t.returns.n === 'void' || !t.owner.full.startsWith('Rhino.Geometry')) return f;
    return (...a) => {
      try {
        return f(...a);
      } catch (e) {
        if (e instanceof NetThrow && e.ex.kind === 'Exception') {
          return null;
        }
        throw e;
      }
    };
  }
  /** Whether what is handed over as an object stays one that knows its type. */
  private keeps(t: Target): boolean {
    return (
      t.owner.a.length > 0 ||
      t.own.length > 0 ||
      KEEPERS.has(t.owner.n) ||
      t.owner.n === 'object' ||
      t.owner.n === 'string' ||
      t.owner.n === 'StringBuilder' ||
      t.owner.n === 'Console' ||
      t.owner.n === 'RhinoApp'
    );
  }
  /** How an argument is handed to the app: an object that is only a number goes as the number, except into lists. */
  private given(p: RT, keeps: boolean): Convert {
    const c = this.outer(p);
    if (c || p.value || keeps) return c;
    if (p.n === 'string' || p.n === '[]') return null;
    return (v) => (v instanceof Boxed ? v.host : v);
  }
  private selfOf(t: Target, virtual: boolean): (v: V) => unknown {
    const { owner } = t;
    if (owner.value) {
      const c = this.outer(owner);
      return (v) => {
        const x = v instanceof Ref ? v.get() : v;
        return c && !(x instanceof Net) && typeof x !== 'boolean' && typeof x !== 'string' ? c(x) : x;
      };
    }
    return (v) => {
      if (!(v instanceof IlObject)) return v;
      const ofAll = t.name === 'ToString' || t.name === 'Equals' || t.name === 'GetHashCode' || t.name === 'GetType';
      if (ofAll && t.name !== 'GetType' && !virtual) return DEFAULT;
      if (v.$h !== null && v.$h !== undefined && !ofAll) return v.$h;
      return v;
    };
  }
  /** What every object can do where its own type says nothing else. */
  private plain(name: string, o: IlObject, other: V): unknown {
    if (name === 'ToString') return o.$h instanceof Net ? o.$h.ToString() : o.$l.t.full.replace('+', '.');
    if (name === 'Equals') return o === other || (o.$v && other instanceof IlObject && o.$l === other.$l && o.$f.every((x, i) => equal(x, other.$f[i])));
    return o.$v ? o.$f.reduce((h: number, x) => (Math.imul(h, 31) + hashOf(text(x))) | 0, 17) : this.vm.numberOf(o);
  }

  /** The same for the simplest calls (up to three things, none to be changed), without a list being made for them. */
  fast(t: Target): { call: HostFn; into: Convert; outOf: readonly Convert[] } | null {
    if (t.params.some((p) => p.n === '&') || SPREAD.has(t.name)) return null;
    const found = this.find(t);
    if (!found) return null;
    const f = this.mild(t, found);
    const keeps = this.keeps(t);
    const out = t.params.map((p) => this.given(p, keeps));
    if (!t.isStatic) {
      if (!t.owner.value && t.owner.n !== 'string') return null;
      out.unshift(this.u.isInPlace(t.owner) || t.owner.n === 'string' ? null : this.selfOf(t, false));
    }
    if (t.returns.n === 'void') return { call: f, into: () => null, outOf: out };
    return { call: f, into: this.inner(t.returns), outOf: out };
  }

  /** What makes a thing of the app's: called with what the plugin gives it, and with the object that is made from it, if one is. */
  maker(t: Target): (args: V[], of?: IlObject) => V {
    const { owner } = t;
    if (owner.n === '?') return (args) => args[0] ?? null;
    const special = this.specials[`${owner.n}..ctor/${t.params.length}`] ?? this.specials[`${owner.n}..ctor`];
    const h = this.u.host(owner.n);
    const keeps = owner.a.length > 0 || KEEPERS.has(owner.n);
    const out = t.params.map((p) => this.given(p, keeps));
    const f = special?.(t, this);
    if (!f && !h?.make) {
      if (isHollow(owner.full)) return () => new Hollow(owner.n);
      this.u.missing.add(`${owner.full}..ctor`);
      const why = this.lack(owner.full, owner.full);
      return () => fail('MissingMethodException', why);
    }
    return (args, of) => {
      const list = args.map((v, i) => {
        const c = out[i];
        return c ? c(v) : v;
      });
      const made = f ? f(...list, ...(of ? [of] : [])) : h?.make?.(list, owner.a);
      if (of && made instanceof Net) (made as { $of?: IlObject }).$of = of;
      return made ?? null;
    };
  }

  field(owner: RT, name: string, t: RT): { get: (o: V) => V; set: (o: V, v: V) => void; raw: (o: V) => V } {
    const into = this.inner(t);
    const out = this.outer(t);
    const self = (o: V): unknown => {
      const v = o instanceof Ref ? o.get() : o;
      return v instanceof IlObject && v.$h !== null ? v.$h : v;
    };
    const read = (o: V): unknown => {
      const v = self(o);
      const x = v instanceof Tuple ? v.$a[v.$which(name)] : v instanceof Net && name in v ? (v as unknown as Record<string, unknown>)[name] : member(v, name);
      if (x === undefined) {
        if (v instanceof Hollow || isHollow(owner.full)) return this.hollow(t);
        this.u.missing.add(`${owner.full}.${name}`);
        return fail('MissingFieldException', `${owner.n} has no "${name}" here.`);
      }
      return x;
    };
    return {
      get: (o) => (into ? into(read(o)) : read(o)),
      raw: read,
      set: (o, v) => {
        const on = self(o);
        const x = out ? out(v) : v;
        if (on instanceof Net && !/^[A-Z]/.test(name) && name in on) (on as unknown as Record<string, unknown>)[name] = x;
        else if (!setMember(on, name, x) && !isHollow(owner.full)) fail('MissingFieldException', `"${name}" of ${owner.n} cannot be set here.`);
      },
    };
  }
  staticField(owner: RT, name: string, t: RT): () => V {
    const own = this.u.host(owner.n)?.own;
    const special = this.specials[`${owner.n}.${name}`];
    if (special) {
      const f = special({ owner, name, m: null, on: null, own: [], params: [], returns: t, isStatic: true }, this);
      return () => this.into(t, f());
    }
    if (!own || !Object.hasOwn(own, name)) {
      if (isHollow(owner.full)) return () => this.into(t, this.hollow(t));
      this.u.missing.add(`${owner.full}.${name}`);
      return () => fail('MissingFieldException', `The plugin uses ${owner.full}.${name}, which this app has not.`);
    }
    return () => this.into(t, own[name]);
  }
}
const DEFAULT = Symbol('default');
const ELEMENT_SIZE: Readonly<Record<string, number>> = { bool: 1, byte: 1, sbyte: 1, char: 2, short: 2, ushort: 2, int: 4, uint: 4, float: 4, long: 8, ulong: 8, double: 8 };

const reckon = (op: string, a: number, b: number): unknown => {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b === 0 ? fail('DivideByZeroException', 'Attempted to divide by zero.') : a / b;
    case '%':
      return a % b;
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
    default:
      return a ^ b;
  }
};
/** Two delegates of one method on one object are the same. */
export const sameDelegate = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  const [p, q] = [(a as MadeDelegate | null)?.$d, (b as MadeDelegate | null)?.$d];
  return Boolean(p && q && p.method.m === q.method.m && p.target === q.target && (p.method.m !== null || p.method.name === q.method.name));
};
