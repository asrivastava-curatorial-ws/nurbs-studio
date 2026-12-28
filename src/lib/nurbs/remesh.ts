/**
 * Meshes of four-sided faces, and closed shells wrapped round anything.
 *
 * Three ways, each for what it suits:
 *
 *  - a single untrimmed surface is cut along its own u and v lines (`quadsOfSurface`);
 *  - a closed shape is cut by a grid of boxes (`quadRemeshClosed`): where the shape's skin
 *    passes through a box, the box gets one point, put where the planes of the skin that cross
 *    the box's edges meet, so that sharp edges and corners stay sharp; every edge of the grid
 *    the skin crosses then gives one four-sided face between the four boxes round it. This is
 *    "dual contouring". Its faces run along x, y and z, not along the shape's own flow;
 *  - anything at all (open, broken, in pieces, a cloud of points) is wrapped in a closed shell
 *    a set distance outside it (`shrinkWrap`), by the same grid: a box corner is outside when
 *    it is farther from the shape than the distance and can be reached from far away.
 *
 * `allQuads` turns any mesh into four-sided faces by cutting each face from its middle.
 */
import { type NurbsSurface, surfaceDomainU, surfaceDomainV, surfacePoint, type Vec3 } from './core';
import { polyOf, quadrangulated } from './mesh-edit';
import { triRemesh } from './mesh-shape';
import { nearestOnTriangle, nearestTriangle } from './nearest';

export interface Poly {
  vertices: Vec3[];
  faces: number[][];
}
type Tri = readonly [number, number, number] | readonly number[];

/** The most boxes a grid may have each way, and in all: beyond this the faces asked for are too small for the shape. */
const MOST_ACROSS = 400;
const MOST_NODES = 12_000_000;

interface Grid {
  readonly h: number;
  readonly origin: Vec3;
  readonly n: readonly [number, number, number];
  readonly node: (i: number, j: number, k: number) => number;
}

function gridOver(min: Vec3, max: Vec3, h: number, pad: number): Grid {
  // The grid is set a little askew of round numbers, so that the corners of a shape drawn on round numbers do not fall on its lines.
  const origin: Vec3 = [min[0] - pad - h * 0.137, min[1] - pad - h * 0.271, min[2] - pad - h * 0.193];
  const n = [0, 1, 2].map((x) => Math.ceil(((max[x] as number) + pad - (origin[x] as number)) / h) + 2) as [number, number, number];
  if (Math.max(...n) > MOST_ACROSS || n[0] * n[1] * n[2] > MOST_NODES)
    throw new Error(
      `Faces of ${Number(h.toPrecision(3))} across would take a grid of ${n.join(' by ')} boxes round this shape: ask for larger faces (${Number(((Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) + 2 * pad) / 200).toPrecision(2))} or more).`,
    );
  return { h, origin, n, node: (i, j, k) => i + n[0] * (j + n[1] * k) };
}

function boundsOf(vertices: readonly Vec3[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const p of vertices)
    for (let x = 0; x < 3; x++) {
      min[x] = Math.min(min[x] as number, p[x] as number);
      max[x] = Math.max(max[x] as number, p[x] as number);
    }
  return { min, max };
}

/** Which corners of the grid can be reached from its first corner, stepping along edges that `open` lets through. */
function reachable(g: Grid, open: (node: number, axis: number) => boolean): Uint8Array {
  const [nx, ny, nz] = g.n;
  const out = new Uint8Array(nx * ny * nz);
  const step = [1, nx, nx * ny];
  const stack = new Int32Array(nx * ny * nz);
  let top = 0;
  stack[top++] = 0;
  out[0] = 1;
  while (top > 0) {
    const at = stack[--top] as number;
    const i = at % nx;
    const j = Math.floor(at / nx) % ny;
    const k = Math.floor(at / (nx * ny));
    const where = [i, j, k];
    for (let a = 0; a < 3; a++) {
      // Up the axis: the edge belongs to this corner. Down it: to the corner below.
      if ((where[a] as number) + 1 < (g.n[a] as number)) {
        const to = at + (step[a] as number);
        if (!out[to] && open(at, a)) {
          out[to] = 1;
          stack[top++] = to;
        }
      }
      if ((where[a] as number) > 0) {
        const to = at - (step[a] as number);
        if (!out[to] && open(to, a)) {
          out[to] = 1;
          stack[top++] = to;
        }
      }
    }
  }
  return out;
}

/** What the skin gives a box through one of the grid's edges: a point on the skin, and which way the skin faces there (if known). */
interface Crossing {
  readonly point: Vec3;
  readonly normal: Vec3 | null;
}

/**
 * The faces between boxes, from the edges of the grid where the skin is crossed: `crossings` tells
 * for an edge (by its lower corner and its axis) where, or nothing when the edge is not crossed.
 */
function contour(g: Grid, outside: Uint8Array, crossingOf: (node: number, axis: number, lowerOutside: boolean) => Crossing | null, sharp: boolean): { mesh: Poly; pinned: boolean[] } {
  const [nx, ny, nz] = g.n;
  const [cx, cy] = [nx - 1, ny - 1];
  const cell = (i: number, j: number, k: number) => i + cx * (j + cy * k);
  // For each box the skin passes through: what is gathered to place its point.
  const gathered = new Map<number, { ata: number[]; atb: number[]; mass: number[]; count: number; lo: Vec3 }>();
  const quads: { cells: number[]; flip: boolean }[] = [];
  const step = [1, nx, nx * ny];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const at = g.node(i, j, k);
        const where = [i, j, k];
        for (let a = 0; a < 3; a++) {
          if ((where[a] as number) + 1 >= (g.n[a] as number)) continue;
          const to = at + (step[a] as number);
          if (outside[at] === outside[to]) continue;
          const [b, c] = [(a + 1) % 3, (a + 2) % 3];
          // The four boxes round the edge; an edge on the rim of the grid has fewer, and is not the skin's.
          if ((where[b] as number) < 1 || (where[c] as number) < 1 || (where[b] as number) >= (g.n[b] as number) - 1 || (where[c] as number) >= (g.n[c] as number) - 1) continue;
          const hit = crossingOf(at, a, outside[at] === 1);
          if (!hit) continue;
          const round: number[] = [];
          for (const [db, dc] of [
            [-1, -1],
            [0, -1],
            [0, 0],
            [-1, 0],
          ] as const) {
            const w = [0, 0, 0];
            w[a] = where[a] as number;
            w[b] = (where[b] as number) + db;
            w[c] = (where[c] as number) + dc;
            const id = cell(w[0] as number, w[1] as number, w[2] as number);
            round.push(id);
            let got = gathered.get(id);
            if (!got) {
              got = {
                ata: [0, 0, 0, 0, 0, 0],
                atb: [0, 0, 0],
                mass: [0, 0, 0],
                count: 0,
                lo: [g.origin[0] + (w[0] as number) * g.h, g.origin[1] + (w[1] as number) * g.h, g.origin[2] + (w[2] as number) * g.h],
              };
              gathered.set(id, got);
            }
            got.count++;
            for (let x = 0; x < 3; x++) (got.mass[x] as number) += hit.point[x] as number;
            if (hit.normal) {
              const n = hit.normal;
              const d = n[0] * hit.point[0] + n[1] * hit.point[1] + n[2] * hit.point[2];
              (got.ata[0] as number) += n[0] * n[0];
              (got.ata[1] as number) += n[0] * n[1];
              (got.ata[2] as number) += n[0] * n[2];
              (got.ata[3] as number) += n[1] * n[1];
              (got.ata[4] as number) += n[1] * n[2];
              (got.ata[5] as number) += n[2] * n[2];
              for (let x = 0; x < 3; x++) (got.atb[x] as number) += (n[x] as number) * d;
            }
          }
          // Faces look outwards: round the axis one way when the skin faces up it, the other when down.
          quads.push({ cells: round, flip: outside[at] === 1 });
        }
      }
  const vertices: Vec3[] = [];
  const pinned: boolean[] = [];
  const number = new Map<number, number>();
  for (const [id, got] of gathered) {
    const mass: Vec3 = [(got.mass[0] as number) / got.count, (got.mass[1] as number) / got.count, (got.mass[2] as number) / got.count];
    let place = mass;
    let rank = 1;
    if (sharp) {
      const solved = whereThePlanesMeet(got.ata, got.atb, mass);
      rank = solved.rank;
      // A point thrown out of its box (by planes that nearly agree) would tangle the faces: it is kept inside.
      place = [0, 1, 2].map((x) => Math.max((got.lo[x] as number) - g.h * 0.02, Math.min((got.lo[x] as number) + g.h * 1.02, solved.point[x] as number))) as Vec3;
    }
    number.set(id, vertices.length);
    vertices.push(place);
    pinned.push(rank >= 2);
  }
  const faces = quads.map((q) => {
    const f = q.cells.map((id) => number.get(id) as number);
    return q.flip ? f.reverse() : f;
  });
  return { mesh: { vertices, faces }, pinned };
}

/**
 * The point nearest to all the planes gathered for a box, held towards the middle of where the
 * skin crosses the box's edges along any way the planes do not settle (a flat skin settles one
 * way, an edge two, a corner three).
 */
function whereThePlanesMeet(ata: readonly number[], atb: readonly number[], mass: Vec3): { point: Vec3; rank: number } {
  const [a00, a01, a02, a11, a12, a22] = ata as [number, number, number, number, number, number];
  // The values and ways of the symmetric matrix, by turning pairs of rows until it is diagonal.
  const m = [
    [a00, a01, a02],
    [a01, a11, a12],
    [a02, a12, a22],
  ];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const M = (r: number, c: number) => (m[r] as number[])[c] as number;
  for (let sweep = 0; sweep < 12; sweep++) {
    if (Math.abs(M(0, 1)) + Math.abs(M(0, 2)) + Math.abs(M(1, 2)) < 1e-14) break;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      if (Math.abs(M(p, q)) < 1e-300) continue;
      const theta = (M(q, q) - M(p, p)) / (2 * M(p, q));
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let r = 0; r < 3; r++) {
        const [rp, rq] = [M(r, p), M(r, q)];
        (m[r] as number[])[p] = c * rp - s * rq;
        (m[r] as number[])[q] = s * rp + c * rq;
      }
      for (let r = 0; r < 3; r++) {
        const [pr, qr] = [M(p, r), M(q, r)];
        (m[p] as number[])[r] = c * pr - s * qr;
        (m[q] as number[])[r] = s * pr + c * qr;
      }
      for (let r = 0; r < 3; r++) {
        const [vp, vq] = [(v[r] as number[])[p] as number, (v[r] as number[])[q] as number];
        (v[r] as number[])[p] = c * vp - s * vq;
        (v[r] as number[])[q] = s * vp + c * vq;
      }
    }
  }
  const values = [M(0, 0), M(1, 1), M(2, 2)];
  const most = Math.max(...values, 1e-300);
  // What is left to explain once the middle point is taken as the answer.
  const rest: Vec3 = [
    (atb[0] as number) - (a00 * mass[0] + a01 * mass[1] + a02 * mass[2]),
    (atb[1] as number) - (a01 * mass[0] + a11 * mass[1] + a12 * mass[2]),
    (atb[2] as number) - (a02 * mass[0] + a12 * mass[1] + a22 * mass[2]),
  ];
  const point: Vec3 = [mass[0], mass[1], mass[2]];
  let rank = 0;
  for (let e = 0; e < 3; e++) {
    // A way the planes hardly settle is left to the middle point: 0.1 of the firmest is the usual line.
    if ((values[e] as number) < 0.1 * most) continue;
    rank++;
    const way: Vec3 = [(v[0] as number[])[e] as number, (v[1] as number[])[e] as number, (v[2] as number[])[e] as number];
    const along = (way[0] * rest[0] + way[1] * rest[1] + way[2] * rest[2]) / (values[e] as number);
    for (let x = 0; x < 3; x++) (point[x] as number) += (way[x] as number) * along;
  }
  return { point, rank: Math.max(1, rank) };
}

/** A closed shape as four-sided faces about `h` across, with its sharp edges kept. */
export function quadRemeshClosed(vertices: readonly Vec3[], triangles: readonly Tri[], h: number): Poly {
  if (!(h > 0)) throw new Error('The size of the faces must be more than nothing.');
  const { min, max } = boundsOf(vertices);
  const g = gridOver(min, max, h, h * 1.5);
  const [nx, ny] = g.n;
  // Where each triangle passes through an edge of the grid: for each of the three ways the edges run, the lines of
  // the grid that pierce the triangle are found by looking along that way.
  const hits = new Map<number, { t: number; normal: Vec3 }[]>();
  for (const tri of triangles) {
    const [p0, p1, p2] = [vertices[tri[0] as number] as Vec3, vertices[tri[1] as number] as Vec3, vertices[tri[2] as number] as Vec3];
    const e1: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2: Vec3 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const raw: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const size = Math.hypot(raw[0], raw[1], raw[2]);
    if (size < 1e-300) continue;
    const normal: Vec3 = [raw[0] / size, raw[1] / size, raw[2] / size];
    for (let a = 0; a < 3; a++) {
      const [b, c] = [(a + 1) % 3, (a + 2) % 3];
      // Seen along the axis the triangle is a flat triangle; one seen edge-on is pierced by no line.
      const area = ((p1[b] as number) - (p0[b] as number)) * ((p2[c] as number) - (p0[c] as number)) - ((p2[b] as number) - (p0[b] as number)) * ((p1[c] as number) - (p0[c] as number));
      if (Math.abs(area) < 1e-300) continue;
      const lo = (x: number) => Math.max(0, Math.ceil((Math.min(p0[x] as number, p1[x] as number, p2[x] as number) - (g.origin[x] as number)) / h));
      const hi = (x: number) => Math.min((g.n[x] as number) - 1, Math.floor((Math.max(p0[x] as number, p1[x] as number, p2[x] as number) - (g.origin[x] as number)) / h));
      for (let jb = lo(b); jb <= hi(b); jb++)
        for (let jc = lo(c); jc <= hi(c); jc++) {
          const qb = (g.origin[b] as number) + jb * h;
          const qc = (g.origin[c] as number) + jc * h;
          const w1 = ((qb - (p0[b] as number)) * ((p2[c] as number) - (p0[c] as number)) - ((p2[b] as number) - (p0[b] as number)) * (qc - (p0[c] as number))) / area;
          const w2 = (((p1[b] as number) - (p0[b] as number)) * (qc - (p0[c] as number)) - (qb - (p0[b] as number)) * ((p1[c] as number) - (p0[c] as number))) / area;
          if (w1 < -1e-12 || w2 < -1e-12 || w1 + w2 > 1 + 1e-12) continue;
          const along = (p0[a] as number) + w1 * ((p1[a] as number) - (p0[a] as number)) + w2 * ((p2[a] as number) - (p0[a] as number));
          const f = (along - (g.origin[a] as number)) / h;
          const ia = Math.floor(f);
          if (ia < 0 || ia >= (g.n[a] as number) - 1) continue;
          const w = [0, 0, 0];
          w[a] = ia;
          w[b] = jb;
          w[c] = jc;
          const key = g.node(w[0] as number, w[1] as number, w[2] as number) * 3 + a;
          const list = hits.get(key);
          if (list) list.push({ t: f - ia, normal });
          else hits.set(key, [{ t: f - ia, normal }]);
        }
    }
  }
  const outside = reachable(g, (node, axis) => !hits.has(node * 3 + axis));
  let inside = 0;
  for (let i = 0; i < outside.length; i++) if (!outside[i]) inside++;
  if (!inside) throw new Error('The shape does not close a space off (or is thinner than the faces asked for): ShrinkWrap makes a closed mesh of anything, and smaller faces find thinner shapes.');
  const result = contour(
    g,
    outside,
    (node, axis, lowerOutside) => {
      const list = hits.get(node * 3 + axis);
      if (!list?.length) return null;
      // Of several crossings on one edge, the one met first coming from outside.
      let hit = list[0] as { t: number; normal: Vec3 };
      for (const other of list) if (lowerOutside ? other.t < hit.t : other.t > hit.t) hit = other;
      const i = node % nx;
      const j = Math.floor(node / nx) % ny;
      const k = Math.floor(node / (nx * ny));
      const point: Vec3 = [g.origin[0] + i * h, g.origin[1] + j * h, g.origin[2] + k * h];
      (point[axis] as number) += hit.t * h;
      return { point, normal: hit.normal };
    },
    true,
  );
  return relaxed(tidied(result.mesh, result.pinned), vertices, triangles, 2);
}

/**
 * A closed shell `offset` outside everything given (triangles, and points by themselves), in faces
 * about `h` across. With no offset the shell is drawn tight onto the shape; gaps and holes narrower
 * than a face are closed over.
 */
export function shrinkWrap(vertices: readonly Vec3[], triangles: readonly Tri[], points: readonly Vec3[], h: number, offset: number): Poly {
  if (!(h > 0)) throw new Error('The size of the faces must be more than nothing.');
  if (!triangles.length && !points.length) throw new Error('There is nothing to wrap.');
  const all = [...triangles.flatMap((t) => [vertices[t[0] as number] as Vec3, vertices[t[1] as number] as Vec3, vertices[t[2] as number] as Vec3]), ...points];
  const { min, max } = boundsOf(all);
  const across = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 2 * offset);
  if (h > across) throw new Error(`Faces of ${Number(h.toPrecision(3))} across are larger than the whole shape, which is ${Number(across.toPrecision(3))} across: ask for smaller ones.`);
  // The shell stands at least a little more than half a face off, or the grid could be slipped through.
  const wall = Math.max(offset, h * 0.6);
  const reach = wall + h * 1.01;
  const g = gridOver(min, max, h, reach + h);
  const [nx, ny, nz] = g.n;
  const far = new Float32Array(nx * ny * nz).fill(Number.POSITIVE_INFINITY);
  const near = (lo: Vec3, hi: Vec3, distance: (p: Vec3) => number) => {
    const from = [0, 1, 2].map((x) => Math.max(0, Math.floor(((lo[x] as number) - reach - (g.origin[x] as number)) / h))) as [number, number, number];
    const to = [0, 1, 2].map((x) => Math.min((g.n[x] as number) - 1, Math.ceil(((hi[x] as number) + reach - (g.origin[x] as number)) / h))) as [number, number, number];
    for (let k = from[2]; k <= to[2]; k++)
      for (let j = from[1]; j <= to[1]; j++)
        for (let i = from[0]; i <= to[0]; i++) {
          const at = g.node(i, j, k);
          const d = distance([g.origin[0] + i * h, g.origin[1] + j * h, g.origin[2] + k * h]);
          if (d < (far[at] as number)) far[at] = d;
        }
  };
  for (const tri of triangles) {
    const [a, b, c] = [vertices[tri[0] as number] as Vec3, vertices[tri[1] as number] as Vec3, vertices[tri[2] as number] as Vec3];
    near(
      [Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.min(a[2], b[2], c[2])],
      [Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1]), Math.max(a[2], b[2], c[2])],
      (p) => nearestOnTriangle(p, a, b, c).distance,
    );
  }
  for (const q of points) near(q, q, (p) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  const step = [1, nx, nx * ny];
  const outside = reachable(g, (node, axis) => (far[node] as number) > wall && (far[node + (step[axis] as number)] as number) > wall);
  const result = contour(
    g,
    outside,
    (node, axis) => {
      const [d0, d1] = [far[node] as number, far[node + (step[axis] as number)] as number];
      // Where along the edge the distance is the wall's: between the corner beyond it and the corner within it.
      const t = Number.isFinite(d0) && Number.isFinite(d1) && d0 !== d1 ? Math.max(0, Math.min(1, (wall - d0) / (d1 - d0))) : 0.5;
      const i = node % nx;
      const j = Math.floor(node / nx) % ny;
      const k = Math.floor(node / (nx * ny));
      const point: Vec3 = [g.origin[0] + i * h, g.origin[1] + j * h, g.origin[2] + k * h];
      (point[axis] as number) += t * h;
      return { point, normal: null };
    },
    false,
  );
  const mesh = tidied(result.mesh, result.pinned).mesh;
  if (!mesh.faces.length) throw new Error('Nothing was wrapped: the faces asked for are larger than the whole shape.');
  // The shell's points are drawn to the true distance from the shape: onto it, with no offset.
  const target = Math.max(offset, 0);
  const find = triangles.length ? nearestTriangle({ positions: vertices.flat(), indices: triangles.flat() }) : null;
  // Points by themselves are sorted into boxes as wide as the shell stands off at most, so that the nearest is in a box next door.
  const box = reach + h;
  const boxOf = (p: Vec3, dx = 0, dy = 0, dz = 0) => `${Math.floor(p[0] / box) + dx} ${Math.floor(p[1] / box) + dy} ${Math.floor(p[2] / box) + dz}`;
  const sorted = new Map<string, Vec3[]>();
  for (const q of points) {
    const list = sorted.get(boxOf(q));
    if (list) list.push(q);
    else sorted.set(boxOf(q), [q]);
  }
  const settle = () => {
    mesh.vertices = mesh.vertices.map((p) => {
      const onSkin = find ? find(p) : null;
      let q: Vec3 | null = onSkin && onSkin.triangle >= 0 ? onSkin.point : null;
      let d = q ? (onSkin as { distance: number }).distance : Number.POSITIVE_INFINITY;
      if (points.length)
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dz = -1; dz <= 1; dz++)
              for (const lone of sorted.get(boxOf(p, dx, dy, dz)) ?? []) {
                const dl = Math.hypot(p[0] - lone[0], p[1] - lone[1], p[2] - lone[2]);
                if (dl < d) {
                  d = dl;
                  q = lone;
                }
              }
      if (!q) return p;
      if (target === 0) return [q[0], q[1], q[2]] as Vec3;
      if (d < 1e-12) return p;
      return [q[0] + ((p[0] - q[0]) / d) * target, q[1] + ((p[1] - q[1]) / d) * target, q[2] + ((p[2] - q[2]) / d) * target] as Vec3;
    });
  };
  // With faces to draw onto, or a distance to stand off at, the points are settled, evened out along the shell, and settled again.
  // Bare points with no distance are left as the grid put them: drawn onto the points the shell would be no shell.
  if (find || target > 0) {
    settle();
    mesh.vertices = smoothed(
      mesh,
      mesh.vertices.map(() => false),
      0.5,
    );
    settle();
  }
  return mesh;
}

/** A mesh with points nothing uses taken away, and faces that have collapsed left out. */
function tidied(mesh: Poly, pinned: readonly boolean[]): { mesh: Poly; pinned: boolean[] } {
  const faces = mesh.faces.filter((f) => new Set(f).size === f.length);
  const number = new Map<number, number>();
  const vertices: Vec3[] = [];
  const kept: boolean[] = [];
  for (const f of faces)
    for (const v of f)
      if (!number.has(v)) {
        number.set(v, vertices.length);
        vertices.push(mesh.vertices[v] as Vec3);
        kept.push(Boolean(pinned[v]));
      }
  return { mesh: { vertices, faces: faces.map((f) => f.map((v) => number.get(v) as number)) }, pinned: kept };
}

/** Each point moved part of the way to the middle of the points it shares an edge with; pinned ones stay. */
function smoothed(mesh: Poly, pinned: readonly boolean[], share: number): Vec3[] {
  const sum = mesh.vertices.map(() => [0, 0, 0, 0]);
  for (const f of mesh.faces)
    for (let i = 0; i < f.length; i++) {
      const [a, b] = [f[i] as number, f[(i + 1) % f.length] as number];
      // Each edge is met from both its faces on a closed mesh: every neighbour counts twice, which leaves the middle where it is.
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const) {
        const s = sum[from] as number[];
        const p = mesh.vertices[to] as Vec3;
        (s[0] as number) += p[0];
        (s[1] as number) += p[1];
        (s[2] as number) += p[2];
        (s[3] as number) += 1;
      }
    }
  return mesh.vertices.map((p, v) => {
    const s = sum[v] as number[];
    if (pinned[v] || !(s[3] as number)) return p;
    const n = s[3] as number;
    return [p[0] + ((s[0] as number) / n - p[0]) * share, p[1] + ((s[1] as number) / n - p[1]) * share, p[2] + ((s[2] as number) / n - p[2]) * share] as Vec3;
  });
}

/** Points on smooth parts of the skin evened out and put back on the shape; those on its edges and corners left alone. */
function relaxed(input: { mesh: Poly; pinned: boolean[] }, vertices: readonly Vec3[], triangles: readonly Tri[], rounds: number): Poly {
  const { mesh, pinned } = input;
  if (!mesh.faces.length) return mesh;
  const find = nearestTriangle({ positions: vertices.flat(), indices: triangles.flat() });
  for (let round = 0; round < rounds; round++) {
    const moved = smoothed(mesh, pinned, 0.5);
    mesh.vertices = moved.map((p, v) => (pinned[v] ? p : find(p).point));
  }
  return mesh;
}

/** A surface cut along its own u and v lines into four-sided faces about `h` across. Where a side closes to a point the faces there are three-sided. */
export function quadsOfSurface(s: NurbsSurface, h: number): Poly {
  if (!(h > 0)) throw new Error('The size of the faces must be more than nothing.');
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const at = (a: number, b: number) => surfacePoint(s, u0 + (u1 - u0) * a, v0 + (v1 - v0) * b);
  // How long the surface is each way: the longest of three lines along it.
  const lengthAlong = (line: (t: number) => Vec3) => {
    let total = 0;
    let last = line(0);
    for (let i = 1; i <= 64; i++) {
      const p = line(i / 64);
      total += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
      last = p;
    }
    return total;
  };
  const lu = Math.max(...[0, 0.5, 1].map((b) => lengthAlong((t) => at(t, b))));
  const lv = Math.max(...[0, 0.5, 1].map((a) => lengthAlong((t) => at(a, t))));
  const nu = Math.max(1, Math.min(2000, Math.round(lu / h)));
  const nv = Math.max(1, Math.min(2000, Math.round(lv / h)));
  if (nu * nv > 4_000_000) throw new Error('That would be more than four million faces: ask for larger ones.');
  const grid: Vec3[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) grid.push(at(i / nu, j / nv));
  // Points that lie in one place are one point: a surface closed round on itself joins up, and a side closed to a point is one point.
  const span = Math.max(lu, lv, 1e-12);
  const places = new Map<string, number>();
  const number: number[] = [];
  const vertices: Vec3[] = [];
  const key = (p: Vec3) => `${Math.round(p[0] / (span * 1e-7))},${Math.round(p[1] / (span * 1e-7))},${Math.round(p[2] / (span * 1e-7))}`;
  for (const p of grid) {
    const k = key(p);
    let n = places.get(k);
    if (n === undefined) {
      n = vertices.length;
      places.set(k, n);
      vertices.push(p);
    }
    number.push(n);
  }
  const id = (i: number, j: number) => number[i * (nv + 1) + j] as number;
  const faces: number[][] = [];
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const f = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)].filter((v, k, list) => v !== list[(k + list.length - 1) % list.length]);
      if (new Set(f).size >= 3) faces.push([...new Set(f)]);
    }
  return { vertices, faces };
}

/** Any mesh as four-sided faces: each face is cut from its middle to the middles of its sides. Its shape is unchanged. */
export function allQuads(mesh: Poly): Poly {
  const vertices = mesh.vertices.map((p) => [p[0], p[1], p[2]] as Vec3);
  const middles = new Map<string, number>();
  const middle = (a: number, b: number): number => {
    const key = a < b ? `${a} ${b}` : `${b} ${a}`;
    let n = middles.get(key);
    if (n === undefined) {
      const [p, q] = [mesh.vertices[a] as Vec3, mesh.vertices[b] as Vec3];
      n = vertices.length;
      vertices.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]);
      middles.set(key, n);
    }
    return n;
  };
  const faces: number[][] = [];
  for (const f of mesh.faces) {
    if (f.length < 3) continue;
    const c: Vec3 = [0, 0, 0];
    for (const v of f) for (let x = 0; x < 3; x++) (c[x] as number) += ((mesh.vertices[v] as Vec3)[x] as number) / f.length;
    const centre = vertices.length;
    vertices.push(c);
    for (let i = 0; i < f.length; i++) {
      const [before, here, after] = [f[(i + f.length - 1) % f.length] as number, f[i] as number, f[(i + 1) % f.length] as number];
      faces.push([here, middle(here, after), centre, middle(before, here)]);
    }
  }
  return { vertices, faces };
}

/**
 * An open shape as four-sided faces about as large as asked: made again of even triangles,
 * these paired where they lie flat together, and every face then cut from its middle.
 */
export function quadsOfOpen(vertices: readonly Vec3[], triangles: readonly Tri[], h: number): Poly {
  const even = triRemesh({ positions: vertices.flatMap((p) => [...p]), indices: triangles.flatMap((t) => [t[0] as number, t[1] as number, t[2] as number]) }, 2 * h, 8);
  return allQuads(quadrangulated(polyOf(even), Math.PI / 6).mesh);
}

/** How many edges of a mesh belong to one face only (its open rim), and to more than two (where it is not a proper skin). */
export function rimOf(mesh: Poly): { open: number; crowded: number } {
  const count = new Map<string, number>();
  for (const f of mesh.faces)
    for (let i = 0; i < f.length; i++) {
      const [a, b] = [f[i] as number, f[(i + 1) % f.length] as number];
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  let [open, crowded] = [0, 0];
  for (const n of count.values()) {
    if (n === 1) open++;
    else if (n > 2) crowded++;
  }
  return { open, crowded };
}

/** The volume a closed mesh holds (faces looking outwards count as positive). */
export function volumeOf(mesh: Poly): number {
  let six = 0;
  for (const f of mesh.faces)
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [mesh.vertices[f[0] as number] as Vec3, mesh.vertices[f[i] as number] as Vec3, mesh.vertices[f[i + 1] as number] as Vec3];
      six += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
  return six / 6;
}
