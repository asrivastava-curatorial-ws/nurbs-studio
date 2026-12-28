/**
 * Runs the code of .NET plugins, step by step, on the app's own types.  A plugin reaches
 * nothing that is not named there: no files, no network, no other program.
 *
 * Calls are kept here and not on the page's own stack, so that a plugin can be held up where
 * it stands while a solid is worked out or a person is asked for a point, and goes on from there.
 */
import type { NetType } from '../ast';
import { Wait } from '../compile';
import { type Modeller, useModeller } from '../geometry';
import { canEach, each, equal, fail, hashOf, Net, NetException, NetThrow, NetTypeName, text, val } from '../runtime';
import type { Glue } from './glue';
import { compileMethod } from './jit';
import type { Found, Layout, MethodInfo, Module, Own, RT, Universe, V } from './types';

/* ------------------------------------------------- values as code holds them -- */

/**
 * An address: where a value stands, to be read or changed there.  Things that are changed where
 * they stand (points, a plugin's own structures) are their own address and need none of these.
 */
export abstract class Ref {
  abstract get(): V;
  abstract set(v: V): void;
}
/** A place in a list of places: a local, an argument, a field. */
export class SlotRef extends Ref {
  constructor(
    readonly of: V[],
    readonly i: number,
  ) {
    super();
  }
  get(): V {
    return this.of[this.i];
  }
  set(v: V): void {
    this.of[this.i] = v;
  }
}
export class MadeRef extends Ref {
  constructor(
    private readonly read: () => V,
    private readonly write: (v: V) => void,
  ) {
    super();
  }
  get(): V {
    return this.read();
  }
  set(v: V): void {
    this.write(v);
  }
}

/** A value taken as an object, with its type kept: 5 is an int, not just a number. */
export class Boxed extends Net {
  constructor(
    readonly t: RT,
    /** As code has it, and as the app's own functions take it. */
    readonly v: V,
    readonly host: unknown,
  ) {
    super();
  }
  get $n(): string {
    return this.t.n;
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Boxed {
    return this;
  }
  override $eq(o: unknown): boolean {
    // (A number that is only a number is one with a point: 5 is not 5.0 when both are objects.)
    return o instanceof Boxed ? o.t === this.t && o.v === this.v : typeof this.host !== 'number' && equal(this.host, o);
  }
  CompareTo(o: unknown): number {
    const [a, b] = [this.host, o instanceof Boxed ? o.host : o] as [number, number];
    return a < b ? -1 : a > b ? 1 : 0;
  }
  override valueOf(): object {
    return this.host as object;
  }
  override ToString(...a: unknown[]): string {
    return typeof a[0] === 'string' && a[0] && typeof this.host === 'number' ? text(memberCall(this.host, a)) : textAs(this.t, this.host);
  }
  override GetHashCode(): number {
    return typeof this.host === 'number' ? this.host | 0 : hashOf(text(this.host));
  }
  override GetType(): NetTypeName {
    return new NetTypeName(this.t);
  }
}
/** A value written as its type has it: a long one without an E, a short one with as few digits as tell it apart. */
export function textAs(t: NetType, x: unknown): string {
  if (typeof x !== 'number') return text(x);
  if (t.n === 'float' && Number.isFinite(x)) {
    let s = x;
    for (let n = 1; n < 10; n++) {
      s = Number(x.toPrecision(n));
      if (Math.fround(s) === x) break;
    }
    if (Math.abs(s) < 1e7) return text(s);
    const [m, e] = s.toExponential().split('e') as [string, string];
    return `${m}E+${String(Number(e)).padStart(2, '0')}`;
  }
  return t.n !== 'double' && t.n !== 'decimal' && Number.isInteger(x) && Math.abs(x) >= 1e15 ? BigInt(x).toString() : text(x);
}
/** Set by the glue: a number written in a format. */
let memberCall: (x: unknown, a: unknown[]) => unknown = (x) => x;
export function useNumberText(f: (x: unknown, a: unknown[]) => unknown): void {
  memberCall = f;
}

/** A method as a value: what a delegate is made from. */
export class Method {
  constructor(
    readonly m: MethodInfo | null,
    readonly on: Layout | null,
    readonly own: readonly RT[],
    /** One of the app's own, called with things of the app's. */
    readonly host: ((...args: unknown[]) => unknown) | null,
    readonly params: readonly RT[],
    readonly returns: RT,
    readonly isStatic: boolean,
    readonly name: string,
  ) {}
}
/** A delegate: called from the app's own functions with things of the app's. */
export interface MadeDelegate {
  (...args: unknown[]): unknown;
  $d?: { readonly method: Method; readonly target: V; readonly type: NetType };
  /** Several one after another. */
  $all?: readonly MadeDelegate[];
}

/** An object of a type a plugin defines. */
export class IlObject extends Net {
  /** What of the app's own it is made from: a component, an exception, a list. */
  $h: unknown = null;
  constructor(
    readonly $l: Layout,
    readonly $f: V[],
    readonly $vm: Vm,
  ) {
    super();
  }
  get $n(): string {
    return this.$l.type.short;
  }
  override get $v(): boolean {
    return this.$l.type.isValue;
  }
  override $copy(): IlObject {
    const f = this.$f.slice();
    // (Only structures within it are things of their own.)
    for (const m of this.$l.made) f[m.at] = val(f[m.at]);
    const made = new IlObject(this.$l, f, this.$vm);
    made.$h = this.$h;
    return made;
  }
  /** Its own method of a name, with as many arguments; null when it has none. */
  $has(name: string, count: number): Own | null {
    return this.$vm.byName(this, name, count);
  }
  /** Calls a method of its own from outside, at once. */
  $call(name: string, ...args: unknown[]): unknown {
    return this.$vm.callByName(this, name, args);
  }
  override $eq(o: unknown): boolean {
    if (this === o) return true;
    if (this.$vm.equals(this, o)) return true;
    return false;
  }
  override $op(op: string, a: unknown, b: unknown): unknown {
    if (op !== '<' && op !== '>' && op !== '<=' && op !== '>=') return undefined;
    const c = this.CompareTo;
    if (!c) return undefined;
    const n = a === this ? c(b) : -c(a);
    return op === '<' ? n < 0 : op === '>' ? n > 0 : op === '<=' ? n <= 0 : n >= 0;
  }
  /** What finds it in a dictionary. */
  $key(): unknown {
    return this.$vm.keyOf(this);
  }
  /** Gone through one by one, when it can be. */
  get $each(): (() => unknown[]) | undefined {
    if (this.$has('GetEnumerator', 0)) return () => this.$vm.gather(this);
    return this.$h && canEach(this.$h) ? () => each(this.$h) : undefined;
  }
  get CompareTo(): ((o: unknown) => number) | undefined {
    return this.$has('CompareTo', 1) ? (o) => Number(this.$call('CompareTo', o)) : undefined;
  }
  override ToString(): string {
    if (this.$has('ToString', 0)) return text(this.$call('ToString'));
    if (this.$h instanceof Net) return this.$h.ToString();
    return this.$l.t.full.replace('+', '.');
  }
  override Equals(o: unknown): boolean {
    return this.$eq(o);
  }
  override GetHashCode(): number {
    if (this.$has('GetHashCode', 0)) return Number(this.$call('GetHashCode'));
    return this.$v ? this.$f.reduce((h: number, x) => (Math.imul(h, 31) + (typeof x === 'number' ? hashOf(String(x)) : hashOf(text(x)))) | 0, 17) : this.$vm.numberOf(this);
  }
  override GetType(): NetTypeName {
    return new NetTypeName(this.$l.t);
  }
}
/** Puts what one structure holds into another where that stands. */
export function assign(to: V, from: V): void {
  if (to instanceof IlObject && from instanceof IlObject) {
    const [a, b] = [to.$f, from.$f];
    for (let i = 0; i < b.length; i++) a[i] = b[i];
  } else if (to && from) Object.assign(to, from);
  else fail('NullReferenceException', 'There is nothing at that address.');
}

/* ------------------------------------------------------------------ code -- */

/** One step.  It gives true when another method runs next. */
export type Op = (r: V[], f: Frame, vm: Vm) => unknown;
export interface Clause {
  readonly kind: 'catch' | 'filter' | 'finally' | 'fault';
  readonly from: number;
  readonly to: number;
  readonly handler: number;
  readonly handlerEnd: number;
  readonly type: RT | null;
  readonly filter: number;
}
/** A method made ready to run, for one set of type arguments. */
export interface Code {
  readonly name: string;
  readonly module: Module;
  readonly ops: readonly Op[];
  readonly clauses: readonly Clause[];
  /** Its places as they are at first: what it is given, its locals, what it works on, its constants. */
  readonly start: readonly V[];
  /** Locals that are made anew for each call. */
  readonly made: readonly { readonly at: number; readonly zero: () => V }[];
  /** Where what it works on begins. */
  readonly base: number;
  /** How many arguments, "this" among them. */
  readonly count: number;
}
/** What a "finally" goes on with once it is done: leaving for somewhere, or an exception on its way. */
interface Pending {
  readonly to: number;
  readonly error: NetThrow | null;
  /** Where it was, and which of the watching parts is next. */
  readonly at: number;
  readonly next: number;
}
export class Frame {
  pc = 0;
  readonly r: V[];
  readonly depth: number;
  /** Where the answer of the method it is calling goes. */
  to = 0;
  /** The object it is making, which is what it gives. */
  made: V | undefined = undefined;
  /** How far the modeller's answers had been used before the step it is at. */
  place = 0;
  pending: Pending[] | null = null;
  /** What is being handled, by the part that handles it. */
  caught: Map<number, NetThrow> | null = null;
  filtering: { readonly clause: number; readonly error: NetThrow; readonly at: number } | null = null;
  constructor(
    readonly code: Code,
    readonly up: Frame | null,
  ) {
    const r = code.start.slice();
    for (const z of code.made) r[z.at] = z.zero();
    this.r = r;
    this.depth = up ? up.depth + 1 : 0;
    if (this.depth > 6000) tooDeep();
  }
}
const tooDeep = (): never => fail('InsufficientExecutionStackException', 'The plugin called itself too often.');

/** A breath for the window, in the middle of long work. */
class Breath extends Error {}
/** The work was stopped from outside. */
export class Stopped extends Error {}

/** Exceptions and what they are kinds of. */
const KINDS: Readonly<Record<string, string>> = {
  ArgumentNullException: 'ArgumentException',
  ArgumentOutOfRangeException: 'ArgumentException',
  DuplicateWaitObjectException: 'ArgumentException',
  ArgumentException: 'SystemException',
  DivideByZeroException: 'ArithmeticException',
  OverflowException: 'ArithmeticException',
  NotFiniteNumberException: 'ArithmeticException',
  ArithmeticException: 'SystemException',
  ObjectDisposedException: 'InvalidOperationException',
  InvalidOperationException: 'SystemException',
  NullReferenceException: 'SystemException',
  IndexOutOfRangeException: 'SystemException',
  InvalidCastException: 'SystemException',
  FormatException: 'SystemException',
  KeyNotFoundException: 'SystemException',
  NotSupportedException: 'SystemException',
  PlatformNotSupportedException: 'NotSupportedException',
  NotImplementedException: 'SystemException',
  RankException: 'SystemException',
  TimeoutException: 'SystemException',
  InsufficientExecutionStackException: 'SystemException',
  MissingMethodException: 'MissingMemberException',
  MissingFieldException: 'MissingMemberException',
  MissingMemberException: 'SystemException',
  FileNotFoundException: 'IOException',
  DirectoryNotFoundException: 'IOException',
  EndOfStreamException: 'IOException',
  IOException: 'SystemException',
  UnauthorizedAccessException: 'SystemException',
  OperationCanceledException: 'SystemException',
  JsonReaderException: 'JsonException',
  JsonSerializationException: 'JsonException',
  JsonException: 'Exception',
  RuntimeBinderException: 'Exception',
  TaskCanceledException: 'OperationCanceledException',
  SystemException: 'Exception',
  ApplicationException: 'Exception',
};
export const isKind = (kind: string, of: string): boolean => {
  for (let k: string | undefined = kind; k; k = KINDS[k]) if (k === of) return true;
  return of === 'Exception';
};

/** Of an exception on its way: the object of the plugin's own it carries, and where it came from. */
export interface Thrown extends NetThrow {
  il?: IlObject;
  trace?: string[];
}
/** What went wrong here, as an exception a plugin can catch; null for what it must not (a wait, a stop). */
export function thrown(e: unknown): Thrown | null {
  if (e instanceof NetThrow) return e;
  if (e instanceof Wait || e instanceof Breath || e instanceof Stopped) return null;
  if (e instanceof RangeError && /call stack/i.test(e.message)) return new NetThrow(new NetException('InsufficientExecutionStackException', 'The plugin called itself too often.'));
  if (e instanceof TypeError && /null|undefined/.test(e.message)) return new NetThrow(new NetException('NullReferenceException', 'Object reference not set to an instance of an object.'));
  if (e instanceof Error && (e.name === 'Cancelled' || e.name === 'AbortError' || e.constructor.name === 'Cancelled')) return null;
  return new NetThrow(new NetException('Exception', e instanceof Error ? e.message : String(e)));
}
/** The exception itself as code has it: an object of the plugin's own type, or one of the app's. */
export const exceptionOf = (e: Thrown): V => e.il ?? e.ex;

export class Vm {
  top: Frame | null = null;
  /** What the method that ran last gave to whoever called it from outside. */
  last: V = null;
  modeller: Modeller | null = null;
  glue!: Glue;
  steps = 0;
  private outer = false;
  private since = 0;
  private nested = 0;
  /** When the work has to be done, by the clock. */
  until = Number.POSITIVE_INFINITY;
  over: (() => boolean) | null = null;
  private readonly numbers = new WeakMap<object, number>();
  private serial = 0;
  private readonly alike = new Map<number, WeakRef<IlObject>[]>();

  constructor(
    readonly u: Universe,
    readonly now: () => number = () => performance.now(),
  ) {
    u.fresh = (l) => this.fresh(l);
  }

  /** A new object of a type, its fields as they are at first. */
  fresh(l: Layout): IlObject {
    const f = l.start.slice();
    for (const m of l.made) f[m.at] = m.zero();
    return new IlObject(l, f, this);
  }

  /** The method made ready for a set of type arguments. */
  code(m: MethodInfo, cls: readonly RT[], own: readonly RT[]): Code {
    const key = cls.length || own.length ? `${cls.map((t) => t.key).join()}|${own.map((t) => t.key).join()}` : '';
    let c = m.code.get(key) as Code | undefined;
    if (!c) {
      c = compileMethod(this, m, cls, own);
      m.code.set(key, c);
    }
    return c;
  }

  /** Has the beginnings of a type made, once, before anything of it is used. */
  ready(l: Layout): void {
    if (l.state) return;
    l.state = 1;
    try {
      const m = l.type.byName.get('.cctor')?.[0];
      if (m) this.callNow(this.code(m, l.t.a, []), []);
    } catch (e) {
      // Held up in the middle: it is begun again when the answer is there.
      if (e instanceof Wait) l.state = 0;
      throw e;
    }
    l.state = 2;
  }

  /** Runs what stands on the stack of calls until nothing does. */
  private loop(top: Frame, outer: boolean): Frame | null {
    this.top = top;
    const was = this.outer;
    this.outer = outer;
    try {
      while (this.top) {
        const f: Frame = this.top;
        const { ops } = f.code;
        const { r } = f;
        try {
          for (;;) if ((ops[f.pc++] as Op)(r, f, this) === true) break;
        } catch (e) {
          const error = thrown(e);
          if (!error) {
            if (e instanceof Wait) {
              // The step is taken once more when the answer is there.
              f.pc--;
              this.modeller?.back(f.place);
            }
            throw e;
          }
          this.unwind(error);
        }
      }
      return null;
    } finally {
      this.outer = was;
    }
  }
  /** Now and then in a loop: whether the window needs a breath, or the work is to stop. */
  tick(): void {
    const t = this.now();
    if (t > this.until) throw new Stopped('The plugin worked for too long and was stopped.');
    if (this.over?.()) throw new Stopped('The plugin was stopped.');
    if (this.outer && t - this.since > 40) throw new Breath();
  }

  /** Looks for what handles an exception, from where it was thrown outwards. */
  private unwind(error: Thrown): void {
    error.trace ??= [];
    while (this.top) {
      const f: Frame = this.top;
      if (error.trace.length < 12) error.trace.push(f.code.name);
      // The step it was at: the counter stands after it.
      if (this.seek(f, error, f.pc - 1, 0)) return;
      this.top = f.up;
    }
    throw error;
  }
  private seek(f: Frame, error: Thrown, at: number, from: number): boolean {
    const { clauses, base } = f.code;
    for (let i = from; i < clauses.length; i++) {
      const c = clauses[i] as Clause;
      if (at < c.from || at >= c.to) continue;
      if (c.kind === 'catch') {
        if (!this.glue.isInstance(exceptionOf(error), c.type as RT)) continue;
        f.r[base] = exceptionOf(error);
        f.caught ??= new Map();
        f.caught.set(i, error);
        f.pc = c.handler;
        return true;
      }
      if (c.kind === 'filter') {
        f.r[base] = exceptionOf(error);
        f.filtering = { clause: i, error, at };
        f.pc = c.filter;
        return true;
      }
      f.pending ??= [];
      f.pending.push({ to: -1, error, at, next: i + 1 });
      f.pc = c.handler;
      return true;
    }
    return false;
  }
  /** After a filter has said whether it takes the exception. */
  filtered(f: Frame, yes: boolean): void {
    const w = f.filtering;
    if (!w) return;
    f.filtering = null;
    if (yes) {
      f.r[f.code.base] = exceptionOf(w.error);
      f.caught ??= new Map();
      f.caught.set(w.clause, w.error);
      f.pc = (f.code.clauses[w.clause] as Clause).handler;
    } else if (!this.seek(f, w.error, w.at, w.clause + 1)) this.onwards(f, w.error);
  }
  /** Leaves a watched part for a place outside it, by way of what has to be done first. */
  leave(f: Frame, to: number, at = f.pc - 1, from = 0): void {
    const { clauses } = f.code;
    for (let i = from; i < clauses.length; i++) {
      const c = clauses[i] as Clause;
      if (c.kind !== 'finally' || at < c.from || at >= c.to || (to >= c.from && to < c.to)) continue;
      f.pending ??= [];
      f.pending.push({ to, error: null, at, next: i + 1 });
      f.pc = c.handler;
      return;
    }
    f.pc = to;
  }
  /** A "finally" is done. */
  endFinally(f: Frame): void {
    const p = f.pending?.pop();
    if (!p) return;
    if (!p.error) this.leave(f, p.to, p.at, p.next);
    else if (!this.seek(f, p.error, p.at, p.next)) this.onwards(f, p.error);
  }
  private onwards(f: Frame, error: NetThrow): void {
    // Nobody here takes it: on to whoever called.  (No part of this method watches that step.)
    f.pc = f.code.ops.length + 1;
    throw error;
  }
  rethrow(f: Frame): void {
    const at = f.pc - 1;
    for (const [i, c] of f.code.clauses.entries()) if ((c.kind === 'catch' || c.kind === 'filter') && at >= c.handler && at < c.handlerEnd && f.caught?.has(i)) throw f.caught.get(i);
    fail('InvalidOperationException', 'There is no exception to pass on.');
  }
  /** Throws what a plugin made. */
  raise(v: V): never {
    if (v === null || v === undefined) return fail('NullReferenceException', 'Object reference not set to an instance of an object.');
    if (v instanceof NetException) throw new NetThrow(v);
    if (v instanceof IlObject) {
      const ex = v.$h instanceof NetException ? v.$h : new NetException(v.$n);
      // A message of its own, where it writes one.
      const own = v.$has('get_Message', 0) ? text(this.callByName(v, 'get_Message', [])) : null;
      const e: Thrown = new NetThrow(own === null ? ex : new NetException(ex.kind, own, ex.InnerException));
      e.il = v;
      throw e;
    }
    throw new NetThrow(new NetException('Exception', text(v)));
  }

  /** Runs a method to its end, holding on wherever an answer has to be waited for. */
  async call(code: Code, args: readonly V[], made?: V): Promise<V> {
    const mine = this.modeller;
    let top: Frame | null = new Frame(code, null);
    for (const [i, a] of args.entries()) top.r[i] = a;
    top.made = made;
    for (;;) {
      const before = this.top;
      const had = this.modeller;
      this.since = this.now();
      this.modeller = mine;
      useModeller(mine);
      let wait: Promise<unknown>;
      try {
        this.loop(top as Frame, true);
        return this.last;
      } catch (e) {
        if (e instanceof Wait) wait = e.work;
        else if (e instanceof Breath) wait = new Promise((r) => setTimeout(r, 0));
        else throw e;
        top = this.top;
      } finally {
        useModeller(null);
        this.modeller = had;
        this.top = before;
      }
      await wait;
    }
  }
  /** Runs something of the app's that calls functions of a plugin's: from its start again whenever an answer had to be waited for. */
  async play<X>(work: () => X): Promise<X> {
    const mine = this.modeller;
    const from = mine?.place ?? 0;
    for (;;) {
      const [had, before] = [this.modeller, this.top];
      this.modeller = mine;
      useModeller(mine);
      let wait: Promise<unknown>;
      try {
        return work();
      } catch (e) {
        if (!(e instanceof Wait)) throw e;
        wait = e.work;
      } finally {
        useModeller(null);
        this.modeller = had;
        this.top = before;
      }
      await wait;
      mine?.back(from);
    }
  }
  /** Runs a method to its end at once; where an answer is not there yet, whoever called it is told to wait. */
  callNow(code: Code, args: readonly V[], made?: V): V {
    const before = this.top;
    if (++this.nested > 400) {
      this.nested--;
      tooDeep();
    }
    try {
      const f = new Frame(code, null);
      for (let i = 0; i < args.length; i++) f.r[i] = args[i];
      f.made = made;
      this.loop(f, false);
      return this.last;
    } finally {
      this.nested--;
      this.top = before;
    }
  }
  /** What a method that has run gives goes to whoever called it. */
  back(f: Frame, v: V): void {
    const { up } = f;
    const given = f.made === undefined ? v : f.made instanceof Ref ? f.made.get() : f.made;
    this.top = up;
    if (up) up.r[up.to] = given;
    else this.last = given;
  }

  /* ------------------------------------------------ from outside, by name -- */

  /** A method of an object of its own by name and the number of its arguments; null when it is the app's, or there is none. */
  byName(o: IlObject, name: string, count: number): Own | null {
    const key = `?${name}/${count}`;
    const have = o.$l.found.get(key);
    if (have !== undefined) return have as Own | null;
    let found: Own | null = null;
    let named: Own | null = null;
    for (let at: Layout | null = o.$l; at && !found; at = at.base) {
      const list = at.type.byName.get(name)?.filter((x) => !x.isStatic && x.sig.params.length === count && !x.sig.generics) ?? [];
      // Equals(object) and CompareTo(object) before those that take one kind of thing.
      const m = list.find((x) => count > 0 && x.sig.params[0]?.k === 'prim' && (x.sig.params[0] as { n: string }).n === 'object') ?? list[0];
      if (m) found = { m, on: at };
      // One written for an interface goes by the interface's name and its own.
      const i = at.type.methods.find((x) => x.name.endsWith(`.${name}`) && x.sig.params.length === count && !x.isStatic);
      if (i && !named) named = { m: i, on: at };
    }
    found ??= named;
    o.$l.found.set(key, found as Found | null);
    return found;
  }
  private outside(o: IlObject, name: string, args: readonly unknown[]): { code: Code; list: V[]; returns: RT } {
    const found = this.byName(o, name, args.length);
    if (!found) return fail('MissingMethodException', `${o.$n} has no ${name}.`);
    const { m, on } = found;
    const list = m.sig.params.map((p, i) => this.glue.into(this.u.resolve(p, m.type.asm, on.t.a, []), args[i]));
    return { code: this.code(m, on.t.a, []), list: [o, ...list], returns: this.u.resolve(m.sig.returns, m.type.asm, on.t.a, []) };
  }
  /** Calls the method of a name that takes these things best, of a type's own functions or of an object: chosen while the code runs, as "dynamic" does. Undefined when there is none. */
  callBest(l: Layout, o: IlObject | null, name: string, args: readonly unknown[]): { readonly v: unknown } | undefined {
    let best: { cost: number; m: MethodInfo; on: Layout; own: RT[]; params: RT[] } | null = null;
    for (let at: Layout | null = l; at; at = at.base)
      for (const m of at.type.byName.get(name) ?? []) {
        if (m.sig.params.length !== args.length || (o === null && !m.isStatic)) continue;
        // What a generic one's types are is seen from what it is given.
        const own = Array.from({ length: m.sig.generics }, (_, i) => {
          const k = m.sig.params.findIndex((p) => p.k === 'mvar' && p.i === i);
          return k < 0 ? this.u.prim('object') : this.glue.kindOf(args[k]);
        });
        const params = m.sig.params.map((p) => this.u.resolve(p, m.type.asm, (at as Layout).t.a, own));
        let cost = m.sig.generics ? 0.5 : 0;
        for (const [i, p] of params.entries()) cost += this.glue.far(args[i], p);
        if (cost < (best?.cost ?? Number.POSITIVE_INFINITY)) best = { cost, m, on: at, own, params };
      }
    if (!best) return undefined;
    const { m, on, own, params } = best;
    this.ready(on);
    const list = params.map((p, i) => this.glue.into(p, args[i] instanceof Boxed && p.n !== 'object' ? (args[i] as Boxed).host : args[i]));
    const v = this.callNow(this.code(m, on.t.a, own), m.isStatic ? list : [o, ...list]);
    return { v: m.sig.returns.k === 'prim' && m.sig.returns.n === 'void' ? undefined : this.glue.outOf(this.u.resolve(m.sig.returns, m.type.asm, on.t.a, own), v) };
  }
  /** Calls a method by its name with things of the app's, and gives what it answers as one. */
  callByName(o: IlObject, name: string, args: readonly unknown[]): unknown {
    const { code, list, returns } = this.outside(o, name, args);
    return this.glue.outOf(returns, this.callNow(code, list));
  }
  /** The same, holding on where it has to wait. */
  async callByNameLater(o: IlObject, name: string, args: readonly unknown[]): Promise<unknown> {
    const { code, list, returns } = this.outside(o, name, args);
    return this.glue.outOf(returns, await this.call(code, list));
  }
  /** Makes an object of a type of the plugin's own, as "new" does without anything in the brackets. */
  makeNow(l: Layout, args: readonly unknown[] = []): IlObject {
    this.ready(l);
    const o = this.fresh(l);
    const m = l.type.byName.get('.ctor')?.find((x) => x.sig.params.length === args.length);
    if (!m) {
      if (l.type.isValue && !args.length) return o;
      return fail('MissingMethodException', `${l.type.short} cannot be made ${args.length ? 'from that' : 'without anything given to it'}.`);
    }
    const list = m.sig.params.map((p, i) => this.glue.into(this.u.resolve(p, m.type.asm, l.t.a, []), args[i]));
    this.callNow(this.code(m, l.t.a, []), [o, ...list]);
    return o;
  }

  /** Everything an object of a plugin's gives when it is gone through. */
  gather(o: IlObject): unknown[] {
    const out: unknown[] = [];
    const walker = this.callByName(o, 'GetEnumerator', []);
    if (!(walker instanceof IlObject)) {
      const w = walker as { MoveNext(): boolean; Current: unknown };
      while (w.MoveNext()) out.push(w.Current);
      return out;
    }
    while (this.callByName(walker, 'MoveNext', [])) {
      out.push(this.callByName(walker, 'get_Current', []));
      if (out.length > 3_000_000) fail('InvalidOperationException', 'The plugin gives things without an end.');
    }
    return out;
  }
  /** Whether two objects are the same as their own type has it. */
  equals(a: IlObject, b: unknown): boolean {
    if (a.$has('Equals', 1)) return Boolean(this.callByName(a, 'Equals', [b]));
    return a.$v && b instanceof IlObject && b.$l === a.$l && a.$f.every((x, i) => equal(x, b.$f[i]));
  }
  /** What finds an object in a dictionary: the first of those that are equal to it stands for all. */
  keyOf(o: IlObject): unknown {
    if (!o.$v && !o.$has('GetHashCode', 0) && !o.$has('Equals', 1)) return o;
    const hash = o.GetHashCode() | 0;
    // (Whatever is kept in a dictionary under it holds on to it; the rest may go.)
    const list = (this.alike.get(hash) ?? []).filter((w) => w.deref());
    const hit = list.find((w) => {
      const x = w.deref();
      return x === o || (x?.$l === o.$l && this.equals(x, o));
    });
    const known = hit?.deref();
    if (known) return known;
    const k = o.$v ? o.$copy() : o;
    list.push(new WeakRef(k));
    this.alike.set(hash, list);
    return k;
  }
  /** A number of an object's own, for as long as it is there. */
  numberOf(o: object): number {
    let n = this.numbers.get(o);
    if (n === undefined) {
      n = ++this.serial;
      this.numbers.set(o, n);
    }
    return n;
  }
  /** Lets go of what nothing is found by any more, between one run and the next. */
  tidy(): void {
    for (const [k, list] of this.alike) if (!list.some((w) => w.deref())) this.alike.delete(k);
  }
}
