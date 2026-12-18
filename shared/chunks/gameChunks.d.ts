// Types for gameChunks.js: the chunk shape a game is sent in, and the rebuild of a game record from chunks.

import type { GameRecord, LevelSettings, ScoreEvent } from '../../src/game/engine';

/** Where a level starts, carried by the chunk that holds the level's first event. */
export interface ChunkLevelStart {
  settings: LevelSettings;
  startSeconds: number;
  startScore: number;
}

/** The events of one level that fall in one chunk. `start` is present on the chunk that opens the level. */
export interface ChunkLevel {
  index: number;
  start?: ChunkLevelStart;
  events: ScoreEvent[];
}

/** Present on the last chunk of a game, once the game has ended. */
export interface ChunkFinal {
  reason: 'over' | 'quit';
  durationSeconds: number;
  finalScore: number;
}

/** One chunk as queued on the client; the request body adds `sentAt`. */
export interface GameChunk {
  gameId: string;
  seq: number;
  playedAt: number;
  utcOffsetMinutes: number;
  /** The game's pause state when the chunk was made. */
  paused: boolean;
  /** Chunk 0 only. */
  scoringVersion?: string;
  /** The player's callsign; every chunk carries it. */
  name: string;
  levels: ChunkLevel[];
  final?: ChunkFinal;
}

/**
 * Rebuilds the GameRecord for a game from its chunks, in any order.
 * Throws when a level appears in the chunks without a start, or when no chunk carries `final`.
 * Checking that every seq from 0 to final.seq is present is the caller's job.
 */
export declare function rebuildGameRecord(
  scoringVersion: string,
  chunks: readonly Pick<GameChunk, 'seq' | 'levels' | 'final'>[],
): GameRecord;
