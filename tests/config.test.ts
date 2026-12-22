import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyConfigPatch, arcadeValuesOf, changedFields, changesGame, levelUpConfig, normalizeConfig, parseConfig, serializeConfig, type Config } from '../src/config';
import { CURRENT_SCORING_VERSION, getScoringVersion } from '../shared/scoring/scoring.js';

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
    expect(applyConfigPatch(DEFAULT_CONFIG, { wpm: 9999 }).wpm).toBe(40);
  });
});

describe('config: normalizeConfig clamps to the settings slider ranges', () => {
  // [key, slider min, slider max, a value inside the range]
  const RANGES: ReadonlyArray<readonly [keyof Config, number, number, number]> = [
    ['wpm', 5, 40, 20],
    ['sidetone', 300, 1000, 650],
    ['repeatGap', 0.3, 6, 2],
    ['sendWpm', 5, 40, 12],
    ['asteroidSpeed', 10, 200, 90],
    ['spawnInterval', 0.5, 10, 4.5],
    ['maxAsteroids', 1, 12, 7],
    ['asteroidSize', 0.6, 1.6, 1.1],
  ];

  it.each(RANGES)('%s: values outside the slider range clamp to its ends', (key, lo, hi) => {
    expect(normalizeConfig({ [key]: lo - 1000 })[key]).toBe(lo);
    expect(normalizeConfig({ [key]: hi + 1000 })[key]).toBe(hi);
  });

  it.each(RANGES)('%s: values inside the slider range are kept', (key, _lo, _hi, inside) => {
    expect(normalizeConfig({ [key]: inside })[key]).toBe(inside);
  });

  it('the defaults lie inside the slider ranges', () => {
    for (const [key, lo, hi] of RANGES) {
      expect(DEFAULT_CONFIG[key]).toBeGreaterThanOrEqual(lo);
      expect(DEFAULT_CONFIG[key]).toBeLessThanOrEqual(hi);
    }
  });

  it('the difficulty presets lie inside the arcade slider ranges', () => {
    const presets = getScoringVersion(CURRENT_SCORING_VERSION).presets;
    for (const preset of Object.values(presets)) {
      for (const [key, lo, hi] of RANGES.filter(([k]) => k in preset)) {
        expect(preset[key as keyof typeof preset]).toBeGreaterThanOrEqual(lo);
        expect(preset[key as keyof typeof preset]).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('each preset survives normalization unchanged', () => {
    const presets = getScoringVersion(CURRENT_SCORING_VERSION).presets;
    for (const preset of ['easy', 'medium', 'hard'] as const) {
      expect(arcadeValuesOf(normalizeConfig({ difficulty: preset, ...presets[preset] }))).toEqual(presets[preset]);
    }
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


describe('config: changesGame', () => {
  const base = normalizeConfig({ pool: ['K', 'M'], kochLength: 2 });
  it('is true for a change to a field that changes the running game', () => {
    expect(changesGame(base, { ...base, kochLength: 3, pool: ['K', 'M', 'R'] })).toBe(true);
    expect(changesGame(base, { ...base, wpm: base.wpm + 1 })).toBe(true);
    expect(changesGame(base, { ...base, mode: base.mode === 'send' ? 'receive' : 'send' })).toBe(true);
    expect(changesGame(base, { ...base, progressive: !base.progressive })).toBe(true);
    expect(changesGame(base, { ...base, asteroidSpeed: base.asteroidSpeed + 1 })).toBe(true);
    expect(changesGame(base, { ...base, playback: base.playback === 'once' ? 'continuous' : 'once' })).toBe(true);
  });
  it('is false for sound and paddle hardware changes', () => {
    expect(changesGame(base, { ...base, volume: 0.1, sidetone: 700, sfx: !base.sfx, paddleReverse: !base.paddleReverse })).toBe(false);
  });
  it('compares the character set by its members, not its array identity', () => {
    expect(changesGame(base, { ...base, pool: [...base.pool] })).toBe(false);
  });
});

describe('config: levelUpConfig', () => {
  it('a level change advances the Koch course', () => {
    const c = levelUpConfig(normalizeConfig({ pool: ['K', 'M'], kochLength: 2, wpm: 30 }), ['K', 'M', 'R']);
    expect(c.pool).toEqual(['K', 'M', 'R']);
    expect(c.kochLength).toBe(3);
    expect(c.wpm).toBe(30);
  });

  it('accepts a pool that is the Koch prefix of the new length, in any order', () => {
    expect(() => levelUpConfig(DEFAULT_CONFIG, ['R', 'M', 'K'])).not.toThrow();
  });

  it('throws for a pool that is not a Koch prefix', () => {
    expect(() => levelUpConfig(DEFAULT_CONFIG, ['K', 'M', 'S'])).toThrow();
    expect(() => levelUpConfig(DEFAULT_CONFIG, ['K', 'M', 'Z'])).toThrow();
  });
});

describe('config: hints', () => {
  it('defaults to off and keeps only booleans', () => {
    expect(DEFAULT_CONFIG.hints).toBe(false);
    expect(normalizeConfig({}).hints).toBe(false);
    expect(normalizeConfig({ hints: true }).hints).toBe(true);
    expect(normalizeConfig({ hints: 'yes' }).hints).toBe(false);
  });

  it('is not a game field', () => {
    const c = normalizeConfig({});
    expect(changesGame(c, { ...c, hints: true })).toBe(false);
  });
});

describe('config: customPool', () => {
  it('defaults to no custom characters', () => {
    expect(normalizeConfig({}).customPool).toEqual([]);
  });

  it('keeps saved custom characters, uppercased, without repeats or unsupported characters', () => {
    expect(normalizeConfig({ customPool: ['q', '?', 'Q', '#', 7] }).customPool).toEqual(['Q', '?']);
  });

  it('survives a save and load', () => {
    const c = normalizeConfig({ customPool: ['A', 'B'] });
    expect(parseConfig(serializeConfig(c)).customPool).toEqual(['A', 'B']);
  });
});

describe('config: changedFields', () => {
  it('reports no fields when nothing differs', () => {
    expect(changedFields(DEFAULT_CONFIG, { ...DEFAULT_CONFIG })).toEqual({});
  });

  it('reports one changed field as one key with the new value', () => {
    expect(changedFields(DEFAULT_CONFIG, { ...DEFAULT_CONFIG, wpm: 31 })).toEqual({ wpm: 31 });
  });

  it('compares arrays by value, so an unchanged pool is not reported', () => {
    const same = { ...DEFAULT_CONFIG, pool: [...DEFAULT_CONFIG.pool] };
    expect(changedFields(DEFAULT_CONFIG, same)).toEqual({});
    expect(changedFields(DEFAULT_CONFIG, { ...DEFAULT_CONFIG, pool: ['K', 'M', 'R'] })).toEqual({ pool: ['K', 'M', 'R'] });
  });
});

describe('config: keyer', () => {
  it('keeps every keyer mode, including straight key', () => {
    for (const keyer of ['a', 'b', 'single', 'straight'] as const) expect(normalizeConfig({ keyer }).keyer).toBe(keyer);
  });
});
