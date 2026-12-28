/**
 * What scripts written in C# and Visual Basic find ready made: text, numbers, lists,
 * dictionaries, the queries on them, and the rest of System that graphs' scripts use.  Members
 * have their .NET names; a script can reach nothing that is not named so here.
 */
import { DOUBLE, NetError, type NetType, OBJECT, T } from './ast';

/** An error a script can catch. */
export class NetThrow extends Error {
  constructor(
    readonly ex: NetException,
    readonly line = 0,
  ) {
    super(ex.Message);
    this.name = 'NetThrow';
  }
}
/** The base of everything of ours a script can hold. */
export abstract class Net {
  /** The name of its type. */
  abstract readonly $n: string;
  /** Handed over by value: a copy is made wherever it is put. */
  get $v(): boolean {
    return false;
  }
  $copy(): Net {
    return this;
  }
  $eq(other: unknown): boolean {
    return this === other;
  }
  /** What an operator makes of it and another value; undefined when it has none of that kind. */
  $op(_op: string, _a: unknown, _b: unknown): unknown {
    return undefined;
  }
  ToString(..._args: unknown[]): string {
    return this.$n;
  }
  Equals(other: unknown): boolean {
    return equal(this, other);
  }
  GetHashCode(): number {
    return hashOf(this.ToString());
  }
  GetType(): NetTypeName {
    return new NetTypeName(T(this.$n));
  }
}
export class NetException extends Net {
  readonly kind: string;
  Message: string;
  InnerException: NetException | null;
  StackTrace = '';
  Data: unknown = null;
  constructor(kind: string, message?: unknown, inner?: unknown) {
    super();
    this.kind = kind;
    this.Message = message === undefined || message === null ? `Exception of type '${kind}' was thrown.` : text(message);
    this.InnerException = inner instanceof NetException ? inner : null;
  }
  get $n(): string {
    return this.kind;
  }
  override ToString(): string {
    return `${this.kind}: ${this.Message}`;
  }
}
export const fail = (kind: string, message: string): never => {
  throw new NetThrow(new NetException(kind, message));
};
const nothing = (what: string): never => fail('NullReferenceException', `${what} is null.`);

/** The name of a type as a value: typeof(int), x.GetType(). */
export class NetTypeName extends Net {
  readonly $n = 'Type';
  constructor(readonly t: NetType) {
    super();
  }
  get Name(): string {
    return NAMES[this.t.n] ?? (this.t.n === '[]' ? `${new NetTypeName(this.t.a[0] as NetType).Name}[]` : this.t.n);
  }
  get FullName(): string {
    return this.Name;
  }
  override $eq(o: unknown): boolean {
    return o instanceof NetTypeName && o.Name === this.Name;
  }
  override ToString(): string {
    return this.Name;
  }
}
const NAMES: Readonly<Record<string, string>> = {
  int: 'Int32',
  long: 'Int64',
  short: 'Int16',
  byte: 'Byte',
  sbyte: 'SByte',
  uint: 'UInt32',
  ulong: 'UInt64',
  ushort: 'UInt16',
  double: 'Double',
  float: 'Single',
  decimal: 'Decimal',
  bool: 'Boolean',
  string: 'String',
  char: 'Char',
  object: 'Object',
  void: 'Void',
};

/** A member of an enumeration. */
export class NetEnum extends Net {
  constructor(
    readonly type: string,
    readonly name: string,
    readonly value: number,
  ) {
    super();
  }
  get $n(): string {
    return this.type;
  }
  override $eq(o: unknown): boolean {
    return o instanceof NetEnum ? o.type === this.type && o.value === this.value : o === this.value;
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    const [x, y] = [a, b].map((v) => (v instanceof NetEnum ? v.value : Number(v))) as [number, number];
    const both = (n: number) => new NetEnum(this.type, String(n), n);
    if (op === '|') return both(x | y);
    if (op === '&') return both(x & y);
    if (op === '^') return both(x ^ y);
    if (op === '<') return x < y;
    if (op === '>') return x > y;
    if (op === '<=') return x <= y;
    if (op === '>=') return x >= y;
    if (op === '+') return both(x + y);
    if (op === '-') return a instanceof NetEnum && b instanceof NetEnum ? x - y : both(x - y);
    return undefined;
  }
  HasFlag(o: unknown): boolean {
    const v = o instanceof NetEnum ? o.value : Number(o);
    return (this.value & v) === v;
  }
  CompareTo(o: unknown): number {
    return this.value - (o instanceof NetEnum ? o.value : Number(o));
  }
  override ToString(): string {
    return this.name;
  }
  override GetHashCode(): number {
    return this.value;
  }
}

/* ----------------------------------------------------------- values as text -- */

/** A number as .NET writes it: shortest that reads back the same, with E beyond fifteen digits. */
export function numberText(x: number): string {
  if (Number.isNaN(x)) return 'NaN';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '-∞';
  if (Object.is(x, -0)) return '-0';
  const a = Math.abs(x);
  if (a !== 0 && (a < 1e-4 || a >= 1e15)) {
    const [m, e] = x.toExponential().split('e') as [string, string];
    const n = Number(e);
    return `${m}E${n < 0 ? '-' : '+'}${String(Math.abs(n)).padStart(2, '0')}`;
  }
  return String(x);
}
export function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return numberText(v);
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'function') return 'System.Func';
  if (Array.isArray(v)) return 'System.Object[]';
  if (v instanceof Net) return v.ToString();
  if (typeof v === 'object' && '$c' in v) return objectText(v);
  return String(v);
}
/** Set by the compiler: how an object of a type the script defines is written. */
let objectText: (v: unknown) => string = () => 'object';
export function useObjectText(f: (v: unknown) => string): void {
  objectText = f;
}

/** A number in one of .NET's formats: F2, N0, 0.00, #,##0.0, E3, P1, D4, X. */
export function formatNumber(x: number, format: string): string {
  const f = format.trim();
  if (!f) return numberText(x);
  if (!Number.isFinite(x)) return numberText(x);
  const std = /^([a-zA-Z])(\d*)$/.exec(f);
  const grouped = (s: string) => {
    const [a, b] = s.split('.') as [string, string | undefined];
    return `${a.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${b === undefined ? '' : `.${b}`}`;
  };
  if (std) {
    const n = std[2] === '' ? null : Number(std[2]);
    switch ((std[1] as string).toUpperCase()) {
      case 'F':
        return fixed(x, n ?? 2);
      case 'N':
        return grouped(fixed(x, n ?? 2));
      case 'C':
        return `${x < 0 ? '-' : ''}¤${grouped(fixed(Math.abs(x), n ?? 2))}`;
      case 'P':
        return `${grouped(fixed(x * 100, n ?? 2))} %`;
      case 'D':
        return `${x < 0 ? '-' : ''}${String(Math.abs(Math.trunc(x))).padStart(n ?? 1, '0')}`;
      case 'X': {
        const h = (x < 0 ? x >>> 0 : Math.trunc(x)).toString(16).padStart(n ?? 1, '0');
        return std[1] === 'X' ? h.toUpperCase() : h;
      }
      case 'E': {
        const [m, e] = x.toExponential(n ?? 6).split('e') as [string, string];
        return `${m}${std[1]}${Number(e) < 0 ? '-' : '+'}${String(Math.abs(Number(e))).padStart(3, '0')}`;
      }
      case 'G':
      case 'R':
        return n ? numberText(Number(x.toPrecision(Math.min(17, n)))) : numberText(x);
    }
  }
  // A picture of the number: parts for above, below and at nought go with semicolons.
  const parts = f.split(';');
  if (parts.length > 1) {
    if (x < 0 && parts[1]) return picture(-x, parts[1]);
    if (x === 0 && parts[2]) return picture(x, parts[2]);
    return picture(x, parts[0] as string);
  }
  return picture(x, f);
}
/** Rounded half away from nought, as .NET writes numbers. */
function fixed(x: number, n: number): string {
  const s = Math.abs(x).toFixed(Math.min(20, n));
  // toFixed rounds the binary value: 2.675 is a little less than it looks, and .NET Core says so too.
  return `${x < 0 && Number(s) !== 0 ? '-' : ''}${s}`;
}
function picture(x: number, f: string): string {
  // Words in the picture stand in quotation marks or after a backslash; signs that are not digits stay as they are.
  const cells: { c: string; lit: boolean }[] = [];
  for (let i = 0; i < f.length; i++) {
    const c = f[i] as string;
    if (c === '\\') cells.push({ c: f[++i] ?? '', lit: true });
    else if (c === "'" || c === '"') {
      for (i++; i < f.length && f[i] !== c; i++) cells.push({ c: f[i] as string, lit: true });
    } else cells.push({ c, lit: !'0#.,%'.includes(c) });
  }
  const signs = cells.filter((k) => !k.lit).map((k) => k.c);
  if (!signs.some((c) => c === '0' || c === '#')) return cells.map((k) => k.c).join('');
  const percent = signs.includes('%');
  const point = signs.indexOf('.');
  const before = signs.filter((c, i) => (c === '0' || c === '#') && (point < 0 || i < point));
  const after = signs.filter((c, i) => (c === '0' || c === '#') && point >= 0 && i > point);
  const comma = signs.some((c, i) => c === ',' && (point < 0 || i < point));
  const v = percent ? x * 100 : x;
  const s = fixed(Math.abs(v), after.length);
  let [whole, part = ''] = s.split('.') as [string, string | undefined];
  const least = after.lastIndexOf('0') + 1;
  while (part.length > least && part.endsWith('0')) part = part.slice(0, -1);
  const need = before.length - before.indexOf('0');
  const zeros = before.includes('0') ? need : 0;
  if (whole === '0' && zeros === 0) whole = '';
  whole = whole.padStart(zeros, '0');
  if (comma) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const number = `${v < 0 && Number(s) !== 0 ? '-' : ''}${whole}${part ? `.${part}` : ''}`;
  const first = cells.findIndex((k) => !k.lit && k.c !== '%');
  let last = cells.length - 1;
  while (last > first && (cells[last]?.lit || cells[last]?.c === '%')) last--;
  return `${cells
    .slice(0, first)
    .map((k) => k.c)
    .join('')}${number}${cells
    .slice(last + 1)
    .map((k) => k.c)
    .join('')}`;
}
export function formatted(v: unknown, format?: string, width?: number): string {
  let s: string;
  if (format && typeof v === 'number') s = formatNumber(v, format);
  else if (format && v instanceof Net) s = v.ToString(format);
  else s = text(v);
  if (width) s = width > 0 ? s.padStart(width) : s.padEnd(-width);
  return s;
}
export const composite = (f: string, args: readonly unknown[]): string =>
  f.replace(/\{\{|\}\}|\{(\d+)(?:,\s*(-?\d+))?(?::([^}]*))?\}/g, (m, i?: string, w?: string, form?: string) => {
    if (m === '{{') return '{';
    if (m === '}}') return '}';
    if (Number(i) >= args.length) return fail('FormatException', `The text asks for value {${i}}, and only ${args.length} are given.`);
    return formatted(args[Number(i)], form, w ? Number(w) : undefined);
  });

/* ------------------------------------------------------- the same and before -- */

export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return (a ?? null) === (b ?? null);
  if (a instanceof Net) return a.$eq(b);
  if (b instanceof Net) return b.$eq(a);
  if (typeof a === 'object' && '$c' in a) return objectEqual(a, b);
  return false;
}
let objectEqual: (a: unknown, b: unknown) => boolean = (a, b) => a === b;
export function useObjectEqual(f: (a: unknown, b: unknown) => boolean): void {
  objectEqual = f;
}
export function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : Number.isNaN(a) ? (Number.isNaN(b) ? 0 : -1) : Number.isNaN(b) ? 1 : 0;
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, 'en', { sensitivity: 'variant' }) || (a < b ? -1 : a > b ? 1 : 0);
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const c = (a as { CompareTo?: unknown }).CompareTo;
  if (typeof c === 'function') return Number((c as (x: unknown) => unknown).call(a, b));
  const own = objectCompare(a, b);
  if (own !== null) return own;
  return fail('InvalidOperationException', 'Those things have no order: give a way to compare them.');
}
let objectCompare: (a: unknown, b: unknown) => number | null = () => null;
export function useObjectCompare(f: (a: unknown, b: unknown) => number | null): void {
  objectCompare = f;
}
export function hashOf(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) | 0;
  return h;
}
/** What finds a thing in a dictionary: two that are equal have the same. */
export function keyOf(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return v;
  const own = (v as { $key?: () => unknown }).$key;
  if (typeof own === 'function') return own.call(v);
  if (v instanceof NetEnum) return `$e:${v.type}:${v.value}`;
  if (v instanceof Net && v.$v) return `$v:${v.$n}:${v.ToString()}`;
  if (v instanceof NetTypeName) return `$t:${v.Name}`;
  return objectKey(v);
}
let objectKey: (v: object) => unknown = (v) => v;
export function useObjectKey(f: (v: object) => unknown): void {
  objectKey = f;
}
/** A value as it is put somewhere else: things handed over by value are copied. */
export const val = (v: unknown): unknown => (v !== null && typeof v === 'object' && (v as { $v?: boolean }).$v ? (v as { $copy: () => unknown }).$copy() : v);

/* ---------------------------------------------------------------- sequences -- */

type Fn = (...a: unknown[]) => unknown;
const fnOf = (f: unknown): Fn => (typeof f === 'function' ? (f as Fn) : fail('ArgumentException', 'A function is needed there.'));

/** The things in a list, an array, a text, a dictionary or anything else that can be gone through. */
export function each(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v instanceof Seq) return v.$a;
  if (v === null || v === undefined) return nothing('What is to be gone through') as never;
  if (typeof v === 'string') return [...v];
  if (v instanceof Net && typeof (v as { $each?: unknown }).$each === 'function') return (v as unknown as { $each: () => unknown[] }).$each();
  return fail('InvalidOperationException', `A ${text(v)} cannot be gone through: it is not a list.`);
}
export const canEach = (v: unknown): boolean => Array.isArray(v) || v instanceof Seq || typeof v === 'string' || (v instanceof Net && typeof (v as { $each?: unknown }).$each === 'function');

const count = (n: unknown): number => {
  const k = Math.trunc(Number(n));
  return Number.isFinite(k) ? k : 0;
};
const within = (i: number, size: number, what = 'Index'): number =>
  i >= 0 && i < size && Number.isInteger(i) ? i : fail('ArgumentOutOfRangeException', `${what} ${i} is out of range: there are ${size}.`);

/** Anything made of things one after another. */
export class Seq extends Net {
  constructor(public $a: unknown[]) {
    super();
  }
  get $n(): string {
    return 'IEnumerable';
  }
  $elem(): unknown[] {
    return this.$a;
  }
}

export class List extends Seq {
  override get $n(): string {
    return 'List';
  }
  get Count(): number {
    return this.$a.length;
  }
  get Capacity(): number {
    return this.$a.length;
  }
  set Capacity(_n: number) {
    // Lists here grow as they need to.
  }
  $get(i: unknown): unknown {
    return this.$a[within(Number(i), this.$a.length)];
  }
  $set(i: unknown, v: unknown): void {
    this.$a[within(Number(i), this.$a.length)] = v;
  }
  Add(v: unknown): void {
    this.$a.push(v);
  }
  AddRange(v: unknown): void {
    for (const x of [...each(v)]) this.$a.push(val(x));
  }
  Insert(i: unknown, v: unknown): void {
    this.$a.splice(within(Number(i), this.$a.length + 1), 0, v);
  }
  InsertRange(i: unknown, v: unknown): void {
    this.$a.splice(within(Number(i), this.$a.length + 1), 0, ...each(v).map(val));
  }
  Remove(v: unknown): boolean {
    const i = this.$a.findIndex((x) => equal(x, v));
    if (i >= 0) this.$a.splice(i, 1);
    return i >= 0;
  }
  RemoveAt(i: unknown): void {
    this.$a.splice(within(Number(i), this.$a.length), 1);
  }
  RemoveRange(i: unknown, n: unknown): void {
    if (Number(i) < 0 || Number(n) < 0 || Number(i) + Number(n) > this.$a.length) fail('ArgumentException', 'There are not so many things from there on.');
    this.$a.splice(Number(i), Number(n));
  }
  RemoveAll(f: unknown): number {
    const was = this.$a.length;
    this.$a = this.$a.filter((x) => !fnOf(f)(x));
    return was - this.$a.length;
  }
  Clear(): void {
    this.$a = [];
  }
  IndexOf(v: unknown, from: unknown = 0): number {
    return this.$a.findIndex((x, i) => i >= Number(from) && equal(x, v));
  }
  LastIndexOf(v: unknown): number {
    for (let i = this.$a.length - 1; i >= 0; i--) if (equal(this.$a[i], v)) return i;
    return -1;
  }
  Sort(how?: unknown): void {
    this.$a.sort(how === undefined || how === null ? compare : comparerOf(how));
  }
  Reverse(i?: unknown, n?: unknown): void {
    if (i === undefined) this.$a.reverse();
    else this.$a.splice(Number(i), Number(n), ...this.$a.slice(Number(i), Number(i) + Number(n)).reverse());
  }
  BinarySearch(v: unknown): number {
    let [lo, hi] = [0, this.$a.length - 1];
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      const c = compare(this.$a[m], v);
      if (c === 0) return m;
      if (c < 0) lo = m + 1;
      else hi = m - 1;
    }
    return ~lo;
  }
  Find(f: unknown): unknown {
    return this.$a.find((x) => fnOf(f)(x)) ?? null;
  }
  FindLast(f: unknown): unknown {
    return [...this.$a].reverse().find((x) => fnOf(f)(x)) ?? null;
  }
  FindAll(f: unknown): List {
    return new List(this.$a.filter((x) => fnOf(f)(x)));
  }
  FindIndex(f: unknown): number {
    return this.$a.findIndex((x) => fnOf(f)(x));
  }
  FindLastIndex(f: unknown): number {
    for (let i = this.$a.length - 1; i >= 0; i--) if (fnOf(f)(this.$a[i])) return i;
    return -1;
  }
  Exists(f: unknown): boolean {
    return this.$a.some((x) => fnOf(f)(x));
  }
  TrueForAll(f: unknown): boolean {
    return this.$a.every((x) => fnOf(f)(x));
  }
  ForEach(f: unknown): void {
    for (const x of [...this.$a]) fnOf(f)(x);
  }
  ConvertAll(f: unknown): List {
    return new List(this.$a.map((x) => fnOf(f)(x)));
  }
  GetRange(i: unknown, n: unknown): List {
    if (Number(i) < 0 || Number(i) + Number(n) > this.$a.length) fail('ArgumentException', 'There are not so many things from there on.');
    return new List(this.$a.slice(Number(i), Number(i) + Number(n)).map(val));
  }
  CopyTo(to: unknown, at: unknown = 0): void {
    for (const [i, x] of this.$a.entries()) (to as unknown[])[Number(at) + i] = x;
  }
  TrimExcess(): void {
    // Nothing is kept in excess.
  }
  AsReadOnly(): List {
    return this;
  }
  override ToString(): string {
    return 'System.Collections.Generic.List';
  }
}
export const comparerOf = (how: unknown): ((a: unknown, b: unknown) => number) => {
  if (typeof how === 'function') return (a, b) => Number((how as Fn)(a, b));
  if (how === null || how === undefined) return compare;
  return (a, b) => Number(ask(how, 'Compare', [a, b]));
};
/** Calls a method of whatever says how things are compared: an object of a script's or a plugin's, or one of these. */
const ask = (o: unknown, name: string, args: unknown[]): unknown => {
  const own = (o as { $call?: (name: string, ...a: unknown[]) => unknown }).$call;
  return typeof own === 'function' ? own.call(o, name, ...args) : callObject(o, name, args);
};
/** How a dictionary finds its keys when it is told how they are compared; null for the usual way. */
function finder(how: unknown): ((k: unknown) => unknown) | null {
  if (how === null || how === undefined || typeof how !== 'object' || canEach(how)) return null;
  const direct = (how as { $same?: (k: unknown) => unknown }).$same;
  if (typeof direct === 'function') return (k) => direct.call(how, k);
  const known = new Map<unknown, unknown[]>();
  return (k) => {
    const h = ask(how, 'GetHashCode', [k]);
    const list = known.get(h) ?? [];
    const hit = list.find((x) => ask(how, 'Equals', [x, k]) === true);
    if (hit !== undefined) return hit;
    list.push(k);
    known.set(h, list);
    return k;
  };
}
/** The order a sorted dictionary or set is told to keep, if it is told one. */
const orderIn = (a: unknown): ((a: unknown, b: unknown) => number) => (a !== null && typeof a === 'object' && !canEach(a) && !(a instanceof Dict) ? comparerOf(a) : compare);
/** Set by the compiler: calls a method of an object of the script's own. */
let callObject: (o: unknown, name: string, args: unknown[]) => unknown = () => fail('ArgumentException', 'That is not a way to compare things.');
export function useCallObject(f: typeof callObject): void {
  callObject = f;
}

export class Pair extends Net {
  constructor(
    readonly Key: unknown,
    readonly Value: unknown,
  ) {
    super();
  }
  get $n(): string {
    return 'KeyValuePair';
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Net {
    return this;
  }
  override $eq(o: unknown): boolean {
    return o instanceof Pair && equal(o.Key, this.Key) && equal(o.Value, this.Value);
  }
  override ToString(): string {
    return `[${text(this.Key)}, ${text(this.Value)}]`;
  }
}
export class Dict extends Net {
  protected m = new Map<unknown, [unknown, unknown]>();
  private readonly key: (k: unknown) => unknown;
  private readonly order: (a: unknown, b: unknown) => number;
  /** Kept in the order of its keys (SortedDictionary, SortedList); `how` says how keys are compared. */
  constructor(
    from?: unknown,
    private readonly sorted = false,
    how?: unknown,
  ) {
    super();
    this.key = (sorted ? null : finder(how ?? from)) ?? keyOf;
    this.order = orderIn(how ?? from);
    if (from instanceof Dict) for (const [k, v] of from.m.values()) this.$set(k, val(v));
  }
  get $n(): string {
    return this.sorted ? 'SortedDictionary' : 'Dictionary';
  }
  private entries(): [unknown, unknown][] {
    const list = [...this.m.values()];
    return this.sorted ? list.sort((a, b) => this.order(a[0], b[0])) : list;
  }
  $each(): unknown[] {
    return this.entries().map(([k, v]) => new Pair(k, v));
  }
  $get(k: unknown): unknown {
    const e = this.m.get(this.key(k));
    return e ? e[1] : fail('KeyNotFoundException', `The dictionary has no key "${text(k)}".`);
  }
  $set(k: unknown, v: unknown): void {
    if (k === null) fail('ArgumentNullException', 'A key cannot be null.');
    this.m.set(this.key(k), [k, v]);
  }
  get Count(): number {
    return this.m.size;
  }
  get Keys(): List {
    return new List(this.entries().map((e) => e[0]));
  }
  get Values(): List {
    return new List(this.entries().map((e) => e[1]));
  }
  Add(k: unknown, v: unknown): void {
    if (this.m.has(this.key(k))) fail('ArgumentException', `The dictionary has the key "${text(k)}" already.`);
    this.$set(k, v);
  }
  TryAdd(k: unknown, v: unknown): boolean {
    if (this.m.has(this.key(k))) return false;
    this.$set(k, v);
    return true;
  }
  ContainsKey(k: unknown): boolean {
    return this.m.has(this.key(k));
  }
  Contains(k: unknown): boolean {
    return this.m.has(this.key(k instanceof Pair ? k.Key : k));
  }
  ContainsValue(v: unknown): boolean {
    return [...this.m.values()].some((e) => equal(e[1], v));
  }
  TryGetValue(k: unknown, out: { v: unknown }): boolean {
    const e = this.m.get(this.key(k));
    if (e) out.v = e[1];
    return Boolean(e);
  }
  GetValueOrDefault(k: unknown, other: unknown = null): unknown {
    return this.m.get(this.key(k))?.[1] ?? other;
  }
  Remove(k: unknown, out?: { v: unknown }): boolean {
    const key = this.key(k);
    if (out) out.v = this.m.get(key)?.[1] ?? null;
    return this.m.delete(key);
  }
  Clear(): void {
    this.m.clear();
  }
}
export class SetOf extends Net {
  private m = new Map<unknown, unknown>();
  private readonly key: (k: unknown) => unknown;
  private readonly order: (a: unknown, b: unknown) => number;
  constructor(
    from?: unknown,
    private readonly sorted = false,
    how?: unknown,
  ) {
    super();
    this.key = (sorted ? null : finder(how ?? from)) ?? keyOf;
    this.order = orderIn(how ?? from);
    if (canEach(from)) for (const x of each(from)) this.Add(x);
  }
  get $n(): string {
    return this.sorted ? 'SortedSet' : 'HashSet';
  }
  $each(): unknown[] {
    const list = [...this.m.values()];
    return this.sorted ? list.sort(this.order) : list;
  }
  get Count(): number {
    return this.m.size;
  }
  RemoveWhere(f: unknown): number {
    const was = this.m.size;
    for (const [k, v] of [...this.m]) if (fnOf(f)(v)) this.m.delete(k);
    return was - this.m.size;
  }
  CopyTo(to: unknown, at: unknown = 0): void {
    for (const [i, x] of this.$each().entries()) (to as unknown[])[Number(at) + i] = x;
  }
  IsProperSubsetOf(o: unknown): boolean {
    return this.IsSubsetOf(o) && !this.IsSupersetOf(o);
  }
  IsProperSupersetOf(o: unknown): boolean {
    return this.IsSupersetOf(o) && !this.IsSubsetOf(o);
  }
  TryGetValue(v: unknown, out: { v: unknown }): boolean {
    const k = this.key(v);
    if (this.m.has(k)) out.v = this.m.get(k);
    return this.m.has(k);
  }
  get Min(): unknown {
    return this.$each()[0] ?? null;
  }
  get Max(): unknown {
    return this.$each().at(-1) ?? null;
  }
  Add(v: unknown): boolean {
    const k = this.key(v);
    if (this.m.has(k)) return false;
    this.m.set(k, v);
    return true;
  }
  Contains(v: unknown): boolean {
    return this.m.has(this.key(v));
  }
  Remove(v: unknown): boolean {
    return this.m.delete(this.key(v));
  }
  Clear(): void {
    this.m.clear();
  }
  UnionWith(o: unknown): void {
    for (const x of each(o)) this.Add(x);
  }
  IntersectWith(o: unknown): void {
    const keep = new Set(each(o).map(this.key));
    for (const k of [...this.m.keys()]) if (!keep.has(k)) this.m.delete(k);
  }
  ExceptWith(o: unknown): void {
    for (const x of [...each(o)]) this.m.delete(this.key(x));
  }
  SymmetricExceptWith(o: unknown): void {
    for (const x of new SetOf(o).$each()) if (!this.Remove(x)) this.Add(x);
  }
  IsSubsetOf(o: unknown): boolean {
    const all = new Set(each(o).map(this.key));
    return [...this.m.keys()].every((k) => all.has(k));
  }
  IsSupersetOf(o: unknown): boolean {
    return each(o).every((x) => this.m.has(this.key(x)));
  }
  Overlaps(o: unknown): boolean {
    return each(o).some((x) => this.m.has(this.key(x)));
  }
  SetEquals(o: unknown): boolean {
    return this.IsSubsetOf(o) && this.IsSupersetOf(o);
  }
}
export class Queue extends Net {
  readonly $n = 'Queue';
  /** Where the first of those that wait stands: what is taken away is let go of now and then. */
  private first = 0;
  private list: unknown[];
  constructor(list: unknown[] = []) {
    super();
    this.list = list;
  }
  $each(): unknown[] {
    return this.list.slice(this.first);
  }
  get Count(): number {
    return this.list.length - this.first;
  }
  Enqueue(v: unknown): void {
    this.list.push(v);
  }
  Dequeue(): unknown {
    if (!this.Count) fail('InvalidOperationException', 'The queue is empty.');
    const v = this.list[this.first];
    this.list[this.first++] = null;
    if (this.first > 256 && this.first * 2 > this.list.length) {
      this.list = this.list.slice(this.first);
      this.first = 0;
    }
    return v;
  }
  Peek(): unknown {
    return this.Count ? this.list[this.first] : fail('InvalidOperationException', 'The queue is empty.');
  }
  TryDequeue(out: { v: unknown }): boolean {
    if (!this.Count) return false;
    out.v = this.Dequeue();
    return true;
  }
  TryPeek(out: { v: unknown }): boolean {
    if (this.Count) out.v = this.Peek();
    return this.Count > 0;
  }
  Clear(): void {
    this.list = [];
    this.first = 0;
  }
}
export class Stack extends Net {
  readonly $n = 'Stack';
  /** The last of these is on top. */
  private list: unknown[];
  constructor(list: unknown[] = []) {
    super();
    this.list = list;
  }
  /** What was put on last comes first. */
  $each(): unknown[] {
    return [...this.list].reverse();
  }
  get Count(): number {
    return this.list.length;
  }
  Push(v: unknown): void {
    this.list.push(v);
  }
  Pop(): unknown {
    return this.list.length ? this.list.pop() : fail('InvalidOperationException', 'The stack is empty.');
  }
  Peek(): unknown {
    return this.list.length ? this.list[this.list.length - 1] : fail('InvalidOperationException', 'The stack is empty.');
  }
  TryPop(out: { v: unknown }): boolean {
    if (!this.list.length) return false;
    out.v = this.list.pop();
    return true;
  }
  TryPeek(out: { v: unknown }): boolean {
    if (this.list.length) out.v = this.Peek();
    return this.list.length > 0;
  }
  Clear(): void {
    this.list = [];
  }
}
/** An array found by two or more numbers: new double[3, 4]. */
export class Grid extends Net {
  readonly $n = 'Array';
  readonly $a: unknown[];
  constructor(
    readonly dims: readonly number[],
    zero: () => unknown,
  ) {
    super();
    this.$a = Array.from({ length: dims.reduce((a, b) => a * b, 1) }, zero);
  }
  private at(ix: readonly unknown[]): number {
    if (ix.length !== this.dims.length) fail('RankException', `That array is found by ${this.dims.length} numbers, not ${ix.length}.`);
    let k = 0;
    for (const [d, n] of this.dims.entries()) k = k * n + within(Number(ix[d]), n);
    return k;
  }
  $get(...ix: unknown[]): unknown {
    return this.$a[this.at(ix)];
  }
  $put(ix: readonly unknown[], v: unknown): void {
    this.$a[this.at(ix)] = v;
  }
  $each(): unknown[] {
    return this.$a;
  }
  get Length(): number {
    return this.$a.length;
  }
  get Rank(): number {
    return this.dims.length;
  }
  GetLength(d: unknown): number {
    return this.dims[Number(d)] ?? fail('IndexOutOfRangeException', `The array has ${this.dims.length} directions.`);
  }
  GetUpperBound(d: unknown): number {
    return this.GetLength(d) - 1;
  }
  GetLowerBound(_d: unknown): number {
    return 0;
  }
  Clone(): Grid {
    const g = new Grid(this.dims, () => null);
    for (const [i, x] of this.$a.entries()) g.$a[i] = val(x);
    return g;
  }
}
/** Several values as one: (1, "a"), Tuple.Create(1, "a"), and objects without a name for their type. */
export class Tuple extends Net {
  readonly $a: unknown[];
  readonly names: readonly (string | undefined)[];
  constructor(list: readonly unknown[], names: readonly (string | undefined)[] = []) {
    super();
    this.$a = [...list];
    this.names = names;
  }
  readonly $n = 'ValueTuple';
  override get $v(): boolean {
    return true;
  }
  override $copy(): Tuple {
    return new Tuple(this.$a.map(val), this.names);
  }
  /** Which of its values a name stands for: Item1, or a name of its own. */
  $which(name: string): number {
    const m = /^Item([1-9]\d*)$/.exec(name);
    if (m && Number(m[1]) <= this.$a.length) return Number(m[1]) - 1;
    return this.names.indexOf(name);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Tuple && o.$a.length === this.$a.length && this.$a.every((x, i) => equal(x, o.$a[i]));
  }
  CompareTo(o: unknown): number {
    for (const [i, x] of this.$a.entries()) {
      const c = compare(x, (o as Tuple).$a[i]);
      if (c) return c;
    }
    return 0;
  }
  override ToString(): string {
    return this.names.some(Boolean) ? `{ ${this.$a.map((x, i) => `${this.names[i] ?? `Item${i + 1}`} = ${text(x)}`).join(', ')} }` : `(${this.$a.map(text).join(', ')})`;
  }
}
/** A group of things that share a key (GroupBy). */
export class Group extends Seq {
  constructor(
    readonly Key: unknown,
    list: unknown[],
  ) {
    super(list);
  }
  override get $n(): string {
    return 'IGrouping';
  }
}
/** Groups found by their keys (ToLookup). */
export class Lookup extends Seq {
  override get $n(): string {
    return 'Lookup';
  }
  get Count(): number {
    return this.$a.length;
  }
  $get(k: unknown): unknown {
    return this.$a.find((g) => equal((g as Group).Key, k)) ?? new Seq([]);
  }
  Contains(k: unknown): boolean {
    return this.$a.some((g) => equal((g as Group).Key, k));
  }
}
/** Things in an order that ThenBy can refine. */
export class Ordered extends Seq {
  constructor(
    list: unknown[],
    readonly keys: readonly { f: Fn; down: boolean; how: (a: unknown, b: unknown) => number }[],
  ) {
    super(list);
  }
}
const sorted = (list: readonly unknown[], keys: Ordered['keys']): Ordered => {
  const made = list.map((x) => ({ x, k: keys.map((k) => k.f(x)) }));
  made.sort((a, b) => {
    for (const [i, k] of keys.entries()) {
      const c = k.how(a.k[i], b.k[i]);
      if (c) return k.down ? -c : c;
    }
    return 0;
  });
  return new Ordered(
    made.map((m) => m.x),
    keys,
  );
};
const distinct = (list: readonly unknown[], by: Fn = (x) => x, how?: unknown): unknown[] => {
  const had = new Set<unknown>();
  const key = finder(how) ?? keyOf;
  return list.filter((x) => {
    const k = key(by(x));
    if (had.has(k)) return false;
    had.add(k);
    return true;
  });
};
const numbers = (list: readonly unknown[], f?: unknown): number[] => (f === undefined ? list : list.map((x) => fnOf(f)(x))).map(Number);
const need = (list: readonly unknown[]): void => {
  if (!list.length) fail('InvalidOperationException', 'There is nothing in the sequence.');
};
const test = (list: readonly unknown[], f?: unknown): unknown[] => (f === undefined ? [...list] : list.filter((x) => fnOf(f)(x)));
const greatest = (list: readonly unknown[], f: unknown, way: 1 | -1): unknown => {
  const all = f === undefined ? list : list.map((x) => fnOf(f)(x));
  need(all);
  return all.reduce((a, b) => (compare(b, a) * way > 0 ? b : a));
};
/** The queries (System.Linq), for everything that can be gone through. */
export const LINQ: Readonly<Record<string, (list: unknown[], ...a: unknown[]) => unknown>> = {
  Where: (l, f) => new Seq(l.filter((x, i) => fnOf(f)(x, i))),
  Select: (l, f) => new Seq(l.map((x, i) => fnOf(f)(x, i))),
  SelectMany: (l, f, g) => new Seq(l.flatMap((x, i) => each(fnOf(f)(x, i)).map((y) => (g === undefined ? y : fnOf(g)(x, y))))),
  OrderBy: (l, f, how) => sorted(l, [{ f: fnOf(f), down: false, how: how ? comparerOf(how) : compare }]),
  OrderByDescending: (l, f, how) => sorted(l, [{ f: fnOf(f), down: true, how: how ? comparerOf(how) : compare }]),
  Order: (l) => sorted(l, [{ f: (x) => x, down: false, how: compare }]),
  OrderDescending: (l) => sorted(l, [{ f: (x) => x, down: true, how: compare }]),
  Reverse: (l) => new Seq([...l].reverse()),
  Take: (l, n) => new Seq(l.slice(0, Math.max(0, count(n)))),
  Skip: (l, n) => new Seq(l.slice(Math.max(0, count(n)))),
  TakeLast: (l, n) => new Seq(count(n) > 0 ? l.slice(-count(n)) : []),
  SkipLast: (l, n) => new Seq(count(n) > 0 ? l.slice(0, -count(n)) : l),
  TakeWhile: (l, f) => {
    const i = l.findIndex((x) => !fnOf(f)(x));
    return new Seq(i < 0 ? l : l.slice(0, i));
  },
  SkipWhile: (l, f) => {
    const i = l.findIndex((x) => !fnOf(f)(x));
    return new Seq(i < 0 ? [] : l.slice(i));
  },
  Concat: (l, o) => new Seq([...l, ...each(o)]),
  Append: (l, x) => new Seq([...l, x]),
  Prepend: (l, x) => new Seq([x, ...l]),
  Distinct: (l, how) => new Seq(distinct(l, undefined, how)),
  DistinctBy: (l, f, how) => new Seq(distinct(l, fnOf(f), how)),
  Union: (l, o) => new Seq(distinct([...l, ...each(o)])),
  Intersect: (l, o) => {
    const keep = new Set(each(o).map(keyOf));
    return new Seq(distinct(l).filter((x) => keep.has(keyOf(x))));
  },
  Except: (l, o) => {
    const drop = new Set(each(o).map(keyOf));
    return new Seq(distinct(l).filter((x) => !drop.has(keyOf(x))));
  },
  Zip: (l, o, f) => {
    const b = each(o);
    return new Seq(l.slice(0, b.length).map((x, i) => (f === undefined ? new Tuple([x, b[i]]) : fnOf(f)(x, b[i]))));
  },
  Chunk: (l, n) => new Seq(Array.from({ length: Math.ceil(l.length / Math.max(1, count(n))) }, (_, i) => l.slice(i * count(n), (i + 1) * count(n)))),
  GroupBy: (l, f, g, h) => {
    const m = new Map<unknown, Group>();
    for (const x of l) {
      const key = fnOf(f)(x);
      const k = keyOf(key);
      const into = m.get(k) ?? new Group(key, []);
      into.$a.push(g === undefined ? x : fnOf(g)(x));
      m.set(k, into);
    }
    return new Seq(h === undefined ? [...m.values()] : [...m.values()].map((k) => fnOf(h)(k.Key, k)));
  },
  Join: (l, o, f, g, h) => {
    const b = each(o).map((y) => ({ y, k: keyOf(fnOf(g)(y)) }));
    return new Seq(l.flatMap((x) => b.filter((k) => k.k === keyOf(fnOf(f)(x))).map((k) => fnOf(h)(x, k.y))));
  },
  ToList: (l) => new List(l.map(val)),
  ToArray: (l) => l.map(val),
  ToHashSet: (l, how) => new SetOf(l, false, how),
  ToDictionary: (l, f, g, how) => {
    const of = typeof g === 'function' ? g : undefined;
    const d = new Dict(undefined, false, of ? how : g);
    for (const x of l) d.Add(fnOf(f)(x), of ? (of as Fn)(x) : x);
    return d;
  },
  ToLookup: (l, f, g) => new Lookup(each((LINQ.GroupBy as (l: unknown[], ...a: unknown[]) => unknown)(l, f, ...(g === undefined ? [] : [g])))),
  GroupJoin: (l, o, f, g, h) => {
    const b = each(o).map((y) => ({ y, k: keyOf(fnOf(g)(y)) }));
    return new Seq(l.map((x) => fnOf(h)(x, new Seq(b.filter((k) => k.k === keyOf(fnOf(f)(x))).map((k) => k.y)))));
  },
  Cast: (l) => new Seq([...l]),
  OfType: (l) => new Seq(l.filter((x) => x !== null)),
  AsEnumerable: (l) => new Seq(l),
  AsParallel: (l) => new Seq(l),
  DefaultIfEmpty: (l, x = null) => new Seq(l.length ? l : [x]),
  First: (l, f) => {
    const all = test(l, f);
    need(all);
    return all[0];
  },
  FirstOrDefault: (l, f) => test(l, f)[0] ?? null,
  Last: (l, f) => {
    const all = test(l, f);
    need(all);
    return all[all.length - 1];
  },
  LastOrDefault: (l, f) => test(l, f).at(-1) ?? null,
  Single: (l, f) => {
    const all = test(l, f);
    if (all.length !== 1) fail('InvalidOperationException', `There are ${all.length} of them, not one.`);
    return all[0];
  },
  SingleOrDefault: (l, f) => {
    const all = test(l, f);
    if (all.length > 1) fail('InvalidOperationException', 'There is more than one of them.');
    return all[0] ?? null;
  },
  ElementAt: (l, i) => l[within(Number(i), l.length)],
  ElementAtOrDefault: (l, i) => l[Number(i)] ?? null,
  Count: (l, f) => test(l, f).length,
  LongCount: (l, f) => test(l, f).length,
  Any: (l, f) => (f === undefined ? l.length > 0 : l.some((x) => fnOf(f)(x))),
  All: (l, f) => l.every((x) => fnOf(f)(x)),
  Contains: (l, v) => l.some((x) => equal(x, v)),
  SequenceEqual: (l, o) => each(o).length === l.length && l.every((x, i) => equal(x, each(o)[i])),
  Sum: (l, f) => numbers(l, f).reduce((a, b) => a + b, 0),
  Average: (l, f) => {
    need(l);
    return numbers(l, f).reduce((a, b) => a + b, 0) / l.length;
  },
  Min: (l, f) => greatest(l, f, -1),
  Max: (l, f) => greatest(l, f, 1),
  MinBy: (l, f) => {
    need(l);
    return l.reduce((a, b) => (compare(fnOf(f)(b), fnOf(f)(a)) < 0 ? b : a));
  },
  MaxBy: (l, f) => {
    need(l);
    return l.reduce((a, b) => (compare(fnOf(f)(b), fnOf(f)(a)) > 0 ? b : a));
  },
  Aggregate: (l, a, f, g) => {
    if (f === undefined) {
      need(l);
      return l.slice(1).reduce((s, x) => fnOf(a)(s, x), l[0]);
    }
    const s = l.reduce((k, x) => fnOf(f)(k, x), a);
    return g === undefined ? s : fnOf(g)(s);
  },
};
export const thenBy = (o: unknown, f: unknown, down: boolean, how?: unknown): Seq =>
  o instanceof Ordered ? sorted(o.$a, [...o.keys, { f: fnOf(f), down, how: comparerOf(how) }]) : fail('InvalidOperationException', 'ThenBy follows OrderBy.');

/* --------------------------------------------------- text, numbers and arrays -- */

const chars = (a: unknown[]): string[] => a.flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x): x is string => typeof x === 'string');
const trimmed = (s: string, set: string[], front: boolean, back: boolean): string => {
  const drop = (c: string | undefined) => c !== undefined && (set.length ? set.includes(c) : /\s/.test(c));
  let [i, j] = [0, s.length];
  while (front && i < j && drop(s[i])) i++;
  while (back && j > i && drop(s[j - 1])) j--;
  return s.slice(i, j);
};
export const TEXT: Readonly<Record<string, (s: string, ...a: unknown[]) => unknown>> = {
  Substring: (s, i, n) => {
    const from = Number(i);
    const size = n === undefined ? s.length - from : Number(n);
    if (from < 0 || size < 0 || from + size > s.length) fail('ArgumentOutOfRangeException', `The text has ${s.length} letters: ${size} from ${from} on are not there.`);
    return s.slice(from, from + size);
  },
  IndexOf: (s, x, i) => s.indexOf(String(x), typeof i === 'number' ? i : 0),
  LastIndexOf: (s, x) => s.lastIndexOf(String(x)),
  IndexOfAny: (s, set) => [...s].findIndex((c) => chars([set]).includes(c)),
  Contains: (s, x) => s.includes(String(x)),
  StartsWith: (s, x) => s.startsWith(String(x)),
  EndsWith: (s, x) => s.endsWith(String(x)),
  Replace: (s, a, b) => s.replaceAll(String(a), text(b)),
  Split: (s, ...a) => {
    const tidy = a.some((x) => x instanceof NetEnum && x.type === 'StringSplitOptions' && (x.value & 1) === 1);
    const trim = a.some((x) => x instanceof NetEnum && x.type === 'StringSplitOptions' && (x.value & 2) === 2);
    const most = a.find((x): x is number => typeof x === 'number');
    const at = chars(a);
    let parts: string[] = [];
    let from = 0;
    for (let i = 0; i < s.length; ) {
      const hit = at.length ? at.filter((d) => d && s.startsWith(d, i)).sort((p, q) => q.length - p.length)[0] : /\s/.test(s[i] as string) ? (s[i] as string) : undefined;
      if (hit !== undefined && (most === undefined || parts.length < most - 1)) {
        parts.push(s.slice(from, i));
        i += hit.length;
        from = i;
      } else i++;
    }
    parts.push(s.slice(from));
    if (trim) parts = parts.map((p) => p.trim());
    return tidy ? parts.filter((p) => p !== '') : parts;
  },
  Trim: (s, ...a) => trimmed(s, chars(a), true, true),
  TrimStart: (s, ...a) => trimmed(s, chars(a), true, false),
  TrimEnd: (s, ...a) => trimmed(s, chars(a), false, true),
  ToUpper: (s) => s.toUpperCase(),
  ToLower: (s) => s.toLowerCase(),
  ToUpperInvariant: (s) => s.toUpperCase(),
  ToLowerInvariant: (s) => s.toLowerCase(),
  PadLeft: (s, n, c = ' ') => s.padStart(Number(n), String(c)),
  PadRight: (s, n, c = ' ') => s.padEnd(Number(n), String(c)),
  Insert: (s, i, x) => `${s.slice(0, Number(i))}${text(x)}${s.slice(Number(i))}`,
  Remove: (s, i, n) => s.slice(0, Number(i)) + (n === undefined ? '' : s.slice(Number(i) + Number(n))),
  ToCharArray: (s) => [...s],
  CompareTo: (s, o) => compare(s, o),
  Equals: (s, o, how) => (how instanceof NetEnum && /IgnoreCase/.test(how.name) ? s.toLowerCase() === text(o).toLowerCase() : s === o),
  ToString: (s) => s,
  GetHashCode: (s) => hashOf(s),
  GetType: () => new NetTypeName(T('string')),
  Clone: (s) => s,
  Normalize: (s) => s.normalize(),
};
export const NUMBER: Readonly<Record<string, (x: number, ...a: unknown[]) => unknown>> = {
  ToString: (x, f) => (typeof f === 'string' ? formatNumber(x, f) : numberText(x)),
  CompareTo: (x, o) => compare(x, o),
  Equals: (x, o) => x === o,
  GetHashCode: (x) => (Number.isInteger(x) ? x | 0 : hashOf(String(x))),
  GetType: (x) => new NetTypeName(Number.isInteger(x) ? T('int') : DOUBLE),
};
export const ARRAYS: Readonly<Record<string, (a: unknown[], ...x: unknown[]) => unknown>> = {
  GetLength: (a, d) => (Number(d) === 0 ? a.length : fail('IndexOutOfRangeException', 'The array has one direction only.')),
  GetUpperBound: (a) => a.length - 1,
  GetLowerBound: () => 0,
  Clone: (a) => a.map(val),
  CopyTo: (a, to, at) => {
    for (const [i, x] of a.entries()) (to as unknown[])[Number(at) + i] = val(x);
  },
  GetValue: (a, i) => a[within(Number(i), a.length)],
  SetValue: (a, v, i) => {
    a[within(Number(i), a.length)] = v;
  },
  GetType: () => new NetTypeName(T('[]', OBJECT)),
  Equals: (a, o) => a === o,
  GetHashCode: () => 0,
  ToString: () => 'System.Object[]',
};

/** A member of any value; undefined when it has none of that name. */
export function member(v: unknown, name: string): unknown {
  if (v === null || v === undefined) return nothing(`The thing ".${name}" is asked of`);
  if (name === 'HasValue') return true;
  if (typeof v === 'string') {
    if (name === 'Length') return v.length;
    if (name === 'Chars') return (i: unknown) => v[Number(i)];
    const f = Object.hasOwn(TEXT, name) ? TEXT[name] : undefined;
    if (f) return (...a: unknown[]) => f(v, ...a);
  } else if (typeof v === 'number') {
    if (name === 'Value') return v;
    const f = Object.hasOwn(NUMBER, name) ? NUMBER[name] : undefined;
    return f ? (...a: unknown[]) => f(v, ...a) : undefined;
  } else if (typeof v === 'boolean') {
    if (name === 'Value') return v;
    if (name === 'ToString') return () => text(v);
    if (name === 'Equals') return (o: unknown) => v === o;
    if (name === 'CompareTo') return (o: unknown) => compare(v, o);
    return undefined;
  } else if (typeof v === 'function') {
    if (name === 'Invoke' || name === 'DynamicInvoke') return v;
    return undefined;
  } else if (Array.isArray(v)) {
    if (name === 'Length' || name === 'LongLength' || name === 'Count') return name === 'Count' ? (f?: unknown) => (LINQ.Count as (l: unknown[], f?: unknown) => unknown)(v, f) : v.length;
    if (name === 'Rank') return 1;
    const f = Object.hasOwn(ARRAYS, name) ? ARRAYS[name] : undefined;
    if (f) return (...a: unknown[]) => f(v, ...a);
  } else if (v instanceof Tuple && v.$which(name) >= 0) return v.$a[v.$which(name)];
  else if (v instanceof Net && /^[A-Z]/.test(name) && name in v) {
    const x = (v as unknown as Record<string, unknown>)[name];
    return typeof x === 'function' ? (x as Fn).bind(v) : x;
  }
  if (name === 'ThenBy' || name === 'ThenByDescending') return (f: unknown, how?: unknown) => thenBy(v, f, name === 'ThenByDescending', how);
  if (Object.hasOwn(LINQ, name) && canEach(v)) return (...a: unknown[]) => (LINQ[name] as (l: unknown[], ...x: unknown[]) => unknown)(each(v), ...a);
  if (name === 'Value') return v;
  return undefined;
}
export function setMember(v: unknown, name: string, to: unknown): boolean {
  if (v === null || v === undefined) nothing(`The thing ".${name}" is set of`);
  if (v instanceof Tuple && v.$which(name) >= 0) {
    v.$a[v.$which(name)] = to;
    return true;
  }
  if (!(v instanceof Net) || !/^[A-Z]/.test(name) || !(name in v)) return false;
  for (let p: object | null = v; p; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, name);
    if (!d) continue;
    if (typeof d.value === 'function' || (!d.set && !d.writable)) return false;
    break;
  }
  (v as unknown as Record<string, unknown>)[name] = to;
  return true;
}
export function getAt(v: unknown, ix: unknown[]): unknown {
  if (v === null || v === undefined) nothing('The list an element is asked of');
  if (Array.isArray(v)) return ix.length === 1 ? v[atArray(ix[0], v.length)] : fail('RankException', 'That array is found by one number.');
  if (typeof v === 'string') return v[within(Number(ix[0]), v.length)];
  const g = (v as { $get?: (...i: unknown[]) => unknown }).$get;
  if (v instanceof Net && typeof g === 'function') return g.apply(v, ix);
  if (v instanceof Seq) return v.$a[within(Number(ix[0]), v.$a.length)];
  return fail('InvalidOperationException', `A ${v instanceof Net ? v.$n : text(v)} has no elements to be found by number.`);
}
const atArray = (i: unknown, size: number): number => {
  const k = Number(i);
  return k >= 0 && k < size && Number.isInteger(k) ? k : fail('IndexOutOfRangeException', `Index ${text(i)} is outside the bounds of the array: it has ${size}.`);
};
export function setAt(v: unknown, ix: unknown[], to: unknown): void {
  if (v === null || v === undefined) nothing('The list an element is set of');
  if (Array.isArray(v)) {
    v[atArray(ix[0], v.length)] = to;
    return;
  }
  if (v instanceof Grid) {
    v.$put(ix, to);
    return;
  }
  const s = (v as { $set?: (...i: unknown[]) => unknown }).$set;
  if (v instanceof Net && typeof s === 'function') s.apply(v, [...ix, to]);
  else fail('InvalidOperationException', `The elements of a ${v instanceof Net ? v.$n : text(v)} cannot be changed.`);
}

/* ------------------------------------------------------------ smaller things -- */

export class StringBuilder extends Net {
  readonly $n = 'StringBuilder';
  private s: string;
  constructor(s: unknown = '') {
    super();
    this.s = typeof s === 'string' ? s : '';
  }
  get Length(): number {
    return this.s.length;
  }
  set Length(n: number) {
    this.s = this.s.slice(0, n).padEnd(n);
  }
  $get(i: unknown): string {
    return this.s[Number(i)] as string;
  }
  $set(i: unknown, c: unknown): void {
    this.s = `${this.s.slice(0, Number(i))}${text(c)}${this.s.slice(Number(i) + 1)}`;
  }
  Append(v: unknown, n: unknown = 1): StringBuilder {
    this.s += text(v).repeat(Number(n));
    return this;
  }
  AppendLine(v: unknown = ''): StringBuilder {
    this.s += `${text(v)}\n`;
    return this;
  }
  AppendFormat(f: unknown, ...a: unknown[]): StringBuilder {
    this.s += composite(text(f), a);
    return this;
  }
  Insert(i: unknown, v: unknown): StringBuilder {
    this.s = `${this.s.slice(0, Number(i))}${text(v)}${this.s.slice(Number(i))}`;
    return this;
  }
  Remove(i: unknown, n: unknown): StringBuilder {
    this.s = this.s.slice(0, Number(i)) + this.s.slice(Number(i) + Number(n));
    return this;
  }
  Replace(a: unknown, b: unknown): StringBuilder {
    this.s = this.s.replaceAll(text(a), text(b));
    return this;
  }
  Clear(): StringBuilder {
    this.s = '';
    return this;
  }
  override ToString(): string {
    return this.s;
  }
}
/** Numbers by chance, the same ones .NET's Random gives for the same seed. */
export class NetRandom extends Net {
  readonly $n = 'Random';
  private readonly a = new Array<number>(56).fill(0);
  private i = 0;
  private j = 21;
  constructor(seed: unknown) {
    super();
    const big = 2147483647;
    const s = Math.trunc(Number(seed));
    let m = 161803398 - (s === -2147483648 ? big : Math.abs(s));
    this.a[55] = m;
    let k = 1;
    for (let i = 1; i < 55; i++) {
      const at = (21 * i) % 55;
      this.a[at] = k;
      k = m - k;
      if (k < 0) k += big;
      m = this.a[at] as number;
    }
    for (let r = 1; r < 5; r++)
      for (let i = 1; i < 56; i++) {
        let v = ((this.a[i] as number) - (this.a[1 + ((i + 30) % 55)] as number)) | 0;
        if (v < 0) v += big;
        this.a[i] = v;
      }
  }
  private sample(): number {
    if (++this.i >= 56) this.i = 1;
    if (++this.j >= 56) this.j = 1;
    let v = (this.a[this.i] as number) - (this.a[this.j] as number);
    if (v === 2147483647) v--;
    if (v < 0) v += 2147483647;
    this.a[this.i] = v;
    return v;
  }
  Next(a?: unknown, b?: unknown): number {
    if (a === undefined) return this.sample();
    const [lo, hi] = b === undefined ? [0, Number(a)] : [Number(a), Number(b)];
    if (hi < lo) fail('ArgumentOutOfRangeException', 'The upper limit is below the lower one.');
    return Math.trunc(this.sample() * (1 / 2147483647) * (hi - lo)) + lo;
  }
  NextDouble(): number {
    return this.sample() * (1 / 2147483647);
  }
  NextSingle(): number {
    return Math.fround(this.NextDouble());
  }
}
export class NetDate extends Net {
  readonly $n: string = 'DateTime';
  /** (Its milliseconds are those of its own clock, whichever that is: of here, of the prime meridian, or not told.) */
  constructor(
    readonly ms: number,
    private readonly kind: 'Unspecified' | 'Utc' | 'Local' = 'Unspecified',
  ) {
    super();
  }
  get Kind(): NetEnum {
    return CLOCKS.own?.[this.kind] as NetEnum;
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): NetDate {
    return this;
  }
  override $eq(o: unknown): boolean {
    return o instanceof NetDate && o.ms === this.ms;
  }
  private get d(): Date {
    return new Date(this.ms);
  }
  get Year(): number {
    return this.d.getUTCFullYear();
  }
  get Month(): number {
    return this.d.getUTCMonth() + 1;
  }
  get Day(): number {
    return this.d.getUTCDate();
  }
  get Hour(): number {
    return this.d.getUTCHours();
  }
  get Minute(): number {
    return this.d.getUTCMinutes();
  }
  get Second(): number {
    return this.d.getUTCSeconds();
  }
  get Millisecond(): number {
    return this.d.getUTCMilliseconds();
  }
  get DayOfYear(): number {
    return Math.floor((this.ms - Date.UTC(this.Year, 0, 1)) / 86400000) + 1;
  }
  get DayOfWeek(): NetEnum {
    const n = this.d.getUTCDay();
    return new NetEnum('DayOfWeek', ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][n] as string, n);
  }
  get Date(): NetDate {
    return new NetDate(Math.floor(this.ms / 86400000) * 86400000);
  }
  get Ticks(): number {
    return (this.ms + 62135596800000) * 10000;
  }
  /** Times have no zone of their own here: they are what the clock on the wall says. */
  ToLocalTime(): NetDate {
    return this;
  }
  ToUniversalTime(): NetDate {
    return this;
  }
  AddDays(n: unknown): NetDate {
    return new NetDate(this.ms + Number(n) * 86400000);
  }
  AddHours(n: unknown): NetDate {
    return new NetDate(this.ms + Number(n) * 3600000);
  }
  AddMinutes(n: unknown): NetDate {
    return new NetDate(this.ms + Number(n) * 60000);
  }
  AddSeconds(n: unknown): NetDate {
    return new NetDate(this.ms + Number(n) * 1000);
  }
  AddMilliseconds(n: unknown): NetDate {
    return new NetDate(this.ms + Number(n));
  }
  AddMonths(n: unknown): NetDate {
    const m = this.Month - 1 + Number(n);
    const y = this.Year + Math.floor(m / 12);
    const k = ((m % 12) + 12) % 12;
    const last = new Date(Date.UTC(y, k + 1, 0)).getUTCDate();
    return new NetDate(Date.UTC(y, k, Math.min(this.Day, last)) + (this.ms - this.Date.ms));
  }
  AddYears(n: unknown): NetDate {
    return this.AddMonths(Number(n) * 12);
  }
  CompareTo(o: unknown): number {
    return compare(this.ms, (o as NetDate).ms);
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (op === '-' && a instanceof NetDate && b instanceof NetDate) return new NetSpan(a.ms - b.ms);
    if (a instanceof NetDate && b instanceof NetSpan) return op === '+' ? new NetDate(a.ms + b.ms) : op === '-' ? new NetDate(a.ms - b.ms) : undefined;
    if (a instanceof NetDate && b instanceof NetDate) return order(op, a.ms, b.ms);
    return undefined;
  }
  override ToString(format?: unknown): string {
    const p = (n: number, w = 2) => String(n).padStart(w, '0');
    const f = typeof format === 'string' && format ? format : 'MM/dd/yyyy HH:mm:ss';
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const h12 = this.Hour % 12 || 12;
    return f.replace(/yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|fff|tt|'[^']*'/g, (m) => {
      const known: Record<string, string> = {
        yyyy: p(this.Year, 4),
        yy: p(this.Year % 100),
        MMMM: months[this.Month - 1] as string,
        MMM: (months[this.Month - 1] as string).slice(0, 3),
        MM: p(this.Month),
        M: String(this.Month),
        dddd: this.DayOfWeek.name,
        ddd: this.DayOfWeek.name.slice(0, 3),
        dd: p(this.Day),
        d: String(this.Day),
        HH: p(this.Hour),
        H: String(this.Hour),
        hh: p(h12),
        h: String(h12),
        mm: p(this.Minute),
        m: String(this.Minute),
        ss: p(this.Second),
        s: String(this.Second),
        fff: p(this.Millisecond, 3),
        tt: this.Hour < 12 ? 'AM' : 'PM',
      };
      return known[m] ?? m.slice(1, -1);
    });
  }
}
export class NetSpan extends Net {
  readonly $n = 'TimeSpan';
  constructor(readonly ms: number) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): NetSpan {
    return this;
  }
  override $eq(o: unknown): boolean {
    return o instanceof NetSpan && o.ms === this.ms;
  }
  get TotalDays(): number {
    return this.ms / 86400000;
  }
  get TotalHours(): number {
    return this.ms / 3600000;
  }
  get TotalMinutes(): number {
    return this.ms / 60000;
  }
  get TotalSeconds(): number {
    return this.ms / 1000;
  }
  get TotalMilliseconds(): number {
    return this.ms;
  }
  get Days(): number {
    return Math.trunc(this.ms / 86400000);
  }
  get Hours(): number {
    return Math.trunc(this.ms / 3600000) % 24;
  }
  get Minutes(): number {
    return Math.trunc(this.ms / 60000) % 60;
  }
  get Seconds(): number {
    return Math.trunc(this.ms / 1000) % 60;
  }
  get Milliseconds(): number {
    return Math.trunc(this.ms) % 1000;
  }
  CompareTo(o: unknown): number {
    return compare(this.ms, (o as NetSpan).ms);
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (!(a instanceof NetSpan) || !(b instanceof NetSpan)) return undefined;
    return op === '+' ? new NetSpan(a.ms + b.ms) : op === '-' ? new NetSpan(a.ms - b.ms) : order(op, a.ms, b.ms);
  }
  override ToString(): string {
    const p = (n: number) => String(Math.abs(n)).padStart(2, '0');
    return `${this.ms < 0 ? '-' : ''}${this.Days ? `${Math.abs(this.Days)}.` : ''}${p(this.Hours)}:${p(this.Minutes)}:${p(this.Seconds)}`;
  }
}
/** A comparison of two numbers by its sign; undefined for any other operator. */
export const order = (op: string, a: number, b: number): boolean | undefined => (op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : op === '>=' ? a >= b : undefined);

/** Measures how long a script takes. */
export class Stopwatch extends Net {
  readonly $n = 'Stopwatch';
  private from = 0;
  private sum = 0;
  private on = false;
  constructor(private readonly now: () => number) {
    super();
  }
  get IsRunning(): boolean {
    return this.on;
  }
  get ElapsedMilliseconds(): number {
    return Math.trunc(this.sum + (this.on ? this.now() - this.from : 0));
  }
  get Elapsed(): NetSpan {
    return new NetSpan(this.sum + (this.on ? this.now() - this.from : 0));
  }
  Start(): void {
    if (!this.on) this.from = this.now();
    this.on = true;
  }
  Stop(): void {
    if (this.on) this.sum += this.now() - this.from;
    this.on = false;
  }
  Reset(): void {
    this.on = false;
    this.sum = 0;
  }
  Restart(): void {
    this.sum = 0;
    this.on = true;
    this.from = this.now();
  }
}

/* --------------------------------------------------------- types by their name -- */

/** A type the script finds ready made. */
export interface HostType {
  readonly name: string;
  /** Makes one (new …). */
  readonly make?: (args: unknown[], of: readonly NetType[]) => unknown;
  /** What belongs to the type itself: Math.PI, Point3d.Origin, Curve.JoinCurves(…). */
  readonly own?: Readonly<Record<string, unknown>>;
  /** Whether a value is one of it. */
  readonly is: (v: unknown) => boolean;
  /** The same where a program asks (is, as, a cast that may fail): Rhino keeps kinds apart that the app has as one. */
  readonly strict?: (v: unknown) => boolean;
  /** What a variable of it holds before anything is put in: null when it is left out. */
  readonly zero?: () => unknown;
  /** A value of another type taken as one of these, where C# does so by itself or when asked; undefined when it cannot be. */
  readonly from?: (v: unknown) => unknown;
  /** The types of what its members give, as C# writes them: 'Count:int,Length:double'. */
  readonly gives?: string;
}
const INTS = new Set(['int', 'long', 'short', 'byte', 'sbyte', 'uint', 'ulong', 'ushort']);
export const isWhole = (t: NetType): boolean => INTS.has(t.n);
const FLOATS = new Set(['double', 'float', 'decimal']);
export const isNumber = (t: NetType): boolean => INTS.has(t.n) || FLOATS.has(t.n);

const parseNumber = (s: unknown, whole: boolean): number | null => {
  const t = text(s)
    .trim()
    .replace(/(\d),(?=\d{3}\b)/g, '$1');
  if (!(whole ? /^[+-]?\d+$/ : /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/).test(t)) return null;
  return Number(t);
};
const number = (name: string, whole: boolean, limits: readonly [number, number]): HostType => ({
  name,
  is: (v) => typeof v === 'number',
  zero: () => 0,
  make: () => 0,
  own: {
    Parse: (s: unknown) => parseNumber(s, whole) ?? fail('FormatException', `"${text(s)}" is not a ${whole ? 'whole ' : ''}number.`),
    TryParse: (s: unknown, ...a: unknown[]) => {
      const v = parseNumber(s, whole);
      const out = a.at(-1) as { v: unknown };
      out.v = v ?? 0;
      return v !== null;
    },
    MaxValue: limits[1],
    MinValue: limits[0],
    ...(whole
      ? {}
      : {
          NaN: Number.NaN,
          PositiveInfinity: Infinity,
          NegativeInfinity: -Infinity,
          Epsilon: 5e-324,
          IsNaN: (x: unknown) => Number.isNaN(x),
          IsInfinity: (x: unknown) => Math.abs(Number(x)) === Infinity,
          IsFinite: (x: unknown) => Number.isFinite(x),
          IsPositiveInfinity: (x: unknown) => x === Infinity,
          IsNegativeInfinity: (x: unknown) => x === -Infinity,
        }),
  },
  gives: `Parse:${name},TryParse:bool,MaxValue:${name},MinValue:${name},Epsilon:${name},NaN:${name},PositiveInfinity:${name},NegativeInfinity:${name},IsNaN:bool,IsInfinity:bool`,
});
const m1 = (f: (x: number) => number) => (x: unknown) => f(Number(x));
/** Rounded to the even of two as near, as .NET does unless told otherwise. */
function round(x: unknown, digits?: unknown, how?: unknown): number {
  const away = [digits, how].some((k) => k instanceof NetEnum && k.name === 'AwayFromZero');
  const n = typeof digits === 'number' ? digits : 0;
  const k = 10 ** n;
  const v = Number(x) * k;
  const f = Math.floor(v);
  const r = v - f === 0.5 ? (away ? (v < 0 ? f : f + 1) : f % 2 === 0 ? f : f + 1) : Math.round(v);
  return r / k;
}
const MATH: Readonly<Record<string, unknown>> = {
  PI: Math.PI,
  E: Math.E,
  Tau: 2 * Math.PI,
  Abs: m1(Math.abs),
  Sqrt: m1(Math.sqrt),
  Cbrt: m1(Math.cbrt),
  Sin: m1(Math.sin),
  Cos: m1(Math.cos),
  Tan: m1(Math.tan),
  Asin: m1(Math.asin),
  Acos: m1(Math.acos),
  Atan: m1(Math.atan),
  Atan2: (a: unknown, b: unknown) => Math.atan2(Number(a), Number(b)),
  Sinh: m1(Math.sinh),
  Cosh: m1(Math.cosh),
  Tanh: m1(Math.tanh),
  Exp: m1(Math.exp),
  Log: (x: unknown, b?: unknown) => (b === undefined ? Math.log(Number(x)) : Math.log(Number(x)) / Math.log(Number(b))),
  Log10: m1(Math.log10),
  Log2: m1(Math.log2),
  Pow: (a: unknown, b: unknown) => Number(a) ** Number(b),
  Floor: m1(Math.floor),
  Ceiling: m1(Math.ceil),
  Truncate: m1(Math.trunc),
  Round: round,
  Sign: m1(Math.sign),
  Min: (a: unknown, b: unknown) => Math.min(Number(a), Number(b)),
  Max: (a: unknown, b: unknown) => Math.max(Number(a), Number(b)),
  Clamp: (x: unknown, a: unknown, b: unknown) => Math.max(Number(a), Math.min(Number(b), Number(x))),
  IEEERemainder: (a: unknown, b: unknown) => Number(a) - Number(b) * round(Number(a) / Number(b)),
  DivRem: (a: unknown, b: unknown, r?: { v: unknown }) => {
    if (Number(b) === 0) fail('DivideByZeroException', 'Attempted to divide by zero.');
    if (r) r.v = Number(a) % Number(b);
    return Math.trunc(Number(a) / Number(b));
  },
};
const enumOf = (type: string, names: readonly string[], values?: readonly number[]): HostType => ({
  name: type,
  is: (v) => v instanceof NetEnum && v.type === type,
  own: Object.fromEntries(names.map((n, i) => [n, new NetEnum(type, n, values?.[i] ?? i)])),
  zero: () => new NetEnum(type, names[(values ?? []).indexOf(0)] ?? names[0] ?? '0', 0),
  gives: names.map((n) => `${n}:${type}`).join(','),
});
export const makeEnum = enumOf;
const toBool = (v: unknown): boolean => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = text(v).trim().toLowerCase();
  return s === 'true' ? true : s === 'false' ? false : fail('FormatException', `"${text(v)}" is neither True nor False.`);
};
export const CLOCKS = makeEnum('DateTimeKind', ['Unspecified', 'Utc', 'Local']);
const toNumber = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof NetEnum) return v.value;
  return parseNumber(v, false) ?? fail('FormatException', `"${text(v)}" is not a number.`);
};
export const convert = { toBool, toNumber, round };

/** System and what goes with it.  `now` is the clock, `print` where a script's words go. */
export function systemTypes(now: () => number, print: (s: string) => void): HostType[] {
  const seq = (name: string, make: HostType['make'], is: HostType['is'], gives = ''): HostType => ({ name, ...(make ? { make } : {}), is, gives });
  const start = (a: unknown[]): unknown[] => (canEach(a[0]) && typeof a[0] !== 'string' ? each(a[0]).map(val) : []);
  const ex = (name: string): HostType => ({
    name,
    make: (a) => new NetException(name, a[0], a[1]),
    is: (v) => v instanceof NetException && (name === 'Exception' || v.kind === name),
    gives: 'Message:string',
  });
  const int = [-2147483648, 2147483647] as const;
  return [
    number('int', true, int),
    number('long', true, [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]),
    number('short', true, [-32768, 32767]),
    number('byte', true, [0, 255]),
    number('sbyte', true, [-128, 127]),
    number('uint', true, [0, 4294967295]),
    number('ulong', true, [0, Number.MAX_SAFE_INTEGER]),
    number('ushort', true, [0, 65535]),
    number('double', false, [-Number.MAX_VALUE, Number.MAX_VALUE]),
    number('float', false, [-3.4028234663852886e38, 3.4028234663852886e38]),
    number('decimal', false, [-7.9228162514264338e28, 7.9228162514264338e28]),
    {
      name: 'bool',
      is: (v) => typeof v === 'boolean',
      zero: () => false,
      own: {
        Parse: toBool,
        TryParse: (s: unknown, out: { v: unknown }) => {
          const t = text(s).trim().toLowerCase();
          out.v = t === 'true';
          return t === 'true' || t === 'false';
        },
        TrueString: 'True',
        FalseString: 'False',
      },
      gives: 'Parse:bool,TryParse:bool',
    },
    {
      name: 'char',
      is: (v) => typeof v === 'string' && v.length === 1,
      zero: () => String.fromCharCode(0),
      own: {
        IsDigit: (c: unknown) => /^\d$/.test(text(c)),
        IsNumber: (c: unknown) => /^\p{N}$/u.test(text(c)),
        IsLetter: (c: unknown) => /^\p{L}$/u.test(text(c)),
        IsLetterOrDigit: (c: unknown) => /^[\p{L}\p{N}]$/u.test(text(c)),
        IsWhiteSpace: (c: unknown) => /^\s$/.test(text(c)),
        IsUpper: (c: unknown) => /^\p{Lu}$/u.test(text(c)),
        IsLower: (c: unknown) => /^\p{Ll}$/u.test(text(c)),
        IsPunctuation: (c: unknown) => /^\p{P}$/u.test(text(c)),
        ToUpper: (c: unknown) => text(c).toUpperCase(),
        ToLower: (c: unknown) => text(c).toLowerCase(),
        GetNumericValue: (c: unknown) => (/^\d$/.test(text(c)) ? Number(c) : -1),
      },
      gives: 'IsDigit:bool,IsNumber:bool,IsLetter:bool,IsLetterOrDigit:bool,IsWhiteSpace:bool,IsUpper:bool,IsLower:bool,IsPunctuation:bool,ToUpper:char,ToLower:char,GetNumericValue:double',
    },
    {
      name: 'string',
      is: (v) => typeof v === 'string',
      make: (a) => (typeof a[0] === 'string' ? a[0].repeat(Number(a[1] ?? 1)) : each(a[0]).join('')),
      own: {
        Empty: '',
        Join: (s: unknown, ...a: unknown[]) => (a.length === 1 && canEach(a[0]) && typeof a[0] !== 'string' ? each(a[0]) : a).map(text).join(text(s)),
        Format: (f: unknown, ...a: unknown[]) => composite(text(f), a.length === 1 && Array.isArray(a[0]) ? a[0] : a),
        Concat: (...a: unknown[]) => (a.length === 1 && canEach(a[0]) && typeof a[0] !== 'string' ? each(a[0]) : a).map(text).join(''),
        IsNullOrEmpty: (s: unknown) => s === null || s === undefined || s === '',
        IsNullOrWhiteSpace: (s: unknown) => s === null || s === undefined || text(s).trim() === '',
        Compare: (a: unknown, b: unknown, ignore?: unknown) => (ignore === true ? compare(text(a).toLowerCase(), text(b).toLowerCase()) : compare(a, b)),
        Equals: (a: unknown, b: unknown) => a === b,
      },
      gives:
        'Empty:string,Join:string,Format:string,Concat:string,IsNullOrEmpty:bool,IsNullOrWhiteSpace:bool,Compare:int,Length:int,Substring:string,IndexOf:int,LastIndexOf:int,Contains:bool,StartsWith:bool,EndsWith:bool,Replace:string,Split:string[],Trim:string,TrimStart:string,TrimEnd:string,ToUpper:string,ToLower:string,ToUpperInvariant:string,ToLowerInvariant:string,PadLeft:string,PadRight:string,Insert:string,Remove:string,ToCharArray:char[],CompareTo:int,Equals:bool',
    },
    {
      name: 'object',
      is: () => true,
      make: () => new Tuple([]),
      own: { Equals: equal, ReferenceEquals: (a: unknown, b: unknown) => a === b },
      gives: 'Equals:bool,ReferenceEquals:bool,ToString:string,GetHashCode:int',
    },
    {
      name: 'Math',
      is: () => false,
      own: MATH,
      gives:
        'PI:double,E:double,Tau:double,Sqrt:double,Pow:double,Sin:double,Cos:double,Tan:double,Asin:double,Acos:double,Atan:double,Atan2:double,Exp:double,Log:double,Log10:double,Floor:double,Ceiling:double,Truncate:double,Round:double,Sign:int,DivRem:int',
    },
    { name: 'MathF', is: () => false, own: MATH, gives: 'PI:float,Sqrt:float,Pow:float,Sin:float,Cos:float,Sign:int' },
    enumOf('MidpointRounding', ['ToEven', 'AwayFromZero']),
    enumOf('StringSplitOptions', ['None', 'RemoveEmptyEntries', 'TrimEntries']),
    enumOf('StringComparison', ['CurrentCulture', 'CurrentCultureIgnoreCase', 'InvariantCulture', 'InvariantCultureIgnoreCase', 'Ordinal', 'OrdinalIgnoreCase']),
    enumOf('DayOfWeek', ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']),
    {
      name: 'Convert',
      is: () => false,
      own: {
        ToDouble: toNumber,
        ToSingle: toNumber,
        ToDecimal: toNumber,
        ToInt32: (v: unknown, base?: unknown) =>
          typeof base === 'number' && base !== 10 ? Number.parseInt(text(v), base) : typeof v === 'string' && v.length === 1 && !/\d/.test(v) ? v.charCodeAt(0) : round(toNumber(v)),
        ToInt64: (v: unknown) => round(toNumber(v)),
        ToInt16: (v: unknown) => round(toNumber(v)),
        ToByte: (v: unknown) => round(toNumber(v)),
        ToBoolean: toBool,
        ToString: (v: unknown, base?: unknown) => (typeof base === 'number' && typeof v === 'number' ? (v < 0 ? v >>> 0 : v).toString(base) : text(v)),
        ToChar: (v: unknown) => (typeof v === 'number' ? String.fromCharCode(v) : text(v)[0]),
        ToBase64String: (v: unknown) => {
          let out = '';
          for (const b of each(v)) out += String.fromCharCode(Number(b) & 255);
          return btoa(out);
        },
        FromBase64String: (v: unknown) => {
          try {
            return Array.from(atob(text(v).trim()), (c) => c.charCodeAt(0));
          } catch {
            return fail('FormatException', 'The text is not base64.');
          }
        },
        ToHexString: (v: unknown) =>
          each(v)
            .map((b) => (Number(b) & 255).toString(16).padStart(2, '0').toUpperCase())
            .join(''),
      },
      gives:
        'ToBase64String:string,FromBase64String:byte[],ToHexString:string,ToDouble:double,ToSingle:float,ToDecimal:decimal,ToInt32:int,ToInt64:long,ToInt16:short,ToByte:byte,ToBoolean:bool,ToString:string,ToChar:char',
    },
    {
      // Names of files taken apart and put together. The files themselves are out of a script's reach.
      name: 'Path',
      is: () => false,
      own: {
        Combine: (...a: unknown[]) =>
          a
            .map((p) => text(p))
            .filter(Boolean)
            .reduce((all, p) => (/^([\\/]|[A-Za-z]:)/.test(p) || !all ? p : `${all.replace(/[\\/]+$/, '')}/${p}`), ''),
        GetExtension: (p: unknown) => /\.[^.\\/]*$/.exec(text(p))?.[0] ?? '',
        GetFileName: (p: unknown) => text(p).split(/[\\/]/).pop() ?? '',
        GetFileNameWithoutExtension: (p: unknown) => (text(p).split(/[\\/]/).pop() ?? '').replace(/\.[^.]*$/, ''),
        GetDirectoryName: (p: unknown) => text(p).replace(/[\\/][^\\/]*$/, ''),
        ChangeExtension: (p: unknown, e: unknown) => `${text(p).replace(/\.[^.\\/]*$/, '')}${e === null ? '' : `.${text(e).replace(/^\./, '')}`}`,
        HasExtension: (p: unknown) => /\.[^.\\/]+$/.test(text(p)),
        IsPathRooted: (p: unknown) => /^([\\/]|[A-Za-z]:)/.test(text(p)),
        DirectorySeparatorChar: '/',
      },
      gives:
        'Combine:string,GetExtension:string,GetFileName:string,GetFileNameWithoutExtension:string,GetDirectoryName:string,ChangeExtension:string,HasExtension:bool,IsPathRooted:bool,DirectorySeparatorChar:char',
    },
    {
      name: 'File',
      is: () => false,
      own: Object.fromEntries(
        ['Exists', 'ReadAllText', 'ReadAllLines', 'ReadAllBytes', 'WriteAllText', 'WriteAllLines', 'WriteAllBytes', 'AppendAllText', 'Delete', 'Copy', 'Move', 'Open', 'OpenRead', 'OpenWrite'].map(
          (k) => [k, () => fail('UnauthorizedAccessException', `Files are out of a script's reach here (File.${k}): the Read File component brings one in, and Import File a model.`)],
        ),
      ),
    },
    {
      name: 'Console',
      is: () => false,
      own: {
        WriteLine: (f: unknown = '', ...a: unknown[]) => print(a.length ? composite(text(f), a) : text(f)),
        Write: (f: unknown = '', ...a: unknown[]) => print(a.length ? composite(text(f), a) : text(f)),
      },
    },
    {
      name: 'RhinoApp',
      is: () => false,
      own: {
        WriteLine: (f: unknown = '', ...a: unknown[]) => print(a.length ? composite(text(f), a) : text(f)),
        Write: (f: unknown = '', ...a: unknown[]) => print(a.length ? composite(text(f), a) : text(f)),
        Wait: () => undefined,
      },
    },
    { name: 'Debug', is: () => false, own: { WriteLine: (f: unknown = '') => print(text(f)), Print: (f: unknown = '') => print(text(f)), Assert: () => undefined } },
    seq(
      'List',
      (a) => new List(start(a)),
      (v) => v instanceof List,
      'Count:int,IndexOf:int,LastIndexOf:int,FindIndex:int,RemoveAll:int,BinarySearch:int,Contains:bool,Remove:bool,Exists:bool,TrueForAll:bool',
    ),
    seq(
      'ArrayList',
      (a) => new List(start(a)),
      (v) => v instanceof List,
      'Count:int',
    ),
    seq('IList', undefined, (v) => v instanceof List || Array.isArray(v), 'Count:int'),
    seq('ICollection', undefined, (v) => v instanceof List || Array.isArray(v), 'Count:int'),
    seq('IReadOnlyList', undefined, (v) => v instanceof List || Array.isArray(v), 'Count:int'),
    seq('IEnumerable', undefined, canEach),
    seq('IOrderedEnumerable', undefined, canEach),
    seq('IGrouping', undefined, (v) => v instanceof Group),
    seq(
      'Dictionary',
      (a) => new Dict(a[0], false, a[1]),
      (v) => v instanceof Dict,
      'Count:int,ContainsKey:bool,ContainsValue:bool,TryGetValue:bool,Remove:bool,TryAdd:bool',
    ),
    seq('IDictionary', undefined, (v) => v instanceof Dict, 'Count:int,ContainsKey:bool'),
    seq(
      'Hashtable',
      (a) => new Dict(a[0]),
      (v) => v instanceof Dict,
      'Count:int,ContainsKey:bool',
    ),
    seq(
      'SortedDictionary',
      (a) => new Dict(a[0], true, a[1]),
      (v) => v instanceof Dict,
      'Count:int,ContainsKey:bool,TryGetValue:bool',
    ),
    seq(
      'SortedList',
      (a) => new Dict(a[0], true, a[1]),
      (v) => v instanceof Dict,
      'Count:int,ContainsKey:bool,TryGetValue:bool',
    ),
    seq(
      'HashSet',
      (a) => new SetOf(a[0], false, a[1]),
      (v) => v instanceof SetOf,
      'Count:int,Add:bool,Contains:bool,Remove:bool,Overlaps:bool,SetEquals:bool',
    ),
    seq('ISet', undefined, (v) => v instanceof SetOf, 'Count:int,Add:bool,Contains:bool'),
    seq(
      'SortedSet',
      (a) => new SetOf(a[0], true, a[1]),
      (v) => v instanceof SetOf,
      'Count:int,Add:bool,Contains:bool',
    ),
    seq(
      'Queue',
      (a) => new Queue(start(a)),
      (v) => v instanceof Queue,
      'Count:int',
    ),
    seq(
      'Stack',
      (a) => new Stack(start(a)),
      (v) => v instanceof Stack,
      'Count:int',
    ),
    { name: 'KeyValuePair', make: (a) => new Pair(a[0], a[1]), is: (v) => v instanceof Pair, own: { Create: (a: unknown, b: unknown) => new Pair(a, b) } },
    { name: 'Tuple', make: (a) => new Tuple(a), is: (v) => v instanceof Tuple, own: { Create: (...a: unknown[]) => new Tuple(a) } },
    { name: 'ValueTuple', make: (a) => new Tuple(a), is: (v) => v instanceof Tuple, own: { Create: (...a: unknown[]) => new Tuple(a) } },
    {
      name: 'Enumerable',
      is: () => false,
      own: {
        Range: (a: unknown, n: unknown) => new Seq(Array.from({ length: Math.max(0, count(n)) }, (_, i) => Number(a) + i)),
        Repeat: (x: unknown, n: unknown) => new Seq(Array.from({ length: Math.max(0, count(n)) }, () => val(x))),
        Empty: () => new Seq([]),
        ...Object.fromEntries(Object.entries(LINQ).map(([k, f]) => [k, (l: unknown, ...a: unknown[]) => f(each(l), ...a)])),
      },
      gives: 'Range:IEnumerable<int>',
    },
    {
      name: 'Array',
      is: (v) => Array.isArray(v) || v instanceof Grid,
      own: {
        Sort: (a: unknown, b?: unknown) => {
          const l = a as unknown[];
          if (Array.isArray(b)) {
            // Two arrays: the second goes along with the first.
            const both = l.map((x, i) => [x, b[i]] as const).sort((p, q) => compare(p[0], q[0]));
            for (const [i, [x, y]] of both.entries()) {
              l[i] = x;
              b[i] = y;
            }
          } else l.sort(b === undefined ? compare : comparerOf(b));
        },
        Reverse: (a: unknown) => void (a as unknown[]).reverse(),
        IndexOf: (a: unknown, v: unknown) => (a as unknown[]).findIndex((x) => equal(x, v)),
        Copy: (a: unknown, b: unknown, n: unknown) => {
          for (let i = 0; i < Number(n); i++) (b as unknown[])[i] = val((a as unknown[])[i]);
        },
        Resize: (a: { v: unknown }, n: unknown) => {
          const l = [...((a.v as unknown[]) ?? [])].slice(0, Number(n));
          while (l.length < Number(n)) l.push(null);
          a.v = l;
        },
        Find: (a: unknown, f: unknown) => (a as unknown[]).find((x) => fnOf(f)(x)) ?? null,
        FindAll: (a: unknown, f: unknown) => (a as unknown[]).filter((x) => fnOf(f)(x)),
        FindIndex: (a: unknown, f: unknown) => (a as unknown[]).findIndex((x) => fnOf(f)(x)),
        Exists: (a: unknown, f: unknown) => (a as unknown[]).some((x) => fnOf(f)(x)),
        ForEach: (a: unknown, f: unknown) => {
          for (const x of a as unknown[]) fnOf(f)(x);
        },
        ConvertAll: (a: unknown, f: unknown) => (a as unknown[]).map((x) => fnOf(f)(x)),
        Fill: (a: unknown, v: unknown) => void (a as unknown[]).fill(v),
        Clear: (a: unknown) => void (a as unknown[]).fill(0),
        Empty: () => [],
      },
      gives: 'IndexOf:int,FindIndex:int,Exists:bool',
    },
    {
      name: 'StringBuilder',
      make: (a) => new StringBuilder(a[0]),
      is: (v) => v instanceof StringBuilder,
      gives: 'Length:int,ToString:string,Append:StringBuilder,AppendLine:StringBuilder,AppendFormat:StringBuilder',
    },
    { name: 'Random', make: (a) => new NetRandom(a[0] ?? now() % 2147483647), is: (v) => v instanceof NetRandom, gives: 'Next:int,NextDouble:double,NextSingle:float' },
    {
      name: 'DateTime',
      make: (given) => {
        const kind = given.at(-1) instanceof NetEnum ? ((given.at(-1) as NetEnum).name as 'Utc') : 'Unspecified';
        const a = given.filter((x) => !(x instanceof NetEnum));
        return new NetDate(a.length < 3 ? 0 : Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]), Number(a[3] ?? 0), Number(a[4] ?? 0), Number(a[5] ?? 0), Number(a[6] ?? 0)), kind);
      },
      is: (v) => v instanceof NetDate,
      zero: () => new NetDate(-62135596800000),
      own: {
        Parse: (s: unknown) => {
          const t = Date.parse(`${text(s).trim().replace(' ', 'T')}${/T|\s\d/.test(text(s).trim()) ? 'Z' : ''}`);
          return Number.isNaN(t) ? fail('FormatException', `"${text(s)}" is not a date.`) : new NetDate(t);
        },
        Compare: (a: unknown, b: unknown) => Math.sign((a as NetDate).ms - (b as NetDate).ms),
        TryParse: (s: unknown, ...a: unknown[]) => {
          const t = Date.parse(`${text(s).trim().replace(' ', 'T')}${/T|\s\d/.test(text(s).trim()) ? 'Z' : ''}`);
          (a.at(-1) as { v: unknown }).v = new NetDate(Number.isNaN(t) ? -62135596800000 : t);
          return !Number.isNaN(t);
        },
        DaysInMonth: (y: unknown, m: unknown) => new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate(),
        IsLeapYear: (y: unknown) => new Date(Date.UTC(Number(y), 2, 0)).getUTCDate() === 29,
        MinValue: new NetDate(-62135596800000),
        get Now() {
          return new NetDate(now(), 'Local');
        },
        get UtcNow() {
          // (What is told is the clock on the wall here.)
          return new NetDate(now() + new Date(now()).getTimezoneOffset() * 60_000, 'Utc');
        },
        get Today() {
          return new NetDate(Math.floor(now() / 86400000) * 86400000, 'Local');
        },
      },
      gives: 'Year:int,Month:int,Day:int,Hour:int,Minute:int,Second:int,Millisecond:int,DayOfYear:int,Now:DateTime,Today:DateTime,UtcNow:DateTime,DaysInMonth:int,Parse:DateTime,Ticks:long',
    },
    CLOCKS,
    {
      name: 'TimeSpan',
      make: (a) =>
        new NetSpan(
          a.length === 1
            ? Number(a[0]) / 10000
            : a.length === 3
              ? (Number(a[0]) * 3600 + Number(a[1]) * 60 + Number(a[2])) * 1000
              : (Number(a[0]) * 86400 + Number(a[1]) * 3600 + Number(a[2]) * 60 + Number(a[3])) * 1000,
        ),
      is: (v) => v instanceof NetSpan,
      own: {
        FromSeconds: (n: unknown) => new NetSpan(Number(n) * 1000),
        FromMinutes: (n: unknown) => new NetSpan(Number(n) * 60000),
        FromHours: (n: unknown) => new NetSpan(Number(n) * 3600000),
        FromDays: (n: unknown) => new NetSpan(Number(n) * 86400000),
        FromMilliseconds: (n: unknown) => new NetSpan(Number(n)),
        Zero: new NetSpan(0),
      },
      gives: 'TotalSeconds:double,TotalMilliseconds:double,TotalMinutes:double,TotalHours:double,TotalDays:double,Days:int,Hours:int,Minutes:int,Seconds:int',
    },
    {
      name: 'Stopwatch',
      make: () => new Stopwatch(now),
      is: (v) => v instanceof Stopwatch,
      own: {
        StartNew: () => {
          const s = new Stopwatch(now);
          s.Start();
          return s;
        },
      },
      gives: 'ElapsedMilliseconds:long,Elapsed:TimeSpan,StartNew:Stopwatch',
    },
    {
      name: 'Guid',
      make: () => '00000000-0000-0000-0000-000000000000',
      is: (v) => typeof v === 'string',
      zero: () => '00000000-0000-0000-0000-000000000000',
      own: { Empty: '00000000-0000-0000-0000-000000000000', NewGuid: () => crypto.randomUUID() },
      gives: 'NewGuid:Guid',
    },
    { name: 'Environment', is: () => false, own: { NewLine: '\n', TickCount: 0 }, gives: 'NewLine:string,TickCount:int' },
    { name: 'Type', is: (v) => v instanceof NetTypeName },
    { name: 'CultureInfo', is: () => true, own: { InvariantCulture: null, CurrentCulture: null } },
    { name: 'NumberStyles', is: () => true, own: { Any: 511, Float: 167, Integer: 7 } },
    ...[
      'Exception',
      'ArgumentException',
      'ArgumentNullException',
      'ArgumentOutOfRangeException',
      'InvalidOperationException',
      'NotImplementedException',
      'NotSupportedException',
      'NullReferenceException',
      'IndexOutOfRangeException',
      'DivideByZeroException',
      'InvalidCastException',
      'FormatException',
      'KeyNotFoundException',
      'OverflowException',
      'ApplicationException',
      'RankException',
      'TimeoutException',
    ].map(ex),
    ...['Func', 'Action', 'Predicate', 'Comparison', 'Converter', 'Delegate', 'EventHandler'].map((name): HostType => ({ name, is: (v) => typeof v === 'function', make: (a) => a[0] })),
  ];
}
export { NetError };
