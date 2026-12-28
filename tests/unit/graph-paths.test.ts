/** Where results lie: the branches a graph's answers are laid out in, which follow Grasshopper's rules. */
import { beforeAll, describe, expect, it } from 'vitest';
import { type GraphNode, orderOf, type SolveContext, solveGraph, type Tree, type Wire } from '../../src/lib/nurbs/graph';
import { occt } from '../../src/lib/nurbs/occt';
import '../../src/lib/nurbs/graph-more';
import { loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);
const ctx: SolveContext = { lookup: () => null, occt: (op, args) => occt(op, args), script: async () => null };

const node = (id: string, type: string, data: Record<string, unknown> = {}): GraphNode => ({ id, data: { type, ...data } });
const wire = (from: string, to: string): Wire => ({
  from: { node: from.split('.')[0] as string, port: from.split('.')[1] as string },
  to: { node: to.split('.')[0] as string, port: to.split('.')[1] as string },
});
const panel = (id: string, text: string) => node(id, 'panel', { text });
const shown = (t: Tree | undefined) => (t ?? []).map((b) => `{${b.path.join(';')}}:${b.items.length}`).join(' ');

async function solve(nodes: GraphNode[], wires: Wire[]) {
  const s = await solveGraph(nodes, wires, ctx, orderOf(nodes, wires));
  return { at: (id: string, k = 0) => s.outputs.get(id)?.[k], error: (id: string) => s.errors.get(id) };
}

describe('the branches of a graph’s answers', () => {
  // Three circles of radius 1, 2 and 3, each divided into four.
  const circles = [panel('r', '1\n2\n3'), node('c', 'circle'), node('d', 'divide'), panel('n', '4')];
  const wires = [wire('r.out', 'c.R'), wire('c.C', 'd.C'), wire('n.out', 'd.N')];

  it('keeps the path of things given one by one, and gives each list a branch of its own', async () => {
    const s = await solve(circles, wires);
    expect(shown(s.at('c'))).toBe('{0}:3');
    expect(shown(s.at('d'))).toBe('{0;0}:4 {0;1}:4 {0;2}:4');
  });

  it('adds the level for a single item too, so that a graph goes on working when more come', async () => {
    const s = await solve([panel('r', '1'), ...circles.slice(1)], wires);
    expect(shown(s.at('d'))).toBe('{0;0}:4');
  });

  it('adds none where a component takes nothing but whole lists', async () => {
    const s = await solve([panel('r', '3\n1\n2'), node('s', 'sort')], [wire('r.out', 's.K')]);
    expect(shown(s.at('s'))).toBe('{0}:3');
  });

  it('gives a list for each list: a polyline through the points of each circle', async () => {
    const s = await solve([...circles, node('p', 'polyline')], [...wires, wire('d.P', 'p.V')]);
    expect(shown(s.at('p'))).toBe('{0;0}:1 {0;1}:1 {0;2}:1');
  });

  it('takes the paths of the input that goes deepest, and counts on past its end', async () => {
    // The points lie in {0;0}, {0;1}, {0;2}; the vectors in {0}: the moved points stay with the points.
    const s = await solve([...circles, panel('z', '0,0,5'), node('m', 'move')], [...wires, wire('d.P', 'm.G'), wire('z.out', 'm.T')]);
    expect(shown(s.at('m'))).toBe('{0;0}:4 {0;1}:4 {0;2}:4');
    // One deep branch against three shallow ones: the paths follow the deep one and count on.
    const t = await solve(
      [panel('a', '1'), node('g1', 'graft'), node('g2', 'graft'), panel('b', '10\n20\n30'), node('g3', 'graft'), node('add', 'add')],
      [wire('a.out', 'g1.T'), wire('g1.T', 'g2.T'), wire('b.out', 'g3.T'), wire('g2.T', 'add.A'), wire('g3.T', 'add.B')],
    );
    expect(shown(t.at('add'))).toBe('{0;0;0}:1 {0;0;1}:1 {0;0;2}:1');
  });

  it('gives rows and cuts branches of their own below the item they came from', async () => {
    const s = await solve([panel('n', '2'), node('p', 'planesrf'), node('d', 'divsrf')], [wire('p.S', 'd.S'), wire('n.out', 'd.U'), wire('n.out', 'd.V')]);
    expect(shown(s.at('d'))).toBe('{0;0;0}:3 {0;0;1}:3 {0;0;2}:3');
    expect(shown(s.at('d', 2))).toBe('{0;0;0}:3 {0;0;1}:3 {0;0;2}:3');
  });

  it('puts a null where one item fails, says so, and lets the rest stand', async () => {
    const s = await solve([panel('a', '1\nabc\n3'), panel('b', '1'), node('add', 'add')], [wire('a.out', 'add.A'), wire('b.out', 'add.B')]);
    expect(s.at('add')).toEqual([{ path: [0], items: [2, { t: 'null' }, 4] }]);
    expect(s.error('add')).toMatch(/^1 of 3 failed: /);
    // All of them failing is a failure of the component.
    const t = await solve([panel('a', 'x'), panel('b', '1'), node('add', 'add')], [wire('a.out', 'add.A'), wire('b.out', 'add.B')]);
    expect(t.error('add')).not.toMatch(/failed:/);
  });
});
