import { patternFor } from '../cw/alphabet';

/** Text lines for the banner shown while a level intro is running. */
export interface LevelUpBanner {
  title: string;
  detail: string;
  pattern: string;
}

const LETTER = /^[A-Z]$/;

/**
 * Builds the banner text for a character added by a level change.
 * Throws when the character has no Morse pattern.
 */
export function levelUpBanner(char: string): LevelUpBanner {
  const raw = patternFor(char);
  if (raw === undefined) throw new Error(`No Morse pattern for level-up character "${char}"`);
  const label = char.toUpperCase();
  const kind = LETTER.test(label) ? 'LETTER' : 'CHARACTER';
  return {
    title: 'LEVEL UPGRADE UNLOCKED',
    detail: `NEW ${kind} ${label}`,
    pattern: [...raw].map((s) => (s === '.' ? '·' : '−')).join(' '),
  };
}
