/**
 * Makes a method of a .NET plugin ready to run: its code is read once, and each step becomes a
 * small function that works on numbered places.  What a method has on its stack is known for
 * every step beforehand, so that "a + b" reads its two places and writes one, and values that
 * only stand somewhere already (a local, a number written in the code) are not moved at all.
 *
 * The steps are written as short as they are, each an assignment to a numbered place, because a
 * plugin's code runs through them millions of times: biome.json lets this one file do that.
 */
import { equal, fail, Grid, Net, NetThrow, val } from '../runtime';
import { TABLE as T, type Token, tokenOf } from './pe';
import type { FieldInfo, Layout, MethodInfo, RT, V } from './types';
import { assign, type Clause, type Code, Frame, IlObject, type MadeDelegate, MadeRef, Method, type Op, Ref, SlotRef, type Vm } from './vm';

/* ------------------------------------------------------------ the bytes -- */

/** What follows a code: nothing, a small or a whole number, a long one, a number, a place, a token, a jump or a table of them. */
const OPERANDS: Readonly<Record<string, readonly number[]>> = {
  i1: [0x1f],
  var1: [0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13],
  i4: [0x20],
  i8: [0x21],
  r4: [0x22],
  r8: [0x23],
  token: [
    0x27, 0x28, 0x29, 0x6f, 0x70, 0x71, 0x72, 0x73, 0x74, 0x75, 0x79, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f, 0x80, 0x81, 0x8c, 0x8d, 0x8f, 0xa3, 0xa4, 0xa5, 0xc2, 0xc6, 0xd0, 0xfe06, 0xfe07, 0xfe15, 0xfe16,
    0xfe1c,
  ],
  br1: [0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0xde],
  br4: [0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f, 0x40, 0x41, 0x42, 0x43, 0x44, 0xdd],
  switch: [0x45],
  var2: [0xfe09, 0xfe0a, 0xfe0b, 0xfe0c, 0xfe0d, 0xfe0e],
  u1: [0xfe12, 0xfe19],
};
const OPERAND = new Map<number, string>(Object.entries(OPERANDS).flatMap(([k, list]) => list.map((c) => [c, k] as const)));

interface Ins {
  readonly at: number;
  readonly op: number;
  readonly arg: number;
  readonly long: bigint;
  readonly to: readonly number[];
}
export function decode(code: Uint8Array): Ins[] {
  const v = new DataView(code.buffer, code.byteOffset, code.byteLength);
  const out: Ins[] = [];
  for (let p = 0; p < code.length; ) {
    const at = p;
    let op = code[p++] as number;
    if (op === 0xfe) op = 0xfe00 | (code[p++] as number);
    let arg = 0;
    let long = 0n;
    let to: number[] = [];
    switch (OPERAND.get(op)) {
      case 'i1':
        arg = v.getInt8(p);
        p += 1;
        break;
      case 'var1':
      case 'u1':
        arg = v.getUint8(p);
        p += 1;
        break;
      case 'var2':
        arg = v.getUint16(p, true);
        p += 2;
        break;
      case 'i4':
      case 'token':
        arg = v.getInt32(p, true);
        p += 4;
        break;
      case 'i8':
        long = v.getBigInt64(p, true);
        p += 8;
        break;
      case 'r4':
        arg = v.getFloat32(p, true);
        p += 4;
        break;
      case 'r8':
        arg = v.getFloat64(p, true);
        p += 8;
        break;
      case 'br1':
        to = [p + 1 + v.getInt8(p)];
        p += 1;
        break;
      case 'br4':
        to = [p + 4 + v.getInt32(p, true)];
        p += 4;
        break;
      case 'switch': {
        const n = v.getUint32(p, true);
        const end = p + 4 + 4 * n;
        to = Array.from({ length: n }, (_, i) => end + v.getInt32(p + 4 + 4 * i, true));
        p = end;
        break;
      }
    }
    out.push({ at, op, arg, long, to });
  }
  return out;
}

/* ------------------------------------------------------------ the values -- */

/** What stands on the stack at a step, as far as it is known beforehand. */
interface Slot {
  readonly t: RT;
  /** The place that holds it, or whose address it is. */
  readonly at: number;
  /** Its own, and not another place's too: a structure can be taken as it is. */
  readonly owned: boolean;
  /** Not the value at the place but its address. */
  readonly address?: boolean;
}
interface Label {
  at: number;
  types: readonly RT[] | null;
}

const dividedByZero = (): never => fail('DivideByZeroException', 'Attempted to divide by zero.');
const overflow = (): never => fail('OverflowException', 'Arithmetic operation resulted in an overflow.');
const outside = (): never => fail('IndexOutOfRangeException', 'Index was outside the bounds of the array.');
const isNull = (): never => fail('NullReferenceException', 'Object reference not set to an instance of an object.');
const unsafe = (): never => fail('NotSupportedException', 'The plugin works on memory directly, which it cannot do here.');
const i64 = (x: bigint): bigint => BigInt.asIntN(64, x);
const u64 = (x: V): bigint => BigInt.asUintN(64, x as bigint);
/** A number cut to a whole one, as processors do it: what is too large, or no number, becomes the smallest. */
const toInt = (x: number): number => (x > -2147483649 && x < 2147483648 ? x | 0 : -2147483648);
const toLong = (x: number): bigint => (Number.isFinite(x) && Math.abs(x) < 2 ** 63 ? BigInt(Math.trunc(x)) : -9223372036854775808n);

type Num = number;
const arithmetic: Readonly<Record<number, readonly [(a: Num, b: Num) => Num, (a: Num, b: Num) => Num, (a: bigint, b: bigint) => bigint]>> = {
  91: [(a, b) => (b === 0 ? dividedByZero() : (a / b) | 0), (a, b) => a / b, (a, b) => (b === 0n ? dividedByZero() : i64(a / b))],
  92: [(a, b) => (b === 0 ? dividedByZero() : ((a >>> 0) / (b >>> 0)) | 0), (a, b) => a / b, (a, b) => (b === 0n ? dividedByZero() : i64(u64(a) / u64(b)))],
  93: [(a, b) => (b === 0 ? dividedByZero() : (a % b) | 0), (a, b) => a % b, (a, b) => (b === 0n ? dividedByZero() : a % b)],
  94: [(a, b) => (b === 0 ? dividedByZero() : ((a >>> 0) % (b >>> 0)) | 0), (a, b) => a % b, (a, b) => (b === 0n ? dividedByZero() : i64(u64(a) % u64(b)))],
  95: [(a, b) => a & b, (a, b) => a & b, (a, b) => a & b],
  96: [(a, b) => a | b, (a, b) => a | b, (a, b) => a | b],
  97: [(a, b) => a ^ b, (a, b) => a ^ b, (a, b) => a ^ b],
  98: [(a, b) => a << b, (a) => a, (a, b) => i64(a << (b & 63n))],
  99: [(a, b) => a >> b, (a) => a, (a, b) => a >> (b & 63n)],
  100: [(a, b) => (a >>> b) | 0, (a) => a, (a, b) => i64(u64(a) >> (b & 63n))],
  // With a look at whether it still fits.
  214: [(a, b) => within(a + b), (a, b) => a + b, (a, b) => fits(a + b)],
  215: [(a, b) => ((a >>> 0) + (b >>> 0) > 4294967295 ? overflow() : (a + b) | 0), (a, b) => a + b, (a, b) => (u64(a) + u64(b) > 0xffffffffffffffffn ? overflow() : i64(a + b))],
  216: [(a, b) => within(a * b), (a, b) => a * b, (a, b) => fits(a * b)],
  217: [(a, b) => ((a >>> 0) * (b >>> 0) > 4294967295 ? overflow() : Math.imul(a, b)), (a, b) => a * b, (a, b) => (u64(a) * u64(b) > 0xffffffffffffffffn ? overflow() : i64(a * b))],
  218: [(a, b) => within(a - b), (a, b) => a - b, (a, b) => fits(a - b)],
  219: [(a, b) => (a >>> 0 < b >>> 0 ? overflow() : (a - b) | 0), (a, b) => a - b, (a, b) => (u64(a) < u64(b) ? overflow() : i64(a - b))],
};
const within = (x: number): number => (x > 2147483647 || x < -2147483648 ? overflow() : x);
const fits = (x: bigint): bigint => (i64(x) === x ? x : overflow());

/** What needs no cutting for it. */
const SAME: Readonly<Record<string, readonly string[]>> = {
  i4: ['int', 'nint', 'nuint', 'bool', 'byte', 'sbyte', 'short', 'ushort', 'char', 'uint'],
  u4: ['int', 'nint', 'nuint', 'bool', 'byte', 'sbyte', 'short', 'ushort', 'char', 'uint'],
  i: ['int', 'nint', 'nuint', 'bool', 'byte', 'short', 'ushort', 'char'],
  u: ['nint', 'nuint', 'bool', 'byte', 'ushort', 'char'],
  u2: ['char', 'ushort', 'byte', 'bool'],
  u1: ['byte', 'bool'],
  i1: ['sbyte', 'bool'],
  i2: ['short', 'sbyte', 'byte', 'bool'],
  i8: ['long', 'ulong'],
  u8: ['long', 'ulong'],
  r8: ['double', 'float'],
  r4: ['float'],
};
/** The sizes numbers are cut to, by the code that asks for it: bits, and whether below nought too. */
const CUTS: Readonly<Record<number, readonly [string, boolean]>> = {
  103: ['i1', false],
  104: ['i2', false],
  105: ['i4', false],
  106: ['i8', false],
  107: ['r4', false],
  108: ['r8', false],
  109: ['u4', false],
  110: ['u8', false],
  118: ['r8.un', false],
  209: ['u2', false],
  210: ['u1', false],
  211: ['i', false],
  224: ['u', false],
  179: ['i1', true],
  180: ['u1', true],
  181: ['i2', true],
  182: ['u2', true],
  183: ['i4', true],
  184: ['u4', true],
  185: ['i8', true],
  186: ['u8', true],
  212: ['i', true],
  213: ['u', true],
  130: ['i1.un', true],
  131: ['i2.un', true],
  132: ['i4.un', true],
  133: ['i8.un', true],
  134: ['u1.un', true],
  135: ['u2.un', true],
  136: ['u4.un', true],
  137: ['u8.un', true],
  138: ['i.un', true],
  139: ['u.un', true],
};
const LIMITS: Readonly<Record<string, readonly [number, number]>> = {
  i1: [-128, 127],
  u1: [0, 255],
  i2: [-32768, 32767],
  u2: [0, 65535],
  i4: [-2147483648, 2147483647],
  u4: [0, 4294967295],
  i: [-9007199254740991, 9007199254740991],
  u: [0, 9007199254740991],
};
const CUT_TYPE: Readonly<Record<string, string>> = {
  i1: 'sbyte',
  u1: 'byte',
  i2: 'short',
  u2: 'ushort',
  i4: 'int',
  u4: 'uint',
  i8: 'long',
  u8: 'ulong',
  r4: 'float',
  r8: 'double',
  i: 'nint',
  u: 'nuint',
};
function cutter(kind: string, to: string, checked: boolean): (x: V) => V {
  const unsigned = to.endsWith('.un');
  const size = to.replace('.un', '');
  // First as a plain number, or a long one.
  const number: (x: V) => number = kind === 'i8' ? (x) => Number(unsigned ? u64(x) : (x as bigint)) : unsigned && kind === 'i4' ? (x) => (x as number) >>> 0 : (x) => x as number;
  if (size === 'r8') return kind === 'f' ? (x) => x : number;
  if (size === 'r4') return (x) => Math.fround(number(x));
  if (size === 'i8' || size === 'u8') {
    if (kind === 'i8') return checked ? (x) => (size === 'u8' && !unsigned && (x as bigint) < 0n ? overflow() : unsigned && size === 'i8' && (x as bigint) < 0n ? overflow() : x) : (x) => x;
    if (kind === 'f')
      return checked
        ? (x) => (Number.isFinite(x) && Math.abs(x as number) < 2 ** 63 && (size === 'i8' || (x as number) > -1) ? BigInt(Math.trunc(x as number)) : overflow())
        : size === 'u8'
          ? (x) => (Number.isFinite(x) ? i64(BigInt(Math.trunc(x as number))) : 0n)
          : (x) => toLong(x as number);
    if (checked) return (x) => (size === 'u8' && !unsigned && (x as number) < 0 ? overflow() : BigInt(number(x)));
    return size === 'u8' ? (x) => BigInt((x as number) >>> 0) : (x) => BigInt(x as number);
  }
  const [low, high] = LIMITS[size] as readonly [number, number];
  const cut: (n: number) => number =
    size === 'i1'
      ? (n) => (n << 24) >> 24
      : size === 'u1'
        ? (n) => n & 255
        : size === 'i2'
          ? (n) => (n << 16) >> 16
          : size === 'u2'
            ? (n) => n & 65535
            : size === 'i' || size === 'u'
              ? (n) => n
              : (n) => n | 0;
  if (checked) {
    return (x) => {
      const n = Math.trunc(number(x));
      return n >= low && n <= high ? cut(n) : overflow();
    };
  }
  if (kind === 'i8') return size === 'i' || size === 'u' ? (x) => Number(x) : (x) => cut(Number(BigInt.asIntN(32, x as bigint)));
  if (kind === 'f') {
    if (size === 'i4') return (x) => toInt(x as number);
    if (size === 'u4') return (x) => (Number.isFinite(x) ? (Math.trunc(x as number) >>> 0) | 0 : 0);
    return (x) => (Number.isFinite(x) ? cut(Math.trunc(x as number)) : 0);
  }
  return kind === 'i4' ? (x) => cut(x as number) : (x) => cut(Number(x));
}

/** The relations of the codes that compare, for a kind of value: what is true for numbers that are none counts with ".un". */
type Relation = (a: V, b: V) => boolean;
function relation(name: string, kind: string, unsigned: boolean): Relation {
  if (kind === 'f') {
    if (unsigned && name !== 'eq' && name !== 'ne') {
      const opposite: Relation = relation({ lt: 'ge', gt: 'le', le: 'gt', ge: 'lt' }[name] as string, 'f', false);
      return (a, b) => !opposite(a, b);
    }
  } else if (unsigned && kind === 'i8') {
    const plain = relation(name, 'i8', false);
    return (a, b) => plain(u64(a), u64(b));
  } else if (unsigned && kind === 'i4' && name !== 'eq' && name !== 'ne') {
    const plain = relation(name, 'i4', false);
    return (a, b) => plain((a as number) >>> 0, (b as number) >>> 0);
  }
  switch (name) {
    case 'eq':
      return kind === 'o' || kind === 'v' || kind === '&' ? (a, b) => sameThing(a, b) : (a, b) => a === b;
    case 'ne':
      return kind === 'o' || kind === 'v' || kind === '&' ? (a, b) => !sameThing(a, b) : (a, b) => a !== b;
    case 'lt':
      return (a, b) => (a as number) < (b as number);
    case 'gt':
      // "Greater than null" is how code asks whether there is something.
      return kind === 'o' ? (a, b) => !sameThing(a, b) : (a, b) => (a as number) > (b as number);
    case 'le':
      return (a, b) => (a as number) <= (b as number);
    default:
      return (a, b) => (a as number) >= (b as number);
  }
}
const sameThing = (a: V, b: V): boolean => {
  if (a === b) return true;
  if (a instanceof SlotRef && b instanceof SlotRef) return a.of === b.of && a.i === b.i;
  // One delegate made twice of the same method is still two things; a type is one however often it is asked for.
  return a instanceof Net && b instanceof Net && a.$n === 'Type' && equal(a, b);
};
const BRANCHES: Readonly<Record<number, readonly [string, boolean]>> = {
  46: ['eq', false],
  47: ['ge', false],
  48: ['gt', false],
  49: ['le', false],
  50: ['lt', false],
  51: ['ne', true],
  52: ['ge', true],
  53: ['gt', true],
  54: ['le', true],
  55: ['lt', true],
};
const COMPARES: Readonly<Record<number, readonly [string, boolean]>> = { 65025: ['eq', false], 65026: ['gt', false], 65027: ['gt', true], 65028: ['lt', false], 65029: ['lt', true] };

const LOADS: Readonly<Record<number, string>> = {
  70: 'sbyte',
  71: 'byte',
  72: 'short',
  73: 'ushort',
  74: 'int',
  75: 'uint',
  76: 'long',
  77: 'nint',
  78: 'float',
  79: 'double',
  80: 'object',
  144: 'sbyte',
  145: 'byte',
  146: 'short',
  147: 'ushort',
  148: 'int',
  149: 'uint',
  150: 'long',
  151: 'nint',
  152: 'float',
  153: 'double',
  154: 'object',
};
const STORES: Readonly<Record<number, string>> = { 155: 'nint', 156: 'sbyte', 157: 'short', 158: 'int', 159: 'long', 160: 'float', 161: 'double', 162: 'object' };
const SIZES: Readonly<Record<string, number>> = { bool: 1, sbyte: 1, byte: 1, char: 2, short: 2, ushort: 2, int: 4, uint: 4, float: 4, long: 8, ulong: 8, double: 8, nint: 8, nuint: 8, decimal: 16 };

const at = (a: V, i: V): V => {
  const list = a as V[];
  const k = i as number;
  if (list === null) isNull();
  return k >= 0 && k < list.length ? list[k] : outside();
};

/* ------------------------------------------------------------ the method -- */

/** What a token in the code names: a method, whose it is, and what it takes and gives. */
export interface Target {
  readonly owner: RT;
  readonly name: string;
  /** The plugin's own, when it is. */
  readonly m: MethodInfo | null;
  readonly on: Layout | null;
  readonly own: readonly RT[];
  readonly params: readonly RT[];
  readonly returns: RT;
  readonly isStatic: boolean;
}

export function target(vm: Vm, t: Token, m: MethodInfo, cls: readonly RT[], own: readonly RT[]): Target {
  const { u } = vm;
  const asm = m.type.asm;
  const { pe } = asm;
  if (t.table === T.MethodSpec) {
    const b = pe.blobOf(T.MethodSpec, t.row, 1);
    b.byte();
    const args = Array.from({ length: b.number() }, () => u.resolve(b.type(), asm, cls, own));
    return with_(vm, pe.coded(T.MethodSpec, t.row, 0), m, cls, own, args);
  }
  return with_(vm, t, m, cls, own, []);
}
function with_(vm: Vm, t: Token, m: MethodInfo, cls: readonly RT[], own: readonly RT[], args: readonly RT[]): Target {
  const { u } = vm;
  const asm = m.type.asm;
  const { pe } = asm;
  if (t.table === T.MethodDef) {
    const d = asm.methods.get(t.row) as MethodInfo;
    const owner = u.make(d.type.name, d.type.generics ? cls.slice(0, d.type.generics) : [], { value: d.type.isValue, il: d.type, full: d.type.name });
    return own_(vm, d, owner, args);
  }
  const parent = pe.coded(T.MemberRef, t.row, 0);
  const name = pe.text(T.MemberRef, t.row, 1);
  const sig = pe.blobOf(T.MemberRef, t.row, 2).method();
  const owner = parent.table === T.MethodDef ? u.make((asm.methods.get(parent.row) as MethodInfo).type.name, []) : u.token(parent, asm, cls, own);
  if (owner.il && !owner.il.isDelegate) {
    // Looked for in the type and in those it is made from.
    for (let l: Layout | null = u.layout(owner); l; l = l.base) {
      const { type } = l;
      const on = l;
      const list = (type.byName.get(name) ?? []).filter((x) => x.sig.params.length === sig.params.length && x.sig.generics === sig.generics && x.isStatic === !sig.instance);
      const d =
        list.find((x) => x.sig.params.every((p, i) => u.resolve(p, type.asm, on.t.a, args).key === u.resolve(sig.params[i] as (typeof sig.params)[number], asm, owner.a, args).key)) ??
        (list.length === 1 ? list[0] : undefined);
      if (d) return own_(vm, d, on.t, args);
    }
    const { root } = u.layout(owner);
    if (root)
      return {
        owner: root,
        name,
        m: null,
        on: null,
        own: args,
        params: sig.params.map((p) => u.resolve(p, asm, root.a, args)),
        returns: u.resolve(sig.returns, asm, root.a, args),
        isStatic: !sig.instance,
      };
  }
  return { owner, name, m: null, on: null, own: args, params: sig.params.map((p) => u.resolve(p, asm, owner.a, args)), returns: u.resolve(sig.returns, asm, owner.a, args), isStatic: !sig.instance };
}
function own_(vm: Vm, d: MethodInfo, owner: RT, args: readonly RT[]): Target {
  const { u } = vm;
  const { asm } = d.type;
  return {
    owner,
    name: d.name,
    m: d,
    on: u.layout(owner),
    own: args,
    params: d.sig.params.map((p) => u.resolve(p, asm, owner.a, args)),
    returns: u.resolve(d.sig.returns, asm, owner.a, args),
    isStatic: d.isStatic,
  };
}
/** The field a token names: one of the plugin's own, or one of the app's by its name. */
function fieldOf(vm: Vm, t: Token, m: MethodInfo, cls: readonly RT[], own: readonly RT[]): { owner: RT; f: FieldInfo | null; name: string; t: RT; l: Layout | null } {
  const { u } = vm;
  const asm = m.type.asm;
  const { pe } = asm;
  if (t.table === T.Field) {
    const f = asm.fields.get(t.row) as FieldInfo;
    const owner = u.make(f.type.name, f.type.generics ? cls.slice(0, f.type.generics) : [], { value: f.type.isValue, il: f.type, full: f.type.name });
    return { owner, f, name: f.name, t: u.resolve(f.sig, asm, owner.a, []), l: u.layout(owner) };
  }
  const owner = u.token(pe.coded(T.MemberRef, t.row, 0), asm, cls, own);
  const name = pe.text(T.MemberRef, t.row, 1);
  if (owner.il) {
    for (let l: Layout | null = u.layout(owner); l; l = l.base) {
      const f = l.type.fields.find((x) => x.name === name);
      if (f) return { owner: l.t, f, name, t: u.resolve(f.sig, l.type.asm, l.t.a, []), l };
    }
  }
  const b = pe.blobOf(T.MemberRef, t.row, 2);
  b.byte();
  return { owner, f: null, name, t: u.resolve(b.type(), asm, owner.a, []), l: null };
}

/** Calls a delegate with values as code has them, at once. */
export function invoke(vm: Vm, d: MadeDelegate, args: readonly V[], params: readonly RT[], returns: RT): V {
  const { glue } = vm;
  return glue.into(returns, d(...params.map((p, i) => glue.outOf(p, args[i])))) ?? null;
}

export function compileMethod(vm: Vm, m: MethodInfo, cls: readonly RT[], own: readonly RT[]): Code {
  const { u, glue } = vm;
  const asm = m.type.asm;
  const { pe } = asm;
  const name = `${m.type.name}.${m.name}`;
  const typeOf = u.make(m.type.name, [...cls], { value: m.type.isValue, il: m.type, full: m.type.name });
  const addressOf = (t: RT): RT => u.make('&', [t]);
  const params = [...(m.isStatic ? [] : [m.type.isValue ? addressOf(typeOf) : typeOf]), ...m.sig.params.map((p) => u.resolve(p, asm, cls, own))];
  const returns = u.resolve(m.sig.returns, asm, cls, own);
  const only = (op: Op): Code => ({ name, module: asm, ops: [op], clauses: [], start: params.map(() => null), made: [], base: params.length, count: params.length });
  if (m.native) return only(() => fail('NotSupportedException', `${m.name} asks another program for something (${m.native}), which a plugin cannot reach here.`));
  const body = m.isAbstract ? null : pe.body(m.row);
  if (!body) return only(() => fail('NotImplementedException', `${name} has no code of its own.`));

  const code = decode(body.code);
  const locals = body.locals.map((s) => u.resolve(s, asm, cls, own));
  const places = [...params, ...locals];
  const base = places.length;
  const constants = base + body.stack + 2;
  const start: V[] = new Array<V>(constants).fill(null);
  const made: { at: number; zero: () => V }[] = [];
  for (const [i, t] of locals.entries()) {
    const zero = u.zero(t);
    if (u.isInPlace(t)) made.push({ at: params.length + i, zero });
    else start[params.length + i] = zero();
  }
  const kept = new Map<V, number>();
  const konst = (v: V): number => {
    // (Nought and minus nought are two numbers.)
    const key = Object.is(v, -0) ? '-0' : v;
    let k = kept.get(key);
    if (k === undefined) {
      k = start.length;
      start.push(v);
      kept.set(key, k);
    }
    return k;
  };

  const indexAt = new Map<number, number>(code.map((c, i) => [c.at, i]));
  const labels = new Map<number, Label>();
  const label = (offset: number): Label => {
    let l = labels.get(offset);
    if (!l) {
      l = { at: -1, types: null };
      labels.set(offset, l);
    }
    return l;
  };
  /** Places whose address is taken somewhere: what is read from them is moved at once. */
  const taken = new Set<number>();
  for (const c of code) {
    if (c.op === 0x0f || c.op === 0xfe0a) taken.add(c.arg);
    else if (c.op === 0x12 || c.op === 0xfe0d) taken.add(params.length + c.arg);
    for (const t of c.to) label(t);
  }
  const holdsAddresses = locals.some((t) => t.n === '&');
  const nothing = u.make('null');
  const [INT, LONG, FLOAT, DOUBLE, OBJECT, STRING, NINT] = ['int', 'long', 'float', 'double', 'object', 'string', 'nint'].map((n) => u.prim(n)) as [RT, RT, RT, RT, RT, RT, RT];
  for (const c of body.clauses) {
    for (const o of [c.from, c.to, c.handler, c.handlerEnd]) label(o);
    label(c.handler).types = c.kind === 'catch' ? [u.token(c.type as Token, asm, cls, own)] : c.kind === 'filter' ? [OBJECT] : [];
    if (c.kind === 'filter') label(c.filter).types = [OBJECT];
  }

  const ops: Op[] = [];
  let stack: Slot[] = [];
  let reachable = true;
  let skip = -1;
  let index = 0;

  const home = (k: number): number => base + k;
  const emit = (op: Op): void => {
    ops.push(op);
  };
  const isStruct = (t: RT): boolean => u.isInPlace(t);
  /** Moves a value to a place, a structure as a copy when it is another place's too. */
  const move = (s: Slot, to: number): void => {
    const { at: a, t } = s;
    if (s.address) {
      if (isStruct(t.a[0] as RT)) emit((r) => void (r[to] = r[a]));
      else emit((r) => void (r[to] = new SlotRef(r, a)));
    } else if (!s.owned && isStruct(t)) emit((r) => void (r[to] = val(r[a])));
    else if (a !== to) emit((r) => void (r[to] = r[a]));
  };
  /** Has everything on the stack stand in the places the stack has: where two ways of a method meet, both have it there. */
  const settle = (): void => {
    stack = stack.map((s, k) => {
      if (s.at === home(k) && !s.address && (s.owned || !isStruct(s.t))) return s;
      move(s, home(k));
      return { t: s.t, at: home(k), owned: true };
    });
  };
  const pop = (): Slot => {
    const s = stack.pop();
    if (!s) throw new Error('nothing on the stack');
    return s;
  };
  /** The place of a value; an address is made a thing first, where it is needed as one. */
  const read = (s: Slot): number => {
    if (!s.address) return s.at;
    const to = home(stack.length + depthOf);
    depthOf++;
    move(s, to);
    return to;
  };
  let depthOf = 0;
  /** The place of a value to be kept somewhere: a copy of it, when it is another place's too. */
  const keep = (s: Slot): { at: number; copy: boolean } => ({ at: read(s), copy: !s.address && !s.owned && isStruct(s.t) });
  const push = (t: RT, place: number, owned = true, address = false): void => {
    stack.push(address ? { t, at: place, owned, address } : { t, at: place, owned });
  };
  /** Where a step's answer goes: straight into a local, when that is what follows. */
  const out = (t: RT): number => {
    const next = code[index + 1];
    if (next && !labels.has(next.at)) {
      const n = next.op >= 0x0a && next.op <= 0x0d ? next.op - 0x0a : next.op === 0x13 || next.op === 0xfe0e ? next.arg : -1;
      if (n >= 0) {
        const place = params.length + n;
        if ((!taken.has(place) || !isStruct(locals[n] as RT)) && !stack.some((s) => s.at === place)) {
          skip = index + 1;
          return place;
        }
      }
    }
    const to = home(stack.length);
    push(t, to);
    return to;
  };
  const kindOf = (s: Slot): string => (s.t === nothing ? 'o' : u.kind(s.t));
  const jump = (offset: number): Label => {
    const l = label(offset);
    if (!l.types) l.types = stack.map((s) => s.t);
    else if (l.at < 0) l.types = l.types.map((t, i) => (t === nothing ? (stack[i]?.t ?? t) : t));
    return l;
  };

  /* ------------------------------------------------------- calls -- */

  /** How each argument is handed over: as it is, as a copy, or as an address made for it. */
  const handing = (slots: readonly Slot[]): { from: number[]; how: number[]; plain: boolean } => {
    const how = slots.map((s) => (s.address ? (isStruct(s.t.a[0] as RT) ? 0 : 2) : !s.owned && isStruct(s.t) ? 1 : 0));
    return { from: slots.map((s) => s.at), how, plain: how.every((h) => h === 0) };
  };
  const hand = (r: V[], from: readonly number[], how: readonly number[], i: number): V => {
    const v = r[from[i] as number];
    return how[i] === 0 ? v : how[i] === 1 ? val(v) : new SlotRef(r, from[i] as number);
  };
  /** Goes into a method of the plugin's own. */
  const enter = (t: Target, slots: readonly Slot[], to: number): void => {
    const { from, how, plain } = handing(slots);
    const n = from.length;
    const d = t.m as MethodInfo;
    const on = t.on as Layout;
    const begins = d.isStatic && on.type.byName.has('.cctor');
    let c: Code | null = null;
    emit((r, f, vm) => {
      if (begins && on.state === 0) {
        f.place = vm.modeller?.place ?? 0;
        vm.ready(on);
      }
      c ??= vm.code(d, on.t.a, t.own);
      const g = new Frame(c, f);
      if (plain) for (let i = 0; i < n; i++) g.r[i] = r[from[i] as number];
      else for (let i = 0; i < n; i++) g.r[i] = hand(r, from, how, i);
      f.to = to;
      vm.top = g;
      return true;
    });
  };
  /** Calls a method of the plugin's own that depends on what it is called on. */
  const dispatch = (t: Target, slots: readonly Slot[], to: number, virtual: boolean): void => {
    const { from, how } = handing(slots);
    const n = from.length;
    const host = t.m ? null : glue.method(t, virtual);
    let had: Layout | null = null;
    let found: Code | null = null;
    emit((r, f, vm) => {
      let self = r[from[0] as number];
      if (slots[0]?.address === undefined && self instanceof Ref) self = self.get();
      if (self instanceof IlObject) {
        if (virtual) {
          if (self.$l !== had) {
            had = self.$l;
            const w = u.find(had, t.name, t.params, t.owner, t.own);
            found = w && 'm' in w ? vm.code(w.m, w.on.t.a, t.own) : null;
          }
          if (found) {
            const g = new Frame(found, f);
            g.r[0] = self;
            for (let i = 1; i < n; i++) g.r[i] = hand(r, from, how, i);
            f.to = to;
            vm.top = g;
            return true;
          }
        }
        if (!host) return fail('MissingMethodException', `${self.$n} has no ${t.name}.`);
      }
      if (self === null || self === undefined) return isNull();
      if (!host) return fail('InvalidCastException', `${t.name} is asked of something that is no ${t.owner.n}.`);
      f.place = vm.modeller?.place ?? 0;
      const args = new Array<V>(n);
      args[0] = self;
      for (let i = 1; i < n; i++) args[i] = hand(r, from, how, i);
      r[to] = host(args);
      return undefined;
    });
  };
  /** Calls one of the app's own functions. */
  const callHost = (t: Target, slots: readonly Slot[], to: number): void => {
    const fast = glue.fast(t);
    const { from, how, plain } = handing(slots);
    const n = from.length;
    if (fast && plain && n <= 3) {
      const [a, b, c] = from as [number, number, number];
      const { call, into, outOf } = fast;
      const [x, y, z] = outOf;
      if (n === 1)
        emit((r, f, vm) => {
          f.place = vm.modeller?.place ?? 0;
          const v = call(x ? x(r[a]) : r[a]);
          r[to] = into ? into(v) : (v ?? null);
        });
      else if (n === 2)
        emit((r, f, vm) => {
          f.place = vm.modeller?.place ?? 0;
          const v = call(x ? x(r[a]) : r[a], y ? y(r[b]) : r[b]);
          r[to] = into ? into(v) : (v ?? null);
        });
      else if (n === 3)
        emit((r, f, vm) => {
          f.place = vm.modeller?.place ?? 0;
          const v = call(x ? x(r[a]) : r[a], y ? y(r[b]) : r[b], z ? z(r[c]) : r[c]);
          r[to] = into ? into(v) : (v ?? null);
        });
      else
        emit((r, f, vm) => {
          f.place = vm.modeller?.place ?? 0;
          const v = call();
          r[to] = into ? into(v) : (v ?? null);
        });
      return;
    }
    const host = glue.method(t, false);
    emit((r, f, vm) => {
      f.place = vm.modeller?.place ?? 0;
      const args = new Array<V>(n);
      for (let i = 0; i < n; i++) args[i] = hand(r, from, how, i);
      r[to] = host(args) ?? null;
    });
  };
  const call = (c: Ins, virtual: boolean, constrained: RT | null): void => {
    const t = target(vm, tokenOf(c.arg), m, cls, own);
    const count = t.params.length + (t.isStatic ? 0 : 1);
    const slots = stack.splice(stack.length - count, count);
    if (slots.length < count) throw new Error('too few on the stack');
    const self = slots[0] as Slot;
    const answer = (): number => (t.returns.n === 'void' ? home(stack.length) : out(t.returns));

    // Any number of directions: the list has three methods of its own.
    if (t.owner.n === '[]') return onGrid(t, slots, answer);
    // A delegate's Invoke: straight into the method it stands for.
    if (t.name === 'Invoke' && !t.isStatic && glue.isDelegate(t.owner)) return callDelegate(t, slots, answer());
    if (t.name === 'InitializeArray' && t.owner.n === 'RuntimeHelpers') {
      const [a, b] = slots.map((s) => s.at) as [number, number];
      const of = (self.t.n === '[]' ? self.t.a[0] : undefined) ?? INT;
      emit((r) => glue.fillArray(r[a] as unknown[], r[b], of));
      return;
    }
    if (constrained) {
      // Asked of a thing whose type is known only by its name: a value answers itself, or is taken as an object first.
      const place = self.address ? self.at : -1;
      // (What may be nothing answers even then.)
      if (constrained.n === '?') return nullable({ ...t, owner: constrained }, slots, answer());
      if (constrained.il?.isValue && !constrained.il.isEnum) {
        const w = u.find(u.layout(constrained), t.name, t.params, t.owner, t.own);
        if (w && 'm' in w) return enter({ ...t, m: w.m, on: w.on }, slots, answer());
      }
      const box = glue.box(constrained);
      const a = home(stack.length);
      const from = self.at;
      if (constrained.value) emit(place >= 0 ? (r) => void (r[a] = box(r[place])) : (r) => void (r[a] = box(r[from] instanceof Ref ? (r[from] as Ref).get() : r[from])));
      else emit(place >= 0 ? (r) => void (r[a] = r[place]) : (r) => void (r[a] = (r[from] as Ref).get()));
      const boxed: Slot = { t: constrained.value ? OBJECT : constrained, at: a, owned: true };
      return dispatch(t, [boxed, ...slots.slice(1)], answer(), true);
    }
    if (t.m) {
      if (t.m.native) return enter(t, slots, answer());
      if (t.isStatic) return enter(t, slots, answer());
      if (virtual && (t.m.isVirtual || t.owner.il?.isInterface)) return dispatch(t, slots, answer(), true);
      if (short(t, slots, answer)) return;
      if (virtual && !t.m.type.isValue) {
        const a = self.at;
        emit((r) => (r[a] === null ? isNull() : undefined));
      }
      return enter(t, slots, answer());
    }
    // The beginning of what an object is made from.
    if (t.name === '.ctor') return beginAs(t, slots);
    if (t.isStatic) return callHost(t, slots, answer());
    if (t.owner.n === '?') return nullable(t, slots, answer());
    // One of the app's own types: the object may still be of a type of the plugin's that is made from it.
    if (!t.owner.value && t.owner.n !== 'string') return dispatch(t, slots, answer(), virtual);
    if (self.address && !isStruct(self.t.a[0] as RT)) {
      // Read where it stands: no address has to be made for that.
      return callHost(t, [{ t: self.t.a[0] as RT, at: self.at, owned: true }, ...slots.slice(1)], answer());
    }
    return callHost(t, slots, answer());
  };
  /** A method that only gives a field, or only sets one, is done on the spot. */
  const short = (t: Target, slots: readonly Slot[], answer: () => number): boolean => {
    const d = t.m as MethodInfo;
    if (d.sig.generics || d.isAbstract) return false;
    const b = d.type.asm.pe.body(d.row)?.code;
    if (b?.[0] !== 0x02) return false;
    const get = b.length === 7 && b[1] === 0x7b && b[6] === 0x2a;
    const set = b.length === 8 && b[1] === 0x03 && b[2] === 0x7d && b[7] === 0x2a;
    if (!get && !set) return false;
    const p = get ? 2 : 3;
    const token = tokenOf(((b[p] as number) | ((b[p + 1] as number) << 8) | ((b[p + 2] as number) << 16) | ((b[p + 3] as number) << 24)) >>> 0);
    const w = fieldOf(vm, token, d, (t.on as Layout).t.a, []);
    if (!w.l || !w.f || w.f.isStatic) return false;
    const k = w.l.place.get(w.f.row) as number;
    const self = slots[0] as Slot;
    if (self.address && !isStruct(self.t.a[0] as RT)) return false;
    const a = self.at;
    if (get) {
      const to = answer();
      if (isStruct(w.t)) emit((r) => void (r[to] = val((r[a] as IlObject).$f[k])));
      else emit((r) => void (r[to] = (r[a] as IlObject).$f[k]));
    } else {
      const s = slots[1] as Slot;
      if (s.address) return false;
      const v = s.at;
      if (!s.owned && isStruct(s.t)) emit((r) => void ((r[a] as IlObject).$f[k] = val(r[v])));
      else emit((r) => void ((r[a] as IlObject).$f[k] = r[v]));
    }
    return true;
  };
  const beginAs = (t: Target, slots: readonly Slot[]): void => {
    const self = slots[0] as Slot;
    const rest = slots.slice(1);
    const { from, how } = handing(rest);
    if (t.owner.n === 'object') return;
    const a = self.at;
    if (self.address || self.t.n === '&') {
      // A structure made in its place.
      const make = glue.maker(t);
      const struct = isStruct(t.owner);
      const direct = self.address === true;
      emit((r, f, vm) => {
        f.place = vm.modeller?.place ?? 0;
        const v = make(from.map((_, i) => hand(r, from, how, i)));
        if (direct) r[a] = v;
        else if (struct) assign(r[a], v);
        else (r[a] as Ref).set(v);
      });
      return;
    }
    const make = glue.maker(t);
    emit((r, f, vm) => {
      f.place = vm.modeller?.place ?? 0;
      const o = r[a] as IlObject;
      o.$h = make(
        from.map((_, i) => hand(r, from, how, i)),
        o,
      );
    });
  };
  const nullable = (t: Target, slots: readonly Slot[], to: number): void => {
    const self = slots[0] as Slot;
    const of = t.owner.a[0] as RT;
    const a = self.at;
    const get: (r: V[]) => V = self.address ? (r) => r[a] : (r) => (r[a] instanceof Ref ? (r[a] as Ref).get() : r[a]);
    const zero = u.zero(of);
    switch (t.name) {
      case 'get_HasValue':
        return emit((r) => void (r[to] = get(r) === null ? 0 : 1));
      case 'get_Value':
        return emit((r) => {
          const v = get(r);
          if (v === null) fail('InvalidOperationException', 'Nullable object must have a value.');
          r[to] = val(v);
        });
      case 'GetValueOrDefault': {
        const other = slots[1]?.at;
        return emit((r) => {
          const v = get(r);
          r[to] = val(v === null ? (other === undefined ? zero() : r[other]) : v);
        });
      }
      default: {
        // ToString, Equals, GetHashCode: as what it holds.
        const box = glue.box(of);
        const host = glue.method({ ...t, owner: OBJECT }, true);
        const { from, how } = handing(slots);
        const empty = t.name === 'ToString' ? '' : 0;
        emit((r) => {
          const v = get(r);
          const args = from.map((_, i) => (i ? hand(r, from, how, i) : v));
          if (v === null) r[to] = t.name === 'Equals' && args[1] === null ? 1 : empty;
          else {
            args[0] = box(v);
            r[to] = host(args);
          }
        });
      }
    }
  };
  const callDelegate = (t: Target, slots: readonly Slot[], to: number): void => {
    const { from, how } = handing(slots);
    const n = from.length;
    emit((r, f, vm) => {
      const d = r[from[0] as number] as MadeDelegate | null;
      if (d === null || d === undefined) return isNull();
      const k = d.$d;
      if (k?.method.m) {
        const { method, target: on } = k;
        const c = vm.code(method.m as MethodInfo, (method.on as Layout).t.a, method.own);
        const g = new Frame(c, f);
        // A method that is not static has its object first; one that is may have been given one too.
        const first = c.count - (n - 1);
        if (first === 1) g.r[0] = on;
        for (let i = 1; i < n; i++) g.r[first + i - 1] = hand(r, from, how, i);
        f.to = to;
        vm.top = g;
        return true;
      }
      f.place = vm.modeller?.place ?? 0;
      const args = new Array<V>(n - 1);
      for (let i = 1; i < n; i++) args[i - 1] = hand(r, from, how, i);
      r[to] = invoke(vm, d, args, t.params, t.returns);
      return undefined;
    });
  };
  /** Lists found by two or more numbers have their elements given and set by methods. */
  const onGrid = (t: Target, slots: readonly Slot[], answer: () => number): void => {
    const of = t.owner.a[0] as RT;
    const [into, outOf] = [glue.inner(of), glue.outer(of)];
    const ix = slots.slice(1, 1 + (t.owner.dims ?? 1)).map((s) => s.at);
    const a = (slots[0] as Slot).at;
    if (t.name === 'Set') {
      const s = keep(slots[slots.length - 1] as Slot);
      emit((r) => {
        const v = s.copy ? val(r[s.at]) : r[s.at];
        (r[a] as Grid).$put(
          ix.map((i) => r[i]),
          outOf ? outOf(v) : v,
        );
      });
      return;
    }
    const to = answer();
    if (t.name === 'Get') {
      emit((r) => {
        const v = (r[a] as Grid).$get(...ix.map((i) => r[i]));
        r[to] = into ? into(v) : val(v);
      });
      return;
    }
    const struct = isStruct(of);
    emit((r) => {
      const g = r[a] as Grid;
      const k = ix.map((i) => r[i]);
      const v = g.$get(...k);
      r[to] = struct
        ? v
        : new MadeRef(
            () => (into ? into(g.$get(...k)) : g.$get(...k)),
            (x) => g.$put(k, outOf ? outOf(x) : x),
          );
    });
  };
  const makeNew = (c: Ins): void => {
    const t = target(vm, tokenOf(c.arg), m, cls, own);
    const slots = stack.splice(stack.length - t.params.length, t.params.length);
    const { owner } = t;
    if (owner.n === '[]') {
      const of = owner.a[0] as RT;
      const ix = slots.map((s) => s.at);
      const zero = u.hostZero(of);
      const to = out(owner);
      emit(
        (r) =>
          void (r[to] = new Grid(
            ix.map((i) => r[i] as number),
            zero,
          )),
      );
      return;
    }
    if (glue.isDelegate(owner)) {
      const [a, b] = slots.map((s) => read(s)) as [number, number];
      depthOf = 0;
      const to = out(owner);
      emit((r, _f, vm) => void (r[to] = vm.glue.delegate(r[a], r[b] as Method, owner)));
      return;
    }
    if (!t.m) {
      const make = glue.maker(t);
      const { from, how } = handing(slots);
      const to = out(owner);
      const n = from.length;
      emit((r, f, vm) => {
        f.place = vm.modeller?.place ?? 0;
        const args = new Array<V>(n);
        for (let i = 0; i < n; i++) args[i] = hand(r, from, how, i);
        r[to] = make(args) ?? null;
      });
      return;
    }
    const { from, how, plain } = handing(slots);
    const n = from.length;
    const d = t.m;
    const on = t.on as Layout;
    const to = out(owner);
    let ready: Code | null = null;
    emit((r, f, vm) => {
      if (on.state === 0) {
        f.place = vm.modeller?.place ?? 0;
        vm.ready(on);
      }
      ready ??= vm.code(d, on.t.a, []);
      const o = vm.fresh(on);
      const g = new Frame(ready, f);
      g.r[0] = o;
      if (plain) for (let i = 0; i < n; i++) g.r[i + 1] = r[from[i] as number];
      else for (let i = 0; i < n; i++) g.r[i + 1] = hand(r, from, how, i);
      g.made = o;
      f.to = to;
      vm.top = g;
      return true;
    });
  };

  /* -------------------------------------------------------- steps -- */

  const load = (place: number): void => {
    const t = places[place] as RT;
    if (taken.has(place)) {
      const to = out(t);
      if (isStruct(t)) emit((r) => void (r[to] = val(r[place])));
      else emit((r) => void (r[to] = r[place]));
    } else push(t, place, false);
  };
  const store = (place: number): void => {
    const s = pop();
    const t = places[place] as RT;
    // What still stands on the stack from there is moved away first.
    stack = stack.map((x, k) => {
      if (x.at !== place || x.address) return x;
      move({ ...x, owned: true }, home(k));
      return { t: x.t, at: home(k), owned: !taken.has(place) };
    });
    const v = read(s);
    const copy = !s.address && !s.owned && isStruct(s.t);
    if (isStruct(t) && taken.has(place) && holdsAddresses) emit(copy ? (r) => assign(r[place], val(r[v])) : (r) => assign(r[place], r[v]));
    else if (copy) emit((r) => void (r[place] = val(r[v])));
    else if (v !== place) emit((r) => void (r[place] = r[v]));
  };
  const address = (place: number): void => push(addressOf(places[place] as RT), place, true, true);

  const branch = (c: Ins, test: (r: V[]) => boolean): void => {
    const to = c.to[0] as number;
    settleBut();
    const l = jump(to);
    if (to <= c.at)
      emit((r, f, vm) => {
        if (!test(r)) return;
        f.pc = l.at;
        if ((++vm.steps & 0x3ff) === 0) vm.tick();
      });
    else
      emit((r, f) => {
        if (test(r)) f.pc = l.at;
      });
  };
  /** Before a jump what stays on the stack has to stand where the other way has it too. */
  const settleBut = (): void => settle();
  const goto = (to: number, from: number): void => {
    settle();
    const l = jump(to);
    if (to <= from)
      emit((_r, f, vm) => {
        f.pc = l.at;
        if ((++vm.steps & 0x3ff) === 0) vm.tick();
      });
    else
      emit((_r, f) => {
        f.pc = l.at;
      });
    reachable = false;
  };
  const compare = (c: Ins, name: string, unsigned: boolean): ((r: V[]) => boolean) => {
    const [y, x] = [pop(), pop()];
    const kind = kindOf(x) === 'o' || kindOf(y) === 'o' ? 'o' : kindOf(x) === 'v' ? 'o' : kindOf(x);
    const [a, b] = [read(x), read(y)];
    void c;
    if (kind === 'i4' || kind === 'f') {
      if (!unsigned || name === 'eq' || name === 'ne') {
        switch (name) {
          case 'eq':
            return (r) => r[a] === r[b];
          case 'ne':
            return (r) => r[a] !== r[b];
          case 'lt':
            return (r) => (r[a] as number) < (r[b] as number);
          case 'gt':
            return (r) => (r[a] as number) > (r[b] as number);
          case 'le':
            return (r) => (r[a] as number) <= (r[b] as number);
          default:
            return (r) => (r[a] as number) >= (r[b] as number);
        }
      }
    }
    const f = relation(name, kind, unsigned);
    return (r) => f(r[a], r[b]);
  };
  const binary = (c: Ins): void => {
    const [y, x] = [pop(), pop()];
    const kinds = [kindOf(x), kindOf(y)] as const;
    if (kinds[0] === '&' || kinds[1] === '&' || kinds[0] === 'o' || kinds[1] === 'o') {
      const to = out(x.t);
      emit(() => unsafe());
      void to;
      return;
    }
    const kind = kinds[0];
    const t = kind === 'i8' ? LONG : kind === 'f' ? (x.t === FLOAT && y.t === FLOAT ? FLOAT : DOUBLE) : x.t === NINT || y.t === NINT ? NINT : INT;
    const [a, b] = [x.at, y.at];
    const to = out(t);
    if (kind === 'i4') {
      switch (c.op) {
        case 0x58:
          return emit((r) => void (r[to] = ((r[a] as number) + (r[b] as number)) | 0));
        case 0x59:
          return emit((r) => void (r[to] = ((r[a] as number) - (r[b] as number)) | 0));
        case 0x5a:
          return emit((r) => void (r[to] = Math.imul(r[a] as number, r[b] as number)));
      }
      const f = (arithmetic[c.op] as (typeof arithmetic)[number])[0];
      return emit((r) => void (r[to] = f(r[a] as number, r[b] as number)));
    }
    if (kind === 'f') {
      if (t === FLOAT) {
        const f =
          c.op === 0x58
            ? (p: number, q: number) => p + q
            : c.op === 0x59
              ? (p: number, q: number) => p - q
              : c.op === 0x5a
                ? (p: number, q: number) => p * q
                : (arithmetic[c.op] as (typeof arithmetic)[number])[1];
        return emit((r) => void (r[to] = Math.fround(f(r[a] as number, r[b] as number))));
      }
      switch (c.op) {
        case 0x58:
          return emit((r) => void (r[to] = (r[a] as number) + (r[b] as number)));
        case 0x59:
          return emit((r) => void (r[to] = (r[a] as number) - (r[b] as number)));
        case 0x5a:
          return emit((r) => void (r[to] = (r[a] as number) * (r[b] as number)));
        case 0x5b:
          return emit((r) => void (r[to] = (r[a] as number) / (r[b] as number)));
      }
      const f = (arithmetic[c.op] as (typeof arithmetic)[number])[1];
      return emit((r) => void (r[to] = f(r[a] as number, r[b] as number)));
    }
    // (How far a long one is shifted is a plain whole number.)
    const by = kinds[1] !== 'i8';
    const f: (p: bigint, q: bigint) => bigint =
      c.op === 0x58 ? (p, q) => i64(p + q) : c.op === 0x59 ? (p, q) => i64(p - q) : c.op === 0x5a ? (p, q) => i64(p * q) : (arithmetic[c.op] as (typeof arithmetic)[number])[2];
    emit(by ? (r) => void (r[to] = f(r[a] as bigint, BigInt(r[b] as number))) : (r) => void (r[to] = f(r[a] as bigint, r[b] as bigint)));
  };
  /** An object's field, whose object may be the plugin's own or one of the app's. */
  const loadField = (c: Ins, wantsAddress: boolean): void => {
    const s = pop();
    const w = fieldOf(vm, tokenOf(c.arg), m, cls, own);
    const a = s.address && !isStruct(s.t.a[0] as RT) ? read(s) : s.at;
    depthOf = 0;
    if (w.f?.isStatic) return staticField(w.l as Layout, w.f, w.t, wantsAddress);
    const struct = isStruct(w.t);
    if (!w.l || !w.f) {
      const field = glue.field(w.owner, w.name, w.t);
      const to = out(wantsAddress ? addressOf(w.t) : w.t);
      if (!wantsAddress) return emit((r) => void (r[to] = field.get(r[a])));
      return emit((r) => {
        const o = r[a];
        r[to] = struct
          ? field.raw(o)
          : new MadeRef(
              () => field.get(o),
              (x) => field.set(o, x),
            );
      });
    }
    const k = w.l.place.get(w.f.row) as number;
    const to = out(wantsAddress ? addressOf(w.t) : w.t);
    if (wantsAddress && !struct) return emit((r) => void (r[to] = new SlotRef((r[a] as IlObject).$f, k)));
    if (wantsAddress || !struct) return emit((r) => void (r[to] = (r[a] as IlObject).$f[k]));
    emit((r) => void (r[to] = val((r[a] as IlObject).$f[k])));
  };
  const storeField = (c: Ins): void => {
    const [v, o] = [pop(), pop()];
    const w = fieldOf(vm, tokenOf(c.arg), m, cls, own);
    const s = keep(v);
    depthOf = 0;
    if (w.f?.isStatic) return storeStatic(w.l as Layout, w.f, s);
    const a = o.at;
    const x = s.at;
    if (!w.l || !w.f) {
      const field = glue.field(w.owner, w.name, w.t);
      return emit((r) => field.set(r[a], s.copy ? val(r[x]) : r[x]));
    }
    const k = w.l.place.get(w.f.row) as number;
    if (s.copy) emit((r) => void ((r[a] as IlObject).$f[k] = val(r[x])));
    else emit((r) => void ((r[a] as IlObject).$f[k] = r[x]));
  };
  const staticField = (l: Layout, f: FieldInfo, t: RT, wantsAddress: boolean): void => {
    const k = l.staticPlace.get(f.row) as number;
    const struct = isStruct(t);
    const to = out(wantsAddress ? addressOf(t) : t);
    const get: (l: Layout) => V = wantsAddress && !struct ? (x) => new SlotRef(x.statics, k) : wantsAddress || !struct ? (x) => x.statics[k] : (x) => val(x.statics[k]);
    if (l.state === 2) emit((r) => void (r[to] = get(l)));
    else
      emit((r, f_, vm) => {
        if (l.state === 0) {
          f_.place = vm.modeller?.place ?? 0;
          vm.ready(l);
        }
        r[to] = get(l);
      });
  };
  const storeStatic = (l: Layout, f: FieldInfo, s: { at: number; copy: boolean }): void => {
    const k = l.staticPlace.get(f.row) as number;
    emit((r, f_, vm) => {
      if (l.state === 0) {
        f_.place = vm.modeller?.place ?? 0;
        vm.ready(l);
      }
      l.statics[k] = s.copy ? val(r[s.at]) : r[s.at];
    });
  };
  const loadElement = (t: RT | null): void => {
    const [i, a] = [pop().at, pop()];
    const of = a.t.n === '[]' ? (a.t.a[0] as RT) : (t ?? OBJECT);
    const into = glue.inner(of);
    const p = a.at;
    const to = out(of);
    if (!into)
      emit((r) => {
        const list = r[p] as V[];
        const k = r[i] as number;
        r[to] = k >= 0 && k < list.length ? list[k] : outside();
      });
    else emit((r) => void (r[to] = into(at(r[p], r[i]))));
  };
  const storeElement = (t: RT | null): void => {
    const [v, i, a] = [pop(), pop(), pop()];
    const of = a.t.n === '[]' ? (a.t.a[0] as RT) : (t ?? OBJECT);
    const outOf = glue.outer(of);
    const s = keep(v);
    depthOf = 0;
    const [p, q, x] = [a.at, i.at, s.at];
    emit((r) => {
      const list = r[p] as V[];
      const k = r[q] as number;
      if (list === null) isNull();
      if (k < 0 || k >= list.length) outside();
      const w = s.copy ? val(r[x]) : r[x];
      list[k] = outOf ? outOf(w) : w;
    });
  };
  const elementAddress = (of: RT): void => {
    const [i, a] = [pop().at, pop().at];
    const struct = isStruct(of);
    const [into, outOf, zero] = [glue.inner(of), glue.outer(of), u.zero(of)];
    const to = out(addressOf(of));
    if (struct)
      emit((r) => {
        const list = r[a] as V[];
        const k = r[i] as number;
        let v = at(list, k);
        if (v === null || v === undefined) {
          v = zero();
          list[k] = v;
        }
        r[to] = v;
      });
    else if (!into && !outOf)
      emit((r) => {
        at(r[a], r[i]);
        r[to] = new SlotRef(r[a] as V[], r[i] as number);
      });
    else
      emit((r) => {
        const list = r[a] as V[];
        const k = r[i] as number;
        at(list, k);
        r[to] = new MadeRef(
          () => (into ? into(list[k]) : list[k]),
          (x) => {
            list[k] = outOf ? outOf(x) : x;
          },
        );
      });
  };
  /** What stands at an address. */
  const loadThrough = (t: RT): void => {
    const s = pop();
    const a = s.at;
    const to = out(t);
    if (isStruct(t)) return emit((r) => void (r[to] = val(r[a] instanceof Ref ? (r[a] as Ref).get() : r[a])));
    if (s.address) return emit((r) => void (r[to] = r[a]));
    emit((r) => {
      const p = r[a];
      r[to] = p instanceof Ref ? p.get() : p === null ? isNull() : unsafe();
    });
  };
  const storeThrough = (t: RT): void => {
    const [v, p] = [pop(), pop()];
    const s = keep(v);
    depthOf = 0;
    const a = p.at;
    const x = s.at;
    if (p.address) {
      if (isStruct(t) && holdsAddresses) emit((r) => assign(r[a], s.copy ? val(r[x]) : r[x]));
      else emit((r) => void (r[a] = s.copy ? val(r[x]) : r[x]));
      return;
    }
    if (isStruct(t)) emit((r) => (r[a] instanceof Ref ? (r[a] as Ref).set(s.copy ? val(r[x]) : r[x]) : assign(r[a], s.copy ? val(r[x]) : r[x])));
    else
      emit((r) => {
        const q = r[a];
        if (q instanceof Ref) q.set(r[x]);
        else if (q === null) isNull();
        else unsafe();
      });
  };

  let constrained: RT | null = null;
  const typeAt = (c: Ins): RT => u.token(tokenOf(c.arg), asm, cls, own);

  const step = (c: Ins): void => {
    const { op } = c;
    depthOf = 0;
    if (op >= 0x02 && op <= 0x05) return load(op - 0x02);
    if (op >= 0x06 && op <= 0x09) return load(params.length + op - 0x06);
    if (op >= 0x0a && op <= 0x0d) return store(params.length + op - 0x0a);
    if (op >= 0x15 && op <= 0x1e) return push(INT, konst(op - 0x16));
    if (op >= 0x58 && op <= 0x64) return binary(c);
    if (op >= 0xd6 && op <= 0xdb) return binary(c);
    if (op >= 0x46 && op <= 0x50) {
      const p = stack[stack.length - 1];
      const real = p?.t.n === '&' ? (p.t.a[0] as RT) : null;
      return loadThrough(real && (op === 0x50 || u.kind(real) === u.kind(u.prim(LOADS[op] as string))) ? real : u.prim(LOADS[op] as string));
    }
    if ((op >= 0x51 && op <= 0x57) || op === 0xdf) {
      const p = stack[stack.length - 2];
      return storeThrough(p?.t.n === '&' ? (p.t.a[0] as RT) : OBJECT);
    }
    if (op >= 0x90 && op <= 0x9a) return loadElement(u.prim(LOADS[op] as string));
    if (op >= 0x9b && op <= 0xa2) return storeElement(u.prim(STORES[op] as string));
    const cut = CUTS[op];
    if (cut) {
      const s = pop();
      const kind = kindOf(s);
      if (kind === '&' || kind === 'o') return push(NINT, read(s));
      const same = SAME[cut[0]];
      if (!cut[1] && same?.includes(s.t.n)) return push(u.prim(CUT_TYPE[cut[0]] as string), s.at);
      const f = cutter(kind, cut[0], cut[1]);
      const a = s.at;
      const to = out(u.prim(CUT_TYPE[cut[0].replace('.un', '')] as string));
      return emit((r) => void (r[to] = f(r[a])));
    }
    // Long and short jumps are the same but for their size.
    const near = op >= 0x39 && op <= 0x44 ? op - 0x0d : op;
    if (near === 0x2c || near === 0x2d) {
      const s = pop();
      const a = read(s);
      const kind = kindOf(s);
      const yes: (r: V[]) => boolean = kind === 'i8' ? (r) => r[a] !== 0n : kind === 'o' || kind === '&' || kind === 'v' ? (r) => r[a] !== null && r[a] !== undefined : (r) => r[a] !== 0;
      return branch(c, near === 0x2d ? yes : (r) => !yes(r));
    }
    const rel = BRANCHES[near];
    if (rel) return branch(c, compare(c, rel[0], rel[1]));
    const cmp = COMPARES[op];
    if (cmp) {
      const f = compare(c, cmp[0], cmp[1]);
      const to = out(INT);
      return emit((r) => void (r[to] = f(r) ? 1 : 0));
    }
    switch (op) {
      case 0x00:
      case 0x01:
      case 0xfe12:
      case 0xfe13:
      case 0xfe14:
      case 0xfe19:
      case 0xfe1e:
        return;
      case 0x0e:
      case 0xfe09:
        return load(c.arg);
      case 0x11:
      case 0xfe0c:
        return load(params.length + c.arg);
      case 0x0f:
      case 0xfe0a:
        return address(c.arg);
      case 0x12:
      case 0xfe0d:
        return address(params.length + c.arg);
      case 0x10:
      case 0xfe0b:
        return store(c.arg);
      case 0x13:
      case 0xfe0e:
        return store(params.length + c.arg);
      case 0x14:
        return push(nothing, konst(null));
      case 0x1f:
      case 0x20:
        return push(INT, konst(c.arg));
      case 0x21:
        return push(LONG, konst(c.long));
      case 0x22:
        return push(FLOAT, konst(c.arg));
      case 0x23:
        return push(DOUBLE, konst(c.arg));
      case 0x25: {
        const s = pop();
        if (s.address) {
          stack.push(s, s);
          return;
        }
        // The one above is the first to be used: a structure in both is copied then.
        stack.push(s);
        stack.push({ ...s, owned: !isStruct(s.t) });
        return;
      }
      case 0x26:
        pop();
        return;
      case 0x28:
        return call(c, false, null);
      case 0x6f: {
        const of = constrained;
        constrained = null;
        return call(c, true, of);
      }
      case 0x2a: {
        reachable = false;
        if (returns.n === 'void') return emit((_r, f, vm) => (vm.back(f, null), true));
        const s = pop();
        const a = read(s);
        const copy = !s.owned && isStruct(s.t) && taken.has(s.at);
        return emit(copy ? (r, f, vm) => (vm.back(f, val(r[a])), true) : (r, f, vm) => (vm.back(f, r[a]), true));
      }
      case 0x2b:
      case 0x38:
        return goto(c.to[0] as number, c.at);
      case 0x45: {
        const a = pop().at;
        settle();
        const list = c.to.map(jump);
        return emit((r, f) => {
          const k = r[a] as number;
          if (k >= 0 && k < list.length) f.pc = (list[k] as Label).at;
        });
      }
      case 0x65:
      case 0x66: {
        const s = pop();
        const kind = kindOf(s);
        const a = s.at;
        const to = out(s.t);
        if (op === 0x65)
          return emit(kind === 'i8' ? (r) => void (r[to] = i64(-(r[a] as bigint))) : kind === 'f' ? (r) => void (r[to] = -(r[a] as number)) : (r) => void (r[to] = -(r[a] as number) | 0));
        return emit(kind === 'i8' ? (r) => void (r[to] = ~(r[a] as bigint)) : (r) => void (r[to] = ~(r[a] as number)));
      }
      case 0x70: {
        // One thing copied from address to address.
        const t = typeAt(c);
        loadThrough(t);
        return storeThrough(t);
      }
      case 0x71:
        return loadThrough(typeAt(c));
      case 0x81:
        return storeThrough(typeAt(c));
      case 0x72:
        return push(STRING, konst(pe.literal(c.arg & 0xffffff)));
      case 0x73:
        return makeNew(c);
      case 0x74:
      case 0x75: {
        const t = typeAt(c);
        const s = pop();
        const a = s.at;
        const to = out(t.value ? OBJECT : t);
        return emit(op === 0x74 ? (r, _f, vm) => void (r[to] = vm.glue.cast(r[a], t)) : (r, _f, vm) => void (r[to] = vm.glue.isInstance(r[a], t) ? vm.glue.as(r[a], t) : null));
      }
      case 0x79: {
        const t = typeAt(c);
        const a = pop().at;
        const to = out(addressOf(t));
        const unbox = glue.unbox(t);
        return emit(isStruct(t) ? (r) => void (r[to] = r[a]) : (r) => void (r[to] = new SlotRef([unbox(r[a])], 0)));
      }
      case 0xa5: {
        const t = typeAt(c);
        const a = pop().at;
        const to = out(t);
        const unbox = glue.unbox(t);
        return emit((r) => void (r[to] = unbox(r[a])));
      }
      case 0x8c: {
        const t = typeAt(c);
        const s = pop();
        if (!t.value) {
          stack.push(s);
          return;
        }
        const box = glue.box(t);
        const a = s.at;
        const to = out(OBJECT);
        return emit((r) => void (r[to] = box(r[a])));
      }
      case 0x7a: {
        const a = pop().at;
        reachable = false;
        return emit((r, _f, vm) => vm.raise(r[a]));
      }
      case 0x7b:
        return loadField(c, false);
      case 0x7c:
        return loadField(c, true);
      case 0x7d:
        return storeField(c);
      case 0x7e:
      case 0x7f: {
        const w = fieldOf(vm, tokenOf(c.arg), m, cls, own);
        if (w.l && w.f) return staticField(w.l, w.f, w.t, op === 0x7f);
        const field = glue.staticField(w.owner, w.name, w.t);
        const to = out(w.t);
        return emit((r) => void (r[to] = field()));
      }
      case 0x80: {
        const w = fieldOf(vm, tokenOf(c.arg), m, cls, own);
        const s = keep(pop());
        if (w.l && w.f) return storeStatic(w.l, w.f, s);
        return emit(() => fail('MissingFieldException', `The field ${w.owner.n}.${w.name} cannot be set here.`));
      }
      case 0x8d: {
        const t = typeAt(c);
        const a = pop().at;
        const to = out(u.make('[]', [t]));
        const zero = u.hostZero(t);
        const struct = isStruct(t);
        const plain = struct ? null : zero();
        return emit((r) => {
          const n = Number(r[a]);
          if (n < 0) fail('OverflowException', 'An array cannot have fewer than no elements.');
          const list = new Array<unknown>(n);
          if (struct) for (let i = 0; i < n; i++) list[i] = zero();
          else list.fill(plain);
          r[to] = glue.typed(list, t);
        });
      }
      case 0x8e: {
        const a = pop().at;
        const to = out(NINT);
        return emit((r) => void (r[to] = (r[a] as V[]).length));
      }
      case 0x8f:
        return elementAddress(typeAt(c));
      case 0xa3:
        return loadElement(typeAt(c));
      case 0xa4:
        return storeElement(typeAt(c));
      case 0xc3: {
        const s = stack[stack.length - 1] as Slot;
        const a = s.at;
        return emit((r) => (Number.isFinite(r[a]) ? undefined : fail('ArithmeticException', 'Function does not accept floating point Not-a-Number values.')));
      }
      case 0xd0: {
        const t = tokenOf(c.arg);
        if (t.table === T.Field) return push(OBJECT, konst(asm.fields.get(t.row) as FieldInfo));
        const isType = t.table === T.TypeDef || t.table === T.TypeRef || t.table === T.TypeSpec;
        if (isType) return push(u.make('Type'), konst(glue.typeValue(u.token(t, asm, cls, own))));
        return push(OBJECT, konst(null));
      }
      case 0xdc:
        reachable = false;
        return emit((_r, f, vm) => vm.endFinally(f));
      case 0xdd:
      case 0xde: {
        stack = [];
        const l = jump(c.to[0] as number);
        reachable = false;
        const backwards = (c.to[0] as number) <= c.at;
        return emit((_r, f, vm) => {
          if (backwards && (++vm.steps & 0x3ff) === 0) vm.tick();
          vm.leave(f, l.at);
        });
      }
      case 0xfe11: {
        const a = pop().at;
        reachable = false;
        return emit((r, f, vm) => vm.filtered(f, r[a] !== 0));
      }
      case 0xfe1a:
        reachable = false;
        return emit((_r, f, vm) => vm.rethrow(f));
      case 0xfe06:
      case 0xfe07: {
        const t = target(vm, tokenOf(c.arg), m, cls, own);
        const self = op === 0xfe07 ? pop() : null;
        const value = glue.methodValue(t);
        if (!self) return push(OBJECT, konst(value));
        const a = self.at;
        const to = out(OBJECT);
        return emit((r) => {
          const o = r[a];
          if (o === null) isNull();
          if (o instanceof IlObject) {
            const w = u.find(o.$l, t.name, t.params, t.owner, t.own);
            if (w && 'm' in w) {
              r[to] = new Method(w.m, w.on, t.own, null, t.params, t.returns, false, t.name);
              return;
            }
          }
          r[to] = value;
        });
      }
      case 0xfe15: {
        const t = typeAt(c);
        const s = pop();
        const a = s.at;
        const zero = u.zero(t);
        const struct = isStruct(t);
        if (s.address && !(struct && holdsAddresses)) return emit((r) => void (r[a] = zero()));
        if (struct) return emit((r) => (r[a] instanceof Ref ? (r[a] as Ref).set(zero()) : assign(r[a], zero())));
        return emit((r) => (r[a] as Ref).set(zero()));
      }
      case 0xfe16:
        constrained = typeAt(c);
        return;
      case 0xfe1c: {
        const t = typeAt(c);
        return push(INT, konst(SIZES[t.n] ?? 8));
      }
      default:
        // Pointers, calls by address and lists of any number of arguments: code that works on memory itself.
        return emit(() => unsafe());
    }
  };

  for (index = 0; index < code.length; index++) {
    const c = code[index] as Ins;
    const l = labels.get(c.at);
    if (l) {
      if (reachable) {
        settle();
        if (l.types) l.types = l.types.map((t, i) => (t === nothing ? (stack[i]?.t ?? t) : t));
        else l.types = stack.map((s) => s.t);
      }
      l.at = ops.length;
      stack = (l.types ?? []).map((t, k) => ({ t, at: home(k), owned: true }));
      reachable = true;
    } else if (!reachable) {
      // Code no way leads to.
      stack = [];
      reachable = true;
    }
    if (index === skip) continue;
    try {
      step(c);
    } catch (e) {
      if (e instanceof NetThrow) {
        const { kind, Message } = e.ex;
        emit(() => fail(kind, Message));
        reachable = false;
        continue;
      }
      const why = e instanceof Error ? e.message : String(e);
      emit(() => fail('NotSupportedException', `A step of ${name} cannot be done here (0x${c.op.toString(16)}: ${why}).`));
      reachable = false;
    }
  }
  // (Watched parts may end where the method does.)
  for (const [o, l] of labels) if (l.at < 0 && (o >= body.code.length || !indexAt.has(o))) l.at = ops.length;
  const where = (o: number): number => (labels.get(o) as Label).at;
  const clauses: Clause[] = body.clauses.map((k) => ({
    kind: k.kind,
    from: where(k.from),
    to: where(k.to),
    handler: where(k.handler),
    handlerEnd: where(k.handlerEnd),
    type: k.kind === 'catch' ? u.token(k.type as Token, asm, cls, own) : null,
    filter: k.kind === 'filter' ? where(k.filter) : 0,
  }));
  return { name, module: asm, ops, clauses, start, made, base, count: params.length };
}
