import type { GameMode } from '../config';
import type { Clock } from '../cw/transmitter';

/**
 * Responsibility: collect the raw facts of how each asteroid or bonus was answered
 * (when it was first selected and first heard, when it was answered, and what the
 * player did in between), on the audio clock. These facts are stored with score
 * events for future scoring versions and analysis; `v1` scoring does not read them.
 */

/** The object an answer fact belongs to. Asteroids and bonuses are counted separately. */
export interface AnswerTarget {
  kind: 'asteroid' | 'bonus';
  id: number;
}

/** What the answer time is measured from: the first sounding of the Morse, or (Send mode) the first selection. */
export type AnswerFrom = 'first_heard' | 'first_selected';

/** A key the player pressed for an object, with its audio-clock time. */
export interface TimedChar {
  char: string;
  at: number;
}

/** Facts of one answered object. All times are audio-clock seconds, rounded to milliseconds. */
export interface AnswerFacts {
  firstSelectedAt: number | null;
  firstHeardAt: number | null;
  answeredAt: number;
  /** `answeredAt` minus the start named by `answerFrom`; null when that start never happened. */
  answerSeconds: number | null;
  answerFrom: AnswerFrom | null;
  /** Presentations that started sounding before the answer, repeats and replays included. */
  presentationsHeard: number;
  /** Replay presses while this object was selected. */
  replays: number;
  /** Reference-chart lookups while this object was selected. */
  lookups: TimedChar[];
  /** Wrong keys typed at this object. */
  wrongAttempts: TimedChar[];
}

type OpenFacts = Omit<AnswerFacts, 'answeredAt' | 'answerSeconds' | 'answerFrom'>;

const toMillis = (t: number): number => Math.round(t * 1000) / 1000;

export class AnswerFactsTracker {
  private readonly open = new Map<string, OpenFacts>();

  constructor(private readonly clock: Clock) {}

  /** The object became the player's target. Only the first time counts. */
  selected(target: AnswerTarget): void {
    const f = this.factsFor(target);
    f.firstSelectedAt ??= this.now();
  }

  /** A presentation of the object's Morse started sounding at `at` (audio clock). */
  heard(target: AnswerTarget, at: number): void {
    const f = this.factsFor(target);
    f.firstHeardAt ??= toMillis(at);
    f.presentationsHeard++;
  }

  replayed(target: AnswerTarget): void {
    this.factsFor(target).replays++;
  }

  lookedUp(target: AnswerTarget, char: string): void {
    this.factsFor(target).lookups.push({ char: char.toUpperCase(), at: this.now() });
  }

  wrong(target: AnswerTarget, typed: string): void {
    this.factsFor(target).wrongAttempts.push({ char: typed.toUpperCase(), at: this.now() });
  }

  /** Drops the object's open facts. Forgetting an object the tracker has not seen is a no-op. */
  forget(target: AnswerTarget): void {
    this.open.delete(keyOf(target));
  }

  /** The object was answered correctly now: return its facts and forget it. */
  answer(target: AnswerTarget, mode: GameMode): AnswerFacts {
    const f = this.factsFor(target);
    this.open.delete(keyOf(target));
    const answeredAt = this.now();
    const answerFrom: AnswerFrom = mode === 'send' ? 'first_selected' : 'first_heard';
    const start = answerFrom === 'first_selected' ? f.firstSelectedAt : f.firstHeardAt;
    return {
      ...f,
      answeredAt,
      answerSeconds: start === null ? null : toMillis(answeredAt - start),
      answerFrom: start === null ? null : answerFrom,
    };
  }

  private now(): number {
    return toMillis(this.clock.now());
  }

  private factsFor(target: AnswerTarget): OpenFacts {
    const key = keyOf(target);
    let f = this.open.get(key);
    if (!f) {
      f = { firstSelectedAt: null, firstHeardAt: null, presentationsHeard: 0, replays: 0, lookups: [], wrongAttempts: [] };
      this.open.set(key, f);
    }
    return f;
  }
}

const keyOf = (t: AnswerTarget): string => `${t.kind}:${t.id}`;
