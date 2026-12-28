/** Cases for graph-transforms2.ts: mappings, twisted boxes, morphs over curves, surfaces and points, compounds and groups. */
import { expect } from 'vitest';
import {
  applyMatrix,
  arc,
  circle,
  curveDomain,
  curveLength,
  curvePoint,
  extrude,
  type Matrix,
  multiply,
  type NurbsCurve,
  planeSurface,
  polyline,
  rotation,
  scaling,
  type Vec3,
} from '../../../src/lib/nurbs/core';
import type { Value } from '../../../src/lib/nurbs/graph';
import { boxMesh, meshVolume, type TriMesh, vertices, weld } from '../../../src/lib/nurbs/mesh';
import { WORLD_XY } from '../../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../../src/lib/nurbs/occt';
import { boxCage } from '../../../src/lib/nurbs/subd';
import { bad, C, crvOf, DOM, type GCase, g, gm, L, list, NULLV, near, P, p, S, V, XY } from './kit';

const poly = (...pts: Vec3[]): NurbsCurve => polyline(pts);
const SHEET = planeSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]);
/** A quarter of a cylinder of radius 10 standing along y: u runs 5π up it, v 20 along. */
const BEND = extrude(arc([0, 0, 0], [1, 0, 0], [0, 0, 1], 10, 0, Math.PI / 2), [0, 20, 0]);
const D2V = (u0: number, u1: number, v0: number, v1: number): Value => ({ t: 'dom2', u: { a: u0, b: u1 }, v: { a: v0, b: v1 } });
const BOX = (x: number, y: number, z: number, o: Vec3 = [0, 0, 0]): Value => ({ t: 'box', plane: { ...XY, o }, x: { a: 0, b: x }, y: { a: 0, b: y }, z: { a: 0, b: z } });
const XV = (m: Matrix): Value => ({ t: 'xform', m });
const m = (v: unknown): Matrix => {
  expect((v as { t?: string }).t).toBe('xform');
  return (v as { m: Matrix }).m;
};
const boxOf8 = (v: unknown): readonly Vec3[] => {
  expect((v as { t?: string }).t).toBe('tbox');
  return (v as { c: readonly Vec3[] }).c;
};
const shape = (v: unknown): OcShape => {
  expect((v as { t?: string }).t).toBe('brep');
  return (v as { b: OcShape }).b;
};
const group = (v: unknown): readonly Value[] => {
  expect((v as { t?: string }).t).toBe('group');
  return (v as { items: readonly Value[] }).items;
};
const box10 = () => occt<OcShape>('box', { min: [0, 0, 0], max: [10, 10, 10] });
const cube: TriMesh = weld(boxMesh(WORLD_XY, 1, 1, 1), 1e-9);
/** The unit box squeezed so that its top is half as wide each way. */
const PYRAMID: Value = {
  t: 'tbox',
  c: [
    [0, 0, 0],
    [4, 0, 0],
    [4, 4, 0],
    [0, 4, 0],
    [1, 1, 4],
    [3, 1, 4],
    [3, 3, 4],
    [1, 3, 4],
  ],
};
const TURN = rotation([0, 0, 0], [0, 0, 1], Math.PI / 2);

export const TRANSFORM2_CASES: readonly GCase[] = [
  // The transforms that were there before hand on their matrix now, and Move To Plane moves things as wholes.
  g('move', [P(1, 2, 3), V(10, 0, 0)], (o) => {
    expect(p(o[0])).toEqual([11, 2, 3]);
    near(applyMatrix(m(o[1]), [1, 2, 3]), [11, 2, 3], 12);
  }),
  g('polararray', [P(5, 0, 0), XY, 4, 2 * Math.PI], (o) => {
    expect(list(o[1])).toHaveLength(4);
    near(applyMatrix(m(list(o[1])[1]), [5, 0, 0]), [0, 5, 0], 9);
  }),
  g(
    't.rectarray',
    [
      P(0, 0, 0),
      C(
        polyline([
          [0, 0, 0],
          [2, 0, 0],
          [2, 3, 0],
          [0, 3, 0],
          [0, 0, 0],
        ]),
      ),
      2,
      2,
    ],
    (o) => {
      expect(list(o[0]).map(p)).toEqual([
        [0, 0, 0],
        [0, 3, 0],
        [2, 0, 0],
        [2, 3, 0],
      ]);
      near(applyMatrix(m(list(o[1])[3]), [1, 1, 1]), [3, 4, 1], 12);
    },
  ),
  g('t.boxarray', [P(0, 0, 0), { t: 'box', plane: XY, x: { a: 0, b: 2 }, y: { a: 0, b: 3 }, z: { a: 0, b: 4 } }, 1, 2, 2], (o) =>
    expect(list(o[0]).map(p)).toEqual([
      [0, 0, 0],
      [0, 0, 4],
      [0, 3, 0],
      [0, 3, 4],
    ]),
  ),
  g('t.curvearray', [P(0, 0, 0), C(circle([5, 0, 0], [0, 0, 1], 5)), 5], (o) => {
    expect(list(o[0])).toHaveLength(5);
    // The start of the circle goes to its quarters: half way round is ten across.
    expect(Math.hypot(...p(list(o[0])[2]))).toBeCloseTo(10, 5);
  }),
  g('t.kaleidoscope', [P(5, 1, 0), XY, 3], (o) => {
    expect(list(o[0])).toHaveLength(6);
    near(p(list(o[0])[1]), [5, -1, 0], 12);
  }),
  g('t.movetoplane', [C(poly([0, 0, 3], [5, 0, 8])), XY, true, true], (o) => {
    expect(Math.min(...crvOf(o[0]).points.map((q) => q[2]))).toBe(0);
    expect(m(o[1])[11]).toBe(-3);
  }),
  g('t.movetoplane', [C(poly([0, 0, 3], [5, 0, 8])), XY, false, true], (o) => expect(m(o[1])[11]).toBe(0)),
  g('t.movetoplane', [C(poly([0, 0, -3], [5, 0, -8])), XY, true, true], (o) => expect(m(o[1])[11]).toBe(3)),

  // Tilted by 45 degrees about y, a point one up moves one along x.
  g('t.shearangle', [P(0, 0, 1), XY, 0, Math.PI / 4], (o) => near(p(o[0]), [1, 0, 1], 12)),
  g('t.shearangle', [P(0, 0, 1), XY, Math.PI / 4, 0], (o) => near(p(o[0]), [0, -1, 1], 12)),
  bad('t.shearangle', [P(0, 0, 1), XY, Math.PI / 2, 0], /cannot lean by a right angle/),
  // A solid sheared so holds as much as before.
  gm(
    't.shearangle',
    async () => [{ t: 'brep', b: await box10() }, XY, 0, 0.4],
    (o) => expect(shape(o[0]).volume).toBeCloseTo(1000, 6),
  ),
  g('t.boxmap', [P(1, 1, 1), BOX(2, 2, 2), BOX(10, 20, 30, [100, 0, 0])], (o) => near(p(o[0]), [105, 10, 15], 9)),
  gm(
    't.boxmap',
    async () => [{ t: 'brep', b: await box10() }, BOX(10, 10, 10), BOX(1, 2, 3)],
    (o) => {
      expect(shape(o[0]).solid).toBe(true);
      expect(shape(o[0]).volume).toBeCloseTo(6, 9);
    },
  ),
  bad('t.boxmap', [P(1, 1, 1), BOX(2, 2, 0), BOX(1, 1, 1)], /has no size one way/),
  g('t.orientdir', [P(2, 0, 0), P(1, 0, 0), V(1, 0, 0), P(0, 0, 5), V(0, 0, 3)], (o) => near(p(o[0]), [0, 0, 6], 12)),
  // Right round: the direction points back, the point itself goes where it should.
  g('t.orientdir', [P(1, 0, 0), P(0, 0, 0), V(1, 0, 0), P(0, 0, 0), V(-1, 0, 0)], (o) => near(p(o[0]), [-1, 0, 0], 12)),
  g('t.rectmap', [P(1, 1, 7), C(poly([0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0], [0, 0, 0])), C(poly([10, 0, 0], [10, 8, 0], [6, 8, 0], [6, 0, 0], [10, 0, 0]))], (o) => near(p(o[0]), [8, 4, 7], 9)),
  bad('t.rectmap', [P(1, 1, 7), C(circle([0, 0, 0], [0, 0, 1], 2)), C(circle([0, 0, 0], [0, 0, 1], 2))], /must be rectangles/),
  g('t.trimap', [P(1, 1, 2), C(poly([0, 0, 0], [3, 0, 0], [0, 3, 0], [0, 0, 0])), C(poly([0, 0, 0], [6, 0, 0], [0, 0, 6], [0, 0, 0]))], (o) => near(p(o[0]), [2, -2, 2], 9)),
  bad('t.trimap', [P(1, 1, 2), C(poly([0, 0, 0], [3, 0, 0])), C(poly([0, 0, 0], [3, 0, 0]))], /must be triangles/),
  g('t.moveaway', [P(3, 4, 0), P(0, 0, 0), 5], (o) => near(p(o[0]), [6, 8, 0], 12)),
  bad('t.moveaway', [P(3, 4, 0), P(3, 4, 0), 5], /no telling which way is away/),

  g(
    't.tbox',
    Array.from({ length: 8 }, (_, i) => P(i, 0, 0)),
    (o) => expect(boxOf8(o[0])[7]).toEqual([7, 0, 0]),
  ),
  g('t.blendbox', [S(SHEET), D2V(0, 0.5, 0, 0.5), S(planeSurface([0, 0, 9], [10, 0, 9], [10, 10, 9], [0, 10, 9])), D2V(0.5, 1, 0.5, 1)], (o) => {
    const c = boxOf8(o[0]);
    near(c[2], [5, 5, 0], 12);
    near(c[4], [5, 5, 9], 12);
    near(c[6], [10, 10, 9], 12);
  }),
  g('t.srfbox', [S(SHEET), D2V(0, 1, 0.5, 1), 3], (o) => {
    const c = boxOf8(o[0]);
    near(c[0], [0, 5, 0], 12);
    near(c[6], [10, 10, 3], 12);
  }),
  // The middle of the box goes to the middle of the twisted one, a corner to a corner.
  g('t.boxmorph', [P(0.5, 0.5, 0.5), BOX(1, 1, 1), PYRAMID], (o) => near(p(o[0]), [2, 2, 2], 12)),
  // The whole box as a solid becomes the frustum itself: a third of the height times the sum of the two sides and the root of their product.
  gm(
    't.boxmorph',
    async () => [{ t: 'brep', b: await occt<OcShape>('box', { min: [0, 0, 0], max: [1, 1, 1] }) }, BOX(1, 1, 1), PYRAMID],
    (o) => {
      expect(shape(o[0]).solid).toBe(true);
      expect(shape(o[0]).volume).toBeCloseTo((4 / 3) * (16 + 4 + 8), 4);
    },
  ),
  g('t.boxmorph', [{ t: 'mesh', m: cube }, BOX(1, 1, 1), PYRAMID], (o) => expect(meshVolume((o[0] as { m: TriMesh }).m).volume).toBeCloseTo((4 / 3) * (16 + 4 + 8), 9)),
  bad('t.boxmorph', [P(0, 0, 0), BOX(1, 1, 1), 5], /Expected a twisted box/),
  // On every face of a flat mesh of two squares stands a copy, as high as asked.
  g(
    't.morphmesh',
    [
      { t: 'mesh', m: cube },
      BOX(1, 1, 1),
      {
        t: 'mesh',
        m: { positions: [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0, 4, 0, 0, 4, 2, 0], indices: [0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2] },
        faces: [
          [0, 1, 2, 3],
          [1, 4, 5, 2],
        ],
      },
      3,
    ],
    (o) => {
      const made = list(o[0]) as unknown as { m: TriMesh }[];
      expect(made).toHaveLength(2);
      for (const k of made) expect(meshVolume(k.m).volume).toBeCloseTo(12, 9);
      expect(Math.min(...vertices((made[1] as { m: TriMesh }).m).map((v) => v[0]))).toBeCloseTo(2, 9);
    },
  ),
  // Inside the first radius all of it, beyond the second none, half way half.
  g('t.maelstrom', [P(1, 0, 4), XY, 2, 6, Math.PI / 2], (o) => near(p(o[0]), [0, 1, 4], 12)),
  g('t.maelstrom', [P(7, 0, 0), XY, 2, 6, Math.PI / 2], (o) => near(p(o[0]), [7, 0, 0], 12)),
  g('t.maelstrom', [P(4, 0, 0), XY, 2, 6, Math.PI / 2], (o) => near(p(o[0]), [4 * Math.SQRT1_2, 4 * Math.SQRT1_2, 0], 12)),
  g('t.mirrorcrv', [P(3, 4, 5), C(poly([-10, 0, 0], [10, 0, 0]))], (o) => near(p(o[0]), [3, -4, -5], 9)),
  // In a round mirror of radius 5 a point 2 inside goes 2 outside.
  g('t.mirrorcrv', [P(3, 0, 0), C(circle([0, 0, 0], [0, 0, 1], 5))], (o) => near(p(o[0]), [7, 0, 0], 6)),
  g('t.mirrorsrf', [P(3, 4, 5), S(SHEET)], (o) => near(p(o[0]), [3, 4, -5], 9)),
  // Wrapped onto a cylinder of radius 10: π along x is a tenth of π round it, and heights stand off it.
  g('t.splop', [P(0, 2, 1), XY, S(BEND), P(0.5, 0.5, 0), 0, 1], (o) => {
    const q = p(o[0]);
    expect(q[1]).toBeCloseTo(12, 6);
    expect(Math.abs(Math.hypot(q[0], q[2]) - 10)).toBeCloseTo(1, 6);
  }),
  g('t.splop', [C(poly([-3, 0, 0], [3, 0, 0])), XY, S(SHEET), P(0.5, 0.5, 0), Math.PI / 2, 2], (o) => {
    const c = crvOf(o[0]);
    near(curvePoint(c, curveDomain(c)[0]), [5, -1, 0], 6);
    near(curvePoint(c, curveDomain(c)[1]), [5, 11, 0], 6);
  }),
  // From a flat sheet onto the cylinder: as far along, as far round, as high off it.
  g('t.sporph', [P(5, 8, 2), S(SHEET), P(0.5, 0.5, 0), S(BEND), P(0.5, 0.5, 0)], (o) => {
    const q = p(o[0]);
    expect(q[1]).toBeCloseTo(13, 6);
    expect(Math.abs(Math.hypot(q[0], q[2]) - 10)).toBeCloseTo(2, 6);
    expect(q[0]).toBeCloseTo(q[2], 6);
  }),
  // The part along the axis is doubled, what lies beyond it moved on.
  g('t.stretch', [P(2, 1, 0), C(poly([0, 0, 0], [4, 0, 0])), 8], (o) => near(p(o[0]), [4, 1, 0], 12)),
  g('t.stretch', [P(6, 1, 0), C(poly([0, 0, 0], [4, 0, 0])), 8], (o) => near(p(o[0]), [10, 1, 0], 12)),
  g('t.stretch', [P(-3, 1, 0), C(poly([0, 0, 0], [4, 0, 0])), 8], (o) => near(p(o[0]), [-3, 1, 0], 12)),
  g('t.srfmorph', [P(0.5, 0.5, 1), BOX(1, 1, 1), S(SHEET), DOM(0, 0.5), DOM(0.5, 1), DOM(0, 3)], (o) => near(p(o[0]), [2.5, 7.5, 3], 9)),
  // A line across the sheet becomes an arc across the cylinder.
  g('t.mapsrf', [C(poly([0, 5, 0], [10, 5, 0])), S(SHEET), S(BEND)], (o) => {
    const c = crvOf(o[0]);
    for (const q of c.points.length ? [curvePoint(c, 0.2), curvePoint(c, 0.7)] : []) {
      expect(Math.hypot(q[0], q[2])).toBeCloseTo(10, 4);
      expect(q[1]).toBeCloseTo(10, 6);
    }
    expect(curveLength(c)).toBeCloseTo(5 * Math.PI, 3);
  }),
  g('t.pointdeform', [C(poly([0, 0, 0], [5, 0, 0], [10, 0, 0])), [P(5, 0, 0)], [V(0, 3, 0)]], (o) => expect(crvOf(o[0]).points[1]).toEqual([5, 3, 0])),
  g('t.pointdeform', [{ t: 'subd', cage: boxCage([0, 0, 0], [1, 1, 1]) }, [P(1, 1, 1), P(0, 0, 0)], [V(0, 0, 1), V(0, 0, -1)]], (o) => {
    const v = (o[0] as unknown as { cage: { vertices: Vec3[] } }).cage.vertices;
    expect(v.filter((q) => q[2] === 2 || q[2] === -1)).toHaveLength(2);
  }),
  bad('t.pointdeform', [C(poly([0, 0, 0], [5, 0, 0])), [P(9, 9, 9)], [V(0, 3, 0)]], /None of those points lies on a control point/),
  gm(
    't.pointdeform',
    async () => [{ t: 'brep', b: await box10() }, [P(0, 0, 0)], [V(1, 0, 0)]],
    () => undefined,
    { fails: /a solid has no control points of its own/ },
  ),
  // At a point its own move; half way between two, the mean of both.
  g('t.spatial', [P(0, 0, 0), [P(0, 0, 0), P(10, 0, 0)], [V(0, 0, 2), V(0, 0, 4)]], (o) => near(p(o[0]), [0, 0, 2], 12)),
  g('t.spatial', [P(5, 0, 0), [P(0, 0, 0), P(10, 0, 0)], [V(0, 0, 2), V(0, 0, 4)]], (o) => near(p(o[0]), [5, 0, 3], 12)),
  // Two and eight away: with one over the distance the nearer counts four times as much.
  g('t.spatialcustom', [P(2, 0, 0), [P(0, 0, 0), P(10, 0, 0)], [V(0, 0, 0), V(0, 0, 10)], '1/x'], (o) => near(p(o[0]), [2, 0, 2], 12)),
  bad('t.spatialcustom', [P(2, 0, 0), [P(0, 0, 0)], [V(0, 0, 1)], '-x'], /it must give nought or more/),

  g('t.apply', [P(1, 0, 0), XV(TURN)], (o) => near(p(o[0]), [0, 1, 0], 12)),
  // A group is carried whole.
  g('t.apply', [{ t: 'group', items: [P(1, 0, 0), L([0, 0, 0], [2, 0, 0])] }, XV(TURN)], (o) => {
    near(p(group(o[0])[0]), [0, 1, 0], 12);
    near((group(o[0])[1] as { b: Vec3 }).b, [0, 2, 0], 12);
  }),
  // The first in the list is done first: moved, then turned.
  g('t.compound', [[XV([1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), XV(TURN)]], (o) => near(applyMatrix(m(o[0]), [0, 0, 0]), [0, 5, 0], 12)),
  g('t.split', [XV(multiply([1, 0, 0, 5, 0, 1, 0, 6, 0, 0, 1, 7, 0, 0, 0, 1], multiply(TURN, scaling([0, 0, 0], 2, 3, 1))))], (o) => {
    const [stretch, turn, move] = list(o[0]).map(m) as [Matrix, Matrix, Matrix];
    near([stretch[0], stretch[5], stretch[10]], [2, 3, 1], 9);
    near([...turn], [...TURN], 9);
    near([move[3], move[7], move[11]], [5, 6, 7], 12);
  }),
  // Put together again they are what they were, a mirror among them.
  g('t.split', [XV(multiply(TURN, scaling([1, 1, 1], -1, 1, 1)))], (o) => {
    const again = list(o[0])
      .map(m)
      .reduce<Matrix>((a, b) => multiply(b, a), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    near([...again], [...multiply(TURN, scaling([1, 1, 1], -1, 1, 1))], 9);
  }),
  g('t.inverse', [XV(TURN)], (o) => near(applyMatrix(m(o[0]), [0, 1, 0]), [1, 0, 0], 12)),
  bad('t.inverse', [XV([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])], /nothing can undo it/),
  g('t.matrix', [XV([1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])], (o) => {
    expect((o[0] as { v: number[] }).v[3]).toBe(5);
    expect(o[1]).toEqual(['1  0  0  5', '0  1  0  0', '0  0  1  0', '0  0  0  1']);
  }),
  g('t.group', [[P(1, 0, 0), 5]], (o) => expect(group(o[0])).toHaveLength(2)),
  g('t.namedgroup', [[P(1, 0, 0)], 'Legs'], (o) => expect((o[0] as { name?: string }).name).toBe('Legs')),
  g('t.ungroup', [{ t: 'group', items: [1, 2, 3] }], (o) => expect(o[0]).toEqual([1, 2, 3])),
  g(
    't.mergegroup',
    [
      { t: 'group', items: [1, 2], name: 'A' },
      { t: 'group', items: [3] },
    ],
    (o) => {
      expect(group(o[0])).toEqual([1, 2, 3]);
      expect((o[0] as { name?: string }).name).toBe('A');
    },
  ),
  g('t.splitgroup', [{ t: 'group', items: [10, 20, 30, 40] }, [0, -1], true], (o) => {
    expect(group(o[0])).toEqual([10, 40]);
    expect(group(o[1])).toEqual([20, 30]);
  }),
  bad('t.splitgroup', [{ t: 'group', items: [10, 20] }, [5], false], /there is none at 5/),
  g('t.splitgroup', [{ t: 'group', items: [] }, [5], false], (o) => expect(o).toEqual([NULLV, NULLV])),
  // Bends of the first batches take solids too: a tube twisted holds what it held.
  gm(
    't.twist',
    async () => [{ t: 'brep', b: await occt<OcShape>('cylinder', { base: [3, 0, 0], axis: [0, 0, 1], radius: 1, height: 10 }) }, C(poly([0, 0, 0], [0, 0, 10])), Math.PI / 2],
    (o) => {
      expect(shape(o[0]).solid).toBe(true);
      expect(shape(o[0]).volume / (10 * Math.PI)).toBeCloseTo(1, 3);
    },
  ),
];
