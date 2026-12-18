import { boardQuery, parseBoardEntries, type Board, type BoardEntry } from './leaderboard';

/**
 * Reads the shared leaderboard (spec §10.2), served by server/ next to the game. Finished games are sent
 * through the chunk queue (chunkQueue.ts). The read fails quietly: on a static host, offline, or with the
 * server down the game uses local scores only.
 */
const URL_ = './api/scores';

/** The entries of one server board, or null if the board could not be read. */
export async function fetchBoard(board: Board): Promise<BoardEntry[] | null> {
  let res: Response;
  try {
    res = await fetch(`${URL_}?${boardQuery(board)}`, { headers: { Accept: 'application/json' } });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return null;
  }
  try {
    return parseBoardEntries(body);
  } catch (err) {
    console.error(err);
    return null;
  }
}
