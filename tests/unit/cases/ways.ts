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
import { isClosedCurve } from '../../../src/lib/nurbs/more';
import { trianglesOf } from '../../../src/studio/commands/kit';
import { brepVol, type Case, c, count, lastLen, lengths, near, refused, srfArea, where } from './kit';

/** The ways Rhino gives of telling a line, a circle, a box and the rest: each tried with a shape whose size is known. */
const PI = Math.PI;
type D = Parameters<NonNullable<Case['check']>>[0];
const last = (d: D): NurbsCurve => d.last().curve as NurbsCurve;
const ends = (d: D): [Vec3, Vec3] => curveDomain(last(d)).map((t) => curvePoint(last(d), t)) as [Vec3, Vec3];
const from =
  (a: Vec3, b: Vec3, tol = 1e-6) =>
  (d: D) => {
    const [p, q] = ends(d);
    expect(dist(p, a), `starts at ${p}`).toBeLessThan(tol);
    expect(dist(q, b), `ends at ${q}`).toBeLessThan(tol);
  };
const box = (d: D): [Vec3, Vec3] => {
  const k = last(d);
  const [a, b] = curveDomain(k);
  const pts = Array.from({ length: 401 }, (_, i) => curvePoint(k, a + ((b - a) * i) / 400));
  return [[0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i] as number))) as Vec3, [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i] as number))) as Vec3];
};
const fills =
  (lo: Vec3, hi: Vec3, tol = 1e-3) =>
  (d: D) => {
    const [a, b] = box(d);
    expect(dist(a, lo), `lowest ${a}`).toBeLessThan(tol);
    expect(dist(b, hi), `highest ${b}`).toBeLessThan(tol);
  };
const LINE = ['Line 0,0,0 10,0,0'];
const TWO = ['Circle 0,0,0 2', 'Circle 10,0,0 2'];
const TRIANGLE = ['Line 0,0,0 4,0,0', 'Line 4,0,0 0,3,0', 'Line 0,3,0 0,0,0'];

export const WAYS: readonly Case[] = [
  /* ---------------------------------------------------------------- lines -- */
  c('Line', 'Line BothSides 0,0,0 5,0,0', from([-5, 0, 0], [5, 0, 0])),
  c('Line', 'Line Vertical 1,2,0 7', from([1, 2, 0], [1, 2, 7])),
  c('Line', 'Line Normal #1;w2,2,2 5', from([2, 2, 2], [2, 2, 7]), ['Box 0,0,0 4,4,0 2']),
  c('Line', 'Line Angled 0,0,0 10,0,0 90 4', from([0, 0, 0], [0, 4, 0])),
  // The line lies on the direction: points off it go to the nearest point of it.
  c('Line', 'Line FourPoint 0,0,0 10,0,0 2,3,0 7,9,0', from([2, 0, 0], [7, 0, 0])),
  c('Line', 'Line Bisector 0,0,0 10,0,0 0,10,0 4', from([0, 0, 0], [2 * Math.SQRT2, 2 * Math.SQRT2, 0])),
  c('Line', 'Line Perpendicular #1;3,0,0 5,6,0', from([5, 0, 0], [5, 6, 0]), LINE),
  c('Line', 'Line Perpendicular #1;3,0,0 Along 6', from([3, 0, 0], [3, 6, 0]), LINE),
  c('Line', 'Line Perpendicular #1;2,0,0 ToCurve #2;8,0,0', from([2, 0, 0], [8, 0, 0]), TWO),
  c('Line', 'Line Tangent #1;1.8,2.4,0 5,0,0', from([1.8, 2.4, 0], [5, 0, 0]), ['Circle 0,0,0 3']),
  c('Line', 'Line Tangent #1;0,2,0 ToCurve #2;10,2,0', from([0, 2, 0], [10, 2, 0]), TWO),
  c('Line', 'Line Extension #1;9,0,0 3', from([10, 0, 0], [13, 0, 0]), LINE),
  refused('Line', 'Line Tangent #1;0,3,0 1,1,0', /No line from that point touches/, ['Circle 0,0,0 3']),

  /* ------------------------------------------------------------- polylines -- */
  c('Polyline', 'Polyline 0,0,0 10,0,0 Arc 10,6,0 Line 0,6,0 Enter', (d) => {
    expect(d.objects('curve')).toHaveLength(1);
    expect(curveLength(last(d))).toBeCloseTo(20 + 3 * PI, 6);
  }),
  c('Polyline', 'Polyline 0,0,0 Length 4 9,0,0 9,5,0 Undo Enter', from([0, 0, 0], [4, 0, 0])),

  /* --------------------------------------------------------------- circles -- */
  c('Circle', 'Circle 2Point 0,0,0 6,0,0', lastLen(6 * PI)),
  c('Circle', 'Circle Vertical 0,0,0 5', fills([-5, 0, -5], [5, 0, 5])),
  c('Circle', 'Circle Vertical 2Point 0,0,0 0,6,0', fills([0, 0, -3], [0, 6, 3])),
  c('Circle', 'Circle 0,0,0 Diameter 8', lastLen(8 * PI)),
  c('Circle', 'Circle 0,0,0 Circumference 10', lastLen(10)),
  c('Circle', `Circle 0,0,0 Area ${4 * PI}`, lastLen(4 * PI)),
  c('Circle', 'Circle Tangent #1;1.2,0,0 #2;1.8,1.6,0 ThirdCurve #3;0,1.1,0', fills([0, 0, 0], [2, 2, 0]), TRIANGLE),
  c('Circle', 'Circle Tangent #1;1.4,1.4,0 #2;8.6,1.4,0 Radius 5', fills([0, Math.sqrt(24) - 5, 0], [10, Math.sqrt(24) + 5, 0]), TWO),
  c('Circle', 'Circle Tangent #1;4,0,0 #2;4,6,0 FirstPoint', fills([1, 0, 0], [7, 6, 0]), ['Line 0,0,0 10,0,0', 'Line 0,6,0 10,6,0']),
  refused('Circle', 'Circle Tangent #1;4,0,0 #2;4,6,0 Radius 1', /No circle on the construction plane/, ['Line 0,0,0 10,0,0', 'Line 0,6,0 10,6,0']),
  c('Circle', 'Circle AroundCurve #1;5,0,0 2', fills([5, -2, -2], [5, 2, 2]), LINE),
  c('Circle', 'Circle FitPoints #1 #2 #3 #4 Enter', fills([-3, -3, 1], [3, 3, 1]), ['Points 3,0,1 -3,0,1 0,3,1 0,-3,1 Enter']),
  c('Circle', 'Circle Deformable 12 0,0,0 5', (d) => {
    const k = last(d);
    expect(k.degree).toBe(3);
    expect(k.points).toHaveLength(15);
    expect(k.weights.every((w) => w === 1)).toBe(true);
    expect(isClosedCurve(k)).toBe(true);
    expect(curveLength(k)).toBeCloseTo(10 * PI, 2);
  }),

  /* ------------------------------------------------------------------ arcs -- */
  c('Arc', 'Arc Center 0,0,0 5,0,0 Angle 90', from([5, 0, 0], [0, 5, 0])),
  c('Arc', `Arc Center 0,0,0 5,0,0 Length ${-2.5 * PI}`, from([5, 0, 0], [0, -5, 0])),
  c('Arc', 'Arc 0,0,0 10,0,0 Direction 0,5,0', (d) => {
    from([0, 0, 0], [10, 0, 0])(d);
    expect(curveLength(last(d))).toBeCloseTo(5 * PI, 9);
  }),
  c(
    'Arc',
    'Arc Extension #1;9,0,0 15,5,0',
    (d) => {
      from([10, 0, 0], [15, 5, 0])(d);
      expect(curveLength(last(d))).toBeCloseTo(2.5 * PI, 9);
    },
    LINE,
  ),
  // From one circle to the other over the top, a radius of 5: the short way round, or the long one.
  c('Arc', 'Arc Tangent #1;1.4,1.4,0 #2;8.6,1.4,0 Radius 5 Keep', lastLen(10 * Math.asin(5 / 7)), TWO),
  c('Arc', 'Arc Tangent #1;1.4,1.4,0 #2;8.6,1.4,0 Radius 5 Flip', lastLen(10 * (PI - Math.asin(5 / 7))), TWO),
  c('Arc', 'Arc Tangent #1;1.2,0,0 #2;1.8,1.6,0 ThirdCurve #3;0,1.1,0 Keep', (d) => expect(curveLength(last(d))).toBeCloseTo(1.5 * PI, 6), TRIANGLE),

  /* ------------------------------------------------------------ rectangles -- */
  c('Rectangle', 'Rectangle Vertical 0,0,0 4,0,0 3', (d) => {
    expect(curveLength(last(d))).toBeCloseTo(14, 9);
    fills([0, 0, 0], [4, 0, 3])(d);
  }),
  c('Rectangle', 'Rectangle Vertical 0,0,0 4,0,0 -3', fills([0, 0, -3], [4, 0, 0])),
  c(
    'Rectangle',
    'Rectangle AroundCurve #1;5,0,0 4 2',
    where((d) => near(curveLength(last(d)), 12) && box(d).every((p) => near(p[0], 5))),
    LINE,
  ),
  c('Plane', 'Plane AroundCurve #1;5,0,0 4 2', srfArea(8), LINE),
  refused('Rectangle', 'Rectangle 0,0,0 5,0,0', /no rectangle between them/),

  /* -------------------------------------------------- polygons and ellipses -- */
  c('Polygon', 'Polygon 4 Edge 0,0,0 5,0,0', fills([0, 0, 0], [5, 5, 0])),
  c('Polygon', 'Polygon 6 Vertical 0,0,0 2,0,0', fills([-2, 0, -Math.sqrt(3)], [2, 0, Math.sqrt(3)])),
  c(
    'Polygon',
    'Polygon 4 AroundCurve #1;5,0,0 5,2,0',
    where((d) => near(curveLength(last(d)), 8 * Math.SQRT2) && box(d).every((p) => near(p[0], 5))),
    LINE,
  ),
  c(
    'Polygon',
    'Polygon 5 Vertical Star 0,0,0 2,0,0 1',
    where((d) => box(d).every((p) => near(p[1], 0)) && near(box(d)[1][0], 2)),
  ),
  c('Ellipse', 'Ellipse Corner 0,0,0 8,4,0', fills([0, 0, 0], [8, 4, 0])),
  c('Ellipse', 'Ellipse Diameter 0,0,0 8,0,0 4,2,0', fills([0, -2, 0], [8, 2, 0])),
  c('Ellipse', 'Ellipse Vertical 0,0,0 4,0,0 w0,0,2', fills([-4, 0, -2], [4, 0, 2])),
  c(
    'Ellipse',
    'Ellipse AroundCurve #1;5,0,0 3 w5,0,2',
    where((d) => box(d).every((p) => near(p[0], 5))),
    LINE,
  ),

  /* ---------------------------------------------------------------- solids -- */
  c('Box', 'Box 3Point 0,0,0 4,0,0 4,3,0 5', brepVol(60)),
  c('Box', 'Box Vertical 0,0,0 4,0,0 3 5', brepVol(60)),
  c('Box', 'Box 0,0,0 4,3,0 -5', (d) => {
    expect(d.last().brep?.volume).toBeCloseTo(60, 6);
    expect(Math.min(...trianglesOf(d.last()).positions.filter((_, i) => i % 3 === 2))).toBeCloseTo(-5, 6);
  }),
  refused('Box', 'Box Diagonal 0,0,0 4,3,0', /would be flat/),
  c('Sphere', 'Sphere 2Point 0,0,0 6,0,0', brepVol(36 * PI, 0.01)),
  c('Sphere', 'Sphere 3Point 3,0,0 -3,0,0 0,3,0', brepVol(36 * PI, 0.01)),
  c('Sphere', 'Sphere 4Point 3,0,0 -3,0,0 0,3,0 w0,0,3', brepVol(36 * PI, 0.01)),
  c('Sphere', 'Sphere FitPoints #1 #2 #3 #4 #5 Enter', brepVol(36 * PI, 0.01), ['Points 3,0,0 -3,0,0 0,3,0 w0,0,3 w0,0,-3 Enter']),
  c('Sphere', 'Sphere AroundCurve #1;5,0,0 3', brepVol(36 * PI, 0.01), LINE),
  c('Sphere', 'Sphere Tangent #1;1.2,0,0 #2;1.8,1.6,0 ThirdCurve #3;0,1.1,0', brepVol((4 / 3) * PI, 0.01), TRIANGLE),
  c('Cylinder', 'Cylinder 0,0,0 2 BothSides 3', brepVol(24 * PI, 0.01)),
  c('Cylinder', 'Cylinder Vertical 0,0,0 2 5', (d) => {
    expect(d.last().brep?.volume).toBeCloseTo(20 * PI, 2);
    // Its axis lies level: it reaches 2 up and 2 down.
    const z = trianglesOf(d.last()).positions.filter((_, i) => i % 3 === 2);
    expect(Math.max(...z)).toBeCloseTo(2, 2);
  }),
  c('Cylinder', 'Cylinder AroundCurve #1;0,0,0 1 10', brepVol(10 * PI, 0.01), LINE),
  c('Cone', 'Cone 0,0,0 3 -4', (d) => {
    expect(d.last().brep?.volume).toBeCloseTo(12 * PI, 2);
    const z = trianglesOf(d.last()).positions.filter((_, i) => i % 3 === 2);
    // The base stays where it was put, the tip points down.
    expect(Math.min(...z)).toBeCloseTo(-4, 6);
    expect(Math.max(...z)).toBeCloseTo(0, 6);
  }),
  c('Torus', 'Torus 0,0,0 4 FixInnerDimension 1', brepVol(10 * PI * PI, 0.05)),
  refused('Torus', 'Torus 0,0,0 1 2', /thicker than the ring/),

  /* ---------------------------------------------------------------- curves -- */
  c(
    'Curve',
    'Curve Degree 2 0,0,0 5,5,0 10,0,0 Enter',
    where((d) => last(d).degree === 2),
  ),
  c(
    'Curve',
    'Curve 0,0,0 10,0,0 10,10,0 0,10,0 Close',
    where((d) => isClosedCurve(last(d)) && last(d).degree === 3),
  ),
  c('InterpCrv', 'InterpCrv 0,0,0 StartTangent 0,1,0 10,0,0 EndTangent 11,0,0 Enter', from([0, 0, 0], [10, 0, 0])),
  c(
    'InterpCrv',
    'InterpCrv Knots Uniform 0,0,0 10,0,0 10,10,0 0,10,0 Close',
    where((d) => isClosedCurve(last(d))),
  ),
  // Four circles square to a ring, lofted on into the first: a ring with no kink where it closes.
  c(
    'Loft',
    'Loft #2 #3 #4 #5 Enter Normal Yes',
    (d) => {
      const s = d.objects('surface').at(-1)?.surface as NurbsSurface;
      const [v0, v1] = surfaceDomainV(s);
      const u = surfaceDomainU(s)[0];
      expect(dist(surfacePoint(s, u, v0), surfacePoint(s, u, v1))).toBeLessThan(1e-9);
      const way = (v: number) => unit(surfaceDerivs(s, u, v)[2]);
      expect(dot(way(v0), way(v1))).toBeGreaterThan(1 - 1e-9);
    },
    ['Circle 0,0,0 20', 'Circle AroundCurve #1;20,0,0 2', 'Circle AroundCurve #1;0,20,0 2', 'Circle AroundCurve #1;-20,0,0 2', 'Circle AroundCurve #1;0,-20,0 2'],
  ),
  c('Loft', 'Loft all Enter Tight No', count('surface', 1), ['Line 0,0,0 0,5,0', 'Line 4,0,3 4,5,3', 'Line 9,0,0 9,5,0']),

  /* ----------------------------------------------------- refitted and between -- */
  c('SimplifyCrv', 'SimplifyCrv #1 Enter', (d) => expect(lengths(d)).toEqual([10]), ['Polyline 0,0,0 4,0,0 10,0,0 Enter']),
  c('TweenCurves', 'TweenCurves #1 #2 Sample 5 1', (d) => expect(curveLength(last(d))).toBeCloseTo(10, 6), ['Line 0,0,0 10,0,0', 'Line 0,4,0 10,4,0']),
  c('TweenCurves', 'TweenCurves #1 #2 Refit 2', count('curve', 4), ['Line 0,0,0 10,0,0', 'Line 0,4,0 10,4,0']),
  c(
    'DocumentProperties',
    ['DocumentProperties Angle 5', 'DocumentProperties Precision 1', 'Length last Enter'],
    (d) => {
      expect(d.session.doc.angleTolerance).toBe(5);
      expect(d.session.doc.precision).toBe(1);
      expect(d.session.log.join('\n')).toMatch(/3\.3\b/);
    },
    ['Line 0,0,0 3.3333,0,0'],
  ),
  c('Patch', 'Patch last Enter Trim 10', count('surface', 1), ['Circle 0,0,0 5']),
];
