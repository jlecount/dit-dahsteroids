import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.mjs';
import { fakeAuth } from './fixtures/authOptions.mjs';
import { parsePlayerPath } from '../server/playerState.mjs';
import { GameChunker } from '../src/training/gameChunker.ts';
import { chunkRequestBody } from '../src/training/chunkQueue.ts';
import { sampleGameRecord } from './fixtures/gameRecord.ts';

const tempDbPath = () => join(mkdtempSync(join(tmpdir(), 'dd-players-')), 'db.sqlite');

const startServer = async (dbPath, rateLimitPerMin = 1000) => {
  const server = createApp({ dbPath, distDir: join(dbPath, '..', 'dist'), trustProxy: true, rateLimitPerMin, sentry: null, sentryIssuesUrl: null, auth: fakeAuth() });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
};
const stopServer = (server) => new Promise((r) => server.close(r));

describe('parsePlayerPath', () => {
  it('reads the callsign and resource', () => {
    expect(parsePlayerPath('/api/players/K1ABC/settings')).toEqual({ callsign: 'K1ABC', resource: 'settings' });
  });
  it('decodes a callsign with a slash', () => {
    expect(parsePlayerPath('/api/players/K1ABC%2FP/progress')).toEqual({ callsign: 'K1ABC/P', resource: 'progress' });
  });
  it('rejects a callsign that cleanName would change or that is empty or undecodable', () => {
    for (const path of ['/api/players/k1abc/settings', '/api/players/K1%20ABC/settings', '/api/players/%E0%A4%A/settings', '/api/players//settings']) {
      expect(parsePlayerPath(path)).toEqual({ error: 'bad callsign' });
    }
  });
  it('returns null for an unknown resource or an unrelated path', () => {
    expect(parsePlayerPath('/api/players/K1ABC/other')).toBeNull();
    expect(parsePlayerPath('/api/scores')).toBeNull();
  });
});

describe('server: player state routes skeleton', () => {
  let dbPath, server, base;
  beforeEach(async () => {
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath));
  });
  afterEach(() => stopServer(server));

  it('answers 400 bad callsign for a lowercase callsign', async () => {
    const res = await fetch(`${base}/api/players/k1abc/settings`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad callsign' });
  });
  it('answers 404 for an unknown player resource', async () => {
    const res = await fetch(`${base}/api/players/K1ABC/nothing`);
    expect(res.status).toBe(404);
  });
});


describe('server: per-callsign settings', () => {
  let dbPath, server, base;
  beforeEach(async () => {
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath));
  });
  afterEach(() => stopServer(server));

  const putSettings = (path, body, headers = {}) => fetch(`${base}${path}`, {
    method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers },
  });
  const getSettings = (path) => fetch(`${base}${path}`);

  it('stores a record and returns it on GET', async () => {
    expect((await putSettings('/api/players/K1ABC/settings', { config: { wpm: 22, kochLength: 5 }, themeId: 'amber' })).status).toBe(204);
    const res = await getSettings('/api/players/K1ABC/settings');
    expect(res.status).toBe(200);
    const record = await res.json();
    expect(record.config).toEqual({ wpm: 22, kochLength: 5 });
    expect(record.themeId).toBe('amber');
    expect(typeof record.updatedAt).toBe('number');
  });
  it('keeps the newest write', async () => {
    await putSettings('/api/players/K1ABC/settings', { config: { wpm: 22 }, themeId: 'amber' });
    await putSettings('/api/players/K1ABC/settings', { config: { wpm: 30 }, themeId: null });
    const record = await (await getSettings('/api/players/K1ABC/settings')).json();
    expect(record.config).toEqual({ wpm: 30 });
    expect(record.themeId).toBeNull();
  });
  it('answers 404 for a callsign with no record', async () => {
    expect((await getSettings('/api/players/NOBODY/settings')).status).toBe(404);
  });
  it('round-trips a callsign with a slash', async () => {
    expect((await putSettings('/api/players/K1ABC%2FP/settings', { config: { wpm: 18 }, themeId: null })).status).toBe(204);
    expect((await getSettings('/api/players/K1ABC%2FP/settings')).status).toBe(200);
  });
  it('rejects a body with a non-object config, an unknown key, or a bad themeId as bad settings', async () => {
    for (const body of [{ config: [1], themeId: null }, { config: {}, themeId: null, extra: 1 }, { config: {}, themeId: 3 }]) {
      const res = await putSettings('/api/players/K1ABC/settings', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad settings' });
    }
  });
  it('rejects unparseable JSON as bad request', async () => {
    const res = await putSettings('/api/players/K1ABC/settings', 'not json');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad request' });
  });
  it('answers 413 for a body over the settings limit', async () => {
    const res = await putSettings('/api/players/K1ABC/settings', { config: { pad: 'x'.repeat(17 * 1024) }, themeId: null });
    expect(res.status).toBe(413);
  });
  it('refuses a lowercase callsign and leaves the stored record unchanged', async () => {
    await putSettings('/api/players/K1ABC/settings', { config: { wpm: 22 }, themeId: null });
    expect((await putSettings('/api/players/k1abc/settings', { config: { wpm: 99 }, themeId: null })).status).toBe(400);
    expect((await (await getSettings('/api/players/K1ABC/settings')).json()).config).toEqual({ wpm: 22 });
  });
  it('answers 405 for an unsupported method on settings', async () => {
    expect((await fetch(`${base}/api/players/K1ABC/settings`, { method: 'POST', body: '{}' })).status).toBe(405);
  });
});

describe('server: player writes are rate limited', () => {
  it('answers 429 once a client address is over the limit', async () => {
    const { server, base } = await startServer(tempDbPath(), 2);
    try {
      const codes = [];
      for (let i = 0; i < 3; i++) {
        const res = await fetch(`${base}/api/players/K1ABC/settings`, {
          method: 'PUT', body: JSON.stringify({ config: {}, themeId: null }), headers: { 'cf-connecting-ip': '9.9.9.9' },
        });
        codes.push(res.status);
      }
      expect(codes).toEqual([204, 204, 429]);
    } finally {
      await stopServer(server);
    }
  });
});

describe('server: per-callsign training sessions', () => {
  let dbPath, server, base;
  beforeEach(async () => {
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath));
  });
  afterEach(() => stopServer(server));

  const session = (id, attempts = [{ expected: 'K' }, { expected: 'M' }], part = 0) => ({
    meta: { id, startedAt: 1000, mode: 'receive' },
    part,
    attempts,
  });
  const postSession = (callsign, body) => fetch(`${base}/api/players/${callsign}/training-sessions`, {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });
  const countRows = (sql, ...params) => {
    const db = new DatabaseSync(dbPath);
    try { return db.prepare(sql).get(...params).n; } finally { db.close(); }
  };

  it('stores a session once when the same upload is sent twice', async () => {
    expect((await postSession('K1ABC', session('s1'))).status).toBe(201);
    expect((await postSession('K1ABC', session('s1'))).status).toBe(201);
    expect(countRows("SELECT COUNT(*) n FROM training_sessions WHERE session_id = 's1'")).toBe(1);
  });
  it('rejects a session with an empty id, a non-object attempt, or an extra key as bad session', async () => {
    for (const body of [session(''), { meta: { id: 's2', startedAt: 1 }, part: 0, attempts: [1] }, { ...session('s3'), extra: 1 }, { ...session('s4'), part: -1 }, { ...session('s5'), part: 1.5 }, { meta: { id: 's6', startedAt: 1 }, attempts: [] }]) {
      const res = await postSession('K1ABC', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad session' });
    }
  });
  it('answers 413 for more attempts than one part may hold', async () => {
    const attempts = Array.from({ length: 5001 }, () => ({}));
    expect((await postSession('K1ABC', session('big', attempts))).status).toBe(413);
  });
  it('stores each part of one session separately and a repeated part once', async () => {
    expect((await postSession('K1ABC', session('long', [{ expected: 'K' }], 0))).status).toBe(201);
    expect((await postSession('K1ABC', session('long', [{ expected: 'M' }], 1))).status).toBe(201);
    expect((await postSession('K1ABC', session('long', [{ expected: 'K' }], 0))).status).toBe(201);
    expect(countRows("SELECT COUNT(*) n FROM training_sessions WHERE session_id = 'long'")).toBe(2);
  });
  it('deletes only the callsign\u2019s sessions', async () => {
    await postSession('K1ABC', session('k-one'));
    await postSession('W1AW', session('w-one'));
    expect((await fetch(`${base}/api/players/K1ABC/training-sessions`, { method: 'DELETE' })).status).toBe(204);
    expect(countRows("SELECT COUNT(*) n FROM training_sessions WHERE callsign = 'K1ABC'")).toBe(0);
    expect(countRows("SELECT COUNT(*) n FROM training_sessions WHERE callsign = 'W1AW'")).toBe(1);
  });
});

// Chunks for one game, as tests/server.test.mjs builds them.
const chunksFor = (record, { gameId = randomUUID(), name = 'k1abc', reason = 'over', splitAt = 2 } = {}) => {
  const chunker = new GameChunker({ gameId, playedAt: Date.now(), scoringVersion: 'v1', name });
  const through = (count) => ({ ...record, levels: record.levels.map((level) => ({ ...level, events: level.events.slice(0, count) })) });
  return [chunker.start(through(1)), chunker.tick(through(splitAt), false), chunker.final(record, reason, false)];
};
const postChunk = (base, chunk) => fetch(`${base}/api/games`, { method: 'POST', body: chunkRequestBody(chunk, Date.now()) });

describe('server: progress and personal bests', () => {
  let dbPath, server, base;
  beforeEach(async () => {
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath));
  });
  afterEach(() => stopServer(server));

  const postSession = (callsign, body) => fetch(`${base}/api/players/${callsign}/training-sessions`, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });
  const getJson = async (path) => {
    const res = await fetch(`${base}${path}`);
    return { status: res.status, body: await res.json() };
  };

  it('returns the attempts of every session in start order', async () => {
    await postSession('K1ABC', { meta: { id: 'b', startedAt: 2000 }, part: 0, attempts: [{ expected: 'M' }] });
    await postSession('K1ABC', { meta: { id: 'a', startedAt: 1000 }, part: 0, attempts: [{ expected: 'K' }] });
    const { status, body } = await getJson('/api/players/K1ABC/progress');
    expect(status).toBe(200);
    expect(body.attempts.map((a) => a.expected)).toEqual(['K', 'M']);
  });
  it('returns the parts of one session in part order', async () => {
    await postSession('K1ABC', { meta: { id: 'long', startedAt: 1000 }, part: 1, attempts: [{ expected: 'M' }] });
    await postSession('K1ABC', { meta: { id: 'long', startedAt: 1000 }, part: 0, attempts: [{ expected: 'K' }] });
    const { body } = await getJson('/api/players/K1ABC/progress');
    expect(body.attempts.map((a) => a.expected)).toEqual(['K', 'M']);
  });
  it('returns no attempts for a callsign with no sessions', async () => {
    expect(await getJson('/api/players/NOBODY/progress')).toEqual({ status: 200, body: { attempts: [] } });
  });
  it('returns the finished games of one callsign, best first, at the current scoring version', async () => {
    for (const chunks of [chunksFor(sampleGameRecord(), { name: 'k1abc' }), chunksFor(sampleGameRecord(), { name: 'k1abc' }), chunksFor(sampleGameRecord(), { name: 'w1aw' })]) {
      for (const chunk of chunks) expect((await postChunk(base, chunk)).status).toBe(201);
    }
    const { status, body } = await getJson('/api/players/K1ABC/personal-bests');
    expect(status).toBe(200);
    expect(body.scores).toHaveLength(2);
    expect(body.scores[0].score).toBeGreaterThanOrEqual(body.scores[1].score);
    for (const entry of body.scores) {
      expect(typeof entry.score).toBe('number');
      expect(typeof entry.playedAt).toBe('number');
      expect(typeof entry.wpm).toBe('number');
      expect(entry.name).toBe('K1ABC');
    }
  });
});
