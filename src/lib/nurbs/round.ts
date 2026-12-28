/**
 * Whether a surface is a piece of a plane, a ball, a cylinder, a cone or a ring, whatever it was
 * made with: found from its points and normals, and true to a tolerance at every one of them.
 */
import { add, cross, dist, dot, length, type NurbsSurface, scale, sub, surfaceDerivs, surfaceDomainU, surfaceDomainV, unit, type Vec3 } from './core';
import { type Plane, planeFromNormal } from './more';

export type Round =
  | { readonly kind: 'plane'; readonly plane: Plane }
  | { readonly kind: 'sphere'; readonly plane: Plane; readonly radius: number }
  /** The plane stands at its foot, z along the axis. */
  | { readonly kind: 'cylinder'; readonly plane: Plane; readonly radius: number; readonly height: number }
  /** The plane stands at the apex, z along the axis towards the foot; the radius is that of the foot. */
  | { readonly kind: 'cone'; readonly plane: Plane; readonly radius: number; readonly height: number }
  | { readonly kind: 'torus'; readonly plane: Plane; readonly major: number; readonly minor: number };

/** The eigenvectors of a symmetric matrix, each with its value, the least first or in the order they stand (Jacobi's turns). */
export function eigen(given: readonly (readonly number[])[], sorted = true): { value: number; vector: number[] }[] {
  const n = given.length;
  const a = given.map((r) => [...r]);
  const v = given.map((_, i) => given.map((_r, j) => (i === j ? 1 : 0)));
  for (let turn = 0; turn < 100; turn++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += ((a[p] as number[])[q] as number) ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        const [ap, aq] = [a[p] as number[], a[q] as number[]];
        const x = ap[q] as number;
        if (Math.abs(x) < 1e-300) continue;
        const theta = ((aq[q] as number) - (ap[p] as number)) / (2 * x);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const row = a[k] as number[];
          const [kp, kq] = [row[p] as number, row[q] as number];
          row[p] = c * kp - s * kq;
          row[q] = s * kp + c * kq;
        }
        for (let k = 0; k < n; k++) {
          const [pk, qk] = [ap[k] as number, aq[k] as number];
          ap[k] = c * pk - s * qk;
          aq[k] = s * pk + c * qk;
        }
        for (let k = 0; k < n; k++) {
          const row = v[k] as number[];
          const [kp, kq] = [row[p] as number, row[q] as number];
          row[p] = c * kp - s * kq;
          row[q] = s * kp + c * kq;
        }
      }
  }
  const all = a.map((row, i) => ({ value: row[i] as number, vector: v.map((r) => r[i] as number) }));
  return sorted ? all.sort((x, y) => x.value - y.value) : all;
}
/** What of a set of linear conditions Σ (row · x − b)² is least at. */
export function solveLeast(rows: readonly (readonly number[])[], b: readonly number[]): number[] | null {
  const n = (rows[0] as readonly number[]).length;
  const m = Array.from({ length: n }, (_, i) => [
    ...Array.from({ length: n }, (_v, j) => rows.reduce((s, r) => s + (r[i] as number) * (r[j] as number), 0)),
    rows.reduce((s, r, k) => s + (r[i] as number) * (b[k] as number), 0),
  ]);
  const most = Math.max(...m.flatMap((r, i) => [Math.abs(r[i] as number)]), 1e-300);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs((m[k] as number[])[i] as number) > Math.abs((m[p] as number[])[i] as number)) p = k;
    if (Math.abs((m[p] as number[])[i] as number) < most * 1e-13) return null;
    [m[i], m[p]] = [m[p] as number[], m[i] as number[]];
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const f = ((m[k] as number[])[i] as number) / ((m[i] as number[])[i] as number);
      for (let j = i; j <= n; j++) (m[k] as number[])[j] = ((m[k] as number[])[j] as number) - f * ((m[i] as number[])[j] as number);
    }
  }
  return m.map((r, i) => (r[n] as number) / (r[i] as number));
}
/** The circle nearest a set of points of a plane: its middle and radius. */
function circleOf2(points: readonly (readonly [number, number])[]): { x: number; y: number; r: number } | null {
  const s = solveLeast(
    points.map(([x, y]) => [x, y, 1]),
    points.map(([x, y]) => x * x + y * y),
  );
  if (!s) return null;
  const [x, y] = [(s[0] as number) / 2, (s[1] as number) / 2];
  const r = Math.sqrt(Math.max(0, (s[2] as number) + x * x + y * y));
  return { x, y, r };
}

export function roundOf(s: NurbsSurface, tolerance = 1e-4): Round | null {
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
  const points: Vec3[] = [];
  const normals: Vec3[] = [];
  const on: Vec3[] = [];
  for (let i = 0; i <= 12; i++)
    for (let j = 0; j <= 12; j++) {
      const [p, su, sv] = surfaceDerivs(s, u0 + ((u1 - u0) * i) / 12, v0 + ((v1 - v0) * j) / 12);
      points.push(p);
      const n = cross(su, sv);
      // The pole of a ball has no normal of its own.
      if (length(n) > 1e-12 * Math.max(1, length(su) * length(sv))) {
        normals.push(unit(n));
        on.push(p);
      }
    }
  if (normals.length < 20) return null;
  const size = Math.max(...points.map((p) => dist(p, points[0] as Vec3)));
  if (!(size > 0)) return null;
  const tol = Math.max(tolerance, size * 1e-9);
  const lying = (test: (p: Vec3) => number): boolean => points.every((p) => Math.abs(test(p)) <= tol);

  /* A plane: every normal the same way. */
  const middle = scale(
    points.reduce<Vec3>((q, p) => add(q, p), [0, 0, 0]),
    1 / points.length,
  );
  const first = normals[0] as Vec3;
  if (normals.every((n) => Math.abs(dot(n, first)) > 1 - 1e-6) && lying((p) => dot(sub(p, middle), first))) return { kind: 'plane', plane: planeFromNormal(middle, first) };

  /* A ball: the middle all points are as far from. */
  const ball = solveLeast(
    points.map((p) => [...p, 1]),
    points.map((p) => dot(p, p)),
  );
  if (ball) {
    const centre: Vec3 = [(ball[0] as number) / 2, (ball[1] as number) / 2, (ball[2] as number) / 2];
    const radius = Math.sqrt(Math.max(0, (ball[3] as number) + dot(centre, centre)));
    if (radius > tol && radius < size * 1e4 && lying((p) => dist(p, centre) - radius)) return { kind: 'sphere', plane: planeFromNormal(centre, [0, 0, 1]), radius };
  }

  const spread = (list: readonly (readonly number[])[]): number[][] => {
    const n = (list[0] as readonly number[]).length;
    return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_v, j) => list.reduce((q, r) => q + (r[i] as number) * (r[j] as number), 0) / list.length));
  };
  const along = (o: Vec3, a: Vec3): { low: number; high: number } => {
    const h = points.map((p) => dot(sub(p, o), a));
    return { low: Math.min(...h), high: Math.max(...h) };
  };

  /* A cylinder: one direction square to every normal. */
  const square = eigen(spread(normals))[0] as { value: number; vector: number[] };
  if (square.value < 1e-8) {
    const axis = unit(square.vector as unknown as Vec3);
    const pl = planeFromNormal(middle, axis);
    const c = circleOf2(points.map((p) => [dot(sub(p, middle), pl.x), dot(sub(p, middle), pl.y)]));
    if (c && c.r < size * 1e4) {
      const o = add(add(middle, scale(pl.x, c.x)), scale(pl.y, c.y));
      if (lying((p) => length(sub(sub(p, o), scale(axis, dot(sub(p, o), axis)))) - c.r)) {
        const { low, high } = along(o, axis);
        return { kind: 'cylinder', plane: { ...planeFromNormal(add(o, scale(axis, low)), axis) }, radius: c.r, height: high - low };
      }
    }
  }

  /* A cone: every normal leans the same way from the axis, and every plane touching it goes through its apex. */
  const mean = scale(
    normals.reduce<Vec3>((q, n) => add(q, n), [0, 0, 0]),
    1 / normals.length,
  );
  const lean = eigen(spread(normals.map((n) => sub(n, mean))))[0] as { value: number; vector: number[] };
  const apex = solveLeast(
    normals.map((n) => [...n]),
    normals.map((n, i) => dot(n, on[i] as Vec3)),
  );
  if (lean.value < 1e-8 && apex) {
    let axis = unit(lean.vector as unknown as Vec3);
    const tip = apex as unknown as Vec3;
    if (along(tip, axis).high < -along(tip, axis).low) axis = scale(axis, -1);
    const { high } = along(tip, axis);
    const far = points.find((p) => dot(sub(p, tip), axis) > high * 0.5) as Vec3 | undefined;
    if (far && high < size * 1e4) {
      const h = dot(sub(far, tip), axis);
      const slope = length(sub(sub(far, tip), scale(axis, h))) / h;
      const cos = 1 / Math.sqrt(1 + slope * slope);
      if (
        slope > 1e-9 &&
        lying((p) => {
          const k = dot(sub(p, tip), axis);
          return (length(sub(sub(p, tip), scale(axis, k))) - Math.abs(k) * slope) * cos;
        })
      )
        return { kind: 'cone', plane: planeFromNormal(tip, axis), radius: high * slope, height: high };
    }
  }

  /* A ring: every normal, drawn out, meets one axis; seen round that axis the points lie on a circle. */
  const about = scale(middle, 1);
  const lines = normals.map((n, i) => [...scale(cross(sub(on[i] as Vec3, about), n), 1 / size), ...n]);
  const meets = eigen(spread(lines))[0] as { value: number; vector: number[] };
  const way = meets.vector.slice(0, 3) as unknown as Vec3;
  if (meets.value < 1e-8 && length(way) > 1e-6) {
    const axis = unit(way);
    const moment = scale(meets.vector.slice(3) as unknown as Vec3, size / length(way));
    const o = add(about, cross(axis, moment));
    const turned = points.map((p): [number, number] => {
      const h = dot(sub(p, o), axis);
      return [length(sub(sub(p, o), scale(axis, h))), h];
    });
    const c = circleOf2(turned);
    if (c && c.r > tol && c.r < size * 1e4 && Math.abs(c.x) > tol && turned.every(([r, h]) => Math.abs(Math.hypot(r - c.x, h - c.y) - c.r) <= tol))
      return { kind: 'torus', plane: planeFromNormal(add(o, scale(axis, c.y)), axis), major: Math.abs(c.x), minor: c.r };
  }
  return null;
}
