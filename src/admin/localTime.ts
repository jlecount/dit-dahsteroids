// Formats admin page timestamps in a given IANA time zone, as browser-side text.
// Output is assembled from formatToParts values, so it does not depend on the ICU spacing before AM/PM.

type PartType = Intl.DateTimeFormatPartTypes;
type FormattedParts = Partial<Record<PartType, string>>;

/** The zone the browser reports, used as the display zone when the user has not chosen one. */
export const BROWSER_TIME_ZONE: string = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Returns the parts of the en-US formatting of `time` in `timeZone`, keyed by part type. */
const partsOf = (time: number, timeZone: string, options: Intl.DateTimeFormatOptions): FormattedParts => {
  const parts = new Intl.DateTimeFormat('en-US', { ...options, timeZone }).formatToParts(time);
  const result: FormattedParts = {};
  for (const part of parts) result[part.type] = part.value;
  return result;
};

/** Returns the value of a required part, throwing when the formatter did not produce it. */
const requirePart = (parts: FormattedParts, type: PartType): string => {
  const value = parts[type];
  if (value === undefined) throw new Error(`Intl formatter produced no "${type}" part`);
  return value;
};

const CLOCK_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h12',
};

const HOUR_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: 'numeric',
  hourCycle: 'h12',
};

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
};

const MONTH_DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
};

const ZONE_OPTIONS: Intl.DateTimeFormatOptions = {
  timeZoneName: 'short',
};

/** The local clock time with minutes and AM/PM, such as `2:05 PM`. */
export const clockText = (time: number, timeZone: string): string => {
  const parts = partsOf(time, timeZone, CLOCK_OPTIONS);
  return `${requirePart(parts, 'hour')}:${requirePart(parts, 'minute')} ${requirePart(parts, 'dayPeriod')}`;
};

/** The local hour with AM/PM and no minutes, such as `2 PM`. */
export const hourText = (time: number, timeZone: string): string => {
  const parts = partsOf(time, timeZone, HOUR_OPTIONS);
  return `${requirePart(parts, 'hour')} ${requirePart(parts, 'dayPeriod')}`;
};

/** The local calendar date as `YYYY-MM-DD`, such as `2026-12-18`. */
export const dateText = (time: number, timeZone: string): string => {
  const parts = partsOf(time, timeZone, DATE_OPTIONS);
  return `${requirePart(parts, 'year')}-${requirePart(parts, 'month')}-${requirePart(parts, 'day')}`;
};

/** The local date, clock time, and zone abbreviation, such as `2026-12-18 2:05 PM PST`. */
export const dateTimeText = (time: number, timeZone: string): string =>
  `${dateText(time, timeZone)} ${clockText(time, timeZone)} ${zoneAbbreviationText(time, timeZone)}`;

/** The local short month name and day of month, such as `Dec 18`. */
export const monthDayText = (time: number, timeZone: string): string => {
  const parts = partsOf(time, timeZone, MONTH_DAY_OPTIONS);
  return `${requirePart(parts, 'month')} ${requirePart(parts, 'day')}`;
};

/** The local short month, day of month, and hour, such as `Dec 17 3 PM`. */
export const monthDayHourText = (time: number, timeZone: string): string =>
  `${monthDayText(time, timeZone)} ${hourText(time, timeZone)}`;

/** The zone abbreviation in effect at the instant, such as `PST`. */
export const zoneAbbreviationText = (time: number, timeZone: string): string =>
  requirePart(partsOf(time, timeZone, ZONE_OPTIONS), 'timeZoneName');

const MILLISECONDS_PER_DAY = 86_400_000;

/** The number of local calendar dates from `earlier` to `later`, counting by date rather than elapsed hours. */
export const localDaysBetween = (earlier: number, later: number, timeZone: string): number =>
  (localDayNumber(later, timeZone) - localDayNumber(earlier, timeZone));

/** The local calendar date of `time` as a day count from the Unix epoch, independent of the host zone. */
const localDayNumber = (time: number, timeZone: string): number => {
  const parts = partsOf(time, timeZone, DATE_OPTIONS);
  const year = Number(requirePart(parts, 'year'));
  const month = Number(requirePart(parts, 'month'));
  const day = Number(requirePart(parts, 'day'));
  return Date.UTC(year, month - 1, day) / MILLISECONDS_PER_DAY;
};
