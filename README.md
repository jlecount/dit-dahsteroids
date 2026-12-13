<p align="center"><img src="docs/banner/screen.svg" width="100%" alt="Dit-Dahsteroids: hear it. answer it. blow it up."><br><a href="#demo"><img src="docs/banner/btn-demo.svg" width="24.9%" alt="Demo"></a><a href="#install"><img src="docs/banner/btn-install.svg" width="24.9%" alt="Install"></a><a href="#how-to-play"><img src="docs/banner/btn-how-to-play.svg" width="24.9%" alt="How to play"></a><a href="#requirements"><img src="docs/banner/btn-requirements.svg" width="24.9%" alt="Requirements"></a></p>

An Asteroids-style game that trains you to recognise Morse code (CW) by ear. Each asteroid carries a character. Hear it, answer it, and the ship blows it up.

## Demo

[◀ back to menu](#)

**Receive**: listen, then type the letter.

<!-- VIDEO: paste the user-attachments URL for receive.mp4 on its own line here, then delete the GIF below -->
![Receive mode](docs/demo/receive.gif)

**Visible**: the letter is shown.

<!-- VIDEO: paste the user-attachments URL for visible.mp4 on its own line here, then delete the GIF below -->
![Visible mode](docs/demo/visible.gif)

**Send**: see the letter, key it with a paddle.

<!-- VIDEO: paste the user-attachments URL for send.mp4 on its own line here, then delete the GIF below -->
![Send mode](docs/demo/send.gif)

**Bonus visitors**: hear the letter, answer it to collect.

<!-- VIDEO: paste the user-attachments URL for bonus.mp4 on its own line here, then delete the GIF below -->
![Bonus visitor](docs/demo/bonus.gif)

The GIFs are silent; the videos have sound, which is the point of the game.

## Install

[◀ back to menu](#)

```
pnpm install
pnpm dev
```

Open the printed local address and press any key. The first run walks you through setup, with a live demo of each setting.

To build a static copy: `pnpm build`, then `pnpm preview`.

## How to play

[◀ back to menu](#)

Each asteroid carries a character. Select one, answer it, and the ship fires.

- **Receive**: the selected asteroid sounds its character in Morse; you type what you heard.
- **Visible**: the character is shown on the rock (a learning aid).
- **Send**: the character is shown and you key it back with a paddle.
- **Input**: keyboard typing, or a paddle: iambic A, iambic B or single-paddle (no squeeze). Paddles connect as keyboard keys (Vail, Ctrl, `[` `]`) or as mouse buttons (Lakey).
- **Tunable**: receive speed (WPM), tone, repeat and spacing, asteroid speed, character pool (Koch starter, letters, numerals), paddle speed and lever reversal.
- **Extras**: bonus visitors, high scores with callsigns, saved training progress, a first-run setup that demos each setting live.

Keys: `Tab` selects, `Space` replays, `Esc` pauses, `F2` shows the reference.

## Requirements

[◀ back to menu](#)

- A current desktop browser with sound (tested in Chrome and Firefox).
- Speakers or headphones: receive mode is played entirely by ear.
- To run it yourself: Node.js and [pnpm](https://pnpm.io).
- Optional: a paddle. A Lakey (USB mouse adapter) or a Vail (keyboard keys) works, or play with the keyboard alone.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE).
