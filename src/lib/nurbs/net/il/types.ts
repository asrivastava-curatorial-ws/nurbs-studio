/**
 * The types plugins work with: those they define themselves, laid out as objects here, and
 * those of .NET, Rhino and Grasshopper, which are the app's own under the same names.
 */
import type { NetType } from '../ast';
import { type HostType, Net, NetEnum, Tuple } from '../runtime';
import { Assembly, type Blob, type MethodSig, type Sig, TABLE as T, type Token } from './pe';

/** A value as code has it at hand: whole numbers and numbers as numbers (true is 1, a letter its number), long ones as big ones, everything else as an object. */
export type V = unknown;

/** A type with its arguments. There is one object for each, so that two are the same type when they are the same object. */
export interface RT extends NetType {
  readonly key: string;
  readonly a: RT[];
  /** Handed over by value. */
  value: boolean;
  /** Its full name, where it is not one of C#'s own. */
  readonly full: string;
  /** The plugin's own definition of it. */
  readonly il: IlType | null;
  layout?: Layout;
  /** Worked out once: how it lies on the stack, and whether it is changed where it stands. */
  k?: Kind | undefined;
  inPlace?: boolean | undefined;
}

export interface MethodInfo {
  readonly type: IlType;
  readonly row: number;
  readonly name: string;
  readonly sig: MethodSig;
  readonly isStatic: boolean;
  readonly isVirtual: boolean;
  readonly isAbstract: boolean;
  /** It hides what it has the name of, and does not take its place. */
  readonly isNew: boolean;
  /** The other program it calls, where it is no code of its own. */
  readonly native: string | null;
  code: Map<string, unknown>;
}
export interface FieldInfo {
  readonly type: IlType;
  readonly row: number;
  readonly name: string;
  readonly sig: Sig;
  readonly isStatic: boolean;
  readonly isLiteral: boolean;
}

/** A type a plugin defines. */
export class IlType {
  readonly name: string;
  readonly short: string;
  readonly isInterface: boolean;
  readonly isAbstract: boolean;
  readonly generics: number;
  readonly fields: FieldInfo[] = [];
  readonly methods: MethodInfo[] = [];
  readonly byName = new Map<string, MethodInfo[]>();
  /** Methods that stand for one of an interface or a base under another name. */
  readonly impls: { readonly body: number; readonly decl: Token }[] = [];
  readonly interfaces: Token[] = [];
  readonly base: Token | null;
  isValue = false;
  isEnum = false;
  isDelegate = false;

  constructor(
    readonly asm: Module,
    readonly row: number,
  ) {
    const p = asm.pe;
    this.name = p.typeName({ table: T.TypeDef, row });
    this.short = p.text(T.TypeDef, row, 1).replace(/`\d+$/, '');
    const flags = p.cell(T.TypeDef, row, 0);
    this.isInterface = (flags & 0x20) !== 0;
    this.isAbstract = (flags & 0x80) !== 0;
    this.generics = asm.genericsOf(T.TypeDef, row);
    const base = p.coded(T.TypeDef, row, 3);
    this.base = base.row ? base : null;
    if (this.base && this.base.table !== T.TypeSpec) {
      const name = p.typeName(this.base);
      this.isEnum = name === 'System.Enum';
      this.isValue = this.isEnum || (name === 'System.ValueType' && this.name !== 'System.Enum');
      this.isDelegate = name === 'System.MulticastDelegate' || name === 'System.Delegate';
    }
    const [f0, f1] = p.range(T.TypeDef, row, 4, T.Field);
    for (let i = f0; i < f1; i++) {
      const how = p.cell(T.Field, i, 0);
      const b = p.blobOf(T.Field, i, 2);
      b.byte();
      const f: FieldInfo = { type: this, row: i, name: p.text(T.Field, i, 1), sig: b.type(), isStatic: (how & 0x10) !== 0, isLiteral: (how & 0x40) !== 0 };
      this.fields.push(f);
      asm.fields.set(i, f);
    }
    const [m0, m1] = p.range(T.TypeDef, row, 5, T.MethodDef);
    for (let i = m0; i < m1; i++) {
      const how = p.cell(T.MethodDef, i, 2);
      const m: MethodInfo = {
        type: this,
        row: i,
        name: p.text(T.MethodDef, i, 3),
        sig: p.blobOf(T.MethodDef, i, 4).method(),
        isStatic: (how & 0x10) !== 0,
        isVirtual: (how & 0x40) !== 0,
        isAbstract: (how & 0x400) !== 0,
        isNew: (how & 0x100) !== 0,
        native: how & 0x2000 ? asm.nativeOf(i) : null,
        code: new Map(),
      };
      this.methods.push(m);
      asm.methods.set(i, m);
      const same = this.byName.get(m.name);
      if (same) same.push(m);
      else this.byName.set(m.name, [m]);
    }
  }
}

/** An assembly with its types laid out. */
export class Module {
  /** Which of those loaded it is: two files may each have a type of one name. */
  id = 0;
  /** The plugin it came with, by the name its files are kept under. */
  home = '';
  readonly types = new Map<number, IlType>();
  readonly methods = new Map<number, MethodInfo>();
  readonly fields = new Map<number, FieldInfo>();
  readonly named = new Map<string, IlType>();
  /** Which row has the value of a field that is a constant. */
  readonly constants = new Map<number, number>();
  private readonly generic = new Map<string, number>();
  private readonly natives = new Map<number, string>();

  constructor(readonly pe: Assembly) {
    for (let i = 1; i <= pe.rows(T.GenericParam); i++) {
      const of = pe.coded(T.GenericParam, i, 2);
      const key = `${of.table}:${of.row}`;
      this.generic.set(key, (this.generic.get(key) ?? 0) + 1);
    }
    for (let i = 1; i <= pe.rows(T.Constant); i++) {
      const of = pe.coded(T.Constant, i, 1);
      if (of.table === T.Field) this.constants.set(of.row, i);
    }
    for (let i = 1; i <= pe.rows(T.ImplMap); i++) {
      const of = pe.coded(T.ImplMap, i, 1);
      if (of.table === T.MethodDef) this.natives.set(of.row, `${pe.text(T.ModuleRef, pe.cell(T.ImplMap, i, 3), 0)}: ${pe.text(T.ImplMap, i, 2)}`);
    }
    for (let i = 1; i <= pe.rows(T.TypeDef); i++) {
      const t = new IlType(this, i);
      this.types.set(i, t);
      this.named.set(t.name, t);
    }
    for (let i = 1; i <= pe.rows(T.InterfaceImpl); i++) this.types.get(pe.cell(T.InterfaceImpl, i, 0))?.interfaces.push(pe.coded(T.InterfaceImpl, i, 1));
    for (let i = 1; i <= pe.rows(T.MethodImpl); i++) {
      const body = pe.coded(T.MethodImpl, i, 1);
      if (body.table === T.MethodDef) this.types.get(pe.cell(T.MethodImpl, i, 0))?.impls.push({ body: body.row, decl: pe.coded(T.MethodImpl, i, 2) });
    }
  }
  /** The names of others' types that are handed over by value, as its signatures say. */
  values(): Set<string> {
    const out = new Set<string>();
    const see = (s: Sig): void => {
      if (s.k === 'type') {
        if (s.value && s.token.table === T.TypeRef) out.add(this.pe.typeName(s.token));
      } else if (s.k === 'generic') {
        see(s.of);
        for (const a of s.args) see(a);
      } else if (s.k === 'array' || s.k === 'ref' || s.k === 'ptr' || s.k === 'pinned') see(s.of);
    };
    const { pe } = this;
    const all = (m: MethodSig): void => {
      see(m.returns);
      for (const p of m.params) see(p);
    };
    for (const m of this.methods.values()) all(m.sig);
    for (const f of this.fields.values()) see(f.sig);
    for (let i = 1; i <= pe.rows(T.TypeSpec); i++) see(pe.blobOf(T.TypeSpec, i, 0).type());
    for (let i = 1; i <= pe.rows(T.MemberRef); i++) {
      const b = pe.blobOf(T.MemberRef, i, 2);
      if (((b.bytes[0] as number) & 0xf) === 6) {
        b.byte();
        see(b.type());
      } else all(b.method());
    }
    for (let i = 1; i <= pe.rows(T.StandAloneSig); i++) {
      const b = pe.blobOf(T.StandAloneSig, i, 0);
      if (b.byte() !== 7) continue;
      for (let n = b.number(); n > 0; n--) see(b.type());
    }
    return out;
  }
  genericsOf(table: number, row: number): number {
    return this.generic.get(`${table}:${row}`) ?? 0;
  }
  nativeOf(row: number): string | null {
    return this.natives.get(row) ?? 'another program';
  }
}

/** How an object of a type is laid out: whose fields stand where, and what it is made from. */
export interface Layout {
  readonly t: RT;
  readonly type: IlType;
  /** The type it is made from, when that is the plugin's own too. */
  readonly base: Layout | null;
  /** The type of the app's that stands at its root (a component, an exception), if any. */
  readonly root: RT | null;
  readonly interfaces: readonly RT[];
  readonly place: Map<number, number>;
  /** What its fields hold at first; those that are things of their own are made anew for each. */
  readonly start: V[];
  readonly made: { readonly at: number; readonly zero: () => V }[];
  readonly statics: V[];
  readonly staticPlace: Map<number, number>;
  /** 0 before its own beginnings have been made, 1 while they are, 2 after. */
  state: 0 | 1 | 2;
  readonly found: Map<string, Found | null>;
}
/** A method of the plugin's own, and the type that has it. */
export interface Own {
  readonly m: MethodInfo;
  readonly on: Layout;
}
export type Found = Own | { readonly root: RT };

const PRIMITIVES: Readonly<Record<string, string>> = {
  'System.Void': 'void',
  'System.Boolean': 'bool',
  'System.Char': 'char',
  'System.SByte': 'sbyte',
  'System.Byte': 'byte',
  'System.Int16': 'short',
  'System.UInt16': 'ushort',
  'System.Int32': 'int',
  'System.UInt32': 'uint',
  'System.Int64': 'long',
  'System.UInt64': 'ulong',
  'System.Single': 'float',
  'System.Double': 'double',
  'System.Decimal': 'decimal',
  'System.String': 'string',
  'System.Object': 'object',
  'System.IntPtr': 'nint',
  'System.UIntPtr': 'nuint',
  'System.Nullable`1': '?',
};
/** Types whose short names would be taken for others'. */
const APART: Readonly<Record<string, string>> = {
  'System.Drawing.Point': 'Drawing.Point',
  'System.Drawing.Rectangle': 'Drawing.Rectangle',
  'System.Drawing.Region': 'Drawing.Region',
  'System.Reflection.Assembly': 'Reflection.Assembly',
  'System.Windows.Forms.Control': 'Forms.Control',
  'System.Threading.Timer': 'Threading.Timer',
  'System.Numerics.Vector': 'Numerics.Vector',
  'Rhino.Geometry.Collections.NurbsSurfacePointList': 'NurbsSurfacePointList',
};
export const shortName = (full: string): string => APART[full] ?? (full.split('+').pop() as string).replace(/`\d+$/, '').split('.').pop() ?? full;

const I4 = new Set(['bool', 'char', 'sbyte', 'byte', 'short', 'ushort', 'int', 'uint']);

/** How a value of a type lies on the stack: a whole number, a long one, a number, an address, an object. */
export type Kind = 'i4' | 'i8' | 'f' | 'v' | 'o' | '&';

/** All the types and assemblies a set of plugins is made of. */
export class Universe {
  private readonly all = new Map<string, RT>();
  readonly modules: Module[] = [];
  private readonly hosts = new Map<string, HostType>();
  /** What was asked for that the app has not, by name. */
  readonly missing = new Set<string>();
  /** Which file others' types are said to be in, by their full names. */
  readonly from = new Map<string, string>();
  /** Types of others that plugins say are handed over by value. */
  private readonly values = new Set<string>();
  /** Interfaces of .NET and Grasshopper: what is asked through them is asked of the thing itself. */
  readonly interfaces = new Set<string>([
    'IEnumerator',
    'IDisposable',
    'IComparable',
    'IEquatable',
    'IFormattable',
    'IConvertible',
    'IComparer',
    'IEqualityComparer',
    'IReadOnlyCollection',
    'IReadOnlyDictionary',
    'IDictionaryEnumerator',
    'IStructuralEquatable',
    'IStructuralComparable',
    'ICloneable',
    'IAsyncResult',
    'ILookup',
  ]);

  constructor(hosts: Iterable<HostType>) {
    for (const h of hosts) this.hosts.set(h.name, h);
  }
  add(bytes: Uint8Array): Module {
    const m = new Module(new Assembly(bytes));
    m.id = this.modules.length;
    this.modules.push(m);
    for (const v of m.values()) this.values.add(v);
    return m;
  }
  host(name: string): HostType | undefined {
    return this.hosts.get(name);
  }
  /** A type by the short name a thing of the app's has, or an own one by its full name. */
  byName(name: string): RT | null {
    const il = this.own(name);
    if (il) return this.make(il.name, [], { value: il.isValue, il, full: il.name });
    const h = this.hosts.get(name);
    return h ? this.make(name, [], { value: Boolean(h.zero) && name !== 'string' }) : null;
  }
  /** The plugin's own type of a full name, from whichever of its files. */
  own(full: string): IlType | null {
    for (const m of this.modules) {
      const t = m.named.get(full);
      if (t) return t;
    }
    return null;
  }

  make(n: string, a: RT[] = [], o: { value?: boolean; full?: string; il?: IlType | null; dims?: number } = {}): RT {
    const key = `${o.il ? `!${o.il.asm.id}:` : ''}${n}${o.dims && o.dims > 1 ? `,${o.dims}` : ''}${a.length ? `<${a.map((x) => x.key).join()}>` : ''}`;
    const have = this.all.get(key);
    if (have) {
      // Known by its name only, until something says that it is handed over by value.
      if (o.value && !have.value) {
        have.value = true;
        have.k = undefined;
        have.inPlace = undefined;
      }
      return have;
    }
    const made: RT = { n, a, key, value: o.value ?? false, full: o.full ?? n, il: o.il ?? null, ...(o.dims && o.dims > 1 ? { dims: o.dims } : {}) };
    this.all.set(key, made);
    return made;
  }
  prim(n: string): RT {
    return this.make(n, [], { value: n !== 'string' && n !== 'object' });
  }
  /** A type by its full name, with arguments. */
  named(full: string, args: RT[] = [], value = false): RT {
    const prim = PRIMITIVES[full];
    if (prim === '?') return this.make('?', args, { value: true });
    if (prim) return this.prim(prim);
    const il = this.own(full);
    if (il) return this.make(il.name, args, { value: il.isValue, il, full });
    const short = shortName(full);
    return this.make(short, args, { value: value || this.values.has(full) || Boolean(this.hosts.get(short)?.zero && short !== 'string'), full });
  }
  token(t: Token, asm: Module, cls: readonly RT[], own: readonly RT[], value = false, args: RT[] = []): RT {
    if (t.table === T.TypeSpec) return this.resolve(asm.pe.blobOf(T.TypeSpec, t.row, 0).type(), asm, cls, own);
    if (t.table === T.TypeDef) {
      const il = asm.types.get(t.row) as IlType;
      return this.make(il.name, args, { value: il.isValue, il, full: il.name });
    }
    const full = asm.pe.typeName(t);
    // The file it says it is in, when that is among those loaded; any other that has it after that.
    const from = asm.pe.assemblyOf(t);
    const il = this.modules.find((m) => m !== asm && m.pe.name === from)?.named.get(full);
    if (il) return this.make(il.name, args, { value: il.isValue, il, full });
    this.from.set(full, from);
    return this.named(full, args, value);
  }
  resolve(s: Sig, asm: Module, cls: readonly RT[], own: readonly RT[]): RT {
    switch (s.k) {
      case 'prim':
        return this.prim(s.n);
      case 'type':
        return this.token(s.token, asm, cls, own, s.value);
      case 'array':
        return this.make('[]', [this.resolve(s.of, asm, cls, own)], { dims: s.rank });
      case 'generic': {
        const args = s.args.map((a) => this.resolve(a, asm, cls, own));
        return s.of.k === 'type' ? this.token(s.of.token, asm, cls, own, s.of.value, args) : this.resolve(s.of, asm, cls, own);
      }
      case 'var':
        return cls[s.i] ?? this.prim('object');
      case 'mvar':
        return own[s.i] ?? this.prim('object');
      case 'ref':
      case 'ptr':
        return this.make('&', [this.resolve(s.of, asm, cls, own)]);
      case 'pinned':
        return this.resolve(s.of, asm, cls, own);
      case 'fn':
        return this.make('fnptr');
    }
  }

  isEnum(t: RT): boolean {
    if (t.il) return t.il.isEnum;
    if (!t.value || t.a.length || I4.has(t.n)) return false;
    const h = this.hosts.get(t.n);
    if (!h) return !['long', 'ulong', 'float', 'double', 'decimal', 'nint', 'nuint', 'void', '?'].includes(t.n);
    const first = h.own ? Object.values(h.own)[0] : undefined;
    return first instanceof NetEnum || (typeof first === 'number' && !h.zero && h.name !== 'Math');
  }
  kind(t: RT): Kind {
    t.k ??= this.kindOf(t);
    return t.k;
  }
  /** Whether a place of the type holds a thing that is changed where it stands: a point, one of the plugin's own structures. */
  isInPlace(t: RT): boolean {
    if (t.inPlace !== undefined) return t.inPlace;
    if (this.kind(t) !== 'v' || t.n === '?') t.inPlace = false;
    else if (t.il) t.inPlace = true;
    else {
      const z = this.zero(t)();
      t.inPlace = z instanceof Net && z.$v && z.$copy() !== z;
    }
    return t.inPlace;
  }
  private kindOf(t: RT): Kind {
    if (I4.has(t.n) || t.n === 'nint' || t.n === 'nuint') return 'i4';
    if (t.n === 'long' || t.n === 'ulong') return 'i8';
    if (t.n === 'float' || t.n === 'double') return 'f';
    if (t.n === '&') return '&';
    if (!t.value) return 'o';
    if (t.il?.isEnum) {
      const f = t.il.fields.find((x) => !x.isStatic);
      return f ? this.kind(this.resolve(f.sig, t.il.asm, [], [])) : 'i4';
    }
    return this.isEnum(t) ? 'i4' : 'v';
  }

  /** How objects of a type of the plugin's own are laid out. */
  layout(t: RT): Layout {
    if (t.layout) return t.layout;
    const type = t.il as IlType;
    const asm = type.asm;
    let base: Layout | null = null;
    let root: RT | null = null;
    if (type.base && !type.isValue && !type.isInterface) {
      const b = this.token(type.base, asm, t.a, []);
      if (b.il) {
        base = this.layout(b);
        root = base.root;
      } else if (b.n !== 'object') root = b;
    }
    const place = new Map(base?.place ?? []);
    const start = [...(base?.start ?? [])];
    const fresh = [...(base?.made ?? [])];
    const statics: V[] = [];
    const staticPlace = new Map<number, number>();
    const made: Layout = {
      t,
      type,
      base,
      root,
      interfaces: type.interfaces.map((i) => this.token(i, asm, t.a, [])),
      place,
      start,
      made: fresh,
      statics,
      staticPlace,
      state: 0,
      found: new Map(),
    };
    // Kept before its fields are looked at: a field may be of the type itself.
    t.layout = made;
    for (const f of type.fields) {
      if (f.isLiteral) continue;
      const type = this.resolve(f.sig, asm, t.a, []);
      const zero = this.zero(type);
      if (f.isStatic) {
        staticPlace.set(f.row, statics.length);
        statics.push(zero());
      } else {
        // (The rows are those of the type's own assembly: a field is always looked up in the type that has it.)
        place.set(f.row, start.length);
        if (this.isInPlace(type)) fresh.push({ at: start.length, zero });
        start.push(this.isInPlace(type) ? null : zero());
      }
    }
    return made;
  }

  /** Set by the machine: makes a value of one of the plugin's own value types. */
  fresh: (l: Layout) => V = () => null;
  /** What a place of a type holds before anything is put there. */
  zero(t: RT): () => V {
    switch (this.kind(t)) {
      case 'i4':
      case 'f':
        return () => 0;
      case 'i8':
        return () => 0n;
      case 'v': {
        if (t.n === '?') return () => null;
        if (t.il) {
          let l: Layout | null = null;
          return () => {
            l ??= this.layout(t);
            return this.fresh(l);
          };
        }
        if (t.n === 'ValueTuple') {
          const parts = t.a.map((a) => this.hostZero(a));
          return () => new Tuple(parts.map((z) => z()));
        }
        const h = this.hosts.get(t.n);
        if (h?.zero) return () => h.zero?.() ?? null;
        if (h?.make) {
          const make = h.make;
          return () => {
            try {
              return make([], t.a);
            } catch {
              return null;
            }
          };
        }
        return () => null;
      }
      default:
        return () => null;
    }
  }

  /** The same as the app's own functions have it: false and not 0, a letter and not its number. */
  hostZero(t: RT): () => unknown {
    if (t.n === 'bool') return () => false;
    if (t.n === 'char') return () => String.fromCharCode(0);
    if (this.kind(t) === 'i8') return () => 0;
    if (this.isEnum(t)) {
      const z = this.enumValue(t, 0);
      return () => z;
    }
    return this.zero(t);
  }
  private readonly enums = new Map<RT, Map<number, NetEnum>>();
  /** A member of an enumeration by its number: one of the app's, or of the plugin's own. */
  enumValue(t: RT, v: number): NetEnum {
    let of = this.enums.get(t);
    if (!of) {
      of = new Map();
      this.enums.set(t, of);
      if (t.il) {
        for (const f of t.il.fields) {
          if (!f.isLiteral) continue;
          const n = Number(this.literal(f) ?? 0);
          if (!of.has(n)) of.set(n, new NetEnum(t.n, f.name, n));
        }
      } else for (const x of Object.values(this.hosts.get(t.n)?.own ?? {})) if (x instanceof NetEnum && !of.has(x.value)) of.set(x.value, x);
    }
    let have = of.get(v);
    if (!have) {
      // Several at once, as flags are written: their names one after another.
      const parts: string[] = [];
      let left = v;
      for (const x of [...of.values()].sort((a, b) => b.value - a.value)) {
        if (x.value === 0 || (left & x.value) !== x.value) continue;
        parts.unshift(x.name);
        left &= ~x.value;
      }
      have = new NetEnum(t.n, left === 0 && parts.length ? parts.join(', ') : String(v), v);
      of.set(v, have);
    }
    return have;
  }

  /** The method that answers a call on an object: its own, one it has from what it is made from, or one of the app's. */
  find(l: Layout, name: string, params: readonly RT[], owner: RT, own: readonly RT[] = []): Found | null {
    const key = `${owner.key}::${name}(${params.map((p) => p.key).join()})${own.length ? own.map((p) => p.key).join() : ''}`;
    const have = l.found.get(key);
    if (have !== undefined) return have;
    const found = this.search(l, name, params, owner, own);
    l.found.set(key, found);
    return found;
  }
  private search(l: Layout, name: string, params: readonly RT[], owner: RT, own: readonly RT[]): Found | null {
    const generics = own.length;
    const byInterface = owner.il ? owner.il.isInterface : /^I[A-Z]/.test(owner.n);
    let loose: Found | null = null;
    let alike: Found | null = null;
    for (let at: Layout | null = l; at; at = at.base) {
      const { type } = at;
      const asm = type.asm;
      for (const i of type.impls) {
        const d = this.declared(i.decl, asm, at.t.a);
        if (d.name !== name || d.sig.params.length !== params.length) continue;
        if (d.owner.key === owner.key) return { m: asm.methods.get(i.body) as MethodInfo, on: at };
        // A list of texts asked for as a list of objects.
        if (d.owner.n === owner.n && d.owner.a.length === owner.a.length) alike ??= { m: asm.methods.get(i.body) as MethodInfo, on: at };
      }
      for (const m of type.byName.get(name) ?? []) {
        if (m.isStatic || m.sig.params.length !== params.length || m.sig.generics !== generics) continue;
        // One of the same name that takes nobody's place answers only for its own type.
        if (!byInterface && at.t !== owner && (!m.isVirtual || m.isNew)) continue;
        const same = m.sig.params.every((p, i) => this.resolve(p, asm, (at as Layout).t.a, own).key === (params[i] as RT).key);
        if (same) return { m, on: at };
        if (owner.a.length) loose ??= { m, on: at };
      }
    }
    if (alike ?? loose) return alike ?? loose;
    return l.root ? { root: l.root } : null;
  }
  /** The name and the owner of a method referred to. */
  declared(t: Token, asm: Module, cls: readonly RT[]): { name: string; owner: RT; sig: MethodSig } {
    if (t.table === T.MethodDef) {
      const m = asm.methods.get(t.row) as MethodInfo;
      return { name: m.name, owner: this.make(m.type.name, m.type.generics ? [...cls].slice(0, m.type.generics) : [], { value: m.type.isValue, il: m.type, full: m.type.name }), sig: m.sig };
    }
    const parent = asm.pe.coded(T.MemberRef, t.row, 0);
    return { name: asm.pe.text(T.MemberRef, t.row, 1), owner: this.token(parent, asm, cls, []), sig: asm.pe.blobOf(T.MemberRef, t.row, 2).method() };
  }
  /** Whether a type of the plugin's own is another, or made from it. */
  isA(l: Layout, t: RT): boolean {
    for (let at: Layout | null = l; at; at = at.base) {
      if (at.t === t) return true;
      if (at.interfaces.some((i) => i === t || (i.il ? this.isA(this.layout(i), t) : false))) return true;
    }
    return false;
  }
  /** The value a constant of a plugin's own enumeration or class has. */
  literal(f: FieldInfo): number | string | bigint | null {
    const p = f.type.asm.pe;
    const i = f.type.asm.constants.get(f.row);
    return i === undefined ? null : constantOf(p.cell(T.Constant, i, 0) & 0xff, p.blobOf(T.Constant, i, 2));
  }
}

/** A constant as the tables keep it. */
export function constantOf(kind: number, b: Blob): number | string | bigint | null {
  const v = new DataView(b.bytes.buffer, b.bytes.byteOffset, b.bytes.byteLength);
  switch (kind) {
    case 2:
    case 5:
      return v.getUint8(0);
    case 3:
    case 7:
      return v.getUint16(0, true);
    case 4:
      return v.getInt8(0);
    case 6:
      return v.getInt16(0, true);
    case 8:
      return v.getInt32(0, true);
    case 9:
      return v.getInt32(0, true);
    case 10:
      return v.getBigInt64(0, true);
    case 11:
      return v.getBigUint64(0, true);
    case 12:
      return v.getFloat32(0, true);
    case 13:
      return v.getFloat64(0, true);
    case 14: {
      let s = '';
      for (let i = 0; i + 1 < b.bytes.length; i += 2) s += String.fromCharCode(v.getUint16(i, true));
      return s;
    }
    default:
      return null;
  }
}
