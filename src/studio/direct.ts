/**
 * Direct modelling: what happens to an object when picked faces, edges or corners of it are
 * moved, turned or stretched, pulled out into something new, copied, or taken away.
 */
import { add, applyMatrix, dist, dot, extrude, length, type Matrix, type NurbsCurve, scale, sub, transformCurve, translation, type Vec3 } from '../lib/nurbs/core';
import { type PolyMesh, pulledParts, tidy, toMeshData } from '../lib/nurbs/mesh-edit';
import { boundsOf, DEFAULT_MATERIAL, type ModelObject, make, solidCorners } from '../lib/nurbs/model';
import { curvePlane, isClosedCurve, samples } from '../lib/nurbs/more';
import { type OcShape, occt } from '../lib/nurbs/occt';
import { tidyCage } from '../lib/nurbs/subd-more';
import { transform } from './commands/kit';
import { closeMesh, openMesh } from './commands/more-kit';
import { polygonsOf } from './grips';
import type { Session } from './session';
import { type FaceInfo, fromPoly, holeIn, inFace, outOf, type Poly, polyOf, pulledFaces, rimsOf, withHoles } from './solid-parts';
import type { Parts } from './types';

const span = (o: ModelObject): number => {
  const b = boundsOf([o]);
  return b ? dist(b.min, b.max) : 1;
};

/**
 * A solid or polysurface with some of its corners moved.  One whose edges are all straight is made
 * again through its new corners, whatever the move.  One with curved edges can have flat faces
 * moved out and in, and holes moved along the face they are in: `part` says which faces were meant.
 * `went` is where the corners are then, which is not always all the way they were taken.
 */
export async function reshaped(o: ModelObject, moved: ReadonlyMap<number, Vec3>, part: Parts | undefined, tolerance: number): Promise<{ shapes: OcShape[]; went: ReadonlyMap<number, Vec3> }> {
  const body = o.brep as OcShape;
  const was = solidCorners(body);
  let poly: Poly | null = null;
  try {
    poly = await polyOf(body, tolerance);
  } catch {
    // Some of its edges are curved.
  }
  if (poly) {
    for (const [i, to] of moved) {
      const from = was[i] as Vec3;
      const k = poly.verts.reduce((best, v, j) => (dist(v, from) < dist(poly?.verts[best] as Vec3, from) ? j : best), 0);
      poly.verts[k] = to;
    }
    const shapes = await fromPoly(poly, tolerance);
    if (!shapes.length) throw new Error('Nothing of the solid would be left.');
    return { shapes, went: moved };
  }
  const steps = [...moved].map(([i, to]) => sub(to, was[i] as Vec3));
  const by = steps[0];
  if (!by) return { shapes: [body], went: moved };
  const eps = Math.max(tolerance, 1e-9);
  if (!steps.every((s) => dist(s, by) <= eps)) throw new Error('A solid with curved edges can have its faces moved, not turned or stretched.');
  const faces = part?.faces ?? [];
  if (!faces.length || part?.rims?.length || part?.vertices?.length)
    throw new Error('Only solids whose edges are all straight can have single edges and corners moved. On this one, flat faces can be moved out and in, and holes along the face they are in.');
  const out = await movedFaces(body, faces, by, span(o), tolerance);
  return { shapes: [out.shape], went: new Map([...moved.keys()].map((i) => [i, add(was[i] as Vec3, out.step)])) };
}

/** Faces of a solid with curved edges moved: flat ones out or in, the walls of a hole along the face it opens in; and the step they made. */
async function movedFaces(body: OcShape, faces: readonly number[], by: Vec3, size: number, tolerance: number): Promise<{ shape: OcShape; step: Vec3 }> {
  const info = await occt<FaceInfo[]>('faces', { item: { brep: body.brep } });
  const eps = Math.max(tolerance, 1e-9);
  if (faces.every((f) => info[f]?.flat)) {
    const moves = faces.flatMap((face) => {
      const out = outOf(body, info[face] as FaceInfo, size);
      const far = dot(by, out);
      return Math.abs(far) > eps ? [{ face, by: scale(out, far), out }] : [];
    });
    if (moves.length) return { shape: await pulledFaces(body, moves), step: moves[0]?.by ?? by };
  }
  const hole = await holeOf(body, faces, info, size, tolerance);
  if (hole) {
    const step = inFace(hole, by);
    if (length(step) <= eps) throw new Error('A hole moves along the face it is in, not out of it.');
    return { shape: await withHoles(hole, [translation(step)], true, tolerance), step };
  }
  throw new Error(
    faces.every((f) => info[f]?.flat)
      ? 'A flat face of a solid with curved edges moves straight out or in.'
      : 'That face is curved, and not the wall of a hole: only flat faces and holes can be moved.',
  );
}

/** The hole whose walls are among the faces given: its rim, on the flat face it opens in. */
async function holeOf(body: OcShape, faces: readonly number[], info: readonly FaceInfo[], size: number, tolerance: number) {
  const eps = Math.max(tolerance, 1e-6) * 10;
  const walls = await occt<{ face: number; loops: NurbsCurve[][] }[]>('faceEdges', { item: { brep: body.brep }, faces: [...faces] });
  const edges = walls.flatMap((w) => w.loops.flat());
  const middles = edges.map((c) => samples(c, 4).map((s) => s.p));
  const along = (c: NurbsCurve): boolean => {
    const own = samples(c, 4).map((s) => s.p);
    return middles.some((m) => own.every((p) => m.some((q) => dist(p, q) <= eps * 100)));
  };
  for (const [i, f] of info.entries()) {
    if (faces.includes(i)) continue;
    const loops = f.flat ? await rimsOf(body, i, tolerance) : null;
    // A rim belongs to the walls when each of its edges is one of theirs; through a hole of several walls one of them is enough.
    const loop = loops?.slice(1).find((l) => l.some(along));
    if (loops && loop) return holeIn(body, outOf(body, f, size), loops, loop, f.middle);
  }
  return null;
}

/* --------------------------------------------------- pulled out into more -- */

/**
 * Picked faces (or open edges) pulled out along a way, with new faces growing round them: the object
 * as it is then, what is made beside it, and the parts to go on with.  A face of a polysurface that is
 * not closed gives a solid of its own.
 */
export async function pulledOut(o: ModelObject, part: Parts, by: Vec3, tolerance: number): Promise<{ next: ModelObject; also: ModelObject[]; part: Parts }> {
  if (o.brep) {
    const faces = part.faces ?? [];
    if (!faces.length) throw new Error('Faces of a solid are pulled out, not its edges and corners.');
    const body = o.brep;
    const info = await occt<FaceInfo[]>('faces', { item: { brep: body.brep } });
    if (!body.solid) {
      const taken = await occt<{ extracted: OcShape[] }>('extract', { brep: body.brep, faces: [...faces] });
      const made = await occt<OcShape[]>('extrudeShape', { items: taken.extracted.map((x) => ({ brep: x.brep })), vector: by, solid: true });
      return { next: o, also: made.map((brep) => make('brep', o.layer, { brep, material: o.material ?? DEFAULT_MATERIAL })), part: {} };
    }
    if (!faces.every((f) => info[f]?.flat)) throw new Error('Only flat faces of a solid can be pulled out.');
    const moves = faces.map((face) => ({ face, by, out: outOf(body, info[face] as FaceInfo, span(o)) }));
    if (moves.some((m) => Math.abs(dot(m.by, m.out)) <= Math.max(tolerance, 1e-9))) throw new Error('Pulled that way, the face would slide along itself.');
    const shape = await pulledFaces(body, moves);
    // The faces to go on with are those that lie where the picked ones were taken.
    const now = await occt<FaceInfo[]>('faces', { item: { brep: shape.brep } });
    const eps = Math.max(tolerance, 1e-6) * 100;
    const again = moves.flatMap((m) => {
      const at = add((info[m.face] as FaceInfo).middle, by);
      const k = now.findIndex((f) => f.flat && dist(f.middle, at) <= eps);
      return k >= 0 ? [k] : [];
    });
    return { next: { ...o, brep: shape }, also: [], part: { faces: again } };
  }
  if (o.subd) {
    const cage = { vertices: o.subd.cage.vertices.map((v) => [...v] as Vec3), faces: o.subd.cage.faces.map((f) => [...f]) };
    const out = pulledParts(cage, part.faces ?? [], part.edges ?? [], by);
    return { next: { ...o, subd: { ...o.subd, cage: { ...o.subd.cage, vertices: out.mesh.vertices, faces: out.mesh.faces } } }, also: [], part: { faces: part.faces ?? [], edges: out.edges } };
  }
  if (o.mesh) {
    // Worked on with the vertices of one place as one, so that new faces grow only round the outside of what was picked.
    const open = openMesh(o);
    const own = polygonsOf(o) as { vertices: Vec3[] };
    const place = new Map(open.poly.vertices.map((v, i) => [v.map((x) => Math.round(x * 1e9)).join(), i]));
    const welded = (v: number): number => place.get((own.vertices[v] as Vec3).map((x) => Math.round(x * 1e9)).join()) ?? v;
    const out = pulledParts(
      open.poly,
      part.faces ?? [],
      (part.edges ?? []).map(([a, b]) => [welded(a), welded(b)] as const),
      by,
    );
    return { next: closeMesh(o, open, out.mesh), also: [], part: { faces: part.faces ?? [] } };
  }
  throw new Error('That object has no parts to pull out.');
}

/* -------------------------------------------------------- copied, removed -- */

/** Copies of picked parts, put where a matrix takes them: faces as surfaces or meshes, edges as curves, corners as points. */
export async function partCopies(o: ModelObject, part: Parts, m: Matrix): Promise<ModelObject[]> {
  const at = (p: Vec3): Vec3 => applyMatrix(m, p);
  const point = (p: Vec3) => make('point', o.layer, { point: at(p) });
  if (o.brep) {
    const corners = solidCorners(o.brep);
    const out: ModelObject[] = (part.vertices ?? []).map((v) => point(corners[v] as Vec3));
    if (part.faces?.length) {
      const taken = await occt<{ extracted: OcShape[] }>('extract', { brep: o.brep.brep, faces: [...part.faces] });
      for (const x of taken.extracted)
        out.push(make('brep', o.layer, { brep: await occt<OcShape>('transform', { brep: x.brep, matrix: [...m] }), ...(o.material ? { material: o.material } : { material: DEFAULT_MATERIAL }) }));
    }
    if (part.rims?.length) for (const c of await occt<NurbsCurve[]>('edgeCurves', { brep: o.brep.brep, edges: [...part.rims] })) out.push(make('curve', o.layer, { curve: transformCurve(c, m) }));
    return out;
  }
  const poly = polygonsOf(o);
  if (!poly) return [];
  const vertex = (v: number): Vec3 => poly.vertices[v] as Vec3;
  const out: ModelObject[] = (part.vertices ?? []).map((v) => point(vertex(v)));
  for (const [a, b] of part.edges ?? []) out.push(make('curve', o.layer, { curve: { degree: 1, knots: [0, 0, 1, 1], points: [at(vertex(a)), at(vertex(b))], weights: [1, 1] } }));
  if (part.faces?.length) {
    const faces = part.faces.flatMap((f) => (poly.faces[f] ? [[...(poly.faces[f] as readonly number[])]] : []));
    const piece: PolyMesh = tidy({ vertices: poly.vertices.map(at), faces });
    out.push(
      o.subd
        ? make('subd', o.layer, { subd: { ...o.subd, cage: { vertices: piece.vertices, faces: piece.faces } }, ...(o.material ? { material: o.material } : {}) })
        : make('mesh', o.layer, { mesh: toMeshData(piece), material: o.material ?? DEFAULT_MATERIAL }),
    );
  }
  return out;
}

/** An object without its picked faces: nothing when every face was picked, several when it falls apart; null when no faces are picked. */
export async function withoutFaces(o: ModelObject, part: Parts): Promise<ModelObject[] | null> {
  const faces = new Set(part.faces ?? []);
  if (!faces.size) return null;
  if (o.brep) {
    const count = new Set((o.brep.mesh.faceGroups ?? []).filter((_, i) => i % 3 === 2)).size;
    if (faces.size >= count) return [];
    const out = await occt<{ rest: OcShape[] }>('extract', { brep: o.brep.brep, faces: [...faces] });
    return out.rest.map((brep, i) => (i === 0 ? { ...o, brep } : { ...o, id: make(o.kind, o.layer, {}).id, brep }));
  }
  if (o.subd) {
    const left = o.subd.cage.faces.filter((_, f) => !faces.has(f));
    return left.length ? [{ ...o, subd: { ...o.subd, cage: tidyCage({ ...o.subd.cage, faces: left }) } }] : [];
  }
  if (o.mesh) {
    const poly = polygonsOf(o) as { vertices: Vec3[]; faces: (readonly number[])[] };
    const left = poly.faces.filter((_, f) => !faces.has(f)).map((f) => [...f]);
    return left.length ? [{ ...o, mesh: toMeshData(tidy({ vertices: poly.vertices, faces: left })) }] : [];
  }
  return null;
}

/* ---------------------------------------------------- with the gumball -- */

/** Curves and surfaces pulled out along a way into surfaces and solids: flat closed curves become solids, as ExtrudeCrv makes them. */
export async function extrudedObjects(objects: readonly ModelObject[], by: Vec3): Promise<ModelObject[]> {
  const out: ModelObject[] = [];
  const solid = async (o: ModelObject, args: Record<string, unknown>) => {
    for (const brep of await occt<OcShape[]>('extrudeShape', { ...args, vector: by, solid: true })) out.push(make('brep', o.layer, { brep, material: o.material ?? DEFAULT_MATERIAL }));
  };
  for (const o of objects) {
    if (o.curve) {
      if (isClosedCurve(o.curve, 1e-6) && curvePlane(o.curve)) await solid(o, { curves: [o.curve] });
      else out.push(make('surface', o.layer, { surface: extrude(o.curve, by) }));
    } else if (o.surface) await solid(o, { items: [{ surface: o.surface }] });
    else if (o.brep && !o.brep.solid) await solid(o, { items: [{ brep: o.brep.brep }] });
  }
  return out;
}

/** Works on the parts that are picked: moves them by a matrix, or copies them there, or pulls them out along a way. */
export async function workParts(session: Session, how: { readonly by: Matrix } | { readonly copy: Matrix } | { readonly pull: Vec3 }): Promise<void> {
  const all = session.pickedParts();
  if ('by' in how) {
    await transform(session.ui, session.gripObjects(), how.by, false);
    await session.mended();
    return;
  }
  if ('copy' in how) {
    const made = (await Promise.all(all.map((p) => partCopies(p.object, p.part, how.copy)))).flat();
    if (made.length) session.ui.add(made);
    return;
  }
  const picks = new Map(session.parts);
  const old: ModelObject[] = [];
  const next: ModelObject[] = [];
  const also: ModelObject[] = [];
  for (const { object, part } of all) {
    const out = await session.ui.busy('Pulling it out…', pulledOut(object, part, how.pull, Math.max(session.doc.tolerance, 1e-6)));
    old.push(object);
    next.push(out.next);
    also.push(...out.also);
    picks.set(object.id, out.part);
  }
  if (old.some((o, i) => o !== next[i])) session.ui.replace(old, next);
  if (also.length) session.ui.add(also);
  session.ui.parts(picks);
}
