import { curveLength, dist, type NurbsCurve } from '../../../src/lib/nurbs/core';
import { both, brepVol, type Case, c, count, lastLen, said, srfArea, where } from './kit';

const BOX = ['Box 0,0,0 10,10,0 5'];
const TWO_BOXES = [...BOX, 'Box 5,0,0 15,10,0 5'];
const PLATE = ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'];
const CUBE_FACES = [
  'SrfPt w0,0,0 w1,0,0 w1,1,0 w0,1,0',
  'SrfPt w0,0,1 w1,0,1 w1,1,1 w0,1,1',
  'SrfPt w0,0,0 w1,0,0 w1,0,1 w0,0,1',
  'SrfPt w0,1,0 w1,1,0 w1,1,1 w0,1,1',
  'SrfPt w0,0,0 w0,1,0 w0,1,1 w0,0,1',
  'SrfPt w1,0,0 w1,1,0 w1,1,1 w1,0,1',
];

export const BASE_CASES: readonly Case[] = [
  c('Point', 'Point 1,2,3', count('point', 1)),
  c('Points', 'Points 1,2,3 4,5,6 Enter', count('point', 2)),
  c('Line', 'Line 0,0,0 @3,4', lastLen(5)),
  c(
    'Curve',
    'Curve 0,0,0 5,5,0 10,0,0 15,5,0 Enter',
    where((d) => d.last().curve?.degree === 3 && d.last().curve?.points.length === 4),
  ),
  c(
    'InterpCrv',
    'InterpCrv 0,0,0 5,5,0 10,0,0 Enter',
    where((d) => dist(d.last().curve?.points.at(-1) as number[], [10, 0, 0]) < 1e-9),
  ),
  c(
    'Rebuild',
    'Rebuild last Enter 12 3',
    where((d) => d.last().curve?.points.length === 12 && Math.abs(curveLength(d.last().curve as NurbsCurve) - 10 * Math.PI) < 0.05),
    ['Circle 0,0,0 5'],
  ),
  c('Split', 'Split #1 Enter Enter 5,0,0', count('curve', 2), ['Line 0,0,0 10,0,0']),
  c('Split', 'Split #1 Enter #2 Enter', both(count('brep', 2), said(/Split into 2 pieces/)), [...PLATE, 'Line 5,-1,0 5,11,0']),
  c('SrfPt', 'SrfPt 0,0,0 10,0,0 0,10,0 Enter', srfArea(50)),
  c('BooleanUnion', 'BooleanUnion #1 #2 Enter', brepVol(750), TWO_BOXES),
  c('BooleanDifference', 'BooleanDifference #1 Enter #2 Enter', brepVol(250), TWO_BOXES),
  c('BooleanIntersection', 'BooleanIntersection #1 Enter #2 Enter', brepVol(250), TWO_BOXES),
  c(
    'ChamferEdge',
    'ChamferEdge all 1',
    where((d) => (d.last().brep?.volume ?? 0) < 500 && (d.last().brep?.volume ?? 0) > 440),
    BOX,
  ),
  c('MakeSolid', 'MakeSolid all Enter', both(said(/A closed solid, 1\.000 cubic units/), brepVol(1)), CUBE_FACES),
  c('MakeSolid', 'MakeSolid all Enter', said(/do not close a volume/), CUBE_FACES.slice(0, 5)),
  c(
    'SubDSmooth',
    'SubDSmooth last Enter 1',
    where((d) => d.last().subd?.level === 1),
    ['SubDBox 0,0,0 4,4,0 4 1'],
  ),
  c(
    'MoveCagePoint',
    'EditPt last w0,0,0 w-1,-1,-1',
    where((d) => d.last().subd?.cage.vertices.some((v) => dist(v, [-1, -1, -1]) < 1e-9) === true),
    ['SubDBox 0,0,0 4,4,0 4 1'],
  ),
  c('Undo', ['Line 0,0,0 1,0,0', 'Undo'], count('curve', 0)),
  c('Redo', ['Line 0,0,0 1,0,0', 'Undo', 'Redo'], count('curve', 1)),
  c(
    'PointsOn',
    'PointsOn',
    where((d) => d.session.flags.points === true),
  ),
  c(
    'PointsOff',
    ['PointsOn', 'PointsOff'],
    where((d) => d.session.flags.points === false),
  ),
  c('Distance', 'Distance 0,0,0 3,4,0', said(/Distance 5\.0000/)),
  c(
    'Material',
    'Material last Enter #ff0000 0.5 0.2',
    where((d) => d.last().material?.colour === '#ff0000' && d.last().material?.metal === 0.5),
    BOX,
  ),
  c(
    'RenderPreview',
    'RenderPreview',
    where((d) => d.session.lastError === null),
    BOX,
  ),
  c(
    'Trim',
    'Trim #2 Enter #1;8,0,0 Enter',
    where((d) => Math.abs(curveLength(d.objects('curve')[0]?.curve as NurbsCurve) - 5) < 1e-6),
    ['Line 0,0,0 10,0,0', 'Line 5,-5,0 5,5,0'],
  ),
  c('BooleanSplit', 'BooleanSplit #1 Enter #2 Enter', both(count('brep', 2), said(/Split into 2 pieces/)), [...BOX, 'Line -2,5,0 12,5,0']),
  c(
    'ExtractSrf',
    'ExtractSrf last 0',
    where((d) => d.objects('brep').length === 2 && d.objects('brep').some((o) => o.brep?.faces === 5)),
    BOX,
  ),
  c('Intersect', 'Intersect all Enter', both(count('point', 1), said(/0 curves and 1 point/)), ['Line 0,0,0 10,10,0', 'Line 0,10,0 10,0,0']),
  c(
    'Intersect',
    'Intersect all Enter',
    both(
      count('curve', 1),
      where((d) => Math.abs(curveLength(d.last().curve as NurbsCurve) - 8 * Math.PI) < 1e-3),
    ),
    ['Sphere w0,0,3 5', 'SrfPt -10,-10,0 10,-10,0 10,10,0 -10,10,0'],
  ),
  c(
    'Project',
    'Project #2 Enter #1 Enter',
    where((d) => d.objects('curve').length === 2 && (d.last().curve?.points.every((p) => Math.abs(p[2]) < 1e-9) ?? false)),
    [...PLATE, 'Line w2,2,5 w8,8,5'],
  ),
  c('DupEdge', 'DupEdge all', count('curve', 12), BOX),
  c('DupBorder', 'DupBorder last Enter', both(count('curve', 1), lastLen(40)), PLATE),
  c('Cap', ['DeleteFaces last 0', 'Cap last Enter'], both(said(/Capped 1 opening, making a solid/), brepVol(500)), BOX),
  c(
    'Fillet',
    'Fillet 1 #1;5,0,0 #2;10,5,0',
    both(
      count('curve', 3),
      where((d) => Math.abs(curveLength(d.objects('curve')[1]?.curve as NurbsCurve) - Math.PI / 2) < 1e-6),
    ),
    ['Line 0,0,0 10,0,0', 'Line 10,0,0 10,10,0'],
  ),
  c('Fillet', 'Fillet 0 #1;5,0,0 #2;12,5,0', count('curve', 2), ['Line 0,0,0 10,0,0', 'Line 12,2,0 12,10,0']),
];
