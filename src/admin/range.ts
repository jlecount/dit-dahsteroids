// Range keys of the admin page, the ?range= URL parameter, and range-dependent wording.

import { clockText, monthDayText, zoneAbbreviationText } from './localTime';
import type { BucketUnit, StatsBucket, StatsRange } from './statsTypes';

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

/**
 * Describes the time window a range covers, in `timeZone`: a rolling hour span ending at the current clock time for
 * 1d and 3d, otherwise the local dates of the first and last bucket.
 */
export const rangeWindowText = (range: StatsRange, buckets: StatsBucket[], now: number, timeZone: string): string => {
  const hours = HOURS_WINDOW_TEXT[range];
  if (hours !== undefined) {
    return `last ${hours} hours, to ${clockText(now, timeZone)} ${zoneAbbreviationText(now, timeZone)}`;
  }

  const first = buckets[0];
  const last = buckets[buckets.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error(`range ${range} has no buckets to name its window`);
  }
  return `${monthDayText(first.start, timeZone)} → ${monthDayText(last.start, timeZone)}`;
};
