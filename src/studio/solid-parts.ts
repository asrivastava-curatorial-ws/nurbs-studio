/**
 * Solids worked on by their faces, edges and corners: flat-sided ones as corners and rings of
 * corners, remade when corners move; holes of flat faces, found, filled and cut elsewhere; and
 * flat faces pushed in or pulled out.  Nothing here asks anybody anything: the commands and the
 * parts picked in the views (direct.ts) both use it.
 */
import { add, closestParam, curvePoint, dist, dot, joinCurves, type Matrix, type NurbsCurve, polyline, reverseCurve, scale, sub, transformCurve, unit, type Vec3 } from '../lib/nurbs/core';
import { insideMesh } from '../lib/nurbs/mesh';
import { curveEndPoint, curveStartPoint, fitPlane, type Plane, samples, toPlane } from '../lib/nurbs/more';
import { type OcShape, occt, type ShapeRef } from '../lib/nurbs/occt';

export interface EdgeUse {
  readonly faces: number[];
  readonly start: Vec3 | null;
  readonly end: Vec3 | null;
  readonly curve: NurbsCurve;
}
export interface Near {
  readonly point: Vec3;
  readonly distance: number;
  readonly normal: Vec3 | null;
  readonly inside: boolean;
  readonly face: number;
}
export type Borders = { face: number; loops: NurbsCurve[][] }[];

export const onCurve = (c: NurbsCurve, p: Vec3): number => dist(curvePoint(c, closestParam(c, p)), p);
export const edgesOf = (b: OcShape): Promise<EdgeUse[]> => occt<EdgeUse[]>('edgeUsers', { brep: b.brep });
/** The edge nearest a point, by its number. */
export const edgeAt = (edges: readonly EdgeUse[], p: Vec3): number => edges.reduce((best, e, i) => (onCurve(e.curve, p) < onCurve((edges[best] as EdgeUse).curve, p) ? i : best), 0);
export const nearest = (b: OcShape, p: Vec3): Promise<Near> => occt<Near>('nearest', { item: { brep: b.brep }, point: [...p] });

/** The edge curves of a border put in order, each running on from the one before. */
export function chain(curves: readonly NurbsCurve[], eps: number): NurbsCurve[] {
  const left = [...curves];
  const out = [left.shift() as NurbsCurve];
  while (left.length) {
    const end = curveEndPoint(out[out.length - 1] as NurbsCurve);
    let k = left.findIndex((c) => dist(curveStartPoint(c), end) <= eps);
    if (k >= 0) out.push(left.splice(k, 1)[0] as NurbsCurve);
    else {
      k = left.findIndex((c) => dist(curveEndPoint(c), end) <= eps);
      if (k < 0) throw new Error('A border of that face does not run round in one loop.');
      out.push(reverseCurve(left.splice(k, 1)[0] as NurbsCurve));
    }
  }
  return out;
}

/* ------------------------------------------------------ flat-sided solids -- */

export interface Poly {
  verts: Vec3[];
  faces: { outer: number[]; holes: number[][] }[];
}
export const STRAIGHT = 'Only polysurfaces whose edges are all straight can be edited this way: boxes, wedges, pyramids, extrusions of polylines.';

/** A polysurface whose edges are all straight, as corners and the rings of corners round its faces. */
export async function polyOf(body: OcShape, tolerance: number): Promise<Poly> {
  const eps = tolerance * 10;
  const borders = await occt<Borders>('faceEdges', { item: { brep: body.brep } });
  const verts: Vec3[] = [];
  const index = (p: Vec3): number => {
    let i = verts.findIndex((q) => dist(p, q) <= eps);
    if (i < 0) {
      verts.push(p);
      i = verts.length - 1;
    }
    return i;
  };
  const faces = borders.map((b) => {
    const rings = b.loops.map((loop) =>
      chain(loop, eps).map((c) => {
        if (c.degree !== 1 || c.points.length !== 2) throw new Error(STRAIGHT);
        return index(curveStartPoint(c));
      }),
    );
    return { outer: rings[0] as number[], holes: rings.slice(1) };
  });
  return { verts, faces };
}

/** The polysurface made again from its corners: flat faces flat, and those that can no longer be flat as flat triangles. */
export async function fromPoly(poly: Poly, tolerance: number): Promise<OcShape[]> {
  const eps = tolerance;
  const items: ShapeRef[] = [];
  const tidy = (ring: readonly number[]): Vec3[] => {
    const pts = ring.map((i) => poly.verts[i] as Vec3);
    return pts.filter((p, i) => dist(p, pts[(i + 1) % pts.length] as Vec3) > eps);
  };
  const closed = (pts: readonly Vec3[]): NurbsCurve => polyline([...pts, pts[0] as Vec3]);
  for (const f of poly.faces) {
    const outer = tidy(f.outer);
    if (outer.length < 3) continue;
    const holes = f.holes.map(tidy).filter((h) => h.length >= 3);
    const pl = fitPlane(outer);
    const flat = pl !== null && [...outer, ...holes.flat()].every((p) => Math.abs(toPlane(pl, p)[2] as number) <= eps * 10);
    if (flat) {
      const made = await occt<OcShape[]>('planarCurves', { curves: [outer, ...holes].map(closed) });
      items.push(...made.map((b) => ({ brep: b.brep })));
    } else if (holes.length) throw new Error('A face with holes in it would no longer be flat: its holes cannot follow.');
    else {
      // A face that is no longer flat becomes flat triangles: two across the shorter way for four corners, else a fan about its middle.
      const triangles: Vec3[][] = [];
      if (outer.length === 4) {
        const [a, b, c, e] = outer as [Vec3, Vec3, Vec3, Vec3];
        if (dist(a, c) <= dist(b, e)) triangles.push([a, b, c], [a, c, e]);
        else triangles.push([a, b, e], [b, c, e]);
      } else {
        const mid = scale(
          outer.reduce((sum, p) => add(sum, p), [0, 0, 0] as Vec3),
          1 / outer.length,
        );
        for (let i = 0; i < outer.length; i++) triangles.push([outer[i] as Vec3, outer[(i + 1) % outer.length] as Vec3, mid]);
      }
      for (const t of triangles) {
        const made = await occt<OcShape[]>('planarCurves', { curves: [closed(t)] });
        items.push(...made.map((b) => ({ brep: b.brep })));
      }
    }
  }
  const joined = await occt<{ shape: OcShape }[]>('join', { items, tolerance: eps });
  return joined.map((j) => j.shape);
}

/* ------------------------------------------------------------------ holes -- */

export interface Hole {
  readonly body: OcShape;
  /** The outward normal of the flat face the hole is in. */
  readonly normal: Vec3;
  readonly point: Vec3;
  /** The hole's border on that face. */
  readonly loop: NurbsCurve[];
  /** The other borders of that face: the outer one first. */
  readonly others: NurbsCurve[][];
  readonly middle: Vec3;
}

/** The holes of a flat face of a solid, or of a flat surface, as the rims they have there; none for a face that is not flat. */
export async function rimsOf(body: OcShape, face: number, tolerance: number): Promise<NurbsCurve[][] | null> {
  const info = (await occt<{ flat: boolean }[]>('faces', { item: { brep: body.brep } }))[face];
  const loops = (await occt<Borders>('faceEdges', { item: { brep: body.brep }, faces: [face] }))[0]?.loops ?? [];
  if (info?.flat) return loops;
  // A face may be flat though its surface is not kept as a plane: its borders lie in one plane, and it looks one way all over.
  const rim = loops.flat().flatMap((c) => samples(c, 6).map((x) => x.p));
  const pl = fitPlane(rim);
  const eps = tolerance * 10;
  let flat = pl !== null && rim.every((p) => Math.abs(toPlane(pl, p)[2] as number) <= eps);
  for (const p of flat ? [rim[0] as Vec3, rim[Math.floor(rim.length / 3)] as Vec3, rim[Math.floor((2 * rim.length) / 3)] as Vec3] : []) {
    const n = (await nearest(body, p)).normal;
    if (!n || Math.abs(Math.abs(dot(n, (pl as Plane).z)) - 1) > 1e-6) flat = false;
  }
  return flat ? loops : null;
}

/** One hole of a flat face: `loop` is its rim, one of the face's `loops`. */
export function holeIn(body: OcShape, normal: Vec3, loops: readonly NurbsCurve[][], loop: NurbsCurve[], point: Vec3): Hole {
  const pts = loop.flatMap((c) => samples(c, 8).map((x) => x.p));
  const middle = [0, 1, 2].map((k) => (Math.min(...pts.map((p) => p[k] as number)) + Math.max(...pts.map((p) => p[k] as number))) / 2) as Vec3;
  return { body, normal, point, loop, others: loops.filter((l) => l !== loop), middle };
}

/** The stuff that would fill a hole of a solid: what a prism on the hole's rim holds that the solid does not. */
async function plugOf(h: Hole, tolerance: number): Promise<OcShape> {
  const n = unit(h.normal);
  const mesh = h.body.mesh;
  let depth = 0;
  for (let i = 0; i + 2 < mesh.vertices.length; i += 3) depth = Math.max(depth, dot(sub(h.middle, [mesh.vertices[i] as number, mesh.vertices[i + 1] as number, mesh.vertices[i + 2] as number]), n));
  if (depth <= tolerance) throw new Error('That hole has nothing behind it to be cut from.');
  const prism = await occt<OcShape[]>('extrudeShape', { curves: joinCurves(h.loop, tolerance * 10), vector: scale(n, -depth), solid: true });
  if (prism.length !== 1) throw new Error('The rim of that hole is not one closed curve.');
  const rest = await occt<OcShape>('boolean', { a: (prism[0] as OcShape).brep, b: [h.body.brep], kind: 'difference' });
  const pieces = await occt<OcShape[]>('solids', { brep: rest.brep });
  // Of what is left of the prism, the hole is the piece that starts at the rim.
  let best: OcShape | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (const piece of pieces) {
    const d = (await nearest(piece, h.middle)).distance;
    if (d < least) [least, best] = [d, piece];
  }
  if (!best || !(best.volume > 0)) throw new Error('That hole could not be told from the solid round it.');
  return best;
}

/** The body with copies of one of its holes where matrices take it; with `move`, the hole itself goes to the first of them. */
export async function withHoles(h: Hole, matrices: readonly Matrix[], move: boolean, tolerance: number): Promise<OcShape> {
  if (!h.body.solid) {
    // A flat surface with holes: its borders are moved, and the surface made again inside them.
    const moved = matrices.map((m) => h.loop.map((c) => transformCurve(c, m)));
    const made = await occt<OcShape[]>('planarCurves', { curves: [...h.others.flat(), ...(move ? [] : h.loop), ...moved.flat()] });
    if (made.length !== 1) throw new Error('The holes would cut the surface in pieces, or leave it: nothing was changed.');
    return made[0] as OcShape;
  }
  const plug = await plugOf(h, tolerance);
  let body = h.body;
  if (move) {
    const filled = await occt<OcShape>('boolean', { a: body.brep, b: [plug.brep], kind: 'union' });
    body = (await occt<{ shape: OcShape }>('mergeFaces', { brep: filled.brep })).shape;
  }
  const tools: string[] = [];
  for (const m of matrices) tools.push((await occt<OcShape>('transform', { brep: plug.brep, matrix: [...m] })).brep);
  return occt<OcShape>('boolean', { a: body.brep, b: tools, kind: 'difference' });
}
/** A step along a flat face: what of a step lies in the face's plane. */
export const inFace = (h: Hole, v: Vec3): Vec3 => sub(v, scale(unit(h.normal), dot(v, unit(h.normal))));

/* ------------------------------------------------------ faces pushed and pulled -- */

/** What of a flat face is known: which way it faces, its middle. */
export interface FaceInfo {
  readonly normal: Vec3;
  readonly middle: Vec3;
  readonly flat: boolean;
}
/** Which way a face of a solid looks out of it. */
export const outOf = (body: OcShape, f: FaceInfo, size: number): Vec3 => {
  const n = unit(f.normal);
  return insideMesh({ positions: body.mesh.vertices, indices: body.mesh.triangles }, add(f.middle, scale(n, 1e-4 * (size || 1)))) ? scale(n, -1) : n;
};
/** Flat faces of a solid pulled along ways: stuff is put on where a way leads out of the solid, and taken away where it leads in. */
export async function pulledFaces(body: OcShape, given: readonly { readonly face: number; readonly by: Vec3; readonly out: Vec3 }[]): Promise<OcShape> {
  // The faces come out of the shape in the order of their numbers.
  const moves = [...given].sort((a, b) => a.face - b.face);
  const taken = await occt<{ extracted: OcShape[] }>('extract', { brep: body.brep, faces: moves.map((m) => m.face) });
  let made = body;
  for (const [k, m] of moves.entries()) {
    const tool = await occt<OcShape[]>('extrudeShape', { items: [{ brep: (taken.extracted[k] as OcShape).brep }], vector: m.by, solid: true });
    made = await occt<OcShape>('boolean', { a: made.brep, b: tool.map((t) => t.brep), kind: dot(m.by, m.out) > 0 ? 'union' : 'difference' });
    if (!(made.volume > 0)) throw new Error('Nothing of the solid would be left.');
  }
  return (await occt<{ shape: OcShape }>('mergeFaces', { brep: made.brep })).shape;
}
