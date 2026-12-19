import { describe, expect, it } from 'vitest';
import { courseLabel, formatAccuracy, formatMultiplier } from '../src/ui/hud';

describe('formatAccuracy', () => {
  it('shows an em dash before the first answer', () => {
    expect(formatAccuracy(null)).toBe('—');
  });

  it('rounds the fraction to a whole percent', () => {
    expect(formatAccuracy(0.874)).toBe('87%');
    expect(formatAccuracy(1)).toBe('100%');
    expect(formatAccuracy(0)).toBe('0%');
  });
});

describe('formatMultiplier', () => {
  it('shows x1.0 when there is no multiplier', () => {
    expect(formatMultiplier(1)).toBe('×1.0');
  });

  it('rounds to one decimal place', () => {
    expect(formatMultiplier(3.25)).toBe('×3.3');
  });
});

describe('courseLabel', () => {
  it('lists the pool of a Koch course, space-separated', () => {
    expect(courseLabel({ pool: ['K', 'M', 'R', 'S'], kochLength: 4 })).toBe('KOCH · K M R S');
  });

  it('shows CUSTOM when the pool is not a Koch course of that length', () => {
    expect(courseLabel({ pool: ['K', 'M', 'X'], kochLength: 3 })).toBe('CUSTOM');
  });
});
