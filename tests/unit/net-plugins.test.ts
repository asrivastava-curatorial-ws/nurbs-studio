/**
 * Plugins made for Rhino and Grasshopper: the two compiled in fixtures/net are added through the
 * plugin host as files are, and used as a person would: components in a graph, commands typed.
 */
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { handle } from '../../src/automation/api';
import { Driver, unseenHost } from '../../src/automation/driver';
import { type JobIo, runJob } from '../../src/automation/job';
import { polyline, type Vec3 } from '../../src/lib/nurbs/core';
import { allComponents, COMPONENT_BY_ID, defOf, type NodeData, orderOf, type Solution, solveGraph, type Tree, type Value } from '../../src/lib/nurbs/graph';
import type { MenuItem } from '../../src/lib/nurbs/net/il/hollow';
import { occt } from '../../src/lib/nurbs/occt';
import { encodePng, toBase64 } from '../../src/lib/nurbs/png';
import { COMMAND_BY_NAME, findCommands } from '../../src/studio/commands';
import { graphContext, runGraph } from '../../src/studio/graph-run';
import { isNetPlugin, netDrawn, netKept, netLook, netMenu, netPrinted, pluginsIn } from '../../src/studio/net-plugins';
import { PluginHost } from '../../src/studio/plugins';
import { reachOf } from '../../src/studio/reach';
import { Session } from '../../src/studio/session';
import { desk, loadOcct } from './helpers';

const here = new URL('./fixtures/net/', import.meta.url);
const file = (name: string) => ({ name, bytes: new Uint8Array(readFileSync(new URL(name, here))) });
const EXHIBITS = ['Exhibits.gha', 'Exhibits.Shapes.dll'].map(file);
const TOOLS = [file('Tools.rhp')];
const G = 'gha:5a0b7f0e-0001-4c1e-9f00-00000000000';
const [GEAR, ALONG, SUMS, STEPS, PRODUCT, CROSS] = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => G + x) as [string, string, string, string, string, string];

beforeAll(loadOcct, 60_000);

const made: PluginHost[] = [];
const fresh = () => {
  const d = desk();
  const plugins = new PluginHost(d.session);
  made.push(plugins);
  return { d, plugins };
};
afterEach(async () => {
  for (const p of made.splice(0)) for (const x of p.list()) await p.remove(x.id);
});

const one = (...items: Value[]): Tree => [{ path: [0], items }];
/** Solves one component by itself with trees put into its inputs. */
async function solve(
  d: ReturnType<typeof desk>,
  data: NodeData,
  given: Record<string, Tree>,
  state = new Map<string, unknown>(),
): Promise<{ outs: readonly Tree[]; error: string | undefined; solution: Solution }> {
  const nodes = [{ id: 'n', data: { ...data, own: { ...data.own, ...given } } }];
  const solution = await solveGraph(nodes, [], graphContext({ doc: () => d.session.doc, state }), orderOf(nodes, []));
  return { outs: solution.outputs.get('n') ?? [], error: solution.errors.get('n'), solution };
}
const items = (t: Tree | undefined): Value[] => (t ?? []).flatMap((b) => b.items);

describe('files of plugins', () => {
  it('knows them by their names, alone and in packages', () => {
    expect(['a.gha', 'A.RHP', 'b.yak', 'c.zip', 'd.rhi'].every(isNetPlugin)).toBe(true);
    expect(isNetPlugin('a.js') || isNetPlugin('a.dll')).toBe(false);
  });

  it('takes the newest .NET of a package that has several, each with the libraries beside it', () => {
    const lib = new Uint8Array([1]);
    const zip = zipSync({
      'net48/X.gha': new Uint8Array([48]),
      'net48/L.dll': lib,
      'net7.0/X.gha': new Uint8Array([70]),
      'net7.0/L.dll': lib,
      'net7.0/M.dll': lib,
      'manifest.yml': new Uint8Array([0]),
      'docs/readme.txt': new Uint8Array([0]),
    });
    const sets = pluginsIn([{ name: 'x-1.0.yak', bytes: zip }]);
    expect(sets.map((s) => [s.name, s.main.bytes[0], s.beside.map((b) => b.name)])).toEqual([['X.gha', 70, ['L.dll', 'M.dll']]]);
    expect(() => pluginsIn([{ name: 'broken.zip', bytes: new Uint8Array([1, 2, 3]) }])).toThrow('broken.zip cannot be unpacked.');
    expect(pluginsIn([{ name: 'only.dll', bytes: lib }])).toEqual([]);
  });

  it('says so when there is no plugin in what was chosen, and when a file is none', async () => {
    const { plugins } = fresh();
    await expect(plugins.addFiles([{ name: 'L.dll', bytes: new Uint8Array([1]) }])).rejects.toThrow('There is no plugin in that');
    const [info] = await plugins.addFiles([{ name: 'Fake.gha', bytes: new TextEncoder().encode('this is no plugin at all') }]);
    expect(info?.error).toBeTruthy();
    expect(info?.components).toEqual([]);
  });
});

describe('a Grasshopper plugin', () => {
  it('says what it is and offers its components, and takes them away again', async () => {
    const { plugins } = fresh();
    const [info] = await plugins.addFiles(EXHIBITS);
    expect(info).toMatchObject({
      id: 'exhibits-gha',
      name: 'Exhibits',
      version: '1.2',
      author: 'NURBS Studio',
      about: 'Small parts of exhibits, for the tests.',
      made: 'Grasshopper',
      enabled: true,
      commands: [],
      lacks: [],
    });
    expect(info?.error).toBeUndefined();
    expect(info?.components.map((c) => c.name).sort()).toEqual(['Branch Sums', 'Gear Outline', 'Heights File', 'Model Cross', 'Object Names', 'Picture Row', 'Product', 'Sort Along', 'Steps']);
    const gear = COMPONENT_BY_ID.get(GEAR);
    expect(gear).toMatchObject({ name: 'Gear Outline', category: 'Plugins', shelf: 'Exhibits › Shapes', help: 'The outline of a gear with straight teeth.' });
    expect(gear?.inputs.map((p) => [p.nick, p.kind, p.access])).toEqual([
      ['P', 'plane', 'item'],
      ['N', 'integer', 'item'],
      ['M', 'number', 'item'],
    ]);
    await plugins.enable('exhibits-gha', false);
    expect(allComponents().some((c) => c.id === GEAR)).toBe(false);
    expect(plugins.list()[0]).toMatchObject({ enabled: false, components: [] });
    await plugins.enable('exhibits-gha', true);
    expect(allComponents().some((c) => c.id === GEAR)).toBe(true);
    await plugins.remove('exhibits-gha');
    expect(allComponents().some((c) => c.id === GEAR)).toBe(false);
    expect(plugins.list()).toEqual([]);
  });

  it('is kept with its libraries, and started again from what was kept', async () => {
    const { plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    const kept = JSON.parse(JSON.stringify(plugins.stored()));
    await plugins.remove('exhibits-gha');
    const later = fresh();
    await later.plugins.restore(kept);
    const r = await solve(later.d, { type: GEAR }, { N: one(10), M: one(2) });
    expect(items(r.outs[1])).toEqual([10]);
  });

  it('works single things out, with values of its own, a warning and an error', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    const state = new Map<string, unknown>();
    const r = await solve(d, { type: GEAR }, {}, state);
    expect(r.error).toBeUndefined();
    const c = items(r.outs[0])[0] as { t: string; c: { points: Vec3[] } };
    expect(c.t).toBe('crv');
    expect(c.c.points).toHaveLength(49);
    expect(c.c.points[0]).toEqual([expect.closeTo(7, 9), expect.closeTo(0, 9), 0]);
    expect(items(r.outs[1])).toEqual([6]);
    expect(netLook(GEAR, { type: GEAR }, 'n').message).toBe('12 × 1.0');
    // One of two is wrong: the other is worked out all the same.
    const two = await solve(d, { type: GEAR }, { N: one(2, 20) });
    expect(two.error).toContain('A gear has at least three teeth.');
    expect(items(two.outs[1]).filter((x) => typeof x === 'number')).toEqual([10]);
  });

  it('works on lists and on whole trees', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    const pts = [
      [8, 1, 0],
      [2, -1, 0],
      [5, 0, 3],
    ].map((p): Value => ({ t: 'pt', p: p as unknown as Vec3 }));
    const line: Value = {
      t: 'crv',
      c: polyline([
        [0, 0, 0],
        [10, 0, 0],
      ]),
    };
    const r = await solve(d, { type: ALONG }, { P: one(...pts), C: one(line) });
    expect(r.error).toBeUndefined();
    expect(items(r.outs[1])).toEqual([1, 2, 0]);
    expect(items(r.outs[0])).toEqual([pts[1], pts[2], pts[0]]);
    const t = await solve(
      d,
      { type: SUMS },
      {
        N: [
          { path: [0, 1], items: [1, 2, 3] },
          { path: [0, 4], items: [10] },
        ],
      },
    );
    expect(t.outs[0]).toEqual([
      { path: [0, 1], items: [6] },
      { path: [0, 4], items: [10] },
    ]);
    expect(items(t.outs[1])).toEqual([4]);
  });

  it('is set by its own menu, and keeps that with the graph', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    const node: NodeData = { type: STEPS };
    expect(items((await solve(d, node, {})).outs[0])).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const entries = (n: NodeData): MenuItem[] => netMenu(STEPS, n, 'n').filter((m) => m.$n !== 'ToolStripSeparator');
    expect(entries(node).map((m) => [m.Text, m.Checked])).toEqual([
      ['By 1', true],
      ['By 2', false],
      ['By 3', false],
      ['Backwards', false],
    ]);
    entries(node)[2]?.PerformClick();
    entries(node)[3]?.PerformClick();
    const kept = netKept(STEPS, node, 'n');
    const after: NodeData = { type: STEPS, settings: { plugin: kept } };
    expect(items((await solve(d, after, {})).outs[0])).toEqual([6, 3, 0]);
    expect(netLook(STEPS, after, 'n').message).toBe('by 3');
    // What was kept is all that another component needs to be the same, in another place or on another day.
    const other = [{ id: 'other', data: after }];
    const again = await solveGraph(other, [], graphContext({ doc: () => d.session.doc, state: new Map() }), orderOf(other, []));
    expect(items(again.outputs.get('other')?.[0])).toEqual([6, 3, 0]);
    // And one that knows nothing of it (the graph taken back by Undo) begins as it did.
    expect(items((await solve(d, node, {})).outs[0])).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('is given more inputs, and fewer', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    let node: NodeData = { type: PRODUCT };
    const ports = () => defOf(node)?.inputs.map((p) => p.nick);
    const press = (what: RegExp) => {
      const all = (list: readonly MenuItem[]): MenuItem[] => list.flatMap((m) => [m, ...all((m.DropDownItems?.$a ?? []) as MenuItem[])]);
      const hit = all(netMenu(PRODUCT, node, 'n')).find((m) => what.test(m.Text));
      expect(hit, String(what)).toBeDefined();
      hit?.PerformClick();
      node = { type: PRODUCT, settings: { plugin: netKept(PRODUCT, node, 'n') } };
    };
    expect(ports()).toEqual(['A', 'B']);
    press(/add an input|insert/i);
    expect(ports()).toEqual(['A', 'B', 'C']);
    expect(items((await solve(d, node, { A: one(2), B: one(3), C: one(7) })).outs[0])).toEqual([42]);
    press(/take the last/i);
    expect(ports()).toEqual(['A', 'B']);
    expect(items((await solve(d, node, { A: one(2), B: one(3) })).outs[0])).toEqual([6]);
  });

  it('reads the model it stands in, and draws lines of its own', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    await d.type('Line 0,0,0 4,0,0', 'Line 0,3,0 4,3,0', 'Point 9,9,9');
    const r = await solve(d, { type: CROSS }, {});
    expect(r.error).toBeUndefined();
    expect(items(r.outs[1])).toEqual([2]);
    expect(items(r.outs[0])).toContain('Default');
    const drawn = netDrawn(CROSS, { type: CROSS }, 'n') as { t: string; colour?: string; v: { t: string; a: Vec3; b: Vec3 } }[];
    expect(drawn.map((x) => [x.colour, x.v.a, x.v.b])).toEqual([
      ['#ff0000', [-1, -1, -1], [5, 4, 1]],
      ['#ff0000', [-1, 4, -1], [5, -1, 1]],
    ]);
  });

  it('finds the model’s object that a thing of the graph came from', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    await d.type('Line 0,0,0 4,0,0', 'SetObjectName all Enter rail', 'Point 9,9,9', 'SelNone');
    const refs = d.objects().map((o) => o.id);
    const nodes = [
      { id: 'm', data: { type: 'ref', refs } as unknown as NodeData },
      { id: 'n', data: { type: 'gha:5a0b7f0e-0001-4c1e-9f00-000000000012' } },
    ];
    const edges = [{ id: 'e', from: { node: 'm', port: 'G' }, to: { node: 'n', port: 'G' } }];
    const r = await solveGraph(nodes, edges, graphContext({ doc: () => d.session.doc, state: new Map() }), orderOf(nodes, edges));
    expect([...r.errors.values()]).toEqual([]);
    expect(items(r.outputs.get('n')?.[0])).toEqual(['rail', { t: 'null' }]);
  });
});

describe('files within a plugin’s reach', () => {
  const [HEIGHTS, ROW] = ['gha:5a0b7f0e-0001-4c1e-9f00-000000000010', 'gha:5a0b7f0e-0001-4c1e-9f00-000000000011'] as const;
  const utf8 = (s: string) => new TextEncoder().encode(s);
  /** Runs a graph of a File Path with a file kept in it, wired to one component. */
  const withFile = async (d: ReturnType<typeof desk>, name: string, bytes: Uint8Array, type: string) => {
    const graph = {
      nodes: [
        { id: 'f', type: 'p.filepath', x: 0, y: 0, data: { type: 'p.filepath', file: { name, data: toBase64(bytes) } } },
        { id: 'c', type, x: 200, y: 0, data: { type } },
      ],
      edges: [{ id: 'e', from: { node: 'f', port: 'P' }, to: { node: 'c', port: 'P' } }],
    };
    d.session.setDoc((x) => ({ ...x, graph }) as never);
    return runGraph(graph as never, { doc: () => d.session.doc, state: new Map(), files: reachOf(d.session) });
  };

  it('are those chosen in the graph and those packed with it; what it writes is kept to be saved', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles([
      {
        name: 'exhibits.yak',
        bytes: zipSync({
          'Exhibits.gha': EXHIBITS[0]?.bytes as Uint8Array,
          'Exhibits.Shapes.dll': EXHIBITS[1]?.bytes as Uint8Array,
          'data/machine.txt': utf8('a small mill\n'),
          'notes.pdb': utf8('x'),
        }),
      },
    ]);
    const r = await withFile(d, 'heights.csv', utf8('# mm\r\n1.5\r\n2\r\n-0.25\r\n'), HEIGHTS);
    expect(r.errors.size).toBe(0);
    const outs = r.outputs.get('c') ?? [];
    expect(items(outs[0])).toEqual([1.5, 2, -0.25]);
    expect(items(outs[1])).toEqual(['heights.nc']);
    expect(items(outs[2])).toEqual(['a small mill']);
    const reach = reachOf(d.session);
    expect(reach.written().map((f) => [f.name, new TextDecoder().decode(f.bytes)])).toEqual([['heights.nc', 'G21\nG1 Z1.500\nG1 Z2.000\nG1 Z-0.250\nM30\n']]);
    expect(reach.news()).toHaveLength(1);
    expect(reach.news()).toHaveLength(0);
    // The rest of the computer stays out of reach.
    const nodes = [{ id: 'x', data: { type: HEIGHTS, own: { P: one('/etc/passwd') } } }];
    const no = await solveGraph(nodes, [], graphContext({ doc: () => d.session.doc, files: reach }), orderOf(nodes, []));
    expect(no.errors.get('x')).toBe('There is no passwd.');
  });

  it('can be pictures, looked into dot by dot', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(EXHIBITS);
    const rgba = new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255]);
    const r = await withFile(d, 'row.png', encodePng(3, 1, rgba), ROW);
    expect(r.errors.size).toBe(0);
    expect(items((r.outputs.get('c') ?? [])[0])).toEqual([0, 1, 0.5]);
  });

  it('are the same for a script in C#, and are offered when a graph is played as a command', async () => {
    const d = desk();
    const code = `void RunScript(List<double> x, ref object A, ref object B) {
  string name = Path.Combine("out", "sum.txt");
  File.WriteAllLines(name, x.Select(v => v.ToString()));
  Directory.CreateDirectory("out/more");
  A = File.ReadAllLines(name).Length + Directory.GetFiles("out", "*.txt").Length * 10 + Directory.GetDirectories("out").Length * 100;
  B = File.Exists("nowhere.txt");
}`;
    const nodes = [{ id: 'n', data: { type: 's.csharp', code, own: { x: one(1, 2.5) } } as unknown as NodeData }];
    const r = await solveGraph(nodes, [], graphContext({ doc: () => d.session.doc, files: reachOf(d.session) }), orderOf(nodes, []));
    expect([...r.errors.values()]).toEqual([]);
    expect(r.outputs.get('n')?.slice(1).map(items)).toEqual([[112], [false]]);
    expect(
      reachOf(d.session)
        .written()
        .map((f) => f.path),
    ).toEqual(['out/sum.txt']);
  });
});

describe('a Rhino plugin', () => {
  it('asks its questions, adds to the model, and says what it did', async () => {
    const { d, plugins } = fresh();
    const [info] = await plugins.addFiles(TOOLS);
    expect(info?.error).toBeUndefined();
    expect(info).toMatchObject({ id: 'tools-rhp', made: 'Rhino', components: [], lacks: [] });
    expect(info?.commands.map((c) => c.name).sort()).toEqual(['ExhibitBreaks', 'ExhibitFlip', 'ExhibitLengths', 'ExhibitPegs', 'ExhibitRing']);
    await d.type('ExhibitRing 5,5,0 Marks 4 12');
    const [ring] = d.objects('brep');
    expect(ring).toMatchObject({ name: 'ring', layer: 'Rings', colour: '#c81e3c', user: { 'made by': 'Tools' } });
    expect(d.objects('point')).toHaveLength(4);
    expect(d.objects('point')[0]?.point).toEqual([17, 5, 0]);
    expect(d.session.doc.layers.find((l) => l.name === 'Rings')?.colour).toBe('#ffa500');
    expect(d.session.log.join('\n')).toContain('A ring of 12 with 4 marks.');
    // Undo takes the whole command back in one step.
    await d.type('Undo');
    expect(d.objects()).toHaveLength(0);
    // The choice of a curve in place of a solid is remembered by nobody: it is asked each time.
    await d.type('ExhibitRing 0,0,0 As=Curve 12');
    expect(d.objects('curve')).toHaveLength(1);
    expect(d.objects('brep')).toHaveLength(0);
  });

  it('measures what is chosen, and remembers a number for the next time and the next start', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(TOOLS);
    await d.type('Line 0,0,0 3,4,0', 'Line 0,0,0 10,0,0', 'Point 1,1,1');
    await d.type('ExhibitLengths #1 #2 Enter');
    expect(d.session.log.join('\n')).toContain('2 curves, 15.00 long together (time 1).');
    await d.type('ExhibitLengths #1 Enter');
    expect(d.session.log.join('\n')).toContain('1 curves, 5.00 long together (time 2).');
    const kept = JSON.parse(JSON.stringify(plugins.stored()));
    await plugins.remove('tools-rhp');
    const later = fresh();
    await later.plugins.restore(kept);
    await later.d.type('Line 0,0,0 1,0,0', 'ExhibitLengths #1 Enter');
    expect(later.d.session.log.join('\n')).toContain('(time 3).');
  });

  it('makes a block once and puts it down again and again, with a note beside it', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(TOOLS);
    await d.type('ExhibitPegs', 'ExhibitPegs');
    expect(d.session.doc.blocks.map((b) => [b.name, b.about, b.objects.length])).toEqual([['Peg', 'A peg', 1]]);
    expect(d.objects('instance')).toHaveLength(4);
    expect(d.objects('note').map((o) => (o.note as { text?: string }).text)).toEqual(['pegs', 'pegs']);
  });

  it('changes what is there, and says when there was nothing to do', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(TOOLS);
    await d.type('Line 0,0,0 3,4,0', 'ExhibitFlip');
    expect(d.objects('curve')[0]?.curve?.points[0]).toEqual([3, 4, 0]);
    expect(d.objects()).toHaveLength(1);
    await d.type('SelAll', 'Delete', 'ExhibitFlip');
    expect(d.session.log.join('\n')).toContain('0 flipped.');
  });

  it('is called off without a trace, and what was done before a mistake can be taken back', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(TOOLS);
    const going = d.session.runLine('ExhibitRing');
    for (let i = 0; i < 200 && !d.session.ask; i++) await new Promise((r) => setTimeout(r, 1));
    expect(d.session.ask?.prompt).toContain('Centre of the ring');
    d.session.cancel();
    await going;
    expect(d.objects()).toHaveLength(0);
    expect(d.session.lastError).toBeFalsy();
    await d.session.runLine('ExhibitBreaks');
    await d.session.settled();
    expect(d.session.lastError).toMatch(/out of range|index/i);
    d.session.undo();
    expect(d.objects()).toHaveLength(0);
  });

  it('shows how its options are set, and takes them by name, by the beginning of a name, and with a value', async () => {
    const { d, plugins } = fresh();
    await plugins.addFiles(TOOLS);
    const going = d.session.runLine('ExhibitRing 0,0,0');
    const words = async (): Promise<readonly string[] | undefined> => {
      const was = d.session.ask;
      for (let i = 0; i < 200 && (!d.session.ask || d.session.ask === was); i++) await new Promise((r) => setTimeout(r, 1));
      const a = d.session.ask;
      return a && 'options' in a ? a.options : undefined;
    };
    for (let i = 0; i < 200 && d.session.ask?.prompt !== 'Radius'; i++) await new Promise((r) => setTimeout(r, 1));
    expect((d.session.ask as { options?: readonly string[] }).options).toEqual(['As=Solid', 'Marks=6']);
    d.session.submit('as');
    expect(await words()).toEqual(['As=Curve', 'Marks=6']);
    d.session.submit('Marks=3');
    expect(await words()).toEqual(['As=Curve', 'Marks=3']);
    // More than it takes: it asks for the number itself, with its limits.
    d.session.submit('Marks=99');
    await words();
    expect(d.session.ask).toMatchObject({ kind: 'number', min: 3, max: 24 });
    d.session.submit('5');
    expect(await words()).toEqual(['As=Curve', 'Marks=5']);
    d.session.submit('');
    await going;
    expect(d.objects('curve')).toHaveLength(1);
    expect(d.objects('point')).toHaveLength(5);
  });

  it('works beside a Grasshopper plugin, and a command of a name that is taken is left out', async () => {
    const { d, plugins } = fresh();
    d.session.addCommand({ name: 'ExhibitFlip', group: 'Plugins', help: 'One that was here before.', run: async (ui) => ui.message('the first') });
    const infos = await plugins.addFiles([...TOOLS, ...EXHIBITS]);
    expect(infos).toHaveLength(2);
    expect(infos.find((i) => i.made === 'Rhino')?.error).toBe('Left out, because commands of these names exist already: ExhibitFlip.');
    await d.type('ExhibitFlip');
    expect(d.session.log.join('\n')).toContain('the first');
    expect(items((await solve(d, { type: GEAR }, {})).outs[1])).toEqual([6]);
    expect(netPrinted()).toBe('');
  });
});

describe('plugins without the window', () => {
  const unseen = () => {
    let session: Session | null = null;
    session = new Session(
      COMMAND_BY_NAME,
      unseenHost(() => session),
      (op, args) => occt(op, args),
      findCommands,
    );
    const plugins = new PluginHost(session);
    made.push(plugins);
    return { driver: new Driver(session), plugins };
  };
  const told = (r: { body: Uint8Array }) => JSON.parse(new TextDecoder().decode(r.body)) as unknown;

  it('are added by the API from the bytes of a file or a package, and say what they lack', async () => {
    const { driver, plugins } = unseen();
    const ask = (method: string, target: string, body: Uint8Array = new Uint8Array()) => handle(driver, { method, target, type: 'application/octet-stream', body }, { version: '1.0.0', plugins });
    // Alone, without the library it was made with: the one component that asks for it says so.
    const alone = await ask('POST', '/v1/plugins?name=Exhibits.gha', EXHIBITS[0]?.bytes);
    expect(alone.status).toBe(200);
    expect(told(alone)).toMatchObject([{ id: 'exhibits-gha', madeFor: 'Grasshopper', lacks: { 'Gear Outline': ['the library Exhibits.Shapes'] } }]);
    // As a package that has the library too, in its place.
    const pack = zipSync(Object.fromEntries(EXHIBITS.map((f) => [`net48/${f.name}`, f.bytes])));
    const whole = await ask('POST', '/v1/plugins?name=exhibits-1.2.yak', pack);
    expect(told(whole)).toMatchObject([{ id: 'exhibits-gha', lacks: {} }]);
    expect(((told(whole) as { components: string[] }[])[0]?.components ?? []).length).toBe(9);
    // One with commands: they are typed at once.
    expect((await ask('POST', '/v1/plugins?name=Tools.rhp', TOOLS[0]?.bytes)).status).toBe(200);
    expect((await driver.run(['ExhibitRing 0,0,0 Marks=3 10'])).objects).toBe(4);
    expect((await ask('POST', '/v1/plugins?name=Empty.gha')).status).toBe(400);
    expect((await ask('POST', '/v1/plugins?name=Nothing.rhp', new Uint8Array([1, 2, 3]))).status).toBe(422);
    expect((await ask('DELETE', '/v1/plugins/tools-rhp')).status).toBe(200);
    expect((await driver.run(['ExhibitRing 0,0,0 10'])).ok).toBe(false);
  });

  it('are added for a run with the libraries that lie beside them', async () => {
    const { driver, plugins } = unseen();
    const files = [...EXHIBITS, ...TOOLS];
    const said: string[] = [];
    const io: JobIo = {
      read: async (i) => files[i]?.bytes ?? new Uint8Array(),
      write: async (i) => `/out/${i}`,
      stray: async (name) => name,
      print: (line) => void said.push(line),
    };
    const report = await runJob(
      driver,
      {
        mode: 'run',
        steps: [
          { kind: 'plugin', input: 0, name: 'Exhibits.gha', beside: [{ input: 1, name: 'Exhibits.Shapes.dll' }] },
          { kind: 'plugin', input: 2, name: 'Tools.rhp' },
          { kind: 'do', text: 'ExhibitPegs' },
          { kind: 'save', output: 0, name: 'pegs.nurbs.json' },
        ],
      },
      io,
      plugins,
    );
    expect(report.steps.map((x) => x.error)).toEqual([undefined, undefined, undefined, undefined]);
    expect(report.objects).toBe(3);
    expect(said.join('\n')).toContain('Added Exhibits: ');
    expect(said.join('\n')).toContain('Added Tools: ');
  });
});
