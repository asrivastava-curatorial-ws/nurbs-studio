/** Questions to a mesh answered through its tree are the same as when every triangle is looked at. */
import { describe, expect, it } from 'vitest';
import { add, dist, scale, type Vec3 } from '../../src/lib/nurbs/core';
import { closestOnMesh, icoSphere, insideMesh, joinMeshes, rayMesh, sphereMesh, type TriMesh } from '../../src/lib/nurbs/mesh';
import { MeshTree, treeOf } from '../../src/lib/nurbs/mesh-tree';
import { WORLD_XY } from '../../src/lib/nurbs/more';

/** The same mesh as an object of its own, which no tree is kept for. */
const fresh = (m: TriMesh): TriMesh => ({ positions: [...m.positions], indices: [...m.indices] });
const spread = (i: number): number => ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1) * 14;

describe('a tree of triangles', () => {
  const two = joinMeshes([sphereMesh(WORLD_XY, 5, 40, 20), icoSphere({ ...WORLD_XY, o: [7, 1, 0] }, 2, 3)]);

  it('is only built for a mesh that is asked again and again', () => {
    const m = fresh(two);
    expect([treeOf(m), treeOf(m), treeOf(m)]).toEqual([null, null, null]);
    expect(treeOf(m)).toBeInstanceOf(MeshTree);
    expect(treeOf(m)).toBe(treeOf(m));
    // Other corners with the same triangles are another mesh.
    expect(treeOf({ positions: [...m.positions], indices: m.indices })).toBeNull();
    const few = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
    for (let i = 0; i < 9; i++) expect(treeOf(few)).toBeNull();
  });

  it('finds the same nearest points, first hits and insides', () => {
    for (let i = 0; i < 6; i++) treeOf(two);
    let struck = 0;
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [spread(i), spread(i + 1000), spread(i + 2000)];
      const way: Vec3 = i % 7 === 0 ? [0, 0, 1] : [spread(i + 3000), spread(i + 4000), spread(i + 5000)];
      const [a, b] = [closestOnMesh(two, p), closestOnMesh(fresh(two), p)];
      expect(a.distance).toBe(b.distance);
      expect(dist(a.point, b.point)).toBeLessThan(1e-12);
      const [c, d] = [rayMesh(two, p, way), rayMesh(fresh(two), p, way)];
      expect(c?.distance).toBe(d?.distance);
      if (c) struck++;
      expect(insideMesh(two, p)).toBe(insideMesh(fresh(two), p));
    }
    expect(struck).toBeGreaterThan(10);
    expect(insideMesh(two, [0, 0, 0])).toBe(true);
    expect(insideMesh(two, add([0, 0, 0], scale([1, 0, 0], 20)))).toBe(false);
  });

  it('answers tens of thousands of questions in a moment', () => {
    const big = icoSphere(WORLD_XY, 5, 6);
    expect(big.indices.length / 3).toBeGreaterThan(50000);
    const t0 = performance.now();
    for (let i = 0; i < 20000; i++) rayMesh(big, [spread(i), spread(i + 1), spread(i + 2)], [spread(i + 3), 1, 0.3]);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
