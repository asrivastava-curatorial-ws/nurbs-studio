/** Cases for graph-fields.ts: fields of force, points spread over geometry, planes from lines, groups of points, point clouds. */
import { expect } from 'vitest';
import { dist, polyline, type Vec3 } from '../../../src/lib/nurbs/core';
import type { FieldPart, Plane, Value } from '../../../src/lib/nurbs/graph';
import { boxMesh, closestOnMesh, type TriMesh, weld } from '../../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { bad, C, crvOf, type GCase, g, gm, gt, L, lineOf, list, n, near, P, p, paths, tree, V, vec, XY } from './kit';

const F = (...parts: FieldPart[]): Value => ({ t: 'field', parts });
const CHARGE: FieldPart = { kind: 'point', at: [0, 0, 0], charge: 2, decay: 2 };
const WIND: FieldPart = { kind: 'vector', a: [0, 0, 0], b: [1, 0, 0] };
const SPIN: FieldPart = { kind: 'spin', plane: XY, strength: 2, radius: 1, decay: 2 };
const BOX: Value = { t: 'box', plane: XY, x: { a: -1, b: 1 }, y: { a: -1, b: 1 }, z: { a: -1, b: 1 } };
const SECTION = C(
  polyline([
    [0, 0, 0],
    [4, 0, 0],
    [4, 2, 0],
    [0, 2, 0],
    [0, 0, 0],
  ]),
);
const mesh = (v: unknown) => v as { t: 'mesh'; m: TriMesh; colours: number[] };
const cube: TriMesh = weld(boxMesh(WORLD_XY, 10, 10, 10), 1e-9);
const cloud = (v: unknown) => v as { t: 'cloud'; p: number[]; colours?: number[] };
const line10 = C(
  polyline([
    [0, 0, 0],
    [10, 0, 0],
  ]),
);

export const FIELD_CASES: readonly GCase[] = [
  g('v.pcharge', [P(0, 0, 0), 2, 2, undefined], (o) => expect(o[0]).toEqual(F(CHARGE))),
  g('v.pcharge', [P(0, 0, 0), 2, 2, BOX], (o) => expect(o[0]).toEqual(F({ ...CHARGE, bounds: { min: [-1, -1, -1], max: [1, 1, 1] } }))),
  bad('v.pcharge', [P(0, 0, 0), 2, 2, 5], /bounds of a field are a box/),
  g('v.lcharge', [L([0, 0, 0], [10, 0, 0]), 3, undefined], (o) => expect(o[0]).toEqual(F({ kind: 'line', a: [0, 0, 0], b: [10, 0, 0], charge: 3 }))),
  g('v.spin', [XY, 2, 1, 2, undefined], (o) => expect(o[0]).toEqual(F(SPIN))),
  g('v.vforce', [L([0, 0, 0], [1, 2, 3]), undefined], (o) => expect(o[0]).toEqual(F({ kind: 'vector', a: [0, 0, 0], b: [1, 2, 3] }))),
  g('v.breakfield', [F(CHARGE, WIND)], (o) => expect(o[0]).toEqual([F(CHARGE), F(WIND)])),
  g('v.mergefield', [[F(CHARGE), F(WIND, SPIN)]], (o) => expect(o[0]).toEqual(F(CHARGE, WIND, SPIN))),
  // Twice as far from a charge that decays by the square: a quarter the force, pointing away.
  g('v.evalfield', [F(CHARGE), P(2, 0, 0)], (o) => {
    near(vec(o[0]), [0.5, 0, 0], 12);
    expect(o[1]).toBeCloseTo(0.5, 12);
  }),
  g('v.evalfield', [F(CHARGE), P(0, 4, 0)], (o) => near(vec(o[0]), [0, 0.125, 0], 12)),
  // Beside the middle of a charged line: away from the nearest point of it, the charge over the distance.
  g('v.evalfield', [F({ kind: 'line', a: [0, 0, 0], b: [10, 0, 0], charge: 3 }), P(5, 3, 0)], (o) => near(vec(o[0]), [0, 1, 0], 12)),
  // Past its end, the nearest point is the end.
  g('v.evalfield', [F({ kind: 'line', a: [0, 0, 0], b: [10, 0, 0], charge: 5 }), P(13, 4, 0)], (o) => near(vec(o[0]), [0.6, 0.8, 0], 12)),
  // A spin turns anticlockwise: at full strength inside its radius, a quarter of it at twice the radius.
  g('v.evalfield', [F(SPIN), P(0.5, 0, 0)], (o) => near(vec(o[0]), [0, 2, 0], 12)),
  g('v.evalfield', [F(SPIN), P(0, 2, 0)], (o) => near(vec(o[0]), [-0.5, 0, 0], 12)),
  // Forces add up; and a source does nothing outside its bounds.
  g('v.evalfield', [F(CHARGE, WIND), P(2, 0, 0)], (o) => near(vec(o[0]), [1.5, 0, 0], 12)),
  g('v.evalfield', [F({ ...WIND, bounds: { min: [-1, -1, -1], max: [1, 1, 1] } }), P(2, 0, 0)], (o) => expect(o[1]).toBe(0)),
  g('v.fieldline', [F(WIND), P(0, 0, 0), 5, 0.5, 1], (o) => {
    expect(crvOf(o[0]).points).toHaveLength(6);
    near(crvOf(o[0]).points[5], [2.5, 0, 0], 12);
  }),
  // Round a spin the line is a circle: the careful method stays on it, plain steps drift outwards.
  g('v.fieldline', [F(SPIN), P(2, 0, 0), 200, 0.05, 4], (o) => {
    for (const q of crvOf(o[0]).points) expect(Math.hypot(q[0], q[1])).toBeCloseTo(2, 5);
    // 200 steps of 0.05 are 10 along a circle of radius 2: five radians round.
    // (Each step is a chord, so it gets a hair further round than that.)
    near(crvOf(o[0]).points[200], [2 * Math.cos(5), 2 * Math.sin(5), 0], 2);
  }),
  g('v.fieldline', [F(SPIN), P(2, 0, 0), 200, 0.05, 1], (o) => expect(Math.hypot(...(crvOf(o[0]).points[200] as Vec3))).toBeGreaterThan(2.05)),
  bad('v.fieldline', [F(CHARGE), P(0, 0, 0), 10, 0.1, 4], /no force at that point/),
  bad('v.fieldline', [F(WIND), P(0, 0, 0), 10, 0, 4], /must be more than nought/),
  // A charge just off one corner: brightest there, darkest at the far corner.
  g('v.scalardisplay', [F({ kind: 'point', at: [-1, 0, 0], charge: 1, decay: 1 }), SECTION, 4], (o) => {
    const m = mesh(o[0]);
    expect(m.m.positions).toHaveLength(15 * 3);
    expect(m.m.indices).toHaveLength(8 * 6);
    expect(m.colours.slice(0, 3)).toEqual([1, 1, 1]);
    expect(m.colours.slice(-3)).toEqual([0, 0, 0]);
    // One step along: at distance 2, half the force; between the two ends of the scale.
    const far = 1 / Math.hypot(5, 2);
    expect(m.colours[3]).toBeCloseTo((0.5 - far) / (1 - far), 12);
  }),
  bad('v.scalardisplay', [F(WIND), line10, 4], /section must be a rectangle/),
  g('v.dirdisplay', [F(WIND), SECTION, 2], (o) => {
    const m = mesh(o[0]);
    // Two steps along the longer side, one along the shorter.
    expect(m.m.positions).toHaveLength(6 * 3);
    for (let i = 0; i < 6; i++) expect(m.colours.slice(i * 3, i * 3 + 3)).toEqual([1, 0.5, 0.5]);
  }),
  g('v.perpdisplay', [F({ kind: 'vector', a: [0, 0, 0], b: [0, 0, 2] }), SECTION, 2, '#ff0000', '#0000ff'], (o) => expect(mesh(o[0]).colours.slice(0, 3)).toEqual([1, 0, 0])),
  g('v.perpdisplay', [F({ kind: 'vector', a: [0, 0, 0], b: [0, 0, -2] }), SECTION, 2, '#ff0000', '#0000ff'], (o) => expect(mesh(o[0]).colours.slice(0, 3)).toEqual([0, 0, 1])),
  // A field that runs along the rectangle passes through none of it.
  g('v.perpdisplay', [F(WIND), SECTION, 2, '#ff0000', '#0000ff'], (o) => expect(mesh(o[0]).colours.every((c) => c === 0)).toBe(true)),
  g('v.tensordisplay', [F(WIND), SECTION, 4], (o) => {
    expect(list(o[0])).toHaveLength(15);
    expect(lineOf(list(o[0])[0])).toMatchObject({ a: [0, 0, 0], b: [1, 0, 0] });
    expect(lineOf(list(o[0])[14])).toMatchObject({ a: [4, 2, 0], b: [5, 2, 0] });
  }),
  // Where the force is half as strong the line is half as long.
  g('v.tensordisplay', [F({ kind: 'line', a: [-100, -1, 0], b: [100, -1, 0], charge: 1 }), SECTION, 4], (o) => {
    near(lineOf(list(o[0])[0]).b, [0, 1, 0], 9);
    near(lineOf(list(o[0])[5]).b, [0, 1.5, 0], 9);
  }),

  g('v.populategeo', [line10, 5, 1, undefined], (o) => {
    const pts = list(o[0]).map(p);
    expect(pts).toHaveLength(5);
    for (const q of pts) expect(q[1] === 0 && q[2] === 0 && q[0] >= 0 && q[0] <= 10).toBe(true);
    // Evenly: no two of the five closer than a tenth of the line.
    const xs = pts.map((q) => q[0]).sort((a, b) => a - b);
    for (let i = 1; i < 5; i++) expect((xs[i] as number) - (xs[i - 1] as number)).toBeGreaterThan(1);
  }),
  g('v.populategeo', [{ t: 'mesh', m: cube }, 40, 7, undefined], (o) => {
    const pts = list(o[0]).map(p);
    expect(pts).toHaveLength(40);
    for (const q of pts) expect(closestOnMesh(cube, q).distance).toBeLessThan(1e-9);
    let nearest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 40; i++) for (let j = 0; j < i; j++) nearest = Math.min(nearest, dist(pts[i] as Vec3, pts[j] as Vec3));
    // 600 of area among 40 points: each has about 15 to itself.
    expect(nearest).toBeGreaterThan(1.5);
  }),
  // The same seed gives the same points, another seed others; points given beforehand are kept clear of.
  g('v.populategeo', [line10, 3, 1, undefined], async (o) => {
    const again = await import('../../../src/lib/nurbs/graph-fields');
    expect(list(o[0]).map(p)).toEqual(again.spread(again.scatter(line10, 24, 1), 3, []));
    expect(list(o[0]).map(p)).not.toEqual(again.spread(again.scatter(line10, 24, 2), 3, []));
  }),
  g('v.populategeo', [line10, 1, 1, [P(0, 0, 0)]], (o) => expect(p(list(o[0])[0])[0]).toBeGreaterThan(8)),
  bad('v.populategeo', [V(1, 0, 0), 5, 1, undefined], /Points can be spread over/),
  g('v.lineline', [L([0, 0, 0], [5, 0, 0]), L([1, 1, 0], [1, 4, 0])], (o) => expect(o[0]).toEqual({ ...XY })),
  // Two lines that run the same way: the plane through both.
  g('v.lineline', [L([0, 0, 0], [5, 0, 0]), L([0, 0, 2], [5, 0, 2])], (o) => near((o[0] as Plane).z, [0, -1, 0], 12)),
  bad('v.lineline', [L([0, 0, 0], [5, 0, 0]), L([6, 0, 0], [9, 0, 0])], /give no plane/),
  g(
    'v.alignplanes',
    [
      [
        XY,
        { t: 'plane', o: [5, 0, 0], x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1] },
        // This one faces along x: the guide points straight out of it, so it stays as it is.
        { t: 'plane', o: [9, 0, 0], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] },
      ],
      undefined,
    ],
    (o) => {
      const planes = list(o[0]) as Plane[];
      expect(planes[1]).toEqual({ t: 'plane', o: [5, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
      expect(planes[2]?.x).toEqual([0, 1, 0]);
    },
  ),
  g('v.alignplanes', [[XY], { t: 'plane', o: [0, 0, 0], x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1] }], (o) => near((list(o[0])[0] as Plane).x, [0, 1, 0], 12)),
  g('v.barycentric', [P(0, 0), P(6, 0), P(0, 6), 0.5, 0.25, 0.25], (o) => near(p(o[0]), [1.5, 1.5, 0], 12)),
  gt('v.pointgroups', [tree([[0], [P(0, 0), P(1, 0), P(5, 0), P(5.5, 0), P(20, 0), P(2, 0)]]), tree([[0], [1.2]])], (t) => {
    expect(paths(t[0])).toBe('{0}:3 {1}:2 {2}:1');
    expect(t[1]?.map((b) => b.items)).toEqual([[0, 1, 5], [2, 3], [4]]);
  }),
  g('v.pullpoint', [P(3, 4, 5), [P(0, 0, 0), L([0, 0, 0], [10, 0, 0])]], (o) => {
    near(p(o[0]), [3, 0, 0], 12);
    expect(n(o[1])).toBeCloseTo(Math.hypot(4, 5), 12);
  }),
  // A solid is measured on itself.
  gm(
    'v.pullpoint',
    async () => [
      P(20, 5, 5),
      [
        { t: 'brep', b: await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] }) },
        { t: 'mesh', m: boxMesh(WORLD_XY, 2, 2, 2) },
      ],
    ],
    (o) => {
      near(p(o[0]), [10, 5, 5], 9);
      expect(n(o[1])).toBeCloseTo(10, 9);
    },
  ),
  bad('v.pullpoint', [P(0, 0, 0), []], /nothing to pull the point to/),

  g('p.cloud', [[P(0, 0, 0), P(1, 2, 3), { t: 'cloud', p: [4, 5, 6] }]], (o) => expect(o[0]).toEqual({ t: 'cloud', p: [0, 0, 0, 1, 2, 3, 4, 5, 6] })),
  // Colours are kept when everything gathered has them.
  g(
    'p.cloud',
    [
      [
        { t: 'cloud', p: [0, 0, 0], colours: [1, 0, 0] },
        { t: 'mesh', m: { positions: [1, 1, 1], indices: [] }, colours: [0, 1, 0] },
      ],
    ],
    (o) => expect(cloud(o[0]).colours).toEqual([1, 0, 0, 0, 1, 0]),
  ),
  bad('p.cloud', [[5]], /Expected a point cloud/),
  g('v.cloudattr', [{ t: 'cloud', p: [0, 0, 0, 1, 1, 1], colours: [1, 0, 0, 0, 0.5, 0] }, undefined, undefined], (o) => {
    expect(list(o[1]).map(p)).toEqual([
      [0, 0, 0],
      [1, 1, 1],
    ]);
    expect(o[2]).toEqual(['#ff0000', '#008000']);
  }),
  g('v.cloudattr', [{ t: 'cloud', p: [0, 0, 0, 1, 1, 1] }, undefined, ['#00ff00']], (o) => expect(cloud(o[0]).colours).toEqual([0, 1, 0, 0, 1, 0])),
  g('v.cloudattr', [{ t: 'cloud', p: [0, 0, 0] }, [P(7, 8, 9), P(1, 1, 1)], undefined], (o) => expect(cloud(o[0]).p).toEqual([7, 8, 9, 1, 1, 1])),
  bad('v.cloudattr', [{ t: 'cloud', p: [0, 0, 0, 1, 1, 1, 2, 2, 2] }, undefined, ['#ff0000', '#00ff00']], /3 points and 2 colours/),
  g('v.cloudclosest', [{ t: 'cloud', p: [0, 0, 0, 5, 0, 0, 9, 0, 0] }, P(6, 1, 0)], (o) => {
    expect(p(o[0])).toEqual([5, 0, 0]);
    expect(o[1]).toBe(1);
    expect(n(o[2])).toBeCloseTo(Math.SQRT2, 12);
  }),
  g('v.reducecloud', [{ t: 'cloud', p: Array.from({ length: 300 }, (_, i) => (i % 3 === 0 ? i / 3 : 0)), colours: Array.from({ length: 300 }, (_, i) => (i % 3 === 0 ? i / 300 : 0)) }, 10, 4], (o) => {
    const c = cloud(o[0]);
    expect(c.p).toHaveLength(30);
    const xs = c.p.filter((_v, i) => i % 3 === 0);
    // In their order, each with the colour it had.
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(new Set(xs).size).toBe(10);
    for (const [i, x] of xs.entries()) expect(c.colours?.[i * 3]).toBeCloseTo(x / 100, 12);
  }),
  g('v.reducecloud', [{ t: 'cloud', p: [0, 0, 0, 1, 1, 1] }, 5, 1], (o) => expect(cloud(o[0]).p).toHaveLength(6)),
];
