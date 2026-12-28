/**
 * Numbers and lengths as people type them at the command line: 12.5, 1/3, 2*(3+4), sqrt(2)*5,
 * 25mm, 3in, 5'6", 2ft 3 1/2in.  A length with a unit of its own is turned into the model's.
 */
import { UNIT_MM } from './dxf-write';

const UNITS: Readonly<Record<string, number>> = {
  ...UNIT_MM,
  um: 0.001,
  µm: 0.001,
  km: 1e6,
  yd: 914.4,
  mi: 1609344,
  '"': 25.4,
  "'": 304.8,
  inch: 25.4,
  inches: 25.4,
  feet: 304.8,
  foot: 304.8,
};

/** A sum worked out: + − * / ^, brackets, pi, and sqrt, sin, cos, tan (in degrees) of something in brackets; null for anything else. */
export function worked(text: string): number | null {
  const s = text.replace(/\s+/g, '').toLowerCase();
  let at = 0;
  let wrong = false;
  const take = (c: string): boolean => {
    if (s[at] !== c) return false;
    at++;
    return true;
  };
  const fail = (): number => {
    wrong = true;
    return Number.NaN;
  };
  const atom = (): number => {
    if (take('(')) {
      const v = sum();
      return take(')') ? v : fail();
    }
    const word = /^(pi|sqrt|sin|cos|tan)/.exec(s.slice(at))?.[1];
    if (word) {
      at += word.length;
      if (word === 'pi') return Math.PI;
      if (!take('(')) return fail();
      const v = sum();
      if (!take(')')) return fail();
      return word === 'sqrt' ? Math.sqrt(v) : Math[word as 'sin' | 'cos' | 'tan']((v * Math.PI) / 180);
    }
    const n = /^(\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?/.exec(s.slice(at))?.[0];
    if (!n) return fail();
    at += n.length;
    return Number(n);
  };
  const power = (): number => {
    const base = atom();
    return take('^') ? base ** signed() : base;
  };
  const signed = (): number => (take('-') ? -signed() : take('+') ? signed() : power());
  const product = (): number => {
    let v = signed();
    for (;;) {
      if (take('*')) v *= signed();
      else if (take('/')) v /= signed();
      else return v;
    }
  };
  const sum = (): number => {
    let v = product();
    for (;;) {
      if (take('+')) v += product();
      else if (take('-')) v -= product();
      else return v;
    }
  };
  if (!s) return null;
  const v = sum();
  return !wrong && at === s.length && Number.isFinite(v) ? v : null;
}

/** What a typed number means in the model's unit; null when it is not one. */
export function typedNumber(text: string, unit: keyof typeof UNIT_MM = 'mm'): number | null {
  const t = text.trim();
  if (!t) return null;
  const plain = Number(t);
  if (Number.isFinite(plain)) return plain;
  if (!/\d|pi/i.test(t)) return null;
  const mm = UNIT_MM[unit];
  // Lengths in parts: 5'6", 2ft 3 1/2in, 1m 20cm.  Each part is a number, or a number and a fraction, and its unit.
  const parts = [...t.matchAll(/\s*([-+]?)\s*(\d+(?:\.\d+)?|\.\d+)(?:[\s-]+(\d+)\/(\d+)|\/(\d+))?\s*(µm|um|mm|cm|km|mi|m|inches|inch|in|feet|foot|ft|yd|"|'(?!'))/gi)];
  if (
    parts.length &&
    parts
      .map((p) => p[0])
      .join('')
      .trim() === t
  ) {
    let total = 0;
    const minus = parts[0]?.[1] === '-';
    for (const [, , n, over, under, by, u] of parts) {
      const v = Number(n) / (by ? Number(by) : 1) + (over ? Number(over) / Number(under) : 0);
      total += v * (UNITS[(u as string).toLowerCase()] as number);
    }
    return ((minus ? -1 : 1) * total) / mm;
  }
  return worked(t);
}
