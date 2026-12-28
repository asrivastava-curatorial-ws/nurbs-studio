/**
 * Moving, turning, scaling and copying objects; orienting them onto points, curves and surfaces;
 * arrays; and deformations (shear, twist, bend, taper, flow, stretch, soft moves).
 *
 * OpenCascade moves, turns, mirrors and evenly scales solids exactly.  Uneven scaling and bending
 * need control points to move one by one, which works for curves, untrimmed surfaces, meshes, SubDs
 * and solids whose faces are all untrimmed (a box, a loft) — not for faces with trims or holes.
 */
import {
  add,
  cross,
  curvePoint,
  dist,
  divideByLength,
  dot,
  elevateDegree,
  IDENTITY,
  length,
  lerp,
  type Matrix,
  mirror,
  multiply,
  type NurbsSurface,
  polyline,
  rotation,
  scale,
  scaling,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  translation,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { rayMesh, smoothMesh } from '../../lib/nurbs/mesh';
import { boundsOf, type ModelObject, make } from '../../lib/nurbs/model';
import {
  bend,
  flow,
  fromPlane,
  morphCurve,
  morphSurface,
  movePlane,
  type Plane,
  perpFrame,
  planeFrom,
  planeThrough,
  planeToPlane,
  projection,
  refineCurve,
  refineSurfaceEvenly,
  scalingIn,
  shear,
  surfaceClosest,
  taper,
  toPlane,
  twist,
  WORLD_XY,
  WORLD_XZ,
  WORLD_YZ,
} from '../../lib/nurbs/more';
import { occt } from '../../lib/nurbs/occt';
import { mapSolid } from '../../lib/nurbs/solid-map';
import { ANY, type Command, type CommandUI, cmd, crv, curveObj, fresh, lineLook, linesLook, needPoint, one, paramNear, rad, srf, transform, trianglesOf, yes } from './kit';

type Map3 = (p: Vec3) => Vec3;

/**
 * Moves every point of objects by a rule.  `spans` gives curves and surfaces enough control
 * points to bend smoothly; 0 keeps the ones they have (right for stretching and shearing, which
 * control points follow exactly).
 */
export async function morph(ui: CommandUI, objs: readonly ModelObject[], f: Map3, o: { spans?: number; copy?: boolean } = {}): Promise<ModelObject[]> {
  const spans = o.spans ?? 16;
  const out: ModelObject[] = [];
  const flatMap = (xs: readonly number[]) => {
    const r: number[] = [];
    for (let i = 0; i + 2 < xs.length; i += 3) r.push(...f([xs[i] as number, xs[i + 1] as number, xs[i + 2] as number]));
    return r;
  };
  for (const x of objs) {
    if (x.point) out.push({ ...x, point: f(x.point) });
    else if (x.curve) {
      // Straight pieces need the freedom of a cubic to bend.
      const c = spans > 0 ? refineCurve(x.curve.degree < 3 ? elevateDegree(x.curve, 3) : x.curve, spans) : x.curve;
      out.push({ ...x, curve: morphCurve(c, f) });
    } else if (x.surface) out.push({ ...x, surface: morphSurface(spans > 0 ? refineSurfaceEvenly(x.surface, spans) : x.surface, f) });
    else if (x.mesh) out.push({ ...x, mesh: { ...x.mesh, positions: flatMap(x.mesh.positions) } });
    else if (x.cloud) out.push({ ...x, cloud: { points: flatMap(x.cloud.points) } });
    else if (x.subd) out.push({ ...x, subd: { ...x.subd, cage: { ...x.subd.cage, vertices: x.subd.cage.vertices.map(f) } } });
    else if (x.brep) out.push({ ...x, brep: await ui.busy('Bending the faces and joining them again…', mapSolid(occt, x.brep, f, Math.max(spans, 8))) });
    else throw new Error('Annotations, blocks and clipping planes cannot be deformed.');
  }
  const made = o.copy ? out.map((x) => ({ ...x, id: make(x.kind, x.layer, {}).id })) : out;
  if (o.copy) ui.add(made);
  else ui.replace(objs, made);
  ui.select(made.map((x) => x.id));
  return made;
}

/** Applies any matrix, exactly. */
export async function apply(ui: CommandUI, objs: readonly ModelObject[], m: Matrix, copy = false): Promise<ModelObject[]> {
  return transform(ui, objs, m, copy);
}

const pickAll = (ui: CommandUI, prompt: string) => ui.objects(prompt, ANY, { min: 1 });
const centreOf = (objs: readonly ModelObject[]): Vec3 => {
  const b = boundsOf(objs);
  return b ? lerp(b.min, b.max, 0.5) : [0, 0, 0];
};
/** The box of objects measured along a plane's axes. */
function boxIn(pl: Plane, objs: readonly ModelObject[]): { min: Vec3; max: Vec3 } {
  const b = boundsOf(objs);
  if (!b) return { min: [0, 0, 0], max: [0, 0, 0] };
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => toPlane(pl, [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]]));
  return { min: [0, 1, 2].map((k) => Math.min(...corners.map((q) => q[k] as number))) as Vec3, max: [0, 1, 2].map((k) => Math.max(...corners.map((q) => q[k] as number))) as Vec3 };
}
/** The turn that takes one direction to another by the shortest way. */
function turnTo(at: Vec3, from: Vec3, to: Vec3, fallback: Vec3): Matrix {
  const [u, v] = [unit(from), unit(to)];
  const axis = cross(u, v);
  const angle = Math.atan2(length(axis), dot(u, v));
  if (angle < 1e-12) return IDENTITY;
  return rotation(at, length(axis) < 1e-9 ? fallback : axis, angle);
}
const smooth01 = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const VIEW_PLANES: Readonly<Record<string, Plane>> = {
  Top: WORLD_XY,
  Front: WORLD_XZ,
  Right: WORLD_YZ,
  Bottom: { o: [0, 0, 0], x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] },
  Back: { o: [0, 0, 0], x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] },
  Left: { o: [0, 0, 0], x: [0, -1, 0], y: [0, 0, 1], z: [-1, 0, 0] },
};
/** A frame standing on a surface at a point: x along u, z along the normal. */
function surfaceFrame(s: NurbsSurface, p: Vec3): Plane {
  const [u, v] = surfaceClosest(s, p);
  const [at, du] = surfaceDerivs(s, u, v);
  const n = surfaceNormal(s, u, v);
  return planeFrom(at, du, cross(n, du));
}

/** Whether Copy starts on: off (or as the command says), unless RememberCopyOptions keeps the answer given last time. */
const copyStart = (ui: CommandUI, usual = false): boolean => (ui.flag('remembercopy') ? (ui.memo<boolean>('copy-option') ?? usual) : usual);
const copyKept = (ui: CommandUI, copy: boolean): boolean => {
  if (ui.flag('remembercopy')) ui.memo('copy-option', copy);
  return copy;
};

/** Asks whether to leave the original. With RememberCopyOptions on, Enter gives the answer given last time. */
export async function copyAsked(ui: CommandUI): Promise<boolean> {
  return copyKept(ui, await yes(ui, 'Copy?', copyStart(ui)));
}

export const TRANSFORMS: readonly Command[] = [
  cmd(
    'Move',
    'Transform',
    'Move',
    'Moves objects from one point to another; Vertical moves them straight up or down from the construction plane by a distance.',
    async (ui) => {
      const objs = await pickAll(ui, 'Objects to move');
      const a = await ui.pointOr('Point to move from', ['Vertical'] as const, { from: null });
      if (a === 'Vertical') return void (await transform(ui, objs, translation(scale(ui.cplane().z, await ui.number('Distance up (minus for down)', 1))), false));
      if (!a) throw new Error('A point is needed.');
      const b = await needPoint(ui, 'Point to move to', { from: a, preview: (p) => [lineLook(a, p)] });
      await transform(ui, objs, translation(sub(b, a)), false);
    },
    ['M'],
  ),
  cmd(
    'Copy',
    'Transform',
    'Move',
    'Copies objects from one point to others (Enter stops); InPlace leaves a copy exactly where the original is.',
    async (ui) => {
      const objs = await pickAll(ui, 'Objects to copy');
      const a = await ui.pointOr('Point to copy from', ['InPlace'] as const, { from: null });
      if (a === 'InPlace') return void (await transform(ui, objs, IDENTITY, true));
      if (!a) throw new Error('A point is needed.');
      const made: string[] = [];
      for (;;) {
        const b = await ui.point('Point to copy to (Enter when done)', { from: a, optional: true, preview: (p) => [lineLook(a, p)] });
        if (!b) break;
        made.push(...(await transform(ui, objs, translation(sub(b, a)), true)).map((o) => o.id));
      }
      ui.select(made);
    },
    ['Co'],
  ),
  cmd(
    'Rotate',
    'Transform',
    'Rotate',
    'Turns objects about a point, round the construction plane’s z: by an angle, or from one point to another (Reference). Copy leaves the original.',
    async (ui) => {
      const objs = await pickAll(ui, 'Objects to rotate');
      const c = await needPoint(ui, 'Centre of rotation', { from: null });
      const flags = { Copy: copyStart(ui) };
      const angle = await turnBy(ui, 'Angle (degrees, anticlockwise)', c, ui.cplane().z, flags);
      await transform(ui, objs, rotation(c, ui.cplane().z, angle), copyKept(ui, flags.Copy));
    },
    ['Ro'],
  ),
  cmd('Rotate3D', 'Transform', 'Rotate', 'Turns objects about an axis given by two points: by an angle, or from one point to another (Reference). Copy leaves the original.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to rotate');
    const a = await needPoint(ui, 'Start of axis', { from: null });
    const b = await needPoint(ui, 'End of axis', { from: a, preview: (p) => [lineLook(a, p)] });
    const flags = { Copy: copyStart(ui) };
    const angle = await turnBy(ui, 'Angle (degrees)', a, unit(sub(b, a)), flags);
    await transform(ui, objs, rotation(a, sub(b, a), angle), copyKept(ui, flags.Copy));
  }),
  cmd(
    'Scale',
    'Transform',
    'Scale',
    'Scales objects evenly about a point: by a factor, or so that one point comes as far as another (Reference). Copy leaves the original.',
    async (ui) => {
      const objs = await pickAll(ui, 'Objects to scale');
      const c = await needPoint(ui, 'Origin point', { from: null });
      const flags = { Copy: copyStart(ui) };
      const k = await growBy(ui, c, (p) => dist(p, c), flags);
      await transform(ui, objs, scaling(c, k), copyKept(ui, flags.Copy));
    },
    ['Sc'],
  ),
  cmd(
    'Scale1D',
    'Transform',
    'Scale',
    'Stretches objects one way only: along the line from an origin to a second point, by a factor or so that one point comes as far along as another (Reference). Copy leaves the original.',
    async (ui) => {
      const objs = await pickAll(ui, 'Objects to scale');
      const c = await needPoint(ui, 'Origin point', { from: null });
      const e = await needPoint(ui, 'A point along the direction to scale', { from: c, preview: (p) => [lineLook(c, p)] });
      const x = unit(sub(e, c));
      const flags = { Copy: copyStart(ui) };
      const k = await growBy(ui, c, (p) => Math.abs(dot(sub(p, c), x)), flags);
      if (copyKept(ui, flags.Copy)) ui.add(objs.map(fresh));
      await apply(ui, objs, scalingIn(planeFrom(c, x, Math.abs(x[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]), k, 1, 1));
    },
  ),
  cmd(
    'Scale2D',
    'Transform',
    'Scale',
    'Scales objects along the construction plane’s x and y, leaving their height as it is: by a factor, or so that one point comes as far as another (Reference). Copy leaves the original.',
    async (ui) => {
      const objs = await pickAll(ui, 'Objects to scale');
      const c = await needPoint(ui, 'Origin point', { from: null });
      const pl = movePlane(ui.cplane(), c);
      const flags = { Copy: copyStart(ui) };
      const k = await growBy(ui, c, (p) => Math.hypot(toPlane(pl, p)[0], toPlane(pl, p)[1]), flags);
      if (copyKept(ui, flags.Copy)) ui.add(objs.map(fresh));
      await apply(ui, objs, scalingIn(pl, k, k, 1));
    },
  ),
  cmd('ScaleNU', 'Transform', 'Scale', 'Scales objects by a different factor along each of the construction plane’s x, y and z.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to scale');
    const c = await needPoint(ui, 'Origin point', { from: null });
    const kx = await ui.number('Scale along x', 1, { min: 1e-9 });
    const ky = await ui.number('Scale along y', 1, { min: 1e-9 });
    const kz = await ui.number('Scale along z', 1, { min: 1e-9 });
    await apply(ui, objs, scalingIn(movePlane(ui.cplane(), c), kx, ky, kz));
  }),
  cmd(
    'Mirror',
    'Transform',
    'Mirror',
    'Mirrors objects across a line on the construction plane, leaving the original (Copy=No removes it); XAxis and YAxis take a line along the plane’s x or y through a point, and 3Point a plane through three points.',
    async (ui) => {
      const objs = await pickAll(ui, 'Objects to mirror');
      let copy = copyStart(ui, true);
      for (;;) {
        const a = await ui.pointOr(`Start of mirror line (Copy=${copy ? 'Yes' : 'No'})`, ['Copy', '3Point', 'XAxis', 'YAxis'] as const, { from: null });
        if (!a) throw new Error('A point is needed.');
        if (a === 'Copy') {
          copy = !copy;
          continue;
        }
        const z = ui.cplane().z;
        if (a === '3Point') {
          const p = await needPoint(ui, 'First point of the mirror', { from: null });
          const q = await needPoint(ui, 'Second point of the mirror', { from: p, preview: (x) => [lineLook(p, x)] });
          const r = await needPoint(ui, 'Third point of the mirror', { preview: (x) => [lineLook(p, q), lineLook(q, x), lineLook(x, p)] });
          const n = cross(sub(q, p), sub(r, p));
          if (length(n) < 1e-12) throw new Error('The three points lie in a line.');
          return void (await transform(ui, objs, mirror(p, unit(n)), copyKept(ui, copy)));
        }
        if (a === 'XAxis' || a === 'YAxis') {
          const p = await needPoint(ui, 'Point the mirror line goes through', { from: null });
          return void (await transform(ui, objs, mirror(p, unit(a === 'XAxis' ? ui.cplane().y : ui.cplane().x)), copyKept(ui, copy)));
        }
        const b = await needPoint(ui, 'End of mirror line', { from: a, preview: (p) => [lineLook(a, p)] });
        return void (await transform(ui, objs, mirror(a, unit(cross(sub(b, a), z))), copyKept(ui, copy)));
      }
    },
    ['Mi'],
  ),
  cmd('Shear', 'Transform', 'Deform', 'Slants objects: points move sideways in proportion to their distance along a reference direction from an origin.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to shear');
    const o = await needPoint(ui, 'Origin point', { from: null });
    const r = await needPoint(ui, 'Reference point (the direction that stays upright)', { from: o, preview: (p) => [lineLook(o, p)] });
    const angle = await ui.number('Shear angle (degrees)', 30, { min: -89, max: 89 });
    const up = unit(sub(r, o));
    await apply(ui, objs, shear(o, up, unit(cross(up, ui.cplane().z)), Math.tan(rad(angle))));
  }),
  cmd('Orient', 'Transform', 'Orient', 'Moves and turns objects so two reference points land on two target points; Scale also sizes them to fit, Copy leaves the original.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to orient');
    const p0 = await needPoint(ui, 'First reference point', { from: null });
    const p1 = await needPoint(ui, 'Second reference point', { from: p0, preview: (p) => [lineLook(p0, p)] });
    const q0 = await needPoint(ui, 'First target point', { from: null });
    const q1 = await needPoint(ui, 'Second target point', { from: q0, preview: (p) => [lineLook(q0, p)] });
    const sized = await yes(ui, 'Scale to fit?');
    const copy = await copyAsked(ui);
    let m = multiply(turnTo(q0, sub(p1, p0), sub(q1, q0), ui.cplane().z), translation(sub(q0, p0)));
    if (sized) m = multiply(scaling(q0, dist(q0, q1) / (dist(p0, p1) || 1)), m);
    await transform(ui, objs, m, copy);
  }),
  cmd('Orient3Pt', 'Transform', 'Orient', 'Moves and turns objects so three reference points land on three target points.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to orient');
    const from: Vec3[] = [];
    for (const k of ['First', 'Second', 'Third']) from.push(await needPoint(ui, `${k} reference point`, { from: from[from.length - 1] ?? null }));
    const to: Vec3[] = [];
    for (const k of ['First', 'Second', 'Third']) to.push(await needPoint(ui, `${k} target point`, { from: to[to.length - 1] ?? null }));
    const copy = await copyAsked(ui);
    await transform(ui, objs, planeToPlane(planeThrough(from[0] as Vec3, from[1] as Vec3, from[2] as Vec3), planeThrough(to[0] as Vec3, to[1] as Vec3, to[2] as Vec3)), copy);
  }),
  cmd('OrientOnSrf', 'Transform', 'Orient', 'Stands objects on a surface: a base point on the construction plane goes to points on the surface, upright along its normal there.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to orient');
    const base = await needPoint(ui, 'Base point', { from: null });
    const s = srf(await one(ui, 'Surface to stand them on', ['surface']));
    let n = 0;
    for (;;) {
      const p = await ui.point('Point on the surface (Enter when done)', { optional: true, from: null });
      if (!p) break;
      await transform(ui, objs, planeToPlane(movePlane(ui.cplane(), base), surfaceFrame(s, p)), true);
      n++;
    }
    ui.message(`${n} placed.`);
  }),
  cmd('OrientOnCrv', 'Transform', 'Orient', 'Places copies of objects on a curve: a base point goes to points on the curve, square to it there.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to orient');
    const base = await needPoint(ui, 'Base point', { from: null });
    const c = crv(await one(ui, 'Curve to place them on', ['curve']));
    let n = 0;
    for (;;) {
      const p = await ui.point('Point on the curve (Enter when done)', { optional: true, from: null });
      if (!p) break;
      await transform(ui, objs, planeToPlane(movePlane(ui.cplane(), base), perpFrame(c, paramNear(c, p))), true);
      n++;
    }
    ui.message(`${n} placed.`);
  }),
  cmd('RemapCPlane', 'Transform', 'Orient', 'Puts objects on another view’s construction plane, as they lie on this one.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to remap');
    const to = await ui.choice('Construction plane to remap to', ['Top', 'Front', 'Right', 'Bottom', 'Back', 'Left'] as const, 'Front');
    const copy = await copyAsked(ui);
    await transform(ui, objs, planeToPlane(ui.cplane(), VIEW_PLANES[to] as Plane), copy);
  }),
  cmd('ProjectToCPlane', 'Transform', 'Orient', 'Flattens curves, points, surfaces and meshes onto the construction plane.', async (ui) => {
    const objs = await ui.objects('Objects to flatten', ['point', 'curve', 'surface', 'mesh', 'cloud', 'subd'], { min: 1 });
    const keep = !(await yes(ui, 'Delete the originals?', true));
    await apply(ui, objs, projection(ui.cplane()), keep);
  }),
  cmd('SetPt', 'Transform', 'Orient', 'Lines objects’ points up: sets their x, y or z on the construction plane to that of a point.', async (ui) => {
    const objs = await ui.objects('Objects whose points to set', ['point', 'curve', 'surface', 'mesh', 'cloud', 'subd'], { min: 1 });
    const axes = await ui.choice('Coordinates to set', ['X', 'Y', 'Z', 'XY', 'XZ', 'YZ'] as const, 'Z');
    const to = toPlane(ui.cplane(), await needPoint(ui, 'Location for the points', { from: null }));
    const pl = ui.cplane();
    await morph(
      ui,
      objs,
      (p) => {
        const q = toPlane(pl, p);
        return fromPlane(pl, [axes.includes('X') ? to[0] : q[0], axes.includes('Y') ? to[1] : q[1], axes.includes('Z') ? to[2] : q[2]]);
      },
      { spans: 0 },
    );
  }),
  cmd('Align', 'Transform', 'Arrange', 'Lines objects up by their boxes on the construction plane: left, right, top, bottom, or by their middles.', async (ui) => {
    const objs = await ui.objects('Objects to align', ANY, { min: 2 });
    const how = await ui.choice('Align', ['Left', 'Right', 'Top', 'Bottom', 'HorizCenter', 'VertCenter', 'Concentric'] as const, 'Left');
    const pl = ui.cplane();
    const all = boxIn(pl, objs);
    const moved: string[] = [];
    for (const o of objs) {
      const b = boxIn(pl, [o]);
      const mid = (k: number, box: { min: Vec3; max: Vec3 }) => ((box.min[k] as number) + (box.max[k] as number)) / 2;
      const dx = how === 'Left' ? all.min[0] - b.min[0] : how === 'Right' ? all.max[0] - b.max[0] : how === 'HorizCenter' || how === 'Concentric' ? mid(0, all) - mid(0, b) : 0;
      const dy = how === 'Bottom' ? all.min[1] - b.min[1] : how === 'Top' ? all.max[1] - b.max[1] : how === 'VertCenter' || how === 'Concentric' ? mid(1, all) - mid(1, b) : 0;
      moved.push(...(await transform(ui, [o], translation(add(scale(pl.x, dx), scale(pl.y, dy))), false)).map((x) => x.id));
    }
    ui.select(moved);
  }),
  cmd('Distribute', 'Transform', 'Arrange', 'Spaces objects evenly between the first and the last, along the construction plane’s x, y or z.', async (ui) => {
    const objs = await ui.objects('Objects to distribute', ANY, { min: 3 });
    const axis = await ui.choice('Direction', ['X', 'Y', 'Z'] as const, 'X');
    const pl = ui.cplane();
    const k = 'XYZ'.indexOf(axis);
    const mids = objs.map((o) => ({ o, at: toPlane(pl, centreOf([o]))[k] as number })).sort((a, b) => a.at - b.at);
    const [lo, hi] = [mids[0]?.at ?? 0, mids[mids.length - 1]?.at ?? 0];
    const dir = [pl.x, pl.y, pl.z][k] as Vec3;
    const moved: string[] = [];
    for (const [i, m] of mids.entries()) moved.push(...(await transform(ui, [m.o], translation(scale(dir, lo + ((hi - lo) * i) / (mids.length - 1) - m.at)), false)).map((x) => x.id));
    ui.select(moved);
  }),
  cmd('Array', 'Transform', 'Array', 'Copies objects into rows, columns and levels along the construction plane’s x, y and z.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to array');
    const nx = Math.round(await ui.number('Number along x', 3, { min: 1, max: 1000 }));
    const ny = Math.round(await ui.number('Number along y', 3, { min: 1, max: 1000 }));
    const nz = Math.round(await ui.number('Number along z', 1, { min: 1, max: 1000 }));
    if (nx * ny * nz > 5000) throw new Error('That is more than 5,000 copies.');
    const box = boxIn(ui.cplane(), objs);
    const dx = nx > 1 ? await ui.number('Spacing along x', (box.max[0] - box.min[0]) * 1.5 || 10) : 0;
    const dy = ny > 1 ? await ui.number('Spacing along y', (box.max[1] - box.min[1]) * 1.5 || 10) : 0;
    const dz = nz > 1 ? await ui.number('Spacing along z', (box.max[2] - box.min[2]) * 1.5 || 10) : 0;
    const pl = ui.cplane();
    const made: string[] = [];
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++)
        for (let k = 0; k < nz; k++)
          if (i + j + k > 0) made.push(...(await transform(ui, objs, translation(add(add(scale(pl.x, dx * i), scale(pl.y, dy * j)), scale(pl.z, dz * k))), true)).map((o) => o.id));
    ui.select(made);
  }),
  cmd('ArrayLinear', 'Transform', 'Array', 'Copies in a row: a number of them, each the distance between two points from the last.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to array');
    const n = Math.round(await ui.number('Number of items (with the original)', 4, { min: 2, max: 5000 }));
    const a = await needPoint(ui, 'First reference point', { from: null });
    const b = await needPoint(ui, 'Second reference point (the spacing)', { from: a, preview: (p) => [lineLook(a, p)] });
    const made: string[] = [];
    for (let i = 1; i < n; i++) made.push(...(await transform(ui, objs, translation(scale(sub(b, a), i)), true)).map((o) => o.id));
    ui.select(made);
  }),
  cmd('ArrayPolar', 'Transform', 'Array', 'Copies round a centre, about the construction plane’s z; each copy may also step up along it.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to array');
    const c = await needPoint(ui, 'Centre of the array', { from: null });
    const n = Math.round(await ui.number('Number of items (with the original)', 6, { min: 2, max: 5000 }));
    const total = await ui.number('Angle to fill (degrees)', 360, { min: -360, max: 360 });
    const rise = await ui.number('Step up along z for each item', 0);
    const step = rad(Math.abs(total) >= 360 ? total / n : total / (n - 1));
    const z = ui.cplane().z;
    const made: string[] = [];
    for (let i = 1; i < n; i++) made.push(...(await transform(ui, objs, multiply(translation(scale(z, rise * i)), rotation(c, z, step * i)), true)).map((o) => o.id));
    ui.select(made);
  }),
  cmd('ArrayCrv', 'Transform', 'Array', 'Copies objects along a curve, evenly spaced and turning with it.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to array');
    const c = crv(await one(ui, 'Path curve', ['curve']));
    const n = Math.round(await ui.number('Number of items', 6, { min: 2, max: 5000 }));
    const turning = await yes(ui, 'Turn with the curve?', true);
    const us = divideByLength(c, n - 1);
    const f0 = perpFrame(c, us[0] as number);
    const made: string[] = [];
    for (const u of us.slice(1)) made.push(...(await transform(ui, objs, turning ? planeToPlane(f0, perpFrame(c, u)) : translation(sub(curvePoint(c, u), f0.o)), true)).map((o) => o.id));
    ui.select(made);
  }),
  cmd('ArraySrf', 'Transform', 'Array', 'Copies objects in a grid over a surface, each standing upright on it.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to array');
    const base = await needPoint(ui, 'Base point of the objects', { from: null });
    const s = srf(await one(ui, 'Surface', ['surface']));
    const nu = Math.round(await ui.number('Number along u', 4, { min: 1, max: 1000 }));
    const nv = Math.round(await ui.number('Number along v', 4, { min: 1, max: 1000 }));
    const [u0, u1] = surfaceDomainU(s);
    const [v0, v1] = surfaceDomainV(s);
    const from = movePlane(ui.cplane(), base);
    const made: string[] = [];
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const p = surfacePoint(s, nu > 1 ? u0 + ((u1 - u0) * i) / (nu - 1) : (u0 + u1) / 2, nv > 1 ? v0 + ((v1 - v0) * j) / (nv - 1) : (v0 + v1) / 2);
        made.push(...(await transform(ui, objs, planeToPlane(from, surfaceFrame(s, p)), true)).map((o) => o.id));
      }
    }
    ui.select(made);
  }),
  cmd('Twist', 'Transform', 'Deform', 'Twists objects about an axis: nothing at its start, the full angle at its end.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to twist');
    const a = await needPoint(ui, 'Start of twist axis', { from: null });
    const b = await needPoint(ui, 'End of twist axis', { from: a, preview: (p) => [lineLook(a, p)] });
    const angle = await ui.number('Angle (degrees)', 90);
    await morph(ui, objs, twist(a, b, rad(angle)));
  }),
  cmd('Taper', 'Transform', 'Deform', 'Narrows or widens objects along an axis: by one factor at its start and another at its end.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to taper');
    const a = await needPoint(ui, 'Start of taper axis', { from: null });
    const b = await needPoint(ui, 'End of taper axis', { from: a, preview: (p) => [lineLook(a, p)] });
    const k0 = await ui.number('Scale at the start', 1, { min: 0 });
    const k1 = await ui.number('Scale at the end', 0.5, { min: 0 });
    await morph(ui, objs, taper(a, b, k0, k1));
  }),
  cmd('Bend', 'Transform', 'Deform', 'Bends objects: a straight spine between two points is curved into an arc through a third.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to bend');
    const a = await needPoint(ui, 'Start of spine', { from: null });
    const b = await needPoint(ui, 'End of spine', { from: a, preview: (p) => [lineLook(a, p)] });
    const t = await needPoint(ui, 'Point to bend through', { from: b, preview: (p) => [linesLook([[a, p]])] });
    await morph(ui, objs, bend(a, b, t));
  }),
  cmd('Flow', 'Transform', 'Deform', 'Makes objects that lie along one curve lie along another; Stretch fits them to the new curve’s length.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to flow');
    const base = crv(await one(ui, 'Base curve (what they lie along now)', ['curve']));
    const target = crv(await one(ui, 'Target curve', ['curve']));
    const stretch = await yes(ui, 'Stretch to the target’s length?');
    const copy = await copyAsked(ui);
    await morph(ui, objs, flow(base, target, stretch), { copy });
  }),
  cmd('FlowAlongSrf', 'Transform', 'Deform', 'Makes objects that lie on one surface lie on another: each point keeps its place across the surface and its height off it.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to flow');
    const from = srf(await one(ui, 'Base surface (what they lie on now)', ['surface']));
    const to = srf(await one(ui, 'Target surface', ['surface']));
    const copy = await copyAsked(ui);
    const [a0, a1] = surfaceDomainU(from);
    const [b0, b1] = surfaceDomainV(from);
    const [c0, c1] = surfaceDomainU(to);
    const [d0, d1] = surfaceDomainV(to);
    await morph(
      ui,
      objs,
      (p) => {
        const [u, v] = surfaceClosest(from, p);
        const h = dot(sub(p, surfacePoint(from, u, v)), surfaceNormal(from, u, v));
        const [s, t] = [c0 + ((u - a0) / (a1 - a0 || 1)) * (c1 - c0), d0 + ((v - b0) / (b1 - b0 || 1)) * (d1 - d0)];
        return add(surfacePoint(to, s, t), scale(surfaceNormal(to, s, t), h));
      },
      { copy },
    );
  }),
  cmd('Stretch', 'Transform', 'Deform', 'Stretches the part of objects between two points along the line through them; what lies beyond moves along unchanged.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to stretch');
    const a = await needPoint(ui, 'Start of stretch axis', { from: null });
    const b = await needPoint(ui, 'End of stretch axis', { from: a, preview: (p) => [lineLook(a, p)] });
    const k = await ui.number('Stretch factor', 2, { min: 1e-9 });
    const d = unit(sub(b, a));
    const l = dist(a, b);
    await morph(ui, objs, (p) => add(p, scale(d, (k - 1) * Math.min(l, Math.max(0, dot(sub(p, a), d))))));
  }),
  cmd('Maelstrom', 'Transform', 'Deform', 'Swirls objects about a point on the construction plane: the full angle inside the first radius, fading to nothing at the second.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to swirl');
    const c = await needPoint(ui, 'Centre of the swirl', { from: null });
    const r0 = await ui.number('Inner radius', 2, { min: 0 });
    const r1 = await ui.number('Outer radius', 10, { min: r0 + 1e-9 });
    const angle = rad(await ui.number('Angle (degrees)', 90));
    const pl = movePlane(ui.cplane(), c);
    await morph(ui, objs, (p) => {
      const q = toPlane(pl, p);
      const r = Math.hypot(q[0], q[1]);
      const t = angle * (1 - smooth01((r - r0) / (r1 - r0)));
      return fromPlane(pl, [q[0] * Math.cos(t) - q[1] * Math.sin(t), q[0] * Math.sin(t) + q[1] * Math.cos(t), q[2]]);
    });
  }),
  cmd('Smooth', 'Transform', 'Deform', 'Evens out curves, surfaces, meshes and SubDs by pulling each control point towards the middle of its neighbours.', async (ui) => {
    const objs = await ui.objects('Objects to smooth', ['curve', 'surface', 'mesh', 'subd'], { min: 1 });
    const factor = await ui.number('Smooth factor (0 to 1)', 0.2, { min: 0, max: 1 });
    const steps = Math.round(await ui.number('Steps', 1, { min: 1, max: 100 }));
    const relax = (pts: readonly Vec3[]): Vec3[] => pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : lerp(p, lerp(pts[i - 1] as Vec3, pts[i + 1] as Vec3, 0.5), factor)));
    const out = objs.map((o) => {
      if (o.curve) {
        let pts = o.curve.points as Vec3[];
        for (let k = 0; k < steps; k++) pts = relax(pts);
        return { ...o, curve: { ...o.curve, points: pts } };
      }
      if (o.surface) {
        let rows = o.surface.points as Vec3[][];
        for (let k = 0; k < steps; k++) {
          rows = rows.map((r) => relax(r));
          const cols = (rows[0] as Vec3[]).map((_, j) => relax(rows.map((r) => r[j] as Vec3)));
          rows = rows.map((_, i) => cols.map((col) => col[i] as Vec3));
        }
        return { ...o, surface: { ...o.surface, points: rows } };
      }
      if (o.mesh) {
        const m = smoothMesh(o.mesh, steps, factor, true);
        return { ...o, mesh: { positions: [...m.positions], indices: [...m.indices] } };
      }
      const cage = o.subd?.cage;
      if (!cage) return o;
      let vs = cage.vertices as Vec3[];
      for (let k = 0; k < steps; k++) {
        const near = vs.map(() => [] as number[]);
        for (const f of cage.faces) for (const [i, a] of f.entries()) near[a]?.push(f[(i + 1) % f.length] as number, f[(i + f.length - 1) % f.length] as number);
        vs = vs.map((p, i) => {
          const ns = near[i] ?? [];
          if (!ns.length) return p;
          const mid = scale(
            ns.reduce((s, j) => add(s, vs[j] as Vec3), [0, 0, 0] as Vec3),
            1 / ns.length,
          );
          return lerp(p, mid, factor);
        });
      }
      return { ...o, subd: { ...(o.subd as NonNullable<ModelObject['subd']>), cage: { ...cage, vertices: vs } } };
    });
    ui.replace(objs, out);
  }),
  cmd('SoftMove', 'Transform', 'Deform', 'Moves the part of objects near a point, less and less the further away, out to a radius.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to move softly');
    const a = await needPoint(ui, 'Point to move from', { from: null });
    const r = await ui.number('Radius of influence', 10, { min: 1e-9 });
    const b = await needPoint(ui, 'Point to move to', { from: a, preview: (p) => [lineLook(a, p)] });
    const v = sub(b, a);
    await morph(ui, objs, (p) => add(p, scale(v, 1 - smooth01(dist(p, a) / r))));
  }),
  cmd('BoxEdit', 'Transform', 'Scale', 'Sets the size of objects’ bounding box along the construction plane’s x, y and z (0 leaves a size as it is), about its middle.', async (ui) => {
    const objs = await pickAll(ui, 'Objects to size');
    const pl = ui.cplane();
    const b = boxIn(pl, objs);
    const now = [0, 1, 2].map((k) => (b.max[k] as number) - (b.min[k] as number));
    const want: number[] = [];
    for (const [k, axis] of ['x', 'y', 'z'].entries()) want.push(await ui.number(`Size along ${axis} (now ${Number((now[k] as number).toFixed(4))}; 0 keeps it)`, 0, { min: 0 }));
    const f = want.map((w, k) => (w > 0 && (now[k] as number) > 1e-12 ? w / (now[k] as number) : 1));
    await apply(ui, objs, scalingIn(movePlane(pl, fromPlane(pl, lerp(b.min, b.max, 0.5))), f[0] as number, f[1] as number, f[2] as number));
  }),
  cmd('Bounce', 'Curve', 'Curve from objects', 'The path of a ray that starts at a point and bounces off surfaces a number of times, as a polyline.', async (ui) => {
    const a = await needPoint(ui, 'Start of the ray', { from: null });
    const b = await needPoint(ui, 'A point the ray heads for', { from: a, preview: (p) => [lineLook(a, p)] });
    const bounces = Math.round(await ui.number('Number of bounces', 3, { min: 1, max: 200 }));
    const meshes = ui
      .all()
      .filter((o) => !o.hidden && (o.mesh || o.brep || o.surface || o.subd))
      .map(trianglesOf);
    const pts: Vec3[] = [a];
    let from = a;
    let d = unit(sub(b, a));
    for (let k = 0; k <= bounces; k++) {
      let best: { point: Vec3; distance: number; normal: Vec3 } | null = null;
      for (const m of meshes) {
        const hit = rayMesh(m, add(from, scale(d, 1e-7)), d);
        if (!hit || (best && hit.distance >= best.distance)) continue;
        const i = hit.face * 3;
        const v = (j: number): Vec3 => [
          m.positions[(m.indices[i + j] as number) * 3] as number,
          m.positions[(m.indices[i + j] as number) * 3 + 1] as number,
          m.positions[(m.indices[i + j] as number) * 3 + 2] as number,
        ];
        best = { point: hit.point, distance: hit.distance, normal: unit(cross(sub(v(1), v(0)), sub(v(2), v(0)))) };
      }
      if (!best) {
        pts.push(add(from, scale(d, ui.modelSize() || 10)));
        break;
      }
      pts.push(best.point);
      from = best.point;
      d = unit(sub(d, scale(best.normal, 2 * dot(d, best.normal))));
    }
    ui.add([curveObj(ui, polyline(pts))]);
    ui.message(`${Math.max(0, pts.length - 2)} bounces.`);
  }),
];

/** An angle in radians: typed in degrees, or shown by two points round the axis. */
async function turnBy(ui: CommandUI, prompt: string, centre: Vec3, axis: Vec3, flags: { Copy: boolean }): Promise<number> {
  for (;;) {
    const word = await ui.numberOr(`${prompt} (Copy=${flags.Copy ? 'Yes' : 'No'})`, 90, ['Copy', 'Reference'] as const);
    if (typeof word === 'number') return rad(word);
    if (word === 'Copy') {
      flags.Copy = !flags.Copy;
      continue;
    }
    const level = (p: Vec3): Vec3 => sub(sub(p, centre), scale(axis, dot(sub(p, centre), axis)));
    const a = await needPoint(ui, 'First reference point', { from: centre, preview: (p) => [lineLook(centre, p)] });
    const b = await needPoint(ui, 'Second reference point', { from: centre, preview: (p) => [lineLook(centre, a), lineLook(centre, p)] });
    const [u, v] = [level(a), level(b)];
    if (length(u) < 1e-12 || length(v) < 1e-12) throw new Error('A reference point lies on the axis: it shows no direction.');
    return Math.atan2(dot(cross(u, v), axis), dot(u, v));
  }
}
/** A scale factor: typed, or the one that takes a first point as far as a second. */
async function growBy(ui: CommandUI, centre: Vec3, far: (p: Vec3) => number, flags: { Copy: boolean }): Promise<number> {
  for (;;) {
    const word = await ui.numberOr(`Scale factor (Copy=${flags.Copy ? 'Yes' : 'No'})`, 2, ['Copy', 'Reference'] as const, { min: 1e-9 });
    if (typeof word === 'number') return word;
    if (word === 'Copy') {
      flags.Copy = !flags.Copy;
      continue;
    }
    const a = far(await needPoint(ui, 'First reference point', { from: centre, preview: (p) => [lineLook(centre, p)] }));
    const b = far(await needPoint(ui, 'Second reference point', { from: centre, preview: (p) => [lineLook(centre, p)] }));
    if (a < 1e-12 || b < 1e-12) throw new Error('A reference point lies at the origin: it shows no length.');
    return b / a;
  }
}
