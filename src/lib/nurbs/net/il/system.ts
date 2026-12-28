/**
 * What plugins call of .NET whose answer depends on the types the call names (OfType, Cast,
 * Enum.Parse), on where the call stands, or that compiled code uses and scripts do not write:
 * the pieces of texts with {values} in them, tasks that are waited for, spans.
 */

import { type BinaryWriter, Culture, codeOf, MemoryStream, MORE_TYPES, Task, Thread } from '../more';
import {
  ARRAYS,
  canEach,
  compare,
  comparerOf,
  composite,
  convert,
  Dict,
  each,
  equal,
  fail,
  formatted,
  type HostType,
  hashOf,
  LINQ,
  List,
  makeEnum,
  member,
  Net,
  NetEnum,
  NetException,
  type NetSpan,
  NetThrow,
  NetTypeName,
  Pair,
  systemTypes,
  text,
  val,
} from '../runtime';
import { FLOWS, FlowWalker, walk } from './flow';
import { type Glue, type Special, sameDelegate, Walker } from './glue';
import type { Module, RT } from './types';
import { Boxed, IlObject, type MadeDelegate, MadeRef, Stopped, textAs } from './vm';

type Fn = (...a: unknown[]) => unknown;
type Cell = { v: unknown };
const plain =
  (f: Fn): Special =>
  () =>
    f;
const without = (a: unknown[]): unknown[] => a.filter((x) => !(x instanceof Culture) && x !== null && x !== undefined);
const loose = (a: readonly unknown[]): boolean => a.some((x) => (x instanceof NetEnum && x.type === 'StringComparison' && /IgnoreCase/.test(x.name)) || x === true);

/** Parts of a list as if it were one of its own (Span, ReadOnlySpan, Memory). */
export class Span extends Net {
  constructor(
    override readonly $n: string,
    readonly list: unknown[],
    readonly from = 0,
    readonly Length = list.length,
  ) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Span {
    return this;
  }
  $each(): unknown[] {
    return this.list.slice(this.from, this.from + this.Length);
  }
  get IsEmpty(): boolean {
    return this.Length === 0;
  }
  get Span(): Span {
    return this;
  }
  Slice(i: unknown, n?: unknown): Span {
    const size = n === undefined ? this.Length - Number(i) : Number(n);
    if (Number(i) < 0 || size < 0 || Number(i) + size > this.Length) fail('ArgumentOutOfRangeException', 'That part is not all there.');
    return new Span(this.$n, this.list, this.from + Number(i), size);
  }
  ToArray(): unknown[] {
    return this.$each().map(val);
  }
  CopyTo(to: unknown): void {
    const t = to as Span;
    for (const [i, x] of this.$each().entries()) t.list[t.from + i] = val(x);
  }
  Fill(v: unknown): void {
    for (let i = 0; i < this.Length; i++) this.list[this.from + i] = val(v);
  }
  $at(i: number): number {
    return i >= 0 && i < this.Length ? this.from + i : (fail('IndexOutOfRangeException', 'Index was outside the bounds of the array.') as never);
  }
  override ToString(): string {
    return this.list.every((x) => typeof x === 'string') ? this.$each().join('') : `System.${this.$n}[${this.Length}]`;
  }
}
/** The pieces of a text with values in it, as newer compilers put them together. */
export class Pieces extends Net {
  readonly $n = 'DefaultInterpolatedStringHandler';
  private s = '';
  override get $v(): boolean {
    return true;
  }
  override $copy(): Pieces {
    const p = new Pieces();
    p.s = this.s;
    return p;
  }
  AppendLiteral(v: unknown): void {
    this.s += text(v);
  }
  $formatted(t: RT | undefined, v: unknown, a?: unknown, b?: unknown): void {
    const width = typeof a === 'number' ? a : undefined;
    const format = typeof a === 'string' ? a : typeof b === 'string' ? b : undefined;
    this.s += formatted(format || !t ? v : textAs(t, v), format, width);
  }
  ToStringAndClear(): string {
    const t = this.s;
    this.s = '';
    return t;
  }
  override ToString(): string {
    return this.s;
  }
}
/** What runs a method that waits for others ("async"): nothing is ever left waiting here. */
export class Builder extends Net {
  private t = new Task();
  constructor(override readonly $n: string) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Builder {
    return this;
  }
  get Task(): Task {
    return this.t;
  }
  SetResult(v: unknown = null): void {
    this.t.$value = v;
    this.t.$done = true;
  }
  SetException(e: unknown): void {
    const x = e instanceof IlObject && e.$h instanceof NetException ? e.$h : e instanceof NetException ? e : new NetException('Exception', text(e));
    this.t.$error = Object.assign(new NetThrow(x), e instanceof IlObject ? { il: e } : {});
    this.t.$done = true;
  }
  SetStateMachine(_m: unknown): void {
    // It is where it is.
  }
}
/** An assembly as a value: what a plugin asks about itself. */
export class AssemblyValue extends Net {
  readonly $n = 'Assembly';
  constructor(readonly module: Module) {
    super();
  }
  get FullName(): string {
    return `${this.module.pe.name}, Version=${this.module.pe.version}`;
  }
  /** Where it believes itself to be: what came packed with the plugin is found beside it. */
  get Location(): string {
    return `/Plugins/${this.module.home || this.module.pe.name}/${this.module.pe.name}.dll`;
  }
  get CodeBase(): string {
    return `file://${this.Location}`;
  }
  GetName(): Net {
    return new AssemblyName(this.module.pe.name, this.module.pe.version);
  }
  GetManifestResourceNames(): string[] {
    return this.module.pe.resourceNames();
  }
  GetManifestResourceStream(name: unknown): MemoryStream | null {
    const b = this.module.pe.resource(text(name));
    return b ? new MemoryStream(b) : null;
  }
  GetCustomAttributes(..._a: unknown[]): unknown[] {
    return [];
  }
  override $eq(o: unknown): boolean {
    return o instanceof AssemblyValue && o.module === this.module;
  }
  override ToString(): string {
    return this.FullName;
  }
}
export class AssemblyName extends Net {
  readonly $n = 'AssemblyName';
  constructor(
    readonly Name: string,
    private readonly version: string,
  ) {
    super();
  }
  get Version(): unknown {
    return MORE_TYPES.find((t) => t.name === 'Version')?.make?.([this.version || '1.0.0.0'], []);
  }
  get FullName(): string {
    return `${this.Name}, Version=${this.version}`;
  }
}
/** Pictures and texts packed into a plugin (its Resources). */
export class Resources extends Net {
  readonly $n = 'ResourceManager';
  private had: Map<string, unknown> | null = null;
  constructor(
    private readonly name: string,
    private readonly module: Module | null,
  ) {
    super();
  }
  private all(): Map<string, unknown> {
    if (!this.had) {
      const b = this.module?.pe.resource(`${this.name}.resources`) ?? null;
      this.had = b ? readResources(b) : new Map();
    }
    return this.had;
  }
  GetObject(name: unknown, _culture?: unknown): unknown {
    return this.all().get(text(name)) ?? null;
  }
  GetString(name: unknown, _culture?: unknown): unknown {
    const v = this.all().get(text(name));
    return typeof v === 'string' ? v : null;
  }
  GetStream(name: unknown, _culture?: unknown): unknown {
    const v = this.all().get(text(name));
    return v instanceof Picture ? new MemoryStream(v.bytes) : v instanceof MemoryStream ? v : null;
  }
  IgnoreCase = false;
}
/** A picture as it stands in a file (an icon of a plugin's). */
export class Picture extends Net {
  readonly $n: string = 'Bitmap';
  constructor(readonly bytes: Uint8Array) {
    super();
  }
  get Width(): number {
    return this.bytes[0] === 0x89 ? new DataView(this.bytes.buffer, this.bytes.byteOffset).getUint32(16) : 24;
  }
  get Height(): number {
    return this.bytes[0] === 0x89 ? new DataView(this.bytes.buffer, this.bytes.byteOffset).getUint32(20) : 24;
  }
  Clone(..._a: unknown[]): Picture {
    return this;
  }
  Dispose(): void {
    // Nothing is held.
  }
}

/** Reads what .NET packs under names: texts as they are, pictures as the PNG, JPEG, GIF or BMP within them. */
export function readResources(b: Uint8Array): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 0;
  const seven = (): number => {
    let n = 0;
    for (let shift = 0; ; shift += 7) {
      const x = b[p++] as number;
      n |= (x & 127) << shift;
      if (x < 128) return n;
    }
  };
  const words = (how: string): string => {
    const n = seven();
    const s = new TextDecoder(how).decode(b.subarray(p, p + n));
    p += n;
    return s;
  };
  try {
    if (v.getUint32(0, true) !== 0xbeefcace) return out;
    p = 12 + v.getUint32(8, true);
    p += 4;
    const count = v.getInt32(p, true);
    const types = v.getInt32(p + 4, true);
    p += 8;
    const names: string[] = [];
    for (let i = 0; i < types; i++) names.push(words('utf-8'));
    p = (p + 7) & ~7;
    p += 4 * count;
    const at = Array.from({ length: count }, (_, i) => v.getInt32(p + 4 * i, true));
    p += 4 * count;
    const data = v.getInt32(p, true);
    p += 4;
    const start = p;
    const entries = at.map((o) => {
      p = start + o;
      const name = words('utf-16le');
      return { name, at: data + v.getInt32(p, true) };
    });
    const ends = [...entries.map((e) => e.at), b.length].sort((x, y) => x - y);
    for (const e of entries) {
      p = e.at;
      const kind = seven();
      const end = ends.find((x) => x > e.at) ?? b.length;
      if (kind === 1) out.set(e.name, words('utf-8'));
      else if (kind === 0) out.set(e.name, null);
      else if (kind === 2) out.set(e.name, b[p] !== 0);
      else if (kind === 8) out.set(e.name, v.getInt32(p, true));
      else if (kind === 13) out.set(e.name, v.getFloat64(p, true));
      else if (kind === 0x20 || kind === 0x21) {
        const bytes = b.slice(p + 4, p + 4 + v.getInt32(p, true));
        out.set(e.name, kind === 0x20 ? Array.from(bytes) : new MemoryStream(bytes));
      } else {
        const picture = pictureIn(b.subarray(p, end));
        out.set(e.name, picture ? new Picture(picture) : null);
      }
    }
  } catch {
    // What could be read is there.
  }
  return out;
}
/** The first picture in some bytes. */
function pictureIn(b: Uint8Array): Uint8Array | null {
  const marks: readonly (readonly number[])[] = [
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a],
    [0xff, 0xd8, 0xff],
    [0x47, 0x49, 0x46, 0x38],
  ];
  for (let i = 0; i < b.length - 8; i++) {
    for (const m of marks) if (m.every((x, k) => b[i + k] === x)) return b.slice(i);
    if (
      b[i] === 0x42 &&
      b[i + 1] === 0x4d &&
      i > 0 &&
      new DataView(b.buffer, b.byteOffset + i + 2, 4).getUint32(0, true) <= b.length - i &&
      new DataView(b.buffer, b.byteOffset + i + 2, 4).getUint32(0, true) > 54
    )
      return b.slice(i);
  }
  return null;
}

/** A type's short name as .NET gives it: Int32, List`1, Int32[]. */
const SHORT = (t: RT): string => {
  if (t.n === '[]') return `${SHORT(t.a[0] as RT)}[${','.repeat((t.dims ?? 1) - 1)}]`;
  const name = t.il ? t.il.short : t.n === '?' ? 'Nullable' : new NetTypeName(t).Name;
  return t.a.length && !isPrim(t.n) ? `${name}\`${t.a.length}` : name;
};
const isPrim = (n: string): boolean => new NetTypeName({ n, a: [] }).Name !== n;
const FULL = (t: RT): string =>
  t.n === '[]'
    ? `${FULL(t.a[0] as RT)}[]`
    : t.n === '?'
      ? `System.Nullable\`1[${FULL(t.a[0] as RT)}]`
      : isPrim(t.n)
        ? `System.${SHORT(t)}`
        : `${t.full}${t.a.length ? `[${t.a.map(FULL).join()}]` : ''}`;
const typeOfValue = (v: unknown): RT => (v as NetTypeName).t as RT;
/** Kinds of numbers a list of bytes is made of, for copying memory from one array to another. */
const BYTES: Readonly<Record<string, number>> = { byte: 1, sbyte: 1, bool: 1, char: 2, short: 2, ushort: 2, int: 4, uint: 4, float: 4, long: 8, ulong: 8, double: 8 };
function toBytes(list: readonly unknown[], kind: string): Uint8Array {
  const size = BYTES[kind] ?? 8;
  const b = new Uint8Array(size * list.length);
  const v = new DataView(b.buffer);
  for (const [i, x] of list.entries()) {
    const at = i * size;
    if (kind === 'double') v.setFloat64(at, Number(x), true);
    else if (kind === 'float') v.setFloat32(at, Number(x), true);
    else if (size === 8) v.setBigInt64(at, BigInt(x as number), true);
    else if (size === 4) v.setInt32(at, Number(x), true);
    else if (size === 2) v.setInt16(at, typeof x === 'string' ? x.charCodeAt(0) : Number(x), true);
    else v.setUint8(at, Number(x));
  }
  return b;
}
function fromBytes(b: Uint8Array, kind: string): unknown[] {
  const size = BYTES[kind] ?? 8;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return Array.from({ length: Math.floor(b.length / size) }, (_, i) => {
    const at = i * size;
    switch (kind) {
      case 'double':
        return v.getFloat64(at, true);
      case 'float':
        return v.getFloat32(at, true);
      case 'long':
        return Number(v.getBigInt64(at, true));
      case 'ulong':
        return Number(v.getBigUint64(at, true));
      case 'int':
        return v.getInt32(at, true);
      case 'uint':
        return v.getUint32(at, true);
      case 'short':
        return v.getInt16(at, true);
      case 'ushort':
        return v.getUint16(at, true);
      case 'char':
        return String.fromCharCode(v.getUint16(at, true));
      case 'sbyte':
        return v.getInt8(at);
      case 'bool':
        return v.getUint8(at) !== 0;
      default:
        return v.getUint8(at);
    }
  });
}
/** A way to make a thing of a type that is only known when the plugin runs. */
export class Maker extends Net {
  readonly $n = 'ConstructorInfo';
  constructor(
    private readonly t: RT,
    private readonly glue: Glue,
  ) {
    super();
  }
  get Name(): string {
    return '.ctor';
  }
  Invoke(...a: unknown[]): unknown {
    const given = Array.isArray(a.at(-1)) ? (a.at(-1) as unknown[]) : [];
    const { t, glue } = this;
    if (t.il) return glue.vm.makeNow(glue.u.layout(t), given);
    return glue.u.host(t.n)?.make?.(given, t.a) ?? fail('MissingMethodException', `${t.full} cannot be made here.`);
  }
}

/** Sorting parts of arrays, and arrays along with others. */
const sortArray: Fn = (a, ...rest) => {
  const list = a as unknown[];
  const items = Array.isArray(rest[0]) ? (rest.shift() as unknown[]) : null;
  let [from, n] = [0, list.length];
  if (typeof rest[0] === 'number') {
    from = rest.shift() as number;
    n = rest.shift() as number;
  }
  const how = comparerOf(rest[0]);
  const part = list.slice(from, from + n).map((x, i) => ({ x, y: items?.[from + i] }));
  part.sort((p, q) => how(p.x, q.x));
  for (const [i, p] of part.entries()) {
    list[from + i] = p.x;
    if (items) items[from + i] = p.y;
  }
};

export const SPECIALS = (print: (s: string) => void): Readonly<Record<string, Special>> => {
  const say =
    (end: string): Special =>
    (t) => {
      // A letter or a number is written as what it is; the first text may say where the others go.
      const kind = t.params[0];
      return (f = '', ...a) =>
        print(`${a.length ? composite(text(f), a) : Array.isArray(f) && f.every((c) => typeof c === 'string' && c.length === 1) ? f.join('') : kind ? textAs(kind, f) : text(f)}${end}`);
    };
  const made: Record<string, Special> = {
    '*.GetEnumerator': (_t, glue) => (o) => walk(glue, o),

    /* every object */
    'object.GetType': (_t, glue) => (o) => new NetTypeName(glue.typeOf(o)),
    'object.ToString': plain((o) => (o === null || o === undefined ? fail('NullReferenceException', 'Object reference not set to an instance of an object.') : text(o))),
    'object.ToString/1': plain((o, f) => (o instanceof NetEnum && typeof f === 'string' && /^d$/i.test(f) ? String(o.value) : text(o))),
    'object.Equals': plain((a, b) => equal(a, b)),
    'object.ReferenceEquals': plain((a, b) => a === b),
    'object.GetHashCode': plain((o) => codeOf(o)),
    'object.MemberwiseClone': plain((o) => {
      if (!(o instanceof IlObject)) return val(o);
      const c = o.$copy();
      return c;
    }),

    /* enumerations and types */
    'Enum.Parse': (t, glue) => (a, b, c) => {
      const [type, s, ig] = t.own.length ? [t.own[0] as RT, a, b] : [typeOfValue(a), b, c];
      return parseEnum(glue, type, text(s), ig === true) ?? fail('ArgumentException', `Requested value '${text(s)}' was not found.`);
    },
    'Enum.TryParse':
      (t, glue) =>
      (s, ...a) => {
        const v = parseEnum(glue, t.own[0] as RT, text(s), a[0] === true);
        (a.at(-1) as Cell).v = v ?? glue.u.enumValue(t.own[0] as RT, 0);
        return v !== null;
      },
    'Enum.GetValues': (t, glue) => (a) => membersOf(glue, t.own[0] ?? typeOfValue(a)),
    'Enum.GetNames': (t, glue) => (a) => membersOf(glue, t.own[0] ?? typeOfValue(a)).map((e) => e.name),
    'Enum.GetName': (t, glue) => (a, b) => {
      const [type, v] = t.own.length ? [t.own[0] as RT, a] : [typeOfValue(a), b];
      const n = v instanceof NetEnum ? v.value : Number(v);
      return membersOf(glue, type).find((e) => e.value === n)?.name ?? null;
    },
    'Enum.IsDefined': (t, glue) => (a, b) => {
      const [type, v] = t.own.length ? [t.own[0] as RT, a] : [typeOfValue(a), b];
      return membersOf(glue, type).some((e) => (typeof v === 'string' ? e.name === v : e.value === (v instanceof NetEnum ? v.value : Number(v))));
    },
    'Enum.ToObject': (_t, glue) => (a, b) => glue.u.enumValue(typeOfValue(a), Number(b instanceof Boxed ? b.host : b)),
    'Enum.HasFlag': plain((a, b) => (a as NetEnum).HasFlag(b)),
    'Enum.CompareTo': plain((a, b) => (a as NetEnum).CompareTo(b)),
    'Enum.GetUnderlyingType': (_t, glue) => () => new NetTypeName(glue.u.prim('int')),
    'Type.GetTypeFromHandle': plain((h) => h),
    'Type.GetType': (t, glue) => (a, b) => {
      if (!t.isStatic) return new NetTypeName(glue.typeOf(a));
      const name = text(a).split(',')[0]?.trim() ?? '';
      const own = glue.u.own(name);
      if (own) return new NetTypeName(glue.u.named(own.name));
      return glue.u.host(name.split('.').pop() ?? '') ? new NetTypeName(glue.u.named(name)) : b === true ? fail('TypeLoadException', `There is no type ${name} here.`) : null;
    },
    'Type.get_TypeHandle': plain((x) => x),
    'Type.op_Equality': plain((a, b) => sameType(a, b)),
    'Type.op_Inequality': plain((a, b) => !sameType(a, b)),
    'Type.Equals': plain((a, b) => sameType(a, b)),
    'Type.GetHashCode': plain((a) => hashOf(typeOfValue(a).key)),
    'Type.get_Name': plain((x) => SHORT(typeOfValue(x))),
    'Type.get_FullName': plain((x) => FULL(typeOfValue(x))),
    'Type.ToString': plain((x) => FULL(typeOfValue(x))),
    'Type.get_Namespace': plain((x) => typeOfValue(x).full.split('+')[0]?.split('.').slice(0, -1).join('.') ?? ''),
    'Type.get_Assembly': (_t, glue) => (x) => {
      const il = typeOfValue(x).il;
      const m = il?.asm ?? glue.u.modules[0];
      return m ? new AssemblyValue(m) : null;
    },
    'Type.get_IsEnum': (_t, glue) => (x) => glue.u.isEnum(typeOfValue(x)),
    'Type.get_IsValueType': plain((x) => typeOfValue(x).value),
    'Type.get_IsClass': plain((x) => !typeOfValue(x).value && !typeOfValue(x).il?.isInterface),
    'Type.get_IsInterface': plain((x) => typeOfValue(x).il?.isInterface ?? /^I[A-Z]/.test(typeOfValue(x).n)),
    'Type.get_IsAbstract': plain((x) => typeOfValue(x).il?.isAbstract ?? false),
    'Type.get_IsArray': plain((x) => typeOfValue(x).n === '[]'),
    'Type.get_IsPrimitive': plain((x) => BYTES[typeOfValue(x).n] !== undefined),
    'Type.get_IsGenericType': plain((x) => typeOfValue(x).a.length > 0),
    'Type.GetElementType': plain((x) => (typeOfValue(x).n === '[]' ? new NetTypeName(typeOfValue(x).a[0] as RT) : null)),
    'Type.GetGenericArguments': plain((x) => typeOfValue(x).a.map((a) => new NetTypeName(a))),
    'Type.get_BaseType': (_t, glue) => (x) => {
      const t = typeOfValue(x);
      if (!t.il) return t.n === 'object' ? null : new NetTypeName(glue.u.prim('object'));
      const l = glue.u.layout(t);
      return new NetTypeName(l.base?.t ?? l.root ?? glue.u.prim('object'));
    },
    'Type.IsAssignableFrom': (_t, glue) => (a, b) => (b === null ? false : assignable(glue, typeOfValue(b), typeOfValue(a))),
    'Type.IsAssignableTo': (_t, glue) => (a, b) => (b === null ? false : assignable(glue, typeOfValue(a), typeOfValue(b))),
    'Type.IsSubclassOf': (_t, glue) => (a, b) => !sameType(a, b) && assignable(glue, typeOfValue(a), typeOfValue(b)),
    'Type.IsInstanceOfType': (_t, glue) => (a, b) => glue.isInstance(b, typeOfValue(a)),
    'Type.GetTypeCode': (_t, glue) => (a) => glue.u.enumValue(glue.u.make('TypeCode', [], { value: true }), CODES[typeOfValue(a).n] ?? 1),
    'Type.GetProperties': plain(() => []),
    'Type.GetFields': plain(() => []),
    'Type.GetMethods': plain(() => []),
    'Type.GetInterfaces': plain(() => []),
    'Type.GetCustomAttributes': plain(() => []),
    'MemberInfo.get_Name': plain((x) => (x instanceof NetTypeName ? SHORT(typeOfValue(x)) : null)),
    'MemberInfo.GetCustomAttributes': plain(() => []),
    'MemberInfo.op_Equality': plain((a, b) => a === b),
    'Activator.CreateInstance':
      (t, glue) =>
      (a, ...b) => {
        const type = t.own[0] ?? typeOfValue(a);
        const given = t.own.length ? [] : Array.isArray(b[0]) ? (b[0] as unknown[]) : [];
        if (type.il) return type.value && !given.length ? glue.u.zero(type)() : glue.vm.makeNow(glue.u.layout(type), given);
        return type.value ? glue.outOf(type, glue.u.zero(type)()) : (glue.u.host(type.n)?.make?.(given, type.a) ?? fail('MissingMethodException', `${type.full} cannot be made here.`));
      },
    'Type.GetConstructor': (_t, glue) => (x) => {
      const type = typeOfValue(x);
      const has = type.il ? type.value || (type.il.byName.get('.ctor') ?? []).length > 0 : glue.u.host(type.n)?.make !== undefined;
      return has ? new Maker(type, glue) : null;
    },
    'Type.GetConstructors': (_t, glue) => (x) => [new Maker(typeOfValue(x), glue)],
    'Nullable.GetUnderlyingType': plain((x) => (typeOfValue(x).n === '?' ? new NetTypeName(typeOfValue(x).a[0] as RT) : null)),
    'Nullable.Compare': plain((a, b) => compare(a, b)),
    'Nullable.Equals': plain((a, b) => equal(a, b)),
    'Attribute.GetCustomAttribute': plain(() => null),
    'Convert.ChangeType': (_t, glue) => (v, x) => {
      const type = x instanceof NetTypeName ? (x.t as RT) : null;
      if (!type) return v;
      const raw = v instanceof Boxed ? v.host : v;
      if (type.n === 'string') return text(raw);
      if (type.n === 'bool') return convert.toBool(raw);
      if (glue.u.kind(type) === 'o' || glue.u.kind(type) === 'v') return raw;
      const n = convert.toNumber(raw);
      return glue.box(type)(glue.into(type, glue.u.kind(type) === 'f' ? n : convert.round(n)));
    },
    'Assembly.GetExecutingAssembly': (_t, glue) => () => executing(glue),
    'Assembly.GetCallingAssembly': (_t, glue) => () => executing(glue),
    'Assembly.GetEntryAssembly': (_t, glue) => () => executing(glue),
    'Assembly.GetAssembly': plain((x) => (typeOfValue(x).il ? new AssemblyValue((typeOfValue(x).il as NonNullable<RT['il']>).asm) : null)),
    'Assembly.op_Equality': plain((a, b) => equal(a, b)),
    'Assembly.op_Inequality': plain((a, b) => !equal(a, b)),
    'Assembly.GetTypes': (_t, glue) => (x) => [...(x as AssemblyValue).module.types.values()].filter((k) => k.name !== '<Module>').map((k) => new NetTypeName(glue.u.named(k.name))),
    'ResourceManager..ctor': plain(
      (name, a) =>
        new Resources(
          a instanceof AssemblyValue ? text(name) : name instanceof NetTypeName ? (name.t as RT).full : text(name),
          a instanceof AssemblyValue ? a.module : name instanceof NetTypeName ? ((name.t as RT).il?.asm ?? null) : null,
        ),
    ),

    /* text */
    'string.Equals': plain((a, b, how) => (how !== undefined && loose([how]) ? text(a).toLowerCase() === text(b).toLowerCase() && a !== null && b !== null : a === b)),
    'string.op_Equality': plain((a, b) => a === b),
    'string.op_Inequality': plain((a, b) => a !== b),
    'string.GetHashCode': plain((s) => hashOf(s as string)),
    'string.StartsWith': plain((s, x, ...a) => (loose(a) ? (s as string).toLowerCase().startsWith(text(x).toLowerCase()) : (s as string).startsWith(text(x)))),
    'string.EndsWith': plain((s, x, ...a) => (loose(a) ? (s as string).toLowerCase().endsWith(text(x).toLowerCase()) : (s as string).endsWith(text(x)))),
    'string.Contains': plain((s, x, ...a) => (loose(a) ? (s as string).toLowerCase().includes(text(x).toLowerCase()) : (s as string).includes(text(x)))),
    'string.IndexOf': plain((s, x, ...a) => {
      const [at, n] = a.filter((k): k is number => typeof k === 'number');
      const [whole, part] = loose(a) ? [(s as string).toLowerCase(), text(x).toLowerCase()] : [s as string, text(x)];
      const i = whole.indexOf(part, at ?? 0);
      return n !== undefined && i > (at ?? 0) + n - part.length ? -1 : i;
    }),
    'string.LastIndexOf': plain((s, x, ...a) => {
      const at = a.find((k): k is number => typeof k === 'number');
      const [whole, part] = loose(a) ? [(s as string).toLowerCase(), text(x).toLowerCase()] : [s as string, text(x)];
      return at === undefined ? whole.lastIndexOf(part) : whole.lastIndexOf(part, at - part.length + 1);
    }),
    'string.Compare': plain((a, b, ...how) => {
      if (typeof b === 'number') {
        // Parts of two texts: the text, where, the other, where, how much.
        const [x, i, y, j, n] = [a, b, ...how] as [string, number, string, number, number];
        return compare(x.slice(i, i + n), y.slice(j, j + n));
      }
      return loose(how) ? compare(text(a).toLowerCase(), text(b).toLowerCase()) : compare(a, b);
    }),
    'string.CompareOrdinal': plain((a, b) => ((a as string) < (b as string) ? -1 : a === b ? 0 : 1)),
    'string.Format': plain((...a) => {
      const b = without(a.slice(0, 1)).length || typeof a[0] === 'string' ? a : a.slice(1);
      return composite(text(b[0]), b.slice(1));
    }),
    'string.Join':
      (t) =>
      (s, ...a) => {
        const l = a.length === 1 && canEach(a[0]) && typeof a[0] !== 'string' ? each(a[0]) : a;
        const part = a.length === 3 && Array.isArray(a[0]) && typeof a[1] === 'number' ? (a[0] as unknown[]).slice(a[1] as number, (a[1] as number) + (a[2] as number)) : l;
        const of = t.own[0];
        return part.map((x) => (of ? textAs(of, x) : text(x))).join(text(s));
      },
    'string.Concat': (t) => {
      // Letters and numbers one after another, each as its type is written.
      const of = t.own[0];
      return (...a) => (a.length === 1 && canEach(a[0]) && typeof a[0] !== 'string' ? each(a[0]) : a).map((x) => (of ? textAs(of, x) : text(x))).join('');
    },
    'string.Intern': plain((s) => s),
    'string.Copy': plain((s) => s),
    'string.ToString': plain((s) => s),
    'string.ToUpper': plain((s) => (s as string).toUpperCase()),
    'string.ToLower': plain((s) => (s as string).toLowerCase()),
    'string.ToCharArray': plain((s, i = 0, n?: unknown) => (s as string).slice(i as number, n === undefined ? undefined : (i as number) + (n as number)).split('')),
    'string..ctor': plain((a, b, c) =>
      typeof a === 'string'
        ? a.repeat(Number(b ?? 1))
        : each(a)
            .slice(Number(b ?? 0), c === undefined ? undefined : Number(b) + Number(c))
            .join(''),
    ),
    'string.op_Implicit': plain((s) => new Span('ReadOnlySpan', (s as string).split(''))),
    'char.IsDigit/2': plain((s, i) => /\d/.test((s as string)[i as number] ?? '')),
    'char.IsLetter/2': plain((s, i) => /\p{L}/u.test((s as string)[i as number] ?? '')),
    'char.IsWhiteSpace/2': plain((s, i) => /\s/.test((s as string)[i as number] ?? '')),
    'char.IsControl': plain((c) => (c as string) < ' ' || c === '\x7f'),
    'char.IsSymbol': plain((c) => /^\p{S}$/u.test(text(c))),
    'char.IsSeparator': plain((c) => /^\p{Z}$/u.test(text(c))),
    'char.ToUpperInvariant': plain((c) => text(c).toUpperCase()),
    'char.ToLowerInvariant': plain((c) => text(c).toLowerCase()),
    'char.ToString': plain((c) => text(c)),
    'char.Parse': plain((s) => text(s)[0]),
    'nint.Zero': plain(() => 0),
    'nuint.Zero': plain(() => 0),
    'nint.Size': plain(() => 8),
    'nint..ctor': plain((n) => Number(n ?? 0)),
    'nint.op_Equality': plain((a, b) => Number(a) === Number(b)),
    'nint.op_Inequality': plain((a, b) => Number(a) !== Number(b)),
    'nint.op_Explicit': plain((a) => a),
    'nint.ToInt32': plain((a) => Number(a)),
    'nint.ToInt64': plain((a) => Number(a)),
    'char.ConvertFromUtf32': plain((n) => String.fromCodePoint(n as number)),
    'StringBuilder..ctor': plain((...a) => {
      const T_ = a.find((x) => typeof x === 'string');
      return BUILDER?.make?.(T_ === undefined ? [] : [T_], []);
    }),
    'StringBuilder.Append': (t) => {
      const first = t.params[0]?.n;
      if (t.params.length === 3)
        return (o, v, i, n) =>
          (o as { Append(v: unknown): unknown }).Append(
            typeof v === 'string'
              ? v.slice(i as number, (i as number) + (n as number))
              : each(v)
                  .slice(i as number, (i as number) + (n as number))
                  .join(''),
          );
      if (first === '[]') return (o, v) => (o as { Append(v: unknown): unknown }).Append(v === null ? '' : each(v).join(''));
      return (o, v, n) => (o as { Append(v: unknown, n?: unknown): unknown }).Append(textAs(t.params[0] as RT, v), n);
    },
    'StringBuilder.ToString/2': plain((o, i, n) => (o as Net).ToString().slice(i as number, (i as number) + (n as number))),
    'StringBuilder.get_Chars': plain((o, i) => (o as Net).ToString()[i as number]),
    'StringBuilder.set_Chars': plain((o, i, c) => (o as { $set(i: unknown, c: unknown): void }).$set(i, c)),
    'StringBuilder.AppendFormat': plain((o, ...a) =>
      (o as { Append(v: unknown): unknown }).Append(composite(text(typeof a[0] === 'string' ? a[0] : a[1]), typeof a[0] === 'string' ? a.slice(1) : a.slice(2))),
    ),
    'Guid..ctor': plain((...a) =>
      typeof a[0] === 'string' ? guid(a[0]) : Array.isArray(a[0]) ? guidOf(a[0] as number[]) : a.length === 11 ? guidParts(a as number[]) : '00000000-0000-0000-0000-000000000000',
    ),
    'Guid.Parse': plain((s) => guid(text(s))),
    'Guid.TryParse': plain((s, out) => {
      const ok = /^[({]?[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}[)}]?$/i.test(text(s).trim());
      (out as Cell).v = ok ? guid(text(s)) : '00000000-0000-0000-0000-000000000000';
      return ok;
    }),
    'Guid.ToString': plain((g, f) => (f === 'N' ? text(g).replaceAll('-', '') : f === 'B' ? `{${text(g)}}` : f === 'P' ? `(${text(g)})` : text(g))),
    'Guid.ToByteArray': plain((g) => {
      const h = text(g).replaceAll('-', '');
      const b = Array.from({ length: 16 }, (_, i) => Number.parseInt(h.slice(2 * i, 2 * i + 2), 16));
      return [b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6], ...b.slice(8)];
    }),
    'Guid.op_Equality': plain((a, b) => a === b),
    'Guid.op_Inequality': plain((a, b) => a !== b),
    'Guid.Equals': plain((a, b) => a === (b instanceof Boxed ? b.host : b)),
    'Guid.GetHashCode': plain((a) => hashOf(text(a))),
    'Guid.CompareTo': plain((a, b) => compare(text(a), text(b))),

    /* numbers */
    'decimal..ctor': plain((...a) => {
      if (a.length !== 5) return Number(a[0] ?? 0);
      const [lo, mid, hi, minus, scale] = a as [number, number, number, boolean, number];
      const v = ((hi >>> 0) * 2 ** 64 + (mid >>> 0) * 4294967296 + (lo >>> 0)) / 10 ** scale;
      return minus ? -v : v;
    }),
    'decimal.Round': plain((x, ...a) => convert.round(x, ...a)),
    'decimal.Floor': plain((x) => Math.floor(x as number)),
    'decimal.Ceiling': plain((x) => Math.ceil(x as number)),
    'decimal.Truncate': plain((x) => Math.trunc(x as number)),
    'decimal.Compare': plain((a, b) => compare(a, b)),
    'decimal.ToDouble': plain((x) => x),
    'decimal.ToInt32': plain((x) => Math.trunc(x as number)),
    ...Object.fromEntries(
      ['int', 'long', 'short', 'byte', 'sbyte', 'uint', 'ulong', 'ushort', 'float', 'double', 'decimal'].flatMap((n) => [
        [`${n}.ToString`, ((t) => (x, f) => (typeof f === 'string' && f ? formatted(x, f) : textAs(t.owner, x))) as Special],
        [`${n}.Equals`, plain((a, b) => a === (b instanceof Boxed ? (b.t.n === n ? b.host : null) : b))],
        [`${n}.GetHashCode`, plain((a) => codeOf(a))],
        [`${n}.CompareTo`, plain((a, b) => compare(a, b instanceof Boxed ? b.host : b))],
      ]),
    ),
    'Math.BigMul': plain((a, b) => (a as number) * (b as number)),
    'Random.NextBytes': plain((o, b) => {
      for (let i = 0; i < (b as unknown[]).length; i++) (b as unknown[])[i] = (o as { Next(n: number): number }).Next(256);
    }),
    'Random..ctor': plain((seed) => RANDOM?.make?.(seed === undefined ? [] : [seed], [])),

    /* arrays */
    'Array.Copy/3': plain((a, b, n) => copyPart(a, 0, b, 0, n)),
    'Array.Copy/5': plain(copyPart),
    'Array.ConstrainedCopy': plain(copyPart),
    'Array.Clear':
      (_t, glue) =>
      (a, i = 0, n?: unknown) => {
        const l = a as unknown[];
        const zero = glue.zeroOf(l);
        const to = n === undefined ? l.length : Number(i) + Number(n);
        if (to > l.length || Number(i) < 0) fail('IndexOutOfRangeException', 'Index was outside the bounds of the array.');
        for (let k = Number(i); k < to; k++) l[k] = zero();
      },
    'Array.Sort': plain(sortArray),
    'Array.Reverse': plain((a, i = 0, n?: unknown) => {
      const l = a as unknown[];
      const size = n === undefined ? l.length : Number(n);
      l.splice(Number(i), size, ...l.slice(Number(i), Number(i) + size).reverse());
    }),
    'Array.IndexOf': plain((a, v, i = 0, n?: unknown) => (a as unknown[]).findIndex((x, k) => k >= Number(i) && (n === undefined || k < Number(i) + Number(n)) && equal(x, v))),
    'Array.LastIndexOf': plain((a, v) => (a as unknown[]).findLastIndex((x) => equal(x, v))),
    'Array.BinarySearch': plain((a, v, how) => {
      const l = a as unknown[];
      const c = comparerOf(how);
      let [lo, hi] = [0, l.length - 1];
      while (lo <= hi) {
        const m = (lo + hi) >> 1;
        const d = c(l[m], v);
        if (d === 0) return m;
        if (d < 0) lo = m + 1;
        else hi = m - 1;
      }
      return ~lo;
    }),
    'Array.Resize': (t, glue) => (a, n) => {
      const cell = a as Cell;
      const of = t.own[0] as RT;
      const zero = glue.u.hostZero(of);
      const l = ((cell.v as unknown[] | null) ?? []).slice(0, Number(n));
      while (l.length < Number(n)) l.push(zero());
      cell.v = glue.typed(l, of);
    },
    'Array.Empty': (t, glue) => () => glue.typed([], t.own[0] as RT),
    'Array.CreateInstance': (_t, glue) => (type, n) => {
      const of = typeOfValue(type);
      const zero = glue.u.hostZero(of);
      return glue.typed(
        Array.from({ length: Number(n) }, () => zero()),
        of,
      );
    },
    'Array.Clone': (_t, glue) => (a) => glue.alike(a),
    'Array.CopyTo': plain((a, to, at = 0) => {
      for (const [i, x] of each(a).entries()) (to as unknown[])[Number(at) + i] = val(x);
    }),
    'Array.get_Length': plain((a) => (a as unknown[] | { Length: number } as { Length: number }).Length ?? (a as unknown[]).length),
    'Array.get_LongLength': plain((a) => (a as unknown[]).length),
    'Array.get_Rank': plain((a) => (Array.isArray(a) ? 1 : (a as { Rank: number }).Rank)),
    'Array.GetValue': plain((a, ...i) => (Array.isArray(a) ? (ARRAYS.GetValue as Fn)(a, ...i) : (a as { $get: Fn }).$get(...i))),
    'Array.SetValue': plain((a, v, ...i) => (Array.isArray(a) ? (ARRAYS.SetValue as Fn)(a, v, ...i) : (a as { $put(ix: unknown[], v: unknown): void }).$put(i, v))),
    'Array.FindLast': plain((a, f) => (a as unknown[]).findLast((x) => (f as Fn)(x)) ?? null),
    'Array.FindLastIndex': plain((a, f) => (a as unknown[]).findLastIndex((x) => (f as Fn)(x))),
    'Array.TrueForAll': plain((a, f) => (a as unknown[]).every((x) => (f as Fn)(x))),
    'Array.ConvertAll': (t, glue) => (a, f) =>
      glue.typed(
        (a as unknown[]).map((x) => (f as Fn)(x)),
        t.own[1] as RT,
      ),
    'Array.AsReadOnly': plain((a) => new List(a as unknown[])),
    'Buffer.BlockCopy': (_t, glue) => (a, i, b, j, n) => {
      const [from, to] = [a as unknown[], b as unknown[]];
      const [p, q] = [glue.elementOf(from)?.n ?? 'double', glue.elementOf(to)?.n ?? 'double'];
      const whole = toBytes(to, q);
      whole.set(toBytes(from, p).subarray(Number(i), Number(i) + Number(n)), Number(j));
      for (const [k, x] of fromBytes(whole, q).entries()) to[k] = x;
    },
    'Buffer.ByteLength': (_t, glue) => (a) => (a as unknown[]).length * (BYTES[glue.elementOf(a as unknown[])?.n ?? 'double'] ?? 8),
    'BitConverter.GetBytes': (t) => (v) => Array.from(toBytes([v], t.params[0]?.n ?? 'double')),
    'List.ToArray': (t, glue) => (l) => glue.typed(each(l).map(val), t.owner.a[0] ?? glue.u.prim('object')),
    'List.Sort/3': plain((l, i, n, how) => sortArray((l as List).$a, i, n, how)),
    'List.CopyTo/4': plain((l, i, to, at, n) => copyPart((l as List).$a, i, to, at, n)),
    'List.BinarySearch': plain((l, v, how) => (made['Array.BinarySearch'] as Special)(null as never, null as never)((l as List).$a, v, how)),
    'List.get_IsReadOnly': plain(() => false),
    'ICollection.get_IsReadOnly': plain((l) => Array.isArray(l)),
    'IList.get_IsReadOnly': plain((l) => Array.isArray(l)),
    'IList.get_IsFixedSize': plain((l) => Array.isArray(l)),
    'IList.Add': (t) => (l, v) => {
      (l as List).Add(v);
      return t.returns.n === 'void' ? undefined : (l as List).Count - 1;
    },
    'ArrayList.Add': plain((l, v) => {
      (l as List).Add(v);
      return (l as List).Count - 1;
    }),
    'ICollection.get_Count': plain((l) => (Array.isArray(l) ? l.length : member(l, 'Count'))),
    'IReadOnlyCollection.get_Count': plain((l) => (Array.isArray(l) ? l.length : member(l, 'Count'))),
    'IReadOnlyList.get_Count': plain((l) => (Array.isArray(l) ? l.length : member(l, 'Count'))),
    'ICollection.CopyTo': plain((l, to, at = 0) => {
      for (const [i, x] of each(l).entries()) (to as unknown[])[Number(at) + i] = val(x);
    }),
    'KeyValuePair.Deconstruct': plain((p, a, b) => {
      (a as Cell).v = (p as { Key: unknown }).Key;
      (b as Cell).v = (p as { Value: unknown }).Value;
    }),
    'SortedList.IndexOfKey': plain((d, k) => (d as Dict).Keys.IndexOf(k)),
    'SortedList.IndexOfValue': plain((d, k) => (d as Dict).Values.IndexOf(k)),
    'SortedList.GetKey': plain((d, i) => (d as Dict).Keys.$get(i)),
    'SortedList.GetByIndex': plain((d, i) => (d as Dict).Values.$get(i)),
    'SortedList.RemoveAt': plain((d, i) => (d as Dict).Remove((d as Dict).Keys.$get(i))),
    'Hashtable.get_Item': plain((d, k) => (d as Dict).GetValueOrDefault(k)),
    'IDictionary.get_Item': (t) => (d, k) => (t.owner.a.length ? (d as Dict).$get(k) : (d as Dict).GetValueOrDefault(k)),
    'ConcurrentBag.ToArray': plain((l) => each(l).map(val)),

    /* queries */
    'Enumerable.Min': (t) => extreme('Min', t.own[0] as RT | undefined),
    'Enumerable.Max': (t) => extreme('Max', t.own[0] as RT | undefined),
    'Enumerable.TryGetNonEnumeratedCount': plain((l, out) => {
      (out as Cell).v = Array.isArray(l) || l instanceof List ? each(l).length : 0;
      return Array.isArray(l) || l instanceof List;
    }),

    /* delegates */
    'Delegate.Combine': plain((...a) => combine(a.length === 1 && Array.isArray(a[0]) ? (a[0] as unknown[]) : a)),
    'Delegate.Remove': plain((a, b) => {
      if (a === null) return null;
      const all = partsOf(a);
      const out = partsOf(b);
      const i = all.findLastIndex((x) => sameDelegate(x, out[0]));
      return i < 0 ? a : combine([...all.slice(0, i), ...all.slice(i + out.length)]);
    }),
    'Delegate.op_Equality': plain((a, b) => sameDelegate(a, b)),
    'Delegate.op_Inequality': plain((a, b) => !sameDelegate(a, b)),
    'Delegate.get_Method': plain((f) => new MethodInfoValue(((f as MadeDelegate).$d?.method.name ?? '') as string)),
    'Delegate.get_Target': plain((f) => (f as MadeDelegate).$d?.target ?? null),
    'Delegate.GetInvocationList': plain((f) => partsOf(f)),
    'Delegate.DynamicInvoke': plain((f, a) => (f as Fn)(...((a as unknown[] | null) ?? []))),
    'MulticastDelegate.op_Equality': plain((a, b) => sameDelegate(a, b)),
    'MulticastDelegate.op_Inequality': plain((a, b) => !sameDelegate(a, b)),
    'RuntimeHelpers.GetHashCode': (_t, glue) => (o) => (o === null ? 0 : typeof o === 'object' ? glue.vm.numberOf(o as object) : hashOf(text(o))),
    'RuntimeHelpers.EnsureSufficientExecutionStack': plain(() => undefined),
    'RuntimeHelpers.GetSubArray': plain((a, r) => {
      const [from, n] = (r as Range_).$of((a as unknown[]).length);
      return (a as unknown[]).slice(from, from + n);
    }),
    'RuntimeHelpers.GetObjectValue': plain((o) => o),

    /* out to the person, and the clock */
    'Console.WriteLine': say('\n'),
    'Console.Write': say(''),
    'Console.get_Out': plain(() => new Out(print)),
    'Console.get_Error': plain(() => new Out(print)),
    'Console.ReadLine': plain(() => null),
    'Console.ReadKey': plain(() => null),
    'Debug.WriteLine': say('\n'),
    'Debug.Write': say(''),
    'Debug.Print': say('\n'),
    'Trace.WriteLine': say('\n'),
    'Trace.TraceError': say('\n'),
    'RhinoApp.WriteLine': say('\n'),
    'RhinoApp.Write': say(''),
    'Debug.Assert': plain(() => undefined),
    'Debug.Fail': plain(() => undefined),
    'Debug.Indent': plain(() => undefined),
    'Debug.Unindent': plain(() => undefined),
    'Stopwatch.GetTimestamp': (_t, glue) => () => Math.round(glue.vm.now() * 1000),
    'Stopwatch.get_ElapsedTicks': plain((s) => Math.round((s as { Elapsed: NetSpan }).Elapsed.ms * 10000)),
    'Environment.get_CurrentManagedThreadId': plain(() => 1),
    'Environment.get_ProcessorCount': plain(() => 1),
    'Environment.get_OSVersion': plain(() => new System_()),
    'Environment.get_Version': plain(() => MORE_TYPES.find((t) => t.name === 'Version')?.make?.(['7.0.0'], [])),
    'Environment.get_Is64BitProcess': plain(() => true),
    'Environment.get_Is64BitOperatingSystem': plain(() => true),
    'Environment.get_MachineName': plain(() => 'computer'),
    'Environment.get_UserName': plain(() => 'user'),
    'Environment.get_CurrentDirectory': plain(() => '/'),
    'Environment.get_StackTrace': plain(() => ''),
    'Environment.get_TickCount': (_t, glue) => () => Math.round(glue.vm.now()),
    'Environment.GetFolderPath': plain(() => '/'),
    'Environment.GetEnvironmentVariable': plain(() => null),
    'Environment.Exit': plain(() => {
      throw new Stopped('The plugin ended its work.');
    }),
    'Path.GetTempPath': plain(() => '/tmp/'),
    'Path.GetInvalidPathChars': plain(() => ['\0', '|', '"', '<', '>']),
    'Path.GetInvalidFileNameChars': plain(() => ['\0', '/', '\\', ':', '*', '?', '"', '<', '>', '|']),
    'Path.GetFullPath': plain((p) => p),
    'Path.GetRandomFileName': plain(() => `${Math.random().toString(36).slice(2, 10)}.tmp`),
    'Path.GetTempFileName': plain(() => `/tmp/${Math.random().toString(36).slice(2, 10)}.tmp`),
    'Path.GetPathRoot': plain((p) => /^([A-Za-z]:)?[\\/]*/.exec(text(p))?.[0] ?? ''),
    'BinaryWriter.Write': (t) => (o, v, i, n) => (o as BinaryWriter).$write(t.params[0]?.n ?? 'double', v, i, n),
    'IDisposable.Dispose': plain((o) => {
      const f = (o as { Dispose?: unknown }).Dispose;
      if (typeof f === 'function') f.call(o);
    }),
    'IComparable.CompareTo': plain((a, b) => compare(a instanceof Boxed ? a.host : a, b instanceof Boxed ? b.host : b)),
    'IEquatable.Equals': plain((a, b) => equal(a, b)),
    'IFormattable.ToString': plain((o, f) => formatted(o instanceof Boxed ? o.host : o, typeof f === 'string' ? f : undefined)),
    'IConvertible.ToDouble': plain((o) => convert.toNumber(o instanceof Boxed ? o.host : o)),
    'IConvertible.ToInt32': plain((o) => convert.round(convert.toNumber(o instanceof Boxed ? o.host : o))),
    'IConvertible.ToString': plain((o) => text(o)),
    'ICloneable.Clone': (_t, glue) => (o) => (Array.isArray(o) ? glue.alike(o) : ((member(o, 'Clone') as Fn | undefined)?.() ?? val(o))),
    'IEqualityComparer.Equals': plain((c, a, b) => comparerSame(c, a, b)),
    'IEqualityComparer.GetHashCode': plain((c, a) => ((c as { GetHashCode: Fn }).GetHashCode(a) as number) ?? 0),
    'IComparer.Compare': plain((c, a, b) => comparerOf(c)(a, b)),

    /* pieces of text, tasks and spans */
    'DefaultInterpolatedStringHandler..ctor': plain(() => new Pieces()),
    'DefaultInterpolatedStringHandler.AppendFormatted': (t) => (o, v, a, b) => (o as Pieces).$formatted(t.own[0] ?? t.params[0], v, a, b),
    'AsyncTaskMethodBuilder.Create': plain(() => new Builder('AsyncTaskMethodBuilder')),
    'AsyncVoidMethodBuilder.Create': plain(() => new Builder('AsyncVoidMethodBuilder')),
    'AsyncValueTaskMethodBuilder.Create': plain(() => new Builder('AsyncValueTaskMethodBuilder')),
    'Span..ctor': plain((l, i, n) => new Span('Span', l as unknown[], i === undefined ? 0 : Number(i), n === undefined ? ((l as unknown[] | null)?.length ?? 0) : Number(n))),
    'ReadOnlySpan..ctor': plain((l, i, n) => new Span('ReadOnlySpan', l as unknown[], i === undefined ? 0 : Number(i), n === undefined ? ((l as unknown[] | null)?.length ?? 0) : Number(n))),
    'Span.op_Implicit': plain((l) => (l instanceof Span ? l : new Span('Span', (l as unknown[] | null) ?? []))),
    'ReadOnlySpan.op_Implicit': plain((l) => (l instanceof Span ? l : new Span('ReadOnlySpan', (l as unknown[] | null) ?? []))),
    'MemoryExtensions.AsSpan': plain((l, i = 0, n?: unknown) => {
      const all = typeof l === 'string' ? l.split('') : ((l as unknown[] | null) ?? []);
      return new Span('Span', all, Number(i), n === undefined ? all.length - Number(i) : Number(n));
    }),
    'Index..ctor': plain((i, end) => new Index_(Number(i), end === true)),
    'Index.op_Implicit': plain((i) => new Index_(Number(i), false)),
    'Index.GetOffset': plain((x, n) => ((x as Index_).end ? Number(n) - (x as Index_).i : (x as Index_).i)),
    'Range..ctor': plain((a, b) => new Range_(a as Index_, b as Index_)),
    'Range.get_All': plain(() => new Range_(new Index_(0, false), new Index_(0, true))),
    'Range.StartAt': plain((a) => new Range_(a as Index_, new Index_(0, true))),
    'Range.EndAt': plain((a) => new Range_(new Index_(0, false), a as Index_)),
    'Thread.get_CurrentThread': plain(() => HERE),
    'CultureInfo.get_CurrentCulture': plain(() => new Culture()),
    'Exception.get_Message': plain((e) => (e as { Message: string }).Message),
    'Exception.get_InnerException': plain((e) => (e as NetException).InnerException),
    'Exception.get_StackTrace': plain((e) => (e as NetException).StackTrace),
    'Exception.get_Source': plain(() => ''),
    'Exception.set_Source': plain(() => undefined),
    'Exception.get_Data': plain((e) => ((e as { $data?: Dict }).$data ??= new Dict())),
    'Exception.get_TargetSite': plain(() => null),
    'Exception.GetBaseException': plain((e) => {
      let x = e as NetException;
      while (x.InnerException) x = x.InnerException;
      return x;
    }),
    'Exception.ToString': plain((e) => text(e)),
  };
  for (const [k, f] of Object.entries(FLOWS)) for (const of of ['Enumerable', 'ParallelEnumerable', 'Queryable']) made[`${of}.${k}`] = f;
  for (const b of ['AsyncTaskMethodBuilder', 'AsyncVoidMethodBuilder', 'AsyncValueTaskMethodBuilder']) {
    made[`${b}.Start`] = (_t, glue) => (_o, machine) => {
      moveOn(glue, (machine as Cell).v);
    };
    // (A wait never happens: whatever is waited for is done already.)
    made[`${b}.AwaitUnsafeOnCompleted`] = (_t, glue) => (_o, _a, machine) => {
      moveOn(glue, (machine as Cell).v);
    };
    made[`${b}.AwaitOnCompleted`] = made[`${b}.AwaitUnsafeOnCompleted`] as Special;
  }
  for (const s of ['Span', 'ReadOnlySpan'])
    made[`${s}.get_Item`] = (t, glue) => {
      const of = (t.returns.a[0] ?? t.owner.a[0]) as RT;
      return (o, i) => {
        const p = o as Span;
        const at = p.$at(Number(i));
        if (glue.u.isInPlace(of)) return p.list[at];
        return new MadeRef(
          () => glue.into(of, p.list[at]),
          (v) => {
            p.list[at] = glue.outOf(of, v);
          },
        );
      };
    };
  // An assembly goes by its longer name, not to be taken for another kind of thing called so.
  for (const [k, f] of Object.entries(made)) if (k.startsWith('Assembly.')) made[`Reflection.${k}`] = f;
  return made;
};
const moveOn = (glue: Glue, machine: unknown): void => {
  if (!(machine instanceof IlObject)) return;
  glue.vm.callByName(machine, 'MoveNext', []);
};
const HERE = new Thread();
export class Index_ extends Net {
  readonly $n = 'Index';
  constructor(
    readonly i: number,
    readonly end: boolean,
  ) {
    super();
  }
  get Value(): number {
    return this.i;
  }
  get IsFromEnd(): boolean {
    return this.end;
  }
}
export class Range_ extends Net {
  readonly $n = 'Range';
  constructor(
    readonly Start: Index_,
    readonly End: Index_,
  ) {
    super();
  }
  $of(n: number): [number, number] {
    const [a, b] = [this.Start, this.End].map((x) => (x.end ? n - x.i : x.i)) as [number, number];
    if (a < 0 || b < a || b > n) fail('ArgumentOutOfRangeException', 'That part is not all there.');
    return [a, b - a];
  }
}
export class System_ extends Net {
  readonly $n = 'OperatingSystem';
  get Platform(): NetEnum {
    return new NetEnum('PlatformID', 'Unix', 4);
  }
  get VersionString(): string {
    return 'NURBS Studio';
  }
  override ToString(): string {
    return 'NURBS Studio';
  }
}
export class Out extends Net {
  readonly $n = 'TextWriter';
  constructor(private readonly print: (s: string) => void) {
    super();
  }
  Write(v: unknown = '', ...a: unknown[]): void {
    this.print(a.length ? composite(text(v), a) : text(v));
  }
  WriteLine(v: unknown = '', ...a: unknown[]): void {
    this.print(`${a.length ? composite(text(v), a) : text(v)}\n`);
  }
  Flush(): void {
    // It is out already.
  }
}
export class MethodInfoValue extends Net {
  readonly $n = 'MethodInfo';
  constructor(readonly Name: string) {
    super();
  }
}
const comparerSame = (how: unknown, a: unknown, b: unknown): boolean => {
  const own = (how as { $call?: Fn }).$call;
  return Boolean(typeof own === 'function' ? own.call(how, 'Equals', a, b) : (how as { Equals: Fn }).Equals(a, b));
};
const partsOf = (f: unknown): MadeDelegate[] => (f === null || f === undefined ? [] : [...((f as MadeDelegate).$all ?? [f as MadeDelegate])]);
function combine(list: readonly unknown[]): MadeDelegate | null {
  const all = list.flatMap(partsOf);
  if (all.length < 2) return all[0] ?? null;
  const f: MadeDelegate = (...a) => {
    let v: unknown;
    for (const g of all) v = g(...a);
    return v;
  };
  f.$all = all;
  return f;
}
const copyPart: Fn = (a, i, b, j, n) => {
  const [from, to] = [a as unknown[], b as unknown[]];
  const [p, q, k] = [Number(i), Number(j), Number(n)];
  if (p < 0 || q < 0 || k < 0 || p + k > from.length || q + k > to.length) fail('ArgumentException', 'There is not so much from there on.');
  const part = from.slice(p, p + k);
  for (let x = 0; x < k; x++) to[q + x] = val(part[x]);
};
/** The least and the greatest: nothing at all is an error for numbers, as in .NET. */
const extreme = (name: 'Min' | 'Max', _of: RT | undefined): Fn => {
  const f = LINQ[name] as (l: unknown[], ...a: unknown[]) => unknown;
  return (l, ...a) => f(each(l), ...a);
};
const sameType = (a: unknown, b: unknown): boolean => {
  if (!(a instanceof NetTypeName) || !(b instanceof NetTypeName)) return a === b;
  const [p, q] = [a.t as RT, b.t as RT];
  return p === q || (p.n === q.n && p.a.length === q.a.length && p.a.every((x, i) => x.n === (q.a[i] as RT).n));
};
function assignable(glue: Glue, from: RT, to: RT): boolean {
  if (from === to || to.n === 'object') return true;
  if (from.il) {
    const l = glue.u.layout(from);
    return glue.u.isA(l, to) || (l.root !== null && (l.root === to || glue.standsFor(l.root.n, to.n)));
  }
  return from.n === to.n || glue.standsFor(from.n, to.n);
}
function membersOf(glue: Glue, t: RT): NetEnum[] {
  if (t.il)
    return t.il.fields
      .filter((f) => f.isLiteral)
      .map((f) => glue.u.enumValue(t, Number(glue.u.literal(f) ?? 0)))
      .sort((a, b) => a.value - b.value);
  return Object.values(glue.u.host(t.n)?.own ?? {}).filter((x): x is NetEnum => x instanceof NetEnum);
}
function parseEnum(glue: Glue, t: RT, s: string, ignore: boolean): NetEnum | null {
  if (/^-?\d+$/.test(s.trim())) return glue.u.enumValue(t, Number(s));
  const all = membersOf(glue, t);
  let v = 0;
  for (const part of s.split(',').map((x) => x.trim())) {
    const hit = all.find((e) => e.name === part) ?? (ignore ? all.find((e) => e.name.toLowerCase() === part.toLowerCase()) : undefined);
    if (!hit) return null;
    v |= hit.value;
  }
  return glue.u.enumValue(t, v);
}
const executing = (glue: Glue): AssemblyValue | null => {
  const m = glue.vm.top?.code.module ?? glue.u.modules[0];
  return m ? new AssemblyValue(m) : null;
};
const guid = (s: string): string => {
  const h = s
    .trim()
    .replace(/[^0-9a-f]/gi, '')
    .toLowerCase();
  return h.length === 32 ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : (fail('FormatException', `"${s}" is no Guid.`) as never);
};
const hex = (n: number, w: number): string => (n < 0 ? n + 2 ** (w * 4) : n).toString(16).padStart(w, '0').slice(-w);
const guidParts = (a: readonly number[]): string =>
  guid(
    `${hex(a[0] as number, 8)}${hex(a[1] as number, 4)}${hex(a[2] as number, 4)}${a
      .slice(3)
      .map((x) => hex(x, 2))
      .join('')}`,
  );
const guidOf = (b: readonly number[]): string => guid([3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15].map((i) => hex(b[i] ?? 0, 2)).join(''));
const CODES: Readonly<Record<string, number>> = {
  bool: 3,
  char: 4,
  sbyte: 5,
  byte: 6,
  short: 7,
  ushort: 8,
  int: 9,
  uint: 10,
  long: 11,
  ulong: 12,
  float: 13,
  double: 14,
  decimal: 15,
  DateTime: 16,
  string: 18,
};

/** Types only compiled code names, and those that scripts have as something else. */
export const MORE: readonly HostType[] = [
  ...MORE_TYPES,
  { name: 'Enumerator', is: (v) => v instanceof Walker || v instanceof FlowWalker, zero: () => null },
  { name: 'DictionaryEntry', is: (v) => v instanceof Pair, zero: () => new Pair(null, null), make: (a) => new Pair(a[0], a[1]) },
  { name: 'KeyCollection', is: (v) => v instanceof List },
  { name: 'ValueCollection', is: (v) => v instanceof List },
  { name: 'Boolean', is: (v) => typeof v === 'boolean' },
  { name: 'Enum', is: (v) => v instanceof NetEnum },
  { name: 'ValueType', is: (v) => v instanceof Net && v.$v },
  { name: 'Type', is: (v) => v instanceof NetTypeName, own: { EmptyTypes: [] } },
  { name: 'MemberInfo', is: (v) => v instanceof NetTypeName || v instanceof MethodInfoValue },
  { name: 'MethodInfo', is: (v) => v instanceof MethodInfoValue },
  { name: 'MethodBase', is: (v) => v instanceof MethodInfoValue },
  { name: 'Assembly', is: (v) => v instanceof AssemblyValue },
  { name: 'Reflection.Assembly', is: (v) => v instanceof AssemblyValue },
  { name: 'AssemblyName', is: (v) => v instanceof AssemblyName },
  { name: 'ResourceManager', is: (v) => v instanceof Resources },
  { name: 'Activator', is: () => false },
  { name: 'ConstructorInfo', is: (v) => v instanceof Maker },
  { name: 'Attribute', is: () => false, make: () => null },
  { name: 'Nullable', is: () => false },
  { name: 'Buffer', is: () => false },
  { name: 'RuntimeHelpers', is: () => false },
  { name: 'MemoryExtensions', is: () => false },
  { name: 'Trace', is: () => false },
  { name: 'ParallelEnumerable', is: () => false, own: Object.fromEntries(Object.entries(LINQ).map(([k, f]) => [k, (l: unknown, ...a: unknown[]) => f(each(l), ...a)])) },
  { name: 'ParallelQuery', is: canEach },
  { name: 'IQueryable', is: canEach },
  { name: 'Lookup', is: canEach },
  { name: 'Index', is: (v) => v instanceof Index_, zero: () => new Index_(0, false) },
  { name: 'Range', is: (v) => v instanceof Range_, zero: () => new Range_(new Index_(0, false), new Index_(0, false)) },
  { name: 'Span', is: (v) => v instanceof Span, zero: () => new Span('Span', []), own: { Empty: new Span('Span', []) } },
  { name: 'ReadOnlySpan', is: (v) => v instanceof Span, zero: () => new Span('ReadOnlySpan', []), own: { Empty: new Span('ReadOnlySpan', []) } },
  { name: 'Memory', is: (v) => v instanceof Span, zero: () => new Span('Memory', []) },
  { name: 'ReadOnlyMemory', is: (v) => v instanceof Span, zero: () => new Span('ReadOnlyMemory', []) },
  { name: 'DefaultInterpolatedStringHandler', is: (v) => v instanceof Pieces, zero: () => new Pieces() },
  ...['AsyncTaskMethodBuilder', 'AsyncVoidMethodBuilder', 'AsyncValueTaskMethodBuilder'].map((n): HostType => ({ name: n, is: (v) => v instanceof Builder, zero: () => new Builder(n) })),
  ...['TaskAwaiter', 'ValueTaskAwaiter', 'ConfiguredTaskAwaitable', 'ConfiguredTaskAwaiter', 'YieldAwaitable', 'YieldAwaiter', 'ConfiguredValueTaskAwaitable'].map(
    (n): HostType => ({ name: n, is: (v) => v instanceof Task, zero: () => Task.of(null) }),
  ),
  { name: 'IAsyncStateMachine', is: (v) => v instanceof IlObject },
  { name: 'INotifyCompletion', is: (v) => v instanceof Task },
  { name: 'ICriticalNotifyCompletion', is: (v) => v instanceof Task },
  { name: 'StringBuilder', is: (v) => v instanceof Net && v.$n === 'StringBuilder' },
  { name: 'OperatingSystem', is: (v) => v instanceof System_ },
  { name: 'RuntimeTypeHandle', is: (v) => v instanceof NetTypeName, zero: () => null },
  { name: 'RuntimeFieldHandle', is: () => true, zero: () => null },
  { name: 'RuntimeMethodHandle', is: () => true, zero: () => null },
  makeEnum(
    'TypeCode',
    ['Empty', 'Object', 'DBNull', 'Boolean', 'Char', 'SByte', 'Byte', 'Int16', 'UInt16', 'Int32', 'UInt32', 'Int64', 'UInt64', 'Single', 'Double', 'Decimal', 'DateTime', 'String'],
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18],
  ),
  makeEnum('PlatformID', ['Win32S', 'Win32Windows', 'Win32NT', 'WinCE', 'Unix', 'Xbox', 'MacOSX']),
  makeEnum('SpecialFolder', ['Desktop', 'Programs', 'MyDocuments', 'ApplicationData', 'LocalApplicationData', 'UserProfile'], [0, 2, 5, 26, 28, 40]),
  ...[
    'SystemException',
    'ArithmeticException',
    'IOException',
    'FileNotFoundException',
    'DirectoryNotFoundException',
    'EndOfStreamException',
    'UnauthorizedAccessException',
    'AggregateException',
    'OperationCanceledException',
    'TaskCanceledException',
    'MissingMethodException',
    'MissingFieldException',
    'MissingMemberException',
    'ObjectDisposedException',
    'PlatformNotSupportedException',
    'InsufficientExecutionStackException',
    'StackOverflowException',
    'OutOfMemoryException',
    'TypeLoadException',
    'InvalidDataException',
    'WebException',
    'HttpRequestException',
    'SecurityException',
    'AmbiguousMatchException',
    'TargetInvocationException',
    'ThreadAbortException',
  ].map((name): HostType => ({ name, make: (a) => new NetException(name, a[0], a[1]), is: (v) => v instanceof NetException && v.kind === name })),
];
const BASE = systemTypes(
  () => Date.now(),
  () => undefined,
);
const BUILDER = BASE.find((t) => t.name === 'StringBuilder');
const RANDOM = BASE.find((t) => t.name === 'Random');
