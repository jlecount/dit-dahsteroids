import type { KeyerMode } from './input/keyer';
import type { PaddleDevice } from './input/paddle';
import { isSupported } from './cw/alphabet';
import { KOCH_MAX_LENGTH, KOCH_MIN_LENGTH, isKochPool } from './training/koch';
import { CharacterPool } from './training/character-pool';
import type { ArcadeValues, Difficulty, PresetDifficulty } from '../shared/scoring/scoring.js';
import { CURRENT_SCORING_VERSION, getScoringVersion } from '../shared/scoring/scoring.js';

export type GameMode = 'receive' | 'learning' | 'send';
export type { KeyerMode, PaddleDevice };

/** Modes in which asteroids and bonus objects show their character. */
export const showsCharacters = (m: GameMode): boolean => m !== 'receive';
export type Playback = 'continuous' | 'once';

export interface Config {
  /** receive: hear the character. learning: see it and hear it. send: see it and key it with a paddle. */
  mode: GameMode;
  /** Characters that may appear on asteroids. Never empty. */
  pool: string[];
  /** Number of characters in the Koch course pool, KOCH_MIN_LENGTH..KOCH_MAX_LENGTH. */
  kochLength: number;
  /** The characters last typed under Custom, restored when Custom is chosen again. May be empty. */
  customPool: string[];

  // CW difficulty
  wpm: number;
  sidetone: number;
  volume: number;
  /** Explosion and impact sound effects (independent of the Morse audio). */
  sfx: boolean;
  sfxVolume: number;
  /** continuous: selected asteroid repeats; once: plays on selection only (Space replays). */
  playback: Playback;
  /** Silence between repetitions, seconds. */
  repeatGap: number;
  /** Total plays per selection; 0 = unlimited. */
  maxRepeats: number;
  /** Extra inter-character spacing in dit units (for later multi-char). */
  extraCharUnits: number;

  // Paddle (answers by keying, in any mode; the only way to answer in send mode)
  /** Keying speed, WPM. Independent of the receive speed. */
  sendWpm: number;
  keyer: KeyerMode;
  /** Which hardware drives the paddle: keyboard keys (VBand/Vail, Ctrl, [ ]), mouse buttons (Lakey), or either. */
  paddleDevice: PaddleDevice;
  /** Swap which lever is dit and which is dah. */
  paddleReverse: boolean;

  // Visual difficulty
  /** Base asteroid speed, px/s. */
  asteroidSpeed: number;
  /** 0..1 — how far individual speeds stray from the base. */
  speedVariation: number;
  /** Seconds between spawns while below the cap. */
  spawnInterval: number;
  maxAsteroids: number;
  /** Multiplier on asteroid radius. */
  asteroidSize: number;
  /** Difficulty. A preset fixes the four arcade values above; Custom leaves them free. */
  difficulty: Difficulty;
  /** Arcade values rise with active play time (see progression in the scoring module). */
  progressive: boolean;
  /** The ~ key shows the selected asteroid's letter; a hinted asteroid scores 0. */
  hints: boolean;
}

export const DEFAULT_CONFIG: Config = {
  mode: 'receive',
  pool: ['K', 'M'],
  kochLength: 2,
  customPool: [],
  playback: 'once',
  wpm: 25,
  sidetone: 600,
  volume: 0.5,
  sfx: true,
  sfxVolume: 0.6,
  repeatGap: 1.5,
  maxRepeats: 0,
  extraCharUnits: 0,
  sendWpm: 15,
  keyer: 'b',
  paddleDevice: 'both',
  paddleReverse: false,
  asteroidSpeed: 55,
  speedVariation: 0.4,
  spawnInterval: 3,
  maxAsteroids: 5,
  asteroidSize: 1,
  difficulty: 'medium',
  progressive: false,
  hints: false,
};

const clamp = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

const PRESET_DIFFICULTIES: readonly PresetDifficulty[] = ['easy', 'medium', 'hard'];
const isPresetDifficulty = (v: unknown): v is PresetDifficulty => PRESET_DIFFICULTIES.includes(v as PresetDifficulty);
const difficultyPresets = () => getScoringVersion(CURRENT_SCORING_VERSION).presets;
const ARCADE_KEYS = ['asteroidSpeed', 'spawnInterval', 'maxAsteroids', 'asteroidSize'] as const;
const sameArcade = (a: ArcadeValues, b: ArcadeValues): boolean => ARCADE_KEYS.every((k) => a[k] === b[k]);

/** The four values that define arcade difficulty. */
export function arcadeValuesOf(c: ArcadeValues): ArcadeValues {
  return { asteroidSpeed: c.asteroidSpeed, spawnInterval: c.spawnInterval, maxAsteroids: c.maxAsteroids, asteroidSize: c.asteroidSize };
}

/** Difficulty for loaded data (Call 3 in the plan). */
function resolveDifficulty(raw: unknown, arcade: ArcadeValues): Difficulty {
  if (raw === 'custom') return 'custom';
  if (isPresetDifficulty(raw)) return sameArcade(difficultyPresets()[raw], arcade) ? raw : 'custom';
  return PRESET_DIFFICULTIES.find((d) => sameArcade(difficultyPresets()[d], arcade)) ?? 'custom';
}

/** The supported characters of untrusted pool data, uppercased, without repeats; [] when it is not an array. */
function supportedCharacters(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [...new Set(raw.filter((c): c is string => typeof c === 'string').map((c) => c.toUpperCase()))].filter(isSupported)
    : [];
}

/** Merge untrusted data (e.g. from LocalStorage) over the defaults. */
export function normalizeConfig(raw: unknown): Config {
  const d = DEFAULT_CONFIG;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const pool = supportedCharacters(r.pool);

  const base: Omit<Config, 'difficulty' | 'progressive' | 'hints'> = {
    mode: r.mode === 'learning' || r.mode === 'send' ? r.mode : 'receive',
    pool: pool.length > 0 ? pool : [...d.pool],
    kochLength: Math.round(clamp(r.kochLength, KOCH_MIN_LENGTH, KOCH_MAX_LENGTH, d.kochLength)),
    customPool: supportedCharacters(r.customPool),
    playback: r.playback === 'once' || r.playback === 'continuous' ? r.playback : d.playback,
    wpm: clamp(r.wpm, 5, 40, d.wpm),
    sidetone: clamp(r.sidetone, 300, 1000, d.sidetone),
    volume: clamp(r.volume, 0, 1, d.volume),
    sfx: typeof r.sfx === 'boolean' ? r.sfx : d.sfx,
    sfxVolume: clamp(r.sfxVolume, 0, 1, d.sfxVolume),
    repeatGap: clamp(r.repeatGap, 0.3, 6, d.repeatGap),
    maxRepeats: Math.round(clamp(r.maxRepeats, 0, 20, d.maxRepeats)),
    extraCharUnits: clamp(r.extraCharUnits, 0, 20, d.extraCharUnits),
    sendWpm: clamp(r.sendWpm, 5, 40, d.sendWpm),
    keyer: r.keyer === 'a' || r.keyer === 'single' || r.keyer === 'straight' ? r.keyer : 'b',
    paddleDevice: r.paddleDevice === 'keys' || r.paddleDevice === 'mouse' ? r.paddleDevice : 'both',
    paddleReverse: typeof r.paddleReverse === 'boolean' ? r.paddleReverse : d.paddleReverse,
    asteroidSpeed: clamp(r.asteroidSpeed, 10, 200, d.asteroidSpeed),
    speedVariation: clamp(r.speedVariation, 0, 1, d.speedVariation),
    spawnInterval: clamp(r.spawnInterval, 0.5, 10, d.spawnInterval),
    maxAsteroids: Math.round(clamp(r.maxAsteroids, 1, 12, d.maxAsteroids)),
    asteroidSize: clamp(r.asteroidSize, 0.6, 1.6, d.asteroidSize),
  };

  return {
    ...base,
    // Configs saved before the rename stored the difficulty under "level".
    difficulty: resolveDifficulty(r.difficulty ?? r.level, base),
    progressive: typeof r.progressive === 'boolean' ? r.progressive : d.progressive,
    hints: typeof r.hints === 'boolean' ? r.hints : d.hints,
  };
}

/**
 * Apply a settings change the way the UI means it: choosing a preset difficulty fills in its four
 * arcade values (the preset wins over arcade values in the same patch); changing any arcade
 * value without choosing a difficulty switches to Custom. The result is normalized.
 */
export function applyConfigPatch(config: Config, patch: Partial<Config>): Config {
  const merged: Config = { ...config, ...patch };
  if (isPresetDifficulty(patch.difficulty)) Object.assign(merged, difficultyPresets()[patch.difficulty]);
  else if (patch.difficulty === undefined && ARCADE_KEYS.some((k) => k in patch)) merged.difficulty = 'custom';
  return normalizeConfig(merged);
}

/** The fields of `after` whose values differ from `before`. Arrays are compared by value. */
export function changedFields(before: Config, after: Config): Partial<Config> {
  const changed: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof Config)[]) {
    const a = before[key];
    const b = after[key];
    const same = Array.isArray(a) && Array.isArray(b)
      ? a.length === b.length && a.every((v, i) => v === b[i])
      : a === b;
    if (!same) changed[key] = b;
  }
  return changed as Partial<Config>;
}

/**
 * True when `next` differs from `current` in a field that changes the running game: mode, character
 * set, Koch length, CW and paddle speed, Playback, difficulty, Progressive, and the four arcade values.
 */
export function changesGame(current: Config, next: Config): boolean {
  return current.mode !== next.mode
    || !new CharacterPool(current.pool).sameMembers(next.pool)
    || current.kochLength !== next.kochLength
    || current.wpm !== next.wpm
    || current.sendWpm !== next.sendWpm
    || current.playback !== next.playback
    || current.difficulty !== next.difficulty
    || current.progressive !== next.progressive
    || !sameArcade(arcadeValuesOf(current), arcadeValuesOf(next));
}

/** Settings after a Koch level change: the new pool and `kochLength: pool.length`. Throws unless `pool` is a Koch pool. */
export function levelUpConfig(config: Config, pool: readonly string[]): Config {
  if (!isKochPool(pool, pool.length)) {
    throw new Error(`Level pool is not a Koch pool: [${pool.join(', ')}]`);
  }
  return { ...config, pool: [...pool], kochLength: pool.length };
}

export function serializeConfig(c: Config): string {
  return JSON.stringify(c);
}

export function parseConfig(json: string | null): Config {
  if (!json) return normalizeConfig({});
  try {
    return normalizeConfig(JSON.parse(json));
  } catch {
    return normalizeConfig({});
  }
}
