import type { GameRecord, ScoreEvent } from '../../src/game/engine';
import type { ArcadeValues } from '../../shared/scoring/scoring.js';

const ARCADE_MEDIUM: ArcadeValues = { asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 };

const answer = (answerSeconds: number, replays = 0) => ({
  firstSelectedAt: 10,
  firstHeardAt: 10.2,
  answeredAt: 10.2 + answerSeconds,
  answerSeconds,
  answerFrom: 'first_heard' as const,
  presentationsHeard: 1,
  replays,
  wrongAttempts: [],
});

/** A literal, valid v1 game record: two levels, two kills (one hinted), a bonus and a streak reset. */
export function sampleGameRecord(): GameRecord {
  const levelOneEvents: ScoreEvent[] = [
    { type: 'kill', t: 12, asteroidId: 1, char: 'K', base: 100, streak: 1, points: 115, hinted: false, arcade: ARCADE_MEDIUM, answer: answer(1.5) },
    { type: 'kill', t: 20, asteroidId: 2, char: 'M', base: 100, streak: 2, points: 0, hinted: true, arcade: ARCADE_MEDIUM, answer: answer(4, 1) },
    { type: 'streak_reset', t: 20, reason: 'hinted', asteroidId: 2 },
  ];
  const levelTwoEvents: ScoreEvent[] = [
    { type: 'bonus', t: 40, bonusId: 7, kind: 'star', char: 'R', base: 500, streak: 0, points: 707, arcade: ARCADE_MEDIUM, answer: answer(2) },
    { type: 'kill', t: 44, asteroidId: 3, char: 'R', base: 100, streak: 1, points: 141, hinted: false, arcade: ARCADE_MEDIUM, answer: answer(1.2) },
  ];
  const settings = {
    mode: 'receive' as const,
    pool: ['K', 'M'],
    wpm: 20,
    sendWpm: 15,
    difficulty: 'medium' as const,
    progressive: false,
    playback: 'once' as const,
    startArcade: { ...ARCADE_MEDIUM },
  };
  return {
    scoringVersion: 'v1',
    durationSeconds: 60,
    finalScore: 963,
    levels: [
      { settings, startSeconds: 0, endSeconds: 30, score: 115, events: levelOneEvents },
      { settings: { ...settings, pool: ['K', 'M', 'R'] }, startSeconds: 30, endSeconds: 60, score: 848, events: levelTwoEvents },
    ],
  };
}
