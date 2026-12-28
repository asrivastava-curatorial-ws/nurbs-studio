/**
 * Working a graph out, for whoever asks: the graph's window, the command that plays a graph, and
 * the command line.  What components may ask for beyond their inputs is gathered here once: the
 * model and its objects, solids, scripts, pictures, model files, and data kept by name.
 */
import { valueOfObject } from '../lib/nurbs/gh-open';
import {
  CAME_FROM,
  type FileReach,
  type GraphNode,
  type ModelItem,
  type ModelView,
  type NodeData,
  orderOf,
  type PlacedGraph,
  type Solution,
  type SolveCache,
  type SolveContext,
  solveGraph,
  type Value,
} from '../lib/nurbs/graph';
import '../lib/nurbs/graph-more';
import { allPatterns } from '../lib/nurbs/hatch-patterns';
import { LINETYPES, type ModelObject } from '../lib/nurbs/model';
import { occt } from '../lib/nurbs/occt';
import { decodePng, fromBase64 } from '../lib/nurbs/png';
import { benchFor } from './bench';
import { readModelFile } from './files';
import { runScript } from './graph-values';
import { sheetSize } from './layout';
import { runPython, runPythonScript } from './python';
import type { Session } from './session';
import { angleTolerance, DISPLAY_MODES, type Doc } from './types';

/** The nodes of a graph as the solver takes them; one that has not changed stays the same thing, so that it is not worked out again. */
const plainOf = new WeakMap<NodeData, Map<string, NodeData>>();
export const nodesOf = (graph: PlacedGraph): GraphNode[] =>
  graph.nodes.map((n) => {
    if (n.data.type === n.type) return { id: n.id, data: n.data };
    const kept = plainOf.get(n.data) ?? new Map<string, NodeData>();
    plainOf.set(n.data, kept);
    const data = kept.get(n.type) ?? { ...n.data, type: n.type };
    kept.set(n.type, data);
    return { id: n.id, data };
  });

const itemOf = (o: ModelObject, colours: ReadonlyMap<string, string>): ModelItem => ({
  id: o.id,
  name: o.name,
  layer: o.layer,
  kind: o.kind,
  colour: o.colour ?? colours.get(o.layer) ?? '#000000',
  ...(o.material ? { material: o.material } : {}),
  hidden: Boolean(o.hidden),
  locked: Boolean(o.locked),
  user: o.user ?? {},
  ...(o.group ? { group: o.group } : {}),
  ...(o.instance ? { block: o.instance.block } : {}),
  value: valueOfObject(o),
});
/** The model as components that read from it see it. */
export function modelView(d: Doc): ModelView {
  const colours = new Map(d.layers.map((l) => [l.name, l.colour]));
  const render = (d.render ?? {}) as { background?: unknown };
  return {
    units: d.units,
    tolerance: d.tolerance,
    angleTolerance: angleTolerance(d),
    objects: d.objects.map((o) => itemOf(o, colours)),
    layers: d.layers.map((l) => ({
      name: l.name,
      colour: l.colour,
      hidden: Boolean(l.hidden),
      locked: Boolean(l.locked),
      linetype: l.linetype ?? 'Continuous',
      width: 0,
      ...(l.material ? { material: l.material } : {}),
    })),
    materials: d.materials ?? [],
    blocks: d.blocks.map((b) => ({ name: b.name, objects: b.objects.length, description: '' })),
    styles: (d.styles ?? []).map((s) => ({ name: s.name, height: s.height, font: s.font ?? '' })),
    views: Object.entries(d.named.views).map(([name, v]) => ({ name, position: v.position, target: v.target, parallel: v.parallel, lens: v.lens })),
    layouts: d.layouts.map((l) => {
      const [width, height] = sheetSize(l);
      return { name: l.name, width, height, details: l.details.length };
    }),
    linetypes: Object.keys(LINETYPES),
    hatches: allPatterns().map((p) => p.name),
    displayModes: DISPLAY_MODES.map(([, name]) => name),
    lights: d.objects.flatMap((o) =>
      o.light ? [{ name: o.name, kind: o.light.type, at: o.light.position, to: o.light.target ?? o.light.position, colour: o.light.colour, power: o.light.power, on: !o.hidden }] : [],
    ),
    // What stands behind a render is one colour, chosen in the render settings.
    environments: [typeof render.background === 'string' ? render.background : '#e9edf2'],
    environment: typeof render.background === 'string' ? render.background : '#e9edf2',
    ...(d.place ? { place: { latitude: d.place.latitude, longitude: d.place.longitude, north: d.place.north } } : {}),
    user: d.user ?? {},
  };
}

/** Data kept by name: in the browser's own store, and beside it in memory for when there is none. */
const memory = new Map<string, string>();
const PLACE = 'nurbs-studio:kept:';
const store = {
  get: (name: string): string | null => {
    try {
      return globalThis.localStorage?.getItem(PLACE + name) ?? memory.get(name) ?? null;
    } catch {
      return memory.get(name) ?? null;
    }
  },
  set: (name: string, text: string): void => {
    memory.set(name, text);
    try {
      globalThis.localStorage?.setItem(PLACE + name, text);
    } catch {
      // Too large for the store, or no store: it is kept until the app closes.
    }
  },
};

/** A picture kept as a data: address, as its points. */
async function picture(source: string): Promise<{ width: number; height: number; rgba: Uint8Array | Uint8ClampedArray }> {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(source);
  if (!m) throw new Error('The picture is not kept in the graph.');
  const bytes = m[2] ? fromBase64(m[3] as string) : new TextEncoder().encode(decodeURIComponent(m[3] as string));
  if (m[1] === 'image/png') {
    try {
      return decodePng(bytes);
    } catch {
      // A kind of PNG the app's own reader does not know: the browser may.
    }
  }
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') throw new Error('Without a window only PNG pictures can be read.');
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: m[1] as string }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('The picture could not be drawn.');
  g.drawImage(bitmap, 0, 0);
  return { width: bitmap.width, height: bitmap.height, rgba: g.getImageData(0, 0, bitmap.width, bitmap.height).data };
}

const kept = new WeakMap<Session, Map<string, unknown>>();
/** What the components of a session's graph remember from one solution to the next. */
export function stateOf(session: Session): Map<string, unknown> {
  let m = kept.get(session);
  if (!m) {
    m = new Map();
    kept.set(session, m);
  }
  return m;
}

export interface RunOptions {
  /** The model the graph belongs to. */
  readonly doc: () => Doc;
  readonly state?: Map<string, unknown>;
  readonly cache?: SolveCache;
  readonly again?: (milliseconds: number) => void;
  readonly over?: () => boolean;
  readonly given?: ReadonlyMap<string, readonly Value[]>;
  /** Files that its scripts and plugins may use. */
  readonly files?: FileReach;
}
/** Everything a graph's components may ask for. */
export function graphContext(o: RunOptions): SolveContext {
  // Workers run the scripts in JavaScript and Python; where there are none (tests in Node), scripts say so.
  const noWorkers = typeof Worker === 'undefined';
  let byId: { from: readonly ModelObject[]; map: Map<string, ModelObject> } | null = null;
  let view: { from: Doc; view: ModelView } | null = null;
  return {
    lookup: (id) => {
      const { objects } = o.doc();
      if (byId?.from !== objects) byId = { from: objects, map: new Map(objects.map((x) => [x.id, x])) };
      const found = byId.map.get(id);
      const v = found ? valueOfObject(found) : null;
      if (v && typeof v === 'object') CAME_FROM.set(v, id);
      return v;
    },
    occt: (op, args) => occt(op, args),
    script: noWorkers ? async () => Promise.reject(new Error('Script components need the window to run.')) : runScript,
    ...(noWorkers ? {} : { python: runPython, pythonScript: runPythonScript }),
    bench: () => benchFor(o.doc),
    now: () => {
      // The clock on the wall, as the day and the time here.
      const now = new Date();
      return now.getTime() - now.getTimezoneOffset() * 60000;
    },
    model: () => {
      const d = o.doc();
      if (view?.from !== d) view = { from: d, view: modelView(d) };
      return view.view;
    },
    store,
    picture,
    read: async (name, data) => {
      const read = await readModelFile(new File([fromBase64(data) as BlobPart], name), () => undefined, o.doc().units);
      return read.objects.flatMap((x) => {
        const value = valueOfObject(x);
        return value ? [{ value, name: x.name, layer: x.layer }] : [];
      });
    },
    ...(o.state ? { state: o.state } : {}),
    ...(o.cache ? { cache: o.cache } : {}),
    ...(o.again ? { again: o.again } : {}),
    ...(o.over ? { over: o.over } : {}),
    ...(o.given ? { given: o.given } : {}),
    ...(o.files ? { files: o.files } : {}),
  };
}

export async function runGraph(graph: PlacedGraph, o: RunOptions): Promise<Solution> {
  const nodes = nodesOf(graph);
  return solveGraph(nodes, graph.edges, graphContext(o), orderOf(nodes, graph.edges));
}
