import type { TrainingSessionUpload } from './playerApi';
import type { Attempt } from './log';

/** Conditions a session was played under (spec §11.4: tag data for later comparison). */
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

export interface HistoryStore {
  saveSession(meta: SessionMeta, attempts: StoredAttempt[]): Promise<void>;
  loadAttempts(): Promise<StoredAttempt[]>;
  /** Each stored session with its attempts, matched on `sessionId`. Sessions with no attempts are omitted. */
  loadSessions(): Promise<TrainingSessionUpload[]>;
  clear(): Promise<void>;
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
  async loadSessions(): Promise<TrainingSessionUpload[]> {
    return sessionsWithAttempts(this.sessions, this.attempts);
  }
  async clear(): Promise<void> {
    this.sessions = [];
    this.attempts = [];
  }
}

/** Pairs each session with the attempts whose `sessionId` matches, and drops sessions that have none. */
function sessionsWithAttempts(sessions: SessionMeta[], attempts: StoredAttempt[]): TrainingSessionUpload[] {
  return sessions
    .map((meta) => ({ meta, attempts: attempts.filter((a) => a.sessionId === meta.id) }))
    .filter((session) => session.attempts.length > 0);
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

  async loadSessions(): Promise<TrainingSessionUpload[]> {
    const db = await this.open();
    if (!db) return [];
    const tx = db.transaction(['sessions', 'attempts'], 'readonly');
    const [sessions, attempts] = await Promise.all([
      wrap<SessionMeta[]>(tx.objectStore('sessions').getAll()),
      wrap<StoredAttempt[]>(tx.objectStore('attempts').getAll()),
    ]);
    return sessionsWithAttempts(sessions, attempts);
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
