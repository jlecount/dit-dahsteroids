import type { Rng } from '../rng';

/** Mean number of times the bonus letter plays during one crossing. */
export const MEAN_PLAYS = 2.3;
/** Minimum silence between the end of one play and the start of the next (s). */
export const MIN_GAP = 1;

/** 2 or 3 plays; P(3) chosen so the mean is MEAN_PLAYS (70% / 30%). */
export function playCount(rng: Rng, mean = MEAN_PLAYS): number {
  const lo = Math.floor(mean);
  return rng() < mean - lo ? lo + 1 : lo;
}

/**
 * Start times (seconds from entry, ascending) for each play of the letter.
 * Uniformly random subject to: every play finishes before the crossing ends,
 * and at least MIN_GAP of silence follows each play before the next begins.
 * `playDur` is how long the letter takes to sound.
 */
export function schedulePlays(rng: Rng, crossSeconds: number, playDur: number, minGap = MIN_GAP, mean = MEAN_PLAYS): number[] {
  let n = playCount(rng, mean);
  // Shrink if the crossing is too short to fit n plays.
  while (n > 1 && crossSeconds - n * playDur - (n - 1) * minGap < 0) n--;
  const slack = Math.max(0, crossSeconds - n * playDur - (n - 1) * minGap);
  const u = Array.from({ length: n }, () => rng() * slack).sort((a, b) => a - b);
  return u.map((x, i) => x + i * (playDur + minGap));
}
