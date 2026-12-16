// Progress screen figures from stored attempts; no DOM.
import type { StoredAttempt } from './history';

export const MOST_MISSED_MIN_ANSWERS = 5;
export const MOST_MISSED_ROWS = 10;
export const SPARKLINE_DAYS = 14;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const TYPED_INSTEAD_ROWS = 3;

/** Local calendar day, 'YYYY-MM-DD'. */
export function localDay(at: number): string {
  const d = new Date(at);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** 'YYYY-MM-DD' -> 'DEC 03'. */
export function dayLabel(day: string): string {
  const parts = day.split('-');
  const month = MONTHS[Number(parts[1]) - 1]!;
  return `${month} ${parts[2]!}`;
}

export interface DayProgress {
  day: string;
  answers: number;
  accuracy: number;
  medianLatency: number | null;
}

/** Per-day answer figures, newest day first. Hinted attempts are left out. */
export function progressByDay(attempts: StoredAttempt[]): DayProgress[] {
  const byDay = groupBy(unhinted(attempts), (a) => localDay(a.at));
  return [...byDay.keys()]
    .sort((x, y) => (x < y ? 1 : x > y ? -1 : 0))
    .map((day) => {
      const answers = byDay.get(day)!;
      const correct = answers.filter((a) => a.correct);
      return {
        day,
        answers: answers.length,
        accuracy: correct.length / answers.length,
        medianLatency: median(latencies(correct)),
      };
    });
}

export interface CharacterProgress {
  char: string;
  firstDay: string;
  /** Accuracy on each entry of `CharacterProgressTable.days`, or null when unanswered that day. */
  daily: (number | null)[];
  /** Accuracy on the last day with an answer. */
  now: number;
  /** Percentage points from the first to the last non-null daily value, or null with fewer than two. */
  change: number | null;
}

export interface CharacterProgressTable {
  /** The last SPARKLINE_DAYS days on which any answer was given, oldest first. */
  days: string[];
  rows: CharacterProgress[];
}

/** Per-character accuracy over the sparkline window. Hinted attempts are left out. */
export function progressByCharacter(attempts: StoredAttempt[]): CharacterProgressTable {
  const plays = unhinted(attempts);
  const days = [...new Set(plays.map((a) => localDay(a.at)))].sort().slice(-SPARKLINE_DAYS);
  const inWindow = new Set(days);

  const rows: CharacterProgress[] = [];
  for (const [char, answers] of groupBy(plays, (a) => a.expected)) {
    if (!answers.some((a) => inWindow.has(localDay(a.at)))) continue;

    const firstDay = answers.map((a) => localDay(a.at)).sort()[0]!;
    const byDay = groupBy(answers, (a) => localDay(a.at));
    const daily = days.map((day) => {
      const onDay = byDay.get(day);
      return onDay ? accuracy(onDay) : null;
    });
    const known = daily.filter((x): x is number => x !== null);
    const now = known[known.length - 1]!;
    const change = known.length >= 2 ? Math.round((now - known[0]!) * 100) : null;
    rows.push({ char, firstDay, daily, now, change });
  }

  rows.sort((x, y) => (x.firstDay < y.firstDay ? -1 : x.firstDay > y.firstDay ? 1 : x.char.localeCompare(y.char)));
  return { days, rows };
}

export interface MissedCharacter {
  char: string;
  misses: number;
  answers: number;
  missRate: number;
  typedInstead: { typed: string; count: number }[];
}

/** Characters with the highest miss rate among those answered enough times. Hinted attempts are left out. */
export function mostMissed(attempts: StoredAttempt[]): MissedCharacter[] {
  const rows: MissedCharacter[] = [];
  for (const [char, answers] of groupBy(unhinted(attempts), (a) => a.expected)) {
    const misses = answers.filter((a) => !a.correct);
    if (answers.length < MOST_MISSED_MIN_ANSWERS || misses.length < 1) continue;
    rows.push({
      char,
      misses: misses.length,
      answers: answers.length,
      missRate: misses.length / answers.length,
      typedInstead: typedCounts(misses),
    });
  }
  rows.sort(
    (x, y) => y.missRate - x.missRate || y.misses - x.misses || x.char.localeCompare(y.char),
  );
  return rows.slice(0, MOST_MISSED_ROWS);
}

function unhinted(attempts: StoredAttempt[]): StoredAttempt[] {
  return attempts.filter((a) => !a.hinted);
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = groups.get(k);
    if (list) list.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

function accuracy(answers: StoredAttempt[]): number {
  return answers.filter((a) => a.correct).length / answers.length;
}

function latencies(answers: StoredAttempt[]): number[] {
  return answers.map((a) => a.latency).filter((l): l is number => l !== null);
}

function typedCounts(misses: StoredAttempt[]): { typed: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const a of misses) counts.set(a.typed, (counts.get(a.typed) ?? 0) + 1);
  return [...counts]
    .map(([typed, count]) => ({ typed, count }))
    .sort((x, y) => y.count - x.count || x.typed.localeCompare(y.typed))
    .slice(0, TYPED_INSTEAD_ROWS);
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
