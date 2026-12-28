/** Point clouds: curves through the points that lie near a plane. */
import { dist, type Vec3 } from './core';
import { fromPlane, type Plane, toPlane } from './more';

/**
 * Sections through a cloud: the points within half a thickness of a plane, pressed onto it and
 * joined each to its nearest neighbour.  Where the next point is further off than the gap a new
 * line begins (a gap of 0 takes three times the usual step).  A line whose ends come as near to
 * each other as its points do is closed.
 */
export function cloudSections(points: readonly Vec3[], pl: Plane, thickness: number, gap = 0): Vec3[][] {
  const near: [number, number][] = [];
  for (const p of points) {
    const q = toPlane(pl, p);
    if (Math.abs(q[2]) <= Math.abs(thickness) / 2 + 1e-12) near.push([q[0], q[1]]);
  }
  if (near.length < 2) return [];
  // Squares of a grid, so that the nearest point left is found without looking at all of them.
  const [x0, y0] = [Math.min(...near.map((p) => p[0])), Math.min(...near.map((p) => p[1]))];
  const [x1, y1] = [Math.max(...near.map((p) => p[0])), Math.max(...near.map((p) => p[1]))];
  const cell = Math.max(1e-12, Math.max(x1 - x0, y1 - y0) / Math.max(1, Math.sqrt(near.length)));
  const key = (i: number, j: number) => `${i},${j}`;
  const grid = new Map<string, Set<number>>();
  const placeOf = (p: readonly [number, number]): [number, number] => [Math.floor((p[0] - x0) / cell), Math.floor((p[1] - y0) / cell)];
  near.forEach((p, i) => {
    const k = key(...placeOf(p));
    grid.set(k, (grid.get(k) ?? new Set()).add(i));
  });
  const drop = (i: number) => grid.get(key(...placeOf(near[i] as [number, number])))?.delete(i);
  const most = Math.ceil(Math.max(x1 - x0, y1 - y0) / cell) + 2;
  const nearestTo = (p: readonly [number, number]): { i: number; d: number } | null => {
    const [ci, cj] = placeOf(p);
    let best: { i: number; d: number } | null = null;
    for (let r = 0; r <= most; r++) {
      if (best && best.d <= (r - 1) * cell) break;
      for (let i = ci - r; i <= ci + r; i++)
        for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
          for (const k of grid.get(key(i, j)) ?? []) {
            const q = near[k] as [number, number];
            const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (!best || d < best.d) best = { i: k, d };
          }
        }
    }
    return best;
  };
  // The usual step: the middle one of the distances from each point to the nearest other.
  const steps = near
    .map((p, i) => {
      drop(i);
      const d = nearestTo(p)?.d ?? 0;
      const k = key(...placeOf(p));
      grid.get(k)?.add(i);
      return d;
    })
    .sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)] ?? 0;
  const limit = gap > 0 ? gap : Math.max(usual * 3, 1e-12);
  const out: Vec3[][] = [];
  const left = new Set(near.keys());
  while (left.size) {
    // Begun at the point furthest from the middle of what is left, so that an open line is begun at an end.
    let sx = 0;
    let sy = 0;
    for (const i of left) {
      sx += (near[i] as [number, number])[0];
      sy += (near[i] as [number, number])[1];
    }
    const mid: [number, number] = [sx / left.size, sy / left.size];
    let start = -1;
    let off = -1;
    for (const i of left) {
      const p = near[i] as [number, number];
      const d = Math.hypot(p[0] - mid[0], p[1] - mid[1]);
      if (d > off) {
        off = d;
        start = i;
      }
    }
    const walk = (from: number): number[] => {
      const path: number[] = [];
      let at = from;
      for (;;) {
        const next = nearestTo(near[at] as [number, number]);
        if (!next || next.d > limit) return path;
        path.push(next.i);
        left.delete(next.i);
        drop(next.i);
        at = next.i;
      }
    };
    left.delete(start);
    drop(start);
    // On from the start one way, and then the other, in case it was not an end after all.
    const path = [start, ...walk(start)];
    path.unshift(...walk(start).reverse());
    if (path.length < 2) continue;
    const line = path.map((i) => fromPlane(pl, [...(near[i] as [number, number]), 0]));
    if (path.length > 3 && dist(line[0] as Vec3, line[line.length - 1] as Vec3) <= limit) line.push(line[0] as Vec3);
    out.push(line);
  }
  return out;
}
