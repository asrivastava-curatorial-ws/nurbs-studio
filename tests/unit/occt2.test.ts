/**
 * NURBS Studio's further OpenCascade operations, run in Node on the bindings the app uses:
 * pipes, sweeps, solid lofts, extrusions, revolutions, offsets, patches, flat regions,
 * sections, changing fillets, fillets between surfaces, checks, measures and drawings.
 */
import { setOC } from 'replicad';
import opencascade from 'replicad-opencascadejs';
import { beforeAll, describe, expect, it } from 'vitest';
import { arc, circle, curveLength, dist, extrude, interpolate, line, type NurbsCurve, type NurbsSurface, planeSurface, polyline, surfacePoint, type Vec3 } from '../../src/lib/nurbs/core';
import { surfaceArea, WORLD_XY } from '../../src/lib/nurbs/more';
import { type OcShape, OPS } from '../../src/lib/nurbs/occt-ops';
import { MORE_OPS } from '../../src/lib/nurbs/occt-ops-2';

beforeAll(async () => {
  const oc = await (opencascade as unknown as () => Promise<unknown>)();
  setOC(oc as Parameters<typeof setOC>[0]);
}, 60_000);

const run = <T>(op: string, args: Record<string, unknown>): T => (MORE_OPS[op] as (a: Record<string, unknown>) => unknown)(args) as T;
const core = (op: string, args: Record<string, unknown>): unknown => (OPS[op] as (a: Record<string, unknown>) => unknown)(args);
const box = () => core('box', { min: [0, 0, 0], max: [10, 10, 5] }) as OcShape;
const square = polyline([
  [0, 0, 0],
  [4, 0, 0],
  [4, 4, 0],
  [0, 4, 0],
  [0, 0, 0],
]);

describe('making solids', () => {
  it('runs a pipe along a curve, capped and tapering', () => {
    const pipe = run<OcShape>('pipe', { curve: line([0, 0, 0], [0, 0, 10]), radius: 1, cap: true });
    expect(pipe.solid).toBe(true);
    expect(pipe.volume).toBeCloseTo(Math.PI * 10, 4);
    const open = run<OcShape>('pipe', { curve: line([0, 0, 0], [0, 0, 10]), radius: 1, cap: false });
    expect(open.solid).toBe(false);
    expect(open.area).toBeCloseTo(2 * Math.PI * 10, 4);
    const bent = run<OcShape>('pipe', {
      curve: interpolate(
        [
          [0, 0, 0],
          [5, 0, 3],
          [10, 4, 3],
          [14, 4, 8],
        ],
        3,
      ),
      radius: 0.5,
      cap: true,
    });
    expect(bent.solid).toBe(true);
    expect(bent.volume).toBeGreaterThan(10);
    const cone = run<OcShape>('pipe', { curve: line([0, 0, 0], [0, 0, 9]), radius: 2, radius2: 1, cap: true });
    expect(cone.volume).toBeCloseTo((Math.PI * 9 * (4 + 2 + 1)) / 3, 1);
  });
  it('sweeps a closed profile into a solid and lofts closed sections', () => {
    const swept = run<OcShape>('sweep', { rail: line([0, 0, 0], [0, 0, 6]), profiles: [square], solid: true });
    expect(swept.solid).toBe(true);
    expect(swept.volume).toBeCloseTo(96, 4);
    const lofted = run<OcShape>('loftShape', { curves: [circle([0, 0, 0], [0, 0, 1], 2), circle([0, 0, 5], [0, 0, 1], 2)], solid: true, ruled: true });
    expect(lofted.solid).toBe(true);
    expect(lofted.volume).toBeCloseTo(Math.PI * 4 * 5, 3);
    const skin = run<OcShape>('loftShape', { curves: [circle([0, 0, 0], [0, 0, 1], 2), circle([0, 0, 5], [0, 0, 1], 2)], solid: false, ruled: true });
    expect(skin.solid).toBe(false);
  });
  it('makes ellipsoids and pyramids', () => {
    const e = run<OcShape>('ellipsoid', { plane: { ...WORLD_XY, o: [5, 0, 0] }, rx: 3, ry: 2, rz: 1 });
    expect(e.volume).toBeCloseTo((4 / 3) * Math.PI * 6, 2);
    const p = run<OcShape>('pyramid', {
      base: [
        [0, 0, 0],
        [4, 0, 0],
        [4, 4, 0],
        [0, 4, 0],
      ],
      apex: [2, 2, 6],
    });
    expect(p.solid).toBe(true);
    expect(p.volume).toBeCloseTo(32, 4);
  });
  it('extrudes and revolves curves and surfaces', () => {
    const solids = run<OcShape[]>('extrudeShape', { curves: [square, circle([2, 2, 0], [0, 0, 1], 1)], vector: [0, 0, 3], solid: true });
    expect(solids).toHaveLength(1);
    // The circle inside the square is a hole through it.
    expect(solids[0]?.volume).toBeCloseTo((16 - Math.PI) * 3, 3);
    const walls = run<OcShape[]>('extrudeShape', { curves: [square], vector: [0, 0, 3], solid: false });
    expect(walls[0]?.solid).toBe(false);
    expect(walls[0]?.area).toBeCloseTo(48, 4);
    const slab = run<OcShape[]>('extrudeShape', { items: [{ surface: planeSurface([0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]) }], vector: [0, 0, 5] });
    expect(slab[0]?.solid).toBe(true);
    expect(slab[0]?.volume).toBeCloseTo(20, 6);
    const ring = run<OcShape[]>('revolveShape', { curves: [circle([5, 0, 0], [0, 1, 0], 1)], origin: [0, 0, 0], axis: [0, 0, 1], solid: true });
    expect(ring[0]?.solid).toBe(true);
    expect(ring[0]?.volume).toBeCloseTo(2 * Math.PI * Math.PI * 5, 2);
    const half = run<OcShape[]>('revolveShape', { curves: [line([2, 0, 0], [2, 0, 4])], origin: [0, 0, 0], axis: [0, 0, 1], angle: Math.PI });
    expect(half[0]?.area).toBeCloseTo(Math.PI * 2 * 4, 3);
  });
});

describe('surfaces from curves', () => {
  it('fills closed flat curves, holes cut out', () => {
    const faces = run<OcShape[]>('planarCurves', { curves: [square, circle([2, 2, 0], [0, 0, 1], 1), circle([20, 0, 0], [0, 0, 1], 2)] });
    expect(faces.map((f) => Number(f.area.toFixed(3))).sort((x, y) => x - y)).toEqual([Number((Math.PI * 4).toFixed(3)), Number((16 - Math.PI).toFixed(3))].sort((x, y) => x - y));
    expect(() => run('planarCurves', { curves: [line([0, 0, 0], [1, 0, 0])] })).toThrow(/closed/);
    // Lines that close up when joined count as one closed curve.
    const tri = run<OcShape[]>('planarCurves', { curves: [line([0, 0, 0], [4, 0, 0]), line([4, 0, 0], [0, 3, 0]), line([0, 3, 0], [0, 0, 0])] });
    expect(tri[0]?.area).toBeCloseTo(6, 6);
  });
  it('patches through edge curves and points', () => {
    const edges = [line([0, 0, 0], [4, 0, 0]), line([4, 0, 0], [4, 4, 0]), line([4, 4, 0], [0, 4, 0]), line([0, 4, 0], [0, 0, 0])];
    const flat = run<OcShape>('patch', { curves: edges });
    expect(flat.area).toBeCloseTo(16, 2);
    const domed = run<OcShape>('patch', { curves: edges, points: [[2, 2, 1.5]] });
    expect(domed.area).toBeGreaterThan(16.5);
    const round = run<OcShape>('patch', { curves: [circle([0, 0, 0], [0, 0, 1], 2)], points: [[0, 0, 1]] });
    expect(round.area).toBeGreaterThan(Math.PI * 4);
  });
  it('offsets and thickens', () => {
    const sheet = planeSurface([0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0]);
    const up = run<OcShape>('offsetShape', { item: { surface: sheet }, distance: 2 });
    expect(up.area).toBeCloseTo(16, 6);
    expect(Math.abs(up.mesh.vertices[2] as number)).toBeCloseTo(2, 6);
    const thick = run<OcShape>('offsetShape', { item: { surface: sheet }, distance: 0.5, solid: true });
    expect(thick.solid).toBe(true);
    expect(thick.volume).toBeCloseTo(8, 6);
    const bigger = run<OcShape>('offsetShape', { item: { brep: box().brep }, distance: 1 });
    expect(bigger.volume).toBeGreaterThan(12 * 12 * 7 - 60);
    expect(bigger.volume).toBeLessThan(12 * 12 * 7 + 1e-6);
  });
});

describe('cutting and rounding', () => {
  it('cuts sections with planes', () => {
    const out = run<{ curves: NurbsCurve[] }[]>('sections', { items: [{ brep: box().brep }], planes: [1, 2, 3].map((z) => ({ ...WORLD_XY, o: [0, 0, z] })), size: 100 });
    expect(out).toHaveLength(3);
    for (const s of out) {
      expect(s.curves).toHaveLength(1);
      expect(curveLength(s.curves[0] as NurbsCurve)).toBeCloseTo(40, 6);
    }
  });
  it('fillets an edge with a radius that changes along it', () => {
    const b = box();
    const even = run<OcShape>('filletVariable', { brep: b.brep, edges: [0], r1: 1, r2: 1 });
    const growing = run<OcShape>('filletVariable', { brep: b.brep, edges: [0], r1: 0.5, r2: 2 });
    expect(even.solid && growing.solid).toBe(true);
    expect(even.volume).toBeLessThan(500);
    expect(growing.volume).toBeLessThan(500);
    expect(Math.abs(growing.volume - even.volume)).toBeGreaterThan(0.05);
    expect(growing.faces).toBe(7);
  });
  it('fillets between two surfaces that cross', () => {
    const floor = planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]);
    const wall = planeSurface([5, 0, -5], [5, 10, -5], [5, 10, 5], [5, 0, 5]);
    const out = run<OcShape[]>('filletSurfaces', { a: { surface: floor }, b: { surface: wall }, pickA: [1, 5, 0], pickB: [5, 5, 4], r1: 1 });
    expect(out).toHaveLength(1);
    const made = out[0] as OcShape;
    expect(made.faces).toBe(3);
    // Floor up to x = 4, a quarter round of radius 1, the wall from z = 1 to 5.
    expect(made.area).toBeCloseTo(40 + (Math.PI / 2) * 10 + 40, 3);
    expect(() => run('filletSurfaces', { a: { surface: floor }, b: { surface: planeSurface([0, 0, 9], [1, 0, 9], [1, 1, 9], [0, 1, 9]) }, pickA: [1, 5, 0], pickB: [0, 0, 9], r1: 1 })).toThrow(
      /do not meet/,
    );
  });
  it('joins flat regions and takes one from another', () => {
    const a = square;
    const b = polyline([
      [2, 2, 0],
      [6, 2, 0],
      [6, 6, 0],
      [2, 6, 0],
      [2, 2, 0],
    ]);
    const area = (kind: string) => run<{ shapes: OcShape[] }>('regionBoolean', { a: [a], b: [b], kind }).shapes.reduce((s, f) => s + f.area, 0);
    expect(area('union')).toBeCloseTo(28, 6);
    expect(area('difference')).toBeCloseTo(12, 6);
    expect(area('intersection')).toBeCloseTo(4, 6);
    const outline = run<{ curves: NurbsCurve[] }>('regionBoolean', { a: [a], b: [b], kind: 'union' }).curves;
    expect(outline).toHaveLength(1);
    expect(curveLength(outline[0] as NurbsCurve)).toBeCloseTo(24, 6);
  });
});

describe('asking about shapes', () => {
  it('checks, counts and measures', () => {
    const b = box();
    const check = run<{ valid: boolean; faces: number; edges: number; vertices: number; naked: number; nonManifold: number; solid: boolean }>('check', { item: { brep: b.brep } });
    expect(check).toMatchObject({ valid: true, faces: 6, edges: 12, vertices: 8, naked: 0, nonManifold: 0, solid: true });
    const sheet = run<{ naked: number; faces: number }>('check', { item: { surface: planeSurface([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]) } });
    expect(sheet).toMatchObject({ naked: 4, faces: 1 });
    const kinds = run<{ naked: NurbsCurve[]; interior: NurbsCurve[] }>('edgeKinds', { item: { brep: b.brep } });
    expect(kinds.naked).toHaveLength(0);
    expect(kinds.interior).toHaveLength(12);
    const props = run<{ volume: number; volumeCentre: Vec3; area: number; min: Vec3; max: Vec3 }>('properties', { item: { brep: b.brep } });
    expect(props.volume).toBeCloseTo(500, 6);
    expect(props.area).toBeCloseTo(400, 6);
    expect(dist(props.volumeCentre, [5, 5, 2.5])).toBeLessThan(1e-6);
    expect(dist(props.min, [0, 0, 0])).toBeLessThan(1e-3);
    expect(dist(props.max, [10, 10, 5])).toBeLessThan(1e-3);
    const faces = run<{ area: number; normal: Vec3; flat: boolean }[]>('faces', { item: { brep: b.brep } });
    expect(faces).toHaveLength(6);
    expect(faces.every((f) => f.flat)).toBe(true);
    expect(faces.map((f) => f.area).reduce((x, y) => x + y)).toBeCloseTo(400, 6);
    const d = run<{ distance: number; a: Vec3; b: Vec3 }>('distance', { a: { brep: b.brep }, b: { point: [15, 5, 2] } });
    expect(d.distance).toBeCloseTo(5, 9);
    expect(dist(d.a, [10, 5, 2])).toBeLessThan(1e-6);
    const between = run<{ distance: number }>('distance', { a: { curve: line([0, 0, 0], [1, 0, 0]) }, b: { curve: line([0, 3, 4], [1, 3, 4]) } });
    expect(between.distance).toBeCloseTo(5, 9);
  });
  it('merges faces that lie on one surface', () => {
    const halves = core('booleanSplit', { target: { brep: box().brep }, cutters: [{ curve: line([-1, 5, 0], [11, 5, 0]) }], direction: [0, 0, 1], size: 100 }) as OcShape[];
    const joined = core('boolean', { a: (halves[0] as OcShape).brep, b: [(halves[1] as OcShape).brep], kind: 'union' }) as OcShape;
    const merged = run<{ shape: OcShape; before: number; after: number }>('mergeFaces', { brep: joined.brep });
    expect(merged.after).toBe(6);
    expect(merged.shape.volume).toBeCloseTo(500, 6);
  });
  it('gives back the surfaces under trimmed faces', () => {
    const sheet = planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]);
    const trimmed = (core('trim', { target: { surface: sheet }, cutters: [{ curve: circle([5, 5, 0], [0, 0, 1], 2) }], pick: [5, 5, 0], direction: [0, 0, 1], size: 100 }) as { shapes: OcShape[] })
      .shapes[0] as OcShape;
    const whole = run<NurbsSurface[]>('untrim', { item: { brep: trimmed.brep } });
    expect(whole).toHaveLength(1);
    expect(surfaceArea(whole[0] as NurbsSurface).area).toBeCloseTo(100, 6);
    const tube = extrude(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 2, 0, Math.PI), [0, 0, 5]);
    const same = run<NurbsSurface[]>('untrim', { item: { surface: tube } });
    expect(surfaceArea(same[0] as NurbsSurface).area).toBeCloseTo(Math.PI * 2 * 5, 6);
    const sides = run<NurbsSurface[]>('untrim', { item: { brep: (core('cylinder', { radius: 2, height: 5, base: [0, 0, 0] }) as OcShape).brep } });
    expect(sides).toHaveLength(3);
    // The round side is rebuilt through points: near, not exact.
    const round = sides.find((s) => s.points.length > 2) as NurbsSurface;
    const p = surfacePoint(round, 0.3, 0.6);
    expect(Math.hypot(p[0], p[1])).toBeCloseTo(2, 3);
  });
  it('draws with hidden lines from any direction', () => {
    const out = run<{ visible: string[]; hidden: string[] }>('drawing', { items: [{ brep: box().brep }], direction: [1, -1, 1], up: [0, 0, 1] });
    // From a corner nine edges of a box are seen and three are hidden; edges that run on are one path.
    expect(out.visible.length).toBeGreaterThan(2);
    expect(out.hidden.length).toBeGreaterThan(0);
    expect(out.visible.join(' ')).toMatch(/^M/);
    const top = run<{ visible: string[]; hidden: string[] }>('drawing', { items: [{ brep: box().brep }], direction: [0, 0, 1], up: [0, 1, 0] });
    expect(top.visible.join(' ')).toMatch(/M/);
  });
});
