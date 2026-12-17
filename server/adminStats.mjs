// Read-only statistics over the games table for the /admin page.
// Owns the definitions of started, finished, quit, abandoned, playing-now, unique IPs, countries and settings
// as written in the build spec (section 5). Does not write to the database.

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;
const WPM_BUCKET = 5;

/** The UTC dates 'YYYY-MM-DD' of the last 30 days, oldest first, ending with the UTC day of `now`. */
function utcDays(now) {
  const todayStart = Math.floor(now / DAY_MS) * DAY_MS;
  return Array.from({ length: WINDOW_DAYS }, (_, i) => new Date(todayStart - (WINDOW_DAYS - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

/** Maps each day to the value a per-day query returned for it, or 0 when the day had no rows. */
function series(days, rowsByDay, field) {
  return days.map((day) => rowsByDay.get(day)?.[field] ?? 0);
}

/**
 * Statistics for the admin page at server time `now`.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ now: number, abandonedAfterMs: number, activeWithinMs: number }} times
 */
export function adminStats(db, { now, abandonedAfterMs, activeWithinMs }) {
  const days = utcDays(now);
  const windowStart = Date.parse(`${days[0]}T00:00:00Z`);
  const windowEnd = windowStart + WINDOW_DAYS * DAY_MS;
  const inWindow = [windowStart, windowEnd];
  const dayOf = "strftime('%Y-%m-%d', played_at / 1000, 'unixepoch')";

  const playingNow = db.prepare(`SELECT COUNT(*) AS n FROM games
    WHERE state = 'playing' AND last_chunk_at >= ?`).get(now - activeWithinMs).n;

  const perDay = db.prepare(`SELECT ${dayOf} AS day,
      COUNT(*) AS started,
      SUM(state = 'finished') AS finished,
      SUM(state = 'quit') AS quit,
      SUM(state = 'playing' AND last_chunk_at < ?) AS abandoned,
      COUNT(DISTINCT ip) AS uniqueIps
    FROM games WHERE played_at >= ? AND played_at < ?
    GROUP BY day`).all(now - abandonedAfterMs, ...inWindow);
  const rowsByDay = new Map(perDay.map((row) => [row.day, row]));

  const countries = db.prepare(`SELECT COALESCE(country, 'unknown') AS country, COUNT(DISTINCT ip) AS uniqueIps
    FROM games WHERE played_at >= ? AND played_at < ?
    GROUP BY COALESCE(country, 'unknown')
    ORDER BY uniqueIps DESC, country ASC`).all(...inWindow);

  const settingsWhere = "state IN ('finished', 'quit') AND played_at >= ? AND played_at < ?";
  const countBy = (expression) => Object.fromEntries(db.prepare(`SELECT ${expression} AS key, COUNT(*) AS n
    FROM games WHERE ${settingsWhere} GROUP BY key`).all(...inWindow).map((row) => [row.key, row.n]));
  const progressive = db.prepare(`SELECT
      COALESCE(SUM(progressive = 1), 0) AS 'on',
      COALESCE(SUM(progressive = 0), 0) AS 'off',
      COALESCE(SUM(progressive IS NULL), 0) AS 'unknown'
    FROM games WHERE ${settingsWhere}`).get(...inWindow);
  const hints = db.prepare(`SELECT
      COALESCE(SUM(hints > 0), 0) AS used,
      COALESCE(SUM(hints IS NULL OR hints = 0), 0) AS none
    FROM games WHERE ${settingsWhere}`).get(...inWindow);
  // Integer division truncates toward zero, which is the floor for the non-negative WPM values the scoring produces.
  const wpm = db.prepare(`SELECT CAST(wpm / ${WPM_BUCKET} AS INTEGER) * ${WPM_BUCKET} AS from_wpm, COUNT(*) AS count
    FROM games WHERE ${settingsWhere} AND wpm IS NOT NULL
    GROUP BY from_wpm ORDER BY from_wpm ASC`).all(...inWindow).map((row) => ({ from: row.from_wpm, count: row.count }));

  return {
    days,
    playingNow,
    gamesPerDay: {
      started: series(days, rowsByDay, 'started'),
      finished: series(days, rowsByDay, 'finished'),
      quit: series(days, rowsByDay, 'quit'),
      abandoned: series(days, rowsByDay, 'abandoned'),
    },
    uniqueIpsPerDay: series(days, rowsByDay, 'uniqueIps'),
    countries: countries.map((row) => ({ country: row.country, uniqueIps: row.uniqueIps })),
    settings: {
      mode: countBy("COALESCE(mode, 'unknown')"),
      difficulty: countBy("COALESCE(difficulty, 'unknown')"),
      progressive: { on: progressive.on, off: progressive.off, unknown: progressive.unknown },
      hints: { used: hints.used, none: hints.none },
      wpm,
    },
  };
}
