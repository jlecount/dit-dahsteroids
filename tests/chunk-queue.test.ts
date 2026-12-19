import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameChunk } from '../shared/chunks/gameChunks';
import {
  FLUSH_BATCH,
  KEEPALIVE_MAX_BYTES,
  chunkRequestBody,
  chunkRequestInit,
  ChunkQueueSender,
  MemoryChunkQueueStore,
  deleteLegacyScoreQueue,
  postChunk,
  type PostChunk,
} from '../src/training/chunkQueue';

type Reply = { status: number; body?: string } | 'network';

/** A post stub that returns the scripted replies in order and records every body it is sent. */
function scriptedPost(replies: Reply[]) {
  const bodies: string[] = [];
  const post: PostChunk = async (body) => {
    bodies.push(body);
    const reply = replies.shift();
    if (reply === undefined) throw new Error('no scripted reply left');
    if (reply === 'network') throw new TypeError('Failed to fetch');
    return { status: reply.status, text: async () => reply.body ?? '' };
  };
  return { post, bodies };
}

const gameIdOf = (body: string) => (JSON.parse(body) as { gameId: string }).gameId;
const seqOf = (body: string) => (JSON.parse(body) as { seq: number }).seq;

/** A chunk with no levels; the queue never reads them. */
const chunk = (gameId: string, seq: number, playedAt: number, name = 'K1ABC'): GameChunk => ({
  gameId,
  seq,
  playedAt,
  utcOffsetMinutes: 0,
  paused: false,
  name,
  levels: [],
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('chunk queue', () => {
  it('removes a chunk on 201', async () => {
    const store = new MemoryChunkQueueStore();
    await store.add(chunk('game-a', 0, 1));
    const { post } = scriptedPost([{ status: 201 }]);

    await new ChunkQueueSender(store, post, () => '', () => {}).flush();

    expect(await store.oldest(10)).toEqual([]);
  });

  it('keeps chunks on 503, 429 and network errors, and stops the flush', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failures: Reply[] = [{ status: 503 }, { status: 429 }, 'network'];
    for (const failure of failures) {
      const store = new MemoryChunkQueueStore();
      await store.add(chunk('game-a', 0, 1));
      await store.add(chunk('game-b', 0, 2));
      const { post, bodies } = scriptedPost([failure]);

      await new ChunkQueueSender(store, post, () => '', () => {}).flush();

      expect(bodies).toHaveLength(1);
      expect(await store.oldest(10)).toHaveLength(2);
    }
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('logs a warning naming the game when the network fails, and keeps the chunk', async () => {
    const store = new MemoryChunkQueueStore();
    const queued = chunk('game-a', 0, 1);
    await store.add(queued);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { post } = scriptedPost(['network']);

    await new ChunkQueueSender(store, post, () => '', () => {}).flush();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]!.map(String).join(' ')).toContain('game-a');
    expect(await store.oldest(10)).toEqual([queued]);
  });

  it('sends every queued chunk, oldest first, once the server returns', async () => {
    const store = new MemoryChunkQueueStore();
    const playedAts = [50, 10, 70, 30, 60, 20, 40];
    for (const playedAt of playedAts) await store.add(chunk(`game-${playedAt}`, 0, playedAt));
    const { post, bodies } = scriptedPost([
      { status: 503 }, { status: 503 }, { status: 503 },
      { status: 201 }, { status: 201 }, { status: 201 }, { status: 201 }, { status: 201 },
      { status: 201 }, { status: 201 },
    ]);
    const sender = new ChunkQueueSender(store, post, () => '', () => {});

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

  it('drops a chunk the server rejects, logs it, and sends the next one', async () => {
    const store = new MemoryChunkQueueStore();
    await store.add(chunk('game-rejected', 0, 1));
    await store.add(chunk('game-accepted', 0, 2));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { post, bodies } = scriptedPost([
      { status: 400, body: '{"error":"bad record.levels"}' },
      { status: 201 },
    ]);

    await new ChunkQueueSender(store, post, () => '', () => {}).flush();

    expect(bodies.map(gameIdOf)).toEqual(['game-rejected', 'game-accepted']);
    expect(await store.oldest(10)).toEqual([]);
    expect(errors).toHaveBeenCalledTimes(1);
    const message = String(errors.mock.calls[0]![0]);
    expect(message).toContain('game-rejected');
    expect(message).toContain('bad record.levels');
  });

  it('posts each chunk once when flushes overlap', async () => {
    const store = new MemoryChunkQueueStore();
    const chunks = [chunk('game-a', 0, 1), chunk('game-b', 0, 2)];
    for (const queued of chunks) await store.add(queued);
    const posted: string[] = [];
    const post: PostChunk = async (body) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      posted.push(`${gameIdOf(body)}/${seqOf(body)}`);
      return { status: 201, text: async () => '' };
    };
    const sender = new ChunkQueueSender(store, post, () => '', () => {});

    await Promise.all([sender.flush(), sender.flush()]);

    expect(posted.sort()).toEqual(['game-a/0', 'game-b/0']);
  });

  it('sends chunks of one game in seq order', async () => {
    const store = new MemoryChunkQueueStore();
    await store.add(chunk('game-a', 2, 1));
    await store.add(chunk('game-a', 0, 1));
    await store.add(chunk('game-a', 1, 1));
    const { post, bodies } = scriptedPost([{ status: 201 }, { status: 201 }, { status: 201 }]);

    await new ChunkQueueSender(store, post, () => '', () => {}).flush();

    expect(bodies.map(seqOf)).toEqual([0, 1, 2]);
  });

  it('orders by playedAt before seq', async () => {
    const store = new MemoryChunkQueueStore();
    const gameAChunk = chunk('game-a', 3, 1);
    const gameBChunk = chunk('game-b', 0, 2);
    await store.add(gameBChunk);
    await store.add(gameAChunk);

    expect(await store.oldest(10)).toEqual([gameAChunk, gameBChunk]);
  });

  it('removes only the acknowledged chunk', async () => {
    const store = new MemoryChunkQueueStore();
    await store.add(chunk('game-a', 0, 1));
    await store.add(chunk('game-a', 1, 1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { post } = scriptedPost([{ status: 201 }, { status: 503 }]);

    await new ChunkQueueSender(store, post, () => '', () => {}).flush();

    expect(warn).not.toHaveBeenCalled();
    expect((await store.oldest(10)).map((c) => c.seq)).toEqual([1]);
  });

  it('keeps a chunk refused with not_signed_in for the account callsign and calls onSignedOut', async () => {
    const store = new MemoryChunkQueueStore();
    const refused = chunk('game-a', 0, 1);
    await store.add(refused);
    await store.add(chunk('game-b', 0, 2));
    const onSignedOut = vi.fn();
    const { post, bodies } = scriptedPost([{ status: 403, body: '{"error":"not_signed_in"}' }]);

    await new ChunkQueueSender(store, post, () => 'K1ABC', onSignedOut).flush();

    expect(bodies).toHaveLength(1);
    expect(await store.oldest(10)).toEqual([refused, chunk('game-b', 0, 2)]);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('skips kept chunks of the account callsign and sends the next callsign\'s chunk, even past a full batch of kept chunks', async () => {
    const store = new MemoryChunkQueueStore();
    for (let i = 0; i <= FLUSH_BATCH; i += 1) await store.add(chunk('game-a', i, 1));
    const open = chunk('game-b', 0, 2, 'W2XYZ');
    await store.add(open);
    const onSignedOut = vi.fn();
    const { post, bodies } = scriptedPost([{ status: 403, body: '{"error":"not_signed_in"}' }, { status: 201 }]);

    await new ChunkQueueSender(store, post, () => 'K1ABC', onSignedOut).flush();

    expect(bodies.map(gameIdOf)).toEqual(['game-a', 'game-b']);
    expect((await store.oldest(20)).map((c) => c.gameId)).toEqual(Array(FLUSH_BATCH + 1).fill('game-a'));
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('drops a chunk refused with registered_to_another_user', async () => {
    const store = new MemoryChunkQueueStore();
    await store.add(chunk('game-a', 0, 1));
    await store.add(chunk('game-b', 0, 2));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onSignedOut = vi.fn();
    const { post, bodies } = scriptedPost([
      { status: 403, body: '{"error":"registered_to_another_user"}' },
      { status: 201 },
    ]);

    await new ChunkQueueSender(store, post, () => 'K1ABC', onSignedOut).flush();

    expect(bodies.map(gameIdOf)).toEqual(['game-a', 'game-b']);
    expect(await store.oldest(10)).toEqual([]);
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it('request body is the chunk plus sentAt', () => {
    const queued = chunk('game-a', 0, 1000);

    expect(JSON.parse(chunkRequestBody(queued, 99))).toEqual({ ...queued, sentAt: 99 });
  });

  it('carries the name', () => {
    expect(JSON.parse(chunkRequestBody(chunk('game-a', 0, 1), 2)).name).toBe('K1ABC');
  });
});

describe('chunk request init', () => {
  it('sets keepalive for a body within the keepalive limit', () => {
    expect(chunkRequestInit('x'.repeat(KEEPALIVE_MAX_BYTES)).keepalive).toBe(true);
  });

  it('clears keepalive for a body over the keepalive limit', () => {
    expect(chunkRequestInit('x'.repeat(KEEPALIVE_MAX_BYTES + 1)).keepalive).toBe(false);
  });

  it('measures the limit in UTF-8 bytes, not characters', () => {
    // 30 001 characters of 'é' are 60 002 bytes.
    expect(chunkRequestInit('é'.repeat(30_001)).keepalive).toBe(false);
  });
});

describe('postChunk', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Chrome counts a keepalive request against its 64 KiB budget until the response body is read.
  it('reads the response body before resolving, for every status', async () => {
    for (const status of [201, 400, 500]) {
      const response = new Response('{"ok":true}', { status });
      vi.stubGlobal('fetch', vi.fn(async () => response));
      const reply = await postChunk('{}');
      expect(response.bodyUsed).toBe(true);
      expect(reply.status).toBe(status);
      expect(await reply.text()).toBe('{"ok":true}');
    }
  });
});

describe('legacy score queue deletion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deletes the database the previous client queued whole games in', () => {
    const request: { onerror: null | (() => void); error: unknown } = { onerror: null, error: null };
    const deleteDatabase = vi.fn(() => request);
    vi.stubGlobal('indexedDB', { deleteDatabase });
    deleteLegacyScoreQueue();
    expect(deleteDatabase).toHaveBeenCalledWith('dit-dahsteroids-score-queue');
  });

  it('logs a failed delete and does not throw', () => {
    const request: { onerror: null | (() => void); error: unknown } = { onerror: null, error: new Error('blocked') };
    vi.stubGlobal('indexedDB', { deleteDatabase: () => request });
    const logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    deleteLegacyScoreQueue();
    request.onerror?.();
    expect(logSpy).toHaveBeenCalledWith('chunk queue: could not delete the legacy score queue', request.error);
    logSpy.mockRestore();
  });

  it('does nothing when IndexedDB is unavailable', () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(() => deleteLegacyScoreQueue()).not.toThrow();
  });
});
