/** Pause and MultiPause in a typed line: questions left to the person, with the words after them waiting. */
import { beforeAll, describe, expect, it } from 'vitest';
import { desk, loadOcct } from './helpers';

beforeAll(async () => {
  await loadOcct();
}, 120_000);

const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle(d: ReturnType<typeof desk>, times = 6): Promise<void> {
  for (let i = 0; i < times; i++) await tick();
  void d;
}

describe('words that leave a question to the person', () => {
  it('Pause leaves one question open and the rest of the line goes on once it is answered', async () => {
    const d = desk();
    const done = d.session.runLine('Line Pause 10,0,0');
    await settle(d);
    // The start of the line is asked of the person; the end still waits in the line.
    expect(d.session.ask?.kind).toBe('point');
    expect(d.session.queue).toEqual(['10,0,0']);
    d.session.givePoint([2, 3, 0]);
    await done;
    expect(d.objects('curve')).toHaveLength(1);
    expect(d.last().curve?.points.map((p) => p.join())).toEqual(['2,3,0', '10,0,0']);
  });

  it('MultiPause leaves a question open for as often as it is asked, and the line goes on after Enter', async () => {
    const d = desk();
    // A leader asks for points until Enter, then for its words: the points are the person's, the words wait in the line.
    const done = d.session.runLine('Leader 0,0,0 MultiPause "Look here"');
    await settle(d);
    expect(d.session.ask?.kind).toBe('point');
    expect(d.session.queue).toEqual(['Look here']);
    for (const p of [
      [5, 5, 0],
      [10, 5, 0],
    ] as const) {
      d.session.givePoint([...p]);
      await settle(d);
      // The question is asked again, and is still the person's to answer.
      expect(d.session.ask?.kind).toBe('point');
      expect(d.session.queue).toEqual(['Look here']);
    }
    // Enter ends the points; the words that waited answer the next question.
    d.session.submit('');
    await done;
    const note = d.last().note;
    expect(note?.type).toBe('leader');
    expect(note?.type === 'leader' && note.points.map((p) => p.join())).toEqual(['0,0,0', '5,5,0', '10,5,0']);
    expect(note?.type === 'leader' && note.text).toBe('Look here');
  });

  it('a pause is over when its command is', async () => {
    const d = desk();
    const done = d.session.runLine('Line Pause 10,0,0');
    await settle(d);
    d.session.cancel();
    await done;
    await d.type('Line 0,0,0 1,0,0');
    expect(d.objects('curve')).toHaveLength(1);
  });
});
