import type { GameRecord } from '../game/engine';
import type { ChunkFinal, ChunkLevel, ChunkLevelStart, GameChunk } from '../../shared/chunks/gameChunks';

/**
 * Splits a running game into chunks for the score queue.
 * Responsibility: turn successive snapshots of one game's record into ordered chunks, each holding only what the
 * previous chunk did not send. Scheduling, storage and transport belong to other modules.
 */

/** Interval between non-final chunks while a game is running. */
export const CHUNK_INTERVAL_MS = 30_000;

export interface ChunkedGame {
  gameId: string;
  playedAt: number;
  scoringVersion: string;
  name?: string;
}

export class GameChunker {
  private readonly utcOffsetMinutes: number;
  private nextSeq = 0;
  private finished = false;
  /** Index i holds how many events of level i have been sent. Its length is the number of level starts sent. */
  private readonly sentEventCounts: number[] = [];

  constructor(private readonly game: ChunkedGame) {
    this.utcOffsetMinutes = -new Date(game.playedAt).getTimezoneOffset();
  }

  /** Chunk 0. Call once, at game start. Carries scoringVersion, and name when given. */
  start(record: GameRecord): GameChunk {
    return this.emit(record, {
      scoringVersion: this.game.scoringVersion,
      ...(this.game.name ? { name: this.game.name } : {}),
    });
  }

  /** The next non-final chunk: what is new since the previous chunk (`levels: []` when nothing). */
  tick(record: GameRecord): GameChunk {
    return this.emit(record, {});
  }

  /** The final chunk. `name` only when non-empty. Further calls to any method throw. */
  final(record: GameRecord, reason: 'over' | 'quit', name?: string): GameChunk {
    const final: ChunkFinal = { reason, durationSeconds: record.durationSeconds, finalScore: record.finalScore };
    const chunk = this.emit(record, { final, ...(name ? { name } : {}) });
    this.finished = true;
    return chunk;
  }

  private emit(record: GameRecord, header: Partial<Pick<GameChunk, 'scoringVersion' | 'name' | 'final'>>): GameChunk {
    if (this.finished) throw new Error(`Game ${this.game.gameId} has already been finished; no more chunks can be made`);
    this.assertRecordGrowsFromSent(record);
    const chunk: GameChunk = {
      gameId: this.game.gameId,
      seq: this.nextSeq,
      playedAt: this.game.playedAt,
      utcOffsetMinutes: this.utcOffsetMinutes,
      levels: this.takeNewLevelParts(record),
      ...header,
    };
    this.nextSeq += 1;
    return chunk;
  }

  /** Throws when the record has fewer levels or fewer events in a level than were already sent. Runs before any state change. */
  private assertRecordGrowsFromSent(record: GameRecord): void {
    if (record.levels.length < this.sentEventCounts.length) {
      throw new Error(`Game record has ${record.levels.length} levels, but ${this.sentEventCounts.length} were already sent`);
    }
    this.sentEventCounts.forEach((sentCount, index) => {
      const eventCount = record.levels[index]!.events.length;
      if (eventCount < sentCount) {
        throw new Error(`Game record level ${index} has ${eventCount} events, but ${sentCount} were already sent`);
      }
    });
  }

  /** Level parts not yet sent: a level's start on its first appearance, and its events added since the last chunk. */
  private takeNewLevelParts(record: GameRecord): ChunkLevel[] {
    const parts: ChunkLevel[] = [];
    record.levels.forEach((level, index) => {
      const isNewLevel = index >= this.sentEventCounts.length;
      const alreadySent = isNewLevel ? 0 : this.sentEventCounts[index]!;
      const unsentEvents = level.events.slice(alreadySent);
      if (!isNewLevel && unsentEvents.length === 0) return;

      this.sentEventCounts[index] = level.events.length;
      parts.push({
        index,
        ...(isNewLevel ? { start: this.startOfLevel(record, index) } : {}),
        events: unsentEvents,
      });
    });
    return parts;
  }

  private startOfLevel(record: GameRecord, index: number): ChunkLevelStart {
    const level = record.levels[index]!;
    const startScore = record.levels.slice(0, index).reduce((total, earlier) => total + earlier.score, 0);
    return { settings: level.settings, startSeconds: level.startSeconds, startScore };
  }
}
