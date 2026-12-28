/**
 * Cage editing: a box of control points that bends what is held in it, and the soft edits that
 * pull a part of a curve, a surface or anything else with the pull fading over a distance.
 * Objects held in a cage follow it through History: move the cage's control points and they bend.
 */
import { type Held, makeCage } from '../../lib/nurbs/cage';
import {
  add,
  closestParam,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  dot,
  elevateDegree,
  greville,
  scale,
  sub,
  surfaceDerivs,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { boundsOf, type ModelObject, make } from '../../lib/nurbs/model';
import { fromPlane, refineCurve, refineSurfaceEvenly, surfaceClosest, toPlane } from '../../lib/nurbs/more';
import { occt } from '../../lib/nurbs/occt';
import { joinSkins, type Skin } from '../../lib/nurbs/solid-map';
import { gripPoints, parseGrip, withGripPoints } from '../grips';
import type { Command, CommandUI } from '../types';
import { ANY, cmd, crv, fmt, lineLook, needPoint, one, ref, srf } from './kit';
import { plural } from './more-kit';
import { addToSelection, pool } from './select';
import { morph } from './transforms';

const HOLDABLE: readonly ModelObject['kind'][] = ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud'];
/** 1 at nothing, 0 at 1 and beyond, falling smoothly between. */
const fade = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return 1 - t * t * (3 - 2 * t);
};
/** Which objects each cage holds, by the cage's id. */
function heldBy(ui: CommandUI): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [child, rec] of Object.entries(ui.doc().history)) if (rec.op === 'cage' && rec.inputs[0]) out.set(rec.inputs[0], [...(out.get(rec.inputs[0]) ?? []), child]);
  return out;
}
/** A shape as a cage holds it: curves and surfaces are given enough control points to bend smoothly. */
async function holdable(ui: CommandUI, o: ModelObject): Promise<Held> {
  if (o.point) return { point: o.point };
  if (o.curve) return { curve: refineCurve(o.curve.degree < 3 ? elevateDegree(o.curve, 3) : o.curve, 12) };
  if (o.surface) return { surface: refineSurfaceEvenly(o.surface, 12) };
  if (o.mesh) return { mesh: o.mesh };
  if (o.subd) return { subd: o.subd };
  if (o.cloud) return { cloud: o.cloud };
  // A polysurface bends face by face, each with the curves that bound it.
  return { skins: await ui.busy('Reading the faces…', occt<Skin[]>('skins', { item: ref(o) })) };
}
/** A cage round objects: their box, a little larger so that nothing lies on its skin. */
function cageRound(ui: CommandUI, objs: readonly ModelObject[], counts: readonly [number, number, number]): ModelObject {
  const b = boundsOf(objs);
  if (!b) throw new Error('Those objects have no size to put a cage round.');
  const pad = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2], 1e-6) * 0.02;
  const size = [0, 1, 2].map((x) => Math.max((b.max[x] as number) - (b.min[x] as number), 0) + 2 * pad) as [number, number, number];
  return make(
    'cage',
    ui.layer(),
    {
      ffd: makeCage(
        [b.min[0] - pad, b.min[1] - pad, b.min[2] - pad],
        [
          [size[0], 0, 0],
          [0, size[1], 0],
          [0, 0, size[2]],
        ],
        counts,
      ),
    },
    'Cage',
  );
}
async function countsAsked(ui: CommandUI): Promise<[number, number, number]> {
  const ask = (axis: string, value: number) => ui.number(`Control points along ${axis}`, value, { min: 2, max: 24 }).then(Math.round);
  const x = await ask('x', 4);
  const y = await ask('y', x);
  const z = await ask('z', y);
  return [x, y, z];
}

export const CAGE_COMMANDS: readonly Command[] = [
  cmd(
    'Cage',
    'Transform',
    'Cage',
    'Makes a cage: a box of control points, round objects you pick or between two corners and a height, with so many control points each way. CageEdit puts objects in it.',
    async (ui) => {
      const objs = await ui.objects('Objects to put the cage round (Enter to draw a box instead)', ANY, { min: 0 });
      let cage: ModelObject;
      if (objs.length) cage = cageRound(ui, objs, await countsAsked(ui));
      else {
        const a = await needPoint(ui, 'First corner of the cage', { from: null });
        const b = await needPoint(ui, 'Opposite corner of its base', { from: a, preview: (p) => [lineLook(a, p)] });
        const h = await ui.number('Height', dist(a, b) / 2 || 1);
        const cp = ui.cplane();
        const [p, q] = [toPlane(cp, a), toPlane(cp, b)];
        const lo: Vec3 = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), p[2] + Math.min(0, h)];
        const size: Vec3 = [Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]), Math.abs(h)];
        if (size.some((v) => v < 1e-9)) throw new Error('The cage needs some length, some width and some height.');
        cage = make('cage', ui.layer(), { ffd: makeCage(fromPlane(cp, lo), [scale(cp.x, size[0]), scale(cp.y, size[1]), scale(cp.z, size[2])], await countsAsked(ui)) }, 'Cage');
      }
      ui.add([cage]);
      ui.message(`A cage of ${(cage.ffd?.counts ?? []).join(' by ')} control points. CageEdit puts objects in it; PointsOn shows its points to move.`);
    },
  ),
  cmd(
    'CageEdit',
    'Transform',
    'Cage',
    'Puts objects in a cage, so that they bend as its control points are moved: in a cage you pick, or in a new one made round them (BoundingBox). The cage’s points are shown, ready to move; the objects follow at once.',
    async (ui) => {
      const objs = await ui.objects('Objects to hold in the cage', HOLDABLE, { min: 1 });
      const where = await ui.choice('Cage', ['BoundingBox', 'Pick'] as const, ui.all().some((o) => o.kind === 'cage') ? 'Pick' : 'BoundingBox');
      let cage: ModelObject;
      if (where === 'Pick') cage = await one(ui, 'Cage', ['cage']);
      else {
        cage = cageRound(ui, objs, await countsAsked(ui));
        ui.add([cage]);
      }
      const held: [ModelObject, Held][] = [];
      for (const o of objs) held.push([o, await holdable(ui, o)]);
      // Held whether History is being recorded or not: following the cage is what holding means.
      ui.change((d) => ({
        ...d,
        history: { ...d.history, ...Object.fromEntries(held.map(([o, original]) => [o.id, { op: 'cage', inputs: [cage.id], args: { original, ...(o.brep ? { solid: o.brep.solid } : {}) } }])) },
      }));
      ui.pointsFor([...ui.pointsFor(), cage.id]);
      ui.select([cage.id]);
      ui.message(
        `${plural(objs.length, 'object')} held in the cage. Pick its control points and move them (Move, Scale, Rotate, the gumball): what it holds bends with it. ReleaseFromCage lets objects go.`,
      );
    },
  ),
  cmd('ReleaseFromCage', 'Transform', 'Cage', 'Lets objects go from the cage that holds them: they stay as it has bent them, and no longer follow it.', async (ui) => {
    const objs = await ui.objects('Objects to let go', HOLDABLE, { min: 1 });
    const held = new Set([...heldBy(ui).values()].flat());
    const free = objs.filter((o) => held.has(o.id));
    if (!free.length) throw new Error('None of those is held in a cage.');
    const ids = new Set(free.map((o) => o.id));
    ui.change((d) => ({ ...d, history: Object.fromEntries(Object.entries(d.history).filter(([id, rec]) => !(rec.op === 'cage' && ids.has(id)))) }));
    ui.message(`${plural(free.length, 'object')} let go.`);
  }),
  cmd('SelCaptives', 'Select', 'By property', 'Selects every object that is held in a cage.', async (ui) => {
    const held = new Set([...heldBy(ui).values()].flat());
    addToSelection(
      ui,
      pool(ui).filter((o) => held.has(o.id)),
    );
  }),
  cmd('SelControls', 'Select', 'By property', 'Selects every cage that holds objects.', async (ui) => {
    const holding = heldBy(ui);
    addToSelection(
      ui,
      pool(ui).filter((o) => holding.has(o.id)),
    );
  }),
  cmd('ExtractOriginalCaptives', 'Transform', 'Cage', 'Adds copies of objects held in a cage as they were before the cage bent them.', async (ui) => {
    const objs = await ui.objects('Objects held in a cage', HOLDABLE, { min: 1 });
    const made: ModelObject[] = [];
    for (const o of objs) {
      const rec = ui.doc().history[o.id];
      if (rec?.op !== 'cage') continue;
      const was = rec.args.original as Held;
      if (was.skins) made.push(make('brep', o.layer, { brep: await ui.busy('Joining the faces…', joinSkins(occt, was.skins, rec.args.solid !== false)) }, o.name));
      else made.push(make(o.kind, o.layer, { ...was } as Partial<ModelObject>, o.name));
    }
    if (!made.length) throw new Error('None of those is held in a cage.');
    ui.add(made);
  }),

  /* ------------------------------------------------------------ soft edits -- */
  cmd(
    'SoftEditCrv',
    'Transform',
    'Deform',
    'Pulls a point of a curve to another place: the curve follows over a distance along it to either side, less and less the further from the point.',
    async (ui) => {
      const hit = await ui.pickOn('Point on a curve to pull', ['curve']);
      if (!hit) return;
      const whole = crv(hit.object);
      const reach = await ui.number('Distance along the curve that follows', Number((curveLength(whole) / 4).toPrecision(3)) || 1, { min: 1e-9 });
      const to = await needPoint(ui, 'Where to pull it to', { from: hit.point, preview: (p) => [lineLook(hit.point, p)] });
      if (reach < curveLength(whole) / 200) throw new Error(`That distance is too short for the curve to follow: give ${fmt(curveLength(whole) / 200, 3)} or more.`);
      // Enough control points that some lie within the distance; never so many that a tiny distance takes for ever.
      const c = refineCurve(whole.degree < 3 ? elevateDegree(whole, 3) : whole, Math.max(16, Math.min(400, Math.ceil((curveLength(whole) / reach) * 8))));
      const [t0] = curveDomain(c);
      const at = closestParam(c, hit.point);
      const here = curveLength(c, t0, at);
      const share = greville(c).map((g) => fade(Math.abs(curveLength(c, t0, g) - here) / reach));
      // The control points are moved a little more than the pull, so that the point pulled lands where it was pulled to.
      const moved = curvePoint({ ...c, points: share.map((w) => [w, 0, 0] as Vec3) }, at)[0];
      if (moved < 1e-9) throw new Error('That distance is too short for the curve to follow at all.');
      const v = scale(sub(to, curvePoint(c, at)), 1 / moved);
      ui.replace([hit.object], [{ ...hit.object, curve: { ...c, points: c.points.map((p, i) => add(p, scale(v, share[i] as number))) } }]);
    },
  ),
  cmd('SoftEditSrf', 'Transform', 'Deform', 'Pulls a point of a surface to another place: the surface follows out to a distance round the point, less and less the further away.', async (ui) => {
    const hit = await ui.pickOn('Point on a surface to pull', ['surface']);
    if (!hit) return;
    const whole = srf(hit.object);
    const b = boundsOf([hit.object]);
    const span = b ? dist(b.min, b.max) : 10;
    const reach = await ui.number('Distance round the point that follows', Number((span / 4).toPrecision(3)) || 1, { min: 1e-9 });
    const to = await needPoint(ui, 'Where to pull it to', { from: hit.point, preview: (p) => [lineLook(hit.point, p)] });
    const s = refineSurfaceEvenly(whole, Math.max(12, Math.min(48, Math.ceil((span / reach) * 4))));
    const [u, v] = surfaceClosest(s, hit.point);
    const centre = surfacePoint(s, u, v);
    // Each control point follows by how far the place it governs lies from the point pulled.
    const gu = greville({ degree: s.degreeU, knots: s.knotsU, points: s.points.map(() => [0, 0, 0] as Vec3), weights: s.points.map(() => 1) });
    const gv = greville({ degree: s.degreeV, knots: s.knotsV, points: (s.points[0] ?? []).map(() => [0, 0, 0] as Vec3), weights: (s.points[0] ?? []).map(() => 1) });
    const share = s.points.map((row, i) => row.map((_, j) => fade(dist(surfacePoint(s, gu[i] as number, gv[j] as number), centre) / reach)));
    const moved = surfacePoint({ ...s, points: share.map((row) => row.map((w) => [w, 0, 0] as Vec3)) }, u, v)[0];
    if (moved < 1e-9) throw new Error('That distance is too short for the surface to follow at all.');
    const pull = scale(sub(to, centre), 1 / moved);
    ui.replace([hit.object], [{ ...hit.object, surface: { ...s, points: s.points.map((row, i) => row.map((p, j) => add(p, scale(pull, (share[i] as number[])[j] as number)))) } }]);
  }),
  cmd(
    'SoftTransform',
    'Transform',
    'Deform',
    'Moves, turns or scales the part of objects near a point, less and less the further away, out to a radius: what lies at the point is changed in full, what lies beyond the radius not at all.',
    async (ui) => {
      const objs = await ui.objects('Objects', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud'], { min: 1 });
      const base = await needPoint(ui, 'Point the change is strongest at', { from: null });
      const radius = await ui.number('Radius of influence', 10, { min: 1e-9 });
      const how = await ui.choice('Change', ['Move', 'Rotate', 'Scale'] as const, 'Move');
      const share = (p: Vec3) => fade(dist(p, base) / radius);
      if (how === 'Move') {
        const to = await needPoint(ui, 'Point to move to', { from: base, preview: (p) => [lineLook(base, p)] });
        const v = sub(to, base);
        await morph(ui, objs, (p) => add(p, scale(v, share(p))));
      } else if (how === 'Rotate') {
        const angle = ((await ui.number('Angle, in degrees (about the construction plane’s z through the point)', 30)) * Math.PI) / 180;
        const axis = ui.cplane().z;
        await morph(ui, objs, (p) => {
          const a = angle * share(p);
          const d = sub(p, base);
          // Round the axis by Rodrigues' rule.
          const [co, si] = [Math.cos(a), Math.sin(a)];
          return add(base, add(add(scale(d, co), scale(cross(axis, d), si)), scale(axis, dot(axis, d) * (1 - co))));
        });
      } else {
        const factor = await ui.number('Scale by', 1.5, { min: 1e-9 });
        await morph(ui, objs, (p) => add(base, scale(sub(p, base), 1 + (factor - 1) * share(p))));
      }
    },
  ),
  cmd(
    'Splop',
    'Transform',
    'Deform',
    'Copies objects onto a surface and wraps them to its shape: a base point on the construction plane goes to the point you click on the surface, what lies round it is laid along the surface and what stands above it stands off the surface. Each click places another copy; Enter ends.',
    async (ui) => {
      const objs = await ui.objects('Objects to place', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud'], { min: 1 });
      const base = await needPoint(ui, 'Base point (what goes onto the surface)', { from: null });
      const size = await ui.number('Scale', 1, { min: 1e-9 });
      const cp = { ...ui.cplane(), o: base };
      let placed = 0;
      for (;;) {
        const hit = await ui.pickOn(placed ? 'Next point on a surface (Enter when done)' : 'Point on a surface to place them at', ['surface'], { optional: placed > 0 });
        if (!hit) break;
        const s = srf(hit.object);
        const [u0, v0] = surfaceClosest(s, hit.point);
        const [, su, sv] = surfaceDerivs(s, u0, v0);
        const [lu, lv] = [Math.hypot(su[0], su[1], su[2]) || 1, Math.hypot(sv[0], sv[1], sv[2]) || 1];
        await morph(
          ui,
          objs,
          (p) => {
            const q = toPlane(cp, p);
            // So far along the surface each way as the point lies from the base point, and as far off it as it stood above.
            const [u, v] = [u0 + (q[0] * size) / lu, v0 + (q[1] * size) / lv];
            return add(surfacePoint(s, u, v), scale(surfaceNormal(s, u, v), q[2] * size));
          },
          { copy: true },
        );
        placed++;
      }
      if (placed) ui.message(`${plural(placed, 'copy', 'copies')} wrapped onto the surface.`);
    },
  ),
  cmd(
    'MoveUVN',
    'Transform',
    'Deform',
    'Moves the control points you have picked on surfaces along the surface there: so far along its u, so far along its v, and so far off it along its normal.',
    async (ui) => {
      const picked = ui.grips();
      if (!picked.length) throw new Error('Pick control points of a surface first (PointsOn shows them).');
      const du = await ui.number('Along u', 0);
      const dv = await ui.number('Along v', 0);
      const dn = await ui.number('Along the normal', 1);
      const byObject = new Map<string, number[]>();
      for (const key of picked) {
        const g = parseGrip(key);
        byObject.set(g.id, [...(byObject.get(g.id) ?? []), g.index]);
      }
      const before: ModelObject[] = [];
      const after: ModelObject[] = [];
      for (const [id, indices] of byObject) {
        const o = ui.all().find((x) => x.id === id);
        if (!o?.surface) continue;
        const pts = gripPoints(o) as Vec3[];
        const next = pts.map((p) => [...p] as Vec3);
        for (const i of indices) {
          const p = pts[i] as Vec3;
          const [u, v] = surfaceClosest(o.surface, p);
          const [, su, sv] = surfaceDerivs(o.surface, u, v);
          next[i] = add(add(add(p, scale(unit(su), du)), scale(unit(sv), dv)), scale(surfaceNormal(o.surface, u, v), dn));
        }
        before.push(o);
        after.push(withGripPoints(o, next));
      }
      if (!before.length) throw new Error('The points picked are not control points of a surface.');
      ui.replace(before, after);
      ui.message(`${plural(picked.length, 'control point')} moved ${fmt(du, 4)} along u, ${fmt(dv, 4)} along v and ${fmt(dn, 4)} along the normal.`);
    },
  ),
];
