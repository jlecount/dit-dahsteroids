# Changelog

## 0.3.0

- Finished games are sent to the server with their full game record, and the server scores them.
- Games that could not be delivered stay on the device and are retried every 60 seconds.
- Quitting a round in progress no longer posts a score.
- Changing Playback during a game asks to end the game, like other game settings.
- `POST /api/scores` is removed; `POST /api/games` replaces it, and `/healthz` reports `games` instead of `scores`.

## 0.2.0

- Added a How To Play screen, opened from the title screen.
- Progress has three views: BY DAY, BY CHARACTER and MOST MISSED. Switch with ← and →.
- Progress opens with F3 from the title and game-over screens. Esc returns to the screen it was opened from.
- Progress reports when training history cannot be loaded.
- Clear history moved from Progress to Settings.
- Removed the First try, Median per character and Trend columns from Progress. BY DAY shows median response time per day.
