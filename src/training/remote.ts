import { parseHighScores, type HighScore } from './highscores';

/**
 * Reads the shared leaderboard (spec §10.2), served by server/ next to the game. Finished games are sent
 * through the chunk queue (chunkQueue.ts). The read fails quietly: on a static host, offline, or with the
 * server down the game uses local scores only.
 */
const URL_ = './api/scores';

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
