import { describe, expect, it } from 'vitest';
import { bent, cageMap, makeCage } from '../../src/lib/nurbs/cage';
import type { Vec3 } from '../../src/lib/nurbs/core';

const near = (a: readonly number[], b: readonly number[], digits = 9) => expect(a.map((v) => Number(v.toFixed(digits)) + 0)).toEqual(b.map((v) => Number(v.toFixed(digits)) + 0));
/** A cage over the box from 0,0,0 to 10,4,2. */
const cage = (counts: [number, number, number] = [4, 3, 2]) =>
  makeCage(
    [0, 0, 0],
    [
      [10, 0, 0],
      [0, 4, 0],
      [0, 0, 2],
    ],
    counts,
  );

describe('cages', () => {
  it('makes a box of control points, x fastest, then y, then z', () => {
    const c = cage();
    expect(c.points).toHaveLength(24);
    near(c.points[0] as Vec3, [0, 0, 0]);
    near(c.points[3] as Vec3, [10, 0, 0]);
    near(c.points[4] as Vec3, [0, 2, 0]);
    near(c.points[23] as Vec3, [10, 4, 2]);
    // Fewer than two points along a way is not a cage: two are made.
    expect(
      makeCage(
        [0, 0, 0],
        [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        [1, 2, 2],
      ).counts,
    ).toEqual([2, 2, 2]);
  });

  it('moves nothing while its control points are where they started, inside the box or outside it', () => {
    const f = cageMap(cage());
    for (const p of [
      [0, 0, 0],
      [10, 4, 2],
      [3.3, 1.7, 0.4],
      [5, 2, 1],
      [-3, 9, 5],
      [40, -2, 0.5],
    ] as Vec3[])
      near(f(p), p);
  });

  it('carries everything along when all its control points move together', () => {
    const c = cage();
    const f = cageMap({ ...c, points: c.points.map((p) => [p[0] + 1, p[1] - 2, p[2] + 3] as Vec3) });
    near(f([3.3, 1.7, 0.4]), [4.3, -0.3, 3.4]);
    near(f([-3, 9, 5]), [-2, 7, 8]);
  });

  it('bends what is inside by its control points, as a Bézier curve follows its own', () => {
    // Three points along x: lifting the middle one by 4 lifts the middle of the box by half of that (the weight of the middle point of three is a half there).
    const c = makeCage(
      [0, 0, 0],
      [
        [10, 0, 0],
        [0, 4, 0],
        [0, 0, 2],
      ],
      [3, 2, 2],
    );
    const lifted = { ...c, points: c.points.map((p, i) => (i % 3 === 1 ? ([p[0], p[1], p[2] + 4] as Vec3) : p)) };
    const f = cageMap(lifted);
    near(f([5, 2, 1]), [5, 2, 3]);
    // At the ends nothing moves, and a quarter of the way along the lift is 4 · 2 · ¼ · ¾.
    near(f([0, 2, 1]), [0, 2, 1]);
    near(f([10, 1, 0]), [10, 1, 0]);
    near(f([2.5, 2, 1]), [2.5, 2, 1 + 4 * 2 * 0.25 * 0.75]);
    // Beyond the end of the box a point moves as the end does: not at all.
    near(f([14, 2, 1]), [14, 2, 1]);
  });

  it('measures by the box’s own edges when they are not square to one another', () => {
    const skew = makeCage(
      [1, 1, 0],
      [
        [4, 0, 0],
        [2, 4, 0],
        [0, 0, 3],
      ],
      [2, 2, 2],
    );
    const f = cageMap(skew);
    near(f([4, 3, 1]), [4, 3, 1]);
    // Stretched to twice its height: a point a third of the way up goes twice as high.
    near(cageMap({ ...skew, points: skew.points.map((p) => [p[0], p[1], p[2] * 2] as Vec3) })([4, 3, 1]), [4, 3, 2]);
    expect(() =>
      cageMap({
        ...skew,
        axes: [
          [1, 0, 0],
          [2, 0, 0],
          [0, 0, 1],
        ],
      }),
    ).toThrow(/flat/);
  });

  it('bends each kind of shape by its points', () => {
    const up = (p: Vec3): Vec3 => [p[0], p[1], p[2] + p[0]];
    expect(bent({ point: [2, 0, 0] }, up)).toEqual({ point: [2, 0, 2] });
    expect(bent({ mesh: { positions: [1, 0, 0, 2, 0, 0, 0, 1, 0], indices: [0, 1, 2] } }, up).mesh?.positions).toEqual([1, 0, 1, 2, 0, 2, 0, 1, 0]);
    expect(bent({ cloud: { points: [3, 0, 0] } }, up).cloud?.points).toEqual([3, 0, 3]);
    const curve = {
      degree: 1,
      knots: [0, 0, 1, 1],
      points: [
        [0, 0, 0],
        [4, 0, 0],
      ] as Vec3[],
      weights: [1, 1],
    };
    expect(bent({ curve }, up).curve?.points).toEqual([
      [0, 0, 0],
      [4, 0, 4],
    ]);
    const surface = {
      degreeU: 1,
      degreeV: 1,
      knotsU: [0, 0, 1, 1],
      knotsV: [0, 0, 1, 1],
      points: [
        [
          [0, 0, 0],
          [0, 1, 0],
        ],
        [
          [2, 0, 0],
          [2, 1, 0],
        ],
      ] as Vec3[][],
      weights: [
        [1, 1],
        [1, 1],
      ],
    };
    expect(bent({ surface }, up).surface?.points[1]).toEqual([
      [2, 0, 2],
      [2, 1, 2],
    ]);
    // The faces of a polysurface: each surface, and the curves that trim it, go the same way.
    const faces = bent({ skins: [{ surface, outer: [{ ...curve, points: [curve.points[0] as Vec3, [2, 0, 0]] }], holes: [], area: 2 }] }, up).skins;
    expect(faces).toHaveLength(1);
    expect(faces?.[0]?.outer?.[0]?.points.at(-1)).toEqual([2, 0, 2]);
  });
});
