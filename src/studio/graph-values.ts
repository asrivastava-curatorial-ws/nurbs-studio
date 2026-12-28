/**
 * What the graph's values are to the rest of the app: how each looks in the viewports, what
 * object each becomes when baked, how the model's objects are read by the Geometry component,
 * and the worker that runs a script component's code.
 */

import { uid } from '../lib/kv-store';
import { add, scale, type Vec3 } from '../lib/nurbs/core';
import type { Value } from '../lib/nurbs/graph';
import { boxCorners, type SolveContext, solidOf } from '../lib/nurbs/graph';
import { boxEdgesOf, boxMeshOf } from '../lib/nurbs/graph-geo';
import { type Look, lookOf, type Material, type ModelObject, make } from '../lib/nurbs/model';
import type { AskModeller } from '../lib/nurbs/rhino-model';

/** Runs a script component's code in a worker of its own, cut off from the network. */
export function runScript(code: string, inputs: Record<string, unknown>): Promise<unknown> {
  const blocked = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'indexedDB', 'caches', 'BroadcastChannel', 'importScripts', 'Worker', 'SharedWorker'];
  const source = `for (const n of ${JSON.stringify(blocked)}) { try { delete self[n]; self[n] = undefined; } catch {} }
const run = (x, y, z) => { let a; ${code}
; return a; };
self.onmessage = (e) => { try { self.postMessage({ ok: true, a: JSON.parse(JSON.stringify(run(e.data.x, e.data.y, e.data.z) ?? null)) }); } catch (err) { self.postMessage({ ok: false, error: String(err && err.message || err) }); } };`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  return new Promise((resolve, reject) => {
    const w = new Worker(url, { name: 'nurbs-studio-script' });
    const done = () => {
      clearTimeout(timer);
      w.terminate();
      URL.revokeObjectURL(url);
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('The script ran for more than 5 seconds and was stopped.'));
    }, 5000);
    w.onmessage = (e: MessageEvent<{ ok: boolean; a?: unknown; error?: string }>) => {
      done();
      if (e.data.ok) resolve(e.data.a);
      else reject(new Error(e.data.error));
    };
    w.onerror = (e) => {
      done();
      reject(new Error(e.message || 'The script has a mistake.'));
    };
    w.postMessage(inputs);
  });
}

/** What colours, pictures and the rest of a value make of it, on the way in from what is wrapped round it. */
interface Dress {
  readonly colour?: string;
  readonly material?: Material;
  readonly user?: Readonly<Record<string, string>>;
}
const solidColour = (c: string | undefined): string | undefined => (c && /^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : undefined);
const boxCornersOf = (v: Value): readonly Vec3[] => (typeof v === 'object' && v.t === 'tbox' ? v.c : typeof v === 'object' && v.t === 'box' ? boxCorners(v) : []);

/** What a graph value looks like in the viewports; `size` is how large a plane is drawn. */
export function looksOfValue(v: Value, size = 5, dress: Dress = {}): Look[] {
  if (typeof v !== 'object') return [];
  const worn = (l: Look): Look => (dress.colour ? { ...l, colour: dress.colour } : l);
  switch (v.t) {
    case 'shown':
      return looksOfValue(v.v, size, { ...dress, ...(solidColour(v.colour ?? v.material?.colour) ? { colour: solidColour(v.colour ?? v.material?.colour) } : {}) });
    case 'group':
      return v.items.flatMap((x) => looksOfValue(x, size, dress));
    case 'line':
      return [worn({ lines: [[v.a, v.b]], mesh: null, points: [] })];
    case 'plane': {
      // A square with a cross through the origin: longer along x than along y.
      const at = (x: number, y: number): Vec3 => add(v.o, add(scale(v.x, x * size), scale(v.y, y * size)));
      return [
        worn({
          lines: [
            [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), at(-1, -1)],
            [v.o, at(1, 0)],
            [v.o, at(0, 0.6)],
          ],
          mesh: null,
          points: [v.o],
        }),
      ];
    }
    case 'box':
    case 'tbox': {
      const c = boxCornersOf(v);
      const m = boxMeshOf(c);
      return [worn({ ...lookOf(make('mesh', '', { mesh: { positions: [...m.positions], indices: [...m.indices] } })), lines: boxEdgesOf(c).map(([a, b]) => [a, b]) })];
    }
    default: {
      const o = plainObject(v, '');
      return o ? [worn(lookOf(o))] : [];
    }
  }
}

/** One object of the model for a value that is one; null for what is not (a box, a plane, a number). */
function plainObject(v: Value, layer: string): ModelObject | null {
  if (typeof v !== 'object') return null;
  switch (v.t) {
    case 'pt':
      return make('point', layer, { point: v.p });
    case 'crv':
      return make('curve', layer, { curve: v.c });
    case 'line':
      return make('curve', layer, { curve: { degree: 1, knots: [0, 0, 1, 1], points: [v.a, v.b], weights: [1, 1] } });
    case 'srf':
      return make('surface', layer, { surface: v.s });
    case 'brep':
      return make('brep', layer, { brep: v.b });
    case 'mesh':
      return make('mesh', layer, { mesh: { positions: v.m.positions, indices: v.m.indices, ...(v.faces ? { faces: v.faces } : {}), ...(v.colours ? { colours: v.colours } : {}) } });
    case 'subd':
      return make('subd', layer, { subd: { cage: v.cage, level: 2 } });
    case 'cloud':
      return make('cloud', layer, { cloud: { points: [...v.p] } });
    case 'note':
      return make('note', layer, { note: v.n });
    default:
      return null;
  }
}

/** The objects a value becomes in the model: a group's things grouped, colours and text kept with them, a box as a solid. */
export async function objectsOfValue(v: Value, layer: string, ask: AskModeller, dress: Dress = {}, group?: string): Promise<ModelObject[]> {
  if (typeof v !== 'object') return [];
  if (v.t === 'shown') {
    const colour = v.material ? undefined : solidColour(v.colour);
    return objectsOfValue(
      v.v,
      layer,
      ask,
      { ...dress, ...(colour ? { colour } : {}), ...(v.material ? { material: v.material } : {}), ...(v.user ? { user: { ...dress.user, ...v.user } } : {}) },
      group,
    );
  }
  if (v.t === 'group') {
    const name = group ?? v.name ?? uid();
    return (await Promise.all(v.items.map((x) => objectsOfValue(x, layer, ask, dress, name)))).flat();
  }
  let o: ModelObject | null;
  if (v.t === 'box' || v.t === 'tbox') {
    const solid = await solidOf(v, { occt: ask } as unknown as SolveContext);
    o = typeof solid === 'object' && solid.t === 'brep' ? make('brep', layer, { brep: solid.b }) : null;
  } else o = plainObject(v, layer);
  if (!o) return [];
  return [
    {
      ...o,
      ...(dress.colour ? { colour: dress.colour } : {}),
      ...(dress.material ? { material: dress.material } : {}),
      ...(dress.user ? { user: { ...o.user, ...dress.user } } : {}),
      ...(group ? { group } : {}),
    },
  ];
}
