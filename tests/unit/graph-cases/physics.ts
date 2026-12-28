/** Cases for the Physics components: each goal as the solver gets it, and the solvers at work. */
import { expect } from 'vitest';
import { dist, polyline, type Vec3 } from '../../../src/lib/nurbs/core';
import type { Value } from '../../../src/lib/nurbs/graph';
import { boxMesh, meshArea, meshVolume, type TriMesh, weld } from '../../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../../src/lib/nurbs/more';
import type { Goal, GoalKind } from '../../../src/lib/nurbs/physics';
import { bad, C, crvOf, type GCase, g, gt, L, lineOf, list, near, P, p, paths, tree, V, XY } from './kit';

const goalOf = (v: unknown): Goal => {
  expect((v as { t?: string }).t).toBe('goal');
  return (v as { g: Goal }).g;
};
/** A component makes a goal of this kind, with so many particles and these fields. */
const makes = (id: string, args: GCase['args'], kind: GoalKind, count: number, fields: Partial<Goal> = {}): GCase =>
  g(id, args, (o) => {
    const made = goalOf(o[0]);
    expect(made).toMatchObject({ kind, ...fields });
    expect(made.p).toHaveLength(count);
  });
const mesh = (m: TriMesh): Value => ({ t: 'mesh', m });
const cube = weld(boxMesh(WORLD_XY, 2, 2, 2), 1e-9);
const quads: Value = {
  t: 'mesh',
  m: { positions: [0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 1, 1, 0, 2, 1, 0], indices: [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4] },
  faces: [
    [0, 1, 4, 3],
    [1, 2, 5, 4],
  ],
};
const one = (v: Value) => tree([[0], [v]]);
const many = (...v: Value[]) => tree([[0], v]);
const goal = (kind: GoalKind, at: Vec3[], w: number, more: Partial<Goal> = {}): Value => ({ t: 'goal', g: { kind, p: at, w, ...more } });
/** A spring of 10, one long, hung up at one end with 5 at the other: it comes to rest 1.5 long. */
const HUNG = [
  goal('anchor', [[0, 0, 0]], 1e6),
  goal(
    'length',
    [
      [0, 0, 0],
      [0, 0, -1],
    ],
    10,
    { n: [1] },
  ),
  goal('load', [[0, 0, -1]], 1, { v: [[0, 0, -5]] }),
];
const [A, B] = [L([0, 0, 0], [1, 0, 0]), L([0, 0, 0], [0, 1, 0])];
const SQUARE = C(
  polyline([
    [0, 0, 0],
    [2, 0, 0],
    [2, 2, 0],
    [0, 2, 0],
    [0, 0, 0],
  ]),
);

export const PHYSICS_CASES: readonly GCase[] = [
  makes('ph.anchor', [P(1, 2, 3)], 'anchor', 1, { w: 10000 }),
  makes('ph.anchor', [P(1, 2, 3), P(4, 5, 6), 7], 'anchor', 1, { w: 7, v: [[4, 5, 6]] }),
  makes('ph.anchorxyz', [P(0, 0), true, false, true, 5, P(1, 1, 1)], 'axes', 1, { w: 5, n: [1, 0, 1], v: [[1, 1, 1]] }),
  makes('ph.plasticanchor', [P(0, 0), 2, 3], 'plasticanchor', 1, { w: 3, n: [2] }),
  makes('ph.load', [P(0, 0), V(0, 0, -9)], 'load', 1, { v: [[0, 0, -9]] }),
  makes('ph.coincident', [P(0, 0), P(1, 0)], 'coincident', 2),
  makes('ph.collinear', [[P(0, 0), P(1, 0), P(2, 1)]], 'collinear', 3),
  makes('ph.coplanar', [[P(0, 0), P(1, 0), P(2, 1), P(3, 3, 3)]], 'coplanar', 4),
  makes('ph.cocircular', [[P(0, 0), P(1, 0), P(2, 1), P(3, 3, 3)]], 'cocircular', 4),
  makes('ph.cospherical', [[P(0, 0), P(1, 0), P(2, 1), P(3, 3, 3)]], 'cospherical', 4),
  makes('ph.magnet', [[P(0, 0), P(1, 0)], 0.5], 'magnet', 2, { n: [0.5] }),
  makes('ph.rigid', [[P(0, 0), P(1, 0), P(2, 1)]], 'rigid', 3),
  g('ph.transform', [[P(0, 0), P(1, 0)], [P(5, 0), P(6, 0)], { t: 'xform', m: [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as never }], (o) =>
    expect(goalOf(o[0]).p).toEqual([
      [0, 0, 0],
      [5, 0, 0],
      [1, 0, 0],
      [6, 0, 0],
    ]),
  ),
  bad('ph.transform', [[P(0, 0)], [P(5, 0), P(6, 0)], { t: 'xform', m: [] as never }], /as many points in B as in A/),
  makes('ph.length', [A], 'length', 2, { n: [null], w: 10 }),
  makes('ph.length', [A, 3, 4], 'length', 2, { n: [3], w: 4 }),
  makes('ph.clamplength', [A, 1, 2], 'clamplength', 2, { n: [1, 2] }),
  makes('ph.snaplength', [A, 0.25], 'snaplength', 2, { n: [0.25] }),
  makes('ph.plasticlength', [A, 0.2], 'plasticlength', 2, { n: [0.2] }),
  makes('ph.tension', [A, 3], 'tension', 2, { w: 3 }),
  makes('ph.equallength', [[A, B]], 'equallength', 4),
  makes('ph.direction', [A], 'direction', 2),
  makes('ph.direction', [A, V(0, 1)], 'direction', 2, { v: [[0, 1, 0]] }),
  makes('ph.angle', [A, B, 1], 'angle', 4, { n: [1] }),
  makes('ph.clampangle', [A, B, 1, 0.5], 'clampangle', 4, { n: [0.5, 1] }),
  makes('ph.snapangle', [A, B], 'snapangle', 4, { n: [Math.PI / 2] }),
  makes(
    'ph.equalangle',
    [
      [A, A],
      [B, B],
    ],
    'equalangle',
    8,
  ),
  bad('ph.equalangle', [[A], [B, B]], /as many lines in B as in A/),
  makes(
    'ph.rod',
    [
      C(
        polyline([
          [0, 0, 0],
          [1, 0, 0],
          [2, 0, 0],
        ]),
      ),
      1.1,
      50,
      2,
      true,
    ],
    'rod',
    3,
    { w: 2, n: [50, 1.1, 1, 0] },
  ),
  makes('ph.rod', [SQUARE], 'rod', 4, { n: [1000, 1, 0, 1] }),
  makes('ph.oncurve', [[P(0, 0), P(1, 1)], SQUARE], 'oncurve', 2),
  makes('ph.onplane', [[P(0, 0, 5)], { ...XY, o: [0, 0, 2] }], 'onplane', 1, {
    v: [
      [0, 0, 2],
      [0, 0, 1],
    ],
  }),
  makes('ph.onmesh', [[P(0, 0, 5)], mesh(cube)], 'onmesh', 1),
  makes('ph.edges', [mesh(cube), 0.5, 3], 'edges', 8, { n: [0.5], w: 3 }),
  makes('ph.hinges', [mesh(cube)], 'hinge', 8, { n: [null] }),
  makes('ph.hinge', [P(0, 0), P(1, 0), P(0, 1), P(0, -1), 0.5], 'hinge', 4, { n: [0.5] }),
  makes('ph.pressure', [mesh(cube), 2], 'pressure', 8, { w: 2 }),
  g('ph.pressure', [mesh(cube), -2], (o) => {
    // Drawn in: the faces turned round, the strength as it is.
    const [out, into] = [goalOf(o[0]), cube.indices.slice(0, 3)];
    expect(out.w).toBe(2);
    expect(out.faces?.[0]).toHaveLength(3);
    expect([...(out.faces?.[0] ?? [])].sort()).toEqual([...into].sort());
  }),
  makes('ph.volume', [mesh(cube), 5], 'volume', 8, { n: [5] }),
  makes('ph.soap', [mesh(cube)], 'soap', 8),
  makes('ph.smooth', [mesh(cube)], 'smooth', 8),
  makes('ph.meshload', [mesh(cube)], 'meshload', 8, { v: [[0, 0, -1]] }),
  makes('ph.wind', [mesh(cube), V(3, 0)], 'wind', 8, { v: [[3, 0, 0]] }),
  makes('ph.polygonarea', [SQUARE, 9], 'polygonarea', 4, { n: [9] }),
  bad(
    'ph.polygonarea',
    [
      C(
        polyline([
          [0, 0, 0],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
        ]),
      ),
    ],
    /not closed/,
  ),
  makes('ph.flatfaces', [quads], 'flatfaces', 6),
  makes('ph.cyclic', [quads], 'cyclicfaces', 6),
  makes('ph.incircles', [mesh(cube)], 'incircles', 8),
  makes(
    'ph.spheres',
    [
      [P(0, 0), P(1, 0)],
      [1, 2],
    ],
    'spheres',
    2,
    { n: [1, 2] },
  ),
  makes('ph.pipes', [[A, B], [0.2]], 'pipes', 4, { n: [0.2] }),
  makes('ph.outlines', [[SQUARE, SQUARE]], 'outlines', 8, {
    faces: [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
    ],
  }),
  makes('ph.outside', [mesh(cube), [P(1, 1, 1)]], 'outside', 1),
  makes('ph.floor', [], 'floor', 0),
  makes('ph.show', [SQUARE], 'show', 5),
  bad('ph.show', [{ t: 'dom', a: 0, b: 1 }], /can be taken along/),

  gt('ph.solver', [tree([[0], HUNG.slice(0, 1)], [[1], HUNG.slice(1)])], (t) => {
    expect(t[3]).toEqual([{ path: [0], items: [true] }]);
    near(p(t[1]?.[0]?.items[1]), [0, 0, -1.5], 4);
    // What comes of each goal lies in the branch the goal came in.
    expect(paths(t[2])).toBe('{0}:1 {1}:2');
    near(lineOf(t[2]?.[1]?.items[0]).b, [0, 0, -1.5], 4);
  }),
  // Watched, it works a little at a time and asks to be called again.
  {
    id: 'ph.solver',
    trees: [many(...HUNG)],
    ctx: { state: new Map(), again: () => undefined },
    check: (_o, t) => expect(t[0]?.[0]?.items[0]).toBeGreaterThan(0),
  },
  gt('ph.solver', [many(...HUNG), [], [], [], one(false)], (t) => {
    expect(t[0]?.[0]?.items).toEqual([0]);
    near(p(t[1]?.[0]?.items[1]), [0, 0, -1], 12);
  }),
  { id: 'ph.solver', trees: [one(5)], fails: /must be goals/ },
  { id: 'ph.solver', trees: [[]], fails: /no goals/ },
  gt('ph.settled', [many(...HUNG)], (t) => near(p(t[1]?.[0]?.items[1]), [0, 0, -1.5], 4)),
  gt('ph.settled', [many(...HUNG), [], [], one(3)], (t) => expect(t[0]?.[0]?.items).toEqual([3])),
  gt('ph.bouncy', [many(...HUNG), [], one(0.05)], (t) => near(p(t[1]?.[0]?.items[1]), [0, 0, -1.5], 2)),
  gt('ph.stepped', [many(...HUNG), one(7)], (t) => expect(t[0]?.[0]?.items).toEqual([7])),
  // Curves and meshes go along with the points they are made of.
  gt(
    'ph.settled',
    [
      many(
        goal('anchor', [[0, 0, 0]], 1, { v: [[3, 0, 0]] }),
        goal(
          'show',
          [
            [0, 0, 0],
            [0, 5, 0],
          ],
          0,
          {
            shown: C(
              polyline([
                [0, 0, 0],
                [0, 5, 0],
              ]),
            ),
          },
        ),
      ),
    ],
    (t) => {
      const c = crvOf(t[2]?.[0]?.items[1]);
      near(c.points[0] as Vec3, [3, 0, 0], 5);
      near(c.points[1] as Vec3, [0, 5, 0], 9);
    },
  ),

  g('ph.warpweft', [quads], (o) => {
    expect(o.map((x) => list(x).length)).toEqual([0, 1, 4, 2]);
    near(lineOf(list(o[1])[0]).a, [1, 0, 0], 9);
  }),
  bad('ph.warpweft', [mesh(cube)], /four corners/),
  g('ph.hingepoints', [mesh({ positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3] })], (o) => {
    expect(o.map((x) => list(x).length)).toEqual([1, 1, 1, 1]);
    expect([p(list(o[2])[0]), p(list(o[3])[0])].map(String).sort()).toEqual(['0,1,0', '1,0,0']);
  }),
  g('ph.naked', [quads], (o) => expect(o.map((x) => list(x).length)).toEqual([6, 0])),
  g('ph.corners', [quads], (o) =>
    expect(
      list(o[0])
        .map((v) => String(p(v)))
        .sort(),
    ).toEqual(['0,0,0', '0,1,0', '2,0,0', '2,1,0']),
  ),
  g('ph.uniquelines', [[A, L([1, 0, 0], [0, 0, 0]), B, L([0, 0, 0], [1.001, 0, 0])], 0.01], (o) => expect(list(o[0])).toHaveLength(2)),
  g('ph.uniquepoints', [[P(0, 0), P(0.001, 0), P(1, 0)], 0.01], (o) => expect(o[1]).toEqual([0, 2])),
  g('ph.interconnect', [[P(0, 0), P(1, 0), P(0, 1)]], (o) => expect(list(o[0])).toHaveLength(3)),
  g('ph.interconnect', [[P(0, 0), P(1, 0), P(0, 1)], 1.1], (o) => expect(list(o[0])).toHaveLength(2)),
  g('ph.combine', [[mesh(boxMesh(WORLD_XY, 1, 1, 1)), mesh(boxMesh({ ...WORLD_XY, o: [1, 0, 0] }, 1, 1, 1))]], (o) => {
    const m = (o[0] as { m: TriMesh }).m;
    expect(m.positions).toHaveLength(12 * 3);
    expect(meshArea(m)).toBeCloseTo(12, 9);
    expect(Math.abs(meshVolume(m).volume)).toBeCloseTo(2, 9);
  }),
  g('ph.settlecurve', [P(0, 0), P(10, 0), 1.5, 4], (o) => {
    expect(list(o[0])).toHaveLength(2 + 4 + 3);
    expect(list(o[1])).toHaveLength(4);
    expect(dist(lineOf(list(o[1])[0]).a, lineOf(list(o[1])[0]).b)).toBeCloseTo(2.5, 9);
  }),
  g('ph.pointson', [[P(1, 0), P(1, 1), P(2, 1)], SQUARE], (o) => expect(o.map((x) => list(x).length)).toEqual([2, 1])),
];
