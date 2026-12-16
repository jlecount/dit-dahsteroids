# Changelog

## 0.3.0

- Games are sent to the server in chunks every 30 seconds while playing, and the server scores a game when its last chunk arrives.
- Chunks that could not be delivered stay on the device and are retried every 60 seconds.
- Games that are quit or never finish are kept as abandoned and never shown on the board.
- A game is limited to 2880 chunks (24 hours).
- Quitting a round in progress no longer posts a score.
- Changing Playback during a game asks to end the game, like other game settings.
- `POST /api/scores` is removed; `POST /api/games` replaces it and takes one game chunk per request, and `/healthz` reports `games` instead of `scores`.
- Rate limit raised to 60 requests per minute per address; request bodies are limited to 64 KB.
- When the page closes, the game posts its last chunk directly as well as queueing it.

## 0.2.0

- Added a How To Play screen, opened from the title screen.
- Progress has three views: BY DAY, BY CHARACTER and MOST MISSED. Switch with ← and →.
- Progress opens with F3 from the title and game-over screens. Esc returns to the screen it was opened from.
- Progress reports when training history cannot be loaded.
- Clear history moved from Progress to Settings.
- Removed the First try, Median per character and Trend columns from Progress. BY DAY shows median response time per day.
