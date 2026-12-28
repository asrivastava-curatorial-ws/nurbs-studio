import { beforeAll, describe, expect, it } from 'vitest';
import { COMMANDS } from '../../src/studio/commands';
import { CASES } from './cases';
import { NEEDS_A_WINDOW } from './cases/kit';
import { desk, loadOcct, loadRhino } from './helpers';

beforeAll(async () => {
  await loadOcct();
  await loadRhino();
}, 60_000);

const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;

describe('every command, run from typed lines without a window', () => {
  // Two cases may type the same lines after different set-ups: each still gets a title of its own.
  const titles = new Map<string, number>();
  for (const k of CASES) {
    if (only && !only.test(k.name)) continue;
    const plain = `${k.name}: ${k.run.join(' | ')}${k.later ? ' …' : ''}`;
    const nth = (titles.get(plain) ?? 0) + 1;
    titles.set(plain, nth);
    it(nth > 1 ? `${plain} (${nth})` : plain, async () => {
      const d = desk();
      if (k.setup.length) await d.type(...k.setup);
      await k.before?.(d);
      if (k.fails) {
        await expect(d.type(...k.run)).rejects.toThrow(k.fails);
        return;
      }
      await d.type(...k.run, ...(k.later?.(d) ?? []));
      await k.check?.(d);
      expect(d.session.active).toBeNull();
    }, 60_000);
  }

  it.skipIf(Boolean(only))('leaves no command without a case', () => {
    const covered = new Set(CASES.flatMap((k) => [k.name, ...k.also]).map((n) => n.toLowerCase()));
    const missing = COMMANDS.map((c) => c.name).filter((n) => !covered.has(n.toLowerCase()) && !(n in NEEDS_A_WINDOW));
    expect(missing.join(' ')).toBe('');
    // A case for a command that does not exist is a mistake too.
    const names = new Set(COMMANDS.map((c) => c.name.toLowerCase()));
    expect(CASES.map((k) => k.name).filter((n) => !names.has(n.toLowerCase()))).toEqual([]);
  });
});
