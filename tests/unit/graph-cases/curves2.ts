/** Cases for graph-curves2.ts: measuring curves, lines and circles that touch others, chains of arcs, curves with given directions, offsets on a surface, text on a surface. */
import { expect } from 'vitest';
import {
  arc,
  circle,
  closestParam,
  curveDomain,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  helix,
  interpolate,
  type NurbsCurve,
  planeSurface,
  polyline,
  type Vec3,
} from '../../../src/lib/nurbs/core';
import type { Plane } from '../../../src/lib/nurbs/graph';
import { isClosedCurve } from '../../../src/lib/nurbs/more';
import { bad, C, crvOf, DOM, type GCase, g, L, lineOf, list, lists, n, near, P, p, S, V, XY } from './kit';

const poly = (...pts: Vec3[]): NurbsCurve => polyline(pts);
const RECT = C(poly([1, 1, 0], [5, 1, 0], [5, 3, 0], [1, 3, 0], [1, 1, 0]));
const RING = circle([0, 0, 0], [0, 0, 1], 5);
const SQUARE = C(poly([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 0]));
const LINE10 = C(poly([0, 0, 0], [10, 0, 0]));
const UP10 = C(poly([0, 0, 0], [0, 0, 10]));
const SHEET = planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]);
/** How far a point lies from a curve. */
const off = (c: NurbsCurve, q: Vec3): number => dist(curvePoint(c, closestParam(c, q)), q);
const ends = (c: NurbsCurve): [Vec3, Vec3] => [curvePoint(c, curveDomain(c)[0]), curvePoint(c, curveDomain(c)[1])];
const mid = (c: NurbsCurve): Vec3 => curvePoint(c, (curveDomain(c)[0] + curveDomain(c)[1]) / 2);

export const CURVE2_CASES: readonly GCase[] = [
  g('c.derect', [RECT], (o) => {
    expect(o[0]).toEqual({ t: 'plane', o: [1, 1, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
    expect(o.slice(1)).toEqual([DOM(0, 4), DOM(0, 2)]);
  }),
  bad('c.derect', [C(RING)], /not a rectangle/),
  // A slanted four-sided ring is no rectangle either.
  bad('c.derect', [C(poly([0, 0, 0], [4, 0, 0], [5, 2, 0], [1, 2, 0], [0, 0, 0]))], /not a rectangle/),
  // A circle of radius 5 bends by a fifth everywhere: with a scale of 10 its hairs are 2 long and stand outwards.
  g('c.curvgraph', [C(RING), 1, 10], (o) => {
    const hairs = list(o[0]).map(lineOf);
    expect(hairs.length).toBeGreaterThan(8);
    for (const h of hairs) {
      expect(Math.hypot(...h.a)).toBeCloseTo(5, 9);
      expect(Math.hypot(...h.b)).toBeCloseTo(7, 6);
    }
    expect(crvOf(o[1]).points).toHaveLength(hairs.length);
  }),
  // A straight line does not bend: its hairs have no length.
  g('c.curvgraph', [LINE10, 2, 10], (o) =>
    expect(
      list(o[0])
        .map(lineOf)
        .every((h) => dist(h.a, h.b) < 1e-12),
    ).toBe(true),
  ),
  g('c.nearestobj', [LINE10, [P(3, 4, 0), P(8, 1, 0)]], (o) => {
    near(p(o[0]), [8, 0, 0], 9);
    expect(p(o[1])).toEqual([8, 1, 0]);
    expect(o[2]).toBe(1);
  }),
  g('c.nearestobj', [LINE10, [C(circle([5, 5, 0], [0, 0, 1], 2))]], (o) => {
    near(p(o[0]), [5, 0, 0], 6);
    near(p(o[1]), [5, 3, 0], 6);
  }),
  bad('c.nearestobj', [LINE10, []], /nothing to measure the curve against/),
  // A helix of radius 3 that climbs 4 a turn twists by c / (a² + c²), with c the climb for each radian.
  g('c.torsion', [C(helix([0, 0, 0], 3, 4, 3)), 0.5], (o) => {
    const c = 4 / (2 * Math.PI);
    expect(n(o[1])).toBeCloseTo(c / (9 + c * c), 2);
  }),
  g('c.torsion', [C(RING), 0.3], (o) => expect(n(o[1])).toBeCloseTo(0, 9)),
  g('c.lengthdomain', [LINE10, DOM(0.25, 0.75)], (o) => expect(n(o[0])).toBeCloseTo(5, 9)),
  g('c.lengthdomain', [C(RING), DOM(0.5, 0)], (o) => expect(n(o[0])).toBeCloseTo(5 * Math.PI, 6)),
  g('c.inside2', [P(1, 1, 0), [C(circle([20, 20, 0], [0, 0, 1], 2)), SQUARE]], (o) => expect(o.slice(0, 2)).toEqual([2, 1])),
  g('c.inside2', [P(50, 50, 0), [SQUARE]], (o) => expect(o.slice(0, 2)).toEqual([0, -1])),
  g('c.inside2', [P(10, 5, 0), [SQUARE]], (o) => expect(o[0]).toBe(1)),
  // A point above the curve's plane is moved onto it first.
  g('c.inside2', [P(5, 5, 7), [SQUARE]], (o) => {
    expect(o[0]).toBe(2);
    near(p(o[2]), [5, 5, 0], 12);
  }),
  bad('c.inside2', [P(0, 0, 0), [LINE10]], /takes closed curves/),

  g('c.contourex', [UP10, XY, [2, 5], undefined], (o) => {
    // A branch for each plane.
    expect(lists(o[0]).map((l) => l.map((v) => Number(p(v)[2].toFixed(9))))).toEqual([[2], [5]]);
    near(lists(o[1]).flat() as number[], [0.2, 0.5], 9);
  }),
  // Distances step up from the plane: 2, then 3 more.
  g('c.contourex', [UP10, XY, undefined, [2, 3]], (o) => near(lists(o[1]).flat() as number[], [0.2, 0.5], 9)),
  bad('c.contourex', [UP10, XY, undefined, undefined], /Give the heights/),

  g(
    'c.line2plane',
    [L([0, 0, 0], [1, 0, 0]), { t: 'plane', o: [-5, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }, { t: 'plane', o: [20, 3, 3], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }],
    (o) => {
      near(lineOf(o[0]).a, [-5, 0, 0], 12);
      near(lineOf(o[0]).b, [20, 0, 0], 12);
    },
  ),
  bad('c.line2plane', [L([0, 0, 0], [1, 0, 0]), XY, XY], /never meets it/),
  g('c.line4pt', [L([0, 0, 0], [1, 0, 0]), P(3, 5, 0), P(-2, 1, 1), P(7, 0, 0), P(4, 4, 4)], (o) => {
    near(lineOf(o[0]).a, [-2, 0, 0], 12);
    near(lineOf(o[0]).b, [7, 0, 0], 12);
  }),
  // From 10 away, the lines to a circle of radius 6 are 8 long and touch it at 3.6, ±4.8.
  g('c.tanlines', [P(10, 0, 0), C(circle([0, 0, 0], [0, 0, 1], 6))], (o) => {
    near(lineOf(o[0]).b, [3.6, 4.8, 0], 9);
    near(lineOf(o[1]).b, [3.6, -4.8, 0], 9);
    expect(lineOf(o[0]).a).toEqual([10, 0, 0]);
  }),
  bad('c.tanlines', [P(1, 0, 0), C(circle([0, 0, 0], [0, 0, 1], 6))], /lies inside the circle/),
  bad('c.tanlines', [P(10, 0, 0), LINE10], /must be a circle or an arc/),
  g('c.tanlinesex', [C(circle([0, 0, 0], [0, 0, 1], 2)), C(circle([10, 0, 0], [0, 0, 1], 2))], (o) => {
    near(lineOf(o[0]).a, [0, 2, 0], 9);
    near(lineOf(o[0]).b, [10, 2, 0], 9);
    near(lineOf(o[1]).b, [10, -2, 0], 9);
  }),
  bad('c.tanlinesex', [C(circle([0, 0, 0], [0, 0, 1], 9)), C(circle([1, 0, 0], [0, 0, 1], 2))], /One circle lies inside the other/),
  g('c.tanlinesin', [C(circle([0, 0, 0], [0, 0, 1], 2)), C(circle([10, 0, 0], [0, 0, 1], 3))], (o) => {
    near(lineOf(o[0]).a, [1, Math.sqrt(3), 0], 9);
    near(lineOf(o[0]).b, [8.5, -1.5 * Math.sqrt(3), 0], 9);
    // It touches both: square to each radius at the touching point.
    const l = lineOf(o[1]);
    expect((l.b[0] - l.a[0]) * l.a[0] + (l.b[1] - l.a[1]) * l.a[1]).toBeCloseTo(0, 9);
  }),
  bad('c.tanlinesin', [C(circle([0, 0, 0], [0, 0, 1], 2)), C(circle([3, 0, 0], [0, 0, 1], 2))], /circles overlap/),
  // Between two level lines 4 apart the circle has radius 2, its centre as near the guide as can be.
  g('c.circtantan', [C(poly([-10, 0, 0], [10, 0, 0])), C(poly([-10, 4, 0], [10, 4, 0])), P(1, 1.5, 0)], (o) => {
    const c = crvOf(o[0]);
    near(
      mid(c).map((x, i) => (x + (ends(c)[0][i] as number)) / 2),
      [1, 2, 0],
      6,
    );
    expect(off(c, [1, 0, 0])).toBeLessThan(1e-6);
    expect(off(c, [1, 4, 0])).toBeLessThan(1e-6);
    expect(curveLength(c)).toBeCloseTo(4 * Math.PI, 5);
  }),
  // A circle beside a line: the circle found touches both.
  g('c.circtantan', [C(circle([0, 6, 0], [0, 0, 1], 2)), C(poly([-10, 0, 0], [10, 0, 0])), P(0.5, 2, 0)], (o) => {
    const c = crvOf(o[0]);
    const r = curveLength(c) / (2 * Math.PI);
    const centre = mid(c).map((x, i) => (x + (curvePoint(c, curveDomain(c)[0])[i] as number)) / 2) as Vec3;
    expect(centre[1]).toBeCloseTo(r, 6);
    expect(Math.hypot(centre[0], centre[1] - 6)).toBeCloseTo(2 + r, 6);
  }),
  // The circle inside a 3, 4, 5 triangle: centre 1, 1 and radius 1.
  g('c.circtantantan', [C(poly([0, 0, 0], [4, 0, 0])), C(poly([4, 0, 0], [0, 3, 0])), C(poly([0, 3, 0], [0, 0, 0])), P(1.3, 0.8, 0)], (o) => {
    const c = crvOf(o[0]);
    expect(curveLength(c)).toBeCloseTo(2 * Math.PI, 5);
    for (const q of [
      [1, 0, 0],
      [0, 1, 0],
      [1.6, 1.8, 0],
    ] as Vec3[])
      expect(off(c, q)).toBeLessThan(1e-6);
  }),
  // The ellipse inside a triangle touches each side at its middle.
  g('c.inellipse', [P(0, 0), P(6, 0), P(1, 5)], (o) => {
    const c = crvOf(o[0]);
    for (const q of [
      [3, 0, 0],
      [3.5, 2.5, 0],
      [0.5, 2.5, 0],
    ] as Vec3[])
      expect(off(c, q)).toBeLessThan(1e-6);
    near((o[1] as Plane).o, [7 / 3, 5 / 3, 0], 12);
    // It stays inside: no point of it below the first side.
    expect(Math.min(...Array.from({ length: 50 }, (_, i) => curvePoint(c, curveDomain(c)[0] + ((curveDomain(c)[1] - curveDomain(c)[0]) * i) / 50)[1]))).toBeGreaterThan(-1e-9);
  }),
  bad('c.inellipse', [P(0, 0), P(1, 1), P(2, 2)], /lie on one line/),
  g('c.modarc', [C(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 5, 0, Math.PI / 2)), 2, undefined], (o) => {
    near(ends(crvOf(o[0]))[0], [2, 0, 0], 9);
    near(ends(crvOf(o[0]))[1], [0, 2, 0], 9);
  }),
  g('c.modarc', [C(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 5, 0, Math.PI / 2)), undefined, DOM(0, Math.PI)], (o) => near(ends(crvOf(o[0]))[1], [-5, 0, 0], 9)),
  bad('c.modarc', [LINE10, 2, undefined], /must be an arc or a circle/),
  // Two unit circles 4 apart and arcs of radius 2: their centres are 3 from each, at 2, ±√5.
  g('c.tanarcs', [C(circle([0, 0, 0], [0, 0, 1], 1)), C(circle([4, 0, 0], [0, 0, 1], 1)), 2], (o) => {
    const up = crvOf(o[0]);
    near(ends(up)[0], [2 / 3, Math.sqrt(5) / 3, 0], 9);
    near(ends(up)[1], [4 - 2 / 3, Math.sqrt(5) / 3, 0], 9);
    // The short way round: its middle is the point of its circle nearest the line of centres.
    near(mid(up), [2, Math.sqrt(5) - 2, 0], 9);
    near(mid(crvOf(o[1])), [2, 2 - Math.sqrt(5), 0], 9);
  }),
  bad('c.tanarcs', [C(circle([0, 0, 0], [0, 0, 1], 1)), C(circle([40, 0, 0], [0, 0, 1], 1)), 2], /No arc of that radius touches both/),
  g('c.polyedge', [P(0, 0, 0), P(2, 0, 0), P(1, 5, 0), 4], (o) => {
    const pts = crvOf(o[0]).points;
    expect(pts).toHaveLength(5);
    near(pts[1], [2, 0, 0], 9);
    near(pts[2], [2, 2, 0], 9);
    near(pts[3], [0, 2, 0], 9);
    near(p(o[1]), [1, 1, 0], 9);
  }),
  // The third point on the other side: the polygon lies below the edge.
  g('c.polyedge', [P(0, 0, 0), P(2, 0, 0), P(1, -5, 0), 6], (o) => {
    near(p(o[1]), [1, -Math.sqrt(3), 0], 9);
    expect(curveLength(crvOf(o[0]))).toBeCloseTo(12, 9);
  }),
  bad('c.polyedge', [P(0, 0, 0), P(2, 0, 0), P(5, 0, 0), 4], /must lie off the line of the edge/),
  g('c.rect3', [P(0, 0, 0), P(4, 0, 0), P(1, 3, 0)], (o) => {
    expect(crvOf(o[0]).points.map((q) => q.map((x) => Number(x.toFixed(9))))).toEqual([
      [0, 0, 0],
      [4, 0, 0],
      [4, 3, 0],
      [0, 3, 0],
      [0, 0, 0],
    ]);
    expect(o[1]).toBe(14);
  }),
  bad('c.rect3', [P(0, 0, 0), P(4, 0, 0), P(9, 0, 0)], /would have no width/),

  // A right-angled turn is a corner when corners are turns of more than a radian; the two runs are straight.
  g('c.kinky', [[P(0, 0), P(1, 0), P(2, 0), P(2, 1), P(2, 2)], 3, 1], (o) => {
    const c = crvOf(o[0]);
    expect(n(o[1])).toBeCloseTo(4, 9);
    expect(off(c, [2, 0, 0])).toBeLessThan(1e-9);
    expect(off(c, [1.5, 0, 0])).toBeLessThan(1e-9);
  }),
  // With no turn sharp enough it is one smooth curve through the points: it swings wide of the straight runs.
  g('c.kinky', [[P(0, 0), P(1, 0), P(2, 0), P(2, 1), P(2, 2)], 3, 3], (o) => {
    expect(Math.abs(n(o[1]) - 4)).toBeGreaterThan(0.05);
    expect(off(crvOf(o[0]), [1.5, 0, 0])).toBeGreaterThan(1e-3);
    expect(off(crvOf(o[0]), [2, 1, 0])).toBeLessThan(1e-9);
  }),
  // Leaving straight up, the arc to a point 2 to the right is a half circle over it; the next is one under.
  g('c.polyarc', [[P(0, 0), P(2, 0), P(4, 0)], V(0, 1, 0), false], (o) => {
    const c = crvOf(o[0]);
    expect(curveLength(c)).toBeCloseTo(2 * Math.PI, 6);
    expect(off(c, [1, 1, 0])).toBeLessThan(1e-9);
    expect(off(c, [3, -1, 0])).toBeLessThan(1e-9);
  }),
  // With no direction given the first piece is straight; closed, an arc leads back to the start.
  g('c.polyarc', [[P(0, 0), P(2, 0), P(2, 2)], undefined, false], (o) => {
    const c = crvOf(o[0]);
    expect(off(c, [1, 0, 0])).toBeLessThan(1e-9);
    expect(curveLength(c)).toBeCloseTo(2 + Math.PI, 6);
  }),
  g('c.polyarc', [[P(0, 0), P(2, 0), P(2, 2)], undefined, true], (o) => near(ends(crvOf(o[0]))[1], [0, 0, 0], 9)),
  bad('c.polyarc', [[P(0, 0), P(2, 0)], V(-1, 0, 0), false], /cannot turn straight back/),
  g('c.tancurve', [[P(0, 0), P(3, 0)], [V(0, 1, 0), V(0, -1, 0)], 0.5, 3], (o) => {
    const c = crvOf(o[0]);
    expect(c.points).toEqual([
      [0, 0, 0],
      [0, 1, 0],
      [3, 1, 0],
      [3, 0, 0],
    ]);
    near(mid(c), [1.5, 0.75, 0], 12);
    near(curveTangent(c, curveDomain(c)[1]), [0, -1, 0], 9);
  }),
  g('c.tancurve', [[P(0, 0), P(3, 0)], [V(0, 5, 0), V(0, -5, 0)], 0.5, 5], (o) => {
    expect(crvOf(o[0]).points.map((q) => Number(q[1].toFixed(9)))).toEqual([0, 0.6, 1.2, 1.2, 0.6, 0]);
  }),
  bad('c.tancurve', [[P(0, 0), P(3, 0)], [V(0, 1, 0), V(0, -1, 0)], 0.5, 4], /degree is 3 or 5/),
  bad('c.tancurve', [[P(0, 0), P(3, 0)], [V(0, 1, 0)], 0.5, 3], /one for each point/),
  g('c.knots', [5, 3, false], (o) => {
    const k = o[0] as number[];
    expect(k).toHaveLength(9);
    expect(new Set(k.slice(0, 4)).size).toBe(1);
    expect(new Set(k.slice(5)).size).toBe(1);
    expect(k[4]).toBeGreaterThan(k[0] as number);
    expect(k[4]).toBeLessThan(k[8] as number);
  }),
  g('c.knots', [5, 3, true], (o) => expect(o[0]).toEqual([-3, -2, -1, 0, 1, 2, 3, 4, 5])),
  bad('c.knots', [3, 3, false], /at least one more control point than its degree/),
  // A quarter of a circle by its three control points, the middle one weighted.
  g(
    'c.nurbspwk',
    [
      [P(1, 0), P(1, 1), P(0, 1)],
      [1, Math.SQRT1_2, 1],
      [0, 0, 0, 1, 1, 1],
    ],
    (o) => {
      expect(n(o[1])).toBeCloseTo(Math.PI / 2, 9);
      expect(Math.hypot(...mid(crvOf(o[0])))).toBeCloseTo(1, 12);
    },
  ),
  // Knots counted as Rhino counts them (two fewer) give the same curve as no knots at all.
  g('c.nurbspwk', [[P(0, 0), P(1, 2), P(3, 2), P(4, 0)], undefined, [0, 0, 0, 1, 1, 1]], (o) => {
    expect(crvOf(o[0]).degree).toBe(3);
    near(mid(crvOf(o[0])), [2, 1.5, 0], 12);
  }),
  g('c.nurbspwk', [[P(0, 0), P(1, 2), P(3, 2), P(4, 0)], undefined, undefined], (o) => near(mid(crvOf(o[0])), [2, 1.5, 0], 12)),
  bad('c.nurbspwk', [[P(0, 0), P(1, 2), P(3, 2)], [1, 0, 1], undefined], /Every weight must be more than nought/),
  bad('c.nurbspwk', [[P(0, 0), P(1, 2), P(3, 2)], undefined, [0, 1]], /do not fit 3 control points/),
  g('c.blendpt', [C(poly([0, 0, 0], [1, 0, 0])), C(poly([3, 0, 0], [4, 0, 0])), P(2, 1, 0), 1], (o) => {
    const c = crvOf(o[0]);
    near(ends(c)[0], [1, 0, 0], 12);
    near(ends(c)[1], [3, 0, 0], 12);
    expect(off(c, [2, 1, 0])).toBeLessThan(1e-9);
    // It leaves the first curve the way that curve runs.
    near(curveTangent(c, curveDomain(c)[0]), [1, 0, 0], 9);
  }),
  g('c.blendpt', [C(poly([0, 0, 0], [1, 0, 0])), C(poly([3, 0, 0], [4, 0, 0])), P(2, 1, 0), 0], (o) => expect(crvOf(o[0]).points).toHaveLength(3)),

  // The arc leaves both sides 2 from a square corner: its radius is 2 as well.
  g('c.filletdist', [C(poly([0, 0, 0], [10, 0, 0], [10, 10, 0])), 2], (o) => {
    const c = crvOf(list(o[0])[0]);
    expect(curveLength(c)).toBeCloseTo(16 + Math.PI, 6);
    expect(off(c, [10 - 2 + Math.SQRT2, 2 - Math.SQRT2, 0])).toBeLessThan(1e-9);
  }),
  // At a corner of 60 degrees the same distance gives a tighter arc.
  g('c.filletdist', [C(poly([10, 0, 0], [0, 0, 0], [5, 5 * Math.sqrt(3), 0])), 3], (o) => expect(curveLength(crvOf(list(o[0])[0]))).toBeCloseTo(14 + Math.sqrt(3) * ((2 * Math.PI) / 3), 6)),
  g('c.offsetloose', [LINE10, 2, XY], (o) =>
    expect(crvOf(o[0]).points).toEqual([
      [0, -2, 0],
      [10, -2, 0],
    ]),
  ),
  g('c.offsetsrf', [C(poly([2, 1, 0], [2, 9, 0])), 1, S(SHEET)], (o) => {
    const c = crvOf(o[0]);
    for (let i = 0; i <= 10; i++) {
      const q = curvePoint(c, curveDomain(c)[0] + ((curveDomain(c)[1] - curveDomain(c)[0]) * i) / 10);
      expect(q[0]).toBeCloseTo(1, 6);
      expect(q[2]).toBeCloseTo(0, 9);
    }
    near(ends(c)[1], [1, 9, 0], 6);
  }),
  g('c.collapse', [C(poly([0, 0, 0], [5, 0, 0], [5, 0.001, 0], [10, 0, 0])), 0.01], (o) => {
    expect(crvOf(o[0]).points).toEqual([
      [0, 0, 0],
      [5, 0.0005, 0],
      [10, 0, 0],
    ]);
    expect(o[1]).toBe(1);
  }),
  // The ends of an open polyline stay where they are.
  g('c.collapse', [C(poly([0, 0, 0], [0.001, 0, 0], [5, 0, 0], [5, 0.001, 0])), 0.01], (o) => {
    expect(crvOf(o[0]).points).toEqual([
      [0, 0, 0],
      [5, 0.001, 0],
    ]);
    expect(o[1]).toBe(2);
  }),
  g(
    'c.simplify',
    [
      C(
        interpolate(
          [
            [0, 0, 0],
            [3, 0, 0],
            [7, 0, 0],
            [10, 0, 0],
          ],
          3,
        ),
      ),
      0.01,
      0.0175,
    ],
    (o) => {
      expect(crvOf(o[0]).points).toHaveLength(2);
      expect(o[1]).toBe(true);
    },
  ),
  // Grasshopper's own Interpolate, with its knot styles and the closed kind.
  g('interp', [[P(0, 0), P(1, 1), P(3, 0), P(4, 1)], 3], (o) => {
    expect(o).toHaveLength(3);
    expect(o[1]).toBeCloseTo(curveLength((o[0] as { c: NurbsCurve }).c), 9);
    expect(o[2]).toEqual({ t: 'dom', a: 0, b: 1 });
  }),
  g('interp', [[P(1, 0), P(0, 1), P(-1, 0), P(0, -1)], 3, true, 0], (o) => {
    const { c } = o[0] as { c: NurbsCurve };
    expect(isClosedCurve(c, 1e-9)).toBe(true);
    // A cubic through four points of a circle comes a little short of its way round.
    expect(o[1]).toBeGreaterThan(6.15);
    expect(o[1]).toBeLessThan(2 * Math.PI);
  }),
  g('c.interpt', [[P(0, 0), P(4, 0)], V(0, 1), V(0, -1)], (o) => {
    const { c } = o[0] as { c: NurbsCurve };
    expect(curveTangent(c, curveDomain(c)[0])[1]).toBeCloseTo(1, 9);
    expect(curveTangent(c, curveDomain(c)[1])[1]).toBeCloseTo(-1, 9);
  }),
  g('c.simplify', [C(poly([0, 0, 0], [5, 0, 0], [10, 0.001, 0], [10, 5, 0])), 0.01, 0.0175], (o) => {
    expect(crvOf(o[0]).points).toHaveLength(3);
    expect(o[1]).toBe(true);
  }),
  // Eight points round a circle, joined smoothly, are a true circle to within a hundredth of its radius.
  g(
    'c.simplify',
    [
      C(
        interpolate(
          Array.from({ length: 33 }, (_, i) => [5 * Math.cos((i * Math.PI) / 16), 5 * Math.sin((i * Math.PI) / 16), 0] as Vec3),
          3,
        ),
      ),
      0.01,
      0.0175,
    ],
    (o) => {
      expect(o[1]).toBe(true);
      expect(curveLength(crvOf(o[0]))).toBeCloseTo(10 * Math.PI, 3);
    },
  ),
  g(
    'c.simplify',
    [
      C(
        interpolate(
          [
            [0, 0, 0],
            [3, 2, 0],
            [7, -2, 0],
            [10, 0, 0],
          ],
          3,
        ),
      ),
      0.01,
      0.0175,
    ],
    (o) => expect(o[1]).toBe(false),
  ),

  g('s.textonsrf', ['Hi', 2, S(SHEET), P(0.1, 0.5)], (o) => {
    const outlines = list(o[0]).map(crvOf);
    // An H, the stem of an i and its dot.
    expect(outlines.length).toBeGreaterThanOrEqual(3);
    const all = outlines.flatMap((c) => c.points);
    expect(Math.min(...all.map((q) => q[0]))).toBeGreaterThanOrEqual(1 - 0.3);
    expect(Math.min(...all.map((q) => q[1]))).toBeGreaterThanOrEqual(5 - 0.1);
    // Capitals of a face stand about seven tenths of its height.
    expect(Math.max(...all.map((q) => q[1]))).toBeGreaterThan(5 + 1.2);
    expect(Math.max(...all.map((q) => q[1]))).toBeLessThan(5 + 2.2);
    expect(all.every((q) => Math.abs(q[2]) < 1e-9)).toBe(true);
    expect(n(o[1])).toBeGreaterThan(1);
  }),
  bad('s.textonsrf', ['  ', 2, S(SHEET), P(0.1, 0.5)], /no text to lay/),
];
