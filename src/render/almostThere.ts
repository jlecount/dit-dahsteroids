import type { GameMode } from '../config';
import type { LevelClose } from '../game/level-rule';

/**
 * Builds the almost-there message text and its animation timeline; draws nothing.
 */

/** Headline and sentence shown while the player is close to the next level. */
export interface AlmostThereMessage {
  headline: string;
  sentence: string;
}

export type AlmostThereStage = 'pop' | 'glide' | 'hold' | 'fade';

/** Stage start times in seconds. Each stage runs until the next one starts. */
export const ALMOST_THERE_POP_END_SECONDS = 0.9;
export const ALMOST_THERE_GLIDE_END_SECONDS = 1.3;
export const ALMOST_THERE_HOLD_END_SECONDS = 5.6;
export const ALMOST_THERE_SECONDS = 6.1;

const STAGE_ENDS: ReadonlyArray<{ stage: AlmostThereStage; end: number; start: number }> = [
  { stage: 'pop', start: 0, end: ALMOST_THERE_POP_END_SECONDS },
  { stage: 'glide', start: ALMOST_THERE_POP_END_SECONDS, end: ALMOST_THERE_GLIDE_END_SECONDS },
  { stage: 'hold', start: ALMOST_THERE_GLIDE_END_SECONDS, end: ALMOST_THERE_HOLD_END_SECONDS },
  { stage: 'fade', start: ALMOST_THERE_HOLD_END_SECONDS, end: ALMOST_THERE_SECONDS },
];

/** Returns the headline and sentence for a close-to-goal hint in the given mode. */
export function almostThereMessage(close: LevelClose, mode: GameMode): AlmostThereMessage {
  if (close.kind === 'time') {
    return {
      headline: 'ALMOST THERE!',
      sentence: `${close.secondsLeft} more seconds to unlock the next letter`,
    };
  }
  const subject = mode === 'receive' ? '' : `${close.char} `;
  return {
    headline: 'SO CLOSE!',
    sentence: `Get ${close.moreRight} more ${subject}right to unlock the next letter`,
  };
}

/**
 * Returns the stage at `age` seconds and the 0–1 progress within it,
 * or null before the timeline starts and from its end on.
 */
export function almostThereTimeline(
  age: number,
): { stage: AlmostThereStage; progress: number } | null {
  if (age < 0 || age >= ALMOST_THERE_SECONDS) return null;
  const current = STAGE_ENDS.find(({ end }) => age < end);
  if (current === undefined) return null;
  const span = current.end - current.start;
  return { stage: current.stage, progress: (age - current.start) / span };
}
