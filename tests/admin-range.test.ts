import { describe, expect, it } from 'vitest';
import { activeColumnLabel, bucketUnitText, rangeFromSearch, rangeWindowText } from '../src/admin/range';
import type { BucketUnit, StatsBucket } from '../src/admin/statsTypes';

describe('rangeFromSearch', () => {
  it('returns the range parameter, or 7d when absent', () => {
    expect(rangeFromSearch('?range=30d')).toBe('30d');
    expect(rangeFromSearch('?range=bogus')).toBe('bogus');
    expect(rangeFromSearch('')).toBe('7d');
  });
});

describe('rangeWindowText', () => {
  const LA = 'America/Los_Angeles';
  // 2:41 PM PST on Dec 16.
  const now = Date.UTC(2026, 11, 16, 22, 41);

  it('names the local day span for day ranges', () => {
    const buckets: StatsBucket[] = [{ start: Date.UTC(2026, 11, 10, 8) }, { start: Date.UTC(2026, 11, 16, 8) }];
    expect(rangeWindowText('7d', buckets, now, LA)).toBe('Dec 10 → Dec 16');
  });

  it('names the hours for 1d and 3d, in the given zone', () => {
    expect(rangeWindowText('1d', [], now, LA)).toBe('last 24 hours, to 2:41 PM PST');
    expect(rangeWindowText('3d', [], now, LA)).toBe('last 72 hours, to 2:41 PM PST');
  });
});

it('words per bucket unit', () => {
  const units: BucketUnit[] = ['hour', '3h', 'day'];
  expect(units.map(bucketUnitText)).toEqual(['hour', '3 hours', 'day']);
  expect(units.map(activeColumnLabel)).toEqual(['Active hours', 'Active 3h blocks', 'Active days']);
});
