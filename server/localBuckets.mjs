// Wall-clock bucket boundaries for the admin stats, in a request's IANA time zone.
// Owns time zone validation, the conversion between wall-clock readings and UTC instants, and the rule for where hour, 3-hour and day buckets start.
// Does not read or write the database.

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const THREE_HOURS_MS = 3 * HOUR_MS;

/**
 * True when `timeZone` is a non-empty string that Intl accepts as a time zone name.
 * @param {unknown} timeZone
 * @returns {boolean}
 */
export function isTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || timeZone === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const wallFormatterByZone = new Map();

/** @param {string} timeZone @returns {Intl.DateTimeFormat} */
function wallFormatter(timeZone) {
  if (!wallFormatterByZone.has(timeZone)) {
    wallFormatterByZone.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }));
  }
  return wallFormatterByZone.get(timeZone);
}

/**
 * The wall-clock reading of `instant` in `timeZone`, as the UTC milliseconds whose UTC fields equal that reading.
 * Fractional seconds are dropped, as Intl drops them.
 * @param {number} instant
 * @param {string} timeZone
 * @returns {number}
 */
function wallClockMs(instant, timeZone) {
  const parts = Object.fromEntries(wallFormatter(timeZone).formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/**
 * UTC offset of `timeZone` at `instant`, in milliseconds: the wall-clock reading minus the instant.
 * @param {number} instant
 * @param {string} timeZone
 * @returns {number}
 */
function offsetAt(instant, timeZone) {
  return wallClockMs(instant, timeZone) - Math.floor(instant / SECOND_MS) * SECOND_MS;
}

/**
 * The UTC instant at which `timeZone`'s wall clock reads `wallMs`. Where the reading occurs twice (fall-back), the
 * earlier instant is returned. Where it never occurs (spring-forward gap), the instant after the gap is returned,
 * computed with the offset in force before the transition.
 * @param {number} wallMs wall-clock reading as UTC milliseconds
 * @param {string} timeZone
 * @returns {number}
 */
function wallToInstant(wallMs, timeZone) {
  // Offsets one day either side of the reading bracket any single transition.
  const offsetBefore = offsetAt(wallMs - 24 * HOUR_MS, timeZone);
  const offsetAfter = offsetAt(wallMs + 24 * HOUR_MS, timeZone);
  const candidates = [wallMs - offsetBefore, wallMs - offsetAfter].sort((a, b) => a - b);
  const matching = candidates.find((instant) => wallClockMs(instant, timeZone) === wallMs);
  return matching ?? wallMs - offsetBefore;
}

/**
 * Returns a function from a count of wall-clock buckets back from the bucket containing `localNow` to that bucket's
 * wall-clock start. Zero is the current bucket; -1 is the bucket after it.
 * @param {'3h' | 'day'} bucket
 * @param {Date} localNow the wall-clock reading as a Date in UTC fields
 * @returns {(stepsBack: number) => number}
 */
function wallBucketStart(bucket, localNow) {
  const year = localNow.getUTCFullYear();
  const month = localNow.getUTCMonth();
  const day = localNow.getUTCDate();
  if (bucket === 'day') return (stepsBack) => Date.UTC(year, month, day - stepsBack);
  if (bucket === '3h') {
    const currentMark = Date.UTC(year, month, day, Math.floor(localNow.getUTCHours() / 3) * 3);
    return (stepsBack) => currentMark - stepsBack * THREE_HOURS_MS;
  }
  throw new Error(`unknown wall-clock bucket: ${bucket}`);
}

/**
 * Start instants of the `count` buckets ending with the one that contains `now`, oldest first, and the end instant of
 * the last bucket (the start of the bucket after it).
 *
 * `hour` buckets are real 60-minute spans aligned to the local hour, so a fall-back day repeats a local hour and a
 * spring-forward day skips one. `3h` buckets start at local 3-hour marks from midnight and `day` buckets at local
 * midnight, so their length follows the wall clock (a spring-forward day is 23 hours long).
 * @param {'hour' | '3h' | 'day'} bucket
 * @param {number} count
 * @param {number} now UTC milliseconds
 * @param {string} timeZone
 * @returns {{ starts: number[], end: number }}
 */
export function localBucketStarts(bucket, count, now, timeZone) {
  const localNow = new Date(wallClockMs(now, timeZone));
  if (bucket === 'hour') {
    const sinceLocalHour = localNow.getUTCMinutes() * MINUTE_MS + localNow.getUTCSeconds() * SECOND_MS + (now % SECOND_MS);
    const lastStart = now - sinceLocalHour;
    const starts = Array.from({ length: count }, (_, i) => lastStart - (count - 1 - i) * HOUR_MS);
    return { starts, end: lastStart + HOUR_MS };
  }
  const wallStartAt = wallBucketStart(bucket, localNow);
  const starts = Array.from({ length: count }, (_, i) => wallToInstant(wallStartAt(count - 1 - i), timeZone));
  return { starts, end: wallToInstant(wallStartAt(-1), timeZone) };
}
