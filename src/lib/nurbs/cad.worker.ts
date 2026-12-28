/// <reference lib="webworker" />
/** The readers of other CAD programs' files, in a worker of their own (the work is in cad-ops.ts). */
import cadmpegUrl from 'cadmpeg.wasm/cadmpeg.wasm?url';
import { CAD_OPERATIONS, useCadmpeg } from './cad-ops';

type Request = { id: number; op: string; args: Record<string, unknown> };

useCadmpeg(async () => {
  const answer = await fetch(cadmpegUrl);
  if (!answer.ok) throw new Error('The reader for this kind of file could not be loaded.');
  // Compiled while it comes in, where the file is served as what it is.
  if (/application\/wasm/.test(answer.headers.get('content-type') ?? '')) return WebAssembly.compileStreaming(answer);
  return WebAssembly.compile(await answer.arrayBuffer());
});

self.onmessage = async (event: MessageEvent<Request>) => {
  const { id, op, args } = event.data;
  try {
    const work = CAD_OPERATIONS[op];
    if (!work) throw new Error(`There is no reader called "${op}".`);
    const result = await work(args ?? {});
    const transfer = result instanceof Uint8Array ? [result.buffer as ArrayBuffer] : [];
    (self as unknown as Worker).postMessage({ id, ok: true, result }, transfer);
  } catch (error) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
