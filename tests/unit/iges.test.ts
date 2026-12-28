/** IGES in and out: every kind of entity from hand-written files and from the app's own, trimmed faces and solids through the modeller. */
import { beforeAll, describe, expect, it } from 'vitest';
import { arc, circle, curveLength, curvePoint, dist, type NurbsCurve, polyline, surfacePoint, type Vec3 } from '../../src/lib/nurbs/core';
import { countIges, type IgesOptions, igesValues, parseIges, pulled, readIges, writeIges } from '../../src/lib/nurbs/iges';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../src/lib/nurbs/occt';
import type { BrepParts } from '../../src/lib/nurbs/rhino-brep';
import { loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

type E = [type: number, params: string, more?: { form?: number; level?: number; matrix?: number; status?: string; colour?: number; label?: string }];
/** An IGES file from its entities, written the way other programs do. */
function file(entities: E[], global = '1H,,1H;,4HTest,8Htest.igs,5HOther,3H1.0,32,38,6,308,15,,1.,2,2HMM,1,0.,13H261228.120000,0.001,100.;'): string {
  const f = (v: string | number) => String(v).padStart(8);
  const D: string[] = [];
  const P: string[] = [];
  entities.forEach(([type, params, m = {}], i) => {
    const de = 2 * i + 1;
    const start = P.length + 1;
    let line = '';
    for (const t of `${type},${params};`.match(/[^,;]*[,;]/g) ?? []) {
      if (line.length + t.length > 64) {
        P.push(line.padEnd(64) + f(de));
        line = '';
      }
      line += t;
    }
    P.push(line.padEnd(64) + f(de));
    D.push(f(type) + f(start) + f(0) + f(1) + f(m.level ?? 0) + f(0) + f(m.matrix ?? 0) + f(0) + (m.status ?? '00000000'));
    D.push(f(type) + f(0) + f(m.colour ?? 0) + f(P.length - start + 1) + f(m.form ?? 0) + f('') + f('') + f(m.label ?? '') + f(0));
  });
  const G = global.match(/.{1,72}/g) ?? [];
  const lines: string[] = [];
  for (const [letter, list] of [
    ['S', ['Hand-written']],
    ['G', G],
    ['D', D],
    ['P', P],
  ] as const)
    for (const [i, l] of list.entries()) lines.push(l.padEnd(72) + letter + String(i + 1).padStart(7));
  lines.push('S0000001G0000001D0000001P0000001'.padEnd(72) + 'T      1');
  return lines.join('\n');
}
const read = (entities: E[], options?: IgesOptions) => readIges(parseIges(file(entities)), options);
const curveOf = (e: E, ...others: E[]): NurbsCurve => {
  const m = read([e, ...others]);
  const c = m.things.find((t) => t.de === 1)?.curve;
  if (!c) throw new Error(`no curve; left: ${JSON.stringify([...m.left])}`);
  return c;
};
const at = (c: NurbsCurve, k: number): Vec3 => curvePoint(c, (c.knots[0] as number) + k * ((c.knots[c.knots.length - 1] as number) - (c.knots[0] as number)));
const near = (a: readonly number[], b: readonly number[], places = 9) => {
  for (const [i, x] of a.entries()) expect(x).toBeCloseTo(b[i] as number, places);
};

describe('the text of an IGES file', () => {
  it('reads numbers, counted words and nothing, whatever delimiters the file names', () => {
    expect(igesValues('126,1.5D3,,5Ha,b;c,-2.E-1;rest').values).toEqual([126, 1500, null, 'a,b;c', -0.2]);
    const f = parseIges(
      file([[116, '1.,2.,3.,0']], '1H|||1H@|4HTest|3Hx.y|5HOther|3H1.0|32|38|6|308|15||1.|1|2HIN|1|0.|13H261228.120000|0.01|100.|4HAnna|4HVITM@'.replace('1H|||1H@', '1H|,1H@').replace(',', '|')),
    );
    expect(f.unit).toBeCloseTo(25.4, 9);
    expect(f.author).toBe('Anna');
    expect(f.tolerance).toBe(0.01);
    expect(() => parseIges('solid thing')).toThrow(/not an IGES file/);
  });
});

describe('curves', () => {
  it('arcs, circles, lines and paths', () => {
    const quarter = curveOf([100, '2.,1.,1.,4.,1.,1.,4.']);
    near(at(quarter, 0), [4, 1, 2]);
    near(at(quarter, 1), [1, 4, 2]);
    expect(curveLength(quarter)).toBeCloseTo((Math.PI / 2) * 3, 6);
    // Its end before its start: on round past the x axis.
    expect(curveLength(curveOf([100, '0.,0.,0.,0.,1.,1.,0.']))).toBeCloseTo((3 * Math.PI) / 2, 6);
    expect(curveLength(curveOf([100, '0.,0.,0.,2.,0.,2.,0.']))).toBeCloseTo(4 * Math.PI, 6);
    expect(curveOf([110, '0.,0.,0.,3.,4.,0.']).points).toEqual([
      [0, 0, 0],
      [3, 4, 0],
    ]);
    expect(curveOf([106, '1,3,5.,0.,0.,1.,0.,1.,1.', { form: 11 }]).points).toEqual([
      [0, 0, 5],
      [1, 0, 5],
      [1, 1, 5],
    ]);
    expect(curveOf([106, '2,2,0.,0.,0.,1.,2.,3.', { form: 12 }]).points).toEqual([
      [0, 0, 0],
      [1, 2, 3],
    ]);
  });

  it('are moved by the matrix they name, and by the one that names', () => {
    // A quarter turn about z and a step of 10 along x; that in turn lifted by 5.
    const c = curveOf([110, '1.,0.,0.,2.,0.,0.', { matrix: 3 }], [124, '0.,-1.,0.,10.,1.,0.,0.,0.,0.,0.,1.,0.', { matrix: 5 }], [124, '1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,5.']);
    expect(c.points).toEqual([
      [10, 1, 5],
      [10, 2, 5],
    ]);
  });

  it('conics: an ellipse, a parabola and a hyperbola, wherever they stand', () => {
    // x²/16 + y²/4 = 1 from (4,0) round to (0,2).
    const e = curveOf([104, '0.0625,0.,0.25,0.,0.,-1.,3.,4.,0.,0.,2.', { form: 1 }]);
    for (const k of [0, 0.3, 0.7, 1]) {
      const p = at(e, k);
      expect(p[0] ** 2 / 16 + p[1] ** 2 / 4).toBeCloseTo(1, 9);
      expect(p[2]).toBe(3);
    }
    near(at(e, 0), [4, 0, 3]);
    near(at(e, 1), [0, 2, 3]);
    // y = x² from (-1,1) to (2,4).
    const p = curveOf([104, '1.,0.,0.,0.,-1.,0.,0.,-1.,1.,2.,4.', { form: 3 }]);
    for (const k of [0, 0.4, 0.8, 1]) expect(at(p, k)[1]).toBeCloseTo(at(p, k)[0] ** 2, 9);
    near(at(p, 1), [2, 4, 0]);
    // x² - y² = 1 on its right side.
    const s = Math.sqrt(2);
    const h = curveOf([104, `1.,0.,-1.,0.,0.,-1.,0.,${s},-1.,${s},1.`, { form: 2 }]);
    for (const k of [0, 0.25, 0.5, 1]) expect(at(h, k)[0] ** 2 - at(h, k)[1] ** 2).toBeCloseTo(1, 9);
    near(at(h, 0.5), [1, 0, 0]);
  });

  it('splines of powers, as smooth as they were', () => {
    // x = s on both pieces; y = s² on [0,1], then 1 + 2s + s² on [1,3]: one parabola in two pieces.
    const c = curveOf([112, '3,2,3,2,0.,1.,3.,0.,1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,0.,1.,1.,0.,0.,1.,2.,1.,0.,0.,0.,0.,0.']);
    expect(c.degree).toBe(3);
    // Smooth to the second degree where the pieces meet: one knot there, not three.
    expect(c.knots).toEqual([0, 0, 0, 0, 1, 3, 3, 3, 3]);
    for (const u of [0, 0.5, 1, 2.2, 3]) near(curvePoint(c, u), [u, u * u, 0]);
    // A corner between them keeps its corner.
    const bent = curveOf([112, '1,0,2,2,0.,1.,2.,0.,1.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,0.,0.']);
    expect(bent.knots.filter((k) => k === 1)).toHaveLength(3);
    near(curvePoint(bent, 1), [1, 0, 0]);
    near(curvePoint(bent, 2), [1, 1, 0]);
  });

  it('B-splines, also cut short and unclamped, and chains of curves', () => {
    const whole = '2,2,0,0,1,0,0.,0.,0.,1.,1.,1.,1.,1.,1.,0.,0.,0.,1.,2.,0.,2.,0.,0.';
    near(at(curveOf([126, `${whole},0.,1.,0.,0.,1.`]), 0.5), [1, 1, 0]);
    const part = curveOf([126, `${whole},0.25,0.75,0.,0.,1.`]);
    near(at(part, 0), [0.5, 0.75, 0]);
    near(at(part, 1), [1.5, 0.75, 0]);
    // Even knots right through (as some systems write closed curves): from the third to the fourth of six.
    const loose = curveOf([126, '3,3,0,0,1,0,0.,1.,2.,3.,4.,5.,6.,7.,1.,1.,1.,1.,0.,0.,0.,6.,0.,0.,6.,6.,0.,0.,6.,0.,3.,4.,0.,0.,1.']);
    expect(loose.knots.slice(0, 4)).toEqual([3, 3, 3, 3]);
    near(at(loose, 0), [5, 1, 0]);
    near(at(loose, 1), [5, 5, 0]);
    const chain = curveOf(
      [102, '3,3,5,7'],
      [110, '0.,0.,0.,1.,0.,0.', { status: '00010000' }],
      [100, '0.,1.,1.,1.,0.,2.,1.', { status: '00010000' }],
      [110, '2.,1.,0.,2.,5.,0.', { status: '00010000' }],
    );
    expect(curveLength(chain)).toBeCloseTo(1 + Math.PI / 2 + 4, 6);
    near(at(chain, 1), [2, 5, 0]);
    // Its parts are not things of their own, unless everything is asked for.
    const three: E[] = [
      [102, '2,3,5'],
      [110, '0.,0.,0.,1.,0.,0.', { status: '00010000' }],
      [110, '1.,0.,0.,2.,0.,0.', { status: '01010000' }],
    ];
    expect(read(three).things).toHaveLength(1);
    expect(read(three, { every: true }).things.map((t) => [t.de, t.hidden ?? false])).toEqual([
      [1, false],
      [3, false],
      [5, true],
    ]);
    expect(read(three, { entries: new Set([3]) }).things.map((t) => t.de)).toEqual([3]);
    // An offset of a line to the side its normal and direction say.
    near(at(curveOf([130, '3,1,1,0,0,2.,0.,0.,0.,0.,0.,1.,0.,1.'], [110, '0.,0.,0.,4.,0.,0.', { status: '00010000' }]), 0), [0, 2, 0]);
  });
});

describe('surfaces', () => {
  const surface = (e: E, ...others: E[]) => {
    const s = read([e, ...others]).things.find((t) => t.de === 1)?.surface;
    if (!s) throw new Error('no surface');
    return s;
  };
  const part = { status: '00010000' };
  it('ruled, turned and drawn along', () => {
    const r = surface([118, '3,5,1,0'], [110, '0.,0.,0.,4.,0.,0.', part], [110, '4.,0.,3.,0.,0.,3.', part]);
    near(surfacePoint(r, 0, 1), [0, 0, 3]);
    // A line beside the z axis, from a quarter to a half turn.
    const t = surface([120, `3,5,${Math.PI / 2},${Math.PI}`], [110, '0.,0.,0.,0.,0.,1.', part], [110, '2.,0.,0.,2.,0.,5.', part]);
    const [u, v] = [t.knotsU, t.knotsV].map((k) => [k[0] as number, k[k.length - 1] as number]) as [number[], number[]];
    near(surfacePoint(t, u[0] as number, v[0] as number), [0, 2, 0]);
    near(surfacePoint(t, u[1] as number, v[1] as number), [-2, 0, 5]);
    const e = surface([122, '3,0.,0.,7.'], [110, '0.,0.,0.,4.,0.,0.', part]);
    near(surfacePoint(e, e.knotsU.at(-1) as number, e.knotsV.at(-1) as number), [4, 0, 7]);
  });
  it('patches of powers', () => {
    // One patch: x = s, y = t, z = s·t; then the strips that stand for nothing.
    const x = '0.,1.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.';
    const y = '0.,0.,0.,0.,1.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.';
    const z = '0.,0.,0.,0.,0.,1.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.';
    const none = Array.from({ length: 48 }, () => '0.').join(',');
    const s = surface([114, `3,1,1,1,0.,2.,0.,3.,${x},${y},${z},${none},${none},${none}`]);
    for (const [a, b] of [
      [0, 0],
      [1, 1.5],
      [2, 3],
      [0.3, 2],
    ] as const)
      near(surfacePoint(s, a, b), [a, b, a * b]);
  });
});

describe('faces and solids', () => {
  const disc = (hole: boolean, flats: boolean): E[] => [
    [144, `3,1,${hole ? 1 : 0},5${hole ? ',13' : ''}`, { level: 4, colour: 2 }],
    [128, '1,1,1,1,0,0,1,0,0,0.,0.,10.,10.,0.,0.,10.,10.,1.,1.,1.,1.,0.,0.,0.,10.,0.,0.,0.,10.,0.,10.,10.,0.,0.,10.,0.,10.', { status: '00010000' }],
    [142, `1,3,${flats ? 7 : 0},9,${flats ? 3 : 2}`, { status: '00010000' }],
    [100, '0.,5.,5.,9.,5.,9.,5.', { status: '00010500' }],
    [100, '0.,5.,5.,9.,5.,9.,5.', { status: '00010000' }],
    [116, '0.,0.,0.,0', { status: '00010000' }],
    [142, `1,3,${flats ? 15 : 0},15,3`, { status: '00010000' }],
    [100, '0.,5.,5.,6.,5.,6.,5.', { status: '00010000' }],
  ];
  it('trims a face by curves in u and v, or by curves in space alone, holes and all', async () => {
    for (const flats of [true, false])
      for (const hole of [false, true]) {
        const m = read(disc(hole, flats));
        expect(m.things).toHaveLength(1);
        const face = m.things[0];
        expect(face).toMatchObject({ level: 4, colour: '#ff0000' });
        const shape = await occt<OcShape>('fromParts', { parts: face?.parts as BrepParts, tolerance: 1e-3 });
        const area = (await occt<{ area: number }>('properties', { item: { brep: shape.brep } })).area;
        expect(area, `${flats} ${hole}`).toBeCloseTo(Math.PI * (16 - (hole ? 1 : 0)), 2);
      }
  });

  it('writes solids as trimmed faces or whole, and reads both back as the solids they were', async () => {
    const made: [string, Record<string, unknown>][] = [
      ['box', { a: [0, 0, 0], b: [10, 20, 30] }],
      ['cylinder', { base: [5, 5, 0], axis: [0, 0, 1], radius: 4, height: 9 }],
      ['sphere', { center: [1, 2, 3], radius: 5 }],
    ];
    for (const [kind] of made) {
      const line = { box: 'Box 0,0,0 10,20,0 30', cylinder: 'Cylinder 5,5,0 4 9', sphere: 'Sphere 1,2,3 5' }[kind] as string;
      const { desk } = await import('./helpers');
      const d = desk();
      await d.type(line);
      const brep = (d.last().brep as OcShape).brep;
      const volume = (await occt<{ volume: number }>('properties', { item: { brep } })).volume;
      const parts = await occt<BrepParts>('toParts', { brep });
      for (const solids of ['faces', 'solid'] as const) {
        const text = writeIges({ items: [{ parts, name: 'Thing', level: 3 }], solids });
        const back = readIges(parseIges(text));
        expect([...back.left], `${kind} as ${solids}`).toEqual([]);
        expect(back.things.every((t) => t.name === 'Thing' && t.level === 3)).toBe(true);
        const breps = [];
        for (const t of back.things) breps.push((await occt<OcShape>('fromParts', { parts: t.parts as BrepParts, tolerance: 1e-3 })).brep);
        const whole = breps.length === 1 ? [{ shape: { brep: breps[0] as string } }] : await occt<{ shape: { brep: string } }[]>('join', { items: breps.map((b) => ({ brep: b })), tolerance: 1e-3 });
        expect(whole, `${kind} as ${solids}`).toHaveLength(1);
        const v = (await occt<{ volume: number }>('properties', { item: { brep: whole[0]?.shape.brep } })).volume;
        expect(v / volume, `${kind} as ${solids}`).toBeCloseTo(1, 4);
      }
    }
  }, 60_000);

  it('follows curves over the seam of a closed surface', () => {
    const tube = readIges(
      parseIges(
        file([
          [120, `3,5,0.,${2 * Math.PI}`],
          [110, '0.,0.,0.,0.,0.,1.', { status: '00010000' }],
          [110, '2.,0.,0.,2.,0.,5.', { status: '00010000' }],
        ]),
      ),
    ).things[0]?.surface;
    if (!tube) throw new Error('no tube');
    // A ring round it that starts a third of the way round, then up, back round and down.
    const a0 = 2;
    const ring = (z: number, back: boolean) => arc([0, 0, z], [1, 0, 0], [0, back ? -1 : 1, 0], 2, back ? -a0 - 1 : a0, back ? -a0 : a0 + 1);
    const p = (a: number, z: number): Vec3 => [2 * Math.cos(a), 2 * Math.sin(a), z];
    const loop = pulled(tube, [ring(1, false), polyline([p(a0 + 1, 1), p(a0 + 1, 4)]), ring(4, true), polyline([p(a0, 4), p(a0, 1)])], 1e-6);
    expect(loop).toHaveLength(4);
    loop?.forEach((f, i) => {
      const next = loop[(i + 1) % 4] as typeof f;
      const [end, start] = [f.points[f.points.length - 1], next.points[0]] as [readonly [number, number], readonly [number, number]];
      expect(Math.hypot(end[0] - start[0], end[1] - start[1])).toBeLessThan(1e-6);
    });
    expect(
      pulled(
        tube,
        [
          polyline([
            [5, 5, 5],
            [6, 5, 5],
          ]),
        ],
        1e-6,
      ),
    ).toBeNull();
  });
});

describe('the rest of a file', () => {
  it('text, blocks, groups, names, colours, levels and what is blanked', () => {
    const m = readIges(
      parseIges(
        file([
          [212, `1,5,7.,2.,1,,${Math.PI / 2},0,0,10.,20.,0.,5HHello`, { level: 7 }],
          [308, '0,4HBolt,1,5', { status: '00000200' }],
          [100, '0.,0.,0.,1.,0.,1.,0.', { status: '00010000' }],
          [408, '3,5.,6.,7.,2.'],
          [402, '2,11,13', { form: 7 }],
          [110, '0.,0.,0.,1.,0.,0.,0,1,15', { colour: -17 }],
          [116, '1.,1.,1.,0', { colour: 5 }],
          [406, '1,3HRib', { form: 15, status: '00010200' }],
          [314, '100.,50.,0.', { status: '00000200' }],
          [116, '9.,9.,9.,0', { status: '01000000' }],
          [406, '2,0,5HTexts', { form: 3, level: 7, status: '00000200' }],
          [430, '3'],
          [216, '27,29,29,31,0', { form: 0 }],
          [212, '1,2,3.,2.,1,,0.,0,0,1.,1.,0.,2H12', { status: '00010100' }],
          [214, '1,1.,0.5,0.,0.,0.,5.,0.', { form: 2, status: '00010100' }],
          [106, '1,3,0.,0.,0.,0.,1.,0.,6.', { form: 40, status: '00010100' }],
        ]),
      ),
    );
    const by = (de: number) => m.things.filter((t) => t.de === de);
    expect(by(1)[0]?.note).toMatchObject({ text: 'Hello', height: 2 });
    near(by(1)[0]?.note?.plane.x ?? [], [0, 1, 0]);
    near(by(1)[0]?.note?.plane.o ?? [], [10, 20, 0]);
    expect(by(7)[0]?.block).toEqual({ name: 'Bolt', matrix: [2, 0, 0, 5, 0, 2, 0, 6, 0, 0, 2, 7, 0, 0, 0, 1] });
    expect(m.blocks.map((b) => [b.name, b.things.length])).toEqual([['Bolt', 1]]);
    expect(by(11)[0]).toMatchObject({ name: 'Rib', colour: '#ff8000', group: 'iges-9' });
    expect(by(13)[0]).toMatchObject({ colour: '#ffff00', group: 'iges-9' });
    expect(m.blanked).toBe(1);
    expect([...m.left]).toEqual([['Solid instance', 1]]);
    // A dimension comes as its words, its arrows and its lines, held together.
    expect(by(25).map((t) => (t.note ? 'words' : 'line'))).toEqual(['words', 'line', 'line', 'line', 'line', 'line']);
  });

  it('counts what is there without reading it', () => {
    const f = parseIges(
      file([
        [110, '0.,0.,0.,1.,0.,0.'],
        [110, '0.,0.,0.,1.,0.,0.', { status: '01000000' }],
        [116, '0.,0.,0.,0', { status: '00010000' }],
      ]),
    );
    expect(countIges(f)).toEqual([
      { type: 110, name: 'Line', count: 2, blanked: 1, parts: 0 },
      { type: 116, name: 'Point', count: 1, blanked: 0, parts: 1 },
    ]);
  });

  it('comes back as it was written: curves, surfaces, words, blocks, levels, groups and the unit', () => {
    const wave: NurbsCurve = {
      degree: 3,
      knots: [0, 0, 0, 0, 1, 2, 2, 2, 2],
      points: [
        [0, 0, 0],
        [1, 2, 0],
        [3, -1, 1],
        [4, 4, 2],
        [6, 0, 0],
      ],
      weights: [1, 1, 2, 1, 1],
    };
    const text = writeIges({
      unit: 'in',
      name: 'back and forth.igs',
      levels: new Map([[2, 'Ribs']]),
      blocks: [
        { name: 'Pair', items: [{ block: { name: 'Pin', matrix: [1, 0, 0, 3, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }] },
        { name: 'Pin', items: [{ curve: circle([0, 0, 0], [0, 0, 1], 2) }] },
      ],
      items: [
        { curve: wave, name: 'Wave', level: 2, colour: '#3366cc', group: 'g' },
        { curve: arc([1, 2, 3], [0, 1, 0], [0, 0, 1], 5, 0.3, 2), group: 'g' },
        { point: [1.5, -2.25, 1e-7], hidden: true },
        {
          surface: {
            degreeU: 1,
            degreeV: 2,
            knotsU: [0, 0, 1, 1],
            knotsV: [0, 0, 0, 1, 1, 1],
            points: [
              [
                [0, 0, 0],
                [0, 1, 1],
                [0, 2, 0],
              ],
              [
                [5, 0, 0],
                [5, 1, 1],
                [5, 2, 0],
              ],
            ],
            weights: [
              [1, 0.5, 1],
              [1, 0.5, 1],
            ],
          },
        },
        { note: { text: 'Two\nlines', plane: { ...WORLD_XY, o: [4, 5, 6] }, height: 3 } },
        { block: { name: 'Pair', matrix: [0, -1, 0, 7, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } },
      ],
    });
    // Eighty to the line, each with its section and number.
    for (const l of text.trimEnd().split('\r\n')) expect(l, l).toMatch(/^.{72}[SGDPT][ \d]{7}$/);
    const f = parseIges(text);
    expect([f.unit, f.name, f.levels.get(2)]).toEqual([25.4, 'back and forth.igs', 'Ribs']);
    const m = readIges(f, { every: false });
    const w = m.things.find((t) => t.name === 'Wave');
    expect(w).toMatchObject({ level: 2, colour: '#3366cc' });
    expect(w?.curve?.points).toEqual(wave.points);
    expect(w?.curve?.weights).toEqual(wave.weights);
    const ring = m.things.find((t) => t.type === 100);
    expect(ring?.group).toBe(w?.group);
    for (const k of [0, 0.4, 1]) expect(dist(at(ring?.curve as NurbsCurve, k), [1, 2, 3])).toBeCloseTo(5, 9);
    near(at(ring?.curve as NurbsCurve, 0), at(arc([1, 2, 3], [0, 1, 0], [0, 0, 1], 5, 0.3, 2), 0));
    near(at(ring?.curve as NurbsCurve, 1), at(arc([1, 2, 3], [0, 1, 0], [0, 0, 1], 5, 0.3, 2), 1));
    expect(m.blanked).toBe(1);
    expect(m.things.filter((t) => t.note).map((t) => [t.note?.text, t.note?.height])).toEqual([
      ['Two', 3],
      ['lines', 3],
    ]);
    const s = m.things.find((t) => t.surface)?.surface;
    near(surfacePoint(s as NonNullable<typeof s>, 0.5, 0.5), [2.5, 1, 1 / 3]);
    expect(m.blocks.map((b) => b.name).sort()).toEqual(['Pair', 'Pin']);
    expect(m.things.find((t) => t.block)?.block?.matrix).toEqual([0, -1, 0, 7, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });
});
