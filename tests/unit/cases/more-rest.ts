import { curveLength } from '../../../src/lib/nurbs/core';
import { meshArea } from '../../../src/lib/nurbs/mesh';
import { boundsOf, type ModelObject } from '../../../src/lib/nurbs/model';
import { curveArea } from '../../../src/lib/nurbs/more';
import { both, type Case, c, count, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const cam = (d: D, v?: number) => d.host.view.camera(v);
const near = (a: readonly number[] | undefined, b: readonly number[], eps = 1e-6): boolean => a !== undefined && a.length === b.length && a.every((v, i) => Math.abs(v - (b[i] as number)) < eps);
const obj = (d: D, i: number) => d.objects()[i] as ModelObject;
const SQUARES = ['Rectangle 0,0,0 10,10,0', 'Rectangle 5,5,0 15,15,0'];
// A boat of a sort: a box 10 long, 4 wide and 3 deep with its bottom at z = -2, floating with the water at z = 0.
const HULL = ['Box 0,0,-2 10,4,-2 3'];

export const REST_CASES: readonly Case[] = [
  // The test view's eye is at -20,-28,20, looking at the origin through a 33 mm lens.
  c('ViewportProperties', 'ViewportProperties List', said(/Perspective: eye at -20,-28,20, looking at 0,0,0; perspective, lens 33 mm\./)),
  c(
    'ViewportProperties',
    ['ViewportProperties Lens 85', 'ViewportProperties Eye 0,-50,10', 'ViewportProperties Target 0,0,5'],
    where((d) => Math.abs(cam(d).lens - 85) < 1e-9 && near(cam(d).position, [0, -50, 10]) && near(cam(d).target, [0, 0, 5])),
  ),
  c(
    'ViewportProperties',
    'ViewportProperties Projection Parallel',
    where((d) => cam(d).parallel),
  ),
  // Twice the lens from twice as far: what is looked at stays as large in the picture.
  c(
    'DollyZoom',
    'DollyZoom 66',
    both(
      said(/Lens 66 mm, from \d+(\.\d+)? away\./),
      where((d) => cam(d).lens === 66 && near(cam(d).position, [-40, -56, 40]) && near(cam(d).target, [0, 0, 0])),
    ),
  ),
  refused('DollyZoom', 'DollyZoom 66', /A parallel view has no lens to change/, ['ViewportProperties Projection Parallel']),
  // The eye moves with what it looks at: the view is not turned.
  c(
    'MoveTargetToObjects',
    'MoveTargetToObjects last Enter',
    where((d) => near(cam(d).target, [5, 5, 2.5]) && near(cam(d).position, [-15, -23, 22.5])),
    ['Box 0,0,0 10,10,0 5'],
  ),
  // Squarely at a flat sheet from above, as far off as the eye was: hypot(20, 28, 20).
  c(
    'OrientCameraToSrf',
    'OrientCameraToSrf last;5,5,0',
    where((d) => near(cam(d).target, [5, 5, 0]) && near(cam(d).position, [5, 5, Math.hypot(20, 28, 20)]) && near(cam(d).up, [0, 1, 0])),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'],
  ),
  // Worked in a parallel view, the other parallel views take its target and its size.
  c(
    'SynchronizeViews',
    ['SetActiveViewport Top', 'ViewportProperties Target 7,8,0', 'SynchronizeViews'],
    both(
      said(/2 views set to match Top\./),
      where((d) => near(cam(d, 1).target, [7, 8, 0]) && near(cam(d, 2).target, [7, 8, 0]) && cam(d, 1).half === cam(d).half),
    ),
  ),
  c(
    'NextOrthoViewport',
    'NextOrthoViewport',
    where((d) => d.host.view.active() === 0),
  ),
  c(
    'NextPerspectiveViewport',
    ['SetActiveViewport Top', 'NextPerspectiveViewport'],
    where((d) => d.host.view.active() === 3),
  ),

  c(
    'BringToFront',
    'BringToFront #1 Enter',
    where((d) => obj(d, 0).order === 1 && obj(d, 1).order === undefined),
    SQUARES,
  ),
  c(
    'BringToFront',
    ['BringToFront #1 Enter', 'BringToFront #2 Enter'],
    where((d) => obj(d, 0).order === 1 && obj(d, 1).order === 2),
    SQUARES,
  ),
  c(
    'SendToBack',
    'SendToBack #2 Enter',
    where((d) => obj(d, 1).order === -1),
    SQUARES,
  ),
  c(
    'BringForward',
    ['BringForward #1 Enter', 'BringForward #1 Enter'],
    where((d) => obj(d, 0).order === 2),
    SQUARES,
  ),
  // Forward and back again is where it lay.
  c(
    'SendBackward',
    ['BringForward #1 Enter', 'SendBackward #1 Enter'],
    where((d) => obj(d, 0).order === undefined),
    SQUARES,
  ),
  c(
    'ClearDrawOrder',
    ['BringToFront #1 Enter', 'SendToBack #2 Enter', 'ClearDrawOrder'],
    both(
      said(/2 objects back in their own place\./),
      where((d) => d.objects().every((o) => o.order === undefined)),
    ),
    SQUARES,
  ),

  // Stretched to three times its height off the ground, and no wider.
  c(
    'ScaleByPlane',
    'ScaleByPlane last Enter 0,0,0 3',
    where((d) => near(boundsOf([d.last()])?.max, [10, 10, 15], 1e-6)),
    ['Box 0,0,0 10,10,0 5'],
  ),
  // Two unit boxes spread to twice their distance about the origin: each keeps its size.
  c(
    'ScalePositions',
    'ScalePositions all Enter 0,0,0 2',
    where((d) => near(boundsOf([obj(d, 0)])?.min, [10.5, 0.5, 0.5]) && near(boundsOf([obj(d, 0)])?.max, [11.5, 1.5, 1.5]) && near(boundsOf([obj(d, 1)])?.min, [-11.5, 0.5, 0.5])),
    ['Box 5,0,0 6,1,0 1', 'Box -6,0,0 -5,1,0 1'],
  ),
  // Two crossing lines of one set and one line of the other: two points, and not the point where the first two cross each other.
  c('IntersectTwoSets', 'IntersectTwoSets #1 #2 Enter #3 Enter', both(said(/2 intersections\./), count('point', 2)), ['Line 0,0,0 10,10,0', 'Line 0,10,0 10,0,0', 'Line 0,2,0 10,2,0']),
  c('IntersectTwoSets', 'IntersectTwoSets #1 Enter #2 Enter', said(/The two sets do not meet\./), ['Line 0,0,0 10,0,0', 'Line 0,5,0 10,5,0']),
  // Four points of the plane z = x: the surface fitted through them lies in it.
  c(
    'PlaneThroughPt',
    'PlaneThroughPt all Enter',
    both(
      said(/A plane through 4 points; the furthest lies 0 off it\./),
      count('surface', 1),
      where((d) => (d.last().surface?.points.flat() ?? []).every((p) => Math.abs(p[2] - p[0]) < 1e-9)),
    ),
    ['Points 0,0,0 10,0,10 10,10,10 0,10,0 Enter'],
  ),
  refused('PlaneThroughPt', 'PlaneThroughPt all Enter', /lie on one line/, ['Points 0,0,0 5,0,0 10,0,0 Enter']),
  // Through a box 10 by 10 by 5 along x = 5: upright, and larger than the box each way.
  c(
    'CutPlane',
    'CutPlane #1 Enter 5,-2,0 5,12,0 Enter',
    both(
      count('surface', 1),
      where((d) => {
        const b = boundsOf([d.last()]);
        return b !== null && Math.abs(b.min[0] - 5) < 1e-9 && Math.abs(b.max[0] - 5) < 1e-9 && b.min[1] < 0 && b.max[1] > 10 && b.min[2] < 0 && b.max[2] > 5;
      }),
    ),
    ['Box 0,0,0 10,10,0 5'],
  ),
  // A flat sheet rebuilt to four rows each way: the curve through its second row along u runs straight across.
  c(
    'CurveThroughSrfControlPt',
    'CurveThroughSrfControlPt #1 U 1',
    both(
      count('curve', 1),
      where((d) => Math.abs(curveLength(d.last().curve as NonNullable<ModelObject['curve']>) - 10) < 1e-6),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Rebuild last Enter 4 3'],
  ),
  // A flat mesh laid onto a sheet that stands upright at x = 20: the copy lies in the sheet and fills it.
  c(
    'ApplyMesh',
    'ApplyMesh #1 Enter #2',
    both(
      count('mesh', 2),
      where((d) => {
        const b = boundsOf([d.last()]);
        return b !== null && near(b.min, [20, 0, 0]) && near(b.max, [20, 10, 10]) && Math.abs(meshArea(d.last().mesh as NonNullable<ModelObject['mesh']>) - 100) < 1e-6;
      }),
    ),
    ['MeshPlane 0,0,0 4,4,0 2 2', 'SrfPt 20,0,0 20,10,0 20,10,10 20,0,10'],
  ),
  c('ApplyMesh', 'ApplyMeshUVN #1 Enter #2', count('mesh', 2), ['MeshPlane 0,0,0 4,4,0 2 2', 'SrfPt 20,0,0 20,10,0 20,10,10 20,0,10']),
  c('HistoryUpdate', 'HistoryUpdate', said(/1 object made again from what it follows\./), ['History On', 'Circle 0,0,0 5', 'Offset last 1 20,0,0']),
  c('HistoryUpdate', 'HistoryUpdate', said(/0 objects made again/), ['Circle 0,0,0 5']),
  // Kept where it stood, moved away, and put back.
  c(
    'NamedPosition',
    ['NamedPosition Save all Enter Home', 'Move all Enter 0,0,0 50,0,0', 'NamedPosition Restore Home'],
    both(
      said(/1 object put back as in Home\./),
      where((d) => near(boundsOf(d.objects())?.min, [0, 0, 0])),
    ),
    ['Box 0,0,0 10,10,0 5'],
  ),
  c('NamedPosition', ['NamedPosition Save all Enter Home', 'NamedPosition List'], said(/Home \(1 object\)/), ['Box 0,0,0 10,10,0 5']),
  c(
    'NamedPosition',
    ['NamedPosition Save all Enter Home', 'NamedPosition Delete Home'],
    where((d) => Object.keys(d.session.doc.named.positions ?? {}).length === 0),
    ['Box 0,0,0 10,10,0 5'],
  ),
  refused('NamedPosition', 'NamedPosition Restore', /There are no named positions\./),
  c(
    'MatchAnnotation',
    'MatchAnnotation #1 #2 Enter',
    where((d) => obj(d, 1).note?.type === 'text' && (obj(d, 1).note as { height: number }).height === 7),
    ['Text 0,0,0 "Large" 7', 'Text 0,20,0 "Small" 2'],
  ),
  // A loft through lines that are unevenly spaced has uneven knots: afterwards they are even, and its control points are where they were.
  c(
    'MakeUniformUV',
    'MakeUniformUV last Enter Both',
    where((d) => {
      const s = d.last().surface as NonNullable<ModelObject['surface']>;
      return JSON.stringify(s.knotsV) === '[0,0,0,0,1,2,2,2,2]' && JSON.stringify(s.knotsU) === '[0,0,1,1]' && s.points[0]?.length === 5;
    }),
    ['Line 0,0,0 10,0,0', 'Line 0,1,0 10,1,0', 'Line 0,5,0 10,5,2', 'Line 0,6,0 10,6,0', 'Line 0,9,0 10,9,1', 'Loft all Enter Normal No'],
  ),
  c(
    'MakeUniformUV',
    'MakeUniformUV last Enter U',
    where((d) => (d.last().surface?.knotsV[4] ?? 0) < 1),
    ['Line 0,0,0 10,0,0', 'Line 0,1,0 10,1,0', 'Line 0,5,0 10,5,2', 'Line 0,6,0 10,6,0', 'Line 0,9,0 10,9,1', 'Loft all Enter Normal No'],
  ),

  // Two squares 10 across that overlap in a square 5 across: together 175, the first less the second 75, what they share 25.
  c(
    'PlanarUnion',
    'PlanarUnion #1 Enter #2 Enter',
    both(
      said(/1 curve round both regions together\./),
      where((d) => Math.abs((curveArea(d.last().curve as NonNullable<ModelObject['curve']>)?.area ?? 0) - 175) < 1e-6),
    ),
    SQUARES,
  ),
  c(
    'PlanarDifference',
    'PlanarDifference #1 Enter #2 Enter',
    where((d) => Math.abs((curveArea(d.last().curve as NonNullable<ModelObject['curve']>)?.area ?? 0) - 75) < 1e-6),
    SQUARES,
  ),
  c(
    'PlanarIntersection',
    'PlanarIntersection #1 Enter #2 Enter',
    where((d) => Math.abs((curveArea(d.last().curve as NonNullable<ModelObject['curve']>)?.area ?? 0) - 25) < 1e-6),
    SQUARES,
  ),
  refused('PlanarUnion', 'PlanarUnion #1 Enter #2 Enter', /Flat regions need closed curves\./, ['Rectangle 0,0,0 10,10,0', 'Line 0,0,0 5,5,0']),

  // A mesh box seen from the test view's eye, thrown onto the ground: its outline is six-sided.
  c(
    'MeshOutline',
    'MeshOutline last Enter',
    both(
      said(/1 outline curve\./),
      where((d) => {
        const c2 = d.last().curve as NonNullable<ModelObject['curve']>;
        return d.last().name === 'Mesh outline' && c2.points.every((p) => Math.abs(p[2]) < 1e-9) && (curveArea(c2)?.area ?? 0) > 100;
      }),
    ),
    ['MeshBox 0,0,0 10,10,0 5 1'],
  ),
  // An open box of a mesh (a box with its top face taken off) closed with one four-sided face.
  c(
    'PatchSingleFace',
    'PatchSingleFace last Enter',
    both(
      said(/1 hole closed with one face each\./),
      where((d) => Math.abs(meshArea(d.last().mesh as NonNullable<ModelObject['mesh']>) - 400) < 1e-9),
    ),
    ['MeshBox 0,0,0 10,10,0 5 1', 'SelMeshFacesByDraftAngle 0 10 last Enter', 'Delete'],
  ),
  c('PatchSingleFace', 'PatchSingleFace last Enter', said(/Those meshes have no holes\./), ['MeshBox 0,0,0 10,10,0 5 1']),
  // Points of a cloud on the line y = 2 and some far off it: the section along y = 2 takes the near ones in order.
  c(
    'PointCloudSection',
    'PointCloudSection last 0,2,0 10,2,0 0.5',
    both(
      said(/A section through 4 points\./),
      where((d) => Math.abs(curveLength(d.last().curve as NonNullable<ModelObject['curve']>) - Math.hypot(8, 0) - 0) < 3 && d.last().name === 'Cloud section'),
    ),
    ['Points 1,2,0 9,2.2,3 5,1.9,1 3,2.1,0.5 5,8,0 2,-6,1 Enter', 'PointCloud all Enter'],
  ),
  refused('PointCloudSection', 'PointCloudSection last 0,50,0 10,50,0 0.5', /Fewer than two points of the cloud lie that near/, ['Points 1,2,0 9,2,3 5,2,1 Enter', 'PointCloud all Enter']),

  // The box pushes aside 10 · 4 · 2 = 80 of water, whose middle is 1 below the waterline; the waterplane is 10 by 4; the wetted skin is the bottom and the sides up to the water.
  c(
    'Hydrostatics',
    'Hydrostatics last Enter 0 No',
    both(
      said(/At the waterline z = 0: displaced volume 80 mm³; centre of buoyancy at 5,2,-1\./),
      said(/Waterplane area 40 mm², 10 long \(x\) by 4 wide \(y\); wetted surface 96 mm²\./),
      said(/In fresh water that is 80 mg afloat \(polysurface\)\./),
    ),
    HULL,
  ),
  c(
    'Hydrostatics',
    'Hydrostatics last Enter -1 Yes',
    both(
      said(/displaced volume 40 mm³; centre of buoyancy at 5,2,-1\.5\./),
      count('point', 1),
      where((d) => near(d.last().point, [5, 2, -1.5], 1e-6) && d.last().name === 'Centre of buoyancy'),
    ),
    HULL,
  ),
  refused('Hydrostatics', 'Hydrostatics last Enter 50 No', /does not cross that waterline/, HULL),
];
