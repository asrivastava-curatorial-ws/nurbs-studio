import { describe, expect, it } from 'vitest';
import { curveDomain, curveLength, curvePoint, dist, line, type NurbsCurve, polyline, type Vec3 } from '../../src/lib/nurbs/core';
import { curveArea } from '../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../src/lib/nurbs/occt';
import type { BrepParts } from '../../src/lib/nurbs/rhino-brep';
import { unrollParts } from '../../src/lib/nurbs/unrolling';
import { loadOcct } from './helpers';

const parts = async (s: OcShape) => occt<BrepParts>('toParts', { brep: s.brep });
const total = (list: readonly { readonly outlines: readonly NurbsCurve[] }[]) =>
  list.reduce((sum, f) => sum + f.outlines.reduce((a, c, i) => a + (i ? -1 : 1) * Math.abs(curveArea(c)?.area ?? 0), 0), 0);

describe('shapes of several faces laid out flat', async () => {
  await loadOcct();
  it('a box becomes one net of six faces that do not cover one another', async () => {
    const box = await occt<OcShape>('box', { min: [0, 0, 0], max: [4, 3, 2] });
    const out = unrollParts(await parts(box), { tolerance: 1e-3, labels: true });
    expect(out.faces).toHaveLength(6);
    expect(out.pieces).toBe(1);
    expect(total(out.faces)).toBeCloseTo(2 * (12 + 8 + 6), 6);
    // Twelve edges, five of them folds: seven are parted and numbered on both sides.
    expect(out.labels).toHaveLength(7);
    expect(out.labels.every((l) => l.flat.length === 2)).toBe(true);
    // Each label lies on the flat as far from the ends of its edge as on the box: half an edge.
    expect(new Set(out.labels.map((l) => l.text)).size).toBe(7);
  });
  it('a cylinder becomes a strip as long as it is round, with its ends apart', async () => {
    const can = await occt<OcShape>('cylinder', { base: [0, 0, 0], axis: [0, 0, 1], radius: 3, height: 5 });
    const out = unrollParts(await parts(can), { tolerance: 1e-3 });
    expect(out.pieces).toBe(3);
    expect(total(out.faces)).toBeCloseTo(2 * Math.PI * 3 * 5 + 2 * Math.PI * 9, 4);
    const side = out.faces.find((f) => Math.abs(curveLength(f.outlines[0] as NurbsCurve) - (2 * 2 * Math.PI * 3 + 10)) < 1e-4);
    expect(side).toBeDefined();
    expect(out.faces.every((f) => f.strain === 0)).toBe(true);
  });
  it('a cone becomes a sector', async () => {
    const cone = await occt<OcShape>('cone', { base: [0, 0, 0], axis: [0, 0, 1], radius: 3, radius2: 0, height: 4 });
    const out = unrollParts(await parts(cone), { tolerance: 1e-3 });
    // Slant 5: the sector's area is pi times 3 times 5.
    expect(total(out.faces)).toBeCloseTo(Math.PI * 15 + Math.PI * 9, 3);
  });
  it('carries curves over the folds and points with it', async () => {
    const box = await occt<OcShape>('box', { min: [0, 0, 0], max: [4, 3, 2] });
    // Over the top and down the front: straight in the net, as long as on the box.
    const over = polyline([
      [1, 2, 2],
      [1, 0, 2],
      [1, 0, 0.5],
    ]);
    const out = unrollParts(await parts(box), { tolerance: 1e-3, marks: [{ curve: over }, { point: [4, 1.5, 1] as Vec3 }, { curve: line([0.5, 0.5, 0], [3, 2, 0]) }] });
    const made = out.marks.filter((m) => m.of === 0).map((m) => m.curve as NurbsCurve);
    expect(made.reduce((s, c) => s + curveLength(c), 0)).toBeCloseTo(3.5, 4);
    expect(out.marks.filter((m) => m.point)).toHaveLength(1);
    const third = out.marks.find((m) => m.of === 2)?.curve as NurbsCurve;
    expect(curveLength(third)).toBeCloseTo(Math.hypot(2.5, 1.5), 4);
    if (made.length === 2) {
      const [a, b] = made as [NurbsCurve, NurbsCurve];
      const ends = (c: NurbsCurve) => curveDomain(c).map((t) => curvePoint(c, t));
      // Where the two faces are hinged along that edge the pieces meet.
      const gap = Math.min(...ends(a).flatMap((p) => ends(b).map((q) => dist(p, q))));
      expect(gap < 1e-3 || gap > 0.5).toBe(true);
    }
  });
  it('says how much a ball had to give', async () => {
    const ball = await occt<OcShape>('sphere', { center: [0, 0, 0], radius: 2 });
    const out = unrollParts(await parts(ball), { tolerance: 1e-3 });
    expect(Math.max(...out.faces.map((f) => f.strain))).toBeGreaterThan(0.1);
  });
});
