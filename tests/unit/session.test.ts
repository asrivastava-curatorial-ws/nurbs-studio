import { beforeAll, describe, expect, it } from 'vitest';
import { curveLength, type NurbsCurve } from '../../src/lib/nurbs/core';
import { starter, tokens, validDoc } from '../../src/studio/session';
import { desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

describe('a session without a window', () => {
  it('cuts typed lines into words', () => {
    expect(tokens('Line 0,0,0  10,0,0')).toEqual(['Line', '0,0,0', '10,0,0']);
    expect(tokens('Text "two words" 5')).toEqual(['Text', 'two words', '5']);
  });
  it('runs a command from one typed line', async () => {
    const d = desk();
    await d.type('Line 0,0,0 10,0,0');
    expect(d.objects('curve')).toHaveLength(1);
    expect(curveLength(d.last().curve as NurbsCurve)).toBeCloseTo(10, 9);
    expect(d.session.log.some((l) => l === 'Command: Line')).toBe(true);
    // Relative and polar points count from the last point.
    await d.type('Line 5,5,0 @3,4,0', 'Line 0,0,0 @10<90');
    expect(curveLength(d.objects('curve')[1]?.curve as NurbsCurve)).toBeCloseTo(5, 9);
    expect(d.last().curve?.points[1]?.map((v) => Math.round(v))).toEqual([0, 10, 0]);
  });
  it('finds commands by their first letters and by aliases', async () => {
    const d = desk();
    await d.type('circ 0,0,0 5,0,0', 'PLine 0,0,0 1,0,0 1,1,0 Enter');
    expect(d.objects('curve')).toHaveLength(2);
    d.session.aliases = { c: 'Circle', home: 'Line 0,0,0' };
    await d.type('c 0,0,0 2,0,0', 'home 5,0,0');
    expect(d.objects('curve')).toHaveLength(4);
    await d.session.runLine('NoSuchCommand');
    expect(d.session.log[d.session.log.length - 1]).toBe('Unknown command: NoSuchCommand');
  });
  it('makes solids, cuts them, and undoes', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 5');
    expect(d.last().brep?.volume).toBeCloseTo(500, 6);
    await d.type('Line -2,5,0 12,5,0', 'SelNone', 'BooleanSplit all Enter last Enter');
    expect(d.objects('brep')).toHaveLength(2);
    d.session.undo();
    expect(d.objects('brep')).toHaveLength(1);
    d.session.redo();
    expect(d.objects('brep')).toHaveLength(2);
    expect(d.session.canUndo()).toBe(true);
  });
  it('stops a command that waits, and reports one that fails', async () => {
    const d = desk();
    await expect(d.type('Line 0,0,0')).rejects.toThrow(/still waits for: End of line/);
    expect(d.session.active).toBeNull();
    await expect(d.type('Loft all Enter')).rejects.toThrow(/Nothing to pick|still waits/);
    await d.type('Points 1,2,3 Enter');
    await expect(d.type('Loft all Enter')).rejects.toThrow();
  });
  it('picks by name, by last and by what was selected beforehand', async () => {
    const d = desk();
    await d.type('Circle 0,0,0 2,0,0', 'Circle 0,0,5 2,0,5');
    d.session.select(d.objects('curve').map((o) => o.id));
    await d.type('Loft Normal');
    expect(d.objects('surface')).toHaveLength(1);
    await d.type('Delete last Enter');
    expect(d.objects('surface')).toHaveLength(0);
  });
  it('picks grouped objects together and leaves locked ones alone', async () => {
    const d = desk();
    await d.type('Line 0,0,0 1,0,0', 'Line 0,1,0 1,1,0', 'Line 0,2,0 1,2,0');
    const [a, b, c] = d.objects('curve');
    d.session.setDoc((doc) => ({ ...doc, objects: doc.objects.map((o) => (o.id === a?.id || o.id === b?.id ? { ...o, group: 'g1' } : o.id === c?.id ? { ...o, locked: true } : o)) }));
    d.session.giveObject(a?.id ?? null);
    expect(d.session.selected.size).toBe(2);
    d.session.giveObject(c?.id ?? null);
    expect(d.session.selected.size).toBe(0);
    d.session.giveObject(b?.id ?? null, {}, { shift: true });
    d.session.giveObject(b?.id ?? null, {}, { ctrl: true });
    expect(d.session.selected.size).toBe(0);
  });
  it('runs macros line by line and stops at the first failure', async () => {
    const d = desk();
    const ok = await d.session.macro('; a remark\nLine 0,0,0 4,0,0\n\n// another\nCircle 0,0,0 1,0,0');
    expect(ok).toBe(true);
    expect(d.objects('curve')).toHaveLength(2);
    // A name that is no command, or a command that fails, stops the macro there.
    expect(await d.session.macro('NoSuch\nLine 0,0,0 1,0,0')).toBe(false);
    expect(await d.session.macro('Arc 0,0,0 1,0,0 2,0,0\nLine 0,0,0 1,0,0')).toBe(false);
    expect(d.session.lastError).toMatch(/lie in a line/);
    expect(d.objects('curve')).toHaveLength(2);
  });
  it('reads older models and fills in what they lack', () => {
    const old = validDoc({ version: 1, title: 'From Benchtop', objects: [], layers: [], layer: 'Default' });
    expect(old?.version).toBe(2);
    expect(old?.layers.length).toBeGreaterThan(0);
    expect(old?.named.views).toEqual({});
    expect(validDoc({ version: 9, objects: [] })).toBeNull();
    expect(validDoc(starter())?.units).toBe('mm');
  });
});
