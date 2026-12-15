import { describe, expect, it } from 'vitest';
import { KOCH_MAX_LENGTH, KOCH_MIN_LENGTH, KOCH_ORDER, isKochPool, kochPool } from '../src/training/koch';
import { isSupported } from '../src/cw/alphabet';

describe('Koch order', () => {
  it('has the 40 LCWO characters, unique and supported', () => {
    expect(KOCH_ORDER.join(' ')).toBe('K M R S U A P T L O W I . N J E F 0 Y , V G 5 / Q 9 Z H 3 8 B ? 4 2 7 C 1 D 6 X');
    expect(new Set(KOCH_ORDER).size).toBe(40);
    expect(KOCH_ORDER.every(isSupported)).toBe(true);
  });

  it('bounds the length between 2 and 40', () => {
    expect(KOCH_MIN_LENGTH).toBe(2);
    expect(KOCH_MAX_LENGTH).toBe(40);
  });
});

describe('kochPool', () => {
  it('takes the first n characters', () => {
    expect(kochPool(4)).toEqual(['K', 'M', 'R', 'S']);
  });
});

describe('isKochPool', () => {
  it('ignores order and requires the exact length', () => {
    expect(isKochPool(['M', 'K', 'R'], 3)).toBe(true);
    expect(isKochPool(['K', 'M', 'R'], 2)).toBe(false);
    expect(isKochPool(['K', 'M'], 3)).toBe(false);
  });
});
