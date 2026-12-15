import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyConfigPatch, arcadeValuesOf, lockScoringFields, normalizeConfig } from '../src/config';

const EASY_VALUES = { asteroidSpeed: 35, spawnInterval: 5, maxAsteroids: 3, asteroidSize: 1.25 };
const HARD_VALUES = { asteroidSpeed: 85, spawnInterval: 1.5, maxAsteroids: 8, asteroidSize: 0.8 };

describe('config: level on load (Call 3)', () => {
  it('defaults to Medium, Progressive off', () => {
    expect(DEFAULT_CONFIG.level).toBe('medium');
    expect(DEFAULT_CONFIG.progressive).toBe(false);
    const c = normalizeConfig({});
    expect(c.level).toBe('medium');
    expect(c.progressive).toBe(false);
  });

  it('derives the level for a config saved before levels existed', () => {
    expect(normalizeConfig(EASY_VALUES).level).toBe('easy');
    expect(normalizeConfig({ ...EASY_VALUES, asteroidSpeed: 40 }).level).toBe('custom');
  });

  it('keeps a stored preset level only when the values match it', () => {
    expect(normalizeConfig({ level: 'hard', ...HARD_VALUES }).level).toBe('hard');
    expect(normalizeConfig({ level: 'easy', asteroidSpeed: 60 }).level).toBe('custom');
    expect(normalizeConfig({ level: 'hard' }).level).toBe('custom'); // Medium values, Hard label
  });

  it('keeps Custom even when the values equal a preset', () => {
    expect(normalizeConfig({ level: 'custom' }).level).toBe('custom');
  });

  it('treats an unknown level like a missing one', () => {
    expect(normalizeConfig({ level: 'bogus' }).level).toBe('medium');
    expect(normalizeConfig({ level: 42, ...EASY_VALUES }).level).toBe('easy');
  });

  it('reads progressive only as a boolean', () => {
    expect(normalizeConfig({ progressive: true }).progressive).toBe(true);
    expect(normalizeConfig({ progressive: 'yes' }).progressive).toBe(false);
  });
});

describe('config: applyConfigPatch', () => {
  it('choosing a preset overwrites the four arcade values', () => {
    const c = applyConfigPatch(DEFAULT_CONFIG, { level: 'hard' });
    expect(c.level).toBe('hard');
    expect(arcadeValuesOf(c)).toEqual(HARD_VALUES);
  });

  it('the preset wins over arcade values in the same patch', () => {
    const c = applyConfigPatch(DEFAULT_CONFIG, { level: 'easy', asteroidSpeed: 200 });
    expect(arcadeValuesOf(c)).toEqual(EASY_VALUES);
  });

  it('changing an arcade value on a preset switches to Custom', () => {
    const hard = applyConfigPatch(DEFAULT_CONFIG, { level: 'hard' });
    const c = applyConfigPatch(hard, { asteroidSpeed: 90 });
    expect(c.level).toBe('custom');
    expect(c.asteroidSpeed).toBe(90);
    expect(c.spawnInterval).toBe(1.5);
  });

  it('choosing Custom keeps the current values', () => {
    const c = applyConfigPatch(DEFAULT_CONFIG, { level: 'custom' });
    expect(c.level).toBe('custom');
    expect(arcadeValuesOf(c)).toEqual(arcadeValuesOf(DEFAULT_CONFIG));
  });

  it('changing a non-arcade setting keeps the level', () => {
    expect(applyConfigPatch(DEFAULT_CONFIG, { wpm: 30 }).level).toBe('medium');
    expect(applyConfigPatch(DEFAULT_CONFIG, { progressive: true }).level).toBe('medium');
  });

  it('clamps like normalizeConfig', () => {
    expect(applyConfigPatch(DEFAULT_CONFIG, { wpm: 9999 }).wpm).toBe(60);
  });
});

describe('config: lockScoringFields', () => {
  it('takes every scoring field from the start of the game and everything else from live settings', () => {
    const started = applyConfigPatch(DEFAULT_CONFIG, { wpm: 15, pool: ['K', 'M'], level: 'easy' });
    const live = applyConfigPatch(DEFAULT_CONFIG, {
      wpm: 40, sendWpm: 30, pool: ['A'], mode: 'send', level: 'hard', progressive: true, volume: 0.1,
    });
    const c = lockScoringFields(live, started);
    expect(c.wpm).toBe(15);
    expect(c.sendWpm).toBe(started.sendWpm);
    expect(c.pool).toEqual(['K', 'M']);
    expect(c.mode).toBe('receive');
    expect(c.level).toBe('easy');
    expect(c.progressive).toBe(false);
    expect(arcadeValuesOf(c)).toEqual(EASY_VALUES);
    expect(c.volume).toBe(0.1);
  });
});
