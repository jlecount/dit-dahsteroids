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

describe('kochLevelRule progress', () => {
  const rule = kochLevelRule();

  it('reports time as the fill when every character is ready and time is behind', () => {
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: all10 }), 90);
    expect(p).toEqual({ fill: 0.5, close: null });
  });

  it('reports the ready share as the fill when a character is behind', () => {
    const p = rule.progress(['K', 'M'], tally({ K: all10 }), 300);
    expect(p?.fill).toBe(0.5);
  });

  it('counts a character with fewer than 10 answers by its share of the 10', () => {
    const five = Array<boolean>(5).fill(true);
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: five }), 300);
    expect(p?.fill).toBeCloseTo((1 + 0.5) / 2);
  });

  it('counts a character below 90% by its accuracy over the 90%', () => {
    const eightOfTen = [false, false, ...Array<boolean>(8).fill(true)];
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: eightOfTen }), 300);
    expect(p?.fill).toBeCloseTo((1 + 0.8 / 0.9) / 2);
  });

  it('counts a character by the smaller of its answer share and its accuracy share', () => {
    const halfOfFour = [true, false, true, false];
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: halfOfFour }), 300);
    expect(p?.fill).toBeCloseTo((1 + 0.4) / 2);
  });

  it('rises with each right answer for a character behind', () => {
    const fills = [1, 2, 3].map((n) => rule.progress(['K', 'M'], tally({ K: all10, M: Array<boolean>(n).fill(true) }), 300)!.fill);
    expect(fills[0]).toBeLessThan(fills[1]!);
    expect(fills[1]).toBeLessThan(fills[2]!);
  });

  it('reports a full fill and no close when time is up and every character is ready', () => {
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: all10 }), 180);
    expect(p).toEqual({ fill: 1, close: null });
  });

  it('shows no time close before 30 seconds remain', () => {
    expect(rule.progress(['K', 'M'], tally({ K: all10, M: all10 }), 149)?.close).toBeNull();
  });

  it('shows a time close at exactly 30 seconds remaining', () => {
    expect(rule.progress(['K', 'M'], tally({ K: all10, M: all10 }), 150)?.close).toEqual({ kind: 'time', secondsLeft: 30 });
  });

  it('rounds the time close up to whole seconds', () => {
    expect(rule.progress(['K', 'M'], tally({ K: all10, M: all10 }), 150.4)?.close).toEqual({ kind: 'time', secondsLeft: 30 });
  });

  it('shows a letter close for the one character behind once time is done', () => {
    const nine = Array<boolean>(9).fill(true);
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: nine }), 200);
    expect(p?.close).toEqual({ kind: 'letter', char: 'M', moreRight: 1 });
  });

  it('shows a letter close for the one character behind at 30 seconds remaining', () => {
    const nine = Array<boolean>(9).fill(true);
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: nine }), 150);
    expect(p?.close).toEqual({ kind: 'letter', char: 'M', moreRight: 1 });
  });

  it('shows no close when two characters are behind', () => {
    const nine = Array<boolean>(9).fill(true);
    expect(rule.progress(['K', 'M'], tally({ K: nine, M: nine }), 300)?.close).toBeNull();
  });

  it('counts the answers still needed for the character behind', () => {
    const four = Array<boolean>(4).fill(true);
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: four }), 300);
    expect(p?.close).toEqual({ kind: 'letter', char: 'M', moreRight: 6 });
  });

  it('counts only the answers inside the accuracy window for moreRight', () => {
    const old = [true, false, false, ...Array<boolean>(7).fill(true)];
    const p = rule.progress(['K', 'M'], tally({ K: all10, M: old }), 300);
    expect(p?.close).toEqual({ kind: 'letter', char: 'M', moreRight: 2 });
  });

  it('returns null once every Koch character is in the pool', () => {
    const full = [...KOCH_ORDER];
    expect(rule.progress(full, tally(Object.fromEntries(full.map((c) => [c, all10]))), 999)).toBeNull();
  });

  it('fills the time part fully when minSeconds is 0', () => {
    const instant = kochLevelRule({ minSeconds: 0, minAnswers: 2, minAccuracy: 0 });
    const p = instant.progress(['K', 'M'], tally({ K: [true, true], M: [true] }), 0);
    expect(p).toEqual({ fill: 0.75, close: { kind: 'letter', char: 'M', moreRight: 1 } });
  });
});
