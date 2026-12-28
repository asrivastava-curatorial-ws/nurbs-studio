import { describe, expect, it } from 'vitest';
import { autoRange, colours, draftAngles, meshCurvature, ramp, surfaceCurvatureMesh } from '../../src/lib/nurbs/analysis';
import { arc, dist, revolve, scaling, translation, type Vec3 } from '../../src/lib/nurbs/core';
import {
  boxMesh,
  closestOnMesh,
  convexHull,
  cylinderMesh,
  delaunay,
  faceCount,
  fillHoles,
  flipMesh,
  icoSphere,
  insideMesh,
  isClosedMesh,
  joinMeshes,
  meshArea,
  meshBoolean,
  meshSection,
  meshVolume,
  nakedEdges,
  offsetMesh,
  planeMesh,
  rayMesh,
  reduceMesh,
  smoothMesh,
  sphereMesh,
  splitDisjoint,
  subdivideMesh,
  torusMesh,
  unifyNormals,
  unweld,
  vertexCount,
  voronoi,
  weld,
} from '../../src/lib/nurbs/mesh';
import { type Plane, WORLD_XY } from '../../src/lib/nurbs/more';
import { type Note, nest, noteLook, noteMeasure, notePoints, noteText, tidy, transformNote, triangulate } from '../../src/lib/nurbs/notes';

const at = (o: Vec3): Plane => ({ ...WORLD_XY, o });

describe('drafting objects', () => {
  it('measures linear dimensions along x, along y and aligned', () => {
    const base = { type: 'linear', a: [0, 0, 0], b: [3, 4, 0], line: [1, 6, 0], plane: WORLD_XY, height: 0.5 } satisfies Partial<Note>;
    expect(noteMeasure({ ...base, axis: 'x' })).toBeCloseTo(3, 12);
    expect(noteMeasure({ ...base, axis: 'y' })).toBeCloseTo(4, 12);
    expect(noteMeasure({ ...base, axis: 'aligned' })).toBeCloseTo(5, 12);
    expect(noteText({ ...base, axis: 'aligned' })).toBe('5');
    expect(noteText({ ...base, axis: 'x', text: 'about <> mm' })).toBe('about 3 mm');
    const look = noteLook({ ...base, axis: 'x' });
    // Two extension lines, the dimension line and two arrowheads; the line lies at the height picked.
    expect(look.lines).toHaveLength(5);
    expect(look.lines[2]).toEqual([
      [0, 6, 0],
      [3, 6, 0],
    ]);
    expect(look.labels[0]?.text).toBe('3');
    expect(tidy(2.5)).toBe('2.5');
    expect(tidy(10)).toBe('10');
    expect(tidy(1.005, 2)).toBe('1');
  });
  it('measures angles, radii and diameters', () => {
    const angle: Note = { type: 'angle', center: [0, 0, 0], a: [5, 0, 0], b: [0, 3, 0], at: [2, 2, 0], plane: WORLD_XY, height: 0.4 };
    expect(noteMeasure(angle)).toBeCloseTo(90, 9);
    expect(noteText(angle)).toBe('90°');
    const arcLine = noteLook(angle).lines[0] as Vec3[];
    for (const p of arcLine) expect(Math.hypot(p[0], p[1])).toBeCloseTo(Math.hypot(2, 2), 9);
    expect(noteText({ type: 'radius', center: [0, 0, 0], on: [5, 0, 0], at: [7, 2, 0], height: 0.4 })).toBe('R5');
    expect(noteText({ type: 'diameter', center: [0, 0, 0], on: [5, 0, 0], at: [7, 2, 0], height: 0.4 })).toBe('Ø10');
    expect(noteLook({ type: 'diameter', center: [0, 0, 0], on: [5, 0, 0], at: [7, 2, 0], height: 0.4 }).lines[0]?.[0]).toEqual([-5, 0, 0]);
  });
  it('fills regions with triangles and hatch lines, holes left out', () => {
    const outer: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const hole: [number, number][] = [
      [4, 4],
      [6, 4],
      [6, 6],
      [4, 6],
    ];
    const t = triangulate(outer, [hole]);
    let area = 0;
    for (let k = 0; k < t.triangles.length; k += 3) {
      const [a, b, c] = [t.points[t.triangles[k] as number], t.points[t.triangles[k + 1] as number], t.points[t.triangles[k + 2] as number]] as [[number, number], [number, number], [number, number]];
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    }
    expect(area).toBeCloseTo(96, 9);
    expect(nest([outer, hole])).toHaveLength(1);
    expect(nest([outer, hole])[0]?.holes).toHaveLength(1);
    const lift = (l: [number, number][]) => l.map(([x, y]) => [x, y, 0] as Vec3);
    const hatch: Note = { type: 'hatch', loops: [lift(outer), lift(hole)], plane: WORLD_XY, pattern: 'Lines', angle: 0, spacing: 1 };
    const look = noteLook(hatch);
    // Two outlines, and level lines at y = 0…10: those through the hole come in two pieces.
    const runs = look.lines.slice(2);
    expect(runs.filter((l) => Math.abs((l[0] as Vec3)[1] - 5) < 1e-9)).toHaveLength(2);
    expect(runs.filter((l) => Math.abs((l[0] as Vec3)[1] - 2) < 1e-9)).toHaveLength(1);
    const solid = noteLook({ ...hatch, pattern: 'Solid' });
    expect(solid.fill?.indices.length).toBeGreaterThan(0);
    expect(noteLook({ ...hatch, pattern: 'Cross' }).lines.length).toBeGreaterThan(look.lines.length);
  });
  it('moves and scales with a transform', () => {
    const dim: Note = { type: 'linear', a: [0, 0, 0], b: [3, 0, 0], line: [0, 2, 0], plane: WORLD_XY, axis: 'x', height: 0.5 };
    const big = transformNote(dim, scaling([0, 0, 0], 2));
    expect(noteMeasure(big)).toBeCloseTo(6, 12);
    expect(big.type === 'linear' && big.height).toBeCloseTo(1, 12);
    const moved = transformNote({ type: 'dot', at: [1, 1, 1], text: 'A' }, translation([1, 0, 0]));
    expect(notePoints(moved)).toEqual([[2, 1, 1]]);
    expect(noteLook(moved).labels[0]).toMatchObject({ text: 'A', screen: true, dot: true });
  });
});

describe('meshes', () => {
  it('makes closed primitives of the right size', () => {
    const box = boxMesh(at([1, 1, 1]), 2, 3, 4);
    expect(isClosedMesh(box)).toBe(true);
    expect(meshVolume(box).volume).toBeCloseTo(24, 9);
    expect(meshArea(box)).toBeCloseTo(52, 9);
    expect(vertexCount(box)).toBe(8);
    expect(dist(meshVolume(box).centroid, [2, 2.5, 3])).toBeLessThan(1e-9);
    const ball = sphereMesh(WORLD_XY, 2, 48, 24);
    expect(isClosedMesh(ball)).toBe(true);
    expect(meshVolume(ball).volume / ((4 / 3) * Math.PI * 8)).toBeGreaterThan(0.98);
    const ico = icoSphere(WORLD_XY, 2, 3);
    expect(isClosedMesh(ico)).toBe(true);
    expect(faceCount(ico)).toBe(20 * 4 ** 3);
    const can = cylinderMesh(WORLD_XY, 1, 1, 5, 64);
    expect(isClosedMesh(can)).toBe(true);
    expect(meshVolume(can).volume).toBeCloseTo(Math.PI * 5, 1);
    expect(isClosedMesh(cylinderMesh(WORLD_XY, 2, 0, 3))).toBe(true);
    expect(isClosedMesh(cylinderMesh(WORLD_XY, 1, 1, 5, 24, false))).toBe(false);
    const ring = torusMesh(WORLD_XY, 5, 1, 64, 32);
    expect(isClosedMesh(ring)).toBe(true);
    expect(meshVolume(ring).volume / (2 * Math.PI * Math.PI * 5)).toBeGreaterThan(0.98);
  });
  it('welds, splits, turns faces and closes holes', () => {
    const box = boxMesh(WORLD_XY, 1, 1, 1);
    const loose = unweld(box);
    expect(vertexCount(loose)).toBe(36);
    expect(vertexCount(weld(loose))).toBe(8);
    const two = joinMeshes([box, boxMesh(at([5, 0, 0]), 1, 1, 1)]);
    expect(splitDisjoint(two)).toHaveLength(2);
    // One triangle turned the wrong way is turned back, and out stays out.
    const bad = { positions: box.positions, indices: [box.indices[0] as number, box.indices[2] as number, box.indices[1] as number, ...box.indices.slice(3)] };
    const fixed = unifyNormals(bad);
    let signed = 0;
    for (let k = 0; k < fixed.indices.length; k += 3) {
      const p = (i: number): Vec3 => [fixed.positions[i * 3] as number, fixed.positions[i * 3 + 1] as number, fixed.positions[i * 3 + 2] as number];
      const [a, b, c] = [p(fixed.indices[k] as number), p(fixed.indices[k + 1] as number), p(fixed.indices[k + 2] as number)];
      signed += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    expect(signed).toBeCloseTo(1, 9);
    expect(meshVolume(flipMesh(box)).volume).toBeCloseTo(1, 9);
    const open = cylinderMesh(WORLD_XY, 1, 1, 2, 24, false);
    expect(nakedEdges(open)).toHaveLength(2);
    expect(isClosedMesh(fillHoles(open))).toBe(true);
    const sheet = planeMesh(WORLD_XY, 4, 2, 4, 2);
    const border = nakedEdges(sheet);
    expect(border).toHaveLength(1);
    expect((border[0] as Vec3[]).length).toBe(13);
  });
  it('smooths, subdivides and thickens', () => {
    const sheet = planeMesh(WORLD_XY, 4, 4, 4, 4);
    const bumpy = { ...sheet, positions: sheet.positions.map((v, i) => (i === 12 * 3 + 2 ? 1 : v)) };
    const calm = smoothMesh(bumpy, 10, 0.5);
    expect(Math.abs(calm.positions[12 * 3 + 2] as number)).toBeLessThan(0.3);
    expect(calm.positions[2]).toBe(0);
    expect(faceCount(subdivideMesh(sheet))).toBe(faceCount(sheet) * 4);
    const slab = offsetMesh(sheet, 0.5, true);
    expect(isClosedMesh(slab)).toBe(true);
    expect(meshVolume(slab).volume).toBeCloseTo(8, 9);
    expect(meshVolume(offsetMesh(sheet, -0.5, true)).volume).toBeCloseTo(8, 9);
  });
  it('cuts sections and answers nearest, ray and inside questions', () => {
    const box = boxMesh(WORLD_XY, 2, 3, 4);
    const cut = meshSection(box, at([0, 0, 1]));
    expect(cut).toHaveLength(1);
    let len = 0;
    const loop = cut[0] as Vec3[];
    for (let i = 0; i + 1 < loop.length; i++) len += dist(loop[i] as Vec3, loop[i + 1] as Vec3);
    expect(len).toBeCloseTo(10, 9);
    expect(closestOnMesh(box, [1, 1, 9]).point).toEqual([1, 1, 4]);
    expect(closestOnMesh(box, [5, 6, 7]).distance).toBeCloseTo(Math.hypot(3, 3, 3), 9);
    expect(rayMesh(box, [1, 1, 10], [0, 0, -1])?.distance).toBeCloseTo(6, 9);
    expect(rayMesh(box, [9, 9, 10], [0, 0, -1])).toBeNull();
    expect(insideMesh(box, [1, 1, 1])).toBe(true);
    expect(insideMesh(box, [3, 1, 1])).toBe(false);
  });
  it('builds hulls, Delaunay triangles and Voronoi cells', () => {
    const pts: Vec3[] = [];
    for (const x of [0, 2]) for (const y of [0, 2]) for (const z of [0, 2]) pts.push([x, y, z]);
    pts.push([1, 1, 1], [0.5, 1.5, 1], [1, 0.2, 1.8]);
    const hull = convexHull(pts);
    expect(vertexCount(hull)).toBe(8);
    expect(isClosedMesh(hull)).toBe(true);
    expect(meshVolume(hull).volume).toBeCloseTo(8, 9);
    expect(() =>
      convexHull([
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [1, 1, 0],
      ]),
    ).toThrow(/plane/);
    const flat: Vec3[] = [
      [0, 0, 0],
      [4, 0, 0],
      [4, 4, 0],
      [0, 4, 0],
      [2, 2, 0],
    ];
    const tri = delaunay(flat, WORLD_XY);
    expect(faceCount(tri)).toBe(4);
    expect(meshArea(tri)).toBeCloseTo(16, 9);
    const cells = voronoi(flat, WORLD_XY, [-1, -1], [5, 5]);
    expect(cells).toHaveLength(5);
    // The middle point's cell is the square turned on its corner between the four others.
    const mid = cells[4] as Vec3[];
    expect(mid.every((p) => Math.abs(Math.abs(p[0] - 2) + Math.abs(p[1] - 2) - 2) < 1e-9)).toBe(true);
  });
  it('reduces a mesh and joins solids', async () => {
    const ball = icoSphere(WORLD_XY, 2, 4);
    const less = await reduceMesh(ball, 0.25);
    expect(faceCount(less)).toBeLessThan(faceCount(ball) * 0.3);
    expect(meshVolume(less).volume / meshVolume(ball).volume).toBeGreaterThan(0.95);
    const a = boxMesh(WORLD_XY, 2, 2, 2);
    const b = boxMesh(at([1, 1, 1]), 2, 2, 2);
    expect(meshVolume(await meshBoolean(a, b, 'union')).volume).toBeCloseTo(15, 6);
    expect(meshVolume(await meshBoolean(a, b, 'difference')).volume).toBeCloseTo(7, 6);
    expect(meshVolume(await meshBoolean(a, b, 'intersection')).volume).toBeCloseTo(1, 6);
  });
});

describe('analysis', () => {
  it('colours by a ramp over a range that ignores spikes', () => {
    expect(ramp(0)[2]).toBeGreaterThan(0.8);
    expect(ramp(1)[0]).toBeGreaterThan(0.8);
    const values = [...Array.from({ length: 200 }, (_, i) => i / 200), 1e9];
    const [lo, hi] = autoRange(values);
    expect(lo).toBeLessThan(0.05);
    expect(hi).toBeLessThan(1.01);
    expect(colours([0, 1, Number.NaN], 0, 1)).toHaveLength(9);
    expect(autoRange([2, 2, 2])[0]).toBeLessThan(2);
  });
  it('measures curvature of meshes and of surfaces', () => {
    const ball = icoSphere(WORLD_XY, 2, 3);
    const gauss = meshCurvature(ball.positions, ball.indices, 'Gaussian');
    const mean = meshCurvature(ball.positions, ball.indices, 'Mean');
    const avg = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(avg(gauss)).toBeCloseTo(0.25, 2);
    expect(Math.abs(avg(mean))).toBeCloseTo(0.5, 1);
    expect(avg(meshCurvature(ball.positions, ball.indices, 'MinRadius'))).toBeCloseTo(2, 0);
    // The same when every triangle has corners of its own, as polysurface meshes do at their edges.
    const loose = unweld(ball);
    expect(avg(meshCurvature(loose.positions, loose.indices, 'Gaussian'))).toBeCloseTo(0.25, 2);
    const flat = planeMesh(WORLD_XY, 2, 2, 4, 4);
    const k = meshCurvature(flat.positions, flat.indices, 'Gaussian');
    expect(Number.isNaN(k[0] as number)).toBe(true);
    expect(k[12]).toBeCloseTo(0, 9);
    const sphere = revolve(arc([0, 0, 0], [1, 0, 0], [0, 0, 1], 3, -1, 1), [0, 0, 0], [0, 0, 1]);
    const m = surfaceCurvatureMesh(sphere, 'Gaussian', 12);
    expect(m.values[40]).toBeCloseTo(1 / 9, 3);
    expect(surfaceCurvatureMesh(sphere, 'MaxRadius', 12).values[40]).toBeCloseTo(3, 2);
  });
  it('measures draft angles', () => {
    const d = draftAngles([0, 0, 1, 1, 0, 0, 0, 0, -1, 1, 0, 1], [0, 0, 1]);
    expect(Array.from(d).map((v) => Math.round(v))).toEqual([90, 0, -90, 45]);
  });
});
