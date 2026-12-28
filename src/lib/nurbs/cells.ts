/**
 * Space divided: convex shapes cut by planes, the cells nearest to points, boxes that hold no
 * more than so many points, neighbours within reach, lines where a scalar field is level, and
 * the pattern of cracks in drying ground.
 */
import { add, cross, dist, dot, length, scale, sub, unit, type Vec3 } from './core';

/* --------------------------------------------------- convex shapes in space -- */

/** A convex shape as its faces, each a ring of points anticlockwise as seen from outside. */
export type Convex = readonly (readonly Vec3[])[];

/** A box of eight corners (round the foot, then round the top) as a convex shape. */
export function convexBox(c: readonly Vec3[]): Convex {
  return [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ].map((f) => f.map((i) => c[i] as Vec3));
}

/** The part of a ring of points where n·p is at most d. */
export function clipRing(ring: readonly Vec3[], n: Vec3, d: number, eps = 1e-10): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i] as Vec3, ring[(i + 1) % ring.length] as Vec3];
    const [ha, hb] = [dot(n, a) - d, dot(n, b) - d];
    if (ha <= eps) out.push(a);
    if ((ha > eps && hb < -eps) || (ha < -eps && hb > eps)) out.push(add(a, scale(sub(b, a), ha / (ha - hb))));
  }
  return out.filter((p, i) => dist(p, out[(i + 1) % out.length] as Vec3) > eps || out.length === 1);
}

/** The part of a convex shape where n·p is at most d; the cut is closed with a face of its own. */
export function clipConvex(shape: Convex, n: Vec3, d: number): Convex {
  const size = Math.max(1e-12, ...shape.flatMap((f) => f.map((p) => Math.abs(dot(n, p) - d))));
  const eps = 1e-10 * (1 + size);
  if (!shape.some((f) => f.some((p) => dot(n, p) - d > eps))) return shape;
  const kept: Vec3[][] = [];
  const rim: Vec3[] = [];
  for (const face of shape) {
    const ring = clipRing(face, n, d, eps);
    if (ring.length >= 3) kept.push(ring);
    for (const p of ring) if (Math.abs(dot(n, p) - d) <= eps * 4 && !rim.some((q) => dist(p, q) <= eps * 8)) rim.push(p);
  }
  // A face that lies wholly in the cut is the cap already.
  const solid = kept.filter((f) => !f.every((p) => Math.abs(dot(n, p) - d) <= eps * 4));
  if (rim.length < 3 || !solid.length) return solid;
  const m = scale(
    rim.reduce<Vec3>((s, p) => add(s, p), [0, 0, 0]),
    1 / rim.length,
  );
  const z = unit(n);
  const x = unit(sub(rim[0] as Vec3, m));
  const y = cross(z, x);
  const cap = [...rim].sort((p, q) => Math.atan2(dot(sub(p, m), y), dot(sub(p, m), x)) - Math.atan2(dot(sub(q, m), y), dot(sub(q, m), x)));
  return [...solid, cap];
}

export function convexVolume(shape: Convex): number {
  const o = shape[0]?.[0];
  if (!o) return 0;
  let v = 0;
  for (const f of shape) for (let i = 1; i + 1 < f.length; i++) v += dot(sub(f[0] as Vec3, o), cross(sub(f[i] as Vec3, o), sub(f[i + 1] as Vec3, o))) / 6;
  return v;
}

/** All of a convex shape that is nearer to a point than to any of the others. */
export function cellOf(p: Vec3, others: readonly Vec3[], within: Convex): Convex {
  let cell = within;
  const near = others
    .map((q) => ({ q, d: dist(p, q) }))
    .filter((o) => o.d > 1e-12)
    .sort((a, b) => a.d - b.d);
  for (const { q, d } of near) {
    if (!cell.length) break;
    // A point twice as far off as the cell reaches cannot cut it any more.
    const reach = Math.max(...cell.flatMap((f) => f.map((c) => dist(c, p))));
    if (d > 2 * reach + 1e-12) break;
    const n = sub(q, p);
    cell = clipConvex(cell, n, (dot(q, q) - dot(p, p)) / 2);
  }
  return cell;
}

/** The cell of a point in a convex polygon of a plane: all of it nearer to the point than to any of the others. */
export function cellIn(ring: readonly Vec3[], p: Vec3, others: readonly Vec3[]): Vec3[] {
  let cell: Vec3[] = [...ring];
  for (const q of [...others].sort((a, b) => dist(a, p) - dist(b, p))) {
    if (dist(p, q) < 1e-12) continue;
    if (cell.length < 3) return [];
    cell = clipRing(cell, sub(q, p), (dot(q, q) - dot(p, p)) / 2);
  }
  return cell;
}

/* ------------------------------------------------------------ trees of boxes -- */

export interface Leaf {
  readonly min: readonly number[];
  readonly max: readonly number[];
  /** The places of the points in it. */
  readonly which: number[];
}
/**
 * Points of two or three coordinates shared out among boxes: a box that holds more than
 * `most` is cut in half every way, and so on down.  Boxes without points are left out.
 */
export function boxTree(points: readonly (readonly number[])[], most: number, square: boolean): Leaf[] {
  const dims = points[0]?.length ?? 0;
  if (!dims) return [];
  const min = Array.from({ length: dims }, (_, k) => Math.min(...points.map((p) => p[k] as number)));
  const max = Array.from({ length: dims }, (_, k) => Math.max(...points.map((p) => p[k] as number)));
  if (square) {
    const side = Math.max(...max.map((m, k) => m - (min[k] as number)));
    for (let k = 0; k < dims; k++) {
      const mid = ((min[k] as number) + (max[k] as number)) / 2;
      min[k] = mid - side / 2;
      max[k] = mid + side / 2;
    }
  }
  const out: Leaf[] = [];
  const cut = (lo: number[], hi: number[], which: number[], depth: number) => {
    if (!which.length) return;
    if (which.length <= Math.max(1, most) || depth > 40) {
      out.push({ min: lo, max: hi, which });
      return;
    }
    const mid = lo.map((v, k) => (v + (hi[k] as number)) / 2);
    const parts: number[][] = Array.from({ length: 2 ** dims }, () => []);
    for (const i of which) {
      let part = 0;
      for (let k = 0; k < dims; k++) if (((points[i] as readonly number[])[k] as number) > (mid[k] as number)) part += 2 ** k;
      (parts[part] as number[]).push(i);
    }
    parts.forEach((w, part) => {
      const up = (k: number) => Math.floor(part / 2 ** k) % 2 === 1;
      cut(
        lo.map((v, k) => (up(k) ? (mid[k] as number) : v)),
        hi.map((v, k) => (up(k) ? v : (mid[k] as number))),
        w,
        depth + 1,
      );
    });
  };
  cut(
    min,
    max,
    points.map((_, i) => i),
    0,
  );
  return out;
}

/** For each point, the places of the points nearest it: no more than `count`, none nearer than `least` or further than `most`. */
export function neighbours(points: readonly Vec3[], count: number, least: number, most: number): number[][] {
  return points.map((p, i) =>
    points
      .map((q, j) => ({ j, d: dist(p, q) }))
      .filter((o) => o.j !== i && o.d >= least && o.d <= most)
      .sort((a, b) => a.d - b.d || a.j - b.j)
      .slice(0, Math.max(0, count))
      .map((o) => o.j),
  );
}

/* --------------------------------------------------------------- level lines -- */

/**
 * The lines along which a function of x and y has a value, found on a grid and then moved
 * onto the value exactly along the grid's edges.  Closed lines end where they start.
 */
export function levelLines(f: (x: number, y: number) => number, level: number, x0: number, x1: number, y0: number, y1: number, step: number): [number, number][][] {
  const [nx, ny] = [Math.max(1, Math.ceil((x1 - x0) / step)), Math.max(1, Math.ceil((y1 - y0) / step))];
  if (nx * ny > 1_000_000) throw new Error('The accuracy asked for would take a grid of more than a million squares: ask for a larger step.');
  const [dx, dy] = [(x1 - x0) / nx, (y1 - y0) / ny];
  const above: boolean[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) above.push(f(x0 + i * dx, y0 + j * dy) >= level);
  const at = (i: number, j: number) => above[j * (nx + 1) + i] as boolean;
  const found = new Map<string, [number, number]>();
  /** The place on an edge of the grid where the value is passed: by halving, which needs no slopes. */
  const crossing = (i: number, j: number, up: boolean): string => {
    const key = `${i},${j},${up ? 1 : 0}`;
    if (!found.has(key)) {
      const from: [number, number] = [x0 + i * dx, y0 + j * dy];
      const to: [number, number] = up ? [from[0], from[1] + dy] : [from[0] + dx, from[1]];
      const start = at(i, j);
      let [lo, hi] = [0, 1];
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (f(from[0] + (to[0] - from[0]) * mid, from[1] + (to[1] - from[1]) * mid) >= level === start) lo = mid;
        else hi = mid;
      }
      const t = (lo + hi) / 2;
      found.set(key, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    }
    return key;
  };
  const next = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const sides: string[] = [];
      if (a !== b) sides.push(crossing(i, j, false));
      if (b !== c) sides.push(crossing(i + 1, j, true));
      if (c !== d) sides.push(crossing(i, j + 1, false));
      if (d !== a) sides.push(crossing(i, j, true));
      if (sides.length === 2) link(sides[0] as string, sides[1] as string);
      else if (sides.length === 4) {
        // Two lines pass through the square: the value at its middle says which corners belong together.
        const middle = f(x0 + (i + 0.5) * dx, y0 + (j + 0.5) * dy) >= level;
        if (middle === a) {
          link(sides[0] as string, sides[1] as string);
          link(sides[2] as string, sides[3] as string);
        } else {
          link(sides[0] as string, sides[3] as string);
          link(sides[1] as string, sides[2] as string);
        }
      }
    }
  const used = new Set<string>();
  const lines: [number, number][][] = [];
  const walk = (start: string) => {
    const keys = [start];
    used.add(start);
    for (let at2: string | undefined = start; at2 !== undefined; ) {
      const on: string | undefined = (next.get(at2) ?? []).find((k) => !used.has(k));
      if (on === undefined) {
        if (keys.length > 2 && (next.get(at2) ?? []).includes(start)) keys.push(start);
        break;
      }
      used.add(on);
      keys.push(on);
      at2 = on;
    }
    lines.push(keys.map((k) => found.get(k) as [number, number]));
  };
  // Lines that run off the grid are followed from their ends, rings from anywhere.
  for (const [k, to] of next) if (to.length === 1 && !used.has(k)) walk(k);
  for (const k of next.keys()) if (!used.has(k)) walk(k);
  return lines.filter((l) => l.length > 1);
}

/* ------------------------------------------------------------------- cracks -- */

/**
 * Lines that grow one after another within a polygon of the plane, each from somewhere on an
 * earlier one, square to it give or take, until it meets another line or the border: the
 * pattern of cracks in drying ground.  The first lines take the angles given.
 */
export function crackLines(border: readonly (readonly [number, number])[], count: number, angles: readonly number[], deviation: number, random: () => number): [[number, number], [number, number]][] {
  type P2 = readonly [number, number];
  const walls: [P2, P2][] = border.map((p, i) => [p, border[(i + 1) % border.length] as P2]);
  const lines: [P2, P2][] = [];
  const inside = (p: P2) => {
    let within = false;
    for (const [a, b] of walls) if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) within = !within;
    return within;
  };
  const size = Math.max(...border.map((p) => p[0])) - Math.min(...border.map((p) => p[0])) + Math.max(...border.map((p) => p[1])) - Math.min(...border.map((p) => p[1]));
  /** How far a ray runs before it meets something. */
  const run = (p: P2, d: P2): number => {
    let best = Number.POSITIVE_INFINITY;
    for (const [a, b] of [...walls, ...lines]) {
      const e: P2 = [b[0] - a[0], b[1] - a[1]];
      const det = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(det) < 1e-15) continue;
      const w: P2 = [a[0] - p[0], a[1] - p[1]];
      const t = (w[0] * e[1] - w[1] * e[0]) / det;
      const s = (w[0] * d[1] - w[1] * d[0]) / det;
      if (t > size * 1e-7 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) best = t;
    }
    return best;
  };
  const [x0, x1] = [Math.min(...border.map((p) => p[0])), Math.max(...border.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...border.map((p) => p[1])), Math.max(...border.map((p) => p[1]))];
  for (let guard = 0; lines.length < count && guard < count * 50; guard++) {
    let p: P2;
    let angle: number;
    if (lines.length < Math.max(1, angles.length)) {
      p = [x0 + (x1 - x0) * random(), y0 + (y1 - y0) * random()];
      if (!inside(p)) continue;
      angle = angles[lines.length] ?? random() * 2 * Math.PI;
      const d: P2 = [Math.cos(angle), Math.sin(angle)];
      // A first line grows both ways.
      const [ahead, back] = [run(p, d), run(p, [-d[0], -d[1]])];
      if (!Number.isFinite(ahead) || !Number.isFinite(back)) continue;
      lines.push([
        [p[0] - d[0] * back, p[1] - d[1] * back],
        [p[0] + d[0] * ahead, p[1] + d[1] * ahead],
      ]);
      continue;
    }
    const long = lines.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
    let pick = random() * long.reduce((s, l) => s + l, 0);
    let from = 0;
    while (from < long.length - 1 && pick > (long[from] as number)) {
      pick -= long[from] as number;
      from++;
    }
    const [a, b] = lines[from] as [P2, P2];
    const t = random();
    p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + (random() < 0.5 ? 1 : -1) * (Math.PI / 2) + (random() * 2 - 1) * deviation;
    const d: P2 = [Math.cos(angle), Math.sin(angle)];
    const far = run(p, d);
    if (!Number.isFinite(far) || far < size * 1e-6) continue;
    lines.push([p, [p[0] + d[0] * far, p[1] + d[1] * far]]);
  }
  return lines.map(([a, b]) => [
    [a[0], a[1]],
    [b[0], b[1]],
  ]);
}

/* ------------------------------------------------------------------- facets -- */

/**
 * The flat faces that touch a sphere at points of it, each cut back to where its neighbours
 * begin: the facets of a dome.  What reaches past the convex shape `within` is cut off.
 */
export function domeFacets(centre: Vec3, radius: number, points: readonly Vec3[], within: Convex): Vec3[][] {
  const ways = points.map((p) => (length(sub(p, centre)) < 1e-12 ? null : unit(sub(p, centre))));
  const reach = Math.max(...within.flatMap((f) => f.map((p) => dist(p, centre)))) * 2 + radius;
  return ways.map((n, i) => {
    if (!n) return [];
    const o = add(centre, scale(n, radius));
    const x = unit(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const y = cross(n, x);
    let ring: Vec3[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => add(o, add(scale(x, (a as number) * reach), scale(y, (b as number) * reach))));
    for (const [j, m] of ways.entries()) {
      if (j === i || !m || ring.length < 3) continue;
      if (dist(m, n) < 1e-12) {
        // Two points in one direction: the first keeps the facet.
        if (j < i) ring = [];
        continue;
      }
      ring = clipRing(ring, m, dot(m, centre) + radius);
    }
    for (const f of within) {
      if (ring.length < 3) break;
      const z = unit(cross(sub(f[1] as Vec3, f[0] as Vec3), sub(f[2] as Vec3, f[0] as Vec3)));
      ring = clipRing(ring, z, dot(z, f[0] as Vec3));
    }
    return ring.length >= 3 ? ring : [];
  });
}
