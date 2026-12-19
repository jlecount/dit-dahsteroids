import { splitSession, type PlayerApi, type PlayerSettingsRecord, type SendResult, type TrainingSessionPart, type TrainingSessionUpload } from './playerApi';
import { writeRefusalAction } from './writeRefusal';

/**
 * Holds player-state writes (settings and training sessions) until the server accepts them. The store keeps the
 * queued items; the outbox sends them oldest first and removes each one the server has accepted or rejected for good.
 * A 403 `not_signed_in` for the signed-in callsign keeps the item, skips that callsign's later items and calls `onSignedOut`.
 */

export type OutboxItem =
  | { kind: 'settings'; key: string; callsign: string; record: PlayerSettingsRecord; queuedAt: number }
  | { kind: 'session'; key: string; callsign: string; part: TrainingSessionPart; queuedAt: number };

export const settingsKey = (callsign: string) => `settings:${callsign}`;
/** Key of one part of a session. */
export const sessionKey = (sessionId: string, part: number) => `session:${sessionId}:${part}`;

export interface PlayerOutboxStore {
  /** Replaces any item with the same key. */
  put(item: OutboxItem): Promise<void>;
  /** Queued items ordered by `queuedAt`. */
  oldest(limit: number): Promise<OutboxItem[]>;
  /** Removes the item with this key only if it was queued at `queuedAt`; a newer item under the same key stays. */
  remove(key: string, queuedAt: number): Promise<void>;
  has(key: string): Promise<boolean>;
  /** Removes every session item for the callsign. Settings items are kept. */
  removeSessionsFor(callsign: string): Promise<void>;
}

const byQueuedAt = (a: OutboxItem, b: OutboxItem) => a.queuedAt - b.queuedAt;

export class MemoryPlayerOutboxStore implements PlayerOutboxStore {
  private readonly items = new Map<string, OutboxItem>();

  async put(item: OutboxItem): Promise<void> {
    this.items.set(item.key, item);
  }

  async oldest(limit: number): Promise<OutboxItem[]> {
    return [...this.items.values()].sort(byQueuedAt).slice(0, limit);
  }

  async remove(key: string, queuedAt: number): Promise<void> {
    if (this.items.get(key)?.queuedAt === queuedAt) this.items.delete(key);
  }

  async has(key: string): Promise<boolean> {
    return this.items.has(key);
  }

  async removeSessionsFor(callsign: string): Promise<void> {
    for (const [key, item] of this.items) {
      if (item.kind === 'session' && item.callsign === callsign) this.items.delete(key);
    }
  }
}

const DB_NAME = 'dit-dahsteroids-player-outbox';
const DB_VERSION = 1;
const STORE_NAME = 'queued_writes';
const ORDER_INDEX = 'queuedAt';

/** IndexedDB-backed outbox. Operations reject when IndexedDB is unavailable or cannot be opened. */
export class IdbPlayerOutboxStore implements PlayerOutboxStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('player outbox: IndexedDB is not available'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const writes = req.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
        writes.createIndex(ORDER_INDEX, 'queuedAt');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('player outbox: database open is blocked'));
    });
    return this.db;
  }

  async put(item: OutboxItem): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    await done(tx);
  }

  async oldest(limit: number): Promise<OutboxItem[]> {
    const db = await this.open();
    const index = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).index(ORDER_INDEX);
    return wrap<OutboxItem[]>(index.getAll(undefined, limit));
  }

  async remove(key: string, queuedAt: number): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const current = await wrap<OutboxItem | undefined>(store.get(key));
    if (current?.queuedAt === queuedAt) store.delete(key);
    await done(tx);
  }

  async has(key: string): Promise<boolean> {
    const db = await this.open();
    const count = await wrap<number>(db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).count(key));
    return count > 0;
  }

  async removeSessionsFor(callsign: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const cursorRequest = tx.objectStore(STORE_NAME).openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const item = cursor.value as OutboxItem;
      if (item.kind === 'session' && item.callsign === callsign) cursor.delete();
      cursor.continue();
    };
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

/** Most items one flush pass sends. */
export const PLAYER_FLUSH_BATCH = 20;

/**
 * Sends queued writes oldest first, repeating while writes keep arriving. A 2xx removes the item; a 4xx other than 429 is logged and removes the item; a
 * 429, a 5xx or another status keeps the item and ends the flush. A network failure is logged, keeps the item and
 * ends the flush. Store errors propagate.
 */
export class PlayerOutbox {
  private readonly store: PlayerOutboxStore;
  private readonly api: Pick<PlayerApi, 'putSettings' | 'postTrainingSession'>;
  private readonly accountCallsign: () => string;
  private readonly onSignedOut: () => void;
  private readonly now: () => number;
  private inFlight: Promise<void> | null = null;
  private lastQueuedAt = 0;
  private queuedCount = 0;

  constructor(
    store: PlayerOutboxStore,
    api: Pick<PlayerApi, 'putSettings' | 'postTrainingSession'>,
    accountCallsign: () => string,
    onSignedOut: () => void,
    now: () => number = () => Date.now(),
  ) {
    this.store = store;
    this.api = api;
    this.accountCallsign = accountCallsign;
    this.onSignedOut = onSignedOut;
    this.now = now;
  }

  /** A time later than every earlier one, so `remove(key, queuedAt)` never matches a newer item under the same key. */
  private nextQueuedAt(): number {
    this.queuedCount += 1;
    this.lastQueuedAt = Math.max(this.now(), this.lastQueuedAt + 1);
    return this.lastQueuedAt;
  }

  /** Replaces the callsign's queued settings with this record. */
  async queueSettings(callsign: string, record: PlayerSettingsRecord): Promise<void> {
    await this.store.put({ kind: 'settings', key: settingsKey(callsign), callsign, record, queuedAt: this.nextQueuedAt() });
  }

  /** Queues one training session as one item per part. A part already queued under the same key is replaced. */
  async queueSession(callsign: string, upload: TrainingSessionUpload): Promise<void> {
    for (const part of splitSession(upload)) {
      await this.store.put({
        kind: 'session',
        key: sessionKey(part.meta.id, part.part),
        callsign,
        part,
        queuedAt: this.nextQueuedAt(),
      });
    }
  }

  hasPendingSettings(callsign: string): Promise<boolean> {
    return this.store.has(settingsKey(callsign));
  }

  /** Waits for a running flush, then removes the callsign's queued sessions. */
  async discardSessionsFor(callsign: string): Promise<void> {
    await this.inFlight;
    await this.store.removeSessionsFor(callsign);
  }

  /**
   * Runs passes of up to `PLAYER_FLUSH_BATCH` items. After a pass that sent its whole batch, or during which a write
   * was queued, another pass runs. A pass that sends nothing or ends on a kept item ends the flush. A call during a
   * running flush returns that flush.
   */
  flush(): Promise<void> {
    this.inFlight ??= this.sendUntilSettled().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async sendUntilSettled(): Promise<void> {
    for (;;) {
      const queuedBefore = this.queuedCount;
      const pass = await this.sendOldest();
      if (pass.keptItem || pass.handled === 0) return;
      if (pass.handled < PLAYER_FLUSH_BATCH && this.queuedCount === queuedBefore) return;
    }
  }

  /**
   * One pass. `handled` counts items the server accepted or rejected for good; `keptItem` is set when the pass ended on
   * a 429, a 5xx or a network failure. An item kept for `not_signed_in` is skipped, with every later item of the same
   * callsign so that callsign's writes stay in order; items of other callsigns are still sent. Rounds repeat, asking
   * the store for the skipped items as well, until a round keeps nothing new.
   */
  private async sendOldest(): Promise<{ handled: number; keptItem: boolean }> {
    let handled = 0;
    const keptCallsigns = new Set<string>();
    let skippedCount = 0;
    for (;;) {
      const keptBefore = keptCallsigns.size;
      const candidates = await this.store.oldest(PLAYER_FLUSH_BATCH + skippedCount);
      skippedCount = 0;
      for (const item of candidates) {
        if (keptCallsigns.has(item.callsign)) {
          skippedCount += 1;
          continue;
        }
        let response: SendResult;
        try {
          response = await this.send(item);
        } catch (err) {
          console.warn('player outbox: send failed, item kept for the next flush', item.key, err);
          return { handled, keptItem: true };
        }
        if (response.status >= 200 && response.status < 300) {
          await this.store.remove(item.key, item.queuedAt);
        } else if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          const bodyText = await response.text();
          if (writeRefusalAction(response.status, bodyText, item.callsign, this.accountCallsign()) === 'keep-signed-out') {
            if (keptCallsigns.size === 0) this.onSignedOut();
            keptCallsigns.add(item.callsign);
            skippedCount += 1;
            continue;
          }
          console.error(`player outbox: dropped ${item.key}: ${response.status} ${bodyText}`);
          await this.store.remove(item.key, item.queuedAt);
        } else {
          return { handled, keptItem: true };
        }
        handled += 1;
      }
      if (keptCallsigns.size === keptBefore || skippedCount === 0) return { handled, keptItem: false };
    }
  }

  private send(item: OutboxItem): Promise<SendResult> {
    return item.kind === 'settings'
      ? this.api.putSettings(item.callsign, item.record)
      : this.api.postTrainingSession(item.callsign, item.part);
  }
}
