import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCORING_VERSION,
  arcadeMultiplier,
  awardPoints,
  getScoringVersion,
  scoreGameRecord,
  streakMultiplier,
  type ArcadeValues,
  type ScorableEvent,
  type ScorableLevel,
  type ScorableRecord,
} from '../shared/scoring/scoring.js';
import { sampleGameRecord } from './fixtures/gameRecord';

const v = getScoringVersion(CURRENT_SCORING_VERSION);
const EASY: ArcadeValues = { asteroidSpeed: 35, spawnInterval: 5, maxAsteroids: 3, asteroidSize: 1.25 };
const MEDIUM: ArcadeValues = { asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 };
const HARD: ArcadeValues = { asteroidSpeed: 85, spawnInterval: 1.5, maxAsteroids: 8, asteroidSize: 0.8 };

/** Points for one asteroid (base 100). */
const kill = (arcade: ArcadeValues, streak: number, charCount = 2, wpm = 15) =>
  awardPoints(v, { base: 100, charCount, wpm, arcade, streak });

describe('scoring v1: multipliers', () => {
  it('streak multiplier starts at x1.0, grows 0.1 per kill and caps at x5', () => {
    const streaks = [0, 1, 2, 11, 41, 42, 99];
    const want = [1, 1, 1.1, 2, 5, 5, 5];
    streaks.forEach((s, i) => expect(streakMultiplier(v, s)).toBeCloseTo(want[i]!, 10));
  });

  it('character-set multiplier matches the spec table', () => {
    const want: [number, number][] = [[2, 1], [5, 1.58], [10, 2.24], [26, 3.61], [50, 5], [54, 5.2]];
    for (const [count, m] of want) expect(v.multipliers.charSet(count)).toBeCloseTo(m, 2);
  });

  it('CW-speed multiplier matches the spec table', () => {
    const want: [number, number][] = [[5, 0.58], [15, 1], [25, 1.29], [40, 1.63], [60, 2]];
    for (const [wpm, m] of want) expect(v.multipliers.cwSpeed(wpm)).toBeCloseTo(m, 2);
  });
});

describe('scoring v1: awardPoints', () => {
  it('matches the spec reference points (2 characters, 15 WPM, streak 1 / 10 / 25)', () => {
    expect([1, 10, 25].map((s) => kill(MEDIUM, s))).toEqual([100, 190, 340]);
    expect([1, 10, 25].map((s) => kill(EASY, s))).toEqual([55, 105, 188]);
    expect([1, 10, 25].map((s) => kill(HARD, s))).toEqual([186, 353, 632]);
  });

  it('covers the spec range: about 32 to about 9,670', () => {
    expect(kill(EASY, 1, 2, 5)).toBe(32);
    expect(kill(HARD, 41, 54, 60)).toBe(9659);
  });

  it('returns an integer', () => {
    expect(Number.isInteger(kill(EASY, 7, 13, 22))).toBe(true);
  });
});

describe('scoring versions', () => {
  it('current version is v1', () => {
    expect(CURRENT_SCORING_VERSION).toBe('v1');
    expect(v.id).toBe('v1');
  });

  it('throws on an unknown version id', () => {
    expect(() => getScoringVersion('v9')).toThrow(/Unknown scoring version/);
    expect(() => getScoringVersion('toString')).toThrow(/Unknown scoring version/);
  });
});

const am = (a: ArcadeValues) => arcadeMultiplier(v, a);
const atMinute = (start: ArcadeValues, minute: number) => v.progression(start, minute * 60);

describe('scoring v1: presets', () => {
  it('holds the spec preset values', () => {
    expect(v.presets.easy).toEqual(EASY);
    expect(v.presets.medium).toEqual(MEDIUM);
    expect(v.presets.hard).toEqual(HARD);
  });

  it('arcade multiplier per preset: Easy x0.55, Medium x1.00, Hard x1.86', () => {
    expect(am(v.presets.easy)).toBeCloseTo(0.55, 2);
    expect(am(v.presets.medium)).toBeCloseTo(1, 2);
    expect(am(v.presets.hard)).toBeCloseTo(1.86, 2);
  });
});

describe('scoring v1: progression', () => {
  it('minute 0 returns the start values', () => {
    for (const start of [EASY, MEDIUM, HARD]) expect(v.progression(start, 0)).toEqual(start);
  });

  it('minute 5 values (speed, interval, max, size)', () => {
    expect(atMinute(EASY, 5)).toEqual({ asteroidSpeed: 46.84, spawnInterval: 3.67, maxAsteroids: 5, asteroidSize: 1.07 });
    expect(atMinute(MEDIUM, 5)).toEqual({ asteroidSpeed: 73.6, spawnInterval: 2.2, maxAsteroids: 7, asteroidSize: 0.86 });
    expect(atMinute(HARD, 5)).toEqual({ asteroidSpeed: 113.75, spawnInterval: 1.1, maxAsteroids: 10, asteroidSize: 0.69 });
  });

  it('arcade multiplier by minute matches the spec table (Easy minute 10 is 1.29, see Call 6)', () => {
    expect([0, 5, 10, 20].map((n) => am(atMinute(MEDIUM, n)))).toEqual(
      [1, 1.47, 2.16, 3.62].map((x) => expect.closeTo(x, 2)),
    );
    expect([0, 5, 10, 20].map((n) => am(atMinute(EASY, n)))).toEqual(
      [0.55, 0.85, 1.29, 2.59].map((x) => expect.closeTo(x, 2)),
    );
    expect([0, 5, 10, 20].map((n) => am(atMinute(HARD, n)))).toEqual(
      [1.86, 2.65, 3.68, 3.69].map((x) => expect.closeTo(x, 2)),
    );
  });

  it('all difficulties converge on x3.69 by minute 40', () => {
    for (const start of [EASY, MEDIUM, HARD]) expect(am(atMinute(start, 40))).toBeCloseTo(3.69, 2);
  });

  it('limits hold for very long games', () => {
    for (const start of [EASY, MEDIUM, HARD]) {
      expect(v.progression(start, 1e6)).toEqual({ asteroidSpeed: 150, spawnInterval: 0.8, maxAsteroids: 12, asteroidSize: 0.6 });
    }
  });

  it('a limit never makes a Custom start easier (Call 7)', () => {
    const beyond: ArcadeValues = { asteroidSpeed: 200, spawnInterval: 0.5, maxAsteroids: 15, asteroidSize: 0.5 };
    expect(atMinute(beyond, 10)).toEqual(beyond);
  });

  it('changes exactly at the minute boundary', () => {
    expect(v.progression(MEDIUM, 59.999)).toEqual(v.progression(MEDIUM, 0));
    expect(v.progression(MEDIUM, 60)).toEqual(v.progression(MEDIUM, 61));
    expect(v.progression(MEDIUM, 60)).not.toEqual(v.progression(MEDIUM, 0));
  });

  it('throws on negative or non-finite time', () => {
    expect(() => v.progression(MEDIUM, -1)).toThrow(/activeSeconds/);
    expect(() => v.progression(MEDIUM, Number.NaN)).toThrow(/activeSeconds/);
    expect(() => v.progression(MEDIUM, Number.POSITIVE_INFINITY)).toThrow(/activeSeconds/);
  });
});

describe('scoreGameRecord', () => {
  const ARCADE_MEDIUM: ArcadeValues = { asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 };
  const level = (mode: string, wpm: number, sendWpm: number, pool: string[], events: ScorableEvent[]): ScorableLevel => ({
    settings: { mode, pool, wpm, sendWpm },
    events,
  });

  it('sums awardPoints over kill and bonus events', () => {
    const record: ScorableRecord = {
      levels: [
        level('receive', 15, 15, ['K', 'M'], [
          { type: 'kill', base: 100, streak: 1, arcade: ARCADE_MEDIUM },
          { type: 'bonus', base: 500, streak: 2, arcade: ARCADE_MEDIUM },
        ]),
      ],
    };
    const want =
      awardPoints(v, { base: 100, charCount: 2, wpm: 15, arcade: ARCADE_MEDIUM, streak: 1 }) +
      awardPoints(v, { base: 500, charCount: 2, wpm: 15, arcade: ARCADE_MEDIUM, streak: 2 });
    expect(scoreGameRecord(v, record)).toBe(want);
  });

  it('uses sendWpm in send mode and the level pool size', () => {
    const record: ScorableRecord = {
      levels: [level('send', 40, 10, ['K', 'M', 'R', 'S', 'U'], [{ type: 'kill', base: 100, streak: 3, arcade: ARCADE_MEDIUM }])],
    };
    expect(scoreGameRecord(v, record)).toBe(
      awardPoints(v, { base: 100, streak: 3, arcade: ARCADE_MEDIUM, charCount: 5, wpm: 10 }),
    );
  });

  it('scores streak_reset and unknown event types as 0', () => {
    const record: ScorableRecord = {
      levels: [level('receive', 15, 15, ['K'], [{ type: 'streak_reset' }, { type: 'something_new' }])],
    };
    expect(scoreGameRecord(v, record)).toBe(0);
  });

  it('scores a hinted kill as 0, as the engine does', () => {
    const record: ScorableRecord = {
      levels: [level('receive', 15, 15, ['K'], [{ type: 'kill', base: 100, streak: 1, hinted: true, arcade: ARCADE_MEDIUM }])],
    };
    expect(scoreGameRecord(v, record)).toBe(0);
  });

  it('matches the fixture finalScore', () => {
    expect(scoreGameRecord(v, sampleGameRecord())).toBe(sampleGameRecord().finalScore);
  });
});
