/**
 * How near two meshes come to each other: the least distance between them and where on each,
 * found through trees of boxes, so that large meshes are measured quickly.  Meshes that cut
 * through one another are at no distance.  Lines can be measured too, as triangles without width.
 */
import { add, cross, dist, dot, scale, sub, type Vec3 } from './core';
import type { TriMesh } from './mesh';

export interface Gap {
  readonly distance: number;
  /** The places on the first and the second mesh that are this near. */
  readonly a: Vec3;
  readonly b: Vec3;
  readonly faceA: number;
  readonly faceB: number;
}

interface Box {
  readonly lo: Vec3;
  readonly hi: Vec3;
  readonly left?: Box;
  readonly right?: Box;
  readonly faces?: readonly number[];
}

type Tri = readonly [Vec3, Vec3, Vec3];
const triOf = (m: TriMesh, f: number): Tri => {
  const at = (k: number): Vec3 => {
    const i = 3 * (m.indices[3 * f + k] as number);
    return [m.positions[i] as number, m.positions[i + 1] as number, m.positions[i + 2] as number];
  };
  return [at(0), at(1), at(2)];
};

const trees = new WeakMap<TriMesh, Box>();
/** The tree of boxes of a mesh, made once. */
function treeOf(m: TriMesh): Box {
  const known = trees.get(m);
  if (known) return known;
  const count = m.indices.length / 3;
  const tris = Array.from({ length: count }, (_, f) => triOf(m, f));
  const middle = tris.map((t) => scale(add(add(t[0], t[1]), t[2]), 1 / 3));
  const build = (faces: number[]): Box => {
    const lo: [number, number, number] = [Infinity, Infinity, Infinity];
    const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const f of faces)
      for (const p of tris[f] as Tri)
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k] as number, p[k] as number);
          hi[k] = Math.max(hi[k] as number, p[k] as number);
        }
    if (faces.length <= 4) return { lo, hi, faces };
    const size = sub(hi, lo);
    const axis = size[0] >= size[1] && size[0] >= size[2] ? 0 : size[1] >= size[2] ? 1 : 2;
    faces.sort((p, q) => ((middle[p] as Vec3)[axis] as number) - ((middle[q] as Vec3)[axis] as number));
    const half = faces.length >> 1;
    return { lo, hi, left: build(faces.slice(0, half)), right: build(faces.slice(half)) };
  };
  const tree = build(Array.from({ length: count }, (_, f) => f));
  trees.set(m, tree);
  return tree;
}

/** No two things in these boxes are nearer than this. */
const apart = (a: Box, b: Box): number => {
  let s = 0;
  for (let k = 0; k < 3; k++) {
    const d = Math.max((a.lo[k] as number) - (b.hi[k] as number), (b.lo[k] as number) - (a.hi[k] as number), 0);
    s += d * d;
  }
  return Math.sqrt(s);
};

/** The point of a triangle nearest a point. */
export function onTriangle(p: Vec3, [a, b, c]: Tri): Vec3 {
  const [ab, ac, ap] = [sub(b, a), sub(c, a), sub(p, a)];
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)];
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b);
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)];
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return d1 === d3 ? a : add(a, scale(ab, d1 / (d1 - d3)));
  const cp = sub(p, c);
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)];
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return d2 === d6 ? a : add(a, scale(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  const [e, f] = [d4 - d3, d5 - d6];
  if (va <= 0 && e >= 0 && f >= 0) return e + f === 0 ? b : add(b, scale(sub(c, b), e / (e + f)));
  const all = va + vb + vc;
  if (Math.abs(all) < 1e-300) return a;
  return add(a, add(scale(ab, vb / all), scale(ac, vc / all)));
}

/** The nearest points of two straight pieces. */
export function betweenSegments(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): [Vec3, Vec3] {
  const [d1, d2, r] = [sub(q1, p1), sub(q2, p2), sub(p1, p2)];
  const [a, e, f] = [dot(d1, d1), dot(d2, d2), dot(d2, r)];
  const hold = (t: number) => Math.max(0, Math.min(1, t));
  if (a < 1e-300 && e < 1e-300) return [p1, p2];
  if (a < 1e-300) return [p1, add(p2, scale(d2, hold(f / e)))];
  const c = dot(d1, r);
  if (e < 1e-300) return [add(p1, scale(d1, hold(-c / a))), p2];
  const b = dot(d1, d2);
  const den = a * e - b * b;
  let s = den > 1e-14 * a * e ? hold((b * f - c * e) / den) : 0;
  let t = (b * s + f) / e;
  if (t < 0) {
    t = 0;
    s = hold(-c / a);
  } else if (t > 1) {
    t = 1;
    s = hold((b - c) / a);
  }
  return [add(p1, scale(d1, s)), add(p2, scale(d2, t))];
}

/** Where a straight piece goes through a triangle. */
export function throughTriangle(p: Vec3, q: Vec3, [a, b, c]: Tri): Vec3 | null {
  const n = cross(sub(b, a), sub(c, a));
  const size = dot(n, n);
  if (size < 1e-300) return null;
  const [h0, h1] = [dot(sub(p, a), n), dot(sub(q, a), n)];
  if (h0 * h1 > 0 || h0 === h1) return null;
  const x = add(p, scale(sub(q, p), h0 / (h0 - h1)));
  const least = -1e-12 * size;
  return dot(cross(sub(b, a), sub(x, a)), n) >= least && dot(cross(sub(c, b), sub(x, b)), n) >= least && dot(cross(sub(a, c), sub(x, c)), n) >= least ? x : null;
}

function betweenTriangles(s: Tri, t: Tri): { a: Vec3; b: Vec3; distance: number } {
  let best = { a: s[0], b: t[0], distance: Infinity };
  const say = (a: Vec3, b: Vec3) => {
    const d = dist(a, b);
    if (d < best.distance) best = { a, b, distance: d };
  };
  for (let i = 0; i < 3; i++) {
    const [p, q] = [s[i] as Vec3, s[(i + 1) % 3] as Vec3];
    const x = throughTriangle(p, q, t);
    if (x) return { a: x, b: x, distance: 0 };
    const y = throughTriangle(t[i] as Vec3, t[(i + 1) % 3] as Vec3, s);
    if (y) return { a: y, b: y, distance: 0 };
    say(p, onTriangle(p, t));
    say(onTriangle(t[i] as Vec3, s), t[i] as Vec3);
    for (let j = 0; j < 3; j++) say(...betweenSegments(p, q, t[j] as Vec3, t[(j + 1) % 3] as Vec3));
  }
  return best;
}

/** The least distance between two meshes and where; null when they come no nearer than `within`. */
export function meshGap(a: TriMesh, b: TriMesh, within = Infinity): Gap | null {
  if (!a.indices.length || !b.indices.length) return null;
  let best: Gap | null = null;
  let least = within === Infinity ? Infinity : within + 1e-12 * (1 + Math.abs(within));
  const look = (x: Box, y: Box) => {
    if (best?.distance === 0 || apart(x, y) >= least) return;
    if (x.faces && y.faces) {
      for (const f of x.faces)
        for (const g of y.faces) {
          const d = betweenTriangles(triOf(a, f), triOf(b, g));
          if (d.distance < least) {
            least = d.distance;
            best = { ...d, faceA: f, faceB: g };
          }
        }
      return;
    }
    // The larger of the two is opened, the nearer half first.
    const wide = (k: Box) => dist(k.lo, k.hi);
    const openX = !x.faces && (Boolean(y.faces) || wide(x) >= wide(y));
    const [l, r] = openX ? [x.left as Box, x.right as Box] : [y.left as Box, y.right as Box];
    const gap = (k: Box) => (openX ? apart(k, y) : apart(x, k));
    for (const k of gap(l) <= gap(r) ? [l, r] : [r, l]) {
      if (openX) look(k, y);
      else look(x, k);
    }
  };
  look(treeOf(a), treeOf(b));
  return best;
}

/** Points joined in order, as triangles without width, so that lines can be measured against meshes. */
export function threadOf(points: readonly Vec3[]): TriMesh {
  const indices: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) indices.push(i, i + 1, i + 1);
  return { positions: points.flatMap((p) => [...p]), indices: points.length === 1 ? [0, 0, 0] : indices };
}
