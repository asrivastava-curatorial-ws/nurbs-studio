/**
 * The nearest point of a mesh of triangles to any point, found quickly: the triangles are
 * sorted into a grid of boxes once, so that each question looks only at the triangles near it.
 * Texture mapping from another shape, remeshing and shrink-wrapping all ask it many times.
 */
import type { Vec3 } from './core';

export interface Nearest {
  /** Which triangle (-1 for a mesh with none), how much of each of its corners the nearest point is, the point, and how far away it lies. */
  readonly triangle: number;
  readonly weights: [number, number, number];
  readonly point: Vec3;
  readonly distance: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The point of a triangle nearest to a point, as how much of each corner it is, and how far away it lies. */
export function nearestOnTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): { distance: number; weights: [number, number, number]; point: Vec3 } {
  const [ab, ac, ap] = [sub(b, a), sub(c, a), sub(p, a)];
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)];
  const done = (w: [number, number, number]) => {
    const q: Vec3 = [a[0] * w[0] + b[0] * w[1] + c[0] * w[2], a[1] * w[0] + b[1] * w[1] + c[1] * w[2], a[2] * w[0] + b[2] * w[1] + c[2] * w[2]];
    return { distance: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), weights: w, point: q };
  };
  if (d1 <= 0 && d2 <= 0) return done([1, 0, 0]);
  const bp = sub(p, b);
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)];
  if (d3 >= 0 && d4 <= d3) return done([0, 1, 0]);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3 || 1);
    return done([1 - v, v, 0]);
  }
  const cp = sub(p, c);
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)];
  if (d6 >= 0 && d5 <= d6) return done([0, 0, 1]);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6 || 1);
    return done([1 - w, 0, w]);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6) || 1);
    return done([0, 1 - w, w]);
  }
  const sum = va + vb + vc || 1;
  return done([va / sum, vb / sum, vc / sum]);
}

/** A finder of the nearest point of a mesh. */
export function nearestTriangle(mesh: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }): (p: Vec3) => Nearest {
  const count = Math.floor(mesh.indices.length / 3);
  const P = (v: number): Vec3 => [mesh.positions[3 * v] as number, mesh.positions[3 * v + 1] as number, mesh.positions[3 * v + 2] as number];
  const min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (let t = 0; t < count * 3; t++) {
    const v = mesh.indices[t] as number;
    for (let x = 0; x < 3; x++) {
      min[x] = Math.min(min[x] as number, mesh.positions[3 * v + x] as number);
      max[x] = Math.max(max[x] as number, mesh.positions[3 * v + x] as number);
    }
  }
  const span = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-9);
  // About two triangles to a box, on a shape that is a skin and not a filled block.
  const n = Math.max(1, Math.min(96, Math.round(Math.sqrt(count / 2))));
  const cell = span / n;
  const key = (i: number, j: number, k: number) => i + n * (j + n * k);
  const cellOf = (v: number, axis: number) => Math.max(0, Math.min(n - 1, Math.floor((v - (min[axis] as number)) / cell)));
  const grid = new Map<number, number[]>();
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [P(mesh.indices[3 * t] as number), P(mesh.indices[3 * t + 1] as number), P(mesh.indices[3 * t + 2] as number)];
    const lo = [0, 1, 2].map((x) => cellOf(Math.min(a[x] as number, b[x] as number, c[x] as number), x)) as [number, number, number];
    const hi = [0, 1, 2].map((x) => cellOf(Math.max(a[x] as number, b[x] as number, c[x] as number), x)) as [number, number, number];
    for (let i = lo[0]; i <= hi[0]; i++)
      for (let j = lo[1]; j <= hi[1]; j++)
        for (let k = lo[2]; k <= hi[2]; k++) {
          const list = grid.get(key(i, j, k));
          if (list) list.push(t);
          else grid.set(key(i, j, k), [t]);
        }
  }
  // A triangle is looked at once for each question: the number of the question that last looked at it.
  const seen = new Int32Array(count).fill(-1);
  let question = 0;
  return (p) => {
    question++;
    const home = [cellOf(p[0], 0), cellOf(p[1], 1), cellOf(p[2], 2)] as [number, number, number];
    // How far outside the grid the point lies: rings of boxes nearer than that cannot hold the answer first.
    const outside = Math.hypot(
      Math.max((min[0] as number) - p[0], 0, p[0] - (max[0] as number)),
      Math.max((min[1] as number) - p[1], 0, p[1] - (max[1] as number)),
      Math.max((min[2] as number) - p[2], 0, p[2] - (max[2] as number)),
    );
    let best: Nearest = { triangle: -1, weights: [1, 0, 0], point: [p[0], p[1], p[2]], distance: Number.POSITIVE_INFINITY };
    for (let ring = 0; ring <= n; ring++) {
      // Everything in boxes not yet looked at is at least this far away.
      if (best.triangle >= 0 && best.distance <= outside + (ring - 1) * cell) break;
      const [i0, i1] = [Math.max(0, home[0] - ring), Math.min(n - 1, home[0] + ring)];
      const [j0, j1] = [Math.max(0, home[1] - ring), Math.min(n - 1, home[1] + ring)];
      const [k0, k1] = [Math.max(0, home[2] - ring), Math.min(n - 1, home[2] + ring)];
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++)
          for (let k = k0; k <= k1; k++) {
            if (Math.max(Math.abs(i - home[0]), Math.abs(j - home[1]), Math.abs(k - home[2])) !== ring) continue;
            const list = grid.get(key(i, j, k));
            if (!list) continue;
            for (const t of list) {
              if (seen[t] === question) continue;
              seen[t] = question;
              const w = nearestOnTriangle(p, P(mesh.indices[3 * t] as number), P(mesh.indices[3 * t + 1] as number), P(mesh.indices[3 * t + 2] as number));
              if (w.distance < best.distance) best = { triangle: t, weights: w.weights, point: w.point, distance: w.distance };
            }
          }
    }
    return best;
  };
}
