import { curveDerivs, curveDomain, curveLength, curvePoint, curveTangent, dist, surfaceNormal, surfacePoint } from '../../../src/lib/nurbs/core';
import { boundsOf, type ModelObject } from '../../../src/lib/nurbs/model';
import { curveEndPoint, curveStartPoint, isClosedCurve, surfaceArea, surfaceClosest, surfaceEdge } from '../../../src/lib/nurbs/more';
import { closedWay } from '../../../src/lib/nurbs/srfedit';
import { both, type Case, c, count, refused, said, where } from './kit';

const curveOf = (o: ModelObject) => o.curve as NonNullable<ModelObject['curve']>;
const surfaceOf = (o: ModelObject) => o.surface as NonNullable<ModelObject['surface']>;
const near = (a: readonly number[] | undefined, b: readonly number[], eps = 1e-6): boolean => a?.every((v, i) => Math.abs(v - (b[i] as number)) < eps) === true;
// An L of three segments, a wavy curve of 40 across, a flat sheet with 5 by 5 control points, and a tube that closes on itself.
const STEPS = ['Polyline 0,0,0 10,0,0 10,10,0 20,10,0 Enter'];
const WAVE = ['InterpCrv 0,0,0 10,6,0 20,-4,0 30,6,0 40,0,0 Enter'];
const SHEET = ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Rebuild last Enter 5 3'];
const TUBE = ['Line w5,0,0 w5,0,10', 'Revolve last Enter 0,0,0 0,0,1 360', 'Delete #1 Enter'];

export const SURFACING2_CASES: readonly Case[] = [
  // The middle segment goes up by 5: its two corners go with it, the far ends stay.
  c(
    'MoveCrv',
    'MoveCrv last;10,5,0 0,0,0 0,0,5',
    where((d) => {
      const p = curveOf(d.last()).points;
      return near(p[0], [0, 0, 0]) && near(p[1], [10, 0, 5]) && near(p[2], [10, 10, 5]) && near(p[3], [20, 10, 0]);
    }),
    STEPS,
  ),
  // A square: its first side moved keeps the square closed.
  c(
    'MoveCrv',
    'MoveCrv last;5,0,0 0,0,0 0,-3,0',
    where((d) => isClosedCurve(curveOf(d.last()), 1e-9) && near(boundsOf([d.last()])?.min, [0, -3, 0]) && near(boundsOf([d.last()])?.max, [10, 10, 0])),
    ['Rectangle 0,0,0 10,10,0'],
  ),
  refused('MoveCrv', 'MoveCrv last;5,0,0 0,0,0 0,0,5', /has no corners/, ['Line 0,0,0 10,0,0']),

  // Dragged up by the middle with both ends held: as long as before, and the ends where they were.
  c(
    'FixedLengthCrvEdit',
    'FixedLengthCrvEdit last;20,-4,0 Both 20,3,0',
    both(
      said(/The curve is ([\d.]+) long, as it was \(\1\)\./),
      where((d) => Math.abs(curveLength(curveOf(d.last())) - 57.29772) < 1e-3),
      where((d) => near(curveStartPoint(curveOf(d.last())), [0, 0, 0], 1e-4) && near(curveEndPoint(curveOf(d.last())), [40, 0, 0], 1e-4)),
      where((d) => {
        const c2 = curveOf(d.last());
        const [a, b] = curveDomain(c2);
        // The point dragged passes within a hair of where it was sent.
        let best = Number.POSITIVE_INFINITY;
        for (let i = 0; i <= 400; i++) best = Math.min(best, dist(curvePoint(c2, a + ((b - a) * i) / 400), [20, 3, 0]));
        return best < 1e-3;
      }),
    ),
    WAVE,
  ),
  // With one end free, the free end is drawn after the point.
  c(
    'FixedLengthCrvEdit',
    'FixedLengthCrvEdit last;40,0,0 Start 30,20,0',
    where((d) => near(curveStartPoint(curveOf(d.last())), [0, 0, 0], 1e-4) && dist(curveEndPoint(curveOf(d.last())), [30, 20, 0]) < 1e-6 && Math.abs(curveLength(curveOf(d.last())) - 57.29772) < 1e-3),
    WAVE,
  ),
  refused('FixedLengthCrvEdit', 'FixedLengthCrvEdit last;20,-4,0 Both 20,900,0', /cannot go that far/, WAVE),

  // The handlebar's middle moves the point and keeps the direction there; its end turns the direction and keeps the point.
  c(
    'HBar',
    'HBar last;20,-4,0 Point 20,2,0',
    where((d) => {
      const c2 = curveOf(d.last());
      const [a, b] = curveDomain(c2);
      let [best, at] = [Number.POSITIVE_INFINITY, a];
      for (let i = 0; i <= 2000; i++) {
        const u = a + ((b - a) * i) / 2000;
        const gap = dist(curvePoint(c2, u), [20, 2, 0]);
        if (gap < best) [best, at] = [gap, u];
      }
      // It passes through the new place, still running level there as it did at the bottom of its dip.
      return best < 1e-3 && Math.abs(curveTangent(c2, at)[1]) < 0.02 && near(curveStartPoint(c2), [0, 0, 0]) && near(curveEndPoint(c2), [40, 0, 0]);
    }),
    WAVE,
  ),
  c(
    'HBar',
    'HBar last;20,-4,0 Handle 23,-1,0',
    where((d) => {
      const c2 = curveOf(d.last());
      const [a, b] = curveDomain(c2);
      let [best, at] = [Number.POSITIVE_INFINITY, a];
      for (let i = 0; i <= 2000; i++) {
        const u = a + ((b - a) * i) / 2000;
        const gap = dist(curvePoint(c2, u), [20, -4, 0]);
        if (gap < best) [best, at] = [gap, u];
      }
      const t = curveTangent(c2, at);
      // Still through the same point, now leaving it at 45 degrees; three times the handle is the derivative there.
      return best < 0.05 && Math.abs(t[0] - t[1]) < 0.02 && Math.abs(Math.hypot(...(curveDerivs(c2, at, 1)[1] as number[])) - 3 * Math.hypot(3, 3)) < 0.3;
    }),
    WAVE,
  ),
  // On a sheet: the middle is lifted by 4 and the sheet stays level there; the corners stay.
  c(
    'HBar',
    'HBar last;5,5,0 Point 5,5,4',
    where((d) => {
      const s = surfaceOf(d.last());
      const [u, v] = surfaceClosest(s, [5, 5, 4]);
      return dist(surfacePoint(s, u, v), [5, 5, 4]) < 1e-4 && Math.abs(surfaceNormal(s, u, v)[2]) > 0.9999 && near(surfacePoint(s, 0, 0), [0, 0, 0]) && near(s.points[4]?.[4], [10, 10, 0]);
    }),
    SHEET,
  ),
  c(
    'HBar',
    'HBar last;5,5,0 HandleU 8,5,3',
    where((d) => {
      const s = surfaceOf(d.last());
      const [u, v] = surfaceClosest(s, [5, 5, 0]);
      // Through the same point, now tilted along one way and level along the other.
      const n = surfaceNormal(s, u, v);
      return dist(surfacePoint(s, u, v), [5, 5, 0]) < 1e-3 && Math.abs(n[2]) < 0.75 && Math.abs(n[2]) > 0.65;
    }),
    SHEET,
  ),

  // The end is pushed out to twice as far along its own direction: the second control point goes from 6 along to 12.
  c(
    'EndBulge',
    'EndBulge last;0,0,0 Tangency 2',
    where((d) => near(curveOf(d.last()).points[1], [12, 0, 0]) && near(curveOf(d.last()).points[2], [12, 3, 0]) && near(curveOf(d.last()).points[0], [0, 0, 0])),
    ['Curve 0,0,0 6,0,0 12,3,0 18,3,0 24,0,0 30,0,0 Enter'],
  ),
  // Keeping the curvature, only the third point from the end moves, along the end's own direction: by twice the first step of 6.
  c(
    'EndBulge',
    'EndBulge last;30,0,0 Curvature 3',
    where((d) => {
      const p = curveOf(d.last()).points;
      return near(p[5], [30, 0, 0]) && near(p[4], [24, 0, 0]) && near(p[3], [18 - 12, 3, 0]);
    }),
    ['Curve 0,0,0 6,0,0 12,3,0 18,3,0 24,0,0 30,0,0 Enter'],
  ),
  // Along an edge of a sheet: every line across that edge is reshaped alike.
  c(
    'EndBulge',
    'EndBulge last;5,0,0 Tangency 2',
    where((d) => surfaceOf(d.last()).points.every((row) => Math.abs(((row[1] as number[])[1] as number) - 10 / 3) < 1e-3) && near(surfaceEdge(surfaceOf(d.last()), 'v0').points[0], [0, 0, 0])),
    SHEET,
  ),
  refused('EndBulge', 'EndBulge last;0,0,0 Curvature 2', /needs four control points/, ['Line 0,0,0 10,0,0']),

  // Two arcs of one circle, drawn apart, become one curve with no joint between them.
  c('MergeCrv', 'MergeCrv all Enter', both(said(/2 curves merged into 1; 1 joint smoothed out\./), count('curve', 1)), [
    'InterpCrv 0,0,0 10,6,0 20,-4,0 30,6,0 40,0,0 Enter',
    'Split last Enter Enter 20,-4,0',
  ]),
  // A corner is a joint that stays.
  c('MergeCrv', 'MergeCrv all Enter', both(said(/2 curves merged into 1; 0 joints smoothed out\./), count('curve', 1)), ['Line 0,0,0 10,0,0', 'Line 10,0,0 10,10,0']),

  // A sheet of 5 by 5 cubic control points has two spans each way: four pieces, of the same area together.
  c(
    'ConvertToSingleSpans',
    'ConvertToSingleSpans all Enter',
    both(
      said(/1 surface cut into 4 single-span surfaces\./),
      count('surface', 4),
      where((d) => Math.abs(d.objects('surface').reduce((sum, o) => sum + surfaceArea(surfaceOf(o)).area, 0) - 100) < 1e-6 && d.objects('surface').every((o) => surfaceOf(o).points.length === 4)),
    ),
    SHEET,
  ),
  c(
    'RebuildUV',
    'RebuildUV last Enter U 9',
    both(
      said(/Rebuilt along u with 9 control points; the surface moved by 0 at most\./),
      where((d) => surfaceOf(d.last()).points.length === 9 && surfaceOf(d.last()).points[0]?.length === 5),
    ),
    SHEET,
  ),
  c(
    'RebuildUV',
    'RebuildUV last Enter V 7',
    where((d) => surfaceOf(d.last()).points.length === 5 && surfaceOf(d.last()).points[0]?.length === 7 && surfaceOf(d.last()).degreeV === 3),
    SHEET,
  ),
  // The seam of a tube of radius 5 is moved round to the far side: the tube is the same, its first edge now through (-5, 0).
  c(
    'SrfSeam',
    'SrfSeam last;-5,0,5',
    where((d) => {
      const s = surfaceOf(d.last());
      const way = closedWay(s);
      const seam = surfaceEdge(s, way === 'u' ? 'u0' : 'v0');
      return (
        way !== null &&
        Math.abs(surfaceArea(s).area - 2 * Math.PI * 5 * 10) < 0.05 &&
        Math.abs(curvePoint(seam, curveDomain(seam)[0])[0] + 5) < 1e-6 &&
        Math.abs(curvePoint(seam, curveDomain(seam)[0])[1]) < 1e-6
      );
    }),
    TUBE,
  ),
  refused('SrfSeam', 'SrfSeam last;5,5,0', /does not close on itself/, SHEET),
  // The edge y = 0 of a flat sheet is made to leave straight up: the row next to it stands above the edge.
  c(
    'SetSurfaceTangent',
    'SetSurfaceTangent last;5,0,0 0,0,0 0,0,1',
    where((d) =>
      surfaceOf(d.last()).points.every(
        (row) => near(row[1], [row[0]?.[0] as number, 0, dist(row[0] as number[], [row[0]?.[0] as number, 2.5, 0]) > 0 ? (row[1]?.[2] as number) : 0]) && (row[1]?.[2] as number) > 1,
      ),
    ),
    SHEET,
  ),
  // A ribbon 2 wide outside a circle of radius 5: a ring of area pi (49 - 25).
  c(
    'RibbonOffset',
    'RibbonOffset last 2 20,0,0',
    both(
      count('curve', 2),
      count('surface', 1),
      where((d) => Math.abs(surfaceArea(surfaceOf(d.last())).area - Math.PI * 24) < 0.05 && d.last().name === 'Ribbon'),
    ),
    ['Circle 0,0,0 5'],
  ),
  c(
    'RibbonOffset',
    'RibbonOffset last 2 0,0,0',
    where((d) => Math.abs(surfaceArea(surfaceOf(d.last())).area - Math.PI * 16) < 0.05),
    ['Circle 0,0,0 5'],
  ),

  // Two flat sheets side by side in one plane run on into each other; turned up, they meet at a crease of 90 degrees; moved apart, they are apart.
  c(
    'EdgeContinuity',
    'EdgeContinuity #1;9,5,0 #2;11,5,0',
    both(said(/Apart by 0 at most; 0° between the surfaces at most; curvature differs by 0% at most\./), said(/That is G2: curvature runs on/)),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt 10,0,0 20,0,0 20,10,0 10,10,0'],
  ),
  c('EdgeContinuity', 'EdgeContinuity #1;9,5,0 #2;10,5,1', both(said(/90° between the surfaces at most/), said(/That is G0: they touch, with a crease/)), [
    'SrfPt 0,0,0 10,0,0 10,10,0 0,10,0',
    'SrfPt 10,0,0 10,0,10 10,10,10 10,10,0',
  ]),
  c('EdgeContinuity', 'EdgeContinuity #1;9,5,0 #2;13,5,0', both(said(/Apart by 2 at most/), said(/That is apart \(not joined in position\)/)), [
    'SrfPt 0,0,0 10,0,0 10,10,0 0,10,0',
    'SrfPt 12,0,0 20,0,0 20,10,0 12,10,0',
  ]),
  // A flat sheet meets a quarter of a tube of radius 5 that leaves it level: tangent, but the curvature jumps from none to 1/5.
  c(
    'EdgeContinuity',
    'EdgeContinuity #1;9,5,0 last;10.5,5,0.1',
    both(said(/Apart by 0(\.0+\d)? at most; 0(\.\d+)?° between the surfaces at most; curvature differs by 100% at most\./), said(/That is G1: tangent, with a change of curvature/)),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Arc Center w10,0,5 w10,0,0 w15,0,5', 'Arc Center w10,10,5 w10,10,0 w15,10,5', 'Loft #2 #3 Enter Normal No'],
  ),
  refused('EdgeContinuity', 'EdgeContinuity #1;9,5,0 #1;1,5,0', /two different surfaces/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0']),

  // A line 2 above a dome is laid on it: it is then on the dome, with the same degree and number of control points.
  c(
    'FitCurveToSurface',
    'FitCurveToSurface #2 Enter #1',
    both(
      said(/1 curve on the surface, off it by 0(\.0\d+)? at most\./),
      count('curve', 2),
      where((d) => curveOf(d.last()).points.length === curveOf(d.objects()[1] as ModelObject).points.length && (curveOf(d.last()).points[3]?.[2] as number) > 0.5),
    ),
    [...SHEET, 'HBar last;5,5,0 Point 5,5,3', 'InterpCrv 1,5,6 3,5,6 5,5,6 7,5,6 9,5,6 Enter'],
  ),
  // A short line across the middle of a sheet 10 wide is carried on to both of its edges.
  c(
    'ExtendCrvOnSrf',
    'ExtendCrvOnSrf #2;6,5,0 #1 Both',
    both(
      said(/The curve is now 10 long \(it was 2\)\./),
      where((d) => near(curveStartPoint(curveOf(d.last())), [0, 5, 0], 1e-6) && near(curveEndPoint(curveOf(d.last())), [10, 5, 0], 1e-6)),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line 4,5,0 6,5,0'],
  ),
  c(
    'ExtendCrvOnSrf',
    'ExtendCrvOnSrf #2;6,5,0 #1 ThisEnd',
    where((d) => near(curveStartPoint(curveOf(d.last())), [4, 5, 0], 1e-6) && near(curveEndPoint(curveOf(d.last())), [10, 5, 0], 1e-6)),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line 4,5,0 6,5,0'],
  ),
  refused('ExtendCrvOnSrf', 'ExtendCrvOnSrf #2;9,5,0 #1 Both', /already reaches/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line 0,5,0 10,5,0']),

  // Four posts along a line on an upright sheet (x = 0): each lies over on its side, standing off the sheet along x.
  c(
    'ArrayCrvOnSrf',
    'ArrayCrvOnSrf #3 Enter 50,0,0 #2 #1 4',
    both(
      said(/4 copies along the curve\./),
      count('brep', 5),
      where((d) => {
        const b = boundsOf(d.objects('brep').slice(1));
        // The posts are 6 long and now reach 6 out from the sheet, at heights from 1 to 9.
        return b !== null && Math.abs(Math.max(Math.abs(b.min[0]), Math.abs(b.max[0])) - 6) < 1e-6 && Math.abs(b.min[2] - 0) < 1e-6 && Math.abs(b.max[2] - 10) < 1e-6;
      }),
    ),
    ['SrfPt w0,0,0 w0,10,0 w0,10,10 w0,0,10', 'Line w0,5,1 w0,5,9', 'Cylinder 50,0,0 1 6'],
  ),
  // A small circle is stood across the edge y = 0 of a flat sheet, at two places.
  c(
    'OrientCrvToEdge',
    'OrientCrvToEdge #2 30,0,0 #1;2,0,0 #1;8,0,0 Enter',
    both(
      count('curve', 3),
      where((d) => {
        const [a, b] = d.objects('curve').slice(1) as [ModelObject, ModelObject];
        const [ba, bb] = [boundsOf([a]), boundsOf([b])];
        // Each copy lies in a plane x = constant (across the edge), at x = 2 and x = 8.
        return ba !== null && bb !== null && Math.abs(ba.max[0] - ba.min[0]) < 1e-6 && Math.abs(ba.min[0] - 2) < 1e-6 && Math.abs(bb.min[0] - 8) < 1e-6 && Math.abs(ba.max[2] - ba.min[2] - 2) < 1e-6;
      }),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Circle 30,0,0 1'],
  ),

  // A plane x = 5 through a line, a box and a mesh box: a point, and an outline round each solid.
  c(
    'InfinitePlane',
    'InfinitePlane all Enter Vertical 5,-20,0 5,20,0',
    both(
      said(/2 curves and 1 point where the plane cuts\./),
      where(
        (d) =>
          d
            .objects('curve')
            .slice(1)
            .every((o) => Math.abs(curveLength(curveOf(o)) - 30) < 1e-6) && near(d.objects('point')[0]?.point, [5, 30, 0]),
      ),
    ),
    ['Line 0,30,0 10,30,0', 'Box 0,0,0 10,10,0 5', 'MeshBox 0,-15,0 10,-5,0 5 1'],
  ),
  c('InfinitePlane', 'InfinitePlane all Enter 3Point 0,0,2 10,0,2 0,10,2', said(/1 curve and 0 points where the plane cuts\./), ['Box 0,0,0 10,10,0 5']),
  c('InfinitePlane', 'InfinitePlane all Enter CPlane 0,0,50', said(/The plane meets none of those objects\./), ['Box 0,0,0 10,10,0 5']),
  refused('InfinitePlane', 'InfinitePlane all Enter 3Point 0,0,0 5,0,0 10,0,0', /lie on one line/, ['Box 0,0,0 10,10,0 5']),

  // Points let fall on a box 5 high standing on nothing: those over the box land on its top, the rest meet nothing.
  c(
    'DrapePt',
    'DrapePt -5,-5,0 15,15,0 5',
    both(
      said(/9 points draped; 16 met nothing and were left out\./),
      count('cloud', 1),
      where((d) => (d.last().cloud?.points ?? []).every((v, i) => i % 3 !== 2 || Math.abs(v - 5) < 1e-9) && d.last().name === 'Draped points'),
    ),
    ['Box 0,0,0 10,10,0 5'],
  ),
  refused('DrapePt', 'DrapePt 50,50,0 60,60,0 5', /No point met anything/, ['Box 0,0,0 10,10,0 5']),
  refused('DrapePt', 'DrapePt 0,0,0 10,10,0 5', /nothing with faces/, ['Line 0,0,0 10,0,0']),

  // A cloud of three rings at heights 0, 4 and 8: contours 4 apart find the three of them.
  c(
    'PointCloudContour',
    'PointCloudContour last w0,0,0 w0,0,10 4 0.5',
    both(
      said(/3 contours through the cloud\./),
      count('curve', 3),
      where((d) => d.objects('curve').every((o) => o.name === 'Cloud contour' && curveOf(o).points.length === 4)),
    ),
    ['Points w5,0,0 w0,5,0 w-5,0,0 w0,-5,0 w5,0,4 w0,5,4 w-5,0,4 w0,-5,4 w5,0,8 w0,5,8 w-5,0,8 w0,-5,8 Enter', 'PointCloud all Enter'],
  ),
  refused('PointCloudContour', 'PointCloudContour last w0,0,0 w0,0,10 4 0.001', /No plane has two points/, ['Points w5,0,1 w0,5,3 w-5,0,5 Enter', 'PointCloud all Enter']),

  c(
    'ZoomEnds',
    'ZoomEnds all Enter',
    where((d) => d.host.view.log.includes('zoom:box:all')),
    WAVE,
  ),
];
