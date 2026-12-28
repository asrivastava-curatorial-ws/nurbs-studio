/**
 * VBScript's own functions, as scripts for Rhino use them: for numbers, text, arrays, and
 * telling what kind of value something is.
 */
import { badCall, compare, copy, int, isArr, mismatch, num, numeric, roundEven, text, truth, VbError } from './values';

/** The run of numbers Rnd gives: the same after each start, as VBScript's is, until Randomize. */
export class Random {
  private seed = 327680;
  private last = 0;
  next(): number {
    this.seed = (this.seed * 16598013 + 12820163) % 16777216;
    this.last = this.seed / 16777216;
    return this.last;
  }
  rnd(n: unknown): number {
    if (n === undefined) return this.next();
    const v = num(n);
    if (v === 0) return this.last;
    if (v < 0) this.randomize(v);
    return this.next();
  }
  randomize(by?: number): void {
    const from = by === undefined ? Date.now() % 86400000 : by;
    this.seed = Math.abs(Math.floor(from * 7919 + 104729)) % 16777216;
  }
}

export type Builtin = (a: unknown[], random: Random) => unknown;

const str = (v: unknown): string => {
  if (v === null) throw new VbError(94, 'Invalid use of Null: a text was needed and there is Null (was something cancelled, or not found?).');
  return text(v);
};
const count = (v: unknown, what: string): number => {
  const n = int(v);
  if (n < 0) throw badCall(`${what} cannot be less than 0.`);
  return n;
};
const need = (a: unknown[], n: number, name: string, most = n): void => {
  if (a.length < n || a.length > most) throw new VbError(450, `Wrong number of arguments: ${name} takes ${n === most ? n : `${n} to ${most}`}.`);
};
const list = (v: unknown, name: string): unknown[] => {
  if (!isArr(v)) throw mismatch(`${name} is asked of an array; that is not one.`);
  return v;
};
const two = (n: number): string => String(n).padStart(2, '0');
const when = (v: unknown): Date => {
  const d = v instanceof Date ? v : new Date(str(v).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) throw mismatch(`"${text(v)}" is not a date.`);
  return d;
};
const dateText = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const timeText = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function grouped(n: number, places: number, group: boolean): string {
  const fixed = Math.abs(n).toFixed(Math.max(0, places));
  const [whole, part] = fixed.split('.') as [string, string | undefined];
  const w = group ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole;
  return `${n < 0 && Number(fixed) !== 0 ? '-' : ''}${w}${part ? `.${part}` : ''}`;
}

export const BUILTINS: Readonly<Record<string, Builtin>> = {
  // ------------------------------------------------------------------ numbers
  abs: (a) => (a[0] === null ? null : Math.abs(num(a[0]))),
  sqr: (a) => {
    const x = num(a[0]);
    if (x < 0) throw badCall('the square root of a negative number was asked for.');
    return Math.sqrt(x);
  },
  sin: (a) => Math.sin(num(a[0])),
  cos: (a) => Math.cos(num(a[0])),
  tan: (a) => Math.tan(num(a[0])),
  atn: (a) => Math.atan(num(a[0])),
  exp: (a) => Math.exp(num(a[0])),
  log: (a) => {
    const x = num(a[0]);
    if (x <= 0) throw badCall('the logarithm of a number that is not above 0 was asked for.');
    return Math.log(x);
  },
  int: (a) => (a[0] === null ? null : Math.floor(num(a[0]))),
  fix: (a) => (a[0] === null ? null : Math.trunc(num(a[0]))),
  sgn: (a) => Math.sign(num(a[0])),
  round: (a) => {
    if (a[0] === null) return null;
    const k = 10 ** count(a[1], 'The number of places');
    return roundEven(num(a[0]) * k) / k;
  },
  rnd: (a, r) => r.rnd(a[0]),
  hex: (a) => (int(a[0]) >>> 0).toString(16).toUpperCase(),
  oct: (a) => (int(a[0]) >>> 0).toString(8),
  rgb: (a) => {
    need(a, 3, 'RGB');
    const c = (v: unknown) => Math.max(0, Math.min(255, int(v)));
    return c(a[0]) + c(a[1]) * 256 + c(a[2]) * 65536;
  },
  // -------------------------------------------------------------- conversions
  cstr: (a) => str(a[0]),
  cint: (a) => int(a[0]),
  clng: (a) => int(a[0]),
  cbyte: (a) => int(a[0]),
  cdbl: (a) => num(a[0]),
  csng: (a) => num(a[0]),
  cbool: (a) => {
    if (a[0] === null) throw new VbError(94, 'Invalid use of Null.');
    return truth(a[0]);
  },
  formatnumber: (a) => grouped(num(a[0]), a[1] === undefined || int(a[1]) < 0 ? 2 : int(a[1]), a[4] === undefined || truth(a[4])),
  formatpercent: (a) => `${grouped(num(a[0]) * 100, a[1] === undefined || int(a[1]) < 0 ? 2 : int(a[1]), a[4] === undefined || truth(a[4]))}%`,
  // --------------------------------------------------------------------- text
  len: (a) => (a[0] === null ? null : text(a[0]).length),
  left: (a) => str(a[0]).slice(0, count(a[1], 'The length')),
  right: (a) => {
    const n = count(a[1], 'The length');
    return n ? str(a[0]).slice(-n) : '';
  },
  mid: (a) => {
    need(a, 2, 'Mid', 3);
    const s = str(a[0]);
    const start = int(a[1]);
    if (start < 1) throw badCall('Mid counts the places in a text from 1.');
    return a[2] === undefined ? s.slice(start - 1) : s.slice(start - 1, start - 1 + count(a[2], 'The length'));
  },
  instr: (a) => {
    // InStr([start,] text, sought[, compare])
    const [start, s, sought, how] = a.length >= 3 ? [int(a[0]), a[1], a[2], a[3]] : [1, a[0], a[1], undefined];
    if (s === null || sought === null) return null;
    if (start < 1) throw badCall('InStr counts the places in a text from 1.');
    const [x, y] = how !== undefined && int(how) === 1 ? [text(s).toLowerCase(), text(sought).toLowerCase()] : [text(s), text(sought)];
    if (start > x.length) return 0;
    return x.indexOf(y, start - 1) + 1;
  },
  instrrev: (a) => {
    if (a[0] === null || a[1] === null) return null;
    const [x, y] = a[3] !== undefined && int(a[3]) === 1 ? [text(a[0]).toLowerCase(), text(a[1]).toLowerCase()] : [text(a[0]), text(a[1])];
    const start = a[2] === undefined || int(a[2]) < 0 ? x.length : int(a[2]);
    return x.lastIndexOf(y, start - y.length) + 1;
  },
  ucase: (a) => (a[0] === null ? null : text(a[0]).toUpperCase()),
  lcase: (a) => (a[0] === null ? null : text(a[0]).toLowerCase()),
  trim: (a) => (a[0] === null ? null : text(a[0]).replace(/^ +| +$/g, '')),
  ltrim: (a) => (a[0] === null ? null : text(a[0]).replace(/^ +/, '')),
  rtrim: (a) => (a[0] === null ? null : text(a[0]).replace(/ +$/, '')),
  replace: (a) => {
    // Replace(text, find, with[, start[, count[, compare]]])
    need(a, 3, 'Replace', 6);
    const start = a[3] === undefined ? 1 : int(a[3]);
    if (start < 1) throw badCall('Replace counts the places in a text from 1.');
    const s = str(a[0]).slice(start - 1);
    const find = str(a[1]);
    if (!find) return s;
    let left = a[4] === undefined || int(a[4]) < 0 ? Number.POSITIVE_INFINITY : int(a[4]);
    return s.replace(new RegExp(escaped(find), a[5] !== undefined && int(a[5]) === 1 ? 'gi' : 'g'), (m) => (left-- > 0 ? str(a[2]) : m));
  },
  split: (a) => {
    // Split(text[, by[, count[, compare]]])
    const s = str(a[0]);
    if (s === '') return [];
    const by = a[1] === undefined ? ' ' : str(a[1]);
    if (by === '') return [s];
    const most = a[2] === undefined || int(a[2]) < 0 ? Number.POSITIVE_INFINITY : int(a[2]);
    const parts = a[3] !== undefined && int(a[3]) === 1 ? s.split(new RegExp(escaped(by), 'i')) : s.split(by);
    if (parts.length <= most) return parts;
    return [...parts.slice(0, most - 1), parts.slice(most - 1).join(by)];
  },
  join: (a) =>
    list(a[0], 'Join')
      .map((x) => text(x))
      .join(a[1] === undefined ? ' ' : str(a[1])),
  filter: (a) => {
    const sought = str(a[1]);
    const keep = a[2] === undefined || truth(a[2]);
    const fold = a[3] !== undefined && int(a[3]) === 1;
    return list(a[0], 'Filter').filter((x) => (fold ? text(x).toLowerCase().includes(sought.toLowerCase()) : text(x).includes(sought)) === keep);
  },
  space: (a) => ' '.repeat(count(a[0], 'The number of spaces')),
  string: (a) => {
    need(a, 2, 'String');
    const ch = typeof a[1] === 'string' ? a[1].slice(0, 1) : String.fromCharCode(int(a[1]));
    return ch.repeat(count(a[0], 'The number of characters'));
  },
  strreverse: (a) => [...str(a[0])].reverse().join(''),
  chr: (a) => String.fromCharCode(int(a[0])),
  chrw: (a) => String.fromCharCode(int(a[0])),
  asc: (a) => {
    const s = str(a[0]);
    if (!s) throw badCall('Asc is asked of a text with nothing in it.');
    return s.charCodeAt(0);
  },
  ascw: (a) => {
    const s = str(a[0]);
    if (!s) throw badCall('AscW is asked of a text with nothing in it.');
    return s.charCodeAt(0);
  },
  strcomp: (a) => {
    if (a[0] === null || a[1] === null) return null;
    const fold = a[2] !== undefined && int(a[2]) === 1;
    return compare(fold ? text(a[0]).toLowerCase() : text(a[0]), fold ? text(a[1]).toLowerCase() : text(a[1]));
  },
  // ------------------------------------------------------------------- arrays
  array: (a) => a.map(copy),
  ubound: (a) => {
    let x: unknown = a[0];
    for (let d = a[1] === undefined ? 1 : int(a[1]); d > 1; d--) x = isArr(x) ? x[0] : undefined;
    return list(x, 'UBound').length - 1;
  },
  lbound: (a) => {
    list(a[0], 'LBound');
    return 0;
  },
  // -------------------------------------------------------------------- kinds
  isarray: (a) => isArr(a[0]),
  isnull: (a) => a[0] === null,
  isempty: (a) => a[0] === undefined,
  isnumeric: (a) => numeric(a[0]),
  isobject: () => false,
  isdate: (a) => typeof a[0] === 'string' && /^\d{4}-\d\d-\d\d/.test(a[0]) && !Number.isNaN(new Date(a[0].replace(' ', 'T')).getTime()),
  typename: (a) => {
    const v = a[0];
    if (v === null) return 'Null';
    if (v === undefined) return 'Empty';
    if (typeof v === 'boolean') return 'Boolean';
    if (typeof v === 'string') return 'String';
    if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) < 32768 ? 'Integer' : 'Long') : 'Double';
    return 'Variant()';
  },
  vartype: (a) => {
    const v = a[0];
    if (v === null) return 1;
    if (v === undefined) return 0;
    if (typeof v === 'boolean') return 11;
    if (typeof v === 'string') return 8;
    if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) < 32768 ? 2 : 3) : 5;
    return 8204;
  },
  // ----------------------------------------------------------- dates and time
  now: () => {
    const d = new Date();
    return `${dateText(d)} ${timeText(d)}`;
  },
  date: () => dateText(new Date()),
  time: () => timeText(new Date()),
  timer: () => {
    const d = new Date();
    return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000;
  },
  year: (a) => when(a[0]).getFullYear(),
  month: (a) => when(a[0]).getMonth() + 1,
  day: (a) => when(a[0]).getDate(),
  hour: (a) => when(a[0]).getHours(),
  minute: (a) => when(a[0]).getMinutes(),
  second: (a) => when(a[0]).getSeconds(),
  weekday: (a) => when(a[0]).getDay() + 1,
  cdate: (a) => {
    const d = when(a[0]);
    return `${dateText(d)} ${timeText(d)}`;
  },
  scriptengine: () => 'VBScript',
};

/** Names VBScript gives to values: the ends of lines, the answers of a message box, colours. */
export const CONSTANTS: Readonly<Record<string, unknown>> = {
  vbcrlf: '\r\n',
  vbnewline: '\n',
  vblf: '\n',
  vbcr: '\r',
  vbtab: '\t',
  vbnullstring: '',
  vbnullchar: '\0',
  vbtrue: true,
  vbfalse: false,
  vbokonly: 0,
  vbokcancel: 1,
  vbabortretryignore: 2,
  vbyesnocancel: 3,
  vbyesno: 4,
  vbretrycancel: 5,
  vbcritical: 16,
  vbquestion: 32,
  vbexclamation: 48,
  vbinformation: 64,
  vbok: 1,
  vbcancel: 2,
  vbabort: 3,
  vbretry: 4,
  vbignore: 5,
  vbyes: 6,
  vbno: 7,
  vbblack: 0,
  vbred: 255,
  vbgreen: 65280,
  vbyellow: 65535,
  vbblue: 16711680,
  vbmagenta: 16711935,
  vbcyan: 16776960,
  vbwhite: 16777215,
  vbbinarycompare: 0,
  vbtextcompare: 1,
  vbempty: 0,
  vbnull: 1,
  vbinteger: 2,
  vblong: 3,
  vbsingle: 4,
  vbdouble: 5,
  vbstring: 8,
  vbboolean: 11,
  vbarray: 8192,
  vbusedefault: -2,
};

/** Names that reach for Windows itself: a script that uses one is told that they are not here. */
export const WINDOWS_ONLY = new Set(['createobject', 'getobject', 'wscript', 'getref', 'eval', 'loadpicture', 'getlocale', 'setlocale']);
