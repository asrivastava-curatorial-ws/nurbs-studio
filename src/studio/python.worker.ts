/**
 * Python in a worker of its own: CPython (Pyodide), fitted out with the app's geometry, so that
 * scripts work on it directly.  Solids are asked of OpenCascade in the window's own worker, and
 * a script goes on from its beginning with the answer at hand (see lib/nurbs/py/host.ts).
 *
 * Packages (numpy, and what the person has added) are asked of the window when a script
 * imports them: Python itself has no way to the network, nor to the folder they are kept in.
 *
 * What a script asks of Rhino (rhinoscriptsyntax) is done by the window.  Where the desktop
 * shell is about, the script stands still until the window has answered (src-tauri/src/answers.rs);
 * in a browser it goes on from its beginning, as for solids.
 */
import '../lib/nurbs/graph-more';
import type { RhinoCalls, SolveContext } from '../lib/nurbs/graph';
import { useDirectOcct } from '../lib/nurbs/occt';
import { bringer, type Wheel } from '../lib/nurbs/py/bring';
import { HALT } from '../lib/nurbs/py/calls';
import { outfit, type Pyodide, type PythonDone, type PythonJob } from '../lib/nurbs/py/host';
import { PY_MODULES } from '../lib/nurbs/py/modules';
import { reckoner } from './pyreckon';
import { PYTHON_SETUP } from './python-setup';

const scope = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(m: unknown): void } & Record<string, unknown>;
const BLOCKED = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'indexedDB', 'caches', 'BroadcastChannel', 'importScripts', 'Worker', 'SharedWorker'];
const Request = globalThis.XMLHttpRequest;

/** Questions sent to the window, by number. */
const asked = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let serial = 0;
/** The run whose turn it is: the window looks up by it what the run was given. */
let run = 0;
const ask = (what: Record<string, unknown>): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const need = ++serial;
    asked.set(need, { resolve, reject });
    scope.postMessage({ need, run, ...what });
  });
useDirectOcct((op, args) => ask({ op, args }));

/** Whether WebAssembly can be held up for a promise here: Python then waits where it stands, and nothing is played over again. */
const HOLDS = typeof (WebAssembly as { Suspending?: unknown }).Suspending === 'function';
/** Where the window's answers are fetched while the script stands still; empty where there is no such place. */
let place = '';
/** No other worker, before or after this one, asks under the same names. */
const mine = Math.random().toString(36).slice(2);
class Unanswered extends Error {
  constructor() {
    super('The window does not answer.');
  }
}
/** Asks the window, and stands still until it has answered. */
function still(name: string, args: readonly unknown[], line: number): unknown {
  const key = `${mine}-${++serial}`;
  scope.postMessage({ still: key, run, rhino: { name, args, line } });
  for (let failures = 0; ; ) {
    const from = performance.now();
    const x = new Request();
    x.open('GET', place + key, false);
    try {
      x.send();
    } catch {
      // Given up by the web view while the window was still at it (a person thinking, a long command): it is asked for again.
      if (performance.now() - from < 1000 && ++failures > 5) throw new Unanswered();
      continue;
    }
    if (x.status === 410) return HALT;
    if (x.status !== 200) throw new Unanswered();
    const got = JSON.parse(x.responseText) as { v?: unknown; e?: string };
    if (got.e !== undefined) throw new Error(got.e);
    return got.v;
  }
}

interface Ready {
  /** Unpacks the packages a script imports, those the app has and Python not yet. */
  readonly bring: (code: string) => Promise<void>;
  readonly plain: (code: string, inputs: string) => string;
  readonly script: (job: PythonJob, ctx: SolveContext) => Promise<PythonDone>;
}
let ready: Promise<Ready> | null = null;
async function start(base: string): Promise<Ready> {
  const { loadPyodide } = (await import(/* @vite-ignore */ `${base}pyodide.mjs`)) as { loadPyodide: (o: object) => Promise<Pyodide> };
  const py = await loadPyodide({ indexURL: base, fullStdLib: false });
  // Python has what it needs: the ways out to the network are taken away.
  for (const n of BLOCKED) {
    try {
      delete scope[n];
      scope[n] = undefined;
    } catch {
      // Some may be fixed; they are of no use without the others.
    }
  }
  py.runPython(PYTHON_SETUP);
  const script = outfit(py, PY_MODULES);
  // Whether standing still works in this web view is tried once: any answer will do.
  if (place)
    try {
      still('$here', [], 0);
    } catch (e) {
      if (e instanceof Unanswered) place = '';
    }
  const bring = bringer(py, (packages, names, loaded) => ask({ packages, names, loaded }) as Promise<Wheel[]>);
  return { bring, plain: py.globals.get('_studio_run') as Ready['plain'], script };
}

/** What the window tells of the model a script works beside. */
export interface ScriptModel {
  readonly tolerance: number;
  readonly angleTolerance: number;
  readonly units: string;
}
export interface ScriptAsk {
  readonly job: PythonJob;
  readonly model: ScriptModel;
  readonly now: number;
  /** Where chance starts from; left out when the window does no methods of Rhino's for this run. */
  readonly seed?: number;
}
const rhinoOf = (seed: number, model: ScriptModel): RhinoCalls => ({
  seed,
  reckon: reckoner(model.tolerance),
  ...(HOLDS ? { holds: true } : place ? { now: still } : {}),
  ask: (name, args, line) => ask({ rhino: { name, args, line } }),
  post: (name, args, line) => scope.postMessage({ run, post: { name, args, line } }),
  settled: () => ask({ settled: true }) as Promise<readonly (readonly [string, string])[]>,
});

/** One after another: a script that waits for a solid is not to be overtaken. */
let queue: Promise<unknown> = Promise.resolve();
scope.onmessage = (e: MessageEvent<{ base?: string; place?: string; id?: number; code?: string; inputs?: Record<string, unknown>; script?: ScriptAsk; got?: number; v?: unknown; e?: string }>) => {
  const m = e.data;
  if (m.base !== undefined) {
    place = m.place ?? '';
    ready = start(m.base);
    ready.then(
      () => scope.postMessage({ ready: true }),
      (error: unknown) => scope.postMessage({ ready: false, error: String((error as Error)?.message ?? error) }),
    );
    return;
  }
  if (m.got !== undefined) {
    const a = asked.get(m.got);
    asked.delete(m.got);
    if (m.e !== undefined) a?.reject(new Error(m.e));
    else a?.resolve(m.v);
    return;
  }
  const { id } = m;
  queue = queue.then(async () => {
    try {
      const r = await (ready as Promise<Ready>);
      run = id ?? 0;
      await r.bring(m.script ? m.script.job.code : (m.code ?? ''));
      if (m.script) {
        const { job, model, now, seed } = m.script;
        const ctx: SolveContext = {
          lookup: () => null,
          occt: <T>(op: string, args: Record<string, unknown>) => ask({ op, args }) as Promise<T>,
          script: async () => {
            throw new Error('JavaScript components cannot be called from Python.');
          },
          now: () => now,
          model: () => model as ReturnType<NonNullable<SolveContext['model']>>,
          ...(seed !== undefined ? { rhino: rhinoOf(seed, model) } : {}),
        };
        scope.postMessage({ id, done: await r.script(job, ctx) });
      } else scope.postMessage({ id, out: r.plain(m.code ?? '', JSON.stringify(m.inputs ?? {})) });
    } catch (error) {
      scope.postMessage({ id, failed: String((error as Error)?.message ?? error) });
    }
  });
};
