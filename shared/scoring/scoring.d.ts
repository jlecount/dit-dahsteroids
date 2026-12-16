// Types for scoring.js: versioned scoring rules shared by the game client and the score server.

/** The four arcade difficulty values that feed the score. */
export interface ArcadeValues {
  asteroidSpeed: number;
  spawnInterval: number;
  maxAsteroids: number;
  asteroidSize: number;
}

export type PresetDifficulty = 'easy' | 'medium' | 'hard';
export type Difficulty = PresetDifficulty | 'custom';

export interface ScoringMultipliers {
  charSet(count: number): number;
  cwSpeed(wpm: number): number;
  asteroidSpeed(speed: number): number;
  spawnInterval(seconds: number): number;
  maxAsteroids(max: number): number;
  asteroidSize(size: number): number;
  /** Streak including the current kill; 0 is treated as 1. */
  streak(streak: number): number;
}

export interface ScoringVersion {
  readonly id: string;
  readonly multipliers: ScoringMultipliers;
  readonly presets: Readonly<Record<PresetDifficulty, Readonly<ArcadeValues>>>;
  /** Arcade values at `activeSeconds` of play in Progressive mode. Throws on negative or non-finite time. */
  progression(start: ArcadeValues, activeSeconds: number): ArcadeValues;
}

export interface AwardInput {
  /** 100 for an asteroid; the rolled base for a bonus object. */
  base: number;
  /** Number of characters in the configured pool. */
  charCount: number;
  /** config.wpm, or config.sendWpm in send mode. */
  wpm: number;
  /** Arcade values in effect at the moment of the award. */
  arcade: ArcadeValues;
  /** Streak value for this award (see ScoringMultipliers.streak). */
  streak: number;
}

export declare const CURRENT_SCORING_VERSION: string;
/** Throws on an unknown id. */
export declare function getScoringVersion(id: string): ScoringVersion;
export declare function arcadeMultiplier(version: ScoringVersion, arcade: ArcadeValues): number;
export declare function streakMultiplier(version: ScoringVersion, streak: number): number;
/** Integer points for one award. */
export declare function awardPoints(version: ScoringVersion, input: AwardInput): number;

/** The fields of one game event that scoring reads. Kill and bonus events carry base, streak and arcade. */
export interface ScorableEvent {
  type: string;
  base?: number;
  streak?: number;
  arcade?: ArcadeValues;
  /** A hinted kill scores 0. */
  hinted?: boolean;
}

/** One level of a game record: the settings it was played under and its events. */
export interface ScorableLevel {
  settings: { mode: string; pool: readonly string[]; wpm: number; sendWpm: number };
  events: readonly ScorableEvent[];
}

export interface ScorableRecord {
  levels: readonly ScorableLevel[];
}

/** Sum of awardPoints over every kill and bonus event. Other event types score nothing. */
export declare function scoreGameRecord(version: ScoringVersion, record: ScorableRecord): number;
