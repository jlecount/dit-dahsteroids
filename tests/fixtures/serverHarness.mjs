// Shared helpers for tests that run the server over HTTP. Each test gets its own database file.
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../../server/app.mjs';
import { GameChunker } from '../../src/training/gameChunker.ts';
import { chunkRequestBody } from '../../src/training/chunkQueue.ts';

export const tempDbPath = () => join(mkdtempSync(join(tmpdir(), 'dd-harness-')), 'db.sqlite');

export const startServer = async (dbPath, opts = {}) => {
  const server = createApp({ dbPath, distDir: join(dbPath, '..', 'dist'), trustProxy: true, ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
};

export const stopServer = (server) => new Promise((r) => server.close(r));

// Chunks for one game: chunk 0 opens each level with its first event, the tick sends events up to splitAt in
// each level, and the final chunk closes the game with the rest.
export const chunksFor = (record, { gameId = randomUUID(), name = 'k1abc', finalName = name, reason = 'over', splitAt = 2 } = {}) => {
  const chunker = new GameChunker({ gameId, playedAt: Date.now(), scoringVersion: 'v1', name });
  const through = (count) => ({ ...record, levels: record.levels.map((level) => ({ ...level, events: level.events.slice(0, count) })) });
  return [chunker.start(through(1)), chunker.tick(through(splitAt)), chunker.final(record, reason, finalName)];
};

export const postChunkAt = (base, ip, chunk, sentAt = Date.now(), headers = {}) => fetch(`${base}/api/games`, {
  method: 'POST', body: chunkRequestBody(chunk, sentAt), headers: { 'cf-connecting-ip': ip, ...headers },
});

export const readRows = (dbPath, sql) => {
  const db = new DatabaseSync(dbPath);
  try {
    return db.prepare(sql).all().map((row) => ({ ...row }));
  } finally {
    db.close();
  }
};

export const execSql = (dbPath, sql) => {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
};
