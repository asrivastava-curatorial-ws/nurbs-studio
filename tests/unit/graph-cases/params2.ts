/** Cases for graph-params2.ts: typed parameters, inputs, pictures and files, what the model holds, and the utilities. */
import { zipSync } from 'fflate';
import { expect } from 'vitest';
import { arc, circle, curveLength, polyline, type Vec3 } from '../../../src/lib/nurbs/core';
import type { ModelItem, ModelView, SolveContext, Tree, Value } from '../../../src/lib/nurbs/graph';
import { pressedKey, ticksKey } from '../../../src/lib/nurbs/graph-params2';
import { treeFromText, treeToText } from '../../../src/lib/nurbs/graph-text';
import { boxMesh, type TriMesh } from '../../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../../src/lib/nurbs/more';
import type { Note } from '../../../src/lib/nurbs/notes';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { toBase64 } from '../../../src/lib/nurbs/png';
import { bad, C, crvOf, type GCase, g, gm, gt, lineOf, list, NULLV, n, near, P, p, paths, tree, when, XY } from './kit';

const N = (note: Note): Value => ({ t: 'note', n: note });
const TEXT: Note = { type: 'text', at: [0, 0, 0], text: 'Hello', height: 2 };
const file = (name: string, content: string | Uint8Array) => ({ name, data: toBase64(typeof content === 'string' ? new TextEncoder().encode(content) : content) });
/** A node on its own, with nothing wired in. */
const own = (id: string, node: GCase['node'], check: NonNullable<GCase['check']>, ctx: Partial<SolveContext> = {}): GCase => ({ id, node, ctx, check });
const ownFails = (id: string, node: GCase['node'], fails: RegExp, ctx: Partial<SolveContext> = {}): GCase => ({ id, node, ctx, fails });

const thing = (o: Partial<ModelItem> & { id: string }): ModelItem => ({ name: '', layer: 'Default', kind: 'curve', colour: '#000000', hidden: false, locked: false, user: {}, value: null, ...o });
const RING = C(circle([0, 0, 0], [0, 0, 1], 5));
const MODEL: ModelView = {
  units: 'mm',
  tolerance: 0.001,
  objects: [
    thing({ id: 'a', name: 'Rim', value: RING, user: { part: '12', maker: 'VITM' } }),
    thing({ id: 'b', name: 'Base', layer: 'Solids', kind: 'solid', colour: '#ff0000', value: P(1, 1, 1), material: { colour: '#ff0000', metal: 0, rough: 0.5 } }),
    thing({ id: 'c', name: 'Rib', layer: 'Solids', hidden: true, value: P(2, 2, 2) }),
  ],
  layers: [
    { name: 'Default', colour: '#000000', hidden: false, locked: false, linetype: 'Continuous', width: 0 },
    { name: 'Solids', colour: '#1971c2', hidden: true, locked: false, linetype: 'Dashed', width: 0.5, material: { colour: '#1971c2', metal: 1, rough: 0.2 } },
  ],
  materials: [{ name: 'Brass', colour: '#b5a642', metal: 1, rough: 0.3 }],
  blocks: [{ name: 'Bolt', objects: 3, description: 'M6' }],
  styles: [{ name: 'Default', height: 2.5, font: 'Sans' }],
  views: [
    { name: 'Top', position: [0, 0, 100], target: [0, 0, 0], parallel: true, lens: 50 },
    { name: 'Perspective', position: [0, -50, 0], target: [0, 0, 0], parallel: false, lens: 35 },
  ],
  layouts: [{ name: 'Page 1', width: 420, height: 297, details: 4 }],
  linetypes: ['Continuous', 'Dashed'],
  hatches: ['Solid', 'Lines'],
  displayModes: ['Wireframe', 'Shaded'],
  lights: [{ name: 'Sun', kind: 'Directional', at: [0, 0, 100], to: [0, 0, 0], colour: '#ffffff', power: 1, on: true }],
  environments: ['Studio', 'Sky'],
  environment: 'Studio',
  user: { project: 'Turing' },
};
const WITH_MODEL: Partial<SolveContext> = { model: () => MODEL, lookup: (id) => MODEL.objects.find((o) => o.id === id)?.value ?? null };
const store = (kept: Record<string, string> = {}) => ({
  store: {
    get: (k: string) => kept[k] ?? null,
    set: (k: string, v: string) => {
      kept[k] = v;
    },
  },
});

/** A picture two wide and two high: red and green above, blue and white below. */
const PICTURE = { width: 2, height: 2, rgba: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]) };
const SEEN: Partial<SolveContext> = { picture: async () => PICTURE };
const PIC = file('p.png', 'not looked at');

/** A shapefile with one shape of two parts, and one with two points, as the format lays them down. */
function shp(): Uint8Array {
  const b = new DataView(new ArrayBuffer(100 + 8 + 44 + 8 + 16 * 5));
  b.setInt32(0, 9994);
  b.setInt32(24, b.byteLength / 2);
  b.setInt32(28, 1000, true);
  b.setInt32(32, 3, true);
  b.setInt32(100, 1);
  b.setInt32(104, (44 + 8 + 80) / 2);
  const at = 108;
  b.setInt32(at, 3, true);
  b.setInt32(at + 36, 2, true);
  b.setInt32(at + 40, 5, true);
  b.setInt32(at + 44, 0, true);
  b.setInt32(at + 48, 3, true);
  for (const [i, [x, y]] of (
    [
      [0, 0],
      [4, 0],
      [4, 3],
      [10, 0],
      [10, 5],
    ] as const
  ).entries()) {
    b.setFloat64(at + 52 + 16 * i, x, true);
    b.setFloat64(at + 60 + 16 * i, y, true);
  }
  return new Uint8Array(b.buffer);
}
/** A table of one column and one row. */
function dbf(): Uint8Array {
  const b = new Uint8Array(32 + 32 + 1 + 1 + 10);
  const v = new DataView(b.buffer);
  b[0] = 3;
  v.setUint32(4, 1, true);
  v.setUint16(8, 65, true);
  v.setUint16(10, 11, true);
  b.set(new TextEncoder().encode('NAME'), 32);
  b[32 + 11] = 67;
  b[32 + 16] = 10;
  b[64] = 13;
  b[65] = 32;
  b.set(new TextEncoder().encode('Cubbon Pk '), 66);
  return b;
}
/** Water, as a PDB file writes it, and a zinc atom far off. */
const WATER = [
  'ATOM      1  O   HOH A   1       0.000   0.000   0.000  1.00  0.00           O  ',
  'ATOM      2  H1  HOH A   1       0.957   0.000   0.000  1.00  0.00           H  ',
  'ATOM      3  H2  HOH A   1      -0.240   0.927   0.000  1.00  0.00           H  ',
  'HETATM    4 ZN    ZN B   2       9.000   9.000   9.000  1.00  0.00                ',
  'END',
].join('\n');
const D3: Tree = tree(
  [
    [0, 0],
    [1, 2],
  ],
  [
    [0, 1],
    [3, 4, 5],
  ],
);

export const PARAM2_CASES: readonly GCase[] = [
  // The solver shows the fitness there is now; it is started from outside (graph-studio.test.ts).
  g(
    'p.evolve',
    [
      [1, 2],
      [4, 6],
    ],
    (o) => expect(o[0]).toEqual([5]),
  ),
  g('p.evolve', [[1], []], (o) => expect(o[0]).toEqual([])),
  /* -------------------------------------------------------------- geometry -- */
  g('p.arc', [C(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 2, 0, Math.PI))], (o) => expect(curveLength(crvOf(o[0]))).toBeCloseTo(2 * Math.PI, 9)),
  bad(
    'p.arc',
    [
      C(
        polyline([
          [0, 0, 0],
          [1, 0, 0],
          [1, 1, 0],
        ]),
      ),
    ],
    /not an arc or a circle/,
  ),
  // Set from the selection: the objects themselves.
  own('p.arc', { refs: ['a'] }, (o) => expect(curveLength(crvOf(list(o[0])[0]))).toBeCloseTo(10 * Math.PI, 9), WITH_MODEL),
  gm(
    'p.box',
    async () => [{ t: 'brep', b: await occt<OcShape>('box', { min: [1, 1, 1], max: [2, 3, 4] }) }],
    (o) => expect(o[0]).toMatchObject({ t: 'box' }),
  ),
  gm(
    'p.extrusion',
    async () => [{ t: 'brep', b: await occt<OcShape>('cylinder', { base: [0, 0, 0], axis: [0, 0, 1], radius: 2, height: 5 }) }],
    (o) => expect(o[0]).toMatchObject({ t: 'brep' }),
  ),
  gm(
    'p.extrusion',
    async () => [{ t: 'brep', b: await occt<OcShape>('sphere', { center: [0, 0, 0], radius: 2 }) }],
    () => undefined,
    { fails: /not an extrusion/ },
  ),
  g('p.face', ['Q{0;1;2;3}'], (o) => expect(o[0]).toEqual({ t: 'face', v: [0, 1, 2, 3] })),
  g('p.subd', [{ t: 'mesh', m: boxMesh(WORLD_XY, 1, 1, 1) }], (o) => expect((o[0] as unknown as { cage: { vertices: unknown[] } }).cage.vertices).toHaveLength(8)),
  g('p.textentity', [N(TEXT)], (o) => expect(o[0]).toEqual(N(TEXT))),
  bad('p.textentity', [N({ type: 'dot', at: [0, 0, 0], text: 'A' })], /not a text entity: it is a/),
  g('p.dot', [N({ type: 'dot', at: [0, 0, 0], text: 'A' })], (o) => expect(o[0]).toMatchObject({ n: { type: 'dot' } })),
  g('p.centermark', [N({ type: 'centermark', center: [0, 0, 0], plane: WORLD_XY, radius: 1 })], (o) => expect(o[0]).toMatchObject({ n: { type: 'centermark' } })),
  g('p.hatch', [N({ type: 'hatch', loops: [], plane: WORLD_XY, pattern: 'Lines', angle: 0, spacing: 1 })], (o) => expect(o[0]).toMatchObject({ n: { type: 'hatch' } })),
  g('p.leader', [N({ type: 'leader', points: [], text: 'A', height: 1 })], (o) => expect(o[0]).toMatchObject({ n: { type: 'leader' } })),
  g('p.dimlinear', [N({ type: 'linear', a: [0, 0, 0], b: [1, 0, 0], line: [0, 1, 0], plane: WORLD_XY, axis: 'x', height: 1 })], (o) => expect(o[0]).toMatchObject({ n: { type: 'linear' } })),
  g('p.dimangular', [N({ type: 'angle', center: [0, 0, 0], a: [1, 0, 0], b: [0, 1, 0], at: [1, 1, 0], plane: WORLD_XY, height: 1 })], (o) => expect(o[0]).toMatchObject({ n: { type: 'angle' } })),
  g('p.dimordinate', [N({ type: 'ordinate', point: [0, 0, 0], at: [1, 1, 0], plane: WORLD_XY, axis: 'x', height: 1 })], (o) => expect(o[0]).toMatchObject({ n: { type: 'ordinate' } })),
  g('p.dimradial', [N({ type: 'diameter', center: [0, 0, 0], on: [1, 0, 0], at: [2, 0, 0], height: 1 })], (o) => expect(o[0]).toMatchObject({ n: { type: 'diameter' } })),
  g('p.instance', [{ t: 'group', items: [P(0, 0, 0)], name: 'Bolt' }], (o) => expect(o[0]).toMatchObject({ name: 'Bolt' })),
  bad('p.instance', [P(0, 0, 0)], /not an instance/),
  g('p.field', [{ t: 'field', parts: [] }], (o) => expect(o[0]).toEqual({ t: 'field', parts: [] })),
  // Kept, and given back when nothing is wired in; the names of what is kept are apart.
  gt('p.cache', [tree([[0], [RING]])], (t) => expect(paths(t[0])).toBe('{0}:1'), { node: { name: 'Rings' }, ctx: store() }),
  gt('p.cache', [[]], (t) => expect(t[0]?.[0]?.items).toEqual([1, RING]), { node: { name: 'Rings' }, ctx: store({ 'cache:Rings': treeToText([{ path: [0], items: [1, RING] }]) }) }),
  { id: 'p.cache', trees: [[]], node: { name: 'Nothing' }, ctx: store(), fails: /Nothing is kept under "Nothing"/ },
  g('p.pipeline', ['*', 'r*', '*', false, true], (o) => expect(o[1]).toEqual(['a']), { ctx: WITH_MODEL }),
  g('p.pipeline', ['Solids', '*', 'solids, curves', true, true], (o) => expect(o[1]).toEqual(['b', 'c']), { ctx: WITH_MODEL }),
  bad('p.pipeline', ['*', '*', '*', false, true], /no model here/),
  g('p.light', [undefined], (o) => expect([o[0], o[5], o[6]]).toEqual([['Sun'], [1], [true]]), { ctx: WITH_MODEL }),
  g(
    'p.view',
    ['pers*'],
    (o) => {
      expect(o[0]).toEqual(['Perspective']);
      expect(lineOf(list(o[1])[0]).a).toEqual([0, -50, 0]);
    },
    { ctx: WITH_MODEL },
  ),

  /* ----------------------------------------------------------------- input -- */
  own('p.knob', { value: 1.23456, step: 0.05 }, (o) => expect(o[0]).toEqual([1.25])),
  own('p.digits', { value: 12.34567, settings: { places: 2 } }, (o) => expect(o[0]).toEqual([12.35])),
  own('p.button', { on: true }, (o) => expect(o[0]).toEqual([true])),
  own('p.button', {}, (o) => expect(o[0]).toEqual([false])),
  own('p.mdslider', { values: [0.25, 1], settings: { u0: 0, u1: 8, v0: -1, v1: 3 } }, (o) => expect(p(list(o[0])[0])).toEqual([2, 3, 0])),
  own('p.swatch', { colour: '#ff8000', settings: { alpha: 128 } }, (o) => expect(o[0]).toEqual(['#ff800080'])),
  own('p.picker', { values: [1 / 3, 1, 1] }, (o) => expect(o[0]).toEqual(['#00ff00'])),
  own('p.wheel', { colour: '#ff0000', settings: { rule: 'Three' } }, (o) => expect(o[0]).toEqual(['#ff0000', '#00ff00', '#0000ff'])),
  own('p.wheel', { colour: '#ff0000', settings: { rule: 'Shades', count: 3 } }, (o) => expect(o[0]).toEqual(['#800000', '#ff0000', '#ff8080'])),
  own('p.wheel', { colour: '#ff0000', settings: { rule: 'Neighbours', count: 3 } }, (o) => expect(list(o[0])).toHaveLength(3)),
  // The middle of the lower right square is white, and what lies beyond the edges is the edge's.
  g('p.sampler', [P(0.75, 0.25, 0)], (o) => expect(o[0]).toBe('#ffffff'), { node: { file: PIC }, ctx: SEEN }),
  g('p.sampler', [P(-9, 99, 0)], (o) => expect(o[0]).toBe('#ff0000'), { node: { file: PIC }, ctx: SEEN }),
  // Laid over 0 to 10, repeated: 12.5 is 2.5 again, a quarter along; the lower left square is blue.
  g('p.sampler', [P(12.5, 2.5, 0)], (o) => expect(o[0]).toBe(1), { node: { file: PIC, settings: { x1: 10, y1: 10, tile: 'Repeat', channel: 'Blue' } }, ctx: SEEN }),
  g('p.sampler', [P(0.75, 0.75, 0)], (o) => expect(n(o[0])).toBeCloseTo(0.7152, 9), { node: { file: PIC, settings: { channel: 'Brightness' } }, ctx: SEEN }),
  bad('p.sampler', [P(0, 0, 0)], /Choose a picture/, { ctx: SEEN }),
  own('p.calendar', { text: '2027-03-15' }, (o) => expect(when(list(o[0])[0])).toBe('2027-03-15')),
  own('p.clock', { text: '14:30' }, (o) => expect(when(list(o[0])[0])).toMatch(/14:30/)),
  g('p.atom', ['Fe'], (o) => expect(o.slice(0, 4)).toEqual(['Iron', 'Fe', 26, 55.845])),
  g('p.atom', ['2'], (o) => {
    expect(o[0]).toBe('Helium');
    // Helium has no melting point at ordinary pressure.
    expect(o[9]).toEqual(NULLV);
    expect(n(o[10])).toBeCloseTo(4.22, 9);
  }),
  bad('p.atom', ['Kryptonite'], /There is no element "Kryptonite"/),
  own(
    'p.image',
    { file: PIC },
    (o) => {
      expect(String(list(o[0])[0])).toMatch(/^data:image\/png;base64,/);
      expect([o[1], o[2]]).toEqual([[2], [2]]);
    },
    SEEN,
  ),
  g('p.import3dm', ['*', 'Rim'], (o) => expect([o[1], o[2]]).toEqual([['Rim'], ['A']]), {
    node: { file: file('x.3dm', 'x') },
    ctx: {
      read: async () => [
        { value: RING, name: 'Rim', layer: 'A' },
        { value: RING, name: 'Hub', layer: 'B' },
      ],
    },
  }),
  bad('p.import3dm', ['*', '*'], /Choose a model file/),
  own('p.importxyz', { file: file('a.csv', 'x,y,z\n1,2,3\n4,5\n# 7,8,9\n6 , 7, 8, 9') }, (o, t) => {
    expect(list(o[0]).map(p)).toEqual([
      [1, 2, 3],
      [4, 5, 0],
      [6, 7, 8],
    ]);
    expect(t[1]?.map((b) => b.items)).toEqual([
      [1, 2, 3],
      [4, 5],
      [6, 7, 8, 9],
    ]);
  }),
  g(
    'p.importimage',
    [XY, 4, 2],
    (o) => {
      const m = o[0] as unknown as { m: TriMesh; colours: number[] };
      expect(m.m.indices).toHaveLength(2 * 2 * 2 * 3);
      expect(Math.max(...m.m.positions)).toBe(4);
      expect(m.colours.slice(0, 3)).toEqual([0, 0, 1]);
    },
    { node: { file: PIC }, ctx: SEEN },
  ),
  own('p.importpdb', { file: file('w.pdb', WATER) }, (o) => {
    expect(o[1]).toEqual(['O', 'H', 'H', 'Zn']);
    expect(o[3]).toEqual(['HOH1', 'HOH1', 'HOH1', 'ZN2']);
    // The two bonds of water, and none to the zinc.
    expect(list(o[5])).toHaveLength(2);
    expect(p(list(o[0])[1])[0]).toBeCloseTo(0.957, 9);
  }),
  ownFails('p.importpdb', { file: file('w.pdb', 'Nothing here') }, /holds no atoms/),
  own('p.importshp', { file: file('a.shp', shp()) }, (o, t) => {
    expect(paths(t[0])).toBe('{0;0}:2');
    expect(curveLength(crvOf(list(o[0])[0]))).toBeCloseTo(7, 12);
    expect(curveLength(crvOf(list(o[0])[1]))).toBeCloseTo(5, 12);
  }),
  own('p.importshp', { file: file('a.zip', zipSync({ 'parks.shp': shp(), 'parks.dbf': dbf() })) }, (o, t) => {
    expect(o[1]).toEqual(['NAME']);
    expect(t[2]?.[0]?.items).toEqual(['Cubbon Pk']);
  }),
  ownFails('p.importshp', { file: file('a.shp', 'no') }, /not a shapefile/),
  g('p.details', [['b']], (o) => expect(o.slice(1, 6)).toEqual([['Base'], ['Solids'], ['#ff0000'], ['solid'], ['b']]), { ctx: WITH_MODEL }),
  bad('p.details', [['zz']], /no object with the id zz/, { ctx: WITH_MODEL }),
  own('p.readfile', { file: file('a.txt', 'one\r\ntwo\n\nthree\n') }, (o) => expect(o[0]).toEqual(['one', 'two', '', 'three'])),
  own('p.readfile', { file: file('a.txt', 'one\ntwo\n\nthree\n'), settings: { by: 'By paragraphs' } }, (o) => expect(o[0]).toEqual(['one\ntwo', 'three\n'])),

  /* ----------------------------------------------------------------- model -- */
  g('p.modelkey', ['p*'], (o) => expect(o).toEqual([['project'], ['Turing'], ['part'], ['12'], ['a']]), { ctx: WITH_MODEL }),
  g('p.modelblock', [undefined], (o) => expect(o).toEqual([['Bolt'], [3], ['M6']]), { ctx: WITH_MODEL }),
  g(
    'p.modellayer',
    [undefined],
    (o) => {
      expect(o[0]).toEqual(['Default', 'Solids']);
      expect(o[2]).toEqual([false, true]);
      expect(o[5]).toEqual([0, 0.5]);
      expect(list(o[6])[0]).toEqual(NULLV);
    },
    { ctx: WITH_MODEL },
  ),
  g('p.modelobject', ['R*'], (o) => expect(o[5]).toEqual(['a', 'c']), { ctx: WITH_MODEL }),
  g('p.modelstyle', [undefined], (o) => expect(o).toEqual([['Default'], [2.5], ['Sans']]), { ctx: WITH_MODEL }),
  g('p.modelhatch', ['L*'], (o) => expect(o).toEqual([['Lines']]), { ctx: WITH_MODEL }),
  g('p.modellinetype', [undefined], (o) => expect(o).toEqual([['Continuous', 'Dashed']]), { ctx: WITH_MODEL }),
  own('p.modelwidth', { settings: { width: '0.7' } }, (o) => expect(o[0]).toEqual([0.7])),
  g('p.modelwidth', [0.33], (o) => expect(o[0]).toBe(0.33)),
  bad('p.modelwidth', [-1], /thinner than nought/),
  g('p.modelenvironment', [], (o) => expect(o).toEqual([['Studio', 'Sky'], ['Studio']]), { ctx: WITH_MODEL }),
  g('p.modelmaterial', ['br*'], (o) => expect([o[1], o[3]]).toEqual([['Brass'], [1]]), { ctx: WITH_MODEL }),
  g('p.modeldisplay', [undefined], (o) => expect(o).toEqual([['Wireframe', 'Shaded']]), { ctx: WITH_MODEL }),
  g(
    'p.modelview',
    [undefined],
    (o) => {
      // The plane of the top view is the world's own; that of the other faces its camera.
      near((list(o[1])[0] as { x: Vec3 }).x, [1, 0, 0], 12);
      near((list(o[1])[1] as { z: Vec3 }).z, [0, -1, 0], 12);
      expect(o[3]).toEqual([50, 35]);
    },
    { ctx: WITH_MODEL },
  ),
  g('p.modellayout', [undefined], (o) => expect(o).toEqual([['Page 1'], [420], [297], [4]]), { ctx: WITH_MODEL }),

  /* ------------------------------------------------------------------ util -- */
  gt(
    'p.cherry',
    [D3],
    (t) =>
      expect(t[0]).toEqual([
        { path: [0, 1], items: [5, 3] },
        { path: [0, 0], items: [1, 2] },
      ]),
    { node: { text: '{0;1}[2]\n{0;1}[-3]\n{0;0}' } },
  ),
  { id: 'p.cherry', trees: [D3], node: { text: '{0;9}[0]' }, fails: /no branch \{0;9\}/ },
  gt('p.jump', [D3], (t) => expect(t[0]).toEqual(D3)),
  gt('p.viewer', [D3], (t) => expect(t[0]?.[0]?.items.slice(0, 2)).toEqual(['2 branches, 5 things', '{0;0}  N = 2  1'])),
  own('p.scribble', { text: 'About here' }, (o) => expect(o).toEqual([])),
  // Behind the dam until the button is pressed; then what stands there, and that stays.
  gt('p.dam', [D3], (t) => expect(t[0]).toEqual([])),
  gt('p.dam', [D3], (t) => expect(t[0]).toEqual(D3), { ctx: { state: new Map([[pressedKey('p.dam'), 'settings.let']]) } }),
  gt('p.dam', [tree([[0], [9]])], (t) => expect(t[0]).toEqual(D3), { ctx: { state: new Map<string, unknown>([['dam:p.dam', D3]]) } }),
  // By itself: let through once it has been the same for so long.
  gt('p.dam', [tree([[0], [9]])], (t) => expect(t[0]?.[0]?.items).toEqual([9]), {
    node: { settings: { how: 'After a while', wait: 2 } },
    ctx: { now: () => 5000, state: new Map<string, unknown>([['dam-since:p.dam', { text: '{0}:9', at: 1000 }]]) },
  }),
  gt('p.recorder', [tree([[0], [9]])], (t) => expect(t[0]?.[0]?.items).toEqual([8, 9]), {
    node: { settings: { limit: 2 } },
    ctx: { state: new Map<string, unknown>([['record:p.recorder', tree([[0], [7, 8]])]]) },
  }),
  gt('p.recorder', [tree([[0], [9]])], (t) => expect(t[0]?.[0]?.items).toEqual([7, 8]), {
    node: { on: false },
    ctx: { state: new Map<string, unknown>([['record:p.recorder', tree([[0], [7, 8]])]]) },
  }),
  gt('p.recorder', [tree([[0], [9]])], (t) => expect(t[0]?.[0]?.items).toEqual([9]), {
    ctx: {
      state: new Map<string, unknown>([
        ['record:p.recorder', tree([[0], [7, 8]])],
        [pressedKey('p.recorder'), 'settings.clear'],
      ]),
    },
  }),
  gt('p.relay', [D3], (t) => expect(t[0]).toEqual(D3)),
  gt('simplify', [tree([[1, 0, 1], [1]], [[2, 0, 2], [2]])], (t) => expect(paths(t[0])).toBe('{1;1}:1 {2;2}:1')),
  gt('simplify', [tree([[0, 1, 0], [1]], [[0, 2, 0], [2]]), tree([[0], [true]])], (t) => expect(paths(t[0])).toBe('{1;0}:1 {2;0}:1')),
  gt('simplify', [tree([[0, 0], [1]])], (t) => expect(paths(t[0])).toBe('{0;0}:1')),
  gt('p.suirify', [tree([[0, 0, 1], [1]], [[0, 0, 2], [2]])], (t) => expect(paths(t[0])).toBe('{1}:1 {2}:1')),
  gt('p.suirify', [tree([[1, 0, 1], [1]], [[2, 0, 2], [2]])], (t) => expect(paths(t[0])).toBe('{1;1}:1 {2;2}:1')),
  gt('p.suirify', [tree([[0, 0], [1]])], (t) => expect(paths(t[0])).toBe('{0}:1')),
  own('p.trigger', {}, (o) => expect(o).toEqual([[false], [0]])),
  own('p.trigger', {}, (o) => expect(o).toEqual([[true], [1]]), { state: new Map<string, unknown>([[pressedKey('p.trigger'), 'settings.fire']]) }),
  own('p.trigger', {}, (o) => expect(o).toEqual([[true], [4]]), { state: new Map<string, unknown>([[ticksKey('p.trigger'), 4]]) }),
  own('p.timer', { settings: { every: 0.5 } }, (o) => expect(o).toEqual([[6], [3]]), { state: new Map<string, unknown>([[ticksKey('p.timer'), 6]]) }),
  gt('p.clusterin', [D3], (t) => expect(t[0]).toEqual(D3)),
  gt('p.clusterout', [D3], (t) => expect(t[0]).toEqual(D3)),
  (() => {
    const kept: Record<string, string> = {};
    return gt(
      'p.dataout',
      [
        tree([
          [0, 3],
          [1, 'two', RING, { t: 'null' }],
        ]),
      ],
      () =>
        expect(treeFromText(kept['data:Mine'] as string)).toEqual(
          tree([
            [0, 3],
            [1, 'two', RING, { t: 'null' }],
          ]),
        ),
      { node: { name: 'Mine' }, ctx: store(kept) },
    );
  })(),
  own('p.datain', { name: 'Mine' }, (_o, t) => expect(t[0]).toEqual(D3), store({ 'data:Mine': treeToText(D3) })),
  ownFails('p.datain', { name: 'Yours' }, /Nothing is kept under "Yours"/, store()),
  ownFails('p.datain', { name: 'Bad' }, /not data of a graph/, store({ 'data:Bad': '{}' })),
  gt('p.bake', [D3], (t) => expect(t[0]).toEqual(D3)),
  gt('p.print', [tree([[0], [1.5, 'two']])], (t) => expect(t[0]?.[0]?.items).toEqual(['1.5', 'two'])),
  // Played as a command it gives what was answered; otherwise what is typed in it, or wired in.
  own('p.getnumber', { text: '4' }, (o) => expect(o[0]).toEqual([4])),
  own('p.getnumber', { text: '4' }, (o) => expect(o[0]).toEqual([7]), { given: new Map([['p.getnumber', [7]]]) }),
  g('p.getnumber', [[5]], (o) => expect(o[0]).toEqual([5])),
  ownFails('p.getnumber', { text: '4', max: 3 }, /3 at most/),
  own('p.getint', { text: '4.6' }, (o) => expect(o[0]).toEqual([5])),
  own('p.getbool', { text: 'true' }, (o) => expect(o[0]).toEqual([true])),
  own('p.getfile', { text: 'a.txt' }, (o) => expect(o[0]).toEqual(['a.txt'])),
  own('p.getgeo', { refs: ['a'] }, (o) => expect(o[0]).toEqual([RING]), WITH_MODEL),
  g('p.getline', [[{ t: 'line', a: [0, 0, 0], b: [1, 2, 3] }]], (o) => expect(lineOf(list(o[0])[0]).b).toEqual([1, 2, 3])),
  own('p.getplane', { text: '1,2,3' }, (o) => expect((list(o[0])[0] as { o: Vec3 }).o).toEqual([1, 2, 3])),
  own('p.getpoint', { text: '1,2,3\n4,5,6' }, (o) =>
    expect(list(o[0]).map(p)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]),
  ),
  own('p.getstring', { text: 'Hello there' }, (o) => expect(o[0]).toEqual(['Hello there'])),
  g('p.landscape', [[0, 1, 2, 3, 9, 3], 3, XY, 10, 5, 2], (o) => {
    expect((o[0] as { m: TriMesh }).m.indices).toHaveLength(12);
    expect(p(o[1])).toEqual([0, 0, 0]);
    expect(p(o[2])).toEqual([5, 5, 2]);
  }),
  bad('p.landscape', [[0, 1], 3, XY, 10, 5, 2], /two rows of values/),
  own('p.genes', { values: [0.123, 5, -1], settings: { count: 4 }, min: 0, max: 2, step: 0.05 }, (o) => expect(o[0]).toEqual([0.1, 2, 0, 1])),
  // The parameters of the earlier batches hold data of their own too.
  own('p.number', { text: '1\n2.5' }, (o) => expect(o[0]).toEqual([1, 2.5])),
  own(
    'p.point',
    { refs: ['b'], text: '3,4,5' },
    (o) =>
      expect(list(o[0]).map(p)).toEqual([
        [1, 1, 1],
        [3, 4, 5],
      ]),
    WITH_MODEL,
  ),
  own('p.curve', { refs: ['a'] }, (o) => expect(o[0]).toEqual([RING]), WITH_MODEL),
];
