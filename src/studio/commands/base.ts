/**
 * NURBS Studio's first commands, by Rhino's names: each asks for what it needs through the
 * command line and the viewports (points, objects, numbers, options) and then makes or changes
 * objects.  The other files in this folder add the rest.
 */
import {
  add,
  arc,
  circle,
  circleThrough,
  closestParam,
  cross,
  curvature,
  curveDomain,
  curveEnds,
  curveFillet,
  curveLength,
  curvePoint,
  curvePolyline,
  dist,
  divideByLength,
  dot,
  edgeSurface,
  extrude,
  helix,
  interpolate,
  joinCurves,
  line,
  loft,
  curve as makeCurve,
  mirror,
  type NurbsCurve,
  type NurbsSurface,
  planeSurface,
  polygon,
  polyline,
  rebuildCurve,
  rebuildSurface,
  rectangle,
  reverseCurve,
  revolve,
  rotation,
  scale,
  scaling,
  splitCurve,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  translation,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { makePeriodic } from '../../lib/nurbs/extra';
import { ALL_KINDS, DEFAULT_MATERIAL, kindName, lookOf, type ModelObject, make } from '../../lib/nurbs/model';
import { splitSurface, surfaceClosest } from '../../lib/nurbs/more';
import { type OcShape, occt, surfacesToBrep } from '../../lib/nurbs/occt';
import { boxCage, planeCage } from '../../lib/nurbs/subd';
import { sweepAlong, sweepBetween } from '../../lib/nurbs/sweeps';
import { curveVia, type Spacing } from '../../lib/nurbs/through';
import { box3, brepObj, type Command, type Cut, curveObj, cutArgs, fromCut, lineLook, look, needPoint, needRef, objectsWith, pickMany, pointsOr, surfObj, toBrep, transform } from './kit';
import { askLine } from './shapes';

let filletRadius = 1;

export const BASE: readonly Command[] = [
  /* ------------------------------------------------------------- curves -- */
  {
    name: 'Point',
    group: 'Curve',
    help: 'A point.',
    run: async (ui) => ui.add([make('point', ui.layer(), { point: await needPoint(ui, 'Where the point is') })]),
  },
  {
    name: 'Points',
    group: 'Curve',
    help: 'Points, one after another; Enter stops.',
    async run(ui) {
      for (;;) {
        const p = await ui.point('Place a point (Enter when done)', { optional: true });
        if (!p) break;
        ui.add([make('point', ui.layer(), { point: p })]);
      }
    },
  },
  {
    name: 'Line',
    group: 'Curve',
    help: 'A straight line between two points; or both ways from its middle (BothSides), square to a surface (Normal), at an angle from another line (Angled), upright (Vertical), along a direction (FourPoint), halving an angle (Bisector), square to a curve or touching it (Perpendicular, Tangent), or on from the end of one (Extension).',
    async run(ui) {
      const [a, b] = await askLine(ui);
      if (dist(a, b) < 1e-12) throw new Error('The line has no length.');
      ui.add([curveObj(ui, line(a, b))]);
    },
  },
  {
    name: 'Polyline',
    aliases: ['PLine'],
    group: 'Curve',
    help: 'Straight segments through points; Enter finishes, C closes.',
    async run(ui) {
      const pts = await pickMany(ui, 'Next point of polyline', 2, (p) => [{ lines: [p], mesh: null, points: [] }]);
      if (pts.length < 2) throw new Error('Two points at least.');
      ui.add([curveObj(ui, polyline(pts))]);
    },
  },
  {
    name: 'Curve',
    group: 'Curve',
    help: 'A smooth curve with its control points where you click. Degree says how far each point reaches (3 unless told); Close ends it by joining its ends smoothly.',
    async run(ui) {
      let degree = 3;
      let closed = false;
      const drawn = (p: readonly Vec3[]) => {
        const c = makeCurve(Math.min(degree, p.length - 1), p);
        return closed && p.length > degree ? makePeriodic(c) : c;
      };
      const pts = await pointsOr(
        ui,
        'Next control point',
        2,
        ['Degree', 'Close'],
        (p) => (p.length >= 2 ? [look(drawn(p)), { lines: [p], mesh: null, points: [] }] : []),
        async (word) => {
          if (word === 'Close') {
            closed = true;
            return true;
          }
          degree = Math.round(await ui.number('Degree', degree, { min: 1, max: 11 }));
          return false;
        },
      );
      if (pts.length < 2) throw new Error('Two points at least.');
      ui.add([curveObj(ui, drawn(pts))]);
    },
  },
  {
    name: 'InterpCrv',
    aliases: ['Interpolate'],
    group: 'Curve',
    help: 'A smooth curve through the points you click. Degree, and how its knots are spaced (Knots), can be set; StartTangent and EndTangent give the way it sets out and goes on; Close ends it by going on to the first point with no kink.',
    async run(ui) {
      const how: { degree: number; spacing: Spacing; start?: Vec3; end?: Vec3; closed: boolean } = { degree: 3, spacing: 'Chord', closed: false };
      const drawn = (p: readonly Vec3[]) => curveVia(p, { ...how, closed: how.closed && p.length > 2 });
      const pts = await pointsOr(
        ui,
        'Next point to pass through',
        2,
        ['Degree', 'Knots', 'StartTangent', 'EndTangent', 'Close'],
        (p) => (p.length >= 2 ? [look(drawn(p))] : []),
        async (word, sofar) => {
          if (word === 'Close') {
            how.closed = true;
            return true;
          }
          if (word === 'Degree') how.degree = Math.round(await ui.number('Degree', how.degree, { min: 1, max: 11 }));
          else if (word === 'Knots') how.spacing = await ui.choice('Knots spaced by', ['Chord', 'Uniform', 'SqrtChord'] as const, how.spacing);
          else {
            const at = (word === 'StartTangent' ? sofar[0] : sofar[sofar.length - 1]) ?? null;
            if (!at) throw new Error('Give the first point before a direction at an end.');
            const to = await needPoint(ui, word === 'StartTangent' ? 'The way it sets out (a point ahead of its start)' : 'The way it goes on (a point ahead of its end)', { from: at });
            how[word === 'StartTangent' ? 'start' : 'end'] = sub(to, at);
          }
          return false;
        },
      );
      if (pts.length < 2) throw new Error('Two points at least.');
      ui.add([curveObj(ui, drawn(pts))]);
    },
  },
  {
    name: 'Circle',
    group: 'Curve',
    help: 'A circle by centre and radius, flat on the view’s plane (z up).',
    async run(ui) {
      const c = await needPoint(ui, 'Centre of circle');
      const e = await needPoint(ui, 'Radius (or a point on the circle)', { from: c, preview: (p) => [look(circle(c, [0, 0, 1], Math.max(1e-6, dist(c, p))))] });
      ui.add([curveObj(ui, circle(c, [0, 0, 1], dist(c, e)))]);
    },
  },
  {
    name: 'Arc',
    group: 'Curve',
    help: 'An arc through three points: start, end, and a point on it.',
    async run(ui) {
      const a = await needPoint(ui, 'Start of arc');
      const b = await needPoint(ui, 'End of arc', { from: a, preview: (p) => [lineLook(a, p)] });
      const arcThrough = (m: Vec3) => {
        const c = circleThrough(a, m, b);
        if (!c) return null;
        const x = unit(sub(a, c.center));
        const y = unit(cross(c.normal, x));
        const ang = (p: Vec3) => Math.atan2(dot(sub(p, c.center), y), dot(sub(p, c.center), x));
        let end = ang(b);
        let mid = ang(m);
        if (end <= 0) end += 2 * Math.PI;
        if (mid <= 0) mid += 2 * Math.PI;
        return mid < end ? arc(c.center, x, y, c.radius, 0, end) : arc(c.center, scale(x, 1), scale(y, -1), c.radius, 0, 2 * Math.PI - end);
      };
      const m = await needPoint(ui, 'A point on the arc', { preview: (p) => (arcThrough(p) ? [look(arcThrough(p) as NurbsCurve)] : []) });
      const made = arcThrough(m);
      if (!made) throw new Error('The three points lie in a line.');
      ui.add([curveObj(ui, made)]);
    },
  },
  {
    name: 'Rectangle',
    aliases: ['Rect'],
    group: 'Curve',
    help: 'A rectangle by two corners.',
    async run(ui) {
      const a = await needPoint(ui, 'First corner');
      const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [look(rectangle(a, p))] });
      ui.add([curveObj(ui, rectangle(a, b))]);
    },
  },
  {
    name: 'Polygon',
    group: 'Curve',
    help: 'A regular polygon by centre and corner.',
    async run(ui) {
      const n = Math.round(await ui.number('Number of sides', 6, { min: 3, max: 64 }));
      const c = await needPoint(ui, 'Centre of polygon');
      const e = await needPoint(ui, 'Corner of polygon', { from: c, preview: (p) => [look(polygon(c, dist(c, p), n))] });
      ui.add([curveObj(ui, polygon(c, dist(c, e), n))]);
    },
  },
  {
    name: 'Helix',
    group: 'Curve',
    help: 'A helix by base, radius, pitch and turns.',
    async run(ui) {
      const c = await needPoint(ui, 'Base of helix');
      const r = await ui.number('Radius', 5, { min: 0.001 });
      const pitch = await ui.number('Pitch (rise a turn)', 2, { min: 0.001 });
      const turns = await ui.number('Turns', 5, { min: 0.1, max: 500 });
      ui.add([curveObj(ui, helix(c, r, pitch, turns))]);
    },
  },
  {
    name: 'Offset',
    group: 'Curve',
    help: 'A copy of a flat curve at a distance (approximated through points).',
    async run(ui) {
      const [o] = await ui.objects('Curve to offset', ['curve'], { min: 1, max: 1 });
      const c = o?.curve as NurbsCurve;
      const d = await ui.number('Distance (minus for the other side)', 1);
      const us = divideByLength(c, Math.max(24, c.points.length * 6));
      const pts = us.map((u) => {
        const [p, t] = [curvePoint(c, u), unit(sub(curvePoint(c, Math.min(curveDomain(c)[1], u + 1e-4)), curvePoint(c, Math.max(curveDomain(c)[0], u - 1e-4))))];
        const n = unit(cross(t, [0, 0, 1]));
        return add(p, scale(n, d));
      });
      ui.add([curveObj(ui, c.degree === 1 && c.points.length <= 64 ? polyline(pts) : interpolate(pts, 3))]);
    },
  },
  {
    name: 'Rebuild',
    group: 'Curve',
    help: 'Rebuilds curves or surfaces with a set number of control points and a degree; EachWay gives surfaces numbers of their own along u and v. With DeleteInput=No the originals stay.',
    async run(ui) {
      const flags = { DeleteInput: true };
      const objs = await objectsWith(ui, 'Curves or surfaces to rebuild', ['curve', 'surface'], flags, { min: 1 });
      let n: number | 'EachWay' = await ui.numberOr('Control points', 10, ['EachWay'] as const, { min: 2, max: 1000 });
      let nv = 0;
      if (n === 'EachWay') {
        n = await ui.number('Control points along u', 10, { min: 2, max: 1000 });
        nv = Math.round(await ui.number('Control points along v', 10, { min: 2, max: 1000 }));
      }
      const nu = Math.round(n);
      const degree = Math.round(await ui.number('Degree', 3, { min: 1, max: 11 }));
      const dv = nv ? Math.round(await ui.number('Degree along v', degree, { min: 1, max: 11 })) : degree;
      const made = objs.map((o) =>
        o.curve
          ? { ...o, curve: rebuildCurve(o.curve, Math.max(nu, degree + 1), degree) }
          : o.surface
            ? { ...o, surface: rebuildSurface(o.surface, Math.max(nu, degree + 1), Math.max(nv || nu, dv + 1), degree, dv) }
            : o,
      );
      if (flags.DeleteInput) ui.replace(objs, made);
      else ui.add(made.map((o) => ({ ...o, id: make(o.kind, o.layer, {}).id })));
    },
  },
  {
    name: 'Split',
    group: 'Trim',
    help: 'Cuts objects into pieces with cutting curves, surfaces or polysurfaces and keeps every piece. Point splits curves at points instead (as Enter does), and Isocurve cuts untrimmed surfaces along their own u or v lines, through points clicked on them.',
    async run(ui) {
      const targets = await ui.objects('Objects to split', ['curve', 'surface', 'brep'], { min: 1 });
      let way: 'Point' | 'Isocurve' | null = null;
      const cutters = await ui.objects('Cutting objects', ['curve', 'surface', 'brep'], {
        min: 0,
        words: ['Point', 'Isocurve'],
        said: (w) => {
          way = w as 'Point' | 'Isocurve';
          return true;
        },
      });
      if ((way as string | null) === 'Isocurve') {
        const surfaces = targets.filter((t) => t.surface);
        if (!surfaces.length) throw new Error('Only untrimmed surfaces are cut along their own lines; ExtractSrf and Untrim make them of the faces of polysurfaces.');
        let direction: 'U' | 'V' | 'Both' = 'Both';
        for (const o of surfaces) {
          let pieces = [o.surface as NurbsSurface];
          for (;;) {
            const p: Vec3 | 'U' | 'V' | 'Both' | null = await ui.pointOr(`Point to cut through (Direction=${direction}; Enter when done)`, ['U', 'V', 'Both'] as const, { optional: true, from: null });
            if (!p) break;
            if (typeof p === 'string') {
              direction = p;
              continue;
            }
            // The piece the point lies on is cut: along u means at one v.
            const off = (q: NurbsSurface) => dist(surfacePoint(q, ...surfaceClosest(q, p)), p);
            const at = pieces.reduce((best, q, k) => (off(q) < off(pieces[best] as NurbsSurface) - 1e-9 ? k : best), 0);
            const piece = pieces[at] as NurbsSurface;
            const [u, v] = surfaceClosest(piece, p);
            const inside = (x: number, [a, b]: [number, number]) => x > a + 1e-9 * (b - a) && x < b - 1e-9 * (b - a);
            let cut = [piece];
            if (direction !== 'V' && inside(v, surfaceDomainV(piece))) cut = cut.flatMap((q) => splitSurface(q, 'v', v));
            if (direction !== 'U' && inside(u, surfaceDomainU(piece))) cut = cut.flatMap((q) => splitSurface(q, 'u', u));
            if (cut.length === 1) ui.message('That point lies on an edge: nothing is cut there.');
            pieces = pieces.flatMap((q, k) => (k === at ? cut : [q]));
          }
          if (pieces.length > 1)
            ui.replace(
              [o],
              pieces.map((q, k) => (k ? { ...surfObj(ui, q, o.name), layer: o.layer } : { ...o, surface: q })),
            );
        }
        return;
      }
      if (!cutters.length) {
        for (const o of targets.filter((t) => t.curve)) {
          const c = o.curve as NurbsCurve;
          const p = await needPoint(ui, 'Point to split at');
          const [l, r] = splitCurve(c, closestParam(c, p));
          ui.replace([o], [{ ...o, curve: l }, curveObj(ui, r, o.name)]);
        }
        return;
      }
      for (const t of targets) {
        const out = await ui.busy('Splitting…', occt<Cut>('split', cutArgs(ui, t, cutters)));
        ui.replace([t], fromCut(t, out));
        ui.message(`Split into ${out.curves.length + out.shapes.length} pieces.`);
      }
    },
  },
  {
    name: 'Explode',
    group: 'Trim',
    help: 'Breaks polylines into their lines and polysurfaces into their surfaces.',
    async run(ui) {
      const objs = await ui.objects('Polylines or polysurfaces to break apart', ['curve', 'brep'], { min: 1 });
      for (const o of objs) {
        if (o.curve) {
          const c = o.curve;
          if (c.degree !== 1 || c.points.length < 3) continue;
          ui.replace(
            [o],
            c.points.slice(1).map((p, i) => curveObj(ui, line(c.points[i] as Vec3, p as Vec3))),
          );
        } else if (o.brep) {
          const faces = await ui.busy('Taking it apart…', occt<OcShape[]>('explode', { brep: o.brep.brep }));
          if (faces.length > 1) ui.replace([o], fromCut(o, { curves: [], shapes: faces }));
        }
      }
    },
  },
  {
    name: 'Dir',
    aliases: ['Flip', 'Reverse'],
    group: 'Curve',
    help: 'Turns curves round (start becomes end).',
    async run(ui) {
      const objs = await ui.objects('Curves to turn round', ['curve'], { min: 1 });
      ui.replace(
        objs,
        objs.map((o) => ({ ...o, curve: reverseCurve(o.curve as NurbsCurve) })),
      );
    },
  },

  /* ----------------------------------------------------------- surfaces -- */
  {
    name: 'Loft',
    group: 'Surface',
    help: 'A surface through curves, in the order picked.',
    async run(ui) {
      const objs = await ui.objects('Curves to loft through, in order', ['curve'], { min: 2 });
      const style = await ui.choice('Style', ['Smooth', 'Straight'] as const, 'Smooth');
      ui.add([
        surfObj(
          ui,
          loft(
            objs.map((o) => o.curve as NurbsCurve),
            3,
            style === 'Straight',
          ),
        ),
      ]);
    },
  },
  {
    name: 'Revolve',
    group: 'Surface',
    help: 'A curve turned round an axis.',
    async run(ui) {
      const [o] = await ui.objects('Curve to revolve', ['curve'], { min: 1, max: 1 });
      const a = await needPoint(ui, 'Start of axis');
      const b = await needPoint(ui, 'End of axis', { from: a, preview: (p) => [lineLook(a, p)] });
      const angle = await ui.number('Angle (degrees)', 360, { min: 1, max: 360 });
      ui.add([surfObj(ui, revolve(o?.curve as NurbsCurve, a, sub(b, a), (angle * Math.PI) / 180))]);
    },
  },
  {
    name: 'ExtrudeCrv',
    aliases: ['Extrude'],
    group: 'Surface',
    help: 'A curve pulled straight up (or along two points).',
    async run(ui) {
      const objs = await ui.objects('Curves to extrude', ['curve'], { min: 1 });
      const h = await ui.number('Height (along z)', 5);
      ui.add(objs.map((o) => surfObj(ui, extrude(o.curve as NurbsCurve, [0, 0, h]))));
    },
  },
  {
    name: 'Sweep1',
    group: 'Surface',
    help: 'A profile carried along one rail.',
    async run(ui) {
      const [rail] = await ui.objects('Rail', ['curve'], { min: 1, max: 1 });
      const sections = await ui.objects('Cross-section curves', ['curve'], { min: 1 });
      ui.add([
        surfObj(
          ui,
          sweepAlong(
            rail?.curve as NurbsCurve,
            sections.map((o) => o.curve as NurbsCurve),
          ),
        ),
      ]);
    },
  },
  {
    name: 'Sweep2',
    group: 'Surface',
    help: 'A profile carried along two rails, stretched to span them.',
    async run(ui) {
      const rails = await ui.objects('The two rails', ['curve'], { min: 2, max: 2 });
      const sections = await ui.objects('Cross-section curves (from one rail to the other)', ['curve'], { min: 1 });
      ui.add([
        surfObj(
          ui,
          sweepBetween(
            rails[0]?.curve as NurbsCurve,
            rails[1]?.curve as NurbsCurve,
            sections.map((o) => o.curve as NurbsCurve),
          ),
        ),
      ]);
    },
  },
  {
    name: 'EdgeSrf',
    group: 'Surface',
    help: 'A surface from two, three or four edge curves.',
    async run(ui) {
      const objs = await ui.objects('Two to four edge curves', ['curve'], { min: 2, max: 4 });
      ui.add([surfObj(ui, edgeSurface(objs.map((o) => o.curve as NurbsCurve)))]);
    },
  },
  {
    name: 'SrfPt',
    group: 'Surface',
    help: 'A surface from three or four corner points.',
    async run(ui) {
      const a = await needPoint(ui, 'First corner');
      const b = await needPoint(ui, 'Second corner', { from: a, preview: (p) => [lineLook(a, p)] });
      const c = await needPoint(ui, 'Third corner', { from: b, preview: (p) => [{ lines: [[a, b, p, a]], mesh: null, points: [] }] });
      const d = (await ui.point('Fourth corner (Enter for a triangle)', { from: c, optional: true })) ?? c;
      ui.add([surfObj(ui, planeSurface(a, b, c, d))]);
    },
  },
  {
    name: 'PlanarSrf',
    group: 'Surface',
    help: 'Fills flat closed curves with flat surfaces.',
    async run(ui) {
      const objs = await ui.objects('Flat closed curves', ['curve'], { min: 1 });
      for (const o of objs) {
        const pts = curvePolyline(o.curve as NurbsCurve, 24);
        const shape = await ui.busy('Filling the curve…', occt<OcShape>('planar', { points: pts.slice(0, -1) }));
        ui.add([brepObj(ui, shape)]);
      }
    },
  },

  /* ------------------------------------------------------------- solids -- */
  {
    name: 'Box',
    group: 'Solid',
    help: 'A box by two corners and a height.',
    async run(ui) {
      const a = await needPoint(ui, 'First corner of base');
      const b = await needPoint(ui, 'Other corner of base', { from: a, preview: (p) => [look(rectangle(a, p))] });
      const h = await ui.number('Height', Math.max(1, Math.abs(b[0] - a[0])));
      const [min, max] = box3(a, [b[0], b[1], a[2] + h]);
      ui.add([brepObj(ui, await ui.busy('Making the box…', occt<OcShape>('box', { min, max })))]);
    },
  },
  {
    name: 'Sphere',
    group: 'Solid',
    help: 'A sphere by centre and radius.',
    async run(ui) {
      const c = await needPoint(ui, 'Centre of sphere');
      const e = await needPoint(ui, 'Radius', { from: c, preview: (p) => [look(circle(c, [0, 0, 1], Math.max(1e-6, dist(c, p))))] });
      ui.add([brepObj(ui, await ui.busy('Making the sphere…', occt<OcShape>('sphere', { center: c, radius: dist(c, e) })))]);
    },
  },
  {
    name: 'Cylinder',
    group: 'Solid',
    help: 'A cylinder by base centre, radius and height.',
    async run(ui) {
      const c = await needPoint(ui, 'Centre of base');
      const e = await needPoint(ui, 'Radius', { from: c, preview: (p) => [look(circle(c, [0, 0, 1], Math.max(1e-6, dist(c, p))))] });
      const h = await ui.number('Height', dist(c, e) * 2);
      ui.add([brepObj(ui, await ui.busy('Making the cylinder…', occt<OcShape>('cylinder', { base: c, radius: dist(c, e), height: h, axis: [0, 0, 1] })))]);
    },
  },
  {
    name: 'Cone',
    group: 'Solid',
    help: 'A cone (or a cut cone) by base, radius and height.',
    async run(ui) {
      const c = await needPoint(ui, 'Centre of base');
      const e = await needPoint(ui, 'Base radius', { from: c, preview: (p) => [look(circle(c, [0, 0, 1], Math.max(1e-6, dist(c, p))))] });
      const h = await ui.number('Height', dist(c, e) * 2);
      const top = await ui.number('Top radius (0 for a point)', 0, { min: 0 });
      ui.add([brepObj(ui, await ui.busy('Making the cone…', occt<OcShape>('cone', { base: c, radius: dist(c, e), height: h, topRadius: top, axis: [0, 0, 1] })))]);
    },
  },
  {
    name: 'Torus',
    group: 'Solid',
    help: 'A torus by centre and two radii.',
    async run(ui) {
      const c = await needPoint(ui, 'Centre of torus');
      const e = await needPoint(ui, 'Radius to the middle of the tube', { from: c, preview: (p) => [look(circle(c, [0, 0, 1], Math.max(1e-6, dist(c, p))))] });
      const r = await ui.number('Tube radius', dist(c, e) / 4, { min: 0.001 });
      ui.add([brepObj(ui, await ui.busy('Making the torus…', occt<OcShape>('torus', { center: c, major: dist(c, e), minor: r })))]);
    },
  },
  {
    name: 'FilletEdge',
    group: 'Solid',
    help: 'Rounds edges of a solid or polysurface: click them, or type all.',
    async run(ui) {
      const { object, edges } = await ui.edges('Edges to round (click them, or type their numbers or all; Enter when done)');
      const r = await ui.number('Radius', 0.5, { min: 0.0001 });
      const out = await ui.busy('Rounding the edges…', occt<OcShape>('fillet', { brep: object.brep?.brep, radius: r, edges }));
      ui.replace([object], [{ ...object, brep: out }]);
    },
  },
  {
    name: 'ChamferEdge',
    group: 'Solid',
    help: 'Bevels edges of a solid or polysurface: click them, or type all.',
    async run(ui) {
      const { object, edges } = await ui.edges('Edges to bevel (click them, or type their numbers or all; Enter when done)');
      const d = await ui.number('Distance', 0.5, { min: 0.0001 });
      const out = await ui.busy('Bevelling the edges…', occt<OcShape>('chamfer', { brep: object.brep?.brep, distance: d, edges }));
      ui.replace([object], [{ ...object, brep: out }]);
    },
  },
  {
    name: 'Shell',
    group: 'Solid',
    help: 'Hollows a solid, leaving walls of a thickness and one face open.',
    async run(ui) {
      const [o] = await ui.objects('Solid to hollow', ['brep'], { min: 1, max: 1 });
      const t = await ui.number('Wall thickness (minus for outwards)', 0.2);
      const face = Math.round(await ui.number('Face to leave open (number)', 0, { min: 0 }));
      const out = await ui.busy('Hollowing…', occt<OcShape>('shell', { brep: o?.brep?.brep, thickness: t, faces: [face] }));
      ui.replace([o as ModelObject], [{ ...(o as ModelObject), brep: out }]);
    },
  },
  {
    name: 'MakeSolid',
    aliases: ['Join', 'Cap'],
    group: 'Solid',
    help: 'Joins surfaces into one polysurface, closed into a solid when they enclose a volume.',
    async run(ui) {
      const objs = await ui.objects('Surfaces to join', ['surface'], { min: 1 });
      const out = await ui.busy(
        'Joining…',
        surfacesToBrep(
          objs.map((o) => o.surface as NurbsSurface),
          true,
        ),
      );
      ui.replace(objs, [brepObj(ui, out)]);
      ui.message(out.solid ? `A closed solid, ${out.volume.toFixed(3)} cubic units.` : 'Joined, but they do not close a volume.');
    },
  },

  /* --------------------------------------------------------------- SubD -- */
  {
    name: 'SubDBox',
    group: 'SubD',
    help: 'A SubD box: a cage smoothed into a rounded shape.',
    async run(ui) {
      const a = await needPoint(ui, 'First corner of base');
      const b = await needPoint(ui, 'Other corner of base', { from: a, preview: (p) => [look(rectangle(a, p))] });
      const h = await ui.number('Height', Math.max(1, Math.abs(b[0] - a[0])));
      const n = Math.round(await ui.number('Divisions a side', 2, { min: 1, max: 8 }));
      const [min, max] = box3(a, [b[0], b[1], a[2] + h]);
      ui.add([make('subd', ui.layer(), { subd: { cage: boxCage(min, max, n), level: 3 }, material: DEFAULT_MATERIAL })]);
    },
  },
  {
    name: 'SubDPlane',
    group: 'SubD',
    help: 'A flat SubD sheet to pull into shape (with points on).',
    async run(ui) {
      const a = await needPoint(ui, 'First corner');
      const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [look(rectangle(a, p))] });
      const [min, max] = box3(a, b);
      ui.add([make('subd', ui.layer(), { subd: { cage: planeCage(min, max, 4, 4), level: 3 }, material: DEFAULT_MATERIAL })]);
    },
  },
  {
    name: 'SubDSmooth',
    group: 'SubD',
    help: 'Sets how smooth SubDs are drawn and saved (levels of subdivision).',
    async run(ui) {
      const objs = await ui.objects('SubDs', ['subd'], { min: 1 });
      const level = Math.round(await ui.number('Level', 3, { min: 0, max: 5 }));
      ui.replace(
        objs,
        objs.map((o) => ({ ...o, subd: { ...(o.subd as NonNullable<ModelObject['subd']>), level } })),
      );
    },
  },
  {
    name: 'MoveCagePoint',
    aliases: ['EditPt'],
    group: 'SubD',
    help: 'Moves one point of a SubD cage (the nearest to where you click).',
    async run(ui) {
      const [o] = await ui.objects('SubD to edit', ['subd'], { min: 1, max: 1 });
      const sd = o?.subd as NonNullable<ModelObject['subd']>;
      const from = await needPoint(ui, 'Cage point to move');
      let best = 0;
      sd.cage.vertices.forEach((v, i) => {
        if (dist(v, from) < dist(sd.cage.vertices[best] as Vec3, from)) best = i;
      });
      const start = sd.cage.vertices[best] as Vec3;
      const to = await needPoint(ui, 'Where to', { from: start, preview: (p) => [lineLook(start, p)] });
      const vertices = sd.cage.vertices.map((v, i) => (i === best ? to : v));
      ui.replace([o as ModelObject], [{ ...(o as ModelObject), subd: { ...sd, cage: { ...sd.cage, vertices } } }]);
    },
  },
  {
    name: 'Mesh',
    group: 'SubD',
    help: 'Makes meshes of surfaces, solids and SubDs.',
    async run(ui) {
      const objs = await ui.objects('Objects to mesh', ['surface', 'brep', 'subd'], { min: 1 });
      ui.add(
        objs.flatMap((o) => {
          const m = lookOf(o).mesh;
          return m ? [make('mesh', ui.layer(), { mesh: { positions: Array.from(m.positions), indices: Array.from(m.indices) } }, o.name)] : [];
        }),
      );
    },
  },

  /* ---------------------------------------------------------- transform -- */
  {
    name: 'Move',
    aliases: ['M'],
    group: 'Transform',
    help: 'Moves objects from one point to another.',
    async run(ui) {
      const objs = await ui.objects('Objects to move', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const a = await needPoint(ui, 'Point to move from');
      const b = await needPoint(ui, 'Point to move to', { from: a, preview: (p) => [lineLook(a, p)] });
      await transform(ui, objs, translation(sub(b, a)), false);
    },
  },
  {
    name: 'Copy',
    aliases: ['Co'],
    group: 'Transform',
    help: 'Copies objects from one point to others (Enter stops).',
    async run(ui) {
      const objs = await ui.objects('Objects to copy', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const a = await needPoint(ui, 'Point to copy from');
      for (;;) {
        const b = await ui.point('Point to copy to (Enter when done)', { from: a, optional: true, preview: (p) => [lineLook(a, p)] });
        if (!b) break;
        await transform(ui, objs, translation(sub(b, a)), true);
      }
    },
  },
  {
    name: 'Rotate',
    aliases: ['Ro'],
    group: 'Transform',
    help: 'Turns objects about a point, round the z axis.',
    async run(ui) {
      const objs = await ui.objects('Objects to rotate', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const c = await needPoint(ui, 'Centre of rotation');
      const angle = await ui.number('Angle (degrees, anticlockwise)', 90);
      const copy = (await ui.choice('Copy?', ['No', 'Yes'] as const, 'No')) === 'Yes';
      await transform(ui, objs, rotation(c, [0, 0, 1], (angle * Math.PI) / 180), copy);
    },
  },
  {
    name: 'Scale',
    aliases: ['Sc'],
    group: 'Transform',
    help: 'Scales objects about a point.',
    async run(ui) {
      const objs = await ui.objects('Objects to scale', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const c = await needPoint(ui, 'Origin point');
      const k = await ui.number('Scale factor', 2, { min: 1e-6 });
      await transform(ui, objs, scaling(c, k), false);
    },
  },
  {
    name: 'Mirror',
    aliases: ['Mi'],
    group: 'Transform',
    help: 'Mirrors objects across a line in the view’s plane (a copy).',
    async run(ui) {
      const objs = await ui.objects('Objects to mirror', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const a = await needPoint(ui, 'Start of mirror line');
      const b = await needPoint(ui, 'End of mirror line', { from: a, preview: (p) => [lineLook(a, p)] });
      const n = unit(cross(sub(b, a), [0, 0, 1]));
      await transform(ui, objs, mirror(a, n), true);
    },
  },
  {
    name: 'ArrayLinear',
    group: 'Transform',
    help: 'Copies in a row: a number of them, spaced between two points.',
    async run(ui) {
      const objs = await ui.objects('Objects to array', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const n = Math.round(await ui.number('Number of items (with the original)', 4, { min: 2, max: 500 }));
      const a = await needPoint(ui, 'First reference point');
      const b = await needPoint(ui, 'Second reference point (the spacing)', { from: a, preview: (p) => [lineLook(a, p)] });
      for (let i = 1; i < n; i++) await transform(ui, objs, translation(scale(sub(b, a), i)), true);
    },
  },
  {
    name: 'ArrayPolar',
    group: 'Transform',
    help: 'Copies round a centre.',
    async run(ui) {
      const objs = await ui.objects('Objects to array', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const c = await needPoint(ui, 'Centre of the array');
      const n = Math.round(await ui.number('Number of items (with the original)', 6, { min: 2, max: 500 }));
      const total = await ui.number('Angle to fill (degrees)', 360, { min: 1, max: 360 });
      const step = (total >= 360 ? 360 / n : total / (n - 1)) * (Math.PI / 180);
      for (let i = 1; i < n; i++) await transform(ui, objs, rotation(c, [0, 0, 1], step * i), true);
    },
  },

  /* -------------------------------------------------------------- edit -- */
  { name: 'Undo', group: 'Edit', help: 'Undoes the last change.', run: async (ui) => ui.undo() },
  { name: 'Redo', group: 'Edit', help: 'Does the undone change again.', run: async (ui) => ui.redo() },
  {
    name: 'Delete',
    aliases: ['Del'],
    group: 'Edit',
    help: 'Removes objects.',
    async run(ui) {
      ui.remove(await ui.objects('Objects to delete', ALL_KINDS, { min: 1 }));
    },
  },
  { name: 'SelAll', group: 'Edit', help: 'Selects everything.', run: async (ui) => ui.select(ui.all().map((o) => o.id)) },
  { name: 'SelNone', group: 'Edit', help: 'Selects nothing.', run: async (ui) => ui.select([]) },
  {
    name: 'Hide',
    group: 'Edit',
    help: 'Hides objects (Show brings them back).',
    async run(ui) {
      const objs = await ui.objects('Objects to hide', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      ui.replace(
        objs,
        objs.map((o) => ({ ...o, hidden: true })),
      );
    },
  },
  {
    name: 'Show',
    group: 'Edit',
    help: 'Shows hidden objects.',
    run: async (ui) =>
      ui.replace(
        ui.all().filter((o) => o.hidden),
        ui
          .all()
          .filter((o) => o.hidden)
          .map((o) => ({ ...o, hidden: false })),
      ),
  },
  {
    name: 'Lock',
    group: 'Edit',
    help: 'Locks objects so they cannot be picked.',
    async run(ui) {
      const objs = await ui.objects('Objects to lock', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      ui.replace(
        objs,
        objs.map((o) => ({ ...o, locked: true })),
      );
    },
  },
  {
    name: 'Unlock',
    group: 'Edit',
    help: 'Unlocks locked objects.',
    run: async (ui) =>
      ui.replace(
        ui.all().filter((o) => o.locked),
        ui
          .all()
          .filter((o) => o.locked)
          .map((o) => ({ ...o, locked: false })),
      ),
  },
  {
    name: 'PointsOn',
    aliases: ['F10'],
    group: 'Edit',
    help: 'Shows the control points of the selection, to be picked and moved one by one; they stay shown when the selection changes.',
    run: async (ui) => {
      const chosen = ui.selection();
      // Edit points give way to control points.
      const edit = chosen.filter((o) => o.editPts);
      if (edit.length)
        ui.replace(
          edit,
          edit.map(({ editPts: _, ...o }) => o),
        );
      ui.pointsFor([...new Set([...ui.pointsFor(), ...chosen.map((o) => o.id)])]);
      ui.setPoints(true);
      if (edit.length) ui.select(chosen.map((o) => o.id));
    },
  },
  {
    name: 'PointsOff',
    aliases: ['F11'],
    group: 'Edit',
    help: 'Hides control points and edit points, and lets go of any that were picked.',
    run: async (ui) => {
      ui.pointsFor([]);
      ui.grips([]);
      ui.hiddenGrips([]);
      ui.setPoints(false);
    },
  },

  /* -------------------------------------------------------------- view -- */
  { name: 'ZoomExtents', aliases: ['ZE', 'Zoom'], group: 'View', help: 'Fits everything in the views.', run: async (ui) => ui.zoomExtents() },
  { name: '4View', group: 'View', help: 'Shows all four views.', run: async (ui) => ui.maximise(null) },
  ...(['Top', 'Front', 'Right', 'Perspective'] as const).map((v, i): Command => ({ name: v, group: 'View', help: `Shows the ${v} view alone.`, run: async (ui) => ui.maximise(i) })),
  ...(['Wireframe', 'Shaded', 'Rendered', 'Ghosted', 'XRay'] as const).map((m): Command => ({ name: m, group: 'View', help: `${m} display.`, run: async (ui) => ui.setDisplay(m.toLowerCase()) })),

  /* ----------------------------------------------------------- analyze -- */
  {
    name: 'Distance',
    group: 'Analyze',
    help: 'The distance between two points.',
    async run(ui) {
      const a = await needPoint(ui, 'First point');
      const b = await needPoint(ui, 'Second point', { from: a, preview: (p) => [lineLook(a, p)] });
      const d = sub(b, a);
      ui.message(`Distance ${dist(a, b).toFixed(4)}  (Δx ${d[0].toFixed(4)}, Δy ${d[1].toFixed(4)}, Δz ${d[2].toFixed(4)})`);
    },
  },
  {
    name: 'Length',
    group: 'Analyze',
    help: 'The length of curves.',
    async run(ui) {
      const objs = await ui.objects('Curves to measure', ['curve'], { min: 1 });
      const total = objs.reduce((s, o) => s + curveLength(o.curve as NurbsCurve), 0);
      ui.message(`Length ${total.toFixed(4)}${objs.length > 1 ? ` (${objs.length} curves)` : ''}`);
    },
  },
  {
    name: 'Volume',
    aliases: ['Area'],
    group: 'Analyze',
    help: 'The volume and surface area of solids.',
    async run(ui) {
      const objs = await ui.objects('Solids or surfaces', ['brep', 'surface'], { min: 1 });
      let v = 0;
      let a = 0;
      for (const o of objs) {
        const b = await toBrep(o);
        v += b.volume;
        a += b.area;
      }
      ui.message(`Volume ${v.toFixed(4)}, area ${a.toFixed(4)}`);
    },
  },
  {
    name: 'CurvatureGraph',
    group: 'Analyze',
    help: 'Shows how a curve bends, as hairs along it (kept as lines).',
    async run(ui) {
      const [o] = await ui.objects('Curve', ['curve'], { min: 1, max: 1 });
      const c = o?.curve as NurbsCurve;
      const us = divideByLength(c, 80);
      const k = us.map((u) => curvature(c, u));
      const most = Math.max(...k.map((v) => Math.hypot(...v)), 1e-9);
      const lenScale = (curveLength(c) * 0.15) / most;
      const tips = us.map((u, i) => sub(curvePoint(c, u), scale(k[i] as Vec3, lenScale)));
      const hairs = us.filter((_, i) => i % 2 === 0).map((u, i) => curveObj(ui, line(curvePoint(c, u), tips[i * 2] as Vec3), 'Curvature'));
      ui.add([...hairs, curveObj(ui, polyline(tips), 'Curvature graph')]);
    },
  },
  {
    name: 'What',
    group: 'Analyze',
    help: 'Describes the selected objects.',
    async run(ui) {
      const objs = await ui.objects('Objects to describe', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      for (const o of objs) {
        const what = o.curve
          ? `degree ${o.curve.degree}, ${o.curve.points.length} control points, length ${curveLength(o.curve).toFixed(3)}${dist(...curveEnds(o.curve)) < 1e-9 ? ', closed' : ''}`
          : o.surface
            ? `degree ${o.surface.degreeU} × ${o.surface.degreeV}, ${o.surface.points.length} × ${(o.surface.points[0] as Vec3[]).length} control points`
            : o.brep
              ? `${o.brep.solid ? 'closed solid' : 'open polysurface'}, ${o.brep.mesh.edges.length} edges, volume ${o.brep.volume.toFixed(3)}`
              : o.subd
                ? `${o.subd.cage.faces.length} cage faces, level ${o.subd.level}`
                : o.mesh
                  ? `${o.mesh.indices.length / 3} triangles`
                  : o.point
                    ? `at ${o.point.map((v) => v.toFixed(3)).join(', ')}`
                    : '';
        ui.message(`${o.name || kindName(o)} on layer ${o.layer}: ${what}`);
      }
    },
  },

  /* ------------------------------------------------------------ render -- */
  {
    name: 'Material',
    group: 'Render',
    help: 'Colour, metal and roughness for rendering.',
    async run(ui) {
      const objs = await ui.objects('Objects', ['surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const colour = await ui.text('Colour (#rrggbb)', objs[0]?.material?.colour ?? DEFAULT_MATERIAL.colour);
      const metal = await ui.number('Metal (0 to 1)', objs[0]?.material?.metal ?? 0, { min: 0, max: 1 });
      const rough = await ui.number('Roughness (0 shiny to 1 matt)', objs[0]?.material?.rough ?? 0.55, { min: 0, max: 1 });
      // A texture, a name and the like that the first object's material has are kept.
      ui.setMaterial(objs, { ...objs[0]?.material, colour: /^#[0-9a-f]{6}$/i.test(colour) ? colour : DEFAULT_MATERIAL.colour, metal, rough });
    },
  },
  { name: 'Render', group: 'Render', help: 'Saves a rendered picture of the Perspective view.', run: async (ui) => ui.picture() },
  {
    name: 'Trim',
    group: 'Trim',
    help: 'Cuts away the parts of objects you click, along cutting curves, surfaces or polysurfaces. In a parallel view curves cut as seen; in Perspective a flat curve cuts square to its plane, any other along the construction plane’s z.',
    async run(ui) {
      const cutters = await ui.objects('Cutting objects (curves, surfaces, polysurfaces)', ['curve', 'surface', 'brep'], { min: 1 });
      for (;;) {
        const hit = await ui.pickOn('Click the part to cut away (Enter when done)', ['curve', 'surface', 'brep'], { optional: true });
        if (!hit) return;
        const { object, point } = hit;
        if (!cutters.some((c) => c.id !== object.id)) {
          ui.message('An object cannot cut itself; click another one.');
          continue;
        }
        let out: Cut;
        try {
          out = await ui.busy('Trimming…', occt<Cut>('trim', { ...cutArgs(ui, object, cutters), pick: point }));
        } catch (error) {
          ui.message(error instanceof Error ? error.message : String(error));
          continue;
        }
        const made = fromCut(object, out);
        ui.replace([object], made);
        // A trimmed cutter goes on cutting as what is left of it.
        const at = cutters.findIndex((c) => c.id === object.id);
        if (at >= 0) cutters.splice(at, 1, ...made);
      }
    },
  },
  {
    name: 'BooleanSplit',
    aliases: ['SplitSolid'],
    group: 'Trim',
    help: 'Cuts solids into closed pieces with cutting surfaces, polysurfaces or curves.',
    async run(ui) {
      const targets = await ui.objects('Solids to split', ['brep'], { min: 1 });
      const cutters = await ui.objects('Cutting objects', ['curve', 'surface', 'brep'], { min: 1 });
      for (const t of targets) {
        const out = await ui.busy('Splitting…', occt<OcShape[]>('booleanSplit', cutArgs(ui, t, cutters)));
        ui.replace([t], fromCut(t, { curves: [], shapes: out }));
        ui.message(`Split into ${out.length} pieces.`);
      }
    },
  },
  {
    name: 'Join',
    group: 'Trim',
    help: 'Joins curves end to end into one curve, and surfaces and polysurfaces edge to edge; closed ones become solids.',
    async run(ui) {
      const objs = await ui.objects('Objects to join', ['curve', 'surface', 'brep'], { min: 2 });
      const curves = objs.filter((o) => o.curve);
      const sheets = objs.filter((o) => o.surface || o.brep);
      if (curves.length) {
        const first = curves[0] as ModelObject;
        const joined = joinCurves(
          curves.map((o) => o.curve as NurbsCurve),
          1e-3,
        );
        ui.replace(
          curves,
          joined.map((c) => make('curve', first.layer, { curve: c }, first.name)),
        );
        ui.message(`Joined ${curves.length} curves into ${joined.length}.`);
      }
      if (sheets.length) {
        const first = sheets[0] as ModelObject;
        const out = await ui.busy('Joining…', occt<{ shape: OcShape; naked: number }[]>('join', { items: sheets.map(needRef) }));
        ui.replace(
          sheets,
          out.map((r) => make('brep', first.layer, { brep: r.shape, material: first.material ?? DEFAULT_MATERIAL }, first.name)),
        );
        ui.message(
          out
            .map((r) => (r.shape.solid ? 'a closed polysurface (a solid)' : r.shape.faces === 1 ? 'a surface' : `an open polysurface with ${r.naked} naked edge${r.naked === 1 ? '' : 's'}`))
            .join('; ')
            .replace(/^./, (c) => c.toUpperCase()),
        );
      }
    },
  },
  {
    name: 'ExtractSrf',
    group: 'Trim',
    help: 'Takes faces out of a polysurface as surfaces of their own.',
    async run(ui) {
      const [o] = await ui.objects('Polysurface to take faces from', ['brep'], { min: 1, max: 1 });
      const object = o as ModelObject;
      const faces = await ui.faces('Faces to take out (click them; Enter when done)', object);
      if (!faces.length) return;
      const out = await ui.busy('Taking the faces out…', occt<{ extracted: OcShape[]; rest: OcShape[] }>('extract', { brep: object.brep?.brep, faces }));
      ui.replace([object], fromCut(object, { curves: [], shapes: [...out.rest, ...out.extracted] }));
    },
  },
  {
    name: 'Intersect',
    group: 'Trim',
    help: 'Curves where surfaces and polysurfaces meet, and points where curves cross them or each other.',
    async run(ui) {
      const objs = await ui.objects('Objects to intersect', ['curve', 'surface', 'brep'], { min: 2 });
      const out = await ui.busy('Intersecting…', occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: objs.map(needRef) }));
      ui.add([...out.curves.map((c) => curveObj(ui, c)), ...out.points.map((p) => make('point', ui.layer(), { point: p }))]);
      ui.message(
        out.curves.length || out.points.length
          ? `Found ${out.curves.length} curve${out.curves.length === 1 ? '' : 's'} and ${out.points.length} point${out.points.length === 1 ? '' : 's'}.`
          : 'They do not meet.',
      );
    },
  },
  {
    name: 'Project',
    group: 'Trim',
    help: 'Projects curves and points onto surfaces and polysurfaces: straight along the view you pick in (View), square to the construction plane (CPlaneZ), or along a direction given by two points (Custom). DeleteInput takes the originals away.',
    async run(ui) {
      let gone = false;
      let along: 'View' | 'CPlaneZ' | Vec3 = 'View';
      // Told while the curves are picked, or the surfaces.
      const how = {
        min: 1,
        words: ['DeleteInput', 'View', 'CPlaneZ', 'Custom'],
        state: () => `Direction=${typeof along === 'string' ? along : 'Custom'} DeleteInput=${gone ? 'Yes' : 'No'}`,
        said: async (word: string) => {
          if (word === 'DeleteInput') gone = !gone;
          else if (word !== 'Custom') along = word as 'View' | 'CPlaneZ';
          else {
            const a = await needPoint(ui, 'Start of the direction', { from: null });
            const b = await needPoint(ui, 'End of the direction', { from: a, preview: (p) => [lineLook(a, p)] });
            if (dist(a, b) < 1e-12) throw new Error('The two points of the direction are one.');
            along = unit(sub(b, a));
          }
        },
      };
      const given = await ui.objects('Curves and points to project', ['curve', 'point'], how);
      const targets = await ui.objects('Surfaces and polysurfaces to project onto', ['surface', 'brep'], how);
      const told = along as 'View' | 'CPlaneZ' | Vec3;
      const direction = told === 'View' ? ui.viewDirection() : told === 'CPlaneZ' ? scale(ui.cplane().z, -1) : told;
      const curves = given.filter((o) => o.curve);
      const points = given.flatMap((o) => (o.point ? [o.point] : []));
      const size = ui.modelSize();
      const out = curves.length ? await ui.busy('Projecting…', occt<NurbsCurve[]>('project', { curves: curves.map((o) => o.curve), targets: targets.map(needRef), direction, size })) : [];
      // A point goes to wherever the line through it meets the shapes.
      const landed: Vec3[] = [];
      for (const p of points) {
        const far = size * 2 + 10;
        const through = line(add(p, scale(direction, -far)), add(p, scale(direction, far)));
        for (const t of targets) landed.push(...(await occt<{ points: Vec3[] }>('intersect', { items: [{ curve: through }, needRef(t)] })).points);
      }
      if (!out.length && !landed.length) ui.message('They miss those surfaces that way.');
      ui.add([...out.map((c) => curveObj(ui, c)), ...landed.map((p) => make('point', ui.layer(), { point: p }))]);
      if (gone) ui.remove(given);
    },
  },
  {
    name: 'DupEdge',
    group: 'Trim',
    help: 'Copies edges of polysurfaces and solids as curves.',
    async run(ui) {
      const { object, edges } = await ui.edges('Edges to copy (click them, or type all; Enter when done)');
      const all = edges.length ? edges : (object.brep?.mesh.edgeIds ?? object.brep?.mesh.edges.map((_, i) => i) ?? []);
      const out = await ui.busy('Copying the edges…', occt<NurbsCurve[]>('edgeCurves', { brep: object.brep?.brep, edges: [...new Set(all)] }));
      ui.add(out.map((c) => curveObj(ui, c)));
    },
  },
  {
    name: 'DupBorder',
    group: 'Trim',
    help: 'Copies the open edges of surfaces and polysurfaces as curves.',
    async run(ui) {
      const objs = await ui.objects('Surfaces and polysurfaces', ['surface', 'brep'], { min: 1 });
      for (const o of objs) {
        const b = await ui.busy('Finding the border…', toBrep(o));
        const out = await occt<NurbsCurve[]>('borders', { brep: b.brep });
        if (!out.length) ui.message(`${kindName(o)} is closed: it has no border.`);
        ui.add(out.map((c) => curveObj(ui, c)));
      }
    },
  },
  {
    name: 'Cap',
    group: 'Trim',
    help: 'Fills the flat openings of polysurfaces, closing them into solids where it can.',
    async run(ui) {
      const objs = await ui.objects('Polysurfaces to cap', ['brep'], { min: 1 });
      for (const o of objs) {
        const out = await ui.busy('Capping…', occt<{ shapes: OcShape[]; capped: number; skipped: number }>('cap', { brep: o.brep?.brep }));
        ui.replace([o], fromCut(o, { curves: [], shapes: out.shapes }));
        ui.message(`Capped ${out.capped} opening${out.capped === 1 ? '' : 's'}${out.skipped ? `; ${out.skipped} were not flat` : ''}${out.shapes.some((s) => s.solid) ? ', making a solid' : ''}.`);
      }
    },
  },
  {
    name: 'Fillet',
    group: 'Curve',
    help: 'Rounds the corner between two curves with an arc, cutting them back (or lengthening lines) to meet it.',
    async run(ui) {
      filletRadius = await ui.number('Radius (0 for a sharp corner)', filletRadius, { min: 0 });
      const first = await ui.pickOn('First curve, clicked on the part to keep', ['curve']);
      const second = await ui.pickOn('Second curve, clicked on the part to keep', ['curve']);
      if (!first || !second) return;
      if (first.object.id === second.object.id) throw new Error('Pick two different curves.');
      const out = curveFillet(first.object.curve as NurbsCurve, first.point, second.object.curve as NurbsCurve, second.point, filletRadius);
      ui.replace([first.object, second.object], [{ ...first.object, curve: out.a }, ...(out.arc ? [curveObj(ui, out.arc)] : []), { ...second.object, curve: out.b }]);
    },
  },
];
