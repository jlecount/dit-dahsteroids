import { decodePattern } from '../cw/alphabet';
import { ditSeconds } from '../cw/encoder';
import { LETTER_GAP_UNITS, MAX_ELEMENTS, type ContactKeyer, type KeyerEvents, type Paddle } from './keyer';

export interface StraightKeyerOptions {
  wpm: number;
}

/** A key-down this long, in dit units, or longer is a dah; shorter is a dit. */
const DAH_THRESHOLD_UNITS = 2;

/**
 * Decoder for a straight key: the player times every element by hand. The
 * sidetone follows the contact, each key-down is classed as a dit or a dah by
 * its length, and a silence of the letter gap ends the character. Either
 * contact keys it, so an adapter may wire the key to the dit or the dah line.
 * Pure like `Keyer`: no timers, no audio; the host drives `advance`.
 */
export class StraightKeyer implements ContactKeyer {
  private held: Record<Paddle, boolean> = { dit: false, dah: false };
  private downAt: number | null = null;
  private pattern = '';
  private commitAt: number | null = null;

  constructor(private readonly events: KeyerEvents, private opts: StraightKeyerOptions) {}

  setOptions(opts: StraightKeyerOptions): void {
    this.opts = opts;
  }

  private get unitMs(): number {
    return ditSeconds(this.opts.wpm) * 1000;
  }

  /** The letter-gap deadline while the key is up with a letter in progress, otherwise null. */
  get nextDeadline(): number | null {
    return this.downAt === null ? this.commitAt : null;
  }

  press(p: Paddle, now: number): void {
    this.advance(now);
    this.held[p] = true;
    if (this.downAt !== null) return;
    this.downAt = now;
    this.commitAt = null;
    this.events.toneOn(p);
  }

  release(p: Paddle, now: number): void {
    this.advance(now);
    this.held[p] = false;
    if (this.downAt === null || this.held.dit || this.held.dah) return;
    const length = now - this.downAt;
    this.downAt = null;
    this.events.toneOff();
    if (this.pattern.length >= MAX_ELEMENTS) this.commit();
    this.pattern += length >= DAH_THRESHOLD_UNITS * this.unitMs ? '-' : '.';
    this.commitAt = now + LETTER_GAP_UNITS * this.unitMs;
  }

  /** Commit the letter once the key has been up for the letter gap. */
  advance(now: number): void {
    if (this.downAt === null && this.commitAt !== null && now >= this.commitAt) this.commit();
  }

  /** Drop everything in progress without producing a character (pause, blur). */
  reset(): void {
    if (this.downAt !== null) this.events.toneOff();
    this.held = { dit: false, dah: false };
    this.downAt = null;
    this.pattern = '';
    this.commitAt = null;
  }

  private commit(): void {
    const pattern = this.pattern;
    this.pattern = '';
    this.commitAt = null;
    if (pattern) this.events.character(decodePattern(pattern), pattern);
  }
}
