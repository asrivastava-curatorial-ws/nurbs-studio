/**
 * SubD commands: cages of the usual shapes and from curves, surfaces and meshes; creases,
 * extruding, bridging, stitching, offsetting and mirroring; and turning a SubD into NURBS.
 */
import { cross, curvePoint, dist, divideByLength, type NurbsSurface, sub, surfaceDomainU, surfaceDomainV, surfacePoint, unit, type Vec3 } from '../../lib/nurbs/core';
import { subdivideMesh } from '../../lib/nurbs/mesh';
import { DEFAULT_MATERIAL, type ModelObject, make } from '../../lib/nurbs/model';
import { fromPlane, isClosedCurve, movePlane, type Plane, toPlane } from '../../lib/nurbs/more';
import { surfacesToBrep } from '../../lib/nurbs/occt';
import { boxCage, type Cage, edgeKey, planeCage, subdivide } from '../../lib/nurbs/subd';
import {
  cylinderCage,
  extrudeFace,
  gridCage,
  meshCage,
  mirrorCage,
  nearestEdge,
  nearestFace,
  nearestVertex,
  offsetCage,
  openEdges,
  sphereCage,
  stitch,
  tidyCage,
  toNurbs,
  torusCage,
} from '../../lib/nurbs/subd-more';
import { sweepAlong, sweepBetween } from '../../lib/nurbs/sweeps';
import { friendlyCurve } from '../uphold';
import { brepObj, type Command, type CommandUI, cmd, crv, each, lineLook, needPoint, numberWith, one, trianglesOf, yes } from './kit';

type SubD = NonNullable<ModelObject['subd']>;
const subd = (ui: CommandUI, cage: Cage, name = ''): ModelObject => make('subd', ui.layer(), { subd: { cage, level: 3 }, material: DEFAULT_MATERIAL }, name);
const flat = (ui: CommandUI, at: Vec3): Plane => movePlane(ui.cplane(), at);
const cageOf = (o: ModelObject): Cage => {
  if (!o.subd) throw new Error('A SubD is needed.');
  return o.subd.cage;
};
const withCage = (o: ModelObject, cage: Cage): ModelObject => ({ ...o, subd: { ...(o.subd as SubD), cage } });
const subds = (ui: CommandUI, prompt = 'SubDs') => ui.objects(prompt, ['subd'], { min: 1 });
const reach = (ui: CommandUI, a: Vec3, b: Vec3): number => {
  const [p, q] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1]) || dist(a, b);
};
/** A cage built on the world's axes, stood on a plane. */
const onto = (cage: Cage, pl: Plane): Cage => ({ ...cage, vertices: cage.vertices.map((v) => fromPlane(pl, v)) });
/** Points of a surface on an even grid, as a cage; ways the surface closes on itself close the cage too. */
function surfaceGrid(s: NurbsSurface, nu: number, nv: number): Cage {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const at = (i: number, j: number) => surfacePoint(s, u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * j) / nv);
  const closedU = Array.from({ length: nv + 1 }, (_, j) => dist(at(0, j), at(nu, j))).every((d) => d < 1e-6);
  const closedV = Array.from({ length: nu + 1 }, (_, i) => dist(at(i, 0), at(i, nv))).every((d) => d < 1e-6);
  const grid = Array.from({ length: closedU ? nu : nu + 1 }, (_, i) => Array.from({ length: closedV ? nv : nv + 1 }, (_, j) => at(i, j)));
  return gridCage(grid, closedU, closedV);
}
/** Cage points that lie in the same place made one. */
function weldCage(cage: Cage, tolerance = 1e-7): Cage {
  const index = new Map<string, number>();
  const map = cage.vertices.map((v, i) => {
    const key = v.map((x) => Math.round(x / tolerance)).join(',');
    const have = index.get(key);
    if (have !== undefined) return have;
    index.set(key, i);
    return i;
  });
  const faces = cage.faces.map((f) => f.map((i) => map[i] as number).filter((i, k, all) => i !== all[(k + 1) % all.length])).filter((f) => f.length >= 3);
  const creases = (cage.creases ?? []).map((k) => edgeKey(...(k.split('-').map((x) => map[Number(x)] as number) as [number, number])));
  return tidyCage({ vertices: cage.vertices, faces, ...(creases.length ? { creases } : {}) });
}
/** Two faces with as many corners as each other taken out, and a tunnel of quads put between their edges. */
function bridge(cage: Cage, fa: number, fb: number): Cage {
  const [A, B] = [cage.faces[fa] as number[], cage.faces[fb] as number[]];
  if (fa === fb || A.length !== B.length) throw new Error('Pick two different faces with the same number of sides.');
  if (A.some((v) => B.includes(v))) throw new Error('The two faces touch; a bridge joins faces that stand apart.');
  const n = A.length;
  const V = cage.vertices;
  // B runs the other way round as seen from A; try each way of pairing corners and take the least twisted.
  let best = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let k = 0; k < n; k++) {
    const total = A.reduce((s, a, i) => s + dist(V[a] as Vec3, V[B[(((k - i) % n) + n) % n] as number] as Vec3), 0);
    if (total < least) {
      least = total;
      best = k;
    }
  }
  const b = (i: number) => B[(((best - i) % n) + n) % n] as number;
  const faces = cage.faces.filter((_, i) => i !== fa && i !== fb).map((f) => [...f]);
  for (let i = 0; i < n; i++) faces.push([A[i] as number, A[(i + 1) % n] as number, b(i + 1), b(i)]);
  return { ...cage, faces };
}
async function edgesNear(ui: CommandUI, cage: Cage, prompt: string): Promise<string[]> {
  const keys: string[] = [];
  for (;;) {
    const p = await ui.point(`${prompt} (${keys.length} so far; Enter when done)`, { optional: true, from: null });
    if (!p) return keys;
    keys.push(edgeKey(...nearestEdge(cage, p)));
  }
}

export const SUBD_COMMANDS: readonly Command[] = [
  cmd('SubDBox', 'SubD', 'Primitives', 'A SubD box: a cage of quads on the construction plane, smoothed into a rounded shape.', async (ui) => {
    const a = await needPoint(ui, 'First corner of base', { from: null });
    const b = await needPoint(ui, 'Other corner of base', { from: a, preview: (p) => [lineLook(a, p)] });
    const [qa, qb] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
    const h = await ui.number('Height', Math.max(1, Math.abs(qb[0] - qa[0])));
    const n = Math.round(await ui.number('Divisions a side', 2, { min: 1, max: 16 }));
    const lo: Vec3 = [Math.min(qa[0], qb[0]), Math.min(qa[1], qb[1]), Math.min(qa[2], qa[2] + h)];
    const hi: Vec3 = [Math.max(qa[0], qb[0]), Math.max(qa[1], qb[1]), Math.max(qa[2], qa[2] + h)];
    ui.add([subd(ui, onto(boxCage(lo, hi, n), ui.cplane()))]);
  }),
  cmd('SubDPlane', 'SubD', 'Primitives', 'A flat SubD sheet on the construction plane, to pull into shape with its points on.', async (ui) => {
    const a = await needPoint(ui, 'First corner', { from: null });
    const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [lineLook(a, p)] });
    const nx = Math.round(await ui.number('Faces along x', 4, { min: 1, max: 100 }));
    const ny = Math.round(await ui.number('Faces along y', 4, { min: 1, max: 100 }));
    const [qa, qb] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
    ui.add([subd(ui, onto(planeCage([Math.min(qa[0], qb[0]), Math.min(qa[1], qb[1]), qa[2]], [Math.max(qa[0], qb[0]), Math.max(qa[1], qb[1]), qa[2]], nx, ny), ui.cplane()))]);
  }),
  cmd('SubDSphere', 'SubD', 'Primitives', 'A SubD ball by centre and radius.', async (ui) => {
    const c = await needPoint(ui, 'Centre of sphere', { from: null });
    const e = await needPoint(ui, 'Radius (a point, or a number)', { from: c });
    const n = Math.round(await ui.number('Divisions a side of the cage', 2, { min: 1, max: 12 }));
    ui.add([subd(ui, sphereCage(flat(ui, c), dist(c, e), n))]);
  }),
  cmd('SubDEllipsoid', 'SubD', 'Primitives', 'A SubD ellipsoid by centre and its three half-axes, along the construction plane’s x, y and z.', async (ui) => {
    const c = await needPoint(ui, 'Centre of ellipsoid', { from: null });
    const r: number[] = [];
    for (const axis of ['x', 'y', 'z']) r.push(await ui.number(`Half-axis along ${axis}`, 5 - r.length * 1.5, { min: 1e-9 }));
    const pl = flat(ui, c);
    const ball = sphereCage(pl, 1, 2);
    ui.add([
      subd(ui, {
        ...ball,
        vertices: ball.vertices.map((v) => {
          const q = toPlane(pl, v);
          return fromPlane(pl, [q[0] * (r[0] as number), q[1] * (r[1] as number), q[2] * (r[2] as number)]);
        }),
      }),
    ]);
  }),
  ...(['SubDCylinder', 'SubDCone', 'SubDTruncatedCone'] as const).map((name) =>
    cmd(
      name,
      'SubD',
      'Primitives',
      name === 'SubDCylinder'
        ? 'A SubD cylinder by base centre, radius and height; Cap closes its ends flat, with sharp rims.'
        : name === 'SubDCone'
          ? 'A SubD cone by base centre, radius and height.'
          : 'A SubD cone with its top cut off.',
      async (ui) => {
        const c = await needPoint(ui, 'Centre of the base', { from: null });
        const e = await needPoint(ui, 'Radius (a point, or a number)', { from: c });
        const r = reach(ui, c, e);
        const flags = { Cap: true };
        const h = await numberWith(ui, 'Height', r * 2, flags, { min: 1e-9 });
        const top = name === 'SubDCylinder' ? r : name === 'SubDCone' ? 0 : await ui.number('Top radius', r / 2, { min: 1e-9 });
        const around = Math.round((await ui.number('Faces round (an even number)', 8, { min: 4, max: 64 })) / 2) * 2;
        ui.add([subd(ui, cylinderCage(flat(ui, c), r, top, h, around, 2, flags.Cap))]);
      },
      name === 'SubDTruncatedCone' ? ['SubDTCone'] : [],
    ),
  ),
  cmd('SubDTorus', 'SubD', 'Primitives', 'A SubD torus by centre, the radius to the middle of its tube, and the tube’s radius.', async (ui) => {
    const c = await needPoint(ui, 'Centre of torus', { from: null });
    const e = await needPoint(ui, 'Radius to the middle of the tube (a point, or a number)', { from: c });
    const minor = await ui.number('Tube radius', reach(ui, c, e) / 4, { min: 1e-9 });
    ui.add([subd(ui, torusCage(flat(ui, c), reach(ui, c, e), minor, 12, 6))]);
  }),
  cmd('SubDLoft', 'SubD', 'From curves', 'A SubD through curves, in the order picked: each curve gives a row of cage points.', async (ui) => {
    const objs = await ui.objects('Curves to loft through, in order', ['curve'], { min: 2 });
    const n = Math.round(await ui.number('Cage points along each curve', 8, { min: 3, max: 200 }));
    const closed = objs.length > 2 && (await yes(ui, 'Closed loft?'));
    const round = objs.every((o) => isClosedCurve(crv(o), 1e-6));
    const grid = objs.map((o) => {
      const c = crv(o);
      const us = divideByLength(c, round ? n : n - 1);
      return (round ? us.slice(0, -1) : us).map((u) => curvePoint(c, u));
    });
    ui.add([subd(ui, gridCage(grid, closed, round))]);
  }),
  cmd('SubDSweep1', 'SubD', 'From curves', 'A SubD from cross-section curves carried along a rail.', async (ui) => {
    const rail = crv(await one(ui, 'Rail', ['curve']));
    const sections = (await ui.objects('Cross-section curves', ['curve'], { min: 1 })).map(crv);
    const along = Math.round(await ui.number('Cage faces along the rail', 8, { min: 2, max: 200 }));
    const across = Math.round(await ui.number('Cage faces across', 4, { min: 2, max: 200 }));
    ui.add([subd(ui, surfaceGrid(sweepAlong(rail, sections), along, across))]);
  }),
  cmd('SubDSweep2', 'SubD', 'From curves', 'A SubD from cross-section curves carried along two rails.', async (ui) => {
    const rails = await ui.objects('The two rails', ['curve'], { min: 2, max: 2 });
    const sections = (await ui.objects('Cross-section curves (from one rail to the other)', ['curve'], { min: 1 })).map(crv);
    const along = Math.round(await ui.number('Cage faces along the rails', 8, { min: 2, max: 200 }));
    const across = Math.round(await ui.number('Cage faces across', 4, { min: 2, max: 200 }));
    ui.add([subd(ui, surfaceGrid(sweepBetween(crv(rails[0]), crv(rails[1]), sections), along, across))]);
  }),
  cmd(
    'ToSubD',
    'SubD',
    'Convert',
    'Makes SubDs of other objects: a surface’s control points become the cage (so the SubD lies close to it); a mesh gives one cage face for each of its faces.',
    async (ui) => {
      const objs = await ui.objects('Surfaces, polysurfaces and meshes', ['surface', 'brep', 'mesh'], { min: 1 });
      const keep = await yes(ui, 'Keep the originals?');
      const made = objs.map((o) => {
        if (o.surface) {
          const s = o.surface;
          const rows = s.points as Vec3[][];
          const closedU = (rows[0] as Vec3[]).every((p, j) => dist(p, (rows[rows.length - 1] as Vec3[])[j] as Vec3) < 1e-9);
          const closedV = rows.every((r) => dist(r[0] as Vec3, r[r.length - 1] as Vec3) < 1e-9);
          const grid = (closedU ? rows.slice(0, -1) : rows).map((r) => (closedV ? r.slice(0, -1) : r));
          return { ...subd(ui, gridCage(grid, closedU, closedV), o.name), layer: o.layer };
        }
        const m = trianglesOf(o);
        return { ...subd(ui, meshCage(m.positions, m.indices), o.name), layer: o.layer };
      });
      if (keep) ui.add(made);
      else ui.replace(objs, made);
    },
  ),
  cmd(
    'ToNURBS',
    'SubD',
    'Convert',
    'Makes a NURBS polysurface of a SubD’s smooth surface: one patch for each cage quad. Exact where the cage is a regular grid; a close fit round points where three, five or more faces meet. Closed SubDs become solids.',
    async (ui) => {
      const objs = await subds(ui);
      const keep = await yes(ui, 'Keep the SubDs?');
      const made: ModelObject[] = [];
      for (const o of objs) {
        const patches = toNurbs(cageOf(o));
        const shape = await ui.busy(`Joining ${patches.length} patches…`, surfacesToBrep(patches, true));
        made.push({ ...brepObj(ui, shape, o.name), layer: o.layer, ...(o.material ? { material: o.material } : {}) });
        ui.message(`${patches.length} patches; ${shape.solid ? 'a closed solid' : 'an open polysurface'}.`);
      }
      if (keep) ui.add(made);
      else ui.replace(objs, made);
    },
  ),
  cmd('SubDivide', 'SubD', 'Edit', 'Divides every face of SubD cages (and meshes) into smaller ones, for finer control; the smooth shape of a SubD stays the same.', async (ui) => {
    const objs = await ui.objects('SubDs and meshes', ['subd', 'mesh'], { min: 1 });
    await each(ui, objs, (o) => {
      if (o.subd) return withCage(o, subdivide(o.subd.cage));
      const m = subdivideMesh(o.mesh as NonNullable<ModelObject['mesh']>);
      return { ...o, mesh: { positions: [...m.positions], indices: [...m.indices] } };
    });
  }),
  cmd(
    'Crease',
    'SubD',
    'Edit',
    'Makes cage edges sharp: click near the middle of each edge.',
    async (ui) => {
      const o = await one(ui, 'SubD', ['subd']);
      const keys = await edgesNear(ui, cageOf(o), 'Click an edge to crease');
      if (keys.length) ui.replace([o], [withCage(o, { ...cageOf(o), creases: [...new Set([...(cageOf(o).creases ?? []), ...keys])] })]);
    },
    ['SubDCrease'],
  ),
  cmd('RemoveCrease', 'SubD', 'Edit', 'Makes creased cage edges smooth again: click near each, or type All.', async (ui) => {
    const o = await one(ui, 'SubD', ['subd']);
    const first = await ui.pointOr('Click a creased edge (or All)', ['All'] as const, { from: null, optional: true });
    if (first === 'All') return ui.replace([o], [withCage(o, { vertices: cageOf(o).vertices, faces: cageOf(o).faces })]);
    const drop = new Set<string>();
    if (first) drop.add(edgeKey(...nearestEdge(cageOf(o), first)));
    for (const k of first ? await edgesNear(ui, cageOf(o), 'Click another creased edge') : []) drop.add(k);
    const creases = (cageOf(o).creases ?? []).filter((k) => !drop.has(k));
    ui.replace([o], [withCage(o, { vertices: cageOf(o).vertices, faces: cageOf(o).faces, ...(creases.length ? { creases } : {}) })]);
  }),
  cmd('ExtrudeSubD', 'SubD', 'Edit', 'Pulls a cage face out along its normal (or in, with a minus distance), growing new faces round it.', async (ui) => {
    const o = await one(ui, 'SubD', ['subd']);
    const p = await needPoint(ui, 'Click the face to extrude', { from: null });
    const d = await ui.number('Distance', 1);
    ui.replace([o], [withCage(o, extrudeFace(cageOf(o), nearestFace(cageOf(o), p), d))]);
  }),
  cmd(
    'Bridge',
    'SubD',
    'Edit',
    'Joins two cage faces that stand apart with a tunnel of faces between their edges; the two faces go. Within one SubD, or between two (which become one).',
    async (ui) => {
      const objs = await ui.objects('One SubD, or the two to join', ['subd'], { min: 1, max: 2 });
      let cage = cageOf(objs[0] as ModelObject);
      if (objs[1]) {
        const other = cageOf(objs[1]);
        const n0 = cage.vertices.length;
        cage = { vertices: [...cage.vertices, ...other.vertices], faces: [...cage.faces, ...other.faces.map((f) => f.map((i) => i + n0))] };
      }
      const a = await needPoint(ui, 'Click the first face', { from: null });
      const b = await needPoint(ui, 'Click the second face', { from: null });
      ui.replace(objs, [withCage(objs[0] as ModelObject, bridge(cage, nearestFace(cage, a), nearestFace(cage, b)))]);
    },
  ),
  cmd('Stitch', 'SubD', 'Edit', 'Makes two cage points one: the second moves onto the first, closing the gap between them.', async (ui) => {
    const o = await one(ui, 'SubD', ['subd']);
    const a = await needPoint(ui, 'Click the point that stays', { from: null });
    const b = await needPoint(ui, 'Click the point that moves onto it', { from: null });
    const [ia, ib] = [nearestVertex(cageOf(o), a), nearestVertex(cageOf(o), b)];
    if (ia === ib) throw new Error('Those are the same point.');
    ui.replace([o], [withCage(o, stitch(cageOf(o), ia, ib))]);
  }),
  cmd('OffsetSubD', 'SubD', 'Edit', 'A copy of a SubD moved out along its normals; Solid joins the two into a closed shell with a wall thickness.', async (ui) => {
    const objs = await subds(ui);
    const flags = { Solid: false };
    const d = await numberWith(ui, 'Offset distance (minus for inwards)', 1, flags);
    ui.add(objs.map((o) => ({ ...subd(ui, offsetCage(cageOf(o), d, flags.Solid), o.name), layer: o.layer })));
  }),
  cmd(
    'Reflect',
    'SubD',
    'Edit',
    'Mirrors a SubD across a line on the construction plane and joins the two halves where they touch the mirror. Its points then move together with their images in the mirror (RemoveSymmetry frees them).',
    async (ui) => {
      const o = await one(ui, 'SubD', ['subd']);
      const a = await needPoint(ui, 'Start of mirror line', { from: null });
      const b = await needPoint(ui, 'End of mirror line', { from: a, preview: (p) => [lineLook(a, p)] });
      const normal = unit(cross(sub(b, a), ui.cplane().z));
      const next = withCage(o, mirrorCage(cageOf(o), a, normal, Math.max(1e-6, ui.doc().tolerance)));
      // The SubD is held to its mirror from now on: a point moved on one side is followed by its image on the other.
      ui.replace([o], [{ ...next, subd: { ...(next.subd as SubD), symmetry: { kind: 'mirror', origin: a, normal } } }]);
    },
  ),
  cmd('SubDDisplayToggle', 'SubD', 'Edit', 'Shows SubDs as their flat cages, or smooth again.', async (ui) => {
    const objs = ui.all().filter((o) => o.subd);
    if (!objs.length) return ui.message('There are no SubDs.');
    const smooth = objs.some((o) => (o.subd as SubD).level > 0);
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, subd: { ...(o.subd as SubD), level: smooth ? 0 : 3 } })),
    );
    ui.message(smooth ? 'SubDs are shown as flat cages.' : 'SubDs are shown smooth.');
  }),
  cmd('RepairSubD', 'SubD', 'Edit', 'Mends SubD cages: points in the same place are made one, faces left with fewer than three corners go, and so do points no face uses.', async (ui) => {
    const objs = await subds(ui);
    let merged = 0;
    await each(ui, objs, (o) => {
      const fixed = weldCage(cageOf(o), Math.max(1e-7, ui.doc().tolerance));
      merged += cageOf(o).vertices.length - fixed.vertices.length;
      return withCage(o, fixed);
    });
    ui.message(`${merged} cage points removed.`);
  }),
  ...(['SelOpenSubD', 'SelClosedSubD'] as const).map((name) =>
    cmd(name, 'Select', 'By shape', name === 'SelOpenSubD' ? 'Selects SubDs that have open edges.' : 'Selects SubDs that are closed all round.', async (ui) => {
      const hits = ui.all().filter((o) => o.subd && !o.hidden && !o.locked && openEdges(o.subd.cage).length > 0 === (name === 'SelOpenSubD'));
      ui.select([...ui.selection().map((o) => o.id), ...hits.map((o) => o.id)]);
      ui.message(`${hits.length} SubD${hits.length === 1 ? '' : 's'} added to the selection.`);
    }),
  ),
  cmd(
    'MakeSubDFriendly',
    'Curve',
    'Rebuild',
    'Rebuilds curves as plain degree 3 curves with even knots and ends free of curvature, the kind SubD edges are, so they fit SubDs made from them. The second control point from each end is then held where the end stays so (SubDUnfriend frees it).',
    async (ui) => {
      const objs = await ui.objects('Curves', ['curve'], { min: 1 });
      await each(ui, objs, (o) => ({ ...o, curve: friendlyCurve(crv(o), Math.max(5, crv(o).points.length)), friendly: true }));
    },
  ),
];
