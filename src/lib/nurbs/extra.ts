/**
 * Curve tools the commands need beyond the core: telling lines and arcs from free curves,
 * biarcs, hyperbolas, fitting with a given knot vector (which is how a knot or a control point
 * is taken out), periodic curves, fairing, self-crossings, deviation, and geodesics on a surface.
 */
import {
  add,
  arc,
  averagedKnots,
  basisFuns,
  chordParams,
  closestParam,
  cross,
  curve,
  curveDomain,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  dot,
  elevateDegree,
  findSpan,
  insertKnot,
  interpolate,
  length,
  lerp,
  type NurbsCurve,
  type NurbsSurface,
  polyline,
  railFrames,
  reverseCurve,
  scale,
  solve,
  splitCurve,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  transposeSurface,
  unit,
  type Vec3,
} from './core';
import { conic, curveEndPoint, curvePlane, curveStartPoint, fromPlane, isClosedCurve, type Plane, paramAtLength, planeFrom, refineClosest, samples, subCurve, surfaceClosest, toPlane } from './more';

/** The two ends of a curve when it is straight to within a tolerance, else null. */
export function lineOf(c: NurbsCurve, tol = 1e-6): [Vec3, Vec3] | null {
  const [a, b] = [curveStartPoint(c), curveEndPoint(c)];
  const d = sub(b, a);
  const l = length(d);
  if (l < tol) return null;
  const u = scale(d, 1 / l);
  for (const { p } of samples(c, 8)) {
    const v = sub(p, a);
    if (length(sub(v, scale(u, dot(v, u)))) > tol) return null;
  }
  return [a, b];
}

export interface CircleInfo {
  readonly plane: Plane;
  readonly radius: number;
  /** Start and end angles in the plane, anticlockwise; a whole circle runs 0 to 2π. */
  readonly a0: number;
  readonly a1: number;
  readonly closed: boolean;
}

/** What circle a curve is an arc of, when it is one to within a tolerance. */
export function circleOf(c: NurbsCurve, tol = 1e-6): CircleInfo | null {
  // Three corners always lie on a circle, but a line from corner to corner does not.
  if (c.degree === 1) return null;
  const pts = samples(c, 8).map((s) => s.p);
  if (pts.length < 3 || lineOf(c, tol)) return null;
  const pl = curvePlane(c, tol);
  if (!pl) return null;
  const q = pts.map((p) => toPlane(pl, p));
  // Least squares circle through the samples (Kåsa).
  let [sx, sy, sxx, syy, sxy, sxz, syz, sz] = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of q) {
    const z = p[0] * p[0] + p[1] * p[1];
    sx += p[0];
    sy += p[1];
    sxx += p[0] * p[0];
    syy += p[1] * p[1];
    sxy += p[0] * p[1];
    sxz += p[0] * z;
    syz += p[1] * z;
    sz += z;
  }
  const n = q.length;
  let sol: number[][];
  try {
    sol = solve(
      [
        [sxx, sxy, sx],
        [sxy, syy, sy],
        [sx, sy, n],
      ],
      [[sxz], [syz], [sz]],
    );
  } catch {
    return null;
  }
  const cx = (sol[0]?.[0] as number) / 2;
  const cy = (sol[1]?.[0] as number) / 2;
  const r = Math.sqrt(Math.max(0, (sol[2]?.[0] as number) + cx * cx + cy * cy));
  if (!(r > tol) || !Number.isFinite(r)) return null;
  if (q.some((p) => Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r) > tol * Math.max(1, r))) return null;
  const centre = fromPlane(pl, [cx, cy, 0]);
  const first = pts[0] as Vec3;
  const x = unit(sub(first, centre));
  // Which way round the curve runs decides the plane's normal, so angles always grow.
  const t0 = curveTangent(c, curveDomain(c)[0]);
  let z = unit(cross(x, t0));
  if (length(cross(x, t0)) < 1e-9) z = pl.z;
  const plane = planeFrom(centre, x, cross(z, x));
  const closed = isClosedCurve(c, tol * 10);
  let sweep = 0;
  let before = 0;
  for (const p of pts.slice(1)) {
    const v = toPlane(plane, p);
    let a = Math.atan2(v[1], v[0]);
    if (a < 0) a += 2 * Math.PI;
    while (a < before - Math.PI) a += 2 * Math.PI;
    before = a;
    sweep = a;
  }
  return { plane, radius: r, a0: 0, a1: closed ? 2 * Math.PI : sweep, closed };
}

/** Two arcs that join two points smoothly, leaving the first along one direction and arriving along another. */
export function biarc(p0: Vec3, t0: Vec3, p1: Vec3, t1: Vec3, ratio = 0.5): NurbsCurve[] | null {
  const [a, b] = [unit(t0), unit(t1)];
  const v = sub(p1, p0);
  const t = add(a, b);
  // The joint lies where both arcs have the same length of tangent leg: solve for that length.
  const den = 2 * (1 - dot(a, b));
  let d: number;
  if (Math.abs(den) < 1e-12) {
    const vt = dot(v, b);
    if (Math.abs(vt) < 1e-9 * dot(v, v)) {
      // Setting out and arriving square to the way between: two half circles, one to each side.
      const span = dist(p0, p1);
      if (span < 1e-12) return null;
      const share = Math.min(1 - 1e-6, Math.max(1e-6, ratio)) * span;
      const back = scale(v, -1 / span);
      return [arc(add(p0, scale(back, -share / 2)), back, a, share / 2, 0, Math.PI), arc(add(p1, scale(back, (span - share) / 2)), back, scale(a, -1), (span - share) / 2, 0, Math.PI)];
    }
    d = dot(v, v) / (4 * vt);
  } else {
    const disc = dot(v, t) ** 2 + den * dot(v, v);
    d = (-dot(v, t) + Math.sqrt(Math.max(0, disc))) / den;
  }
  if (!(d > 1e-12)) return null;
  // Another share of the way for the first arc gives it another leg; the second's follows from both legs meeting at the joint.
  const d0 = 2 * Math.min(1 - 1e-6, Math.max(1e-6, ratio)) * d;
  const d1 = Math.abs(ratio - 0.5) < 1e-12 ? d : (dot(v, v) / 2 - d0 * dot(v, a)) / (dot(v, b) + d0 * (1 - dot(a, b)));
  if (!(d1 > 1e-12)) return null;
  const q0 = add(p0, scale(a, d0));
  const q1 = sub(p1, scale(b, d1));
  const joint = lerp(q0, q1, d0 / (d0 + d1));
  const piece = (from: Vec3, corner: Vec3, to: Vec3): NurbsCurve => {
    // A circular arc as a rational quadratic: the middle weight is the cosine of half the turn.
    const half = dist(from, to) / 2;
    const leg = dist(from, corner);
    return leg < 1e-12 ? polyline([from, to]) : curve(2, [from, corner, to], [1, Math.min(1, half / leg), 1]);
  };
  return [piece(p0, q0, joint), piece(joint, q1, p1)];
}

/** One branch of a hyperbola in a plane: x = a·cosh t, y = b·sinh t for t from −extent to extent. */
export function hyperbola(pl: Plane, a: number, b: number, extent = 1.5): NurbsCurve {
  const ch = Math.cosh(extent);
  const sh = Math.sinh(extent);
  return conic(fromPlane(pl, [a * ch, -b * sh, 0]), fromPlane(pl, [a / ch, 0, 0]), fromPlane(pl, [a * ch, b * sh, 0]), ch / (ch + 1));
}

/** The curve of a given degree and knot vector that lies nearest (least squares) to points at given parameters; the ends are kept. */
export function fitWithKnots(points: readonly Vec3[], params: readonly number[], degree: number, knots: readonly number[]): NurbsCurve {
  const n = knots.length - degree - 1;
  if (n < degree + 1) throw new Error('Too few control points would be left for that degree.');
  const m = points.length;
  const N = points.map((_, k) => {
    const row = new Array<number>(n).fill(0);
    const u = Math.min(Math.max(params[k] as number, knots[degree] as number), knots[n] as number);
    const span = findSpan(n - 1, degree, u, knots);
    basisFuns(span, u, degree, knots).forEach((v, j) => {
      row[span - degree + j] = v;
    });
    return row;
  });
  if (m <= n) {
    // Not enough points to fit: interpolate what there is.
    return interpolate(points, Math.min(degree, m - 1));
  }
  // The first and last control points are the first and last points; the rest are fitted.
  const inner = n - 2;
  const first = points[0] as Vec3;
  const last = points[m - 1] as Vec3;
  if (inner <= 0) return curve(degree, [first, last], undefined, knots);
  const A = Array.from({ length: inner }, () => new Array<number>(inner).fill(0));
  const B = Array.from({ length: inner }, () => [0, 0, 0]);
  for (let k = 1; k < m - 1; k++) {
    const row = N[k] as number[];
    const r = sub(sub(points[k] as Vec3, scale(first, row[0] as number)), scale(last, row[n - 1] as number));
    for (let i = 0; i < inner; i++) {
      const ni = row[i + 1] as number;
      if (ni === 0) continue;
      for (let j = 0; j < inner; j++) (A[i] as number[])[j] = ((A[i] as number[])[j] as number) + ni * (row[j + 1] as number);
      for (let d = 0; d < 3; d++) (B[i] as number[])[d] = ((B[i] as number[])[d] as number) + ni * (r[d] as number);
    }
  }
  // A whisper of damping keeps the system solvable where few samples fall in a span.
  for (let i = 0; i < inner; i++) (A[i] as number[])[i] = ((A[i] as number[])[i] as number) + 1e-12;
  const P = solve(A, B).map((p) => [p[0], p[1], p[2]] as Vec3);
  return curve(degree, [first, ...P, last], undefined, knots);
}

/** A curve refitted with another knot vector, to the curve it was (non-rational). */
export function refit(c: NurbsCurve, knots: readonly number[], degree = c.degree, perSpan = 12): NurbsCurve {
  const [u0, u1] = curveDomain(c);
  // Places enough for every control point: a straight line has but two of its own.
  const breaks = [...new Set(c.knots)].filter((k) => k >= u0 && k <= u1);
  const each = Math.max(perSpan, Math.ceil((3 * (knots.length - degree - 1)) / Math.max(1, breaks.length - 1)));
  const s = breaks
    .slice(1)
    .flatMap((k, i) => Array.from({ length: each }, (_, j) => (breaks[i] as number) + ((k - (breaks[i] as number)) * j) / each))
    .concat(u1)
    .map((u) => ({ u, p: curvePoint(c, u) }));
  const [k0, k1] = [knots[degree] as number, knots[knots.length - degree - 1] as number];
  return fitWithKnots(
    s.map((x) => x.p),
    s.map((x) => k0 + ((x.u - u0) / (u1 - u0 || 1)) * (k1 - k0)),
    degree,
    knots,
  );
}

/**
 * The same curve gone along at another pace: faster at one end and slower at the other, by weights
 * (a turn of the parameter by t → kt / ((k − 1)t + 1), after Lee and Lucian).
 */
export function anotherPace(c: NurbsCurve, k: number): NurbsCurve {
  if (!(k > 0) || k === 1) return c;
  const [a, b] = curveDomain(c);
  const s = c.knots.map((x) => {
    const t = (x - a) / (b - a);
    return (k * t) / ((k - 1) * t + 1);
  });
  return {
    ...c,
    knots: c.knots.map((x, i) => (x <= a && s[i] === 0 ? a : x === b ? b : a + (s[i] as number) * (b - a))),
    weights: c.weights.map((w, i) => {
      let f = w;
      for (let j = 1; j <= c.degree; j++) f *= k - (k - 1) * (s[i + j] as number);
      return f;
    }),
  };
}

/** A curve whose first knots (or last, or both) are one: it begins at its first control point then.  Its shape stays. */
export function clampEnds(c: NurbsCurve, start = true, end = true): NurbsCurve {
  const first = (x: NurbsCurve): NurbsCurve => {
    const p = x.degree;
    const u = curveDomain(x)[0];
    const full = insertKnot(x, u, p);
    const k = full.knots.findLastIndex((v) => Math.abs(v - u) < 1e-12);
    return { ...full, knots: [u, ...full.knots.slice(k - p + 1)], points: full.points.slice(k - p), weights: full.weights.slice(k - p) };
  };
  const out = start ? first(c) : c;
  return end ? reverseCurve(first(reverseCurve(out))) : out;
}

/** One curve run on into another: each keeps its pace, and the second sets out from where the first stops. */
export function runOn(a: NurbsCurve, b: NurbsCurve): NurbsCurve {
  const p = Math.max(a.degree, b.degree);
  const [f, g] = [a, b].map((c) => {
    const k = clampEnds(c.degree < p ? elevateDegree(c, p) : c);
    return k;
  }) as [NurbsCurve, NurbsCurve];
  const [end, start] = [curveDomain(f)[1], curveDomain(g)[0]];
  const by = (f.weights.at(-1) as number) / (g.weights[0] as number);
  return {
    degree: p,
    knots: [...f.knots.slice(0, -1), ...g.knots.slice(p + 1).map((k) => k - start + end)],
    points: [...f.points, ...g.points.slice(1)],
    weights: [...f.weights, ...g.weights.slice(1).map((w) => w * by)],
  };
}

/** A curve with one of its inner knots taken out (once), refitted as near to its shape as that allows. */
export function removeKnot(c: NurbsCurve, u: number): NurbsCurve {
  const [u0, u1] = curveDomain(c);
  const inner = c.knots.map((k, i) => ({ k, i })).filter(({ k, i }) => k > u0 + 1e-12 && k < u1 - 1e-12 && i > c.degree && i < c.knots.length - c.degree - 1);
  if (!inner.length) throw new Error('The curve has no inner knots to remove.');
  const nearest = inner.reduce((best, x) => (Math.abs(x.k - u) < Math.abs(best.k - u) ? x : best));
  return refit(
    c,
    c.knots.filter((_, i) => i !== nearest.i),
  );
}

/** A curve with one control point taken out, refitted. */
export function removeControlPoint(c: NurbsCurve, index: number): NurbsCurve {
  if (c.points.length <= c.degree + 1) throw new Error(`A degree ${c.degree} curve needs ${c.degree + 1} control points at least.`);
  // The knot nearest the point's own parameter (its Greville abscissa) goes with it.
  let g = 0;
  for (let j = 1; j <= c.degree; j++) g += c.knots[index + j] as number;
  return removeKnot(c, g / c.degree);
}

/**
 * A curve made smooth all the way round: its control points wrapped on an even, unclamped knot
 * vector.  An open curve is closed by it, from its last control point back to its first.
 */
export function makePeriodic(c: NurbsCurve): NurbsCurve {
  if (isPeriodic(c)) return c;
  const p = Math.max(2, c.degree);
  const pts = isClosedCurve(c, 1e-6) ? c.points.slice(0, -1) : c.points;
  if (pts.length < p + 1) throw new Error(`Too few control points: ${p + 1} are needed to close smoothly.`);
  const wrapped = [...pts, ...pts.slice(0, p)];
  return curve(
    p,
    wrapped,
    undefined,
    Array.from({ length: wrapped.length + p + 1 }, (_, i) => i - p),
  );
}

/** A surface changed as curves are: every row of its control points along u (or v) as the curve it is. */
export function alongSurface(s: NurbsSurface, v: boolean, change: (c: NurbsCurve) => NurbsCurve): NurbsSurface {
  if (v) return transposeSurface(alongSurface(transposeSurface(s), false, change));
  const columns = Array.from({ length: (s.points[0] as Vec3[]).length }, (_, j) =>
    change({ degree: s.degreeU, knots: [...s.knotsU], points: s.points.map((r) => r[j] as Vec3), weights: s.weights.map((r) => r[j] as number) }),
  );
  const [first] = columns as [NurbsCurve, ...NurbsCurve[]];
  return {
    ...s,
    degreeU: first.degree,
    knotsU: first.knots,
    points: first.points.map((_, i) => columns.map((k) => k.points[i] as Vec3)),
    weights: first.points.map((_, i) => columns.map((k) => k.weights[i] as number)),
  };
}

/** Whether a curve's knot vector is unclamped (a periodic curve). */
export const isPeriodic = (c: NurbsCurve): boolean => (c.knots[0] as number) < (c.knots[c.degree] as number) - 1e-12;

/** A curve cut off cleanly where its domain starts: full knots there, so its first control point lies on it. */
function clampStart(c: NurbsCurve): NurbsCurve {
  const p = c.degree;
  const a = c.knots[p] as number;
  if (Math.abs((c.knots[0] as number) - a) < 1e-12) return c;
  const have = c.knots.filter((x) => Math.abs(x - a) < 1e-12).length;
  const full = insertKnot(c, a, p - have);
  const at = full.knots.findIndex((x) => Math.abs(x - a) < 1e-12);
  return { degree: p, knots: [a, ...full.knots.slice(at)], points: full.points.slice(at - 1), weights: full.weights.slice(at - 1) };
}

/** The same curve with full knots at its ends, so its end control points lie on it. */
export const makeNonPeriodic = (c: NurbsCurve): NurbsCurve => reverseCurve(clampStart(reverseCurve(clampStart(c))));

/**
 * A curve as arcs and straight lines within a tolerance: split in two until a pair of arcs that
 * run on into one another follows it.  No piece is longer than `most`; none is split below `least`.
 */
export function arcsAndLines(c: NurbsCurve, tolerance: number, least = 0, most = 0): NurbsCurve[] {
  const [a0, b0] = curveDomain(c);
  // It is taken from corner to corner: an arc cannot turn one.
  const corners = [...new Set(c.knots)].filter((u) => {
    if (!(u > a0 && u < b0)) return false;
    const h = (b0 - a0) * 1e-7;
    return dot(curveTangent(c, u - h), curveTangent(c, u + h)) < 1 - 1e-6;
  });
  const stops = [a0, ...corners, b0];
  const spans = stops.slice(1).map((b, i) => [stops[i] as number, b] as [number, number]);
  const out: NurbsCurve[] = [];
  const h = (b0 - a0) * 1e-9;
  while (spans.length) {
    const [a, b] = spans.shift() as [number, number];
    const [p, q] = [curvePoint(c, a), curvePoint(c, b)];
    const l = curveLength(c, a, b);
    const at = [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((t) => curvePoint(c, a + (b - a) * t));
    const halves = [
      [a, paramAtLength(c, curveLength(c, a0, a) + l / 2)],
      [paramAtLength(c, curveLength(c, a0, a) + l / 2), b],
    ] as [number, number][];
    if (most > 0 && l > most * (1 + 1e-9)) {
      spans.unshift(...halves);
      continue;
    }
    const line = polyline([p, q]);
    const away = (list: readonly NurbsCurve[]): number => Math.max(...at.map((x) => Math.min(...list.map((k) => dist(curvePoint(k, closestParam(k, x)), x)))));
    if (dist(p, q) > 1e-12 && away([line]) <= Math.min(tolerance, 1e-6 * l)) {
      out.push(line);
      continue;
    }
    const pair = biarc(p, curveTangent(c, a + h), q, curveTangent(c, b - h));
    const enough = l / 2 <= Math.max(least, 1e-9) || out.length + spans.length > 2000;
    if (pair && (enough || away(pair) <= tolerance)) out.push(...pair);
    else if (enough) out.push(line);
    else spans.unshift(...halves);
  }
  return out;
}

/**
 * A curve with its control points evened out, none moving further than a tolerance; the ends stay,
 * and so many more control points after each of them as are told (one keeps the direction there,
 * two the bend).
 */
export function fair(c: NurbsCurve, tolerance: number, passes = 10, heldAtStart = 0, heldAtEnd = 0): NurbsCurve {
  const start = c.points;
  let pts = start.map((p) => [...p] as Vec3);
  for (let k = 0; k < passes; k++) {
    pts = pts.map((p, i) => {
      if (i <= heldAtStart || i >= pts.length - 1 - heldAtEnd) return p;
      const want = lerp(p, lerp(pts[i - 1] as Vec3, pts[i + 1] as Vec3, 0.5), 0.5);
      const from = start[i] as Vec3;
      const d = sub(want, from);
      const l = length(d);
      return l > tolerance ? add(from, scale(d, tolerance / l)) : want;
    });
  }
  return { ...c, points: pts };
}

/** Where a curve crosses itself. */
export function selfIntersections(c: NurbsCurve, tol = 1e-6): { point: Vec3; ua: number; ub: number }[] {
  const s = samples(c, 16);
  const out: { point: Vec3; ua: number; ub: number }[] = [];
  const closed = isClosedCurve(c, tol * 10);
  for (let i = 0; i + 1 < s.length; i++) {
    for (let j = i + 2; j + 1 < s.length; j++) {
      if (closed && i === 0 && j === s.length - 2) continue;
      const [a0, a1, b0, b1] = [s[i] as { u: number; p: Vec3 }, s[i + 1] as { u: number; p: Vec3 }, s[j] as { u: number; p: Vec3 }, s[j + 1] as { u: number; p: Vec3 }];
      // Closest points of the two chords.
      const d1 = sub(a1.p, a0.p);
      const d2 = sub(b1.p, b0.p);
      const r = sub(a0.p, b0.p);
      const [A, E, F, B, C] = [dot(d1, d1), dot(d2, d2), dot(d2, r), dot(d1, d2), dot(d1, r)];
      const den = A * E - B * B;
      if (Math.abs(den) < 1e-18) continue;
      const sA = (B * F - C * E) / den;
      const sB = (A * F - B * C) / den;
      if (sA < -0.05 || sA > 1.05 || sB < -0.05 || sB > 1.05) continue;
      // Refine on the curve itself.
      let ua = a0.u + (a1.u - a0.u) * sA;
      let ub = b0.u + (b1.u - b0.u) * sB;
      for (let k = 0; k < 20; k++) {
        ub = refineClosest(c, curvePoint(c, ua), ub);
        ua = refineClosest(c, curvePoint(c, ub), ua);
      }
      if (Math.abs(ua - ub) < 1e-6 * (curveDomain(c)[1] - curveDomain(c)[0])) continue;
      const [pa, pb] = [curvePoint(c, ua), curvePoint(c, ub)];
      if (dist(pa, pb) > Math.max(tol, 1e-6) * 10) continue;
      if (out.some((o) => dist(o.point, pa) < 1e-4)) continue;
      out.push({ point: lerp(pa, pb, 0.5), ua, ub });
    }
  }
  return out;
}

/** How far apart two curves run: the greatest and least distance from samples of each to the other. */
export function deviation(a: NurbsCurve, b: NurbsCurve): { max: number; min: number; maxAt: [Vec3, Vec3]; minAt: [Vec3, Vec3] } {
  let max = -1;
  let min = Number.POSITIVE_INFINITY;
  let maxAt: [Vec3, Vec3] = [curveStartPoint(a), curveStartPoint(b)];
  let minAt: [Vec3, Vec3] = maxAt;
  const scan = (from: NurbsCurve, to: NurbsCurve, flip: boolean) => {
    for (const { p } of samples(from, 12)) {
      const q = curvePoint(to, refineClosest(to, p, closestParam(to, p)));
      const d = dist(p, q);
      if (d > max) {
        max = d;
        maxAt = flip ? [q, p] : [p, q];
      }
      if (d < min) {
        min = d;
        minAt = flip ? [q, p] : [p, q];
      }
    }
  };
  scan(a, b, false);
  scan(b, a, true);
  return { max, min, maxAt, minAt };
}

/** The shortest path on a surface between two points on it, found by pulling a string tight. */
export function geodesic(s: NurbsSurface, a: Vec3, b: Vec3, count = 32): NurbsCurve {
  const [ua, va] = surfaceClosest(s, a);
  const [ub, vb] = surfaceClosest(s, b);
  let pts: Vec3[] = Array.from({ length: count + 1 }, (_, i) => surfacePoint(s, ua + ((ub - ua) * i) / count, va + ((vb - va) * i) / count));
  for (let pass = 0; pass < 200; pass++) {
    let moved = 0;
    const next = pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return p;
      const mid = lerp(pts[i - 1] as Vec3, pts[i + 1] as Vec3, 0.5);
      const [u, v] = surfaceClosest(s, mid);
      const q = surfacePoint(s, u, v);
      moved = Math.max(moved, dist(p, q));
      return q;
    });
    pts = next;
    if (moved < 1e-7) break;
  }
  return interpolate(pts, 3);
}

/** A smooth closed curve through points. */
export function closedThrough(points: readonly Vec3[], degree = 3): NurbsCurve {
  const n = points.length;
  if (n < 3) throw new Error('Three points at least.');
  // Interpolate through the points wrapped round several times and keep the middle lap, which no longer feels
  // the ends: what the ends disturb dies away by about a quarter at every point, so two dozen points each side
  // leave nothing that can be measured, and the curve meets itself smoothly.
  const each = Math.ceil(24 / n);
  const laps: Vec3[] = [];
  for (let k = 0; k < 2 * each + 1; k++) laps.push(...points);
  laps.push(points[0] as Vec3);
  const params = chordParams(laps);
  const whole = interpolate(laps, degree, params, averagedKnots(params, degree));
  const lap = subCurve(whole, params[each * n] as number, params[(each + 1) * n] as number);
  // The ends agree to rounding; make them the same point exactly.
  return { ...lap, points: [...lap.points.slice(0, -1), lap.points[0] as Vec3] };
}

/**
 * A round tube about a smooth closed curve, as one surface closed both ways (round the tube and
 * along it).  Sections are true circles set in frames that turn as little as they can; whatever
 * turn is left over after a lap is spread evenly along the curve, so the tube meets itself.
 */
export function closedTube(rail: NurbsCurve, radius: number, sections = 0): NurbsSurface {
  const n = sections || Math.max(32, Math.min(240, 6 * (rail.points.length - rail.degree)));
  const frames = railFrames(rail, n + 1);
  const first = frames[0] as (typeof frames)[number];
  const end = frames[n] as (typeof frames)[number];
  const twist = Math.atan2(dot(first.normal, end.binormal), dot(first.normal, end.normal));
  const ring = arc([0, 0, 0], [1, 0, 0], [0, 1, 0], radius, 0, 2 * Math.PI);
  const m = ring.points.length;
  // The sections' control points, one list along the rail for each control point of the circle.
  const columns: Vec3[][] = Array.from({ length: m }, () => []);
  for (let i = 0; i < n; i++) {
    const f = frames[i] as (typeof frames)[number];
    const a = (twist * i) / n;
    const x = add(scale(f.normal, Math.cos(a)), scale(f.binormal, Math.sin(a)));
    const y = cross(f.tangent, x);
    ring.points.forEach((p, j) => {
      (columns[j] as Vec3[]).push(add(f.origin, add(scale(x, p[0]), scale(y, p[1]))));
    });
  }
  let knotsV: readonly number[] = [];
  const points: Vec3[][] = [];
  for (const column of columns) {
    const c = makeNonPeriodic(periodicThrough(column));
    knotsV = c.knots;
    points.push([...c.points.slice(0, -1), c.points[0] as Vec3]);
  }
  return { degreeU: ring.degree, degreeV: 3, knotsU: ring.knots, knotsV, points, weights: ring.weights.map((w) => new Array((points[0] as Vec3[]).length).fill(w)) };
}

/** The periodic cubic curve through points evenly spaced in its parameter: at whole numbers it passes through each in turn. */
export function periodicThrough(points: readonly Vec3[]): NurbsCurve {
  const n = points.length;
  if (n < 4) throw new Error('Four points at least.');
  // Each point is (Q[i-1] + 4 Q[i] + Q[i+1]) / 6 of the control points: a cyclic system, solved by sweeping (it converges fast, the middle term being so heavy).
  const q = points.map((p) => [...p] as Vec3);
  for (let pass = 0; pass < 60; pass++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const before = q[(i + n - 1) % n] as Vec3;
      const after = q[(i + 1) % n] as Vec3;
      const p = points[i] as Vec3;
      const next: Vec3 = [(6 * p[0] - before[0] - after[0]) / 4, (6 * p[1] - before[1] - after[1]) / 4, (6 * p[2] - before[2] - after[2]) / 4];
      moved = Math.max(moved, dist(next, q[i] as Vec3));
      q[i] = next;
    }
    if (moved < 1e-13) break;
  }
  const wrapped = [q[n - 1] as Vec3, ...q, q[0] as Vec3, q[1] as Vec3];
  return curve(
    3,
    wrapped,
    undefined,
    Array.from({ length: wrapped.length + 4 }, (_, i) => i - 3),
  );
}

/** Curves through rows of points at one pace, so that they share their knots; each closed smoothly when asked. */
function linesThrough(rows: readonly (readonly Vec3[])[], pace: readonly (readonly Vec3[])[], degree: number, closed: boolean): NurbsCurve[] {
  // Closed ones go round several times, and the lap in the middle is kept: it no longer feels the ends.
  const n = (rows[0] as readonly Vec3[]).length;
  const more = closed ? Math.max(12, 2 * n) : 0;
  const wound = (r: readonly Vec3[]): Vec3[] => (closed ? Array.from({ length: n + 2 * more + 1 }, (_, i) => r[(((i - more) % n) + n) % n] as Vec3) : [...r]);
  // How far apart they lie, taken from all rows together.
  const steps = new Array<number>(wound(pace[0] as Vec3[]).length - 1).fill(0);
  for (const r of pace) {
    const w = wound(r);
    const all = w.slice(1).map((p, i) => dist(p, w[i] as Vec3));
    const whole = all.reduce((x, y) => x + y, 0) || 1;
    for (const [i, d] of all.entries()) steps[i] = (steps[i] as number) + d / whole;
  }
  const t = [0];
  for (const d of steps) t.push((t.at(-1) as number) + Math.max(1e-12, d));
  const end = t.at(-1) as number;
  const at = t.map((x) => x / end);
  return rows.map((r) => {
    const c = interpolate(wound(r), degree, at);
    if (!closed) return c;
    const [from, to] = [at[more] as number, at[more + n] as number];
    const after = splitCurve(c, from)[1] as NurbsCurve;
    return splitCurve(after, to)[0] as NurbsCurve;
  });
}
/** A surface through a grid of points (rows along v, one after another along u); closed smoothly either way when asked. */
export function surfaceThroughGrid(grid: readonly (readonly Vec3[])[], degreeU: number, degreeV: number, closedU: boolean, closedV: boolean): NurbsSurface {
  const along = linesThrough(grid, grid, degreeV, closedV);
  const first = along[0] as NurbsCurve;
  const columns = first.points.map((_, j) => along.map((c) => c.points[j] as Vec3));
  const across = linesThrough(
    columns,
    (grid[0] as readonly Vec3[]).map((_, j) => grid.map((r) => r[j] as Vec3)),
    degreeU,
    closedU,
  );
  const own = across[0] as NurbsCurve;
  const points = own.points.map((_, i) => across.map((c) => c.points[i] as Vec3));
  return { degreeU: own.degree, degreeV: first.degree, knotsU: own.knots, knotsV: first.knots, points, weights: points.map((r) => r.map(() => 1)) };
}
/** A curve through places on a surface (in shares of its parameters) that stays on it within a tolerance; closed smoothly when asked. */
export function curveLaidOn(s: NurbsSurface, uv: readonly (readonly [number, number])[], tolerance: number, closed = false): NurbsCurve {
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
  const flat = uv.map(([u, v]): Vec3 => [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v, 0]);
  const on = (p: Vec3): Vec3 => surfacePoint(s, Math.max(u0, Math.min(u1, p[0])), Math.max(v0, Math.min(v1, p[1])));
  if (flat.length < 2) throw new Error('Two points at least are needed.');
  const way = closed ? closedThrough(flat) : interpolate(flat, 3);
  const [a, b] = curveDomain(way);
  const spans = closed ? flat.length : flat.length - 1;
  let made: NurbsCurve | null = null;
  for (let k = 1; k <= 64; k *= 2) {
    const count = spans * k;
    // (The places told stay among those it goes through: evenly between them.)
    const stops = closed ? Array.from({ length: spans + 1 }, (_, i) => (i === spans ? b : closestParam(way, flat[i] as Vec3))) : [a, ...flat.slice(1, -1).map((p) => closestParam(way, p)), b];
    const at = stops.slice(1).flatMap((t, i) => Array.from({ length: k }, (_, j) => (stops[i] as number) + (((t as number) - (stops[i] as number)) * j) / k));
    const p = at.map((t) => on(curvePoint(way, t)));
    made = closed ? closedThrough(p) : interpolate([...p, on(curvePoint(way, b))], 3);
    const off = Array.from({ length: count * 3 }, (_, i) =>
      curvePoint(made as NurbsCurve, curveDomain(made as NurbsCurve)[0] + ((curveDomain(made as NurbsCurve)[1] - curveDomain(made as NurbsCurve)[0]) * (i + 0.5)) / (count * 3)),
    );
    if (off.every((q) => dist(surfacePoint(s, ...surfaceClosest(s, q)), q) <= tolerance)) break;
  }
  return made as NurbsCurve;
}
