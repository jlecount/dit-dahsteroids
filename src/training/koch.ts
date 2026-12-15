// Owns the Koch character order, the Koch pool of a given length, and the Koch level rule
// with its thresholds. Imports no config module, so config can depend on this module.

import type { LevelRule } from '../game/level-rule';

/** LCWO Koch order: the first n characters form the pool at length n. */
export const KOCH_ORDER: readonly string[] = 'K M R S U A P T L O W I . N J E F 0 Y , V G 5 / Q 9 Z H 3 8 B ? 4 2 7 C 1 D 6 X'.split(' ');

export const KOCH_MIN_LENGTH = 2;
export const KOCH_MAX_LENGTH = 40;

/** The first `length` characters of KOCH_ORDER. */
export function kochPool(length: number): string[] {
  if (!Number.isInteger(length) || length < KOCH_MIN_LENGTH || length > KOCH_MAX_LENGTH) {
    throw new Error(`length must be an integer in ${KOCH_MIN_LENGTH}..${KOCH_MAX_LENGTH}, got ${length}`);
  }
  return KOCH_ORDER.slice(0, length);
}

/** True when `pool` has the same members as kochPool(kochLength), in any order. */
export function isKochPool(pool: readonly string[], kochLength: number): boolean {
  const expected = kochPool(kochLength);
  const members = new Set(pool);
  return members.size === expected.length && expected.every((ch) => members.has(ch));
}

export interface KochThresholds {
  minSeconds: number;
  minAnswers: number;
  minAccuracy: number;
}

export const KOCH_THRESHOLDS: Readonly<KochThresholds> = Object.freeze({ minSeconds: 180, minAnswers: 10, minAccuracy: 0.9 });

/** Appends the first KOCH_ORDER character missing from the pool once every pool character meets the thresholds. */
export function kochLevelRule(thresholds: KochThresholds = KOCH_THRESHOLDS): LevelRule {
  return {
    nextPool(pool, tally, levelSeconds) {
      if (levelSeconds < thresholds.minSeconds) return null;
      const everyCharacterMet = pool.every(
        (ch) =>
          tally.answers(ch) >= thresholds.minAnswers &&
          tally.recentAccuracy(ch, thresholds.minAnswers) >= thresholds.minAccuracy,
      );
      if (!everyCharacterMet) return null;
      const next = KOCH_ORDER.find((ch) => !pool.includes(ch));
      return next === undefined ? null : [...pool, next];
    },
  };
}
