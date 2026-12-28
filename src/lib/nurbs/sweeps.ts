/**
 * Sweeps through any number of cross-sections: along one rail (Sweep1) and between two (Sweep2).
 * Each section counts where it stands on the rail; between them the shape goes smoothly from one
 * to the next.
 */
import {
  add,
  closestParam,
  compatible,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  divideByLength,
  dot,
  length,
  loft,
  type NurbsCurve,
  type NurbsSurface,
  perpendicular,
  reverseCurve,
  scale,
  sub,
  unit,
  type Vec3,
} from './core';
import { isClosedCurve, paramAtLength, samples, seam } from './more';

interface Frame {
  readonly o: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
}
const turned = (v: Vec3, z: Vec3, a: number): Vec3 => add(scale(v, Math.cos(a)), scale(cross(z, v), Math.sin(a)));

/** Frames square to a curve that turn as little as they can from one parameter to the next; or, with a way up, like a road: level however the curve climbs and bends. */
export function framesAlong(c: NurbsCurve, us: readonly number[], closed = false, up?: Vec3): Frame[] {
  if (up) {
    let was: Vec3 | null = null;
    return us.map((u) => {
      const [o, z] = [curvePoint(c, u), curveTangent(c, u)];
      const level = cross(up, z);
      // Straight up there is no level: it stays as it was.
      const x: Vec3 = length(level) > 1e-6 ? unit(level) : was ? unit(sub(was, scale(z, dot(was, z)))) : perpendicular(z);
      was = x;
      return { o, x, y: cross(z, x), z };
    });
  }
  const out: Frame[] = [];
  for (const u of us) {
    const [o, z] = [curvePoint(c, u), curveTangent(c, u)];
    const was = out.at(-1);
    let x: Vec3;
    if (!was) x = perpendicular(z);
    else {
      // Turned over in two mirrors (Wang, Jüttler, Zheng and Liu: double reflection).
      const v1 = sub(o, was.o);
      const c1 = dot(v1, v1);
      const r = c1 < 1e-24 ? was.x : sub(was.x, scale(v1, (2 / c1) * dot(v1, was.x)));
      const t = c1 < 1e-24 ? was.z : sub(was.z, scale(v1, (2 / c1) * dot(v1, was.z)));
      const v2 = sub(z, t);
      const c2 = dot(v2, v2);
      x = c2 < 1e-24 ? r : sub(r, scale(v2, (2 / c2) * dot(v2, r)));
      x = unit(sub(x, scale(z, dot(x, z))));
    }
    out.push({ o, x, y: cross(z, x), z });
  }
  const [first, last] = [out[0], out.at(-1)];
  if (closed && first && last && out.length > 2) {
    // Round a closed curve the last frame is to be the first again: the twist is spread over the way.
    const twist = Math.atan2(dot(cross(last.x, first.x), last.z), dot(last.x, first.x));
    const l = us.map((u) => curveLength(c, us[0] as number, u));
    const whole = l.at(-1) || 1;
    return out.map((f, i) => {
      const x = turned(f.x, f.z, (twist * (l[i] as number)) / whole);
      return { ...f, x, y: cross(f.z, x) };
    });
  }
  return out;
}

/** Values given at some places, at a place between them: smooth through each, and never beyond its neighbours. */
function between(at: readonly number[], v: readonly (readonly number[])[], t: number): number[] {
  const n = at.length;
  const first = v[0] as readonly number[];
  if (n === 1 || t <= (at[0] as number)) return [...first];
  if (t >= (at[n - 1] as number)) return [...(v[n - 1] as readonly number[])];
  let i = 0;
  while (i + 2 < n && t > (at[i + 1] as number)) i++;
  const h = (k: number) => (at[k + 1] as number) - (at[k] as number);
  const s = (t - (at[i] as number)) / h(i);
  return first.map((_, k) => {
    const y = (j: number) => (v[j] as readonly number[])[k] as number;
    const slope = (j: number) => (y(j + 1) - y(j)) / h(j);
    if (n === 2) return y(i) + (y(i + 1) - y(i)) * s;
    // The slope at a section is a mean of those beside it (Fritsch and Butland), level where they disagree.
    const m = (j: number): number => {
      if (j === 0) return slope(0);
      if (j === n - 1) return slope(n - 2);
      const [a, b] = [slope(j - 1), slope(j)];
      if (a * b <= 0) return 0;
      const [w1, w2] = [2 * h(j) + h(j - 1), h(j) + 2 * h(j - 1)];
      return (w1 + w2) / (w1 / a + w2 / b);
    };
    const [s2, s3] = [s * s, s * s * s];
    return (2 * s3 - 3 * s2 + 1) * y(i) + (s3 - 2 * s2 + s) * h(i) * m(i) + (-2 * s3 + 3 * s2) * y(i + 1) + (s3 - s2) * h(i) * m(i + 1);
  });
}

/** Where along a rail a section stands: at the rail's point nearest it, as a length from the rail's start. */
function standsAt(rail: NurbsCurve, section: NurbsCurve): number {
  let best = { d: Infinity, u: 0 };
  for (const { p } of samples(section, 4)) {
    const u = closestParam(rail, p);
    const d = dist(curvePoint(rail, u), p);
    if (d < best.d - 1e-9) best = { d, u };
  }
  return curveLength(rail, curveDomain(rail)[0], best.u);
}

type Local = (p: Vec3) => Vec3;
/** Sections in the terms of the places they stand at, running the same way round and beginning at the same side. */
function alike(sections: readonly NurbsCurve[], local: readonly Local[]): NurbsCurve[] {
  const flat = sections.map((c, i): NurbsCurve => ({ ...c, points: c.points.map((p) => (local[i] as Local)([...p] as Vec3)) }));
  const out: NurbsCurve[] = [];
  for (const c of flat) {
    const was = out.at(-1);
    if (!was) {
      out.push(c);
      continue;
    }
    const closed = isClosedCurve(c) && isClosedCurve(was);
    const at = (k: NurbsCurve): Vec3[] => divideByLength(k, 12).map((u) => curvePoint(k, u));
    const middle = (p: readonly Vec3[]): Vec3 =>
      scale(
        p.slice(1).reduce((s, q) => add(s, q), [0, 0, 0] as Vec3),
        1 / 12,
      );
    const [target, centre] = [at(was), middle(at(was))];
    let best = c;
    let least = Infinity;
    for (const way of [c, reverseCurve(c)]) {
      const [a, b] = curveDomain(way);
      // A closed section may begin anywhere: at whichever of 24 places lies best.
      for (const u of closed ? divideByLength(way, 24).slice(0, -1) : [a]) {
        const k = closed && u > a + 1e-9 * (b - a) ? seam(way, u) : way;
        const p = at(k);
        const mid = middle(p);
        const d = p.reduce((s, q, i) => s + dist(sub(q, mid), sub(target[i] as Vec3, centre)) ** 2, 0);
        // The way it was drawn is kept unless another is better by some margin.
        if (d < least * 0.98 - 1e-12) [best, least] = [k, d];
      }
    }
    out.push(best);
  }
  return compatible(out);
}
const placesOf = (rail: NurbsCurve, count: number, at: readonly number[]): number[] => {
  const l = curveLength(rail);
  const all = [...Array.from({ length: count }, (_, i) => (l * i) / (count - 1)), ...at.filter((s) => s > 1e-6 * l && s < l * (1 - 1e-6))].sort((a, b) => a - b);
  return all
    .filter((s, i) => i === 0 || i === all.length - 1 || s - (all[i - 1] as number) > (l / count) * 0.25 || at.includes(s))
    .filter((s, i, list) => at.includes(s) || !list.some((q, k) => k !== i && at.includes(q) && Math.abs(q - s) < (l / count) * 0.25) || i === 0 || i === list.length - 1);
};
const railCount = (...rails: NurbsCurve[]): number => Math.max(6, Math.min(48, Math.max(...rails.map((r) => r.points.length)) * 4));

/** Sections carried along a rail (Sweep1), turning with it as little as they can, or staying level (`up`).  Round a closed rail the surface closes too. */
export function sweepAlong(rail: NurbsCurve, sections: readonly NurbsCurve[], count = railCount(rail), up?: Vec3): NurbsSurface {
  if (!sections.length) throw new Error('A cross-section is needed.');
  const round = isClosedCurve(rail);
  const placed = sections.map((c) => ({ c, s: standsAt(rail, c) })).sort((a, b) => a.s - b.s);
  const l = curveLength(rail);
  // Two sections at one place cannot both be met.
  for (let i = 1; i < placed.length; i++) if ((placed[i]?.s as number) - (placed[i - 1]?.s as number) < 1e-6 * l) throw new Error('Two cross-sections stand at the same place on the rail.');
  let at = placed.map((p) => p.s);
  const where = placesOf(rail, count, at);
  const us = where.map((s) => paramAtLength(rail, s));
  const frames = framesAlong(rail, us, round, up);
  const frameAt = (s: number): Frame => frames[where.reduce((b, w, i) => (Math.abs(w - s) < Math.abs((where[b] as number) - s) ? i : b), 0)] as Frame;
  const local = at.map((s): Local => {
    const f = frameAt(s);
    return (p) => {
      const d = sub(p, f.o);
      return [dot(d, f.x), dot(d, f.y), dot(d, f.z)];
    };
  });
  let shapes = alike(
    placed.map((p) => p.c),
    local,
  );
  if (round && shapes.length > 1) {
    // On from the last section the way leads back to the first.
    [at, shapes] = [
      [(at.at(-1) as number) - l, ...at, (at[0] as number) + l],
      [shapes.at(-1) as NurbsCurve, ...shapes, shapes[0] as NurbsCurve],
    ];
  }
  const numbers = shapes.map((c) => c.points.flatMap((p, i) => [...p, c.weights[i] as number]));
  const first = shapes[0] as NurbsCurve;
  const copies = frames.map((f, i): NurbsCurve => {
    const v = between(at, numbers, where[i] as number);
    const p = first.points.map((_, k): Vec3 => add(f.o, add(add(scale(f.x, v[4 * k] as number), scale(f.y, v[4 * k + 1] as number)), scale(f.z, v[4 * k + 2] as number))));
    return { ...first, points: p, weights: first.points.map((_, k) => v[4 * k + 3] as number) };
  });
  if (round) copies[copies.length - 1] = copies[0] as NurbsCurve;
  return loft(copies, 3);
}

/**
 * Sections carried between two rails (Sweep2), stretched to reach from one to the other.  With
 * `height` kept they are stretched across only, and stay as high as they were drawn.
 */
export function sweepBetween(railA: NurbsCurve, railB: NurbsCurve, sections: readonly NurbsCurve[], height = false, count = Math.max(24, railCount(railA, railB))): NurbsSurface {
  if (!sections.length) throw new Error('A cross-section is needed.');
  const ends = (c: NurbsCurve) => curveDomain(c).map((u) => curvePoint(c, u)) as [Vec3, Vec3];
  // The second rail runs the way of the first.
  const [a0, a1] = ends(railA);
  const [b0, b1] = ends(railB);
  const other = !isClosedCurve(railA) && dist(a0, b0) + dist(a1, b1) > dist(a0, b1) + dist(a1, b0) + 1e-9 ? reverseCurve(railB) : railB;
  const [la, lb] = [curveLength(railA), curveLength(other)];
  const spot = (s: number): { a: Vec3; x: Vec3; y: Vec3; z: Vec3; l: number } => {
    const ua = paramAtLength(railA, s * la);
    const [a, b] = [curvePoint(railA, ua), curvePoint(other, paramAtLength(other, s * lb))];
    const span = sub(b, a);
    const l = length(span);
    if (l < 1e-9) throw new Error('The two rails meet: a section cannot be stretched between them there.');
    const x = scale(span, 1 / l);
    const side = cross(curveTangent(railA, ua), span);
    const z = length(side) < 1e-9 * l ? perpendicular(x) : unit(side);
    return { a, x, y: cross(z, x), z, l };
  };
  const placed = sections
    .map((c) => {
      const [p, q] = ends(c);
      if (dist(p, q) < 1e-12) throw new Error('The cross-sections must run from one rail to the other.');
      const near = (r: NurbsCurve, k: Vec3) => dist(curvePoint(r, closestParam(r, k)), k);
      // Drawn from the second rail to the first, it is turned round.
      const k = near(railA, q) + near(other, p) < near(railA, p) + near(other, q) - 1e-9 ? reverseCurve(c) : c;
      return { c: k, s: curveLength(railA, curveDomain(railA)[0], closestParam(railA, ends(k)[0])) / la };
    })
    .sort((a, b) => a.s - b.s);
  for (let i = 1; i < placed.length; i++) if ((placed[i]?.s as number) - (placed[i - 1]?.s as number) < 1e-6) throw new Error('Two cross-sections stand at the same place on the rails.');
  const round = isClosedCurve(railA) && isClosedCurve(other);
  let at = placed.map((p) => p.s);
  const local = placed.map(({ c, s }): Local => {
    // In the terms of its own two ends, so that it lands on the rails wherever it goes.
    const [p, q] = ends(c);
    const f = spot(s);
    const span = sub(q, p);
    const l = length(span);
    const x = scale(span, 1 / l);
    const z0 = sub(f.z, scale(x, dot(f.z, x)));
    const z = length(z0) < 1e-9 ? perpendicular(x) : unit(z0);
    const y = cross(z, x);
    const k = height ? 1 : 1 / l;
    return (v) => {
      const d = sub(v, p);
      return [dot(d, x) / l, dot(d, y) * k, dot(d, z) * k];
    };
  });
  let shapes = compatible(placed.map(({ c }, i) => ({ ...c, points: c.points.map((p) => (local[i] as Local)([...p] as Vec3)) })));
  if (round && shapes.length > 1)
    [at, shapes] = [
      [(at.at(-1) as number) - 1, ...at, (at[0] as number) + 1],
      [shapes.at(-1) as NurbsCurve, ...shapes, shapes[0] as NurbsCurve],
    ];
  const numbers = shapes.map((c) => c.points.flatMap((p, i) => [...p, c.weights[i] as number]));
  const first = shapes[0] as NurbsCurve;
  const where = placesOf(
    railA,
    count,
    at.map((s) => s * la),
  ).map((s) => s / la);
  const copies = where.map((s): NurbsCurve => {
    const f = spot(Math.min(1, s));
    const v = between(at, numbers, s);
    const k = height ? 1 : f.l;
    return {
      ...first,
      points: first.points.map((_, i): Vec3 => add(f.a, add(add(scale(f.x, (v[4 * i] as number) * f.l), scale(f.y, (v[4 * i + 1] as number) * k)), scale(f.z, (v[4 * i + 2] as number) * k)))),
      weights: first.points.map((_, i) => v[4 * i + 3] as number),
    };
  });
  if (round) copies[copies.length - 1] = copies[0] as NurbsCurve;
  return loft(copies, 3);
}
