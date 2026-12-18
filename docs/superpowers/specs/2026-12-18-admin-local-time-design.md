# Admin local time — design (short)

## Intent
The admin page shows every date and time in the viewing browser's time zone, on a 12-hour clock with AM/PM, and its range buckets start at local midnight / local hours so a "day" bar is a local calendar day.

## Goals
- All admin times render in the browser's local zone, 12-hour AM/PM.
- Range buckets and the "today" tile are aligned to the browser's local day and hours, DST included (23 h / 25 h days).

## Non-goals
- Any change to stored data (timestamps stay UTC epoch milliseconds).
- Any change to game-client endpoints. Only `GET /admin/api/stats` changes.

## Approaches
- A. Browser computes local bucket edges, sends them as UTC times; server counts between them. Not picked: edges are derivable from the zone, so sending them is redundant.
- B. Keep UTC buckets, relabel in the browser. Rejected by the user: day bars would not be local days.
- C. Server sends finer UTC buckets or raw game rows; browser aggregates. Not picked: summing finer buckets double-counts unique IPs and per-player active buckets; raw rows grow with traffic and move all counting into the browser.
- D. **Picked by the user:** the admin page sends its IANA time zone as `?tz=`; the server aligns buckets to that zone.

## Design
- Request: `GET /admin/api/stats?range=<r>&tz=<IANA zone>`, e.g. `tz=America/Los_Angeles`. The page sends `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- Missing or unrecognized `tz`: 400 with an error naming the problem. No fallback to UTC.
- Server bucketing (`server/adminStats.mjs`):
  - Bucket edges are local wall-clock boundaries in `tz`: local hours (1d), local 3-hour marks from midnight — 12, 3, 6 … AM — (3d), local midnights (7d/30d/90d). The window is `count` buckets ending with the bucket that holds `now`.
  - Buckets are not equal length: a day bucket on a DST change is 23 h or 25 h; a 3h bucket spanning the change is 2 h or 4 h.
  - Per-bucket SQL assigns rows by comparing `played_at` against the list of bucket edges (not by dividing by a fixed length), so per-bucket unique IPs and per-player buckets stay correct.
  - "today" covers the current local day in `tz`.
  - Response buckets are `{ start }` (UTC epoch ms). The server no longer sends a text `label`.
- Browser (`src/admin/`): one formatter module owns all admin date/time text. Each function takes an epoch-ms time and an IANA zone; callers pass the browser's zone, tests pass a fixed zone.
  - Clock `2:05 PM`; full `2026-12-18 2:05 PM PST`; month-day `Dec 18`.
  - Call sites: roster titles (`clockText`, `UTC` suffix dropped), "loaded …" header, range captions (`last 24 hours, to 2:05 PM PST`; `Dec 12 → Dec 18`), chart ticks and bar titles (1d `4 PM`, 3d `Dec 17 3 PM`, longer `Dec 17`), players panel tooltip header, player detail times (12-hour), and "today / yesterday / N days ago" counted in local calendar days.

## Tests
TDD. Server tests cover bucket edges for a fixed zone, a spring-forward and a fall-back day, a non-whole-hour offset zone (`Asia/Kolkata`), and the 400 for missing/invalid `tz`. Formatter tests pin the zone explicitly so they do not depend on the machine's zone.

## Left to the builder
Module and function names, how edges are computed with `Intl`, SQL shape for edge-based assignment, tick spacing.
