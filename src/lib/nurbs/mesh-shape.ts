/**
 * Meshes worked over as wholes: made again of nearly equal-sided triangles, made finer where
 * their edges are too long, cut in two by a plane, and the outline of the shadow they throw.
 */
import { add, cross, dist, dot, length, lerp, scale, sub, unit, type Vec3 } from './core';
import type { TriMesh } from './mesh';
import { nearestTriangle } from './nearest';

type Tri = [number, number, number];
const key = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

const toArrays = (m: TriMesh): { v: Vec3[]; t: Tri[] } => ({
  v: Array.from({ length: m.positions.length / 3 }, (_, i) => [m.positions[i * 3] as number, m.positions[i * 3 + 1] as number, m.positions[i * 3 + 2] as number]),
  t: Array.from({ length: m.indices.length / 3 }, (_, f) => [m.indices[f * 3] as number, m.indices[f * 3 + 1] as number, m.indices[f * 3 + 2] as number]),
});
/** A mesh without the points that no triangle uses. */
function toMesh(v: readonly Vec3[], t: readonly Tri[]): TriMesh {
  const at = new Map<number, number>();
  const positions: number[] = [];
  const indices: number[] = [];
  for (const f of t)
    for (const i of f) {
      let k = at.get(i);
      if (k === undefined) {
        k = at.size;
        at.set(i, k);
        positions.push(...(v[i] as Vec3));
      }
      indices.push(k);
    }
  return { positions, indices };
}

/** Every marked edge cut in the middle, its triangles cut to match, so that nothing comes apart. */
function cutEdges(v: Vec3[], t: readonly Tri[], marked: (a: number, b: number) => boolean, made?: (a: number, b: number, middle: number) => void): Tri[] {
  const middles = new Map<string, number>();
  const middle = (a: number, b: number): number | null => {
    const k = key(a, b);
    const had = middles.get(k);
    if (had !== undefined) return had;
    if (!marked(a, b)) return null;
    v.push(lerp(v[a] as Vec3, v[b] as Vec3, 0.5));
    middles.set(k, v.length - 1);
    made?.(a, b, v.length - 1);
    return v.length - 1;
  };
  const out: Tri[] = [];
  for (const [a, b, c] of t) {
    const m = [middle(a, b), middle(b, c), middle(c, a)];
    const n = m.filter((x) => x !== null).length;
    if (!n) {
      out.push([a, b, c]);
      continue;
    }
    if (n === 3) {
      const [x, y, z] = m as [number, number, number];
      out.push([a, x, z], [x, b, y], [z, y, c], [x, y, z]);
      continue;
    }
    // Turned so that the first edge is cut, and with two cut edges the last is the one that is not.
    let [p, q, r] = [a, b, c];
    let [x, y, z] = m as [number | null, number | null, number | null];
    while (x === null || (n === 2 && z !== null)) {
      [p, q, r] = [q, r, p];
      [x, y, z] = [y, z, x];
    }
    if (n === 1) out.push([p, x, r], [x, q, r]);
    else {
      const [xm, ym] = [x, y as number];
      out.push([xm, q, ym]);
      // The four-sided rest is cut by its shorter diagonal.
      if (dist(v[p] as Vec3, v[ym] as Vec3) < dist(v[xm] as Vec3, v[r] as Vec3)) out.push([p, xm, ym], [p, ym, r]);
      else out.push([p, xm, r], [xm, ym, r]);
    }
  }
  return out;
}

/** A mesh cut finer until none of its edges is longer than `most`. */
export function finerThan(m: TriMesh, most: number, limit = 1_000_000): TriMesh {
  if (!(most > 0)) return m;
  const { v, t } = toArrays(m);
  let tris: Tri[] = t;
  for (let k = 0; k < 40; k++) {
    const long = (a: number, b: number) => dist(v[a] as Vec3, v[b] as Vec3) > most * (1 + 1e-9);
    if (!tris.some(([a, b, c]) => long(a, b) || long(b, c) || long(c, a))) break;
    tris = cutEdges(v, tris, long);
    if (tris.length > limit) throw new Error(`Edges no longer than ${most} would take more than ${limit} triangles here: allow longer ones.`);
  }
  return toMesh(v, tris);
}

interface Rims {
  /** Edges that must stay: open ones, and those where the surface turns sharply. */
  readonly sharp: Set<string>;
  /** 0 free, 1 on a sharp edge that runs on, 2 fixed (a corner, or the end of a sharp edge). */
  readonly kind: number[];
}

/**
 * A mesh made again of nearly equal-sided triangles with edges about as long as asked: long
 * edges are cut, short ones closed up, diagonals turned where that evens out how many edges
 * meet at a corner, and the corners eased apart along the surface.  Open edges, and edges
 * where the surface turns by more than `sharp` (radians), stay where they are.
 */
export function triRemesh(source: TriMesh, target: number, iterations = 10, sharp = Math.PI / 6): TriMesh {
  if (!(target > 0)) throw new Error('The length of the edges must be more than nought.');
  const first = toArrays(source);
  let area = 0;
  for (const [a, b, c] of first.t) area += length(cross(sub(first.v[b] as Vec3, first.v[a] as Vec3), sub(first.v[c] as Vec3, first.v[a] as Vec3))) / 2;
  if (area / (0.43 * target * target) > 400_000) throw new Error('Edges that short would take more than 400,000 triangles here: ask for longer ones.');
  const nearest = nearestTriangle(source);
  const v = first.v;
  let t = first.t;
  const normalOf = ([a, b, c]: Tri): Vec3 => {
    const n = cross(sub(v[b] as Vec3, v[a] as Vec3), sub(v[c] as Vec3, v[a] as Vec3));
    const l = length(n);
    return l < 1e-30 ? [0, 0, 0] : scale(n, 1 / l);
  };
  const facesOfEdges = (): Map<string, number[]> => {
    const map = new Map<string, number[]>();
    t.forEach(([a, b, c], f) => {
      for (const k of [key(a, b), key(b, c), key(c, a)]) {
        const had = map.get(k);
        if (had) had.push(f);
        else map.set(k, [f]);
      }
    });
    return map;
  };
  // The edges to be kept are found on the mesh as it comes, and followed from then on.
  const kept = new Set<string>();
  for (const [k, faces] of facesOfEdges()) {
    if (faces.length !== 2) kept.add(k);
    else if (dot(normalOf(t[faces[0] as number] as Tri), normalOf(t[faces[1] as number] as Tri)) < Math.cos(sharp)) kept.add(k);
  }
  const rims = (): Rims => {
    const ends: number[][] = v.map(() => []);
    for (const k of kept) {
      const [a, b] = k.split('-').map(Number) as [number, number];
      ends[a]?.push(b);
      ends[b]?.push(a);
    }
    return {
      sharp: kept,
      kind: ends.map((list, i) => {
        if (!list.length) return 0;
        if (list.length !== 2) return 2;
        const [p, q] = [unit(sub(v[list[0] as number] as Vec3, v[i] as Vec3)), unit(sub(v[list[1] as number] as Vec3, v[i] as Vec3))];
        // A sharp edge that turns a corner is held there.
        return dot(p, q) > -Math.cos(sharp) ? 2 : 1;
      }),
    };
  };

  for (let round = 0; round < iterations; round++) {
    // 1. Long edges cut in the middle.
    const long = (a: number, b: number) => dist(v[a] as Vec3, v[b] as Vec3) > (4 / 3) * target;
    t = cutEdges(v, t, long, (a, b, m) => {
      if (kept.delete(key(a, b))) {
        kept.add(key(a, m));
        kept.add(key(m, b));
      }
    });

    // 2. Short edges closed up, where that folds nothing over and leaves no edge too long.
    {
      const { kind } = rims();
      const around: Set<number>[] = v.map(() => new Set());
      const facesAt: number[][] = v.map(() => []);
      t.forEach(([a, b, c], f) => {
        for (const [p, q] of [
          [a, b],
          [b, c],
          [c, a],
        ] as [number, number][]) {
          around[p]?.add(q);
          around[q]?.add(p);
        }
        for (const i of [a, b, c]) facesAt[i]?.push(f);
      });
      const touched = new Set<number>();
      const into = new Map<number, number>();
      for (const [k, faces] of facesOfEdges()) {
        const [a, b] = k.split('-').map(Number) as [number, number];
        if (dist(v[a] as Vec3, v[b] as Vec3) >= (4 / 5) * target || touched.has(a) || touched.has(b)) continue;
        const [ka, kb] = [kind[a] as number, kind[b] as number];
        const onRim = kept.has(k);
        if (ka === 2 && kb === 2) continue;
        // Two places of sharp edges may only be drawn together along such an edge.
        if (ka > 0 && kb > 0 && !onRim) continue;
        const shared = [...(around[a] as Set<number>)].filter((x) => (around[b] as Set<number>).has(x));
        if (shared.length !== faces.length) continue;
        const [stay, go] = ka >= kb ? [a, b] : [b, a];
        const place = ka === kb && ka < 2 ? lerp(v[a] as Vec3, v[b] as Vec3, 0.5) : (v[stay] as Vec3);
        const ring = new Set([...(around[a] as Set<number>), ...(around[b] as Set<number>)]);
        ring.delete(a);
        ring.delete(b);
        if ([...ring].some((x) => dist(v[x] as Vec3, place) > (4 / 3) * target || touched.has(x))) continue;
        const folds = [...new Set([...(facesAt[a] as number[]), ...(facesAt[b] as number[])])].some((f) => {
          if (faces.includes(f)) return false;
          const tri = t[f] as Tri;
          const was = normalOf(tri);
          const [p, q, r] = tri.map((i) => (i === a || i === b ? place : (v[i] as Vec3))) as [Vec3, Vec3, Vec3];
          const now = cross(sub(q, p), sub(r, p));
          return length(now) < 1e-14 * target * target || dot(unit(now), was) < 0.5;
        });
        if (folds) continue;
        v[stay] = place;
        into.set(go, stay);
        for (const x of [a, b, ...ring]) touched.add(x);
        if (onRim) kept.delete(k);
        for (const e of [...kept]) {
          const [p, q] = e.split('-').map(Number) as [number, number];
          if (p === go || q === go) {
            kept.delete(e);
            const other = p === go ? q : p;
            if (other !== stay) kept.add(key(stay, other));
          }
        }
      }
      if (into.size) t = t.map((f) => f.map((i) => into.get(i) ?? i) as Tri).filter(([a, b, c]) => a !== b && b !== c && c !== a);
    }

    // 3. Diagonals turned where that brings the number of edges at each corner nearer to six (four on an open edge).
    {
      const { kind } = rims();
      const valence = v.map(() => 0);
      const edges = facesOfEdges();
      for (const k of edges.keys()) for (const i of k.split('-').map(Number)) valence[i] = (valence[i] as number) + 1;
      const busy = new Set<number>();
      for (const [k, faces] of [...edges]) {
        if (faces.length !== 2 || kept.has(k) || faces.some((f) => busy.has(f))) continue;
        const [a, b] = k.split('-').map(Number) as [number, number];
        const [f, g] = faces as [number, number];
        const c = (t[f] as Tri).find((i) => i !== a && i !== b) as number;
        const d = (t[g] as Tri).find((i) => i !== a && i !== b) as number;
        if (c === d || edges.has(key(c, d))) continue;
        const want = (i: number) => (kind[i] ? 4 : 6);
        const off = (i: number, by: number) => Math.abs((valence[i] as number) + by - want(i));
        if (off(a, -1) + off(b, -1) + off(c, 1) + off(d, 1) >= off(a, 0) + off(b, 0) + off(c, 0) + off(d, 0)) continue;
        // The first triangle runs from a to b or from b to a: the new ones keep its way round.
        const tri = t[f] as Tri;
        const forward = tri[(tri.indexOf(a) + 1) % 3] === b;
        const [p, q]: [Tri, Tri] = forward
          ? [
              [a, d, c],
              [d, b, c],
            ]
          : [
              [a, c, d],
              [c, b, d],
            ];
        const n = add(normalOf(tri), normalOf(t[g] as Tri));
        if (length(n) < 1e-9 || dot(normalOf(p), unit(n)) < 0.7 || dot(normalOf(q), unit(n)) < 0.7) continue;
        t[f] = p;
        t[g] = q;
        busy.add(f);
        busy.add(g);
        edges.set(key(c, d), [f, g]);
        valence[a] = (valence[a] as number) - 1;
        valence[b] = (valence[b] as number) - 1;
        valence[c] = (valence[c] as number) + 1;
        valence[d] = (valence[d] as number) + 1;
      }
    }

    // 4. Corners eased to the middle of their neighbours, along the surface, and put back onto it.
    {
      const { kind } = rims();
      const sum: Vec3[] = v.map(() => [0, 0, 0]);
      const count = v.map(() => 0);
      const normal: Vec3[] = v.map(() => [0, 0, 0]);
      const rimSum: Vec3[] = v.map(() => [0, 0, 0]);
      for (const tri of t) {
        const n = cross(sub(v[tri[1]] as Vec3, v[tri[0]] as Vec3), sub(v[tri[2]] as Vec3, v[tri[0]] as Vec3));
        tri.forEach((i, k) => {
          normal[i] = add(normal[i] as Vec3, n);
          for (const j of [tri[(k + 1) % 3] as number, tri[(k + 2) % 3] as number]) {
            sum[i] = add(sum[i] as Vec3, v[j] as Vec3);
            count[i] = (count[i] as number) + 1;
          }
        });
      }
      for (const k of kept) {
        const [a, b] = k.split('-').map(Number) as [number, number];
        rimSum[a] = add(rimSum[a] as Vec3, v[b] as Vec3);
        rimSum[b] = add(rimSum[b] as Vec3, v[a] as Vec3);
      }
      const moved = v.map((p, i) => {
        if (!count[i] || kind[i] === 2) return p;
        if (kind[i] === 1) {
          // Along a sharp edge: towards the middle of its two neighbours, only as far as the edge is straight there.
          const m = scale(rimSum[i] as Vec3, 0.5);
          const along = sub(m, p);
          return length(along) < 1e-12 ? p : add(p, scale(along, 0.5));
        }
        const m = scale(sum[i] as Vec3, 1 / (count[i] as number));
        const n = length(normal[i] as Vec3) < 1e-30 ? ([0, 0, 0] as Vec3) : unit(normal[i] as Vec3);
        const flat = add(m, scale(n, dot(n, sub(p, m))));
        return nearest(flat).point;
      });
      // On a curved sharp edge the easing would cut corners: those points go back to the nearest place of the surface too.
      moved.forEach((p, i) => {
        v[i] = kind[i] === 1 ? nearest(p).point : p;
      });
    }
  }
  return toMesh(v, t);
}

/** The mesh of n-cornered faces that has a corner in the middle of every triangle: one face round every corner that is not on an open edge. */
export function dualOf(m: TriMesh): { vertices: Vec3[]; faces: number[][] } {
  const { v, t } = toArrays(m);
  const vertices = t.map(([a, b, c]) => scale(add(add(v[a] as Vec3, v[b] as Vec3), v[c] as Vec3), 1 / 3));
  // Round each corner: from the edge a triangle comes in by to the one it leaves by.
  const steps: Map<number, { to: number; face: number }>[] = v.map(() => new Map());
  t.forEach((tri, f) => {
    tri.forEach((i, k) => {
      steps[i]?.set(tri[(k + 1) % 3] as number, { to: tri[(k + 2) % 3] as number, face: f });
    });
  });
  const faces: number[][] = [];
  for (const round of steps) {
    const start = round.keys().next().value;
    if (start === undefined) continue;
    const ring: number[] = [];
    let at: number = start;
    for (;;) {
      const s = round.get(at);
      if (!s) break;
      ring.push(s.face);
      at = s.to;
      if (at === start || ring.length > round.size) break;
    }
    if (at === start && ring.length === round.size && ring.length > 2) faces.push(ring);
  }
  return { vertices, faces };
}

/** What a ray meets of a mesh: how far off the first triangle it meets is, or null.  The triangles are sorted into boxes first, so that many rays are asked quickly. */
export function raysAt(m: TriMesh): (from: Vec3, way: Vec3) => number | null {
  const { v, t } = toArrays(m);
  interface Box {
    readonly min: Vec3;
    readonly max: Vec3;
    readonly tris?: readonly number[];
    readonly parts?: readonly [Box, Box];
  }
  const build = (which: number[]): Box => {
    const min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    const max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const f of which)
      for (const i of t[f] as Tri)
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k] as number, (v[i] as Vec3)[k] as number);
          max[k] = Math.max(max[k] as number, (v[i] as Vec3)[k] as number);
        }
    if (which.length <= 6) return { min, max, tris: which };
    const wide = [0, 1, 2].sort((a, b) => (max[b] as number) - (min[b] as number) - ((max[a] as number) - (min[a] as number)))[0] as number;
    const middle = (f: number) => (t[f] as Tri).reduce((s, i) => s + ((v[i] as Vec3)[wide] as number), 0);
    const order = [...which].sort((a, b) => middle(a) - middle(b));
    return { min, max, parts: [build(order.slice(0, order.length >> 1)), build(order.slice(order.length >> 1))] };
  };
  const root = t.length ? build(t.map((_, f) => f)) : null;
  return (from, way) => {
    if (!root) return null;
    const d = unit(way);
    let best = Number.POSITIVE_INFINITY;
    const stack: Box[] = [root];
    while (stack.length) {
      const b = stack.pop() as Box;
      let [near, far] = [0, best];
      for (let k = 0; k < 3 && near <= far; k++) {
        const [o, s] = [from[k] as number, d[k] as number];
        if (Math.abs(s) < 1e-15) {
          if (o < (b.min[k] as number) || o > (b.max[k] as number)) near = Number.POSITIVE_INFINITY;
          continue;
        }
        const [t0, t1] = [((b.min[k] as number) - o) / s, ((b.max[k] as number) - o) / s];
        near = Math.max(near, Math.min(t0, t1));
        far = Math.min(far, Math.max(t0, t1));
      }
      if (near > far) continue;
      if (b.parts) {
        stack.push(...b.parts);
        continue;
      }
      for (const f of b.tris ?? []) {
        const [i, j, k] = t[f] as Tri;
        const [a, e1, e2] = [v[i] as Vec3, sub(v[j] as Vec3, v[i] as Vec3), sub(v[k] as Vec3, v[i] as Vec3)];
        const h = cross(d, e2);
        const det = dot(e1, h);
        if (Math.abs(det) < 1e-14) continue;
        const s = sub(from, a);
        const u = dot(s, h) / det;
        if (u < -1e-12 || u > 1 + 1e-12) continue;
        const q = cross(s, e1);
        const w = dot(d, q) / det;
        if (w < -1e-12 || u + w > 1 + 1e-12) continue;
        const at = dot(e2, q) / det;
        if (at > 1e-9 && at < best) best = at;
      }
    }
    return Number.isFinite(best) ? best : null;
  };
}

/** A mesh cut by a plane into what lies above it (the way the normal points) and what lies below. */
export function splitByPlane(m: TriMesh, o: Vec3, normal: Vec3): [TriMesh, TriMesh] {
  const { v, t } = toArrays(m);
  const n = unit(normal);
  const size = Math.max(1, ...v.map((p) => Math.abs(dot(sub(p, o), n))));
  const h = v.map((p) => {
    const d = dot(sub(p, o), n);
    return Math.abs(d) < 1e-12 * size ? 0 : d;
  });
  const cuts = new Map<string, number>();
  const cut = (a: number, b: number): number => {
    const k = key(a, b);
    let i = cuts.get(k);
    if (i === undefined) {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      v.push(lerp(v[lo] as Vec3, v[hi] as Vec3, (h[lo] as number) / ((h[lo] as number) - (h[hi] as number))));
      h.push(0);
      i = v.length - 1;
      cuts.set(k, i);
    }
    return i;
  };
  const [up, down]: [Tri[], Tri[]] = [[], []];
  for (const tri of t) {
    const s = tri.map((i) => Math.sign(h[i] as number));
    if (s.every((x) => x >= 0)) {
      up.push(tri);
      continue;
    }
    if (s.every((x) => x <= 0)) {
      down.push(tri);
      continue;
    }
    for (const [side, list] of [
      [1, up],
      [-1, down],
    ] as [number, Tri[]][]) {
      const ring: number[] = [];
      tri.forEach((a, k) => {
        const b = tri[(k + 1) % 3] as number;
        if ((s[k] as number) * side >= 0) ring.push(a);
        if ((s[k] as number) * (s[(k + 1) % 3] as number) < 0) ring.push(cut(a, b));
      });
      for (let k = 1; k + 1 < ring.length; k++) list.push([ring[0] as number, ring[k] as number, ring[k + 1] as number]);
    }
  }
  return [toMesh(v, up), toMesh(v, down)];
}

/** The outline of the shadow a mesh throws on a plane, the light falling along a direction: closed polylines, holes among them. */
export function shadowOutline(m: TriMesh, light: Vec3, pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }): Vec3[][] {
  const fall = dot(light, pl.z);
  if (Math.abs(fall) < 1e-9 * length(light)) throw new Error('The light runs level with the plane: no shadow falls on it.');
  const { v, t } = toArrays(m);
  type P2 = readonly [number, number];
  const flat: P2[] = v.map((p) => {
    const q = sub(p, scale(light, dot(sub(p, pl.o), pl.z) / fall));
    return [dot(sub(q, pl.o), pl.x), dot(sub(q, pl.o), pl.y)];
  });
  const size = Math.max(1e-9, ...flat.map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1]))));
  const eps = size * 1e-7;
  const turn = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const shapes = t.map(([a, b, c]) => [flat[a], flat[b], flat[c]] as [P2, P2, P2]).filter((s) => Math.abs(turn(...s)) > eps * eps);
  // The outline runs only along edges where the mesh turns away from the light, or ends.
  const sides = new Map<string, number[]>();
  for (const tri of t) {
    const s = Math.sign(turn(flat[tri[0]] as P2, flat[tri[1]] as P2, flat[tri[2]] as P2));
    tri.forEach((a, k) => {
      const e = key(a, tri[(k + 1) % 3] as number);
      sides.set(e, [...(sides.get(e) ?? []), s]);
    });
  }
  const segments: [P2, P2][] = [];
  for (const [e, s] of sides) {
    if (s.length === 2 && s[0] === s[1] && s[0] !== 0) continue;
    const [a, b] = e.split('-').map((i) => flat[Number(i)] as P2) as [P2, P2];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > eps) segments.push([a, b]);
  }
  // Each is cut wherever another crosses or touches it.
  const pieces = new Map<string, [P2, P2]>();
  const name = (p: P2) => `${Math.round(p[0] / (eps * 8))},${Math.round(p[1] / (eps * 8))}`;
  for (const [a, b] of segments) {
    const d: P2 = [b[0] - a[0], b[1] - a[1]];
    const l2 = d[0] * d[0] + d[1] * d[1];
    const at = [0, 1];
    for (const [p, q] of segments) {
      if (p === a && q === b) continue;
      if (
        Math.min(p[0], q[0]) > Math.max(a[0], b[0]) + eps ||
        Math.max(p[0], q[0]) < Math.min(a[0], b[0]) - eps ||
        Math.min(p[1], q[1]) > Math.max(a[1], b[1]) + eps ||
        Math.max(p[1], q[1]) < Math.min(a[1], b[1]) - eps
      )
        continue;
      for (const r of [p, q]) {
        const along = ((r[0] - a[0]) * d[0] + (r[1] - a[1]) * d[1]) / l2;
        if (along > 0 && along < 1 && Math.abs(turn(a, b, r)) <= eps * Math.sqrt(l2)) at.push(along);
      }
      const e: P2 = [q[0] - p[0], q[1] - p[1]];
      const det = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(det) < 1e-14 * l2) continue;
      const w: P2 = [p[0] - a[0], p[1] - a[1]];
      const s = (w[0] * e[1] - w[1] * e[0]) / det;
      const u = (w[0] * d[1] - w[1] * d[0]) / det;
      if (s > 0 && s < 1 && u >= -1e-9 && u <= 1 + 1e-9) at.push(s);
    }
    at.sort((x, y) => x - y);
    for (let i = 0; i + 1 < at.length; i++) {
      const [s0, s1] = [at[i] as number, at[i + 1] as number];
      if ((s1 - s0) * Math.sqrt(l2) < eps * 4) continue;
      const [p, q]: [P2, P2] = [
        [a[0] + d[0] * s0, a[1] + d[1] * s0],
        [a[0] + d[0] * s1, a[1] + d[1] * s1],
      ];
      const [np, nq] = [name(p), name(q)];
      const k = np < nq ? `${np}|${nq}` : `${nq}|${np}`;
      if (!pieces.has(k)) pieces.set(k, [p, q]);
    }
  }
  const shaded = (p: P2) =>
    shapes.some(([a, b, c]) => {
      const [x, y, z] = [turn(a, b, p), turn(b, c, p), turn(c, a, p)];
      return (x >= 0 && y >= 0 && z >= 0) || (x <= 0 && y <= 0 && z <= 0);
    });
  // A piece belongs to the outline when there is shadow on one side of it only.
  const rim: [P2, P2][] = [];
  for (const [p, q] of pieces.values()) {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const off: P2 = [(-(q[1] - p[1]) / l) * eps * 4, ((q[0] - p[0]) / l) * eps * 4];
    const mid: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const [left, right] = [shaded([mid[0] + off[0], mid[1] + off[1]]), shaded([mid[0] - off[0], mid[1] - off[1]])];
    if (left !== right) rim.push(left ? [p, q] : [q, p]);
  }
  // Put end to end: with the shadow always on the left, each piece leads on to the next.
  const from = new Map<string, number[]>();
  rim.forEach(([p], i) => {
    // Ends may round to neighbouring squares, so each start is entered under all of them.
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        const k = `${Math.round(p[0] / (eps * 8)) + dx},${Math.round(p[1] / (eps * 8)) + dy}`;
        from.set(k, [...(from.get(k) ?? []), i]);
      }
  });
  const used = new Set<number>();
  const loops: Vec3[][] = [];
  const lift = (p: P2): Vec3 => add(pl.o, add(scale(pl.x, p[0]), scale(pl.y, p[1])));
  rim.forEach((_, i) => {
    if (used.has(i)) return;
    const ring: P2[] = [];
    let at = i;
    for (;;) {
      used.add(at);
      const [p, q] = rim[at] as [P2, P2];
      ring.push(p);
      const way = Math.atan2(q[1] - p[1], q[0] - p[0]);
      // Where several pieces start, the one that turns most to the right keeps shapes that touch at a point apart.
      const next = (from.get(name(q)) ?? [])
        .filter((k) => !used.has(k))
        .map((k) => {
          const [r, s] = rim[k] as [P2, P2];
          let a = Math.atan2(s[1] - r[1], s[0] - r[0]) - way;
          while (a > Math.PI) a -= 2 * Math.PI;
          while (a <= -Math.PI) a += 2 * Math.PI;
          return { k, a };
        })
        .sort((x, y) => x.a - y.a)[0];
      if (!next) break;
      at = next.k;
    }
    // Points in the middle of a straight run are left out.
    const slim = ring.filter((p, k) => {
      const [a, b] = [ring[(k + ring.length - 1) % ring.length] as P2, ring[(k + 1) % ring.length] as P2];
      return Math.abs(turn(a, p, b)) > eps * Math.hypot(b[0] - a[0], b[1] - a[1]) * 2;
    });
    if (slim.length > 2) loops.push([...slim, slim[0] as P2].map(lift));
  });
  return loops;
}
