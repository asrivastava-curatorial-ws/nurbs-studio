/** The graph beside the viewports: a palette of components, the canvas, and what is chosen on it. Works itself out as it changes, and shows what it makes in the viewports. */
import { Fragment } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { uid } from '../lib/kv-store';
import type { EvolveState } from '../lib/nurbs/evolve';
import {
  allComponents,
  type Category,
  type ClusterData,
  type ComponentDef,
  defOf,
  explodeCluster,
  geometryOf,
  makeCluster,
  type NodeData,
  type PlacedGraph,
  type PortMods,
  putAway,
  type Setting,
  type Tree,
  type Value,
} from '../lib/nurbs/graph';
import { evolveGraph, withGenes } from '../lib/nurbs/graph-evolve';
import { widthOf } from '../lib/nurbs/graph-layout';
import { OTHER_NAMES, PYTHON_STARTER } from '../lib/nurbs/graph-more';
import { KANGAROO_NAMES } from '../lib/nurbs/graph-physics';
import { upgradeCluster } from '../lib/nurbs/graph-upgrade';
import type { Look, ModelObject } from '../lib/nurbs/model';
import { boundsOfLooks, lookOf } from '../lib/nurbs/model';
import type { MenuItem } from '../lib/nurbs/net/il/hollow';
import { occt } from '../lib/nurbs/occt';
import { pickFile, readTextFile, saveFile } from '../platform';
import { type GEdge, type GGroup, type GNode, type GraphDoc, NodeEditor, type NodeLook, type Side, without } from '../ui/nodes';
import { canvasGraph, openGrasshopper } from './files';
import { resultsOf } from './graph-play';
import { graphContext, stateOf } from './graph-run';
import { useSolution } from './graph-solve';
import { looksOfValue, objectsOfValue } from './graph-values';
import { Figure, Finder, inWords, NodeBody, numbersIn, SettingField } from './graph-widgets';
import { netDrawn, netKept, netLook, netMenu, netPrinted } from './net-plugins';
import { reachOf, type WrittenFile } from './reach';
import type { Session } from './session';

export type GraphLooks = readonly Look[];
type Canvas = GraphDoc<NodeData>;

export const CATEGORIES: readonly Category[] = ['Params', 'Maths', 'Sets', 'Vector', 'Curve', 'Surface', 'Solid', 'Mesh', 'Intersect', 'Transform', 'Display', 'Physics', 'Script', 'Plugins'];
export const CATEGORY_COLOURS: Readonly<Record<Category, string>> = {
  Params: '#8b949e',
  Maths: '#58a6ff',
  Sets: '#39c5cf',
  Vector: '#3fb950',
  Curve: '#d29922',
  Surface: '#a371f7',
  Solid: '#f778ba',
  Transform: '#7ee787',
  Mesh: '#e3b341',
  Intersect: '#ff7b72',
  Display: '#bc8cff',
  Physics: '#56d4dd',
  Script: '#6e7681',
  Plugins: '#f0883e',
};
const GROUP_COLOURS = ['#58a6ff', '#3fb950', '#d29922', '#f778ba', '#a371f7', '#8b949e'];

/** A component as it is when it is put on the canvas. */
export function freshData(type: string, text = ''): NodeData {
  const range = /^\s*(-?[\d.]+)\s*(?:<|\.\.)\s*(-?[\d.]+)\s*(?:<|\.\.)\s*(-?[\d.]+)\s*$/.exec(text);
  if (type === 'slider' && range) {
    const [min, value, max] = range.slice(1).map(Number) as [number, number, number];
    const places = Math.max(...range.slice(1).map((t) => (t.split('.')[1] ?? '').length));
    return { type, min, value, max, step: places ? 10 ** -places : 1 };
  }
  if (type === 'slider' && /^\s*-?[\d.]+\s*$/.test(text)) {
    const v = Number(text);
    const places = (text.trim().split('.')[1] ?? '').length;
    const reach = 10 ** Math.max(1, Math.ceil(Math.log10(Math.abs(v) + 1e-9)));
    return { type, min: v < 0 ? -reach : 0, value: v, max: reach, step: places ? 10 ** -places : 1 };
  }
  if (type === 'panel' && /^\s*("|\/\/)/.test(text))
    return {
      type,
      text: text
        .trim()
        .replace(/^("|\/\/)/, '')
        .replace(/"$/, ''),
    };
  return {
    type,
    ...(type === 'slider' ? { value: 1, min: 0, max: 10, step: 0.1 } : {}),
    ...(type === 'panel' ? { text: '' } : {}),
    ...(type === 'expr' ? { text: 'x*y+z' } : {}),
    ...(type === 'script' ? { code: '// x, y and z are lists; put the result in a.\na = x.map((v) => v * 2);' } : {}),
    ...(type === 'valuelist' ? { choices: 'One\nTwo\nThree', value: 0 } : {}),
    ...(type === 'python' ? { code: PYTHON_STARTER } : {}),
  };
}

/** Components whose names (here or in Grasshopper) or help hold what was typed, the closest names first. */
let index: { count: number; list: { def: ComponentDef; names: string[]; help: string }[] } | null = null;
export function findComponents(text: string): readonly ComponentDef[] {
  const all = allComponents();
  if (!index || index.count !== all.length) {
    const kangaroo = new Map<string, string[]>();
    for (const [name, id] of Object.entries(KANGAROO_NAMES)) kangaroo.set(id, [...(kangaroo.get(id) ?? []), name]);
    index = {
      count: all.length,
      list: all.map((def) => ({ def, names: [def.name, ...(OTHER_NAMES[def.id] ?? []), ...(kangaroo.get(def.id) ?? [])].map((n) => n.toLowerCase()), help: def.help.toLowerCase() })),
    };
  }
  const t = text.trim().toLowerCase();
  if (!t) return [];
  if (/^-?[\d.]+(\s*(<|\.\.)\s*-?[\d.]+){0,2}$/.test(t)) return all.filter((c) => c.id === 'slider');
  if (/^("|\/\/)/.test(t)) return all.filter((c) => c.id === 'panel');
  const words = t.split(/\s+/);
  const rank = (e: { names: string[]; help: string }): number => {
    let best = Number.POSITIVE_INFINITY;
    for (const n of e.names) {
      if (n === t) best = Math.min(best, 0);
      else if (n.startsWith(t)) best = Math.min(best, 1 + n.length / 100);
      else if (words.every((w) => n.split(/[\s(|]+/).some((x) => x.startsWith(w)))) best = Math.min(best, 2 + n.length / 100);
      else if (n.includes(t)) best = Math.min(best, 3 + n.length / 100);
    }
    return best < 4 ? best : words.every((w) => e.help.includes(w)) ? 5 : Number.POSITIVE_INFINITY;
  };
  return index.list
    .map((e) => ({ def: e.def, r: rank(e) }))
    .filter((e) => e.r < Number.POSITIVE_INFINITY)
    .sort((a, b) => a.r - b.r || a.def.name.localeCompare(b.def.name))
    .map((e) => e.def);
}

const SWITCHES: readonly { readonly key: keyof PortMods; readonly label: string; readonly sign: string; readonly tip: string; readonly kinds?: RegExp; readonly side?: Side }[] = [
  { key: 'flatten', label: 'Flatten', sign: '\u2193', tip: 'All branches into one list' },
  { key: 'graft', label: 'Graft', sign: '\u2191', tip: 'Each item onto a branch of its own' },
  { key: 'simplify', label: 'Simplify', sign: '\u2261', tip: 'Leaves out of the paths what all of them share' },
  { key: 'reverse', label: 'Reverse', sign: '\u2190', tip: 'Every list back to front' },
  { key: 'degrees', label: 'Degrees', sign: '\u00b0', tip: 'Numbers come in degrees and are taken as radians', kinds: /number/, side: 'in' },
  { key: 'invert', label: 'Invert', sign: '!', tip: 'True for false and false for true', kinds: /boolean/, side: 'in' },
  { key: 'unitize', label: 'Unitize', sign: '1', tip: 'Vectors made one long', kinds: /vector/, side: 'in' },
  { key: 'reparameterize', label: 'Reparameterize', sign: '01', tip: 'Curves and surfaces run from 0 to 1', kinds: /curve|surface/, side: 'in' },
  { key: 'principal', label: 'Principal', sign: '\u2605', tip: 'Its branches decide where results go', side: 'in' },
];

export function GraphPane({ session, onLooks }: { session: Session; onLooks: (looks: GraphLooks) => void }) {
  const doc = session.doc;
  const whole = doc.graph as Canvas;
  const [selected, setSelected] = useState('');
  const [palette, setPalette] = useState<Category>('Params');
  const [search, setSearch] = useState('');
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  /** The clusters gone into, from the outermost: the canvas shows the inside of the last. */
  const [inside, setInside] = useState<readonly string[]>([]);
  const [finder, setFinder] = useState<{ x: number; y: number; sx: number; sy: number } | null>(null);
  const [port, setPort] = useState<{ node: string; side: Side; port: string; x: number; y: number } | null>(null);
  const [searching, setSearching] = useState<{ id: string; state: EvolveState } | null>(null);
  const stopSearch = useRef(false);
  /** What had been said before the graph was opened is not said again here. */
  const [heard] = useState(() => session.said);
  const { solution, of, busy, cache, press, forget } = useSolution(session, whole);

  /* ------------------------------------------------- the graph that is shown -- */

  const graph = useMemo<Canvas>(() => {
    let at: Canvas = whole;
    for (const id of inside) {
      const c = at.nodes.find((n) => n.id === id)?.data.cluster;
      if (!c) return whole;
      at = canvasGraph(c);
    }
    return at;
  }, [whole, inside]);
  const deep = graph !== whole;
  const place = deep ? `${inside.join('/')}/` : '';
  /** Puts a changed graph where the shown one stands: in the model, or inside the cluster gone into. */
  const setGraph = useCallback(
    (g: Canvas, step = true) => {
      session.setDoc((d) => {
        const put = (outer: Canvas, path: readonly string[]): Canvas => {
          const [id, ...rest] = path;
          if (id === undefined) return g;
          return {
            ...outer,
            nodes: outer.nodes.map((n) => {
              const c = n.data.cluster;
              if (n.id !== id || !c) return n;
              const next = put(canvasGraph(c), rest);
              return { ...n, data: { ...n.data, cluster: { ...c, nodes: next.nodes, edges: next.edges, groups: next.groups } } };
            }),
          };
        };
        return { ...d, graph: put(d.graph as Canvas, deep ? inside : []) };
      }, step);
    },
    [session, inside, deep],
  );
  /** Undo comes back to the graph as it is now. */
  const begin = () => session.setDoc((d) => ({ ...d }), true);
  const change =
    (id: string) =>
    (part: Partial<NodeData>, step = true) => {
      if (!Object.keys(part).length) return begin();
      setGraph({ ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...part } } : n)) }, step);
    };
  const outsOf = (id: string): readonly Tree[] | undefined => (deep ? cache.get(place + id)?.given.outputs : solution?.outputs.get(id));
  const errorOf = (id: string): string | undefined => (deep ? cache.get(place + id)?.given.error : solution?.errors.get(id));
  const waitOf = (id: string): string | undefined => (deep ? cache.get(place + id)?.given.waiting : solution?.waiting?.get(id));

  /* ------------------------------------------------- what is seen in the viewports -- */

  const looksFor = useRef(new WeakMap<object, Look[]>());
  const seen = useRef<GraphLooks>([]);
  const chosenHere = deep ? (inside[0] ?? '') : selected;
  const showAll = (looks: GraphLooks) => {
    const bounds = boundsOfLooks([...looks, ...session.visible().map(lookOf)]);
    if (bounds) session.host.view.zoom(bounds, 'all');
  };
  useEffect(() => {
    if (!solution) return onLooks([]);
    const out: Look[] = [];
    const size = Math.max(1, session.ui.modelSize() / 12);
    for (const n of whole.nodes) {
      if (n.data.preview === false || n.data.off || n.type === 'ref') continue;
      // Vectors are not shown as the points they would be: Vector Display draws them.
      const outs = defOf({ ...n.data, type: n.type })?.outputs ?? [];
      const drawn = solution.outputs.get(n.id)?.filter((_, i) => !(outs[i]?.kind === 'vector' || (!outs[i]?.kind && /\b(vectors?|normals?|tangents?|direction)$/i.test(outs[i]?.name ?? ''))));
      // What a plugin's component draws of its own stands beside what it gives.
      if (n.type.startsWith('gha:')) for (const v of netDrawn(n.type, { ...n.data, type: n.type }, n.id)) out.push(...looksOfValue(v, size));
      for (const v of geometryOf(drawn)) {
        if (typeof v !== 'object') continue;
        let l = looksFor.current.get(v);
        if (!l) {
          l = looksOfValue(v, size);
          looksFor.current.set(v, l);
        }
        // What the component chosen makes stands out from the rest.
        out.push(...(n.id === chosenHere ? l.map((x) => ({ ...x, colour: '#f2c200' })) : l));
      }
    }
    const shownBefore = seen.current.length > 0;
    seen.current = out;
    onLooks(out);
    // The views move to what a graph makes when it is opened, and when the first thing it makes is all there is to see.
    if (of === whole && out.length && (session.fitGraph || (!shownBefore && !session.visible().length))) {
      session.fitGraph = false;
      showAll(out);
    }
  }, [solution, whole.nodes, onLooks, session, chosenHere, of, whole]);
  useEffect(() => () => onLooks([]), [onLooks]);
  /** What a plugin wants kept with its component, put into the node; wires to inputs and outputs it no longer has go with them. */
  const keepOf = (id: string, step: boolean) => {
    const n = graph.nodes.find((x) => x.id === id);
    if (!n) return;
    const { plugin: _was, ...others } = n.data.settings ?? {};
    const kept = netKept(n.type, { ...n.data, type: n.type }, place + id);
    const data: NodeData = { ...n.data, settings: { ...others, ...(kept ? { plugin: kept } : {}) } };
    const after = defOf({ ...data, type: n.type });
    const has = (side: 'inputs' | 'outputs', p: string) => after?.[side].some((q) => q.nick === p);
    setGraph(
      {
        ...graph,
        nodes: graph.nodes.map((x) => (x.id === id ? { ...x, data } : x)),
        edges: graph.edges.filter((e) => (e.to.node !== id || has('inputs', e.to.port)) && (e.from.node !== id || has('outputs', e.from.port))),
      },
      step,
    );
  };
  // Some plugins give their components other inputs or outputs while they work.
  const [messages, setMessages] = useState<ReadonlyMap<string, string>>(new Map());
  const [written, setWritten] = useState<readonly WrittenFile[]>([]);
  useEffect(() => {
    const said = new Map<string, string>();
    for (const n of graph.nodes) {
      if (!n.type.startsWith('gha:')) continue;
      const l = netLook(n.type, { ...n.data, type: n.type }, place + n.id);
      if (l.message.trim()) said.set(n.id, l.message.trim());
      if (l.reshaped) keepOf(n.id, false);
    }
    setMessages(said);
    setWritten(reachOf(session).written());
    for (const line of netPrinted().split('\n')) if (line.trim()) session.say(line);
  }, [solution]);
  useEffect(
    () => () => {
      stopSearch.current = true;
    },
    [],
  );

  /* ------------------------------------------------------------------- the canvas -- */

  const nodeLook = (n: GNode<NodeData>): NodeLook | null => {
    const def = defOf({ ...n.data, type: n.type });
    if (!def) return null;
    const names: Record<string, string> = {};
    for (const p of def.inputs) names[`in:${p.nick}`] = p.name;
    for (const p of def.outputs) names[`out:${p.nick}`] = p.name;
    const now = n.data.grown ?? def.grows?.first ?? 0;
    return {
      // A name of its own says what it is for; what kind it is shows in its ports and in the line below the canvas.
      title:
        n.type === 'p.jump' || n.type === 'p.clusterin' || n.type === 'p.clusterout'
          ? `${def.name}: ${n.data.name ?? ''}`
          : n.type !== 'cluster' && n.data.name?.trim()
            ? n.data.name.trim()
            : def.name,
      inputs: def.inputs.map((p) => p.nick),
      outputs: def.outputs.map((p) => p.nick),
      names,
      color: n.type === 'cluster' ? '#f0883e' : n.type === 'standin' ? '#da3633' : CATEGORY_COLOURS[def.category],
      width: widthOf(n.type),
      ...(def.grows ? { grows: { side: def.grows.side, more: now < 60, fewer: now > def.grows.least } } : {}),
      state: n.data.off ? 'off' : errorOf(n.id) ? 'bad' : waitOf(n.id) ? 'waits' : '',
      bare: n.type === 'p.scribble',
    };
  };
  const kindOfPort = (id: string, side: Side, nick: string): string => {
    const n = graph.nodes.find((x) => x.id === id);
    const def = n && defOf({ ...n.data, type: n.type });
    return def?.[side === 'in' ? 'inputs' : 'outputs'].find((p) => p.nick === nick)?.kind ?? '';
  };
  const signs = (n: GNode<NodeData>, side: Side, nick: string): string => {
    const m = n.data.mods?.[`${side}:${nick}`];
    const own = side === 'in' && (n.data.own?.[nick]?.length || m?.kept?.trim());
    return `${SWITCHES.filter((s) => m?.[s.key])
      .map((s) => s.sign)
      .join('')}${m?.expression ? 'x' : ''}${own ? '\u2022' : ''}`;
  };
  const flow = (e: GEdge): 'one' | 'list' | 'tree' | 'none' => {
    const n = graph.nodes.find((x) => x.id === e.from.node);
    const k = n ? (defOf({ ...n.data, type: n.type })?.outputs.findIndex((p) => p.nick === e.from.port) ?? -1) : -1;
    const t = outsOf(e.from.node)?.[k];
    const count = t?.reduce((s, b) => s + b.items.length, 0) ?? 0;
    return !count ? 'none' : (t?.length ?? 0) > 1 ? 'tree' : count > 1 ? 'list' : 'one';
  };
  const attempt = (work: () => void | Promise<void>) => {
    void (async () => work())().catch((error: unknown) => session.say(error instanceof Error ? error.message : String(error)));
  };
  const addComponent = (type: string, text = '', at?: { x: number; y: number }) => {
    const k = graph.nodes.length;
    const def = defOf({ type });
    const id = uid();
    setGraph({ ...graph, nodes: [...graph.nodes, { id, type, x: at?.x ?? 40 + (k % 5) * 40, y: at?.y ?? 40 + (k % 7) * 30, data: freshData(type, text) }] });
    setSelected(id);
    if (def) session.say(`Added ${def.name}.`);
  };
  const grow = (id: string, by: 1 | -1) => {
    const n = graph.nodes.find((x) => x.id === id);
    const def = n && defOf({ ...n.data, type: n.type });
    if (!n || !def?.grows) return;
    const next = Math.max(def.grows.least, (n.data.grown ?? def.grows.first) + by);
    const data = { ...n.data, grown: next };
    const after = defOf({ ...data, type: n.type });
    const has = (side: 'inputs' | 'outputs', p: string) => after?.[side].some((q) => q.nick === p);
    // Wires to a port that is taken away go with it.
    setGraph({
      ...graph,
      nodes: graph.nodes.map((x) => (x.id === id ? { ...x, data } : x)),
      edges: graph.edges.filter((e) => (e.to.node !== id || has('inputs', e.to.port)) && (e.from.node !== id || has('outputs', e.from.port))),
    });
  };
  const chosen = (): Set<string> => {
    const ids = new Set([...marked].filter((id) => graph.nodes.some((n) => n.id === id)));
    if (!ids.size && graph.nodes.some((n) => n.id === selected)) ids.add(selected);
    return ids;
  };
  /** Gathers the marked components (or the selected one) into a cluster. */
  const cluster = () =>
    attempt(() => {
      const ids = chosen();
      const id = uid();
      const made = makeCluster(graph as PlacedGraph, ids, 'Cluster', id);
      setGraph(canvasGraph(made));
      setMarked(new Set());
      setSelected(id);
      session.say(`Gathered ${ids.size} component${ids.size === 1 ? '' : 's'} into a cluster. Name it below, double-click it to go inside; Explode puts them back.`);
    });
  const group = () => {
    const ids = [...chosen()];
    if (!ids.length) return;
    const id = uid();
    const g: GGroup = { id, name: '', colour: GROUP_COLOURS[(graph.groups?.length ?? 0) % GROUP_COLOURS.length] as string, nodes: ids };
    setGraph({ ...graph, groups: [...(graph.groups ?? []), g] });
    setMarked(new Set());
    setSelected(id);
  };
  const explode = (id: string) =>
    attempt(() => {
      setGraph(canvasGraph(explodeCluster(graph as PlacedGraph, id, uid)));
      setSelected('');
    });
  const saveCluster = (data: NodeData) =>
    attempt(async () => {
      const name = data.name?.trim() || 'Cluster';
      await saveFile(`${name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'Cluster'}.cluster.json`, JSON.stringify({ nurbsStudioCluster: 1, name, cluster: data.cluster }), 'application/json');
    });
  const openCluster = () =>
    attempt(async () => {
      const file = await pickFile('.json,.cluster.json');
      if (!file) return;
      const read = JSON.parse(await readTextFile(file)) as { nurbsStudioCluster?: unknown; name?: unknown; cluster?: Partial<ClusterData> };
      const c = read.cluster;
      if (read.nurbsStudioCluster !== 1 || !c || !Array.isArray(c.nodes) || !Array.isArray(c.edges) || !Array.isArray(c.ins) || !Array.isArray(c.outs))
        throw new Error(`${file.name} is not a cluster saved from NURBS Studio.`);
      const id = uid();
      const at = graph.nodes.length;
      const data: NodeData = { type: 'cluster', name: typeof read.name === 'string' ? read.name : 'Cluster', cluster: upgradeCluster(c as ClusterData) };
      setGraph({ ...graph, nodes: [...graph.nodes, { id, type: 'cluster', x: 60 + (at % 5) * 40, y: 60 + (at % 7) * 30, data }] });
      setSelected(id);
    });
  const openDefinition = () =>
    attempt(async () => {
      const file = await pickFile('.gh,.ghx');
      if (file) await openGrasshopper(session, file, false);
    });
  const bake = (only?: string) =>
    attempt(async () => {
      if (!solution) return;
      const made: ModelObject[] = [];
      for (const n of only ? graph.nodes.filter((x) => x.id === only) : resultsOf(whole as PlacedGraph)) {
        for (const v of geometryOf(only ? outsOf(n.id) : solution.outputs.get(n.id))) made.push(...(await objectsOfValue(v, doc.layer, (op, args) => occt(op, args))));
      }
      if (!made.length) return session.say('There is nothing to bake.');
      session.ui.add(made);
      session.say(`Baked ${made.length} object${made.length === 1 ? '' : 's'} onto layer ${doc.layer}.`);
    });
  /** Starts the evolutionary solver, or stops the one that runs; the sliders follow the best as it is found. */
  const evolve = (id: string) =>
    attempt(async () => {
      if (searching) {
        stopSearch.current = true;
        return;
      }
      stopSearch.current = false;
      begin();
      const from = graph as PlacedGraph;
      let last = 0;
      try {
        const r = await evolveGraph(from, id, graphContext({ doc: () => session.doc, state: stateOf(session), files: reachOf(session) }), async (s, genes) => {
          setSearching({ id, state: s });
          // The canvas and the viewports are given their turn, and see the best so far now and then.
          if (performance.now() - last > 400) {
            last = performance.now();
            setGraph(withGenes(from, genes, s.best) as Canvas, false);
          }
          await new Promise((done) => setTimeout(done, 0));
          return !stopSearch.current;
        });
        setGraph(withGenes(from, r.genes, r.best) as Canvas, false);
        const why = { found: 'It is good enough', stagnant: 'Nothing better was found any more', time: 'The time is up', stopped: 'Stopped', 'all tried': 'Every mix has been tried' }[r.why];
        session.say(`${why}: the best fitness is ${Number(r.fitness.toPrecision(8))}, after ${r.tried} tries in ${r.round} rounds. The sliders stand where it was.`);
      } finally {
        setSearching(null);
      }
    });

  const body = (n: GNode<NodeData>) => {
    const def = defOf({ ...n.data, type: n.type });
    const first = graph.edges.find((e) => e.to.node === n.id && e.to.port === def?.inputs[0]?.nick);
    const source = first && graph.nodes.find((x) => x.id === first.from.node);
    const k = source ? (defOf({ ...source.data, type: source.type })?.outputs.findIndex((p) => p.nick === first?.from.port) ?? -1) : -1;
    return (
      <div class="ns-node-body">
        <NodeBody
          node={n}
          outs={outsOf(n.id)}
          error={errorOf(n.id)}
          waiting={waitOf(n.id)}
          wired={graph.edges.some((e) => e.to.node === n.id)}
          incoming={n.type === 'd.quick' && source ? numbersIn(outsOf(source.id)?.[k]) : []}
          picked={session.selected.size}
          onChange={change(n.id)}
          onPress={(key) => press(place + n.id, key)}
          onPick={() => change(n.id)({ refs: [...session.selected] })}
          onForget={() => forget(place + n.id)}
          search={searching?.id === n.id ? searching.state : null}
          onSearch={() => evolve(n.id)}
        />
        {messages.has(n.id) && <p class="ns-node-message">{messages.get(n.id)}</p>}
      </div>
    );
  };

  /* --------------------------------------------------------------- what is chosen -- */

  const node = graph.nodes.find((n) => n.id === selected) ?? null;
  const def = node ? defOf({ ...node.data, type: node.type }) : undefined;
  const box = graph.groups?.find((g) => g.id === selected) ?? null;
  const setBox = (part: Partial<GGroup>, step = true) => setGraph({ ...graph, groups: graph.groups?.map((g) => (g.id === selected ? { ...g, ...part } : g)) }, step);
  const list = search.trim()
    ? findComponents(search)
    : allComponents()
        .filter((c) => c.category === palette && !c.hidden)
        .sort((a, b) => (a.shelf ?? '').localeCompare(b.shelf ?? ''));
  const LINES: Setting = { key: 'choices', label: 'Values, one to a line', kind: 'lines' };
  const CODE: Setting = { key: 'code', label: 'Code', kind: 'code' };
  return (
    <div class="ns-graph">
      <div class="ns-palette">
        <input class="input input-small" type="search" placeholder="Find a component" aria-label="Find a component" value={search} onInput={(e) => setSearch(e.currentTarget.value)} />
        {!search.trim() && (
          <div class="ns-cats" role="tablist" aria-label="Component groups">
            {CATEGORIES.filter((c) => allComponents().some((x) => x.category === c)).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={palette === c}
                class={`ns-cat${palette === c ? ' is-on' : ''}`}
                style={{ borderColor: CATEGORY_COLOURS[c] }}
                onClick={() => setPalette(c)}
              >
                {c}
              </button>
            ))}
          </div>
        )}
        <div class="ns-components" data-testid="ns-components">
          {list.map((c, i) => (
            <Fragment key={c.id}>
              {c.shelf && c.shelf !== list[i - 1]?.shelf && <p class="ns-shelf">{c.shelf}</p>}
              <button type="button" class="ns-component" title={c.help} onClick={() => addComponent(c.id)} style={{ borderLeftColor: CATEGORY_COLOURS[c.category] }}>
                {c.icon && <img src={c.icon} alt="" width={16} height={16} />}
                {c.name}
              </button>
            </Fragment>
          ))}
        </div>
      </div>
      <div class="ns-canvas">
        {deep && (
          <nav class="ns-crumbs" aria-label="Clusters gone into" data-testid="ns-crumbs">
            <button type="button" onClick={() => setInside([])}>
              Whole graph
            </button>
            {inside.map((id, i) => {
              let at: Canvas = whole;
              for (const x of inside.slice(0, i)) at = canvasGraph(at.nodes.find((n) => n.id === x)?.data.cluster as ClusterData);
              return (
                <button key={id} type="button" onClick={() => setInside(inside.slice(0, i + 1))}>
                  {at.nodes.find((n) => n.id === id)?.data.name || 'Cluster'}
                </button>
              );
            })}
          </nav>
        )}
        <NodeEditor<NodeData>
          doc={graph}
          lookOf={nodeLook}
          onChange={setGraph}
          onBegin={begin}
          selected={selected}
          onSelect={(id) => {
            setSelected(id);
            setPort(null);
          }}
          marked={marked}
          onMarked={setMarked}
          body={body}
          signs={signs}
          flow={flow}
          onPort={(id, side, nick, at) => setPort(port?.node === id && port.side === side && port.port === nick ? null : { node: id, side, port: nick, ...at })}
          onGrow={grow}
          onEmpty={(at, screen) => setFinder({ ...at, sx: screen.x, sy: screen.y })}
          onOpen={(id) => {
            if (graph.nodes.find((n) => n.id === id)?.data.cluster) {
              setInside([...(deep ? inside : []), id]);
              setSelected('');
              setMarked(new Set());
            } else setSelected(id);
          }}
          onGroup={group}
          testId="ns-graph"
        />
        {finder && (
          <Finder
            at={{ x: finder.sx, y: finder.sy }}
            find={(t) => findComponents(t).map((c) => ({ id: c.id, name: c.name, help: c.help, colour: CATEGORY_COLOURS[c.category] }))}
            onPlace={(id, t) => {
              addComponent(id, t, { x: Math.round(finder.x), y: Math.round(finder.y) });
              setFinder(null);
            }}
            onClose={() => setFinder(null)}
          />
        )}
        {port && (
          <PortMenu
            at={port}
            title={(() => {
              const n = graph.nodes.find((x) => x.id === port.node);
              const d = n && defOf({ ...n.data, type: n.type });
              return `${d?.name ?? ''}: ${d?.[port.side === 'in' ? 'inputs' : 'outputs'].find((p) => p.nick === port.port)?.name ?? port.port}`;
            })()}
            kind={kindOfPort(port.node, port.side, port.port)}
            data={graph.nodes.find((x) => x.id === port.node)?.data ?? { type: '' }}
            wired={graph.edges.some((e) => (port.side === 'in' ? e.to.node === port.node && e.to.port === port.port : e.from.node === port.node && e.from.port === port.port))}
            onChange={change(port.node)}
            onKeep={() => {
              // What comes in now is kept inside the port, and the wires are let go.
              const into = graph.edges.filter((e) => e.to.node === port.node && e.to.port === port.port);
              const trees = into.flatMap((e) => {
                const n = graph.nodes.find((x) => x.id === e.from.node);
                const k = n ? (defOf({ ...n.data, type: n.type })?.outputs.findIndex((p) => p.nick === e.from.port) ?? -1) : -1;
                return outsOf(e.from.node)?.[k] ?? [];
              });
              const n = graph.nodes.find((x) => x.id === port.node);
              if (!n || !trees.length) return;
              const by = new Map<string, { path: readonly number[]; items: Value[] }>();
              for (const b of trees) {
                const key = b.path.join(';');
                by.set(key, { path: b.path, items: [...(by.get(key)?.items ?? []), ...b.items] });
              }
              setGraph({
                ...without(graph, new Set(into.map((e) => e.id))),
                nodes: graph.nodes.map((x) => (x.id === n.id ? { ...x, data: { ...x.data, own: { ...x.data.own, [port.port]: putAway([...by.values()]) } } } : x)),
              });
            }}
            onCut={() =>
              setGraph(
                without(
                  graph,
                  new Set(
                    graph.edges.filter((e) => (port.side === 'in' ? e.to.node === port.node && e.to.port === port.port : e.from.node === port.node && e.from.port === port.port)).map((e) => e.id),
                  ),
                ),
              )
            }
            onClose={() => setPort(null)}
          />
        )}
        <div class="ns-graph-bar" data-testid="ns-graph-bar">
          <button
            type="button"
            class="button button-small"
            onClick={() => bake()}
            title="Adds what the graph makes in the end to the model: what its last components give, or what is wired to a Context Bake"
            data-testid="ns-bake"
          >
            Bake
          </button>
          <button type="button" class="button button-small button-quiet" onClick={() => showAll(seen.current)} title="Moves the views so that all the graph makes can be seen">
            Show all
          </button>
          {node && (
            <button type="button" class="button button-small button-quiet" onClick={() => bake(node.id)}>
              Bake {def?.name}
            </button>
          )}
          <button
            type="button"
            class="button button-small button-quiet"
            onClick={cluster}
            disabled={!marked.size && !node}
            title="Gathers the marked components into one (Shift and click a component to mark it, or Shift and drag round several)"
            data-testid="ns-cluster"
          >
            Cluster{marked.size ? ` (${marked.size})` : ''}
          </button>
          <button
            type="button"
            class="button button-small button-quiet"
            onClick={group}
            disabled={!marked.size && !node}
            title="Draws a box round the marked components (Ctrl+G)"
            data-testid="ns-group"
          >
            Group
          </button>
          <button type="button" class="button button-small button-quiet" onClick={openCluster} title="Adds a cluster saved to a file">
            Add cluster…
          </button>
          <button type="button" class="button button-small button-quiet" onClick={openDefinition} title="Opens a Grasshopper definition (.gh or .ghx) as this graph" data-testid="ns-open-gh">
            Open Grasshopper file…
          </button>
          {written.length > 0 && (
            <details class="ns-written" data-testid="ns-written">
              <summary>
                {written.length} file{written.length === 1 ? '' : 's'} written
              </summary>
              {written.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  class="button button-small button-quiet"
                  title={`${f.path}, ${f.bytes.length.toLocaleString('en')} bytes: saves it where you like`}
                  onClick={() => attempt(async () => void (await saveFile(f.name, f.bytes)))}
                >
                  Save {f.name}
                </button>
              ))}
            </details>
          )}
          <span class="ns-graph-count tone-muted">{!solution || busy ? 'Working it out…' : `${whole.nodes.length} components, ${solution.errors.size} with problems`}</span>
        </div>
        <p class="ns-graph-said" role="status" data-testid="ns-graph-said">
          {session.said > heard ? session.log[session.log.length - 1] : ''}
        </p>
        {box && (
          <div class="ns-inspector" data-testid="ns-inspector">
            <div class="ns-row">
              <label class="ns-field">
                <span class="control-label">Name of the group</span>
                <input class="input input-small" value={box.name} aria-label="Name of the group" onInput={(e) => setBox({ name: e.currentTarget.value }, false)} data-testid="ns-group-name" />
              </label>
              <label class="ns-field">
                <span class="control-label">Colour</span>
                <input type="color" value={box.colour.slice(0, 7)} aria-label="Colour of the group" onInput={(e) => setBox({ colour: e.currentTarget.value }, false)} />
              </label>
              <button type="button" class="button button-small" onClick={() => setGraph({ ...graph, groups: graph.groups?.filter((g) => g.id !== box.id) })}>
                Ungroup
              </button>
            </div>
          </div>
        )}
        {node && def && (
          <div class="ns-inspector" data-testid="ns-inspector">
            <p class="ns-about">
              <strong>{def.name}</strong> <span class="tone-muted">{def.help}</span>
            </p>
            {!['cluster', 'p.jump', 'p.clusterin', 'p.clusterout'].includes(node.type) && (
              <label class="ns-field ns-node-name">
                <span class="control-label">Name</span>
                <input
                  class="input input-small"
                  value={node.data.name ?? ''}
                  placeholder={def.name}
                  title="What it is called on the canvas, and by scripts and the command line (--set NAME=VALUE)"
                  onInput={(e) => change(node.id)({ name: e.currentTarget.value }, false)}
                  data-testid="ns-node-name"
                />
              </label>
            )}
            {node.type === 'cluster' && (
              <div class="ns-row">
                <label class="ns-field">
                  <span class="control-label">Name</span>
                  <input
                    class="input input-small"
                    value={node.data.name ?? ''}
                    aria-label="Cluster name"
                    onInput={(e) => change(node.id)({ name: e.currentTarget.value }, false)}
                    data-testid="ns-cluster-name"
                  />
                </label>
                <button type="button" class="button button-small" onClick={() => setInside([...(deep ? inside : []), node.id])} data-testid="ns-inside">
                  Go inside
                </button>
                <button type="button" class="button button-small" onClick={() => explode(node.id)} data-testid="ns-explode">
                  Explode
                </button>
                <button type="button" class="button button-small button-quiet" onClick={() => saveCluster(node.data)}>
                  Save cluster…
                </button>
              </div>
            )}
            {node.type === 'python' && (
              <textarea
                class="input ns-code"
                rows={9}
                aria-label="Python code"
                spellcheck={false}
                value={node.data.code ?? ''}
                onInput={(e) => change(node.id)({ code: e.currentTarget.value }, false)}
                data-testid="ns-python-code"
              />
            )}
            {node.type === 'standin' && node.data.code && (
              <textarea class="input ns-code" rows={8} aria-label="The code this component held in Grasshopper" spellcheck={false} readOnly value={node.data.code} />
            )}
            {node.type === 'slider' && (
              <div class="ns-row">
                {(['value', 'min', 'max', 'step'] as const).map((k) => (
                  <div key={k} class="ns-field">
                    <span class="control-label">{{ value: 'Value', min: 'Smallest', max: 'Largest', step: 'Step' }[k]}</span>
                    <Figure
                      label={{ value: 'Value', min: 'Smallest', max: 'Largest', step: 'Step' }[k]}
                      small
                      value={node.data[k] ?? { value: 1, min: 0, max: 10, step: 0.1 }[k]}
                      onChange={(v) => v !== undefined && change(node.id)({ [k]: v })}
                    />
                  </div>
                ))}
              </div>
            )}
            {node.type === 'valuelist' && <SettingField def={def} node={{ ...node.data, type: node.type }} setting={LINES} onChange={change(node.id)} onPress={() => undefined} />}
            {node.type === 'script' && <SettingField def={def} node={{ ...node.data, type: node.type }} setting={CODE} onChange={change(node.id)} onPress={() => undefined} />}
            {(def.settings?.length ?? 0) > 0 && (
              <div class="ns-settings">
                {def.settings?.map((s) => (
                  <SettingField key={s.key} def={def} node={{ ...node.data, type: node.type }} setting={s} onChange={change(node.id)} onPress={(key) => press(place + node.id, key)} />
                ))}
              </div>
            )}
            {node.type.startsWith('gha:') && (
              <PluginMenu
                items={netMenu(node.type, { ...node.data, type: node.type }, place + node.id)}
                onDone={() => {
                  keepOf(node.id, true);
                  forget(place + node.id);
                }}
              />
            )}
            {def.picks && (node.data.refs?.length ?? 0) > 0 && (
              <div class="ns-row">
                <span class="tone-muted">{node.data.refs?.length} set from the model</span>
                <button type="button" class="button button-small button-quiet" onClick={() => session.ui.select(node.data.refs ?? [])}>
                  Select them
                </button>
                <button type="button" class="button button-small button-quiet" onClick={() => change(node.id)({ refs: [] })}>
                  Let them go
                </button>
              </div>
            )}
            <div class="ns-row">
              <label class="ns-check">
                <input type="checkbox" checked={node.data.preview !== false} onChange={(e) => change(node.id)({ preview: e.currentTarget.checked })} /> Preview in the viewport
              </label>
              <label class="ns-check">
                <input type="checkbox" checked={!node.data.off} onChange={(e) => change(node.id)({ off: !e.currentTarget.checked })} data-testid="ns-enabled" /> Switched on
              </label>
            </div>
            {(outsOf(node.id)?.some((t) => t.length) ?? false) && (
              <details class="ns-values">
                <summary>What it gives</summary>
                {def.outputs.map((p, i) => (
                  <div key={p.nick}>
                    <strong>{p.name}</strong>
                    <pre class="ns-panel-out">{inWords(outsOf(node.id)?.[i]) || 'Nothing'}</pre>
                  </div>
                ))}
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The entries a plugin's component has for its own menu: to be clicked, ticked or written in. */
function PluginMenu({ items, onDone, deep = 0 }: { items: readonly MenuItem[]; onDone: () => void; deep?: number }) {
  const list = items.filter((i) => i.Visible !== false && i.$n !== 'ToolStripSeparator');
  if (!list.length) return null;
  const press = (i: MenuItem) => {
    i.PerformClick();
    onDone();
  };
  return (
    <div class={deep ? 'ns-plugin-menu is-deep' : 'ns-plugin-menu'} data-testid={deep ? undefined : 'ns-plugin-menu'}>
      {list.map((i, k) =>
        i.HasDropDownItems ? (
          <details key={`${i.Text} ${k}`} open={deep === 0 && list.length < 4}>
            <summary>{i.Text}</summary>
            <PluginMenu items={i.DropDownItems.$a as MenuItem[]} onDone={onDone} deep={deep + 1} />
          </details>
        ) : i.$n === 'ToolStripTextBox' ? (
          <input
            key={`${i.Text} ${k}`}
            class="input input-small"
            value={i.Text}
            aria-label={String(i.ToolTipText || 'Value')}
            onChange={(e) => {
              i.Write(e.currentTarget.value);
              onDone();
            }}
          />
        ) : (
          <button
            key={`${i.Text} ${k}`}
            type="button"
            class={`button button-small${i.Checked === true ? '' : ' button-quiet'}`}
            disabled={i.Enabled === false}
            aria-pressed={i.Checked === true}
            onClick={() => press(i)}
          >
            {i.Checked === true ? '\u2713 ' : ''}
            {i.Text.replace(/&(?=\w)/g, '')}
          </button>
        ),
      )}
    </div>
  );
}

/** What is done to the data of one port. */
function PortMenu({
  at,
  title,
  kind,
  data,
  wired,
  onChange,
  onKeep,
  onCut,
  onClose,
}: {
  at: { side: Side; port: string; x: number; y: number };
  title: string;
  kind: string;
  data: NodeData;
  wired: boolean;
  onChange: (part: Partial<NodeData>, step?: boolean) => void;
  onKeep: () => void;
  onCut: () => void;
  onClose: () => void;
}) {
  const key = `${at.side}:${at.port}`;
  const mods = data.mods?.[key] ?? {};
  const own = at.side === 'in' ? data.own?.[at.port] : undefined;
  const put = (part: Partial<PortMods>, step = true) => {
    const next = Object.fromEntries(Object.entries({ ...mods, ...part }).filter(([, v]) => v !== false && v !== '' && v !== undefined));
    const { [key]: _was, ...rest } = data.mods ?? {};
    onChange({ mods: Object.keys(next).length ? { ...rest, [key]: next as PortMods } : rest }, step);
  };
  const me = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => !me.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('.ne-port-name') && onClose();
    const out = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', out);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', out);
    };
  }, [onClose]);
  const fits = SWITCHES.filter((s) => (!s.side || s.side === at.side) && (!s.kinds || !kind || s.kinds.test(kind)));
  return (
    <div class="ns-finder ns-port-menu" ref={me} style={{ left: `${at.x}px`, top: `${at.y + 12}px` }} role="dialog" aria-label={title} data-testid="ns-port-menu">
      <strong>{title}</strong>
      {fits.map((s) => (
        <label key={s.key} class="ns-check" title={s.tip}>
          <input
            type="checkbox"
            checked={Boolean(mods[s.key])}
            onChange={(e) =>
              put({
                [s.key]: e.currentTarget.checked,
                ...(s.key === 'flatten' && e.currentTarget.checked ? { graft: false } : s.key === 'graft' && e.currentTarget.checked ? { flatten: false } : {}),
              } as Partial<PortMods>)
            }
          />{' '}
          {s.label} <i>{s.sign}</i>
        </label>
      ))}
      <label class="ns-field">
        <span class="control-label">Formula of x for each number</span>
        <input
          class="input input-small"
          value={mods.expression ?? ''}
          placeholder="x"
          aria-label="Formula of x for each number"
          onInput={(e) => put({ expression: e.currentTarget.value }, false)}
          data-testid="ns-port-expression"
        />
      </label>
      {at.side === 'in' && !wired && !own?.length && (
        <label class="ns-field">
          <span class="control-label">Values of its own, one to a line</span>
          <textarea class="input ns-panel" rows={3} value={mods.kept ?? ''} aria-label="Values of its own" onInput={(e) => put({ kept: e.currentTarget.value }, false)} data-testid="ns-port-values" />
        </label>
      )}
      {own?.length ? (
        <div class="ns-row">
          <span class="tone-muted">Keeps {own.reduce((n, b) => n + b.items.length, 0)} of its own</span>
          <button
            type="button"
            class="button button-small button-quiet"
            onClick={() => {
              const { [at.port]: _gone, ...rest } = data.own ?? {};
              onChange({ own: rest });
            }}
          >
            Let them go
          </button>
        </div>
      ) : null}
      {wired && (
        <div class="ns-row">
          {at.side === 'in' && (
            <button type="button" class="button button-small button-quiet" onClick={onKeep} title="Keeps what comes in now inside the port and lets go of the wires" data-testid="ns-port-keep">
              Keep the data here
            </button>
          )}
          <button type="button" class="button button-small button-quiet" onClick={onCut}>
            Take off the wires
          </button>
        </div>
      )}
    </div>
  );
}
