import { describe, expect, it } from 'vitest';
import { accuracyBar, missBar, nextProgressView, sparkline } from '../src/ui/progress';

describe('accuracyBar', () => {
  it('fills round(acc * 12) cells and pads the rest with light shade', () => {
    expect(accuracyBar(0.91)).toBe('█'.repeat(11) + '░');
    expect(accuracyBar(0)).toBe('░'.repeat(12));
  });
});

describe('missBar', () => {
  it('fills min(12, round(missRate * 24)) cells with no padding', () => {
    expect(missBar(0.42)).toBe('█'.repeat(10));
    expect(missBar(0.9)).toBe('█'.repeat(12));
  });
});

describe('sparkline', () => {
  it('maps accuracy to block heights, with a dot for an unanswered day', () => {
    expect(sparkline([null, 0.5, 0.75, 1, 0.2])).toBe('·▁▅█▁');
  });
});

describe('nextProgressView', () => {
  it('wraps forward from the last view to the first', () => {
    expect(nextProgressView('miss', 1)).toBe('day');
  });

  it('wraps backward from the first view to the last', () => {
    expect(nextProgressView('day', -1)).toBe('miss');
  });

  it('steps between adjacent views', () => {
    expect(nextProgressView('day', 1)).toBe('char');
    expect(nextProgressView('miss', -1)).toBe('char');
  });
});
