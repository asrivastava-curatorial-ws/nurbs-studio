/**
 * Parts of objects picked with Ctrl and Shift held: faces, edges and corners of solids, meshes
 * and SubD cages.  What they look like when they are picked, where they are, which corners move
 * when they are moved, and which part lies where a part lay before the object was made again.
 */
import { add, cross, dist, dot, length, scale, sub, unit, type Vec3 } from '../lib/nurbs/core';
import { edgeLook, faceLook, type Look, type ModelObject, solidCorners } from '../lib/nurbs/model';
import type { OcShape } from '../lib/nurbs/occt';
import { type Frame, squared } from './aim';
import { gripPoints, polygonsOf } from './grips';
import type { Parts } from './types';

const PICKED = '#f2c200';

/** Whether anything is picked. */
export const anyPart = (p: Parts | undefined): boolean => Boolean(p && (p.faces?.length || p.edges?.length || p.rims?.length || p.vertices?.length));
export const partCount = (p: Parts | undefined): number => (p?.faces?.length ?? 0) + (p?.edges?.length ?? 0) + (p?.rims?.length ?? 0) + (p?.vertices?.length ?? 0);

/* -------------------------------------------------------------- solids -- */

/** The corners of a face of the triangles' list: where the face's own triangles begin and end. */
function faceVertices(b: OcShape, face: number): number[] {
  const out = new Set<number>();
  const g = b.mesh.faceGroups ?? [];
  for (let k = 0; k + 2 < g.length; k += 3) if (g[k + 2] === face) for (let i = g[k] as number; i < (g[k] as number) + (g[k + 1] as number); i++) out.add(b.mesh.triangles[i] as number);
  return [...out];
}
const placed = (list: readonly number[], i: number): Vec3 => [list[3 * i] as number, list[3 * i + 1] as number, list[3 * i + 2] as number];
/** The ends of the edge with this number (one point twice for an edge that closes on itself). */
function rimEnds(b: OcShape, rim: number): Vec3[] {
  return b.mesh.edges.flatMap((line, k) => ((b.mesh.edgeIds?.[k] ?? k) === rim && line.length >= 6 ? [placed(line, 0), placed(line, line.length / 3 - 1)] : []));
}
const near = (b: OcShape): number => {
  const [lo, hi] = [
    [1e300, 1e300, 1e300],
    [-1e300, -1e300, -1e300],
  ] as [number[], number[]];
  b.mesh.vertices.forEach((v, i) => {
    lo[i % 3] = Math.min(lo[i % 3] as number, v);
    hi[i % 3] = Math.max(hi[i % 3] as number, v);
  });
  return Math.max(1e-7, 1e-7 * Math.hypot(...hi.map((v, i) => v - (lo[i] as number))));
};
const cornerNear = (corners: readonly Vec3[], p: Vec3, eps: number): number => corners.findIndex((c) => dist(c, p) <= eps);

/** The corners of a solid that the parts picked of it have, by number. */
function solidPartCorners(b: OcShape, part: Parts): number[] {
  const corners = solidCorners(b);
  const eps = near(b);
  const out = new Set<number>(part.vertices ?? []);
  for (const rim of part.rims ?? [])
    for (const p of rimEnds(b, rim)) {
      const i = cornerNear(corners, p, eps);
      if (i >= 0) out.add(i);
    }
  for (const face of part.faces ?? []) {
    const own = faceVertices(b, face).map((v) => placed(b.mesh.vertices, v));
    corners.forEach((c, i) => {
      if (!out.has(i) && own.some((p) => dist(p, c) <= eps)) out.add(i);
    });
  }
  return [...out];
}

/* -------------------------------------------------------------- meshes -- */

/** The vertices of a mesh that lie in one place: a mesh often keeps one for each face at a sharp edge, and they move together. */
const places = new WeakMap<object, number[][]>();
function together(o: ModelObject): number[][] {
  const key = o.mesh as object;
  const known = places.get(key);
  if (known) return known;
  const points = gripPoints(o) ?? [];
  const at = new Map<string, number[]>();
  const out = points.map((p, i) => {
    const k = p.map((v) => Math.round(v * 1e9)).join();
    const list = at.get(k) ?? [];
    list.push(i);
    at.set(k, list);
    return list;
  });
  places.set(key, out);
  return out;
}

/** The control points that move when the picked parts of an object are moved: the corners of its faces and edges, and its corners. */
export function partGrips(o: ModelObject, part: Parts): number[] {
  if (o.brep) return solidPartCorners(o.brep, part);
  const poly = polygonsOf(o);
  if (!poly) return [];
  const own = new Set<number>([...(part.vertices ?? []), ...(part.edges ?? []).flat(), ...(part.faces ?? []).flatMap((f) => [...(poly.faces[f] ?? [])])]);
  if (!o.mesh) return [...own];
  const same = together(o);
  return [...new Set([...own].flatMap((v) => same[v] ?? [v]))];
}

/* --------------------------------------------------------------- looks -- */

/** Picked parts as things to draw over the object. */
export function partLooks(o: ModelObject, part: Parts): Look[] {
  if (o.brep) {
    const corners = part.vertices?.length ? solidCorners(o.brep) : [];
    const points = (part.vertices ?? []).flatMap((v) => (corners[v] ? [corners[v] as Vec3] : []));
    return [
      ...(part.faces ?? []).map((f) => ({ ...faceLook(o, f), colour: PICKED })),
      ...(part.rims ?? []).map((e) => ({ ...edgeLook(o, e), colour: PICKED })),
      ...(points.length ? [{ lines: [], mesh: null, points, colour: PICKED }] : []),
    ];
  }
  const poly = polygonsOf(o);
  if (!poly) return [];
  const out: Look[] = [];
  const rings = (part.faces ?? []).flatMap((f) => {
    const face = poly.faces[f];
    return face ? [[...face, face[0] as number].map((v) => poly.vertices[v] as Vec3)] : [];
  });
  const edges = (part.edges ?? []).flatMap(([a, b]) => (poly.vertices[a] && poly.vertices[b] ? [[poly.vertices[a] as Vec3, poly.vertices[b] as Vec3]] : []));
  if (rings.length || edges.length) out.push({ lines: [...rings, ...edges], mesh: null, points: [], colour: PICKED });
  const points = (part.vertices ?? []).flatMap((v) => (poly.vertices[v] ? [poly.vertices[v] as Vec3] : []));
  if (points.length) out.push({ lines: [], mesh: null, points, colour: PICKED });
  return out;
}

/** Every point that the picked parts of an object are drawn with: for the box round them. */
function partPoints(o: ModelObject, part: Parts): Vec3[] {
  if (o.brep) {
    const b = o.brep;
    const corners = solidCorners(b);
    return [
      ...(part.faces ?? []).flatMap((f) => faceVertices(b, f).map((v) => placed(b.mesh.vertices, v))),
      ...(part.rims ?? []).flatMap((e) => edgeLook(o, e).lines.flat()),
      ...(part.vertices ?? []).flatMap((v) => (corners[v] ? [corners[v] as Vec3] : [])),
    ];
  }
  const points = gripPoints(o) ?? [];
  return partGrips(o, part).flatMap((i) => (points[i] ? [points[i] as Vec3] : []));
}
/** The box round everything picked. */
export function partsBox(all: readonly { readonly object: ModelObject; readonly part: Parts }[]): { min: Vec3; max: Vec3 } | null {
  const points = all.flatMap((p) => partPoints(p.object, p.part));
  if (!points.length) return null;
  const min: Vec3 = [...(points[0] as Vec3)];
  const max: Vec3 = [...(points[0] as Vec3)];
  for (const p of points)
    for (const k of [0, 1, 2] as const) {
      min[k] = Math.min(min[k], p[k]);
      max[k] = Math.max(max[k], p[k]);
    }
  return { min, max };
}

/** Which way a picked face looks, when it is flat; null for one that is not. */
export function faceWay(o: ModelObject, face: number): Vec3 | null {
  if (o.brep) {
    const { vertices, normals } = o.brep.mesh;
    const own = faceVertices(o.brep, face);
    const n = own.length ? unit(placed(normals, own[0] as number)) : null;
    if (!n || !own.every((v) => dot(unit(placed(normals, v)), n) > 1 - 1e-6)) return null;
    // A cylinder seen from afar has normals that differ; a face all of whose points lie in one plane is flat.
    const at = placed(vertices, own[0] as number);
    return own.every((v) => Math.abs(dot(sub(placed(vertices, v), at), n)) <= 1e-6 * Math.max(1, length(at))) ? n : null;
  }
  const poly = polygonsOf(o);
  const ring = poly?.faces[face];
  if (!poly || !ring) return null;
  const pts = ring.map((v) => poly.vertices[v] as Vec3);
  const middle = scale(
    pts.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
    1 / pts.length,
  );
  let n: Vec3 = [0, 0, 0];
  pts.forEach((p, k) => {
    n = add(n, cross(sub(p, middle), sub(pts[(k + 1) % pts.length] as Vec3, middle)));
  });
  return length(n) > 1e-18 ? unit(n) : null;
}
/** The frame a gumball stands in on one picked face: its blue arrow straight out of it; null when not one flat face alone is picked. */
export function partFrame(all: readonly { readonly object: ModelObject; readonly part: Parts }[]): Frame | null {
  const [only] = all;
  if (all.length !== 1 || !only || partCount(only.part) !== 1 || only.part.faces?.length !== 1) return null;
  const n = faceWay(only.object, only.part.faces[0] as number);
  if (!n) return null;
  // Its red arrow lies flat where it can, along x for a face that itself lies flat.
  const flat = cross([0, 0, 1], n);
  const x = length(flat) > 1e-6 ? unit(flat) : ([1, 0, 0] as Vec3);
  return squared(x, cross(n, x));
}

/* ----------------------------------------------------- found again after -- */

/** The parts of a solid made anew that lie where moved corners say the picked ones went; what cannot be told is let go. */
export function partsAgain(was: OcShape, part: Parts, moved: ReadonlyMap<number, Vec3>, now: OcShape): Parts {
  const old = solidCorners(was);
  const at = (i: number): Vec3 => moved.get(i) ?? (old[i] as Vec3);
  const corners = solidCorners(now);
  const eps = near(now) * 10;
  const found = (indices: readonly number[]): Set<number> | null => {
    const out = new Set<number>();
    for (const i of indices) {
      const k = cornerNear(corners, at(i), eps);
      if (k < 0) return null;
      out.add(k);
    }
    return out;
  };
  const alike = (a: ReadonlySet<number>, b: readonly number[]): boolean => a.size === new Set(b).size && b.every((v) => a.has(v));
  const numbers = (list: readonly number[] | undefined): number[] => [...new Set(list ?? [])].sort((a, b) => a - b);
  const faceNumbers = numbers(now.mesh.faceGroups?.filter((_, i) => i % 3 === 2));
  const rimNumbers = numbers(now.mesh.edgeIds ?? now.mesh.edges.map((_, k) => k));
  const again = (kind: 'faces' | 'rims', of: readonly number[] | undefined, among: readonly number[]): number[] =>
    (of ?? []).flatMap((n) => {
      const want = found(solidPartCorners(was, { [kind]: [n] }));
      const hit = want?.size ? among.find((m) => alike(want, solidPartCorners(now, { [kind]: [m] }))) : undefined;
      return hit === undefined ? [] : [hit];
    });
  return {
    faces: again('faces', part.faces, faceNumbers),
    rims: again('rims', part.rims, rimNumbers),
    vertices: (part.vertices ?? []).flatMap((v) => [...(found([v]) ?? [])]),
  };
}
