// Read-only statistics over the games table for the /admin page.
// Owns the definitions of started, finished, abandoned, playing-now, paused-now, the live timeline, unique IPs, countries and settings
// as written in the build spec (section 5), and the time ranges the page can request with their bucket layout.
// Bucket boundaries and "today" follow the request's time zone (see localBuckets.mjs).
// Does not write to the database.
import { ACTIVE_WITHIN_MS, countActiveGames } from './maintenance.mjs';
import { localBucketStarts } from './localBuckets.mjs';

const WPM_BUCKET = 5;
export const LIVE_TIMELINE_MS = 3_600_000;

/**
 * Time ranges accepted by the stats API. Each range is a window of `count` buckets of the `bucket` unit ('hour', '3h'
 * or 'day'), ending with the bucket that contains the request time. Bucket boundaries follow the wall clock of the
 * request's time zone.
 */
export const STATS_RANGES = {
  '1d': { bucket: 'hour', count: 24 },
  '3d': { bucket: '3h', count: 24 },
  '7d': { bucket: 'day', count: 7 },
  '30d': { bucket: 'day', count: 30 },
  '90d': { bucket: 'day', count: 90 },
};

/**
 * A common table expression with one row per bucket, `(i, s, e)`: the bucket index, its start and its end. Joining
 * games on `played_at >= s AND played_at < e` assigns each game to its bucket.
 * @param {number[]} starts
 * @param {number} end
 * @returns {{ sql: string, params: number[] }}
 */
function bucketEdgeTable(starts, end) {
  const edges = starts.map((s, i) => ({ i, s, e: i + 1 < starts.length ? starts[i + 1] : end }));
  return {
    sql: `WITH bucket_edges(i, s, e) AS (VALUES ${edges.map(() => '(?, ?, ?)').join(', ')})`,
    params: edges.flatMap(({ i, s, e }) => [i, s, e]),
  };
}

/** Maps each bucket index to the value a per-bucket query returned for it, or 0 when the bucket had no rows. */
function series(count, rowsByIndex, field) {
  return Array.from({ length: count }, (_, i) => rowsByIndex.get(i)?.[field] ?? 0);
}

/**
 * For each named player in `inWindow = [start, end)`, the distinct non-null values of `column` with the number of
 * games for each, most games first and ties by value ascending. `column` is one of the fixed names the callers pass.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {'ip' | 'country'} column
 * @param {number[]} inWindow
 * @returns {Map<string, { value: string, games: number }[]>}
 */
function groupedCounts(db, column, inWindow) {
  const rows = db.prepare(`SELECT name, ${column} AS value, COUNT(*) AS games FROM games
    WHERE played_at >= ? AND played_at < ? AND name <> '' AND ${column} IS NOT NULL
    GROUP BY name, value ORDER BY name, games DESC, value ASC`).all(...inWindow);
  const valuesByName = new Map();
  for (const { name, value, games } of rows) {
    if (!valuesByName.has(name)) valuesByName.set(name, []);
    valuesByName.get(name).push({ value, games });
  }
  return valuesByName;
}

/**
 * Per-callsign figures for the players panel over the buckets in `edges`, one entry per non-empty name that
 * played in the window, sorted by name ascending. `registered` is true when a users row has that name as its username;
 * `emailUnconfirmed` is true when that account holds a pending address and no confirmed one.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ edges: { sql: string, params: number[] }, inWindow: number[], count: number, windowStart: number }} window
 */
function playerRows(db, { edges, inWindow, count, windowStart }) {
  const accountsByName = new Map(db.prepare('SELECT username, email, pending_email FROM users').all().map((row) => [row.username, row]));
  const perBucketRows = db.prepare(`${edges.sql}
    SELECT g.name AS name, b.i AS bucket, COUNT(*) AS games, COALESCE(SUM(g.duration_seconds), 0) AS seconds
    FROM bucket_edges b JOIN games g ON g.played_at >= b.s AND g.played_at < b.e
    WHERE g.name IS NOT NULL AND g.name <> ''
    GROUP BY g.name, b.i`).all(...edges.params);

  const activeNamesSql = "SELECT DISTINCT name FROM games WHERE played_at >= ? AND played_at < ? AND name <> ''";
  const allTimeByName = new Map(db.prepare(`SELECT name, COUNT(*) AS gamesAll, MIN(played_at) AS firstSeen, MAX(played_at) AS lastSeen
    FROM games WHERE name IN (${activeNamesSql}) GROUP BY name`).all(...inWindow).map((row) => [row.name, row]));

  // A single MAX() with bare columns takes each bare value from the row holding that maximum. When several games
  // share a name's latest played_at, the country comes from one of them, and SQLite does not define which.
  const countryByName = new Map(db.prepare(`SELECT name, country, MAX(played_at) AS lastPlayedAt FROM games
    WHERE name IN (${activeNamesSql}) GROUP BY name`)
    .all(...inWindow).map((row) => [row.name, row.country]));

  const ipsByName = groupedCounts(db, 'ip', inWindow);
  const countriesByName = groupedCounts(db, 'country', inWindow);

  const playerByName = new Map();
  for (const row of perBucketRows) {
    if (!playerByName.has(row.name)) playerByName.set(row.name, { perBucket: new Array(count).fill(0), seconds: 0 });
    const player = playerByName.get(row.name);
    player.perBucket[row.bucket] = row.games;
    player.seconds += row.seconds;
  }

  return [...playerByName.entries()]
    .map(([name, { perBucket, seconds }]) => {
      const allTime = allTimeByName.get(name);
      const games = perBucket.reduce((sum, n) => sum + n, 0);
      return {
        name,
        perBucket,
        activeBuckets: perBucket.filter((n) => n > 0).length,
        games,
        gamesAll: allTime.gamesAll,
        firstSeen: allTime.firstSeen,
        lastSeen: allTime.lastSeen,
        secondsPlayed: Math.round(seconds),
        country: countryByName.get(name) ?? null,
        isNew: allTime.firstSeen >= windowStart,
        registered: accountsByName.has(name),
        emailUnconfirmed: accountsByName.get(name)?.email === null && accountsByName.get(name)?.pending_email !== null,
        ips: (ipsByName.get(name) ?? []).map(({ value, games: count }) => ({ ip: value, games: count })),
        countries: (countriesByName.get(name) ?? []).map(({ value, games: count }) => ({ country: value, games: count })),
      };
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * Status of a game in the live roster at `now`, from its games row. `finished` is the stored ended state.
 * A playing game is `abandoned` past `abandonedAfterMs` without a chunk, `silent` past ACTIVE_WITHIN_MS, and otherwise
 * `playing` when its paused column is 0 and `paused` when it is 1 or NULL. Any other state throws, as does a playing
 * game without a finite lastChunkAt.
 * @param {{ gameId: string, state: string, lastChunkAt: number | null, gamePaused: number | null }} game
 * @param {number} now
 * @param {number} abandonedAfterMs
 * @returns {'playing' | 'paused' | 'silent' | 'abandoned' | 'finished'}
 */
function liveStatus({ gameId, state, lastChunkAt, gamePaused }, now, abandonedAfterMs) {
  if (state === 'finished') return 'finished';
  if (state !== 'playing') throw new Error(`unknown game state: ${state}`);
  if (!Number.isFinite(lastChunkAt)) throw new Error(`playing game ${gameId} has no last_chunk_at`);
  const sinceLastChunk = now - lastChunkAt;
  if (sinceLastChunk > abandonedAfterMs) return 'abandoned';
  if (sinceLastChunk > ACTIVE_WITHIN_MS) return 'silent';
  // Transitional: a NULL paused column counts as paused, as in countActiveGames.
  return gamePaused === 0 ? 'playing' : 'paused';
}

/**
 * Splits one game's chunks into sessions of constant paused state. A new segment starts at the first chunk, after a
 * gap of more than ACTIVE_WITHIN_MS since the previous chunk, and when the paused value changes. A segment ends at
 * its last chunk's receivedAt, except that a paused change closes the previous segment at the flip chunk's receivedAt.
 * With extendToNow, the final segment ends at `now`.
 * @param {{ receivedAt: number, paused: boolean }[]} chunks ordered by receivedAt ascending
 * @param {{ now: number, extendToNow: boolean }} options
 * @returns {{ from: number, to: number, paused: boolean }[]}
 */
function sessionSegments(chunks, { now, extendToNow }) {
  const segments = [];
  for (const chunk of chunks) {
    const last = segments.at(-1);
    if (last === undefined) {
      segments.push({ from: chunk.receivedAt, to: chunk.receivedAt, paused: chunk.paused });
      continue;
    }
    const afterGap = chunk.receivedAt - last.to > ACTIVE_WITHIN_MS;
    if (!afterGap && chunk.paused === last.paused) {
      last.to = chunk.receivedAt;
      continue;
    }
    if (!afterGap) last.to = chunk.receivedAt;
    segments.push({ from: chunk.receivedAt, to: chunk.receivedAt, paused: chunk.paused });
  }
  if (extendToNow && segments.length > 0) segments.at(-1).to = now;
  return segments;
}

/**
 * Chunks received in the last LIVE_TIMELINE_MS before `now`, grouped by game. Games are ordered by their latest
 * in-window chunk, newest first. Each game carries its roster status (see liveStatus), its playedAt and lastChunkAt
 * from the games row, pausedSince for paused games (the receivedAt of the first chunk of the trailing paused run,
 * looked up beyond the window), abandonedAt for abandoned games (lastChunkAt + abandonedAfterMs, otherwise null),
 * and segments (see sessionSegments, extended to `now` for playing and paused games).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} now
 * @param {number} abandonedAfterMs
 * @returns {{ start: number, end: number, games: { gameId: string, name: string, status: 'playing' | 'paused' | 'silent' | 'abandoned' | 'finished', playedAt: number, lastChunkAt: number, pausedSince: number | null, abandonedAt: number | null, segments: { from: number, to: number, paused: boolean }[] }[] }}
 */
function liveTimeline(db, now, abandonedAfterMs) {
  const start = now - LIVE_TIMELINE_MS;
  const rows = db.prepare(`SELECT c.game_id AS gameId, g.name AS name, g.state AS state,
      g.played_at AS playedAt, g.last_chunk_at AS lastChunkAt, g.paused AS gamePaused,
      c.received_at AS receivedAt, json_extract(c.body, '$.paused') AS paused
    FROM game_chunks c JOIN games g ON g.game_id = c.game_id
    WHERE c.received_at >= ?
    ORDER BY c.received_at ASC`).all(start);
  // The trailing paused run starts after the last chunk that reports paused = false (-1 when no such chunk exists).
  const pausedSinceQuery = db.prepare(`SELECT MIN(received_at) AS since FROM game_chunks
    WHERE game_id = ? AND received_at > COALESCE(
      (SELECT MAX(received_at) FROM game_chunks WHERE game_id = ? AND json_extract(body, '$.paused') = 0), -1)`);

  const gamesById = new Map();
  for (const row of rows) {
    if (!gamesById.has(row.gameId)) {
      gamesById.set(row.gameId, {
        gameId: row.gameId, name: row.name ?? '', state: row.state, playedAt: row.playedAt,
        lastChunkAt: row.lastChunkAt, gamePaused: row.gamePaused, chunks: [],
      });
    }
    const game = gamesById.get(row.gameId);
    // Transitional: remove when chunks without paused are rejected (next release).
    const paused = row.paused === null ? true : row.paused === 1;
    game.chunks.push({ receivedAt: row.receivedAt, paused });
  }

  const games = [...gamesById.values()]
    .sort((a, b) => b.chunks.at(-1).receivedAt - a.chunks.at(-1).receivedAt)
    .map(({ gameId, name, state, playedAt, lastChunkAt, gamePaused, chunks }) => {
      const status = liveStatus({ gameId, state, lastChunkAt, gamePaused }, now, abandonedAfterMs);
      const extendToNow = status === 'playing' || status === 'paused';
      return {
        gameId,
        name,
        status,
        playedAt,
        lastChunkAt,
        pausedSince: status === 'paused' ? pausedSinceQuery.get(gameId, gameId).since : null,
        abandonedAt: status === 'abandoned' ? lastChunkAt + abandonedAfterMs : null,
        segments: sessionSegments(chunks, { now, extendToNow }),
      };
    });
  return { start, end: now, games };
}

/**
 * Statistics for the admin page at server time `now`, over the window of the requested range, with bucket boundaries
 * on the wall clock of `timeZone`. `today` covers the current local day in `timeZone` and does not depend on the range.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ now: number, abandonedAfterMs: number, range: string, timeZone: string }} options
 */
export function adminStats(db, { now, abandonedAfterMs, range, timeZone }) {
  if (!Object.hasOwn(STATS_RANGES, range)) throw new Error(`unknown range: ${range}`);
  const rangeSpec = STATS_RANGES[range];
  const { starts, end } = localBucketStarts(rangeSpec.bucket, rangeSpec.count, now, timeZone);
  const edges = bucketEdgeTable(starts, end);
  const windowStart = starts[0];
  const inWindow = [windowStart, end];

  const today = localBucketStarts('day', 1, now, timeZone);
  const todayRow = db.prepare(`SELECT COUNT(*) AS started, COUNT(DISTINCT ip) AS uniqueIps
    FROM games WHERE played_at >= ? AND played_at < ?`).get(today.starts[0], today.end);

  const activeGames = countActiveGames(db, now);

  const perBucket = db.prepare(`${edges.sql}
    SELECT b.i AS bucket,
      COUNT(*) AS started,
      SUM(g.state = 'finished') AS finished,
      SUM(g.state = 'playing' AND g.last_chunk_at < ?) AS abandoned,
      COUNT(DISTINCT g.ip) AS uniqueIps
    FROM bucket_edges b JOIN games g ON g.played_at >= b.s AND g.played_at < b.e
    GROUP BY b.i`).all(...edges.params, now - abandonedAfterMs);
  const rowsByIndex = new Map(perBucket.map((row) => [row.bucket, row]));

  const countries = db.prepare(`SELECT COALESCE(country, 'unknown') AS country, COUNT(DISTINCT ip) AS uniqueIps
    FROM games WHERE played_at >= ? AND played_at < ?
    GROUP BY COALESCE(country, 'unknown')
    ORDER BY uniqueIps DESC, country ASC`).all(...inWindow);

  const players = playerRows(db, { edges, inWindow, count: rangeSpec.count, windowStart });
  const registeredCount = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  const callsignCount = db.prepare("SELECT COUNT(DISTINCT name) AS n FROM games WHERE name IS NOT NULL AND name <> ''").get().n;
  const unnamedGames = db.prepare(`SELECT COUNT(*) AS n FROM games
    WHERE played_at >= ? AND played_at < ? AND (name IS NULL OR name = '')`).get(...inWindow).n;

  const settingsWhere = "state = 'finished' AND played_at >= ? AND played_at < ?";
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
    range,
    bucket: rangeSpec.bucket,
    buckets: starts.map((start) => ({ start })),
    playingNow: activeGames.running,
    pausedNow: activeGames.paused,
    liveTimeline: liveTimeline(db, now, abandonedAfterMs),
    gamesPerBucket: {
      started: series(rangeSpec.count, rowsByIndex, 'started'),
      finished: series(rangeSpec.count, rowsByIndex, 'finished'),
      abandoned: series(rangeSpec.count, rowsByIndex, 'abandoned'),
    },
    uniqueIpsPerBucket: series(rangeSpec.count, rowsByIndex, 'uniqueIps'),
    registeredCount,
    callsignCount,
    players,
    unnamedGames,
    today: { started: todayRow.started, uniqueIps: todayRow.uniqueIps },
    countries: countries.map((row) => ({ country: row.country, uniqueIps: row.uniqueIps })),
    settings: {
      mode: countBy("COALESCE(mode, 'unknown')"),
      difficulty: countBy("COALESCE(difficulty, 'unknown')"),
      progressive: { on: progressive.on, off: progressive.off, unknown: progressive.unknown },
      hints: { used: hints.used, none: hints.none },
      wpm,
      wpmBucketWidth: WPM_BUCKET,
    },
  };
}
