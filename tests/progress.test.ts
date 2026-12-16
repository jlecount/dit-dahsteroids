import { describe, expect, it } from 'vitest';
import type { StoredAttempt } from '../src/training/history';
import {
  MOST_MISSED_MIN_ANSWERS,
  MOST_MISSED_ROWS,
  SPARKLINE_DAYS,
  dayLabel,
  localDay,
  mostMissed,
  progressByCharacter,
  progressByDay,
} from '../src/training/progress';

const stored = (expected: string, correct: boolean, at: number, over: Partial<StoredAttempt> = {}): StoredAttempt => ({
  time: 0,
  asteroidId: 1,
  expected,
  typed: correct ? expected : 'X',
  correct,
  latency: 1,
  early: false,
  heard: 1,
  hinted: false,
  sessionId: 's1',
  at,
  mode: 'receive',
  wpm: 25,
  ...over,
});

const dec = (day: number, hour = 10, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

describe('localDay and dayLabel', () => {
  it('formats local calendar days and round-trips a local timestamp', () => {
    expect(localDay(dec(3, 23, 59))).toBe('2026-12-03');
    expect(localDay(new Date(2026, 0, 9, 12).getTime())).toBe('2026-01-09');
  });

  it('labels days in the fixed English month form', () => {
    expect(dayLabel('2026-12-03')).toBe('DEC 03');
    expect(dayLabel('2026-01-20')).toBe('JAN 20');
  });
});

describe('progressByDay', () => {
  it('groups by local day, newest first, with answers, accuracy and median latency', () => {
    const rows = progressByDay([
      stored('K', true, dec(3), { latency: 0.8 }),
      stored('K', true, dec(3, 11), { latency: 1.0 }),
      stored('M', true, dec(3, 12), { latency: 0.6 }),
      stored('M', false, dec(3, 13), { latency: 5 }),
      stored('K', true, dec(4), { latency: 0.5 }),
    ]);
    expect(rows).toEqual([
      { day: '2026-12-04', answers: 1, accuracy: 1, medianLatency: 0.5 },
      { day: '2026-12-03', answers: 4, accuracy: 0.75, medianLatency: 0.8 },
    ]);
  });

  it('places answers on either side of local midnight on different days', () => {
    const rows = progressByDay([stored('K', true, dec(3, 23, 59)), stored('K', true, dec(4, 0, 1))]);
    expect(rows.map((r) => r.day)).toEqual(['2026-12-04', '2026-12-03']);
  });

  it('leaves out hinted attempts and counts records with no hinted field', () => {
    const legacy = stored('K', true, dec(3));
    delete (legacy as Partial<StoredAttempt>).hinted;
    const rows = progressByDay([
      stored('K', true, dec(3), { hinted: true }),
      stored('K', false, dec(3)),
      legacy,
    ]);
    expect(rows).toEqual([{ day: '2026-12-03', answers: 2, accuracy: 0.5, medianLatency: 1 }]);
  });

  it('reports a null median latency when a day has no correct answers', () => {
    const rows = progressByDay([stored('K', false, dec(3), { latency: 2 })]);
    expect(rows[0]!.medianLatency).toBeNull();
  });
});

describe('progressByCharacter', () => {
  it('leaves a character answered first on the second day with a null leading daily value', () => {
    const table = progressByCharacter([stored('K', true, dec(1)), stored('K', true, dec(2)), stored('M', true, dec(2))]);
    expect(table.days).toEqual(['2026-12-01', '2026-12-02']);
    const m = table.rows.find((r) => r.char === 'M')!;
    expect(m.daily[0]).toBeNull();
    expect(m.firstDay).toBe('2026-12-02');
    expect(m.change).toBeNull();
  });

  it('computes now and change in percentage points from first to last non-null day', () => {
    const table = progressByCharacter([
      stored('K', true, dec(1)),
      stored('K', false, dec(1)),
      stored('K', true, dec(2)),
      stored('K', true, dec(2)),
      stored('K', true, dec(2)),
      stored('K', false, dec(2)),
    ]);
    const k = table.rows[0]!;
    expect(k.daily).toEqual([0.5, 0.75]);
    expect(k.now).toBe(0.75);
    expect(k.change).toBe(25);
  });

  it('shows only the last SPARKLINE_DAYS play days and keeps firstDay from all history', () => {
    const attempts: StoredAttempt[] = [];
    for (let day = 1; day <= 16; day++) attempts.push(stored('M', true, dec(day)));
    attempts.push(stored('K', true, dec(1)));
    attempts.push(stored('H', true, dec(16)), stored('H', true, dec(2)));
    const table = progressByCharacter(attempts);

    expect(SPARKLINE_DAYS).toBe(14);
    expect(table.days.length).toBe(14);
    expect(table.days[0]).toBe('2026-12-03');
    expect(table.days[13]).toBe('2026-12-16');
    expect(table.rows.find((r) => r.char === 'K')).toBeUndefined();
    const h = table.rows.find((r) => r.char === 'H')!;
    expect(h.firstDay).toBe('2026-12-02');
    expect(h.daily.length).toBe(14);
  });

  it('leaves hinted attempts out of the day window', () => {
    const table = progressByCharacter([stored('K', true, dec(1)), stored('K', true, dec(2), { hinted: true })]);
    expect(table.days).toEqual(['2026-12-01']);
  });
});

describe('mostMissed', () => {
  it('excludes a character with 4 answers and includes one with 5', () => {
    const four = [1, 2, 3, 4].map((i) => stored('Q', false, dec(1, i)));
    expect(mostMissed(four)).toEqual([]);
    const five = [...four, stored('Q', true, dec(1, 5))];
    expect(mostMissed(five).map((r) => r.char)).toEqual(['Q']);
    expect(MOST_MISSED_MIN_ANSWERS).toBe(5);
  });

  it('excludes a character with no misses', () => {
    const attempts = [1, 2, 3, 4, 5].map((i) => stored('Z', true, dec(1, i)));
    expect(mostMissed(attempts)).toEqual([]);
  });

  it('sorts by miss rate, then by misses', () => {
    const a = [1, 2, 3, 4, 5].map((i) => stored('A', i > 2, dec(1, i)));
    const b = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => stored('B', i > 4, dec(1, i)));
    const c = [1, 2, 3, 4, 5].map((i) => stored('C', i > 1, dec(1, i)));
    const rows = mostMissed([...a, ...b, ...c]);
    expect(rows.map((r) => [r.char, r.misses, r.missRate])).toEqual([
      ['B', 4, 0.4],
      ['A', 2, 0.4],
      ['C', 1, 0.2],
    ]);
  });

  it('lists at most MOST_MISSED_ROWS characters', () => {
    const attempts: StoredAttempt[] = [];
    for (let i = 0; i < MOST_MISSED_ROWS + 2; i++) {
      const ch = String.fromCharCode(65 + i);
      for (let j = 1; j <= 5; j++) attempts.push(stored(ch, j > 1, dec(1, j)));
    }
    expect(mostMissed(attempts).length).toBe(MOST_MISSED_ROWS);
  });

  it('counts typed-instead characters over the misses, most frequent first, at most three', () => {
    const attempts = [
      stored('K', false, dec(1, 1), { typed: 'H' }),
      stored('K', false, dec(1, 2), { typed: 'I' }),
      stored('K', false, dec(1, 3), { typed: 'H' }),
      stored('K', true, dec(1, 4)),
      stored('K', true, dec(1, 5)),
    ];
    expect(mostMissed(attempts)[0]!.typedInstead).toEqual([
      { typed: 'H', count: 2 },
      { typed: 'I', count: 1 },
    ]);
  });
});
