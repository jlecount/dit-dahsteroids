# HUD redesign and next-letter progress — design

## Intent
During play, the HUD shows only what changes during play, in a form you can read at a glance. On a Koch course, the player can see how close the next letter is without reading text, and gets a message once per level that says exactly what is left.

## Behavior

### HUD layout
- Row 1, live play: `SCORE`, `STREAK`, `MULT`, `LIVES`, then `ACCURACY` at the far right. Every course and mode.
  - `MULT` is its own slot (today it is inside the STREAK text). It shows `×1.0` when there is no multiplier.
  - `ACCURACY` is whole-game first-try accuracy: correct first answers ÷ all first answers, counted the same way as the Koch tally (hinted asteroids excluded; only an asteroid's first answer counts). It shows `—` before the first answer.
- Row 2, settings: `MODE`, `DIFFICULTY`, `WPM`, `COURSE`, and the Settings button.
  - `COURSE` is `KOCH · K M R S` on a Koch course (the current level's pool, which grows as letters unlock), and `CUSTOM` otherwise.
- The phrase "runtime stats" does not appear in the UI.

### Next-letter strip (Koch course only)
- A 5px full-width strip along the bottom edge of the HUD, with a small `NEXT LETTER` tag at its right end. It is hidden on non-Koch courses.
- Fill = the smaller of:
  - time: level seconds ÷ 180 (capped at 1)
  - letters: letters ready ÷ letters in the pool. A letter is ready when it has ≥10 answers and ≥9 of its last 10 right (the unlock rule's per-letter test).
- Green while filling. Gold and pulsing while the level is **close** (below). It resets to empty when a new level starts.

### "Close" and the almost-there message
- A level is **close** when either:
  - **time case:** every letter is ready and the time left until 180 s is ≤30 s; or
  - **letter case:** the time left is ≤30 s (or zero) and exactly one letter is not ready.
- The first time a level becomes close, the almost-there message plays once. It does not play again in that level, even if the level stops being close and becomes close again.
- Message copy:
  - time case: headline `ALMOST THERE!`, sentence `30 more seconds to unlock the next letter` (the actual whole seconds left).
  - letter case, Learning and Send: `SO CLOSE!` / `Get 2 more M right to unlock the next letter`.
  - letter case, Receive: `SO CLOSE!` / `Get 2 more right to unlock the next letter`. The letter is not named.
  - "N more right" = the fewest consecutive correct first answers on that letter that would make it ready. Singular when N is 1 ("1 more").
  - The sentence is fixed when the message fires. It does not count down.
- Look: arcade glow (mockup B / X1). The headline glows gold, overshoots and settles; gold and pink rings burst outward from the centre.
- Timing, about 6 s in total, and the game does not pause:
  - 0–0.9 s: pop at the centre of the field.
  - 0.9–1.3 s: glides to the top edge of the field, and the headline shrinks.
  - 1.3–5.6 s: held at the top for reading on a see-through plate with a thin gold border. The sentence stays full size.
  - 5.6–6.1 s: fades out.
- Pausing freezes the message with the game. A level unlock (level banner) cancels any message still showing.
- It does not play in the demo.

## Approaches
- **Chosen:** `LevelRule` gains `progress(pool, tally, levelSeconds): LevelProgress`, next to `nextPool`, so the Koch rule's thresholds stay in one place. `LevelProgress` holds `fill` (0–1) and `close` (`null`, `{ kind: 'time', secondsLeft }` or `{ kind: 'letter', char, moreRight }`). The engine exposes the current level's progress and records when a level first becomes close, which the renderer reads to draw the message on the canvas, as it does for the level banner. `main.ts` reads progress, accuracy and course for the HUD in `updateHud()`.
- **Rejected:** a separate progress module that re-derives the Koch thresholds. That would put two copies of the unlock rule in different places, and they could drift apart.
- **Rejected:** drawing the message as a DOM element in `#overlay`. `#overlay` holds panels and cards. The level banner and other in-play effects draw on the canvas, so this message does too.

## Tests
- `kochLevelRule().progress`: fill at each limit (time behind, letters behind, both full); not close early; time case at exactly 30 s and at 31 s; letter case with one letter short after time is done and with 30 s left; no close with two letters short; `moreRight` for a letter with fewer than 10 answers, and for one with 10+ answers and an old wrong answer in its window.
- Engine: the close event fires once per level; it fires again in the next level; it never fires with no level rule or in the demo; whole-game first-try accuracy counts hinted and repeat answers correctly.
- Message copy: time case; letter case in Learning, Send and Receive (Receive names no letter); singular "1 more".
- Browser check with Playwright and `?levelSoon`: two HUD rows, the strip fills and turns gold, the message pops, docks at the top and fades, and the strip is hidden on a custom course.

## Builder's calls
- Exact colours, sizes and easing, following mockup B and the S2 strip.
- How the strip's pulse is animated (CSS on the strip element).
- Add `.superpowers/` to `.gitignore`.
