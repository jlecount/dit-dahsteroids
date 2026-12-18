// Leaderboard boards: which board a request names and what each board entry carries.
// A board is one of 16 combinations of mode, difficulty and progressive setting. Each entry is derived from
// the stored game record, so the panel fields come from the same record the score was computed from.
import { getScoringVersion, streakMultiplier } from '../shared/scoring/scoring.js';

const MODES = Object.freeze(['receive', 'send']);
const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard', 'custom']);
const PROGRESSIVE_VALUES = Object.freeze({ '0': 0, '1': 1 });
const ARCADE_KEYS = Object.freeze(['asteroidSpeed', 'spawnInterval', 'maxAsteroids', 'asteroidSize']);

/** Reads one board parameter: exactly one occurrence, one of `allowed`. Returns null otherwise. */
function singleAllowed(searchParams, key, allowed) {
  const values = searchParams.getAll(key);
  if (values.length !== 1 || !allowed.includes(values[0])) return null;
  return values[0];
}

/**
 * The board named by `mode`, `difficulty` and `progressive` query parameters, or null when any one is missing,
 * repeated, or not an allowed value. `progressive` takes '0' or '1'.
 */
export function parseBoardQuery(searchParams) {
  const mode = singleAllowed(searchParams, 'mode', MODES);
  const difficulty = singleAllowed(searchParams, 'difficulty', DIFFICULTIES);
  const progressiveText = singleAllowed(searchParams, 'progressive', Object.keys(PROGRESSIVE_VALUES));
  if (mode === null || difficulty === null || progressiveText === null) return null;
  return { mode, difficulty, progressive: PROGRESSIVE_VALUES[progressiveText] };
}

/** The value at `key` of `object`, or a thrown error naming `context` when it is absent. */
function requiredField(object, key, context) {
  if (object === null || typeof object !== 'object' || object[key] === undefined) {
    throw new Error(`${context} has no ${key}`);
  }
  return object[key];
}

/** The largest `streak` on any kill event in the record, or 0 when there is none. */
function longestStreakOf(record) {
  let longest = 0;
  for (const level of record.levels) {
    for (const event of level.events) {
      if (event.type === 'kill') longest = Math.max(longest, event.streak);
    }
  }
  return longest;
}

/**
 * One board row for a finished game row ({ name, score, wpm, at, scoring_version, record }).
 * Throws when the row has no record or the record lacks the fields the panel reads: a finished game always has one.
 */
export function boardEntry(row) {
  if (typeof row.record !== 'string') throw new Error(`game on a board has no record`);
  const record = JSON.parse(row.record);
  const levels = requiredField(record, 'levels', 'game record');
  const firstLevel = levels[0];
  const lastLevel = levels[levels.length - 1];
  const startArcade = requiredField(firstLevel.settings, 'startArcade', 'first level settings');
  const arcade = Object.fromEntries(ARCADE_KEYS.map((key) => [key, requiredField(startArcade, key, 'startArcade')]));
  const longestStreak = longestStreakOf(record);
  return {
    ...(row.name ? { name: row.name } : {}),
    score: row.score,
    at: row.at,
    wpm: row.wpm,
    pool: [...requiredField(lastLevel.settings, 'pool', 'last level settings')],
    arcade,
    longestStreak,
    streakMultiplier: streakMultiplier(getScoringVersion(row.scoring_version), longestStreak),
  };
}
