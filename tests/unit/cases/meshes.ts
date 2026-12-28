import { curveLength, type NurbsCurve } from '../../../src/lib/nurbs/core';
import { faceCount, isClosedMesh, meshArea, meshVolume, type TriMesh } from '../../../src/lib/nurbs/mesh';
import { both, type Case, c, count, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const PI = Math.PI;
const m = (d: D, i = -1): TriMesh => d.objects('mesh').at(i)?.mesh as TriMesh;
const vol = (d: D, i = -1): number => Math.abs(meshVolume(m(d, i)).volume);
const closedWith =
  (volume: number, tolerance: number) =>
  (d: D): boolean =>
    isClosedMesh(m(d)) && Math.abs(vol(d) - volume) <= tolerance;
const MBOX = ['MeshBox 0,0,0 10,10,0 5 1'];
const TWO_BOXES = [...MBOX, 'MeshBox 5,0,0 15,10,0 5 1'];
const SHEET = ['MeshPlane 0,0,0 10,10,0 2 2'];

export const MESH_CASES: readonly Case[] = [
  c('Mesh', 'Mesh last Enter 0.05', both(count('mesh', 1), where(closedWith(500, 1e-6))), ['Box 0,0,0 10,10,0 5']),
  c(
    'Mesh',
    'Mesh all Enter 0.01',
    where((d) => d.objects('mesh').length === 2 && Math.abs(vol(d, 0) - 36 * PI) < 0.6),
    ['Sphere 0,0,0 3', 'SubDBox 20,0,0 24,4,0 4 2'],
  ),
  c(
    'MeshBox',
    'MeshBox 0,0,0 10,10,0 5 2',
    where((d) => closedWith(500, 1e-9)(d) && faceCount(m(d)) === 48),
  ),
  c('MeshSphere', 'MeshSphere 0,0,0 5 UV 24', where(closedWith((4 / 3) * PI * 125, 30))),
  c('MeshSphere', 'MeshSphere 0,0,0 5 Ico 3', where(closedWith((4 / 3) * PI * 125, 15))),
  c('MeshEllipsoid', 'MeshEllipsoid 0,0,0 5 3.5 2', where(closedWith((4 / 3) * PI * 35, 6))),
  c('MeshCylinder', 'MeshCylinder 0,0,0 5 10 24', where(closedWith(250 * PI, 12))),
  c('MeshCone', 'MeshCone 0,0,0 5 10 24', where(closedWith((250 * PI) / 3, 4))),
  c('MeshTruncatedCone', 'MeshTCone 0,0,0 5 10 2 24', where(closedWith(130 * PI, 6))),
  c('MeshTorus', 'MeshTorus 0,0,0 5 1', where(closedWith(10 * PI * PI, 4))),
  c(
    'MeshPlane',
    'MeshPlane 0,0,0 10,10,0 2 2',
    where((d) => faceCount(m(d)) === 8 && Math.abs(meshArea(m(d)) - 100) < 1e-9),
  ),
  c(
    '3DFace',
    '3DFace 0,0,0 1,0,0 1,1,0 0,1,0',
    where((d) => faceCount(m(d)) === 2),
  ),
  c(
    '3DFace',
    '3DFace 0,0,0 1,0,0 1,1,0 Enter',
    where((d) => faceCount(m(d)) === 1),
  ),
  c(
    'PlanarMesh',
    'PlanarMesh all Enter',
    where((d) => Math.abs(meshArea(m(d)) - 21 * PI) < 1.2),
    ['Circle 0,0,0 5', 'Circle 0,0,0 2'],
  ),
  c(
    'MeshFromPoints',
    'MeshFromPoints all Enter',
    where((d) => faceCount(m(d)) === 8),
    ['PointGrid 3 3 0,0,0 10,10,0'],
  ),
  c(
    'MeshToNURB',
    'MeshToNURB last Enter',
    where((d) => d.last().brep?.solid === true && Math.abs((d.last().brep?.volume ?? 0) - 500) < 1e-6),
    MBOX,
  ),
  c(
    'Weld',
    ['Unweld last Enter', 'Weld last Enter 0.001'],
    both(
      said(/28 points welded/),
      where((d) => m(d).positions.length === 24),
    ),
    MBOX,
    ['Unweld'],
  ),
  c(
    'MatchMeshEdge',
    'MatchMeshEdge last Enter 0.01',
    where((d) => m(d).positions.length === 18),
    ['MeshPlane 0,0,0 1,1,0 1 1', 'MeshPlane 1.005,0,0 2,1,0 1 1', 'Join all Enter'],
  ),
  c(
    'UnifyMeshNormals',
    'UnifyMeshNormals last Enter',
    where((d) => meshVolume(m(d)).volume > 499),
    MBOX,
  ),
  c(
    'ReduceMesh',
    'ReduceMesh last Enter 25',
    both(
      said(/triangles became/),
      where((d) => faceCount(m(d)) < 600),
    ),
    ['MeshSphere 0,0,0 5 UV 36'],
  ),
  c(
    'OffsetMesh',
    'OffsetMesh last Enter Solid 1',
    where((d) => d.objects('mesh').length === 2 && closedWith(100, 1e-6)(d)),
    SHEET,
  ),
  c(
    'ExtrudeMesh',
    'ExtrudeMesh last Enter 2',
    where((d) => closedWith(200, 1e-6)(d) && meshVolume(m(d)).volume > 0),
    SHEET,
  ),
  c(
    'DeleteMeshFaces',
    'DeleteMeshFaces last w6,2,5 w6,2,5 Enter',
    where((d) => faceCount(m(d)) === 11 && !isClosedMesh(m(d))),
    MBOX,
  ),
  c('FillMeshHoles', ['DeleteMeshFaces last w6,2,5 w4,8,5 Enter', 'FillMeshHoles last Enter'], both(said(/1 hole filled/), where(closedWith(500, 1e-6))), MBOX),
  c('SplitDisjointMesh', ['Join all Enter', 'SplitDisjointMesh last Enter'], both(count('mesh', 2), said(/2 parts/)), [...MBOX, 'MeshBox 20,0,0 30,10,0 5 1']),
  c(
    'MeshBooleanUnion',
    'MeshBooleanUnion #1 Enter #2 Enter',
    both(
      count('mesh', 1),
      where((d) => Math.abs(vol(d) - 750) < 1e-6),
    ),
    TWO_BOXES,
  ),
  c(
    'MeshBooleanDifference',
    'MeshBooleanDifference #1 Enter #2 Enter',
    where((d) => Math.abs(vol(d) - 250) < 1e-6),
    TWO_BOXES,
  ),
  c(
    'MeshBooleanIntersection',
    'MeshBooleanIntersection #1 Enter #2 Enter',
    where((d) => Math.abs(vol(d) - 250) < 1e-6),
    TWO_BOXES,
  ),
  c(
    'MeshBooleanSplit',
    'MeshSplit #1 Enter #2 Enter',
    both(
      count('mesh', 2),
      where((d) => Math.abs(vol(d, 0) - 250) < 1e-6 && Math.abs(vol(d, 1) - 250) < 1e-6),
    ),
    TWO_BOXES,
  ),
  c('MeshRepair', ['Unweld last Enter', 'DeleteMeshFaces last w6,2,5 w4,8,5 Enter', 'MeshRepair last Enter 0.001'], both(said(/closed/), where(closedWith(500, 1e-6))), MBOX),
  c(
    'CullDegenerateMeshFaces',
    'CullDegenerateMeshFaces all Enter',
    both(
      said(/1 faces removed/),
      where((d) => faceCount(m(d)) === 0),
    ),
    ['3DFace 0,0,0 1,0,0 2,0,0 Enter'],
  ),
  c(
    'ExtractMeshFaces',
    'ExtractMeshFaces last w6,2,5 w4,8,5 Enter',
    where((d) => d.objects('mesh').length === 2 && faceCount(m(d, 0)) === 10 && faceCount(m(d, 1)) === 2),
    MBOX,
  ),
  c('ExtractConnectedMeshFaces', 'ExtractConnectedMeshFaces last w3,3,5 30', both(said(/2 faces taken out/), count('mesh', 2)), MBOX),
  c('ExtractMeshFacesByArea', 'ExtractMeshFacesByArea last 40 60', both(said(/4 faces taken out/), count('mesh', 2)), MBOX),
  c(
    'DupMeshHoleBoundary',
    'DupMeshHoleBoundary last Enter',
    both(
      said(/1 edge loop/),
      where((d) => Math.abs(curveLength(d.last().curve as NurbsCurve) - 40) < 1e-9),
    ),
    SHEET,
  ),
  c('ExtractMeshEdges', 'ExtractMeshEdges last', both(count('curve', 5), said(/5 edges/)), ['MeshPlane 0,0,0 1,1,0 1 1']),
  c(
    'MeshIntersect',
    'MeshIntersect all Enter',
    both(
      said(/intersection curve/),
      where((d) => d.objects('curve').length >= 1),
    ),
    [...MBOX, 'MeshBox 5,2,2 15,8,2 5 1'],
  ),
  c('MeshIntersect', 'MeshIntersect all Enter', said(/do not cut each other/), [...MBOX, 'MeshBox 20,0,0 30,10,0 5 1']),
  c(
    'ReducePointCloud',
    'ReducePointCloud last Enter 10',
    where((d) => d.last().cloud?.points.length === 30),
    ['PointGrid 10 10 0,0,0 10,10,0', 'PointCloud all Enter'],
  ),
  c('Join', 'Join all Enter', both(count('curve', 1), count('mesh', 1), said(/Joined 2 curves into 1/), said(/Joined 2 meshes/)), [
    'Line 0,0,0 10,0,0',
    'Line 10,0,0 10,5,0',
    ...MBOX,
    'MeshBox 20,0,0 30,10,0 5 1',
  ]),
  c('Join', 'Join all Enter', both(count('brep', 1), said(/An open polysurface with 6 naked edges/)), ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt 10,0,0 20,0,0 20,10,0 10,10,0']),
];
