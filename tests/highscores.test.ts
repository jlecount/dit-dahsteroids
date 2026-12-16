import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_HIGH_SCORES, addHighScore, cleanName, parseHighScores, type HighScore } from '../src/training/highscores';
import { submitScore } from '../src/training/remote';

const hs = (score: number, at = 1): HighScore => ({ score, at, wpm: 20 });

describe('high scores', () => {
  it('ranks entries best-first and reports the rank', () => {
    let t: HighScore[] = [];
    t = addHighScore(t, hs(300)).table;
    t = addHighScore(t, hs(500)).table;
    const r = addHighScore(t, hs(400));
    expect(r.table.map((e) => e.score)).toEqual([500, 400, 300]);
    expect(r.rank).toBe(1);
  });

  it('ignores zero scores and caps the table', () => {
    expect(addHighScore([], hs(0)).rank).toBe(-1);
    let t: HighScore[] = [];
    for (let i = 1; i <= MAX_HIGH_SCORES; i++) t = addHighScore(t, hs(i * 100)).table;
    const r = addHighScore(t, hs(50));
    expect(r.rank).toBe(-1);
    expect(r.table).toHaveLength(MAX_HIGH_SCORES);
  });

  it('ties rank below earlier equal scores', () => {
    const t = [hs(200, 1)];
    expect(addHighScore(t, hs(200, 2)).rank).toBe(1);
  });

  it('parses stored data defensively', () => {
    expect(parseHighScores(null)).toEqual([]);
    expect(parseHighScores('nope')).toEqual([]);
    expect(parseHighScores('[{"score":5,"at":1,"wpm":20},{"x":1}]')).toHaveLength(1);
  });
});

describe('callsigns', () => {
  it('cleans names to callsign characters', () => {
    expect(cleanName(' w1aw/p ')).toBe('W1AW/P');
    expect(cleanName('a b!c')).toBe('ABC');
    expect(cleanName('x'.repeat(40))).toHaveLength(12);
  });
  it('keeps stored names and drops junk', () => {
    const t = parseHighScores('[{"score":5,"at":1,"wpm":20,"name":"k1abc"},{"score":4,"at":1,"wpm":20,"name":"!!"}]');
    expect(t[0]!.name).toBe('K1ABC');
    expect(t[1]!.name).toBeUndefined();
  });
});

describe('stored entries', () => {
  it('parseHighScores keeps fields it does not recognise', () => {
    const t = parseHighScores('[{"score":5,"at":1,"wpm":20,"name":"k1abc","foo":"bar"}]');
    expect(t[0]).toMatchObject({ score: 5, name: 'K1ABC', foo: 'bar' });
  });
});

describe('hint counts', () => {
  it('parseHighScores keeps a valid hint count and drops a bad one', () => {
    const t = parseHighScores(
      '[{"score":10,"at":1,"wpm":20,"hints":2},{"score":9,"at":2,"wpm":20,"hints":-1},' +
        '{"score":8,"at":3,"wpm":20,"hints":1.5},{"score":7,"at":4,"wpm":20,"name":"k1abc","hints":0}]',
    );
    expect(t.map((e) => e.hints)).toEqual([2, undefined, undefined, 0]);
    expect(t[3]!.name).toBe('K1ABC');
  });
});

describe('submitScore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubFetch = () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response()));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('sends hints when present', () => {
    const fetchMock = stubFetch();
    submitScore({ score: 5, at: 1, wpm: 20, hints: 3 });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({ score: 5, wpm: 20, hints: 3 });
  });

  it('omits the hints key when absent', () => {
    const fetchMock = stubFetch();
    submitScore({ score: 5, at: 1, wpm: 20 });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(init.body as string)).not.toHaveProperty('hints');
  });
});
