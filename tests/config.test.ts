import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyConfigPatch, arcadeValuesOf, lockScoringFields, normalizeConfig, parseConfig, serializeConfig } from '../src/config';

const EASY_VALUES = { asteroidSpeed: 35, spawnInterval: 5, maxAsteroids: 3, asteroidSize: 1.25 };
const HARD_VALUES = { asteroidSpeed: 85, spawnInterval: 1.5, maxAsteroids: 8, asteroidSize: 0.8 };

describe('config: difficulty on load (Call 3)', () => {
  it('defaults to Medium, Progressive off', () => {
    expect(DEFAULT_CONFIG.difficulty).toBe('medium');
    expect(DEFAULT_CONFIG.progressive).toBe(false);
    const c = normalizeConfig({});
    expect(c.difficulty).toBe('medium');
    expect(c.progressive).toBe(false);
  });

  it('derives the difficulty for a config saved before difficulties existed', () => {
    expect(normalizeConfig(EASY_VALUES).difficulty).toBe('easy');
    expect(normalizeConfig({ ...EASY_VALUES, asteroidSpeed: 40 }).difficulty).toBe('custom');
  });

  it('keeps a stored preset difficulty only when the values match it', () => {
    expect(normalizeConfig({ difficulty: 'hard', ...HARD_VALUES }).difficulty).toBe('hard');
    expect(normalizeConfig({ difficulty: 'easy', asteroidSpeed: 60 }).difficulty).toBe('custom');
    expect(normalizeConfig({ difficulty: 'hard' }).difficulty).toBe('custom'); // Medium values, Hard label
  });

  it('keeps Custom even when the values equal a preset', () => {
    expect(normalizeConfig({ difficulty: 'custom' }).difficulty).toBe('custom');
  });

  it('treats an unknown difficulty like a missing one', () => {
    expect(normalizeConfig({ difficulty: 'bogus' }).difficulty).toBe('medium');
    expect(normalizeConfig({ difficulty: 42, ...EASY_VALUES }).difficulty).toBe('easy');
  });

  it('reads a difficulty stored under the old key "level"', () => {
    expect(normalizeConfig({ level: 'hard', ...HARD_VALUES }).difficulty).toBe('hard');
  });

  it('prefers "difficulty" over the old "level" key', () => {
    expect(normalizeConfig({ difficulty: 'easy', level: 'hard', ...EASY_VALUES }).difficulty).toBe('easy');
  });

  it('writes no "level" key', () => {
    expect('level' in normalizeConfig({ level: 'hard', ...HARD_VALUES })).toBe(false);
  });

  it('reads progressive only as a boolean', () => {
    expect(normalizeConfig({ progressive: true }).progressive).toBe(true);
    expect(normalizeConfig({ progressive: 'yes' }).progressive).toBe(false);
  });
});

describe('config: applyConfigPatch', () => {
  it('choosing a preset overwrites the four arcade values', () => {
    const c = applyConfigPatch(DEFAULT_CONFIG, { difficulty: 'hard' });
    expect(c.difficulty).toBe('hard');
    expect(arcadeValuesOf(c)).toEqual(HARD_VALUES);
  });

  it('the preset wins over arcade values in the same patch', () => {
    const c = applyConfigPatch(DEFAULT_CONFIG, { difficulty: 'easy', asteroidSpeed: 200 });
    expect(arcadeValuesOf(c)).toEqual(EASY_VALUES);
  });

  it('changing an arcade value on a preset switches to Custom', () => {
    const hard = applyConfigPatch(DEFAULT_CONFIG, { difficulty: 'hard' });
    const c = applyConfigPatch(hard, { asteroidSpeed: 90 });
    expect(c.difficulty).toBe('custom');
    expect(c.asteroidSpeed).toBe(90);
    expect(c.spawnInterval).toBe(1.5);
  });

  it('choosing Custom keeps the current values', () => {
    const c = applyConfigPatch(DEFAULT_CONFIG, { difficulty: 'custom' });
    expect(c.difficulty).toBe('custom');
    expect(arcadeValuesOf(c)).toEqual(arcadeValuesOf(DEFAULT_CONFIG));
  });

  it('changing a non-arcade setting keeps the difficulty', () => {
    expect(applyConfigPatch(DEFAULT_CONFIG, { wpm: 30 }).difficulty).toBe('medium');
    expect(applyConfigPatch(DEFAULT_CONFIG, { progressive: true }).difficulty).toBe('medium');
  });

  it('clamps like normalizeConfig', () => {
    expect(applyConfigPatch(DEFAULT_CONFIG, { wpm: 9999 }).wpm).toBe(60);
  });
});

describe('config: lockScoringFields', () => {
  it('takes every scoring field from the start of the game and everything else from live settings', () => {
    const started = applyConfigPatch(DEFAULT_CONFIG, { wpm: 15, pool: ['K', 'M'], difficulty: 'easy' });
    const live = applyConfigPatch(DEFAULT_CONFIG, {
      wpm: 40, sendWpm: 30, pool: ['A'], mode: 'send', difficulty: 'hard', progressive: true, volume: 0.1,
    });
    const c = lockScoringFields(live, started);
    expect(c.wpm).toBe(15);
    expect(c.sendWpm).toBe(started.sendWpm);
    expect(c.pool).toEqual(['K', 'M']);
    expect(c.mode).toBe('receive');
    expect(c.difficulty).toBe('easy');
    expect(c.progressive).toBe(false);
    expect(arcadeValuesOf(c)).toEqual(EASY_VALUES);
    expect(c.volume).toBe(0.1);
  });
});

describe('config: kochLength', () => {
  it('defaults to 2 and is clamped to 2..40 and rounded', () => {
    expect(DEFAULT_CONFIG.kochLength).toBe(2);
    expect(normalizeConfig({}).kochLength).toBe(2);
    expect(normalizeConfig({ kochLength: 1 }).kochLength).toBe(2);
    expect(normalizeConfig({ kochLength: 99 }).kochLength).toBe(40);
    expect(normalizeConfig({ kochLength: 5.6 }).kochLength).toBe(6);
    expect(normalizeConfig({ kochLength: 'x' }).kochLength).toBe(2);
  });
});

describe('config: kochLength persistence', () => {
  it('keeps a stored kochLength across serialize and parse', () => {
    const saved = normalizeConfig({ kochLength: 7 });
    expect(parseConfig(serializeConfig(saved)).kochLength).toBe(7);
  });
});
