import { describe, expect, it } from 'vitest';
import { planeSurface, type Vec3 } from '../../src/lib/nurbs/core';
import { nearestTriangle } from '../../src/lib/nurbs/nearest';
import { allQuads, type Poly, quadRemeshClosed, quadsOfSurface, rimOf, shrinkWrap, volumeOf } from '../../src/lib/nurbs/remesh';

/** A box from corner to corner as twelve triangles that look outwards. */
function box(lo: Vec3, hi: Vec3): { vertices: Vec3[]; triangles: number[][] } {
  const v: Vec3[] = [];
  for (const z of [lo[2], hi[2]]) for (const y of [lo[1], hi[1]]) for (const x of [lo[0], hi[0]]) v.push([x, y, z]);
  const quads = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ];
  return {
    vertices: v,
    triangles: quads.flatMap(
      ([a, b, c, d]) =>
        [
          [a, b, c],
          [a, c, d],
        ] as number[][],
    ),
  };
}
/** A ball as triangles: rings of latitude between two poles. */
function ball(r: number, rings = 24, sides = 48): { vertices: Vec3[]; triangles: number[][] } {
  const vertices: Vec3[] = [[0, 0, -r]];
  for (let i = 1; i < rings; i++) {
    const lat = -Math.PI / 2 + (Math.PI * i) / rings;
    for (let j = 0; j < sides; j++) vertices.push([r * Math.cos(lat) * Math.cos((2 * Math.PI * j) / sides), r * Math.cos(lat) * Math.sin((2 * Math.PI * j) / sides), r * Math.sin(lat)]);
  }
  vertices.push([0, 0, r]);
  const top = vertices.length - 1;
  const id = (i: number, j: number) => 1 + (i - 1) * sides + (j % sides);
  const triangles: number[][] = [];
  for (let j = 0; j < sides; j++) {
    triangles.push([0, id(1, j + 1), id(1, j)]);
    triangles.push([top, id(rings - 1, j), id(rings - 1, j + 1)]);
    for (let i = 1; i < rings - 1; i++) triangles.push([id(i, j), id(i, j + 1), id(i + 1, j + 1)], [id(i, j), id(i + 1, j + 1), id(i + 1, j)]);
  }
  return { vertices, triangles };
}
const closed = (m: Poly) => expect(rimOf(m)).toEqual({ open: 0, crowded: 0 });
const fourSided = (m: Poly) => expect(m.faces.every((f) => f.length === 4 && new Set(f).size === 4)).toBe(true);

describe('meshes of four-sided faces', () => {
  it('remeshes a box into four-sided faces and keeps its edges and corners exactly', () => {
    const b = box([0, 0, 0], [10, 6, 4]);
    expect(volumeOf({ vertices: b.vertices, faces: b.triangles })).toBeCloseTo(240, 9);
    const m = quadRemeshClosed(b.vertices, b.triangles, 1);
    fourSided(m);
    closed(m);
    // The box itself, not a box with its edges worn round.
    expect(volumeOf(m)).toBeCloseTo(240, 6);
    for (const p of m.vertices) {
      expect(p[0]).toBeGreaterThanOrEqual(-1e-9);
      expect(p[0]).toBeLessThanOrEqual(10 + 1e-9);
      // Every point lies on a side of the box.
      expect(Math.min(Math.abs(p[0]), Math.abs(p[0] - 10), Math.abs(p[1]), Math.abs(p[1] - 6), Math.abs(p[2]), Math.abs(p[2] - 4))).toBeLessThan(1e-9);
    }
    // Its eight corners are among the points.
    for (const corner of b.vertices) expect(m.vertices.some((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1], p[2] - corner[2]) < 1e-9)).toBe(true);
    // About as many faces as its skin holds squares of that size: 2 (60 + 40 + 24) = 248.
    expect(m.faces.length).toBeGreaterThan(200);
    expect(m.faces.length).toBeLessThan(420);
  });

  it('remeshes a ball: closed, all four-sided, on the ball, holding its volume', () => {
    const s = ball(5);
    const exact = volumeOf({ vertices: s.vertices, faces: s.triangles });
    const m = quadRemeshClosed(s.vertices, s.triangles, 0.8);
    fourSided(m);
    closed(m);
    expect(Math.abs(volumeOf(m) - exact) / exact).toBeLessThan(0.02);
    const find = nearestTriangle({ positions: s.vertices.flat(), indices: s.triangles.flat() });
    for (const p of m.vertices) expect(find(p).distance).toBeLessThan(0.15);
    // Its faces look outwards.
    expect(volumeOf(m)).toBeGreaterThan(0);
  });

  it('keeps a hole through a block', () => {
    // A square ring: a block 12 by 12 by 3 with a square hole 4 by 4 through it, made of four bars.
    const bars = [box([0, 0, 0], [12, 4, 3]), box([0, 8, 0], [12, 12, 3]), box([0, 4, 0], [4, 8, 3]), box([8, 4, 0], [12, 8, 3])];
    const vertices = bars.flatMap((b) => b.vertices);
    const triangles = bars.flatMap((b, i) => b.triangles.map((t) => t.map((v) => v + 8 * i)));
    const m = quadRemeshClosed(vertices, triangles, 0.5);
    fourSided(m);
    closed(m);
    // The bars touch: together they hold 12·12·3 less the hole, 384. The walls between them are inside and are not skin.
    expect(volumeOf(m)).toBeCloseTo(384, 4);
    // A ring has as many points and faces as edges: points − edges + faces is 0, not 2 as for a ball.
    const edges = new Set(m.faces.flatMap((f) => f.map((v, i) => [v, f[(i + 1) % 4] as number].sort((a, b) => a - b).join(' '))));
    expect(m.vertices.length - edges.size + m.faces.length).toBe(0);
  });

  it('says so when a shape does not close a space off, or the faces asked for are too small', () => {
    const sheet = {
      vertices: [
        [0, 0, 0],
        [10, 0, 0],
        [10, 10, 0],
        [0, 10, 0],
      ] as Vec3[],
      triangles: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    };
    expect(() => quadRemeshClosed(sheet.vertices, sheet.triangles, 1)).toThrow(/does not close a space off/);
    const b = box([0, 0, 0], [10, 10, 10]);
    expect(() => quadRemeshClosed(b.vertices, b.triangles, 0.001)).toThrow(/ask for larger faces \(0\.\d+ or more\)/);
    expect(() => quadRemeshClosed(b.vertices, b.triangles, 0)).toThrow(/more than nothing/);
  });

  it('wraps two boxes a narrow gap apart in one closed shell drawn onto them', () => {
    const [a, b] = [box([0, 0, 0], [4, 4, 4]), box([4.4, 0, 0], [8.4, 4, 4])];
    const vertices = [...a.vertices, ...b.vertices];
    const triangles = [...a.triangles, ...b.triangles.map((t) => t.map((v) => v + 8))];
    const m = shrinkWrap(vertices, triangles, [], 0.5, 0);
    fourSided(m);
    closed(m);
    // One shell: every face can be reached from the first through shared edges.
    const parent = m.vertices.map((_, i) => i);
    const find = (v: number): number => {
      let root = v;
      while (parent[root] !== root) root = parent[root] as number;
      parent[v] = root;
      return root;
    };
    for (const f of m.faces) for (const v of f) parent[find(v)] = find(f[0] as number);
    expect(new Set(m.vertices.map((_, i) => find(i))).size).toBe(1);
    // It holds the two boxes and the gap between them, near enough: 8.4 · 4 · 4 = 134.4.
    expect(volumeOf(m)).toBeGreaterThan(125);
    expect(volumeOf(m)).toBeLessThan(140);
    const nearest = nearestTriangle({ positions: vertices.flat(), indices: triangles.flat() });
    for (const p of m.vertices) expect(nearest(p).distance).toBeLessThan(1e-9);
  });

  it('wraps a shell a set distance outside a box: the box grown by that distance, with rounded edges', () => {
    const b = box([0, 0, 0], [10, 10, 10]);
    const m = shrinkWrap(b.vertices, b.triangles, [], 0.75, 2);
    fourSided(m);
    closed(m);
    // Grown by 2: 1000 + 600·2 + π·2²·120/4 + 4π·2³/3 = 2610.5.
    expect(Math.abs(volumeOf(m) - 2610.5) / 2610.5).toBeLessThan(0.02);
    const nearest = nearestTriangle({ positions: b.vertices.flat(), indices: b.triangles.flat() });
    for (const p of m.vertices) expect(Math.abs(nearest(p).distance - 2)).toBeLessThan(1e-6);
  });

  it('wraps a cloud of points that has no faces at all, and an open sheet', () => {
    const cloud: Vec3[] = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) cloud.push([i, j, k]);
    const m = shrinkWrap([], [], cloud, 0.5, 1);
    fourSided(m);
    closed(m);
    // A cube 3 across grown by about 1: between the cube grown squarely (125) and the cube itself (27).
    expect(volumeOf(m)).toBeGreaterThan(60);
    expect(volumeOf(m)).toBeLessThan(125);
    const sheet = {
      vertices: [
        [0, 0, 0],
        [10, 0, 0],
        [10, 10, 0],
        [0, 10, 0],
      ] as Vec3[],
      triangles: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    };
    const skin = shrinkWrap(sheet.vertices, sheet.triangles, [], 0.5, 0.5);
    closed(skin);
    // A sheet 10 by 10 grown by half: a slab 1 thick with rounded rims, 100 + 40·π·0.25/2 + a little = about 116.
    expect(volumeOf(skin)).toBeGreaterThan(105);
    expect(volumeOf(skin)).toBeLessThan(125);
    expect(() => shrinkWrap([], [], [], 1, 0)).toThrow(/nothing to wrap/);
    expect(() => shrinkWrap(sheet.vertices, sheet.triangles, [], 50, 0)).toThrow(/larger than the whole shape, which is 10 across/);
    // A single point with a distance is a ball round it.
    const ballRound = shrinkWrap([], [], [[1, 2, 3]], 0.4, 2);
    closed(ballRound);
    expect(Math.abs(volumeOf(ballRound) - (4 / 3) * Math.PI * 8) / ((4 / 3) * Math.PI * 8)).toBeLessThan(0.03);
    for (const p of ballRound.vertices) expect(Math.hypot(p[0] - 1, p[1] - 2, p[2] - 3)).toBeCloseTo(2, 9);
  });

  it('cuts a surface along its own lines, joins one that closes on itself, and leaves three-sided faces at a pole', () => {
    const flat = quadsOfSurface(planeSurface([0, 0, 0], [10, 0, 0], [10, 5, 0], [0, 5, 0]), 1);
    expect([flat.vertices.length, flat.faces.length]).toEqual([66, 50]);
    fourSided(flat);
    expect(rimOf(flat).open).toBe(30);
    // A cone surface: a line from a point on a circle to the tip, swept round. Degree 1 by 1 over nine points round.
    const round = 16;
    const points = [
      Array.from({ length: round + 1 }, (_, i) => [3 * Math.cos((2 * Math.PI * i) / round), 3 * Math.sin((2 * Math.PI * i) / round), 0] as Vec3),
      Array.from({ length: round + 1 }, () => [0, 0, 6] as Vec3),
    ];
    const cone = {
      degreeU: 1,
      degreeV: 1,
      knotsU: [0, 0, 1, 1],
      knotsV: [0, ...Array.from({ length: round + 1 }, (_, i) => i), round],
      points,
      weights: points.map((row) => row.map(() => 1)),
    };
    const m = quadsOfSurface(cone, 1.2);
    // Closed round: its only open edges are its foot. At its tip the faces are three-sided.
    expect(m.faces.some((f) => f.length === 3)).toBe(true);
    expect(m.faces.every((f) => f.length === 3 || f.length === 4)).toBe(true);
    const rim = rimOf(m);
    expect(rim.crowded).toBe(0);
    expect(rim.open).toBe(m.faces.filter((f) => f.length === 3).length);
  });

  it('cuts every face from its middle into four-sided ones, leaving the shape as it is', () => {
    const b = box([0, 0, 0], [2, 3, 4]);
    const m = allQuads({ vertices: b.vertices, faces: b.triangles });
    fourSided(m);
    closed(m);
    expect(m.faces).toHaveLength(36);
    expect(volumeOf(m)).toBeCloseTo(24, 9);
    // A five-sided face gives five.
    const five = allQuads({
      vertices: [
        [0, 0, 0],
        [2, 0, 0],
        [3, 2, 0],
        [1, 3, 0],
        [-1, 2, 0],
      ],
      faces: [[0, 1, 2, 3, 4]],
    });
    expect(five.faces).toHaveLength(5);
    fourSided(five);
  });
});
