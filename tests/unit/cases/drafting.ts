import { curveLength, type NurbsCurve } from '../../../src/lib/nurbs/core';
import type { ModelObject } from '../../../src/lib/nurbs/model';
import { lookOf } from '../../../src/lib/nurbs/model';
import { type Note, noteMeasure, noteText } from '../../../src/lib/nurbs/notes';
import { both, type Case, c, count, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const n = (d: D): Note => d.objects('note').at(-1)?.note as Note;
const measures =
  (v: number, tol = 1e-6) =>
  (d: D): boolean =>
    Math.abs((noteMeasure(n(d)) ?? Number.NaN) - v) < tol;
const reads =
  (text: string) =>
  (d: D): boolean =>
    noteText(n(d)) === text;
const BOX = ['Box 0,0,0 10,10,0 5'];
const CIRCLE = ['Circle 0,0,0 5'];
const top = (objs: ModelObject[]): number => Math.max(...objs.flatMap((o) => o.curve?.points.map((p) => p[1]) ?? []));

export const DRAFTING_CASES: readonly Case[] = [
  c(
    'Text',
    'Text 1,2,0 "Two words" 3',
    both(
      count('note', 1),
      where(reads('Two words')),
      where((d) => d.session.values.textheight === 3),
    ),
  ),
  c(
    'Dot',
    'Dot 1,1,0 A',
    where((d) => n(d).type === 'dot' && reads('A')(d)),
  ),
  c(
    'Leader',
    'Leader 0,0,0 5,5,0 10,5,0 Enter "See note"',
    where((d) => n(d).type === 'leader' && reads('See note')(d)),
  ),
  c('Dim', 'Dim 0,0,0 10,5,0 5,9,0', both(where(measures(10)), where(reads('10')))),
  c('Dim', 'Dim 0,0,0 10,5,0 14,2,0', where(measures(5))),
  c('DimAligned', 'DimAligned 0,0,0 3,4,0 0,5,0', where(measures(5))),
  c('DimRotated', 'DimRotated 0,0,0 10,0,0 45 5,5,0', where(measures(10 * Math.SQRT1_2))),
  c('DimAngle', 'DimAngle 0,0,0 10,0,0 0,10,0 5,5,0', both(where(measures(90)), where(reads('90°')))),
  c('DimRadius', 'DimRadius last;5,0,0 8,3,0', both(where(measures(5)), where(reads('R5'))), CIRCLE),
  c('DimDiameter', 'DimDiameter last;5,0,0 8,3,0', both(where(measures(10)), where(reads('Ø10'))), CIRCLE),
  c(
    'DimOrdinate',
    'DimOrdinate X 7,3,0 7,8,0',
    both(
      where(reads('7')),
      where((d) => n(d).type === 'ordinate'),
    ),
  ),
  c('DimOrdinate', 'DimOrdinate Y 7,3,0 12,3,0', both(where(reads('3')), where(measures(3)))),
  c('DimCurveLength', 'DimCurveLength last 5,2,0', both(count('note', 1), said(/L = 10 mm/)), ['Line 0,0,0 10,0,0']),
  c('DimArea', 'DimArea last 0,0,0', said(/A = 78\.54 mm²/), CIRCLE),
  c('DimVolume', 'DimVolume last 0,0,8', said(/V = 500 mm³/), BOX),
  // A centre mark is one annotation: a cross and four lines out past the rim, drawn in the centre linetype.
  c(
    'Centermark',
    'Centermark last Enter',
    both(
      count('note', 1),
      where((d) => {
        const m = n(d);
        return m.type === 'centermark' && d.last().linetype === 'Center' && Math.abs(m.radius - 5) < 1e-9 && lookOf(d.last()).lines.length === 6;
      }),
    ),
    CIRCLE,
  ),
  c(
    'Hatch',
    'Hatch all Enter Lines 45 1',
    where((d) => {
      const h = n(d);
      return h.type === 'hatch' && h.loops.length === 2 && h.pattern === 'Lines';
    }),
    [...CIRCLE, 'Circle 0,0,0 2'],
  ),
  c(
    'HatchScale',
    ['Hatch #1 Enter Cross 0 1', 'HatchScale last Enter 2 30'],
    where((d) => {
      const h = n(d);
      return h.type === 'hatch' && h.spacing === 2 && Math.abs((h.angle ?? 0) - Math.PI / 6) < 1e-9;
    }),
    CIRCLE,
  ),
  c(
    'ScaleTextHeight',
    'ScaleTextHeight last Enter 2',
    where((d) => {
      const t = n(d);
      return t.type === 'text' && t.height === 6;
    }),
    ['Text 0,0,0 Hello 3'],
  ),
  c('FindText', 'FindText ELL', both(selected(1), said(/1 found/)), ['Text 0,0,0 Hello 3', 'Dot 5,5,0 B']),
  c('ConvertDots', 'ConvertDots all Enter Points', both(count('point', 1), count('note', 0)), ['Dot 5,5,0 B']),
  c(
    'ConvertDots',
    'ConvertDots all Enter Text',
    where((d) => n(d).type === 'text'),
    ['Dot 5,5,0 B'],
  ),
  c(
    'TextObject',
    'TextObject 0,0,0 A8 10 Curves',
    both(
      count('curve', 5),
      said(/"A8" in JetBrains Mono/),
      where((d) => Math.abs(top(d.objects('curve')) - 10) < 0.35),
    ),
  ),
  c(
    'TextObject',
    'TextObject 0,0,0 I 10 Solids 2',
    where((d) => d.objects('brep').length === 1 && d.last().brep?.solid === true && (d.last().brep?.volume ?? 0) > 10),
  ),
  c(
    'TextObject',
    'TextObject 0,0,0 O 10 Surfaces',
    where((d) => d.objects('brep').length === 1 && d.last().brep?.solid === false && d.last().brep?.faces === 1),
  ),
  c(
    'Make2D',
    'Make2D all Enter',
    both(
      said(/9 visible and 3 hidden curves/),
      where((d) => d.session.doc.layers.some((l) => l.name === 'Make2D hidden' && l.linetype === 'Hidden') && d.objects('curve').every((o) => o.curve?.points.every((p) => Math.abs(p[2]) < 1e-9))),
    ),
    BOX,
  ),
  c(
    'Section',
    'Section all Enter 5,-5,0 5,15,0 Enter',
    both(
      said(/1 section curve\./),
      where((d) => Math.abs(curveLength(d.last().curve as NurbsCurve) - 30) < 1e-6),
    ),
    BOX,
  ),
  c('Contour', 'Contour last Enter w0,0,-2.5 w0,0,1 1', both(count('curve', 6), said(/6 contour curves on 6 planes/)), ['Sphere 0,0,0 3']),
  c(
    'Silhouette',
    'Silhouette last Enter',
    where((d) => {
      const total = d.objects('curve').reduce((s, o) => s + curveLength(o.curve as NurbsCurve), 0);
      return Math.abs(total - 6 * Math.PI) < 1;
    }),
    ['Sphere 0,0,0 3'],
  ),
  c(
    'ClippingPlane',
    'ClippingPlane 0,0,0 10,6,0',
    where((d) => d.last().clip?.size === 10 && d.last().clip?.plane.o[0] === 5),
  ),
  c(
    'DisableClippingPlane',
    'DisableClippingPlane all Enter',
    where((d) => d.last().hidden === true),
    ['ClippingPlane 0,0,0 10,6,0'],
  ),
  c(
    'EnableClippingPlane',
    ['DisableClippingPlane all Enter', 'EnableClippingPlane'],
    both(
      said(/1 enabled/),
      where((d) => d.last().hidden === false),
    ),
    ['ClippingPlane 0,0,0 10,6,0'],
  ),
];
