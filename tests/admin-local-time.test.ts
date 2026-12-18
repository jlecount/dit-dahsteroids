import { describe, expect, it } from 'vitest';
import {
  BROWSER_TIME_ZONE,
  clockText,
  dateText,
  dateTimeText,
  hourText,
  localDaysBetween,
  monthDayHourText,
  monthDayText,
  zoneAbbreviationText,
} from '../src/admin/localTime';

const LA = 'America/Los_Angeles';

describe('clockText', () => {
  it('formats the local clock time with a 12-hour clock and AM/PM', () => {
    expect(clockText(Date.UTC(2026, 11, 18, 22, 5), LA)).toBe('2:05 PM');
    expect(clockText(Date.UTC(2026, 11, 18, 8, 0), LA)).toBe('12:00 AM');
  });
});

describe('hourText', () => {
  it('formats the local hour with AM/PM and no minutes', () => {
    expect(hourText(Date.UTC(2026, 11, 18, 22, 5), LA)).toBe('2 PM');
    expect(hourText(Date.UTC(2026, 11, 18, 9, 30), 'Asia/Kolkata')).toBe('3 PM');
  });

  it('labels both instants of the repeated 1 AM on the fall-back day', () => {
    expect(hourText(Date.UTC(2026, 10, 1, 8), LA)).toBe('1 AM');
    expect(hourText(Date.UTC(2026, 10, 1, 9), LA)).toBe('1 AM');
  });
});

describe('dateTimeText', () => {
  it('formats date, clock time, and zone abbreviation', () => {
    expect(dateTimeText(Date.UTC(2026, 11, 18, 22, 5), LA)).toBe('2026-12-18 2:05 PM PST');
    expect(dateTimeText(Date.UTC(2026, 0, 5, 3, 7), 'UTC')).toBe('2026-01-05 3:07 AM UTC');
  });
});

describe('monthDayText', () => {
  it('formats the short month name and day of month', () => {
    expect(monthDayText(Date.UTC(2026, 11, 18, 22, 5), LA)).toBe('Dec 18');
  });
});

describe('monthDayHourText', () => {
  it('formats the short month, day, and hour', () => {
    expect(monthDayHourText(Date.UTC(2026, 11, 17, 23), LA)).toBe('Dec 17 3 PM');
  });
});

describe('dateText', () => {
  it('formats the local calendar date as YYYY-MM-DD', () => {
    expect(dateText(Date.UTC(2026, 11, 18, 7, 59), LA)).toBe('2026-12-17');
  });
});

describe('zoneAbbreviationText', () => {
  it('formats the zone abbreviation in effect at the instant', () => {
    expect(zoneAbbreviationText(Date.UTC(2026, 11, 18, 22, 5), LA)).toBe('PST');
  });
});

describe('localDaysBetween', () => {
  it('counts calendar dates rather than elapsed hours', () => {
    // 11:59 PM Dec 17 and 12:01 AM Dec 18 local time: one calendar day apart
    expect(localDaysBetween(Date.UTC(2026, 11, 18, 7, 59), Date.UTC(2026, 11, 18, 8, 1), LA)).toBe(1);
  });

  it('returns one across a 25-hour fall-back day', () => {
    expect(localDaysBetween(Date.UTC(2026, 10, 1, 7, 30), Date.UTC(2026, 10, 2, 8, 30), LA)).toBe(1);
  });
});

describe('BROWSER_TIME_ZONE', () => {
  it('is an IANA zone the formatters accept', () => {
    expect(typeof BROWSER_TIME_ZONE).toBe('string');
    expect(() => clockText(0, BROWSER_TIME_ZONE)).not.toThrow();
  });
});
