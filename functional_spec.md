# Dit-Dahsteroids
## Functional Specification v0.1

### 1. Project Overview

Dit-Dahsteroids is a browser-based arcade game designed to develop proficiency in Morse code (CW), with particular emphasis on instant character recognition (ICR) and, eventually, instant word recognition (IWR).

The game combines continuous visual attentional demands with auditory Morse recognition and physical Morse keying.  

The intended hosting domain is `dit-dah.net`.

### 2. Training Philosophy

The primary purpose of Dit-Dahsteroids is not simply to make conventional Morse practice entertaining.

Its central hypothesis is that deliberately occupying conscious attention with a concurrent visual task may discourage analytical Morse decoding and encourage automatic auditory recognition.

The desired progression is from:

```
Hear → Analyze → Decode → Recognize
```

To:

```
Hear → Recognize
```

The game should consume enough conscious attention to make deliberate decoding inefficient, while avoiding excessive cognitive load that prevents learning altogether.

This hypothesis is experimental and should be evaluated through gameplay instrumentation.

#### Fundamental design principles

- Dit-Dahsteroids is a cognitive training environment disguised as an arcade game.
- Gameplay must remain simple and intuitive.
- Visual attention should be occupied continuously.
- Motor dexterity should not be an unnecessary barrier.
- CW difficulty and visual difficulty must be independently configurable.
- Knowledge must be more efficient than assistance, but assistance must always be accessible.
- Beginners should be able to participate with minimal CW knowledge.
- Game mechanics should naturally reward automatic recognition rather than artificially punish conscious decoding.
- Players should be motivated to play because the game itself is enjoyable.
- It's a spin-off on the classic 'asteroids' arcade game.  Unless otherwise mentioned, or when it would compete with the purpose of the modifications herein, you could presume vanilla 'asteroids' behavior.  Please ask when in doubt.
---

### 3. Core Gameplay

The player is stranded in an asteroid field aboard a spaceship with a malfunctioning navigation system.

The ship's directional controls are inoperative: its rotation changes unpredictably at random intervals (see 3.5). However, its forward and reverse thrusters remain functional, allowing the player to opportunistically alter the ship's trajectory.

The ship drifts through space according to inertia-based physics. The player must survive by avoiding collisions and destroying asteroids using Morse code.

Each asteroid is associated with a CW character or sequence. The player targets an asteroid and destroys it by correctly recognizing or sending its associated Morse code.

#### 3.1 Fundamental Gameplay Loop

**Select → Recognize → Respond → Destroy → Select**

- **Select:** The player selects an asteroid using the targeting controls. The selected asteroid is visually distinguished from other asteroids. Depending on the gameplay mode, its associated character is either transmitted audibly in Morse code or displayed visually as text.  When displayed visually, the character is overlaid within the asteroid body, centered and upright regardless of the asteroid's rotation.  Future versions should provide a configurable option allowing the character to rotate with the asteroid. This introduces an additional degree of visual perceptual load, consistent with the game's central training hypothesis. Character rotation should be independently configurable.

- **Recognize:** The player identifies the character or sequence associated with the selected asteroid. In Receive mode, this involves recognizing an audible Morse pattern. In Send mode, this involves recognizing the displayed character and recalling its corresponding Morse pattern.

- **Respond:** The player supplies the appropriate response using the input mechanism associated with the gameplay mode:
  - **Receive:** Type the character corresponding to the audible Morse pattern.
  - **Send:** Transmit the Morse pattern corresponding to the displayed character using a Morse key.

- **Destroy:** If the response is correct, the selected asteroid immediately explodes and points are awarded. No separate firing action is required. If the response is incorrect, the asteroid remains intact, and the player may attempt another response or select a different asteroid.

- **Select:** The player selects another asteroid and repeats the process, prioritizing threats according to their judgment of the evolving situation.

Throughout this entire loop, the spaceship and asteroids remain in motion. The player remains vulnerable to collisions and may apply forward or reverse thrust at any time.

These stages describe the player's cognitive and physical activities, not discrete simulation states. The game does not wait for the player to complete any particular stage before advancing the simulation.

The player may abandon the current target and select another asteroid at any point. There is no obligation to complete an attempted response.

The training objective is for the recognition stage to become increasingly automatic, eventually occurring without conscious analytical decoding.

The player must continuously monitor the surrounding asteroid field, prioritize threats, assess the ship's trajectory, and identify opportunities to apply thrust.

There is no conventional firing mechanism. Morse code is the weapon.

The objective is to survive as long as possible while achieving the highest possible score.

Unless otherwise specified, the game should follow the conventions of classic Asteroids.

#### 3.2 Asteroid behavior

Each asteroid has:

- Unique identifier.
- Associated CW character or sequence.
- Position.
- Velocity.
- Trajectory.
- Size.
- Rotation.
- Estimated time to impact.
- Point value.
- Selection state.

Asteroids should vary visually in size, shape, rotation, and velocity.

Asteroids must continue moving during:

- Target selection.
- Morse playback.
- Morse keying.
- Incorrect responses.
- Target destruction animations.
- Bonus object interactions.

Asteroids must never pause merely because the player is processing a Morse character.

#### 3.3 Target destruction

When the player submits the correct response:

1. The selected asteroid is destroyed.
2. An explosion animation is displayed.
3. Points are awarded.
4. Training statistics are recorded.
5. Target selection is cleared or advanced according to the configured targeting behavior.

An incorrect response does not destroy the asteroid.

There should be no additional penalty for an incorrect response beyond the time consumed and the resulting continued movement of other asteroids.

---

#### 3.4 Asteroid fragmentation

In v1, all asteroids are destroyed completely upon a correct CW response. Asteroids do not fragment.

Future versions will support fragmentation of large asteroids into smaller asteroids, each independently assigned a CW character or sequence.

The architecture should accommodate future fragmentation without requiring substantial changes to asteroid lifecycle management, collision detection, target selection, or scoring.

Do not implement fragmentation or introduce unnecessary abstractions in v1 solely to accommodate this future feature.

#### 3.5 Ship behavior

**Playing field**

The ship wraps around the screen edges, as in classic Asteroids. Asteroids do not wrap.

Asteroids spawn at the screen edges and drift inward. An asteroid that leaves the screen is removed from the game. Asteroids that will miss the ship may therefore be safely ignored, which is part of threat prioritization.

New asteroids spawn at intervals, up to the configured maximum number of concurrent asteroids (see 7.2).

New asteroids must never spawn within a safe distance of the ship, measured across the wrap, so that the ship never wraps onto a freshly spawned asteroid.

Distance, nearest-asteroid ordering, and estimated time to impact must account for the ship's wrapping: an asteroid just past one edge may be close to a ship near the opposite edge.

**Rotation**

The ship's rotation is outside the player's control.

At random intervals the ship picks a new target spin from five equally likely states (20% each):

- No spin.
- Slow clockwise.
- Fast clockwise.
- Slow counterclockwise.
- Fast counterclockwise.

Each pick is independent, so the new target may equal the current spin, in which case nothing visibly changes.

Intervals average 10 seconds and are never shorter than 3 seconds. For example, use 3 seconds plus an exponentially distributed delay with a mean of 7 seconds.

Changes in rotation are always gradual and never snap. The angular velocity accelerates toward the target. If the direction reverses, the ship slows down, passes through zero spin, then speeds up in the opposite direction until it reaches the target rate. Moving to or from no spin is likewise a gradual slowdown or spin-up.

**Thrust**

| Control | Action |
|---|---|
| Up arrow | Forward impulse along the ship's current heading |
| Down arrow | Reverse impulse, opposite the ship's current heading |

Thrust is applied as impulses: each key press gives the ship a small, fixed change in velocity. The player taps rather than holds. Between impulses the ship drifts according to inertia.

**Lives and respawn**

- The player starts with 3 lives.
- Any collision between an asteroid and the ship destroys the ship. The asteroid is unharmed and continues on its course.
- If the player has lives remaining, a new ship respawns at an empty location in the asteroid field, away from nearby asteroids.
- A newly respawned ship is briefly invulnerable to collisions. It drifts and responds to thrust normally during this period.
- On respawn, targeting selects the asteroid nearest to the new ship.
- The game ends when the last ship is destroyed.

**Escalation**

In the initial release, asteroid speed remains constant throughout a game. Escalation over time, most likely increasing asteroid speed, will be decided through playtesting.

### 4. Gameplay Modes

#### 4.1 Receive Mode

The selected asteroid transmits its associated character audibly in Morse code.

The character itself is not displayed.

The player destroys the asteroid by typing the corresponding character on the keyboard.

Example:

- Player selects an asteroid.
- Asteroid transmits `K` in CW.
- Player types `K`.
- Asteroid explodes.

Morse playback repeats at a configurable interval while the asteroid remains selected.

#### 4.2 Send Mode

The selected asteroid displays its associated character.

The player destroys the asteroid by sending that character using a physical Morse key, paddle, or supported keyboard-based keying interface.

The game decodes the player's transmission and compares it with the target character.

As built: Send mode shows the letter and accepts only paddle input. Paddles are read as keyboard events (Left Ctrl = dit, Right Ctrl = dah, or `[` and `]`) or, for Lakey-style USB-mouse adapters, mouse buttons (left = dit, right = dah; the context menu is suppressed while playing), keyed by an iambic A or B keyer at its own sending speed with a live sidetone. A pattern that matches no character counts as a wrong answer. Straight key input and WebHID/serial devices are not built yet.

Example:

- Player selects an asteroid displaying `R`.
- Player sends `R` using a Morse key.
- Asteroid explodes.

#### 4.3 Repeat Back Mode (future consideration)

Not part of v1. Recorded here for later consideration.

The selected asteroid would transmit its character audibly in CW, with no visual representation. The player would recognize the character and key it back in CW using a Morse key.

This mode would exercise both auditory recognition and physical sending.

---

### 5. Targeting and Controls

#### 5.1 Primary targeting mechanism

Keyboard-based targeting is the preferred default.

This avoids requiring fine motor coordination from both hands simultaneously, particularly when one hand operates a physical Morse key.

| Control | Action |
|---|---|
| Right arrow | Select the next asteroid outward (starting from the closest) |
| Left arrow | Select the previous asteroid, back toward the closest |
| Up arrow | Forward thrust impulse |
| Down arrow | Reverse thrust impulse |
| Alphanumeric keyboard | Submit character response in receive mode |
| Physical Morse key | Submit CW response in send mode |

Nearer and farther should preferably be determined by estimated time to impact with the ship rather than physical distance alone.

Selection must remain attached to the selected asteroid even if its relative ordering changes.

The selected asteroid is highlighted with a glowing outline that traces its shape and moves and rotates with it. No other asteroid has the glow. The glow must stay clearly visible against the phosphor-style palette and at every asteroid size.

After the selected asteroid is destroyed, selection jumps automatically to the asteroid nearest the ship (by the same time-to-impact ordering). If no asteroids remain, nothing is selected until one spawns, and then that asteroid is selected.

Right and left arrows wrap: pressing right on the farthest asteroid selects the nearest, and pressing left on the nearest selects the farthest.

Only the selected asteroid transmits Morse audio. Bonus objects are the exception: they transmit independently (see 9.1).

Changing targets must cancel the previous target's pending playback and initiate playback for the newly selected target.

#### 5.2 Optional mouse targeting

An alternative targeting mode allows the player to select asteroids by hovering over them with the mouse.

The asteroid continues moving normally while selected.

The player must track the moving asteroid to maintain selection.

This provides an additional degree of visual and motor attentional load.

#### 5.3 Optional automatic targeting

An automatic targeting mode selects the asteroid representing the most imminent threat.

This mode is useful for:

- Absolute beginners.
- Accessibility.
- Conventional CW practice.
- Establishing baseline recognition latency.
- Comparing recognition performance under different attentional loads.

Automatic targeting should not be the default competitive mode because it may substantially reduce visual attentional demands.

#### 5.4 Menu and screen keys

| Control | Action |
|---|---|
| F3 | Open Progress from the title screen or the game-over screen |
| ↑ / ↓, Enter | How To Play menu: choose and open a section |
| ← / → | Progress: switch between BY DAY, BY CHARACTER and MOST MISSED |
| Esc | Back one level: section to How To Play menu, menu to title. From Progress, returns to the screen it was opened from |

---

### 6. Character Pool

Players must be able to explicitly configure which characters appear during gameplay.

The game must support any nonempty subset of supported characters, including a pool containing only one or two characters.

The character selector should provide individually selectable characters and convenient presets.

#### 6.1 Supported material

- Letters A–Z.
- Numerals 0–9.
- Common Morse punctuation.
- Extended punctuation where supported.
- Prosigns.
- Common amateur radio abbreviations.
- Q-codes.
- Callsigns.
- Words and short sequences.

Letters and numerals constitute the initial implementation requirement. Extended material may be introduced incrementally.

In v1, every asteroid carries exactly one character, as bonus objects do. Multi-character asteroids (prosigns, abbreviations, Q-codes, callsigns, words) are deferred. Whether their answers are checked one character at a time or typed and confirmed with Enter will be decided when they are added.

#### 6.2 Character pool presets

Examples:

- Koch starter: K, M.
- Full alphabet.
- Numerals.
- Alphabet and numerals.
- Common punctuation.
- Complete supported character set.
- Custom selection.

The player must not be required to follow a particular character learning order.

#### 6.3 Character distribution strategies

**Uniform**

All enabled characters have equal probability of appearing.

**Adaptive**

Characters associated with slower recognition, incorrect responses, or lower proficiency appear more frequently.

**Progressive**

New characters are introduced as the player demonstrates proficiency with the existing character pool.

Adaptive and progressive strategies are future enhancements. Uniform distribution is sufficient for the MVP.

---

### 7. Difficulty Configuration

Difficulty must not be represented exclusively by a single global level.

The following dimensions must be independently configurable.

#### 7.1 CW difficulty

- Character speed in WPM.
- Sidetone frequency.
- Audio volume.
- Repetition interval.
- Maximum repetitions.
- Inter-character spacing for sequences.
- Sending recognition tolerance.

The player should be able to use high character speeds while maintaining generous spacing and slow visual gameplay.

This is particularly important for beginners learning characters as complete auditory patterns rather than counting dits and dahs.

#### 7.2 Visual difficulty

- Asteroid velocity.
- Asteroid spawn rate.
- Maximum concurrent asteroids.
- Asteroid size.
- Velocity variation.
- Trajectory variation.
- Character rotation relative to the asteroid body (future enhancement).

Increasing visual difficulty should increase attentional demands without changing CW difficulty.

#### 7.3 Knowledge difficulty

- Number of enabled characters.
- Character distribution.
- Inclusion of punctuation.
- Inclusion of prosigns.
- Inclusion of multi-character sequences.

#### 7.4 Bonus difficulty

- Frequency of bonus objects.
- Bonus object velocity.
- Complexity of associated CW material.
- Bonus transmission speed.
- Number of repetitions.

#### 7.5 Example configurations

**Absolute beginner**

- Character pool: K, M.
- Character speed: 25 WPM.
- Slow asteroid movement.
- Low asteroid density.
- Unlimited repetitions.

**Intermediate**

- Character pool: A–Z.
- Character speed: 30 WPM.
- Moderate asteroid movement and density.
- Three repetitions.
- Common abbreviations as bonus objects.

**Advanced**

- Full character pool.
- Character speed: 35–40 WPM.
- High asteroid density.
- One or two repetitions.
- Punctuation, prosigns, callsigns, and words as bonus material.

These are illustrative presets rather than mandatory training progressions.

---

### 8. Bonus Objects

Occasional bonus objects travel horizontally or diagonally across the playing field, similar to the UFO in classic Space Invaders.

Unlike asteroids, bonus objects do not threaten the ship.

They disappear after leaving the playing field.

Bonus objects should be whimsical, unexpected, and occasionally absurd.

Examples:

- Spinning kittens knitting scarves.
- Flying teapots.
- Space llamas.
- Flying toasters.
- Disco balls.
- Confused whales.

#### 8.0 Bonus roster (v1)

Fifteen kinds, chosen by weighted roll for each visit (one every 60–240 s, mean 150 s).

**Silly visitors, 10% of appearances in total, 600–1,300 base points:** knitting kitten, cow in a UFO, gentleman crow, spacesuit duck, flying toaster, disco ball.

**Retro pick-ups, 90% in total, 100–450 base points:** cherries, super mushroom, invincibility star, red heart, fire flower, strawberry (Pac-Man style), question block, ghost, centipede mushroom. These are the author's own homages, drawn by hand, not copies of original artwork. Hosting should consider that they evoke others' characters.

Each kind has its own crossing time (kitten and cow 4–6 s, other silly visitors 5–7 s, retro pick-ups 6.5–8 s), lane height and size. Retro pick-ups are drawn in two interchangeable styles, pixel (default) and smooth vector; both are kept. Neither style ever shows Morse dots or dashes.

Development switches (read at startup only, not saved): `?bonus` makes a random bonus appear every 2–4 s; `?bonus=<kind>` forces one kind (unknown kinds are ignored); `?sprites=pixel|smooth|mix` picks the retro style (`mix` alternates by bonus id).

#### 8.1 Bonus gameplay

Bonus objects are never targeted and have no targeting controls. They advertise their character on their own for as long as they are on screen:

- **Send mode:** The bonus object flashes its character for 0.5 seconds every 2 seconds.
- **Receive mode:** The bonus object transmits its character in CW at its own sidetone frequency, chosen at random for each bonus object between 400 and 900 Hz and always more than 25 Hz away from the configured default sidetone. The character repeats continuously, with a short gap between repetitions, for as long as the object is on screen. This transmission may overlap with the selected asteroid's transmission.

In v1, each bonus object carries a single character. Bonus characters are always drawn from outside the player's active character pool, so a bonus object never shares a character with an asteroid.

Typing or sending a bonus object's character captures it, regardless of which asteroid is selected.

Successfully responding destroys or otherwise captures the object and awards substantially more points. Rarer kinds pay more: the silly visitors (10% of appearances) are worth 600–1,300 base points and the common retro pick-ups (90%) 100–450, rolled per visit in steps of 50 and multiplied by the streak multiplier like an asteroid.

Missing or ignoring a bonus object incurs no penalty.

Regular asteroids continue moving during bonus interactions.

#### 8.2 Bonus CW material

Bonus objects introduce material beyond the player's normal practice difficulty.

In v1, bonus material is limited to single characters outside the active pool. Multi-character bonus objects, worth more points, are a future enhancement; the sequences in the table below apply to that later version.

Examples:

| Difficulty | Bonus material |
|---|---|
| Beginner | CQ, HI, or short sequences of learned characters |
| Intermediate | DE, 73, RST, QTH |
| Advanced | Uncommon punctuation such as +, !, /, ? |
| Expert | Prosigns, Q-codes, callsigns |
| Master | Words and short phrases |

Bonus material may be difficult because of sequence length, character obscurity, increased speed, reduced repetition, or unfamiliar sidetone frequency.

Bonus objects should not introduce additional control complexity.

#### 8.3 Adaptive progression

Future implementations may promote previously difficult bonus material into the regular asteroid population after the player demonstrates proficiency.

The bonus system should encourage curiosity and positive engagement with unfamiliar CW material.

---

### 9. Scoring

The scoring system should reward:

- Correct responses.
- Rapid recognition.
- Sustained survival.
- Successful bonus interactions.

The initial scoring system should remain simple.

A provisional scoring model:

- Regular asteroid: 100 points.
- Bonus object: 100–1,300 base points by kind (see 9.1), multiplied by the streak multiplier.
- Incorrect response: no points.
- Missed bonus object: no deduction.

Recognition speed is naturally rewarded through the ability to destroy more asteroids before losing all ships.

Explicit latency-based score multipliers are not required for the MVP.

The player should always understand why points were awarded.

---

### 10. Leaderboards

Dit-Dahsteroids should eventually provide an old-school arcade-style high-score leaderboard.

Players identify themselves using their amateur radio callsign or a nickname. One is required before the first game: the setup intro asks for it, Settings will not clear it, and every score carries it.

The visual presentation should evoke classic arcade high-score screens.

#### 10.1 Leaderboard categories

Scores should only be directly compared between equivalent game configurations.

A leaderboard configuration should identify:

- Gameplay mode.
- Character pool.
- CW speed.
- Repetition settings.
- Visual difficulty.
- Targeting mode.
- Bonus configuration.
- Game rules version.

Standardized competitive presets should be provided to avoid fragmenting the leaderboard across arbitrary custom configurations.

Custom configurations should still support local personal bests.

#### 10.2 Persistence

Shared leaderboard persistence is a small self-hosted server (`server/`) that serves the built game and stores scores in SQLite. It is delivered as a Docker image with a docker-compose file; the database lives on a mounted volume.

The core game must not depend on the server's availability. On a static host, offline, or with the server down, the game uses local scores only.

A running game is sent to `POST /api/games` as chunks: chunk 0 when it starts, a tick every 30 seconds while it runs, a chunk immediately on each pause and resume, and a final chunk when it ends by game over or by quitting. Each chunk carries `paused`, the game's state at send time. The client keeps unsent chunks in a local queue (IndexedDB) and retries them every 60 seconds. A request the server rejects with a 4xx status other than 429 is dropped.

Players must be able to play without authentication or an internet connection once the application is available locally.

The server accepts `POST /api/games` with one game chunk per request. The body fields are `gameId`, `seq`, `playedAt`, `sentAt`, `utcOffsetMinutes`, `scoringVersion` (chunk 0 only), `paused` (every chunk; a boolean), `name` (every chunk; required, and must not clean to empty), `levels` and `final` (the final chunk only). It rejects unknown fields, a `paused` that is not a boolean (400 `bad paused`), and chunks whose shape or levels cannot be rebuilt into a game record, with 400. Transitional: a chunk without `paused` is accepted and counts as paused; the next release rejects it. Request bodies are limited to 64 KiB. Each client address may send 60 requests per minute; further requests get 429. A game is limited to 2880 chunks (24 hours at one chunk every 30 seconds); a chunk with `seq` 2880 or more gets 400.

Each chunk is stored as it arrives, in any order. A repeated chunk (same `gameId` and `seq`) is ignored and still answered 201. A game is in one of three states:

- `playing`: chunks are arriving. A playing game with no chunk for 10 minutes is shown as abandoned. The stored state stays `playing`.
- `finished`: the final chunk has reason `over` and every chunk from 0 to the final chunk's `seq` is stored. The record is rebuilt from those chunks and scored by the server.
- `quit`: the final chunk has reason `quit`. The record is rebuilt and stored with no score. Quit games are never on the board.

A game whose chunk 0 never arrives is never scored. A game whose record cannot be rebuilt or scored stays `playing` and the server logs the reason.

The server computes each game's score from its record with the shared scoring code. The client's `finalScore` is stored for comparison only, and is NULL for quit games. `played_at` is corrected for client clock skew using `sentAt`; the raw client time is kept as well. The callsign is cleaned to uppercase letters, digits, `/` and `-`, at most 12 characters. The game takes its callsign from whichever of its chunks arrives first.

`GET /api/scores` returns the top 10 finished games with a score above 0 of the current scoring version, ranked by server score, then earliest received. Each entry has `score`, `wpm`, `at` and, when named, `name`.

Playing games are split by pause state, using each game's last chunk within the last 75 seconds. A game is counted in "Playing now" on `/admin` when its last chunk is not paused, and in "Paused now" when it is. Neither tile depends on the range picker. A paused game does not block a deploy: `POST /admin/maintenance_page?only_if_idle=true` responds 424 with `{ active }` for running games only, and paused games are not counted.

`/admin` has a "Last hour" timeline of the last 60 minutes, fixed regardless of the range picker. It has one row per game with a chunk in that window, labeled `name · state` (`(unnamed)` when the game has no name). Each chunk received is one mark, colored as running or paused and titled with its time in UTC. The axis reads `−60m`, `−30m` and `now`. When no game sent a chunk in the window, the timeline reads "No chunks in the last hour".

Client-generated game records cannot be considered tamper-proof. Sophisticated anti-cheat mechanisms are outside the initial project scope.

---

### 11. Training Instrumentation

Training instrumentation is a central feature of the project, not merely a gameplay enhancement.

The game should collect data that may help evaluate whether automatic CW recognition improves over time.

#### 11.1 Per-attempt data

Record:

- Target character or sequence.
- Gameplay mode.
- Character speed.
- Target selection timestamp.
- Transmission start timestamp.
- Transmission completion timestamp.
- Response timestamp.
- Submitted response.
- Correctness.
- Number of transmissions heard.
- Concurrent asteroid count.
- Configured visual difficulty.
- Targeting mode.
- Estimated target time to impact.

Use monotonic timestamps for latency measurements.

#### 11.2 Recognition latency

For receive mode, the primary recognition latency metric is:

```
Response timestamp − transmission completion timestamp
```

Responses occurring before transmission completion should be retained and identified separately rather than discarded or silently clamped.

For repeated transmissions, record sufficient information to distinguish first-presentation recognition from recognition following multiple presentations.

Send mode (and any future keyed modes) should maintain separate metrics because physical keying introduces additional response duration.

#### 11.3 Per-character proficiency

Maintain independent statistics for each character and gameplay mode:

- Number of presentations.
- Number of correct responses.
- Number of incorrect responses.
- Accuracy.
- Median response latency.
- Response latency distribution.
- First-presentation recognition rate.
- Recent performance trends.

#### 11.4 Experimental conditions

The architecture should support comparisons between:

- Stationary or automatic targets.
- Keyboard-based targeting.
- Mouse-based tracking.
- Low visual load.
- Moderate visual load.
- High visual load.

The objective is to investigate how concurrent attentional demands affect CW recognition performance and learning over time.

Reduced latency alone should not be treated as definitive proof of instant character recognition.

#### 11.5 Local persistence

Use IndexedDB or an equivalent browser-native persistence mechanism for training history.

Player settings may be stored in LocalStorage.

Future versions should support exporting training data in JSON or CSV format.

#### 11.6 Progress screen

The Progress screen shows figures computed from stored training history. It has three views: BY DAY, BY CHARACTER and MOST MISSED. BY DAY is shown first. ← and → switch views, and a click on a view name selects it. Esc returns to the screen Progress was opened from. Clear history is in Settings, not on this screen.

Hinted attempts are excluded from every view. Days are local calendar days.

**BY DAY** has one row per day with answers, newest first. Columns:

- Date.
- Answers.
- Accuracy: a 12-cell bar and the percentage.
- Median: median response time of correct answers, in seconds. `—` when no correct answer has a response time.

**BY CHARACTER** has one row per character with an answer on any of the last 14 days on which answers were given. Rows are ordered by the first day played, then by character. Columns:

- Character.
- Since: first day the character was answered.
- Accuracy sparkline: one block per day for the last 14 days on which answers were given, oldest first. A block runs from ▁ at 50% accuracy or below to █ at 100%. `·` marks a day with no answers for that character.
- Now: accuracy on the last day with an answer.
- Change: percentage points from the first to the last day in the sparkline with an answer. `—` when there are fewer than two such days.

Since is not limited to the sparkline window.

**MOST MISSED** lists characters with at least 5 answers and at least one miss, ordered by miss rate, then by miss count. At most 10 rows are shown. Columns:

- Character.
- Missed: misses and answers.
- Miss rate: a bar of one cell per 1/24 of miss rate, at most 12 cells, and the percentage.
- Typed instead: up to three incorrect responses, with counts.

With no unhinted answers, every view shows an empty-state message. With no qualifying characters, MOST MISSED shows a message stating the 5-answer minimum. If the stored history cannot be loaded, Progress shows "Could not load training history." and Esc still returns from it.

---

### 12. Audio Requirements

Use the Web Audio API for Morse generation.

CW timing must be independent of the graphics rendering loop.

Schedule audio using the Web Audio clock rather than relying on JavaScript timers for individual dits and dahs.

Standard Morse timing:

- Dit: one unit.
- Dah: three units.
- Intra-character gap: one unit.
- Inter-character gap: three units.
- Inter-word gap: seven units.

The nominal dit duration in milliseconds is:

```
1200 / WPM
```

Support independently configurable additional spacing where appropriate.

Audio should use smooth attack and release envelopes to minimize key clicks.

Only one target transmission should be audible at a time. Bonus object transmissions are the exception: they use a different sidetone (see 9.1) and may overlap the target transmission.

Pending audio must be cancellable when:

- Target selection changes.
- A target is destroyed.
- The ship is destroyed.
- The game ends.

A cancelled transmission should not be recorded as a complete presentation.

Explosion and bonus sound effects must not obscure Morse audio. Sound effects should be independently configurable or disabled.

---

### 13. Physical Morse Key Support

Support physical Morse keys through compatible USB adapters, including Lakey and VBand-compatible devices.

The implementation should accommodate:

- Straight keys.
- Single-lever paddles.
- Dual-lever paddles.
- Keyboard-based keying.
- Iambic keying, including mode B.

The input architecture should separate device-specific events from Morse decoding.

Possible normalized input events include:

```typescript
type KeyInputEvent =
  | { type: "keyDown"; timestamp: number }
  | { type: "keyUp"; timestamp: number }
  | { type: "ditDown"; timestamp: number }
  | { type: "ditUp"; timestamp: number }
  | { type: "dahDown"; timestamp: number }
  | { type: "dahUp"; timestamp: number };
```

The Morse decoder must support configurable timing tolerance and character completion detection.

Investigate the implementation used by:

https://zp5dxs.github.io/morse-practice/

This application has previously been used successfully with the intended USB adapter.

Verify the source code, device protocol, browser compatibility, and licensing before reusing any implementation.

Do not assume that WebHID is required. Some adapters may expose ordinary keyboard events.

---

### 14. Visual Design

The game should embrace a retro arcade aesthetic.

Preferred characteristics:

- Dark space background.
- Procedurally generated vector asteroids.
- Glowing phosphor-style text.
- Minimal heads-up display.
- Clear targeting reticles.
- Satisfying particle explosions.
- Whimsical bonus objects.
- Old-school leaderboard presentation.

The visual design should be engaging without obscuring essential gameplay information.

The game should avoid unnecessary visual clutter, menus, inventory systems, power-up management, or complex spacecraft controls.

#### 14.1 Heads-up display

Display:

- Current score.
- Remaining lives.
- Current gameplay mode.
- CW speed.
- Selected target indicator.
- Bonus object availability.

Detailed training statistics should generally be presented after gameplay rather than continuously competing for attention during play.

#### 14.2 How to play

The How To Play screen opens from a "How to play" link on the title screen. Its menu shows the intro lines and the titles of seven sections. A section is opened by clicking it, or by ↑ / ↓ and Enter, and then shows that section alone.

Esc goes back one level: section to menu, menu to title. While the screen is open, keys do not start a game.

---

### 15. Technical Architecture

#### 15.1 Preferred technology stack

- TypeScript.
- Vite.
- HTML5 Canvas 2D.
- Web Audio API.
- `requestAnimationFrame()`.
- Browser keyboard and pointer events.
- IndexedDB.
- LocalStorage.
- A small Node server with SQLite (`node:sqlite`) for the optional shared leaderboard.

Prefer vanilla TypeScript and minimal runtime dependencies. No UI framework. Use pnpm as the package manager and Vitest for tests.

A conventional game engine is not necessary for the initial implementation.

The application should be deployable as a static website.

#### 15.2 Architectural principles

- Separate game simulation from rendering.
- Separate Morse encoding, decoding, and audio from gameplay.
- Separate physical input devices from Morse interpretation.
- Keep training instrumentation independent of scoring.
- Keep remote persistence independent of the core game.
- Use elapsed-time-based movement rather than frame-dependent movement.
- Use explicit state transitions for gameplay interactions.
- Make the CW subsystem reusable by future training games.

#### 15.3 Suggested project structure

```text
src/
  game/
    engine.ts
    asteroid.ts
    bonus-object.ts
    targeting.ts
    collision.ts
    scoring.ts
    explosion.ts
    renderer.ts

  cw/
    alphabet.ts
    encoder.ts
    decoder.ts
    audio.ts
    keyer.ts

  input/
    keyboard.ts
    pointer.ts
    key-device.ts
    lakey.ts
    vband.ts

  training/
    character-pool.ts
    difficulty.ts
    statistics.ts
    adaptive.ts

  persistence/
    settings.ts
    local-history.ts
    leaderboard.ts
    remote.ts          (client for the shared leaderboard API)

  ui/
    settings.ts
    hud.ts
    game-over.ts
    leaderboard.ts

  main.ts
```

This structure is illustrative. Prefer a simpler structure where appropriate rather than creating empty abstractions for future functionality.

#### 15.4 Testing

Include automated tests for:

- Morse encoding and decoding.
- Morse timing calculations.
- Character pool selection.
- Target ordering.
- Target selection stability.
- Correct and incorrect responses.
- Audio cancellation state.
- Scoring.
- Statistics collection.
- Configuration serialization.

Where practical, inject clocks and random-number generators to support deterministic testing.

---

### 16. Implementation Roadmap

#### Phase 1 — Core gameplay prototype

Implement:

- Canvas rendering.
- Continuously moving asteroids.
- Player ship with inertia-based drift, random orientation changes, and forward/reverse thrust.
- Ship destruction on collision, lives, and respawn.
- Keyboard targeting.
- Visible target characters.
- Typed responses for testing.
- Correct-response destruction.
- Particle explosions.
- Basic scoring.
- Game-over state.
- Configurable character pool.
- Configurable asteroid speed and spawn rate.

No backend is required.

**First build scope:** Phase 1 together with Phase 2's Receive-mode audio (Morse encoding, Web Audio playback, configurable WPM and repetition, audio cancellation, and receive-mode responses), so the core loop can be played by ear from the first build. The rest of Phase 2 follows.

#### Phase 2 — CW receive mode

Implement:

- Morse encoding.
- Web Audio playback.
- Configurable WPM.
- Configurable repetition.
- Audio cancellation.
- Receive-mode responses.
- Recognition latency instrumentation.

At the end of this phase, the central training hypothesis should be testable.

#### Phase 3 — Physical keying

Implement:

- USB adapter integration.
- Straight-key input.
- Paddle input.
- Morse decoding.
- Send mode.
- Separate sending statistics.

#### Phase 4 — Training and progression

Implement:

- Persistent training history.
- Per-character statistics.
- Additional targeting modes.
- Difficulty presets.
- Adaptive character distribution.
- Progressive character introduction.
- Bonus objects.
- Multi-character sequences.

#### Phase 5 — Community features

Implement:

- Shared leaderboard (self-hosted server with SQLite).
- Callsign or nickname entry.
- Standardized competitive configurations.
- Local personal bests.
- Global high-score display.
- Basic abuse mitigation.

#### Phase 6 — Refinement

Potential enhancements:

- Additional whimsical bonus objects.
- Instant word recognition exercises.
- Advanced prosign training.
- Callsign recognition.
- Data export.
- Experimental attentional-load comparisons.
- Repeat back mode (see 4.3).
- Offline installation through PWA support.

---

### 17. MVP Acceptance Criteria

The initial playable CW prototype is considered successful when:

- A player can configure a character pool containing as few as two characters.
- Asteroids continuously tumble through the field, threatening the ship.
- The player can select nearer and farther asteroids using arrow keys.
- The selected asteroid transmits its character in Morse.
- Typing the correct character destroys the selected asteroid.
- Incorrect responses leave the asteroid intact.
- Asteroids continue moving during all CW interactions.
- CW speed and asteroid movement speed can be adjusted independently.
- Recognition latency and correctness are recorded.
- The game can run entirely client-side.
- The game is sufficiently enjoyable to encourage repeated voluntary practice.

---

### 18. Open Design Decisions

The following details are intentionally provisional:

- Whether extra lives can be earned.
- Duration of post-respawn invulnerability.
- Slow and fast ship spin rates, and the rate of angular acceleration between them.
- Safe spawn distance from the ship.
- Size of each thrust impulse.
- Asteroid speed escalation over time.
- Default asteroid spawn rate and velocity.
- Default repetition interval.
- Exact bonus scoring.
- Physical key adapter implementation.
- Adaptive proficiency thresholds.
- Standardized leaderboard configurations.
- Authentication and leaderboard abuse mitigation.
- Handling of ambiguous prosign and punctuation encodings.

These should be resolved through prototyping and playtesting rather than premature architectural complexity.

---

### 19. Instructions for the Implementing Agent

Begin with the smallest playable implementation that demonstrates the core interaction.

Do not implement the entire roadmap at once.

Prioritize:

1. Continuous asteroid movement.
2. Simple target selection.
3. Correct-response destruction.
4. Reliable Morse audio.
5. Independently adjustable attentional load.
6. Character pool configuration.
7. Training instrumentation.

Preserve the simplicity of the gameplay throughout development.

Do not introduce conventional arcade mechanics merely because they are common in other games.

The game should make deliberate CW decoding inefficient without making the learning process punitive.

Above all, preserve the central design philosophy:

**Make knowledge more efficient than assistance, and make practice something the player genuinely wants to do.**

#### Existing Implementation Reference

Before implementing CW audio, sidetone generation, Morse keying, decoding, or physical device integration, review the existing Morsey codebase located at:

`/home/jlecount/code/personal/morsey`

This is a working implementation that already addresses many of these requirements.

#### Licensing

Dit-Dahsteroids is licensed under **AGPL-3.0** (see `LICENSE`). This is deliberate: forks must stay open, including hosted versions. The deployed site must link to its source repository, for example from the footer or the About screen, to meet AGPL's network-use clause (§13).

Morsey is a **reference, not a source to copy from**. Use it to understand what works: timing rules, envelope shaping to avoid key clicks, how the decoder tells dits from dahs, and how the keyer and USB input behave. Its logic and approach may be paraphrased, but its source code must not be copied verbatim. Rewrite each part in this project's own structure and style, guided by the published standards such as ITU Morse timing and the Web Audio and Web Serial/HID APIs. Plain facts such as the Morse character table are not code and may be used freely.
