/**
 * Reads .NET assemblies (ECMA-335): the tables that say which types, methods and fields there
 * are, the signatures that say what they take and give, and the code of methods as it stands in
 * the file.  Nothing is run here.
 */

/* --------------------------------------------------------------- tables -- */

export const TABLE = {
  Module: 0,
  TypeRef: 1,
  TypeDef: 2,
  FieldPtr: 3,
  Field: 4,
  MethodPtr: 5,
  MethodDef: 6,
  ParamPtr: 7,
  Param: 8,
  InterfaceImpl: 9,
  MemberRef: 10,
  Constant: 11,
  CustomAttribute: 12,
  FieldMarshal: 13,
  DeclSecurity: 14,
  ClassLayout: 15,
  FieldLayout: 16,
  StandAloneSig: 17,
  EventMap: 18,
  EventPtr: 19,
  Event: 20,
  PropertyMap: 21,
  PropertyPtr: 22,
  Property: 23,
  MethodSemantics: 24,
  MethodImpl: 25,
  ModuleRef: 26,
  TypeSpec: 27,
  ImplMap: 28,
  FieldRVA: 29,
  EncLog: 30,
  EncMap: 31,
  Assembly: 32,
  AssemblyProcessor: 33,
  AssemblyOS: 34,
  AssemblyRef: 35,
  AssemblyRefProcessor: 36,
  AssemblyRefOS: 37,
  File: 38,
  ExportedType: 39,
  ManifestResource: 40,
  NestedClass: 41,
  GenericParam: 42,
  MethodSpec: 43,
  GenericParamConstraint: 44,
} as const;
const T = TABLE;

/** References that may point into one of several tables: the bits that say which, and the tables. */
const CODED: Readonly<Record<string, readonly [number, readonly number[]]>> = {
  TypeDefOrRef: [2, [T.TypeDef, T.TypeRef, T.TypeSpec]],
  HasConstant: [2, [T.Field, T.Param, T.Property]],
  HasCustomAttribute: [
    5,
    [
      T.MethodDef,
      T.Field,
      T.TypeRef,
      T.TypeDef,
      T.Param,
      T.InterfaceImpl,
      T.MemberRef,
      T.Module,
      T.DeclSecurity,
      T.Property,
      T.Event,
      T.StandAloneSig,
      T.ModuleRef,
      T.TypeSpec,
      T.Assembly,
      T.AssemblyRef,
      T.File,
      T.ExportedType,
      T.ManifestResource,
      T.GenericParam,
      T.GenericParamConstraint,
      T.MethodSpec,
    ],
  ],
  HasFieldMarshal: [1, [T.Field, T.Param]],
  HasDeclSecurity: [2, [T.TypeDef, T.MethodDef, T.Assembly]],
  MemberRefParent: [3, [T.TypeDef, T.TypeRef, T.ModuleRef, T.MethodDef, T.TypeSpec]],
  HasSemantics: [1, [T.Event, T.Property]],
  MethodDefOrRef: [1, [T.MethodDef, T.MemberRef]],
  MemberForwarded: [1, [T.Field, T.MethodDef]],
  Implementation: [2, [T.File, T.AssemblyRef, T.ExportedType]],
  CustomAttributeType: [3, [-1, -1, T.MethodDef, T.MemberRef, -1]],
  ResolutionScope: [2, [T.Module, T.ModuleRef, T.AssemblyRef, T.TypeRef]],
  TypeOrMethodDef: [1, [T.TypeDef, T.MethodDef]],
};

/** The columns of each table: a number of bytes, S text, G a GUID, B a blob, a table's number after "#", or a coded reference by its name. */
const COLUMNS: Readonly<Record<number, string>> = {
  0: '2 S G G G',
  1: 'ResolutionScope S S',
  2: '4 S S TypeDefOrRef #4 #6',
  3: '#4',
  4: '2 S B',
  5: '#6',
  6: '4 2 2 S B #8',
  7: '#8',
  8: '2 2 S',
  9: '#2 TypeDefOrRef',
  10: 'MemberRefParent S B',
  11: '2 HasConstant B',
  12: 'HasCustomAttribute CustomAttributeType B',
  13: 'HasFieldMarshal B',
  14: '2 HasDeclSecurity B',
  15: '2 4 #2',
  16: '4 #4',
  17: 'B',
  18: '#2 #20',
  19: '#20',
  20: '2 S TypeDefOrRef',
  21: '#2 #23',
  22: '#23',
  23: '2 S B',
  24: '2 #6 HasSemantics',
  25: '#2 MethodDefOrRef MethodDefOrRef',
  26: 'S',
  27: 'B',
  28: '2 MemberForwarded S #26',
  29: '4 #4',
  30: '4 4',
  31: '4',
  32: '4 2 2 2 2 4 B S S',
  33: '4',
  34: '4 4 4',
  35: '2 2 2 2 4 B S S B',
  36: '4 #35',
  37: '4 4 4 #35',
  38: '4 S B',
  39: '4 4 S S Implementation',
  40: '4 4 S Implementation',
  41: '#2 #2',
  42: '2 2 TypeOrMethodDef S',
  43: 'MethodDefOrRef B',
  44: '#42 TypeDefOrRef',
};

/** A place in a table: which table, and which row (counted from 1; 0 is none). */
export interface Token {
  readonly table: number;
  readonly row: number;
}
export const tokenOf = (n: number): Token => ({ table: n >>> 24, row: n & 0xffffff });

/* ---------------------------------------------------------- signatures -- */

/** A type as a signature writes it. */
export type Sig =
  | { readonly k: 'prim'; readonly n: string }
  /** A class or a value type, by its place in the tables. */
  | { readonly k: 'type'; readonly token: Token; readonly value: boolean }
  | { readonly k: 'array'; readonly of: Sig; readonly rank: number }
  | { readonly k: 'generic'; readonly of: Sig; readonly args: readonly Sig[] }
  /** The i-th type parameter of the class, or of the method. */
  | { readonly k: 'var' | 'mvar'; readonly i: number }
  | { readonly k: 'ref' | 'ptr' | 'pinned'; readonly of: Sig }
  | { readonly k: 'fn' };
export interface MethodSig {
  readonly instance: boolean;
  /** How many type parameters of its own. */
  readonly generics: number;
  readonly returns: Sig;
  readonly params: readonly Sig[];
}

const PRIMITIVES: Readonly<Record<number, string>> = {
  1: 'void',
  2: 'bool',
  3: 'char',
  4: 'sbyte',
  5: 'byte',
  6: 'short',
  7: 'ushort',
  8: 'int',
  9: 'uint',
  10: 'long',
  11: 'ulong',
  12: 'float',
  13: 'double',
  14: 'string',
  22: 'TypedReference',
  24: 'nint',
  25: 'nuint',
  28: 'object',
};

/** Reads through a blob. */
export class Blob {
  constructor(
    readonly bytes: Uint8Array,
    public at = 0,
  ) {}
  byte(): number {
    return this.bytes[this.at++] ?? 0;
  }
  /** A number as signatures write it: in one, two or four bytes. */
  number(): number {
    const a = this.byte();
    if (a < 0x80) return a;
    if (a < 0xc0) return ((a & 0x3f) << 8) | this.byte();
    return (((a & 0x1f) << 24) | (this.byte() << 16) | (this.byte() << 8) | this.byte()) >>> 0;
  }
  typeToken(): Token {
    const n = this.number();
    return { table: [T.TypeDef, T.TypeRef, T.TypeSpec][n & 3] ?? T.TypeDef, row: n >>> 2 };
  }
  type(): Sig {
    const c = this.byte();
    const prim = PRIMITIVES[c];
    if (prim) return { k: 'prim', n: prim };
    switch (c) {
      case 0x0f:
        return { k: 'ptr', of: this.type() };
      case 0x10:
        return { k: 'ref', of: this.type() };
      case 0x11:
        return { k: 'type', token: this.typeToken(), value: true };
      case 0x12:
        return { k: 'type', token: this.typeToken(), value: false };
      case 0x13:
        return { k: 'var', i: this.number() };
      case 0x1e:
        return { k: 'mvar', i: this.number() };
      case 0x14: {
        const of = this.type();
        const rank = this.number();
        for (let n = this.number(); n > 0; n--) this.number();
        for (let n = this.number(); n > 0; n--) this.number();
        return { k: 'array', of, rank };
      }
      case 0x15: {
        const of = this.type();
        const n = this.number();
        return { k: 'generic', of, args: Array.from({ length: n }, () => this.type()) };
      }
      case 0x1b: {
        this.method();
        return { k: 'fn' };
      }
      case 0x1d:
        return { k: 'array', of: this.type(), rank: 1 };
      case 0x1f:
      case 0x20:
        // A remark for compilers (volatile, init-only …).
        this.typeToken();
        return this.type();
      case 0x41:
        return this.type();
      case 0x45:
        return { k: 'pinned', of: this.type() };
      default:
        throw new Error(`This assembly has a signature that is not known (0x${c.toString(16)}).`);
    }
  }
  method(): MethodSig {
    const how = this.byte();
    const generics = how & 0x10 ? this.number() : 0;
    const n = this.number();
    const returns = this.type();
    const params: Sig[] = [];
    for (let i = 0; i < n; i++) {
      // What follows the mark is given to a method that takes any number of things.
      if (this.bytes[this.at] === 0x41) break;
      params.push(this.type());
    }
    return { instance: (how & 0x20) !== 0, generics, returns, params };
  }
}

/* ------------------------------------------------------------- methods -- */

/** A part of a method that is watched over: from byte to byte, what watches, and what it is for. */
export interface Clause {
  readonly kind: 'catch' | 'filter' | 'finally' | 'fault';
  readonly from: number;
  readonly to: number;
  readonly handler: number;
  readonly handlerEnd: number;
  readonly type: Token | null;
  readonly filter: number;
}
export interface Body {
  readonly code: Uint8Array;
  /** How many things it has on its stack at most. */
  readonly stack: number;
  readonly locals: readonly Sig[];
  readonly clauses: readonly Clause[];
}

const NOT_NET = 'This is not a .NET plugin: it is written in another language and made for Rhino itself, so it cannot run here.';

/** A .NET assembly, open for reading. */
export class Assembly {
  private readonly view: DataView;
  private readonly sections: { readonly from: number; readonly size: number; readonly at: number }[] = [];
  private readonly tables: { rows: number; size: number; at: number; columns: { at: number; read: (at: number) => number; kind: string }[] }[] = [];
  private readonly strings: Uint8Array;
  private readonly blobs: Uint8Array;
  private readonly words: Uint8Array;
  private readonly resources: number;
  readonly name: string;
  readonly version: string;
  /** Whether it holds machine code as well (C++/CLI). */
  readonly mixed: boolean;

  constructor(readonly bytes: Uint8Array) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.view = v;
    if (bytes.length < 128 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('This is not a plugin: it is no program file of Windows or .NET.');
    const pe = v.getUint32(0x3c, true);
    if (pe + 24 > bytes.length || v.getUint32(pe, true) !== 0x4550) throw new Error('This is not a plugin: it is no program file of Windows or .NET.');
    const sections = v.getUint16(pe + 6, true);
    const optional = pe + 24;
    const wide = v.getUint16(optional, true) === 0x20b;
    const directories = optional + (wide ? 112 : 96);
    const table = optional + v.getUint16(pe + 20, true);
    for (let i = 0; i < sections; i++) {
      const s = table + 40 * i;
      this.sections.push({ from: v.getUint32(s + 12, true), size: Math.max(v.getUint32(s + 8, true), v.getUint32(s + 16, true)), at: v.getUint32(s + 20, true) });
    }
    const cli = v.getUint32(directories + 8 * 14, true);
    if (!cli) throw new Error(NOT_NET);
    const header = this.offset(cli);
    const root = this.offset(v.getUint32(header + 8, true));
    this.mixed = (v.getUint32(header + 16, true) & 1) === 0;
    const resources = v.getUint32(header + 24, true);
    this.resources = resources ? this.offset(resources) : -1;
    if (v.getUint32(root, true) !== 0x424a5342) throw new Error(NOT_NET);
    const versionLength = v.getUint32(root + 12, true);
    let at = root + 16 + versionLength + 2;
    const streams = v.getUint16(at, true);
    at += 2;
    const part = new Map<string, Uint8Array>();
    for (let i = 0; i < streams; i++) {
      const [offset, size] = [v.getUint32(at, true), v.getUint32(at + 4, true)];
      let name = '';
      let p = at + 8;
      for (; bytes[p]; p++) name += String.fromCharCode(bytes[p] as number);
      at = at + 8 + (((name.length + 4) >> 2) << 2);
      part.set(name, bytes.subarray(root + offset, root + offset + size));
    }
    this.strings = part.get('#Strings') ?? new Uint8Array();
    this.blobs = part.get('#Blob') ?? new Uint8Array();
    this.words = part.get('#US') ?? new Uint8Array();
    const heap = part.get('#~') ?? part.get('#-');
    if (!heap) throw new Error(NOT_NET);
    this.readTables(heap);
    this.name = this.rows(T.Assembly) ? this.text(T.Assembly, 1, 7) : this.text(T.Module, 1, 1);
    this.version = this.rows(T.Assembly) ? [1, 2, 3, 4].map((c) => this.cell(T.Assembly, 1, c)).join('.') : '';
  }

  private offset(rva: number): number {
    const s = this.sections.find((x) => rva >= x.from && rva < x.from + x.size);
    if (!s) throw new Error('This plugin is damaged: it points outside itself.');
    return rva - s.from + s.at;
  }

  private readTables(heap: Uint8Array): void {
    const v = new DataView(heap.buffer, heap.byteOffset, heap.byteLength);
    const sizes = heap[6] ?? 0;
    const [low, high] = [v.getUint32(8, true), v.getUint32(12, true)];
    const there = (t: number): boolean => ((t < 32 ? low >>> t : high >>> (t - 32)) & 1) === 1;
    let at = 24;
    const rows: number[] = [];
    for (let t = 0; t < 64; t++) {
      rows[t] = there(t) ? v.getUint32(at, true) : 0;
      if (there(t)) at += 4;
    }
    const base = heap.byteOffset - this.bytes.byteOffset;
    const u2 = (p: number): number => this.view.getUint16(p, true);
    const u4 = (p: number): number => this.view.getUint32(p, true);
    for (let t = 0; t < 45; t++) {
      const columns: { at: number; read: (at: number) => number; kind: string }[] = [];
      let size = 0;
      for (const kind of (COLUMNS[t] ?? '').split(' ')) {
        let width: number;
        if (kind === '2' || kind === '4') width = Number(kind);
        else if (kind === 'S') width = sizes & 1 ? 4 : 2;
        else if (kind === 'G') width = sizes & 2 ? 4 : 2;
        else if (kind === 'B') width = sizes & 4 ? 4 : 2;
        else if (kind.startsWith('#')) width = (rows[Number(kind.slice(1))] ?? 0) < 65536 ? 2 : 4;
        else {
          const [bits, of] = CODED[kind] as readonly [number, readonly number[]];
          width = of.every((k) => k < 0 || (rows[k] ?? 0) < 1 << (16 - bits)) ? 2 : 4;
        }
        columns.push({ at: size, read: width === 2 ? u2 : u4, kind });
        size += width;
      }
      this.tables[t] = { rows: rows[t] ?? 0, size, at: base + at, columns };
      at += size * (rows[t] ?? 0);
    }
  }

  /** How many rows a table has. */
  rows(table: number): number {
    return this.tables[table]?.rows ?? 0;
  }
  /** What stands in a row (from 1) and a column (from 0), as the number it is. */
  cell(table: number, row: number, column: number): number {
    const t = this.tables[table] as (typeof this.tables)[number];
    const c = t.columns[column] as (typeof t.columns)[number];
    return c.read(t.at + (row - 1) * t.size + c.at);
  }
  text(table: number, row: number, column: number): string {
    return this.string(this.cell(table, row, column));
  }
  /** A reference that may point into one of several tables. */
  coded(table: number, row: number, column: number): Token {
    const t = this.tables[table] as (typeof this.tables)[number];
    const [bits, of] = CODED[(t.columns[column] as { kind: string }).kind] as readonly [number, readonly number[]];
    const n = this.cell(table, row, column);
    return { table: of[n & ((1 << bits) - 1)] ?? -1, row: n >>> bits };
  }
  /** The rows of another table that belong to a row: from the one it names up to the one the next row names. */
  range(table: number, row: number, column: number, into: number): readonly [number, number] {
    const from = this.cell(table, row, column);
    const to = row < this.rows(table) ? this.cell(table, row + 1, column) : this.rows(into) + 1;
    return [from, Math.max(from, to)];
  }
  string(at: number): string {
    let end = at;
    while (this.strings[end]) end++;
    return new TextDecoder().decode(this.strings.subarray(at, end));
  }
  blob(at: number): Uint8Array {
    const b = new Blob(this.blobs, at);
    const n = b.number();
    return this.blobs.subarray(b.at, b.at + n);
  }
  blobOf(table: number, row: number, column: number): Blob {
    return new Blob(this.blob(this.cell(table, row, column)));
  }
  /** Words written in the code. */
  literal(at: number): string {
    const b = new Blob(this.words, at);
    const n = b.number();
    let out = '';
    for (let i = 0; i + 1 < n; i += 2) out += String.fromCharCode((this.words[b.at + i] as number) | ((this.words[b.at + i + 1] as number) << 8));
    return out;
  }
  /** Bytes that belong to a field (tables of numbers written in the code). */
  data(rva: number, size: number): Uint8Array {
    const at = this.offset(rva);
    return this.bytes.subarray(at, at + size);
  }

  /** The full name of a type that is defined or referred to here, as reflection writes it: Space.Outer+Inner`1. */
  typeName(t: Token): string {
    if (t.table === T.TypeRef) {
      const scope = this.coded(T.TypeRef, t.row, 0);
      const name = this.text(T.TypeRef, t.row, 1);
      if (scope.table === T.TypeRef) return `${this.typeName(scope)}+${name}`;
      const space = this.text(T.TypeRef, t.row, 2);
      return space ? `${space}.${name}` : name;
    }
    const outer = this.outer(t.row);
    const name = this.text(T.TypeDef, t.row, 1);
    if (outer) return `${this.typeName({ table: T.TypeDef, row: outer })}+${name}`;
    const space = this.text(T.TypeDef, t.row, 2);
    return space ? `${space}.${name}` : name;
  }
  /** The assembly a referred type comes from. */
  assemblyOf(t: Token): string {
    let at = t;
    while (at.table === T.TypeRef) at = this.coded(T.TypeRef, at.row, 0);
    return at.table === T.AssemblyRef ? this.text(T.AssemblyRef, at.row, 6) : this.name;
  }
  private outers: Map<number, number> | null = null;
  /** The type a type stands in; 0 when it stands alone. */
  outer(row: number): number {
    if (!this.outers) {
      this.outers = new Map();
      for (let i = 1; i <= this.rows(T.NestedClass); i++) this.outers.set(this.cell(T.NestedClass, i, 0), this.cell(T.NestedClass, i, 1));
    }
    return this.outers.get(row) ?? 0;
  }
  /** The names of the assemblies it was made with. */
  references(): string[] {
    return Array.from({ length: this.rows(T.AssemblyRef) }, (_, i) => this.text(T.AssemblyRef, i + 1, 6));
  }

  /** The code of a method; null when it has none here (abstract, or done by the runtime or another program). */
  body(row: number): Body | null {
    const rva = this.cell(T.MethodDef, row, 0);
    if (!rva) return null;
    const v = this.view;
    let at = this.offset(rva);
    const first = this.bytes[at] as number;
    if ((first & 3) === 2) return { code: this.bytes.subarray(at + 1, at + 1 + (first >> 2)), stack: 8, locals: [], clauses: [] };
    const flags = v.getUint16(at, true);
    const stack = v.getUint16(at + 2, true);
    const size = v.getUint32(at + 4, true);
    const localsToken = v.getUint32(at + 8, true);
    at += (flags >> 12) * 4;
    const code = this.bytes.subarray(at, at + size);
    let locals: Sig[] = [];
    if (localsToken) {
      const b = this.blobOf(T.StandAloneSig, localsToken & 0xffffff, 0);
      b.byte();
      locals = Array.from({ length: b.number() }, () => b.type());
    }
    const clauses: Clause[] = [];
    if (flags & 8) {
      let p = (at + size + 3) & ~3;
      // (Parts begin at a multiple of four from the beginning of the file.)
      for (let more = true; more; ) {
        const kind = this.bytes[p] as number;
        more = (kind & 0x80) !== 0;
        const fat = (kind & 0x40) !== 0;
        const length = fat ? v.getUint32(p, true) >>> 8 : (this.bytes[p + 1] as number);
        const step = fat ? 24 : 12;
        for (let q = p + 4; (kind & 1) !== 0 && q + step <= p + length + (fat ? 0 : 0) && q + step <= this.bytes.length; q += step) {
          const n = fat
            ? [0, 4, 8, 12, 16, 20].map((o) => v.getUint32(q + o, true))
            : [v.getUint16(q, true), v.getUint16(q + 2, true), this.bytes[q + 4] as number, v.getUint16(q + 5, true), this.bytes[q + 7] as number, v.getUint32(q + 8, true)];
          const [flag, from, long, handler, handlerLong, last] = n as [number, number, number, number, number, number];
          clauses.push({
            kind: flag === 0 ? 'catch' : flag === 1 ? 'filter' : flag === 2 ? 'finally' : 'fault',
            from,
            to: from + long,
            handler,
            handlerEnd: handler + handlerLong,
            type: flag === 0 ? tokenOf(last) : null,
            filter: flag === 1 ? last : 0,
          });
        }
        p = (p + length + 3) & ~3;
      }
    }
    return { code, stack, locals, clauses };
  }

  /** What is packed into it by name (pictures, texts), as far as it is in the file itself. */
  resource(name: string): Uint8Array | null {
    if (this.resources < 0) return null;
    for (let i = 1; i <= this.rows(T.ManifestResource); i++) {
      if (this.text(T.ManifestResource, i, 2) !== name || this.cell(T.ManifestResource, i, 3)) continue;
      const at = this.resources + this.cell(T.ManifestResource, i, 0);
      const size = this.view.getUint32(at, true);
      return this.bytes.subarray(at + 4, at + 4 + size);
    }
    return null;
  }
  resourceNames(): string[] {
    return Array.from({ length: this.rows(T.ManifestResource) }, (_, i) => this.text(T.ManifestResource, i + 1, 2));
  }
}
