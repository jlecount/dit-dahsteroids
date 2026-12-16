import type { GameRecord } from '../game/engine';

/**
 * Keeps finished games until the server acknowledges them: the store holds queued games, and the sender
 * posts them to the server in order and removes each one the server has accepted or rejected for good.
 */

export interface QueuedGame {
  gameId: string;
  playedAt: number;
  utcOffsetMinutes: number;
  name?: string;
  record: GameRecord;
}

export interface ScoreQueueStore {
  add(game: QueuedGame): Promise<void>;
  /** The queued games with the earliest `playedAt`, in ascending `playedAt` order. */
  oldest(limit: number): Promise<QueuedGame[]>;
  remove(gameId: string): Promise<void>;
}

export class MemoryScoreQueueStore implements ScoreQueueStore {
  private readonly games = new Map<string, QueuedGame>();

  async add(game: QueuedGame): Promise<void> {
    this.games.set(game.gameId, game);
  }

  async oldest(limit: number): Promise<QueuedGame[]> {
    return [...this.games.values()].sort((a, b) => a.playedAt - b.playedAt).slice(0, limit);
  }

  async remove(gameId: string): Promise<void> {
    this.games.delete(gameId);
  }
}

const DB_NAME = 'dit-dahsteroids-score-queue';
const DB_VERSION = 1;
const STORE_NAME = 'queued_games';

/** IndexedDB-backed queue. Operations reject when IndexedDB is unavailable or cannot be opened. */
export class IdbScoreQueueStore implements ScoreQueueStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('score queue: IndexedDB is not available'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const games = req.result.createObjectStore(STORE_NAME, { keyPath: 'gameId' });
        games.createIndex('playedAt', 'playedAt');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('score queue: database open is blocked'));
    });
    return this.db;
  }

  async add(game: QueuedGame): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(game);
    await done(tx);
  }

  async oldest(limit: number): Promise<QueuedGame[]> {
    const db = await this.open();
    const index = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).index('playedAt');
    return wrap<QueuedGame[]>(index.getAll(undefined, limit));
  }

  async remove(gameId: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(gameId);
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

/** Creates a queued game for a finished game record, with a fresh `gameId` and the local UTC offset at `playedAt`. */
export function queuedGame(record: GameRecord, playedAt: number, name?: string): QueuedGame {
  return {
    gameId: crypto.randomUUID(),
    playedAt,
    utcOffsetMinutes: -new Date(playedAt).getTimezoneOffset(),
    ...(name ? { name } : {}),
    record,
  };
}

/** The JSON body for `POST /api/games`. `sentAt` is the client clock at send time. */
export function gameRequestBody(game: QueuedGame, sentAt: number): string {
  return JSON.stringify({
    gameId: game.gameId,
    playedAt: game.playedAt,
    sentAt,
    utcOffsetMinutes: game.utcOffsetMinutes,
    name: game.name,
    record: game.record,
  });
}

/** Sends one request body to the server. Resolves with the response status and text; rejects on a network failure. */
export type PostGame = (body: string) => Promise<{ status: number; text(): Promise<string> }>;

/** Browsers reject `keepalive` requests whose body exceeds 64 KiB; the margin below that covers headers. */
export const KEEPALIVE_MAX_BYTES = 60_000;

/** The fetch options for one request body. `keepalive` is set only when the browser accepts a body of this size. */
export function gameRequestInit(body: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: new TextEncoder().encode(body).length <= KEEPALIVE_MAX_BYTES,
  };
}

export const postGame: PostGame = (body) => fetch('./api/games', gameRequestInit(body));

export const FLUSH_BATCH = 5;
export const FLUSH_INTERVAL_MS = 60_000;

/**
 * Posts queued games oldest first. A 201, or a 4xx other than 429, removes the game; a 4xx other than 429 is
 * logged first. A 429, a 5xx or a network failure keeps the game and ends the flush; a network failure is logged.
 * Store errors propagate.
 */
export class ScoreQueueSender {
  private readonly store: ScoreQueueStore;
  private readonly post: PostGame;
  private readonly now: () => number;
  private inFlight: Promise<void> | null = null;

  constructor(store: ScoreQueueStore, post: PostGame, now: () => number = () => Date.now()) {
    this.store = store;
    this.post = post;
    this.now = now;
  }

  /** Runs one flush pass over up to `FLUSH_BATCH` games. A call during a running flush returns that flush. */
  flush(): Promise<void> {
    this.inFlight ??= this.sendOldest().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async sendOldest(): Promise<void> {
    for (const game of await this.store.oldest(FLUSH_BATCH)) {
      let response: { status: number; text(): Promise<string> };
      try {
        response = await this.post(gameRequestBody(game, this.now()));
      } catch (err) {
        console.warn('score queue: send failed, game kept for the next flush', game.gameId, err);
        return;
      }
      if (response.status === 201) {
        await this.store.remove(game.gameId);
      } else if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        console.error(`score queue: dropped game ${game.gameId}: ${response.status} ${await response.text()}`);
        await this.store.remove(game.gameId);
      } else {
        return;
      }
    }
  }
}
