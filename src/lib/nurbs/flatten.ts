/**
 * Laying curved meshes out flat.
 *
 * A mesh with an edge to open along is first flattened so that every angle is kept as well as
 * can be (a least-squares conformal map), and then relaxed towards keeping every length (the
 * "as rigid as possible" method: each triangle is asked to keep its true shape, turned as it
 * likes, and the triangles are fitted together, over and over).  A shape that can truly be
 * unrolled (a cylinder, a cone) comes out exact; one that cannot (a dome) comes out with its
 * stretching and squeezing spread as evenly as the method can.
 *
 * The same flattening lays a mesh out on a texture (Unwrap): there the pieces are scaled and
 * packed into a square.
 */
import { add, cross, dist, dot, length, scale, sub, unit, type Vec3 } from './core';

export type UV = [number, number];

interface Row {
  readonly cols: number[];
  readonly vals: number[];
  rhs: number;
}

/** Solves M x = b for a symmetric positive matrix given only as "multiply by M". */
function conjugateGradient(mul: (x: Float64Array) => Float64Array, b: Float64Array, start: Float64Array, most: number, tolerance: number): Float64Array {
  const x = Float64Array.from(start);
  const ax = mul(x);
  const r = b.map((v, i) => v - (ax[i] as number));
  const p = Float64Array.from(r);
  let rr = r.reduce((s, v) => s + v * v, 0);
  const stop = Math.max(1e-300, tolerance * tolerance * b.reduce((s, v) => s + v * v, 0));
  for (let k = 0; k < most && rr > stop; k++) {
    const ap = mul(p);
    let pap = 0;
    for (let i = 0; i < p.length; i++) pap += (p[i] as number) * (ap[i] as number);
    if (!(pap > 0)) break;
    const alpha = rr / pap;
    for (let i = 0; i < x.length; i++) {
      x[i] = (x[i] as number) + alpha * (p[i] as number);
      r[i] = (r[i] as number) - alpha * (ap[i] as number);
    }
    const next = r.reduce((s, v) => s + v * v, 0);
    const beta = next / rr;
    rr = next;
    for (let i = 0; i < p.length; i++) p[i] = (r[i] as number) + beta * (p[i] as number);
  }
  return x;
}

/** Each triangle laid flat by itself, true to size: its first corner at 0,0 and its second along x. */
function trueShapes(vertices: readonly Vec3[], triangles: readonly (readonly number[])[]): [UV, UV, UV][] {
  return triangles.map((t) => {
    const [a, b, c] = [vertices[t[0] as number] as Vec3, vertices[t[1] as number] as Vec3, vertices[t[2] as number] as Vec3];
    const ab = sub(b, a);
    const l = length(ab) || 1e-300;
    const x = scale(ab, 1 / l);
    const ac = sub(c, a);
    const n = cross(ab, ac);
    const y = unit(cross(n, x));
    return [
      [0, 0],
      [l, 0],
      [dot(ac, x), dot(ac, y)],
    ];
  });
}

/** The pieces of a mesh that hang together through shared edges: for each, its triangles. */
export function pieces(triangles: readonly (readonly number[])[]): number[][] {
  const byEdge = new Map<string, number[]>();
  triangles.forEach((t, f) => {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k] as number, t[(k + 1) % 3] as number];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      byEdge.set(key, [...(byEdge.get(key) ?? []), f]);
    }
  });
  const piece = new Array<number>(triangles.length).fill(-1);
  const out: number[][] = [];
  for (let start = 0; start < triangles.length; start++) {
    if (piece[start] !== -1) continue;
    const mine: number[] = [];
    const stack = [start];
    piece[start] = out.length;
    while (stack.length) {
      const f = stack.pop() as number;
      mine.push(f);
      const t = triangles[f] as readonly number[];
      for (let k = 0; k < 3; k++) {
        const [a, b] = [t[k] as number, t[(k + 1) % 3] as number];
        for (const g of byEdge.get(a < b ? `${a}-${b}` : `${b}-${a}`) ?? [])
          if (piece[g] === -1) {
            piece[g] = out.length;
            stack.push(g);
          }
      }
    }
    out.push(mine.sort((p, q) => p - q));
  }
  return out;
}

/** The vertices on the open edges of a set of triangles (edges with a triangle on one side only). */
function rimOf(triangles: readonly (readonly number[])[]): number[] {
  const count = new Map<string, [number, number, number]>();
  for (const t of triangles)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k] as number, t[(k + 1) % 3] as number];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      const e = count.get(key);
      if (e) e[2]++;
      else count.set(key, [a, b, 1]);
    }
  const rim = new Set<number>();
  for (const [a, b, n] of count.values())
    if (n === 1) {
      rim.add(a);
      rim.add(b);
    }
  return [...rim];
}

/**
 * Flattens one connected piece of mesh that has an open edge.  Answers with a place in the
 * plane for each vertex it uses (others are left at 0,0), true to size as nearly as can be.
 * `rigid` is how many rounds of the length-keeping relaxation follow the angle-keeping start;
 * 0 leaves the angles kept and the sizes free.
 */
export function flattenPiece(vertices: readonly Vec3[], triangles: readonly (readonly number[])[], rigid = 30): UV[] {
  const used = [...new Set(triangles.flat())];
  if (used.length < 3) throw new Error('There is nothing there to flatten.');
  const rim = rimOf(triangles);
  if (!rim.length) throw new Error('It has no open edge to be laid flat from: it closes on itself. Cut it open first (split it, or give seams).');
  // Two points on the rim far apart are held; everything else finds its place from them.
  let pinA = rim[0] as number;
  let pinB = rim[0] as number;
  for (const v of rim) if (dist(vertices[v] as Vec3, vertices[rim[0] as number] as Vec3) > dist(vertices[pinA] as Vec3, vertices[rim[0] as number] as Vec3)) pinA = v;
  for (const v of rim) if (dist(vertices[v] as Vec3, vertices[pinA] as Vec3) > dist(vertices[pinB] as Vec3, vertices[pinA] as Vec3)) pinB = v;
  const span = dist(vertices[pinA] as Vec3, vertices[pinB] as Vec3);
  if (!(span > 0)) throw new Error('It is too small to flatten.');
  const shapes = trueShapes(vertices, triangles);

  const free = used.filter((v) => v !== pinA && v !== pinB);
  const column = new Map(free.map((v, i) => [v, i]));
  const n = free.length;
  const held = new Map<number, UV>([
    [pinA, [0, 0]],
    [pinB, [span, 0]],
  ]);
  // Angle-keeping: for each triangle, two equations that say its picture is a turned, scaled copy of itself.
  const rows: Row[] = [];
  triangles.forEach((t, f) => {
    const s = shapes[f] as [UV, UV, UV];
    const area2 = Math.abs((s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1]));
    if (!(area2 > 0)) return;
    const k = 1 / Math.sqrt(area2);
    const real: Row = { cols: [], vals: [], rhs: 0 };
    const imag: Row = { cols: [], vals: [], rhs: 0 };
    for (let j = 0; j < 3; j++) {
      const [p, q] = [s[(j + 1) % 3] as UV, s[(j + 2) % 3] as UV];
      const [a, b] = [(q[0] - p[0]) * k, (q[1] - p[1]) * k];
      const v = t[j] as number;
      const col = column.get(v);
      if (col === undefined) {
        const [hu, hv] = held.get(v) as UV;
        real.rhs -= a * hu - b * hv;
        imag.rhs -= b * hu + a * hv;
      } else {
        real.cols.push(col, n + col);
        real.vals.push(a, -b);
        imag.cols.push(col, n + col);
        imag.vals.push(b, a);
      }
    }
    rows.push(real, imag);
  });
  const timesA = (x: Float64Array): Float64Array => {
    const y = new Float64Array(rows.length);
    rows.forEach((row, r) => {
      let sum = 0;
      for (let i = 0; i < row.cols.length; i++) sum += (row.vals[i] as number) * (x[row.cols[i] as number] as number);
      y[r] = sum;
    });
    return y;
  };
  const timesAt = (y: Float64Array): Float64Array => {
    const x = new Float64Array(2 * n);
    rows.forEach((row, r) => {
      const yr = y[r] as number;
      for (let i = 0; i < row.cols.length; i++) x[row.cols[i] as number] = (x[row.cols[i] as number] as number) + (row.vals[i] as number) * yr;
    });
    return x;
  };
  const rhs = timesAt(Float64Array.from(rows.map((r) => r.rhs)));
  // A start along the line between the pins, by distance from the first: better than all at one point.
  const start = new Float64Array(2 * n);
  free.forEach((v, i) => {
    start[i] = Math.min(span, dist(vertices[v] as Vec3, vertices[pinA] as Vec3));
  });
  const solved = n ? conjugateGradient((x) => timesAt(timesA(x)), rhs, start, Math.min(60000, 40 * n + 400), 1e-10) : start;
  const uv: UV[] = vertices.map(() => [0, 0] as UV);
  uv[pinA] = [0, 0];
  uv[pinB] = [span, 0];
  free.forEach((v, i) => {
    uv[v] = [solved[i] as number, solved[n + i] as number];
  });
  if (rigid <= 0) return uv;

  // Length-keeping: every triangle keeps its true shape, turned to fit; then all are fitted together.
  const cot = triangles.map((_, f) => {
    const s = shapes[f] as [UV, UV, UV];
    return [0, 1, 2].map((k) => {
      // The angle opposite the edge from corner k to corner k + 1 is at corner k + 2.
      const [o, p, q] = [s[(k + 2) % 3] as UV, s[k] as UV, s[(k + 1) % 3] as UV];
      const [ax, ay, bx, by] = [p[0] - o[0], p[1] - o[1], q[0] - o[0], q[1] - o[1]];
      const crossed = Math.abs(ax * by - ay * bx);
      return Math.max(1e-4, crossed > 1e-300 ? (ax * bx + ay * by) / crossed : 1e-4);
    });
  });
  // One vertex is held to stop the whole sliding about.
  const anchor = pinA;
  const others = used.filter((v) => v !== anchor);
  const col2 = new Map(others.map((v, i) => [v, i]));
  const m = others.length;
  const diagonal = new Float64Array(m);
  const links: { i: number; j: number; w: number }[] = [];
  triangles.forEach((t, f) => {
    for (let k = 0; k < 3; k++) {
      const w = (cot[f] as number[])[k] as number;
      const [a, b] = [t[k] as number, t[(k + 1) % 3] as number];
      const [ia, ib] = [col2.get(a), col2.get(b)];
      if (ia !== undefined) diagonal[ia] = (diagonal[ia] as number) + w;
      if (ib !== undefined) diagonal[ib] = (diagonal[ib] as number) + w;
      if (ia !== undefined && ib !== undefined) links.push({ i: ia, j: ib, w });
    }
  });
  const timesL = (x: Float64Array): Float64Array => {
    const y = new Float64Array(m);
    for (let i = 0; i < m; i++) y[i] = (diagonal[i] as number) * (x[i] as number);
    for (const l of links) {
      y[l.i] = (y[l.i] as number) - l.w * (x[l.j] as number);
      y[l.j] = (y[l.j] as number) - l.w * (x[l.i] as number);
    }
    return y;
  };
  for (let round = 0; round < rigid; round++) {
    const bu = new Float64Array(m);
    const bv = new Float64Array(m);
    triangles.forEach((t, f) => {
      const s = shapes[f] as [UV, UV, UV];
      const w = cot[f] as number[];
      // The turn that best lays the true triangle on its picture.
      let [c, sgn] = [0, 0];
      for (let k = 0; k < 3; k++) {
        const [a, b] = [t[k] as number, t[(k + 1) % 3] as number];
        const [ux, uy] = [(uv[a] as UV)[0] - (uv[b] as UV)[0], (uv[a] as UV)[1] - (uv[b] as UV)[1]];
        const [xx, xy] = [(s[k] as UV)[0] - (s[(k + 1) % 3] as UV)[0], (s[k] as UV)[1] - (s[(k + 1) % 3] as UV)[1]];
        c += (w[k] as number) * (ux * xx + uy * xy);
        sgn += (w[k] as number) * (uy * xx - ux * xy);
      }
      const norm = Math.hypot(c, sgn) || 1;
      const [co, si] = [c / norm, sgn / norm];
      for (let k = 0; k < 3; k++) {
        const [a, b] = [t[k] as number, t[(k + 1) % 3] as number];
        const [xx, xy] = [(s[k] as UV)[0] - (s[(k + 1) % 3] as UV)[0], (s[k] as UV)[1] - (s[(k + 1) % 3] as UV)[1]];
        const [rx, ry] = [(w[k] as number) * (co * xx - si * xy), (w[k] as number) * (si * xx + co * xy)];
        const [ia, ib] = [col2.get(a), col2.get(b)];
        if (ia !== undefined) {
          bu[ia] = (bu[ia] as number) + rx;
          bv[ia] = (bv[ia] as number) + ry;
          // What the held vertex pulls with goes to the right-hand side.
          if (ib === undefined) {
            bu[ia] = (bu[ia] as number) + (w[k] as number) * (uv[b] as UV)[0];
            bv[ia] = (bv[ia] as number) + (w[k] as number) * (uv[b] as UV)[1];
          }
        }
        if (ib !== undefined) {
          bu[ib] = (bu[ib] as number) - rx;
          bv[ib] = (bv[ib] as number) - ry;
          if (ia === undefined) {
            bu[ib] = (bu[ib] as number) + (w[k] as number) * (uv[a] as UV)[0];
            bv[ib] = (bv[ib] as number) + (w[k] as number) * (uv[a] as UV)[1];
          }
        }
      }
    });
    const nowU = Float64Array.from(others.map((v) => (uv[v] as UV)[0]));
    const nowV = Float64Array.from(others.map((v) => (uv[v] as UV)[1]));
    const most = Math.min(4000, 4 * m + 100);
    const nextU = conjugateGradient(timesL, bu, nowU, most, 1e-9);
    const nextV = conjugateGradient(timesL, bv, nowV, most, 1e-9);
    let moved = 0;
    others.forEach((v, i) => {
      moved = Math.max(moved, Math.abs((nextU[i] as number) - (uv[v] as UV)[0]), Math.abs((nextV[i] as number) - (uv[v] as UV)[1]));
      uv[v] = [nextU[i] as number, nextV[i] as number];
    });
    if (moved < span * 1e-9) break;
  }
  return uv;
}

export interface Distortion {
  /** The true area and the flat area. */
  readonly area: number;
  readonly flatArea: number;
  /** The most any edge is stretched and squeezed, in per cent of its true length (0 is none). */
  readonly stretch: number;
  readonly squeeze: number;
  /** The same on average over all edges, counted by length. */
  readonly meanChange: number;
}

/** How far a flat lay-out is from true: areas, and how edges are stretched and squeezed. */
export function distortion(vertices: readonly Vec3[], triangles: readonly (readonly number[])[], uv: readonly UV[]): Distortion {
  let area = 0;
  let flatArea = 0;
  let stretch = 0;
  let squeeze = 0;
  let changed = 0;
  let total = 0;
  for (const t of triangles) {
    const [a, b, c] = t as [number, number, number];
    area += length(cross(sub(vertices[b] as Vec3, vertices[a] as Vec3), sub(vertices[c] as Vec3, vertices[a] as Vec3))) / 2;
    const [p, q, r] = [uv[a] as UV, uv[b] as UV, uv[c] as UV];
    flatArea += Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) / 2;
    for (let k = 0; k < 3; k++) {
      const [i, j] = [t[k] as number, t[(k + 1) % 3] as number];
      const real = dist(vertices[i] as Vec3, vertices[j] as Vec3);
      if (!(real > 0)) continue;
      const flat = Math.hypot((uv[i] as UV)[0] - (uv[j] as UV)[0], (uv[i] as UV)[1] - (uv[j] as UV)[1]);
      const change = (flat - real) / real;
      stretch = Math.max(stretch, change * 100);
      squeeze = Math.max(squeeze, -change * 100);
      changed += Math.abs(flat - real);
      total += real;
    }
  }
  return { area, flatArea, stretch, squeeze, meanChange: total > 0 ? (changed / total) * 100 : 0 };
}

/**
 * Turns flat points so that the upright box round them is as small as can be, its longer side lying
 * along x: a square face then lies square, not as a diamond. The smallest box always has a side
 * along one edge of the hull round the points, so only those directions are tried.
 */
export function upright(flat: readonly UV[], vertices: readonly number[]): Map<number, UV> {
  const pts = vertices.map((v) => flat[v] as UV);
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: UV, a: UV, b: UV) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: readonly UV[]): UV[] => {
    const out: UV[] = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2] as UV, out[out.length - 1] as UV, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = [...half(sorted), ...half([...sorted].reverse())];
  let best = { angle: 0, area: Number.POSITIVE_INFINITY };
  const boxAt = (angle: number) => {
    const [c, s2] = [Math.cos(angle), Math.sin(angle)];
    let [x0, x1, y0, y1] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const [x, y] of hull.length ? hull : pts) {
      const [u, v] = [x * c + y * s2, -x * s2 + y * c];
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, v);
      y1 = Math.max(y1, v);
    }
    return { w: x1 - x0, h: y1 - y0 };
  };
  // As it lies wins unless another way is clearly smaller, so that a piece already square is left alone.
  const lying = boxAt(0);
  best = { angle: 0, area: lying.w * lying.h * (1 - 1e-9) };
  for (let i = 0; i < hull.length; i++) {
    const [a, b] = [hull[i] as UV, hull[(i + 1) % hull.length] as UV];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-300) continue;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const box = boxAt(angle);
    if (box.w * box.h < best.area) best = { angle, area: box.w * box.h };
  }
  let angle = best.angle;
  const box = boxAt(angle);
  if (box.h > box.w * (1 + 1e-9)) angle += Math.PI / 2;
  const [c, s2] = [Math.cos(angle), Math.sin(angle)];
  return new Map(vertices.map((v) => [v, [(flat[v] as UV)[0] * c + (flat[v] as UV)[1] * s2, -(flat[v] as UV)[0] * s2 + (flat[v] as UV)[1] * c] as UV]));
}

/**
 * Flattens every piece of a mesh and packs the pieces into the unit square, for a texture:
 * each piece keeps its true proportions, all are to one scale, and a margin is left between them.
 */
export function unwrapToSquare(vertices: readonly Vec3[], triangles: readonly (readonly number[])[], rigid = 12): { uv: UV[]; charts: number } {
  const uv: UV[] = vertices.map(() => [0, 0] as UV);
  const boxes: { vertices: number[]; w: number; h: number }[] = [];
  for (const piece of pieces(triangles)) {
    const tris = piece.map((f) => triangles[f] as readonly number[]);
    const mine = [...new Set(tris.flat())];
    const flat = upright(flattenPiece(vertices, tris, rigid), mine);
    const xs = mine.map((v) => (flat.get(v) as UV)[0]);
    const ys = mine.map((v) => (flat.get(v) as UV)[1]);
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
    for (const v of mine) uv[v] = [(flat.get(v) as UV)[0] - x0, (flat.get(v) as UV)[1] - y0];
    boxes.push({ vertices: mine, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 });
  }
  packBoxes(uv, boxes);
  return { uv, charts: boxes.length };
}

/** Packs pieces, each a set of vertices lying in a box from 0,0 to w,h, into the unit square on shelves; all to one scale. */
export function packBoxes(uv: UV[], boxes: readonly { vertices: number[]; w: number; h: number }[]): void {
  if (!boxes.length) return;
  const order = [...boxes].sort((a, b) => b.h - a.h);
  const area = order.reduce((s, b) => s + b.w * b.h, 0);
  const widest = Math.max(...order.map((b) => b.w));
  const tallest = Math.max(...order.map((b) => b.h));
  let side = Math.max(Math.sqrt(area) * 1.05, widest, tallest) || 1;
  for (let attempt = 0; attempt < 60; attempt++) {
    const gap = side * 0.01;
    let [x, y, shelf] = [gap, gap, 0];
    const at: [number, number][] = [];
    let fits = true;
    for (const b of order) {
      if (x + b.w + gap > side && x > gap) {
        x = gap;
        y += shelf + gap;
        shelf = 0;
      }
      at.push([x, y]);
      x += b.w + gap;
      shelf = Math.max(shelf, b.h);
      if (x > side + 1e-12 || y + shelf + gap > side + 1e-12) {
        fits = false;
        break;
      }
    }
    if (fits) {
      order.forEach((b, i) => {
        const [bx, by] = at[i] as [number, number];
        for (const v of b.vertices) uv[v] = [((uv[v] as UV)[0] + bx) / side, ((uv[v] as UV)[1] + by) / side];
      });
      return;
    }
    side *= 1.08;
  }
  // Could not be packed (it always can, given room): scale the lot into the square as it lies.
  for (const b of order) for (const v of b.vertices) uv[v] = [(uv[v] as UV)[0] / side, (uv[v] as UV)[1] / side];
}

/** A point of the plane as a place in a triangle of a flat mesh: which triangle, and how much of each corner. */
export function locate(uv: readonly UV[], triangles: readonly (readonly number[])[], at: UV): { triangle: number; weights: [number, number, number] } | null {
  let best: { triangle: number; weights: [number, number, number]; out: number } | null = null;
  triangles.forEach((t, f) => {
    const [a, b, c] = [uv[t[0] as number] as UV, uv[t[1] as number] as UV, uv[t[2] as number] as UV];
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-300) return;
    const w0 = ((b[1] - c[1]) * (at[0] - c[0]) + (c[0] - b[0]) * (at[1] - c[1])) / d;
    const w1 = ((c[1] - a[1]) * (at[0] - c[0]) + (a[0] - c[0]) * (at[1] - c[1])) / d;
    const w2 = 1 - w0 - w1;
    // How far outside the triangle the point lies: 0 inside.
    const out = Math.max(0, -w0, -w1, -w2);
    if (!best || out < best.out) best = { triangle: f, weights: [w0, w1, w2], out };
  });
  const found = best as { triangle: number; weights: [number, number, number]; out: number } | null;
  return found && found.out < 0.05 ? { triangle: found.triangle, weights: found.weights } : null;
}

/** A point given as a place in a triangle, on the mesh in space. */
export const lift = (vertices: readonly Vec3[], triangle: readonly number[], weights: readonly [number, number, number]): Vec3 =>
  add(add(scale(vertices[triangle[0] as number] as Vec3, weights[0]), scale(vertices[triangle[1] as number] as Vec3, weights[1])), scale(vertices[triangle[2] as number] as Vec3, weights[2]));
