import { beforeAll, describe, expect, it } from 'vitest';
import { curveLength, polyline } from '../../src/lib/nurbs/core';
import { type DrawingView, type DrawnLine, drawFlat } from '../../src/lib/nurbs/drawing';
import { boxMesh, icoSphere, type TriMesh } from '../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../src/lib/nurbs/occt';
import { loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);
/** Looking along +y from the front: x to the right, z up. */
const FRONT: DrawingView = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] };
const long = (l: readonly DrawnLine[], hidden: boolean, item?: number) => l.filter((k) => k.hidden === hidden && (item === undefined || k.item === item)).reduce((s, k) => s + curveLength(k.curve), 0);
const thing = (b: OcShape) => ({ shape: { brep: b.brep }, mesh: { positions: [...b.mesh.vertices], indices: [...b.mesh.triangles] } as TriMesh });

describe('drawings with hidden lines', () => {
  it('lets one shape hide another, and leaves out what lies right under a line that is seen', async () => {
    const front = await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
    const back = await occt<OcShape>('box', { min: [2, 20, 2], max: [8, 30, 14] });
    const lines = await drawFlat((op, a) => occt(op, a), [thing(front), thing(back)], FRONT);
    // Of the front box its square; of the one behind, what stands out above it: 4 up, 6 across, 4 down.
    expect(long(lines, false, 0)).toBeCloseTo(40, 6);
    expect(long(lines, false, 1)).toBeCloseTo(14, 6);
    expect(long(lines, true, 0)).toBe(0);
    // Hidden: 8 up each side and 6 across the foot, each once though both ends of the box lie there.
    expect(long(lines, true, 1)).toBeCloseTo(22, 6);
  });

  it('draws the page paths of layouts so too', async () => {
    const front = await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
    const back = await occt<OcShape>('box', { min: [2, 20, 2], max: [8, 30, 8] });
    const one = await occt<{ visible: string[]; hidden: string[] }>('drawing', { items: [{ brep: front.brep }], direction: [0, -1, 0] });
    const both = await occt<{ visible: string[]; hidden: string[] }>('drawing', { items: [{ brep: front.brep }, { brep: back.brep }], direction: [0, -1, 0] });
    expect(both.visible.length).toBe(one.visible.length);
    expect(both.hidden.length).toBeGreaterThan(one.hidden.length);
  });

  it('draws in perspective: what is twice as far from the eye is half as large', async () => {
    const near = await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 1, 10] });
    const far = await occt<OcShape>('box', { min: [30, 20, 0], max: [40, 21, 10] });
    const lines = await drawFlat((op, a) => occt(op, a), [thing(near), thing(far)], { ...FRONT, eye: 20 });
    const wide = (item: number) => {
      const xs = lines.filter((l) => l.item === item).flatMap((l) => l.curve.points.map((p) => p[0]));
      return [Math.min(...xs), Math.max(...xs)];
    };
    expect(wide(0)[1]).toBeCloseTo(10, 6);
    // Its left side is seen too, from x = 30 at 20 behind the plane: 15, and from 30 at 21 behind: 30 * 20 / 41.
    expect(wide(1)[0]).toBeCloseTo((30 * 20) / 41, 6);
    expect(wide(1)[1]).toBeCloseTo(20, 6);
  });

  it('draws the outline of what is round, and tangent edges only when asked', async () => {
    const ball = await occt<OcShape>('sphere', { center: [0, 0, 0], radius: 3 });
    const lines = await drawFlat((op, a) => occt(op, a), [thing(ball)], FRONT, { tangents: true });
    expect(lines.filter((l) => l.kind === 'outline' && !l.hidden).length).toBeGreaterThan(0);
    const box = await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
    const round = await occt<OcShape>('fillet', { brep: box.brep, radius: 2 });
    const [plain, all] = [await drawFlat((op, a) => occt(op, a), [thing(round)], FRONT), await drawFlat((op, a) => occt(op, a), [thing(round)], FRONT, { tangents: true })];
    expect(plain.some((l) => l.kind === 'tangent')).toBe(false);
    expect(all.some((l) => l.kind === 'tangent')).toBe(true);
  });

  it('draws meshes by their creases and outlines, and hides solids behind them', async () => {
    const box = { mesh: boxMesh({ ...WORLD_XY, o: [0, 0, 0] }, 10, 10, 10, 3) };
    const behind = await occt<OcShape>('box', { min: [2, 20, 2], max: [8, 30, 14] });
    const lines = await drawFlat((op, a) => occt(op, a), [box, thing(behind)], FRONT);
    expect(long(lines, false, 0)).toBeCloseTo(40, 4);
    expect(long(lines, false, 1)).toBeCloseTo(14, 3);
    expect(long(lines, true, 1)).toBeCloseTo(22, 3);
    // A ball of triangles is its outline and nothing else.
    const ball = await drawFlat((op, a) => occt(op, a), [{ mesh: icoSphere(WORLD_XY, 5, 3) }], FRONT);
    expect(ball.every((l) => l.kind === 'outline')).toBe(true);
    expect(long(ball, false) / (10 * Math.PI)).toBeGreaterThan(0.95);
    expect(long(ball, false) / (10 * Math.PI)).toBeLessThan(1.1);
  });

  it('draws curves that run behind a solid', async () => {
    const box = await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
    const wire = polyline([
      [-5, 20, 5],
      [15, 20, 5],
    ]);
    const lines = await drawFlat((op, a) => occt(op, a), [thing(box), { shape: { curve: wire } }], FRONT);
    expect(long(lines, false, 1)).toBeCloseTo(10, 6);
    expect(long(lines, true, 1)).toBeCloseTo(10, 6);
  });
});
