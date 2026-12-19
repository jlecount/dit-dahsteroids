// Owns the Koch character order, the Koch pool of a given length, and the Koch level rule
// with its thresholds. Imports no config module, so config can depend on this module.

import type { AnswerTally, LevelClose, LevelRule } from '../game/level-rule';

/** LCWO Koch order: the first n characters form the pool at length n. */
export const KOCH_ORDER: readonly string[] = 'K M R S U A P T L O W I . N J E F 0 Y , V G 5 / Q 9 Z H 3 8 B ? 4 2 7 C 1 D 6 X'.split(' ');

export const KOCH_MIN_LENGTH = 2;
export const KOCH_MAX_LENGTH = 40;

/** Seconds before the level's time threshold at which the HUD starts showing the close-to-goal hint. */
export const KOCH_CLOSE_SECONDS = 30;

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

/**
 * Appends the first KOCH_ORDER character missing from the pool once every pool character meets the thresholds.
 * Reports progress toward that point as a fill fraction and a close-to-goal hint.
 */
export function kochLevelRule(thresholds: KochThresholds = KOCH_THRESHOLDS): LevelRule {
  /** True when `ch` has at least minAnswers answers and meets minAccuracy over its last minAnswers. */
  const isReady = (tally: AnswerTally, ch: string): boolean =>
    tally.answers(ch) >= thresholds.minAnswers &&
    tally.recentAccuracy(ch, thresholds.minAnswers) >= thresholds.minAccuracy;

  /**
   * How far `ch` is toward ready, in 0..1: 1 when ready, otherwise the smaller of its answer count over minAnswers
   * and its recent accuracy over minAccuracy. A character that is not ready is below 1.
   */
  const letterShare = (tally: AnswerTally, ch: string): number => {
    if (isReady(tally, ch)) return 1;
    const answerShare = Math.min(1, tally.answers(ch) / thresholds.minAnswers);
    const accuracyShare = thresholds.minAccuracy === 0 ? 1 : Math.min(1, tally.recentAccuracy(ch, thresholds.minAnswers) / thresholds.minAccuracy);
    return Math.min(answerShare, accuracyShare);
  };

  /**
   * Smallest count k >= 1 of further correct answers for `ch` after which `ch` is ready,
   * assuming each of those k answers is correct.
   */
  const moreRightNeeded = (tally: AnswerTally, ch: string): number => {
    const recent = tally.recent(ch, thresholds.minAnswers);
    for (let k = 1; k <= thresholds.minAnswers; k++) {
      if (tally.answers(ch) + k < thresholds.minAnswers) continue;
      const window = [...recent, ...Array<boolean>(k).fill(true)].slice(-thresholds.minAnswers);
      if (window.filter(Boolean).length / window.length >= thresholds.minAccuracy) return k;
    }
    throw new Error(`minAccuracy ${thresholds.minAccuracy} cannot be reached within ${thresholds.minAnswers} answers`);
  };

  return {
    nextPool(pool, tally, levelSeconds) {
      if (levelSeconds < thresholds.minSeconds) return null;
      if (!pool.every((ch) => isReady(tally, ch))) return null;
      const next = KOCH_ORDER.find((ch) => !pool.includes(ch));
      return next === undefined ? null : [...pool, next];
    },

    progress(pool, tally, levelSeconds) {
      const next = KOCH_ORDER.find((ch) => !pool.includes(ch));
      if (next === undefined) return null;

      const notReady = pool.filter((ch) => !isReady(tally, ch));
      const timeFill = thresholds.minSeconds === 0 ? 1 : Math.min(1, levelSeconds / thresholds.minSeconds);
      const letterFill = pool.reduce((sum, ch) => sum + letterShare(tally, ch), 0) / pool.length;
      const fill = Math.min(timeFill, letterFill);

      const timeLeft = thresholds.minSeconds - levelSeconds;
      let close: LevelClose | null = null;
      if (notReady.length === 0 && timeLeft > 0 && timeLeft <= KOCH_CLOSE_SECONDS) {
        close = { kind: 'time', secondsLeft: Math.ceil(timeLeft) };
      } else if (notReady.length === 1 && timeLeft <= KOCH_CLOSE_SECONDS) {
        const char = notReady[0];
        close = { kind: 'letter', char, moreRight: moreRightNeeded(tally, char) };
      }

      return { fill, close };
    },
  };
}
