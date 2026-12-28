import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/lib/nurbs/core';
import { distortion, flattenPiece, lift, locate, pieces, type UV, unwrapToSquare, upright } from '../../src/lib/nurbs/flatten';

/** A grid of nu by nv squares, each two triangles, with every vertex placed by a rule. */
function grid(nu: number, nv: number, at: (u: number, v: number) => Vec3): { vertices: Vec3[]; triangles: number[][] } {
  const vertices: Vec3[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) vertices.push(at(i / nu, j / nv));
  const triangles: number[][] = [];
  const id = (i: number, j: number) => i * (nv + 1) + j;
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      triangles.push([id(i, j), id(i + 1, j), id(i + 1, j + 1)], [id(i, j), id(i + 1, j + 1), id(i, j + 1)]);
    }
  return { vertices, triangles };
}

describe('laying meshes out flat', () => {
  it('lays a flat sheet out as it is, wherever it lies in space', () => {
    // A sheet 30 by 20, tilted and turned.
    const m = grid(6, 4, (u, v) => [3 + 30 * u * 0.6 - 20 * v * 0.8, 1 + 30 * u * 0.8 * 0.6 + 20 * v * 0.6 * 0.6, 5 + 30 * u * 0.8 * 0.8 + 20 * v * 0.6 * 0.8]);
    const uv = flattenPiece(m.vertices, m.triangles);
    const d = distortion(m.vertices, m.triangles, uv);
    expect(d.stretch).toBeLessThan(1e-5);
    expect(d.squeeze).toBeLessThan(1e-5);
    expect(d.flatArea).toBeCloseTo(d.area, 5);
  });

  it('unrolls a cylinder and a cone exactly, as they can be', () => {
    // A third of a cylinder of radius 10, 25 long: unrolled it is 10 × 2π/3 wide.
    const cylinder = grid(24, 5, (u, v) => [10 * Math.cos((u * 2 * Math.PI) / 3), 10 * Math.sin((u * 2 * Math.PI) / 3), 25 * v]);
    const flat = flattenPiece(cylinder.vertices, cylinder.triangles);
    const d = distortion(cylinder.vertices, cylinder.triangles, flat);
    expect(d.stretch).toBeLessThan(0.01);
    expect(d.squeeze).toBeLessThan(0.01);
    expect(d.flatArea).toBeCloseTo(d.area, 3);
    // Half a cone from radius 12 down to 4 over a height of 15.
    const cone = grid(20, 6, (u, v) => [(12 - 8 * v) * Math.cos(u * Math.PI), (12 - 8 * v) * Math.sin(u * Math.PI), 15 * v]);
    const coneFlat = distortion(cone.vertices, cone.triangles, flattenPiece(cone.vertices, cone.triangles));
    expect(coneFlat.stretch).toBeLessThan(0.01);
    expect(coneFlat.squeeze).toBeLessThan(0.01);
  });

  it('spreads the stretching of a dome, which cannot be unrolled, and keeps its area nearly', () => {
    // A cap of a sphere of radius 10, out to 60° from its top.
    const cap = grid(16, 16, (u, v) => {
      const [x, y] = [(u - 0.5) * 2, (v - 0.5) * 2];
      const r = Math.min(1, Math.hypot(x, y));
      const angle = (r * Math.PI) / 3;
      const turn = Math.atan2(y, x);
      return [10 * Math.sin(angle) * Math.cos(turn), 10 * Math.sin(angle) * Math.sin(turn), 10 * Math.cos(angle)];
    });
    const conformal = distortion(cap.vertices, cap.triangles, flattenPiece(cap.vertices, cap.triangles, 0));
    const rigid = distortion(cap.vertices, cap.triangles, flattenPiece(cap.vertices, cap.triangles, 40));
    // Keeping lengths as well as can be beats keeping angles alone, by the average change of length.
    expect(rigid.meanChange).toBeLessThan(conformal.meanChange);
    expect(rigid.meanChange).toBeLessThan(6);
    expect(Math.abs(rigid.flatArea - rigid.area) / rigid.area).toBeLessThan(0.08);
  });

  it('refuses a mesh with no open edge, in words', () => {
    // A tetrahedron.
    const vertices: Vec3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    expect(() =>
      flattenPiece(vertices, [
        [0, 2, 1],
        [0, 1, 3],
        [1, 2, 3],
        [0, 3, 2],
      ]),
    ).toThrow(/no open edge/);
  });

  it('finds the pieces of a mesh, flattens each and packs them into the unit square to one scale', () => {
    const a = grid(2, 2, (u, v) => [10 * u, 10 * v, 0]);
    const b = grid(2, 1, (u, v) => [50 + 20 * u, 5 * v, 3]);
    const vertices = [...a.vertices, ...b.vertices];
    const triangles = [...a.triangles, ...b.triangles.map((t) => t.map((v) => v + a.vertices.length))];
    expect(pieces(triangles).map((p) => p.length)).toEqual([8, 4]);
    const { uv, charts } = unwrapToSquare(vertices, triangles);
    expect(charts).toBe(2);
    for (const p of uv) for (const x of p) expect(x).toBeGreaterThanOrEqual(0);
    for (const p of uv) for (const x of p) expect(x).toBeLessThanOrEqual(1);
    // One scale for both: areas keep their proportion, 100 to 100.
    const areaOf = (tris: number[][]) => tris.reduce((s, t) => s + Math.abs(((uv[t[1] as number] as number[])[0] as number) * 0 + triArea(uv, t)), 0);
    expect(areaOf(triangles.slice(0, 8)) / areaOf(triangles.slice(8))).toBeCloseTo(1, 6);
    // The two pieces do not lie over one another.
    const box = (tris: number[][]) => {
      const pts = [...new Set(tris.flat())].map((v) => uv[v] as number[]);
      return [Math.min(...pts.map((p) => p[0] as number)), Math.min(...pts.map((p) => p[1] as number)), Math.max(...pts.map((p) => p[0] as number)), Math.max(...pts.map((p) => p[1] as number))];
    };
    const [p, q] = [box(triangles.slice(0, 8)), box(triangles.slice(8))] as [number[], number[]];
    expect((p[2] as number) <= (q[0] as number) || (q[2] as number) <= (p[0] as number) || (p[3] as number) <= (q[1] as number) || (q[3] as number) <= (p[1] as number)).toBe(true);
  });

  it('carries a point of the flat pattern back onto the shape', () => {
    const cylinder = grid(24, 5, (u, v) => [10 * Math.cos((u * 2 * Math.PI) / 3), 10 * Math.sin((u * 2 * Math.PI) / 3), 25 * v]);
    const flat = flattenPiece(cylinder.vertices, cylinder.triangles);
    // The middle of the pattern goes to the middle of the cylinder's wall: at radius 10 (nearly: the wall is made of flats), half way up.
    const xs = flat.map((p) => p[0]);
    const ys = flat.map((p) => p[1]);
    const middle: [number, number] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const found = locate(flat, cylinder.triangles, middle);
    expect(found).not.toBeNull();
    const back = lift(cylinder.vertices, cylinder.triangles[found?.triangle ?? 0] as number[], found?.weights ?? [1, 0, 0]);
    expect(Math.hypot(back[0], back[1])).toBeGreaterThan(9.9);
    expect(back[2]).toBeCloseTo(12.5, 6);
    expect(locate(flat, cylinder.triangles, [1e6, 1e6])).toBeNull();
  });

  it('turns a flat piece to lie square, its longer side along x', () => {
    // A rectangle 3 by 1, lying at 37 degrees.
    const [c, k] = [Math.cos((37 * Math.PI) / 180), Math.sin((37 * Math.PI) / 180)];
    const tilted: UV[] = (
      [
        [0, 0],
        [3, 0],
        [3, 1],
        [0, 1],
        [1.5, 0.5],
      ] as UV[]
    ).map(([x, y]) => [x * c - y * k + 7, x * k + y * c - 2]);
    const turned = upright(tilted, [0, 1, 2, 3, 4]);
    const xs = [...turned.values()].map((p) => p[0]);
    const ys = [...turned.values()].map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(3, 9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(1, 9);
    // Lengths are kept: it is only turned.
    expect(Math.hypot((turned.get(4) as UV)[0] - (turned.get(0) as UV)[0], (turned.get(4) as UV)[1] - (turned.get(0) as UV)[1])).toBeCloseTo(Math.hypot(1.5, 0.5), 9);
    // A piece that already lies square is left exactly as it is.
    const square: UV[] = [
      [0, 0],
      [2, 0],
      [2, 1],
      [0, 1],
    ];
    expect([...upright(square, [0, 1, 2, 3]).values()]).toEqual(square);
    // One standing on end is laid down.
    const standing = [
      ...upright(
        [
          [0, 0],
          [1, 0],
          [1, 4],
          [0, 4],
        ],
        [0, 1, 2, 3],
      ).values(),
    ];
    expect(Math.max(...standing.map((p) => p[0])) - Math.min(...standing.map((p) => p[0]))).toBeCloseTo(4, 9);
  });

  it('unwraps the faces of a box as squares that lie square in the picture', () => {
    // Six separate unit squares, two triangles each, as the faces of a cube opened along every edge.
    const faces: Vec3[][] = [
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0],
        [0, 1, 0],
      ],
      [
        [0, 0, 1],
        [1, 0, 1],
        [1, 1, 1],
        [0, 1, 1],
      ],
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
      [
        [0, 1, 0],
        [1, 1, 0],
        [1, 1, 1],
        [0, 1, 1],
      ],
      [
        [0, 0, 0],
        [0, 1, 0],
        [0, 1, 1],
        [0, 0, 1],
      ],
      [
        [1, 0, 0],
        [1, 1, 0],
        [1, 1, 1],
        [1, 0, 1],
      ],
    ];
    const vertices = faces.flat();
    const triangles = faces.flatMap((_, f) => [
      [4 * f, 4 * f + 1, 4 * f + 2],
      [4 * f, 4 * f + 2, 4 * f + 3],
    ]);
    const { uv, charts } = unwrapToSquare(vertices, triangles);
    expect(charts).toBe(6);
    for (let f = 0; f < 6; f++) {
      const mine = [0, 1, 2, 3].map((k) => uv[4 * f + k] as UV);
      const w = Math.max(...mine.map((p) => p[0])) - Math.min(...mine.map((p) => p[0]));
      const h = Math.max(...mine.map((p) => p[1])) - Math.min(...mine.map((p) => p[1]));
      // A square lying square: its box is as wide as its side, and its sides run along the picture's.
      expect(w).toBeCloseTo(h, 6);
      const side = Math.hypot((mine[1] as UV)[0] - (mine[0] as UV)[0], (mine[1] as UV)[1] - (mine[0] as UV)[1]);
      expect(w).toBeCloseTo(side, 6);
    }
    // Three squares to a row fill the picture well: each side is nearly a third of it.
    const first = [0, 1, 2, 3].map((k) => uv[k] as UV);
    expect(Math.max(...first.map((p) => p[0])) - Math.min(...first.map((p) => p[0]))).toBeGreaterThan(0.3);
    expect(uv.flat().every((v) => v >= 0 && v <= 1)).toBe(true);
  });
});

/** The area of a triangle of a flat lay-out. */
function triArea(uv: readonly (readonly number[])[], t: readonly number[]): number {
  const [a, b, c] = t.map((v) => uv[v] as number[]) as [number[], number[], number[]];
  return Math.abs(((b[0] as number) - (a[0] as number)) * ((c[1] as number) - (a[1] as number)) - ((c[0] as number) - (a[0] as number)) * ((b[1] as number) - (a[1] as number))) / 2;
}
