/** Cubic curves through points with given ends. */
import { describe, expect, it } from 'vitest';
import { closestParam, curveDerivs, curveDomain, curvePoint, curveTangent, dist, type Vec3 } from '../../src/lib/nurbs/core';
import { splineThrough } from '../../src/lib/nurbs/splines';

const P: Vec3[] = [
  [0, 0, 0],
  [3, 4, 0],
  [8, 4, 1],
  [10, 0, 0],
  [12, -3, 2],
];
describe('cubics through points', () => {
  for (const style of ['uniform', 'chord', 'root'] as const)
    it(`goes through every point, set out and arriving as asked (${style})`, () => {
      const c = splineThrough(P, { start: [0, 0, 5], end: [1, 0, 0], style });
      for (const q of P) expect(dist(q, curvePoint(c, closestParam(c, q)))).toBeLessThan(1e-9);
      const [a, b] = curveDomain(c);
      expect(curveTangent(c, a)[2]).toBeCloseTo(1, 9);
      expect(curveTangent(c, b)[0]).toBeCloseTo(1, 9);
      // Bending runs on smoothly over each point.
      for (const u of c.knots.slice(4, -4)) expect(dist(curveDerivs(c, u - 1e-7, 2)[2] as Vec3, curveDerivs(c, u + 1e-7, 2)[2] as Vec3)).toBeLessThan(1e-4);
    });
  it('leaves an end straight where no way is given', () => {
    const c = splineThrough(P);
    const [a, b] = curveDomain(c);
    for (const u of [a, b]) expect(Math.hypot(...(curveDerivs(c, u, 2)[2] as Vec3))).toBeLessThan(1e-9);
    const two = splineThrough([
      [0, 0, 0],
      [6, 0, 0],
    ]);
    expect(curvePoint(two, 3)).toEqual([3, 0, 0]);
    const bent = splineThrough(
      [
        [0, 0, 0],
        [6, 0, 0],
      ],
      { start: [0, 1, 0] },
    );
    expect(curveTangent(bent, 0)[1]).toBeCloseTo(1, 9);
    expect(Math.hypot(...(curveDerivs(bent, 6, 2)[2] as Vec3))).toBeLessThan(1e-9);
  });
});
