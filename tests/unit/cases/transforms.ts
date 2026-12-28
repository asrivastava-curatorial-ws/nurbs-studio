import { curveLength, dist, type NurbsCurve, type Vec3 } from '../../../src/lib/nurbs/core';
import { curveArea } from '../../../src/lib/nurbs/more';
import { both, brepVol, type Case, c, count, lastLen, near, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const PI = Math.PI;
const LINE = ['Line 0,0,0 10,0,0'];
const BOX = ['Box 0,0,0 10,10,0 5'];
const PLATE = ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'];
const pts = (d: D, i = -1): Vec3[] => (d.objects('curve').at(i)?.curve?.points ?? []) as Vec3[];
const at = (d: D, p: number[], i = -1): boolean => pts(d, i).some((q) => dist(q, p) < 1e-6);
const vol = (d: D): number => d.objects('brep').at(-1)?.brep?.volume ?? Number.NaN;

export const TRANSFORM_CASES: readonly Case[] = [
  c(
    'Move',
    'Move last Enter 0,0,0 0,5,0',
    both(
      where((d) => at(d, [0, 5, 0]) && at(d, [10, 5, 0])),
      selected(1),
    ),
    LINE,
  ),
  c(
    'Move',
    'M last Enter Vertical 3',
    where((d) => at(d, [0, 0, 3])),
    LINE,
  ),
  c(
    'Move',
    'Move last Enter 0,0,0 0,0,5',
    where((d) => Math.abs(Math.max(...(d.last().brep?.mesh.vertices.filter((_, i) => i % 3 === 2) ?? [])) - 10) < 1e-6),
    BOX,
  ),
  c('Copy', 'Copy last Enter 0,0,0 0,5,0 0,10,0 Enter', both(count('curve', 3), selected(2)), LINE),
  c('Copy', 'Copy last Enter InPlace', count('curve', 2), LINE),
  c(
    'Rotate',
    'Rotate last Enter 0,0,0 90',
    where((d) => at(d, [0, 10, 0])),
    LINE,
  ),
  c('Rotate', 'Ro last Enter 0,0,0 Copy 90', count('curve', 2), LINE),
  c(
    'Rotate3D',
    'Rotate3D last Enter 0,0,0 0,10,0 90',
    where((d) => at(d, [0, 0, -10])),
    LINE,
  ),
  c('Scale', 'Scale last Enter 0,0,0 2', lastLen(20), LINE),
  c('Scale', 'Scale last Enter 0,0,0 2', brepVol(4000), BOX),
  c(
    'Scale1D',
    'Scale1D last Enter 0,0,0 10,0,0 2',
    where((d) => Math.abs((curveArea(d.last().curve as NurbsCurve)?.area ?? 0) - 50 * PI) < 1e-6),
    ['Circle 0,0,0 5'],
  ),
  c('Scale1D', 'Scale1D last Enter 0,0,0 10,0,0 2', brepVol(1000), BOX),
  // A cylinder stretched across is an oval one, caps and all: twice what it held, and still a solid.
  c(
    'Scale1D',
    'Scale1D last Enter 0,0,0 10,0,0 2',
    where((d) => {
      const b = d.objects('brep')[0]?.brep;
      return Boolean(b?.solid) && Math.abs((b?.volume ?? 0) / (2 * Math.PI * 250) - 1) < 1e-5;
    }),
    ['Cylinder 0,0,0 5 10'],
  ),
  c('Scale2D', 'Scale2D last Enter 0,0,0 2', lastLen(20 * PI), ['Circle 0,0,0 5']),
  c('ScaleNU', 'ScaleNU last Enter 0,0,0 2 1 3', brepVol(3000), BOX),
  c(
    'Mirror',
    'Mirror last Enter 0,-5,0 0,5,0',
    both(
      count('curve', 2),
      where((d) => at(d, [-10, 0, 0])),
    ),
    LINE,
  ),
  c(
    'Mirror',
    'Mi last Enter Copy 0,-5,0 0,5,0',
    both(
      count('curve', 1),
      where((d) => at(d, [-10, 0, 0])),
    ),
    LINE,
  ),
  c(
    'Shear',
    'Shear last Enter 0,0,0 0,1,0 45',
    where((d) => Math.abs((curveArea(d.last().curve as NurbsCurve)?.area ?? 0) - 12) < 1e-9 && (at(d, [7, 3, 0]) || at(d, [1, 3, 0]) || at(d, [-3, 3, 0]))),
    ['Rectangle 0,0,0 4,3,0'],
  ),
  c(
    'Orient',
    'Orient last Enter 0,0,0 10,0,0 0,0,0 0,5,0 Yes No',
    both(
      lastLen(5),
      where((d) => at(d, [0, 5, 0])),
    ),
    LINE,
  ),
  c(
    'Orient',
    'Orient last Enter 0,0,0 10,0,0 0,0,0 0,5,0 No Yes',
    both(
      count('curve', 2),
      where((d) => at(d, [0, 10, 0])),
    ),
    LINE,
  ),
  c(
    'Orient3Pt',
    'Orient3Pt last Enter 0,0,0 10,0,0 0,10,0 w0,0,5 w10,0,5 w0,10,5 No',
    where((d) => at(d, [10, 0, 5])),
    LINE,
  ),
  c(
    'OrientOnSrf',
    'OrientOnSrf #2 Enter 0,0,0 #1 5,5,0 Enter',
    both(
      count('curve', 2),
      said(/1 placed/),
      where((d) => at(d, [5, 5, 3]) || at(d, [5, 5, -3])),
    ),
    [...PLATE, 'Line w0,0,0 w0,0,3'],
  ),
  c('OrientOnCrv', 'OrientOnCrv #2 Enter 0,0,0 #1 5,0,0 Enter', both(count('point', 2), said(/1 placed/)), [...LINE, 'Points 0,0,0 Enter']),
  c(
    'RemapCPlane',
    'RemapCPlane last Enter Front No',
    where((d) => at(d, [0, 0, 10])),
    ['Line 0,0,0 0,10,0'],
  ),
  c('ProjectToCPlane', 'ProjectToCPlane last Enter Yes', both(count('curve', 1), lastLen(10)), ['Line w0,0,3 w10,0,7']),
  c(
    'SetPt',
    'SetPt last Enter Z 0,0,0',
    where((d) => pts(d).every((p) => Math.abs(p[2]) < 1e-12)),
    ['Polyline w0,0,1 w5,0,4 w10,0,2 Enter'],
  ),
  c(
    'Align',
    'Align all Enter Left',
    where((d) => at(d, [0, 5, 0]) && at(d, [5, 5, 0])),
    [...LINE, 'Line 3,5,0 8,5,0'],
  ),
  c(
    'Distribute',
    'Distribute all Enter X',
    where(
      (d) =>
        d
          .objects('point')
          .map((o) => o.point?.[0])
          .sort()
          .join() === '0,10,5',
    ),
    ['Points 0,0,0 1,0,0 10,0,0 Enter'],
  ),
  c('Array', 'Array last Enter 2 2 1 20 20', count('point', 4), ['Points 0,0,0 Enter']),
  c('ArrayLinear', 'ArrayLinear last Enter 4 0,0,0 5,0,0', count('point', 4), ['Points 0,0,0 Enter']),
  c(
    'ArrayPolar',
    'ArrayPolar last Enter 0,0,0 6 360 0',
    both(
      count('point', 6),
      where((d) => d.objects('point').some((o) => dist(o.point as Vec3, [-5, 0, 0]) < 1e-9)),
    ),
    ['Points 5,0,0 Enter'],
  ),
  c(
    'ArrayCrv',
    'ArrayCrv #2 Enter #1 5 Yes',
    both(
      count('point', 5),
      where((d) => d.objects('point').some((o) => dist(o.point as Vec3, [10, 0, 0]) < 1e-9)),
    ),
    [...LINE, 'Points 0,0,0 Enter'],
  ),
  c('ArraySrf', 'ArraySrf #2 Enter 0,0,0 #1 3 3', count('point', 10), [...PLATE, 'Points 0,0,0 Enter']),
  c(
    'Twist',
    'Twist last Enter w5,5,0 w5,5,5 90',
    where((d) => Math.abs(vol(d) - 500) < 15 && d.last().brep?.solid === true),
    BOX,
  ),
  c(
    'Twist',
    'Twist last Enter 0,0,0 10,0,0 180',
    where((d) => at(d, [10, -1, 0])),
    ['Line 0,1,0 10,1,0'],
  ),
  c(
    'Taper',
    'Taper last Enter w5,5,0 w5,5,5 1 0.5',
    where((d) => Math.abs(vol(d) - 875 / 3) < 5),
    BOX,
  ),
  c(
    'Bend',
    'Bend last Enter 0,0,0 10,0,0 10,5,0',
    where((d) => (d.last().curve?.degree ?? 0) >= 3 && pts(d).some((p) => Math.abs(p[1]) > 0.5)),
    LINE,
  ),
  c(
    'Flow',
    'Flow #1 Enter #2 #3 No No',
    both(
      count('curve', 3),
      where((d) => at(d, [4, 0, 0], 0) || at(d, [6, 0, 0], 0)),
    ),
    ['Line 0,1,0 10,1,0', 'Line 0,0,0 10,0,0', 'Arc Center 0,0,0 5,0,0 0,5,0'],
  ),
  c(
    'FlowAlongSrf',
    'FlowAlongSrf #3 Enter #1 #2 No',
    where((d) => pts(d).every((p) => Math.abs(p[2] - 5) < 1e-6)),
    [...PLATE, 'SrfPt w0,0,5 w10,0,5 w10,10,5 w0,10,5', 'Line 2,2,0 8,8,0'],
  ),
  c('Stretch', 'Stretch last Enter 0,0,0 10,0,0 2', lastLen(20, 4), LINE),
  c(
    'Maelstrom',
    'Maelstrom last Enter 5,0,0 1 4 90',
    where((d) => curveLength(d.last().curve as NurbsCurve) > 10.5),
    LINE,
  ),
  c(
    'Smooth',
    'Smooth all Enter 0.5 3',
    where((d) => Math.max(...pts(d).map((p) => Math.abs(p[1]))) < 1),
    ['Curve 0,0,0 2,2,0 4,-2,0 6,2,0 8,-2,0 10,0,0 Enter', 'SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Mesh last Enter 0.05', 'SubDBox 0,0,0 4,4,0 4 2'],
  ),
  c(
    'SoftMove',
    'SoftMove last Enter 5,0,0 3 5,2,0',
    where((d) => Math.max(...pts(d).map((p) => p[1])) > 0.5 && at(d, [0, 0, 0])),
    LINE,
  ),
  c('BoxEdit', 'BoxEdit last Enter 20 0 0', brepVol(1000), BOX),
  c(
    'Bounce',
    'Bounce w5,5,20 w5,5,10 1',
    both(
      said(/1 bounces/),
      where((d) => pts(d).length === 3 && at(d, [5, 5, 5])),
    ),
    BOX,
  ),
  // As Rhino's own macros have it: a command that selects answers where objects are asked for.
  c(
    'Move',
    '_Move _SelCrv _Enter w0,0,0 w0,0,5',
    where((d) => d.objects('curve').every((o) => o.curve?.points.every((p) => near(p[2], 5))) && d.objects('point').every((o) => o.point?.[2] === 0)),
    ['Line 0,0,0 5,0,0', 'Line 0,3,0 5,3,0', 'Point 1,1,0', 'SelNone'],
  ),
  c(
    'Move',
    'Move SelAll SelNone SelLast Enter 0,0,0 0,0,5',
    where((d) => d.objects('curve').filter((o) => near(o.curve?.points[0]?.[2] ?? 0, 5)).length === 1),
    ['Line 0,0,0 5,0,0', 'Line 0,3,0 5,3,0', 'SelNone'],
  ),
];
