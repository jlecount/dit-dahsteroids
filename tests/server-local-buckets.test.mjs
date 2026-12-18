import { describe, expect, it } from 'vitest';
import { isTimeZone, localBucketStarts } from '../server/localBuckets.mjs';

const H = 3_600_000;

describe('localBucketStarts', () => {
  it('day buckets end with the local day holding now', () => {
    const { starts, end } = localBucketStarts('day', 7, Date.UTC(2026, 11, 18, 22, 41), 'America/Los_Angeles');
    expect(starts[6]).toBe(Date.UTC(2026, 11, 18, 8));
    expect(starts[0]).toBe(Date.UTC(2026, 11, 12, 8));
    expect(end).toBe(Date.UTC(2026, 11, 19, 8));
  });

  it('a spring-forward day is 23 hours and a fall-back day is 25', () => {
    const spring = localBucketStarts('day', 2, Date.UTC(2026, 2, 9, 20), 'America/Los_Angeles').starts;
    expect(spring[1] - spring[0]).toBe(23 * H);
    const fall = localBucketStarts('day', 2, Date.UTC(2026, 10, 2, 20), 'America/Los_Angeles').starts;
    expect(fall[1] - fall[0]).toBe(25 * H);
  });

  it('hour buckets in a half-hour zone start on the local hour', () => {
    const { starts, end } = localBucketStarts('hour', 24, Date.UTC(2026, 11, 18, 10, 10), 'Asia/Kolkata');
    expect(starts[23]).toBe(Date.UTC(2026, 11, 18, 9, 30));
    expect(end).toBe(Date.UTC(2026, 11, 18, 10, 30));
    expect(starts.every((s, i) => i === 0 || s - starts[i - 1] === H)).toBe(true);
  });

  it('hour buckets across fall-back are real hours', () => {
    const { starts } = localBucketStarts('hour', 24, Date.UTC(2026, 10, 1, 20, 30), 'America/Los_Angeles');
    expect(starts.every((s, i) => i === 0 || s - starts[i - 1] === H)).toBe(true);
  });

  it('3h buckets start at local 3-hour marks; the one over spring-forward is 2 hours', () => {
    const { starts } = localBucketStarts('3h', 24, Date.UTC(2026, 11, 18, 22, 41), 'America/Los_Angeles');
    expect(starts[23]).toBe(Date.UTC(2026, 11, 18, 20)); // 12:00 PM PST
    const spring = localBucketStarts('3h', 24, Date.UTC(2026, 2, 8, 12), 'America/Los_Angeles').starts;
    const midnight = spring.indexOf(Date.UTC(2026, 2, 8, 8));
    expect(spring[midnight + 1] - spring[midnight]).toBe(2 * H);
  });

  // America/Havana changes its clocks at local midnight, so the wall-clock midnight is skipped in spring and occurs twice in autumn.
  it('a day starting at a skipped local midnight starts at the instant after the gap', () => {
    const { starts } = localBucketStarts('day', 2, Date.UTC(2026, 2, 8, 18), 'America/Havana');
    expect(starts[1]).toBe(Date.UTC(2026, 2, 8, 5));
  });

  it('a day starting at a repeated local midnight starts at the earlier instant and ends at the next midnight', () => {
    const { starts, end } = localBucketStarts('day', 2, Date.UTC(2026, 10, 1, 18), 'America/Havana');
    expect(starts[1]).toBe(Date.UTC(2026, 10, 1, 4));
    expect(end).toBe(Date.UTC(2026, 10, 2, 5));
  });
});

describe('isTimeZone', () => {
  it('accepts IANA names and rejects others', () => {
    expect(isTimeZone('America/Los_Angeles')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('')).toBe(false);
  });
});
