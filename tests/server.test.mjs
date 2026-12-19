import { randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { ABANDONED_AFTER_MS, MAX_BODY, cleanName, createApp, gameStatus } from '../server/app.mjs';
import { fakeAuth } from './fixtures/authOptions.mjs';
import { getScoringVersion, scoreGameRecord, streakMultiplier } from '../shared/scoring/scoring.js';
import { MAX_NAME_LENGTH, cleanName as clientClean } from '../src/training/highscores.ts';
import { GameChunker } from '../src/training/gameChunker.ts';
import { chunkRequestBody } from '../src/training/chunkQueue.ts';
import { sampleGameRecord } from './fixtures/gameRecord.ts';

let server, base;
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dd-'));
  mkdirSync(join(dir, 'dist/assets'), { recursive: true });
  writeFileSync(join(dir, 'dist/index.html'), '<h1>hi</h1>');
  writeFileSync(join(dir, 'dist/assets/a.js'), 'x');
  writeFileSync(join(dir, 'secret.txt'), 'nope');
  server = createApp({ dbPath: join(dir, 'db.sqlite'), distDir: join(dir, 'dist'), trustProxy: true, rateLimitPerMin: 5, sentry: null, sentryIssuesUrl: null, auth: fakeAuth() });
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
  it('sends strict-origin-when-cross-origin on html and no-referrer on API responses', async () => {
    expect((await fetch(base)).headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect((await fetch(`${base}/api/auth/me`)).headers.get('referrer-policy')).toBe('no-referrer');
  });
  it('rate limits per client address', async () => {
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await postChunkAt(base, '3.3.3.3', firstChunk())).status);
    expect(codes.slice(0, 5).every((c) => c === 201)).toBe(true);
    expect(codes[6]).toBe(429);
    expect((await postChunkAt(base, '4.4.4.4', firstChunk())).status).toBe(201);
  });
});

const firstChunk = () => chunksFor(sampleGameRecord())[0];
// Chunks for one game: chunk 0 opens each level with its first event, the tick sends events up to splitAt in
// each level, and the final chunk closes the game with the rest.
const chunksFor = (record, { gameId = randomUUID(), name = 'k1abc', reason = 'over', splitAt = 2 } = {}) => {
  const chunker = new GameChunker({ gameId, playedAt: Date.now(), scoringVersion: 'v1', name });
  const through = (count) => ({ ...record, levels: record.levels.map((level) => ({ ...level, events: level.events.slice(0, count) })) });
  return [chunker.start(through(1)), chunker.tick(through(splitAt), false), chunker.final(record, reason, false)];
};
const postChunkAt = (baseUrl, ip, chunk, sentAt = Date.now()) => fetch(`${baseUrl}/api/games`, {
  method: 'POST', body: chunkRequestBody(chunk, sentAt), headers: { 'cf-connecting-ip': ip },
});

const tempDbPath = () => join(mkdtempSync(join(tmpdir(), 'dd-hints-')), 'db.sqlite');
// The query string of each of the 16 leaderboard boards.
const ALL_BOARD_QUERIES = ['receive', 'send'].flatMap((mode) => ['easy', 'medium', 'hard', 'custom'].flatMap((difficulty) =>
  ['0', '1'].map((progressive) => `mode=${mode}&difficulty=${difficulty}&progressive=${progressive}`)));
const startServer = async (dbPath) => {
  const server = createApp({ dbPath, distDir: join(dbPath, '..', 'dist'), trustProxy: true, sentry: null, sentryIssuesUrl: null, auth: fakeAuth() });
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

  const nextAddress = () => `10.9.0.${++nextIp}`;
  const postChunk = (chunk, ip = nextAddress(), sentAt = Date.now()) => postChunkAt(base, ip, chunk, sentAt);
  const postRaw = (text) => fetch(`${base}/api/games`, { method: 'POST', body: text, headers: { 'cf-connecting-ip': nextAddress() } });
  // Posts every chunk of one game in order and resolves with their statuses.
  const postGame = async ({ record = sampleGameRecord(), ip = nextAddress(), ...options } = {}) => {
    const statuses = [];
    for (const chunk of chunksFor(record, options)) statuses.push((await postChunk(chunk, ip)).status);
    return statuses;
  };
  const readGames = () => {
    const db = new DatabaseSync(dbPath);
    try {
      return db.prepare('SELECT * FROM games ORDER BY received_at, game_id').all();
    } finally {
      db.close();
    }
  };
  const readChunks = () => {
    const db = new DatabaseSync(dbPath);
    try {
      return db.prepare('SELECT game_id, seq FROM game_chunks ORDER BY game_id, seq').all();
    } finally {
      db.close();
    }
  };
  // The default query names the board sampleGameRecord() is played on: receive, medium, not progressive.
  const readBoard = async (query = 'mode=receive&difficulty=medium&progressive=0') => (await fetch(`${base}/api/scores?${query}`)).json();
  it('returns the board entry fields the panel needs', async () => {
    await postGame({ name: 'w1aw' });
    const [entry] = await readBoard();
    expect(entry).toEqual({
      name: 'W1AW',
      score: scoreGameRecord(getScoringVersion('v1'), sampleGameRecord()),
      at: expect.any(Number),
      wpm: 20,
      pool: ['K', 'M', 'R'],
      arcade: { asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 },
      longestStreak: 2,
      streakMultiplier: streakMultiplier(getScoringVersion('v1'), 2),
    });
  });

  it('keeps a game off boards of another mode, difficulty or progressive setting', async () => {
    await postGame();
    for (const q of ['mode=send&difficulty=medium&progressive=0', 'mode=receive&difficulty=hard&progressive=0', 'mode=receive&difficulty=medium&progressive=1']) {
      expect(await readBoard(q)).toEqual([]);
    }
  });

  it('rejects a missing, repeated or unknown board parameter', async () => {
    for (const q of ['', 'mode=receive&difficulty=medium', 'mode=learning&difficulty=medium&progressive=0',
      'mode=receive&difficulty=insane&progressive=0', 'mode=receive&difficulty=medium&progressive=true',
      'mode=receive&mode=send&difficulty=medium&progressive=0']) {
      const res = await fetch(`${base}/api/scores?${q}`);
      expect(res.status, q).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad board' });
    }
  });

  it('reports a longest streak of 0 for a finished game with no kills', async () => {
    const record = sampleGameRecord();
    for (const level of record.levels) level.events = level.events.filter((e) => e.type === 'bonus');
    record.finalScore = scoreGameRecord(getScoringVersion('v1'), record);
    await postGame({ record });
    const [entry] = await readBoard();
    expect(entry.longestStreak).toBe(0);
    expect(entry.streakMultiplier).toBe(1);
  });

  it('stores a finished game with the score computed from the rebuilt record', async () => {
    const gameId = randomUUID();
    const ip = '10.9.5.1';
    expect(await postGame({ gameId, ip })).toEqual([201, 201, 201]);

    const [row] = readGames();
    expect(row.game_id).toBe(gameId);
    expect(row.state).toBe('finished');
    expect(row.ip).toBe(ip);
    expect(row.score).toBe(scoreGameRecord(getScoringVersion('v1'), sampleGameRecord()));
    expect(row.client_score).toBe(sampleGameRecord().finalScore);
    expect(row.name).toBe('K1ABC');
    expect(row.scoring_version).toBe('v1');
    expect(row.mode).toBe('receive');
    expect(row.difficulty).toBe('medium');
    expect(row.progressive).toBe(0);
    expect(row.wpm).toBe(20);
    expect(row.hints).toBe(1);
    expect(row.duration_seconds).toBe(60);
    expect(JSON.parse(row.record)).toEqual(sampleGameRecord());
  });

  it('creates a playing row from chunk 0 with the callsign', async () => {
    expect((await postChunk(firstChunk())).status).toBe(201);

    const [row] = readGames();
    expect(row.state).toBe('playing');
    expect(row.name).toBe('K1ABC');
    expect(row.score).toBeNull();
    expect(row.last_chunk_at).not.toBeNull();
  });

  it('stores one row when the same gameId is posted twice', async () => {
    const gameId = randomUUID();
    expect(await postGame({ gameId })).toEqual([201, 201, 201]);
    expect(await postGame({ gameId })).toEqual([201, 201, 201]);
    expect(readGames()).toHaveLength(1);
    expect(readChunks()).toHaveLength(3);
  });

  it('drops a resent chunk', async () => {
    const [start, tick] = chunksFor(sampleGameRecord());
    const ip = nextAddress();
    expect([(await postChunk(start, ip)).status, (await postChunk(tick, ip)).status]).toEqual([201, 201]);
    expect([(await postChunk(start, ip)).status, (await postChunk(tick, ip)).status]).toEqual([201, 201]);

    expect(readChunks().map((c) => c.seq)).toEqual([0, 1]);
    expect(readGames()[0].state).toBe('playing');
  });

  it('drops a resent final chunk without changing the score', async () => {
    const chunks = chunksFor(sampleGameRecord());
    const ip = nextAddress();
    for (const chunk of chunks) expect((await postChunk(chunk, ip)).status).toBe(201);
    const [before] = readGames();

    expect((await postChunk(chunks[2], ip)).status).toBe(201);
    const [after] = readGames();
    expect(after.state).toBe('finished');
    expect(after.score).toBe(before.score);
    expect(readChunks()).toHaveLength(3);
  });

  it('finishes when chunks arrive out of order', async () => {
    const [start, tick, final] = chunksFor(sampleGameRecord(), { name: 'W1AW' });
    const ip = nextAddress();
    const statuses = [];
    for (const chunk of [final, start, tick]) statuses.push((await postChunk(chunk, ip)).status);
    expect(statuses).toEqual([201, 201, 201]);

    const [row] = readGames();
    expect(row.state).toBe('finished');
    expect(row.name).toBe('W1AW');
    expect(row.score).toBe(scoreGameRecord(getScoringVersion('v1'), sampleGameRecord()));
  });

  it('finishes when chunk 0 arrives last', async () => {
    const [start, tick, final] = chunksFor(sampleGameRecord(), { name: 'W1AW' });
    const ip = nextAddress();
    for (const chunk of [tick, final, start]) expect((await postChunk(chunk, ip)).status).toBe(201);

    const [row] = readGames();
    expect(row.state).toBe('finished');
    expect(row.name).toBe('W1AW');
  });

  it('finishes a game whose final chunk arrives late', async () => {
    const [start, tick, final] = chunksFor(sampleGameRecord());
    const ip = nextAddress();
    expect([(await postChunk(start, ip)).status, (await postChunk(tick, ip)).status]).toEqual([201, 201]);
    expect(readGames()[0].state).toBe('playing');

    expect((await postChunk(final, ip)).status).toBe(201);
    expect(readGames()[0].state).toBe('finished');
  });

  it('stores chunks for a game missing chunk 0 but never scores it', async () => {
    const [, tick, final] = chunksFor(sampleGameRecord());
    const ip = nextAddress();
    expect((await postChunk(tick, ip)).status).toBe(201);
    expect((await postChunk(final, ip)).status).toBe(201);

    const [row] = readGames();
    expect(row.state).toBe('playing');
    expect(row.score).toBeNull();
    expect(row.name).toBe('K1ABC');
    expect(readChunks().map((c) => c.seq)).toEqual([1, 2]);
  });

  const seedFinishedGame = (gameId, name, scoringVersion) => {
    const db = new DatabaseSync(dbPath);
    try {
      db.prepare(`INSERT INTO games (game_id, name, scoring_version, score, client_score, wpm, hints, played_at, client_played_at, received_at, state)
        VALUES (?, ?, ?, 900, 900, 20, 0, 1000, 1000, 1000, 'finished')`).run(gameId, name, scoringVersion);
    } finally {
      db.close();
    }
  };

  it('does not rename or rescore a carried game when a final chunk names its id', async () => {
    seedFinishedGame('scores-1', 'W1AW', 'v1');
    const [, , final] = chunksFor(sampleGameRecord(), { gameId: 'scores-1', name: 'VANDAL' });
    expect((await postChunk(final)).status).toBe(201);

    const [row] = readGames();
    expect(row.name).toBe('W1AW');
    expect(row.score).toBe(900);
    expect(row.state).toBe('finished');
  });

  it('does not rename a finished game when a later final chunk carries another name', async () => {
    const gameId = randomUUID();
    expect(await postGame({ gameId })).toEqual([201, 201, 201]);
    const laterFinal = JSON.parse(chunkRequestBody(chunksFor(sampleGameRecord(), { gameId })[2], Date.now()));
    laterFinal.seq = 3;
    laterFinal.name = 'VANDAL';
    expect((await postRaw(JSON.stringify(laterFinal))).status).toBe(201);

    expect(readGames()[0].name).toBe('K1ABC');
  });

  it('does not change the name or scoring version of a finished game when a chunk 0 names its id', async () => {
    seedFinishedGame('scores-2', 'W1AW', 'v0');
    const start = chunksFor(sampleGameRecord(), { gameId: 'scores-2', name: 'VANDAL' })[0];
    expect((await postChunk(start)).status).toBe(201);

    const [row] = readGames();
    expect(row.name).toBe('W1AW');
    expect(row.scoring_version).toBe('v0');
  });

  it('accepts chunk 2879 and rejects chunk 2880 without storing it', async () => {
    const [, tick] = chunksFor(sampleGameRecord());
    const atSeq = (seq) => JSON.stringify({ ...JSON.parse(chunkRequestBody(tick, Date.now())), seq });
    expect((await postRaw(atSeq(2879))).status).toBe(201);
    const res = await postRaw(atSeq(2880));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('bad seq');
    expect(readChunks().map((c) => c.seq)).toEqual([2879]);
  });

  it('leaves a game without a final chunk playing and logs nothing', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const [start, tick] = chunksFor(sampleGameRecord());
      const ip = nextAddress();
      expect((await postChunk(start, ip)).status).toBe(201);
      expect((await postChunk(tick, ip)).status).toBe(201);

      expect(readGames()[0].state).toBe('playing');
      expect(errorLog).not.toHaveBeenCalled();
    } finally {
      errorLog.mockRestore();
    }
  });

  it('scores a quit game like a game over and puts it on the board', async () => {
    expect(await postGame({ reason: 'quit' })).toEqual([201, 201, 201]);

    const score = scoreGameRecord(getScoringVersion('v1'), sampleGameRecord());
    const [row] = readGames();
    expect(row.state).toBe('finished');
    expect(row.score).toBe(score);
    expect(row.client_score).toBe(sampleGameRecord().finalScore);
    expect(JSON.parse(row.record)).toEqual(sampleGameRecord());
    expect((await readBoard()).map((entry) => entry.score)).toEqual([score]);
  });

  it('stores a zero-score game but leaves it off the board', async () => {
    const record = sampleGameRecord();
    record.finalScore = 0;
    for (const level of record.levels) {
      level.events = [];
      level.score = 0;
    }
    expect(await postGame({ record })).toEqual([201, 201, 201]);

    const [row] = readGames();
    expect(row.state).toBe('finished');
    expect(row.score).toBe(0);
    expect(await readBoard()).toEqual([]);
  });

  it('keeps the game playing when the rebuild fails', async () => {
    const chunks = chunksFor(sampleGameRecord());
    delete chunks[0].levels[1].start; // level 1 has events in later chunks but no start
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const ip = nextAddress();
      for (const chunk of chunks) expect((await postChunk(chunk, ip)).status).toBe(201);
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('cannot rebuild game'));
    } finally {
      spy.mockRestore();
    }

    const [row] = readGames();
    expect(row.state).toBe('playing');
    expect(row.score).toBeNull();
  });

  it('keeps the game playing when the score is not finite', async () => {
    const record = sampleGameRecord();
    record.levels[0].settings.wpm = -1; // cwSpeed(-1) is NaN, so the level 1 awards are NaN
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await postGame({ record })).toEqual([201, 201, 201]);
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('non-finite score'));
    } finally {
      spy.mockRestore();
    }

    const [row] = readGames();
    expect(row.state).toBe('playing');
    expect(row.score).toBeNull();
  });

  it('rejects each invalid chunk field with 400 and stores nothing', async () => {
    expect((await postRaw('[1]')).status).toBe(400);
    // [label, index of the chunk in chunksFor() order, mutation of its request body]
    const invalid = [
      ['unknown body key', 1, (b) => { b.extra = 1; }],
      ['empty gameId', 0, (b) => { b.gameId = ''; }],
      ['gameId over 64 characters', 0, (b) => { b.gameId = 'x'.repeat(65); }],
      ['non-numeric playedAt', 0, (b) => { b.playedAt = 'now'; }],
      ['null sentAt', 0, (b) => { b.sentAt = null; }],
      ['utcOffsetMinutes out of range', 0, (b) => { b.utcOffsetMinutes = 900; }],
      ['fractional utcOffsetMinutes', 0, (b) => { b.utcOffsetMinutes = 1.5; }],
      ['non-string name', 0, (b) => { b.name = 5; }],
      ['chunk 0 without name', 0, (b) => { delete b.name; }],
      ['tick without name', 1, (b) => { delete b.name; }],
      ['final without name', 2, (b) => { delete b.name; }],
      ['name that cleans to nothing', 0, (b) => { b.name = '!!'; }],
      ['negative seq', 0, (b) => { b.seq = -1; }],
      ['fractional seq', 1, (b) => { b.seq = 1.5; }],
      ['chunk 0 without scoringVersion', 0, (b) => { delete b.scoringVersion; }],
      ['chunk 0 with unknown scoringVersion', 0, (b) => { b.scoringVersion = 'v9'; }],
      ['level index -1', 0, (b) => { b.levels[0].index = -1; }],
      ['start with empty pool', 0, (b) => { b.levels[0].start.settings.pool = []; }],
      ['event with non-numeric base', 0, (b) => { b.levels[0].events[0].base = 'x'; }],
      ['final reason lost', 2, (b) => { b.final.reason = 'lost'; }],
      ['non-numeric final score', 2, (b) => { b.final.finalScore = 'x'; }],
    ];
    for (const [label, index, mutate] of invalid) {
      const body = JSON.parse(chunkRequestBody(chunksFor(sampleGameRecord())[index], Date.now()));
      mutate(body);
      const res = await postRaw(JSON.stringify(body));
      expect(res.status, label).toBe(400);
      expect(typeof (await res.json()).error, label).toBe('string');
    }
    expect(readGames()).toHaveLength(0);
    expect(readChunks()).toHaveLength(0);
  });

  it('rejects a non-boolean paused with 400 and stores nothing', async () => {
    for (const paused of ['true', 1, null]) {
      const body = JSON.parse(chunkRequestBody(chunksFor(sampleGameRecord())[0], Date.now()));
      body.paused = paused;
      const res = await postRaw(JSON.stringify(body));
      expect(res.status, JSON.stringify(paused)).toBe(400);
      expect(await res.json(), JSON.stringify(paused)).toEqual({ error: 'bad paused' });
    }
    expect(readGames()).toHaveLength(0);
    expect(readChunks()).toHaveLength(0);
  });

  it('stores NULL for a difficulty that is not a string and still accepts the game', async () => {
    const record = sampleGameRecord();
    record.levels[0].settings.difficulty = {};
    expect(await postGame({ record })).toEqual([201, 201, 201]);

    const [row] = readGames();
    expect(row.difficulty).toBeNull();
    expect(row.state).toBe('finished');
  });

  it('accepts out-of-range settings', async () => {
    const record = sampleGameRecord();
    record.levels[0].settings.wpm = 500;
    expect(await postGame({ record })).toEqual([201, 201, 201]);
    expect(readGames()[0].state).toBe('finished');
  });

  it('rejects a body over MAX_BODY (64 KiB) with 413', async () => {
    expect(MAX_BODY).toBe(65536);
    const res = await postRaw(JSON.stringify({ ...firstChunk(), name: 'x'.repeat(MAX_BODY) }));
    expect(res.status).toBe(413);
  });

  it('corrects played_at for client clock skew', async () => {
    const playedAt = Date.now() - 86_400_000 - 5000;
    const sentAt = Date.now() - 86_400_000;
    expect((await postChunk({ ...firstChunk(), playedAt }, nextAddress(), sentAt)).status).toBe(201);

    const [row] = readGames();
    expect(Math.abs(row.played_at - (row.received_at - 5000))).toBeLessThanOrEqual(2000);
    expect(row.client_played_at).toBe(playedAt);
  });

  it('accepts any playedAt, including the future', async () => {
    expect((await postChunk({ ...firstChunk(), playedAt: Date.now() + 365 * 86_400_000 })).status).toBe(201);
  });

  it('ranks the board by server score, then earliest received', async () => {
    const recordA = sampleGameRecord();
    const recordB = sampleGameRecord();
    // A copy of an existing kill with a later time: a valid extra award that raises the score.
    recordB.levels[0].events.push({ ...recordB.levels[0].events[0], t: 50, asteroidId: 9 });
    const scoreA = scoreGameRecord(getScoringVersion('v1'), recordA);
    const scoreB = scoreGameRecord(getScoringVersion('v1'), recordB);
    expect(scoreB).toBeGreaterThan(scoreA);

    await postGame({ gameId: 'game-a', record: recordA });
    await pause();
    await postGame({ gameId: 'game-b', record: recordB });
    await pause();
    await postGame({ gameId: 'game-c', record: recordA });

    const playedAt = Object.fromEntries(readGames().map((row) => [row.game_id, row.played_at]));
    expect(await readBoard()).toMatchObject([
      { name: 'K1ABC', score: scoreB, wpm: 20, at: playedAt['game-b'] },
      { name: 'K1ABC', score: scoreA, wpm: 20, at: playedAt['game-a'] },
      { name: 'K1ABC', score: scoreA, wpm: 20, at: playedAt['game-c'] },
    ]);
  });

  it('leaves other scoring versions off the board', async () => {
    await postGame({ gameId: 'current-game' });
    const scoreV1 = scoreGameRecord(getScoringVersion('v1'), sampleGameRecord());

    const db = new DatabaseSync(dbPath);
    db.prepare("INSERT INTO games (game_id, scoring_version, score, played_at, client_played_at, received_at, state) VALUES ('v0-game', 'v0', 999999, 1, 1, 1, 'finished')").run();
    db.close();

    expect((await readBoard()).map((row) => row.score)).toEqual([scoreV1]);
  });

  it('leaves playing and zero-score games off the board', async () => {
    await postGame({ gameId: 'counted-game' });
    const scoreCounted = scoreGameRecord(getScoringVersion('v1'), sampleGameRecord());

    const db = new DatabaseSync(dbPath);
    const insert = db.prepare("INSERT INTO games (game_id, scoring_version, score, played_at, client_played_at, received_at, state) VALUES (?, 'v1', ?, 1, 1, 1, ?)");
    insert.run('playing-game', 999999, 'playing');
    insert.run('zero-game', 0, 'finished');
    db.close();

    expect((await readBoard()).map((row) => row.score)).toEqual([scoreCounted]);
  });

  it('reports the stored game count on /healthz', async () => {
    await postGame();
    await postGame();
    expect(await (await fetch(`${base}/healthz`)).json()).toEqual({ ok: true, games: 2, maintenance: false });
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
      country: null,
      paused: null,
    }]);
    expect(check.prepare('SELECT COUNT(*) AS n FROM scores').get().n).toBe(2);
    check.close();
  });

  it('keeps carried-over scores off every board', async () => {
    const dbPath = tempDbPath();
    createLegacyScoresTable(dbPath);
    const { server, base } = await startServer(dbPath);
    try {
      for (const query of ALL_BOARD_QUERIES) {
        expect(await (await fetch(`${base}/api/scores?${query}`)).json(), query).toEqual([]);
      }
      const check = new DatabaseSync(dbPath);
      try {
        expect(check.prepare("SELECT COUNT(*) AS n FROM games WHERE game_id = 'scores-1'").get().n).toBe(1);
      } finally {
        check.close();
      }
    } finally {
      await stopServer(server);
    }
  });

  it('starts on a database without a scores table', async () => {
    const { server, base } = await startServer(tempDbPath());
    try {
      expect(await (await fetch(`${base}/api/scores?mode=receive&difficulty=medium&progressive=0`)).json()).toEqual([]);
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
  it('migrates an existing games table and keeps its rows off every board', async () => {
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
      for (const query of ALL_BOARD_QUERIES) {
        expect(await (await fetch(`${base}/api/scores?${query}`)).json(), query).toEqual([]);
      }
    } finally {
      await stopServer(server);
    }
  });
});

describe('server: quit games stored before they were scored', () => {
  it('scores them at startup, marks them finished and puts them on the board', async () => {
    const dbPath = tempDbPath();
    const first = await startServer(dbPath);
    await stopServer(first.server);
    const seed = new DatabaseSync(dbPath);
    seed.prepare(`INSERT INTO games (game_id, name, scoring_version, score, client_score, mode, difficulty, progressive,
      wpm, hints, played_at, client_played_at, received_at, record, state)
      VALUES ('quit-game', 'K1ABC', 'v1', NULL, NULL, 'receive', 'medium', 0, 15, 0, 1000, 1000, 1000, ?, 'quit')`)
      .run(JSON.stringify(sampleGameRecord()));
    seed.close();

    const { server, base } = await startServer(dbPath);
    try {
      const score = scoreGameRecord(getScoringVersion('v1'), sampleGameRecord());
      const check = new DatabaseSync(dbPath);
      try {
        expect(check.prepare('SELECT state, score, client_score FROM games').all()).toEqual([
          { state: 'finished', score, client_score: sampleGameRecord().finalScore },
        ]);
      } finally {
        check.close();
      }
      const board = await (await fetch(`${base}/api/scores?mode=receive&difficulty=medium&progressive=0`)).json();
      expect(board.map((entry) => entry.score)).toEqual([score]);
    } finally {
      await stopServer(server);
    }
  });
});

describe('client/server contract', () => {
  it('stores every field the client sends', async () => {
    const dbPath = tempDbPath();
    const { server, base } = await startServer(dbPath);
    try {
      const chunks = chunksFor(sampleGameRecord(), { name: 'k1 abc!' });
      for (const chunk of chunks) expect((await postChunkAt(base, '10.9.2.1', chunk)).status).toBe(201);

      const db = new DatabaseSync(dbPath);
      try {
        const [row] = db.prepare('SELECT * FROM games').all();
        expect(row.game_id).toBe(chunks[0].gameId);
        expect(row.state).toBe('finished');
        expect(row.name).toBe(cleanName('k1 abc!'));
        expect(row.client_played_at).toBe(chunks[0].playedAt);
        expect(row.utc_offset_minutes).toBe(chunks[0].utcOffsetMinutes);
        expect(JSON.parse(row.record)).toEqual(sampleGameRecord());
      } finally {
        db.close();
      }
    } finally {
      await stopServer(server);
    }
  });
});
