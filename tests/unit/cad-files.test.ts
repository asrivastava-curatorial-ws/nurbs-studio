import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { acisUnit } from '../../src/lib/nurbs/acis';
import { lossesOf } from '../../src/lib/nurbs/cad-ops';
import { acisParts } from '../../src/lib/nurbs/dxf-read';
import { readFreecad } from '../../src/lib/nurbs/fcstd';
import { boundsOf, type ModelObject } from '../../src/lib/nurbs/model';
import { flatParts, type SkpDrawing, writeSkp } from '../../src/lib/nurbs/skp';
import { useDwg } from '../../src/platform/dwg';
import { exportAs, readModelFile } from '../../src/studio/files';
import { starter } from '../../src/studio/session';
import type { Doc } from '../../src/studio/types';
import { desk, loadCad, loadOcct } from './helpers';

const sample = (name: string): File => new File([readFileSync(new URL(`./fixtures/cad/${name}`, import.meta.url))], name);
const read = (name: string, units: Doc['units'] = 'mm', opening = false) => readModelFile(sample(name), () => undefined, units, opening);
const volume = (list: readonly ModelObject[]): number => list.reduce((n, o) => n + (o.brep?.solid ? (o.brep.volume ?? 0) : 0), 0);
const size = (list: readonly ModelObject[]): number[] => {
  const b = boundsOf(list) as { min: readonly number[]; max: readonly number[] };
  return b.max.map((v, i) => Number((v - (b.min[i] as number)).toFixed(4)));
};

beforeAll(async () => {
  await loadOcct();
  loadCad();
}, 60_000);

describe('parts of other CAD programs', () => {
  it('reads a SolidWorks part', async () => {
    const r = await read('cut_two_dir_unequal.SLDPRT');
    expect(r.objects).toHaveLength(1);
    expect(r.objects[0]?.brep?.solid).toBe(true);
    expect(volume(r.objects)).toBeCloseTo(46_300, 3);
    expect(r.objects[0]?.colour).toBe('#cad1ee');
  }, 60_000);

  it('reads a Fusion document with two bodies, by their names', async () => {
    const r = await read('box_join_two.f3d');
    expect(r.objects.map((o) => o.name)).toEqual(['BlockA', 'BlockB']);
    expect(volume(r.objects)).toBeCloseTo(20_000, 3);
  }, 60_000);

  it('reads a Parasolid file, whose unit is the metre', async () => {
    const r = await read('Cylinder_50x50.x_t');
    expect(volume(r.objects)).toBeCloseTo(Math.PI * 25 ** 2 * 50, 2);
    expect(size(r.objects).map(Math.round)).toEqual([50, 50, 50]);
    // Opened by itself it is in millimetres all the same: a Parasolid file is always in metres, whatever the part was drawn in.
    const own = await read('Cylinder_50x50.x_t', 'in', true);
    expect(own.units ?? 'mm').toBe('mm');
    expect(size(own.objects).map(Math.round)).toEqual([50, 50, 50]);
  }, 60_000);

  it('reads an ACIS file that breaks a rule of its own, and says so', async () => {
    const r = await read('Assembly_moved.sat');
    expect(r.objects.some((o) => o.brep?.solid)).toBe(true);
    expect(volume(r.objects)).toBeCloseTo(100, 6);
    expect(r.notes.join(' ')).toMatch(/breaks rules of its own format/);
  }, 60_000);

  it('says plainly when a file is not what its name says', async () => {
    for (const name of ['words.sldprt', 'words.x_t', 'words.sat', 'words.ipt', 'words.skp', 'words.FCStd'])
      await expect(
        readModelFile(new File(['These are only words.\nNothing more.'], name), () => undefined),
        name,
      ).rejects.toThrow(/could not be read|not a FreeCAD/);
  }, 60_000);

  it('tells what was lost in a few words', () => {
    expect(lossesOf({ decode_report: { losses: [{ severity: 'info', code: { kind: 'geometry_not_transferred', code: 'geometry.x' } }] } })).toEqual([]);
    expect(lossesOf({ decode_report: { losses: [{ severity: 'warning', code: { kind: 'topology_not_transferred', code: 'topology.loop-ring-unresolved' } }] } })[0]).toMatch(/could not be read/);
    expect(lossesOf({ decode_report: { losses: [], coverage: { unknown_surface_faces: 2 } } })[0]).toMatch(/faces or edges/);
    expect(lossesOf({ decode_report: { losses: [{ severity: 'warning', code: { kind: 'assembly_components_external' } }] } })[0]).toMatch(/files of their own/);
  });

  it('knows the unit an ACIS file states, in words and in bytes', () => {
    const words = (unit: string) => new TextEncoder().encode(`700 0 1 0\n16 Autodesk AutoCAD 18 ASM 219.0.0.5600 NT 24 Mon Dec 28 10:00:00 2026\n${unit}\nbody $-1 #\n`);
    expect(acisUnit(words('25.4 9.9999999999999995e-07 1e-10'), false)).toBe(25.4);
    expect(acisUnit(words('body $-1 $1 $-1 $-1 #'), false)).toBe(1);
    const bytes = new Uint8Array(200);
    bytes.set(new TextEncoder().encode('ACIS BinaryFile'));
    let at = 15 + 16;
    for (const w of ['Autodesk', 'ASM', 'today']) {
      bytes[at] = 7;
      bytes[at + 1] = w.length;
      bytes.set(new TextEncoder().encode(w), at + 2);
      at += 2 + w.length;
    }
    bytes[at] = 6;
    new DataView(bytes.buffer).setFloat64(at + 1, 1000, true);
    expect(acisUnit(bytes, true)).toBe(1000);
    expect(acisUnit(new Uint8Array(20), true)).toBe(1);
  });
});

describe('FreeCAD documents', () => {
  it('brings in a body, not the steps it was made by', async () => {
    const r = await read('chamfer_sides.FCStd');
    expect(r.objects.map((o) => o.name)).toEqual(['Body']);
    expect(volume(r.objects)).toBeCloseTo(5925, 6);
  }, 60_000);

  it('keeps the colours of faces and how clear a shape is', async () => {
    const [o] = (await read('gui_appearance.FCStd')).objects as [ModelObject];
    expect(o.name).toBe('ColoredModel');
    expect(new Set(o.faceColours).size).toBeGreaterThan(3);
    expect(o.material?.clear).toBeCloseTo(0.12, 6);
  }, 60_000);

  it('puts links and parts where they stand', () => {
    const at = (x: number) => `<PropertyPlacement Px="${x}" Py="0" Pz="0" Q0="0" Q1="0" Q2="0.7071067811865476" Q3="0.7071067811865476"/>`;
    const property = (name: string, inside: string) => `<Property name="${name}" type="x">${inside}</Property>`;
    const thing = (name: string, ...props: string[]) => `<Object name="${name}"><Properties Count="${props.length}">${props.join('')}</Properties></Object>`;
    const xml = `<?xml version='1.0'?><Document><Objects Count="4">
      <Object type="Part::Feature" name="Peg"/><Object type="App::Part" name="Frame"/><Object type="App::Link" name="Copy"/><Object type="Part::Feature" name="Unseen"/></Objects>
      <ObjectData>${thing('Peg', property('Label', '<String value="A peg"/>'), property('Placement', at(5)), property('Shape', '<Part file="Peg.Shape.brp"/>'))}
      ${thing('Frame', property('Placement', at(100)), property('Group', '<LinkList count="1"><Link value="Peg"/></LinkList>'))}
      ${thing('Copy', property('Label', '<String value="Another"/>'), property('Placement', at(7)), property('LinkedObject', '<XLink file="" name="Peg"/>'))}
      ${thing('Unseen', property('Visibility', '<Bool value="false"/>'), property('Shape', '<Part file="Peg.Shape.brp"/>'))}</ObjectData></Document>`;
    const brep = `DBRep_DrawableShape\n${'0 '.repeat(40)}`;
    const zip = zipOf({ 'Document.xml': xml, 'Peg.Shape.brp': brep });
    const { shapes } = readFreecad(zip);
    expect(shapes.map((s) => s.name)).toEqual(['A peg', 'Another']);
    // In its frame: turned by 90 degrees about z and moved to x = 100, on top of what its shape holds already.
    expect(shapes[0]?.matrix?.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, -1, 0, 100, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    // A link stands in its own place alone: the peg's 5 along x is taken back.
    expect(shapes[1]?.matrix?.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0, 2, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });
});

describe('AutoCAD drawings', () => {
  afterEach(() => useDwg(null));
  const line = (type: string, ...pairs: (string | number)[]) => ['0', type, ...pairs.map(String)].join('\n');
  const drawing = (entities: string, more: { blocks?: string; tables?: string } = {}) =>
    [
      '0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC',
      `0\nSECTION\n2\nTABLES${more.tables ? `\n${more.tables}` : ''}\n0\nENDSEC`,
      `0\nSECTION\n2\nBLOCKS${more.blocks ? `\n${more.blocks}` : ''}\n0\nENDSEC`,
      `0\nSECTION\n2\nENTITIES\n${entities}\n0\nENDSEC\n0\nEOF\n`,
    ].join('\n');

  it('come in by way of DXF, with their solids beside it', async () => {
    const sat = new Uint8Array(readFileSync(new URL('./fixtures/cad/Assembly_moved.sat', import.meta.url)));
    const dxf = new TextEncoder().encode(
      drawing(
        [line('LINE', 8, 'Walls', 10, 0, 20, 0, 30, 0, 11, 50, 21, 0, 31, 0), line('INSERT', 8, '0', 2, 'Bolt', 10, 200, 20, 0, 30, 0), line('INSERT', 8, '0', 2, 'Bolt', 10, 300, 20, 0, 30, 0)].join(
          '\n',
        ),
        {
          blocks: `${line('BLOCK', 2, 'Bolt', 10, 10, 20, 0, 30, 0)}\n${line('POINT', 8, '0', 10, 10, 20, 0, 30, 0)}\n0\nENDBLK`,
        },
      ),
    );
    const asked: string[] = [];
    useDwg(async (what) => {
      asked.push(what);
      const list = new TextEncoder().encode(
        JSON.stringify({
          version: 'AC1032',
          dxf: dxf.length,
          bodies: [
            { kind: 'solid', layer: 'Steel', index: 1, block: '', binary: false, bytes: sat.length },
            { kind: 'solid', layer: 'Steel', rgb: [1, 2, 3], block: 'Bolt', binary: false, bytes: sat.length },
            { kind: 'solid', layer: 'Steel', block: '', binary: false, bytes: 5 },
          ],
        }),
      );
      const out = new Uint8Array(4 + list.length + dxf.length + 2 * sat.length + 5);
      new DataView(out.buffer).setUint32(0, list.length, true);
      out.set(list, 4);
      out.set(dxf, 4 + list.length);
      out.set(sat, 4 + list.length + dxf.length);
      out.set(sat, 4 + list.length + dxf.length + sat.length);
      return out;
    });
    const r = await readModelFile(new File(['AC1032 and the rest'], 'plan.dwg'), () => undefined, 'mm');
    expect(asked).toEqual(['read']);
    expect(r.objects.filter((o) => o.kind === 'curve')).toHaveLength(1);
    expect(r.objects.filter((o) => o.kind === 'instance')).toHaveLength(2);
    const solids = r.objects.filter((o) => o.brep);
    expect(solids.map((o) => [o.layer, o.colour])).toEqual([
      ['Steel', '#ff0000'],
      ['Steel', '#ff0000'],
    ]);
    // The file says metres of itself; in the drawing its numbers count as they are.
    expect(volume(solids)).toBeCloseTo(100 / acisUnit(sat, false) ** 3, 9);
    const bolt = r.blocks.find((b) => b.name === 'Bolt');
    expect(bolt?.objects.filter((o) => o.brep).map((o) => o.colour)).toEqual(['#010203', '#010203']);
    // Both the point and the solids are counted from the block's base.
    expect(bolt?.objects.find((o) => o.point)?.point).toEqual([0, 0, 0]);
    const low = (list: readonly ModelObject[]) => (boundsOf(list) as { min: readonly number[] }).min[0] as number;
    expect(low(bolt?.objects.filter((o) => o.brep) ?? [])).toBeCloseTo(low(solids) - 10, 6);
    expect(r.notes.join(' ')).toMatch(/1 of its 3 solids and regions could not be read/);
  }, 60_000);

  it('are not to be had in a browser, and what is none is refused', async () => {
    await expect(readModelFile(new File(['AC1032'], 'plan.dwg'), () => undefined)).rejects.toThrow(/by the NURBS Studio app itself, not in a web browser/);
    await expect(readModelFile(new File(['words'], 'plan.dwg'), () => undefined)).rejects.toThrow(/not an AutoCAD drawing/);
  });

  it('go out through DXF, for the year asked for', async () => {
    const years: string[] = [];
    useDwg(async (what, bytes, year) => {
      years.push(`${what} ${year}`);
      expect(new TextDecoder().decode(bytes)).toMatch(/LINE|POLYLINE/);
      return new TextEncoder().encode('AC1027');
    });
    const d = desk();
    await d.type('Line 0,0,0 10,0,0');
    expect((await exportAs({ doc: d.session.doc }, 'dwg', d.session.doc.objects)).name).toMatch(/\.dwg$/);
    await exportAs({ doc: d.session.doc }, 'dwg', d.session.doc.objects, { year: '2000', scheme: 'R12' });
    expect(years).toEqual(['write 2013', 'write 2000']);
    await expect(exportAs({ doc: d.session.doc }, 'dwg', d.session.doc.objects, { year: '1999' })).rejects.toThrow(/2000, 2004, 2007, 2010, 2013, 2018; 1999 is none/);
  });

  it('gives lines without an end, lines side by side and leaders with words from DXF', async () => {
    const entities = [
      line('LINE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 30, 21, 40, 31, 0),
      line('XLINE', 8, 'Aids', 10, 5, 20, 0, 30, 0, 11, 0, 21, 1, 31, 0),
      line('RAY', 8, 'Aids', 10, 5, 20, 0, 30, 0, 11, 1, 21, 0, 31, 0),
      line(
        'MLINE',
        8,
        '0',
        2,
        'STANDARD',
        40,
        1,
        70,
        0,
        71,
        1,
        72,
        2,
        73,
        2,
        10,
        0,
        20,
        0,
        30,
        0,
        ...[0, 100].flatMap((x) => [11, x, 21, 0, 31, 0, 12, 1, 22, 0, 32, 0, 13, 0, 23, 1, 33, 0, 74, 1, 41, 0, 75, 0, 74, 1, 41, -5, 75, 0]),
      ),
      line(
        'MULTILEADER',
        8,
        'Notes',
        300,
        'CONTEXT_DATA{',
        40,
        1,
        10,
        0,
        20,
        0,
        30,
        0,
        41,
        4,
        304,
        'Drill\\P\\H2x;here',
        12,
        70,
        22,
        50,
        32,
        0,
        302,
        'LEADER{',
        10,
        60,
        20,
        50,
        30,
        0,
        11,
        1,
        21,
        0,
        31,
        0,
        40,
        8,
        304,
        'LEADER_LINE{',
        10,
        10,
        20,
        10,
        30,
        0,
        305,
        '}',
        303,
        '}',
        301,
        '}',
      ),
    ].join('\n');
    const r = await readModelFile(new File([drawing(entities)], 'lines.dxf'), () => undefined, 'mm');
    const curves = r.objects.filter((o) => o.curve).map((o) => [o.layer, ...(o.curve?.points ?? [])]);
    // 100 by 50 or so: twice its diagonal each way.
    const far = 2 * Math.hypot(100, 50);
    expect(curves[1]?.[0]).toBe('Aids');
    expect((curves[1]?.[1] as number[] | undefined)?.[1]).toBeCloseTo(-far, 0);
    expect((curves[2]?.[2] as number[] | undefined)?.[0]).toBeCloseTo(5 + far, 0);
    expect(curves.slice(3)).toEqual([
      ['0', [0, 0, 0], [100, 0, 0]],
      ['0', [0, -5, 0], [100, -5, 0]],
    ]);
    const leader = r.objects.find((o) => o.note?.type === 'leader')?.note as unknown as { points: number[][]; text: string; height: number };
    expect(leader.points).toEqual([
      [10, 10, 0],
      [60, 50, 0],
      [68, 50, 0],
    ]);
    expect([leader.text, leader.height]).toEqual(['Drill\nhere', 4]);
  });

  it('finds the solids of a DXF file, in AutoCAD’s turned letters and in bytes', () => {
    const words = '400 0 1 0\n5 Mine 3 ACS 5 Today\n1 1e-6 1e-10\nbody $-1 #\n^caret';
    const turned = words.split('\n').map((l) =>
      [...l]
        .map((c) => (c.charCodeAt(0) <= 32 ? c : String.fromCharCode(159 - c.charCodeAt(0))))
        .join('')
        .replace(/\^/g, '^ '),
    );
    const solid = ['0', '3DSOLID', '5', '2A', '8', 'Steel', '62', '3', '70', '1', ...turned.flatMap((l) => ['1', l])].join('\n');
    const later = ['0', 'REGION', '5', '2B', '8', 'Steel', '290', '1'].join('\n');
    const file = `${drawing(`${solid}\n${later}`).replace('0\nEOF\n', '')}0\nSECTION\n2\nACDSDATA\n0\nACDSRECORD\n320\n2B\n94\n4\n310\n0102\n310\nA0FF\n0\nENDSEC\n0\nEOF\n`;
    const parts = acisParts(new TextEncoder().encode(file));
    expect(parts.map((p) => [p.kind, p.layer, p.colour, p.binary])).toEqual([
      ['3dsolid', 'Steel', '#00ff00', false],
      ['region', 'Steel', undefined, true],
    ]);
    expect(new TextDecoder().decode(parts[0]?.data).trimEnd()).toBe(words);
    expect([...(parts[1]?.data ?? [])]).toEqual([1, 2, 160, 255]);
  });
});

describe('SketchUp files', () => {
  const box = (w: number, d: number, h: number) => {
    const positions: number[] = [];
    for (const z of [0, h])
      for (const [x, y] of [
        [0, 0],
        [w, 0],
        [w, d],
        [0, d],
      ] as const)
        positions.push(x, y, z);
    const quads = [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ];
    return { positions, indices: quads.flatMap(([a, b, c, e]) => [a, b, c, a, c, e] as number[]) };
  };

  it('goes out and comes back: blocks, layers, colours, lines and views', async () => {
    const doc: Doc = {
      ...starter(),
      units: 'mm',
      layers: [
        { name: 'Default', colour: '#000000' },
        { name: 'Frame', colour: '#c92a2a' },
      ],
      objects: [],
    };
    const shape = { ...box(40, 30, 20) };
    const mesh = (id: string, layer: string, colour: string): ModelObject => ({ id, name: id, layer, kind: 'mesh', mesh: shape, colour });
    const at = (x: number): readonly number[] => [0, -1, 0, x, 1, 0, 0, 5, 0, 0, 1, 0, 0, 0, 0, 1];
    const model: Doc = {
      ...doc,
      blocks: [{ name: 'Peg', base: [0, 0, 0], objects: [mesh('peg', 'Frame', '#1971c2')] }],
      objects: [
        mesh('one', 'Frame', '#2f9e44'),
        { id: 'i1', name: 'left', layer: 'Frame', kind: 'instance', instance: { block: 'Peg', matrix: at(200) } },
        { id: 'i2', name: 'right', layer: 'Frame', kind: 'instance', instance: { block: 'Peg', matrix: at(300) } },
        {
          id: 'c',
          name: 'path',
          layer: 'Default',
          kind: 'curve',
          curve: {
            degree: 1,
            points: [
              [0, 0, 0],
              [10, 0, 0],
              [10, 10, 0],
            ],
            weights: [1, 1, 1],
            knots: [0, 0, 1, 2, 2],
          },
        },
      ],
      named: { ...doc.named, views: { Front: { name: 'Perspective', position: [0, -500, 0], target: [0, 0, 0], up: [0, 0, 1], half: 100, parallel: false, lens: 50 } } },
    };
    const out = await exportAs({ doc: model }, 'skp', model.objects);
    expect(out.name).toMatch(/\.skp$/);
    const back = await readModelFile(new File([out.data as BlobPart], out.name), () => undefined, 'mm');
    expect(back.blocks.map((b) => b.name)).toEqual(['Peg']);
    const instances = back.objects.filter((o) => o.kind === 'instance');
    expect(instances.map((o) => o.instance?.matrix.map((v) => Math.round(v * 1e6) / 1e6))).toEqual([at(200), at(300)]);
    const [one] = back.objects.filter((o) => o.kind === 'mesh') as [ModelObject];
    expect(one.layer).toBe('Frame');
    expect(one.colour).toBe('#2f9e44');
    // Six flat faces, not twelve triangles, and closed.
    expect(one.mesh?.faces).toHaveLength(6);
    expect(one.mesh?.positions).toHaveLength(24);
    expect(size([one])).toEqual([40, 30, 20]);
    expect(back.objects.filter((o) => o.kind === 'curve')).toHaveLength(1);
    expect(back.layers.find((l) => l.name === 'Frame')?.colour).toBe('#c92a2a');
    expect(back.views?.Front?.position.map((v) => Math.round(v))).toEqual([0, -500, 0]);
    expect(back.views?.Front?.lens).toBeCloseTo(50, 3);
  }, 60_000);

  it('writes a round shape with smooth sides and sharp rims, and a face with a hole as one', async () => {
    const at: [number, number, number][] = [];
    const n = 24;
    for (const z of [0, 10]) for (let i = 0; i < n; i++) at.push([20 * Math.cos((2 * Math.PI * i) / n), 20 * Math.sin((2 * Math.PI * i) / n), z]);
    for (const z of [0, 10]) for (let i = 0; i < n; i++) at.push([5 * Math.cos((2 * Math.PI * i) / n), 5 * Math.sin((2 * Math.PI * i) / n), z]);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(i, j, n + j, i, n + j, n + i);
      indices.push(2 * n + j, 2 * n + i, 3 * n + i, 2 * n + j, 3 * n + i, 3 * n + j);
      indices.push(n + i, n + j, 3 * n + j, n + i, 3 * n + j, 3 * n + i);
      indices.push(j, i, 2 * n + i, j, 2 * n + i, 2 * n + j);
    }
    const parts = flatParts(at, indices);
    // Two rings with a hole each, and the sides in flat strips.
    expect(parts.filter((p) => p.holes.length === 1)).toHaveLength(2);
    expect(parts).toHaveLength(2 + 2 * n);
    const scene: SkpDrawing = {
      inches: 1 / 25.4,
      shows: 2,
      layers: [],
      materials: [{ name: 'Steel', colour: '#8899aa' }],
      blocks: [],
      items: [{ kind: 'mesh', name: 'ring', layer: 'Default', positions: at.flat(), indices, material: 0 }],
      views: [],
    };
    const back = await readModelFile(new File([(await writeSkp(scene)) as BlobPart], 'ring.skp'), () => undefined, 'mm');
    const mesh = back.objects[0]?.mesh as NonNullable<ModelObject['mesh']>;
    let v = 0;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => mesh.positions.slice(3 * (mesh.indices[i + k] as number), 3 * (mesh.indices[i + k] as number) + 3)) as [number[], number[], number[]];
      v +=
        ((a[0] as number) * ((b[1] as number) * (c[2] as number) - (b[2] as number) * (c[1] as number)) -
          (a[1] as number) * ((b[0] as number) * (c[2] as number) - (b[2] as number) * (c[0] as number)) +
          (a[2] as number) * ((b[0] as number) * (c[1] as number) - (b[1] as number) * (c[0] as number))) /
        6;
    }
    const area = (r: number) => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);
    expect(v).toBeCloseTo((area(20) - area(5)) * 10, 1);
  }, 60_000);
});

function zipOf(files: Record<string, string>): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)])));
}
