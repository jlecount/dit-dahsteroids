import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  axisLabel,
  boardLabel,
  boardOffer,
  boardQuery,
  boardSettings,
  createBoardLoader,
  cycleBoard,
  defaultBoard,
  entryDetail,
  formatScore,
  orderedCharacters,
  parseBoardEntries,
  slotText,
  type Board,
  type BoardEntry,
  type PlayerBoardSettings,
} from '../src/training/leaderboard';
import { fetchBoard } from '../src/training/remote';
import { DEFAULT_CONFIG, applyConfigPatch } from '../src/config';
import { CURRENT_SCORING_VERSION, getScoringVersion } from '../shared/scoring/scoring.js';

const MEDIUM = { asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 };
const entry = (over: Partial<BoardEntry> = {}): BoardEntry => ({
  name: 'BUBBA',
  score: 21100,
  at: 0,
  wpm: 30,
  pool: ['Z', '7', 'A', '?', 'C'],
  arcade: MEDIUM,
  longestStreak: 24,
  streakMultiplier: 3.3,
  ...over,
});
const board: Board = { mode: 'receive', difficulty: 'medium', progressive: true };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('default board', () => {
  it("follows the player's mode, difficulty and progressive setting", () => {
    expect(defaultBoard({ mode: 'send', difficulty: 'hard', progressive: false })).toEqual({
      board: { mode: 'send', difficulty: 'hard', progressive: false },
      learningNote: false,
    });
  });

  it('shows the Receive board with a note in Learning mode', () => {
    expect(defaultBoard({ mode: 'learning', difficulty: 'easy', progressive: true })).toEqual({
      board: { mode: 'receive', difficulty: 'easy', progressive: true },
      learningNote: true,
    });
  });
});

describe('cycling and labels', () => {
  it('cycles each axis with wrap-around and leaves the others alone', () => {
    expect(cycleBoard(board, 'difficulty', 1).difficulty).toBe('hard');
    expect(cycleBoard({ ...board, difficulty: 'custom' }, 'difficulty', 1).difficulty).toBe('easy');
    expect(cycleBoard(board, 'difficulty', -1).difficulty).toBe('easy');
    expect(cycleBoard(board, 'mode', 1)).toEqual({ ...board, mode: 'send' });
    expect(cycleBoard(board, 'mode', -1)).toEqual({ ...board, mode: 'send' });
    expect(cycleBoard(board, 'progressive', 1)).toEqual({ ...board, progressive: false });
  });

  it('labels boards and axes', () => {
    expect(boardLabel(board)).toBe('RECEIVE · MEDIUM · PROGRESSIVE');
    expect(axisLabel({ ...board, progressive: false }, 'progressive')).toBe('STANDARD');
    expect(axisLabel(board, 'difficulty')).toBe('MEDIUM');
    expect(boardQuery(board)).toBe('mode=receive&difficulty=medium&progressive=1');
  });
});

describe('panel text', () => {
  it('formats scores with thousands separators', () => {
    expect(formatScore(301150)).toBe('301,150');
    expect(formatScore(950)).toBe('950');
  });

  it('orders characters as letters, digits, then punctuation', () => {
    expect(orderedCharacters(['Z', '7', 'A', '?', '.', '0'])).toEqual(['A', 'Z', '0', '7', '.', '?']);
  });

  it('builds the panel facts in mockup order', () => {
    expect(entryDetail(entry(), board, () => '12/14/2026')).toEqual({
      name: 'BUBBA',
      facts: [
        [
          ['Score', '21,100'],
          ['Mode', 'Receive'],
          ['Difficulty', 'Medium'],
          ['Progressive', 'Yes'],
          ['Date', '12/14/2026'],
        ],
        [['Character set', '5 characters']],
        [
          ['CW Speed', '30 WPM'],
          ['Asteroid Speed', '55 px/s'],
          ['Spawn Interval', '3.0 s'],
          ['Max Asteroids', '5'],
          ['Asteroid Size', '1.00×'],
        ],
        [['Streak (max)', '24  ×3.3']],
      ],
      characters: ['A', 'C', 'Z', '7', '?'],
    });
  });

  it('names an unnamed entry and singularizes one character', () => {
    const d = entryDetail(entry({ name: undefined, pool: ['K'], longestStreak: 0, streakMultiplier: 1 }), board, () => '');
    expect(d.name).toBe('———');
    expect(d.facts[1]).toEqual([['Character set', '1 character']]);
    expect(d.facts[3]).toEqual([['Streak (max)', '0  ×1.0']]);
  });
});

describe('board response', () => {
  it('rejects a malformed board response and accepts a valid one', () => {
    expect(() => parseBoardEntries([{ score: 1 }])).toThrow('bad board response');
    expect(() => parseBoardEntries({})).toThrow('bad board response');
    expect(parseBoardEntries([entry()])).toEqual([entry()]);
  });

  it('accepts an entry without a name', () => {
    const { name: _unused, ...withoutName } = entry();
    expect(parseBoardEntries([withoutName])).toEqual([withoutName]);
  });

  it('rejects a pool that is not an array of strings', () => {
    expect(() => parseBoardEntries([entry({ pool: [1 as unknown as string] })])).toThrow('bad board response');
  });

  it('rejects an arcade value that is not a number', () => {
    const arcade = { ...MEDIUM, spawnInterval: '3' };
    expect(() => parseBoardEntries([{ ...entry(), arcade }])).toThrow('bad board response');
  });
});

describe('board loader', () => {
  it('reports an earlier request as stale once a later one starts', async () => {
    const pending = new Map<string, (e: BoardEntry[]) => void>();
    const load = createBoardLoader((b) => new Promise((r) => pending.set(b.difficulty, r)));
    const first = load(board);
    const second = load({ ...board, difficulty: 'hard' });
    pending.get('hard')!([entry()]);
    pending.get('medium')!([]);
    expect(await second).toEqual({ board: { ...board, difficulty: 'hard' }, entries: [entry()] });
    expect(await first).toBe('stale');
  });
});

describe('fetchBoard', () => {
  it('requests the board named by its query and returns the parsed entries', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify([entry()]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchBoard({ ...board, progressive: true })).toEqual([entry()]);
    expect(fetchMock.mock.calls[0][0]).toBe('./api/scores?mode=receive&difficulty=medium&progressive=1');
  });

  it('returns null on a 400 response', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'bad board' }), { status: 400 }));
    expect(await fetchBoard(board)).toBeNull();
  });

  it('returns null when the request fails', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network down');
    });
    expect(await fetchBoard(board)).toBeNull();
  });
});

describe('board row text', () => {
  it('shows name, score and WPM for a filled slot', () => {
    expect(slotText({ name: 'BUBBA', score: 21100, wpm: 30 })).toEqual({ name: 'BUBBA', score: '21,100', wpm: '30 WPM', empty: false });
  });

  it('names an unnamed filled slot', () => {
    expect(slotText({ score: 950, wpm: 12 }).name).toBe('———');
  });

  it('shows placeholders and a blank name for an empty slot', () => {
    expect(slotText(null)).toEqual({ name: '', score: '- - - - -', wpm: '-- WPM', empty: true });
  });
});

describe('board settings offer', () => {
  const player: PlayerBoardSettings = { mode: 'receive', difficulty: 'medium', progressive: true };

  it('no offer for a matching board', () => {
    expect(boardOffer(player, { mode: 'receive', difficulty: 'medium', progressive: true })).toBeNull();
    expect(boardOffer({ ...player, difficulty: 'custom' }, { mode: 'receive', difficulty: 'custom', progressive: true })).toBeNull();
  });

  it('names all three settings when any one differs', () => {
    expect(boardOffer(player, { mode: 'send', difficulty: 'medium', progressive: true })).toBe('CHANGE YOUR SETTINGS TO: SEND · MEDIUM · PROGRESSIVE?');
    expect(boardOffer(player, { mode: 'receive', difficulty: 'hard', progressive: true })).toBe('CHANGE YOUR SETTINGS TO: RECEIVE · HARD · PROGRESSIVE?');
    expect(boardOffer(player, { mode: 'receive', difficulty: 'medium', progressive: false })).toBe('CHANGE YOUR SETTINGS TO: RECEIVE · MEDIUM · STANDARD?');
  });

  it('no offer for a Custom board', () => {
    expect(boardOffer(player, { mode: 'send', difficulty: 'custom', progressive: false })).toBeNull();
  });

  it('offers Receive to a Learning player', () => {
    expect(boardOffer({ ...player, mode: 'learning' }, { mode: 'receive', difficulty: 'medium', progressive: true })).toBe('CHANGE YOUR SETTINGS TO: RECEIVE · MEDIUM · PROGRESSIVE?');
  });

  it('adopting a preset board sets its preset arcade values', () => {
    const custom = applyConfigPatch(DEFAULT_CONFIG, { asteroidSpeed: 99 });
    const next = applyConfigPatch(custom, boardSettings({ mode: 'send', difficulty: 'hard', progressive: true }));
    expect(next.mode).toBe('send');
    expect(next.difficulty).toBe('hard');
    expect(next.progressive).toBe(true);
    const hard = getScoringVersion(CURRENT_SCORING_VERSION).presets.hard;
    expect({ asteroidSpeed: next.asteroidSpeed, spawnInterval: next.spawnInterval, maxAsteroids: next.maxAsteroids, asteroidSize: next.asteroidSize }).toEqual({
      asteroidSpeed: hard.asteroidSpeed,
      spawnInterval: hard.spawnInterval,
      maxAsteroids: hard.maxAsteroids,
      asteroidSize: hard.asteroidSize,
    });
  });
});
