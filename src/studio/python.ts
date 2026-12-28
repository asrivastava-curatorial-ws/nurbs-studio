/**
 * Python for the graph and for Rhino's scripts: CPython itself (Pyodide), in a worker of its
 * own (python.worker.ts).
 *
 * The worker loads Python once and is kept, so that only the first run waits.  When the
 * interpreter is up, the worker's ways out to the network are taken away, as they are for
 * script components and plugins.  A run that does not end is stopped with its worker, and the
 * next run starts a new one.
 */
import type { RhinoCalls, SolveContext } from '../lib/nurbs/graph';
import type { PythonDone, PythonJob } from '../lib/nurbs/py/host';
import { answersFrom, tellAnswer } from '../platform/answers';
import { packageOf, wheelsFor } from './python-packages';

export { PYTHON_SETUP } from './python-setup';

interface Waiting {
  readonly resolve: (v: never) => void;
  readonly reject: (e: Error) => void;
  /** Ends the run when it has shown no sign of life for too long; none for a script on the model, which the person stops. */
  timer: ReturnType<typeof setTimeout> | null;
  readonly live: boolean;
  readonly ctx: SolveContext | null;
  readonly rhino: RhinoCalls | null;
}

let worker: Worker | null = null;
let serial = 0;
const waiting = new Map<number, Waiting>();

function stop(why: string): void {
  worker?.terminate();
  worker = null;
  for (const w of waiting.values()) {
    if (w.timer) clearTimeout(w.timer);
    w.reject(new Error(why));
  }
  waiting.clear();
  answersFrom.forget();
}

/** How long one run may take without a sign of life, the first (which loads Python) included. */
export const PYTHON_SECONDS = 30;
const patience = () => setTimeout(() => stop(`The Python code ran for more than ${PYTHON_SECONDS} seconds and was stopped.`), PYTHON_SECONDS * 1000);
/** While the window works for a run (a solid, a method of Rhino's), its time does not run. */
let held = 0;
function hold(): void {
  held++;
  for (const x of waiting.values()) if (x.timer) clearTimeout(x.timer);
}
function release(): void {
  if (--held) return;
  for (const w of waiting.values()) {
    if (w.live) continue;
    if (w.timer) clearTimeout(w.timer);
    w.timer = patience();
  }
}

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly line: number;
}
type Said = {
  ready?: boolean;
  error?: string;
  id?: number;
  out?: string;
  done?: PythonDone;
  failed?: string;
  /** A question, by its number, and the run that asks it: of the solid modeller, or a method of Rhino's. */
  need?: number;
  run?: number;
  op?: string;
  args?: Record<string, unknown>;
  rhino?: Call;
  /** The modules a script imports that Python does not have, the packages it asks for by name, and those it was given before. */
  packages?: string[];
  names?: string[];
  loaded?: string[];
  settled?: boolean;
  /** A method of Rhino's whose answer the script stands still for, under this name. */
  still?: string;
  /** One nobody waits for. */
  post?: Call;
};
/** Arrays of numbers in the web's own kinds become plain ones: an answer that is fetched is text. */
const plain = (_key: string, v: unknown): unknown => (ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v);
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function start(): Worker {
  const w = new Worker(new URL('./python.worker.ts', import.meta.url), { type: 'module', name: 'nurbs-studio-python' });
  w.onmessage = (e: MessageEvent<Said>) => {
    const m = e.data;
    if (m.ready === false) return stop(`Python could not start: ${m.error ?? 'its files are missing'}`);
    const from = m.run === undefined ? undefined : waiting.get(m.run);
    if (m.post) return from?.rhino?.post(m.post.name, m.post.args, m.post.line);
    if (m.still !== undefined || m.need !== undefined) {
      const ask = async (): Promise<unknown> => {
        if (m.packages) return wheelsFor(m.packages, m.names ?? [], m.loaded ?? []);
        if (m.op !== undefined) {
          if (!from?.ctx) throw new Error('The solid modeller is not at hand here.');
          return from.ctx.occt<unknown>(m.op, m.args ?? {});
        }
        if (!from?.rhino) throw new Error('Rhino’s methods are not at hand here.');
        if (m.settled) return (await from.rhino.settled?.()) ?? [];
        const { name, args, line } = m.rhino as Call;
        return from.rhino.ask(name, args, line);
      };
      hold();
      const answer = ask().finally(release);
      if (m.still !== undefined) {
        const { still } = m;
        void answer.then(
          (v) => tellAnswer(still, JSON.stringify({ v: v ?? null }, plain)),
          (error: unknown) => tellAnswer(still, JSON.stringify({ e: messageOf(error) })),
        );
      } else
        answer.then(
          (v) => w.postMessage({ got: m.need, v }),
          (error: unknown) => w.postMessage({ got: m.need, e: messageOf(error) }),
        );
      return;
    }
    if (m.id === undefined) return;
    const asked = waiting.get(m.id);
    if (!asked) return;
    waiting.delete(m.id);
    if (asked.timer) clearTimeout(asked.timer);
    if (m.failed !== undefined) return asked.reject(new Error(m.failed));
    if (m.done) return asked.resolve(m.done as never);
    const answer = JSON.parse(m.out ?? '{}') as { a?: unknown; out?: string; error?: string };
    if (answer.error !== undefined) asked.reject(new Error(answer.error));
    else asked.resolve({ a: answer.a ?? null, out: answer.out ?? '' } as never);
  };
  w.onerror = (e) => stop(`Python could not start: ${e.message || 'its files are missing'}`);
  w.postMessage({ base: new URL('pyodide/', document.baseURI).href, place: answersFrom.place() });
  return w;
}
function send<X>(what: Record<string, unknown>, ctx: SolveContext | null, rhino: RhinoCalls | null = null, live = false): Promise<X> {
  return new Promise<X>((resolve, reject) => {
    try {
      worker ??= start();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const id = ++serial;
    waiting.set(id, { resolve: resolve as (v: never) => void, reject, timer: live ? null : patience(), live, ctx, rhino });
    worker.postMessage({ id, ...what });
  });
}

/** An import that failed, with how the package it wants can be had. */
async function explained(e: unknown): Promise<Error> {
  const error = e instanceof Error ? e : new Error(String(e));
  const module = /ModuleNotFoundError: No module named '(\w+)/.exec(error.message)?.[1];
  if (!module) return error;
  const name = (await packageOf(module)) ?? module.replace(/_/g, '-');
  return new Error(`${error.message}. If it is a package, "PythonPackages Install ${name}" fetches it once; after that it works without the internet.`);
}

/** Runs a Python component's code on its inputs. */
export const runPython = (code: string, inputs: Record<string, unknown>): Promise<{ a: unknown; out: string }> =>
  send<{ a: unknown; out: string }>({ code, inputs }, null).catch(async (e: unknown) => {
    throw await explained(e);
  });

/** A script that hears nothing of being stopped for this long, in milliseconds, is ended with its worker. */
const DEAF = 1500;
const STOPPED: PythonDone = { outs: [], out: '', said: [], halted: true };

/** Runs a script that works on the app's geometry (Rhino.Geometry and the rest), and through rhinoscriptsyntax on the model. */
export async function runPythonScript(job: PythonJob, ctx: SolveContext): Promise<PythonDone> {
  const model = ctx.model?.();
  const rhino = ctx.rhino ?? null;
  const script = {
    job,
    model: { tolerance: model?.tolerance ?? 0.001, angleTolerance: model?.angleTolerance ?? 1, units: model?.units ?? 'Millimeters' },
    now: ctx.now?.() ?? Date.now(),
    ...(rhino ? { seed: rhino.seed ?? 1 } : {}),
  };
  const running = send<PythonDone>({ script }, ctx, rhino, Boolean(job.live)).catch(async (e: unknown) => {
    throw await explained(e);
  });
  if (!job.live || !ctx.over) return running;
  // Esc is heard at the next call; a script that calls nothing is ended together with Python.
  let since = 0;
  let ended = false;
  const watch = setInterval(() => {
    if (!ctx.over?.() || held) {
      since = 0;
      return;
    }
    since ||= performance.now();
    if (performance.now() - since < DEAF) return;
    ended = true;
    stop('The script was stopped.');
  }, 250);
  try {
    return await running;
  } catch (e) {
    if (ended) return STOPPED;
    throw e;
  } finally {
    clearInterval(watch);
  }
}
