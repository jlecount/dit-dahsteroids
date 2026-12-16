import { describe, expect, it } from 'vitest';
import { rebuildGameRecord, type GameChunk } from '../shared/chunks/gameChunks';
import { sampleGameRecord } from './fixtures/gameRecord';

const sample = sampleGameRecord();
const [levelZero, levelOne] = sample.levels;
const [kill0, kill1] = levelZero.events;
const [bonus, lastKill] = levelOne.events;

const envelope = { gameId: 'game-1', playedAt: 1_700_000_000_000, utcOffsetMinutes: 0 };
const startOf = (level: typeof levelZero) => ({ settings: level.settings, startSeconds: level.startSeconds, startScore: 0 });

const chunks: GameChunk[] = [
  {
    ...envelope,
    seq: 0,
    scoringVersion: sample.scoringVersion,
    levels: [{ index: 0, start: startOf(levelZero), events: [kill0] }],
  },
  {
    ...envelope,
    seq: 1,
    levels: [
      { index: 0, events: [kill1, levelZero.events[2]] },
      { index: 1, start: { ...startOf(levelOne), startScore: levelZero.score }, events: [bonus] },
    ],
  },
  {
    ...envelope,
    seq: 2,
    levels: [{ index: 1, events: [lastKill] }],
    final: { reason: 'over', durationSeconds: sample.durationSeconds, finalScore: sample.finalScore },
  },
];

describe('rebuildGameRecord', () => {
  it('rebuilds the record from chunks in order', () => {
    expect(rebuildGameRecord(sample.scoringVersion, chunks)).toEqual(sample);
  });

  it('rebuilds the same record from chunks in any order', () => {
    const [c0, c1, c2] = chunks;
    expect(rebuildGameRecord(sample.scoringVersion, [c2, c0, c1])).toEqual(sample);
  });

  it('rebuilds from a chunk with no levels', () => {
    const withEmpty: GameChunk[] = [
      chunks[0],
      { ...envelope, seq: 1, levels: [] },
      { ...chunks[1], seq: 2 },
      { ...chunks[2], seq: 3 },
    ];
    expect(rebuildGameRecord(sample.scoringVersion, withEmpty)).toEqual(sample);
  });

  it('throws when a level has events but no start', () => {
    const noStart: GameChunk[] = [
      chunks[0],
      { ...chunks[1], levels: [chunks[1].levels[0], { index: 1, events: [bonus] }] },
      chunks[2],
    ];
    expect(() => rebuildGameRecord(sample.scoringVersion, noStart)).toThrow(/level 1/);
  });

  it('throws without a final chunk', () => {
    expect(() => rebuildGameRecord(sample.scoringVersion, chunks.slice(0, 2))).toThrow(/final/);
  });
});
