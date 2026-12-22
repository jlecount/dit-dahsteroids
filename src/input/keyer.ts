import { decodePattern } from '../cw/alphabet';
import { ditSeconds } from '../cw/encoder';

export type Paddle = 'dit' | 'dah';
/** a/b: iambic (squeeze alternates). single: a single-lever paddle, no squeeze alternation. */
export type IambicMode = 'a' | 'b' | 'single';
/** Every keyer the player can choose: an iambic mode, or a straight key timed by hand. */
export type KeyerMode = IambicMode | 'straight';

/** What a keyer offers its host: contact changes in, a clock to drive, a reset. */
export interface ContactKeyer {
  readonly nextDeadline: number | null;
  press(p: Paddle, now: number): void;
  release(p: Paddle, now: number): void;
  advance(now: number): void;
  reset(): void;
}

export interface KeyerEvents {
  /** A sidetone element begins. */
  toneOn(kind: Paddle): void;
  toneOff(): void;
  /** A character is complete. `char` is undefined when the pattern matches nothing. */
  character(char: string | undefined, pattern: string): void;
}

export interface KeyerOptions {
  wpm: number;
  mode: IambicMode;
}

/** Silence after a tone, in dit units, that ends a character. */
export const LETTER_GAP_UNITS = 3;
/** Longest pattern we will keep; anything longer is flushed as unknown. */
export const MAX_ELEMENTS = 8;

type Phase = 'idle' | 'tone' | 'gap';

/**
 * Iambic keyer for a dual-lever paddle. Pure: it owns no timers and no audio.
 * The host feeds it `press`/`release` with a millisecond timestamp and calls
 * `advance(now)` often enough (a few ms) for deadlines to fire on time.
 *
 * Both modes have dit/dah memory (a press while busy is owed one element).
 * Mode B additionally owes the opposite element if the paddles were squeezed
 * at any time during the element just sent.
 */
export class Keyer implements ContactKeyer {
  private phase: Phase = 'idle';
  private deadline = 0;
  private current: Paddle = 'dit';
  private held: Record<Paddle, boolean> = { dit: false, dah: false };
  private memory: Record<Paddle, boolean> = { dit: false, dah: false };
  private squeezed = false;
  private pattern = '';
  private commitAt: number | null = null;

  constructor(private readonly events: KeyerEvents, private opts: KeyerOptions) {}

  setOptions(opts: KeyerOptions): void {
    this.opts = opts;
  }

  private get unitMs(): number {
    return ditSeconds(this.opts.wpm) * 1000;
  }

  /** The next time `advance` has work to do, or null when the keyer is idle. */
  get nextDeadline(): number | null {
    if (this.phase !== 'idle') return this.deadline;
    return this.commitAt;
  }

  press(p: Paddle, now: number): void {
    this.advance(now);
    if (this.held[p]) return;
    this.held[p] = true;
    if (this.phase === 'idle') {
      this.startElement(p, now);
    } else {
      this.memory[p] = true;
      if (this.held.dit && this.held.dah) this.squeezed = true;
    }
  }

  release(p: Paddle, now: number): void {
    this.advance(now);
    this.held[p] = false;
  }

  /** Fire every deadline at or before `now`. */
  advance(now: number): void {
    for (;;) {
      if (this.phase === 'tone' && now >= this.deadline) {
        this.events.toneOff();
        this.phase = 'gap';
        this.deadline += this.unitMs;
        this.commitAt = this.deadline + (LETTER_GAP_UNITS - 1) * this.unitMs;
      } else if (this.phase === 'gap' && now >= this.deadline) {
        const next = this.chooseNext();
        if (next) this.startElement(next, this.deadline);
        else this.phase = 'idle';
      } else if (this.phase === 'idle' && this.commitAt !== null && now >= this.commitAt) {
        this.commit();
      } else return;
    }
  }

  /** Drop everything in progress without producing a character (pause, blur). */
  reset(): void {
    if (this.phase === 'tone') this.events.toneOff();
    this.phase = 'idle';
    this.held = { dit: false, dah: false };
    this.memory = { dit: false, dah: false };
    this.squeezed = false;
    this.pattern = '';
    this.commitAt = null;
  }

  private chooseNext(): Paddle | null {
    const same = this.current;
    const opp: Paddle = same === 'dit' ? 'dah' : 'dit';
    if (this.opts.mode === 'single') {
      if (this.held[same]) { this.memory[opp] = false; return same; }
      if (this.held[opp] || this.memory[opp]) return opp;
      return this.memory[same] ? same : null;
    }
    const wantOpp = this.held[opp] || this.memory[opp] || (this.opts.mode === 'b' && this.squeezed);
    const wantSame = this.held[same] || this.memory[same];
    return wantOpp ? opp : wantSame ? same : null;
  }

  private startElement(p: Paddle, at: number): void {
    this.current = p;
    this.memory[p] = false;
    this.squeezed = this.held.dit && this.held.dah;
    this.commitAt = null;
    if (this.pattern.length >= MAX_ELEMENTS) this.commit();
    this.pattern += p === 'dit' ? '.' : '-';
    this.phase = 'tone';
    this.deadline = at + this.unitMs * (p === 'dit' ? 1 : 3);
    this.events.toneOn(p);
  }

  private commit(): void {
    const pattern = this.pattern;
    this.pattern = '';
    this.commitAt = null;
    if (pattern) this.events.character(decodePattern(pattern), pattern);
  }
}
