import { describe, expect, it } from 'vitest';
import { rebuildGameRecord, type GameChunk } from '../shared/chunks/gameChunks';
import { GameChunker } from '../src/training/gameChunker';
import { sampleGameRecord } from './fixtures/gameRecord';

const sample = sampleGameRecord();
const [levelZero, levelOne] = sample.levels;
const [kill0, kill1] = levelZero.events;
const [bonus, lastKill] = levelOne.events;

const envelope = { gameId: 'game-1', playedAt: 1_700_000_000_000, utcOffsetMinutes: 0, paused: false, name: 'K1ABC' };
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

describe('GameChunker', () => {
  const game = { gameId: 'game-2', playedAt: 1_700_000_000_000, scoringVersion: sample.scoringVersion, name: 'K1ABC' };
  const withLevels = (levels: typeof sample.levels) => ({ ...sample, levels });

  it('chunk 0 carries the first level start, scoringVersion and name', () => {
    const chunk = new GameChunker(game).start(sample);
    expect(chunk.seq).toBe(0);
    expect(chunk.scoringVersion).toBe(sample.scoringVersion);
    expect(chunk.name).toBe('K1ABC');
    expect(chunk.levels[0]!.start!.startScore).toBe(0);
    expect('final' in chunk).toBe(false);
  });

  it('chunk 0 is not paused', () => {
    expect(new GameChunker(game).start(sample).paused).toBe(false);
  });

  it('tick and final carry the paused state they are given', () => {
    const chunker = new GameChunker(game);
    chunker.start(sample);
    expect(chunker.tick(sample, true).paused).toBe(true);
    expect(chunker.tick(sample, false).paused).toBe(false);
    expect(chunker.final(sample, 'quit', true).paused).toBe(true);
  });

  it('every chunk carries the name', () => {
    const chunker = new GameChunker(game);
    const chunks = [chunker.start(sample), chunker.tick(sample, false), chunker.final(sample, 'over', false)];
    expect(chunks.map((c) => c.name)).toEqual(['K1ABC', 'K1ABC', 'K1ABC']);
  });

  it('throws when the name is empty', () => {
    expect(() => new GameChunker({ ...game, name: '' })).toThrow(/name/);
  });

  it('a tick with nothing new has empty levels and the next seq', () => {
    const chunker = new GameChunker(game);
    chunker.start(sample);
    expect(chunker.tick(sample, false)).toMatchObject({ seq: 1, levels: [] });
  });

  it('a tick carries only new events and new level starts', () => {
    const snapshotA = withLevels([{ ...levelZero, events: [kill0] }]);
    const snapshotB = withLevels([levelZero, { ...levelOne, events: [bonus] }]);
    const chunker = new GameChunker(game);
    chunker.start(snapshotA);
    const tick = chunker.tick(snapshotB, false);
    expect(tick.levels[0]).toEqual({ index: 0, events: [kill1, levelZero.events[2]] });
    expect(tick.levels[1]!.start).toEqual({
      settings: levelOne.settings,
      startSeconds: levelOne.startSeconds,
      startScore: levelZero.score,
    });
  });

  it('throws when the record has fewer levels than were already sent', () => {
    const chunker = new GameChunker(game);
    chunker.start(sample);
    expect(() => chunker.tick(withLevels([levelZero]), false)).toThrow(/levels/);
    expect(chunker.tick(sample, false)).toMatchObject({ seq: 1, levels: [] });
  });

  it('throws when a level has fewer events than were already sent', () => {
    const chunker = new GameChunker(game);
    chunker.start(withLevels([{ ...levelZero, events: [kill0, kill1] }]));
    expect(() => chunker.tick(withLevels([{ ...levelZero, events: [kill0] }]), false)).toThrow(/level 0/);
    expect(chunker.tick(withLevels([{ ...levelZero, events: [kill0, kill1] }]), false)).toMatchObject({ seq: 1, levels: [] });
  });

  it('final carries reason, duration and score', () => {
    const chunk = new GameChunker(game).final(sample, 'over', false);
    expect(chunk.final).toEqual({ reason: 'over', durationSeconds: sample.durationSeconds, finalScore: sample.finalScore });
  });

  it('methods throw after final', () => {
    const chunker = new GameChunker(game);
    chunker.final(sample, 'over', false);
    expect(() => chunker.tick(sample, false)).toThrow();
    expect(() => chunker.final(sample, 'quit', false)).toThrow();
  });
});
