import { expect } from 'vitest';
import { dist, type NurbsSurface, surfaceDomainU, surfaceDomainV, surfaceNormal, surfacePoint, type Vec3 } from '../../../src/lib/nurbs/core';
import type { ModelObject } from '../../../src/lib/nurbs/model';
import { both, brepArea, brepVol, type Case, c, count, lastLen, lengths, near, refused, said, srfArea, where } from './kit';

const PI = Math.PI;
const PLATE = ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'];
const TWO_PLATES = [...PLATE, 'SrfPt 12,0,0 22,0,0 22,10,0 12,10,0'];
const CORNER = [...PLATE, 'SrfPt 0,0,0 10,0,0 10,0,10 0,0,10'];
const RAILS = ['Line 0,0,0 10,0,0', 'Line 0,10,0 10,10,0'];
const DISC_WITH_HOLE = ['Circle 5,5,0 4', 'Circle 5,5,0 2', 'PlanarSrf all Enter'];
const zOf = (d: Parameters<NonNullable<Case['check']>>[0]): number => ((d.objects('surface').at(-1)?.surface?.points[0]?.[0] ?? [0, 0, Number.NaN]) as Vec3)[2];

/** How wide a surface is, across y, where x is so much. */
const widthAt = (s: NurbsSurface, x: number): number => {
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
  const at = (u: number) => {
    let best: Vec3 = [0, 0, 0];
    for (let i = 0; i <= 400; i++) {
      const p = surfacePoint(s, u, v0 + ((v1 - v0) * i) / 400);
      if (i === 0 || Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p;
    }
    return best[1];
  };
  return Math.abs(at(u1) - at(u0));
};
const highest = (s: NurbsSurface): number => {
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
  let z = Number.NEGATIVE_INFINITY;
  for (let i = 0; i <= 60; i++) for (let j = 0; j <= 60; j++) z = Math.max(z, surfacePoint(s, u0 + ((u1 - u0) * i) / 60, v0 + ((v1 - v0) * j) / 60)[2]);
  return z;
};

export const SURFACE_CASES: readonly Case[] = [
  c('Plane', 'Plane 0,0,0 10,5,0', srfArea(50)),
  c('Plane', 'Plane Center 0,0,0 5,2.5,0', srfArea(50)),
  c('Plane', 'Plane 3Point 0,0,0 10,0,0 10,5,0', srfArea(50)),
  c(
    'Plane',
    'Plane Vertical 0,0,0 10,0,0 5',
    both(
      srfArea(50),
      where((d) => Math.abs(zOf(d)) < 1e-9),
    ),
  ),
  c('PlanarSrf', 'PlanarSrf all Enter', both(count('brep', 1), brepArea(21 * PI)), ['Circle 0,0,0 5', 'Circle 0,0,0 2']),
  // History: the filled surface follows its curve.
  c('PlanarSrf', ['PlanarSrf #1 Enter', 'Scale #1 Enter 0,0,0 2'], brepArea(100 * PI), ['Circle 0,0,0 5']),
  c('EdgeSrf', 'EdgeSrf all', srfArea(100), [...RAILS, 'Line 0,0,0 0,10,0', 'Line 10,0,0 10,10,0']),
  c('Loft', 'Loft #1 #2 Enter Normal', srfArea(100), RAILS),
  c('Loft', ['Loft #1 #2 Enter Straight', 'Move #2 Enter 0,0,0 0,10,0'], srfArea(200), RAILS),
  c('Loft', 'Loft #1 #2 #3 Enter Normal Yes', count('surface', 1), ['Circle 0,0,0 3', 'Circle 0,0,5 4', 'Circle 0,0,10 3']),
  c('Revolve', 'Revolve last Enter 0,0,0 0,0,1 360', srfArea(100 * PI), ['Line w5,0,0 w5,0,10']),
  c('RailRevolve', 'RailRevolve #1 #2 0,0,0 0,0,1', srfArea(100 * PI, 0), ['Line w5,0,0 w5,0,10', 'Circle 0,0,0 5']),
  c('ExtrudeCrv', 'ExtrudeCrv last Enter 10', brepVol(250 * PI), ['Circle 0,0,0 5']),
  c('ExtrudeCrv', 'Extrude last Enter Solid 10', both(count('brep', 0), srfArea(100 * PI)), ['Circle 0,0,0 5']),
  c('ExtrudeCrv', 'ExtrudeCrv last Enter BothSides 5', brepVol(250 * PI), ['Circle 0,0,0 5']),
  c('ExtrudeCrv', ['ExtrudeCrv last Enter 4', 'Scale #1 Enter 0,0,0 2'], srfArea(80), ['Line 0,0,0 10,0,0']),
  c('ExtrudeCrvAlongCrv', 'ExtrudeCrvAlongCrv #1 Enter #2', srfArea(50), ['Line 0,0,0 10,0,0', 'Line 0,0,0 0,3,4']),
  c('ExtrudeCrvToPoint', 'ExtrudeCrvToPoint last Enter 5,6,0', srfArea(30), ['Line 0,0,0 10,0,0']),
  c('ExtrudeCrvTapered', 'ExtrudeCrvTapered last Enter 2 45', brepVol((PI * 2 * 49) / 3), ['Circle 0,0,0 5']),
  c('ExtrudeCrvTapered', 'ExtrudeCrvTapered last Enter 2 0', srfArea(20), ['Line 0,0,0 10,0,0']),
  c('ExtrudeSrf', 'ExtrudeSrf last Enter 3', brepVol(300), PLATE),
  c('ExtrudeSrf', 'ExtrudeSrf last Enter BothSides 3', brepVol(600), PLATE),
  c('ExtrudeSrfAlongCrv', 'ExtrudeSrfAlongCrv #1 Enter #2', brepVol(700), [...PLATE, 'Line w0,0,0 w0,0,7']),
  c('ExtrudeSrfToPoint', 'ExtrudeSrfToPoint last Enter w5,5,6', brepVol(200), PLATE),
  c('ExtrudeSrfTapered', 'ExtrudeSrfTapered last Enter 2 0', brepVol(200), PLATE),
  c('Sweep1', ['Sweep1 #1 #2 Enter', 'Scale #2 Enter 0,0,0 2'], srfArea(40), ['Line 0,0,0 10,0,0', 'Line 0,-1,0 0,1,0']),
  c('Sweep2', 'Sweep2 #1 #2 #3 Enter Enter', srfArea(100), [...RAILS, 'Line 0,0,0 0,10,0']),
  // Three widths along the rail: 10 long, 2 wide at the ends and 4 in the middle.
  c(
    'Sweep1',
    'Sweep1 #1 #2 #3 #4 Enter',
    where((d) => {
      const s = d.objects('surface').at(-1)?.surface;
      return s !== undefined && Math.abs(widthAt(s, 5) - 4) < 0.01 && Math.abs(widthAt(s, 0) - 2) < 0.01 && widthAt(s, 2.5) > 2.5;
    }),
    ['Line 0,0,0 10,0,0', 'Line 0,-1,0 0,1,0', 'Line 5,2,0 5,-2,0', 'Line 10,-1,0 10,1,0'],
  ),
  c(
    'Sweep2',
    'Sweep2 #1 #2 #3 #4 Enter Kept',
    where((d) => {
      const s = d.objects('surface').at(-1)?.surface;
      return s !== undefined && Math.abs(highest(s) - 3) < 0.05;
    }),
    [...RAILS, 'Polyline 0,0,0 0,5,3 0,10,0 Enter', 'Polyline 10,0,0 10,5,1 10,10,0 Enter'],
  ),
  c('NetworkSrf', 'NetworkSrf all Enter', srfArea(100, 3), [...RAILS, 'Line 0,0,0 0,10,0', 'Line 10,0,0 10,10,0']),
  c('Patch', 'Patch last Enter 10', brepArea(25 * PI, 1), ['Circle 0,0,0 5']),
  c(
    'Drape',
    'Drape 0,0,0 10,10,0 12',
    where((d) => {
      const s = d.objects('surface').at(-1)?.surface;
      if (!s) return false;
      const [u, v] = [(s.knotsU.at(-1) as number) / 2, (s.knotsV.at(-1) as number) / 2];
      return Math.abs(surfacePoint(s, u, v)[2] - 3) < 0.2 && Math.abs(surfacePoint(s, 0, 0)[2]) < 0.2;
    }),
    ['Box 2,2,0 8,8,0 3'],
  ),
  c('SrfPtGrid', 'SrfPtGrid 2 2 0,0,0 10,0,0 0,10,0 10,10,0', srfArea(100)),
  c('SrfControlPtGrid', 'SrfControlPtGrid 2 2 0,0,0 10,0,0 0,10,0 10,10,0', srfArea(100)),
  c('DevLoft', 'DevLoft #1 #2', srfArea(100), RAILS),
  c(
    'OffsetSrf',
    ['OffsetSrf last Enter 2', 'Move #1 Enter 0,0,0 0,0,5'],
    both(
      count('surface', 2),
      where((d) => Math.abs(Math.abs(zOf(d)) - 7) < 1e-9 || Math.abs(Math.abs(zOf(d)) - 3) < 1e-9),
    ),
    PLATE,
  ),
  c('OffsetSrf', 'OffsetSrf last Enter Solid 2', brepVol(200), PLATE),
  c('VariableOffsetSrf', 'VariableOffsetSrf last 1 1 2 2', count('surface', 2), PLATE),
  c('BlendSrf', 'BlendSrf #1;10,5,0 #2;12,5,0 1', srfArea(20), TWO_PLATES),
  c(
    'FilletSrf',
    'FilletSrf 1 #1;5,5,0 #2;5,0,5',
    both(
      count('surface', 0),
      where((d) => d.objects('brep').length >= 1),
    ),
    CORNER,
  ),
  c(
    'VariableFilletSrf',
    'VariableFilletSrf 1 2 #1;5,5,0 #2;5,0,5',
    where((d) => d.objects('brep').length >= 1),
    CORNER,
  ),
  c('ExtendSrf', 'ExtendSrf last;10,5,0 2', srfArea(120), PLATE),
  c('MatchSrf', 'MatchSrf #2;12,5,0 #1;10,5,0 Position', srfArea(120), TWO_PLATES),
  c('MatchSrf', 'MatchSrf #2;12,5,0 #1;10,5,0 Tangency', count('surface', 2), TWO_PLATES),
  c('MergeSrf', 'MergeSrf #1;10,5,0 #2;10,5,0', both(count('surface', 1), srfArea(200)), [...PLATE, 'SrfPt 10,0,0 20,0,0 20,10,0 10,10,0']),
  c(
    'TweenSurfaces',
    'TweenSurfaces #1 #2 1',
    where((d) => Math.abs(zOf(d) - 5) < 1e-9),
    [...PLATE, 'SrfPt w0,0,10 w10,0,10 w10,10,10 w0,10,10'],
  ),
  c('FitSrf', 'FitSrf last Enter 0.01', srfArea(100), PLATE),
  c(
    'ChangeDegree',
    'ChangeDegree all Enter 3',
    where((d) => d.last().surface?.degreeU === 3 && d.objects('curve')[0]?.curve?.degree === 3),
    ['Line 0,0,0 10,0,0', ...PLATE],
  ),
  c(
    'ChangeDegree',
    'ChangeDegree last Enter 2',
    where((d) => d.last().curve?.degree === 2),
    ['InterpCrv 0,0,0 2,1,0 4,-1,0 6,1,0 8,-1,0 10,0,0 Enter'],
  ),
  c(
    'InsertKnot',
    'InsertKnot last 3,0,0 7,0,0 Enter',
    where((d) => d.last().curve?.points.length === 8),
    ['InterpCrv 0,0,0 2,1,0 4,-1,0 6,1,0 8,-1,0 10,0,0 Enter'],
  ),
  c(
    'InsertKnot',
    'InsertKnot last Both 3,4,0 Enter',
    both(
      srfArea(100),
      where((d) => d.last().surface?.points.length === 3),
    ),
    PLATE,
  ),
  c('Reparameterize', 'Reparameterize all Enter', said(/Reparameterize/), ['Line 0,0,0 10,0,0', ...PLATE]),
  // A corner in the outline is a crease: cut there, the wall is a polysurface of two flat faces.
  c('CreaseSplitting', ['CreaseSplitting Yes', 'ExtrudeCrv last Enter 10 No'], both(count('surface', 0), count('brep', 1), said(/1 surface was cut along its creases and joined/), brepArea(200)), [
    'Polyline 0,0,0 10,0,0 10,10,0 Enter',
  ]),
  c('CreaseSplitting', ['CreaseSplitting No', 'ExtrudeCrv last Enter 10 No'], both(count('surface', 1), count('brep', 0)), ['Polyline 0,0,0 10,0,0 10,10,0 Enter', 'CreaseSplitting Yes']),
  c('DivideAlongCreases', 'DivideAlongCreases last Enter', both(count('surface', 2), said(/2 pieces/)), [...PLATE, 'SrfPt 10,0,0 20,0,0 20,10,0 10,10,0', 'MergeSrf #1;10,5,0 #2;10,5,0']),
  c('Untrim', 'Untrim last Enter', both(count('brep', 0), count('surface', 1)), ['Circle 5,5,0 3', 'PlanarSrf last Enter']),
  c('UntrimHoles', 'UntrimHoles last Enter', brepArea(16 * PI), DISC_WITH_HOLE),
  c('DupFaceBorder', 'DupFaceBorder last', count('curve', 4), DISC_WITH_HOLE),
  c(
    'ExtractIsocurve',
    'ExtractIsocurve last Both 3,4,0 Enter',
    where((d) => lengths(d).join() === '10,10'),
    PLATE,
  ),
  c('ExtractWireframe', 'ExtractWireframe last Enter 1', count('curve', 6), PLATE),
  c(
    'Flip',
    'Flip all Enter',
    where((d) => {
      const s = d.objects('surface')[0]?.surface;
      return s !== undefined && (surfaceNormal(s, 0.5, 0.5)[2] as number) < 0 && dist(d.objects('curve')[0]?.curve?.points[0] as number[], [10, 0, 0]) < 1e-9;
    }),
    [...PLATE, 'Line 0,0,0 10,0,0'],
  ),
  c('UnrollSrf', 'UnrollSrf last Enter Enter', both(srfArea(50 * PI, 1), count('curve', 2)), ['Arc 5,0,0 -5,0,0 0,5,0', 'ExtrudeCrv last Enter 10']),
  // A box as one flat net, its parted edges numbered on the box and on both sides of the flat; a line on its top comes along.
  c(
    'UnrollSrf',
    'UnrollSrf #1 Enter Labels Follow #2 Enter Unroll',
    (d) => {
      const [box, net] = d.objects('brep') as [ModelObject, ModelObject];
      expect(box.brep?.solid).toBe(true);
      expect(net.brep?.solid).toBe(false);
      expect(net.brep?.faces).toBe(6);
      expect(net.brep?.area).toBeCloseTo(52, 6);
      expect(d.objects('note')).toHaveLength(7 * 3);
      expect(lengths(d)).toEqual([2, 2]);
    },
    ['Box 0,0,0 4,3,0 2', 'Line 1,1,2 3,1,2'],
  ),
  c('UnrollSrf', 'UnrollSrf #1 Enter Explode Unroll', (d) => expect(d.objects('brep')).toHaveLength(7), ['Box 0,0,0 4,3,0 2']),
  // A dish cannot truly lie flat: near enough, with a word on how much it gave.
  c('UnrollSrf', 'UnrollSrf last Enter Enter', both(count('brep', 1), said(/lengths in it changed by up to/)), [
    'InterpCrv -5,0,0 0,0,1 5,0,0 Enter',
    'InterpCrv 0,-5,0 0,0,1 0,5,0 Enter',
    'Sweep1 #1 #2 Enter',
  ]),
  refused('UnrollSrf', 'UnrollSrf last Enter Enter', /cannot be laid flat/, ['Sphere 0,0,0 3']),
  c('CreateUVCrv', 'CreateUVCrv last Enter', lastLen(4), PLATE),
  c('ApplyCrv', 'ApplyCrv #2 Enter #1', lastLen(Math.hypot(6, 6), 3), [...PLATE, 'Line 0.2,0.2,0 0.8,0.8,0']),
  c(
    'Pull',
    'Pull last Enter #1',
    where((d) => d.last().curve?.points.every((p) => Math.abs(p[2]) < 1e-6)),
    [...PLATE, 'Line w1,1,5 w9,9,5'],
  ),
  c('GCon', 'GCon #1;10,0,0 #2;10,0,0', said(/G2: curvature continuous\. Gap 0/), ['Line 0,0,0 10,0,0', 'Line 10,0,0 20,0,0']),
  c('GCon', 'GCon #1;10,0,0 #2;10,0,0', said(/G0: they touch at a kink\. Gap 0, angle between tangents 90°/), ['Line 0,0,0 10,0,0', 'Line 10,0,0 10,8,0']),
  c('EvaluateUVPt', 'EvaluateUVPt last 0.5 0.5', both(count('point', 1), said(/Point 5, 5, 0/)), PLATE),
  // A macro of Rhino's, with options this command does not have, and one that goes by another name here.
  c(
    'Sweep2',
    '_-Sweep2 #1 #2 _SelID nobody #3 _Enter _Simplify=_None _Closed=_No _MaintainHeight=_Yes _Enter',
    both(srfArea(100), said(/no option Simplify here: Simplify=None is passed over/), said(/no option Closed here/)),
    [...RAILS, 'Line 0,0,0 0,10,0'],
  ),
  refused('Sweep2', 'Sweep2 #1 #2 #3 Enter Heigth=Kept', /still waits for: Height/, [...RAILS, 'Line 0,0,0 0,10,0']),
  // Points alone: a sheet laid over them, that goes through every one (z = xy/100 is a surface it can follow); a twentieth larger on every side.
  c(
    'Patch',
    'Patch all Enter Enter',
    where((d) => {
      const s = d.objects('brep').at(-1) ?? d.objects('surface').at(-1);
      return s !== undefined && near(s.brep?.area ?? 0, 121, 1.5);
    }),
    Array.from({ length: 25 }, (_, i) => `Point ${(i % 5) * 2.5},${Math.floor(i / 5) * 2.5},${((i % 5) * Math.floor(i / 5) * 6.25) / 100}`),
  ),
];
