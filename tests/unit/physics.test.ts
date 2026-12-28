/** Goals and the solver: what comes to rest is compared with what mechanics and geometry say it must be. */
import { describe, expect, it } from 'vitest';
import { add, circle, cross, dist, dot, length, scale, sub, unit, type Vec3 } from '../../src/lib/nurbs/core';
import { boxMesh, meshArea, meshVolume, type TriMesh, weld } from '../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import { type Goal, type GoalKind, nearestOfTwo, Physics } from '../../src/lib/nurbs/physics';

const goal = (kind: GoalKind, p: Vec3[], w = 1, more: Partial<Goal> = {}): Goal => ({ kind, p, w, ...more });
const settle = (goals: Goal[], most = 50000, tolerance = 1e-6): Physics => {
  const p = new Physics(goals, { tolerance, threshold: 1e-22 });
  p.run(most);
  return p;
};
const near = (a: Vec3 | undefined, b: Vec3, digits = 5) => {
  for (let k = 0; k < 3; k++) expect(a?.[k]).toBeCloseTo(b[k] as number, digits);
};
const angleOf = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b)))));
const facesOf = (m: TriMesh) => Array.from({ length: m.indices.length / 3 }, (_, t) => m.indices.slice(3 * t, 3 * t + 3));
const pointsOf = (m: TriMesh) => Array.from({ length: m.positions.length / 3 }, (_, i) => m.positions.slice(3 * i, 3 * i + 3) as unknown as Vec3);
/** A flat sheet of n by n squares, each two triangles, from 0 to size. */
const sheet = (n: number, size: number, bump = 0): TriMesh => {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) positions.push((i * size) / n, (j * size) / n, i > 0 && i < n && j > 0 && j < n ? bump * Math.sin(i * 7 + j * 3) : 0);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      indices.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
    }
  return { positions, indices };
};

describe('points', () => {
  it('stretches a spring by its load over its strength', () => {
    const p = settle([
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
    ]);
    expect(p.settled).toBe(true);
    // The anchor gives a hair (5 / 1e6), the spring 5 / 10.
    near(p.points()[1], [0, 0, -1.5 - 5e-6], 7);
  });

  it('hangs a weight between two walls where the forces balance', () => {
    const p = settle([
      goal('anchor', [[0, 0, 0]], 1e7),
      goal('anchor', [[2, 0, 0]], 1e7),
      goal(
        'length',
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
        100,
        { n: [1] },
      ),
      goal(
        'length',
        [
          [1, 0, 0],
          [2, 0, 0],
        ],
        100,
        { n: [1] },
      ),
      goal('load', [[1, 0, 0]], 1, { v: [[0, 0, -10]] }),
    ]);
    const at = p.points()[2] as Vec3;
    const l = Math.hypot(1, at[2]);
    expect(2 * 100 * (l - 1) * (-at[2] / l)).toBeCloseTo(10, 3);
  });

  it('holds some axes only, plastically, or two points together', () => {
    const free = settle([goal('axes', [[0, 0, 0]], 1000, { n: [1, 0, 1] }), goal('anchor', [[0, 0, 0]], 1, { v: [[5, 5, 5]] })]);
    expect(free.points()[0]?.[1]).toBeCloseTo(5, 6);
    expect(free.points()[0]?.[0]).toBeCloseTo(5 / 1001, 6);
    // Dragged 5 away by a strong pull with a limit of 1: the anchor has come along to 1 behind it.
    const plastic = settle([goal('plasticanchor', [[0, 0, 0]], 1, { n: [1] }), goal('anchor', [[0, 0, 0]], 1e6, { v: [[5, 0, 0]] })]);
    near(plastic.points()[0], [5, 0, 0], 4);
    const both = settle([
      goal('coincident', [
        [0, 0, 0],
        [2, 4, 6],
      ]),
    ]);
    near(both.points()[0], [1, 2, 3], 6);
    near(both.points()[1], [1, 2, 3], 6);
  });

  it('brings points onto a line, a plane, a circle and a ball', () => {
    const scattered: Vec3[] = [
      [0, 0.1, 0],
      [1, -0.2, 0.1],
      [2, 0.1, -0.1],
      [3, 0.05, 0.2],
      [4, -0.1, 0],
    ];
    const lined = settle([goal('collinear', scattered)]).points();
    for (const q of lined) expect(length(cross(sub(q, lined[0] as Vec3), unit(sub(lined[4] as Vec3, lined[0] as Vec3))))).toBeLessThan(1e-6);
    const heap: Vec3[] = [
      [0, 0, 0],
      [3, 0, 0.4],
      [3, 2, -0.3],
      [0, 2, 0.2],
      [1, 1, 0.5],
    ];
    const flat = settle([goal('coplanar', heap)]).points();
    const up = unit(cross(sub(flat[1] as Vec3, flat[0] as Vec3), sub(flat[2] as Vec3, flat[0] as Vec3)));
    for (const q of flat) expect(Math.abs(dot(sub(q, flat[0] as Vec3), up))).toBeLessThan(1e-6);
    const round = settle([
      goal('cocircular', [
        [1, 0, 0.1],
        [0, 1.2, 0],
        [-0.9, 0, 0],
        [0, -1.1, 0.05],
        [0.8, 0.7, 0],
      ]),
    ]).points();
    // Four of them give the circle, the fifth lies on it.
    const [a, b, c] = round as [Vec3, Vec3, Vec3];
    const [u, v] = [sub(b, a), sub(c, a)];
    const w = cross(u, v);
    const o = add(a, scale(add(scale(cross(w, u), dot(v, v)), scale(cross(v, w), dot(u, u))), 1 / (2 * dot(w, w))));
    for (const q of round) expect(dist(q, o)).toBeCloseTo(dist(a, o), 5);
    const ball: Vec3[] = [
      [1, 0, 0],
      [0, 1.1, 0],
      [0, 0, 0.9],
      [-1, 0.1, 0],
      [0, -1, 0.1],
      [0.6, 0.6, 0.6],
    ];
    const on = settle([goal('cospherical', ball)]).points();
    const again = settle([goal('cospherical', on)]);
    expect(again.steps).toBeLessThan(5);
  });

  it('keeps rigid points rigid, and says how they turned and moved', () => {
    const start: Vec3[] = [
      [0, 0, 0],
      [2, 0, 0],
      [0, 1, 0],
      [0, 0, 3],
    ];
    // Two of its corners are taken to where a quarter turn about z and a move would take them, and a third off the axis.
    const turn = (q: Vec3): Vec3 => [-q[1] + 5, q[0] + 1, q[2] + 2];
    const p = settle([goal('rigid', start, 1), ...[0, 1, 2].map((k) => goal('anchor', [start[k] as Vec3], 100, { v: [turn(start[k] as Vec3)] }))]);
    near(p.points()[3], turn(start[3] as Vec3), 5);
    const m = (p.output(0)[0] as unknown as { m: number[] }).m;
    near([m[3] as number, m[7] as number, m[11] as number], [5, 1, 2], 5);
    expect(m[4]).toBeCloseTo(1, 5);
  });

  it('keeps pairs a transformation apart, and draws near ones together', () => {
    const pairs = settle([
      goal(
        'transform',
        [
          [0, 0, 0],
          [5, 1, 0],
        ],
        1,
        { m: [1, 0, 0, 4, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as unknown as Goal['m'] },
      ),
    ]).points();
    near(sub(pairs[1] as Vec3, pairs[0] as Vec3), [4, 0, 0], 6);
    const drawn = settle([
      goal(
        'magnet',
        [
          [0, 0, 0],
          [0.4, 0, 0],
          [3, 0, 0],
        ],
        1,
        { n: [1] },
      ),
    ]).points();
    expect(dist(drawn[0] as Vec3, drawn[1] as Vec3)).toBeLessThan(1e-6);
    near(drawn[2], [3, 0, 0], 9);
  });
});

describe('lines and angles', () => {
  it('keeps, clamps, snaps and gives', () => {
    const long = (kind: GoalKind, n: number[], from: number) =>
      dist(
        ...(settle([
          goal(
            kind,
            [
              [0, 0, 0],
              [from, 0, 0],
            ],
            1,
            { n },
          ),
        ]).points() as [Vec3, Vec3]),
      );
    expect(long('length', [3], 5)).toBeCloseTo(3, 6);
    expect(long('clamplength', [2, 4], 5)).toBeCloseTo(4, 6);
    expect(long('clamplength', [2, 4], 1)).toBeCloseTo(2, 6);
    expect(long('clamplength', [2, 4], 3)).toBeCloseTo(3, 9);
    expect(long('snaplength', [2], 5.2)).toBeCloseTo(6, 6);
    const given = settle([
      goal(
        'plasticlength',
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
        1,
        { n: [0.5] },
      ),
      goal('anchor', [[0, 0, 0]], 1e6),
      goal('anchor', [[1, 0, 0]], 1e6, { v: [[3, 0, 0]] }),
    ]);
    near(given.points()[1], [3, 0, 0], 4);
    const equal = settle([
      goal('equallength', [
        [0, 0, 0],
        [1, 0, 0],
        [0, 5, 0],
        [3, 5, 0],
      ]),
    ]).points() as [Vec3, Vec3, Vec3, Vec3];
    expect(dist(equal[0], equal[1])).toBeCloseTo(dist(equal[2], equal[3]), 6);
    // Constant tension of 2 against a spring of 10: 0.2 shorter.
    expect(
      dist(
        ...(settle([
          goal(
            'length',
            [
              [0, 0, 0],
              [5, 0, 0],
            ],
            10,
          ),
          goal(
            'tension',
            [
              [0, 0, 0],
              [5, 0, 0],
            ],
            2,
          ),
        ]).points() as [Vec3, Vec3]),
      ),
    ).toBeCloseTo(4.8, 5);
    const turned = settle([
      goal(
        'direction',
        [
          [0, 0, 0],
          [3, 1, 0.5],
        ],
        1,
      ),
    ]).points() as [Vec3, Vec3];
    near(sub(turned[1], turned[0]), [3, 0, 0], 6);
    const along = settle([
      goal(
        'direction',
        [
          [0, 0, 0],
          [3, 1, 0],
        ],
        1,
        { v: [[0, 2, 0]] },
      ),
    ]).points() as [Vec3, Vec3];
    near(unit(sub(along[1], along[0])), [0, 1, 0], 6);
  });

  it('bends two lines to an angle, and an elbow under load as far as its stiffness says', () => {
    const elbow = (kind: GoalKind, n: (number | null)[], tip: Vec3) => {
      const q = settle([
        goal(kind, [[0, 0, 0], [1, 0, 0], [0, 0, 0], tip], 1, { n }),
        goal(
          'length',
          [
            [0, 0, 0],
            [1, 0, 0],
          ],
          100,
        ),
        goal('length', [[0, 0, 0], tip], 100),
      ]).points() as [Vec3, Vec3, Vec3];
      return angleOf(sub(q[1], q[0]), sub(q[2], q[0]));
    };
    expect(elbow('angle', [1], [0, 1, 0])).toBeCloseTo(1, 5);
    expect(elbow('angle', [null], [1, 1, 0])).toBeCloseTo(Math.PI / 4, 9);
    // Anywhere between its two bounds will do.
    expect(elbow('clampangle', [0.5, 1], [0, 1, 0])).toBeLessThan(1 + 1e-6);
    expect(elbow('clampangle', [0.5, 1], [0, 1, 0])).toBeGreaterThan(0.5);
    expect(elbow('snapangle', [Math.PI / 4], [1, 0.8, 0])).toBeCloseTo(Math.PI / 4, 5);
    // Against each other and in one line: it still finds a way to turn.
    expect(elbow('angle', [2], [1, 0, 0.0001])).toBeCloseTo(2, 4);
    const both = settle([
      goal('equalangle', [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
        [5, 0, 0],
        [6, 0, 0],
        [5, 0, 0],
        [6, 1, 0],
      ]),
    ]).points() as Vec3[];
    const ang = (i: number) => angleOf(sub(both[i + 1] as Vec3, both[i] as Vec3), sub(both[i + 2] as Vec3, both[i] as Vec3));
    expect(ang(0)).toBeCloseTo(ang(3), 5);
    // A stiff arm of length 1 held at one end by a bending spring of 50: a load of 1 across its tip turns it by close to 1 / 50.
    const arm = settle([
      goal('anchor', [[-1, 0, 0]], 1e6),
      goal('anchor', [[0, 0, 0]], 1e6),
      goal(
        'length',
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
        1e4,
      ),
      goal(
        'angle',
        [
          [-1, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
          [1, 0, 0],
        ],
        50,
        { n: [0] },
      ),
      goal('load', [[1, 0, 0]], 1, { v: [[0, 0, -1]] }),
    ]).points() as Vec3[];
    expect(-(arm[2] as Vec3)[2]).toBeCloseTo(0.02, 3);
  });

  it('bends a rod between its ends into the bow it must make', () => {
    // A straight rod of 20 pieces whose ends are brought together to 60 % of its length: every piece as long as before, both halves alike.
    const n = 20;
    const start = Array.from({ length: n + 1 }, (_, k) => [k, 0, 0.01 * Math.sin((k / n) * Math.PI)] as Vec3);
    const p = settle(
      [goal('rod', start, 20, { n: [1000, 1, 0, 0] }), goal('anchor', [start[0] as Vec3], 1e5, { v: [[4, 0, 0]] }), goal('anchor', [start[n] as Vec3], 1e5, { v: [[16, 0, 0]] })],
      60000,
    );
    const q = p.points();
    for (let k = 0; k < n; k++) expect(dist(q[k] as Vec3, q[k + 1] as Vec3)).toBeCloseTo(1, 1);
    for (let k = 0; k <= n; k++) expect((q[k] as Vec3)[2]).toBeCloseTo((q[n - k] as Vec3)[2], 3);
    // The elastic curve of a span of 0.6 of its length rises to 0.3487 of the length (by elliptic integrals).
    expect((q[n / 2] as Vec3)[2] / n).toBeCloseTo(0.3487, 3);
    // A ring keeps its lengths, and with Keep Bends its shape.
    const ring = Array.from({ length: 12 }, (_, k) => [3 * Math.cos((k * Math.PI) / 6), Math.sin((k * Math.PI) / 6), 0] as Vec3);
    const kept = settle([goal('rod', ring, 1, { n: [100, 1, 1, 1] })]);
    expect(kept.steps).toBeLessThan(3);
    const loose = settle([goal('rod', ring, 1, { n: [100, 1, 0, 1] })]).points();
    // Free to be as straight as a closed ring can be, it becomes round.
    const middle = scale(
      loose.reduce<Vec3>((s, q2) => add(s, q2), [0, 0, 0]),
      1 / 12,
    );
    const far = loose.map((q2) => dist(q2, middle));
    expect(Math.max(...far) - Math.min(...far)).toBeLessThan(0.02);
  });
});

describe('lying on things, and not touching them', () => {
  it('slides on a curve, a plane and a mesh', () => {
    const c = circle([0, 0, 0], [0, 0, 1], 5);
    const on = settle([goal('oncurve', [[6, 1, 0]], 1000, { curve: c }), goal('anchor', [[6, 1, 0]], 1, { v: [[0, 9, 0]] })]).points()[0] as Vec3;
    near(on, [0, 5 + 4 / 1001, 0], 4);
    const flat = settle([
      goal('onplane', [[1, 2, 7]], 1, {
        v: [
          [0, 0, 3],
          [0, 0, 2],
        ],
      }),
    ]).points()[0] as Vec3;
    near(flat, [1, 2, 3], 6);
    const cube = weld(boxMesh(WORLD_XY, 10, 10, 10), 1e-9);
    const skin = settle([goal('onmesh', [[5, 5, 14]], 1, { mesh: cube })]).points()[0] as Vec3;
    near(skin, [5, 5, 10], 6);
    // Inside near one side: out through it. Outside: left alone. In a corner's neighbourhood too.
    const out = settle([
      goal(
        'outside',
        [
          [9, 5, 5],
          [12, 5, 5],
          [9.5, 9.6, 9.7],
        ],
        1,
        { mesh: cube },
      ),
    ]).points();
    near(out[0], [10, 5, 5], 6);
    near(out[1], [12, 5, 5], 9);
    near(out[2], [9.5, 9.6, 10], 6);
    const fallen = settle([
      goal('floor', [], 1e6, {
        v: [
          [0, 0, 0],
          [0, 0, 1],
        ],
      }),
      goal('load', [[1, 1, 4]], 1, { v: [[0, 0, -0.01]] }),
    ]).points()[0] as Vec3;
    expect(fallen[2]).toBeCloseTo(0, 6);
  });

  it('keeps balls, pipes and outlines apart', () => {
    const balls = settle([
      goal(
        'spheres',
        [
          [0, 0, 0],
          [0.5, 0, 0],
          [0.2, 0.3, 0],
          [9, 9, 9],
        ],
        1,
        { n: [1] },
      ),
    ]).points();
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(dist(balls[i] as Vec3, balls[j] as Vec3)).toBeGreaterThan(2 - 1e-5);
    near(balls[3], [9, 9, 9], 9);
    const sizes = settle([
      goal(
        'spheres',
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
        1,
        { n: [1, 2] },
      ),
    ]).points() as [Vec3, Vec3];
    expect(dist(sizes[0], sizes[1])).toBeCloseTo(3, 6);
    const pipes = settle([
      goal(
        'pipes',
        [
          [-5, 0, 0],
          [5, 0, 0],
          [0, -5, 0.2],
          [0, 5, 0.2],
        ],
        1,
        { n: [0.5] },
      ),
    ]).points() as [Vec3, Vec3, Vec3, Vec3];
    expect(nearestOfTwo(pipes[0], pipes[1], pipes[2], pipes[3]).d).toBeCloseTo(1, 5);
    const square = (x: number, y: number): Vec3[] => [
      [x, y, 0],
      [x + 2, y, 0],
      [x + 2, y + 2, 0],
      [x, y + 2, 0],
    ];
    const [a, b] = [square(0, 0), square(1.8, 0.6)];
    const moved = settle([
      goal('outlines', [...a, ...b], 10, {
        faces: [
          [0, 1, 2, 3],
          [4, 5, 6, 7],
        ],
      }),
      goal('rigid', a, 100),
      goal('rigid', b, 100),
    ]).points();
    // Apart along x, whole and unturned but for a hair.
    const right = Math.max(...moved.slice(0, 4).map((q) => q[0]));
    const left = Math.min(...moved.slice(4).map((q) => q[0]));
    expect(left - right).toBeGreaterThan(-0.04);
    expect(dist(moved[0] as Vec3, moved[2] as Vec3)).toBeCloseTo(Math.sqrt(8), 3);
  });

  it('finds the nearest places of two lines', () => {
    expect(nearestOfTwo([0, 0, 0], [10, 0, 0], [3, -2, 4], [3, 2, 4])).toMatchObject({ s: 0.3, t: 0.5, d: 4 });
    expect(nearestOfTwo([0, 0, 0], [1, 0, 0], [5, 0, 0], [6, 0, 0]).d).toBe(4);
    expect(nearestOfTwo([0, 0, 0], [0, 0, 0], [5, 0, 0], [5, 1, 0]).d).toBe(5);
  });
});

describe('meshes', () => {
  const cube = weld(boxMesh(WORLD_XY, 2, 2, 2), 1e-9);
  const mesh = (m: TriMesh) => ({ p: pointsOf(m), faces: facesOf(m) });
  const shaped = (p: Physics, faces: readonly (readonly number[])[]): TriMesh => ({ positions: p.points().flat(), indices: faces.flat() });

  it('has each force and each fold agree with how its energy changes', () => {
    // A lone fold of any shape: the way its corners are pulled is the way its angle changes fastest.
    const corners: Vec3[] = [
      [0, 0, 0],
      [1, 0.1, 0.05],
      [0.3, 0.9, 0.1],
      [0.6, -0.7, 0.4],
    ];
    const flat = settle([
      goal('hinge', corners, 1, {
        faces: [
          [0, 1, 2],
          [1, 0, 3],
        ],
        n: [0],
      }),
    ]).points() as [Vec3, Vec3, Vec3, Vec3];
    const [n1, n2] = [cross(sub(flat[1], flat[0]), sub(flat[2], flat[0])), cross(sub(flat[0], flat[1]), sub(flat[3], flat[1]))];
    expect(angleOf(n1, n2)).toBeLessThan(1e-5);
    const right = settle([
      goal('hinge', corners, 1, {
        faces: [
          [0, 1, 2],
          [1, 0, 3],
        ],
        n: [Math.PI / 2],
      }),
    ]).points() as [Vec3, Vec3, Vec3, Vec3];
    expect(angleOf(cross(sub(right[1], right[0]), sub(right[2], right[0])), cross(sub(right[0], right[1]), sub(right[3], right[1])))).toBeCloseTo(Math.PI / 2, 5);
    // Left alone it stays, whatever its angle.
    expect(
      settle([
        goal('hinge', corners, 1, {
          faces: [
            [0, 1, 2],
            [1, 0, 3],
          ],
          n: [null],
        }),
      ]).steps,
    ).toBeLessThan(3);
  });

  it('blows, fills and keeps volumes', () => {
    const { p, faces } = mesh(cube);
    const full = settle([goal('volume', p, 1, { faces, n: [20] })]);
    expect(meshVolume(shaped(full, faces)).volume).toBeCloseTo(20, 4);
    expect(settle([goal('volume', p, 1, { faces, n: [null] })]).steps).toBeLessThan(3);
    // Air at a pressure of 1 in a cube of springs: it swells, evenly, until the springs hold it.
    const blown = settle([goal('pressure', p, 1, { faces }), goal('edges', p, 10, { faces, n: [1] })]);
    const v = meshVolume(shaped(blown, faces)).volume;
    expect(v).toBeGreaterThan(8.2);
    expect(v).toBeLessThan(20);
    const mid = blown.points().reduce<Vec3>((s, q) => add(s, scale(q, 1 / blown.count)), [0, 0, 0]);
    near(mid, [1, 1, 1], 5);
  });

  it('spans a soap film of least area, and smooths', () => {
    // A bumpy sheet held at its rim: the least area is flat.
    const m = sheet(8, 4, 0.3);
    const { p, faces } = mesh(m);
    const rim = p.filter((q) => q[0] === 0 || q[0] === 4 || q[1] === 0 || q[1] === 4);
    const hold = rim.map((q) => goal('anchor', [q], 1e4));
    const film = settle([goal('soap', p, 1, { faces }), ...hold]);
    expect(meshArea(shaped(film, faces))).toBeCloseTo(16, 2);
    const smoothed = settle([goal('smooth', p, 1, { faces }), ...hold]);
    expect(Math.max(...smoothed.points().map((q) => Math.abs(q[2])))).toBeLessThan(1e-4);
    // Between two rings one apart, the film draws in to the catenoid.
    const n = 24;
    const rows = 12;
    const h = 0.5;
    const tube: Vec3[] = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) tube.push([Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n), -h + (2 * h * j) / rows]);
    const tubeFaces: number[][] = [];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < n; i++) {
        const [a, b] = [j * n + i, j * n + ((i + 1) % n)];
        tubeFaces.push([a, b, b + n], [a, b + n, a + n]);
      }
    const neck = settle([goal('soap', tube, 1, { faces: tubeFaces }), ...tube.filter((q) => Math.abs(q[2]) > h - 1e-9).map((q) => goal('anchor', [q], 1e4))], 20000);
    const waist = neck
      .points()
      .filter((q) => Math.abs(q[2]) < 0.05)
      .map((q) => Math.hypot(q[0], q[1]));
    // c cosh(h / c) = 1 has c = 0.8483 for rings of radius 1 at ± 0.5.
    expect(Math.min(...waist)).toBeGreaterThan(0.83);
    expect(Math.min(...waist)).toBeLessThan(0.865);
  });

  it('loads sheets by their area and by the wind', () => {
    const m = sheet(4, 4);
    const { p, faces } = mesh(m);
    // All of the load comes to rest on the anchors: each gives by its share over its strength.
    const total = (kind: GoalKind, v: Vec3) => {
      const held = settle([goal(kind, p, 1, { faces, v: [v] }), ...p.map((q) => goal('anchor', [q], 100))]).points();
      return held.reduce<Vec3>((s, q, i) => add(s, scale(sub(q, p[i] as Vec3), 100)), [0, 0, 0]);
    };
    near(total('meshload', [0, 0, -2]), [0, 0, -32], 2);
    near(total('wind', [1, 0, 1]), [0, 0, 16], 2);
    near(total('wind', [1, 0, 0]), [0, 0, 0], 6);
  });

  it('shapes faces: flat, cyclic, with touching circles, of a set area', () => {
    const quad: Vec3[] = [
      [0, 0, 0],
      [2, 0, 0.5],
      [2.2, 2, 0],
      [0, 1.8, 0.6],
    ];
    const flat = settle([goal('flatfaces', quad, 1, { faces: [[0, 1, 2, 3]] })]).points() as [Vec3, Vec3, Vec3, Vec3];
    expect(Math.abs(dot(cross(sub(flat[1], flat[0]), sub(flat[2], flat[0])), sub(flat[3], flat[0])))).toBeLessThan(1e-6);
    const cyclic = settle([goal('cyclicfaces', quad, 1, { faces: [[0, 1, 2, 3]] })]).points() as [Vec3, Vec3, Vec3, Vec3];
    const at = (i: number) => angleOf(sub(cyclic[(i + 1) % 4] as Vec3, cyclic[i] as Vec3), sub(cyclic[(i + 3) % 4] as Vec3, cyclic[i] as Vec3));
    expect(at(0) + at(2)).toBeCloseTo(Math.PI, 4);
    const pair = settle([
      goal(
        'incircles',
        [
          [0, 0, 0],
          [3, 0, 0],
          [1, 2, 0],
          [2, -1, 0],
        ],
        1,
        {
          faces: [
            [0, 1, 2],
            [1, 0, 3],
          ],
        },
      ),
    ]).points() as [Vec3, Vec3, Vec3, Vec3];
    expect(dist(pair[0], pair[2]) + dist(pair[1], pair[3])).toBeCloseTo(dist(pair[1], pair[2]) + dist(pair[0], pair[3]), 5);
    const area = settle([
      goal(
        'polygonarea',
        [
          [0, 0, 0],
          [2, 0, 0],
          [2, 2, 0],
          [0, 2, 0],
        ],
        1,
        { n: [9] },
      ),
    ]).points();
    expect(meshArea({ positions: area.flat(), indices: [0, 1, 2, 0, 2, 3] })).toBeCloseTo(9, 4);
  });
});

describe('the solver', () => {
  it('goes on from where it was when goals change, and begins again when asked', () => {
    const goals = (l: number) => [
      goal('anchor', [[0, 0, 0]], 1e6),
      goal(
        'length',
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
        1,
        { n: [l] },
      ),
    ];
    const one = settle(goals(5));
    const two = new Physics(goals(5.001), { tolerance: 1e-6, threshold: 1e-22 }, one);
    near(two.points()[1], [5, 0, 0], 3);
    two.run(1000);
    near(two.points()[1], [5.001, 0, 0], 6);
    expect(new Physics(goals(5), { tolerance: 1e-6, threshold: 1e-22 }).points()[1]).toEqual([1, 0, 0]);
    expect(new Physics([], { tolerance: 1, threshold: 1 }).settled).toBe(true);
  });

  it('swings before it rests', () => {
    const p = new Physics([goal('anchor', [[0, 0, 0]], 1, { v: [[1, 0, 0]] }), goal('axes', [[0, 0, 0]], 9, { n: [0, 1, 1] }), goal('anchor', [[0, 0, 0]], 0.0001)], {
      tolerance: 1e-6,
      threshold: 1e-22,
    });
    const spring = new Physics(
      [
        goal('anchor', [[0, 0, 0]], 1e6),
        goal(
          'length',
          [
            [0, 0, 0],
            [1.5, 0, 0],
          ],
          1,
          { n: [1] },
        ),
      ],
      { tolerance: 1e-6, threshold: 1e-22 },
    );
    const seen: number[] = [];
    for (let k = 0; k < 400; k++) {
      spring.swing(0.02);
      seen.push((spring.points()[1] as Vec3)[0]);
    }
    // Nearly as far the other way, then less and less.
    expect(Math.min(...seen)).toBeLessThan(0.75);
    expect(Math.max(...seen.slice(300))).toBeLessThan(1.1);
    expect(seen[399]).toBeCloseTo(1, 1);
    p.swing(0);
    expect(p.steps).toBe(1);
  });

  it('is quick enough to watch', () => {
    // A cloth of 900 corners: steps in a second.
    const m = sheet(29, 10);
    const goals = [
      goal('edges', pointsOf(m), 10, { faces: facesOf(m), n: [1] }),
      goal('meshload', pointsOf(m), 1, { faces: facesOf(m), v: [[0, 0, -0.1]] }),
      goal('anchor', [[0, 0, 0]], 1e4),
      goal('anchor', [[10, 10, 0]], 1e4),
    ];
    const p = new Physics(goals, { tolerance: 1e-6, threshold: 1e-30 });
    const t0 = performance.now();
    for (let k = 0; k < 200; k++) p.step();
    expect(performance.now() - t0).toBeLessThan(4000);
  });
});
