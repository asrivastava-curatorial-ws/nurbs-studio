import { describe, expect, it } from 'vitest';
import { circle, dist, line, type Vec3 } from '../../src/lib/nurbs/core';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import { circleTouching, sphereThrough } from '../../src/lib/nurbs/tangents';

describe('circles that touch curves', () => {
  it('finds the circle inside a triangle', () => {
    const sides = [line([0, 0, 0], [4, 0, 0]), line([4, 0, 0], [0, 3, 0]), line([0, 3, 0], [0, 0, 0])];
    const c = circleTouching(sides, [[1.2, 0, 0] as Vec3, [1.8, 1.6, 0], [0, 1.1, 0]], WORLD_XY);
    expect(c?.radius).toBeCloseTo(1, 9);
    expect(c?.centre[0]).toBeCloseTo(1, 9);
    expect(c?.centre[1]).toBeCloseTo(1, 9);
  });
  it('touches two circles with a radius, on the side they were picked on', () => {
    const two = [circle([0, 0, 0], [0, 0, 1], 2), circle([10, 0, 0], [0, 0, 1], 2)];
    const c = circleTouching(two, [[1.4, 1.4, 0] as Vec3, [8.6, 1.4, 0]], WORLD_XY, { radius: 5 });
    // Centres 7 from both: sqrt(49 - 25) up.
    expect(c?.centre[0]).toBeCloseTo(5, 8);
    expect(c?.centre[1]).toBeCloseTo(Math.sqrt(24), 8);
    const low = circleTouching(two, [[1.4, -1.4, 0] as Vec3, [8.6, -1.4, 0]], WORLD_XY, { radius: 5 });
    expect(low?.centre[1]).toBeCloseTo(-Math.sqrt(24), 8);
  });
  it('touches the first exactly where it was picked', () => {
    const c = circleTouching([line([0, 0, 0], [10, 0, 0]), line([0, 6, 0], [10, 6, 0])], [[4, 0, 0] as Vec3, [4, 6, 0]], WORLD_XY, { hold: true });
    expect(c?.radius).toBeCloseTo(3, 9);
    expect(dist(c?.centre as Vec3, [4, 3, 0])).toBeLessThan(1e-8);
  });
  it('says no when nothing touches', () => {
    expect(circleTouching([line([0, 0, 0], [10, 0, 0]), line([0, 6, 0], [10, 6, 0])], [[4, 0, 0] as Vec3, [4, 6, 0]], WORLD_XY, { radius: 1 })).toBeNull();
  });
  it('puts a sphere through four points, and nearest many', () => {
    const s = sphereThrough([
      [3, 2, 1],
      [-1, 2, 1],
      [1, 4, 1],
      [1, 2, 3],
    ]);
    expect(s?.radius).toBeCloseTo(2, 9);
    expect(dist(s?.centre as Vec3, [1, 2, 1])).toBeLessThan(1e-9);
    expect(
      sphereThrough([
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0],
        [0, 1, 0],
      ]),
    ).toBeNull();
  });
});
