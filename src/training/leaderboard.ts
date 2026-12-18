/**
 * Leaderboard boards on the client: which board to show, how to step between boards, and the text of rows and the
 * detail panel. No DOM.
 */
import type { Config } from '../config';
import { DIGITS, LETTERS, PUNCTUATION } from '../cw/alphabet';
import type { ArcadeValues, Difficulty } from '../../shared/scoring/scoring.js';

export type BoardMode = 'receive' | 'send';

/** One of the 16 server boards: mode × difficulty × progressive. */
export interface Board {
  mode: BoardMode;
  difficulty: Difficulty;
  progressive: boolean;
}

/** One board row with the fields the detail panel shows. Mirrors the GET /api/scores response. */
export interface BoardEntry {
  name?: string;
  score: number;
  at: number;
  wpm: number;
  pool: string[];
  arcade: ArcadeValues;
  longestStreak: number;
  streakMultiplier: number;
}

export type BoardAxis = 'mode' | 'difficulty' | 'progressive';

/** Shown in place of a missing name, in the row and the panel heading. */
export const NO_NAME = '———';

const MODE_ORDER: readonly BoardMode[] = ['receive', 'send'];
const DIFFICULTY_ORDER: readonly Difficulty[] = ['easy', 'medium', 'hard', 'custom'];
const PROGRESSIVE_ORDER: readonly boolean[] = [true, false];
const CHARACTER_ORDER: readonly string[] = [...LETTERS, ...DIGITS, ...PUNCTUATION];

/**
 * The board the title screen opens on. Learning mode has no board of its own, so it opens the Receive board with
 * the same difficulty and progressive setting, and `learningNote` is set.
 */
export function defaultBoard(config: Pick<Config, 'mode' | 'difficulty' | 'progressive'>): { board: Board; learningNote: boolean } {
  return {
    board: {
      mode: config.mode === 'learning' ? 'receive' : config.mode,
      difficulty: config.difficulty,
      progressive: config.progressive,
    },
    learningNote: config.mode === 'learning',
  };
}

/** Moves one axis of the board by one step, wrapping at both ends. The other axes are unchanged. */
export function cycleBoard(board: Board, axis: BoardAxis, step: 1 | -1): Board {
  switch (axis) {
    case 'mode':
      return { ...board, mode: stepValue(MODE_ORDER, board.mode, step) };
    case 'difficulty':
      return { ...board, difficulty: stepValue(DIFFICULTY_ORDER, board.difficulty, step) };
    case 'progressive':
      return { ...board, progressive: stepValue(PROGRESSIVE_ORDER, board.progressive, step) };
  }
}

/** The text of one cycler's value: RECEIVE, MEDIUM, PROGRESSIVE or STANDARD. */
export function axisLabel(board: Board, axis: BoardAxis): string {
  switch (axis) {
    case 'mode':
      return board.mode.toUpperCase();
    case 'difficulty':
      return board.difficulty.toUpperCase();
    case 'progressive':
      return board.progressive ? 'PROGRESSIVE' : 'STANDARD';
  }
}

/** The label under HIGH SCORES, for example `RECEIVE · MEDIUM · PROGRESSIVE`. */
export function boardLabel(board: Board): string {
  return [axisLabel(board, 'mode'), axisLabel(board, 'difficulty'), axisLabel(board, 'progressive')].join(' · ');
}

/** The settings of the player that decide which board they play on. */
export type PlayerBoardSettings = Pick<Config, 'mode' | 'difficulty' | 'progressive'>;

/** The offer button text for a browsed board, or null when the player's settings already match it or it is a Custom board. */
export function boardOffer(player: PlayerBoardSettings, board: Board): string | null {
  if (board.difficulty === 'custom') return null;
  if (player.mode === board.mode && player.difficulty === board.difficulty && player.progressive === board.progressive) return null;
  return `CHANGE YOUR SETTINGS TO: ${boardLabel(board)}?`;
}

/** The settings a player takes on when they adopt a board. */
export function boardSettings(board: Board): PlayerBoardSettings {
  return { mode: board.mode, difficulty: board.difficulty, progressive: board.progressive };
}

/** The query string that names this board in GET /api/scores. */
export function boardQuery(board: Board): string {
  return `mode=${board.mode}&difficulty=${board.difficulty}&progressive=${board.progressive ? 1 : 0}`;
}

/** Thousands separators, as shown on rows and in the panel. */
export function formatScore(score: number): string {
  return score.toLocaleString('en-US');
}

/** The fields a board row shows. Local scores and board entries both carry them. */
export interface RowFields {
  name?: string;
  score: number;
  wpm: number;
}

/** Cell text of one board row. `empty` marks a slot with no score; its name stays blank so it is not read as an unnamed entry. */
export interface SlotText {
  name: string;
  score: string;
  wpm: string;
  empty: boolean;
}

const SCORE_PLACEHOLDER = '- - - - -';
const WPM_PLACEHOLDER = '-- WPM';

/** The cell text for a filled slot, or the placeholders for an empty one (`null`). */
export function slotText(fields: RowFields | null): SlotText {
  if (fields === null) return { name: '', score: SCORE_PLACEHOLDER, wpm: WPM_PLACEHOLDER, empty: true };
  return { name: fields.name ?? NO_NAME, score: formatScore(fields.score), wpm: `${fields.wpm} WPM`, empty: false };
}

/** Characters of a pool in letters, digits, then punctuation (PUNCTUATION order). Throws on a character outside those sets. */
export function orderedCharacters(pool: readonly string[]): string[] {
  const chosen = new Set(pool);
  for (const ch of chosen) {
    if (!CHARACTER_ORDER.includes(ch)) throw new Error(`unknown character in board pool: ${ch}`);
  }
  return CHARACTER_ORDER.filter((ch) => chosen.has(ch));
}

/** The panel content for one entry: heading, four fact groups, and the character grid. */
export interface EntryDetail {
  name: string;
  facts: [label: string, value: string][][];
  characters: string[];
}

export function entryDetail(entry: BoardEntry, board: Board, formatDate: (at: number) => string): EntryDetail {
  const characters = orderedCharacters(entry.pool);
  const count = characters.length;
  return {
    name: entry.name ?? NO_NAME,
    facts: [
      [
        ['Score', formatScore(entry.score)],
        ['Mode', capitalize(board.mode)],
        ['Difficulty', capitalize(board.difficulty)],
        ['Progressive', board.progressive ? 'Yes' : 'No'],
        ['Date', formatDate(entry.at)],
      ],
      [['Character set', `${count} ${count === 1 ? 'character' : 'characters'}`]],
      [
        ['CW Speed', `${entry.wpm} WPM`],
        ['Asteroid Speed', `${entry.arcade.asteroidSpeed} px/s`],
        ['Spawn Interval', `${entry.arcade.spawnInterval.toFixed(1)} s`],
        ['Max Asteroids', `${entry.arcade.maxAsteroids}`],
        ['Asteroid Size', `${entry.arcade.asteroidSize.toFixed(2)}×`],
      ],
      [['Streak (max)', `${entry.longestStreak}  ×${entry.streakMultiplier.toFixed(1)}`]],
    ],
    characters,
  };
}

/**
 * Validates a GET /api/scores response. Throws `Error('bad board response')` when the shape does not match
 * BoardEntry; no field is defaulted.
 */
export function parseBoardEntries(raw: unknown): BoardEntry[] {
  if (!Array.isArray(raw)) throw new Error('bad board response');
  return raw.map(parseEntry);
}

/** The outcome of one board load: the board it was requested for, and its entries (null when it failed). */
export interface BoardLoadResult {
  board: Board;
  entries: BoardEntry[] | null;
}

/**
 * Wraps a board loader so that only the most recent request can deliver a result. A request superseded by a later
 * one resolves to 'stale', so a slow response cannot replace the board the player has moved on to.
 */
export function createBoardLoader(
  load: (board: Board) => Promise<BoardEntry[] | null>,
): (board: Board) => Promise<BoardLoadResult | 'stale'> {
  let latestRequest = 0;
  return async (requested) => {
    const request = ++latestRequest;
    const entries = await load(requested);
    return request === latestRequest ? { board: requested, entries } : 'stale';
  };
}

function stepValue<T>(order: readonly T[], current: T, step: 1 | -1): T {
  const index = order.indexOf(current);
  return order[(index + step + order.length) % order.length];
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function parseEntry(raw: unknown): BoardEntry {
  if (typeof raw !== 'object' || raw === null) throw new Error('bad board response');
  const r = raw as Record<string, unknown>;
  if (r.name !== undefined && typeof r.name !== 'string') throw new Error('bad board response');
  if (!isStringArray(r.pool)) throw new Error('bad board response');
  if (!isArcade(r.arcade)) throw new Error('bad board response');
  if (typeof r.score !== 'number' || typeof r.at !== 'number' || typeof r.wpm !== 'number') {
    throw new Error('bad board response');
  }
  if (typeof r.longestStreak !== 'number' || typeof r.streakMultiplier !== 'number') {
    throw new Error('bad board response');
  }
  return {
    ...(r.name !== undefined ? { name: r.name as string } : {}),
    score: r.score,
    at: r.at,
    wpm: r.wpm,
    pool: r.pool,
    arcade: r.arcade,
    longestStreak: r.longestStreak,
    streakMultiplier: r.streakMultiplier,
  };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isArcade(value: unknown): value is ArcadeValues {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.asteroidSpeed === 'number' &&
    typeof a.spawnInterval === 'number' &&
    typeof a.maxAsteroids === 'number' &&
    typeof a.asteroidSize === 'number'
  );
}
