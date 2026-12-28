/**
 * The values of a script and what VBScript does with them: numbers, texts, True and False,
 * Null, Empty (a variable not yet given a value) and arrays.
 *
 * In here a number is a number, a text a string, Null is null, Empty is undefined and an
 * array is an array (of arrays, where it has more than one dimension).  An array is copied
 * when it is given to a variable, as VBScript copies it.
 */

/** Something a running script did wrong; `number` is the one VBScript gives (Err.Number). */
export class VbError extends Error {
  line = 0;
  /** The script it happened in, when not the one that was run. */
  unit = '';
  constructor(
    readonly number: number,
    message: string,
  ) {
    super(message);
  }
}

export const mismatch = (what: string): VbError => new VbError(13, `Type mismatch: ${what}`);
export const badCall = (what: string): VbError => new VbError(5, `Invalid procedure call or argument: ${what}`);

export const isArr = Array.isArray as (v: unknown) => v is unknown[];

export function copy(v: unknown): unknown {
  return isArr(v) ? v.map(copy) : v;
}

/** To the nearest whole number, halves to the even one (as VBScript rounds). */
export function roundEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

const NUMERIC = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/** True for what VBScript would take as a number (IsNumeric). */
export function numeric(v: unknown): boolean {
  if (typeof v === 'number' || typeof v === 'boolean' || v === undefined) return true;
  if (typeof v !== 'string') return false;
  const t = v.trim();
  return NUMERIC.test(t) || /^&h[0-9a-f]+$/i.test(t);
}

export function num(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? -1 : 0;
  if (v === undefined) return 0;
  if (typeof v === 'string') {
    const t = v.trim();
    if (NUMERIC.test(t)) return Number(t);
    if (/^&h[0-9a-f]+$/i.test(t)) return Number.parseInt(t.slice(2), 16);
    throw mismatch(`"${v}" is not a number.`);
  }
  if (v === null) throw new VbError(94, 'Invalid use of Null: a number was needed and there is Null (was something cancelled, or not found?).');
  throw mismatch('an array was given where a number was needed.');
}

/** A whole number, for places in arrays and counts. */
export const int = (v: unknown): number => roundEven(num(v));

export function numText(n: number): string {
  if (Number.isNaN(n)) return '-1.#IND';
  if (!Number.isFinite(n)) return n > 0 ? '1.#INF' : '-1.#INF';
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  // Fifteen digits that count, as VBScript writes a Double.
  return String(Number(n.toPrecision(15))).replace('e', 'E');
}

export function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return numText(v);
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (v === undefined || v === null) return '';
  throw mismatch('an array cannot be written as text; write its elements, or Join them.');
}

export function truth(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (t === 'true') return true;
    if (t === 'false') return false;
    return num(v) !== 0;
  }
  throw mismatch('an array cannot stand as a condition.');
}

/** -1, 0 or 1 as a is less than, equal to or more than b; null when either is Null. */
export function compare(a: unknown, b: unknown): number | null {
  if (a === null || b === null) return null;
  if (isArr(a) || isArr(b)) throw mismatch('arrays cannot be compared; compare their elements.');
  // Empty is nothing of the other's kind: no text, or 0.
  if (a === undefined) a = typeof b === 'string' ? '' : 0;
  if (b === undefined) b = typeof a === 'string' ? '' : 0;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  // A number comes before any text.
  if (typeof a === 'string') return 1;
  if (typeof b === 'string') return -1;
  const [x, y] = [num(a), num(b)];
  return x < y ? -1 : x > y ? 1 : 0;
}

const both = (a: unknown, b: unknown, f: (x: number, y: number) => number): unknown => (a === null || b === null ? null : f(num(a), num(b)));

export const OPS: Readonly<Record<string, (a: unknown, b: unknown) => unknown>> = {
  '+': (a, b) => {
    if (a === null || b === null) return null;
    if (typeof a === 'string' && typeof b === 'string') return a + b;
    return num(a) + num(b);
  },
  '-': (a, b) => both(a, b, (x, y) => x - y),
  '*': (a, b) => both(a, b, (x, y) => x * y),
  '/': (a, b) =>
    both(a, b, (x, y) => {
      if (y === 0) throw new VbError(11, 'Division by zero.');
      return x / y;
    }),
  '\\': (a, b) =>
    both(a, b, (x, y) => {
      const d = roundEven(y);
      if (d === 0) throw new VbError(11, 'Division by zero.');
      return Math.trunc(roundEven(x) / d);
    }),
  mod: (a, b) =>
    both(a, b, (x, y) => {
      const d = roundEven(y);
      if (d === 0) throw new VbError(11, 'Division by zero.');
      // The sign of what is divided, as VBScript has it.
      return roundEven(x) % d;
    }),
  '^': (a, b) =>
    both(a, b, (x, y) => {
      if (x === 0 && y < 0) throw new VbError(11, 'Division by zero.');
      const r = x ** y;
      if (Number.isNaN(r) && !Number.isNaN(x) && !Number.isNaN(y)) throw badCall('a negative number cannot be raised to a power that is not whole.');
      return r;
    }),
  '&': (a, b) => text(a) + text(b),
  '=': (a, b) => {
    const c = compare(a, b);
    return c === null ? null : c === 0;
  },
  '<>': (a, b) => {
    const c = compare(a, b);
    return c === null ? null : c !== 0;
  },
  '<': (a, b) => {
    const c = compare(a, b);
    return c === null ? null : c < 0;
  },
  '>': (a, b) => {
    const c = compare(a, b);
    return c === null ? null : c > 0;
  },
  '<=': (a, b) => {
    const c = compare(a, b);
    return c === null ? null : c <= 0;
  },
  '>=': (a, b) => {
    const c = compare(a, b);
    return c === null ? null : c >= 0;
  },
  is: (a, b) => a === b || (a == null && b == null),
  and: (a, b) =>
    logic(
      a,
      b,
      (x, y) => x && y,
      (x, y) => x & y,
    ),
  or: (a, b) =>
    logic(
      a,
      b,
      (x, y) => x || y,
      (x, y) => x | y,
    ),
  xor: (a, b) =>
    logic(
      a,
      b,
      (x, y) => x !== y,
      (x, y) => x ^ y,
    ),
  eqv: (a, b) =>
    logic(
      a,
      b,
      (x, y) => x === y,
      (x, y) => ~(x ^ y),
    ),
  imp: (a, b) =>
    logic(
      a,
      b,
      (x, y) => !x || y,
      (x, y) => ~x | y,
    ),
};

/** And, Or and the rest: on True and False they are logic; on numbers they work bit by bit. */
function logic(a: unknown, b: unknown, onBools: (x: boolean, y: boolean) => boolean, onBits: (x: number, y: number) => number): unknown {
  const plain = (v: unknown) => typeof v === 'boolean' || v == null;
  if (plain(a) && plain(b)) return onBools(a === true, b === true);
  return onBits(int(a) | 0, int(b) | 0);
}

export function negate(a: unknown): unknown {
  return a === null ? null : -num(a);
}

export function not(a: unknown): unknown {
  if (typeof a === 'boolean') return !a;
  if (a === null) return null;
  if (a === undefined) return true;
  return ~(int(a) | 0);
}

/** A new array of the sizes given: Dim a(3) has four elements, 0 to 3. */
export function makeArray(bounds: readonly unknown[]): unknown[] {
  const n = int(bounds[0]) + 1;
  if (n < 0) throw new VbError(9, 'Subscript out of range: an array cannot have fewer than no elements.');
  if (n > 50_000_000) throw new VbError(7, 'Out of memory: the array asked for is too large.');
  const out = new Array<unknown>(n);
  if (bounds.length === 1) return out.fill(undefined);
  for (let i = 0; i < n; i++) out[i] = makeArray(bounds.slice(1));
  return out;
}

/** The array at a new size, with what it held kept where it still fits (ReDim Preserve). */
export function resized(old: unknown, bounds: readonly unknown[]): unknown[] {
  const next = makeArray(bounds);
  const keep = (from: unknown, to: unknown[]): void => {
    if (!isArr(from)) return;
    for (let i = 0; i < Math.min(from.length, to.length); i++) {
      if (isArr(to[i])) keep(from[i], to[i] as unknown[]);
      else to[i] = copy(from[i]);
    }
  };
  keep(old, next);
  return next;
}

/** The element at the places given: a(i) or a(i, j). */
export function element(base: unknown, where: readonly unknown[], name: string): unknown {
  let x = base;
  for (const w of where) {
    if (!isArr(x)) throw noArray(x, name);
    const i = int(w);
    if (i < 0 || i >= x.length) throw outOfRange(i, x.length);
    x = x[i];
  }
  return x;
}

export function setElement(base: unknown, where: readonly unknown[], value: unknown, name: string): void {
  let x = base;
  for (let k = 0; k < where.length; k++) {
    if (!isArr(x)) throw noArray(x, name);
    const i = int(where[k]);
    if (i < 0 || i >= x.length) throw outOfRange(i, x.length);
    if (k === where.length - 1) x[i] = copy(value);
    else x = x[i];
  }
}

const outOfRange = (i: number, n: number): VbError =>
  new VbError(9, n ? `Subscript out of range: element ${i} of an array that runs from 0 to ${n - 1}.` : `Subscript out of range: element ${i} of an array that has no elements.`);

function noArray(x: unknown, name: string): VbError {
  const what = name ? `${name} is` : 'that is';
  if (x === null) return mismatch(`${what} Null, so it has no elements (was something cancelled, or not found?).`);
  if (x === undefined) return mismatch(`${what} not an array: it has not been given a value${name ? `, and there is no Function called ${name}` : ''}.`);
  return mismatch(`${what} not an array: it has no elements to number.`);
}
