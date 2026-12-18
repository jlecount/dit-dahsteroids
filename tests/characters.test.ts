import { describe, expect, it } from 'vitest';
import { CHARACTER_POOLS, characterChoices, characterSetFor, cleanPool, kochLengthForIndex, presetPool, selectCharacterSet, startingChoice, typeCustomCharacters } from '../src/ui/characters';
import { DIGITS, LETTERS } from '../src/cw/alphabet';

describe('character choices', () => {
  it('shows the current Koch characters on the Koch choice', () => {
    expect(characterChoices(4)[0]).toEqual({ value: 'koch', label: 'Koch course', detail: 'K M R S', subtitle: 'Starts with two; adds one as you learn them.' });
  });

  it('lists the other choices in order with details and subtitles', () => {
    expect(characterChoices(2).slice(1)).toEqual([
      { value: 'letters', label: 'Letters', detail: 'A–Z' },
      { value: 'numbers', label: 'Numbers', detail: '0–9' },
      { value: 'lettersNumbers', label: 'Letters and numbers', detail: 'A–Z, 0–9' },
      { value: 'custom', label: 'Custom', subtitle: 'Type the characters you want.' },
    ]);
  });

  it('maps each fixed preset to its pool', () => {
    expect(CHARACTER_POOLS).toEqual({
      letters: LETTERS,
      numbers: DIGITS,
      lettersNumbers: [...LETTERS, ...DIGITS],
    });
  });
});

describe('presetPool', () => {
  it('returns the Koch pool at the given length', () => {
    expect(presetPool('koch', 3)).toEqual(['K', 'M', 'R']);
  });

  it('returns the fixed pools regardless of Koch length', () => {
    expect(presetPool('letters', 3)).toEqual(LETTERS);
  });
});

describe('characterSetFor', () => {
  it('recognises the Koch course only at the saved length', () => {
    expect(characterSetFor(['K', 'M', 'R'], 3)).toBe('koch');
    expect(characterSetFor(['K', 'M', 'R'], 2)).toBe('custom');
  });

  it('matches a Koch pool in any order', () => {
    expect(characterSetFor(['M', 'K'], 2)).toBe('koch');
  });

  it('matches a fixed preset in any order', () => {
    expect(characterSetFor([...DIGITS, ...LETTERS].reverse(), 2)).toBe('lettersNumbers');
  });

  it('returns custom for anything else', () => {
    expect(characterSetFor(['A', '?'], 2)).toBe('custom');
    expect(characterSetFor([], 2)).toBe('custom');
  });
});

describe('cleanPool', () => {
  it('uppercases, drops unsupported characters and repeats, keeps first-seen order', () => {
    expect(cleanPool('k m, k#')).toEqual(['K', 'M', ',']);
    expect(cleanPool('  #~ ')).toEqual([]);
  });
});

describe('kochLengthForIndex', () => {
  it('a click on the Koch row starts the course through that character, never below two', () => {
    expect(kochLengthForIndex(0)).toBe(2);
    expect(kochLengthForIndex(1)).toBe(2);
    expect(kochLengthForIndex(5)).toBe(6);
    expect(kochLengthForIndex(39)).toBe(40);
  });
});

describe('custom characters are kept across set changes', () => {
  it('starts with the saved custom characters', () => {
    expect(startingChoice({ pool: LETTERS, kochLength: 2, customPool: ['A', 'B'] }).customPool).toEqual(['A', 'B']);
  });

  it('treats a current custom pool as the custom characters, so it wins over the saved ones', () => {
    expect(startingChoice({ pool: ['Q', '?'], kochLength: 2, customPool: ['A', 'B'] }).customPool).toEqual(['Q', '?']);
  });

  it('switching to a preset keeps the custom characters', () => {
    const custom = { pool: ['Q', '?'], kochLength: 3, customPool: ['Q', '?'] };
    expect(selectCharacterSet(custom, 'letters')).toEqual({ pool: [...LETTERS], kochLength: 3, customPool: ['Q', '?'] });
  });

  it('switching back to Custom restores the custom characters', () => {
    const letters = { pool: [...LETTERS], kochLength: 3, customPool: ['Q', '?'] };
    expect(selectCharacterSet(letters, 'custom')).toEqual({ pool: ['Q', '?'], kochLength: 3, customPool: ['Q', '?'] });
  });

  it('switching to Custom with no custom characters keeps the current pool', () => {
    const koch = { pool: ['K', 'M'], kochLength: 2, customPool: [] };
    expect(selectCharacterSet(koch, 'custom')).toEqual({ pool: ['K', 'M'], kochLength: 2, customPool: [] });
  });

  it('typing in the Custom box sets both the pool and the custom characters', () => {
    const letters = { pool: [...LETTERS], kochLength: 2, customPool: ['Q'] };
    expect(typeCustomCharacters(letters, 'xy#')).toEqual({ pool: ['X', 'Y'], kochLength: 2, customPool: ['X', 'Y'] });
  });
});
