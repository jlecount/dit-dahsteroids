# What's New: player-facing feature highlights

## Intent

`CHANGELOG.md` records every change in technical terms. Players need a separate, short list of the features the author wants them to try. The title screen tells a returning player when that list has entries they have not seen, and the list links each feature to the place in the game that explains it.

The purpose is engagement: the list promotes chosen features. It is not a release history.

## Goals

- A second log file, `PLAYER_NEWS.md`, written for players and edited by hand. It holds only features the author chooses to promote. Most releases add no entry.
- A title-screen item that pulses slowly when there are unseen entries and reads `NEW FEATURES SINCE YOU LAST PLAYED`, or, for a first-time visitor, `WHAT'S NEW IN THE GAME`.
- A What's New screen that states how many entries are new since the player's last visit and shows one entry per card, oldest first, with Previous and Next controls. Unseen entries are tagged NEW.
- Each entry can link to a How to Play section with "More details here".
- The screens match the game's colors, font and panel style, with animation: the game's bonus characters drift across behind the list.

## Non-goals

- No server involvement. What a player has seen is stored per browser.
- No sync of the seen state across computers. A player on two computers sees the same news on each.
- No generation from `CHANGELOG.md`. The two files are independent.

## Anti-goals

- Technical wording in the player log (endpoints, schema, configuration).
- An entry for every release.
- A broken "More details" link reaching players. A malformed entry or an unknown link target fails the build.
- Animation that hides or competes with the text. The card stays still, and the motion is behind it.

## The player log file

`PLAYER_NEWS.md` at the repository root, next to `CHANGELOG.md`. Oldest entry first; a new entry is appended at the bottom. Format:

```markdown
# Player news

## 1.7.0 · 2026-12-19
### Feature: Claim your callsign
Registering your callsign makes it yours alone, and it follows you to any computer you play on.
More details: how-to-play#registering-your-callsign
```

- `## <version> · <date>`: the version the feature shipped in (semver, as in `package.json`) and the date (YYYY-MM-DD).
- `### Feature: <title>`: the heading the player sees.
- One or more lines of copy.
- Optional last line `More details: how-to-play#<section-id>`. At launch the only link kind is a How to Play section.

The file is imported into the bundle at build time (Vite `?raw` import) and parsed by a small reader module. The reader throws on any malformed entry: missing version, missing or malformed date, missing title, empty copy, an unknown link kind, or entries out of order (versions must increase from top to bottom). A test parses the real `PLAYER_NEWS.md` and checks that every link names an existing How to Play section id, so `pnpm test` fails before a bad entry ships.

### Entries at launch

One entry: **Claim your callsign** (1.7.0, 2026-12-19), with the copy shown above. The wording uses "callsign", the term the game uses everywhere.

## Seen state

- localStorage key `dit-dahsteroids.player-news-seen.v1` holds the version of the newest entry the player has seen.
- **Unseen entries:** entries whose version is greater than the stored version (semver comparison).
- **Opening What's New** stores the newest entry's version. The title item stops pulsing. Starting a game without opening the list does not mark anything seen.
- **New players:** finishing or skipping setup (the places that call `markOnboarded()`) stores the newest entry's version, so a new player starts with nothing new.
- **Players onboarded before this ships** (`isOnboarded()` is true, and no stored version) are treated as having seen `1.5.0`. On their first visit, every entry from 1.6.0 on shows as NEW.
- An entry added later with a version at or below a player's stored version never shows as NEW to that player. New entries use the version they ship in, so this only affects backfilled entries.

## Title screen

The splash (`splashPanel` in `src/ui/panels.ts`) gains an item between the scores block and `HIT ANY KEY TO START`:

- **With unseen entries:** `★ NEW FEATURES SINCE YOU LAST PLAYED ★`, gold text in a gold border, fading between dim and full brightness over about 2.4 s with a gold glow (mockup option A). This is slower and softer than the 1 s step blink of `HIT ANY KEY TO START`, so the two do not look alike.
- **First-time visitor** (has not finished setup, no stored version): the same pulsing item, reading `★ WHAT'S NEW IN THE GAME ★`. Opening What's New stores the newest version, so it becomes the plain link afterwards.
- **Otherwise, with no unseen entries:** a plain `What's new` link with the other title links.
- Under `prefers-reduced-motion: reduce` the pulse is off and the item shows at full brightness, as the existing `.blink` rule does.
- The item opens What's New. Any other key on the title screen still starts the game. It is reachable the same way the How to play and Settings links are.

## What's New screen

A panel in the game's card style: `--panel` background, `--edge` border, gold `WHAT'S NEW` heading.

The card is sized for reading, larger than the How to Play pages:

- Width `min(720px, 90%)`, padding about 36px by 48px.
- Heading 30px, centered, letter-spaced. Count line 18px, centered, with about 30px below it before the entry.
- Entry title 24px. Copy 18px in `--fg` (not `--dim`) at line height 1.7. Date 14px. NEW tag 13px.
- The entry area has a fixed minimum height (about 200px), so Previous / Next stay in place while paging between entries of different lengths.
- Previous / Next row 16px, separated from the entry by an `--edge` rule and about 18px of space.

- Under the heading, a count line in `--accent`: `<N> new changes since your last visit` (`1 new change since your last visit` for one; `No new changes since your last visit` for none). N is the number of unseen entries, with no upper limit.
- The card shows one entry at a time: the date, `Feature: <title>`, the copy, and `More details here →` when the entry has a link.
- Entries are ordered oldest first, in file order. The screen opens on the oldest unseen entry, so a returning player reads new changes in the order they shipped; with no unseen entries it opens on the first entry. Unseen entries always follow seen ones, since they carry the highest versions.
- `← Previous` and `Next →` controls under the entry, with a position indicator (`2 / 5`) between them. ArrowLeft and ArrowRight do the same. Previous is disabled on the first entry and Next on the last; there is no wrap-around.
- Unseen entries carry a pink (`--accent`) NEW tag that glows slowly. Seen entries are shown at reduced opacity without the tag. The count line and the NEW tags are both fixed when the screen opens and do not change while paging. Which entries are unseen is decided when the screen opens, before the stored version is updated.
- `More details here →` opens How to Play directly at the linked section. Esc and the section's back control return straight to What's New, on the same entry, skipping the How to Play menu.
- Esc on What's New returns to the title screen. The card holds no back control. A key hint sits centered under the card, outside it, as on How to Play and Progress: `← → page · Esc back to title`, in `--dim` with no blink.
- **First-time visitor:** the count line is hidden, no entry carries NEW, and entries are not dimmed. The screen opens on the first entry.
- The text appears at once, with no typing effect.

### Background parade

Behind the panel, a single bonus character occasionally drifts across the screen, at a random height, speed and direction. Characters carry no letter. Visits are rare: at most one character is on screen at a time, and 20–40 s of empty screen pass between visits. About one visit in six is the knitting kitten running along the bottom with the game's ghost sprite chasing it, in place of a drifting character. Characters are drawn with the game's own sprite code (`src/render/bonus.ts` and the sprite modules), not new art. The parade is decoration only: no scoring, no sound, no interaction. Under `prefers-reduced-motion: reduce` it does not run.

- The parade runs on the What's New screen only, not on the title screen.
- It draws on its own canvas inside the What's New panel element, behind the card. Its animation-frame loop stops when that element leaves the document (checked each frame), so `show()` replacing the panel ends it without a separate cleanup hook.
- Sprites are drawn through `drawBonusSprite` with synthesized `Bonus` values and `showChar` false, so the parade uses the same pixel/smooth style selection and the same active `Theme` as play.
- The chase uses the existing `kitten` and `ghost` sprites. No new art is added; characters from other games are not used.

## How to Play addition

A new section with id `registering-your-callsign` and title `REGISTERING YOUR CALLSIGN`, in `src/ui/howToPlayContent.ts`. It covers what registering gives (the callsign is the player's alone, and scores, settings and progress follow it to any computer), how to register (password or Google, from setup, Settings, the title screen or game over), and signing in on another computer. `tests/how-to-play.test.ts` is updated for the new section list.

`howToPlayPanel` gains the ability to open at a given section, with a back target supplied by the caller.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| A. Markdown `PLAYER_NEWS.md`, parsed at build time, validated by a test | Reads as a log and is edited as plain text; needs a reader and a test | **Chosen** |
| B. TypeScript data module like `howToPlayContent.ts` | Compiler checks fields with no reader; copy is written inside code syntax and is not a browsable log | Not chosen |

Storing the log on the server was ruled out: the bundle already ships with the page, so the server adds nothing. Marking entries inside `CHANGELOG.md` was ruled out because it mixes player copy into the technical log.

## Decided by the author

- Per-browser seen state.
- A separate, curated player log containing only features to promote.
- Entry format: date, `Feature: <title>`, a few lines of copy, optional "More details here" link into the game.
- Returning players start from 1.5.0.
- Launch entry: Claim your callsign, with the copy above.
- How to Play section titled `REGISTERING YOUR CALLSIGN`.
- Title item: slow gold pulse (option A). A first-time visitor gets the pulsing item too, reading `WHAT'S NEW IN THE GAME`.
- What's New: a count of new entries since the last visit, then one entry per card with Previous / Next; entries oldest first, opening on the oldest unseen entry; no teletype effect; rare single-character visits with no letters (20–40 s apart, at most one on screen); about one visit in six is the kitten-and-ghost chase.

## Calls made while writing this up (not discussed)

- Links point only to How to Play sections at launch.
- Opening What's New marks entries seen; playing does not.
- With nothing new, the title item becomes a plain `What's new` link.
- Seen entries show at reduced opacity; unseen ones carry a glowing NEW tag.
- Paging: no wrap-around, arrow keys page, Previous/Next disabled at the ends.
- Count wording: "changes", the author's word, singular for one, "No new changes…" for none.
- Parade on What's New only, on a canvas inside the panel, using the play sprites and active theme.
- From a linked How to Play section, Esc returns straight to What's New.

## Left to the builder

- The reader module's name and location, and the exact parse error messages.
- Character speed, height range and sprite scale, within "drifts slowly behind the panel".
- The How to Play section's copy, following the existing sections' plain style.
