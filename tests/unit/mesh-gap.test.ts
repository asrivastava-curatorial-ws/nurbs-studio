import { describe, expect, it } from 'vitest';
import { dist, type Vec3 } from '../../src/lib/nurbs/core';
import { boxMesh, icoSphere, type TriMesh } from '../../src/lib/nurbs/mesh';
import { betweenSegments, meshGap, onTriangle, threadOf, throughTriangle } from '../../src/lib/nurbs/mesh-gap';
import { WORLD_XY } from '../../src/lib/nurbs/more';

const at = (o: Vec3) => ({ ...WORLD_XY, o });
const rnd = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};
const tri = (m: TriMesh, f: number): [Vec3, Vec3, Vec3] => [0, 1, 2].map((k) => [0, 1, 2].map((c) => m.positions[3 * (m.indices[3 * f + k] as number) + c] as number)) as unknown as [Vec3, Vec3, Vec3];

describe('how near two meshes come', () => {
  it('measures corner to corner, edge to edge and face to face', () => {
    // Boxes stand from their corner: 1 along each way, then a gap of 3, 4 and 12: 13 in all.
    const far = meshGap(boxMesh(WORLD_XY, 1, 1, 1), boxMesh(at([4, 5, 13]), 1, 1, 1));
    expect(far?.distance).toBeCloseTo(13, 12);
    expect(far?.a).toEqual([1, 1, 1]);
    expect(far?.b).toEqual([4, 5, 13]);
    expect(meshGap(boxMesh(WORLD_XY, 1, 1, 1), boxMesh(at([4, 5, 0.5]), 1, 1, 1))?.distance).toBeCloseTo(5, 12);
    expect(meshGap(boxMesh(WORLD_XY, 1, 1, 1), boxMesh(at([0.2, 0.2, 3]), 0.5, 0.5, 1))?.distance).toBeCloseTo(2, 12);
  });

  it('finds no distance between meshes that cut through or touch each other', () => {
    expect(meshGap(boxMesh(WORLD_XY, 2, 2, 2), boxMesh(at([1, 1, 1]), 2, 2, 2))?.distance).toBe(0);
    expect(meshGap(boxMesh(WORLD_XY, 2, 2, 2), boxMesh(at([2, 0, 0]), 2, 2, 2))?.distance).toBe(0);
    // Two bars that cross with no corner of one near the other.
    const cross = meshGap(boxMesh(at([-5, 0, 0]), 10, 1, 1), boxMesh(at([0, -5, 0.2]), 1, 10, 0.5));
    expect(cross?.distance).toBe(0);
  });

  it('gives up beyond the distance asked for', () => {
    expect(meshGap(boxMesh(WORLD_XY, 1, 1, 1), boxMesh(at([4, 0, 0]), 1, 1, 1), 2)).toBeNull();
    expect(meshGap(boxMesh(WORLD_XY, 1, 1, 1), boxMesh(at([4, 0, 0]), 1, 1, 1), 3)?.distance).toBeCloseTo(3, 12);
  });

  it('agrees with looking at every pair of triangles', () => {
    const r = rnd(7);
    for (let k = 0; k < 6; k++) {
      const a = icoSphere(at([r() * 3, r() * 3, r() * 3]), 1 + r(), 1);
      const b = icoSphere(at([5 + r() * 4, r() * 3, r() * 3]), 0.5 + r(), 1);
      let least = Infinity;
      for (let f = 0; f < a.indices.length / 3; f++) {
        const s = tri(a, f);
        for (let g = 0; g < b.indices.length / 3; g++) {
          const t = tri(b, g);
          for (let i = 0; i < 3; i++) {
            least = Math.min(least, dist(s[i] as Vec3, onTriangle(s[i] as Vec3, t)), dist(t[i] as Vec3, onTriangle(t[i] as Vec3, s)));
            for (let j = 0; j < 3; j++) least = Math.min(least, dist(...betweenSegments(s[i] as Vec3, s[(i + 1) % 3] as Vec3, t[j] as Vec3, t[(j + 1) % 3] as Vec3)));
          }
        }
      }
      expect(meshGap(a, b)?.distance).toBeCloseTo(least, 12);
    }
  });

  it('measures lines against meshes, and finds where a line goes through a triangle', () => {
    expect(
      meshGap(
        threadOf([
          [-5, 0.5, 4],
          [5, 0.5, 4],
        ]),
        boxMesh(WORLD_XY, 1, 1, 1),
      )?.distance,
    ).toBeCloseTo(3, 12);
    const t: [Vec3, Vec3, Vec3] = [
      [0, 0, 0],
      [4, 0, 0],
      [0, 4, 0],
    ];
    expect(throughTriangle([1, 1, 3], [1, 1, -1], t)).toEqual([1, 1, 0]);
    expect(throughTriangle([3, 3, 3], [3, 3, -1], t)).toBeNull();
    expect(throughTriangle([1, 1, 3], [1, 1, 1], t)).toBeNull();
  });
});
