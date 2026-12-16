import type { Attempt } from './log';

/** Conditions a session was played under (spec §12.4: tag data for later comparison). */
export interface SessionMeta {
  id: string;
  /** Wall-clock start, ms since epoch. */
  startedAt: number;
  mode: string;
  playback: string;
  wpm: number;
  sidetone: number;
  pool: string[];
  targeting: 'keyboard';
}

export interface StoredAttempt extends Attempt {
  sessionId: string;
  /** Wall-clock ms since epoch (session start plus offset on the audio clock). */
  at: number;
  mode: string;
  wpm: number;
}

export interface CharStats {
  char: string;
  presentations: number;
  correct: number;
  incorrect: number;
  accuracy: number;
  medianLatency: number | null;
  /** Share of attempts answered correctly with no replay and no reference lookup. */
  firstHearingRate: number;
  referenceRate: number;
  /** Accuracy over the most recent attempts minus accuracy over the rest; null if too few. */
  trend: number | null;
}

export interface HistoryStore {
  saveSession(meta: SessionMeta, attempts: StoredAttempt[]): Promise<void>;
  loadAttempts(): Promise<StoredAttempt[]>;
  clear(): Promise<void>;
}

const RECENT = 10;

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Per-character proficiency (spec §12.3). Attempts are keyed by the expected character. */
export function charStats(attempts: StoredAttempt[]): CharStats[] {
  const by = new Map<string, StoredAttempt[]>();
  // Hinted attempts are not tallied. Stored records from before the hinted field count as not hinted.
  for (const a of [...attempts].filter((x) => !x.hinted).sort((x, y) => x.at - y.at)) {
    const list = by.get(a.expected) ?? [];
    list.push(a);
    by.set(a.expected, list);
  }
  const out: CharStats[] = [];
  for (const [char, list] of by) {
    const correct = list.filter((a) => a.correct);
    const lat = correct.map((a) => a.latency).filter((l): l is number => l !== null);
    const acc = (xs: StoredAttempt[]) => xs.filter((a) => a.correct).length / xs.length;
    const older = list.slice(0, -RECENT);
    const recent = list.slice(-RECENT);
    out.push({
      char,
      presentations: list.length,
      correct: correct.length,
      incorrect: list.length - correct.length,
      accuracy: acc(list),
      medianLatency: median(lat),
      firstHearingRate: list.filter((a) => a.correct && a.heard <= 1 && a.referenceUses === 0).length / list.length,
      referenceRate: list.filter((a) => a.referenceUses > 0).length / list.length,
      trend: older.length >= RECENT ? acc(recent) - acc(older) : null,
    });
  }
  return out.sort((a, b) => a.char.localeCompare(b.char));
}

export function toStored(meta: SessionMeta, attempts: Attempt[]): StoredAttempt[] {
  const t0 = attempts.length ? attempts[0]!.time : 0;
  return attempts.map((a) => ({
    ...a,
    sessionId: meta.id,
    at: meta.startedAt + Math.round((a.time - t0) * 1000),
    mode: meta.mode,
    wpm: meta.wpm,
  }));
}

export class MemoryHistoryStore implements HistoryStore {
  sessions: SessionMeta[] = [];
  attempts: StoredAttempt[] = [];
  async saveSession(meta: SessionMeta, attempts: StoredAttempt[]): Promise<void> {
    this.sessions.push(meta);
    this.attempts.push(...attempts);
  }
  async loadAttempts(): Promise<StoredAttempt[]> {
    return [...this.attempts];
  }
  async clear(): Promise<void> {
    this.sessions = [];
    this.attempts = [];
  }
}

const DB_NAME = 'dit-dahsteroids';
const DB_VERSION = 1;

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

/** IndexedDB-backed history. Every method resolves quietly if storage is unavailable. */
export class IdbHistoryStore implements HistoryStore {
  private db: Promise<IDBDatabase | null> | null = null;

  private open(): Promise<IDBDatabase | null> {
    this.db ??= new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('sessions', { keyPath: 'id' });
        const at = db.createObjectStore('attempts', { autoIncrement: true });
        at.createIndex('expected', 'expected');
        at.createIndex('sessionId', 'sessionId');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
    return this.db;
  }

  async saveSession(meta: SessionMeta, attempts: StoredAttempt[]): Promise<void> {
    const db = await this.open();
    if (!db) return;
    const tx = db.transaction(['sessions', 'attempts'], 'readwrite');
    tx.objectStore('sessions').put(meta);
    const store = tx.objectStore('attempts');
    for (const a of attempts) store.add(a);
    await done(tx);
  }

  async loadAttempts(): Promise<StoredAttempt[]> {
    const db = await this.open();
    if (!db) return [];
    return wrap(db.transaction('attempts').objectStore('attempts').getAll());
  }

  async clear(): Promise<void> {
    const db = await this.open();
    if (!db) return;
    const tx = db.transaction(['sessions', 'attempts'], 'readwrite');
    tx.objectStore('sessions').clear();
    tx.objectStore('attempts').clear();
    await done(tx);
  }
}
