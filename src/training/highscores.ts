export interface HighScore {
  score: number;
  /** Epoch ms. */
  at: number;
  wpm: number;
}

export const MAX_HIGH_SCORES = 10;

/** Insert a score into a table; returns the new table (best first) and the entry's rank (0-based) or -1 if it didn't place. */
export function addHighScore(table: HighScore[], entry: HighScore): { table: HighScore[]; rank: number } {
  if (entry.score <= 0) return { table, rank: -1 };
  // Ties rank below existing scores: the earlier achievement keeps the higher slot.
  const sorted = [...table, entry].sort((a, b) => b.score - a.score || a.at - b.at);
  const rank = sorted.indexOf(entry);
  return { table: sorted.slice(0, MAX_HIGH_SCORES), rank: rank < MAX_HIGH_SCORES ? rank : -1 };
}

export function parseHighScores(raw: string | null): HighScore[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((e): e is HighScore =>
        !!e && typeof e.score === 'number' && typeof e.at === 'number' && typeof e.wpm === 'number' && e.score > 0)
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .slice(0, MAX_HIGH_SCORES);
  } catch {
    return [];
  }
}
