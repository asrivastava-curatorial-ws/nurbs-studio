/** Curves through points: their spacing, the directions at their ends, and closing smoothly. */
import { describe, expect, it } from 'vitest';
import { closestParam, curveDerivs, curveDomain, curvePoint, dist, type Vec3 } from '../../src/lib/nurbs/core';
import { isPeriodic } from '../../src/lib/nurbs/extra';
import { curveVia, directionAt } from '../../src/lib/nurbs/through';

const PTS: Vec3[] = [
  [0, 0, 0],
  [4, 3, 0],
  [9, -1, 2],
  [12, 4, 0],
  [15, 0, 1],
];
const passes = (c: ReturnType<typeof curveVia>, pts: readonly Vec3[]) => {
  for (const p of pts) expect(dist(curvePoint(c, closestParam(c, p)), p)).toBeLessThan(1e-7);
};

describe('curves through points', () => {
  it('leave and arrive the way they are told', () => {
    const c = curveVia(PTS, { start: [0, 5, 0], end: [0, 0, -2] });
    passes(c, PTS);
    const [a, b] = curveDomain(c);
    expect(directionAt(c, a)[1]).toBeCloseTo(1, 9);
    expect(directionAt(c, b)[2]).toBeCloseTo(-1, 9);
    const one = curveVia(PTS, { start: [1, 0, 0] });
    passes(one, PTS);
    expect(directionAt(one, 0)[0]).toBeCloseTo(1, 9);
    const two = curveVia(PTS.slice(0, 2), { start: [0, 1, 0], end: [1, 0, 0] });
    passes(two, PTS.slice(0, 2));
    expect(directionAt(two, 1)[0]).toBeCloseTo(1, 9);
  });
  it('close with no kink, not even in how they bend', () => {
    for (const spacing of ['Chord', 'Uniform', 'SqrtChord'] as const) {
      const c = curveVia(PTS, { closed: true, spacing });
      passes(c, PTS);
      expect(isPeriodic(c)).toBe(true);
      const [a, b] = curveDomain(c);
      const [p, q] = [curveDerivs(c, a, 2), curveDerivs(c, b, 2)] as [Vec3[], Vec3[]];
      for (const k of [0, 1, 2]) expect(dist(p[k] as Vec3, q[k] as Vec3)).toBeLessThan(1e-6 * (1 + dist(p[k] as Vec3, [0, 0, 0])));
    }
  });
  it('take other degrees and spacings', () => {
    expect(curveVia(PTS, { degree: 4 }).degree).toBe(4);
    passes(curveVia(PTS, { degree: 2, spacing: 'Uniform' }), PTS);
    expect(() => curveVia(PTS.slice(0, 2), { closed: true })).toThrow(/three points/);
  });
});
