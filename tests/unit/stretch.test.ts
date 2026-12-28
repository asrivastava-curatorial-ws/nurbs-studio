/** Solids stretched, sheared and mirrored: whatever their faces are trimmed by, they come out as the shape they should be. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { NurbsSurface, Vec3 } from '../../src/lib/nurbs/core';
import { twist } from '../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../src/lib/nurbs/occt';
import { mapSolid } from '../../src/lib/nurbs/solid-map';
import { loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

const box = () => occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
const cylinder = (r: number, h: number, base = [0, 0, 0]) => occt<OcShape>('cylinder', { base, axis: [0, 0, 1], radius: r, height: h });
const cut = (a: OcShape, b: OcShape, kind: string) => occt<OcShape>('boolean', { a: a.brep, b: [b.brep], kind });

const SHAPES: Readonly<Record<string, () => Promise<OcShape>>> = {
  'a box': box,
  'a cylinder': () => cylinder(5, 10),
  'a cone': () => occt<OcShape>('cone', { base: [0, 0, 0], axis: [0, 0, 1], radius: 5, height: 10 }),
  'a ball': () => occt<OcShape>('sphere', { center: [1, 2, 3], radius: 4 }),
  'a ring': () => occt<OcShape>('torus', { center: [0, 0, 0], axis: [0, 0, 1], major: 6, minor: 2 }),
  'a box with a hole through it': async () => cut(await box(), await cylinder(2, 20, [5, 5, -5]), 'difference'),
  'a box with rounded edges': async () => occt<OcShape>('fillet', { brep: (await box()).brep, radius: 1, edges: [] }),
  'a tube with a hole in its side': async () => cut(await cylinder(5, 10), await occt<OcShape>('cylinder', { base: [0, 0, 5], axis: [1, 0, 0], radius: 1.5, height: 20 }), 'difference'),
  'a box and a ball joined': async () => cut(await box(), await occt<OcShape>('sphere', { center: [10, 10, 10], radius: 4 }), 'union'),
};
const MATRICES: Readonly<Record<string, { m: number[]; k: number }>> = {
  'stretched to twice its height': { m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1], k: 2 },
  sheared: { m: [1, 0, 0.5, 3, 0, 1, 0, -2, 0, 0, 1, 1, 0, 0, 0, 1], k: 1 },
  'stretched three ways and mirrored': { m: [-1.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1], k: 2.25 },
};

describe('solids bent', () => {
  // A rule that changes no volume: each height is slid sideways by its square.
  const lean = ([x, y, z]: Vec3): Vec3 => [x + (z * z) / 20, y, z];
  // A quarter of a full turn in ten units of height: no volume changes either.
  const wring = twist([0, 0, 0], [0, 0, 10], Math.PI / 2);
  for (const [what, make] of Object.entries(SHAPES))
    for (const [how, rule] of [
      ['leaning over', lean],
      ['twisted', wring],
    ] as const)
      it(`${what}, ${how}`, async () => {
        const before = await make();
        const after = await mapSolid(occt, before, rule);
        expect(after.solid).toBe(true);
        expect(after.volume / before.volume).toBeCloseTo(1, 2);
      }, 60_000);
});

describe('solids stretched and sheared', () => {
  for (const [what, make] of Object.entries(SHAPES))
    for (const [how, { m, k }] of Object.entries(MATRICES))
      it(`${what}, ${how}`, async () => {
        const before = await make();
        const after = await occt<OcShape>('transform', { brep: before.brep, matrix: m });
        expect(after.solid).toBe(true);
        // A face that wraps round and is cut comes back as its two halves.
        expect(after.faces).toBeGreaterThanOrEqual(before.faces ?? 0);
        expect(after.faces).toBeLessThanOrEqual((before.faces ?? 0) + 2);
        expect(after.volume / before.volume).toBeCloseTo(k, 5);
        // As large, too, as the box round the drawn triangles once each corner has been carried.
        const corners = Array.from({ length: before.mesh.vertices.length / 3 }, (_, i) => before.mesh.vertices.slice(i * 3, i * 3 + 3) as [number, number, number]).map((p) =>
          [0, 4, 8].map((r) => (m[r] as number) * p[0] + (m[r + 1] as number) * p[1] + (m[r + 2] as number) * p[2] + (m[r + 3] as number)),
        );
        const b = await occt<{ min: number[]; max: number[] }>('bounds', { item: { brep: after.brep } });
        for (let i = 0; i < 3; i++) {
          expect(b.min[i]).toBeCloseTo(Math.min(...corners.map((c) => c[i] as number)), 0);
          expect(b.max[i]).toBeCloseTo(Math.max(...corners.map((c) => c[i] as number)), 0);
        }
      }, 30_000);

  it('stretches along the way asked, and only that', async () => {
    const after = await occt<OcShape>('transform', { brep: (await box()).brep, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1] });
    const b = await occt<{ min: number[]; max: number[] }>('bounds', { item: { brep: after.brep } });
    [0, 0, 0, 10, 10, 20].forEach((x, i) => {
      expect([...b.min, ...b.max][i]).toBeCloseTo(x, 6);
    });
  });

  it('says why it will not press a solid flat', async () => {
    await expect(occt('transform', { brep: (await box()).brep, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] })).rejects.toThrow(/press the solid flat/);
  });

  it('gives the round surfaces of a solid as they are, not nearly', async () => {
    const [ball] = await occt<NurbsSurface[]>('untrim', { item: { brep: (await SHAPES['a ball']?.())?.brep } });
    const { surfacePoint } = await import('../../src/lib/nurbs/core');
    const s = ball as NurbsSurface;
    const [u0, u1, v0, v1] = [s.knotsU[0], s.knotsU[s.knotsU.length - 1], s.knotsV[0], s.knotsV[s.knotsV.length - 1]] as [number, number, number, number];
    for (let i = 0; i <= 12; i++)
      for (let j = 0; j <= 12; j++) {
        const p = surfacePoint(s, u0 + ((u1 - u0) * i) / 12, v0 + ((v1 - v0) * j) / 12);
        expect(Math.hypot(p[0] - 1, p[1] - 2, p[2] - 3)).toBeCloseTo(4, 9);
      }
  });
});
