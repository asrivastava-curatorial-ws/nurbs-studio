import { curveArea, isClosedCurve } from '../../../src/lib/nurbs/more';
import { both, brepVol, type Case, c, count, refused, said, selected, where } from './kit';

const PI = Math.PI;
const BOX = ['Box 0,0,0 10,10,0 5'];
const vol = (d: Parameters<NonNullable<Case['check']>>[0]): number => d.objects('brep').at(-1)?.brep?.volume ?? Number.NaN;
const oneOf =
  (...values: number[]) =>
  (d: Parameters<NonNullable<Case['check']>>[0]) =>
    values.some((v) => Math.abs(vol(d) - v) < 1e-3);

export const SOLID_CASES: readonly Case[] = [
  // A bar cut through its middle falls into two, each by the name of the bar.
  c(
    'BooleanDifference',
    ['SetObjectName #1 Enter bar', 'BooleanDifference #1 Enter #2 Enter'],
    both(
      count('brep', 2),
      said(/2 solids\./),
      where((d) => d.objects('brep').every((o) => o.name === 'bar' && o.brep?.solid && Math.abs(o.brep.volume - 40) < 1e-6)),
    ),
    ['Box 0,0,0 10,2,0 5', 'Box 4,-1,-1 6,3,-1 7'],
  ),
  // Two solids cut by one, which stays.
  c(
    'BooleanDifference',
    'BooleanDifference #1 #2 Enter DeleteInput #3 Enter',
    both(
      count('brep', 5),
      where((d) =>
        d
          .objects('brep')
          .slice(3)
          .every((o) => Math.abs((o.brep?.volume ?? 0) - 500) < 1e-6),
      ),
    ),
    ['Box 0,0,0 10,10,0 10', 'Box 20,0,0 30,10,0 10', 'Box -1,-1,5 31,11,5 10'],
  ),
  c(
    'BooleanIntersection',
    'BooleanIntersection #1 #2 Enter #3 Enter',
    both(
      count('brep', 2),
      where((d) => d.objects('brep').every((o) => Math.abs((o.brep?.volume ?? 0) - 500) < 1e-6)),
    ),
    ['Box 0,0,0 10,10,0 10', 'Box 20,0,0 30,10,0 10', 'Box -1,-1,5 31,11,5 10'],
  ),
  refused('BooleanIntersection', 'BooleanIntersection #1 Enter #2 Enter', /They have nothing in common\./, ['Box 0,0,0 10,10,0 10', 'Box 20,0,0 30,10,0 10']),
  refused('BooleanDifference', 'BooleanDifference #1 Enter #2 Enter', /Nothing would be left/, ['Box 0,0,0 10,10,0 10', 'Box -1,-1,-1 11,11,-1 20']),
  c('BooleanUnion', 'BooleanUnion all Enter', both(count('brep', 2), said(/2 solids: they do not all touch\./)), ['Box 0,0,0 10,10,0 10', 'Box 5,5,0 15,15,0 10', 'Box 40,0,0 50,10,0 10']),
  c('ExtrudeCrvToPoint', 'ExtrudeCrvToPoint all Enter 0,0,9', count('surface', 2), ['Circle 0,0,0 5', 'Circle 0,0,0 3']),
  c('WireCut', 'WireCut #3 #1 #2 Enter', both(count('brep', 4), said(/4 pieces\./)), ['Box 0,0,0 10,10,0 10', 'Box 20,0,0 30,10,0 10', 'Line -5,5,0 40,5,0']),
  c('Box', 'Box 0,0,0 10,10,0 5', brepVol(500)),
  c('Box', 'Box Diagonal 0,0,0 10,10,5', brepVol(500)),
  c('Box', 'Box Center 0,0,0 5,5,0 4', brepVol(400)),
  // On the Front construction plane the box stands along the world's −y.
  c(
    'Box',
    ['SetView Front', 'Box 0,0,0 10,10,0 5'],
    both(
      brepVol(500),
      where((d) => {
        const m = d.last().brep?.mesh.vertices ?? [];
        const ys = m.filter((_, i) => i % 3 === 1);
        return Math.abs(Math.min(...ys) + 5) < 1e-6 && Math.abs(Math.max(...ys)) < 1e-6;
      }),
    ),
  ),
  c('Sphere', 'Sphere 0,0,0 3', brepVol(36 * PI)),
  c('Sphere', 'Sphere Diameter 0,0,0 6,0,0', brepVol(36 * PI)),
  c('Ellipsoid', 'Ellipsoid 0,0,0 5 3 2', brepVol(40 * PI, 2)),
  // OpenCascade integrates over the rational surface, so the volume is good to a few parts in a thousand.
  c(
    'Paraboloid',
    'Paraboloid 0,0,0 2 5',
    where((d) => Math.abs(vol(d) - 100 * PI) < 1 && d.last().brep?.solid === true),
  ),
  c(
    'Paraboloid',
    'Paraboloid 0,0,0 2 Cap 5',
    where((d) => d.last().brep?.solid === false),
  ),
  c('Cylinder', 'Cylinder 0,0,0 5 10', brepVol(250 * PI)),
  c('Cylinder', 'Cylinder 0,0,0 5 -10', brepVol(250 * PI)),
  c('Tube', 'Tube 0,0,0 5 10 3', brepVol(160 * PI)),
  c('Cone', 'Cone 0,0,0 5 10', brepVol((250 * PI) / 3)),
  c('TruncatedCone', 'TCone 0,0,0 5 10 2', brepVol(130 * PI)),
  c('Pyramid', 'Pyramid 4 0,0,0 5,5,0 6', brepVol(200)),
  c('TruncatedPyramid', 'TPyramid 4 0,0,0 5,5,0 6 3.5355339059', brepVol(350)),
  c('Torus', 'Torus 0,0,0 5 1', brepVol(10 * PI * PI, 2)),
  c('Pipe', 'Pipe last Enter 1 1', brepVol(10 * PI), ['Line 0,0,0 10,0,0']),
  c('Pipe', 'Pipe last Enter RoundCaps 1 1', brepVol(10 * PI + (4 / 3) * PI, 0.05), ['Line 0,0,0 10,0,0']),
  c('Pipe', 'Pipe last Enter ThickWall 2 2 1', brepVol(30 * PI, 0.05), ['Line 0,0,0 10,0,0']),
  c('Pipe', ['Pipe last Enter 1 1', 'Scale #1 Enter 0,0,0 2'], brepVol(20 * PI), ['Line 0,0,0 10,0,0']),
  // Swelling to 2 half way: two cones without their tips.
  c('Pipe', 'Pipe last Enter Between 1 1 5,0,0 2 Enter', brepVol((2 * PI * 5 * 7) / 3, 0.02), ['Line 0,0,0 10,0,0']),
  // Holding near each end: the radius goes as 1 + 3x² − 2x³.
  c('Pipe', 'Pipe last Enter Local 1 2', brepVol(10 * PI * (2 + 13 / 35), 0.01), ['Line 0,0,0 10,0,0']),
  c(
    'Pipe',
    'Pipe last Enter Cap 1 2',
    where((d) => d.last().brep?.solid === false),
    ['Line 0,0,0 10,0,0'],
  ),
  c(
    'FilletEdge',
    'FilletEdge all 1',
    where((d) => vol(d) < 500 && vol(d) > 450),
    BOX,
  ),
  c(
    'FilletEdge',
    'FilletEdge 0 Variable 0.5 1.5',
    where((d) => vol(d) < 500 && vol(d) > 480),
    BOX,
  ),
  c(
    'Shell',
    'Shell last 0 0.5',
    where((d) => vol(d) < 300 && vol(d) > 100),
    BOX,
  ),
  c(
    'DeleteFaces',
    'DeleteFaces last 0',
    where((d) => d.last().brep?.solid === false && d.last().brep?.faces === 5),
    BOX,
  ),
  c(
    'MergeAllCoplanarFaces',
    'MergeAllFaces last Enter',
    both(
      brepVol(1000),
      where((d) => d.last().brep?.faces === 6),
    ),
    [...BOX, 'Box 10,0,0 20,10,0 5', 'BooleanUnion #1 #2 Enter'],
  ),
  c('Boolean2Objects', 'Boolean2Objects #1 #2 Intersection', brepVol(250), [...BOX, 'Box 5,0,0 15,10,0 5']),
  c('Boolean2Objects', 'Boolean2Objects #1 #2 BMinusA', brepVol(250), [...BOX, 'Box 5,0,0 15,10,0 5']),
  c('MakeHole', 'MakeHole #2 Enter #1 0', brepVol(500 - 20 * PI), [...BOX, 'Circle 5,5,0 2']),
  c('MakeHole', 'MakeHole #2 Enter #1 2', brepVol(500 - 8 * PI), [...BOX, 'Circle 5,5,0 2']),
  c('RoundHole', 'RoundHole #1;w5,5,5 4 2', brepVol(500 - 8 * PI), BOX),
  c('WireCut', 'WireCut #2 #1 Enter', both(count('brep', 2), said(/2 pieces/)), [...BOX, 'Line -1,5,0 11,5,0']),
  c('Boss', 'Boss #2 #1 3', brepVol(500 + 12 * PI), [...BOX, 'Circle w5,5,5 2']),
  c('PushPull', 'PushPull last 0 2', where(oneOf(600, 700)), BOX),
  c('PushPull', 'MoveFace last 0 -2', where(oneOf(400, 300)), BOX),
  c(
    'SplitFace',
    'SplitFace #1 #2 Enter',
    where((d) => d.objects('brep').length === 1 && d.objects('brep')[0]?.brep?.faces === 2),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line -1,5,0 11,5,0'],
  ),
  c('Clash', 'Clash all Enter Enter 0', both(said(/1 clash: /), selected(2)), [...BOX, 'Box 5,0,0 15,10,0 5', 'Box 30,0,0 40,10,0 5']),
  c('Clash', 'Clash all Enter Enter 0', said(/No clashes/), [...BOX, 'Box 11,0,0 15,10,0 5']),
  c('Clash', 'Clash #1 Enter #2 Enter 2', said(/1 clash: .*1 apart/), [...BOX, 'Box 11,0,0 15,10,0 5']),
  c(
    'SolidPtOn',
    ['Box 0,0,0 10,10,0 10', 'Sphere 30,0,0 5', 'SolidPtOn #1 Enter'],
    where((d) => d.session.pointsShown(d.objects()[0] as never) && !d.session.pointsShown(d.last())),
  ),
  c(
    'Gear',
    'Gear 0,0,0 20 1 20 0 5',
    both(
      count('curve', 2),
      said(/Pitch diameter 20/),
      where((d) => {
        const outline = d.objects('curve')[0]?.curve;
        const a = outline ? curveArea(outline)?.area : 0;
        return outline !== undefined && isClosedCurve(outline, 1e-6) && a !== undefined && a > 290 && a < 340;
      }),
    ),
  ),
];
