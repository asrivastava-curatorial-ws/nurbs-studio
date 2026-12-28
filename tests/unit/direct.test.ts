/** Parts of solids, meshes and SubDs picked and worked on: moved, turned, pulled out, copied, taken away. */
import { beforeAll, describe, expect, it } from 'vitest';
import { rotation, translation, type Vec3 } from '../../src/lib/nurbs/core';
import { typedNumber } from '../../src/lib/nurbs/measures';
import { lookOf, type ModelObject, solidCorners } from '../../src/lib/nurbs/model';
import { caught, fitting, footOn, pieceIn, type ScreenBox } from '../../src/studio/aim';
import { workParts } from '../../src/studio/direct';
import { gripKey } from '../../src/studio/grips';
import { partGrips, partsBox } from '../../src/studio/parts';
import type { Parts } from '../../src/studio/types';
import { type Desk, desk, loadOcct } from './helpers';

beforeAll(async () => {
  await loadOcct();
}, 60000);

const pick = (d: Desk, o: ModelObject, part: Parts) => d.session.ui.parts(new Map([[o.id, part]]));
const volume = (o: ModelObject | undefined): number => o?.brep?.volume ?? Number.NaN;
/** The face of a solid whose middle is nearest a point, found by its corners' box. */
const faceAt = (o: ModelObject, p: Vec3): number => {
  const count = new Set((o.brep?.mesh.faceGroups ?? []).filter((_, i) => i % 3 === 2)).size;
  let best = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let f = 0; f < count; f++) {
    const b = partsBox([{ object: o, part: { faces: [f] } }]);
    if (!b) continue;
    const far = Math.hypot(...[0, 1, 2].map((k) => ((b.min[k] as number) + (b.max[k] as number)) / 2 - (p[k] as number)));
    if (far < least) [least, best] = [far, f];
  }
  return best;
};
const rimAt = (o: ModelObject, p: Vec3): number => {
  const mesh = o.brep?.mesh;
  const middles = (mesh?.edges ?? []).map((e, i) => {
    const n = e.length / 3;
    const [a, b] = [
      [e[0], e[1], e[2]],
      [e[3 * n - 3], e[3 * n - 2], e[3 * n - 1]],
    ] as [number[], number[]];
    return { id: mesh?.edgeIds?.[i] ?? i, far: Math.hypot(...[0, 1, 2].map((k) => ((a[k] as number) + (b[k] as number)) / 2 - (p[k] as number))) };
  });
  return middles.reduce((x, y) => (y.far < x.far ? y : x)).id;
};

const until = async (ready: () => boolean) => {
  for (let i = 0; i < 400 && !ready(); i++) await new Promise((r) => setTimeout(r, 5));
};
const waits = (d: Desk, prompt: RegExp) => until(() => prompt.test(d.session.ask?.prompt ?? ''));
const ends = (d: Desk) => until(() => !d.session.active);

describe('parts of solids', () => {
  it('moves a face of a box, the faces round it following, and keeps the face picked', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 10');
    const top = faceAt(d.last(), [5, 5, 10]);
    pick(d, d.last(), { faces: [top] });
    await workParts(d.session, { by: translation([0, 0, 5]) });
    expect(volume(d.last())).toBeCloseTo(1500, 6);
    await workParts(d.session, { by: translation([4, 0, 0]) });
    // Slid sideways, the box leans: as much in it as before.
    expect(volume(d.last())).toBeCloseTo(1500, 6);
    expect(solidCorners(d.last().brep as never).some((c) => Math.hypot(c[0] - 14, c[1] - 10, c[2] - 15) < 1e-6)).toBe(true);
    await d.type('Undo', 'Undo');
    expect(volume(d.last())).toBeCloseTo(1000, 6);
  });

  it('moves edges and corners with Move, Rotate and Scale, as commands do with objects', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 10');
    pick(d, d.last(), { rims: [rimAt(d.last(), [5, 0, 10])] });
    await d.type('Move 0,0,0 w0,0,5');
    // One edge up: a wedge half as high again on half of it.
    expect(volume(d.last())).toBeCloseTo(1250, 6);
    expect(d.last().brep?.solid).toBe(true);
    pick(d, d.last(), { vertices: [solidCorners(d.last().brep as never).findIndex((c) => Math.hypot(c[0], c[1], c[2]) < 1e-9)] });
    await d.type('Move 0,0,0 w0,0,-3');
    expect(d.last().brep?.solid).toBe(true);
    expect(volume(d.last())).toBeGreaterThan(1250);
    await d.type('Undo', 'Undo');
    pick(d, d.last(), { faces: [faceAt(d.last(), [5, 5, 10])] });
    await d.type('Scale 5,5,0 0.5');
    // The top half as wide, and half as far from the plane it is scaled about.
    expect(d.last().brep?.solid).toBe(true);
    expect(volume(d.last())).toBeCloseTo((5 / 3) * (100 + 25 + 50), 5);
  });

  it('turns a face, and tells why a solid with curved edges cannot have one turned', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 10');
    pick(d, d.last(), { faces: [faceAt(d.last(), [5, 5, 10])] });
    await workParts(d.session, { by: rotation([5, 5, 10], [0, 1, 0], Math.PI / 12) });
    // Turned about its own middle it stands less wide over the box: the slice through it is a quadrilateral.
    const [c, s] = [5 * Math.cos(Math.PI / 12), 5 * Math.sin(Math.PI / 12)];
    expect(volume(d.last())).toBeCloseTo(5 * (10 * (10 - s) + (5 + c) * (10 + s) - (5 - c) * (10 - s)), 5);
    await d.type('New', 'Cylinder 0,0,0 5 10');
    pick(d, d.last(), { faces: [faceAt(d.last(), [0, 0, 10])] });
    await workParts(d.session, { by: translation([0, 0, 2]) });
    expect(volume(d.last())).toBeCloseTo(Math.PI * 25 * 12, 4);
    pick(d, d.last(), { faces: [faceAt(d.last(), [0, 0, 5])] });
    await expect(workParts(d.session, { by: translation([3, 0, 0]) })).rejects.toThrow(/curved, and not the wall of a hole/);
  });

  it('moves a hole when its wall is moved, whatever part of the way leads out of the face', async () => {
    const d = desk();
    await d.type('Box 0,0,0 40,20,0 10', 'Cylinder 10,10,-5 3 20', 'BooleanDifference #1 Enter #2 Enter');
    const before = volume(d.last());
    pick(d, d.last(), { faces: [faceAt(d.last(), [10, 10, 5])] });
    await workParts(d.session, { by: translation([20, 0, 3]) });
    expect(volume(d.last())).toBeCloseTo(before, 4);
    // Where the hole was there is stuff now, and where it went there is none.
    await d.type('CutVolume 7,7,0 13,13,10');
    expect(d.session.log.at(-1)).toMatch(/holds 360 cubic/);
    await d.type('CutVolume 27,7,0 33,13,10');
    expect(Number(/holds ([\d.]+) cubic/.exec(d.session.log.at(-1) ?? '')?.[1])).toBeCloseTo(360 - Math.PI * 90, 2);
  });

  it('pulls faces out into more of the solid and in to take away, and copies and deletes them', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 10');
    pick(d, d.last(), { faces: [faceAt(d.last(), [5, 5, 10])] });
    await workParts(d.session, { pull: [0, 0, 4] });
    expect(volume(d.last())).toBeCloseTo(1400, 6);
    expect(d.session.pickedParts()[0]?.part.faces).toHaveLength(1);
    await workParts(d.session, { pull: [0, 0, -9] });
    expect(volume(d.last())).toBeCloseTo(500, 6);
    await workParts(d.session, { copy: translation([20, 0, 0]) });
    expect(d.objects()).toHaveLength(2);
    expect(d.objects()[1]?.brep?.area).toBeCloseTo(100, 6);
    await d.type('SelNone', 'Delete #2 Enter');
    pick(d, d.last(), { faces: [faceAt(d.last(), [5, 5, 5])] });
    await d.type('Delete');
    expect(d.last().brep?.solid).toBe(false);
    expect(d.last().brep?.faces).toBe(5);
  });

  it('shows the corners of a solid as points, which move like control points and stay picked', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 10', 'SolidPtOn last Enter');
    const corner = (p: Vec3) => solidCorners(d.last().brep as never).findIndex((c) => Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) < 1e-6);
    d.session.ui.grips([gripKey(d.last().id, corner([10, 10, 10]))]);
    await d.type('Move 0,0,0 w0,0,3', 'Move 0,0,0 w0,0,3');
    // The top is two triangles now, folded along one diagonal or the other: a third of 6 over all of it, or over half.
    expect(d.last().brep?.solid).toBe(true);
    expect(corner([10, 10, 16])).toBeGreaterThanOrEqual(0);
    expect([1100, 1200]).toContain(Math.round(volume(d.last()) * 1e6) / 1e6);
  });

  it('hands picked edges and faces to the commands that ask for them', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 10');
    pick(d, d.last(), { rims: [rimAt(d.last(), [0, 0, 5]), rimAt(d.last(), [10, 0, 5])] });
    await d.type('FilletEdge 2');
    expect(volume(d.last())).toBeCloseTo(1000 - 2 * (4 - Math.PI) * 10, 3);
    expect(d.session.parts.size).toBe(0);
    pick(d, d.last(), { faces: [faceAt(d.last(), [5, 5, 10])] });
    await d.type('PushPull 3');
    expect(volume(d.last())).toBeCloseTo((1000 - 2 * (4 - Math.PI) * 10) * 1.3, 2);
  });
});

describe('parts of meshes and SubDs', () => {
  it('moves a face of a mesh with every vertex that lies at its corners', async () => {
    const d = desk();
    await d.type('MeshBox 0,0,0 10,10,0 10 1 1 1');
    const o = d.last();
    const f = 0;
    const own = partGrips(o, { faces: [f] });
    expect(own.length).toBeGreaterThanOrEqual(4);
    pick(d, o, { faces: [f] });
    const before = d.session.gripObjects().map((g) => g.point as Vec3);
    await workParts(d.session, { by: translation([1, 2, 3]) });
    const after = d.session.gripObjects().map((g) => g.point as Vec3);
    after.forEach((p, i) => {
      expect(p.map((v, k) => v - ((before[i] as Vec3)[k] as number))).toEqual([1, 2, 3]);
    });
    // Nothing came apart: as many corners in different places as a box has.
    const all = d.last().mesh?.positions ?? [];
    const places = new Set(Array.from({ length: all.length / 3 }, (_, i) => [all[3 * i], all[3 * i + 1], all[3 * i + 2]].join()));
    expect(places.size).toBe(8);
  });

  it('pulls faces and open edges out into new faces', async () => {
    const d = desk();
    await d.type('SubDPlane 0,0,0 10,10,0 2 2');
    const o = d.last();
    pick(d, o, { faces: [0, 1] });
    await workParts(d.session, { pull: [0, 0, 5] });
    // Two faces went up; six edges round them grew a face each.
    expect(d.last().subd?.cage.faces).toHaveLength(10);
    expect(d.session.pickedParts()[0]?.part.faces).toEqual([0, 1]);
    await d.type('Undo');
    const cage = o.subd?.cage;
    const count = new Map<string, [number, number, number]>();
    for (const face of cage?.faces ?? [])
      face.forEach((a, k) => {
        const b = face[(k + 1) % face.length] as number;
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        count.set(key, [Math.min(a, b), Math.max(a, b), (count.get(key)?.[2] ?? 0) + 1]);
      });
    const open = [...count.values()].find((e) => e[2] === 1) as [number, number, number];
    pick(d, d.last(), { edges: [[open[0], open[1]]] });
    await workParts(d.session, { pull: [0, 0, 5] });
    expect(d.last().subd?.cage.faces).toHaveLength(5);
    const inner = [...count.values()].find((e) => e[2] === 2) as [number, number, number];
    pick(d, d.last(), { edges: [[inner[0], inner[1]]] });
    await expect(workParts(d.session, { pull: [0, 0, 5] })).rejects.toThrow(/Only open edges/);
  });

  it('takes faces away from a SubD', async () => {
    const d = desk();
    await d.type('SubDBox 0,0,0 10,10,0 10 1 1 1');
    const n = d.last().subd?.cage.faces.length ?? 0;
    pick(d, d.last(), { faces: [0] });
    await d.type('Delete');
    expect(d.last().subd?.cage.faces).toHaveLength(n - 1);
  });
});

describe('the pointer', () => {
  it('fits a box into a view: whole, and no smaller than it must be', () => {
    const corners = (x: number, y: number, z: number): Vec3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [k & 1 ? x : -x, k & 2 ? y : -y, k & 4 ? z : -z]);
    expect(fitting(corners(20, 5, 3), 2, null, 1)).toEqual({ across: 0, up: 0, far: 10 });
    expect(fitting(corners(2, 5, 3), 2, null, 1.1).far).toBeCloseTo(5.5, 12);
    // In perspective every corner is inside the frame, and one touches it.
    for (const [box, aspect, fov] of [
      [corners(20, 5, 3), 1.6, 40],
      [corners(2, 9, 12), 0.7, 25],
      [corners(1, 1, 30).map(([x, y, z]): Vec3 => [x + z * 0.2, y, z]), 1, 60],
    ] as const) {
      const f = fitting(box, aspect, fov, 1);
      const k = Math.tan((fov * Math.PI) / 360);
      const reach = Math.max(...box.map((p) => Math.max(Math.abs(p[0] - f.across) / (k * aspect), Math.abs(p[1] - f.up) / k) / (f.far - p[2])));
      expect(reach).toBeCloseTo(1, 9);
    }
    expect(fitting([[0, 0, 0]], 1, null, 1.15).far).toBe(1.15);
  });

  it('holds a typed point to an angle, and takes a distance towards the pointer', async () => {
    const d = desk();
    await d.type('Line 0,0,0 <30 10');
    const [, end] = d.last().curve?.points ?? [];
    expect(end?.[0]).toBeCloseTo(10 * Math.cos(Math.PI / 6), 9);
    expect(end?.[1]).toBeCloseTo(5, 9);
    // Typed by hand while the pointer rests somewhere, the distance goes that way.
    d.session.submit('Line 0,0,0');
    await waits(d, /End/);
    d.session.aimed = [3, 4, 0];
    d.session.submit('10');
    d.session.aimed = null;
    await ends(d);
    (d.last().curve?.points[1] ?? []).forEach((v, k) => {
      expect(v).toBeCloseTo([6, 8, 0][k] as number, 12);
    });
    // Held straight up from a point (Ctrl and a click), it is a height.
    d.session.submit('Point');
    await waits(d, /Point|Location/);
    d.session.holdTo({ along: { origin: [1, 2, 0], direction: [0, 0, 1] } });
    d.session.submit('7');
    await ends(d);
    expect(d.last().point).toEqual([1, 2, 7]);
    expect(d.session.hold).toBeNull();
  });

  it('reads sums, fractions and lengths with units of their own', async () => {
    expect(typedNumber('12.5')).toBe(12.5);
    expect(typedNumber('1/3')).toBeCloseTo(1 / 3, 15);
    expect(typedNumber('2*(3+4)^2 - -1')).toBe(99);
    expect(typedNumber('sqrt(2)*5')).toBeCloseTo(Math.SQRT2 * 5, 14);
    expect(typedNumber('sin(30)')).toBeCloseTo(0.5, 15);
    expect(typedNumber('3in')).toBeCloseTo(76.2, 12);
    expect(typedNumber('25mm', 'in')).toBeCloseTo(25 / 25.4, 12);
    expect(typedNumber(`5'6"`, 'in')).toBeCloseTo(66, 12);
    expect(typedNumber('2ft 3 1/2in', 'in')).toBeCloseTo(27.5, 12);
    expect(typedNumber('-1.5cm')).toBeCloseTo(-15, 12);
    expect(typedNumber('1m 20cm', 'cm')).toBeCloseTo(120, 12);
    for (const no of ['', 'five', '3 apples', '2**3', '(1', 'e', '1/0', '3,4']) expect(typedNumber(no), no).toBeNull();
    const d = desk();
    await d.type('Units Units in Yes', 'Circle 1/2,2*3 25.4mm');
    const c = d.last().curve?.points[0] as Vec3;
    expect(c[0]).toBeCloseTo(1.5, 12);
    expect(c[1]).toBeCloseTo(6, 12);
  });

  it('finds a point by way of others while one is asked for', async () => {
    const d = desk();
    const ends2 = (o: ModelObject) => [o.curve?.points[0], o.curve?.points.at(-1)] as [Vec3, Vec3];
    await d.type('Line between 0,0,0 10,4,0 from 20,0,0 @1,2');
    expect(ends2(d.last())).toEqual([
      [5, 2, 0],
      [21, 2, 0],
    ]);
    // Held along a line, and along the way of one from the point before.
    await d.type('Line 0,0,0 alongline 0,5,0 10,5,0 3');
    expect(ends2(d.last())[1]).toEqual([3, 5, 0]);
    await d.type('Line 1,1,0 alongparallel 0,0,0 0,9,0 4');
    expect(ends2(d.last())[1]).toEqual([1, 5, 0]);
    await d.type('Line 0,20,0 40,20,0', 'Point percent last;1,20,0 25');
    expect(d.last().point).toEqual([10, 20, 0]);
    await d.type('Point oncrv #-2;5,20,0 13,29,0');
    expect(d.last().point?.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([13, 20, 0]);
    // A snap by its name counts once, and is no answer.
    d.session.submit('Point');
    await waits(d, /point/i);
    d.session.submit('mid');
    expect(d.session.hold?.snaps).toEqual(['mid']);
    d.session.submit('1,2,3');
    await ends(d);
    expect(d.last().point).toEqual([1, 2, 3]);
    expect(d.session.hold).toBeNull();
    // Escape in the middle of it ends the command.
    d.session.submit('Point between');
    await waits(d, /first point/);
    d.session.cancel();
    await ends(d);
    expect(d.session.log.at(-1)).toMatch(/cancelled/);
  });

  it('selects with a window what is inside it, and with a crossing one what it touches', () => {
    const flat = (x: number, y: number) => [x, y] as const;
    const f: ScreenBox = [0, 0, 10, 10];
    const ring = { lines: [Array.from({ length: 65 }, (_, i) => [50 * Math.cos((i * Math.PI) / 32), 50 * Math.sin((i * Math.PI) / 32), 0] as Vec3)], points: [], mesh: null };
    // A ring round the window is not touched by it, though the box round the ring is.
    expect(caught(ring, flat, f, true, true)).toBe(false);
    expect(caught(ring, flat, [45, -5, 55, 5], true, true)).toBe(true);
    expect(caught(ring, flat, [45, -5, 55, 5], false, true)).toBe(false);
    expect(caught(ring, flat, [-60, -60, 60, 60], false, true)).toBe(true);
    // A filled face is touched in its middle; drawn as lines only it is not.
    const sheet = {
      lines: [],
      points: [],
      mesh: { positions: new Float32Array([-50, -50, 0, 50, -50, 0, 50, 50, 0, -50, 50, 0]), normals: new Float32Array(12), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) },
      wire: [0, 1, 1, 2, 2, 3, 3, 0],
    };
    expect(caught(sheet, flat, [20, -10, 25, -5], true, true)).toBe(true);
    expect(caught(sheet, flat, [20, -10, 25, -5], true, false)).toBe(false);
    expect(caught(sheet, flat, [45, -10, 55, -5], true, false)).toBe(true);
    expect(pieceIn([-5, 5], [15, 5], f)).toBe(true);
    expect(pieceIn([-5, 12], [15, 12], f)).toBe(false);
    expect(footOn([3, 4, 5], { origin: [1, 1, 0], direction: [0, 0, 2] })).toEqual([1, 1, 5]);
    expect(lookOf).toBeTypeOf('function');
  });
});
