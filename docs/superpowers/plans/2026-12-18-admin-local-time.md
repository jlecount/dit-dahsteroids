# Admin Local Time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The admin page shows every time in the browser's zone on a 12-hour clock, and its range buckets and "today" tile follow that zone's days and hours.

**Architecture:** The page sends its IANA zone as `?tz=` on `GET /admin/api/stats`. A new server module computes local wall-clock bucket starts in that zone; the stats SQL assigns rows to buckets by comparing against those starts. The server returns bucket starts only (UTC epoch ms); one new browser module formats every admin time in the browser's zone.

**Tech Stack:** Node (`node:sqlite`, `Intl`), TypeScript, Vite, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-admin-local-time-design.md`

## Global Constraints

- Run tools with `PATH=/opt/homebrew/bin:$PATH` (Node ≥ 22 for `node:sqlite`). Tests: `npx vitest run`; types: `npx tsc --noEmit`.
- Stored data does not change; timestamps stay UTC epoch milliseconds.
- Only `GET /admin/api/stats` changes on the server. Game-client endpoints are untouched.
- Missing, empty, repeated or unrecognized `tz` → HTTP 400 `{ "error": "bad tz" }`. No fallback zone.
- Text formats (en-US, 12-hour): clock `2:05 PM`; hour `2 PM`; full `2026-12-18 2:05 PM PST`; month-day `Dec 18`; month-day-hour `Dec 17 3 PM`.
- Tests pin the zone explicitly; none depends on the machine's zone.
- Comments and docs: factual, no qualitative adjectives. Commit author `jlecount@gmail.com`, no Co-Authored-By lines.

## Review Focus

1. A zone with a non-whole-hour offset (`Asia/Kolkata`, +5:30): hour buckets start on the half hour UTC; labels read whole local hours. Test in Task 1.
2. Fall-back day for 1d: 24 buckets exactly one real hour apart; two buckets both label `1 AM`. Test in Task 1 (server) and Task 2 (`hourText` of both instants).
3. A game played exactly at a local midnight edge counts in the new day, one ms before counts in the old day. Test in Task 1 (HTTP).
4. Last-seen just before local midnight vs now just after reads `yesterday`, even though both are the same UTC day. Test in Task 2.
5. A `tz` the server's ICU rejects (`Mars/Olympus`) and a legal-looking but empty value both give 400 rather than UTC data. Test in Task 1.

---

## File Structure

- Create `server/localBuckets.mjs` — responsibility: local wall-clock bucket starts for a range in an IANA zone, and zone validation. No database access.
- Modify `server/adminStats.mjs` — use `localBuckets`; edge-based bucket SQL; "today" as the local day; `adminStats` takes `timeZone`; drop `label`.
- Modify `server/app.mjs` — parse and validate `tz`, pass it through.
- Create `src/admin/localTime.ts` — responsibility: all admin date/time text in a given zone, local calendar-day distance, and `BROWSER_TIME_ZONE`.
- Modify `src/admin/statsTypes.ts`, `charts.ts`, `range.ts`, `players.ts`, `playersPanel.ts`, `main.ts` — call sites.
- Tests: create `tests/server-local-buckets.test.mjs`, `tests/admin-local-time.test.ts`; modify `tests/admin.test.mjs`, `tests/admin-charts.test.ts`, `tests/admin-range.test.ts`, `tests/admin-players.test.ts`.

---

### Task 1: Server buckets and "today" in the request's zone

**Files:**
- Create: `server/localBuckets.mjs`, `tests/server-local-buckets.test.mjs`
- Modify: `server/adminStats.mjs` (`STATS_RANGES`, `rangeBuckets`, `series`, `playerRows`, `adminStats`), `server/app.mjs:463-468` and `adminStatsResponse`
- Test: `tests/admin.test.mjs` (the `getStats` helper and the range/today tests near lines 258-345)

**Interfaces:**
- Produces:
  - `isTimeZone(timeZone: string): boolean` — true when `new Intl.DateTimeFormat('en-US', { timeZone })` does not throw and `timeZone !== ''`.
  - `localBucketStarts(bucket: 'hour' | '3h' | 'day', count: number, now: number, timeZone: string): { starts: number[], end: number }` — `count` starts oldest first; the last bucket contains `now`; `end` is the start of the bucket after the last.
  - `adminStats(db, { now, abandonedAfterMs, range, timeZone })`; response `buckets: { start: number }[]` (no `label`).
  - `GET /admin/api/stats?range=<r>&tz=<zone>`.

Algorithm for `localBucketStarts` (not determined by the tests alone):
- Read `now`'s wall-clock fields in `timeZone` with `Intl.DateTimeFormat(...).formatToParts` (`hourCycle: 'h23'`).
- `hour`: the last start is `now` floored to the local hour (`now − (minute·60 000 + second·1000 + ms)`); earlier starts step back exactly 3 600 000 ms. Real hours, so a fall-back day repeats a local hour and a spring-forward day skips one.
- `3h` and `day`: the last start is the local wall time floored to the 3-hour mark from midnight (or to midnight); earlier starts step the wall clock back 3 hours (or 1 calendar day) using `Date.UTC` arithmetic on wall fields, and each wall time is converted to UTC. `end` is the next wall mark converted the same way.
- Wall → UTC: `guess = wallAsUtc − offset(wallAsUtc)`, then `guess = wallAsUtc − offset(guess)`; `offset(t)` is `t`'s wall fields as `Date.UTC(...) − t`. A wall time in a spring-forward gap resolves to the instant after the gap; an ambiguous wall time resolves to the earlier instant.

- [ ] **Step 1: Write failing unit tests in `tests/server-local-buckets.test.mjs`**

```js
const H = 3_600_000;
it('day buckets end with the local day holding now', () => {
  const { starts, end } = localBucketStarts('day', 7, Date.UTC(2026, 11, 18, 22, 41), 'America/Los_Angeles');
  expect(starts[6]).toBe(Date.UTC(2026, 11, 18, 8));
  expect(starts[0]).toBe(Date.UTC(2026, 11, 12, 8));
  expect(end).toBe(Date.UTC(2026, 11, 19, 8));
});
it('a spring-forward day is 23 hours and a fall-back day is 25', () => {
  const spring = localBucketStarts('day', 2, Date.UTC(2026, 2, 9, 20), 'America/Los_Angeles').starts;
  expect(spring[1] - spring[0]).toBe(23 * H);
  const fall = localBucketStarts('day', 2, Date.UTC(2026, 10, 2, 20), 'America/Los_Angeles').starts;
  expect(fall[1] - fall[0]).toBe(25 * H);
});
it('hour buckets in a half-hour zone start on the local hour', () => {
  const { starts, end } = localBucketStarts('hour', 24, Date.UTC(2026, 11, 18, 10, 10), 'Asia/Kolkata');
  expect(starts[23]).toBe(Date.UTC(2026, 11, 18, 9, 30));
  expect(end).toBe(Date.UTC(2026, 11, 18, 10, 30));
  expect(starts.every((s, i) => i === 0 || s - starts[i - 1] === H)).toBe(true);
});
it('hour buckets across fall-back are real hours', () => {
  const { starts } = localBucketStarts('hour', 24, Date.UTC(2026, 10, 1, 20, 30), 'America/Los_Angeles');
  expect(starts.every((s, i) => i === 0 || s - starts[i - 1] === H)).toBe(true);
});
it('3h buckets start at local 3-hour marks; the one over spring-forward is 2 hours', () => {
  const { starts } = localBucketStarts('3h', 24, Date.UTC(2026, 11, 18, 22, 41), 'America/Los_Angeles');
  expect(starts[23]).toBe(Date.UTC(2026, 11, 18, 20)); // 12:00 PM PST
  const spring = localBucketStarts('3h', 24, Date.UTC(2026, 2, 8, 12), 'America/Los_Angeles').starts;
  const midnight = spring.indexOf(Date.UTC(2026, 2, 8, 8));
  expect(spring[midnight + 1] - spring[midnight]).toBe(2 * H);
});
it('isTimeZone accepts IANA names and rejects others', () => {
  expect(isTimeZone('America/Los_Angeles')).toBe(true);
  expect(isTimeZone('UTC')).toBe(true);
  expect(isTimeZone('Mars/Olympus')).toBe(false);
  expect(isTimeZone('')).toBe(false);
});
```

- [ ] **Step 2: Update `tests/admin.test.mjs` (HTTP)**
  - `getStats(base, range, tz = 'UTC')` appends `tz` to every request; existing assertions on `label` are removed (bucket count, size and "last contains now" stay, under `tz=UTC`).
  - Add: `it.each(['', '?range=7d', '?range=7d&tz=', '?range=7d&tz=Mars%2FOlympus', '?range=7d&tz=UTC&tz=UTC'])('rejects %s with 400 bad tz')` → status 400, body `{ error: 'bad tz' }`. (Bad `range` still wins with `bad range` when both are bad.)
  - Add: with `tz=America/Los_Angeles` and `range=7d`, a game at `starts[6]` (local midnight) counts in bucket 6 and a game at `starts[6] − 1` counts in bucket 5 of `gamesPerBucket.started`.
  - Replace "today counts the current UTC day" with "today counts the current local day": seed games at today's local midnight in `America/Los_Angeles` (included) and one ms before it (excluded); `today.started` is 1 for both `1d` and `90d`.

- [ ] **Step 3: Run and see them fail**

Run: `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/server-local-buckets.test.mjs tests/admin.test.mjs`
Expected: FAIL (module not found; 200 where 400 expected).

- [ ] **Step 4: Implement**
  - `server/localBuckets.mjs` per the Interfaces and algorithm above.
  - `STATS_RANGES` entries keep `bucket` and `count`; `bucketMs` is removed. The `STATS_RANGES` doc comment says buckets follow the request zone's wall clock.
  - Bucket SQL in `adminStats` and `playerRows`: a CTE of `(i, s, e)` rows built from `starts`/`end` (`WITH bucket_edges(i, s, e) AS (VALUES (?, ?, ?), …)`), joined with `played_at >= s AND played_at < e`, grouping on `i`. Window is `[starts[0], end)`.
  - `today`: `localBucketStarts('day', 1, now, timeZone)` gives `[start]` and `end`.
  - `app.mjs`: `tz` read with `getAll`; exactly one value and `isTimeZone` true, else 400 `bad tz`; `adminStatsResponse(range, timeZone)`.

- [ ] **Step 5: Run tests**

Run: `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/server-local-buckets.test.mjs tests/admin.test.mjs tests/server.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit** — `git commit -m "Admin stats buckets and today follow the request's time zone."`

---

### Task 2: Browser time formatter

**Files:**
- Create: `src/admin/localTime.ts`, `tests/admin-local-time.test.ts`

**Interfaces:**
- Produces (all `(time: number, timeZone: string) => string` unless noted):
  - `clockText` → `2:05 PM`
  - `hourText` → `2 PM`
  - `dateTimeText` → `2026-12-18 2:05 PM PST`
  - `monthDayText` → `Dec 18`
  - `monthDayHourText` → `Dec 17 3 PM`
  - `dateText` → `2026-12-18`
  - `zoneAbbreviationText` → `PST`
  - `localDaysBetween(earlier: number, later: number, timeZone: string): number` — difference of local calendar dates (not elapsed time ÷ 24 h).
  - `BROWSER_TIME_ZONE: string` = `Intl.DateTimeFormat().resolvedOptions().timeZone`.

- [ ] **Step 1: Write failing tests**

```ts
const LA = 'America/Los_Angeles';
const t = Date.UTC(2026, 11, 18, 22, 5); // 2:05 PM PST
expect(clockText(t, LA)).toBe('2:05 PM');
expect(clockText(Date.UTC(2026, 11, 18, 8, 0), LA)).toBe('12:00 AM');
expect(hourText(t, LA)).toBe('2 PM');
expect(hourText(Date.UTC(2026, 11, 18, 9, 30), 'Asia/Kolkata')).toBe('3 PM');
expect(dateTimeText(t, LA)).toBe('2026-12-18 2:05 PM PST');
expect(dateTimeText(Date.UTC(2026, 0, 5, 3, 7), 'UTC')).toBe('2026-01-05 3:07 AM UTC');
expect(monthDayText(t, LA)).toBe('Dec 18');
expect(monthDayHourText(Date.UTC(2026, 11, 17, 23), LA)).toBe('Dec 17 3 PM');
expect(dateText(Date.UTC(2026, 11, 18, 7, 59), LA)).toBe('2026-12-17');
expect(zoneAbbreviationText(t, LA)).toBe('PST');
// both instants of the repeated 1 AM on fall-back day
expect(hourText(Date.UTC(2026, 10, 1, 8), LA)).toBe('1 AM');
expect(hourText(Date.UTC(2026, 10, 1, 9), LA)).toBe('1 AM');
// 11:59 PM Dec 17 vs 12:01 AM Dec 18 local, same UTC day
expect(localDaysBetween(Date.UTC(2026, 11, 18, 7, 59), Date.UTC(2026, 11, 18, 8, 1), LA)).toBe(1);
// across a 25 h day
expect(localDaysBetween(Date.UTC(2026, 10, 1, 7, 30), Date.UTC(2026, 10, 2, 8, 30), LA)).toBe(1);
```

- [ ] **Step 2: Run, see FAIL** — `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/admin-local-time.test.ts`
- [ ] **Step 3: Implement** with `Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h12', … }).formatToParts`, assembling parts so output does not depend on ICU punctuation (e.g. narrow no-break spaces before `PM` are replaced by a plain space). `localDaysBetween` compares `Date.UTC(y, m, d)` of each instant's local date.
- [ ] **Step 4: Run, see PASS.**
- [ ] **Step 5: Commit** — `git commit -m "Add the admin local time formatter."`

---

### Task 3: Admin page shows local times and sends its zone

**Files:**
- Modify: `src/admin/statsTypes.ts` (`StatsBucket` = `{ start: number }`), `src/admin/charts.ts` (`bucketTickLabel`, `bucketTicks`, `clockText` removed in favour of `localTime.clockText`, segment/marker titles, `sessionBarSvg`), `src/admin/range.ts` (`rangeWindowText`), `src/admin/players.ts` (`lastSeenText`, `utcDateText` and `localTimeText` removed, `playerDetailText`), `src/admin/playersPanel.ts`, `src/admin/main.ts`
- Test: `tests/admin-charts.test.ts`, `tests/admin-range.test.ts`, `tests/admin-players.test.ts`

**Interfaces:**
- Consumes: Task 2's formatter; Task 1's `?tz=` and `{ start }` buckets.
- Produces (new signatures; each gains a trailing `timeZone: string`):
  - `bucketTicks(range, buckets, timeZone)` — tick text: 1d `hourText`, 3d `monthDayHourText`, longer `monthDayText`.
  - `bucketTitleText(range: StatsRange, start: number, timeZone: string): string` in `charts.ts` — 1d/3d `monthDayHourText`, longer `monthDayText`. Used for bar titles and the players tooltip header.
  - `sessionBarSvg(game, start, end, timeZone)` — titles `paused 2:05 PM–now`, `playing 1:50 PM–2:05 PM`, `finished 2:05 PM`, `no chunk since 2:05 PM — abandoned` (no `UTC`).
  - `rangeWindowText(range, buckets, now, timeZone)` — `last 24 hours, to 2:41 PM PST` (`clockText` plus `zoneAbbreviationText`); day ranges `Dec 12 → Dec 18`.
  - `lastSeenText(lastSeen, now, timeZone)` — `localDaysBetween`, clamped at 0, worded today / yesterday / N days ago.
  - `playerDetailText(player, range, timeZone)` — `Last game: 2026-12-17 8:42 AM PST` via `dateTimeText`.

- [ ] **Step 1: Update tests to the new signatures and text** (zone `America/Los_Angeles`):
  - charts: 1d ticks read `'6 PM'`-style hours from bucket starts; 3d `'Dec 14 1 PM'`; 30d last tick `'Dec 16'`; `sessionBarSvg(..., LA)` titles contain `2:05 PM` and no `UTC`. The test bucket helper builds `{ start }` only.
  - range: `rangeWindowText('1d', [], Date.UTC(2026, 11, 16, 22, 41), LA)` → `'last 24 hours, to 2:41 PM PST'`; `'7d'` with starts at local midnights of Dec 10 and Dec 16 → `'Dec 10 → Dec 16'`.
  - players: `lastSeenText(Date.UTC(2026, 11, 18, 7, 59), Date.UTC(2026, 11, 18, 8, 1), LA)` → `'yesterday'`; a last-seen later than now → `'today'`; `playerDetailText(..., LA)` contains `Last game: 2026-12-17 8:42 AM PST`. Remove the `utcDateText` and `localTimeText` tests (covered by Task 2).
- [ ] **Step 2: Run, see FAIL** — `PATH=/opt/homebrew/bin:$PATH npx vitest run tests/admin-charts.test.ts tests/admin-range.test.ts tests/admin-players.test.ts`
- [ ] **Step 3: Implement** the signatures above, then wire `main.ts` and `playersPanel.ts`:
  - fetch `/admin/api/stats?range=…&tz=${encodeURIComponent(BROWSER_TIME_ZONE)}`;
  - bar labels `buckets.map((b) => bucketTitleText(range, b.start, BROWSER_TIME_ZONE))`;
  - `loaded …` and maintenance `since …` via `dateTimeText` (delete `utcMinute`);
  - players tooltip header via `bucketTitleText`; first-seen column via `dateText`; `BROWSER_TIME_ZONE` imported from `localTime.ts` (delete the local constant in `playersPanel.ts`).
- [ ] **Step 4: Verify** — `PATH=/opt/homebrew/bin:$PATH npx vitest run && npx tsc --noEmit && npx vite build`; expected all PASS, no type errors. `grep -rn "UTC\|toISOString" src/admin` returns nothing that renders text.
- [ ] **Step 5: Headless check** — seed a scratch DB (`seed.mjs <db>` in the scratchpad), run `SENTRY_DSN=off DB_PATH=<scratch>.db PORT=8093 node server/index.mjs`, screenshot `/admin?range=7d` and `?range=1d` with the browser zone set to `America/Los_Angeles`; ticks, captions, roster titles and header read local 12-hour times. Kill only that server's pid.
- [ ] **Step 6: Commit** — `git commit -m "Admin page shows times in the browser's zone on a 12-hour clock."`

---

### Task 4: Release notes

**Files:** `CHANGELOG.md`, `RELEASE_NOTES.md` if present.

- [ ] Add under the unreleased version (1.4.0 unless the user says otherwise): admin times shown in the browser's zone, 12-hour; range buckets and "today" follow the browser's local days; `/admin/api/stats` now requires `tz`.
- [ ] Commit — `git commit -m "Changelog for admin local time."`
