/**
 * Surface commands: flat surfaces, lofts, sweeps, revolves, extrusions, networks, patches and
 * drapes; offsets, blends, fillets and extensions; and editing untrimmed surfaces (match, merge,
 * knots, degree, isocurves, untrim, unroll).  Those Rhino keeps History for record it here too.
 */
import {
  add,
  applyMatrix,
  cross,
  curvature,
  curveDomain,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  dot,
  edgeSurface,
  elevateDegree,
  extrude,
  insertKnot,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  type NurbsCurve,
  type NurbsSurface,
  planeSurface,
  rebuildCurve,
  rebuildSurface,
  reverseCurve,
  revolve,
  scale,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  transformSurface,
  translation,
  uniformKnots,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { refit } from '../../lib/nurbs/extra';
import { flipMesh, rayMesh } from '../../lib/nurbs/mesh';
import type { ModelObject } from '../../lib/nurbs/model';
import { make } from '../../lib/nurbs/model';
import {
  blendSurface,
  curveCurveClosest,
  curveEndPoint,
  curveOnSurface,
  curvePlane,
  curveStartPoint,
  elevateSurface,
  extendSurface,
  extrudeAlong,
  extrudeToPoint,
  flipSurface,
  fromPlane,
  gridSurface,
  heightfield,
  isClosedCurve,
  isoCurves,
  loftExact,
  movePlane,
  nearestEdge,
  networkSurface,
  offsetCurve,
  offsetSurface,
  type Plane,
  planeToPlane,
  pullCurve,
  refineSurface,
  samples,
  splitAtCreases,
  surfaceBorder,
  surfaceClosest,
  toPlane,
  unitDomain,
  unroll,
  WORLD_XY,
} from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { refitted } from '../../lib/nurbs/refit';
import type { BrepParts } from '../../lib/nurbs/rhino-brep';
import { blendSurfaceWith, matchSurfaceTo } from '../../lib/nurbs/shaping';
import { devLoft, type Edge, fitSurface, mergeSurfaces, tweenSurfaces, unitSurface } from '../../lib/nurbs/srftools';
import { sweepAlong, sweepBetween } from '../../lib/nurbs/sweeps';
import { unrollParts } from '../../lib/nurbs/unrolling';
import { angleTolerance } from '../types';
import {
  brepObj,
  type Command,
  type CommandUI,
  cmd,
  crv,
  curveObj,
  deg,
  each,
  endNear,
  fmt,
  fmtPoint,
  lineLook,
  moved,
  needPoint,
  numberWith,
  one,
  paramNear,
  ptObj,
  rad,
  ref,
  SHEETS,
  srf,
  surfObj,
  trianglesOf,
  yes,
} from './kit';
import { askRect, rectCorners } from './shapes';

/** +1 when a closed curve runs anticlockwise about a normal, −1 clockwise. */
function turning(c: NurbsCurve, normal: Vec3): number {
  const pts = curvePolyline(c, 8);
  let a: Vec3 = [0, 0, 0];
  for (let i = 0; i + 1 < pts.length; i++) a = add(a, cross(pts[i] as Vec3, pts[i + 1] as Vec3));
  return dot(a, normal) >= 0 ? 1 : -1;
}
async function edgeOn(ui: CommandUI, prompt: string): Promise<{ object: ModelObject; surface: NurbsSurface; edge: Edge; point: Vec3 }> {
  const hit = await ui.pickOn(prompt, ['surface']);
  if (!hit) throw new Error('A surface is needed.');
  const s = srf(hit.object);
  return { object: hit.object, surface: s, edge: nearestEdge(s, hit.point), point: hit.point };
}
/** The border of a surface or a one-face polysurface, as closed curves. */
async function borderOf(o: ModelObject): Promise<NurbsCurve[]> {
  if (o.surface) return joinCurves(surfaceBorder(o.surface), 1e-6);
  return occt<NurbsCurve[]>('borders', { brep: o.brep?.brep });
}
/** Curves lined up to run the same way, each compared with the one before. */
function aligned(curves: readonly NurbsCurve[]): NurbsCurve[] {
  const out: NurbsCurve[] = [];
  for (const c of curves) {
    const before = out[out.length - 1];
    const flip =
      before &&
      !isClosedCurve(c) &&
      dist(curveStartPoint(before), curveEndPoint(c)) + dist(curveEndPoint(before), curveStartPoint(c)) <
        dist(curveStartPoint(before), curveStartPoint(c)) + dist(curveEndPoint(before), curveEndPoint(c));
    out.push(flip ? reverseCurve(c) : c);
  }
  return out;
}
const tapered = (c: NurbsCurve, h: number, draft: number, z: Vec3, ui: CommandUI): NurbsCurve => {
  const pl = curvePlane(c) ?? movePlane(ui.cplane(), curveStartPoint(c));
  // Offsetting goes to the right of the curve, which is outside a loop that runs anticlockwise.
  const d = -Math.abs(h) * Math.tan(rad(draft)) * (isClosedCurve(c, 1e-6) ? turning(c, pl.z) : 1);
  return transformCurve(Math.abs(d) < 1e-12 ? c : offsetCurve(c, d, pl), translation(scale(z, h)));
};

function filletSurfaces(variable: boolean): Command['run'] {
  return async (ui) => {
    const r1 = await ui.number(variable ? 'Radius at the start' : 'Radius', 1, { min: 1e-9 });
    const r2 = variable ? await ui.number('Radius at the end', r1 * 2, { min: 1e-9 }) : r1;
    const a = await ui.pickOn('First surface, clicked on the side to keep', SHEETS);
    const b = await ui.pickOn('Second surface, clicked on the side to keep', SHEETS);
    if (!a || !b) return;
    const out = await ui.busy('Filleting…', occt<OcShape[]>('filletSurfaces', { a: ref(a.object), b: ref(b.object), pickA: a.point, pickB: b.point, r1, r2 }));
    ui.replace(
      [a.object, b.object],
      out.map((s) => brepObj(ui, s)),
    );
  };
}

export const SURFACES: readonly Command[] = [
  cmd(
    'Plane',
    'Surface',
    'Plane',
    'A flat rectangular surface on the construction plane by two corners; from its middle (Center), through three points (3Point), standing upright on an edge (Vertical), or square to a curve (AroundCurve).',
    async (ui) => ui.add([surfObj(ui, planeSurface(...rectCorners(await askRect(ui, 'plane'))))]),
  ),
  cmd('PlanarSrf', 'Surface', 'Plane', 'Fills flat closed curves with flat surfaces; curves inside others become holes.', async (ui) => {
    const objs = await ui.objects('Flat closed curves', ['curve'], { min: 1 });
    const out = await ui.busy('Filling the curves…', occt<OcShape[]>('planarCurves', { curves: objs.map(crv) }));
    if (!out.length) throw new Error('Those curves do not close a flat region.');
    const made = out.map((b) => brepObj(ui, b));
    ui.add(made);
    if (made.length === 1) ui.record(made, 'planar', objs);
  }),
  cmd('EdgeSrf', 'Surface', 'Edges', 'A surface from two, three or four edge curves.', async (ui) => {
    const objs = await ui.objects('Two to four edge curves', ['curve'], { min: 2, max: 4 });
    const made = surfObj(ui, edgeSurface(objs.map(crv)));
    ui.add([made]);
    ui.record([made], 'edgeSrf', objs);
  }),
  cmd(
    'Loft',
    'Surface',
    'Loft',
    'A surface through curves, in the order picked: Normal, Tight (closer to the curves between them), Loose (the curves become its control points) or Straight sections. Rebuild first gives every curve so many control points, and Refit as few as keep it within a tolerance; StartPoint and EndPoint bring it to a point. Closed goes on from the last to the first with no kink.',
    async (ui) => {
      const objs = await ui.objects('Curves to loft through, in order', ['curve'], { min: 1 });
      let rebuild = 0;
      let refit1 = 0;
      let tips: [Vec3 | null, Vec3 | null] = [null, null];
      let style: 'Normal' | 'Loose' | 'Straight' | 'Tight' = 'Normal';
      for (;;) {
        const now = `${rebuild ? ` Rebuild=${rebuild}` : ''}${refit1 ? ` Refit=${fmt(refit1)}` : ''}${tips[0] ? ' from a point' : ''}${tips[1] ? ' to a point' : ''}`;
        const word = await ui.choice(`Style${now}`, ['Normal', 'Loose', 'Straight', 'Tight', 'Rebuild', 'Refit', 'StartPoint', 'EndPoint'] as const, 'Normal');
        if (word === 'Rebuild') {
          rebuild = Math.round(await ui.number('Control points of each curve', 10, { min: 2, max: 1000 }));
          refit1 = 0;
        } else if (word === 'Refit') {
          refit1 = await ui.number('Tolerance', Math.max(0.01, ui.doc().tolerance * 10), { min: 1e-9 });
          rebuild = 0;
        } else if (word === 'StartPoint') tips = [await needPoint(ui, 'Point it starts from', { from: null }), tips[1]];
        else if (word === 'EndPoint') tips = [tips[0], await needPoint(ui, 'Point it ends at', { from: null })];
        else {
          style = word;
          break;
        }
      }
      if (objs.length + tips.filter(Boolean).length < 2) throw new Error('Two curves at least, or one and a point.');
      const closed = objs.length > 2 && !tips[0] && !tips[1] && (await yes(ui, 'Closed loft?'));
      let curves = objs.length > 1 ? aligned(objs.map(crv)) : objs.map(crv);
      if (rebuild) curves = curves.map((c) => rebuildCurve(c, rebuild, Math.min(3, rebuild - 1)));
      if (refit1) curves = curves.map((c) => refitted(c, 3, refit1, rad(angleTolerance(ui.doc()))));
      const tip = (p: Vec3 | null): NurbsCurve[] => {
        const like = curves[0] as NurbsCurve;
        return p ? [{ ...like, points: like.points.map(() => p) }] : [];
      };
      const all = [...tip(tips[0]), ...curves, ...tip(tips[1])];
      const made = surfObj(ui, loftExact(all, style, closed));
      ui.add([made]);
      // History remakes from the curves as they are, so it is kept only when they were taken as they are.
      if (all.length === objs.length && all.every((c, i) => c === objs[i]?.curve)) ui.record([made], 'loft', objs, { style, closed });
    },
  ),
  cmd(
    'Revolve',
    'Surface',
    'Revolve',
    'Curves turned about an axis given by two points. A closed flat curve (a half section that reaches the axis, say) becomes a solid; Solid=No keeps it a surface.',
    async (ui) => {
      const objs = await ui.objects('Curves to revolve', ['curve'], { min: 1 });
      const a = await needPoint(ui, 'Start of axis', { from: null });
      const b = await needPoint(ui, 'End of axis', { from: a, preview: (p) => [lineLook(a, p)] });
      const flags = { Solid: true };
      const angle = rad(await numberWith(ui, 'Angle (degrees)', 360, flags, { min: -360, max: 360 }));
      for (const o of objs) {
        const c = crv(o);
        if (flags.Solid && isClosedCurve(c, 1e-6) && curvePlane(c)) {
          const out = await ui.busy('Revolving…', occt<OcShape[]>('revolveShape', { curves: [c], origin: a, axis: sub(b, a), angle, solid: true }));
          ui.add(out.map((s) => brepObj(ui, s, o.name)));
          continue;
        }
        const made = surfObj(ui, revolve(c, a, sub(b, a), angle));
        ui.add([made]);
        ui.record([made], 'revolve', [o], { origin: a, axis: sub(b, a), angle });
      }
    },
  ),
  cmd('RailRevolve', 'Surface', 'Revolve', 'A profile curve turned about an axis while it follows a rail curve round it, so the shape need not be round.', async (ui) => {
    const profile = crv(await one(ui, 'Profile curve', ['curve']));
    const rail = crv(await one(ui, 'Rail curve (round the axis)', ['curve']));
    const a = await needPoint(ui, 'Start of axis', { from: null });
    const b = await needPoint(ui, 'End of axis', { from: a, preview: (p) => [lineLook(a, p)] });
    const axis = unit(sub(b, a));
    const radial = (p: Vec3) => sub(sub(p, a), scale(axis, dot(sub(p, a), axis)));
    // The point of the profile nearest the rail is the one that rides on it.
    const near = curveCurveClosest(profile, rail);
    const r0 = length(radial(near.pa)) || 1;
    const x0 = unit(radial(near.pa));
    const y0 = cross(axis, x0);
    const prof = samples(profile, 8).map((s) => s.p);
    const grid = samples(rail, 8).map(({ p: rp }) => {
      const rv = radial(rp);
      const k = length(rv) / r0;
      const dir = unit(rv);
      const side = cross(axis, dir);
      return prof.map((p) => add(a, add(scale(axis, dot(sub(p, a), axis)), add(scale(dir, dot(radial(p), x0) * k), scale(side, dot(radial(p), y0) * k)))));
    });
    ui.add([surfObj(ui, gridSurface(grid, 3, 3))]);
  }),
  cmd(
    'ExtrudeCrv',
    'Surface',
    'Extrude',
    'Curves pulled straight out of the construction plane by a distance, or along a Direction given by two points. BothSides pulls both ways; Solid caps flat closed curves into solids; DeleteInput takes the curves away.',
    async (ui) => {
      const objs = await ui.objects('Curves to extrude', ['curve'], { min: 1 });
      const flags = { BothSides: false, Solid: true, DeleteInput: false };
      const { v: way, h } = await pulled(ui, flags);
      const v = scale(way, flags.BothSides ? 2 * h : h);
      const start = (c: NurbsCurve) => (flags.BothSides ? transformCurve(c, translation(scale(way, -h))) : c);
      const solids = flags.Solid ? objs.filter((o) => isClosedCurve(crv(o), 1e-6) && curvePlane(crv(o))) : [];
      if (solids.length) {
        const out = await ui.busy('Extruding…', occt<OcShape[]>('extrudeShape', { curves: solids.map((o) => start(crv(o))), vector: v, solid: true }));
        ui.add(out.map((b) => brepObj(ui, b)));
      }
      for (const o of objs.filter((x) => !solids.includes(x))) {
        const made = surfObj(ui, extrude(start(crv(o)), v));
        ui.add([made]);
        if (!flags.BothSides && !flags.DeleteInput) ui.record([made], 'extrude', [o], { direction: v });
      }
      if (flags.DeleteInput) ui.remove(objs);
    },
    ['Extrude'],
  ),
  cmd('ExtrudeCrvAlongCrv', 'Surface', 'Extrude', 'Curves carried along a path curve without turning.', async (ui) => {
    const objs = await ui.objects('Curves to extrude', ['curve'], { min: 1 });
    const path = await one(ui, 'Path curve', ['curve']);
    for (const o of objs) {
      const made = surfObj(ui, extrudeAlong(crv(o), crv(path)));
      ui.add([made]);
      ui.record([made], 'extrudeAlong', [o, path]);
    }
  }),
  cmd('ExtrudeCrvToPoint', 'Surface', 'Extrude', 'Curves drawn in to a point, like a cone.', async (ui) => {
    const objs = await ui.objects('Curves to extrude', ['curve'], { min: 1 });
    const apex = await needPoint(ui, 'Point to extrude to', { from: null });
    for (const o of objs) {
      const made = surfObj(ui, extrudeToPoint(crv(o), apex));
      ui.add([made]);
      ui.record([made], 'extrudeToPoint', [o], { apex });
    }
  }),
  cmd(
    'ExtrudeCrvTapered',
    'Surface',
    'Extrude',
    'Curves pulled out of the construction plane with a draft angle, narrowing (or with a minus angle, widening) as they go. Closed curves become solids.',
    async (ui) => {
      const objs = await ui.objects('Curves to extrude', ['curve'], { min: 1 });
      const h = await ui.number('Extrusion distance', 5);
      const draft = await ui.number('Draft angle (degrees)', 5, { min: -89, max: 89 });
      const z = ui.cplane().z;
      for (const o of objs) {
        const c = crv(o);
        const top = tapered(c, h, draft, z, ui);
        if (isClosedCurve(c, 1e-6)) ui.add([brepObj(ui, await ui.busy('Extruding…', occt<OcShape>('loftShape', { curves: [c, top], solid: true, ruled: true })))]);
        else ui.add([surfObj(ui, loftExact([c, top], 'Straight', false))]);
      }
    },
  ),
  cmd(
    'ExtrudeSrf',
    'Solid',
    'Extrude',
    'Surfaces pulled out by a distance into solids, along the construction plane’s z or a Direction given by two points. BothSides pulls both ways; with Solid=No the sides alone are made; DeleteInput takes the surfaces away.',
    async (ui) => {
      const objs = await ui.objects('Surfaces to extrude', SHEETS, { min: 1 });
      const flags = { BothSides: false, Solid: true, DeleteInput: false };
      const { v: way, h } = await pulled(ui, flags);
      const items = await Promise.all(
        objs.map(async (o) => (flags.BothSides ? { brep: (await occt<OcShape>('transform', { brep: (await sheetOf(o)).brep, matrix: [...translation(scale(way, -h))] })).brep } : ref(o))),
      );
      const vector = scale(way, flags.BothSides ? 2 * h : h);
      if (flags.Solid) {
        const out = await ui.busy('Extruding…', occt<OcShape[]>('extrudeShape', { items, vector, solid: true }));
        ui.add(out.map((b) => brepObj(ui, b)));
      } else {
        const rims = (
          await ui.busy(
            'Extruding…',
            Promise.all(items.map(async (item) => ('brep' in item && item.brep ? occt<NurbsCurve[]>('borders', { brep: item.brep }) : surfaceBorder((item as { surface: NurbsSurface }).surface)))),
          )
        ).flat();
        const sides = joinCurves(rims, ui.doc().tolerance).flatMap((c) => surfObj(ui, extrude(c, vector)));
        if (!sides.length) throw new Error('A closed shape has no edges to pull out.');
        ui.add(sides);
      }
      if (flags.DeleteInput) ui.remove(objs);
    },
  ),
  cmd('ExtrudeSrfAlongCrv', 'Solid', 'Extrude', 'Flat surfaces carried along a path curve into solids.', async (ui) => {
    const objs = await ui.objects('Surfaces to extrude', SHEETS, { min: 1 });
    const rail = crv(await one(ui, 'Path curve', ['curve']));
    for (const o of objs) ui.add([brepObj(ui, await ui.busy('Extruding…', occt<OcShape>('sweep', { rail, profiles: await borderOf(o), solid: true, frenet: false })))]);
  }),
  cmd('ExtrudeSrfToPoint', 'Solid', 'Extrude', 'Surfaces drawn in to a point into solids, like a pyramid.', async (ui) => {
    const objs = await ui.objects('Surfaces to extrude', SHEETS, { min: 1 });
    const apex = await needPoint(ui, 'Point to extrude to', { from: null });
    for (const o of objs) ui.add([brepObj(ui, await ui.busy('Extruding…', occt<OcShape>('loftShape', { curves: (await borderOf(o)).slice(0, 1), solid: true, ruled: true, endPoint: apex })))]);
  }),
  cmd('ExtrudeSrfTapered', 'Solid', 'Extrude', 'Flat surfaces pulled out with a draft angle into solids.', async (ui) => {
    const objs = await ui.objects('Surfaces to extrude', SHEETS, { min: 1 });
    const h = await ui.number('Extrusion distance', 5);
    const draft = await ui.number('Draft angle (degrees)', 5, { min: -89, max: 89 });
    for (const o of objs) {
      const base = (await borderOf(o))[0];
      if (!base) throw new Error('The surface has no border to extrude.');
      const normal = curvePlane(base)?.z ?? ui.cplane().z;
      const z = dot(normal, ui.cplane().z) < 0 ? scale(normal, -1) : normal;
      ui.add([brepObj(ui, await ui.busy('Extruding…', occt<OcShape>('loftShape', { curves: [base, tapered(base, h, draft, z, ui)], solid: true, ruled: true })))]);
    }
  }),
  cmd(
    'Sweep1',
    'Surface',
    'Sweep',
    'Cross-section curves carried along one rail, turning with it. Each counts where it stands on the rail, and the surface goes smoothly from one to the next; round a closed rail it closes. RoadlikeTop keeps the sections level however the rail climbs and bends; RoadlikeFront and RoadlikeRight do so as seen from the front and the right.',
    async (ui) => {
      const rail = await one(ui, 'Rail', ['curve']);
      let style: 'Freeform' | 'RoadlikeTop' | 'RoadlikeFront' | 'RoadlikeRight' = 'Freeform';
      const sections = await ui.objects('Cross-section curves', ['curve'], {
        min: 1,
        words: ['Freeform', 'RoadlikeTop', 'RoadlikeFront', 'RoadlikeRight'],
        said: (w) => {
          style = w as typeof style;
        },
        state: () => `Style=${style}`,
      });
      const told = style as 'Freeform' | 'RoadlikeTop' | 'RoadlikeFront' | 'RoadlikeRight';
      const up = told === 'RoadlikeTop' ? ui.cplane().z : told === 'RoadlikeFront' ? ([0, -1, 0] as Vec3) : told === 'RoadlikeRight' ? ([1, 0, 0] as Vec3) : undefined;
      const made = surfObj(ui, sweepAlong(crv(rail), sections.map(crv), undefined, up));
      ui.add([made]);
      if (!up) ui.record([made], 'sweep1', [rail, ...sections]);
    },
  ),
  cmd('Sweep2', 'Surface', 'Sweep', 'Cross-section curves carried along two rails, stretched to span them. Their height is stretched with them, or kept as it was drawn (Height=Kept).', async (ui) => {
    const rails = await ui.objects('The two rails', ['curve'], { min: 2, max: 2 });
    const sections = await ui.objects('Cross-section curves (from one rail to the other)', ['curve'], { min: 1 });
    const height = (await ui.choice('Height', ['Stretched', 'Kept'] as const, 'Stretched')) === 'Kept';
    const made = surfObj(ui, sweepBetween(crv(rails[0]), crv(rails[1]), sections.map(crv), height));
    ui.add([made]);
    ui.record([made], 'sweep2', [...rails, ...sections], { height });
  }),
  cmd('NetworkSrf', 'Surface', 'Network', 'A surface through a net of curves: every curve one way crosses every curve the other way.', async (ui) => {
    const objs = await ui.objects('Curves of the network, both ways', ['curve'], { min: 4 });
    const cs = objs.map(crv);
    const tol = Math.max(ui.doc().tolerance * 10, 1e-3);
    const meets = (i: number, j: number) => curveCurveClosest(cs[i] as NurbsCurve, cs[j] as NurbsCurve).distance <= tol;
    const first = [0];
    const second: number[] = [];
    for (let i = 1; i < cs.length; i++) (meets(0, i) ? second : first).push(i);
    if (second.length < 2 || first.length < 2) throw new Error('A network needs two curves at least each way, each crossing all those of the other way.');
    const along = (list: readonly number[], guide: number) =>
      [...list].sort((p, q) => curveCurveClosest(cs[guide] as NurbsCurve, cs[p] as NurbsCurve).ua - curveCurveClosest(cs[guide] as NurbsCurve, cs[q] as NurbsCurve).ua);
    const A = along(first, second[0] as number);
    const B = along(second, A[0] as number);
    const made = surfObj(
      ui,
      networkSurface(
        A.map((i) => cs[i] as NurbsCurve),
        B.map((i) => cs[i] as NurbsCurve),
        tol,
      ),
    );
    ui.add([made]);
    ui.record(
      [made],
      'network',
      [...A, ...B].map((i) => objs[i] as ModelObject),
      { first: A.length, tolerance: tol },
    );
  }),
  cmd(
    'Patch',
    'Surface',
    'Network',
    'A surface fitted through curves, points, clouds and the points of meshes: a closed run of curves becomes its edge, the rest pull it into shape. Trim=No leaves the surface whole instead of cutting it off at that edge, and StartingSurface takes a surface of about the right shape to set out from.',
    async (ui) => {
      const objs = await ui.objects('Curves and points to fit a surface through', ['curve', 'point', 'cloud', 'mesh'], { min: 1 });
      const flags = { Trim: true, StartingSurface: false };
      const spans = Math.round(await numberWith(ui, 'Spans each way', 10, flags, { min: 1, max: 50 }));
      const start = flags.StartingSurface ? srf(await one(ui, 'Surface to set out from', ['surface'])) : null;
      const made = await ui.busy('Fitting the patch…', patched(objs, { spans, trim: flags.Trim, ...(start ? { start } : {}) }));
      const o = made.brep ? brepObj(ui, made.brep) : surfObj(ui, made.surface as NurbsSurface);
      ui.add([o]);
      if (made.brep && !start && objs.every((x) => x.curve || x.point)) ui.record([o], 'patch', objs, { spans });
    },
  ),
  cmd('Drape', 'Surface', 'Network', 'A surface dropped like a cloth over everything inside a rectangle on the construction plane.', async (ui) => {
    const a = await needPoint(ui, 'First corner of the drape', { from: null });
    const b = await needPoint(ui, 'Opposite corner', { from: a, preview: (p) => [lineLook(a, p)] });
    const n = Math.round(await ui.number('Points each way', 24, { min: 4, max: 200 }));
    const pl = ui.cplane();
    const [p, q] = [toPlane(pl, a), toPlane(pl, b)];
    const targets = ui
      .all()
      .filter((o) => !o.hidden && (o.mesh || o.brep || o.surface || o.subd))
      .map(trianglesOf);
    const high = ui.modelSize() * 4 + 10;
    const down = scale(pl.z, -1);
    const grid = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => {
        const [x, y] = [p[0] + ((q[0] - p[0]) * i) / (n - 1), p[1] + ((q[1] - p[1]) * j) / (n - 1)];
        const from = fromPlane(pl, [x, y, high]);
        let top = 0;
        for (const m of targets) {
          const hit = rayMesh(m, from, down);
          if (hit) top = Math.max(top, high - hit.distance);
        }
        return fromPlane(pl, [x, y, top]);
      }),
    );
    ui.add([surfObj(ui, gridSurface(grid, 3, 3))]);
  }),
  cmd('Heightfield', 'Surface', 'Network', 'A surface whose height follows the brightness of a picture.', async (ui) => {
    const file = await ui.pickFile('image/*');
    if (!file) return;
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') throw new Error('Pictures can only be read in the window.');
    const n = Math.round(await ui.number('Points each way', 64, { min: 4, max: 400 }));
    const height = await ui.number('Height of the brightest parts', 5);
    const a = await needPoint(ui, 'First corner', { from: null });
    const b = await needPoint(ui, 'Opposite corner', { from: a, preview: (p) => [lineLook(a, p)] });
    const bitmap = await createImageBitmap(file);
    const canvas = new OffscreenCanvas(n, n);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('The picture could not be read.');
    g.drawImage(bitmap, 0, 0, n, n);
    const px = g.getImageData(0, 0, n, n).data;
    const heights = Array.from({ length: n }, (_, i) =>
      Array.from(
        { length: n },
        (_, j) =>
          ((0.2126 * (px[((n - 1 - j) * n + i) * 4] as number) + 0.7152 * (px[((n - 1 - j) * n + i) * 4 + 1] as number) + 0.0722 * (px[((n - 1 - j) * n + i) * 4 + 2] as number)) / 255) * height,
      ),
    );
    const [p, q] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
    const pl = movePlane(ui.cplane(), fromPlane(ui.cplane(), [Math.min(p[0], q[0]), Math.min(p[1], q[1]), p[2]]));
    ui.add([surfObj(ui, heightfield(heights, pl, Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])))]);
  }),
  ...(['SrfPtGrid', 'SrfControlPtGrid'] as const).map((name) =>
    cmd(
      name,
      'Surface',
      'Points',
      name === 'SrfPtGrid'
        ? 'A surface through a grid of points: the number of rows and of points in each, then the points row by row.'
        : 'A surface with a grid of points as its control points, given row by row.',
      async (ui) => {
        const rows = Math.round(await ui.number('Rows', 3, { min: 2, max: 200 }));
        const cols = Math.round(await ui.number('Points in each row', 3, { min: 2, max: 200 }));
        const grid: Vec3[][] = [];
        for (let r = 0; r < rows; r++) {
          const row: Vec3[] = [];
          for (let k = 0; k < cols; k++) row.push(await needPoint(ui, `Point ${k + 1} of row ${r + 1}`, { from: row[k - 1] ?? null }));
          grid.push(row);
        }
        const [du, dv] = [Math.min(3, rows - 1), Math.min(3, cols - 1)];
        ui.add([
          surfObj(
            ui,
            name === 'SrfPtGrid'
              ? gridSurface(grid, du, dv)
              : { degreeU: du, degreeV: dv, knotsU: uniformKnots(rows, du), knotsV: uniformKnots(cols, dv), points: grid, weights: grid.map((r) => r.map(() => 1)) },
          ),
        ]);
      },
    ),
  ),
  cmd(
    'DevLoft',
    'Surface',
    'Loft',
    'A strip between two curves that can be unrolled flat, as nearly as the curves allow: its straight rulings are placed where the strip does not twist.',
    async (ui) => {
      const [a, b] = await ui.objects('The two edge curves', ['curve'], { min: 2, max: 2 });
      ui.add([surfObj(ui, devLoft(crv(a), crv(b)))]);
    },
  ),
  cmd(
    'OffsetSrf',
    'Surface',
    'Offset',
    'A copy of surfaces and polysurfaces a distance off along their normals; BothSides makes one on either side, Solid fills the gap between into a solid, and DeleteInput takes the original away.',
    async (ui) => {
      const objs = await ui.objects('Surfaces and polysurfaces to offset', SHEETS, { min: 1 });
      const flags = { Solid: false, BothSides: false, DeleteInput: false };
      const d = await numberWith(ui, 'Offset distance (minus for the other side)', 1, flags);
      for (const o of objs) {
        const ways = flags.BothSides ? [d, -d] : [d];
        if (o.surface && !flags.Solid) {
          for (const by of ways) {
            const made = surfObj(ui, offsetSurface(o.surface, by));
            ui.add([made]);
            if (!flags.DeleteInput) ui.record([made], 'offsetSurface', [o], { distance: by });
          }
          continue;
        }
        const out = await ui.busy('Offsetting…', Promise.all(ways.map((by) => occt<OcShape>('offsetShape', { item: ref(o), distance: by, solid: flags.Solid }))));
        // Solid both ways: the two halves are one.
        const whole = flags.Solid && out.length > 1 ? [await occt<OcShape>('boolean', { kind: 'union', a: (out[0] as OcShape).brep, b: [(out[1] as OcShape).brep] })] : out;
        ui.add(whole.map((b) => brepObj(ui, b)));
      }
      if (flags.DeleteInput) ui.remove(objs);
    },
  ),
  cmd('VariableOffsetSrf', 'Surface', 'Offset', 'A copy of a surface offset by a different distance at each corner, changing evenly between them.', async (ui) => {
    const s = srf(await one(ui, 'Surface', ['surface']));
    const d: number[] = [];
    for (const corner of ['where u and v start', 'where u ends', 'where v ends', 'where u and v end']) d.push(await ui.number(`Distance ${corner}`, d[d.length - 1] ?? 1));
    const [u0, u1] = surfaceDomainU(s);
    const [v0, v1] = surfaceDomainV(s);
    const n = 24;
    const grid = Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) => {
        const [a, b] = [i / n, j / n];
        const off = (d[0] as number) * (1 - a) * (1 - b) + (d[1] as number) * a * (1 - b) + (d[2] as number) * (1 - a) * b + (d[3] as number) * a * b;
        const [u, v] = [u0 + (u1 - u0) * a, v0 + (v1 - v0) * b];
        return add(surfacePoint(s, u, v), scale(surfaceNormal(s, u, v), off));
      }),
    );
    ui.add([surfObj(ui, gridSurface(grid, 3, 3))]);
  }),
  cmd(
    'BlendSrf',
    'Surface',
    'Blend',
    'A surface joining an edge of one surface to an edge of another, leaving both smoothly: in their direction (Tangency), with their bend too (Curvature), or only from where they end (Position). EachEdge asks for the two edges one by one, with a bulge for each.',
    async (ui) => {
      const a = await edgeOn(ui, 'First surface, clicked near the edge to blend from');
      const b = await edgeOn(ui, 'Second surface, clicked near the edge to blend to');
      const ORDER = ['Position', 'Tangency', 'Curvature'] as const;
      const word = await ui.numberOr('Bulge', 1, [...ORDER, 'EachEdge'] as const, { min: 0.05, max: 10 });
      const at = (w: (typeof ORDER)[number]) => ORDER.indexOf(w) as 0 | 1 | 2;
      if (typeof word === 'number') {
        const made = surfObj(ui, blendSurface(a.surface, a.edge, b.surface, b.edge, word));
        ui.add([made]);
        return ui.record([made], 'blendSurface', [a.object, b.object], { edgeA: a.edge, edgeB: b.edge, bulge: word });
      }
      let continuity: [0 | 1 | 2, 0 | 1 | 2];
      let bulge: [number, number];
      if (word === 'EachEdge') {
        const [ca, ba] = [await ui.choice('Continuity with the first', ORDER, 'Curvature'), await ui.number('Bulge at the first', 1, { min: 0.05, max: 10 })];
        const [cb, bb] = [await ui.choice('Continuity with the second', ORDER, 'Curvature'), await ui.number('Bulge at the second', 1, { min: 0.05, max: 10 })];
        [continuity, bulge] = [
          [at(ca), at(cb)],
          [ba, bb],
        ];
      } else {
        const k = word === 'Position' ? 1 : await ui.number('Bulge', 1, { min: 0.05, max: 10 });
        [continuity, bulge] = [
          [at(word), at(word)],
          [k, k],
        ];
      }
      ui.add([surfObj(ui, blendSurfaceWith(a.surface, a.edge, b.surface, b.edge, { continuity, bulge }))]);
    },
  ),
  cmd('FilletSrf', 'Surface', 'Fillet', 'A rolling-ball fillet between two surfaces, which are cut back to it.', filletSurfaces(false)),
  cmd('VariableFilletSrf', 'Surface', 'Fillet', 'A fillet between two surfaces whose radius changes from one end to the other.', filletSurfaces(true)),
  cmd('ExtendSrf', 'Surface', 'Edit', 'Lengthens an untrimmed surface from the edge clicked, carrying on smoothly.', async (ui) => {
    const e = await edgeOn(ui, 'Surface, clicked near the edge to extend');
    const by = await ui.number('Length to add', 1, { min: 1e-9 });
    ui.replace([e.object], [{ ...e.object, surface: extendSurface(e.surface, e.edge, by) }]);
  }),
  cmd(
    'MatchSrf',
    'Surface',
    'Edit',
    'Moves an edge of an untrimmed surface onto an edge of another, as closely as its control points allow; with Tangency it leaves in the other’s direction, with Curvature it bends like it too. PreserveOpposite keeps its far edge as it was, by giving it more control points first when it has too few.',
    async (ui) => {
      const a = await edgeOn(ui, 'Surface to change, clicked near the edge');
      const b = await edgeOn(ui, 'Surface to match, clicked near the edge');
      let keep = false;
      let how: 'Position' | 'Tangency' | 'Curvature' | 'PreserveOpposite' = 'PreserveOpposite';
      for (;;) {
        how = await ui.choice(`Continuity (PreserveOpposite=${keep ? 'Yes' : 'No'})`, ['Position', 'Tangency', 'Curvature', 'PreserveOpposite'] as const, 'Tangency');
        if (how !== 'PreserveOpposite') break;
        keep = !keep;
      }
      const order = (['Position', 'Tangency', 'Curvature'] as const).indexOf(how) as 0 | 1 | 2;
      let s = a.surface;
      const across = a.edge.startsWith('u');
      // Curvature moves three rows of control points; each row that is to stay needs one of its own.
      const need = Math.max(order === 2 ? 4 : order + 2, keep ? order + 3 : 0);
      const have = across ? s.points.length : (s.points[0] as Vec3[]).length;
      if (have < need) {
        const degree = Math.max(across ? s.degreeU : s.degreeV, Math.min(5, need - 1));
        s = elevateSurface(s, across ? degree : s.degreeU, across ? s.degreeV : degree);
      }
      ui.replace([a.object], [{ ...a.object, surface: matchSurfaceTo(s, a.edge, b.surface, b.edge, order) }]);
    },
  ),
  cmd('MergeSrf', 'Surface', 'Edit', 'Makes one surface of two untrimmed surfaces that share an edge.', async (ui) => {
    const a = await edgeOn(ui, 'First surface, clicked near the shared edge');
    const b = await edgeOn(ui, 'Second surface, clicked near the shared edge');
    ui.replace([a.object, b.object], [{ ...a.object, surface: mergeSurfaces(a.surface, a.edge, b.surface, b.edge) }]);
  }),
  cmd('TweenSurfaces', 'Surface', 'Blend', 'Surfaces in between two surfaces.', async (ui) => {
    const [a, b] = await ui.objects('Start and end surfaces', ['surface'], { min: 2, max: 2 });
    const n = Math.round(await ui.number('Number of surfaces between', 1, { min: 1, max: 100 }));
    ui.add(tweenSurfaces(srf(a), srf(b), n).map((s) => surfObj(ui, s)));
  }),
  cmd('FitSrf', 'Surface', 'Edit', 'Refits surfaces with as few control points as a tolerance allows.', async (ui) => {
    const objs = await ui.objects('Surfaces to refit', ['surface'], { min: 1 });
    const tol = await ui.number('Tolerance', Math.max(0.01, ui.doc().tolerance * 10), { min: 1e-9 });
    await each(ui, objs, (o) => ({ ...o, surface: fitSurface(srf(o), tol) }));
  }),
  cmd('ChangeDegree', 'Curve', 'Rebuild', 'Changes the degree of curves and surfaces: raising it keeps the shape exactly, lowering it refits.', async (ui) => {
    const objs = await ui.objects('Curves and surfaces', ['curve', 'surface'], { min: 1 });
    const degree = Math.round(await ui.number('New degree', 3, { min: 1, max: 11 }));
    await each(ui, objs, (o) => {
      if (o.curve) {
        const c = o.curve;
        if (degree === c.degree) return null;
        return { ...o, curve: degree > c.degree ? elevateDegree(c, degree) : refit(c, uniformKnots(Math.max(degree + 1, c.points.length), degree), degree) };
      }
      const s = srf(o);
      if (degree >= s.degreeU && degree >= s.degreeV) return { ...o, surface: elevateSurface(s, degree, degree) };
      return { ...o, surface: rebuildSurface(s, Math.max(degree + 1, s.points.length), Math.max(degree + 1, (s.points[0] as Vec3[]).length), degree) };
    });
  }),
  cmd(
    'InsertKnot',
    'Curve',
    'Control points',
    'Adds knots to a curve or surface where you click, which adds control points without changing its shape.',
    async (ui) => {
      const o = await one(ui, 'Curve or surface', ['curve', 'surface']);
      if (o.curve) {
        let c = o.curve;
        for (;;) {
          const p = await ui.point('Where to add a knot (Enter when done)', { optional: true, from: null });
          if (!p) break;
          c = insertKnot(c, paramNear(c, p));
        }
        if (c !== o.curve) ui.replace([o], [{ ...o, curve: c }]);
        return;
      }
      let s = srf(o);
      const way = await ui.choice('Direction', ['U', 'V', 'Both'] as const, 'Both');
      for (;;) {
        const p = await ui.point('Where to add a knot (Enter when done)', { optional: true, from: null });
        if (!p) break;
        const [u, v] = surfaceClosest(s, p);
        s = refineSurface(s, way === 'V' ? [] : [u], way === 'U' ? [] : [v]);
      }
      if (s !== o.surface) ui.replace([o], [{ ...o, surface: s }]);
    },
    ['InsertControlPoint', 'InsertEditPoint'],
  ),
  cmd('Reparameterize', 'Curve', 'Rebuild', 'Sets the parameter range of curves and surfaces to run from 0 to 1.', async (ui) => {
    await each(ui, await ui.objects('Curves and surfaces', ['curve', 'surface'], { min: 1 }), (o) => (o.curve ? { ...o, curve: unitDomain(o.curve) } : { ...o, surface: unitSurface(srf(o)) }));
  }),
  cmd(
    'CreaseSplitting',
    'Surface',
    'Edit',
    'Chooses what becomes of a surface a command makes with a crease in it (Loft or ExtrudeCrv from a curve with a corner, say): it stays one folded surface, or is cut along the crease into smooth ones that are joined.',
    async (ui) => {
      const on = (await ui.choice('Cut new surfaces along their creases', ['Yes', 'No'] as const, ui.flag('creasesplitting') ? 'No' : 'Yes')) === 'Yes';
      ui.setFlag('creasesplitting', on);
      ui.message(
        on
          ? 'New surfaces are cut along their creases and joined. Such a polysurface no longer follows the curves it was made from.'
          : 'New surfaces stay whole, creases and all. DivideAlongCreases cuts one apart.',
      );
    },
  ),
  cmd('DivideAlongCreases', 'Surface', 'Edit', 'Cuts surfaces apart along their creases (where full knots let them fold).', async (ui) => {
    const objs = await ui.objects('Surfaces', ['surface'], { min: 1 });
    let made = 0;
    await each(ui, objs, (o) => {
      const parts = splitAtCreases(srf(o));
      if (parts.length < 2) return null;
      made += parts.length;
      return parts.map((s, i) => (i === 0 ? { ...o, surface: s } : { ...surfObj(ui, s, o.name), layer: o.layer }));
    });
    ui.message(made ? `${made} pieces.` : 'No creases found.');
  }),
  cmd(
    'Untrim',
    'Surface',
    'Edit',
    'Takes the trims off trimmed surfaces, leaving the whole surface underneath: all of it that the model keeps (ShrinkTrimmedSrf makes that less). Under a flat or a round face, which has no edges of its own, it is the part the face reaches over.',
    async (ui) => {
      const objs = await ui.objects('Trimmed surfaces', ['brep'], { min: 1 });
      await each(ui, objs, async (o) => {
        const out = await occt<NurbsSurface[]>('untrim', { item: ref(o), whole: true });
        return out.map((s) => ({ ...surfObj(ui, s, o.name), layer: o.layer, ...(o.material ? { material: o.material } : {}) }));
      });
    },
    ['UntrimAll'],
  ),
  cmd('UntrimHoles', 'Surface', 'Edit', 'Fills the holes of flat trimmed surfaces, keeping their outer edge.', async (ui) => {
    const objs = await ui.objects('Flat trimmed surfaces', ['brep'], { min: 1 });
    await each(ui, objs, async (o) => {
      const faces = await occt<{ face: number; loops: NurbsCurve[][] }[]>('faceBorders', { item: ref(o) });
      const outer = faces.flatMap((f) => f.loops[0] ?? []);
      if (!outer.every((c) => curvePlane(c) || c.points.length === 2)) throw new Error('Only flat surfaces can have their holes filled here.');
      const out = await occt<OcShape[]>('planarCurves', { curves: outer });
      return out.length ? out.map((b) => ({ ...o, brep: b, id: brepObj(ui, b).id })) : null;
    });
  }),
  cmd('DupFaceBorder', 'Curve', 'Curve from objects', 'Copies the border of faces as curves: the outside loop and any holes.', async (ui) => {
    const o = await one(ui, 'Surface or polysurface', SHEETS);
    const faces = o.brep && (o.brep.faces ?? 1) > 1 ? await ui.faces('Faces whose borders to copy (click them; Enter when done)', o) : [];
    const out = await ui.busy('Copying the borders…', occt<{ face: number; loops: NurbsCurve[][] }[]>('faceBorders', { item: ref(o), faces }));
    ui.add(out.flatMap((f) => f.loops.flat()).map((c) => curveObj(ui, c)));
  }),
  cmd('ExtractIsocurve', 'Curve', 'Curve from objects', 'Makes the curves of constant u or v through points on a surface.', async (ui) => {
    const from = await one(ui, 'Surface', ['surface']);
    const s = srf(from);
    const way = await ui.choice('Direction', ['U', 'V', 'Both'] as const, 'Both');
    for (;;) {
      const p = await ui.point('Point on the surface (Enter when done)', { optional: true, from: null });
      if (!p) break;
      const [u, v] = surfaceClosest(s, p);
      // isoCurveU runs along u at a fixed v, and isoCurveV along v at a fixed u.
      const [alongU, alongV] = [way !== 'V' ? curveObj(ui, isoCurveU(s, v)) : null, way !== 'U' ? curveObj(ui, isoCurveV(s, u)) : null];
      ui.add([alongU, alongV].filter((x): x is ModelObject => x !== null));
      // With History on, each remembers its surface: it follows the surface, and MoveExtractedIsocurve slides it.
      if (alongU) ui.record([alongU], 'isocurve', [from], { way: 'u', at: v });
      if (alongV) ui.record([alongV], 'isocurve', [from], { way: 'v', at: u });
    }
  }),
  cmd('ExtractWireframe', 'Curve', 'Curve from objects', 'Makes curves of the wireframe of surfaces: their edges and a number of isocurves each way.', async (ui) => {
    const objs = await ui.objects('Surfaces', ['surface'], { min: 1 });
    const n = Math.round(await ui.number('Isocurves each way, between the edges', 1, { min: 0, max: 100 }));
    ui.add(objs.flatMap((o) => [...surfaceBorder(srf(o)), ...(n > 0 ? isoCurves(srf(o), n, n) : [])].map((c) => curveObj(ui, c))));
  }),
  cmd(
    'Flip',
    'Surface',
    'Edit',
    'Turns surfaces, polysurfaces and meshes inside out (their normals point the other way), and curves round.',
    async (ui) => {
      const objs = await ui.objects('Objects to flip', ['curve', 'surface', 'brep', 'mesh'], { min: 1 });
      await each(ui, objs, async (o) => {
        if (o.curve) return { ...o, curve: reverseCurve(o.curve) };
        // Turning the u direction round flips the normal.
        if (o.surface) return { ...o, surface: flipSurface(o.surface) };
        if (o.mesh) return { ...o, mesh: (({ positions, indices }) => ({ positions: [...positions], indices: [...indices] }))(flipMesh(o.mesh)) };
        return { ...o, brep: await occt<OcShape>('reverse', { brep: o.brep?.brep }) };
      });
    },
    ['Dir', 'Reverse'],
  ),
  cmd(
    'UnrollSrf',
    'Surface',
    'Flatten',
    'Lays surfaces and polysurfaces out flat on the construction plane, to cut out and fold: the faces stay joined along edges that can be folds (Explode parts them all), Labels numbers the edges that were parted on the shape and on the flat, and Follow brings along curves and points that lie on it. Exact for faces that bend one way only; others are flattened as nearly as they can be, and it says how much they had to give.',
    async (ui) => {
      const objs = await ui.objects('Surfaces and polysurfaces to unroll', SHEETS, { min: 1 });
      const o = { explode: false, labels: false };
      let marks: ModelObject[] = [];
      for (;;) {
        const word = await ui.choice(`Unroll (Explode=${o.explode ? 'Yes' : 'No'} Labels=${o.labels ? 'Yes' : 'No'})`, ['Unroll', 'Explode', 'Labels', 'Follow'] as const, 'Unroll');
        if (word === 'Unroll') break;
        if (word === 'Follow') marks = await ui.objects('Curves and points on them to lay out too', ['curve', 'point'], { min: 0 });
        else o[word === 'Explode' ? 'explode' : 'labels'] = !o[word === 'Explode' ? 'explode' : 'labels'];
      }
      let x = 0;
      for (const one of objs) {
        const made = await unrolled(ui, one, { ...o, marks }, movePlane(ui.cplane(), fromPlane(ui.cplane(), [x, 0, 0])));
        x += made.width + 1;
        ui.add([...made.sheets, ...made.outlines, ...made.dots, ...made.marks.flatMap((m) => m.objects)]);
      }
    },
    ['Smash', 'FlattenSrf'],
  ),
  cmd('CreateUVCrv', 'Curve', 'Curve from objects', 'Draws a surface’s parameter rectangle on the construction plane, with curves that lie on the surface mapped into it.', async (ui) => {
    const s = srf(await one(ui, 'Surface', ['surface']));
    const curves = await ui.objects('Curves on the surface (Enter for none)', ['curve'], { min: 0 });
    const [u0, u1] = surfaceDomainU(s);
    const [v0, v1] = surfaceDomainV(s);
    const pl = ui.cplane();
    const at = (u: number, v: number) => fromPlane(pl, [u - u0, v - v0, 0]);
    ui.add([
      curveObj(ui, { degree: 1, knots: [0, 0, 1, 2, 3, 4, 4], points: [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), at(u0, v0)], weights: [1, 1, 1, 1, 1] }, 'UV rectangle'),
      ...curves.map((o) => {
        const c = crv(o);
        return curveObj(ui, { ...c, points: c.points.map((p) => at(...surfaceClosest(s, p))) }, o.name);
      }),
    ]);
  }),
  cmd(
    'ApplyCrv',
    'Curve',
    'Curve from objects',
    'Wraps flat curves drawn in a surface’s parameter rectangle (see CreateUVCrv) onto the surface.',
    async (ui) => {
      const curves = await ui.objects('Flat curves on the construction plane', ['curve'], { min: 1 });
      const s = srf(await one(ui, 'Surface to wrap them onto', ['surface']));
      const [u0, u1] = surfaceDomainU(s);
      const [v0, v1] = surfaceDomainV(s);
      const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
      ui.add(
        curves.map((o) =>
          curveObj(
            ui,
            curveOnSurface(
              s,
              samples(crv(o), 12).map(({ p }) => {
                const q = toPlane(ui.cplane(), p);
                return [clamp(q[0] + u0, u0, u1), clamp(q[1] + v0, v0, v1)] as const;
              }),
            ),
            o.name,
          ),
        ),
      );
    },
    ['ApplyCurves'],
  ),
  cmd('Pull', 'Curve', 'Curve from objects', 'Pulls curves onto a surface: each point goes to the nearest point of the surface.', async (ui) => {
    const curves = await ui.objects('Curves to pull', ['curve'], { min: 1 });
    const s = srf(await one(ui, 'Surface to pull them onto', ['surface']));
    ui.add(curves.map((o) => curveObj(ui, pullCurve(crv(o), s), o.name)));
  }),
  cmd('GCon', 'Analyze', 'Curve', 'How smoothly two curves meet at the ends clicked: in position (G0), direction (G1) and curvature (G2).', async (ui) => {
    const a = await ui.pickOn('First curve, clicked near its end', ['curve']);
    const b = await ui.pickOn('Second curve, clicked near its end', ['curve']);
    if (!a || !b) return;
    const end = (hit: NonNullable<typeof a>) => {
      const c = crv(hit.object);
      const start = endNear(c, hit.point) === 'start';
      const u = start ? curveDomain(c)[0] : curveDomain(c)[1];
      return { p: curvePoint(c, u), t: scale(curveTangent(c, u), start ? -1 : 1), k: curvature(c, u) };
    };
    const [ea, eb] = [end(a), end(b)];
    const gap = dist(ea.p, eb.p);
    const angle = deg(Math.acos(Math.max(-1, Math.min(1, -dot(ea.t, eb.t)))));
    const dk = length(sub(ea.k, eb.k));
    const tol = ui.doc().tolerance;
    const grade = gap > tol ? 'They do not touch' : angle > 1 ? 'G0: they touch at a kink' : dk > 0.05 * Math.max(length(ea.k), length(eb.k), 1e-9) ? 'G1: tangent' : 'G2: curvature continuous';
    ui.message(
      `${grade}. Gap ${fmt(gap, 6)}, angle between tangents ${fmt(angle, 4)}°, radii of curvature ${length(ea.k) > 1e-12 ? fmt(1 / length(ea.k)) : 'straight'} and ${length(eb.k) > 1e-12 ? fmt(1 / length(eb.k)) : 'straight'}.`,
    );
  }),
  cmd(
    'EvaluateUVPt',
    'Analyze',
    'Surface',
    'The point of a surface at parameters u and v (each from 0 to 1 across the surface), made as a point object.',
    async (ui) => {
      const s = srf(await one(ui, 'Surface', ['surface']));
      const u = await ui.number('u, from 0 to 1', 0.5, { min: 0, max: 1 });
      const v = await ui.number('v, from 0 to 1', 0.5, { min: 0, max: 1 });
      const [u0, u1] = surfaceDomainU(s);
      const [v0, v1] = surfaceDomainV(s);
      const p = surfacePoint(s, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
      ui.add([ptObj(ui, p)]);
      ui.message(`Point ${fmtPoint(p)}; normal ${fmtPoint(surfaceNormal(s, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v))}.`);
    },
    ['PointsFromUV'],
  ),
];

/** Any surface or polysurface as an OpenCascade shape. */
async function sheetOf(o: ModelObject): Promise<OcShape> {
  if (o.brep) return o.brep;
  return occt<OcShape>('fromSurfaces', { surfaces: [srf(o)], solid: false });
}

/** A surface or polysurface laid out flat on a plane: its sheets, and what goes with them. */
export async function unrolled(
  ui: CommandUI,
  o: ModelObject,
  how: { explode?: boolean; labels?: boolean; marks?: readonly ModelObject[]; tolerance?: number },
  pl: Plane,
): Promise<{ sheets: ModelObject[]; outlines: ModelObject[]; dots: ModelObject[]; marks: { of: ModelObject; objects: ModelObject[] }[]; width: number }> {
  const m = planeToPlane(WORLD_XY, pl);
  const marks = how.marks ?? [];
  const own = (made: ModelObject): ModelObject => ({ ...made, layer: o.layer, ...(o.material ? { material: o.material } : {}) });
  if (o.surface && !marks.length && !how.labels) {
    try {
      const flat = unroll(srf(o), WORLD_XY);
      const xs = flat.outline.points.map((p) => p[0]);
      return {
        sheets: [own(surfObj(ui, transformSurface(flat.surface, m), o.name))],
        outlines: [curveObj(ui, transformCurve(flat.outline, m), o.name)],
        dots: [],
        marks: [],
        width: Math.max(...xs) - Math.min(...xs),
      };
    } catch {
      // Not straight one way: flattened as nearly as can be, below.
    }
  }
  const parts = await ui.busy('Taking it apart…', occt<BrepParts>('toParts', o.brep ? { brep: o.brep.brep } : { surface: o.surface }));
  const out = unrollParts(parts, { ...how, marks: marks.map((k) => (k.curve ? { curve: k.curve } : { point: k.point as Vec3 })), tolerance: how.tolerance ?? ui.doc().tolerance });
  const worst = Math.max(...out.faces.map((f) => f.strain));
  if (worst > 0.6)
    throw new Error('A face of it bends too much both ways, or closes on itself, and cannot be laid flat: cut it into smaller parts first (Split), or lay a mesh of it out with Squish.');
  if (worst > 0) ui.message(`A face bends both ways: laid flat, lengths in it changed by up to ${fmt(worst * 100, 1)} per cent.`);
  const shapes = await Promise.all(out.faces.map((f) => occt<OcShape[]>('planarCurves', { curves: f.outlines })));
  const sheets: OcShape[] = [];
  for (let k = 0; k < out.pieces; k++) {
    const of = out.faces.flatMap((f, i) => (f.piece === k ? (shapes[i] as OcShape[]) : []));
    const joined = of.length > 1 ? await ui.busy('Joining the faces…', occt<{ shape: OcShape }[]>('join', { items: of.map((b) => ({ brep: b.brep })), tolerance: ui.doc().tolerance })) : [];
    sheets.push(...(joined.length === 1 ? [(joined[0] as { shape: OcShape }).shape] : of));
  }
  const place = async (b: OcShape): Promise<ModelObject> => own(await moved(brepObj(ui, b, o.name), m));
  const dots = out.labels.flatMap((l) => [l.on, ...l.flat.map((p) => applyMatrix(m, p))].map((at) => make('note', ui.layer(), { note: { type: 'dot', at, text: l.text } })));
  return {
    sheets: await Promise.all(sheets.map(place)),
    outlines: [],
    dots,
    marks: marks.map((k, i) => ({
      of: k,
      objects: out.marks
        .filter((x) => x.of === i)
        .map((x) => ({ ...(x.curve ? curveObj(ui, transformCurve(x.curve, m), k.name) : ptObj(ui, applyMatrix(m, x.point as Vec3), k.name)), layer: k.layer })),
    })),
    width: out.width,
  };
}

/** A surface fitted through objects: cut off at the curves that go round it, or left whole. */
export async function patched(objs: readonly ModelObject[], how: { spans: number; trim: boolean; start?: NurbsSurface }): Promise<{ brep?: OcShape; surface?: NurbsSurface }> {
  const threes = (l: ArrayLike<number>): Vec3[] => Array.from({ length: Math.floor(l.length / 3) }, (_, i) => [l[i * 3] as number, l[i * 3 + 1] as number, l[i * 3 + 2] as number]);
  const points = objs.flatMap((o) => (o.point ? [o.point] : o.cloud ? threes(o.cloud.points) : o.mesh ? threes(o.mesh.positions) : []));
  // The kernel weighs every point against every other: more than some hundreds are thinned evenly.
  const most = 400;
  const some = points.length > most ? Array.from({ length: most }, (_, i) => points[Math.floor((i * points.length) / most)] as Vec3) : points;
  const brep = await occt<OcShape>('patch', { curves: objs.flatMap((o) => (o.curve ? [o.curve] : [])), points: some, spans: Math.max(4, how.spans), ...(how.start ? { start: how.start } : {}) });
  if (how.trim) return { brep };
  const [surface] = await occt<NurbsSurface[]>('untrim', { item: { brep: brep.brep }, faces: [0], margin: 0, whole: true });
  return surface ? { surface } : { brep };
}

/** How far something is pulled out, and which way: along the construction plane's z, or a direction told by two points. */
async function pulled<K extends string>(ui: CommandUI, flags: Record<K, boolean>): Promise<{ v: Vec3; h: number }> {
  let v = ui.cplane().z;
  const names = Object.keys(flags) as K[];
  for (;;) {
    const word = await ui.numberOr(`Extrusion distance (${names.map((k) => `${k}=${flags[k] ? 'Yes' : 'No'}`).join(' ')})`, 5, [...names, 'Direction'] as const);
    if (typeof word === 'number') {
      if (Math.abs(word) < 1e-12) throw new Error('A distance of nothing makes nothing.');
      return { v, h: word };
    }
    if (word === 'Direction') {
      const a = await needPoint(ui, 'Start of the direction', { from: null });
      const b = await needPoint(ui, 'End of the direction', { from: a, preview: (p) => [lineLook(a, p)] });
      if (dist(a, b) < 1e-12) throw new Error('The two points of the direction are one.');
      v = unit(sub(b, a));
    } else flags[word as K] = !flags[word as K];
  }
}
