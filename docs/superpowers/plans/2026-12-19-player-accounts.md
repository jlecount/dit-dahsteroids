# Player Accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Optional registration of the browser's callsign (password+email or Google), sign-in on any computer, password reset by email, and server-side protection of a registered callsign's writes and private reads.

**Architecture:** A new `server/auth.mjs` owns the account tables, sessions, and `/api/auth/*` routes; it exposes an access check that `app.mjs` (game chunks) and `playerState.mjs` (settings, training sessions, progress) call. Google ID-token checks and Resend mail sending are separate server modules injected into `createApp`, so tests use fakes. The client gets an `AccountApi`, account panels, and a shared rule for what the chunk queue and player outbox do with a 403.

**Tech Stack:** Node `http` + `node:sqlite` + `node:crypto` + `fetch` (no runtime deps), TypeScript client, Vitest (node environment), Google Identity Services script, Resend REST API.

**Spec:** `docs/superpowers/specs/2026-12-19-player-accounts-design.md`

## Global Constraints

- No runtime dependencies. Server uses `node:crypto` and `fetch` only.
- Shell Node lacks `node:sqlite`: prefix commands with `export PATH=/Users/jlecount/.local/share/mise/installs/node/22.22.2/bin:$PATH;`.
- Loud failures: missing required env makes the server refuse to start (pattern: `readSentryConfig`). The only opt-out is the explicit value `RESEND_API_KEY=off`, which logs reset links to stdout instead of mailing (local dev).
- Stack env added: `GOOGLE_CLIENT_ID`, `RESEND_API_KEY`, `RESEND_FROM`, `SITE_URL` (origin used to build reset links). No Google client secret.
- Username is the callsign under `cleanName` rules (`server/callsign.mjs`); there is no separate username field.
- Ownership is computed (`users.username = callsign`); no owner column on `games` or project 1 tables.
- Sessions do not expire by time; they end by sign-out or password reset.
- Cookie: name `dd_session`, `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=34560000` (400 days, the browser cap).
- scrypt: `N=16384, r=8, p=1`, 64-byte key, 16-byte random salt, hex-encoded; compare with `timingSafeEqual`.
- Password length 8–200 characters. Email: trimmed, lowercased, ≤ 254 chars, one `@` with text on both sides.
- Auth POST/PUT bodies must have `Content-Type: application/json` (415 otherwise), in addition to SameSite=Lax.
- 403 bodies: `{ "error": "not_signed_in" }` (no valid session) or `{ "error": "registered_to_another_user" }` (session for a different user).
- Copy fixed by the spec (registration screen, nudge, sign-in messages) is used verbatim.
- Commits: one or two plain sentences, no Co-Authored-By line. Do not push.

## Review Focus

1. **A browser whose stored callsign is registered by someone else after it was chosen.** Its queued chunks and outbox items get `not_signed_in` (no session at all). Expected: they are dropped, not kept forever. Rule: keep only when the item's callsign equals the browser's account callsign (Task 8 test `drops not_signed_in for a callsign this browser never signed in to`).
2. **Signed in on load but local callsign differs** (cleared storage, or callsign edited on another tab). Expected: the browser adopts the account's callsign. Task 10 pins this through `callsignAfterWhoAmI` tests.
3. **Google sign-in referrer.** The server sends `Referrer-Policy: no-referrer`; Google's button can fail without a referrer. Expected: the button works on localhost and production. Task 11 browser check; if it fails, serve HTML with `strict-origin-when-cross-origin` (Task 9 test pins the header for `.html` responses).
4. **Mid-game registration of the game's callsign.** Expected: the running game finishes without a session check. Task 5 test `a game started before its callsign was registered finishes without a session`.
5. **Reset token reuse and old sessions.** Expected: a used or expired token answers 400 `invalid_token`; every old session of that user stops working. Task 4 tests.

---

### Task 1: Account config and `createApp` wiring

**Files:**
- Create: `server/authConfig.mjs`, `tests/fixtures/authOptions.mjs`
- Modify: `server/app.mjs` (createApp options), `server/index.mjs`, every test that calls `createApp` (`tests/server.test.mjs`, `tests/admin.test.mjs`, `tests/server-player-state.test.mjs`, `tests/sentry-server.test.mjs`, and any other hit of `grep -l createApp tests`)
- Test: `tests/server-auth-config.test.mjs`

**Interfaces:**
- Produces: `readAuthConfig(env) -> { googleClientId: string, resendApiKey: string | 'off', resendFrom: string, siteUrl: string }`. Throws `GOOGLE_CLIENT_ID is required`, `RESEND_API_KEY is required; set a key or "off"`, `RESEND_FROM is required` (unless key is `off`), `SITE_URL is required` / `SITE_URL must be an http(s) origin`.
- Produces: `createApp({ ..., auth })` where `auth = { googleClientId: string, verifyGoogleIdToken: (idToken: string) => Promise<{ sub: string }>, sendPasswordResetMail: (to: string, link: string) => Promise<void>, siteUrl: string, authRateLimitPerMin?: number }`. `createApp` throws `createApp: auth is required` when absent.
- Produces: `tests/fixtures/authOptions.mjs` exporting `fakeAuth(overrides?)` returning a valid `auth` whose `sendPasswordResetMail` records calls in `fakeAuth.sentMail` (array of `{ to, link }`) and whose `verifyGoogleIdToken` maps token `"google:<sub>"` to `{ sub }` and rejects anything else; `authRateLimitPerMin: 1000`.

- [ ] **Step 1: Write failing tests** for `readAuthConfig`: full env returns the object; each missing var throws its message; `RESEND_API_KEY=off` without `RESEND_FROM` returns `resendFrom: ''`; `SITE_URL=https://x.y/path` throws the origin message. Add one test that `createApp` without `auth` throws.
- [ ] **Step 2: Run** `npx vitest run tests/server-auth-config.test.mjs` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `readAuthConfig`; add the `auth` option check to `createApp`; pass `fakeAuth()` in every existing test's `createApp` call; in `index.mjs` build `auth` from `readAuthConfig(process.env)` (the Google verifier and mailer come in Tasks 3–4: until then index.mjs passes functions that throw `not implemented`).
- [ ] **Step 4: Run** `npx vitest run` — expect all tests PASS.
- [ ] **Step 5: Commit** — "Server reads Google and Resend settings at startup and refuses to start without them."

### Task 2: Accounts, sessions, password registration and sign-in

**Files:**
- Create: `server/auth.mjs`, `server/passwords.mjs`
- Modify: `server/app.mjs` (dispatch `/api/auth/*` to auth before the player routes)
- Test: `tests/server-auth.test.mjs`

**Interfaces:**
- Produces (`server/passwords.mjs`): `hashPassword(password: string) -> Promise<{ hash: string, salt: string }>`, `passwordMatches(password, hash, salt) -> Promise<boolean>`.
- Produces (`server/auth.mjs`): `createAuth(db, auth, http) -> { handle(req, res, url): Promise<void> | null, sessionUser(req): { id: number, username: string } | null, registeredAt(callsign): number | null }`. `handle` returns `null` when the path is not under `/api/auth/`. Creates tables `users`, `sessions`, `password_resets` exactly as the spec's Data model (`created_at` INTEGER ms).
- Routes (all JSON):
  - `GET /api/auth/me` → 200 `{ callsign: string | null, method: 'password' | 'google' | null, email: string | null }`.
  - `GET /api/auth/callsigns/:callsign` → 200 `{ registered: boolean }`; 400 `bad callsign` as `parsePlayerPath`.
  - `POST /api/auth/register` `{ callsign, password, email }` → 201 `{ callsign }` + `Set-Cookie`; 409 `{ error: 'callsign_taken' }`; 409 `{ error: 'email_taken' }`; 400 `{ error: 'bad_password' | 'bad_email' | 'bad callsign' }`.
  - `POST /api/auth/sign-in` `{ username, password }` → 200 `{ callsign }` + cookie; 401 `{ error: 'bad_credentials' }` (same body for unknown user, Google-only user, wrong password).
  - `POST /api/auth/sign-out` → 204, deletes the session row, `Set-Cookie: dd_session=; Max-Age=0; ...`.
- Session token: 32 random bytes, base64url, cookie value; DB stores sha-256 hex. `sessionUser` updates `last_seen_at`.
- Rate limit: register and sign-in share `rateLimiter(auth.authRateLimitPerMin ?? 10)` per IP → 429.

- [ ] **Step 1: Write failing tests** (start server with `fakeAuth()`; a helper `cookieOf(res)` reads `set-cookie`):
  - `register returns the callsign and a session cookie with the fixed attributes` (assert `HttpOnly`, `Secure`, `SameSite=Lax`, `Max-Age=34560000`).
  - `me reports the signed-in callsign and method` / `me reports null without a cookie`.
  - `registering a registered callsign answers 409 callsign_taken`; same email → `email_taken`; email compared lowercased.
  - `register rejects a 7-character password and a 201-character one`; `rejects an email without @`.
  - `sign-in with the right password sets a new cookie`; `wrong password, unknown user and a Google-only user all answer 401 bad_credentials`.
  - `sign-out ends the session: me answers null with the old cookie`.
  - `callsign status reports registered true after register, false before`.
  - `the database stores only the token hash` (read `sessions.token_hash` ≠ cookie value, = sha-256 hex of it).
  - `register without application/json answers 415`.
  - `the 11th sign-in attempt in a minute answers 429` (server with `fakeAuth({ authRateLimitPerMin: 10 })`).
- [ ] **Step 2: Run** `npx vitest run tests/server-auth.test.mjs` — expect FAIL.
- [ ] **Step 3: Implement** `passwords.mjs` (`crypto.scrypt` with the Global Constraints parameters) and `auth.mjs`; dispatch from `api()` in `app.mjs` before `parsePlayerPath`. Maintenance-up answers 503 as other API routes do.
- [ ] **Step 4: Run** the file, then `npx vitest run` — expect PASS.
- [ ] **Step 5: Commit** — "Callsigns can be registered with a password, and registered players can sign in and out."

### Task 3: Google sign-in

**Files:**
- Create: `server/googleIdToken.mjs`
- Modify: `server/auth.mjs`, `server/index.mjs` (real verifier)
- Test: `tests/server-google-id-token.test.mjs`, additions to `tests/server-auth.test.mjs`

**Interfaces:**
- Produces: `createGoogleIdTokenVerifier({ clientId, fetchKeys, now }) -> (idToken) => Promise<{ sub: string }>`. `fetchKeys: () => Promise<{ keys: JsonWebKey[], maxAgeSeconds: number }>`; index.mjs passes a fetcher for `https://www.googleapis.com/oauth2/v3/certs` that reads `max-age` from `Cache-Control`. Keys cached until `maxAgeSeconds` passes; an unknown `kid` refetches once. Verifies RS256 signature (`crypto.createPublicKey({ key: jwk, format: 'jwk' })`, `crypto.verify('sha256', ...)`), `aud === clientId`, `iss` in `['accounts.google.com', 'https://accounts.google.com']`, `exp * 1000 > now()`. Rejects with `Error('invalid google token: <reason>')`.
- Route: `POST /api/auth/google` `{ credential: string, intent: 'register' | 'sign-in', callsign?: string }`:
  - account with that `sub` exists → 200 `{ callsign }` + cookie (either intent).
  - none, `intent: 'sign-in'` → 404 `{ error: 'no_account' }` (no account created).
  - none, `intent: 'register'` → requires `callsign`; registers it with `google_sub`, null password/email → 201 `{ callsign }` + cookie; 409 `callsign_taken`.
  - bad token → 401 `{ error: 'bad_google_token' }`. Shares the register/sign-in rate limit.

- [ ] **Step 1: Write failing verifier tests** using a test RSA key pair (`crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })`, JWK export, a local `signJwt(header, payload, privateKey)` helper): valid token returns `sub`; wrong `aud`, wrong `iss`, expired, tampered payload, unknown `kid` each reject; keys fetched once for two verifications within `maxAgeSeconds` and again after it.
- [ ] **Step 2: Write failing route tests** with `fakeAuth()` tokens `google:<sub>`: `sign-in intent with an unknown sub answers 404 no_account and creates no user`; `register intent creates the account and signs in`; `a known sub signs in under either intent`; `register intent for a taken callsign answers 409`.
- [ ] **Step 3: Run** both files — expect FAIL.
- [ ] **Step 4: Implement** the verifier and route; wire the real verifier in `index.mjs`.
- [ ] **Step 5: Run** `npx vitest run` — expect PASS.
- [ ] **Step 6: Commit** — "Players can register and sign in with Google."

### Task 4: Password reset and email change

**Files:**
- Create: `server/resendMail.mjs`
- Modify: `server/auth.mjs`, `server/index.mjs`
- Test: `tests/server-resend-mail.test.mjs`, additions to `tests/server-auth.test.mjs`

**Interfaces:**
- Produces: `createPasswordResetMailer({ apiKey, from, post }) -> (to, link) => Promise<void>`. `post` is `fetch`-shaped. Sends `POST https://api.resend.com/emails` with `Authorization: Bearer <apiKey>`, JSON `{ from, to: [to], subject: 'Reset your Dit-Dahsteroids password', text }`, where `text` contains `link` and says the link works once, for one hour. Throws on non-2xx with the status in the message. With `apiKey === 'off'`, index.mjs uses a mailer that `console.log`s `password reset link for <to>: <link>`.
- Routes:
  - `POST /api/auth/password-reset-requests` `{ usernameOrEmail }` → always 202 `{ ok: true }`. Matches a password user by username (`cleanName`) or email (lowercased). Stores sha-256 of a 32-byte token with `expires_at = now + 3_600_000`, then calls `sendPasswordResetMail(email, `${siteUrl}/?reset=${token}`)`. A mail failure is logged and reported to Sentry; the response is still 202. Own limit: 5/min per IP.
  - `POST /api/auth/password-resets` `{ token, password }` → 204; sets new hash/salt, sets `used_at`, deletes all the user's sessions. Unknown, used or expired token → 400 `{ error: 'invalid_token' }`.
  - `PUT /api/auth/email` `{ email }` → 204 for a signed-in password user; 401 `not_signed_in`; 409 `email_taken`; 400 `bad_email`; 409 `{ error: 'google_account' }` for a Google user.

- [ ] **Step 1: Write failing mailer tests** with a fake `post` (mock is right here: the HTTP call is the side effect): request URL, headers, body fields; non-2xx throws.
- [ ] **Step 2: Write failing route tests**: `a reset request for an unknown name answers 202 and sends nothing`; `for a username sends one mail to the account email with a link under SITE_URL`; `by email works too`; `the link's token sets a new password and the old password stops working`; `using the token twice answers invalid_token`; `a token past one hour answers invalid_token` (inject time: `createApp` accepts `now` in `auth` for tests, default `Date.now`); `a reset ends every existing session`; `a Google-only account gets no mail`; email change cases above.
- [ ] **Step 3: Run** — expect FAIL. **Step 4: Implement.** **Step 5: Run** `npx vitest run` — PASS.
- [ ] **Step 6: Commit** — "Forgotten passwords can be reset by email, and password users can change their email."

### Task 5: Write and read protection

**Files:**
- Modify: `server/playerState.mjs` (replace `mayAccessCallsign`), `server/app.mjs` (chunk POST check, player route dispatch)
- Test: `tests/server-auth-protection.test.mjs`

**Interfaces:**
- Consumes: `createAuth(...).sessionUser(req)`, `.registeredAt(callsign)`.
- Produces (`playerState.mjs`): `accessDecision({ registeredAt: number | null, sessionUsername: string | null, callsign: string }) -> 'allow' | 'not_signed_in' | 'registered_to_another_user'`. Pure. `allow` when unregistered or session username equals callsign.
- Player routes: GET of `settings`, `progress` → 404 `{ error: 'not found' }` unless `allow`; `personal-bests` always public. PUT/POST/DELETE → 403 with the decision as `error`.
- Game chunks: the decision uses the game's name and its first chunk time. First chunk time = `MIN(received_at)` from `game_chunks` for the `gameId`, or now when none is stored. Registration counts only when `users.created_at <= first chunk time`. Unknown game: name from this chunk. 403 bodies as above.

- [ ] **Step 1: Write failing tests**: `accessDecision` table (unregistered → allow; owner → allow; no session → not_signed_in; other user → registered_to_another_user); `settings PUT for a registered callsign without a cookie answers 403 not_signed_in`; `with another user's cookie answers 403 registered_to_another_user`; `with the owner's cookie answers 204`; `settings and progress GET without the owner answer 404, personal-bests answers 200`; `training-session DELETE for an unregistered callsign still works without a cookie`; `a chunk for a registered callsign without a cookie answers 403 and is not stored`; `a game started before its callsign was registered finishes without a session` (post chunk 0, register, post final chunk with no cookie → 201 and the game is finished); `scores posted before registration stay on the board under the callsign`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** — "A registered callsign's scores and settings can only be written, and its settings and progress only read, by its signed-in owner."

### Task 6: Admin page shows registered callsigns

**Files:**
- Modify: `server/adminStats.mjs`, `src/admin/statsTypes.ts`, `src/admin/main.ts` (`renderKpis`), `src/admin/playersPanel.ts`, `admin.html`
- Test: `tests/admin.test.mjs`, `tests/admin-players.test.ts`

**Interfaces:**
- `AdminStats` adds `registeredCount: number` (all `users` rows), `callsignCount: number` (distinct non-empty `games.name`, all time), and `PlayerStats.registered: boolean`.
- `admin.html`: tile after Players: label `Registered`, value `#kpi-registered`, sub `#kpi-registered-sub` = `of <callsignCount> callsigns · all time`. Players heading `#players-count` = `<n> players · <m> registered` (m = registered among listed players). Players table: column after the swatch, header `R` (class `reg`, not sortable, title `Registered callsign`); registered rows show `<span class="reg-tag" title="Registered callsign">R</span>`, others empty. CSS as in the approved mock: `.reg-tag { font-size: 10px; font-weight: bold; color: var(--mode); border: 1px solid var(--mode); padding: 0 3px; }`, `#kpi-registered { color: var(--mode); }`.
- `playerColumns` keeps `PlayerSortKey` unchanged; the R header has no click handler.

- [ ] **Step 1: Write failing tests**: stats with one registered and one unregistered player report `registeredCount`, `callsignCount`, and the per-player flags; `playersHeadingText(players)` (new pure export in `src/admin/players.ts`) returns `'2 players · 1 registered'`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** server and UI. **Step 4: Run** `npx vitest run` and `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** — "Admin page shows how many callsigns are registered and marks registered players."

### Task 7: Client account API

**Files:**
- Create: `src/training/accountApi.ts`
- Modify: `server/app.mjs` (`/api/client-config` adds `googleClientId`), `src/ui/storage.ts`
- Test: `tests/account-api.test.ts`

**Interfaces:**
- Produces: `class AccountApi { constructor(fetchFn?: Fetch) }` with methods mapping the Task 2–4 routes:
  `whoAmI(): Promise<{ kind: 'signed-in'; callsign: string; method: 'password' | 'google'; email: string | null } | { kind: 'signed-out' } | { kind: 'offline' }>`,
  `isRegistered(callsign): Promise<boolean | 'offline'>`,
  `register(callsign, password, email): Promise<AccountResult>`,
  `signIn(username, password): Promise<AccountResult>`,
  `google(credential, intent, callsign?): Promise<AccountResult>`,
  `signOut(): Promise<void>`, `requestPasswordReset(usernameOrEmail): Promise<void>`, `resetPassword(token, password): Promise<AccountResult>`, `changeEmail(email): Promise<AccountResult>`.
  `type AccountResult = { kind: 'ok'; callsign: string | null } | { kind: 'refused'; error: string } | { kind: 'offline' }`. 4xx with a JSON `error` → `refused`; network failure or 503 → `offline`; any other status throws.
- `storage.ts`: `loadAccountCallsign(): string` / `saveAccountCallsign(name: string)`, key `dit-dahsteroids.accountCallsign.v1`. Set on every successful sign-in or registration; not cleared on sign-out.
- `client-config` response: `{ sentryDsn, release, googleClientId }`. `errorReporting.ts` shape check must accept the extra key.

- [ ] **Step 1: Write failing tests** with a stub `fetchFn` returning canned `Response`s: each method's URL, method, JSON body and `Content-Type`; the result mapping (201/200 → ok, 409 → refused with error, 503 → offline, fetch rejection → offline, 500 throws). Server test: client-config includes `googleClientId`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** — "Client API for accounts."

### Task 8: Queues keep scores while signed out

**Files:**
- Create: `src/training/writeRefusal.ts`
- Modify: `src/training/chunkQueue.ts` (`ChunkQueueSender`), `src/training/playerOutbox.ts` (`PlayerOutbox`)
- Test: `tests/write-refusal.test.ts`, additions to `tests/chunk-queue.test.ts`, `tests/player-outbox.test.ts`

**Interfaces:**
- Produces: `writeRefusalAction(status: number, bodyText: string, itemCallsign: string, accountCallsign: string): 'keep-signed-out' | 'drop' | 'not-a-refusal'`. `not-a-refusal` for any status other than 403. 403 `not_signed_in` with `itemCallsign === accountCallsign` (non-empty) → `keep-signed-out`; every other 403 → `drop`.
- `ChunkQueueSender` and `PlayerOutbox` constructors take an extra `accountCallsign: () => string` and an `onSignedOut: () => void`. On `keep-signed-out` they keep the item, end the flush, and call `onSignedOut`. Existing 4xx-drop and keep rules otherwise unchanged.

- [ ] **Step 1: Write failing tests**: the four `writeRefusalAction` cases, including `drops not_signed_in for a callsign this browser never signed in to`; chunk queue `keeps a chunk refused with not_signed_in for the account callsign and calls onSignedOut`, `drops a chunk refused with registered_to_another_user`; the same two for the outbox.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**, updating existing constructor call sites (`main.ts`, tests). **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** — "Scores and settings refused because the player is signed out stay queued until they sign in."

### Task 9: Account panels and Google button

**Files:**
- Create: `src/ui/accountPanels.ts`, `src/ui/googleButton.ts`, `src/ui/accountText.ts`
- Modify: `src/ui/style.css`, `server/app.mjs` (only if the Review Focus 3 header change is needed)
- Test: `tests/account-text.test.ts`

**Interfaces:**
- `accountText.ts` (pure, tested): `registrationHeading(callsign) -> 'CLAIM YOUR CALLSIGN: <callsign>'`; `REGISTRATION_BENEFITS` = the spec's three lines verbatim; `skipLine(callsign) -> 'Skip, play now: anyone can still post as <callsign>'`; `noGoogleAccountText(callsign) -> 'No account uses this Google login. Register <callsign> with it?'`; `registeredElsewhereText = 'That callsign is registered. Sign in or pick another.'`; `signedOutNotice = 'Signed out. Sign in to save your scores.'`; `nudgeText(callsign) -> '◆ <callsign> isn't registered. Anyone can post as it.'`; `refusalText(error: string) -> string` for `callsign_taken`, `email_taken`, `bad_password`, `bad_email`, `bad_credentials`, `invalid_token`, `bad_google_token`, throwing on an unknown code.
- `googleButton.ts`: `renderGoogleButton(host: HTMLElement, clientId: string, onCredential: (credential: string) => void): Promise<void>`. Loads `https://accounts.google.com/gsi/client` once; `google.accounts.id.initialize({ client_id, callback })` then `renderButton(host, { theme: 'filled_black', text: 'continue_with' })`. Rejects if the script fails to load (the panel then shows the password form only, with a one-line note).
- `accountPanels.ts`, each returning `HTMLElement`, layout per the spec's registration screen sketch:
  - `registrationPanel({ callsign, googleClientId, api, onRegistered(callsign), onSkip, skipLabel })`: on password success shows `Registered. Password-reset links go to <email>.` before calling `onRegistered`.
  - `signInPanel({ googleClientId, api, browserCallsign, onSignedIn(callsign), onRegisterWithGoogle(credential), onForgot, onCancel })`: Google `no_account` shows `noGoogleAccountText` with Register / Cancel. With no browser callsign, or one registered to someone else, it asks for a callsign first.
  - `passwordResetRequestPanel({ api, onDone })`: always shows "If an account matches, a reset link is on its way." after submit.
  - `newPasswordPanel({ token, api, onDone })`.
- Security header test (only if needed per Review Focus 3): `.html` responses carry `Referrer-Policy: strict-origin-when-cross-origin`; API responses keep `no-referrer`.

- [ ] **Step 1: Write failing tests** for every `accountText` export (exact strings, `refusalText` throws on `nope`).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** text, button loader, panels, CSS in the existing card style. **Step 4: Run** `npx vitest run` and `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** — "Registration, sign-in and password-reset screens."

### Task 10: Wire accounts into the game

**Files:**
- Create: `src/training/accountSession.ts`
- Modify: `src/main.ts`, `src/ui/panels.ts` (`splashPanel`, `gameOverPanel`, `settingsPanel`, `onboardingPanel`)
- Test: `tests/account-session.test.ts`

**Interfaces:**
- Produces (`accountSession.ts`, pure, tested): `callsignAfterWhoAmI(local: string, who: WhoAmI) -> { callsign: string; adopt: boolean }` (signed-in with a different callsign → adopt the account's); `showNudge(callsign: string, registered: boolean | 'offline') -> boolean` (true only for a non-empty callsign known to be unregistered); `resetTokenFromSearch(search: string) -> string | null` (`?reset=`).
- `gameOverPanel(..., nudge: { callsign: string; onClaim: () => void } | null)`: nudge line between stats and buttons, accent colour, `CLAIM IT ›` as a link (`<a href="#">`); "Play again" keeps focus. CLAIM IT opens the registration panel, which returns to the game-over card.
- `splashPanel(..., signIn: { onSignIn: () => void } | null)`: a "Sign in" link in `.links` when not signed in.
- `settingsPanel`: when signed in, callsign input `readOnly` with `Signed in as <callsign> · Sign out`; when not, applying a registered callsign shows `registeredElsewhereText`.
- `onboardingPanel`: new step `register` after `callsign`, rendering `registrationPanel` with Skip. If the entered callsign is registered and the browser is not its owner, the callsign step shows `registeredElsewhereText` and does not advance.
- `main.ts`: on load call `whoAmI`; apply `callsignAfterWhoAmI`; on sign-in/registration save the callsign and account callsign, replace local settings with the server record (`readSettings` + `applyRefresh`, never upload), flush both queues, refresh personal bests; `?reset=` opens `newPasswordPanel` and strips the parameter with `history.replaceState`; `onSignedOut` from Task 8 shows `signedOutNotice` on the title and game-over screens.

- [ ] **Step 1: Write failing tests** for the three pure functions.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** the wiring. **Step 4: Run** `npx vitest run` and `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** — "Setup, Settings, the title screen and game over offer registration and sign-in."

### Task 11: Release and browser check

**Files:**
- Modify: `docker/docker-compose.yml`, `docker/docker-compose.local.yml`, `docker/README.md`, `deploy/portainer/redeploy.sh` (env list line `for name in SENTRY_DSN SENTRY_ISSUES_URL`), `deploy/portainer/README.md`, `package.json` (1.7.0), `CHANGELOG.md`

- [ ] **Step 1:** Add the four env vars to `docker-compose.yml` as `"${NAME-}"` (empty makes the server refuse to start), to the local override (`RESEND_API_KEY: "off"`, `SITE_URL: http://localhost:8080`, `GOOGLE_CLIENT_ID: "${GOOGLE_CLIENT_ID-}"`), to the docker README env table, and to the redeploy list: `for name in SENTRY_DSN SENTRY_ISSUES_URL GOOGLE_CLIENT_ID RESEND_API_KEY RESEND_FROM SITE_URL`.
- [ ] **Step 2:** `deploy/portainer/README.md`: one-time setup section (Google OAuth client with the three JavaScript origins, no redirect URIs; Resend domain `mail.dit-dah.net` with DNS in Cloudflare and DMARC on `dit-dah.net`; sending-only key restricted to that domain). Mark it as done 2026-12-19 and explain why it is manual (third-party consoles, no API access from this repo).
- [ ] **Step 3:** Bump to 1.7.0; CHANGELOG 1.7.0 section listing registration, sign-in, reset, protection, admin changes, and the new env vars.
- [ ] **Step 4: Browser check.** Run the server locally (`SENTRY_DSN=off RESEND_API_KEY=off SITE_URL=http://localhost:8080 GOOGLE_CLIENT_ID=<from .envrc> DB_PATH=<scratch> PORT=8080 HOST=127.0.0.1 node server/index.mjs` after `npm run build`) and, with Playwright: register with a password from setup; sign out; play a game (scores kept, signed-out notice shown); sign in (queued items go out); request a reset (link printed to stdout), set a new password through `?reset=`; open `/admin` and see the tile and R column. Confirm the Google button renders (Review Focus 3). Google matches origins exactly, port included: ask the user to add `http://localhost:8080` to the OAuth client's JavaScript origins first, or run the server on a port already listed; a full Google sign-in is done by the user.
- [ ] **Step 5: Run** `npx vitest run` and `npm run build` — PASS.
- [ ] **Step 6: Commit** — "Version 1.7.0: optional player accounts with password or Google sign-in."
