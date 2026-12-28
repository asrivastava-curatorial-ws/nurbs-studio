/**
 * Every command gets a case: lines that run it without a window, on a small model made by the
 * lines before it, and a check of what it did.  `commands.test.ts` runs them all, and fails when
 * a command has neither a case nor a stated reason for needing a window.
 */
import { expect } from 'vitest';
import { curveLength, type NurbsCurve } from '../../../src/lib/nurbs/core';
import type { ModelObject } from '../../../src/lib/nurbs/model';
import { curveArea, surfaceArea } from '../../../src/lib/nurbs/more';
import type { Desk } from '../helpers';

export type Check = (d: Desk) => void | Promise<void>;

export interface Case {
  /** The command the case is for (and counts towards). */
  readonly name: string;
  /** Lines typed first, to make what the command works on. */
  readonly setup: readonly string[];
  /** The lines that run the command. */
  readonly run: readonly string[];
  /** Lines that can only be written once the set-up has run (they name an object's id, say); they follow `run`. */
  readonly later?: (d: Desk) => readonly string[];
  /** What must be true afterwards. */
  readonly check?: Check;
  /** Other commands the same lines exercise. */
  readonly also: readonly string[];
  /** Something to do after the set-up and before the lines: hand the session a file to open, say. */
  readonly before?: (d: Desk) => void | Promise<void>;
  /** When the lines are meant to be refused: what the refusal must say. */
  readonly fails?: RegExp;
}

export const c = (name: string, run: string | readonly string[], check?: Check, setup: readonly string[] = [], also: readonly string[] = []): Case => ({
  name,
  run: typeof run === 'string' ? [run] : run,
  setup,
  also,
  ...(check ? { check } : {}),
});

/** A case whose lines the command must refuse, saying why. */
export const refused = (name: string, run: string | readonly string[], why: RegExp, setup: readonly string[] = []): Case => ({
  name,
  run: typeof run === 'string' ? [run] : run,
  setup,
  also: [],
  fails: why,
});

export const both =
  (...checks: Check[]): Check =>
  async (d) => {
    for (const k of checks) await k(d);
  };
export const count =
  (kind: ModelObject['kind'] | undefined, n: number): Check =>
  (d) =>
    expect(d.objects(kind)).toHaveLength(n);
export const lastLen =
  (v: number, digits = 5): Check =>
  (d) =>
    expect(curveLength(d.last().curve as NurbsCurve)).toBeCloseTo(v, digits);
export const lastArea =
  (v: number, digits = 4): Check =>
  (d) =>
    expect(curveArea(d.last().curve as NurbsCurve)?.area).toBeCloseTo(v, digits);
export const lastVol =
  (v: number, digits = 3): Check =>
  (d) =>
    expect(d.last().brep?.volume).toBeCloseTo(v, digits);
/** The area of the newest untrimmed surface. */
export const srfArea =
  (v: number, digits = 4): Check =>
  (d) => {
    const s = d.objects('surface').at(-1)?.surface;
    expect(s && surfaceArea(s).area).toBeCloseTo(v, digits);
  };
/** The area and volume of the newest polysurface. */
export const brepArea =
  (v: number, digits = 3): Check =>
  (d) =>
    expect(d.objects('brep').at(-1)?.brep?.area).toBeCloseTo(v, digits);
export const brepVol =
  (v: number, digits = 3): Check =>
  (d) =>
    expect(d.objects('brep').at(-1)?.brep?.volume).toBeCloseTo(v, digits);
export const lastSolid: Check = (d) => expect(d.last().brep?.solid).toBe(true);
export const said =
  (re: RegExp): Check =>
  (d) =>
    expect(d.session.log.join('\n')).toMatch(re);
export const selected =
  (n: number): Check =>
  (d) =>
    expect(d.session.selected.size).toBe(n);
export const where =
  (test: (d: Desk) => unknown): Check =>
  (d) =>
    expect(test(d)).toBeTruthy();
export const near = (a: number, b: number, tol = 1e-6): boolean => Math.abs(a - b) <= tol;
/** The curves of the model, their lengths rounded to a few places. */
export const lengths = (d: Desk, places = 4): number[] => d.objects('curve').map((o) => Number(curveLength(o.curve as NurbsCurve).toFixed(places)));

/** Commands that cannot be exercised without a window or a file dialog, and why. */
export const NEEDS_A_WINDOW: Readonly<Record<string, string>> = {
  Heightfield: 'reads a picture with the browser’s own image decoder',
};
