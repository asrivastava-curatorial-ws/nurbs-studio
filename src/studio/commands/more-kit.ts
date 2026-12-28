/**
 * Helpers shared by the later batches of commands: meshes opened for editing, picks of faces,
 * edges and vertices by a point near them, and lists of numbers typed on one line.
 */
import { dist, type Vec3 } from '../../lib/nurbs/core';
import { edgesOf, type MeshData, nearestEdgeOf, nearestFaceOf, nearestVertexOf, type PolyMesh, polyOf, tidy, toMeshData, unweldEdges } from '../../lib/nurbs/mesh-edit';
import type { ModelObject } from '../../lib/nurbs/model';
import { boundsOf } from '../../lib/nurbs/model';
import type { CommandUI } from '../types';

const placeKey = (p: Vec3, cell: number): string => `${Math.round(p[0] / cell)},${Math.round(p[1] / cell)},${Math.round(p[2] / cell)}`;

/** A mesh opened for editing: vertices in one place counted as one, and the edges that were parted (hard edges) remembered by where they lie. */
export interface OpenMesh {
  readonly poly: PolyMesh;
  readonly hard: ReadonlySet<string>;
  readonly cell: number;
}

export function meshData(o: ModelObject): MeshData {
  if (!o.mesh) throw new Error('A mesh is needed.');
  return o.mesh;
}

/**
 * Opens a mesh for editing.  Meshes often keep a vertex of their own for each face at a sharp
 * edge, so that the edge shades sharp; edits need to know the faces meet there all the same.
 */
export function openMesh(o: ModelObject): OpenMesh {
  const source = polyOf(meshData(o));
  const size = boundsOf([o]);
  const span = size ? Math.hypot(size.max[0] - size.min[0], size.max[1] - size.min[1], size.max[2] - size.min[2]) : 1;
  const cell = Math.max(span * 1e-9, 1e-12);
  const at = new Map<string, number>();
  const vertices: Vec3[] = [];
  const renumber = source.vertices.map((v) => {
    const key = placeKey(v, cell);
    let i = at.get(key);
    if (i === undefined) {
      i = vertices.length;
      at.set(key, i);
      vertices.push(v);
    }
    return i;
  });
  // An edge is hard when the faces on its two sides used different vertices for it.
  const users = new Map<string, Set<string>>();
  for (const face of source.faces)
    for (let k = 0; k < face.length; k++) {
      const [a, b] = [face[k] as number, face[(k + 1) % face.length] as number];
      const [wa, wb] = [renumber[a] as number, renumber[b] as number];
      const key = wa < wb ? `${wa}-${wb}` : `${wb}-${wa}`;
      users.set(key, (users.get(key) ?? new Set()).add(a < b ? `${a}-${b}` : `${b}-${a}`));
    }
  const hard = new Set<string>();
  for (const [key, own] of users) {
    if (own.size < 2) continue;
    const [a, b] = key.split('-').map(Number) as [number, number];
    hard.add(hardKey(vertices[a] as Vec3, vertices[b] as Vec3, cell));
  }
  return { poly: tidy({ vertices, faces: source.faces.map((f) => f.map((v) => renumber[v] as number)) }), hard, cell };
}
const hardKey = (a: Vec3, b: Vec3, cell: number): string => [placeKey(a, cell), placeKey(b, cell)].sort().join('|');

/** The object with an edited mesh put back: edges that were hard and are still there are parted again. */
export function closeMesh(o: ModelObject, open: OpenMesh, edited: PolyMesh): ModelObject {
  const clean = tidy(edited);
  const again: [number, number][] = [];
  if (open.hard.size)
    for (const e of edgesOf(clean).values()) if (e.faces.length === 2 && open.hard.has(hardKey(clean.vertices[e.a] as Vec3, clean.vertices[e.b] as Vec3, open.cell))) again.push([e.a, e.b]);
  const data = toMeshData(again.length ? unweldEdges(clean, again) : clean);
  return { ...o, mesh: data };
}

/** The object with a mesh given as faces (no hard edges to keep). */
export const withPoly = (o: ModelObject, p: PolyMesh): ModelObject => ({ ...o, mesh: toMeshData(tidy(p)) });

/** Points clicked or typed until Enter. */
export async function points(ui: CommandUI, prompt: string, least = 0): Promise<Vec3[]> {
  const out: Vec3[] = [];
  for (;;) {
    const p = await ui.point(`${prompt} (${out.length} so far; Enter when done)`, { optional: out.length >= least, from: null });
    if (!p) return out;
    out.push(p);
  }
}

export const edgeNear = (p: PolyMesh, q: Vec3): [number, number] => nearestEdgeOf(p, q);
export const faceNearPoly = (p: PolyMesh, q: Vec3): number => nearestFaceOf(p, q);
export const vertexNear = (p: PolyMesh, q: Vec3): number => nearestVertexOf(p, q);

/** How far along an edge the point nearest a click lies: 0 at a, 1 at b. */
export function alongEdge(p: PolyMesh, a: number, b: number, q: Vec3): number {
  const [pa, pb] = [p.vertices[a] as Vec3, p.vertices[b] as Vec3];
  const l = dist(pa, pb);
  if (l === 0) return 0.5;
  const t = ((q[0] - pa[0]) * (pb[0] - pa[0]) + (q[1] - pa[1]) * (pb[1] - pa[1]) + (q[2] - pa[2]) * (pb[2] - pa[2])) / (l * l);
  return Math.max(0, Math.min(1, t));
}

/** Whole numbers typed on one line: "0,2,5-7" is 0, 2, 5, 6 and 7.  `All` (any case) is every number below `count`. */
export function numberList(text: string, count: number): number[] {
  const t = text.trim();
  if (/^all$/i.test(t)) return Array.from({ length: count }, (_, i) => i);
  const out = new Set<number>();
  for (const part of t.split(/[,;\s]+/).filter(Boolean)) {
    const range = /^(\d+)-(\d+)$/.exec(part);
    if (range) {
      const [a, b] = [Number(range[1]), Number(range[2])];
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
    } else if (/^\d+$/.test(part)) out.add(Number(part));
    else throw new Error(`"${part}" is not a number. Give numbers with commas between them, as 0,2,5-7, or All.`);
  }
  const bad = [...out].find((i) => i >= count);
  if (bad !== undefined) throw new Error(`There is no number ${bad}: they run from 0 to ${count - 1}.`);
  return [...out].sort((a, b) => a - b);
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
