/** Cases for graph-data.ts: domains of two directions, matrices, dates, triangles, nulls, sequences, sets, paths and the parameters that hold them. */
import { expect } from 'vitest';
import type { Value } from '../../../src/lib/nurbs/graph';
import { bad, DOM, type GCase, g, gt, lineOf, list, NULLV, n, near, P, p, paths, T, tree, when } from './kit';

const M = (rows: number, cols: number, ...v: number[]): Value => ({ t: 'matrix', rows, cols, v });
const m = (v: unknown) => v as { rows: number; cols: number; v: number[] };
const D2V = (u0: number, u1: number, v0: number, v1: number): Value => ({ t: 'dom2', u: { a: u0, b: u1 }, v: { a: v0, b: v1 } });
const CXV = (re: number, im: number): Value => ({ t: 'cx', re, im });
const TRIANGLE = [P(0, 0), P(4, 0), P(0, 3)];

export const DATA_CASES: readonly GCase[] = [
  g('m.dom2', [DOM(0, 2), DOM(-1, 1)], (o) => expect(o[0]).toEqual(D2V(0, 2, -1, 1))),
  g('m.dom2n', [1, 2, 3, 4], (o) => expect(o[0]).toEqual(D2V(1, 2, 3, 4))),
  g('m.dedom2', [D2V(1, 2, 3, 4)], (o) => expect(o).toEqual([DOM(1, 2), DOM(3, 4)])),
  g('m.dedom2n', [D2V(1, 2, 3, 4)], (o) => expect(o).toEqual([1, 2, 3, 4])),
  g('m.bounds2', [[P(1, 5, 9), P(-2, 7, 0), P(4, 6, 3)]], (o) => expect(o[0]).toEqual(D2V(-2, 4, 5, 7))),
  bad('m.bounds2', [[]], /no points/),
  g('m.divdom2', [D2V(0, 4, 0, 6), 2, 3], (o) => {
    expect(list(o[0])).toHaveLength(6);
    expect(list(o[0])[0]).toEqual(D2V(0, 2, 0, 2));
    // Row after row along U: the fourth is the first of the second half of U.
    expect(list(o[0])[3]).toEqual(D2V(2, 4, 0, 2));
    expect(list(o[0])[5]).toEqual(D2V(2, 4, 4, 6));
  }),

  g('m.matrix', [2, 3, [1, 2, 3, 4, 5, 6]], (o) => expect(o[0]).toEqual(M(2, 3, 1, 2, 3, 4, 5, 6))),
  // Without numbers it is the identity.
  g('m.matrix', [2, 2, []], (o) => expect(m(o[0]).v).toEqual([1, 0, 0, 1])),
  bad('m.matrix', [2, 2, [1, 2, 3]], /takes 4 numbers; 3 were given/),
  g('m.dematrix', [M(2, 3, 1, 2, 3, 4, 5, 6)], (o) => expect(o).toEqual([2, 3, [1, 2, 3, 4, 5, 6]])),
  g('m.showmatrix', [M(2, 2, 1, -20, 3.5, 4)], (o) => expect(o[0]).toEqual(['  1  -20', '3.5    4'])),
  g('m.invmatrix', [M(2, 2, 4, 7, 2, 6)], (o) => {
    near(m(o[0]).v, [0.6, -0.7, -0.2, 0.4], 12);
    expect(o[1]).toBe(true);
  }),
  // Rows that are multiples of each other: no inverse.
  g('m.invmatrix', [M(2, 2, 1, 2, 2, 4)], (o) => expect(o).toEqual([NULLV, false])),
  bad('m.invmatrix', [M(2, 3, 1, 2, 3, 4, 5, 6)], /Only a square matrix/),
  g('m.transpose', [M(2, 3, 1, 2, 3, 4, 5, 6)], (o) => expect(o[0]).toEqual(M(3, 2, 1, 4, 2, 5, 3, 6))),
  g('m.swapcols', [M(2, 3, 1, 2, 3, 4, 5, 6), 0, 2], (o) => expect(m(o[0]).v).toEqual([3, 2, 1, 6, 5, 4])),
  bad('m.swapcols', [M(2, 3, 1, 2, 3, 4, 5, 6), 0, 3], /columns 0 to 2/),
  g('m.swaprows', [M(2, 3, 1, 2, 3, 4, 5, 6), 0, 1], (o) => expect(m(o[0]).v).toEqual([4, 5, 6, 1, 2, 3])),

  g('m.majority', [true, false, true], (o) => expect(o[0]).toBe(true)),
  g('m.majority', [true, false, false], (o) => expect(o[0]).toBe(false)),
  g('m.eval', ['sqrt(x^2+y^2)*z', 3, 4, 2], (o) => expect(o[0]).toBe(10)),
  bad('m.eval', ['x+', 1, 2, 3], /Unexpected/),

  g('m.date', [2026, 12, 27, 14, 30, 5], (o) => expect(when(o[0])).toBe('2026-12-27T14:30:05')),
  // A month past the end of the year rolls on into the next.
  g('m.date', [2026, 14, 1, 0, 0, 0], (o) => expect(when(o[0])).toBe('2027-02-01')),
  // The Hebrew new year 5787 fell on 12 September 2026; 1 Muharram 1448 on 16 June 2026; Nowruz 1405 on 21 March 2026.
  g('m.exotic', [5787, 1, 1, 2], (o) => expect(when(o[0])).toBe('2026-09-12')),
  g('m.exotic', [1448, 1, 1, 3], (o) => expect(when(o[0])).toBe('2026-06-16')),
  g('m.exotic', [1405, 1, 1, 4], (o) => expect(when(o[0])).toBe('2026-03-21')),
  // The Julian calendar runs 13 days behind in this century; the October Revolution of 25 October 1917 was 7 November.
  g('m.exotic', [1917, 10, 25, 1], (o) => expect(when(o[0])).toBe('1917-11-07')),
  g('m.exotic', [2026, 12, 27, 0], (o) => expect(when(o[0])).toBe('2026-12-27')),
  // 1 Chaitra 1948 of the Indian national calendar is 22 March 2026; the Buddhist year 2569 is 2026.
  g('m.exotic', [1948, 1, 1, 5], (o) => expect(when(o[0])).toBe('2026-03-22')),
  g('m.exotic', [2569, 12, 27, 6], (o) => expect(when(o[0])).toBe('2026-12-27')),
  g('m.exotic', [115, 12, 27, 9], (o) => expect(when(o[0])).toBe('2026-12-27')),
  bad('m.exotic', [2026, 1, 1, 12], /Calendars are numbered 0 to 9/),
  bad('m.exotic', [5787, 1, 31, 2], /has no day 31 of month 1/),
  // 5787 is a leap year of thirteen months: its seventh is the second Adar, and Nisan its eighth; 5786 has twelve.
  g('m.exotic', [5787, 7, 1, 2], (o) => expect(when(o[0])).toBe('2027-03-10')),
  g('m.exotic', [5787, 8, 1, 2], (o) => expect(when(o[0])).toBe('2027-04-08')),
  g('m.exotic', [5786, 12, 29, 2], (o) => expect(when(o[0])).toBe('2026-09-11')),
  bad('m.exotic', [5786, 13, 1, 2], /has no day 1 of month 13/),
  g('m.time', [14, 30, 5.5], (o) => expect((o[0] as { ms: number }).ms).toBe((14 * 3600 + 30 * 60 + 5.5) * 1000)),
  g('m.smoothtime', [1.5, 0.25, 0, 30], (o) => expect((o[0] as { ms: number }).ms).toBe(1.5 * 86400000 + 900000 + 30000)),
  g('m.dedate', [T('2026-12-27T14:30:05')], (o) => expect(o).toEqual([2026, 12, 27, 14, 30, 5])),
  g('m.dedate', ['2024-02-29 23:59'], (o) => expect(o).toEqual([2024, 2, 29, 23, 59, 0])),
  bad('m.dedate', ['next Tuesday'], /Expected a date or time/),
  g('m.combine', [T('2026-12-27T09:00:00'), T('1970-01-01T14:30:00')], (o) => expect(when(o[0])).toBe('2026-12-27T14:30:00')),
  g('m.daterange', [T('2026-12-01'), T('2026-12-31'), 4], (o) => expect(list(o[0]).map(when)).toEqual(['2026-12-01', '2026-12-11', '2026-12-21', '2026-12-31'])),
  g('m.interpdate', [T('2026-01-01'), T('2026-01-03'), 0.25], (o) => expect(when(o[0])).toBe('2026-01-01T12:00:00')),

  // The 3, 4, 5 triangle from its two legs.
  g('m.right', [undefined, undefined, 3, 4, undefined], (o) => {
    expect(n(o[0])).toBeCloseTo(Math.atan2(3, 4), 12);
    expect(n(o[1])).toBeCloseTo(Math.atan2(4, 3), 12);
    near([n(o[2]), n(o[3]), n(o[4])], [3, 4, 5], 12);
  }),
  // And from an angle and the long side.
  g('m.right', [Math.PI / 6, undefined, undefined, undefined, 10], (o) => near([n(o[1]), n(o[2]), n(o[3]), n(o[4])], [Math.PI / 3, 5, Math.sqrt(75), 10], 10)),
  bad('m.right', [undefined, undefined, 3, undefined, undefined], /needs two of its angles and sides/),
  // Three sides; two sides and the angle between; a side and two angles.
  g('m.triangle', [undefined, undefined, undefined, 3, 4, 5], (o) => near([n(o[0]), n(o[1]), n(o[2])], [Math.atan2(3, 4), Math.atan2(4, 3), Math.PI / 2], 10)),
  g('m.triangle', [undefined, undefined, Math.PI / 2, 3, 4, undefined], (o) => near([n(o[0]), n(o[1]), n(o[5])], [Math.atan2(3, 4), Math.atan2(4, 3), 5], 10)),
  g('m.triangle', [Math.PI / 3, Math.PI / 3, undefined, 2, undefined, undefined], (o) => near([n(o[2]), n(o[3]), n(o[4]), n(o[5])], [Math.PI / 3, 2, 2, 2], 10)),
  // Two sides and the angle across from one of them.
  g('m.triangle', [Math.PI / 6, undefined, undefined, 5, 10, undefined], (o) => near([n(o[1]), n(o[2]), n(o[5])], [Math.PI / 2, Math.PI / 3, Math.sqrt(75)], 6)),
  bad('m.triangle', [1, 1, 1, undefined, undefined, undefined], /give a side as well/),
  bad('m.triangle', [undefined, undefined, undefined, 1, 1, 5], /No triangle has those sides/),
  bad('m.triangle', [Math.PI / 2, undefined, undefined, 1, 5, undefined], /No triangle has those sides and that angle/),
  g('m.centroid', TRIANGLE, (o) => {
    near(p(o[0]), [4 / 3, 1, 0], 12);
    expect(lineOf(o[1])).toMatchObject({ a: [0, 0, 0], b: [2, 1.5, 0] });
    expect(lineOf(o[3]).b).toEqual([2, 0, 0]);
  }),
  bad('m.centroid', [P(0, 0), P(1, 1), P(2, 2)], /lie on one line/),
  // A right-angled triangle: the centre of its circle is the middle of the long side, and its heights meet at the right angle.
  g('m.circumcentre', TRIANGLE, (o) => {
    near(p(o[0]), [2, 1.5, 0], 12);
    expect(lineOf(o[1]).a).toEqual([2, 0, 0]);
  }),
  // The circle inside a 3, 4, 5 triangle has radius 1.
  g('m.incentre', TRIANGLE, (o) => {
    near(p(o[0]), [1, 1, 0], 12);
    // The bisector of the right angle meets the long side where y = x.
    near(lineOf(o[1]).b, [12 / 7, 12 / 7, 0], 12);
  }),
  g('m.orthocentre', TRIANGLE, (o) => {
    near(p(o[0]), [0, 0, 0], 12);
    near(lineOf(o[1]).b, [36 / 25, 48 / 25, 0], 12);
  }),
  g('m.orthocentre', [P(0, 0), P(6, 0), P(2, 4)], (o) => near(p(o[0]), [2, 2, 0], 12)),

  g('m.blur', [[0, 0, 12, 0, 0], 0.5, 1, false, false], (o) => expect(o[0]).toEqual([0, 3, 6, 3, 0])),
  g('m.blur', [[4, 0, 0, 0], 1, 1, true, false], (o) => expect(o[0]).toEqual([4, 2, 0, 0])),
  g('m.blur', [[4, 0, 0, 0], 1, 1, false, true], (o) => expect(o[0]).toEqual([0, 2, 0, 2])),
  g('m.interp', [[0, 10, 30], 0.75], (o) => expect(o[0]).toBe(20)),
  g('m.interp', [[P(0, 0), P(10, 0)], 0.3], (o) => near(p(o[0]), [3, 0, 0], 12)),
  g('m.interp', [['#000000', '#ff8000'], 0.5], (o) => expect(o[0]).toBe('#804000')),
  bad('m.interp', [[1, 'two'], 0.5], /not of one kind/),
  g('m.cx', [3, -4], (o) => expect(o[0]).toEqual(CXV(3, -4))),
  g('m.cxparts', [CXV(3, -4)], (o) => expect(o).toEqual([3, -4])),
  g('m.cxparts', ['2.5-1.5i'], (o) => expect(o).toEqual([2.5, -1.5])),
  g('m.cxconj', [CXV(3, -4)], (o) => expect(o[0]).toEqual(CXV(3, 4))),
  g('m.cxmod', [CXV(3, -4)], (o) => expect(o[0]).toBe(5)),
  g('m.cxarg', [CXV(0, 2)], (o) => expect(n(o[0])).toBeCloseTo(Math.PI / 2, 12)),

  g('s.null', [NULLV], (o) => expect(o).toEqual([true, true, 'A null'])),
  g('s.null', [Number.NaN], (o) => expect(o.slice(0, 2)).toEqual([false, true])),
  g('s.null', [P(1, 2, 3)], (o) => expect(o).toEqual([false, false, '{1, 2, 3}'])),
  g(
    's.replacenulls',
    [
      [1, NULLV, 3, NULLV],
      [10, 20],
    ],
    (o) => expect(o).toEqual([[1, 20, 3, 20], 2]),
  ),
  bad('s.replacenulls', [[NULLV], []], /nothing to put in place/),
  g(
    's.pick',
    [
      [0, 1, 1, 0, 2],
      ['a', 'b', 'c', 'd', 'e'],
      ['A', 'B', 'C', 'D', 'E'],
      [1, 2, 3, 4, 5],
    ],
    (o) => expect(o[0]).toEqual(['a', 'B', 'C', 'd', 5]),
  ),
  // A place the stream does not reach gives a null.
  g('s.pick', [[0, 0], ['a'], [], []], (o) => expect(o[0]).toEqual(['a', NULLV])),
  bad('s.pick', [[3], ['a'], [], []], /asks for stream 3/),

  g('s.charseq', [29, 'abcdefghijklmnopqrstuvwxyz', undefined], (o) => {
    expect(list(o[0]).slice(0, 3)).toEqual(['a', 'b', 'c']);
    expect(list(o[0]).slice(25)).toEqual(['z', 'aa', 'ab', 'ac']);
  }),
  g('s.charseq', [4, 'XY', 'Row {0}'], (o) => expect(o[0]).toEqual(['Row X', 'Row Y', 'Row XX', 'Row XY'])),
  // Fibonacci from its first two numbers.
  g('s.sequence', ['x+y', 8, [1, 1]], (o) => expect(o[0]).toEqual([1, 1, 2, 3, 5, 8, 13, 21])),
  g('s.sequence', ['x*2+i', 5, [1]], (o) => expect(o[0]).toEqual([1, 3, 8, 19, 42])),

  g(
    's.symdiff',
    [
      [1, 2, 3, 4],
      [3, 4, 5, 5],
    ],
    (o) => expect(o[0]).toEqual([1, 2, 5]),
  ),
  g(
    's.setmajority',
    [
      [1, 2, 3],
      [2, 3, 4],
      [3, 4, 5],
    ],
    (o) => expect(o[0]).toEqual([2, 3, 4]),
  ),
  g('s.findsimilar', [7.2, [1, 5, 8, 12]], (o) => expect(o).toEqual([8, 2])),
  g('s.findsimilar', ['kitten', ['mitten', 'sitting', 'bitter']], (o) => expect(o).toEqual(['mitten', 0])),
  g('s.findsimilar', [P(1, 1), [P(5, 5), P(0, 0), P(3, 0)]], (o) => expect(o[1]).toBe(1)),
  g('s.keyvalue', [['a', 'b', 'c'], [1, 2, 3], 'b'], (o) => expect(o[0]).toBe(2)),
  g('s.keyvalue', [['a', 'b'], [1, 2], 'z'], (o) => expect(o[0]).toEqual(NULLV)),
  bad('s.keyvalue', [['a', 'b'], [1], 'a'], /one value to each key/),
  gt('s.cartesian', [tree([[0], ['a', 'b']]), tree([[0], [1, 2, 3]])], (t) => {
    expect(paths(t[0])).toBe('{0;0}:2 {0;1}:2 {0;2}:2 {1;0}:2 {1;1}:2 {1;2}:2');
    expect(t[0]?.[4]?.items).toEqual(['b', 2]);
  }),

  gt(
    's.trimtree',
    [
      tree(
        [[0, 0], [1]],
        [
          [0, 1],
          [2, 3],
        ],
        [[1, 0], [4]],
      ),
      tree([[0], [1]]),
    ],
    (t) => {
      expect(paths(t[0])).toBe('{0}:3 {1}:1');
      expect(t[0]?.[0]?.items).toEqual([1, 2, 3]);
    },
  ),
  gt(
    's.unflatten',
    [
      tree([[0], [1, 2, 3, 4, 5]]),
      tree(
        [
          [0, 0],
          ['a', 'b'],
        ],
        [[0, 1], []],
        [[3], ['c', 'd', 'e']],
      ),
    ],
    (t) => {
      expect(paths(t[0])).toBe('{0;0}:2 {0;1}:0 {3}:3');
      expect(t[0]?.[2]?.items).toEqual([3, 4, 5]);
    },
  ),
  // What the guide has no room for goes into its last branch.
  gt('s.unflatten', [tree([[0], [1, 2, 3]]), tree([[4], ['a']], [[5], ['b']])], (t) => expect(paths(t[0])).toBe('{4}:1 {5}:2')),
  gt('s.matchtree', [tree([[0], [1]], [[1], [2, 3]]), tree([[5, 0], ['a']], [[5, 1], ['b']])], (t) => expect(paths(t[0])).toBe('{5;0}:1 {5;1}:2')),
  { id: 's.matchtree', trees: [tree([[0], [1]]), tree([[0], [1]], [[1], [2]])], fails: /1 branches and the guide 2/ },
  // Rows and columns changed over, as Flip Matrix does.
  gt(
    's.pathmapper',
    [tree([[0], ['a', 'b']], [[1], ['c', 'd']])],
    (t) => {
      expect(paths(t[0])).toBe('{0}:2 {1}:2');
      expect(t[0]?.map((b) => b.items)).toEqual([
        ['a', 'c'],
        ['b', 'd'],
      ]);
    },
    { node: { text: '{A}(i) -> {i}(A)' } },
  ),
  gt('s.pathmapper', [tree([[2, 0], [1]], [[2, 1], [2]])], (t) => expect(paths(t[0])).toBe('{2;2}:1 {3;1}:1'), { node: { text: '{A;B} -> {A+B;A-B*1}' } }),
  { id: 's.pathmapper', trees: [tree([[0, 1], [1]])], node: { text: '{A} -> {A}' }, fails: /reads paths of 1 index, and \{0;1\} has 2/ },
  gt('s.splittree', [tree([[0, 0], [1]], [[0, 1], [2]], [[1, 0], [3]], [[2], [4]]), tree([[0], ['{0;?}', '{2}']])], (t) => {
    expect(paths(t[0])).toBe('{0;0}:1 {0;1}:1 {2}:1');
    expect(paths(t[1])).toBe('{1;0}:1');
  }),
  gt('s.splittree', [tree([[0, 0], [1]], [[0, 5], [2]], [[1, 2], [3]]), tree([[0], ['{*;(2 to 5)}']])], (t) => expect(paths(t[0])).toBe('{0;5}:1 {1;2}:1')),
  // Each item beside the next in its branch.
  gt('s.relitem', [tree([[0], [1, 2, 3]]), tree([[0], ['{0}[+1]']])], (t) => {
    expect(t[0]?.[0]?.items).toEqual([1, 2]);
    expect(t[1]?.[0]?.items).toEqual([2, 3]);
  }),
  // Each item beside the one at the same place in the next branch; the last branch has none, unless paths wrap.
  gt('s.relitem', [tree([[0], ['a', 'b']], [[1], ['c', 'd']]), tree([[0], ['{+1}']])], (t) => {
    expect(t[1]?.map((b) => b.items)).toEqual([['c', 'd'], []]);
  }),
  gt('s.relitem', [tree([[0], ['a', 'b']], [[1], ['c', 'd']]), tree([[0], ['{+1}[+1]']]), tree([[0], [true]]), tree([[0], [true]])], (t) => {
    expect(t[1]?.map((b) => b.items)).toEqual([
      ['d', 'c'],
      ['b', 'a'],
    ]);
  }),
  gt('s.relitems', [tree([[0], [1, 2]]), tree([[0], [10, 20, 30]]), tree([[0], ['{0}[+1]']])], (t) => {
    expect(t[0]?.[0]?.items).toEqual([1, 2]);
    expect(t[1]?.[0]?.items).toEqual([20, 30]);
  }),
  g('s.conpath', [[0, 3, 1]], (o) => expect(o[0]).toBe('{0;3;1}')),
  g('s.depath', ['{0;3;1}'], (o) => expect(o[0]).toEqual([0, 3, 1])),
  bad('s.depath', ['{0;x}'], /Expected a path such as \{0;1\}/),
  g('s.pathcompare', ['{0;3;1}', '{0;*}'], (o) => expect(o[0]).toBe(true)),
  g('s.pathcompare', ['{0;3;1}', '{0;!3;?}'], (o) => expect(o[0]).toBe(false)),
  g('s.pathcompare', ['{4}', '{>=4}'], (o) => expect(o[0]).toBe(true)),
  g('s.pathcompare', ['{4}', '{(1,2,5)}'], (o) => expect(o[0]).toBe(false)),
  bad('s.pathcompare', ['{4}', '{x}'], /is not something a path mask can hold/),
  gt('s.replacepaths', [tree([[0, 0], [1]], [[0, 1], [2]], [[1, 0], [3]]), tree([[0], ['{0;?}']]), tree([[0], ['{9}']])], (t) => {
    expect(paths(t[0])).toBe('{1;0}:1 {9}:2');
  }),

  g('p.colour', ['255, 128, 0'], (o) => expect(o[0]).toBe('#ff8000')),
  g('p.colour', ['#1af'], (o) => expect(o[0]).toBe('#11aaff')),
  g('p.colour', ['#11aaff80'], (o) => expect(o[0]).toBe('#11aaff80')),
  bad('p.colour', ['sky'], /Expected a colour/),
  g('p.complex', ['-2i'], (o) => expect(o[0]).toEqual(CXV(0, -2))),
  g('p.domain', ['2 to 5'], (o) => expect(o[0]).toEqual(DOM(2, 5))),
  g('p.domain2', [D2V(0, 1, 2, 3)], (o) => expect(o[0]).toEqual(D2V(0, 1, 2, 3))),
  g('p.matrix', [M(1, 2, 3, 4)], (o) => expect(o[0]).toEqual(M(1, 2, 3, 4))),
  bad('p.matrix', ['words'], /Expected a matrix/),
  g('p.time', ['2026-12-27 14:30'], (o) => expect(when(o[0])).toBe('2026-12-27T14:30:00')),
  g('p.time', ['06:15:30'], (o) => expect((o[0] as { ms: number }).ms).toBe((6 * 3600 + 15 * 60 + 30) * 1000)),
  g('p.path', ['0;2'], (o) => expect(o[0]).toBe('{0;2}')),
  g('p.transform', [{ t: 'xform', m: [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } as unknown as Value], (o) => expect((o[0] as unknown as { m: number[] }).m[3]).toBe(5)),
  bad('p.transform', [5], /Expected a transform/),
  g('p.shader', ['#ff0000'], (o) => expect(o[0]).toEqual({ t: 'material', m: { colour: '#ff0000', metal: 0, rough: 0.6 } })),
  g('p.culture', ['de_de'], (o) => expect(o).toEqual(['de-DE', 'German (Germany)'])),
  bad('p.culture', ['not a place'], /is not the name of a language and country/),
  // Set from the selection: the ids of the objects picked.
  { id: 'p.guid', node: { refs: ['o1', 'o2'] }, check: (o) => expect(o[0]).toEqual(['o1', 'o2']) },
  g('p.guid', ['abc'], (o) => expect(o[0]).toBe('abc')),
  { id: 'p.filepath', node: { file: { name: 'plan.csv', data: '' } }, check: (o) => expect(o[0]).toEqual(['plan.csv']) },
  g('p.unit', ['ft'], (o) => expect(o).toEqual(['ft', 0.3048])),
  // With nothing named, the model's own unit.
  g('p.unit', [undefined], (o) => expect(o).toEqual(['cm', 0.01]), { ctx: { model: () => ({ units: 'cm' }) as never } }),
  bad('p.unit', ['cubits'], /is not a unit of length this knows/),
  g('p.anchor', [], (o) => expect(o).toEqual([12.97, 77.59, 15]), { ctx: { model: () => ({ place: { latitude: 12.97, longitude: 77.59, north: 15 } }) as never } }),
  bad('p.anchor', [], /has not been given a place on the Earth/, { ctx: { model: () => ({}) as never } }),
];
