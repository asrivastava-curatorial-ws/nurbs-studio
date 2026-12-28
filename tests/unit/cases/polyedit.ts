/** Cases for the commands of polyedit.ts: meshes and SubD cages worked on face by face, and what is held symmetric or friendly. */
import { expect } from 'vitest';
import type { NurbsCurve, Vec3 } from '../../../src/lib/nurbs/core';
import { isClosedMesh, meshArea } from '../../../src/lib/nurbs/mesh';
import { edgesOf } from '../../../src/lib/nurbs/mesh-edit';
import type { ModelObject } from '../../../src/lib/nurbs/model';
import { hasFreeEnds } from '../../../src/studio/uphold';
import type { Desk } from '../helpers';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

const CUBE = ['SubDBox 0,0,0 10,10,0 10 1'];
const BOX2 = ['SubDBox 0,0,0 10,10,0 10 2'];
const GRID = ['SubDPlane 0,0,0 10,10,0 4 4'];
const TWO = ['SubDPlane 0,0,0 10,10,0 2 2'];
const TORUS = ['SubDTorus 0,0,0 10 3'];
const SHEET = ['MeshPlane 0,0,0 10,10,0 2 2'];
const MBOX = ['MeshBox 0,0,0 10,10,0 10 1'];
const WAVY = ['Curve 0,0,0 5,5,0 10,0,0 15,5,0 20,0,0 25,5,0 Enter'];
const cage = (d: Desk) => (d.objects('subd').at(-1) as ModelObject).subd?.cage as { vertices: Vec3[]; faces: number[][]; creases?: string[] };
const poly = (d: Desk) => ({ vertices: cage(d).vertices.map((v) => [...v] as Vec3), faces: cage(d).faces.map((f) => [...f]) });
const open = (d: Desk) => [...edgesOf(poly(d)).values()].filter((e) => e.faces.length !== 2).length;
const shape =
  (faces: number, vertices: number, openEdges = 0) =>
  (d: Desk) =>
    expect([cage(d).faces.length, cage(d).vertices.length, open(d)]).toEqual([faces, vertices, openEdges]);
const mesh = (d: Desk, i = -1) => d.objects('mesh').at(i)?.mesh as { positions: number[]; indices: number[] };
const parts = (d: Desk) => [...d.session.parts.values()][0];
const has = (d: Desk, p: Vec3) => cage(d).vertices.some((v) => Math.hypot(v[0] - p[0], v[1] - p[1], v[2] - p[2]) < 1e-6);
const curve = (d: Desk) => d.objects('curve')[0]?.curve as NurbsCurve;
const sym = (d: Desk) => (d.objects('subd').at(-1) as ModelObject).subd?.symmetry;

export const POLY_EDIT_CASES: readonly Case[] = [
  // One edge of a cube bevelled: a seventh face, and the two corners become four.
  c('Bevel', 'Bevel #1 2 1 5,0,0 Enter', both(said(/1 edge bevelled, 2 wide to each side\./), shape(7, 10)), CUBE),
  c('Bevel', 'Bevel #1 2 3 5,0,0 Enter', both(said(/in 3 segments/), shape(9, 14)), CUBE),
  // Two edges that meet at a corner, one after the other.
  c(
    'Bevel',
    'Bevel #1 1 1 5,0,0 0,5,0 Enter',
    where((d) => open(d) === 0 && cage(d).faces.length === 8),
    CUBE,
  ),
  c(
    'Bevel',
    'Bevel #1 1 2 5,0,10 Enter',
    where((d) => isClosedMesh(mesh(d))),
    MBOX,
  ),
  refused('Bevel', 'Bevel #1 1 1 5,0,0 Enter', /open, or shared by more/, TWO),
  c('SubDExpandEdges', 'SubDExpandEdges #1 2 5,0,0 Enter', both(said(/1 edge expanded into faces/), shape(7, 10)), CUBE),
  c('Inset', 'Inset #1 2 5,5,10 Enter', both(said(/1 face inset by 2\./), shape(10, 12)), CUBE),
  refused('Inset', 'Inset #1 6 5,5,10 Enter', /further than the face is wide/, CUBE),
  // On a solid the top face becomes a face of 6 by 6 in a ring; the solid stays whole.
  c(
    'Inset',
    'Inset #1 2 5,5,10 Enter',
    where((d) => {
      const b = d.last().brep;
      return b?.solid === true && b.faces === 7 && Math.abs(b.volume - 1000) < 1e-6;
    }),
    ['Box 0,0,0 10,10,0 10'],
  ),
  // Round the waist of a box of two faces each way: a ring of eight quads is cut in two.
  c('InsertEdge', 'InsertEdge #1 Ring 0.25 2.5,0,5', both(said(/A closed loop of 8 edges was put in, across 8 faces\./), shape(32, 34)), BOX2),
  c(
    'InsertEdge',
    'InsertEdge #1 Loop 0.5 2.5,0,5 2.5,0,7.5',
    both(
      shape(32, 34),
      where((d) => cage(d).vertices.filter((v) => Math.abs(v[2] - 7.5) < 1e-9).length === 8),
    ),
    BOX2,
  ),
  c('InsertEdge', 'InsertEdge #1 Ring 0.5 5,1.25,0', both(said(/A run of 4 edges was put in, across 4 faces\./), shape(20, 30, 18)), GRID),
  c('InsertPoint', 'InsertPoint #1 5,0,0 5,10,0 Enter', both(said(/2 corners and 1 edge added\./), shape(2, 6, 6)), ['SubDPlane 0,0,0 10,10,0 1 1']),
  // Near a corner the corner itself is used.
  c('InsertPoint', 'InsertPoint #1 0.1,0,0 5,10,0 Enter', both(said(/1 corner and 1 edge added\./), shape(2, 5, 5)), ['SubDPlane 0,0,0 10,10,0 1 1']),
  c(
    'Fill',
    'Fill last w10,5,5 Face',
    both(
      said(/The hole of \d+ edges was filled with one face\./),
      where((d) => isClosedMesh(mesh(d))),
    ),
    [...MBOX, 'DeleteMeshFaces last w10,2,5 w10,8,5 Enter'],
  ),
  c(
    'Fill',
    'Fill last w10,5,5 Fan',
    both(
      said(/triangles/),
      where((d) => isClosedMesh(mesh(d))),
    ),
    [...MBOX, 'DeleteMeshFaces last w10,2,5 w10,8,5 Enter'],
  ),
  refused('Fill', 'Fill #1 5,0,0 Face', /not an open edge/, CUBE),
  c('MergeFaces', 'MergeFaces #1 2.5,2.5,0 7.5,2.5,0 Enter', both(said(/2 faces made one\./), shape(3, 9, 8)), TWO),
  refused('MergeFaces', 'MergeFaces #1 2.5,2.5,0 7.5,7.5,0 Enter', /touch at a corner only/, TWO),
  c(
    'Slide',
    'Slide #1 Vertex 5,5,0 10,5,0 0.5',
    both(
      said(/The corner was slid 50% of the way\./),
      where((d) => has(d, [7.5, 5, 0]) && !has(d, [5, 5, 0])),
    ),
    TWO,
  ),
  c(
    'Slide',
    'Slide #1 Edge 5,2.5,0 9,2.5,0 0.5',
    where((d) => has(d, [7.5, 0, 0]) && has(d, [7.5, 5, 0]) && has(d, [5, 10, 0])),
    TWO,
  ),
  c(
    'SubDSpinEdge',
    'SubDSpinEdge #1 5,2.5,0',
    both(
      said(/The edge was spun on by one corner at each end\./),
      shape(2, 6, 6),
      where((d) => cage(d).faces.every((f) => f.length === 4) && ![...edgesOf(poly(d)).values()].some((e) => [e.a, e.b].every((v) => Math.abs((cage(d).vertices[v] as Vec3)[0] - 5) < 1e-9))),
    ),
    ['SubDPlane 0,0,0 10,5,0 2 1'],
  ),
  refused('SubDSpinEdge', 'SubDSpinEdge #1 5,0,0', /Only an edge between two faces can be spun/, ['SubDPlane 0,0,0 10,5,0 2 1']),

  // The line of edges at x = 2.5 walls off the first column of a grid of four by four.
  c(
    'SelFacesToBoundary',
    'SelFacesToBoundary #1 Enter 1,1,0',
    both(
      said(/4 faces inside the boundary picked\./),
      where((d) => parts(d)?.faces?.length === 4),
    ),
    [...GRID, 'SelEdgeLoop last 2.5,1.25,0'],
  ),
  c(
    'SelFacesToBoundary',
    'SelFacesToBoundary #1 2.5,1.25,0 2.5,3.75,0 2.5,6.25,0 2.5,8.75,0 Enter 9,9,0',
    where((d) => parts(d)?.faces?.length === 12),
    GRID,
  ),
  c(
    'SelMeshEdges',
    'SelMeshEdges #1 Enter 45 No',
    both(
      said(/12 edges picked where faces turn 45° or more\./),
      where((d) => parts(d)?.edges?.length === 12),
    ),
    MBOX,
  ),
  c(
    'SelMeshEdges',
    'SelMeshEdges #1 Enter 45 Yes',
    where((d) => parts(d)?.edges?.length === 8),
    SHEET,
  ),
  c(
    'SelSubDEdges',
    'SelSubDEdges #1 Enter Crease',
    both(
      said(/1 crease edge picked\./),
      where((d) => parts(d)?.edges?.length === 1),
    ),
    [...CUBE, 'Crease #1 5,0,0 Enter'],
  ),
  c(
    'SelSubDEdges',
    'SelSubDEdges #1 Enter Smooth',
    where((d) => parts(d)?.edges?.length === 11),
    [...CUBE, 'Crease #1 5,0,0 Enter'],
  ),
  c(
    'SelSubDEdges',
    'SelSubDEdges #1 Enter Boundary',
    where((d) => parts(d)?.edges?.length === 8),
    TWO,
  ),
  c('SelSubDFriendlyCrv', 'SelSubDFriendlyCrv', both(said(/1 SubD-friendly curve added to the selection\./), selected(1)), [...WAVY, 'Line 0,20,0 10,20,0', 'MakeSubDFriendly #1 Enter', 'SelNone']),
  // A friendly curve's second point is held: moved, it goes back where the end stays free of curvature.
  c(
    'MakeSubDFriendly',
    ['MakeSubDFriendly #1 Enter', 'SelControlPoint #1 1', 'Move 0,0,0 0,0,7'],
    where((d) => d.objects('curve')[0]?.friendly === true && hasFreeEnds(curve(d)) && Math.abs((curve(d).points[1] as Vec3)[2]) < 1e-9),
    WAVY,
  ),
  // Moving the end takes the held point with it.
  c(
    'MakeSubDFriendly',
    ['MakeSubDFriendly #1 Enter', 'SelControlPoint #1 0', 'Move 0,0,0 0,0,6'],
    where((d) => hasFreeEnds(curve(d)) && Math.abs((curve(d).points[1] as Vec3)[2] - 4) < 1e-9),
    WAVY,
  ),
  c(
    'SubDUnfriend',
    ['SubDUnfriend #1 Enter', 'SelControlPoint #1 1', 'Move 0,0,0 0,0,7'],
    both(
      said(/The held points of 1 curve are free to move\./),
      where((d) => d.objects('curve')[0]?.friendly === undefined && !hasFreeEnds(curve(d)) && Math.abs((curve(d).points[1] as Vec3)[2] - 7) < 1e-9),
    ),
    [...WAVY, 'MakeSubDFriendly #1 Enter'],
  ),
  c('SubDUnfriend', 'SubDUnfriend #1 Enter', said(/None of those curves has held points/), WAVY),

  // Two lines that cross: four pipes run into one joint, and the free ends are closed.
  c(
    'MultiPipe',
    'MultiPipe all Enter 2 Yes',
    both(
      said(/A frame of pipes of radius 2 round 2 curves: 40 faces in its cage\./),
      count('subd', 1),
      where((d) => open(d) === 0 && cage(d).vertices.length === 32),
    ),
    ['Line -20,0,0 20,0,0', 'Line 0,-20,0 0,20,0'],
  ),
  c(
    'MultiPipe',
    'MultiPipe all Enter 1 No',
    where((d) => open(d) === 12 && cage(d).faces.length > 12),
    ['Line 0,0,0 20,0,0', 'Line 0,0,0 0,20,0', 'InterpCrv 0,0,0 w5,5,10 w0,10,20 Enter'],
  ),
  c(
    'PackSubDFaces',
    'PackSubDFaces #1 Enter',
    both(
      said(/The faces of 1 SubD were packed into 6 grids\./),
      where((d) => (d.last().subd?.packs?.length ?? 0) === 24 && new Set(d.last().subd?.packs).size === 6),
    ),
    BOX2,
  ),
  c('PackSubDFaces', 'PackSubDFaces #1 Enter', said(/packed into 1 grid\./), GRID),
  // A torus of twelve parts round, held to four: a point moved takes its three images with it.
  c(
    'Radiate',
    ['Radiate #1 0,0,0 Enter 4 Enter', 'SelControlPoint #1 0', 'Move 0,0,0 0,0,2'],
    both(
      said(/The SubD is the same 4 times round the axis: 72 faces in its cage\. Its points move together\./),
      where((d) => {
        const s = sym(d);
        return s?.kind === 'radial' && s.count === 4 && open(d) === 0 && cage(d).vertices.length === 72;
      }),
      (d) => {
        // Four points stand 2 higher than their partners below the middle of the tube stand low.
        const zs = cage(d).vertices.map((v) => Number(v[2].toFixed(6)));
        const raised = zs.filter((z) => !zs.some((w) => Math.abs(w + z) < 1e-6));
        expect(raised).toHaveLength(4);
        expect(new Set(raised).size).toBe(1);
      },
    ),
    TORUS,
  ),
  c(
    'RadiateFind',
    'RadiateFind #1 0,0,0 Enter',
    both(
      said(/The SubD is the same 12 times round that axis \(every 30°\)\. Its points now move together\./),
      where((d) => sym(d)?.kind === 'radial'),
    ),
    TORUS,
  ),
  refused('RadiateFind', 'RadiateFind #1 3,0,0 Enter', /is not the same at any turn/, TORUS),
  c(
    'RemoveSymmetry',
    ['RemoveSymmetry all Enter', 'SelControlPoint #1 0', 'Move 0,0,0 0,0,2'],
    both(
      said(/1 SubD freed of its symmetry\./),
      where((d) => sym(d) === undefined),
      (d) => {
        const zs = cage(d).vertices.map((v) => Number(v[2].toFixed(6)));
        expect(zs.filter((z) => !zs.some((w) => Math.abs(w + z) < 1e-6))).toHaveLength(1);
      },
    ),
    [...TORUS, 'RadiateFind #1 0,0,0 Enter'],
  ),
  c('RemoveSymmetry', 'RemoveSymmetry all Enter', said(/None of those SubDs is held to a symmetry\./), TORUS),
  // Reflect holds the SubD to its mirror: a point moved on one side is followed on the other.
  c(
    'Reflect',
    ['Reflect #1 0,0,0 0,10,0', 'SelControlPoint #1 0', 'Move 0,0,0 0,0,3'],
    where((d) => {
      const s = sym(d);
      const up = cage(d).vertices.filter((v) => Math.abs(v[2] - 3) < 1e-9 || Math.abs(v[2] - 7) < 1e-9);
      return s?.kind === 'mirror' && up.length === 2 && Math.abs((up[0] as Vec3)[0] + (up[1] as Vec3)[0]) < 1e-9;
    }),
    ['SubDBox 1,0,0 5,4,0 4 1'],
  ),

  // Two boxes that pass through each other, joined into one mesh: it cuts through itself along one closed line.
  c(
    'MeshSelfIntersect',
    'MeshSelfIntersect last Enter',
    both(
      said(/curves? where the meshes cut through themselves\./),
      where((d) => d.objects('curve').length >= 1),
    ),
    [...MBOX, 'MeshBox w5,5,5 w15,15,5 10 1', 'Join all Enter'],
  ),
  c('MeshSelfIntersect', 'MeshSelfIntersect last Enter', both(said(/do not cut through themselves/), count('curve', 0)), MBOX),
  // A flat mesh 10 by 10 cut by an upright face at x = 5: the left half is trimmed away.
  c(
    'MeshTrim',
    'MeshTrim #2 Enter #1 2,5,0',
    both(
      said(/The mesh was cut into 2 parts and one was trimmed away; 1 part left\./),
      count('mesh', 2),
      where((d) => Math.abs(meshArea(mesh(d, 0)) - 50) < 1e-6 && Math.min(...mesh(d, 0).positions.filter((_, i) => i % 3 === 0)) > 5 - 1e-6),
    ),
    [...SHEET, '3DFace w5,-5,-5 w5,15,-5 w5,15,5 w5,-5,5'],
  ),
  refused('MeshTrim', 'MeshTrim #2 Enter #1 2,5,0', /do not cut right through that mesh/, [...SHEET, '3DFace w5,2,-5 w5,8,-5 w5,8,5 w5,2,5']),
  c(
    'SplitMeshWithCurve',
    'SplitMeshWithCurve #1 #2',
    both(
      said(/The mesh was divided into 2 parts along the curve\./),
      count('mesh', 2),
      where((d) => Math.abs(meshArea(mesh(d, 0)) - 50) < 1e-6 && Math.abs(meshArea(mesh(d, 1)) - 50) < 1e-6),
    ),
    [...SHEET, 'Line 5,-1,0 5,11,0'],
  ),
  // A circle cuts a round piece out; a line that stops short cuts nothing off.
  c(
    'SplitMeshWithCurve',
    'SplitMeshWithCurve #1 #2',
    both(
      count('mesh', 2),
      where((d) => Math.abs(meshArea(mesh(d, 0)) + meshArea(mesh(d, 1)) - 100) < 1e-6 && Math.abs(Math.min(meshArea(mesh(d, 0)), meshArea(mesh(d, 1))) - Math.PI * 4) < 0.1),
    ),
    [...SHEET, 'Circle 5,5,0 2'],
  ),
  c('SplitMeshWithCurve', 'SplitMeshWithCurve #1 #2', both(said(/does not cut the mesh right through/), count('mesh', 1)), [...SHEET, 'Line 5,2,0 5,8,0']),
];
