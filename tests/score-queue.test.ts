import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleGameRecord } from './fixtures/gameRecord';
import {
  FLUSH_BATCH,
  KEEPALIVE_MAX_BYTES,
  gameRequestInit,
  MemoryScoreQueueStore,
  ScoreQueueSender,
  gameRequestBody,
  queuedGame,
  type PostGame,
  type QueuedGame,
} from '../src/training/scoreQueue';

type Reply = { status: number; body?: string } | 'network';

/** A post stub that returns the scripted replies in order and records every body it is sent. */
function scriptedPost(replies: Reply[]) {
  const bodies: string[] = [];
  const post: PostGame = async (body) => {
    bodies.push(body);
    const reply = replies.shift();
    if (reply === undefined) throw new Error('no scripted reply left');
    if (reply === 'network') throw new TypeError('Failed to fetch');
    return { status: reply.status, text: async () => reply.body ?? '' };
  };
  return { post, bodies };
}

const gameIdOf = (body: string) => (JSON.parse(body) as { gameId: string }).gameId;

const queued = (playedAt: number): QueuedGame => queuedGame(sampleGameRecord(), playedAt, 'k1');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('score queue', () => {
  it('removes a game on 201', async () => {
    const store = new MemoryScoreQueueStore();
    const game = queued(1);
    await store.add(game);
    const { post } = scriptedPost([{ status: 201 }]);

    await new ScoreQueueSender(store, post).flush();

    expect(await store.oldest(10)).toEqual([]);
  });

  it('keeps games on 503, 429 and network errors, and stops the flush', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failures: Reply[] = [{ status: 503 }, { status: 429 }, 'network'];
    for (const failure of failures) {
      const store = new MemoryScoreQueueStore();
      await store.add(queued(1));
      await store.add(queued(2));
      const { post, bodies } = scriptedPost([failure]);

      await new ScoreQueueSender(store, post).flush();

      expect(bodies).toHaveLength(1);
      expect(await store.oldest(10)).toHaveLength(2);
    }
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('logs a warning naming the game when the network fails, and keeps the game', async () => {
    const store = new MemoryScoreQueueStore();
    const game = queued(1);
    await store.add(game);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { post } = scriptedPost(['network']);

    await new ScoreQueueSender(store, post).flush();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]!.map(String).join(' ')).toContain(game.gameId);
    expect(await store.oldest(10)).toEqual([game]);
  });

  it('sends every queued game, oldest first, once the server returns', async () => {
    const store = new MemoryScoreQueueStore();
    const playedAts = [50, 10, 70, 30, 60, 20, 40];
    for (const playedAt of playedAts) await store.add(queued(playedAt));
    const { post, bodies } = scriptedPost([
      { status: 503 }, { status: 503 }, { status: 503 },
      { status: 201 }, { status: 201 }, { status: 201 }, { status: 201 }, { status: 201 },
      { status: 201 }, { status: 201 },
    ]);
    const sender = new ScoreQueueSender(store, post);

    await sender.flush();
    await sender.flush();
    await sender.flush();
    expect(bodies).toHaveLength(3);
    expect(await store.oldest(10)).toHaveLength(7);

    await sender.flush();
    await sender.flush();

    const sentPlayedAts = bodies.map((b) => (JSON.parse(b) as { playedAt: number }).playedAt);
    const batchOfFive = [10, 20, 30, 40, 50];
    const batchOfTwo = [60, 70];
    expect(sentPlayedAts.slice(3, 8)).toEqual(batchOfFive);
    expect(sentPlayedAts.slice(8)).toEqual(batchOfTwo);
    expect(FLUSH_BATCH).toBe(5);
    expect(await store.oldest(10)).toEqual([]);
  });

  it('drops a game the server rejects, logs it, and sends the next one', async () => {
    const store = new MemoryScoreQueueStore();
    const rejected = queued(1);
    const accepted = queued(2);
    await store.add(rejected);
    await store.add(accepted);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { post, bodies } = scriptedPost([
      { status: 400, body: '{"error":"bad record.levels"}' },
      { status: 201 },
    ]);

    await new ScoreQueueSender(store, post).flush();

    expect(bodies.map(gameIdOf)).toEqual([rejected.gameId, accepted.gameId]);
    expect(await store.oldest(10)).toEqual([]);
    expect(errors).toHaveBeenCalledTimes(1);
    const message = String(errors.mock.calls[0]![0]);
    expect(message).toContain(rejected.gameId);
    expect(message).toContain('bad record.levels');
  });

  it('posts each game once when flushes overlap', async () => {
    const store = new MemoryScoreQueueStore();
    const games = [queued(1), queued(2)];
    for (const game of games) await store.add(game);
    const posted: string[] = [];
    const post: PostGame = async (body) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      posted.push(gameIdOf(body));
      return { status: 201, text: async () => '' };
    };
    const sender = new ScoreQueueSender(store, post);

    await Promise.all([sender.flush(), sender.flush()]);

    expect(posted.sort()).toEqual(games.map((g) => g.gameId).sort());
  });

  it('adds sentAt at send time and keeps playedAt', () => {
    const game = queuedGame(sampleGameRecord(), 1000, 'k1');
    const sent = JSON.parse(gameRequestBody(game, 123)) as Record<string, unknown>;

    expect(Object.keys(sent).sort()).toEqual(['gameId', 'name', 'playedAt', 'record', 'sentAt', 'utcOffsetMinutes']);
    expect(sent.sentAt).toBe(123);
    expect(sent.playedAt).toBe(1000);
  });

  it('omits name when empty', () => {
    const game = queuedGame(sampleGameRecord(), 1, '');
    expect(game.name).toBeUndefined();
    expect(JSON.parse(gameRequestBody(game, 2))).not.toHaveProperty('name');
  });
});

describe('game request init', () => {
  it('sets keepalive for a body within the keepalive limit', () => {
    expect(gameRequestInit('x'.repeat(KEEPALIVE_MAX_BYTES)).keepalive).toBe(true);
  });

  it('clears keepalive for a body over the keepalive limit', () => {
    expect(gameRequestInit('x'.repeat(KEEPALIVE_MAX_BYTES + 1)).keepalive).toBe(false);
  });

  it('measures the limit in UTF-8 bytes, not characters', () => {
    // 30 001 characters of 'é' are 60 002 bytes.
    expect(gameRequestInit('é'.repeat(30_001)).keepalive).toBe(false);
  });
});
