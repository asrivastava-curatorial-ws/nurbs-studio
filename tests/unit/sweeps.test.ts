/** Sweeps through several cross-sections. */
import { describe, expect, it } from 'vitest';
import {
  arc,
  circle,
  closestParam,
  compatible,
  curveDomain,
  curvePoint,
  dist,
  edgeSurface,
  interpolate,
  line,
  loft,
  type NurbsCurve,
  polyline,
  ruled,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  transformCurve,
  translation,
  type Vec3,
} from '../../src/lib/nurbs/core';
import { isClosedCurve, samples, surfaceArea, surfaceClosest } from '../../src/lib/nurbs/more';
import { framesAlong, sweepAlong, sweepBetween } from '../../src/lib/nurbs/sweeps';

/** How far a curve strays from a surface. */
const strays = (s: ReturnType<typeof sweepAlong>, c: NurbsCurve): number => Math.max(...samples(c, 6).map(({ p }) => dist(p, surfacePoint(s, ...surfaceClosest(s, p)))));

describe('sweeping along one rail', () => {
  it('goes through every section where it stands', () => {
    const rail = interpolate(
      [
        [0, 0, 0],
        [10, 0, 2],
        [20, 5, 0],
        [30, 5, 0],
      ],
      3,
    );
    const at = (t: number, r: number) => {
      const [a, b] = curveDomain(rail);
      const u = a + (b - a) * t;
      const f = framesAlong(rail, [u])[0] as { o: Vec3; z: Vec3 };
      return circle(f.o, f.z, r);
    };
    const sections = [at(1, 3), at(0, 1), at(0.5, 2)];
    const s = sweepAlong(rail, sections);
    for (const c of sections) expect(strays(s, c)).toBeLessThan(0.02);
  });

  it('makes a cone of two circles and a cylinder of one', () => {
    const rail = line([0, 0, 0], [0, 0, 10]);
    expect(surfaceArea(sweepAlong(rail, [circle([0, 0, 0], [0, 0, 1], 2)])).area).toBeCloseTo(2 * Math.PI * 2 * 10, 3);
    const cone = sweepAlong(rail, [circle([0, 0, 0], [0, 0, 1], 1), circle([0, 0, 10], [0, 0, 1], 3)]);
    expect(surfaceArea(cone).area).toBeCloseTo(Math.PI * 4 * Math.hypot(10, 2), 2);
    const [u0, u1] = surfaceDomainU(cone);
    const [v0, v1] = surfaceDomainV(cone);
    const middle = surfacePoint(cone, (u0 + u1) / 3, (v0 + v1) / 2);
    expect(Math.hypot(middle[0], middle[1])).toBeCloseTo(1 + middle[2] / 5, 4);
  });

  it('turns a section drawn the other way round, or begun at another side, to suit the first', () => {
    const rail = line([0, 0, 0], [0, 0, 10]);
    const square = (z: number, from: number, back: boolean): NurbsCurve => {
      const p: Vec3[] = [
        [1, 1, z],
        [-1, 1, z],
        [-1, -1, z],
        [1, -1, z],
      ];
      const q = Array.from({ length: 5 }, (_, i) => p[((((back ? -i : i) + from) % 4) + 4) % 4] as Vec3);
      return polyline(q);
    };
    const s = sweepAlong(rail, [square(0, 0, false), square(10, 2, true)]);
    expect(surfaceArea(s).area).toBeCloseTo(80, 3);
  });

  it('closes round a closed rail, without a twist left over', () => {
    const ring = interpolate(
      [
        [10, 0, 0],
        [0, 10, 4],
        [-10, 0, 0],
        [0, -10, 4],
        [10, 0, 0],
      ],
      3,
    );
    const f = framesAlong(ring, [curveDomain(ring)[0]])[0] as { o: Vec3; x: Vec3; z: Vec3 };
    const profile = arc(
      f.o,
      f.x,
      [0, 0, 0].map((_, i) => (f.z[(i + 1) % 3] as number) * (f.x[(i + 2) % 3] as number) - (f.z[(i + 2) % 3] as number) * (f.x[(i + 1) % 3] as number)),
      1,
      0,
      Math.PI,
    );
    const s = sweepAlong(ring, [profile]);
    const [u0, u1] = surfaceDomainU(s);
    const [v0, v1] = surfaceDomainV(s);
    const across = [0.1, 0.4, 0.8].map((t) => dist(surfacePoint(s, u0 + (u1 - u0) * t, v0), surfacePoint(s, u0 + (u1 - u0) * t, v1)));
    expect(Math.max(...across)).toBeLessThan(1e-9);
  });

  it('says when two sections stand at one place', () => {
    expect(() => sweepAlong(line([0, 0, 0], [0, 0, 10]), [circle([0, 0, 0], [0, 0, 1], 1), circle([0, 0, 0], [0, 0, 1], 2)])).toThrow(/same place/);
  });
});

describe('sections made alike without changing them', () => {
  it('lofts a square to a circle with its corners sharp and the circle round', () => {
    const square = polyline([
      [2, 2, 0],
      [-2, 2, 0],
      [-2, -2, 0],
      [2, -2, 0],
      [2, 2, 0],
    ]);
    const top = arc([0, 0, 5], [Math.SQRT1_2, Math.SQRT1_2, 0], [-Math.SQRT1_2, Math.SQRT1_2, 0], 2, 0, 2 * Math.PI);
    for (const s of [loft([square, top]), ruled(square, top), loft([square, top, transformCurve(square, translation([0, 0, 9]))])]) {
      expect(strays(s, square)).toBeLessThan(1e-6);
      expect(strays(s, top)).toBeLessThan(1e-6);
      expect(s.points.flat().some((p) => dist(p, [2, 2, 0]) < 1e-9)).toBe(true);
    }
  });
  it('keeps curves of unlike degrees and knots exactly', () => {
    const list = [
      interpolate(
        [
          [0, 0, 0],
          [1, 2, 0],
          [5, 1, 0],
          [6, 3, 0],
        ],
        3,
      ),
      polyline([
        [0, 0, 0],
        [2, 2, 0],
        [3, 0, 0],
      ]),
      arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 3, 0, 2),
    ];
    const made = compatible(list);
    expect(new Set(made.map((c) => c.knots.join())).size).toBe(1);
    for (const [i, c] of made.entries()) for (const { p } of samples(c, 8)) expect(dist(p, curvePoint(list[i] as NurbsCurve, closestParam(list[i] as NurbsCurve, p)))).toBeLessThan(1e-9);
  });
  it('follows arcs closely in a patch of four edges', () => {
    const edges = [arc([5, 0, 0], [-1, 0, 0], [0, 0, 1], 5, 0, Math.PI), line([10, 0, 0], [10, 8, 0]), arc([5, 8, 0], [1, 0, 0], [0, 0, 1], 5, 0, Math.PI), line([0, 8, 0], [0, 0, 0])];
    const s = edgeSurface(edges);
    for (const e of edges) expect(strays(s, e)).toBeLessThan(0.02);
    expect(surfaceArea(s).area).toBeCloseTo(Math.PI * 5 * 8, 0);
  });
});

describe('sweeping between two rails', () => {
  const [a, b] = [line([0, 0, 0], [0, 20, 0]), line([10, 0, 0], [14, 20, 0])];
  const bow = (y: number, x: number, h: number): NurbsCurve =>
    interpolate(
      [
        [0, y, 0],
        [x / 2, y, h],
        [x, y, 0],
      ],
      2,
    );
  it('meets every section, and both rails all along', () => {
    const sections = [bow(0, 10, 2), bow(10, 12, 6), bow(20, 14, 1)];
    const s = sweepBetween(a, b, sections);
    for (const c of [...sections, a, b]) expect(strays(s, c)).toBeLessThan(0.02);
    // Rails and sections drawn the other way round make the same surface.
    const back = sweepBetween(
      a,
      line([14, 20, 0], [10, 0, 0]),
      sections.map((c, i) => (i === 1 ? { ...c, points: [...c.points].reverse(), weights: [...c.weights].reverse() } : c)),
    );
    expect(surfaceArea(back).area).toBeCloseTo(surfaceArea(s).area, 3);
  });
  it('stretches the height with the width, or keeps it', () => {
    const top = (s: ReturnType<typeof sweepBetween>) =>
      Math.max(
        ...samples({ ...bow(20, 14, 0) }, 8).map(({ p }) => {
          const q = surfacePoint(s, ...surfaceClosest(s, [p[0], 20, 5]));
          return q[2];
        }),
      );
    expect(top(sweepBetween(a, b, [bow(0, 10, 2)]))).toBeCloseTo(2.8, 1);
    expect(top(sweepBetween(a, b, [bow(0, 10, 2)], true))).toBeCloseTo(2, 1);
  });
  it('closes between two rings', () => {
    const s = sweepBetween(circle([0, 0, 0], [0, 0, 1], 5), circle([0, 0, 3], [0, 0, 1], 8), [
      polyline([
        [5, 0, 0],
        [7, 0, 1],
        [8, 0, 3],
      ]),
    ]);
    const [v0, v1] = surfaceDomainV(s);
    expect(dist(surfacePoint(s, 0.3, v0), surfacePoint(s, 0.3, v1))).toBeLessThan(1e-9);
    expect(isClosedCurve(circle([0, 0, 0], [0, 0, 1], 5))).toBe(true);
  });
});
