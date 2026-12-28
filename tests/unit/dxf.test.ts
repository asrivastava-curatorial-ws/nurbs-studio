/** DXF out and in: every kind of thing written by each scheme and read back, and files the way other programs write them. */

import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { arc, circle, curveDomain, curveLength, curvePoint, dist, interpolate, type NurbsCurve, polyline, type Vec3 } from '../../src/lib/nurbs/core';
import { fromDxf, mtextWords, plainWords } from '../../src/lib/nurbs/dxf-read';
import { arcsAlong, axesOf, DXF_SCHEMES, type DxfItem, type DxfScheme, nearestAci, writeDxf } from '../../src/lib/nurbs/dxf-write';
import { toDxf } from '../../src/lib/nurbs/exchange-model';
import type { HatchPattern } from '../../src/lib/nurbs/hatch-patterns';
import { type ModelObject, transformObject } from '../../src/lib/nurbs/model';
import { ellipse, planeFrom, WORLD_XY } from '../../src/lib/nurbs/more';
import type { Note } from '../../src/lib/nurbs/notes';
import { occt } from '../../src/lib/nurbs/occt';
import { desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

const scheme = (name: string): DxfScheme => DXF_SCHEMES.find((s) => s.name === name) as DxfScheme;
const bytes = (s: string) => new TextEncoder().encode(s);
const back = (items: DxfItem[], how: DxfScheme = scheme('Default'), more: Partial<Parameters<typeof writeDxf>[0]> = {}, unit = 1) => {
  const text = writeDxf({ items, scheme: how, ...more });
  // Kept for a second opinion by another program, when asked for.
  if (process.env.DXF_OUT) writeFileSync(`${process.env.DXF_OUT}/${how.name}-${Math.random().toString(36).slice(2, 8)}.dxf`, text);
  return fromDxf(bytes(text), unit);
};
const at = (c: NurbsCurve, k: number): Vec3 => {
  const [a, b] = curveDomain(c);
  return curvePoint(c, a + (b - a) * k);
};
const near = (a: readonly number[] | undefined, b: readonly number[], places = 6) => {
  for (const [i, x] of b.entries()) expect(a?.[i]).toBeCloseTo(x, places);
};
/** How far apart two curves lie at most. */
const apart = (a: NurbsCurve, b: NurbsCurve): number => {
  const [x, y] = [a, b].map((c) => Array.from({ length: 201 }, (_, i) => at(c, i / 200))) as [Vec3[], Vec3[]];
  return Math.max(...x.map((p) => Math.min(...y.map((q, i) => distToPiece(p, y[Math.max(0, i - 1)] as Vec3, q)))));
};
const distToPiece = (p: Vec3, a: Vec3, b: Vec3): number => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = d.reduce((s, x) => s + x * x, 0);
  const t = l ? Math.max(0, Math.min(1, d.reduce((s, x, k) => s + x * ((p[k] as number) - (a[k] as number)), 0) / l)) : 0;
  return dist(p, a.map((x, k) => x + t * (d[k] as number)) as unknown as Vec3);
};
const TILTED = planeFrom([5, 6, 7], [1, 2, 0.5], [-1, 1, 1]);
const WAVE = interpolate(
  [
    [0, 0, 0],
    [10, 8, 0],
    [20, -5, 0],
    [35, 3, 0],
  ],
  3,
);

describe('curves', () => {
  it('lines, circles and arcs stay what they are, whichever way they face', () => {
    const line = polyline([
      [0, 0, 1],
      [3, 4, 5],
    ]);
    const ring = circle([1, 2, 3], [0, 0, 1], 5);
    const tilted = arc(TILTED.o, TILTED.x, TILTED.y, 4, 0.4, 2.5);
    const clockwise = arc([0, 0, 0], [1, 0, 0], [0, -1, 0], 3, 0.2, 1.7);
    const text = writeDxf({ items: [line, ring, tilted, clockwise].map((curve) => ({ layer: 'A', curve })) });
    expect([...text.matchAll(/\r\n {2}0\r\n(LINE|CIRCLE|ARC|SPLINE|LWPOLYLINE)\r\n/g)].map((m) => m[1])).toEqual(['LINE', 'CIRCLE', 'ARC', 'ARC']);
    const got = back([line, ring, tilted, clockwise].map((curve) => ({ layer: 'A', curve }))).objects.map((o) => o.curve as NurbsCurve);
    expect(curveLength(got[1] as NurbsCurve)).toBeCloseTo(10 * Math.PI, 4);
    expect(curveLength(got[2] as NurbsCurve)).toBeCloseTo(4 * 2.1, 5);
    expect(apart(got[2] as NurbsCurve, tilted)).toBeLessThan(1e-3);
    expect(apart(got[3] as NurbsCurve, clockwise)).toBeLessThan(1e-3);
    near([at(got[2] as NurbsCurve, 0), at(got[2] as NurbsCurve, 1)].sort((p, q) => dist(p, at(tilted, 0)) - dist(q, at(tilted, 0)))[0], at(tilted, 0));
  });

  it('splines as splines, or as lines or arcs no further off than asked', () => {
    const rational = ellipse(TILTED, 8, 3);
    for (const c of [WAVE, rational]) {
      const own = back([{ layer: 'A', curve: c }]).objects[0]?.curve as NurbsCurve;
      expect(own.degree).toBe(c.degree);
      expect(apart(own, c)).toBeLessThan(1e-3);
      for (const how of ['Cutting', 'R12']) {
        const s = { ...scheme(how), flat: false, tolerance: 0.02 };
        const got = back([{ layer: 'A', curve: c }], s).objects;
        expect(got, how).toHaveLength(1);
        expect(apart(c, got[0]?.curve as NurbsCurve), how).toBeLessThan(0.03);
      }
    }
    // Arcs need far fewer pieces than lines do.
    const arcs = arcsAlong(WAVE, 0.01);
    expect(arcs?.points.length).toBeLessThan(40);
    expect(arcs?.points.some((p) => p[2] !== 0)).toBe(true);
    // One that is not flat cannot be arcs: it is lines in space.
    const helix = interpolate(
      Array.from({ length: 20 }, (_, i) => [Math.cos(i), Math.sin(i), i / 3] as Vec3),
      3,
    );
    const got = back([{ layer: 'A', curve: helix }], { ...scheme('Cutting'), flat: false }).objects[0]?.curve;
    expect(got?.degree).toBe(1);
    expect(apart(helix, got as NurbsCurve)).toBeLessThan(0.02);
    // Put down flat.
    expect(back([{ layer: 'A', curve: helix }], scheme('Cutting')).objects[0]?.curve?.points.every((p) => p[2] === 0)).toBe(true);
  });

  it('polylines, open and closed, flat and not', () => {
    const square = polyline([
      [0, 0, 2],
      [4, 0, 2],
      [4, 4, 2],
      [0, 4, 2],
      [0, 0, 2],
    ]);
    const bent = polyline([
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 1],
      [0, 2, 5],
    ]);
    for (const how of DXF_SCHEMES.filter((s) => !s.flat)) {
      const got = back(
        [square, bent].map((curve) => ({ layer: 'A', curve })),
        how,
      ).objects.map((o) => o.curve as NurbsCurve);
      expect(
        got.map((c) => Number(curveLength(c).toFixed(6))),
        how.name,
      ).toEqual([16, Number(curveLength(bent).toFixed(6))]);
      near(got[1]?.points[2], [1, 1, 1]);
    }
  });
});

const SQUARE: Vec3[] = [
  [0, 0, 0],
  [10, 0, 0],
  [10, 10, 0],
  [0, 10, 0],
  [0, 0, 0],
];
const HOLE: Vec3[] = [
  [3, 3, 0],
  [6, 3, 0],
  [6, 6, 0],
  [3, 3, 0],
];
const NOTES: Note[] = [
  { type: 'text', at: [1, 2, 0], text: 'Hall 5\u00b0', height: 3, plane: { ...WORLD_XY, o: [1, 2, 0] } },
  { type: 'text', at: TILTED.o, text: 'Two\nlines {x}', height: 2, plane: TILTED, align: 'end' },
  { type: 'linear', a: [0, 0, 0], b: [30, 10, 0], line: [15, 20, 0], plane: WORLD_XY, axis: 'x', height: 2.5 },
  { type: 'linear', a: [0, 0, 0], b: [30, 40, 0], line: [-5, 30, 0], plane: WORLD_XY, axis: 'aligned', height: 2.5, text: 'about <>' },
  { type: 'radius', center: [0, 0, 0], on: [5, 0, 0], at: [9, 3, 0], height: 2.5 },
  { type: 'diameter', center: [0, 0, 0], on: [5, 0, 0], at: [9, 3, 0], height: 2.5 },
  { type: 'angle', center: [0, 0, 0], a: [10, 0, 0], b: [0, 10, 0], at: [5, 5, 0], plane: WORLD_XY, height: 2.5 },
  { type: 'hatch', loops: [SQUARE, HOLE], plane: WORLD_XY, pattern: 'Solid', angle: 0, spacing: 1 },
  { type: 'hatch', loops: [SQUARE], plane: WORLD_XY, pattern: 'Lines', angle: 45, spacing: 2 },
  {
    type: 'leader',
    points: [
      [0, 0, 0],
      [5, 5, 0],
      [9, 5, 0],
    ],
    text: 'Here',
    height: 2.5,
  },
  { type: 'dot', at: [1, 1, 1], text: 'A' },
];

describe('drawings', () => {
  it('text, dimensions and hatches come back as what they are', () => {
    const got = back(
      NOTES.map((note) => ({ layer: 'Notes', note })),
      scheme('2007'),
    )
      .objects.map((o) => o.note)
      .filter((n): n is Note => n !== undefined);
    const of = <T extends Note['type']>(type: T) => got.filter((n): n is Extract<Note, { type: T }> => n.type === type);
    const words = of('text');
    expect(words[0]).toMatchObject({ text: 'Hall 5\u00b0', height: 3 });
    near(words[0]?.at, [1, 2, 0]);
    expect(words[1]).toMatchObject({ text: 'Two\nlines {x}', height: 2, align: 'end' });
    near(words[1]?.plane?.x, TILTED.x);
    near(words[1]?.at, TILTED.o);
    const [across, along] = of('linear');
    expect(across).toMatchObject({ axis: 'x' });
    near(across?.b, [30, 10, 0]);
    expect(along).toMatchObject({ axis: 'aligned', text: 'about <>' });
    near(of('radius')[0]?.on, [5, 0, 0]);
    near(of('diameter')[0]?.center, [0, 0, 0]);
    near(of('angle')[0]?.b, [0, 10, 0]);
    const solid = of('hatch').find((h) => h.pattern === 'Solid');
    expect(solid?.loops.map((l) => l.length)).toEqual([5, 4]);
    near(solid?.loops[1]?.[1], [6, 3, 0]);
    // Older files hold them as the lines and words they are drawn with.
    const old = back(
      NOTES.map((note) => ({ layer: 'Notes', note })),
      scheme('R12'),
    ).objects;
    expect(old.filter((o) => o.note?.type === 'text').map((o) => (o.note as { text: string }).text)).toEqual(expect.arrayContaining(['Hall 5\u00b0', 'Two', 'lines {x}', '30', 'Here']));
    expect(old.some((o) => o.curve)).toBe(true);
    // Without words, only what is cut.
    expect(back([{ layer: 'A', curve: WAVE }, ...NOTES.map((note) => ({ layer: 'Notes', note }))], { ...scheme('Cutting') }).objects.every((o) => !o.note)).toBe(true);
  });

  it('layers with colours, linetypes, what is off and locked; colours of single things; the unit', () => {
    const r = back(
      [
        { layer: 'Walls::Inner', curve: WAVE, colour: '#12ab56', linetype: 'Dashed' },
        { layer: 'Off', point: [1, 2, 3] },
        { layer: 'Loose', point: [25.4, 0, 0] },
      ],
      scheme('2007'),
      {
        unit: 'in',
        linetypes: { Dashed: [3, 1.5], Center: [6, 1, 1, 1] },
        layers: [
          { name: 'Walls::Inner', colour: '#336699', linetype: 'Center' },
          { name: 'Off', colour: '#ff0000', hidden: true, locked: true },
        ],
      },
    );
    expect(r.layers).toEqual([
      { name: 'Walls-Inner', colour: '#336699', linetype: 'Center' },
      { name: 'Off', colour: '#ff0000', hidden: true, locked: true },
      { name: 'Loose', colour: '#000000' },
    ]);
    expect(r.objects[0]).toMatchObject({ layer: 'Walls-Inner', colour: '#12ab56', linetype: 'Dashed' });
    // An inch is 25.4 of the millimetres it is read into.
    near(r.objects[2]?.point, [645.16, 0, 0]);
    expect(r.notes.join(' ')).toMatch(/Scaled by 25\.4/);
    // With 255 colours, the nearest.
    expect([nearestAci('#ff0000'), nearestAci('#0000fe'), nearestAci('#000000'), nearestAci('#ffffff'), nearestAci('#a55200')]).toEqual([1, 5, 7, 7, 32]);
    expect(back([{ layer: 'A', curve: WAVE, colour: '#ff0000' }], { ...scheme('Default'), colours: 'Layers' }).objects[0]?.colour).toBeUndefined();
  });

  it('blocks where they stand, turned, mirrored and enlarged; leaning ones as their things', () => {
    const def = {
      name: 'Bolt',
      items: [
        {
          layer: 'Metal',
          curve: polyline([
            [0, 0, 0],
            [3, 0, 0],
            [3, 1, 0],
          ]),
        },
      ],
    };
    const m = (a: number[]) => a as unknown as NonNullable<DxfItem['block']>['matrix'];
    const placed = [
      m([0, -2, 0, 5, 2, 0, 0, 6, 0, 0, 2, 7, 0, 0, 0, 1]),
      m([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
      m([TILTED.x[0], TILTED.y[0], TILTED.z[0], 1, TILTED.x[1], TILTED.y[1], TILTED.z[1], 2, TILTED.x[2], TILTED.y[2], TILTED.z[2], 3, 0, 0, 0, 1]),
    ];
    for (const how of ['Default', 'R12']) {
      const r = back(
        placed.map((matrix) => ({ layer: '0', block: { name: 'Bolt', matrix } })),
        scheme(how),
        { blocks: [def] },
      );
      expect(r.blocks).toHaveLength(1);
      const inside = r.blocks[0]?.objects[0] as ModelObject;
      r.objects.forEach((o, i) => {
        const got = transformObject(inside, o.instance?.matrix as NonNullable<DxfItem['block']>['matrix']).curve?.points[2];
        const want = transformObject({ ...inside, curve: def.items[0]?.curve } as ModelObject, placed[i] as NonNullable<DxfItem['block']>['matrix']).curve?.points[2];
        near(got, want as Vec3);
      });
    }
    const leaning = back([{ layer: '0', block: { name: 'Bolt', matrix: m([1, 0.5, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) } }], scheme('Default'), { blocks: [def] });
    near(leaning.objects[0]?.curve?.points[2], [3.5, 1, 0]);
  });

  it('meshes as faces or as one polyface, and solids as triangles or edges', async () => {
    const mesh = {
      positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0.5, 0.5, 1],
      indices: [0, 1, 2, 0, 2, 3, 0, 1, 4],
      faces: [
        [0, 1, 2, 3],
        [0, 1, 4],
      ],
    };
    for (const how of DXF_SCHEMES.filter((s) => s.meshes !== 'None')) {
      const o = back([{ layer: 'M', mesh }], how).objects;
      expect(
        o.map((x) => [x.kind, (x.mesh?.indices.length ?? 0) / 3]),
        how.name,
      ).toEqual([['mesh', 3]]);
    }
    const d = desk();
    await d.type('Box 0,0,0 10,20,0 5');
    const doc = d.session.doc;
    const file = { objects: doc.objects, layers: doc.layers, blocks: [], units: 'mm' as const, tolerance: 0.001, name: 'x' };
    const cut = await toDxf(file, scheme('Cutting'), (op, args) => occt(op, args));
    // Twelve edges put down flat: eight of them lie on four, and four are points.
    expect(cut.out.items).toHaveLength(4);
    const whole = await toDxf(file, scheme('Default'), (op, args) => occt(op, args));
    expect(back([...whole.out.items]).objects.map((o) => o.kind)).toEqual(['mesh']);
  });
});

describe('files of other programs', () => {
  /** Codes and values, one pair to a word: "0 LINE 10 5". */
  const file = (body: string, header = '') => bytes(`0|SECTION|2|HEADER|9|$ACADVER|1|AC1015|9|$INSUNITS|70|4${header}|0|ENDSEC|0|SECTION|2|ENTITIES|${body}|0|ENDSEC|0|EOF`.split('|').join('\n'));
  let patternsRead: readonly HatchPattern[] = [];
  const one = (body: string) => {
    const r = fromDxf(file(body), 1);
    patternsRead = r.patterns ?? [];
    return r.objects[0] as ModelObject;
  };

  it('reads words without what says how they are set', () => {
    expect(mtextWords('{\\fArial|b1;Big \\H2.5x;\\C1;red}\\Pnext\\~line \\S1^2; \\\\ \\{x\\} \\U+00E9')).toBe('Big red\nnext line 1/2 \\ {x} \u00e9');
    expect(plainWords('%%c20 %%p0.1 45%%d %%uhere%%u')).toBe('\u230020 \u00b10.1 45\u00b0 here');
  });

  it('ellipses, splines through points, filled corners, grids and a subdivided mesh', () => {
    const e = one('0|ELLIPSE|8|A|10|1|20|2|30|0|11|4|21|0|31|0|40|0.5|41|0|42|1.5707963267948966').curve as NurbsCurve;
    near(at(e, 0), [5, 2, 0]);
    near(at(e, 1), [1, 4, 0]);
    near(at(one('0|SPLINE|8|A|70|8|71|3|74|3|11|0|21|0|31|0|11|5|21|5|31|0|11|9|21|0|31|0').curve as NurbsCurve, 0.5), [5, 5, 0], 0);
    expect(one('0|SOLID|8|A|10|0|20|0|30|0|11|1|21|0|31|0|12|0|22|1|32|0|13|1|23|1|33|0').mesh?.indices).toHaveLength(6);
    const v = (x: number, y: number) => `0|VERTEX|8|A|10|${x}|20|${y}|30|0|70|64`;
    expect(one(`0|POLYLINE|8|A|66|1|70|16|71|2|72|3|${v(0, 0)}|${v(0, 1)}|${v(0, 2)}|${v(1, 0)}|${v(1, 1)}|${v(1, 2)}|0|SEQEND`).mesh?.indices).toHaveLength(12);
    const cage = one('0|MESH|8|A|100|AcDbSubDMesh|71|2|72|0|91|1|92|4|10|0|20|0|30|0|10|1|20|0|30|0|10|1|20|1|30|0|10|0|20|1|30|0|93|5|90|4|90|0|90|1|90|2|90|3|94|0|95|0|90|0');
    expect(cage.subd?.cage.faces).toEqual([[0, 1, 2, 3]]);
  });

  it('dimensions between two lines and from an origin, leaders, and hatches bounded by arcs', () => {
    const angle = one('0|DIMENSION|8|A|70|2|10|0|20|10|30|0|11|4|21|4|31|0|13|1|23|0|33|0|14|10|24|0|34|0|15|0|25|1|35|0|16|5|26|5|36|0').note as Extract<Note, { type: 'angle' }>;
    near(angle.center, [0, 0, 0]);
    near(angle.a, [10, 0, 0]);
    near(angle.b, [0, 10, 0]);
    expect(one('0|DIMENSION|8|A|70|70|10|1|20|2|30|0|13|6|23|7|33|0|14|6|24|20|34|0').note).toMatchObject({ type: 'ordinate', axis: 'x', plane: { o: [1, 2, 0] } });
    expect(one('0|LEADER|8|A|71|1|76|2|10|0|20|0|30|0|10|5|20|5|30|0').note).toMatchObject({
      type: 'leader',
      points: [
        [0, 0, 0],
        [5, 5, 0],
      ],
    });
    // Half a disc: an arc and the line that closes it, with lines two apart.
    const h = one(
      '0|HATCH|8|A|10|0|20|0|30|0|2|ANSI31|70|0|71|0|91|1|92|1|93|2|72|2|10|0|20|0|40|5|50|0|51|180|73|1|72|1|10|-5|20|0|11|5|21|0|97|0|75|0|76|1|52|0|41|1|77|0|78|1|53|45|43|0|44|0|45|-1.4142135|46|1.4142135|79|0',
    ).note as Extract<Note, { type: 'hatch' }>;
    // The pattern comes with the hatch: ANSI31, slanting lines two apart.
    expect(h).toMatchObject({ type: 'hatch', pattern: 'ANSI31', angle: 0, spacing: 1 });
    expect(patternsRead[0]).toMatchObject({ name: 'ANSI31', lines: [{ angle: 45, dashes: [] }] });
    expect(patternsRead[0]?.lines[0]?.offset[1]).toBeCloseTo(2, 5);
    const top = Math.max(...(h.loops[0] ?? []).map((p) => p[1]));
    expect(top).toBeCloseTo(5, 1);
  });

  it('blocks set out in rows, with texts of their own; nameless ones as their things; sheets left aside', () => {
    const src = `0|SECTION|2|HEADER|9|$INSUNITS|70|4|0|ENDSEC|0|SECTION|2|TABLES|0|TABLE|2|LAYER|0|LAYER|2|Tags|70|0|62|30|6|DASHED2|0|ENDTAB|0|ENDSEC|0|SECTION|2|BLOCKS|0|BLOCK|2|TAG|10|1|20|0|30|0|0|LINE|8|Tags|10|1|20|0|30|0|11|2|21|0|31|0|0|ATTDEF|8|Tags|10|1|20|0|30|0|40|2|1|none|2|NO|3|Number?|70|0|0|ENDBLK|0|BLOCK|2|*U1|10|0|20|0|30|0|0|POINT|8|0|10|1|20|1|30|0|0|ENDBLK|0|ENDSEC|0|SECTION|2|ENTITIES|0|INSERT|8|Tags|66|1|2|TAG|10|0|20|0|30|0|70|3|71|2|44|10|45|20|0|ATTRIB|8|Tags|2|NO|1|A7|0|SEQEND|0|INSERT|8|0|2|*U1|10|5|20|0|30|0|0|LINE|67|1|8|0|10|0|20|0|30|0|11|1|21|0|31|0|0|3DSOLID|8|0|0|ENDSEC|0|EOF`;
    const r = fromDxf(bytes(src.split('|').join('\n')), 1);
    const placed = r.objects.filter((o) => o.instance);
    expect(placed.map((o) => [o.instance?.matrix[3], o.instance?.matrix[7]])).toEqual([
      [0, 0],
      [10, 0],
      [20, 0],
      [0, 20],
      [10, 20],
      [20, 20],
    ]);
    expect(placed[0]?.user).toEqual({ NO: 'A7' });
    // A block's own things are kept from its base point.
    expect(r.blocks[0]?.objects[0]?.curve?.points[0]).toEqual([0, 0, 0]);
    expect(r.blocks[0]?.objects[1]?.note).toMatchObject({ text: 'none', attr: { key: 'NO', prompt: 'Number?' } });
    expect(r.objects.find((o) => o.point)?.point).toEqual([6, 1, 0]);
    expect(r.layers).toEqual([
      { name: 'Tags', colour: expect.stringMatching(/^#ff7/), linetype: 'Dashed' },
      // One named by the things on it alone.
      { name: '0', colour: '#000000' },
    ]);
    expect(r.notes.join(' ')).toMatch(/1 thing drawn on the file's layouts.*Left out: 1 3DSOLID/);
  });

  it('binary files, and the letters of other computers', () => {
    const parts: number[] = [...bytes('AutoCAD Binary DXF\r\n\u001a\0')];
    const pair = (code: number, value: string | number, kind: 's' | 'i' | 'f' = 's') => {
      parts.push(code & 255, code >> 8);
      if (kind === 's') parts.push(...bytes(String(value)), 0);
      else {
        const b = new DataView(new ArrayBuffer(kind === 'f' ? 8 : 2));
        if (kind === 'f') b.setFloat64(0, value as number, true);
        else b.setInt16(0, value as number, true);
        parts.push(...new Uint8Array(b.buffer));
      }
    };
    for (const [c, v] of [
      [0, 'SECTION'],
      [2, 'ENTITIES'],
      [0, 'LINE'],
      [8, 'Bin'],
    ] as const)
      pair(c, v);
    pair(62, 3, 'i');
    for (const [c, v] of [
      [10, 1],
      [20, 2],
      [30, 3],
      [11, 4],
      [21, 5],
      [31, 6],
    ] as const)
      pair(c, v, 'f');
    pair(0, 'ENDSEC');
    pair(0, 'EOF');
    const o = fromDxf(new Uint8Array(parts), 1).objects[0];
    expect(o).toMatchObject({ layer: 'Bin', colour: '#00ff00' });
    expect(o?.curve?.points).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
    const latin = file('0|TEXT|8|A|10|0|20|0|30|0|40|2|1|caf?', '|9|$DWGCODEPAGE|3|ANSI_1252');
    latin[latin.lastIndexOf(63)] = 0xe9;
    expect(fromDxf(latin, 1).objects[0]?.note).toMatchObject({ text: 'caf\u00e9' });
    expect(() => fromDxf(bytes('hello\nthere'), 1)).toThrow(/not a DXF/);
  });

  it('gives a plane its axes the way AutoCAD does', () => {
    expect(axesOf([0, 0, 1])).toMatchObject({ x: [1, 0, 0], y: [0, 1, 0] });
    near(axesOf([0, 0, -1]).x, [-1, 0, 0]);
    near(axesOf([1, 0, 0]).x, [0, 1, 0]);
  });
});
