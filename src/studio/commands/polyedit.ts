/**
 * Meshes and SubD cages worked on face by face and edge by edge: edges bevelled and expanded
 * into faces, faces inset and merged, loops of edges put in, points and edges added, holes
 * filled, points and edges slid, edges spun; faces, edges and friendly curves selected; SubDs
 * packed, made the same all round an axis, and freed of symmetry; pipe frames round curves;
 * and meshes cut by meshes and by curves.
 */
import { add, cross, curvePoint, dist, dot, length, lerp, type NurbsCurve, type NurbsSurface, placeKey, polyline, scale, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import { closestOnMesh, type TriMesh } from '../../lib/nurbs/mesh';
import { edgeId, edgesOf, facesWithin, type PolyMesh } from '../../lib/nurbs/mesh-edit';
import { cutMeshBy, meshSelfIntersections } from '../../lib/nurbs/mesh-more';
import { DEFAULT_MATERIAL, type ModelObject, make } from '../../lib/nurbs/model';
import { curveArea, curvePlane, fitPlane, offsetCurve, samples } from '../../lib/nurbs/more';
import { type OcShape, occt, type ShapeRef } from '../../lib/nurbs/occt';
import {
  bevelEdge,
  cornerOn,
  cutRing,
  divideFace,
  faceMiddle,
  faceNormalOf,
  facePacks,
  holeRing,
  insetFace,
  mergeFaces,
  pipeFrame,
  radialOrder,
  radiate,
  ringOf,
  spinEdge,
} from '../../lib/nurbs/poly-tools';
import type { Cage } from '../../lib/nurbs/subd';
import { polygonsOf } from '../grips';
import type { Command, CommandUI, Parts } from '../types';
import { hasFreeEnds, isFriendlyShape } from '../uphold';
import { cmd, crv, curveObj, fmt, fresh, meshObj, needPoint, one, rad, trianglesOf, yes } from './kit';
import { alongEdge, closeMesh, edgeNear, faceNearPoly, openMesh, plural, points, vertexNear } from './more-kit';

type SubD = NonNullable<ModelObject['subd']>;
const POLY = ['mesh', 'subd'] as const;
const tol = (ui: CommandUI): number => Math.max(ui.doc().tolerance, 1e-6);

/** A mesh or a SubD cage opened to be worked on as faces round corners, and put back afterwards. */
interface Open {
  readonly object: ModelObject;
  readonly poly: PolyMesh;
  put(edited: PolyMesh): ModelObject;
}
function open(o: ModelObject): Open {
  if (o.subd) {
    const cage = o.subd.cage;
    const key = (v: readonly number[]) => placeKey(v);
    // Creases are kept by where they lie: the numbers of the corners change as faces are made and unmade.
    const sharp = new Set(
      (cage.creases ?? []).map((k) =>
        k
          .split('-')
          .map((i) => key(cage.vertices[Number(i)] as Vec3))
          .sort()
          .join('|'),
      ),
    );
    return {
      object: o,
      poly: { vertices: cage.vertices.map((v) => [...v] as Vec3), faces: cage.faces.map((f) => [...f]) },
      put: (edited) => {
        const creases = [...edgesOf(edited).values()].filter((e) => sharp.has([key(edited.vertices[e.a] as Vec3), key(edited.vertices[e.b] as Vec3)].sort().join('|'))).map((e) => edgeId(e.a, e.b));
        const next: Cage = { vertices: edited.vertices, faces: edited.faces, ...(creases.length ? { creases } : {}) };
        // Packs are of the faces as they were: they are worked out again when asked for.
        const { packs: _, ...kept } = o.subd as SubD;
        return { ...o, subd: { ...kept, cage: next } };
      },
    };
  }
  const opened = openMesh(o);
  return { object: o, poly: opened.poly, put: (edited) => closeMesh(o, opened, edited) };
}
const pick = async (ui: CommandUI, prompt = 'Mesh or SubD'): Promise<Open> => open(await one(ui, prompt, POLY));

/** The faces of an object as it keeps them, with corners in one place counted as one for finding neighbours. */
function ownFaces(o: ModelObject): { own: PolyMesh; joined: PolyMesh; same: number[] } {
  const got = polygonsOf(o);
  if (!got) throw new Error('A mesh or a SubD is needed.');
  const own: PolyMesh = { vertices: got.vertices, faces: got.faces.map((f) => [...f]) };
  const where = new Map<string, number>();
  const same = own.vertices.map((v) => {
    const key = placeKey(v);
    if (!where.has(key)) where.set(key, where.size);
    return where.get(key) as number;
  });
  return { own, joined: { vertices: own.vertices, faces: own.faces.map((f) => f.map((v) => same[v] as number)) }, same };
}
function setParts(ui: CommandUI, o: ModelObject, part: Parts): void {
  ui.parts(new Map([...ui.parts(), [o.id, part]]));
}

async function bevel(ui: CommandUI, subdOnly: boolean): Promise<void> {
  const o = await one(ui, subdOnly ? 'SubD' : 'Mesh or SubD', subdOnly ? ['subd'] : POLY);
  const got = open(o);
  const width = await ui.number(subdOnly ? 'Width of the faces the edges become, to each side' : 'Width of the bevel, back from the edge on each side', 1, { min: 1e-9 });
  const segments = subdOnly ? 1 : Math.round(await ui.number('Segments (1 is a flat chamfer; more are rounded)', 1, { min: 1, max: 32 }));
  const at = await points(ui, 'Click near the middle of each edge', 1);
  let poly = got.poly;
  for (const q of at) {
    const [a, b] = edgeNear(poly, q);
    poly = bevelEdge(poly, a, b, width, segments);
  }
  ui.replace([o], [got.put(poly)]);
  ui.message(`${plural(at.length, 'edge')} ${subdOnly ? 'expanded into faces' : 'bevelled'}, ${fmt(width, 4)} wide to each side${segments > 1 ? `, in ${segments} segments` : ''}.`);
}

/** A flat face of a polysurface inset: the face is made again as a smaller face inside a ring, both on its own surface. */
async function insetBrep(ui: CommandUI, o: ModelObject, distance: number, at: readonly Vec3[]): Promise<void> {
  let body = o.brep as OcShape;
  for (const q of at) {
    const near = await occt<{ face: number }>('nearest', { item: { brep: body.brep }, point: [...q] });
    const loops = (await occt<{ loops: NurbsCurve[][] }[]>('faceBorders', { item: { brep: body.brep }, faces: [near.face] }))[0]?.loops ?? [];
    if (loops.length !== 1 || loops[0]?.length !== 1) throw new Error('Only a face with one border and no holes can be inset.');
    const outer = (loops[0] as NurbsCurve[])[0] as NurbsCurve;
    const pl = curvePlane(outer);
    if (!pl) throw new Error('Only flat faces of a polysurface can be inset.');
    const size = curveArea(outer)?.area ?? 0;
    // The border moved to the side that makes it smaller.
    const inner = [offsetCurve(outer, distance, pl), offsetCurve(outer, -distance, pl)].map((c) => ({ c, area: curveArea(c)?.area ?? Number.POSITIVE_INFINITY })).sort((x, y) => x.area - y.area)[0];
    if (!inner || !(inner.area < size) || !(inner.area > 0)) throw new Error('That is further than the face is wide: its edges would pass one another.');
    const under = (await occt<NurbsSurface[]>('untrim', { item: { brep: body.brep }, faces: [near.face], whole: true }))[0] as NurbsSurface;
    const faces = await occt<OcShape[]>('explode', { brep: body.brep });
    const ring = await occt<OcShape>('trimmedBy', { surface: under, loops: [[outer], [inner.c]] });
    const middle = await occt<OcShape>('trimmedBy', { surface: under, loops: [[inner.c]] });
    const items: ShapeRef[] = [...faces.filter((_, i) => i !== near.face).map((f) => ({ brep: f.brep })), { brep: ring.brep }, { brep: middle.brep }];
    const joined = await ui.busy('Insetting…', occt<{ shape: OcShape }[]>('join', { items, tolerance: tol(ui) }));
    if (joined.length !== 1) throw new Error('The polysurface came apart when its face was made again: nothing was changed.');
    body = (joined[0] as (typeof joined)[number]).shape;
  }
  ui.replace([o], [{ ...o, brep: body }]);
}

/** The cutter a curve makes: a wall through the curve, reaching a long way either side along a direction. */
function wallOf(c: NurbsCurve, direction: Vec3, reach: number): TriMesh {
  const pts = samples(c, 12).map((x) => x.p);
  const positions: number[] = [];
  const indices: number[] = [];
  for (const p of pts) positions.push(...add(p, scale(direction, -reach)), ...add(p, scale(direction, reach)));
  for (let i = 0; i + 1 < pts.length; i++) indices.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
  return { positions, indices };
}

export const POLY_EDIT_COMMANDS: readonly Command[] = [
  cmd(
    'Bevel',
    'Mesh',
    'Edit',
    'Bevels edges of a mesh or a SubD cage: each edge becomes a strip of faces, so far back on either side, flat with one segment and rounded with more. Edges that meet are bevelled one after another.',
    async (ui) => bevel(ui, false),
  ),
  cmd('SubDExpandEdges', 'SubD', 'Edit', 'Expands edges of a SubD cage into faces: each edge becomes a face, so wide to each side, and the faces beside it draw back.', async (ui) => bevel(ui, true)),
  cmd(
    'Inset',
    'Mesh',
    'Edit',
    'Insets faces of a mesh, a SubD cage or a polysurface: each face is made smaller inside itself, its edges moved a distance towards its middle, with a ring of faces between. On a polysurface the face must be flat, with no holes.',
    async (ui) => {
      const o = await one(ui, 'Mesh, SubD or polysurface', ['mesh', 'subd', 'brep']);
      const distance = await ui.number('Distance in from the edges', 1, { min: 1e-9 });
      const at = await points(ui, 'Click each face', 1);
      if (o.brep) await insetBrep(ui, o, distance, at);
      else {
        const got = open(o);
        let poly = got.poly;
        for (const q of at) poly = insetFace(poly, faceNearPoly(poly, q), distance);
        ui.replace([o], [got.put(poly)]);
      }
      ui.message(`${plural(at.length, 'face')} inset by ${fmt(distance, 4)}.`);
    },
  ),
  cmd(
    'InsertEdge',
    'Mesh',
    'Edit',
    'Puts a loop of edges into a mesh of quads or a SubD cage. Ring: across the ring of the edge you click, dividing every quad of the ring in two. Loop: beside the loop the edge you click belongs to, on the side you show.',
    async (ui) => {
      const got = await pick(ui);
      const mode = await ui.choice('Put the edges', ['Ring', 'Loop'] as const, 'Ring');
      const t = await ui.number(mode === 'Ring' ? 'How far across each edge (0 to 1)' : 'How far from the loop, as a share of the faces beside it (0 to 1)', 0.5, { min: 0.001, max: 0.999 });
      const q = await needPoint(ui, mode === 'Ring' ? 'Click an edge the new loop is to cross' : 'Click an edge of the loop', { from: null });
      const [a, b] = edgeNear(got.poly, q);
      let ring = ringOf(got.poly, a, b);
      if (mode === 'Loop') {
        const side = await needPoint(ui, 'Click on the side of the loop the new edges go', { from: null });
        const users = edgesOf(got.poly).get(edgeId(a, b))?.faces ?? [];
        const face = users.reduce(
          (best, f) => (dist(faceMiddle(got.poly, got.poly.faces[f] as number[]), side) < dist(faceMiddle(got.poly, got.poly.faces[best] as number[]), side) ? f : best),
          users[0] as number,
        );
        const quad = got.poly.faces[face] as number[];
        if (quad.length !== 4) throw new Error('The face on that side of the loop is not a quad.');
        const i = quad.indexOf(a);
        const outer = quad[(i + 1) % 4] === b ? (quad[(i + 3) % 4] as number) : (quad[(i + 1) % 4] as number);
        ring = ringOf(got.poly, a, outer);
      }
      if (!ring.faces.length) throw new Error('That edge has no quad beside it to cut across.');
      const made = cutRing(got.poly, ring, t);
      const next = got.put(made.mesh);
      ui.replace([got.object], [next]);
      ui.message(`A ${ring.closed ? 'closed loop' : 'run'} of ${plural(made.loop.length, 'edge')} was put in, across ${plural(ring.faces.length, 'face')}.`);
    },
  ),
  cmd(
    'InsertPoint',
    'Mesh',
    'Edit',
    'Adds corners to the edges of a mesh or a SubD cage where you click, and an edge between each corner and the next when both lie on one face (the face is divided).',
    async (ui) => {
      const got = await pick(ui);
      const at = await points(ui, 'Click on edges', 1);
      const poly: PolyMesh = { vertices: got.poly.vertices.map((v) => [...v] as Vec3), faces: got.poly.faces.map((f) => [...f]) };
      const before = poly.vertices.length;
      let edges = 0;
      let last: number | null = null;
      for (const q of at) {
        const [a, b] = edgeNear(poly, q);
        const w = cornerOn(poly, a, b, alongEdge(poly, a, b, q));
        if (last !== null && last !== w && divideFace(poly, last, w)) edges++;
        last = w;
      }
      ui.replace([got.object], [got.put(poly)]);
      ui.message(`${plural(poly.vertices.length - before, 'corner')} and ${plural(edges, 'edge')} added.`);
    },
  ),
  cmd(
    'Fill',
    'Mesh',
    'Edit',
    'Fills a hole in a mesh or a SubD cage: click one of the open edges round it. Face makes one face of the whole ring; Fan makes triangles about its middle.',
    async (ui) => {
      const got = await pick(ui);
      const q = await needPoint(ui, 'Click an open edge of the hole', { from: null });
      const how = await ui.choice('Fill it with', ['Face', 'Fan'] as const, 'Face');
      const [a, b] = edgeNear(got.poly, q);
      const ring = holeRing(got.poly, a, b);
      const poly: PolyMesh = { vertices: [...got.poly.vertices], faces: got.poly.faces.map((f) => [...f]) };
      if (how === 'Face') poly.faces.push(ring);
      else {
        poly.vertices.push(faceMiddle(poly, ring));
        const mid = poly.vertices.length - 1;
        for (let i = 0; i < ring.length; i++) poly.faces.push([ring[i] as number, ring[(i + 1) % ring.length] as number, mid]);
      }
      ui.replace([got.object], [got.put(poly)]);
      ui.message(`The hole of ${plural(ring.length, 'edge')} was filled with ${how === 'Face' ? 'one face' : plural(ring.length, 'triangle')}.`);
    },
  ),
  cmd('MergeFaces', 'Mesh', 'Edit', 'Makes one face of several faces of a mesh or a SubD cage that join into one patch.', async (ui) => {
    const got = await pick(ui);
    const at = await points(ui, 'Click each face', 2);
    const faces = [...new Set(at.map((q) => faceNearPoly(got.poly, q)))];
    ui.replace([got.object], [got.put(mergeFaces(got.poly, faces))]);
    ui.message(`${plural(faces.length, 'face')} made one.`);
  }),
  cmd(
    'Slide',
    'Mesh',
    'Edit',
    'Slides a corner of a mesh or a SubD cage along one of its edges, or an edge along the edges at its ends: so far towards the neighbours on the side you show, as a share of the way.',
    async (ui) => {
      const got = await pick(ui);
      const what = await ui.choice('Slide a', ['Vertex', 'Edge'] as const, 'Vertex');
      const q = await needPoint(ui, what === 'Vertex' ? 'Click the corner to slide' : 'Click the edge to slide', { from: null });
      const towards = await needPoint(ui, 'Click on the side to slide towards', { from: q });
      const share = await ui.number('How far, as a share of the way (0 to 1)', 0.5, { min: 0, max: 1 });
      const poly: PolyMesh = { vertices: got.poly.vertices.map((v) => [...v] as Vec3), faces: got.poly.faces };
      const edges = [...edgesOf(poly).values()];
      const neighbours = (v: number) => edges.filter((e) => e.a === v || e.b === v).map((e) => (e.a === v ? e.b : e.a));
      const nearestTo = (list: readonly number[], p: Vec3) =>
        list.reduce((best, v) => (dist(got.poly.vertices[v] as Vec3, p) < dist(got.poly.vertices[best] as Vec3, p) ? v : best), list[0] as number);
      if (what === 'Vertex') {
        const v = vertexNear(poly, q);
        const to = nearestTo(neighbours(v), towards);
        poly.vertices[v] = lerp(got.poly.vertices[v] as Vec3, got.poly.vertices[to] as Vec3, share);
      } else {
        const [a, b] = edgeNear(poly, q);
        const users = edgesOf(poly).get(edgeId(a, b))?.faces ?? [];
        const face = users.reduce(
          (best, f) => (dist(faceMiddle(poly, poly.faces[f] as number[]), towards) < dist(faceMiddle(poly, poly.faces[best] as number[]), towards) ? f : best),
          users[0] as number,
        );
        const ring = poly.faces[face] as number[];
        for (const [v, other] of [
          [a, b],
          [b, a],
        ] as const) {
          const i = ring.indexOf(v);
          const along = ring[(i + 1) % ring.length] === other ? (ring[(i + ring.length - 1) % ring.length] as number) : (ring[(i + 1) % ring.length] as number);
          poly.vertices[v] = lerp(got.poly.vertices[v] as Vec3, got.poly.vertices[along] as Vec3, share);
        }
      }
      ui.replace([got.object], [got.put(poly)]);
      ui.message(`The ${what === 'Vertex' ? 'corner' : 'edge'} was slid ${fmt(share * 100, 2)}% of the way.`);
    },
  ),
  cmd(
    'SubDSpinEdge',
    'SubD',
    'Edit',
    'Spins an edge between two faces of a SubD cage or a mesh: each of its ends steps on to the next corner round the two faces, so the two faces are divided another way.',
    async (ui) => {
      const got = await pick(ui, 'SubD or mesh');
      const q = await needPoint(ui, 'Click the edge to spin', { from: null });
      const [a, b] = edgeNear(got.poly, q);
      ui.replace([got.object], [got.put(spinEdge(got.poly, a, b))]);
      ui.message('The edge was spun on by one corner at each end.');
    },
  ),

  /* -------------------------------------------------------------- selecting -- */
  cmd(
    'SelFacesToBoundary',
    'Select',
    'Mesh parts',
    'Picks the faces of a mesh or a SubD that lie inside a boundary of edges: the edges already picked on it, with any you click now, and its open edges. Click a face inside.',
    async (ui) => {
      const o = await one(ui, 'Mesh or SubD', POLY);
      const { own, joined, same } = ownFaces(o);
      const walls: [number, number][] = (ui.parts().get(o.id)?.edges ?? []).map(([a, b]) => [same[a] as number, same[b] as number]);
      for (const q of await points(ui, 'Click edges of the boundary')) walls.push(edgeNear(joined, q));
      const inside = await needPoint(ui, 'Click a face inside the boundary', { from: null });
      const faces = facesWithin(joined, faceNearPoly(own, inside), walls);
      setParts(ui, o, { faces });
      ui.message(`${plural(faces.length, 'face')} inside the boundary picked.`);
    },
  ),
  cmd('SelMeshEdges', 'Select', 'Mesh parts', 'Picks the edges of meshes where the faces on either side turn from one another by an angle or more; open edges are picked too if asked.', async (ui) => {
    const objs = await ui.objects('Meshes', ['mesh'], { min: 1 });
    const angle = await ui.number('Least angle between the faces, in degrees', 20, { min: 0, max: 180 });
    const naked = await yes(ui, 'Open edges too', false);
    const next = new Map(ui.parts());
    let total = 0;
    for (const o of objs) {
      const { own, joined } = ownFaces(o);
      const edges: [number, number][] = [];
      for (const e of edgesOf(joined).values()) {
        const sharp =
          e.faces.length === 2 &&
          Math.acos(Math.max(-1, Math.min(1, dot(faceNormalOf(own, own.faces[e.faces[0] as number] as number[]), faceNormalOf(own, own.faces[e.faces[1] as number] as number[]))))) >=
            rad(angle) - 1e-9;
        if (!sharp && !(naked && e.faces.length === 1)) continue;
        // Named by the corners the first of its faces uses for it.
        const [jf, f] = [joined.faces[e.faces[0] as number] as number[], own.faces[e.faces[0] as number] as number[]];
        const i = jf.findIndex((v, k) => edgeId(v, jf[(k + 1) % jf.length] as number) === edgeId(e.a, e.b));
        edges.push([f[i] as number, f[(i + 1) % f.length] as number]);
      }
      total += edges.length;
      if (edges.length) next.set(o.id, { ...next.get(o.id), edges });
    }
    ui.parts(next);
    ui.message(`${plural(total, 'edge')} picked where faces turn ${fmt(angle, 3)}° or more${naked ? ', or are open' : ''}.`);
  }),
  cmd('SelSubDEdges', 'Select', 'Mesh parts', 'Picks edges of SubDs by kind: creased, smooth, open (on a border), or shared by more than two faces.', async (ui) => {
    const objs = await ui.objects('SubDs', ['subd'], { min: 1 });
    const kind = await ui.choice('Edges that are', ['Crease', 'Smooth', 'Boundary', 'NonManifold'] as const, 'Crease');
    const next = new Map(ui.parts());
    let total = 0;
    for (const o of objs) {
      const cage = (o.subd as SubD).cage;
      const sharp = new Set(cage.creases ?? []);
      const edges = [...edgesOf({ vertices: [...cage.vertices] as Vec3[], faces: cage.faces.map((f) => [...f]) }).values()]
        .filter((e) => {
          const key = edgeId(e.a, e.b);
          if (kind === 'Boundary') return e.faces.length === 1;
          if (kind === 'NonManifold') return e.faces.length > 2;
          return e.faces.length === 2 && sharp.has(key) === (kind === 'Crease');
        })
        .map((e) => [e.a, e.b] as [number, number]);
      total += edges.length;
      if (edges.length) next.set(o.id, { ...next.get(o.id), edges });
      else next.delete(o.id);
    }
    ui.parts(next);
    ui.message(`${plural(total, `${kind === 'NonManifold' ? 'non-manifold' : kind.toLowerCase()} edge`)} picked.`);
  }),
  cmd(
    'SelSubDFriendlyCrv',
    'Select',
    'By shape',
    'Selects curves of the kind SubD edges are: degree 3, not rational, with even knots, and ends free of curvature (MakeSubDFriendly makes them).',
    async (ui) => {
      const hits = ui.all().filter((o) => o.curve && !o.hidden && !o.locked && isFriendlyShape(o.curve) && hasFreeEnds(o.curve, 1e-6));
      ui.select([...ui.selection().map((o) => o.id), ...hits.map((o) => o.id)]);
      ui.message(`${plural(hits.length, 'SubD-friendly curve')} added to the selection.`);
    },
  ),
  cmd(
    'SubDUnfriend',
    'Curve',
    'Rebuild',
    'Frees the held control points of SubD-friendly curves: the second point from each end, which MakeSubDFriendly holds where the end stays free of curvature, can then be moved like any other. The curves do not change shape.',
    async (ui) => {
      const objs = (await ui.objects('SubD-friendly curves', ['curve'], { min: 1 })).filter((o) => o.friendly);
      if (!objs.length) return ui.message('None of those curves has held points: only curves made friendly by MakeSubDFriendly have.');
      ui.replace(
        objs,
        objs.map(({ friendly: _, ...rest }) => rest),
      );
      ui.message(`The held points of ${plural(objs.length, 'curve')} are free to move.`);
    },
  ),

  /* ------------------------------------------------------------------- SubD -- */
  cmd(
    'MultiPipe',
    'SubD',
    'Create',
    'Builds a SubD frame of pipes round curves: the curves are cut where they meet, each piece becomes a pipe, and where pieces meet the pipes run into one another in a smooth joint.',
    async (ui) => {
      const objs = await ui.objects('Curves of the frame', ['curve'], { min: 1 });
      const radius = await ui.number('Radius of the pipes', 1, { min: 1e-9 });
      const capped = await yes(ui, 'Close the free ends', true);
      const cage = pipeFrame(objs.map(crv), radius, tol(ui), capped);
      const made = make('subd', ui.layer(), { subd: { cage, level: 3 }, material: DEFAULT_MATERIAL }, 'Pipe frame');
      ui.add([made]);
      ui.message(`A frame of pipes of radius ${fmt(radius, 4)} round ${plural(objs.length, 'curve')}: ${plural(cage.faces.length, 'face')} in its cage.`);
    },
  ),
  cmd(
    'PackSubDFaces',
    'SubD',
    'Edit',
    'Packs the faces of SubDs into grids again: quads that join into rows and columns, bounded by creases, open edges and the lines of edges from every corner where other than four faces meet. SetPerFaceColorByFacePack colours the faces by pack.',
    async (ui) => {
      const objs = await ui.objects('SubDs', ['subd'], { min: 1 });
      let total = 0;
      ui.replace(
        objs,
        objs.map((o) => {
          const cage = (o.subd as SubD).cage;
          const packs = facePacks({ vertices: [...cage.vertices] as Vec3[], faces: cage.faces.map((f) => [...f]) }, cage.creases ?? []);
          total += new Set(packs).size;
          return { ...o, subd: { ...(o.subd as SubD), packs } };
        }),
      );
      ui.message(`The faces of ${plural(objs.length, 'SubD')} were packed into ${plural(total, 'grid')}.`);
    },
  ),
  cmd(
    'Radiate',
    'SubD',
    'Edit',
    'Makes a SubD the same all round an axis: what of it lies in the first wedge is kept and copied round, so many times. Its points then move together: move one, and its images round the axis follow (RemoveSymmetry frees them).',
    async (ui) => {
      const o = await one(ui, 'SubD', ['subd']);
      const a = await needPoint(ui, 'A point on the axis', { from: null });
      const b = (await ui.point('Another point on the axis (Enter for straight up from the construction plane)', { from: a, optional: true })) ?? add(a, ui.cplane().z);
      if (dist(a, b) < 1e-12) throw new Error('The axis needs two different points.');
      const count = Math.round(await ui.number('How many times round', 4, { min: 2, max: 360 }));
      const start = (await ui.point('A point in the direction the first wedge starts from (Enter for the construction plane’s x)', { from: a, optional: true })) ?? add(a, ui.cplane().x);
      const axis = unit(sub(b, a));
      const from = sub(start, a);
      if (length(sub(from, scale(axis, dot(from, axis)))) < 1e-9) throw new Error('The start direction must point away from the axis.');
      const got = open(o);
      const made = radiate(got.poly, a, axis, count, from, tol(ui));
      const next = got.put(made);
      ui.replace([o], [{ ...next, subd: { ...(next.subd as SubD), symmetry: { kind: 'radial', origin: a, axis, count } } }]);
      ui.message(`The SubD is the same ${count} times round the axis: ${plural(made.faces.length, 'face')} in its cage. Its points move together.`);
    },
  ),
  cmd('RadiateFind', 'SubD', 'Edit', 'Finds how many times round an axis a SubD is already the same, and holds it to that: its points then move together, as after Radiate.', async (ui) => {
    const o = await one(ui, 'SubD', ['subd']);
    const a = await needPoint(ui, 'A point on the axis', { from: null });
    const b = (await ui.point('Another point on the axis (Enter for straight up from the construction plane)', { from: a, optional: true })) ?? add(a, ui.cplane().z);
    if (dist(a, b) < 1e-12) throw new Error('The axis needs two different points.');
    const cage = (o.subd as SubD).cage;
    const count = radialOrder({ vertices: [...cage.vertices] as Vec3[], faces: cage.faces.map((f) => [...f]) }, a, unit(sub(b, a)), tol(ui));
    if (count < 2) throw new Error('Round that axis the SubD is not the same at any turn: its points do not fall on one another.');
    ui.replace([o], [{ ...o, subd: { ...(o.subd as SubD), symmetry: { kind: 'radial', origin: a, axis: unit(sub(b, a)), count } } }]);
    ui.message(`The SubD is the same ${count} times round that axis (every ${fmt(360 / count, 4)}°). Its points now move together.`);
  }),
  cmd('RemoveSymmetry', 'SubD', 'Edit', 'Frees SubDs of the symmetry Reflect, Radiate or RadiateFind hold them to: their shape stays, and their points move on their own again.', async (ui) => {
    const objs = (await ui.objects('SubDs', ['subd'], { min: 1 })).filter((o) => o.subd?.symmetry);
    if (!objs.length) return ui.message('None of those SubDs is held to a symmetry.');
    ui.replace(
      objs,
      objs.map((o) => {
        const { symmetry: _, ...rest } = o.subd as SubD;
        return { ...o, subd: rest };
      }),
    );
    ui.message(`${plural(objs.length, 'SubD')} freed of ${objs.length === 1 ? 'its' : 'their'} symmetry.`);
  }),

  /* ----------------------------------------------------------------- meshes -- */
  cmd('MeshSelfIntersect', 'Mesh', 'Edit', 'The polylines along which meshes cut through themselves.', async (ui) => {
    const objs = await ui.objects('Meshes', ['mesh'], { min: 1 });
    const made = objs.flatMap((o) => meshSelfIntersections(trianglesOf(o)).map((pts) => ({ ...curveObj(ui, polyline(pts), 'Self-intersection'), layer: o.layer })));
    ui.add(made);
    ui.message(made.length ? `${plural(made.length, 'curve')} where the meshes cut through themselves.` : 'Those meshes do not cut through themselves.');
  }),
  cmd('MeshTrim', 'Mesh', 'Edit', 'Trims a mesh with other meshes that pass through it: the mesh is cut where they cross, and the part you click is taken away.', async (ui) => {
    const cutters = await ui.objects('Cutting meshes', ['mesh'], { min: 1 });
    const o = await one(ui, 'Mesh to trim', ['mesh']);
    if (cutters.some((c) => c.id === o.id)) throw new Error('A mesh cannot trim itself: pick other meshes to cut with.');
    const at = await needPoint(ui, 'Click the part to trim away', { from: null });
    let pieces = [trianglesOf(o)];
    for (const c of cutters) pieces = pieces.flatMap((p) => cutMeshBy(p, trianglesOf(c), tol(ui)));
    if (pieces.length < 2) throw new Error('The cutting meshes do not cut right through that mesh: nothing was trimmed.');
    const gone = pieces.reduce((best, p, i) => (closestOnMesh(p, at).distance < closestOnMesh(pieces[best] as TriMesh, at).distance ? i : best), 0);
    const kept = pieces.filter((_, i) => i !== gone);
    ui.replace(
      [o],
      kept.map((p, i) => ({ ...(i === 0 ? o : fresh(o)), mesh: { positions: [...p.positions], indices: [...p.indices] } })),
    );
    ui.message(`The mesh was cut into ${pieces.length} parts and one was trimmed away; ${plural(kept.length, 'part')} left.`);
  }),
  cmd(
    'SplitMeshWithCurve',
    'Mesh',
    'Edit',
    'Divides a mesh along a curve drawn on it or near it: the mesh is cut where the curve, pushed through it square to the mesh, passes, and comes apart there. A curve that does not reach right across (or close on itself) leaves the mesh whole.',
    async (ui) => {
      const o = await one(ui, 'Mesh', ['mesh']);
      const c = crv(await one(ui, 'Curve', ['curve']));
      const mesh = trianglesOf(o);
      const mid = curvePoint(c, ((c.knots[0] as number) + (c.knots[c.knots.length - 1] as number)) / 2);
      const hit = closestOnMesh(mesh, mid);
      const i = hit.face * 3;
      const P = (k: number): Vec3 => [
        mesh.positions[(mesh.indices[i + k] as number) * 3] as number,
        mesh.positions[(mesh.indices[i + k] as number) * 3 + 1] as number,
        mesh.positions[(mesh.indices[i + k] as number) * 3 + 2] as number,
      ];
      const normal = unit(cross(sub(P(1), P(0)), sub(P(2), P(0))));
      // A flat curve seen edge on would make no wall: such a curve is pushed along the mesh's normal only if it does not lie along it.
      const pl = curvePlane(c) ?? fitPlane(samples(c, 4).map((x) => x.p));
      const way = pl && Math.abs(dot(pl.z, normal)) < 0.05 ? pl.z : normal;
      const pieces = cutMeshBy(mesh, wallOf(c, way, ui.modelSize()), tol(ui));
      if (pieces.length < 2) return ui.message('The curve does not cut the mesh right through: it stays whole. (The curve must reach across the mesh, or close on itself.)');
      const made = pieces.map((p, k) => ({ ...(k === 0 ? o : { ...meshObj(ui, p, o.name), layer: o.layer }), mesh: { positions: [...p.positions], indices: [...p.indices] } }));
      ui.replace([o], made);
      ui.select(made.map((m) => m.id));
      ui.message(`The mesh was divided into ${plural(pieces.length, 'part')} along the curve.`);
    },
  ),
];
