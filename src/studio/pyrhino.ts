/**
 * Rhino's methods for Python scripts: `import rhinoscriptsyntax as rs`.
 *
 * A script in Python runs in a worker of its own.  What it asks of rhinoscriptsyntax comes to
 * the window and is done here, on the model as it stands, by the same methods RhinoScript has
 * (./vbs): a point it asks for is asked there and then, and what it makes is there at once to be
 * measured.  A call whose answer the script leaves lying is only sent off; what goes wrong with
 * it is told with the next answer the script waits for, or at the end.
 */
import { valueOfObject } from '../lib/nurbs/gh-open';
import type { RhinoCalls, Value } from '../lib/nurbs/graph';
import { type ModelObject, make } from '../lib/nurbs/model';
import { occt } from '../lib/nurbs/occt';
import { HALT, late } from '../lib/nurbs/py/calls';
import { objectsOfValue } from './graph-values';
import type { CommandUI } from './types';
import { METHODS_CALLED, RHINO_METHODS } from './vbs';
import { Ctx, NONE, ScriptHalt } from './vbs/rhino';

const TABLE = new Map(RHINO_METHODS.map((m) => [m.name, m]));

type Shape = { readonly $shape: Value };
const isShape = (v: unknown): v is Shape => v !== null && typeof v === 'object' && '$shape' in v;

export interface PyRhino extends RhinoCalls {
  /** Waits until all that was sent off is done, and throws what went wrong with it. */
  readonly settled: () => Promise<readonly (readonly [string, string])[]>;
  /** Kept once the script has asked for something, or is over: until then Python is only starting. */
  readonly begun: Promise<void>;
  readonly over: () => void;
}

export interface PyRhinoOptions {
  /** What the script is called, in what is said of it. */
  readonly name: string;
  /** Where what it prints goes. */
  readonly say: (line: string) => void;
  /** The script is a component of a graph: it works on a document of its own, or, when it asks for the model, on a copy of that. */
  readonly graph?: {
    readonly model: (wanted: boolean) => void;
    /** Whether a question stands open, which nobody will answer there; and what ends it. */
    readonly asking: () => boolean;
    readonly cancel: () => void;
  };
}

/** Rhino's methods, for one run of a script. */
export function rhinoFor(ui: CommandUI, o: PyRhinoOptions): PyRhino {
  const c = new Ctx(ui, o.say, o.name, (command) => ui.hasCommand(command));
  let loose = 0;
  /** An object in no model, for methods to be asked about: geometry the script made itself. */
  const loosely = async (v: Value): Promise<string> => {
    const [one] = await objectsOfValue(v, ui.layer(), (op, args) => occt(op, args));
    if (!one) throw new Error('What was given is not a shape that can be used.');
    return c.loosely({ ...one, id: `loose-${++loose}` });
  };
  const taken = async (v: unknown): Promise<unknown> => {
    if (isShape(v)) return loosely(v.$shape);
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      for (const x of v) out.push(typeof x === 'object' && x !== null ? await taken(x) : x);
      return out;
    }
    return v;
  };
  const point = (v: unknown): v is number[] => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number');
  /** What is added to the model for a shape, a point, a line or a row of points. */
  const objectsOf = async (v: unknown): Promise<ModelObject[]> => {
    if (isShape(v)) return objectsOfValue(v.$shape, ui.layer(), (op, args) => occt(op, args));
    if (point(v)) return [make('point', ui.layer(), { point: c.pt(v) })];
    if (Array.isArray(v) && v.length > 1 && v.every(point)) {
      const points = c.pts(v);
      return [make('curve', ui.layer(), { curve: { degree: 1, knots: [0, ...points.map((_, i) => i), points.length - 1], points, weights: points.map(() => 1) } })];
    }
    if (typeof v === 'string') return [c.obj(v)];
    throw new Error('That is not something a model can hold: curves, surfaces, solids, meshes, points and text are.');
  };

  const run = async (name: string, args: readonly unknown[]): Promise<unknown> => {
    if (ui.stopped()) return HALT;
    switch (name) {
      case '$say':
        for (const line of String(args[0] ?? '').split('\n')) o.say(line);
        return null;
      case '$shape': {
        const found = c.find(args[0]);
        return found ? valueOfObject(found) : null;
      }
      case '$add':
        return c.add(await objectsOf(args[0]))[0] ?? null;
      case '$replace': {
        const old = c.find(args[0]);
        const [next] = await objectsOf(args[1]);
        if (!old || !next) return false;
        const { name: called, layer, id, colour, group, material, user, hidden, locked } = old;
        c.put(old, {
          ...next,
          name: called,
          layer,
          id,
          ...(colour ? { colour } : {}),
          ...(group ? { group } : {}),
          ...(material ? { material } : {}),
          ...(user ? { user } : {}),
          ...(hidden ? { hidden } : {}),
          ...(locked ? { locked } : {}),
        });
        return true;
      }
      case '$model':
        o.graph?.model(Boolean(args[0]));
        return null;
      case 'ContextIsRhino':
        return !o.graph;
      case 'ContextIsGrasshopper':
        return Boolean(o.graph);
    }
    const m = TABLE.get(name);
    if (!m) throw new Error(`rhinoscriptsyntax has no ${name} here.`);
    METHODS_CALLED.add(name);
    try {
      const given = (await taken(args)) as unknown[];
      return (m.wait && o.graph ? await unasked(Promise.resolve(m.run(c, given)), o.graph) : await m.run(c, given)) ?? null;
    } catch (e) {
      if (e === NONE) return null;
      if (e instanceof ScriptHalt || ui.cancelled(e)) return HALT;
      throw new Error(`rs.${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  let turn: Promise<unknown> = Promise.resolve();
  /** What went wrong with a call that nobody waited for. */
  let failed: Error | null = null;
  let halted = false;
  const next = <X>(work: () => Promise<X>): Promise<X> => {
    const done = turn.then(work);
    turn = done.catch(() => undefined);
    return done;
  };
  const owed = (): void => {
    const e = failed;
    failed = null;
    if (e) throw e;
  };
  let begin: () => void = () => undefined;
  const begun = new Promise<void>((resolve) => {
    begin = resolve;
  });
  return {
    // Chance is the same for a script however often it is played over, and another for each run.
    seed: Math.floor(Math.random() * 2 ** 31),
    ask: (name, args) =>
      next(async () => {
        begin();
        owed();
        if (halted) return HALT;
        // Now and then the window has its turn: it draws, and hears Esc.
        await breathe(ui);
        const v = await run(name, args);
        if (v === HALT) halted = true;
        return v;
      }),
    post: (name, args, line) =>
      void next(async () => {
        begin();
        if (halted || (failed && name !== '$say')) return;
        try {
          await breathe(ui);
          if ((await run(name, args)) === HALT) halted = true;
        } catch (e) {
          failed ??= late(line, e instanceof Error ? e.message : String(e));
        }
      }),
    settled: () =>
      next(async () => {
        owed();
        return [];
      }),
    begun,
    over: begin,
  };
}

let drawn = 0;
/** Lets the window draw and hear the keyboard, when it has not for a while. */
async function breathe(ui: CommandUI): Promise<void> {
  const now = performance.now();
  if (now - drawn < 40) return;
  await ui.wait(0);
  drawn = performance.now();
}

/** Work in a graph's own document: a question it puts has nobody to answer it. */
async function unasked<X>(work: Promise<X>, graph: NonNullable<PyRhinoOptions['graph']>): Promise<X> {
  let done = false;
  const end = work.then(
    (v) => {
      done = true;
      return v;
    },
    (e: unknown) => {
      done = true;
      throw e;
    },
  );
  end.catch(() => undefined);
  for (let idle = 0; !done; ) {
    await new Promise((r) => setTimeout(r, 0));
    idle = graph.asking() ? idle + 1 : 0;
    if (idle > 3 && !done) {
      graph.cancel();
      await end.catch(() => undefined);
      throw new Error('a script in a graph cannot ask for anything while it runs: give it an input for it.');
    }
  }
  return end;
}
