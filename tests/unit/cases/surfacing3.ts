import type { ModelObject } from '../../../src/lib/nurbs/model';
import { surfaceArea } from '../../../src/lib/nurbs/more';
import { both, type Case, c, count, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const total = (d: D): number => d.objects().reduce((sum, o) => sum + (o.brep ? o.brep.area : o.surface ? surfaceArea(o.surface).area : 0), 0);
const area = (o: ModelObject): number => (o.brep ? o.brep.area : o.surface ? surfaceArea(o.surface).area : 0);
// Two plates 10 by 10 that meet at a right angle along the x axis: one flat, one standing.
const CORNER = ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt 0,0,0 10,0,0 10,0,10 0,0,10'];
// A plate 20 by 20 with a disc of radius 8 cut out of it and kept, and a hole of radius 2 cut in the disc.
const DISC = ['SrfPt 0,0,0 20,0,0 20,20,0 0,20,0', 'Circle 10,10,0 8', 'Split #1 Enter #2 Enter', 'Delete #1 Enter', 'SelCrv', 'Delete'];
const RING = [...DISC, 'Circle 10,10,0 2', 'Split #1 Enter #2 Enter', 'Delete #2 Enter', 'SelCrv', 'Delete'];

export const SURFACING3_CASES: readonly Case[] = [
  // Cut back by 1 on each plate: 90 + 90 and a chamfer face 10 long and root 2 wide.
  c(
    'ChamferSrf',
    'ChamferSrf 1 1 #1;5,5,0 #2;5,0,5',
    both(
      count('surface', 0),
      where((d) => Math.abs(total(d) - (180 + 10 * Math.SQRT2)) < 1e-6),
    ),
    CORNER,
  ),
  // Further back on the first plate than on the second.
  c(
    'ChamferSrf',
    'ChamferSrf 3 1 #1;5,5,0 #2;5,0,5',
    where((d) => Math.abs(total(d) - (70 + 90 + 10 * Math.hypot(3, 1))) < 1e-6),
    CORNER,
  ),
  refused('ChamferSrf', 'ChamferSrf 1 1 #1;5,5,0 #2;25,5,0', /do not meet along an edge/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt 20,0,0 30,0,0 30,10,0 20,10,0']),

  // From 1 wide to 3 wide along 10: each plate loses a strip of 20, and the chamfer between is a little under 29.
  c(
    'VariableChamferSrf',
    'VariableChamferSrf 1 3 #1;5,5,0 #2;5,0,5',
    both(
      said(/A chamfer from 1 wide at one end to 3 at the other/),
      count('surface', 1),
      count('brep', 2),
      where((d) => d.objects('brep').every((o) => Math.abs(o.brep ? o.brep.area - 80 : 99) < 0.05) && area(d.last()) > 28 && area(d.last()) < 29.2 && d.last().name === 'Chamfer'),
    ),
    CORNER,
  ),
  // A blend of one width, 2 back on each plate: the plates keep 80 each, and the blend bulges between a flat chamfer (28.28) and a square corner (40).
  c(
    'VariableBlendSrf',
    'VariableBlendSrf 2 2 #1;5,5,0 #2;5,0,5',
    both(
      count('brep', 2),
      where((d) => d.objects('brep').every((o) => Math.abs(o.brep ? o.brep.area - 80 : 99) < 0.05) && area(d.last()) > 28.3 && area(d.last()) < 40 && d.last().name === 'Blend'),
      // It leaves each plate in the plate's own direction: its edge rows lie in the plates.
      where((d) => {
        const s = d.last().surface;
        if (!s) return false;
        const rows = [s.points[1] as unknown as number[][], s.points[s.points.length - 2] as unknown as number[][]];
        const flat = (row: number[][], axis: number) => row.every((p) => Math.abs(p[axis] as number) < 1e-3);
        return (flat(rows[0] as number[][], 2) && flat(rows[1] as number[][], 1)) || (flat(rows[0] as number[][], 1) && flat(rows[1] as number[][], 2));
      }),
    ),
    CORNER,
  ),
  refused('VariableBlendSrf', 'VariableBlendSrf 2 2 #1;5,5,0 #2;25,5,0', /do not meet along a curve/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt 20,0,0 30,0,0 30,10,0 20,10,0']),

  // An edge of a box 10 by 10 by 10 blended 2 back: the box stays one closed solid, a little smaller than it was and larger than with a flat chamfer.
  c(
    'BlendEdge',
    'BlendEdge last;5,0,0 2 2',
    both(
      said(/The edge is blended, 2 back at one end and 2 at the other\./),
      count('brep', 1),
      where((d) => {
        const b = d.last().brep;
        // A flat chamfer 2 back would leave 980.
        return b?.solid === true && b.volume < 1000 && b.volume > 980;
      }),
    ),
    ['Box 0,0,0 10,10,0 10'],
  ),

  // Through a line 2 above a flat plate, a fillet of radius 2 touches the plate 2 to the side: a quarter of a tube 10 long.
  c(
    'FilletSrfCrv',
    'FilletSrfCrv #1;8,5,0 #2 2',
    both(
      count('surface', 2),
      where((d) => Math.abs(area(d.last()) - Math.PI * 10) < 0.02 && d.last().name === 'Fillet'),
      // On the side clicked: it reaches the plate at x = 7.
      where((d) => (d.last().surface?.points.flat() ?? []).some((p) => Math.abs(p[0] - 7) < 1e-3 && Math.abs(p[2]) < 1e-3)),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line w5,0,2 w5,10,2'],
  ),
  c(
    'FilletSrfCrv',
    'FilletSrfCrv #1;2,5,0 #2 2',
    where((d) => (d.last().surface?.points.flat() ?? []).some((p) => Math.abs(p[0] - 3) < 1e-3 && Math.abs(p[2]) < 1e-3)),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line w5,0,2 w5,10,2'],
  ),
  refused('FilletSrfCrv', 'FilletSrfCrv #1;8,5,0 #2 1', /does not reach the surface/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line w5,0,5 w5,10,5']),

  // From a rail 3 away from a wall, the ball that touches the floor there and the wall has radius 3: a quarter of a tube.
  c(
    'FilletSrfToRail',
    'FilletSrfToRail #1 #3 #2',
    both(
      said(/A fillet whose radius runs from 3 to 3\./),
      where((d) => Math.abs(area(d.last()) - (Math.PI / 2) * 3 * 10) < 0.02),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt w10,0,0 w10,10,0 w10,10,10 w10,0,10', 'Line 7,0,0 7,10,0'],
  ),
  // The rail runs slantwise, so the radius changes along it: from 2 to 4.
  c('FilletSrfToRail', 'FilletSrfToRail #1 #3 #2', said(/A fillet whose radius runs from 2 to 4\./), [
    'SrfPt 0,0,0 10,0,0 10,10,0 0,10,0',
    'SrfPt w10,0,0 w10,10,0 w10,10,10 w10,0,10',
    'Line 8,0,0 6,10,0',
  ]),

  // A floor that stops 2 short of a wall, and the wall 1 short of the floor: carried on, they make an L of 12 by 10 and 11 by 10.
  c(
    'ConnectSrf',
    'ConnectSrf #1;9,5,0 #2;12,5,2',
    both(
      said(/Each surface was carried on by .* and both were cut off where they meet\./),
      count('brep', 1),
      where((d) => Math.abs(total(d) - 230) < 1e-4),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt w12,0,1 w12,10,1 w12,10,11 w12,0,11'],
  ),
  refused('ConnectSrf', 'ConnectSrf #1;9,5,0 #2;29,5,0', /do not meet however far/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'SrfPt 20,0,5 30,0,5 30,10,5 20,10,5']),

  // A disc of radius 8 on a plate 20 by 20: untrimmed, it is the whole plate again.
  c(
    'Untrim',
    'Untrim all Enter',
    where((d) => Math.abs(area(d.last()) - 400) < 1e-6),
    DISC,
  ),
  // Shrunk, it looks the same, and the surface under it is 16 by 16 (a hair more: the kernel keeps a margin of its own).
  c(
    'ShrinkTrimmedSrfToEdge',
    ['ShrinkTrimmedSrfToEdge all Enter', 'Untrim all Enter'],
    both(
      said(/The surface under 1 face was cut down to what the face uses\./),
      where((d) => Math.abs(area(d.last()) - 256) < 0.01),
    ),
    DISC,
  ),
  c(
    'ShrinkTrimmedSrfToEdge',
    'ShrinkTrimmedSrfToEdge all Enter',
    where((d) => Math.abs(area(d.last()) - Math.PI * 64) < 0.02),
    DISC,
  ),
  // With a little to spare: a twentieth of its reach on every side.
  c(
    'ShrinkTrimmedSrf',
    ['ShrinkTrimmedSrf all Enter', 'Untrim all Enter'],
    both(
      said(/with a little to spare/),
      where((d) => Math.abs(area(d.last()) - 17.6 * 17.6) < 0.01),
    ),
    DISC,
  ),
  c('ShrinkTrimmedSrf', ['ShrinkTrimmedSrfToEdge all Enter', 'ShrinkTrimmedSrfToEdge all Enter'], said(/already as small as the faces: nothing was changed/), DISC),

  // A ring (the disc with a hole of radius 2) given back the whole plate, with its hole kept.
  c(
    'UntrimBorder',
    'UntrimBorder all Enter',
    both(
      said(/1 surface with its outer trims taken off; 1 hole kept\./),
      where((d) => Math.abs(area(d.last()) - (400 - Math.PI * 4)) < 0.02),
    ),
    RING,
  ),
  c(
    'UntrimBorder',
    'UntrimBorder all Enter',
    both(
      said(/0 holes kept/),
      where((d) => Math.abs(area(d.last()) - 400) < 1e-6),
    ),
    DISC,
  ),

  // A plate cut along a wavy line: the lower piece, made again, is an untrimmed surface of the same area that ends at the wave.
  c(
    'RefitTrim',
    'RefitTrim #1;5,4,0',
    both(
      said(/the surface is untrimmed/),
      count('brep', 0),
      count('surface', 1),
      where((d) => Math.abs(area(d.last()) - 46.6667) < 0.01),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'InterpCrv 0,6,0 5,4,0 10,6,0 Enter', 'Split #1 Enter #2 Enter', 'Delete #2 Enter', 'SelCrv', 'Delete'],
  ),
  // Both parts of the same plate at once.
  c(
    'SplitRefitSurface',
    'SplitRefitSurface #1 #2',
    both(
      said(/Split into 2 untrimmed surfaces, of area (46\.6\d+|53\.3\d+) and (46\.6\d+|53\.3\d+)\./),
      count('surface', 2),
      where((d) => Math.abs(d.objects('surface').reduce((sum, o) => sum + area(o), 0) - 100) < 1e-6 && Math.abs(Math.min(...d.objects('surface').map(area)) - 46.6667) < 0.01),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'InterpCrv 0,6,0 5,4,0 10,6,0 Enter'],
  ),
  refused('SplitRefitSurface', 'SplitRefitSurface #1 #2', /must cross the surface from one edge right to the opposite edge/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Line 3,5,0 7,5,0']),

  c('ExtractBadSrf', 'ExtractBadSrf all Enter', said(/No faulty surfaces were found\./), ['Box 0,0,0 10,10,0 5']),

  // Half a tube lying on its side, open upwards: it stands straight up along its two rims, and leans 45 degrees half way down.
  c(
    'DraftAnglePoint',
    'DraftAnglePoint last;4.9,5,-1 0',
    both(
      said(/The draft is 0° at /),
      count('point', 1),
      where((d) => Math.abs(Math.abs(d.last().point?.[0] ?? 0) - 5) < 1e-3 && Math.abs(d.last().point?.[2] ?? 9) < 1e-3 && d.last().name === 'Draft angle point'),
    ),
    ['Line w5,0,0 w5,10,0', 'Revolve last Enter w0,0,0 w0,10,0 180', 'Delete #1 Enter'],
  ),
];
