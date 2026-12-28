/** What ships as the default aliases and keys must name commands that exist. */
import { describe, expect, it } from 'vitest';
import { COMMAND_BY_NAME } from '../../src/studio/commands';
import { DEFAULT_ALIASES, DEFAULT_SHORTCUTS, pairsText, parsePairs } from '../../src/studio/settings';

describe('settings', () => {
  it('ships aliases and keys that all lead to commands', () => {
    // Two keys flip a setting straight away instead of running a command.
    const direct = new Set(["'Ortho", "'GridSnap"]);
    const lost = [...Object.entries(DEFAULT_ALIASES), ...Object.entries(DEFAULT_SHORTCUTS)].filter(
      ([, line]) => !direct.has(line) && !COMMAND_BY_NAME.has((line.split(/\s+/)[0] as string).toLowerCase()),
    );
    expect(lost).toEqual([]);
  });

  it('reads and writes "name = command" lists', () => {
    const pairs = parsePairs('ZE = ZoomExtents\n\nbad line\n m = Move \n');
    expect(pairs).toEqual({ ze: 'ZoomExtents', m: 'Move' });
    expect(pairsText(pairs)).toBe('m = Move\nze = ZoomExtents');
  });
});
