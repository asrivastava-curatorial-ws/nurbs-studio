/**
 * Rhino .3dm files, out and back: a model with every kind of thing a Rhino file has a place for,
 * written by the app and read again; and Rhino's own checks of the polysurfaces written.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { arc, curveLength, dist, type Matrix, type NurbsSurface, surfacePoint, type Vec3 } from '../../src/lib/nurbs/core';
import { DEFAULT_MATERIAL, type ModelObject, make } from '../../src/lib/nurbs/model';
import type { Note } from '../../src/lib/nurbs/notes';
import { noteMeasure } from '../../src/lib/nurbs/notes';
import { type OcShape, occt } from '../../src/lib/nurbs/occt';
import { type BrepParts, readBrep, writeBrep } from '../../src/lib/nurbs/rhino-brep';
import { exportAs, openInto, readModelFile } from '../../src/studio/files';
import { starter } from '../../src/studio/session';
import type { Doc } from '../../src/studio/types';
import { desk, loadOcct, loadRhino } from './helpers';

// biome-ignore lint/suspicious/noExplicitAny: rhino3dm's own types are far larger than what is used of them here.
let r: any;
beforeAll(async () => {
  await loadOcct();
  r = await loadRhino();
}, 60_000);

const XY = { o: [0, 0, 0] as Vec3, x: [1, 0, 0] as Vec3, y: [0, 1, 0] as Vec3, z: [0, 0, 1] as Vec3 };
const box = (min: Vec3, max: Vec3) => occt<OcShape>('box', { min, max });
const rod = (base: Vec3, axis: Vec3, radius: number, height: number) => occt<OcShape>('cylinder', { base, axis, radius, height });
const cut = (a: OcShape, b: OcShape) => occt<OcShape>('boolean', { kind: 'difference', a: a.brep, b: [b.brep] });
const doc = (objects: ModelObject[], more: Partial<Doc> = {}): Doc => ({ ...starter(), objects, ...more });
const saved = async (d: Doc): Promise<File> => {
  const out = await exportAs({ doc: d }, '3dm', d.objects);
  return new File([out.data as Uint8Array<ArrayBuffer>], out.name);
};
/** Saved as a Rhino file and opened again. */
const back = async (d: Doc) => readModelFile(await saved(d), () => undefined, d.units, true);
const only = async (o: ModelObject, more: Partial<Doc> = {}): Promise<ModelObject> => {
  const got = await back(doc([o], more));
  expect(got.notes).toEqual([]);
  expect(got.objects).toHaveLength(1);
  return got.objects[0] as ModelObject;
};
const near = (a: readonly number[] | undefined, b: readonly number[], digits = 9) => {
  expect(a).toHaveLength(b.length);
  b.forEach((v, i) => {
    expect((a as readonly number[])[i]).toBeCloseTo(v, digits);
  });
};

describe('polysurfaces in Rhino’s form', () => {
  const solids: [string, () => Promise<OcShape>][] = [
    ['a box', () => box([0, 0, 0], [1, 2, 3])],
    ['a rod', () => rod([1, 2, 3], [0, 0, 1], 2, 5)],
    ['a ball', () => occt('sphere', { center: [1, 1, 1], radius: 2 })],
    ['a cone', () => occt('cone', { base: [0, 0, 0], axis: [0, 0, 1], radius: 2, height: 5 })],
    ['a ring', () => occt('torus', { center: [0, 0, 0], major: 5, minor: 1 })],
    ['a block with a hole through it', async () => cut(await box([0, 0, 0], [10, 10, 10]), await rod([5, 5, -1], [0, 0, 1], 2, 12))],
    ['a rod bored across', async () => cut(await rod([0, 0, 0], [0, 0, 1], 3, 12), await rod([-5, 0, 6], [1, 0, 0], 1.5, 12))],
    ['a block with every edge rounded', async () => occt('fillet', { brep: (await box([0, 0, 0], [10, 10, 10])).brep, radius: 1, edges: [] })],
    ['a hollowed block', async () => occt('shell', { brep: (await box([0, 0, 0], [10, 10, 10])).brep, thickness: 1, faces: [0] })],
  ];
  it.each(solids)('%s is sound and solid there, and the same when it comes back', async (_name, make) => {
    const s = await make();
    const parts = await occt<BrepParts>('toParts', { brep: s.brep });
    const b = writeBrep(r, parts);
    expect(b, 'Rhino’s own library calls it sound').not.toBeNull();
    expect(b.isSolid).toBe(true);
    const again = await occt<OcShape>('fromParts', { parts: readBrep(r, b) });
    expect(again.solid).toBe(true);
    expect(again.faces).toBe(s.faces);
    expect(again.volume / s.volume).toBeCloseTo(1, 5);
    expect(again.area / s.area).toBeCloseTo(1, 5);
  });
  it('reads one made by Rhino’s library, turned surfaces and all', async () => {
    const b = r.Brep.createFromCylinder(new r.Cylinder(new r.Circle(5), 10), true, true);
    const s = await occt<OcShape>('fromParts', { parts: readBrep(r, b) });
    expect(s.solid).toBe(true);
    expect(s.volume).toBeCloseTo(250 * Math.PI, 5);
  });
});

describe('a Rhino file, out and back', () => {
  it('keeps curves exactly, an arc an arc', async () => {
    const c = arc([1, 2, 3], [1, 0, 0], [0, 1, 0], 5, 0, 4);
    const o = await only(make('curve', 'Default', { curve: c }, 'Rim'));
    expect(o.name).toBe('Rim');
    expect(o.curve?.degree).toBe(2);
    expect(curveLength(o.curve as never)).toBeCloseTo(20, 9);
  });
  it('keeps a surface a surface and a trimmed solid a solid', async () => {
    const s: NurbsSurface = {
      degreeU: 2,
      degreeV: 1,
      knotsU: [0, 0, 0, 1, 1, 1],
      knotsV: [0, 0, 1, 1],
      points: [
        [
          [0, 0, 0],
          [0, 5, 0],
        ],
        [
          [5, 0, 5],
          [5, 5, 5],
        ],
        [
          [10, 0, 0],
          [10, 5, 0],
        ],
      ],
      weights: [
        [1, 1],
        [0.5, 0.5],
        [1, 1],
      ],
    };
    const o = await only(make('surface', 'Default', { surface: s }));
    expect(o.kind).toBe('surface');
    near(surfacePoint(o.surface as NurbsSurface, 0.3, 0.6), surfacePoint(s, 0.3, 0.6));
    const solid = await cut(await box([0, 0, 0], [10, 10, 10]), await rod([5, 5, -1], [0, 0, 1], 2, 12));
    const p = await only(make('brep', 'Solids', { brep: solid }, 'Plate'));
    expect(p).toMatchObject({ kind: 'brep', name: 'Plate', brep: { solid: true, faces: 7 } });
    expect(p.brep?.volume).toBeCloseTo(1000 - 40 * Math.PI, 5);
  });
  it('keeps a mesh’s quads, its places on a picture and its colours', async () => {
    const mesh = {
      positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 2, 0, 0],
      indices: [0, 1, 2, 0, 2, 3, 1, 4, 2],
      faces: [
        [0, 1, 2, 3],
        [1, 4, 2],
      ],
      uv: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5],
      colours: [1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0],
    };
    expect((await only(make('mesh', 'Meshes', { mesh }))).mesh).toEqual(mesh);
  });
  it('brings a SubD back as the SubD it was, sharp edges and all', async () => {
    const cage = {
      vertices: [
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
        [0, 1, 0],
        [1, 1, 1],
        [2, 1, 0],
      ] as Vec3[],
      faces: [
        [0, 1, 4, 3],
        [1, 2, 5, 4],
      ],
      creases: ['1-4'],
    };
    const o = await only(make('subd', 'Default', { subd: { cage, level: 2 } }));
    expect(o.subd?.cage).toEqual(cage);
    expect(o.user).toBeUndefined();
  });
  it('reads a SubD made by Rhino’s library', async () => {
    const file = new r.File3dm();
    file.objects.add(r.SubD.createFromCylinder(new r.Cylinder(new r.Circle(5), 10), 6, 2, r.SubDEndCapStyle.Quads, r.SubDEdgeTag.Crease, r.SubDComponentLocation.ControlNet), new r.ObjectAttributes());
    const got = await readModelFile(new File([file.toByteArray()], 'rhino.3dm'), () => undefined, 'mm', true);
    const { cage } = (got.objects[0] as ModelObject).subd as NonNullable<ModelObject['subd']>;
    expect(cage.faces.length).toBeGreaterThanOrEqual(12);
    expect(cage.faces.flat().every((i) => i >= 0 && i < cage.vertices.length)).toBe(true);
    expect(cage.creases?.length).toBe(12);
  });
  it('keeps points and point clouds', async () => {
    expect((await only(make('point', 'Default', { point: [1, 2, 3] }))).point).toEqual([1, 2, 3]);
    expect((await only(make('cloud', 'Default', { cloud: { points: [0, 0, 0, 1, 2, 3, 4, 5, 6] } }))).cloud?.points).toEqual([0, 0, 0, 1, 2, 3, 4, 5, 6]);
  });

  const TURNED = { o: [5, 5, 5] as Vec3, x: [0, 1, 0] as Vec3, y: [0, 0, 1] as Vec3, z: [1, 0, 0] as Vec3 };
  const notes: [string, Note][] = [
    ['text on a plane of its own', { type: 'text', at: [5, 5, 5], text: 'Two\nlines', height: 3, plane: TURNED, align: 'middle', bold: true, font: 'Serif' }],
    ['a dot', { type: 'dot', at: [1, 1, 1], text: 'A1' }],
    [
      'a leader',
      {
        type: 'leader',
        points: [
          [0, 0, 0],
          [5, 5, 0],
          [9, 5, 0],
        ],
        text: 'Drill here',
        height: 2,
        plane: { ...XY },
      },
    ],
    ['an aligned dimension', { type: 'linear', a: [0, 0, 0], b: [3, 4, 0], line: [-2, 4, 0], plane: XY, axis: 'aligned', height: 2 }],
    ['a dimension across', { type: 'linear', a: [0, 0, 0], b: [7, 4, 0], line: [3, 8, 0], plane: XY, axis: 'x', height: 1.5, text: 'about <>' }],
    ['a dimension up and down', { type: 'linear', a: [0, 0, 0], b: [7, 4, 0], line: [9, 2, 0], plane: XY, axis: 'y', height: 1.5 }],
    ['an angle', { type: 'angle', center: [1, 1, 0], a: [5, 1, 0], b: [1, 6, 0], at: [3, 3, 0], plane: { ...XY, o: [1, 1, 0] }, height: 1 }],
    ['a radius', { type: 'radius', center: [1, 1, 0], on: [4, 1, 0], at: [7, 2, 0], height: 1, plane: { ...XY, o: [1, 1, 0] } }],
    ['a diameter', { type: 'diameter', center: [1, 1, 0], on: [4, 1, 0], at: [7, 1, 0], height: 1, plane: { ...XY, o: [1, 1, 0] } }],
    ['an ordinate', { type: 'ordinate', point: [4, 3, 0], at: [4, 9, 0], plane: { ...XY, o: [1, 1, 0] }, axis: 'x', height: 1 }],
  ];
  it.each(notes)('keeps %s', async (_name, note) => {
    const got = (await only(make('note', 'Default', { note }))).note as Note;
    expect(got.type).toBe(note.type);
    if (noteMeasure(note) !== null) expect(noteMeasure(got)).toBeCloseTo(noteMeasure(note) as number, 6);
    if ('height' in note) expect((got as { height: number }).height).toBeCloseTo(note.height, 9);
    if ('text' in note) expect((got as { text: string }).text).toBe(note.text);
    if (note.type === 'text') {
      expect(got).toMatchObject({ align: 'middle', bold: true, font: 'Serif' });
      near((got as { at: Vec3 }).at, note.at);
      near((got as { plane: { x: Vec3 } }).plane.x, TURNED.x);
    }
    if (note.type === 'leader')
      (got as unknown as { points: Vec3[] }).points.forEach((p, i) => {
        near(p, note.points[i] as Vec3);
      });
    if (note.type === 'ordinate') near((got as { point: Vec3 }).point, note.point);
  });
  it('keeps a filled hatch with the hole in it, and draws one of lines as its lines', async () => {
    const ring = (a: number, b: number): Vec3[] => [
      [a, a, 0],
      [b, a, 0],
      [b, b, 0],
      [a, b, 0],
    ];
    const hatch: Note = { type: 'hatch', loops: [ring(0, 10), ring(3, 6)], plane: XY, pattern: 'Solid', angle: 0, spacing: 1 };
    const got = (await only(make('note', 'Default', { note: hatch }))).note as Extract<Note, { type: 'hatch' }>;
    expect(got).toMatchObject({ type: 'hatch', pattern: 'Solid' });
    expect(got.loops.map((l) => l.length)).toEqual([4, 4]);
    const lined = await back(doc([make('note', 'Default', { note: { ...hatch, pattern: 'Lines', spacing: 2 } }, 'H')]));
    expect(lined.objects.length).toBeGreaterThan(4);
    expect(lined.objects.every((o) => o.kind === 'curve' && o.name === 'H')).toBe(true);
  });
  it('keeps lights', async () => {
    const lights = [
      { type: 'point', position: [1, 2, 3], colour: '#ff8800', power: 1.5 },
      { type: 'spot', position: [1, 2, 3], target: [1, 2, 0], colour: '#ffffff', power: 2, angle: 40 },
      { type: 'sun', position: [0, 0, 10], target: [1, 1, 0], colour: '#ffffff', power: 2, on: false },
      { type: 'tube', position: [0, 0, 0], target: [5, 0, 0], colour: '#ffffff', power: 2 },
      { type: 'area', position: [5, 5, 5], target: [5, 5, 0], colour: '#ffffff', power: 2, size: [4, 2], across: [1, 0, 0] },
    ] as const;
    for (const light of lights) {
      const got = (await only(make('light', 'Default', { light: light as never }))).light;
      expect(got).toMatchObject({ type: light.type, colour: light.colour, ...('on' in light ? { on: false } : {}) });
      near(got?.position, light.position, 6);
      if ('size' in light) near(got?.size, light.size, 6);
      if ('angle' in light) expect(got?.angle).toBeCloseTo(light.angle, 6);
      if (light.type === 'tube') near(got?.target, light.target, 9);
    }
  });
  it('keeps what an object is dressed in: its colour, material, line, group, texts, hiding and locking', async () => {
    const o: ModelObject = {
      ...make('point', 'Marks', { point: [0, 0, 0] }, 'P'),
      colour: '#123456',
      material: { ...DEFAULT_MATERIAL, name: 'Brass', colour: '#b08d57', metal: 0.9, rough: 0.25, clear: 0.5 },
      linetype: 'DashDot',
      group: 'Set A',
      user: { part: '12-3', note: 'α β' },
      link: 'https://example.org/',
      hidden: true,
    };
    const got = await back(
      doc([o, { ...make('point', 'Marks', { point: [1, 1, 1] }), locked: true, group: 'Set A' }], {
        layers: [
          { name: 'Default', colour: '#000000' },
          { name: 'Marks', colour: '#ff0000', locked: true, linetype: 'Hidden' },
          { name: 'Off', colour: '#00ff00', hidden: true },
        ],
      }),
    );
    expect(got.objects[0]).toMatchObject({ name: 'P', layer: 'Marks', colour: '#123456', linetype: 'DashDot', group: 'Set A', user: o.user, link: o.link, hidden: true });
    expect(got.objects[0]?.material).toMatchObject({ name: 'Brass', colour: '#b08d57' });
    expect(got.objects[0]?.material?.metal).toBeCloseTo(0.9, 5);
    expect(got.objects[0]?.material?.rough).toBeCloseTo(0.25, 5);
    expect(got.objects[0]?.material?.clear).toBeCloseTo(0.5, 5);
    expect(got.objects[1]).toMatchObject({ locked: true, group: 'Set A' });
    expect(got.layers).toEqual([
      { name: 'Default', colour: '#000000' },
      { name: 'Marks', colour: '#ff0000', locked: true, linetype: 'Hidden' },
      { name: 'Off', colour: '#00ff00', hidden: true },
    ]);
  });
  it('keeps blocks, one inside another, where each stands', async () => {
    const at = (x: number, y: number, z: number): Matrix => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
    const pin = { name: 'Pin', base: [0, 0, 0] as Vec3, objects: [make('brep', 'Default', { brep: await rod([0, 0, 0], [0, 0, 1], 1, 4) })] };
    const pair = {
      name: 'Pair',
      base: [0, 0, 0] as Vec3,
      objects: [make('instance', 'Default', { instance: { block: 'Pin', matrix: at(0, 0, 0) } }), make('instance', 'Default', { instance: { block: 'Pin', matrix: at(5, 0, 0) } })],
    };
    const idle = { name: 'Idle', base: [0, 0, 0] as Vec3, objects: [make('point', 'Default', { point: [0, 0, 0] })] };
    const got = await back(doc([make('instance', 'Default', { instance: { block: 'Pair', matrix: at(1, 2, 3) } })], { blocks: [pair, pin, idle] }));
    expect(got.whole?.blocks.map((b) => [b.name, b.objects.length]).sort()).toEqual([
      ['Pair', 2],
      ['Pin', 1],
    ]);
    expect(got.objects[0]?.instance).toEqual({ block: 'Pair', matrix: at(1, 2, 3) });
    expect(got.whole?.blocks.find((b) => b.name === 'Pin')?.objects[0]?.brep?.volume).toBeCloseTo(4 * Math.PI, 5);
  });
  it('keeps the model’s unit, tolerance, notes, texts, views and planes', async () => {
    const view = { name: 'Perspective' as const, position: [10, -20, 30] as Vec3, target: [1, 2, 3] as Vec3, up: [0, 0, 1] as Vec3, half: 12, parallel: false, lens: 35 };
    const d = doc([make('point', 'Default', { point: [1, 2, 3] })], { units: 'in', tolerance: 0.002, notes: 'Mind the gap', user: { job: '77' } });
    const got = (await back({ ...d, named: { ...d.named, views: { Front: view, Flat: { ...view, parallel: true } }, cplanes: { Side: { ...TURNED } } } })).whole as Doc;
    expect(got).toMatchObject({ units: 'in', notes: 'Mind the gap', user: { job: '77' } });
    expect(got.tolerance).toBeCloseTo(0.002, 9);
    expect(got.named.cplanes.Side).toEqual(TURNED);
    near(got.named.views.Front?.position, view.position);
    near(got.named.views.Front?.target, view.target);
    expect(got.named.views.Front).toMatchObject({ parallel: false });
    expect(got.named.views.Front?.lens).toBeCloseTo(35, 3);
    expect(got.named.views.Flat?.parallel).toBe(true);
    expect(got.named.views.Flat?.half).toBeCloseTo(12, 6);
  });
  it('is brought to the unit of the model it is merged into, blocks and solids too', async () => {
    const d = desk();
    await d.type('Points 1,1,1 Enter');
    const file = await saved(
      doc([make('brep', 'Solids', { brep: await box([0, 0, 0], [1, 2, 3]) }), make('note', 'Default', { note: { type: 'text', at: [2, 0, 0], text: 'x', height: 1 } })], { units: 'cm' }),
    );
    await openInto(d.session, file, true);
    expect(d.objects()).toHaveLength(3);
    expect(d.objects('brep')[0]?.brep?.volume).toBeCloseTo(6000, 4);
    expect(d.objects('note')[0]?.note).toMatchObject({ at: [20, 0, 0], height: 10 });
    await openInto(d.session, file, false);
    expect(d.session.doc.units).toBe('cm');
    expect(d.objects('brep')[0]?.brep?.volume).toBeCloseTo(6, 6);
  });
  it('says what a Rhino file has no place for', async () => {
    const out = await exportAs({ doc: doc([make('clip', 'Default', { clip: { plane: XY, size: 10 } }), make('point', 'Default', { point: [0, 0, 0] })]) }, '3dm', [
      make('clip', 'Default', { clip: { plane: XY, size: 10 } }),
      make('point', 'Default', { point: [0, 0, 0] }),
    ]);
    expect(out.note).toMatch(/clipping plane: left out/);
  });
  it('is written so that Rhino 7 opens it', async () => {
    const file = r.File3dm.fromByteArray(new Uint8Array(await (await saved(doc([make('point', 'Default', { point: [0, 0, 0] })]))).arrayBuffer()));
    expect(file.archiveVersion).toBe(70);
    expect(dist([0, 0, 0], [0, 0, 0])).toBe(0);
  });
});
