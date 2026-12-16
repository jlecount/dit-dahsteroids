import { describe, expect, it } from 'vitest';
import { MemoryHistoryStore, charStats, toStored, type SessionMeta } from '../src/training/history';
import type { Attempt } from '../src/training/log';
import type { StoredAttempt } from '../src/training/history';

const meta: SessionMeta = {
  id: 's1', startedAt: 1_000_000, mode: 'receive', playback: 'once', wpm: 25, sidetone: 600, pool: ['K', 'M'], targeting: 'keyboard',
};
const att = (expected: string, correct: boolean, over: Partial<Attempt> = {}): Attempt => ({
  time: 5, asteroidId: 1, expected, typed: correct ? expected : 'X', correct, latency: 1, early: false, heard: 1, hinted: false, ...over,
});

describe('history', () => {
  it('computes per-character stats', () => {
    const rows = toStored(meta, [
      att('K', true, { time: 1, latency: 1 }),
      att('K', true, { time: 2, latency: 3 }),
      att('K', false, { time: 3 }),
      att('M', true, { time: 4, heard: 2 }),
    ]);
    const [k, m] = charStats(rows);
    expect(k!.char).toBe('K');
    expect(k!.presentations).toBe(3);
    expect(k!.incorrect).toBe(1);
    expect(k!.medianLatency).toBe(2);
    expect(k!.firstHearingRate).toBeCloseTo(2 / 3);
    expect(m!.firstHearingRate).toBe(0);
  });

  it('leaves hinted attempts out of every figure', () => {
    const rows = toStored(meta, [
      att('K', true, { time: 1, latency: 1 }),
      att('K', false, { time: 2 }),
      att('K', true, { time: 3, latency: 9, hinted: true }),
      att('K', false, { time: 4, hinted: true }),
      att('M', true, { time: 5, hinted: true }),
    ]);
    const stats = charStats(rows);
    expect(stats.map((s) => s.char)).toEqual(['K']);
    const [k] = stats;
    expect(k!.presentations).toBe(2);
    expect(k!.correct).toBe(1);
    expect(k!.incorrect).toBe(1);
    expect(k!.accuracy).toBe(0.5);
    expect(k!.medianLatency).toBe(1);
    expect(k!.firstHearingRate).toBe(0.5);
  });

  it('counts stored attempts that predate the hinted field as not hinted', () => {
    const legacy = toStored(meta, [att('K', true, { time: 1 })]).map(({ hinted: _hinted, ...rest }) => rest) as StoredAttempt[];
    const [k] = charStats(legacy);
    expect(k!.presentations).toBe(1);
    expect(k!.correct).toBe(1);
  });

  it('loads stored attempts that still carry the retired referenceUses field and ignores it', () => {
    const stored = { ...toStored(meta, [att('K', true, { time: 1, latency: 1 })])[0]!, referenceUses: 2 } as StoredAttempt;
    const [k] = charStats([stored]);
    expect(k!.presentations).toBe(1);
    expect(k!.correct).toBe(1);
    expect(k!.firstHearingRate).toBe(1);
  });

  it('gives a trend only with enough history', () => {
    const few = toStored(meta, Array.from({ length: 5 }, (_, i) => att('K', true, { time: i })));
    expect(charStats(few)[0]!.trend).toBeNull();
    const many = toStored(meta, [
      ...Array.from({ length: 10 }, (_, i) => att('K', false, { time: i })),
      ...Array.from({ length: 10 }, (_, i) => att('K', true, { time: 10 + i })),
    ]);
    expect(charStats(many)[0]!.trend).toBe(1);
  });

  it('stores wall-clock times and accumulates across sessions', async () => {
    const store = new MemoryHistoryStore();
    await store.saveSession(meta, toStored(meta, [att('K', true, { time: 10 }), att('K', true, { time: 12 })]));
    await store.saveSession({ ...meta, id: 's2' }, toStored({ ...meta, id: 's2' }, [att('M', true)]));
    const all = await store.loadAttempts();
    expect(all).toHaveLength(3);
    expect(all[1]!.at - all[0]!.at).toBe(2000);
    await store.clear();
    expect(await store.loadAttempts()).toHaveLength(0);
  });
});
