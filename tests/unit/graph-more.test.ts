/**
 * The second batch of graph components.  Every one is run on sample inputs chosen by what its
 * ports carry, and must answer without failing, with one output for each output port; a good
 * number are checked for the values they give as well.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { arc, circle, curveLength, type NurbsCurve, type NurbsSurface, planeSurface, polyline, type Vec3 } from '../../src/lib/nurbs/core';
import { allComponents, type Branches, COMPONENT_BY_ID, type ComponentDef, type Plane, type Port, pt, type Result, type SolveContext, type Value } from '../../src/lib/nurbs/graph';
import { MORE_COMPONENTS, THIRD_COMPONENTS } from '../../src/lib/nurbs/graph-more';
import { boxMesh, isClosedMesh, meshVolume, type TriMesh, weld } from '../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../src/lib/nurbs/occt';
import { loadOcct, nodePython } from './helpers';

beforeAll(loadOcct, 60_000);

const plain: SolveContext = { lookup: () => null, occt: (op, args) => occt(op, args), script: async () => null };
const ctx = plain;
const ring = circle([0, 0, 0], [0, 0, 1], 5);
const square = polyline([
  [0, 0, 0],
  [10, 0, 0],
  [10, 10, 0],
  [0, 10, 0],
  [0, 0, 0],
]);
const sheet = planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]);
const cube: TriMesh = weld(boxMesh(WORLD_XY, 10, 10, 10), 1e-9);
let box: OcShape;
beforeAll(async () => {
  box = await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
}, 60_000);

const XY: Value = { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Something of the kind a port carries. */
function sample(p: Port, i: number): Value | Value[] {
  const one = ((): Value => {
    switch (p.kind) {
      case 'number':
        return 0.5 + i;
      case 'integer':
        return 2;
      case 'boolean':
        return true;
      case 'colour':
        return '#1971c2';
      case 'text':
        return p.name.startsWith('Colour') ? '#1971c2' : 'Bezier';
      case 'point':
        // Never three in a line.
        return pt([1 + i, 2 + (i % 2) * 3, 3 + i * i]);
      case 'vector':
        return { t: 'vec', v: [0, 0, 1] };
      case 'plane':
        // A different way up for each plane a component takes.
        return [XY, { t: 'plane', o: [2, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }, { t: 'plane', o: [0, 3, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] }][i % 3] as Value;
      case 'curve':
        return { t: 'crv', c: i % 2 ? square : ring };
      case 'surface':
        return { t: 'srf', s: sheet };
      case 'brep':
        return { t: 'brep', b: box };
      case 'mesh':
        return { t: 'mesh', m: cube };
      case 'domain':
        return { t: 'dom', a: 0, b: 1 };
      case 'geometry':
        return { t: 'crv', c: ring };
      default:
        return 3;
    }
  })();
  if (p.access !== 'list') return one;
  // Lists of points spread out, so that they make triangles and planes.
  if (p.kind === 'point') return [pt([0, 0, 0]), pt([10, 0, 0]), pt([10, 10, 1]), pt([0, 10, 0]), pt([5, 5, 4])];
  if (p.kind === 'number' || p.kind === 'integer') return [0, 1, 2];
  if (p.kind === 'curve') return [{ t: 'crv', c: ring }];
  return [one, one];
}

const run = async (id: string, ...args: (Value | readonly Value[])[]): Promise<Result[]> => {
  const def = COMPONENT_BY_ID.get(id);
  if (!def) throw new Error(`There is no component ${id}.`);
  if (def.solve) return def.solve(args, { type: id });
  if (def.solveWith) return def.solveWith(args, { type: id }, ctx);
  throw new Error(`${id} works on whole trees.`);
};
const lists = (v: unknown): readonly (readonly Value[])[] => (v as Branches).lists;
const num = (v: unknown): number => v as number;
const crv = (v: unknown): NurbsCurve => (v as { c: NurbsCurve }).c;
const point = (v: unknown): Vec3 => (v as { p: Vec3 }).p;
const P = (x: number, y: number, z = 0): Value => pt([x, y, z]);
const V = (x: number, y: number, z = 0): Value => ({ t: 'vec', v: [x, y, z] });

/** Inputs for the components whose sample inputs must fit together: lines that cross, rails with a section between them. */
const FITTED: Readonly<Record<string, () => (Value | Value[])[]>> = {
  'h.box': () => [{ t: 'box', plane: XY, x: { a: 0, b: 3 }, y: { a: 0, b: 2 }, z: { a: 0, b: 1 } }, 3, 2, 1],
  'h.plane': () => [XY, 4, 3],
  'c.pull': () => [
    { t: 'crv', c: circle([5, 5, 3], [0, 0, 1], 2) },
    { t: 'srf', s: sheet },
  ],
  's.filter': () => [1, [1, 2], [3, 4]],
  'pl.populate3': () => [{ t: 'box', plane: XY as Plane, x: { a: 0, b: 2 }, y: { a: 0, b: 2 }, z: { a: 0, b: 2 } }, 20, 1, []],
  't.boxarray': () => [P(0, 0, 0), { t: 'box', plane: XY as Plane, x: { a: 0, b: 2 }, y: { a: 0, b: 2 }, z: { a: 0, b: 2 } }, 2, 2, 2],
  't.bend': () => [P(1, 1, 0), { t: 'crv', c: arc([0, 5, 0], [0, -1, 0], [1, 0, 0], 5, 0, 1) }],
  'c.biarc': () => [P(0, 0), V(0, 0, 1), P(5, 0), V(0, 0, 1), 0.4],
  'b.regionunion': () => [[{ t: 'crv', c: ring }], XY],
  'b.regiondiff': () => [[{ t: 'crv', c: ring }], [{ t: 'crv', c: square }], XY],
  'b.regionint': () => [[{ t: 'crv', c: ring }], [{ t: 'crv', c: square }], XY],
  'c.interpp': () => [[P(0, 0), P(1, 1), P(2, 0), P(3, 1)], [0, 1, 2, 4], 3],
  'f.network': () => [
    [
      {
        t: 'crv',
        c: polyline([
          [0, 0, 0],
          [10, 0, 0],
        ]),
      },
      {
        t: 'crv',
        c: polyline([
          [0, 10, 0],
          [10, 10, 2],
        ]),
      },
    ],
    [
      {
        t: 'crv',
        c: polyline([
          [0, 0, 0],
          [0, 10, 0],
        ]),
      },
      {
        t: 'crv',
        c: polyline([
          [10, 0, 0],
          [10, 10, 2],
        ]),
      },
    ],
  ],
  'f.sweep2': () => [
    {
      t: 'crv',
      c: polyline([
        [0, 0, 0],
        [10, 0, 0],
      ]),
    },
    {
      t: 'crv',
      c: polyline([
        [0, 5, 0],
        [10, 5, 0],
      ]),
    },
    {
      t: 'crv',
      c: polyline([
        [0, 0, 0],
        [0, 2.5, 2],
        [0, 5, 0],
      ]),
    },
  ],
  'f.isotrim': () => [
    { t: 'srf', s: sheet },
    { t: 'dom2', u: { a: 0, b: 0.5 }, v: { a: 0.25, b: 0.75 } },
  ],
  'b.offset': () => [{ t: 'srf', s: sheet }, 1, false],
  'h.brep': () => [{ t: 'brep', b: box }, 0.05],
  'h.construct': () => [[P(0, 0), P(4, 0), P(4, 4), P(0, 4)], [0, 1, 2, 0, 2, 3], ['#1971c2']],
  'i.ll': () => [
    {
      t: 'crv',
      c: polyline([
        [0, 0, 0],
        [10, 0, 0],
      ]),
    },
    {
      t: 'crv',
      c: polyline([
        [5, -5, 1],
        [5, 5, 1],
      ]),
    },
  ],
  'i.lp': () => [
    {
      t: 'crv',
      c: polyline([
        [0, 0, -5],
        [0, 0, 5],
      ]),
    },
    XY,
  ],
  'v.project': () => [P(1, 1, 5), V(0, 0, 1), [XY]],
  't.projectalong': () => [P(1, 1, 5), XY, V(1, 0, 1)],
};

describe('the second batch of graph components', () => {
  it('adds several hundred components, each with a name, help and ports of its own', () => {
    expect(MORE_COMPONENTS.length).toBeGreaterThan(340);
    expect(allComponents().length).toBe(106 + MORE_COMPONENTS.length + THIRD_COMPONENTS.length);
    const ids = allComponents().map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of MORE_COMPONENTS) {
      expect(c.name.trim(), c.id).not.toBe('');
      expect(c.help.length, c.id).toBeGreaterThan(12);
      expect(c.outputs.length, c.id).toBeGreaterThan(0);
      expect(new Set(c.inputs.map((p) => p.nick)).size, `${c.id} has two inputs of one short name`).toBe(c.inputs.length);
      expect(new Set(c.outputs.map((p) => p.nick)).size, `${c.id} has two outputs of one short name`).toBe(c.outputs.length);
      expect(Boolean(c.solve || c.solveWith || c.trees), c.id).toBe(true);
    }
    // Names are not shared within a category, so that a definition can be read back by name.
    const names = allComponents().map((c) => `${c.category}/${c.name}`);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it('runs every one of them on sample inputs', async () => {
    const failed: string[] = [];
    // The Python component runs its starter code in CPython itself, as it does in the app.
    const ctx: SolveContext = { ...plain, python: await nodePython() };
    for (const def of MORE_COMPONENTS as readonly ComponentDef[]) {
      const args = FITTED[def.id]?.() ?? def.inputs.map(sample);
      try {
        if (def.trees) {
          const trees = def.trees(
            args.map((a) => [{ path: [0], items: Array.isArray(a) ? a : [a as Value] }]),
            { type: def.id },
          );
          if (trees.length !== def.outputs.length) failed.push(`${def.id}: ${trees.length} outputs for ${def.outputs.length} ports`);
          continue;
        }
        const out = def.solve ? await def.solve(args, { type: def.id }) : await (def.solveWith as NonNullable<ComponentDef['solveWith']>)(args, { type: def.id }, ctx);
        if (out.length !== def.outputs.length) failed.push(`${def.id}: ${out.length} outputs for ${def.outputs.length} ports`);
        const bad = out.flat().find((v) => typeof v === 'number' && Number.isNaN(v));
        if (bad !== undefined) failed.push(`${def.id}: gave a number that is not a number`);
      } catch (error) {
        failed.push(`${def.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    expect(failed).toEqual([]);
  }, 240_000);

  it('does sums, logic and graphs', async () => {
    expect(await run('m.atan2', 1, 1)).toEqual([Math.PI / 4]);
    expect(await run('m.fact', 5)).toEqual([120]);
    expect(await run('m.trunc', [5, 1, 9, 3, 4], 0.4)).toEqual([[5, 3, 4]]);
    expect(await run('m.whole', -2.5)).toEqual([-2, -0.5]);
    expect(await run('m.sum', [1, 2, 3, 4])).toEqual([10, [1, 3, 6, 10]]);
    expect(await run('m.product', [1, 2, 3, 4])).toEqual([24, [1, 2, 6, 24]]);
    expect(await run('m.avg', [2, 4, 9])).toEqual([5]);
    expect(await run('m.diff', [1, 4, 9, 16])).toEqual([[3, 5, 7]]);
    expect(await run('m.eq', 'a', 'a')).toEqual([true, false]);
    expect(await run('m.gt', 3, 3)).toEqual([false, true]);
    expect(await run('m.similar', 100, 100.5, 1)).toEqual([true, 0.5]);
    expect(await run('m.xor', true, false)).toEqual([true]);
    expect(await run('m.nand', true, true)).toEqual([false]);
    expect(await run('m.clamp', 7, { t: 'dom', a: 0, b: 5 })).toEqual([5]);
    expect(await run('m.blend', 10, 20, 0.25)).toEqual([12.5]);
    expect(await run('m.graph', 0.5, 'Parabola')).toEqual([0.25]);
    expect(await run('m.graph', 0.5, 'sine')).toEqual([1]);
    await expect(run('m.graph', 0.5, 'Wobble')).rejects.toThrow(/no graph called Wobble/);
    expect(await run('m.divdom', { t: 'dom', a: 0, b: 10 }, 2)).toEqual([
      [
        { t: 'dom', a: 0, b: 5 },
        { t: 'dom', a: 5, b: 10 },
      ],
    ]);
    expect(await run('m.includes', 12, { t: 'dom', a: 0, b: 10 })).toEqual([false, 2]);
    expect(await run('m.consdom', [1, 2, 3], true)).toEqual([
      [
        { t: 'dom', a: 0, b: 1 },
        { t: 'dom', a: 1, b: 3 },
        { t: 'dom', a: 3, b: 6 },
      ],
    ]);
  });

  it('works on words and lists', async () => {
    expect(await run('s.join', ['a', 'b', 3], '-')).toEqual(['a-b-3']);
    expect(await run('s.split', 'a,b;c', ',;')).toEqual([['a', 'b', 'c']]);
    expect(await run('s.format', '{0} is {1:0.00} long', '', 'Rod', 12.5)).toEqual(['Rod is 12.50 long']);
    expect(await run('s.textdist', 'kitten', 'sitting', true)).toEqual([3]);
    expect(await run('s.match', 'Gear-12', 'gear-??', '\\d+$', false)).toEqual([true]);
    expect(await run('s.fragment', 'workshop', 4, 4)).toEqual(['shop']);
    expect(await run('s.insert', ['a', 'b', 'c'], ['X', 'Y'], [1, 3], false)).toEqual([['a', 'X', 'b', 'c', 'Y']]);
    expect(await run('s.sublist', [10, 20, 30, 40], { t: 'dom', a: 1, b: 2 }, false)).toEqual([
      [20, 30],
      [1, 2],
    ]);
    expect(await run('s.member', [1, 2, 1, 3, 1], 1)).toEqual([[0, 2, 4], 3]);
    expect(await run('s.cross', [1, 2], ['a', 'b'])).toEqual([
      [1, 1, 2, 2],
      ['a', 'b', 'a', 'b'],
    ]);
    expect(await run('s.dup', [1, 2], 2, false)).toEqual([[1, 1, 2, 2]]);
    expect(await run('s.fib', 0, 1, 8)).toEqual([[0, 1, 1, 2, 3, 5, 8, 13]]);
    expect(await run('s.cullnth', [1, 2, 3, 4, 5, 6], 3)).toEqual([[1, 2, 4, 5]]);
    expect(await run('s.set', ['a', 'b', 'a', 'c', 'b'])).toEqual([
      ['a', 'b', 'c'],
      [0, 1, 0, 2, 1],
    ]);
    expect(await run('s.difference', [1, 2, 3, 4], [2, 4])).toEqual([[1, 3]]);
    expect(await run('s.intersection', [1, 2, 3], [3, 1, 5])).toEqual([[1, 3]]);
    expect(await run('s.sortkeys', [3, 1, 2], ['c', 'a', 'b'])).toEqual([
      [1, 2, 3],
      ['a', 'b', 'c'],
    ]);
    expect(await run('s.sift', ['a', 'b', 'c', 'd'], [0, 1])).toEqual([
      ['a', 'c'],
      ['b', 'd'],
    ]);
    // A shuffle is the same every time for the same seed, and loses nothing.
    const [shuffled, from] = (await run('s.jitter', [1, 2, 3, 4, 5, 6, 7, 8], 1, 7)) as [number[], number[]];
    expect([...shuffled].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shuffled).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(from.map((i) => i + 1)).toEqual(shuffled);
    expect(await run('s.jitter', [1, 2, 3, 4, 5, 6, 7, 8], 1, 7)).toEqual([shuffled, from]);
    // Trees.
    const tree = [
      { path: [0, 0], items: [1, 2, 3] as Value[] },
      { path: [0, 1], items: [4, 5] as Value[] },
    ];
    const t = (id: string, ...more: Value[]) => COMPONENT_BY_ID.get(id)?.trees?.([tree, ...more.map((v) => [{ path: [0], items: [v] }])], { type: id });
    expect(t('s.stats')).toEqual([[{ path: [0], items: ['{0;0}', '{0;1}'] }], [{ path: [0], items: [3, 2] }], [{ path: [0], items: [2] }]]);
    expect(t('s.branch', '{0;1}')).toEqual([[{ path: [0, 1], items: [4, 5] }]]);
    expect(t('s.flipmatrix')).toEqual([
      [
        { path: [0], items: [1, 4] },
        { path: [1], items: [2, 5] },
        { path: [2], items: [3] },
      ],
    ]);
    expect(t('s.shiftpaths', -1)).toEqual([[{ path: [0], items: [1, 2, 3, 4, 5] }]]);
    expect(t('s.prune', 3, 0)).toEqual([[{ path: [0, 0], items: [1, 2, 3] }]]);
  });

  it('measures and makes points, planes and curves', async () => {
    expect(await run('v.angle', V(1, 0), V(0, 1))).toEqual([Math.PI / 2, (3 * Math.PI) / 2]);
    expect((await run('v.angle', V(0, 1), V(1, 0), XY))[0]).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(point((await run('v.cyl', XY, Math.PI / 2, 2, 5))[0]).map((v) => Number(v.toFixed(9)))).toEqual([0, 2, 5]);
    expect(await run('v.closest', P(1, 1), [P(0, 0), P(5, 5), P(1, 2)])).toEqual([P(1, 2), 2, 1]);
    expect(await run('v.culldup', [P(0, 0), P(0, 0.0005), P(1, 0)], 0.001)).toEqual([
      [P(0, 0), P(1, 0)],
      [0, 0, 1],
      [2, 1],
    ]);
    expect((await run('pl.fit', [P(0, 0, 1), P(4, 0, 1), P(4, 3, 1), P(0, 3, 1)]))[1]).toBeCloseTo(0, 12);
    expect(await run('pl.coords', P(3, 4, 5), XY)).toEqual([3, 4, 5]);
    // A branch for each column of a grid.
    const grid = await run('pl.grid.square', XY, 2, 3, 2);
    expect([lists(grid[0]).map((l) => l.length), lists(grid[1]).map((l) => l.length)]).toEqual([
      [2, 2, 2],
      [3, 3, 3, 3],
    ]);
    expect(lists((await run('pl.grid.hex', XY, 1, 3, 3))[0]).flat()).toHaveLength(9);
    // The same seed scatters the same points, inside the rectangle.
    const scatter = (await run(
      'pl.populate2',
      {
        t: 'crv',
        c: polyline([
          [0, 0, 0],
          [10, 0, 0],
          [10, 5, 0],
          [0, 5, 0],
          [0, 0, 0],
        ]),
      },
      50,
      3,
    )) as [Value[]];
    expect(scatter).toEqual(
      await run(
        'pl.populate2',
        {
          t: 'crv',
          c: polyline([
            [0, 0, 0],
            [10, 0, 0],
            [10, 5, 0],
            [0, 5, 0],
            [0, 0, 0],
          ]),
        },
        50,
        3,
      ),
    );
    expect(scatter[0].every((v) => point(v)[0] >= 0 && point(v)[0] <= 10 && point(v)[1] >= 0 && point(v)[1] <= 5)).toBe(true);

    const fitted = await run('c.circlefit', [P(5, 0), P(0, 5), P(-5, 0), P(0, -5), P(3, 4)]);
    expect(num(fitted[1])).toBeCloseTo(5, 9);
    expect(num(fitted[2])).toBeCloseTo(0, 9);
    const inside = await run('c.incircle', P(0, 0), P(4, 0), P(0, 3));
    expect(num(inside[2])).toBeCloseTo(1, 12);
    const sed = await run('c.arcsed', P(0, 0), P(10, 0), V(0, 1));
    expect(num(sed[2])).toBeCloseTo(5, 12);
    expect(curveLength(crv(sed[0]))).toBeCloseTo(5 * Math.PI, 6);
    expect(curveLength(crv((await run('c.fitline', [P(0, 0), P(1, 1.01), P(2, 1.99), P(3, 3)]))[0]))).toBeCloseTo(Math.hypot(3, 3), 2);
    expect(num((await run('c.ellipse', XY, 5, 3))[0] && curveLength(crv((await run('c.ellipse', XY, 5, 3))[0])))).toBeCloseTo(25.527, 2);
    expect(point((await run('c.ellipse', XY, 5, 3))[1])).toEqual([4, 0, 0]);
    expect(await run('c.closed', { t: 'crv', c: ring })).toEqual([true, true]);
    expect(await run('c.closed', { t: 'crv', c: square })).toEqual([true, false]);
    expect(await run('c.contain', P(1, 1), { t: 'crv', c: ring })).toEqual([2, P(1, 1)]);
    expect((await run('c.contain', P(9, 9), { t: 'crv', c: ring }))[0]).toBe(0);
    const arcParts = await run('c.dearc', { t: 'crv', c: ring });
    expect(num(arcParts[1])).toBeCloseTo(5, 9);
    // Closed, so the last place is the first again and is not said twice.
    expect(((await run('c.divlen', { t: 'crv', c: square }, 4)) as Value[][])[0]).toHaveLength(10);
    const dashes = (await run('c.dash', { t: 'crv', c: square }, [3, 1])) as Value[][];
    expect([dashes[0]?.length, dashes[1]?.length]).toEqual([10, 10]);
    const rounded = (await run('c.fillet', { t: 'crv', c: square }, 2)) as Value[][];
    expect(curveLength(crv(rounded[0]?.[0]))).toBeCloseTo(40 - 16 + 4 * Math.PI, 6);
    const bigger = await run('c.offset', { t: 'crv', c: ring }, 1, XY, 1);
    expect(Math.abs(curveLength(crv(bigger[0])) - 2 * Math.PI * 5)).toBeCloseTo(2 * Math.PI, 2);
    expect(((await run('c.explode', { t: 'crv', c: square }, true)) as Value[][]).map((l) => l.length)).toEqual([4, 5]);
    const extremes = await run('c.extremes', { t: 'crv', c: ring }, { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] });
    expect(point(extremes[0]).map((v) => Number(v.toFixed(5)) + 0)).toEqual([0, 5, 0]);
    expect(point(extremes[1]).map((v) => Number(v.toFixed(5)) + 0)).toEqual([0, -5, 0]);
    expect(
      await run('c.seglen', {
        t: 'crv',
        c: polyline([
          [0, 0, 0],
          [3, 0, 0],
          [3, 1, 0],
        ]),
      }),
    ).toEqual([1, 1, 3, 0]);
    expect((await run('c.text', { t: 'crv', c: ring }))[0]).toBe('Circle, degree 2, 9 control points, closed, 31.4159 long');
  });

  it('measures and makes surfaces, solids and meshes, and finds where things cross', async () => {
    const srfV: Value = { t: 'srf', s: sheet };
    expect((await run('f.area', srfV))[0]).toBeCloseTo(100, 6);
    expect((await run('f.area', { t: 'crv', c: ring }))[0]).toBeCloseTo(25 * Math.PI, 6);
    expect((await run('f.area', { t: 'mesh', m: cube }))[0]).toBeCloseTo(600, 9);
    expect(await run('f.dim', srfV)).toEqual([expect.closeTo(10, 9), expect.closeTo(10, 9)]);
    expect((await run('f.isplanar', srfV))[0]).toBe(true);
    const part = (await run('f.isotrim', srfV, { t: 'dom2', u: { a: 0, b: 0.5 }, v: { a: 0, b: 0.3 } }))[0] as { s: NurbsSurface };
    expect((await run('f.area', part as Value))[0]).toBeCloseTo(15, 6);
    const near = await run('f.closest', P(3, 4, 7), srfV);
    expect([point(near[0]).map((v) => Number(v.toFixed(6))), point(near[1]).map((v) => Number(v.toFixed(6))), Number(num(near[2]).toFixed(6))]).toEqual([[3, 4, 0], [0.3, 0.4, 0], 7]);

    const brepV: Value = { t: 'brep', b: box };
    expect(await run('b.check', brepV)).toEqual([true, true, 6, 12, 0]);
    // Every face of a box touches four others and has four edges; every edge is shared by two faces.
    const hangs = (await run('b.topology', brepV)).map(lists);
    expect(hangs.map((l) => [l.length, new Set(l.map((x) => x.length)).size, l[0]?.length])).toEqual([
      [6, 1, 4],
      [6, 1, 4],
      [12, 1, 2],
    ]);
    expect(await run('b.inside', brepV, P(5, 5, 5))).toEqual([true]);
    expect(await run('b.inside', brepV, P(15, 5, 5))).toEqual([false]);
    const bounds = await run('b.bounds', [{ t: 'crv', c: ring }, P(0, 0, 8)]);
    expect([point(bounds[1]).map((v) => Number(v.toFixed(6))), point(bounds[2]).map((v) => Number(v.toFixed(6)))]).toEqual([
      [-5, -5, 0],
      [5, 5, 8],
    ]);
    const pipe = (
      await run(
        'b.pipe',
        {
          t: 'crv',
          c: polyline([
            [0, 0, 0],
            [0, 0, 10],
          ]),
        },
        1,
        true,
      )
    )[0] as { b: OcShape };
    expect(pipe.b.volume).toBeCloseTo(10 * Math.PI, 6);
    const torus = (await run('b.torus', { t: 'plane', o: [0, 0, 5], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, 5, 1))[0] as { b: OcShape };
    expect(torus.b.volume).toBeCloseTo(2 * Math.PI ** 2 * 5, 5);
    const plates = (await run('b.extrude', [{ t: 'crv', c: ring }], V(0, 0, 2)))[0] as unknown as { b: OcShape }[];
    expect(plates[0]?.b.volume).toBeCloseTo(50 * Math.PI, 5);
    const union = (
      await run('b.regionunion', [
        { t: 'crv', c: ring },
        { t: 'crv', c: circle([5, 0, 0], [0, 0, 1], 5) },
      ])
    )[0] as Value[];
    expect(union).toHaveLength(1);
    const cut = await run('i.bp', brepV, { t: 'plane', o: [0, 0, 4], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
    expect((cut[0] as Value[]).reduce<number>((s, c) => s + curveLength(crv(c)), 0)).toBeCloseTo(40, 6);
    const cuts = lists((await run('i.contour', brepV, P(0, 0, 0.5), V(0, 0, 1), 3))[0]);
    expect(cuts).toHaveLength(4);
    const contours = cuts.flat();
    expect(contours.reduce<number>((s, c) => s + curveLength(crv(c)), 0)).toBeCloseTo(4 * 40, 5);

    const made = (await run('h.brep', brepV, 0.05))[0] as { m: TriMesh };
    expect(isClosedMesh(made.m)).toBe(true);
    expect(Math.abs(meshVolume(made.m).volume)).toBeCloseTo(1000, 6);
    expect(await run('h.volume', { t: 'mesh', m: cube })).toEqual([expect.closeTo(1000, 6), pt([expect.closeTo(5, 9), expect.closeTo(5, 9), expect.closeTo(5, 9)] as unknown as Vec3), true]);
    const hull = (await run('h.hull', [P(0, 0, 0), P(1, 0, 0), P(0, 1, 0), P(0, 0, 1), P(0.2, 0.2, 0.2)]))[0] as { m: TriMesh };
    expect(Math.abs(meshVolume(weld(hull.m, 1e-9)).volume)).toBeCloseTo(1 / 6, 9);
    const net = (await run('h.delaunay', [P(0, 0), P(1, 0), P(1, 1), P(0, 1)], XY))[0] as { m: TriMesh };
    expect(net.m.indices.length / 3).toBe(2);
    const less = (await run('h.difference', { t: 'mesh', m: cube }, { t: 'mesh', m: weld(boxMesh({ ...WORLD_XY, o: [5, 5, 5] }, 10, 10, 10), 1e-9) }))[0] as { m: TriMesh };
    expect(Math.abs(meshVolume(weld(less.m, 1e-7)).volume)).toBeCloseTo(875, 3);
    const slice = (await run('i.mp', { t: 'mesh', m: cube }, { t: 'plane', o: [0, 0, 5], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }))[0] as Value[];
    expect(slice.reduce<number>((s, c) => s + curveLength(crv(c)), 0)).toBeCloseTo(40, 6);
    expect(await run('i.mr', { t: 'mesh', m: cube }, P(5, 5, 20), V(0, 0, -1))).toEqual([P(5, 5, 10), true, 10]);

    const cross = await run(
      'i.cc',
      { t: 'crv', c: ring },
      {
        t: 'crv',
        c: polyline([
          [-10, 0, 0],
          [10, 0, 0],
        ]),
      },
    );
    expect((cross[0] as Value[]).map((v) => Math.abs(point(v)[0])).map((v) => Number(v.toFixed(6)))).toEqual([5, 5]);
    expect(
      await run(
        'i.lp',
        {
          t: 'crv',
          c: polyline([
            [0, 0, 0],
            [0, 0, 1],
          ]),
        },
        { t: 'plane', o: [0, 0, 5], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
      ),
    ).toEqual([P(0, 0, 5), 5, P(0, 0, 0)]);
    const meet = await run('i.ppp', XY, { t: 'plane', o: [2, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }, { t: 'plane', o: [0, 3, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] });
    expect(point(meet[0]).map((v) => Number(v.toFixed(9)))).toEqual([2, 3, 0]);
  }, 240_000);

  it('moves, copies and bends geometry, and mixes colours', async () => {
    const turned = await run('t.rotate3d', P(1, 0, 0), Math.PI / 2, P(0, 0, 0), V(0, 0, 1));
    expect(point(turned[0]).map((v) => Number(v.toFixed(9)))).toEqual([0, 1, 0]);
    const oriented = await run('t.orient', P(1, 2, 0), XY, { t: 'plane', o: [10, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] });
    expect(point(oriented[0]).map((v) => Number(v.toFixed(9)))).toEqual([10, 1, 2]);
    const aimed = await run('t.rotdir', P(1, 0, 0), P(0, 0, 0), V(1, 0, 0), V(0, 0, 1));
    expect(point(aimed[0]).map((v) => Number(v.toFixed(9)))).toEqual([0, 0, 1]);
    const dropped = await run('t.projectalong', P(1, 1, 5), XY, V(1, 0, 1));
    expect(point(dropped[0]).map((v) => Number(v.toFixed(9)))).toEqual([-4, 1, 0]);
    expect(((await run('t.boxarray', P(0, 0, 0), { t: 'box', plane: XY, x: { a: 0, b: 1 }, y: { a: 0, b: 1 }, z: { a: 0, b: 1 } }, 2, 3, 4)) as Value[][])[0]).toHaveLength(24);
    expect(((await run('t.kaleidoscope', P(1, 0.2, 0), XY, 6)) as Value[][])[0]).toHaveLength(12);
    const along = (
      await run(
        't.curvearray',
        P(0, 0, 0),
        {
          t: 'crv',
          c: polyline([
            [0, 0, 0],
            [10, 0, 0],
            [10, 10, 0],
          ]),
        },
        5,
      )
    )[0] as Value[];
    expect(along.map((v) => point(v).map((c) => Number(c.toFixed(4))))).toEqual([
      [0, 0, 0],
      [5, 0, 0],
      [10, 0, 0],
      [10, 5, 0],
      [10, 10, 0],
    ]);
    const twisted = await run(
      't.twist',
      P(1, 0, 10),
      {
        t: 'crv',
        c: polyline([
          [0, 0, 0],
          [0, 0, 10],
        ]),
      },
      Math.PI / 2,
    );
    expect(point(twisted[0]).map((v) => Number(v.toFixed(9)))).toEqual([0, 1, 10]);
    // Solids are bent face by face and joined again: twisted about one of its edges the box holds what it held.
    const wrung = (
      await run(
        't.twist',
        { t: 'brep', b: box },
        {
          t: 'crv',
          c: polyline([
            [0, 0, 0],
            [0, 0, 10],
          ]),
        },
        1,
      )
    )[0] as { b: OcShape };
    expect(wrung.b.solid).toBe(true);
    expect(wrung.b.volume / 1000).toBeCloseTo(1, 3);
    const movedBox = (await run('t.orient', { t: 'brep', b: box }, XY, { t: 'plane', o: [20, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }))[0] as { b: OcShape };
    expect(movedBox.b.volume).toBeCloseTo(1000, 6);

    expect(await run('d.rgb', 255, 255, 128, 0)).toEqual(['#ff8000']);
    expect(await run('d.hsl', 1, 0, 1, 0.5)).toEqual(['#ff0000']);
    expect(await run('d.split', '#102030')).toEqual([16, 32, 48]);
    expect(await run('d.blend', '#000000', '#ffffff', 0.5)).toEqual(['#808080']);
    expect(await run('d.gradient', 0, 10, 0)).toEqual(['#2d55c8']);
    expect(await run('d.gradient', 0, 10, 10)).toEqual(['#d72d2d']);
    await expect(run('d.split', 'teal')).rejects.toThrow(/not a colour/);
  }, 120_000);
});
