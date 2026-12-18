# Live players: running/paused state and last-hour timeline

## Why

The admin "playing now" tile showed 1 player for hours when nobody was playing. The cause: the client's 30-second
chunk timer (`src/main.ts` `startChunks`) keeps firing while a game is paused, and window blur pauses the game, so a
paused game in a background tab counts as active (`countActiveGames`, 75 s window) for as long as the tab is open.
The admin page gives no way to see which games produce the count or when the server last heard from them.

## Goals

- "Playing now" counts only running games; a separate "Paused" tile counts paused games.
- A timeline on /admin of the last 60 minutes: one row per game that sent a chunk in that hour, one mark per chunk
  received, marked running or paused, plus whether the game has finished or quit.

## Non-goals

- Changing when a game becomes abandoned (`ABANDONED_AFTER_MS`, 600 s). A paused game keeps sending chunks, so a
  long pause does not abandon it.
- Live auto-refresh of the admin page beyond what it does today.

## Approaches

- **A. Stop chunks while paused.** Smaller client change, but a pause longer than 10 minutes marks the game abandoned,
  and the server cannot tell a paused game from a closed tab.
- **B. Each chunk carries the game's state (chosen, by the user).** The server knows running vs paused, the abandon
  rule is unchanged, and the admin page can show both counts.

## Design

- **Client:** every chunk carries `paused: boolean` (state at send time). A chunk is also queued immediately on pause
  and on resume, so the server's view is not up to 30 s stale.
- **Server:** `paused` joins `GAME_POST_FIELDS` and is validated as a boolean. `games` gains a `paused` column set from
  each new chunk. Chunk bodies already store the full JSON, so per-chunk state is in `game_chunks.body`.
- **Transitional default (this release only):** a chunk without `paused` (from a tab opened before the deploy) is
  treated as paused. The next release removes the default and rejects such chunks; CHANGELOG records this follow-up.
- **Counts:** `playingNow` = playing state, chunk within 75 s, not paused. `pausedNow` = same, paused.
- **Deploy check:** `only_if_idle` counts only running games; paused players do not block a deploy (their chunks
  queue and retry after maintenance).
- **Timeline:** admin stats response gains `liveTimeline`: for each game with a chunk received in the last 60 minutes,
  `{ gameId, name, state, chunks: [{ receivedAt, paused }] }`, fixed to the last hour regardless of the range picker.
  Rendered as an inline SVG strip chart in `src/admin/charts.ts` (pure function, tested in node), one row per game
  labeled with the callsign, newest activity first, running and paused marks in distinct colors, legend included.
  One row per game rather than per callsign, so two tabs or two games by one player show as separate rows.

## Left to the builder

- Exact colors, row height, label truncation, and where on the page the timeline sits (near the "playing now" tile).
- Whether a pause/resume chunk with no new events needs a separate kind or is a plain tick (prefer a plain tick).
