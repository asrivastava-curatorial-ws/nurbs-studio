/**
 * Triangle meshes for NURBS Studio: primitives, welding, smoothing, subdividing, offsetting,
 * sections by planes, open edges, volumes, hulls, Delaunay triangles and Voronoi cells, and
 * (through libraries the program carries) reducing and booleans.
 */
import { Delaunay } from 'd3-delaunay';
import { add, cross, dist, dot, length, scale, sub, unit, type Vec3 } from './core';
import { treeOf } from './mesh-tree';
import { fromPlane, type Plane, toPlane } from './more';

export interface TriMesh {
  readonly positions: number[];
  readonly indices: number[];
}

const P = (m: TriMesh, i: number): Vec3 => [m.positions[i * 3] as number, m.positions[i * 3 + 1] as number, m.positions[i * 3 + 2] as number];
export const vertexCount = (m: TriMesh): number => m.positions.length / 3;
export const faceCount = (m: TriMesh): number => m.indices.length / 3;
export const vertices = (m: TriMesh): Vec3[] => Array.from({ length: vertexCount(m) }, (_, i) => P(m, i));

export function fromPoints(points: readonly Vec3[], indices: readonly number[]): TriMesh {
  return { positions: points.flatMap((p) => [p[0], p[1], p[2]]), indices: [...indices] };
}

/* ----------------------------------------------------------- primitives -- */

/** A grid of points made into triangles: rows × columns, optionally closed round either way. */
function gridMesh(nu: number, nv: number, at: (i: number, j: number) => Vec3, wrapU = false, wrapV = false): TriMesh {
  const positions: number[] = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) positions.push(...at(i, j));
  const indices: number[] = [];
  const id = (i: number, j: number) => (i % nu) * nv + (j % nv);
  for (let i = 0; i < (wrapU ? nu : nu - 1); i++)
    for (let j = 0; j < (wrapV ? nv : nv - 1); j++) {
      const [a, b, c, d] = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
      indices.push(a, b, c, a, c, d);
    }
  return { positions, indices };
}

export function planeMesh(pl: Plane, width: number, depth: number, nx = 1, ny = 1): TriMesh {
  return gridMesh(nx + 1, ny + 1, (i, j) => fromPlane(pl, [(width * i) / nx, (depth * j) / ny, 0]));
}

export function boxMesh(pl: Plane, x: number, y: number, z: number, n = 1): TriMesh {
  const faces: TriMesh[] = [];
  const side = (o: Vec3, u: Vec3, v: Vec3) => faces.push(gridMesh(n + 1, n + 1, (i, j) => fromPlane(pl, add(o, add(scale(u, i / n), scale(v, j / n))))));
  side([0, 0, 0], [0, y, 0], [x, 0, 0]);
  side([0, 0, z], [x, 0, 0], [0, y, 0]);
  side([0, 0, 0], [x, 0, 0], [0, 0, z]);
  side([0, y, 0], [0, 0, z], [x, 0, 0]);
  side([0, 0, 0], [0, 0, z], [0, y, 0]);
  side([x, 0, 0], [0, y, 0], [0, 0, z]);
  return weld(joinMeshes(faces), 1e-9 * Math.max(x, y, z, 1));
}

export function sphereMesh(pl: Plane, radius: number, around = 24, up = 12): TriMesh {
  const positions: number[] = [...fromPlane(pl, [0, 0, -radius])];
  for (let j = 1; j < up; j++)
    for (let i = 0; i < around; i++) {
      const lat = -Math.PI / 2 + (Math.PI * j) / up;
      const lon = (2 * Math.PI * i) / around;
      positions.push(...fromPlane(pl, [radius * Math.cos(lat) * Math.cos(lon), radius * Math.cos(lat) * Math.sin(lon), radius * Math.sin(lat)]));
    }
  positions.push(...fromPlane(pl, [0, 0, radius]));
  const top = positions.length / 3 - 1;
  const id = (j: number, i: number) => 1 + (j - 1) * around + (i % around);
  const indices: number[] = [];
  for (let i = 0; i < around; i++) {
    indices.push(0, id(1, i + 1), id(1, i));
    indices.push(top, id(up - 1, i), id(up - 1, i + 1));
    for (let j = 1; j < up - 1; j++) indices.push(id(j, i), id(j, i + 1), id(j + 1, i + 1), id(j, i), id(j + 1, i + 1), id(j + 1, i));
  }
  return { positions, indices };
}

/** A sphere of nearly equal triangles: an icosahedron divided `level` times. */
export function icoSphere(pl: Plane, radius: number, level = 2): TriMesh {
  const t = (1 + Math.sqrt(5)) / 2;
  let pts: Vec3[] = (
    [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ] as Vec3[]
  ).map(unit);
  let tris = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];
  for (let l = 0; l < Math.min(level, 6); l++) {
    const mid = new Map<string, number>();
    const next: number[] = [];
    const half = (a: number, b: number) => {
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      let i = mid.get(key);
      if (i === undefined) {
        i = pts.length;
        pts = [...pts, unit(add(pts[a] as Vec3, pts[b] as Vec3))];
        mid.set(key, i);
      }
      return i;
    };
    for (let k = 0; k < tris.length; k += 3) {
      const [a, b, c] = [tris[k] as number, tris[k + 1] as number, tris[k + 2] as number];
      const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)];
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    tris = next;
  }
  return fromPoints(
    pts.map((p) => fromPlane(pl, scale(p, radius))),
    tris,
  );
}

/** A cylinder, cone or truncated cone along a plane's z, with flat ends when asked. */
export function cylinderMesh(pl: Plane, r0: number, r1: number, height: number, around = 24, caps = true): TriMesh {
  const parts: TriMesh[] = [
    gridMesh(around, 2, (i, j) => fromPlane(pl, [(j ? r1 : r0) * Math.cos((2 * Math.PI * i) / around), (j ? r1 : r0) * Math.sin((2 * Math.PI * i) / around), j ? height : 0]), true),
  ];
  if (caps)
    for (const [r, z, flip] of [
      [r0, 0, true],
      [r1, height, false],
    ] as const) {
      if (r < 1e-12) continue;
      const pts: Vec3[] = [fromPlane(pl, [0, 0, z])];
      for (let i = 0; i < around; i++) pts.push(fromPlane(pl, [r * Math.cos((2 * Math.PI * i) / around), r * Math.sin((2 * Math.PI * i) / around), z]));
      const idx: number[] = [];
      for (let i = 0; i < around; i++) idx.push(0, flip ? 1 + ((i + 1) % around) : 1 + i, flip ? 1 + i : 1 + ((i + 1) % around));
      parts.push(fromPoints(pts, idx));
    }
  return weld(joinMeshes(parts), 1e-9 * Math.max(r0, r1, height, 1));
}

export function torusMesh(pl: Plane, major: number, minor: number, around = 32, tube = 16): TriMesh {
  return gridMesh(
    around,
    tube,
    (i, j) => {
      const a = (2 * Math.PI * i) / around;
      const b = (2 * Math.PI * j) / tube;
      const r = major + minor * Math.cos(b);
      return fromPlane(pl, [r * Math.cos(a), r * Math.sin(a), minor * Math.sin(b)]);
    },
    true,
    true,
  );
}

/* ---------------------------------------------------------------- basics -- */

export function joinMeshes(meshes: readonly TriMesh[]): TriMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const m of meshes) {
    const base = positions.length / 3;
    for (const v of m.positions) positions.push(v);
    for (const i of m.indices) indices.push(base + i);
  }
  return { positions, indices };
}

/** Vertices closer than a tolerance made one; triangles that collapse are dropped. */
export function weld(m: TriMesh, tolerance = 1e-6): TriMesh {
  const cell = Math.max(tolerance, 1e-12);
  const grid = new Map<string, number[]>();
  const positions: number[] = [];
  const map: number[] = [];
  const n = vertexCount(m);
  for (let i = 0; i < n; i++) {
    const p = P(m, i);
    const [cx, cy, cz] = [Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)];
    let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++)
      for (let dy = -1; dy <= 1 && found < 0; dy++)
        for (let dz = -1; dz <= 1 && found < 0; dz++)
          for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? [])
            if (Math.hypot((positions[j * 3] as number) - p[0], (positions[j * 3 + 1] as number) - p[1], (positions[j * 3 + 2] as number) - p[2]) <= tolerance) {
              found = j;
              break;
            }
    if (found < 0) {
      found = positions.length / 3;
      positions.push(...p);
      const key = `${cx},${cy},${cz}`;
      const list = grid.get(key);
      if (list) list.push(found);
      else grid.set(key, [found]);
    }
    map.push(found);
  }
  const indices: number[] = [];
  for (let k = 0; k < m.indices.length; k += 3) {
    const [a, b, c] = [map[m.indices[k] as number] as number, map[m.indices[k + 1] as number] as number, map[m.indices[k + 2] as number] as number];
    if (a !== b && b !== c && c !== a) indices.push(a, b, c);
  }
  return { positions, indices };
}

/** Every triangle given corners of its own (so every face shades flat). */
export function unweld(m: TriMesh): TriMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  m.indices.forEach((i, k) => {
    positions.push(...P(m, i));
    indices.push(k);
  });
  return { positions, indices };
}

export const flipMesh = (m: TriMesh): TriMesh => {
  const indices: number[] = [];
  for (let k = 0; k < m.indices.length; k += 3) indices.push(m.indices[k] as number, m.indices[k + 2] as number, m.indices[k + 1] as number);
  return { positions: [...m.positions], indices };
};

export function vertexNormals(m: TriMesh): Vec3[] {
  const n: Vec3[] = Array.from({ length: vertexCount(m) }, () => [0, 0, 0] as Vec3);
  for (let k = 0; k < m.indices.length; k += 3) {
    const [a, b, c] = [m.indices[k] as number, m.indices[k + 1] as number, m.indices[k + 2] as number];
    const f = cross(sub(P(m, b), P(m, a)), sub(P(m, c), P(m, a)));
    for (const i of [a, b, c]) n[i] = add(n[i] as Vec3, f);
  }
  return n.map(unit);
}

export function meshArea(m: TriMesh): number {
  let a = 0;
  for (let k = 0; k < m.indices.length; k += 3)
    a += length(cross(sub(P(m, m.indices[k + 1] as number), P(m, m.indices[k] as number)), sub(P(m, m.indices[k + 2] as number), P(m, m.indices[k] as number)))) / 2;
  return a;
}

/** Volume and centre of a closed mesh (signed tetrahedra from the origin). */
export function meshVolume(m: TriMesh): { volume: number; centroid: Vec3 } {
  let v = 0;
  let c: Vec3 = [0, 0, 0];
  for (let k = 0; k < m.indices.length; k += 3) {
    const [p, q, r] = [P(m, m.indices[k] as number), P(m, m.indices[k + 1] as number), P(m, m.indices[k + 2] as number)];
    const t = dot(p, cross(q, r)) / 6;
    v += t;
    c = add(c, scale(add(add(p, q), r), t / 4));
  }
  return { volume: Math.abs(v), centroid: Math.abs(v) > 1e-18 ? scale(c, 1 / v) : c };
}

const edgeKey = (a: number, b: number) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);

/** For each edge, how many triangles use it. */
function edgeUse(m: TriMesh): Map<number, { a: number; b: number; count: number }> {
  const use = new Map<number, { a: number; b: number; count: number }>();
  for (let k = 0; k < m.indices.length; k += 3)
    for (let e = 0; e < 3; e++) {
      const a = m.indices[k + e] as number;
      const b = m.indices[k + ((e + 1) % 3)] as number;
      const key = edgeKey(a, b);
      const u = use.get(key);
      if (u) u.count++;
      else use.set(key, { a, b, count: 1 });
    }
  return use;
}

/** Edges put end to end into runs of points. */
function chain(edges: readonly [Vec3, Vec3][], tol = 1e-9): Vec3[][] {
  const left = edges.map((e) => [e[0], e[1]] as [Vec3, Vec3]);
  const out: Vec3[][] = [];
  while (left.length) {
    const first = left.pop() as [Vec3, Vec3];
    const run: Vec3[] = [first[0], first[1]];
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const [a, b] = left[i] as [Vec3, Vec3];
        const tip = run[run.length - 1] as Vec3;
        const tail = run[0] as Vec3;
        if (dist(a, tip) <= tol) run.push(b);
        else if (dist(b, tip) <= tol) run.push(a);
        else if (dist(b, tail) <= tol) run.unshift(a);
        else if (dist(a, tail) <= tol) run.unshift(b);
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    out.push(run);
  }
  return out;
}

/** The open boundary of a mesh, as runs of points (none for a closed mesh). */
export function nakedEdges(m: TriMesh): Vec3[][] {
  const w = weld(m, 1e-9 * Math.max(1, sizeOf(m)));
  const open: [Vec3, Vec3][] = [];
  for (const u of edgeUse(w).values()) if (u.count === 1) open.push([P(w, u.a), P(w, u.b)]);
  return chain(open, 1e-9 * Math.max(1, sizeOf(m)));
}

export const isClosedMesh = (m: TriMesh): boolean => faceCount(m) > 0 && nakedEdges(m).length === 0;

/** Every edge once, with how many triangles meet at it. */
export const meshEdgesBy = (m: TriMesh): { readonly a: Vec3; readonly b: Vec3; readonly count: number }[] => [...edgeUse(m).values()].map((u) => ({ a: P(m, u.a), b: P(m, u.b), count: u.count }));
/** Every edge once, as pairs of points. */
export function meshEdges(m: TriMesh): [Vec3, Vec3][] {
  return [...edgeUse(m).values()].map((u) => [P(m, u.a), P(m, u.b)]);
}

export function sizeOf(m: TriMesh): number {
  let lo: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  let hi: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (let i = 0; i < m.positions.length; i += 3) {
    lo = [Math.min(lo[0], m.positions[i] as number), Math.min(lo[1], m.positions[i + 1] as number), Math.min(lo[2], m.positions[i + 2] as number)];
    hi = [Math.max(hi[0], m.positions[i] as number), Math.max(hi[1], m.positions[i + 1] as number), Math.max(hi[2], m.positions[i + 2] as number)];
  }
  return Number.isFinite(lo[0]) ? dist(lo, hi) : 0;
}

/** The separate pieces of a mesh. */
export function splitDisjoint(m: TriMesh): TriMesh[] {
  const w = weld(m, 1e-9 * Math.max(1, sizeOf(m)));
  const parent = Array.from({ length: vertexCount(w) }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  for (let k = 0; k < w.indices.length; k += 3) {
    parent[find(w.indices[k] as number)] = find(w.indices[k + 1] as number);
    parent[find(w.indices[k + 1] as number)] = find(w.indices[k + 2] as number);
  }
  const groups = new Map<number, number[]>();
  for (let k = 0; k < w.indices.length; k += 3) {
    const root = find(w.indices[k] as number);
    const g = groups.get(root) ?? [];
    g.push(w.indices[k] as number, w.indices[k + 1] as number, w.indices[k + 2] as number);
    groups.set(root, g);
  }
  return [...groups.values()].map((idx) => compact({ positions: w.positions, indices: idx }));
}

/** Drops vertices no triangle uses. */
export function compact(m: TriMesh): TriMesh {
  const map = new Map<number, number>();
  const positions: number[] = [];
  const indices = m.indices.map((i) => {
    let j = map.get(i);
    if (j === undefined) {
      j = positions.length / 3;
      positions.push(...P(m, i));
      map.set(i, j);
    }
    return j;
  });
  return { positions, indices };
}

/** Faces turned so neighbours agree which way is out (and, for a closed mesh, so that out is out). */
export function unifyNormals(m: TriMesh): TriMesh {
  const w = weld(m, 1e-9 * Math.max(1, sizeOf(m)));
  const faces = faceCount(w);
  const byEdge = new Map<number, number[]>();
  for (let f = 0; f < faces; f++)
    for (let e = 0; e < 3; e++) {
      const key = edgeKey(w.indices[f * 3 + e] as number, w.indices[f * 3 + ((e + 1) % 3)] as number);
      const l = byEdge.get(key);
      if (l) l.push(f);
      else byEdge.set(key, [f]);
    }
  const idx = [...w.indices];
  const seen = new Array<boolean>(faces).fill(false);
  const has = (f: number, a: number, b: number) => {
    for (let e = 0; e < 3; e++) if (idx[f * 3 + e] === a && idx[f * 3 + ((e + 1) % 3)] === b) return true;
    return false;
  };
  for (let start = 0; start < faces; start++) {
    if (seen[start]) continue;
    seen[start] = true;
    const queue = [start];
    while (queue.length) {
      const f = queue.pop() as number;
      for (let e = 0; e < 3; e++) {
        const a = idx[f * 3 + e] as number;
        const b = idx[f * 3 + ((e + 1) % 3)] as number;
        for (const g of byEdge.get(edgeKey(a, b)) ?? []) {
          if (g === f || seen[g]) continue;
          // A neighbour running the same way along the shared edge faces the other way: turn it.
          if (has(g, a, b)) [idx[g * 3 + 1], idx[g * 3 + 2]] = [idx[g * 3 + 2] as number, idx[g * 3 + 1] as number];
          seen[g] = true;
          queue.push(g);
        }
      }
    }
  }
  const out = { positions: w.positions, indices: idx };
  if (!isClosedMesh(out)) return out;
  let v = 0;
  for (let k = 0; k < idx.length; k += 3) v += dot(P(out, idx[k] as number), cross(P(out, idx[k + 1] as number), P(out, idx[k + 2] as number)));
  return v < 0 ? flipMesh(out) : out;
}

/* ------------------------------------------------------------- reshaping -- */

/** Each vertex moved towards the mean of its neighbours; open edges stay where they are unless told otherwise. */
export function smoothMesh(m: TriMesh, iterations = 5, factor = 0.5, keepBoundary = true): TriMesh {
  const w = weld(m, 1e-9 * Math.max(1, sizeOf(m)));
  const n = vertexCount(w);
  const near: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  const fixed = new Array<boolean>(n).fill(false);
  for (const u of edgeUse(w).values()) {
    (near[u.a] as Set<number>).add(u.b);
    (near[u.b] as Set<number>).add(u.a);
    if (keepBoundary && u.count === 1) {
      fixed[u.a] = true;
      fixed[u.b] = true;
    }
  }
  let pts = vertices(w);
  for (let it = 0; it < iterations; it++)
    pts = pts.map((p, i) => {
      const ns = near[i] as Set<number>;
      if (fixed[i] || ns.size === 0) return p;
      let c: Vec3 = [0, 0, 0];
      for (const j of ns) c = add(c, pts[j] as Vec3);
      return add(p, scale(sub(scale(c, 1 / ns.size), p), factor));
    });
  return fromPoints(pts, w.indices);
}

/** Every triangle cut into four. */
export function subdivideMesh(m: TriMesh): TriMesh {
  const w = weld(m, 1e-9 * Math.max(1, sizeOf(m)));
  const positions = [...w.positions];
  const mid = new Map<number, number>();
  const half = (a: number, b: number) => {
    const key = edgeKey(a, b);
    let i = mid.get(key);
    if (i === undefined) {
      i = positions.length / 3;
      positions.push(...scale(add(P(w, a), P(w, b)), 0.5));
      mid.set(key, i);
    }
    return i;
  };
  const indices: number[] = [];
  for (let k = 0; k < w.indices.length; k += 3) {
    const [a, b, c] = [w.indices[k] as number, w.indices[k + 1] as number, w.indices[k + 2] as number];
    const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)];
    indices.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return { positions, indices };
}

/** A mesh moved out along its normals; with `solid`, joined to the original by walls into a closed shell. */
export function offsetMesh(m: TriMesh, distance: number, solid = false): TriMesh {
  const w = weld(m, 1e-9 * Math.max(1, sizeOf(m)));
  const normals = vertexNormals(w);
  const moved = fromPoints(
    vertices(w).map((p, i) => add(p, scale(normals[i] as Vec3, distance))),
    w.indices,
  );
  if (!solid) return moved;
  const n = vertexCount(w);
  const walls: number[] = [];
  const use = edgeUse(w);
  // Along each open edge, as its one triangle runs it: a wall between the two skins.
  for (let k = 0; k < w.indices.length; k += 3)
    for (let e = 0; e < 3; e++) {
      const a = w.indices[k + e] as number;
      const b = w.indices[k + ((e + 1) % 3)] as number;
      if ((use.get(edgeKey(a, b))?.count ?? 0) !== 1) continue;
      walls.push(a, b, b + n, a, b + n, a + n);
    }
  const inner = distance > 0 ? flipMesh(w) : w;
  const outer = distance > 0 ? moved : flipMesh(moved);
  const wallIdx = distance > 0 ? walls : flipMesh({ positions: [], indices: walls }).indices;
  return { positions: [...w.positions, ...moved.positions], indices: [...inner.indices, ...outer.indices.map((i) => i + n), ...wallIdx] };
}

/** Open loops closed with fans of triangles about their middles. */
export function fillHoles(m: TriMesh): TriMesh {
  const loops = nakedEdges(m).filter((l) => l.length > 3 && dist(l[0] as Vec3, l[l.length - 1] as Vec3) < 1e-7 * Math.max(1, sizeOf(m)));
  if (!loops.length) return m;
  const parts: TriMesh[] = [m];
  for (const loop of loops) {
    const ring = loop.slice(0, -1);
    const c = scale(
      ring.reduce<Vec3>((s, p) => add(s, p), [0, 0, 0]),
      1 / ring.length,
    );
    const idx: number[] = [];
    for (let i = 0; i < ring.length; i++) idx.push(0, 1 + i, 1 + ((i + 1) % ring.length));
    parts.push(fromPoints([c, ...ring], idx));
  }
  return unifyNormals(joinMeshes(parts));
}

/* --------------------------------------------------------------- queries -- */

/** Where a plane cuts a mesh: runs of points (closed where the mesh is). */
export function meshSection(m: TriMesh, pl: Plane): Vec3[][] {
  const segs: [Vec3, Vec3][] = [];
  const h = (p: Vec3) => dot(sub(p, pl.o), pl.z);
  for (let k = 0; k < m.indices.length; k += 3) {
    const tri = [P(m, m.indices[k] as number), P(m, m.indices[k + 1] as number), P(m, m.indices[k + 2] as number)];
    const hs = tri.map(h);
    const pts: Vec3[] = [];
    for (let e = 0; e < 3; e++) {
      const [a, b] = [tri[e] as Vec3, tri[(e + 1) % 3] as Vec3];
      const [ha, hb] = [hs[e] as number, hs[(e + 1) % 3] as number];
      if (ha > 0 !== hb > 0) pts.push(add(a, scale(sub(b, a), ha / (ha - hb))));
    }
    if (pts.length === 2 && dist(pts[0] as Vec3, pts[1] as Vec3) > 1e-12) segs.push([pts[0] as Vec3, pts[1] as Vec3]);
  }
  return chain(segs, 1e-7 * Math.max(1, sizeOf(m)));
}

/** The nearest point of a mesh to a point. */
export function closestOnMesh(m: TriMesh, p: Vec3): { point: Vec3; distance: number; face: number } {
  let best = { point: [0, 0, 0] as Vec3, distance: Number.POSITIVE_INFINITY, face: -1 };
  const look = (face: number): number => {
    const k = 3 * face;
    const q = closestOnTriangle(p, P(m, m.indices[k] as number), P(m, m.indices[k + 1] as number), P(m, m.indices[k + 2] as number));
    const d = dist(p, q);
    // Of two as near as each other the first in the mesh, however they are come upon.
    if (d < best.distance || (d === best.distance && face < best.face)) best = { point: q, distance: d, face };
    return best.distance;
  };
  const tree = treeOf(m);
  if (tree) tree.near(p, look);
  else for (let face = 0; 3 * face < m.indices.length; face++) look(face);
  return best;
}

function closestOnTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, scale(ab, d1 / (d1 - d3)));
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, scale(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, scale(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const den = 1 / (va + vb + vc);
  return add(a, add(scale(ab, vb * den), scale(ac, vc * den)));
}

/** How far along a ray it meets a triangle of a mesh, or null. */
function strike(m: TriMesh, face: number, origin: Vec3, d: Vec3): number | null {
  const k = 3 * face;
  const [a, b, c] = [P(m, m.indices[k] as number), P(m, m.indices[k + 1] as number), P(m, m.indices[k + 2] as number)];
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const h = cross(d, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return null;
  const s = sub(origin, a);
  const u = dot(s, h) / det;
  if (u < 0 || u > 1) return null;
  const q = cross(s, e1);
  const v = dot(d, q) / det;
  if (v < 0 || u + v > 1) return null;
  return dot(e2, q) / det;
}
/** Where a ray first meets a mesh, or null. */
export function rayMesh(m: TriMesh, origin: Vec3, direction: Vec3): { point: Vec3; distance: number; face: number } | null {
  const d = unit(direction);
  let best: { point: Vec3; distance: number; face: number } | null = null;
  const look = (face: number): number | undefined => {
    const t = strike(m, face, origin, d);
    if (t !== null && t > 1e-9 && (!best || t < best.distance || (t === best.distance && face < best.face))) best = { point: add(origin, scale(d, t)), distance: t, face };
    return best?.distance;
  };
  const tree = treeOf(m);
  if (tree) tree.along(origin, d, look);
  else for (let face = 0; 3 * face < m.indices.length; face++) look(face);
  return best;
}

/** Whether a point is inside a closed mesh (by a ray's crossings). */
export function insideMesh(m: TriMesh, p: Vec3): boolean {
  const d = unit([0.5773, 0.6124, 0.5403]);
  let count = 0;
  const look = (face: number): undefined => {
    if ((strike(m, face, p, d) ?? 0) > 1e-12) count++;
  };
  const tree = treeOf(m);
  if (tree) tree.along(p, d, look);
  else for (let face = 0; 3 * face < m.indices.length; face++) look(face);
  return count % 2 === 1;
}

/* --------------------------------------------- hulls, Delaunay, Voronoi -- */

/** Triangles joining points that lie (nearly) in a plane, none of them holding another point in its circle. */
export function delaunay(points: readonly Vec3[], pl: Plane): TriMesh {
  if (points.length < 3) return { positions: [], indices: [] };
  const flat = points.map((p) => toPlane(pl, p));
  const d = Delaunay.from(
    flat,
    (p) => p[0],
    (p) => p[1],
  );
  const indices: number[] = [];
  for (let k = 0; k < d.triangles.length; k += 3) indices.push(d.triangles[k] as number, d.triangles[k + 2] as number, d.triangles[k + 1] as number);
  return fromPoints(points, indices);
}

/** The cell round each point of everything nearer it than any other point, kept inside a rectangle of the plane. */
export function voronoi(points: readonly Vec3[], pl: Plane, min: readonly [number, number], max: readonly [number, number]): Vec3[][] {
  if (!points.length) return [];
  const flat = points.map((p) => toPlane(pl, p));
  const v = Delaunay.from(
    flat,
    (p) => p[0],
    (p) => p[1],
  ).voronoi([min[0], min[1], max[0], max[1]]);
  return points.map((_, i) => (v.cellPolygon(i) ?? []).map(([x, y]) => fromPlane(pl, [x, y, 0])));
}

/** The points on the hull of points in a plane, by their places in the list, counter-clockwise. */
export function hullOrder(points: readonly (readonly [number, number])[]): number[] {
  const order = points
    .map((_, i) => i)
    .sort(
      (i, j) => (points[i] as readonly [number, number])[0] - (points[j] as readonly [number, number])[0] || (points[i] as readonly [number, number])[1] - (points[j] as readonly [number, number])[1],
    );
  const turn = (o: number, a: number, b: number) => {
    const [p, q, r] = [points[o], points[a], points[b]] as [readonly [number, number], readonly [number, number], readonly [number, number]];
    return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  };
  const half = (list: readonly number[]) => {
    const out: number[] = [];
    for (const i of list) {
      while (out.length > 1 && turn(out[out.length - 2] as number, out[out.length - 1] as number, i) <= 1e-15) out.pop();
      out.push(i);
    }
    return out.slice(0, -1);
  };
  return [...half(order), ...half([...order].reverse())];
}
/** The smallest solid without dents that holds points. */
export function convexHull(points: readonly Vec3[]): TriMesh {
  const pts = points.map((p) => [...p] as Vec3);
  const n = pts.length;
  if (n < 4) throw new Error('A hull needs four points at least, not all in a plane.');
  const size = Math.max(1e-12, ...pts.map((p) => dist(p, pts[0] as Vec3)));
  const eps = 1e-10 * size;
  // A first tetrahedron from points far apart.
  let i0 = 0;
  let i1 = 0;
  for (let i = 0; i < n; i++) if ((pts[i] as Vec3)[0] < (pts[i0] as Vec3)[0]) i0 = i;
  for (let i = 0; i < n; i++) if (dist(pts[i] as Vec3, pts[i0] as Vec3) > dist(pts[i1] as Vec3, pts[i0] as Vec3)) i1 = i;
  let i2 = -1;
  let far = eps;
  const ab = unit(sub(pts[i1] as Vec3, pts[i0] as Vec3));
  for (let i = 0; i < n; i++) {
    const d = sub(pts[i] as Vec3, pts[i0] as Vec3);
    const off = length(sub(d, scale(ab, dot(d, ab))));
    if (off > far) {
      far = off;
      i2 = i;
    }
  }
  if (i2 < 0) throw new Error('The points lie in a line.');
  const nrm = unit(cross(sub(pts[i1] as Vec3, pts[i0] as Vec3), sub(pts[i2] as Vec3, pts[i0] as Vec3)));
  let i3 = -1;
  far = eps;
  for (let i = 0; i < n; i++) {
    const off = Math.abs(dot(sub(pts[i] as Vec3, pts[i0] as Vec3), nrm));
    if (off > far) {
      far = off;
      i3 = i;
    }
  }
  if (i3 < 0) throw new Error('The points lie in a plane.');
  const inner = scale(add(add(pts[i0] as Vec3, pts[i1] as Vec3), add(pts[i2] as Vec3, pts[i3] as Vec3)), 0.25);
  type Face = { v: [number, number, number]; n: Vec3; d: number; dead: boolean };
  const faces: Face[] = [];
  const face = (a: number, b: number, c: number) => {
    let nn = unit(cross(sub(pts[b] as Vec3, pts[a] as Vec3), sub(pts[c] as Vec3, pts[a] as Vec3)));
    let v: [number, number, number] = [a, b, c];
    if (dot(nn, sub(inner, pts[a] as Vec3)) > 0) {
      nn = scale(nn, -1);
      v = [a, c, b];
    }
    faces.push({ v, n: nn, d: dot(nn, pts[a] as Vec3), dead: false });
  };
  face(i0, i1, i2);
  face(i0, i1, i3);
  face(i0, i2, i3);
  face(i1, i2, i3);
  for (let i = 0; i < n; i++) {
    if (i === i0 || i === i1 || i === i2 || i === i3) continue;
    const p = pts[i] as Vec3;
    const seen = faces.filter((f) => !f.dead && dot(f.n, p) - f.d > eps);
    if (!seen.length) continue;
    // The horizon: edges of the faces seen that no other seen face shares.
    const edges = new Map<string, [number, number]>();
    for (const f of seen) {
      f.dead = true;
      for (let e = 0; e < 3; e++) {
        const a = f.v[e] as number;
        const b = f.v[(e + 1) % 3] as number;
        const back = `${b}-${a}`;
        if (edges.has(back)) edges.delete(back);
        else edges.set(`${a}-${b}`, [a, b]);
      }
    }
    for (const [a, b] of edges.values()) face(a, b, i);
  }
  return compact({ positions: pts.flat(), indices: faces.filter((f) => !f.dead).flatMap((f) => f.v) });
}

/* ------------------------------------------- through libraries we carry -- */

/** Fewer triangles keeping the shape (meshoptimizer): `ratio` of the triangles kept, 0 to 1. */
export async function reduceMesh(m: TriMesh, ratio: number): Promise<TriMesh> {
  const { MeshoptSimplifier } = await import('meshoptimizer');
  await MeshoptSimplifier.ready;
  const w = weld(m, 1e-9 * Math.max(1, sizeOf(m)));
  const target = Math.max(3, Math.floor((w.indices.length * Math.max(0.01, Math.min(1, ratio))) / 3) * 3);
  const [indices] = MeshoptSimplifier.simplify(Uint32Array.from(w.indices), Float32Array.from(w.positions), 3, target, 1);
  return compact({ positions: w.positions, indices: Array.from(indices) });
}

/** Union, difference or intersection of closed meshes (JSCAD's solid modeller). */
export async function meshBoolean(a: TriMesh, b: TriMesh, kind: 'union' | 'difference' | 'intersection'): Promise<TriMesh> {
  const mod = await import('@jscad/modeling');
  const jscad = (mod as unknown as { default?: typeof import('@jscad/modeling') }).default ?? (mod as unknown as typeof import('@jscad/modeling'));
  const solid = (m: TriMesh) => {
    const polys: number[][][] = [];
    for (let k = 0; k < m.indices.length; k += 3) polys.push([P(m, m.indices[k] as number), P(m, m.indices[k + 1] as number), P(m, m.indices[k + 2] as number)]);
    return jscad.geometries.geom3.fromPoints(polys as unknown as Parameters<typeof jscad.geometries.geom3.fromPoints>[0]);
  };
  const op = kind === 'union' ? jscad.booleans.union : kind === 'difference' ? jscad.booleans.subtract : jscad.booleans.intersect;
  const out = op(solid(a), solid(b));
  const positions: number[] = [];
  const indices: number[] = [];
  for (const poly of jscad.geometries.geom3.toPolygons(out)) {
    const base = positions.length / 3;
    for (const v of poly.vertices) positions.push(v[0] as number, v[1] as number, v[2] as number);
    for (let i = 1; i + 1 < poly.vertices.length; i++) indices.push(base, base + i, base + i + 1);
  }
  return weld({ positions, indices }, 1e-7 * Math.max(1, sizeOf(a), sizeOf(b)));
}
