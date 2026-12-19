import type { GameChunk } from '../../shared/chunks/gameChunks';
import { writeRefusalAction } from './writeRefusal';

/**
 * Keeps game chunks until the server acknowledges them: the store holds queued chunks, and the sender posts them
 * to the server in order and removes each one the server has accepted or rejected for good.
 */

export interface ChunkQueueStore {
  add(chunk: GameChunk): Promise<void>;
  /** Queued chunks ordered by `playedAt`, then `seq`. */
  oldest(limit: number): Promise<GameChunk[]>;
  remove(gameId: string, seq: number): Promise<void>;
}

const chunkKey = (gameId: string, seq: number) => `${gameId}:${seq}`;

const byPlayedAtThenSeq = (a: GameChunk, b: GameChunk) => a.playedAt - b.playedAt || a.seq - b.seq;

export class MemoryChunkQueueStore implements ChunkQueueStore {
  private readonly chunks = new Map<string, GameChunk>();

  async add(chunk: GameChunk): Promise<void> {
    this.chunks.set(chunkKey(chunk.gameId, chunk.seq), chunk);
  }

  async oldest(limit: number): Promise<GameChunk[]> {
    return [...this.chunks.values()].sort(byPlayedAtThenSeq).slice(0, limit);
  }

  async remove(gameId: string, seq: number): Promise<void> {
    this.chunks.delete(chunkKey(gameId, seq));
  }
}

const DB_NAME = 'dit-dahsteroids-chunk-queue';
const DB_VERSION = 1;
const STORE_NAME = 'queued_chunks';
const ORDER_INDEX = 'order';

/** IndexedDB-backed queue. Operations reject when IndexedDB is unavailable or cannot be opened. */
export class IdbChunkQueueStore implements ChunkQueueStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('chunk queue: IndexedDB is not available'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const chunks = req.result.createObjectStore(STORE_NAME, { keyPath: ['gameId', 'seq'] });
        chunks.createIndex(ORDER_INDEX, ['playedAt', 'seq']);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('chunk queue: database open is blocked'));
    });
    return this.db;
  }

  async add(chunk: GameChunk): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(chunk);
    await done(tx);
  }

  async oldest(limit: number): Promise<GameChunk[]> {
    const db = await this.open();
    const index = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).index(ORDER_INDEX);
    return wrap<GameChunk[]>(index.getAll(undefined, limit));
  }

  async remove(gameId: string, seq: number): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete([gameId, seq]);
    await done(tx);
  }
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

/** The JSON body for `POST /api/games`: the chunk plus `sentAt`, the client clock at send time. */
export function chunkRequestBody(chunk: GameChunk, sentAt: number): string {
  return JSON.stringify({ ...chunk, sentAt });
}

/** Sends one request body to the server. Resolves with the response status and text; rejects on a network failure. */
export type PostChunk = (body: string) => Promise<{ status: number; text(): Promise<string> }>;

/** Browsers reject `keepalive` requests whose body exceeds 64 KiB; the margin below that covers headers. */
export const KEEPALIVE_MAX_BYTES = 60_000;

/** The fetch options for one request body. `keepalive` is set only when the browser accepts a body of this size. */
export function chunkRequestInit(body: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: new TextEncoder().encode(body).length <= KEEPALIVE_MAX_BYTES,
  };
}

/**
 * Posts one body and reads the response body before resolving. Chrome counts a keepalive request against its
 * 64 KiB budget until its response body is read; unread bodies use up the budget and later keepalive posts fail.
 */
export const postChunk: PostChunk = async (body) => {
  const response = await fetch('./api/games', chunkRequestInit(body));
  const text = await response.text();
  return { status: response.status, text: async () => text };
};

export const FLUSH_BATCH = 5;
export const FLUSH_INTERVAL_MS = 60_000;

/**
 * Posts queued chunks oldest first. A 201, or a 4xx other than 429, removes the chunk; a 4xx other than 429 is
 * logged first. A 403 `not_signed_in` for the signed-in callsign keeps the chunk, skips that callsign's later chunks
 * for the rest of the flush and calls `onSignedOut` once. A 429, a 5xx or a network failure keeps the chunk and ends the flush; a network failure is logged.
 * Store errors propagate.
 */
export class ChunkQueueSender {
  private readonly store: ChunkQueueStore;
  private readonly post: PostChunk;
  private readonly accountCallsign: () => string;
  private readonly onSignedOut: () => void;
  private readonly now: () => number;
  private inFlight: Promise<void> | null = null;

  constructor(
    store: ChunkQueueStore,
    post: PostChunk,
    accountCallsign: () => string,
    onSignedOut: () => void,
    now: () => number = () => Date.now(),
  ) {
    this.store = store;
    this.post = post;
    this.accountCallsign = accountCallsign;
    this.onSignedOut = onSignedOut;
    this.now = now;
  }

  /** Runs one flush pass over up to `FLUSH_BATCH` chunks. A call during a running flush returns that flush. */
  flush(): Promise<void> {
    this.inFlight ??= this.sendOldest().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * Sends up to `FLUSH_BATCH` chunks per round. A chunk kept for `not_signed_in` is skipped, with every later chunk
   * of the same callsign so that callsign's writes stay in order; chunks of other callsigns are still sent. Rounds
   * repeat, asking the store for the skipped chunks as well, until a round keeps nothing new.
   */
  private async sendOldest(): Promise<void> {
    const keptCallsigns = new Set<string>();
    let skippedCount = 0;
    for (;;) {
      const keptBefore = keptCallsigns.size;
      const candidates = await this.store.oldest(FLUSH_BATCH + skippedCount);
      skippedCount = 0;
      for (const queued of candidates) {
        if (keptCallsigns.has(queued.name)) {
          skippedCount += 1;
          continue;
        }
        let response: { status: number; text(): Promise<string> };
        try {
          response = await this.post(chunkRequestBody(queued, this.now()));
        } catch (err) {
          console.warn('chunk queue: send failed, chunk kept for the next flush', queued.gameId, queued.seq, err);
          return;
        }
        if (response.status === 201) {
          await this.store.remove(queued.gameId, queued.seq);
        } else if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          const bodyText = await response.text();
          if (writeRefusalAction(response.status, bodyText, queued.name, this.accountCallsign()) === 'keep-signed-out') {
            if (keptCallsigns.size === 0) this.onSignedOut();
            keptCallsigns.add(queued.name);
            skippedCount += 1;
            continue;
          }
          console.error(`chunk queue: dropped chunk ${queued.gameId} seq ${queued.seq}: ${response.status} ${bodyText}`);
          await this.store.remove(queued.gameId, queued.seq);
        } else {
          return;
        }
      }
      if (keptCallsigns.size === keptBefore || skippedCount === 0) return;
    }
  }
}

/** Database the previous client queued whole games in. Nothing writes to it now. */
const LEGACY_SCORE_QUEUE_DB_NAME = 'dit-dahsteroids-score-queue';

/** Deletes the database the previous client queued whole games in. A failed delete is logged, never thrown. */
export function deleteLegacyScoreQueue(): void {
  if (typeof indexedDB === 'undefined') return;
  const req = indexedDB.deleteDatabase(LEGACY_SCORE_QUEUE_DB_NAME);
  req.onerror = () => console.error('chunk queue: could not delete the legacy score queue', req.error);
}
