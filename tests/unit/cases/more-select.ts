import type { NurbsCurve } from '../../../src/lib/nurbs/core';
import { editPoints } from '../../../src/lib/nurbs/model';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
/** The numbers of the picked control points, in order. */
const grips = (d: D): number[] => [...d.session.grips].map((key) => Number(key.slice(key.lastIndexOf('#') + 1))).sort((a, b) => a - b);
const picked = (...numbers: number[]) => where((d) => JSON.stringify(grips(d)) === JSON.stringify(numbers));
const crv = (d: D): NurbsCurve => d.objects('curve')[0]?.curve as NurbsCurve;
const parts = (d: D) => [...d.session.parts.values()][0];
const faces = (n: number) => where((d) => parts(d)?.faces?.length === n);
const edges = (n: number) => where((d) => parts(d)?.edges?.length === n);

/** A curve of four control points. */
const CRV = ['Curve 0,0,0 5,5,0 10,0,0 15,5,0 Enter'];
/** A flat surface with five rows of five control points: point i·5 + j is row i along u, row j along v. */
const GRID = ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Rebuild last Enter 5 3'];
const MID = [...GRID, 'SelControlPoint last 7'];
const SHEET = ['MeshPlane 0,0,0 10,10,0 2 2', 'TriangulateMesh last Enter'];
const SLIVER = [...SHEET, 'SplitMeshEdge last 0.5,0,0 Enter'];
const QBOX = ['MeshBox 0,0,0 10,10,0 5 1'];
const MBOX = [...QBOX, 'TriangulateMesh last Enter'];
const QUADS = [...SHEET, 'QuadrangulateMesh 5 0 last Enter'];
const TWO_POINTS = ['Points 1,1,0 Enter', 'Points 20,20,0 Enter'];

export const MORE_SELECT_CASES: readonly Case[] = [
  c(
    'SelControlPoint',
    'SelControlPoint last 0,2',
    both(
      said(/2 control points picked of 4\./),
      picked(0, 2),
      where((d) => d.session.pointsFor.size === 1),
    ),
    CRV,
  ),
  // Picked control points are moved by Move as objects are: the curve follows.
  c(
    'SelControlPoint',
    ['SelControlPoint last 0,2', 'Move 0,0,0 0,0,5'],
    where((d) => JSON.stringify(crv(d).points.map((p) => p[2])) === '[5,0,5,0]' && crv(d).points[1]?.[0] === 5 && d.objects().length === 1 && grips(d).length === 2),
    CRV,
  ),
  c(
    'SelControlPoint',
    ['SelControlPoint last 1', 'Delete'],
    where((d) => crv(d).points.length === 3 && grips(d).length === 0),
    CRV,
  ),
  c(
    'SelControlPoint',
    ['SelControlPoint last All', 'Rotate 0,0,0 90'],
    where((d) => Math.abs((crv(d).points[3]?.[0] as number) + 5) < 1e-9 && Math.abs((crv(d).points[3]?.[1] as number) - 15) < 1e-9),
    CRV,
  ),
  // A vertex of a mesh is a control point too.
  c(
    'SelControlPoint',
    ['SelControlPoint last 0', 'Move 0,0,0 0,0,3'],
    where((d) => d.objects('mesh')[0]?.mesh?.positions[2] === 3 && d.objects('mesh')[0]?.mesh?.positions.filter((v, i) => i % 3 === 2 && v !== 0).length === 1),
    ['MeshPlane 0,0,0 10,10,0 1 1'],
  ),
  refused('SelControlPoint', 'SelControlPoint last 9', /There is no number 9: they run from 0 to 3\./, CRV),
  refused('SelControlPoint', 'SelControlPoint last one', /"one" is not a number/, CRV),
  c('SelControlPointRegion', 'SelControlPointRegion last 1 1 2 3', both(said(/6 control points picked\./), picked(6, 7, 8, 11, 12, 13)), GRID),
  c('SelU', 'SelU', picked(2, 7, 12, 17, 22), MID),
  c('SelV', 'SelV', picked(5, 6, 7, 8, 9), MID),
  c('SelUV', 'SelUV', picked(2, 5, 6, 7, 8, 9, 12, 17, 22), MID),
  refused('SelU', 'SelU', /Pick control points first/, GRID),
  c('NextU', 'NextU', picked(12), MID),
  c('PrevU', 'PrevU', picked(2), MID),
  c('NextV', 'NextV', picked(8), MID),
  c('PrevV', 'PrevV', picked(6), MID),
  c('AddNextU', 'AddNextU', picked(7, 12), MID),
  c('AddPrevU', 'AddPrevU', picked(2, 7), MID),
  c('AddNextV', 'AddNextV', picked(7, 8), MID),
  c('AddPrevV', 'AddPrevV', picked(6, 7), MID),
  // Along a curve the next control point is the next along u; the last has none and stays picked.
  c('NextU', ['NextU', 'NextU', 'NextU', 'NextU'], picked(3), [...CRV, 'SelControlPoint last 1']),
  c('InvertPt', 'InvertPt', picked(1, 2, 3), [...CRV, 'SelControlPoint last 0']),
  c(
    'HidePt',
    'HidePt',
    both(
      said(/2 control points hidden\./),
      where((d) => d.session.hiddenGrips.size === 2 && grips(d).length === 0),
    ),
    [...CRV, 'SelControlPoint last 0,1'],
  ),
  // A hidden control point is not picked again by InvertPt.
  c('HidePt', ['HidePt', 'InvertPt'], picked(2, 3), [...CRV, 'SelControlPoint last 0,1']),
  c(
    'ShowPt',
    'ShowPt',
    both(
      said(/2 control points shown again\./),
      where((d) => d.session.hiddenGrips.size === 0),
    ),
    [...CRV, 'SelControlPoint last 0,1', 'HidePt'],
  ),
  c(
    'PtOffSelected',
    'PtOffSelected last Enter',
    where((d) => d.session.pointsFor.size === 0 && grips(d).length === 0),
    [...CRV, 'SelControlPoint last 0'],
  ),
  // An edit point lies on the curve; moved, the curve follows it and still passes through the others.
  c(
    'EditPtOn',
    ['EditPtOn last Enter', 'SelControlPoint last 1', 'Move 0,0,0 0,0,2'],
    where((d) => {
      const at = editPoints(crv(d)).map((p) => Number(p[2].toFixed(9)));
      return JSON.stringify(at) === '[0,2,0,0]' && d.objects('curve')[0]?.editPts === true;
    }),
    CRV,
  ),
  c(
    'PointsOn',
    ['SelAll', 'PointsOn'],
    where((d) => d.objects('curve')[0]?.editPts === undefined && d.session.pointsFor.size === 1),
    [...CRV, 'EditPtOn last Enter'],
  ),
  c(
    'PointsOff',
    'PointsOff',
    where((d) => d.session.pointsFor.size === 0 && grips(d).length === 0 && !d.session.flags.points),
    [...CRV, 'SelControlPoint last 0,1'],
  ),
  c('Lasso', 'Lasso -5,-5,0 5,-5,0 5,5,0 -5,5,0 Enter', selected(1), TWO_POINTS),
  // The loop must hold the whole object: a line that runs out of it is not picked.
  c('Lasso', 'Lasso -5,-5,0 5,-5,0 5,5,0 -5,5,0 Enter', selected(0), ['Line 0,0,0 20,0,0']),
  c('Lasso', 'Lasso 4,4,0 6,4,0 6,6,0 4,6,0 Enter', both(selected(0), picked(0, 1)), [...CRV, 'SelControlPoint last 0']),
  c('SelBrush', 'SelBrush 2 0,1,0 3,1,0 Enter', selected(1), TWO_POINTS),
  c('SelBrush', 'SelBrush 2 0,5,0 3,5,0 Enter', selected(0), TWO_POINTS),
  c('SelBrushPoints', 'SelBrushPoints 2 4,5,0 6,5,0 Enter', picked(0, 1), [...CRV, 'SelControlPoint last 0']),
  c(
    'ShowSelected',
    'ShowSelected All',
    both(
      said(/1 object shown\./),
      where((d) => d.objects().every((o) => !o.hidden)),
    ),
    ['Line 0,0,0 1,0,0', 'Hide last Enter'],
  ),
  c(
    'ShowSelected',
    'ShowSelected #2',
    where((d) => d.objects()[0]?.hidden === true && !d.objects()[1]?.hidden),
    ['Line 0,0,0 1,0,0', 'Line 0,1,0 1,1,0', 'Hide all Enter'],
  ),
  refused('ShowSelected', 'ShowSelected All', /Nothing is hidden\./, ['Line 0,0,0 1,0,0']),
  refused('ShowSelected', 'ShowSelected nobody', /"nobody" is not one of them\./, ['Line 0,0,0 1,0,0', 'Hide last Enter']),
  c(
    'UnlockSelected',
    'UnlockSelected All',
    both(
      said(/1 object unlocked\./),
      where((d) => d.objects().every((o) => !o.locked)),
    ),
    ['Line 0,0,0 1,0,0', 'Lock last Enter'],
  ),
  refused('UnlockSelected', 'UnlockSelected All', /Nothing is locked\./, ['Line 0,0,0 1,0,0']),
  c('SelMeshFacesByArea', 'SelMeshFacesByArea 0 2 last Enter', both(said(/1 face of area 0 to 2 picked\./), faces(1)), SLIVER),
  // Picked faces are what Delete then removes.
  c(
    'SelMeshFacesByArea',
    ['SelMeshFacesByArea 0 2 last Enter', 'Delete'],
    where((d) => (d.objects('mesh')[0]?.mesh?.indices.length ?? 0) / 3 === 8 && d.session.parts.size === 0),
    SLIVER,
  ),
  c('SelMeshFacesByAspectRatio', 'SelMeshFacesByAspectRatio 8 last Enter', faces(1), SLIVER),
  c('SelMeshFacesByEdgeLength', 'SelMeshFacesByEdgeLength 0 1 last Enter', faces(1), SLIVER),
  refused('SelMeshFacesByEdgeLength', 'SelMeshFacesByEdgeLength 0 0', /Give a length/, SHEET),
  c('SelMeshFacesByDraftAngle', 'SelMeshFacesByDraftAngle 0 10 last Enter', both(said(/2 faces leaning 0° to 10° picked\./), faces(2)), MBOX),
  // From the top of a box: on over every edge, or only while faces lie flat together.
  c('SelConnectedMeshFaces', 'SelConnectedMeshFaces last 5,5,5 180', faces(12), MBOX),
  c('SelConnectedMeshFaces', 'SelConnectedMeshFaces last 5,5,5 30', faces(2), MBOX),
  c('SelMeshPart', 'SelMeshPart last 5,5,5', faces(12), MBOX),
  c('SelMeshPart', 'SelMeshPart last 5,5,5', faces(6), QBOX),
  c('SelConnectedMeshFaces', 'SelConnectedMeshFaces last 5,5,5 30', faces(1), QBOX),
  // Unweld gives every triangle vertices of its own: each is then a part by itself.
  c('SelMeshPart', 'SelMeshPart last 5,5,5', faces(1), [...MBOX, 'Unweld last Enter 20']),
  c('SelNakedMeshEdgePt', 'SelNakedMeshEdgePt last Enter', both(said(/8 vertices on naked edges picked\./), picked(0, 1, 2, 3, 5, 6, 7, 8)), SHEET),
  c('SelNakedMeshEdgePt', 'SelNakedMeshEdgePt last Enter', said(/0 vertices on naked edges picked\./), MBOX),
  // Four quads in a square: the loop runs through the middle vertex, the ring across both quads beside the edge.
  c('SelEdgeLoop', 'SelEdgeLoop last 5,2.5,0', both(said(/2 edges picked/), edges(2)), QUADS),
  c('SelEdgeRing', 'SelEdgeRing last 5,2.5,0', edges(3), QUADS),
  c('SelFaceLoop', 'SelFaceLoop last 5,2.5,0', faces(2), QUADS),
  // Round the waist of a SubD box of two faces each way: eight edges.  On a plain cube three faces meet at every corner and a loop goes nowhere.
  c('SelEdgeLoop', 'SelEdgeLoop last 1,0,2', both(count('subd', 1), edges(8)), ['SubDBox 0,0,0 4,4,0 4 2']),
  c('SelEdgeLoop', 'SelEdgeLoop last 2,0,0', edges(1), ['SubDBox 0,0,0 4,4,0 4 1']),
];
