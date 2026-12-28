/**
 * Script components: C# and Visual Basic, run by the app's own interpreter (./net), and Python
 * under the names Grasshopper has for it.  A script carries its own inputs and outputs: C# and
 * Visual Basic say them in the first line of RunScript, the others in two lines of settings.
 */
import { type Branch, Branches, type ComponentDef, joinBranches, matchAndSolve, type NodeData, NULL, OWN_PORTS, type Port, type Result, type SolveContext, type Tree, type Value } from './graph';
import { ALL_GEOMETRY } from './net/all';
import { type Method, NetError, type NetType, OBJECT, type Source, T } from './net/ast';
import { Machine, readType, typeText, Wait } from './net/compile';
import { parseCSharp } from './net/csharp';
import { DISK_TYPES } from './net/disk';
import { DataTree, Modeller, Path, useModeller } from './net/geometry';
import { fitTo, fromValue, toValue, toValues } from './net/geometry-names';
import { canEach, composite, fail, type HostType, List, makeEnum, Net, NetEnum, systemTypes, text } from './net/runtime';
import { parseVisualBasic } from './net/vbnet';

export type Language = 'C#' | 'VB' | 'Python 3' | 'Python 2' | 'JavaScript';
export type ScriptAccess = 'item' | 'list' | 'tree';
export interface ScriptPort {
  readonly nick: string;
  readonly access: ScriptAccess;
  /** The type asked for, as the language of the script writes it. */
  readonly type: string;
}

/* --------------------------------------------------------------- what they start with -- */

export const CSHARP_STARTER = `private void RunScript(double x, double y, ref object A)
{
  // The brackets above say what comes in and what goes out:
  // double x is one number, List<Point3d> p a list of points, ref object A an output.
  var points = new List<Point3d>();
  for (int i = 0; i < 10; i++)
    points.Add(new Point3d(i * x, Math.Sin(i) * y, 0));
  A = Curve.CreateInterpolatedCurve(points, 3);
}
`;
export const VB_STARTER = `Private Sub RunScript(ByVal x As Double, ByVal y As Double, ByRef A As Object)
  ' The brackets above say what comes in and what goes out:
  ' ByVal x As Double is one number, ByVal p As List(Of Point3d) a list of points, ByRef A an output.
  Dim points As New List(Of Point3d)
  For i As Integer = 0 To 9
    points.Add(New Point3d(i * x, Math.Sin(i) * y, 0))
  Next
  A = Curve.CreateInterpolatedCurve(points, 3)
End Sub
`;
export const PY3_STARTER = `# x and y come in; what is left in a goes out. Inputs and outputs are set below the code.
import math

a = [(i, math.sin(i), 0) for i in range(10)]
`;
export const PY2_STARTER = `# Python as Rhino 5 to 7 have it (2.7): print without brackets, 7 / 2 is 3.
import math

a = [(i, math.sin(i), 0) for i in xrange(10)]
print "points:", len(a)
`;

/* ------------------------------------------------------------------- inputs and outputs -- */

/** Reads a line of inputs: `x, points: list Point3d, t: tree`. */
export function readPorts(line: string): ScriptPort[] {
  const out: ScriptPort[] = [];
  for (const part of line.split(/[,;\n]/)) {
    const m = /^\s*([A-Za-z_]\w*)\s*(?::\s*(.*?))?\s*$/.exec(part);
    if (!m || out.some((p) => p.nick === m[1])) continue;
    const words = (m[2] ?? '').split(/\s+/).filter(Boolean);
    const access = words.find((w) => /^(item|list|tree)$/i.test(w))?.toLowerCase() as ScriptAccess | undefined;
    out.push({ nick: m[1] as string, access: access ?? 'item', type: words.find((w) => !/^(item|list|tree)$/i.test(w)) ?? '' });
  }
  return out;
}
export const writePorts = (ports: readonly ScriptPort[]): string =>
  ports.map((p) => (p.access === 'item' && !p.type ? p.nick : `${p.nick}: ${[p.access === 'item' ? '' : p.access, p.type].filter(Boolean).join(' ')}`)).join(', ');

const LISTS = new Set(['List', 'IList', 'IEnumerable', 'ICollection', 'IReadOnlyList', '[]']);
const portOf = (name: string, t: NetType): ScriptPort => {
  const n = t.n === '?' ? (t.a[0] as NetType) : t;
  if (LISTS.has(n.n)) return { nick: name, access: 'list', type: typeText(n) };
  if (n.n === 'DataTree' || n.n === 'GH_Structure') return { nick: name, access: 'tree', type: typeText(n) };
  return { nick: name, access: 'item', type: typeText(t) };
};
interface Signature {
  readonly ins: readonly ScriptPort[];
  readonly outs: readonly string[];
}
const read = (code: string, language: 'C#' | 'VB'): Source => (language === 'VB' ? parseVisualBasic(code) : parseCSharp(code));
const runScriptIn = (s: Source): Method | undefined => {
  const is = (m: Method) => m.name.toLowerCase() === 'runscript';
  return s.types.flatMap((t) => t.methods).find(is) ?? s.methods.find(is);
};
/** What RunScript takes and gives.  While the code is being written and does not read as a whole, its first line alone says it. */
function signatureOf(code: string, language: 'C#' | 'VB'): Signature | null {
  let m: Method | undefined;
  try {
    m = runScriptIn(read(code, language));
  } catch {
    const at = /\bRunScript\s*\(/i.exec(code);
    if (!at) return null;
    let depth = 0;
    let j = at.index + at[0].length - 1;
    for (; j < code.length; j++) {
      if (code[j] === '(') depth++;
      if (code[j] === ')' && --depth === 0) break;
    }
    const params = code.slice(at.index + at[0].length, j);
    try {
      m = runScriptIn(read(language === 'VB' ? `Sub RunScript(${params})\nEnd Sub` : `void RunScript(${params}) { }`, language));
    } catch {
      return null;
    }
  }
  if (!m) return null;
  const outs = m.params.filter((p) => p.mode).map((p) => p.name);
  return { ins: m.params.filter((p) => !p.mode).map((p) => portOf(p.name, p.type)), outs: m.returns.n === 'void' ? outs : [...outs, 'result'] };
}

/* ----------------------------------------------------------------------- C# and VB -- */

/** What the scripts of one component can use by its bare name, and what they say through it. */
class Around extends Net {
  readonly $n = 'IGH_Component';
  said: { level: string; text: string }[] = [];
  Message: unknown = '';
  constructor(readonly Name: string) {
    super();
  }
  get NickName(): string {
    return this.Name;
  }
  AddRuntimeMessage(level: unknown, what: unknown): void {
    this.said.push({ level: level instanceof NetEnum ? level.name : 'Warning', text: text(what) });
  }
  ClearRuntimeMessages(): void {
    this.said = [];
  }
  /** Asks for the component to be gone through once more. */
  $again: ((ms: number) => void) | null = null;
  ExpireSolution(_now?: unknown): void {
    this.$again?.(1);
  }
  OnPingDocument(): GraphFile {
    return new GraphFile(this);
  }
}
/** The definition a script stands in, as far as scripts may know it: it is a part of the model, with no file of its own. */
class GraphFile extends Net {
  readonly $n = 'GH_Document';
  constructor(private readonly of: Around) {
    super();
  }
  get IsFilePathDefined(): boolean {
    return false;
  }
  get FilePath(): null {
    return null;
  }
  get DisplayName(): string {
    return '';
  }
  get Enabled(): boolean {
    return true;
  }
  ScheduleSolution(ms: unknown, first?: unknown): void {
    if (typeof first === 'function') (first as (d: unknown) => unknown)(this);
    this.of.$again?.(Number(ms));
  }
  NewSolution(_all?: unknown): void {
    this.of.$again?.(1);
  }
}
class ModelDocument extends Net {
  readonly $n = 'RhinoDoc';
  constructor(private readonly ctx: SolveContext) {
    super();
  }
  get ModelAbsoluteTolerance(): number {
    return this.ctx.model?.().tolerance ?? 0.001;
  }
  get ModelAngleToleranceRadians(): number {
    return Math.PI / 180;
  }
  get ModelAngleToleranceDegrees(): number {
    return 1;
  }
  get ModelUnitSystem(): string {
    return this.ctx.model?.().units ?? 'Millimeters';
  }
  get Objects(): List {
    return new List((this.ctx.model?.().objects ?? []).map((o) => new ModelThing(o.name, o.layer, o.value, o.id)));
  }
  get Layers(): List {
    return new List((this.ctx.model?.().layers ?? []).map((l) => l.name));
  }
}
class ModelThing extends Net {
  readonly $n = 'RhinoObject';
  constructor(
    readonly Name: string,
    readonly LayerName: string,
    private readonly v: Value | null,
    readonly Id: string,
  ) {
    super();
  }
  get Geometry(): unknown {
    return this.v === null ? null : fromValue(this.v);
  }
}
const LEVELS = makeEnum('GH_RuntimeMessageLevel', ['Blank', 'Remark', 'Warning', 'Error'], [0, 1, 10, 20]);

/** How long a script may work without a pause, and in all, in milliseconds. */
const LIMITS = { run: 10_000, all: 120_000, waits: 5000 };

/** A script made ready, with what lasts from one of its runs to the next. */
interface Ready {
  readonly code: string;
  readonly machine: Machine;
  readonly around: { ctx: SolveContext; printed: string[]; component: Around; round: number; clock: number };
  readonly outs: readonly string[];
  readonly ins: readonly ScriptPort[];
}
function makeReady(code: string, language: 'C#' | 'VB', ports: Signature, name: string, ctx: SolveContext): Ready {
  const around: Ready['around'] = { ctx, printed: [], component: new Around(name), round: 0, clock: 0 };
  const print = (s: string) => {
    around.printed.push(s);
    if (around.printed.length > 100_000) fail('OutOfMemoryException', 'The script printed more than 100,000 lines.');
  };
  const also: HostType = {
    name: 'GH_ScriptInstance',
    is: () => false,
    own: {
      Print: (what: unknown, ...a: unknown[]) => print(a.length ? composite(text(what), a.length === 1 && Array.isArray(a[0]) ? (a[0] as unknown[]) : a) : text(what)),
      Reflect: (what: unknown) => print(what === null || what === undefined ? 'null' : `${what instanceof Net ? what.$n : typeof what}: ${members(what).join(', ')}`),
      DocumentTolerance: () => new ModelDocument(around.ctx).ModelAbsoluteTolerance,
      DocumentAngleTolerance: () => Math.PI / 180,
      get RhinoDocument() {
        return new ModelDocument(around.ctx);
      },
      get GrasshopperDocument() {
        return around.component.OnPingDocument();
      },
      get Component() {
        return around.component;
      },
      get owner() {
        return around.component;
      },
      get Iteration() {
        return around.round;
      },
    },
    gives: 'Iteration:int,DocumentTolerance:double,DocumentAngleTolerance:double',
  };
  const types: HostType[] = [
    ...systemTypes(() => around.clock, print),
    ...ALL_GEOMETRY,
    ...DISK_TYPES,
    LEVELS,
    {
      name: 'RhinoDoc',
      is: (v) => v instanceof ModelDocument,
      own: {
        get ActiveDoc() {
          return new ModelDocument(around.ctx);
        },
      },
      gives: 'ActiveDoc:RhinoDoc,ModelAbsoluteTolerance:double,ModelAngleToleranceRadians:double,ModelAngleToleranceDegrees:double,Objects:List<RhinoObject>,Layers:List<string>',
    },
    { name: 'GH_Document', is: (v) => v instanceof GraphFile, gives: 'IsFilePathDefined:bool,FilePath:string,DisplayName:string,Enabled:bool' },
    { name: 'IGH_Component', is: (v) => v instanceof Around, gives: 'Name:string,NickName:string,OnPingDocument:GH_Document' },
    { name: 'RhinoObject', is: (v) => v instanceof ModelThing, gives: 'Name:string,LayerName:string,Id:string' },
    { name: 'RhinoApp', is: () => false, own: { WriteLine: (s: unknown, ...a: unknown[]) => print(composite(text(s), a)), Write: (s: unknown) => print(text(s)) } },
  ];
  const typed = (p: ScriptPort): NetType => {
    const base = p.type ? readType(p.type) : OBJECT;
    return p.access === 'item' || LISTS.has(base.n) || base.n === 'DataTree' ? base : T(p.access === 'list' ? 'List' : 'DataTree', base);
  };
  const machine = new Machine(read(code, language), {
    types,
    also,
    limit: LIMITS.run,
    now: () => performance.now(),
    loose: language === 'VB',
    names: [...ports.ins.map((p) => ({ name: p.nick, type: typed(p) })), ...ports.outs.map((name) => ({ name, type: OBJECT }))],
  });
  return { code, machine, around, ins: ports.ins, outs: ports.outs };
}
/** The members of a thing, for Reflect. */
function members(v: unknown): string[] {
  const out = new Set<string>();
  for (let p: unknown = v; p && p !== Object.prototype && typeof p === 'object'; p = Object.getPrototypeOf(p)) for (const k of Object.getOwnPropertyNames(p)) if (/^[A-Z]/.test(k)) out.add(k);
  return [...out].sort();
}
/** Scripts made ready, by the code and the ports, for graphs that keep no state of their own. */
const shelf = new Map<string, Ready>();
function readyFor(code: string, language: 'C#' | 'VB', ports: Signature, name: string, ctx: SolveContext): Ready {
  const key = JSON.stringify([language, code, ports, name]);
  const own = `net:${ctx.at ?? ''}`;
  const kept = ctx.state?.get(own) as { key: string; ready: Ready } | undefined;
  if (kept?.key === key) return kept.ready;
  // Without a place to keep it, only a script that keeps nothing itself is used again.
  const shared = shelf.get(key);
  if (shared && !shared.machine.lasts) return shared;
  const ready = makeReady(code, language, ports, name, ctx);
  if (ready.machine.lasts) ctx.state?.set(own, { key, ready });
  else {
    if (shelf.size > 200) shelf.clear();
    shelf.set(key, ready);
  }
  return ready;
}

/** Runs a script once: straight through, and again from its beginning each time the modeller has answered it something. */
async function runOnce(
  r: Ready,
  inputs: ReadonlyMap<string, unknown>,
  ctx: SolveContext,
  part: { first: boolean; last: boolean; round: number },
): Promise<{ out: Map<string, unknown>; printed: string[] }> {
  const m = new Modeller(ctx);
  const saved = r.machine.lasts ? r.machine.remember() : null;
  const before = r.around.component.said.length;
  const clock = ctx.now?.() ?? Date.now();
  let worked = 0;
  for (let i = 0; ; i++) {
    r.around.ctx = ctx;
    r.around.printed = [];
    r.around.round = part.round;
    r.around.clock = clock;
    r.around.component.said.length = before;
    m.begin();
    useModeller(m);
    const from = performance.now();
    try {
      const out = r.machine.run(inputs, fitTo, part);
      return { out, printed: r.around.printed };
    } catch (e) {
      if (!(e instanceof Wait)) throw e;
      worked += performance.now() - from;
      if (i > LIMITS.waits || worked > LIMITS.all) throw new NetError('The script asked the solid modeller for so much that it was stopped.');
      if (saved) r.machine.recall(saved);
      useModeller(null);
      await e.work;
    } finally {
      useModeller(null);
    }
  }
}
/** A tree of the graph as a script has it. */
function treeIn(t: Tree, of: NetType): DataTree {
  const d = new DataTree();
  for (const b of t) d.$at(new Path(b.path)).AddRange(new List(b.items.map((v) => fitTo(fromValue(v), of))));
  return d;
}
const treeOut = (d: DataTree): Tree => d.$branches().map((b): Branch => ({ path: b.path.p, items: b.items.$a.map(toValue) }));

/** Works a C# or Visual Basic component out over its inputs. */
async function solveNet(language: 'C#' | 'VB', def: ComponentDef, sig: Signature, inputs: readonly Tree[], node: NodeData, ctx: SolveContext): Promise<{ trees: Tree[]; failed?: string }> {
  const ready = readyFor(node.code ?? starterOf(language), language, sig, def.name, ctx);
  const byTree = sig.ins.map((p) => p.access === 'tree');
  // Trees go in whole; the rest is matched item by item and list by list, as for any component.
  const matched = def.inputs.flatMap((p, i) => (byTree[i] ? [] : [{ p, i }]));
  const whole = new Map(sig.ins.flatMap((p, i) => (byTree[i] ? [[p.nick, { t: inputs[i] ?? [], of: readType(p.type || 'object').a[0] ?? OBJECT }] as const] : [])));
  const trees: Tree[][] = def.outputs.map(() => []);
  let round = 0;
  const rounds = countGoes(matched.map(({ p, i }) => ({ p, t: inputs[i] ?? [] })));
  ready.around.component.said = [];
  ready.around.component.$again = ctx.again ?? null;
  const inner: ComponentDef = {
    ...def,
    inputs: matched.map(({ p }) => p),
    solveWith: async (args) => {
      const given = new Map<string, unknown>();
      for (const [name, { t, of }] of whole) given.set(name, treeIn(t, of));
      for (const [k, { i }] of matched.entries()) {
        const v = args[k];
        const port = sig.ins[i] as ScriptPort;
        if (port.access === 'list') given.set(port.nick, new List(((v as readonly Value[] | undefined) ?? []).map(fromValue)));
        else if (v !== undefined) given.set(port.nick, fromValue(v as Value));
      }
      const at = round++;
      const done = await runOnce(ready, given, ctx, { first: at === 0, last: at === rounds - 1, round: at });
      return def.outputs.map((o, k): Result => {
        if (k === 0) return done.printed;
        const v = done.out.get(o.nick === 'result' ? '$return' : o.nick) ?? done.out.get([...done.out.keys()].find((x) => x.toLowerCase() === o.nick.toLowerCase()) ?? '');
        if (v === undefined || v === null) return NULL;
        if (v instanceof DataTree) {
          (trees[k] as Tree[]).push(treeOut(v));
          return undefined;
        }
        return Array.isArray(v) || (v instanceof List && v.$n !== 'Polyline') || (canEach(v) && typeof v !== 'string' && isListing(v)) ? toValues(v) : toValue(v);
      });
    },
  };
  // Without treesWith the matching is what any component gets.
  const { treesWith: _whole, ...plain } = inner;
  const got = await matchAndSolve(
    { ...plain, nulls: true },
    matched.map(({ i }) => inputs[i] ?? []),
    node,
    ctx,
  );
  const said = ready.around.component.said;
  const wrong = said.find((s) => s.level === 'Error') ?? said.find((s) => s.level === 'Warning');
  return {
    trees: joined(got.trees, trees),
    ...(got.failed ? { failed: got.failed } : wrong ? { failed: wrong.text } : {}),
  };
}
/** A run of things rather than one thing that has parts. */
const isListing = (v: unknown): boolean => !(v instanceof Net) || !['Polyline', 'PointCloud'].includes(v.$n);
/** How many times a component runs over its inputs. */
function countGoes(ins: readonly { p: Port; t: Tree }[]): number {
  const branches = Math.max(1, ...ins.map((x) => x.t.length));
  let n = 0;
  for (let b = 0; b < branches; b++) n += Math.max(1, ...ins.map((x) => (x.p.access === 'list' ? 1 : (x.t[Math.min(b, x.t.length - 1)]?.items.length ?? 0))));
  return n;
}

/* --------------------------------------------------------------------------- Python -- */

async function solvePython(two: boolean, def: ComponentDef, sig: Signature, inputs: readonly Tree[], node: NodeData, ctx: SolveContext): Promise<{ trees: Tree[]; failed?: string }> {
  const python = ctx.pythonScript;
  if (!python) throw new Error('Python cannot run here.');
  const code = node.code ?? (two ? PY2_STARTER : PY3_STARTER);
  const byTree = sig.ins.map((p) => p.access === 'tree');
  const matched = def.inputs.flatMap((p, i) => (byTree[i] ? [] : [{ p, i }]));
  const trees: Tree[][] = def.outputs.map(() => []);
  const said: (readonly [string, string])[] = [];
  const bare: ComponentDef = {
    id: def.id,
    name: def.name,
    category: def.category,
    help: def.help,
    inputs: matched.map(({ p }) => p),
    outputs: def.outputs,
    nulls: true,
    solveWith: async (args) => {
      const done = await python(
        {
          code,
          two,
          name: def.name,
          outs: sig.outs,
          inputs: sig.ins.map((p, i) => {
            if (byTree[i]) return { name: p.nick, tree: inputs[i] ?? [] };
            const v = args[matched.findIndex((m) => m.i === i)];
            return p.access === 'list' ? { name: p.nick, list: (v as readonly Value[] | undefined) ?? [] } : { name: p.nick, item: (v as Value | undefined) ?? NULL };
          }),
        },
        ctx.bench ? { ...ctx, rhino: ctx.bench() } : ctx,
      );
      said.push(...done.said);
      const printed = done.out.replace(/\n$/, '');
      return def.outputs.map((_, k): Result => {
        if (k === 0) return printed === '' ? [] : printed.split('\n');
        const o = done.outs[k - 1];
        if (!o) return NULL;
        if ('tree' in o) {
          (trees[k] as Tree[]).push(o.tree);
          return undefined;
        }
        return 'list' in o ? o.list : o.item;
      });
    },
  };
  const got = await matchAndSolve(
    bare,
    matched.map(({ i }) => inputs[i] ?? []),
    node,
    ctx,
  );
  const wrong = said.find((s) => /error/i.test(s[0])) ?? said.find((s) => /warning/i.test(s[0]));
  return { trees: joined(got.trees, trees), ...(got.failed ? { failed: got.failed } : wrong ? { failed: wrong[1] } : {}) };
}
/** Trees a script gave whole take the place of the nothing they left among the rest. */
const joined = (given: readonly Tree[], whole: readonly Tree[][]): Tree[] =>
  given.map((t, k) => ((whole[k] as Tree[]).length ? joinBranches([t.filter((b) => b.items.some((v) => typeof v !== 'object' || v.t !== 'null')), ...(whole[k] as Tree[])]) : t));

/* -------------------------------------------------------------------- the components -- */

const starterOf = (l: Language): string => ({ 'C#': CSHARP_STARTER, VB: VB_STARTER, 'Python 3': PY3_STARTER, 'Python 2': PY2_STARTER, JavaScript: '' })[l];
/** The language a script says it is in, on its first line: #! python 3, // #! csharp. */
export function languageOf(code: string | undefined): Language | null {
  const m = /^\s*(?:\/\/|'|#)?\s*#!\s*(\w+#?)\s*([\d.]*)/.exec(code ?? '');
  if (!m) return null;
  const word = (m[1] as string).toLowerCase();
  if (word === 'python' || word === 'python3' || word === 'python2') return word === 'python2' || (m[2] ?? '').startsWith('2') ? 'Python 2' : 'Python 3';
  if (word === 'csharp' || word === 'c#' || word === 'cs') return 'C#';
  if (word === 'vb' || word === 'vbnet' || word === 'visualbasic') return 'VB';
  return null;
}
const setting = (node: NodeData, key: string): string => String(node.settings?.[key] ?? '');

interface Kind {
  readonly id: string;
  readonly name: string;
  readonly help: string;
  readonly language: (node: NodeData) => Language;
}
const KINDS: readonly Kind[] = [
  {
    id: 's.csharp',
    name: 'C# Script',
    help: 'Your own code in C#, on RhinoCommon’s names for geometry. The first line of RunScript says what comes in and goes out. It is run by the app itself, not by .NET, so only what the manual lists is at hand.',
    language: () => 'C#',
  },
  {
    id: 's.vb',
    name: 'VB Script',
    help: 'Your own code in Visual Basic, on RhinoCommon’s names for geometry. The first line of RunScript says what comes in and goes out. It is run by the app itself, not by .NET, so only what the manual lists is at hand.',
    language: () => 'VB',
  },
  { id: 's.python3', name: 'Python 3 Script', help: 'Your own code in Python 3. What comes in and goes out is set below the code.', language: () => 'Python 3' },
  {
    id: 's.ghpython',
    name: 'GhPython Script',
    help: 'Your own code in Python 2.7 as Rhino 6 and 7 have it, run by Python 3 with its older ways put right. What comes in and goes out is set below the code.',
    language: () => 'Python 2',
  },
  {
    id: 's.ironpython',
    name: 'IronPython 2 Script',
    help: 'Your own code in Python 2.7 as Rhino 8 still takes it, run by Python 3 with its older ways put right. What comes in and goes out is set below the code.',
    language: () => 'Python 2',
  },
  {
    id: 's.script',
    name: 'Script',
    help: 'Your own code in C#, Visual Basic or Python: in the language chosen, or the one its first line names (// #! csharp, #! python 3).',
    language: (node) => languageOf(node.code) ?? ((node.language as Language | undefined) || 'C#'),
  },
];
const LANGUAGES = ['C#', 'VB', 'Python 3', 'Python 2'] as const;

const cache = new Map<string, ComponentDef>();
function scriptDef(kind: Kind, node: NodeData): ComponentDef {
  const language = kind.language(node);
  const code = node.code ?? starterOf(language);
  const [ins, outs] = [setting(node, 'ins'), setting(node, 'outs')];
  const key = JSON.stringify([kind.id, language, code, ins, outs]);
  const was = cache.get(key);
  if (was) return was;
  const net = language === 'C#' || language === 'VB';
  const told = net ? signatureOf(code, language) : null;
  const sig: Signature = told ?? { ins: readPorts(ins || 'x, y'), outs: readPorts(outs || (net ? 'A' : 'a')).map((p) => p.nick) };
  const def: ComponentDef = {
    id: kind.id,
    name: kind.name,
    category: 'Script',
    help: kind.help,
    inputs: sig.ins.map((p): Port => ({ name: p.type ? `${p.nick} (${p.type})` : p.nick, nick: p.nick, access: p.access === 'item' ? 'item' : 'list', optional: true })),
    outputs: [{ name: 'Printed', nick: 'out' }, ...sig.outs.map((nick) => ({ name: nick, nick }))],
    settings: [
      { key: 'code', label: 'Code', kind: 'code', fallback: starterOf(language) },
      ...(kind.id === 's.script' ? [{ key: 'language', label: 'Language', kind: 'choice', choices: LANGUAGES, fallback: 'C#' } as const] : []),
      // A RunScript says itself what it takes; anything else is told here.
      ...(told
        ? []
        : [{ key: 'settings.ins', label: 'Inputs', kind: 'text', fallback: 'x, y' } as const, { key: 'settings.outs', label: 'Outputs', kind: 'text', fallback: net ? 'A' : 'a' } as const]),
    ],
    treesWith: async (inputs, data, ctx) => (net ? solveNet(language, def, sig, inputs, data, ctx) : solvePython(language === 'Python 2', def, sig, inputs, data, ctx)),
  };
  if (cache.size > 500) cache.clear();
  cache.set(key, def);
  return def;
}
for (const kind of KINDS) OWN_PORTS.set(kind.id, (node) => scriptDef(kind, node));
export const SCRIPT_COMPONENTS: readonly ComponentDef[] = KINDS.map((k) => scriptDef(k, { type: k.id }));
export { Branches };
