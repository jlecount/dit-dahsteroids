import { CURRENT_SCORING_VERSION } from '../../shared/scoring/scoring.js';
import { parseHighScores, type HighScore } from './highscores';

/**
 * Optional shared leaderboard (spec §10.2), served by server/ next to the game. Every call fails
 * quietly: on a static host, offline, or with the server down the game uses local scores only.
 */
const URL_ = './api/scores';

/** Report a finished round. Fire and forget. */
export function submitScore(entry: HighScore): void {
  if (entry.score <= 0) return;
  void fetch(URL_, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scoringVersion: CURRENT_SCORING_VERSION,
      score: entry.score,
      wpm: entry.wpm,
      ...(entry.name ? { name: entry.name } : {}),
      ...(entry.hints !== undefined ? { hints: entry.hints } : {}),
    }),
    keepalive: true,
  }).catch(() => {});
}

/** The shared top table, or null if there is no server. */
export async function fetchLeaderboard(): Promise<HighScore[] | null> {
  try {
    const res = await fetch(URL_, { headers: { Accept: 'application/json' } });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    return parseHighScores(await res.text());
  } catch {
    return null;
  }
}
