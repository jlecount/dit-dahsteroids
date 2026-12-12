import type { Config } from './config';
import type { Asteroid } from './game/asteroid';
import type { Clock, ToneSink } from './cw/transmitter';
import { Transmitter } from './cw/transmitter';
import { isSupported } from './cw/alphabet';
import type { TrainingLog } from './training/log';

const SELECT_DELAY = 0.2;
const RESUME_DELAY = 0.7;

/**
 * Decides what is audible. Only the selected asteroid transmits; changing the
 * target cancels the old playback; reference playback pre-empts the target's
 * and the target resumes afterwards.
 */
export class Director {
  private readonly target: Transmitter;
  private readonly reference: Transmitter;
  private selected: Asteroid | null = null;
  private referenceMode = false;
  private referencePlaying = false;

  constructor(
    targetSink: ToneSink,
    referenceSink: ToneSink,
    private readonly clock: Clock,
    private readonly log: TrainingLog,
    private config: Config,
  ) {
    this.target = new Transmitter(targetSink, clock);
    this.reference = new Transmitter(referenceSink, clock);
  }

  setConfig(config: Config): void {
    this.config = config;
  }

  get inReferenceMode(): boolean {
    return this.referenceMode;
  }

  select(a: Asteroid | null): void {
    this.selected = a;
    this.log.selectTarget(a?.id ?? null, a?.char ?? '');
    this.target.cancel();
    if (a && !this.referencePlaying) this.playTarget(SELECT_DELAY);
  }

  setReferenceMode(on: boolean): void {
    this.referenceMode = on;
    if (!on) {
      this.reference.cancel();
      this.referencePlaying = false;
      this.playTarget(RESUME_DELAY);
    }
  }

  /** Play a character on request; returns false if it isn't playable. */
  lookup(ch: string): boolean {
    if (!isSupported(ch)) return false;
    this.target.cancel();
    this.referencePlaying = true;
    this.log.recordReference(this.clock.now(), ch.toUpperCase());
    this.reference.start(ch.toUpperCase(), {
      wpm: this.config.wpm,
      frequency: this.config.sidetone,
      extraCharUnits: this.config.extraCharUnits,
      repeatGap: 1,
      maxPresentations: 1,
      onComplete: () => {
        this.referencePlaying = false;
        this.playTarget(RESUME_DELAY);
      },
    });
    return true;
  }

  stopAll(): void {
    this.target.cancel();
    this.reference.cancel();
    this.referencePlaying = false;
  }

  update(): void {
    this.target.update();
    this.reference.update();
  }

  /** Play the selected asteroid's character again from the start. */
  replay(): void {
    if (this.referencePlaying) return;
    this.target.cancel();
    this.playTarget(SELECT_DELAY);
  }

  private playTarget(delay: number): void {
    const a = this.selected;
    if (!a || this.config.mode !== 'receive') return;
    this.target.start(a.char, {
      wpm: this.config.wpm,
      frequency: this.config.sidetone,
      extraCharUnits: this.config.extraCharUnits,
      repeatGap: this.config.repeatGap,
      maxPresentations: this.config.playback === 'once' ? 1 : this.config.maxRepeats,
      delay,
      onComplete: (info) => this.log.presentationEnded(a.id, info.end),
    });
  }
}
