/**
 * Editing meshes face by face, edge by edge and vertex by vertex.
 *
 * Here a mesh is a list of vertices and a list of faces, each face a ring of vertex numbers:
 * triangles, quads or n-gons.  The triangle lists the rest of the app draws and measures are
 * made from the faces at the end (`toMeshData`).
 */
import { add, cross, dist, dot, length, lerp, placeKey, scale, sub, unit, type Vec3 } from './core';
import { triangulate } from './formats';

export interface PolyMesh {
  readonly vertices: Vec3[];
  readonly faces: number[][];
}

export interface MeshData {
  readonly positions: number[];
  readonly indices: number[];
  readonly faces?: readonly (readonly number[])[];
  readonly uv?: readonly number[];
}

/** A mesh's faces as rings: its own quads and n-gons when it has them, its triangles otherwise. */
export function polyOf(m: MeshData): PolyMesh {
  const vertices: Vec3[] = [];
  for (let i = 0; i + 2 < m.positions.length; i += 3) vertices.push([m.positions[i] as number, m.positions[i + 1] as number, m.positions[i + 2] as number]);
  if (m.faces?.length) return { vertices, faces: m.faces.map((f) => [...f]) };
  const faces: number[][] = [];
  for (let i = 0; i + 2 < m.indices.length; i += 3) faces.push([m.indices[i] as number, m.indices[i + 1] as number, m.indices[i + 2] as number]);
  return { vertices, faces };
}

/** The triangles that fill a face, as numbers into the face's own ring. */
function fill(p: PolyMesh, face: readonly number[]): number[] {
  if (face.length === 3) return [0, 1, 2];
  if (face.length === 4) {
    // The diagonal that leaves the two triangles facing most nearly the same way.
    const [a, b, c, d] = face.map((v) => p.vertices[v] as Vec3) as [Vec3, Vec3, Vec3, Vec3];
    const first = dot(unit(cross(sub(b, a), sub(c, a))), unit(cross(sub(c, a), sub(d, a))));
    const second = dot(unit(cross(sub(b, a), sub(d, a))), unit(cross(sub(c, b), sub(d, b))));
    return first >= second ? [0, 1, 2, 0, 2, 3] : [0, 1, 3, 1, 2, 3];
  }
  return triangulate(face.map((v) => p.vertices[v] as Vec3));
}

/** The mesh as the rest of the app keeps it: triangles, with the faces kept beside them when any has more than three corners. */
export function toMeshData(p: PolyMesh): { positions: number[]; indices: number[]; faces?: number[][] } {
  const indices: number[] = [];
  for (const face of p.faces) for (const k of fill(p, face)) indices.push(face[k] as number);
  const polygons = p.faces.some((f) => f.length > 3);
  return { positions: p.vertices.flat(), indices, ...(polygons ? { faces: p.faces.map((f) => [...f]) } : {}) };
}

/** Which face each triangle of `toMeshData` belongs to. */
export function triangleFaces(p: PolyMesh): number[] {
  const out: number[] = [];
  p.faces.forEach((face, f) => {
    for (let k = 0; k < fill(p, face).length / 3; k++) out.push(f);
  });
  return out;
}

export const edgeId = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Every edge with the faces on it. */
export function edgesOf(p: PolyMesh): Map<string, { a: number; b: number; faces: number[] }> {
  const edges = new Map<string, { a: number; b: number; faces: number[] }>();
  p.faces.forEach((face, f) => {
    for (let i = 0; i < face.length; i++) {
      const a = face[i] as number;
      const b = face[(i + 1) % face.length] as number;
      const key = edgeId(a, b);
      const e = edges.get(key);
      if (e) e.faces.push(f);
      else edges.set(key, { a: Math.min(a, b), b: Math.max(a, b), faces: [f] });
    }
  });
  return edges;
}

export const faceCentreOf = (p: PolyMesh, f: number): Vec3 => {
  const face = p.faces[f] ?? [];
  return scale(
    face.reduce<Vec3>((sum, v) => add(sum, p.vertices[v] as Vec3), [0, 0, 0]),
    1 / Math.max(1, face.length),
  );
};

/** A face's normal (Newell's way, sound for any polygon) and its area. */
export function faceFrame(p: PolyMesh, f: number): { normal: Vec3; area: number } {
  const face = p.faces[f] ?? [];
  let n: Vec3 = [0, 0, 0];
  for (let i = 0; i < face.length; i++) n = add(n, cross(p.vertices[face[i] as number] as Vec3, p.vertices[face[(i + 1) % face.length] as number] as Vec3));
  const twice = length(n);
  return { normal: twice > 0 ? scale(n, 1 / twice) : [0, 0, 1], area: twice / 2 };
}

/** The longest edge of a face over its shortest. */
export function aspectOf(p: PolyMesh, f: number): number {
  const face = p.faces[f] ?? [];
  const lengths = face.map((v, i) => dist(p.vertices[v] as Vec3, p.vertices[face[(i + 1) % face.length] as number] as Vec3));
  const shortest = Math.min(...lengths);
  return shortest > 0 ? Math.max(...lengths) / shortest : Number.POSITIVE_INFINITY;
}

const segmentDistance = (q: Vec3, a: Vec3, b: Vec3): number => {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(q, a), ab) / (dot(ab, ab) || 1)));
  return dist(q, add(a, scale(ab, t)));
};

export function nearestVertexOf(p: PolyMesh, q: Vec3): number {
  let best = 0;
  for (let i = 1; i < p.vertices.length; i++) if (dist(p.vertices[i] as Vec3, q) < dist(p.vertices[best] as Vec3, q)) best = i;
  return best;
}
export function nearestEdgeOf(p: PolyMesh, q: Vec3): [number, number] {
  let best: [number, number] = [0, 0];
  let nearest = Number.POSITIVE_INFINITY;
  for (const e of edgesOf(p).values()) {
    const d = segmentDistance(q, p.vertices[e.a] as Vec3, p.vertices[e.b] as Vec3);
    if (d < nearest) {
      nearest = d;
      best = [e.a, e.b];
    }
  }
  return best;
}
/** The face whose edges and middle lie nearest a point. */
export function nearestFaceOf(p: PolyMesh, q: Vec3): number {
  let best = 0;
  let nearest = Number.POSITIVE_INFINITY;
  p.faces.forEach((face, f) => {
    // Inside a face its plane is what is near; outside it, its edges.
    const { normal } = faceFrame(p, f);
    const centre = faceCentreOf(p, f);
    const onPlane = sub(q, scale(normal, dot(sub(q, centre), normal)));
    let inside = true;
    let toEdge = Number.POSITIVE_INFINITY;
    for (let i = 0; i < face.length; i++) {
      const a = p.vertices[face[i] as number] as Vec3;
      const b = p.vertices[face[(i + 1) % face.length] as number] as Vec3;
      if (dot(cross(sub(b, a), sub(onPlane, a)), normal) < 0) inside = false;
      toEdge = Math.min(toEdge, segmentDistance(q, a, b));
    }
    const d = inside ? Math.abs(dot(sub(q, centre), normal)) : toEdge;
    if (d < nearest) {
      nearest = d;
      best = f;
    }
  });
  return best;
}

/** Takes away faces that have closed up and vertices no face uses, and numbers what is left again. */
export function tidy(p: PolyMesh): PolyMesh {
  const faces: number[][] = [];
  for (const face of p.faces) {
    const ring = face.filter((v, i) => v !== face[(i + 1) % face.length]);
    if (new Set(ring).size >= 3 && ring.length === new Set(ring).size) faces.push(ring);
  }
  const used = new Set(faces.flat());
  const renumber = new Map<number, number>();
  const vertices: Vec3[] = [];
  p.vertices.forEach((v, i) => {
    if (!used.has(i)) return;
    renumber.set(i, vertices.length);
    vertices.push(v);
  });
  return { vertices, faces: faces.map((f) => f.map((v) => renumber.get(v) as number)) };
}

/** Moves every use of some vertices onto one of them, placed at `at`. */
function mergeInto(p: PolyMesh, keep: number, others: readonly number[], at: Vec3): PolyMesh {
  const gone = new Set(others);
  const vertices = p.vertices.map((v, i) => (i === keep ? at : v));
  return tidy({ vertices, faces: p.faces.map((f) => f.map((v) => (gone.has(v) ? keep : v))) });
}

/** Closes an edge up: its two ends become one vertex at its middle. */
/**
 * Faces pulled out along a way, and open edges with them: what was picked goes along, and new faces
 * join its border to where it was.  Faces keep their numbers; `edges` are the picked edges where
 * they are now.
 */
export function pulledParts(p: PolyMesh, picked: readonly number[], edges: readonly (readonly [number, number])[], by: Vec3): { mesh: PolyMesh; edges: [number, number][] } {
  const inside = new Set(picked);
  const vertices = [...p.vertices];
  const faces = p.faces.map((f) => [...f]);
  const lifted = new Map<number, number>();
  const lift = (v: number): number => {
    let n = lifted.get(v);
    if (n === undefined) {
      const q = p.vertices[v] as Vec3;
      n = vertices.length;
      vertices.push([q[0] + by[0], q[1] + by[1], q[2] + by[2]]);
      lifted.set(v, n);
    }
    return n;
  };
  const users = edgesOf(p);
  // Which way each border edge runs in the picked face it belongs to: the new face is wound to match.
  for (const f of inside) {
    const ring = p.faces[f];
    if (!ring) continue;
    faces[f] = ring.map(lift);
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % ring.length] as number;
      const beside = users.get(edgeId(a, b))?.faces ?? [];
      if (beside.every((g) => g === f || !inside.has(g))) faces.push([a, b, lift(b), lift(a)]);
    });
  }
  const now: [number, number][] = [];
  for (const [a, b] of edges) {
    const beside = users.get(edgeId(a, b))?.faces ?? [];
    if (beside.some((g) => inside.has(g))) continue;
    if (beside.length !== 1) throw new Error('Only open edges, with a face on one side of them, can be pulled out into new faces.');
    const ring = p.faces[beside[0] as number] as number[];
    const k = ring.indexOf(a);
    const [x, y] = ring[(k + 1) % ring.length] === b ? [a, b] : [b, a];
    faces.push([y, x, lift(x), lift(y)]);
    now.push([lift(a), lift(b)]);
  }
  return { mesh: { vertices, faces }, edges: now };
}

export const collapseEdge = (p: PolyMesh, a: number, b: number): PolyMesh => mergeInto(p, a, [b], lerp(p.vertices[a] as Vec3, p.vertices[b] as Vec3, 0.5));

/** Closes a face up: its corners become one vertex at its middle. */
export function collapseFace(p: PolyMesh, f: number): PolyMesh {
  const face = p.faces[f];
  if (!face) return p;
  return mergeInto(p, face[0] as number, face.slice(1), faceCentreOf(p, f));
}

/** Moves a vertex onto the nearest vertex it shares an edge with. */
export function collapseVertex(p: PolyMesh, v: number): PolyMesh {
  let nearest = -1;
  for (const e of edgesOf(p).values()) {
    const other = e.a === v ? e.b : e.b === v ? e.a : -1;
    if (other >= 0 && (nearest < 0 || dist(p.vertices[other] as Vec3, p.vertices[v] as Vec3) < dist(p.vertices[nearest] as Vec3, p.vertices[v] as Vec3))) nearest = other;
  }
  return nearest < 0 ? p : mergeInto(p, nearest, [v], p.vertices[nearest] as Vec3);
}

/** Closes up, one after another, the faces a test picks; the test is asked again as the mesh changes. */
export function collapseFacesWhere(p: PolyMesh, test: (mesh: PolyMesh, face: number) => boolean, limit = 100000): { mesh: PolyMesh; count: number } {
  let mesh = p;
  let count = 0;
  for (let guard = 0; guard < limit; guard++) {
    const f = mesh.faces.findIndex((_, i) => test(mesh, i));
    if (f < 0) break;
    mesh = collapseFace(mesh, f);
    count++;
  }
  return { mesh, count };
}

/** Closes up every edge shorter than a length, shortest first. */
export function collapseShortEdges(p: PolyMesh, shorterThan: number): { mesh: PolyMesh; count: number } {
  let mesh = p;
  let count = 0;
  for (let guard = 0; guard < 200000; guard++) {
    let best: { a: number; b: number } | null = null;
    let shortest = shorterThan;
    for (const e of edgesOf(mesh).values()) {
      const d = dist(mesh.vertices[e.a] as Vec3, mesh.vertices[e.b] as Vec3);
      if (d < shortest) {
        shortest = d;
        best = e;
      }
    }
    if (!best) break;
    mesh = collapseEdge(mesh, best.a, best.b);
    count++;
  }
  return { mesh, count };
}

/** Puts a vertex on an edge, part of the way from a to b, and divides the faces on the edge there. */
export function splitEdge(p: PolyMesh, a: number, b: number, t = 0.5): PolyMesh {
  const added = p.vertices.length;
  const vertices = [...p.vertices, lerp(p.vertices[a] as Vec3, p.vertices[b] as Vec3, t)];
  const faces: number[][] = [];
  for (const face of p.faces) {
    const i = face.findIndex((v, k) => {
      const next = face[(k + 1) % face.length];
      return (v === a && next === b) || (v === b && next === a);
    });
    if (i < 0) faces.push(face);
    else if (face.length === 3) {
      // A triangle becomes two, each keeping the way it faces.
      const [u, v, w] = [face[i] as number, face[(i + 1) % 3] as number, face[(i + 2) % 3] as number];
      faces.push([u, added, w], [added, v, w]);
    } else faces.push([...face.slice(0, i + 1), added, ...face.slice(i + 1)]);
  }
  return { vertices, faces };
}

/** Turns the edge two triangles share to run between their other two corners. */
export function swapEdge(p: PolyMesh, a: number, b: number): PolyMesh {
  const edge = edgesOf(p).get(edgeId(a, b));
  if (edge?.faces.length !== 2) throw new Error('That edge does not lie between two faces.');
  const [f1, f2] = edge.faces as [number, number];
  const [one, two] = [p.faces[f1] as number[], p.faces[f2] as number[]];
  if (one.length !== 3 || two.length !== 3) throw new Error('Both faces on the edge must be triangles.');
  // Read the first face as (u, v, c) with u to v along the edge; the second then holds (v, u, d).
  const i = one.findIndex((v, k) => (v === a && one[(k + 1) % 3] === b) || (v === b && one[(k + 1) % 3] === a));
  const [u, v, c] = [one[i] as number, one[(i + 1) % 3] as number, one[(i + 2) % 3] as number];
  const d = two.find((x) => x !== u && x !== v) as number;
  const faces = p.faces.map((face, f) => (f === f1 ? [u, d, c] : f === f2 ? [d, v, c] : face));
  return { vertices: p.vertices, faces };
}

/** Gives each side of some edges vertices of its own, so that the mesh can part there. */
export function unweldEdges(p: PolyMesh, edges: readonly (readonly [number, number])[]): PolyMesh {
  const cut = new Set(edges.map(([a, b]) => edgeId(a, b)));
  const all = edgesOf(p);
  const vertices = [...p.vertices];
  const faces = p.faces.map((f) => [...f]);
  for (const v of new Set(edges.flat())) {
    // Faces round the vertex fall into groups joined through edges that are not cut.
    const around = p.faces.map((face, f) => (face.includes(v) ? f : -1)).filter((f) => f >= 0);
    const group = new Map<number, number>();
    let groups = 0;
    for (const start of around) {
      if (group.has(start)) continue;
      group.set(start, groups);
      const stack = [start];
      while (stack.length) {
        const face = p.faces[stack.pop() as number] as number[];
        const k = face.indexOf(v);
        for (const other of [face[(k + 1) % face.length] as number, face[(k + face.length - 1) % face.length] as number]) {
          const key = edgeId(v, other);
          if (cut.has(key)) continue;
          for (const g of all.get(key)?.faces ?? [])
            if (!group.has(g)) {
              group.set(g, groups);
              stack.push(g);
            }
        }
      }
      groups++;
    }
    // The first group keeps the vertex; each further group gets a copy.
    const copies = new Map<number, number>();
    for (const f of around) {
      const g = group.get(f) as number;
      if (g === 0) continue;
      let mine = copies.get(g);
      if (mine === undefined) {
        mine = vertices.length;
        vertices.push([...(p.vertices[v] as Vec3)] as Vec3);
        copies.set(g, mine);
      }
      (faces[f] as number[])[(p.faces[f] as number[]).indexOf(v)] = mine;
    }
  }
  return { vertices, faces };
}

/** Gives every face round some vertices a copy of its own. */
export function unweldVertices(p: PolyMesh, which: readonly number[]): PolyMesh {
  const pick = new Set(which);
  const vertices = [...p.vertices];
  const seen = new Set<number>();
  const faces = p.faces.map((face) =>
    face.map((v) => {
      if (!pick.has(v)) return v;
      if (!seen.has(v)) {
        seen.add(v);
        return v;
      }
      vertices.push([...(p.vertices[v] as Vec3)] as Vec3);
      return vertices.length - 1;
    }),
  );
  return { vertices, faces };
}

/** Makes some vertices one, at their middle. */
export function weldVertices(p: PolyMesh, which: readonly number[]): PolyMesh {
  if (which.length < 2) return p;
  const at = scale(
    which.reduce<Vec3>((sum, v) => add(sum, p.vertices[v] as Vec3), [0, 0, 0]),
    1 / which.length,
  );
  return mergeInto(p, which[0] as number, which.slice(1), at);
}

/** Moves vertices that lie within a distance of each other to one place (without joining them). */
export function alignVertices(p: PolyMesh, distance: number): { mesh: PolyMesh; moved: number } {
  const vertices = p.vertices.map((v) => [...v] as Vec3);
  const done = new Array<boolean>(vertices.length).fill(false);
  let moved = 0;
  for (let i = 0; i < vertices.length; i++) {
    if (done[i]) continue;
    const cluster = [i];
    for (let j = i + 1; j < vertices.length; j++) if (!done[j] && dist(p.vertices[i] as Vec3, p.vertices[j] as Vec3) <= distance) cluster.push(j);
    if (cluster.length < 2) continue;
    const at = scale(
      cluster.reduce<Vec3>((sum, v) => add(sum, p.vertices[v] as Vec3), [0, 0, 0]),
      1 / cluster.length,
    );
    for (const v of cluster) {
      if (dist(vertices[v] as Vec3, at) > 0) moved++;
      vertices[v] = at;
      done[v] = true;
    }
  }
  return { mesh: { vertices, faces: p.faces }, moved };
}

/** Every face as triangles. */
export function triangulated(p: PolyMesh, only?: (face: number) => boolean): PolyMesh {
  const faces: number[][] = [];
  p.faces.forEach((face, f) => {
    if (face.length === 3 || (only && !only(f))) {
      faces.push(face);
      return;
    }
    const tri = fill(p, face);
    for (let k = 0; k + 2 < tri.length; k += 3) faces.push([face[tri[k] as number] as number, face[tri[k + 1] as number] as number, face[tri[k + 2] as number] as number]);
  });
  return { vertices: p.vertices, faces };
}

/** How far a quad's fourth corner stands off the plane of its other three, over its longest side. */
export function warpOf(p: PolyMesh, f: number): number {
  const face = p.faces[f] ?? [];
  if (face.length !== 4) return 0;
  const [a, b, c, d] = face.map((v) => p.vertices[v] as Vec3) as [Vec3, Vec3, Vec3, Vec3];
  const n = unit(cross(sub(b, a), sub(c, a)));
  const size = Math.max(dist(a, b), dist(b, c), dist(c, d), dist(d, a)) || 1;
  return Math.abs(dot(sub(d, a), n)) / size;
}

/**
 * Pairs triangles into quads where the two lie nearly flat together and the quad they would
 * make is convex; the squarest pairs are made first.  `angle` is in radians; `ratio` is how many
 * times the shortest side the longest may be, `even` how long the shorter diagonal must be at least
 * as a share of the longer.
 */
export function quadrangulated(p: PolyMesh, angle: number, ratio = 0, even = 0): { mesh: PolyMesh; made: number } {
  const candidates: { score: number; faces: [number, number]; quad: number[] }[] = [];
  for (const e of edgesOf(p).values()) {
    if (e.faces.length !== 2) continue;
    const [f1, f2] = e.faces as [number, number];
    const [one, two] = [p.faces[f1] as number[], p.faces[f2] as number[]];
    if (one.length !== 3 || two.length !== 3) continue;
    const n1 = faceFrame(p, f1).normal;
    const n2 = faceFrame(p, f2).normal;
    const bend = Math.acos(Math.max(-1, Math.min(1, dot(n1, n2))));
    if (bend > angle) continue;
    const i = one.findIndex((v, k) => (v === e.a && one[(k + 1) % 3] === e.b) || (v === e.b && one[(k + 1) % 3] === e.a));
    if (i < 0) continue;
    const [u, v, c] = [one[i] as number, one[(i + 1) % 3] as number, one[(i + 2) % 3] as number];
    const d = two.find((x) => x !== u && x !== v);
    if (d === undefined) continue;
    const quad = [u, d, v, c];
    const pts = quad.map((x) => p.vertices[x] as Vec3);
    const n = unit(add(n1, n2));
    // Convex: every corner turns the same way about the shared normal.
    let convex = true;
    let squareness = 0;
    for (let k = 0; k < 4; k++) {
      const [a, b, c2] = [pts[k] as Vec3, pts[(k + 1) % 4] as Vec3, pts[(k + 2) % 4] as Vec3];
      const turn = dot(cross(sub(b, a), sub(c2, b)), n);
      if (turn <= 1e-12) convex = false;
      const corner = Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(a, b)), unit(sub(c2, b))))));
      squareness += Math.abs(corner - Math.PI / 2);
    }
    if (!convex) continue;
    const sides = pts.map((q, k) => dist(q, pts[(k + 1) % 4] as Vec3));
    if (ratio > 0 && Math.max(...sides) / (Math.min(...sides) || 1e-300) > ratio) continue;
    const across = [dist(pts[0] as Vec3, pts[2] as Vec3), dist(pts[1] as Vec3, pts[3] as Vec3)];
    if (even > 0 && Math.min(...across) < even * Math.max(...across)) continue;
    candidates.push({ score: squareness + bend, faces: [f1, f2], quad });
  }
  candidates.sort((a, b) => a.score - b.score);
  const used = new Set<number>();
  const quads: number[][] = [];
  for (const c of candidates) {
    if (used.has(c.faces[0]) || used.has(c.faces[1])) continue;
    used.add(c.faces[0]);
    used.add(c.faces[1]);
    quads.push(c.quad);
  }
  return { mesh: { vertices: p.vertices, faces: [...p.faces.filter((_, f) => !used.has(f)), ...quads] }, made: quads.length };
}

/** Joins faces that lie in one plane and touch into single n-gons, where their outline is one ring. */
export function coplanarToNgons(p: PolyMesh, angle: number, least = 3): { mesh: PolyMesh; made: number } {
  const edges = edgesOf(p);
  const normals = p.faces.map((_, f) => faceFrame(p, f).normal);
  const group = new Array<number>(p.faces.length).fill(-1);
  let groups = 0;
  for (let start = 0; start < p.faces.length; start++) {
    if (group[start] !== -1) continue;
    const stack = [start];
    group[start] = groups;
    while (stack.length) {
      const f = stack.pop() as number;
      const face = p.faces[f] as number[];
      for (let i = 0; i < face.length; i++) {
        for (const g of edges.get(edgeId(face[i] as number, face[(i + 1) % face.length] as number))?.faces ?? []) {
          if (group[g] !== -1 || Math.acos(Math.max(-1, Math.min(1, dot(normals[start] as Vec3, normals[g] as Vec3)))) > angle) continue;
          group[g] = groups;
          stack.push(g);
        }
      }
    }
    groups++;
  }
  const faces: number[][] = [];
  let made = 0;
  for (let g = 0; g < groups; g++) {
    const members = p.faces.map((_, f) => f).filter((f) => group[f] === g);
    if (members.length < Math.max(2, least - 1)) {
      for (const f of members) faces.push(p.faces[f] as number[]);
      continue;
    }
    // The outline: edges used once within the group, kept the way their face runs.
    const next = new Map<number, number>();
    let single = true;
    for (const f of members) {
      const face = p.faces[f] as number[];
      for (let i = 0; i < face.length; i++) {
        const [a, b] = [face[i] as number, face[(i + 1) % face.length] as number];
        const inside = (edges.get(edgeId(a, b))?.faces ?? []).filter((x) => group[x] === g).length;
        if (inside !== 1) continue;
        if (next.has(a)) single = false;
        next.set(a, b);
      }
    }
    const first = next.keys().next().value as number | undefined;
    const ring: number[] = [];
    if (first !== undefined) {
      let at = first;
      for (let guard = 0; guard <= next.size; guard++) {
        ring.push(at);
        at = next.get(at) as number;
        if (at === first || at === undefined) break;
      }
    }
    if (!single || ring.length !== next.size || ring.length < least) {
      for (const f of members) faces.push(p.faces[f] as number[]);
      continue;
    }
    // Corners that lie on a straight run of the outline are not corners of the n-gon.
    const corners = ring.filter((v, i) => {
      const a = p.vertices[ring[(i + ring.length - 1) % ring.length] as number] as Vec3;
      const b = p.vertices[v] as Vec3;
      const c = p.vertices[ring[(i + 1) % ring.length] as number] as Vec3;
      return length(cross(unit(sub(b, a)), unit(sub(c, b)))) > 1e-9 || edgesAt(p, v, members) > 2;
    });
    faces.push(corners.length >= 3 ? corners : ring);
    made++;
  }
  return { mesh: tidy({ vertices: p.vertices, faces }), made };
}
/** How many faces outside a set use a vertex: such a vertex must stay on the outline. */
function edgesAt(p: PolyMesh, v: number, members: readonly number[]): number {
  const inside = new Set(members);
  return p.faces.some((face, f) => !inside.has(f) && face.includes(v)) ? 3 : 0;
}

/** Faces that use the same vertices as an earlier face (after vertices in one place are counted as one). */
export function duplicateFaces(p: PolyMesh, tolerance = 1e-9): number[] {
  const where = new Map<string, number>();
  const same = p.vertices.map((v) => {
    const key = v.map((x) => Math.round(x / Math.max(tolerance, 1e-12))).join(',');
    if (!where.has(key)) where.set(key, where.size);
    return where.get(key) as number;
  });
  const seen = new Set<string>();
  const out: number[] = [];
  p.faces.forEach((face, f) => {
    const key = face
      .map((v) => same[v] as number)
      .sort((a, b) => a - b)
      .join(',');
    if (seen.has(key)) out.push(f);
    else seen.add(key);
  });
  return out;
}

/* ------------------------------------------------------ loops and rings -- */

/** The edge across a quad from one of its edges, or null in a face that is not a quad. */
function across(face: readonly number[], a: number, b: number): [number, number] | null {
  if (face.length !== 4) return null;
  const i = face.findIndex((v, k) => (v === a && face[(k + 1) % 4] === b) || (v === b && face[(k + 1) % 4] === a));
  return i < 0 ? null : [face[(i + 2) % 4] as number, face[(i + 3) % 4] as number];
}

/** The ring of edges that face one another across quads, starting from an edge; and the faces between them. */
export function edgeRing(p: PolyMesh, a: number, b: number): { edges: [number, number][]; faces: number[] } {
  const all = edgesOf(p);
  const edges: [number, number][] = [[a, b]];
  const faces: number[] = [];
  const seen = new Set([edgeId(a, b)]);
  for (const start of all.get(edgeId(a, b))?.faces ?? []) {
    let [u, v] = [a, b];
    let f: number | undefined = start;
    while (f !== undefined && !faces.includes(f)) {
      const opposite = across(p.faces[f] as number[], u, v);
      if (!opposite) break;
      faces.push(f);
      if (seen.has(edgeId(opposite[0], opposite[1]))) break;
      seen.add(edgeId(opposite[0], opposite[1]));
      edges.push(opposite);
      const here: number = f;
      f = all.get(edgeId(opposite[0], opposite[1]))?.faces.find((x) => x !== here);
      [u, v] = opposite;
    }
  }
  return { edges, faces };
}

/** The loop of edges that runs on through vertices where four quads meet, starting from an edge. */
export function edgeLoop(p: PolyMesh, a: number, b: number): [number, number][] {
  const all = edgesOf(p);
  const out: [number, number][] = [[a, b]];
  const seen = new Set([edgeId(a, b)]);
  const walk = (from: number, through: number): void => {
    let [u, v] = [from, through];
    for (let guard = 0; guard < p.vertices.length + 2; guard++) {
      // At v: the edge that shares no face with the edge we came along.
      const around = [...all.values()].filter((e) => e.a === v || e.b === v);
      if (around.length !== 4) return;
      const came = all.get(edgeId(u, v));
      const onward = around.find((e) => edgeId(e.a, e.b) !== edgeId(u, v) && !e.faces.some((f) => came?.faces.includes(f)));
      if (!onward) return;
      const w = onward.a === v ? onward.b : onward.a;
      if (seen.has(edgeId(v, w))) return;
      seen.add(edgeId(v, w));
      out.push([v, w]);
      [u, v] = [v, w];
    }
  };
  walk(a, b);
  walk(b, a);
  return out;
}

/** The faces reached from a face without crossing any of some edges. */
export function facesWithin(p: PolyMesh, start: number, walls: readonly (readonly [number, number])[]): number[] {
  const wall = new Set(walls.map(([a, b]) => edgeId(a, b)));
  const all = edgesOf(p);
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const face = p.faces[stack.pop() as number] as number[];
    for (let i = 0; i < face.length; i++) {
      const key = edgeId(face[i] as number, face[(i + 1) % face.length] as number);
      if (wall.has(key)) continue;
      for (const g of all.get(key)?.faces ?? [])
        if (!seen.has(g)) {
          seen.add(g);
          stack.push(g);
        }
    }
  }
  return [...seen].sort((x, y) => x - y);
}

/** Faces (of three or four sides) in a net of lines: every ring of three or four lines with no line across it. */
export function facesFromLines(lines: readonly (readonly [Vec3, Vec3])[], tolerance: number): PolyMesh {
  const vertices: Vec3[] = [];
  const at = (q: Vec3): number => {
    const found = vertices.findIndex((v) => dist(v, q) <= tolerance);
    if (found >= 0) return found;
    vertices.push([...q] as Vec3);
    return vertices.length - 1;
  };
  const joined = new Map<number, Set<number>>();
  for (const [a, b] of lines) {
    const [i, j] = [at(a), at(b)];
    if (i === j) continue;
    joined.set(i, (joined.get(i) ?? new Set()).add(j));
    joined.set(j, (joined.get(j) ?? new Set()).add(i));
  }
  const has = (i: number, j: number) => joined.get(i)?.has(j) ?? false;
  const faces: number[][] = [];
  const seen = new Set<string>();
  const keep = (ring: number[]) => {
    const key = [...ring].sort((x, y) => x - y).join(',');
    if (!seen.has(key)) {
      seen.add(key);
      faces.push(ring);
    }
  };
  for (const [i, around] of joined)
    for (const j of around)
      for (const k of joined.get(j) ?? []) {
        if (k === i) continue;
        if (has(k, i)) {
          if (i < j && j < k) keep([i, j, k]);
          continue;
        }
        for (const l of joined.get(k) ?? []) if (l !== j && l !== i && has(l, i) && !has(j, l)) keep([i, j, k, l]);
      }
  return { vertices, faces };
}

/** The naked edges of a mesh joined end to end into rings of vertex numbers. */
export function nakedRings(p: PolyMesh): number[][] {
  const next = new Map<number, number>();
  for (const face of p.faces)
    for (let i = 0; i < face.length; i++) {
      const [a, b] = [face[i] as number, face[(i + 1) % face.length] as number];
      next.set(a * p.vertices.length + b, b);
    }
  const edges = edgesOf(p);
  const onward = new Map<number, number>();
  for (const e of edges.values()) {
    if (e.faces.length !== 1) continue;
    // Kept the way its one face runs.
    if (next.has(e.a * p.vertices.length + e.b)) onward.set(e.a, e.b);
    else onward.set(e.b, e.a);
  }
  const rings: number[][] = [];
  const used = new Set<number>();
  for (const start of onward.keys()) {
    if (used.has(start)) continue;
    const ring: number[] = [];
    let at: number | undefined = start;
    while (at !== undefined && !used.has(at)) {
      used.add(at);
      ring.push(at);
      at = onward.get(at);
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

/** A mesh whose triangles share corners again where they meet at no more than an angle: only corners in the same place are joined. */
export function weldAt(m: { readonly positions: readonly number[]; readonly indices: readonly number[] }, angle: number): { positions: number[]; indices: number[]; from: number[] } {
  const at = (i: number): Vec3 => [m.positions[3 * i] as number, m.positions[3 * i + 1] as number, m.positions[3 * i + 2] as number];
  const n = m.positions.length / 3;
  const place = new Map<string, number>();
  const spot = Array.from({ length: n }, (_, i) => {
    const key = placeKey(at(i), 7);
    const had = place.get(key);
    if (had === undefined) place.set(key, i);
    return had ?? i;
  });
  const root = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (root[r] !== r) r = root[r] as number;
    root[i] = r;
    return r;
  };
  const met = new Map<string, { a: number; b: number; normal: Vec3 }[]>();
  for (let k = 0; k < m.indices.length; k += 3) {
    const f = [m.indices[k] as number, m.indices[k + 1] as number, m.indices[k + 2] as number] as const;
    const normal = unit(cross(sub(at(f[1]), at(f[0])), sub(at(f[2]), at(f[0]))));
    for (let j = 0; j < 3; j++) {
      const [a, b] = [f[j] as number, f[(j + 1) % 3] as number];
      const [p, q] = [spot[a] as number, spot[b] as number];
      const flip = p > q;
      const key = flip ? `${q},${p}` : `${p},${q}`;
      const list = met.get(key) ?? [];
      for (const o of list)
        if (Math.acos(Math.max(-1, Math.min(1, dot(o.normal, normal)))) <= angle + 1e-9) {
          root[find(flip ? b : a)] = find(o.a);
          root[find(flip ? a : b)] = find(o.b);
        }
      list.push({ a: flip ? b : a, b: flip ? a : b, normal });
      met.set(key, list);
    }
  }
  const slot = new Map<number, number>();
  const from: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!slot.has(r)) {
      slot.set(r, from.length);
      from.push(r);
    }
  }
  return { positions: from.flatMap((i) => at(i)), indices: m.indices.map((i) => slot.get(find(i)) as number), from };
}

/** A mesh whose triangles no longer share corners where they meet at more than an angle. */
export function unweldAt(m: { readonly positions: readonly number[]; readonly indices: readonly number[] }, angle: number): { positions: number[]; indices: number[] } {
  const at = (i: number): Vec3 => [m.positions[3 * i] as number, m.positions[3 * i + 1] as number, m.positions[3 * i + 2] as number];
  const faces: number[][] = [];
  for (let k = 0; k < m.indices.length; k += 3) faces.push([m.indices[k] as number, m.indices[k + 1] as number, m.indices[k + 2] as number]);
  const normals = faces.map(([a, b, c]) => unit(cross(sub(at(b as number), at(a as number)), sub(at(c as number), at(a as number)))));
  const met = new Map<string, { edge: [number, number]; faces: number[] }>();
  faces.forEach((f, i) => {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [f[k] as number, f[(k + 1) % 3] as number];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const had = met.get(key) ?? { edge: [a, b], faces: [] };
      had.faces.push(i);
      met.set(key, had);
    }
  });
  const sharp = [...met.values()].filter(
    (e) => e.faces.length === 2 && Math.acos(Math.max(-1, Math.min(1, dot(normals[e.faces[0] as number] as Vec3, normals[e.faces[1] as number] as Vec3)))) > angle + 1e-9,
  );
  const cut = unweldEdges(
    { vertices: Array.from({ length: m.positions.length / 3 }, (_, i) => at(i)), faces },
    sharp.map((e) => e.edge),
  );
  return { positions: cut.vertices.flat(), indices: cut.faces.flat() };
}
