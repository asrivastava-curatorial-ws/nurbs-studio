/**
 * Polysurfaces worked on edge by edge and face by face: edges merged, divided, joined across
 * a gap and unjoined; faces of one plane made one; trimmed edges replaced and brought back to
 * their surfaces; holes placed, moved, copied, arrayed, mirrored and turned; a rib raised
 * from a curve; solids made from the regions surfaces close in; and the edges and faces of
 * flat-sided solids moved and folded.
 */
import {
  add,
  closestParam,
  cross,
  curveLength,
  curvePoint,
  dist,
  dot,
  joinCurves,
  length,
  line,
  type Matrix,
  mirror,
  type NurbsCurve,
  type NurbsSurface,
  reverseCurve,
  rotation,
  scale,
  sub,
  surfacePoint,
  transformCurve,
  translation,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { insideMesh } from '../../lib/nurbs/mesh';
import { DEFAULT_MATERIAL, type ModelObject } from '../../lib/nurbs/model';
import { curveEndPoint, curvePlane, curveStartPoint, isClosedCurve, offsetCurve, type Plane, planeFrom, planeFromNormal, planeToPlane, pullCurve, samples, surfaceClosest } from '../../lib/nurbs/more';
import { type OcShape, occt, type ShapeRef } from '../../lib/nurbs/occt';
import { type Borders, chain, type EdgeUse, edgeAt, edgesOf, fromPoly, type Hole, holeIn, inFace, nearest, onCurve, type Poly, polyOf, rimsOf, STRAIGHT, withHoles } from '../solid-parts';
import type { Command, CommandUI } from '../types';
import { box3, cmd, crv, fmt, fresh, needPoint, one, rad, ref, SHEETS, toBrep, trianglesOf, yes } from './kit';
import { plural } from './more-kit';

const tol = (ui: CommandUI): number => Math.max(ui.doc().tolerance, 1e-6);
const withBrep = (o: ModelObject, brep: OcShape): ModelObject => ({ ...o, kind: 'brep', brep, material: o.material ?? DEFAULT_MATERIAL, ...(o.surface ? { surface: undefined } : {}) }) as ModelObject;

/** A polysurface clicked near one of its edges: the object, the edge and where it was clicked. */
async function pickEdge(ui: CommandUI, prompt: string): Promise<{ object: ModelObject; body: OcShape; edges: EdgeUse[]; edge: number; point: Vec3 } | null> {
  const hit = await ui.pickOn(prompt, SHEETS);
  if (!hit) return null;
  const body = await toBrep(hit.object);
  const edges = await edgesOf(body);
  if (!edges.length) throw new Error('That object has no edges.');
  return { object: hit.object, body, edges, edge: edgeAt(edges, hit.point), point: hit.point };
}
/** A polysurface clicked on one of its faces. */
async function pickFace(ui: CommandUI, prompt: string): Promise<{ object: ModelObject; body: OcShape; face: number; point: Vec3; normal: Vec3 } | null> {
  const hit = await ui.pickOn(prompt, SHEETS);
  if (!hit) return null;
  const body = await toBrep(hit.object);
  const near = await nearest(body, hit.point);
  return { object: hit.object, body, face: near.face, point: near.point, normal: near.normal ?? [0, 0, 1] };
}

/* ------------------------------------------------------ flat-sided solids -- */

async function putPoly(ui: CommandUI, o: ModelObject, poly: Poly): Promise<OcShape[]> {
  const shapes = await ui.busy('Making the polysurface again…', fromPoly(poly, tol(ui)));
  ui.replace(
    [o],
    shapes.map((s, i) => withBrep(i === 0 ? o : fresh(o), s)),
  );
  return shapes;
}
const cornerOf = (poly: Poly, p: Vec3, eps: number): number => {
  const i = poly.verts.findIndex((q) => dist(p, q) <= eps * 10);
  if (i < 0) throw new Error(STRAIGHT);
  return i;
};
const fourSided = (poly: Poly, faces: readonly number[]): boolean => faces.every((f) => poly.faces[f]?.outer.length === 4 && !poly.faces[f]?.holes.length);

async function moveEdge(ui: CommandUI, untrimmed: boolean): Promise<void> {
  const hit = await pickEdge(ui, untrimmed ? 'Edge of an untrimmed face to move' : 'Edge of a polysurface to move');
  if (!hit) return;
  const e = hit.edges[hit.edge] as EdgeUse;
  const poly = await polyOf(hit.body, tol(ui));
  if (untrimmed && !fourSided(poly, e.faces))
    throw new Error('A face that edge belongs to is trimmed (it has not four sides, or has holes in it): MoveEdge moves the edges of any flat-sided polysurface.');
  if (!e.start || !e.end) throw new Error('That edge has no ends to move.');
  const from = await needPoint(ui, 'Point to move from', { from: null });
  const to = await needPoint(ui, 'Point to move to', { from });
  const by = sub(to, from);
  for (const i of new Set([cornerOf(poly, e.start, tol(ui)), cornerOf(poly, e.end, tol(ui))])) poly.verts[i] = add(poly.verts[i] as Vec3, by);
  const shapes = await putPoly(ui, hit.object, poly);
  ui.message(`The edge was moved ${fmt(length(by), 4)}; the faces round it were made again${shapes[0]?.solid ? ', and the solid is still closed' : ''}.`);
}

/* ------------------------------------------------------------------ holes -- */

/** A hole of a flat face, clicked on its rim. */
async function pickHole(ui: CommandUI, prompt: string): Promise<(Hole & { readonly object: ModelObject }) | null> {
  const hit = await pickFace(ui, prompt);
  if (!hit) return null;
  const loops = await rimsOf(hit.body, hit.face, tol(ui));
  if (!loops) throw new Error('Holes are moved and copied in flat faces only.');
  const holes = loops.slice(1);
  if (!holes.length) throw new Error('That face has no holes in it.');
  const away = (loop: readonly NurbsCurve[]) => Math.min(...loop.map((c) => onCurve(c, hit.point)));
  const loop = holes.reduce((best, l) => (away(l) < away(best) ? l : best), holes[0] as NurbsCurve[]);
  return { object: hit.object, ...holeIn(hit.body, hit.normal, loops, loop, hit.point) };
}

/** Copies of a hole put where matrices take it; with `move`, the hole itself goes to the first of them. */
async function copyHole(ui: CommandUI, h: Hole & { readonly object: ModelObject }, matrices: readonly Matrix[], move: boolean): Promise<void> {
  ui.replace([h.object], [withBrep(h.object, await ui.busy('Cutting the holes…', withHoles(h, matrices, move, tol(ui))))]);
}

/* ------------------------------------------------------------------- regions -- */

async function regions(ui: CommandUI, merge: boolean): Promise<void> {
  const objs = await ui.objects(merge ? 'Surfaces and polysurfaces that close in a volume' : 'Surfaces and polysurfaces (or a polysurface whose edges are shared by several faces)', SHEETS, {
    min: 1,
  });
  const remove = merge ? await yes(ui, 'Delete the surfaces it is made from', true) : true;
  const out = await ui.busy('Finding the regions…', occt<{ shapes: OcShape[]; volumes: number[] }>('regions', { items: objs.map(ref), merge }));
  if (!out.shapes.length) throw new Error('Those surfaces do not close in a volume: somewhere between them there is a way out.');
  const first = objs[0] as ModelObject;
  const made = out.shapes.map((s) => ({ ...withBrep(fresh(first), s), name: merge ? first.name : '' }));
  if (remove) ui.replace(objs, made);
  else ui.add(made);
  ui.select(made.map((m) => m.id));
  ui.message(
    merge
      ? `A solid of volume ${fmt(out.volumes[0] ?? 0, 4)} made from ${plural(objs.length, 'surface')}.`
      : `${plural(made.length, 'region')} made into ${made.length === 1 ? 'a solid' : 'solids'}, of volume ${out.volumes.map((v) => fmt(v, 4)).join(', ')}.`,
  );
}

export const SOLID_EDIT_COMMANDS: readonly Command[] = [
  /* ------------------------------------------------------------------ edges -- */
  cmd('MergeAllEdges', 'Solid', 'Edges', 'Makes one edge of every run of edges of surfaces and polysurfaces that run on into one another along the same line or curve.', async (ui) => {
    const objs = await ui.objects('Surfaces and polysurfaces', ['brep'], { min: 1 });
    let [before, after] = [0, 0];
    const next: ModelObject[] = [];
    const old: ModelObject[] = [];
    for (const o of objs) {
      const out = await ui.busy('Merging edges…', occt<{ shape: OcShape; before: number; after: number }>('mergeEdges', { brep: o.brep?.brep }));
      before += out.before;
      after += out.after;
      if (out.after < out.before) {
        old.push(o);
        next.push({ ...o, brep: out.shape });
      }
    }
    if (!old.length) return ui.message('No edges there run on into one another: nothing was merged.');
    ui.replace(old, next);
    ui.message(`${before} edges became ${after}.`);
  }),
  cmd('MergeEdge', 'Solid', 'Edges', 'Merges an edge of a surface or polysurface with the edges it runs on into at its ends, along the same line or curve.', async (ui) => {
    const hit = await pickEdge(ui, 'Edge to merge with those it runs on into');
    if (!hit) return;
    const out = await ui.busy('Merging…', occt<{ shape: OcShape; before: number; after: number }>('mergeEdges', { brep: hit.body.brep, edge: hit.edge }));
    if (out.after >= out.before) return ui.message('That edge does not run on into another along the same line or curve: nothing was merged.');
    ui.replace([hit.object], [withBrep(hit.object, out.shape)]);
    ui.message(`${out.before} edges became ${out.after}.`);
  }),
  cmd(
    'MergeCoplanarFace',
    'Solid',
    'Edit',
    'Makes one face of two faces of a polysurface that share an edge and lie on the same plane or surface. (MergeAllCoplanarFaces does every such pair; MergeFaces is for meshes and SubD.)',
    async (ui) => {
      const a = await pickFace(ui, 'First face');
      if (!a) return;
      const b = await ui.pickOn('The face beside it, on the same plane', ['brep']);
      if (!b) return;
      if (b.object.id !== a.object.id) throw new Error('Both faces must be of the same polysurface.');
      const second = (await nearest(a.body, b.point)).face;
      const out = await ui.busy('Merging the faces…', occt<{ shape: OcShape; before: number; after: number }>('mergeTwoFaces', { brep: a.body.brep, faces: [a.face, second] }));
      ui.replace([a.object], [withBrep(a.object, out.shape)]);
      ui.message(`The two faces are one: ${out.before} faces became ${out.after}.`);
    },
  ),
  cmd('SplitEdge', 'Solid', 'Edges', 'Divides an edge of a surface or polysurface in two at a point. The shape does not change: the edge has a corner more.', async (ui) => {
    const hit = await pickEdge(ui, 'Edge to divide, clicked near where');
    if (!hit) return;
    const p = (await ui.point('Where to divide it (Enter for where it was clicked)', { optional: true, from: null })) ?? hit.point;
    const out = await ui.busy('Dividing…', occt<{ shape: OcShape; point: Vec3; before: number; after: number }>('splitEdge', { brep: hit.body.brep, edge: hit.edge, point: p }));
    ui.replace([hit.object], [withBrep(hit.object, out.shape)]);
    ui.message(`The edge was divided at ${out.point.map((x) => fmt(x, 4)).join(',')}: the object now has ${out.after} edges.`);
  }),
  cmd(
    'JoinEdge',
    'Solid',
    'Edges',
    'Joins two open edges that lie too far apart for Join: the surfaces are sewn together across the gap. The edge then lies a little off one of the surfaces; RebuildEdges puts edges back on their surfaces.',
    async (ui) => {
      const a = await pickEdge(ui, 'First open edge');
      if (!a) return;
      const b = await pickEdge(ui, 'Second open edge');
      if (!b) return;
      const [ea, eb] = [a.edges[a.edge] as EdgeUse, b.edges[b.edge] as EdgeUse];
      if (a.object.id === b.object.id && a.edge === b.edge) throw new Error('Pick two different edges.');
      if (ea.faces.length > 1 || eb.faces.length > 1) throw new Error('Both edges must be open: an edge two faces share is joined already.');
      const gap = Math.max(...samples(ea.curve, 8).map((x) => onCurve(eb.curve, x.p)), ...samples(eb.curve, 8).map((x) => onCurve(ea.curve, x.p)));
      const shorter = Math.min(curveLength(ea.curve), curveLength(eb.curve));
      if (gap > shorter * 0.1) throw new Error(`Those two edges lie ${fmt(gap, 4)} apart at their farthest: too far apart to be made one edge.`);
      const objs = a.object.id === b.object.id ? [a.object] : [a.object, b.object];
      const bodies = a.object.id === b.object.id ? [a.body] : [a.body, b.body];
      const before = [...a.edges, ...(a.object.id === b.object.id ? [] : b.edges)].filter((e) => e.faces.length === 1).length;
      const out = await ui.busy('Joining…', occt<{ shape: OcShape; naked: number }[]>('join', { items: bodies.map((x) => ({ brep: x.brep })), tolerance: gap * 1.001 + tol(ui) }));
      const open = out.reduce((sum, s) => sum + s.naked, 0);
      if (out.length > 1 || open >= before) throw new Error('Those two edges do not lie along each other, so they cannot be joined.');
      ui.replace(objs, [withBrep(a.object, (out[0] as (typeof out)[number]).shape)]);
      ui.message(`The edges were joined across a gap of ${fmt(gap, 4)}; ${plural(open, 'open edge')} left.`);
    },
  ),
  cmd('UnjoinEdge', 'Solid', 'Edges', 'Unjoins an edge two faces of a polysurface share: each face keeps an edge of its own there, and the polysurface is open along it.', async (ui) => {
    const hit = await pickEdge(ui, 'Joined edge to unjoin');
    if (!hit) return;
    const out = await ui.busy('Unjoining…', occt<{ shape: OcShape }>('unjoinEdge', { brep: hit.body.brep, edge: hit.edge }));
    ui.replace([hit.object], [withBrep(hit.object, out.shape)]);
    ui.message('The edge is unjoined: the polysurface is open along it.');
  }),
  cmd(
    'RebuildEdges',
    'Solid',
    'Edges',
    'Puts the edges of faces back on their surfaces, where joining across a gap (JoinEdge) or a loose tolerance pulled them off. Faces whose edges already lie on them are left alone. Edges that then no longer meet come apart.',
    async (ui) => {
      const objs = await ui.objects('Surfaces and polysurfaces', ['brep'], { min: 1 });
      const eps = tol(ui);
      let rebuilt = 0;
      let worst = 0;
      const old: ModelObject[] = [];
      const next: ModelObject[] = [];
      for (const o of objs) {
        const body = o.brep as OcShape;
        const borders = await occt<Borders>('faceEdges', { item: { brep: body.brep } });
        const under = await occt<NurbsSurface[]>('untrim', { item: { brep: body.brep }, whole: true });
        const faces = await occt<OcShape[]>('explode', { brep: body.brep });
        const items: ShapeRef[] = [];
        let changed = 0;
        for (const [k, b] of borders.entries()) {
          const s = under[k] as NurbsSurface;
          const off = Math.max(
            0,
            ...b.loops.flat().flatMap((c) =>
              samples(c, 6).map((x) => {
                const [u, v] = surfaceClosest(s, x.p);
                return dist(surfacePoint(s, u, v), x.p);
              }),
            ),
          );
          worst = Math.max(worst, off);
          if (off <= eps) {
            items.push({ brep: (faces[k] as OcShape).brep });
            continue;
          }
          changed++;
          const loops = b.loops.map((loop) => chain(loop, Math.max(off * 4, eps * 10)).map((c) => pullCurve(c, s)));
          items.push({ brep: (await occt<OcShape>('trimmedBy', { surface: s, loops })).brep });
        }
        if (!changed) continue;
        rebuilt += changed;
        const joined = await occt<{ shape: OcShape }[]>('join', { items, tolerance: eps });
        old.push(o);
        joined.forEach((j, i) => {
          next.push(withBrep(i === 0 ? o : fresh(o), j.shape));
        });
      }
      if (!rebuilt) return ui.message(`The edges already lie on their surfaces (${fmt(worst, 6)} off at most): nothing was changed.`);
      ui.replace(old, next);
      ui.message(
        `The edges of ${plural(rebuilt, 'face')} were put back on ${rebuilt === 1 ? 'its surface' : 'their surfaces'}; they were ${fmt(worst, 4)} off.${next.length > old.length ? ` Where edges no longer meet the polysurface came apart: ${plural(next.length, 'object')} now.` : ''}`,
      );
    },
  ),
  cmd(
    'ReplaceEdge',
    'Surface',
    'Edit',
    'Takes a trimmed edge off a trimmed surface and closes the border again: Extend carries the edges on either side on until they meet; Line puts a straight edge between their ends.',
    async (ui) => {
      const hit = await ui.pickOn('Trimmed edge to replace (click the surface near it)', ['brep']);
      if (!hit) return;
      const o = hit.object;
      const body = o.brep as OcShape;
      if ((body.faces ?? 1) !== 1) throw new Error('A trimmed surface is needed, not a polysurface of several faces: ExtractSrf takes one out.');
      const mode = await ui.choice('Close the border by', ['Extend', 'Line'] as const, 'Extend');
      const eps = tol(ui);
      const loops = ((await occt<Borders>('faceEdges', { item: { brep: body.brep } }))[0]?.loops ?? []).map((l) => chain(l, eps * 10));
      const s = (await occt<NurbsSurface[]>('untrim', { item: { brep: body.brep }, whole: true }))[0] as NurbsSurface;
      let [li, ci, least] = [0, 0, Number.POSITIVE_INFINITY];
      loops.forEach((loop, i) => {
        loop.forEach((c, j) => {
          const d = onCurve(c, hit.point);
          if (d < least) [li, ci, least] = [i, j, d];
        });
      });
      const loop = loops[li] as NurbsCurve[];
      if (loop.length < 3) throw new Error('That border has too few edges for one to be taken away.');
      const [prev, nextEdge] = [loop[(ci + loop.length - 1) % loop.length] as NurbsCurve, loop[(ci + 1) % loop.length] as NurbsCurve];
      const [a, b] = [curveEndPoint(prev), curveStartPoint(nextEdge)];
      let bridge: NurbsCurve[];
      if (mode === 'Line') bridge = [line(a, b)];
      else {
        // Both neighbours are carried on straight, the way they are going at their ends, to where they come nearest each other.
        const da = unit(sub(a, curvePoint(prev, closestParam(prev, a) - 1e-4 * ((prev.knots[prev.knots.length - 1] as number) - (prev.knots[0] as number)))));
        const db = unit(sub(b, curvePoint(nextEdge, closestParam(nextEdge, b) + 1e-4 * ((nextEdge.knots[nextEdge.knots.length - 1] as number) - (nextEdge.knots[0] as number)))));
        const w = sub(a, b);
        const [aa, bb, ab] = [dot(da, da), dot(db, db), dot(da, db)];
        const det = aa * bb - ab * ab;
        if (Math.abs(det) < 1e-12) throw new Error('The edges on either side run the same way: carried on, they never meet. Line puts a straight edge between them.');
        const ta = (ab * dot(db, w) - bb * dot(da, w)) / det;
        const tb = (aa * dot(db, w) - ab * dot(da, w)) / det;
        const [pa, pb] = [add(a, scale(da, ta)), add(b, scale(db, tb))];
        if (ta < -eps || tb < -eps || dist(pa, pb) > Math.max(eps * 100, 1e-6 * ui.modelSize()))
          throw new Error('Carried on, the edges on either side do not meet. Line puts a straight edge between them.');
        const meet = scale(add(pa, pb), 0.5);
        bridge = [line(a, meet), line(meet, b)].filter((c) => curveLength(c) > eps);
      }
      const flat = curvePlane(joinCurves(loop, eps * 10)[0] as NurbsCurve) !== null;
      const again = loops.map((l, i) => (i === li ? [...l.slice(0, ci), ...bridge.map((c) => (flat ? c : pullCurve(c, s))), ...l.slice(ci + 1)] : l));
      // Carried on, the border may leave the part of its surface the face used to reach over: a flat one is made wherever its border lies.
      const made = flat
        ? ((await occt<OcShape[]>('planarCurves', { curves: again.flat() }))[0] as OcShape)
        : await ui.busy('Trimming again…', occt<OcShape>('trimmedBy', { surface: s, loops: again }));
      ui.replace([o], [{ ...o, brep: made }]);
      ui.message(`The edge was replaced ${mode === 'Line' ? 'by a straight edge' : 'by carrying its neighbours on until they met'}; the surface now measures ${fmt(made.area, 4)}.`);
    },
  ),
  cmd(
    'RemoveAllNakedMicroEdges',
    'Solid',
    'Repair',
    'Removes open edges shorter than the tolerance from surfaces and polysurfaces: the edges on either side are brought together where the tiny edge was.',
    async (ui) => {
      const objs = await ui.objects('Surfaces and polysurfaces', ['brep'], { min: 1 });
      const eps = tol(ui);
      let removed = 0;
      const old: ModelObject[] = [];
      const next: ModelObject[] = [];
      for (const o of objs) {
        const body = o.brep as OcShape;
        const micro = (await edgesOf(body)).filter((e) => e.faces.length === 1 && curveLength(e.curve) < eps);
        if (!micro.length) continue;
        const borders = await occt<Borders>('faceEdges', { item: { brep: body.brep } });
        const under = await occt<NurbsSurface[]>('untrim', { item: { brep: body.brep }, whole: true });
        const faces = await occt<OcShape[]>('explode', { brep: body.brep });
        const items: ShapeRef[] = [];
        for (const [k, b] of borders.entries()) {
          const tiny = (c: NurbsCurve) =>
            curveLength(c) < eps &&
            micro.some(
              (m) =>
                dist(curveStartPoint(m.curve), curveStartPoint(c)) + dist(curveEndPoint(m.curve), curveEndPoint(c)) < eps * 4 ||
                dist(curveStartPoint(m.curve), curveEndPoint(c)) + dist(curveEndPoint(m.curve), curveStartPoint(c)) < eps * 4,
            );
          if (!b.loops.flat().some(tiny)) {
            items.push({ brep: (faces[k] as OcShape).brep });
            continue;
          }
          const loops = b.loops.map((raw) => {
            const loop = chain(raw, eps * 10);
            const kept = loop.filter((c) => !tiny(c));
            removed += loop.length - kept.length;
            // Each edge now starts where the one before it ends.
            return kept.map((c, i) => {
              const from = curveEndPoint(kept[(i + kept.length - 1) % kept.length] as NurbsCurve);
              return dist(from, curveStartPoint(c)) > 0 ? { ...c, points: [from, ...c.points.slice(1)] } : c;
            });
          });
          const flat = loops.every((l) => curvePlane(joinCurves(l, eps * 10)[0] as NurbsCurve) !== null);
          items.push({ brep: (flat ? ((await occt<OcShape[]>('planarCurves', { curves: loops.flat() }))[0] as OcShape) : await occt<OcShape>('trimmedBy', { surface: under[k], loops })).brep });
        }
        const joined = await occt<{ shape: OcShape }[]>('join', { items, tolerance: eps });
        old.push(o);
        joined.forEach((j, i) => {
          next.push(withBrep(i === 0 ? o : fresh(o), j.shape));
        });
      }
      if (!removed) return ui.message(`No open edge there is shorter than the tolerance (${fmt(eps, 6)}): nothing was removed.`);
      ui.replace(old, next);
      ui.message(`${plural(removed, 'micro edge')} removed.`);
    },
  ),

  /* ------------------------------------------------------------------ holes -- */
  cmd(
    'PlaceHole',
    'Solid',
    'Holes',
    'Places a hole the shape of a flat closed curve on a solid or surface where you click: the curve is laid on the face there, turned by an angle, and cut in to a depth (0 goes right through).',
    async (ui) => {
      const k = crv(await one(ui, 'Flat closed curve for the hole', ['curve']));
      const pk = curvePlane(k);
      if (!pk || !isClosedCurve(k, 1e-6)) throw new Error('A hole needs a flat closed curve.');
      const pts = samples(k, 16).map((x) => x.p);
      const middle = [0, 1, 2].map((i) => (Math.min(...pts.map((p) => p[i] as number)) + Math.max(...pts.map((p) => p[i] as number))) / 2) as Vec3;
      const base = (await ui.point('Base point of the hole (Enter for the middle of the curve)', { optional: true, from: null })) ?? middle;
      const hit = await pickFace(ui, 'Solid or surface, clicked where the hole goes');
      if (!hit) return;
      const depth = await ui.number('Depth (0 for right through)', 0, { min: 0 });
      const turn = await ui.number('Rotation in degrees', 0);
      const from: Plane = { ...pk, o: add(base, scale(pk.z, -dot(sub(base, pk.o), pk.z))) };
      // The curve's own x is kept as near as the face allows, then turned.
      const n = unit(hit.normal);
      const lean = sub(pk.x, scale(n, dot(pk.x, n)));
      const x0 = length(lean) > 1e-9 ? unit(lean) : planeFromNormal(hit.point, n).x;
      const y0 = cross(n, x0);
      const x = add(scale(x0, Math.cos(rad(turn))), scale(y0, Math.sin(rad(turn))));
      const to = planeFrom(hit.point, x, cross(n, x));
      const laid = transformCurve(k, planeToPlane(from, to));
      const far = ui.modelSize() * 2 + 10;
      const l = depth > 0 ? depth : far;
      const tool = await occt<OcShape[]>('extrudeShape', {
        curves: [transformCurve(laid, translation(scale(n, depth > 0 ? l * 0.01 : l)))],
        vector: scale(n, -(depth > 0 ? l * 1.01 : 2 * l)),
        solid: true,
      });
      const cut = await ui.busy('Cutting the hole…', occt<OcShape>('boolean', { a: hit.body.brep, b: tool.map((t) => t.brep), kind: 'difference' }));
      ui.replace([hit.object], [withBrep(hit.object, cut)]);
      ui.message(`A hole was placed at ${hit.point.map((v) => fmt(v, 4)).join(',')}${depth > 0 ? `, ${fmt(depth, 4)} deep` : ', right through'}.`);
    },
  ),
  cmd(
    'RevolvedHole',
    'Solid',
    'Holes',
    'Cuts a hole whose side has the shape of a profile curve turned about an axis: a countersink, a taper, a rounded pit. The profile is drawn as half the hole seen from the side; its base point is the middle of the hole at the surface, and a second point shows the axis, into the material.',
    async (ui) => {
      const k = crv(await one(ui, 'Profile curve: half the hole, seen from the side', ['curve']));
      const base = await needPoint(ui, 'Base point: the middle of the hole, at the surface', { from: null });
      const deep = await needPoint(ui, 'A point along the axis, into the material', { from: base });
      if (dist(base, deep) < 1e-9) throw new Error('The axis needs two different points.');
      const hit = await pickFace(ui, 'Solid, clicked where the hole goes');
      if (!hit) return;
      const a = unit(sub(deep, base));
      // Where a point of the profile stands: how far along the axis, and how far out from it.
      const along = (p: Vec3) => dot(sub(p, base), a);
      const out = (p: Vec3): Vec3 => sub(sub(p, base), scale(a, along(p)));
      let profile = k;
      if (along(curveStartPoint(profile)) > along(curveEndPoint(profile))) profile = reverseCurve(profile);
      const [p0, p1] = [curveStartPoint(profile), curveEndPoint(profile)];
      const reach = Math.max(...samples(profile, 8).map((x) => length(out(x.p))));
      if (reach < 1e-9) throw new Error('The profile lies on the axis: there is no hole to it.');
      const eps = Math.max(reach, dist(base, deep)) * 0.01;
      const onAxis = (h: number): Vec3 => add(base, scale(a, h));
      const lift = (p: Vec3): Vec3 => add(p, scale(a, -eps - along(p)));
      // Half the tool, as a closed outline: from the axis above the surface out to the rim, down the profile, and back to the axis.
      const outline = [line(onAxis(-eps), lift(p0)), line(lift(p0), p0), profile, ...(length(out(p1)) > 1e-9 ? [line(p1, onAxis(along(p1)))] : []), line(onAxis(along(p1)), onAxis(-eps))].filter(
        (c) => curveLength(c) > 1e-12,
      );
      const half = await occt<OcShape[]>('planarCurves', { curves: outline });
      if (half.length !== 1) throw new Error('The profile must be a flat curve that lies in one plane with the axis and does not cross it.');
      const tool = (await occt<OcShape[]>('revolveShape', { items: [{ brep: (half[0] as OcShape).brep }], origin: base, axis: a, angle: 2 * Math.PI }))[0] as OcShape;
      const side = out(curvePoint(profile, ((profile.knots[0] as number) + (profile.knots[profile.knots.length - 1] as number)) / 2));
      const x = length(side) > 1e-9 ? unit(side) : planeFromNormal(base, a).x;
      const n = unit(hit.normal);
      const tx = planeFromNormal(hit.point, n).x;
      const m = planeToPlane(planeFrom(base, x, cross(a, x)), planeFrom(hit.point, tx, cross(scale(n, -1), tx)));
      const placed = await occt<OcShape>('transform', { brep: tool.brep, matrix: [...m] });
      const cut = await ui.busy('Cutting the hole…', occt<OcShape>('boolean', { a: hit.body.brep, b: [placed.brep], kind: 'difference' }));
      ui.replace([hit.object], [withBrep(hit.object, cut)]);
      ui.message(`A revolved hole ${fmt(2 * reach, 4)} across at its widest was cut at ${hit.point.map((v) => fmt(v, 4)).join(',')}.`);
    },
  ),
  cmd('MoveHole', 'Solid', 'Holes', 'Moves a hole along the flat face it is in: click the hole’s rim, then a point to move from and a point to move to.', async (ui) => {
    const h = await pickHole(ui, 'Hole in a flat face, clicked on its rim');
    if (!h) return;
    const from = await needPoint(ui, 'Point to move from', { from: null });
    const by = inFace(h, sub(await needPoint(ui, 'Point to move to', { from }), from));
    await copyHole(ui, h, [translation(by)], true);
    ui.message(`The hole was moved ${fmt(length(by), 4)} along its face.`);
  }),
  cmd('CopyHole', 'Solid', 'Holes', 'Copies a hole along the flat face it is in: click the hole’s rim, then a point to copy from and points to copy to.', async (ui) => {
    const h = await pickHole(ui, 'Hole in a flat face, clicked on its rim');
    if (!h) return;
    const from = await needPoint(ui, 'Point to copy from', { from: null });
    const steps: Matrix[] = [];
    for (;;) {
      const to = await ui.point(`Point to copy to (${steps.length} so far${steps.length ? '; Enter to finish' : ''})`, { from, optional: steps.length > 0 });
      if (!to) break;
      steps.push(translation(inFace(h, sub(to, from))));
    }
    await copyHole(ui, h, steps, false);
    ui.message(`${plural(steps.length, 'copy', 'copies')} of the hole made.`);
  }),
  cmd('ArrayHole', 'Solid', 'Holes', 'Copies a hole in rows and columns along the flat face it is in.', async (ui) => {
    const h = await pickHole(ui, 'Hole in a flat face, clicked on its rim');
    if (!h) return;
    const na = Math.round(await ui.number('Holes in the first direction', 2, { min: 1, max: 1000 }));
    const nb = Math.round(await ui.number('Holes in the second direction', 1, { min: 1, max: 1000 }));
    if (na * nb < 2) throw new Error('An array needs two holes at least.');
    const base = await needPoint(ui, 'Base point', { from: null });
    const va = inFace(h, sub(await needPoint(ui, 'First direction, and the spacing along it', { from: base }), base));
    if (length(va) < 1e-9) throw new Error('The first direction must lie along the face.');
    const vb = nb > 1 ? scale(unit(cross(unit(h.normal), va)), await ui.number('Spacing in the second direction (square to the first)', length(va))) : ([0, 0, 0] as Vec3);
    const steps: Matrix[] = [];
    for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) if (i || j) steps.push(translation(add(scale(va, i), scale(vb, j))));
    await copyHole(ui, h, steps, false);
    ui.message(`${na * nb} holes in ${plural(nb, 'row')} of ${na}.`);
  }),
  cmd('ArrayHolePolar', 'Solid', 'Holes', 'Copies a hole round a centre on the flat face it is in.', async (ui) => {
    const h = await pickHole(ui, 'Hole in a flat face, clicked on its rim');
    if (!h) return;
    const count = Math.round(await ui.number('Number of holes, with the first', 4, { min: 2, max: 1000 }));
    const centre = await needPoint(ui, 'Centre of the array', { from: null });
    const sweep = await ui.number('Angle to fill, in degrees', 360);
    const stepAngle = rad(sweep) / (Math.abs(Math.abs(sweep) - 360) < 1e-9 ? count : count - 1);
    const steps = Array.from({ length: count - 1 }, (_, i) => rotation(centre, unit(h.normal), stepAngle * (i + 1)));
    await copyHole(ui, h, steps, false);
    ui.message(`${count} holes round ${centre.map((v) => fmt(v, 4)).join(',')}.`);
  }),
  cmd('MirrorHole', 'Solid', 'Holes', 'Makes mirror copies of a hole across a line on the flat face it is in.', async (ui) => {
    const h = await pickHole(ui, 'Hole in a flat face, clicked on its rim');
    if (!h) return;
    const a = await needPoint(ui, 'Start of the mirror line', { from: null });
    const b = await needPoint(ui, 'End of the mirror line', { from: a });
    const along = inFace(h, sub(b, a));
    if (length(along) < 1e-9) throw new Error('The mirror line must lie along the face.');
    await copyHole(ui, h, [mirror(a, cross(unit(h.normal), unit(along)))], false);
    ui.message('The hole was mirrored.');
  }),
  cmd('RotateHole', 'Solid', 'Holes', 'Turns a hole about a point on the flat face it is in.', async (ui) => {
    const h = await pickHole(ui, 'Hole in a flat face, clicked on its rim');
    if (!h) return;
    const centre = (await ui.point('Centre to turn it about (Enter for the hole’s own middle)', { optional: true, from: null })) ?? h.middle;
    const angle = await ui.number('Angle in degrees', 90);
    await copyHole(ui, h, [rotation(centre, unit(h.normal), rad(angle))], true);
    ui.message(`The hole was turned ${fmt(angle, 3)}°.`);
  }),
  cmd(
    'Rib',
    'Solid',
    'Edit',
    'Raises a rib from a flat curve to a solid: the curve is given a thickness (half to each side, in its own plane), pushed square to that plane until it meets the solid, and joined to it.',
    async (ui) => {
      const k = crv(await one(ui, 'Flat curve the rib starts from', ['curve']));
      const o = await one(ui, 'Solid the rib runs to', ['brep']);
      const body = o.brep as OcShape;
      const t = await ui.number('Thickness', 1, { min: 1e-9 });
      const way = await ui.choice('Push it', ['TowardsSolid', 'Flip'] as const, 'TowardsSolid');
      // A straight line lies in many planes: the one taken is the one nearest the construction plane.
      let pl = curvePlane(k);
      if (!pl) {
        const d = unit(sub(curveEndPoint(k), curveStartPoint(k)));
        const z = ui.cplane().z;
        const lean = sub(z, scale(d, dot(z, d)));
        pl = planeFromNormal(curveStartPoint(k), length(lean) > 1e-9 ? unit(lean) : ui.cplane().x);
      }
      const mid = curvePoint(k, ((k.knots[0] as number) + (k.knots[k.knots.length - 1] as number)) / 2);
      const centre = (await occt<{ volumeCentre: Vec3 | null }>('properties', { item: { brep: body.brep } })).volumeCentre ?? mid;
      const towards = dot(sub(centre, mid), pl.z) >= 0 ? pl.z : scale(pl.z, -1);
      const n = way === 'Flip' ? scale(towards, -1) : towards;
      const [left, right] = [offsetCurve(k, t / 2, pl), offsetCurve(k, -t / 2, pl)];
      const outline = isClosedCurve(k, 1e-6) ? [left, right] : [left, line(curveEndPoint(left), curveEndPoint(right)), reverseCurve(right), line(curveStartPoint(right), curveStartPoint(left))];
      const far = ui.modelSize() * 2 + 10;
      const prism = await occt<OcShape[]>('extrudeShape', { curves: outline, vector: scale(n, far), solid: true });
      if (prism.length !== 1) throw new Error('The curve could not be given a thickness: it may cross itself.');
      const whole = prism[0] as OcShape;
      const rest = await ui.busy('Raising the rib…', occt<OcShape>('boolean', { a: whole.brep, b: [body.brep], kind: 'difference' }));
      if (rest.volume >= whole.volume * (1 - 1e-9)) throw new Error('Pushed that way, the rib does not reach the solid.');
      const pieces = await occt<OcShape[]>('solids', { brep: rest.brep });
      let rib: OcShape | null = null;
      let least = Number.POSITIVE_INFINITY;
      for (const piece of pieces) {
        const d = (await nearest(piece, mid)).distance;
        if (d < least) [least, rib] = [d, piece];
      }
      if (!rib || rib.volume >= whole.volume * 0.5) throw new Error('Pushed that way, the rib does not reach the solid.');
      const joined = await occt<OcShape>('boolean', { a: body.brep, b: [rib.brep], kind: 'union' });
      ui.replace([o], [{ ...o, brep: (await occt<{ shape: OcShape }>('mergeFaces', { brep: joined.brep })).shape }]);
      ui.message(`A rib ${fmt(t, 4)} thick was raised and joined to the solid: ${fmt(rib.volume, 4)} of stuff more.`);
    },
  ),
  cmd('CutVolume', 'Analyze', 'Mass properties', 'Says how much of a solid lies inside a box: the volume of what the two have in common. Nothing is changed.', async (ui) => {
    const o = await one(ui, 'Solid', ['brep']);
    if (!o.brep?.solid) throw new Error('A closed solid is needed.');
    const a = await needPoint(ui, 'First corner of the box', { from: null });
    const b = await needPoint(ui, 'Opposite corner', { from: a });
    const [lo, hi] = box3(a, b);
    if ([0, 1, 2].some((i) => Math.abs((hi[i] as number) - (lo[i] as number)) < 1e-12)) throw new Error('The box would be flat: its corners must differ every way.');
    const box = await occt<OcShape>('box', { min: lo, max: hi });
    const common = await ui.busy('Measuring…', occt<OcShape>('boolean', { a: o.brep.brep, b: [box.brep], kind: 'intersection' }));
    const v = Math.max(0, common.volume);
    ui.message(`The box holds ${fmt(v, 4)} cubic ${ui.doc().units} of the solid’s ${fmt(o.brep.volume, 4)} (${fmt((100 * v) / o.brep.volume, 2)}%).`);
  }),

  /* ---------------------------------------------------------------- regions -- */
  cmd('CreateSolid', 'Solid', 'Edit', 'Makes a solid from surfaces and polysurfaces that close in a volume between them: what sticks out beyond the volume is cut away.', async (ui) =>
    regions(ui, true),
  ),
  cmd(
    'CreateRegions',
    'Solid',
    'Edit',
    'Makes a solid of every closed region that surfaces and polysurfaces divide space into (or that a polysurface with edges shared by several faces holds), in place of them.',
    async (ui) => regions(ui, false),
  ),
  cmd(
    'NonmanifoldMerge',
    'Solid',
    'Edit',
    'Makes one polysurface of surfaces and polysurfaces that cross: each is cut where the others cross it, and all the pieces are kept, joined along edges that more than two faces may share. CreateRegions makes solids of the regions it holds.',
    async (ui) => {
      const objs = await ui.objects('Surfaces and polysurfaces that cross', SHEETS, { min: 2 });
      const out = await ui.busy('Cutting them by one another…', occt<{ shape: OcShape; faces: number; shared: number }>('nonmanifold', { items: objs.map(ref) }));
      ui.replace(objs, [withBrep(objs[0] as ModelObject, out.shape)]);
      ui.message(`One polysurface of ${plural(out.faces, 'face')}; ${plural(out.shared, 'edge is', 'edges are')} shared by more than two faces.`);
    },
  ),

  /* ------------------------------------------------- flat-sided solids -- */
  cmd(
    'MoveEdge',
    'Solid',
    'Edit',
    'Moves an edge of a polysurface whose edges are all straight; the faces round it are made again through its new place: flat where they can be, and as flat triangles where they cannot.',
    async (ui) => moveEdge(ui, false),
  ),
  cmd('MoveUntrimmedEdge', 'Solid', 'Edit', 'Moves an edge shared by untrimmed (four-sided) faces of a polysurface; the faces stretch to follow.', async (ui) => moveEdge(ui, true)),
  cmd('MoveUntrimmedFace', 'Solid', 'Edit', 'Moves an untrimmed (four-sided) face of a polysurface whose edges are all straight; the faces round it stretch to follow.', async (ui) => {
    const hit = await pickFace(ui, 'Untrimmed face to move');
    if (!hit) return;
    const poly = await polyOf(hit.body, tol(ui));
    if (!fourSided(poly, [hit.face])) throw new Error('That face is trimmed (it has not four sides, or has holes in it): PushPull moves any flat face.');
    const from = await needPoint(ui, 'Point to move from', { from: null });
    const by = sub(await needPoint(ui, 'Point to move to', { from }), from);
    for (const i of new Set(poly.faces[hit.face]?.outer ?? [])) poly.verts[i] = add(poly.verts[i] as Vec3, by);
    const shapes = await putPoly(ui, hit.object, poly);
    ui.message(`The face was moved ${fmt(length(by), 4)}${shapes[0]?.solid ? '; the solid is still closed' : ''}.`);
  }),
  cmd(
    'FoldFace',
    'Solid',
    'Edit',
    'Folds a flat face of a polysurface whose edges are all straight along a line across it: the part to the left of the line is turned up by one angle and the part to the right by another, and the faces round it follow.',
    async (ui) => {
      const hit = await pickFace(ui, 'Flat face to fold');
      if (!hit) return;
      const poly = await polyOf(hit.body, tol(ui));
      const face = poly.faces[hit.face];
      if (!face || face.holes.length) throw new Error('A face without holes is needed.');
      const a = await needPoint(ui, 'Start of the fold line, on the face', { from: null });
      const b = await needPoint(ui, 'End of the fold line', { from: a });
      const n = unit(hit.normal);
      const d0 = sub(b, a);
      const d = unit(sub(d0, scale(n, dot(d0, n))));
      if (!(length(d) > 0.5)) throw new Error('The fold line must lie along the face.');
      const left = await ui.number('Angle for the part to the left of the line, in degrees (plus turns it outwards)', 30);
      const right = await ui.number('Angle for the part to the right', left);
      const eps = tol(ui);
      // Which side of the line a point is on: plus to the left, as seen with the face towards you.
      const side = (p: Vec3) => dot(cross(n, d), sub(p, a));
      const ring = face.outer;
      const next: number[] = [];
      const cuts: number[] = [];
      // New corners where the line crosses the border; the neighbours across those edges get them too.
      for (let i = 0; i < ring.length; i++) {
        const [u, v] = [ring[i] as number, ring[(i + 1) % ring.length] as number];
        const [su, sv] = [side(poly.verts[u] as Vec3), side(poly.verts[v] as Vec3)];
        next.push(u);
        if (Math.abs(su) <= eps) cuts.push(u);
        else if (Math.abs(sv) > eps && su * sv < 0) {
          const p = add(poly.verts[u] as Vec3, scale(sub(poly.verts[v] as Vec3, poly.verts[u] as Vec3), su / (su - sv)));
          poly.verts.push(p);
          const w = poly.verts.length - 1;
          next.push(w);
          cuts.push(w);
          for (const [k, other] of poly.faces.entries()) {
            if (k === hit.face) continue;
            for (const r of [other.outer, ...other.holes]) {
              for (let j = 0; j < r.length; j++) {
                const [x, y] = [r[j] as number, r[(j + 1) % r.length] as number];
                if ((x === u && y === v) || (x === v && y === u)) {
                  r.splice(j + 1, 0, w);
                  break;
                }
              }
            }
          }
        }
      }
      if (cuts.length !== 2) throw new Error('The fold line must cross the face from one edge to another, once.');
      const [c0, c1] = [next.indexOf(cuts[0] as number), next.indexOf(cuts[1] as number)];
      const partA = next.slice(c0, c1 + 1);
      const partB = [...next.slice(c1), ...next.slice(0, c0 + 1)];
      const leftOf = (part: readonly number[]) => part.reduce((sum, i) => sum + side(poly.verts[i] as Vec3), 0) > 0;
      const axis = unit(sub(poly.verts[cuts[1] as number] as Vec3, poly.verts[cuts[0] as number] as Vec3));
      const turning = dot(axis, d) >= 0 ? 1 : -1;
      const origin = poly.verts[cuts[0] as number] as Vec3;
      const turned = new Set<number>();
      for (const part of [partA, partB]) {
        // About the line's own direction, a plus turn lifts what lies to its left out of the face, and a minus turn what lies to its right.
        const angle = leftOf(part) ? rad(left) : -rad(right);
        const m = rotation(origin, scale(axis, turning), angle);
        for (const i of part) {
          if (cuts.includes(i) || turned.has(i)) continue;
          turned.add(i);
          const p = poly.verts[i] as Vec3;
          poly.verts[i] = [
            (m[0] as number) * p[0] + (m[1] as number) * p[1] + (m[2] as number) * p[2] + (m[3] as number),
            (m[4] as number) * p[0] + (m[5] as number) * p[1] + (m[6] as number) * p[2] + (m[7] as number),
            (m[8] as number) * p[0] + (m[9] as number) * p[1] + (m[10] as number) * p[2] + (m[11] as number),
          ];
        }
      }
      poly.faces.splice(hit.face, 1, { outer: partA, holes: [] }, { outer: partB, holes: [] });
      const shapes = await putPoly(ui, hit.object, poly);
      ui.message(`The face was folded: ${fmt(left, 3)}° to the left of the line and ${fmt(right, 3)}° to the right${shapes[0]?.solid ? '; the solid is still closed' : ''}.`);
    },
  ),
];

/** For tests: whether a point is inside the solid an object is. */
export const holds = (o: ModelObject, p: Vec3): boolean => insideMesh(trianglesOf(o), p);
