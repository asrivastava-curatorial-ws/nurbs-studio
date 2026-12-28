/**
 * What C# makes of the word "dynamic": calls whose meaning is only found when they are made.
 * The compiler writes down what is wanted (a member's name, an operator) and leaves the rest to
 * a binder; here is one, for a plugin's own objects, the app's and pieces of JSON alike.
 */
import { canEach, equal, fail, getAt, type HostType, member, Net, NetTypeName, setAt, setMember, text } from '../runtime';
import type { Glue, Special } from './glue';
import { Token } from './json';
import { Hollow } from './soft';
import type { RT } from './types';
import { Boxed, IlObject } from './vm';

type Fn = (...a: unknown[]) => unknown;
/** Something to be done with things not known before. */
class Act extends Net {
  readonly $n = 'CallSiteBinder';
  constructor(readonly run: (args: unknown[], glue: Glue) => unknown) {
    super();
  }
}
class Site extends Net {
  readonly $n = 'CallSite';
  Target: Fn;
  constructor(
    readonly Binder: Act,
    glue: Glue,
  ) {
    super();
    this.Target = (_site, ...a) => Binder.run(a, glue);
  }
}
const plain = (v: unknown): unknown => (v instanceof Boxed ? v.host : v);
const missing = (v: unknown, name: string): never =>
  fail('RuntimeBinderException', `${v === null || v === undefined ? 'Nothing' : v instanceof Net ? v.$n : `"${text(v)}"`} has no "${name}".`) as never;
function read(o: unknown, name: string): unknown {
  if (o instanceof Token) return o.$get(name);
  if (o instanceof IlObject) {
    if (o.$has(`get_${name}`, 0)) return o.$call(`get_${name}`);
    for (let l: typeof o.$l | null = o.$l; l; l = l.base) {
      const f = l.type.fields.find((x) => x.name === name && !x.isStatic);
      if (f) return o.$vm.glue.outOf(o.$vm.u.resolve(f.sig, l.type.asm, l.t.a, []), o.$f[l.place.get(f.row) as number]);
    }
    if (o.$h) return read(o.$h, name);
    return missing(o, name);
  }
  if (Array.isArray(o) && name === 'Length') return o.length;
  const v = member(o, name);
  return v === undefined ? missing(o, name) : v;
}
function call(o: unknown, name: string, given: readonly unknown[]): unknown {
  const own = o instanceof IlObject ? o.$vm.callBest(o.$l, o, name, given) : undefined;
  if (own) return own.v;
  const args = given.map(plain);
  const f = o instanceof IlObject ? read(o.$h, name) : o instanceof Token && name in o ? (o as unknown as Record<string, Fn>)[name]?.bind(o) : read(o, name);
  return typeof f === 'function' ? (f as Fn)(...args) : missing(o, name);
}
function write(o: unknown, name: string, v: unknown): unknown {
  if (o instanceof Token) o.$set(name, v);
  else if (o instanceof IlObject && o.$has(`set_${name}`, 1)) o.$call(`set_${name}`, v);
  else if (!setMember(o instanceof IlObject ? o.$h : o, name, v)) missing(o, name);
  return v;
}
const OPS: Readonly<Record<number, string>> = {
  0: '+',
  1: '+',
  12: '/',
  15: '>',
  16: '>=',
  20: '<',
  21: '<=',
  25: '%',
  26: '*',
  27: '*',
  42: '-',
  43: '-',
  63: '+',
  65: '/',
  68: '%',
  69: '*',
  73: '-',
};
const SIGNS: Readonly<Record<number, string>> = {
  0: 'Addition',
  1: 'Addition',
  12: 'Division',
  13: 'Equality',
  15: 'GreaterThan',
  16: 'GreaterThanOrEqual',
  20: 'LessThan',
  21: 'LessThanOrEqual',
  25: 'Modulus',
  26: 'Multiply',
  27: 'Multiply',
  35: 'Inequality',
  42: 'Subtraction',
  43: 'Subtraction',
  63: 'Addition',
  65: 'Division',
  69: 'Multiply',
  73: 'Subtraction',
};
/** What a plugin's own type makes of a sign between two things. */
function ownSign(sign: string | undefined, a: unknown, b: unknown): unknown {
  for (const x of [a, b]) {
    const own = sign && x instanceof IlObject ? x.$vm.callBest(x.$l, null, `op_${sign}`, [a, b]) : undefined;
    if (own) return own.v;
  }
  return undefined;
}
function reckon(op: number, a: unknown, b: unknown): unknown {
  const [x, y] = [a instanceof Token ? a.v : a, b instanceof Token ? b.v : b];
  if (op === 13) return equal(x, y);
  if (op === 35) return !equal(x, y);
  const o = OPS[op];
  if (typeof x === 'number' && typeof y === 'number')
    switch (o) {
      case '+':
        return x + y;
      case '-':
        return x - y;
      case '*':
        return x * y;
      case '/':
        return x / y;
      case '%':
        return x % y;
      case '<':
        return x < y;
      case '>':
        return x > y;
      case '<=':
        return x <= y;
      case '>=':
        return x >= y;
    }
  if (typeof x === 'boolean' && typeof y === 'boolean') return op === 2 || op === 3 ? x && y : op === 14 ? x !== y : x || y;
  if (o === '+' && (typeof x === 'string' || typeof y === 'string')) return `${x === null ? '' : text(x)}${y === null ? '' : text(y)}`;
  const r = x instanceof Net ? x.$op(o ?? '', x, y) : y instanceof Net ? y.$op(o ?? '', x, y) : undefined;
  return r === undefined ? fail('RuntimeBinderException', `There is no way to reckon ${text(x)} ${o ?? '?'} ${text(y)}.`) : r;
}
/** A thing as the type it is put into. */
function turned(v: unknown, t: RT, glue: Glue): unknown {
  const x = v instanceof Token && !/^J/.test(t.n) && (v.v === null || typeof v.v !== 'object') ? v.v : v;
  if (x === null || x === undefined) return t.value ? glue.u.hostZero(t)() : null;
  if (t.n === 'string') return text(x);
  if (['int', 'long', 'short', 'byte', 'uint', 'ulong', 'ushort', 'sbyte'].includes(t.n)) return Math.round(Number(x));
  if (['double', 'float', 'decimal'].includes(t.n)) return Number(x);
  if (t.n === 'bool') return x === true || x === 'true' || x === 'True';
  return t.n === 'IEnumerable' && canEach(x) ? x : glue.cast(x, t);
}
/** (`typed`: a number is to come with its kind, where that is known.) */
const act = (f: (args: unknown[], glue: Glue) => unknown, typed = false): Act => new Act((a, glue) => f(typed ? a : a.map(plain), glue));
export const DYNAMIC_TYPES: readonly HostType[] = [
  { name: 'CSharpArgumentInfo', is: () => false, own: { Create: () => new Hollow('CSharpArgumentInfo') } },
  { name: 'CallSiteBinder', is: (v) => v instanceof Act },
  { name: 'CallSite', is: (v) => v instanceof Site },
  {
    name: 'Binder',
    is: () => false,
    own: {
      GetMember: (_f: unknown, name: unknown) => act(([o]) => read(o, text(name))),
      SetMember: (_f: unknown, name: unknown) => act(([o, v]) => write(o, text(name), v)),
      InvokeMember: (_f: unknown, name: unknown) =>
        act(([o, ...a], glue) => {
          if (!(o instanceof NetTypeName)) return call(plain(o), text(name), a);
          // A type's own function, given things whose kinds are only known now.
          const t = o.t as RT;
          const best = t.il ? glue.vm.callBest(glue.u.layout(t), null, text(name), a) : undefined;
          if (best) return best.v;
          const own = glue.u.host(t.n)?.own?.[text(name)];
          return typeof own === 'function' ? (own as Fn)(...a.map(plain)) : missing(o, text(name));
        }, true),
      Invoke: () => act(([f, ...a]) => (typeof f === 'function' ? (f as Fn)(...a) : missing(f, 'Invoke'))),
      GetIndex: () => act(([o, ...ix]) => (o instanceof Token ? o.$get(ix[0]) : o instanceof IlObject ? call(o, 'get_Item', ix) : getAt(o, ix))),
      SetIndex: () =>
        act(([o, ...ix]) => {
          if (o instanceof IlObject) call(o, 'set_Item', ix);
          else setAt(o, ix.slice(0, -1), ix.at(-1));
          return ix.at(-1);
        }),
      BinaryOperation: (_f: unknown, op: unknown) =>
        act(([a, b]) => {
          const k = Number((op as { value?: number }).value ?? op);
          return ownSign(SIGNS[k], a, b) ?? reckon(k, a, b);
        }),
      UnaryOperation: (_f: unknown, op: unknown) =>
        act(([a]) => {
          const x = a instanceof Token ? a.v : a;
          const k = Number((op as { value?: number }).value ?? op);
          return k === 83
            ? x === true
            : k === 84
              ? x === false
              : k === 34
                ? x !== true
                : k === 28
                  ? typeof x === 'number'
                    ? -x
                    : x instanceof Net
                      ? x.$op('neg', x, undefined)
                      : x
                  : k === 54
                    ? (x as number) + 1
                    : k === 49
                      ? (x as number) - 1
                      : x;
        }),
      Convert: (_f: unknown, t: unknown) => act(([v], glue) => turned(v, (t as NetTypeName).t as RT, glue)),
      InvokeConstructor: () =>
        act(([t, ...a], glue) => {
          const type = (t as NetTypeName).t as RT;
          return type.il ? glue.vm.makeNow(glue.u.layout(type), a) : glue.u.host(type.n)?.make?.(a, type.a);
        }),
      IsEvent: () => act(() => false),
    },
  },
];
export const DYNAMIC_SPECIALS: Readonly<Record<string, Special>> = {
  'CallSite.Create':
    (_t, glue) =>
    (...a) =>
      new Site(a.find((x): x is Act => x instanceof Act) as Act, glue),
};
