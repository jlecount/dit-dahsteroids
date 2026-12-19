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
  /** The target was hinted when the response was made. */
  hinted: boolean;
}

interface TargetState {
  asteroidId: number;
  char: string;
  lastEnd: number | null;
  heard: number;
}

/** Records what the player did; contains no gameplay logic. */
export class TrainingLog {
  readonly attempts: Attempt[] = [];
  private target: TargetState | null = null;

  selectTarget(asteroidId: number | null, char = ''): void {
    this.target = asteroidId === null ? null : { asteroidId, char, lastEnd: null, heard: 0 };
  }

  presentationEnded(asteroidId: number, end: number): void {
    const t = this.target;
    if (!t || t.asteroidId !== asteroidId) return;
    t.lastEnd = end;
    t.heard++;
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
      hinted,
    };
    this.attempts.push(a);
    return a;
  }

  /** Median latency of the last `count` correct answers that followed a finished tone; null when there are none. */
  recentMedianLatency(count: number): number | null {
    const recent: number[] = [];
    for (let i = this.attempts.length - 1; i >= 0 && recent.length < count; i--) {
      const a = this.attempts[i]!;
      if (a.correct && a.latency !== null) recent.push(a.latency);
    }
    return median(recent);
  }

  summary(): { attempts: number; correct: number; accuracy: number; medianLatency: number | null } {
    const correct = this.attempts.filter((a) => a.correct);
    const lat = correct.map((a) => a.latency).filter((l): l is number => l !== null);
    return {
      attempts: this.attempts.length,
      correct: correct.length,
      accuracy: this.attempts.length ? correct.length / this.attempts.length : 0,
      medianLatency: median(lat),
    };
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
