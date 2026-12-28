/**
 * Graph components for numbers, words, lists and trees (the second batch; the first is in
 * graph.ts).  Names and inputs follow Grasshopper's, so that a definition reads the same.
 */
import { type Branch, type ComponentDef, describe, letter, NULL, over, pathKey, plus, type Tree, times, type Value } from './graph';
import { B, bool, comp, D, DOM, domOf, I, int, items, many, maybe, N, num, nums, O, T, text } from './graph-kit';
import { formatted } from './net/runtime';

/** A value in a text, a number in the form asked for ({0:0.00}). */
const shown = (v: Value, how: string | undefined): string => (how && typeof v === 'number' ? formatted(v, how) : describe(v));
/** Lists beside lists: as many in and out as wanted. */
const LISTS: ComponentDef['grows'] = { side: 'both', port: (k) => many(D(letter(k), letter(k))), first: 2, least: 2 };

const same = (a: Value, b: Value): boolean =>
  typeof a === 'object' || typeof b === 'object' ? describe(a) === describe(b) : typeof a === 'number' || typeof b === 'number' ? Number(a) === Number(b) : a === b;
/** A repeatable stream of numbers from 0 up to 1, from a seed. */
function stream(seed: number): () => number {
  let s = (Math.round(seed) >>> 0) + 0x6d2b79f5;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f1 = (id: string, name: string, help: string, f: (x: number) => number, d = 0): ComponentDef =>
  comp(`m.${id}`, name, 'Maths', help, [N('Value', 'x', d)], [O('Result', 'y', 'number')], (a) => [f(num(a, 0))]);
const f2 = (id: string, name: string, help: string, f: (a: number, b: number) => number, da = 0, db = 0): ComponentDef =>
  comp(`m.${id}`, name, 'Maths', help, [N('A', 'A', da), N('B', 'B', db)], [O('Result', 'R', 'number')], (a) => [f(num(a, 0), num(a, 1))]);
const gate = (id: string, name: string, help: string, f: (a: boolean, b: boolean) => boolean): ComponentDef =>
  comp(`m.${id}`, name, 'Maths', help, [B('A', 'A', false), B('B', 'B', false)], [O('Result', 'R', 'boolean')], (a) => [f(bool(a, 0), bool(a, 1))]);
const factorial = (n: number): number => {
  if (n < 0 || n > 170) throw new Error('Factorials are for whole numbers from 0 to 170.');
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
};
/** The curves of the Graph Mapper: 0 to 1 in, 0 to 1 out. */
export const GRAPHS: Readonly<Record<string, (x: number) => number>> = {
  Linear: (x) => x,
  Parabola: (x) => x * x,
  SquareRoot: (x) => Math.sqrt(x),
  Sine: (x) => 0.5 - 0.5 * Math.cos(2 * Math.PI * x),
  SineSummation: (x) => x - Math.sin(2 * Math.PI * x) / (2 * Math.PI),
  Bezier: (x) => x * x * (3 - 2 * x),
  Gaussian: (x) => Math.exp(-((x - 0.5) ** 2) / (2 * 0.15 ** 2)),
  Conic: (x) => 1 - Math.sqrt(Math.max(0, 1 - x * x)),
  Power: (x) => (2 ** (8 * x) - 1) / 255,
  Sinc: (x) => (x === 0.5 ? 1 : Math.sin(8 * Math.PI * (x - 0.5)) / (8 * Math.PI * (x - 0.5))),
  Perlin: (x) => {
    // A smooth wander through fixed values at every eighth.
    const knots = [0.2, 0.75, 0.4, 0.9, 0.1, 0.6, 0.35, 0.8, 0.5];
    const t = Math.min(7.999999, Math.max(0, x * 8));
    const i = Math.floor(t);
    const f = t - i;
    const s = f * f * (3 - 2 * f);
    return (knots[i] as number) * (1 - s) + (knots[i + 1] as number) * s;
  },
};

/** Levenshtein's distance: how many single letters must change to turn one word into another. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min((row[j] as number) + 1, (next[j - 1] as number) + 1, (row[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length] as number;
}
/** A pattern with * (any run of letters) and ? (any one) as a test. */
const wildcard = (pattern: string, caseSensitive: boolean): RegExp =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
    caseSensitive ? 's' : 'is',
  );

const parsePath = (s: string): number[] =>
  s
    .replace(/[{}\s]/g, '')
    .split(';')
    .filter(Boolean)
    .map(Number);
const branch = (path: readonly number[], list: readonly Value[]): Branch => ({ path, items: list });

export const MATHS_COMPONENTS: readonly ComponentDef[] = [
  /* ------------------------------------------------------------ params -- */
  comp('p.number', 'Number', 'Params', 'A number, passed on: something to wire many things from.', [N('Number', 'N', 0)], [O('Number', 'N', 'number')], (a) => [num(a, 0)]),
  comp('p.integer', 'Integer', 'Params', 'A whole number: what comes in is rounded.', [N('Number', 'N', 0)], [O('Integer', 'I', 'integer')], (a) => [int(a, 0)]),
  comp('p.boolean', 'Boolean', 'Params', 'True or false, passed on.', [B('Boolean', 'B', false)], [O('Boolean', 'B', 'boolean')], (a) => [bool(a, 0)]),
  comp('p.text', 'Text', 'Params', 'Words, passed on; anything else is turned into words.', [D('Data', 'D')], [O('Text', 'T', 'text')], (a) => [text(a, 0)]),
  comp('p.data', 'Data', 'Params', 'Anything, passed on unchanged: a relay to keep wires tidy.', [D('Data', 'D')], [O('Data', 'D')], (a) => [a[0] as Value]),
  comp('m.e', 'Natural Logarithm', 'Maths', 'The number e, 2.718…, times a factor.', [N('Factor', 'N', 1)], [O('Result', 'y', 'number')], (a) => [Math.E * num(a, 0)]),
  comp('m.phi', 'Golden Ratio', 'Maths', 'The golden ratio, 1.618…, times a factor.', [N('Factor', 'N', 1)], [O('Result', 'y', 'number')], (a) => [((1 + Math.sqrt(5)) / 2) * num(a, 0)]),
  comp('m.epsilon', 'Epsilon', 'Maths', 'The smallest step between numbers near 1, times a factor.', [N('Factor', 'N', 1)], [O('Result', 'y', 'number')], (a) => [Number.EPSILON * num(a, 0)]),

  /* ------------------------------------------------------------- maths -- */
  f1('asin', 'ArcSine', 'The angle whose sine is x, in radians.', Math.asin),
  f1('acos', 'ArcCosine', 'The angle whose cosine is x, in radians.', Math.acos, 1),
  f1('atan', 'ArcTangent', 'The angle whose tangent is x, in radians.', Math.atan),
  f2('atan2', 'ArcTangent 2', 'The angle of the point (B, A) seen from the origin, in radians: all the way round.', (y, x) => Math.atan2(y, x), 0, 1),
  f1('sinh', 'Hyperbolic Sine', 'The hyperbolic sine of x.', Math.sinh),
  f1('cosh', 'Hyperbolic Cosine', 'The hyperbolic cosine of x.', Math.cosh),
  f1('tanh', 'Hyperbolic Tangent', 'The hyperbolic tangent of x.', Math.tanh),
  f1('sec', 'Secant', 'The secant of x: 1 ÷ cos x.', (x) => 1 / Math.cos(x)),
  f1('csc', 'CoSecant', 'The cosecant of x: 1 ÷ sin x.', (x) => 1 / Math.sin(x), 1),
  f1('cot', 'CoTangent', 'The cotangent of x: 1 ÷ tan x.', (x) => 1 / Math.tan(x), 1),
  f1('sinc', 'Sinc', 'sin x ÷ x, which is 1 where x is 0.', (x) => (x === 0 ? 1 : Math.sin(x) / x)),
  f1('cbrt', 'Cube Root', 'The cube root of x.', Math.cbrt),
  f1('sq', 'Square', 'x times itself: x².', (x) => x * x),
  f1('cube', 'Cube', 'x times itself twice over: x³.', (x) => x * x * x),
  f1('exp', 'Power of E', 'e to the power x.', Math.exp),
  f1('pow10', 'Power of 10', '10 to the power x.', (x) => 10 ** x),
  f1('pow2', 'Power of 2', '2 to the power x.', (x) => 2 ** x),
  f1('ln', 'Natural logarithm', 'The power e must be raised to, to give x.', Math.log, 1),
  f1('log10', 'Logarithm', 'The power 10 must be raised to, to give x.', Math.log10, 1),
  f2('logn', 'Log N', 'The power the base B must be raised to, to give A.', (x, base) => Math.log(x) / Math.log(base), 1, 10),
  f1('recip', 'One Over X', 'One divided by x.', (x) => 1 / x, 1),
  f1('fact', 'Factorial', 'x! : the product of every whole number up to x.', (x) => factorial(Math.round(x)), 1),
  f1('sign', 'Sign', '−1, 0 or 1, by whether x is below, at or above zero.', Math.sign),
  comp(
    'm.trunc',
    'Truncate',
    'Maths',
    'A list of numbers without its extremes: so great a share of the smallest and as many of the greatest are left out (0.2 leaves out the lowest and the highest tenth). The rest keep their order.',
    [many(N('Input', 'I')), N('Truncation factor', 't', 0.1)],
    [O('Truncated set', 'T', 'number')],
    (a) => {
      const list = nums(a, 0);
      const each = Math.min(Math.floor((list.length - 1) / 2), Math.round((list.length * Math.max(0, Math.min(1, num(a, 1)))) / 2));
      const order = list.map((_, i) => i).sort((i, j) => (list[i] as number) - (list[j] as number));
      const out = new Set([...order.slice(0, each), ...order.slice(order.length - each)]);
      return [list.filter((_, i) => !out.has(i))];
    },
  ),
  comp('m.whole', 'Whole Part', 'Maths', 'A number without what stands after its point.', [N('Number', 'x', 0)], [O('Whole', 'N', 'integer'), O('Rest', 'F', 'number')], (a) => [
    Math.trunc(num(a, 0)),
    num(a, 0) - Math.trunc(num(a, 0)),
  ]),
  f2('min', 'Minimum', 'The smaller of A and B.', Math.min),
  f2('max', 'Maximum', 'The larger of A and B.', Math.max),
  f2('idiv', 'Integer Division', 'How many whole times B goes into A.', (x, y) => Math.floor(x / y), 0, 1),
  comp(
    'm.clamp',
    'Clamp',
    'Maths',
    'A number kept within a domain: below it becomes the start, above it the end.',
    [N('Value', 'V', 0), maybeDom('Domain', 'I')],
    [O('Result', 'R', 'number')],
    (a) => {
      const d = domainAt(a, 1);
      return [Math.min(Math.max(num(a, 0), Math.min(d.a, d.b)), Math.max(d.a, d.b))];
    },
  ),
  comp('m.blend', 'Blend', 'Maths', 'A number between A and B: at factor 0 it is A, at 1 it is B.', [N('A', 'A', 0), N('B', 'B', 1), N('Factor', 't', 0.5)], [O('Result', 'R', 'number')], (a) => [
    num(a, 0) + (num(a, 1) - num(a, 0)) * num(a, 2),
  ]),
  comp('m.avg', 'Average', 'Maths', 'The arithmetic mean of a list of numbers, points or vectors.', [many(D('Input', 'I'))], [O('Arithmetic mean', 'AM')], (a) => {
    const list = items(a, 0);
    return [list.length ? over(list.slice(1).reduce(plus, list[0] as Value), list.length) : 0];
  }),
  comp(
    'm.wavg',
    'Weighted Average',
    'Maths',
    'The mean of numbers, points or vectors, each counted by its weight.',
    [many(D('Input', 'I')), many(N('Weights', 'W'))],
    [O('Arithmetic mean', 'AM')],
    (a) => {
      const [list, w] = [items(a, 0), nums(a, 1)];
      const weight = (i: number) => w[i % Math.max(1, w.length)] ?? 1;
      const total = list.reduce<number>((s, _v, i) => s + weight(i), 0);
      if (!list.length || !total) return [0];
      return [
        over(
          list.slice(1).reduce((s, v, i) => plus(s, times(v, weight(i + 1))), times(list[0] as Value, weight(0))),
          total,
        ),
      ];
    },
  ),
  comp(
    'm.sum',
    'Mass Addition',
    'Maths',
    'The sum of a list of numbers, and the running total after each.',
    [many(N('Input', 'I'))],
    [O('Result', 'R', 'number'), O('Partial results', 'Pr', 'number')],
    (a) => {
      let s = 0;
      const partial = nums(a, 0).map((v) => {
        s += v;
        return s;
      });
      return [s, partial];
    },
  ),
  comp(
    'm.product',
    'Mass Multiplication',
    'Maths',
    'The product of a list of numbers, and the running product after each.',
    [many(N('Input', 'I'))],
    [O('Result', 'R', 'number'), O('Partial results', 'Pr', 'number')],
    (a) => {
      let s = 1;
      const partial = nums(a, 0).map((v) => {
        s *= v;
        return s;
      });
      return [s, partial];
    },
  ),
  comp(
    'm.smooth',
    'Smooth Numbers',
    'Maths',
    'A list of numbers with each drawn towards the mean of its neighbours.',
    [many(N('Numbers', 'N')), N('Strength', 'S', 0.5), I('Passes', 'P', 1)],
    [O('Numbers', 'N', 'number')],
    (a) => {
      let list = nums(a, 0);
      const s = Math.min(1, Math.max(0, num(a, 1)));
      for (let pass = 0; pass < Math.max(1, int(a, 2)); pass++)
        list = list.map((v, i) => (i === 0 || i === list.length - 1 ? v : v + (((list[i - 1] as number) + (list[i + 1] as number)) / 2 - v) * s));
      return [list];
    },
  ),
  comp('m.diff', 'Relative Differences', 'Maths', 'The step from each number of a list to the next.', [many(N('Values', 'V'))], [O('Differences', 'D', 'number')], (a) => {
    const list = nums(a, 0);
    return [list.slice(1).map((v, i) => v - (list[i] as number))];
  }),
  comp('m.eq', 'Equality', 'Maths', 'Whether A and B are the same, and whether they differ.', [D('A', 'A'), D('B', 'B')], [O('Equal', '=', 'boolean'), O('Not equal', '≠', 'boolean')], (a) => {
    const eq = same(a[0] as Value, a[1] as Value);
    return [eq, !eq];
  }),
  comp(
    'm.gt',
    'Larger Than',
    'Maths',
    'Whether A is larger than B, and whether it is at least B.',
    [N('A', 'A', 0), N('B', 'B', 0)],
    [O('Larger', '>', 'boolean'), O('Larger or equal', '>=', 'boolean')],
    (a) => [num(a, 0) > num(a, 1), num(a, 0) >= num(a, 1)],
  ),
  comp(
    'm.lt',
    'Smaller Than',
    'Maths',
    'Whether A is smaller than B, and whether it is at most B.',
    [N('A', 'A', 0), N('B', 'B', 0)],
    [O('Smaller', '<', 'boolean'), O('Smaller or equal', '<=', 'boolean')],
    (a) => [num(a, 0) < num(a, 1), num(a, 0) <= num(a, 1)],
  ),
  comp(
    'm.similar',
    'Similarity',
    'Maths',
    'Whether A and B are within a percentage of each other, and by how much they differ.',
    [N('A', 'A', 0), N('B', 'B', 0), N('Threshold, percent', 'T%', 1)],
    [O('Similar', '=', 'boolean'), O('Difference', 'dt', 'number')],
    (a) => {
      const d = Math.abs(num(a, 0) - num(a, 1));
      return [d <= (Math.max(Math.abs(num(a, 0)), Math.abs(num(a, 1))) * num(a, 2)) / 100, d];
    },
  ),
  gate('and', 'Gate And', 'True when A and B both are.', (x, y) => x && y),
  gate('or', 'Gate Or', 'True when A or B is, or both.', (x, y) => x || y),
  gate('xor', 'Gate Xor', 'True when just one of A and B is.', (x, y) => x !== y),
  gate('nand', 'Gate Nand', 'False only when A and B both are true.', (x, y) => !(x && y)),
  gate('nor', 'Gate Nor', 'True only when neither A nor B is.', (x, y) => !(x || y)),
  gate('xnor', 'Gate Xnor', 'True when A and B are alike.', (x, y) => x === y),
  comp('m.not', 'Gate Not', 'Maths', 'The opposite: true for false, false for true.', [B('A', 'A', false)], [O('Result', 'R', 'boolean')], (a) => [!bool(a, 0)]),
  comp(
    'm.graph',
    'Graph Mapper',
    'Maths',
    `A number from 0 to 1 bent along a curve, 0 to 1 out. Kinds: ${Object.keys(GRAPHS).join(', ')}.`,
    [N('Value', 'x', 0.5), T('Kind of graph', 'G', 'Bezier')],
    [O('Result', 'y', 'number')],
    (a) => {
      const wanted = text(a, 1).replace(/\s+/g, '').toLowerCase();
      const f = Object.entries(GRAPHS).find(([k]) => k.toLowerCase() === wanted)?.[1];
      if (!f) throw new Error(`There is no graph called ${text(a, 1)}. There are: ${Object.keys(GRAPHS).join(', ')}.`);
      return [f(Math.min(1, Math.max(0, num(a, 0))))];
    },
  ),
  comp('m.dedom', 'Deconstruct Domain', 'Maths', 'The start and the end of a domain.', [DOM()], [O('Start', 'S', 'number'), O('End', 'E', 'number')], (a) => {
    const d = domainAt(a, 0);
    return [d.a, d.b];
  }),
  comp('m.divdom', 'Divide Domain', 'Maths', 'A domain cut into equal parts.', [DOM(), I('Count', 'C', 10)], [O('Segments', 'S', 'domain')], (a) => {
    const d = domainAt(a, 0);
    const n = Math.max(1, int(a, 1));
    return [Array.from({ length: n }, (_, i) => domOf(d.a + ((d.b - d.a) * i) / n, d.a + ((d.b - d.a) * (i + 1)) / n))];
  }),
  comp(
    'm.consdom',
    'Consecutive Domains',
    'Maths',
    'Domains between each number of a list and the next (or, added up, between running totals).',
    [many(N('Numbers', 'N')), B('Additive', 'A', false)],
    [O('Domains', 'D', 'domain')],
    (a) => {
      let list = nums(a, 0);
      if (bool(a, 1)) {
        let s = 0;
        list = [0, ...list.map((v) => (s += v))];
      }
      return [list.slice(1).map((v, i) => domOf(list[i] as number, v))];
    },
  ),
  comp(
    'm.includes',
    'Includes',
    'Maths',
    'Whether a number lies within a domain, and how far outside it is.',
    [N('Value', 'V', 0), DOM()],
    [O('Includes', 'I', 'boolean'), O('Deviation', 'D', 'number')],
    (a) => {
      const d = domainAt(a, 1);
      const [lo, hi] = [Math.min(d.a, d.b), Math.max(d.a, d.b)];
      const v = num(a, 0);
      return [v >= lo && v <= hi, v < lo ? lo - v : v > hi ? v - hi : 0];
    },
  ),
  comp(
    'm.finddom',
    'Find Domain',
    'Maths',
    'Which of a list of domains a number falls in (−1 for none), and which comes nearest. Strict leaves the ends out.',
    [many(DOM('Domains', 'D')), N('Number', 'N', 0), B('Strict', 'S', false)],
    [O('Index', 'I', 'integer'), O('Neighbour', 'N', 'integer')],
    (a) => {
      const list = items(a, 0).map((v) => domainOfValue(v));
      const v = num(a, 1);
      const gap = (d: { a: number; b: number }) => Math.max(0, Math.min(d.a, d.b) - v, v - Math.max(d.a, d.b));
      let near = -1;
      list.forEach((d, i) => {
        if (near < 0 || gap(d) < gap(list[near] as { a: number; b: number })) near = i;
      });
      return [list.findIndex((d) => (bool(a, 2) ? v > Math.min(d.a, d.b) && v < Math.max(d.a, d.b) : gap(d) === 0)), near];
    },
  ),

  /* -------------------------------------------------------------- text -- */
  {
    ...comp(
      's.concat',
      'Concatenate',
      'Sets',
      'Pieces of text joined end to end: as many as there are inputs.',
      [T('Fragment A', 'A', ''), T('Fragment B', 'B', '')],
      [O('Result', 'R', 'text')],
      (a) => [a.map((_, k) => text(a, k)).join('')],
    ),
    grows: { side: 'inputs', port: (k) => T(`Fragment ${letter(k)}`, letter(k), ''), first: 2, least: 2 },
  },
  comp('s.join', 'Text Join', 'Sets', 'A list of texts made one, with a joiner between them.', [many(T('Text', 'T')), T('Join', 'J', ', ')], [O('Result', 'R', 'text')], (a) => [
    items(a, 0).map(describe).join(text(a, 1)),
  ]),
  comp('s.split', 'Text Split', 'Sets', 'Text cut wherever any of the separator letters stands.', [T('Text', 'T', ''), T('Separators', 'C', ',')], [O('Result', 'R', 'text')], (a) => {
    const seps = new Set([...text(a, 1)]);
    const out: string[] = [''];
    for (const ch of text(a, 0)) {
      if (seps.has(ch)) out.push('');
      else out[out.length - 1] += ch;
    }
    return [out];
  }),
  comp('s.textlen', 'Text Length', 'Sets', 'How many letters a text has.', [T('Text', 'T', '')], [O('Length', 'L', 'integer')], (a) => [[...text(a, 0)].length]),
  comp('s.replace', 'Replace Text', 'Sets', 'Every place a fragment stands in a text, replaced.', [T('Text', 'T', ''), T('Find', 'F', ''), T('Replace', 'R', '')], [O('Result', 'R', 'text')], (a) => [
    text(a, 1) ? text(a, 0).split(text(a, 1)).join(text(a, 2)) : text(a, 0),
  ]),
  comp('s.case', 'Text Case', 'Sets', 'A text in capitals and in small letters.', [T('Text', 'T', '')], [O('Upper case', 'U', 'text'), O('Lower case', 'L', 'text')], (a) => [
    text(a, 0).toUpperCase(),
    text(a, 0).toLowerCase(),
  ]),
  comp('s.trim', 'Text Trim', 'Sets', 'A text without the blanks at its start and end.', [T('Text', 'T', ''), B('Start', 'S', true), B('End', 'E', true)], [O('Result', 'R', 'text')], (a) => {
    let t = text(a, 0);
    if (bool(a, 1)) t = t.trimStart();
    if (bool(a, 2)) t = t.trimEnd();
    return [t];
  }),
  comp(
    's.fragment',
    'Text Fragment',
    'Sets',
    'Part of a text: from a letter (counted from 0), so many letters.',
    [T('Text', 'T', ''), I('Start', 'i', 0), I('Count', 'N', 1)],
    [O('Fragment', 'F', 'text')],
    (a) => [[...text(a, 0)].slice(Math.max(0, int(a, 1)), Math.max(0, int(a, 1)) + Math.max(0, int(a, 2))).join('')],
  ),
  comp('s.chars', 'Characters', 'Sets', 'A text as its letters, and each letter’s number in Unicode.', [T('Text', 'T', '')], [O('Characters', 'C', 'text'), O('Unicode', 'U', 'integer')], (a) => {
    const chars = [...text(a, 0)];
    return [chars, chars.map((c) => c.codePointAt(0) ?? 0)];
  }),
  {
    ...comp(
      's.format',
      'Format',
      'Sets',
      'A text with {0}, {1}, … replaced by its other inputs. {0:0.00} gives a number two places, {0:N1} one place and thousands apart, {0:P0} a percentage, {0:X} the hexadecimal form.',
      [T('Format', 'F', '{0} {1}'), maybe(T('Culture', 'C')), maybe(D('Data 0', '0')), maybe(D('Data 1', '1'))],
      [O('Text', 'T', 'text')],
      (a) => [text(a, 0).replace(/\{(\d+)(?::([^{}]*))?\}/g, (whole, k, how) => (a[Number(k) + 2] === undefined ? whole : shown(a[Number(k) + 2] as Value, how)))],
    ),
    grows: { side: 'inputs', port: (k) => maybe(D(`Data ${k}`, String(k))), first: 2, least: 1 },
  },
  comp(
    's.sorttext',
    'Sort Text',
    'Sets',
    'Texts in alphabetical order, with any values sorted along with them.',
    [many(T('Keys', 'K')), many({ ...D('Values', 'V'), optional: true })],
    [O('Keys', 'K', 'text'), O('Values', 'V')],
    (a) => {
      const keys = items(a, 0).map(describe);
      const values = items(a, 1);
      const order = keys.map((_, i) => i).sort((i, j) => (keys[i] as string).localeCompare(keys[j] as string));
      return [order.map((i) => keys[i] as string), values.length === keys.length ? order.map((i) => values[i] as Value) : []];
    },
  ),
  comp(
    's.textdist',
    'Text Distance',
    'Sets',
    'How many single letters must change to turn one text into another.',
    [T('Text A', 'A', ''), T('Text B', 'B', ''), B('Case sensitive', 'C', true)],
    [O('Distance', 'D', 'integer')],
    (a) => [bool(a, 2) ? editDistance(text(a, 0), text(a, 1)) : editDistance(text(a, 0).toLowerCase(), text(a, 1).toLowerCase())],
  ),
  comp(
    's.match',
    'Match Text',
    'Sets',
    'Whether a text fits a pattern, in which * stands for any letters and ? for any one letter, or a regular expression (or both).',
    [T('Text', 'T', ''), maybe(T('Pattern', 'P')), maybe(T('RegEx', 'R')), B('Case sensitive', 'C', true)],
    [O('Match', 'M', 'boolean')],
    (a) => [(a[1] === undefined || wildcard(text(a, 1), bool(a, 3)).test(text(a, 0))) && (a[2] === undefined || new RegExp(text(a, 2), bool(a, 3) ? 'u' : 'iu').test(text(a, 0)))],
  ),

  /* ------------------------------------------------------------- lists -- */
  comp(
    's.insert',
    'Insert Items',
    'Sets',
    'Items put into a list, each before the place given for it.',
    [many(D('List', 'L')), many(D('Items', 'I')), many(I('Indices', 'i')), B('Wrap', 'W', false)],
    [O('List', 'L')],
    (a) => {
      const list = [...items(a, 0)];
      const put = items(a, 1);
      const at = nums(a, 2).map(Math.round);
      // From the far end first, so that earlier places do not shift.
      const jobs = put.map((v, k) => ({ v, i: at[Math.min(k, at.length - 1)] ?? list.length })).sort((x, y) => y.i - x.i);
      for (const j of jobs) list.splice(bool(a, 3) ? ((j.i % (list.length + 1)) + list.length + 1) % (list.length + 1) : Math.min(Math.max(0, j.i), list.length), 0, j.v);
      return [list];
    },
  ),
  comp(
    's.replaceitems',
    'Replace Items',
    'Sets',
    'Items of a list replaced at the places given.',
    [many(D('List', 'L')), many(D('Items', 'I')), many(I('Indices', 'i')), B('Wrap', 'W', false)],
    [O('List', 'L')],
    (a) => {
      const list = [...items(a, 0)];
      const put = items(a, 1);
      nums(a, 2)
        .map(Math.round)
        .forEach((i, k) => {
          const at = bool(a, 3) && list.length ? ((i % list.length) + list.length) % list.length : i;
          if (at >= 0 && at < list.length && put.length) list[at] = put[Math.min(k, put.length - 1)] as Value;
        });
      return [list];
    },
  ),
  comp('s.splitlist', 'Split List', 'Sets', 'A list cut in two at a place.', [many(D('List', 'L')), I('Index', 'i', 1)], [O('List A', 'A'), O('List B', 'B')], (a) => {
    const list = items(a, 0);
    const i = Math.min(Math.max(0, int(a, 1)), list.length);
    return [list.slice(0, i), list.slice(i)];
  }),
  comp(
    's.sublist',
    'Sub List',
    'Sets',
    'The items of a list whose places lie within a domain.',
    [many(D('List', 'L')), DOM('Domain', 'D'), B('Wrap', 'W', false)],
    [O('List', 'L'), O('Index', 'I', 'integer')],
    (a) => {
      const list = items(a, 0);
      const d = domainAt(a, 1);
      const [lo, hi] = [Math.round(Math.min(d.a, d.b)), Math.round(Math.max(d.a, d.b))];
      const idx: number[] = [];
      for (let i = lo; i <= hi; i++) {
        if (bool(a, 2) && list.length) idx.push(((i % list.length) + list.length) % list.length);
        else if (i >= 0 && i < list.length) idx.push(i);
      }
      return [idx.map((i) => list[i] as Value), idx];
    },
  ),
  comp('s.index', 'Item Index', 'Sets', 'The first place an item stands in a list, or −1.', [many(D('List', 'L')), D('Item', 'i')], [O('Index', 'i', 'integer')], (a) => [
    items(a, 0).findIndex((v) => same(v, a[1] as Value)),
  ]),
  comp(
    's.member',
    'Member Index',
    'Sets',
    'Every place an item stands in a list, and how many there are.',
    [many(D('Set', 'S')), D('Member', 'M')],
    [O('Index', 'I', 'integer'), O('Count', 'N', 'integer')],
    (a) => {
      const at = items(a, 0).flatMap((v, i) => (same(v, a[1] as Value) ? [i] : []));
      return [at, at.length];
    },
  ),
  {
    ...comp(
      's.longest',
      'Longest List',
      'Sets',
      'Lists made as long as the longest by repeating the last item of the shorter ones.',
      [many(D('A', 'A')), many(D('B', 'B'))],
      [O('A', 'A'), O('B', 'B')],
      (a) => {
        const all = a.map((_, k) => items(a, k));
        const n = all.every((l) => l.length) ? Math.max(...all.map((l) => l.length)) : 0;
        return all.map((l) => Array.from({ length: n }, (_, i) => l[Math.min(i, l.length - 1)] as Value));
      },
    ),
    grows: LISTS,
  },
  {
    ...comp('s.shortest', 'Shortest List', 'Sets', 'Lists cut to the length of the shortest.', [many(D('A', 'A')), many(D('B', 'B'))], [O('A', 'A'), O('B', 'B')], (a) => {
      const n = Math.min(...a.map((_, k) => items(a, k).length));
      return a.map((_, k) => items(a, k).slice(0, n));
    }),
    grows: LISTS,
  },
  {
    ...comp('s.cross', 'Cross Reference', 'Sets', 'Every item of each list paired with every item of the others.', [many(D('A', 'A')), many(D('B', 'B'))], [O('A', 'A'), O('B', 'B')], (a) => {
      const all = a.map((_, k) => items(a, k));
      return all.map((l, k) => {
        const [before, after] = [all.slice(0, k).reduce((n, x) => n * x.length, 1), all.slice(k + 1).reduce((n, x) => n * x.length, 1)];
        return Array.from({ length: before }, () => l.flatMap((v) => Array.from({ length: after }, () => v))).flat();
      });
    }),
    grows: LISTS,
  },
  comp(
    's.dup',
    'Duplicate Data',
    'Sets',
    'Data repeated a number of times: the whole list again and again, or each item in turn.',
    [many(D('Data', 'D')), I('Number', 'N', 2), B('Order', 'O', true)],
    [O('Data', 'D')],
    (a) => {
      const list = items(a, 0);
      const n = Math.max(0, int(a, 1));
      return [bool(a, 2) ? Array.from({ length: n }, () => list).flat() : list.flatMap((v) => Array.from({ length: n }, () => v))];
    },
  ),
  comp('s.repeat', 'Repeat Data', 'Sets', 'Data repeated until it reaches a length.', [many(D('Data', 'D')), I('Length', 'L', 10)], [O('Data', 'D')], (a) => {
    const list = items(a, 0);
    return [list.length ? Array.from({ length: Math.max(0, int(a, 1)) }, (_, i) => list[i % list.length] as Value) : []];
  }),
  comp('s.stack', 'Stack Data', 'Sets', 'Each item repeated as many times as the number given for it.', [many(D('Data', 'D')), many(I('Stack', 'S', 2))], [O('Data', 'D')], (a) => {
    const counts = nums(a, 1).map(Math.round);
    return [items(a, 0).flatMap((v, i) => Array.from({ length: Math.max(0, counts[i % Math.max(1, counts.length)] ?? 1) }, () => v))];
  }),
  comp('s.fib', 'Fibonacci', 'Sets', 'Numbers each the sum of the two before, from two seeds.', [N('Seed A', 'A', 0), N('Seed B', 'B', 1), I('Number', 'N', 10)], [O('Series', 'S', 'number')], (a) => {
    const out = [num(a, 0), num(a, 1)];
    const n = Math.max(0, int(a, 2));
    while (out.length < n) out.push((out[out.length - 1] as number) + (out[out.length - 2] as number));
    return [out.slice(0, n)];
  }),
  comp(
    's.jitter',
    'Jitter',
    'Sets',
    'A list shuffled, wholly at strength 1 and less at lower strengths; and where each item came from.',
    [many(D('List', 'L')), N('Jitter', 'J', 1), I('Seed', 'S', 1)],
    [O('Values', 'V'), O('Indices', 'I', 'integer')],
    (a) => {
      const list = items(a, 0);
      const rnd = stream(int(a, 2));
      const j = Math.min(1, Math.max(0, num(a, 1)));
      // Each item is nudged along the list by up to the strength times the list's length, and the list sorted by where items land.
      const order = list.map((_, i) => ({ i, key: i + (rnd() - 0.5) * 2 * j * list.length })).sort((x, y) => x.key - y.key);
      return [order.map((o) => list[o.i] as Value), order.map((o) => o.i)];
    },
  ),
  comp('s.reduce', 'Random Reduce', 'Sets', 'A list with a number of items taken out at random.', [many(D('List', 'L')), I('Reduction', 'R', 1), I('Seed', 'S', 1)], [O('List', 'L')], (a) => {
    const list = items(a, 0);
    const rnd = stream(int(a, 2));
    const gone = new Set<number>();
    const n = Math.min(list.length, Math.max(0, int(a, 1)));
    while (gone.size < n) gone.add(Math.floor(rnd() * list.length));
    return [list.filter((_, i) => !gone.has(i))];
  }),
  comp('s.cullindex', 'Cull Index', 'Sets', 'A list without the items at the places given.', [many(D('List', 'L')), many(I('Indices', 'I')), B('Wrap', 'W', false)], [O('List', 'L')], (a) => {
    const list = items(a, 0);
    const gone = new Set(nums(a, 1).map((i) => (bool(a, 2) && list.length ? ((Math.round(i) % list.length) + list.length) % list.length : Math.round(i))));
    return [list.filter((_, i) => !gone.has(i))];
  }),
  comp('s.cullnth', 'Cull Nth', 'Sets', 'A list without every Nth item.', [many(D('List', 'L')), I('Cull frequency', 'N', 2)], [O('List', 'L')], (a) => {
    const n = Math.max(1, int(a, 1));
    return [items(a, 0).filter((_, i) => (i + 1) % n !== 0)];
  }),
  {
    ...comp(
      's.combine',
      'Combine Data',
      'Sets',
      'One list from several: each place takes its item from the first input that has one there.',
      [maybe(many(D('Input 0', '0'))), maybe(many(D('Input 1', '1')))],
      [O('Result', 'R'), O('Index', 'I', 'integer')],
      (a) => {
        const all = a.map((_, k) => items(a, k));
        const empty = (v: Value | undefined) => v === undefined || v === '' || (typeof v === 'object' && v.t === 'null');
        const from = Array.from({ length: Math.max(...all.map((l) => l.length)) }, (_, i) => all.findIndex((l) => !empty(l[i])));
        return [from.map((k, i) => (k < 0 ? NULL : (all[k]?.[i] as Value))), from];
      },
    ),
    nulls: true,
    grows: { side: 'inputs', port: (k) => maybe(many(D(`Input ${k}`, String(k)))), first: 2, least: 2 },
  },
  {
    ...comp(
      's.filter',
      'Stream Filter',
      'Sets',
      'Lets one of several streams through: the one whose number the gate gives.',
      [I('Gate', 'G', 0), maybe(many(D('Stream 0', '0'))), maybe(many(D('Stream 1', '1')))],
      [O('Stream', 'S')],
      (a) => {
        const k = int(a, 0);
        if (k < 0 || k > a.length - 2) throw new Error(`The gate asks for stream ${k}; there are 0 to ${a.length - 2}.`);
        return [items(a, k + 1)];
      },
    ),
    grows: { side: 'inputs', port: (k) => maybe(many(D(`Stream ${k}`, String(k)))), first: 2, least: 2 },
  },
  {
    ...comp(
      's.gate',
      'Stream Gate',
      'Sets',
      'Sends a stream out of one of several outputs: the one whose number the gate gives.',
      [many(D('Stream', 'S')), I('Gate', 'G', 0)],
      [O('Target 0', '0'), O('Target 1', '1')],
      (a, node) => Array.from({ length: Math.max(2, node.grown ?? 2) }, (_, k) => (k === int(a, 1) ? items(a, 0) : [])),
    ),
    grows: { side: 'outputs', port: (k) => O(`Target ${k}`, String(k)), first: 2, least: 2 },
  },
  comp(
    's.set',
    'Create Set',
    'Sets',
    'A list with every different item once, and for each item of the list its place in that set.',
    [many(D('List', 'L'))],
    [O('Set', 'S'), O('Map', 'M', 'integer')],
    (a) => {
      const set: Value[] = [];
      const map = items(a, 0).map((v) => {
        let i = set.findIndex((s) => same(s, v));
        if (i < 0) {
          set.push(v);
          i = set.length - 1;
        }
        return i;
      });
      return [set, map];
    },
  ),
  comp('s.union', 'Set Union', 'Sets', 'Everything that is in A or in B, each once.', [many(D('Set A', 'A')), many({ ...D('Set B', 'B'), optional: true })], [O('Union', 'U')], (a) => {
    const out: Value[] = [];
    for (const v of [...items(a, 0), ...items(a, 1)]) if (!out.some((s) => same(s, v))) out.push(v);
    return [out];
  }),
  comp('s.intersection', 'Set Intersection', 'Sets', 'What is in both A and B, each once.', [many(D('Set A', 'A')), many(D('Set B', 'B'))], [O('Intersection', 'I')], (a) => {
    const out: Value[] = [];
    for (const v of items(a, 0)) if (items(a, 1).some((s) => same(s, v)) && !out.some((s) => same(s, v))) out.push(v);
    return [out];
  }),
  comp('s.difference', 'Set Difference', 'Sets', 'What is in A and not in B.', [many(D('Set A', 'A')), many({ ...D('Set B', 'B'), optional: true })], [O('Difference', 'D')], (a) => [
    items(a, 0).filter((v) => !items(a, 1).some((s) => same(s, v))),
  ]),
  comp('s.subset', 'SubSet', 'Sets', 'Whether everything in B is also in A.', [many(D('Set A', 'A')), many(D('Set B', 'B'))], [O('Result', 'R', 'boolean')], (a) => [
    items(a, 1).every((v) => items(a, 0).some((s) => same(s, v))),
  ]),
  comp('s.disjoint', 'Disjoint', 'Sets', 'Whether A and B have nothing in common.', [many(D('Set A', 'A')), many(D('Set B', 'B'))], [O('Result', 'R', 'boolean')], (a) => [
    !items(a, 0).some((v) => items(a, 1).some((s) => same(s, v))),
  ]),
  comp(
    's.dedupe',
    'Delete Consecutive',
    'Sets',
    'A list without items that repeat the one before them, and how many were taken out.',
    [many(D('Set', 'S')), B('Wrap', 'W', false)],
    [O('Set', 'S'), O('Count', 'N', 'integer')],
    (a) => {
      const list = items(a, 0);
      const out = list.filter((v, i) => i === 0 || !same(v, list[i - 1] as Value));
      if (bool(a, 1) && out.length > 1 && same(out[0] as Value, out[out.length - 1] as Value)) out.pop();
      return [out, list.length - out.length];
    },
  ),
  comp(
    's.replacemembers',
    'Replace Members',
    'Sets',
    'Every item of a list that stands in Find, replaced by the item at the same place in Replace.',
    [many(D('Set', 'S')), many(D('Find', 'F')), many(D('Replace', 'R'))],
    [O('Result', 'R')],
    (a) => {
      const [find, put] = [items(a, 1), items(a, 2)];
      return [
        items(a, 0).map((v) => {
          const i = find.findIndex((f) => same(f, v));
          return i >= 0 && put[i] !== undefined ? (put[i] as Value) : v;
        }),
      ];
    },
  ),
  comp(
    's.sift',
    'Sift Pattern',
    'Sets',
    'Items shared out between two outputs by a pattern of 0s and 1s, repeated along the list.',
    [many(D('List', 'L')), many(I('Sift pattern', 'P', 0))],
    [O('Output 0', '0'), O('Output 1', '1')],
    (a) => {
      const pattern = nums(a, 1).map(Math.round);
      const out: [Value[], Value[]] = [[], []];
      items(a, 0).forEach((v, i) => {
        out[(pattern[i % Math.max(1, pattern.length)] ?? 0) === 1 ? 1 : 0].push(v);
      });
      return out;
    },
  ),
  comp(
    's.sortkeys',
    'Sort By Keys',
    'Sets',
    'A list put in the order of numbers given beside it, smallest first.',
    [many(N('Keys', 'K')), many(D('Values', 'A'))],
    [O('Keys', 'K', 'number'), O('Values', 'A')],
    (a) => {
      const keys = nums(a, 0);
      const values = items(a, 1);
      const order = keys.map((_, i) => i).sort((i, j) => (keys[i] as number) - (keys[j] as number));
      return [order.map((i) => keys[i] as number), order.filter((i) => i < values.length).map((i) => values[i] as Value)];
    },
  ),

  /* ------------------------------------------------------------- trees -- */
  {
    id: 's.stats',
    name: 'Tree Statistics',
    category: 'Sets',
    help: 'What a tree holds: the path of every branch, how many items each has, and how many branches there are.',
    inputs: [D('Tree', 'T')],
    outputs: [O('Paths', 'P', 'text'), O('Length', 'L', 'integer'), O('Count', 'C', 'integer')],
    trees: ([t = []]) => [
      [
        branch(
          [0],
          t.map((b) => pathKey(b.path)),
        ),
      ],
      [
        branch(
          [0],
          t.map((b) => b.items.length),
        ),
      ],
      [branch([0], [t.length])],
    ],
  },
  {
    id: 's.branch',
    name: 'Tree Branch',
    category: 'Sets',
    help: 'One branch of a tree, by its path, written like {0;1}.',
    inputs: [D('Tree', 'T'), T('Path', 'P', '{0}')],
    outputs: [O('Branch', 'B')],
    trees: ([t = [], p = []]) => {
      const wanted = pathKey(parsePath(describe((p[0]?.items[0] ?? '{0}') as Value)));
      const hit = t.find((b) => pathKey(b.path) === wanted);
      return [hit ? [hit] : []];
    },
  },
  {
    id: 's.treeitem',
    name: 'Tree Item',
    category: 'Sets',
    help: 'One item of a tree: the branch by its path, and the place in it.',
    inputs: [D('Tree', 'T'), T('Path', 'P', '{0}'), I('Index', 'i', 0), B('Wrap', 'W', false)],
    outputs: [O('Item', 'E')],
    trees: ([t = [], p = [], i = [], w = []]) => {
      const wanted = pathKey(parsePath(describe((p[0]?.items[0] ?? '{0}') as Value)));
      const hit = t.find((b) => pathKey(b.path) === wanted);
      const at = Math.round(Number(i[0]?.items[0] ?? 0));
      const item = hit?.items.length ? hit.items[w[0]?.items[0] === true ? ((at % hit.items.length) + hit.items.length) % hit.items.length : at] : undefined;
      return [item === undefined ? [] : [branch(hit?.path ?? [0], [item])]];
    },
  },
  {
    id: 's.flipmatrix',
    name: 'Flip Matrix',
    category: 'Sets',
    help: 'Rows made columns: the first items of every branch together, then the second, and so on.',
    inputs: [D('Data', 'D')],
    outputs: [O('Data', 'D')],
    trees: ([t = []]) => {
      const n = Math.max(0, ...t.map((b) => b.items.length));
      return [
        Array.from({ length: n }, (_, k) =>
          branch(
            [k],
            t.flatMap((b) => (k < b.items.length ? [b.items[k] as Value] : [])),
          ),
        ),
      ];
    },
  },
  {
    id: 's.entwine',
    name: 'Entwine',
    category: 'Sets',
    help: 'Lists made the branches {0}, {1}, {2}… of one tree; without Flatten each keeps its own branches below its number.',
    inputs: [maybe(D('Branch {0}', '{0}')), maybe(D('Branch {1}', '{1}')), maybe(D('Branch {2}', '{2}'))],
    outputs: [O('Result', 'R')],
    settings: [{ key: 'on', label: 'Flatten the inputs', kind: 'check', fallback: true }],
    grows: { side: 'inputs', port: (k) => maybe(D(`Branch {${k}}`, `{${k}}`)), first: 3, least: 1 },
    trees: (inputs, node) => [
      inputs.flatMap((t, k) =>
        !t.length
          ? []
          : node.on === false
            ? t.map((b) => branch([k, ...b.path], b.items))
            : [
                branch(
                  [k],
                  t.flatMap((b) => b.items),
                ),
              ],
      ),
    ],
  },
  {
    id: 's.shiftpaths',
    name: 'Shift Paths',
    category: 'Sets',
    help: 'Paths shortened from the end (a negative offset) or from the start; branches that come to the same path are joined.',
    inputs: [D('Data', 'D'), I('Offset', 'O', -1)],
    outputs: [O('Data', 'D')],
    trees: ([t = [], o = []]) => {
      const by = Math.round(Number(o[0]?.items[0] ?? -1));
      const merged = new Map<string, Branch>();
      for (const b of t) {
        const cut = by < 0 ? b.path.slice(0, Math.max(1, b.path.length + by)) : b.path.slice(Math.min(by, b.path.length - 1));
        const path = cut.length ? cut : [0];
        const old = merged.get(pathKey(path));
        merged.set(pathKey(path), branch(path, [...(old?.items ?? []), ...b.items]));
      }
      return [[...merged.values()]];
    },
  },
  {
    id: 's.prune',
    name: 'Prune Tree',
    category: 'Sets',
    help: 'A tree without the branches that hold fewer items than a least number, or more than a most (0 for no limit).',
    inputs: [D('Tree', 'T'), I('Minimum', 'N0', 1), I('Maximum', 'N1', 0)],
    outputs: [O('Tree', 'T')],
    trees: ([t = [], lo = [], hi = []]) => {
      const [min, max] = [Math.round(Number(lo[0]?.items[0] ?? 1)), Math.round(Number(hi[0]?.items[0] ?? 0))];
      return [t.filter((b) => b.items.length >= min && (max <= 0 || b.items.length <= max))];
    },
  },
  {
    id: 's.clean',
    name: 'Clean Tree',
    category: 'Sets',
    help: 'A tree without its nulls, without values that are of no use (numbers that are not numbers, blank text) and without the branches left empty: each as asked.',
    inputs: [B('Remove Nulls', 'N', true), B('Remove Invalid', 'X', true), B('Remove Empty', 'E', true), D('Tree', 'T')],
    outputs: [O('Tree', 'T')],
    nulls: true,
    trees: ([n = [], x = [], e = [], t = []]) => {
      const on = (tree: Tree) => tree[0]?.items[0] !== false;
      const none = (v: Value) => typeof v === 'object' && v.t === 'null';
      const bad = (v: Value) => v === '' || (typeof v === 'number' && !Number.isFinite(v));
      return [
        t
          .map((b) =>
            branch(
              b.path,
              b.items.filter((v) => !(on(n) && none(v)) && !(on(x) && bad(v))),
            ),
          )
          .filter((b) => !on(e) || b.items.length > 0),
      ];
    },
  },
  {
    id: 's.explode',
    name: 'Explode Tree',
    category: 'Sets',
    help: 'The first branches of a tree, each from an output of its own.',
    inputs: [D('Data', 'D')],
    outputs: [O('Branch 0', '0'), O('Branch 1', '1'), O('Branch 2', '2'), O('Branch 3', '3')],
    grows: { side: 'outputs', port: (k) => O(`Branch ${k}`, String(k)), first: 4, least: 1 },
    trees: ([t = []], node) => Array.from({ length: Math.max(1, node.grown ?? 4) }, (_, k) => (t[k] ? [branch([0], (t[k] as Branch).items)] : [])),
  },
  {
    id: 's.reversetree',
    name: 'Reverse Data',
    category: 'Sets',
    help: 'The branches of a tree in the opposite order (the items in each stay as they are).',
    inputs: [D('Data', 'D')],
    outputs: [O('Data', 'D')],
    trees: ([t = []]) => [[...t].reverse().map((b, i) => branch(t[i]?.path ?? b.path, b.items))],
  },
];

/** The domain an input holds, as its two ends. */
export function domainOfValue(v: Value | undefined): { a: number; b: number } {
  if (v && typeof v === 'object' && v.t === 'dom') return v;
  if (typeof v === 'number') return { a: 0, b: v };
  if (typeof v === 'string') {
    const m = /^\s*(-?[\d.]+)\s*(?:to|,|\.\.)\s*(-?[\d.]+)\s*$/i.exec(v);
    if (m) return { a: Number(m[1]), b: Number(m[2]) };
  }
  if (v === undefined) return { a: 0, b: 1 };
  throw new Error(`Expected a domain, got ${describe(v)}.`);
}
function domainAt(a: readonly (Value | readonly Value[])[], i: number): { a: number; b: number } {
  return domainOfValue(a[i] as Value | undefined);
}
/** A domain input that may be left unwired: it is then 0 to 1. */
function maybeDom(name: string, nick: string) {
  return { ...DOM(name, nick), optional: true };
}
