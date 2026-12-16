# Progress

Tracks implementation status against [functional_spec.md](functional_spec.md).
Update this file whenever something is built, decided, or newly discovered.

Repo: git@github.com:jlecount/dit-dahsteroids.git

## Done

### Phase 1 — Core gameplay (spec §16)
- [x] Canvas rendering, five selectable themes (default Poison Candy)
- [x] Moving asteroids; ship with inertia drift, random spin, forward/reverse thrust
- [x] Collisions, lives, respawn, game over, particle explosions, basic scoring
- [x] Keyboard targeting by time to impact; selection glow and reticle
- [x] Learning mode, configurable pool, asteroid speed and spawn rate

### Phase 2 — Receive mode (first-build scope)
- [x] Morse encoding, Web Audio playback on the audio clock, configurable WPM
- [x] Audio cancellation, receive-mode responses
- [x] Letter-to-sound reference lookup
- [x] Recognition latency recorded (in memory; summary on game-over)
- [x] Playback setting: once (default) or continuous; Space replays
- [x] Settings reachable from the pause panel; HUD shows playback mode

- [x] Training history persisted in IndexedDB (sessions + attempts), saved at game over, on new game, and on page hide
- [x] Per-character proficiency across sessions (§11.3) with Progress panel and Clear history

### Feedback and polish
- [x] Sound effects (explosion, wrong-answer strike, ship loss), separate on/off and volume — §12
- [x] Answer pulse: bolt (with zap sound) fires from the ship at the selected asteroid on each answer
- [x] Bigger explosions: flash, double shockwave, denser sparks, tumbling rock chunks, stronger screen shake
- [x] Wrong answer: asteroid flashes, shakes, shockwave ring, sparks, screen shake
- [x] Wrong answer: "That was a <letter>" line (never visual Morse)
- [x] AGPL source link points at the GitHub repo

### Intro sequence (plays before the title screen)
- [x] Four pages of campy dialogue (CAPT / PILOT / ENG / LOG), then a console scene; `src/ui/intro.ts`, `introScene.ts`, `introConsole.ts`, `introAudio.ts`
  1. The swarm: the captain orders the ship into the asteroid belt
  2. The engineer's log: navigation offline, the ship rotating randomly (wording still a draft; user is writing it)
  3. The bright idea: juice the comms array to microwave the rocks ("Like a Hot Pocket, but the pocket is an asteroid"), Mr. Fusion rerouted for about 1.21 GW RF out, "hack, hack, hack"
  4. The console: timed power-up (chillers, reactor to 115%, gyrotrons, VFO, SWR spike that settles), then a status screen
- [x] Swarm scene is a Frogger-style belt: horizontal lanes, alternating direction, wrapping at the edges (no more bouncing off an invisible barrier); rocks never enter the ship zone
- [x] Numbers kept consistent: 1.21 GW everywhere, VFO 2.450 GHz (real microwave-oven frequency)
- [x] Synthesized sound: spin-up whine, relay clicks, status blips, CW "READY"; a "PRESS ANY KEY TO BEGIN TRANSMISSION" gate unlocks audio
- [x] Skipping: any key skips after the gate (scroll keys excepted on the console page); Esc skips the whole intro; clicking or dragging the console picture never skips
- [x] Launch modes for testing: `?intro=console|swarm|<1-4>`

### Scoring engine (sub-project 1 of 4)
- [x] Versioned scoring module `shared/scoring/scoring.js` (types in `scoring.d.ts`): v1 multipliers, streak, presets and Progressive curve; importable from `src/` and `server/`
- [x] Difficulty Easy / Medium / Hard / Custom and Progressive toggle; scoring settings locked for the duration of a game
- [x] Score event log with raw facts and answer facts per kill and bonus; in-memory game record (`Engine.gameRecord()`), not yet sent
- [x] Old-scale local high scores removed at startup
- [x] Interim: the client posts new-scale scores to `/api/scores` tagged with their scoring version; the board shows only the current version, and old-scale rows stay in the database but off the board. Replaced by the event-log endpoint (sub-project 2).

## Controls (differs from spec §5.1)
Tab / Shift+Tab select farther / nearer · Enter / Shift+Enter thrust / reverse ·
Space replay · Esc pause (then Settings).

## To do

### Scoring and leaderboards (sub-projects 2–4)
- [ ] Persistence and rescoring (sub-project 2): send the game record at game over with a local outbox; server schema and event log storage; rescoring script; larger body limit; server backs up and wipes the old leaderboard; delete `submitScore` in `src/training/remote.ts`
- [ ] Leaderboard UI (sub-project 3): 16 boards, browse controls, hover panel
- [ ] Personal records (sub-project 4)

### Phase 2 leftovers
- [ ] Experimental-conditions tagging — §11.4 (sessions record mode/wpm/pool/targeting; no visual-load or mouse/auto conditions yet)
- [ ] Training data export (JSON/CSV) — §11.5
- [ ] Per-mode split of proficiency stats; response-latency distribution view
- [ ] More §7 options: trajectory variation, punctuation/prosigns/sequences in pool, fuller settings panel

### Phase 3 — Physical keying
- [x] Paddle input, Morse decoding: iambic A/B keyer (`src/input/keyer.ts`, pure, unit-tested), keyboard-style paddles via `src/input/paddle.ts` (Left/Right Ctrl as keyboard-style adapters send, or `[` / `]`; Lakey mouse adapters via left = dit, right = dah buttons), live sidetone. Not yet verified with real hardware.
- [ ] Straight key input
- [x] Send mode (§4.2): letters shown, answered with the paddle; typing is disabled in this mode. Paddle answers also work in other modes. Settings: paddle speed, Iambic A/B, reversed levers.
- [ ] Separate sending statistics

### Phase 4 — Training and progression
- [ ] Adaptive and progressive character distribution (§6.3)
- [x] Bonus objects (§8): own sidetone, may overlap target audio. 15 kinds: 6 rare silly visitors (kitten, cow in UFO, crow, duck, toaster, disco ball; 10% total, 600–1,300 pts) and 9 common retro pick-ups (90% total, 100–450 pts, pixel or smooth via `?sprites=pixel|smooth|mix`). Points rolled per visit in steps of 50, times the streak multiplier. Playtested and accepted as good for now: sprite sizes, rewards, and both pixel and smooth sets (both kept).
- [ ] Multi-character sequences, difficulty presets
- [ ] Mouse targeting (§5.2), automatic targeting (§5.3)

### Phase 5 — Community
- [ ] Leaderboard, callsign entry, standard competitive configs, personal bests (§10)

### Phase 6 — Refinement
- [ ] Repeat Back mode (§4.3), word/callsign/prosign drills, data export, PWA
- [ ] Asteroid fragmentation (§3.4; not for v1)

## Open decisions
- Intro: page 2 log wording (user writing it); the "2 things" second item was never given; whether the reactor line finishes before "Gyrotrons coming up." (11000 ms); rumble/growl/arc levels; nothing from the intro has been verified live in a browser yet. Saved for later gags: VSWR, SF6 deep voice, multipactor arcing, photon-recoil drift.
- Paddle: test on the real adapter (key codes, feel of iambic B, speed); sending statistics are not separate yet; a pattern matching no character counts as a wrong answer.
- Keep F2 as the reference key, or swap with Space.
- Playtest tuning: spin rates, impulse, invulnerability, safe spawn distance, spawn rate and speed.
- 25 Hz bonus tone audibility; hosting for dit-dah.net.
- Update the spec's controls section (§5.1) to match the build.
- A colorblind theme.
- Scoring Call 1: scoring-affecting settings are locked for a scored game; changes from the pause menu apply from the next game. While locked, the game also plays with the locked values.
- Scoring Call 2: a bonus collected at streak 0 uses ×1.0; otherwise it uses the current streak value.
- Scoring Call 3: level on load. Stored `custom` loads as Custom; a stored preset whose four values match loads as that preset; mismatched values load as Custom; a missing or invalid level becomes the matching preset, else Custom.
- Scoring Call 4: the reference chart does not freeze the game, so active time is `engine.time`.
- Scoring Call 5: no score migration. Local old-scale scores are removed at startup (onboarded flag kept). The server leaderboard is backed up and wiped in sub-project 2. No Legacy board.
- Scoring Call 6: spec Easy minute-10 multiplier corrected from ×1.28 to ×1.29 (formula with 2-decimal rounding).
- Scoring Call 7: Progressive limits only stop growth. A Custom start beyond a limit keeps its value (speed 200, interval 0.5, max 15, size 0.5).
- Scoring Call 8: the first-run setup's asteroid speed slider switches the level to Custom when moved.
- Scoring Call 9: every score event keeps raw data to allow rescoring under a future version (asteroid id and character; bonus id, kind, character and rolled base; wrong-answer reset asteroid id and typed key). `v1` does not read these fields.
- Scoring Call 10: kill and bonus events carry answer facts measured on the audio clock. `v1` does not score them; answer time records its basis (`answerFrom`).
- Scoring Call 11: the game record is held in memory only and is not persisted or sent in sub-project 1. Local high scores stay summary-only.

## Notes
- Morse is auditory only: never display dots/dashes anywhere in the UI.
- Changing a default doesn't override saved settings (LocalStorage); check the HUD label.

## Dev-only attack styles

`?attack=bolt|lightning|missile|beam|orb|lance` swaps the answer-pulse look (default `lightning`; `bolt` is the old look). Not in settings, not saved. Missile (0.3 s) lands after the explosion starts; delaying destruction is undecided.

## Streak multiplier

Streak multiplier is ×(1 + 0.1 × (streak − 1)), capped at ×5 (reached at streak 41). The streak counts the current kill, so streak 1 is ×1.00. A wrong answer or a lost ship resets the streak. HUD shows `STREAK n · ×m.m` and `LEVEL … · ×a.aa`; the award popup shows the multiplied points.

## Title screen

The game opens on an arcade-style splash (top-10 high scores in localStorage, blinking "HIT ANY KEY TO START", Settings and Progress links). Game over records the score, shows its rank, and has a Title button. The old start modal is gone. High scores carry a callsign: the first time you place, game over asks for one (Skip stores the score anonymously); it is saved locally and also editable in Settings. After that, new high scores are credited to it automatically.
