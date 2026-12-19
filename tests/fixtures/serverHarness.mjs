// Shared helpers for tests that run the server over HTTP. Each test gets its own database file.
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../../server/app.mjs';
import { fakeAuth } from './authOptions.mjs';
import { GameChunker } from '../../src/training/gameChunker.ts';
import { chunkRequestBody } from '../../src/training/chunkQueue.ts';

export const tempDbPath = () => join(mkdtempSync(join(tmpdir(), 'dd-harness-')), 'db.sqlite');

// Writes a minimal built game (dist/index.html and dist/assets/a.js) beside the database, then starts the server on it.
export const startServer = async (dbPath, opts = {}) => {
  const distDir = join(dbPath, '..', 'dist');
  mkdirSync(join(distDir, 'assets'), { recursive: true });
  writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>game</title>');
  writeFileSync(join(distDir, 'assets', 'a.js'), 'console.log("a");');
  writeFileSync(join(distDir, 'admin.html'), '<!doctype html><title>admin</title><h1>admin</h1>');
  const server = createApp({ dbPath, distDir, trustProxy: true, sentry: null, sentryIssuesUrl: null, ...opts, auth: opts.auth ?? fakeAuth() });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
};

export const stopServer = (server) => new Promise((r) => server.close(r));

// Starts a server on a fresh database for the duration of run({ dbPath, base }), then stops it.
export const withServer = async (options, run) => {
  const dbPath = tempDbPath();
  const { server, base } = await startServer(dbPath, options);
  try {
    await run({ dbPath, base });
  } finally {
    await stopServer(server);
  }
};

// Chunks for one game: chunk 0 opens each level with its first event, the tick sends events up to splitAt in
// each level, and the final chunk closes the game with the rest. `paused` is applied to the tick chunk.
export const chunksFor = (record, { gameId = randomUUID(), name = 'k1abc', reason = 'over', splitAt = 2, paused = false } = {}) => {
  const chunker = new GameChunker({ gameId, playedAt: Date.now(), scoringVersion: 'v1', name });
  const through = (count) => ({ ...record, levels: record.levels.map((level) => ({ ...level, events: level.events.slice(0, count) })) });
  return [chunker.start(through(1)), chunker.tick(through(splitAt), paused), chunker.final(record, reason, false)];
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
