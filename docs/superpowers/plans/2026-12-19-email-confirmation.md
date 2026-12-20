# Email Confirmation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An account's email does nothing until a link mailed to it is confirmed; resets, Change email and outbound mail follow the 1.8.0 rules.

**Architecture:** `users.email` becomes the confirmed address and a new `users.pending_email` holds the address awaiting confirmation. Address ownership (pending, confirm, confirmation routes) moves into a new `server/accountEmails.mjs`; outbound mail caps live in `server/mailBudget.mjs`; mail wording lives in `server/accountMail.mjs` (renamed from `resendMail.mjs`). `server/auth.mjs` keeps sessions, passwords, Google and the route table.

**Tech Stack:** Node `http`, `node:sqlite`, Vitest, TypeScript client (Vite).

**Spec:** `docs/superpowers/specs/2026-12-19-email-confirmation-design.md`

## Global Constraints

- No new dependencies. Schema changes additive only; `users` is not rebuilt; `users.email` keeps `UNIQUE`.
- Tokens: 32 random bytes base64url; only SHA-256 hex stored.
- Confirmation links: `SITE_URL/?confirm=<token>`, 24 hours. Reset links keep 1 hour.
- Caps per 24 h: 5 confirmation / 5 reset / 3 change-notice mails per address; 20 mails of any kind per `http.clientIp(req)`. Over cap: not sent, not recorded, same HTTP answer, logged to stdout.
- `RESEND_API_KEY=off` writes every mail's link (or notice) to stdout.
- Every client-visible refusal code has a line in `refusalMessages` (`src/ui/accountText.ts`).
- Mail failures: logged and reported to Sentry; callers never await the send.
- No qualitative adjectives in comments. Module header comments state the responsibility.
- Node: `export PATH=/Users/jlecount/.local/share/mise/installs/node/22.22.2/bin:$PATH;` then `npx vitest run`, `npx tsc --noEmit`.
- Commit messages: one sentence, no Co-Authored-By.

## Review Focus

1. Address casing: a pending address entered as `OP@Example.com` and a confirmed `op@example.com` are the same address everywhere (all stored values go through `normalizeEmail`). Test in Task 3.
2. Double-pressed Confirm: the second POST of a used token answers 400 `invalid_token`, and the page shows it without losing the first success state. Test in Task 4 (server).
3. Startup on a database where the migration already ran, and on one with Google-only rows (`email IS NULL`): nothing changes. Test in Task 3.
4. Change email to the account's own pending address again: retires the old token and mails a new one (counts toward the cap). Test in Task 6.
5. A migrated 1.7.x account (confirmed `email` null, pending set) still sees Change email in Settings. Test in Task 8.

---

### Task 1: Account mailer with three mails

**Files:**
- Create: `server/accountMail.mjs` (replaces `server/resendMail.mjs`, deleted)
- Modify: `server/index.mjs` (builds `mailer`, off-mode logger), `server/app.mjs` JSDoc, `server/auth.mjs` (`sendPasswordResetMail` → `auth.mailer.sendPasswordReset`), `tests/fixtures/authOptions.mjs`
- Test: `tests/server-account-mail.test.mjs` (replaces `tests/server-resend-mail.test.mjs`), existing `tests/server-auth.test.mjs` stays green

**Interfaces:**
- Produces: `createAccountMailer({ apiKey, from, emailsUrl, post }) => AccountMailer` and `createStdoutMailer(log) => AccountMailer`, where
  `AccountMailer = { sendConfirmation({ to, callsign, link }), sendPasswordReset({ to, callsign, link, confirmsAddress: boolean }), sendEmailChangeNotice({ to, callsign, newAddress }) }`, each `Promise<void>`, rejecting on non-2xx.
- Produces: `maskAddress(address: string): string` (exported for tests).
- Produces: `fakeAuth()` returns `mailer` whose calls push `{ kind: 'confirmation' | 'reset' | 'email_change_notice', to, callsign, link?, confirmsAddress?, newAddress? }` to `fakeAuth.sentMail`.

- [ ] **Step 1: Write failing tests** in `tests/server-account-mail.test.mjs`: carry over the three existing reset-mail tests against `sendPasswordReset`; add:
  - `maskAddress('nina@example.com')` → `'n***@example.com'`.
  - Confirmation body contains the link, `W1AW`, `24 hours`, and `If you did not register W1AW, ignore this email.`; subject `Confirm the email for callsign W1AW`.
  - Reset with `confirmsAddress: true` contains `Setting a password also confirms this email.`; with `false` it does not; both contain the callsign.
  - Change notice to old address contains `W1AW`, `n***@example.com`, `If this was not you, change your password.`, and not the unmasked address.
- [ ] **Step 2: Run** `npx vitest run tests/server-account-mail.test.mjs` — FAIL (module missing).
- [ ] **Step 3: Implement** `server/accountMail.mjs`; one private `postMail(subject, to, text)`. Copy is in the spec's Mail section. Update `index.mjs` to pass `mailer` (stdout version when `resendApiKey === 'off'`); update `auth.mjs` to call `auth.mailer.sendPasswordReset({ to, callsign: account.username, link, confirmsAddress: false })`; update the fixture and the reset tests' `sentMail()` reads (`kind: 'reset'`).
- [ ] **Step 4: Run** `npx vitest run` — all PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `Account mailer sends confirmation, reset and change-notice mails.`

### Task 2: Mail budget

**Files:**
- Create: `server/mailBudget.mjs`
- Modify: `server/auth.mjs` (reset issue goes through the budget; `createAuth` builds the budget), `tests/fixtures/authOptions.mjs` (cap overrides default to the spec values)
- Test: `tests/server-mail-budget.test.mjs` (unit, in-memory DB), `tests/server-auth.test.mjs` (reset cap end-to-end)

**Interfaces:**
- Produces: `createMailBudget(db, { perAddress: { confirmation: number, reset: number, email_change_notice: number }, perClient: number }, clock) => { tryRecord(kind, address, clientIp): boolean }`. Creates `sent_mail (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, address TEXT NOT NULL, client_ip TEXT, sent_at INTEGER NOT NULL)`. Returns true and inserts a row when under both caps; false and inserts nothing otherwise. Deletes rows older than 24 h when it inserts.
- Produces: `auth` option fields `mailCapsPerAddress?` and `mailCapPerClient?` (defaults 5/5/3 and 20 in `auth.mjs`).
- Produces in `auth.mjs`: `sendAccountMail(kind, address, clientIp, send: () => Promise<void>)` — checks the budget, logs a skip to stdout, otherwise fires `send` without awaiting (errors → console + Sentry). All later tasks send mail only through this.

- [ ] **Step 1: Write failing tests:**
  - unit: 5 `reset` to `a@x` allowed, 6th refused; a `confirmation` to `a@x` still allowed after that; 3 `email_change_notice` then refused; 20 mixed kinds from `1.2.3.4` to distinct addresses allowed, 21st refused; a row 24 h + 1 ms old no longer counts.
  - auth: six reset requests for `K1ABC` → six 202 answers, `sentMail()` length 5.
- [ ] **Step 2: Run** `npx vitest run tests/server-mail-budget.test.mjs tests/server-auth.test.mjs` — FAIL.
- [ ] **Step 3: Implement** `mailBudget.mjs` and `sendAccountMail`; route `issuePasswordReset` through it (it now takes `req` for the client address).
- [ ] **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** `Outbound mail is capped per address and per client.`

### Task 3: Pending email, migration, registration, sign-in and /me

**Files:**
- Create: `server/accountEmails.mjs`
- Modify: `server/auth.mjs`
- Test: `tests/server-account-emails.test.mjs` (new; migration and registration), `tests/server-auth.test.mjs` (adjust email_taken, sign-in, /me tests)

**Interfaces:**
- Consumes: `sendAccountMail` (Task 2), `mailer.sendConfirmation` (Task 1).
- Produces: `createAccountEmails(db, { clock, siteUrl, sendAccountMail, mailer })` returning
  - `issueConfirmation(account: { id, username, pending_email }, clientIp): void` — inserts into `email_confirmations (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), address TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)` with lifetime 86_400_000 ms, mails `SITE_URL/?confirm=<token>`.
  - `confirmAddress(userId: number, address: string): void` — synchronous; `email = address, pending_email = NULL` on the account; `pending_email = NULL` on other accounts with that pending address; retires the account's unused confirmation tokens and unused reset tokens whose `address` differs from `address`.
  - `retireConfirmations(userId: number): void`.
  - `routes: Map<string, Record<string, handler>>` (filled in Task 4; empty here).
- Schema in `createAccountEmails`: adds `users.pending_email` when absent and in the same step runs `UPDATE users SET pending_email = email, email = NULL WHERE email IS NOT NULL`; adds `password_resets.address` when absent.
- `/me` answers `{ callsign, method, email, pendingEmail }`; signed out all four null.

- [ ] **Step 1: Write failing tests:**
  - migration: a DB file created with the 1.7.x `users` schema holding `op@example.com` and a Google row with NULL email → after startup `email` NULL / `pending_email` `op@example.com`; Google row unchanged; restart changes nothing.
  - register stores `pending_email`, `email` NULL; `sentMail()` has one `confirmation` to `op@example.com` with link matching `^http://localhost:8080/\?confirm=[A-Za-z0-9_-]{43}$`.
  - two accounts register with `op@example.com` and `  OP@Example.com ` → both 201.
  - register with another account's confirmed address (set via SQL) → 409 `email_taken`, no mail.
  - sign-in with a pending-only email → 401 `bad_credentials`; with a confirmed email → 200.
  - `/me` for a fresh registration → `{ callsign: 'K1ABC', method: 'password', email: null, pendingEmail: 'op@example.com' }`.
- [ ] **Step 2: Run** the two test files — FAIL.
- [ ] **Step 3: Implement.** `findUserByEmail` keeps matching `email` (now confirmed-only); `insertPasswordUser` writes `pending_email`; `findSessionAccount` and user selects add `pending_email`.
- [ ] **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** `Registration stores the email as pending and mails a confirmation link; 1.7.x emails become pending.`

### Task 4: Confirmation routes

**Files:**
- Modify: `server/accountEmails.mjs`, `server/auth.mjs` (merge `accountEmails.routes` into `routes`; pass `rejectNonJson`, `readJsonObject`, `rejectWhenLimited`, the two reset limiters and `sessionAccount` into `createAccountEmails`)
- Test: `tests/server-account-emails.test.mjs`

**Interfaces:**
- Produces routes: `POST /api/auth/email-confirmations` `{ token }`; `POST /api/auth/email-confirmations/resend` `{ token }`; `POST /api/auth/email-confirmations/mine` (no body, session).
- Answers per the spec's table: 400 `invalid_token`, 410 `link_expired`, 409 `email_taken`, 200 `{ callsign, email }`; resend always 202; mine 401 `not_signed_in` / 409 `no_pending_email` / 202.

- [ ] **Step 1: Write failing tests** (clock override via `auth.now` for expiry):
  - confirm → 200 `{ callsign: 'K1ABC', email: 'op@example.com' }`; `/me` then `email: 'op@example.com', pendingEmail: null`.
  - same token again → 400 `invalid_token`.
  - token after 24 h + 1 ms → 410 `link_expired`.
  - K1ABC and K2XYZ both pending `op@example.com`; K2XYZ confirms → K1ABC's `pending_email` NULL and K1ABC's token → 400 `invalid_token`.
  - K1ABC pending, address confirmed by K2XYZ via SQL, K1ABC still pending (forced via SQL) → K1ABC's token 409 `email_taken`.
  - token whose address no longer equals pending (Change email simulated via SQL) → 400 `invalid_token`.
  - confirmation leaves the session working (`/me` still signed in).
  - resend with an expired token → 202 and a new `confirmation` mail; with garbage token → 202 and no mail; with a token whose address is no longer pending → 202 and no mail.
  - mine without session → 401; with pending → 202 and a mail; after confirm → 409 `no_pending_email`.
  - confirmation POST with `text/plain` → 415.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the three handlers. The confirm handler does all checks and `confirmAddress` with no `await` between them.
- [ ] **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** `Confirmation links confirm the address by POST; expired links can be renewed.`

### Task 5: Reset coupled to confirmation

**Files:**
- Modify: `server/auth.mjs` (reset request and completion)
- Test: `tests/server-auth.test.mjs` (reset section)

**Interfaces:**
- Consumes: `confirmAddress` (Task 3), `sendAccountMail` (Task 2).
- `insertPasswordReset` writes `address`; `findActivePasswordReset` also returns `address`.

- [ ] **Step 1: Write failing tests:**
  - request by callsign for a pending-only account → mail `kind: 'reset'` to the pending address with `confirmsAddress: true`; completing it → 204 and `/me` (after sign-in) shows `email` confirmed, `pendingEmail` null.
  - request by callsign for an account with confirmed `a@x` and pending `b@x` → mail to `a@x`, `confirmsAddress: false`; completion leaves `b@x` pending.
  - request by a pending-only email → 202, no mail.
  - reset mailed to pending `a@x`, then pending changed to `b@x` via SQL, completion → 204, password set, nothing confirmed.
  - completion of a pending-address reset clears another account's pending copy of that address.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `accountNamedBy` unchanged (email lookup is already confirmed-only after Task 3); the target address is `email ?? pending_email`; skip when null or Google-only.
- [ ] **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** `Reset links go to the pending address when none is confirmed, and completing one confirms it.`

### Task 6: Change email with password

**Files:**
- Modify: `server/auth.mjs` (`emailChangeRoute`)
- Test: `tests/server-auth.test.mjs` (email change section)

**Interfaces:**
- `PUT /api/auth/email` body `{ email, password }`; uses `attemptsLimited`. Answer order per the spec.

- [ ] **Step 1: Write failing tests:**
  - order: no session 401 `not_signed_in`; `text/plain` 415; bad JSON 400 `bad request`; Google-only 409 `google_account`; bad address 400 `bad_email`; wrong password 401 `bad_credentials`; another account's confirmed address 409 `email_taken`.
  - confirmed `a@x`, change to `b@x` → 204; `/me` `email: 'a@x', pendingEmail: 'b@x'`; mails: `confirmation` to `b@x` and `email_change_notice` to `a@x` with `newAddress: 'b@x'`; an earlier unused reset link to `a@x` still works.
  - pending-only `a@x`, change to `b@x` → no notice mail; the old confirmation token → 400 `invalid_token`; an unused reset link mailed to `a@x` → 400 `invalid_token`.
  - change to the confirmed address itself → 204, pending cleared, no mail.
  - change to the current pending address again → 204, old token retired, one new confirmation mail.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Password check reuses `passwordMatches`; all writes after the last `await` in one synchronous step.
- [ ] **Step 4: Run** `npx vitest run` — PASS.
- [ ] **Step 5: Commit** `Change email asks for the password and keeps the old address until the new one is confirmed.`

### Task 7: Client API and copy

**Files:**
- Modify: `src/training/accountApi.ts`, `src/ui/accountText.ts`
- Test: `tests/account-api.test.ts`, `tests/account-text.test.ts`

**Interfaces:**
- `WhoAmIResult` signed-in gains `pendingEmail: string | null` (throws when absent or not string/null).
- `AccountApi.changeEmail(email: string, password: string): Promise<AccountResult>`.
- `AccountApi.confirmEmail(token: string): Promise<ConfirmEmailResult>` with `ConfirmEmailResult = { kind: 'confirmed'; callsign: string; email: string } | { kind: 'refused'; error: string } | { kind: 'offline' }` (410 maps to `refused` with `link_expired`).
- `AccountApi.resendConfirmationByToken(token: string): Promise<void>` and `AccountApi.resendMyConfirmation(): Promise<AccountResult>` (202 → `ok`, callsign null).
- `accountText.ts` exports: `confirmEmailHeading = 'CONFIRM EMAIL'`, `confirmEmailPrompt = 'Confirm this email address for your account.'`, `emailConfirmedText(email, callsign)` → `Email confirmed: ${email} for ${callsign}.`, `linkExpiredResendLabel = 'Send a new link'`, `confirmationRenewedText = 'If the link can still be renewed, a new one is on its way.'`, `registeredText(email)` → `Registered. Confirm your email: a link is on its way to ${email}.`, `emailChangedText(email)` → `Confirm the new address: a link is on its way to ${email}.`, `confirmationSentText = 'A new link is on its way.'`, `unconfirmedEmailText(pending)` → `Email ${pending} is not confirmed`, `resetGoesToText(email, pending)` → `Reset links go to ${email} until ${pending} is confirmed`, `confirmAfterSignInText = 'Signed in. Confirm your email to use password reset.'`, `resendLabel = 'Resend'`; refusal lines `link_expired` "This link has expired.", `no_pending_email` "There is no email waiting for confirmation."; `invalid_token` line gains " Request a new link from Sign in → Forgot password." if its current text is about resets (check the existing line and append there).
- [ ] **Step 1: Write failing tests** for each API call's request (path, method, body) and status mapping, `whoAmI` with and without `pendingEmail`, and each new text function/refusal line.
- [ ] **Step 2: Run** `npx vitest run tests/account-api.test.ts tests/account-text.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Update callers of `changeEmail` and `whoAmI` so `npx tsc --noEmit` passes (UI wiring itself is Task 8).
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit` — PASS / clean.
- [ ] **Step 5: Commit** `Account client reads the pending email and calls the confirmation routes.`

### Task 8: Client screens

**Files:**
- Modify: `src/ui/accountPanels.ts` (new `confirmEmailPanel`, `changeEmailPanel` password field, sign-in follow-up step), `src/ui/panels.ts` (`SettingsAccount`), `src/main.ts` (`?confirm=` handling, Settings wiring, post-sign-in step), `src/training/accountSession.ts` (`confirmTokenFromSearch`)
- Test: `tests/account-session.test.ts`, panel tests where the project already tests panels (follow existing DOM tests in `tests/`)

**Interfaces:**
- `confirmTokenFromSearch(search: string): string | null` (mirror of `resetTokenFromSearch`).
- `confirmEmailPanel({ api, token, onDone }): HTMLElement`.
- `SettingsAccount.passwordAccountEmail` becomes `passwordAccountEmails: () => Promise<{ email: string | null; pendingEmail: string | null } | null>` (null for Google-only or signed out); add `onResendConfirmation: () => Promise<AccountResult>`.
- `changeEmailPanel` options: `currentEmail: string | null`.

- [ ] **Step 1: Write failing tests:** `confirmTokenFromSearch('?confirm=abc')` → `'abc'`, `''` → null; Settings with `{ email: null, pendingEmail: 'op@x' }` shows Change email and `Email op@x is not confirmed · Resend` (Review Focus 5); with both set shows `Reset links go to …`; confirm panel: 200 shows `emailConfirmedText`, 410 shows the Send a new link button, which calls `resendConfirmationByToken` and shows `confirmationRenewedText`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `?confirm=` opens the panel after the intro and is removed from the address, exactly like `?reset=` (`src/main.ts` ~line 973). After a password sign-in (`onSignedIn` path of the password form only), read `whoAmI`; when `pendingEmail !== null && email === null`, show `confirmAfterSignInText` with Resend and Continue before calling `onSignedIn`.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit` — PASS / clean.
- [ ] **Step 5: Commit** `Confirm Email page, Settings confirmation line, and Change email with password.`

### Task 9: Release and browser check

**Files:**
- Modify: `package.json` (1.8.0), `CHANGELOG.md`, `README.md` (account section)

- [ ] **Step 1: Browser check** on localhost:5057 (env per the handoff lessons, `RESEND_API_KEY=off`): register → copy `?confirm=` link from stdout → Confirm → Settings shows no pending line; Change email with password → stdout shows confirmation and notice; reset on a fresh unconfirmed account → link confirms it; an expired link (set `expires_at` in the DB) → Send a new link → new link in stdout.
- [ ] **Step 2: CHANGELOG 1.8.0** entry: emails confirmed by link; 1.7.x emails become unconfirmed and players are prompted; Change email asks for the password; mail caps; new endpoints.
- [ ] **Step 3: Run** `npx vitest run`, `npx tsc --noEmit`, `npx vite build` — all pass.
- [ ] **Step 4: Commit** `Version 1.8.0: an email works only after its owner confirms it.`

### Task 10: Pending email for sign-in and reset lookup; remove the callsign hint

**Files:**
- Modify: `server/auth.mjs` (`signInRoute`, `passwordResetRequestRoute`, `accountNamedBy`; new prepared statement selecting users by `pending_email`), `src/ui/accountText.ts`, `src/ui/accountPanels.ts` (~263), `CHANGELOG.md` (1.8.0 migration bullet)
- Test: `tests/server-auth.test.mjs` (sign-in and reset sections), `tests/account-text.test.ts`

**Interfaces:**
- Spec Routes: `POST /api/auth/sign-in` and `POST /api/auth/password-reset-requests` (spec commit cd5711f).
- Lookup order for an email: confirmed `email` holder; when none, every account whose `pending_email` is that address (stored values are normalized, so compare against `normalizeEmail(input)`). Callsign lookup stays first and unchanged.
- Answers unchanged: sign-in 401 `bad_credentials` for every failure; reset request 202 in every case.

- [ ] **Step 1: Write failing tests (server):**
  - sign-in with a pending-only account's email (entered in different case) and its password → 200 with its callsign; `/me` shows `email: null`, `pendingEmail` set.
  - two accounts pending the same address with different passwords: each password signs in its own account.
  - two accounts pending the same address with the same password → 401 `bad_credentials`.
  - pending address, wrong password → 401 `bad_credentials`.
  - an address confirmed by account A and pending on account B: B's password → 401 `bad_credentials` (confirmed holder only); A's password → 200.
  - Google-only accounts are never candidates (no password).
  - reset request by a pending-only email → 202 and one `reset` mail to that address with `confirmsAddress: true`; completing it confirms the address (replaces Task 5's "request by a pending-only email → 202, no mail").
  - two accounts pending the same address → two reset mails, one per account, each naming its callsign; completing one confirms it for that account and clears the other's pending copy.
  - address confirmed by A and pending on B → one mail, for A only.
  - mail caps still apply per address (the sixth reset mail in 24 h to that address is skipped, answer still 202).
- [ ] **Step 2: Write failing test (client):** remove the `passwordResetBeforeConfirmationHint` assertion; add one that `accountText.ts` no longer exports it (or rely on `tsc` after removing the import).
- [ ] **Step 3: Run** `npx vitest run tests/server-auth.test.mjs tests/account-text.test.ts` — FAIL.
- [ ] **Step 4: Implement.**
  - `accountsNamedBy(usernameOrEmail)` returns an array: `[byCallsign]`, else `[confirmedHolder]`, else all pending holders, else `[]`. Rename/replace `accountNamedBy`; update its doc comment (it now serves sign-in too).
  - Sign-in: filter to accounts with a password hash, run `passwordMatches` for each candidate; exactly one match → session; zero or several → `bad_credentials`. Keep the single-branch comment accurate.
  - Reset request: `issuePasswordReset` for each candidate with a password hash.
  - Delete `passwordResetBeforeConfirmationHint` and its `<p class="account-hint">` and import.
  - CHANGELOG 1.8.0 migration bullet: drop the callsign sentence and the "confirmed addresses only" claim for sign-in/reset; say unconfirmed emails still work for sign-in and Forgot password, and signing in asks to confirm. `email_taken` stays confirmed-only.
- [ ] **Step 5: Run** `npx vitest run`, `npx tsc --noEmit`, `npx vite build` — PASS / clean.
- [ ] **Step 6: Commit** `A pending email works for sign-in and Forgot password; the reset page's callsign hint is gone.`
