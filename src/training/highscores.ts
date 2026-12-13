export interface HighScore {
  score: number;
  /** Epoch ms. */
  at: number;
  wpm: number;
  /** Callsign or other identifier; absent for anonymous scores. */
  name?: string;
}

export const MAX_NAME_LENGTH = 12;

/** Callsign-style identifier: upper-case letters, digits, '/' and '-', trimmed and capped. May be empty. */
export function cleanName(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, MAX_NAME_LENGTH);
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
      .map((e) => (typeof e.name === 'string' && cleanName(e.name) ? { ...e, name: cleanName(e.name) } : { score: e.score, at: e.at, wpm: e.wpm }))
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .slice(0, MAX_HIGH_SCORES);
  } catch {
    return [];
  }
}
