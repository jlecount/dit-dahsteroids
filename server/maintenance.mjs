// Maintenance flag: whether the game is taken down for a deploy, kept in the database so it survives a restart.
// Owns the maintenance table, the rule for which games count as active, and the page served while the flag is up.

// A playing game whose last chunk is older than this is not active. Shorter than ABANDONED_AFTER_MS, so a closed tab
// does not block a deploy.
export const ACTIVE_WITHIN_MS = 75_000;
export const MAINTENANCE_RETRY_AFTER_SECONDS = 60;

/**
 * Playing games with a chunk within ACTIVE_WITHIN_MS of `now`, split by pause state. `running` counts paused = 0.
 * `paused` counts every other value, so a NULL paused column (rows from before the column existed) counts as paused.
 * Used by the maintenance check and the admin stats.
 * @returns {{ running: number, paused: number }}
 */
export function countActiveGames(db, now) {
  // Transitional: remove when chunks without paused are rejected (next release).
  return db.prepare(`SELECT
      COUNT(CASE WHEN paused = 0 THEN 1 END) AS running,
      COUNT(CASE WHEN paused IS NOT 0 THEN 1 END) AS paused
    FROM games WHERE state = 'playing' AND last_chunk_at >= ?`).get(now - ACTIVE_WITHIN_MS);
}

export const MAINTENANCE_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Down for a quick update</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #000; color: #ddd; font-family: monospace; }
  p { margin: 16px; text-align: center; }
</style>
</head>
<body>
<p>Down for a quick update. Back shortly.</p>
</body>
</html>
`;

/**
 * Reads and writes the maintenance flag and counts active games for the server in one database.
 * The flag is one row with the time it was put up; no row means the page is down.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createMaintenance(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS maintenance (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    since INTEGER NOT NULL
  )`);
  const readSince = db.prepare('SELECT since FROM maintenance WHERE id = 1');
  const insertSince = db.prepare('INSERT OR IGNORE INTO maintenance (id, since) VALUES (1, ?)');
  const deleteFlag = db.prepare('DELETE FROM maintenance WHERE id = 1');

  return {
    /** True while the page is up. */
    isUp: () => readSince.get() !== undefined,
    /** The time the page was put up, or null when it is down. */
    since: () => readSince.get()?.since ?? null,
    /** Puts the page up. An already-up page keeps its original time. */
    putUp: (now) => { insertSince.run(now); },
    /** Takes the page down. Does nothing when it is already down. */
    dismiss: () => { deleteFlag.run(); },
    /** Number of running (not paused) games with a chunk within ACTIVE_WITHIN_MS of `now`. Paused games do not block maintenance. */
    activeGameCount: (now) => countActiveGames(db, now).running,
  };
}
