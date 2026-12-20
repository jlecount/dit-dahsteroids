# Email confirmation: an address works only after its owner confirms it

Status: draft 2026-12-19. Builds on [player accounts](2026-12-19-player-accounts-design.md) (1.7.0). Ships as 1.8.0.
[Link Google](2026-12-19-link-google-design.md) moves to 1.9.0.

## Intent

In 1.7.x the server takes any email at registration and at Change email, and uses it at once: it blocks other accounts
from the address, password-reset links go to it, and sign-in accepts it in place of the callsign. Nothing checks that
the person typing it owns it. Anyone can register with someone else's address, hold that address so its owner cannot
register with it, and make the server mail that person.

After this change an address does nothing for an account until a link mailed to it is opened and confirmed. An
unconfirmed address holds nothing: any number of accounts may wait on the same address, and the first to confirm
it takes it.

## Goals

- Registration stores the email as pending and mails a confirmation link. The account plays and signs in as before.
- Opening the link and confirming moves the address to the account's confirmed email.
- A confirmed address belongs to one account. Pending addresses do not block anyone.
- Change email requires the current password. The old confirmed address keeps working until the new one is confirmed,
  and the old address gets a notice of the request.
- A reset request for an account with no confirmed address sends the reset link to its pending address; completing
  the reset also confirms that address.
- An expired confirmation link offers to send a new one.
- Outbound mail has caps that stop the server from being used to mail strangers in bulk, without getting in the way of
  a player who mistypes or loses a mail.
- Accounts from 1.7.x start unconfirmed and are prompted to confirm.
- A pending address works as a sign-in name and for Forgot password, and using it leads to confirming it.

## Non-goals

- More than one confirmed address per account.
- Hiding whether a confirmed address has an account at registration (`email_taken` stays).
- Email for Google-only accounts (they have none today; unchanged).
- Admin views of confirmation state.

## Anti-goals

- Confirming an address by opening the link alone (a GET). Mail scanners open links; the page confirms by POST.
- Unbounded accounts pending one address: sign-in and reset by a pending address check every holder, so at most 5
  accounts hold one address as `pending_email` (rows migrated from 1.7.x had unique emails, so they start within it).
- Treating a pending address as proof of anything: `email_taken` uses confirmed addresses only. Sign-in by a pending
  address still needs the account's password, and a reset found by a pending address mails only addresses the account
  holds (see Routes).
- Mail whose content a requester controls beyond the callsign. Callsigns are limited to letters, digits, `/` and `-`.
- Different answers to a reset request depending on whether an account matched, is confirmed, or is over a mail cap.

## Constraints

- Plain Node `http` and `node:sqlite`, no new dependencies.
- Schema changes are additive (`ALTER TABLE ... ADD COLUMN`, new tables); `users` is not rebuilt. `users.email` keeps
  its `UNIQUE` constraint.
- `RESEND_API_KEY=off` still writes every mail's link to stdout in place of sending.
- Every client-visible refusal code needs a line in `refusalMessages` (`src/ui/accountText.ts`).

## Approach

`users.email` holds only the confirmed address; a new `users.pending_email` holds the address awaiting confirmation.
The existing `UNIQUE` on `email` then means "one account per confirmed address". `pending_email` has no uniqueness,
so several accounts can wait on one address. No table rebuild.

## Design

### Schema (`server/auth.mjs`)

- `users.pending_email TEXT` (nullable, not unique).
- Migration, run once at startup when the column is added: `UPDATE users SET pending_email = email, email = NULL WHERE
  email IS NOT NULL`. Every 1.7.x address becomes pending.
- `email_confirmations (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), address TEXT NOT
  NULL, expires_at INTEGER NOT NULL, used_at INTEGER)`. Lifetime 24 hours.
- `password_resets` gains `address TEXT` (the address the link was mailed to). Rows from 1.7.x have NULL and behave as
  today.
- `sent_mail (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, address TEXT NOT NULL, client_ip TEXT, sent_at INTEGER NOT
  NULL)`: one row per mail the server sends or would send, for the caps. `kind` is `confirmation`, `reset` or
  `email_change_notice`. Rows older than 24 hours may be deleted when new rows are written.

Tokens are 32 random bytes, base64url; only their SHA-256 is stored, as for sessions and resets.

### Mail caps

Checked before every send, counting `sent_mail` rows from the last 24 hours:

| Cap | Limit |
|---|---|
| Confirmation mails to one address | 5 |
| Reset mails to one address | 5 |
| Change notices to one address | 3 |
| Mails of any kind triggered from one client address | 20 |

Per-address caps count each kind separately, so resending confirmations cannot use up a player's reset mails. The
client address is `http.clientIp(req)` on every route that sends mail. A request refused for any reason (for example
409 `email_taken`) sends nothing and records nothing.

Over a cap the mail is not sent and not recorded; the request gets the same answer it would otherwise get. The skip is
logged to stdout (not Sentry). The existing per-minute rate limiters stay in front of every route. Limits are
constants in `auth.mjs`; tests override them through the `auth` option like the rate limits.

### Mail (`server/resendMail.mjs` becomes the account mailer)

One module sends three mails through the same Resend request. Each names the callsign:

- **Confirmation:** "Confirm the email for callsign W1AW" with the link `SITE_URL/?confirm=<token>`, "works for 24
  hours", "If you did not register W1AW, ignore this email."
- **Reset:** as today, naming the callsign. When the account has no confirmed address, adds "Setting a password also
  confirms this email."
- **Email change notice** (to the old confirmed address): "Someone asked to change the email for W1AW to
  `n***@example.com`. Until that address is confirmed, reset links still come here. If this was not you, change your
  password." The new address is masked: first character of the local part, then `***@` and the domain.

The `auth` option's `sendPasswordResetMail` is replaced by `mailer` with one function per mail. Failures are logged
and reported to Sentry, and callers never wait on the send, as today.

### Routes

**`POST /api/auth/register`**: the email goes to `pending_email`. `email_taken` (409) only when another account has it
as its confirmed `email`. 409 `email_pending_limit` when 5 other accounts already hold the address as their
`pending_email`; the count and the insert run in one synchronous step after the password hash. After the insert, a confirmation mail goes out (subject to caps). Answer unchanged
(201 `{ callsign }`).

**`POST /api/auth/email-confirmations`**, body `{ token }`, JSON only, no session needed, shares the reset-completion
rate limiter:

| Condition | Answer |
|---|---|
| Unknown token, or already used | 400 `invalid_token` |
| Token's address is no longer the account's `pending_email` (changed again, or confirmed elsewhere and cleared) | 400 `invalid_token` |
| Expired | 410 `link_expired` |
| Another account has the address as its confirmed `email` | 409 `email_taken` |
| Otherwise | 200 `{ callsign, email }` |

On success, in one synchronous step: set `email = pending_email, pending_email = NULL` on the account; set
`pending_email = NULL` on every other account whose `pending_email` is that address; mark the token used; retire the
account's other unused confirmation tokens and its unused reset tokens that were mailed to a different address.
Sessions are not touched.

**`POST /api/auth/email-confirmations/resend`**, body `{ token }`, no session needed, shares the reset-request rate
limiter. If the token exists, is unused, and its address is still the account's `pending_email`, a new confirmation
mail goes to that address (subject to caps). Always answers 202, so the route does not reveal token state. This is how
an expired link gets a new one without a session.

**`POST /api/auth/email-confirmations/mine`**, no body, session required (401 `not_signed_in`). Sends a confirmation
mail to the account's `pending_email` (caps apply). 409 `no_pending_email` when there is none. Otherwise 202. Used by
Settings.

**`POST /api/auth/password-reset-requests`**: lookup by callsign as today; lookup by email matches confirmed `email`;
with no confirmed holder, every account whose `pending_email` is that address is found, one link each. The link goes to the account's confirmed `email`; if it has none, to its `pending_email`, and the reset row
records that address. Google-only accounts and accounts with neither address get no mail. Same 202 answer in every
case.

**`POST /api/auth/password-resets`**: as today, plus: when the reset row's address equals the account's
`pending_email`, the address is confirmed in the same step, with the same effects as a confirmation (including
clearing other accounts' pending copies). If another account confirmed it meanwhile, the password is still set, the
address is not confirmed, and no error is returned. The rule is only "the row's address equals the account's
`pending_email` at completion"; any other case sets the password and confirms nothing.

**`PUT /api/auth/email`**, body `{ email, password }`: session required, JSON only, shares the sign-in rate limiter.
Order: 401 `not_signed_in`, 415, 429, 400 `bad request`, 409 `google_account`, 400 `bad_email`, 401 `bad_credentials`
(password wrong), 409 `email_taken` (another account's confirmed address), 409 `email_pending_limit` (5 other accounts hold
the address as `pending_email`; the account's own pending copy does not count). If the address equals the account's
confirmed `email`, `pending_email` is cleared and the answer is 204 with no mail. Otherwise `pending_email` is set,
the account's unused confirmation tokens are retired, unused reset tokens mailed to the replaced pending address are
retired, a confirmation mail goes to the new address and a change notice
to the confirmed address (if there is one), and the answer is 204. The confirmed `email` and unused reset links to it
keep working.

**`POST /api/auth/sign-in`**: an email in the username field matches confirmed `email` first. With no confirmed
holder, it matches accounts whose `pending_email` is that address; the account whose password matches is signed in.
When no candidate, or more than one, matches the password, the answer is `bad_credentials`. The client's
post-sign-in step then asks the player to confirm.

**`GET /api/auth/me`**: adds `pendingEmail`. `email` is the confirmed address or null. Signed out: both null.

### Client

- A `?confirm=<token>` address opens a Confirm Email page after the intro, the same way `?reset=` opens the
  new-password page, and the parameter is removed from the address. The page shows the callsign-free line "Confirm
  this email address for your account." and a Confirm button. Results:
  - 200: "Email confirmed: `<email>` for `<callsign>`." and Continue (to the start screen).
  - 410 `link_expired`: "This link has expired." and a Send a new link button (calls resend with the same token),
    then "If the link can still be renewed, a new one is on its way."
  - Other refusals: their `refusalText` line.
- Registration success reads "Registered. Confirm your email: a link is on its way to `<email>`."
- Settings, for a password account, under the callsign line: when `pendingEmail` is set, "Email `<pendingEmail>` is
  not confirmed · Resend". Resend calls `/email-confirmations/mine` and shows "A new link is on its way." When the
  account also has a confirmed `email`, the line reads "Reset links go to `<email>` until `<pendingEmail>` is
  confirmed · Resend".
- Change email page gains a Password field. Success reads "Confirm the new address: a link is on its way to
  `<email>`." `bad_credentials` clears the password field.
- After a password sign-in, the sign-in flow reads `whoAmI`. When `pendingEmail` is set and `email` is null it shows one
  more step before continuing: "Signed in. Confirm your email to use password reset." with Resend link and Continue.
  This is the only place the client needs `pendingEmail` outside Settings; it is not cached in `AccountSessionState`.
- Expired reset links: the new-password page's `invalid_token` text gains "Request a new link from Sign in → Forgot
  password."
- New refusal lines: `link_expired` "This link has expired.", `no_pending_email` "There is no email waiting for
  confirmation.", `email_pending_limit` "This email is waiting for confirmation on too many accounts. Use another email."

### Link Google (1.9.0)

The Link Google spec gains one goal from this work: a mail to the account's confirmed address whenever a Google login
is linked or unlinked. It is built with that feature, not here.

### Tests

Server tests cover: the migration (1.7.x rows become pending; running it again changes nothing); every row of the
confirmation table; the confirmation side effects on other accounts' pending copies; resend's single answer;
`/mine`; reset to a pending address confirming it; reset lookup by a pending email (one link per holder, confirmed holder first); sign-in by a pending email
(password picks the account; none or several matching is `bad_credentials`); Change email's order of answers, its password check, the old address staying confirmed
and the notice going to it; `email_taken` only for confirmed holders; both mail caps (send skipped, same answer). Mail
module tests cover the three mails' wording and the masking. Client tests cover the new `AccountApi` calls, `whoAmI`
parsing of `pendingEmail`, the `?confirm=` parameter, and the new refusal lines. A browser check covers register →
link from stdout → confirm; an expired link → resend; Change email with password; reset on an unconfirmed account.

### Release

Version 1.8.0 in `package.json`, a CHANGELOG entry that says 1.7.x emails become unconfirmed and players are asked to
confirm, and the README's account section updated.

## Calls made without asking

- Caps: per address and per kind (5 confirmations, 5 resets, 3 notices) and 20 mails per client address per 24 hours,
  counted in a `sent_mail` table; over a cap the answer is unchanged and the skip is logged.
- The unconfirmed-email prompt is a step after password sign-in, not a game-over line.
- Change email retires reset links mailed to the pending address it replaces.
- Confirmation links last 24 hours; reset links keep one hour.
- Resend from an expired link uses the token itself, answers 202 always, and needs no session.
- The confirmation page does not show the callsign before the POST, so an unopened link reveals nothing on screen.
- A confirmation does not end sessions.
- `/me` keeps `method` (Link Google removes it).

## Left to the builder

- Markup and copy-constant placement, following `accountPanels.ts` / `accountText.ts`.
- How the migration detects that it has run (column presence is enough).
- Pruning old `sent_mail` rows: when and how.
- Test names and fixtures.
