/**
 * More of Rhino's commands that the app can do properly with what it has: looking (the view's
 * lens and where it looks), what lies in front of what among flat things, a few transforms and
 * surfaces, flat regions, mesh outlines, and how a hull floats.
 */
import {
  add,
  cross,
  curvePolyline,
  dist,
  dot,
  interpolate,
  joinCurves,
  type NurbsCurve,
  planeSurface,
  scale,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { refreshHistory } from '../../lib/nurbs/history';
import { nakedRings, polyOf, toMeshData } from '../../lib/nurbs/mesh-edit';
import { boundsOf, KIND_NAMES, type ModelObject, make, transformObject } from '../../lib/nurbs/model';
import { fitPlane, fromPlane, isClosedCurve, type Plane, planeFrom, scalingIn, surfaceClosest, toPlane } from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import type { Command, CommandUI } from '../types';
import { ANY, cmd, crv, curveObj, fmt, lineLook, moved, needPoint, one, ref, srf, trianglesOf, yes } from './kit';
import { openMesh, plural } from './more-kit';
import { apply, morph } from './transforms';

const SKINNED: readonly ModelObject['kind'][] = ['surface', 'brep', 'mesh', 'subd'];
const polyline = (pts: readonly Vec3[]): NurbsCurve => ({ degree: 1, knots: [0, ...pts.map((_, i) => i), pts.length - 1], points: pts.map((p) => [...p] as Vec3), weights: pts.map(() => 1) });
const middle = (objs: readonly ModelObject[]): Vec3 => {
  const b = boundsOf(objs);
  if (!b) throw new Error('Those objects have no size.');
  return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
};
/** Sets where the objects stand among flat things that lie on one another. */
function reorder(ui: CommandUI, objs: readonly ModelObject[], order: (o: ModelObject) => number | undefined): void {
  ui.replace(
    objs,
    objs.map((o) => {
      const next = order(o);
      const { order: _, ...plain } = o;
      return next ? { ...plain, order: next } : plain;
    }),
  );
}
const orders = (ui: CommandUI): number[] => ui.all().map((o) => o.order ?? 0);
/** The flat regions of closed curves, joined, cut or overlapped. */
async function regions(ui: CommandUI, kind: 'union' | 'difference' | 'intersection', what: string): Promise<void> {
  const a = await ui.objects(kind === 'difference' ? 'Closed curves to cut from' : 'First closed curves', ['curve'], { min: 1 });
  const b = await ui.objects(kind === 'difference' ? 'Closed curves to cut away' : 'Second closed curves', ['curve'], { min: 1 });
  if ([...a, ...b].some((o) => !isClosedCurve(crv(o), 1e-6))) throw new Error('Flat regions need closed curves.');
  const out = await ui.busy('Working out the regions…', occt<{ curves: NurbsCurve[]; shapes: OcShape[] }>('regionBoolean', { a: a.map(crv), b: b.map(crv), kind }));
  if (!out.curves.length) return ui.message('Nothing is left.');
  ui.add(out.curves.map((c) => curveObj(ui, c)));
  ui.message(`${plural(out.curves.length, 'curve')} round ${what}.`);
}

export const REST_COMMANDS: readonly Command[] = [
  /* ---------------------------------------------------------------- views -- */
  cmd(
    'ViewportProperties',
    'View',
    'Move the view',
    'Tells of the active view, or sets it exactly: where its eye is, what it looks at, the length of its lens, whether it is drawn with perspective, its title, and what of its grid, axes and title shows.',
    async (ui) => {
      const cam = ui.view.camera();
      const what = await ui.choice('Viewport', ['List', 'Eye', 'Target', 'Lens', 'Projection', 'Title', 'Show', 'Hide'] as const, 'List');
      if (what === 'List')
        return ui.message(
          `${ui.view.title()}: eye at ${cam.position.map((v) => fmt(v, 3)).join(',')}, looking at ${cam.target.map((v) => fmt(v, 3)).join(',')}; ${cam.parallel ? 'parallel (no perspective)' : `perspective, lens ${fmt(cam.lens, 1)} mm`}.`,
        );
      if (what === 'Title') {
        const name = (await ui.text('Title', ui.view.title())).trim();
        if (!name) throw new Error('A view needs a title.');
        return void ui.view.title(ui.view.active(), name);
      }
      if (what === 'Show' || what === 'Hide') {
        const part = await ui.choice(what, ['Grid', 'GridAxes', 'WorldAxes', 'Title'] as const, 'Grid');
        return void ui.view.shows(part.toLowerCase() as 'grid', ui.view.active(), what === 'Show');
      }
      if (what === 'Eye') return ui.view.setCamera({ ...cam, position: await needPoint(ui, 'Where the eye is', { from: null }) });
      if (what === 'Target') return ui.view.setCamera({ ...cam, target: await needPoint(ui, 'What it looks at', { from: null }) });
      if (what === 'Lens') return ui.view.setCamera({ ...cam, lens: await ui.number('Lens length in millimetres (as on a 35 mm camera)', cam.lens, { min: 4, max: 2000 }) });
      ui.view.setCamera({ ...cam, parallel: (await ui.choice('Drawn', ['Perspective', 'Parallel'] as const, cam.parallel ? 'Parallel' : 'Perspective')) === 'Parallel' });
    },
  ),
  cmd(
    'DollyZoom',
    'View',
    'Move the view',
    'Changes the lens of a perspective view while moving the eye so that what it looks at stays the same size in the picture: a long lens from far off flattens the scene, a short one from close by deepens it.',
    async (ui) => {
      const cam = ui.view.camera();
      if (cam.parallel) throw new Error('A parallel view has no lens to change: PerspectiveAngle or ViewportProperties makes it a perspective view.');
      const lens = await ui.number('Lens length in millimetres', cam.lens * 2, { min: 4, max: 2000 });
      // Twice the lens sees half as wide: from twice as far, the target fills the picture as before.
      const away = sub(cam.position, cam.target);
      ui.view.setCamera({ ...cam, lens, position: add(cam.target, scale(away, lens / cam.lens)) });
      ui.message(`Lens ${fmt(lens, 1)} mm, from ${fmt(dist(cam.position, cam.target) * (lens / cam.lens), 3)} away.`);
    },
  ),
  cmd(
    'MoveTargetToObjects',
    'View',
    'Move the view',
    'Makes the active view look at the middle of objects, without turning it: the eye moves along with what it looks at. The view then turns about them.',
    async (ui) => {
      const objs = await ui.objects('Objects to look at', ANY, { min: 1 });
      const cam = ui.view.camera();
      const to = middle(objs);
      ui.view.setCamera({ ...cam, target: to, position: add(cam.position, sub(to, cam.target)) });
    },
  ),
  cmd('OrientCameraToSrf', 'View', 'Move the view', 'Looks squarely at a point of a surface: the eye stands off it along its normal, as far away as it was from what it looked at.', async (ui) => {
    const hit = await ui.pickOn('Point on a surface to look at', ['surface']);
    if (!hit) return;
    const s = srf(hit.object);
    const [u, v] = surfaceClosest(s, hit.point);
    const at = surfacePoint(s, u, v);
    let n = surfaceNormal(s, u, v);
    const cam = ui.view.camera();
    // From the side the eye is on now.
    if (dot(n, sub(cam.position, at)) < 0) n = scale(n, -1);
    const reach = dist(cam.position, cam.target) || 1;
    ui.view.setCamera({ ...cam, target: at, position: add(at, scale(n, reach)), up: Math.abs(n[2]) > 0.99 ? [0, 1, 0] : [0, 0, 1] });
  }),
  cmd(
    'SynchronizeViews',
    'View',
    'Viewports',
    'Makes the other parallel views show the same part of the model at the same size as the active one: they look at what it looks at, as closely.',
    async (ui) => {
      const active = ui.view.active();
      const cam = ui.view.camera();
      let changed = 0;
      for (let v = 0; v < ui.view.count(); v++) {
        if (v === active || !ui.view.camera(v).parallel) continue;
        const other = ui.view.camera(v);
        const away = sub(other.position, other.target);
        ui.view.setCamera({ ...other, target: cam.target, position: add(cam.target, away), half: cam.half }, v);
        changed++;
      }
      ui.message(`${plural(changed, 'view')} set to match ${ui.view.name()}.`);
    },
  ),
  cmd('NextOrthoViewport', 'View', 'Viewports', 'Makes the next parallel view (Top, Front, Right…) the one worked in.', async (ui) => {
    for (let step = 1; step <= ui.view.count(); step++) {
      const v = (ui.view.active() + step) % ui.view.count();
      if (ui.view.camera(v).parallel) return ui.view.activate(v);
    }
    throw new Error('There is no other parallel view.');
  }),
  cmd('NextPerspectiveViewport', 'View', 'Viewports', 'Makes the next perspective view the one worked in.', async (ui) => {
    for (let step = 1; step <= ui.view.count(); step++) {
      const v = (ui.view.active() + step) % ui.view.count();
      if (!ui.view.camera(v).parallel) return ui.view.activate(v);
    }
    throw new Error('There is no other perspective view.');
  }),

  /* ----------------------------------------------------------- draw order -- */
  cmd('BringToFront', 'Edit', 'Draw order', 'Draws flat things that lie on others (curves, hatches, pictures, text) in front of all the rest.', async (ui) => {
    const objs = await ui.objects('Objects to bring to the front', ANY, { min: 1 });
    const front = Math.max(0, ...orders(ui)) + 1;
    reorder(ui, objs, () => front);
  }),
  cmd('SendToBack', 'Edit', 'Draw order', 'Draws flat things that lie on others behind all the rest.', async (ui) => {
    const objs = await ui.objects('Objects to send to the back', ANY, { min: 1 });
    const back = Math.min(0, ...orders(ui)) - 1;
    reorder(ui, objs, () => back);
  }),
  cmd('BringForward', 'Edit', 'Draw order', 'Draws objects one step further forward among flat things that lie on one another.', async (ui) => {
    const objs = await ui.objects('Objects to bring forward', ANY, { min: 1 });
    reorder(ui, objs, (o) => (o.order ?? 0) + 1);
  }),
  cmd('SendBackward', 'Edit', 'Draw order', 'Draws objects one step further back among flat things that lie on one another.', async (ui) => {
    const objs = await ui.objects('Objects to send backward', ANY, { min: 1 });
    reorder(ui, objs, (o) => (o.order ?? 0) - 1);
  }),
  cmd('ClearDrawOrder', 'Edit', 'Draw order', 'Forgets what was brought forward or sent back: everything is drawn where it lies.', async (ui) => {
    const objs = ui.all().filter((o) => o.order && !o.picture?.backdrop);
    reorder(ui, objs, () => undefined);
    ui.message(`${plural(objs.length, 'object')} back in ${objs.length === 1 ? 'its' : 'their'} own place.`);
  }),

  /* ------------------------------------------------- transforms, surfaces -- */
  cmd('ScaleByPlane', 'Transform', 'Scale', 'Stretches objects away from a plane: square to it only, by a factor. The plane is the construction plane, moved to a point you give.', async (ui) => {
    const objs = await ui.objects('Objects to scale', ANY, { min: 1 });
    const on = await needPoint(ui, 'A point on the plane to scale from', { from: null });
    const k = await ui.number('Scale factor, square to the plane', 2, { min: 1e-9 });
    await apply(ui, objs, scalingIn({ ...ui.cplane(), o: on }, 1, 1, k));
  }),
  cmd(
    'ScalePositions',
    'Transform',
    'Scale',
    'Moves objects apart or together about a point, without changing their sizes: each goes to where its middle would be if everything were scaled.',
    async (ui) => {
      const objs = await ui.objects('Objects to spread', ANY, { min: 2 });
      const about = await needPoint(ui, 'Point to scale their places about', { from: null });
      const k = await ui.number('Scale their distances by', 2, { min: 1e-9 });
      const next: ModelObject[] = [];
      for (const o of objs) {
        const c = middle([o]);
        const d = scale(sub(c, about), k - 1);
        next.push(await moved(o, [1, 0, 0, d[0], 0, 1, 0, d[1], 0, 0, 1, d[2], 0, 0, 0, 1]));
      }
      ui.replace(objs, next);
    },
  ),
  cmd('IntersectTwoSets', 'Curve', 'Curve from objects', 'The curves and points where objects of one set meet objects of another; not where objects of one set meet each other.', async (ui) => {
    const a = await ui.objects('First set', ['curve', 'surface', 'brep'], { min: 1 });
    const b = await ui.objects('Second set', ['curve', 'surface', 'brep'], { min: 1 });
    const curves: NurbsCurve[] = [];
    const points: Vec3[] = [];
    for (const x of a)
      for (const y of b) {
        if (x.id === y.id) continue;
        const found = await ui.busy('Intersecting…', occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [ref(x), ref(y)] }));
        curves.push(...found.curves);
        points.push(...found.points);
      }
    const made = [...joinCurves(curves, Math.max(1e-4, ui.doc().tolerance * 10)).map((c) => curveObj(ui, c)), ...points.map((p) => make('point', ui.layer(), { point: p }))];
    ui.add(made);
    ui.message(made.length ? `${plural(made.length, 'intersection')}.` : 'The two sets do not meet.');
  }),
  cmd('PlaneThroughPt', 'Surface', 'Plane', 'A flat surface fitted through points and the ends of curves: the plane that lies nearest all of them, as large as they reach.', async (ui) => {
    const objs = await ui.objects('Points, point clouds or curves', ['point', 'cloud', 'curve', 'mesh'], { min: 1 });
    const pts: Vec3[] = [];
    for (const o of objs) {
      if (o.point) pts.push(o.point);
      else if (o.curve) pts.push(...curvePolyline(o.curve, 8));
      else {
        const all = o.cloud?.points ?? o.mesh?.positions ?? [];
        for (let i = 0; i + 2 < all.length; i += 3) pts.push([all[i] as number, all[i + 1] as number, all[i + 2] as number]);
      }
    }
    if (pts.length < 3) throw new Error('A plane needs three points or more.');
    const pl = fitPlane(pts);
    if (!pl) throw new Error('Those points lie on one line: no one plane passes through them.');
    const flat = pts.map((p) => toPlane(pl, p));
    const [x0, x1, y0, y1] = [Math.min(...flat.map((p) => p[0])), Math.max(...flat.map((p) => p[0])), Math.min(...flat.map((p) => p[1])), Math.max(...flat.map((p) => p[1]))];
    ui.add([make('surface', ui.layer(), { surface: planeSurface(fromPlane(pl, [x0, y0, 0]), fromPlane(pl, [x1, y0, 0]), fromPlane(pl, [x1, y1, 0]), fromPlane(pl, [x0, y1, 0])) })]);
    const off = Math.max(...flat.map((p) => Math.abs(p[2])));
    ui.message(`A plane through ${plural(pts.length, 'point')}; the furthest lies ${fmt(off, 4)} off it.`);
  }),
  cmd(
    'CutPlane',
    'Surface',
    'Plane',
    'A flat surface through objects along a line drawn on the construction plane, standing upright and large enough to cut them through: to trim or split with.',
    async (ui) => {
      const objs = await ui.objects('Objects to cut through', ANY, { min: 1 });
      const made: ModelObject[] = [];
      for (;;) {
        const a = await ui.point(made.length ? 'Start of the next cut (Enter when done)' : 'Start of the cut', { optional: made.length > 0, from: null });
        if (!a) break;
        const b = await needPoint(ui, 'End of the cut', { from: a, preview: (p) => [lineLook(a, p)] });
        if (dist(a, b) < 1e-9) throw new Error('The cut needs some length.');
        const box = boundsOf(objs);
        if (!box) throw new Error('Those objects have no size.');
        const up = ui.cplane().z;
        const pl = planeFrom(a, unit(sub(b, a)), up);
        // As long as the objects reach along the line, and as high as they stand, with a little over.
        const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => toPlane(pl, [k & 1 ? box.max[0] : box.min[0], k & 2 ? box.max[1] : box.min[1], k & 4 ? box.max[2] : box.min[2]]));
        const xs = corners.map((p) => p[0]);
        const ys = corners.map((p) => p[1]);
        const pad = (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) * 0.05 + 1e-6;
        const at = (x: number, y: number) => fromPlane(pl, [x, y, 0]);
        made.push(
          make(
            'surface',
            ui.layer(),
            {
              surface: planeSurface(
                at(Math.min(...xs) - pad, Math.min(...ys) - pad),
                at(Math.max(...xs) + pad, Math.min(...ys) - pad),
                at(Math.max(...xs) + pad, Math.max(...ys) + pad),
                at(Math.min(...xs) - pad, Math.max(...ys) + pad),
              ),
            },
            'Cut plane',
          ),
        );
      }
      ui.add(made);
    },
  ),
  cmd('CurveThroughSrfControlPt', 'Curve', 'Curve from objects', 'A curve through a row of a surface’s control points: along u or along v, at the row you number (0 is the first).', async (ui) => {
    const s = srf(await one(ui, 'Surface', ['surface']));
    const way = await ui.choice('Along', ['U', 'V'] as const, 'U');
    const rows = way === 'U' ? (s.points[0]?.length ?? 0) : s.points.length;
    const row = Math.round(await ui.number(`Row (0 to ${rows - 1})`, 0, { min: 0, max: rows - 1 }));
    const pts = way === 'U' ? s.points.map((r) => r[row] as Vec3) : (s.points[row] as Vec3[]);
    if (pts.length < 2) throw new Error('That row has only one control point.');
    ui.add([curveObj(ui, interpolate(pts, Math.min(3, pts.length - 1)))]);
  }),
  cmd(
    'ApplyMesh',
    'Transform',
    'Deform',
    'Lays meshes, points and curves that lie on the construction plane onto a surface: the rectangle that holds them becomes the whole surface, and what stands above the plane stands off the surface by as much.',
    async (ui) => {
      const objs = await ui.objects('Objects lying on the construction plane', ['mesh', 'point', 'cloud', 'curve', 'subd'], { min: 1 });
      const s = srf(await one(ui, 'Surface to lay them on', ['surface']));
      const cp = ui.cplane();
      const box = boundsOf(
        objs.map((o) => transformObject(o, [cp.x[0], cp.x[1], cp.x[2], -dot(cp.x, cp.o), cp.y[0], cp.y[1], cp.y[2], -dot(cp.y, cp.o), cp.z[0], cp.z[1], cp.z[2], -dot(cp.z, cp.o), 0, 0, 0, 1])),
      );
      if (!box || box.max[0] - box.min[0] < 1e-9 || box.max[1] - box.min[1] < 1e-9) throw new Error('The objects need some width and some depth on the construction plane.');
      const [u0, u1] = surfaceDomainU(s);
      const [v0, v1] = surfaceDomainV(s);
      await morph(
        ui,
        objs,
        (p) => {
          const q = toPlane(cp, p);
          const [u, v] = [u0 + ((q[0] - box.min[0]) / (box.max[0] - box.min[0])) * (u1 - u0), v0 + ((q[1] - box.min[1]) / (box.max[1] - box.min[1])) * (v1 - v0)];
          return add(surfacePoint(s, u, v), scale(surfaceNormal(s, u, v), q[2]));
        },
        { copy: true },
      );
    },
    ['ApplyMeshUVN'],
  ),
  cmd('HistoryUpdate', 'Edit', 'History', 'Makes everything that follows other objects again now, from those objects as they stand.', async (ui) => {
    const d = ui.doc();
    // Told that nothing has been seen before, History makes every follower again.
    const seen = new Map<string, readonly ModelObject[]>(Object.entries(d.history).map(([child]) => [child, []]));
    const out = await ui.busy(
      'Updating…',
      refreshHistory(d.objects, d.history, seen, (op, args) => occt(op, args)),
    );
    if (out?.remade) ui.change((x) => ({ ...x, objects: out.objects, history: out.history }));
    for (const f of out?.failed ?? []) ui.message(`History: ${f}`);
    ui.message(`${plural(out?.remade ?? 0, 'object')} made again from what ${(out?.remade ?? 0) === 1 ? 'it follows' : 'they follow'}.`);
  }),
  cmd(
    'NamedPosition',
    'Edit',
    'Named',
    'Keeps where objects stand under a name, and puts them back there later: Save keeps the objects picked as they are now; Restore puts every one of them that still exists back as it was; Delete and List do as they say.',
    async (ui) => {
      const kept = ui.doc().named.positions ?? {};
      const what = await ui.choice('Named positions', ['Save', 'Restore', 'Delete', 'List'] as const, Object.keys(kept).length ? 'Restore' : 'Save');
      if (what === 'List')
        return ui.message(
          Object.keys(kept).length
            ? Object.entries(kept)
                .map(([n, objs]) => `${n} (${plural(objs.length, 'object')})`)
                .join(', ')
            : 'No named positions.',
        );
      if (what === 'Save') {
        const objs = await ui.objects('Objects whose places to keep', ANY, { min: 1 });
        const name = (await ui.text('Name', `Position ${Object.keys(kept).length + 1}`)).trim();
        if (!name) throw new Error('A position needs a name.');
        return ui.change((d) => ({ ...d, named: { ...d.named, positions: { ...(d.named.positions ?? {}), [name]: objs } } }), false);
      }
      const names = Object.keys(kept);
      if (!names.length) throw new Error('There are no named positions.');
      const name = await ui.choice('Which', names, names[0] as string);
      if (what === 'Delete') return ui.change((d) => ({ ...d, named: { ...d.named, positions: Object.fromEntries(Object.entries(d.named.positions ?? {}).filter(([n]) => n !== name)) } }), false);
      const was = new Map((kept[name] ?? []).map((o) => [o.id, o]));
      const now = ui.all().filter((o) => was.has(o.id));
      // An object keeps what it has been given since (its name, layer, colour); only its shape and place go back.
      ui.replace(
        now,
        now.map((o) => {
          const old = was.get(o.id) as ModelObject;
          const { name: _n, layer: _l, colour: _c, material: _m, hidden: _h, locked: _k, ...shape } = old;
          return { ...o, ...shape };
        }),
      );
      ui.message(`${plural(now.length, 'object')} put back as in ${name}${now.length < was.size ? ` (${was.size - now.length} no longer exist)` : ''}.`);
    },
  ),
  cmd('MatchAnnotation', 'Drafting', 'Text', 'Gives text, leaders and dimensions the height of another’s text.', async (ui) => {
    const from = await one(ui, 'Annotation to take the height from', ['note']);
    if (!from.note || !('height' in from.note)) throw new Error('That annotation has no text height.');
    const height = from.note.height;
    const objs = (await ui.objects('Annotations to change', ['note'], { min: 1 })).filter((o) => o.note && 'height' in o.note);
    ui.replace(
      objs,
      objs.map((o) => (o.note && 'height' in o.note ? { ...o, note: { ...o.note, height } } : o)),
    );
  }),
  cmd(
    'MakeUniformUV',
    'Surface',
    'Edit',
    'Makes a surface’s knots evenly spaced along u, along v or both, keeping its control points: its shape changes a little, and its lines then run at an even pace.',
    async (ui) => {
      const objs = await ui.objects('Surfaces', ['surface'], { min: 1 });
      const which = await ui.choice('Along', ['Both', 'U', 'V'] as const, 'Both');
      const even = (knots: readonly number[], degree: number, count: number): number[] => {
        // Clamped at both ends, with the knots between at even steps: a surface closed round on itself is left as it is.
        const clamped = knots.slice(0, degree + 1).every((k) => k === knots[0]) && knots.slice(-degree - 1).every((k) => k === knots[knots.length - 1]);
        if (!clamped) return [...knots];
        const spans = count - degree;
        return [...new Array<number>(degree + 1).fill(0), ...Array.from({ length: spans - 1 }, (_, i) => i + 1), ...new Array<number>(degree + 1).fill(spans)];
      };
      ui.replace(
        objs,
        objs.map((o) => {
          const s = srf(o);
          return {
            ...o,
            surface: {
              ...s,
              ...(which !== 'V' ? { knotsU: even(s.knotsU, s.degreeU, s.points.length) } : {}),
              ...(which !== 'U' ? { knotsV: even(s.knotsV, s.degreeV, s.points[0]?.length ?? 0) } : {}),
            },
          };
        }),
      );
    },
  ),

  /* --------------------------------------------------------- flat regions -- */
  cmd('PlanarUnion', 'Curve', 'Curve from objects', 'The outline of the flat regions inside two sets of closed curves, taken together.', async (ui) => regions(ui, 'union', 'both regions together')),
  cmd('PlanarDifference', 'Curve', 'Curve from objects', 'The outline of what is left of the flat regions inside closed curves when the regions inside others are cut away.', async (ui) =>
    regions(ui, 'difference', 'what is left'),
  ),
  cmd('PlanarIntersection', 'Curve', 'Curve from objects', 'The outline of where the flat regions inside two sets of closed curves lie over one another.', async (ui) =>
    regions(ui, 'intersection', 'where they overlap'),
  ),

  /* --------------------------------------------------------------- meshes -- */
  cmd(
    'MeshOutline',
    'Mesh',
    'Curve from mesh',
    'The outline of meshes (or anything with faces) as the active view sees them, laid on the construction plane: the edges between a face that is seen and one that is not, and open edges, as curves.',
    async (ui) => {
      const objs = await ui.objects('Meshes, surfaces, polysurfaces or SubDs', SKINNED, { min: 1 });
      const cam = ui.view.camera();
      const view = unit(sub(cam.target, cam.position));
      const cp = ui.cplane();
      // Thrown onto the construction plane along the way the view looks.
      const along = Math.abs(dot(view, cp.z)) < 1e-6 ? cp.z : view;
      const drop = (p: Vec3): Vec3 => add(p, scale(along, -dot(sub(p, cp.o), cp.z) / dot(along, cp.z)));
      const made: ModelObject[] = [];
      for (const o of objs) {
        const mesh = openMesh(make('mesh', o.layer, { mesh: trianglesOf(o) })).poly;
        // Which faces the eye sees: those that look towards it (from the eye itself in a perspective view).
        const seen = mesh.faces.map((f) => {
          const [a, b, c] = [mesh.vertices[f[0] as number] as Vec3, mesh.vertices[f[1] as number] as Vec3, mesh.vertices[f[2] as number] as Vec3];
          const n = cross(sub(b, a), sub(c, a));
          return dot(n, cam.parallel ? view : sub(a, cam.position)) < 0;
        });
        const sides = new Map<string, { a: number; b: number; faces: number[] }>();
        mesh.faces.forEach((f, i) => {
          f.forEach((v, k) => {
            const w = f[(k + 1) % f.length] as number;
            const key = v < w ? `${v} ${w}` : `${w} ${v}`;
            const side = sides.get(key);
            if (side) side.faces.push(i);
            else sides.set(key, { a: v, b: w, faces: [i] });
          });
        });
        const rim = [...sides.values()].filter((e) => (e.faces.length === 1 ? true : e.faces.some((f) => seen[f]) && e.faces.some((f) => !seen[f])));
        made.push(
          ...joinCurves(
            rim.map((e) => polyline([drop(mesh.vertices[e.a] as Vec3), drop(mesh.vertices[e.b] as Vec3)])),
            1e-6,
          ).map((c) => curveObj(ui, c, 'Mesh outline')),
        );
      }
      ui.add(made);
      ui.message(`${plural(made.length, 'outline curve')}.`);
    },
  ),
  cmd('PatchSingleFace', 'Mesh', 'Repair', 'Closes each hole of a mesh with one face: the hole’s rim becomes a face of as many sides as the rim has edges.', async (ui) => {
    const objs = await ui.objects('Meshes', ['mesh'], { min: 1 });
    let closed = 0;
    ui.replace(
      objs,
      objs.map((o) => {
        const p = polyOf(o.mesh as NonNullable<ModelObject['mesh']>);
        const rings = nakedRings(p);
        closed += rings.length;
        // A rim runs the way its faces do; the face that closes it runs the other way, to look outwards with them.
        return rings.length ? { ...o, mesh: toMeshData({ vertices: p.vertices, faces: [...p.faces, ...rings.map((r) => [...r].reverse())] }) } : o;
      }),
    );
    ui.message(closed ? `${plural(closed, 'hole')} closed with one face each.` : 'Those meshes have no holes.');
  }),
  cmd(
    'PointCloudSection',
    'Mesh',
    'Curve from mesh',
    'A curve through the points of a cloud that lie near an upright plane, drawn as a line on the construction plane: a section through a scan.',
    async (ui) => {
      const cloud = await one(ui, 'Point cloud', ['cloud']);
      const a = await needPoint(ui, 'Start of the section line', { from: null });
      const b = await needPoint(ui, 'End of the section line', { from: a, preview: (p) => [lineLook(a, p)] });
      if (dist(a, b) < 1e-9) throw new Error('The section line needs some length.');
      const near = await ui.number('How near the plane a point must lie to count', Number((dist(a, b) / 100).toPrecision(2)) || 0.1, { min: 1e-9 });
      const pl: Plane = planeFrom(a, unit(sub(b, a)), ui.cplane().z);
      const pts: Vec3[] = [];
      const all = cloud.cloud?.points ?? [];
      for (let i = 0; i + 2 < all.length; i += 3) {
        const q = toPlane(pl, [all[i] as number, all[i + 1] as number, all[i + 2] as number]);
        if (Math.abs(q[2]) <= near) pts.push(fromPlane(pl, [q[0], q[1], 0]));
      }
      if (pts.length < 2) throw new Error('Fewer than two points of the cloud lie that near the plane: give a larger distance.');
      // Walked from one end, each time to the nearest point not yet visited.
      const left = [...pts].sort((p, q) => toPlane(pl, p)[0] - toPlane(pl, q)[0]);
      const path: Vec3[] = [left.shift() as Vec3];
      while (left.length) {
        const last = path[path.length - 1] as Vec3;
        let best = 0;
        for (let i = 1; i < left.length; i++) if (dist(left[i] as Vec3, last) < dist(left[best] as Vec3, last)) best = i;
        path.push(left.splice(best, 1)[0] as Vec3);
      }
      ui.add([curveObj(ui, polyline(path), 'Cloud section')]);
      ui.message(`A section through ${plural(pts.length, 'point')}.`);
    },
  ),
  cmd(
    'Hydrostatics',
    'Analyze',
    'Mass properties',
    'How a hull floats at a waterline: the volume of water it pushes aside and where the middle of that volume is, the area and size of the waterplane, and the wetted surface. The hull must close a space off below the water; z is up.',
    async (ui) => {
      const objs = await ui.objects('Hull (surfaces, polysurfaces or meshes)', SKINNED, { min: 1 });
      const level = await ui.number('Height of the waterline (z)', 0);
      // Everything below the water, as triangles: each triangle is cut at the waterline.
      let [volume, wetted] = [0, 0];
      const moment: Vec3 = [0, 0, 0];
      const edges: [Vec3, Vec3][] = [];
      for (const o of objs) {
        const m = trianglesOf(o);
        const at = (v: number): Vec3 => [m.positions[3 * v] as number, m.positions[3 * v + 1] as number, m.positions[3 * v + 2] as number];
        for (let t = 0; t + 2 < m.indices.length; t += 3) {
          const tri = [at(m.indices[t] as number), at(m.indices[t + 1] as number), at(m.indices[t + 2] as number)];
          // The part of the triangle at or below the waterline, as a polygon.
          const under: Vec3[] = [];
          const cut: Vec3[] = [];
          for (let k = 0; k < 3; k++) {
            const [p, q] = [tri[k] as Vec3, tri[(k + 1) % 3] as Vec3];
            if (p[2] <= level) under.push(p);
            if (p[2] <= level !== q[2] <= level) {
              const f = (level - p[2]) / (q[2] - p[2]);
              const x: Vec3 = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, level];
              under.push(x);
              cut.push(x);
            }
          }
          if (cut.length === 2) edges.push([cut[0] as Vec3, cut[1] as Vec3]);
          for (let k = 1; k + 1 < under.length; k++) {
            // Measured down from the waterplane: each piece of skin and the plane above it close a prism.
            const [a, b, c] = [under[0] as Vec3, under[k] as Vec3, under[k + 1] as Vec3].map((p) => [p[0], p[1], p[2] - level] as Vec3) as [Vec3, Vec3, Vec3];
            const n = cross(sub(b, a), sub(c, a));
            wetted += Math.hypot(n[0], n[1], n[2]) / 2;
            const six = dot(a, cross(b, c));
            volume += six / 6;
            for (let x = 0; x < 3; x++) (moment[x] as number) += (six / 24) * ((a[x] as number) + (b[x] as number) + (c[x] as number));
          }
        }
      }
      if (!edges.length || Math.abs(volume) < 1e-12) throw new Error('The hull does not cross that waterline (or lies wholly above it): give a height between its bottom and its top.');
      // The waterplane: the area inside the waterline, from its pieces by the shoelace rule about their middle.
      const mid: Vec3 = [0, 0, level];
      for (const [p, q] of edges) for (const e of [p, q]) for (let x = 0; x < 2; x++) (mid[x] as number) += (e[x] as number) / (edges.length * 2);
      let plane = 0;
      for (const [p, q] of edges) plane += Math.abs((p[0] - mid[0]) * (q[1] - mid[1]) - (q[0] - mid[0]) * (p[1] - mid[1])) / 2;
      const xs = edges.flatMap(([p, q]) => [p[0], q[0]]);
      const ys = edges.flatMap(([p, q]) => [p[1], q[1]]);
      const v = Math.abs(volume);
      const centre: Vec3 = [moment[0] / volume, moment[1] / volume, moment[2] / volume + level];
      const units = ui.doc().units;
      ui.message(`At the waterline z = ${fmt(level, 4)}: displaced volume ${fmt(v, 5)} ${units}³; centre of buoyancy at ${centre.map((c) => fmt(c, 4)).join(',')}.`);
      ui.message(
        `Waterplane area ${fmt(plane, 5)} ${units}², ${fmt(Math.max(...xs) - Math.min(...xs), 4)} long (x) by ${fmt(Math.max(...ys) - Math.min(...ys), 4)} wide (y); wetted surface ${fmt(wetted, 5)} ${units}².`,
      );
      const names = objs.map((o) => o.name || KIND_NAMES[o.kind].toLowerCase()).slice(0, 3);
      // A cubic metre of fresh water weighs a tonne: what the hull weighs with all it carries, to float so.
      const kg = v * ({ mm: 1e-9, cm: 1e-6, m: 1, in: 1.6387064e-5, ft: 0.028316846592 } as const)[units] * 1000;
      const weight = kg >= 1000 ? `${fmt(kg / 1000, 4)} t` : kg >= 1 ? `${fmt(kg, 4)} kg` : kg >= 1e-3 ? `${fmt(kg * 1000, 4)} g` : `${fmt(kg * 1e6, 4)} mg`;
      ui.message(`In fresh water that is ${weight} afloat (${names.join(', ')}${objs.length > 3 ? '…' : ''}).`);
      if (await yes(ui, 'Mark the centre of buoyancy with a point?')) ui.add([make('point', ui.layer(), { point: centre }, 'Centre of buoyancy')]);
    },
  ),
];
