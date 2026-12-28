/** What the cases of the third batch of graph components are written with. */
import { expect } from 'vitest';
import type { NurbsCurve, NurbsSurface, Vec3 } from '../../../src/lib/nurbs/core';
import { Branches, type NodeData, type Plane, pt, type Result, type SolveContext, type Tree, type Value } from '../../../src/lib/nurbs/graph';

export type Out = readonly Result[];

export interface GCase {
  readonly id: string;
  readonly args?: readonly (Value | readonly Value[] | undefined)[];
  /** Inputs that have to be made first (solids, which the modeller makes). */
  readonly make?: () => Promise<readonly (Value | readonly Value[] | undefined)[]>;
  /** The node's own settings. */
  readonly node?: Partial<NodeData>;
  /** For components that work on whole trees: a tree for each input. */
  readonly trees?: readonly Tree[];
  readonly ctx?: Partial<SolveContext>;
  readonly check?: (out: Out, trees: readonly Tree[]) => void | Promise<void>;
  /** The component is to refuse, saying this. */
  readonly fails?: RegExp;
}

/** A component given these inputs answers so. */
export const g = (id: string, args: GCase['args'], check: NonNullable<GCase['check']>, more: Partial<GCase> = {}): GCase => ({ id, args, check, ...more });
/** A component given inputs that have to be made first. */
export const gm = (id: string, make: NonNullable<GCase['make']>, check: NonNullable<GCase['check']>, more: Partial<GCase> = {}): GCase => ({ id, make, check, ...more });
/** A component that works on whole trees. */
export const gt = (id: string, trees: readonly Tree[], check: (trees: readonly Tree[]) => void, more: Partial<GCase> = {}): GCase => ({ id, trees, check: (_out, t) => check(t), ...more });
/** A component given these inputs refuses. */
export const bad = (id: string, args: GCase['args'], fails: RegExp, more: Partial<GCase> = {}): GCase => ({ id, args, fails, ...more });

export const P = (x: number, y: number, z = 0): Value => pt([x, y, z]);
export const V = (x: number, y: number, z = 0): Value => ({ t: 'vec', v: [x, y, z] });
export const L = (a: Vec3, b: Vec3): Value => ({ t: 'line', a, b });
export const C = (c: NurbsCurve): Value => ({ t: 'crv', c });
export const S = (s: NurbsSurface): Value => ({ t: 'srf', s });
export const DOM = (a: number, b: number): Value => ({ t: 'dom', a, b });
export const XY: Plane = { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
export const T = (text: string): Value => ({ t: 'time', ms: Date.parse(`${text.includes('T') ? text : `${text}T00:00:00`}Z`) });
export const NULLV: Value = { t: 'null' };
export const tree = (...branches: readonly [readonly number[], readonly Value[]][]): Tree => branches.map(([path, items]) => ({ path, items }));
export const paths = (t: Tree | undefined): string => (t ?? []).map((b) => `{${b.path.join(';')}}:${b.items.length}`).join(' ');

export const n = (v: unknown): number => {
  expect(typeof v).toBe('number');
  return v as number;
};
export const p = (v: unknown): Vec3 => {
  expect((v as { t?: string }).t).toBe('pt');
  return (v as { p: Vec3 }).p;
};
export const vec = (v: unknown): Vec3 => {
  expect((v as { t?: string }).t).toBe('vec');
  return (v as { v: Vec3 }).v;
};
export const list = (v: unknown): readonly Value[] => {
  expect(Array.isArray(v)).toBe(true);
  return v as readonly Value[];
};
/** The several lists a component gave at one output. */
export const lists = (v: unknown): readonly (readonly Value[])[] => {
  expect(v).toBeInstanceOf(Branches);
  return (v as Branches).lists;
};
export const crvOf = (v: unknown): NurbsCurve => {
  expect((v as { t?: string }).t).toBe('crv');
  return (v as { c: NurbsCurve }).c;
};
export const lineOf = (v: unknown): { a: Vec3; b: Vec3 } => {
  expect((v as { t?: string }).t).toBe('line');
  return v as { a: Vec3; b: Vec3 };
};
export const near = (a: readonly number[] | undefined, b: readonly number[], digits = 6): void => {
  expect(a?.length).toBe(b.length);
  b.forEach((x, i) => {
    expect(a?.[i]).toBeCloseTo(x, digits);
  });
};
/** A time as the text a panel shows for it. */
export const when = (v: unknown): string => {
  expect((v as { t?: string }).t).toBe('time');
  return new Date((v as { ms: number }).ms).toISOString().replace('.000Z', '').replace('T00:00:00', '');
};
