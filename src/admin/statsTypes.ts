// Shape of GET /admin/api/stats, shared by the admin page modules.

export type StatsRange = '1d' | '3d' | '7d' | '30d' | '90d';

export type BucketUnit = 'hour' | '3h' | 'day';

export interface StatsBucket {
  /** Epoch milliseconds of the bucket's first instant, aligned to the requested zone's hours or midnights. */
  start: number;
}

export interface PlayerStats {
  name: string;
  perBucket: number[];
  activeBuckets: number;
  games: number;
  gamesAll: number;
  firstSeen: number;
  lastSeen: number;
  secondsPlayed: number;
  country: string | null;
  isNew: boolean;
  /** True when a registered account has this callsign as its username. */
  registered: boolean;
  /** True when that account has an email waiting for confirmation and none confirmed. Always false when not registered. */
  emailUnconfirmed: boolean;
  /** IPs used in the range with the games from each, most games first. */
  ips: { ip: string; games: number }[];
  /** Countries seen in the range with the games from each, most games first. */
  countries: { country: string; games: number }[];
}

export type LiveSessionStatus = 'playing' | 'paused' | 'silent' | 'finished' | 'abandoned';

export interface LiveSessionSegment { from: number; to: number; paused: boolean }

export interface LiveTimelineGame {
  gameId: string;
  name: string;
  status: LiveSessionStatus;
  playedAt: number;
  lastChunkAt: number;
  pausedSince: number | null;
  abandonedAt: number | null;
  segments: LiveSessionSegment[];
}

export interface LiveTimeline { start: number; end: number; games: LiveTimelineGame[] }

export interface AdminStats {
  range: StatsRange;
  bucket: BucketUnit;
  buckets: StatsBucket[];
  /** Running (not paused) games with a recent chunk. */
  playingNow: number;
  /** Paused games with a recent chunk. */
  pausedNow: number;
  /** Chunks received in the last hour, per game, independent of the range. */
  liveTimeline: LiveTimeline;
  gamesPerBucket: { started: number[]; finished: number[]; abandoned: number[] };
  uniqueIpsPerBucket: number[];
  today: { started: number; uniqueIps: number };
  countries: { country: string; uniqueIps: number }[];
  settings: {
    mode: Record<string, number>;
    difficulty: Record<string, number>;
    progressive: { on: number; off: number; unknown: number };
    hints: { used: number; none: number };
    wpm: { from: number; count: number }[];
    wpmBucketWidth: number;
  };
  /** Accounts in the users table, all time. */
  registeredCount: number;
  /** Distinct non-empty callsigns on games, all time. */
  callsignCount: number;
  players: PlayerStats[];
  unnamedGames: number;
}

export interface AdminStatsResponse extends AdminStats {
  maintenance: { up: boolean; since: number | null };
  sentryIssuesUrl: string | null;
}
