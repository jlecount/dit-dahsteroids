// Owns the per-callsign player state: settings, training sessions, Koch progress and personal bests.
// Responsibility: the /api/players/:callsign/* routes and their tables. app.mjs only dispatches to handle().
import { CURRENT_SCORING_VERSION } from '../shared/scoring/scoring.js';
import { cleanName } from './callsign.mjs';

export const MAX_SETTINGS_BODY = 16 * 1024;
export const MAX_TRAINING_SESSION_BODY = 1024 * 1024;
export const MAX_ATTEMPTS_PER_PART = 5000;
export const MAX_PARTS_PER_SESSION = 10000;
// Same length as the shared high score table: TOP_N in app.mjs and MAX_HIGH_SCORES in src/training/highscores.ts.
// Defined here rather than imported from app.mjs, which imports this module.
export const MAX_PERSONAL_BESTS = 10;

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

const PLAYER_PATH = /^\/api\/players\/([^/]*)\/(settings|training-sessions|progress|personal-bests)$/;

/**
 * Splits /api/players/<callsign>/<resource>. Returns null when the path is not a player route.
 * @param {string} pathname
 * @returns {{ callsign: string, resource: string } | { error: 'bad callsign' } | null}
 */
export function parsePlayerPath(pathname) {
  const match = PLAYER_PATH.exec(pathname);
  if (match === null) return null;
  let callsign;
  try {
    callsign = decodeURIComponent(match[1]);
  } catch {
    return { error: 'bad callsign' };
  }
  if (callsign === '' || cleanName(callsign) !== callsign) return { error: 'bad callsign' };
  return { callsign, resource: match[2] };
}

/**
 * Decides whether a request may read or change a callsign's state. A callsign is registered when its account's
 * created_at is given; registration binds the callsign to that account's owner.
 * @param {{ registeredAt: number | null, sessionUsername: string | null, callsign: string }} input
 * @returns {'allow' | 'not_signed_in' | 'registered_to_another_user'}
 */
export function accessDecision({ registeredAt, sessionUsername, callsign }) {
  if (registeredAt === null) return 'allow';
  if (sessionUsername === callsign) return 'allow';
  if (sessionUsername === null) return 'not_signed_in';
  return 'registered_to_another_user';
}

/**
 * The refusal for one player route, or null when the route may proceed. GET of settings, progress and training
 * sessions answers 404 so the callsign's registration is not revealed; writes to settings and training sessions
 * answer 403 with the decision. Personal bests are public.
 * @param {string} method
 * @param {string} resource
 * @param {'allow' | 'not_signed_in' | 'registered_to_another_user'} decision
 * @returns {{ status: number, body: object } | null}
 */
export function accessRefusal(method, resource, decision) {
  if (decision === 'allow' || resource === 'personal-bests') return null;
  if (method === 'GET') return { status: 404, body: { error: 'not found' } };
  const writesProtected = resource === 'settings' || resource === 'training-sessions';
  if (writesProtected && (method === 'PUT' || method === 'POST' || method === 'DELETE')) {
    return { status: 403, body: { error: decision } };
  }
  return null;
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{ handle: (req: any, res: any, route: { callsign: string, resource: string }, http: object) => Promise<void> }}
 */
export function createPlayerState(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS player_settings (
      callsign TEXT PRIMARY KEY,
      settings_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS training_sessions (
      session_id TEXT NOT NULL,
      part INTEGER NOT NULL,
      callsign TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      meta_json TEXT NOT NULL,
      attempts_json TEXT NOT NULL,
      received_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, part)
    );
    CREATE INDEX IF NOT EXISTS training_sessions_callsign ON training_sessions (callsign, started_at);
    CREATE INDEX IF NOT EXISTS games_name ON games (name, scoring_version, score DESC, received_at ASC) WHERE state = 'finished';
  `);

  const readSettingsRow = db.prepare('SELECT settings_json, updated_at FROM player_settings WHERE callsign = ?');
  const upsertSettings = db.prepare(`INSERT INTO player_settings (callsign, settings_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(callsign) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at`);

  /** GET returns the stored record; PUT replaces it. Each write is stored as one JSON document. */
  async function settingsRoute(req, res, callsign, http) {
    if (req.method === 'GET') {
      const row = readSettingsRow.get(callsign);
      if (row === undefined) return http.json(res, 404, { error: 'not found' });
      const { config, themeId } = JSON.parse(row.settings_json);
      return http.json(res, 200, { config, themeId, updatedAt: row.updated_at });
    }
    if (req.method === 'PUT') {
      if (http.writesLimited(http.clientIp(req), Date.now())) return http.json(res, 429, { error: 'rate limited' });
      let body;
      try {
        body = JSON.parse(await http.readBody(req, MAX_SETTINGS_BODY));
      } catch (e) {
        if (e.status === 413) return http.json(res, 413, { error: 'too large' });
        return http.json(res, 400, { error: 'bad request' });
      }
      if (settingsProblem(body) !== null) return http.json(res, 400, { error: 'bad settings' });
      upsertSettings.run(callsign, JSON.stringify({ config: body.config, themeId: body.themeId }), Date.now());
      return http.send(res, 204, '');
    }
    return http.json(res, 405, { error: 'method not allowed' });
  }

  const insertSession = db.prepare(`INSERT OR IGNORE INTO training_sessions
    (session_id, part, callsign, started_at, meta_json, attempts_json, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const deleteSessionsFor = db.prepare('DELETE FROM training_sessions WHERE callsign = ?');

  /** POST stores one session upload once per session id; DELETE removes every session for the callsign. */
  async function trainingSessionsRoute(req, res, callsign, http) {
    if (req.method === 'POST') {
      if (http.writesLimited(http.clientIp(req), Date.now())) return http.json(res, 429, { error: 'rate limited' });
      let body;
      try {
        body = JSON.parse(await http.readBody(req, MAX_TRAINING_SESSION_BODY));
      } catch (e) {
        if (e.status === 413) return http.json(res, 413, { error: 'too large' });
        return http.json(res, 400, { error: 'bad request' });
      }
      if (sessionProblem(body) !== null) return http.json(res, 400, { error: 'bad session' });
      if (body.attempts.length > MAX_ATTEMPTS_PER_PART) return http.json(res, 413, { error: 'too many attempts' });
      insertSession.run(body.meta.id, body.part, callsign, body.meta.startedAt, JSON.stringify(body.meta), JSON.stringify(body.attempts), Date.now());
      return http.json(res, 201, { ok: true });
    }
    if (req.method === 'DELETE') {
      if (http.writesLimited(http.clientIp(req), Date.now())) return http.json(res, 429, { error: 'rate limited' });
      deleteSessionsFor.run(callsign);
      return http.send(res, 204, '');
    }
    return http.json(res, 405, { error: 'method not allowed' });
  }

  /** Returns the first problem with a training-session POST body, or null. */
  function sessionProblem(body) {
    if (!isObject(body)) return 'bad session';
    if (Object.keys(body).some((key) => key !== 'meta' && key !== 'part' && key !== 'attempts')) return 'bad session';
    const { meta, part, attempts } = body;
    if (!Number.isInteger(part) || part < 0 || part >= MAX_PARTS_PER_SESSION) return 'bad session';
    if (!isObject(meta) || typeof meta.id !== 'string' || meta.id.length < 1 || meta.id.length > 64) return 'bad session';
    if (typeof meta.startedAt !== 'number' || !Number.isFinite(meta.startedAt)) return 'bad session';
    if (!Array.isArray(attempts) || attempts.some((attempt) => !isObject(attempt))) return 'bad session';
    return null;
  }

  /** Returns the first problem with a settings PUT body, or null. */
  function settingsProblem(body) {
    if (!isObject(body)) return 'bad settings';
    if (Object.keys(body).some((key) => key !== 'config' && key !== 'themeId')) return 'bad settings';
    if (!isObject(body.config)) return 'bad settings';
    if (body.themeId !== null && typeof body.themeId !== 'string') return 'bad settings';
    return null;
  }

  const progressAttemptRows = db.prepare('SELECT attempts_json FROM training_sessions WHERE callsign = ? ORDER BY started_at ASC, session_id ASC, part ASC');
  const finishedGameBests = db.prepare(`SELECT score, played_at, wpm, hints, name FROM games
    WHERE name = ? AND scoring_version = ? AND state = 'finished' AND score > 0
    ORDER BY score DESC, received_at ASC LIMIT ?`);

  /** GET only. Progress is every stored session's attempts, oldest session first. */
  async function progressRoute(req, res, callsign, http) {
    if (req.method !== 'GET') return http.json(res, 405, { error: 'method not allowed' });
    const attempts = progressAttemptRows.all(callsign).flatMap((row) => JSON.parse(row.attempts_json));
    return http.json(res, 200, { attempts });
  }

  /** GET only. Personal bests are the callsign's best finished games at the current scoring version. */
  async function personalBestsRoute(req, res, callsign, http) {
    if (req.method !== 'GET') return http.json(res, 405, { error: 'method not allowed' });
    const rows = finishedGameBests.all(callsign, CURRENT_SCORING_VERSION, MAX_PERSONAL_BESTS);
    const scores = rows.map((row) => ({ score: row.score, playedAt: row.played_at, wpm: row.wpm, hints: row.hints, name: row.name }));
    return http.json(res, 200, { scores });
  }

  async function handle(req, res, route, http) {
    if (route.resource === 'settings') return settingsRoute(req, res, route.callsign, http);
    if (route.resource === 'training-sessions') return trainingSessionsRoute(req, res, route.callsign, http);
    if (route.resource === 'progress') return progressRoute(req, res, route.callsign, http);
    if (route.resource === 'personal-bests') return personalBestsRoute(req, res, route.callsign, http);
    return http.json(res, 405, { error: 'method not allowed' });
  }

  return { handle };
}
