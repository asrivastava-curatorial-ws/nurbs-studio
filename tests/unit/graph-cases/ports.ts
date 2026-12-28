/** Cases for the ports the first components were given to match Grasshopper's: what each new one does. */
import { expect } from 'vitest';
import { arc, circle, curveDomain, curveLength, curvePoint, curveTangent, dist, planeSurface, polyline, reverseCurve, type Vec3 } from '../../../src/lib/nurbs/core';
import type { Tree, Value } from '../../../src/lib/nurbs/graph';
import { boxMesh, meshVolume } from '../../../src/lib/nurbs/mesh';
import { curveEndPoint, curveStartPoint } from '../../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { bad, C, crvOf, DOM, type GCase, g, gm, gt, list, near, P, p, S, tree, V, XY } from './kit';

const all = (t: Tree | undefined): readonly Value[] => (t ?? []).flatMap((b) => b.items);
const SHEET = planeSurface([0, 0, 0], [10, 0, 0], [10, 20, 0], [0, 20, 0]);
const SQUARE = polyline([
  [0, 0, 0],
  [10, 0, 0],
  [10, 10, 0],
  [0, 10, 0],
  [0, 0, 0],
]);
const BENT = polyline([
  [0, 0, 0],
  [10, 0, 0],
  [10, 5, 0],
]);
const BOX: Value = { t: 'mesh', m: boxMesh({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, 10, 10, 10) };
const dom2 = (a: number, b: number, c: number, d: number): Value => ({ t: 'dom2', u: { a, b }, v: { a: c, b: d } });
const vol = (v: unknown): number => (v as { b: { volume: number } }).b.volume;
const block = async (min: Vec3, max: Vec3): Promise<Value> => ({ t: 'brep', b: await occt<OcShape>('box', { min, max }) });

const facedOf = (v: unknown): Extract<Value, { t: 'mesh' }> => {
  expect((v as { t?: string }).t).toBe('mesh');
  return v as Extract<Value, { t: 'mesh' }>;
};
const areaOfSheet = (v: unknown): number => {
  const s = (v as { s: { points: Vec3[][] } }).s;
  const [a, b, c] = [s.points[0]?.[0], s.points[0]?.[1], s.points[1]?.[0]] as [Vec3, Vec3, Vec3];
  return dist(a, b) * dist(a, c);
};
/** Two squares side by side, each corner with a colour. */
const PAIR = {
  t: 'mesh',
  m: { positions: [0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 1, 1, 0, 2, 1, 0], indices: [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4] },
  faces: [
    [0, 1, 4, 3],
    [1, 2, 5, 4],
  ],
  colours: Array.from({ length: 18 }, (_, i) => i / 18),
} as Extract<Value, { t: 'mesh' }>;

export const PORT_CASES: readonly GCase[] = [
  // Numbers and lists.
  g('remap', [15, DOM(0, 10), DOM(0, 1)], (o) => expect(o).toEqual([1.5, 1])),
  g('listitem', [[1, 2, 3], 4, true], (o) => expect(o).toEqual([2])),
  g('listitem', [[1, 2, 3], 4, false], (o) => expect(o[0]).toBeUndefined()),
  gt('listitem', [tree([[0], [1, 2, 3]]), tree([[0], [2]]), tree([[0], [true]])], (t) => expect(t.map((x) => all(x))).toEqual([[3], [1], [2]]), { node: { grown: 3 } }),
  g('shift', [[1, 2, 3, 4], 1, false], (o) => expect(o[0]).toEqual([2, 3, 4])),
  g('shift', [[1, 2, 3, 4], -1, false], (o) => expect(o[0]).toEqual([1, 2, 3])),
  g(
    'sort',
    [
      [3, 1, 2],
      ['c', 'a', 'b'],
    ],
    (o) =>
      expect(o).toEqual([
        [1, 2, 3],
        ['a', 'b', 'c'],
      ]),
  ),
  gt(
    'sort',
    [tree([[0], [3, 1, 2]]), tree([[0], ['c', 'a', 'b']]), tree([[0], [30, 10, 20]])],
    (t) =>
      expect(t.map(all)).toEqual([
        [1, 2, 3],
        ['a', 'b', 'c'],
        [10, 20, 30],
      ]),
    { node: { grown: 2 } },
  ),
  g(
    'weave',
    [
      [0, 0, 1],
      ['a', 'b', 'c', 'd'],
      ['x', 'y', 'z'],
    ],
    (o) => expect(o[0]).toEqual(['a', 'b', 'x', 'c', 'd', 'y', 'z']),
  ),
  gt('weave', [tree([[0], [2, 1, 0]]), tree([[0], [1]]), tree([[0], [2]]), tree([[0], [3]])], (t) => expect(all(t[0])).toEqual([3, 2, 1]), { node: { grown: 3 } }),
  bad('weave', [[0, 5], [1], [2]], /only name the streams there are/),
  gt('add', [tree([[0], [1]]), tree([[0], [2]]), tree([[0], [3]]), tree([[0], [4]])], (t) => expect(all(t[0])).toEqual([10]), { node: { grown: 4 } }),
  gt('mul', [tree([[0], [2]]), tree([[0], [3]]), tree([[0], [4]])], (t) => expect(all(t[0])).toEqual([24]), { node: { grown: 3 } }),
  gt('expr', [tree([[0], [3]]), tree([[0], [4]])], (t) => expect(all(t[0])).toEqual([5]), { node: { grown: 2, text: 'sqrt(width^2 + depth^2)', settings: { names: 'width, depth' } } }),
  gt('m.eval', [tree([[0], ['r * 2 + s']]), tree([[0], [3]]), tree([[0], [4]])], (t) => expect(all(t[0])).toEqual([10]), { node: { grown: 2, settings: { names: 'r, s' } } }),
  gt(
    'merge',
    [tree([[0], [1]]), tree([[0], [2]], [[1], [5]]), tree([[0], [3]])],
    (t) =>
      expect(t[0]).toEqual([
        { path: [0], items: [1, 2, 3] },
        { path: [1], items: [5] },
      ]),
    { node: { grown: 3 } },
  ),
  gt('s.concat', [tree([[0], ['a']]), tree([[0], ['b']]), tree([[0], ['c']])], (t) => expect(all(t[0])).toEqual(['abc']), { node: { grown: 3 } }),
  g('s.format', ['{0:N1} of {1:P0}: {1}', '', 12345.67, 0.25], (o) => expect(o[0]).toMatch(/^12,345\.7 of 25\s?%: 0\.25$/)),
  gt(
    's.longest',
    [tree([[0], [1, 2, 3]]), tree([[0], [4]]), tree([[0], [5, 6]])],
    (t) =>
      expect(t.map(all)).toEqual([
        [1, 2, 3],
        [4, 4, 4],
        [5, 6, 6],
      ]),
    { node: { grown: 3 } },
  ),
  gt(
    's.shortest',
    [tree([[0], [1, 2, 3]]), tree([[0], [4, 5]]), tree([[0], [5, 6, 7]])],
    (t) =>
      expect(t.map(all)).toEqual([
        [1, 2],
        [4, 5],
        [5, 6],
      ]),
    { node: { grown: 3 } },
  ),
  gt(
    's.cross',
    [tree([[0], [1, 2]]), tree([[0], [3, 4]]), tree([[0], [5, 6]])],
    (t) =>
      expect(t.map(all)).toEqual([
        [1, 1, 1, 1, 2, 2, 2, 2],
        [3, 3, 4, 4, 3, 3, 4, 4],
        [5, 6, 5, 6, 5, 6, 5, 6],
      ]),
    { node: { grown: 3 } },
  ),
  gt(
    's.combine',
    [tree([[0], [{ t: 'null' }, 2]]), tree([[0], [{ t: 'null' }]]), tree([[0], [7, 8, 9]])],
    (t) =>
      expect(t.map(all)).toEqual([
        [7, 2, 9],
        [2, 0, 2],
      ]),
    { node: { grown: 3 } },
  ),
  gt('s.filter', [tree([[0], [2]]), tree([[0], [1]]), tree([[0], [2]]), tree([[0], [3, 4]])], (t) => expect(all(t[0])).toEqual([3, 4]), { node: { grown: 3 } }),
  bad('s.filter', [3, [1], [2]], /asks for stream 3; there are 0 to 1/),
  gt('s.gate', [tree([[0], [5]]), tree([[0], [2]])], (t) => expect(t.map(all)).toEqual([[], [], [5]]), { node: { grown: 3 } }),
  gt(
    's.entwine',
    [tree([[0], [1]], [[1], [2]]), tree([[0], [3]])],
    (t) =>
      expect(t[0]?.map((b) => b.path)).toEqual([
        [0, 0],
        [0, 1],
        [1, 0],
      ]),
    { node: { grown: 2, on: false } },
  ),
  gt('s.explode', [tree([[0], [1]], [[1], [2]], [[2], [3]])], (t) => expect(t.map(all)).toEqual([[1], [2]]), { node: { grown: 2 } }),
  gt('s.pick', [tree([[0], [3, 0]]), tree([[0], ['a', 'b']]), tree([[0], []]), tree([[0], []]), tree([[0], ['x', 'y']])], (t) => expect(all(t[0])).toEqual(['x', 'b']), { node: { grown: 4 } }),
  gt('s.clean', [tree([[0], [true]]), tree([[0], [false]]), tree([[0], [true]]), tree([[0], [1, { t: 'null' }, '']], [[1], [{ t: 'null' }]])], (t) =>
    expect(t[0]).toEqual([{ path: [0], items: [1, ''] }]),
  ),
  gt('s.treeitem', [tree([[0], [1, 2, 3]]), tree([[0], ['{0}']]), tree([[0], [4]]), tree([[0], [true]])], (t) => expect(all(t[0])).toEqual([2])),
  g('m.finddom', [[DOM(0, 1), DOM(1, 2)], 1, true], (o) => expect(o).toEqual([-1, 0])),
  g('s.match', ['Gear-12', undefined as unknown as Value, '^gear', true], (o) => expect(o).toEqual([false])),
  // Vectors and points.
  g('v2pt', [P(1, 1), P(4, 5), true], (o) => {
    near((o[0] as { v: Vec3 }).v, [0.6, 0.8, 0], 12);
    expect(o[1]).toBeCloseTo(5, 12);
  }),
  g('vadd', [V(3, 0), V(0, 4), true], (o) => expect(o[1]).toBeCloseTo(5, 12)),
  g('vadd', [P(3, 0), V(0, 4), false], (o) => expect(o[0]).toEqual({ t: 'pt', p: [3, 4, 0] })),
  g('xprod', [V(2, 0), V(0, 3), true], (o) => expect(o).toEqual([V(0, 0, 1), 6])),
  g('dprod', [V(2, 0), V(3, 0), true], (o) => expect(o[0]).toBeCloseTo(1, 12)),
  g('v.n2p', [[1, 2, 3, 4], 'y_'], (o) =>
    expect(list(o[0]).map(p)).toEqual([
      [0, 1, 0],
      [0, 3, 0],
    ]),
  ),
  g('v.p2n', [[P(1, 2, 3), P(4, 5, 6)], 'zx'], (o) => expect(o[0]).toEqual([3, 1, 6, 4])),
  bad('v.n2p', [[1, 2], '__'], /made of x, y and z/),
  g('v.project', [P(5, 5, 30), V(0, 0, -1), [XY, BOX]], (o) => {
    near(p(o[0]), [5, 5, 10], 9);
    expect(o[1]).toBe(1);
  }),
  g('v.project', [P(50, 50, 30), V(0, 0, 1), [BOX]], (o) => expect(o[1]).toBe(-1)),
  g('pl.populate2', [C(circle([5, 5, 2], [0, 0, 1], 3)), 60, 4], (o) => {
    const pts = list(o[0]).map(p);
    expect(pts).toHaveLength(60);
    expect(pts.every((q) => dist(q, [5, 5, 2]) <= 3 + 1e-9)).toBe(true);
    // Evenly: no two of sixty in so small a circle lie on top of each other.
    expect(Math.min(...pts.flatMap((q, i) => pts.slice(i + 1).map((r) => dist(q, r))))).toBeGreaterThan(0.15);
  }),
  g('pl.populate3', [{ t: 'box', plane: XY, x: { a: 0, b: 2 }, y: { a: 0, b: 2 }, z: { a: 5, b: 7 } }, 30, 1, [P(1, 1, 6)]], (o) => {
    const pts = list(o[0]).map(p);
    expect(pts).toHaveLength(30);
    expect(pts.every((q) => q[2] >= 5 && q[2] <= 7 && dist(q, [1, 1, 6]) > 0.1)).toBe(true);
  }),
  // Curves.
  g('arc3', [P(1, 0), P(0, 1), P(-1, 0)], (o) => {
    expect(o[1]).toMatchObject({ t: 'plane' });
    expect(o[2]).toBeCloseTo(1, 12);
  }),
  g('rect', [XY, DOM(0, 10), 4, 0], (o) => {
    near(curveStartPoint(crvOf(o[0])), [0, -2, 0], 12);
    expect(o[1]).toBeCloseTo(28, 9);
  }),
  g('rect', [XY, 10, 10, 2], (o) => expect(o[1]).toBeCloseTo(24 + 4 * Math.PI, 5)),
  g('polygon', [XY, 5, 4, 1], (o) => {
    expect(o[1]).toBeCloseTo(4 * (5 * Math.SQRT2 - 2) + 2 * Math.PI, 5);
    expect(curveLength(crvOf(o[0]))).toBeCloseTo(o[1] as number, 9);
  }),
  g('evalcrv', [C(BENT), 2 / 3], (o) => expect(o).toHaveLength(3)),
  g(
    'evalcrv',
    [
      C(
        polyline([
          [0, 0, 0],
          [5, 0, 0],
          [5, 5, 0],
        ]),
      ),
      0.5,
    ],
    (o) => expect(o[2]).toBeCloseTo(Math.PI / 2, 5),
  ),
  g(
    'closestpt',
    [
      P(2, 3),
      C(
        polyline([
          [0, 0, 0],
          [10, 0, 0],
        ]),
      ),
    ],
    (o) => {
      near(p(o[0]), [2, 0, 0], 9);
      expect(o[1]).toBeCloseTo(0.2, 9);
      expect(o[2]).toBeCloseTo(3, 9);
    },
  ),
  g('flip', [C(BENT), C(reverseCurve(BENT))], (o) => {
    expect(o[1]).toBe(true);
    near(curveStartPoint(crvOf(o[0])), [10, 5, 0], 12);
  }),
  g('flip', [C(BENT), C(BENT)], (o) => expect(o[1]).toBe(false)),
  g('rebuildcrv', [C(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 5, 0, 2)), 3, 6, true], (o) => {
    const c = crvOf(o[0]);
    expect(c.points).toHaveLength(6);
    near(curveTangent(c, curveDomain(c)[0]), [0, 1, 0], 9);
  }),
  g('nurbscrv', [[P(0, 0), P(1, 2), P(3, 2), P(4, 0)], 3, true], (o) => {
    const c = crvOf(o[0]);
    near(curveStartPoint(c), curveEndPoint(c), 9);
    near(curveTangent(c, curveDomain(c)[0]), curveTangent(c, curveDomain(c)[1]), 6);
    expect(o[1]).toBeCloseTo(curveLength(c), 9);
  }),
  g('c.biarc', [P(0, 0), V(0, 1), P(10, 0), V(0, 1), 0.25], (o) => {
    const [a, b] = [crvOf(o[0]), crvOf(o[1])];
    near(curveEndPoint(a), curveStartPoint(b), 9);
    near(curveTangent(a, curveDomain(a)[1]), curveTangent(b, curveDomain(b)[0]), 6);
    near(curveTangent(b, curveDomain(b)[1]), [0, 1, 0], 6);
    expect(curveLength(a)).toBeLessThan(curveLength(b));
  }),
  g('c.bezier', [P(0, 0), V(3, 0), P(3, 3), V(0, 3)], (o) => expect(o[2]).toEqual(DOM(0, 1))),
  g(
    'c.blend',
    [
      C(
        polyline([
          [0, 0, 0],
          [1, 0, 0],
        ]),
      ),
      C(
        polyline([
          [5, 5, 0],
          [5, 6, 0],
        ]),
      ),
      1,
      3,
      1,
    ],
    (o) => {
      const c = crvOf(o[0]);
      expect(dist(c.points[2] as Vec3, c.points[3] as Vec3)).toBeCloseTo(3 * dist(c.points[0] as Vec3, c.points[1] as Vec3), 9);
    },
  ),
  g(
    'c.connect',
    [
      [
        C(
          polyline([
            [0, 0, 0],
            [1, 0, 0],
          ]),
        ),
        C(
          polyline([
            [5, 5, 0],
            [5, 6, 0],
          ]),
        ),
      ],
      1,
      false,
      2,
    ],
    (o) => expect(list(o[0])).toHaveLength(1),
  ),
  g('c.iso', [S(SHEET), P(0.25, 0.5)], (o) => {
    near(curveStartPoint(crvOf(o[0])), [0, 10, 0], 9);
    near(curveStartPoint(crvOf(o[1])), [2.5, 0, 0], 9);
  }),
  g('c.onsrf', [S(SHEET), [P(0.1, 0.1), P(0.9, 0.1), P(0.5, 0.9)], true], (o) => {
    near(curveStartPoint(crvOf(o[0])), curveEndPoint(crvOf(o[0])), 9);
    expect(o[2]).toMatchObject({ t: 'dom' });
  }),
  g('c.domain', [C(BENT), DOM(0, 5)], (o) => {
    expect(curveDomain(crvOf(o[0]))).toEqual([0, 5]);
    expect(o[1]).toEqual(DOM(0, 5));
  }),
  g(
    'c.disc',
    [
      C(
        polyline([
          [0, 0, 0],
          [5, 0, 0],
          [5, 5, 0],
        ]),
      ),
      1,
    ],
    (o) => expect(list(o[0]).map(p)).toEqual([[5, 0, 0]]),
  ),
  g(
    'c.join',
    [
      [
        C(
          polyline([
            [0, 0, 0],
            [1, 0, 0],
          ]),
        ),
        C(
          polyline([
            [2, 0, 0],
            [1, 0, 0],
          ]),
        ),
      ],
      true,
    ],
    (o) => expect(list(o[0])).toHaveLength(2),
  ),
  g(
    'c.join',
    [
      [
        C(
          polyline([
            [0, 0, 0],
            [1, 0, 0],
          ]),
        ),
        C(
          polyline([
            [2, 0, 0],
            [1, 0, 0],
          ]),
        ),
      ],
      false,
    ],
    (o) => expect(list(o[0])).toHaveLength(1),
  ),
  g('c.topoly', [C(circle([0, 0, 0], [0, 0, 1], 10)), 5, undefined as unknown as Value, undefined as unknown as Value, 2], (o) => {
    const c = crvOf(o[0]);
    expect(c.points.slice(1).every((q, i) => dist(q, c.points[i] as Vec3) <= 2 + 1e-9)).toBe(true);
    expect(o[1]).toBe(c.points.length - 1);
  }),
  g('c.topoly', [C(circle([0, 0, 0], [0, 0, 1], 10)), 5, 0.2], (o) => expect(o[1]).toBeGreaterThanOrEqual(32)),
  g(
    'c.project',
    [
      C(
        polyline([
          [1, 1, 5],
          [4, 1, 8],
        ]),
      ),
      XY,
      V(0, 0, 1),
    ],
    (o) => near(curveEndPoint(crvOf(o[0])), [4, 1, 0], 12),
  ),
  g(
    'c.project',
    [
      C(
        polyline([
          [1, 1, 50],
          [4, 1, 50],
        ]),
      ),
      BOX,
      V(0, 0, 1),
    ],
    (o) => {
      expect(list(o[0])).toHaveLength(2);
      expect(
        list(o[0])
          .map((v) => Math.abs(Math.round(curvePoint(crvOf(v), curveDomain(crvOf(v))[0])[2])))
          .sort((a, b) => a - b),
      ).toEqual([0, 10]);
    },
  ),
  gm(
    'c.project',
    async () => {
      const b = await block([0, 0, 0], [10, 10, 10]);
      return [
        C(
          polyline([
            [1, 1, 50],
            [4, 1, 50],
          ]),
        ),
        b,
        V(0, 0, 1),
      ];
    },
    (o) => expect(list(o[0])).toHaveLength(2),
  ),
  // Surfaces.
  g('evalsrf', [S(SHEET), P(0.5, 0.25)], (o) => {
    near(p(o[0]), [5, 5, 0], 9);
    expect(o).toHaveLength(5);
    expect(o[4]).toMatchObject({ t: 'plane', o: [5, 5, 0] });
  }),
  g('srfpts', [[P(0, 0), P(1, 0), P(2, 0), P(0, 1, 3), P(1, 1, 3), P(2, 1, 3)], 3, false], (o) =>
    expect((o[0] as unknown as { s: { points: unknown[] } }).s.points).toEqual([
      [
        [0, 0, 0],
        [0, 1, 3],
      ],
      [
        [1, 0, 0],
        [1, 1, 3],
      ],
      [
        [2, 0, 0],
        [2, 1, 3],
      ],
    ]),
  ),
  bad('srfpts', [[P(0, 0), P(1, 0), P(2, 0)], 2, true], /cannot be laid out in rows/),
  g(
    'edgesrf',
    [
      C(
        polyline([
          [0, 0, 0],
          [10, 0, 0],
        ]),
      ),
      C(
        polyline([
          [0, 5, 0],
          [10, 5, 0],
        ]),
      ),
    ],
    (o) => expect(o[0]).toMatchObject({ t: 'srf' }),
  ),
  g('f.flip', [S(SHEET), V(0, 0, 1)], (o) => expect(o[1]).toBe(false)),
  g('f.flip', [S(SHEET), V(0, 0, -1)], (o) => expect(o[1]).toBe(true)),
  g('f.curvature', [S(SHEET), P(0.2, 0.2)], (o) => expect(o.slice(1)).toEqual([0, 0, 0, 0])),
  g('f.isotrim', [S(SHEET), dom2(0, 0.5, 0.5, 1)], (o) => expect(o[0]).toMatchObject({ t: 'srf' })),
  bad('f.isotrim', [S(SHEET), dom2(0.5, 0.5, 0, 1)], /no width one way/),
  // Solids.
  g('b.box2', [P(0, 0, 0), P(2, 3, 4), { t: 'plane', o: [0, 0, 0], x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1] }], (o) => expect(vol(o[0])).toBeCloseTo(24, 6)),
  g('b.bounds', [[P(0, 0), P(3, 3), P(0, 3), P(1, 1, 5)], { t: 'plane', o: [0, 0, 0], x: [Math.SQRT1_2, Math.SQRT1_2, 0], y: [-Math.SQRT1_2, Math.SQRT1_2, 0], z: [0, 0, 1] }], (o) => {
    near((o[3] as { v: Vec3 }).v, [3 * Math.SQRT2, 1.5 * Math.SQRT2, 5], 9);
    expect(vol(o[0])).toBeCloseTo(45, 5);
  }),
  gm(
    'b.inside',
    async () => {
      const b = await block([0, 0, 0], [10, 10, 10]);
      return [b, P(5, 5, 10), true];
    },
    (o) => expect(o[0]).toBe(false),
  ),
  gm(
    'b.inside',
    async () => {
      const b = await block([0, 0, 0], [10, 10, 10]);
      return [b, P(5, 5, 10), false];
    },
    (o) => expect(o[0]).toBe(true),
  ),
  g('cone', [XY, 2, 6], (o) => expect(o[1]).toEqual({ t: 'pt', p: [0, 0, 6] })),
  gm(
    'debrep',
    async () => {
      const b = await block([0, 0, 0], [1, 1, 1]);
      return [b];
    },
    (o) => expect(list(o[2])).toHaveLength(8),
  ),
  gm(
    'fillet',
    async () => {
      const b = await block([0, 0, 0], [10, 10, 10]);
      return [b, 2, [0]];
    },
    (o) => {
      // One edge of ten rounded: what a fillet of radius two takes off it.
      expect(vol(o[0])).toBeCloseTo(1000 - 10 * (4 - Math.PI), 3);
    },
  ),
  gm(
    'cap',
    async () => {
      const b = await block([0, 0, 0], [1, 1, 1]);
      return [[b]];
    },
    (o) => expect(list(o[1])).toEqual([true]),
  ),
  g('b.regionint', [[C(SQUARE)], [C(circle([10, 10, 3], [0, 0, 1], 4))], XY], (o) => expect(list(o[0])).toHaveLength(1)),
  // Transforms.
  g('t.shear', [P(0, 0, 2), XY, P(0, 0, 1), P(3, 0, 1)], (o) => near(p(o[0]), [6, 0, 2], 9)),
  bad('t.shear', [P(0, 0, 2), XY, P(1, 0, 0), P(3, 0, 1)], /must lie off the plane/),
  g('t.bend', [P(5, 0, 0), C(arc([0, 5, 0], [0, -1, 0], [1, 0, 0], 5, 0, Math.PI / 2))], (o) => near(p(o[0]), [5 * Math.sin(1), 5 - 5 * Math.cos(1), 0], 3)),
  g(
    't.twist',
    [
      P(1, 0, 20),
      C(
        polyline([
          [0, 0, 0],
          [0, 0, 10],
        ]),
      ),
      Math.PI / 2,
      true,
    ],
    (o) => near(p(o[0]), [-1, 0, 20], 9),
  ),
  g(
    't.taper',
    [
      P(1, 1, 10),
      C(
        polyline([
          [0, 0, 0],
          [0, 0, 10],
        ]),
      ),
      2,
      1,
      false,
      false,
    ],
    (o) => near(p(o[0]), [0.5, 0.5, 10], 9),
  ),
  g(
    't.taper',
    [
      P(1, 1, 10),
      C(
        polyline([
          [0, 0, 0],
          [0, 0, 10],
        ]),
      ),
      2,
      1,
      true,
      false,
    ],
    (o) => near(p(o[0]), [0.5, 1, 10], 9),
  ),
  g(
    't.taper',
    [
      P(1, 0, 20),
      C(
        polyline([
          [0, 0, 0],
          [0, 0, 10],
        ]),
      ),
      1,
      2,
      false,
      true,
    ],
    (o) => near(p(o[0]), [3, 0, 20], 9),
  ),
  g(
    't.flow',
    [
      P(2, 1, 0),
      C(
        polyline([
          [0, 0, 0],
          [10, 0, 0],
        ]),
      ),
      C(
        polyline([
          [0, 0, 0],
          [0, 20, 0],
        ]),
      ),
      false,
      false,
      true,
    ],
    (o) => near(p(o[0]), [-1, 4, 0], 4),
  ),
  g(
    't.flow',
    [
      P(2, 1, 0),
      C(
        polyline([
          [0, 0, 0],
          [10, 0, 0],
        ]),
      ),
      C(
        polyline([
          [0, 10, 0],
          [0, 0, 0],
        ]),
      ),
      false,
      true,
      false,
    ],
    (o) => near(p(o[0]), [-1, 2, 0], 4),
  ),
  // Meshes.
  g('h.unweld', [BOX, 0.5], (o) => expect((o[0] as { m: { positions: number[] } }).m.positions.length / 3).toBe(24)),
  g('h.smooth', [BOX, 1, true, 3, 0.1], (o) => {
    const at = (o[0] as { m: { positions: number[] } }).m.positions;
    for (let i = 0; i < at.length; i += 3)
      expect(Math.min(...[0, 10].flatMap((x) => [0, 10].flatMap((y) => [0, 10].map((z) => dist([x, y, z], at.slice(i, i + 3) as unknown as Vec3)))))).toBeLessThanOrEqual(0.1 + 1e-9);
  }),
  g('h.edges', [BOX], (o) => {
    expect(list(o[0])).toHaveLength(0);
    expect(list(o[1])).toHaveLength(18);
    expect(list(o[2])).toHaveLength(0);
    expect(list(o[3])).toHaveLength(18);
  }),
  g('h.inside', [BOX, P(5, 5, 10), true], (o) => expect(o[0]).toBe(false)),
  gt('h.delaunayedges', [tree([[0], [P(0, 0), P(1, 0), P(0, 1), P(2, 2)]])], (t) => {
    expect(t[0]?.map((b) => b.items)).toEqual([
      [1, 2],
      [0, 2, 3],
      [0, 1, 3],
      [1, 2],
    ]);
    expect(all(t[1])).toHaveLength(5);
  }),
  g('h.voronoi', [[P(2, 5), P(8, 5)], undefined as unknown as Value, C(SQUARE), XY], (o) => expect(list(o[0]).map((v) => Math.round(curveLength(crvOf(v))))).toEqual([30, 30])),
  g('h.voronoi', [[P(0, 0), P(100, 0)], 3], (o) => expect(list(o[0]).map((v) => curveLength(crvOf(v)) / Math.PI)).toEqual([expect.closeTo(6, 3), expect.closeTo(6, 3)])),
  g('h.hull2', [[P(0, 0, 1), P(4, 0, 2), P(2, 1, 9), P(4, 4, 3), P(0, 4, 4)]], (o) => {
    expect(o[2]).toEqual([0, 1, 3, 4]);
    expect(curveLength(crvOf(o[0]))).toBeCloseTo(16, 9);
    near(curveStartPoint(crvOf(o[1])), [0, 0, 1], 12);
  }),
  bad('h.hull2', [[P(0, 0), P(1, 0), P(2, 0)]], /not all in a line/),
  // Meshes made as grids have four-sided faces, and keep them (and their colours) through what is done to them.
  g('h.box', [{ t: 'box', plane: XY, x: { a: 0, b: 3 }, y: { a: 0, b: 2 }, z: { a: 0, b: 1 } }, 3, 2, 1], (o) => {
    const m = facedOf(o[0]);
    expect([m.m.positions.length / 3, m.faces?.length]).toEqual([24, 22]);
    expect(m.faces?.every((f) => f.length === 4)).toBe(true);
    expect(meshVolume(m.m).volume).toBeCloseTo(6, 9);
  }),
  g('h.box', [undefined, 1, 1, 1], (o) => expect(meshVolume(facedOf(o[0]).m).volume).toBeCloseTo(1000, 6)),
  g(
    'h.plane',
    [
      C(
        polyline([
          [1, 1, 0],
          [5, 1, 0],
          [5, 4, 0],
          [1, 4, 0],
          [1, 1, 0],
        ]),
      ),
      4,
      3,
    ],
    (o) => {
      expect(o[1]).toBeCloseTo(12, 9);
      expect(facedOf(o[0]).faces).toHaveLength(12);
      near(facedOf(o[0]).m.positions.slice(0, 3), [1, 1, 0]);
    },
  ),
  bad(
    'h.plane',
    [
      C(
        polyline([
          [1, 1, 0],
          [5, 1, 0],
          [5, 4, 0],
        ]),
      ),
    ],
    /must be a rectangle/,
  ),
  g('h.surface', [S(planeSurface([0, 0, 0], [4, 0, 0], [4, 2, 0], [0, 2, 0])), 4, 2], (o) => expect([facedOf(o[0]).m.positions.length / 3, facedOf(o[0]).faces?.length]).toEqual([15, 8])),
  // Spread evenly along a surface whose own u runs unevenly.
  g(
    'h.surface',
    [
      S({
        ...planeSurface([0, 0, 0], [10, 0, 0], [10, 1, 0], [0, 1, 0]),
        degreeU: 2,
        knotsU: [0, 0, 0, 1, 1, 1],
        points: [
          [
            [0, 0, 0],
            [0, 1, 0],
          ],
          [
            [1, 0, 0],
            [1, 1, 0],
          ],
          [
            [10, 0, 0],
            [10, 1, 0],
          ],
        ],
        weights: [
          [1, 1],
          [1, 1],
          [1, 1],
        ],
      }),
      5,
      1,
      false,
      true,
    ],
    (o) => {
      const xs = facedOf(o[0]).m.positions.filter((_, i) => i % 6 === 0);
      for (let k = 1; k < xs.length; k++) expect((xs[k] as number) - (xs[k - 1] as number)).toBeCloseTo(2, 2);
    },
  ),
  g('h.join', [[PAIR, { ...PAIR, colours: undefined }]], (o) => expect([facedOf(o[0]).faces?.length, facedOf(o[0]).colours]).toEqual([4, undefined])),
  g('h.join', [[PAIR, PAIR]], (o) => {
    expect(facedOf(o[0]).faces?.[2]).toEqual([6, 7, 10, 9]);
    expect(facedOf(o[0]).colours).toHaveLength(36);
  }),
  g('h.flip', [PAIR], (o) => {
    expect(facedOf(o[0]).faces).toEqual([
      [0, 3, 4, 1],
      [1, 4, 5, 2],
    ]);
    expect(facedOf(o[0]).colours).toEqual(PAIR.colours);
  }),
  g('h.unweld', [PAIR, 0], (o) => expect([facedOf(o[0]).m.positions.length / 3, facedOf(o[0]).faces?.length]).toEqual([8, 2])),
  g(
    'h.weld',
    [
      {
        t: 'mesh',
        m: { positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 2, 0, 0, 2, 1, 0, 1, 1, 0], indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7] },
        faces: [
          [0, 1, 2, 3],
          [4, 5, 6, 7],
        ],
      },
      0.1,
    ],
    (o) => {
      expect(facedOf(o[0]).m.positions).toHaveLength(18);
      expect(facedOf(o[0]).faces?.map((f) => f.length)).toEqual([4, 4]);
    },
  ),
  g('p.mesh', [PAIR], (o) => expect(o[0]).toBe(PAIR)),
  // Sums of whatever kind, and averages of points.
  g('add', [P(1, 2, 3), V(1, 1, 1)], (o) => expect(o[0]).toEqual(P(2, 3, 4))),
  g('add', [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)], (o) => expect(o[0]).toEqual(V(1, 1, 1)), { node: { grown: 3 } }),
  g('sub', [P(5, 5, 5), P(1, 2, 3)], (o) => expect(o[0]).toEqual(V(4, 3, 2))),
  g('sub', [P(5, 5, 5), V(1, 2, 3)], (o) => expect(o[0]).toEqual(P(4, 3, 2))),
  g('mul', [V(1, 2, 3), 2], (o) => expect(o[0]).toEqual(V(2, 4, 6))),
  g('mul', [V(1, 2, 3), V(1, 1, 1)], (o) => expect(o[0]).toBe(6)),
  g('div', [P(2, 4, 6), 2], (o) => expect(o[0]).toEqual(P(1, 2, 3))),
  g('neg', [V(1, -2, 3)], (o) => expect(o[0]).toEqual(V(-1, 2, -3))),
  g('add', [DOM(1, 3), 2], (o) => expect(o[0]).toEqual(DOM(3, 5))),
  g(
    'mul',
    [
      { t: 'cx', re: 0, im: 1 },
      { t: 'cx', re: 0, im: 1 },
    ],
    (o) => expect(o[0]).toEqual({ t: 'cx', re: -1, im: 0 }),
  ),
  g(
    'mul',
    [
      { t: 'matrix', rows: 2, cols: 2, v: [1, 2, 3, 4] },
      { t: 'matrix', rows: 2, cols: 1, v: [1, 1] },
    ],
    (o) => expect(o[0]).toEqual({ t: 'matrix', rows: 2, cols: 1, v: [3, 7] }),
  ),
  bad('add', [P(1, 2, 3), 4], /cannot be added/),
  bad('div', [V(1, 0, 0), 0], /divided by nought/),
  g('m.avg', [[P(0, 0, 0), P(2, 4, 6)]], (o) => expect(o[0]).toEqual(P(1, 2, 3))),
  g(
    'm.wavg',
    [
      [P(0, 0, 0), P(4, 0, 0)],
      [3, 1],
    ],
    (o) => expect(o[0]).toEqual(P(1, 0, 0)),
  ),
  // Everything flat has a box without a thickness: a sheet.
  gm(
    'b.bounds',
    async () => [[P(0, 0, 1), P(4, 3, 1)]],
    (o) => expect(areaOfSheet(o[0])).toBeCloseTo(12, 9),
  ),
  // Pipes with no room for a joint of their own size are drawn in where they meet.
  g(
    'sd.multipipe',
    [
      [
        C(
          polyline([
            [0, 0, 0],
            [10, 0, 0],
          ]),
        ),
        C(
          polyline([
            [0, 0, 0],
            [9.8, 2, 0],
          ]),
        ),
        C(
          polyline([
            [0, 0, 0],
            [0, 0, 5],
          ]),
        ),
      ],
      1,
    ],
    (o) => {
      const cage = (o[0] as unknown as { cage: { vertices: Vec3[]; faces: number[][] } }).cage;
      const uses = new Map<string, number>();
      for (const f of cage.faces)
        f.forEach((a, i) => {
          const k = [a, f[(i + 1) % f.length] as number].sort((x, y) => x - y).join();
          uses.set(k, (uses.get(k) ?? 0) + 1);
        });
      expect([...uses.values()].every((n) => n === 2)).toBe(true);
    },
  ),
  // The corner nearest a place on the polyline is rounded, the other stays.
  g(
    'c.filletat',
    [
      C(
        polyline([
          [0, 0, 0],
          [10, 0, 0],
          [10, 10, 0],
          [0, 10, 0],
        ]),
      ),
      0.34,
      2,
    ],
    (o) => {
      const c = crvOf(o[0]);
      expect(curveLength(c)).toBeCloseTo(30 - 4 + Math.PI, 6);
      near(curvePoint(c, curveDomain(c)[0] + (o[1] as number) * (curveDomain(c)[1] - curveDomain(c)[0])), [10 - 2 + Math.SQRT2, 2 - Math.SQRT2, 0], 6);
    },
  ),
  g(
    'c.filletat',
    [
      C(
        polyline([
          [0, 0, 0],
          [10, 0, 0],
        ]),
      ),
      0.5,
      2,
    ],
    (o) => expect(curveLength(crvOf(o[0]))).toBeCloseTo(10, 9),
  ),
  g(
    'i.mcx',
    [
      [
        C(
          polyline([
            [0, 0, 0],
            [10, 0, 0],
          ]),
        ),
        C(
          polyline([
            [5, -5, 0],
            [5, 5, 0],
          ]),
        ),
      ],
    ],
    (o) => {
      expect(list(o[3])).toEqual([expect.closeTo(0.5, 9)]);
      expect(list(o[4])).toEqual([expect.closeTo(0.5, 9)]);
    },
  ),
];
