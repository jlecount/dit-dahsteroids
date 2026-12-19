import type { HighScore } from './highscores';
import type { SessionMeta, StoredAttempt } from './history';

/**
 * Client for the per-callsign player-state endpoints under `/api/players/:callsign/`. Owns the request shapes and
 * the status-to-result mapping; it holds no queue and no local state.
 */

export interface PlayerSettingsRecord {
  config: unknown;
  themeId: string | null;
}

export type SettingsRead =
  | { kind: 'found'; record: PlayerSettingsRecord }
  | { kind: 'none' }
  | { kind: 'offline' };

export interface TrainingSessionUpload {
  meta: SessionMeta;
  attempts: StoredAttempt[];
}

/** One part of a session upload. Parts of one session share `meta.id` and are numbered from 0. */
export interface TrainingSessionPart {
  meta: SessionMeta;
  part: number;
  attempts: StoredAttempt[];
}

/** Largest serialized part body the client sends. Below the server's 1 MiB session body limit. */
export const MAX_PART_BYTES = 256 * 1024;
/** Most attempts one part holds. Below the server's per-part attempt limit. */
export const MAX_PART_ATTEMPTS = 1000;

/** A write response: the status, and the body text, which is read before the result resolves. */
export interface SendResult {
  status: number;
  text(): Promise<string>;
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const playerPath = (callsign: string, resource: string) =>
  `./api/players/${encodeURIComponent(callsign)}/${resource}`;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads the response body before resolving, so the caller can send the next request while the status is known. */
async function toSendResult(response: Response): Promise<SendResult> {
  const text = await response.text();
  return { status: response.status, text: async () => text };
}

export class PlayerApi {
  private readonly fetchFn: Fetch;

  constructor(fetchFn: Fetch = (url, init) => fetch(url, init)) {
    this.fetchFn = fetchFn;
  }

  /** Reads the stored settings. A network failure or 503 is `offline`; a 404 is `none`. */
  async readSettings(callsign: string): Promise<SettingsRead> {
    let response: Response;
    try {
      response = await this.fetchFn(playerPath(callsign, 'settings'));
    } catch {
      return { kind: 'offline' };
    }
    if (response.status === 404) return { kind: 'none' };
    if (response.status === 503) return { kind: 'offline' };
    if (response.status !== 200) throw new Error(`settings read: HTTP ${response.status}`);
    const body: unknown = await response.json();
    if (!isObject(body) || !isObject(body.config)) throw new Error('settings read: body has no config object');
    if (body.themeId !== null && typeof body.themeId !== 'string') {
      throw new Error('settings read: themeId is neither a string nor null');
    }
    return { kind: 'found', record: { config: body.config, themeId: body.themeId } };
  }

  /** Reads the stored Koch progress attempts. Throws on a network failure, a non-200 status or a malformed body. */
  async readProgress(callsign: string): Promise<StoredAttempt[]> {
    const response = await this.fetchFn(playerPath(callsign, 'progress'));
    if (response.status !== 200) throw new Error(`progress read: HTTP ${response.status}`);
    const body: unknown = await response.json();
    if (!isObject(body) || !Array.isArray(body.attempts)) throw new Error('progress read: attempts is not an array');
    return body.attempts as StoredAttempt[];
  }

  /** Reads the stored personal bests, best first. Resolves `null` when the request fails or the status is not 200. */
  async readPersonalBests(callsign: string): Promise<HighScore[] | null> {
    let response: Response;
    try {
      response = await this.fetchFn(playerPath(callsign, 'personal-bests'));
    } catch {
      return null;
    }
    if (response.status !== 200) return null;
    const body = (await response.json()) as { scores: Array<{ score: number; playedAt: number; wpm: number; hints: number; name: string }> };
    return body.scores.map((s) => ({ score: s.score, at: s.playedAt, wpm: s.wpm, hints: s.hints, name: s.name }));
  }

  /** Replaces the stored settings. Rejects on a network failure. */
  async putSettings(callsign: string, record: PlayerSettingsRecord): Promise<SendResult> {
    const response = await this.fetchFn(playerPath(callsign, 'settings'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    return toSendResult(response);
  }

  /** Stores one training session part. Rejects on a network failure. */
  async postTrainingSession(callsign: string, part: TrainingSessionPart): Promise<SendResult> {
    const response = await this.fetchFn(playerPath(callsign, 'training-sessions'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(part),
    });
    return toSendResult(response);
  }

  /** Deletes every stored training session for the callsign. Throws unless the server answers 204. */
  async deleteTrainingSessions(callsign: string): Promise<void> {
    const response = await this.fetchFn(playerPath(callsign, 'training-sessions'), { method: 'DELETE' });
    if (response.status !== 204) throw new Error(`training sessions delete: HTTP ${response.status}`);
  }
}

/**
 * Splits a session into parts that each fit the server's limits. Parts are numbered from 0 and keep the attempts in
 * order. A session with no attempts yields one part with no attempts. Throws when a single attempt cannot fit a part.
 */
export function splitSession(upload: TrainingSessionUpload): TrainingSessionPart[] {
  const parts: TrainingSessionPart[] = [];
  let current = emptyPart(upload.meta, 0);
  let used = JSON.stringify(current).length;
  for (const attempt of upload.attempts) {
    const json = JSON.stringify(attempt);
    const separatorCost = current.attempts.length === 0 ? 0 : 1;
    const fits = current.attempts.length < MAX_PART_ATTEMPTS && used + separatorCost + json.length <= MAX_PART_BYTES;
    if (!fits && current.attempts.length > 0) {
      parts.push(current);
      current = emptyPart(upload.meta, parts.length);
      used = JSON.stringify(current).length;
    }
    const cost = (current.attempts.length === 0 ? 0 : 1) + json.length;
    if (used + cost > MAX_PART_BYTES) throw new Error(`session ${upload.meta.id}: one attempt does not fit a part`);
    current.attempts.push(attempt);
    used += cost;
  }
  parts.push(current);
  return parts;
}

const emptyPart = (meta: SessionMeta, part: number): TrainingSessionPart => ({ meta, part, attempts: [] });
