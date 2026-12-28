/** The model's mesh settings: what shapes are drawn, rendered and exported with. */
import { beforeAll, describe, expect, it } from 'vitest';
import { dist, type Vec3 } from '../../src/lib/nurbs/core';
import { nakedEdges, weld } from '../../src/lib/nurbs/mesh';
import { lookOf, type ModelObject } from '../../src/lib/nurbs/model';
import { desk, loadOcct } from './helpers';

const drawn = (o: ModelObject) => lookOf(o).mesh as { positions: Float32Array; indices: Uint32Array };
const longest = (o: ModelObject): number => {
  const m = drawn(o);
  const at = (i: number) => [...m.positions.slice(3 * i, 3 * i + 3)] as unknown as Vec3;
  let most = 0;
  for (let i = 0; i < m.indices.length; i += 3) for (let k = 0; k < 3; k++) most = Math.max(most, dist(at(m.indices[i + k] as number), at(m.indices[i + ((k + 1) % 3)] as number)));
  return most;
};
/** How far the points of a drawn ball lie inside it at most, halfway along each edge. */
const stray = (o: ModelObject, r: number): number => {
  const m = drawn(o);
  const at = (i: number) => [...m.positions.slice(3 * i, 3 * i + 3)] as unknown as Vec3;
  let most = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(m.indices[i + k] as number)) as [Vec3, Vec3, Vec3];
    most = Math.max(most, r - dist([0, 1, 2].map((k) => ((a[k] as number) + (b[k] as number) + (c[k] as number)) / 3) as unknown as Vec3, [0, 0, 0]));
  }
  return most;
};

describe('how shapes are made into triangles', () => {
  beforeAll(loadOcct, 120_000);

  it('draws every shape by the settings of the model, those made after too, and goes back', async () => {
    const d = desk();
    await d.type('Sphere 0,0,0 10');
    const before = drawn(d.last()).indices.length;
    const area = d.last().brep?.area;
    await d.type('DocumentProperties Mesh Smooth');
    const smooth = drawn(d.last()).indices.length;
    expect(smooth).toBeGreaterThan(before * 2);
    expect(stray(d.last(), 10)).toBeLessThan(0.02);
    expect(d.last().brep?.area).toBe(area);
    await d.type('Sphere 0,0,0 10');
    expect(drawn(d.last()).indices.length).toBe(smooth);
    await d.type('DocumentProperties Mesh Fast');
    expect(d.objects().map((o) => drawn(o).indices.length)).toEqual([before, before]);
    expect(d.session.canUndo()).toBe(true);
    await d.type('Undo');
    expect(d.session.doc.meshing?.quality).toBe('smooth');
  });

  it('holds to numbers of one’s own: the longest edge, the fewest pieces, flat faces left alone, and stays closed', async () => {
    const d = desk();
    // Density, angle, aspect, shortest and longest edge, distance, pieces; refine, jagged, simple planes.
    await d.type('DocumentProperties Mesh Custom 0.5 20 0 0 2 0 0 Yes No No', 'Box 0,0,0 10,10,0 10', 'Cylinder 20,0,0 5 10');
    const [box, cylinder] = d.objects() as [ModelObject, ModelObject];
    expect(longest(box)).toBeLessThanOrEqual(2 + 1e-6);
    expect(longest(cylinder)).toBeLessThanOrEqual(2 + 1e-6);
    for (const o of [box, cylinder]) {
      const m = drawn(o);
      expect(nakedEdges(weld({ positions: [...m.positions], indices: [...m.indices] }, 1e-6))).toHaveLength(0);
    }
    await d.type('DocumentProperties Mesh Custom 0.5 20 0 0 2 0 0 Yes No Yes');
    expect(drawn(d.objects()[0] as ModelObject).indices.length).toBe(36);
    await d.type('DocumentProperties Mesh Custom 0 0 0 0 0 0 60 Yes Yes Yes');
    expect(drawn(d.objects()[1] as ModelObject).indices.length / 3).toBeGreaterThanOrEqual(120);
  });

  it('divides single surfaces as finely as asked', async () => {
    const d = desk();
    await d.type('SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'DocumentProperties Mesh Custom 0.5 20 0 0 1 0 0 Yes No No');
    expect(longest(d.last())).toBeLessThanOrEqual(Math.SQRT2 + 1e-6);
    await d.type('DocumentProperties Mesh Custom 0 0 0 0 0 0 0 No No No');
    expect(drawn(d.last()).indices.length).toBe(6);
  });
});
