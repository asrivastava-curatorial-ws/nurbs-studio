/**
 * Runs RhinoScript: the tree of a script (./parse.ts) made into functions and called.
 *
 * Nothing is handed to the browser to evaluate.  Each statement and expression becomes a small
 * function; those that only reckon run straight through, and only those that call Rhino (or a
 * Sub that does, or loop) wait, so that a script can stop to ask for a point and a long loop
 * lets the window breathe and be stopped with Esc.
 */
import { BUILTINS, CONSTANTS, Random, WINDOWS_ONLY } from './builtins';
import { type CaseTest, type Expr, type Proc, type Program, parse, ScriptError, type Stmt } from './parse';
import { compare, copy, element, int, isArr, makeArray, mismatch, negate, not, num, OPS, resized, setElement, text, truth, VbError } from './values';

export interface HostMethod {
  /** True when calling it may take time (it asks, or works on the model): the script waits for it. */
  readonly wait: boolean;
  run(args: unknown[]): unknown;
}

/** What a script runs in: the objects whose methods it calls (Rhino), and the window it must let breathe. */
export interface ScriptHost {
  /** True for a name that is one of the host's objects ("rhino"). */
  object(name: string): boolean;
  /** A method of that object; null when it has none of that name. */
  method(object: string, name: string): HostMethod | null;
  /** Called now and then in long loops: lets the window breathe; throws to stop the script. */
  breathe(): Promise<void>;
  /** True for an error that ends the script whatever it says about errors (Esc). */
  stops(error: unknown): boolean;
}

export interface Unit {
  /** How the script is called where its lines are named (a file's name). */
  readonly name: string;
  readonly source: string;
  /** Keep what the script defines (its Subs, Functions, Dims and Consts) and pass over the rest. */
  readonly definitionsOnly?: boolean;
}

interface Ref {
  v: unknown;
}
interface Frame {
  /** The variables of the procedure running. */
  l: Ref[];
  /** On Error Resume Next holds. */
  resume: boolean;
}
// biome-ignore lint/suspicious/noExplicitAny: a value, or a promise of one, as `wait` tells.
type Run = (f: Frame) => any;
interface Ev {
  readonly wait: boolean;
  readonly run: Run;
}
interface Loc {
  readonly g: boolean;
  readonly s: number;
}
interface U {
  readonly name: string;
  readonly program: Program;
  readonly definitionsOnly: boolean;
  readonly main: boolean;
}
interface P {
  readonly ast: Proc;
  readonly unit: U;
  wait: boolean;
  run: Run | null;
  locals: Map<string, number>;
  /** Where a Function keeps what it gives back; -1 for a Sub. */
  ret: number;
}
interface Ctx {
  readonly unit: U;
  readonly proc: P | null;
  readonly locals: Map<string, number> | null;
  readonly consts: Set<string>;
}

const EXIT_FOR = 1;
const EXIT_DO = 2;
const EXIT_PROC = 3;

const lit = (v: unknown): Ev => ({ wait: false, run: () => v });
const lower = (s: string): string => s.toLowerCase();
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

function map1(a: Ev, fn: (x: unknown, f: Frame) => unknown): Ev {
  return a.wait ? { wait: true, run: async (f) => fn(await a.run(f), f) } : { wait: false, run: (f) => fn(a.run(f), f) };
}
function map2(a: Ev, b: Ev, fn: (x: unknown, y: unknown) => unknown): Ev {
  if (!a.wait && !b.wait) return { wait: false, run: (f) => fn(a.run(f), b.run(f)) };
  return {
    wait: true,
    run: async (f) => {
      const x = a.wait ? await a.run(f) : a.run(f);
      return fn(x, b.wait ? await b.run(f) : b.run(f));
    },
  };
}
/** The values of several expressions, in order, as a list. */
function many(list: readonly Ev[]): Ev {
  const n = list.length;
  if (n === 0) return { wait: false, run: () => [] };
  if (list.every((x) => !x.wait))
    return {
      wait: false,
      run: (f) => {
        const out = new Array<unknown>(n);
        for (let i = 0; i < n; i++) out[i] = (list[i] as Ev).run(f);
        return out;
      },
    };
  return {
    wait: true,
    run: async (f) => {
      const out = new Array<unknown>(n);
      for (let i = 0; i < n; i++) {
        const x = list[i] as Ev;
        out[i] = x.wait ? await x.run(f) : x.run(f);
      }
      return out;
    },
  };
}
/** What `fn` makes of the values; `waits` when fn itself may take time. */
function apply(args: Ev, fn: (values: unknown[], f: Frame) => unknown, waits: boolean): Ev {
  if (!args.wait) return { wait: waits, run: (f) => fn(args.run(f), f) };
  return { wait: true, run: async (f) => fn(await args.run(f), f) };
}

/** A script (with the scripts loaded before it), ready to run. */
export class Script {
  private readonly G: Ref[] = [];
  private readonly globals = new Map<string, number>();
  private readonly constNames = new Set<string>();
  private readonly procs = new Map<string, P>();
  private readonly bodies: Ev[] = [];
  private readonly err = { number: 0, description: '', source: '' };
  private readonly random = new Random();
  private steps = 0;
  private last = 0;
  private depth = 0;
  /**
   * The Subs and Functions of the last script when it holds nothing else that runs: it defines
   * them and calls none, so running it does nothing.  `starts` is one that needs nothing given
   * (Main before others), for saying how it is called.
   */
  readonly onlyDefines: { readonly names: readonly string[]; readonly starts: string | null };

  constructor(
    units: readonly Unit[],
    private readonly host: ScriptHost,
  ) {
    const us: U[] = units.map((unit, i) => {
      const main = i === units.length - 1;
      return { name: unit.name, definitionsOnly: Boolean(unit.definitionsOnly), main, program: this.inUnit({ name: unit.name, main }, () => parse(unit.source)) };
    });
    const written = us[us.length - 1];
    const idle = written?.program.body.every((s) => s.k === 'dim' || s.k === 'const') ? written.program.procs : [];
    const plain = idle.filter((p) => p.kind === 'sub' && !p.params.length);
    this.onlyDefines = { names: idle.map((p) => p.name), starts: (plain.find((p) => lower(p.name) === 'main') ?? plain[0])?.name ?? null };
    // The procedures of all the scripts are known before any of them is made: one may call another, in any order.
    for (const u of us) for (const ast of u.program.procs) this.procs.set(lower(ast.name), { ast, unit: u, wait: false, run: null, locals: new Map(), ret: -1 });
    for (const u of us) this.inUnit(u, () => this.declare(u.program.body, u));
    // A procedure waits if anything in it does, or if one it calls does: made again until that is settled.
    for (let round = 0; round <= this.procs.size + 1; round++) {
      let changed = false;
      for (const p of this.procs.values()) {
        const locals = new Map<string, number>();
        for (const q of p.ast.params) {
          if (locals.has(lower(q.name))) throw this.named(p.unit, new ScriptError(p.ast.line, `${p.ast.name} is given ${q.name} twice.`));
          locals.set(lower(q.name), locals.size);
        }
        p.ret = -1;
        if (p.ast.kind === 'function' && !locals.has(lower(p.ast.name))) {
          p.ret = locals.size;
          locals.set(lower(p.ast.name), p.ret);
        }
        // What the procedure declares is its own from its first line, wherever the Dim stands.
        for (const name of Script.declared(p.ast.body)) if (!locals.has(lower(name))) locals.set(lower(name), locals.size);
        p.locals = locals;
        const body = this.inUnit(p.unit, () => this.block(p.ast.body, { unit: p.unit, proc: p, locals, consts: new Set() }));
        p.run = body.run;
        if (body.wait && !p.wait) {
          p.wait = true;
          changed = true;
        }
      }
      if (!changed) break;
    }
    for (const u of us) {
      const stmts = u.definitionsOnly ? u.program.body.filter((s) => s.k === 'dim' || s.k === 'const') : u.program.body;
      this.bodies.push(this.inUnit(u, () => this.block(stmts, { unit: u, proc: null, locals: null, consts: new Set() })));
    }
  }

  /** The Subs and Functions the scripts define, as written. */
  get procedures(): string[] {
    return [...this.procs.values()].map((p) => p.ast.name);
  }

  /** Runs the scripts, one after another.  A mistake comes out as a ScriptError, with its line. */
  async run(): Promise<void> {
    while (this.G.length < this.globals.size) this.G.push({ v: undefined });
    this.last = performance.now();
    const f: Frame = { l: [], resume: false };
    try {
      for (const b of this.bodies) {
        f.resume = false;
        if (b.wait) await b.run(f);
        else b.run(f);
      }
    } catch (e) {
      if (e instanceof VbError) throw new ScriptError(e.unit ? 0 : e.line, e.unit ? `${e.unit}, line ${e.line}: ${e.message}` : e.message);
      throw e;
    }
  }

  private named(u: { name: string; main: boolean }, e: ScriptError): ScriptError {
    return u.main ? e : new ScriptError(0, `${u.name}, line ${e.line}: ${e.what}`);
  }
  private inUnit<T>(u: { name: string; main: boolean }, make: () => T): T {
    try {
      return make();
    } catch (e) {
      if (e instanceof ScriptError && e.line > 0) throw this.named(u, e);
      throw e;
    }
  }

  // ------------------------------------------------------------------- names

  /** What the scripts share is found first: what they Dim outside procedures and, without Option Explicit, what they give values to there. */
  private declare(stmts: readonly Stmt[], u: U): void {
    const add = (name: string) => {
      if (!this.globals.has(lower(name)) && !this.procs.has(lower(name))) this.globals.set(lower(name), this.globals.size);
    };
    const root = (e: Expr): string | null => (e.k === 'name' ? e.name : e.k === 'apply' ? root(e.target) : null);
    const walk = (list: readonly Stmt[]): void => {
      for (const s of list) {
        switch (s.k) {
          case 'dim':
          case 'redim':
            for (const v of s.vars) add(v.name);
            break;
          case 'const':
            for (const c of s.items) {
              add(c.name);
              this.constNames.add(lower(c.name));
            }
            break;
          case 'assign': {
            const n = root(s.target);
            if (n && !u.program.explicit) add(n);
            break;
          }
          case 'for':
          case 'each':
            if (!u.program.explicit) add(s.name);
            walk(s.body);
            break;
          case 'if':
            for (const arm of s.arms) walk(arm.body);
            if (s.otherwise) walk(s.otherwise);
            break;
          case 'do':
            walk(s.body);
            break;
          case 'select':
            for (const c of s.cases) walk(c.body);
            break;
          default:
        }
      }
    };
    walk(stmts);
  }

  /** Where the variable of that name is kept; one not met before is made (unless Option Explicit forbids). */
  private loc(name: string, ctx: Ctx, line: number, declaring = false): Loc {
    const n = lower(name);
    const own = ctx.locals?.get(n);
    if (own !== undefined) return { g: false, s: own };
    if (!(declaring && ctx.locals)) {
      const shared = this.globals.get(n);
      if (shared !== undefined) return { g: true, s: shared };
      if (ctx.unit.program.explicit && !declaring) throw new ScriptError(line, `Variable is undefined: ${name}. (The script says Option Explicit, so each variable needs a Dim.)`);
    }
    if (ctx.locals) {
      ctx.locals.set(n, ctx.locals.size);
      return { g: false, s: ctx.locals.size - 1 };
    }
    this.globals.set(n, this.globals.size);
    return { g: true, s: this.globals.size - 1 };
  }
  private ref(loc: Loc): (f: Frame) => Ref {
    const G = this.G;
    const s = loc.s;
    return loc.g ? () => G[s] as Ref : (f) => f.l[s] as Ref;
  }
  /** True when the name can only be a variable here: no word of the language, procedure or function stands under it. */
  private isVariable(name: string, ctx: Ctx): boolean {
    const n = lower(name);
    if (ctx.locals?.has(n)) return true;
    return !(n in CONSTANTS || this.procs.has(n) || n in BUILTINS || this.host.object(n) || WINDOWS_ONLY.has(n) || n === 'msgbox' || n === 'inputbox' || n === 'err');
  }
  /** Refuses what cannot be given a value. */
  private settable(name: string, ctx: Ctx, line: number): void {
    const n = lower(name);
    if (ctx.locals?.has(n)) {
      if (ctx.consts.has(n)) throw new ScriptError(line, `${name} is a Const: it cannot be given a new value.`);
      return;
    }
    if (this.procs.has(n))
      throw new ScriptError(
        line,
        `${name} is a ${this.procs.get(n)?.ast.kind === 'sub' ? 'Sub' : 'Function'}: it cannot be given a value${this.procs.get(n)?.ast.kind === 'function' ? ' outside itself' : ''}.`,
      );
    if (n in CONSTANTS || n in BUILTINS || this.host.object(n) || n === 'err' || n === 'msgbox' || n === 'inputbox')
      throw new ScriptError(line, `${name} is a word of the language: it cannot be given a value.`);
    if (this.constNames.has(n)) throw new ScriptError(line, `${name} is a Const: it cannot be given a new value.`);
  }

  /** The names a run of statements declares with Dim or Const, however deep in its blocks. */
  private static declared(stmts: readonly Stmt[], out: string[] = []): string[] {
    for (const s of stmts) {
      if (s.k === 'dim') for (const v of s.vars) out.push(v.name);
      else if (s.k === 'const') for (const c of s.items) out.push(c.name);
      else if (s.k === 'for' || s.k === 'each' || s.k === 'do') Script.declared(s.body, out);
      else if (s.k === 'if') {
        for (const arm of s.arms) Script.declared(arm.body, out);
        if (s.otherwise) Script.declared(s.otherwise, out);
      } else if (s.k === 'select') for (const c of s.cases) Script.declared(c.body, out);
    }
    return out;
  }

  // ------------------------------------------------------------- expressions

  private expr(e: Expr, ctx: Ctx, line: number): Ev {
    switch (e.k) {
      case 'lit':
        return lit(e.v);
      case 'paren':
        return this.expr(e.a, ctx, line);
      case 'name':
        return this.named0(e.name, ctx, line);
      case 'un': {
        const a = this.expr(e.a, ctx, line);
        return map1(a, e.op === 'neg' ? negate : not);
      }
      case 'bin': {
        const fn = OPS[e.op];
        if (!fn) throw new ScriptError(line, `"${e.op}" is not something that can be done with two values.`);
        return map2(this.expr(e.a, ctx, line), this.expr(e.b, ctx, line), fn);
      }
      case 'member':
        return this.member(e.target, e.name, null, ctx, line);
      case 'apply': {
        if (e.target.k === 'name') return this.applied(e.target.name, e.args, ctx, line, false);
        if (e.target.k === 'member') return this.member(e.target.target, e.target.name, e.args, ctx, line);
        // A place in what another call or place gave: f(x)(0), a(1)(2).
        const base = this.expr(e.target, ctx, line);
        const where = many(this.given(e.args, ctx, line));
        return map2(base, where, (b, w) => element(b, w as unknown[], ''));
      }
    }
  }

  private given(args: readonly (Expr | null)[], ctx: Ctx, line: number): Ev[] {
    return args.map((a) => {
      if (a === null) throw new ScriptError(line, 'A place in an array is left out between the commas.');
      return this.expr(a, ctx, line);
    });
  }

  /** A name standing alone: a variable, a value with a name, or a call of something that takes nothing. */
  private named0(name: string, ctx: Ctx, line: number): Ev {
    const n = lower(name);
    if (!ctx.locals?.has(n)) {
      if (n in CONSTANTS) return lit(CONSTANTS[n]);
      if (this.procs.has(n) || n in BUILTINS || n === 'msgbox' || n === 'inputbox' || WINDOWS_ONLY.has(n)) return this.applied(name, [], ctx, line, false);
      if (this.host.object(n)) throw new ScriptError(line, `${name} stands alone here: its methods are called with a dot, as in ${name}.AddPoint(arrPoint).`);
      if (n === 'err') return { wait: false, run: () => this.err.number };
    }
    const ref = this.ref(this.loc(name, ctx, line));
    return { wait: false, run: (f) => ref(f).v };
  }

  /** name(args): a call of a procedure or function, or a place in an array. */
  private applied(name: string, args: readonly (Expr | null)[], ctx: Ctx, line: number, statement: boolean): Ev {
    const n = lower(name);
    const own = ctx.locals?.has(n) ?? false;
    const p = this.procs.get(n);
    // Inside a Function its own name with brackets calls it again; any other variable of the procedure hides what is outside.
    if (p && (!own || ctx.proc === p)) return this.callProc(p, args, ctx, line);
    if (!own) {
      const fn = BUILTINS[n];
      if (fn) {
        const random = this.random;
        return apply(many(args.map((a) => (a === null ? lit(undefined) : this.expr(a, ctx, line)))), (v) => fn(v, random), false);
      }
      // A message box is Rhino's; a text asked for is asked on the command line.
      if (n === 'msgbox') return this.hostCall('rhino', 'MessageBox', args, ctx, line);
      if (n === 'inputbox') return this.hostCall('rhino', 'StringBox', [args[0] ?? null, args[2] ?? null, args[1] ?? null], ctx, line);
      if (n === 'eval' || n === 'getref') throw new ScriptError(line, `${name} is not something scripts can use here.`);
      if (WINDOWS_ONLY.has(n)) throw new ScriptError(line, `${name} reaches for Windows itself, which scripts cannot do here.`);
      if (this.host.object(n)) throw new ScriptError(line, `${name} stands alone here: its methods are called with a dot, as in ${name}.AddPoint(arrPoint).`);
      if (n in CONSTANTS) throw new ScriptError(line, `${name} is a value, not something to call.`);
    }
    if (statement) {
      if (own || this.globals.has(n)) throw new ScriptError(line, `${name} is a variable, not a Sub or Function: it cannot be called.`);
      throw new ScriptError(line, `There is no Sub or Function called ${name}.`);
    }
    const ref = this.ref(this.loc(name, ctx, line));
    return apply(many(this.given(args, ctx, line)), (where, f) => element(ref(f).v, where, name), false);
  }

  private callProc(p: P, args: readonly (Expr | null)[], ctx: Ctx, line: number): Ev {
    const params = p.ast.params;
    if (args.length !== params.length) throw new ScriptError(line, `${p.ast.name} takes ${plural(params.length, 'argument')}; ${args.length} ${args.length === 1 ? 'is' : 'are'} given.`);
    const cells = many(
      args.map((a, i) => {
        if (a === null) throw new ScriptError(line, `An argument of ${p.ast.name} is left out.`);
        // A variable handed over as it stands is shared (ByRef): what the procedure does to it, the caller sees.
        if (!params[i]?.byVal && a.k === 'name' && this.isVariable(a.name, ctx)) return { wait: false, run: this.ref(this.loc(a.name, ctx, line)) };
        return map1(this.expr(a, ctx, line), (x) => ({ v: copy(x) }));
      }),
    );
    return apply(cells, (l) => this.invoke(p, l as Ref[]), p.wait);
  }

  private invoke(p: P, l: Ref[]): unknown {
    for (let i = l.length; i < p.locals.size; i++) l.push({ v: undefined });
    const f: Frame = { l, resume: false };
    if (this.depth >= 1200) throw new VbError(28, `Out of stack space: ${p.ast.name} calls itself without end.`);
    this.depth++;
    const result = () => {
      this.depth--;
      return p.ret < 0 ? undefined : (l[p.ret] as Ref).v;
    };
    let out: unknown;
    try {
      out = (p.run as Run)(f);
    } catch (e) {
      this.depth--;
      throw e;
    }
    if (!p.wait) return result();
    return (out as Promise<unknown>).then(result, (e) => {
      this.depth--;
      throw e;
    });
  }

  private hostCall(object: string, name: string, args: readonly (Expr | null)[], ctx: Ctx, line: number): Ev {
    const m = this.host.method(object, name);
    const values = many(args.map((a) => (a === null ? lit(undefined) : this.expr(a, ctx, line))));
    if (!m)
      return apply(
        values,
        () => {
          throw new VbError(438, `${object.slice(0, 1).toUpperCase()}${object.slice(1)}.${name} is not among the RhinoScript methods that NURBS Studio has.`);
        },
        false,
      );
    return apply(values, (v) => m.run(v), m.wait);
  }

  /** object.name or object.name(args): a method of Rhino, or a part of Err. */
  private member(target: Expr, name: string, args: readonly (Expr | null)[] | null, ctx: Ctx, line: number): Ev {
    if (target.k !== 'name') throw new ScriptError(line, `.${name}: only Rhino's methods and Err are reached with a dot here.`);
    const o = lower(target.name);
    if (o === 'err') {
      const err = this.err;
      switch (lower(name)) {
        case 'number':
          return { wait: false, run: () => err.number };
        case 'description':
          return { wait: false, run: () => err.description };
        case 'source':
          return { wait: false, run: () => err.source };
        case 'clear':
          return {
            wait: false,
            run: () => {
              this.clearErr();
              return undefined;
            },
          };
        case 'raise':
          return apply(
            many((args ?? []).map((a) => (a === null ? lit(undefined) : this.expr(a, ctx, line)))),
            (v) => {
              const number = v[0] === undefined ? 1 : int(v[0]);
              throw new VbError(number, v[2] === undefined ? `Error ${number}` : text(v[2]));
            },
            false,
          );
        default:
          throw new ScriptError(line, `Err has no ${name}: it has Number, Description, Source, Clear and Raise.`);
      }
    }
    if (this.host.object(o)) return this.hostCall(o, name, args ?? [], ctx, line);
    throw new ScriptError(line, `${target.name}.${name}: only Rhino's methods and Err are reached with a dot here.`);
  }

  private clearErr(): void {
    this.err.number = 0;
    this.err.description = '';
    this.err.source = '';
  }

  // -------------------------------------------------------------- statements

  private block(stmts: readonly Stmt[], ctx: Ctx): Ev {
    const list = stmts.map((s) => this.guard(this.stmt(s, ctx), s.line, ctx.unit));
    const n = list.length;
    if (n === 0) return lit(0);
    if (n === 1) return list[0] as Ev;
    if (list.every((x) => !x.wait))
      return {
        wait: false,
        run: (f) => {
          for (let i = 0; i < n; i++) {
            const c = (list[i] as Ev).run(f);
            if (c) return c;
          }
          return 0;
        },
      };
    return {
      wait: true,
      run: async (f) => {
        for (let i = 0; i < n; i++) {
          const x = list[i] as Ev;
          const c = x.wait ? await x.run(f) : x.run(f);
          if (c) return c;
        }
        return 0;
      },
    };
  }

  /** Lays what goes wrong at the statement's line; while On Error Resume Next holds, notes it in Err and goes on. */
  private guard(x: Ev, line: number, unit: U): Ev {
    const caught = (e: unknown, f: Frame): number => {
      if (this.host.stops(e)) throw e;
      const err =
        e instanceof VbError
          ? e
          : e instanceof RangeError
            ? new VbError(28, 'Out of stack space: a procedure calls itself without end.')
            : new VbError(1001, e instanceof Error ? e.message : String(e));
      if (!err.line) {
        err.line = line;
        err.unit = unit.main ? '' : unit.name;
      }
      if (!f.resume) throw err;
      this.err.number = err.number;
      this.err.description = err.message;
      this.err.source = 'RhinoScript';
      return 0;
    };
    if (x.wait)
      return {
        wait: true,
        run: async (f) => {
          try {
            return await x.run(f);
          } catch (e) {
            return caught(e, f);
          }
        },
      };
    return {
      wait: false,
      run: (f) => {
        try {
          return x.run(f);
        } catch (e) {
          return caught(e, f);
        }
      },
    };
  }

  private due(): boolean {
    return (++this.steps & 127) === 0 && performance.now() - this.last > 40;
  }
  private async breathe(): Promise<void> {
    await this.host.breathe();
    this.last = performance.now();
  }

  private stmt(s: Stmt, ctx: Ctx): Ev {
    const line = s.line;
    const ex = (e: Expr) => this.expr(e, ctx, line);
    switch (s.k) {
      case 'dim': {
        const parts: Run[] = [];
        for (const v of s.vars) {
          const ref = this.ref(this.loc(v.name, ctx, line, true));
          if (v.bounds === null) continue;
          const bounds = many(v.bounds.map(ex));
          if (bounds.wait) throw new ScriptError(line, 'The size of an array in a Dim is a plain number; use ReDim for a size that is reckoned.');
          // A Dim declares: met again (in a loop), it leaves what the variable holds.
          parts.push((f) => {
            const r = ref(f);
            if (r.v === undefined) r.v = (v.bounds as readonly Expr[]).length ? makeArray(bounds.run(f)) : [];
          });
        }
        return {
          wait: false,
          run: (f) => {
            for (const p of parts) p(f);
            return 0;
          },
        };
      }
      case 'redim': {
        const parts = s.vars.map((v) => {
          const ref = this.ref(this.loc(v.name, ctx, line, !this.globals.has(lower(v.name))));
          return apply(
            many(v.bounds.map(ex)),
            (b, f) => {
              const r = ref(f);
              r.v = s.preserve ? resized(r.v, b) : makeArray(b);
              return 0;
            },
            false,
          );
        });
        return map1(many(parts), () => 0);
      }
      case 'const': {
        const parts = s.items.map((c) => {
          const n = lower(c.name);
          const ref = this.ref(this.loc(c.name, ctx, line, true));
          if (ctx.locals) ctx.consts.add(n);
          else this.constNames.add(n);
          return map1(ex(c.value), (v, f) => {
            ref(f).v = copy(v);
            return 0;
          });
        });
        return map1(many(parts), () => 0);
      }
      case 'assign':
        return this.assign(s, ctx);
      case 'call': {
        const c = s.call;
        let ev: Ev;
        if (c.k === 'name') ev = this.applied(c.name, [], ctx, line, true);
        else if (c.k === 'apply' && c.target.k === 'name') ev = this.applied(c.target.name, c.args, ctx, line, true);
        else if (c.k === 'member') ev = this.member(c.target, c.name, null, ctx, line);
        else if (c.k === 'apply' && c.target.k === 'member') ev = this.member(c.target.target, c.target.name, c.args, ctx, line);
        else throw new ScriptError(line, 'This line neither gives a value to anything nor calls a Sub.');
        return map1(ev, () => 0);
      }
      case 'exit':
        return lit(s.what === 'for' ? EXIT_FOR : s.what === 'do' ? EXIT_DO : EXIT_PROC);
      case 'onerror':
        return {
          wait: false,
          run: (f) => {
            f.resume = s.resume;
            this.clearErr();
            return 0;
          },
        };
      case 'erase': {
        const ref = this.ref(this.loc(s.name, ctx, line));
        return {
          wait: false,
          run: (f) => {
            ref(f).v = [];
            return 0;
          },
        };
      }
      case 'randomize':
        return map1(s.seed ? ex(s.seed) : lit(undefined), (v) => {
          this.random.randomize(v === undefined ? undefined : num(v));
          return 0;
        });
      case 'if': {
        const arms = s.arms.map((arm) => ({ cond: this.expr(arm.cond, ctx, arm.line), body: this.block(arm.body, ctx) }));
        const otherwise = s.otherwise ? this.block(s.otherwise, ctx) : null;
        if (arms.every((a) => !a.cond.wait && !a.body.wait) && !otherwise?.wait)
          return {
            wait: false,
            run: (f) => {
              for (const a of arms) if (truth(a.cond.run(f))) return a.body.run(f);
              return otherwise ? otherwise.run(f) : 0;
            },
          };
        return {
          wait: true,
          run: async (f) => {
            for (const a of arms) if (truth(a.cond.wait ? await a.cond.run(f) : a.cond.run(f))) return a.body.run(f);
            return otherwise ? otherwise.run(f) : 0;
          },
        };
      }
      case 'for': {
        const ref = this.ref(this.loc(s.name, ctx, line));
        this.settable(s.name, ctx, line);
        const head = many([ex(s.from), ex(s.to), s.step ? ex(s.step) : lit(1)]);
        const body = this.block(s.body, ctx);
        return {
          wait: true,
          run: async (f) => {
            const h = (head.wait ? await head.run(f) : head.run(f)) as unknown[];
            const [to, step] = [num(h[1]), num(h[2])];
            let i = num(h[0]);
            if (step === 0) throw new VbError(5, 'A For that steps by 0 never ends.');
            const r = ref(f);
            for (;;) {
              r.v = i;
              if (step > 0 ? i > to : i < to) return 0;
              const c = body.wait ? await body.run(f) : body.run(f);
              if (c === EXIT_FOR) return 0;
              if (c) return c;
              // The body may have moved the counter itself.
              i = num(r.v) + step;
              if (this.due()) await this.breathe();
            }
          },
        };
      }
      case 'each': {
        const ref = this.ref(this.loc(s.name, ctx, line));
        this.settable(s.name, ctx, line);
        const of = ex(s.of);
        const body = this.block(s.body, ctx);
        return {
          wait: true,
          run: async (f) => {
            const list = of.wait ? await of.run(f) : of.run(f);
            if (!isArr(list))
              throw mismatch(list === null ? 'For Each goes through an array, and there is Null (was something cancelled, or not found?).' : 'For Each goes through an array; that is not one.');
            const r = ref(f);
            for (let i = 0; i < list.length; i++) {
              r.v = copy(list[i]);
              const c = body.wait ? await body.run(f) : body.run(f);
              if (c === EXIT_FOR) return 0;
              if (c) return c;
              if (this.due()) await this.breathe();
            }
            return 0;
          },
        };
      }
      case 'do': {
        const pre = s.pre ? { until: s.pre.until, cond: ex(s.pre.cond) } : null;
        const post = s.post ? { until: s.post.until, cond: this.expr(s.post.cond, ctx, s.post.line) } : null;
        const body = this.block(s.body, ctx);
        return {
          wait: true,
          run: async (f) => {
            for (;;) {
              if (pre && truth(pre.cond.wait ? await pre.cond.run(f) : pre.cond.run(f)) === pre.until) return 0;
              const c = body.wait ? await body.run(f) : body.run(f);
              if (c === EXIT_DO) return 0;
              if (c) return c;
              if (post && truth(post.cond.wait ? await post.cond.run(f) : post.cond.run(f)) === post.until) return 0;
              if (this.due()) await this.breathe();
            }
          },
        };
      }
      case 'select': {
        const value = ex(s.value);
        const cases = s.cases.map((c) => ({
          tests: c.tests ? many(c.tests.map((t) => many([this.expr(t.a, ctx, c.line), t.b ? this.expr(t.b, ctx, c.line) : lit(undefined)]))) : null,
          kinds: c.tests,
          body: this.block(c.body, ctx),
        }));
        const fits = (v: unknown, t: CaseTest, a: unknown, b: unknown): boolean => {
          if (t.k === 'to') return (compare(a, v) ?? 1) <= 0 && (compare(v, b) ?? 1) <= 0;
          const c = compare(v, a);
          if (c === null) return false;
          if (t.k === 'eq') return c === 0;
          return t.op === '=' ? c === 0 : t.op === '<>' ? c !== 0 : t.op === '<' ? c < 0 : t.op === '>' ? c > 0 : t.op === '<=' ? c <= 0 : c >= 0;
        };
        return {
          wait: true,
          run: async (f) => {
            const v = value.wait ? await value.run(f) : value.run(f);
            for (const c of cases) {
              if (c.tests) {
                const got = (c.tests.wait ? await c.tests.run(f) : c.tests.run(f)) as unknown[][];
                if (!got.some((pair, i) => fits(v, (c.kinds as readonly CaseTest[])[i] as CaseTest, pair[0], pair[1]))) continue;
              }
              return c.body.run(f);
            }
            return 0;
          },
        };
      }
    }
  }

  private assign(s: Extract<Stmt, { k: 'assign' }>, ctx: Ctx): Ev {
    const line = s.line;
    const value = this.expr(s.value, ctx, line);
    const t = s.target;
    if (t.k === 'name') {
      this.settable(t.name, ctx, line);
      const ref = this.ref(this.loc(t.name, ctx, line));
      return map1(value, (v, f) => {
        ref(f).v = copy(v);
        return 0;
      });
    }
    if (t.k === 'member') {
      if (t.target.k !== 'name' || lower(t.target.name) !== 'err') throw new ScriptError(line, 'Only a variable, or a place in an array, can be given a value.');
      const err = this.err;
      const part = lower(t.name);
      if (part !== 'number' && part !== 'description' && part !== 'source') throw new ScriptError(line, `Err has no ${t.name} to set: it has Number, Description and Source.`);
      return map1(value, (v) => {
        if (part === 'number') err.number = int(v);
        else err[part] = text(v);
        return 0;
      });
    }
    // name(i)(j) = value, or name(i, j) = value: the places are followed to the last, which is set.
    const groups: (Expr | null)[] = [];
    let root: Expr = t;
    while (root.k === 'apply') {
      groups.unshift(...root.args);
      root = root.target;
    }
    if (root.k !== 'name' || t.k !== 'apply') throw new ScriptError(line, 'Only a variable, or a place in an array, can be given a value.');
    const name = root.name;
    this.settable(name, ctx, line);
    if (!groups.length) throw new ScriptError(line, `${name}() names no place in the array to give the value to.`);
    const ref = this.ref(this.loc(name, ctx, line));
    const where = many(this.given(groups, ctx, line));
    if (value.wait || where.wait)
      return {
        wait: true,
        run: async (f) => {
          const v = value.wait ? await value.run(f) : value.run(f);
          setElement(ref(f).v, (where.wait ? await where.run(f) : where.run(f)) as unknown[], v, name);
          return 0;
        },
      };
    return {
      wait: false,
      run: (f) => {
        const v = value.run(f);
        setElement(ref(f).v, where.run(f) as unknown[], v, name);
        return 0;
      },
    };
  }
}
