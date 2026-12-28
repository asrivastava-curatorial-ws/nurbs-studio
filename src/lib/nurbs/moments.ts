/** What a mesh weighs, and how it is spread about its centre. */
import { add, cross, dot, length, scale, sub, type Vec3 } from './core';
import { xyz } from './graph-geo';
import type { TriMesh } from './mesh';

export interface Moments {
  readonly mass: number;
  readonly centre: Vec3;
  /** The inertia about the axes through the centre: xx, yy, zz down its diagonal. */
  readonly inertia: readonly (readonly number[])[];
}
/** Area or volume, its centre and its inertia, of the triangles of a mesh. */
export function meshMoments(m: TriMesh, volume: boolean): Moments {
  const pos = xyz(m.positions);
  let mass = 0;
  const first: Vec3 = [0, 0, 0];
  const second = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let f = 0; f < m.indices.length; f += 3) {
    const [a, b, c] = [pos[m.indices[f] as number] as Vec3, pos[m.indices[f + 1] as number] as Vec3, pos[m.indices[f + 2] as number] as Vec3];
    // A triangle by itself, or the tetrahedron it makes with the origin (signed, so that the pieces add up to the solid).
    const w = volume ? dot(a, cross(b, c)) / 6 : length(cross(sub(b, a), sub(c, a))) / 2;
    const corner = volume ? [a, b, c, [0, 0, 0] as Vec3] : [a, b, c];
    const sum = corner.reduce<Vec3>((s, p) => add(s, p), [0, 0, 0]);
    mass += w;
    for (let i = 0; i < 3; i++) {
      first[i] = (first[i] as number) + (w * (sum[i] as number)) / corner.length;
      for (let j = 0; j < 3; j++) {
        const pairs = corner.reduce((s, p) => s + (p[i] as number) * (p[j] as number), 0);
        (second[i] as number[])[j] = ((second[i] as number[])[j] as number) + (w / (volume ? 20 : 12)) * (pairs + (sum[i] as number) * (sum[j] as number));
      }
    }
  }
  if (Math.abs(mass) < 1e-15) throw new Error(volume ? 'The mesh holds no volume.' : 'The mesh has no area.');
  const centre = scale(first, 1 / mass);
  // About the centre: what was summed about the origin, less the whole as one point there.
  const c = second.map((row, i) => row.map((v, j) => v / Math.sign(mass) - Math.abs(mass) * (centre[i] as number) * (centre[j] as number)));
  const g = (i: number, j: number) => (c[i] as number[])[j] as number;
  return {
    mass: Math.abs(mass),
    centre,
    inertia: [
      [g(1, 1) + g(2, 2), -g(0, 1), -g(0, 2)],
      [-g(0, 1), g(0, 0) + g(2, 2), -g(1, 2)],
      [-g(0, 2), -g(1, 2), g(0, 0) + g(1, 1)],
    ],
  };
}
