/**
 * Queries that are worked out when they are gone through, one thing after another, and only as
 * far as somebody asks: "the first eight of all Fibonacci numbers" is done after eight.
 */
import { Wait } from '../compile';
import { canEach, each, equal, fail, keyOf, LINQ, List, Net, Seq, Tuple, thenBy, val } from '../runtime';
import { type Glue, type Special, Walker } from './glue';
import type { RT } from './types';
import { IlObject } from './vm';

type Fn = (...a: unknown[]) => unknown;

/** Things that come one after another, made anew each time they are gone through. */
export class Flow extends Net {
  readonly $n = 'IEnumerable';
  constructor(readonly $go: () => Iterator<unknown>) {
    super();
  }
  $each(): unknown[] {
    const out: unknown[] = [];
    const it = this.$go();
    for (let x = it.next(); !x.done; x = it.next()) {
      out.push(x.value);
      if (out.length > 3_000_000) fail('InvalidOperationException', 'The plugin gives things without an end.');
    }
    return out;
  }
}
/** Goes through something: a list as it is by then, a plugin's own things as it gives them. */
export function* pull(glue: Glue, l: unknown): Generator<unknown> {
  if (l instanceof Flow) {
    const it = l.$go();
    for (let x = it.next(); !x.done; x = it.next()) yield x.value;
  } else if (l instanceof IlObject && l.$has('GetEnumerator', 0)) {
    const { vm } = glue;
    const w = vm.callByName(l, 'GetEnumerator', []);
    if (w instanceof IlObject) {
      try {
        while (vm.callByName(w, 'MoveNext', []) === true) yield vm.callByName(w, 'get_Current', []);
      } finally {
        if (w.$has('Dispose', 0)) vm.callByName(w, 'Dispose', []);
      }
    } else {
      const k = w as { MoveNext(): boolean; Current: unknown };
      while (k.MoveNext()) yield k.Current;
    }
  } else yield* each(l);
}
/** Goes through a flow step by step (foreach). Held up in the middle of a step, it begins again and passes over what was given. */
export class FlowWalker extends Net {
  readonly $n = 'Enumerator';
  private it: Iterator<unknown> | null = null;
  private count = 0;
  Current: unknown = null;
  constructor(private readonly from: Flow) {
    super();
  }
  MoveNext(): boolean {
    try {
      if (!this.it) {
        this.it = this.from.$go();
        for (let i = 0; i < this.count; i++) this.it.next();
      }
      const x = this.it.next();
      if (x.done) return false;
      this.count++;
      this.Current = x.value;
      return true;
    } catch (e) {
      if (e instanceof Wait) this.it = null;
      throw e;
    }
  }
  Reset(): void {
    this.it = null;
    this.count = 0;
  }
  Dispose(): void {
    this.it?.return?.();
    this.it = null;
  }
}
/** What foreach goes through a thing with. */
export const walk = (glue: Glue, o: unknown): Net =>
  o instanceof Flow ? new FlowWalker(o) : o instanceof IlObject && o.$has('GetEnumerator', 0) ? new FlowWalker(new Flow(() => pull(glue, o))) : new Walker(each(o));

const flow = (make: (all: () => Generator<unknown>, a: unknown[], glue: Glue, t: readonly RT[]) => Generator<unknown>): Special => {
  return (t, glue) =>
    (l, ...a) => {
      if (l === null || l === undefined) fail('ArgumentNullException', 'Value cannot be null. (Parameter: source)');
      return new Flow(() => make(() => pull(glue, l), a, glue, t.own));
    };
};
const last = (f: (it: Generator<unknown>, a: unknown[], glue: Glue, t: readonly RT[]) => unknown): Special => {
  return (t, glue) =>
    (l, ...a) => {
      if (l === null || l === undefined) fail('ArgumentNullException', 'Value cannot be null. (Parameter: source)');
      const it = pull(glue, l);
      try {
        return f(it, a, glue, t.own);
      } finally {
        it.return(undefined);
      }
    };
};
const none = (): never => fail('InvalidOperationException', 'Sequence contains no elements');

/** The queries that need not have everything at once; the others are the app's own. */
export const FLOWS: Readonly<Record<string, Special>> = {
  Where: flow(function* (all, [f]) {
    let i = 0;
    for (const x of all()) if ((f as Fn)(x, i++) === true) yield x;
  }),
  Select: flow(function* (all, [f]) {
    let i = 0;
    for (const x of all()) yield (f as Fn)(x, i++);
  }),
  SelectMany: flow(function* (all, [f, g], glue) {
    let i = 0;
    for (const x of all()) for (const y of pull(glue, (f as Fn)(x, i++))) yield g === undefined ? y : (g as Fn)(x, y);
  }),
  Skip: flow(function* (all, [n]) {
    let i = 0;
    for (const x of all()) if (i++ >= Number(n)) yield x;
  }),
  Take: flow(function* (all, [n]) {
    if (Number(n) <= 0) return;
    let i = 0;
    for (const x of all()) {
      yield x;
      if (++i >= Number(n)) return;
    }
  }),
  SkipWhile: flow(function* (all, [f]) {
    let on = false;
    let i = 0;
    for (const x of all()) {
      on ||= (f as Fn)(x, i++) !== true;
      if (on) yield x;
    }
  }),
  TakeWhile: flow(function* (all, [f]) {
    let i = 0;
    for (const x of all()) {
      if ((f as Fn)(x, i++) !== true) return;
      yield x;
    }
  }),
  Concat: flow(function* (all, [o], glue) {
    yield* all();
    yield* pull(glue, o);
  }),
  Append: flow(function* (all, [x]) {
    yield* all();
    yield x;
  }),
  Prepend: flow(function* (all, [x]) {
    yield x;
    yield* all();
  }),
  Zip: flow(function* (all, [o, f], glue) {
    const other = pull(glue, o);
    for (const x of all()) {
      const y = other.next();
      if (y.done) return;
      yield typeof f === 'function' ? (f as Fn)(x, y.value) : new Tuple([x, y.value]);
    }
  }),
  Distinct: flow(function* (all, [how]) {
    if (how) return yield* each((LINQ.Distinct as Fn)([...all()], how));
    const had = new Set<unknown>();
    for (const x of all()) {
      const k = keyOf(x);
      if (had.has(k)) continue;
      had.add(k);
      yield x;
    }
  }),
  Reverse: flow(function* (all) {
    yield* [...all()].reverse();
  }),
  OfType: flow(function* (all, _a, glue, t) {
    const of = t[0] as RT;
    const unbox = glue.unbox(of);
    for (const x of all()) if (glue.isInstance(x, of)) yield glue.outOf(of, unbox(x));
  }),
  Cast: flow(function* (all, _a, glue, t) {
    const of = t[0] as RT;
    const unbox = glue.unbox(of);
    for (const x of all()) yield x === null && !of.value ? null : glue.outOf(of, unbox(x));
  }),
  DefaultIfEmpty: flow(function* (all, a, glue, t) {
    let any = false;
    for (const x of all()) {
      any = true;
      yield x;
    }
    if (!any) yield a.length ? a[0] : glue.u.hostZero(t[0] as RT)();
  }),
  First: last((it, [f]) => {
    for (const x of it) if (typeof f !== 'function' || (f as Fn)(x) === true) return x;
    return none();
  }),
  FirstOrDefault: last((it, [f, other]) => {
    for (const x of it) if (typeof f !== 'function' || (f as Fn)(x) === true) return x;
    return (typeof f === 'function' ? other : f) ?? null;
  }),
  Any: last((it, [f]) => {
    for (const x of it) if (typeof f !== 'function' || (f as Fn)(x) === true) return true;
    return false;
  }),
  All: last((it, [f]) => {
    for (const x of it) if ((f as Fn)(x) !== true) return false;
    return true;
  }),
  ElementAt: last((it, [n]) => {
    let i = 0;
    for (const x of it) if (i++ === Number(n)) return x;
    return fail('ArgumentOutOfRangeException', `There is no element ${String(n)}.`);
  }),
  ElementAtOrDefault: last((it, [n]) => {
    let i = 0;
    for (const x of it) if (i++ === Number(n)) return x;
    return null;
  }),
  Contains: last((it, [v, how]) => {
    const same = how
      ? (x: unknown) => (typeof (how as { $call?: Fn }).$call === 'function' ? ((how as { $call: Fn }).$call('Equals', x, v) as boolean) : ((how as { Equals: Fn }).Equals(x, v) as boolean))
      : (x: unknown) => equal(x, v);
    for (const x of it) if (same(x)) return true;
    return false;
  }),
  ToArray: (t, glue) => (l) => glue.typed([...pull(glue, l)].map(val), t.own[0] as RT),
  ToList: (_t, glue) => (l) => new List([...pull(glue, l)].map(val)),
  AsEnumerable: () => (l) => l,
  AsParallel: () => (l) => l,
  AsQueryable: () => (l) => l,
  AsOrdered: () => (l) => l,
  AsSequential: () => (l) => l,
  WithDegreeOfParallelism: () => (l) => l,
  ForAll: (_t, glue) => (l, f) => {
    for (const x of pull(glue, l)) (f as Fn)(x);
  },
  Range: () => (a, n) => {
    if (Number(n) < 0) fail('ArgumentOutOfRangeException', 'There cannot be fewer than none.');
    return new Flow(function* () {
      for (let i = 0; i < Number(n); i++) yield Number(a) + i;
    });
  },
  Repeat: () => (x, n) => {
    if (Number(n) < 0) fail('ArgumentOutOfRangeException', 'There cannot be fewer than none.');
    return new Flow(function* () {
      for (let i = 0; i < Number(n); i++) yield val(x);
    });
  },
  Empty: () => () => new Seq([]),
  ThenBy: () => (l, f, how) => then(l, f, how, false),
  ThenByDescending: () => (l, f, how) => then(l, f, how, true),
};
const then: Fn = (l, f, how, down) => (canEach(l) ? thenBy(l, f, down === true, how) : fail('InvalidOperationException', 'ThenBy follows OrderBy.'));
