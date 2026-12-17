// Range keys of the admin page, the ?range= URL parameter, and range-dependent wording.

import type { BucketUnit, StatsBucket, StatsRange } from './statsTypes';

export const STATS_RANGES: readonly StatsRange[] = ['1d', '3d', '7d', '30d', '90d'];

const DEFAULT_RANGE = '7d';

const BUCKET_UNIT_TEXT: Record<BucketUnit, string> = {
  hour: 'hour',
  '3h': '3 hours',
  day: 'day',
};

const ACTIVE_COLUMN_LABEL: Record<BucketUnit, string> = {
  hour: 'Active hours',
  '3h': 'Active 3h blocks',
  day: 'Active days',
};

const HOURS_WINDOW_TEXT: Partial<Record<StatsRange, number>> = {
  '1d': 24,
  '3d': 72,
};

/** The raw `range` value from a location.search string, or '7d' when the parameter is absent. */
export const rangeFromSearch = (search: string): string =>
  new URLSearchParams(search).get('range') ?? DEFAULT_RANGE;

export const bucketUnitText = (bucket: BucketUnit): string => BUCKET_UNIT_TEXT[bucket];

export const activeColumnLabel = (bucket: BucketUnit): string => ACTIVE_COLUMN_LABEL[bucket];

/** Describes the time window a range covers: a rolling hour span for 1d and 3d, otherwise the first and last bucket labels. */
export const rangeWindowText = (range: StatsRange, buckets: StatsBucket[], now: number): string => {
  const hours = HOURS_WINDOW_TEXT[range];
  const utcClock = new Date(now).toISOString().slice(11, 16);
  if (hours !== undefined) return `last ${hours} hours, to ${utcClock} UTC`;

  const first = buckets[0];
  const last = buckets[buckets.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error(`range ${range} has no buckets to name its window`);
  }
  return `${first.label} → ${last.label} UTC`;
};
