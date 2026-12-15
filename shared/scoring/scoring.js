// Versioned scoring rules shared by the game client (src/) and the score server (server/).
// Responsibility: given the values a game was played with, say how many points an award is worth.
// This file imports nothing so it loads unchanged in the browser bundle and in Node.
// To change a rule, add a new version (v2, ...) to VERSIONS; never edit a published version.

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
