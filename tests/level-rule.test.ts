import { describe, expect, it } from 'vitest';
import { AnswerTally } from '../src/game/level-rule';

describe('AnswerTally', () => {
  it('counts answers and accuracy over the most recent window', () => {
    const t = new AnswerTally();
    for (const ok of [false, false, true, true, true]) t.record('K', ok);
    expect(t.answers('K')).toBe(5);
    expect(t.recentAccuracy('K', 3)).toBe(1);
    expect(t.recentAccuracy('K', 10)).toBe(0.6);
    expect(t.recentAccuracy('M', 10)).toBe(0);
  });

  it('rejects a window that is not a positive integer', () => {
    const t = new AnswerTally();
    t.record('K', true);
    for (const window of [0, -1, 2.5, NaN, Infinity]) {
      expect(() => t.recentAccuracy('K', window)).toThrow(/window/);
    }
  });
});
