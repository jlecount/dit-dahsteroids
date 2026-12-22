# Changelog

## 1.9.1

- New Paddle type "Straight key", for every game mode. The sidetone follows the key; a key-down shorter than 2 dits at the send speed is a dit, 2 dits or longer a dah, and 3 dits of silence end the character. Either contact keys it: either Ctrl key, `[` or `]`, or either Lakey mouse button. Before, a straight key through a VBand-mode adapter (e.g. a Morserino-32 with USB keying set to VBand) was clocked by the iambic keyer, so a held contact produced repeated elements and the wrong letter. Reported by KJ5SGR.
- Device labels name VBand alongside Lakey and Vail.
- Setup: the hint under "Do you want to use a paddle or key?" follows the player's choice. Before, it always showed the keyboard hint.

## 1.9.0

- What's New: the title screen shows `★ NEW FEATURES SINCE YOU LAST PLAYED ★` when there are entries the player has not seen; a visitor who has not finished setup and has never opened What's New sees `★ WHAT'S NEW IN THE GAME ★`; otherwise it shows a plain `What's new` link.
- What's New screen: one entry per card, oldest first, opening on the oldest unseen entry, with Previous and Next, and a count of new changes. The screen is fed by `PLAYER_NEWS.md`. Authors add a `PLAYER_NEWS.md` entry only for features to promote. `pnpm test` fails on a malformed entry or an unknown link.
- A More details link on a What's New entry opens How to Play at the linked section.
- How to Play: new section Registering your callsign.
- The seen state is stored per browser in localStorage under `dit-dahsteroids.player-news-seen.v1`. Players onboarded before this release start from 1.3.0.
- The What's New screen background shows a single character visit at random intervals, sometimes the kitten chased by the ghost. It does not run under `prefers-reduced-motion`.

## 1.8.0

- An email address works only after its owner confirms it. Registration and Change email mail a link (`/?confirm=<token>`, valid 24 hours); the Confirm Email page confirms on a button press, not on opening the link. An expired link offers Send a new link.
- Accounts from 1.7.x start with an unconfirmed email. Sign-in and Settings prompt the player to confirm, with Resend. Sign-in and Forgot password work with an unconfirmed email too, and signing in asks to confirm it; the `email_taken` refusal uses confirmed addresses only. At most 5 accounts can hold one unconfirmed address; registration and Change email past that answer 409 `email_pending_limit`.
- Change email asks for the current password. The old confirmed address keeps working until the new one is confirmed and receives a notice that masks the new address.
- A password reset for an account with no confirmed email mails the pending address; completing the reset confirms it.
- Mail caps per 24 hours: 5 confirmation and 5 reset mails and 3 change notices per address, and 20 mails per client address. Over a cap the mail is skipped, logged, and the HTTP answer is unchanged.
- New endpoints: `POST /api/auth/email-confirmations`, `POST /api/auth/email-confirmations/resend`, `POST /api/auth/email-confirmations/mine`, `PUT /api/auth/email`. `GET /api/auth/me` adds `pendingEmail`. Schema additions: `users.pending_email`, `email_confirmations`, `sent_mail`, `password_resets.address`.

## 1.7.5

- Settings: Sign out during a game asks to end the game first. Cancel keeps the game and the session; OK ends the game, sends its final chunk, then signs out. Before, the paused game kept sending chunks that the server refused with 403 `not_signed_in`.

## 1.7.4

- Registration form: Email comes before Password.

## 1.7.3

- Setup: when the callsign is registered, `Sign in` in the message opens the sign-in page. Cancel returns to setup; signing in finishes setup and goes to the title screen.

## 1.7.2

- Sign-in screen: the title link reads `Sign in / Register`. The sign-in panel always shows a Register link; without a callsign in the browser it starts setup.
- A Google login that no account uses gets its own step with Register and Back.
- Account forms are one column with labels above inputs. The Google button is the same width as the column.

## 1.7.1

- Fixes Google sign-in answering 503 `google_unavailable` in the Docker deployment: the app has no internet route, so it could not fetch Google's signing keys. Password-reset mail through Resend failed the same way.
- New `outbound-forwarder` container (nginx) on the backend and egress networks. It forwards `GET /google/oauth2/v3/certs` to Google and `POST /resend/emails` to Resend, and answers 404 to every other path.
- The server refuses to start unless `GOOGLE_SIGNING_KEYS_URL` is set, and unless `RESEND_EMAILS_URL` is set when `RESEND_API_KEY` is not `off`. Both must be http(s) URLs. `docker-compose.yml` sets them to the forwarder; no Portainer stack variable changes.
- Errors reported to Sentry include their cause, so `fetch failed` shows the network reason.

## 1.7.0

- Accounts are optional. A callsign can be registered with a password or with Google. Registered players sign in and out; sign-in state persists across visits until sign-out or a password reset.
- Setup, Settings, the title screen and game over offer registration and sign-in. On the welcome-back path in setup, an unregistered callsign is offered registration.
- Registered callsigns: scores and settings can be written only by the signed-in owner (403 `not_signed_in` without a session, 403 `registered_to_another_user` for another player's session). Their settings and progress are readable only by the owner. Unregistered callsigns work as in 1.6.0.
- Signed-out play: scores and settings that the server refuses stay queued in the browser and are sent after sign-in. The game shows a signed-out notice.
- Forgotten passwords are reset by email. The reset link is `?reset=` on the game's address. Password users can change their email.
- Account screens show every refusal and request failure. Registration keeps its confirmation until the player continues.
- Google sign-in verifies the ID token against Google's signing keys. Key fetch failures answer 503 and are reported to Sentry.
- Mail failures are reported to Sentry.
- `/admin` has a tile for the number of registered callsigns. The players table has an `R` column that marks registered players.
- New endpoints under `/api/auth/`: `GET me`, `POST register`, `POST sign-in`, `POST google`, `POST sign-out`, `POST password-reset-requests`, `POST password-resets`, and `PUT email`. Auth POST and PUT bodies must be `Content-Type: application/json` (415 otherwise).
- Sessions are kept in the `dd_session` cookie: `HttpOnly; Secure; SameSite=Lax`, 400 days. Sessions do not expire by time; they end by sign-out or password reset.
- The server refuses to start unless these environment variables are set: `GOOGLE_CLIENT_ID`, `RESEND_API_KEY`, `RESEND_FROM`, `SITE_URL`. `RESEND_API_KEY=off` is the only opt-out from mail: reset links are then written to stdout. `SITE_URL` is the game's origin, used to build reset links. There is no Google client secret.
- Deploys: `deploy/portainer/redeploy.sh` requires the four variables in the stack environment before it redeploys.

## 1.6.0

- Settings, theme and Koch progress are stored on the server under the callsign, so they follow the callsign to any computer. Settings changed on one computer apply on another when the page loads or a new game starts.
- In setup, entering a callsign the server has settings for shows `Welcome back, <callsign>` and skips the rest of setup.
- Changing the callsign in Settings loads that callsign's stored settings, with any fields edited in the same Apply on top. Changing it during a game asks first and ends the game.
- Progress reads the callsign's training history from the server. Each game's history is uploaded when it ends or is quit, in parts of at most 1000 answers and 256 KiB.
- A browser's existing local training history is uploaded once under its callsign. Clear history deletes the callsign's history on the server and in the browser.
- Personal bests come from the server's finished games for the callsign at the current scoring version. Bests stored only in the browser are dropped.
- When the server cannot be reached, the title screen shows `Offline: settings and progress not synced`. Writes are queued in the browser and sent when the server answers.
- New endpoints under `/api/players/:callsign/`:
  - `GET settings`: 200 `{ config, themeId, updatedAt }`, or 404 when none are stored. `PUT settings` with `{ config, themeId }`: 204; 400 for bad JSON or fields; 413 over 16 KiB.
  - `POST training-sessions` with `{ meta, part, attempts }`: 201, repeats of the same session id and part are ignored; 400 for a bad body; 413 over the body limit or over 5000 attempts. `DELETE training-sessions`: 204, removes every session for the callsign.
  - `GET progress`: 200 `{ attempts }`, oldest session first. `GET personal-bests`: 200 `{ scores }`, the top 10.
  - Writes are rate limited per IP (429). Other methods return 405. A callsign not in the cleaned form the game stores (for example lower case) returns 400 `bad callsign`.
- Until accounts ship, anyone can read and change any callsign's stored settings and training history.
- The NEXT LETTER bar counts partial progress per letter: a letter not yet ready counts the smaller of its answers over 10 and its accuracy over its last 10 answers divided by 90%. The bar rises with each right answer. The rule for adding the next letter is unchanged.
- A TIME TO RESPOND plate sits beside ACCURACY. It shows the median time from the end of the tone to a correct answer over the last 10 correct answers, as a dial from 0 to 3 s (green under 1 s, yellow 1–2 s, red above 2 s) with a cyan needle and the time beside it. Slower times pin the needle at 3 s; an answer before the tone ended counts as 0.0 s. Above 2 s the plate turns red and pulses, or glows steadily with reduced motion. It shows `—` and no needle before the first such answer.
- ACCURACY, TIME TO RESPOND and NEXT LETTER are plates of the same size with no background fill. NEXT LETTER shows the percent in large type with the bar beside it.

## 1.5.0

- The HUD has two rows. Row 1: SCORE, STREAK, MULT and LIVES. Row 2: MODE, DIFFICULTY, WPM, COURSE and Settings. MULT is its own slot and shows `×1.0` with no multiplier. COURSE shows `KOCH · ` and the current pool, or `CUSTOM`.
- ACCURACY is shown in large type in the top-left corner of the playfield. It is whole-game first-try accuracy: correct first answers over all first answers, with hinted asteroids excluded. It shows `—` before the first answer.
- On a Koch course, a NEXT LETTER bar with a percent readout in the top-right corner of the playfield fills toward the next letter: the smaller of level time over 3 minutes and ready letters over the pool. It turns gold and pulses when the level is close, resets at each new level, and is hidden after game over.
- Once per level, when the next letter is close, an almost-there message pops at the centre of the field, docks at the top for about 4 seconds, then fades. It says how many seconds or right answers are left, and names no letter in Receive mode. The game does not pause.

## 1.4.1

- A game ended by quitting is scored and ranked on the board like a game over. At startup the server scores the quit games stored without a score and moves them to the board.
- `/admin` no longer has a separate quit outcome: quit games count as finished in the games chart, the settings panel and the live sessions roster. `GET /admin/api/stats` drops `gamesPerBucket.quit`.

## 1.4.0

- The title screen shows the high score board for the player's current mode, difficulty and progressive setting. Three cyclers browse all 16 boards without changing the game settings. Hovering or focusing a row shows its detail panel: score, settings, date, character set, arcade values and longest streak.
- When the browsed board differs from the player's mode, difficulty or progressive setting, a button below the cyclers offers `CHANGE YOUR SETTINGS TO: <MODE · DIFFICULTY · PROGRESSIVE>?` and applies those settings. Custom boards have no offer.
- The characters typed under Custom are saved. Choosing Custom again, in Settings or setup, restores them.
- Offline, the title screen shows the local top scores under `LOCAL SCORES (unofficial)`.
- `GET /api/scores` requires `mode`, `difficulty` and `progressive` and returns the top 10 entries of that board. Requests without them get a 400.
- A paused game no longer counts as playing on `/admin`. "Playing now" counts running games, and a new "Paused now" tile counts paused games.
- `/admin` has a "Live sessions" panel: games on air in the last hour first, with status (playing, paused, silent) and time on air, then games that ended in the hour (finished, quit, abandoned), each with a 60-minute bar of running and paused stretches.
- Every game chunk carries `paused`, and `POST /api/games` rejects a `paused` that is not a boolean with 400. A chunk without `paused` is counted as paused.
- Paused games do not block a deploy's `only_if_idle` check.
- Next release: reject chunks without `paused` and remove the transitional paused default.
- `/admin` shows every date and time in the browser's time zone on a 12-hour clock, such as `2:05 PM` and `2026-12-18 2:05 PM PST`.
- The range buckets (hours, 3-hour blocks from midnight, days) and the "today" tile follow the browser's local day. Days with a clock change have 23 or 25 hours.
- "Last seen" counts local calendar days: today, yesterday, or N days ago.
- `GET /admin/api/stats` requires `tz`, an IANA time zone name, and returns 400 `bad tz` when it is missing or unknown. Buckets carry `start` only, with no `label`. The server indexes games by `played_at`.

## 1.3.0

- Hovering a row in the `/admin` players table shows the callsign's last and first game in the browser's local time, and the IPs and countries it played from in the range, with games from each.
- Callsigns with a 1–2 letter prefix, one digit and a 1–3 letter suffix link to their QRZ.com page, opening in a new tab. Following the link does not toggle the row's chart line.
- `GET /admin/api/stats` adds `ips` and `countries` to each player.

## 1.2.0

- `/admin` has a time range picker (1d, 3d, 7d, 30d, 90d; default 7d), kept in the page URL as `?range=`. 1d is hourly, 3d is in 3-hour blocks, the others are daily. Playing now, Maintenance, Unique IPs · today and "N today" do not change with the range.
- `/admin` has a Players panel and tile: games per bucket for up to 6 selected callsigns, and a sortable table of every callsign that played in the range, with active buckets, games, first and last seen, time played and country.
- `GET /admin/api/stats` takes `?range=` and returns 400 for any other value. `days`, `gamesPerDay` and `uniqueIpsPerDay` are replaced by `buckets`, `gamesPerBucket` and `uniqueIpsPerBucket`; `today`, `players` and `unnamedGames` are added.

## 1.1.0

- A callsign is required before play. Players without one, including earlier players, go through the setup intro first; Settings will not clear it.
- The game-over screen no longer asks for a name.
- Every game chunk carries the callsign, and `POST /api/games` rejects a chunk without one with 400. Unnamed chunks still queued in a browser from before this change are dropped.
- `/admin/` redirects to `/admin`.
- The Sentry relay config is built into its own image, so Portainer git stacks can deploy it.
- The admin charts' last date label stays inside the panel.

## 1.0.0

- `/admin` shows games, players, WPM and speed histograms for the last 30 UTC days, games playing now, and a link to Sentry. Serve it behind Cloudflare Access.
- `/admin` uses the game's colors and font: summary tiles, a 30-day timeline per chart with axes and date ticks, and count rows with bars and percentages.
- A maintenance page can be put up and dismissed from `/admin` or `POST /admin/maintenance_page`. While it is up, pages and `/api/*` return 503 with `Retry-After: 60`; games in progress queue their chunks and retry.
- Browser and server errors go to Sentry through a Sentry Relay container. Errors and unhandled rejections only: no sessions, tracing or replay.
- The server requires `SENTRY_DSN` (a DSN, or `off`); with a DSN it also requires `SENTRY_ISSUES_URL` (https) and `SENTRY_RELAY_URL`. It refuses to start otherwise.
- `GET /api/client-config` and `POST /api/sentry` are added.
- `redeploy.sh` waits for an idle site, puts up the maintenance page, redeploys, waits for `/healthz`, then dismisses the page. It needs `SITE_URL`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`, and checks the stack env has `SENTRY_DSN` and `SENTRY_ISSUES_URL`. The first deploy onto a server without the maintenance page needs `SKIP_MAINTENANCE=1`.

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
