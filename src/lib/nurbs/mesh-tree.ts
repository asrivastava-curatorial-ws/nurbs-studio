/**
 * The triangles of a mesh sorted into boxes within boxes, so that a question about one point or
 * one ray looks only at the triangles near it.  Built once for a mesh that is asked more than a
 * few times, and kept for as long as the mesh is.
 */
import type { Vec3 } from './core';

interface Triangles {
  readonly positions: readonly number[];
  readonly indices: readonly number[];
}
/** Triangles in a box that is not divided further. */
const LEAF = 6;

export class MeshTree {
  /** Six numbers a box: its least x, y, z and its greatest. */
  private readonly boxes: number[] = [];
  /** Two numbers a box: for one that is divided, minus one and its second half (the first follows it); else where its triangles begin and how many there are. */
  private readonly parts: number[] = [];
  private readonly order: Uint32Array;

  constructor(m: Triangles) {
    const count = Math.floor(m.indices.length / 3);
    const lows = new Float64Array(3 * count);
    const highs = new Float64Array(3 * count);
    for (let t = 0; t < count; t++)
      for (let k = 0; k < 3; k++) {
        const [a, b, c] = [0, 1, 2].map((e) => m.positions[3 * (m.indices[3 * t + e] as number) + k] as number) as [number, number, number];
        lows[3 * t + k] = Math.min(a, b, c);
        highs[3 * t + k] = Math.max(a, b, c);
      }
    this.order = Uint32Array.from({ length: count }, (_, i) => i);
    if (count) this.build(lows, highs, 0, count);
  }

  private build(lows: Float64Array, highs: Float64Array, from: number, to: number): number {
    const at = this.parts.length / 2;
    const box = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (let i = from; i < to; i++) {
      const t = 3 * (this.order[i] as number);
      for (let k = 0; k < 3; k++) {
        box[k] = Math.min(box[k] as number, lows[t + k] as number);
        box[k + 3] = Math.max(box[k + 3] as number, highs[t + k] as number);
      }
    }
    this.boxes.push(...box);
    this.parts.push(from, to - from);
    if (to - from <= LEAF) return at;
    // Halved across its longest side, as many triangles to either half.
    const sides = [0, 1, 2].map((k) => (box[k + 3] as number) - (box[k] as number));
    const axis = sides.indexOf(Math.max(...sides));
    const middle = (t: number) => (lows[3 * t + axis] as number) + (highs[3 * t + axis] as number);
    this.order.subarray(from, to).sort((a, b) => middle(a) - middle(b) || a - b);
    const half = (from + to) >> 1;
    this.build(lows, highs, from, half);
    const second = this.build(lows, highs, half, to);
    this.parts[2 * at] = -1;
    this.parts[2 * at + 1] = second;
    return at;
  }

  /** Every triangle whose box a ray may pass through (before a distance), in the order they are found. */
  along(origin: Vec3, direction: Vec3, visit: (triangle: number) => number | undefined): void {
    if (!this.parts.length) return;
    const inverse = direction.map((d) => 1 / d) as [number, number, number];
    let limit = Number.POSITIVE_INFINITY;
    const stack = [0];
    while (stack.length) {
      const at = stack.pop() as number;
      let [near, far] = [0, limit];
      for (let k = 0; k < 3 && near <= far; k++) {
        const [low, high] = [this.boxes[6 * at + k] as number, this.boxes[6 * at + k + 3] as number];
        const o = origin[k] as number;
        if (direction[k] === 0) {
          if (o < low || o > high) far = -1;
          continue;
        }
        const [a, b] = [(low - o) * (inverse[k] as number), (high - o) * (inverse[k] as number)];
        near = Math.max(near, Math.min(a, b) - 1e-9 * (1 + Math.abs(a)));
        far = Math.min(far, Math.max(a, b) + 1e-9 * (1 + Math.abs(b)));
      }
      if (near > far) continue;
      const from = this.parts[2 * at] as number;
      if (from < 0) stack.push(this.parts[2 * at + 1] as number, at + 1);
      else
        for (let i = from; i < from + (this.parts[2 * at + 1] as number); i++) {
          const next = visit(this.order[i] as number);
          if (next !== undefined) limit = Math.min(limit, next);
        }
    }
  }

  /** Every triangle that may be nearer to a point than what `visit` last answered, the nearest boxes first. */
  near(p: Vec3, visit: (triangle: number) => number): void {
    if (!this.parts.length) return;
    let best = Number.POSITIVE_INFINITY;
    const away = (at: number): number => {
      let sum = 0;
      for (let k = 0; k < 3; k++) {
        const [low, high, v] = [this.boxes[6 * at + k] as number, this.boxes[6 * at + k + 3] as number, p[k] as number];
        const d = v < low ? low - v : v > high ? v - high : 0;
        sum += d * d;
      }
      return Math.sqrt(sum);
    };
    const stack: [number, number][] = [[0, away(0)]];
    while (stack.length) {
      const [at, d] = stack.pop() as [number, number];
      if (d > best) continue;
      const from = this.parts[2 * at] as number;
      if (from < 0) {
        const [a, b] = [at + 1, this.parts[2 * at + 1] as number];
        const [da, db] = [away(a), away(b)];
        // The nearer half is looked at first.
        if (da < db) stack.push([b, db], [a, da]);
        else stack.push([a, da], [b, db]);
      } else for (let i = from; i < from + (this.parts[2 * at + 1] as number); i++) best = Math.min(best, visit(this.order[i] as number));
    }
  }
}

const known = new WeakMap<object, { indices: object; asked: number; tree?: MeshTree }>();
/** The tree of a mesh, once it has been asked for often enough to be worth building; null until then. */
export function treeOf(m: Triangles): MeshTree | null {
  if (m.indices.length < 3 * 40) return null;
  const had = known.get(m.positions);
  if (!had || had.indices !== m.indices) {
    known.set(m.positions, { indices: m.indices, asked: 1 });
    return null;
  }
  had.asked++;
  if (!had.tree && had.asked > 3) had.tree = new MeshTree(m);
  return had.tree ?? null;
}
