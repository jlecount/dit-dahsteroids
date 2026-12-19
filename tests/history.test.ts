import { describe, expect, it } from 'vitest';
import { MemoryHistoryStore, toStored, type SessionMeta } from '../src/training/history';
import type { Attempt } from '../src/training/log';

const meta: SessionMeta = {
  id: 's1', startedAt: 1_000_000, mode: 'receive', playback: 'once', wpm: 25, sidetone: 600, pool: ['K', 'M'], targeting: 'keyboard',
};
const att = (expected: string, correct: boolean, over: Partial<Attempt> = {}): Attempt => ({
  time: 5, asteroidId: 1, expected, typed: correct ? expected : 'X', correct, latency: 1, early: false, heard: 1, hinted: false, ...over,
});

describe('history', () => {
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

  it('loads each stored session with its own attempts', async () => {
    const store = new MemoryHistoryStore();
    const second = { ...meta, id: 's2', startedAt: 2_000_000 };
    await store.saveSession(meta, toStored(meta, [att('K', true), att('M', true)]));
    await store.saveSession(second, toStored(second, [att('R', false)]));

    const sessions = await store.loadSessions();

    expect(sessions.map((s) => s.meta)).toEqual([meta, second]);
    expect(sessions[0]!.attempts.map((a) => a.expected)).toEqual(['K', 'M']);
    expect(sessions[1]!.attempts.map((a) => a.expected)).toEqual(['R']);
  });

  it('omits a session that has no attempts', async () => {
    const store = new MemoryHistoryStore();
    await store.saveSession(meta, []);

    expect(await store.loadSessions()).toEqual([]);
  });

  it('keeps the hinted flag on stored attempts for the Progress figures to filter on', () => {
    const [hinted] = toStored(meta, [att('K', true, { hinted: true })]);
    expect(hinted!.hinted).toBe(true);
    expect(hinted!.sessionId).toBe('s1');
  });
});
