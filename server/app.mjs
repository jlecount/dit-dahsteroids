// Tiny production server: serves the built game (dist/) and a shared leaderboard backed by SQLite.
// Zero runtime dependencies (node:sqlite needs Node >= 22.13). The game itself never requires this
// server; it is only used for the optional shared high-score table.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { CURRENT_SCORING_VERSION, getScoringVersion, scoreGameRecord } from '../shared/scoring/scoring.js';

export const MAX_NAME_LENGTH = 12; // keep in sync with src/training/highscores.ts (tests/server.test.mjs checks)
export const TOP_N = 10;
export const MAX_BODY = 64 * 1024;
// A playing game with no chunk for longer than this is abandoned.
export const ABANDONED_AFTER_MS = 600_000;
// Every key a client may send in a POST /api/games body. Any other key is rejected.
const GAME_POST_FIELDS = ['gameId', 'playedAt', 'sentAt', 'utcOffsetMinutes', 'name', 'record'];
const ARCADE_VALUE_FIELDS = ['asteroidSpeed', 'spawnInterval', 'maxAsteroids', 'asteroidSize'];

/**
 * 'finished' | 'abandoned' | 'playing' for a games row ({ state, last_chunk_at }) at server time `now`.
 * Throws on a state the server does not define, or on a playing row without a chunk time.
 */
export function gameStatus(row, now) {
  if (row.state === 'finished') return 'finished';
  if (row.state === 'quit') return 'abandoned';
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
// Summary columns take only primitives the database can bind; the raw record JSON keeps every value.
const finiteOrNull = (x) => (isFiniteNumber(x) ? x : null);

/** Returns the first problem with a game record that the scoring cannot run on, or null. */
function recordProblem(record) {
  if (!isObject(record)) return 'bad record';
  if (!isKnownScoringVersion(record.scoringVersion)) return 'bad record.scoringVersion';
  if (!Array.isArray(record.levels) || record.levels.length === 0) return 'bad record.levels';
  for (const level of record.levels) {
    if (!isObject(level)) return 'bad record.levels';
    const settings = level.settings;
    if (!isObject(settings)) return 'bad record.levels[].settings';
    if (typeof settings.mode !== 'string') return 'bad record.levels[].settings.mode';
    if (!Array.isArray(settings.pool) || settings.pool.length === 0) return 'bad record.levels[].settings.pool';
    if (!isFiniteNumber(settings.wpm)) return 'bad record.levels[].settings.wpm';
    if (!isFiniteNumber(settings.sendWpm)) return 'bad record.levels[].settings.sendWpm';
    if (!Array.isArray(level.events)) return 'bad record.levels[].events';
    for (const event of level.events) {
      if (!isObject(event)) return 'bad event';
      if (event.type !== 'kill' && event.type !== 'bonus') continue;
      if (!isFiniteNumber(event.base)) return 'bad event.base';
      if (!isFiniteNumber(event.streak)) return 'bad event.streak';
      if (!isObject(event.arcade) || !ARCADE_VALUE_FIELDS.every((k) => isFiniteNumber(event.arcade[k]))) return 'bad event.arcade';
    }
  }
  return null;
}

/** Returns the first problem with a POST /api/games body, or null. */
function gameProblem(body) {
  if (!isObject(body)) return 'bad body';
  const unknownField = Object.keys(body).find((k) => !GAME_POST_FIELDS.includes(k));
  if (unknownField !== undefined) return `unknown field: ${unknownField}`;
  if (typeof body.gameId !== 'string' || body.gameId.length < 1 || body.gameId.length > 64) return 'bad gameId';
  if (!isFiniteNumber(body.playedAt)) return 'bad playedAt';
  if (!isFiniteNumber(body.sentAt)) return 'bad sentAt';
  if (!Number.isInteger(body.utcOffsetMinutes) || body.utcOffsetMinutes < -840 || body.utcOffsetMinutes > 840) return 'bad utcOffsetMinutes';
  if (body.name !== undefined && typeof body.name !== 'string') return 'bad name';
  return recordProblem(body.record);
}

export const cleanName = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, MAX_NAME_LENGTH);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8',
};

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
    last_chunk_at INTEGER`;
const GAMES_RANK_INDEX_SQL = `CREATE INDEX IF NOT EXISTS games_rank ON games (scoring_version, score DESC, received_at ASC) WHERE state = 'finished'`;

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

/** @param {{ dbPath: string, distDir: string, trustProxy?: boolean, rateLimitPerMin?: number }} opts */
export function createApp({ dbPath, distDir, trustProxy = false, rateLimitPerMin = 60 }) {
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
  ${GAMES_RANK_INDEX_SQL};`);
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
  // The first copy of a game wins: a repeated game_id is ignored.
  const insertGame = db.prepare(`INSERT OR IGNORE INTO games (
    game_id, name, scoring_version, score, client_score, mode, difficulty, progressive, wpm, hints,
    duration_seconds, played_at, client_played_at, utc_offset_minutes, received_at, record, state
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'finished')`);
  const top = db.prepare(`SELECT name, score, wpm, played_at AS at FROM games
    WHERE scoring_version = ? AND state = 'finished' AND score > 0
    ORDER BY score DESC, received_at ASC LIMIT ?`);

  const hits = new Map(); // ip -> timestamps of recent POSTs
  function limited(ip, now) {
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now - t >= 60_000)) hits.delete(k);
    return recent.length > rateLimitPerMin;
  }

  const clientIp = (req) => {
    if (trustProxy) {
      const h = req.headers['cf-connecting-ip'] ?? String(req.headers['x-forwarded-for'] ?? '').split(',')[0];
      if (h) return String(h).trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  };

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY, ...(status === 413 ? { Connection: 'close' } : {}), ...headers });
    res.end(body);
  }
  const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0, over = false;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (over) return; // keep draining so the 413 can be delivered, but stop buffering
        if (size > MAX_BODY) { over = true; chunks.length = 0; reject(Object.assign(new Error('too large'), { status: 413 })); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  async function api(req, res, path) {
    if (path === '/api/games' && req.method === 'POST') {
      if (limited(clientIp(req), Date.now())) return json(res, 429, { error: 'rate limited' });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, e.status ?? 400, { error: 'bad request' }); }
      const problem = gameProblem(body);
      if (problem !== null) return json(res, 400, { error: problem });
      const { record } = body;
      const score = scoreGameRecord(getScoringVersion(record.scoringVersion), record);
      const firstSettings = record.levels[0].settings;
      const wpm = firstSettings.mode === 'send' ? firstSettings.sendWpm : firstSettings.wpm;
      const hints = record.levels.reduce((n, level) => n + level.events.filter((e) => e.type === 'kill' && e.hinted === true).length, 0);
      if (!Number.isFinite(score)) {
        console.error(`non-finite score for game ${body.gameId}: ${score}`);
        return json(res, 400, { error: 'bad record' });
      }
      const receivedAt = Date.now();
      // Shifts the client's start time by the delay between sending and receipt, which is the client clock's error.
      const playedAt = Math.round(body.playedAt + (receivedAt - body.sentAt));
      const inserted = insertGame.run(
        body.gameId,
        cleanName(body.name) || null,
        record.scoringVersion,
        score,
        finiteOrNull(record.finalScore),
        firstSettings.mode,
        typeof firstSettings.difficulty === 'string' ? firstSettings.difficulty : null,
        typeof firstSettings.progressive === 'boolean' ? Number(firstSettings.progressive) : null,
        wpm,
        hints,
        finiteOrNull(record.durationSeconds),
        playedAt,
        body.playedAt,
        body.utcOffsetMinutes,
        receivedAt,
        JSON.stringify(record),
      ).changes;
      if (inserted === 1 && score !== record.finalScore) {
        console.warn(`score mismatch for game ${body.gameId}: client ${record.finalScore} server ${score}`);
      }
      return json(res, 201, { ok: true });
    }
    if (path === '/api/scores' && req.method === 'GET') {
      return json(res, 200, top.all(CURRENT_SCORING_VERSION, TOP_N).map((r) => (r.name ? r : { score: r.score, at: r.at, wpm: r.wpm })));
    }
    return json(res, 404, { error: 'not found' });
  }

  async function serveStatic(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', { Allow: 'GET, HEAD' });
    let rel;
    try { rel = normalize(decodeURIComponent(path)); } catch { return send(res, 400, 'bad request'); }
    let file = join(distDir, rel);
    if (file !== distDir && !file.startsWith(distDir + sep)) return send(res, 403, 'forbidden');
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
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

  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const run = path === '/healthz' ? Promise.resolve(json(res, 200, { ok: true, games: db.prepare('SELECT COUNT(*) n FROM games').get().n }))
      : path.startsWith('/api/') ? api(req, res, path) : serveStatic(req, res, path);
    run.catch(() => { if (!res.headersSent) send(res, 500, 'server error'); else res.end(); });
  });
  server.on('close', () => db.close());
  return server;
}
