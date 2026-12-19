# Player accounts: registered callsigns, password and Google sign-in

Status: approved 2026-12-19. Second of two projects; builds on
[server-side player state](2026-12-19-server-player-state-design.md), which ships first. Plan this project assuming
its endpoints and tables exist.

## Intent

Today a callsign is free text: anyone can type DAVE and post scores as DAVE. Registration lets a player own a
callsign, so only they can post scores and change settings under it, and sign in to it on any computer.

Registration stays optional and unobtrusive. Unregistered players keep playing as they do now; their callsign and
its data stay open to anyone who uses the same name.

## Goals

- A player can register the callsign stored in their browser, with a username and password (plus email) or with
  Google.
- A registered callsign's scores and settings can be written only by a signed-in owner.
- A registered player can sign in on another computer and get their callsign and server-side state.
- Forgotten passwords can be reset by email.
- Players who already have a callsign hear about registration, without being interrupted.

## Non-goals

- More than one callsign per account. A player with two callsigns registers each.
- Admin tools to release or transfer a name. Possible later.
- Email verification at registration.
- Changing the username after registration.
- Account deletion. (Likely needed later; not in this project.)

## Anti-goals

- Blocking play behind registration.
- A runtime dependency on the server, or an outside auth vendor holding the users table.
- Revealing whether a username or email is registered through the password-reset flow.

## Constraints

- Server: plain Node `http` and `node:sqlite`, no runtime dependencies. Hashing, Google token checks and mail
  sending use `node:crypto` and `fetch`.
- Email goes through Resend's HTTP API. New stack env: `RESEND_API_KEY` (sending-only key restricted to the sending domain),
  `RESEND_FROM` (sender, e.g. `Dit-Dahsteroids <noreply@mail.dit-dah.net>`) and `GOOGLE_CLIENT_ID`. No Google client
  secret: the server only verifies ID tokens. `deploy/portainer/redeploy.sh` already refuses to deploy when listed stack env is missing; add
  these to its list.
- One-time setup that cannot be scripted from this repo: create the Google OAuth client ID in Google Cloud Console,
  create the Resend account, add the sending subdomain `mail.dit-dah.net` and its DNS records in Cloudflare, plus a
  DMARC record for `dit-dah.net`. (Done 2026-12-19.) Document these in `deploy/portainer/README.md`.
- Same-origin client and server; sessions use a cookie.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **A. Sessions table plus HttpOnly cookie, in a new `server/auth.mjs`.** | One indexed lookup per authenticated request. A password reset signs out every session by deleting rows. | **Chosen.** |
| B. Signed stateless token in the cookie. | No lookup; cannot revoke before expiry, so a reset does not lock out the old password; one more secret. | Rejected. |
| C. Auth library or hosted service (Lucia, Passport, Auth0, Clerk). | First runtime dependency, or users outside our database. | Rejected: user wants own users table. |

Sign-in methods: username/password and Google, both, as decided. Email provider: Resend (Cloudflare Email Service
needs the Workers Paid plan to reach arbitrary recipients).

## Data model

```
users
  id              integer primary key
  username        unique; the callsign, cleanName rules
  password_hash   null for Google users
  password_salt   per user; null with the hash
  email           required for password users, unique; null for Google users
  google_sub      Google's stable account id, unique; null for password users
  created_at

sessions
  token_hash      primary key; sha-256 of the random token held in the cookie
  user_id
  created_at
  last_seen_at

password_resets
  token_hash      primary key
  user_id
  expires_at      one hour after creation
  used_at
```

## Design

### Server (`server/auth.mjs`)

- **Password hashing:** scrypt from `node:crypto` with a random per-user salt. Constant-time comparison.
- **Sessions:** a random token in a cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, long-lived). Only its hash is
  stored. Every authenticated request looks it up.
- **Google:** the client uses Google Identity Services' "Sign in with Google" button. The server verifies the ID
  token's signature against Google's published keys (`node:crypto`), checks audience (`GOOGLE_CLIENT_ID`), issuer and
  expiry, and reads `sub`.
- **Registration:** claims the callsign stored in the browser. Fails if the callsign is already registered.
  Every existing score and server-side state under that callsign becomes the new owner's (first to register wins).
  Registration signs the browser in.
- **Sign in:** username plus password, or Google. The response carries the account's callsign; the client stores it
  as the browser's callsign and replaces its local settings cache with the account's server record. It never uploads
  local settings on sign-in. Data under the browser's previous unregistered callsign stays on the server under that
  name.
- **Google with no account for that `sub`:**
  - From the registration screen: registers the browser's callsign under that Google identity.
  - From Sign in: no account is created silently. The client shows "No account uses this Google login. Register
    KA7JAS with it?" If the browser has no callsign, or its callsign is registered to someone else, it asks for a
    callsign first.
- **Who am I:** `GET` endpoint returning the signed-in user's callsign or none. The cookie is HttpOnly, so the client
  uses this at load to know its sign-in state.
- **Sign out:** deletes the session row and clears the cookie.
- **Sessions do not expire by time** (no idle timeout). They end only through sign-out or a password reset.
- **Password reset:** "Forgot password" takes a username or email. If an account matches, the server stores a hashed
  single-use token and sends a link through Resend. The response is the same whether or not an account matched. Using
  the link sets a new password, marks the token used, and deletes all of that user's sessions.
- **Change email** for password users, while signed in.
- **Write protection:** for a registered callsign, the server refuses without a session for that user:
  - game chunks (`POST /api/games`) whose callsign is registered;
  - settings writes and training-session uploads from project 1.
  The refusal is a 403 whose body says why: `not_signed_in` (the browser's own registered callsign, no valid
  session) or `registered_to_another_user`.
  - `registered_to_another_user`: the queue drops the item, as it does for other 4xx.
  - `not_signed_in`: the queue keeps the item and the client shows "Signed out. Sign in to save your scores." Items
    go out once the player signs in. A lapsed session never loses a score silently.
- **Read protection:** for a registered callsign, reads of settings, progress and training history need a session
  for the owner, checked through the same cookie. Without one the server answers 404, the same as for a callsign with
  no data, so the read endpoints do not reveal which callsigns are registered. Personal bests stay public: they are
  finished games, the rows the public leaderboard is built from. (The name-availability check and the write 403s
  still reveal registration; setup and the chunk queue need that answer.)
- **Unregistered callsigns stay open for reads, writes and "Clear training history".** Anyone using the name can wipe
  its history; that is the stated risk of playing unregistered.
- **Per game, not per chunk:** the first chunk of a game decides. If its callsign is registered, every chunk of that
  game needs a session for the owner. If its callsign was unregistered at the first chunk, the game finishes without a
  check, even if the name is registered mid-game.
- **Ownership is computed, not stored:** a game, settings record or training session belongs to the user whose
  `username` equals its callsign. No owner column is added to `games` or the project 1 tables.
- **Name availability:** an endpoint that answers whether a callsign is registered, for setup and Settings.
- **Rate limits:** register, sign-in and reset requests use the existing `rateLimiter`, with limits of their own.

### Client

**Registration screen** (from setup, from the game-over nudge, and from Sign in):

```
        CLAIM YOUR CALLSIGN: KA7JAS

  ✓ Play on any computer: sign in and you're KA7JAS there too
  ✓ Your name on the leaderboard is yours alone
  ✓ Settings saved to your account

     [ Sign in with Google ]

     ── or ──
     Password  [__________]
     Email     [__________]  Used only to send password-reset links.
               [ Register ]

  We use a cookie to keep you signed in.
     Skip, play now: anyone can still post as KA7JAS
```

- The username is the callsign in the heading; there is no separate username field.
- After a successful password registration, the confirmation shows the email address back.
- The third benefit line says "Settings saved to your account" because project 1 ships first. If accounts ship first
  instead, it reads "(coming soon)".

**Setup:** after the callsign step, the registration screen is the next step, with Skip. Typing a registered callsign
when not signed in as its owner shows "That callsign is registered. Sign in or pick another."

**Settings:** when signed in, the callsign field is read-only, with "Signed in as KA7JAS · Sign out". The same
registered-name check as setup applies when not signed in.

**Title screen:** a "Sign in" entry when not signed in.

**Game-over nudge** (unregistered callsign only), between the stats table and the buttons, in the accent colour:

```
  ◆ KA7JAS isn't registered. Anyone can post as it.  CLAIM IT ›
```

- Shown at every game over until the callsign is registered; no dismiss.
- A link, not a button. "Play again" keeps keyboard focus.
- CLAIM IT opens the registration screen and returns to the game-over card.

### Admin page

- **Registered tile:** a KPI tile after "Players · <range>" showing the number of registered callsigns, with
  "of N callsigns · all time" below. The count is all-time and ignores the range picker: it reports who is registered
  now, not when they registered.
- **Players table:** a narrow `R` column between the selection swatch and Callsign. A registered player's row shows
  an outlined "R" badge; an unregistered row leaves the cell empty. The column is not sortable.
- **Players heading:** "N players · M registered", where M counts registered players among those in the range.
- `/admin/api/stats` adds the registered count, the all-time callsign count, and a `registered` flag per player,
  joined from `users` by callsign.
- The live sessions roster does not show registration.

### Release

- Version bump and CHANGELOG entry.
- Deploy script env list and README updated with the new env and one-time setup.

## Left to the builder

- Cookie `Max-Age` (sessions do not expire server-side; the cookie should outlive normal use).
- scrypt parameters.
- Caching of Google's signing keys (honour their cache headers).
- Exact endpoint paths and response shapes.
- Email wording and sender display name.
- Per-endpoint rate limits.

## Open questions (deferred, not blocking)

- Admin "release this name" control, if squatting appears.
- Account deletion.
