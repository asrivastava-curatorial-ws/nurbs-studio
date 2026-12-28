/**
 * Control points picked one by one ("grips"): which points an object has, how they are put
 * back after being moved, and how they are taken away.
 *
 * A picked control point goes to commands as a point object of its own, with an id that says
 * whose it is ("grip:<object id>#<number>").  Move, Rotate, Scale, SetPt, Twist and the rest
 * then work on control points without knowing: they move points, and the session writes the
 * moved points back into the objects they belong to.
 */

import { curve as makeCurve, type NurbsCurve, type Vec3 } from '../lib/nurbs/core';
import { editPoints, type ModelObject, solidCorners, throughEditPoints } from '../lib/nurbs/model';
import { noteGrips, withNoteGrips } from '../lib/nurbs/notes';

export const GRIP = 'grip:';
export const gripKey = (id: string, index: number): string => `${id}#${index}`;
export function parseGrip(key: string): { id: string; index: number } {
  const at = key.lastIndexOf('#');
  return { id: key.slice(0, at), index: Number(key.slice(at + 1)) };
}
export const isGripObject = (o: ModelObject): boolean => o.id.startsWith(GRIP);

/** The points of an object that can be picked and moved one by one, or null when it has none. */
export function gripPoints(o: ModelObject): Vec3[] | null {
  if (o.curve) return o.editPts ? editPoints(o.curve) : o.curve.points.map((p) => [...p] as Vec3);
  if (o.surface) return o.surface.points.flatMap((row) => row.map((p) => [...p] as Vec3));
  if (o.subd) return o.subd.cage.vertices.map((p) => [...p] as Vec3);
  // A solid is made again when its corners move, which takes a while: the session does it (see direct.ts).
  if (o.brep) return solidCorners(o.brep).map((p) => [...p] as Vec3);
  if (o.ffd) return o.ffd.points.map((p) => [...p] as Vec3);
  if (o.mesh) {
    const out: Vec3[] = [];
    for (let i = 0; i + 2 < o.mesh.positions.length; i += 3) out.push([o.mesh.positions[i] as number, o.mesh.positions[i + 1] as number, o.mesh.positions[i + 2] as number]);
    return out;
  }
  if (o.cloud) {
    const out: Vec3[] = [];
    for (let i = 0; i + 2 < o.cloud.points.length; i += 3) out.push([o.cloud.points[i] as number, o.cloud.points[i + 1] as number, o.cloud.points[i + 2] as number]);
    return out;
  }
  if (o.light) return o.light.target ? [[...o.light.position] as Vec3, [...o.light.target] as Vec3] : [[...o.light.position] as Vec3];
  if (o.note) return noteGrips(o.note);
  return null;
}

/** How a surface's control points are counted: so many along u, so many along v; point i·nv + j is row i, column j. */
export function gripGrid(o: ModelObject): { nu: number; nv: number } | null {
  if (o.surface) return { nu: o.surface.points.length, nv: o.surface.points[0]?.length ?? 0 };
  if (o.ffd) return null;
  return null;
}

/** The object with its control points moved to where `points` says. */
export function withGripPoints(o: ModelObject, points: readonly Vec3[]): ModelObject {
  if (o.curve) return { ...o, curve: o.editPts ? throughEditPoints(o.curve, points) : { ...o.curve, points: points.map((p) => [...p] as Vec3) } };
  if (o.surface) {
    const nv = o.surface.points[0]?.length ?? 0;
    return { ...o, surface: { ...o.surface, points: o.surface.points.map((row, i) => row.map((_, j) => [...(points[i * nv + j] as Vec3)] as Vec3)) } };
  }
  if (o.subd) return { ...o, subd: { ...o.subd, cage: { ...o.subd.cage, vertices: points.map((p) => [...p] as Vec3) } } };
  if (o.ffd) return { ...o, ffd: { ...o.ffd, points: points.map((p) => [...p] as Vec3) } };
  if (o.mesh) return { ...o, mesh: { ...o.mesh, positions: points.flat() } };
  if (o.cloud) return { ...o, cloud: { ...o.cloud, points: points.flat() } };
  if (o.light) return { ...o, light: { ...o.light, position: [...(points[0] as Vec3)] as Vec3, ...(o.light.target && points[1] ? { target: [...points[1]] as Vec3 } : {}) } };
  if (o.note) return { ...o, note: withNoteGrips(o.note, points) };
  return o;
}

/**
 * The object without some of its control points, or null when points cannot be taken from it
 * one by one (a surface needs whole rows, a SubD cage whole faces).
 */
export function withoutGrips(o: ModelObject, indices: readonly number[]): ModelObject | null {
  const gone = new Set(indices);
  if (o.curve) {
    const c = o.curve;
    const keep = c.points.map((_, i) => i).filter((i) => !gone.has(i));
    if (keep.length < 2) return null;
    const degree = Math.min(c.degree, keep.length - 1);
    const next: NurbsCurve = makeCurve(
      degree,
      keep.map((i) => [...(c.points[i] as Vec3)] as Vec3),
      keep.map((i) => c.weights[i] as number),
    );
    return { ...o, curve: next };
  }
  if (o.mesh) {
    const count = o.mesh.positions.length / 3;
    const renumber = new Array<number>(count).fill(-1);
    const positions: number[] = [];
    let n = 0;
    for (let i = 0; i < count; i++) {
      if (gone.has(i)) continue;
      renumber[i] = n++;
      positions.push(o.mesh.positions[3 * i] as number, o.mesh.positions[3 * i + 1] as number, o.mesh.positions[3 * i + 2] as number);
    }
    const indicesOut: number[] = [];
    for (let f = 0; f + 2 < o.mesh.indices.length; f += 3) {
      const [a, b, c] = [renumber[o.mesh.indices[f] as number], renumber[o.mesh.indices[f + 1] as number], renumber[o.mesh.indices[f + 2] as number]] as [number, number, number];
      if (a >= 0 && b >= 0 && c >= 0) indicesOut.push(a, b, c);
    }
    if (!indicesOut.length) return null;
    const faces = o.mesh.faces?.filter((face) => face.every((v) => !gone.has(v))).map((face) => face.map((v) => renumber[v] as number));
    return { ...o, mesh: { positions, indices: indicesOut, ...(faces ? { faces } : {}) } };
  }
  if (o.cloud) {
    const points: number[] = [];
    for (let i = 0; 3 * i + 2 < o.cloud.points.length; i++) if (!gone.has(i)) points.push(o.cloud.points[3 * i] as number, o.cloud.points[3 * i + 1] as number, o.cloud.points[3 * i + 2] as number);
    // What is kept of each point goes with it.
    const left = Array.from({ length: o.cloud.points.length / 3 }, (_, i) => i).filter((i) => !gone.has(i));
    const { colours, hidden } = o.cloud;
    return points.length
      ? {
          ...o,
          cloud: {
            points,
            ...(colours ? { colours: left.flatMap((i) => colours.slice(3 * i, 3 * i + 3)) } : {}),
            ...(hidden?.length ? { hidden: left.flatMap((i, k) => (hidden.includes(i) ? [k] : [])) } : {}),
          },
        }
      : null;
  }
  return null;
}

/** The vertices of a mesh or SubD cage and its faces as rings of vertex numbers (triangles, or the mesh's own quads and n-gons). */
export function polygonsOf(o: ModelObject): { vertices: Vec3[]; faces: (readonly number[])[] } | null {
  if (o.subd) return { vertices: o.subd.cage.vertices.map((p) => [...p] as Vec3), faces: o.subd.cage.faces.map((f) => [...f]) };
  if (!o.mesh) return null;
  const vertices = gripPoints(o) ?? [];
  if (o.mesh.faces?.length) return { vertices, faces: o.mesh.faces.map((f) => [...f]) };
  const faces: number[][] = [];
  for (let i = 0; i + 2 < o.mesh.indices.length; i += 3) faces.push([o.mesh.indices[i] as number, o.mesh.indices[i + 1] as number, o.mesh.indices[i + 2] as number]);
  return { vertices, faces };
}
