export interface Attempt {
  /** Seconds on the shared clock when the response was made. */
  time: number;
  asteroidId: number;
  expected: string;
  typed: string;
  correct: boolean;
  /**
   * Response time minus the end of the most recent transmission of the target.
   * Negative when the player answered before the sound finished (kept, flagged).
   */
  latency: number | null;
  early: boolean;
  /** Complete presentations heard before this response. */
  heard: number;
  /** Reference lookups made since this target was selected. */
  referenceUses: number;
  /** The target was hinted when the response was made. */
  hinted: boolean;
}

export interface ReferenceUse {
  time: number;
  char: string;
}

interface TargetState {
  asteroidId: number;
  char: string;
  lastEnd: number | null;
  heard: number;
  referenceUses: number;
}

/** Records what the player did; contains no gameplay logic. */
export class TrainingLog {
  readonly attempts: Attempt[] = [];
  readonly references: ReferenceUse[] = [];
  private target: TargetState | null = null;

  selectTarget(asteroidId: number | null, char = ''): void {
    this.target = asteroidId === null ? null : { asteroidId, char, lastEnd: null, heard: 0, referenceUses: 0 };
  }

  presentationEnded(asteroidId: number, end: number): void {
    const t = this.target;
    if (!t || t.asteroidId !== asteroidId) return;
    t.lastEnd = end;
    t.heard++;
  }

  recordReference(time: number, char: string): void {
    this.references.push({ time, char });
    if (this.target) this.target.referenceUses++;
  }

  recordAttempt(time: number, typed: string, hinted: boolean): Attempt | null {
    const t = this.target;
    if (!t) return null;
    const latency = t.lastEnd === null ? null : time - t.lastEnd;
    const a: Attempt = {
      time,
      asteroidId: t.asteroidId,
      expected: t.char,
      typed: typed.toUpperCase(),
      correct: typed.toUpperCase() === t.char,
      latency,
      early: latency !== null && latency < 0,
      heard: t.heard,
      referenceUses: t.referenceUses,
      hinted,
    };
    this.attempts.push(a);
    return a;
  }

  summary(): { attempts: number; correct: number; accuracy: number; medianLatency: number | null; referenceUses: number } {
    const correct = this.attempts.filter((a) => a.correct);
    const lat = correct.map((a) => a.latency).filter((l): l is number => l !== null).sort((x, y) => x - y);
    const mid = Math.floor(lat.length / 2);
    const median = lat.length === 0 ? null : lat.length % 2 ? lat[mid]! : (lat[mid - 1]! + lat[mid]!) / 2;
    return {
      attempts: this.attempts.length,
      correct: correct.length,
      accuracy: this.attempts.length ? correct.length / this.attempts.length : 0,
      medianLatency: median,
      referenceUses: this.references.length,
    };
  }
}
