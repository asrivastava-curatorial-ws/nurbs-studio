/** Data of the graph as text, and back: what Data Output keeps for Data Input, and what a cache holds between sessions. */
import type { Tree, Value } from './graph';
import { fromBase64, toBase64 } from './png';

const ARRAYS = { f32: Float32Array, f64: Float64Array, u32: Uint32Array, i32: Int32Array, u16: Uint16Array, u8: Uint8Array } as const;
type ArrayName = keyof typeof ARRAYS;

const pack = (x: unknown): unknown => {
  if (typeof x === 'number') return Number.isFinite(x) ? x : { $: 'n', d: String(x) };
  if (x === null || typeof x !== 'object') return x;
  if (ArrayBuffer.isView(x)) {
    const name = (Object.keys(ARRAYS) as ArrayName[]).find((k) => x instanceof ARRAYS[k]);
    if (name) return { $: name, d: toBase64(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)) };
  }
  if (Array.isArray(x)) return x.map(pack);
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, pack(v)]));
};
const unpack = (x: unknown): unknown => {
  if (x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map(unpack);
  const o = x as { $?: unknown; d?: unknown };
  if (typeof o.$ === 'string' && typeof o.d === 'string') {
    if (o.$ === 'n') return Number(o.d);
    const kind = ARRAYS[o.$ as ArrayName];
    if (kind) return new kind(fromBase64(o.d).slice().buffer);
  }
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, unpack(v)]));
};

export const treeToText = (t: Tree): string => JSON.stringify({ nurbsStudioData: 1, tree: pack(t) });

/** A tree from the text it was kept as; text that is not one is refused. */
export function treeFromText(text: string): Tree {
  let read: { nurbsStudioData?: unknown; tree?: unknown };
  try {
    read = JSON.parse(text) as typeof read;
  } catch {
    throw new Error('What is kept there is not data of a graph.');
  }
  const tree = unpack(read?.tree) as { path?: unknown; items?: unknown }[];
  if (read?.nurbsStudioData !== 1 || !Array.isArray(tree) || !tree.every((b) => Array.isArray(b?.path) && Array.isArray(b?.items))) throw new Error('What is kept there is not data of a graph.');
  return tree.map((b) => ({ path: (b.path as unknown[]).map(Number), items: b.items as Value[] }));
}
