import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanName, createApp } from '../server/app.mjs';
import { MAX_NAME_LENGTH, cleanName as clientClean } from '../src/training/highscores.ts';
import { submitScore } from '../src/training/remote.ts';

let server, base;
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dd-'));
  mkdirSync(join(dir, 'dist/assets'), { recursive: true });
  writeFileSync(join(dir, 'dist/index.html'), '<h1>hi</h1>');
  writeFileSync(join(dir, 'dist/assets/a.js'), 'x');
  writeFileSync(join(dir, 'secret.txt'), 'nope');
  server = createApp({ dbPath: join(dir, 'db.sqlite'), distDir: join(dir, 'dist'), trustProxy: true, rateLimitPerMin: 5 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

const post = (body, ip = '1.1.1.1') => fetch(`${base}/api/scores`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify({ scoringVersion: 'v1', ...body }), headers: { 'cf-connecting-ip': ip } });

describe('server', () => {
  it('cleans names exactly like the client', () => {
    expect(MAX_NAME_LENGTH).toBe(12);
    for (const s of ['k1abc/p', 'a b!c', 'x'.repeat(30), '', 'ñ-9']) expect(cleanName(s)).toBe(clientClean(s));
  });
  it('serves index, assets with immutable cache, and refuses traversal', async () => {
    expect(await (await fetch(base)).text()).toBe('<h1>hi</h1>');
    expect((await fetch(`${base}/assets/a.js`)).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    const raw = await fetch(`${base}/..%2Fsecret.txt`);
    expect(raw.status).not.toBe(200);
  });
  it('stores, validates and ranks scores', async () => {
    expect((await post({ score: 50, wpm: 15, name: 'k1abc' }, '2.2.2.2')).status).toBe(201);
    expect((await post({ score: 90, wpm: 15 }, '2.2.2.2')).status).toBe(201);
    expect((await post({ score: -1, wpm: 15 }, '5.5.5.5')).status).toBe(400);
    expect((await post({ score: 1.5, wpm: 15 }, '5.5.5.5')).status).toBe(400);
    expect((await post({ score: 10, wpm: 999 }, '5.5.5.5')).status).toBe(400);
    expect((await post('{nope', '6.6.6.6')).status).toBe(400);
    expect((await post(JSON.stringify({ score: 5, wpm: 15, pad: 'x'.repeat(2000) }), '6.6.6.6')).status).toBe(413);
    const rows = await (await fetch(`${base}/api/scores`)).json();
    expect(rows.map((r) => r.score)).toEqual([90, 50]);
    expect(rows[0].name).toBeUndefined();
    expect(rows[1].name).toBe('K1ABC');
  });
  it('rate limits per client address', async () => {
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await post({ score: 1, wpm: 15 }, '3.3.3.3')).status);
    expect(codes.slice(0, 5).every((c) => c === 201)).toBe(true);
    expect(codes[6]).toBe(429);
    expect((await post({ score: 1, wpm: 15 }, '4.4.4.4')).status).toBe(201);
  });
});

const tempDbPath = () => join(mkdtempSync(join(tmpdir(), 'dd-hints-')), 'db.sqlite');
const startServer = async (dbPath) => {
  const server = createApp({ dbPath, distDir: join(dbPath, '..', 'dist'), trustProxy: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
};
const stopServer = (server) => new Promise((r) => server.close(r));

describe('server: hints', () => {
  it('rejects a score POST with an unknown field and stores nothing', async () => {
    const dbPath = tempDbPath();
    const { server, base } = await startServer(dbPath);
    try {
      const res = await fetch(`${base}/api/scores`, { method: 'POST', body: JSON.stringify({ scoringVersion: 'v1', score: 5, wpm: 15, foo: 1 }), headers: { 'cf-connecting-ip': '10.0.1.1' } });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'unknown field: foo' });
    } finally {
      await stopServer(server);
    }
    const check = new DatabaseSync(dbPath);
    expect(check.prepare('SELECT COUNT(*) AS n FROM scores').get().n).toBe(0);
    check.close();
  });

  it('adds the hints column to an existing database once', async () => {
    const dbPath = tempDbPath();
    const legacy = new DatabaseSync(dbPath);
    legacy.exec('CREATE TABLE scores (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, score INTEGER NOT NULL, wpm INTEGER NOT NULL, at INTEGER NOT NULL)');
    legacy.exec("INSERT INTO scores (name, score, wpm, at) VALUES ('OLD', 7, 15, 1)");
    legacy.close();

    for (let open = 0; open < 2; open++) await stopServer((await startServer(dbPath)).server);

    const check = new DatabaseSync(dbPath);
    expect(check.prepare('PRAGMA table_info(scores)').all().filter((c) => c.name === 'hints')).toHaveLength(1);
    expect(check.prepare('SELECT name, score, hints FROM scores').all()).toEqual([{ name: 'OLD', score: 7, hints: null }]);
    check.close();
  });

  it('rejects a hint count above the score limit', async () => {
    const dbPath = tempDbPath();
    const { server, base } = await startServer(dbPath);
    const post = (body, ip) => fetch(`${base}/api/scores`, { method: 'POST', body: JSON.stringify({ scoringVersion: 'v1', ...body }), headers: { 'cf-connecting-ip': ip } });
    try {
      const huge = await post({ score: 7, wpm: 15, hints: 1e308 }, '10.0.1.1');
      expect(huge.status).toBe(400);
      expect(await huge.json()).toEqual({ error: 'bad hints' });
      expect((await post({ score: 7, wpm: 15, hints: 10_000_001 }, '10.0.1.2')).status).toBe(400);
      expect((await post({ score: 7, wpm: 15, hints: 10_000_000 }, '10.0.1.3')).status).toBe(201);
    } finally {
      await stopServer(server);
    }
  });

  it('stores hints, stores NULL without it, and rejects a bad value', async () => {
    const dbPath = tempDbPath();
    const { server, base } = await startServer(dbPath);
    const post = (body, ip) => fetch(`${base}/api/scores`, { method: 'POST', body: JSON.stringify({ scoringVersion: 'v1', ...body }), headers: { 'cf-connecting-ip': ip } });
    try {
      expect((await post({ score: 5, wpm: 15, hints: 2 }, '10.0.0.1')).status).toBe(201);
      expect((await post({ score: 6, wpm: 15 }, '10.0.0.2')).status).toBe(201);
      expect((await post({ score: 7, wpm: 15, hints: -1 }, '10.0.0.3')).status).toBe(400);
      expect((await post({ score: 7, wpm: 15, hints: 1.5 }, '10.0.0.4')).status).toBe(400);
      expect((await post({ score: 7, wpm: 15, hints: '2' }, '10.0.0.5')).status).toBe(400);
    } finally {
      await stopServer(server);
    }

    const check = new DatabaseSync(dbPath);
    expect(check.prepare('SELECT score, hints FROM scores ORDER BY id').all()).toEqual([
      { score: 5, hints: 2 },
      { score: 6, hints: null },
    ]);
    check.close();
  });
});

// Scores on the old flat scale (rows stored before scoring versions existed) have no scoring_version.
// The board shows only scores from the current scoring version, so the two scales never rank together.
describe('server: scoring version', () => {
  const rawPost = (base, body, ip) => fetch(`${base}/api/scores`, { method: 'POST', body: JSON.stringify(body), headers: { 'cf-connecting-ip': ip } });

  it('rejects a score without a scoring version or with an unknown one', async () => {
    const { server, base } = await startServer(tempDbPath());
    try {
      const missing = await rawPost(base, { score: 5, wpm: 15 }, '10.0.3.1');
      expect(missing.status).toBe(400);
      expect(await missing.json()).toEqual({ error: 'bad scoringVersion' });
      expect((await rawPost(base, { scoringVersion: 'v999', score: 5, wpm: 15 }, '10.0.3.2')).status).toBe(400);
      expect((await rawPost(base, { scoringVersion: 1, score: 5, wpm: 15 }, '10.0.3.3')).status).toBe(400);
    } finally {
      await stopServer(server);
    }
  });

  it('prunes only rows of the posted scoring version', async () => {
    const dbPath = tempDbPath();
    const legacy = new DatabaseSync(dbPath);
    legacy.exec('CREATE TABLE scores (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, score INTEGER NOT NULL, wpm INTEGER NOT NULL, at INTEGER NOT NULL)');
    legacy.exec("INSERT INTO scores (name, score, wpm, at) VALUES ('OLD', 1, 15, 1)");
    legacy.close();

    const server = createApp({ dbPath, distDir: join(dbPath, '..', 'dist'), trustProxy: true, keepRows: 1 });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      expect((await rawPost(base, { scoringVersion: 'v1', score: 50, wpm: 15 }, '10.0.5.1')).status).toBe(201);
      expect((await rawPost(base, { scoringVersion: 'v1', score: 60, wpm: 15 }, '10.0.5.2')).status).toBe(201);
    } finally {
      await stopServer(server);
    }

    const check = new DatabaseSync(dbPath);
    expect(check.prepare('SELECT score, scoring_version FROM scores ORDER BY id').all()).toEqual([
      { score: 1, scoring_version: null },
      { score: 60, scoring_version: 'v1' },
    ]);
    check.close();
  });

  it('keeps old-scale rows in the database but leaves them off the board', async () => {
    const dbPath = tempDbPath();
    const legacy = new DatabaseSync(dbPath);
    legacy.exec('CREATE TABLE scores (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, score INTEGER NOT NULL, wpm INTEGER NOT NULL, at INTEGER NOT NULL)');
    legacy.exec("INSERT INTO scores (name, score, wpm, at) VALUES ('OLD', 9000, 15, 1)");
    legacy.close();

    for (let open = 0; open < 2; open++) await stopServer((await startServer(dbPath)).server);
    const { server, base } = await startServer(dbPath);
    try {
      expect((await rawPost(base, { scoringVersion: 'v1', score: 50, wpm: 15, name: 'new' }, '10.0.4.1')).status).toBe(201);
      const board = await (await fetch(`${base}/api/scores`)).json();
      expect(board.map((r) => r.name)).toEqual(['NEW']);
    } finally {
      await stopServer(server);
    }

    const check = new DatabaseSync(dbPath);
    expect(check.prepare('PRAGMA table_info(scores)').all().filter((c) => c.name === 'scoring_version')).toHaveLength(1);
    expect(check.prepare('SELECT name, scoring_version FROM scores ORDER BY id').all()).toEqual([
      { name: 'OLD', scoring_version: null },
      { name: 'NEW', scoring_version: 'v1' },
    ]);
    check.close();
  });
});

// Keeps the client's POST body (submitScore) and the server's handling of it in step: every field
// the client sends must be accepted and stored, and an unknown field fails the test.
describe('client/server contract', () => {
  it('stores every field submitScore sends', async () => {
    const dbPath = tempDbPath();
    const { server, base } = await startServer(dbPath);
    const realFetch = globalThis.fetch;
    let captured;
    globalThis.fetch = (url, init) => {
      captured = init;
      return Promise.resolve(new Response(null, { status: 201 }));
    };
    try {
      submitScore({ score: 40, at: 0, wpm: 20, name: 'k1 abc!', hints: 3 });
    } finally {
      globalThis.fetch = realFetch;
    }

    const sent = JSON.parse(captured.body);
    expect(Object.keys(sent).sort()).toEqual(['hints', 'name', 'score', 'scoringVersion', 'wpm']);
    try {
      const res = await realFetch(`${base}/api/scores`, { method: 'POST', body: captured.body, headers: { 'cf-connecting-ip': '10.0.2.1' } });
      expect(res.status).toBe(201);
    } finally {
      await stopServer(server);
    }

    const check = new DatabaseSync(dbPath);
    expect(check.prepare('SELECT score, wpm, name, hints, scoring_version FROM scores').get()).toEqual({
      score: sent.score,
      wpm: sent.wpm,
      name: cleanName(sent.name),
      hints: sent.hints,
      scoring_version: sent.scoringVersion,
    });
    check.close();
  });
});
