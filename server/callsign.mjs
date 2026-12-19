// Callsign normalisation shared by the game-record and player-state routes. Mirrors src/training/highscores.ts;
// tests/server.test.mjs checks that the two agree.
export const MAX_NAME_LENGTH = 12;

export const cleanName = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, MAX_NAME_LENGTH);
