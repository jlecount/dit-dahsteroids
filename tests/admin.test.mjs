import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sampleGameRecord } from './fixtures/gameRecord.ts';
import { chunkRequestBody } from '../src/training/chunkQueue.ts';
import { localBucketStarts } from '../server/localBuckets.mjs';
import { chunksFor, execSql, postChunkAt, readRows, startServer, stopServer, tempDbPath, withServer } from './fixtures/serverHarness.mjs';

describe('country', () => {
  it('stores CF-IPCountry from the first chunk of a game', async () => {
    await withServer({}, async ({ dbPath, base }) => {
      const [first] = chunksFor(sampleGameRecord());
      expect((await postChunkAt(base, '5.5.5.1', first, Date.now(), { 'cf-ipcountry': 'DE' })).status).toBe(201);
      expect(readRows(dbPath, 'SELECT country FROM games')).toEqual([{ country: 'DE' }]);
    });
  });

  it('keeps the first country when a later chunk carries another', async () => {
    await withServer({}, async ({ dbPath, base }) => {
      const chunks = chunksFor(sampleGameRecord(), { gameId: randomUUID() });
      await postChunkAt(base, '5.5.5.2', chunks[0], Date.now(), { 'cf-ipcountry': 'DE' });
      await postChunkAt(base, '5.5.5.2', chunks[1], Date.now(), { 'cf-ipcountry': 'FR' });
      expect(readRows(dbPath, 'SELECT country FROM games')).toEqual([{ country: 'DE' }]);
    });
  });

  it('stores NULL when the header is absent', async () => {
    await withServer({}, async ({ dbPath, base }) => {
      const [first] = chunksFor(sampleGameRecord());
      await postChunkAt(base, '5.5.5.3', first);
      expect(readRows(dbPath, 'SELECT country FROM games')).toEqual([{ country: null }]);
    });
  });

  it('ignores CF-IPCountry when trustProxy is off', async () => {
    await withServer({ trustProxy: false }, async ({ dbPath, base }) => {
      const [first] = chunksFor(sampleGameRecord());
      await postChunkAt(base, '5.5.5.4', first, Date.now(), { 'cf-ipcountry': 'DE' });
      expect(readRows(dbPath, 'SELECT country FROM games')).toEqual([{ country: null }]);
    });
  });

  it('adds the country column to an existing games table', async () => {
    const dbPath = tempDbPath();
    execSql(dbPath, `CREATE TABLE games (
      game_id TEXT PRIMARY KEY, name TEXT, scoring_version TEXT, score INTEGER, client_score INTEGER,
      mode TEXT, difficulty TEXT, progressive INTEGER, wpm REAL, hints INTEGER, duration_seconds REAL,
      played_at INTEGER NOT NULL, client_played_at INTEGER NOT NULL, utc_offset_minutes INTEGER,
      received_at INTEGER NOT NULL, record TEXT, state TEXT NOT NULL CHECK (state IN ('playing','finished','quit')),
      ip TEXT, last_chunk_at INTEGER)`);
    const { server } = await startServer(dbPath);
    await stopServer(server);
    const columns = readRows(dbPath, 'PRAGMA table_info(games)').map((c) => c.name);
    expect(columns).toContain('country');
  });
});

describe('paused', () => {
  it('stores paused from each chunk', async () => {
    await withServer({}, async ({ dbPath, base }) => {
      const chunks = chunksFor(sampleGameRecord(), { gameId: randomUUID(), paused: true });
      await postChunkAt(base, '5.5.5.5', chunks[0]);
      expect(readRows(dbPath, 'SELECT paused FROM games')).toEqual([{ paused: 0 }]);
      await postChunkAt(base, '5.5.5.5', chunks[1]);
      expect(readRows(dbPath, 'SELECT paused FROM games')).toEqual([{ paused: 1 }]);
    });
  });

  it('treats a chunk without paused as paused', async () => {
    await withServer({}, async ({ dbPath, base }) => {
      const [first] = chunksFor(sampleGameRecord());
      delete first.paused;
      const res = await postChunkAt(base, '5.5.5.6', first);
      expect(res.status).toBe(201);
      expect(readRows(dbPath, 'SELECT paused FROM games')).toEqual([{ paused: 1 }]);
    });
  });

  it('adds the paused column to an existing games table', async () => {
    const dbPath = tempDbPath();
    execSql(dbPath, `CREATE TABLE games (
      game_id TEXT PRIMARY KEY, name TEXT, scoring_version TEXT, score INTEGER, client_score INTEGER,
      mode TEXT, difficulty TEXT, progressive INTEGER, wpm REAL, hints INTEGER, duration_seconds REAL,
      played_at INTEGER NOT NULL, client_played_at INTEGER NOT NULL, utc_offset_minutes INTEGER,
      received_at INTEGER NOT NULL, record TEXT, state TEXT NOT NULL CHECK (state IN ('playing','finished','quit')),
      ip TEXT, last_chunk_at INTEGER)`);
    const { server } = await startServer(dbPath);
    await stopServer(server);
    const columns = readRows(dbPath, 'PRAGMA table_info(games)').map((c) => c.name);
    expect(columns).toContain('paused');
  });
});

const ADMIN = { 'x-admin-request': '1' };
const postMaint = (base, query = '', headers = ADMIN) => fetch(`${base}/admin/maintenance_page${query}`, { method: 'POST', headers });
const health = async (base) => (await fetch(`${base}/healthz`)).json();
const expireGames = (dbPath) => execSql(dbPath, 'UPDATE games SET last_chunk_at = last_chunk_at - 80000');

describe('maintenance', () => {
  it('only_if_idle puts the page up when no game is active', async () => {
    await withServer({}, async ({ base }) => {
      expect((await postMaint(base, '?only_if_idle=true')).status).toBe(200);
      expect((await health(base)).maintenance).toBe(true);
    });
  });

  it('only_if_idle returns 424 with the active count and changes nothing', async () => {
    await withServer({}, async ({ base }) => {
      const [first] = chunksFor(sampleGameRecord());
      await postChunkAt(base, '6.6.6.1', first);
      const res = await postMaint(base, '?only_if_idle=true');
      expect(res.status).toBe(424);
      expect(await res.json()).toEqual({ active: 1 });
      expect((await health(base)).maintenance).toBe(false);
    });
  });

  it('a game with no chunk for 75 s is not active', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const [first] = chunksFor(sampleGameRecord());
      await postChunkAt(base, '6.6.6.2', first);
      expireGames(dbPath);
      expect((await postMaint(base, '?only_if_idle=true')).status).toBe(200);
    });
  });

  it('only_if_idle keeps an already-up page up and returns 424 when a game becomes active', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const [first] = chunksFor(sampleGameRecord());
      await postChunkAt(base, '6.6.6.3', first);
      expireGames(dbPath);
      expect((await postMaint(base, '')).status).toBe(200);
      execSql(dbPath, `UPDATE games SET last_chunk_at = ${Date.now()} WHERE state = 'playing'`);
      expect((await postMaint(base, '?only_if_idle=true')).status).toBe(424);
      expect((await health(base)).maintenance).toBe(true);
    });
  });

  it('only_if_idle on an already-up page with no active game returns 200', async () => {
    await withServer({}, async ({ base }) => {
      await postMaint(base, '');
      expect((await postMaint(base, '?only_if_idle=true')).status).toBe(200);
      expect((await health(base)).maintenance).toBe(true);
    });
  });

  it('dismiss takes the page down, and returns 200 when it was not up', async () => {
    await withServer({}, async ({ base }) => {
      expect((await postMaint(base, '?dismiss=true')).status).toBe(200);
      await postMaint(base, '');
      expect((await postMaint(base, '?dismiss=true')).status).toBe(200);
      expect((await health(base)).maintenance).toBe(false);
    });
  });

  it('rejects unknown parameters, bad values, and dismiss with only_if_idle', async () => {
    await withServer({}, async ({ base }) => {
      expect((await postMaint(base, '?x=1')).status).toBe(400);
      expect((await postMaint(base, '?only_if_idle=yes')).status).toBe(400);
      expect((await postMaint(base, '?dismiss=true&only_if_idle=true')).status).toBe(400);
      expect((await postMaint(base, '?dismiss=true&dismiss=true')).status).toBe(400);
      expect((await health(base)).maintenance).toBe(false);
    });
  });

  it('rejects admin POSTs without X-Admin-Request', async () => {
    await withServer({}, async ({ base }) => {
      const res = await postMaint(base, '?only_if_idle=true', {});
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'missing X-Admin-Request' });
      expect((await health(base)).maintenance).toBe(false);
    });
  });

  it('while up: navigations and API calls get 503 with Retry-After 60', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      await postMaint(base, '');
      for (const path of ['/', '/index.html']) {
        const res = await fetch(base + path);
        expect(res.status).toBe(503);
        expect(res.headers.get('retry-after')).toBe('60');
        expect(await res.text()).toContain('Down for a quick update. Back shortly.');
      }
      const [first] = chunksFor(sampleGameRecord());
      const post = await postChunkAt(base, '6.6.6.4', first);
      expect(post.status).toBe(503);
      expect(post.headers.get('retry-after')).toBe('60');
      expect(readRows(dbPath, 'SELECT COUNT(*) AS n FROM game_chunks')).toEqual([{ n: 0 }]);
      const scores = await fetch(`${base}/api/scores`);
      expect(scores.status).toBe(503);
      expect(await scores.json()).toEqual({ error: 'maintenance' });
      const clientConfig = await fetch(`${base}/api/client-config`);
      expect(clientConfig.status).toBe(503);
      expect(clientConfig.headers.get('retry-after')).toBe('60');
      const sentryTunnel = await fetch(`${base}/api/sentry`, { method: 'POST', body: 'envelope' });
      expect(sentryTunnel.status).toBe(503);
      expect(sentryTunnel.headers.get('retry-after')).toBe('60');
    });
  });

  it('while up: assets, /healthz and /admin keep working', async () => {
    await withServer({}, async ({ base }) => {
      await postMaint(base, '');
      expect((await fetch(`${base}/assets/a.js`)).status).toBe(200);
      expect((await fetch(`${base}/healthz`)).status).toBe(200);
      expect((await postMaint(base, '?dismiss=true')).status).toBe(200);
    });
  });

  it('a chunk whose body is still arriving when the page goes up is not stored', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const [first] = chunksFor(sampleGameRecord());
      const payload = Buffer.from(chunkRequestBody(first, Date.now()));
      const half = Math.floor(payload.length / 2);
      const url = new URL(`${base}/api/games`);
      const req = http.request({
        host: url.hostname, port: url.port, path: url.pathname, method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': payload.length, 'cf-connecting-ip': '7.7.7.1' },
      });
      const response = new Promise((resolve, reject) => { req.on('response', resolve); req.on('error', reject); });
      req.write(payload.subarray(0, half));
      await new Promise((r) => setTimeout(r, 100));
      expect((await postMaint(base, '?only_if_idle=true')).status).toBe(200);
      req.end(payload.subarray(half));
      const res = await response;
      res.resume();
      expect(res.statusCode).toBe(503);
      expect(readRows(dbPath, 'SELECT COUNT(*) AS n FROM game_chunks')).toEqual([{ n: 0 }]);
    });
  });

  it('stays up after a restart', async () => {
    const dbPath = tempDbPath();
    const first = await startServer(dbPath);
    await postMaint(first.base, '');
    await stopServer(first.server);
    const second = await startServer(dbPath);
    try {
      expect((await fetch(second.base + '/')).status).toBe(503);
    } finally {
      await stopServer(second.server);
    }
  });
});

describe('stats', () => {
  const DAY = 86_400_000;
  const sqlValue = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
  // Inserts one games row. Only the columns given are set; every other column takes its default.
  const seedGame = (dbPath, row) => {
    const cols = { game_id: row.gameId ?? randomUUID(), received_at: row.playedAt, client_played_at: row.playedAt, ...toColumns(row) };
    execSql(dbPath, `INSERT INTO games (${Object.keys(cols).join(', ')}) VALUES (${Object.values(cols).map(sqlValue).join(', ')})`);
  };
  const toColumns = ({ name, state, playedAt, durationSeconds, lastChunkAt, ip, country, mode, difficulty, progressive, hints, wpm, paused }) => ({
    name: name ?? null, state, played_at: playedAt, duration_seconds: durationSeconds ?? null, last_chunk_at: lastChunkAt ?? null,
    ip: ip ?? null, country: country ?? null, mode: mode ?? null, difficulty: difficulty ?? null, progressive: progressive ?? null,
    hints: hints ?? null, wpm: wpm ?? null, paused: paused ?? null,
  });
  const getStats = async (base, range, tz = 'UTC') => {
    const params = new URLSearchParams();
    if (range) params.set('range', range);
    params.set('tz', tz);
    return (await fetch(`${base}/admin/api/stats?${params}`)).json();
  };
  const HOUR = 3_600_000;
  const zeros = (n = 7) => new Array(n).fill(0);

  it('defaults to 7 zero-filled daily buckets ending today', async () => {
    await withServer({}, async ({ base }) => {
      const stats = await getStats(base);
      expect(stats.range).toBe('7d');
      expect(stats.bucket).toBe('day');
      expect(stats.buckets).toHaveLength(7);
      expect(stats.buckets.at(-1).start).toBeLessThanOrEqual(Date.now());
      expect(stats.buckets.at(-1).start + DAY).toBeGreaterThan(Date.now());
      expect(stats.buckets[1].start - stats.buckets[0].start).toBe(DAY);
      expect(stats.gamesPerBucket).toEqual({ started: zeros(7), finished: zeros(7), abandoned: zeros(7) });
      expect(stats.uniqueIpsPerBucket).toEqual(zeros(7));
      expect(stats.today).toEqual({ started: 0, uniqueIps: 0 });
      expect(stats.playingNow).toBe(0);
      expect(stats.countries).toEqual([]);
      expect(stats.settings.wpm).toEqual([]);
      expect(stats.players).toEqual([]);
      expect(stats.unnamedGames).toBe(0);
    });
  });

  it.each([
    ['1d', 'hour', 24, HOUR],
    ['3d', '3h', 24, 3 * HOUR],
    ['7d', 'day', 7, DAY],
    ['30d', 'day', 30, DAY],
    ['90d', 'day', 90, DAY],
  ])('range %s has %s buckets, the last containing now', async (range, bucket, count, size) => {
    await withServer({}, async ({ base }) => {
      const before = Date.now();
      const stats = await getStats(base, range);
      expect(stats.range).toBe(range);
      expect(stats.bucket).toBe(bucket);
      expect(stats.buckets).toHaveLength(count);
      stats.buckets.forEach((b, i) => {
        if (i > 0) expect(b.start - stats.buckets[i - 1].start).toBe(size);
      });
      const last = stats.buckets.at(-1);
      expect(last.start).toBeLessThanOrEqual(before);
      expect(last.start + size).toBeGreaterThan(before);
    });
  });

  it.each(['1d', '3d', '7d', '30d', '90d'])('range %s counts a game at the window start and not one just before it', async (range) => {
    await withServer({}, async ({ base, dbPath }) => {
      const windowStart = (await getStats(base, range)).buckets[0].start;
      seedGame(dbPath, { state: 'finished', playedAt: windowStart });
      seedGame(dbPath, { state: 'finished', playedAt: windowStart - 1 });
      const stats = await getStats(base, range);
      expect(stats.gamesPerBucket.started[0]).toBe(1);
      expect(stats.gamesPerBucket.started.reduce((a, b) => a + b, 0)).toBe(1);
    });
  });

  it.each(['?range=bad', '?range=', '?range=7D', '?range=7d&range=7d', '?range=1w'])('rejects %s with 400', async (query) => {
    await withServer({}, async ({ base }) => {
      const res = await fetch(`${base}/admin/api/stats${query}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad range' });
    });
  });

  it.each(['', '?range=7d', '?range=7d&tz=', '?range=7d&tz=Mars%2FOlympus', '?range=7d&tz=UTC&tz=UTC'])('rejects %s with 400 bad tz', async (query) => {
    await withServer({}, async ({ base }) => {
      const res = await fetch(`${base}/admin/api/stats${query}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad tz' });
    });
  });

  it('the bucket join uses a games.played_at index instead of scanning games once per bucket', async () => {
    await withServer({}, async ({ dbPath }) => {
      const indexes = readRows(dbPath, "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'games_played_at'");
      expect(indexes).toEqual([{ name: 'games_played_at' }]);
      const plan = readRows(dbPath, `EXPLAIN QUERY PLAN
        WITH bucket_edges(i, s, e) AS (VALUES (0, 0, 1), (1, 1, 2))
        SELECT b.i, COUNT(*) FROM bucket_edges b JOIN games g ON g.played_at >= b.s AND g.played_at < b.e GROUP BY b.i`);
      expect(plan.map((row) => row.detail).join('\n')).toMatch(/USING (COVERING )?INDEX games_played_at/);
    });
  });

  it('checks the range before the zone', async () => {
    await withServer({}, async ({ base }) => {
      const res = await fetch(`${base}/admin/api/stats?range=bad`);
      expect(await res.json()).toEqual({ error: 'bad range' });
    });
  });

  it('buckets follow the request zone: a game at local midnight is in the day bucket that starts there', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const { buckets } = await getStats(base, '7d', 'America/Los_Angeles');
      seedGame(dbPath, { state: 'finished', playedAt: buckets[6].start });
      seedGame(dbPath, { state: 'finished', playedAt: buckets[6].start - 1 });
      const stats = await getStats(base, '7d', 'America/Los_Angeles');
      expect(stats.gamesPerBucket.started[6]).toBe(1);
      expect(stats.gamesPerBucket.started[5]).toBe(1);
      expect(stats.gamesPerBucket.started.reduce((a, b) => a + b, 0)).toBe(2);
    });
  });

  it('countries and settings follow the range', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      seedGame(dbPath, { state: 'finished', playedAt: Date.now() - 2 * DAY, ip: 'a', country: 'DE', mode: 'receive' });
      const narrow = await getStats(base, '1d');
      expect(narrow.countries).toEqual([]);
      expect(narrow.settings.mode).toEqual({});
      const wide = await getStats(base, '7d');
      expect(wide.countries).toEqual([{ country: 'DE', uniqueIps: 1 }]);
      expect(wide.settings.mode).toEqual({ receive: 1 });
    });
  });

  it('today counts the current local day whatever the range', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const localMidnight = localBucketStarts('day', 1, Date.now(), 'America/Los_Angeles').starts[0];
      seedGame(dbPath, { state: 'finished', playedAt: localMidnight, ip: 'a' });
      seedGame(dbPath, { state: 'finished', playedAt: localMidnight - 1, ip: 'b' });
      for (const range of ['1d', '90d']) {
        expect((await getStats(base, range, 'America/Los_Angeles')).today).toEqual({ started: 1, uniqueIps: 1 });
      }
    });
  });

  it('counts started, finished and abandoned per bucket', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const now = Date.now();
      seedGame(dbPath, { state: 'finished', playedAt: now });
      seedGame(dbPath, { state: 'finished', playedAt: now });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now - 11 * 60_000 });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now, paused: 0 });
      seedGame(dbPath, { state: 'finished', playedAt: now - 31 * DAY });
      const stats = await getStats(base);
      const last = 6;
      expect(stats.gamesPerBucket.started[last]).toBe(4);
      expect(stats.gamesPerBucket.finished[last]).toBe(2);
      expect(stats.gamesPerBucket).not.toHaveProperty('quit');
      expect(stats.gamesPerBucket.abandoned[last]).toBe(1);
      expect(stats.playingNow).toBe(1);
      expect(stats.gamesPerBucket.started.reduce((a, b) => a + b, 0)).toBe(4);
    });
  });

  it('playingNow counts running games, pausedNow counts paused ones, and only running games block maintenance', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const now = Date.now();
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now, paused: 0 });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now - 60_000, paused: 0 });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now, paused: 1 });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now - 80_000, paused: 0 });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now - 80_000, paused: 1 });
      const stats = await getStats(base);
      const res = await postMaint(base, '?only_if_idle=true');
      expect(stats.playingNow).toBe(2);
      expect(stats.pausedNow).toBe(2);
      expect(res.status).toBe(424);
      expect(await res.json()).toEqual({ active: 2 });
    });
  });

  it('a paused player does not block maintenance', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      seedGame(dbPath, { state: 'playing', playedAt: Date.now(), lastChunkAt: Date.now(), paused: 1 });
      expect((await postMaint(base, '?only_if_idle=true')).status).toBe(200);
    });
  });

  it('reports the WPM bucket width the histogram is built from', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      seedGame(dbPath, { state: 'finished', playedAt: Date.now(), wpm: 23.4 });
      const stats = await getStats(base);
      expect(stats.settings.wpm).toEqual([{ from: 20, count: 1 }]);
      expect(stats.settings.wpmBucketWidth).toBe(5);
    });
  });

  it('counts unique IPs per bucket and by country', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const now = Date.now();
      seedGame(dbPath, { state: 'finished', playedAt: now, ip: 'a', country: 'DE' });
      seedGame(dbPath, { state: 'finished', playedAt: now, ip: 'a', country: 'DE' });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now, ip: 'b', country: null });
      const stats = await getStats(base);
      expect(stats.uniqueIpsPerBucket[6]).toBe(2);
      expect(stats.countries).toEqual([{ country: 'DE', uniqueIps: 1 }, { country: 'unknown', uniqueIps: 1 }]);
    });
  });

  it('counts settings over finished games only', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const now = Date.now();
      seedGame(dbPath, { state: 'finished', playedAt: now, mode: 'receive', difficulty: 'medium', progressive: 1, hints: 2, wpm: 22 });
      seedGame(dbPath, { state: 'finished', playedAt: now, mode: 'send', difficulty: null, progressive: 0, hints: 0, wpm: 18 });
      seedGame(dbPath, { state: 'playing', playedAt: now, lastChunkAt: now, mode: 'receive' });
      const { settings } = await getStats(base);
      expect(settings.mode).toEqual({ receive: 1, send: 1 });
      expect(settings.difficulty).toEqual({ medium: 1, unknown: 1 });
      expect(settings.progressive).toEqual({ on: 1, off: 1, unknown: 0 });
      expect(settings.hints).toEqual({ used: 1, none: 1 });
      expect(settings.wpm).toEqual([{ from: 15, count: 1 }, { from: 20, count: 1 }]);
    });
  });

  it('lists players in the window with per-bucket and all-time figures', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const now = Date.now();
      const todayStart = Math.floor(now / DAY) * DAY;
      const old = todayStart - 20 * DAY;
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: old, country: 'FR' });
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: todayStart - 3 * DAY + 1000, durationSeconds: 100, country: 'US' });
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: todayStart, durationSeconds: 300, country: 'US' });
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: now, durationSeconds: 600, country: 'DE' });
      seedGame(dbPath, { name: 'BRAVO', state: 'playing', playedAt: now, lastChunkAt: now });
      seedGame(dbPath, { name: 'CHARLIE', state: 'finished', playedAt: old, durationSeconds: 50 });
      seedGame(dbPath, { name: null, state: 'finished', playedAt: now });
      seedGame(dbPath, { name: '', state: 'finished', playedAt: now });
      seedGame(dbPath, { name: null, state: 'finished', playedAt: old });

      const stats = await getStats(base, '7d');
      expect(stats.players.map((p) => p.name)).toEqual(['ALPHA', 'BRAVO']);
      expect(stats.unnamedGames).toBe(2);
      expect(stats.players[0]).toEqual({
        name: 'ALPHA', perBucket: [0, 0, 0, 1, 0, 0, 2], activeBuckets: 2, games: 3, gamesAll: 4,
        firstSeen: old, lastSeen: now, secondsPlayed: 1000, country: 'DE', isNew: false, registered: false, emailUnconfirmed: false, ips: [], countries: [
          { country: 'US', games: 2 }, { country: 'DE', games: 1 },
        ],
      });
      expect(stats.players[1]).toEqual({
        name: 'BRAVO', perBucket: [0, 0, 0, 0, 0, 0, 1], activeBuckets: 1, games: 1, gamesAll: 1,
        firstSeen: now, lastSeen: now, secondsPlayed: 0, country: null, isNew: true, registered: false, emailUnconfirmed: false, ips: [], countries: [],
      });
      expect((await getStats(base, '30d')).players.map((p) => p.name)).toEqual(['ALPHA', 'BRAVO', 'CHARLIE']);
    });
  });

  it('lists the IPs a player used in the window with games from each, most games first', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const now = Date.now();
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: now - 30 * DAY, ip: '9.9.9.9' });
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: now, ip: '2.2.2.2' });
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: now, ip: '1.1.1.1' });
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: now, ip: '2.2.2.2' });
      seedGame(dbPath, { name: 'ALPHA', state: 'finished', playedAt: now, ip: null });
      seedGame(dbPath, { name: 'BRAVO', state: 'finished', playedAt: now, ip: '3.3.3.3' });
      const { players } = await getStats(base, '7d');
      expect(players[0].ips).toEqual([{ ip: '2.2.2.2', games: 2 }, { ip: '1.1.1.1', games: 1 }]);
      expect(players[1].ips).toEqual([{ ip: '3.3.3.3', games: 1 }]);
    });
  });

  it('a player first seen exactly at the window start is new', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const windowStart = (await getStats(base, '1d')).buckets[0].start;
      seedGame(dbPath, { name: 'EDGE', state: 'finished', playedAt: windowStart });
      seedGame(dbPath, { name: 'BEFORE', state: 'finished', playedAt: windowStart - 1 });
      seedGame(dbPath, { name: 'BEFORE', state: 'finished', playedAt: windowStart });
      const { players } = await getStats(base, '1d');
      expect(players.map((p) => [p.name, p.isNew])).toEqual([['BEFORE', false], ['EDGE', true]]);
    });
  });

  it('counts registered callsigns and all named callsigns, and marks registered players', async () => {
    await withServer({}, async ({ base, dbPath }) => {
      const now = Date.now();
      const registration = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callsign: 'K1ABC', password: 'correct horse', email: 'op@example.com' }),
      });
      expect(registration.status).toBe(201);
      seedGame(dbPath, { name: 'K1ABC', state: 'finished', playedAt: now });
      seedGame(dbPath, { name: 'W1AW', state: 'finished', playedAt: now });
      seedGame(dbPath, { name: 'N0OLD', state: 'finished', playedAt: now - 400 * DAY });
      seedGame(dbPath, { name: null, state: 'finished', playedAt: now });

      const stats = await getStats(base, '7d');
      expect(stats.registeredCount).toBe(1);
      expect(stats.callsignCount).toBe(3);
      expect(stats.players.map((p) => [p.name, p.registered])).toEqual([['K1ABC', true], ['W1AW', false]]);
      // The registration's address is pending until its link is used, so the account is registered but not confirmed.
      expect(stats.players.map((p) => [p.name, p.emailUnconfirmed])).toEqual([['K1ABC', true], ['W1AW', false]]);
    });
  });

  it('counts no registrations or callsigns on an empty database', async () => {
    await withServer({}, async ({ base }) => {
      const stats = await getStats(base, '7d');
      expect(stats.registeredCount).toBe(0);
      expect(stats.callsignCount).toBe(0);
    });
  });

  describe('live timeline', () => {
    const MINUTE = 60_000;
    // Inserts one game_chunks row. `body` is the chunk body as the server stores it.
    const seedChunk = (dbPath, gameId, seq, receivedAt, body) => execSql(dbPath, `INSERT INTO game_chunks (game_id, seq, body, received_at)
      VALUES (${sqlValue(gameId)}, ${seq}, ${sqlValue(JSON.stringify({ gameId, seq, ...body }))}, ${receivedAt})`);

    it('liveTimeline lists games with a chunk in the last hour, newest first', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameA = randomUUID();
        const gameB = randomUUID();
        seedGame(dbPath, { gameId: gameA, state: 'playing', playedAt: now - 50 * MINUTE, lastChunkAt: now - 49 * MINUTE });
        seedGame(dbPath, { gameId: gameB, state: 'playing', playedAt: now - MINUTE, lastChunkAt: now - MINUTE });
        seedChunk(dbPath, gameA, 0, now - 50 * MINUTE, { paused: false });
        seedChunk(dbPath, gameA, 1, now - 49 * MINUTE, { paused: false });
        seedChunk(dbPath, gameB, 0, now - MINUTE, { paused: false });
        const { liveTimeline } = await getStats(base);
        expect(liveTimeline.games.map((g) => g.gameId)).toEqual([gameB, gameA]);
        expect(liveTimeline.end - liveTimeline.start).toBe(3_600_000);
      });
    });

    it('liveTimeline fails for a playing game without last_chunk_at', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameId = randomUUID();
        seedGame(dbPath, { gameId, state: 'playing', playedAt: now - MINUTE });
        seedChunk(dbPath, gameId, 0, now - 10_000, { paused: false });
        const res = await fetch(`${base}/admin/api/stats?tz=UTC`);
        expect(res.status).toBe(500);
      });
    });

    it('liveTimeline segments use only in-window chunks, drops games with none, and treats missing paused as paused', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameC = randomUUID();
        const gameD = randomUUID();
        seedGame(dbPath, { gameId: gameC, state: 'finished', playedAt: now - 70 * MINUTE, lastChunkAt: now - 2 * MINUTE });
        seedGame(dbPath, { gameId: gameD, state: 'playing', playedAt: now - 90 * MINUTE });
        seedChunk(dbPath, gameC, 0, now - 70 * MINUTE, { paused: false });
        seedChunk(dbPath, gameC, 1, now - 3 * MINUTE, { paused: false });
        seedChunk(dbPath, gameC, 2, now - 2 * MINUTE, {});
        seedChunk(dbPath, gameD, 0, now - 90 * MINUTE, { paused: false });
        const { liveTimeline } = await getStats(base);
        expect(liveTimeline.games.map((g) => g.gameId)).toEqual([gameC]);
        expect(liveTimeline.games[0].segments).toEqual([
          { from: now - 3 * MINUTE, to: now - 2 * MINUTE, paused: false },
          { from: now - 2 * MINUTE, to: now - 2 * MINUTE, paused: true },
        ]);
        expect(liveTimeline.games[0]).not.toHaveProperty('chunks');
      });
    });

    it('liveTimeline splits segments on a paused flip, touching at the flip chunk', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const t0 = now - 10 * MINUTE;
        const gameE = randomUUID();
        seedGame(dbPath, { gameId: gameE, state: 'finished', playedAt: t0, lastChunkAt: t0 + 120_000 });
        seedChunk(dbPath, gameE, 0, t0, { paused: false });
        seedChunk(dbPath, gameE, 1, t0 + 30_000, { paused: false });
        seedChunk(dbPath, gameE, 2, t0 + 60_000, { paused: true });
        seedChunk(dbPath, gameE, 3, t0 + 90_000, { paused: true });
        seedChunk(dbPath, gameE, 4, t0 + 120_000, { paused: false });
        const { liveTimeline } = await getStats(base);
        expect(liveTimeline.games[0].segments).toEqual([
          { from: t0, to: t0 + 60_000, paused: false },
          { from: t0 + 60_000, to: t0 + 120_000, paused: true },
          { from: t0 + 120_000, to: t0 + 120_000, paused: false },
        ]);
      });
    });

    it('liveTimeline splits segments on a gap over 75 s, ending at the last chunk before it', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const t0 = now - 10 * MINUTE;
        const gameG = randomUUID();
        seedGame(dbPath, { gameId: gameG, state: 'finished', playedAt: t0, lastChunkAt: t0 + 106_000 });
        seedChunk(dbPath, gameG, 0, t0, { paused: false });
        seedChunk(dbPath, gameG, 1, t0 + 30_000, { paused: false });
        seedChunk(dbPath, gameG, 2, t0 + 106_000, { paused: false });
        const { liveTimeline } = await getStats(base);
        expect(liveTimeline.games[0].segments).toEqual([
          { from: t0, to: t0 + 30_000, paused: false },
          { from: t0 + 106_000, to: t0 + 106_000, paused: false },
        ]);
      });
    });

    it('liveTimeline extends the last segment to now for playing and paused games only', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameA = randomUUID();
        const gameB = randomUUID();
        const gameC = randomUUID();
        seedGame(dbPath, { gameId: gameA, state: 'playing', playedAt: now - 60_000, lastChunkAt: now - 30_000, paused: 0 });
        seedChunk(dbPath, gameA, 0, now - 60_000, { paused: false });
        seedChunk(dbPath, gameA, 1, now - 30_000, { paused: false });
        seedGame(dbPath, { gameId: gameB, state: 'playing', playedAt: now - 90_000, lastChunkAt: now - 90_000, paused: 0 });
        seedChunk(dbPath, gameB, 0, now - 90_000, { paused: false });
        seedGame(dbPath, { gameId: gameC, state: 'playing', playedAt: now - 30_000, lastChunkAt: now - 30_000, paused: 1 });
        seedChunk(dbPath, gameC, 0, now - 30_000, { paused: true });
        const { liveTimeline } = await getStats(base);
        const byId = Object.fromEntries(liveTimeline.games.map((g) => [g.gameId, g]));
        expect(byId[gameA].segments).toEqual([{ from: now - 60_000, to: liveTimeline.end, paused: false }]);
        expect(byId[gameB].segments).toEqual([{ from: now - 90_000, to: now - 90_000, paused: false }]);
        expect(byId[gameC].segments).toEqual([{ from: now - 30_000, to: liveTimeline.end, paused: true }]);
      });
    });

    it('liveTimeline reports name and status', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameK = randomUUID();
        seedGame(dbPath, { gameId: gameK, name: 'K1ABC', state: 'finished', playedAt: now - MINUTE });
        seedChunk(dbPath, gameK, 0, now - MINUTE, { paused: false });
        const { liveTimeline } = await getStats(base);
        expect(liveTimeline.games[0]).toMatchObject({ name: 'K1ABC', status: 'finished' });
        expect(liveTimeline.games[0]).not.toHaveProperty('state');
      });
    });

    it('liveTimeline derives status from state, last chunk age and paused', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const ids = Object.fromEntries(['P', 'Q', 'N', 'S', 'A', 'F'].map((key) => [key, randomUUID()]));
        const seedLive = (key, state, lastChunkAt, paused, body) => {
          seedGame(dbPath, { gameId: ids[key], state, playedAt: lastChunkAt - MINUTE, lastChunkAt, paused });
          seedChunk(dbPath, ids[key], 0, lastChunkAt, body);
        };
        seedLive('P', 'playing', now - 10_000, 0, { paused: false });
        seedLive('Q', 'playing', now - 10_000, 1, { paused: true });
        seedLive('N', 'playing', now - 10_000, null, {});
        seedLive('S', 'playing', now - 90_000, 0, { paused: false });
        seedLive('A', 'playing', now - 11 * MINUTE, 0, { paused: false });
        seedLive('F', 'finished', now - 20 * MINUTE, 0, { paused: false });
        const { liveTimeline, playingNow, pausedNow } = await getStats(base);
        const statusById = Object.fromEntries(liveTimeline.games.map((g) => [g.gameId, g.status]));
        expect(statusById).toEqual({
          [ids.P]: 'playing', [ids.Q]: 'paused', [ids.N]: 'paused', [ids.S]: 'silent',
          [ids.A]: 'abandoned', [ids.F]: 'finished',
        });
        expect(playingNow).toBe(liveTimeline.games.filter((g) => g.status === 'playing').length);
        expect(pausedNow).toBe(liveTimeline.games.filter((g) => g.status === 'paused').length);
      });
    });

    it('liveTimeline reports playedAt and lastChunkAt from the games row', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameL = randomUUID();
        seedGame(dbPath, { gameId: gameL, state: 'playing', playedAt: now - 85 * MINUTE, lastChunkAt: now - MINUTE, paused: 0 });
        seedChunk(dbPath, gameL, 0, now - MINUTE, { paused: false });
        const { liveTimeline } = await getStats(base);
        expect(liveTimeline.games[0]).toMatchObject({ playedAt: now - 85 * MINUTE, lastChunkAt: now - MINUTE });
      });
    });

    it('liveTimeline sets abandonedAt only for abandoned games', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameA = randomUUID();
        const gameP = randomUUID();
        const gameS = randomUUID();
        const gameF = randomUUID();
        seedGame(dbPath, { gameId: gameA, state: 'playing', playedAt: now - 20 * MINUTE, lastChunkAt: now - 11 * MINUTE, paused: 0 });
        seedChunk(dbPath, gameA, 0, now - 11 * MINUTE, { paused: false });
        seedGame(dbPath, { gameId: gameP, state: 'playing', playedAt: now - 5 * MINUTE, lastChunkAt: now - 10_000, paused: 0 });
        seedChunk(dbPath, gameP, 0, now - 10_000, { paused: false });
        seedGame(dbPath, { gameId: gameS, state: 'playing', playedAt: now - 5 * MINUTE, lastChunkAt: now - 90_000, paused: 0 });
        seedChunk(dbPath, gameS, 0, now - 90_000, { paused: false });
        seedGame(dbPath, { gameId: gameF, state: 'finished', playedAt: now - 30 * MINUTE, lastChunkAt: now - 20 * MINUTE, paused: 0 });
        seedChunk(dbPath, gameF, 0, now - 20 * MINUTE, { paused: false });
        const { liveTimeline } = await getStats(base);
        const byId = Object.fromEntries(liveTimeline.games.map((g) => [g.gameId, g]));
        expect(byId[gameA].abandonedAt).toBe(now - 11 * MINUTE + 600_000);
        expect([byId[gameP].abandonedAt, byId[gameS].abandonedAt, byId[gameF].abandonedAt]).toEqual([null, null, null]);
      });
    });

    it('liveTimeline pausedSince is the start of the trailing paused run, looked up beyond the window', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameR = randomUUID();
        const gameO = randomUUID();
        seedGame(dbPath, { gameId: gameR, state: 'playing', playedAt: now - 90 * MINUTE, lastChunkAt: now - 30_000, paused: 1 });
        seedChunk(dbPath, gameR, 0, now - 80 * MINUTE, { paused: false });
        seedChunk(dbPath, gameR, 1, now - 75 * MINUTE, { paused: true });
        seedChunk(dbPath, gameR, 2, now - 70 * MINUTE, { paused: true });
        seedChunk(dbPath, gameR, 3, now - 30_000, { paused: true });
        seedGame(dbPath, { gameId: gameO, state: 'playing', playedAt: now - 5 * MINUTE, lastChunkAt: now - 10_000, paused: 0 });
        seedChunk(dbPath, gameO, 0, now - 10_000, { paused: false });
        const { liveTimeline } = await getStats(base);
        const byId = Object.fromEntries(liveTimeline.games.map((g) => [g.gameId, g]));
        expect(byId[gameR].pausedSince).toBe(now - 75 * MINUTE);
        expect(byId[gameO].pausedSince).toBeNull();
      });
    });

    it('liveTimeline pausedSince counts chunks without paused as paused', async () => {
      await withServer({}, async ({ base, dbPath }) => {
        const now = Date.now();
        const gameT = randomUUID();
        seedGame(dbPath, { gameId: gameT, state: 'playing', playedAt: now - 10 * MINUTE, lastChunkAt: now - 30_000, paused: 1 });
        seedChunk(dbPath, gameT, 0, now - 5 * MINUTE, { paused: false });
        seedChunk(dbPath, gameT, 1, now - 4 * MINUTE, {});
        seedChunk(dbPath, gameT, 2, now - 30_000, { paused: true });
        const { liveTimeline } = await getStats(base);
        expect(liveTimeline.games[0].pausedSince).toBe(now - 4 * MINUTE);
      });
    });
  });

  it('GET /admin/api/stats includes maintenance state', async () => {
    await withServer({}, async ({ base }) => {
      expect((await getStats(base)).maintenance).toEqual({ up: false, since: null });
      await postMaint(base, '');
      const { maintenance, sentryIssuesUrl } = await getStats(base);
      expect(maintenance.up).toBe(true);
      expect(typeof maintenance.since).toBe('number');
      expect(sentryIssuesUrl).toBeNull();
    });
  });

  it('GET /admin serves admin.html, also while maintenance is up', async () => {
    await withServer({}, async ({ base }) => {
      const before = await fetch(`${base}/admin`);
      expect(before.status).toBe(200);
      expect(before.headers.get('cache-control')).toBe('no-cache');
      expect(await before.text()).toContain('<h1>admin</h1>');
      await postMaint(base, '');
      const during = await fetch(`${base}/admin`);
      expect(during.status).toBe(200);
      expect(await during.text()).toContain('<h1>admin</h1>');
    });
  });
});

describe('admin page routes', () => {
  it('GET and HEAD serve the admin page at /admin', async () => {
    await withServer({}, async ({ base }) => {
      const get = await fetch(`${base}/admin`);
      expect(get.status).toBe(200);
      expect(get.headers.get('cache-control')).toBe('no-cache');
      expect(await get.text()).toContain('<h1>admin</h1>');
      const head = await fetch(`${base}/admin`, { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.headers.get('content-type')).toContain('text/html');
      expect(await head.text()).toBe('');
    });
  });

  // The page's asset URLs are relative (vite base './'), so at /admin/ they would resolve under /admin/assets/.
  it('/admin/ redirects to /admin', async () => {
    await withServer({}, async ({ base }) => {
      for (const method of ['GET', 'HEAD']) {
        const res = await fetch(`${base}/admin/`, { method, redirect: 'manual' });
        expect(res.status).toBe(301);
        expect(res.headers.get('location')).toBe('/admin');
      }
    });
  });

  it('/admin.html is not served', async () => {
    await withServer({}, async ({ base }) => {
      expect((await fetch(`${base}/admin.html`)).status).toBe(404);
    });
  });
});
