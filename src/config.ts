import type { KeyerMode } from './input/keyer';
import type { PaddleDevice } from './input/paddle';
import { DIGITS, LETTERS, isSupported } from './cw/alphabet';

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
  /** Which hardware drives the paddle: keyboard keys (Vail, Ctrl, [ ]), mouse buttons (Lakey), or either. */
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
}

export const DEFAULT_CONFIG: Config = {
  mode: 'receive',
  pool: ['K', 'M'],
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
};

export const PRESETS: Record<string, string[]> = {
  'Koch starter (K M)': ['K', 'M'],
  'Letters A–Z': [...LETTERS],
  'Numerals 0–9': [...DIGITS],
  'Letters + numerals': [...LETTERS, ...DIGITS],
};

const clamp = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Merge untrusted data (e.g. from LocalStorage) over the defaults. */
export function normalizeConfig(raw: unknown): Config {
  const d = DEFAULT_CONFIG;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const pool = Array.isArray(r.pool)
    ? [...new Set(r.pool.filter((c): c is string => typeof c === 'string').map((c) => c.toUpperCase()))]
        .filter(isSupported)
    : [];

  return {
    mode: r.mode === 'learning' || r.mode === 'send' ? r.mode : 'receive',
    pool: pool.length > 0 ? pool : [...d.pool],
    playback: r.playback === 'once' || r.playback === 'continuous' ? r.playback : d.playback,
    wpm: clamp(r.wpm, 5, 60, d.wpm),
    sidetone: clamp(r.sidetone, 300, 1200, d.sidetone),
    volume: clamp(r.volume, 0, 1, d.volume),
    sfx: typeof r.sfx === 'boolean' ? r.sfx : d.sfx,
    sfxVolume: clamp(r.sfxVolume, 0, 1, d.sfxVolume),
    repeatGap: clamp(r.repeatGap, 0.2, 10, d.repeatGap),
    maxRepeats: Math.round(clamp(r.maxRepeats, 0, 20, d.maxRepeats)),
    extraCharUnits: clamp(r.extraCharUnits, 0, 20, d.extraCharUnits),
    sendWpm: clamp(r.sendWpm, 5, 40, d.sendWpm),
    keyer: r.keyer === 'a' || r.keyer === 'single' ? r.keyer : 'b',
    paddleDevice: r.paddleDevice === 'keys' || r.paddleDevice === 'mouse' ? r.paddleDevice : 'both',
    paddleReverse: typeof r.paddleReverse === 'boolean' ? r.paddleReverse : d.paddleReverse,
    asteroidSpeed: clamp(r.asteroidSpeed, 10, 250, d.asteroidSpeed),
    speedVariation: clamp(r.speedVariation, 0, 1, d.speedVariation),
    spawnInterval: clamp(r.spawnInterval, 0.5, 20, d.spawnInterval),
    maxAsteroids: Math.round(clamp(r.maxAsteroids, 1, 20, d.maxAsteroids)),
    asteroidSize: clamp(r.asteroidSize, 0.5, 2, d.asteroidSize),
  };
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
