# Dit-Dahsteroids

An Asteroids-style game that trains you to recognise Morse code (CW) by ear. Each asteroid carries a character. Hear it, answer it, and the ship blows it up.

## What's supported

- **Receive**: the selected asteroid sounds its character in Morse; you type what you heard.
- **Visible**: the character is shown on the rock (a learning aid).
- **Send**: the character is shown and you key it back with a paddle.
- **Input**: keyboard typing, or a paddle: iambic A, iambic B or single-paddle (no squeeze). Paddles connect as keyboard keys (Vail, Ctrl, `[` `]`) or as mouse buttons (Lakey).
- **Tunable**: receive speed (WPM), tone, repeat and spacing, asteroid speed, character pool (Koch starter, letters, numerals), paddle speed and lever reversal.
- **Extras**: bonus visitors, high scores with callsigns, saved training progress, a first-run setup that demos each setting live.

The clips below are silent; the real game is all about the sound.

## Demos

**Receive**: listen, then type the letter.

![Receive mode](docs/demo/receive.gif)

**Visible**: the letter is shown.

![Visible mode](docs/demo/visible.gif)

**Send**: see the letter, key it with a paddle.

![Send mode](docs/demo/send.gif)

**Bonus visitors**: hear the letter, answer it to collect.

![Bonus visitor](docs/demo/bonus.gif)

## Run it

```
pnpm install
pnpm dev
```

Open the printed local address and press any key. `Tab` selects, `Space` replays, `Esc` pauses, `F2` shows the reference.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE).
