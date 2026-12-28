/**
 * What Python reaches the app's geometry through: a few functions that make things, ask them
 * for their members and call these, by name.  The Python side (./modules.ts) dresses them as
 * the modules scripts import: Rhino.Geometry, Grasshopper, System, ghpythonlib.
 */
import { type ComponentDef, matchAndSolve, NULL, type RhinoCalls, type SolveContext, type Tree, type Value } from '../graph';
import { graphComponentNamed } from '../graph-names';
import { ALL_GEOMETRY } from '../net/all';
import { Wait } from '../net/compile';
import { DataTree, Modeller, now, Path, Plane, Point3d, Surface, Transform, useModeller, Vector3d } from '../net/geometry';
import { fromValue, toValue, toValues } from '../net/geometry-names';
import { canEach, each, equal, getAt, type HostType, List, member, Net, NetEnum, NetThrow, setAt, setMember, systemTypes, text, val } from '../net/runtime';
import { HALT, isLate } from './calls';
import { RS_TABLE } from './rs-table';

/** Where functions give answers through what they are handed (out parameters): Python has them back beside the result. */
const OUTS: Readonly<Record<string, readonly number[]>> = {
  'Curve.ClosestPoint': [1],
  'Curve.ClosestPoints': [1, 2],
  'Curve.LengthParameter': [1],
  'Curve.NormalizedLengthParameter': [1],
  'Curve.FrameAt': [1],
  'Curve.PerpendicularFrameAt': [1],
  'Curve.GetNextDiscontinuity': [3],
  'Curve.TryGetPlane': [0],
  'Curve.TryGetPolyline': [0],
  'Curve.TryGetCircle': [0],
  'Curve.TryGetArc': [0],
  'Plane.ClosestParameter': [1, 2],
  'Plane.RemapToPlaneSpace': [1],
  'Line.TryGetPlane': [0],
  'Circle.ClosestParameter': [1],
  'Surface.ClosestPoint': [1, 2],
  'Surface.FrameAt': [2],
  'Surface.TryGetPlane': [0],
  'Surface.Evaluate': [3, 4],
  'Transform.TryGetInverse': [0],
  'MeshFaceList.GetFaceVertices': [1, 2, 3, 4],
  'Dictionary.TryGetValue': [1],
  'Plane::FitPlaneToPoints': [1],
  'Line::TryFitLineToPoints': [1],
  'Circle::TryFitCircleToPoints': [1],
  'Intersection::LineLine': [2, 3],
  'Intersection::LinePlane': [2],
  'Intersection::LineSphere': [2, 3],
  'Intersection::LineCircle': [2, 3, 4, 5],
  'Intersection::LineBox': [3],
  'Intersection::PlanePlane': [2],
  'Intersection::PlanePlanePlane': [3],
  'Intersection::PlaneSphere': [2],
  'Intersection::SphereSphere': [2],
  'Intersection::BrepPlane': [3, 4],
  'Intersection::BrepBrep': [3, 4],
  'Intersection::BrepSurface': [3, 4],
  'Intersection::SurfaceSurface': [3, 4],
  'Intersection::CurveBrep': [3, 4],
};
/** The type names of things that share a line in the table above. */
const familyOf = (v: unknown): string =>
  v instanceof Net ? (v instanceof Surface ? 'Surface' : v instanceof Plane ? 'Plane' : v instanceof Transform ? 'Transform' : /Curve$|^BrepEdge$/.test(v.$n) ? 'Curve' : v.$n) : '';

/** What a script asked for that is not there yet: it is run again once it is. */
export interface Hosted {
  readonly api: Record<string, unknown>;
  /** What the script left in its outputs, in their order. */
  readonly left: () => readonly unknown[];
  /** Runs work that calls the host, over again from its beginning whenever the modeller has answered it something. */
  readonly play: <X>(ctx: SolveContext, work: () => X | Promise<X>, again?: () => void) => Promise<X>;
}

/**
 * A value as it is handed to Python: a mark for what it is, and what Python needs of it.
 * P, V a point and a vector by their numbers; PP many points; N many numbers; o anything else
 * there is a type for; a a list; p a plain value; n nothing.
 */
function pack(v: unknown, real = false): unknown[] {
  if (v === null || v === undefined) return ['n'];
  if (v instanceof Point3d) return [v instanceof Vector3d ? 'V' : 'P', v.X, v.Y, v.Z];
  if (v instanceof Net) return ['o', v, v instanceof NetEnum ? v.type : v.$n];
  if (Array.isArray(v)) {
    if (v.length && v.every((x) => typeof x === 'number')) return ['N', v, real];
    if (v.length && v.every((x) => x instanceof Point3d && !(x instanceof Vector3d))) return ['PP', (v as Point3d[]).flatMap((p) => [p.X, p.Y, p.Z])];
    return ['a', v.map((x) => pack(x, real))];
  }
  return ['p', v, real];
}

/** Kinds of value that are shapes: they go to Rhino's methods whole. */
const SHAPES: ReadonlySet<string> = new Set(['crv', 'srf', 'brep', 'mesh', 'subd', 'cloud', 'box', 'note', 'shown']);

export function makeHost(clock: () => number, print: (s: string) => void): Hosted {
  const types = new Map<string, HostType>();
  for (const t of [...systemTypes(clock, print), ...ALL_GEOMETRY]) types.set(t.name, t);
  let pending: Wait | null = null;
  let context: SolveContext | null = null;
  let left: readonly unknown[] = [];
  let spoken = 0;
  let heard = 0;
  const reals = new Map<string, boolean>();
  /** Whether a member is a number with a fraction, whole as it may look: Python then has 3.0 and not 3. */
  const real = (family: string, name: string): boolean => {
    const key = `${family}.${name}`;
    let r = reals.get(key);
    if (r === undefined) {
      r = new RegExp(`(?:^|,)${name}:(?:double|float)(?:\\[\\])?(?:,|$)`).test(types.get(family)?.gives ?? '');
      reals.set(key, r);
    }
    return r;
  };
  /** What went wrong, for Python to raise with its own words. */
  const worded = (e: unknown): Error => {
    const [kind, said] = e instanceof NetThrow ? [e.ex.kind, e.ex.Message] : ['Exception', e instanceof Error ? e.message : String(e)];
    return new Error(isLate(said) ? said : `${kind}\n${said}`);
  };
  /** Runs something of the host. */
  const guard = <X>(work: () => X): X => {
    if (pending) throw new Error('waiting');
    try {
      return work();
    } catch (e) {
      if (e instanceof Wait) {
        pending = e;
        throw new Error('waiting');
      }
      throw worded(e);
    }
  };
  /** An answer of the window's: known, waited for standing still, promised to a script that can be held up, or to be there when the script is played over again. */
  const fetched = <X>(r: RhinoCalls, name: string, args: readonly unknown[], line: number, dress: (v: unknown) => X): X | Promise<X> => {
    if (r.now) return dress(now().told(() => r.now?.(name, args, line)));
    if (!r.holds) return dress(now().later(() => r.ask(name, args, line)));
    const v = now().promised(() => r.ask(name, args, line));
    return v instanceof Promise
      ? v.then(dress, (e: unknown) => {
          throw worded(e);
        })
      : dress(v);
  };
  const withOuts = (label: string, given: unknown[], call: (a: unknown[]) => unknown): unknown => {
    const outs = OUTS[label];
    if (!outs) return call(given);
    const cells = outs.map(() => ({ v: null as unknown }));
    const args = [...given];
    // Those that were handed something for the answer to go into have it left out of the count.
    outs.forEach((at, i) => {
      if (given.length > args.length - i + outs.length - 1) return;
      args.splice(at, 0, cells[i]);
    });
    const r = call(args);
    const back = [r ?? null, ...cells.map((c) => c.v)];
    return { $outs: back };
  };
  const answer = (family: string, name: string, v: unknown): unknown[] => {
    if (v !== null && typeof v === 'object' && '$outs' in v) return ['t', (v as { $outs: unknown[] }).$outs.map((x) => pack(x, typeof x === 'number'))];
    return pack(v, real(family, name));
  };
  const api: Record<string, unknown> = {
    waiting: () => pending !== null,
    /** The names of all types, or of those that Rhino.Geometry has. */
    names: (which?: string) =>
      (which === 'geometry' ? ALL_GEOMETRY.map((h) => h.name).filter((n) => !/^(GH_|DataTree$|Color$|DisplayMaterial$|ObjectType$|Rhino|File$|Path$)/.test(n)) : [...types.keys()]).join(' '),
    pack,
    vec: (vector: boolean, x: number, y: number, z: number) => (vector ? new Vector3d(x, y, z) : new Point3d(x, y, z)),
    coords: (v: Point3d) => [v.X, v.Y, v.Z],
    copy: (v: unknown) => guard(() => pack(v instanceof Net && typeof member(v, 'Duplicate') === 'function' ? (member(v, 'Duplicate') as () => unknown)() : val(v))),
    /** What the script leaves in its outputs. */
    leave: (values: unknown[]) => {
      left = [...values];
    },
    model: (what: string) =>
      what === 'tolerance' ? (context?.model?.().tolerance ?? 0.001) : what === 'angle' ? (context?.model?.().angleTolerance ?? 1) : (context?.model?.().units ?? 'Millimeters'),
    table: () => RS_TABLE,
    seed: () => context?.rhino?.seed ?? 1,
    /** What a script on the model prints: said once, however often it is played over. */
    say: (lines: string) => {
      if (spoken++ < heard) return;
      heard = spoken;
      context?.rhino?.post('$say', [lines], 0);
    },
    /** Whether a thing is a shape (or can be made one), to be handed over whole. */
    solid: (v: unknown) =>
      guard(() => {
        if (!(v instanceof Net) || v instanceof NetEnum || v instanceof List) return false;
        const x = toValue(v);
        return typeof x === 'object' && SHAPES.has(x.t);
      }),
    /** A method of Rhino's: its arguments and its answer as JSON, with the shapes among the arguments beside them. */
    rhino: (name: string, json: string, held: unknown[], quiet: boolean, line: number) =>
      guard(() => {
        const r = context?.rhino;
        if (!r) throw new Error('Rhino’s methods are not at hand here.');
        const shapes = [...held].map((v) => toValue(v));
        const args = JSON.parse(json, (_k, v: unknown) => {
          if (v === null || typeof v !== 'object') return v;
          // One left out stays left out: Null is something else to some methods.
          return '$held' in v ? { $shape: shapes[(v as { $held: number }).$held] } : '$' in v ? undefined : v;
        }) as unknown[];
        const known = shapes.length ? undefined : r.reckon?.(name, args);
        if (known) return JSON.stringify(known.v ?? null);
        if (quiet) {
          now().told(() => r.post(name, args, line));
          return '';
        }
        return fetched(r, name, args, line, (v) => (v === HALT ? 'halt' : JSON.stringify(v ?? null)));
      }),
    /** The shape of an object of the model. */
    shape: (id: string) =>
      guard(() => {
        const r = context?.rhino;
        if (!r) throw new Error('The model is not at hand here.');
        return fetched(r, '$shape', [id], 0, (v) => pack(v === null || v === undefined ? null : fromValue(v as Value)));
      }),
    make: (type: string, args: unknown[]) =>
      guard(() => {
        const make = types.get(type)?.make;
        if (!make) throw new Error(`A ${type} cannot be made here by calling its name.`);
        return answer('', '', make([...args], []));
      }),
    own: (type: string, name: string) =>
      guard(() => {
        const own = types.get(type)?.own;
        if (!own || !Object.hasOwn(own, name)) return ['?'];
        const v = own[name];
        return typeof v === 'function' ? ['f'] : answer(type, name, v);
      }),
    ownCall: (type: string, name: string, args: unknown[]) =>
      guard(() =>
        answer(
          type,
          name,
          withOuts(`${type}::${name}`, [...args], (a) => {
            const f = types.get(type)?.own?.[name] as (...x: unknown[]) => unknown;
            return f(...a);
          }),
        ),
      ),
    get: (v: unknown, name: string) =>
      guard(() => {
        if (name === 'value__' && v instanceof NetEnum) return ['p', v.value, false];
        const x = member(v, name);
        if (x === undefined) return ['?'];
        return typeof x === 'function' ? ['f'] : answer(familyOf(v), name, x);
      }),
    call: (v: unknown, name: string, args: unknown[]) =>
      guard(() => {
        const f = member(v, name);
        if (typeof f !== 'function') return ['?'];
        return answer(
          familyOf(v),
          name,
          withOuts(`${familyOf(v)}.${name}`, [...args], (a) => (f as (...x: unknown[]) => unknown)(...a)),
        );
      }),
    put: (v: unknown, name: string, x: unknown) => guard(() => setMember(v, name, x ?? null)),
    at: (v: unknown, ix: unknown[]) => guard(() => (v instanceof Transform ? pack(getAt(v, [...ix]), true) : answer('', '', getAt(v, [...ix])))),
    setAt: (v: unknown, ix: unknown[], x: unknown) => guard(() => setAt(v, [...ix], x ?? null)),
    each: (v: unknown) => guard(() => each(v).map((x) => pack(x))),
    size: (v: unknown) => (canEach(v) ? each(v).length : -1),
    op: (op: string, a: unknown, b: unknown) =>
      guard(() => {
        for (const v of [a, b])
          if (v instanceof Net) {
            const x = v.$op(op, a, b);
            if (x !== undefined) return answer('', '', x);
          }
        return ['?'];
      }),
    same: (a: unknown, b: unknown) => guard(() => equal(a ?? null, b ?? null)),
    text: (v: unknown) => guard(() => text(v ?? null)),
    /** The Rhino names a thing goes by, from its own to the widest, for isinstance. */
    belongs: (v: unknown, type: string) => Boolean(types.get(type)?.is(v)) && !(type === 'Curve' && !(v instanceof Net && /Curve$|^BrepEdge$/.test(v.$n))),
    list: (items: unknown[]) => new List([...items]),
    array: (items: unknown[]) => [...items],
    /** A component of the graph, called by the name Grasshopper has for it (ghpythonlib.components). */
    component: (name: string, args: unknown[]) =>
      guard(() => {
        const def = graphComponentNamed(name);
        if (!def) throw new Error(`There is no component called ${name} here.`);
        const ctx = context as SolveContext;
        const inputs = def.inputs.map((_, i): Tree => {
          const v = args[i];
          if (v === undefined || v === null) return [];
          return [{ path: [0], items: v instanceof DataTree ? v.AllData().$a.map(toValue) : toValues(v) }];
        });
        const trees = now().later(() => solved(def, inputs, ctx));
        return [
          'c',
          trees.map((t) => {
            const items = t.flatMap((b) => b.items);
            return pack(items.length > 1 ? items.map(fromValue) : fromValue(items[0]));
          }),
          def.outputs.map((o) => o.name),
        ];
      }),
  };
  const play = async <X>(ctx: SolveContext, work: () => X | Promise<X>, again?: () => void): Promise<X> => {
    const m = new Modeller(ctx);
    context = ctx;
    let worked = 0;
    heard = 0;
    for (let i = 0; ; i++) {
      pending = null;
      spoken = 0;
      m.begin();
      useModeller(m);
      const from = performance.now();
      let result: X | undefined;
      let failed: unknown;
      try {
        result = await work();
      } catch (e) {
        failed = e;
      } finally {
        useModeller(null);
      }
      const wait = pending as Wait | null;
      if (!wait) {
        if (failed !== undefined) throw failed;
        return result as X;
      }
      worked += performance.now() - from;
      if (i > 5000 || worked > 120_000) throw new Error('The script asked the solid modeller for so much that it was stopped.');
      pending = null;
      await wait.work;
      again?.();
    }
  };
  return { api, play, left: () => left };
}
async function solved(def: ComponentDef, inputs: readonly Tree[], ctx: SolveContext): Promise<Tree[]> {
  const node = { type: def.id };
  if (def.treesWith) {
    const done = await def.treesWith(inputs, node, ctx);
    return Array.isArray(done) ? done : (done as { trees: Tree[] }).trees;
  }
  if (def.trees) return def.trees(inputs, node);
  return (await matchAndSolve(def, inputs, node, ctx)).trees;
}

/* --------------------------------------------- what comes in and what goes out -- */

/** An input as Python is given it: a thing, a list of things, or a tree of them. */
export const packed = (v: unknown): unknown[] => pack(v);
export function treeIn(t: Tree): DataTree {
  const d = new DataTree();
  for (const b of t) d.$at(new Path(b.path)).AddRange(new List(b.items.map(fromValue)));
  return d;
}
export const treeOut = (d: DataTree): Tree => d.$branches().map((b) => ({ path: b.path.p, items: b.items.$a.map(toValue) }));

/** A script of a component: its code, what comes in under which name, and the names of what goes out. */
export interface PythonJob {
  readonly code: string;
  /** Python 2.7, to be put right for Python 3; left out, the script itself shows it. */
  readonly two?: boolean;
  /** It works on the model: it is heard as it speaks, and may ask the person. */
  readonly live?: boolean;
  readonly name: string;
  readonly inputs: readonly { readonly name: string; readonly item?: Value; readonly list?: readonly Value[]; readonly tree?: Tree }[];
  readonly outs: readonly string[];
}
export type PythonLeft = { readonly item: Value } | { readonly list: readonly Value[] } | { readonly tree: Tree };
export interface PythonDone {
  /** The person stopped it. */
  readonly halted?: boolean;
  readonly outs: readonly PythonLeft[];
  readonly out: string;
  /** What it said through ghenv.Component.AddRuntimeMessage: the level and the words. */
  readonly said: readonly (readonly [string, string])[];
}
/** The part of Pyodide this uses. */
export interface Pyodide {
  readonly registerJsModule: (name: string, module: object) => void;
  readonly runPython: (code: string) => unknown;
  readonly globals: { get(name: string): unknown };
  readonly unpackArchive: (bytes: Uint8Array, format: string, options?: { extractDir?: string }) => void;
}
/** Waits for all the script sent off; what went wrong with it is thrown with its line, before what went wrong in the script afterwards. */
async function settled(ctx: SolveContext): Promise<readonly (readonly [string, string])[]> {
  try {
    return (await ctx.rhino?.settled?.()) ?? [];
  } catch (e) {
    const said = e instanceof Error ? e.message : String(e);
    const [, line, ...rest] = isLate(said) ? said.split('\n') : ['', '', said];
    throw new Error(`${line ? `Line ${line}: ` : ''}${rest.join('\n')}`);
  }
}
/** Fits Python out with the app's geometry; what comes back runs scripts. */
export function outfit(py: Pyodide, source: string): (job: PythonJob, ctx: SolveContext) => Promise<PythonDone> {
  let clock = Date.now();
  const hosted = makeHost(
    () => clock,
    (s) => py.runPython(`print(${JSON.stringify(s)})`),
  );
  py.registerJsModule('_studio_host', hosted.api);
  py.runPython(source);
  const run = py.globals.get('_studio_script') as (code: string, two: boolean | undefined, inputs: unknown[], outs: string[], name: string, live: boolean) => string;
  type Run = typeof run;
  return async (job, ctx) => {
    clock = ctx.now?.() ?? Date.now();
    const answer = JSON.parse(
      await hosted.play(ctx, () => {
        // Made afresh for every go: a script may change what it is given.
        const inputs = job.inputs.map((i) => [i.name, pack(i.tree ? treeIn(i.tree) : i.list ? i.list.map(fromValue) : fromValue(i.item))]);
        const go = ctx.rhino?.holds ? (run as Run & { callPromising: (...a: Parameters<Run>) => Promise<string> }).callPromising.bind(run) : run;
        return go(job.code, job.two, inputs, [...job.outs], job.name, Boolean(job.live));
      }),
    ) as { out?: string; said?: [string, string][]; error?: string; halted?: boolean };
    const notes = await settled(ctx);
    if (answer.error !== undefined) throw new Error(answer.error);
    const outs = await Promise.all(
      hosted
        .left()
        .map(
          (v): Promise<PythonLeft> =>
            hosted.play(ctx, () =>
              v instanceof DataTree ? { tree: treeOut(v) } : v === null || v === undefined ? { item: NULL } : Array.isArray(v) || v instanceof List ? { list: toValues(v) } : { item: toValue(v) },
            ),
        ),
    );
    return { outs, out: answer.out ?? '', said: [...(answer.said ?? []), ...notes], ...(answer.halted ? { halted: true } : {}) };
  };
}
