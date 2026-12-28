/**
 * Surfaces between surfaces, and trimmed surfaces put in order: chamfers and blends between
 * two surfaces (of one width, or changing along the edge), fillets between a surface and a
 * curve or a rail, surfaces brought together at a corner, the surface under a trimmed face
 * cut down to what the face uses, outer trims taken off, a trimmed edge made an edge of the
 * surface itself, faulty faces taken out, and the point where a surface's draft turns.
 */
import { cross, curveDomain, curvePoint, dist, dot, loft, type NurbsCurve, type NurbsSurface, sub, surfaceDomainU, surfaceDomainV, surfaceNormal, surfacePoint, type Vec3 } from '../../lib/nurbs/core';
import { deviation } from '../../lib/nurbs/extra';
import { blendBetween, crossing, filletToCurve, filletToRail, foot, railOn, refitBetween } from '../../lib/nurbs/filletsrf';
import { type ModelObject, make } from '../../lib/nurbs/model';
import { extendCurve, extendSurface, nearestEdge, surfaceArea, surfaceBorder, surfaceClosest, surfaceEdge } from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import type { Command, CommandUI } from '../types';
import { brepObj, cmd, crv, fmt, fresh, one, ref, SHEETS, srf, surfObj } from './kit';
import { plural } from './more-kit';

/** The edge of a polysurface nearest a point, by its number in the shape. */
export function edgeNear(o: ModelObject, p: Vec3): number {
  const m = o.brep?.mesh;
  if (!m) throw new Error('A polysurface is needed.');
  let [best, nearest] = [-1, Number.POSITIVE_INFINITY];
  m.edges.forEach((line, k) => {
    for (let i = 0; i + 2 < line.length; i += 3) {
      const d = dist([line[i] as number, line[i + 1] as number, line[i + 2] as number], p);
      if (d < nearest) [nearest, best] = [d, m.edgeIds?.[k] ?? k];
    }
  });
  if (best < 0) throw new Error('That object has no edges.');
  return best;
}

/** A surface or a one-face polysurface as an untrimmed surface: the surface itself, or the one under the face. */
async function under(o: ModelObject): Promise<NurbsSurface> {
  if (o.surface) return o.surface;
  if (o.brep && (o.brep.faces ?? 1) === 1) return ((await occt<NurbsSurface[]>('untrim', { item: ref(o), margin: 0.5 }))[0] as NurbsSurface) ?? srf(o);
  throw new Error('A surface is needed here, not a polysurface of several faces: ExtractSrf takes one out.');
}

/** Where two surfaces meet: the curve they cross along, or an edge they share. */
async function meeting(ui: CommandUI, a: ModelObject, b: ModelObject): Promise<NurbsCurve> {
  const found = await ui.busy('Finding where they meet…', occt<{ curves: NurbsCurve[] }>('intersect', { items: [ref(a), ref(b)] })).catch(() => ({ curves: [] as NurbsCurve[] }));
  const longest = [...found.curves].sort((x, y) => curveLength2(y) - curveLength2(x))[0];
  if (longest) return longest;
  if (a.surface && b.surface) {
    const tolerance = Math.max(ui.doc().tolerance * 10, 1e-6);
    for (const x of surfaceBorder(a.surface)) for (const y of surfaceBorder(b.surface)) if (deviation(x, y).max <= tolerance) return x;
  }
  throw new Error('The two surfaces do not meet along a curve.');
}
const curveLength2 = (c: NurbsCurve): number => {
  const [a, b] = curveDomain(c);
  let sum = 0;
  let last = curvePoint(c, a);
  for (let i = 1; i <= 32; i++) {
    const p = curvePoint(c, a + ((b - a) * i) / 32);
    sum += dist(p, last);
    last = p;
  }
  return sum;
};

/** A surface cut back to a rail on it: the strip between the rail and where the two surfaces met is taken away. */
async function cutBack(ui: CommandUI, o: ModelObject, s: NurbsSurface, rail: { rail: NurbsCurve; points: readonly Vec3[]; edge: readonly Vec3[] }): Promise<OcShape[]> {
  const mid = Math.floor(rail.points.length / 2);
  const inStrip = foot(s, [0, 1, 2].map((k) => ((rail.points[mid] as Vec3)[k] as number) * 0.5 + ((rail.edge[mid] as Vec3)[k] as number) * 0.5) as Vec3);
  const [u, v] = surfaceClosest(s, rail.points[mid] as Vec3);
  const reach = ui.modelSize() * 0.02 + 1e-6;
  // A little longer at both ends, so that the cut runs right off the surface.
  const cutter = extendCurve(extendCurve(rail.rail, reach, 'start', 'Line'), reach, 'end', 'Line');
  const out = await occt<{ shapes: OcShape[] }>('trim', { target: ref(o), cutters: [{ curve: cutter }], pick: inStrip, direction: surfaceNormal(s, u, v), size: ui.modelSize() });
  return out.shapes;
}

/** A chamfer or a blend between two surfaces whose width may change along the edge they meet at. */
function between(kind: 'chamfer' | 'blend'): Command['run'] {
  return async (ui) => {
    const d0 = await ui.number(kind === 'chamfer' ? 'Distance back from the edge at its start' : 'Width back from the edge at its start', 1, { min: 1e-9 });
    const d1 = await ui.number('…and at its end', d0 * 2, { min: 1e-9 });
    const a = await ui.pickOn('First surface, clicked on the side to keep', SHEETS);
    const b = await ui.pickOn('Second surface, clicked on the side to keep', SHEETS);
    if (!a || !b) return;
    if (a.object.id === b.object.id) throw new Error('Pick two different surfaces.');
    const [sa, sb] = [await under(a.object), await under(b.object)];
    const edge = await meeting(ui, a.object, b.object);
    const railA = railOn(sa, edge, d0, d1, a.point);
    const railB = railOn(sb, edge, d0, d1, b.point);
    const made = kind === 'chamfer' ? loft([railA.rail, railB.rail], 1, true) : blendBetween(sa, railA, sb, railB);
    const [cutA, cutB] = [await ui.busy('Cutting the first surface back…', cutBack(ui, a.object, sa, railA)), await ui.busy('Cutting the second surface back…', cutBack(ui, b.object, sb, railB))];
    ui.replace(
      [a.object, b.object],
      [
        ...cutA.map((s) => ({ ...brepObj(ui, s), layer: a.object.layer })),
        ...cutB.map((s) => ({ ...brepObj(ui, s), layer: b.object.layer })),
        surfObj(ui, made, kind === 'chamfer' ? 'Chamfer' : 'Blend'),
      ],
    );
    ui.message(`A ${kind} from ${fmt(d0, 4)} wide at one end to ${fmt(d1, 4)} at the other; the two surfaces are cut back to it. Join makes one polysurface of the three.`);
  };
}

export const SURFACING3_COMMANDS: readonly Command[] = [
  cmd(
    'ChamferSrf',
    'Surface',
    'Fillet',
    'A flat chamfer between two surfaces that cross or meet: so far back from the edge on the first, and so far on the second. The surfaces are cut back to it and joined with it.',
    async (ui) => {
      const d1 = await ui.number('Distance back on the first surface', 1, { min: 1e-9 });
      const d2 = await ui.number('Distance back on the second surface', d1, { min: 1e-9 });
      const a = await ui.pickOn('First surface, clicked on the side to keep', SHEETS);
      const b = await ui.pickOn('Second surface, clicked on the side to keep', SHEETS);
      if (!a || !b) return;
      const out = await ui.busy('Chamfering…', occt<OcShape[]>('chamferSurfaces', { a: ref(a.object), b: ref(b.object), pickA: a.point, pickB: b.point, d1, d2 }));
      ui.replace(
        [a.object, b.object],
        out.map((s) => brepObj(ui, s)),
      );
    },
  ),
  cmd(
    'VariableChamferSrf',
    'Surface',
    'Fillet',
    'A chamfer between two surfaces whose width changes from one end of the edge they meet at to the other. The surfaces are cut back to it.',
    between('chamfer'),
  ),
  cmd(
    'VariableBlendSrf',
    'Surface',
    'Fillet',
    'A blend between two surfaces that meet: a surface that leaves each of them in its own direction and with its own curvature, so many units back from the edge at its start and so many at its end. The surfaces are cut back to it.',
    between('blend'),
  ),
  cmd(
    'BlendEdge',
    'Solid',
    'Fillet',
    'Rounds an edge of a polysurface with a blend rather than an arc: a surface that runs on from the two faces with their own curvature, so far back from the edge at its start and so far at its end. The faces are cut back and all is joined again.',
    async (ui) => {
      const hit = await ui.pickOn('Edge of a polysurface (click near it)', ['brep']);
      if (!hit) return;
      const d0 = await ui.number('Width back from the edge at its start', 1, { min: 1e-9 });
      const d1 = await ui.number('…and at its end', d0, { min: 1e-9 });
      const o = hit.object;
      const edge = ((await occt<NurbsCurve[]>('edgeCurves', { brep: o.brep?.brep, edges: [edgeNear(o, hit.point)] }))[0] as NurbsCurve | undefined) ?? null;
      if (!edge) throw new Error('That edge could not be read.');
      const faces = await ui.busy('Taking the faces apart…', occt<OcShape[]>('explode', { brep: o.brep?.brep }));
      // The two faces the edge lies on: those it stays on along its whole length.
      const [e0, e1] = curveDomain(edge);
      const along = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => curvePoint(edge, e0 + (e1 - e0) * t));
      const unders = await occt<NurbsSurface[]>('untrim', { item: { brep: o.brep?.brep }, margin: 0.5 });
      const onFace = faces.map((_, i) => Math.max(...along.map((p) => dist(p, foot(unders[i] as NurbsSurface, p)))));
      const tolerance = Math.max(ui.doc().tolerance * 10, 1e-5);
      const near = (i: number) => {
        // On the surface is not yet on the face: the face's own triangles must come close too.
        const m = (faces[i] as OcShape).mesh;
        let least = Number.POSITIVE_INFINITY;
        for (let k = 0; k + 2 < m.vertices.length; k += 3) least = Math.min(least, dist(along[2] as Vec3, [m.vertices[k] as number, m.vertices[k + 1] as number, m.vertices[k + 2] as number]));
        return least;
      };
      const pair = faces
        .map((_, i) => i)
        .filter((i) => (onFace[i] as number) <= tolerance)
        .sort((i, j) => near(i) - near(j))
        .slice(0, 2);
      if (pair.length < 2) throw new Error('That edge does not lie between two faces: it is an open edge of the polysurface.');
      const [ia, ib] = pair as [number, number];
      const [sa, sb] = [unders[ia] as NurbsSurface, unders[ib] as NurbsSurface];
      // Each face keeps the side its own middle lies on.
      const middle = (f: OcShape): Vec3 => {
        const v = f.mesh.vertices;
        const c: Vec3 = [0, 0, 0];
        for (let k = 0; k + 2 < v.length; k += 3) for (let x = 0; x < 3; x++) (c[x] as number) += (v[k + x] as number) / (v.length / 3);
        return c;
      };
      const railA = railOn(sa, edge, d0, d1, middle(faces[ia] as OcShape));
      const railB = railOn(sb, edge, d0, d1, middle(faces[ib] as OcShape));
      const blend = blendBetween(sa, railA, sb, railB);
      const asObject = (f: OcShape) => brepObj(ui, f);
      const cutA = await ui.busy('Cutting the first face back…', cutBack(ui, asObject(faces[ia] as OcShape), sa, railA));
      const cutB = await ui.busy('Cutting the second face back…', cutBack(ui, asObject(faces[ib] as OcShape), sb, railB));
      // The faces at the two ends of the edge lose the corner the blend takes away: each is cut along the blend's own end.
      const reach = ui.modelSize() * 0.02 + 1e-6;
      const ends: [NurbsCurve, Vec3][] = [
        [surfaceEdge(blend, 'v0'), curvePoint(edge, e0)],
        [surfaceEdge(blend, 'v1'), curvePoint(edge, e1)],
      ];
      const rest: OcShape[] = [];
      for (const [i, f] of faces.entries()) {
        if (i === ia || i === ib) continue;
        let now: OcShape[] = [f];
        for (const [section, corner] of ends) {
          const s = unders[i] as NurbsSurface;
          if (dist(corner, foot(s, corner)) > tolerance) continue;
          const [u, v] = surfaceClosest(s, corner);
          const cutter = extendCurve(extendCurve(section, reach, 'start', 'Line'), reach, 'end', 'Line');
          const next: OcShape[] = [];
          for (const piece of now) {
            const cut = await occt<{ shapes: OcShape[] }>('trim', {
              target: { brep: piece.brep },
              cutters: [{ curve: cutter }],
              pick: corner,
              direction: surfaceNormal(s, u, v),
              size: ui.modelSize(),
            }).catch(() => null);
            next.push(...(cut ? cut.shapes : [piece]));
          }
          now = next;
        }
        rest.push(...now);
      }
      const joined = await ui.busy(
        'Joining…',
        occt<{ shape: OcShape; naked: number }[]>('join', {
          items: [...rest, ...cutA, ...cutB].map((f) => ({ brep: f.brep })).concat([{ surface: blend } as never]),
          tolerance: Math.max(ui.doc().tolerance * 10, 1e-3),
        }),
      );
      ui.replace(
        [o],
        joined.map((j, i) => ({ ...(i === 0 ? o : fresh(o)), brep: j.shape })),
      );
      const open = o.brep?.solid && !joined.every((j) => j.shape.solid);
      ui.message(
        `The edge is blended, ${fmt(d0, 4)} back at one end and ${fmt(d1, 4)} at the other${joined.length > 1 ? `; the result is in ${joined.length} pieces that did not join` : ''}${open ? '; it did not close against the faces at its ends, so the solid is now open there (ShowEdges shows where)' : ''}.`,
      );
    },
  ),
  cmd(
    'FilletSrfCrv',
    'Surface',
    'Fillet',
    'A fillet of one radius between a surface and a curve: everywhere along the curve, the arc that passes through the curve and touches the surface, on the side of the surface clicked.',
    async (ui) => {
      const hit = await ui.pickOn('Surface, clicked on the side the fillet should touch', SHEETS);
      if (!hit) return;
      const c = crv(await one(ui, 'Curve', ['curve']));
      const radius = await ui.number('Radius', 1, { min: 1e-9 });
      const s = await under(hit.object);
      ui.add([surfObj(ui, filletToCurve(s, c, radius, hit.point), 'Fillet')]);
    },
  ),
  cmd(
    'FilletSrfToRail',
    'Surface',
    'Fillet',
    'A fillet from a rail curve on one surface to another surface: everywhere along the rail, the arc of the ball that touches the first surface there and touches the second too. Its radius changes along the rail as it must.',
    async (ui) => {
      const a = await under(await one(ui, 'Surface the rail lies on', SHEETS));
      const rail = crv(await one(ui, 'Rail curve on it', ['curve']));
      const b = await under(await one(ui, 'Surface to fillet to', SHEETS));
      const made = filletToRail(a, rail, b, ui.modelSize() * 2);
      ui.add([surfObj(ui, made.surface, 'Fillet')]);
      ui.message(`A fillet whose radius runs from ${fmt(made.least, 4)} to ${fmt(made.most, 4)}.`);
    },
  ),
  cmd(
    'ConnectSrf',
    'Surface',
    'Edit',
    'Brings two untrimmed surfaces together at a corner: each is carried on from the edge clicked until it meets the other, and both are cut off where they meet and joined.',
    async (ui) => {
      const a = await ui.pickOn('First surface, clicked near the edge to carry on', ['surface']);
      const b = await ui.pickOn('Second surface, clicked near the edge to carry on', ['surface']);
      if (!a || !b) return;
      if (a.object.id === b.object.id) throw new Error('Pick two different surfaces.');
      let [sa, sb] = [srf(a.object), srf(b.object)];
      const [ea, eb] = [nearestEdge(sa, a.point), nearestEdge(sb, b.point)];
      // What is kept of each is its far side: the picks are moved to the middles of the surfaces, away from the edges that grow.
      const middle = (s: NurbsSurface): Vec3 => surfacePoint(s, (surfaceDomainU(s)[0] + surfaceDomainU(s)[1]) / 2, (surfaceDomainV(s)[0] + surfaceDomainV(s)[1]) / 2);
      const [pa, pb] = [middle(sa), middle(sb)];
      const step = ui.modelSize() * 0.05 + 1e-6;
      for (let tries = 0; tries < 40; tries++) {
        const out = await ui.busy('Bringing them together…', occt<{ met: boolean; shapes: OcShape[] }>('connectSurfaces', { a: { surface: sa }, b: { surface: sb }, pickA: pa, pickB: pb }));
        if (out.met) {
          ui.replace(
            [a.object, b.object],
            out.shapes.map((s) => brepObj(ui, s)),
          );
          return ui.message(
            tries ? `Each surface was carried on by ${fmt(step * tries, 4)} at most, and both were cut off where they meet.` : 'The surfaces crossed already: both were cut off where they meet.',
          );
        }
        sa = extendSurface(sa, ea, step);
        sb = extendSurface(sb, eb, step);
      }
      throw new Error('The two surfaces do not meet however far they are carried on from those edges.');
    },
  ),

  /* ----------------------------------------------------- trimmed surfaces -- */
  cmd(
    'ShrinkTrimmedSrf',
    'Surface',
    'Edit',
    'Cuts the surface under each trimmed face down to what the face uses, with a little to spare round it. The shape does not change; its control points then lie near it.',
    async (ui) => shrink(ui, 0.05),
  ),
  cmd(
    'ShrinkTrimmedSrfToEdge',
    'Surface',
    'Edit',
    'Cuts the surface under each trimmed face down as far as it will go: to the face’s own reach, with nothing to spare. The shape does not change.',
    async (ui) => shrink(ui, 0),
  ),
  cmd('UntrimBorder', 'Surface', 'Edit', 'Takes the outer trims off trimmed surfaces and keeps their holes: each becomes the whole of the surface it lies on, with its holes in it.', async (ui) => {
    const objs = await ui.objects('Trimmed surfaces', ['brep'], { min: 1 });
    let holes = 0;
    const next: ModelObject[] = [];
    for (const o of objs) {
      const out = await ui.busy('Untrimming…', occt<{ shape: OcShape; holes: number }[]>('untrimBorder', { item: ref(o) }));
      out.forEach((f, i) => {
        holes += f.holes;
        next.push({ ...(i === 0 ? o : fresh(o)), brep: f.shape });
      });
    }
    ui.replace(objs, next);
    ui.message(`${plural(next.length, 'surface')} with ${holes === 1 ? 'its' : 'their'} outer trims taken off; ${plural(holes, 'hole')} kept.`);
  }),
  cmd(
    'RefitTrim',
    'Surface',
    'Edit',
    'Makes a trimmed edge of a surface an edge of the surface itself: the surface is made again between its opposite edge and the trim, so that it ends at the trim with no trimming there. The trim must cross the surface from one edge to the opposite one.',
    async (ui) => {
      const hit = await ui.pickOn('Trimmed edge of a surface (click the surface near it)', ['brep']);
      if (!hit) return;
      const o = hit.object;
      if ((o.brep?.faces ?? 1) !== 1) throw new Error('A trimmed surface is needed, not a polysurface of several faces: ExtractSrf takes one out.');
      const trim = ((await occt<NurbsCurve[]>('edgeCurves', { brep: o.brep?.brep, edges: [edgeNear(o, hit.point)] }))[0] as NurbsCurve | undefined) ?? null;
      if (!trim) throw new Error('That edge could not be read.');
      const s = (await occt<NurbsSurface[]>('untrim', { item: ref(o), whole: true }))[0] as NurbsSurface;
      const made = refitted(s, trim, o, Math.max(ui.doc().tolerance, 1e-6));
      // With no other trims, what is left is a surface of its own; otherwise it is trimmed again by the borders that remain.
      const area = surfaceArea(made).area;
      if (Math.abs(area - (o.brep?.area ?? 0)) <= 1e-3 * Math.max(1, area)) {
        const { brep: _, ...plain } = o;
        ui.replace([o], [{ ...plain, kind: 'surface', surface: made }]);
        return ui.message('The trimmed edge is now an edge of the surface itself; the surface is untrimmed.');
      }
      const face = await ui.busy('Trimming it again…', occt<OcShape>('faceOnto', { item: ref(o), face: 0, surface: made }));
      ui.replace([o], [{ ...o, brep: face }]);
      ui.message('The trimmed edge is now an edge of the surface itself; its other trims are kept.');
    },
  ),
  cmd(
    'SplitRefitSurface',
    'Surface',
    'Edit',
    'Splits an untrimmed surface with a curve that crosses it from one edge to the opposite one, and makes both parts again as untrimmed surfaces that end at the curve.',
    async (ui) => {
      const o = await one(ui, 'Surface to split', ['surface']);
      const c = crv(await one(ui, 'Curve that crosses it', ['curve']));
      const s = srf(o);
      const line = crossing(s, c);
      const [lo, hi] = line.way === 'u' ? surfaceDomainV(s) : surfaceDomainU(s);
      const tolerance = Math.max(ui.doc().tolerance, 1e-6);
      const parts = [upTo(s, c, line.way, () => lo, line.at, 'upper', tolerance), upTo(s, c, line.way, line.at, () => hi, 'lower', tolerance)];
      ui.replace(
        [o],
        parts.map((surface, i) => ({ ...(i === 0 ? o : fresh(o)), surface })),
      );
      ui.message(`Split into 2 untrimmed surfaces, of area ${fmt(surfaceArea(parts[0] as NurbsSurface).area, 4)} and ${fmt(surfaceArea(parts[1] as NurbsSurface).area, 4)}.`);
    },
  ),
  cmd('ExtractBadSrf', 'Solid', 'Repair', 'Takes the faulty faces out of polysurfaces, as surfaces of their own (selected), and leaves the rest joined.', async (ui) => {
    const objs = await ui.objects('Polysurfaces', ['brep'], { min: 1 });
    const next: ModelObject[] = [];
    const taken: string[] = [];
    const changed: ModelObject[] = [];
    for (const o of objs) {
      const { bad } = await ui.busy('Checking…', occt<{ bad: number[]; faces: number }>('badFaces', { item: ref(o) }));
      if (!bad.length) continue;
      const out = await occt<{ extracted: OcShape[]; rest: OcShape[] }>('extract', { brep: o.brep?.brep, faces: bad });
      changed.push(o);
      out.rest.forEach((s, i) => {
        next.push({ ...(i === 0 ? o : fresh(o)), brep: s });
      });
      for (const s of out.extracted) {
        const made = { ...fresh(o), brep: s, name: 'Bad surface' };
        next.push(made);
        taken.push(made.id);
      }
    }
    if (!taken.length) return ui.message('No faulty surfaces were found.');
    ui.replace(changed, next);
    ui.select(taken);
    ui.message(`${plural(taken.length, 'faulty surface')} taken out and selected.`);
  }),
  cmd(
    'DraftAnglePoint',
    'Analyze',
    'Surface',
    'Marks the place on an untrimmed surface, nearest the point clicked, where its draft is a given angle: where it leans that many degrees from the pull direction (the construction plane’s z). At 0 the surface stands straight up there.',
    async (ui) => {
      const hit = await ui.pickOn('Surface, clicked near where to look', ['surface']);
      if (!hit) return;
      const s = srf(hit.object);
      const angle = await ui.number('Draft angle in degrees (0 where the surface stands along the pull direction)', 0, { min: -89, max: 89 });
      const pull = ui.cplane().z;
      const [u0, u1] = surfaceDomainU(s);
      const [v0, v1] = surfaceDomainV(s);
      // The draft: how far the surface leans from the pull direction; the normal is square to the pull where it stands straight.
      const draft = (u: number, v: number) => (Math.asin(Math.max(-1, Math.min(1, dot(surfaceNormal(s, u, v), pull)))) * 180) / Math.PI - angle;
      let [u, v] = surfaceClosest(s, hit.point);
      const [hu, hv] = [(u1 - u0) * 1e-4, (v1 - v0) * 1e-4];
      for (let i = 0; i < 80; i++) {
        const f = draft(u, v);
        if (Math.abs(f) < 1e-7) break;
        const gu = (draft(Math.min(u1, u + hu), v) - draft(Math.max(u0, u - hu), v)) / (Math.min(u1, u + hu) - Math.max(u0, u - hu));
        const gv = (draft(u, Math.min(v1, v + hv)) - draft(u, Math.max(v0, v - hv))) / (Math.min(v1, v + hv) - Math.max(v0, v - hv));
        const g2 = gu * gu + gv * gv;
        if (g2 < 1e-18) break;
        // Towards the angle asked for by the shortest way in the surface's parameters, a tenth of the surface at most each step.
        const k = Math.max(-1, Math.min(1, (0.1 * Math.max(u1 - u0, v1 - v0) * Math.sqrt(g2)) / Math.abs(f)));
        u = Math.max(u0, Math.min(u1, u - ((f * gu) / g2) * Math.abs(k)));
        v = Math.max(v0, Math.min(v1, v - ((f * gv) / g2) * Math.abs(k)));
      }
      if (Math.abs(draft(u, v)) > 1e-3) throw new Error(`Nowhere near there does the surface have a draft of ${fmt(angle, 3)}°: it runs from one side of that angle to the other nowhere on the way.`);
      const p = surfacePoint(s, u, v);
      ui.add([make('point', ui.layer(), { point: p }, 'Draft angle point')]);
      ui.message(`The draft is ${fmt(angle, 3)}° at ${p.map((x) => fmt(x, 4)).join(',')}.`);
    },
  ),
];

/** A part of a surface made again up to a curve across it, finely enough that its new edge lies on the curve to within the tolerance. */
function upTo(s: NurbsSurface, c: NurbsCurve, way: 'u' | 'v', lower: (x: number) => number, upper: (x: number) => number, which: 'lower' | 'upper', tolerance: number): NurbsSurface {
  let made = refitBetween(s, way, lower, upper);
  for (let finer = 2; finer <= 16; finer *= 2) {
    // The new edge: the last line of the surface across the way the places run along.
    const edge = surfaceEdge(made, which === 'upper' ? 'v1' : 'v0');
    if (deviation(edge, c).max <= tolerance) break;
    made = refitBetween(s, way, lower, upper, finer);
  }
  return made;
}

/** The surface under a trimmed face, made again between its opposite edge and a trim that crosses it. */
function refitted(s: NurbsSurface, trim: NurbsCurve, o: ModelObject, tolerance: number): NurbsSurface {
  const line = crossing(s, trim);
  const [lo, hi] = line.way === 'u' ? surfaceDomainV(s) : surfaceDomainU(s);
  // The face lies on one side of the trim: the side a point well inside it is on (the middle of the largest triangle it is drawn with).
  const v = o.brep?.mesh.vertices ?? [];
  const t = o.brep?.mesh.triangles ?? [];
  const corner = (i: number): Vec3 => [v[i * 3] as number, v[i * 3 + 1] as number, v[i * 3 + 2] as number];
  let c: Vec3 = [0, 0, 0];
  let largest = -1;
  for (let k = 0; k + 2 < t.length; k += 3) {
    const [p, q, r] = [corner(t[k] as number), corner(t[k + 1] as number), corner(t[k + 2] as number)];
    const n = cross(sub(q, p), sub(r, p));
    const size = Math.hypot(n[0], n[1], n[2]);
    if (size > largest) {
      largest = size;
      c = [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3, (p[2] + q[2] + r[2]) / 3];
    }
  }
  const [cu, cv] = surfaceClosest(s, c);
  const below = line.way === 'u' ? cv < line.at(cu) : cu < line.at(cv);
  return below ? upTo(s, trim, line.way, () => lo, line.at, 'upper', tolerance) : upTo(s, trim, line.way, line.at, () => hi, 'lower', tolerance);
}

async function shrink(ui: CommandUI, margin: number): Promise<void> {
  const objs = await ui.objects('Trimmed surfaces and polysurfaces', ['brep'], { min: 1 });
  let shrunk = 0;
  const old: ModelObject[] = [];
  const next: ModelObject[] = [];
  for (const o of objs) {
    const out = await ui.busy('Shrinking…', occt<{ shapes: OcShape[]; shrunk: number }>('shrink', { item: ref(o), margin }));
    if (!out.shrunk) continue;
    shrunk += out.shrunk;
    old.push(o);
    out.shapes.forEach((s, i) => {
      next.push({ ...(i === 0 ? o : fresh(o)), brep: s });
    });
  }
  if (!shrunk) return ui.message('The surfaces under those faces are already as small as the faces: nothing was changed.');
  ui.replace(old, next);
  ui.message(`The surface under ${plural(shrunk, 'face')} was cut down to what the face uses${margin ? ', with a little to spare' : ''}.`);
}
