/**
 * JSON for plugins, under the three names it goes by there: .NET's own serializers and the one
 * by Newtonsoft that comes with Rhino.  A plugin's own types are written out by their properties
 * and made from them again; what has no type becomes a dictionary, or a JObject.
 */
import { canEach, Dict, each, fail, type HostType, List, makeEnum, Net, NetDate, NetEnum, text } from '../runtime';
import type { Glue, Special } from './glue';
import type { Layout, RT } from './types';
import { Boxed, IlObject } from './vm';

/** A piece of JSON that can be asked for its parts (JObject, JArray, JValue). */
export class Token extends Net {
  constructor(readonly v: unknown) {
    super();
  }
  get $n(): string {
    return Array.isArray(this.v) ? 'JArray' : this.v !== null && typeof this.v === 'object' ? 'JObject' : 'JValue';
  }
  static of(v: unknown): Token | null {
    return v === undefined ? null : new Token(v);
  }
  $get(k: unknown): Token | null {
    if (Array.isArray(this.v)) return Token.of(this.v[Number(k)]) ?? (fail('ArgumentOutOfRangeException', `There are ${this.v.length} entries.`) as never);
    return Token.of((this.v as Record<string, unknown> | null)?.[text(k)]);
  }
  $set(k: unknown, v: unknown): void {
    (this.v as Record<string, unknown>)[text(k)] = v instanceof Token ? v.v : plainOf(v);
  }
  $each(): unknown[] {
    if (Array.isArray(this.v)) return this.v.map((x) => new Token(x));
    return Object.entries((this.v ?? {}) as object).map(([k, x]) => new Property(k, x));
  }
  get Count(): number {
    return this.$each().length;
  }
  get HasValues(): boolean {
    return this.Count > 0;
  }
  get Type(): NetEnum {
    const x = this.v;
    const kind =
      x === null
        ? ['Null', 10]
        : Array.isArray(x)
          ? ['Array', 2]
          : typeof x === 'object'
            ? ['Object', 1]
            : typeof x === 'string'
              ? ['String', 8]
              : typeof x === 'boolean'
                ? ['Boolean', 9]
                : Number.isInteger(x)
                  ? ['Integer', 6]
                  : ['Float', 7];
    return new NetEnum('JTokenType', kind[0] as string, kind[1] as number);
  }
  /** By a way through it: "a.b[0]". */
  SelectToken(way: unknown): Token | null {
    let at: unknown = this.v;
    for (const p of text(way)
      .replace(/^\$\.?/, '')
      .matchAll(/[^.[\]]+/g))
      at = (at as Record<string, unknown> | null | undefined)?.[p[0].replace(/^'(.*)'$/, '$1')];
    return Token.of(at);
  }
  ContainsKey(k: unknown): boolean {
    return this.v !== null && typeof this.v === 'object' && text(k) in (this.v as object);
  }
  TryGetValue(k: unknown, out: unknown): boolean {
    const has = this.ContainsKey(k);
    (out as { v: unknown }).v = has ? this.$get(k) : null;
    return has;
  }
  Property(k: unknown): Property | null {
    return this.ContainsKey(k) ? new Property(text(k), (this.v as Record<string, unknown>)[text(k)]) : null;
  }
  Properties(): unknown[] {
    return Array.isArray(this.v) ? [] : this.$each();
  }
  Children(): unknown[] {
    return this.$each();
  }
  Values(): unknown[] {
    return Array.isArray(this.v) ? this.$each() : Object.values((this.v ?? {}) as object).map((x) => new Token(x));
  }
  Add(...a: unknown[]): void {
    if (Array.isArray(this.v)) this.v.push(a[0] instanceof Token ? a[0].v : plainOf(a[0]));
    else this.$set(a[0] instanceof Property ? a[0].Name : a[0], a[0] instanceof Property ? a[0].Value : a[1]);
  }
  Remove(k: unknown): boolean {
    const had = this.ContainsKey(k);
    if (had) delete (this.v as Record<string, unknown>)[text(k)];
    return had;
  }
  override ToString(...a: unknown[]): string {
    if (typeof this.v === 'string') return this.v;
    if (this.v === null) return '';
    const flat = a[0] instanceof NetEnum && a[0].name === 'None';
    return typeof this.v === 'object' ? JSON.stringify(this.v, null, flat ? 0 : 2) : text(this.v);
  }
}
export class Property extends Net {
  readonly $n = 'JProperty';
  constructor(
    readonly Name: string,
    private readonly x: unknown,
  ) {
    super();
  }
  get Key(): string {
    return this.Name;
  }
  get Value(): Token {
    return new Token(this.x);
  }
}

const HIDDEN = new Set(['EqualityContract']);
/** A whole number of a type that has a point: Newtonsoft writes 2.0 for it. */
class Real {
  constructor(readonly n: number) {}
}
const POINTED = new Set(['double', 'float', 'decimal']);
/** A thing as plain values: lists, objects by their properties, dictionaries by their keys. `t` is what it was declared as, for those that want numbers told apart. */
export function plainOf(v: unknown, seen: readonly unknown[] = [], t?: RT): unknown {
  const x = v instanceof Boxed ? v.host : v;
  if (x === null || x === undefined) return null;
  if (typeof x === 'bigint') return Number(x);
  if (typeof x === 'number' && t && Number.isInteger(x) && POINTED.has((v instanceof Boxed ? v.t : t.n === '?' ? (t.a[0] as RT) : t).n)) return new Real(x);
  if (typeof x !== 'object') return typeof x === 'function' ? null : x;
  if (x instanceof Token) return x.v;
  if (x instanceof NetEnum) return x.value;
  if (x instanceof NetDate)
    return new Date(x.ms)
      .toISOString()
      .replace(/\.000Z$/, '')
      .replace(/Z$/, '');
  if (seen.length > 60 || seen.includes(x)) return fail('InvalidOperationException', 'The thing holds itself: it cannot be written as JSON.');
  const next = [...seen, x];
  if (x instanceof Dict) return Object.fromEntries((x.$each() as { Key: unknown; Value: unknown }[]).map((p) => [text(p.Key), plainOf(p.Value, next, t && (t.a[1] ?? t))]));
  if (x instanceof IlObject) {
    if (x.$each) return x.$each().map((y) => plainOf(y, next, t));
    const out: Record<string, unknown> = {};
    for (let l: Layout | null = x.$l; l; l = l.base) {
      for (const [name, list] of l.type.byName) {
        const m = name.startsWith('get_') ? list.find((y) => !y.sig.params.length && !y.isStatic) : undefined;
        const key = name.slice(4);
        if (m && !(key in out) && !HIDDEN.has(key) && isPublic(l, m.row)) out[key] = plainOf(x.$call(name), next, t && x.$vm.u.resolve(m.sig.returns, l.type.asm, l.t.a, []));
      }
      for (const f of l.type.fields) {
        if (f.isStatic || f.isLiteral || f.name in out || (l.type.asm.pe.cell(4, f.row, 0) & 7) !== 6) continue;
        const of = x.$vm.u.resolve(f.sig, l.type.asm, l.t.a, []);
        out[f.name] = plainOf(x.$vm.glue.outOf(of, x.$f[l.place.get(f.row) as number]), next, t && of);
      }
    }
    return out;
  }
  if (canEach(x)) return each(x).map((y) => plainOf(y, next, t && (t.a[0] ?? t)));
  // One of the app's own: a point by its X, Y and Z.
  const out: Record<string, unknown> = {};
  for (let p: object | null = x; p && p !== Net.prototype && p !== Object.prototype; p = Object.getPrototypeOf(p))
    for (const k of Object.getOwnPropertyNames(p)) {
      if (!/^[A-Z]/.test(k) || k in out) continue;
      const y = (x as Record<string, unknown>)[k];
      if (typeof y !== 'function' && (y === null || typeof y !== 'object')) out[k] = y;
    }
  return out;
}
const isPublic = (l: Layout, row: number): boolean => (l.type.asm.pe.cell(6, row, 2) & 7) === 6;

const LISTS = new Set(['List', 'IList', 'IEnumerable', 'ICollection', 'IReadOnlyList', 'IReadOnlyCollection', 'HashSet', 'Queue', 'Stack']);
const DICTS = new Set(['Dictionary', 'IDictionary', 'IReadOnlyDictionary', 'SortedDictionary']);
/** Plain values as something of a type; `loose` says what an object without a type becomes. */
export function madeFrom(glue: Glue, v: unknown, t: RT, loose: (v: unknown) => unknown): unknown {
  const { u } = glue;
  if (t.n === '?') return v === null ? null : madeFrom(glue, v, t.a[0] as RT, loose);
  if (v === null || v === undefined) return t.value ? u.hostZero(t)() : null;
  if (t.n === 'object' || t.n === 'JToken') return loose(v);
  if (/^J(Object|Array|Value)$/.test(t.n)) return new Token(v);
  if (t.n === 'string') return typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : text(v);
  if (t.n === 'bool') return v === true || v === 'true';
  if (t.n === 'Guid') return text(v);
  if (t.n === 'DateTime') return new NetDate(Date.parse(text(v)));
  if (t.n === '[]') {
    const of = t.a[0] as RT;
    return glue.typed(
      (v as unknown[]).map((x) => madeFrom(glue, x, of, loose)),
      of,
    );
  }
  if (LISTS.has(t.n)) return new List((v as unknown[]).map((x) => madeFrom(glue, x, (t.a[0] ?? u.prim('object')) as RT, loose)));
  if (DICTS.has(t.n)) {
    const d = new Dict();
    for (const [k, x] of Object.entries(v as object)) d.$set((t.a[0] as RT | undefined)?.n === 'int' ? Number(k) : k, madeFrom(glue, x, (t.a[1] ?? u.prim('object')) as RT, loose));
    return d;
  }
  if (u.isEnum(t)) return typeof v === 'string' ? (Object.values(u.host(t.n)?.own ?? {}).find((e) => e instanceof NetEnum && e.name === v) ?? enumOf(glue, t, v)) : v;
  if (['int', 'long', 'short', 'byte', 'uint', 'ulong', 'ushort', 'sbyte'].includes(t.n)) return Math.round(Number(v));
  if (['double', 'float', 'decimal'].includes(t.n)) return Number(v);
  if (t.il) {
    const l = u.layout(t);
    const many = !l.type.byName.get('.ctor')?.some((m) => !m.sig.params.length) && !l.type.isValue;
    const given = v as Record<string, unknown>;
    const read = (name: string): unknown => given[name] ?? given[Object.keys(given).find((k) => k.toLowerCase() === name.toLowerCase()) ?? ''];
    if (many) {
      // Without a plain way to make one, its parameters are the properties of the same names.
      const m = l.type.byName.get('.ctor')?.[0];
      if (!m) return fail('JsonSerializationException', `${t.n} cannot be made from JSON.`);
      const names = paramNames(l, m.row);
      return glue.vm.makeNow(
        l,
        m.sig.params.map((p, i) => madeFrom(glue, read(names[i] ?? '') ?? null, u.resolve(p, l.type.asm, l.t.a, []), loose)),
      );
    }
    const o = glue.vm.makeNow(l);
    for (let at: Layout | null = l; at; at = at.base) {
      for (const [name, list] of at.type.byName) {
        const m = name.startsWith('set_') ? list.find((y) => y.sig.params.length === 1 && !y.isStatic) : undefined;
        const x = m ? read(name.slice(4)) : undefined;
        if (m && x !== undefined) o.$call(name, madeFrom(glue, x, u.resolve(m.sig.params[0] as never, at.type.asm, at.t.a, []), loose));
      }
      for (const f of at.type.fields) {
        const x = f.isStatic || f.isLiteral || (at.type.asm.pe.cell(4, f.row, 0) & 7) !== 6 ? undefined : read(f.name);
        const ft = x === undefined ? null : u.resolve(f.sig, at.type.asm, at.t.a, []);
        if (ft) o.$f[at.place.get(f.row) as number] = glue.into(ft, madeFrom(glue, x, ft, loose));
      }
    }
    return o;
  }
  const h = u.host(t.n);
  const o = h?.zero?.() ?? h?.make?.([], []) ?? null;
  if (o instanceof Net && typeof v === 'object') for (const [k, x] of Object.entries(v as object)) if (k in o && typeof x !== 'object') (o as unknown as Record<string, unknown>)[k] = x;
  return o;
}
const enumOf = (glue: Glue, t: RT, name: string): unknown => {
  const f = t.il?.fields.find((x) => x.isLiteral && x.name.toLowerCase() === name.toLowerCase());
  return f ? Number(glue.u.literal(f) ?? 0) : 0;
};
/** What a method's parameters are called in its file. */
const paramNames = (l: Layout, method: number): string[] => {
  const { pe } = l.type.asm;
  const [a, b] = pe.range(6, method, 5, 8);
  const out: string[] = [];
  for (let i = a; i < b; i++) {
    const at = pe.cell(8, i, 1);
    if (at > 0) out[at - 1] = pe.text(8, i, 2);
  }
  return out;
};

const parse = (s: unknown): unknown => {
  try {
    return JSON.parse(text(s));
  } catch (e) {
    return fail('JsonReaderException', `That is no JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
};
/** Dictionaries and lists for what has no type (JavaScriptSerializer). */
const asDicts = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(asDicts);
  if (v === null || typeof v !== 'object') return v;
  const d = new Dict();
  for (const [k, x] of Object.entries(v)) d.$set(k, asDicts(x));
  return d;
};
const asToken = (v: unknown): unknown => (v !== null && typeof v === 'object' ? new Token(v) : v);
/** What marks a number that is to be written with a point: it is taken out again with the marks round it. */
const MARK = '\u0001';
/** Written on lines of its own, when asked so by a word (Formatting.Indented) or by the settings; `like` is any type, when whole numbers of kinds with a point are to be written so. */
const write = (v: unknown, a: readonly unknown[], like?: RT): string => {
  const wide = a.some(
    (x) =>
      (x instanceof NetEnum && x.name === 'Indented') ||
      (x instanceof Written && x.WriteIndented === true) ||
      (x instanceof Written && x.Formatting instanceof NetEnum && x.Formatting.name === 'Indented'),
  );
  const pointed = (_k: string, x: unknown): unknown => (x instanceof Real ? `${MARK}${JSON.stringify(x.n)}.0${MARK}` : x);
  return JSON.stringify(plainOf(v, [], like), pointed, wide ? 2 : 0).replace(/"\\u0001(.*?)\\u0001"/g, '$1');
};
/** How JSON is to be written: what a plugin sets there is kept, and its layout minded. */
export class Written extends Net {
  readonly $n = 'JsonSerializerSettings';
  WriteIndented: unknown = false;
  Formatting: unknown = null;
  PropertyNameCaseInsensitive: unknown = true;
  NullValueHandling: unknown = null;
  TypeNameHandling: unknown = null;
  ReferenceLoopHandling: unknown = null;
  DefaultValueHandling: unknown = null;
  ContractResolver: unknown = null;
  Culture: unknown = null;
  IncludeFields: unknown = true;
  PropertyNamingPolicy: unknown = null;
  MaxJsonLength: unknown = 2_097_152;
  RecursionLimit: unknown = 100;
  readonly Converters = new List([]);
  Serialize(v: unknown, ..._a: unknown[]): string {
    return write(v, []);
  }
  DeserializeObject(s: unknown): unknown {
    return asDicts(parse(s));
  }
}
const typeAt = (a: readonly unknown[]): RT | null => (a.find((x) => x !== null && typeof x === 'object' && 't' in x) as { t: RT } | undefined)?.t ?? null;
const reading =
  (loose: (v: unknown) => unknown): Special =>
  (t, glue) =>
  (...a) => {
    const s = a.find((x) => typeof x === 'string');
    const to = t.own[0] ?? typeAt(a);
    return to ? madeFrom(glue, parse(s), to, loose) : loose(parse(s));
  };
export const JSON_TYPES: readonly HostType[] = [
  ...['JToken', 'JObject', 'JArray', 'JValue', 'JContainer'].map(
    (name): HostType => ({
      name,
      is: (v) => v instanceof Token && (name === 'JToken' || name === 'JContainer' || v.$n === name),
      make: (a) => new Token(name === 'JArray' ? (a.length ? plainOf(a[0]) : []) : name === 'JValue' ? plainOf(a[0]) : {}),
      own: { Parse: (s: unknown) => new Token(parse(s)), FromObject: (v: unknown) => new Token(plainOf(v)) },
    }),
  ),
  { name: 'JProperty', is: (v) => v instanceof Property, make: (a) => new Property(text(a[0]), a[1] instanceof Token ? a[1].v : plainOf(a[1])) },
  ...['JsonSerializerSettings', 'JsonSerializerOptions', 'JavaScriptSerializer'].map((name): HostType => ({ name, is: (v) => v instanceof Written, make: () => new Written() })),
  makeEnum('Formatting', ['None', 'Indented']),
  makeEnum('JTokenType', [
    'None',
    'Object',
    'Array',
    'Constructor',
    'Property',
    'Comment',
    'Integer',
    'Float',
    'String',
    'Boolean',
    'Null',
    'Undefined',
    'Date',
    'Raw',
    'Bytes',
    'Guid',
    'Uri',
    'TimeSpan',
  ]),
  { name: 'JsonConvert', is: () => false },
  { name: 'JsonSerializer', is: () => false, own: { Serialize: (v: unknown, ...a: unknown[]) => write(v, a) } },
];
const casts: Special = (t) => (v) => {
  const x = v instanceof Token ? v.v : plainOf(v);
  if (v !== null && !(v instanceof Token)) return new Token(x);
  if (x === null || x === undefined) return null;
  return t.returns.n === 'string' ? (typeof x === 'string' ? x : text(x)) : t.returns.n === 'bool' ? x === true || x === 'true' : t.returns.n === '?' || t.returns.value ? Number(x) : x;
};
const valued: Special =
  (t, glue) =>
  (o, ...k) => {
    const v = k.length ? (o as Token).$get(k[0]) : (o as Token);
    const to = t.own.at(-1);
    return to && v ? madeFrom(glue, v.v, to, asToken) : null;
  };
export const JSON_SPECIALS: Readonly<Record<string, Special>> = {
  'JsonConvert.SerializeObject':
    (_t, glue) =>
    (v, ...a) =>
      write(v, a, glue.u.prim('object')),
  'JsonConvert.DeserializeObject': reading(asToken),
  'JsonSerializer.Deserialize': reading(asToken),
  'JavaScriptSerializer.Deserialize': (t, glue) => (_o, s) => madeFrom(glue, parse(s), t.own[0] ?? glue.u.prim('object'), asDicts),
  'JToken.ToObject':
    (t, glue) =>
    (o, ...a) =>
      madeFrom(glue, (o as Token).v, t.own[0] ?? typeAt(a) ?? glue.u.prim('object'), asToken),
  'JToken.op_Explicit': casts,
  'JToken.op_Implicit': casts,
  'JToken.Value': valued,
  'Extensions.Value': valued,
  'Extensions.Values': () => (list) => each(list).flatMap((x) => (x as Token).$each()),
};
