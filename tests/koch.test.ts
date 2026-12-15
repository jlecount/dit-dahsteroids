import { describe, expect, it } from 'vitest';
import { KOCH_MAX_LENGTH, KOCH_MIN_LENGTH, KOCH_ORDER, isKochPool, kochLevelRule, kochPool } from '../src/training/koch';
import { AnswerTally } from '../src/game/level-rule';
import { isSupported } from '../src/cw/alphabet';

describe('Koch order', () => {
  it('has the 40 LCWO characters, unique and supported', () => {
    expect(KOCH_ORDER.join(' ')).toBe('K M R S U A P T L O W I . N J E F 0 Y , V G 5 / Q 9 Z H 3 8 B ? 4 2 7 C 1 D 6 X');
    expect(new Set(KOCH_ORDER).size).toBe(40);
    expect(KOCH_ORDER.every(isSupported)).toBe(true);
  });

  it('bounds the length between 2 and 40', () => {
    expect(KOCH_MIN_LENGTH).toBe(2);
    expect(KOCH_MAX_LENGTH).toBe(40);
  });
});

describe('kochPool', () => {
  it('takes the first n characters', () => {
    expect(kochPool(4)).toEqual(['K', 'M', 'R', 'S']);
  });

  it('accepts the lengths at both ends of the range', () => {
    expect(kochPool(KOCH_MIN_LENGTH)).toHaveLength(2);
    expect(kochPool(KOCH_MAX_LENGTH)).toHaveLength(40);
  });

  it('throws for a length outside KOCH_MIN_LENGTH..KOCH_MAX_LENGTH or not an integer', () => {
    for (const length of [0, 1, 41, -3, 2.5, NaN, Infinity]) {
      expect(() => kochPool(length)).toThrow(/length/);
    }
  });
});

describe('isKochPool', () => {
  it('ignores order and requires the exact length', () => {
    expect(isKochPool(['M', 'K', 'R'], 3)).toBe(true);
    expect(isKochPool(['K', 'M', 'R'], 2)).toBe(false);
    expect(isKochPool(['K', 'M'], 3)).toBe(false);
  });
});

const all10 = Array<boolean>(10).fill(true);

/** Builds an AnswerTally by recording each character's results in order. */
function tally(spec: Record<string, boolean[]>): AnswerTally {
  const t = new AnswerTally();
  for (const [char, results] of Object.entries(spec)) {
    for (const ok of results) t.record(char, ok);
  }
  return t;
}

describe('kochLevelRule', () => {
  const rule = kochLevelRule();

  it('waits for 3 minutes of play', () => {
    expect(rule.nextPool(['K', 'M'], tally({ K: all10, M: all10 }), 179.9)).toBeNull();
    expect(rule.nextPool(['K', 'M'], tally({ K: all10, M: all10 }), 180)).toEqual(['K', 'M', 'R']);
  });

  it('needs 10 answers for every character', () => {
    expect(rule.nextPool(['K', 'M'], tally({ K: all10, M: all10.slice(1) }), 300)).toBeNull();
  });

  it('needs 9 of the last 10 correct', () => {
    const nine = [false, ...Array<boolean>(9).fill(true)];
    const eight = [false, false, ...Array<boolean>(8).fill(true)];
    expect(rule.nextPool(['K', 'M'], tally({ K: nine, M: all10 }), 300)).toEqual(['K', 'M', 'R']);
    expect(rule.nextPool(['K', 'M'], tally({ K: eight, M: all10 }), 300)).toBeNull();
    expect(rule.nextPool(['K', 'M'], tally({ K: [...Array<boolean>(5).fill(false), ...all10], M: all10 }), 300)).toEqual(['K', 'M', 'R']);
  });

  it('adds the first Koch character missing from the pool, whatever its order', () => {
    expect(rule.nextPool(['M', 'K'], tally({ K: all10, M: all10 }), 300)).toEqual(['M', 'K', 'R']);
  });

  it('never fires once all 40 characters are in the pool', () => {
    const full = [...KOCH_ORDER];
    expect(rule.nextPool(full, tally(Object.fromEntries(full.map((c) => [c, all10]))), 999)).toBeNull();
  });
});
