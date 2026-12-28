import { curvePoint } from '../../../src/lib/nurbs/core';
import { boundsOf, type ModelObject } from '../../../src/lib/nurbs/model';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const near = (a: readonly number[] | undefined, b: readonly number[], eps = 1e-6): boolean => a !== undefined && a.length === b.length && a.every((v, i) => Math.abs(v - (b[i] as number)) < eps);
const cage = (d: D) => d.objects('cage')[0] as ModelObject;
const top = (o: ModelObject | undefined): number => (o ? (boundsOf([o])?.max[2] ?? Number.NaN) : Number.NaN);

// A flat mesh sheet 10 by 10 in a 4 by 4 grid, in a cage of 3 by 3 by 2 control points.
const SHEET = ['MeshPlane 0,0,0 10,10,0 4 4'];
const HELD = [...SHEET, 'CageEdit #1 Enter BoundingBox 3 3 2'];
// The cage's control points are numbered x fastest, then y, then z: 4 and 13 are the middle ones of its lower and upper layers.
const LIFTED = [...HELD, 'SelControlPoint #2 4,13', 'Move 0,0,0 0,0,8'];

export const CAGE_CASES: readonly Case[] = [
  // Round a box 10 by 6 by 4, a little larger than it (2 in 100 of its largest side).
  c(
    'Cage',
    'Cage all Enter 4 3 2',
    both(
      said(/A cage of 4 by 3 by 2 control points\./),
      count('cage', 1),
      where((d) => cage(d).ffd?.points.length === 24 && near(cage(d).ffd?.origin, [-0.2, -0.2, -0.2]) && near(cage(d).ffd?.axes[0], [10.4, 0, 0])),
    ),
    ['Box 0,0,0 10,6,0 4'],
  ),
  c(
    'Cage',
    'Cage Enter 0,0,0 10,6,0 4 2 2 2',
    where((d) => cage(d).ffd?.points.length === 8 && near(cage(d).ffd?.origin, [0, 0, 0]) && near(cage(d).ffd?.axes[2], [0, 0, 4])),
  ),
  refused('Cage', 'Cage Enter 0,0,0 10,0,0 4 2 2 2', /some length, some width and some height/),

  c(
    'CageEdit',
    'CageEdit #1 Enter BoundingBox 3 3 2',
    both(
      said(/1 object held in the cage\./),
      count('cage', 1),
      // Held through History, with the cage's points shown and the cage selected.
      where((d) => d.session.doc.history[d.objects('mesh')[0]?.id ?? '']?.op === 'cage' && d.session.pointsFor.has(cage(d).id) && d.session.selected.has(cage(d).id)),
    ),
    SHEET,
  ),
  // The middle control points lifted by 8: the middle of the sheet rises by a half of that (the weight of the middle of three, twice over).
  c(
    'CageEdit',
    ['SelControlPoint #2 4,13', 'Move 0,0,0 0,0,8'],
    where((d) => {
      const m = d.objects('mesh')[0] as ModelObject;
      const z = (m.mesh?.positions ?? []).filter((_, i) => i % 3 === 2);
      // The sheet's own middle vertex is the thirteenth of 25; its corners all but stay down (the cage is a little larger than the sheet).
      return Math.abs(Math.max(...z) - 8 * 0.5 * 0.5) < 1e-6 && Math.abs((z[12] as number) - 2) < 1e-6 && Math.abs(z[0] as number) < 0.02;
    }),
    HELD,
  ),
  // In an existing cage, and several objects at once: a curve and a surface.
  c(
    'CageEdit',
    ['CageEdit #1 #2 Enter Pick #3', 'SelControlPoint #3 All', 'Move 0,0,0 0,0,5'],
    where((d) => {
      const [curve, surface] = [d.objects('curve')[0], d.objects('surface')[0]];
      return Math.abs(top(curve) - 5) < 1e-6 && Math.abs(top(surface) - 5) < 1e-6 && Object.keys(d.session.doc.history).length === 2;
    }),
    ['Line 1,1,0 9,1,0', 'SrfPt 0,3,0 10,3,0 10,9,0 0,9,0', 'Cage Enter 0,0,-1 10,10,-1 4 2 2 2'],
  ),
  // A solid box, whose faces are whole surfaces, is held too and stays a solid.
  c(
    'CageEdit',
    ['CageEdit #1 Enter BoundingBox 2 2 2', 'SelControlPoint #2 4,5,6,7', 'Move 0,0,0 0,0,3'],
    where((d) => d.objects('brep').length === 1 && Math.abs(top(d.objects('brep')[0]) - 7) < 0.2),
    ['Box 0,0,0 10,6,0 4'],
  ),
  // So is one with trimmed faces: the round caps of a cylinder rise with the top of the cage, and it stays a solid.
  c(
    'CageEdit',
    ['CageEdit #1 Enter BoundingBox 2 2 2', 'SelControlPoint #2 4,5,6,7', 'Move 0,0,0 0,0,5'],
    where((d) => {
      const b = d.objects('brep')[0]?.brep;
      return Boolean(b?.solid) && Math.abs((b?.volume ?? 0) / (Math.PI * 90 * 1.5) - 1) < 0.02;
    }),
    ['Cylinder 0,0,0 3 10'],
  ),

  c(
    'ReleaseFromCage',
    ['ReleaseFromCage #1 Enter', 'SelControlPoint #2 4,13', 'Move 0,0,0 0,0,50'],
    both(
      said(/1 object let go\./),
      // Let go, it stays as the cage had bent it and follows no more.
      where((d) => Math.abs(top(d.objects('mesh')[0]) - 2) < 1e-6 && Object.keys(d.session.doc.history).length === 0),
    ),
    LIFTED,
  ),
  refused('ReleaseFromCage', 'ReleaseFromCage #1 Enter', /None of those is held in a cage\./, SHEET),
  c(
    'SelCaptives',
    'SelCaptives',
    both(
      selected(1),
      where((d) => d.session.selected.has(d.objects('mesh')[0]?.id ?? '')),
    ),
    [...HELD, 'SelNone'],
  ),
  c(
    'SelControls',
    'SelControls',
    both(
      selected(1),
      where((d) => d.session.selected.has(cage(d).id)),
    ),
    [...HELD, 'SelNone', 'Cage Enter 20,0,0 30,10,0 5 2 2 2', 'SelNone'],
  ),
  // The sheet as it was before the cage lifted it: flat.
  c(
    'ExtractOriginalCaptives',
    'ExtractOriginalCaptives #1 Enter',
    both(
      count('mesh', 2),
      where((d) => Math.abs(top(d.last())) < 1e-9 && Math.abs(top(d.objects('mesh')[0]) - 2) < 1e-6),
    ),
    LIFTED,
  ),
  refused('ExtractOriginalCaptives', 'ExtractOriginalCaptives #1 Enter', /None of those is held in a cage\./, SHEET),

  // The middle of a line pulled up by 3: it goes exactly there, and the ends stay.
  c(
    'SoftEditCrv',
    'SoftEditCrv last;5,0,0 3 5,0,3',
    where((d) => {
      const curve = d.last().curve as NonNullable<ModelObject['curve']>;
      const at = (t: number) => curvePoint(curve, t * (curve.knots.at(-1) as number));
      return near(at(0.5), [5, 0, 3], 1e-6) && near(at(0), [0, 0, 0]) && near(at(1), [10, 0, 0]) && at(0.1)[2] < 1e-6 && at(0.4)[2] > 0.5;
    }),
    ['Line 0,0,0 10,0,0'],
  ),
  refused('SoftEditCrv', 'SoftEditCrv last;5,0,0 0.0000001 5,0,3', /too short for the curve to follow/, ['Line 0,0,0 10,0,0']),
  // The middle of a flat sheet pulled up by 2: a bump there, the rim left flat.
  c(
    'SoftEditSrf',
    'SoftEditSrf last;5,5,0 3 5,5,2',
    where((d) => {
      const pts = (d.last().surface?.points ?? []).flat();
      return (
        Math.abs(top(d.last()) - Math.max(...pts.map((p) => p[2]))) < 1e-9 && Math.max(...pts.map((p) => p[2])) > 1.5 && pts.filter((p) => p[0] < 1 || p[0] > 9).every((p) => Math.abs(p[2]) < 1e-9)
      );
    }),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'],
  ),
  // Moved softly: the vertex at the point moves in full, vertices beyond the radius not at all.
  c(
    'SoftTransform',
    'SoftTransform last Enter 5,5,0 4 Move 5,5,6',
    where((d) => {
      const z = (d.last().mesh?.positions ?? []).filter((_, i) => i % 3 === 2);
      return Math.abs((z[12] as number) - 6) < 1e-9 && Math.abs(z[0] as number) < 1e-12 && (z[7] as number) > 0 && (z[7] as number) < 6;
    }),
    SHEET,
  ),
  c(
    'SoftTransform',
    'SoftTransform last Enter 5,5,0 4 Scale 2',
    where((d) => {
      const p = d.last().mesh?.positions ?? [];
      // The vertex 2.5 from the middle is pushed outwards; the corner, beyond the radius, stays.
      return (p[3 * 7] as number) < 5 && (p[3 * 7] as number) > 0 && Math.abs((p[3 * 7] as number) - 2.5) > 0.1 && near([p[0] as number, p[1] as number], [0, 0]);
    }),
    SHEET,
  ),
  c(
    'SoftTransform',
    'SoftTransform last Enter 5,5,0 4 Rotate 90',
    where((d) => {
      const p = d.last().mesh?.positions ?? [];
      return near([p[36] as number, p[37] as number], [5, 5]) && near([p[0] as number, p[1] as number], [0, 0]) && Math.abs((p[3 * 7 + 1] as number) - 5) > 0.1;
    }),
    SHEET,
  ),
  // A small square laid onto a sheet standing upright at x = 20: its base point goes to the point clicked, and it lies in the sheet.
  c(
    'Splop',
    'Splop #1 Enter 1,1,0 1 #2;20,5,5 Enter',
    both(
      said(/1 copy wrapped onto the surface\./),
      count('surface', 3),
      where((d) => {
        const b = boundsOf([d.last()]);
        return b !== null && Math.abs(b.min[0] - 20) < 1e-6 && Math.abs(b.max[0] - 20) < 1e-6 && b.min[1] > 3.9 && b.max[1] < 6.1 && b.min[2] > 3.9 && b.max[2] < 6.1;
      }),
    ),
    ['SrfPt 0,0,0 2,0,0 2,2,0 0,2,0', 'SrfPt 20,0,0 20,10,0 20,10,10 20,0,10'],
  ),
  // The four middle control points of a flat sheet moved 2 along its normal.
  c(
    'MoveUVN',
    ['SelControlPoint last 5,6,9,10', 'MoveUVN 0 0 2'],
    both(
      said(/4 control points moved 0 along u, 0 along v and 2 along the normal\./),
      where((d) => {
        const pts = (d.last().surface?.points ?? []).flat();
        return pts.filter((p) => Math.abs(Math.abs(p[2]) - 2) < 1e-9).length === 4 && pts.filter((p) => Math.abs(p[2]) < 1e-12).length === 12;
      }),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Rebuild last Enter 4 3'],
  ),
  refused('MoveUVN', 'MoveUVN 0 0 2', /Pick control points of a surface first/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0']),
];
