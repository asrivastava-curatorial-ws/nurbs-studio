import { expect } from 'vitest';
import {
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  dot,
  type NurbsCurve,
  type NurbsSurface,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  unit,
  type Vec3,
} from '../../../src/lib/nurbs/core';
import { surfaceArea, surfaceCurvature } from '../../../src/lib/nurbs/more';
import { brepVol, type Case, c, count, lastLen, lengths, near, refused, where } from './kit';

/** What the modelling commands can be told beside the usual, each tried where the answer is known. */
const PI = Math.PI;
type D = Parameters<NonNullable<Case['check']>>[0];
const last = (d: D): NurbsCurve => d.objects('curve').at(-1)?.curve as NurbsCurve;
const srf = (d: D, n = -1): NurbsSurface => d.objects('surface').at(n)?.surface as NurbsSurface;
const ends = (k: NurbsCurve): [Vec3, Vec3] => curveDomain(k).map((t) => curvePoint(k, t)) as [Vec3, Vec3];
const SQUARE = ['Rectangle 0,0,0 4,4,0'];
const LINE = ['Line 0,0,0 10,0,0'];
const ELL = ['Line 0,0,0 10,0,0', 'Line 10,0,0 10,8,0'];
const area = (d: D, n = -1) => surfaceArea(srf(d, n)).area;

/** How a surface bends across one of its edges, at the middle of it: along the way out of the edge. */
const across = (s: NurbsSurface, at: Vec3): { way: Vec3; k: number } => {
  let best = { d: Number.POSITIVE_INFINITY, u: 0, v: 0 };
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
  for (let i = 0; i <= 200; i++)
    for (let j = 0; j <= 200; j++) {
      const [u, v] = [u0 + ((u1 - u0) * i) / 200, v0 + ((v1 - v0) * j) / 200];
      const d = dist(surfacePoint(s, u, v), at);
      if (d < best.d) best = { d, u, v };
    }
  const k = surfaceCurvature(s, best.u, best.v);
  const [, su, sv] = surfaceDerivs(s, best.u, best.v);
  // Across is along x here: the bend in that direction.
  const x: Vec3 = [1, 0, 0];
  const t = unit(Math.abs(dot(unit(su), x)) > Math.abs(dot(unit(sv), x)) ? su : sv);
  const [a, b] = [dot(t, k.d1), dot(t, k.d2)];
  return { way: dot(t, x) < 0 ? [-t[0], -t[1], -t[2]] : t, k: Math.abs((k.k1 * a * a + k.k2 * b * b) / (a * a + b * b)) };
};
export const OPTIONS: readonly Case[] = [
  /* --------------------------------------------------------------- offset -- */
  c('Offset', 'Offset last ThroughPoint 0,7,0', lastLen(14 * PI), ['Circle 0,0,0 5']),
  c('Offset', 'Offset last 1 10,2,0', lastLen(24), SQUARE),
  c('Offset', 'Offset last Corner Round 1 10,2,0', lastLen(16 + 2 * PI), SQUARE),
  c('Offset', 'Offset last Corner Chamfer 1 10,2,0', lastLen(16 + 4 * Math.SQRT2), SQUARE),
  c(
    'Offset',
    'Offset last Corner Smooth 1 10,2,0',
    where((d) => curveLength(last(d)) > 16 + 4 * Math.SQRT2 && curveLength(last(d)) < 24),
    SQUARE,
  ),
  c('Offset', 'Offset last Corner Round 1 2,2,0', lastLen(8), SQUARE),
  c('Offset', 'Offset last BothSides 1', (d) => expect(lengths(d).sort((a, b) => a - b)).toEqual([8, 16, 24]), SQUARE),
  c('Offset', 'Offset last BothSides Cap Round 1', lastLen(20 + 2 * PI), LINE),
  c('Offset', 'Offset last Cap Flat 2 Enter', lastLen(24), LINE),
  // A line and an arc in one curve: inside the bend the arc gets smaller, outside larger.
  c('Offset', 'Offset last 1 0,-5,0', lastLen(10 + 3 * PI), ['Polyline 0,0,0 10,0,0 Arc 10,4,0 Enter']),

  /* --------------------------------------------------- fillets and chamfers -- */
  c('Fillet', 'Fillet 2 last;5,0,0 last;10,5,0', (d) => expect(lengths(d)).toEqual([Number((36 + PI).toFixed(4))]), ['Rectangle 0,0,0 10,10,0']),
  c('Fillet', 'Fillet Join 2 #1;1,0,0 #2;10,7,0', (d) => expect(lengths(d)).toEqual([Number((14 + PI).toFixed(4))]), ELL),
  c('Fillet', 'Fillet Trim 2 #1;1,0,0 #2;10,7,0', (d) => expect(lengths(d)).toEqual([10, 8, Number(PI.toFixed(4))]), ELL),
  refused('Fillet', 'Fillet 2 last;5,0,0 last;5,10,0', /do not meet/, ['Rectangle 0,0,0 10,10,0']),
  c('Chamfer', 'Chamfer 2 2 last;5,0,0 last;10,5,0', (d) => expect(lengths(d)).toEqual([Number((36 + 2 * Math.SQRT2).toFixed(4))]), ['Rectangle 0,0,0 10,10,0']),
  c('Chamfer', 'Chamfer Join 3 4 #1;1,0,0 #2;10,7,0', (d) => expect(lengths(d)).toEqual([16]), ELL),

  /* -------------------------------------------------- lengthened and matched -- */
  c(
    'Extend',
    'Extend last;9,0,0 ToPoint 14,3,0 Line',
    where((d) => dist(ends(last(d))[1], [14, 0, 0]) < 1e-6),
    LINE,
  ),
  c('Extend', 'Extend #1;9,0,0 ToBoundary #2 Enter Line', (d) => expect(lengths(d)[0]).toBe(20), [...LINE, 'Line 20,-5,0 20,5,0']),
  c('Extend', 'Extend #1;9,0,0 ToBoundary #2 Enter Line', (d) => expect(lengths(d)[0]).toBe(15), [...LINE, 'Box 15,-5,-5 20,5,-5 10']),
  refused('Extend', 'Extend #1;9,0,0 ToBoundary #2 Enter Line', /meets none of those/, [...LINE, 'Line -20,-5,0 -20,5,0']),
  c(
    'BlendCrv',
    'BlendCrv #1;9,0,0 #2;15,1,0 EachEnd Curvature 1 Position 1',
    where((d) => last(d).degree === 5 && near(dot(unit([(last(d).points[1]?.[0] as number) - 10, last(d).points[1]?.[1] as number, 0]), [1, 0, 0]), 1)),
    [...LINE, 'Line 15,0,0 15,8,0'],
  ),
  c(
    'Match',
    'Match #1;9,0,0 #2;12,2,0 Average Tangency No',
    (d) => {
      const [a, b] = d.objects('curve').map((o) => o.curve as NurbsCurve) as [NurbsCurve, NurbsCurve];
      // Both come to the middle of the gap, and go on in one line there.
      expect(dist(ends(a)[1], [11, 1, 0])).toBeLessThan(1e-9);
      expect(dist(ends(b)[0], [11, 1, 0])).toBeLessThan(1e-9);
    },
    ['Curve 0,0,0 4,2,0 7,1,0 10,0,0 Enter', 'Curve 12,2,0 15,4,0 18,1,0 22,2,0 Enter'],
  ),

  /* -------------------------------------------------------------- mirrored -- */
  c(
    'Mirror',
    'Mirror last Enter 3Point 0,0,0 0,1,0 w0,0,1',
    where((d) => dist(ends(last(d))[1], [-10, 0, 0]) < 1e-9),
    LINE,
  ),
  c(
    'Mirror',
    'Mirror last Enter Copy XAxis 0,5,0',
    (d) => {
      expect(d.objects('curve')).toHaveLength(1);
      expect(dist(ends(last(d))[0], [0, 10, 0])).toBeLessThan(1e-9);
    },
    LINE,
  ),

  /* -------------------------------------------------------------- surfaces -- */
  c('Loft', 'Loft last Enter StartPoint w0,0,5 Normal', (d) => expect(area(d)).toBeCloseTo(PI * 3 * Math.sqrt(34), 4), ['Circle 0,0,0 3']),
  c(
    'Loft',
    'Loft all Enter Rebuild 8 Normal',
    where((d) => srf(d).points.length === 8),
    ['Line 0,0,0 10,0,0', 'Line 0,0,5 10,0,5'],
  ),
  c(
    'ExtrudeCrv',
    'ExtrudeCrv last Enter DeleteInput Direction 0,0,0 w1,0,1 4',
    (d) => {
      expect(area(d)).toBeCloseTo(20, 9);
      expect(d.objects('curve')).toHaveLength(0);
    },
    ['Line 0,0,0 0,5,0'],
  ),
  c(
    'ExtrudeSrf',
    'ExtrudeSrf last Enter Solid 3',
    (d) =>
      expect(
        d
          .objects('surface')
          .slice(1)
          .reduce((s, o) => s + surfaceArea(o.surface as NurbsSurface).area, 0),
      ).toBeCloseTo(48, 6),
    ['Plane 0,0,0 4,4,0'],
  ),
  c('ExtrudeSrf', 'ExtrudeSrf last Enter Direction 0,0,0 w0,1,1 5', brepVol(16 * 5 * Math.SQRT1_2), ['Plane 0,0,0 4,4,0']),
  c(
    'OffsetSrf',
    'OffsetSrf last Enter Solid BothSides DeleteInput 1',
    (d) => {
      brepVol(200, 3)(d);
      expect(d.objects()).toHaveLength(1);
    },
    ['Plane 0,0,0 10,10,0'],
  ),
  c('OffsetSrf', 'OffsetSrf last Enter BothSides 1', count('surface', 3), ['Plane 0,0,0 10,10,0']),
  c(
    'Sweep1',
    'Sweep1 #1 RoadlikeTop #2 Enter',
    (d) => {
      const s = srf(d);
      const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
      // The road is level across everywhere, though it climbs and turns.
      const along = Array.from({ length: 21 }, (_, i) => i / 20);
      const tilt = (uFirst: boolean) =>
        Math.max(
          ...along.map((t) =>
            Math.abs(
              uFirst
                ? surfacePoint(s, u0, v0 + (v1 - v0) * t)[2] - surfacePoint(s, u1, v0 + (v1 - v0) * t)[2]
                : surfacePoint(s, u0 + (u1 - u0) * t, v0)[2] - surfacePoint(s, u0 + (u1 - u0) * t, v1)[2],
            ),
          ),
        );
      expect(Math.min(tilt(true), tilt(false))).toBeLessThan(1e-3);
    },
    ['Helix w0,0,0 w0,0,10 8 1.5', 'Line 7,0,0 9,0,0'],
  ),

  /* -------------------------------------------------- matched and blended -- */
  c(
    'BlendSrf',
    'BlendSrf #2;0,5,0 #3;10,5,0 Curvature 1',
    (d) => {
      const [a, b] = [across(srf(d, 0), [0, 5, 0]), across(srf(d), [0, 5, 0])];
      expect(b.k).toBeCloseTo(a.k, 2);
      expect(a.k).toBeCloseTo(0.2, 3);
    },
    // A round vault of radius 5 whose edge at x = 0 runs level, and a flat plate from x = 10 on.
    ['Arc -3,0,-1 0,0,0 -1.5811388301,0,-0.2565835097', 'ExtrudeCrv last Enter Direction 0,0,0 0,10,0 10', 'Plane 10,0,0 15,10,0'],
  ),
  c(
    'MatchSrf',
    'MatchSrf #1;w4,2,1 #2;w5,2,0 PreserveOpposite Curvature',
    where((d) => Math.abs(across(srf(d, 0), [5, 2, 0]).k - 0) < 1e-2),
    ['Plane 0,0,1 4,4,1', 'Plane 5,0,0 9,4,0'],
  ),

  /* ------------------------------------------------------------- projected -- */
  c(
    'Project',
    'Project #2 CPlaneZ Enter #1 Enter',
    where((d) => near(ends(last(d))[0][2], 0) && near(curveLength(last(d)), 5)),
    ['Plane 0,0,0 10,10,0', 'Line 2,2,7 7,2,7'],
  ),
  c(
    'Project',
    'Project #2 DeleteInput Custom 0,0,0 w0,1,-1 Enter #1 Enter',
    (d) => {
      const p = d.objects('point').at(-1)?.point as Vec3;
      expect(d.objects('point')).toHaveLength(1);
      expect(dist(p, [3, 6, 0])).toBeLessThan(1e-6);
    },
    ['Plane 0,0,0 10,10,0', 'Points 3,1,5 Enter'],
  ),

  /* ----------------------------------------------- split along its own lines -- */
  c(
    'Split',
    'Split last Enter Isocurve U 3,2,0 Enter',
    (d) =>
      expect(
        d
          .objects('surface')
          .map((o) => Number(surfaceArea(o.surface as NurbsSurface).area.toFixed(6)))
          .sort((a, b) => a - b),
      ).toEqual([20, 80]),
    ['Plane 0,0,0 10,10,0'],
  ),
  c(
    'Split',
    'Split last Enter Isocurve 3,2,0 8,8,0 Enter',
    (d) => {
      // Four pieces, and the one the second point lies on cut in four again.
      expect(d.objects('surface')).toHaveLength(7);
      expect(d.objects('surface').reduce((s, o) => s + surfaceArea(o.surface as NurbsSurface).area, 0)).toBeCloseTo(100, 9);
    },
    ['Plane 0,0,0 10,10,0'],
  ),
  c('Split', 'Split last Enter Point 3,0,0', (d) => expect(lengths(d)).toEqual([3, 7]), LINE),
  c('Rebuild', 'Rebuild last DeleteInput Enter 8 3', (d) => expect(d.objects('curve').map((o) => o.curve?.points.length)).toEqual([2, 8]), LINE),
  c(
    'Rebuild',
    'Rebuild last Enter EachWay 6 9 3 2',
    where((d) => srf(d).points.length === 6 && (srf(d).points[0] as Vec3[]).length === 9 && srf(d).degreeU === 3 && srf(d).degreeV === 2),
    ['Plane 0,0,0 10,10,0'],
  ),

  /* --------------------------------------------------- turned, scaled, wound -- */
  c(
    'Rotate',
    'Rotate last Enter 0,0,0 Reference 1,0,0 0,5,0',
    where((d) => dist(ends(last(d))[1], [0, 10, 0]) < 1e-9),
    LINE,
  ),
  c(
    'Rotate3D',
    'Rotate3D last Enter 0,0,0 0,1,0 Reference 1,0,0 w0,0,-1',
    where((d) => dist(ends(last(d))[1], [0, 0, -10]) < 1e-9),
    LINE,
  ),
  c('Scale', 'Scale last Enter 0,0,0 Copy Reference 2,0,0 0,3,0', (d) => expect(lengths(d)).toEqual([10, 15]), LINE),
  c('Scale1D', 'Scale1D last Enter 0,0,0 1,0,0 Reference 10,4,0 4,9,0', lastLen(4), LINE),
  c('Helix', 'Helix Vertical 0,0,0 10 5 Pitch 2', (d) => {
    // Five turns of radius 5 climbing 10.
    expect(curveLength(last(d))).toBeCloseTo(Math.hypot(5 * 10 * PI, 10), 2);
    expect(dist(ends(last(d))[1], [ends(last(d))[0][0], ends(last(d))[0][1], 10])).toBeLessThan(1e-6);
  }),
  c(
    'Helix',
    'Helix 0,0,0 w0,0,8 3 ReverseTwist 0.25',
    where((d) => {
      const [p, q] = ends(last(d));
      return p[0] * q[1] - p[1] * q[0] < -8.9;
    }),
  ),
  c(
    'Helix',
    'Helix AroundCurve #1 2 4',
    where((d) => near(dist(ends(last(d))[0], [0, 0, 0]), 2, 1e-6) && near(curveLength(last(d)), Math.hypot(16 * PI, 10), 0.01)),
    LINE,
  ),
  c(
    'Spiral',
    'Spiral Flat 0,0,0 1 5 Pitch 2',
    where((d) => near(dist(ends(last(d))[0], [0, 0, 0]), 1) && near(dist(ends(last(d))[1], [0, 0, 0]), 5)),
  ),
  c(
    'Angle',
    'Angle TwoObjects #1 #2',
    where((d) => /Angle 90° \(90° the other way\)/.test(d.session.log.join('\n'))),
    ELL,
  ),
  c(
    'Angle',
    'Angle TwoObjects #1 #2',
    where((d) => /Angle 30° between the line and the surface/.test(d.session.log.join('\n'))),
    ['Plane 0,0,0 10,10,0', `Line 0,0,0 w0,${Math.sqrt(3)},1`],
  ),
];
