import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sampleGameRecord } from './fixtures/gameRecord.ts';
import { chunkRequestBody } from '../src/training/chunkQueue.ts';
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
