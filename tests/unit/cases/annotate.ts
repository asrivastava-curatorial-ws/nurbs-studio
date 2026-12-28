/** Cases for annotate.ts: annotation styles, words, arrowheads, details of layouts, sheets, and blocks. */
import { expect } from 'vitest';
import type { Vec3 } from '../../../src/lib/nurbs/core';
import { blockNamed, boundsOf, lookOf, type ModelObject } from '../../../src/lib/nurbs/model';
import { type Note, noteLook, noteText } from '../../../src/lib/nurbs/notes';
import { occt } from '../../../src/lib/nurbs/occt';
import { gripPoints } from '../../../src/studio/grips';
import { drawLayout, sheetSvg, sheetsPdf } from '../../../src/studio/layout-draw';
import { desk } from '../helpers';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const note = (d: D, i = -1): Note => d.objects('note').at(i)?.note as Note;
const doc = (d: D) => d.session.doc;
const layout = (d: D) => doc(d).layouts[0] as NonNullable<ReturnType<typeof doc>['layouts'][number]>;
const DIM = ['Dim 0,0,0 10,0,0 5,4,0'];
const BLOCK = ['Box 0,0,0 100,60,0 40'];
const SHEET = [...BLOCK, 'Layout "Sheet 1" A3 Landscape Four'];
const ONE = [...BLOCK, 'Layout Plan A4 Upright One Top'];
const LEG = ['Box 0,0,0 2,2,0 2', 'Block last Enter 0,0,0 Leg'];
const TAG = ['Box 0,0,0 2,2,0 2', 'Text 0,3,0 Oak 1', 'ConvertTextToBlockAttribute last Enter Wood "Which wood"', 'Block all Enter 0,0,0 Leg'];
const near = (a: readonly number[] | undefined, b: readonly number[], tol = 1e-6) => a?.every((v, i) => Math.abs(v - (b[i] as number)) < tol) === true;
/** Hands the session a model file made in another session by the lines given. */
const withFile = (k: Case, lines: readonly string[], name: string): Case => ({
  ...k,
  before: async (d) => {
    const other = desk();
    await other.type(...lines);
    d.host.files.push(new File([JSON.stringify(other.session.doc)], name));
  },
});

export const ANNOTATE_CASES: readonly Case[] = [
  /* -- styles -- */
  c('AnnotationStyles', 'AnnotationStyles List', said(/Default: text 2\.5 high in Sans, arrow arrowheads 1 of the text's height, 2 decimals \(current\)/)),
  c(
    'AnnotationStyles',
    [
      'AnnotationStyles New Big',
      'AnnotationStyles Change Big Height 5',
      'AnnotationStyles Change Big Arrow Tick',
      'AnnotationStyles Change Big Decimals 0',
      'AnnotationStyles Change Big Suffix mm',
      'SetCurrentAnnotationStyle Big',
      'Dim 0,0,0 10.4,0,0 5,4,0',
    ],
    both(
      said(/New annotations are drawn by "Big": text 5 high in Sans, tick arrowheads/),
      where((d) => note(d).style === 'Big' && 'height' in note(d) && (note(d) as { height: number }).height === 5 && noteText(note(d)) === '10mm'),
      // A tick is one stroke, where an arrow is a closed outline of four points.
      where((d) => noteLook(note(d)).lines.filter((l) => l.length === 2).length === 5 && noteLook(note(d)).lines.every((l) => l.length !== 4)),
    ),
    [],
    ['SetCurrentAnnotationStyle'],
  ),
  // Changing a style changes what is drawn by it; a height given by hand is kept.
  c(
    'AnnotationStyles',
    ['AnnotationStyles Change Default Height 4', 'AnnotationStyles Change Default Font Serif'],
    where(
      (d) =>
        (note(d, 0) as { height: number }).height === 9 &&
        (note(d, 1) as { height: number }).height === 4 &&
        noteLook(note(d, 1)).labels[0]?.font === 'Serif' &&
        noteLook(note(d, 0)).labels[0]?.font === 'Serif',
    ),
    [...DIM, 'Text 0,10,0 Tall 9', 'SetCurrentAnnotationStyle Default', 'Dim 0,0,0 10,0,0 5,-4,0', 'Delete #1 Enter'],
  ),
  c(
    'AnnotationStyles',
    ['AnnotationStyles Rename Default Plain', 'AnnotationStyles List'],
    both(
      said(/Plain: text 2\.5 high/),
      where((d) => doc(d).style === 'Plain' && note(d).style === 'Plain'),
    ),
    ['SetCurrentAnnotationStyle Default', ...DIM],
  ),
  c(
    'AnnotationStyles',
    [
      'AnnotationStyles Change Default Scale 2',
      'AnnotationStyles Change Default Align InLine',
      'AnnotationStyles Change Default Format Fractional',
      'AnnotationStyles Change Default Factor 25.4',
      'AnnotationStyles Change Default AngleDecimals 3',
      'AnnotationStyles Change Default LeaderArrow 2',
      'AnnotationStyles Change Default Extension 1',
      'AnnotationStyles Change Default Offset 0.2',
      'AnnotationStyles Change Default Gap 0.6',
    ],
    both(
      said(
        /2 decimals, drawn 2 times as large, 3 decimals for angles, arrowheads of leaders 2, extension lines 1 past, 0\.2 off what is measured, text 0\.6 off the line, lengths times 25\.4, lengths as fractions, text in the line/,
      ),
      where((d) => {
        const s = d.session.doc.styles?.[0];
        return (
          s?.scale === 2 && s.align === 'InLine' && s.format === 'Fractional' && s.factor === 25.4 && s.anglePlaces === 3 && s.leaderArrow === 2 && s.extend === 1 && s.offset === 0.2 && s.gap === 0.6
        );
      }),
    ),
  ),
  refused('AnnotationStyles', 'AnnotationStyles Delete Default', /The last style cannot be deleted/),
  refused('AnnotationStyles', ['AnnotationStyles New Other', 'AnnotationStyles Delete Default'], /1 annotation is drawn by "Default"/, DIM),
  c(
    'SetCurrentAnnotationStyle',
    ['SetCurrentAnnotationStyle Default', 'Text 0,0,0 Hello 2.5'],
    where((d) => doc(d).style === 'Default' && note(d).style === 'Default' && doc(d).styles?.length === 1),
  ),
  c(
    'DupAnnotationStyle',
    ['DupAnnotationStyle Default "Default 1"', 'DupAnnotationStyle Default Small'],
    both(
      said(/Style "Small" was made as a copy of "Default"\./),
      where(
        (d) =>
          doc(d)
            .styles?.map((s) => s.name)
            .join() === 'Default,Default 1,Small',
      ),
    ),
    [],
  ),
  refused('DupAnnotationStyle', 'DupAnnotationStyle Default Default', /already/),
  withFile(
    c(
      'ImportAnnotationStyles',
      'ImportAnnotationStyles',
      both(
        said(/1 style brought in from styles\.nurbs\.json: Wide\. 1 name was here already and was left alone\./),
        where((d) => doc(d).styles?.length === 2 && doc(d).styles?.[1]?.arrow === 'Dot'),
      ),
    ),
    ['AnnotationStyles New Wide', 'AnnotationStyles Change Wide Arrow Dot'],
    'styles.nurbs.json',
  ),
  withFile(c('ImportAnnotationStyles', 'ImportAnnotationStyles', said(/plain\.nurbs\.json holds no annotation styles\./)), ['Line 0,0,0 1,0,0'], 'plain.nurbs.json'),
  c('SelAnnotationStyle', 'SelAnnotationStyle Big', both(said(/1 annotation of style Big added to the selection\./), selected(1)), [
    ...DIM,
    'AnnotationStyles New Big',
    'SetCurrentAnnotationStyle Big',
    'Text 0,9,0 Hello 3',
    'SelNone',
  ]),
  c('SelAnnotationStyle', 'SelAnnotationStyle Default', selected(1), [...DIM, 'AnnotationStyles New Big', 'SetCurrentAnnotationStyle Big', 'Text 0,9,0 Hello 3', 'SelNone']),

  /* -- dimensions -- */
  // A dimension is taken hold of by its three points and by its words; moved, the words stay where they were put.
  c(
    'DimRecenterText',
    ['SelControlPoint #1 3', 'Move 0,0,0 20,0,0', 'SelNone', 'DimRecenterText #1 Enter'],
    both(
      said(/The text of 1 dimension was put back\./),
      where((d) => (note(d) as { textAt?: Vec3 }).textAt === undefined && near(noteLook(note(d)).labels[0]?.at, [5, 6.25, 0])),
    ),
    DIM,
  ),
  c(
    'DimRecenterText',
    ['SelControlPoint #1 3', 'Move 0,0,0 20,0,0'],
    where((d) => near((note(d) as { textAt?: Vec3 }).textAt, [25, 6.25, 0]) && near(noteLook(note(d)).labels[0]?.at, [25, 6.25, 0]) && gripPoints(d.last())?.length === 4),
    DIM,
  ),
  c('DimRecenterText', 'DimRecenterText #1 Enter', said(/None of those has text that was moved\./), DIM),
  // Two faces of a box meet square; a wedge cut at 30° reads 30.
  c(
    'DimCreaseAngle',
    'DimCreaseAngle #1;5,5,10 #1;10,5,5 Enter',
    both(
      said(/The faces meet at 90°\./),
      where((d) => note(d).type === 'angle' && noteText(note(d)) === '90°'),
    ),
    ['Box 0,0,0 10,10,0 10'],
  ),
  c(
    'DimCreaseAngle',
    'DimCreaseAngle #1;5,5,0 #2;5,5,2.886751 w8,5,1',
    both(
      said(/The faces meet at 30°\./),
      where((d) => noteText(note(d)) === '30°' && near((note(d) as { center: Vec3 }).center, [0, 5, 0], 1e-4)),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt 0,0,0 w10,0,5.773503 w10,10,5.773503 0,10,0'],
  ),
  refused('DimCreaseAngle', 'DimCreaseAngle #1;5,5,0 #2;5,5,4 Enter', /parallel/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt w0,0,4 w10,0,4 w10,10,4 w0,10,4']),
  c('SelDimCentermark', 'SelDimCentermark', both(said(/1 centre mark added to the selection\./), selected(1)), ['Circle 0,0,0 5', 'Centermark last Enter', 'SelNone']),
  c('SelDimOrdinate', 'SelDimOrdinate', both(said(/2 ordinate dimensions added/), selected(2)), ['DimOrdinate X 7,3,0 7,8,0', 'DimOrdinate Y 7,3,0 12,3,0', ...DIM, 'SelNone']),
  c('SelDimOrdinate', 'SelDimOrdinate', both(said(/There are no ordinate dimensions to select\./), selected(0)), [...DIM, 'SelNone']),
  c('SelDimOverride', 'SelDimOverride', both(said(/2 annotations with settings of their own added/), selected(2)), [
    'SetCurrentAnnotationStyle Default',
    ...DIM,
    'Text 0,9,0 Tall 7',
    'Text 0,20,0 Plain 2.5',
    'Text 0,30,0 Loud 2.5',
    'RTextEdit last Loud Sans Yes No No 2.5',
    'SelNone',
  ]),
  {
    ...c('SelDimTextOverride', 'SelDimTextOverride', both(said(/1 dimension with text of its own added/), selected(1)), [...DIM, 'Dim 0,0,0 10,0,0 5,-4,0', 'SelNone']),
    // The second dimension is given words of its own, as the properties panel does.
    before: (d) => {
      const o = d.objects('note').at(-1) as ModelObject;
      d.session.setDoc((doc0) => ({ ...doc0, objects: doc0.objects.map((x) => (x.id === o.id ? { ...x, note: { ...(x.note as Note), text: 'about <>' } as Note } : x)) }));
    },
  },

  /* -- words -- */
  c('SelFontUse', 'SelFontUse Serif', both(said(/1 annotation in Serif added/), selected(1)), ['Text 0,0,0 One 2', 'Text 0,5,0 Two 2', 'RTextEdit last Two Serif No No No 2', 'SelNone']),
  c('SelFontUse', 'SelFontUse Sans', selected(1), ['Text 0,0,0 One 2', 'Text 0,5,0 Two 2', 'RTextEdit last Two Serif No No No 2', 'SelNone']),
  c(
    'RTextEdit',
    'RTextEdit last "New words" Mono Yes Yes Yes 4',
    both(
      said(/The text now reads "New words", in Mono, bold, italic, underlined, 4 high\./),
      where((d) => {
        const l = noteLook(note(d)).labels[0];
        return l?.text === 'New words' && l.font === 'Mono' && l.bold === true && l.italic === true && l.underline === true && l.size === 4;
      }),
    ),
    ['Text 0,0,0 Old 2'],
  ),
  refused('RTextEdit', 'RTextEdit last x Sans No No No 2', /That is not a text/, DIM),
  c(
    'RLeaderEdit',
    'RLeaderEdit last "See drawing 2" Serif No Yes No 3',
    where((d) => note(d).type === 'leader' && noteText(note(d)) === 'See drawing 2' && note(d).font === 'Serif' && note(d).italic === true && note(d).bold === undefined),
    ['Leader 0,0,0 5,5,0 10,5,0 Enter "See note"'],
  ),
  c(
    'Arrowhead',
    'Arrowhead last Enter Both 2',
    both(
      said(/1 curve given arrowheads at both ends, 2 long\./),
      where((d) => {
        const lines = lookOf(d.last()).lines;
        // The curve, then a head of two strokes at each end, its tip on the end and its barbs 2 back.
        const barbs = (l: Vec3[] | undefined) => [l?.[0], l?.[2]].map((p) => `${p?.[0]},${Math.abs(p?.[1] ?? 9)},${p?.[2]}`).join(' ');
        return lines.length === 3 && near(lines[1]?.[1], [0, 0, 0]) && near(lines[2]?.[1], [10, 0, 0]) && barbs(lines[1]) === '2,0.5,0 2,0.5,0' && barbs(lines[2]) === '8,0.5,0 8,0.5,0';
      }),
    ),
    ['Line 0,0,0 10,0,0'],
  ),
  c(
    'Arrowhead',
    ['Arrowhead last Enter End 1', 'Arrowhead last Enter None'],
    both(
      said(/1 curve left without arrowheads\./),
      where((d) => d.last().arrows === undefined && lookOf(d.last()).lines.length === 1),
    ),
    ['Line 0,0,0 10,0,0'],
  ),
  // A square of 10 hatched level at a spacing of 4: lines at y = 0, 4, 8; with the base at y = 1 they are at 1, 5, 9.
  c(
    'HatchBase',
    'HatchBase last Enter 3,1,0',
    both(
      said(/The pattern of 1 hatch now passes through 3, 1, 0\./),
      where((d) => {
        const ys = noteLook(note(d))
          .lines.filter((l) => l.length === 2)
          .map((l) => (l[0] as Vec3)[1])
          .sort((a, b) => a - b);
        return ys.length === 3 && near(ys, [1, 5, 9]);
      }),
    ),
    ['Rectangle 0,0,0 10,10,0', 'Hatch last Enter Lines 0 4'],
  ),
  refused('HatchBase', 'HatchBase last Enter 0,0,0', /None of those is a hatch/, DIM),

  /* -- details and sheets -- */
  c(
    'SelDetail',
    'SelDetail',
    both(
      said(/4 details of Sheet 1 picked: 1:Top, 2:Isometric, 3:Front, 4:Right\./),
      where((d) => d.session.recall<string[]>('details')?.length === 4),
    ),
    SHEET,
  ),
  // Left out of the top view, the peg is still drawn in the three others.
  c(
    'HideInDetail',
    'HideInDetail 1:Top #2 Enter',
    both(said(/1 object left out of 1:Top on Sheet 1\./), async (d) => {
      expect(layout(d).details[0]?.hiddenObjects).toEqual([d.objects()[1]?.id]);
      const before = await drawLayout({ ...doc(d), layouts: [] }, { ...layout(d), details: layout(d).details.map((x) => ({ ...x, hiddenObjects: [] })) }, occt);
      const after = await drawLayout(doc(d), layout(d), occt);
      const strokes = (s: typeof after, i: number) =>
        s.items
          .filter((it) => it.kind === 'path' && it.clip?.join() === [layout(d).details[i]?.x, layout(d).details[i]?.y, layout(d).details[i]?.w, layout(d).details[i]?.h].join())
          .reduce((sum, it) => sum + (it.kind === 'path' ? it.d.length : 0), 0);
      expect(strokes(after, 0)).toBeLessThan(strokes(before, 0));
      expect(strokes(after, 2)).toBe(strokes(before, 2));
    }),
    [...SHEET, 'Cylinder 50,30,40 10 20'],
  ),
  c(
    'ShowInDetail',
    ['HideInDetail 1:Top all Enter', 'ShowInDetail 1:Top'],
    both(
      said(/2 objects shown again in 1:Top\./),
      where((d) => layout(d).details[0]?.hiddenObjects === undefined),
    ),
    [...SHEET, 'Cylinder 50,30,40 10 20'],
  ),
  c('ShowInDetail', 'ShowInDetail 2:Isometric', said(/No objects are left out of that detail\./), SHEET),
  c(
    'ShowSelectedInDetail',
    ['HideInDetail 3:Front all Enter', 'ShowSelectedInDetail 3:Front #1 Enter'],
    both(
      said(/1 object shown again in 3:Front; 1 object still left out\./),
      where((d) => layout(d).details[2]?.hiddenObjects?.join() === d.objects()[1]?.id),
    ),
    [...SHEET, 'Cylinder 50,30,40 10 20'],
  ),
  c(
    'HideLayersInDetail',
    'HideLayersInDetail Notes',
    both(said(/Notes left out of 1:Top on Plan\./), async (d) => {
      expect(layout(d).details[0]?.hiddenLayers).toEqual(['Notes']);
      const sheet = await drawLayout(doc(d), layout(d), occt);
      expect(sheet.items.some((it) => it.kind === 'text' && it.text === 'Remark')).toBe(false);
    }),
    [...ONE, 'Layer New Notes', 'Text 10,10,0 Remark 5'],
  ),
  refused('HideLayersInDetail', 'HideLayersInDetail Nowhere', /There is no layer called "Nowhere"/, ONE),
  c(
    'ShowLayersInDetail',
    ['HideLayersInDetail Notes', 'ShowLayersInDetail All'],
    both(said(/Notes shown again in 1:Top\./), async (d) => {
      expect(layout(d).details[0]?.hiddenLayers).toBeUndefined();
      const sheet = await drawLayout(doc(d), layout(d), occt);
      expect(sheet.items.some((it) => it.kind === 'text' && it.text === 'Remark')).toBe(true);
    }),
    [...ONE, 'Layer New Notes', 'Text 10,10,0 Remark 5'],
  ),
  // On A4 upright one top view of the block 100 by 60 fits at 1:1 (so a millimetre of sheet is one of model), centred on the sheet.
  c(
    'ChangeSpace',
    'ChangeSpace ToLayout #2 Enter',
    both(said(/1 object moved from the model on to Plan, at 1 of its size\./), async (d) => {
      expect(d.objects('curve')).toHaveLength(0);
      const on = layout(d).objects ?? [];
      expect(on).toHaveLength(1);
      // The model's middle (50, 30) falls at the middle of the detail; the line ran from the model's origin 20 along x.
      const det = layout(d).details[0] as { x: number; y: number; w: number; h: number; scale: number };
      const cx = det.x + det.w / 2;
      const cy = 297 - (det.y + det.h / 2);
      const k = 1 / det.scale;
      expect(near(on[0]?.curve?.points[0], [cx - 50 * k, cy - 30 * k, -20 * k], 1e-6)).toBe(true);
      expect(near(on[0]?.curve?.points[1], [cx - 30 * k, cy - 30 * k, -20 * k], 1e-6)).toBe(true);
      const sheet = await drawLayout(doc(d), layout(d), occt);
      expect(sheet.items.some((it) => it.kind === 'path' && it.y === 297 && it.scale === 1 && it.d.startsWith('M'))).toBe(true);
    }),
    [...ONE, 'Line 0,0,0 20,0,0'],
  ),
  // There and back again: the line is where it was (at the height the detail's plane lies at).
  c(
    'ChangeSpace',
    ['ChangeSpace ToLayout #2 Enter', 'ChangeSpace ToModel All'],
    both(
      said(/1 object moved from Plan into the model, at true size\./),
      where((d) => (layout(d).objects ?? []).length === 0 && near(d.last().curve?.points[0], [0, 0, 0], 1e-6) && near(d.last().curve?.points[1], [20, 0, 0], 1e-6)),
    ),
    [...ONE, 'Line 0,0,0 20,0,0'],
  ),
  refused('ChangeSpace', 'ChangeSpace ToModel All', /Nothing is drawn on Plan itself/, ONE),

  /* -- blocks -- */
  c(
    'ConvertTextToBlockAttribute',
    'ConvertTextToBlockAttribute last Enter Wood "Which wood"',
    both(
      said(/1 text made an attribute: Wood\./),
      where((d) => (note(d) as { attr?: { key: string; prompt: string } }).attr?.key === 'Wood' && (note(d) as { attr?: { prompt: string } }).attr?.prompt === 'Which wood'),
    ),
    ['Text 0,3,0 Oak 1'],
  ),
  // Each instance writes its own word where the block has the attribute; one that says nothing reads the block's.
  c(
    'ConvertTextToBlockAttribute',
    ['Insert Leg 10,0,0 1 0', 'SetUserText last Enter Wood Ash'],
    where((d) => {
      const [first, second] = d.objects('instance');
      return first?.user?.Wood === 'Oak' && lookOf(first).labels?.[0]?.text === 'Oak' && second?.user?.Wood === 'Ash' && lookOf(second as ModelObject).labels?.[0]?.text === 'Ash';
    }),
    TAG,
  ),
  c(
    'AddMissingBlockAttributeKeys',
    'AddMissingBlockAttributeKeys',
    both(
      said(/1 key added to 1 instance\./),
      where((d) => d.objects('instance')[0]?.user?.Wood === 'Oak'),
    ),
    // The block is made before its text becomes an attribute, so its first instance lacks the key.
    ['Box 0,0,0 2,2,0 2', 'Text 0,3,0 Oak 1', 'Block all Enter 0,0,0 Leg', 'BlockEdit #1', 'ConvertTextToBlockAttribute last Enter Wood "Which wood"', 'BlockEdit Done'],
  ),
  c('AddMissingBlockAttributeKeys', ['AddMissingBlockAttributeKeys', 'AddMissingBlockAttributeKeys'], said(/Every instance has the keys its block asks for\./), TAG),
  c('AddMissingBlockAttributeKeys', 'AddMissingBlockAttributeKeys', said(/There are no block instances in the model\./)),
  // The sphere stands at 20 in the world and the instance at 10, so in the block the sphere stands at 10; every instance shows it.
  c(
    'AddObjectsToBlock',
    'AddObjectsToBlock #2 Enter #1',
    both(
      said(/1 object added to block "Leg", which now has 2\./),
      count('instance', 2),
      count('brep', 0),
      where((d) => {
        const b = blockNamed('Leg');
        const box = b?.objects[1] ? boundsOf([b.objects[1]]) : null;
        const far = boundsOf([d.objects('instance')[1] as ModelObject]);
        return b?.objects.length === 2 && box !== null && Math.abs(box.min[0] - 9) < 0.01 && Math.abs(box.max[0] - 11) < 0.01 && far !== null && Math.abs(far.max[0] - 61) < 0.01;
      }),
    ),
    [...LEG, 'Move last Enter 0,0,0 10,0,0', 'Sphere 20,0,0 1', 'Insert Leg 50,0,0 1 0'],
  ),
  refused('AddObjectsToBlock', 'AddObjectsToBlock #2 Enter #1', /A block cannot be put inside itself/, [...LEG, 'Insert Leg 50,0,0 1 0']),
  // Opened, changed and closed: the block is 2 by 2 by 2 moved 5 up, and both instances show it.
  c(
    'BlockEdit',
    ['BlockEdit #1', 'Move last Enter 0,0,0 0,0,5', 'BlockEdit Done'],
    both(
      said(/Block "Leg" is open: its 1 object is in the model to change[\s\S]*Block "Leg" now has 1 object; 2 instances show the change\./),
      where((d) => {
        const b = blockNamed('Leg');
        const z = (o: ModelObject) =>
          Math.min(
            ...lookOf(o)
              .lines.flat()
              .map((p) => p[2]),
          );
        return doc(d).blockEdit === undefined && d.objects('brep').length === 0 && d.objects('instance').every((o) => !o.hidden && Math.abs(z(o) - 5) < 1e-6) && b?.objects.length === 1;
      }),
    ),
    [...LEG, 'Insert Leg 50,0,0 1 0'],
  ),
  c(
    'BlockEdit',
    ['BlockEdit #1', 'Move last Enter 0,0,0 0,0,5', 'BlockEdit Cancel'],
    both(
      said(/Block "Leg" was closed as it was\./),
      where(
        (d) =>
          doc(d).blockEdit === undefined &&
          d.objects().length === 1 &&
          !d.objects()[0]?.hidden &&
          Math.abs(
            Math.min(
              ...lookOf(d.objects()[0] as ModelObject)
                .lines.flat()
                .map((p) => p[2]),
            ),
          ) < 1e-9,
      ),
    ),
    LEG,
  ),
  c(
    'BlockEdit',
    ['BlockEdit #1', 'Sphere 1,1,3 1', 'BlockEdit Add last Enter', 'BlockEdit Done'],
    both(
      said(/The block will have 2 objects when it is closed\.[\s\S]*Block "Leg" now has 2 objects; 1 instance shows the change\./),
      where((d) => blockNamed('Leg')?.objects.length === 2 && d.objects().length === 1),
    ),
    LEG,
  ),
  c(
    'BlockEdit',
    ['BlockEdit #1', 'BlockEdit Remove last Enter', 'BlockEdit Cancel'],
    where((d) => d.objects('brep').length === 1 && d.objects('instance').length === 1 && blockNamed('Leg')?.objects.length === 1),
    LEG,
  ),
  // A model file placed as a linked block: the block is named after its file and remembers it.
  withFile(
    c(
      'Insert',
      'Insert File 100,0,0 1 0',
      both(
        said(/part\.nurbs\.json was read as the linked block "part": 2 objects\./),
        where((d) => {
          const b = blockNamed('part');
          // The file's base point was set to 5,0,0, so that point of it lands on the insertion point.
          const xs = lookOf(d.last())
            .lines.flat()
            .map((p) => p[0]);
          return b?.link?.file === 'part.nurbs.json' && b.objects.length === 2 && near(b.base, [5, 0, 0]) && Math.abs(Math.min(...xs) - 95) < 1e-6;
        }),
      ),
      [],
      ['ModelBasepoint'],
    ),
    ['Line 0,0,0 10,0,0', 'Circle 5,0,0 2', 'ModelBasepoint 5,0,0'],
    'part.nurbs.json',
  ),
  {
    ...c(
      'BlockManager',
      ['Insert File 0,0,0 1 0', 'BlockManager Update part'],
      both(
        said(/"part" was read again from part\.nurbs\.json: 1 object; 1 instance follows\./),
        where(() => blockNamed('part')?.objects.length === 1),
      ),
    ),
    // The file as it first was, and as it is when read again.
    before: async (d) => {
      for (const lines of [['Line 0,0,0 10,0,0', 'Circle 5,0,0 2'], ['Line 0,0,0 10,0,0']]) {
        const other = desk();
        await other.type(...lines);
        d.host.files.push(new File([JSON.stringify(other.session.doc)], 'part.nurbs.json'));
      }
    },
  },
  refused('BlockManager', 'BlockManager Update Leg', /"Leg" is not linked to a file/, LEG),
  withFile(
    c(
      'CopyLinkedBlockDefinition',
      ['Insert File 0,0,0 1 0', 'CopyLinkedBlockDefinition part "part own"'],
      both(
        said(/Block "part own" was made from "part" \(part\.nurbs\.json\); it is kept in this model and follows no file\./),
        where(() => blockNamed('part own')?.link === undefined && blockNamed('part own')?.objects.length === 2 && blockNamed('part')?.link !== undefined),
      ),
    ),
    ['Line 0,0,0 10,0,0', 'Circle 5,0,0 2'],
    'part.nurbs.json',
  ),
  refused('CopyLinkedBlockDefinition', 'CopyLinkedBlockDefinition Leg x', /No block here is linked to a file/, LEG),
  withFile(
    c(
      'ExportLinkedBlocks',
      ['Insert File 0,0,0 1 0', 'ExportLinkedBlocks'],
      both(
        said(/1 linked block saved as a file: part\./),
        where((d) => {
          const f = d.host.saved.at(-1);
          const out = JSON.parse(f?.data as string) as { objects: unknown[]; title: string };
          return f?.name === 'part.nurbs.json' && out.objects.length === 2 && out.title === 'part';
        }),
      ),
    ),
    ['Line 0,0,0 10,0,0', 'Circle 5,0,0 2'],
    'part.nurbs.json',
  ),
  refused('ExportLinkedBlocks', 'ExportLinkedBlocks', /No block here is linked to a file/, LEG),
  // The only instance of the block is deleted: its box is brought back as an ordinary object at the block's base point.
  c(
    'RescueBlockOrphans',
    ['Delete all Enter', 'RescueBlockOrphans'],
    both(
      said(/1 object of 1 block no instance shows \(Leg\) was put on the layer "Rescued"\./),
      count('brep', 1),
      where(
        (d) =>
          d.last().layer === 'Rescued' &&
          doc(d).layers.some((l) => l.name === 'Rescued') &&
          Math.abs(
            Math.min(
              ...lookOf(d.last())
                .lines.flat()
                .map((p) => p[0]),
            ) - 7,
          ) < 1e-6,
      ),
    ),
    ['Box 7,0,0 9,2,0 2', 'Block last Enter 7,0,0 Leg'],
  ),
  c('RescueBlockOrphans', 'RescueBlockOrphans', said(/No orphans: every block is shown by an instance, and every instance has its block\./), LEG),
  {
    ...c(
      'RescueBlockOrphans',
      'RescueBlockOrphans',
      both(
        said(/1 instance of blocks that are gone was taken out\./),
        where((d) => d.objects().length === 0),
      ),
      LEG,
    ),
    // The block is lost from under its instance, as a damaged file can leave things.
    before: (d) => void d.session.setDoc((doc0) => ({ ...doc0, blocks: [] })),
  },
  c(
    'ModelBasepoint',
    ['ModelBasepoint 3,4,0', 'ModelBasepoint Enter'],
    both(
      said(/The model's base point is now 3, 4, 0\.[\s\S]*The model's base point is 3, 4, 0\./),
      where((d) => near(doc(d).basepoint, [3, 4, 0])),
    ),
  ),

  /* -- what is drawn -- */
  // Words keep their face and weight on drawings: SVG names the face, PDF embeds the standard font.
  c(
    'RTextEdit',
    'RTextEdit last Bold Serif Yes No Yes 5',
    async (d) => {
      const sheet = await drawLayout(doc(d), layout(d), occt);
      const word = sheet.items.find((it) => it.kind === 'text' && it.text === 'Bold');
      expect(word && word.kind === 'text' && word.font === 'Serif' && word.bold && word.underline).toBe(true);
      expect(sheetSvg(sheet)).toMatch(/font-family="'Times New Roman', Times, serif" font-weight="bold" text-decoration="underline"[^>]*>Bold</);
      // The PDF carries the standard bold serif face for it, beside the plain one the other words are in.
      const { PDFDocument, PDFDict, PDFName } = await import('pdf-lib');
      const pdf = await PDFDocument.load(await sheetsPdf([sheet]));
      const faces = pdf.context
        .enumerateIndirectObjects()
        .map(([, o]) => (o instanceof PDFDict ? o.get(PDFName.of('BaseFont'))?.toString() : undefined))
        .filter(Boolean);
      expect(faces.sort()).toEqual(['/Helvetica', '/Times-Bold']);
    },
    [...ONE, 'Text 10,10,0 Plain 5'],
  ),
];
