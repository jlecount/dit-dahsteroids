import { describe, expect, it } from 'vitest';
import { formatAccuracy, playfieldStatus } from '../src/render/playfieldStatus';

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

describe('playfieldStatus', () => {
  it('has no next-letter bar when there is no level progress', () => {
    expect(playfieldStatus(0.5, null)).toEqual({ accuracy: '50%', nextLetter: null });
  });

  it('carries the fill and is not close while the level is far off', () => {
    expect(playfieldStatus(null, { fill: 0.4, close: null })).toEqual({ accuracy: '—', nextLetter: { fill: 0.4, close: false } });
  });

  it('is close when the level rule reports a close event', () => {
    const status = playfieldStatus(1, { fill: 0.9, close: { kind: 'letter', char: 'K', moreRight: 2 } });
    expect(status.nextLetter).toEqual({ fill: 0.9, close: true });
  });

  it('is close when the bar is full', () => {
    expect(playfieldStatus(1, { fill: 1, close: null }).nextLetter).toEqual({ fill: 1, close: true });
  });
});
