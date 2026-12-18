# Live Sessions Roster Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the /admin "Last hour" chunk-strip panel with a live sessions roster: live games first with status and time on air, ended games below, and a 60-minute session bar per row.

**Architecture:** `server/adminStats.mjs` `liveTimeline` derives each game's status, `pausedSince`, `abandonedAt` and session segments from the existing `games` and `game_chunks` tables. The browser orders rows and formats text in a new pure module `src/admin/liveSessions.ts`, draws bars with `sessionBarSvg` in `src/admin/charts.ts`, and renders the table in `src/admin/main.ts` / `admin.html`.

**Tech Stack:** Node (node:sqlite) server in `.mjs`, TypeScript browser code, vitest, inline SVG.

**Spec:** `docs/superpowers/specs/2026-12-18-live-sessions-roster-design.md`

## Global Constraints

- Window is always the last 60 minutes (`LIVE_TIMELINE_MS`). No fit toggle.
- Thresholds are the existing constants only: `ACTIVE_WITHIN_MS` (75 000, `server/maintenance.mjs`) and `abandonedAfterMs` (600 000, passed into `adminStats`). No new numeric thresholds.
- A chunk body without `paused`, and a `games.paused` of NULL, count as paused (marked `// Transitional:` as in existing code).
- Clock text stays UTC, produced by one helper `clockText` so a later change to local time edits one place.
- Browser "now" for every duration is `liveTimeline.end`, never `Date.now()`.
- Unnamed games show as "(unnamed)" (`timelineGameName`, existing).
- Commit author is jlecount@gmail.com; no Co-Authored-By lines. Never use system python3.
- Run node tools with `PATH=/opt/homebrew/bin:$PATH` (e.g. `PATH=/opt/homebrew/bin:$PATH npx vitest run ...`).
- No qualitative adjectives in comments or docs.

## Review Focus

1. A game that began before −60m: "for" shows the full time on air from `playedAt` ("1h 25m"), and its first segment starts at its first in-window chunk. → Task 1 (playedAt), Task 3 (text).
2. A game that is paused since before −60m: `pausedSince` comes from all chunks, so the badge reads e.g. "paused 75m", not "paused 60m". → Task 1.
3. Browser clock differs from server clock: durations use `liveTimeline.end`. → Task 3 tests pass `now` explicitly; Task 5 passes `timeline.end`.
4. A one-chunk ended game (from === to) still shows a visible mark. → Task 4.
5. All games in the hour have ended: heading reads "Live sessions · 0 on air" and the Ended group renders; the empty-state line appears only when there are no games at all. → Task 3 (`liveHeadingText`), Task 5.

---

### Task 1: Server — status, playedAt, lastChunkAt, pausedSince, abandonedAt

**Files:**
- Modify: `server/adminStats.mjs` (`liveTimeline`, ~l.114–143, and its call at ~l.208)
- Test: `tests/admin.test.mjs` (`describe('live timeline')`, ~l.486–547)

**Interfaces:**
- Produces: each `liveTimeline.games[i]` has `gameId, name, status, playedAt, lastChunkAt, pausedSince, abandonedAt` (and still `chunks` until Task 2). `state` is removed. Games order unchanged (latest in-window chunk first).
- `liveTimeline(db, now, abandonedAfterMs)` — called from `adminStats` with its `abandonedAfterMs`; imports `ACTIVE_WITHIN_MS` from `./maintenance.mjs`.

- [ ] **Step 1: Write the failing tests** in `describe('live timeline')`. Use `seedGame(dbPath, { gameId, state, playedAt, lastChunkAt, paused })` and `seedChunk`. Leave ≥5 s margin around each boundary because the server's `now` is later than the test's `Date.now()`.

```js
it('liveTimeline derives status from state, last chunk age and paused', async () => {
  // seed, each with an in-window chunk at its lastChunkAt:
  //   P: playing, lastChunkAt now-10s, paused 0      → 'playing'
  //   Q: playing, lastChunkAt now-10s, paused 1      → 'paused'
  //   N: playing, lastChunkAt now-10s, paused NULL   → 'paused'
  //   S: playing, lastChunkAt now-90s                → 'silent'
  //   A: playing, lastChunkAt now-11min              → 'abandoned'
  //   F: finished, lastChunkAt now-20min             → 'finished'
  //   U: quit,     lastChunkAt now-30min             → 'quit'
  expect(Object.fromEntries(liveTimeline.games.map((g) => [g.gameId, g.status]))).toEqual({ [P]: 'playing', [Q]: 'paused', [N]: 'paused', [S]: 'silent', [A]: 'abandoned', [F]: 'finished', [U]: 'quit' });
  expect(stats.playingNow).toBe(liveTimeline.games.filter((g) => g.status === 'playing').length);
  expect(stats.pausedNow).toBe(liveTimeline.games.filter((g) => g.status === 'paused').length);
});

it('liveTimeline reports playedAt and lastChunkAt from the games row', async () => {
  // game began 85 min ago, chunk 1 min ago
  expect(game).toMatchObject({ playedAt: now - 85 * MINUTE, lastChunkAt: now - MINUTE });
});

it('liveTimeline sets abandonedAt only for abandoned games', async () => {
  // A: playing, lastChunkAt now-11min → abandonedAt === lastChunkAt + 600_000; every other status → null
});

it('liveTimeline pausedSince is the start of the trailing paused run, looked up beyond the window', async () => {
  // playing, paused 1, chunks: now-80min {paused:false}, now-75min {paused:true}, now-70min {paused:true},
  //   now-30s {paused:true}; lastChunkAt now-30s
  expect(game.pausedSince).toBe(now - 75 * MINUTE);
  // a 'playing' game in the same test has pausedSince null
});

it('liveTimeline pausedSince counts chunks without paused as paused', async () => {
  // chunks: now-5min {paused:false}, now-4min {}, now-30s {paused:true} → pausedSince now-4min
});
```

Rewrite the existing "reports name and state" test to assert `{ name: 'K1ABC', status: 'finished' }` and `not.toHaveProperty('state')`.

- [ ] **Step 2: Run** `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/admin.test.mjs -t 'live timeline'` — Expected: the new tests FAIL (no `status`).

- [ ] **Step 3: Implement.** Select `g.played_at, g.last_chunk_at, g.paused` alongside the existing columns. Status rules (any other `state` throws `Error('unknown game state: ...')`):

| state | condition | status |
|---|---|---|
| finished | — | finished |
| quit | — | quit |
| playing | `now - last_chunk_at > abandonedAfterMs` | abandoned |
| playing | `now - last_chunk_at > ACTIVE_WITHIN_MS` | silent |
| playing | `paused === 0` | playing |
| playing | otherwise (1 or NULL, transitional) | paused |

`pausedSince`, only for `paused` (one query per paused game):

```sql
SELECT MIN(received_at) AS since FROM game_chunks
WHERE game_id = ? AND received_at > COALESCE(
  (SELECT MAX(received_at) FROM game_chunks WHERE game_id = ? AND json_extract(body, '$.paused') = 0), -1)
```

`abandonedAt = last_chunk_at + abandonedAfterMs` for `abandoned`, else `null`. Update the JSDoc `@returns` and the module header comment if needed.

- [ ] **Step 4: Run** the same command — Expected: PASS. Then `PATH=/opt/homebrew/bin:$PATH npx vitest run` — Expected: all pass.

- [ ] **Step 5: Commit** `git add server/adminStats.mjs tests/admin.test.mjs && git commit -m "Admin live timeline reports each game's status, start, last chunk and pause start."`

---

### Task 2: Server — session segments

**Files:**
- Modify: `server/adminStats.mjs` (`liveTimeline`)
- Test: `tests/admin.test.mjs` (`describe('live timeline')`)

**Interfaces:**
- Consumes: Task 1 fields.
- Produces: each game has `segments: { from: number, to: number, paused: boolean }[]`; the `chunks` array is removed. Add a private `sessionSegments(chunks, { now, extendToNow })` in `adminStats.mjs` (with JSDoc); not exported.

- [ ] **Step 1: Write the failing tests** (rewrite the two existing tests that assert `chunks`):

```js
it('liveTimeline splits segments on a paused flip, touching at the flip chunk', async () => {
  // finished game, chunks t0=now-10min false, t0+30s false, t0+60s true, t0+90s true, t0+120s false
  expect(game.segments).toEqual([
    { from: t0, to: t0 + 60_000, paused: false },
    { from: t0 + 60_000, to: t0 + 120_000, paused: true },
    { from: t0 + 120_000, to: t0 + 120_000, paused: false },
  ]);
});

it('liveTimeline splits segments on a gap over 75 s, ending at the last chunk before it', async () => {
  // finished game, chunks t0 false, t0+30s false, t0+30s+76s false
  expect(game.segments).toEqual([
    { from: t0, to: t0 + 30_000, paused: false },
    { from: t0 + 106_000, to: t0 + 106_000, paused: false },
  ]);
});

it('liveTimeline extends the last segment to now for playing and paused games only', async () => {
  // playing game, chunks now-60s false, now-30s false → one segment, to === liveTimeline.end
  // silent game (last chunk now-90s) → last segment to === its last chunk
});

it('liveTimeline segments use only in-window chunks and treat missing paused as paused', async () => {
  // chunks now-70min false (out of window), now-3min false, now-2min {} , finished
  expect(game.segments).toEqual([
    { from: now - 3 * MINUTE, to: now - 2 * MINUTE, paused: false },
    { from: now - 2 * MINUTE, to: now - 2 * MINUTE, paused: true },
  ]);
  expect(game).not.toHaveProperty('chunks');
});
```

- [ ] **Step 2: Run** `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/admin.test.mjs -t 'live timeline'` — Expected: FAIL (no `segments`).

- [ ] **Step 3: Implement `sessionSegments`.** Walk chunks in receivedAt order. Start a new segment at the first chunk, after a gap `> ACTIVE_WITHIN_MS`, or on a `paused` change. On a change, close the previous segment at the flip chunk's receivedAt; on a gap, close it at its own last chunk. With `extendToNow` (status `playing` or `paused`), the last segment's `to` is `now`.

- [ ] **Step 4: Run** the same command and then the full suite — Expected: PASS.

- [ ] **Step 5: Commit** `git commit -m "Admin live timeline sends session segments instead of raw chunks."` (adminStats.mjs and the test).

---

### Task 3: Browser — types, row order and text

**Files:**
- Modify: `src/admin/statsTypes.ts` (`LiveTimelineChunk`, `LiveTimelineGame`, `LiveTimeline`)
- Create: `src/admin/liveSessions.ts`
- Test: `tests/admin-live-sessions.test.ts`

**Interfaces:**
- Produces in `statsTypes.ts`:
  ```ts
  export type LiveSessionStatus = 'playing' | 'paused' | 'silent' | 'finished' | 'quit' | 'abandoned';
  export interface LiveSessionSegment { from: number; to: number; paused: boolean }
  export interface LiveTimelineGame { gameId: string; name: string; status: LiveSessionStatus; playedAt: number; lastChunkAt: number; pausedSince: number | null; abandonedAt: number | null; segments: LiveSessionSegment[] }
  export interface LiveTimeline { start: number; end: number; games: LiveTimelineGame[] }
  ```
  Remove `LiveTimelineChunk`.
- Produces in `liveSessions.ts` (header comment: owns ordering and wording of the live sessions roster):
  - `isLive(status: LiveSessionStatus): boolean` — playing, paused, silent.
  - `orderLiveSessions(games: LiveTimelineGame[]): { live: LiveTimelineGame[]; ended: LiveTimelineGame[] }`
  - `minutesText(ms: number): string` — under 1 min "<1m", under 60 min "Nm", else "Hh MMm" (minutes floored, zero-padded).
  - `statusText(game: LiveTimelineGame, now: number): string`
  - `forText(game: LiveTimelineGame, now: number): string`
  - `liveHeadingText(games: LiveTimelineGame[]): string`
- Note: `src/admin/main.ts` and `charts.ts` will not typecheck until Tasks 4–5; run vitest, not tsc, in this task.

- [ ] **Step 1: Write the failing tests** with a `game(overrides)` builder and fixed `NOW = Date.parse('2026-12-18T20:34:00Z')`:

```ts
it('orders live games playing, paused, silent, each longest on air first, and ended games newest first', () => {
  // input shuffled: silent(playedAt -5m), playing(-2m), finished(last -20m), paused(-14m), playing(-40m), abandoned(last -25m), quit(last -51m)
  expect(live.map(g => g.gameId)).toEqual(['playing-40', 'playing-2', 'paused-14', 'silent-5']);
  expect(ended.map(g => g.gameId)).toEqual(['finished-20', 'abandoned-25', 'quit-51']);
});
it('minutesText', () => {
  expect(minutesText(30_000)).toBe('<1m'); expect(minutesText(40 * 60_000)).toBe('40m');
  expect(minutesText(65 * 60_000)).toBe('1h 05m'); expect(minutesText(85 * 60_000 + 59_000)).toBe('1h 25m');
});
it('statusText', () => {
  // playing → 'playing'; paused, pausedSince NOW-75m → 'paused 1h 15m'; silent, lastChunkAt NOW-4m → 'silent 4m';
  // finished/quit/abandoned → the status word
});
it('forText shows time on air for live games and time since the last chunk for ended games', () => {
  // playing, playedAt NOW-85m → '1h 25m'; finished, lastChunkAt NOW-20m → '20m ago'
});
it('liveHeadingText counts playing and paused only', () => {
  // [playing, paused, silent, finished] → 'Live sessions · 2 on air'; [finished] → 'Live sessions · 0 on air'
});
```

- [ ] **Step 2: Run** `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/admin-live-sessions.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the types and functions above.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Add live sessions row ordering and text for the admin roster."` (statsTypes.ts, liveSessions.ts, test).

---

### Task 4: Browser — session bar SVG

**Files:**
- Modify: `src/admin/charts.ts` (replace `timelineStripSvg`, `TIMELINE_MARK_WIDTH`, `TIMELINE_STRIP_HEIGHT`, private `utcClock`; keep `timelineGameName`)
- Test: `tests/admin-charts.test.ts` (replace `describe('timelineStripSvg')`, update imports)

**Interfaces:**
- Consumes: `LiveTimelineGame` (Task 3).
- Produces:
  - `export const clockText = (time: number): string` — UTC "HH:MM". The single clock helper.
  - `export const SESSION_BAR_HEIGHT = 18;` `export const SESSION_MIN_WIDTH = 2;` (view units)
  - `export function sessionBarSvg(game: LiveTimelineGame, start: number, end: number): string` — throws when `!(end > start)` (keep the existing message).
- Drawing rules (x = `(t - start) / (end - start) * VIEW_WIDTH`, clamped to `[0, VIEW_WIDTH]`):
  - gridlines at every 15 min from `start` (`class="grid"`), a line at `x = VIEW_WIDTH` with `class="nowline"`;
  - a running segment: `fill="var(--running)"` when `isLive(game.status)`, else `fill="var(--ended-bar)"`; a paused segment: `fill="url(#paused-hatch)"`; width `max(SESSION_MIN_WIDTH, x(to) - x(from))`;
  - finished / quit: a tick rect at `x(lastChunkAt)`, width 3, full height, `fill="var(--finished)"` / `var(--quit)`;
  - abandoned: `<line>` from `x(lastChunkAt)` to `x(abandonedAt)` at mid-height, `stroke="var(--abandoned)" stroke-dasharray="3 3"`;
  - titles: segment `running 19:54–20:12 UTC` / `paused 20:12–now` (`now` when `to === end`), tick `finished 20:14 UTC` / `quit 19:43 UTC`, tail `no chunk since 20:09 UTC — abandoned`;
  - root: `<svg class="session-bar" viewBox="0 0 600 18" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(timelineGameName(game.name))}">`.

- [ ] **Step 1: Write the failing tests** (fixed `START`, `END = START + 3_600_000`):

```ts
it('places a running segment by time and colors it by live or ended', () => { /* playing segment START+30m→END: x="300" width="300" fill="var(--running)"; same segment on a finished game → var(--ended-bar) */ });
it('hatches paused segments', () => { /* fill="url(#paused-hatch)" and <title>paused 20:12–now</title> */ });
it('gives a one-chunk segment the minimum width', () => { /* from === to → width="2" */ });
it('caps finished and quit games with a tick at the last chunk', () => { /* <title>finished HH:MM UTC</title>, fill="var(--finished)" */ });
it('draws a dashed abandoned tail from the last chunk to abandonedAt', () => { /* stroke-dasharray, x1/x2 from lastChunkAt/abandonedAt, title "no chunk since HH:MM UTC — abandoned" */ });
it('draws no cap for playing, paused or silent games', () => { /* no stroke-dasharray, no finished/quit fill */ });
it('draws gridlines every 15 minutes and a now line', () => { /* 4 class="grid" lines at x 0,150,300,450; 1 class="nowline" */ });
it('escapes the accessible name and shows unnamed games as (unnamed)', () => { /* name '<b>' → aria-label="&lt;b&gt;"; '' → "(unnamed)" */ });
it('rejects a window that does not advance', () => { /* throws */ });
it('clockText is UTC HH:MM', () => { expect(clockText(Date.parse('2026-12-18T20:14:59Z'))).toBe('20:14'); });
```

- [ ] **Step 2: Run** `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/admin-charts.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `clockText`, `sessionBarSvg`; delete the strip code and its tests.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Add the session bar SVG for the admin live sessions roster."`

---

### Task 5: Render the roster on /admin, remove the old panel, changelog

**Files:**
- Modify: `src/admin/main.ts` (`renderLiveTimeline`, ~l.256–270, imports)
- Modify: `admin.html` (panel at ~l.393–400, `.timeline-*` CSS at ~l.151–154, `:root` vars)
- Modify: `CHANGELOG.md` (1.4.0 entry for the "Last hour" timeline, l.11)

**Interfaces:**
- Consumes: `orderLiveSessions`, `isLive`, `statusText`, `forText`, `liveHeadingText` (Task 3); `sessionBarSvg`, `timelineGameName` (Task 4).

- [ ] **Step 1: Markup and CSS in `admin.html`.** Replace the panel with: heading `<div class="plot-title" id="timeline-heading">Live sessions</div>` (text set by script), `<table class="live-sessions"><thead>` with columns: dot, callsign, status, for (`class="num"`), bar (header holds an axis `−60m −45 −30 −15 now`), `<tbody id="live-sessions-rows">`, an empty-state `<p class="note" id="live-sessions-empty" hidden>Nobody on air · no games in the last hour</p>`, and the legend: running, paused, finished, quit, abandoned. Add once, near the top of `<body>`, `<svg width="0" height="0" aria-hidden="true"><defs><pattern id="paused-hatch" ...>` (diagonal `--paused` stripes). Add `--ended-bar` (a dim green) to `:root`. CSS: ~22 px rows; `.dot` filled for playing/paused, hollow grey for silent, plain for ended; status text colored by status var (`--running` for playing, `--paused`, `--dim` for silent, `--finished`, `--quit`, `--abandoned`); `tr.ended` dimmed; `.session-bar` width 100%, height 18 px; `.grid` faint stroke; `.nowline` `var(--gold)`. Remove `.timeline-*` rules and the old axis. Match the Option D card in `mockups/admin-live-timeline-options.html`.

- [ ] **Step 2: Rewrite `renderLiveTimeline(timeline: LiveTimeline)`.** `now = timeline.end`. Set heading via `liveHeadingText`. With no games: clear rows, show the empty note, hide the table. Otherwise rows for `live`, then (if any ended) a separator row `Ended · N` spanning all columns, then `ended` rows with `class="ended"`. Cells built with `textElement`; the bar cell's `innerHTML = sessionBarSvg(game, timeline.start, timeline.end)`.

- [ ] **Step 3: Verify types and tests.** `PATH=/opt/homebrew/bin:$PATH npx tsc --noEmit` — Expected: no output. `PATH=/opt/homebrew/bin:$PATH npx vitest run` — Expected: all pass.

- [ ] **Step 4: Headless check.** Start `SENTRY_DSN=off DB_PATH=<scratchpad>/roster.db PORT=8093 node server/index.mjs` (never touch port 8080). Seed games and chunks directly into the DB (one each: playing, paused, silent, finished, quit, abandoned, plus one unnamed) with `node:sqlite` from a scratchpad script. Screenshot `/admin` with Playwright from `/Users/jlecount/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs` and confirm: heading "Live sessions · 2 on air", live rows in order playing → paused → silent, "Ended · 3" separator, hatched paused segment, finished/quit ticks, dashed abandoned tail, "(unnamed)". Stop the server.

- [ ] **Step 5: Changelog.** Replace the 1.4.0 line "`/admin` has a "Last hour" timeline …" with: "`/admin` has a "Live sessions" panel: games on air in the last hour first, with status (playing, paused, silent) and time on air, then games that ended in the hour (finished, quit, abandoned), each with a 60-minute bar of running and paused stretches."

- [ ] **Step 6: Commit** `git commit -m "Replace the admin Last hour panel with the live sessions roster."` (main.ts, admin.html, CHANGELOG.md).
