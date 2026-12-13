import { Keyer, type KeyerMode, type Paddle } from './keyer';

export interface PaddleHandlers {
  toneOn(kind: Paddle): void;
  toneOff(): void;
  /** A decoded character; '*' stands for a pattern that matches nothing. */
  character(ch: string): void;
}

export type PaddleDevice = 'both' | 'keys' | 'mouse';
export interface PaddleOptions { wpm: number; mode: KeyerMode; reverse: boolean; device?: PaddleDevice }

export const UNKNOWN_CHAR = '*';

const DIT_CODES = ['ControlLeft', 'BracketLeft'];
const DAH_CODES = ['ControlRight', 'BracketRight'];

/** Which paddle a keyboard event stands for, ignoring any reversal. VBand/Lakey-style adapters send the Ctrl keys. */
export function paddleForCode(code: string): Paddle | null {
  if (DIT_CODES.includes(code)) return 'dit';
  if (DAH_CODES.includes(code)) return 'dah';
  return null;
}

/**
 * Binds a keyer to keyboard-style paddles and drives its clock. Device events
 * are normalised to dit/dah contacts here, so another device type (WebHID,
 * serial) can feed `press`/`release` without touching the keyer.
 */
export class PaddleInput {
  private readonly keyer: Keyer;
  private reverse = false;
  private device: PaddleDevice = 'both';
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(handlers: PaddleHandlers, opts: PaddleOptions, private readonly now: () => number = () => performance.now()) {
    this.reverse = opts.reverse;
    this.device = opts.device ?? 'both';
    this.keyer = new Keyer(
      {
        toneOn: (k) => handlers.toneOn(k),
        toneOff: () => handlers.toneOff(),
        character: (c) => handlers.character(c ?? UNKNOWN_CHAR),
      },
      { wpm: opts.wpm, mode: opts.mode },
    );
  }

  setOptions(opts: PaddleOptions): void {
    this.reverse = opts.reverse;
    this.device = opts.device ?? 'both';
    this.keyer.setOptions({ wpm: opts.wpm, mode: opts.mode });
  }

  /** Handle a keyboard event; returns true if it was a paddle key (caller should preventDefault). */
  key(e: KeyboardEvent, down: boolean): boolean {
    const base = this.device === 'mouse' ? null : paddleForCode(e.code);
    if (!base) return false;
    if (e.repeat) return true;
    this.contact(base, down);
    return true;
  }

  /**
   * Handle a mouse button: Lakey-style adapters present as a USB mouse, left
   * button = dit contact, right button = dah contact. Returns true if it was one.
   */
  mouse(button: number, down: boolean): boolean {
    if (this.device === 'keys') return false;
    const base: Paddle | null = button === 0 ? 'dit' : button === 2 ? 'dah' : null;
    if (!base) return false;
    this.contact(base, down);
    return true;
  }

  /** Whether mouse buttons act as paddle contacts. */
  get usesMouse(): boolean {
    return this.device !== 'keys';
  }

  private contact(base: Paddle, down: boolean): void {
    const p: Paddle = this.reverse ? (base === 'dit' ? 'dah' : 'dit') : base;
    if (down) this.keyer.press(p, this.now());
    else this.keyer.release(p, this.now());
    this.schedule();
  }

  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.keyer.reset();
  }

  private schedule(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const d = this.keyer.nextDeadline;
    if (d === null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.keyer.advance(this.now());
      this.schedule();
    }, Math.max(0, d - this.now()));
  }
}
