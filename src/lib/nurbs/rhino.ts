/** Talks to the rhino3dm worker (rhino.worker.ts) for .3dm files. */
import type { decodeWith, RhinoBlob, RhinoFile, Written } from './rhino-io';

export type { RhinoBlob, RhinoFile, RhinoItem, RhinoLayer } from './rhino-io';

let worker: Worker | null = null;
let next = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

type Op = 'read' | 'write' | 'decode';
let direct: ((op: Op, args: Record<string, unknown>) => unknown) | null = null;
/** Runs rhino3dm in this thread instead of the worker (tests in Node, where it is loaded beforehand). */
export function useDirectRhino(run: typeof direct): void {
  direct = run;
}

function call<T>(op: Op, args: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  if (direct) {
    const run = direct;
    return Promise.resolve().then(() => run(op, args) as T);
  }
  if (!worker) {
    const w = new Worker(new URL('./rhino.worker.ts', import.meta.url), { type: 'module', name: 'nurbs-studio-rhino3dm' });
    w.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const job = waiting.get(event.data.id);
      if (!job) return;
      waiting.delete(event.data.id);
      if (event.data.ok) job.resolve(event.data.result);
      else job.reject(new Error(event.data.error ?? 'rhino3dm failed.'));
    };
    w.onerror = (event) => {
      for (const job of waiting.values()) job.reject(new Error(`rhino3dm stopped: ${event.message || 'it could not be loaded'}.`));
      waiting.clear();
      worker = null;
    };
    worker = w;
  }
  const id = next++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    (worker as Worker).postMessage({ id, op, args }, transfer);
  });
}

export const read3dm = (bytes: ArrayBuffer): Promise<RhinoFile> => call('read', { bytes }, [bytes]);
export const write3dm = (file: RhinoFile): Promise<Written> => call('write', { file });
/** Geometry kept inside a Grasshopper definition, piece by piece; null for a piece that is of no kind known here. */
export const decode3dm = (blobs: readonly RhinoBlob[]): Promise<ReturnType<typeof decodeWith>> => call('decode', { blobs });
