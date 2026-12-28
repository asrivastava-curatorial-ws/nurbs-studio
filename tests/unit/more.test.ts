import { describe, expect, it } from 'vitest';
import {
  add,
  applyMatrix,
  arc,
  circle,
  cross,
  curvature,
  curveDomain,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  dot,
  extrude,
  interpolate,
  isoCurveU,
  isoCurveV,
  length,
  line,
  multiply,
  type NurbsCurve,
  polyline,
  revolve,
  scale,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from '../../src/lib/nurbs/core';
import {
  alike,
  approximate,
  bend,
  blendCurve,
  blendSurface,
  catenary,
  chamferCurves,
  circleIn,
  conic,
  containment,
  curveArea,
  curveCurveClosest,
  curveCurveIntersections,
  curvePlane,
  curvePlaneIntersections,
  divideByDistance,
  divideByStep,
  ellipse,
  extendCurve,
  extendSurface,
  extrudeAlong,
  extrudeToPoint,
  fitCurve,
  fitPlane,
  flipSurface,
  fromPlane,
  gridSurface,
  heightfield,
  invert,
  kinks,
  loftExact,
  matchCurve,
  networkSurface,
  offsetCurve,
  offsetSurface,
  type Plane,
  parabola,
  paramAtLength,
  planeFrom,
  planeFromNormal,
  planeToPlane,
  polygonIn,
  rectangleIn,
  refineSurface,
  seam,
  shatter,
  shear,
  simplifyPolyline,
  spiral,
  splitSurface,
  subCurve,
  subSurface,
  surfaceArea,
  surfaceClosest,
  surfaceCurvature,
  taper,
  toPlane,
  tweenCurves,
  twist,
  unroll,
  WORLD_XY,
  WORLD_XZ,
} from '../../src/lib/nurbs/more';

const near = (a: readonly number[], b: readonly number[], tol = 1e-9) => expect(dist(a, b)).toBeLessThan(tol);
const tilted: Plane = planeFrom([1, 2, 3], [1, 1, 0], [0, 1, 1]);

describe('construction planes', () => {
  it('carries points into a plane and back', () => {
    const p: Vec3 = [4, -2, 7];
    near(fromPlane(tilted, toPlane(tilted, p)), p);
    expect(dot(tilted.x, tilted.y)).toBeCloseTo(0, 12);
    near(cross(tilted.x, tilted.y), tilted.z);
    near(toPlane(WORLD_XZ, [1, 2, 3]), [1, 3, -2]);
  });
  it('stands on a normal as openNURBS makes it: world x and y when level, else by the two larger parts', () => {
    near(planeFromNormal([0, 0, 5], [0, 0, 2]).x, [1, 0, 0]);
    near(planeFromNormal([0, 0, 0], [1, -2, 0.5]).x, [-2 / Math.sqrt(5), -1 / Math.sqrt(5), 0]);
    near(planeFromNormal([0, 0, 0], [1, 0, 1]).x, [-Math.SQRT1_2, 0, Math.SQRT1_2]);
    near(planeFromNormal([0, 0, 0], [0, 0, -1]).x, [-1, 0, 0]);
  });
  it('moves what lies in one plane to lie the same way in another', () => {
    const m = planeToPlane(WORLD_XY, tilted);
    near(applyMatrix(m, [0, 0, 0]), tilted.o);
    near(applyMatrix(m, [2, 3, 4]), fromPlane(tilted, [2, 3, 4]));
    const back = invert(m);
    expect(back).not.toBeNull();
    near(applyMatrix(multiply(back as number[], m), [5, 6, 7]), [5, 6, 7]);
  });
  it('shears, and fits a plane to points', () => {
    near(applyMatrix(shear([0, 0, 0], [0, 0, 1], [1, 0, 0], 0.5), [1, 1, 2]), [2, 1, 2]);
    const pts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => fromPlane(tilted, [Math.cos(i), Math.sin(i * 2), 0]));
    const pl = fitPlane(pts) as Plane;
    expect(Math.abs(dot(pl.z, tilted.z))).toBeCloseTo(1, 9);
    expect(
      fitPlane([
        [0, 0, 0],
        [1, 1, 1],
      ]),
    ).toBeNull();
  });
});

describe('new curves', () => {
  it('draws ellipses, rounded rectangles and polygons in a plane', () => {
    const e = ellipse(tilted, 5, 2);
    const [a, b] = curveDomain(e);
    for (let i = 0; i <= 20; i++) {
      const q = toPlane(tilted, curvePoint(e, a + ((b - a) * i) / 20));
      expect((q[0] / 5) ** 2 + (q[1] / 2) ** 2).toBeCloseTo(1, 10);
      expect(q[2]).toBeCloseTo(0, 10);
    }
    const r = rectangleIn(WORLD_XY, [0, 0, 0], [10, 6, 0], 1);
    expect(curveLength(r)).toBeCloseTo(2 * (10 + 6) - 8 + 2 * Math.PI, 6);
    near(curvePoint(r, curveDomain(r)[0]), curvePoint(r, curveDomain(r)[1]), 1e-9);
    expect(curveLength(rectangleIn(WORLD_XY, [0, 0, 0], [10, 6, 0]))).toBeCloseTo(32, 9);
    const hex = polygonIn(WORLD_XY, [0, 0, 0], 2, 6, [2, 0, 0]);
    near(hex.points[0] as Vec3, [2, 0, 0]);
    expect(curveLength(hex)).toBeCloseTo(12, 9);
    // Sides touching the circle: the inradius is the radius given.
    const out = polygonIn(WORLD_XY, [0, 0, 0], 2, 4, undefined, false);
    expect(curveLength(out)).toBeCloseTo(16, 9);
  });
  it('draws conics, parabolas, spirals and hanging chains', () => {
    const p = parabola([0, 0, 0], [0, 1, 0], 4);
    for (let i = 0; i <= 10; i++) {
      const q = curvePoint(p, i / 10);
      expect(q[1]).toBeCloseTo((q[0] * q[0]) / 4, 9);
    }
    expect(conic([0, 0, 0], [1, 1, 0], [2, 0, 0], 0.5).weights[1]).toBeCloseTo(1, 12);
    const s = spiral(WORLD_XY, 1, 3, 10, 2);
    near(curvePoint(s, 1), [3, 0, 10], 1e-9);
    const c = catenary([0, 0, 0], [10, 0, 2], 14);
    expect(curveLength(c)).toBeCloseTo(14, 2);
    near(curvePoint(c, 1), [10, 0, 2], 1e-9);
    expect(curvePoint(c, 0.4)[2]).toBeLessThan(0);
  });
});

describe('measuring curves', () => {
  it('finds lengths, steps, planes, areas and what lies inside', () => {
    const c = circle([1, 1, 0], [0, 0, 1], 3);
    expect(curveLength(c, curveDomain(c)[0], paramAtLength(c, 2))).toBeCloseTo(2, 7);
    expect(divideByStep(c, Math.PI)).toHaveLength(7);
    const us = divideByDistance(c, 3);
    for (let i = 0; i + 1 < us.length; i++) expect(dist(curvePoint(c, us[i] as number), curvePoint(c, us[i + 1] as number))).toBeCloseTo(3, 6);
    expect(us).toHaveLength(6);
    const pl = curvePlane(c) as Plane;
    expect(Math.abs(pl.z[2])).toBeCloseTo(1, 9);
    expect(curvePlane(line([0, 0, 0], [1, 0, 0]))).toBeNull();
    const area = curveArea(c);
    expect(area?.area).toBeCloseTo(Math.PI * 9, 6);
    near(area?.centroid as Vec3, [1, 1, 0], 1e-6);
    expect(containment(c, [2, 2, 0])).toBe(2);
    expect(containment(c, [9, 9, 0])).toBe(0);
    expect(containment(c, [4, 1, 0])).toBe(1);
  });
  it('cuts curves into parts and finds their kinks', () => {
    const c = interpolate(
      [
        [0, 0, 0],
        [1, 2, 0],
        [3, 3, 1],
        [5, 1, 0],
        [6, 0, 2],
      ],
      3,
    );
    const part = subCurve(c, 0.25, 0.6);
    near(curvePoint(part, curveDomain(part)[0]), curvePoint(c, 0.25));
    near(curvePoint(part, curveDomain(part)[1]), curvePoint(c, 0.6));
    const pieces = shatter(c, [0.2, 0.5, 0.8]);
    expect(pieces).toHaveLength(4);
    expect(pieces.reduce((s, p) => s + curveLength(p), 0)).toBeCloseTo(curveLength(c), 6);
    expect(kinks(c)).toHaveLength(0);
    expect(
      kinks(
        polyline([
          [0, 0, 0],
          [1, 0, 0],
          [1, 1, 0],
          [2, 1, 0],
        ]),
      ),
    ).toHaveLength(2);
    const round = seam(circle([0, 0, 0], [0, 0, 1], 2), 0.3);
    expect(curveLength(round)).toBeCloseTo(4 * Math.PI, 6);
    expect(dist(curvePoint(round, curveDomain(round)[0]), [2, 0, 0])).toBeGreaterThan(0.5);
  });
});

describe('intersections', () => {
  it('finds where curves cross and come nearest', () => {
    const c = circle([0, 0, 0], [0, 0, 1], 5);
    const l = line([-10, 3, 0], [10, 3, 0]);
    const hits = curveCurveIntersections(c, l);
    expect(hits).toHaveLength(2);
    for (const h of hits) {
      expect(Math.abs(h.point[0])).toBeCloseTo(4, 7);
      expect(h.point[1]).toBeCloseTo(3, 7);
    }
    expect(curveCurveIntersections(c, line([-10, 9, 0], [10, 9, 0]))).toHaveLength(0);
    const close = curveCurveClosest(c, line([-10, 9, 0], [10, 9, 0]));
    expect(close.distance).toBeCloseTo(4, 7);
    near(close.pa, [0, 5, 0], 1e-6);
    // Two curves that pass one above the other do not cross.
    expect(curveCurveIntersections(l, line([0, -5, 1], [0, 5, 1]))).toHaveLength(0);
  });
  it('finds where a curve passes through a plane', () => {
    const c = circle([0, 0, 0], [0, 1, 0], 2);
    const us = curvePlaneIntersections(c, WORLD_XY);
    expect(us).toHaveLength(2);
    for (const u of us) expect(curvePoint(c, u)[2]).toBeCloseTo(0, 9);
  });
});

describe('changing curves', () => {
  const wavy = interpolate(
    [
      [0, 0, 0],
      [2, 1, 0],
      [4, -1, 1],
      [6, 2, 0],
      [8, 0, 0],
    ],
    3,
  );
  it('makes curves alike without changing them', () => {
    const [a, b, c] = alike([wavy, circle([0, 0, 0], [0, 0, 1], 2), line([0, 0, 0], [1, 1, 1])]) as [NurbsCurve, NurbsCurve, NurbsCurve];
    expect(a.knots).toEqual(b.knots);
    expect(a.points.length).toBe(c.points.length);
    for (let i = 0; i <= 10; i++) {
      near(curvePoint(a, i / 10), curvePoint(wavy, i / 10), 1e-9);
      expect(dist(curvePoint(b, i / 10), [0, 0, 0])).toBeCloseTo(2, 9);
      near(curvePoint(c, i / 10), [i / 10, i / 10, i / 10], 1e-9);
    }
    const mids = tweenCurves(line([0, 0, 0], [4, 0, 0]), line([0, 4, 0], [4, 4, 0]), 3);
    expect(mids.map((m) => curvePoint(m, 0.5)[1])).toEqual([1, 2, 3]);
  });
  it('fits curves to points and thins polylines', () => {
    const pts = Array.from({ length: 80 }, (_, i) => [i / 10, Math.sin(i / 10), 0] as Vec3);
    const few = approximate(pts, 3, 8);
    expect(few.points).toHaveLength(8);
    near(curvePoint(few, 0), pts[0] as Vec3);
    const fitted = fitCurve(pts, 3, 0.001);
    expect(fitted.points.length).toBeLessThan(40);
    for (const p of pts) expect(dist(p, curvePoint(fitted, curveCurveClosest(fitted, line(p, add(p, [0, 0, 1e-6]))).ua))).toBeLessThan(0.002);
    expect(
      simplifyPolyline(
        [
          [0, 0, 0],
          [1, 0.001, 0],
          [2, 0, 0],
          [2, 2, 0],
        ],
        0.01,
      ),
    ).toHaveLength(3);
  });
  it('offsets circles exactly and polylines with sharp corners', () => {
    const c = circleIn(WORLD_XY, 3);
    const big = offsetCurve(c, 1, WORLD_XY);
    const small = offsetCurve(c, -1, WORLD_XY);
    const radii = [dist(curvePoint(big, 0.3), [0, 0, 0]), dist(curvePoint(small, 0.3), [0, 0, 0])].sort();
    expect(radii[0]).toBeCloseTo(2, 9);
    expect(radii[1]).toBeCloseTo(4, 9);
    const square = polyline([
      [0, 0, 0],
      [4, 0, 0],
      [4, 4, 0],
      [0, 4, 0],
      [0, 0, 0],
    ]);
    const lengths = [curveLength(offsetCurve(square, 1, WORLD_XY)), curveLength(offsetCurve(square, -1, WORLD_XY))].sort((x, y) => x - y);
    expect(lengths[0]).toBeCloseTo(8, 9);
    expect(lengths[1]).toBeCloseTo(24, 9);
    const open = offsetCurve(
      polyline([
        [0, 0, 0],
        [4, 0, 0],
        [4, 4, 0],
      ]),
      1,
      WORLD_XY,
    );
    expect(open.points).toHaveLength(3);
    const smooth = offsetCurve(wavy, 0.2, planeFromNormal([0, 0, 0], [0, 0, 1]));
    expect(curveCurveClosest(smooth, wavy).distance).toBeGreaterThan(0.15);
  });
  it('extends curves straight, round and as they would go', () => {
    const a = arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 4, 0, Math.PI / 2);
    for (const kind of ['Arc', 'Smooth'] as const) {
      const more = extendCurve(a, 2, 'end', kind);
      expect(curveLength(more)).toBeCloseTo(2 * Math.PI + 2, 4);
      const [, b] = curveDomain(more);
      expect(dist(curvePoint(more, b), [0, 0, 0])).toBeCloseTo(4, 6);
    }
    const straight = extendCurve(a, 2, 'end', 'Line');
    near(curvePoint(straight, curveDomain(straight)[1]), [-2, 4, 0], 1e-7);
    const longer = extendCurve(wavy, 1.5, 'start', 'Smooth');
    expect(curveLength(longer)).toBeCloseTo(curveLength(wavy) + 1.5, 4);
    // The curve as it was is still there.
    for (let i = 0; i <= 10; i++) expect(curveCurveClosest(longer, line(curvePoint(wavy, i / 10), add(curvePoint(wavy, i / 10), [0, 0, 1e-7]))).distance).toBeLessThan(1e-6);
    const l = extendCurve(line([0, 0, 0], [1, 0, 0]), 2, 'end');
    near(l.points[1] as Vec3, [3, 0, 0]);
  });
  it('blends between curves keeping direction and curvature', () => {
    const a = arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 4, 0, Math.PI / 2);
    const b = line([-6, 0, 0], [-6, -5, 0]);
    const g2 = blendCurve(a, 'end', b, 'start', 2);
    near(curvePoint(g2, 0), [0, 4, 0]);
    near(curvePoint(g2, 1), [-6, 0, 0]);
    near(curveTangent(g2, 0), [-1, 0, 0], 1e-9);
    near(curveTangent(g2, 1), [0, -1, 0], 1e-9);
    expect(length(curvature(g2, 0))).toBeCloseTo(0.25, 9);
    expect(length(curvature(g2, 1))).toBeCloseTo(0, 9);
    const g1 = blendCurve(a, 'end', b, 'start', 1);
    near(curveTangent(g1, 0), [-1, 0, 0], 1e-9);
    expect(blendCurve(a, 'end', b, 'start', 0).degree).toBe(1);
  });
  it('matches a curve to another in place, direction and curvature', () => {
    const target = arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 4, 0, Math.PI / 2);
    const c = interpolate(
      [
        [0.5, 4.5, 0],
        [-2, 5, 0],
        [-4, 3, 0],
        [-6, 4, 0],
        [-8, 2, 0],
      ],
      3,
    );
    const m = matchCurve(c, 'start', target, 'end', 2);
    near(curvePoint(m, 0), [0, 4, 0]);
    near(curveTangent(m, 0), [-1, 0, 0], 1e-9);
    expect(length(curvature(m, 0))).toBeCloseTo(0.25, 9);
    // Curvature towards the circle's centre.
    expect(curvature(m, 0)[1]).toBeLessThan(0);
    near(curvePoint(m, 1), [-8, 2, 0]);
    const atEnd = matchCurve(c, 'end', target, 'start', 1);
    near(curvePoint(atEnd, 1), [4, 0, 0]);
    near(curveTangent(atEnd, 1), [0, 1, 0], 1e-9);
  });
  it('chamfers a corner', () => {
    const out = chamferCurves(line([0, 0, 0], [10, 0, 0]), [2, 0, 0], line([10, 0, 0], [10, 8, 0]), [10, 6, 0], 2, 3);
    near(curvePoint(out.chamfer, 0), [8, 0, 0], 1e-6);
    near(curvePoint(out.chamfer, 1), [10, 3, 0], 1e-6);
    expect(curveLength(out.a)).toBeCloseTo(8, 6);
    expect(curveLength(out.b)).toBeCloseTo(5, 6);
  });
});

describe('surfaces', () => {
  const profile = arc([0, 0, 0], [1, 0, 0], [0, 0, 1], 3, -Math.PI / 2 + 0.3, Math.PI / 2 - 0.3);
  const sphere = revolve(profile, [0, 0, 0], [0, 0, 1]);
  const cylinder = extrude(circle([0, 0, 0], [0, 0, 1], 2), [0, 0, 5]);
  it('measures curvature', () => {
    const [u0, u1] = surfaceDomainU(sphere);
    const [v0, v1] = surfaceDomainV(sphere);
    const k = surfaceCurvature(sphere, u0 + (u1 - u0) * 0.37, v0 + (v1 - v0) * 0.41);
    expect(k.gauss).toBeCloseTo(1 / 9, 4);
    expect(Math.abs(k.mean)).toBeCloseTo(1 / 3, 4);
    const c = surfaceCurvature(cylinder, 0.3, 0.5);
    expect(c.gauss).toBeCloseTo(0, 5);
    expect(Math.abs(c.mean)).toBeCloseTo(0.25, 4);
    expect(Math.max(Math.abs(c.k1), Math.abs(c.k2))).toBeCloseTo(0.5, 4);
    // The straight direction of a cylinder is the one of no curvature.
    const flatDir = Math.abs(c.k1) < Math.abs(c.k2) ? c.d1 : c.d2;
    expect(Math.abs(flatDir[2])).toBeCloseTo(1, 4);
  });
  it('finds the nearest point and the area', () => {
    const [u, v] = surfaceClosest(cylinder, [5, 5, 2]);
    near(surfacePoint(cylinder, u, v), [Math.SQRT2, Math.SQRT2, 2], 1e-6);
    expect(surfaceArea(cylinder).area).toBeCloseTo(2 * Math.PI * 2 * 5, 6);
    const n = surfaceNormal(cylinder, 0.2, 0.5);
    near(surfaceNormal(flipSurface(cylinder), 0.8, 0.5), scale(n, -1), 1e-6);
  });
  it('lofts through sections exactly', () => {
    const a = circle([0, 0, 0], [0, 0, 1], 2);
    const b = circle([0, 0, 4], [0, 0, 1], 2);
    const c = circle([0, 0, 9], [0, 0, 1], 2);
    for (const style of ['Normal', 'Straight', 'Loose'] as const) {
      const s = loftExact([a, b, c], style);
      for (let i = 0; i <= 8; i++)
        for (let j = 0; j <= 8; j++) {
          const p = surfacePoint(s, i / 8, j / 8);
          expect(Math.hypot(p[0], p[1])).toBeCloseTo(2, 9);
        }
      expect(surfacePoint(s, 0.3, 1)[2]).toBeCloseTo(9, 9);
    }
    const s = loftExact([a, circle([0, 0, 4], [0, 0, 1], 5), c]);
    // It passes through the middle section.
    let best = Number.POSITIVE_INFINITY;
    for (let j = 0; j <= 400; j++) best = Math.min(best, Math.abs(Math.hypot(...(surfacePoint(s, 0.2, j / 400).slice(0, 2) as [number, number])) - 5) + Math.abs(surfacePoint(s, 0.2, j / 400)[2] - 4));
    expect(best).toBeLessThan(0.02);
    const closed = loftExact([a, b, c], 'Normal', true);
    near(surfacePoint(closed, 0.4, 0), surfacePoint(closed, 0.4, 1));
  });
  it('extrudes along a curve and to a point', () => {
    const path = interpolate(
      [
        [0, 0, 0],
        [0, 1, 3],
        [0, 4, 5],
      ],
      2,
    );
    const s = extrudeAlong(circle([0, 0, 0], [0, 1, 0], 1), path);
    near(surfacePoint(s, 0, 1), add(curvePoint(circle([0, 0, 0], [0, 1, 0], 1), 0), [0, 4, 5]), 1e-9);
    const p = surfacePoint(s, 0.3, 0.5);
    expect(dist(p, curvePoint(path, 0.5))).toBeCloseTo(1, 9);
    const cone = extrudeToPoint(circle([0, 0, 0], [0, 0, 1], 2), [0, 0, 6]);
    near(surfacePoint(cone, 0.7, 1), [0, 0, 6]);
    expect(Math.hypot(...(surfacePoint(cone, 0.7, 0.5).slice(0, 2) as [number, number]))).toBeCloseTo(1, 9);
  });
  it('builds a surface through a network of curves', () => {
    const grid: Vec3[][] = [];
    for (let i = 0; i < 7; i++) {
      const row: Vec3[] = [];
      for (let j = 0; j < 7; j++) row.push([i * 2, j * 2, Math.sin(i * 0.7) * Math.cos(j * 0.5) * 1.5]);
      grid.push(row);
    }
    const base = gridSurface(grid);
    const us = [0, 0.3, 0.7, 1].map((v) => isoCurveU(base, v));
    const vs = [0, 0.25, 0.5, 0.8, 1].map((u) => isoCurveV(base, u));
    // Given out of order and one of them backwards.
    const net = networkSurface(
      [us[2] as NurbsCurve, us[0] as NurbsCurve, us[3] as NurbsCurve, us[1] as NurbsCurve],
      [vs[4] as NurbsCurve, vs[1] as NurbsCurve, vs[0] as NurbsCurve, vs[3] as NurbsCurve, vs[2] as NurbsCurve],
    );
    for (const c of [...us, ...vs])
      for (let k = 0; k <= 10; k++) {
        const p = curvePoint(c, k / 10);
        const [u, v] = surfaceClosest(net, p);
        expect(dist(surfacePoint(net, u, v), p)).toBeLessThan(0.02);
      }
    // Between the curves it stays near the surface they came from.
    let worst = 0;
    for (let i = 1; i < 10; i++)
      for (let j = 1; j < 10; j++) {
        const p = surfacePoint(base, i / 10, j / 10);
        const [u, v] = surfaceClosest(net, p);
        worst = Math.max(worst, dist(surfacePoint(net, u, v), p));
      }
    expect(worst).toBeLessThan(0.25);
    expect(() => networkSurface([line([0, 0, 0], [1, 0, 0]), line([0, 1, 0], [1, 1, 0])], [line([0, 0, 5], [0, 1, 5]), line([1, 0, 5], [1, 1, 5])])).toThrow(/cross/);
  });
  it('blends between surfaces in their tangent planes', () => {
    const a = extrude(line([0, 0, 0], [0, 6, 0]), [4, 0, 0]);
    const b = extrude(line([8, 0, 3], [8, 6, 3]), [0, 0, 4]);
    // Edge of a at x = 4 (v1), edge of b at z = 3 (v0).
    const blend = blendSurface(a, 'v1', b, 'v0');
    for (let i = 0; i <= 5; i++) {
      near(surfacePoint(blend, i / 5, 0), [4, (6 * i) / 5, 0], 1e-9);
      near(surfacePoint(blend, i / 5, 1), [8, (6 * i) / 5, 3], 1e-9);
      expect(Math.abs(dot(surfaceNormal(blend, i / 5, 0), [0, 0, 1]))).toBeCloseTo(1, 9);
      expect(Math.abs(dot(surfaceNormal(blend, i / 5, 1), [1, 0, 0]))).toBeCloseTo(1, 9);
    }
  });
  it('splits, trims by parameters, refines and extends without changing shape', () => {
    const [l, r] = splitSurface(sphere, 'v', 0.4 * (surfaceDomainV(sphere)[1] - surfaceDomainV(sphere)[0]) + surfaceDomainV(sphere)[0]);
    expect(surfaceArea(l).area + surfaceArea(r).area).toBeCloseTo(surfaceArea(sphere).area, 3);
    const [u0, u1] = surfaceDomainU(sphere);
    const part = subSurface(sphere, u0 + 0.2 * (u1 - u0), u0 + 0.6 * (u1 - u0), surfaceDomainV(sphere)[0], surfaceDomainV(sphere)[1]);
    for (let i = 0; i <= 4; i++) expect(length(surfacePoint(part, surfaceDomainU(part)[0] + ((surfaceDomainU(part)[1] - surfaceDomainU(part)[0]) * i) / 4, surfaceDomainV(part)[0]))).toBeCloseTo(3, 9);
    const fine = refineSurface(cylinder, [0.1, 0.35], [0.5]);
    expect(fine.points.length).toBeGreaterThan(cylinder.points.length);
    for (let i = 0; i <= 6; i++) near(surfacePoint(fine, i / 6, 0.3), surfacePoint(cylinder, i / 6, 0.3), 1e-9);
    const taller = extendSurface(cylinder, 'v1', 2);
    near(surfacePoint(taller, 0.25, surfaceDomainV(taller)[1]), add(surfacePoint(cylinder, 0.25, 1), [0, 0, 2]), 1e-6);
    near(surfacePoint(taller, 0.25, 0), surfacePoint(cylinder, 0.25, 0), 1e-9);
    const bump = gridSurface([
      [
        [0, 0, 0],
        [0, 1, 0.2],
        [0, 2, 0],
        [0, 3, 0.4],
      ],
      [
        [1, 0, 0.3],
        [1, 1, 0.6],
        [1, 2, 0.2],
        [1, 3, 0],
      ],
      [
        [2, 0, 0],
        [2, 1, 0.1],
        [2, 2, 0.5],
        [2, 3, 0.2],
      ],
      [
        [3, 0, 0.2],
        [3, 1, 0],
        [3, 2, 0.1],
        [3, 3, 0.3],
      ],
    ]);
    near(surfacePoint(bump, 0, 0), [0, 0, 0]);
    near(surfacePoint(bump, 1, 1), [3, 3, 0.3]);
    const wider = extendSurface(bump, 'u1', 1);
    for (let j = 0; j <= 4; j++) near(surfacePoint(wider, 1, j / 4), surfacePoint(bump, 1, j / 4), 1e-9);
    expect(surfacePoint(wider, surfaceDomainU(wider)[1], 0.5)[0]).toBeGreaterThan(3.1);
  });
  it('offsets surfaces', () => {
    const flat = extrude(line([0, 0, 0], [4, 0, 0]), [0, 3, 0]);
    const up = offsetSurface(flat, 2);
    expect(Math.abs(surfacePoint(up, 0.3, 0.6)[2])).toBeCloseTo(2, 12);
    expect(up.points).toHaveLength(2);
    const shell = offsetSurface(sphere, 1);
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) expect(Math.abs(length(surfacePoint(shell, i / 6, j / 6)) - 3)).toBeCloseTo(1, 2);
  });
  it('unrolls surfaces that are straight one way', () => {
    const quarter = extrude(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 2, 0, Math.PI / 2), [0, 0, 5]);
    const flat = unroll(quarter);
    expect(surfaceArea(flat.surface).area).toBeCloseTo(Math.PI * 5, 2);
    expect(curveLength(flat.outline)).toBeCloseTo(2 * Math.PI + 10, 2);
    for (let i = 0; i <= 4; i++) expect(surfacePoint(flat.surface, i / 4, 0.5)[2]).toBeCloseTo(0, 9);
    const cone = extrudeToPoint(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 3, 0, Math.PI), [0, 0, 4]);
    // Half a cone of slant height 5: a sector of radius 5 and arc length 3π.
    expect(surfaceArea(unroll(cone).surface).area).toBeCloseTo((5 * 3 * Math.PI) / 2, 1);
    expect(() => unroll(sphere)).toThrow(/straight one way/);
  });
  it('makes a surface from heights', () => {
    const s = heightfield(
      [
        [0, 1, 0],
        [2, 3, 2],
        [0, 1, 0],
        [1, 1, 1],
      ],
      WORLD_XY,
      10,
      6,
    );
    near(surfacePoint(s, 0, 0), [0, 0, 0]);
    near(surfacePoint(s, 1, 1), [10, 6, 1]);
    const [u, v] = surfaceClosest(s, [5, 2, 3]);
    near(surfacePoint(s, u, v), [5, 2, 3], 1e-7);
  });
});

describe('deforming', () => {
  it('twists, tapers and bends', () => {
    near(twist([0, 0, 0], [0, 0, 10], Math.PI)([1, 0, 10]), [-1, 0, 10], 1e-9);
    near(twist([0, 0, 0], [0, 0, 10], Math.PI)([1, 0, 5]), [0, 1, 5], 1e-9);
    near(taper([0, 0, 0], [0, 0, 10], 1, 0.5)([2, 0, 10]), [1, 0, 10], 1e-9);
    near(taper([0, 0, 0], [0, 0, 10], 1, 0.5)([2, 0, 0]), [2, 0, 0], 1e-9);
    // A spine of length π bent through the top of a unit half circle ends at its far end.
    const f = bend([0, 0, 0], [Math.PI, 0, 0], [1, 1, 0]);
    near(f([Math.PI / 2, 0, 0]), [1, 1, 0], 1e-9);
    near(f([Math.PI, 0, 0]), [0, 2, 0], 1e-9);
    near(f([-1, 0, 3]), [-1, 0, 3], 1e-12);
    expect(unit(sub(f([Math.PI + 1, 0, 0]), f([Math.PI, 0, 0])))[0]).toBeCloseTo(-1, 9);
  });
});
