/** As much of Vitest's `expect` as the command cases use, for running them in the window itself. */
const show = (v: unknown): string => {
  try {
    return (typeof v === 'string' ? v : (JSON.stringify(v) ?? String(v))).slice(0, 200);
  } catch {
    return String(v);
  }
};
const like = (a: unknown, b: unknown, part = false): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  const keys = part ? Object.keys(y) : [...new Set([...Object.keys(x), ...Object.keys(y)])];
  return keys.every((k) => (part || x[k] !== undefined || y[k] !== undefined ? like(x[k], y[k], part) : true));
};
const assert = (ok: boolean, why: string): void => {
  if (!ok) throw new Error(`Check: ${why}`);
};
const about = (got: unknown, not: boolean) => {
  const say = (ok: boolean, why: string) => assert(ok !== not, `${show(got)} ${not ? 'not ' : ''}${why}`);
  return {
    toBe: (want: unknown) => say(Object.is(got, want), `to be ${show(want)}`),
    toEqual: (want: unknown) => say(like(got, want), `to equal ${show(want)}`),
    toMatchObject: (want: unknown) => say(like(got, want, true), `to match ${show(want)}`),
    toBeCloseTo: (want: number, digits = 2) => say(Math.abs((got as number) - want) < 10 ** -digits / 2, `to be close to ${want}`),
    toHaveLength: (n: number) => say((got as { length: number } | undefined)?.length === n, `to have a length of ${n}, not ${(got as { length: number } | undefined)?.length}`),
    toBeLessThan: (n: number) => say((got as number) < n, `to be less than ${n}`),
    toBeGreaterThan: (n: number) => say((got as number) > n, `to be greater than ${n}`),
    toMatch: (re: RegExp | string) => say(typeof re === 'string' ? String(got).includes(re) : re.test(String(got)), `to match ${re}`),
    toContain: (x: unknown) => say((got as unknown[] | string).includes(x as never), `to contain ${show(x)}`),
    toBeUndefined: () => say(got === undefined, 'to be undefined'),
    toBeNull: () => say(got === null, 'to be null'),
    toBeTruthy: () => say(Boolean(got), 'to be truthy'),
  };
};
export const expect = (got: unknown) => ({ ...about(got, false), not: about(got, true) });
