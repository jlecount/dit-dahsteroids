// Defines the answer record a level rule reads and the interface a level rule implements.
// Imports no engine module; the engine imports this module.

/** Throws unless `window` is a positive integer. */
function assertWindow(window: number): void {
  if (!Number.isInteger(window) || window < 1) {
    throw new Error(`window must be a positive integer, got ${window}`);
  }
}

/** Per-character answer results within one level, in answer order. */
export class AnswerTally {
  private readonly results = new Map<string, boolean[]>();

  /** Appends one answer result for `char`. */
  record(char: string, correct: boolean): void {
    const existing = this.results.get(char);
    if (existing) {
      existing.push(correct);
    } else {
      this.results.set(char, [correct]);
    }
  }

  /** Number of answers recorded for `char`. */
  answers(char: string): number {
    return this.results.get(char)?.length ?? 0;
  }

  /** Fraction correct over the last `window` answers for `char`; 0 when there are none. */
  recentAccuracy(char: string, window: number): number {
    assertWindow(window);
    const results = this.results.get(char) ?? [];
    const recent = results.slice(-window);
    if (recent.length === 0) return 0;
    return recent.filter(Boolean).length / recent.length;
  }

  /** The last `window` results for `char`, oldest first; fewer when fewer were recorded. */
  recent(char: string, window: number): boolean[] {
    assertWindow(window);
    return (this.results.get(char) ?? []).slice(-window);
  }
}

/** What the player still needs for the next level once it is close; read by the strip and the almost-there message. */
export type LevelClose =
  | { kind: 'time'; secondsLeft: number }
  | { kind: 'letter'; char: string; moreRight: number };

/** Progress toward the next level: `fill` in 0..1, and the close-to-goal hint when one applies. */
export interface LevelProgress {
  fill: number;
  close: LevelClose | null;
}

export interface LevelRule {
  /** The next level's pool when the current level is complete; null to stay in this level. */
  nextPool(pool: readonly string[], tally: AnswerTally, levelSeconds: number): string[] | null;

  /** Progress toward the next level; null when the pool has no next level. */
  progress(pool: readonly string[], tally: AnswerTally, levelSeconds: number): LevelProgress | null;
}
