import { curveLength, type NurbsCurve } from '../../../src/lib/nurbs/core';
import { both, type Case, c, count, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
type M = { positions: number[]; indices: number[]; faces?: readonly (readonly number[])[]; uv?: readonly number[] };
const m = (d: D, i = -1): M => d.objects('mesh').at(i)?.mesh as M;
const verts = (d: D, i = -1): number => m(d, i).positions.length / 3;
const tris = (d: D, i = -1): number => m(d, i).indices.length / 3;
const shape = (v: number, t: number, i = -1) => where((d) => verts(d, i) === v && tris(d, i) === t);

const QBOX = ['MeshBox 0,0,0 10,10,0 5 1'];
const MBOX = [...QBOX, 'TriangulateMesh last Enter'];
/** A flat sheet of two by two squares: nine vertices, eight triangles of 12.5 each. */
const SHEET = ['MeshPlane 0,0,0 10,10,0 2 2', 'TriangulateMesh last Enter'];
/** One square as two triangles. */
const SQUARE = ['MeshPlane 0,0,0 10,10,0 1 1', 'TriangulateMesh last Enter'];
/** The sheet with one edge divided half a unit from a corner: a sliver of area 1.25 beside it. */
const SLIVER = [...SHEET, 'SplitMeshEdge last 0.5,0,0 Enter'];
const ELL = ['Polyline 0,0,0 10,0,0 10,4,0 4,4,0 4,10,0 0,10,0 0,0,0 Enter', 'PlanarMesh last Enter'];

export const MORE_MESH_CASES: readonly Case[] = [
  // A boundary edge has one triangle on it: closing it up takes that triangle and one vertex away.
  c('CollapseMeshEdge', 'CollapseMeshEdge last 2.5,0,0 Enter', shape(8, 7), SHEET),
  c(
    'CollapseMeshFace',
    'CollapseMeshFace last 1,0.5,0 Enter',
    where((d) => verts(d) === 7 && tris(d) < 8),
    SHEET,
  ),
  // The middle vertex goes onto a neighbour: the two triangles on that edge close up.
  c('CollapseMeshVertex', 'CollapseMeshVertex last 5,5,0 Enter', shape(8, 6), SHEET),
  c(
    'CollapseMeshFacesByArea',
    'CollapseMeshFacesByArea 2 0 last Enter',
    both(
      said(/Closed up 1 face\./),
      where((d) => verts(d) === 8 && tris(d) < 9),
    ),
    SLIVER,
  ),
  refused('CollapseMeshFacesByArea', 'CollapseMeshFacesByArea 0 0', /Give an area/, SHEET),
  refused('CollapseMeshFacesByArea', 'CollapseMeshFacesByArea 0 1 last Enter', /would close up every face/, SHEET),
  c('CollapseMeshFacesByAspectRatio', 'CollapseMeshFacesByAspectRatio 8 last Enter', said(/Closed up 1 face\./), SLIVER),
  c('CollapseMeshFacesByEdgeLength', 'CollapseMeshFacesByEdgeLength 1 last Enter', both(said(/Closed up 1 edge\./), shape(9, 8)), SLIVER),
  c('SplitMeshEdge', 'SplitMeshEdge last 2.5,0,0 Enter', shape(10, 9), SHEET),
  // An edge inside the sheet has two triangles on it: both are divided.
  c('SplitMeshEdge', 'SplitMeshEdge last 5,2.5,0 Enter', shape(10, 10), SHEET),
  c(
    'SwapMeshEdge',
    'SwapMeshEdge last 5,5,0 Enter',
    where((d) => {
      // The diagonal now runs between the other two corners: every triangle still has area 50.
      const k = m(d);
      const at = (i: number) => [k.positions[3 * i] as number, k.positions[3 * i + 1] as number];
      const shared = [0, 1, 2].map((j) => k.indices[j] as number).filter((v) => [3, 4, 5].some((j) => k.indices[j] === v));
      const [p, q] = shared.map(at) as [number[], number[]];
      return tris(d) === 2 && shared.length === 2 && Math.abs(Math.hypot((p[0] as number) - (q[0] as number), (p[1] as number) - (q[1] as number)) - Math.hypot(10, 10)) < 1e-9;
    }),
    SQUARE,
  ),
  refused('SwapMeshEdge', 'SwapMeshEdge last 5,0,0 Enter', /does not lie between two faces/, SQUARE),
  c(
    'QuadrangulateMesh',
    'QuadrangulateMesh 5 0 last Enter',
    both(
      said(/Made 6 quads\./),
      where((d) => m(d).faces?.length === 6 && m(d).faces?.every((f) => f.length === 4) === true && tris(d) === 12),
    ),
    MBOX,
  ),
  c(
    'TriangulateMesh',
    'TriangulateMesh last Enter',
    both(
      said(/Divided 6 faces into triangles\./),
      where((d) => m(d).faces === undefined && tris(d) === 12),
    ),
    [...MBOX, 'QuadrangulateMesh 5 0 last Enter'],
  ),
  c(
    'TriangulateNonPlanarQuads',
    'TriangulateNonPlanarQuads 0.001 last Enter',
    both(
      said(/Divided 1 quad\./),
      where((d) => m(d).faces === undefined),
    ),
    ['3DFace 0,0,0 10,0,0 10,10,3 0,10,0', 'QuadrangulateMesh 90 0 last Enter'],
  ),
  c('TriangulateNonPlanarQuads', 'TriangulateNonPlanarQuads 0.001 last Enter', said(/Every quad is flat enough\./), [...SQUARE, 'QuadrangulateMesh 5 0 last Enter']),
  // The whole sheet lies in one plane: it becomes a single face of four corners.
  c(
    'AddNgonsToMesh',
    'AddNgonsToMesh 0.1 4 last Enter',
    both(
      said(/Made 1 n-gon\./),
      where((d) => m(d).faces?.length === 1 && m(d).faces?.[0]?.length === 4 && verts(d) === 4),
    ),
    SHEET,
  ),
  c(
    'AddNgonsToMesh',
    'AddNgonsToMesh 0.1 5 last Enter',
    both(
      said(/Made 1 n-gon\./),
      where((d) => m(d).faces?.[0]?.length === 6),
    ),
    ELL,
  ),
  c(
    'DeleteMeshNgons',
    'DeleteMeshNgons last Enter',
    both(
      said(/Divided 1 n-gon into triangles\./),
      where((d) => m(d).faces === undefined && tris(d) === 4),
    ),
    [...ELL, 'AddNgonsToMesh 0.1 5 last Enter'],
  ),
  c(
    'RebuildMesh',
    'RebuildMesh last Enter',
    both(
      said(/Rebuilt 1 mesh; 0 unused vertices taken away\./),
      where((d) => m(d).faces === undefined),
    ),
    [...MBOX, 'QuadrangulateMesh 5 0 last Enter'],
  ),
  c('UnweldEdge', 'UnweldEdge last 5,2.5,0 Enter', both(said(/Parted 1 edge; 1 vertex added\./), shape(10, 8)), SHEET),
  c(
    'UnweldVertex',
    'UnweldVertex last 5,5,0 Enter',
    where((d) => verts(d) > 12 && tris(d) === 8),
    SHEET,
  ),
  c('WeldVertices', 'WeldVertices last 0,0,0 5,0,0 Enter', both(said(/Made 2 vertices one\./), shape(8, 7)), SHEET),
  refused('WeldVertices', 'WeldVertices last 0,0,0 Enter', /waits for|Two vertices/, SHEET),
  c('WeldEdge', 'WeldEdge last 5,0,0 Enter', both(said(/Joined along 1 edge; 2 vertices fewer\./), shape(34, 12)), [...MBOX, 'Unweld last Enter 20']),
  c('AlignVertices', 'AlignVertices 0.01 last Enter', said(/Moved 0 vertices\./), SHEET),
  // Two squares five thousandths apart, joined into one mesh: the four vertices along the gap meet in its middle.
  c(
    'AlignVertices',
    'AlignVertices 0.01 last Enter',
    both(
      said(/Moved 4 vertices\./),
      where((d) => m(d).positions.filter((x) => Math.abs(x - 1.0025) < 1e-12).length === 4),
    ),
    ['MeshPlane 0,0,0 1,1,0 1 1', 'MeshPlane 1.005,0,0 2,1,0 1 1', 'Join all Enter'],
  ),
  c('ExtractDuplicateMeshFaces', 'ExtractDuplicateMeshFaces last Enter', both(said(/No faces that lie on another face\./), count('mesh', 1)), SHEET),
  c('ExtractDuplicateMeshFaces', 'ExtractDuplicateMeshFaces last Enter', both(said(/Took out 2 faces that lie on another face\./), count('mesh', 2)), [
    'MeshPlane 0,0,0 1,1,0 1 1',
    'MeshPlane 0,0,0 1,1,0 1 1',
    'Join all Enter',
  ]),
  c(
    'ExtractMeshFacesByAspectRatio',
    'ExtractMeshFacesByAspectRatio 8 last Enter',
    both(
      said(/Took out 1 face/),
      count('mesh', 2),
      where((d) => tris(d) === 1),
    ),
    SLIVER,
  ),
  c('ExtractMeshFacesByEdgeLength', 'ExtractMeshFacesByEdgeLength 0 1 last Enter', both(said(/Took out 1 face with such an edge\./), count('mesh', 2)), SLIVER),
  refused('ExtractMeshFacesByEdgeLength', 'ExtractMeshFacesByEdgeLength 0 0', /Give a length/, SHEET),
  // The top of a box faces straight up the pull direction: its two triangles come out.
  c(
    'ExtractMeshFacesByDraftAngle',
    'ExtractMeshFacesByDraftAngle 0 10 last Enter',
    both(
      said(/Took out 2 faces leaning 0° to 10°\./),
      count('mesh', 2),
      where((d) => tris(d) === 2 && tris(d, 0) === 10),
    ),
    MBOX,
  ),
  // A box is made of four-sided faces: the top comes out whole.
  c(
    'ExtractMeshFacesByDraftAngle',
    'ExtractMeshFacesByDraftAngle 0 10 last Enter',
    both(
      said(/Took out 1 face leaning 0° to 10°\./),
      count('mesh', 2),
      where((d) => m(d).faces?.length === 1),
    ),
    QBOX,
  ),
  c('ExtractNonManifoldMeshEdges', 'ExtractNonManifoldMeshEdges last Enter', said(/No faces on edges where more than two faces meet\./), MBOX),
  c(
    'DupMeshEdge',
    'DupMeshEdge last 2.5,0,0 Enter',
    both(
      count('curve', 1),
      where((d) => Math.abs(curveLength(d.objects('curve')[0]?.curve as NurbsCurve) - 5) < 1e-9),
    ),
    SHEET,
  ),
  c(
    'MeshFromLines',
    'MeshFromLines last Enter',
    both(
      said(/A mesh of 1 face: 1 of four sides\./),
      where((d) => m(d).faces?.length === 1 && tris(d) === 2),
    ),
    ['Polyline 0,0,0 10,0,0 10,10,0 0,10,0 0,0,0 Enter'],
  ),
  c(
    'MeshFromLines',
    'MeshFromLines all Enter',
    both(
      said(/A mesh of 2 faces: 0 of four sides\./),
      where((d) => tris(d) === 2),
    ),
    ['Polyline 0,0,0 10,0,0 10,10,0 0,10,0 0,0,0 Enter', 'Line 0,0,0 10,10,0'],
  ),
  refused('MeshFromLines', 'MeshFromLines all Enter', /straight lines and polylines/, ['Circle 0,0,0 5', 'Line 0,0,0 1,0,0', 'Line 0,0,0 0,1,0']),
  c(
    'Merge2MeshFaces',
    'Merge2MeshFaces last 5,5,0 Enter',
    where((d) => m(d).faces?.length === 1 && m(d).faces?.[0]?.length === 4),
    SQUARE,
  ),
  c('ExtractAnalysisMesh', 'ExtractAnalysisMesh last Enter', both(said(/Made 1 mesh\./), count('mesh', 1), count('brep', 1)), ['Sphere 0,0,0 5']),
];
