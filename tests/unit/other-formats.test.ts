/** The formats of other programs: written and read back, by our own readers and by three.js's, which know nothing of our writers. */
import { writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Imported, MeshPart } from '../../src/lib/nurbs/formats';
import { boxMesh, meshVolume } from '../../src/lib/nurbs/mesh';
import * as f from '../../src/lib/nurbs/mesh-formats';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import { readScene } from '../../src/lib/nurbs/scene-formats';
import { find, parseXml } from '../../src/lib/nurbs/xml';
import { DRAWN_FORMATS, EXPORT_FORMATS, exportAs, MESH_FORMATS, readModelFile } from '../../src/studio/files';
import { desk, loadCad, loadOcct } from './helpers';

beforeAll(async () => {
  loadCad();
  await loadOcct();
}, 60_000);

const PARTS: MeshPart[] = [
  { name: 'Red box', mesh: boxMesh({ ...WORLD_XY, o: [10, 20, 30] }, 4, 5, 6), colour: '#ff0000' },
  { name: '2nd: \u00e9toile & <co>', mesh: boxMesh(WORLD_XY, 1, 2, 3), colour: '#336699' },
];
const span = (r: Imported): number[] => {
  const all = [...r.meshes.flatMap((m) => [...m.mesh.positions]), ...r.clouds.flatMap((c) => c.points), ...r.curves.flatMap((c) => c.curve.points.flat())];
  return [0, 1, 2].flatMap((k) => {
    const v = all.filter((_, i) => i % 3 === k);
    return [Math.min(...v), Math.max(...v)];
  });
};
const near = (a: readonly number[], b: readonly number[], places = 4) => {
  expect(a).toHaveLength(b.length);
  for (const [i, x] of a.entries()) expect(x, `${i}: ${a}`).toBeCloseTo(b[i] as number, places);
};
const BOTH = [0, 14, 0, 25, 0, 36];
const total = (r: Imported) => r.meshes.reduce((s, m) => s + meshVolume(m.mesh).volume, 0);
const bytes = (s: string | Uint8Array) => (typeof s === 'string' ? new TextEncoder().encode(s) : s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe('meshes written and read back', () => {
  /** What each writes, who reads it, and how large a unit comes back for each of ours (in millimetres). */
  const cases: [name: string, file: string, data: () => string | Uint8Array, read: (b: Uint8Array) => Promise<Imported> | Imported, more?: { size?: number; merged?: boolean; colours?: boolean }][] = [
    ['3D Studio', 'x.3ds', () => f.write3ds(PARTS), (b) => readScene('x.3ds', b)],
    ['FBX', 'x.fbx', () => f.writeFbx(PARTS, 25.4), (b) => readScene('x.fbx', b)],
    ['LightWave', 'x.lwo', () => f.writeLwo(PARTS, 1), (b) => readScene('x.lwo', b), { size: 0.001, merged: true }],
    ['VRML', 'x.wrl', () => f.writeVrml(PARTS, 1), (b) => readScene('x.wrl', b)],
    ['USDZ', 'x.usdz', () => f.writeUsdz(PARTS, 1), (b) => readScene('x.usdz', b), { size: 0.001 }],
    ['X3D', 'x.x3d', () => f.writeX3d(PARTS, 1), (b) => f.readX3d(text(b))],
    ['AMF', 'x.amf', () => f.writeAmf(PARTS), (b) => f.readAmf(b)],
    ['GTS', 'x.gts', () => f.writeGts(PARTS), (b) => f.readGts(text(b), 'x'), { merged: true, colours: false }],
    ['raw triangles', 'x.raw', () => f.writeRaw(PARTS), (b) => f.readRaw(text(b), 'x'), { merged: true, colours: false }],
  ];
  it.each(cases)('%s', async (_name, _file, data, read, more = {}) => {
    const r = await read(bytes(data()));
    const k = more.size ?? 1;
    near(
      span(r).map((v) => v / k),
      BOTH,
      3,
    );
    expect(total(r) / k ** 3).toBeCloseTo(120 + 6, 2);
    if (!more.merged) expect(r.meshes).toHaveLength(2);
    if (more.colours !== false) expect(r.meshes.map((m) => m.colour)).toEqual(['#ff0000', '#336699']);
  });

  it('say their units, and keep names a format can hold', async () => {
    expect((await readScene('x.fbx', f.writeFbx(PARTS, 25.4))).unit).toBeCloseTo(25.4, 9);
    expect(f.readX3d(f.writeX3d(PARTS, 304.8)).unit).toBeCloseTo(304.8, 6);
    expect(f.readAmf(bytes(f.writeAmf(PARTS, 'inch'))).unit).toBe(25.4);
    expect(f.readAmf(bytes(f.writeAmf(PARTS))).meshes.map((m) => m.name)).toEqual(PARTS.map((p) => p.name));
    expect((await readScene('x.3ds', f.write3ds(PARTS))).meshes.map((m) => m.name)).toEqual(['Red_box', '_2nd_e_toi']);
  });

  it('3D Studio counts only to 65,535: larger meshes go in pieces', async () => {
    const n = 200;
    const positions = Array.from({ length: (n + 1) ** 2 }, (_, i) => [i % (n + 1), Math.floor(i / (n + 1)), 0]).flat();
    const indices = Array.from({ length: n * n }, (_, i) => {
      const a = Math.floor(i / n) * (n + 1) + (i % n);
      return [a, a + 1, a + n + 2, a, a + n + 2, a + n + 1];
    }).flat();
    const r = await readScene('x.3ds', f.write3ds([{ name: 'Sheet', mesh: { positions, indices } }]));
    expect(r.meshes.length).toBeGreaterThan(1);
    expect(r.meshes.reduce((s, m) => s + m.mesh.indices.length, 0)).toBe(indices.length);
  });

  it('Collada, KMZ, POV-Ray, RenderMan, XAML, XGL and OFF are well made', () => {
    const dae = parseXml(f.writeDae(PARTS, 1));
    expect(find(dae, 'geometry').map((g) => g.attrs.name)).toEqual(PARTS.map((p) => p.name));
    expect(find(dae, 'unit')[0]?.attrs.meter).toBe('0.001');
    // Everything named by a link is there.
    const ids = new Set([...f.writeDae(PARTS, 1).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const m of f.writeDae(PARTS, 1).matchAll(/(?:url|source|target)="#([^"]+)"/g)) expect(ids.has(m[1]), m[1]).toBe(true);
    const kmz = f.writeKmz(PARTS, 1, 'Hall', { latitude: 12.97, longitude: 77.59, north: 30 });
    expect(text(kmz)).toMatch(/doc\.kml[\s\S]*models\/model\.dae/);
    for (const xml of [f.writeXaml(PARTS), f.writeXgl(PARTS, 1)]) expect(() => parseXml(xml)).not.toThrow();
    expect(find(parseXml(f.writeXgl(PARTS, 1)), 'F')).toHaveLength(24);
    expect(f.writePov(PARTS)).toMatch(/#declare Red_box = mesh2[\s\S]*object \{ _2nd_e_toile_co \}/);
    expect(f.writeRib(PARTS).match(/PointsPolygons/g)).toHaveLength(2);
    expect(f.writeOff(PARTS).split('\n')[1]).toBe('16 24 0');
  });

  it('a USDZ is a zip whose file starts on a multiple of 64, as iPhones ask', () => {
    for (const parts of [PARTS, PARTS.slice(0, 1)]) {
      const z = f.writeUsdz(parts, 1);
      const d = new DataView(z.buffer);
      const start = 30 + d.getUint16(26, true) + d.getUint16(28, true);
      expect(start % 64).toBe(0);
      // Stored, not packed.
      expect(d.getUint16(8, true)).toBe(0);
      expect(text(z.subarray(start, start + 9))).toBe('#usda 1.0');
    }
  });
});

describe('files other programs write', () => {
  it('AMF packed in a zip, with a plate that places its objects', () => {
    const tet =
      '<vertices><vertex><coordinates><x>0</x><y>0</y><z>0</z></coordinates></vertex><vertex><coordinates><x>1</x><y>0</y><z>0</z></coordinates></vertex><vertex><coordinates><x>0</x><y>1</y><z>0</z></coordinates></vertex></vertices><volume><triangle><v1>0</v1><v2>1</v2><v3>2</v3></triangle></volume>';
    const amf = `<?xml version="1.0"?><!-- a remark --><amf unit="millimeter"><object id="7"><color><r>0</r><g>1</g><b>0</b></color><mesh>${tet}</mesh></object><constellation id="9"><instance objectid="7"><deltax>5</deltax><rz>90</rz></instance><instance objectid="7"><deltay>8</deltay></instance></constellation></amf>`;
    const r = f.readAmf(zipSync({ 'a.amf': bytes(amf) }));
    expect(r.meshes.map((m) => m.colour)).toEqual(['#00ff00', '#00ff00']);
    near(span({ ...r, meshes: r.meshes.slice(0, 1) }), [4, 5, 0, 1, 0, 0], 9);
    near(span({ ...r, meshes: r.meshes.slice(1) }), [0, 1, 8, 9, 0, 0], 9);
  });

  it('X3D with shapes used again, transforms, lines and points', () => {
    const r = f.readX3d(
      `<X3D><Scene><Transform translation="0 0 -3" scale="2 2 2"><Shape><IndexedFaceSet coordIndex="0 1 2 3 -1"><Coordinate DEF="C" point="0 0 0, 1 0 0, 1 1 0, 0 1 0"/></IndexedFaceSet></Shape></Transform><Shape><IndexedLineSet coordIndex="0 1 2 -1"><Coordinate USE="C"/></IndexedLineSet></Shape><Shape><PointSet><Coordinate USE="C"/></PointSet></Shape><Shape><Sphere radius="2"/></Shape></Scene></X3D>`,
    );
    // Its y is up: here that is z, and its -z is our y.
    near(span({ ...r, clouds: [], curves: [] }), [0, 2, 3, 3, 0, 2], 9);
    expect(r.curves[0]?.curve.points).toHaveLength(3);
    expect(r.clouds[0]?.points).toHaveLength(12);
    expect(r.left).toEqual(['1 shape of a kind not read here']);
  });

  it('GTS from another hand, and raw triangles in named groups with faces of four', () => {
    // Two triangles on one edge, each edge written whichever way round.
    const g = f.readGts('# made elsewhere\n4 5 2 GtsSurface GtsFace GtsEdge GtsVertex\n0 0 0\n1 0 0\n1 1 0\n0 1 0\n1 2\n3 2\n3 1\n3 4\n1 4\n1 2 3\n3 4 5\n', 'g');
    expect(g.meshes[0]?.mesh.indices).toEqual([0, 1, 2, 0, 2, 3]);
    const r = f.readRaw('Lid\n0 0 0 1 0 0 1 1 0 0 1 0\nBase\n0 0 5 1 0 5 1 1 5\n', 'x');
    expect(r.meshes.map((m) => [m.name, m.mesh.indices.length / 3])).toEqual([
      ['Lid', 2],
      ['Base', 1],
    ]);
    expect(() => f.readRaw('1 2 3\n', 'x')).toThrow(/nine numbers/);
  });

  it('slices of a printer, and a point cloud and G-code read by three.js', async () => {
    const square = (z: number) =>
      [
        [0, 0, z],
        [4, 0, z],
        [4, 4, z],
        [0, 4, z],
        [0, 0, z],
      ] as [number, number, number][];
    const r = f.readSlc(
      f.writeSlc(
        [
          { z: 0, loops: [square(0)] },
          { z: 0.5, loops: [square(0.5), square(0.5)] },
        ],
        0.5,
        'INCH',
      ),
      's',
    );
    expect(r.unit).toBe(25.4);
    expect(r.curves.map((c) => c.curve.points[0]?.[2])).toEqual([0, 0.5, 0.5]);
    const pcd = 'VERSION .7\nFIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nCOUNT 1 1 1\nWIDTH 2\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS 2\nDATA ascii\n1 2 3\n4 5 6\n';
    expect((await readScene('scan.pcd', bytes(pcd))).clouds[0]?.points).toEqual([1, 2, 3, 4, 5, 6]);
    const g = await readScene('part.gcode', bytes('G21\nG90\nG1 X0 Y0 Z0.2 F900\nG1 X10 Y0 E1\nG1 X10 Y20 E2\n'));
    // (It starts from the corner of the bed.)
    near(span(g), [0, 10, 0, 20, 0, 0.2], 4);
    await expect(readScene('broken.fbx', bytes('nothing'))).rejects.toThrow(/broken\.fbx could not be read/);
  });

  it('scans of a laser scanner (E57): real numbers, whole ones in few bits, and where the scanner stood', () => {
    /** Writes one scan as the format has it: pages of 1,024 bytes, the last four of each a checksum. */
    const make = (fields: string, streams: number[][], count: number, pose = ''): Uint8Array => {
      const xml = (at: number) =>
        `<?xml version="1.0" encoding="UTF-8"?><e57Root type="Structure" xmlns="http://www.astm.org/COMMIT/E57/2010-e57-v1.0"><data3D type="Vector"><vectorChild type="Structure"><name type="String"><![CDATA[Nave]]></name>${pose}<points type="CompressedVector" fileOffset="${at}" recordCount="${count}"><prototype type="Structure">${fields}</prototype><codecs type="Vector"/></points></vectorChild></data3D></e57Root>`;
      const body: number[] = new Array(48).fill(0);
      const u16 = (v: number) => [v & 255, (v >> 8) & 255];
      const u64 = (v: number) => [...new Uint8Array(new BigUint64Array([BigInt(v)]).buffer)];
      const sectionAt = body.length;
      const packet = [1, 0, 0, 0, ...u16(streams.length), ...streams.flatMap((s) => u16(s.length)), ...streams.flat()];
      while (packet.length % 4) packet.push(0);
      [packet[2], packet[3]] = u16(packet.length - 1) as [number, number];
      const physical = (at: number) => Math.floor(at / 1020) * 1024 + (at % 1020);
      body.push(1, 0, 0, 0, 0, 0, 0, 0, ...u64(32 + packet.length), ...u64(physical(sectionAt + 32)), ...u64(0), ...packet);
      const xmlAt = body.length;
      const words = [...bytes(xml(physical(sectionAt)))];
      body.push(...words);
      const head = [...bytes('ASTM-E57'), 1, 0, 0, 0, 0, 0, 0, 0, ...u64(0), ...u64(physical(xmlAt)), ...u64(words.length), ...u64(1024)];
      head.forEach((b, i) => {
        body[i] = b;
      });
      const out: number[] = [];
      for (let i = 0; i < body.length; i += 1020) {
        const page = body.slice(i, i + 1020);
        while (page.length < 1020) page.push(0);
        out.push(...page, 0xde, 0xad, 0xbe, 0xef);
      }
      return Uint8Array.from(out);
    };
    const many = 200;
    const f64 = (v: number[]) => [...new Uint8Array(Float64Array.from(v).buffer)];
    const xs = Array.from({ length: many }, (_, i) => i / 10);
    // Enough points to run over several pages.
    const float = f.readE57(
      make(
        '<cartesianX type="Float"/><cartesianY type="Float"/><cartesianZ type="Float"/>',
        [f64(xs), f64(xs.map((x) => -x)), f64(xs.map(() => 7))],
        many,
        '<pose type="Structure"><rotation type="Structure"><w type="Float">0.7071067811865476</w><x type="Float"/><y type="Float"/><z type="Float">0.7071067811865476</z></rotation><translation type="Structure"><x type="Float">100</x><y type="Float"/><z type="Float">1</z></translation></pose>',
      ),
    );
    expect(float.unit).toBe(1000);
    expect(float.clouds[0]?.name).toBe('Nave');
    // Turned a quarter: x goes to y and -y goes to x.
    near((float.clouds[0]?.points ?? []).slice(-3), [100 + 19.9, 19.9, 8], 9);
    // Whole numbers from -3 to 12 take four bits each: two to a byte, the first in the lower half.
    const pack4 = (v: number[]) => Array.from({ length: Math.ceil(v.length / 2) }, (_, i) => (v[2 * i] as number) | ((v[2 * i + 1] ?? 0) << 4));
    const scaled =
      '<cartesianX type="ScaledInteger" minimum="-3" maximum="12" scale="0.5" offset="10"/><cartesianY type="Integer" minimum="0" maximum="15"/><cartesianZ type="ScaledInteger" minimum="4" maximum="4" scale="2"/><cartesianInvalidState type="Integer" minimum="0" maximum="2"/>';
    const s = f.readE57(make(scaled, [pack4([0, 3, 15]), pack4([1, 2, 3]), [], [0b000100]], 3));
    // The second is marked as no measurement.
    expect(s.clouds[0]?.points).toEqual([8.5, 1, 8, 16, 3, 8]);
    expect(() => f.readE57(bytes('ASTM-E58xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'))).toThrow(/not an E57/);
  });
});

describe('drawings in PDF and Illustrator files', () => {
  it('lines and curves with their colours, layers and size, out of pages, forms and turned pages', async () => {
    const { PDFDocument, PDFName, PDFString, degrees, rgb, cmyk } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const page = doc.addPage([720, 360]);
    page.drawLine({ start: { x: 72, y: 72 }, end: { x: 144, y: 72 }, color: rgb(1, 0, 0) });
    page.drawCircle({ x: 360, y: 180, size: 72, borderColor: cmyk(1, 0, 0, 0), borderWidth: 1 });
    page.drawText('Not a line', { x: 10, y: 10 });
    // A rectangle on a layer of its own, inside a form drawn at twice its size.
    const ocg = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Walls') }));
    const form = doc.context.register(
      doc.context.stream('/OC /L1 BDC 0 0 10 20 re S EMC', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Matrix: [2, 0, 0, 2, 0, 0], Resources: { Properties: { L1: ocg } } }),
    );
    page.node.setXObject(PDFName.of('F1'), form);
    page.node.addContentStream(doc.context.register(doc.context.stream('q 1 0 0 1 100 100 cm /F1 Do Q 5 5 m 9 5 l W n')));
    const second = doc.addPage([360, 720]);
    second.setRotation(degrees(90));
    second.drawLine({ start: { x: 0, y: 0 }, end: { x: 0, y: 72 } });
    for (const name of ['plan.pdf', 'plan.ai']) {
      const r = await readModelFile(new File([(await doc.save()) as BlobPart], name), () => undefined, 'mm');
      const [red, ring, wall, turned] = r.objects;
      near(red?.curve?.points.flat() ?? [], [25.4, 25.4, 0, 50.8, 25.4, 0], 6);
      expect(red).toMatchObject({ colour: '#ff0000', layer: 'Page 1' });
      expect(ring?.colour).toBe('#00ffff');
      near(span({ meshes: [], clouds: [], points: [], left: [], curves: [{ name: '', curve: ring?.curve as never, layer: '' }] }), [101.6, 152.4, 38.1, 88.9, 0, 0], 3);
      expect(wall?.layer).toBe('Walls');
      near(wall?.curve?.points[2] ?? [], [(120 * 25.4) / 72, (140 * 25.4) / 72, 0], 6);
      // The second page lies on its side, to the right of the first.
      near(turned?.curve?.points.flat() ?? [], [279.4, 127, 0, 279.4 + 25.4, 127, 0], 6);
      expect(r.objects).toHaveLength(4);
      expect(r.notes.join(' ')).toMatch(/Left out: 1 run of letters/);
    }
    await expect(readModelFile(new File(['%!PS-Adobe'], 'old.ai'), () => undefined, 'mm')).rejects.toThrow(/not a PDF file/);
  });
});

describe('a model saved in every format there is', () => {
  it('gives a file for each, and those that can be read hold it', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,20,0 5', 'Circle 30,0,0 4', 'Points 1,2,3 Enter', 'Text 0,-10,0 Hello 3');
    const only = d.objects('brep');
    const quiet = () => undefined;
    for (const { id, extension } of EXPORT_FORMATS) {
      const objs = id === 'xyz' ? d.objects('point') : MESH_FORMATS.includes(id) || id === 'step' ? only : d.objects();
      // (Drawings of AutoCAD are written by the desktop program: src-tauri/src/dwg.rs and tests/desktop/cli.mjs try that.)
      if (id === '3dm' || id === 'dwg') continue;
      const r = await exportAs(d.session, id, objs, id === 'slc' ? { thickness: 1 } : {});
      expect(r.name.endsWith(`.${extension}`), `${id}: ${r.name}`).toBe(true);
      expect(r.data.length, id).toBeGreaterThan(4);
      if (process.env.FORMATS_OUT) writeFileSync(`${process.env.FORMATS_OUT}/${id}.${extension}`, r.data);
      // Collada and KMZ need a browser to be read.
      if (['csv', 'eps', 'pov', 'rib', 'xaml', 'xgl', 'dae', 'kmz'].includes(id)) continue;
      const back = await readModelFile(new File([r.data as BlobPart], r.name), quiet, 'mm');
      expect(back.objects.length, id).toBeGreaterThan(0);
    }
    const table = (await exportAs(d.session, 'csv', d.objects())).data as string;
    expect(table.split('\r\n')[0]).toMatch(/^Name,Kind,Layer,Colour,Material,Length \(mm\),Area \(mm2\),Volume \(mm3\),Size x/);
    expect(table).toMatch(/Polysurface|Solid/);
    expect(table).toMatch(/,1000,10,20,5,5,10,2\.5/);
    expect(DRAWN_FORMATS).toEqual(['svg', 'eps']);
    const front = (await exportAs(d.session, 'svg', only, { plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] } })).data as string;
    // Ten wide and five high, with a margin.
    expect(front).toMatch(/viewBox="-0\.5 -5\.5 11 6"/);
    const eps = (await exportAs(d.session, 'eps', d.objects())).data as string;
    expect(eps).toMatch(/^%!PS-Adobe-3\.0 EPSF-3\.0\n%%BoundingBox: 0 0 \d+ \d+/);
    expect(eps).toContain('(Hello) show');
  }, 60_000);
});
