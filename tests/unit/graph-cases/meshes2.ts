/** Cases for graph-meshes2.ts: faces and colours, meshes made anew, space shared out among points, metaballs, cracks and domes, light and shade. */
import { expect } from 'vitest';
import { cross, curveLength, dist, dot, length, planeSurface, polyline, sub, type Vec3 } from '../../../src/lib/nurbs/core';
import type { Value } from '../../../src/lib/nurbs/graph';
import { boxMesh, icoSphere, isClosedMesh, meshArea, meshVolume, type TriMesh, vertices, weld } from '../../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { bad, C, crvOf, DOM, type GCase, g, gm, gt, lineOf, list, NULLV, near, P, p, paths, S, tree, V, vec, XY } from './kit';

type MeshV = { t: 'mesh'; m: TriMesh; colours?: number[]; faces?: number[][] };
const meshV = (v: unknown): MeshV => {
  expect((v as { t?: string }).t).toBe('mesh');
  return v as MeshV;
};
const shape = (v: unknown): OcShape => {
  expect((v as { t?: string }).t).toBe('brep');
  return (v as { b: OcShape }).b;
};
const brepV = (b: OcShape): Value => ({ t: 'brep', b });
const F = (...v: number[]): Value => ({ t: 'face', v });
const cube: TriMesh = weld(boxMesh(WORLD_XY, 10, 10, 10), 1e-9);
const CUBE: Value = { t: 'mesh', m: cube };
/** A square of two triangles, and the same as one face of four corners. */
const FLAT: Value = { t: 'mesh', m: { positions: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0], indices: [0, 1, 2, 0, 2, 3] } };
const QUAD = { ...(FLAT as MeshV), faces: [[0, 1, 2, 3]] } as Value;
const RECT = (x: number, y: number) =>
  C(
    polyline([
      [0, 0, 0],
      [x, 0, 0],
      [x, y, 0],
      [0, y, 0],
      [0, 0, 0],
    ]),
  );
const BOX = (a: number, b: number): Value => ({ t: 'box', plane: XY, x: { a, b }, y: { a, b }, z: { a, b } });
const box10 = () => occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
/** A cube of two of side 1, each side a sheet of its own corners. */
const LOOSE: Value = (() => {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [o, x, y] of [
    [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ],
    [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  ] as [number[], number[], number[]][]) {
    const n = positions.length / 3;
    const at = (a: number, b: number) => [0, 1, 2].map((k) => (o[k] as number) + a * (x[k] as number) + b * (y[k] as number));
    positions.push(...at(0, 0), ...at(1, 0), ...at(1, 1), ...at(0, 1));
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  return { t: 'mesh', m: { positions, indices } };
})();
const ballOf = (r: number) => occt<OcShape>('sphere', { center: [0, 0, 0], radius: r });
/** Longest and shortest edge of a mesh. */
const edgeRange = (m: TriMesh): [number, number] => {
  const v = vertices(m);
  let [lo, hi] = [Number.POSITIVE_INFINITY, 0];
  for (let f = 0; f < m.indices.length; f += 3)
    for (let k = 0; k < 3; k++) {
      const d = dist(v[m.indices[f + k] as number] as Vec3, v[m.indices[f + ((k + 1) % 3)] as number] as Vec3);
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
  return [lo, hi];
};
/** Points of a grid of 3 by 3 by 3, ten apart. */
const GRID = Array.from({ length: 27 }, (_, i) => P((i % 3) * 10, (Math.floor(i / 3) % 3) * 10, Math.floor(i / 9) * 10));
const ringArea = (pts: readonly Vec3[]) => {
  let a: Vec3 = [0, 0, 0];
  for (let i = 1; i + 1 < pts.length; i++) {
    const c = cross(sub(pts[i] as Vec3, pts[0] as Vec3), sub(pts[i + 1] as Vec3, pts[0] as Vec3));
    a = [a[0] + c[0] / 2, a[1] + c[1] / 2, a[2] + c[2] / 2];
  }
  return length(a);
};

export const MESH2_CASES: readonly GCase[] = [
  g('h.deface', [F(4, 5, 6)], (o) => expect(o).toEqual([4, 5, 6, NULLV])),
  g('h.deface', ['Q{1;2;3;4}'], (o) => expect(o).toEqual([1, 2, 3, 4])),
  bad('h.deface', [7], /Expected a mesh face/),
  g('h.tri', [2, 1, 0], (o) => expect(o[0]).toEqual(F(2, 1, 0))),
  g('h.quad', [0, 1, 2, 3], (o) => expect(o[0]).toEqual(F(0, 1, 2, 3))),
  // Construct Mesh takes faces of three and four corners together, plain numbers in threes, and colours.
  g('h.construct', [[P(0, 0), P(10, 0), P(10, 10), P(0, 10), P(5, 15)], [F(0, 1, 2, 3), F(3, 2, 4)], []], (o) => {
    expect(meshV(o[0]).faces).toEqual([
      [0, 1, 2, 3],
      [3, 2, 4],
    ]);
    expect(meshArea(meshV(o[0]).m)).toBeCloseTo(125, 9);
  }),
  g(
    'h.construct',
    [
      [P(0, 0), P(10, 0), P(10, 10)],
      [0, 1, 2],
      ['#ff0000', '#0000ff'],
    ],
    (o) => {
      expect(meshV(o[0]).m.indices).toEqual([0, 1, 2]);
      expect(meshV(o[0]).colours).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 1]);
    },
  ),
  bad('h.construct', [[P(0, 0), P(10, 0), P(10, 10)], [F(0, 1, 7)], []], /three corner numbers for every triangle/),
  g('h.de', [QUAD], (o) => {
    expect(list(o[1])).toEqual([F(0, 1, 2, 3)]);
    expect(list(o[0])).toHaveLength(4);
    expect(o[2]).toEqual([]);
    for (const v of list(o[3])) near(vec(v), [0, 0, 1], 12);
  }),
  // An equal-sided triangle has a ratio of 1; a right-angled one of 3, 4, 5 has a circle of 2.5 round it and one of 1 in it.
  g('h.facecircles', [{ t: 'mesh', m: { positions: [0, 0, 0, 1, 0, 0, 0.5, Math.sqrt(3) / 2, 0, 0, 0, 5, 3, 0, 5, 0, 4, 5], indices: [0, 1, 2, 3, 4, 5] } }], (o) => {
    near(o[1] as number[], [1, 1.25], 9);
    expect(curveLength(crvOf(list(o[0])[1]))).toBeCloseTo(5 * Math.PI, 6);
  }),
  // The place Mesh Closest Point gives is the place Mesh Eval reads.
  g('h.closest', [P(4, 3, 9), FLAT], (o) => {
    near(p(o[0]), [4, 3, 0], 12);
    expect(o.slice(1, 3)).toEqual([0, 9]);
    expect(o[3]).toBe('0[0.6;0.1;0.3]');
  }),
  g('h.eval', [{ ...(FLAT as MeshV), colours: [1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1] } as Value, '0[0.6;0.1;0.3]'], (o) => {
    near(p(o[0]), [4, 3, 0], 12);
    near(vec(o[1]), [0, 0, 1], 12);
    expect(o[2]).toBe('#991a4d');
  }),
  g('h.eval', [CUBE, '0[1;0;0]'], (o) => expect(o[2]).toEqual(NULLV)),
  bad('h.eval', [CUBE, '99[1;0;0]'], /there is no triangle 99/),
  bad('h.eval', [CUBE, 'here'], /Expected a place on a mesh/),

  g('h.colours', [QUAD, ['#ff0000', '#00ff00']], (o) => {
    expect(meshV(o[0]).colours).toEqual([1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0]);
    expect(meshV(o[0]).faces).toEqual([[0, 1, 2, 3]]);
  }),
  bad('h.colours', [QUAD, []], /no colours/),
  // A corner on a coloured point takes its colour; the middle of two points half of each.
  g('h.spray', [FLAT, [P(0, 0), P(10, 10)], ['#ff0000', '#0000ff']], (o) => {
    const c = meshV(o[0]).colours as number[];
    near(c.slice(0, 3), [1, 0, 0], 6);
    near(c.slice(3, 6), [0.5, 0, 0.5], 9);
    near(c.slice(6, 9), [0, 0, 1], 6);
  }),
  g('h.sphereex', [XY, 5, 8], (o) => {
    const m = meshV(o[0]);
    expect(m.faces).toHaveLength(6 * 64);
    expect(isClosedMesh(m.m)).toBe(true);
    for (const v of vertices(m.m)) expect(length(v)).toBeCloseTo(5, 9);
    // It faces outwards and holds nearly as much as the ball.
    expect(meshVolume(m.m).volume / ((4 / 3) * Math.PI * 125)).toBeGreaterThan(0.95);
  }),

  gt('h.octree', [tree([[0], [P(0, 0, 0), P(10, 10, 10), P(9, 9, 9), P(0, 10, 0)]]), tree([[0], [true]]), tree([[0], [1]])], (t) => {
    // The two near one corner need a box each; no box holds more than one.
    expect(t[0]?.[0]?.items).toHaveLength(4);
    expect(t[1]?.every((b) => b.items.length === 1)).toBe(true);
    const first = t[0]?.[0]?.items[0] as { x: { a: number; b: number } };
    expect([first.x.a, first.x.b]).toEqual([0, 5]);
  }),
  gt('h.octree', [tree([[0], GRID]), tree([[0], [true]]), tree([[0], [30]])], (t) => expect(paths(t[1])).toBe('{0}:27')),
  gt('h.quadtree', [tree([[0], [P(0, 0), P(8, 0), P(8, 4), P(1, 1)]]), tree([[0], [XY]]), tree([[0], [false]]), tree([[0], [2]])], (t) => {
    // Without Square the first rectangle is 8 by 4: cut once, its four parts hold 2, 1 and 1.
    expect(t[1]?.map((b) => b.items.length)).toEqual([2, 1, 1]);
    expect(ringArea(crvOf(t[0]?.[0]?.items[0]).points.slice(0, 4) as Vec3[])).toBeCloseTo(8, 9);
  }),
  gt('h.prox3', [tree([[0], [P(0, 0), P(1, 0), P(3, 0), P(10, 0)]]), tree([[0], [2]])], (t) => {
    expect(t[1]?.map((b) => b.items)).toEqual([
      [1, 2],
      [0, 2],
      [1, 0],
      [2, 1],
    ]);
    expect(lineOf(t[0]?.[3]?.items[0])).toMatchObject({ a: [10, 0, 0], b: [3, 0, 0] });
  }),
  // Only those between a least and a most distance.
  gt('h.prox3', [tree([[0], [P(0, 0), P(1, 0), P(3, 0), P(10, 0)]]), tree([[0], [5]]), tree([[0], [1.5]]), tree([[0], [7]])], (t) =>
    expect(t[1]?.map((b) => b.items)).toEqual([[2], [2], [1, 0, 3], [2]]),
  ),
  // Seen from above, height does not count: the point high over the first is its nearest.
  gt('h.prox2', [tree([[0], [P(0, 0, 0), P(0.1, 0, 50), P(1, 0, 0)]]), tree([[0], [XY]]), tree([[0], [1]])], (t) => expect(t[1]?.[0]?.items).toEqual([1])),

  // The middle of a grid of points ten apart has a cube of ten for its cell, the only one that does not reach the box.
  g('h.voronoi3', [GRID, BOX(-5, 25)], (o) => {
    const cells = list(o[0]).map(shape);
    expect(cells).toHaveLength(27);
    for (const c of cells) {
      expect(c.solid).toBe(true);
      expect(c.volume).toBeCloseTo(1000, 5);
    }
    expect(
      list(o[1])
        .map((b, i) => (b ? -1 : i))
        .filter((i) => i >= 0),
    ).toEqual([13]);
  }),
  // The cells of points strewn anyhow fill the box and no more.
  g('h.voronoi3', [[P(1, 2, 3), P(7, 3, 8), P(4, 8, 2), P(9, 9, 9), P(2, 6, 7), P(8, 1, 1)], BOX(0, 10)], (o) => {
    expect(
      list(o[0])
        .map(shape)
        .reduce((s, c) => s + c.volume, 0),
    ).toBeCloseTo(1000, 5);
    expect(
      list(o[0])
        .map(shape)
        .every((c) => c.solid),
    ).toBe(true);
  }),
  g('h.voronoicell', [P(0, 0, 0), [P(4, 0, 0), P(-4, 0, 0), P(0, 4, 0), P(0, -4, 0), P(0, 0, 4), P(0, 0, -4)], BOX(-10, 10)], (o) => expect(shape(o[0]).volume).toBeCloseTo(64, 6)),
  g('h.vorogroups', [RECT(10, 10), [P(2.5, 5), P(7.5, 5)], [P(2, 2), P(2, 8), P(8, 5)], []], (o) => {
    const [first, second] = [list(o[0]).map(crvOf), list(o[1]).map(crvOf)];
    expect(first.map((c) => ringArea(c.points.slice(0, -1) as Vec3[]))).toEqual([50, 50]);
    // The left cell is cut in two, the right one goes whole to its one point.
    near(
      second.map((c) => ringArea(c.points.slice(0, -1) as Vec3[])),
      [25, 25, 50],
      9,
    );
    expect(o[2]).toEqual([]);
  }),
  bad(
    'h.vorogroups',
    [
      C(
        polyline([
          [0, 0, 0],
          [10, 0, 0],
          [4, 4, 0],
          [0, 10, 0],
          [0, 0, 0],
        ]),
      ),
      [P(1, 1)],
      [],
      [],
    ],
    /corner that turns inwards/,
  ),

  // One point alone: a circle whose radius is one over the root of the threshold.
  g('h.metaballt', [[P(3, 4, 0)], XY, 0.25, 0.2], (o) => {
    const c = list(o[0]).map(crvOf);
    expect(c).toHaveLength(1);
    for (const q of c[0]?.points ?? []) expect(dist(q as Vec3, [3, 4, 0])).toBeCloseTo(2, 8);
    expect(c[0]?.points[0]).toEqual(c[0]?.points[c[0].points.length - 1]);
  }),
  // Two points far apart are two drops; drawn together they are one.
  g('h.metaballt', [[P(0, 0), P(10, 0)], XY, 1, 0.1], (o) => expect(list(o[0])).toHaveLength(2)),
  g('h.metaballt', [[P(0, 0), P(2.2, 0)], XY, 1, 0.1], (o) => expect(list(o[0])).toHaveLength(1)),
  bad('h.metaballt', [[P(0, 0)], XY, 0, 0.1], /threshold must be more than nought/),
  // Through a point: the curve passes there.
  g('h.metaball', [[P(0, 0), P(3, 0)], XY, P(1.5, 1, 0), 0.05], (o) => {
    const pts = list(o[0]).flatMap((c) => crvOf(c).points);
    expect(Math.min(...pts.map((q) => dist(q as Vec3, [1.5, 1, 0])))).toBeLessThan(0.05);
  }),
  // Four times the charge, twice the radius; a second point that pushes back dents the drop on its side.
  g('h.metaballc', [[P(0, 0)], [4], XY, 1, 0.1], (o) => expect(dist(crvOf(list(o[0])[0]).points[0] as Vec3, [0, 0, 0])).toBeCloseTo(2, 8)),
  g('h.metaballc', [[P(0, 0), P(4, 0)], [4, -1], XY, 1, 0.1], (o) => {
    const pts = crvOf(list(o[0])[0]).points;
    const right = Math.max(...pts.map((q) => q[0]));
    const left = -Math.min(...pts.map((q) => q[0]));
    expect(left).toBeGreaterThan(right + 0.1);
  }),
  // The first line takes the angle given; every line ends on another or on the border; the same seed gives the same lines.
  g('h.substrate', [RECT(20, 10), 40, [0], 0.1, 3], async (o) => {
    const lines = list(o[0]).map(lineOf);
    expect(lines).toHaveLength(40);
    expect((lines[0] as { a: Vec3; b: Vec3 }).a[1]).toBeCloseTo((lines[0] as { a: Vec3; b: Vec3 }).b[1], 9);
    expect(Math.abs((lines[0] as { a: Vec3; b: Vec3 }).b[0] - (lines[0] as { a: Vec3; b: Vec3 }).a[0])).toBeCloseTo(20, 9);
    for (const l of lines) for (const q of [l.a, l.b]) expect(q[0] > -1e-6 && q[0] < 20 + 1e-6 && q[1] > -1e-6 && q[1] < 10 + 1e-6).toBe(true);
    const on = (q: Vec3, l: { a: Vec3; b: Vec3 }) => {
      const d = sub(l.b, l.a);
      const t = Math.max(0, Math.min(1, dot(sub(q, l.a), d) / dot(d, d)));
      return dist(q, [l.a[0] + d[0] * t, l.a[1] + d[1] * t, 0]) < 1e-6;
    };
    const walls = [
      [0, 0, 20, 0],
      [20, 0, 20, 10],
      [20, 10, 0, 10],
      [0, 10, 0, 0],
    ].map(([a, b, c, d]) => ({ a: [a, b, 0] as Vec3, b: [c, d, 0] as Vec3 }));
    lines.forEach((l, i) => {
      for (const q of [l.a, l.b]) expect([...walls, ...lines.filter((_, k) => k !== i)].some((m) => on(q, m))).toBe(true);
    });
  }),
  bad(
    'h.substrate',
    [
      C(
        polyline([
          [0, 0, 0],
          [1, 0, 0],
          [1, 1, 0],
        ]),
      ),
      5,
      [],
      0.1,
      1,
    ],
    /border must be closed/,
  ),
  // Facets at the ends of the three axes of a ball are a cube round it.
  g('h.facetdome', [[P(2, 0, 0), P(-2, 0, 0), P(0, 2, 0), P(0, -2, 0), P(0, 0, 2), P(0, 0, -2)], undefined, undefined], (o) => {
    expect(list(o[0])).toHaveLength(6);
    expect(shape(o[1]).solid).toBe(true);
    expect(shape(o[1]).volume).toBeCloseTo(64, 6);
  }),
  // Half a dome in a box that starts at the ground is open below.
  g('h.facetdome', [[P(2, 0, 0), P(-2, 0, 0), P(0, 2, 0), P(0, -2, 0), P(0, 0, 2)], { t: 'box', plane: XY, x: { a: -9, b: 9 }, y: { a: -9, b: 9 }, z: { a: 0, b: 9 } }, undefined], (o) => {
    expect(shape(o[1]).solid).toBe(false);
    expect(shape(o[1]).area).toBeCloseTo(16 + 4 * 8, 6);
  }),

  g('h.quadsettings', [500, 0], (o) => expect(o[0]).toBe('quads:count=500;size=0')),
  // A flat sheet of 10 by 10 in faces of 1: a hundred of them.
  g('h.quadremesh', [S(planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0])), 'quads:count=1;size=1'], (o) => {
    expect(meshV(o[0]).faces).toHaveLength(100);
    expect(meshArea(meshV(o[0]).m)).toBeCloseTo(100, 9);
  }),
  // A closed shape: every face four-sided, the skin closed, about as many faces as asked for.
  gm(
    'h.quadremesh',
    async () => [brepV(await box10()), 'quads:count=600;size=0'],
    (o) => {
      const m = meshV(o[0]);
      expect(m.faces?.every((f) => f.length === 4)).toBe(true);
      expect(isClosedMesh(m.m)).toBe(true);
      expect(Math.abs((m.faces?.length ?? 0) - 600)).toBeLessThan(200);
      expect(meshVolume(m.m).volume).toBeCloseTo(1000, 0);
    },
  ),
  // An open one: four-sided faces about the size asked for, and no less of it than there was.
  g('h.quadremesh', [FLAT, 'quads:count=1;size=1'], (o) => {
    const m = meshV(o[0]);
    expect(m.faces?.every((f) => f.length === 4)).toBe(true);
    expect(meshArea(m.m)).toBeCloseTo(100, 6);
    const average = meshArea(m.m) / (m.faces?.length ?? 1);
    expect(average).toBeGreaterThan(0.3);
    expect(average).toBeLessThan(2.5);
  }),
  bad('h.quadremesh', [FLAT, 'many please'], /come from the Quad Remesh Settings/),
  gm(
    'h.shrinkwrap',
    async () => [[brepV(await box10()), P(5, 5, 5)], 1, 0.5, 0],
    (o) => {
      const m = meshV(o[0]);
      expect(isClosedMesh(m.m)).toBe(true);
      // Half a unit outside a box of ten: between the box and one of eleven.
      expect(meshVolume(m.m).volume).toBeGreaterThan(1000);
      expect(meshVolume(m.m).volume).toBeLessThan(1331);
    },
  ),
  // Smoothing rounds it off: it holds less.
  gm(
    'h.shrinkwrap',
    async () => [[brepV(await box10())], 1, 0.5, 10],
    (o) => expect(meshVolume(meshV(o[0]).m).volume).toBeLessThan(1230),
  ),
  // A ball of rough triangles made again: edges close to the length asked for, closed, and as large.
  g('h.triremesh', [{ t: 'mesh', m: icoSphere(WORLD_XY, 5, 3) }, 1, 10, 0.5], (o) => {
    const m = meshV(o[0]).m;
    expect(isClosedMesh(m)).toBe(true);
    const [lo, hi] = edgeRange(m);
    expect(lo).toBeGreaterThan(0.5);
    expect(hi).toBeLessThan(1.5);
    expect(meshVolume(m).volume / meshVolume(icoSphere(WORLD_XY, 5, 3)).volume).toBeCloseTo(1, 1);
    // The dual has a face for each corner, most of six sides.
    const d = meshV(o[1]);
    expect(d.faces).toHaveLength(m.positions.length / 3);
    expect((d.faces ?? []).filter((f) => f.length === 6).length / (d.faces?.length ?? 1)).toBeGreaterThan(0.6);
  }),
  // The sharp edges of a cube stay: it holds exactly as much as before, and its corners are still there.
  g('h.triremesh', [CUBE, 2, 8, 0.5], (o) => {
    const m = meshV(o[0]).m;
    expect(isClosedMesh(m)).toBe(true);
    expect(meshVolume(m).volume).toBeCloseTo(1000, 6);
    expect(edgeRange(m)[1]).toBeLessThan(3.5);
    expect(vertices(m).filter((v) => v.every((x) => Math.abs(Math.abs(x) - 5) < 1e-9 || Math.abs(x) < 1e-9 || Math.abs(x - 10) < 1e-9)).length).toBeGreaterThanOrEqual(8);
  }),
  bad('h.triremesh', [CUBE, 0, 8, 0.5], /must be more than nought/),

  g('h.setcustom', [0.1, 0.2, 0.5, 2], (o) => expect(o[0]).toBe('mesh:distance=0.1;relative=0.002;angle=0.2;min=0.5;max=2')),
  g('h.setquality', [], (o) => expect(String(o[0])).toMatch(/^mesh:distance=0;relative=0\.00025;/)),
  g('h.setspeed', [], (o) => expect(String(o[0])).toMatch(/^mesh:distance=0;relative=0\.01;/)),
  // Mesh Brep reads them: a quality mesh of a ball has many more triangles than a quick one, and no edge is longer than the longest allowed.
  gm(
    'h.brep',
    async () => [brepV(await ballOf(5)), 0.05, 'mesh:distance=0;relative=0.01;angle=0.5235987755982988;min=0;max=0'],
    async (o) => {
      const quick = meshV(o[0]).m.indices.length;
      const { meshedBy, meshSettings } = await import('../../../src/lib/nurbs/graph-geo');
      const fine = await meshedBy(await ballOf(5), meshSettings('mesh:distance=0;relative=0.00025;angle=0.08726646259971647;min=0;max=0'), {
        occt: (op: string, a: Record<string, unknown>) => occt(op, a),
      } as never);
      expect(fine.indices.length).toBeGreaterThan(quick * 4);
    },
  ),
  gm(
    'h.brep',
    async () => [brepV(await box10()), 0.05, 'mesh:distance=0.1;relative=0.002;angle=0;min=0;max=3'],
    (o) => {
      expect(edgeRange(meshV(o[0]).m)[1]).toBeLessThanOrEqual(3 + 1e-9);
      expect(isClosedMesh(meshV(o[0]).m)).toBe(true);
    },
  ),
  bad('h.brep', [brepV({ brep: '', mesh: { vertices: [], normals: [], triangles: [], edges: [] }, volume: 0, area: 0, solid: true }), 0.05, 'fine'], /come from one of the Settings components/),
  gm(
    'h.simple',
    async () => [brepV(await box10())],
    (o) => {
      const m = meshV(o[0]);
      expect(m.faces).toHaveLength(6);
      expect(m.m.positions).toHaveLength(24);
      expect(meshVolume(m.m).volume).toBeCloseTo(1000, 9);
    },
  ),
  // An L: two of its faces have six corners and become four triangles each; six are four-sided.
  gm(
    'h.simple',
    async () => [brepV(await occt<OcShape>('boolean', { a: (await box10()).brep, b: [(await occt<OcShape>('box', { min: [5, 5, -1], max: [11, 11, 11] })).brep], kind: 'difference' }))],
    (o) => {
      const m = meshV(o[0]);
      expect(m.faces?.filter((f) => f.length === 4)).toHaveLength(6);
      expect(m.faces?.filter((f) => f.length === 3)).toHaveLength(8);
      expect(meshVolume(m.m).volume).toBeCloseTo(750, 9);
    },
  ),
  gm(
    'h.simple',
    async () => [brepV(await ballOf(2))],
    () => undefined,
    { fails: /takes flat faces with straight edges/ },
  ),
  g('h.blur', [{ ...(FLAT as MeshV), colours: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } as Value, 1], (o) => {
    // The first corner has three neighbours (its diagonal among them), the second two.
    near(meshV(o[0]).colours?.filter((_c, i) => i % 3 === 0) as number[], [1 / 4, 1 / 3, 1 / 4, 1 / 3], 12);
  }),
  bad('h.blur', [FLAT, 1], /no colours to blur/),
  g('h.cullverts', [QUAD, [true, true, true, false], false], (o) => expect(meshV(o[0]).m.indices).toEqual([])),
  g('h.cullverts', [QUAD, [true, true, true, false], true], (o) => {
    expect(meshV(o[0]).m.indices).toEqual([0, 1, 2]);
    expect(meshV(o[0]).m.positions).toHaveLength(9);
  }),
  g('h.delfaces', [CUBE, [0, 1]], (o) => {
    expect(meshV(o[0]).m.indices).toHaveLength(30);
    expect(isClosedMesh(meshV(o[0]).m)).toBe(false);
  }),
  // A corner left with no face goes too, and colours stay with their corners.
  g('h.delfaces', [{ ...(FLAT as MeshV), colours: [1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1] } as Value, [0]], (o) => {
    expect(meshV(o[0]).m.positions).toEqual([0, 0, 0, 10, 10, 0, 0, 10, 0]);
    expect(meshV(o[0]).colours).toEqual([1, 0, 0, 0, 0, 1, 1, 1, 1]);
  }),
  g('h.delverts', [FLAT, [1], false], (o) => expect(meshV(o[0]).m.indices).toEqual([0, 1, 2])),
  // Straight down, a cube throws a square; slanting, a longer shadow.
  g('h.shadow', [CUBE, V(0, 0, -1), XY], (o) => {
    const rings = list(o[0]).map(crvOf);
    expect(rings).toHaveLength(1);
    expect(rings[0]?.points).toHaveLength(5);
    expect(ringArea(rings[0]?.points.slice(0, -1) as Vec3[])).toBeCloseTo(100, 4);
  }),
  g('h.shadow', [CUBE, V(1, 0, -1), XY], (o) => expect(ringArea(crvOf(list(o[0])[0]).points.slice(0, -1) as Vec3[])).toBeCloseTo(200, 3)),
  // A ball throws a round one, a slanting light an oval.
  g('h.shadow', [{ t: 'mesh', m: icoSphere(WORLD_XY, 5, 3) }, V(0, 0, -1), XY], (o) => {
    expect(list(o[0])).toHaveLength(1);
    expect(ringArea(crvOf(list(o[0])[0]).points.slice(0, -1) as Vec3[]) / (Math.PI * 25)).toBeCloseTo(1, 1);
  }),
  // A frame of four blocks round a hole: an outline and a hole.
  g(
    'h.shadow',
    [
      {
        t: 'mesh',
        m: (() => {
          const ringOf4: TriMesh[] = [
            boxMesh({ ...WORLD_XY, o: [0, 0, 0] }, 10, 2, 1),
            boxMesh({ ...WORLD_XY, o: [0, 8, 0] }, 10, 2, 1),
            boxMesh({ ...WORLD_XY, o: [0, 2, 0] }, 2, 6, 1),
            boxMesh({ ...WORLD_XY, o: [8, 2, 0] }, 2, 6, 1),
          ];
          const positions: number[] = [];
          const indices: number[] = [];
          for (const m of ringOf4) {
            const base = positions.length / 3;
            positions.push(...m.positions);
            indices.push(...m.indices.map((i) => i + base));
          }
          return { positions, indices };
        })(),
      },
      V(0, 0, -1),
      XY,
    ],
    (o) => {
      const areas = list(o[0])
        .map((c) => ringArea(crvOf(c).points.slice(0, -1) as Vec3[]))
        .sort((x, y) => x - y);
      expect(areas).toHaveLength(2);
      near(areas, [36, 100], 3);
    },
  ),
  bad('h.shadow', [CUBE, V(1, 0, 0), XY], /runs level with the plane/),
  g('h.splitplane', [CUBE, { t: 'plane', o: vertices(cube).reduce<Vec3>((s, v) => [s[0] + v[0] / 8, s[1] + v[1] / 8, s[2] + v[2] / 8], [0, 0, 0]), x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }], (o) => {
    // Each half keeps one side and half of the four others.
    expect(meshArea(meshV(o[0]).m)).toBeCloseTo(300, 9);
    expect(meshArea(meshV(o[1]).m)).toBeCloseTo(300, 9);
    expect(Math.min(...vertices(meshV(o[0]).m).map((v) => v[2]))).toBeCloseTo(Math.max(...vertices(meshV(o[1]).m).map((v) => v[2])), 9);
  }),
  g('h.splitplane', [CUBE, { t: 'plane', o: [0, 0, 100], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }], (o) => expect(o[0]).toEqual(NULLV)),
  g('h.align', [{ t: 'mesh', m: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1.002, 0, 0, 0, 1, 0, 1, 1, 0], indices: [0, 1, 2, 3, 5, 4] } }, 0.01], (o) => {
    const v = vertices(meshV(o[0]).m);
    expect(v).toHaveLength(6);
    expect(v[1]).toEqual(v[3]);
    expect(v[1]?.[0]).toBeCloseTo(1.001, 12);
    expect(o[1]).toBe(2);
  }),
  // A cube of six loose sheets: welded at a right angle it is one skin of 8 corners, below it stays as it was.
  g('h.weld', [LOOSE, Math.PI / 2], (o) => expect(meshV(o[0]).m.positions).toHaveLength(24)),
  g('h.weld', [LOOSE, 1], (o) => expect(meshV(o[0]).m.positions).toHaveLength(72)),
  g('h.quadrangulate', [CUBE, 0.03, 0], (o) => {
    expect(o[1]).toBe(6);
    expect(meshV(o[0]).faces).toHaveLength(6);
  }),
  g('h.triangulate', [QUAD], (o) => {
    expect(o[1]).toBe(1);
    expect(meshV(o[0]).faces).toBeUndefined();
    expect(meshV(o[0]).m.indices).toHaveLength(6);
  }),
  // Light straight down on a flat square: all of it; slanting by 60 degrees, half; from below, none.
  g('h.exposure', [FLAT, [V(0, 0, -1)], [2], true], (o) => {
    expect(o[0]).toEqual([2, 2, 2, 2]);
    expect(o[1]).toEqual(DOM(2, 2));
  }),
  g('h.exposure', [FLAT, [V(Math.sqrt(3) / 2, 0, -0.5)], [], true], (o) => near(o[0] as number[], [0.5, 0.5, 0.5, 0.5], 9)),
  g('h.exposure', [FLAT, [V(0, 0, 1)], [], true], (o) => expect(o[0]).toEqual([0, 0, 0, 0])),
  // A square with a larger roof over it is in the dark; the roof is not.
  g('h.exposure', [{ t: 'mesh', m: { positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, -5, -5, 3, 9, -5, 3, 9, 9, 3], indices: [0, 1, 2, 3, 4, 5] } }, [V(0, 0, -1)], [], false], (o) =>
    expect(o[0]).toEqual([0, 0, 0, 1, 1, 1]),
  ),
  // From the middle of a floor under half a roof: up is blocked for one, open for the other.
  gt(
    'h.occlusion',
    [tree([[0], [P(0.5, 0.5, 0), P(50, 0, 0)]]), tree([[0], [{ t: 'mesh', m: { positions: [-5, -5, 3, 9, -5, 3, 9, 9, 3], indices: [0, 1, 2] } }]]), tree([[0], [V(0, 0, 1), V(0, 0, -1)]])],
    (t) => {
      expect(t[0]?.[0]?.items).toEqual([1, 0]);
      expect(t[1]?.map((b) => b.items)).toEqual([
        [true, false],
        [false, false],
      ]);
    },
  ),
];
