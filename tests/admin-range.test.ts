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
  const now = Date.UTC(2026, 11, 16, 22, 41);

  it('names the day span for day ranges', () => {
    const buckets: StatsBucket[] = [{ start: 0, label: '2026-12-10' }, { start: 1, label: '2026-12-16' }];
    expect(rangeWindowText('7d', buckets, now)).toBe('2026-12-10 → 2026-12-16 UTC');
  });

  it('names the hours for 1d and 3d', () => {
    expect(rangeWindowText('1d', [], now)).toBe('last 24 hours, to 22:41 UTC');
    expect(rangeWindowText('3d', [], now)).toBe('last 72 hours, to 22:41 UTC');
  });
});

it('words per bucket unit', () => {
  const units: BucketUnit[] = ['hour', '3h', 'day'];
  expect(units.map(bucketUnitText)).toEqual(['hour', '3 hours', 'day']);
  expect(units.map(activeColumnLabel)).toEqual(['Active hours', 'Active 3h blocks', 'Active days']);
});
