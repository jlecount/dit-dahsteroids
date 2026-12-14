import type { CwAudio } from '../cw/audio';
import type { Theme } from '../render/theme';
import { loadConsoleAssets, startConsoleScene } from './introConsole';
import { IntroAudio } from './introAudio';
import { startIntroScene } from './introScene';

/** Green-screen teletype intro: pages of dialog that type themselves out, some over an animated top panel. */

export interface TtyLine {
  who: string;
  /** `*word*` renders bold italic. */
  text: string;
  /** Pause before the line starts typing (ms). */
  pre?: number;
  /** Start no earlier than this many ms after the page begins (overrides `pre`). */
  at?: number;
  /** Hold the line until the scene signals this event (e.g. 'ready'). */
  waitFor?: 'ready';
  /** Milliseconds per character; smaller is faster. */
  speed?: number;
}

export interface Page {
  /** Animated panel above the dialog; none means the dialog fills the screen. */
  top?: 'swarm' | 'console';
  lines: readonly TtyLine[];
  /** Hold after the last line finishes (ms). */
  hold?: number;
}

export const PAGES: readonly Page[] = [
  // 1. The swarm.
  {
    top: 'swarm',
    hold: 1800,
    lines: [
      { who: 'CAPT', text: 'Lead us into the asteroid belt.', pre: 1100 },
      { who: 'ENG', text: 'Um, right now?', pre: 900 },
      { who: 'CAPT', text: 'Make It So.', pre: 1100 },
      { who: 'ENG', text: '*RIGHT* now?', pre: 300, speed: 40 },
      { who: 'CAPT', text: 'Are the engines working?', pre: 1200 },
      { who: 'PILOT', text: 'Setting a course now, Captain.', pre: 1300 },
    ],
  },
  // 2. The engineer's log. DRAFT: placeholder wording until the real log is written.
  {
    hold: 2200,
    lines: [
      { who: 'LOG', text: 'Fifteen minutes into the asteroid belt, navigation went offline.', pre: 900 },
      { who: 'LOG', text: 'Thrust still works. The ship is rotating. Randomly.', pre: 1000 },
      { who: 'LOG', text: 'Nobody is thrilled.', pre: 1000 },
    ],
  },
  // 3. The bright idea. DRAFT.
  {
    hold: 2200,
    lines: [
      { who: 'ENG', text: 'Wait.', pre: 900 },
      { who: 'ENG', text: 'Wait wait wait.', pre: 700 },
      { who: 'ENG', text: "Let's juice the comms array.", pre: 900, speed: 45 },
      { who: 'ENG', text: 'If we can get 2000x the power, we can microwave some rocks.', pre: 900, speed: 45 },
      { who: 'ENG', text: 'Like a Hot Pocket, but the pocket is an asteroid.', pre: 900, speed: 45 },
      { who: 'ENG', text: 'Reroute Mr. Fusion to the comms array and we should get close to 1.21 GW RF out.', pre: 900, speed: 40 },
      { who: 'ENG', text: 'Superconducting waveguides, cooled to 4.2 kelvin.', pre: 900, speed: 45 },
      { who: 'ENG', text: '*hack, hack, hack*', pre: 1100 },
    ],
  },
  // 4. The console.
  {
    top: 'console',
    hold: 3200,
    lines: [
      { who: 'ENG', text: 'Okay. Okay okay okay.', at: 800, speed: 48 },
      { who: 'ENG', text: 'Chillers first. Do not cook the waveguides.', at: 3400, speed: 48 },
      { who: 'ENG', text: 'Reactor to 115%. The manual says this is possible. That\'s fine.', at: 6200, speed: 44 },
      { who: 'ENG', text: 'Gyrotrons coming up.', at: 11000, speed: 48 },
      { who: 'ENG', text: 'VFO to 2.450. Do not drift.', at: 15800, speed: 48 },
      // The reflected-power spike peaks around 18 s and settles by about 22 s.
      { who: 'ENG', text: "SWR... ooh, please don't kill me... settling down. Thank god.", at: 18200, speed: 42 },
      // Quiet while the status screen fills in.
      { who: 'ENG', text: 'Oh. *Oh.* Is that a one-point-one?', at: 27200, speed: 48 },
      { who: 'ENG', text: '*IT WORKS!*', waitFor: 'ready', pre: 1700, speed: 90 },
      { who: 'ENG', text: "1.21 GW, on the mark! Let's shoot some asteroids.", pre: 1300, speed: 48 },
    ],
  },
];

const BASE_SPEED = 65;

/** Delay after typing one character: punctuation gets a beat. */
export function charDelay(ch: string, speed = BASE_SPEED): number {
  if (ch === ',') return speed + 220;
  if (ch === '.' || ch === '?' || ch === '!') return speed + 380;
  return speed;
}

export interface Segment { text: string; em: boolean }

/** Splits `*emphasis*` markers into segments; the markers themselves are not shown. */
export function parseMarkup(src: string): Segment[] {
  return src.split('*').map((text, i) => ({ text, em: i % 2 === 1 })).filter((s) => s.text !== '');
}

/**
 * Plays the pages inside `host`. A key (or click) finishes the line being typed; pressing again
 * moves to the next page; Esc skips the whole intro. Calls `done` exactly once.
 * The first screen waits for a key so the browser allows sound; `getAudio` is called then.
 * `startAt` is the index of the first page to play (for jumping straight to a scene).
 */
export function playIntro(host: HTMLElement, pages: readonly Page[], done: () => void, theme: Theme, getAudio: () => CwAudio, startAt = 0): void {
  const screen = document.createElement('div');
  screen.id = 'tty';
  const top = document.createElement('canvas');
  top.className = 'tty-top';
  const out = document.createElement('div');
  out.className = 'tty-out';
  const hint = document.createElement('div');
  hint.className = 'tty-hint';
  screen.append(top, out, hint);
  host.append(screen);

  const consoleAssets = loadConsoleAssets(import.meta.env.BASE_URL);

  let started = false;
  let over = false;
  let pageIx = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopScene: (() => void) | null = null;
  /** Set while the console is showing: lets the viewer scroll the picture. */
  let scrollConsole: ((cssPixels: number) => void) | null = null;
  let introAudio: IntroAudio | null = null;
  let lineIx = 0;
  let pageStart = 0;
  let typing: { show: (n: number) => void; total: number } | null = null;
  let waiting = false;
  const signals = new Set<string>();
  const cursor = document.createElement('span');
  cursor.className = 'tty-cursor';
  cursor.textContent = '█';

  const finish = (): void => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    stopScene?.();
    introAudio?.stop();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    screen.remove();
    done();
  };

  const signal = (name: string): void => {
    signals.add(name);
    if (waiting) {
      waiting = false;
      nextLine();
    }
  };

  const nextPage = (): void => {
    clearTimeout(timer);
    stopScene?.();
    stopScene = null;
    scrollConsole = null;
    hint.textContent = 'any key: skip to the game';
    typing = null;
    waiting = false;
    signals.clear();
    pageIx++;
    const page = pages[pageIx];
    if (!page) {
      finish();
      return;
    }
    out.replaceChildren();
    lineIx = 0;
    pageStart = performance.now();
    screen.classList.toggle('tty-full', !page.top);
    if (page.top === 'swarm') stopScene = startIntroScene(top, theme);
    else if (page.top === 'console') {
      introAudio ??= new IntroAudio(getAudio());
      const ia = introAudio;
      ia.startBed();
      const scene = startConsoleScene(top, consoleAssets, { cue: (k) => ia.cue(k), ready: () => signal('ready') });
      scrollConsole = scene.scrollBy;
      hint.textContent = 'scroll or drag: look around · any other key: skip to the game';
      const stopVisual = scene;
      stopScene = () => {
        stopVisual();
        ia.stop();
      };
    }
    nextLine();
  };

  const nextLine = (): void => {
    const page = pages[pageIx]!;
    const line = page.lines[lineIx];
    if (!line) {
      if (pageIx === pages.length - 1) {
        // Last page: let the visuals play out and wait for the player.
        timer = setTimeout(showBeginPrompt, page.hold ?? 1500);
      } else {
        timer = setTimeout(nextPage, page.hold ?? 1500);
      }
      return;
    }
    if (line.waitFor && !signals.has(line.waitFor)) {
      waiting = true;
      return;
    }
    const delay = line.at !== undefined && !line.waitFor ? Math.max(0, line.at - (performance.now() - pageStart)) : (line.pre ?? 500);
    timer = setTimeout(startLine, delay);
  };

  const showBeginPrompt = (): void => {
    const prompt = document.createElement('div');
    prompt.className = 'tty-begin';
    prompt.innerHTML = '<span class="tty-cursor">█</span> HIT ANY KEY TO BEGIN';
    cursor.remove();
    out.append(prompt);
    while (out.children.length > 1 && out.scrollHeight > out.clientHeight) out.firstElementChild?.remove();
    hint.textContent = 'any key: begin the game';
  };

  const startLine = (): void => {
    const line = pages[pageIx]!.lines[lineIx]!;
    const row = document.createElement('div');
    const who = document.createElement('span');
    who.className = 'tty-who';
    who.textContent = `${line.who}> `;
    const text = document.createElement('span');
    row.append(who, text, cursor);
    out.append(row);
    // Keep the newest lines in view: drop the oldest if the pane is full.
    while (out.children.length > 1 && out.scrollHeight > out.clientHeight) out.firstElementChild?.remove();
    const segs = parseMarkup(line.text);
    const plain = segs.map((s) => s.text).join('');
    const show = (n: number): void => {
      let left = n;
      text.replaceChildren(
        ...segs.flatMap((s): Node[] => {
          if (left <= 0) return [];
          const part = s.text.slice(0, left);
          left -= part.length;
          if (!s.em) return [document.createTextNode(part)];
          const b = document.createElement('b');
          b.className = 'tty-em';
          b.textContent = part;
          return [b];
        }),
      );
    };
    typing = { show, total: plain.length };
    let pos = 0;
    const tick = (): void => {
      if (!typing) return;
      pos++;
      show(pos);
      if (pos >= plain.length) {
        typing = null;
        lineIx++;
        nextLine();
        return;
      }
      timer = setTimeout(tick, charDelay(plain[pos - 1]!, line.speed));
    };
    timer = setTimeout(tick, line.speed ?? BASE_SPEED);
  };

  /** Any key or click once the intro is running goes straight to the game. */
  const advance = (): void => {
    if (started) finish();
  };

  const begin = (): void => {
    started = true;
    hint.textContent = 'any key: skip to the game';
    out.replaceChildren();
    const audio = getAudio();
    void audio.resume();
    pageIx = Math.min(Math.max(0, startAt), pages.length - 1) - 1;
    nextPage();
  };

  const SCROLL_KEYS: Record<string, number> = { ArrowUp: -40, ArrowDown: 40, PageUp: -200, PageDown: 200 };
  const onKey = (e: KeyboardEvent): void => {
    const step = SCROLL_KEYS[e.key];
    if (step !== undefined && started && scrollConsole) {
      e.preventDefault();
      e.stopPropagation();
      scrollConsole(step);
      return;
    }
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key) || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') finish();
    else if (!started) begin();
    else advance();
  };
  // Pointer on the console picture drags it to look around; it never skips (a keystroke does that).
  let dragY: number | null = null;
  const onPointer = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    if (!started) begin();
    else if (scrollConsole && e.target === top) dragY = (e as PointerEvent).clientY;
    else advance();
  };
  const onMove = (e: PointerEvent): void => {
    if (dragY === null) return;
    scrollConsole?.(dragY - e.clientY);
    dragY = e.clientY;
  };
  const onUp = (): void => { dragY = null; };
  top.addEventListener('wheel', (e) => {
    if (!scrollConsole) return;
    e.preventDefault();
    scrollConsole(e.deltaY);
  }, { passive: false });
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);

  // Gate: a key press is needed before the browser lets us make sound.
  screen.classList.add('tty-full');
  const gate = document.createElement('div');
  gate.className = 'tty-gate';
  gate.innerHTML = '<span class="tty-cursor">█</span> PRESS ANY KEY TO BEGIN TRANSMISSION';
  out.append(gate);
  hint.textContent = 'esc: skip intro';

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onPointer, true);
}

/** Reads `?intro=console` or `?intro=<page number, 1-based>` from a query string: the page to start on. */
export function introStartPage(search: string, pages: readonly Page[]): number {
  const v = new URLSearchParams(search).get('intro');
  if (!v) return 0;
  if (v === 'console') return Math.max(0, pages.findIndex((p) => p.top === 'console'));
  if (v === 'swarm') return Math.max(0, pages.findIndex((p) => p.top === 'swarm'));
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(Math.max(1, n), pages.length) - 1 : 0;
}
