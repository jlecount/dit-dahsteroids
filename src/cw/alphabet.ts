/** International Morse code table. '.' = dit, '-' = dah. */
export const MORSE: Readonly<Record<string, string>> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
  I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
  Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-',
  '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--',
  '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...',
  ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', _: '..--.-',
  '"': '.-..-.', $: '...-..-', '@': '.--.-.',
};

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
export const DIGITS = '0123456789'.split('');
export const PUNCTUATION = ".,?'!/()&:;=+-_\"$@".split('');

export function patternFor(ch: string): string | undefined {
  return MORSE[ch.toUpperCase()];
}

export function isSupported(ch: string): boolean {
  return patternFor(ch) !== undefined;
}

const REVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(MORSE).map(([ch, pat]) => [pat, ch]),
);

/** Decode a dit/dah pattern back to its character, if any. */
export function decodePattern(pattern: string): string | undefined {
  return REVERSE[pattern];
}
