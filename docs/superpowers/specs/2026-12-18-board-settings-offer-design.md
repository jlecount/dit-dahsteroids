# Board settings offer — design

## Intent
A player browsing the title-screen leaderboards can switch their game settings to the board they are looking at, without opening Settings.

## Behavior
- When the browsed board differs from the board for the player's settings, a button appears below the cyclers and above "HIT ANY KEY TO START": `CHANGE YOUR SETTINGS TO: SEND · HARD · PROGRESSIVE?` It always names all three axes of the browsed board.
- Clicking it (or Enter while it has focus) sets mode, difficulty and progressive to the browsed board's values, saves the config, updates the HUD, and stays on the title screen. The board then matches, so the button hides.
- Learning mode: the player's board is the Receive board shown with the Learning note, and the offer shows for it (switching mode to Receive).
- No offer for Custom boards: choosing Custom does not define arcade values.
- No offer in the offline local-scores block.
- The offer's line keeps its height when hidden, so "HIT ANY KEY TO START" does not move.
- Keys on the button do not start a game (the splash already ignores keys on buttons).

## Approaches
- **Chosen:** a pure function in `src/training/leaderboard.ts` returns the offer text for (player config, browsed board), or null. `serverBoardBlock` renders it and calls an `onAdoptBoard(board)` callback; `main.ts` applies the patch through `applyConfigPatch`, saves and re-applies config, and tells the block the new player board.
- **Rejected:** the panel reads and writes config itself. It would mix board display with settings persistence.

## Tests
- Offer text: matching board → null; each axis differing → text naming all three values; Custom board → null; Learning config → offer for Receive.
- The patch for a board, applied through `applyConfigPatch`, yields the board's mode, difficulty preset values and progressive.
- Browser check with Playwright: the button appears, applies, hides, and HIT ANY KEY does not move.

## Builder's calls
CSS for the button, follows the cycler style.
