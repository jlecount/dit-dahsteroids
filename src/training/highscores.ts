export interface HighScore {
  score: number;
  /** Epoch ms. */
  at: number;
  wpm: number;
  /** Callsign or other identifier. Every new score has one; absent only in scores stored before a callsign was required. */
  name?: string;
  /** Hints used in the round; a non-negative integer. Absent in scores stored before hints existed. */
  hints?: number;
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

/** Keeps a hint count only when it is a non-negative integer. */
function hintsOrUndefined(raw: number | undefined): number | undefined {
  return raw !== undefined && Number.isInteger(raw) && raw >= 0 ? raw : undefined;
}

export function parseHighScores(raw: string | null): HighScore[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((e): e is HighScore =>
        !!e && typeof e.score === 'number' && typeof e.at === 'number' && typeof e.wpm === 'number' && e.score > 0)
      .map((e) => {
        const name = typeof e.name === 'string' ? cleanName(e.name) : '';
        const hints = hintsOrUndefined(e.hints);
        return {
          score: e.score,
          at: e.at,
          wpm: e.wpm,
          ...(name ? { name } : {}),
          ...(hints !== undefined ? { hints } : {}),
        };
      })
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .slice(0, MAX_HIGH_SCORES);
  } catch {
    return [];
  }
}
