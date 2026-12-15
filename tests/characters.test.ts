import { describe, expect, it } from 'vitest';
import { CHARACTER_CHOICES, CHARACTER_POOLS, characterSetFor, cleanPool } from '../src/ui/characters';
import { DIGITS, LETTERS } from '../src/cw/alphabet';

describe('character choices', () => {
  it('lists the five choices in order with details and subtitles', () => {
    expect(CHARACTER_CHOICES).toEqual([
      { value: 'koch', label: 'Koch course', detail: 'K M', subtitle: 'Two characters to start learning by ear.' },
      { value: 'letters', label: 'Letters', detail: 'A–Z' },
      { value: 'numbers', label: 'Numbers', detail: '0–9' },
      { value: 'lettersNumbers', label: 'Letters and numbers', detail: 'A–Z, 0–9' },
      { value: 'custom', label: 'Custom', subtitle: 'Type the characters you want.' },
    ]);
  });

  it('maps each preset to its pool', () => {
    expect(CHARACTER_POOLS).toEqual({
      koch: ['K', 'M'],
      letters: LETTERS,
      numbers: DIGITS,
      lettersNumbers: [...LETTERS, ...DIGITS],
    });
  });
});

describe('characterSetFor', () => {
  it('matches a preset exactly', () => {
    expect(characterSetFor(['K', 'M'])).toBe('koch');
  });

  it('matches a preset in any order', () => {
    expect(characterSetFor(['M', 'K'])).toBe('koch');
    expect(characterSetFor([...DIGITS, ...LETTERS].reverse())).toBe('lettersNumbers');
  });

  it('returns custom for anything else', () => {
    expect(characterSetFor(['K', 'M', 'R'])).toBe('custom');
    expect(characterSetFor(['A', '?'])).toBe('custom');
    expect(characterSetFor([])).toBe('custom');
  });
});

describe('cleanPool', () => {
  it('uppercases, drops unsupported characters and repeats, keeps first-seen order', () => {
    expect(cleanPool('k m, k#')).toEqual(['K', 'M', ',']);
    expect(cleanPool('  #~ ')).toEqual([]);
  });
});
