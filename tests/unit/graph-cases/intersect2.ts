/** Cases for graph-intersect2.ts: lines, sections, sight, clashes, curves split and trimmed, volumes and slits. */
import { expect } from 'vitest';
import { arc, circle, curveDomain, curveLength, curvePoint, dist, extrude, type NurbsCurve, planeSurface, polyline, type Vec3 } from '../../../src/lib/nurbs/core';
import type { Value } from '../../../src/lib/nurbs/graph';
import { boxMesh, isClosedMesh, meshArea, meshVolume, type TriMesh, weld } from '../../../src/lib/nurbs/mesh';
import { curveArea, WORLD_XY } from '../../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { bad, C, crvOf, type GCase, g, gm, L, list, lists, n, near, P, p, S, V, vec, XY } from './kit';

const poly = (...pts: Vec3[]): NurbsCurve => polyline(pts);
const SHEET = planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]);
/** A quarter of a cylinder of radius 10 along y. */
const BEND = extrude(arc([0, 0, 0], [1, 0, 0], [0, 0, 1], 10, 0, Math.PI / 2), [0, 20, 0]);
const BOX = (x: number, y: number, z: number, o: Vec3 = [0, 0, 0]): Value => ({ t: 'box', plane: { ...XY, o }, x: { a: 0, b: x }, y: { a: 0, b: y }, z: { a: 0, b: z } });
const brepBox = async (min: Vec3, max: Vec3): Promise<Value> => ({ t: 'brep', b: await occt<OcShape>('box', { min, max }) });
const ball = async (center: Vec3, radius: number): Promise<Value> => ({ t: 'brep', b: await occt<OcShape>('sphere', { center, radius }) });
const MESH = (o: Vec3, x: number, y: number, z: number): Value => ({ t: 'mesh', m: boxMesh({ ...WORLD_XY, o }, x, y, z) });
const shape = (v: unknown): OcShape => {
  expect((v as { t?: string }).t).toBe('brep');
  return (v as { b: OcShape }).b;
};
const PLANE = (o: Vec3, x: Vec3, y: Vec3, z: Vec3): Value => ({ t: 'plane', o, x, y, z });
const long = (v: unknown): number => list(v).reduce<number>((s, c) => s + curveLength(crvOf(c)), 0);
const middle = (c: NurbsCurve): Vec3 => curvePoint(c, (curveDomain(c)[0] + curveDomain(c)[1]) / 2);
/** Points of a circle of radius 5 at three heights, as a scan would have them. */
const SCAN: Value = { t: 'cloud', p: [0, 1, 2].flatMap((z) => Array.from({ length: 60 }, (_, i) => [5 * Math.cos((2 * Math.PI * i) / 60), 5 * Math.sin((2 * Math.PI * i) / 60), z]).flat()) };

export const INTERSECT2_CASES: readonly GCase[] = [
  // The line is short and stands outside the box: it is carried on.
  gm(
    'i.bl',
    async () => [await brepBox([0, 0, 0], [10, 10, 10]), L([-3, 5, 5], [-2, 5, 5])],
    (o) => {
      near(
        list(o[1])
          .map((v) => p(v)[0])
          .sort((a, b) => a - b),
        [0, 10],
        9,
      );
    },
  ),
  g('i.cl', [C(circle([0, 0, 0], [0, 0, 1], 5)), L([0, 3, 0], [1, 3, 0]), false], (o) => {
    expect(o[2]).toBe(2);
    expect(
      list(o[0])
        .map((v) => Number(p(v)[0].toFixed(6)))
        .sort((a, b) => a - b),
    ).toEqual([-4, 4]);
  }),
  g('i.cl', [C(circle([0, 0, 0], [0, 0, 1], 5)), L([0, 3, 0], [1, 3, 0]), true], (o) => expect(o[2]).toBe(1)),
  // A line that passes over the circle does not meet it.
  g('i.cl', [C(circle([0, 0, 0], [0, 0, 1], 5)), L([0, 3, 1], [1, 3, 1]), false], (o) => expect(o[2]).toBe(0)),
  g('i.sl', [S(SHEET), L([2, 5, 9], [2, 5, 8]), false], (o) => {
    near(p(list(o[1])[0]), [2, 5, 0], 9);
    near(p(list(o[2])[0]), [0.2, 0.5, 0], 9);
    near(vec(list(o[3])[0]), [0, 0, 1], 9);
  }),
  gm(
    'i.contourex',
    async () => [await brepBox([0, 0, 0], [10, 10, 10]), XY, [2, 5], undefined],
    (o) => {
      expect(lists(o[0]).map((l) => l.length)).toEqual([1, 1]);
      expect(long(lists(o[0])[1])).toBeCloseTo(40, 6);
    },
  ),
  // Meshes too, and distances that add up: 2, then 3 more.
  g('i.contourex', [MESH([0, 0, 0], 10, 10, 4), XY, undefined, [2, 3]], (o) => expect(lists(o[0]).map((l) => l.length)).toEqual([1, 0])),
  bad('i.contourex', [MESH([0, 0, 0], 10, 10, 4), XY, undefined, undefined], /Give the heights/),
  g(
    'i.planeregion',
    [
      XY,
      [
        PLANE([3, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0]),
        PLANE([-2, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0]),
        PLANE([0, 4, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]),
        PLANE([0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]),
      ],
    ],
    (o) => expect(curveArea(crvOf(o[0]))?.area).toBeCloseTo(25, 6),
  ),
  bad('i.planeregion', [XY, [PLANE([3, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0])]], /do not shut in a region/),
  // The section at height 1 is the ring there, closed, and not those above and below.
  g('i.cloudsection', [SCAN, { ...XY, o: [0, 0, 1] }, 0.2, 0], (o) => {
    expect(list(o[0])).toHaveLength(1);
    const c = crvOf(list(o[0])[0]);
    expect(c.points).toHaveLength(61);
    expect(curveLength(c)).toBeCloseTo(60 * 10 * Math.sin(Math.PI / 60), 6);
  }),
  g('i.cloudcontour', [SCAN, P(0, 0, 0), V(0, 0, 1), 1, 0.2, 0], (o) => expect(lists(o[0]).map((l) => l.length)).toEqual([1, 1, 1])),
  // Seen from the middle: a wall at x = 3 stops the ray along x, the others go on to the radius.
  g('i.isovist', [XY, 4, 10, [C(poly([3, -1, 0], [3, 1, 0]))]], (o) => {
    near(o[1] as number[], [3, 10, 10, 10], 9);
    expect(o[2]).toEqual([0, -1, -1, -1]);
    near(p(list(o[0])[0]), [3, 0, 0], 9);
  }),
  // A solid is cut by the plane first: a ball 4 wide with its middle 8 away is met at 6.
  gm(
    'i.isovist',
    async () => [XY, 4, 100, [await ball([8, 0, 0], 2), MESH([-1, 5, -1], 2, 2, 2)]],
    (o) => {
      near(o[1] as number[], [6, 5, 100, 100], 6);
      expect(o[2]).toEqual([0, 1, -1, -1]);
    },
  ),
  gm(
    'i.isovistray',
    async () => [L([0, 0, 0], [0, 0, 1]), 50, [await brepBox([-1, -1, 7], [1, 1, 9]), MESH([-1, -1, 4], 2, 2, 1)]],
    (o) => {
      expect(o[1]).toBeCloseTo(4, 9);
      expect(o[2]).toBe(1);
      near(p(o[0]), [0, 0, 4], 9);
    },
  ),
  g('i.isovistray', [L([0, 0, 0], [0, 0, 1]), 50, [C(poly([-1, 0, -3], [1, 0, -3]))]], (o) => expect(o[2]).toBe(-1)),

  g('i.sc', [S(BEND), C(poly([0, 5, 0], [12, 5, 12]))], (o) => {
    const at = 10 * Math.SQRT1_2;
    near(p(list(o[1])[0]), [at, 5, at], 6);
    near(p(list(o[2])[0]), [0.5, 0.25, 0], 6);
    expect(Math.abs(vec(list(o[3])[0])[1])).toBeLessThan(1e-9);
    near(curvePoint(poly([0, 5, 0], [12, 5, 12]), n(list(o[4])[0])), [at, 5, at], 6);
    near(vec(list(o[5])[0]), [Math.SQRT1_2, 0, Math.SQRT1_2], 9);
  }),
  // A line right across and a ring: the ring's inside, the two halves with the ring cut out of them.
  g('i.srfsplit', [S(SHEET), [C(poly([0, 5, 0], [10, 5, 0]))]], (o) => expect(list(o[0]).map((v) => Number(shape(v).area.toFixed(6)))).toEqual([50, 50])),
  g('i.srfsplit', [S(SHEET), [C(circle([5, 5, 0], [0, 0, 1], 2))]], (o) => {
    const areas = list(o[0])
      .map((v) => shape(v).area)
      .sort((a, b) => a - b);
    near(areas, [4 * Math.PI, 100 - 4 * Math.PI], 5);
  }),
  // On a curved surface the cut follows it.
  g('i.srfsplit', [S(BEND), [C(arc([0, 10, 0], [1, 0, 0], [0, 0, 1], 10, 0, Math.PI / 2))]], (o) =>
    near(
      list(o[0]).map((v) => shape(v).area),
      [50 * Math.PI, 50 * Math.PI],
      3,
    ),
  ),
  bad('i.srfsplit', [S(SHEET), [C(poly([0, 5, 3], [10, 5, 3]))]], /must lie on the surface/),
  bad('i.srfsplit', [S(SHEET), [C(poly([2, 5, 0], [6, 5, 0]))]], /do not divide/),
  g('i.mc', [MESH([0, 0, 0], 4, 4, 4), C(poly([-1, 1, 2], [6, 1, 2]))], (o) => {
    near(
      list(o[0]).map((v) => p(v)[0]),
      [0, 4],
      9,
    );
    expect(list(o[1])).toHaveLength(2);
  }),
  // A bent curve: a circle of radius 3 round the corner of the box goes in and out once.
  g('i.mc', [MESH([0, 0, -2], 4, 4, 4), C(circle([0, 0, 0], [0, 0, 1], 3))], (o) => {
    expect(list(o[0])).toHaveLength(2);
    for (const v of list(o[0])) expect(Math.hypot(p(v)[0], p(v)[1])).toBeCloseTo(3, 9);
  }),
  // Two balls a gap of 1 apart, and a box that cuts into the first.
  gm(
    'i.clash',
    async () => [[await ball([0, 0, 0], 2)], [await ball([5, 0, 0], 2), await brepBox([0, 0, 1], [3, 3, 3]), await ball([50, 0, 0], 2)], 1.5, 100],
    (o) => {
      expect(o[2]).toEqual([0, 0]);
      expect(o[3]).toEqual([0, 1]);
      near(p(list(o[0])[0]), [2.5, 0, 0], 6);
      expect(n(list(o[1])[0])).toBeCloseTo(0.5, 6);
      expect(n(list(o[1])[1])).toBe(0);
    },
  ),
  g('i.clash', [[MESH([0, 0, 0], 1, 1, 1)], [MESH([3, 0, 0], 1, 1, 1), MESH([1.5, 0, 0], 1, 1, 1)], 1, 1], (o) => {
    expect(o[3]).toEqual([1]);
    expect(n(list(o[1])[0])).toBeCloseTo(0.25, 9);
  }),
  // Meeting, touching, wholly inside, and clear.
  gm(
    'i.collide1',
    async () => [await brepBox([0, 0, 0], [2, 2, 2]), [await brepBox([5, 0, 0], [6, 1, 1]), MESH([1, 1, 1], 4, 4, 4)]],
    (o) => expect(o).toEqual([true, 1]),
  ),
  gm(
    'i.collide1',
    async () => [await brepBox([0, 0, 0], [2, 2, 2]), [await brepBox([2, 0, 0], [6, 1, 1])]],
    (o) => expect(o).toEqual([true, 0]),
  ),
  gm(
    'i.collide1',
    async () => [await ball([0, 0, 0], 5), [await ball([0, 0, 0], 1)]],
    (o) => expect(o).toEqual([true, 0]),
  ),
  g('i.collide1', [MESH([0, 0, 0], 9, 9, 9), [MESH([4, 4, 4], 1, 1, 1)]], (o) => expect(o).toEqual([true, 0])),
  g('i.collide1', [MESH([0, 0, 0], 1, 1, 1), [C(poly([5, 5, 5], [6, 6, 6]))]], (o) => expect(o).toEqual([false, -1])),
  g('i.collide', [[MESH([0, 0, 0], 2, 2, 2), MESH([10, 0, 0], 2, 2, 2), MESH([1, 1, 1], 2, 2, 2)]], (o) => {
    expect(o[0]).toEqual([true, false, true]);
    expect(o[1]).toEqual([2, -1, 0]);
  }),

  gm(
    'i.splitbrep1',
    async () => [C(poly([-5, 5, 5], [20, 5, 5])), await brepBox([0, 0, 0], [10, 10, 10])],
    (o) => {
      near(
        list(o[0]).map((c) => curveLength(crvOf(c))),
        [5, 10, 10],
        6,
      );
      expect(list(o[1])).toHaveLength(2);
    },
  ),
  // A ring that starts inside the box comes apart into two pieces, not three.
  gm(
    'i.splitbrep1',
    async () => [C(circle([0, 0, 0], [0, 0, 1], 5)), await brepBox([0, -9, -9], [9, 9, 9])],
    (o) => {
      near(
        list(o[0]).map((c) => curveLength(crvOf(c))),
        [5 * Math.PI, 5 * Math.PI],
        5,
      );
    },
  ),
  gm(
    'i.splitbreps',
    async () => [C(poly([-5, 1, 1], [20, 1, 1])), [await brepBox([0, 0, 0], [2, 2, 2]), await brepBox([10, 0, 0], [12, 2, 2])]],
    (o) => expect(list(o[0])).toHaveLength(5),
  ),
  gm(
    'i.trimbrep1',
    async () => [C(poly([-5, 5, 5], [20, 5, 5])), await brepBox([0, 0, 0], [10, 10, 10])],
    (o) => {
      expect(long(o[0])).toBeCloseTo(10, 6);
      expect(long(o[1])).toBeCloseTo(15, 6);
    },
  ),
  gm(
    'i.trimbrep1',
    async () => [C(poly([-5, 5, 5], [20, 5, 5])), { t: 'srf', s: SHEET }],
    () => undefined,
    { fails: /a solid|closed solid/i },
  ),
  gm(
    'i.trimbreps',
    async () => [C(poly([-5, 1, 1], [20, 1, 1])), [await brepBox([0, 0, 0], [2, 2, 2]), await brepBox([1, 0, 0], [12, 2, 2])]],
    (o) => {
      expect(long(o[0])).toBeCloseTo(12, 6);
      expect(long(o[1])).toBeCloseTo(13, 6);
    },
  ),
  // The line passes 7 above the region: seen square to it, the part over the circle is inside.
  g('i.trimregion1', [C(poly([-9, 0, 7], [9, 0, 7])), C(circle([0, 0, 0], [0, 0, 1], 5)), undefined], (o) => {
    expect(long(o[0])).toBeCloseTo(10, 6);
    expect(list(o[1])).toHaveLength(2);
    expect(middle(crvOf(list(o[0])[0]))[2]).toBeCloseTo(7, 9);
  }),
  g('i.trimregion1', [C(circle([0, 0, 0], [0, 0, 1], 1)), C(circle([0, 0, 0], [0, 0, 1], 5)), XY], (o) => expect([list(o[0]).length, list(o[1]).length]).toEqual([1, 0])),
  bad('i.trimregion1', [C(poly([-9, 0, 7], [9, 0, 7])), C(poly([0, 0, 0], [1, 1, 0])), undefined], /bounded by a closed curve/),
  g('i.trimregions', [C(poly([-9, 0, 0], [9, 0, 0])), [C(circle([-3, 0, 0], [0, 0, 1], 2)), C(circle([3, 0, 0], [0, 0, 1], 2))], undefined], (o) => {
    expect(long(o[0])).toBeCloseTo(8, 6);
    expect(long(o[1])).toBeCloseTo(10, 6);
  }),

  // Six sheets that stick out beyond one another shut in a cube of 10.
  g(
    'i.volume',
    [
      [
        ...[0, 10].map((z) => S(planeSurface([-2, -2, z], [12, -2, z], [12, 12, z], [-2, 12, z]))),
        ...[0, 10].map((y) => S(planeSurface([-2, y, -2], [12, y, -2], [12, y, 12], [-2, y, 12]))),
        ...[0, 10].map((x) => S(planeSurface([x, -2, -2], [x, 12, -2], [x, 12, 12], [x, -2, 12]))),
      ],
    ],
    (o) => {
      expect(shape(o[0]).solid).toBe(true);
      expect(shape(o[0]).volume).toBeCloseTo(1000, 6);
    },
  ),
  bad('i.volume', [[S(SHEET)]], /do not shut in any space/),
  gm(
    'i.splitmany',
    async () => [await brepBox([0, 0, 0], [10, 10, 10]), [S(planeSurface([-1, -1, 4], [11, -1, 4], [11, 11, 4], [-1, 11, 4])), S(planeSurface([-1, -1, 7], [11, -1, 7], [11, 11, 7], [-1, 11, 7]))]],
    (o) => expect(list(o[0])).toHaveLength(3),
  ),
  // A box with a bar through it: the two square holes are left open, and nothing closes them.
  gm(
    'i.trimsolid',
    async () => [await brepBox([0, 0, 0], [10, 10, 10]), [await brepBox([4, 4, -5], [6, 6, 15])]],
    (o) => {
      expect(list(o[0])).toHaveLength(1);
      expect(shape(list(o[0])[0]).solid).toBe(false);
      expect(shape(list(o[0])[0]).area).toBeCloseTo(600 - 8, 6);
    },
  ),
  gm(
    'i.trimsolid',
    async () => [S(SHEET), [await ball([5, 5, 0], 2)]],
    (o) => expect(shape(list(o[0])[0]).area).toBeCloseTo(100 - 4 * Math.PI, 5),
  ),
  gm(
    'i.trimsolid',
    async () => [S(SHEET), [await ball([5, 5, 0], 50)]],
    () => undefined,
    { fails: /take all of the shape away/ },
  ),
  g('i.meshsplit', [MESH([0, 0, 0], 4, 4, 4), [{ t: 'mesh', m: { positions: [-1, -1, 1, 9, -1, 1, 9, 9, 1, -1, 9, 1], indices: [0, 1, 2, 0, 2, 3] } }]], (o) => {
    const areas = list(o[0])
      .map((v) => meshArea((v as { m: TriMesh }).m))
      .sort((a, b) => a - b);
    near(areas, [32, 64], 6);
  }),
  // Two upright plates of 1 by 20 by 10 that cross: half the common 1 by 1 by 10 is taken from each.
  g('i.boxslits', [[BOX(20, 1, 10, [-10, 0, 0]), BOX(1, 20, 10, [0, -10, 0]), BOX(1, 1, 1, [50, 0, 0])], 0], (o) => {
    const b = list(o[0]).map(shape);
    near(
      b.map((x) => x.volume),
      [195, 195, 1],
      6,
    );
    expect(b.every((x) => x.solid)).toBe(true);
    expect(lists(o[1])).toEqual([[1], [0], []]);
  }),
  // Slotted together they no longer clash: what is cut away from both is all they had in common.
  g('i.boxslits', [[BOX(20, 1, 10, [-10, 0, 0]), BOX(1, 20, 10, [0, -10, 0])], 0.2], async (o) => {
    const [a, b] = list(o[0]).map(shape) as [OcShape, OcShape];
    // A slit 1.2 wide and 5.1 deep in a plate 1 thick.
    near([a.volume, b.volume], [200 - 1.2 * 5.1, 200 - 1.2 * 5.1], 6);
    expect((await occt<{ distance: number }>('distance', { a: { brep: a.brep }, b: { brep: b.brep } })).distance).toBeCloseTo(0.1, 6);
  }),
  g(
    'i.regionslits',
    [[C(poly([-10, 0, 0], [10, 0, 0], [10, 0, 10], [-10, 0, 10], [-10, 0, 0])), C(poly([0, -10, 0], [0, 10, 0], [0, 10, 10], [0, -10, 10], [0, -10, 0])), C(circle([90, 0, 0], [0, 0, 1], 1))], 1, 0],
    (o) => {
      near(
        list(o[0]).map((c) => curveArea(crvOf(c))?.area ?? 0),
        [195, 195, Math.PI],
        6,
      );
      expect(lists(o[1])).toEqual([[1], [0], []]);
    },
  ),
  bad('i.regionslits', [[C(poly([0, 0, 0], [5, 0, 0]))], 1, 0], /closed flat curves/),
  // The mesh pieces of the split stay sound.
  g('i.meshsplit', [MESH([0, 0, 0], 4, 4, 4), [MESH([2, 2, 2], 4, 4, 4)]], (o) => {
    expect(list(o[0])).toHaveLength(2);
    expect(isClosedMesh(weld((list(o[0])[0] as unknown as { m: TriMesh }).m, 1e-9))).toBe(false);
    expect(meshVolume(boxMesh(WORLD_XY, 1, 1, 1)).volume).toBeCloseTo(1, 9);
    expect(dist([0, 0, 0], [0, 0, 1])).toBe(1);
  }),
];
