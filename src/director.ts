import type { Config } from './config';
import type { AnswerTarget } from './game/answer-facts';
import type { Asteroid } from './game/asteroid';
import type { Clock, ToneSink } from './cw/transmitter';
import { Transmitter } from './cw/transmitter';
import { isSupported } from './cw/alphabet';
import type { TrainingLog } from './training/log';

const SELECT_DELAY = 0.2;
const RESUME_DELAY = 0.7;
/** Bonus letters sound a fourth above the sidetone so they stand apart from the target. */
const BONUS_PITCH = 1.33;
/** Number of plays of the level intro character. */
export const LEVEL_INTRO_PLAYS = 3;
/** Seconds of silence between the end of one intro play and the start of the next. */
const LEVEL_INTRO_GAP = 1;
/** Seconds between the start of the intro and the first play. */
const LEVEL_INTRO_DELAY = 0.6;

/**
 * Decides what is audible. Only the selected asteroid transmits; changing the
 * target cancels the old playback; reference playback pre-empts the target's
 * and the target resumes afterwards.
 */
export class Director {
  private readonly target: Transmitter;
  private readonly reference: Transmitter;
  private readonly bonus: Transmitter | null;
  private selected: Asteroid | null = null;
  private referenceMode = false;
  private referencePlaying = false;
  /** True from `playLevelIntro` until its last play ends or `stopAll` cancels it. */
  private levelIntroPlaying = false;
  /** A bonus letter waiting for the target/reference to finish sounding. */
  private bonusPending: { id: number; char: string } | null = null;
  private bonusPlaying = false;
  /** Whether the target should be restarted when the bonus letter ends. */
  private resumeTarget = false;

  constructor(
    targetSink: ToneSink,
    referenceSink: ToneSink,
    private readonly clock: Clock,
    private readonly log: TrainingLog,
    private config: Config,
    /** A presentation of an asteroid's or bonus's Morse started sounding at `at` (audio clock). */
    private readonly onHeard: (target: AnswerTarget, at: number) => void,
    bonusSink?: ToneSink,
  ) {
    this.target = new Transmitter(targetSink, clock);
    this.reference = new Transmitter(referenceSink, clock);
    this.bonus = bonusSink ? new Transmitter(bonusSink, clock) : null;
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
    if (!on && !this.levelIntroPlaying) {
      this.reference.cancel();
      this.referencePlaying = false;
      this.playTarget(RESUME_DELAY);
    }
  }

  /** Play a character on request; returns false if it isn't playable. */
  lookup(ch: string): boolean {
    if (!isSupported(ch) || this.levelIntroPlaying) return false;
    this.target.cancel();
    this.dropBonus();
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

  /**
   * Play `char` LEVEL_INTRO_PLAYS times on the reference transmitter, in every
   * mode. `onDone` runs once, after the last play ends. `stopAll`, or a newer
   * intro, cancels this intro without calling `onDone`.
   */
  playLevelIntro(char: string, onDone: () => void): void {
    if (!isSupported(char)) throw new Error(`Cannot play level intro for "${char}"`);
    this.stopAll();
    this.levelIntroPlaying = true;
    this.reference.start(char.toUpperCase(), {
      wpm: this.config.wpm,
      frequency: this.config.sidetone,
      extraCharUnits: this.config.extraCharUnits,
      repeatGap: LEVEL_INTRO_GAP,
      maxPresentations: LEVEL_INTRO_PLAYS,
      delay: LEVEL_INTRO_DELAY,
      onComplete: (info) => {
        if (info.count < LEVEL_INTRO_PLAYS) return;
        this.levelIntroPlaying = false;
        onDone();
      },
    });
  }

  stopAll(): void {
    this.target.cancel();
    this.reference.cancel();
    this.dropBonus();
    this.referencePlaying = false;
    this.levelIntroPlaying = false;
  }

  update(): void {
    this.target.update();
    this.reference.update();
    this.bonus?.update();
    this.tryStartBonus();
  }

  /**
   * Sound a bonus object's letter once (receive mode only). It never overlaps
   * the target or a reference lookup: if one is sounding, the bonus waits for
   * it to end, and the target is held back until the bonus letter finishes.
   */
  playBonus(bonus: { id: number; char: string }): void {
    if (!this.bonus || this.config.mode === 'send') return;
    if (this.bonusPending !== null || this.bonusPlaying) return;
    this.bonusPending = bonus;
    this.tryStartBonus();
  }

  /** The bonus left or was collected: silence it and let the target carry on. */
  stopBonus(): void {
    const wasPlaying = this.bonusPlaying;
    this.dropBonus();
    if (wasPlaying && this.resumeTarget && !this.referencePlaying) this.playTarget(RESUME_DELAY);
  }

  private dropBonus(): void {
    this.bonus?.cancel();
    this.bonusPending = null;
    this.bonusPlaying = false;
  }

  private tryStartBonus(): void {
    const pending = this.bonusPending;
    if (pending === null || !this.bonus) return;
    if (this.target.sounding || this.referencePlaying || this.levelIntroPlaying) return;
    this.bonusPending = null;
    this.bonusPlaying = true;
    this.resumeTarget = this.target.active;
    this.target.cancel();
    this.bonus.start(pending.char, {
      wpm: this.config.wpm,
      frequency: this.config.sidetone * BONUS_PITCH,
      extraCharUnits: this.config.extraCharUnits,
      repeatGap: 1,
      maxPresentations: 1,
      delay: 0.1,
      onStart: (s) => this.onHeard({ kind: 'bonus', id: pending.id }, s.start),
      onComplete: () => {
        this.bonusPlaying = false;
        if (this.resumeTarget && !this.referencePlaying) this.playTarget(RESUME_DELAY);
      },
    });
  }

  /** Play the selected asteroid's character again from the start. */
  replay(): boolean {
    if (this.referencePlaying || this.levelIntroPlaying || !this.selected || this.config.mode === 'send') return false;
    this.target.cancel();
    this.playTarget(SELECT_DELAY);
    return true;
  }

  private playTarget(delay: number): void {
    const a = this.selected;
    if (!a || this.config.mode === 'send' || this.levelIntroPlaying) return;
    if (this.bonusPlaying) {
      this.resumeTarget = true; // hold off; restarts when the bonus letter ends
      return;
    }
    this.target.start(a.char, {
      wpm: this.config.wpm,
      frequency: this.config.sidetone,
      extraCharUnits: this.config.extraCharUnits,
      repeatGap: this.config.repeatGap,
      maxPresentations: this.config.playback === 'once' ? 1 : this.config.maxRepeats,
      delay,
      onStart: (s) => this.onHeard({ kind: 'asteroid', id: a.id }, s.start),
      onComplete: (info) => this.log.presentationEnded(a.id, info.end),
    });
  }
}
