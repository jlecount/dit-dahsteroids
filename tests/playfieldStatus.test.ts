import { describe, expect, it } from 'vitest';
import { dialFraction, formatAccuracy, formatResponseTime, playfieldStatus, responseTimeBand } from '../src/render/playfieldStatus';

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
    expect(playfieldStatus(0.5, null, null)).toEqual({ accuracy: '50%', nextLetter: null, responseTime: { text: '—', band: null, needle: null } });
  });

  it('carries the fill and is not close while the level is far off', () => {
    expect(playfieldStatus(null, { fill: 0.4, close: null }, null)).toEqual({ accuracy: '—', nextLetter: { fill: 0.4, close: false }, responseTime: { text: '—', band: null, needle: null } });
  });

  it('is close when the level rule reports a close event', () => {
    const status = playfieldStatus(1, { fill: 0.9, close: { kind: 'letter', char: 'K', moreRight: 2 } }, null);
    expect(status.nextLetter).toEqual({ fill: 0.9, close: true });
  });

  it('is close when the bar is full', () => {
    expect(playfieldStatus(1, { fill: 1, close: null }, null).nextLetter).toEqual({ fill: 1, close: true });
  });
});

describe('response time', () => {
  it('formats seconds to one decimal, an em dash when unknown, and zero for an early answer', () => {
    expect(formatResponseTime(null)).toBe('—');
    expect(formatResponseTime(1.44)).toBe('1.4s');
    expect(formatResponseTime(3.62)).toBe('3.6s');
    expect(formatResponseTime(-0.2)).toBe('0.0s');
  });

  it('is green under one second, yellow to two, red above', () => {
    expect(responseTimeBand(0.99)).toBe('green');
    expect(responseTimeBand(1)).toBe('yellow');
    expect(responseTimeBand(2)).toBe('yellow');
    expect(responseTimeBand(2.01)).toBe('red');
  });

  it('places the needle across the 0–3 s dial and pins it at either end', () => {
    expect(dialFraction(-0.5)).toBe(0);
    expect(dialFraction(1.5)).toBeCloseTo(0.5);
    expect(dialFraction(4)).toBe(1);
  });

  it('is part of the status, with no needle before the first timed correct answer', () => {
    expect(playfieldStatus(null, null, null).responseTime).toEqual({ text: '—', band: null, needle: null });
    expect(playfieldStatus(1, null, 1.5).responseTime).toEqual({ text: '1.5s', band: 'yellow', needle: 0.5 });
  });
});
