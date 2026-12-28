import { beforeAll, describe, expect, it } from 'vitest';
import { dist, surfacePoint, type Vec3 } from '../../src/lib/nurbs/core';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import type { OcShape } from '../../src/lib/nurbs/occt';
import { occt } from '../../src/lib/nurbs/occt';
import { boxCage, cageMesh, planeCage, smooth } from '../../src/lib/nurbs/subd';
import { cylinderCage, extrudeFace, limitPositions, mirrorCage, offsetCage, openEdges, sphereCage, stitch, toNurbs, torusCage } from '../../src/lib/nurbs/subd-more';
import { loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

/** The greatest distance from points of the much-subdivided cage to the nearest sample of the patches. */
function gap(cage: Parameters<typeof toNurbs>[0]): number {
  const patches = toNurbs(cage);
  const samples: Vec3[] = [];
  for (const s of patches) for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) samples.push(surfacePoint(s, i / 8, j / 8));
  const fine = smooth(cage, 3);
  const truth = limitPositions(fine);
  let worst = 0;
  for (const p of truth) worst = Math.max(worst, Math.min(...samples.map((q) => dist(p, q))));
  return worst;
}

describe('SubD as NURBS', () => {
  it('follows a regular cage exactly', () => {
    // Every corner of the patches is a point of the smooth surface; between them the fit is exact for a grid.
    const cage = planeCage([0, 0, 0], [8, 8, 0], 4, 4);
    const bumpy = { ...cage, vertices: cage.vertices.map((v, i) => [v[0], v[1], i % 3 === 0 ? 1.5 : i % 5 === 0 ? -1 : 0] as Vec3) };
    const patches = toNurbs(bumpy);
    expect(patches).toHaveLength(16);
    const fine = smooth(bumpy, 4);
    const truth = limitPositions(fine);
    // Compare at the same places: the patch of face 5 (inside the grid) at its 17 × 17 finest points.
    const inner = patches[5] as (typeof patches)[number];
    let worst = 0;
    for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) worst = Math.max(worst, Math.min(...truth.map((q) => dist(q, surfacePoint(inner, i / 16, j / 16)))));
    expect(worst).toBeLessThan(1e-9);
  });
  it('fits closely round star points, and the patches of a closed cage make a solid', async () => {
    const cage = boxCage([0, 0, 0], [10, 10, 10], 2);
    expect(gap(cage)).toBeLessThan(0.12);
    const solid = await occt<OcShape>('fromSurfaces', { surfaces: toNurbs(cage), solid: true });
    expect(solid.solid).toBe(true);
    // The smooth box is rounder and smaller than its cage: its volume matches that of the finely divided cage.
    const fine = smooth(cage, 4);
    const lim = limitPositions(fine);
    const m = cageMesh({ ...fine, vertices: lim });
    let v = 0;
    for (let i = 0; i + 2 < m.indices.length; i += 3) {
      const p = (k: number): Vec3 => [
        m.positions[(m.indices[i + k] as number) * 3] as number,
        m.positions[(m.indices[i + k] as number) * 3 + 1] as number,
        m.positions[(m.indices[i + k] as number) * 3 + 2] as number,
      ];
      const [a, b, c] = [p(0), p(1), p(2)];
      v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    expect(Math.abs(solid.volume - Math.abs(v)) / Math.abs(v)).toBeLessThan(0.01);
  });
  it('makes cages of the usual shapes with about the size asked for', () => {
    const ball = sphereCage(WORLD_XY, 5, 2);
    const radii = limitPositions(smooth(ball, 2)).map((p) => Math.hypot(p[0], p[1], p[2]));
    expect(Math.min(...radii)).toBeGreaterThan(4.85);
    expect(Math.max(...radii)).toBeLessThan(5.15);
    const can = cylinderCage(WORLD_XY, 3, 3, 10, 8, 2, true);
    expect(openEdges(can)).toHaveLength(0);
    expect(can.creases).toHaveLength(16);
    const round = limitPositions(smooth(can, 2)).map((p) => Math.hypot(p[0], p[1]));
    expect(Math.max(...round)).toBeGreaterThan(2.95);
    expect(Math.max(...round)).toBeLessThan(3.05);
    expect(openEdges(cylinderCage(WORLD_XY, 3, 3, 10, 8, 2, false))).toHaveLength(16);
    expect(openEdges(cylinderCage(WORLD_XY, 3, 0, 10, 8, 2, true))).toHaveLength(0);
    const ring = torusCage(WORLD_XY, 10, 2, 12, 6);
    expect(openEdges(ring)).toHaveLength(0);
    const far = limitPositions(smooth(ring, 2)).map((p) => Math.hypot(p[0], p[1]));
    expect(Math.max(...far)).toBeGreaterThan(11.7);
    expect(Math.max(...far)).toBeLessThan(12.3);
  });
  it('edits cages', () => {
    const box = boxCage([0, 0, 0], [2, 2, 2], 1);
    const taller = extrudeFace(box, 1, 3);
    expect(taller.faces).toHaveLength(10);
    expect(Math.max(...taller.vertices.map((v) => v[2]))).toBe(5);
    expect(openEdges(taller)).toHaveLength(0);
    const sheet = planeCage([0, 0, 0], [4, 4, 0], 2, 2);
    expect(openEdges(offsetCage(sheet, 1, true))).toHaveLength(0);
    expect(offsetCage(sheet, 1).vertices.every((v) => Math.abs(Math.abs(v[2]) - 1) < 1e-12)).toBe(true);
    const half = planeCage([0, 0, 0], [2, 4, 0], 1, 2);
    const whole = mirrorCage(half, [0, 0, 0], [1, 0, 0]);
    expect(whole.faces).toHaveLength(4);
    expect(whole.vertices).toHaveLength(9);
    expect(stitch(sheet, 0, 1).vertices).toHaveLength(8);
  });
});
