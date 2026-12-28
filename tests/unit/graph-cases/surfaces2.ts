/** Cases for graph-surfaces2.ts: boxes, moments, where points lie to a solid, lofts with options, spheres through points, SubDs, carried trims, edges picked by what they are. */
import { expect } from 'vitest';
import {
  arc,
  circle,
  closestParam,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  extrude,
  type NurbsCurve,
  type NurbsSurface,
  planeSurface,
  polyline,
  surfacePoint,
  type Vec3,
} from '../../../src/lib/nurbs/core';
import type { Plane, Value } from '../../../src/lib/nurbs/graph';
import { subdMesh } from '../../../src/lib/nurbs/graph-geo';
import { quadSphere } from '../../../src/lib/nurbs/graph-surfaces2';
import { boxMesh, meshVolume, type TriMesh, weld } from '../../../src/lib/nurbs/mesh';
import { ellipse, surfaceClosest, WORLD_XY } from '../../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { boxCage, type Cage } from '../../../src/lib/nurbs/subd';
import { limitPositions } from '../../../src/lib/nurbs/subd-more';
import { bad, C, crvOf, DOM, type GCase, g, gm, L, list, n, near, P, p, S, V, vec, XY } from './kit';

const poly = (...pts: Vec3[]): NurbsCurve => polyline(pts);
const SHEET = planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]);
const BIG = planeSurface([0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0]);
const BOXV: Value = { t: 'box', plane: { t: 'plane', o: [1, 2, 3], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, x: { a: 0, b: 4 }, y: { a: 0, b: 5 }, z: { a: 0, b: 6 } };
const cube: TriMesh = weld(boxMesh(WORLD_XY, 10, 10, 10), 1e-9);
const CAGE: Cage = boxCage([0, 0, 0], [10, 10, 10]);
const SUBD: Value = { t: 'subd', cage: CAGE };
const RECT = C(poly([1, 1, 0], [5, 1, 0], [5, 3, 0], [1, 3, 0], [1, 1, 0]));
/** Part of a cylinder of radius 5 about the z axis. */
const BEND = extrude(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 5, 0, Math.PI / 2), [0, 0, 8]);
const THREE = [C(poly([0, 0, 0], [10, 0, 0])), C(poly([0, 5, 4], [10, 5, 4])), C(poly([0, 10, 0], [10, 10, 0]))];

const brepV = (b: OcShape): Value => ({ t: 'brep', b });
const shape = (v: unknown): OcShape => {
  expect((v as { t?: string }).t).toBe('brep');
  return (v as { b: OcShape }).b;
};
const srfOf = (v: unknown): NurbsSurface => {
  expect((v as { t?: string }).t).toBe('srf');
  return (v as { s: NurbsSurface }).s;
};
const cageOf = (v: unknown): Cage => {
  expect((v as { t?: string }).t).toBe('subd');
  return (v as { cage: Cage }).cage;
};
const at = (s: NurbsSurface, u: number, v: number): Vec3 => {
  const [u0, u1] = [s.knotsU[s.degreeU] as number, s.knotsU[s.points.length] as number];
  const [v0, v1] = [s.knotsV[s.degreeV] as number, s.knotsV[(s.points[0] as Vec3[]).length] as number];
  return surfacePoint(s, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
};
/** How far a point lies from a surface. */
const offS = (s: NurbsSurface, q: Vec3): number => dist(surfacePoint(s, ...surfaceClosest(s, q)), q);
const offC = (c: NurbsCurve, q: Vec3): number => dist(curvePoint(c, closestParam(c, q)), q);

const box10 = () => occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
const ball = (centre: Vec3, radius: number) => occt<OcShape>('sphere', { center: centre, radius });
/** A flat face of 10 by 10 with a round hole of radius 2 in its middle. */
const holed = () =>
  occt<OcShape>('trimmedBy', {
    surface: SHEET,
    loops: [[poly([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 0])], [circle([5, 5, 0], [0, 0, 1], 2)]],
  });
/** A box with its top taken off. */
const openBox = async () => {
  const faces = await occt<OcShape[]>('explode', { brep: (await box10()).brep });
  const five = faces.filter((f) => !f.mesh.vertices.every((_v, i) => i % 3 !== 2 || Math.abs((f.mesh.vertices[i] as number) - 10) < 1e-9));
  expect(five).toHaveLength(5);
  const joined = await occt<{ shape: OcShape }[]>('join', { items: five.map((f) => ({ brep: f.brep })), tolerance: 1e-6 });
  return (joined[0] as { shape: OcShape }).shape;
};
/** An L of 10 by 10 by 10 with a quarter cut out of it. */
const ell = async () => occt<OcShape>('boolean', { a: (await box10()).brep, b: [(await occt<OcShape>('box', { min: [5, 5, -1], max: [11, 11, 11] })).brep], kind: 'difference' });

export const SURFACE2_CASES: readonly GCase[] = [
  g('f.boxcorners', [BOXV], (o) => {
    expect(o.map(p)).toEqual([
      [1, 2, 3],
      [5, 2, 3],
      [5, 7, 3],
      [1, 7, 3],
      [1, 2, 9],
      [5, 2, 9],
      [5, 7, 9],
      [1, 7, 9],
    ]);
  }),
  // Anything else is taken as the box round it.
  gm(
    'f.boxcorners',
    async () => [brepV(await ball([0, 0, 0], 3))],
    (o) => {
      near(p(o[0]), [-3, -3, -3], 6);
      near(p(o[6]), [3, 3, 3], 6);
    },
  ),
  bad('f.boxcorners', [5], /Expected a box/),
  g('f.boxprops', [BOXV], (o) => {
    expect(p(o[0])).toEqual([3, 4.5, 6]);
    expect(vec(o[1])).toEqual([4, 5, 6]);
    expect(o.slice(2)).toEqual([148, 120, 0]);
  }),
  g('f.boxprops', [{ ...(BOXV as object), z: { a: 0, b: 0 } } as Value], (o) => expect(o.slice(2)).toEqual([40, 0, 1])),
  g('f.debox', [BOXV], (o) => {
    expect((o[0] as Plane).o).toEqual([1, 2, 3]);
    expect(o.slice(1)).toEqual([DOM(0, 4), DOM(0, 5), DOM(0, 6)]);
  }),
  g('f.evalbox', [BOXV, 0.5, 0.5, 0.5], (o) => {
    expect((o[0] as Plane).o).toEqual([3, 4.5, 6]);
    expect(o[1]).toBe(true);
  }),
  g('f.evalbox', [BOXV, 1.5, 0, 0], (o) => {
    expect((o[0] as Plane).o).toEqual([7, 2, 3]);
    expect(o[1]).toBe(false);
  }),

  gm(
    'b.wireframe',
    async () => [brepV(await box10()), 0],
    (o) => expect(list(o[0])).toHaveLength(12),
  ),
  // One curve each way across each of the six faces, each as long as the box is wide.
  gm(
    'b.wireframe',
    async () => [brepV(await box10()), 1],
    (o) => {
      const wires = list(o[0]).map(crvOf);
      expect(wires).toHaveLength(24);
      for (const w of wires.slice(12)) expect(curveLength(w)).toBeCloseTo(10, 6);
      expect(wires.slice(12).some((w) => offC(w, [5, 5, 10]) < 1e-6)).toBe(true);
    },
  ),
  // Across a face with a hole the curves stop at the hole and start again past it.
  gm(
    'b.wireframe',
    async () => [brepV(await holed()), 1],
    (o) => {
      const wires = list(o[0]).map(crvOf);
      // Its borders, and two pieces of each of the two curves.
      expect(wires.length).toBeGreaterThanOrEqual(2 + 4);
      const across = wires.filter((w) => w.degree === 3 && Math.abs(curveLength(w) - 10) > 1);
      expect(across).toHaveLength(4);
      for (const w of across) expect(offC(w, [5, 5, 0])).toBeGreaterThan(1.5);
    },
  ),
  // The skin of a cube of side a: 6a² of area, and 5a⁴/3 of inertia about each axis through its middle.
  gm(
    'b.areamoments',
    async () => [brepV(await box10())],
    (o) => {
      expect(n(o[0])).toBeCloseTo(600, 6);
      near(p(o[1]), [5, 5, 5], 6);
      near(vec(o[2]), [50000 / 3, 50000 / 3, 50000 / 3], 3);
      near(vec(o[3]), [0, 0, 0], 3);
      near(vec(o[4]), [Math.sqrt(250 / 9), Math.sqrt(250 / 9), Math.sqrt(250 / 9)], 6);
    },
  ),
  // The same of the mesh of a cube, summed over its triangles.
  g('b.areamoments', [{ t: 'mesh', m: cube }], (o) => {
    expect(n(o[0])).toBeCloseTo(600, 9);
    near(vec(o[2]), [50000 / 3, 50000 / 3, 50000 / 3], 6);
    near(vec(o[3]), [0, 0, 0], 6);
  }),
  // A flat plate of 4 by 2 off to one side: its inertia about its own centre, and a product of nought.
  g('b.areamoments', [S(planeSurface([10, 10, 0], [14, 10, 0], [14, 12, 0], [10, 12, 0]))], (o) => {
    expect(n(o[0])).toBeCloseTo(8, 9);
    near(p(o[1]), [12, 11, 0], 9);
    near(vec(o[2]), [(8 * 4) / 12, (8 * 16) / 12, (8 * 20) / 12], 6);
  }),
  bad('b.areamoments', [P(0, 0, 0)], /Area moments are of surfaces, solids and meshes/),
  // A solid cube of side a: a³ of volume, and a⁵/6 of inertia about each axis through its middle.
  gm(
    'b.volmoments',
    async () => [brepV(await box10())],
    (o) => {
      expect(n(o[0])).toBeCloseTo(1000, 6);
      near(p(o[1]), [5, 5, 5], 6);
      near(vec(o[2]), [100000 / 6, 100000 / 6, 100000 / 6], 2);
      near(vec(o[4]), [Math.sqrt(100 / 6), Math.sqrt(100 / 6), Math.sqrt(100 / 6)], 6);
    },
  ),
  g('b.volmoments', [{ t: 'mesh', m: boxMesh({ ...WORLD_XY, o: [3, 4, 5] }, 2, 4, 6) }], (o) => {
    expect(n(o[0])).toBeCloseTo(48, 9);
    const c = p(o[1]);
    // A block of 2 by 4 by 6: about x, its mass times (4² + 6²) / 12.
    near(vec(o[2]), [(48 * 52) / 12, (48 * 40) / 12, (48 * 20) / 12], 6);
    near(vec(o[3]), [0, 0, 0], 6);
    expect(c.every(Number.isFinite)).toBe(true);
  }),
  gm(
    'b.volmoments',
    async () => [brepV(await openBox())],
    () => undefined,
    { fails: /is open: it holds no volume/ },
  ),
  gm(
    'b.closest',
    async () => [P(20, 5, 5), brepV(await box10())],
    (o) => {
      near(p(o[0]), [10, 5, 5], 9);
      near(vec(o[1]), [1, 0, 0], 9);
      expect(n(o[2])).toBeCloseTo(10, 9);
    },
  ),
  gm(
    'b.inbreps',
    async () => [[brepV(await box10()), brepV(await ball([30, 0, 0], 5))], P(31, 0, 0), false],
    (o) => expect(o).toEqual([true, 1]),
  ),
  gm(
    'b.inbreps',
    async () => [[brepV(await box10())], P(100, 0, 0), false],
    (o) => expect(o).toEqual([false, -1]),
  ),
  // On the skin counts, unless strictly inside is asked for.
  gm(
    'b.inbreps',
    async () => [[brepV(await box10())], P(10, 5, 5), false],
    (o) => expect(o).toEqual([true, 0]),
  ),
  gm(
    'b.inbreps',
    async () => [[brepV(await box10())], P(10, 5, 5), true],
    (o) => expect(o).toEqual([false, -1]),
  ),
  g('f.pointintrim', [S(SHEET), P(0.5, 0.5)], (o) => expect(o[0]).toBe(true)),
  g('f.pointintrim', [S(SHEET), P(1.5, 0.5)], (o) => expect(o[0]).toBe(false)),
  // The middle of the face is in its hole; a corner is not.
  gm(
    'f.pointintrim',
    async () => [brepV(await holed()), P(0.5, 0.5)],
    (o) => expect(o[0]).toBe(false),
  ),
  gm(
    'f.pointintrim',
    async () => [brepV(await holed()), P(0.1, 0.1)],
    (o) => expect(o[0]).toBe(true),
  ),
  gm(
    'b.shapein',
    async () => [brepV(await box10()), P(5, 5, 5)],
    (o) => expect(o[0]).toBe(2),
  ),
  gm(
    'b.shapein',
    async () => [brepV(await box10()), P(20, 0, 0)],
    (o) => expect(o[0]).toBe(0),
  ),
  gm(
    'b.shapein',
    async () => [brepV(await box10()), L([5, 5, 5], [20, 5, 5])],
    (o) => expect(o[0]).toBe(1),
  ),
  gm(
    'b.shapein',
    async () => [brepV(await box10()), brepV(await ball([5, 5, 5], 2))],
    (o) => expect(o[0]).toBe(2),
  ),
  // Both ends outside, but it passes through.
  gm(
    'b.shapein',
    async () => [brepV(await box10()), C(poly([-5, 5, 5], [15, 5, 5]))],
    (o) => expect(o[0]).toBe(1),
  ),
  // Round a cylinder of radius 5 the best circle is the cylinder's own; along it there is none.
  g('f.osculating', [S(BEND), P(0.5, 0.5)], (o) => {
    const rings = [o[1], o[2]].filter((v) => (v as { t: string }).t === 'crv').map(crvOf);
    expect(rings).toHaveLength(1);
    const ring = rings[0] as NurbsCurve;
    expect(curveLength(ring)).toBeCloseTo(10 * Math.PI, 3);
    const [a, b] = [curvePoint(ring, curveDomain(ring)[0]), curvePoint(ring, (curveDomain(ring)[0] + curveDomain(ring)[1]) / 2)];
    near([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [0, 0, 4], 4);
    expect([o[1], o[2]].filter((v) => (v as { t: string }).t === 'null')).toHaveLength(1);
  }),
  g('f.principal', [S(BEND), P(0.5, 0.5)], (o) => {
    expect(Math.abs(n(o[1]))).toBeCloseTo(0.2, 6);
    expect(n(o[2])).toBeCloseTo(0, 9);
    // It bends most round the cylinder and not at all along it.
    expect(Math.abs(vec(o[3])[2])).toBeLessThan(1e-9);
    expect(Math.abs(vec(o[4])[2])).toBeCloseTo(1, 9);
    near((o[0] as Plane).o, [5 * Math.SQRT1_2, 5 * Math.SQRT1_2, 4], 9);
  }),

  // Drawn towards its middle curve, not through it: half way up to it in the middle.
  g('f.cploft', [THREE, 2], (o) => near(at(srfOf(o[0]), 0.5, 0.5), [5, 5, 2], 9)),
  bad('f.cploft', [[THREE[0] as Value], 3], /needs two curves at least/),
  g('f.fitloft', [THREE, 3, 0.01], (o) => {
    expect(offS(srfOf(o[0]), [5, 5, 4])).toBeLessThan(0.011);
    expect(offS(srfOf(o[0]), [2, 0, 0])).toBeLessThan(0.011);
  }),
  g('f.loftopts', [false, false, 0, 0, 0], (o) => expect(o[0]).toBe('loft:closed=0;adjust=0;rebuild=0;refit=0;type=0')),
  g('f.loftopts', [true, false, 12, 0.5, 3], (o) => expect(o[0]).toBe('loft:closed=1;adjust=0;rebuild=12;refit=0.5;type=3')),
  // Loft reads them: straight between its curves, the surface is half way up half way to the middle curve.
  g('loft', [THREE, false, 'loft:closed=0;adjust=0;rebuild=0;refit=0;type=3'], (o) => expect(offS(srfOf(o[0]), [5, 2.5, 2])).toBeLessThan(1e-9)),
  // Through its curves, it bulges past that.
  g('loft', [THREE, false, 'loft:closed=0;adjust=0;rebuild=0;refit=0;type=0'], (o) => {
    expect(offS(srfOf(o[0]), [5, 2.5, 2])).toBeGreaterThan(0.2);
    expect(offS(srfOf(o[0]), [5, 5, 4])).toBeLessThan(1e-9);
  }),
  // Closed, it comes back round to its first curve.
  g('loft', [[...THREE, C(poly([0, 5, -4], [10, 5, -4]))], false, 'loft:closed=1;adjust=0;rebuild=0;refit=0;type=0'], (o) => near(at(srfOf(o[0]), 0.5, 1), at(srfOf(o[0]), 0.5, 0), 9)),
  bad('loft', [THREE, false, 'straight please'], /come from the Loft Options component/),
  g('f.extrudealong', [C(poly([0, 0, 0], [0, 2, 0])), C(arc([0, 0, 5], [0, 0, -1], [1, 0, 0], 5, 0, Math.PI / 2))], (o) => {
    // The path runs from the origin to 5, 0, 5: the line arrives there unturned.
    expect(offS(srfOf(o[0]), [5, 0, 5])).toBeLessThan(1e-6);
    expect(offS(srfOf(o[0]), [5, 2, 5])).toBeLessThan(1e-6);
    expect(offS(srfOf(o[0]), [5 * Math.SQRT1_2, 1, 5 - 5 * Math.SQRT1_2])).toBeLessThan(1e-3);
  }),
  g('f.extrudealong', [C(poly([0, 0, 0], [0, 2, 0])), C(poly([1, 1, 1], [4, 1, 1]))], (o) => near(at(srfOf(o[0]), 1, 1), [3, 2, 0], 9)),
  g('f.extrudelinear', [C(poly([0, 0, 0], [1, 0, 0])), undefined, L([0, 0, 0], [0, 0, 5]), undefined], (o) => near(at(srfOf(o[0]), 1, 1), [1, 0, 5], 9)),
  // Given both planes, the curve is carried from the one to the other first.
  g('f.extrudelinear', [C(poly([0, 0, 0], [1, 0, 0])), XY, L([0, 0, 0], [0, 0, 5]), { t: 'plane', o: [10, 0, 0], x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1] }], (o) =>
    near(at(srfOf(o[0]), 1, 1), [10, 1, 5], 9),
  ),
  g('f.fragment', [C(poly([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 0]))], (o) => {
    const made = shape(list(o[0])[0]);
    expect(made.area).toBeCloseTo(100, 6);
    expect(made.faces).toBe(2);
  }),
  // An L of six corners, one of them turning inwards: four triangles that cover it and no more.
  g('f.fragment', [C(poly([0, 0, 0], [10, 0, 0], [10, 4, 0], [4, 4, 0], [4, 10, 0], [0, 10, 0], [0, 0, 0]))], (o) => {
    const made = shape(list(o[0])[0]);
    expect(made.area).toBeCloseTo(64, 6);
    expect(made.faces).toBe(4);
  }),
  bad('f.fragment', [C(poly([0, 0, 0], [10, 0, 0]))], /needs three corners at least/),
  // From radius 1 to radius 2 over a height of 10, capped: the frustum of a cone.
  g('b.pipevar', [C(poly([0, 0, 0], [0, 0, 10])), [0, 1], [1, 2], 1], (o) => {
    expect(shape(o[0]).solid).toBe(true);
    expect(shape(o[0]).volume).toBeCloseTo((Math.PI * 10 * 7) / 3, 3);
  }),
  g('b.pipevar', [C(poly([0, 0, 0], [0, 0, 10])), undefined, [1, 3, 1], 0], (o) => {
    expect(shape(o[0]).solid).toBe(false);
    // It swells in the middle: wider there than a straight pipe of radius 1.
    expect(shape(o[0]).area).toBeGreaterThan(2 * Math.PI * 10 * 1.5);
  }),
  bad('b.pipevar', [C(poly([0, 0, 0], [0, 0, 10])), [0, 0.5, 1], [1, 2], 0], /one radius for each place/),
  bad('b.pipevar', [C(poly([0, 0, 0], [0, 0, 10])), [0, 1], [1, 0], 0], /Every radius of the pipe must be more than nought/),
  // An upright line led round an ellipse of 2 by 1: the surface is an oval tube, 3 high.
  g('f.railrev', [C(poly([2, 0, 0], [2, 0, 3])), C(ellipse(WORLD_XY, 2, 1)), L([0, 0, 0], [0, 0, 1]), false], (o) => {
    const s = srfOf(o[0]);
    for (const [u, v] of [
      [0, 0.1],
      [0.5, 0.3],
      [1, 0.62],
      [0.3, 0.85],
    ] as const) {
      const q = at(s, u, v);
      expect((q[0] / 2) ** 2 + q[1] ** 2).toBeCloseTo(1, 2);
      expect(q[2]).toBeCloseTo(3 * u, 6);
    }
  }),
  // With Scale the line shrinks in height as it comes nearer the axis: half as high where the oval is half as wide.
  g('f.railrev', [C(poly([2, 0, 0], [2, 0, 3])), C(ellipse(WORLD_XY, 2, 1)), L([0, 0, 0], [0, 0, 1]), true], (o) => {
    const s = srfOf(o[0]);
    let lowest = 3;
    for (let i = 0; i <= 40; i++) lowest = Math.min(lowest, at(s, 1, i / 40)[2]);
    expect(lowest).toBeCloseTo(1.5, 1);
  }),
  bad('f.railrev', [C(poly([2, 0, 0], [2, 0, 3])), C(poly([0, 0, 0], [5, 0, 0])), L([0, 0, 0], [0, 0, 1]), false], /rail starts on the axis/),

  g('f.planethrough', [XY, L([2, 3, 5], [8, 4, 9]), 1], (o) => {
    near(at(srfOf(o[0]), 0, 0), [1, 2, 0], 12);
    near(at(srfOf(o[0]), 1, 1), [9, 5, 0], 12);
  }),
  bad('f.planethrough', [XY, P(1, 1, 1), 0], /give an inflation/),
  g('f.boxrect', [RECT, 2], (o) =>
    expect(o[0]).toEqual({ t: 'box', plane: { t: 'plane', o: [1, 1, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, x: { a: 0, b: 4 }, y: { a: 0, b: 2 }, z: { a: 0, b: 2 } }),
  ),
  g('f.boxrect', [RECT, -3], (o) => expect((o[0] as { z: unknown }).z).toEqual({ a: -3, b: 0 })),
  bad('f.boxrect', [C(circle([0, 0, 0], [0, 0, 1], 2)), 2], /must be a rectangle/),
  g('f.dombox', [XY, DOM(0, 1), DOM(-1, 1), DOM(2, 5)], (o) => expect(o[0]).toEqual({ t: 'box', plane: XY, x: { a: 0, b: 1 }, y: { a: -1, b: 1 }, z: { a: 2, b: 5 } })),
  // A box wired where a solid is wanted is made one: it has the box's volume.
  g('b.volmoments', [BOXV], (o) => expect(n(o[0])).toBeCloseTo(120, 9)),
  g('f.quadsphere', [XY, 5], (o) => {
    expect(shape(o[0]).solid).toBe(true);
    expect(shape(o[0]).faces).toBe(6);
    expect(shape(o[0]).volume / ((4 / 3) * Math.PI * 125)).toBeCloseTo(1, 6);
    expect(shape(o[0]).area / (4 * Math.PI * 25)).toBeCloseTo(1, 6);
    // Every point of every patch lies on the sphere exactly, and the patches meet at the corners of a box.
    for (const s of quadSphere(XY, 5)) {
      for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) expect(Math.hypot(...at(s, i / 10, j / 10))).toBeCloseTo(5, 10);
      expect(at(s, 0, 0).every((x) => Math.abs(Math.abs(x) - 5 / Math.sqrt(3)) < 1e-10)).toBe(true);
    }
  }),
  g('b.sphere4', [P(1, 0, 0), P(-1, 0, 0), P(0, 1, 0), P(0, 0, 1)], (o) => {
    near(p(o[0]), [0, 0, 0], 12);
    expect(n(o[1])).toBeCloseTo(1, 12);
    expect(shape(o[2]).volume).toBeCloseTo((4 / 3) * Math.PI, 3);
  }),
  g('b.sphere4', [P(4, 2, 3), P(1, 5, 3), P(1, 2, 6), P(1, -1, 3)], (o) => {
    near(p(o[0]), [1, 2, 3], 9);
    expect(n(o[1])).toBeCloseTo(3, 9);
  }),
  bad('b.sphere4', [P(1, 0, 0), P(-1, 0, 0), P(0, 1, 0), P(0, -1, 0)], /lie in one plane/),
  g('b.spherefit', [[P(4, 2, 3), P(-2, 2, 3), P(1, 5, 3), P(1, -1, 3), P(1, 2, 6), P(1, 2, 0)]], (o) => {
    near(p(o[0]), [1, 2, 3], 9);
    expect(n(o[1])).toBeCloseTo(3, 9);
  }),
  // Points near a sphere, not on it: the one that fits them best lies between.
  g('b.spherefit', [[P(3.1, 0, 0), P(-2.9, 0, 0), P(0, 3.1, 0), P(0, -2.9, 0), P(0, 0, 3.1), P(0, 0, -2.9)]], (o) => {
    expect(n(o[1])).toBeGreaterThan(2.9);
    expect(n(o[1])).toBeLessThan(3.1);
    near(p(o[0]), [0.1, 0.1, 0.1], 6);
  }),
  bad('b.spherefit', [[P(1, 0, 0), P(-1, 0, 0), P(0, 1, 0), P(0, -1, 0), P(0.5, 0.5, 0)]], /lie in one plane/),
  bad('b.spherefit', [[P(1, 0, 0), P(-1, 0, 0)]], /four points at least/),

  // The twelve triangles of a cube, and the same cube with its six faces of four corners.
  g('sd.frommesh', [{ t: 'mesh', m: cube }, false], (o) => {
    expect(cageOf(o[0]).vertices).toHaveLength(8);
    expect(cageOf(o[0]).faces).toHaveLength(12);
  }),
  g('sd.frommesh', [{ t: 'mesh', m: { positions: CAGE.vertices.flat(), indices: CAGE.faces.flatMap((f) => [f[0], f[1], f[2], f[0], f[2], f[3]] as number[]) }, faces: CAGE.faces }, false], (o) => {
    expect(cageOf(o[0]).faces).toHaveLength(6);
    expect(cageOf(o[0]).faces.every((f) => f.length === 4)).toBe(true);
  }),
  // With Creases the open edges stay sharp: all four of a single face.
  g('sd.frommesh', [{ t: 'mesh', m: { positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3] }, faces: [[0, 1, 2, 3]] }, true], (o) =>
    expect([...(cageOf(o[0]).creases ?? [])].sort()).toEqual(['0-1', '0-3', '1-2', '2-3']),
  ),
  g('sd.tomesh', [SUBD, 1], (o) => {
    const m = o[0] as unknown as { m: TriMesh; faces: number[][] };
    // A cube divided once: its 8 corners, the middles of its 12 edges and of its 6 faces; four faces to each.
    expect(m.m.positions).toHaveLength(26 * 3);
    expect(m.faces).toHaveLength(24);
    expect(m.m.indices).toHaveLength(48 * 3);
  }),
  g('sd.tobrep', [SUBD], (o) => {
    expect(shape(o[0]).solid).toBe(true);
    // The smooth cube of a cage of 10 is much rounder and smaller than the cage: as large as the mesh it is drawn with.
    const drawn = meshVolume(subdMesh(CAGE, 5)).volume;
    expect(drawn).toBeGreaterThan(300);
    expect(drawn).toBeLessThan(400);
    expect(shape(o[0]).volume / drawn).toBeCloseTo(1, 2);
  }),
  // A size at each end: 1 thick at one, 2 at the other, and half as thick halfway.
  g('sd.multipipe', [[C(poly([0, 0, 0], [20, 0, 0]))], [1, 2], [P(0, 0, 0), P(20, 0, 0)], 1, 0.5], (o) => {
    const cage = cageOf(o[0]);
    const wide = (x: number) => Math.max(...cage.vertices.filter((q) => Math.abs(q[0] - x) < 1e-6).map((q) => q[1]));
    expect(wide(0)).toBeCloseTo(1, 9);
    expect(wide(20)).toBeCloseTo(2, 9);
    expect(wide(10)).toBeCloseTo(0.75, 9);
  }),
  // Two pipes in line, no third: with Cube Fit they run on as one, without it there is a joint between them.
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0])), C(poly([10, 0, 0], [20, 0, 0]))], 1, undefined, 1, 1, 0, 1.5, 0.1], (o) => expect(cageOf(o[0]).vertices).toHaveLength(12)),
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0])), C(poly([10, 0, 0], [20, 0, 0]))], 1], (o) => expect(cageOf(o[0]).vertices).toHaveLength(16)),
  // Open, flat and round ends; pieces of a set length.
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0]))], 1, undefined, 1, 1, 0, 1.5, 0, 0], (o) => expect(cageOf(o[0]).faces).toHaveLength(4)),
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0]))], 1, undefined, 1, 1, 0, 1.5, 0, 2], (o) => {
    const cage = cageOf(o[0]);
    expect(cage.faces).toHaveLength(14);
    expect(Math.max(...cage.vertices.map((q) => q[0]))).toBeCloseTo(11, 9);
    expect(meshVolume(subdMesh(cage, 0)).volume).toBeGreaterThan(40);
  }),
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0]))], 1, undefined, 1, 1, 2.5], (o) => expect(cageOf(o[0]).vertices).toHaveLength(20)),
  // A bend milder than the kink angle is part of the pipe; a sharper one is a joint.
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0], [18, 6, 0]))], 1, undefined, 1, 1, 0, 1], (o) => expect(cageOf(o[0]).vertices).toHaveLength(12)),
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0], [18, 6, 0]))], 1, undefined, 1, 1, 0, 0.5], (o) => expect(cageOf(o[0]).vertices).toHaveLength(16)),
  // A sheet of one face: rounded corners, and a cage whose smooth surface runs through the corners given.
  g('sd.frommesh', [{ t: 'mesh', m: { positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3] }, faces: [[0, 1, 2, 3]] }, 0, 0], (o) => {
    const smoothed = subdMesh(cageOf(o[0]), 4);
    expect(Math.max(...smoothed.positions.filter((_, i) => i % 3 === 0))).toBeLessThan(0.99);
  }),
  g('sd.frommesh', [{ t: 'mesh', m: cube }, 0, 1, true], (o) => {
    const at = limitPositions(cageOf(o[0]));
    for (let i = 0; i < 8; i++) near(at[i] as Vec3, cube.positions.slice(3 * i, 3 * i + 3) as Vec3, 1e-7);
  }),
  g('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0])), C(poly([5, 0, 0], [5, 8, 0]))], 1], (o) => {
    const cage = cageOf(o[0]);
    expect(cage.vertices.length).toBeGreaterThan(16);
    // Closed: every edge is shared by two faces.
    const uses = new Map<string, number>();
    for (const f of cage.faces)
      f.forEach((a, i) => {
        const b = f[(i + 1) % f.length] as number;
        const k = a < b ? `${a}-${b}` : `${b}-${a}`;
        uses.set(k, (uses.get(k) ?? 0) + 1);
      });
    expect([...uses.values()].every((c) => c === 2)).toBe(true);
    // It reaches along both curves.
    expect(Math.max(...cage.vertices.map((q) => q[1]))).toBeGreaterThan(7);
    expect(Math.max(...cage.vertices.map((q) => q[0]))).toBeGreaterThan(9);
  }),
  bad('sd.multipipe', [[C(poly([0, 0, 0], [10, 0, 0]))], 0], /must be more than nought/),
  g('sd.cpolygon', [SUBD], (o) => {
    const m = o[0] as unknown as { m: TriMesh; faces: number[][] };
    expect(m.m.positions).toHaveLength(24);
    expect(m.faces).toHaveLength(6);
  }),
  g('sd.edges', [SUBD], (o) => {
    expect(list(o[0])).toHaveLength(12);
    expect(new Set(list(o[1]))).toEqual(new Set(['Smooth']));
    expect(new Set(list(o[2])).size).toBe(12);
  }),
  g('sd.vertices', [SUBD], (o) => {
    expect(list(o[0])).toHaveLength(8);
    // The smooth surface lies inside the cage: each corner ends up nearer the middle.
    for (const [i, q] of list(o[1]).map(p).entries()) expect(dist(q, [5, 5, 5])).toBeLessThan(dist(CAGE.vertices[i] as Vec3, [5, 5, 5]) - 1);
    expect(new Set(list(o[2]))).toEqual(new Set(['Smooth']));
  }),
  g('sd.edgetags', [SUBD, ['0-1'], 1], (o) => expect(cageOf(o[0]).creases).toEqual(['0-1'])),
  g('sd.edgetags', [{ t: 'subd', cage: { ...CAGE, creases: ['0-1'] } }, ['1-0'], 0], (o) => expect(cageOf(o[0]).creases).toBeUndefined()),
  // By its place in the list SubD Edges gives.
  g('sd.edgetags', [SUBD, [0], 1], (o) => expect(cageOf(o[0]).creases).toHaveLength(1)),
  bad('sd.edgetags', [SUBD, ['0-6'], 1], /cage has no edge 0-6/),
  g('sd.vertextags', [SUBD, [0], 2], (o) => {
    const creases = cageOf(o[0]).creases ?? [];
    expect(creases).toHaveLength(3);
    expect(creases.every((k) => k.split('-').includes('0'))).toBe(true);
  }),
  bad('sd.vertextags', [SUBD, [0], 1], /SubD Edge Tags makes it/),
  bad('sd.vertextags', [SUBD, [99], 2], /cage has no corner 99/),
  // A corner with all its edges creased is a corner to SubD Vertices, and stays where it is on the smooth surface.
  g(
    'sd.vertices',
    [
      {
        t: 'subd',
        cage: {
          ...CAGE,
          creases: ['0-1', '0-2', '0-4'].filter((k) => CAGE.faces.some((f) => f.some((a, i) => `${Math.min(a, f[(i + 1) % 4] as number)}-${Math.max(a, f[(i + 1) % 4] as number)}` === k))),
        },
      },
    ],
    (o) => {
      const tags = list(o[2]);
      expect(tags.filter((t) => t !== 'Smooth').length).toBeGreaterThan(0);
    },
  ),
  g('sd.fuse', [SUBD, { t: 'subd', cage: boxCage([5, 5, 5], [15, 15, 15]) }, 0, 1], (o) => {
    const cage = cageOf(o[0]);
    expect(cage.vertices.length).toBeGreaterThan(26);
    // It reaches as far as both did.
    expect(Math.max(...cage.vertices.map((q) => q[0]))).toBeGreaterThan(12);
    expect(Math.min(...cage.vertices.map((q) => q[0]))).toBeLessThan(3);
  }),
  bad('sd.fuse', [SUBD, SUBD, 5, 1], /option is 0 to join/),

  gm(
    'f.untrim',
    async () => [brepV(await holed())],
    (o) => {
      const s = srfOf(list(o[0])[0]);
      const corners = [at(s, 0, 0), at(s, 1, 1)];
      // The whole sheet again, its middle no longer a hole.
      expect(Math.abs((corners[1]?.[0] ?? 0) - (corners[0]?.[0] ?? 0))).toBeCloseTo(10, 6);
      expect(offS(s, [5, 5, 0])).toBeLessThan(1e-9);
    },
  ),
  // The hole a fifth as wide as the face stays a fifth as wide: on a face twice the size it has twice the radius.
  gm(
    'f.copytrim',
    async () => [brepV(await holed()), S(BIG)],
    (o) => expect(shape(o[0]).area).toBeCloseTo(400 - Math.PI * 16, 1),
  ),
  // Retrim keeps the borders where they are in space.
  gm(
    'f.retrim',
    async () => [brepV(await holed()), S(BIG)],
    (o) => expect(shape(o[0]).area).toBeCloseTo(100 - Math.PI * 4, 3),
  ),
  // Onto a cylinder of radius 20 that touches the sheet along its middle: each border goes to the nearest points of it, x to an angle of atan(x / 20).
  gm(
    'f.retrim',
    async () => [brepV(await holed()), S(extrude(arc([5, 0, -20], [0, 0, 1], [1, 0, 0], 20, -0.4, 0.4), [0, 12, 0]))],
    (o) => {
      const strip = 2 * 20 * Math.atan(5 / 20) * 10;
      const hole = Math.PI * 2 * 20 * Math.atan(2 / 20);
      expect(shape(o[0]).area).toBeCloseTo(strip - hole, 1);
    },
  ),
  gm(
    'b.capex',
    async () => [brepV(await openBox())],
    (o) => {
      expect(shape(o[0]).solid).toBe(true);
      expect(shape(o[0]).volume).toBeCloseTo(1000, 6);
      expect(o.slice(1)).toEqual([1, true]);
    },
  ),
  gm(
    'b.capex',
    async () => [brepV(await box10())],
    (o) => expect(o.slice(1)).toEqual([0, true]),
  ),
  g('f.offsetloose', [S(SHEET), 2], (o) =>
    expect(
      srfOf(o[0])
        .points.flat()
        .every((q) => Math.abs(q[2] - 2) < 1e-12),
    ).toBe(true),
  ),
  g('f.reverse', [S(SHEET), true, false], (o) => near(at(srfOf(o[0]), 0, 0), [10, 0, 0], 12)),
  g('f.reverse', [S(SHEET), true, true], (o) => near(at(srfOf(o[0]), 0, 0), [10, 10, 0], 12)),
  g('f.reverse', [S(BEND), false, true], (o) => {
    near(at(srfOf(o[0]), 0, 0), [5, 0, 8], 9);
    near(at(srfOf(o[0]), 0.5, 0.25), at(BEND, 0.5, 0.75), 9);
  }),
  g('f.transpose', [S(SHEET)], (o) => near(at(srfOf(o[0]), 1, 0), [0, 10, 0], 12)),
  gm(
    'b.convexedges',
    async () => [brepV(await box10())],
    (o) => expect([list(o[0]).length, list(o[1]).length, list(o[2]).length]).toEqual([12, 0, 0]),
  ),
  // An L has one edge that folds in: the upright one in its corner.
  gm(
    'b.convexedges',
    async () => [brepV(await ell())],
    (o) => expect([list(o[0]).length, list(o[1]).length, list(o[2]).length]).toEqual([17, 1, 0]),
  ),
  gm(
    'b.edgesdir',
    async () => [brepV(await box10()), [V(0, 0, 1)], true, 0.01],
    (o) => {
      expect(list(o[0])).toHaveLength(4);
      expect(list(o[1])).toHaveLength(4);
      for (const c of list(o[0]).map(crvOf)) expect(Math.abs((c.points[1] as Vec3)[2] - (c.points[0] as Vec3)[2])).toBeCloseTo(10, 9);
    },
  ),
  gm(
    'b.edgesdir',
    async () => [brepV(await box10()), [V(1, 1, 0)], true, 0.01],
    (o) => expect(list(o[0])).toHaveLength(0),
  ),
  gm(
    'b.edgesfaces',
    async () => [brepV(await box10()), [P(5, 5, 20)]],
    (o) => {
      expect(list(o[0])).toHaveLength(4);
      for (const c of list(o[0]).map(crvOf)) expect(c.points.every((q) => Math.abs(q[2] - 10) < 1e-9)).toBe(true);
    },
  ),
  gm(
    'b.edgeslen',
    async () => [brepV(await occt<OcShape>('box', { min: [0, 0, 0], max: [10, 20, 30] })), 15, 25],
    (o) => {
      expect(list(o[0])).toHaveLength(4);
      for (const c of list(o[0]).map(crvOf)) expect(curveLength(c)).toBeCloseTo(20, 9);
    },
  ),
  gm(
    'b.edgespts',
    async () => [brepV(await box10()), [P(5, 0, 0)], 1, 0.01],
    (o) => expect(list(o[0])).toHaveLength(1),
  ),
  gm(
    'b.edgespts',
    async () => [brepV(await box10()), [P(0, 0, 0)], 1, 0.01],
    (o) => expect(list(o[0])).toHaveLength(3),
  ),
  // Through both of two points: the one edge that joins them.
  gm(
    'b.edgespts',
    async () => [brepV(await box10()), [P(0, 0, 0), P(10, 0, 0)], 2, 0.01],
    (o) => expect(list(o[0])).toHaveLength(1),
  ),
  gm(
    'b.edgeslin',
    async () => [brepV(await box10()), true],
    (o) => expect(list(o[0])).toHaveLength(12),
  ),
  gm(
    'b.edgeslin',
    async () => [brepV(await occt<OcShape>('cylinder', { base: [0, 0, 0], axis: [0, 0, 1], radius: 3, height: 5 })), false],
    (o) => {
      expect(list(o[0])).toHaveLength(2);
      for (const c of list(o[0]).map(crvOf)) expect(curveLength(c)).toBeCloseTo(6 * Math.PI, 6);
    },
  ),
];
