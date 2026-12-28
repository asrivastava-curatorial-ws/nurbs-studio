/** Snaps that depend on where things meet and on the point before: Int, Perp and Tan. */
import { describe, expect, it } from 'vitest';
import { curvePolyline, interpolate, type NurbsCurve, polyline, circle as ring, type Vec3 } from '../../src/lib/nurbs/core';
import { crossingNear, meetNear, type NearPiece, perpendicularFeet, tangentPoints } from '../../src/lib/nurbs/near-snaps';

const circle = (x: number, r: number): NurbsCurve => ring([x, 0, 0], [0, 0, 1], r);
const pieces = (curves: readonly NurbsCurve[]): NearPiece[] =>
  curves.flatMap((c, line) => {
    const pts = curvePolyline(c);
    return pts.slice(1).map((b, k) => ({ line, index: k, a: pts[k] as Vec3, b, ...(c.degree > 1 ? { curve: c, t: [k / (pts.length - 1), (k + 1) / (pts.length - 1)] as const } : {}) }));
  });

describe('snaps to where things meet', () => {
  it('finds the crossing of two circles to the last digits, the one nearest the pointer', () => {
    const met = crossingNear(pieces([circle(0, 5), circle(6, 5)]), (p) => [p[0] * 10, -p[1] * 10], 32, -38, 12, 0.1);
    expect(met?.at[0]).toBeCloseTo(3, 9);
    expect(met?.at[1]).toBeCloseTo(4, 9);
  });
  it('takes no crossing that is only seen: curves that pass one over the other', () => {
    const over = polyline([
      [-5, 0, 3],
      [5, 0, 3],
    ]);
    const under = polyline([
      [0, -5, 0],
      [0, 5, 0],
    ]);
    expect(crossingNear(pieces([over, under]), (p) => [p[0] * 10, -p[1] * 10], 0, 0, 12, 0.1)).toBeNull();
    expect(meetNear(circle(0, 1), 0.1, circle(0, 3), 0.1).gap).toBeCloseTo(2, 6);
  });
  it('drops perpendiculars and draws tangents from a point', () => {
    const feet = perpendicularFeet(circle(0, 5), [13, 0, 0]);
    expect(feet.some((p) => Math.abs(p[0] - 5) < 1e-9)).toBe(true);
    expect(feet.some((p) => Math.abs(p[0] + 5) < 1e-9)).toBe(true);
    // From 13 away a tangent to a circle of 5 is 12 long.
    const touch = tangentPoints(circle(0, 5), [13, 0, 0], [0, 0, 1]);
    expect(touch).toHaveLength(2);
    for (const p of touch) expect(Math.hypot(p[0] - 13, p[1])).toBeCloseTo(12, 9);
    const wave = interpolate([
      [0, 0, 0],
      [3, 2, 0],
      [6, 0, 0],
      [9, 2, 0],
    ] as Vec3[]);
    for (const p of perpendicularFeet(wave, [4, 9, 0])) expect(Number.isFinite(p[0])).toBe(true);
  });
});
