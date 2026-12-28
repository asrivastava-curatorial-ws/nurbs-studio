/**
 * Curves put where others are, and pipes about curves: an isocurve slid along its surface,
 * one profile lined up to another, a sphere set in the corner three surfaces make, and the
 * round pipe a curve may be drawn and rendered with.
 */
import {
  add,
  applyMatrix,
  cross,
  curvePoint,
  dist,
  dot,
  isoCurveU,
  isoCurveV,
  length,
  type Matrix,
  multiply,
  type NurbsSurface,
  rotation,
  scale,
  scaling,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  translation,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { pipeMesh } from '../../lib/nurbs/mesh-more';
import type { ModelObject } from '../../lib/nurbs/model';
import { curveEndPoint, curvePlane, curveStartPoint, samples, surfaceClosest } from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import type { Command, CommandUI } from '../types';
import { brepObj, cmd, crv, deg, fmt, meshObj, moved, one, SHEETS, yes } from './kit';
import { plural } from './more-kit';

/** Whether a curve is an isocurve of a surface: which way it runs, and at what parameter. */
export function isoOf(s: NurbsSurface, o: ModelObject, tolerance: number): { way: 'u' | 'v'; at: number } | null {
  const c = crv(o);
  const uv = samples(c, 12).map(({ p }) => ({ p, q: surfaceClosest(s, p) }));
  if (uv.some(({ p, q }) => dist(surfacePoint(s, q[0], q[1]), p) > Math.max(tolerance, 1e-6) * 10)) return null;
  const spread = (k: 0 | 1) => Math.max(...uv.map(({ q }) => q[k])) - Math.min(...uv.map(({ q }) => q[k]));
  const [du, dv] = [spread(0) / (surfaceDomainU(s)[1] - surfaceDomainU(s)[0]), spread(1) / (surfaceDomainV(s)[1] - surfaceDomainV(s)[0])];
  const mean = (k: 0 | 1) => uv.reduce((sum, { q }) => sum + q[k], 0) / uv.length;
  // A curve along u keeps its v, and one along v keeps its u.
  if (dv < 1e-4 && du > 0.01) return { way: 'u', at: mean(1) };
  if (du < 1e-4 && dv > 0.01) return { way: 'v', at: mean(0) };
  return null;
}

/** The point of a surface or polysurface nearest a point, with the normal there. */
async function nearOn(o: ModelObject, p: Vec3): Promise<{ point: Vec3; normal: Vec3 }> {
  if (o.surface) {
    const [u, v] = surfaceClosest(o.surface, p);
    return { point: surfacePoint(o.surface, u, v), normal: surfaceNormal(o.surface, u, v) };
  }
  const near = await occt<{ point: Vec3; normal: Vec3 | null }>('nearest', { item: { brep: (o.brep as OcShape).brep }, point: [...p] });
  const away = sub(p, near.point);
  return { point: near.point, normal: near.normal ?? (length(away) > 1e-12 ? unit(away) : [0, 0, 1]) };
}

/** Solves three equations in three unknowns (the rows of `m` times the answer give `b`); null when they do not settle one answer. */
function solve3(m: readonly Vec3[], b: Vec3): Vec3 | null {
  const [r0, r1, r2] = m as [Vec3, Vec3, Vec3];
  const det = dot(r0, cross(r1, r2));
  if (Math.abs(det) < 1e-12) return null;
  const col = (k: number): Vec3 => [r0[k] as number, r1[k] as number, r2[k] as number];
  const with3 = (k: number) => {
    const cols = [col(0), col(1), col(2)];
    cols[k] = b;
    return dot(cols[0] as Vec3, cross(cols[1] as Vec3, cols[2] as Vec3));
  };
  return [with3(0) / det, with3(1) / det, with3(2) / det];
}

async function piped(ui: CommandUI, prompt: string): Promise<ModelObject[]> {
  const objs = (await ui.objects(prompt, ['curve'], { min: 1 })).filter((o) => o.piping);
  if (!objs.length) throw new Error('None of those curves has a pipe about it: ApplyCurvePiping gives them one.');
  return objs;
}

export const PROFILE_COMMANDS: readonly Command[] = [
  cmd(
    'MoveExtractedIsocurve',
    'Curve',
    'Curve from objects',
    'Slides an isocurve along the surface it was taken from (ExtractIsocurve) to another place on it. With History on, the curve knows its surface; otherwise the surface is asked for.',
    async (ui) => {
      const o = await one(ui, 'Isocurve to move', ['curve']);
      const known = ui.doc().history[o.id];
      const parent = known?.op === 'isocurve' ? ui.all().find((x) => x.id === known.inputs[0] && x.surface) : undefined;
      const from = parent ?? (await one(ui, 'Surface it lies on', ['surface']));
      const s = from.surface as NurbsSurface;
      const iso = isoOf(s, o, ui.doc().tolerance);
      if (!iso) throw new Error('That curve is not an isocurve of the surface: it does not run along the surface at one u or one v.');
      const make = (p: Vec3) => {
        const [u, v] = surfaceClosest(s, p);
        return iso.way === 'u' ? { curve: isoCurveU(s, v), at: v } : { curve: isoCurveV(s, u), at: u };
      };
      const p = await ui.point('New place on the surface', { preview: (q) => [{ lines: [samples(make(q).curve, 24).map((x) => x.p)], mesh: null, points: [] }] });
      if (!p) return;
      const made = make(p);
      const next = { ...o, curve: made.curve };
      ui.replace([o], [next]);
      ui.record([next], 'isocurve', [from], { way: iso.way, at: made.at });
      ui.message(`The isocurve now lies at ${iso.way === 'u' ? 'v' : 'u'} = ${fmt(made.at, 4)}.`);
    },
  ),
  cmd(
    'AlignProfiles',
    'Transform',
    'Align',
    'Lines one curve up to another: the second is moved, turned and made larger or smaller (the same every way) so that its ends lie on the ends of the first. Closed curves, which have no ends, are brought middle to middle.',
    async (ui) => {
      const base = await one(ui, 'Curve to line up to', ['curve']);
      const o = (await ui.objects('Curve to change', ['curve'], { min: 1, max: 1, apart: true }))[0];
      if (!o) return;
      if (o.id === base.id) throw new Error('Pick two different curves.');
      const [a0, a1] = [curveStartPoint(crv(base)), curveEndPoint(crv(base))];
      let [b0, b1] = [curveStartPoint(crv(o)), curveEndPoint(crv(o))];
      const [la, lb] = [dist(a0, a1), dist(b0, b1)];
      const small = 1e-9 * Math.max(1, ui.modelSize());
      if (la <= small || lb <= small) {
        // No ends to match: the middles of the boxes round them are brought together.
        const middle = (c: ModelObject): Vec3 => {
          const pts = samples(crv(c), 64).map((x) => x.p);
          return [0, 1, 2].map((k) => (Math.min(...pts.map((p) => p[k] as number)) + Math.max(...pts.map((p) => p[k] as number))) / 2) as Vec3;
        };
        const by = sub(middle(base), middle(o));
        ui.replace([o], [await moved(o, translation(by))]);
        return ui.message(`A closed curve has no ends to line up: the curve was moved ${fmt(length(by), 4)}, middle to middle.`);
      }
      // The second curve may run the other way: its ends are matched the way that turns it least.
      if (dot(sub(a1, a0), sub(b1, b0)) < 0) [b0, b1] = [b1, b0];
      const [da, db] = [unit(sub(a1, a0)), unit(sub(b1, b0))];
      const k = la / lb;
      let axis = cross(db, da);
      const angle = Math.atan2(length(axis), dot(db, da));
      axis = length(axis) > 1e-12 ? unit(axis) : [0, 0, 1];
      let m: Matrix = multiply(translation(sub(a0, b0)), multiply(rotation(b0, axis, angle), scaling(b0, k)));
      // Flat curves are laid in the same plane too, by a turn about the line between the ends.
      const [pa, pb] = [curvePlane(crv(base)), curvePlane(crv(o))];
      if (pa && pb) {
        const lean = (n: Vec3): Vec3 => sub(n, scale(da, dot(n, da)));
        const nb = lean(sub(applyMatrix(m, add(b0, pb.z)), applyMatrix(m, b0)));
        const na = lean(pa.z);
        if (length(na) > 1e-9 && length(nb) > 1e-9) {
          const [ua, ub] = [unit(na), unit(nb)];
          let roll = Math.atan2(dot(cross(ub, ua), da), dot(ub, ua));
          // A plane's two sides are the same plane: the curve is not turned over for it.
          if (roll > Math.PI / 2) roll -= Math.PI;
          if (roll < -Math.PI / 2) roll += Math.PI;
          m = multiply(rotation(a0, da, roll), m);
        }
      }
      ui.replace([o], [await moved(o, m)]);
      ui.message(`The curve was turned ${fmt(deg(angle), 3)}° and made ${fmt(k, 4)} times its size; its ends lie on the ends of the other.`);
    },
  ),
  cmd(
    'SphereTangentToThreeSurfaces',
    'Solid',
    'Sphere',
    'A sphere of a given radius that touches three surfaces: it sits in the corner they make, on the side of each that the other two are clicked on.',
    async (ui) => {
      const radius = await ui.number('Radius', 1, { min: 1e-9 });
      const picks = [];
      for (const which of ['First', 'Second', 'Third']) {
        const hit = await ui.pickOn(`${which} surface`, SHEETS);
        if (!hit) return;
        picks.push(hit);
      }
      if (new Set(picks.map((h) => h.object.id)).size < 3) throw new Error('Pick three different surfaces.');
      // The corner the sphere sits in is the one the three clicks look into: it starts at their middle.
      let c = scale(add(add((picks[0] as (typeof picks)[number]).point, (picks[1] as (typeof picks)[number]).point), (picks[2] as (typeof picks)[number]).point), 1 / 3);
      const sides: number[] = [];
      for (const h of picks) {
        const n = await nearOn(h.object, c);
        const s = dot(sub(c, n.point), n.normal);
        sides.push(Math.abs(s) > 1e-9 ? Math.sign(s) : 1);
      }
      let off = Number.POSITIVE_INFINITY;
      for (let round = 0; round < 60; round++) {
        const rows: Vec3[] = [];
        const miss: number[] = [];
        for (let i = 0; i < 3; i++) {
          const near = await nearOn((picks[i] as (typeof picks)[number]).object, c);
          const n = scale(near.normal, sides[i] as number);
          rows.push(n);
          miss.push(dot(sub(c, near.point), n) - radius);
        }
        off = Math.max(...miss.map(Math.abs));
        if (off <= 1e-10 * Math.max(1, radius)) break;
        const step = solve3(rows, miss as unknown as Vec3);
        if (!step) throw new Error('Those three surfaces do not make a corner for a sphere to sit in: two of them face the same way there.');
        // No further in one step than the model is large: a far guess is walked back, not jumped from.
        const far = length(step);
        c = sub(c, far > ui.modelSize() + radius ? scale(step, (ui.modelSize() + radius) / far) : step);
      }
      if (off > Math.max(ui.doc().tolerance, 1e-6)) throw new Error(`No sphere of radius ${fmt(radius, 4)} touches all three surfaces near there: it would have to leave one of them.`);
      for (const h of picks) {
        const near = await nearOn(h.object, c);
        if (Math.abs(dist(near.point, c) - radius) > Math.max(ui.doc().tolerance, 1e-6) * 10)
          throw new Error(`No sphere of radius ${fmt(radius, 4)} touches all three surfaces near there: one of them ends before the sphere reaches it.`);
      }
      const made = brepObj(ui, await ui.busy('Making the sphere…', occt<OcShape>('sphere', { center: c, radius })), 'Tangent sphere');
      ui.add([made]);
      ui.message(`A sphere of radius ${fmt(radius, 4)} at ${c.map((x) => fmt(x, 4)).join(',')}, touching the three surfaces.`);
    },
  ),

  /* --------------------------------------------------------- curve piping -- */
  cmd(
    'ApplyCurvePiping',
    'Render',
    'Curve piping',
    'Gives curves a round pipe that is drawn in the shaded and rendered views and in renders. The curves stay curves: the pipe follows them when they are edited. ExtractPipedCurve makes a mesh of it.',
    async (ui) => {
      const objs = await ui.objects('Curves', ['curve'], { min: 1 });
      const radius = await ui.number('Radius of the pipe', objs[0]?.piping?.radius ?? 1, { min: 1e-9 });
      const segments = Math.round(await ui.number('Sides round the pipe', objs[0]?.piping?.segments ?? 16, { min: 3, max: 128 }));
      const capped = await yes(ui, 'Close the ends of open pipes', objs[0]?.piping?.capped ?? true);
      ui.replace(
        objs,
        objs.map((o) => ({ ...o, piping: { radius, segments, capped } })),
      );
      ui.message(`${plural(objs.length, 'curve')} piped: radius ${fmt(radius, 4)}, ${segments} sides.`);
    },
  ),
  cmd('RemoveCurvePiping', 'Render', 'Curve piping', 'Takes the pipes off curves that have them.', async (ui) => {
    const objs = await piped(ui, 'Piped curves');
    ui.replace(
      objs,
      objs.map(({ piping: _, ...rest }) => rest),
    );
    ui.message(`The pipe was taken off ${plural(objs.length, 'curve')}.`);
  }),
  cmd('ExtractPipedCurve', 'Mesh', 'From object', 'Makes meshes of the pipes drawn about curves (ApplyCurvePiping). The curves keep their pipes.', async (ui) => {
    const objs = await piped(ui, 'Piped curves');
    const made = objs.map((o) => {
      const p = o.piping as NonNullable<ModelObject['piping']>;
      return { ...meshObj(ui, pipeMesh(crv(o), p.radius, p.segments, p.capped), o.name ? `${o.name} pipe` : 'Pipe'), layer: o.layer };
    });
    ui.add(made);
    ui.message(`${plural(made.length, 'mesh', 'meshes')} made of the pipes.`);
  }),
];

/** The middle of a curve, for tests and messages. */
export const middleOf = (o: ModelObject): Vec3 => {
  const c = crv(o);
  const [a, b] = [c.knots[0] as number, c.knots[c.knots.length - 1] as number];
  return curvePoint(c, (a + b) / 2);
};
