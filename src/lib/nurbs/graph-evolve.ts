/**
 * The Evolutionary Solver on the canvas: which sliders it may change, how a graph is worked out
 * for each set of values it tries (only what lies between those sliders and the fitness), and
 * the component itself.
 */
import { EVOLVE_DEFAULTS, type EvolveResult, type EvolveSettings, type EvolveState, evolve, type Gene } from './evolve';
import { asNumber, type ComponentDef, type GraphNode, type NodeData, orderOf, type PlacedGraph, type SolveContext, solveGraph, type Tree, type Value } from './graph';
import { D, many, maybe, N, O } from './graph-kit';
import { genesOf, settingOf, withSetting } from './graph-params2';

/** One number the solver may change: a slider's, or one of the several a component holds. */
export interface GeneAt {
  readonly node: string;
  /** Which of the component's numbers; null for a slider's only one. */
  readonly part: number | null;
  readonly gene: Gene;
  readonly value: number;
}

const figure = (node: NodeData, key: string, fallback: number): number => {
  const v = Number(settingOf(undefined, node, key) ?? fallback);
  return Number.isFinite(v) ? v : fallback;
};
function numbersOf(id: string, n: NodeData): GeneAt[] {
  switch (n.type) {
    case 'slider':
      return [{ node: id, part: null, gene: { min: n.min ?? 0, max: n.max ?? 10, step: n.step ?? 0.1 }, value: n.value ?? 1 }];
    case 'p.genes':
      return genesOf(n).map((value, part) => ({ node: id, part, gene: { min: figure(n, 'min', 0), max: figure(n, 'max', 1), step: figure(n, 'step', 0.01) }, value }));
    case 'p.mdslider':
      return [0, 1].map((part) => ({ node: id, part, gene: { min: 0, max: 1, step: 0.001 }, value: n.values?.[part] ?? 0.5 }));
    case 'p.digits': {
      const places = Math.max(0, Math.round(figure(n, 'settings.places', 3)));
      const most = 10 ** Math.max(1, Math.round(figure(n, 'settings.whole', 4))) - 10 ** -places;
      return [{ node: id, part: null, gene: { min: -most, max: most, step: 10 ** -places }, value: n.value ?? 0 }];
    }
    default:
      return [];
  }
}
/** The numbers wired to a solver's Genome. */
export function genesFor(graph: PlacedGraph, solver: string): GeneAt[] {
  const seen = new Set<string>();
  return graph.edges
    .filter((e) => e.to.node === solver && e.to.port === 'G')
    .flatMap((e) => {
      const n = graph.nodes.find((x) => x.id === e.from.node);
      if (!n || seen.has(n.id)) return [];
      seen.add(n.id);
      const found = numbersOf(n.id, { ...n.data, type: n.type });
      if (!found.length) throw new Error('Only sliders, gene pools, digit scrollers and MD sliders can be wired to the Genome: the solver has to be able to move them.');
      return found;
    });
}
/** A node's data with some of its numbers changed. */
export function changed(data: NodeData, parts: readonly { readonly part: number | null; readonly value: number }[]): NodeData {
  let out = data;
  for (const p of parts) out = { ...out, ...(p.part === null ? { value: p.value } : withSetting(out, `values.${p.part}`, p.value)) };
  return out;
}
/** A graph with its genes set to these values. */
export function withGenes<G extends PlacedGraph>(graph: G, genes: readonly GeneAt[], values: readonly number[]): G {
  const by = new Map<string, { part: number | null; value: number }[]>();
  genes.forEach((g, i) => {
    by.set(g.node, [...(by.get(g.node) ?? []), { part: g.part, value: values[i] as number }]);
  });
  // The pool's numbers not wired before are written out, so that a change of one keeps the rest.
  return { ...graph, nodes: graph.nodes.map((n) => (by.has(n.id) ? { ...n, data: changed(n.data, by.get(n.id) ?? []) } : n)) };
}
/** Everything that lies before some nodes, and they themselves. */
export function before(graph: PlacedGraph, ends: readonly string[]): Set<string> {
  const found = new Set<string>();
  const queue = [...ends];
  while (queue.length) {
    const id = queue.pop() as string;
    if (found.has(id)) continue;
    found.add(id);
    for (const e of graph.edges) if (e.to.node === id) queue.push(e.from.node);
  }
  return found;
}

export function settingsOf(n: NodeData): Partial<EvolveSettings> {
  const s = (key: string) => settingOf(undefined, n, `settings.${key}`);
  const maybeNumber = (key: string): number | undefined => {
    const v = s(key);
    return v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v);
  };
  const threshold = maybeNumber('threshold');
  const seconds = maybeNumber('seconds');
  return {
    goal: s('goal') === 'As small as it can be' ? 'min' : 'max',
    method: s('method') === 'Cooling' ? 'cooling' : 'breeding',
    ...(threshold !== undefined ? { threshold } : {}),
    ...(seconds !== undefined && seconds > 0 ? { seconds } : {}),
    ...Object.fromEntries((['stagnant', 'population', 'boost', 'keep', 'inbreeding', 'temperature', 'cooling', 'drift', 'seed'] as const).map((k) => [k, maybeNumber(k) ?? EVOLVE_DEFAULTS[k]])),
  };
}

export interface Evolution extends EvolveResult {
  readonly genes: readonly GeneAt[];
}
/**
 * Looks for the values of the sliders wired to a solver's Genome that make its Fitness as large
 * (or as small) as they can.  `watch` hears of each round, and stops the search by answering false.
 */
export async function evolveGraph(
  graph: PlacedGraph,
  solver: string,
  ctx: SolveContext,
  watch: (state: EvolveState, genes: readonly GeneAt[]) => boolean | undefined | Promise<boolean | undefined> = () => true,
  more: Partial<EvolveSettings> = {},
): Promise<Evolution> {
  const node = graph.nodes.find((n) => n.id === solver);
  if (!node) throw new Error('The solver is not in the graph any more.');
  const genes = genesFor(graph, solver);
  if (!genes.length) throw new Error('Wire a slider or a gene pool to the Genome first.');
  const judged = graph.edges.filter((e) => e.to.node === solver && e.to.port === 'F');
  if (!judged.length) throw new Error('Wire a number to the Fitness first: the one to be made as large or as small as it can be.');
  const needed = before(
    graph,
    judged.map((e) => e.from.node),
  );
  const part: PlacedGraph = { nodes: graph.nodes.filter((n) => needed.has(n.id)), edges: graph.edges.filter((e) => needed.has(e.from.node) && needed.has(e.to.node)) };
  const plain: GraphNode[] = part.nodes.map((n) => ({ id: n.id, data: n.data.type === n.type ? n.data : { ...n.data, type: n.type } }));
  const order = orderOf(plain, part.edges);
  // What does not hang on the genes is worked out once; the rest for every try.
  const cache = new Map();
  const by = new Map<string, number[]>();
  genes.forEach((g, i) => {
    by.set(g.node, [...(by.get(g.node) ?? []), i]);
  });
  // Nobody watches a try: solvers inside go straight to the end.
  const { again: _again, ...quiet } = ctx;
  const fitness = async (values: readonly number[]): Promise<number> => {
    const nodes = plain.map((n) => {
      const mine = by.get(n.id);
      return mine
        ? {
            id: n.id,
            data: changed(
              n.data,
              mine.map((i) => ({ part: (genes[i] as GeneAt).part, value: values[i] as number })),
            ),
          }
        : n;
    });
    const solved = await solveGraph(nodes, part.edges, { ...quiet, state: new Map(), cache }, order);
    const found = judged.flatMap((e) => {
      const n = nodes.find((x) => x.id === e.from.node);
      const index = n ? outputsOf(n.data).indexOf(e.from.port) : -1;
      return solved.outputs.get(e.from.node)?.[index]?.flatMap((b) => b.items) ?? [];
    });
    if (!found.length) return Number.NaN;
    return found.reduce<number>((sum, v) => sum + asNumber(v as Value), 0) / found.length;
  };
  const result = await evolve(
    genes.map((g) => g.gene),
    genes.map((g) => g.value),
    fitness,
    { ...settingsOf({ ...node.data, type: node.type }), ...more },
    (s) => watch(s, genes),
  );
  return { ...result, genes };
}
/** Set by the graph's own module, which knows every component. */
let outputsOf: (n: NodeData) => string[] = () => [];
export function setOutputsOf(f: typeof outputsOf): void {
  outputsOf = f;
}

const mean = (t: Tree | undefined): number | null => {
  const list = (t ?? []).flatMap((b) => b.items);
  return list.length ? list.reduce<number>((s, v) => s + asNumber(v), 0) / list.length : null;
};
export const EVOLVE_COMPONENTS: readonly ComponentDef[] = [
  {
    id: 'p.evolve',
    name: 'Evolutionary Solver',
    category: 'Params',
    help: 'Moves the sliders wired to its Genome until the number wired to its Fitness is as large (or as small) as it can be found to be: by breeding, where sets of values are crossed and the best live on, or by cooling, where one set wanders widely at first and then less and less. Start it on the component; the sliders end where the best was. From the command line it is run by --evolve.',
    inputs: [maybe(many(D('Genome', 'G'))), maybe(many(N('Fitness', 'F')))],
    outputs: [O('Fitness', 'F', 'number')],
    settings: [
      { key: 'settings.goal', label: 'The fitness should be', kind: 'choice', choices: ['As large as it can be', 'As small as it can be'], fallback: 'As large as it can be', body: true },
      { key: 'settings.method', label: 'Method', kind: 'choice', choices: ['Breeding', 'Cooling'], fallback: 'Breeding' },
      { key: 'settings.threshold', label: 'Good enough at (leave empty for the best there is)', kind: 'text' },
      { key: 'settings.seconds', label: 'Seconds at most (0 for as long as it takes)', kind: 'number', fallback: 0 },
      { key: 'settings.stagnant', label: 'Stops after so many rounds without a gain', kind: 'number', fallback: EVOLVE_DEFAULTS.stagnant },
      { key: 'settings.population', label: 'Breeding: how many live at a time', kind: 'number', fallback: EVOLVE_DEFAULTS.population },
      { key: 'settings.boost', label: 'Breeding: the first generation is so many times larger', kind: 'number', fallback: EVOLVE_DEFAULTS.boost },
      { key: 'settings.keep', label: 'Breeding: the best kept as they are, %', kind: 'number', fallback: EVOLVE_DEFAULTS.keep },
      { key: 'settings.inbreeding', label: 'Breeding: mates alike (1), anyone (0) or unlike (-1)', kind: 'number', fallback: EVOLVE_DEFAULTS.inbreeding },
      { key: 'settings.temperature', label: 'Cooling: the heat at the start, %', kind: 'number', fallback: EVOLVE_DEFAULTS.temperature },
      { key: 'settings.cooling', label: 'Cooling: what each step leaves of the heat', kind: 'number', fallback: EVOLVE_DEFAULTS.cooling },
      { key: 'settings.drift', label: 'Cooling: genes changed at a time, %', kind: 'number', fallback: EVOLVE_DEFAULTS.drift },
      { key: 'settings.seed', label: 'Seed (the same seed searches the same way)', kind: 'number', fallback: EVOLVE_DEFAULTS.seed },
    ],
    trees: ([, fitness]) => {
      const f = mean(fitness);
      return [f === null ? [] : [{ path: [0], items: [f] }]];
    },
  },
];
