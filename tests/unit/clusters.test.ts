import { loadPyodide } from 'pyodide';
import { describe, expect, it } from 'vitest';
import '../../src/lib/nurbs/graph-more';
import {
  allComponents,
  type ComponentDef,
  defOf,
  explodeCluster,
  makeCluster,
  type NodeData,
  orderOf,
  type PlacedGraph,
  type PlacedNode,
  type SolveContext,
  solveGraph,
  type Tree,
  type Value,
} from '../../src/lib/nurbs/graph';
import { PYTHON_SETUP } from '../../src/studio/python-setup';

const node = (id: string, type: string, x: number, y: number, data: Partial<NodeData> = {}): PlacedNode => ({ id, type, x, y, data: { type, ...data } });
const wire = (from: string, to: string) => {
  const [fn, fp] = from.split('.') as [string, string];
  const [tn, tp] = to.split('.') as [string, string];
  return { from: { node: fn, port: fp }, to: { node: tn, port: tp } };
};
const ctx: SolveContext = {
  lookup: () => null,
  occt: async () => {
    throw new Error('no solids in this test');
  },
  script: async () => null,
};
async function solve(graph: PlacedGraph, context: SolveContext = ctx) {
  const nodes = graph.nodes.map((n) => ({ id: n.id, data: { ...n.data, type: n.type } }));
  return solveGraph(nodes, graph.edges, context, orderOf(nodes, graph.edges));
}
const items = (trees: readonly Tree[] | undefined, output = 0): Value[] => (trees?.[output] ?? []).flatMap((b) => [...b.items]);

/** Two sliders, (a + b) × a, and a panel that shows the result. */
const GRAPH: PlacedGraph = {
  nodes: [node('a', 'slider', 0, 0, { value: 3 }), node('b', 'slider', 0, 100, { value: 4 }), node('sum', 'add', 200, 40), node('times', 'mul', 400, 40), node('show', 'panel', 600, 40)],
  edges: [wire('a.N', 'sum.A'), wire('b.N', 'sum.B'), wire('sum.R', 'times.A'), wire('a.N', 'times.B'), wire('times.R', 'show.in')],
};

describe('clusters', () => {
  it('orders a graph so that every component follows what feeds it, rings last', () => {
    expect(orderOf(GRAPH.nodes, GRAPH.edges)).toEqual(['a', 'b', 'sum', 'times', 'show']);
    const ring = [wire('x.R', 'y.A'), wire('y.R', 'x.A')];
    expect(orderOf([{ id: 'x' }, { id: 'y' }, { id: 'z' }], ring)).toEqual(['z', 'x', 'y']);
  });

  it('gathers components into one that gives the same answers, and puts them back', async () => {
    const before = await solve(GRAPH);
    expect(items(before.outputs.get('show'))).toEqual([21]);

    const gathered = makeCluster(GRAPH, new Set(['sum', 'times']), 'Sum times first', 'c1');
    expect(gathered.nodes.map((n) => n.id)).toEqual(['a', 'b', 'show', 'c1']);
    const c = gathered.nodes[3] as PlacedNode;
    expect([c.type, c.x, c.y, c.data.name]).toEqual(['cluster', 300, 40, 'Sum times first']);
    // One input for each place a wire came from: slider a feeds two inputs inside through one port.
    expect(c.data.cluster?.ins).toEqual([
      {
        nick: 'A',
        name: 'A',
        targets: [
          { node: 'sum', port: 'A' },
          { node: 'times', port: 'B' },
        ],
      },
      { nick: 'B', name: 'B', targets: [{ node: 'sum', port: 'B' }] },
    ]);
    expect(c.data.cluster?.outs).toEqual([{ nick: 'R', name: 'Result', node: 'times', port: 'R' }]);
    expect(gathered.edges).toEqual([wire('a.N', 'c1.A'), wire('b.N', 'c1.B'), wire('c1.R', 'show.in')]);
    const def = defOf(c.data);
    expect([def?.name, def?.inputs.map((p) => p.nick), def?.outputs.map((p) => p.nick)]).toEqual(['Sum times first', ['A', 'B'], ['R']]);
    expect(def?.help).toBe('A cluster: 2 components gathered into one.');

    const inside = await solve(gathered);
    expect(items(inside.outputs.get('show'))).toEqual([21]);
    expect(inside.errors.size).toBe(0);

    // A cluster inside a cluster.
    const nested = makeCluster(gathered, new Set(['c1', 'b']), 'Outer', 'c2');
    expect((nested.nodes.find((n) => n.id === 'c2') as PlacedNode).data.cluster?.ins.map((p) => p.nick)).toEqual(['A']);
    expect(items((await solve(nested)).outputs.get('show'))).toEqual([21]);

    let n = 0;
    const back = explodeCluster(
      explodeCluster(nested, 'c2', () => `x${++n}`),
      'c1',
      () => `x${++n}`,
    );
    expect(back.nodes.map((x) => x.id).sort()).toEqual(['a', 'b', 'show', 'sum', 'times']);
    expect(back.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort()).toEqual(GRAPH.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort());
    expect(items((await solve(back)).outputs.get('show'))).toEqual([21]);
  });

  it('keeps the outputs of a cluster whose last component is wired to nothing, and gives new ids to a copy put back twice', async () => {
    const loose: PlacedGraph = { nodes: GRAPH.nodes.filter((n) => n.id !== 'show'), edges: GRAPH.edges.filter((e) => e.to.node !== 'show') };
    const gathered = makeCluster(loose, new Set(['sum', 'times']), '', 'c1');
    const c = gathered.nodes.find((n) => n.id === 'c1') as PlacedNode;
    expect(c.data.name).toBe('Cluster');
    expect(c.data.cluster?.outs.map((p) => `${p.node}.${p.port}`)).toEqual(['times.R']);
    expect(items((await solve(gathered)).outputs.get('c1'))).toEqual([21]);
    // The same cluster twice on one canvas: putting both back must not give two components one id.
    const twice: PlacedGraph = { nodes: [...gathered.nodes, { ...c, id: 'c9', x: 900 }], edges: gathered.edges };
    let n = 0;
    const back = explodeCluster(
      explodeCluster(twice, 'c1', () => `x${++n}`),
      'c9',
      () => `x${++n}`,
    );
    expect(new Set(back.nodes.map((x) => x.id)).size).toBe(back.nodes.length);
    expect(back.nodes).toHaveLength(6);
    expect(() => explodeCluster(GRAPH, 'sum', () => 'q')).toThrow('That is not a cluster.');
    expect(() => makeCluster(GRAPH, new Set(), 'x', 'c')).toThrow(/Mark the components/);
  });

  it('says outside what went wrong inside', async () => {
    const broken: PlacedGraph = {
      nodes: [node('t', 'panel', 0, 0, { text: 'not a number' }), node('root', 'sqrt', 200, 0), node('show', 'panel', 400, 0)],
      edges: [wire('t.out', 'root.x'), wire('root.y', 'show.in')],
    };
    const def = defOf({ type: 'sqrt' });
    const [input, output] = [def?.inputs[0]?.nick ?? 'x', def?.outputs[0]?.nick ?? 'y'];
    const fixed: PlacedGraph = { nodes: broken.nodes, edges: [wire(`t.out`, `root.${input}`), wire(`root.${output}`, 'show.in')] };
    const gathered = makeCluster(fixed, new Set(['root']), 'Root', 'c1');
    const solved = await solve(gathered);
    expect(solved.errors.get('c1')).toMatch(/^Inside the cluster, Square Root: Expected a number/);
  });
});

describe('the Python component', () => {
  it('runs Python on lists, hands back what is left in a and what was printed, and says where code went wrong', async () => {
    const py = await loadPyodide({ fullStdLib: false });
    py.runPython(PYTHON_SETUP);
    const run = py.globals.get('_studio_run') as (code: string, inputs: string) => string;
    const python: NonNullable<SolveContext['python']> = async (code, inputs) => {
      const answer = JSON.parse(run(code, JSON.stringify(inputs))) as { a?: unknown; out?: string; error?: string };
      if (answer.error !== undefined) throw new Error(answer.error);
      return { a: answer.a ?? null, out: answer.out ?? '' };
    };
    const constructPoint = allComponents().find((c) => c.name === 'Construct Point') as ComponentDef;
    const graph = (code: string): PlacedGraph => ({
      nodes: [node('n', 'panel', 0, 0, { text: '4\n9\n16' }), node('p', constructPoint.id, 0, 100), node('py', 'python', 200, 0, { code })],
      edges: [wire('n.out', 'py.x'), wire(`p.${constructPoint.outputs[0]?.nick}`, 'py.y')],
    });
    const withPython = { ...ctx, python };
    const solved = await solve(graph('import math\nprint("got", len(x))\na = [math.sqrt(float(v)) for v in x]'), withPython);
    expect(solved.errors.size).toBe(0);
    expect(items(solved.outputs.get('py'), 0)).toEqual([2, 3, 4]);
    expect(items(solved.outputs.get('py'), 1)).toEqual(['got 3']);
    // A point is a tuple of three numbers, in and out; lists stay lists, sets and lists within lists come out flat, None and NaN are nothing.
    const shapes = await solve(
      graph('a = [(1.0, 2.0, 3.5), {"positions": [0,0,0, 1,0,0, 0,1,0], "indices": [0,1,2]}, {3, 1, 2}, float("nan"), None, True, "text", type(y[0]).__name__, y[0], [7, 8, 9]]'),
      withPython,
    );
    const [point, mesh, ...rest] = items(shapes.outputs.get('py'), 0);
    expect(point).toEqual({ t: 'pt', p: [1, 2, 3.5] });
    expect(mesh).toMatchObject({ t: 'mesh', m: { indices: [0, 1, 2] } });
    expect(rest).toEqual([1, 2, 3, true, 'text', 'tuple', { t: 'pt', p: [0, 0, 0] }, 7, 8, 9]);
    // Nothing left in a is nothing out, not an error.
    expect(items((await solve(graph('b = 1'), withPython)).outputs.get('py'), 0)).toEqual([]);
    expect((await solve(graph('a = 1\nb = undefined_name + 1'), withPython)).errors.get('py')).toBe("Line 2: NameError: name 'undefined_name' is not defined");
    expect((await solve(graph('a = (1,\nb = 2'), withPython)).errors.get('py')).toMatch(/^Line 1: /);
    expect((await solve(graph('def f():\n    return 1 / 0\na = f()'), withPython)).errors.get('py')).toBe('Line 2: ZeroDivisionError: division by zero');
    // Without Python at hand the component says so.
    expect((await solve(graph('a = 1'))).errors.get('py')).toBe('Python cannot run here.');
  }, 120_000);
});
