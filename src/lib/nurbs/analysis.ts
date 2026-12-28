/**
 * Surface analysis for NURBS Studio's viewports: curvature (Gaussian, mean, least and greatest
 * radius) and draft angle as false colours.  NURBS surfaces are measured exactly at each point;
 * polysurfaces, meshes and SubD from the shape of their triangles (after Meyer and others' discrete
 * operators).
 */
import { cross, dot, length, type NurbsSurface, scale, sub, surfaceDomainU, surfaceDomainV, unit, type Vec3 } from './core';
import { surfaceCurvature } from './more';

export type CurvatureKind = 'Gaussian' | 'Mean' | 'MinRadius' | 'MaxRadius';

/** Blue through green to red, as analysis colours usually run. */
export function ramp(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  const stops: [number, number, number][] = [
    [0.05, 0.2, 0.85],
    [0.0, 0.75, 0.9],
    [0.15, 0.75, 0.2],
    [0.95, 0.85, 0.1],
    [0.9, 0.12, 0.1],
  ];
  const f = x * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  const [a, b] = [stops[i] as [number, number, number], stops[i + 1] as [number, number, number]];
  const k = f - i;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** A range that leaves out the few most extreme values, so one spike does not flatten the colours. */
export function autoRange(values: ArrayLike<number>): [number, number] {
  const v = Array.from(values)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!v.length) return [0, 1];
  const lo = v[Math.floor(v.length * 0.02)] as number;
  const hi = v[Math.min(v.length - 1, Math.floor(v.length * 0.98))] as number;
  if (hi - lo < 1e-12) return [lo - Math.max(1e-6, Math.abs(lo) * 0.5), hi + Math.max(1e-6, Math.abs(hi) * 0.5)];
  return [lo, hi];
}

export function colours(values: ArrayLike<number>, lo: number, hi: number): Float32Array {
  const out = new Float32Array(values.length * 3);
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    const c = Number.isFinite(v) ? ramp((v - lo) / (hi - lo || 1)) : ([0.6, 0.6, 0.6] as [number, number, number]);
    out.set(c, i * 3);
  }
  return out;
}

const pick = (kind: CurvatureKind, gauss: number, mean: number): number => {
  if (kind === 'Gaussian') return gauss;
  if (kind === 'Mean') return mean;
  const root = Math.sqrt(Math.max(0, mean * mean - gauss));
  const k1 = Math.abs(mean + root);
  const k2 = Math.abs(mean - root);
  // The least radius goes with the greatest curvature.
  const k = kind === 'MinRadius' ? Math.max(k1, k2) : Math.min(k1, k2);
  return k > 1e-12 ? 1 / k : Number.POSITIVE_INFINITY;
};

/** A grid of triangles over a NURBS surface with its exact curvature at every corner. */
export function surfaceCurvatureMesh(s: NurbsSurface, kind: CurvatureKind, n = 64): { positions: Float32Array; normals: Float32Array; indices: Uint32Array; values: Float32Array } {
  const [u0, u1] = surfaceDomainU(s);
  const [v0, v1] = surfaceDomainV(s);
  const positions = new Float32Array((n + 1) * (n + 1) * 3);
  const normals = new Float32Array((n + 1) * (n + 1) * 3);
  const values = new Float32Array((n + 1) * (n + 1));
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const k = surfaceCurvature(s, u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * j) / n);
      const o = i * (n + 1) + j;
      positions.set(k.point, o * 3);
      normals.set(k.normal, o * 3);
      values[o] = pick(kind, k.gauss, k.mean);
    }
  const indices = new Uint32Array(n * n * 6);
  let at = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = i * (n + 1) + j;
      const b = a + n + 1;
      indices.set([a, b, a + 1, a + 1, b, b + 1], at);
      at += 6;
    }
  return { positions, normals, indices, values };
}

/** Curvature at each vertex of a triangle mesh, from the angles and cotangents round it. */
export function meshCurvature(positions: ArrayLike<number>, indices: ArrayLike<number>, kind: CurvatureKind): Float32Array {
  const n = positions.length / 3;
  // Vertices in the same place count as one, so the faces of a polysurface meet.
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < positions.length; i++) {
    lo = Math.min(lo, positions[i] as number);
    hi = Math.max(hi, positions[i] as number);
  }
  const cell = Math.max(1e-9, (hi - lo) * 1e-7);
  const seen = new Map<string, number>();
  const map = new Int32Array(n);
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const p: Vec3 = [positions[i * 3] as number, positions[i * 3 + 1] as number, positions[i * 3 + 2] as number];
    const key = `${Math.round(p[0] / cell)},${Math.round(p[1] / cell)},${Math.round(p[2] / cell)}`;
    let j = seen.get(key);
    if (j === undefined) {
      j = pts.length;
      pts.push(p);
      seen.set(key, j);
    }
    map[i] = j;
  }
  const m = pts.length;
  const angle = new Float64Array(m);
  const area = new Float64Array(m);
  const lap: Vec3[] = Array.from({ length: m }, () => [0, 0, 0] as Vec3);
  const normal: Vec3[] = Array.from({ length: m }, () => [0, 0, 0] as Vec3);
  const edges = new Map<string, number>();
  for (let k = 0; k < indices.length; k += 3) {
    const tri = [map[indices[k] as number] as number, map[indices[k + 1] as number] as number, map[indices[k + 2] as number] as number];
    if (tri[0] === tri[1] || tri[1] === tri[2] || tri[2] === tri[0]) continue;
    const [a, b, c] = tri.map((i) => pts[i] as Vec3) as [Vec3, Vec3, Vec3];
    const fn = cross(sub(b, a), sub(c, a));
    const fa = length(fn) / 2;
    if (fa < 1e-18) continue;
    for (let e = 0; e < 3; e++) {
      const i = tri[e] as number;
      const j = tri[(e + 1) % 3] as number;
      const l = tri[(e + 2) % 3] as number;
      const [pi, pj, pl] = [pts[i] as Vec3, pts[j] as Vec3, pts[l] as Vec3];
      const u = sub(pj, pi);
      const v = sub(pl, pi);
      angle[i] = (angle[i] as number) + Math.atan2(length(cross(u, v)), dot(u, v));
      area[i] = (area[i] as number) + fa / 3;
      normal[i] = [(normal[i] as Vec3)[0] + fn[0], (normal[i] as Vec3)[1] + fn[1], (normal[i] as Vec3)[2] + fn[2]];
      // The cotangent of the angle at l weighs the edge from i to j.
      const cot = dot(sub(pi, pl), sub(pj, pl)) / Math.max(1e-18, length(cross(sub(pi, pl), sub(pj, pl))));
      const d = scale(sub(pi, pj), cot);
      lap[i] = [(lap[i] as Vec3)[0] + d[0], (lap[i] as Vec3)[1] + d[1], (lap[i] as Vec3)[2] + d[2]];
      lap[j] = [(lap[j] as Vec3)[0] - d[0], (lap[j] as Vec3)[1] - d[1], (lap[j] as Vec3)[2] - d[2]];
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  const open = new Uint8Array(m);
  for (const [key, count] of edges) {
    if (count !== 1) continue;
    const [i, j] = key.split('-').map(Number) as [number, number];
    open[i] = 1;
    open[j] = 1;
  }
  const out = new Float32Array(n);
  const at = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    if (open[i] || (area[i] as number) < 1e-18) {
      at[i] = Number.NaN;
      continue;
    }
    const gauss = (2 * Math.PI - (angle[i] as number)) / (area[i] as number);
    const hn = scale(lap[i] as Vec3, 1 / (2 * (area[i] as number)));
    // The mean curvature normal points to the hollow side: its sign against the face normal.
    const mean = (length(hn) / 2) * (dot(hn, unit(normal[i] as Vec3)) < 0 ? 1 : -1);
    at[i] = pick(kind, gauss, mean);
  }
  for (let i = 0; i < n; i++) out[i] = at[map[i] as number] as number;
  return out;
}

/** The draft angle (degrees) at each vertex: how far the surface leans from the pull direction. */
export function draftAngles(normals: ArrayLike<number>, pull: Vec3): Float32Array {
  const d = unit(pull);
  const out = new Float32Array(normals.length / 3);
  for (let i = 0; i < out.length; i++) {
    const nl = Math.hypot(normals[i * 3] as number, normals[i * 3 + 1] as number, normals[i * 3 + 2] as number) || 1;
    const c = ((normals[i * 3] as number) * d[0] + (normals[i * 3 + 1] as number) * d[1] + (normals[i * 3 + 2] as number) * d[2]) / nl;
    out[i] = 90 - (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
  }
  return out;
}
