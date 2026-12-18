# Live Players Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Game chunks report running/paused; /admin shows "Playing now" and "Paused" counts and a last-hour timeline of chunks per game.

**Architecture:** Every chunk carries `paused: boolean`. The server stores the latest value in a new `games.paused` column, derives the two counts from it, and builds a 60-minute timeline from `game_chunks.received_at` and each chunk body's `paused`. The admin page renders the counts as tiles and the timeline as one inline SVG strip per game.

**Tech Stack:** TypeScript client (Vite), Node server (`node:http`, `node:sqlite`), vitest in a node environment (no DOM).

**Spec:** `docs/superpowers/specs/2026-12-18-live-players-design.md`

## Global Constraints

- Use node from Homebrew for vitest, tsc and vite: prefix commands with `PATH=/opt/homebrew/bin:$PATH` (the default mise node v18 fails with a `styleText` import error).
- Transitional rule, this release only: a chunk without `paused` counts as paused, in `games.paused` and in the timeline. Mark each place it is applied with a comment `// Transitional: remove when chunks without paused are rejected (next release).`
- `ACTIVE_WITHIN_MS` (75 s) and `ABANDONED_AFTER_MS` (600 s) are unchanged.
- The timeline window is the last 60 minutes (`LIVE_TIMELINE_MS = 3_600_000`), independent of the range picker.
- Commits: one per task, author jlecount@gmail.com, no Co-Authored-By line, short message stating what changed.
- Tests run in node; put any logic that would need a DOM into pure functions in `src/admin/charts.ts` or the server.

## Review Focus

- A chunk from a tab opened before the deploy (no `paused` key) is accepted, and the game counts as paused and draws paused marks. Tests: Task 2 step 1, Task 3 step 1.
- `paused` with a non-boolean value (`"true"`, `1`, `null`) is rejected with 400 `bad paused`. Test: Task 1 step 1.
- A paused game whose last chunk is older than 75 s appears in neither count but still appears in the timeline. Tests: Task 2 step 1, Task 3 step 1.
- A game with chunks both before and inside the hour shows only the in-window chunks; a game with all chunks older than an hour has no row. Test: Task 3 step 1.
- A paused player does not block `only_if_idle`; a running player still does (424 `{ active: n }`). Test: Task 2 step 1.

---

### Task 1: Chunks carry `paused`

**Files:**
- Modify: `shared/chunks/gameChunks.d.ts` (`GameChunk`)
- Modify: `src/training/gameChunker.ts` (`start`, `tick`, `final`, `emit`)
- Modify: `tests/fixtures/serverHarness.mjs` (`chunksFor`)
- Modify: `src/main.ts` (callers of `tick` and `final`; pause/resume)
- Modify: `server/app.mjs` (`GAME_POST_FIELDS`, `chunkProblem`)
- Test: `tests/game-chunks.test.ts`, `tests/admin.test.mjs`

**Interfaces:**
- Produces: `GameChunk.paused: boolean` (required). `GameChunker.start(record)` emits `paused: false`; `tick(record: GameRecord, paused: boolean): GameChunk`; `final(record: GameRecord, reason: 'over' | 'quit', paused: boolean): GameChunk`.
- Produces: `chunksFor` emits chunks with `paused: false` and accepts an option `paused?: boolean` (default `false`) applied to the tick chunk.

- [ ] **Step 1: Write the failing tests** in the `GameChunker` describe:

```ts
it('chunk 0 is not paused', () => {
  expect(new GameChunker(game).start(sample).paused).toBe(false);
});

it('tick and final carry the paused state they are given', () => {
  const chunker = new GameChunker(game);
  chunker.start(sample);
  expect(chunker.tick(sample, true).paused).toBe(true);
  expect(chunker.tick(sample, false).paused).toBe(false);
  expect(chunker.final(sample, 'quit', true).paused).toBe(true);
});
```

Update existing calls in this file to `tick(x, false)` and `final(x, reason, false)`.

Also in `tests/admin.test.mjs` (or `tests/server.test.mjs` beside the other chunk validation tests): `rejects a non-boolean paused`: for each of `"true"`, `1`, `null`, post chunk 0 with that `paused` → 400, body `{ error: 'bad paused' }`.

- [ ] **Step 2: Run and confirm failure**

Run: `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/game-chunks.test.ts`
Expected: FAIL (`paused` undefined).

- [ ] **Step 3: Implement.** Add `paused: boolean` to `GameChunk` with a doc comment ("The game's pause state when the chunk was made."). Thread `paused` through `emit`. Update `chunksFor` in the harness. In `src/main.ts`: the interval tick, the pagehide tick, and the three `final` calls pass `state === 'paused'`; `pause()` and `resume()` each queue `chunker.tick(engine.gameRecord(), state === 'paused')` after changing `state`, when `chunker` and `engine` are set. In `server/app.mjs`, add `'paused'` to `GAME_POST_FIELDS` and, in `chunkProblem`, `if (body.paused !== undefined && typeof body.paused !== 'boolean') return 'bad paused';` so server tests that post chunks keep passing; storing it is Task 2.

- [ ] **Step 4: Run the full suite and typecheck**

Run: `PATH=/opt/homebrew/bin:$PATH npx vitest run && PATH=/opt/homebrew/bin:$PATH npx tsc --noEmit`
Expected: all pass.

- [ ] **Step 5: Commit** — `Game chunks report whether the game is paused, and a chunk is sent on pause and resume`

### Task 2: Server stores `paused` and splits the live counts

**Files:**
- Modify: `server/app.mjs` (`GAMES_COLUMNS_SQL`, a column migration, `ingestChunk`, `maintenancePage`)
- Modify: `server/maintenance.mjs` (count functions)
- Modify: `server/adminStats.mjs` (`playingNow`, `pausedNow`)
- Modify: `src/admin/statsTypes.ts` (`AdminStats.pausedNow`)
- Test: `tests/admin.test.mjs`

**Interfaces:**
- Consumes: `GameChunk.paused`, `chunksFor(..., { paused })` from Task 1.
- Produces: `games.paused INTEGER` (1 paused, 0 running, NULL on rows from before this column). `countActiveGames(db, now): { running: number, paused: number }` in `server/maintenance.mjs`, where `paused` counts `paused IS NOT 0` (NULL counts as paused, transitional). `maintenance.activeGameCount(now)` returns `running` only. `AdminStats.playingNow` = running, `AdminStats.pausedNow: number` = paused.

- [ ] **Step 1: Write the failing tests** in `tests/admin.test.mjs`. Use `seedGame` extended with a `paused` column (`paused: row.paused ?? null`) and `postChunkAt` for the ingest cases:

- `stores paused from each chunk`: post chunk 0 then a tick made with `paused: true`; `SELECT paused FROM games` → `[{ paused: 1 }]`.
- `treats a chunk without paused as paused`: post chunk 0 with the `paused` key deleted from the request body; response 201; `paused` → 1.
- `adds the paused column to an existing games table`: same shape as the country migration test.
- Replace `playingNow and the maintenance check count the same active games` with `playingNow counts running games, pausedNow counts paused ones, and only running games block maintenance`: seed running now, running 60 s ago, paused now, paused (NULL) now, running 80 s ago, paused 80 s ago → `playingNow` 2, `pausedNow` 2, `only_if_idle` → 424 `{ active: 2 }`.
- `a paused player does not block maintenance`: seed one paused game now → `only_if_idle` → 200.

Update `counts started, finished, quit and abandoned per bucket` to seed `paused: 0` on its live game.

- [ ] **Step 2: Run and confirm failure**

Run: `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/admin.test.mjs`

- [ ] **Step 3: Implement.** (Task 1 already accepts and validates the field.) Add `paused INTEGER` to `GAMES_COLUMNS_SQL` and an `addPausedColumnIfMissing(db)` beside `addCountryColumnIfMissing`. In `ingestChunk`, set `paused` on the games row from every newly inserted chunk: `body.paused === false ? 0 : 1` (transitional comment). Change `countActiveGames` to the shape in Interfaces, update `maintenance.activeGameCount` and `adminStats` accordingly. Update module header comments that describe "playing now".

- [ ] **Step 4: Run the full suite** — expected all pass.

- [ ] **Step 5: Commit** — `Server records whether each game is paused; playing-now counts running games and paused games no longer block a deploy`

### Task 3: Server builds the last-hour timeline

**Files:**
- Modify: `server/adminStats.mjs`
- Modify: `src/admin/statsTypes.ts`
- Test: `tests/admin.test.mjs`

**Interfaces:**
- Produces in `src/admin/statsTypes.ts`:

```ts
export interface LiveTimelineChunk { receivedAt: number; paused: boolean }
export interface LiveTimelineGame { gameId: string; name: string; state: 'playing' | 'finished' | 'quit'; chunks: LiveTimelineChunk[] }
export interface LiveTimeline { start: number; end: number; games: LiveTimelineGame[] }
// AdminStats gains: liveTimeline: LiveTimeline
```

- Produces in `server/adminStats.mjs`: `export const LIVE_TIMELINE_MS = 3_600_000;` and `liveTimeline(db, now)` returning `LiveTimeline` with `start = now - LIVE_TIMELINE_MS`, `end = now`. Games ordered by their latest in-window chunk, newest first; chunks ascending by `receivedAt`. A chunk's `paused` is `json_extract(body, '$.paused')`, with NULL as paused (transitional comment).

- [ ] **Step 1: Write the failing tests.** Seed with `execSql` into `games` and `game_chunks` (body is the JSON text; include or omit `paused`):

- `liveTimeline lists games with a chunk in the last hour, newest first`: game A chunks at now−50 min and now−49 min, game B chunk at now−1 min → `games.map(g => g.gameId)` = `[B, A]`; `end − start` = 3 600 000.
- `liveTimeline keeps only in-window chunks and drops games with none`: game C chunks at now−70 min and now−10 min → one chunk; game D chunk at now−90 min only → absent.
- `liveTimeline marks each chunk paused or running, missing paused as paused`: bodies with `paused: false`, `paused: true`, no key → `[false, true, true]`.
- `liveTimeline reports name and state`: a finished game named `K1ABC` → `{ name: 'K1ABC', state: 'finished' }`.

- [ ] **Step 2: Run and confirm failure.**

- [ ] **Step 3: Implement** `liveTimeline` as one query joining `game_chunks` to `games` on `game_id` where `received_at >= start`, grouped in JS. Add it to the `adminStats` return value.

- [ ] **Step 4: Run the full suite** — expected all pass.

- [ ] **Step 5: Commit** — `Admin stats include a last-hour timeline of chunks received per game`

### Task 4: Admin page shows the paused tile and the timeline

**Files:**
- Modify: `src/admin/charts.ts`
- Modify: `src/admin/main.ts`
- Modify: `admin.html` (tile beside `#playing-now`; a "Last hour" section)
- Test: `tests/admin-charts.test.ts`

**Interfaces:**
- Consumes: `LiveTimeline`, `LiveTimelineChunk`, `AdminStats.pausedNow` from Tasks 2–3.
- Produces: `timelineStripSvg(chunks: LiveTimelineChunk[], start: number, end: number, name: string): string` in `src/admin/charts.ts` — one SVG (`viewBox` `0 0 600 H`, `preserveAspectRatio="none"`, `role="img"`, `aria-label` = `name`), one `<rect>` per chunk at `x = (receivedAt − start) / (end − start) × 600`, `fill="var(--running)"` or `fill="var(--paused)"`, each with `<title>running HH:MM:SS</title>` / `<title>paused HH:MM:SS</title>` in UTC.

- [ ] **Step 1: Write the failing tests** in `tests/admin-charts.test.ts`:

- `timelineStripSvg draws one mark per chunk`: 3 chunks → 3 `<rect `.
- `timelineStripSvg places marks by time`: a chunk at `start` has `x="0"`; a chunk at the midpoint has `x="300"` (allow the mark width to be subtracted at the right edge so a chunk at `end` stays inside).
- `timelineStripSvg colors and titles marks by state`: one running, one paused → contains `var(--running)`, `var(--paused)`, `<title>running 12:00:00</title>`, `<title>paused 12:00:30</title>`.
- `timelineStripSvg escapes the name`: name `<b>` → aria-label is escaped.
- `timelineStripSvg with no chunks draws an empty strip`: 0 `<rect `.

- [ ] **Step 2: Run and confirm failure.**

- [ ] **Step 3: Implement** `timelineStripSvg` using the module's existing escaping helper. In `main.ts`, render `#paused-now` from `stats.pausedNow` and `#live-timeline` as one row per game (`<div class="timeline-row">` with a label `name · state` and the strip), plus an empty-state line "No chunks in the last hour" when `games` is empty; axis labels `−60m`, `−30m`, `now` rendered in HTML under the rows; a legend for running and paused. Define `--running` and `--paused` colors in `admin.html` alongside the existing color variables.

- [ ] **Step 4: Verify** — full suite and typecheck pass; then `PATH=/opt/homebrew/bin:$PATH npx vite build`, start `SENTRY_DSN=off node server/index.mjs`, play a game for 1–2 minutes in one tab with one pause, open `/admin`, and check with Playwright: tiles show the expected counts, the timeline row shows running marks, then paused marks after the pause. Screenshot to the scratchpad.

- [ ] **Step 5: Commit** — `Admin page shows paused games and a last-hour timeline`

### Task 5: Release notes

**Files:**
- Modify: `CHANGELOG.md` (and `RELEASE_NOTES.md`/`VERSION.md` if the repo has them)

- [ ] **Step 1:** Add under 1.4.0 (unpushed; same precedent as the settings offer, user confirms): the paused/running counts, the timeline, the fix for paused tabs counting as playing, and a follow-up line: "Next release: reject chunks without `paused` and remove the transitional paused default."
- [ ] **Step 2: Commit** — `Changelog for paused counts and the live timeline`
