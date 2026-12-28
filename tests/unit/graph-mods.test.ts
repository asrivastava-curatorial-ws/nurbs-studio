/** What a port does to its data by itself, components switched off, and what a Grasshopper file says of both. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import '../../src/lib/nurbs/graph-more';
import { polyline } from '../../src/lib/nurbs/core';
import { definitionOf, type GhObject, type GhParam, readGhFile } from '../../src/lib/nurbs/gh-file';
import { graphFromGh, sayReport } from '../../src/lib/nurbs/gh-import';
import { type GraphNode, type NodeData, orderOf, type PortMods, type SolveContext, shapeTree, solveGraph, type Tree, valueOfLine, type Wire } from '../../src/lib/nurbs/graph';
import { occt } from '../../src/lib/nurbs/occt';
import { loadOcct, nodeScripts } from './helpers';

beforeAll(loadOcct, 60_000);
const ctx: SolveContext = { lookup: () => null, occt: (op, args) => occt(op, args), script: async () => null, state: new Map() };
const node = (id: string, type: string, more: Partial<NodeData> = {}): GraphNode => ({ id, data: { type, ...more } });
const wire = (text: string): Wire => {
  const [from, to] = text.split(' > ').map((p) => p.split('.')) as [[string, string], [string, string]];
  return { from: { node: from[0], port: from[1] }, to: { node: to[0], port: to[1] } };
};
const solve = async (nodes: GraphNode[], wires: string[]) => {
  const all = wires.map(wire);
  return solveGraph(nodes, all, ctx, orderOf(nodes, all));
};
const T = (...branches: [number[], (number | string | boolean)[]][]): Tree => branches.map(([path, items]) => ({ path, items }));
const shaped = (t: Tree, m: PortMods) => shapeTree(t, m).map((b) => [b.path.join(';'), b.items]);

describe('what a port does to its data', () => {
  it('flattens, grafts, simplifies and turns round', () => {
    const t = T(
      [
        [0, 0],
        [1, 2],
      ],
      [[0, 1], [3]],
    );
    expect(shaped(t, { flatten: true })).toEqual([['0', [1, 2, 3]]]);
    expect(shaped(t, { graft: true })).toEqual([
      ['0;0;0', [1]],
      ['0;0;1', [2]],
      ['0;1;0', [3]],
    ]);
    expect(shaped(t, { simplify: true })).toEqual([
      ['0', [1, 2]],
      ['1', [3]],
    ]);
    expect(shaped(t, { reverse: true })).toEqual([
      ['0;0', [2, 1]],
      ['0;1', [3]],
    ]);
    expect(shaped(T([[0], [1, 2]]), { graft: true, simplify: true })).toEqual([
      ['0', [1]],
      ['1', [2]],
    ]);
  });
  it('puts a formula over numbers, reads degrees and turns yes to no', () => {
    expect(shaped(T([[0], [1, 2, 'x']]), { expression: 'x * 2 + 1' })).toEqual([['0', [3, 5, 'x']]]);
    expect(shaped(T([[0], [180]]), { degrees: true })).toEqual([['0', [Math.PI]]]);
    expect(shaped(T([[0], [true, false, 3]]), { invert: true })).toEqual([['0', [false, true, 3]]]);
    expect(shapeTree([{ path: [0], items: [{ t: 'vec', v: [0, 0, 5] }] }], { unitize: true })).toEqual([{ path: [0], items: [{ t: 'vec', v: [0, 0, 1] }] }]);
    const c = polyline([
      [0, 0, 0],
      [7, 0, 0],
    ]);
    expect(shapeTree([{ path: [0], items: [{ t: 'crv', c: { ...c, knots: c.knots.map((k) => k * 9) } }] }], { reparameterize: true })[0]?.items[0]).toMatchObject({ c: { knots: [0, 0, 1, 1] } });
  });
  it('reads values typed into a port', () => {
    expect(['12', '-1.5e2', 'true', 'No', '1, 2, 3', '{4,5}', '0 to 10', 'hello'].map(valueOfLine)).toEqual([
      12,
      -150,
      true,
      false,
      { t: 'pt', p: [1, 2, 3] },
      { t: 'pt', p: [4, 5, 0] },
      { t: 'dom', a: 0, b: 10 },
      'hello',
    ]);
  });
});

describe('ports and switches in a graph', () => {
  it('uses values kept in a port while nothing is wired into it', async () => {
    const kept = { mods: { 'in:A': { kept: '1\n2\n3', expression: 'x * 10' }, 'in:B': { kept: '5' } } };
    expect((await solve([node('a', 'add', kept)], [])).outputs.get('a')?.[0]).toEqual([{ path: [0], items: [15, 25, 35] }]);
    const wired = await solve([node('n', 'slider', { value: 7 }), node('a', 'add', kept)], ['n.N > a.A']);
    expect(wired.outputs.get('a')?.[0]).toEqual([{ path: [0], items: [75] }]);
  });
  it('does to outputs what they are set to', async () => {
    const done = await solve([node('s', 'series', { mods: { 'in:C': { kept: '3' }, 'out:S': { graft: true, reverse: true } } })], []);
    expect(done.outputs.get('s')?.[0]?.map((b) => b.items)).toEqual([[0], [1], [2]]);
  });
  it('lays results out by the port marked principal', async () => {
    const nodes = [node('p', 'panel', { text: '1\n2', mods: { 'out:out': { graft: true } } }), node('q', 'panel', { text: '5' }), node('a', 'add')];
    const paths = async (mods: NodeData['mods']) => {
      const all = [...nodes.slice(0, 2), node('a', 'add', mods ? { mods } : {})];
      return (await solve(all, ['p.out > a.A', 'q.out > a.B'])).outputs.get('a')?.[0]?.map((b) => b.path.join(';'));
    };
    expect(await paths(undefined)).toEqual(['0;0', '0;1']);
    expect(await paths({ 'in:B': { principal: true } })).toEqual(['0', '1']);
  });
  it('leaves out what is switched off', async () => {
    const done = await solve([node('n', 'slider', { value: 7, off: true }), node('a', 'add', { mods: { 'in:A': { kept: '1' }, 'in:B': { kept: '2' } } })], ['n.N > a.A']);
    expect(done.outputs.has('n')).toBe(false);
    expect(done.outputs.get('a')?.[0]).toEqual([]);
  });
});

/** A parameter of a file, nothing set in it. */
const param = (nick: string, more: Partial<GhParam> = {}): GhParam => ({
  instance: `i-${nick}`,
  name: nick,
  nick,
  sources: [],
  values: [],
  left: 0,
  mapping: 0,
  reverse: false,
  simplify: false,
  access: 0,
  ...more,
});
const object = (name: string, inputs: GhParam[], outputs: GhParam[], more: Partial<GhObject> = {}): GhObject => ({
  guid: '00000000-0000',
  name,
  nick: name,
  instance: name,
  x: 0,
  y: 0,
  inputs,
  outputs,
  floating: null,
  hidden: false,
  enabled: true,
  ...more,
});
const brought = (objects: GhObject[]) => {
  let k = 0;
  return graphFromGh({ name: 'test', version: '1', objects, libraries: [] }, () => `n${k++}`);
};

describe('what comes from a Grasshopper file', () => {
  it('keeps what the ports were set to, and what was switched off', () => {
    const { graph } = brought([
      object('Construct Point', [param('X', { mapping: 2, expression: 'x+1' }), param('Y', { degrees: true }), param('Z')], [param('Pt', { mapping: 1, simplify: true })], { enabled: false }),
    ]);
    expect(graph.nodes[0]?.data).toEqual({ type: 'pt', off: true, mods: { 'in:X': { graft: true, expression: 'x+1' }, 'in:Y': { degrees: true }, 'out:Pt': { flatten: true, simplify: true } } });
  });
  it('gives a component as many ports as it had there', () => {
    const { graph } = brought([
      object(
        'Merge',
        ['D1', 'D2', 'D3', 'D4'].map((n) => param(n)),
        [param('R')],
      ),
      object(
        'Expression',
        ['r', 'h'].map((n) => param(n)),
        [param('R')],
        { expression: 'pi*r^2*h' },
      ),
      object(
        'Weave',
        ['P', '0', '1', '2'].map((n) => param(n)),
        [param('W')],
      ),
    ]);
    expect(graph.nodes.map((n) => n.data)).toEqual([
      { type: 'merge', grown: 4 },
      { type: 'expr', grown: 2, settings: { names: 'r, h' }, text: 'pi*r^2*h' },
      { type: 'weave', grown: 3 },
    ]);
  });
  it('makes a script of the lines C# and Visual Basic components keep, and runs it', async () => {
    const { graph } = brought([
      object('C# Script', [param('pts', { access: 1, values: [[{ point: [0, 0, 0] }, { point: [3, 4, 0] }]] }), param('k', { values: [[2]] })], [param('out'), param('A')], {
        code: '    var c = new PolylineCurve(pts.Cast<Point3d>());\n    A = Twice(c.GetLength()) * k;\n',
        additional: 'double Twice(double x) { return 2 * x; }',
      }),
      object('VB Script', [param('x', { values: [[3]] })], [param('A')], { code: 'A = x + 1' }),
      object('GhPython Script', [param('x', { values: [[7]] })], [param('a'), param('b')], { code: 'print x\na = x / 2\nb = [x, x]' }),
      object('Whatever it was called', [param('x', { values: [[7]] })], [param('a')], { code: 'a = x / 2', language: '*.*.python 3.*' }),
    ]);
    expect(graph.nodes.filter((n) => n.type.startsWith('s.')).map((n) => n.type)).toEqual(['s.csharp', 's.vb', 's.ghpython', 's.python3']);
    const nodes = graph.nodes.map((n) => ({ id: n.id, data: n.data }));
    const run = await nodeScripts();
    const done = await solveGraph(nodes, graph.edges, { ...ctx, pythonScript: run }, orderOf(nodes, graph.edges));
    const of = (type: string) => done.outputs.get(graph.nodes.find((n) => n.type === type)?.id ?? '')?.map((t) => t.flatMap((b) => b.items));
    expect([...done.errors.values()]).toEqual([]);
    expect(of('s.csharp')?.[1]).toEqual([20]);
    expect(of('s.vb')?.[1]).toEqual([4]);
    expect(of('s.ghpython')).toEqual([['7'], [3], [7, 7]]);
    expect(of('s.python3')?.[1]).toEqual([3.5]);
  }, 60_000);

  const samples = process.env.GH_SAMPLES ?? '';
  it.skipIf(!samples)('finds a component here for what real definitions use', () => {
    const said = readdirSync(samples)
      .filter((f) => /\.ghx?$/i.test(f))
      .map((f) => {
        let k = 0;
        const { report } = graphFromGh(definitionOf(readGhFile(new Uint8Array(readFileSync(join(samples, f))))), () => `n${k++}`);
        return `${f}: ${sayReport(f, report)} [${report.unknown.map(([n, c]) => `${n}×${c}`).join(', ')}]`;
      });
    if (process.env.GH_SHOW) throw new Error(`\n${said.join('\n')}`);
    expect(said.length).toBeGreaterThan(0);
  });
});
