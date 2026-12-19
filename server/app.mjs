// Tiny production server: serves the built game (dist/) and a shared leaderboard backed by SQLite.
// Zero runtime dependencies (node:sqlite needs Node >= 22.13). The game itself never requires this
// server; it is only used for the optional shared high-score table.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { CURRENT_SCORING_VERSION, getScoringVersion, scoreGameRecord } from '../shared/scoring/scoring.js';
import { rebuildGameRecord } from '../shared/chunks/gameChunks.js';
import { createMaintenance, MAINTENANCE_PAGE_HTML, MAINTENANCE_RETRY_AFTER_SECONDS } from './maintenance.mjs';
import { adminStats, STATS_RANGES } from './adminStats.mjs';
import { isTimeZone } from './localBuckets.mjs';
import { boardEntry, parseBoardQuery } from './leaderboard.mjs';
import { envelopeDsn } from './sentry.mjs';
import { cleanName, MAX_NAME_LENGTH } from './callsign.mjs';
import { accessDecision, accessRefusal, createPlayerState, parsePlayerPath } from './playerState.mjs';
import { createAuth } from './auth.mjs';

export { cleanName, MAX_NAME_LENGTH };

export const TOP_N = 10;
export const MAX_BODY = 64 * 1024;
// 24 hours of chunks at one chunk every 30 seconds.
export const MAX_CHUNKS_PER_GAME = 2880;
// A playing game with no chunk for longer than this is abandoned.
export const ABANDONED_AFTER_MS = 600_000;
// Every key a client may send in a POST /api/games body (one game chunk). Any other key is rejected.
const GAME_POST_FIELDS = ['gameId', 'seq', 'playedAt', 'sentAt', 'utcOffsetMinutes', 'paused', 'scoringVersion', 'name', 'levels', 'final'];
const ARCADE_VALUE_FIELDS = ['asteroidSpeed', 'spawnInterval', 'maxAsteroids', 'asteroidSize'];

/**
 * 'finished' | 'abandoned' | 'playing' for a games row ({ state, last_chunk_at }) at server time `now`.
 * Throws on a state the server does not define, or on a playing row without a chunk time.
 */
export function gameStatus(row, now) {
  if (row.state === 'finished') return 'finished';
  if (row.state === 'playing') {
    if (!isFiniteNumber(row.last_chunk_at)) throw new Error(`playing game ${row.game_id ?? '?'} has no last_chunk_at`);
    return now - row.last_chunk_at > ABANDONED_AFTER_MS ? 'abandoned' : 'playing';
  }
  throw new Error(`unknown game state: ${row.state}`);
}

const isKnownScoringVersion = (id) => {
  if (typeof id !== 'string') return false;
  try { getScoringVersion(id); return true; } catch { return false; }
};

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isFiniteNumber = (x) => typeof x === 'number' && Number.isFinite(x);
const isNonNegativeInteger = (x) => Number.isInteger(x) && x >= 0;
// Summary columns take only primitives the database can bind; the raw record JSON keeps every value.
const finiteOrNull = (x) => (isFiniteNumber(x) ? x : null);

/** Returns the first problem with a level's settings that the scoring cannot run on, or null. */
function settingsProblem(settings) {
  if (!isObject(settings)) return 'bad settings';
  if (typeof settings.mode !== 'string') return 'bad settings.mode';
  if (!Array.isArray(settings.pool) || settings.pool.length === 0) return 'bad settings.pool';
  if (!isFiniteNumber(settings.wpm)) return 'bad settings.wpm';
  if (!isFiniteNumber(settings.sendWpm)) return 'bad settings.sendWpm';
  return null;
}

/** Returns the first problem with a score event that the scoring cannot run on, or null. */
function eventProblem(event) {
  if (!isObject(event)) return 'bad event';
  if (event.type !== 'kill' && event.type !== 'bonus') return null;
  if (!isFiniteNumber(event.base)) return 'bad event.base';
  if (!isFiniteNumber(event.streak)) return 'bad event.streak';
  if (!isObject(event.arcade) || !ARCADE_VALUE_FIELDS.every((k) => isFiniteNumber(event.arcade[k]))) return 'bad event.arcade';
  return null;
}

const firstEventProblem = (events) => events.map(eventProblem).find((problem) => problem !== null) ?? null;

/** Returns the first problem with a game record that the scoring cannot run on, or null. */
function recordProblem(record) {
  if (!isObject(record)) return 'bad record';
  if (!isKnownScoringVersion(record.scoringVersion)) return 'bad record.scoringVersion';
  if (!Array.isArray(record.levels) || record.levels.length === 0) return 'bad record.levels';
  for (const level of record.levels) {
    if (!isObject(level)) return 'bad record.levels';
    if (!Array.isArray(level.events)) return 'bad record.levels[].events';
    const problem = settingsProblem(level.settings) ?? firstEventProblem(level.events);
    if (problem !== null) return problem;
  }
  return null;
}

/** Returns the first problem with a POST /api/games body (one game chunk), or null. */
function chunkProblem(body) {
  if (!isObject(body)) return 'bad body';
  const unknownField = Object.keys(body).find((k) => !GAME_POST_FIELDS.includes(k));
  if (unknownField !== undefined) return `unknown field: ${unknownField}`;
  if (typeof body.gameId !== 'string' || body.gameId.length < 1 || body.gameId.length > 64) return 'bad gameId';
  if (!isFiniteNumber(body.playedAt)) return 'bad playedAt';
  if (!isFiniteNumber(body.sentAt)) return 'bad sentAt';
  if (!Number.isInteger(body.utcOffsetMinutes) || body.utcOffsetMinutes < -840 || body.utcOffsetMinutes > 840) return 'bad utcOffsetMinutes';
  // Transitional: remove when chunks without paused are rejected (next release).
  if (body.paused !== undefined && typeof body.paused !== 'boolean') return 'bad paused';
  if (typeof body.name !== 'string' || cleanName(body.name) === '') return 'bad name';
  if (!isNonNegativeInteger(body.seq) || body.seq >= MAX_CHUNKS_PER_GAME) return 'bad seq';
  // Chunk 0 carries the scoring version the game was played under; any other chunk may repeat it.
  if ((body.seq === 0 || body.scoringVersion !== undefined) && !isKnownScoringVersion(body.scoringVersion)) return 'bad scoringVersion';
  if (!Array.isArray(body.levels)) return 'bad levels';
  for (const level of body.levels) {
    if (!isObject(level)) return 'bad levels';
    if (!isNonNegativeInteger(level.index)) return 'bad levels[].index';
    if (level.start !== undefined) {
      if (!isObject(level.start)) return 'bad start';
      if (!isFiniteNumber(level.start.startSeconds)) return 'bad start.startSeconds';
      if (!isFiniteNumber(level.start.startScore)) return 'bad start.startScore';
      const problem = settingsProblem(level.start.settings);
      if (problem !== null) return problem;
    }
    if (!Array.isArray(level.events)) return 'bad levels[].events';
    const problem = firstEventProblem(level.events);
    if (problem !== null) return problem;
  }
  if (body.final !== undefined) {
    if (!isObject(body.final)) return 'bad final';
    if (body.final.reason !== 'over' && body.final.reason !== 'quit') return 'bad final';
    if (!isFiniteNumber(body.final.durationSeconds) || !isFiniteNumber(body.final.finalScore)) return 'bad final';
  }
  return null;
}

/** The summary columns of a games row, in the order finishGame binds them, taken from a rebuilt record. */
function summaryOf(record) {
  const firstSettings = record.levels[0].settings;
  return [
    firstSettings.mode,
    typeof firstSettings.difficulty === 'string' ? firstSettings.difficulty : null,
    typeof firstSettings.progressive === 'boolean' ? Number(firstSettings.progressive) : null,
    firstSettings.mode === 'send' ? firstSettings.sendWpm : firstSettings.wpm,
    record.levels.reduce((n, level) => n + level.events.filter((e) => e.type === 'kill' && e.hinted === true).length, 0),
    finiteOrNull(record.durationSeconds),
  ];
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8',
};

// HTML pages need the origin in the referrer for Google Sign-In; every other response sends none.
const HTML_REFERRER_POLICY = 'strict-origin-when-cross-origin';
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

const GAMES_COLUMNS_SQL = `
    game_id TEXT PRIMARY KEY,
    name TEXT,
    scoring_version TEXT,
    score INTEGER,
    client_score INTEGER,
    mode TEXT,
    difficulty TEXT,
    progressive INTEGER,
    wpm REAL,
    hints INTEGER,
    duration_seconds REAL,
    played_at INTEGER NOT NULL,
    client_played_at INTEGER NOT NULL,
    utc_offset_minutes INTEGER,
    received_at INTEGER NOT NULL,
    record TEXT,
    state TEXT NOT NULL CHECK (state IN ('playing','finished','quit')),
    ip TEXT,
    last_chunk_at INTEGER,
    country TEXT,
    paused INTEGER`;
const GAMES_RANK_INDEX_SQL = `CREATE INDEX IF NOT EXISTS games_rank ON games (scoring_version, score DESC, received_at ASC) WHERE state = 'finished'`;
const GAMES_BOARD_INDEX_SQL = `CREATE INDEX IF NOT EXISTS games_board ON games (scoring_version, mode, difficulty, progressive, score DESC, received_at ASC) WHERE state = 'finished'`;
const GAMES_PLAYED_AT_INDEX_SQL = `CREATE INDEX IF NOT EXISTS games_played_at ON games (played_at)`;

/** Adds the country column to a games table created before it existed. */
function addCountryColumnIfMissing(db) {
  const columns = db.prepare('PRAGMA table_info(games)').all().map((c) => c.name);
  if (!columns.includes('country')) db.exec('ALTER TABLE games ADD COLUMN country TEXT');
}

/** Adds the paused column to a games table created before it existed. Rows from before it have NULL. */
function addPausedColumnIfMissing(db) {
  const columns = db.prepare('PRAGMA table_info(games)').all().map((c) => c.name);
  if (!columns.includes('paused')) db.exec('ALTER TABLE games ADD COLUMN paused INTEGER');
}

/**
 * Rebuilds a games table created before the state column existed. Every row in it is a finished game.
 * Runs in one transaction, so a failure leaves the old table in place.
 */
function migrateGamesTableWithoutState(db) {
  const columns = db.prepare('PRAGMA table_info(games)').all().map((c) => c.name);
  if (columns.length === 0 || columns.includes('state')) return;
  const carried = columns.join(', ');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE games_new (${GAMES_COLUMNS_SQL})`);
    db.exec(`INSERT INTO games_new (${carried}, state) SELECT ${carried}, 'finished' FROM games`);
    db.exec('DROP TABLE games');
    db.exec('ALTER TABLE games_new RENAME TO games');
    db.exec(GAMES_RANK_INDEX_SQL);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/**
 * Scores the games stored as 'quit', which were kept without a score and off the board, and marks them finished.
 * A quit game is now scored like a game over. Runs in one transaction; a stored record that cannot be scored throws.
 */
function scoreStoredQuitGames(db) {
  const quitGames = db.prepare("SELECT game_id, scoring_version, record FROM games WHERE state = 'quit'").all();
  if (quitGames.length === 0) return;
  const markFinished = db.prepare("UPDATE games SET state = 'finished', score = ?, client_score = ? WHERE game_id = ?");
  db.exec('BEGIN');
  try {
    for (const game of quitGames) {
      if (typeof game.record !== 'string') throw new Error(`quit game ${game.game_id} has no record`);
      const record = JSON.parse(game.record);
      const score = scoreGameRecord(getScoringVersion(game.scoring_version), record);
      if (!Number.isFinite(score)) throw new Error(`non-finite score for quit game ${game.game_id}: ${score}`);
      markFinished.run(score, finiteOrNull(record.finalScore), game.game_id);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/**
 * @param {{ dbPath: string, distDir: string, trustProxy?: boolean, rateLimitPerMin?: number,
 *   sentry: import('./sentry.mjs').SentryReporter | null, sentryIssuesUrl: string | null,
 *   auth: { googleClientId: string, verifyGoogleIdToken: (idToken: string) => Promise<{ sub: string }>,
 *     sendPasswordResetMail: (to: string, link: string) => Promise<void>, siteUrl: string, authRateLimitPerMin?: number } }} opts
 */
export function createApp({ dbPath, distDir, trustProxy = false, rateLimitPerMin = 60, sentry, sentryIssuesUrl, auth }) {
  if (auth === undefined) throw new Error('createApp: auth is required');
  if (sentry === undefined) throw new Error('createApp: sentry must be a reporter or null');
  if (sentryIssuesUrl === undefined) throw new Error('createApp: sentryIssuesUrl must be a string or null');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  migrateGamesTableWithoutState(db);
  db.exec(`CREATE TABLE IF NOT EXISTS games (${GAMES_COLUMNS_SQL});
  CREATE TABLE IF NOT EXISTS game_chunks (
    game_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    body TEXT NOT NULL,
    received_at INTEGER NOT NULL,
    PRIMARY KEY (game_id, seq)
  );
  ${GAMES_RANK_INDEX_SQL};
  ${GAMES_BOARD_INDEX_SQL};
  ${GAMES_PLAYED_AT_INDEX_SQL};`);
  addCountryColumnIfMissing(db);
  addPausedColumnIfMissing(db);
  const players = createPlayerState(db);
  const maintenance = createMaintenance(db);
  scoreStoredQuitGames(db);
  // Interim v1 scores live in the former scores table. Those with a scoring version become games rows once;
  // rows without one are on the old flat scale and are not carried over. The scores table is left in place.
  // This runs on every startup, so a scores-<id> row deleted from games is re-inserted unless its scores row is also deleted.
  const scoresColumns = db.prepare('PRAGMA table_info(scores)').all().map((c) => c.name);
  if (scoresColumns.includes('scoring_version')) {
    db.exec(`INSERT OR IGNORE INTO games (
      game_id, name, scoring_version, score, client_score, wpm, hints, played_at, client_played_at, received_at, state
    ) SELECT 'scores-' || id, name, scoring_version, score, score, wpm, hints, at, at, at, 'finished'
    FROM scores WHERE scoring_version IS NOT NULL`);
  }
  // A chunk whose (game_id, seq) is already stored is ignored, so a resent chunk changes nothing.
  const insertChunk = db.prepare('INSERT OR IGNORE INTO game_chunks (game_id, seq, body, received_at) VALUES (?, ?, ?, ?)');
  const insertPlayingGame = db.prepare(`INSERT OR IGNORE INTO games (
    game_id, name, state, ip, country, played_at, client_played_at, utc_offset_minutes, received_at, last_chunk_at
  ) VALUES (?, ?, 'playing', ?, ?, ?, ?, ?, ?, ?)`);
  const touchGame = db.prepare('UPDATE games SET last_chunk_at = ? WHERE game_id = ?');
  const setPaused = db.prepare('UPDATE games SET paused = ? WHERE game_id = ?');
  const setScoringVersion = db.prepare("UPDATE games SET scoring_version = ? WHERE game_id = ? AND state = 'playing'");
  const gameRow = db.prepare('SELECT name, state, scoring_version FROM games WHERE game_id = ?');
  const firstChunkReceivedAt = db.prepare('SELECT MIN(received_at) AS at FROM game_chunks WHERE game_id = ?');
  const finalChunkSeq = db.prepare("SELECT seq FROM game_chunks WHERE game_id = ? AND json_extract(body, '$.final') IS NOT NULL ORDER BY seq LIMIT 1");
  const countChunksThrough = db.prepare('SELECT COUNT(*) AS stored FROM game_chunks WHERE game_id = ? AND seq <= ?');
  const chunksThrough = db.prepare('SELECT body FROM game_chunks WHERE game_id = ? AND seq <= ? ORDER BY seq');
  const finishGame = db.prepare(`UPDATE games SET state = ?, score = ?, client_score = ?, mode = ?, difficulty = ?,
    progressive = ?, wpm = ?, hints = ?, duration_seconds = ?, record = ? WHERE game_id = ?`);
  const setReceivedAt = db.prepare('UPDATE games SET received_at = ? WHERE game_id = ?');
  const topOfBoard = db.prepare(`SELECT name, score, wpm, played_at AS at, scoring_version, record FROM games
    WHERE scoring_version = ? AND state = 'finished' AND score > 0
      AND mode = ? AND difficulty = ? AND progressive = ?
    ORDER BY score DESC, received_at ASC LIMIT ?`);

  // Each bucket counts the POSTs per client address in the last minute and reports whether this one is over the limit.
  const rateLimiter = (perMin) => {
    const hits = new Map(); // ip -> timestamps of recent POSTs
    return (ip, now) => {
      const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
      recent.push(now);
      hits.set(ip, recent);
      if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now - t >= 60_000)) hits.delete(k);
      return recent.length > perMin;
    };
  };
  const chunksLimited = rateLimiter(rateLimitPerMin);
  const sentryLimited = rateLimiter(rateLimitPerMin);
  const playerWritesLimited = rateLimiter(rateLimitPerMin);

  const clientIp = (req) => {
    if (trustProxy) {
      const h = req.headers['cf-connecting-ip'] ?? String(req.headers['x-forwarded-for'] ?? '').split(',')[0];
      if (h) return String(h).trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  };

  // The two-letter country Cloudflare derives from the client address. Only trusted behind the proxy.
  const countryOf = (req) => {
    if (!trustProxy) return null;
    const h = String(req.headers['cf-ipcountry'] ?? '').trim();
    return h === '' ? null : h;
  };

  function send(res, status, body, headers = {}) {
    const isHtml = String(headers['Content-Type'] ?? '').startsWith('text/html');
    res.writeHead(status, { ...SECURITY, ...(isHtml ? { 'Referrer-Policy': HTML_REFERRER_POLICY } : {}), ...(status === 413 ? { Connection: 'close' } : {}), ...headers });
    res.end(body);
  }
  const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  const retryAfter = { 'Retry-After': String(MAINTENANCE_RETRY_AFTER_SECONDS) };
  const sendMaintenanceApi = (res) => send(res, 503, JSON.stringify({ error: 'maintenance' }),
    { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...retryAfter });
  const sendMaintenancePage = (req, res) => send(res, 503, req.method === 'HEAD' ? undefined : MAINTENANCE_PAGE_HTML,
    { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store', ...retryAfter });
  const accounts = createAuth(db, auth, { json, send, readBody, clientIp, rateLimiter }, sentry);

  function readBody(req, maxBytes = MAX_BODY) {
    return new Promise((resolve, reject) => {
      let size = 0, over = false;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (over) return; // keep draining so the 413 can be delivered, but stop buffering
        if (size > maxBytes) { over = true; chunks.length = 0; reject(Object.assign(new Error('too large'), { status: 413 })); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  /**
   * Rebuilds and scores a playing game once its final chunk and every chunk before it are stored.
   * A game that cannot be rebuilt or scored stays 'playing' and is logged. Runs inside the ingest transaction.
   */
  function settleGame(gameId, scoringVersion, now) {
    if (scoringVersion === null) return;
    const finalRow = finalChunkSeq.get(gameId);
    if (finalRow === undefined) return;
    const finalSeq = finalRow.seq;
    if (countChunksThrough.get(gameId, finalSeq).stored !== finalSeq + 1) return;
    const chunks = chunksThrough.all(gameId, finalSeq).map((row) => JSON.parse(row.body));
    const finalChunk = chunks[finalSeq];

    let record, problem;
    try {
      record = rebuildGameRecord(scoringVersion, chunks);
      problem = recordProblem(record);
    } catch (e) {
      problem = e.message;
    }
    if (problem !== null) {
      const text = `cannot rebuild game ${gameId}: ${problem}`;
      console.error(text);
      sentry?.captureMessage(text, 'error');
      return;
    }

    const score = scoreGameRecord(getScoringVersion(scoringVersion), record);
    if (!Number.isFinite(score)) {
      const text = `non-finite score for game ${gameId}: ${score}`;
      console.error(text);
      sentry?.captureMessage(text, 'error');
      return;
    }
    finishGame.run('finished', score, finiteOrNull(record.finalScore), ...summaryOf(record), JSON.stringify(record), gameId);
    setReceivedAt.run(now, gameId);
    if (score !== record.finalScore) {
      const text = `score mismatch for game ${gameId}: client ${record.finalScore} server ${score}`;
      console.warn(text);
      sentry?.captureMessage(text, 'warning');
    }
  }

  /**
   * The access decision for one game chunk. The game's first chunk decides: its callsign binds the whole game only
   * when the registration existed by the time that chunk was received. A game with no stored chunk takes its name
   * and receipt time from this chunk.
   */
  function chunkAccessDecision(req, body) {
    const game = gameRow.get(body.gameId);
    const callsign = game === undefined ? cleanName(body.name) : game.name;
    const firstChunkAt = game === undefined ? Date.now() : firstChunkReceivedAt.get(body.gameId).at;
    const createdAt = accounts.registeredAt(callsign);
    return accessDecision({
      registeredAt: createdAt !== null && createdAt <= firstChunkAt ? createdAt : null,
      sessionUsername: accounts.sessionUser(req)?.username ?? null,
      callsign,
    });
  }

  /** The access decision for a player route's callsign, from its registration and the request's session. */
  function playerAccessDecision(req, callsign) {
    return accessDecision({
      registeredAt: accounts.registeredAt(callsign),
      sessionUsername: accounts.sessionUser(req)?.username ?? null,
      callsign,
    });
  }

  /** Stores one validated game chunk and settles its game, in one transaction. */
  function ingestChunk(body, ip, country) {
    const now = Date.now();
    db.exec('BEGIN');
    try {
      const inserted = insertChunk.run(body.gameId, body.seq, JSON.stringify(body), now).changes;
      if (inserted === 0) {
        db.exec('COMMIT');
        return;
      }
      // Shifts the client's start time by the delay between sending and receipt, which is the client clock's error.
      const playedAt = Math.round(body.playedAt + (now - body.sentAt));
      insertPlayingGame.run(body.gameId, cleanName(body.name), ip, country, playedAt, body.playedAt, body.utcOffsetMinutes, now, now);
      touchGame.run(now, body.gameId);
      // A chunk arriving out of order sets the game's paused state here; the next chunk corrects it.
      // Transitional: remove when chunks without paused are rejected (next release).
      setPaused.run(body.paused === false ? 0 : 1, body.gameId);
      if (body.seq === 0) setScoringVersion.run(body.scoringVersion, body.gameId);
      const row = gameRow.get(body.gameId);
      if (row.state === 'playing') settleGame(body.gameId, row.scoring_version, now);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  async function api(req, res, url) {
    if (maintenance.isUp()) return sendMaintenanceApi(res);
    const path = url.pathname;
    if (path === '/api/games' && req.method === 'POST') {
      if (chunksLimited(clientIp(req), Date.now())) return json(res, 429, { error: 'rate limited' });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, e.status ?? 400, { error: 'bad request' }); }
      const problem = chunkProblem(body);
      if (problem !== null) return json(res, 400, { error: problem });
      // Checked here, with no await between this check and the ingest, so no chunk is stored after maintenance is up.
      if (maintenance.isUp()) return sendMaintenanceApi(res);
      const decision = chunkAccessDecision(req, body);
      if (decision !== 'allow') return json(res, 403, { error: decision });
      ingestChunk(body, clientIp(req), countryOf(req));
      return json(res, 201, { ok: true });
    }
    if (path === '/api/scores' && req.method === 'GET') {
      const board = parseBoardQuery(url.searchParams);
      if (board === null) return json(res, 400, { error: 'bad board' });
      const rows = topOfBoard.all(CURRENT_SCORING_VERSION, board.mode, board.difficulty, board.progressive, TOP_N);
      return json(res, 200, rows.map((row) => boardEntry(row)));
    }
    if (path === '/api/client-config' && req.method === 'GET') {
      return json(res, 200, { sentryDsn: sentry?.dsn ?? null, release: sentry?.release ?? null, googleClientId: auth.googleClientId });
    }
    if (path === '/api/sentry' && req.method === 'POST') return forwardSentryEnvelope(req, res);
    const authResponse = accounts.handle(req, res, url);
    if (authResponse !== null) return authResponse;
    const playerRoute = parsePlayerPath(path);
    if (playerRoute !== null) {
      if ('error' in playerRoute) return json(res, 400, playerRoute);
      const refusal = accessRefusal(req.method, playerRoute.resource, playerAccessDecision(req, playerRoute.callsign));
      if (refusal !== null) return json(res, refusal.status, refusal.body);
      return players.handle(req, res, playerRoute, { json, send, readBody, writesLimited: playerWritesLimited, clientIp });
    }
    return json(res, 404, { error: 'not found' });
  }

  /** POST /api/sentry: forwards a browser envelope to Relay when its header names the configured DSN. */
  async function forwardSentryEnvelope(req, res) {
    if (sentry === null) return json(res, 503, { error: 'sentry off' });
    if (sentryLimited(clientIp(req), Date.now())) return json(res, 429, { error: 'rate limited' });
    let envelope;
    try { envelope = await readBody(req); } catch (e) { return json(res, e.status ?? 400, { error: 'bad request' }); }
    if (envelopeDsn(envelope) !== sentry.dsn) return json(res, 400, { error: 'wrong dsn' });
    let relayStatus;
    try {
      relayStatus = await sentry.forward(envelope);
    } catch {
      return json(res, 502, { error: 'relay unreachable' });
    }
    return send(res, relayStatus, '');
  }

  async function serveStatic(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', { Allow: 'GET, HEAD' });
    let rel;
    try { rel = normalize(decodeURIComponent(path)); } catch { return send(res, 400, 'bad request'); }
    let file = join(distDir, rel);
    if (file !== distDir && !file.startsWith(distDir + sep)) return send(res, 403, 'forbidden');
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      if (extname(file) === '.html' && maintenance.isUp()) return sendMaintenancePage(req, res);
      const body = await readFile(file);
      const hashed = rel.includes(`${sep}assets${sep}`) || rel.startsWith(`${sep}assets${sep}`);
      return send(res, 200, req.method === 'HEAD' ? undefined : body, {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
    } catch {
      return send(res, 404, 'not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
  }

  /** GET /admin and /admin/api/*, and POST /admin/* handlers. Every admin POST must carry X-Admin-Request: 1, which a cross-site form cannot send. */
  async function admin(req, res, url) {
    if (req.method === 'POST' && req.headers['x-admin-request'] !== '1') return json(res, 400, { error: 'missing X-Admin-Request' });
    const isPageRead = req.method === 'GET' || req.method === 'HEAD';
    if (isPageRead && url.pathname === '/admin') return serveAdminPage(req, res);
    // The page's asset URLs are relative (vite base './'): at /admin/ they would resolve under /admin/assets/.
    if (isPageRead && url.pathname === '/admin/') return send(res, 301, undefined, { Location: '/admin' });
    if (req.method === 'GET' && url.pathname === '/admin/api/stats') {
      const ranges = url.searchParams.getAll('range');
      const range = ranges.length === 0 ? '7d' : ranges[0];
      if (ranges.length > 1 || !Object.hasOwn(STATS_RANGES, range)) return json(res, 400, { error: 'bad range' });
      const zones = url.searchParams.getAll('tz');
      if (zones.length !== 1 || !isTimeZone(zones[0])) return json(res, 400, { error: 'bad tz' });
      return json(res, 200, adminStatsResponse(range, zones[0]));
    }
    if (req.method === 'POST' && url.pathname === '/admin/maintenance_page') return maintenancePage(res, url.searchParams);
    return json(res, 404, { error: 'not found' });
  }

  async function serveAdminPage(req, res) {
    const body = await readFile(join(distDir, 'admin.html'));
    return send(res, 200, req.method === 'HEAD' ? undefined : body, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
  }

  const adminStatsResponse = (range, timeZone) => ({
    ...adminStats(db, { now: Date.now(), abandonedAfterMs: ABANDONED_AFTER_MS, range, timeZone }),
    maintenance: { up: maintenance.isUp(), since: maintenance.since() },
    sentryIssuesUrl,
  });

  const MAINTENANCE_PARAMS = ['only_if_idle', 'dismiss'];
  /** Rules from spec section 3: only the value 'true' is accepted, each parameter at most once, and never both. */
  function maintenancePage(res, params) {
    const keys = [...params.keys()];
    const unknownOrBad = [...params.entries()].some(([k, v]) => !MAINTENANCE_PARAMS.includes(k) || v !== 'true');
    if (unknownOrBad || new Set(keys).size !== keys.length) return json(res, 400, { error: 'bad request' });
    const onlyIfIdle = params.has('only_if_idle');
    const dismiss = params.has('dismiss');
    if (onlyIfIdle && dismiss) return json(res, 400, { error: 'bad request' });

    if (dismiss) {
      maintenance.dismiss();
      return json(res, 200, { ok: true });
    }
    // The active check and putUp run in this one synchronous step, so no chunk is handled between them.
    if (onlyIfIdle) {
      const active = maintenance.activeGameCount(Date.now());
      if (active > 0) return json(res, 424, { active });
    }
    maintenance.putUp(Date.now());
    return json(res, 200, { ok: true });
  }

  /** Paths under the admin router. /admin.html is included so that it answers 404 rather than falling through to static files. */
  const isAdminRoute = (path) => path === '/admin' || path.startsWith('/admin/') || path === '/admin.html';

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    const run = path === '/healthz' ? Promise.resolve(json(res, 200, { ok: true, games: db.prepare('SELECT COUNT(*) n FROM games').get().n, maintenance: maintenance.isUp() }))
      : isAdminRoute(path) ? admin(req, res, url)
      : path.startsWith('/api/') ? api(req, res, url)
      : serveStatic(req, res, path);
    run.catch((e) => {
      sentry?.captureException(e);
      if (!res.headersSent) send(res, 500, 'server error'); else res.end();
    });
  });
  server.on('close', () => db.close());
  return server;
}
