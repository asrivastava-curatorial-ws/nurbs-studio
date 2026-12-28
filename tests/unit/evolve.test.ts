/** The search for the best settings: functions whose best place is known. */
import { describe, expect, it } from 'vitest';
import { evolve, type Gene, randomFrom } from '../../src/lib/nurbs/evolve';

const genes = (n: number, min: number, max: number, step: number): Gene[] => Array.from({ length: n }, () => ({ min, max, step }));

describe('looking for the best values', () => {
  it('climbs a hill, and sinks into a valley, by breeding', async () => {
    const hill = await evolve(genes(3, -10, 10, 0.01), [0, 0, 0], async (v) => 5 - (v[0] as number) ** 2 - ((v[1] as number) - 3) ** 2 - ((v[2] as number) + 7.77) ** 2);
    expect(hill.best).toEqual([0, 3, -7.77]);
    expect(hill.fitness).toBeCloseTo(5, 9);
    expect(hill.why).toBe('stagnant');
    const valley = await evolve(genes(2, 0, 100, 1), [50, 50], async (v) => Math.abs((v[0] as number) - 13) + Math.abs((v[1] as number) - 84), { goal: 'min' });
    expect(valley.best).toEqual([13, 84]);
  });

  it('finds the best among many by cooling as well', async () => {
    // Rastrigin's function: a valley with a hollow at every whole number, the deepest at nought.
    const bumpy = async (v: readonly number[]) => v.reduce((s, x) => s + 10 + x * x - 10 * Math.cos(2 * Math.PI * x), 0);
    for (const method of ['breeding', 'cooling'] as const) {
      const r = await evolve(genes(2, -5.12, 5.12, 0.01), [4, -3.5], bumpy, { goal: 'min', method, seed: 3 });
      expect(r.fitness, method).toBeLessThan(0.05);
    }
  });

  it('stops at a threshold, after a time, when told to, and once all has been tried', async () => {
    const f = async (v: readonly number[]) => v[0] as number;
    expect((await evolve(genes(1, 0, 1000, 1), [0], f, { threshold: 800 })).why).toBe('found');
    let clock = 0;
    const timed = await evolve(
      genes(4, 0, 1, 0.0001),
      [0, 0, 0, 0],
      async () => Math.sin(clock),
      { seconds: 2 },
      undefined,
      () => (clock += 5),
    );
    expect(timed.why).toBe('time');
    expect(timed.tried).toBeLessThan(2000);
    let rounds = 0;
    const stopped = await evolve(genes(2, 0, 1000, 0.01), [0, 0], f, {}, () => ++rounds < 4);
    expect([stopped.why, stopped.round]).toEqual(['stopped', 4]);
    const few = await evolve(genes(1, 0, 5, 1), [0], f);
    expect([few.why, few.best[0], few.tried]).toEqual(['all tried', 5, 6]);
  });

  it('begins where the sliders stand, keeps to their steps, and takes what cannot be worked out as the worst', async () => {
    const asked: number[] = [];
    const r = await evolve(
      [
        { min: 0, max: 1, step: 0.25 },
        { min: 2, max: 2, step: 1 },
      ],
      [0.5, 2],
      async (v) => {
        asked.push(v[0] as number);
        if ((v[0] as number) > 0.6) throw new Error('This one cannot be made.');
        return v[0] as number;
      },
    );
    expect(asked[0]).toBe(0.5);
    expect(new Set(asked)).toEqual(new Set([0, 0.25, 0.5, 0.75, 1]));
    expect(r.best).toEqual([0.5, 2]);
    await expect(evolve([], [], async () => 1)).rejects.toThrow(/wire a slider/);
  });

  it('does the same again for the same seed', async () => {
    const f = async (v: readonly number[]) => Math.sin((v[0] as number) * 3) + Math.cos((v[1] as number) * 5);
    const [a, b] = [await evolve(genes(2, 0, 10, 0.001), [1, 1], f, { stagnant: 5 }), await evolve(genes(2, 0, 10, 0.001), [1, 1], f, { stagnant: 5 })];
    expect(a.best).toEqual(b.best);
    expect(a.tried).toBe(b.tried);
    const r = randomFrom(7);
    const many = Array.from({ length: 5000 }, () => r());
    expect(many.reduce((s, x) => s + x, 0) / 5000).toBeCloseTo(0.5, 1);
    expect(Math.min(...many)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...many)).toBeLessThan(1);
  });
});
