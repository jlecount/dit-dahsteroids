# Link Google: add Google sign-in to a password account

Status: draft 2026-12-19. Builds on [player accounts](2026-12-19-player-accounts-design.md) (1.7.0). Ships as 1.8.0.

## Intent

In 1.7.0 every account has exactly one sign-in method: a password or a Google login. A player who registered with a
password and later presses "Sign in with Google" gets "No account uses this Google login" and is offered a new
callsign. Linking lets a signed-in password account attach a Google login, so Google sign-in on any device opens that
same callsign.

## Goals

- A signed-in password account can link one Google login, after re-entering its password.
- After linking, Google sign-in opens the account; the password and email reset keep working.
- A linked account can unlink its Google login and then link a different one.
- Settings shows which sign-in methods the account has; the admin Players panel does too.

## Non-goals

- A Google-only account adding a password (and email).
- Offering "sign in with your password and link" from the sign-in screen's no-account step.
- Merging two existing accounts (for example a password callsign and a Google-only callsign of the same player).
- Changing the email or the callsign of an account. Handled by hand in the database if it comes up.

## Anti-goals

- Matching or linking accounts by email. Registration emails are not verified, so a match by email would let anyone
  take over an account. The server never compares a Google login's email with an account's email.
- Letting a signed-in browser link a Google login without the account's password. A session lasts a long time; on a
  shared computer, anyone at the signed-in browser could otherwise attach their own Google login and keep access.
- Changing how the Google sign-in route (`POST /api/auth/google`) behaves. It keeps working without a session.

## Constraints

- Server: plain Node `http` and `node:sqlite`, no new dependencies. `users.google_sub` already exists and is `UNIQUE`.
- Google credentials are checked by the existing `verifyGoogleIdToken`; failures map to the same 401 / 503 answers
  as the sign-in route.
- Every client-visible refusal code needs a line in `refusalMessages` (`src/ui/accountText.ts`); `refusalText`
  throws on unknown codes.
- No schema migration: linking writes `google_sub` on an existing row.

## Approaches

- **A. A separate link route and page (chosen).** `POST /api/auth/google/link` and `DELETE /api/auth/google/link`
  require a session. Settings opens a Link Google page. Sign-in and linking stay separate, so the unauthenticated
  sign-in route cannot change an account.
- **B. A `link` intent on `POST /api/auth/google`.** Less new code, but that route would sometimes require a session
  and sometimes not, and its error answers would mix sign-in and link failures. Rejected.

## Design

### Server (`server/auth.mjs`)

`POST /api/auth/google/link`, body `{ credential, password }`, JSON only, shares the sign-in rate-limit budget
(`attemptsLimited`, per client address), because it checks a password. Checks run in this order. The session check
comes first, so a request without a session does not use up the budget:

| Condition | Answer |
|---|---|
| No session | 401 `not_signed_in` |
| Body not declared as JSON | 415 `unsupported media type` |
| Over the rate limit | 429 `rate limited` |
| Bad JSON, or `credential` / `password` not a string | 400 `bad request` |
| Account has no password (Google-only) | 409 `google_account` |
| Account already has a Google login | 409 `google_already_linked` |
| Password does not match | 401 `bad_credentials` |
| Credential rejected | 401 `bad_google_token` |
| Verifier failed for another reason | 503 `google_unavailable` (logged and reported, as in the sign-in route) |
| The Google login belongs to another account | 409 `google_in_use` |
| Otherwise | writes `google_sub`, answers 204 |

The "belongs to another account" check, a re-read of the account's own `google_sub` (a parallel link may have
finished during the awaits; answer `google_already_linked`), and the write run in one synchronous step after the last
`await`, so no other request can claim the same Google login between them (same pattern as registration). The `UNIQUE` constraint
backs this up.

`DELETE /api/auth/google/link`, no body. No session: 401 `not_signed_in`. Account has no password: 409
`google_account` (unlinking would lock it out). No Google login linked: 409 `google_not_linked`. Otherwise clears
`google_sub` and answers 204. No password is asked: unlinking only removes access.

Neither route ends sessions or changes the email.

The session query (`findSessionAccount`) also selects `google_sub`, so `/me` and the two routes read it. The re-read
after the awaits in the link route uses a separate statement that reads the account's `google_sub` by id.

`GET /api/auth/me` for a signed-in account answers `{ callsign, hasPassword, googleLinked, email }` in place of
`{ callsign, method, email }`. Signed out: `{ callsign: null, hasPassword: null, googleLinked: null, email: null }`.
`hasPassword` is `password_hash !== null`; `googleLinked` is `google_sub !== null`. `method` is dropped: it has no
single value once an account has both methods. A browser tab still running the 1.7.0 bundle fails its session read
(logged, treated as offline, as any failed read is today) until it reloads. The 409 `google_account` on
`PUT /api/auth/email` keeps its meaning (account has no password).

### Client

- `AccountApi.whoAmI` returns `{ kind: 'signed-in', callsign, hasPassword, googleLinked, email }`, and throws on a
  response missing either boolean. The two callers that test `method === 'password'` (`openChangeEmail`,
  `settingsAccount.passwordAccountEmail` in `src/main.ts`) test `hasPassword`.
- `AccountApi.linkGoogle(credential, password)` and `AccountApi.unlinkGoogle()` return `AccountResult` like the other
  writes.
- Settings shows Link Google when `hasPassword && !googleLinked`, and Unlink Google when `hasPassword && googleLinked`.
  It does not depend on the email. The line under the callsign reads
  `Signed in as DAVE · Sign out · Change email · Link Google` for a password account without Google, and
  `… · Change email · Unlink Google` for a linked one. Google-only accounts show neither link action, as today.
  Settings learns the state from the same session read it already uses for Change email.
- **Link Google page** (`linkGooglePanel` in `src/ui/accountPanels.ts`, opened like Change email, Back returns to
  Settings):

  ```
  LINK GOOGLE
  Enter your password, then choose your Google account.
  Password [__________]
  [ Sign in with Google ]
  [Back]
  <status line>
  ```

  The Google button is the existing `renderGoogleButton`. Pressing it with an empty password field shows a message
  and sends nothing. On success the page shows `Google linked. You can now sign in with Google.` and a Continue
  button back to Settings. Refusals show their `refusalText` line; the password field keeps its value except after
  `bad_credentials`, where it is cleared. If the Google script cannot load, the page shows `googleUnavailableText`.
- **Unlink Google** asks `confirm('Unlink Google? You will sign in with your password only.')`, sends the request,
  and reopens Settings; a failure shows its line in Settings' error line.
- New refusal lines: `google_already_linked` "This account already has a Google login. Unlink it first.",
  `google_in_use` "That Google login already has its own account.", `google_not_linked` "No Google login is linked."

### Admin

Each player row keeps its `registered` boolean and gains `signInMethods`: `null` for an unregistered name, else
`'password'`, `'google'` or `'password+google'`. The query in `playerRows` (`server/adminStats.mjs`) reads
`password_hash` and `google_sub` along with `username`. The panel's registered tag (`src/admin/playersPanel.ts`)
shows the methods (for example `registered · password + google`). The "N registered" heading and the registered KPI
are unchanged. Existing admin tests keep passing; new ones cover the methods value.

### Tests

Server tests in `tests/server-auth.test.mjs` cover every row of the link table, unlink's four answers, the `/me` shape,
and that a linked account then signs in through `POST /api/auth/google` with `intent: 'sign-in'`. Client tests cover
`whoAmI` parsing and the new `AccountApi` calls (`tests/account-api.test.ts`) and the new refusal lines
(`tests/account-text.test.ts`). A browser check covers link, sign out, Google sign-in back into the same callsign, and
unlink. Google is faked in the browser check the same way the 1.7.0 checks did.

### Release

Version 1.8.0 in `package.json`, with the README's account section noting that a password account can link Google
from Settings.

## Calls made without asking

- Unlink asks no password: it only removes access.
- `method` on `/me` is dropped, not kept for one release.
- The link route checks the session before the rate limit, and shares the sign-in budget.
- Admin keeps `registered` and adds `signInMethods`; counts are unchanged.

## Left to the builder

- Where the Link Google page's markup and copy constants live, following the existing `accountPanels.ts` /
  `accountText.ts` split.
- The admin panel's exact label and placement of the methods text.
- Test names and fixtures.
