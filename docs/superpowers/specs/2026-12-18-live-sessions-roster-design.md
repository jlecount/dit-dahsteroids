# Live sessions roster: replace the "Last hour" panel (Option D)

## Why

The "Last hour" panel on /admin draws one strip of chunk marks per game. It does not say who is on air now, marks
bunched at the right edge carry no meaning, and the row label shows the stored `games.state`, so a game abandoned
11–60 minutes ago reads "playing". Option D from `mockups/admin-live-timeline-options.html` was chosen by the user to
replace it.

## Goals

- A roster that answers "who is on air right now" first: live games at the top with a dot, callsign, status badge and
  time on air.
- Games that ended in the hour below, in an "Ended · N" group, dimmed, with how long ago they ended.
- A 60-minute session bar on every row: continuous segments, paused stretches hatched, ended games capped with a
  finished/quit tick or a dashed abandoned tail.
- Status labels that agree with the "Playing now" / "Paused" tiles and with the abandoned definition used elsewhere.

## Non-goals

- A "fit / 60m" toggle. The axis is always the last 60 minutes (user decision).
- Merging this view with the Players panel, or a variable window. Deferred by the user.
- Local time zone / 12-hour times. That is the next follow-up
  (`~/.claude/plans/dit-dahsteroids/active/admin-local-time-and-timeline-redesign.md` §1); this change keeps UTC and
  routes every clock label through one helper so the follow-up changes one place.
- Collapsing the Ended group, QRZ links on callsigns, auto-refresh.

## Approaches

- **A. Server derives status and segments; the browser draws (chosen by the user).** `server/adminStats.mjs` already
  owns the definitions of abandoned, playing-now and paused-now, so the segment and status rules sit with them and
  cannot drift from the tiles. The response shape changes; only the admin page reads it.
- **B. Server sends raw chunks plus `playedAt`; the browser builds segments.** Smaller server change, but "abandoned"
  and "on air" would be defined twice (server SQL and client TS) and could disagree with the tiles.

## Design

### Server: `liveTimeline` in `server/adminStats.mjs`

Games included: every game with at least one chunk received in `[now − LIVE_TIMELINE_MS, now]` (unchanged).

Response:

```
liveTimeline: {
  start: number, end: number,            // end = now, start = now − 60 min (unchanged)
  games: [{
    gameId: string,
    name: string,                        // '' when unnamed (unchanged)
    status: 'playing' | 'paused' | 'silent' | 'finished' | 'quit' | 'abandoned',
    playedAt: number,                    // games.played_at (server time the game began)
    lastChunkAt: number,                 // games.last_chunk_at
    pausedSince: number | null,          // set only when status is 'paused'
    abandonedAt: number | null,          // lastChunkAt + abandonedAfterMs, set only when status is 'abandoned'
    segments: [{ from: number, to: number, paused: boolean }],
  }]
}
```

The per-chunk `chunks` array and the raw `state` field are removed.

Status, at server time `now` (thresholds are the existing constants, passed or imported, not new numbers):

| `games.state` | condition | status |
|---|---|---|
| finished | — | finished |
| quit | — | quit |
| playing | `now − last_chunk_at > abandonedAfterMs` (600 s) | abandoned |
| playing | `now − last_chunk_at > ACTIVE_WITHIN_MS` (75 s) | silent |
| playing | otherwise, `games.paused` is 0 | playing |
| playing | otherwise, `games.paused` is 1 or NULL (transitional rule, as in `countActiveGames`) | paused |

Any other `games.state` throws. With these rules the count of `playing` rows equals `playingNow` and the count of
`paused` rows equals `pausedNow` for the same `now`.

`pausedSince`: the receivedAt of the first chunk of the game's trailing run of paused chunks, looked up across all of
the game's chunks (not only the window), so a pause that began before −60m reports its true start.

Segments, built from the game's in-window chunks in receivedAt order (missing `paused` counts as paused, as today):

- A new segment starts at the first chunk, after a gap over `ACTIVE_WITHIN_MS` between consecutive chunks, and at a
  chunk whose `paused` differs from the previous chunk.
- On a `paused` flip, the previous segment ends at the flip chunk's receivedAt (segments touch).
- On a gap, the previous segment ends at its own last chunk.
- For `playing` and `paused` games the last segment ends at `now`. For every other status it ends at the last chunk.
- A segment made of one chunk has `from === to`; the browser gives it a minimum drawn width.

### Browser

Pure functions (new module `src/admin/liveSessions.ts`, tested in node):

- Row order: live group first — `playing`, then `paused`, then `silent`, each by `playedAt` ascending (longest on air
  first); then the ended group — `finished`, `quit`, `abandoned` mixed, by `lastChunkAt` descending.
- Status badge text: `playing`; `paused Nm` (now − pausedSince); `silent Nm` (now − lastChunkAt); `finished`; `quit`;
  `abandoned`.
- "For" column: live group shows time on air, now − playedAt ("40m", "1h 05m"); ended group shows "Nm ago" from
  lastChunkAt.
- "Now" for every duration in the browser is `liveTimeline.end` (server time), not the browser clock.
- Session bar SVG (`sessionBarSvg` in `src/admin/charts.ts`, beside the other SVG charts; one per row, 60-minute axis, `preserveAspectRatio="none"`):
  - gridlines every 15 minutes, a gold "now" line at the right edge;
  - running segments solid `--running` for live rows, a dim ended-bar color for ended rows;
  - paused segments hatched `--paused`;
  - finished / quit: a tick at `lastChunkAt` in `--finished` / `--quit`;
  - abandoned: a dashed `--abandoned` tail from `lastChunkAt` to `abandonedAt` (when it became abandoned);
  - silent: the bar stops at the last chunk, no cap;
  - every segment and cap has a `<title>`: `running 19:54–20:12 UTC`, `paused 20:12–now`, `finished 20:14 UTC`,
    `no chunk since 20:09 UTC — abandoned`, with clock text from one helper.

Rendering (`src/admin/main.ts`, `admin.html`):

- Panel heading "Live sessions · N on air", N = rows with status `playing` or `paused`.
- A table: dot (filled for playing/paused, hollow grey for silent, plain for ended), callsign ("(unnamed)" when
  empty), status badge colored by status, for, bar. Axis header over the bar column: −60m, −45, −30, −15, now.
- An "Ended · N" row separating the groups; ended rows dimmed. Rows about 22 px.
- A legend under the table: running, paused, finished, quit, abandoned.
- Empty state: "Nobody on air · no games in the last hour".
- Removed: `timelineStripSvg`, `TIMELINE_MARK_WIDTH`, the old `.timeline-*` CSS and axis, `LiveTimelineChunk`.

### Testing

- Server: `tests/admin.test.mjs` through `GET /admin/api/stats` — each status including the 75 s / 600 s boundaries
  and the paused NULL rule, `playing`/`paused` counts equal to `playingNow`/`pausedNow`, segment splitting on flips and
  gaps, live last segment ending at `now`, `pausedSince` for a pause that began before the window. The existing
  liveTimeline tests are rewritten for the new shape.
- Browser: `tests/admin-*.test.ts` for row order, badge and "for" text, and the bar SVG (segment x positions, hatch for
  paused, caps per status, titles). Times are fixed in tests.
- A headless Chromium check of /admin with seeded games in each status.

## Left to the builder

CSS details, the hatch pattern definition, exact minimum segment width, and the ended-bar color value, matching the
Option D card in the mock.
