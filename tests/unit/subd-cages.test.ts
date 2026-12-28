/** The cages SubD shapes start from: closed, and wound one way, outwards. */
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/lib/nurbs/core';
import { WORLD_XY } from '../../src/lib/nurbs/more';
import { boxCage, type Cage } from '../../src/lib/nurbs/subd';
import { cylinderCage, sphereCage, torusCage } from '../../src/lib/nurbs/subd-more';

/** Edges run through twice the same way, and edges with a face on one side only. */
function faults(c: Cage): { twice: number; open: number; volume: number } {
  const ways = new Map<string, number>();
  let volume = 0;
  for (const f of c.faces) {
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length] as number;
      ways.set(`${a}>${b}`, (ways.get(`${a}>${b}`) ?? 0) + 1);
    });
    const p = f.map((i) => c.vertices[i] as Vec3);
    for (let i = 1; i + 1 < p.length; i++) {
      const [q, r, s] = [p[0] as Vec3, p[i] as Vec3, p[i + 1] as Vec3];
      volume += (q[0] * (r[1] * s[2] - r[2] * s[1]) + q[1] * (r[2] * s[0] - r[0] * s[2]) + q[2] * (r[0] * s[1] - r[1] * s[0])) / 6;
    }
  }
  const keys = [...ways.keys()];
  return { twice: [...ways.values()].filter((n) => n > 1).length, open: keys.filter((k) => !ways.has(k.split('>').reverse().join('>'))).length, volume };
}

describe('cages', () => {
  it.each<[string, () => Cage]>([
    ['a box', () => boxCage([0, 0, 0], [2, 3, 4])],
    ['a cylinder', () => cylinderCage(WORLD_XY, 3, 3, 5)],
    ['a cone', () => cylinderCage(WORLD_XY, 3, 0, 5)],
    ['a cone on its tip', () => cylinderCage(WORLD_XY, 0, 3, 5)],
    ['a truncated cone', () => cylinderCage(WORLD_XY, 3, 1, 5, 12, 3)],
    ['a ball', () => sphereCage(WORLD_XY, 3)],
    ['a ring', () => torusCage(WORLD_XY, 5, 1)],
  ])('%s is closed and looks outwards', (_, make) => {
    const f = faults(make());
    expect(f).toMatchObject({ twice: 0, open: 0 });
    expect(f.volume).toBeGreaterThan(0);
  });
});
