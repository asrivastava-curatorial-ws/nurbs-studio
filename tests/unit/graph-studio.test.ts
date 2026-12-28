/** The app's side of the graph: solvers started from outside, graphs played as commands, what values look like and become, and where components stand. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { SolveCache } from '../../src/lib/nurbs/graph';
import { defOf, explodeCluster, makeCluster, type NodeData, type PlacedGraph, type SolveContext, type Value } from '../../src/lib/nurbs/graph';
import { before, evolveGraph, genesFor, withGenes } from '../../src/lib/nurbs/graph-evolve';
import { sizeOf, spread } from '../../src/lib/nurbs/graph-layout';
import '../../src/lib/nurbs/graph-more';
import { occt } from '../../src/lib/nurbs/occt';
import { canvasGraph } from '../../src/studio/files';
import { asksFor, playGraph, promptOf } from '../../src/studio/graph-play';
import { graphContext, nodesOf, runGraph } from '../../src/studio/graph-run';
import { looksOfValue, objectsOfValue } from '../../src/studio/graph-values';
import { type Desk, desk, loadOcct } from './helpers';

const BLANK = desk().session.doc;
beforeAll(loadOcct, 60_000);

type Short = [id: string, type: string, data?: Partial<NodeData>, at?: [number, number]];
/** A graph written short: components, and wires as "a.N > b.X". */
const graph = (nodes: Short[], wires: string[] = []): PlacedGraph => ({
  nodes: nodes.map(([id, type, data = {}, [x, y] = [0, 0]]) => ({ id, type, x, y, data: { type, ...data } })),
  edges: wires.map((w) => {
    const [a, b] = w.split(' > ').map((e) => e.split('.')) as [[string, string], [string, string]];
    return { from: { node: a[0], port: a[1] }, to: { node: b[0], port: b[1] } };
  }),
});
const slider = (value: number, min = -10, max = 10, step = 0.5): Partial<NodeData> => ({ value, min, max, step });
const ctx = (more: Partial<SolveContext> = {}): SolveContext => ({ ...graphContext({ doc: () => BLANK, state: new Map() }), ...more });
const only = (trees: ReturnType<Awaited<ReturnType<typeof runGraph>>['outputs']['get']>, k = 0): Value[] => trees?.[k]?.flatMap((b) => [...b.items]) ?? [];

const HILL = graph(
  [
    ['x', 'slider', slider(0)],
    ['y', 'slider', slider(0)],
    ['f', 'expr', { text: '20-(x-3)^2-(y+4)^2' }],
    ['e', 'p.evolve', { settings: { stagnant: 12 } }],
    ['far', 'expr', { text: 'x+nothing' }],
  ],
  ['x.N > e.G', 'y.N > e.G', 'x.N > f.x', 'y.N > f.y', 'f.R > e.F', 'x.N > far.x'],
);

describe('the evolutionary solver on a graph', () => {
  it('moves the sliders wired to it to the best, and works out only what the fitness hangs on', async () => {
    expect(genesFor(HILL, 'e').map((g) => [g.node, g.value, g.gene.min, g.gene.max, g.gene.step])).toEqual([
      ['x', 0, -10, 10, 0.5],
      ['y', 0, -10, 10, 0.5],
    ]);
    expect([...before(HILL, ['f'])].sort()).toEqual(['f', 'x', 'y']);
    let rounds = 0;
    const r = await evolveGraph(HILL, 'e', ctx(), () => {
      rounds++;
      return true;
    });
    expect(r.best).toEqual([3, -4]);
    expect(r.fitness).toBe(20);
    expect(rounds).toBeGreaterThan(1);
    const after = withGenes(HILL, r.genes, r.best);
    expect(after.nodes.slice(0, 2).map((n) => n.data.value)).toEqual([3, -4]);
    // What was not moved stays the very same thing.
    expect(after.nodes[2]).toBe(HILL.nodes[2]);
    // The component shows the fitness there is now.
    const solved = await runGraph(after, { doc: () => BLANK, state: new Map() });
    expect(only(solved.outputs.get('e'))).toEqual([20]);
  });

  it('moves gene pools and pads as well, stops when told to, and says what is missing', async () => {
    const pool = graph(
      [
        ['g', 'p.genes', { min: 0, max: 10, step: 1, values: [5, 5, 5], settings: { count: 3 } }],
        ['p', 'p.mdslider', { values: [0.1, 0.9] }],
        ['s', 'p.sum'],
        ['e', 'p.evolve', { settings: { goal: 'As small as it can be', stagnant: 10 } }],
      ],
      ['g.G > e.G', 'p.P > e.G', 'g.G > e.F'],
    );
    const r = await evolveGraph(pool, 'e', ctx());
    expect(r.best.slice(0, 3)).toEqual([0, 0, 0]);
    expect(withGenes(pool, r.genes, r.best).nodes[0]?.data.values).toEqual([0, 0, 0]);
    let k = 0;
    const cut = await evolveGraph(HILL, 'e', ctx(), () => ++k < 2);
    expect(cut.why).toBe('stopped');
    await expect(evolveGraph({ ...HILL, edges: HILL.edges.slice(2) }, 'e', ctx())).rejects.toThrow(/Wire a slider or a gene pool/);
    await expect(evolveGraph({ ...HILL, edges: HILL.edges.slice(0, 4) }, 'e', ctx())).rejects.toThrow(/Wire a number to the Fitness/);
    await expect(evolveGraph({ ...HILL, edges: [...HILL.edges, { from: { node: 'f', port: 'R' }, to: { node: 'e', port: 'G' } }] }, 'e', ctx())).rejects.toThrow(/Only sliders/);
  });
});

describe('working a graph out', () => {
  it('keeps what has not changed, and lets go when it is out of date', async () => {
    // A node whose data does not say its type is given one, the same each time.
    const bare: PlacedGraph = { nodes: [{ id: 'a', type: 'slider', x: 0, y: 0, data: { value: 4 } as unknown as NodeData }], edges: [] };
    expect(nodesOf(bare)[0]?.data).toBe(nodesOf(bare)[0]?.data);
    expect(nodesOf(bare)[0]?.data.type).toBe('slider');
    const cache: SolveCache = new Map();
    const g = graph(
      [
        ['x', 'slider', slider(2)],
        ['m', 'mul'],
        ['other', 'slider', slider(1)],
      ],
      ['x.N > m.A', 'x.N > m.B'],
    );
    const first = await runGraph(g, { doc: () => BLANK, state: new Map(), cache });
    const moved = { ...g, nodes: g.nodes.map((n) => (n.id === 'other' ? { ...n, data: { ...n.data, value: 5 } } : n)) };
    const second = await runGraph(moved, { doc: () => BLANK, state: new Map(), cache });
    expect(only(second.outputs.get('m'))).toEqual([4]);
    expect(second.outputs.get('m')?.[0]).toBe(first.outputs.get('m')?.[0]);
    let left = 1;
    const given = await runGraph(g, { doc: () => BLANK, state: new Map(), over: () => left-- <= 0 });
    expect(given.outputs.size).toBeLessThan(3);
  });
});

const ASKING = graph(
  [
    ['n', 'p.getnumber', { text: '3', min: 1, max: 20, settings: { prompt: 'Radius' } }, [0, 200]],
    ['at', 'p.getpoint', { settings: { prompt: 'Middle' } }, [0, 0]],
    ['c', 'circle', {}, [200, 0]],
    ['b', 'p.bake', {}, [400, 0]],
    ['say', 'p.print', {}, [400, 200]],
    ['box', 'box', {}, [400, 400]],
  ],
  ['n.N > c.R', 'at.P > c.P', 'c.C > b.G', 'n.N > say.T'],
);
/** Plays a graph on a desk as the command does, with these answers typed. */
async function played(d: Desk, g: PlacedGraph, line: string, answers = {}): Promise<Awaited<ReturnType<typeof playGraph>>> {
  let out: Awaited<ReturnType<typeof playGraph>> | null = null;
  d.session.queue.push(...line.split(' ').filter(Boolean));
  out = await playGraph(d.session.ui, g, answers);
  return out;
}

describe('a graph played as a command', () => {
  it('knows which components ask, and by what name', () => {
    expect(ASKING.nodes.filter(asksFor).map((n) => promptOf(n))).toEqual(['Radius', 'Middle']);
  });
  it('takes answers given beforehand, adds only what is wired to a Context Bake, and says what is to be printed', async () => {
    const d = desk();
    const r = await played(d, ASKING, '', { n: 7, at: '5,6,0' });
    expect(r.problems).toEqual([]);
    expect(r.said).toEqual(['7']);
    expect(r.made).toHaveLength(1);
    const c = r.made[0]?.curve;
    expect(Math.min(...(c?.points.map((p) => p[0]) ?? []))).toBeCloseTo(-2, 9);
    // Without a Context Bake it is what the last components make.
    const plain: PlacedGraph = { nodes: ASKING.nodes.filter((n) => n.id !== 'b'), edges: ASKING.edges.filter((e) => e.to.node !== 'b') };
    expect((await played(d, plain, '', { n: 2, at: '0,0,0' })).made.map((o) => o.kind).sort()).toEqual(['brep', 'curve']);
  });
  it('says what went wrong by the names of the components', async () => {
    const bad = graph(
      [
        ['x', 'expr', { text: 'x+' }],
        ['v', 'slider', slider(1)],
      ],
      ['v.N > x.x'],
    );
    expect((await played(desk(), bad, '')).problems.join('\n')).toMatch(/^Expression: /);
  });
});

describe('what values look like and become', () => {
  const RED: Value = { t: 'shown', v: { t: 'pt', p: [1, 2, 3] } as Value, colour: '#ff0000ff', user: { part: '7' } } as Value;
  it('draws planes, boxes, groups and what is wrapped in a colour', () => {
    expect(looksOfValue(4)).toEqual([]);
    const plane = looksOfValue({ t: 'plane', o: [1, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, 2)[0];
    expect(plane?.lines[0]?.[0]).toEqual([-1, -2, 0]);
    expect(looksOfValue(RED)[0]?.colour).toBe('#ff0000');
    const both = looksOfValue({ t: 'group', items: [RED, { t: 'line', a: [0, 0, 0], b: [1, 0, 0] }] } as Value);
    expect(both).toHaveLength(2);
    expect(both[1]?.colour).toBeUndefined();
  });
  it('bakes them: a box as a solid, a group grouped, colour and text kept', async () => {
    const ask = <X>(op: string, args: Record<string, unknown>) => occt<X>(op, args);
    const [box] = await objectsOfValue({ t: 'box', plane: { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, x: { a: 0, b: 1 }, y: { a: 0, b: 2 }, z: { a: 0, b: 3 } }, 'L', ask);
    expect(box?.kind).toBe('brep');
    const two = await objectsOfValue({ t: 'group', items: [RED, RED] } as Value, 'L', ask);
    expect(two.map((o) => [o.kind, o.layer, o.colour, o.user?.part])).toEqual([
      ['point', 'L', '#ff0000', '7'],
      ['point', 'L', '#ff0000', '7'],
    ]);
    expect(two[0]?.group).toBeTruthy();
    expect(two[0]?.group).toBe(two[1]?.group);
  });
});

describe('where components stand', () => {
  it('spreads out what lies over one another and keeps what is left of what', () => {
    const boxes = Array.from({ length: 40 }, (_, i) => ({ x: (i % 8) * 90, y: Math.floor(i / 8) * 50, w: 150, h: 90 }));
    const at = spread(boxes);
    for (let i = 0; i < at.length; i++)
      for (let j = i + 1; j < at.length; j++) {
        const [a, b] = [at[i] as { x: number; y: number }, at[j] as { x: number; y: number }];
        expect(Math.abs(a.x - b.x) >= 150 || Math.abs(a.y - b.y) >= 90, `${i} and ${j}`).toBe(true);
      }
    for (let row = 0; row < 5; row++) for (let k = 1; k < 8; k++) expect((at[row * 8 + k] as { x: number }).x).toBeGreaterThan((at[row * 8 + k - 1] as { x: number }).x);
    // What has room already stays where it is.
    expect(
      spread([
        { x: 0, y: 0, w: 10, h: 10 },
        { x: 500, y: 0, w: 10, h: 10 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 500, y: 0 },
    ]);
    expect(sizeOf({ type: 'p.scribble', text: 'two\nlines', settings: { size: 10 } }, 0, 0)[1]).toBe(25);
  });

  it('gathers into a cluster whose ports are named by the components in it, boxes and all, and back again', async () => {
    const g: PlacedGraph = {
      ...graph(
        [
          ['s', 'slider', slider(3)],
          ['in', 'p.clusterin', { name: 'Side' }],
          ['m', 'mul'],
          ['out', 'p.clusterout', { name: 'Area' }],
          ['v', 'panel'],
        ],
        ['s.N > in.D', 'in.D > m.A', 'in.D > m.B', 'm.R > out.D', 'out.D > v.in'],
      ),
      groups: [
        { id: 'whole', name: 'All inside', colour: '#58a6ff', nodes: ['in', 'm'] },
        { id: 'part', name: 'Half in', colour: '#3fb950', nodes: ['out', 'v'] },
      ],
    };
    const made = makeCluster(g, new Set(['in', 'm', 'out']), 'Square', 'k');
    const node = made.nodes.find((n) => n.id === 'k');
    const def = node && defOf({ ...node.data, type: node.type });
    expect([def?.inputs.map((p) => p.nick), def?.outputs.map((p) => p.nick)]).toEqual([['Side'], ['Area']]);
    expect(made.groups).toEqual([{ id: 'part', name: 'Half in', colour: '#3fb950', nodes: ['v', 'k'] }]);
    expect(node?.data.cluster?.groups?.map((x) => x.id)).toEqual(['whole']);
    expect(only((await runGraph(made, { doc: () => BLANK, state: new Map() })).outputs.get('k'))).toEqual([9]);
    // The canvas keeps the boxes, whatever is done to it.
    expect(canvasGraph(made).groups).toEqual(made.groups);
    const back = explodeCluster(made, 'k', () => 'new');
    expect(back.nodes.map((n) => n.id).sort()).toEqual(['in', 'm', 'out', 's', 'v']);
    expect(back.groups?.map((x) => [x.id, [...x.nodes].sort()])).toEqual([
      ['part', ['in', 'm', 'out', 'v']],
      ['whole', ['in', 'm']],
    ]);
  });
});
