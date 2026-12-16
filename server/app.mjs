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
const KEEP_ROWS = 500;
export const MAX_BODY = 2 * 1024 * 1024;
const MAX_SCORE = 10_000_000;
// Every key a client may send in a POST /api/scores body. Any other key is rejected, so a field the
// client sends must be listed here and stored.
const SCORE_POST_FIELDS = ['scoringVersion', 'score', 'wpm', 'name', 'hints'];
// Every key a client may send in a POST /api/games body. Any other key is rejected.
const GAME_POST_FIELDS = ['gameId', 'playedAt', 'sentAt', 'utcOffsetMinutes', 'name', 'record'];
const ARCADE_VALUE_FIELDS = ['asteroidSpeed', 'spawnInterval', 'maxAsteroids', 'asteroidSize'];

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

/** @param {{ dbPath: string, distDir: string, trustProxy?: boolean, rateLimitPerMin?: number, keepRows?: number }} opts */
export function createApp({ dbPath, distDir, trustProxy = false, rateLimitPerMin = 10, keepRows = KEEP_ROWS }) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(`CREATE TABLE IF NOT EXISTS scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    score INTEGER NOT NULL,
    wpm INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS scores_rank ON scores (score DESC, at ASC);
  CREATE TABLE IF NOT EXISTS games (
    game_id TEXT PRIMARY KEY,
    name TEXT,
    scoring_version TEXT NOT NULL,
    score INTEGER NOT NULL,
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
    record TEXT
  );
  CREATE INDEX IF NOT EXISTS games_rank ON games (scoring_version, score DESC, received_at ASC);`);
  // Databases created before hints existed gain the column here; new databases take the same path.
  if (!db.prepare('PRAGMA table_info(scores)').all().some((c) => c.name === 'hints')) {
    db.exec('ALTER TABLE scores ADD COLUMN hints INTEGER');
  }
  // Rows stored before scoring versions existed keep NULL: they are on the old flat scale and stay off the board.
  if (!db.prepare('PRAGMA table_info(scores)').all().some((c) => c.name === 'scoring_version')) {
    db.exec('ALTER TABLE scores ADD COLUMN scoring_version TEXT');
  }
  const insert = db.prepare('INSERT INTO scores (name, score, wpm, at, hints, scoring_version) VALUES (?, ?, ?, ?, ?, ?)');
  // The first copy of a game wins: a repeated game_id is ignored.
  const insertGame = db.prepare(`INSERT OR IGNORE INTO games (
    game_id, name, scoring_version, score, client_score, mode, difficulty, progressive, wpm, hints,
    duration_seconds, played_at, client_played_at, utc_offset_minutes, received_at, record
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const top = db.prepare('SELECT name, score, wpm, at FROM scores WHERE scoring_version = ? ORDER BY score DESC, at ASC LIMIT ?');
  // Keeps the best rows of one scoring version; rows of other versions, and old-scale rows, are untouched.
  const prune = db.prepare('DELETE FROM scores WHERE scoring_version = ?1 AND id NOT IN (SELECT id FROM scores WHERE scoring_version = ?1 ORDER BY score DESC, at ASC LIMIT ?2)');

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
    if (path === '/api/scores' && req.method === 'POST') {
      if (limited(clientIp(req), Date.now())) return json(res, 429, { error: 'rate limited' });
      let v;
      try { v = JSON.parse(await readBody(req)); } catch (e) { return json(res, e.status ?? 400, { error: 'bad request' }); }
      const unknownField = v !== null && typeof v === 'object' ? Object.keys(v).find((k) => !SCORE_POST_FIELDS.includes(k)) : undefined;
      if (unknownField !== undefined) return json(res, 400, { error: `unknown field: ${unknownField}` });
      if (!isKnownScoringVersion(v?.scoringVersion)) return json(res, 400, { error: 'bad scoringVersion' });
      const score = v?.score, wpm = v?.wpm;
      if (!Number.isInteger(score) || score < 1 || score > MAX_SCORE) return json(res, 400, { error: 'bad score' });
      if (!Number.isInteger(wpm) || wpm < 5 || wpm > 60) return json(res, 400, { error: 'bad wpm' });
      const hints = v?.hints;
      if (!(hints === undefined || (Number.isSafeInteger(hints) && hints >= 0 && hints <= MAX_SCORE))) return json(res, 400, { error: 'bad hints' });
      const name = cleanName(v?.name);
      // Server time, not client time: a client can't backdate itself above an earlier tie.
      insert.run(name || null, score, wpm, Date.now(), hints ?? null, v.scoringVersion);
      prune.run(v.scoringVersion, keepRows);
      return json(res, 201, { ok: true });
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
    const run = path === '/healthz' ? Promise.resolve(json(res, 200, { ok: true, scores: db.prepare('SELECT COUNT(*) n FROM scores').get().n }))
      : path.startsWith('/api/') ? api(req, res, path) : serveStatic(req, res, path);
    run.catch(() => { if (!res.headersSent) send(res, 500, 'server error'); else res.end(); });
  });
  server.on('close', () => db.close());
  return server;
}
