/** Cases for the commands of profiles.ts: an isocurve slid, a profile lined up, a sphere in a corner, and curve piping. */
import { expect } from 'vitest';
import { curveLength, type NurbsCurve } from '../../../src/lib/nurbs/core';
import { isClosedMesh, meshVolume } from '../../../src/lib/nurbs/mesh';
import { curveEndPoint, curveStartPoint } from '../../../src/lib/nurbs/more';
import { middleOf } from '../../../src/studio/commands/profiles';
import { both, type Case, c, count, lastVol, refused, said, where } from './kit';

const PLATE = 'SrfPt 0,0,0 10,0,0 10,10,0 0,10,0';
const close = (p: readonly number[] | undefined, q: readonly number[], eps = 1e-6): boolean => p?.every((v, i) => Math.abs(v - (q[i] as number)) < eps) === true;
// A floor and two walls that meet in a corner at the origin.
const CORNER = [PLATE, 'SrfPt w0,0,0 w0,10,0 w0,10,10 w0,0,10', 'SrfPt w0,0,0 w10,0,0 w10,0,10 w0,0,10'];

export const PROFILE_CASES: readonly Case[] = [
  // The line across a plate at y = 4, slid to y = 7.  Without History the surface it lies on is asked for.
  c(
    'MoveExtractedIsocurve',
    'MoveExtractedIsocurve #2 #1 5,7,0',
    both(
      said(/The isocurve now lies at v = 0\.7\./),
      count('curve', 1),
      where((d) => close(middleOf(d.objects('curve')[0] as never), [5, 7, 0])),
    ),
    ['History Off', PLATE, 'ExtractIsocurve #1 U 3,4,0 Enter'],
  ),
  // With History on (as it is to begin with) the curve knows its surface, and follows it afterwards.
  c(
    'MoveExtractedIsocurve',
    ['MoveExtractedIsocurve #2 5,7,0', 'Move #1 Enter 0,0,0 0,0,5'],
    where((d) => close(middleOf(d.objects('curve')[0] as never), [5, 7, 5])),
    ['History On', PLATE, 'ExtractIsocurve #1 U 3,4,0 Enter'],
  ),
  // Along v too: the line at x = 3 slid to x = 8.
  c(
    'MoveExtractedIsocurve',
    'MoveExtractedIsocurve #2 8,2,0',
    where((d) => close(middleOf(d.objects('curve')[0] as never), [8, 5, 0])),
    [PLATE, 'ExtractIsocurve #1 V 3,4,0 Enter'],
  ),
  refused('MoveExtractedIsocurve', 'MoveExtractedIsocurve #2 #1 5,7,0', /not an isocurve of the surface/, [PLATE, 'Line 0,0,0 10,10,0']),

  // A bowed curve 5 long from end to end, standing upright, lined up to a line 10 long: turned a quarter and doubled.
  c(
    'AlignProfiles',
    'AlignProfiles #1 #2',
    both(
      said(/turned 90° and made 2 times its size/),
      where((d) => {
        const k = d.objects('curve')[1]?.curve as NurbsCurve;
        return close(curveStartPoint(k), [0, 0, 0]) && close(curveEndPoint(k), [10, 0, 0]) && close(middleOf(d.objects('curve')[1] as never), [5, -2, 0]);
      }),
    ),
    ['Line 0,0,0 10,0,0', 'InterpCrv 20,5,0 21,7.5,0 20,10,0 Enter'],
  ),
  // A curve that runs the other way is not turned round for it; one standing in another plane is laid flat.
  c(
    'AlignProfiles',
    'AlignProfiles #1 #2',
    where((d) => {
      const k = d.objects('curve')[1]?.curve as NurbsCurve;
      const mid = middleOf(d.objects('curve')[1] as never);
      return close(curveStartPoint(k), [10, 0, 0]) && close(curveEndPoint(k), [0, 0, 0]) && Math.abs(mid[2]) < 1e-9 && Math.abs(Math.abs(mid[1]) - 2) < 1e-6;
    }),
    ['InterpCrv 0,0,0 5,3,0 10,0,0 Enter', 'InterpCrv w30,0,0 w25,0,2 w20,0,0 Enter'],
  ),
  c(
    'AlignProfiles',
    'AlignProfiles #1 #2',
    both(
      said(/moved 20, middle to middle/),
      where((d) => Math.abs(curveLength(d.objects('curve')[1]?.curve as NurbsCurve) - 4 * Math.PI) < 1e-6 && close(middleOf(d.objects('curve')[1] as never), [-2, 0, 0], 1e-6)),
    ),
    ['Circle 0,0,0 5', 'Circle 20,0,0 2'],
  ),

  // In the corner of a floor and two walls, a sphere of radius 2 sits at 2,2,2.
  c(
    'SphereTangentToThreeSurfaces',
    'SphereTangentToThreeSurfaces 2 #1;5,5,0 #2;0,5,5 #3;5,0,5',
    both(said(/A sphere of radius 2 at 2,2,2, touching the three surfaces\./), lastVol((4 / 3) * Math.PI * 8, 2)),
    CORNER,
  ),
  // Against a floor, a wall and a round post of radius 2 standing at 5,7: it rests where it touches all three.
  c('SphereTangentToThreeSurfaces', 'SphereTangentToThreeSurfaces 2 #1;2,4,0 #2;0,4,3 #3;4,5.3,5', said(/A sphere of radius 2 at 2,4\.3542,2, touching the three surfaces\./), [
    PLATE,
    'SrfPt w0,0,0 w0,10,0 w0,10,10 w0,0,10',
    'Cylinder 5,7,0 2 10',
  ]),
  refused('SphereTangentToThreeSurfaces', 'SphereTangentToThreeSurfaces 2 #1;5,5,0 #2;5,5,10 #3;0,5,5', /do not make a corner for a sphere to sit in/, [
    PLATE,
    'SrfPt w0,0,10 w10,0,10 w10,10,10 w0,10,10',
    'SrfPt w0,0,0 w0,10,0 w0,10,10 w0,0,10',
  ]),
  refused('SphereTangentToThreeSurfaces', 'SphereTangentToThreeSurfaces 30 #1;5,5,0 #2;0,5,5 #3;5,0,5', /No sphere of radius 30 touches all three surfaces near there/, CORNER),

  // A pipe of radius 1 with 8 sides about a line 10 long: an eight-sided bar of 2·√2 by 10.
  c(
    'ApplyCurvePiping',
    'ApplyCurvePiping last Enter 1 8 Yes',
    both(
      said(/1 curve piped: radius 1, 8 sides\./),
      where((d) => d.last().piping?.radius === 1 && d.last().piping?.segments === 8 && d.last().piping?.capped === true),
    ),
    ['Line 0,0,0 10,0,0'],
  ),
  c(
    'ExtractPipedCurve',
    'ExtractPipedCurve #1 Enter',
    both(said(/1 mesh made of the pipes\./), count('mesh', 1), count('curve', 1), (d) => {
      const m = d.objects('mesh')[0]?.mesh as { positions: number[]; indices: number[] };
      expect(isClosedMesh(m)).toBe(true);
      expect(meshVolume(m).volume).toBeCloseTo(2 * Math.SQRT2 * 10, 6);
    }),
    ['Line 0,0,0 10,0,0', 'ApplyCurvePiping last Enter 1 8 Yes'],
  ),
  // About a circle the pipe closes on itself: a ring with no open edge.
  c(
    'ExtractPipedCurve',
    'ExtractPipedCurve #1 Enter',
    (d) => {
      const m = d.objects('mesh')[0]?.mesh as { positions: number[]; indices: number[] };
      expect(isClosedMesh(m)).toBe(true);
      const ring = 2 * Math.PI * 10 * 8 * Math.sin(Math.PI / 8);
      expect(Math.abs(meshVolume(m).volume - ring) / ring).toBeLessThan(0.01);
      // Left open, a pipe about an open curve has two open ends.
    },
    ['Circle 0,0,0 10', 'ApplyCurvePiping last Enter 1 16 Yes'],
  ),
  c('ExtractPipedCurve', 'ExtractPipedCurve #1 Enter', (d) => expect(isClosedMesh(d.objects('mesh')[0]?.mesh as { positions: number[]; indices: number[] })).toBe(false), [
    'InterpCrv 0,0,0 5,4,2 10,0,5 Enter',
    'ApplyCurvePiping last Enter 0.5 12 No',
  ]),
  c(
    'RemoveCurvePiping',
    'RemoveCurvePiping all Enter',
    both(
      said(/The pipe was taken off 1 curve\./),
      where((d) => d.objects('curve').every((o) => !o.piping)),
    ),
    ['Line 0,0,0 10,0,0', 'Line 0,5,0 10,5,0', 'ApplyCurvePiping #1 Enter 1 8 Yes'],
  ),
  refused('ExtractPipedCurve', 'ExtractPipedCurve all Enter', /None of those curves has a pipe about it/, ['Line 0,0,0 10,0,0']),
  // ApplyCurves is another name of ApplyCrv.
  c('ApplyCrv', 'ApplyCurves #2 Enter #1', count('curve', 2), [PLATE, 'Line 0.1,0.1,0 0.9,0.9,0'], ['ApplyCurves']),
];
