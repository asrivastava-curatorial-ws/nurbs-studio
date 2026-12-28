/**
 * More tools for curves and untrimmed surfaces: editing by handlebars and with the length
 * kept, moving one segment, surfaces cut into their spans or rebuilt one way, seams, ends and
 * edge tangents reshaped, planes that cut everything, points draped over the model, ribbons,
 * curves fitted to and carried along surfaces, arrays along curves on surfaces, and how two
 * edges meet.
 */
import {
  add,
  cross,
  curveDerivs,
  curveDomain,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  divideByLength,
  dot,
  greville,
  joinCurves,
  loft,
  type NurbsCurve,
  type NurbsSurface,
  polyline,
  scale,
  sub,
  surfaceDerivs,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { deviation, fitWithKnots, removeKnot } from '../../lib/nurbs/extra';
import { meshSection, rayMesh } from '../../lib/nurbs/mesh';
import { boundsOf, type ModelObject, make } from '../../lib/nurbs/model';
import {
  curveEndPoint,
  curvePlane,
  curvePlaneIntersections,
  curveStartPoint,
  fromPlane,
  isClosedCurve,
  kinks,
  movePlane,
  nearestEdge,
  offsetCurve,
  type Plane,
  planeFrom,
  planeThrough,
  planeToPlane,
  samples,
  surfaceClosest,
  surfaceEdge,
  toPlane,
} from '../../lib/nurbs/more';
import { occt } from '../../lib/nurbs/occt';
import {
  acrossEdge,
  chainThrough,
  closedWay,
  edgeMeeting,
  endBulge,
  extendOnSurface,
  fixedLengthEdit,
  handlebarCurve,
  handlebarSurface,
  moveSeam,
  rebuildOneWay,
  singleSpans,
} from '../../lib/nurbs/srfedit';
import { surfaceDeviation } from '../../lib/nurbs/srftools';
import type { Command, CommandUI } from '../types';
import { ANY, cmd, crv, curveObj, endNear, fmt, fresh, lineLook, look, moved, needPoint, one, paramNear, ref, srf, surfObj, trianglesOf } from './kit';
import { plural } from './more-kit';

const SKINNED: readonly ModelObject['kind'][] = ['surface', 'brep', 'mesh', 'subd'];

/** A surface clicked, with where: the point on it and its parameters there. */
async function onSurface(ui: CommandUI, prompt: string): Promise<{ object: ModelObject; s: NurbsSurface; point: Vec3; u: number; v: number }> {
  const hit = await ui.pickOn(prompt, ['surface']);
  if (!hit) throw new Error('Nothing was picked.');
  const s = srf(hit.object);
  const [u, v] = surfaceClosest(s, hit.point);
  return { object: hit.object, s, point: surfacePoint(s, u, v), u, v };
}

/** A plane given the ways InfinitePlane and its like take one. */
async function planeAsked(ui: CommandUI): Promise<Plane> {
  const how = await ui.choice('Plane by', ['3Point', 'Vertical', 'CPlane'] as const, '3Point');
  if (how === 'CPlane') return movePlane(ui.cplane(), await needPoint(ui, 'A point the plane passes through', { from: null }));
  const a = await needPoint(ui, how === 'Vertical' ? 'Start of the plane (it stands upright on the construction plane)' : 'First point on the plane', { from: null });
  const b = await needPoint(ui, how === 'Vertical' ? 'End of the plane' : 'Second point on the plane', { from: a, preview: (p) => [lineLook(a, p)] });
  if (dist(a, b) < 1e-9) throw new Error('The two points are in the same place.');
  if (how === 'Vertical') return planeFrom(a, unit(sub(b, a)), ui.cplane().z);
  const c = await needPoint(ui, 'Third point on the plane', { from: b });
  if (Math.hypot(...cross(sub(b, a), sub(c, a))) < 1e-12) throw new Error('The three points lie on one line.');
  return planeThrough(a, b, c);
}

export const SURFACING2_COMMANDS: readonly Command[] = [
  /* --------------------------------------------------------------- curves -- */
  cmd(
    'MoveCrv',
    'Curve',
    'Edit',
    'Moves one segment of a polyline, or of a curve with corners: the corners at its two ends move with it, and the segments next to it stretch to follow.',
    async (ui) => {
      const hit = await ui.pickOn('Segment to move (click it)', ['curve']);
      if (!hit) return;
      const c = crv(hit.object);
      const u = paramNear(c, hit.point);
      const [a, b] = curveDomain(c);
      const breaks = [a, ...kinks(c).filter((k) => k > a + 1e-9 && k < b - 1e-9), b];
      if (breaks.length < 3) throw new Error('That curve has no corners, so it is all one segment: Move moves the whole of it.');
      let i = breaks.findIndex((k, j) => j + 1 < breaks.length && u >= k - 1e-9 && u <= (breaks[j + 1] as number) + 1e-9);
      if (i < 0) i = 0;
      const [k0, k1] = [breaks[i] as number, breaks[i + 1] as number];
      const from = await needPoint(ui, 'Point to move from', { from: null });
      const g = greville(c);
      const shifted = (d: Vec3): NurbsCurve => {
        const points = c.points.map((p, j) => ((g[j] as number) >= k0 - 1e-9 && (g[j] as number) <= k1 + 1e-9 ? add(p, d) : p));
        // A closed curve stays closed: its other end goes where the moved end went.
        if (isClosedCurve(c, 1e-9)) {
          if ((g[0] as number) >= k0 - 1e-9 && (g[0] as number) <= k1 + 1e-9) points[points.length - 1] = points[0] as Vec3;
          else if ((g[g.length - 1] as number) >= k0 - 1e-9 && (g[g.length - 1] as number) <= k1 + 1e-9) points[0] = points[points.length - 1] as Vec3;
        }
        return { ...c, points };
      };
      const to = await needPoint(ui, 'Point to move to', { from, preview: (p) => [look(shifted(sub(p, from)))] });
      ui.replace([hit.object], [{ ...hit.object, curve: shifted(sub(to, from)) }]);
    },
  ),
  cmd(
    'FixedLengthCrvEdit',
    'Curve',
    'Edit',
    'Drags a point of a curve to a new place while the curve keeps its length: the rest follows like a chain. The ends named stay where they are (Start, End, Both or None).',
    async (ui) => {
      const hit = await ui.pickOn('Point on the curve to drag (click the curve there)', ['curve']);
      if (!hit) return;
      const c = crv(hit.object);
      const u = paramNear(c, hit.point);
      const fixed = await ui.choice('Ends that stay where they are', ['Both', 'Start', 'End', 'None'] as const, 'Both');
      const tried = (p: Vec3): NurbsCurve | null => {
        try {
          return fixedLengthEdit(c, u, p, fixed);
        } catch {
          return null;
        }
      };
      const to = await needPoint(ui, 'Where the point goes', {
        from: curvePoint(c, u),
        preview: (p) => {
          const next = tried(p);
          return next ? [look(next)] : [];
        },
      });
      const next = fixedLengthEdit(c, u, to, fixed);
      ui.replace([hit.object], [{ ...hit.object, curve: next }]);
      ui.message(`The curve is ${fmt(curveLength(next), 4)} long, as it was (${fmt(curveLength(c), 4)}).`);
    },
  ),
  cmd(
    'HBar',
    'Curve',
    'Edit',
    'Edits a curve or an untrimmed surface with a handlebar at a point of it: Point moves that point and keeps the direction there; Handle turns the direction (and sets how strongly the curve leaves) and keeps the point. On a surface, HandleU and HandleV do the same along each way. Nothing else changes at that place, and control points far from it stay.',
    async (ui) => {
      const hit = await ui.pickOn('Where on a curve or surface to put the handlebar (click it there)', ['curve', 'surface']);
      if (!hit) return;
      if (hit.object.curve) {
        const c = hit.object.curve;
        const u = paramNear(c, hit.point);
        const [p, d] = curveDerivs(c, u, 1) as [Vec3, Vec3];
        const what = await ui.choice('Drag', ['Point', 'Handle'] as const, 'Point');
        // The handle shown is a third of the derivative, as a Bézier handle is.
        const edit = (to: Vec3): NurbsCurve => (what === 'Point' ? handlebarCurve(c, u, sub(to, p), [0, 0, 0]) : handlebarCurve(c, u, [0, 0, 0], sub(scale(sub(to, p), 3), d)));
        const to = await needPoint(ui, what === 'Point' ? 'Where the point goes' : 'Where the end of the handle goes', {
          from: p,
          preview: (q) => [look(edit(q)), lineLook(p, what === 'Point' ? q : q)],
        });
        if (what === 'Handle' && dist(to, p) < 1e-12) throw new Error('The handle needs some length.');
        return ui.replace([hit.object], [{ ...hit.object, curve: edit(to) }]);
      }
      const s = srf(hit.object);
      const [u, v] = surfaceClosest(s, hit.point);
      const [p, su, sv] = surfaceDerivs(s, u, v) as [Vec3, Vec3, Vec3];
      const what = await ui.choice('Drag', ['Point', 'HandleU', 'HandleV'] as const, 'Point');
      const zero: Vec3 = [0, 0, 0];
      const edit = (to: Vec3): NurbsSurface =>
        what === 'Point'
          ? handlebarSurface(s, u, v, sub(to, p), zero, zero)
          : what === 'HandleU'
            ? handlebarSurface(s, u, v, zero, sub(scale(sub(to, p), 3), su), zero)
            : handlebarSurface(s, u, v, zero, zero, sub(scale(sub(to, p), 3), sv));
      const to = await needPoint(ui, what === 'Point' ? 'Where the point goes' : 'Where the end of the handle goes', { from: p });
      if (what !== 'Point' && dist(to, p) < 1e-12) throw new Error('The handle needs some length.');
      ui.replace([hit.object], [{ ...hit.object, surface: edit(to) }]);
    },
    ['HandleBar'],
  ),
  cmd(
    'EndBulge',
    'Curve',
    'Edit',
    'Reshapes the end of a curve, or of an untrimmed surface along one of its edges, without changing how it leaves that end: Tangency keeps the direction there, Curvature the curvature too. The factor pushes the bulge out (more than 1) or draws it in.',
    async (ui) => {
      const hit = await ui.pickOn('End of a curve, or edge of a surface, to reshape (click near it)', ['curve', 'surface']);
      if (!hit) return;
      const keep = await ui.choice('Keep at the end', ['Tangency', 'Curvature'] as const, 'Curvature');
      const factor = await ui.number('Bulge factor (1 leaves it as it is)', 1.5, { min: 0.01, max: 100 });
      if (hit.object.curve) {
        const c = hit.object.curve;
        const end = endNear(c, hit.point);
        const row = end === 'start' ? c.points : [...c.points].reverse();
        const next = endBulge(row, factor, keep);
        return ui.replace([hit.object], [{ ...hit.object, curve: { ...c, points: end === 'start' ? next : next.reverse() } }]);
      }
      const s = srf(hit.object);
      const edge = nearestEdge(s, hit.point);
      const { rows, put } = acrossEdge(s, edge);
      ui.replace([hit.object], [{ ...hit.object, surface: put(rows.map((row) => endBulge(row, factor, keep))) }]);
    },
  ),
  cmd(
    'MergeCrv',
    'Curve',
    'Edit',
    'Joins curves that meet end to end into one curve, and takes out the joints between pieces that run on smoothly into each other, so that the result is one smooth curve wherever it can be.',
    async (ui) => {
      const objs = await ui.objects('Curves that meet end to end', ['curve'], { min: 1 });
      const tolerance = Math.max(ui.doc().tolerance, 1e-6);
      const joined = joinCurves(objs.map(crv), tolerance * 10);
      let smoothed = 0;
      const out = joined.map((c) => {
        let now = c;
        const [a, b] = curveDomain(c);
        const corners = new Set(kinks(c).map((k) => k.toFixed(9)));
        // Joints leave knots as many times over as the degree: where the curve does not turn there, they come out.
        for (const k of [...new Set(c.knots)].filter((x) => x > a + 1e-9 && x < b - 1e-9 && c.knots.filter((y) => Math.abs(y - x) < 1e-12).length >= c.degree && !corners.has(x.toFixed(9)))) {
          let took = false;
          for (let n = 0; n < c.degree - 1; n++) {
            try {
              const next = removeKnot(now, k);
              if (deviation(next, c).max > tolerance) break;
              now = next;
              took = true;
            } catch {
              break;
            }
          }
          if (took) smoothed++;
        }
        return now;
      });
      const first = objs[0] as ModelObject;
      ui.replace(
        objs,
        out.map((c) => ({ ...fresh(first), curve: c })),
      );
      ui.message(`${plural(objs.length, 'curve')} merged into ${out.length}; ${plural(smoothed, 'joint')} smoothed out.`);
    },
  ),

  /* ------------------------------------------------------------- surfaces -- */
  cmd('ConvertToSingleSpans', 'Surface', 'Edit', 'Cuts untrimmed surfaces at every knot inside them, into pieces of one span each.', async (ui) => {
    const objs = await ui.objects('Surfaces', ['surface'], { min: 1 });
    let made = 0;
    const next = objs.flatMap((o) => {
      const pieces = singleSpans(srf(o));
      made += pieces.length;
      return pieces.map((surface) => ({ ...fresh(o), surface }));
    });
    ui.replace(objs, next);
    ui.message(`${plural(objs.length, 'surface')} cut into ${plural(made, 'single-span surface')}.`);
  }),
  cmd('RebuildUV', 'Surface', 'Edit', 'Rebuilds surfaces along one way only (u or v), to cubic with a set number of control points; the other way is left as it is.', async (ui) => {
    const objs = await ui.objects('Surfaces', ['surface'], { min: 1 });
    const direction = await ui.choice('Rebuild along', ['U', 'V'] as const, 'U');
    const count = Math.round(await ui.number('Control points along it', 10, { min: 4, max: 400 }));
    let worst = 0;
    ui.replace(
      objs,
      objs.map((o) => {
        const next = rebuildOneWay(srf(o), direction, count);
        worst = Math.max(worst, surfaceDeviation(srf(o), next));
        return { ...o, surface: next };
      }),
    );
    ui.message(`Rebuilt along ${direction.toLowerCase()} with ${count} control points; the surface moved by ${fmt(worst, 5)} at most.`);
  }),
  cmd('SrfSeam', 'Surface', 'Edit', 'Moves the seam of a surface that closes on itself (a tube, a revolved shape) to the place clicked.', async (ui) => {
    const at = await onSurface(ui, 'Where on the closed surface the seam should run (click it there)');
    const way = closedWay(at.s);
    if (!way) throw new Error('That surface does not close on itself: it has no seam to move.');
    ui.replace([at.object], [{ ...at.object, surface: moveSeam(at.s, way === 'u' ? at.u : at.v) }]);
  }),
  cmd(
    'SetSurfaceTangent',
    'Surface',
    'Edit',
    'Sets the direction in which an untrimmed surface leaves one of its edges: the row of control points next to the edge is put along a direction given by two points, each as far from the edge as it was.',
    async (ui) => {
      const at = await onSurface(ui, 'Edge of an untrimmed surface (click the surface near it)');
      const edge = nearestEdge(at.s, at.point);
      const from = await needPoint(ui, 'Start of the direction', { from: null });
      const to = await needPoint(ui, 'End of the direction', { from, preview: (p) => [lineLook(from, p)] });
      if (dist(from, to) < 1e-12) throw new Error('The direction needs some length.');
      const d = unit(sub(to, from));
      const { rows, put } = acrossEdge(at.s, edge);
      ui.replace([at.object], [{ ...at.object, surface: put(rows.map((row) => row.map((p, k) => (k === 1 ? add(row[0] as Vec3, scale(d, dist(row[0] as Vec3, row[1] as Vec3))) : p)))) }]);
    },
  ),
  cmd(
    'RibbonOffset',
    'Surface',
    'Create',
    'Offsets a curve in the construction plane and makes the surface between the curve and its offset: a ribbon along it, towards the side clicked.',
    async (ui) => {
      const o = await one(ui, 'Curve', ['curve']);
      const c = crv(o);
      const distance = await ui.number('Width of the ribbon', 1, { min: 1e-9 });
      const side = await needPoint(ui, 'Side to offset to', { from: null });
      const pl = curvePlane(c) ?? ui.cplane();
      // The side: whichever offset comes nearer the point clicked.
      const near = (x: NurbsCurve) => Math.min(...samples(x, 6).map(({ p }) => dist(p, side)));
      const [plus, minus] = [offsetCurve(c, distance, pl), offsetCurve(c, -distance, pl)];
      const off = near(plus) <= near(minus) ? plus : minus;
      ui.add([curveObj(ui, off), surfObj(ui, loft([c, off], 1, true), 'Ribbon')]);
    },
  ),
  cmd(
    'EdgeContinuity',
    'Analyze',
    'Surface',
    'Measures how two untrimmed surfaces meet along an edge of each: how far apart the edges are, the largest angle between the surfaces there, and how much their curvatures differ; and says what continuity that makes.',
    async (ui) => {
      const a = await onSurface(ui, 'Edge of the first surface (click the surface near it)');
      const b = await onSurface(ui, 'Edge of the second surface');
      if (a.object.id === b.object.id) throw new Error('Pick the edges of two different surfaces.');
      const m = edgeMeeting(a.s, nearestEdge(a.s, a.point), b.s, nearestEdge(b.s, b.point));
      const tolerance = ui.doc().tolerance;
      const made =
        m.distance > tolerance
          ? 'apart (not joined in position)'
          : m.angle > 1
            ? 'G0: they touch, with a crease'
            : m.curvature > 0.05
              ? 'G1: tangent, with a change of curvature'
              : 'G2: curvature runs on';
      ui.message(`Apart by ${fmt(m.distance, 6)} at most; ${fmt(m.angle, 3)}° between the surfaces at most; curvature differs by ${fmt(m.curvature * 100, 1)}% at most.`);
      ui.message(`That is ${made} (within ${fmt(tolerance, 6)}, 1° and 5%).`);
      ui.overlay('edge-continuity', [{ lines: [], mesh: null, points: [m.worst.distance, m.worst.angle, m.worst.curvature], colour: '#f85149' }]);
    },
  ),

  /* ------------------------------------------------- curves and surfaces -- */
  cmd(
    'FitCurveToSurface',
    'Curve',
    'Curve from objects',
    'Lays a curve onto an untrimmed surface: the nearest points of the surface are fitted with a curve of the same degree and knots as the one given.',
    async (ui) => {
      const objs = await ui.objects('Curves', ['curve'], { min: 1 });
      const s = srf(await one(ui, 'Surface to lay them on', ['surface']));
      let worst = 0;
      const made = objs.map((o) => {
        const c = crv(o);
        const at = samples(c, 12);
        const pulled = at.map(({ p }) => {
          const [u, v] = surfaceClosest(s, p);
          return surfacePoint(s, u, v);
        });
        const fitted = fitWithKnots(
          pulled,
          at.map(({ u }) => u),
          c.degree,
          c.knots,
        );
        for (const { p } of samples(fitted, 4)) {
          const [u, v] = surfaceClosest(s, p);
          worst = Math.max(worst, dist(p, surfacePoint(s, u, v)));
        }
        return curveObj(ui, fitted, o.name ?? '');
      });
      ui.add(made);
      ui.message(`${plural(made.length, 'curve')} on the surface, off it by ${fmt(worst, 5)} at most.`);
    },
  ),
  cmd('ExtendCrvOnSrf', 'Curve', 'Extend', 'Carries a curve that lies on an untrimmed surface on along the surface, from the end clicked (or both) to the surface’s edge.', async (ui) => {
    const hit = await ui.pickOn('Curve on the surface (click near the end to extend)', ['curve']);
    if (!hit) return;
    const s = srf(await one(ui, 'Surface it lies on', ['surface']));
    const which = await ui.choice('Extend', ['Both', 'ThisEnd'] as const, 'Both');
    const c = crv(hit.object);
    const next = extendOnSurface(c, s, which === 'Both' ? 'Both' : endNear(c, hit.point) === 'start' ? 'Start' : 'End');
    if (next === c) throw new Error('The curve already reaches the surface’s edge there.');
    ui.replace([hit.object], [{ ...hit.object, curve: next }]);
    ui.message(`The curve is now ${fmt(curveLength(next), 4)} long (it was ${fmt(curveLength(c), 4)}).`);
  }),
  cmd(
    'ArrayCrvOnSrf',
    'Transform',
    'Array',
    'Copies objects along a curve that lies on an untrimmed surface, evenly spaced, each turned to stand on the surface: the construction plane at the base point is laid on the surface at each place, its x along the curve.',
    async (ui) => {
      const objs = await ui.objects('Objects to array', ANY, { min: 1 });
      const base = await needPoint(ui, 'Base point of the objects', { from: null });
      const c = crv(await one(ui, 'Curve on the surface', ['curve']));
      const s = srf(await one(ui, 'Surface', ['surface']));
      const count = Math.round(await ui.number('How many', 5, { min: 2, max: 2000 }));
      const from = movePlane(ui.cplane(), base);
      const closed = isClosedCurve(c, 1e-6);
      const params = divideByLength(c, closed ? count : count - 1).slice(0, count);
      const made: ModelObject[] = [];
      for (const t of params) {
        const p = curvePoint(c, t);
        const [u, v] = surfaceClosest(s, p);
        const z = surfaceNormal(s, u, v);
        const tangent = curveTangent(c, t);
        const x = unit(sub(tangent, scale(z, dot(tangent, z))));
        const m = planeToPlane(from, { o: surfacePoint(s, u, v), x, y: cross(z, x), z });
        for (const o of objs) made.push(fresh(await moved(o, m)));
      }
      ui.add(made);
      ui.message(`${plural(params.length, 'copy', 'copies')} along the curve.`);
    },
  ),
  cmd(
    'OrientCrvToEdge',
    'Transform',
    'Orient',
    'Copies a flat curve onto an edge of an untrimmed surface, standing square to the edge: the curve’s own plane is put across the edge at the point clicked, its x along the surface’s normal there. Enter ends it; each point clicked places another copy.',
    async (ui) => {
      const o = await one(ui, 'Curve to copy', ['curve']);
      const c = crv(o);
      const base = await needPoint(ui, 'Base point on the curve', { from: null });
      const flat = curvePlane(c) ?? ui.cplane();
      const from = movePlane(flat, base);
      const made: ModelObject[] = [];
      for (;;) {
        const hit = await ui.pickOn(made.length ? 'Next place on an edge (Enter when done)' : 'Place on the edge of a surface (click the surface near its edge)', ['surface'], {
          optional: made.length > 0,
        });
        if (!hit) break;
        const s = srf(hit.object);
        const edge = surfaceEdge(s, nearestEdge(s, hit.point));
        const t = paramNear(edge, hit.point);
        const p = curvePoint(edge, t);
        const [u, v] = surfaceClosest(s, p);
        const along = curveTangent(edge, t);
        const n = surfaceNormal(s, u, v);
        const x = unit(sub(n, scale(along, dot(n, along))));
        made.push(fresh(await moved(o, planeToPlane(from, { o: p, x, y: cross(along, x), z: along }))));
        ui.overlay(
          'orient-edge',
          made.flatMap((m) => (m.curve ? [look(m.curve)] : [])),
        );
      }
      ui.overlay('orient-edge', null);
      ui.add(made);
    },
  ),

  /* ----------------------------------------------- planes, points, clouds -- */
  cmd(
    'InfinitePlane',
    'Curve',
    'Curve from objects',
    'Cuts objects with a plane that has no edges: where it meets curves there are points, where it meets surfaces, polysurfaces and meshes there are curves. The plane is given by three points, as an upright one through two, or as the construction plane through a point.',
    async (ui) => {
      const objs = await ui.objects('Objects to cut with the plane', ['curve', 'surface', 'brep', 'mesh'], { min: 1 });
      const pl = await planeAsked(ui);
      const made: ModelObject[] = [];
      for (const o of objs) {
        if (o.curve) for (const t of curvePlaneIntersections(o.curve, pl)) made.push(make('point', ui.layer(), { point: curvePoint(o.curve, t) }));
        else if (o.mesh)
          for (const c of joinCurves(
            meshSection(o.mesh, pl).map((line) => polyline(line)),
            1e-6,
          ))
            made.push(curveObj(ui, c));
        else {
          const found = await ui.busy('Cutting…', occt<{ curves: NurbsCurve[]; points: Vec3[] }[]>('sections', { items: [ref(o)], planes: [pl], size: ui.modelSize() * 4 }));
          for (const c of joinCurves(found[0]?.curves ?? [], Math.max(1e-6, ui.doc().tolerance))) made.push(curveObj(ui, c));
          for (const p of found[0]?.points ?? []) made.push(make('point', ui.layer(), { point: p }));
        }
      }
      if (!made.length) return ui.message('The plane meets none of those objects.');
      ui.add(made);
      ui.message(`${plural(made.filter((m) => m.curve).length, 'curve')} and ${plural(made.filter((m) => m.point).length, 'point')} where the plane cuts.`);
    },
  ),
  cmd(
    'DrapePt',
    'Curve',
    'Point',
    'Drapes a grid of points over the model: over a rectangle on the construction plane, points are let fall square to it (from far in front of it) onto whatever they meet first. They are added as one point cloud.',
    async (ui) => {
      const a = await needPoint(ui, 'First corner of the rectangle', { from: null });
      const b = await needPoint(ui, 'Opposite corner', { from: a });
      const cp = ui.cplane();
      const [qa, qb] = [toPlane(cp, a), toPlane(cp, b)];
      const [w, h] = [Math.abs(qb[0] - qa[0]), Math.abs(qb[1] - qa[1])];
      if (w < 1e-9 || h < 1e-9) throw new Error('The rectangle needs some width and some height on the construction plane.');
      const spacing = await ui.number('Spacing of the points', Number((Math.max(w, h) / 25).toPrecision(2)), { min: Math.max(w, h) / 2000 });
      const meshes = ui
        .all()
        .filter((o) => !o.hidden && SKINNED.includes(o.kind))
        .map((o) => trianglesOf(o));
      if (!meshes.length) throw new Error('There is nothing with faces to drape the points over.');
      const far = ui.modelSize() * 4 + 1;
      const points: number[] = [];
      let missed = 0;
      for (let x = Math.min(qa[0], qb[0]); x <= Math.max(qa[0], qb[0]) + 1e-9; x += spacing)
        for (let y = Math.min(qa[1], qb[1]); y <= Math.max(qa[1], qb[1]) + 1e-9; y += spacing) {
          const origin = fromPlane(cp, [x, y, far]);
          let best: Vec3 | null = null;
          let nearest = Number.POSITIVE_INFINITY;
          for (const m of meshes) {
            const hit = rayMesh(m, origin, scale(cp.z, -1));
            if (hit && hit.distance < nearest) [nearest, best] = [hit.distance, hit.point];
          }
          if (best) points.push(...best);
          else missed++;
        }
      if (!points.length) throw new Error('No point met anything: the rectangle does not lie over the model.');
      ui.add([make('cloud', ui.layer(), { cloud: { points } }, 'Draped points')]);
      ui.message(`${plural(points.length / 3, 'point')} draped${missed ? `; ${missed} met nothing and were left out` : ''}.`);
    },
  ),
  cmd(
    'PointCloudContour',
    'Mesh',
    'Curve from mesh',
    'Curves through the points of a cloud that lie near each of a row of parallel planes, a set distance apart: contours through a scan. The planes stand square to a line given by two points.',
    async (ui) => {
      const cloud = await one(ui, 'Point cloud', ['cloud']);
      const a = await needPoint(ui, 'Start of the line the planes stand square to', { from: null });
      const b = await needPoint(ui, 'A point the line runs towards', { from: a, preview: (p) => [lineLook(a, p)] });
      if (dist(a, b) < 1e-9) throw new Error('The line needs some length.');
      const gap = await ui.number('Distance between the planes', Number((dist(a, b) / 10).toPrecision(2)) || 1, { min: 1e-9 });
      const near = await ui.number('How near a plane a point must lie to count', Number((gap / 10).toPrecision(2)), { min: 1e-12, max: gap / 2 });
      const n = unit(sub(b, a));
      const all = cloud.cloud?.points ?? [];
      const pts: Vec3[] = [];
      for (let i = 0; i + 2 < all.length; i += 3) pts.push([all[i] as number, all[i + 1] as number, all[i + 2] as number]);
      const heights = pts.map((p) => dot(sub(p, a), n));
      const [lo, hi] = [Math.min(...heights), Math.max(...heights)];
      const made: ModelObject[] = [];
      const frame = planeFrom(a, Math.abs(n[2]) < 0.9 ? cross([0, 0, 1], n) : cross([0, 1, 0], n), n);
      for (let k = Math.ceil(lo / gap); k * gap <= hi + 1e-9; k++) {
        const slab = pts.filter((_, i) => Math.abs((heights[i] as number) - k * gap) <= near).map((p) => sub(p, scale(n, dot(sub(p, a), n) - k * gap)));
        if (slab.length < 2) continue;
        // Walked from the end that lies furthest one way across the plane.
        made.push(curveObj(ui, polyline(chainThrough(slab, (p) => toPlane({ o: frame.o, x: frame.x, y: unit(cross(n, frame.x)), z: n }, p)[0])), 'Cloud contour'));
      }
      if (!made.length) throw new Error('No plane has two points of the cloud near it: give a larger distance to count.');
      ui.add(made);
      ui.message(`${plural(made.length, 'contour')} through the cloud.`);
    },
  ),
  cmd('ZoomEnds', 'View', 'Zoom', 'Zooms the views to the ends of the curves picked, so that both ends of each can be seen.', async (ui) => {
    const objs = await ui.objects('Curves', ['curve'], { min: 1 });
    const ends = objs.flatMap((o) => [curveStartPoint(crv(o)), curveEndPoint(crv(o))]);
    const box = boundsOf(ends.map((p) => make('point', '', { point: p })));
    if (box) ui.view.zoom(box, 'all');
    ui.overlay('ends', [{ lines: [], mesh: null, points: ends, colour: '#f0883e' }]);
  }),
];
