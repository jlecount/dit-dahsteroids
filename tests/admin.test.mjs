import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sampleGameRecord } from './fixtures/gameRecord.ts';
import { chunksFor, execSql, postChunkAt, readRows, startServer, stopServer, tempDbPath } from './fixtures/serverHarness.mjs';

describe('country', () => {
  const withServer = async (options, run) => {
    const dbPath = tempDbPath();
    const { server, base } = await startServer(dbPath, options);
    try {
      await run({ dbPath, base });
    } finally {
      await stopServer(server);
    }
  };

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
