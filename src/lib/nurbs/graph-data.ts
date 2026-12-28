/**
 * Graph components for data rather than shapes: domains of two directions, matrices, dates and
 * times, complex numbers, triangles by their sides and angles, nulls, sequences, sets, the
 * paths of data trees, and the parameters that hold such things.  Grasshopper has each of these
 * under the same name; what they do here is this app's own work.
 */
import { add, cross, dist, dot, length, lerp, scale, sub, type Vec3 } from './core';
import { asBool, asDomain, asNumber, type Branch, type ComponentDef, describe, evaluateExpression, isNull, letter, NULL, pathKey, pt, type Tree, type Value, variableNames } from './graph';
import {
  type Args,
  asColour,
  asComplex,
  asDomain2,
  asMatrix,
  asPath,
  asTime,
  asXform,
  B,
  bool,
  COL,
  CX,
  colourText,
  comp,
  compW,
  cxOf,
  D,
  D2,
  DOM,
  dayOf,
  dom2Of,
  domOf,
  I,
  int,
  items,
  lineOf,
  MT,
  MX,
  many,
  matrixOf,
  maybe,
  N,
  num,
  nums,
  O,
  P,
  PA,
  pathText,
  point,
  points,
  T,
  TM,
  text,
  time,
  timeOf,
  vecOf,
} from './graph-kit';

const DAY = 86400000;

/** Two values are the same thing: numbers within a hair, anything else by what it holds. */
export const keyOf = (v: Value): string =>
  typeof v === 'number'
    ? `n:${Number(v.toPrecision(12))}`
    : typeof v === 'string'
      ? `s:${v}`
      : typeof v === 'boolean'
        ? `b:${v}`
        : `o:${JSON.stringify(v, (_k, x) => (ArrayBuffer.isView(x) ? Array.from(x as unknown as number[]) : x))}`;

/* --------------------------------------------------------------- matrices -- */

const cell = (m: { cols: number; v: readonly number[] }, r: number, c: number): number => m.v[r * m.cols + c] as number;

/** The inverse of a square matrix by Gauss and Jordan, or null when it has none within the tolerance. */
export function invertMatrix(m: { rows: number; cols: number; v: readonly number[] }, tolerance = 1e-12): number[] | null {
  const n = m.rows;
  if (n !== m.cols) throw new Error('Only a square matrix can be inverted.');
  const a = Array.from({ length: n }, (_, r) => [...Array.from({ length: n }, (_x, c) => cell(m, r, c)), ...Array.from({ length: n }, (_x, c) => (c === r ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs((a[r] as number[])[c] as number) > Math.abs((a[best] as number[])[c] as number)) best = r;
    const pivot = (a[best] as number[])[c] as number;
    if (Math.abs(pivot) <= tolerance) return null;
    [a[c], a[best]] = [a[best] as number[], a[c] as number[]];
    const row = a[c] as number[];
    for (let k = 0; k < 2 * n; k++) row[k] = (row[k] as number) / pivot;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const other = a[r] as number[];
      const f = other[c] as number;
      if (f !== 0) for (let k = 0; k < 2 * n; k++) other[k] = (other[k] as number) - f * (row[k] as number);
    }
  }
  return a.flatMap((row) => row.slice(n));
}

const whole = (label: string, value: number, least = 0): number => {
  if (!Number.isInteger(value) || value < least) throw new Error(`${label} must be a whole number of ${least} or more.`);
  return value;
};

/* ----------------------------------------------------------------- dates -- */

/** The calendars a date can be given in, besides the usual one; each is worked out by the system's own calendar tables. */
export const CALENDARS = ['Gregorian', 'Julian', 'Hebrew', 'Islamic', 'Persian', 'Indian', 'Buddhist', 'Coptic', 'Ethiopic', 'Minguo'] as const;
const INTL_CALENDAR: Readonly<Record<string, string>> = {
  Hebrew: 'hebrew',
  Islamic: 'islamic-umalqura',
  Persian: 'persian',
  Indian: 'indian',
  Buddhist: 'buddhist',
  Coptic: 'coptic',
  Ethiopic: 'ethiopic',
  Minguo: 'roc',
};
/** Roughly which Gregorian year a year of each calendar falls in. */
const YEAR_SHIFT: Readonly<Record<string, (y: number) => number>> = {
  Hebrew: (y) => y - 3760,
  Islamic: (y) => Math.round(y * 0.970224 + 621.57),
  Persian: (y) => y + 621,
  Indian: (y) => y + 78,
  Buddhist: (y) => y - 543,
  Coptic: (y) => y + 284,
  Ethiopic: (y) => y + 8,
  Minguo: (y) => y + 1911,
};

const HEBREW_COMMON = ['Tishri', 'Heshvan', 'Kislev', 'Tevet', 'Shevat', 'Adar', 'Nisan', 'Iyar', 'Sivan', 'Tamuz', 'Av', 'Elul'];
const HEBREW_LEAP = ['Tishri', 'Heshvan', 'Kislev', 'Tevet', 'Shevat', 'Adar I', 'Adar II', 'Nisan', 'Iyar', 'Sivan', 'Tamuz', 'Av', 'Elul'];

/** The day a Julian-calendar date falls on, as milliseconds since 1970. */
function julianDay(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  const jdn = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
  return (jdn - 2440588) * DAY;
}

/** The start of the day a date of some calendar falls on; month and day are counted as that calendar counts them. */
export function exoticDay(calendar: string, year: number, month: number, day: number): number {
  if (calendar === 'Gregorian') return dayOf(year, month, day);
  if (calendar === 'Julian') return julianDay(year, month, day);
  const tag = INTL_CALENDAR[calendar];
  const shift = YEAR_SHIFT[calendar];
  if (!tag || !shift) throw new Error(`There is no calendar called ${calendar}. There are: ${CALENDARS.join(', ')}.`);
  const format = new Intl.DateTimeFormat(`en-u-ca-${tag}-nu-latn`, { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  if (!format.resolvedOptions().calendar.startsWith(tag.split('-')[0] as string)) throw new Error(`This system has no tables for the ${calendar} calendar.`);
  const fields = (ms: number): [number, number, number] => {
    const parts = format.formatToParts(new Date(ms));
    const value = (type: string) => parts.find((p) => p.type === type || (type === 'year' && (p.type as string) === 'relatedYear'))?.value ?? '';
    const y = Number(value('year'));
    // Hebrew months come by name: they are counted from Tishri, and a leap year has two Adars.
    const m = calendar === 'Hebrew' ? ((7 * y + 1) % 19 < 7 ? HEBREW_LEAP : HEBREW_COMMON).indexOf(value('month')) + 1 || Number.NaN : Number(value('month'));
    return [y, m, Number(value('day'))];
  };
  // The calendars all run forwards, so the day is found by halving between two days known to lie either side of it.
  const want = [year, month, day] as const;
  const before = (f: readonly [number, number, number]) => f[0] < want[0] || (f[0] === want[0] && (f[1] < want[1] || (f[1] === want[1] && f[2] < want[2])));
  let low = Math.floor(dayOf(shift(year) - 2, 1, 1) / DAY);
  let high = Math.floor(dayOf(shift(year) + 3, 1, 1) / DAY);
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (before(fields(mid * DAY))) low = mid;
    else high = mid;
  }
  const found = fields(high * DAY);
  if (found[0] !== year || found[1] !== month || found[2] !== day) throw new Error(`The ${calendar} calendar has no day ${day} of month ${month} in the year ${year}.`);
  return high * DAY;
}

/* -------------------------------------------------------------- triangles -- */

/** A triangle from any three of its angles (radians) and sides that pin it down; side A lies across from angle α, and so on. */
export function solveTriangle(given: { alpha?: number; beta?: number; gamma?: number; a?: number; b?: number; c?: number }): {
  alpha: number;
  beta: number;
  gamma: number;
  a: number;
  b: number;
  c: number;
} {
  let { alpha, beta, gamma, a, b, c } = given;
  const known = [alpha, beta, gamma, a, b, c].filter((x) => x !== undefined).length;
  if (known < 3) throw new Error('A triangle needs three of its sides and angles, a side among them.');
  if (a === undefined && b === undefined && c === undefined) throw new Error('Three angles give the shape of a triangle but not its size: give a side as well.');
  const sides = [a, b, c].filter((x) => x !== undefined).length;
  // Two angles: the third is what is left of the half turn.
  const angles = () => {
    if (alpha !== undefined && beta !== undefined && gamma === undefined) gamma = Math.PI - alpha - beta;
    else if (alpha !== undefined && gamma !== undefined && beta === undefined) beta = Math.PI - alpha - gamma;
    else if (beta !== undefined && gamma !== undefined && alpha === undefined) alpha = Math.PI - beta - gamma;
  };
  angles();
  const cosine = (x: number, y: number, z: number) => Math.acos(Math.max(-1, Math.min(1, (y * y + z * z - x * x) / (2 * y * z))));
  if (sides === 3) {
    alpha = cosine(a as number, b as number, c as number);
    beta = cosine(b as number, a as number, c as number);
    gamma = Math.PI - alpha - beta;
  } else if (sides === 2) {
    // Two sides and the angle between them, by the law of cosines.
    const between = (x: number, y: number, angle: number) => Math.sqrt(x * x + y * y - 2 * x * y * Math.cos(angle));
    if (a !== undefined && b !== undefined && gamma !== undefined) c = between(a, b, gamma);
    else if (a !== undefined && c !== undefined && beta !== undefined) b = between(a, c, beta);
    else if (b !== undefined && c !== undefined && alpha !== undefined) a = between(b, c, alpha);
    else {
      // Two sides and an angle across from one of them, by the law of sines (the sharper of the two answers).
      const across = (side: number, angle: number, other: number) => {
        const s = (other * Math.sin(angle)) / side;
        if (s > 1 + 1e-12) throw new Error('No triangle has those sides and that angle.');
        return Math.asin(Math.min(1, s));
      };
      if (a !== undefined && alpha !== undefined) {
        if (b !== undefined) beta = across(a, alpha, b);
        else gamma = across(a, alpha, c as number);
      } else if (b !== undefined && beta !== undefined) {
        if (a !== undefined) alpha = across(b, beta, a);
        else gamma = across(b, beta, c as number);
      } else if (c !== undefined && gamma !== undefined) {
        if (a !== undefined) alpha = across(c, gamma, a);
        else beta = across(c, gamma, b as number);
      } else throw new Error('Those three do not pin a triangle down.');
      angles();
    }
    if (a !== undefined && b !== undefined && c !== undefined) {
      alpha = cosine(a, b, c);
      beta = cosine(b, a, c);
      gamma = Math.PI - alpha - beta;
    }
  }
  if (alpha === undefined || beta === undefined || gamma === undefined) throw new Error('Those three do not pin a triangle down.');
  // One side and the angles: the others by the law of sines.
  const k = a !== undefined ? a / Math.sin(alpha) : b !== undefined ? b / Math.sin(beta) : (c as number) / Math.sin(gamma);
  const out = { alpha, beta, gamma, a: a ?? k * Math.sin(alpha), b: b ?? k * Math.sin(beta), c: c ?? k * Math.sin(gamma) };
  if (![out.alpha, out.beta, out.gamma, out.a, out.b, out.c].every((x) => Number.isFinite(x) && x > 0)) throw new Error('No triangle has those sides and angles.');
  return out;
}

const given = (a: Args, i: number): number | undefined => (a[i] === undefined || isNull(a[i] as Value) ? undefined : asNumber(a[i] as Value));
const opt = (name: string, nick: string) => maybe(N(name, nick));

/** The point where two lines of a plane cross: each a point and a direction. */
function cross2(p: Vec3, d: Vec3, q: Vec3, e: Vec3): Vec3 {
  const n = cross(d, e);
  const l = dot(n, n);
  if (l < 1e-24) return p;
  return add(p, scale(d, dot(cross(sub(q, p), e), n) / l));
}
const tri = (a: Args): [Vec3, Vec3, Vec3] => {
  const [A, Bp, Cp] = [point(a, 0), point(a, 1), point(a, 2)];
  if (length(cross(sub(Bp, A), sub(Cp, A))) < 1e-12) throw new Error('The three points lie on one line: they make no triangle.');
  return [A, Bp, Cp];
};
const TRI = [P('Point A', 'A'), P('Point B', 'B'), P('Point C', 'C')];

/* ------------------------------------------------------------------ paths -- */

type Rule =
  | { kind: 'is'; n: number }
  | { kind: 'any' }
  | { kind: 'rest' }
  | { kind: 'not'; n: number }
  | { kind: 'among'; list: readonly number[] }
  | { kind: 'range'; a: number; b: number }
  | { kind: 'less'; n: number; eq: boolean }
  | { kind: 'more'; n: number; eq: boolean };

/** A mask for paths: {0;?;*} with a number, ? for any one index, * for any run of them, !3, (1,2,5), (2 to 6), <4, >=2. */
export function pathMask(mask: string): readonly Rule[] {
  const inner = mask.trim().replace(/^\{/, '').replace(/\}$/, '').trim();
  if (inner === '') return [];
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of inner) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ';' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts.map((raw): Rule => {
    const s = raw.trim();
    if (s === '?') return { kind: 'any' };
    if (s === '*') return { kind: 'rest' };
    let m = /^!(-?\d+)$/.exec(s);
    if (m) return { kind: 'not', n: Number(m[1]) };
    m = /^\(\s*(-?\d+)\s+to\s+(-?\d+)\s*\)$/i.exec(s);
    if (m) return { kind: 'range', a: Math.min(Number(m[1]), Number(m[2])), b: Math.max(Number(m[1]), Number(m[2])) };
    m = /^\(([-\d,\s]+)\)$/.exec(s);
    if (m) return { kind: 'among', list: (m[1] as string).split(',').map((x) => Number(x.trim())) };
    m = /^(<=|>=|<|>)\s*(-?\d+)$/.exec(s);
    if (m) return (m[1] as string).startsWith('<') ? { kind: 'less', n: Number(m[2]), eq: m[1] === '<=' } : { kind: 'more', n: Number(m[2]), eq: m[1] === '>=' };
    if (/^-?\d+$/.test(s)) return { kind: 'is', n: Number(s) };
    throw new Error(`"${s}" is not something a path mask can hold: a number, ?, *, !3, (1,2,5), (2 to 6), <4 or >=2.`);
  });
}

export function pathFits(path: readonly number[], rules: readonly Rule[], pi = 0, ri = 0): boolean {
  if (ri === rules.length) return pi === path.length;
  const r = rules[ri] as Rule;
  if (r.kind === 'rest') {
    for (let k = pi; k <= path.length; k++) if (pathFits(path, rules, k, ri + 1)) return true;
    return false;
  }
  if (pi >= path.length) return false;
  const n = path[pi] as number;
  const ok =
    r.kind === 'any' ||
    (r.kind === 'is' && n === r.n) ||
    (r.kind === 'not' && n !== r.n) ||
    (r.kind === 'among' && r.list.includes(n)) ||
    (r.kind === 'range' && n >= r.a && n <= r.b) ||
    (r.kind === 'less' && (r.eq ? n <= r.n : n < r.n)) ||
    (r.kind === 'more' && (r.eq ? n >= r.n : n > r.n));
  return ok && pathFits(path, rules, pi + 1, ri + 1);
}

/** An offset for relative items: {0;+1}[-1] moves one branch on in the last index and one item back. */
export function relativeOffset(textIn: string): { path: number[]; item: number } {
  const m = /^\s*\{([^}]*)\}\s*(?:\[\s*([+-]?\d+)\s*\])?\s*$/.exec(textIn);
  if (!m) throw new Error(`"${textIn}" is not an offset such as {0;+1}[-1].`);
  const path = (m[1] as string).trim() === '' ? [] : (m[1] as string).split(';').map((s) => Number(s.trim()));
  if (!path.every((n) => Number.isInteger(n))) throw new Error(`"${textIn}" is not an offset such as {0;+1}[-1].`);
  return { path, item: Number(m[2] ?? 0) };
}

const flat = (t: Tree | undefined): Value[] => (t ?? []).flatMap((b) => b.items);
const first = (t: Tree | undefined): Value | undefined => flat(t)[0];
const sorted = (t: Tree): Branch[] =>
  [...t].sort((x, y) => {
    for (let i = 0; i < Math.max(x.path.length, y.path.length); i++) {
      const d = (x.path[i] ?? -1) - (y.path[i] ?? -1);
      if (d) return d;
    }
    return 0;
  });
/** Branches of one path joined, in the order of their paths. */
function gathered(branches: readonly Branch[]): Tree {
  const by = new Map<string, Branch>();
  for (const b of branches) {
    const k = pathKey(b.path);
    const old = by.get(k);
    by.set(k, old ? { path: b.path, items: [...old.items, ...b.items] } : b);
  }
  return sorted([...by.values()]);
}

/** A line of the Path Mapper: {A;B}(i) -> {B;A}(i).  Letters stand for the indices of a path, i for the place of an item. */
export function mapPaths(tree: Tree, rule: string): Tree {
  const m = /^\s*\{([^}]*)\}\s*(?:\(\s*([A-Za-z_]\w*)\s*\))?\s*->\s*\{([^}]*)\}\s*(?:\(([^)]*)\))?\s*$/.exec(rule);
  if (!m) throw new Error(`"${rule}" is not a mapping such as {A;B}(i) -> {B;A}(i).`);
  const names = (m[1] as string).trim() === '' ? [] : (m[1] as string).split(';').map((s) => s.trim());
  const itemName = (m[2] ?? 'i').toLowerCase();
  const targets = (m[3] as string).trim() === '' ? [] : (m[3] as string).split(';').map((s) => s.trim());
  const itemTarget = m[4]?.trim();
  const out: { path: number[]; at: number; v: Value }[] = [];
  const total = tree.reduce((n, b) => n + b.items.length, 0);
  for (const b of tree) {
    if (b.path.length !== names.length) throw new Error(`The mapping reads paths of ${names.length} ${names.length === 1 ? 'index' : 'indices'}, and ${pathText(b.path)} has ${b.path.length}.`);
    const vars: Record<string, number> = { path_count: tree.length, item_count: b.items.length, total_count: total };
    names.forEach((name, k) => {
      if (/^-?\d+$/.test(name)) {
        if (Number(name) !== b.path[k]) throw new Error(`The mapping reads ${name} where ${pathText(b.path)} has ${b.path[k]}.`);
      } else vars[name.toLowerCase()] = b.path[k] as number;
    });
    b.items.forEach((v, i) => {
      const all = { ...vars, [itemName]: i };
      const path = targets.map((t) => Math.round(evaluateExpression(t, all)));
      out.push({ path, at: itemTarget ? Math.round(evaluateExpression(itemTarget, all)) : i, v });
    });
  }
  const by = new Map<string, { path: number[]; items: { at: number; v: Value }[] }>();
  for (const o of out) {
    const k = pathKey(o.path);
    if (!by.has(k)) by.set(k, { path: o.path, items: [] });
    by.get(k)?.items.push({ at: o.at, v: o.v });
  }
  return sorted([...by.values()].map((b) => ({ path: b.path, items: b.items.sort((x, y) => x.at - y.at).map((x) => x.v) })));
}

/* -------------------------------------------------------------- sequences -- */

/** The nth word of an alphabet counted the way spreadsheet columns are: a, b … z, aa, ab … */
export function charWord(n: number, pool: string): string {
  const letters = [...pool];
  let out = '';
  let k = n;
  for (;;) {
    out = (letters[k % letters.length] as string) + out;
    k = Math.floor(k / letters.length) - 1;
    if (k < 0) return out;
  }
}

/** A value between two of a kind: numbers, points, vectors, colours, domains, times and complex numbers. */
export function between(a: Value, b: Value, t: number): Value {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (typeof a === 'object' && typeof b === 'object') {
    if (a.t === 'pt' && b.t === 'pt') return pt(lerp(a.p, b.p, t));
    if (a.t === 'vec' && b.t === 'vec') return vecOf(lerp(a.v, b.v, t));
    if (a.t === 'dom' && b.t === 'dom') return domOf(a.a + (b.a - a.a) * t, a.b + (b.b - a.b) * t);
    if (a.t === 'time' && b.t === 'time') return timeOf(a.ms + (b.ms - a.ms) * t);
    if (a.t === 'cx' && b.t === 'cx') return cxOf(a.re + (b.re - a.re) * t, a.im + (b.im - a.im) * t);
  }
  if (typeof a === 'string' && typeof b === 'string') {
    const [x, y] = [asColour(a), asColour(b)];
    return colourText({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t, a: x.a + (y.a - x.a) * t });
  }
  throw new Error(`There is nothing between ${describe(a)} and ${describe(b)}: they are not of one kind that can be mixed.`);
}

/** How unlike two values are: numbers by their difference, points by their distance, text by the letters to change. */
function unlike(a: Value, b: Value): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (typeof a === 'object' && typeof b === 'object' && a.t === 'pt' && b.t === 'pt') return dist(a.p, b.p);
  if (typeof a === 'object' && typeof b === 'object' && a.t === 'vec' && b.t === 'vec') return dist(a.v, b.v);
  if (typeof a === 'string' && typeof b === 'string') {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0] as number;
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const keep = row[j] as number;
        row[j] = Math.min((row[j] as number) + 1, (row[j - 1] as number) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = keep;
      }
    }
    return row[b.length] as number;
  }
  return keyOf(a) === keyOf(b) ? 0 : Number.POSITIVE_INFINITY;
}

const cast = (id: string, name: string, help: string, portIn: ReturnType<typeof D>, kind: string, f: (v: Value) => Value): ComponentDef =>
  comp(id, name, 'Params', help, [portIn], [O(portIn.name, portIn.nick, kind)], (a) => [f(a[0] as Value)]);

export const DATA_COMPONENTS: readonly ComponentDef[] = [
  /* ------------------------------------------------------- maths: domains -- */
  comp('m.dom2', 'Construct Domain²', 'Maths', 'A domain of two directions from a domain for each.', [DOM('Domain U', 'U'), DOM('Domain V', 'V')], [O('Domain', 'I²', 'domain2')], (a) => [
    dom2Of(asDomain(a[0] as Value), asDomain(a[1] as Value)),
  ]),
  comp(
    'm.dom2n',
    'Construct Domain² (numbers)',
    'Maths',
    'A domain of two directions from where each starts and ends.',
    [N('U start', 'U0', 0), N('U end', 'U1', 1), N('V start', 'V0', 0), N('V end', 'V1', 1)],
    [O('Domain', 'I²', 'domain2')],
    (a) => [dom2Of({ a: num(a, 0), b: num(a, 1) }, { a: num(a, 2), b: num(a, 3) })],
  ),
  comp('m.dedom2', 'Deconstruct Domain²', 'Maths', 'The two domains a domain of two directions is made of.', [D2('Domain', 'I')], [O('Domain U', 'U', 'domain'), O('Domain V', 'V', 'domain')], (a) => {
    const d = asDomain2(a[0] as Value);
    return [domOf(d.u.a, d.u.b), domOf(d.v.a, d.v.b)];
  }),
  comp(
    'm.dedom2n',
    'Deconstruct Domain² (numbers)',
    'Maths',
    'Where each direction of a domain of two directions starts and ends.',
    [D2('Domain', 'I')],
    [O('U start', 'U0', 'number'), O('U end', 'U1', 'number'), O('V start', 'V0', 'number'), O('V end', 'V1', 'number')],
    (a) => {
      const d = asDomain2(a[0] as Value);
      return [d.u.a, d.u.b, d.v.a, d.v.b];
    },
  ),
  comp('m.bounds2', 'Bounds 2D', 'Maths', 'The domain of two directions that a list of points spans in x and in y.', [many(P('Coordinates', 'C'))], [O('Domain', 'I', 'domain2')], (a) => {
    const p = points(a, 0);
    if (!p.length) throw new Error('There are no points to find the bounds of.');
    return [dom2Of({ a: Math.min(...p.map((q) => q[0])), b: Math.max(...p.map((q) => q[0])) }, { a: Math.min(...p.map((q) => q[1])), b: Math.max(...p.map((q) => q[1])) })];
  }),
  comp(
    'm.divdom2',
    'Divide Domain²',
    'Maths',
    'A domain of two directions cut into equal parts each way: U parts by V parts, row after row along U.',
    [D2('Domain', 'I'), I('U Count', 'U', 10), I('V Count', 'V', 10)],
    [O('Segments', 'S', 'domain2')],
    (a) => {
      const d = asDomain2(a[0] as Value);
      const [nu, nv] = [whole('The count along U', int(a, 1), 1), whole('The count along V', int(a, 2), 1)];
      const out: Value[] = [];
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++)
          out.push(
            dom2Of({ a: d.u.a + ((d.u.b - d.u.a) * i) / nu, b: d.u.a + ((d.u.b - d.u.a) * (i + 1)) / nu }, { a: d.v.a + ((d.v.b - d.v.a) * j) / nv, b: d.v.a + ((d.v.b - d.v.a) * (j + 1)) / nv }),
          );
      return [out];
    },
  ),

  /* ------------------------------------------------------ maths: matrices -- */
  comp(
    'm.matrix',
    'Construct Matrix',
    'Maths',
    'A matrix of so many rows and columns from its numbers, row after row; without numbers it is the identity.',
    [I('Rows', 'R', 3), I('Columns', 'C', 3), maybe(many(N('Values', 'V')))],
    [O('Matrix', 'M', 'matrix')],
    (a) => {
      const [rows, cols] = [whole('The number of rows', int(a, 0), 1), whole('The number of columns', int(a, 1), 1)];
      const v = nums(a, 2);
      if (v.length && v.length !== rows * cols) throw new Error(`A matrix of ${rows} by ${cols} takes ${rows * cols} numbers; ${v.length} were given.`);
      return [matrixOf(rows, cols, v.length ? v : Array.from({ length: rows * cols }, (_, i) => (Math.floor(i / cols) === i % cols ? 1 : 0)))];
    },
  ),
  comp(
    'm.dematrix',
    'Deconstruct Matrix',
    'Maths',
    'The rows, columns and numbers of a matrix.',
    [MX()],
    [O('Rows', 'R', 'integer'), O('Columns', 'C', 'integer'), O('Values', 'V', 'number')],
    (a) => {
      const m = asMatrix(a[0] as Value);
      return [m.rows, m.cols, [...m.v]];
    },
  ),
  comp('m.showmatrix', 'Display Matrix', 'Maths', 'A matrix written out, a line of text for each row.', [MX()], [O('Text', 'T', 'text')], (a) => {
    const m = asMatrix(a[0] as Value);
    const cells = m.v.map((x) => describe(Number(x.toPrecision(6))));
    const wide = Math.max(...cells.map((c) => c.length));
    return [
      Array.from({ length: m.rows }, (_, r) =>
        cells
          .slice(r * m.cols, (r + 1) * m.cols)
          .map((c) => c.padStart(wide))
          .join('  '),
      ),
    ];
  }),
  comp(
    'm.invmatrix',
    'Invert Matrix',
    'Maths',
    'The inverse of a square matrix, and whether it has one.',
    [MX(), N('Tolerance', 't', 1e-12)],
    [O('Matrix', 'M', 'matrix'), O('Success', 'S', 'boolean')],
    (a) => {
      const m = asMatrix(a[0] as Value);
      const inv = invertMatrix(m, num(a, 1));
      return [inv ? matrixOf(m.rows, m.cols, inv) : NULL, inv !== null];
    },
  ),
  comp('m.transpose', 'Transpose Matrix', 'Maths', 'A matrix with its rows and columns changed over.', [MX()], [O('Matrix', 'M', 'matrix')], (a) => {
    const m = asMatrix(a[0] as Value);
    return [
      matrixOf(
        m.cols,
        m.rows,
        Array.from({ length: m.rows * m.cols }, (_, i) => cell(m, i % m.rows, Math.floor(i / m.rows))),
      ),
    ];
  }),
  comp('m.swapcols', 'Swap Columns', 'Maths', 'A matrix with two of its columns changed over.', [MX(), I('Column A', 'A', 0), I('Column B', 'B', 1)], [O('Matrix', 'M', 'matrix')], (a) => {
    const m = asMatrix(a[0] as Value);
    const [x, y] = [int(a, 1), int(a, 2)];
    if (x < 0 || y < 0 || x >= m.cols || y >= m.cols) throw new Error(`The matrix has columns 0 to ${m.cols - 1}.`);
    return [
      matrixOf(
        m.rows,
        m.cols,
        m.v.map((_v, i) => cell(m, Math.floor(i / m.cols), i % m.cols === x ? y : i % m.cols === y ? x : i % m.cols)),
      ),
    ];
  }),
  comp('m.swaprows', 'Swap Rows', 'Maths', 'A matrix with two of its rows changed over.', [MX(), I('Row A', 'A', 0), I('Row B', 'B', 1)], [O('Matrix', 'M', 'matrix')], (a) => {
    const m = asMatrix(a[0] as Value);
    const [x, y] = [int(a, 1), int(a, 2)];
    if (x < 0 || y < 0 || x >= m.rows || y >= m.rows) throw new Error(`The matrix has rows 0 to ${m.rows - 1}.`);
    return [
      matrixOf(
        m.rows,
        m.cols,
        m.v.map((_v, i) => {
          const r = Math.floor(i / m.cols);
          return cell(m, r === x ? y : r === y ? x : r, i % m.cols);
        }),
      ),
    ];
  }),

  /* --------------------------------------------------------- maths: logic -- */
  comp('m.majority', 'Gate Majority', 'Maths', 'True when at least two of the three are true.', [B('A', 'A', false), B('B', 'B', false), B('C', 'C', false)], [O('Result', 'R', 'boolean')], (a) => [
    [bool(a, 0), bool(a, 1), bool(a, 2)].filter(Boolean).length >= 2,
  ]),
  {
    ...comp(
      'm.eval',
      'Evaluate',
      'Maths',
      'A formula given as text, worked out for its inputs: + − * / ^ %, sin, cos, sqrt, min, max, pi and the rest of what Expression takes. The inputs can be more or fewer than x, y and z, and be given names of your own.',
      [T('Expression', 'F', 'x'), N('x', 'x', 0), N('y', 'y', 0), N('z', 'z', 0)],
      [O('Result', 'r', 'number')],
      (a, node) => [evaluateExpression(text(a, 0) || 'x', Object.fromEntries(a.slice(1).map((_, k) => [variableNames(node)[k] ?? letter(k).toLowerCase(), num(a, k + 1)])))],
    ),
    settings: [{ key: 'settings.names', label: 'Names of the inputs', kind: 'text', fallback: 'x, y, z' }],
    grows: { side: 'inputs', port: (k, data) => N(variableNames(data)[k] ?? letter(k).toLowerCase(), variableNames(data)[k] ?? letter(k).toLowerCase(), 0), first: 3, least: 1 },
  },

  /* --------------------------------------------------------- maths: dates -- */
  comp(
    'm.date',
    'Construct Date',
    'Maths',
    'A date and time of day from its year, month, day, hour, minute and second.',
    [I('Year', 'Y', 2026), I('Month', 'M', 1), I('Day', 'D', 1), I('Hour', 'h', 0), I('Minute', 'm', 0), N('Second', 's', 0)],
    [O('Date', 'D', 'time')],
    (a) => [timeOf(dayOf(int(a, 0), int(a, 1), int(a, 2)) + (int(a, 3) * 3600 + int(a, 4) * 60 + num(a, 5)) * 1000)],
  ),
  comp(
    'm.exotic',
    'Construct Exotic Date',
    'Maths',
    `A date given in another calendar, counted as that calendar counts its months and days: ${CALENDARS.map((c, i) => `${i} ${c}`).join(', ')}. Hebrew months are counted from Tishri, a leap year having thirteen.`,
    [I('Year', 'Y', 5787), I('Month', 'M', 1), I('Day', 'D', 1), I('Calendar', 'C', 2)],
    [O('Time', 'T', 'time')],
    (a) => {
      const c = CALENDARS[int(a, 3)];
      if (!c) throw new Error(`Calendars are numbered 0 to ${CALENDARS.length - 1}: ${CALENDARS.map((x, i) => `${i} ${x}`).join(', ')}.`);
      return [timeOf(exoticDay(c, int(a, 0), int(a, 1), int(a, 2)))];
    },
  ),
  comp('m.time', 'Construct Time', 'Maths', 'A time of day from its hour, minute and second.', [I('Hour', 'H', 0), I('Minute', 'M', 0), N('Second', 'S', 0)], [O('Time', 'T', 'time')], (a) => [
    timeOf((int(a, 0) * 3600 + int(a, 1) * 60 + num(a, 2)) * 1000),
  ]),
  comp(
    'm.smoothtime',
    'Construct Smooth Time',
    'Maths',
    'A length of time from days, hours, minutes and seconds that need not be whole: a day and a half, 0.25 hours.',
    [N('Days', 'D', 0), N('Hours', 'H', 0), N('Minutes', 'M', 0), N('Seconds', 'S', 0)],
    [O('Time', 'T', 'time')],
    (a) => [timeOf(num(a, 0) * DAY + num(a, 1) * 3600000 + num(a, 2) * 60000 + num(a, 3) * 1000)],
  ),
  comp(
    'm.dedate',
    'Deconstruct Date',
    'Maths',
    'The year, month, day, hour, minute and second of a date.',
    [TM('Date', 'D')],
    [O('Year', 'Y', 'integer'), O('Month', 'M', 'integer'), O('Day', 'D', 'integer'), O('Hour', 'h', 'integer'), O('Minute', 'm', 'integer'), O('Second', 's', 'number')],
    (a) => {
      const ms = time(a, 0);
      const d = new Date(ms);
      return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds() + d.getUTCMilliseconds() / 1000];
    },
  ),
  comp('m.combine', 'Combine Date & Time', 'Maths', 'The day of one with the time of day of another.', [TM('Date', 'D'), TM('Time', 'T')], [O('Result', 'R', 'time')], (a) => {
    const [d, t] = [time(a, 0), time(a, 1)];
    return [timeOf(Math.floor(d / DAY) * DAY + (((t % DAY) + DAY) % DAY))];
  }),
  comp(
    'm.daterange',
    'Date Range',
    'Maths',
    'So many dates from one to another, evenly apart, both ends among them.',
    [TM('Time A', 'A'), TM('Time B', 'B'), I('Count', 'N', 10)],
    [O('Range', 'R', 'time')],
    (a) => {
      const [from, to, n] = [time(a, 0), time(a, 1), whole('The count', int(a, 2), 1)];
      return [Array.from({ length: n }, (_, i) => timeOf(n === 1 ? from : from + ((to - from) * i) / (n - 1)))];
    },
  ),
  comp(
    'm.interpdate',
    'Interpolate Date',
    'Maths',
    'The time a part of the way from one to another: 0 is the first, 1 the second.',
    [TM('Date A', 'A'), TM('Date B', 'B'), N('Interpolation', 't', 0.5)],
    [O('Date', 'D', 'time')],
    (a) => [timeOf(time(a, 0) + (time(a, 1) - time(a, 0)) * num(a, 2))],
  ),

  /* ----------------------------------------------------- maths: triangles -- */
  comp(
    'm.right',
    'Right Trigonometry',
    'Maths',
    'A right-angled triangle from any two of its two sharp angles (α across from leg P, β across from leg Q), its legs and its long side R, a side among them. Angles are in radians.',
    [opt('Alpha', 'α'), opt('Beta', 'β'), opt('P length', 'P'), opt('Q length', 'Q'), opt('R length', 'R')],
    [O('Alpha', 'α', 'number'), O('Beta', 'β', 'number'), O('P length', 'P', 'number'), O('Q length', 'Q', 'number'), O('R length', 'R', 'number')],
    (a) => {
      const [alpha, beta, p, q, r] = [given(a, 0), given(a, 1), given(a, 2), given(a, 3), given(a, 4)];
      if ([alpha, beta, p, q, r].filter((x) => x !== undefined).length < 2) throw new Error('A right-angled triangle needs two of its angles and sides, a side among them.');
      const t = solveTriangle({
        alpha: alpha ?? (beta !== undefined ? Math.PI / 2 - beta : undefined),
        beta: beta ?? (alpha !== undefined ? Math.PI / 2 - alpha : undefined),
        gamma: Math.PI / 2,
        a: p,
        b: q,
        c: r,
      });
      return [t.alpha, t.beta, t.a, t.b, t.c];
    },
  ),
  comp(
    'm.triangle',
    'Triangle Trigonometry',
    'Maths',
    'A triangle from any three of its angles and sides that pin it down, a side among them. Side A lies across from angle α, B from β, C from γ; angles are in radians.',
    [opt('Alpha', 'α'), opt('Beta', 'β'), opt('Gamma', 'γ'), opt('A length', 'A'), opt('B length', 'B'), opt('C length', 'C')],
    [O('Alpha', 'α', 'number'), O('Beta', 'β', 'number'), O('Gamma', 'γ', 'number'), O('A length', 'A', 'number'), O('B length', 'B', 'number'), O('C length', 'C', 'number')],
    (a) => {
      const t = solveTriangle({ alpha: given(a, 0), beta: given(a, 1), gamma: given(a, 2), a: given(a, 3), b: given(a, 4), c: given(a, 5) });
      return [t.alpha, t.beta, t.gamma, t.a, t.b, t.c];
    },
  ),
  comp(
    'm.centroid',
    'Centroid',
    'Maths',
    'Where the three medians of a triangle meet, and the medians: each from a corner to the middle of the side across.',
    TRI,
    [O('Centroid', 'C', 'point'), O('Median from A', 'AM', 'line'), O('Median from B', 'BM', 'line'), O('Median from C', 'CM', 'line')],
    (a) => {
      const [A, Bp, Cp] = tri(a);
      return [pt(scale(add(add(A, Bp), Cp), 1 / 3)), lineOf(A, lerp(Bp, Cp, 0.5)), lineOf(Bp, lerp(A, Cp, 0.5)), lineOf(Cp, lerp(A, Bp, 0.5))];
    },
  ),
  comp(
    'm.circumcentre',
    'Circumcentre',
    'Maths',
    'The centre of the circle through the three corners of a triangle, and the lines to it from the middle of each side: they stand square to the sides.',
    TRI,
    [O('Circumcentre', 'C', 'point'), O('Bisector of AB', 'AB', 'line'), O('Bisector of BC', 'BC', 'line'), O('Bisector of CA', 'CA', 'line')],
    (a) => {
      const [A, Bp, Cp] = tri(a);
      const n = cross(sub(Bp, A), sub(Cp, A));
      const [mab, mbc] = [lerp(A, Bp, 0.5), lerp(Bp, Cp, 0.5)];
      const centre = cross2(mab, cross(n, sub(Bp, A)), mbc, cross(n, sub(Cp, Bp)));
      return [pt(centre), lineOf(mab, centre), lineOf(mbc, centre), lineOf(lerp(Cp, A, 0.5), centre)];
    },
  ),
  comp(
    'm.incentre',
    'Incentre',
    'Maths',
    'The centre of the circle that touches all three sides of a triangle, and the lines from the corners that halve its angles, each run to the side across.',
    TRI,
    [O('Incentre', 'I', 'point'), O('Bisector at A', 'AB', 'line'), O('Bisector at B', 'BB', 'line'), O('Bisector at C', 'CB', 'line')],
    (a) => {
      const [A, Bp, Cp] = tri(a);
      const [la, lb, lc] = [dist(Bp, Cp), dist(A, Cp), dist(A, Bp)];
      // The bisector at a corner meets the side across where it divides it as the two sides beside it.
      return [
        pt(scale(add(add(scale(A, la), scale(Bp, lb)), scale(Cp, lc)), 1 / (la + lb + lc))),
        lineOf(A, lerp(Bp, Cp, lc / (lb + lc))),
        lineOf(Bp, lerp(A, Cp, lc / (la + lc))),
        lineOf(Cp, lerp(A, Bp, lb / (la + lb))),
      ];
    },
  ),
  comp(
    'm.orthocentre',
    'Orthocentre',
    'Maths',
    'Where the three heights of a triangle meet, and the heights: each from a corner square onto the side across.',
    TRI,
    [O('Orthocentre', 'O', 'point'), O('Height from A', 'AB', 'line'), O('Height from B', 'BC', 'line'), O('Height from C', 'CA', 'line')],
    (a) => {
      const [A, Bp, Cp] = tri(a);
      const foot = (p: Vec3, q: Vec3, r: Vec3): Vec3 => add(q, scale(sub(r, q), dot(sub(p, q), sub(r, q)) / dot(sub(r, q), sub(r, q))));
      const [fa, fb, fc] = [foot(A, Bp, Cp), foot(Bp, A, Cp), foot(Cp, A, Bp)];
      const n = cross(sub(Bp, A), sub(Cp, A));
      return [pt(cross2(A, cross(n, sub(Cp, Bp)), Bp, cross(n, sub(Cp, A)))), lineOf(A, fa), lineOf(Bp, fb), lineOf(Cp, fc)];
    },
  ),

  /* ---------------------------------------------------------- maths: util -- */
  comp(
    'm.blur',
    'Blur Numbers',
    'Maths',
    'A list of numbers smoothed by moving each towards the mean of its two neighbours, so many times over. Lock keeps the first and last as they are; Wrap takes the list as a ring.',
    [many(N('Numbers', 'N')), N('Strength', 'S', 0.5), I('Iterations', 'I', 1), B('Lock', 'L', false), B('Wrap', 'W', false)],
    [O('Numbers', 'N', 'number')],
    (a) => {
      let v = nums(a, 0);
      const s = Math.max(0, Math.min(1, num(a, 1)));
      const [lock, wrap] = [bool(a, 3), bool(a, 4)];
      for (let k = 0; k < Math.max(0, Math.min(10000, int(a, 2))); k++) {
        v = v.map((x, i) => {
          if (lock && (i === 0 || i === v.length - 1)) return x;
          const left = v[i - 1] ?? (wrap ? (v[v.length - 1] as number) : x);
          const right = v[i + 1] ?? (wrap ? (v[0] as number) : x);
          return x + ((left + right) / 2 - x) * s;
        });
      }
      return [v];
    },
  ),
  comp(
    'm.interp',
    'Interpolate data',
    'Maths',
    'A value part of the way along a list: 0 is the first, 1 the last, and between two neighbours their mix. Numbers, points, vectors, colours, domains and times can be mixed.',
    [many(D('Data', 'D')), N('Parameter', 't', 0.5)],
    [O('Value', 'V')],
    (a) => {
      const list = items(a, 0);
      if (!list.length) throw new Error('There is nothing to interpolate.');
      const at = Math.max(0, Math.min(1, num(a, 1))) * (list.length - 1);
      const i = Math.min(list.length - 2, Math.floor(at));
      return [list.length === 1 ? (list[0] as Value) : between(list[i] as Value, list[i + 1] as Value, at - i)];
    },
  ),
  comp('m.cx', 'Create Complex', 'Maths', 'A complex number from its real and imaginary parts.', [N('Real', 'R', 0), N('Imaginary', 'i', 0)], [O('Complex', 'C', 'complex')], (a) => [
    cxOf(num(a, 0), num(a, 1)),
  ]),
  comp('m.cxparts', 'Complex Components', 'Maths', 'The real and imaginary parts of a complex number.', [CX()], [O('Real', 'R', 'number'), O('Imaginary', 'i', 'number')], (a) => {
    const c = asComplex(a[0] as Value);
    return [c.re, c.im];
  }),
  comp('m.cxconj', 'Complex Conjugate', 'Maths', 'A complex number with its imaginary part turned over.', [CX()], [O('Conjugate', 'C', 'complex')], (a) => {
    const c = asComplex(a[0] as Value);
    return [cxOf(c.re, -c.im || 0)];
  }),
  comp('m.cxmod', 'Complex Modulus', 'Maths', 'How far a complex number lies from nought.', [CX()], [O('Modulus', 'M', 'number')], (a) => {
    const c = asComplex(a[0] as Value);
    return [Math.hypot(c.re, c.im)];
  }),
  comp('m.cxarg', 'Complex Argument', 'Maths', 'The angle of a complex number, in radians, turned from the real axis.', [CX()], [O('Argument', 'A', 'number')], (a) => {
    const c = asComplex(a[0] as Value);
    return [Math.atan2(c.im, c.re)];
  }),

  /* ------------------------------------------------------------ sets: list -- */
  {
    ...comp(
      's.null',
      'Null Item',
      'Sets',
      'Whether an item is a null, or something that makes no sense (a number that is not one, an empty text), and what it is in words.',
      [D('Item', 'I')],
      [O('Null flags', 'N', 'boolean'), O('Invalid flags', 'X', 'boolean'), O('Description', 'D', 'text')],
      (a) => {
        const v = a[0] as Value;
        const nul = isNull(v);
        const invalid = nul || (typeof v === 'number' && !Number.isFinite(v)) || v === '';
        return [nul, invalid, nul ? 'A null' : invalid ? `Not valid: ${describe(v) || 'empty text'}` : describe(v)];
      },
    ),
    nulls: true,
  },
  {
    ...comp(
      's.replacenulls',
      'Replace Nulls',
      'Sets',
      'A list with each null in it replaced: by the replacement at the same place, or the last replacement when there are fewer.',
      [many(D('Items', 'I')), many(D('Replacements', 'R'))],
      [O('Items', 'I'), O('Count', 'N', 'integer')],
      (a) => {
        const [list, fresh] = [items(a, 0), items(a, 1)];
        if (!fresh.length) throw new Error('There is nothing to put in place of the nulls.');
        let n = 0;
        const out = list.map((v, i) => {
          if (!isNull(v)) return v;
          n++;
          return fresh[Math.min(i, fresh.length - 1)] as Value;
        });
        return [out, n];
      },
    ),
    nulls: true,
  },
  {
    ...comp(
      's.pick',
      "Pick'n'Choose",
      'Sets',
      'A list picked item by item from several: the pattern says which stream each place is taken from (0, 1 or 2), and the item is the one at that same place.',
      [many(I('Pattern', 'P')), maybe(many(D('Stream 0', '0'))), maybe(many(D('Stream 1', '1'))), maybe(many(D('Stream 2', '2')))],
      [O('Result', 'R')],
      (a) => {
        const streams = a.slice(1).map((_, k) => items(a, k + 1));
        return [
          nums(a, 0).map((which, i) => {
            const s = streams[Math.round(which)];
            if (!s) throw new Error(`The pattern asks for stream ${which}; there are streams 0 to ${streams.length - 1}.`);
            return s[i] ?? NULL;
          }),
        ];
      },
    ),
    nulls: true,
    grows: { side: 'inputs', port: (k) => maybe(many(D(`Stream ${k}`, String(k)))), first: 3, least: 2 },
  },

  /* -------------------------------------------------------- sets: sequence -- */
  comp(
    's.charseq',
    'Char Sequence',
    'Sets',
    'So many words counted through an alphabet as the columns of a spreadsheet are: a, b … z, aa, ab …',
    [I('Count', 'L', 5), T('Char Pool', 'P', 'abcdefghijklmnopqrstuvwxyz'), maybe(T('Format', 'F'))],
    [O('Sequence', 'S', 'text')],
    (a) => {
      const pool = text(a, 1);
      if (!pool) throw new Error('The pool of characters is empty.');
      const format = a[2] === undefined ? '' : text(a, 2);
      return [Array.from({ length: Math.max(0, Math.min(100000, int(a, 0))) }, (_, i) => (format ? format.replace(/\{0\}/g, charWord(i, pool)) : charWord(i, pool)))];
    },
  ),
  comp(
    's.sequence',
    'Sequence',
    'Sets',
    'Numbers each worked out from the ones before by a formula: x is the last number, y the one before it, z the one before that, i the place of the new one. The first numbers are given.',
    [T('Notation', 'N', 'x+y'), I('Length', 'L', 10), many(N('Initial', 'I'))],
    [O('Sequence', 'S', 'number')],
    (a) => {
      const out = nums(a, 2).slice();
      const n = Math.max(0, Math.min(100000, int(a, 1)));
      const formula = text(a, 0) || 'x';
      while (out.length < n) out.push(evaluateExpression(formula, { x: out[out.length - 1] ?? 0, y: out[out.length - 2] ?? 0, z: out[out.length - 3] ?? 0, i: out.length }));
      return [out.slice(0, n)];
    },
  ),

  /* ------------------------------------------------------------ sets: sets -- */
  comp('s.symdiff', 'Set Difference (S)', 'Sets', 'What is in one set or the other but not in both.', [many(D('Set A', 'A')), many(D('Set B', 'B'))], [O('ExDifference', 'X')], (a) => {
    const [x, y] = [items(a, 0), items(a, 1)];
    const [kx, ky] = [new Set(x.map(keyOf)), new Set(y.map(keyOf))];
    const seen = new Set<string>();
    return [[...x.filter((v) => !ky.has(keyOf(v))), ...y.filter((v) => !kx.has(keyOf(v)))].filter((v) => !seen.has(keyOf(v)) && Boolean(seen.add(keyOf(v))))];
  }),
  comp('s.setmajority', 'Set Majority', 'Sets', 'What is in at least two of three sets.', [many(D('Set A', 'A')), many(D('Set B', 'B')), many(D('Set C', 'C'))], [O('Result', 'R')], (a) => {
    const sets = [items(a, 0), items(a, 1), items(a, 2)];
    const keys = sets.map((s) => new Set(s.map(keyOf)));
    const seen = new Set<string>();
    return [sets.flat().filter((v) => keys.filter((k) => k.has(keyOf(v))).length >= 2 && !seen.has(keyOf(v)) && Boolean(seen.add(keyOf(v))))];
  }),
  comp(
    's.findsimilar',
    'Find similar member',
    'Sets',
    'The member of a set most like something: numbers by their difference, points by their distance, text by the letters to change.',
    [D('Data', 'D'), many(D('Set', 'S'))],
    [O('Hit', 'H'), O('Index', 'i', 'integer')],
    (a) => {
      const set = items(a, 1);
      if (!set.length) throw new Error('The set is empty.');
      let best = 0;
      set.forEach((v, i) => {
        if (unlike(a[0] as Value, v) < unlike(a[0] as Value, set[best] as Value)) best = i;
      });
      return [set[best] as Value, best];
    },
  ),
  comp(
    's.keyvalue',
    'Key/Value Search',
    'Sets',
    'The value that goes with a key: keys and values are two lists of one length.',
    [many(D('Keys', 'K')), many(D('Values', 'V')), D('Search', 'S')],
    [O('Result', 'R')],
    (a) => {
      const [keys, values] = [items(a, 0), items(a, 1)];
      if (keys.length !== values.length) throw new Error(`There are ${keys.length} keys and ${values.length} values: there should be one value to each key.`);
      const at = keys.findIndex((k) => keyOf(k) === keyOf(a[2] as Value));
      return [at < 0 ? NULL : (values[at] as Value)];
    },
  ),
  {
    id: 's.cartesian',
    name: 'Carthesian Product',
    category: 'Sets',
    help: 'Every member of one set paired with every member of another: the pair of member i of A and member j of B is the branch {i;j}.',
    inputs: [many(D('Set A', 'A')), many(D('Set B', 'B'))],
    outputs: [O('Product', 'P')],
    trees: (inputs) => {
      const [x, y] = [flat(inputs[0]), flat(inputs[1])];
      return [x.flatMap((v, i) => y.map((w, j) => ({ path: [i, j], items: [v, w] })))];
    },
    gh: ['Cartesian Product'],
  },

  /* ------------------------------------------------------------ sets: tree -- */
  {
    id: 's.trimtree',
    name: 'Trim Tree',
    category: 'Sets',
    help: 'A tree made simpler by dropping the last indices of its paths, so many of them, and joining the branches that then share a path.',
    inputs: [D('Tree', 'T'), I('Depth', 'D', 1)],
    outputs: [O('Tree', 'T')],
    trees: (inputs) => {
      const depth = Math.max(0, Math.round(asNumber(first(inputs[1]) ?? 1)));
      return [gathered((inputs[0] ?? []).map((b) => ({ path: b.path.length > depth ? b.path.slice(0, b.path.length - depth) : [0], items: b.items })))];
    },
  },
  {
    id: 's.unflatten',
    name: 'Unflatten Tree',
    category: 'Sets',
    help: 'A flat list dealt out into the branches of a guide tree: each branch takes as many items as the guide has there. What is left over goes into the last.',
    inputs: [D('Tree', 'T'), D('Guide', 'G')],
    outputs: [O('Tree', 'T')],
    trees: (inputs) => {
      const all = flat(inputs[0]);
      const guide = inputs[1] ?? [];
      if (!guide.length) return [all.length ? [{ path: [0], items: all }] : []];
      let at = 0;
      return [
        guide.map((b, i) => {
          const taken = i === guide.length - 1 ? all.slice(at) : all.slice(at, at + b.items.length);
          at += b.items.length;
          return { path: b.path, items: taken };
        }),
      ];
    },
  },
  {
    id: 's.matchtree',
    name: 'Match Tree',
    category: 'Sets',
    help: 'A tree given the paths of a guide tree, branch for branch: both must have the same number of branches.',
    inputs: [D('Tree', 'T'), D('Guide', 'G')],
    outputs: [O('Tree', 'T')],
    trees: (inputs) => {
      const [tree, guide] = [inputs[0] ?? [], inputs[1] ?? []];
      if (tree.length !== guide.length) throw new Error(`The tree has ${tree.length} branches and the guide ${guide.length}: they should have as many.`);
      return [tree.map((b, i) => ({ path: (guide[i] as Branch).path, items: b.items }))];
    },
  },
  {
    id: 's.pathmapper',
    name: 'Path Mapper',
    category: 'Sets',
    help: 'Gives the items of a tree new paths by a rule written in its settings, such as {A;B}(i) -> {B;A}(i): letters stand for the indices of a path, i for the place of an item, and the right side may reckon with them.',
    inputs: [D('Data', 'D')],
    outputs: [O('Data', 'D')],
    trees: (inputs, node) => [mapPaths(inputs[0] ?? [], (node.text ?? '').split('\n').find((l) => l.trim() !== '') ?? '{A} -> {A}')],
  },
  {
    id: 's.splittree',
    name: 'Split Tree',
    category: 'Sets',
    help: 'A tree in two: the branches whose paths fit one of the masks, and the rest. A mask is a path with a number, ? for any one index, * for any run of them, !3, (1,2,5), (2 to 6), <4 or >=2 in each place.',
    inputs: [D('Data', 'D'), many(T('Masks', 'M'))],
    outputs: [O('Positive', 'P'), O('Negative', 'N')],
    trees: (inputs) => {
      const masks = flat(inputs[1]).map((m) => pathMask(String(m)));
      if (!masks.length) throw new Error('There are no masks to split by.');
      const fits = (b: Branch) => masks.some((m) => pathFits(b.path, m));
      return [(inputs[0] ?? []).filter(fits), (inputs[0] ?? []).filter((b) => !fits(b))];
    },
  },
  {
    id: 's.relitem',
    name: 'Relative Item',
    category: 'Sets',
    help: 'Each item of a tree beside the one an offset away, such as {0;+1}[-1]: one branch on in the last index and one item back. Items with nothing at the offset are left out; Wrap goes round the ends instead.',
    inputs: [D('Tree', 'T'), T('Offset', 'O', '{0}[+1]'), B('Wrap Paths', 'Wp', false), B('Wrap Items', 'Wi', false)],
    outputs: [O('Item A', 'A'), O('Item B', 'B')],
    trees: (inputs) => relative(inputs[0] ?? [], inputs[0] ?? [], String(first(inputs[1]) ?? '{0}[+1]'), asBool(first(inputs[2]) ?? false), asBool(first(inputs[3]) ?? false)),
  },
  {
    id: 's.relitems',
    name: 'Relative Items',
    category: 'Sets',
    help: 'Each item of one tree beside the item of another tree an offset away, such as {0;+1}[-1]. Items with nothing at the offset are left out; Wrap goes round the ends instead.',
    inputs: [D('Tree A', 'A'), D('Tree B', 'B'), T('Offset', 'O', '{0}[+1]'), B('Wrap Paths', 'Wp', false), B('Wrap Items', 'Wi', false)],
    outputs: [O('Item A', 'A'), O('Item B', 'B')],
    trees: (inputs) => relative(inputs[0] ?? [], inputs[1] ?? [], String(first(inputs[2]) ?? '{0}[+1]'), asBool(first(inputs[3]) ?? false), asBool(first(inputs[4]) ?? false)),
  },
  comp('s.conpath', 'Construct Path', 'Sets', 'The path of a branch from its indices.', [many(I('Indices', 'I'))], [O('Branch', 'B', 'path')], (a) => [pathText(nums(a, 0).map(Math.round))]),
  comp('s.depath', 'Deconstruct Path', 'Sets', 'The indices a path is made of.', [PA('Branch', 'B')], [O('Indices', 'I', 'integer')], (a) => [asPath(a[0] as Value)]),
  comp(
    's.pathcompare',
    'Path Compare',
    'Sets',
    'Whether a path fits a mask: a path with a number, ? for any one index, * for any run of them, !3, (1,2,5), (2 to 6), <4 or >=2 in each place.',
    [PA('Path', 'P'), T('Mask', 'M', '{*}')],
    [O('Comparison', 'C', 'boolean')],
    (a) => [pathFits(asPath(a[0] as Value), pathMask(text(a, 1)))],
  ),
  {
    id: 's.replacepaths',
    name: 'Replace Paths',
    category: 'Sets',
    help: 'A tree with paths changed: each branch whose path fits a search mask takes the replacement path at the same place in its list. Branches that end up sharing a path are joined.',
    inputs: [D('Data', 'D'), many(T('Search', 'S')), many(PA('Replace', 'R'))],
    outputs: [O('Data', 'D')],
    trees: (inputs) => {
      const masks = flat(inputs[1]).map((m) => pathMask(String(m)));
      const fresh = flat(inputs[2]).map((p) => asPath(p));
      if (masks.length !== fresh.length) throw new Error(`There are ${masks.length} masks to search for and ${fresh.length} paths to replace them with: there should be as many.`);
      return [
        gathered(
          (inputs[0] ?? []).map((b) => {
            const at = masks.findIndex((m) => pathFits(b.path, m));
            return at < 0 ? b : { path: fresh[at] as number[], items: b.items };
          }),
        ),
      ];
    },
  },

  /* ------------------------------------------------- parameters: primitive -- */
  cast('p.colour', 'Colour', 'A colour, passed on: #rrggbb, or r,g,b from 0 to 255.', COL(), 'colour', (v) => colourText(asColour(v))),
  cast('p.complex', 'Complex', 'A complex number, passed on.', CX(), 'complex', (v) => {
    const c = asComplex(v);
    return cxOf(c.re, c.im);
  }),
  cast('p.domain', 'Domain', 'A range of numbers, passed on.', DOM(), 'domain', (v) => {
    const d = asDomain(v);
    return domOf(d.a, d.b);
  }),
  cast('p.domain2', 'Domain²', 'A domain of two directions, passed on.', D2(), 'domain2', (v) => {
    const d = asDomain2(v);
    return dom2Of(d.u, d.v);
  }),
  cast('p.matrix', 'Matrix', 'A matrix, passed on.', MX(), 'matrix', (v) => {
    const m = asMatrix(v);
    return matrixOf(m.rows, m.cols, m.v);
  }),
  cast('p.time', 'Time', 'A date or a time of day, passed on: 2026-12-27, 2026-12-27 14:30 or 14:30:05.', TM(), 'time', (v) => timeOf(asTime(v))),
  cast('p.path', 'Data Path', 'The path of a branch of a tree, passed on: {0;1}.', PA(), 'path', (v) => pathText(asPath(v))),
  cast('p.transform', 'Transform', 'A transformation, passed on.', { name: 'Transform', nick: 'T', kind: 'transform' }, 'transform', (v) => ({ t: 'xform', m: asXform(v) })),
  cast('p.shader', 'Shader', 'A material, passed on; a colour becomes a plain material of that colour.', MT('Shader', 'S'), 'material', (v) => {
    if (typeof v === 'object' && v.t === 'material') return v;
    return { t: 'material', m: { colour: colourText({ ...asColour(v), a: 255 }), metal: 0, rough: 0.6 } };
  }),
  comp(
    'p.culture',
    'Culture',
    'Params',
    'A language and country whose way of writing numbers and dates other components follow, such as en-GB, de-DE or hi-IN; the name is checked and put in its usual form.',
    [T('Culture', 'C', 'en-GB')],
    [O('Culture', 'C', 'text'), O('Name', 'N', 'text')],
    (a) => {
      let tag: string;
      try {
        tag = Intl.getCanonicalLocales(text(a, 0).trim().replace(/_/g, '-'))[0] ?? '';
      } catch {
        tag = '';
      }
      if (!tag) throw new Error(`"${text(a, 0)}" is not the name of a language and country, such as en-GB or hi-IN.`);
      let name = tag;
      try {
        name = new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? tag;
      } catch {
        // The tag itself will do where the system has no names for languages.
      }
      return [tag, name];
    },
  ),
  {
    id: 'p.guid',
    name: 'Guid',
    category: 'Params',
    help: 'The ids of objects of the model: of those set from the selection, or passed on from what is wired in.',
    inputs: [maybe(T('Guid', 'ID'))],
    outputs: [O('Guid', 'ID', 'text')],
    source: (node) => [[{ path: [0], items: [...(node.refs ?? [])] }]],
    solve: (a) => [text(a, 0)],
  },
  {
    id: 'p.filepath',
    name: 'File Path',
    category: 'Params',
    help: 'The name of a file: of the file chosen in its settings, or passed on from what is wired in.',
    inputs: [maybe(T('Path', 'P'))],
    outputs: [O('Path', 'P', 'text')],
    source: (node) => [[{ path: [0], items: node.file ? [node.file.name] : (node.text ?? '').split('\n').filter((l) => l.trim() !== '') }]],
    solve: (a) => [text(a, 0)],
  },
  compW(
    'p.unit',
    'Unit System',
    'Params',
    'A unit of length and how many metres it is: the one named, or the model\u2019s own when none is.',
    [maybe(T('Unit', 'U'))],
    [O('Unit', 'U', 'text'), O('Metres', 'M', 'number')],
    async (a, ctx) => {
      const name = (a[0] === undefined ? (ctx.model?.().units ?? 'mm') : text(a, 0)).trim().toLowerCase();
      const metres = UNITS[name];
      if (metres === undefined) throw new Error(`"${name}" is not a unit of length this knows: ${Object.keys(UNITS).join(', ')}.`);
      return [name, metres];
    },
  ),
  compW(
    'p.anchor',
    'Earth Anchor Point',
    'Params',
    'Where on the Earth the model stands: degrees north and east, and which way north lies, in degrees round from the y axis towards x.',
    [],
    [O('Latitude', 'Lat', 'number'), O('Longitude', 'Lon', 'number'), O('North', 'N', 'number')],
    async (_a, ctx) => {
      const place = ctx.model?.().place;
      if (!place) throw new Error('The model has not been given a place on the Earth yet (the Sun command sets one).');
      return [place.latitude, place.longitude, place.north];
    },
  ),
];

/** Units of length, in metres. */
export const UNITS: Readonly<Record<string, number>> = { um: 1e-6, mm: 0.001, cm: 0.01, dm: 0.1, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 };

function relative(treeA: Tree, treeB: Tree, offsetText: string, wrapPaths: boolean, wrapItems: boolean): Tree[] {
  const offset = relativeOffset(offsetText);
  const byKey = new Map(treeB.map((b) => [pathKey(b.path), b]));
  const ordered = sorted(treeB);
  const outA: Branch[] = [];
  const outB: Branch[] = [];
  for (const b of treeA) {
    const target = b.path.map((n, k) => n + (offset.path[k] ?? 0));
    let other = byKey.get(pathKey(target));
    if (!other && wrapPaths && ordered.length) {
      // Round the ends: so many branches on from this one, counted through all the branches in order.
      const here = ordered.findIndex((x) => pathKey(x.path) === pathKey(b.path));
      const step = offset.path.reduce((s, n) => s + n, 0);
      if (here >= 0) other = ordered[(((here + step) % ordered.length) + ordered.length) % ordered.length];
    }
    const a: Value[] = [];
    const bb: Value[] = [];
    if (other?.items.length) {
      const list = other.items;
      b.items.forEach((v, i) => {
        let j = i + offset.item;
        if (wrapItems) j = ((j % list.length) + list.length) % list.length;
        if (j < 0 || j >= list.length) return;
        a.push(v);
        bb.push(list[j] as Value);
      });
    }
    outA.push({ path: b.path, items: a });
    outB.push({ path: b.path, items: bb });
  }
  return [outA, outB];
}
