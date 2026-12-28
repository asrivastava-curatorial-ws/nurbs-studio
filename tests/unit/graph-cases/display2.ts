/** Cases for graph-display2.ts: colours, hatches, tags, dimensions, drawings, charts, previews, symbols and arrows. */
import { expect } from 'vitest';
import { arc, circle, curveDomain, curveLength, curvePoint, dist, type NurbsCurve, polyline, sub, type Vec3 } from '../../../src/lib/nurbs/core';
import type { ModelView, Value } from '../../../src/lib/nurbs/graph';
import { boxMesh, meshArea, type TriMesh } from '../../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../../src/lib/nurbs/more';
import { type Note, noteLook, noteMeasure, noteText } from '../../../src/lib/nurbs/notes';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { encodePng } from '../../../src/lib/nurbs/png';
import { bad, C, crvOf, type GCase, g, gm, L, list, lists, n, near, P, V, XY } from './kit';

const poly = (...pts: Vec3[]): NurbsCurve => polyline(pts);
const SQUARE = poly([0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0], [0, 0, 0]);
const HOLE = poly([1, 1, 0], [3, 1, 0], [3, 3, 0], [1, 3, 0], [1, 1, 0]);
const note = (v: unknown): Note => {
  expect((v as { t?: string }).t).toBe('note');
  return (v as { n: Note }).n;
};
/** What a group (or one thing) holds, with previews of their own opened. */
const inside = (v: unknown): Value[] => {
  const x = v as { t?: string; items?: readonly Value[]; v?: Value };
  return x.t === 'group' ? (x.items ?? []).flatMap(inside) : x.t === 'shown' ? inside(x.v) : [v as Value];
};
const kinds = (v: unknown): string => {
  const c = new Map<string, number>();
  for (const x of inside(v)) c.set((x as { t: string }).t, (c.get((x as { t: string }).t) ?? 0) + 1);
  return [...c].map(([k, m]) => `${k}:${m}`).join(' ');
};
const mesh = (v: unknown): { m: TriMesh; colours?: number[] } => {
  expect((v as { t?: string }).t).toBe('mesh');
  return v as { m: TriMesh; colours?: number[] };
};
const brepBox = async (min: Vec3, max: Vec3): Promise<Value> => ({ t: 'brep', b: await occt<OcShape>('box', { min, max }) });
const long = (v: unknown): number => list(v).reduce<number>((s, c) => s + curveLength(crvOf(c)), 0);
const measure = (v: unknown) => noteMeasure(note(v));
/** A picture two wide and one high: red, then blue. */
const PICTURE = { width: 2, height: 1, rgba: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]) };
const DATA = 'data:image/png;base64,AAAA';
const MODEL = {
  views: [
    { name: 'Front', position: [0, -50, 0], target: [0, 0, 0], parallel: true, lens: 50 },
    { name: 'Eye', position: [0, -20, 0], target: [0, 0, 0], parallel: false, lens: 50 },
  ],
} as unknown as ModelView;

export const DISPLAY2_CASES: readonly GCase[] = [
  g('d.rgb', [128, 255, 128, 0], (o) => expect(o[0]).toBe('#ff800080')),
  g('d.hsl', [0, 0, 1, 0.5], (o) => expect(o[0]).toBe('#ff000000')),
  g('d.cmyk', [0, 1, 1, 0], (o) => expect(o[0]).toBe('#ff0000')),
  g('d.cmyk', [0.5, 0, 0, 0.5], (o) => expect(o[0]).toBe('#408080')),
  g('d.hsv', [1, 1 / 3, 1, 1], (o) => expect(o[0]).toBe('#00ff00')),
  g('d.hsv', [0.5, 0, 0, 1], (o) => expect(o[0]).toBe('#ffffff80')),
  // White, and the red of a screen (L* 53.24, a* 80.09, b* 67.20).
  g('d.lab', [1, 1, 0, 0], (o) => expect(o[0]).toBe('#ffffff')),
  g('d.lab', [1, 0.5324, 0.8009, 0.672], (o) => expect(o[0]).toBe('#ff0000')),
  // The same red by its chroma (104.55) and hue (40 degrees).
  g('d.lch', [1, 0.5324, 1.0455, 40 / 360], (o) => expect(o[0]).toBe('#ff0000')),
  g('d.rgbf', [1, 0, 0.5, 1], (o) => expect(o[0]).toBe('#0080ff')),
  g('d.xyz', [1, 0.95047, 1, 1.08883], (o) => expect(o[0]).toBe('#ffffff')),
  g('d.xyz', [1, 0.4124, 0.2126, 0.0193], (o) => expect(o[0]).toBe('#ff0000')),
  g('d.splithsl', ['#408080'], (o) => near(o as number[], [1, 0.5, 1 / 3, 0.3765], 3)),
  g('d.splithsv', ['#ff800080'], (o) => near(o as number[], [0.502, 0.0837, 1, 1], 3)),
  g('d.splitargb', ['#ff800080'], (o) => expect(o).toEqual([128, 255, 128, 0])),
  bad('d.splitargb', ['teal'], /colour/),

  g('d.hatch', [[C(SQUARE), C(HOLE)], 'solid', 1, 0], (o) => {
    // The hole is left open: 16 less 4.
    const fill = noteLook(note(o[0])).fill as { positions: number[]; indices: number[] };
    expect(meshArea(fill)).toBeCloseTo(12, 9);
  }),
  g('d.hatch', [[C(SQUARE)], 'Lines', 0.5, 0], (o) => expect(noteLook(note(o[0])).lines.length).toBeGreaterThan(6)),
  bad('d.hatch', [[C(SQUARE)], 'Wobble', 1, 0], /There is no hatch pattern "Wobble"/),
  bad('d.hatch', [[C(poly([0, 0, 0], [4, 0, 0], [4, 4, 0]))], 'Lines', 1, 0], /must be closed/),
  g('d.gradhatch', [[C(SQUARE), C(HOLE)], '#000000', '#ffffff', L([0, 0, 0], [4, 0, 0]), false], (o) => {
    const m = mesh(o[0]);
    expect(meshArea(m.m)).toBeCloseTo(12, 9);
    // A quarter of the way along a quarter of the way to white.
    for (let i = 0; i < m.m.positions.length; i += 3) expect(m.colours?.[i]).toBeCloseTo((m.m.positions[i] as number) / 4, 9);
  }),
  g('d.gradhatch', [[C(SQUARE)], '#000000', '#ffffff', L([2, 2, 0], [4, 2, 0]), true], (o) => {
    const m = mesh(o[0]);
    const at = (x: number, y: number) => {
      for (let i = 0; i < m.m.positions.length; i += 3) if (dist([m.m.positions[i] as number, m.m.positions[i + 1] as number, 0], [x, y, 0]) < 1e-9) return m.colours?.[i];
      return undefined;
    };
    // The corners lie further out than the line is long.
    expect(at(0, 0)).toBe(1);
    expect(Math.min(...(m.colours ?? [1]))).toBeLessThan(0.1);
  }),
  g('d.tag', [P(1, 2, 3), 'Here', '#ff0000'], (o) => {
    const v = o[0] as { t: string; colour: string; v: Value };
    expect([v.t, v.colour]).toEqual(['shown', '#ff0000']);
    expect(note(v.v)).toMatchObject({ type: 'dot', at: [1, 2, 3], text: 'Here', plain: true });
    expect(noteLook(note(v.v)).labels[0]).toMatchObject({ screen: true, text: 'Here' });
    expect(noteLook(note(v.v)).labels[0]?.dot).toBeUndefined();
  }),
  // One letter, a capital 2 high, its middle on the plane's origin.
  g('d.tag3', [XY, 'I', 2, undefined, 'MC'], (o) => {
    const all = inside(o[0]).map((v) => (v as { b: OcShape }).b);
    const ys = all.flatMap((b) => Array.from(b.mesh.vertices).filter((_, i) => i % 3 === 1));
    expect(Math.max(...ys)).toBeCloseTo(1, 1);
    expect(Math.min(...ys)).toBeCloseTo(-1, 1);
    expect((o[0] as { name: string }).name).toBe('I');
  }),
  bad('d.tag3', [XY, 'I', 2, undefined, 'XX'], /Justification/),
  g('d.dimaligned', [XY, P(0, 0, 0), P(3, 4, 0), 1, '<>', 0.5], (o) => {
    expect(measure(o[0])).toBeCloseTo(5, 12);
    expect(noteText(note(o[0]))).toBe('5');
    // The line lies one to the left of the way from A to B.
    near(noteLook(note(o[0])).lines[2]?.[0], [-0.8, 0.6, 0], 9);
  }),
  g('d.dimaligned', [XY, P(0, 0, 0), P(3, 4, 0), 1, 'L = {R} mm', 0.5], (o) => expect(noteText(note(o[0]))).toBe('L = 5 mm')),
  g('d.dimline', [L([0, 0, 0], [0, 7, 0]), '', 1], (o) => expect(noteText(note(o[0]))).toBe('7')),
  // Along x the two points are 6 apart, whatever lies between them the other way.
  g('d.dimlinear', [L([0, 0, 0], [1, 0, 0]), P(1, 9, 0), P(7, -3, 0), '<>', 1], (o) => expect(measure(o[0])).toBeCloseTo(6, 12)),
  g('d.dimmarker', [L([0, 0, 0], [5, 5, 0]), 'Weld here', 1], (o) => expect(note(o[0])).toMatchObject({ type: 'leader', text: 'Weld here' })),
  g('d.dimserial', [L([0, 0, 0], [1, 0, 0]), [P(5, 1, 0), P(0, 0, 0), P(2, 3, 0)], '<>', 1], (o) => near(list(o[0]).map(measure) as number[], [2, 3], 12)),
  g('d.dimangle', [P(0, 0, 0), P(5, 0, 0), P(0, 3, 0), false, '<>', 1], (o) => expect(noteText(note(o[0]))).toBe('90°')),
  g('d.dimangle', [P(0, 0, 0), P(5, 0, 0), P(0, 3, 0), true, '<>', 1], (o) => {
    expect(noteText(note(o[0]))).toBe('270°');
    // The arc goes the long way: three quarters of a circle of radius 1.8.
    const line = noteLook(note(o[0])).lines[0] as Vec3[];
    expect(line.slice(1).reduce((s, q, i) => s + dist(q, line[i] as Vec3), 0)).toBeCloseTo(1.5 * Math.PI * 1.8, 1);
  }),
  bad('d.dimangle', [P(0, 0, 0), P(0, 0, 0), P(0, 3, 0), false, '<>', 1], /no angle to measure/),
  g('d.dimanglemesh', [{ t: 'mesh', m: boxMesh(WORLD_XY, 1, 1, 1), faces: undefined as unknown as number[][] }, false, 0.1], (o) => {
    // Twelve triangles of 90, 45 and 45 degrees.
    expect(list(o[0])).toHaveLength(36);
    expect((o[1] as number[]).reduce((s, x) => s + x, 0)).toBeCloseTo(12 * Math.PI, 9);
  }),
  g('d.dimanglemesh', [{ t: 'mesh', m: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] } }, true, 0.1], (o) => expect(list(o[0])).toHaveLength(9)),
  g('d.dimarc', [C(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 5, 0, Math.PI / 3)), 1, '<>', 1], (o) => {
    expect(noteText(note(o[0]))).toBe('60°');
    expect(dist((noteLook(note(o[0])).lines[0] as Vec3[])[0] as Vec3, [0, 0, 0])).toBeCloseTo(6, 9);
  }),
  g('d.dimarc', [C(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 5, 0, 1.5 * Math.PI)), 1, '<>', 1], (o) => expect(noteText(note(o[0]))).toBe('270°')),
  bad('d.dimarc', [C(circle([0, 0, 0], [0, 0, 1], 5)), 1, '<>', 1], /whole circle/),
  g('d.dimcircle', [C(circle([0, 0, 0], [0, 0, 1], 5)), P(9, 0, 0), P(9, 9, 0), false, '<>', 1], (o) => expect(noteText(note(o[0]))).toBe('45°')),

  g('d.viewparallel', [{ ...XY, o: [1, 2, 3] }], (o) => expect(String(o[0])).toMatch(/^view:.*"o":\[1,2,3\]/)),
  g('d.viewpersp', [P(1, 1, 30), C(poly([-5, -5, 10], [5, -5, 10], [5, 5, 10], [-5, 5, 10], [-5, -5, 10]))], (o) => {
    const v = JSON.parse(String(o[0]).slice(5)) as { o: Vec3; eye: number };
    expect(v.eye).toBeCloseTo(20, 9);
    near(v.o, [1, 1, 10], 9);
  }),
  bad('d.viewpersp', [P(1, 1, 10), C(poly([-5, -5, 10], [5, -5, 10], [5, 5, 10], [-5, 5, 10], [-5, -5, 10]))], /in front of the frame/),
  g('d.viewrhino', ['eye'], (o) => expect(JSON.parse(String(o[0]).slice(5))).toMatchObject({ eye: 20, z: [0, -1, 0] }), { ctx: { model: () => MODEL } }),
  bad('d.viewrhino', ['Nowhere'], /The model has no view called "Nowhere": it has Front, Eye/, { ctx: { model: () => MODEL } }),
  gm(
    'd.make2d',
    async () => [[await brepBox([0, 0, 0], [10, 10, 10]), await brepBox([2, 20, 2], [8, 30, 14])], { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, false],
    (o) => {
      expect(long(o[0])).toBeCloseTo(54, 6);
      expect(list(o[1]).filter((i) => i === 1)).toHaveLength(3);
      expect(new Set(list(o[2]))).toEqual(new Set(['Edge']));
      expect(long(o[3])).toBeCloseTo(22, 6);
      expect(new Set(list(o[4]))).toEqual(new Set([1]));
    },
  ),
  g('d.make2d', [[{ t: 'mesh', m: boxMesh(WORLD_XY, 2, 3, 4) }], undefined, false], (o) => expect(long(o[0])).toBeCloseTo(10, 4)),

  g('d.bars', [[2, -1, 0], XY, 30, 15, undefined], (o) => {
    // Bars for the two that are not nought, three numbers and the base line.
    expect(kinds(o[0])).toBe('mesh:2 note:3 crv:1');
    const area = inside(o[0])
      .filter((v) => (v as { t: string }).t === 'mesh')
      .map((v) => meshArea(mesh(v).m));
    near(area, [8 * 10, 8 * 5], 9);
  }),
  bad('d.bars', [[], XY, 30, 15, undefined], /Give some numbers/),
  g('d.legend', [['#ff0000', '#00ff00'], ['One', 'Two'], XY, 1], (o) => expect(kinds(o[0])).toBe('mesh:2 note:2')),
  g('d.pie', [[1, 1, 2], XY, 5], (o) => {
    near(o[2] as number[], [0.25, 0.25, 0.5], 12);
    expect(kinds(o[0])).toBe('mesh:3 note:3');
    const areas = inside(o[0])
      .filter((v) => (v as { t: string }).t === 'mesh')
      .map((v) => meshArea(mesh(v).m));
    expect((areas[2] as number) / (12.5 * Math.PI)).toBeCloseTo(1, 2);
  }),
  // Words are counted.
  g('d.pie', [['oak', 'ash', 'oak'], XY, 5], (o) => {
    expect(o[1]).toEqual(['oak', 'ash']);
    near(o[2] as number[], [2 / 3, 1 / 3], 12);
  }),
  g('d.quick', [[0, 1, 4], XY, 20, 10], (o) => {
    const line = inside(o[0]).filter((v) => (v as { t: string }).t === 'crv')[1];
    expect(crvOf(line).points).toEqual([
      [0, 0, 0],
      [10, 2.5, 0],
      [20, 10, 0],
    ]);
  }),
  // It remembers what it was given before, up to so many.
  g(
    'd.tracker',
    [[5, 7], XY, 20, 10, 3, false],
    (o) => {
      expect(lists(o[1])).toEqual([[2, 3, 5], [7]]);
    },
    { ctx: { state: new Map([['track:d.tracker', [[1, 2, 3]]]]) } },
  ),
  g('d.tracker', [[5], XY, 20, 10, 3, true], (o) => expect(lists(o[1])).toEqual([[5]]), { ctx: { state: new Map([['track:d.tracker', [[1, 2, 3]]]]) } }),
  g(
    'd.gallery',
    [[DATA, DATA, DATA], XY, 10, 2, 2],
    (o) => {
      expect(list(o[0])).toHaveLength(3);
      const m = mesh(list(o[0])[0]);
      expect(m.colours?.slice(0, 3)).toEqual([1, 0, 0]);
      expect(m.colours?.slice(6, 9)).toEqual([0, 0, 1]);
      // The third starts a new row below the first two.
      expect(mesh(list(o[0])[2]).m.positions[1]).toBeLessThan(m.m.positions[1] as number);
      expect(encodePng(1, 1, new Uint8Array(4)).length).toBeGreaterThan(20);
    },
    { ctx: { picture: async () => PICTURE } },
  ),
  bad('d.gallery', [['flower.png'], XY, 10, 2, 2], /from Image Resource/, { ctx: { picture: async () => PICTURE } }),

  g('d.material', ['#ff0000', '#ffffff', '#000000', 0.25, 80], (o) => expect((o[0] as unknown as { m: unknown }).m).toMatchObject({ colour: '#ff0000', clear: 0.25, glow: 0, metal: 0 })),
  g('d.dematerial', [{ t: 'material', m: { colour: '#00ff00', metal: 0, rough: 0.2, clear: 0.5, glow: 1 } }], (o) => {
    expect(o.slice(0, 4)).toEqual(['#00ff00', '#ffffff', '#ffffff', 0.5]);
    expect(n(o[4])).toBeCloseTo(80, 9);
  }),
  g('d.preview', [C(SQUARE), '#00ff00'], (o) => expect(o[0]).toMatchObject({ t: 'shown', colour: '#00ff00' })),
  g('d.preview', [C(SQUARE), { t: 'material', m: { colour: '#0000ff', metal: 1, rough: 0.1 } }], (o) => expect(o[0]).toMatchObject({ t: 'shown', material: { metal: 1 } })),
  g('d.curvepreview', [C(SQUARE), '#00ff00', 5], (o) => expect(o[0]).toMatchObject({ t: 'shown', width: 5 })),
  g('d.cloudshow', [[P(0, 0, 0), P(5, 0, 0)], ['#ff0000', '#0000ff'], 0.2], (o) => {
    expect(mesh(o[0]).m.indices).toHaveLength(2 * 8 * 3);
    expect(mesh(o[0]).colours?.slice(-3)).toEqual([0, 0, 1]);
    expect((o[1] as unknown as { colours: number[] }).colours).toEqual([1, 0, 0, 0, 0, 1]);
  }),
  g('d.dotshow', [[P(0, 0, 0), P(5, 0, 0)], undefined, 1], (o) => expect(list(o[0])).toHaveLength(2)),
  g('d.symbolsimple', ['square', 2, 0, '#ff0000'], (o) => expect(JSON.parse(String(o[0]).slice(7))).toMatchObject({ style: 'Square', size: 2, fill: '#ff0000' })),
  bad('d.symbolsimple', ['Spiral', 2, 0, '#ff0000'], /There is no symbol called "Spiral"/),
  g('d.symboladv', ['Star', 2, 0.5, 0, undefined, '#ff0000', 3, V(1, 0, 0)], (o) =>
    expect(JSON.parse(String(o[0]).slice(7))).toMatchObject({ style: 'Star', inner: 0.5, fill: null, edge: '#ff0000', width: 3, shift: [1, 0] }),
  ),
  // A square of size 2 stands on its corners' circle: its side is the root of 2.
  g('d.symbol', [P(10, 0, 0), `symbol:${JSON.stringify({ style: 'Square', size: 2, inner: 0.4, turn: 0, fill: '#ff0000', edge: '#000000', width: 1, shift: [0, 0] })}`], (o) => {
    expect(kinds(o[0])).toBe('mesh:1 crv:1');
    expect(meshArea(mesh(inside(o[0])[0]).m)).toBeCloseTo(2, 9);
    expect(crvOf(inside(o[0])[1]).points[0]?.[0]).toBeCloseTo(10 + Math.SQRT1_2, 9);
  }),
  bad('d.symbol', [P(0, 0, 0), 'Circle'], /Expected a symbol/),

  g('d.pointlist', [[P(0, 0, 0), P(5, 0, 0), P(5, 5, 0)], 1], (o) => expect(kinds(o[0])).toBe('crv:1 note:3')),
  g('d.pointorder', [[P(0, 0, 0), P(5, 0, 0), P(5, 5, 0)]], (o) => expect(list(o[0])).toHaveLength(2)),
  g('d.vector', [P(1, 0, 0), V(0, 0, 4)], (o) => {
    const [shaft, ...head] = inside(o[0]);
    near(sub((shaft as { b: Vec3 }).b, (shaft as { a: Vec3 }).a), [0, 0, 4], 12);
    expect(head).toHaveLength(2);
    // The barbs meet at the tip.
    const c = crvOf(head[0]);
    near(curvePoint(c, (curveDomain(c)[0] + curveDomain(c)[1]) / 2), [1, 0, 4], 12);
  }),
  g('d.vector', [P(1, 0, 0), V(0, 0, 0)], (o) => expect(o[0]).toEqual({ t: 'null' })),
  g('d.vectorex', [P(1, 0, 0), V(0, 0, 4), '#00ff00', 3], (o) => expect((o[0] as unknown as { items: unknown[] }).items[0]).toMatchObject({ t: 'shown', colour: '#00ff00', width: 3 })),
];
