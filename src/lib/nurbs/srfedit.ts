/**
 * Editing curves and untrimmed surfaces by what they do at a place, not by their control
 * points one at a time: handlebars (move a point of the curve, or turn its direction there,
 * and nothing else changes there), dragging with the length kept, surfaces cut into their
 * spans, rebuilt one way only, their seam moved, their ends reshaped, and the measure of how
 * two surface edges meet.
 */
import {
  add,
  basisFuns,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  dot,
  findSpan,
  type NurbsCurve,
  type NurbsSurface,
  scale,
  solve,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  transposeSurface,
  uniformKnots,
  unit,
  type Vec3,
} from './core';
import { refit } from './extra';
import { curveOnSurface, samples, splitSurface, surfaceClosest, surfaceCurvature, surfaceEdge } from './more';
import { mergeSurfaces } from './srftools';

export type Edge = 'u0' | 'u1' | 'v0' | 'v1';

/** The share each control point of a curve has in the point at u (the rational basis there). */
export function sharesAt(c: NurbsCurve, u: number): number[] {
  const span = findSpan(c.points.length - 1, c.degree, u, c.knots);
  const N = basisFuns(span, u, c.degree, c.knots);
  const out = new Array<number>(c.points.length).fill(0);
  let total = 0;
  for (let k = 0; k <= c.degree; k++) {
    const i = span - c.degree + k;
    out[i] = (N[k] as number) * (c.weights[i] ?? 1);
    total += out[i] as number;
  }
  return out.map((v) => v / total);
}

const norm2 = (a: readonly number[], b: readonly number[]): number => a.reduce((s, v, i) => s + v * (b[i] as number), 0);

/**
 * A curve changed at one place only as much as it must be: the point at u moves by `move`
 * and the derivative there changes by `turn`, with the least change to the control points
 * that makes it so.  (What a handlebar does: its middle moves the point, its ends the tangent.)
 */
export function handlebarCurve(c: NurbsCurve, u: number, move: Vec3, turn: Vec3): NurbsCurve {
  const [a, b] = curveDomain(c);
  const h = (b - a) * 1e-5;
  const [lo, hi] = [Math.max(a, u - h), Math.min(b, u + h)];
  const R = sharesAt(c, u);
  const [Rl, Rh] = [sharesAt(c, lo), sharesAt(c, hi)];
  const D = R.map((_, i) => ((Rh[i] as number) - (Rl[i] as number)) / (hi - lo));
  const [rr, rd, dd] = [norm2(R, R), norm2(R, D), norm2(D, D)];
  const det = rr * dd - rd * rd;
  if (Math.abs(det) < 1e-18) throw new Error('The curve cannot be edited there: too few control points bear on that place.');
  const l1 = [0, 1, 2].map((x) => (dd * (move[x] as number) - rd * (turn[x] as number)) / det);
  const l2 = [0, 1, 2].map((x) => (rr * (turn[x] as number) - rd * (move[x] as number)) / det);
  return { ...c, points: c.points.map((p, i) => [0, 1, 2].map((x) => (p[x] as number) + (R[i] as number) * (l1[x] as number) + (D[i] as number) * (l2[x] as number)) as Vec3) };
}

/** The share each control point of a surface has in the point at (u, v), row by row. */
function surfaceShares(s: NurbsSurface, u: number, v: number): number[][] {
  const [nu, nv] = [s.points.length, (s.points[0] as Vec3[]).length];
  const su = findSpan(nu - 1, s.degreeU, u, s.knotsU);
  const sv = findSpan(nv - 1, s.degreeV, v, s.knotsV);
  const Nu = basisFuns(su, u, s.degreeU, s.knotsU);
  const Nv = basisFuns(sv, v, s.degreeV, s.knotsV);
  const out = Array.from({ length: nu }, () => new Array<number>(nv).fill(0));
  let total = 0;
  for (let a = 0; a <= s.degreeU; a++)
    for (let b = 0; b <= s.degreeV; b++) {
      const [i, j] = [su - s.degreeU + a, sv - s.degreeV + b];
      const w = (Nu[a] as number) * (Nv[b] as number) * ((s.weights[i] as number[])[j] ?? 1);
      (out[i] as number[])[j] = w;
      total += w;
    }
  return out.map((row) => row.map((w) => w / total));
}

/**
 * A surface changed at one place only as much as it must be: the point at (u, v) moves by
 * `move`, and its derivatives along u and along v change by `turnU` and `turnV`.
 */
export function handlebarSurface(s: NurbsSurface, u: number, v: number, move: Vec3, turnU: Vec3, turnV: Vec3): NurbsSurface {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const [hu, hv] = [(u1 - u0) * 1e-5, (v1 - v0) * 1e-5];
  const flat = (m: number[][]) => m.flat();
  const R = flat(surfaceShares(s, u, v));
  const along = (du: number, dv: number) => {
    const [a, b] = [flat(surfaceShares(s, Math.max(u0, u - du), Math.max(v0, v - dv))), flat(surfaceShares(s, Math.min(u1, u + du), Math.min(v1, v + dv)))];
    const width = du ? Math.min(u1, u + du) - Math.max(u0, u - du) : Math.min(v1, v + dv) - Math.max(v0, v - dv);
    return a.map((x, i) => ((b[i] as number) - x) / width);
  };
  const [Du, Dv] = [along(hu, 0), along(0, hv)];
  const basis = [R, Du, Dv];
  const G = basis.map((x) => basis.map((y) => norm2(x, y)));
  let lambda: number[][];
  try {
    // One right-hand side to each coordinate.
    lambda = solve(G, [[...move], [...turnU], [...turnV]]);
  } catch {
    throw new Error('The surface cannot be edited there: too few control points bear on that place.');
  }
  const nv = (s.points[0] as Vec3[]).length;
  return {
    ...s,
    points: s.points.map((row, i) =>
      row.map((p, j) => {
        const k = i * nv + j;
        return [0, 1, 2].map((x) => (p[x] as number) + [0, 1, 2].reduce((sum, m) => sum + ((basis[m] as number[])[k] as number) * ((lambda[m] as number[])[x] as number), 0)) as Vec3;
      }),
    ),
  };
}

/**
 * A curve dragged by one of its points with its length kept: the point at u goes to
 * `target`, the ends named stay where they are, and the control points give way as little as
 * they can, first to bring the point there and then to make the curve as long as it was.
 */
export function fixedLengthEdit(c: NurbsCurve, u: number, target: Vec3, fixed: 'Start' | 'End' | 'Both' | 'None'): NurbsCurve {
  const [a, b] = curveDomain(c);
  const n = c.points.length;
  const held = (i: number) => ((fixed === 'Start' || fixed === 'Both') && i === 0) || ((fixed === 'End' || fixed === 'Both') && i === n - 1);
  const [start, end] = [curvePoint(c, a), curvePoint(c, b)];
  const upTo = curveLength(c, a, u);
  const whole = curveLength(c);
  if (held(0) && dist(start, target) > upTo + 1e-9) throw new Error('The point cannot go that far from the fixed start without the curve getting longer.');
  if (held(n - 1) && dist(end, target) > whole - upTo + 1e-9) throw new Error('The point cannot go that far from the fixed end without the curve getting longer.');
  // The length as a sum of many short chords, so that it and how it changes with each control point are measured the same way.
  const steps = Math.max(2000, n * 100);
  const at = Array.from({ length: steps + 1 }, (_, j) => a + ((b - a) * j) / steps);
  const share = at.map((t) => sharesAt(c, t));
  const measure = (points: readonly Vec3[]): { length: number; pull: Vec3[] } => {
    const on = share.map((row) => {
      const p: Vec3 = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        const w = row[i] as number;
        if (w === 0) continue;
        const q = points[i] as Vec3;
        p[0] += w * q[0];
        p[1] += w * q[1];
        p[2] += w * q[2];
      }
      return p;
    });
    let length = 0;
    const pull = Array.from({ length: n }, () => [0, 0, 0] as Vec3);
    for (let j = 0; j < steps; j++) {
      const d = sub(on[j + 1] as Vec3, on[j] as Vec3);
      const l = Math.hypot(d[0], d[1], d[2]);
      length += l;
      if (l < 1e-15) continue;
      for (let i = 0; i < n; i++) {
        const w = ((share[j + 1] as number[])[i] as number) - ((share[j] as number[])[i] as number);
        if (w === 0) continue;
        const g = pull[i] as Vec3;
        g[0] += (w * d[0]) / l;
        g[1] += (w * d[1]) / l;
        g[2] += (w * d[2]) / l;
      }
    }
    return { length, pull };
  };
  const R = sharesAt(c, u).map((w, i) => (held(i) ? 0 : w));
  const rr = norm2(R, R);
  if (rr < 1e-12) throw new Error('That point of the curve is held: drag one further from the fixed end.');
  const L0 = measure(c.points).length;
  // The point is brought to where it was sent.
  const move = sub(target, curvePoint(c, u));
  let points = c.points.map((p, i) => add(p, scale(move, (R[i] as number) / rr)));
  // Then the control points give way, square to what holds the point there, until the curve is as long as it was.
  for (let pass = 0; pass < 60; pass++) {
    const { length, pull } = measure(points);
    if (Math.abs(length - L0) <= L0 * 1e-10) return { ...c, points };
    const free = pull.map((g, i) => (held(i) ? ([0, 0, 0] as Vec3) : g));
    const along = [0, 1, 2].map((x) => free.reduce((sum, g, i) => sum + (g[x] as number) * (R[i] as number), 0) / rr);
    const way = free.map((g, i) =>
      held(i) ? g : ([g[0] - (R[i] as number) * (along[0] as number), g[1] - (R[i] as number) * (along[1] as number), g[2] - (R[i] as number) * (along[2] as number)] as Vec3),
    );
    const strength = way.reduce((sum, g) => sum + dot(g, g), 0);
    if (strength < 1e-18) break;
    // No more than a tenth of the curve's length at a step, so that a long way is gone in several.
    const step = Math.max(-0.1 * L0, Math.min(0.1 * L0, L0 - length)) / strength;
    points = points.map((p, i) => add(p, scale(way[i] as Vec3, step)));
  }
  const reached = measure(points).length;
  if (Math.abs(reached - L0) > L0 * 1e-6)
    throw new Error('The curve cannot be brought there with its length kept: it has too few control points free to take that shape. Rebuild it with more, or hold fewer ends, and try again.');
  return { ...c, points };
}

/** A surface cut at every knot inside it, into pieces of one span each (Bézier patches). */
export function singleSpans(s: NurbsSurface): NurbsSurface[] {
  const inner = (knots: readonly number[], degree: number): number[] => {
    const [a, b] = [knots[degree] as number, knots[knots.length - degree - 1] as number];
    return [...new Set(knots)].filter((k) => k > a + 1e-12 && k < b - 1e-12).sort((x, y) => x - y);
  };
  const cut = (surface: NurbsSurface, direction: 'u' | 'v'): NurbsSurface[] => {
    const out: NurbsSurface[] = [];
    let rest = surface;
    for (const k of inner(direction === 'u' ? surface.knotsU : surface.knotsV, direction === 'u' ? surface.degreeU : surface.degreeV)) {
      const [a, b] = splitSurface(rest, direction, k);
      out.push(a);
      rest = b;
    }
    return [...out, rest];
  };
  return cut(s, 'u').flatMap((strip) => cut(strip, 'v'));
}

/** A surface rebuilt along one direction only, to cubic with so many control points; the other direction is left as it is. */
export function rebuildOneWay(s: NurbsSurface, direction: 'U' | 'V', count: number): NurbsSurface {
  if (direction === 'V') return transposeSurface(rebuildOneWay(transposeSurface(s), 'U', count));
  const nv = (s.points[0] as Vec3[]).length;
  const knots = uniformKnots(count, 3);
  // Each line of control points that runs along u is a curve of its own, rebuilt with the same knots as the others.
  const lines = Array.from({ length: nv }, (_, j) =>
    refit({ degree: s.degreeU, knots: [...s.knotsU], points: s.points.map((row) => row[j] as Vec3), weights: s.weights.map((row) => row[j] as number) }, knots, 3, 16),
  );
  const first = lines[0] as NurbsCurve;
  return {
    degreeU: 3,
    degreeV: s.degreeV,
    knotsU: [...first.knots],
    knotsV: [...s.knotsV],
    points: first.points.map((_, i) => lines.map((l) => l.points[i] as Vec3)),
    weights: first.points.map((_, i) => lines.map((l) => l.weights[i] ?? 1)),
  };
}

/** Whether a surface closes on itself along u, along v, or neither. */
export function closedWay(s: NurbsSurface, tolerance = 1e-6): 'u' | 'v' | null {
  const size = Math.max(1e-9, dist(s.points[0]?.[0] as Vec3, s.points[Math.floor(s.points.length / 2)]?.[0] as Vec3));
  const same = (a: readonly Vec3[], b: readonly Vec3[]) => a.every((p, i) => dist(p, b[i] as Vec3) <= tolerance * Math.max(1, size));
  if (same(s.points[0] as Vec3[], s.points[s.points.length - 1] as Vec3[])) return 'u';
  if (
    same(
      s.points.map((r) => r[0] as Vec3),
      s.points.map((r) => r[r.length - 1] as Vec3),
    )
  )
    return 'v';
  return null;
}

/** A closed surface with its seam moved to the parameter given, along the direction it closes in. */
export function moveSeam(s: NurbsSurface, at: number): NurbsSurface {
  const way = closedWay(s);
  if (!way) throw new Error('That surface does not close on itself: it has no seam to move.');
  const [a, b] = way === 'u' ? surfaceDomainU(s) : surfaceDomainV(s);
  if (at <= a + (b - a) * 1e-6 || at >= b - (b - a) * 1e-6) return s;
  const [first, second] = splitSurface(s, way, at);
  // What came after the new seam now comes first; the two meet again where the old seam was.
  return way === 'u' ? mergeSurfaces(second, 'u1', first, 'u0') : mergeSurfaces(second, 'v1', first, 'v0');
}

/**
 * The lines of control points that run away from an edge of a surface, each starting at the
 * edge; and the surface made again from such lines.
 */
export function acrossEdge(s: NurbsSurface, edge: Edge): { rows: Vec3[][]; put: (rows: readonly (readonly Vec3[])[]) => NurbsSurface } {
  const [nu, nv] = [s.points.length, (s.points[0] as Vec3[]).length];
  const along = edge.startsWith('u');
  const flip = edge.endsWith('1');
  const at = (line: number, step: number): [number, number] => {
    const k = flip ? (along ? nu : nv) - 1 - step : step;
    return along ? [k, line] : [line, k];
  };
  const lines = along ? nv : nu;
  const steps = along ? nu : nv;
  const rows = Array.from({ length: lines }, (_, l) => Array.from({ length: steps }, (_, k) => (s.points[at(l, k)[0]] as Vec3[])[at(l, k)[1]] as Vec3));
  return {
    rows,
    put: (next) => {
      const points = s.points.map((row) => row.map((p) => [...p] as Vec3));
      next.forEach((row, l) => {
        row.forEach((p, k) => {
          const [i, j] = at(l, k);
          (points[i] as Vec3[])[j] = [...p] as Vec3;
        });
      });
      return { ...s, points };
    },
  };
}

/** The ends of the lines across an edge pushed out or drawn in: the direction there (and, for Curvature, the curvature) stays as it is. */
export function endBulge(row: readonly Vec3[], factor: number, keep: 'Tangency' | 'Curvature'): Vec3[] {
  const out = row.map((p) => [...p] as Vec3);
  const [p0, p1] = [row[0] as Vec3, row[1] as Vec3];
  if (keep === 'Tangency') {
    out[1] = add(p0, scale(sub(p1, p0), factor));
    return out;
  }
  if (row.length < 4) throw new Error('Keeping the curvature needs four control points or more across the end.');
  // Moved along the end's own direction, the third point changes neither the direction there nor the curvature.
  out[2] = add(row[2] as Vec3, scale(sub(p1, p0), factor - 1));
  return out;
}

export interface Meeting {
  /** The furthest the two edges are apart. */
  readonly distance: number;
  /** The largest angle between the two surfaces' tangent planes along the edges, in degrees. */
  readonly angle: number;
  /** The largest difference between their curvatures across the edges, as a share of the larger (0 to 1). */
  readonly curvature: number;
  readonly worst: { readonly distance: Vec3; readonly angle: Vec3; readonly curvature: Vec3 };
}

/** How two untrimmed surfaces meet along an edge of each: in position, in direction and in curvature. */
export function edgeMeeting(a: NurbsSurface, edgeA: Edge, b: NurbsSurface, edgeB: Edge, count = 48): Meeting {
  const ca = surfaceEdge(a, edgeA);
  const cb = surfaceEdge(b, edgeB);
  const pts = samples(ca, 8).map(({ p }) => p);
  const step = Math.max(1, Math.floor(pts.length / count));
  let [distance, angle, curvature] = [0, 0, 0];
  const worst = { distance: pts[0] as Vec3, angle: pts[0] as Vec3, curvature: pts[0] as Vec3 };
  // The curvature of a surface across a direction in it, as a vector towards the centre of the bend.
  const bend = (s: NurbsSurface, u: number, v: number, across: Vec3): Vec3 => {
    const k = surfaceCurvature(s, u, v);
    const d = unit(sub(across, scale(k.normal, dot(across, k.normal))));
    return scale(k.normal, k.k1 * dot(d, k.d1) ** 2 + k.k2 * dot(d, k.d2) ** 2);
  };
  for (let i = 0; i < pts.length; i += step) {
    const p = pts[i] as Vec3;
    // The nearest point of the other edge.
    let q = curvePoint(cb, curveDomain(cb)[0]);
    for (const { p: x } of samples(cb, 12)) if (dist(x, p) < dist(q, p)) q = x;
    const [ua, va] = surfaceClosest(a, p);
    const [ub, vb] = surfaceClosest(b, q);
    const d = dist(surfacePoint(a, ua, va), surfacePoint(b, ub, vb));
    const [na, nb] = [surfaceNormal(a, ua, va), surfaceNormal(b, ub, vb)];
    const turn = (Math.acos(Math.min(1, Math.abs(dot(na, nb)))) * 180) / Math.PI;
    // Across the edge: square to the edge, in the surface.
    const [, su, sv] = surfaceDerivs(a, ua, va);
    const alongEdge = unit(edgeA.startsWith('u') ? (sv as Vec3) : (su as Vec3));
    const across = unit(cross(na, alongEdge));
    const [ka, kb] = [bend(a, ua, va, across), bend(b, ub, vb, across)];
    const larger = Math.max(Math.hypot(...ka), Math.hypot(...kb));
    const differ = larger < 1e-9 ? 0 : Math.hypot(...sub(ka, kb)) / larger;
    if (d > distance) [distance, worst.distance] = [d, p];
    if (turn > angle) [angle, worst.angle] = [turn, p];
    if (differ > curvature) [curvature, worst.curvature] = [differ, p];
  }
  return { distance, angle, curvature, worst };
}

/** A curve that lies on a surface, carried on along the surface from its ends to the surface's edges. */
export function extendOnSurface(c: NurbsCurve, s: NurbsSurface, which: 'Start' | 'End' | 'Both'): NurbsCurve {
  const uv = samples(c, 8).map(({ p }) => surfaceClosest(s, p));
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const reach = (from: readonly [number, number], before: readonly [number, number]): [number, number][] => {
    const d = [from[0] - before[0], from[1] - before[1]] as const;
    if (Math.hypot(d[0], d[1]) < 1e-12) return [];
    // How far along its own direction until an edge of the surface is met.
    const t = Math.min(
      ...[
        d[0] > 0 ? (u1 - from[0]) / d[0] : d[0] < 0 ? (u0 - from[0]) / d[0] : Number.POSITIVE_INFINITY,
        d[1] > 0 ? (v1 - from[1]) / d[1] : d[1] < 0 ? (v0 - from[1]) / d[1] : Number.POSITIVE_INFINITY,
      ].filter((x) => x >= 0),
    );
    if (!Number.isFinite(t) || t < 1e-9) return [];
    return Array.from({ length: 8 }, (_, i) => [from[0] + (d[0] * t * (i + 1)) / 8, from[1] + (d[1] * t * (i + 1)) / 8] as [number, number]);
  };
  const first = which === 'End' ? [] : reach(uv[0] as [number, number], uv[Math.min(2, uv.length - 1)] as [number, number]).reverse();
  const last = which === 'Start' ? [] : reach(uv[uv.length - 1] as [number, number], uv[Math.max(0, uv.length - 3)] as [number, number]);
  if (!first.length && !last.length) return c;
  // (The curve is made from shares of the surface's range.)
  return curveOnSurface(
    s,
    [...first, ...uv, ...last].map(([u, v]) => [(u - u0) / (u1 - u0 || 1), (v - v0) / (v1 - v0 || 1)] as const),
  );
}

/** Points walked through from one end, each time to the nearest not yet visited: the line a row of scanned points makes. */
export function chainThrough(points: readonly Vec3[], along: (p: Vec3) => number): Vec3[] {
  const left = [...points].sort((p, q) => along(p) - along(q));
  if (!left.length) return [];
  const path: Vec3[] = [left.shift() as Vec3];
  while (left.length) {
    const tip = path[path.length - 1] as Vec3;
    let best = 0;
    for (let i = 1; i < left.length; i++) if (dist(left[i] as Vec3, tip) < dist(left[best] as Vec3, tip)) best = i;
    path.push(left.splice(best, 1)[0] as Vec3);
  }
  return path;
}
