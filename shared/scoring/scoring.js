// Versioned scoring rules shared by the game client (src/) and the score server (server/).
// Responsibility: given the values a game was played with, say how many points an award is worth.
// This file imports nothing so it loads unchanged in the browser bundle and in Node.
// To change a rule, add a new version (v2, ...) to VERSIONS; never edit a published version.

const round2 = (x) => Math.round(x * 100) / 100;

const v1 = Object.freeze({
  id: 'v1',
  multipliers: Object.freeze({
    charSet: (count) => Math.sqrt(count / 2),
    cwSpeed: (wpm) => Math.sqrt(wpm / 15),
    asteroidSpeed: (speed) => Math.sqrt(speed / 55),
    spawnInterval: (seconds) => (3 / seconds) ** 0.25,
    maxAsteroids: (max) => (max / 5) ** 0.25,
    asteroidSize: (size) => Math.sqrt(1 / size),
    // The streak counts the current kill: 1 = first kill in a row = x1.0. Streak 0 is treated as 1.
    streak: (streak) => Math.min(5, 1 + 0.1 * (Math.max(1, streak) - 1)),
  }),
  presets: Object.freeze({
    easy: Object.freeze({ asteroidSpeed: 35, spawnInterval: 5, maxAsteroids: 3, asteroidSize: 1.25 }),
    medium: Object.freeze({ asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 }),
    hard: Object.freeze({ asteroidSpeed: 85, spawnInterval: 1.5, maxAsteroids: 8, asteroidSize: 0.8 }),
  }),
  // Progressive mode: values change once per active minute, starting from the difficulty's values.
  // Each limit only stops growth; it never moves a start value toward easier (Call 7).
  progression(start, activeSeconds) {
    if (!Number.isFinite(activeSeconds) || activeSeconds < 0) {
      throw new Error(`activeSeconds must be a finite number >= 0, got ${activeSeconds}`);
    }
    const n = Math.floor(activeSeconds / 60);
    return {
      asteroidSpeed: round2(Math.max(start.asteroidSpeed, Math.min(150, start.asteroidSpeed * 1.06 ** n))),
      spawnInterval: round2(Math.min(start.spawnInterval, Math.max(0.8, start.spawnInterval * 0.94 ** n))),
      maxAsteroids: Math.max(start.maxAsteroids, Math.min(12, start.maxAsteroids + Math.floor(n / 2))),
      asteroidSize: round2(Math.min(start.asteroidSize, Math.max(0.6, start.asteroidSize * 0.97 ** n))),
    };
  },
});

const VERSIONS = Object.freeze({ v1 });

export const CURRENT_SCORING_VERSION = 'v1';

export function getScoringVersion(id) {
  if (!Object.hasOwn(VERSIONS, id)) throw new Error(`Unknown scoring version: ${id}`);
  return VERSIONS[id];
}

export function arcadeMultiplier(version, arcade) {
  const m = version.multipliers;
  return (
    m.asteroidSpeed(arcade.asteroidSpeed) *
    m.spawnInterval(arcade.spawnInterval) *
    m.maxAsteroids(arcade.maxAsteroids) *
    m.asteroidSize(arcade.asteroidSize)
  );
}

export function streakMultiplier(version, streak) {
  return version.multipliers.streak(streak);
}

export function awardPoints(version, input) {
  const m = version.multipliers;
  return Math.round(
    input.base *
      m.charSet(input.charCount) *
      m.cwSpeed(input.wpm) *
      arcadeMultiplier(version, input.arcade) *
      m.streak(input.streak),
  );
}

/**
 * Sum of awardPoints over every kill and bonus event in a game record. Other event types score nothing.
 * A hinted kill scores 0, as in the engine. Throws when a kill or bonus event lacks its award inputs.
 */
export function scoreGameRecord(version, record) {
  let total = 0;
  for (const level of record.levels) {
    const { settings } = level;
    const wpm = settings.mode === 'send' ? settings.sendWpm : settings.wpm;
    const charCount = settings.pool.length;
    for (const event of level.events) {
      if (event.type !== 'kill' && event.type !== 'bonus') continue;
      if (event.type === 'kill' && event.hinted) continue;
      if (event.base === undefined || event.streak === undefined || event.arcade === undefined) {
        throw new Error(`${event.type} event is missing base, streak or arcade`);
      }
      total += awardPoints(version, { base: event.base, charCount, wpm, arcade: event.arcade, streak: event.streak });
    }
  }
  return total;
}
