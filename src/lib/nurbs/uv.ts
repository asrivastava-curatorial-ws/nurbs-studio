/**
 * Where a texture falls on an object: from a mapping (thrown flat, from the six sides of a box,
 * wrapped round as on a cylinder or a ball) to a place on the picture for each corner of each
 * triangle.
 *
 * Box, cylinder and ball mappings give each triangle corners of its own, since a corner shared
 * by two triangles may need two different places on the picture (at the picture's seam, or at
 * the edge between two sides of the box).
 */
import { cross, dot, sub, unit, type Vec3 } from './core';
import type { Mapping } from './model';
import type { Plane } from './more';
import { nearestTriangle } from './nearest';

export interface MappedMesh {
  readonly positions: number[];
  readonly indices: number[];
  /** u, v after u, v: one pair for each vertex of `positions`. */
  readonly uv: number[];
  /** For each vertex here, the vertex of the mesh that was mapped it came from. */
  readonly from: number[];
}

type Box = { readonly min: Vec3; readonly max: Vec3 };
const WORLD: Plane = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** The frame a mapping is set in, and the size of one tile along its axes; fitted to the object when the mapping does not say. */
export function mappingFrame(mapping: Mapping, box: Box): { plane: Plane; size: Vec3 } {
  const extent: Vec3 = [Math.max(1e-9, box.max[0] - box.min[0]), Math.max(1e-9, box.max[1] - box.min[1]), Math.max(1e-9, box.max[2] - box.min[2])];
  const round = mapping.kind === 'cylindrical' || mapping.kind === 'spherical';
  const middle: Vec3 = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
  // Thrown flat or from a box it starts at the low corner; wrapped round, at the middle (a cylinder at the middle of its foot).
  const origin: Vec3 = round ? (mapping.kind === 'cylindrical' ? [middle[0], middle[1], box.min[2]] : middle) : [...box.min];
  // A box of equal sides keeps the picture square on every side.
  const cube = Math.max(...extent);
  const fitted: Vec3 = mapping.kind === 'box' ? [cube, cube, cube] : extent;
  return { plane: mapping.plane ?? { ...WORLD, o: origin }, size: mapping.size ?? fitted };
}

/** Tiles, offset and turn, applied after the mapping itself. */
export function tuned(mapping: Pick<Mapping, 'repeat' | 'offset' | 'turn'>, u: number, v: number): [number, number] {
  const [ru, rv] = mapping.repeat ?? [1, 1];
  const [ou, ov] = mapping.offset ?? [0, 0];
  let [a, b] = [u, v];
  if (mapping.turn) {
    const t = (mapping.turn * Math.PI) / 180;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    [a, b] = [0.5 + (a - 0.5) * c - (b - 0.5) * s, 0.5 + (a - 0.5) * s + (b - 0.5) * c];
  }
  return [a * ru + ou, b * rv + ov];
}

/** Lays a mapping on a mesh of triangles. */
export function mapMesh(mesh: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }, mapping: Mapping, box: Box, own?: ArrayLike<number>): MappedMesh {
  const count = mesh.positions.length / 3;
  const at = (i: number): Vec3 => [mesh.positions[3 * i] as number, mesh.positions[3 * i + 1] as number, mesh.positions[3 * i + 2] as number];
  // The object's own places (from Unwrap, the UV editor, or a surface's own u and v) are only tuned.
  const thrown = mapping.kind === 'custom' && mapping.source !== undefined && mapping.source.indices.length >= 3;
  if (!thrown && (mapping.kind === 'uv' || mapping.kind === 'surface' || mapping.kind === 'custom') && own && own.length === count * 2) {
    const uv: number[] = [];
    for (let i = 0; i < count; i++) uv.push(...tuned(mapping, own[2 * i] as number, own[2 * i + 1] as number));
    return { positions: Array.from(mesh.positions), indices: Array.from(mesh.indices), uv, from: Array.from({ length: count }, (_, i) => i) };
  }
  if (mapping.kind === 'custom' && mapping.source && mapping.source.indices.length >= 3) {
    // Every corner takes the place of the nearest point of the shape the mapping is thrown from.
    const nearest = nearestWith(mapping.source);
    const positions: number[] = [];
    const indices: number[] = [];
    const uv: number[] = [];
    const from: number[] = [];
    const known = new Map<number, Found>();
    const placeOf = (i: number): Found => {
      let place = known.get(i);
      if (!place) {
        place = nearest(at(i));
        known.set(i, place);
      }
      return place;
    };
    for (let f = 0; f + 2 < mesh.indices.length; f += 3) {
      const corners = [mesh.indices[f] as number, mesh.indices[f + 1] as number, mesh.indices[f + 2] as number];
      const found = corners.map(placeOf);
      const places = found.map((h) => [h.uv[0], h.uv[1]] as [number, number]);
      // A triangle that lies across a seam of the shape's own lay-out (a label's ends meeting round a tin) has corners
      // at both ends of the picture, far more apart than its size on the shape accounts for: those near 0 are carried past 1.
      const pts = corners.map(at);
      const longest = Math.max(dist3(pts[0] as Vec3, pts[1] as Vec3), dist3(pts[1] as Vec3, pts[2] as Vec3), dist3(pts[2] as Vec3, pts[0] as Vec3));
      for (const x of [0, 1] as const) {
        const values = places.map((p) => p[x]);
        const spread = Math.max(...values) - Math.min(...values);
        const due = longest * Math.max(...found.map((h) => h.density[x])) * 1.5;
        if (spread > 0.5 && due < spread * 0.5) for (const p of places) if (p[x] < 0.5) p[x] += 1;
      }
      corners.forEach((i, k) => {
        indices.push(positions.length / 3);
        positions.push(...at(i));
        uv.push(...tuned(mapping, (places[k] as [number, number])[0], (places[k] as [number, number])[1]));
        from.push(i);
      });
    }
    return { positions, indices, uv, from };
  }
  const { plane, size } = mappingFrame(mapping, box);
  const local = (p: Vec3): Vec3 => {
    const d = sub(p, plane.o);
    return [dot(d, plane.x), dot(d, plane.y), dot(d, plane.z)];
  };
  if (mapping.kind === 'planar') {
    const uv: number[] = [];
    for (let i = 0; i < count; i++) {
      const q = local(at(i));
      uv.push(...tuned(mapping, q[0] / size[0], q[1] / size[1]));
    }
    return { positions: Array.from(mesh.positions), indices: Array.from(mesh.indices), uv, from: Array.from({ length: count }, (_, i) => i) };
  }
  // The rest give every triangle its own corners.
  const positions: number[] = [];
  const indices: number[] = [];
  const uv: number[] = [];
  const from: number[] = [];
  const kind = mapping.kind === 'cylindrical' || mapping.kind === 'spherical' ? mapping.kind : 'box';
  for (let f = 0; f + 2 < mesh.indices.length; f += 3) {
    const corners = [mesh.indices[f] as number, mesh.indices[f + 1] as number, mesh.indices[f + 2] as number];
    const pts = corners.map((i) => local(at(i))) as [Vec3, Vec3, Vec3];
    let places: [number, number][];
    if (kind === 'box') {
      // The side of the box the triangle faces most squarely.
      const n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
      const side = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
      places = pts.map((q) => (side === 0 ? [q[1] / size[1], q[2] / size[2]] : side === 1 ? [q[0] / size[0], q[2] / size[2]] : [q[0] / size[0], q[1] / size[1]]) as [number, number]);
    } else if (kind === 'cylindrical' && Math.abs(unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])))[2]) > Math.SQRT1_2) {
      // The ends of a cylinder: a flat round picture on each, as on the lid of a tin, not the rim of the label smeared to a point.
      places = pts.map((q) => [0.5 + q[0] / size[0], 0.5 + q[1] / size[1]] as [number, number]);
    } else {
      places = pts.map((q) => {
        const u = Math.atan2(q[1], q[0]) / (2 * Math.PI) + 0.5;
        if (kind === 'cylindrical') return [u, q[2] / size[2]] as [number, number];
        const r = Math.hypot(q[0], q[1], q[2]) || 1;
        return [u, 0.5 + Math.asin(Math.max(-1, Math.min(1, q[2] / r))) / Math.PI] as [number, number];
      });
      // A triangle across the seam has corners at both ends of the picture: those near 0 are carried past 1.
      const us = places.map((p) => p[0]);
      if (Math.max(...us) - Math.min(...us) > 0.5) places = places.map(([u, v]) => [u < 0.5 ? u + 1 : u, v] as [number, number]);
    }
    corners.forEach((i, k) => {
      indices.push(positions.length / 3);
      positions.push(...at(i));
      uv.push(...tuned(mapping, (places[k] as [number, number])[0], (places[k] as [number, number])[1]));
      from.push(i);
    });
  }
  return { positions, indices, uv, from };
}

/** The lines that show a mapping in the views: its rectangle, box, cylinder or ball. */
export function mappingLines(mapping: Mapping, box: Box): Vec3[][] {
  const { plane, size } = mappingFrame(mapping, box);
  const at = (a: number, b: number, c: number): Vec3 => [
    plane.o[0] + plane.x[0] * a + plane.y[0] * b + plane.z[0] * c,
    plane.o[1] + plane.x[1] * a + plane.y[1] * b + plane.z[1] * c,
    plane.o[2] + plane.x[2] * a + plane.y[2] * b + plane.z[2] * c,
  ];
  const [sx, sy, sz] = size;
  if (mapping.kind === 'planar')
    return [
      [at(0, 0, 0), at(sx, 0, 0), at(sx, sy, 0), at(0, sy, 0), at(0, 0, 0)],
      [at(0, 0, 0), at(sx * 0.2, 0, 0)],
      [at(0, 0, 0), at(0, sy * 0.3, 0)],
    ];
  if (mapping.kind === 'cylindrical' || mapping.kind === 'spherical') {
    const r = Math.max(sx, sy) / 2;
    const ring = (z: number, k = 1): Vec3[] => Array.from({ length: 49 }, (_, i) => at(r * k * Math.cos((i * Math.PI) / 24), r * k * Math.sin((i * Math.PI) / 24), z));
    if (mapping.kind === 'cylindrical') return [ring(0), ring(sz), [at(-r, 0, 0), at(-r, 0, sz)], [at(r, 0, 0), at(r, 0, sz)]];
    const R = Math.max(sx, sy, sz) / 2;
    const meridian = Array.from({ length: 49 }, (_, i) => at(-R * Math.cos((i * Math.PI) / 24), 0, R * Math.sin((i * Math.PI) / 24)));
    return [Array.from({ length: 49 }, (_, i) => at(R * Math.cos((i * Math.PI) / 24), R * Math.sin((i * Math.PI) / 24), 0)), meridian];
  }
  const lines: Vec3[][] = [];
  for (const z of [0, sz]) lines.push([at(0, 0, z), at(sx, 0, z), at(sx, sy, z), at(0, sy, z), at(0, 0, z)]);
  for (const [a, b] of [
    [0, 0],
    [sx, 0],
    [sx, sy],
    [0, sy],
  ] as const)
    lines.push([at(a, b, 0), at(a, b, sz)]);
  return lines;
}

/* ---------------------------------------------- the lay-out, piece by piece -- */

/** A lay-out: a place on the picture for every vertex, and the triangles between them. */
export interface Layout {
  readonly uv: readonly number[];
  readonly indices: ArrayLike<number>;
}
type Pair = [number, number];
const at = (uv: readonly number[], v: number): Pair => [uv[2 * v] as number, uv[2 * v + 1] as number];

/** The pieces of a lay-out (triangles joined through shared vertices), each as the vertices it uses. */
export function islandsOf(indices: ArrayLike<number>): number[][] {
  const count = Math.floor(indices.length / 3);
  const parent = new Map<number, number>();
  const find = (v: number): number => {
    let root = v;
    while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root) as number;
    let walk = v;
    while (walk !== root) {
      const next = parent.get(walk) as number;
      parent.set(walk, root);
      walk = next;
    }
    return root;
  };
  for (let i = 0; i < count * 3; i++) if (!parent.has(indices[i] as number)) parent.set(indices[i] as number, indices[i] as number);
  for (let t = 0; t < count; t++) {
    const a = find(indices[3 * t] as number);
    for (let k = 1; k < 3; k++) {
      const b = find(indices[3 * t + k] as number);
      if (a !== b) parent.set(b, a);
    }
  }
  const groups = new Map<number, number[]>();
  for (const v of parent.keys()) {
    const root = find(v);
    const list = groups.get(root);
    if (list) list.push(v);
    else groups.set(root, [v]);
  }
  return [...groups.values()].map((g) => g.sort((p, q) => p - q)).sort((p, q) => (p[0] as number) - (q[0] as number));
}

/** Which piece a place on the picture falls in (the one drawn last wins, as the eye sees it), or -1 for none. */
export function islandAt(layout: Layout, islands: readonly (readonly number[])[], place: readonly [number, number]): number {
  const owner = new Map<number, number>();
  islands.forEach((list, i) => {
    for (const v of list) owner.set(v, i);
  });
  let found = -1;
  for (let t = 0; t + 2 < layout.indices.length; t += 3) {
    const [a, b, c] = [at(layout.uv, layout.indices[t] as number), at(layout.uv, layout.indices[t + 1] as number), at(layout.uv, layout.indices[t + 2] as number)];
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(d) < 1e-18) continue;
    const w1 = ((place[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (place[1] - a[1])) / d;
    const w2 = ((b[0] - a[0]) * (place[1] - a[1]) - (place[0] - a[0]) * (b[1] - a[1])) / d;
    if (w1 >= -1e-9 && w2 >= -1e-9 && w1 + w2 <= 1 + 1e-9) found = owner.get(layout.indices[t] as number) ?? found;
  }
  return found;
}

/** The smallest upright rectangle round some vertices of a lay-out. */
export function islandBox(uv: readonly number[], vertices: readonly number[]): { min: Pair; max: Pair; centre: Pair } {
  const min: Pair = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const max: Pair = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const v of vertices) {
    const [x, y] = at(uv, v);
    min[0] = Math.min(min[0], x);
    min[1] = Math.min(min[1], y);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], y);
  }
  return { min, max, centre: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2] };
}

/** A lay-out with some of its vertices put elsewhere. */
function withPlaces(uv: readonly number[], vertices: readonly number[], place: (p: Pair) => Pair): number[] {
  const out = [...uv];
  for (const v of vertices) {
    const [x, y] = place(at(uv, v));
    out[2 * v] = x;
    out[2 * v + 1] = y;
  }
  return out;
}
export const moveIsland = (uv: readonly number[], vertices: readonly number[], by: readonly [number, number]): number[] => withPlaces(uv, vertices, ([x, y]) => [x + by[0], y + by[1]]);
/** Turned about the middle of its box, anticlockwise for positive degrees. */
export function turnIsland(uv: readonly number[], vertices: readonly number[], degrees: number): number[] {
  const { centre } = islandBox(uv, vertices);
  // Quarter turns are done exactly, so that four of them bring a piece back to where it was.
  const quarter = (((Math.round(degrees / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  const exact = Math.abs(degrees / 90 - Math.round(degrees / 90)) < 1e-12;
  const [co, si] = exact
    ? ([
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ][quarter] as Pair)
    : [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return withPlaces(uv, vertices, ([x, y]) => [centre[0] + (x - centre[0]) * co - (y - centre[1]) * si, centre[1] + (x - centre[0]) * si + (y - centre[1]) * co]);
}
/** Made larger or smaller about the middle of its box. */
export function scaleIsland(uv: readonly number[], vertices: readonly number[], factor: number): number[] {
  const { centre } = islandBox(uv, vertices);
  return withPlaces(uv, vertices, ([x, y]) => [centre[0] + (x - centre[0]) * factor, centre[1] + (y - centre[1]) * factor]);
}
/** Mirrored left to right about the middle of its box. */
export function flipIsland(uv: readonly number[], vertices: readonly number[]): number[] {
  const { centre } = islandBox(uv, vertices);
  return withPlaces(uv, vertices, ([x, y]) => [2 * centre[0] - x, y]);
}

/** The edges of a lay-out, each once, as pairs of places. */
export function layoutEdges(layout: Layout): [Pair, Pair][] {
  const seen = new Set<string>();
  const out: [Pair, Pair][] = [];
  for (let t = 0; t + 2 < layout.indices.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = layout.indices[t + k] as number;
      const b = layout.indices[t + ((k + 1) % 3)] as number;
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([at(layout.uv, a), at(layout.uv, b)]);
    }
  return out;
}

/**
 * The lay-out as a drawing to paint a texture over: the picture's square with every edge on it,
 * v upwards as on the object, so many pixels each way.
 */
export function layoutSvg(layout: Layout, pixels = 1024): string {
  const n = (v: number) => Number((v * pixels).toFixed(2));
  const lines = layoutEdges(layout)
    .map(([a, b]) => `M${n(a[0])} ${n(1 - a[1])}L${n(b[0])} ${n(1 - b[1])}`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${pixels} ${pixels}"><rect width="${pixels}" height="${pixels}" fill="#ffffff"/><path d="${lines}" fill="none" stroke="#1f2328" stroke-width="1"/></svg>`;
}

/* ------------------------------------------------------ the nearest point -- */

/** A finder of the place on the picture of the point of a lay-out's shape nearest to any point. */
export function nearestOn(source: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number>; readonly uv: ArrayLike<number> }): (p: Vec3) => [number, number] {
  const find = nearestWith(source);
  return (p) => find(p).uv;
}
const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** What was found nearest: its place on the picture, and how fast places change along the shape there (across and up, per unit of length). */
interface Found {
  readonly uv: [number, number];
  readonly density: readonly [number, number];
}
function nearestWith(source: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number>; readonly uv: ArrayLike<number> }): (p: Vec3) => Found {
  const find = nearestTriangle(source);
  const P = (v: number): Vec3 => [source.positions[3 * v] as number, source.positions[3 * v + 1] as number, source.positions[3 * v + 2] as number];
  const U = (v: number, x: number) => source.uv[2 * v + x] as number;
  return (p) => {
    const best = find(p);
    if (best.triangle < 0) return { uv: [0, 0], density: [0, 0] };
    const [a, b, c] = [source.indices[3 * best.triangle] as number, source.indices[3 * best.triangle + 1] as number, source.indices[3 * best.triangle + 2] as number];
    const density = ([0, 1] as const).map((x) =>
      Math.max(
        ...(
          [
            [a, b],
            [b, c],
            [c, a],
          ] as const
        ).map(([p0, p1]) => Math.abs(U(p0, x) - U(p1, x)) / (dist3(P(p0), P(p1)) || Number.POSITIVE_INFINITY)),
      ),
    ) as [number, number];
    const w = best.weights;
    return { uv: [U(a, 0) * w[0] + U(b, 0) * w[1] + U(c, 0) * w[2], U(a, 1) * w[0] + U(b, 1) * w[1] + U(c, 1) * w[2]], density };
  };
}
