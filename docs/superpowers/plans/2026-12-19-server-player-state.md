# Server-side Player State Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store settings, Koch progress, training history and personal bests per callsign on the server, so a player finds them on any computer.

**Architecture:** A new server module `server/playerState.mjs` owns the two new tables and the `/api/players/:callsign/*` routes; `server/app.mjs` only dispatches to it. On the client, `src/training/playerApi.ts` wraps the endpoints, `src/training/playerOutbox.ts` queues writes in IndexedDB until the server accepts them, and `src/training/playerSync.ts` holds the settings-read, migration and clear-history rules. `src/main.ts` and `src/ui/panels.ts` only wire these in.

**Tech Stack:** TypeScript client (Vite), plain Node `http` + `node:sqlite` server, Vitest (node environment, no DOM).

**Spec:** `docs/superpowers/specs/2026-12-19-server-player-state-design.md`

## Global Constraints

- Server has no runtime dependencies. No new npm packages anywhere.
- Callsigns are normalised by `cleanName` (uppercase, `A-Z0-9/-`, 12 chars); client `src/training/highscores.ts`, server `server/app.mjs`.
- Every `/api/players/*` route passes through one `mayAccessCallsign(req, callsign)` function that returns `true` for now.
- Settings writes happen only on explicit change: Settings applied, board settings adopted, Koch level-up, setup completed. Never on load, first sync, or a callsign change alone (fields edited in the same Settings Apply are written).
- While a settings write for a callsign is queued, server reads of that callsign's settings are ignored.
- Offline line text, exactly: `Offline: settings and progress not synced`
- Setup welcome text, exactly: `Welcome back, <CALLSIGN>` (callsign as stored, uppercase).
- Uploads reuse the chunk-queue rule: 2xx removes; 4xx other than 429 logs and removes; 429, 5xx, network failure keep the item and end the flush.
- No commit carries a `Co-Authored-By` line. Do not push.
- Each task: `npx vitest run <test file>` green, then `npm run typecheck` green, before committing.

## Review Focus

1. Callsign with `/` (e.g. `K1ABC/P`) in the URL: client encodes it, server decodes it and finds the same record. (Task 2, Task 5)
2. Lowercase or illegal callsign in the URL: server answers 400 `bad callsign`, no row written. (Task 2)
3. Settings record written by an older client with missing fields: client loads it through `normalizeConfig`. (Task 7)
4. Same training session posted twice (retry after a lost response): server stores it once. (Task 3)
5. Level-up queued offline, then a settings read succeeds: the read does not replace the local config. (Task 7)

---

## Server

### Task 1: Player-state tables and route skeleton

**Files:**
- Create: `server/playerState.mjs`
- Modify: `server/app.mjs` (`createApp`: call `createPlayerState(db)`; `api()`: dispatch `/api/players/` paths)
- Test: `tests/server-player-state.test.mjs`

**Interfaces:**
- Produces (in `server/playerState.mjs`):
  - `export const MAX_SETTINGS_BODY = 16 * 1024`
  - `export const MAX_TRAINING_SESSION_BODY = 1024 * 1024`
  - `export const MAX_ATTEMPTS_PER_SESSION = 5000`
  - `export function parsePlayerPath(pathname: string): { callsign: string, resource: 'settings'|'training-sessions'|'progress'|'personal-bests' } | { error: 'bad callsign' } | null` — `null` when the path is not `/api/players/<seg>/<resource>` with a known resource. `<seg>` is `decodeURIComponent`'d; if decoding throws, or `cleanName(decoded) !== decoded`, or decoded is empty, returns `{ error: 'bad callsign' }`.
  - `export function mayAccessCallsign(req, callsign): boolean` — returns `true`. Doc comment: "The accounts project adds the session-cookie check here."
  - `export function createPlayerState(db)` — creates tables, returns `{ handle(req, res, route, http) }` where `http = { json, readBody, writesLimited, clientIp }` (`readBody(req, maxBytes)`), and `handle` returns the response promise.
- Change in `server/app.mjs`: `readBody(req)` becomes `readBody(req, maxBytes = MAX_BODY)`. Add `const playerWritesLimited = rateLimiter(rateLimitPerMin);`. In `api()`, before the final 404: `const route = parsePlayerPath(path); if (route !== null) { if ('error' in route) return json(res, 400, route); if (!mayAccessCallsign(req, route.callsign)) return json(res, 404, { error: 'not found' }); return players.handle(req, res, route, { json, readBody, writesLimited: playerWritesLimited, clientIp }); }`

Tables (created with `CREATE TABLE IF NOT EXISTS`):

```sql
CREATE TABLE IF NOT EXISTS player_settings (
  callsign TEXT PRIMARY KEY,
  settings_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS training_sessions (
  session_id TEXT PRIMARY KEY,
  callsign TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  meta_json TEXT NOT NULL,
  attempts_json TEXT NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS training_sessions_callsign ON training_sessions (callsign, started_at);
CREATE INDEX IF NOT EXISTS games_name ON games (name, scoring_version, score DESC, received_at ASC) WHERE state = 'finished';
```

In this task `handle` answers `405 { error: 'method not allowed' }` for every route; Tasks 2–4 fill it in.

- [ ] **Step 1: Write failing tests** in `tests/server-player-state.test.mjs`. Set up a server exactly as `tests/server.test.mjs` does (temp dir, `createApp({ ..., trustProxy: true, rateLimitPerMin: 1000, sentry: null, sentryIssuesUrl: null })`). Tests:
  - `parsePlayerPath('/api/players/K1ABC/settings')` → `{ callsign: 'K1ABC', resource: 'settings' }`
  - `parsePlayerPath('/api/players/K1ABC%2FP/progress')` → `{ callsign: 'K1ABC/P', resource: 'progress' }`
  - `parsePlayerPath('/api/players/k1abc/settings')` → `{ error: 'bad callsign' }`; same for `'/api/players/K1%20ABC/settings'`, `'/api/players/%E0%A4%A/settings'`, `'/api/players//settings'`
  - `parsePlayerPath('/api/players/K1ABC/other')` → `null`; `parsePlayerPath('/api/scores')` → `null`
  - `GET /api/players/k1abc/settings` → 400 body `{ error: 'bad callsign' }`
  - `GET /api/players/K1ABC/nothing` → 404 (falls through to existing not found)
- [ ] **Step 2:** `npx vitest run tests/server-player-state.test.mjs` → FAIL (module not found).
- [ ] **Step 3:** Implement as above.
- [ ] **Step 4:** Same command → PASS. Also `npx vitest run tests/server.test.mjs` → PASS.
- [ ] **Step 5: Commit** `git commit -m "Server: player-state tables and /api/players route skeleton."`

### Task 2: Settings GET/PUT

**Files:** Modify `server/playerState.mjs`; test `tests/server-player-state.test.mjs`.

**Interfaces:**
- `GET /api/players/:cs/settings` → 200 `{ config: object, themeId: string|null, updatedAt: number }`, or 404 `{ error: 'not found' }` when no row.
- `PUT /api/players/:cs/settings` body `{ config: object, themeId: string|null }` → 204 empty body. Replaces the row (`INSERT ... ON CONFLICT(callsign) DO UPDATE`), `updated_at = Date.now()`. Body over `MAX_SETTINGS_BODY` → 413. Unparseable JSON → 400 `bad request`. Body not an object, `config` not a non-array object, `themeId` neither string nor null, or any other top-level key → 400 `bad settings`. Over the rate limit (`writesLimited(clientIp(req), Date.now())`) → 429.
- Other methods → 405.

- [ ] **Step 1: Failing tests:**
  - PUT `{ config: { wpm: 22, kochLength: 5 }, themeId: 'amber' }` to `K1ABC` → 204; GET → 200, `config` deep-equals `{ wpm: 22, kochLength: 5 }`, `themeId === 'amber'`, `typeof updatedAt === 'number'`.
  - Second PUT `{ config: { wpm: 30 }, themeId: null }` → GET returns `config` `{ wpm: 30 }`, `themeId` null (newest write wins).
  - GET for `NOBODY` → 404.
  - PUT to `K1ABC%2FP` then GET `K1ABC%2FP` → 200 (Review Focus 1).
  - PUT with `config: [1]` → 400 `{ error: 'bad settings' }`; with `extra: 1` → 400; with body `not json` → 400 `{ error: 'bad request' }`.
  - PUT with `config: { pad: 'x'.repeat(17 * 1024) }` → 413.
  - PUT to `k1abc` (lowercase) → 400 and a GET of `K1ABC` still returns the earlier record (Review Focus 2).
  - A separate app with `rateLimitPerMin: 2`: three PUTs from `cf-connecting-ip: 9.9.9.9` → statuses `[204, 204, 429]`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `"Server: per-callsign settings GET and PUT."`

### Task 3: Training sessions POST/DELETE

**Files:** Modify `server/playerState.mjs`; test `tests/server-player-state.test.mjs`.

**Interfaces:**
- `POST /api/players/:cs/training-sessions` body `{ meta: SessionMeta, attempts: StoredAttempt[] }` (types from `src/training/history.ts`) → 201 `{ ok: true }`. `INSERT OR IGNORE` on `session_id = meta.id`, so a repeat returns 201 and stores nothing new. Validation (400 `bad session`): body object with exactly keys `meta`, `attempts`; `meta` object, `meta.id` string length 1–64, `meta.startedAt` finite number; `attempts` array whose every element is a non-array object. `attempts.length > MAX_ATTEMPTS_PER_SESSION` → 413. Body over `MAX_TRAINING_SESSION_BODY` → 413. Rate limited like PUT.
- `DELETE /api/players/:cs/training-sessions` → 204; deletes every row for the callsign. Rate limited.

- [ ] **Step 1: Failing tests:**
  - POST one session (id `s1`, 2 attempts) → 201. POST the same body again → 201. Direct DB read (`new DatabaseSync(path)`) or GET progress after Task 4 is not available yet, so assert with a DB read: `SELECT COUNT(*) n FROM training_sessions WHERE session_id = 's1'` → 1 (Review Focus 4).
  - POST with `meta.id: ''` → 400 `{ error: 'bad session' }`; with `attempts: [1]` → 400; with extra key → 400.
  - POST with 5001 attempts of `{}` → 413.
  - DELETE for `K1ABC` → 204; count for `K1ABC` → 0; a session posted for `W1AW` is still there.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `"Server: upload and clear per-callsign training sessions."`

### Task 4: Progress and personal bests reads

**Files:** Modify `server/playerState.mjs`; test `tests/server-player-state.test.mjs`.

**Interfaces:**
- `GET /api/players/:cs/progress` → 200 `{ attempts: StoredAttempt[] }`: every session's parsed `attempts_json` concatenated, sessions ordered `started_at ASC, session_id ASC`. Empty → `{ attempts: [] }`.
- `GET /api/players/:cs/personal-bests` → 200 `{ scores: Array<{ score, playedAt, wpm, hints, name }> }` from
  `SELECT score, played_at, wpm, hints, name FROM games WHERE name = ? AND scoring_version = ? AND state = 'finished' AND score > 0 ORDER BY score DESC, received_at ASC LIMIT 10`, bound to the callsign and `CURRENT_SCORING_VERSION` (import from `../shared/scoring/scoring.js`). `10` is `TOP_N`; import it from `./app.mjs` only if that does not create an import cycle, otherwise define `MAX_PERSONAL_BESTS = 10` in `playerState.mjs` with a comment pointing at `MAX_HIGH_SCORES`.

- [ ] **Step 1: Failing tests:**
  - POST session `b` (`startedAt: 2000`, attempts `[{ expected: 'M' }]`) then session `a` (`startedAt: 1000`, attempts `[{ expected: 'K' }]`); GET progress → `attempts.map(a => a.expected)` equals `['K', 'M']`.
  - GET progress for `NOBODY` → `{ attempts: [] }`.
  - Post two finished games for `K1ABC` and one for `W1AW` using the chunk helpers copied from `tests/server.test.mjs` (`chunksFor`, `postChunkAt`, `sampleGameRecord`); GET personal-bests for `K1ABC` → 2 entries, sorted by score descending, each with numeric `score`, `playedAt`, `wpm`, and `name === 'K1ABC'`.
- [ ] **Step 2–4:** FAIL, implement, PASS. Then `npx vitest run` (whole suite) → PASS.
- [ ] **Step 5: Commit** `"Server: progress and personal-bests reads per callsign."`

**Phase review after Task 4** (controller): diff, `npm run typecheck`, `npx vitest run`.

---

## Client

### Task 5: Player API client

**Files:** Create `src/training/playerApi.ts`; test `tests/player-api.test.ts`.

**Interfaces (all exported):**

```ts
export interface PlayerSettingsRecord { config: unknown; themeId: string | null }
export type SettingsRead = { kind: 'found'; record: PlayerSettingsRecord } | { kind: 'none' } | { kind: 'offline' };
export interface TrainingSessionUpload { meta: SessionMeta; attempts: StoredAttempt[] }
export interface SendResult { status: number; text(): Promise<string> }
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export class PlayerApi {
  constructor(fetchFn: Fetch = (u, i) => fetch(u, i));
  readSettings(callsign: string): Promise<SettingsRead>;
  readProgress(callsign: string): Promise<StoredAttempt[]>;
  readPersonalBests(callsign: string): Promise<HighScore[] | null>;
  putSettings(callsign: string, record: PlayerSettingsRecord): Promise<SendResult>;
  postTrainingSession(callsign: string, upload: TrainingSessionUpload): Promise<SendResult>;
  deleteTrainingSessions(callsign: string): Promise<void>;
}
```

Rules: URL is `./api/players/${encodeURIComponent(callsign)}/<resource>`. `readSettings`: network rejection → `offline`; 404 → `none`; 200 → `found` (throws if body lacks object `config`); 503 → `offline`; any other status → throws `Error('settings read: HTTP <status>')`. `readProgress`: throws on network failure or non-200, and if `attempts` is not an array. `readPersonalBests`: network failure or non-200 → `null`; maps `{ score, playedAt, wpm, hints, name }` to `HighScore { score, at: playedAt, wpm, hints, name }`. `putSettings` / `postTrainingSession`: send JSON with `Content-Type: application/json`, read the response text before resolving (as `postChunk` does), reject on network failure. `deleteTrainingSessions`: resolves on 204, otherwise throws.

- [ ] **Step 1: Failing tests** with a fake `Fetch` that records `url`/`init` and returns `new Response(...)`:
  - `readSettings('K1ABC/P')` requests `./api/players/K1ABC%2FP/settings` (Review Focus 1).
  - 404 → `{ kind: 'none' }`; fetch rejects → `{ kind: 'offline' }`; 200 `{ config: { wpm: 20 }, themeId: null, updatedAt: 1 }` → `{ kind: 'found', record: { config: { wpm: 20 }, themeId: null } }`; 500 → rejects.
  - `readProgress` with 200 `{ attempts: [{ expected: 'K' }] }` → length 1; with 500 → rejects.
  - `readPersonalBests` 200 `{ scores: [{ score: 900, playedAt: 5, wpm: 20, hints: 0, name: 'K1ABC' }] }` → `[{ score: 900, at: 5, wpm: 20, hints: 0, name: 'K1ABC' }]`; fetch rejects → `null`.
  - `putSettings` sends method `PUT` and body `JSON.stringify(record)`.
  - `deleteTrainingSessions` with 204 resolves; with 500 rejects.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `"Client API for per-callsign player state."`

### Task 6: Player outbox

**Files:** Create `src/training/playerOutbox.ts`; test `tests/player-outbox.test.ts`.

**Interfaces:**

```ts
export type OutboxItem =
  | { kind: 'settings'; key: string; callsign: string; record: PlayerSettingsRecord; queuedAt: number }
  | { kind: 'session'; key: string; callsign: string; upload: TrainingSessionUpload; queuedAt: number };
export const settingsKey = (callsign: string) => `settings:${callsign}`;
export const sessionKey = (sessionId: string) => `session:${sessionId}`;
export interface PlayerOutboxStore {
  put(item: OutboxItem): Promise<void>;          // replaces an item with the same key
  oldest(limit: number): Promise<OutboxItem[]>;  // ordered by queuedAt
  remove(key: string): Promise<void>;
  has(key: string): Promise<boolean>;
  removeSessionsFor(callsign: string): Promise<void>;
}
export class MemoryPlayerOutboxStore implements PlayerOutboxStore { ... }
export class IdbPlayerOutboxStore implements PlayerOutboxStore { ... } // DB 'dit-dahsteroids-player-outbox', store 'queued_writes', keyPath 'key', index 'queuedAt'
export const PLAYER_FLUSH_BATCH = 20;
export class PlayerOutbox {
  constructor(store: PlayerOutboxStore, api: Pick<PlayerApi, 'putSettings' | 'postTrainingSession'>, now?: () => number);
  queueSettings(callsign: string, record: PlayerSettingsRecord): Promise<void>;
  queueSession(callsign: string, upload: TrainingSessionUpload): Promise<void>;
  hasPendingSettings(callsign: string): Promise<boolean>;
  discardSessionsFor(callsign: string): Promise<void>; // waits for a running flush first
  flush(): Promise<void>; // a call during a running flush returns that flush
}
```

`IdbPlayerOutboxStore` follows `IdbChunkQueueStore` (rejects when IndexedDB is unavailable). `flush` sends up to `PLAYER_FLUSH_BATCH` items oldest first and applies the Global Constraints upload rule; success is any 2xx.

- [ ] **Step 1: Failing tests** (Memory store, scripted api like `tests/chunk-queue.test.ts`):
  - Two `queueSettings('K1ABC', …)` calls leave one item; flush sends only the second record.
  - `hasPendingSettings('K1ABC')` is true after queue, false after a 204 flush.
  - 429 keeps the item and stops: second item not sent.
  - 400 removes the item and continues to the next.
  - Network rejection keeps the item.
  - `discardSessionsFor('K1ABC')` removes K1ABC sessions, keeps W1AW sessions and K1ABC settings.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `"IndexedDB outbox for player settings and training uploads."`

### Task 7: Settings sync rules

**Files:** Create `src/training/playerSync.ts`; test `tests/player-sync.test.ts`.

**Interfaces:**

```ts
export type SettingsRefresh =
  | { kind: 'applied'; config: Config; themeId: string | null }
  | { kind: 'none' } | { kind: 'pending' } | { kind: 'offline' };
export class PlayerSettingsSync {
  constructor(api: Pick<PlayerApi, 'readSettings'>, outbox: Pick<PlayerOutbox, 'hasPendingSettings' | 'queueSettings' | 'flush'>);
  /** Reads the callsign's record. 'pending' when a write is queued: the read is skipped. */
  refresh(callsign: string): Promise<SettingsRefresh>;
  /** Queues the record and starts a flush. Flush errors are logged, not thrown. */
  record(callsign: string, config: Config, themeId: string): Promise<void>;
}
```

`refresh` checks `hasPendingSettings` before and after the read (a write queued during the read wins), and builds `config` with `normalizeConfig(record.config)` from `src/config.ts`.

- [ ] **Step 1: Failing tests** (fake api, real `PlayerOutbox` with `MemoryPlayerOutboxStore` and an api whose sends never resolve, so items stay queued):
  - Record `{ config: { wpm: 31 }, themeId: 'amber' }` → `applied`, `config.wpm === 31`, every other field equals `DEFAULT_CONFIG`'s (Review Focus 3).
  - `none` and `offline` pass through.
  - After `record('K1ABC', …)` with the send pending, `refresh('K1ABC')` → `pending` and the fake `readSettings` was not called (Review Focus 5).
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `"Settings sync rules: skip reads while a write is queued."`

### Task 8: History migration and clear

**Files:** Modify `src/training/history.ts`; add to `src/training/playerSync.ts`; tests `tests/history.test.ts`, `tests/player-sync.test.ts`.

**Interfaces:**
- `HistoryStore` gains `loadSessions(): Promise<TrainingSessionUpload[]>`: each stored session with its attempts (matched on `sessionId`); sessions with no attempts omitted. Implemented on `MemoryHistoryStore` and `IdbHistoryStore`.
- In `playerSync.ts`:

```ts
export interface MigrationMarker { isDone(): boolean; markDone(): void }
export function localStorageMigrationMarker(): MigrationMarker; // key 'dit-dahsteroids.history-migrated.v1'
export async function migrateLocalHistory(callsign: string, history: HistoryStore, outbox: Pick<PlayerOutbox, 'queueSession' | 'flush'>, marker: MigrationMarker): Promise<void>;
export async function clearTrainingHistory(callsign: string, api: Pick<PlayerApi, 'deleteTrainingSessions'>, outbox: Pick<PlayerOutbox, 'discardSessionsFor'>, history: HistoryStore, marker: MigrationMarker): Promise<void>;
```

`migrateLocalHistory`: returns at once if `marker.isDone()`; else queues every `loadSessions()` entry for `callsign`, then `markDone()`, then starts a flush (errors logged). `clearTrainingHistory`: `discardSessionsFor`, then `deleteTrainingSessions` (a rejection propagates and stops here), then `history.clear()`, then `markDone()`.

- [ ] **Step 1: Failing tests:**
  - `MemoryHistoryStore.loadSessions` returns two sessions with their attempts after two `saveSession` calls.
  - `migrateLocalHistory` queues 2 sessions, marks done; a second call queues nothing.
  - `clearTrainingHistory` with a rejecting `deleteTrainingSessions` rejects and leaves `history` and marker untouched; with a resolving one, `history.loadAttempts()` is `[]` and marker done.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `"Upload local training history once and clear it on the server."`

**Phase review after Task 8** (controller).

### Task 9: Wire settings, history and personal bests into the game

**Files:** Modify `src/main.ts`, `src/ui/panels.ts`, `src/ui/storage.ts`, `src/ui/style.css`.

No new unit tests (main and panels have none; Vitest runs in node). Verification is typecheck, the full suite, and the browser check in Step 7.

**Interfaces:**
- `splashPanel` gains a 5th parameter `syncNote: string`; renders `<p class="sync-note" ${syncNote ? '' : 'hidden'}>${esc(syncNote)}</p>` below the tag line.
- `OnboardingHooks` gains `onCallsignEntered: (callsign: string) => Promise<boolean>`. Next on the `callsign` step disables the button, awaits the hook; on `true` replaces the panel body with `<h2>Welcome back, ${esc(callsign)}</h2>` and calls `h.onDone()` after 1500 ms; on `false` advances as today.
- `src/ui/storage.ts`: no new keys; `loadHighScores`/`saveHighScores` now hold the personal-best cache for the stored callsign.

**main.ts changes:**
- Create `playerApi`, `playerOutbox` (`IdbPlayerOutboxStore`), `settingsSync`, `migrationMarker`; keep `history = new IdbHistoryStore()` only for migration and clear.
- `let syncNote = ''`. `applyRefresh(r: SettingsRefresh)`: `offline` sets `syncNote = 'Offline: settings and progress not synced'`; any other kind clears it; `applied` sets `config`, `saveConfig`, theme (`themeById`, `saveThemeId`, `applyTheme`), and calls `applyConfig()` only when no real game is running (`!(engine && !engine.gameOver && state !== 'demo')`). Then update `.sync-note` in the overlay if present.
- At load, with a callsign: `settingsSync.refresh(cs).then(applyRefresh)`, `migrateLocalHistory(cs, …)`, `refreshPersonalBests(cs)`. `refreshPersonalBests` calls `readPersonalBests` and on non-null `saveHighScores(scores)`.
- `newGame()`: after the callsign check, `void settingsSync.refresh(loadCallsign()).then(applyRefresh)` before `startRound(false)` (non-blocking).
- `recordSettings()` = `settingsSync.record(loadCallsign(), config, theme.id)`; called in `storeSettings` when the callsign did not change, in the `levelUp` hook after `saveConfig`, in `onAdoptBoard`, and in onboarding `onDone` unless the player was welcomed back.
- Callsign changed in Settings (decided 2026-12-19): compute `edits` = the fields of `next` that differ from `config` as it was when the panel opened, and whether the theme changed. Save the callsign, `saveHighScores([])`, then `await settingsSync.refresh(newCallsign)`. On `applied`: start from the record's config and theme, apply `edits` with `applyConfigPatch`, and the panel's theme if it changed. On `none`/`offline`/`pending`: start from the current local config and apply `edits`. Store the result locally and apply it. Call `recordSettings()` only when `edits` is non-empty or the theme changed. Then `refreshPersonalBests`, `migrateLocalHistory`. Put the field diff in a pure exported function `changedFields(before: Config, after: Config): Partial<Config>` in `src/config.ts` with a test in `tests/config.test.ts` (one changed field → one key; arrays compared by value, so an unchanged `pool` is not reported).
- `saveSession()` queues `{ meta: session, attempts: toStored(session, log.attempts) }` via `playerOutbox.queueSession(loadCallsign(), …)` then `flush`, instead of `history.saveSession`.
- `openProgress()`: no callsign → `progressPanel([])`; else `playerApi.readProgress(cs)`, error → `progressLoadErrorPanel()`.
- Clear history hook: `() => clearTrainingHistory(loadCallsign(), playerApi, playerOutbox, history, migrationMarker)`.
- Flush the outbox at load and on the existing `FLUSH_INTERVAL_MS` interval.

- [ ] **Step 1:** Make the panel changes; `npm run typecheck` → errors only in `main.ts` call sites.
- [ ] **Step 2:** Make the main.ts changes; `npm run typecheck` → clean.
- [ ] **Step 3:** `npx vitest run` → PASS.
- [ ] **Step 4:** `npm run build` → succeeds.
- [ ] **Step 5:** Browser check against `node server/index.mjs` after build (controller runs this, Playwright): new callsign → setup → play → Progress shows the game; reload in a fresh profile with the same callsign → "Welcome back" and the same WPM; stop the server, reload → offline line shown.
- [ ] **Step 6: Commit** `"Settings, training history and personal bests load from the server by callsign."`

### Task 9b: Upload long sessions in parts (decided 2026-12-19)

A session of any length must be stored. The client splits each session upload into parts that always fit the server's limits.

**Files:** `server/playerState.mjs`, `src/training/playerApi.ts`, `src/training/playerOutbox.ts`; tests `tests/server-player-state.test.mjs`, `tests/player-outbox.test.ts`.

**Interfaces:**
- Server: `training_sessions` primary key becomes `(session_id, part)` with a new column `part INTEGER NOT NULL`. The table is unreleased, so change the `CREATE TABLE` in place; no migration. POST body gains `part`, a non-negative integer below `MAX_PARTS_PER_SESSION = 10000`; missing or bad → 400 `bad session`. `INSERT OR IGNORE` on `(session_id, part)`. Progress orders by `started_at ASC, session_id ASC, part ASC`. `MAX_ATTEMPTS_PER_SESSION` is renamed `MAX_ATTEMPTS_PER_PART` (value 5000).
- `playerApi.ts`: `TrainingSessionUpload` is unchanged (whole session). New `TrainingSessionPart { meta: SessionMeta; part: number; attempts: StoredAttempt[] }`; `postTrainingSession(callsign, part: TrainingSessionPart)`. New constants `MAX_PART_BYTES = 256 * 1024` and `MAX_PART_ATTEMPTS = 1000`. New pure `splitSession(upload: TrainingSessionUpload): TrainingSessionPart[]`: parts numbered from 0, each part's `JSON.stringify` length at most `MAX_PART_BYTES` and at most `MAX_PART_ATTEMPTS` attempts, attempts in order. A single attempt that cannot fit a part on its own throws.
- `playerOutbox.ts`: `queueSession(callsign, upload)` keeps its signature and queues one item per part, key `session:<id>:<part>`; `removeSessionsFor` is unchanged.

- [ ] **Step 1: Failing tests:** `splitSession` of 2500 small attempts → 3 parts of 1000/1000/500, parts 0..2; of 3 attempts with 100 KiB `typed` strings → each part ≤ `MAX_PART_BYTES`; of one attempt larger than `MAX_PART_BYTES` → throws. Outbox: queuing a 2500-attempt session leaves 3 items. Server: posting parts 0 and 1 of one session, then part 0 again, stores 2 rows; progress returns part 0's attempts before part 1's; `part: -1` → 400.
- [ ] **Step 2–4:** FAIL, implement, PASS; `npm run typecheck`.
- [ ] **Step 5: Commit** `"Upload training sessions in parts that fit the server's limits."`

### Task 10: Release 1.6.0

**Files:** `package.json` (version `1.6.0`), `CHANGELOG.md` (new `## 1.6.0` section, factual, no adjectives).

CHANGELOG lines to cover: settings and Koch progress follow the callsign to any computer; setup welcomes a returning callsign; Progress reads from the server; local history uploads once; personal bests come from the server's finished games and browser-only bests are dropped; offline line; new `/api/players/:callsign/*` endpoints with methods and status codes; any callsign's state can be read and changed by anyone until accounts ship.

- [ ] **Step 1:** Edit both files. **Step 2:** `npx vitest run && npm run build` → PASS.
- [ ] **Step 3: Commit** `"Version 1.6.0: player state stored on the server by callsign."`
