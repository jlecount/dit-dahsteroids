# HUD Redesign and Next-Letter Progress Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two-row HUD with MULT and ACCURACY slots, a Koch next-letter strip, and a once-per-level "almost there" message drawn on the canvas.

**Architecture:** `LevelRule` gains `progress()` beside `nextPool()`, so the Koch thresholds stay in `src/training/koch.ts`. The engine exposes `levelProgress()`, `firstTryAccuracy`, and `almostThere` (set the first time a level becomes close). Pure modules build the message copy and timeline (`src/render/almostThere.ts`) and the HUD strings (`src/ui/hud.ts`); the renderer and `updateHud()` read them.

**Tech Stack:** TypeScript, Vite, Vitest, Canvas 2D, Playwright (browser check).

**Spec:** `docs/superpowers/specs/2026-12-18-hud-next-letter-design.md`

## Global Constraints

- The strip and the message exist only on a Koch course (engine has a level rule). Never in the demo.
- Receive mode copy never names the letter.
- Message copy (exact): time case `ALMOST THERE!` / `<N> more seconds to unlock the next letter`; letter case `SO CLOSE!` / `Get <N> more <C> right to unlock the next letter` (Learning, Send) or `Get <N> more right to unlock the next letter` (Receive). N = 1 stays "1 more".
- Message timeline (seconds of game time since it fired): pop 0–0.9, glide 0.9–1.3, hold 1.3–5.6, fade 5.6–6.1, then gone.
- "Close" window is 30 s; time threshold is `thresholds.minSeconds` (180 by default). No new copies of 180/10/0.9 outside koch.ts.
- The phrase "runtime stats" does not appear in the UI.
- Anything shown during play must be readable at a glance (user correction; no B/C chip or bar readouts).
- No qualitative adjectives in comments or docs.

## Decisions the spec left open (made here)

- **Time case needs time left > 0.** When every letter is ready and time left is ≤ 0, the level unlocks on the next correct answer; `close` is `null` and `fill` is 1. This avoids a "0 more seconds" message.
- `secondsLeft` = `Math.ceil(minSeconds - levelSeconds)`.
- `minSeconds` of 0 (the `?levelSoon` dev flag) makes the time part of the fill 1.
- `progress()` returns `null` when the pool already holds every Koch character (no next letter). The engine then reports no progress and the strip is hidden.
- The engine stores the game mode with the close event, so a mode change mid-message does not change its text.
- `almostThere` is cleared by a level change and by game over.
- ACCURACY renders as a whole percent (`87%`).

## Review Focus

1. **Answer that both completes the level and would make it close** — no message; the level banner shows. (Task 2: check close after `offerLevelChange`.)
2. **Last Koch character unlocked (40-character pool)** — no strip and no message, no crash. (Task 1, Task 2.)
3. **Mode changed in Settings while the message shows** — text stays as fired. (Task 2: `almostThere.mode`.)
4. **Game over while the message shows** — message gone. (Task 2.)
5. **`?levelSoon` thresholds (`minSeconds: 0`)** — fill has no NaN/Infinity; letter case fires with one letter short. (Task 1.)

---

### Task 1: Koch level progress

**Files:**
- Modify: `.gitignore` (add `.superpowers/`)
- Modify: `src/game/level-rule.ts`
- Modify: `src/training/koch.ts`
- Modify: `tests/koch.test.ts`, `tests/level-rule.test.ts`, `tests/game.test.ts` (three `LevelRule` stubs at ~542, ~621, ~822 gain `progress: () => null`)

**Interfaces:**
- Produces (in `level-rule.ts`):
  ```ts
  export type LevelClose =
    | { kind: 'time'; secondsLeft: number }
    | { kind: 'letter'; char: string; moreRight: number };
  export interface LevelProgress { fill: number; close: LevelClose | null }
  // LevelRule gains:
  progress(pool: readonly string[], tally: AnswerTally, levelSeconds: number): LevelProgress | null;
  // AnswerTally gains:
  recent(char: string, window: number): boolean[]; // last `window` results, oldest first; same window validation as recentAccuracy
  ```

- [ ] **Step 1: Commit the spec and ignore `.superpowers/`**

```bash
git add .gitignore docs/superpowers/specs/2026-12-18-hud-next-letter-design.md docs/superpowers/plans/2026-12-18-hud-next-letter.md
git commit -m "Add the HUD and next-letter progress design and plan."
```

- [ ] **Step 2: Write failing tests**

`tests/level-rule.test.ts`: `recent('K', 3)` after `true,false,true,true` → `[false,true,true]`; unknown char → `[]`; window 0 throws.

`tests/koch.test.ts`, new `describe('kochLevelRule progress')` using the file's existing `tally()` / `all10` helpers. Pool `['K','M']` unless stated:
- time behind: K, M ready, 90 s → `fill` 0.5, `close` null.
- letters behind: K ready, M no answers, 300 s → `fill` 0.5.
- both full: both ready, 180 s → `fill` 1, `close` null (time left 0).
- not close early: both ready, 149 s → `close` null.
- time case at exactly 30 s left: both ready, 150 s → `{ kind: 'time', secondsLeft: 30 }`; at 150.4 s → `secondsLeft` 30.
- 31 s left: both ready, 149 s → null.
- letter case after time is done: K ready, M = 9 × true, 200 s → `{ kind: 'letter', char: 'M', moreRight: 1 }`.
- letter case with 30 s left: K ready, M = 9 × true, 150 s → letter case.
- two letters short: K 9 × true, M 9 × true, 300 s → `close` null.
- `moreRight` with < 10 answers: M = 4 × true → 6.
- `moreRight` with an old wrong answer in the window: M = `[true, false, false, ...7 × true]` (10 answers, 2 wrong in the window) → 2.
- full Koch pool (`KOCH_ORDER`, all ready, 999 s) → `null`.
- `kochLevelRule({ minSeconds: 0, minAnswers: 2, minAccuracy: 0 })`, K ready (2 answers), M 1 answer, 0 s → `fill` 0.5, `close` `{ kind: 'letter', char: 'M', moreRight: 1 }`.

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm vitest run tests/koch.test.ts tests/level-rule.test.ts`
Expected: FAIL (`progress` / `recent` not defined).

- [ ] **Step 4: Implement**

`AnswerTally.recent` as specified. In `kochLevelRule`, extract the existing per-character test into a local `isReady(ch)` used by both `nextPool` and `progress`. `progress`:
- `null` when no `KOCH_ORDER` character is missing from the pool.
- `timeFill = minSeconds === 0 ? 1 : Math.min(1, levelSeconds / minSeconds)`; `letterFill = readyCount / pool.length`; `fill = Math.min(timeFill, letterFill)`.
- `timeLeft = minSeconds - levelSeconds`. Time case: all ready and `0 < timeLeft ≤ 30`. Letter case: `timeLeft ≤ 30` and exactly one not ready.
- `moreRight`: smallest k ≥ 1 such that `answers + k ≥ minAnswers` and the last `minAnswers` of `[...recent(ch, minAnswers), ...k × true]` have accuracy ≥ `minAccuracy`.

Add a `KOCH_CLOSE_SECONDS = 30` export in koch.ts.

- [ ] **Step 5: Run `pnpm test` and `pnpm typecheck`** — Expected: all PASS, no type errors.

- [ ] **Step 6: Commit** — `git commit -m "Koch level rule reports progress toward the next letter."`

---

### Task 2: Engine progress, accuracy and the close event

**Files:**
- Modify: `src/game/engine.ts`
- Test: `tests/game.test.ts` (inside `describe('levels')`, plus a new `describe('first-try accuracy')`)

**Interfaces:**
- Consumes: `LevelRule.progress`, `LevelProgress`, `LevelClose` (Task 1).
- Produces (on `Engine`):
  ```ts
  export interface AlmostThere { close: LevelClose; mode: GameMode; at: number } // `at` = engine.time when fired
  levelProgress(): LevelProgress | null;   // null without a level rule
  almostThere: AlmostThere | null;         // public field
  get firstTryAccuracy(): number | null;   // null before the first counted answer
  ```

- [ ] **Step 1: Write failing tests**

Extend `stubRule` with a settable `s.progress: LevelProgress | null` returned by `progress`. Tests:
- fires once per level: set close `{kind:'time',secondsLeft:30}`, `update(0.1)` → `almostThere.at` equals `e.time` at that update; set close null, update; set close again, update → `at` unchanged.
- fires again in the next level: after `s.ready = true; kill(...)`, `almostThere` is null; `beginLevel()`, set close, update → new `at`.
- an answer that unlocks the level does not fire it: `s.ready = true`, close non-null, `kill` → `almostThere` null and `levelIntro` set.
- no level rule: `levelProgress()` null, `almostThere` null after updates.
- stores the mode at fire time: fire in `learning`, then `setConfig({...cfg, mode:'receive'})` → `almostThere.mode` still `'learning'`.
- game over clears it: fire, then lose the last life → `almostThere` null.
- `firstTryAccuracy`: null at start; miss then kill the same asteroid → 0 (one counted, wrong); kill another → 0.5; a hinted kill does not change it.

- [ ] **Step 2: Run** `pnpm vitest run tests/game.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement**

Private `levelSeconds()` (reused by `offerLevelChange`). Private `checkAlmostThere()` called at the end of the running branch of `update()` and in `submit()` after `offerLevelChange()`; it does nothing during an intro or game over, or when a message already fired this level (a per-level boolean reset in `enterLevel`). `enterLevel` and game over in `loseShip` set `almostThere = null`. Count first-try answers in `tallyAnswer` with two counters.

- [ ] **Step 4: Run `pnpm test` and `pnpm typecheck`** — Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -m "Engine reports level progress, first-try accuracy and when a level is close."`

---

### Task 3: Message copy and timeline

**Files:**
- Create: `src/render/almostThere.ts` (module comment: builds the almost-there message text and its animation timeline; draws nothing)
- Test: `tests/almostThere.test.ts`

**Interfaces:**
- Consumes: `LevelClose` (Task 1), `GameMode` from `src/config.ts`.
- Produces:
  ```ts
  export interface AlmostThereMessage { headline: string; sentence: string }
  export function almostThereMessage(close: LevelClose, mode: GameMode): AlmostThereMessage;
  export type AlmostThereStage = 'pop' | 'glide' | 'hold' | 'fade';
  export const ALMOST_THERE_SECONDS = 6.1;
  /** Stage and 0–1 progress within it at `age` seconds; null before 0 or from 6.1 on. */
  export function almostThereTimeline(age: number): { stage: AlmostThereStage; progress: number } | null;
  ```

- [ ] **Step 1: Write failing tests**
- time: `{kind:'time',secondsLeft:30}`, `'receive'` → `{ headline: 'ALMOST THERE!', sentence: '30 more seconds to unlock the next letter' }`.
- letter, learning: `{kind:'letter',char:'M',moreRight:2}` → `{ headline: 'SO CLOSE!', sentence: 'Get 2 more M right to unlock the next letter' }`; same for `'send'`.
- letter, receive → sentence `'Get 2 more right to unlock the next letter'`; assert `not.toMatch(/\bM\b/)`.
- singular: `moreRight: 1` → `'Get 1 more M right to unlock the next letter'`.
- timeline: `0` → pop 0; `0.45` → pop 0.5; `0.9` → glide 0; `1.3` → hold 0; `5.6` → fade 0; `6.1` → null; `-0.1` → null.

- [ ] **Step 2: Run** `pnpm vitest run tests/almostThere.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** both functions.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add the almost-there message copy and timeline."`

---

### Task 4: Draw the message on the canvas

**Files:**
- Modify: `src/render/renderer.ts` (new private `drawAlmostThere(engine, W, H, clock)`, called after `drawLevelIntro`'s line in `draw()`)

**Interfaces:**
- Consumes: `engine.almostThere`, `engine.time`, `almostThereMessage`, `almostThereTimeline`.

- [ ] **Step 1: Implement** following mockup B / X1 (`.superpowers/brainstorm/47617-1797647314/content/pop-variants-v4.html`):
  - age = `engine.time - almostThere.at`; skip when the timeline is null or `engine.levelIntro` is set.
  - pop: headline at field centre in `t.gold` with glow, scale overshoots past 1 and settles; gold and pink rings expand from centre.
  - glide: block eases to the top edge; headline scales down; sentence stays full size.
  - hold: see-through dark plate behind the text with a 1px gold border.
  - fade: alpha 1 → 0.
  - Use the theme's colours (`t.gold`, `t.fg`, `t.select.halo`); no new theme keys unless pink has no theme colour, then add one to every theme in `theme.ts`.
- [ ] **Step 2: Run `pnpm typecheck` and `pnpm test`** — Expected: PASS.
- [ ] **Step 3: Commit** — `git commit -m "Draw the almost-there message on the field."`

(Visual check is in Task 6.)

---

### Task 5: Two-row HUD and next-letter strip

**Files:**
- Create: `src/ui/hud.ts` (module comment: formats HUD values as text; no DOM access)
- Test: `tests/hud.test.ts`
- Modify: `index.html` `<header id="hud">`, `src/ui/style.css` (`#hud` rules), `src/main.ts` `updateHud()`

**Interfaces:**
- Consumes: `engine.firstTryAccuracy`, `engine.levelProgress()` (Task 2), `isKochPool` from koch.ts.
- Produces:
  ```ts
  export function formatAccuracy(accuracy: number | null): string;   // null → '—', 0.874 → '87%'
  export function formatMultiplier(mult: number): string;            // 1 → '×1.0', 3.25 → '×3.3'
  export function courseLabel(c: Pick<Config, 'pool' | 'kochLength'>): string; // 'KOCH · K M R S' | 'CUSTOM'
  ```

- [ ] **Step 1: Write failing tests** for the three functions with the values above, plus `courseLabel({ pool: ['K','M','X'], kochLength: 3 })` → `'CUSTOM'`.
- [ ] **Step 2: Run** `pnpm vitest run tests/hud.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement `src/ui/hud.ts`.**
- [ ] **Step 4: Restructure the HUD markup**
  - Row 1 (`.hud-row`): `SCORE #score`, `STREAK #streak`, `MULT #mult`, `LIVES #lives`, `ACCURACY #accuracy` (pushed right).
  - Row 2 (`.hud-row`): `MODE #mode`, `DIFFICULTY #difficulty`, `WPM #wpm`, `COURSE #course`, `#settings-btn` (pushed right).
  - Strip: `<div id="next-letter" hidden><div id="next-letter-fill"></div><span>NEXT LETTER</span></div>`, 5px tall, full width, at the bottom edge of `#hud`. Fill uses `transform: scaleX(fill)` from the left; green by default; class `close` makes it gold with a CSS pulse animation.
- [ ] **Step 5: Wire `updateHud()`**: `#streak` shows the streak number only; `#mult` uses `formatMultiplier`; `#accuracy` uses `formatAccuracy(engine?.firstTryAccuracy ?? null)`; `#course` uses `courseLabel(c)`; the strip is hidden when `engine?.levelProgress()` is null, otherwise shown with its fill and `close` class from `progress.close !== null`.
- [ ] **Step 6: Run `pnpm test`, `pnpm typecheck`, `pnpm build`** — Expected: PASS.
- [ ] **Step 7: Commit** — `git commit -m "Two-row HUD with multiplier, accuracy, course and a next-letter strip."`

---

### Task 6: Browser check and changelog

**Files:**
- Modify: `CHANGELOG.md` (new top section `## Unreleased`)

- [ ] **Step 1: Playwright check** against `pnpm dev` with `?levelSoon` on a Koch course (Learning mode), saving screenshots to the scratchpad:
  - two HUD rows; ACCURACY `—` before the first answer.
  - after one correct answer per letter except one, the strip turns gold and the message pops at the centre, docks at the top by ~1.3 s, and is gone by ~6.1 s.
  - the level banner replaces the message when the level unlocks.
  - Receive mode: the message names no letter.
  - on a Custom course the strip is hidden and COURSE reads `CUSTOM`.
- [ ] **Step 2: Changelog lines** (factual, one per change): HUD rows and slots; ACCURACY definition; NEXT LETTER strip; almost-there message.
- [ ] **Step 3: Commit** — `git commit -m "Changelog for the HUD redesign and next-letter progress."`
