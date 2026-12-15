import { render } from './encoder';

/** Where tones actually go. Production: Web Audio. Tests: a recorder. */
export interface ToneSink {
  /** Schedule a tone. Times are on the same clock as {@link Clock.now}. */
  tone(start: number, duration: number, frequency: number): void;
  /** Silence everything scheduled or sounding, quickly and without a click. */
  cancel(): void;
}

export interface Clock {
  /** Monotonic seconds. In production this is the audio clock. */
  now(): number;
}

export interface TransmitOptions {
  wpm: number;
  frequency: number;
  extraCharUnits?: number;
  /** Silence between the end of one presentation and the start of the next. */
  repeatGap: number;
  /** Total presentations before stopping; 0 means repeat until cancelled. */
  maxPresentations: number;
  /** Delay before the first presentation starts. */
  delay?: number;
  /** Called once when a presentation starts sounding (never for one cancelled before it sounds). */
  onStart?: (info: PresentationStart) => void;
  /** Called when a presentation finishes (never for cancelled ones). */
  onComplete?: (info: PresentationInfo) => void;
}

export interface PresentationStart {
  start: number;
  /** Which presentation of this run is starting, counting from 1. */
  count: number;
}

export interface PresentationInfo {
  start: number;
  end: number;
  /** Completed presentations in this run, including this one. */
  count: number;
}

/**
 * Plays one text repeatedly on one sink. Driven by `update()` from the game
 * loop, but all tone timing is scheduled on the audio clock up front, so frame
 * jitter never affects the dits and dahs themselves.
 */
export class Transmitter {
  private opts: TransmitOptions | null = null;
  private text = '';
  private current: { start: number; end: number; startReported: boolean } | null = null;
  private count = 0;

  constructor(
    private readonly sink: ToneSink,
    private readonly clock: Clock,
  ) {}

  get active(): boolean {
    return this.opts !== null;
  }

  /** End time of the presentation sounding or scheduled right now, if any. */
  get currentEnd(): number | null {
    return this.current?.end ?? null;
  }

  /** True while a presentation is actually sounding (not merely scheduled). */
  get sounding(): boolean {
    const c = this.current;
    if (!c) return false;
    const now = this.clock.now();
    return now >= c.start && now < c.end;
  }

  start(text: string, opts: TransmitOptions): void {
    this.cancel();
    this.opts = opts;
    this.text = text;
    this.count = 0;
    this.schedule(this.clock.now() + (opts.delay ?? 0));
  }

  cancel(): void {
    if (this.opts) this.sink.cancel();
    this.opts = null;
    this.current = null;
  }

  update(): void {
    const opts = this.opts;
    const cur = this.current;
    if (!opts || !cur) return;
    const now = this.clock.now();
    if (!cur.startReported && now >= cur.start) {
      cur.startReported = true;
      opts.onStart?.({ start: cur.start, count: this.count + 1 });
      // onStart may have cancelled or restarted us.
      if (this.opts !== opts || this.current !== cur) return;
    }
    if (now < cur.end) return;

    this.count++;
    this.current = null;
    opts.onComplete?.({ start: cur.start, end: cur.end, count: this.count });
    // onComplete may have cancelled or restarted us.
    if (this.opts !== opts || this.current) return;

    if (opts.maxPresentations > 0 && this.count >= opts.maxPresentations) {
      this.opts = null;
      return;
    }
    this.schedule(Math.max(now, cur.end + opts.repeatGap));
  }

  private schedule(start: number): void {
    const opts = this.opts!;
    const r = render(this.text, opts);
    for (const seg of r.tones) {
      this.sink.tone(start + seg.start, seg.duration, opts.frequency);
    }
    this.current = { start, end: start + r.duration, startReported: false };
  }
}
