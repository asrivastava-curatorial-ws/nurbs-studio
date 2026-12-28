/**
 * Shapes of several faces laid out flat (UnrollSrf): each face is developed by itself, true to
 * size, and the faces are then hinged together again along the edges they share, as a net to cut
 * out and fold.  Curves and points that lie on the shape can come along, and the edges that were
 * parted can be numbered on both sides.
 *
 * A flat face stays as it is.  One that is straight one way (a cylinder, a cone, an extrusion) is
 * laid out ruling by ruling; that is exact but for the steps it is done in, so it is done twice,
 * the second time with half the step, and carried on from the two to no step at all.  A face that
 * bends both ways cannot be laid flat without stretching: it is flattened as evenly as can be,
 * and says by how much its lengths had to give.
 */
import {
  add,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  dot,
  joinCurves,
  length,
  line,
  type NurbsCurve,
  type NurbsSurface,
  reverseCurve,
  scale,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  transformCurve,
  unit,
  type Vec3,
} from './core';
import { flattenPiece } from './flatten';
import { type Plane, planeFrom, surfaceClosest, toPlane } from './more';
import type { BrepParts, FacePart, TrimPart } from './rhino-brep';
import { curveVia } from './through';

export type UV = readonly [number, number];
export interface FlatFace {
  /** Where the point of the face at u, v comes to lie. */
  at(u: number, v: number): UV;
  /** A flat face is only moved: how, so that its edges stay exactly what they were. */
  readonly plane: Plane | null;
  /** The greatest part by which a length had to give; 0 for a face that bends one way only. */
  readonly strain: number;
}
export interface Mark {
  readonly curve?: NurbsCurve;
  readonly point?: Vec3;
}
export interface Unrolled {
  /** Each face laid flat: its outlines (the outer one first, then its holes), and the piece it hangs together with. */
  readonly faces: readonly { readonly outlines: readonly NurbsCurve[]; readonly piece: number; readonly strain: number }[];
  readonly pieces: number;
  /** Edges that were parted, by number: where each lies on the shape, and where its two sides lie on the flat. */
  readonly labels: readonly { readonly text: string; readonly on: Vec3; readonly flat: readonly Vec3[] }[];
  /** What lay on the shape, laid out with it: which mark each is of. */
  readonly marks: readonly { readonly of: number; readonly curve?: NurbsCurve; readonly point?: Vec3 }[];
  readonly width: number;
  readonly height: number;
}

const flatCurve = (t: TrimPart): NurbsCurve => ({ degree: t.curve.degree, knots: t.curve.knots, points: t.curve.points.map((p) => [p[0], p[1], 0] as Vec3), weights: t.curve.weights });

/** The third corner of a triangle standing on two that are laid flat already, on its right as seen from the first to the second. */
function third(p: UV, q: UV, dp: number, dq: number): UV {
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (d < 1e-12) return [p[0] + dp, p[1]];
  const x = (dp * dp - dq * dq + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, dp * dp - x * x));
  const [ex, ey] = [(q[0] - p[0]) / d, (q[1] - p[1]) / d];
  return [p[0] + ex * x + ey * h, p[1] + ey * x - ex * h];
}

/** Values told at even steps, read in between with a cubic through the four nearest. */
function between(at: readonly number[], values: readonly UV[], from: number, to: number, x: number): UV {
  let k = from;
  while (k < to - 1 && x > (at[k + 1] as number)) k++;
  const first = Math.max(from, Math.min(to - 3, k - 1));
  const last = Math.min(to, first + 3);
  let [a, b] = [0, 0];
  for (let i = Math.max(from, first); i <= last; i++) {
    let w = 1;
    for (let j = Math.max(from, first); j <= last; j++) if (j !== i) w *= (x - (at[j] as number)) / ((at[i] as number) - (at[j] as number));
    a += (values[i] as UV)[0] * w;
    b += (values[i] as UV)[1] * w;
  }
  return [a, b];
}

/** Lays a surface flat over a part of its u and v. */
export function flatFace(s: NurbsSurface, box: readonly [number, number, number, number], outward: boolean, tolerance: number): FlatFace {
  const [u0, u1, v0, v1] = box;
  const at = (u: number, v: number): Vec3 => surfacePoint(s, u, v);
  const grid = [0, 0.25, 0.5, 0.75, 1].flatMap((i) => [0, 0.25, 0.5, 0.75, 1].map((j) => at(u0 + (u1 - u0) * i, v0 + (v1 - v0) * j)));
  const normalAt = (i: number, j: number): Vec3 => {
    const [, su, sv] = surfaceDerivs(s, u0 + (u1 - u0) * i, v0 + (v1 - v0) * j);
    return cross(su, sv);
  };
  let n: Vec3 = [0, 0, 0];
  for (const i of [0.17, 0.5, 0.83]) for (const j of [0.17, 0.5, 0.83]) n = add(n, normalAt(i, j));
  const size = Math.max(1e-12, ...grid.map((p) => dist(p, grid[0] as Vec3)));
  if (length(n) > 1e-14) {
    const z = scale(unit(n), outward ? 1 : -1);
    const centre = grid[12] as Vec3;
    if (grid.every((p) => Math.abs(dot(sub(p, centre), z)) <= Math.max(tolerance / 10, 1e-9 * size))) {
      // Upright where it can be: the way up of the world is up on the page.
      const up = Math.abs(z[2]) < 0.999 ? ([0, 0, 1] as Vec3) : ([0, 1, 0] as Vec3);
      const x = unit(cross(up, z));
      const plane = planeFrom(centre, x, cross(z, x));
      return {
        plane,
        strain: 0,
        at: (u, v) => {
          const q = toPlane(plane, at(u, v));
          return [q[0], q[1]];
        },
      };
    }
  }
  const straight = (alongV: boolean): boolean =>
    [0, 0.13, 0.37, 0.5, 0.71, 0.89, 1].every((i) => {
      const p = (t: number) => (alongV ? at(u0 + (u1 - u0) * i, v0 + (v1 - v0) * t) : at(u0 + (u1 - u0) * t, v0 + (v1 - v0) * i));
      const [a, b] = [p(0), p(1)];
      const d = sub(b, a);
      const l = length(d);
      return [0.2, 0.5, 0.8].every((t) => {
        const q = sub(p(t), a);
        return l < 1e-12 ? length(q) < 1e-9 * size : length(cross(q, d)) / l <= Math.max(tolerance / 10, 1e-7 * size);
      });
    });
  const alongV = straight(true);
  if (alongV || straight(false)) return strip(s, box, alongV, outward);
  return even(s, box, outward);
}

/** A face straight along v (or u), ruling by ruling. */
function strip(s: NurbsSurface, [u0, u1, v0, v1]: readonly [number, number, number, number], alongV: boolean, outward: boolean): FlatFace {
  const [a0, a1, b0, b1] = alongV ? [u0, u1, v0, v1] : [v0, v1, u0, u1];
  const at = (a: number, b: number): Vec3 => (alongV ? surfacePoint(s, a, b) : surfacePoint(s, b, a));
  // The steps begin anew at each knot: the surface may have a corner there.
  const inner = [...new Set(alongV ? s.knotsU : s.knotsV)].filter((k) => k > a0 + 1e-9 * (a1 - a0) && k < a1 - 1e-9 * (a1 - a0));
  const stops = [a0, ...inner, a1];
  const steps = Math.max(4, Math.min(64, Math.ceil(192 / (stops.length - 1))));
  const lay = (m: number): { ts: number[]; A: UV[]; B: UV[] } => {
    const ts = stops.slice(1).flatMap((t, i) => Array.from({ length: m }, (_, k) => (stops[i] as number) + ((t - (stops[i] as number)) * k) / m));
    ts.push(a1);
    const P = ts.map((t) => at(t, b0));
    const Q = ts.map((t) => at(t, b1));
    const A: UV[] = [[0, 0]];
    const B: UV[] = [[0, dist(P[0] as Vec3, Q[0] as Vec3)]];
    for (let i = 0; i + 1 < ts.length; i++) {
      const [pa, pb] = [A[i] as UV, B[i] as UV];
      const [a, b, c, d] = [P[i] as Vec3, Q[i] as Vec3, P[i + 1] as Vec3, Q[i + 1] as Vec3];
      // Both ways of cutting the strip's piece in two triangles, and the mean of them.
      const na = third(pa, pb, dist(a, c), dist(b, c));
      const nb = third(na, pb, dist(c, d), dist(b, d));
      const mb = third(pa, pb, dist(a, d), dist(b, d));
      const ma = third(pa, mb, dist(a, c), dist(d, c));
      A.push([(na[0] + ma[0]) / 2, (na[1] + ma[1]) / 2]);
      B.push([(nb[0] + mb[0]) / 2, (nb[1] + mb[1]) / 2]);
    }
    return { ts, A, B };
  };
  const [coarse, fine] = [lay(steps), lay(steps * 2)];
  const on = (c: readonly UV[], f: readonly UV[]): UV[] => c.map((p, i) => [(4 * (f[2 * i] as UV)[0] - p[0]) / 3, (4 * (f[2 * i] as UV)[1] - p[1]) / 3]);
  const { ts } = coarse;
  const [A, B] = [on(coarse.A, fine.A), on(coarse.B, fine.B)];
  // u to the right and v up is the face as seen from the side its normal points to; along u it is the other way about.
  const turn = alongV === outward ? 1 : -1;
  // How much the rulings had to give: they are kept only where the surface truly bends one way.
  let strain = 0;
  for (let i = 0; i < ts.length; i += 3) {
    const [p, q] = [at(ts[i] as number, b0), at(ts[i] as number, b1)];
    const l = dist(p, q);
    if (l > 1e-9) strain = Math.max(strain, Math.abs(Math.hypot((B[i] as UV)[0] - (A[i] as UV)[0], (B[i] as UV)[1] - (A[i] as UV)[1]) / l - 1));
  }
  // Across: the length of the middle line against what it came to.
  let [real, came] = [0, 0];
  for (let i = 0; i + 1 < ts.length; i++) {
    const mid = (k: number): UV => [((A[k] as UV)[0] + (B[k] as UV)[0]) / 2, ((A[k] as UV)[1] + (B[k] as UV)[1]) / 2];
    const m3 = (k: number): Vec3 => scale(add(at(ts[k] as number, b0), at(ts[k] as number, b1)), 0.5);
    real += dist(m3(i), m3(i + 1));
    came += Math.hypot(mid(i + 1)[0] - mid(i)[0], mid(i + 1)[1] - mid(i)[1]);
  }
  if (real > 1e-9) strain = Math.max(strain, Math.abs(came / real - 1) - 2e-3, 0);
  return {
    plane: null,
    strain: strain < 1e-4 ? 0 : strain,
    at: (u, v) => {
      const [a, b] = alongV ? [u, v] : [v, u];
      const x = Math.min(a1, Math.max(a0, a));
      let span = 0;
      while (span < stops.length - 2 && x > (stops[span + 1] as number)) span++;
      const [p, q] = [between(ts, A, span * steps, (span + 1) * steps, x), between(ts, B, span * steps, (span + 1) * steps, x)];
      const [e0, e1] = [at(x, b0), at(x, b1)];
      const l = dist(e0, e1);
      const f = l < 1e-12 ? 0 : dot(sub(at(x, Math.min(b1, Math.max(b0, b))), e0), sub(e1, e0)) / (l * l);
      return [turn * (p[0] + (q[0] - p[0]) * f), p[1] + (q[1] - p[1]) * f];
    },
  };
}

/** A face that bends both ways, flattened as evenly as can be. */
function even(s: NurbsSurface, [u0, u1, v0, v1]: readonly [number, number, number, number], outward: boolean): FlatFace {
  const n = 28;
  const us = Array.from({ length: n + 1 }, (_, i) => u0 + ((u1 - u0) * i) / n);
  const vs = Array.from({ length: n + 1 }, (_, i) => v0 + ((v1 - v0) * i) / n);
  const id = (i: number, j: number) => i * (n + 1) + j;
  const vertices = us.flatMap((u) => vs.map((v) => surfacePoint(s, u, v)));
  const triangles: number[][] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const [a, b, c, d] = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
      for (const t of (i + j) % 2
        ? [
            [a, b, c],
            [a, c, d],
          ]
        : [
            [a, b, d],
            [b, c, d],
          ])
        if (length(cross(sub(vertices[t[1] as number] as Vec3, vertices[t[0] as number] as Vec3), sub(vertices[t[2] as number] as Vec3, vertices[t[0] as number] as Vec3))) > 1e-14)
          triangles.push(t as number[]);
    }
  let flat = flattenPiece(vertices, triangles, 60) as UV[];
  const area = triangles.reduce((sum, t) => {
    const [a, b, c] = t.map((k) => flat[k] as UV) as [UV, UV, UV];
    return sum + (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  }, 0);
  const sign = area >= 0 === outward ? 1 : -1;
  flat = flat.map((p) => [p[0] * sign, p[1]]);
  let strain = 0;
  for (const t of triangles)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k] as number, t[(k + 1) % 3] as number];
      const l = dist(vertices[a] as Vec3, vertices[b] as Vec3);
      if (l > 1e-9) strain = Math.max(strain, Math.abs(Math.hypot((flat[a] as UV)[0] - (flat[b] as UV)[0], (flat[a] as UV)[1] - (flat[b] as UV)[1]) / l - 1));
    }
  return {
    plane: null,
    strain,
    at: (u, v) => {
      const rows = us.map((_, i) =>
        between(
          vs,
          vs.map((_v, j) => flat[id(i, j)] as UV),
          0,
          n,
          Math.min(v1, Math.max(v0, v)),
        ),
      );
      return between(us, rows, 0, n, Math.min(u1, Math.max(u0, u)));
    },
  };
}

interface Turn {
  readonly cos: number;
  readonly sin: number;
  readonly x: number;
  readonly y: number;
}
const STILL: Turn = { cos: 1, sin: 0, x: 0, y: 0 };
const turned = (t: Turn, p: UV): UV => [t.cos * p[0] - t.sin * p[1] + t.x, t.sin * p[0] + t.cos * p[1] + t.y];
/** The turn and shift that lays points onto others as nearly as can be, and how far off the worst stays. */
function laid(from: readonly UV[], to: readonly UV[]): { turn: Turn; off: number } {
  const mean = (l: readonly UV[]): UV => [l.reduce((s, p) => s + p[0], 0) / l.length, l.reduce((s, p) => s + p[1], 0) / l.length];
  const [m, n] = [mean(from), mean(to)];
  let [c, s] = [0, 0];
  for (const [i, p] of from.entries()) {
    const [a, b] = [[p[0] - m[0], p[1] - m[1]] as UV, [(to[i] as UV)[0] - n[0], (to[i] as UV)[1] - n[1]] as UV];
    c += a[0] * b[0] + a[1] * b[1];
    s += a[0] * b[1] - a[1] * b[0];
  }
  const l = Math.hypot(c, s) || 1;
  const [cos, sin] = [c / l, s / l];
  const turn = { cos, sin, x: n[0] - (cos * m[0] - sin * m[1]), y: n[1] - (sin * m[0] + cos * m[1]) };
  return { turn, off: Math.max(...from.map((p, i) => Math.hypot(turned(turn, p)[0] - (to[i] as UV)[0], turned(turn, p)[1] - (to[i] as UV)[1]))) };
}

const within = (ring: readonly UV[], p: UV): boolean => {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i] as UV, ring[j] as UV];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) is = !is;
  }
  return is;
};
const toEdge = (ring: readonly UV[], p: UV): number => {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i] as UV, ring[(i + 1) % ring.length] as UV];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  }
  return best;
};
/** Whether two outlines cover any of the same ground (more than an edge they touch along). */
function overlap(a: readonly UV[], b: readonly UV[], slack: number): boolean {
  const box = (r: readonly UV[]) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))] as const;
  const [p, q] = [box(a), box(b)];
  if (p[2] <= q[0] + slack || q[2] <= p[0] + slack || p[3] <= q[1] + slack || q[3] <= p[1] + slack) return false;
  // Points a little inside each outline: one of them inside the other's says it.
  const probes = (r: readonly UV[]): UV[] => {
    const out: UV[] = [];
    for (let i = 0; i < r.length; i++) {
      const [s, t] = [r[i] as UV, r[(i + 1) % r.length] as UV];
      const l = Math.hypot(t[0] - s[0], t[1] - s[1]);
      if (l < 1e-9) continue;
      const m: UV = [(s[0] + t[0]) / 2, (s[1] + t[1]) / 2];
      for (const side of [1, -1]) {
        const c: UV = [m[0] - ((t[1] - s[1]) / l) * slack * 3 * side, m[1] + ((t[0] - s[0]) / l) * slack * 3 * side];
        if (within(r, c)) out.push(c);
      }
    }
    return out;
  };
  return probes(a).some((x) => within(b, x) && toEdge(b, x) > slack) || probes(b).some((x) => within(a, x) && toEdge(a, x) > slack);
}

const STEPS = 24;

/** Lays the faces of a shape out flat on the ground plane, its lower left corner at 0,0. */
export function unrollParts(parts: BrepParts, o: { readonly explode?: boolean; readonly labels?: boolean; readonly marks?: readonly Mark[]; readonly tolerance: number }): Unrolled {
  interface Laid {
    readonly part: FacePart;
    readonly flat: FlatFace;
    readonly box: readonly [number, number, number, number];
    /** The outer loop in u and v, as a ring of points. */
    readonly rim: readonly UV[];
    readonly ring: readonly UV[];
    readonly area: number;
  }
  const faces = parts.faces.map((part): Laid => {
    const outer = part.loops[0];
    const s = part.surface;
    const [[a0, a1], [b0, b1]] = [surfaceDomainU(s), surfaceDomainV(s)];
    const rim: UV[] = outer
      ? outer.trims.flatMap((t) => {
          const c = flatCurve(t);
          const [p, q] = curveDomain(c);
          return Array.from({ length: STEPS }, (_, k): UV => {
            const x = curvePoint(c, p + ((q - p) * k) / STEPS);
            return [x[0], x[1]];
          });
        })
      : [
          [a0, b0],
          [a1, b0],
          [a1, b1],
          [a0, b1],
        ];
    const box = [
      Math.max(a0, Math.min(...rim.map((p) => p[0]))),
      Math.min(a1, Math.max(...rim.map((p) => p[0]))),
      Math.max(b0, Math.min(...rim.map((p) => p[1]))),
      Math.min(b1, Math.max(...rim.map((p) => p[1]))),
    ] as const;
    const flat = flatFace(s, box, !part.reversed, o.tolerance);
    const ring = rim.map((p) => flat.at(p[0], p[1]));
    const area = Math.abs(ring.reduce((sum, p, i) => sum + p[0] * (ring[(i + 1) % ring.length] as UV)[1] - (ring[(i + 1) % ring.length] as UV)[0] * p[1], 0)) / 2;
    return { part, flat, box, rim, ring, area };
  });
  // Where each edge is used: by which side of which loop of which face.
  const uses = parts.edges.map((): { face: number; trim: TrimPart }[] => []);
  for (const [f, face] of faces.entries()) for (const loop of face.part.loops) for (const trim of loop.trims) if (trim.edge >= 0) uses[trim.edge]?.push({ face: f, trim });
  /** An edge on the flat as one of its faces has it, from the edge's own start to its end. */
  const alongEdge = (use: { face: number; trim: TrimPart }, count = 9): UV[] => {
    const c = flatCurve(use.trim);
    const [p, q] = curveDomain(c);
    const out = Array.from({ length: count }, (_, k): UV => {
      const x = curvePoint(c, p + ((q - p) * k) / (count - 1));
      return (faces[use.face] as Laid).flat.at(x[0], x[1]);
    });
    return use.trim.reversed ? out.reverse() : out;
  };

  // The faces are hinged one after another onto those laid already, along the longest edge first.
  const where: (Turn | null)[] = faces.map(() => null);
  const pieceOf = faces.map(() => -1);
  const hinged = new Set<number>();
  const order = faces.map((_, i) => i).sort((a, b) => (faces[b] as Laid).area - (faces[a] as Laid).area);
  const lengths = parts.edges.map((e) => curveLength(e.curve));
  let pieces = 0;
  for (const start of order) {
    if (where[start]) continue;
    where[start] = STILL;
    pieceOf[start] = pieces;
    const members = [start];
    const rings = [(faces[start] as Laid).ring];
    if (!o.explode) {
      const tried = new Set<string>();
      for (;;) {
        let best: { edge: number; from: number; to: number } | null = null;
        for (const f of members)
          for (const [e, us] of uses.entries()) {
            if (us.length !== 2 || us[0]?.face === us[1]?.face || !us.some((u) => u.face === f)) continue;
            const g = (us[0]?.face === f ? us[1]?.face : us[0]?.face) as number;
            if (where[g] || tried.has(`${f}:${e}`)) continue;
            if (!best || (lengths[e] as number) > (lengths[best.edge] as number) + 1e-9) best = { edge: e, from: f, to: g };
          }
        if (!best) break;
        tried.add(`${best.from}:${best.edge}`);
        const us = uses[best.edge] as { face: number; trim: TrimPart }[];
        const [held, moving] = us[0]?.face === best.from ? [us[0], us[1]] : [us[1], us[0]];
        const target = alongEdge(held as { face: number; trim: TrimPart }).map((p) => turned(where[(best as { from: number }).from] as Turn, p));
        const { turn, off } = laid(alongEdge(moving as { face: number; trim: TrimPart }), target);
        // An edge that comes out curved one way in one face and another in the other cannot be a fold in the flat.
        if (off > Math.max(o.tolerance, 1e-4 * (lengths[best.edge] as number))) continue;
        const ring = (faces[best.to] as Laid).ring.map((p) => turned(turn, p));
        const slack = 1e-4 * Math.sqrt(Math.max(1e-12, (faces[best.to] as Laid).area));
        if (rings.some((r) => overlap(r, ring, slack))) continue;
        where[best.to] = turn;
        pieceOf[best.to] = pieces;
        members.push(best.to);
        rings.push(ring);
        hinged.add(best.edge);
      }
    }
    pieces++;
  }

  // The pieces side by side, each standing on the ground line.
  const boxes = Array.from({ length: pieces }, (_, k) => {
    const pts = faces.flatMap((f, i) => (pieceOf[i] === k ? f.ring.map((p) => turned(where[i] as Turn, p)) : []));
    return {
      x: Math.min(...pts.map((p) => p[0])),
      y: Math.min(...pts.map((p) => p[1])),
      w: Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])),
      h: Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])),
    };
  });
  const gap = Math.max(1e-9, Math.max(...boxes.map((b) => Math.max(b.w, b.h))) * 0.08);
  let x = 0;
  const shift = boxes.map((b): UV => {
    const s: UV = [x - b.x, -b.y];
    x += b.w + gap;
    return s;
  });
  const placed = (f: number, p: UV): Vec3 => {
    const q = turned(where[f] as Turn, p);
    const s = shift[pieceOf[f] as number] as UV;
    return [q[0] + s[0], q[1] + s[1], 0];
  };
  const smooth = (pts: readonly Vec3[]): NurbsCurve => {
    const [a, b] = [pts[0] as Vec3, pts[pts.length - 1] as Vec3];
    const d = sub(b, a);
    const l = length(d);
    if (l > 1e-12 && pts.every((p) => length(cross(sub(p, a), d)) / l < Math.max(1e-9, 1e-7 * l))) return line(a, b);
    return curveVia(pts);
  };
  const outlines = faces.map((face, f) =>
    face.part.loops.map((loop) => {
      const sides = loop.trims.flatMap((t) => {
        if (t.edge < 0) return [];
        const pl = face.flat.plane;
        const edge = parts.edges[t.edge];
        if (pl && edge) {
          // A flat face's edges are moved as they are: arcs stay arcs.
          const w = where[f] as Turn;
          const s = shift[pieceOf[f] as number] as UV;
          const row = (a: number, b: number, c: number): number[] => [
            a * pl.x[0] + b * pl.y[0],
            a * pl.x[1] + b * pl.y[1],
            a * pl.x[2] + b * pl.y[2],
            c - dot([a * pl.x[0] + b * pl.y[0], a * pl.x[1] + b * pl.y[1], a * pl.x[2] + b * pl.y[2]], pl.o),
          ];
          const c = transformCurve(edge.curve, [...row(w.cos, -w.sin, w.x + s[0]), ...row(w.sin, w.cos, w.y + s[1]), 0, 0, 0, 0, 0, 0, 0, 1]);
          const flat = { ...c, points: c.points.map((p) => [p[0], p[1], 0] as Vec3) };
          return [t.reversed ? reverseCurve(flat) : flat];
        }
        const c = flatCurve(t);
        const [p, q] = curveDomain(c);
        const n = 48;
        const pts = Array.from({ length: n + 1 }, (_, k) => {
          const z = curvePoint(c, p + ((q - p) * k) / n);
          return placed(f, face.flat.at(z[0], z[1]));
        });
        return dist(pts[0] as Vec3, pts[n] as Vec3) < 1e-9 && pts.every((z) => dist(z, pts[0] as Vec3) < 1e-9) ? [] : [smooth(pts)];
      });
      const joined = joinCurves(sides, Math.max(o.tolerance, 1e-5));
      return joined.reduce((a, b) => (curveLength(b) > curveLength(a) ? b : a), joined[0] as NurbsCurve);
    }),
  );

  const labels: { text: string; on: Vec3; flat: Vec3[] }[] = [];
  if (o.labels)
    for (const [e, us] of uses.entries()) {
      if (us.length < 2 || hinged.has(e)) continue;
      const c = (parts.edges[e] as { curve: NurbsCurve }).curve;
      const [p, q] = curveDomain(c);
      labels.push({ text: String(labels.length + 1), on: curvePoint(c, (p + q) / 2), flat: us.map((u) => placed(u.face, alongEdge(u, 3)[1] as UV)) });
    }

  // What lies on the shape: each point goes to the face it is nearest to, inside that face's edges.
  const nearest = (p: Vec3): { face: number; uv: UV; off: number } | null => {
    let best: { face: number; uv: UV; off: number } | null = null;
    for (const [f, face] of faces.entries()) {
      const [u, v] = surfaceClosest(face.part.surface, p);
      const uv: UV = [u, v];
      const off = dist(surfacePoint(face.part.surface, u, v), p);
      const reach = 1e-3 * Math.max(face.box[1] - face.box[0], face.box[3] - face.box[2]);
      if (!within(face.rim, uv) && toEdge(face.rim, uv) > reach) continue;
      if (!best || off < best.off - 1e-7) best = { face: f, uv, off };
    }
    return best;
  };
  const marks = (o.marks ?? []).flatMap((m, of): { of: number; curve?: NurbsCurve; point?: Vec3 }[] => {
    if (m.point) {
      const n = nearest(m.point);
      return n ? [{ of, point: placed(n.face, (faces[n.face] as Laid).flat.at(n.uv[0], n.uv[1])) }] : [];
    }
    const c = m.curve as NurbsCurve;
    const [p, q] = curveDomain(c);
    const n = 96;
    const at = (t: number) => ({ t, ...(nearest(curvePoint(c, t)) ?? { face: -1, uv: [0, 0] as UV, off: 0 }) });
    const all = Array.from({ length: n + 1 }, (_, k) => at(p + ((q - p) * k) / n));
    const runs: (typeof all)[] = [];
    for (const [k, s] of all.entries()) {
      const run = runs[runs.length - 1];
      if (run && (run[run.length - 1] as { face: number }).face === s.face) run.push(s);
      else {
        // It goes over from one face to the next between two samples: where, by halving.
        const before = all[k - 1];
        if (run && before) {
          let [lo, hi] = [before, s];
          for (let i = 0; i < 40; i++) {
            const mid = at((lo.t + hi.t) / 2);
            if (mid.face === lo.face) lo = mid;
            else hi = mid;
          }
          if (lo.t > before.t + 1e-12) run.push(lo);
          runs.push(hi.t < s.t - 1e-12 && hi.face === s.face ? [hi, s] : [s]);
        } else runs.push([s]);
      }
    }
    return runs.flatMap((run) => {
      const f = (run[0] as { face: number }).face;
      if (f < 0 || run.length < 2) return [];
      const pts = run.map((s) => placed(f, (faces[f] as Laid).flat.at(s.uv[0], s.uv[1]))).filter((x1, i, l) => i === 0 || dist(x1, l[i - 1] as Vec3) > 1e-9);
      return pts.length < 2 ? [] : [{ of, curve: smooth(pts) }];
    });
  });
  return {
    faces: outlines.map((list, f) => ({ outlines: list.filter(Boolean), piece: pieceOf[f] as number, strain: (faces[f] as Laid).flat.strain })),
    pieces,
    labels,
    marks,
    width: Math.max(0, x - gap),
    height: Math.max(0, ...boxes.map((b) => b.h)),
  };
}
