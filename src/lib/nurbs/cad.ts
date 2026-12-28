/**
 * Asks for files of other CAD programs to be read or written: a worker of its own (cad.worker.ts),
 * started when first needed and stopped once it has been quiet for a while, since the reader is large.
 */

/** A file as the text of a STEP file, and what there is to say about it. */
export interface CadStep {
  readonly step: string;
  readonly notes: readonly string[];
}

let worker: Worker | null = null;
let next = 1;
let quiet: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function start(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./cad.worker.ts', import.meta.url), { type: 'module', name: 'nurbs-studio-cad' });
  w.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
    const job = waiting.get(event.data.id);
    if (!job) return;
    waiting.delete(event.data.id);
    if (event.data.ok) job.resolve(event.data.result);
    else job.reject(new Error(event.data.error ?? 'The file could not be read.'));
    if (!waiting.size) quiet = setTimeout(stopCad, 60_000);
  };
  w.onerror = (event) => {
    for (const job of waiting.values()) job.reject(new Error(`The reader stopped: ${event.message || 'it could not be loaded'}.`));
    waiting.clear();
    worker = null;
  };
  worker = w;
  return w;
}

let direct: ((op: string, args: Record<string, unknown>) => unknown) | null = null;

/** Runs the operations in this thread instead of the worker (tests in Node). */
export function useDirectCad(run: ((op: string, args: Record<string, unknown>) => unknown) | null): void {
  direct = run;
}

export function cad<T>(op: string, args: Record<string, unknown> = {}, transfer: Transferable[] = []): Promise<T> {
  if (direct) {
    const run = direct;
    return Promise.resolve().then(() => run(op, args) as T);
  }
  clearTimeout(quiet);
  const w = start();
  const id = next++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ id, op, args }, transfer);
  });
}

export function stopCad(): void {
  if (waiting.size) return;
  worker?.terminate();
  worker = null;
}
