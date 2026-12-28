import { beforeAll, describe, expect, it } from 'vitest';
import { type NodeData, orderOf, type PlacedGraph, solveGraph, type Value } from '../../src/lib/nurbs/graph';
import { graphIn, upgradeGraph } from '../../src/lib/nurbs/graph-upgrade';
import { occt } from '../../src/lib/nurbs/occt';
import '../../src/lib/nurbs/graph-more';
import { loadOcct } from './helpers';

beforeAll(async () => {
  await loadOcct();
}, 60_000);

const at = (id: string, data: NodeData) => ({ id, type: data.type, x: 0, y: 0, data });
const wire = (s: string) => {
  const [a, b] = s.split(' > ').map((e) => e.split('.')) as [[string, string], [string, string]];
  return { from: { node: a[0], port: a[1] }, to: { node: b[0], port: b[1] } };
};
const solve = async (g: PlacedGraph) => {
  const nodes = g.nodes.map((n) => ({ id: n.id, data: { ...n.data, type: n.type } }));
  const r = await solveGraph(nodes, g.edges, { lookup: () => null, occt, script: async () => null }, orderOf(nodes, g.edges));
  expect([...r.errors]).toEqual([]);
  return (id: string, k = 0) => r.outputs.get(id)?.[k]?.flatMap((b) => b.items) as Value[];
};

describe('graphs saved while ports had other names', () => {
  it('leads every wire to the port that took the place of the old one', async () => {
    const old: PlacedGraph = {
      nodes: [
        at('a', { type: 'slider', value: 2 }),
        at('b', { type: 'slider', value: 0.25 }),
        at('c', { type: 'slider', value: 0.75 }),
        at('m', { type: 'merge' }),
        at('p', { type: 'pt' }),
        at('s', { type: 'sphere' }),
        at('v', { type: 'volume' }),
        at('v1', { type: 'unitx' }),
        at('v2', { type: 'unity' }),
        at('sum', { type: 'vadd' }),
        at('mv', { type: 'move' }),
        at('sheet', { type: 'planesrf' }),
        at('e', { type: 'evalsrf' }),
      ],
      edges: [
        'a.N > m.D',
        'b.N > m.D',
        'c.N > m.D',
        'a.N > p.X',
        'p.Pt > s.C',
        'a.N > s.R',
        's.S > v.B',
        'v1.V > sum.A',
        'v2.V > sum.B',
        'p.Pt > mv.G',
        'sum.R > mv.T',
        'sheet.S > e.S',
        'b.N > e.u',
        'c.N > e.v',
      ].map(wire),
    };
    const now = upgradeGraph(old);
    const give = await solve(now);
    expect(give('m')).toEqual([2, 0.25, 0.75]);
    expect((give('v')[0] as number) / ((4 / 3) * Math.PI * 8)).toBeCloseTo(1, 3);
    expect(give('mv')).toEqual([{ t: 'pt', p: [3, 1, 0] }]);
    expect(give('e')).toHaveLength(1);
    // Nothing is changed a second time, or in a graph that needs nothing.
    expect(upgradeGraph(now)).toBe(now);
  });

  it('gives the area a component of its own', async () => {
    const now = upgradeGraph({
      nodes: [at('s', { type: 'sphere' }), at('v', { type: 'volume' }), at('q', { type: 'panel' })],
      edges: ['s.S > v.B', 'v.A > q.in'].map(wire),
    });
    const give = await solve(now);
    expect((give('q')[0] as number) / (4 * Math.PI)).toBeCloseTo(1, 3);
  });

  it('goes into clusters, and into graphs saved by themselves or with a model', () => {
    const inside = {
      nodes: [at('w', { type: 'weave' }), at('t', { type: 'vadd' })],
      edges: [],
      ins: [{ nick: 'A', name: 'A', targets: [{ node: 'w', port: 'A' }] }],
      outs: [{ nick: 'V', name: 'V', node: 't', port: 'R' }],
    };
    const g = graphIn({ graph: { nodes: [at('k', { type: 'cluster', cluster: inside })], edges: [] } });
    expect(g?.nodes[0]?.data.cluster).toMatchObject({ ins: [{ targets: [{ node: 'w', port: '0' }] }], outs: [{ node: 't', port: 'V' }] });
    expect(graphIn({ objects: [] })).toBeNull();
    expect(graphIn(null)).toBeNull();
  });
});
