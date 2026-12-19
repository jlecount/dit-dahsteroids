# Server-side player state: settings, Koch progress, training history, personal bests

Status: design approved in conversation 2026-12-19, pending doc review. First of two projects; the second is
[player accounts](2026-12-19-player-accounts-design.md), which depends on this one.

## Intent

A player who moves to another computer should find their settings, Koch course position, training history and
personal bests there. Today all of these live in the browser (localStorage and IndexedDB), so each computer starts
from nothing.

This project moves that state to the server, keyed by callsign. The server becomes the primary store; the browser
keeps a cache only where offline play needs one.

Whether a callsign is protected from other people using it is a separate concern, handled by the accounts project.
This project treats every callsign the same way, registered or not.

## Goals

- Settings (the `Config` in `src/config.ts`, the theme) and Koch progress (`config.kochLength`, `config.pool`) are
  stored per callsign on the server and loaded on any computer that uses that callsign.
- Training history (sessions and attempts, read by the Progress page) is stored per callsign on the server.
- The Progress page reads from the server.
- The local personal-best table is derived from the server's `games` table.
- Existing browser data is uploaded on first sync, so no player loses history when this ships.

## Non-goals

- Protecting a callsign from other people. Anyone who types an unregistered callsign reads and writes its state.
  Two people playing as DAVE share settings, Koch level and history. This is accepted; registration (project 2) is the
  remedy.
- Defined behavior for one callsign playing on two computers at the same moment. Newest write wins; a concurrent
  `kochLength` change on the other computer can be lost. The user ruled this out of scope.
- Offline Progress page. With the server unreachable, the Progress page shows its existing error panel.
- Bounding the growth of training history (see Open questions).
- The sign-in check itself. Reads of a registered callsign's settings, progress and history are protected by the
  session cookie (404 to anyone else), and so are its writes; both are specified in the
  [accounts design](2026-12-19-player-accounts-design.md). This project ships first, when no callsign is registered
  yet, so every callsign is treated as unregistered: open to read and write. Route every endpoint here through one
  "may this request access this callsign" function that allows everything for now, so the accounts project adds the
  cookie check in that one place.

## Anti-goals

- A silent fallback. When the server cannot be reached at load, the player sees that state is not synced.
- Two copies of training history that can disagree. The server holds the only copy that is read.
- Mixing training attempts into the game chunk records the server rescores and the leaderboard reads.

## Constraints

- Server: plain Node `http` and `node:sqlite` in `server/app.mjs`, no runtime dependencies. Keep it that way.
- The client is served by the same server, so same-origin requests carry no CORS work.
- Callsigns are normalised by `cleanName` (uppercase, `A-Z0-9/-`, 12 characters), shared by client and server.
- The existing chunk queue (`src/training/chunkQueue.ts`) shows the pattern for uploads that survive a closed tab:
  IndexedDB-backed outbox, retries, 4xx other than 429 dropped for good.
- Existing POST rate limiting (`rateLimiter` in `server/app.mjs`) applies to the new POST endpoints.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **A. Server is the only reader of history.** Client uploads each session at game end; Progress fetches from the server. Settings: one record per callsign, newest write wins, cached in localStorage. | Progress needs the server. No download, merge or duplicate handling. | **Chosen.** |
| B. Two-way sync with IndexedDB as a full local copy. | Offline Progress; costs a sync step and two copies that can disagree. | Rejected: Progress is viewed between sessions, offline use does not justify the sync. |
| C. Attach attempts to the existing game chunks. | No new upload path; mixes training data into the scoring record. | Rejected: separate responsibilities. |

## Design

### Settings and Koch progress

- One server record per callsign: `player_settings(callsign PRIMARY KEY, settings_json, updated_at)`.
  `settings_json` holds the serialised `Config` and the theme id.
- `GET /api/players/:callsign/settings` returns the record or 404 when none exists.
- `PUT /api/players/:callsign/settings` replaces it. Newest write wins; no revision check.
- Client reads it:
  - on page load, when a callsign is stored in the browser;
  - before each game starts, so a change made on another computer applies to the next game.
- Client writes it whenever settings change: Settings applied, theme changed, Koch level-up (`levelUpConfig`),
  board settings adopted on the title screen, and setup completed.
- localStorage keeps the last known copy as a cache. Server data replaces it on every successful read.
- Server validation is structural only (decided in review): the body is a JSON object under a size cap. The server
  cannot import `src/config.ts`, and `parseConfig` normalises rather than rejects. The client runs `parseConfig` on
  every record it reads, as it does today for localStorage, so an old or partial record still loads.
- **Writes happen only on an explicit change** (the triggers above). The client never writes on load, on first
  sync, or on a callsign change alone. A computer with default settings therefore never overwrites a real record.
- When no server record exists for a callsign, the client uses its local cache. The first explicit change creates
  the record.
- When a player changes callsign in Settings, or enters one in setup, the client reads that callsign's record. If one
  exists, it replaces the local settings. In Settings, fields the player changed in the same Apply are then applied
  on top of the loaded record, and the result is written when any field changed (decided 2026-12-19). In setup, a found record ends setup with "Welcome back, KA7JAS" and skips
  the remaining steps.
- Settings writes go through the same outbox as training uploads, so a level-up made offline is not lost. While a
  settings write is pending, the client ignores server reads of settings, so a read cannot revert an unsent change.
- No callsign stored (first visit, before setup's callsign step): settings stay local. Setup requires a callsign
  before any game, so no game runs without one.
- The pre-game read does not block the game: the game starts from the cache, and a result that arrives later applies
  to the next game. A failed pre-game read shows the same offline line as a failed load.
- The callsign itself stays in localStorage as today; it is the key, not part of the record.

### Training history

- Server tables: `training_sessions(session_id PRIMARY KEY, callsign, started_at, meta_json)` and attempts stored per
  session (row per attempt or one JSON column per session: builder's call, see below).
- At game end, the client queues the session (meta plus attempts) in an IndexedDB outbox and posts it to
  `POST /api/players/:callsign/training-sessions`. The upload is idempotent on `session_id`, so retries do not
  duplicate.
- `GET /api/players/:callsign/progress` returns what `progressPanel` needs. The Progress page calls it instead of
  `history.loadAttempts()`.
- "Clear training history" (Settings) calls `DELETE /api/players/:callsign/training-sessions`.
- `IdbHistoryStore` stops being read. On first sync per browser, the client uploads every session it holds, then
  marks the migration done. It does not delete the IndexedDB data in this project.
- "Clear training history" also clears the local IndexedDB history and sets the migration marker, so old local data
  is never uploaded after a clear.
- Upload body size and attempts per session are capped on the server; over the cap is a 413.

### Personal bests

- The local high-score table (`src/training/highscores.ts`, localStorage) is replaced by a query on `games` by
  callsign: `GET /api/players/:callsign/personal-bests`.
- Contract (decided in review): finished games (`state = 'finished'`) under the current scoring version, top
  `MAX_HIGH_SCORES` (10) by `score DESC, received_at ASC`, returning `score`, `played_at`, `wpm`, `hints`, `name`
  (all existing `games` columns). Same filters as the leaderboard query.
- The game-over panel shows the rank immediately at game end, before the server has the final chunk. The client keeps
  a cached copy of the personal bests (fetched at load, updated locally with each finished game) to compute that rank,
  using `addHighScore`. The rank is provisional: the server rescores the game, so the next fetch can place it
  differently. Accepted.
- Personal bests that exist only in the browser's localStorage table, and not on the server, are dropped. The server
  has no record to rescore them from.

### Offline at load

- If the settings read fails at load, the client plays from the localStorage cache and shows one visible line on the
  title screen: "Offline: settings and progress not synced". The next successful read clears it.
- Uploads queued while offline go out when the server is reachable, through the outbox.

### Release

- Version bump and CHANGELOG entry, as the project does for every release.

## Left to the builder

- Attempt storage shape (one row per attempt or a JSON column per session). The Progress query decides which is
  cheaper.
- Whether the progress endpoint returns raw attempts for the existing `progressPanel` to aggregate, or aggregates on
  the server.
- Outbox implementation: reuse `chunkQueue`'s store with a second object store, or a sibling module with the same
  shape.
- Exact endpoint paths, if a different scheme fits the existing `/api/*` routes better.

## Open questions (deferred, not blocking)

- Training history grows without bound: one row per attempt per callsign, forever. Decide on retention or
  summarisation later.
- Local IndexedDB history is left in place after migration. Decide later whether to delete it.
