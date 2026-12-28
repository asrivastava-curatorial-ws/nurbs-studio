import type { Cage } from '../../../src/lib/nurbs/subd';
import { limitPositions, openEdges } from '../../../src/lib/nurbs/subd-more';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const cage = (d: D, i = -1): Cage => d.objects('subd').at(i)?.subd?.cage as Cage;
const closed = (d: D): boolean => openEdges(cage(d)).length === 0;
const SBOX = ['SubDBox 0,0,0 4,4,0 4 1'];
const SHEET = ['SubDPlane 0,0,0 4,4,0 2 2'];
const far = (d: D): number => Math.max(...limitPositions(cage(d)).map((p) => Math.hypot(p[0], p[1], p[2])));

export const SUBD_CASES: readonly Case[] = [
  c(
    'SubDBox',
    'SubDBox 0,0,0 4,4,0 4 2',
    where((d) => cage(d).faces.length === 24 && closed(d)),
  ),
  c(
    'SubDBox',
    ['SetView Front', 'SubDBox 0,0,0 4,4,0 2 1'],
    where((d) => Math.abs(Math.min(...cage(d).vertices.map((v) => v[1])) + 2) < 1e-9),
  ),
  c(
    'SubDPlane',
    'SubDPlane 0,0,0 4,4,0 2 3',
    where((d) => cage(d).faces.length === 6 && openEdges(cage(d)).length === 10),
  ),
  c(
    'SubDSphere',
    'SubDSphere 0,0,0 5 2',
    where((d) => closed(d) && Math.abs(far(d) - 5) < 0.15),
  ),
  c(
    'SubDEllipsoid',
    'SubDEllipsoid 0,0,0 5 3.5 2',
    where((d) => closed(d) && cage(d).faces.length === 24),
  ),
  c(
    'SubDCylinder',
    'SubDCylinder 0,0,0 3 10 8',
    where((d) => closed(d) && cage(d).creases?.length === 16),
  ),
  c(
    'SubDCylinder',
    'SubDCylinder 0,0,0 3 Cap 10 8',
    where((d) => openEdges(cage(d)).length === 16),
  ),
  c('SubDCone', 'SubDCone 0,0,0 3 10 8', where(closed)),
  c('SubDTruncatedCone', 'SubDTCone 0,0,0 3 10 1 8', where(closed)),
  c(
    'SubDTorus',
    'SubDTorus 0,0,0 10 2',
    where((d) => closed(d) && cage(d).faces.length === 72),
  ),
  c(
    'SubDLoft',
    'SubDLoft #1 #2 #3 Enter 8 No',
    where((d) => cage(d).faces.length === 16 && openEdges(cage(d)).length === 16),
    ['Circle 0,0,0 3', 'Circle w0,0,5 4', 'Circle w0,0,10 3'],
  ),
  c(
    'SubDLoft',
    'SubDLoft #1 #2 Enter 5',
    where((d) => cage(d).faces.length === 4),
    ['Line 0,0,0 10,0,0', 'Line 0,5,0 10,5,0'],
  ),
  c(
    'SubDSweep1',
    'SubDSweep1 #1 #2 Enter 6 2',
    where((d) => cage(d).faces.length === 12),
    ['Line 0,0,0 10,0,0', 'Line 0,-1,0 0,1,0'],
  ),
  c(
    'SubDSweep2',
    'SubDSweep2 #1 #2 #3 Enter 6 2',
    where((d) => cage(d).faces.length === 12),
    ['Line 0,0,0 10,0,0', 'Line 0,10,0 10,10,0', 'Line 0,0,0 0,10,0'],
  ),
  c('ToSubD', 'ToSubD all Enter No', both(count('subd', 2), count('surface', 0), count('mesh', 0)), ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Rebuild last Enter 5 3', 'MeshBox 20,0,0 24,4,0 4 1']),
  c(
    'ToNURBS',
    'ToNURBS last Enter No',
    both(
      said(/6 patches; a closed solid/),
      count('subd', 0),
      where((d) => d.last().brep?.solid === true && (d.last().brep?.volume ?? 0) > 20 && (d.last().brep?.volume ?? 0) < 64),
    ),
    SBOX,
  ),
  c(
    'ToNURBS',
    'ToNURBS last Enter Yes',
    both(
      said(/4 patches; an open polysurface/),
      count('subd', 1),
      where((d) => Math.abs((d.last().brep?.area ?? 0) - 16) < 1e-6),
    ),
    SHEET,
  ),
  c(
    'SubDivide',
    'SubDivide all Enter',
    where((d) => cage(d).faces.length === 24 && d.objects('mesh')[0]?.mesh?.indices.length === 12 * 4 * 3),
    [...SBOX, 'MeshBox 20,0,0 24,4,0 4 1'],
  ),
  c(
    'Crease',
    'Crease last w2,0,0 w2,4,0 Enter',
    where((d) => cage(d).creases?.length === 2),
    SBOX,
  ),
  c(
    'RemoveCrease',
    ['Crease last w2,0,0 w2,4,0 Enter', 'RemoveCrease last w2,0,0 Enter'],
    where((d) => cage(d).creases?.length === 1),
    SBOX,
  ),
  c(
    'RemoveCrease',
    ['Crease last w2,0,0 w2,4,0 Enter', 'RemoveCrease last All'],
    where((d) => cage(d).creases === undefined),
    SBOX,
  ),
  c(
    'ExtrudeSubD',
    'ExtrudeSubD last w2,2,4 3',
    where((d) => cage(d).faces.length === 10 && closed(d) && Math.max(...cage(d).vertices.map((v) => v[2])) === 7),
    SBOX,
  ),
  c(
    'Bridge',
    'Bridge all w2,2,4 w2,2,10',
    both(
      count('subd', 1),
      where((d) => closed(d) && cage(d).faces.length === 14),
    ),
    [...SBOX, 'SubDBox w0,0,10 w4,4,10 4 1'],
  ),
  refused('Bridge', 'Bridge last Enter w2,2,4 w2,0,2', /touch/, SBOX),
  c(
    'Stitch',
    'Stitch last w0,0,0 w4,0,0',
    where((d) => cage(d).vertices.length === 8),
    SHEET,
  ),
  // The corners of a sheet stay sharp, so a flat SubD sheet is exactly its rectangle.
  c('SubDPlane', ['SubDPlane 0,0,0 4,4,0 2 2', 'Mesh last Enter 0.01', 'Area last Enter'], said(/Area 16 square mm/)),
  c(
    'OffsetSubD',
    'OffsetSubD last Enter Solid 1',
    where((d) => d.objects('subd').length === 2 && closed(d)),
    SHEET,
  ),
  c(
    'Reflect',
    'Reflect last 0,-5,0 0,5,0',
    where((d) => cage(d).faces.length === 8 && cage(d).vertices.length === 15),
    SHEET,
  ),
  c(
    'SubDDisplayToggle',
    ['SubDDisplayToggle', 'SubDDisplayToggle'],
    both(
      said(/shown as flat cages/),
      where((d) => d.last().subd?.level === 3),
    ),
    SBOX,
  ),
  c('RepairSubD', ['ToSubD last Enter No', 'RepairSubD last Enter'], both(said(/0 cage points removed/), where(closed)), ['MeshBox 0,0,0 4,4,0 4 1']),
  c('SelOpenSubD', 'SelOpenSubD', selected(1), [...SBOX, 'SubDPlane 10,0,0 14,4,0 2 2']),
  c('SelClosedSubD', 'SelClosedSubD', selected(1), [...SBOX, 'SubDPlane 10,0,0 14,4,0 2 2']),
  c(
    'MakeSubDFriendly',
    'MakeSubDFriendly last Enter',
    where((d) => d.last().curve?.degree === 3),
    ['Circle 0,0,0 5'],
  ),
];
