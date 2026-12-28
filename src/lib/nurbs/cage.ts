/**
 * Cages: a box of control points that bends whatever is held in it. Every point is placed by
 * where it lies in the box (so far along each of its three edges), and goes where the control
 * points say that place now is: a blend of all of them, each by a Bernstein weight, as a Bézier
 * curve is of its control points. With the control points where they started nothing moves.
 * A point outside the box moves as the nearest point of the box does.
 */
import type { NurbsCurve, NurbsSurface, Vec3 } from './core';
import type { Ffd, ModelObject } from './model';
import { mapSkin, type Skin } from './solid-map';

/** A cage over a box given by a corner and its three edges, with so many control points along each. */
export function makeCage(origin: Vec3, axes: readonly [Vec3, Vec3, Vec3], counts: readonly [number, number, number]): Ffd {
  const [nx, ny, nz] = counts.map((n) => Math.max(2, Math.min(24, Math.round(n)))) as [number, number, number];
  const points: Vec3[] = [];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const [s, t, u] = [i / (nx - 1), j / (ny - 1), k / (nz - 1)];
        points.push([0, 1, 2].map((x) => (origin[x] as number) + (axes[0][x] as number) * s + (axes[1][x] as number) * t + (axes[2][x] as number) * u) as Vec3);
      }
  return { counts: [nx, ny, nz], origin: [...origin] as Vec3, axes: [[...axes[0]] as Vec3, [...axes[1]] as Vec3, [...axes[2]] as Vec3], points };
}

/** The Bernstein weights of degree n at t: how much of each of n + 1 control points. */
function weights(n: number, t: number): number[] {
  const out = new Array<number>(n + 1).fill(0);
  out[0] = 1;
  for (let j = 1; j <= n; j++) {
    let carried = 0;
    for (let i = 0; i < j; i++) {
      const w = out[i] as number;
      out[i] = carried + w * (1 - t);
      carried = w * t;
    }
    out[j] = carried;
  }
  return out;
}

/** Where a cage sends points. */
export function cageMap(ffd: Ffd): (p: Vec3) => Vec3 {
  const [a, b, c] = ffd.axes;
  // The box's own measure of a point: so far along each edge. The three edges need not be square to one another.
  const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  if (Math.abs(det) < 1e-300) throw new Error('The cage is flat: it has no room in it.');
  const inverse = [
    [(b[1] * c[2] - b[2] * c[1]) / det, (b[2] * c[0] - b[0] * c[2]) / det, (b[0] * c[1] - b[1] * c[0]) / det],
    [(a[2] * c[1] - a[1] * c[2]) / det, (a[0] * c[2] - a[2] * c[0]) / det, (a[1] * c[0] - a[0] * c[1]) / det],
    [(a[1] * b[2] - a[2] * b[1]) / det, (a[2] * b[0] - a[0] * b[2]) / det, (a[0] * b[1] - a[1] * b[0]) / det],
  ] as const;
  const [nx, ny, nz] = ffd.counts;
  return (p) => {
    const d: Vec3 = [p[0] - ffd.origin[0], p[1] - ffd.origin[1], p[2] - ffd.origin[2]];
    const raw = inverse.map((row) => row[0] * d[0] + row[1] * d[1] + row[2] * d[2]) as [number, number, number];
    const at = raw.map((v) => Math.max(0, Math.min(1, v))) as [number, number, number];
    const [ws, wt, wu] = [weights(nx - 1, at[0]), weights(ny - 1, at[1]), weights(nz - 1, at[2])];
    const out: Vec3 = [0, 0, 0];
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++) {
        const wjk = (wt[j] as number) * (wu[k] as number);
        if (wjk === 0) continue;
        for (let i = 0; i < nx; i++) {
          const w = (ws[i] as number) * wjk;
          const q = ffd.points[i + nx * (j + ny * k)] as Vec3;
          out[0] += q[0] * w;
          out[1] += q[1] * w;
          out[2] += q[2] * w;
        }
      }
    // Outside the box a point is carried along with the nearest point of the box.
    for (let x = 0; x < 3; x++) for (let e = 0; e < 3; e++) (out[x] as number) += ((raw[e] as number) - (at[e] as number)) * ((ffd.axes[e] as Vec3)[x] as number);
    return out;
  };
}

/** The shapes a cage can hold, as they were before it bent them. */
export interface Held {
  readonly point?: Vec3;
  readonly curve?: NurbsCurve;
  readonly surface?: NurbsSurface;
  readonly mesh?: ModelObject['mesh'];
  readonly subd?: ModelObject['subd'];
  readonly cloud?: ModelObject['cloud'];
  /** A polysurface, as its faces: each a surface and what bounds it. */
  readonly skins?: readonly Skin[];
}

/** A held shape as a cage (or any rule for points) leaves it. A polysurface comes back as its faces, to be joined again. */
export function bent(held: Held, f: (p: Vec3) => Vec3): Held {
  const all = (xs: readonly number[]): number[] => {
    const out: number[] = [];
    for (let i = 0; i + 2 < xs.length; i += 3) out.push(...f([xs[i] as number, xs[i + 1] as number, xs[i + 2] as number]));
    return out;
  };
  const surface = (s: NurbsSurface): NurbsSurface => ({ ...s, points: s.points.map((row) => row.map(f)) });
  if (held.point) return { point: f(held.point) };
  if (held.curve) return { curve: { ...held.curve, points: held.curve.points.map(f) } };
  if (held.surface) return { surface: surface(held.surface) };
  if (held.mesh) return { mesh: { ...held.mesh, positions: all(held.mesh.positions) } };
  if (held.subd) return { subd: { ...held.subd, cage: { ...held.subd.cage, vertices: held.subd.cage.vertices.map(f) } } };
  if (held.cloud) return { cloud: { points: all(held.cloud.points) } };
  if (held.skins) return { skins: held.skins.map((s) => mapSkin(s, f, 12)) };
  return {};
}
