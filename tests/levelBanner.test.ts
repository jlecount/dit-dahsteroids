import { describe, expect, it } from 'vitest';
import { levelUpBanner } from '../src/render/levelBanner';

describe('levelUpBanner', () => {
  it('names a new letter with its pattern', () => {
    expect(levelUpBanner('R')).toEqual({ title: 'LEVEL UPGRADE UNLOCKED', detail: 'NEW LETTER R', pattern: '· − ·' });
  });

  it('names a digit or punctuation mark as a new character', () => {
    expect(levelUpBanner('5').detail).toBe('NEW CHARACTER 5');
    expect(levelUpBanner('?').detail).toBe('NEW CHARACTER ?');
  });

  it('throws for a character with no Morse pattern', () => {
    expect(() => levelUpBanner('%')).toThrow();
  });
});
