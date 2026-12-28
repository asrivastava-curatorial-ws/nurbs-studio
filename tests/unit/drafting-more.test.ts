/** Hatch patterns and their files, annotation styles in full, pens on paper, and materials with more pictures. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/lib/nurbs/core';
import { fromDxf } from '../../src/lib/nurbs/dxf-read';
import { allPatterns, PATTERNS, patternNamed, patternStrokes, readPat, setHatchPatterns, writePat } from '../../src/lib/nurbs/hatch-patterns';
import { fraction, type Note, type NoteStyle, noteLook, noteText, setNoteStyles } from '../../src/lib/nurbs/notes';
import { occt } from '../../src/lib/nurbs/occt';
import { exportAs } from '../../src/studio/files';
import { drawLayout, sheetSvg, sheetsPdf } from '../../src/studio/layout-draw';
import { blenderScript, DEFAULT_RENDER, renderJob } from '../../src/studio/render';
import { desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

const SQUARE = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
] as const;
const long = (list: readonly (readonly [readonly [number, number], readonly [number, number]])[]) => list.reduce((n, [a, b]) => n + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);

describe('hatch patterns', () => {
  it('draw as many lines as the spacing says, turned, scaled and measured from the base point', () => {
    const lines = patternNamed('lines');
    if (!lines) throw new Error('no lines');
    // Between 0 and 10, one unit apart and half a unit off the edge: ten lines ten long.
    const plain = patternStrokes([SQUARE], lines, 0, 1, [0, 0.5]);
    expect(plain).toHaveLength(10);
    expect(long(plain)).toBeCloseTo(100, 9);
    expect(plain.every(([a, b]) => Math.abs((a[1] % 1) - 0.5) < 1e-9 && a[1] === b[1])).toBe(true);
    expect(patternStrokes([SQUARE], lines, Math.PI / 2, 2, [0.5, 0])).toHaveLength(5);
    // A hole in the middle takes away what falls in it.
    const hole = [
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
    ] as const;
    expect(long(patternStrokes([SQUARE, hole], lines, 0, 1, [0, 0.5]))).toBeCloseTo(100 - 36, 9);
  });
  it('draw dashes in step from line to line, and bricks that lie half over one another', () => {
    const plus = patternNamed('Plus');
    const bricks = patternNamed('Bricks');
    if (!plus || !bricks) throw new Error('missing');
    // Half of each line is drawn, both ways.
    expect(long(patternStrokes([SQUARE], plus, 0, 1, [0.5, 0.5]))).toBeCloseTo(100, 6);
    const upright = patternStrokes([SQUARE], bricks, 0, 1, [0, 0]).filter(([a, b]) => Math.abs(a[0] - b[0]) < 1e-9);
    const courses = new Map<number, Set<number>>();
    for (const [a, b] of upright) {
      const row = Math.floor((a[1] + b[1]) / 2);
      courses.set(row, (courses.get(row) ?? new Set()).add(Math.round(a[0] * 1000) / 1000));
    }
    // One course's joints stand in the middle of the bricks of the next.
    expect([...(courses.get(4) ?? [])].some((x) => courses.get(5)?.has(x))).toBe(false);
  });
  it('all draw something, except the solid one', () => {
    for (const p of PATTERNS) expect(patternStrokes([SQUARE], p, 0.3, 1).length > 0, p.name).toBe(p.name !== 'Solid');
  });
  it('go to a pattern file and come back; AutoCAD’s own way of writing is read', () => {
    const back = readPat(writePat(PATTERNS));
    expect(back.map((p) => p.name)).toEqual(PATTERNS.map((p) => p.name));
    expect(back.find((p) => p.name === 'Solid')?.lines).toEqual([]);
    expect(back.find((p) => p.name === 'Bricks')).toEqual(PATTERNS.find((p) => p.name === 'Bricks'));
    const [ansi] = readPat(';; a remark\n*ANSI32, Steel\n45, 0,0, 0,.375\n45, .176776695,0, 0,.375 ; second\n\n');
    expect(ansi).toEqual({
      name: 'ANSI32',
      description: 'Steel',
      lines: [
        { angle: 45, base: [0, 0], offset: [0, 0.375], dashes: [] },
        { angle: 45, base: [0.176776695, 0], offset: [0, 0.375], dashes: [] },
      ],
    });
    expect(() => readPat('nothing')).toThrow(/holds no hatch patterns/);
  });
  it('are read into the model, hatch with, and go out to DXF and back with every line where it was', async () => {
    const d = desk();
    d.host.files.push(new File(['*WAVES, by hand\n0, 0,0, .5,1, 1,-1\n30, .25,.5, 0,2\n'], 'waves.pat'));
    await d.type('HatchPatterns Import', 'HatchPatterns Current WAVES', 'Rectangle 0,0,0 10,10,0', 'Hatch last Enter WAVES 20 1.5');
    expect(d.session.log.join('\n')).toMatch(/1 pattern read from waves\.pat: WAVES\./);
    const hatch = d.objects('note')[0]?.note as Extract<Note, { type: 'hatch' }>;
    expect(hatch).toMatchObject({ pattern: 'WAVES', spacing: 1.5 });
    expect(hatch.angle).toBeCloseTo((20 * Math.PI) / 180, 12);
    const before = noteLook(hatch).lines.slice(1);
    expect(before.length).toBeGreaterThan(20);
    const text = String((await exportAs(d.session, 'dxf', d.objects('note'))).data);
    expect(text).toMatch(/HATCH/);
    const back = fromDxf(new TextEncoder().encode(text), 1);
    expect(back.patterns).toHaveLength(1);
    setHatchPatterns(back.patterns);
    const came = back.objects.find((o) => o.note?.type === 'hatch')?.note as Note;
    const after = noteLook(came).lines.slice(1);
    const key = (l: readonly Vec3[]) =>
      [...l]
        .map((p) =>
          p
            .slice(0, 2)
            .map((v) => (Math.round(v * 1e4) / 1e4 + 0).toFixed(3))
            .join(),
        )
        .sort()
        .join(' ');
    expect(after.map(key).sort()).toEqual(before.map(key).sort());
    // A pattern in use stays; one that is not goes.
    await expect(d.type('HatchPatterns Delete WAVES')).rejects.toThrow(/1 hatch uses WAVES/);
    await d.type('Delete last Enter', 'SelAll', 'Delete', 'HatchPatterns Delete WAVES');
    expect(allPatterns().some((p) => p.name === 'WAVES')).toBe(false);
  });
  it('keep a solid hatch solid through DXF', async () => {
    const d = desk();
    await d.type('Rectangle 0,0,0 10,10,0', 'Hatch last Enter Solid');
    const back = fromDxf(new TextEncoder().encode(String((await exportAs(d.session, 'dxf', d.objects('note'))).data)), 1);
    expect(back.objects.find((o) => o.note?.type === 'hatch')?.note).toMatchObject({ pattern: 'Solid' });
    expect(back.patterns).toBeUndefined();
  });
});

describe('annotation styles', () => {
  const styled = (part: Partial<NoteStyle>): Note => {
    setNoteStyles([{ name: 'Mine', height: 2, arrow: 'Arrow', arrowSize: 1, places: 2, font: 'Sans', ...part }]);
    return { type: 'linear', a: [0, 0, 0], b: [50, 0, 0], line: [0, 10, 0], plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, axis: 'aligned', height: 2, style: 'Mine' };
  };
  it('write lengths as decimals, fractions, or feet and inches, and by a factor', () => {
    expect(fraction(3.625, 3)).toBe('3 5/8');
    expect(fraction(0.5, 1)).toBe('1/2');
    expect(fraction(-2, 3)).toBe('-2');
    expect(fraction(0.01, 2)).toBe('0');
    expect(noteText(styled({ factor: 0.1 }))).toBe('5');
    expect(noteText(styled({ format: 'Fractional', factor: 1 / 8, places: 2 }))).toBe('6 1/4');
    expect(noteText(styled({ format: 'Feet', places: 1 }))).toBe(`4'-2"`);
  });
  it('set how far lines run and keep off, the gap, the scale and where the words stand', () => {
    const ends = (n: Note) => noteLook(n).lines[0] as Vec3[];
    expect(ends(styled({})).map((p) => p[1])).toEqual([0.8, 11]);
    expect(ends(styled({ offset: 1, extend: 2 })).map((p) => p[1])).toEqual([2, 14]);
    expect(noteLook(styled({})).labels[0]?.at).toEqual([25, 11.8, 0]);
    expect(noteLook(styled({ gap: 1 })).labels[0]?.at).toEqual([25, 13, 0]);
    expect(noteLook(styled({ scale: 2 })).labels[0]).toMatchObject({ size: 4, at: [25, 13.6, 0] });
    const inLine = noteLook(styled({ align: 'InLine' }));
    expect(inLine.labels[0]?.at).toEqual([25, 10, 0]);
    // Two stretches of the dimension line, with room for the words between.
    expect(inLine.lines.filter((l) => l.length === 2 && l.every((p) => Math.abs(p[1] - 10) < 1e-9))).toHaveLength(2);
    const upright: Note = { ...(styled({ align: 'Horizontal' }) as Extract<Note, { type: 'linear' }>), b: [0, 50, 0], line: [-10, 0, 0] };
    expect(noteLook(upright).labels[0]?.x).toEqual([1, 0, 0]);
    setNoteStyles([]);
  });
});

describe('pens on paper', () => {
  it('draw each object with its own colour and thickness, leave out what is not to print, and fill solid hatches', async () => {
    const d = desk();
    await d.type('Box 0,0,0 20,20,0 10', 'Rectangle 30,0,0 50,20,0', 'Hatch last Enter Solid', 'Circle 70,10,0 8', 'MeshSphere 100,10,0 8 UV 12', 'Layout "Sheet 1" A4 Landscape One Top');
    const layout = d.session.doc.layouts[0];
    if (!layout) throw new Error('no layout');
    const plain = await drawLayout(d.session.doc, layout, occt);
    expect(plain.items.some((i) => i.kind === 'path' && i.filled)).toBe(true);
    // The ball hides its own far side: far fewer lines than its faces have.
    const red = { ...d.session.doc, objects: d.session.doc.objects.map((o) => (o.brep ? { ...o, printColour: '#ff0000', printWidth: 1.2 } : o.curve?.degree === 2 ? { ...o, printWidth: -1 } : o)) };
    const sheet = await drawLayout(red, layout, occt);
    const paths = sheet.items.filter((i) => i.kind === 'path');
    expect(paths.some((i) => i.kind === 'path' && i.colour === '#ff0000' && i.width === 1.2)).toBe(true);
    const curves = (s: typeof sheet) => s.items.filter((i) => i.kind === 'path' && i.width === 0.25).length;
    expect(curves(sheet)).toBe(curves(plain) - 1);
    const svg = sheetSvg(sheet);
    expect(svg).toMatch(/stroke="#ff0000"/);
    expect(svg).toMatch(/fill="#000000" stroke="none"\/>/);
    expect(new TextDecoder('latin1').decode((await sheetsPdf([sheet])).slice(0, 5))).toBe('%PDF-');
  });
});

describe('materials with more pictures', () => {
  it('go to the renderer under names of their own, with the pictures in the script', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 5');
    const image = { id: 'p1', name: 'grain', mime: 'image/png', data: 'AAAA', width: 1, height: 1 };
    d.session.setDoc((m) => ({ ...m, images: [image], objects: m.objects.map((o) => ({ ...o, material: { colour: '#886644', metal: 0, rough: 0.5, bump: 'p1', around: 'p1' } })) }));
    const job = await renderJob(d.session.doc, d.objects(), d.host.view.camera(), DEFAULT_RENDER);
    const cfg = JSON.parse(/CFG = json\.loads\(r'''(.*?)'''\)/s.exec(job.script)?.[1] ?? '{}') as { dress: Record<string, { bump: { data: string } | null; clear: unknown }> };
    expect(cfg.dress['Dressed 1']).toMatchObject({ bump: { id: 'p1', data: 'AAAA' }, clear: null, around: { mime: 'image/png' } });
    const glb = new TextDecoder().decode(job.glb);
    expect(glb).toContain('"name":"Dressed 1"');
    expect(glb).toContain('TEXCOORD_0');
    expect(blenderScript(d.host.view.camera(), DEFAULT_RENDER, 1, null)).toContain('"dress":{}');
  });
});
