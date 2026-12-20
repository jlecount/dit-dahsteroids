// Seeds a local scores database with finished games on every leaderboard, for exploratory testing of the
// title-screen boards. Never point it at a real deployment's database.
//
//   node scripts/seed-local-leaderboard.mjs <db-path>            insert (or refresh) the seeded games
//   node scripts/seed-local-leaderboard.mjs <db-path> --remove   delete the seeded games
//
// The server creates the games table on startup, so start the server against <db-path> once first.
// Seeded games have game ids starting with "seed-"; rerunning replaces them, and --remove deletes only them.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { CURRENT_SCORING_VERSION } from '../shared/scoring/scoring.js';

const SEED_GAME_ID_PREFIX = 'seed-';
const MODES = ['receive', 'send'];
const DIFFICULTIES = ['easy', 'medium', 'hard', 'custom'];
const PROGRESSIVE_SETTINGS = [false, true];
const ENTRIES_PER_BOARD = 10;
const SEED_CALLSIGNS = ['TEST1', 'TEST2AB', 'TEST3', 'TEST4XYZ', 'TEST5', 'TEST6', 'TEST7Q', 'TEST8', 'TEST9', 'TEST10'];
const KOCH_ORDER = 'KMRSUAPTLOWI.NJEF0Y,VG5/Q9ZH38B?427C1D6X'.split('');
// The 54-character custom set: the Koch characters plus the punctuation a custom pool can add.
const ALL_CHARACTERS = [...KOCH_ORDER, ...'=+-:;()@!&\'"_$'.split('')];
const START_ARCADE = { asteroidSpeed: 60, spawnInterval: 1.6, maxAsteroids: 6, asteroidSize: 1 };
const HOUR_MS = 3_600_000;

const [dbPath, flag] = process.argv.slice(2);
if (dbPath === undefined || (flag !== undefined && flag !== '--remove')) {
  console.error('usage: node scripts/seed-local-leaderboard.mjs <db-path> [--remove]');
  process.exit(2);
}
if (!existsSync(dbPath)) throw new Error(`${dbPath} does not exist; start the server against it once first`);

const db = new DatabaseSync(dbPath);
const gamesTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'games'").get();
if (gamesTable === undefined) throw new Error(`${dbPath} has no games table; start the server against it once first`);

const removeSeeded = db.prepare('DELETE FROM games WHERE game_id LIKE ?');
if (flag === '--remove') {
  const { changes } = removeSeeded.run(`${SEED_GAME_ID_PREFIX}%`);
  console.log(`removed ${changes} seeded games from ${dbPath}`);
  process.exit(0);
}

const insertGame = db.prepare(`INSERT OR REPLACE INTO games
  (game_id, name, scoring_version, score, client_score, mode, difficulty, progressive, wpm, hints, duration_seconds,
   played_at, client_played_at, utc_offset_minutes, received_at, record, state)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?, 'finished')`);

/** A minimal game record with the fields a board entry reads: first-level arcade values, last-level pool, kill streaks. */
function seedRecord(mode, difficulty, progressive, wpm, poolSize, longestStreak, score) {
  const settings = { mode, difficulty, progressive, wpm, sendWpm: wpm, pool: ALL_CHARACTERS.slice(0, poolSize), startArcade: START_ARCADE };
  const events = [{ type: 'kill', streak: longestStreak, hinted: false }];
  return { scoringVersion: CURRENT_SCORING_VERSION, finalScore: score, durationSeconds: 300, levels: [{ settings, events }] };
}

const now = Date.now();
let inserted = 0;
db.exec('BEGIN');
for (const mode of MODES) {
  for (const difficulty of DIFFICULTIES) {
    for (const progressive of PROGRESSIVE_SETTINGS) {
      for (let rank = 0; rank < ENTRIES_PER_BOARD; rank++) {
        // Scores span seven digits down to five, so the score column shows its widest and narrowest values.
        const score = Math.round(4_853_384 / 2.2 ** rank);
        const wpm = 20 + 5 * (rank % 4);
        // Rank 0 carries all 54 characters, so its detail panel shows the tallest character grid.
        const poolSize = rank === 0 ? ALL_CHARACTERS.length : 2 + 3 * rank;
        const playedAt = now - (rank + 1) * HOUR_MS;
        const record = seedRecord(mode, difficulty, progressive, wpm, poolSize, 40 - 3 * rank, score);
        insertGame.run(
          `${SEED_GAME_ID_PREFIX}${mode}-${difficulty}-${Number(progressive)}-${rank + 1}`,
          SEED_CALLSIGNS[rank], CURRENT_SCORING_VERSION, score, score, mode, difficulty, Number(progressive), wpm,
          300, playedAt, playedAt, playedAt, JSON.stringify(record),
        );
        inserted++;
      }
    }
  }
}
db.exec('COMMIT');
console.log(`seeded ${inserted} games (${ENTRIES_PER_BOARD} per board) into ${dbPath}`);
