/**
 * A NURBS Studio session for tests: OpenCascade loaded in Node and run directly, no window.
 * Commands are driven by typed lines, as macros are.
 */
import { readFile } from 'node:fs/promises';
import { setOC } from 'replicad';
import opencascade from 'replicad-opencascadejs';
import { useDirectCad } from '../../src/lib/nurbs/cad';
import { CAD_OPERATIONS, useCadmpeg } from '../../src/lib/nurbs/cad-ops';
import { useFontBytes } from '../../src/lib/nurbs/font';
import type { SolveContext } from '../../src/lib/nurbs/graph';
import type { ModelObject } from '../../src/lib/nurbs/model';
import { occt, useDirectOcct } from '../../src/lib/nurbs/occt';
import { operationOf } from '../../src/lib/nurbs/occt-table';
import type { Pyodide, PythonDone, PythonJob } from '../../src/lib/nurbs/py/host';
import { useDirectRhino } from '../../src/lib/nurbs/rhino';
import { decodeWith, type RhinoBlob, type RhinoFile, read3dmWith, write3dmWith } from '../../src/lib/nurbs/rhino-io';
import { COMMAND_BY_NAME, findCommands } from '../../src/studio/commands';
import { headlessHost, Session } from '../../src/studio/session';

let loaded: Promise<void> | null = null;

/** Loads OpenCascade once for the test file. */
export function loadOcct(): Promise<void> {
  loaded ??= (async () => {
    useFontBytes(async () => {
      const b = await readFile(new URL('../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff', import.meta.url));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    });
    const oc = await (opencascade as unknown as () => Promise<unknown>)();
    setOC(oc as Parameters<typeof setOC>[0]);
    useDirectOcct((op, args) => {
      const fn = operationOf(op);
      if (!fn) throw new Error(`OpenCascade has no "${op}".`);
      return fn(args);
    });
  })();
  return loaded;
}

/** Has files of other CAD programs read here, with cadmpeg's program from the disk. */
export function loadCad(): void {
  useCadmpeg(async () => WebAssembly.compile(await readFile(new URL('../../node_modules/cadmpeg.wasm/cadmpeg.wasm', import.meta.url))));
  useDirectCad((op, args) => {
    const work = CAD_OPERATIONS[op];
    if (!work) throw new Error(`There is no reader called "${op}".`);
    return work(args);
  });
}

let rhino: Promise<unknown> | null = null;
/** Loads rhino3dm once for the test file and has .3dm files read and written with it here; gives rhino3dm itself. */
// biome-ignore lint/suspicious/noExplicitAny: rhino3dm's own types are far larger than what is used of them here.
export function loadRhino(): Promise<any> {
  rhino ??= (async () => {
    const [{ default: rhino3dm }, wasm] = await Promise.all([import('rhino3dm'), readFile(new URL('../../node_modules/rhino3dm/rhino3dm.wasm', import.meta.url))]);
    // biome-ignore lint/suspicious/noExplicitAny: as above.
    const r = await (rhino3dm as any)({ wasmBinary: wasm });
    useDirectRhino((op, args) => (op === 'read' ? read3dmWith(r, args.bytes as ArrayBuffer) : op === 'decode' ? decodeWith(r, args.blobs as RhinoBlob[]) : write3dmWith(r, args.file as RhinoFile)));
    return r;
  })();
  return rhino;
}

export interface Desk {
  readonly session: Session;
  readonly host: ReturnType<typeof headlessHost>;
  /** Runs lines as typed, one after another, and waits for History; throws when a command fails. */
  type(...lines: string[]): Promise<void>;
  /** The objects in the model, optionally of one kind. */
  objects(kind?: ModelObject['kind']): ModelObject[];
  last(): ModelObject;
}

export function desk(): Desk {
  const host = headlessHost();
  const session = new Session(COMMAND_BY_NAME, host, (op, args) => occt(op, args), findCommands);
  return {
    session,
    host,
    async type(...lines) {
      for (const line of lines) {
        let finished = false;
        const done = session.runLine(line).then(() => {
          finished = true;
        });
        // A command left waiting for an answer nobody will give is stopped and reported.
        let idle = 0;
        while (!finished) {
          await new Promise((r) => setTimeout(r, 0));
          idle = session.ask && session.queue.length === 0 && !session.busy ? idle + 1 : 0;
          if (idle > 3) {
            const waiting = session.ask?.prompt ?? '';
            session.cancel();
            await done;
            throw new Error(`"${line}" still waits for: ${waiting}`);
          }
        }
        await session.settled();
        if (session.lastError) throw new Error(`"${line}" failed: ${session.lastError}`);
      }
    },
    objects: (kind) => session.doc.objects.filter((o) => !kind || o.kind === kind),
    last: () => session.doc.objects[session.doc.objects.length - 1] as ModelObject,
  };
}

/** Python for tests: the real one (Pyodide), loaded once and set up as the app sets it up. */
let python: Promise<(code: string, inputs: Record<string, unknown>) => Promise<{ a: unknown; out: string }>> | null = null;
type RunScript = (job: PythonJob, ctx: SolveContext) => Promise<PythonDone>;
let interpreter: Promise<{ readonly py: Pyodide; readonly run: RunScript }> | null = null;
/** Python with the app's geometry in it, as the worker of the window has it, and Python itself. */
export function nodeInterpreter(): Promise<{ readonly py: Pyodide; readonly run: RunScript }> {
  interpreter ??= (async () => {
    const [{ loadPyodide }, { outfit }, { PY_MODULES }] = await Promise.all([import('pyodide'), import('../../src/lib/nurbs/py/host'), import('../../src/lib/nurbs/py/modules')]);
    const py = (await loadPyodide({ fullStdLib: false })) as unknown as Pyodide;
    return { py, run: outfit(py, PY_MODULES) };
  })();
  return interpreter;
}
/** What it asks of Rhino it asks through what the context has for it. */
export const nodeScripts = (): Promise<RunScript> => nodeInterpreter().then((i) => i.run);
export function nodePython(): Promise<(code: string, inputs: Record<string, unknown>) => Promise<{ a: unknown; out: string }>> {
  python ??= (async () => {
    const [{ loadPyodide }, { PYTHON_SETUP }] = await Promise.all([import('pyodide'), import('../../src/studio/python-setup')]);
    const py = await loadPyodide({ fullStdLib: false });
    py.runPython(PYTHON_SETUP);
    const run = py.globals.get('_studio_run') as (code: string, inputs: string) => string;
    return async (code: string, inputs: Record<string, unknown>) => {
      const answer = JSON.parse(run(code, JSON.stringify(inputs))) as { a?: unknown; out?: string; error?: string };
      if (answer.error !== undefined) throw new Error(answer.error);
      return { a: answer.a ?? null, out: answer.out ?? '' };
    };
  })();
  return python;
}
