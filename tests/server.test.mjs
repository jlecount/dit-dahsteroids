import { randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from 'vitest';
import { ABANDONED_AFTER_MS, MAX_BODY, cleanName, createApp, gameStatus } from '../server/app.mjs';
import { getScoringVersion, scoreGameRecord } from '../shared/scoring/scoring.js';
import { MAX_NAME_LENGTH, cleanName as clientClean } from '../src/training/highscores.ts';
import { sampleGameRecord } from './fixtures/gameRecord.ts';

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
  it('rate limits per client address', async () => {
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await postGameAt(base, '3.3.3.3')).status);
    expect(codes.slice(0, 5).every((c) => c === 201)).toBe(true);
    expect(codes[6]).toBe(429);
    expect((await postGameAt(base, '4.4.4.4')).status).toBe(201);
  });
});

const gameBody = (overrides = {}) => {
  const playedAt = Date.now();
  return { gameId: randomUUID(), playedAt, sentAt: playedAt + 1000, utcOffsetMinutes: -480, name: 'k1abc', record: sampleGameRecord(), ...overrides };
};
const postGameAt = (baseUrl, ip, body = gameBody()) => fetch(`${baseUrl}/api/games`, { method: 'POST', body: JSON.stringify(body), headers: { 'cf-connecting-ip': ip } });

const tempDbPath = () => join(mkdtempSync(join(tmpdir(), 'dd-hints-')), 'db.sqlite');
const startServer = async (dbPath) => {
  const server = createApp({ dbPath, distDir: join(dbPath, '..', 'dist'), trustProxy: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
};
const stopServer = (server) => new Promise((r) => server.close(r));
// Separates two POSTs by more than the millisecond clock resolution, so received_at orders them.
const pause = () => new Promise((r) => setTimeout(r, 5));

describe('server: games', () => {
  let dbPath, server, base, nextIp = 0;
  beforeEach(async () => {
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath));
  });
  afterEach(() => stopServer(server));

  const postGame = (overrides = {}) => postGameAt(base, `10.9.0.${++nextIp}`, gameBody(overrides));
  const postRaw = (text) => fetch(`${base}/api/games`, { method: 'POST', body: text, headers: { 'cf-connecting-ip': `10.9.0.${++nextIp}` } });
  const readGames = () => {
    const db = new DatabaseSync(dbPath);
    try {
      return db.prepare('SELECT * FROM games ORDER BY received_at, game_id').all();
    } finally {
      db.close();
    }
  };
  const readBoard = async () => (await fetch(`${base}/api/scores`)).json();

  it('stores a game with the score computed from the record', async () => {
    const gameId = randomUUID();
    const record = sampleGameRecord();
    record.finalScore = 1;
    expect((await postGame({ gameId, record })).status).toBe(201);

    const [row] = readGames();
    expect(row.game_id).toBe(gameId);
    expect(row.score).toBe(scoreGameRecord(getScoringVersion('v1'), sampleGameRecord()));
    expect(row.client_score).toBe(1);
    expect(row.name).toBe('K1ABC');
    expect(row.scoring_version).toBe('v1');
    expect(row.mode).toBe('receive');
    expect(row.difficulty).toBe('medium');
    expect(row.progressive).toBe(0);
    expect(row.wpm).toBe(20);
    expect(row.hints).toBe(1);
    expect(row.duration_seconds).toBe(60);
    expect(row.utc_offset_minutes).toBe(-480);
    expect(JSON.parse(row.record)).toEqual(record);
  });

  it('stores one row when the same gameId is posted twice', async () => {
    const gameId = randomUUID();
    expect((await postGame({ gameId })).status).toBe(201);
    expect((await postGame({ gameId })).status).toBe(201);
    expect(readGames()).toHaveLength(1);
  });

  it('corrects played_at for client clock skew', async () => {
    const playedAt = Date.now() - 86_400_000 - 5000;
    const sentAt = Date.now() - 86_400_000;
    expect((await postGame({ playedAt, sentAt })).status).toBe(201);

    const [row] = readGames();
    expect(Math.abs(row.played_at - (row.received_at - 5000))).toBeLessThanOrEqual(2000);
    expect(row.client_played_at).toBe(playedAt);
  });

  it('accepts any playedAt, including the future', async () => {
    expect((await postGame({ playedAt: Date.now() + 365 * 86_400_000 })).status).toBe(201);
  });

  it('rejects each invalid field with 400 and stores nothing', async () => {
    const withRecord = (mutate) => {
      const record = sampleGameRecord();
      mutate(record);
      return { record };
    };
    const invalid = [
      ['non-object body', '[1]'],
      ['unknown top-level key', { extra: 1 }],
      ['empty gameId', { gameId: '' }],
      ['gameId over 64 characters', { gameId: 'x'.repeat(65) }],
      ['non-numeric playedAt', { playedAt: 'now' }],
      ['null sentAt', { sentAt: null }],
      ['utcOffsetMinutes out of range', { utcOffsetMinutes: 900 }],
      ['fractional utcOffsetMinutes', { utcOffsetMinutes: 1.5 }],
      ['non-string name', { name: 5 }],
      ['unknown scoringVersion', withRecord((r) => { r.scoringVersion = 'v9'; })],
      ['empty levels', withRecord((r) => { r.levels = []; })],
      ['level without events', withRecord((r) => { delete r.levels[0].events; })],
      ['level with empty pool', withRecord((r) => { r.levels[0].settings.pool = []; })],
      ['kill event with non-numeric base', withRecord((r) => { r.levels[0].events[0].base = 'x'; })],
      // Replaces the arcade object: the fixture shares one arcade object across events, so deleting a key would leak.
      ['kill event without arcade.maxAsteroids', withRecord((r) => { r.levels[0].events[0].arcade = { asteroidSpeed: 55, spawnInterval: 3, asteroidSize: 1 }; })],
    ];
    for (const [label, change] of invalid) {
      const res = typeof change === 'string' ? await postRaw(change) : await postGame(change);
      expect(res.status, label).toBe(400);
      expect(typeof (await res.json()).error, label).toBe('string');
    }
    expect(readGames()).toHaveLength(0);
  });

  it('stores NULL for summary columns that are not primitives and still accepts the game', async () => {
    const gameId = randomUUID();
    const record = sampleGameRecord();
    record.finalScore = [];
    record.durationSeconds = {};
    record.levels[0].settings.difficulty = {};
    expect((await postGame({ gameId, record })).status).toBe(201);

    const [row] = readGames();
    expect(row.client_score).toBeNull();
    expect(row.duration_seconds).toBeNull();
    expect(row.difficulty).toBeNull();
    expect(JSON.parse(row.record)).toEqual(record);
  });

  it('rejects a record whose score is not finite with 400 and stores nothing', async () => {
    const record = sampleGameRecord();
    record.levels[0].settings.wpm = -1; // cwSpeed(-1) is NaN, so the level 1 awards are NaN
    const res = await postGame({ record });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad record' });
    expect(readGames()).toHaveLength(0);
  });

  it('accepts unknown keys inside the record and out-of-range settings', async () => {
    const record = sampleGameRecord();
    record.extra = 1;
    record.levels[0].settings.wpm = 500;
    expect((await postGame({ record })).status).toBe(201);
  });

  it('rejects a body over MAX_BODY (64 KiB) with 413', async () => {
    expect(MAX_BODY).toBe(65536);
    const res = await postRaw(JSON.stringify(gameBody({ name: 'x'.repeat(MAX_BODY) })));
    expect(res.status).toBe(413);
  });

  it('ranks the board by server score, then earliest received', async () => {
    const recordA = sampleGameRecord();
    const recordB = sampleGameRecord();
    // A copy of an existing kill with a later time: a valid extra award that raises the score.
    recordB.levels[0].events.push({ ...recordB.levels[0].events[0], t: 50, asteroidId: 9 });
    const scoreA = scoreGameRecord(getScoringVersion('v1'), recordA);
    const scoreB = scoreGameRecord(getScoringVersion('v1'), recordB);
    expect(scoreB).toBeGreaterThan(scoreA);

    expect((await postGame({ gameId: 'game-a', record: recordA })).status).toBe(201);
    await pause();
    expect((await postGame({ gameId: 'game-b', record: recordB })).status).toBe(201);
    await pause();
    expect((await postGame({ gameId: 'game-c', record: recordA })).status).toBe(201);

    const playedAt = Object.fromEntries(readGames().map((row) => [row.game_id, row.played_at]));
    expect(await readBoard()).toEqual([
      { name: 'K1ABC', score: scoreB, wpm: 20, at: playedAt['game-b'] },
      { name: 'K1ABC', score: scoreA, wpm: 20, at: playedAt['game-a'] },
      { name: 'K1ABC', score: scoreA, wpm: 20, at: playedAt['game-c'] },
    ]);
  });

  it('leaves other scoring versions off the board', async () => {
    expect((await postGame({ gameId: 'current-game' })).status).toBe(201);
    const scoreV1 = scoreGameRecord(getScoringVersion('v1'), sampleGameRecord());

    const db = new DatabaseSync(dbPath);
    db.prepare("INSERT INTO games (game_id, scoring_version, score, played_at, client_played_at, received_at, state) VALUES ('v0-game', 'v0', 999999, 1, 1, 1, 'finished')").run();
    db.close();

    expect((await readBoard()).map((row) => row.score)).toEqual([scoreV1]);
  });

  it('leaves playing, quit and zero-score games off the board', async () => {
    expect((await postGame({ gameId: 'counted-game' })).status).toBe(201);
    const scoreCounted = scoreGameRecord(getScoringVersion('v1'), sampleGameRecord());

    const db = new DatabaseSync(dbPath);
    const insert = db.prepare("INSERT INTO games (game_id, scoring_version, score, played_at, client_played_at, received_at, state) VALUES (?, 'v1', ?, 1, 1, 1, ?)");
    insert.run('playing-game', 999999, 'playing');
    insert.run('quit-game', 999999, 'quit');
    insert.run('zero-game', 0, 'finished');
    db.close();

    expect((await readBoard()).map((row) => row.score)).toEqual([scoreCounted]);
  });

  it('reports the stored game count on /healthz', async () => {
    expect((await postGame()).status).toBe(201);
    expect((await postGame()).status).toBe(201);
    expect(await (await fetch(`${base}/healthz`)).json()).toEqual({ ok: true, games: 2 });
  });

  it('no longer accepts POST /api/scores', async () => {
    const res = await fetch(`${base}/api/scores`, { method: 'POST', body: JSON.stringify({ scoringVersion: 'v1', score: 5, wpm: 15 }), headers: { 'cf-connecting-ip': '10.9.1.1' } });
    expect(res.status).toBe(404);
  });
});

describe('server: interim scores', () => {
  const createLegacyScoresTable = (dbPath) => {
    const legacy = new DatabaseSync(dbPath);
    legacy.exec('CREATE TABLE scores (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, score INTEGER NOT NULL, wpm INTEGER NOT NULL, at INTEGER NOT NULL, hints INTEGER, scoring_version TEXT)');
    legacy.exec("INSERT INTO scores (name, score, wpm, at, hints, scoring_version) VALUES ('OLD', 42, 15, 1000, 2, 'v1'), ('FLAT', 7, 15, 2000, NULL, NULL)");
    legacy.close();
  };

  it('carries interim v1 scores onto the board once', async () => {
    const dbPath = tempDbPath();
    createLegacyScoresTable(dbPath);

    for (let open = 0; open < 2; open++) await stopServer((await startServer(dbPath)).server);

    const check = new DatabaseSync(dbPath);
    expect(check.prepare('SELECT * FROM games').all()).toEqual([{
      game_id: 'scores-1',
      name: 'OLD',
      scoring_version: 'v1',
      score: 42,
      client_score: 42,
      mode: null,
      difficulty: null,
      progressive: null,
      wpm: 15,
      hints: 2,
      duration_seconds: null,
      played_at: 1000,
      client_played_at: 1000,
      utc_offset_minutes: null,
      received_at: 1000,
      record: null,
      state: 'finished',
      ip: null,
      last_chunk_at: null,
    }]);
    expect(check.prepare('SELECT COUNT(*) AS n FROM scores').get().n).toBe(2);
    check.close();
  });

  it('shows carried-over scores on the board', async () => {
    const dbPath = tempDbPath();
    createLegacyScoresTable(dbPath);
    const { server, base } = await startServer(dbPath);
    try {
      expect(await (await fetch(`${base}/api/scores`)).json()).toEqual([{ name: 'OLD', score: 42, wpm: 15, at: 1000 }]);
    } finally {
      await stopServer(server);
    }
  });

  it('starts on a database without a scores table', async () => {
    const { server, base } = await startServer(tempDbPath());
    try {
      expect(await (await fetch(`${base}/api/scores`)).json()).toEqual([]);
    } finally {
      await stopServer(server);
    }
  });
});

describe('server: game status', () => {
  const now = 10_000_000;
  it('reports a finished game as finished', () => {
    expect(gameStatus({ state: 'finished' }, now)).toBe('finished');
  });
  it('reports a quit game as abandoned', () => {
    expect(gameStatus({ state: 'quit' }, now)).toBe('abandoned');
  });
  it('reports a playing game as abandoned once its last chunk is older than ABANDONED_AFTER_MS', () => {
    expect(gameStatus({ state: 'playing', last_chunk_at: now - ABANDONED_AFTER_MS - 1 }, now)).toBe('abandoned');
  });
  it('reports a playing game with a recent chunk as playing', () => {
    expect(gameStatus({ state: 'playing', last_chunk_at: now - 1000 }, now)).toBe('playing');
  });
  it('throws on a state it does not know, or a playing game without a chunk time', () => {
    expect(() => gameStatus({ state: 'paused', last_chunk_at: now }, now)).toThrow();
    expect(() => gameStatus({ state: 'playing', last_chunk_at: null }, now)).toThrow();
  });
});

describe('server: games table migration', () => {
  it('migrates an existing games table and keeps its rows on the board', async () => {
    const dbPath = tempDbPath();
    const legacy = new DatabaseSync(dbPath);
    // The games table as created before the state column existed.
    legacy.exec(`CREATE TABLE games (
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
  CREATE INDEX games_rank ON games (scoring_version, score DESC, received_at ASC);`);
    legacy.exec("INSERT INTO games (game_id, name, scoring_version, score, client_score, wpm, played_at, client_played_at, received_at) VALUES ('legacy-game', 'OLD', 'v1', 500, 500, 15, 1000, 1000, 1000)");
    legacy.close();

    const { server, base } = await startServer(dbPath);
    try {
      const check = new DatabaseSync(dbPath);
      try {
        expect(check.prepare('SELECT game_id, score, state, last_chunk_at, ip FROM games').all()).toEqual([
          { game_id: 'legacy-game', score: 500, state: 'finished', last_chunk_at: null, ip: null },
        ]);
      } finally {
        check.close();
      }
      expect(await (await fetch(`${base}/api/scores`)).json()).toEqual([{ name: 'OLD', score: 500, wpm: 15, at: 1000 }]);
    } finally {
      await stopServer(server);
    }
  });
});

describe('client/server contract', () => {
  // rewritten in the server chunk task
  it.skip('stores every field the client sends', async () => {
    const dbPath = tempDbPath();
    const { server, base } = await startServer(dbPath);
    try {
      const game = { gameId: randomUUID(), playedAt: Date.now(), utcOffsetMinutes: 0, name: 'k1 abc!', record: sampleGameRecord() };
      const sentAt = Date.now();
      const res = await fetch(`${base}/api/games`, { method: 'POST', body: JSON.stringify({ ...game, sentAt }), headers: { 'cf-connecting-ip': '10.9.2.1' } });
      expect(res.status).toBe(201);

      const db = new DatabaseSync(dbPath);
      try {
        const [row] = db.prepare('SELECT * FROM games').all();
        expect(row.game_id).toBe(game.gameId);
        expect(row.name).toBe(cleanName('k1 abc!'));
        expect(row.client_played_at).toBe(game.playedAt);
        expect(row.utc_offset_minutes).toBe(game.utcOffsetMinutes);
        expect(JSON.parse(row.record)).toEqual(JSON.parse(JSON.stringify(game.record)));
      } finally {
        db.close();
      }
    } finally {
      await stopServer(server);
    }
  });
});
