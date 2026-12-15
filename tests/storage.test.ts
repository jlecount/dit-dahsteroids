import { describe, expect, it } from 'vitest';
import { retireOldScaleScores } from '../src/ui/storage';

const OLD_SCORES = 'dit-dahsteroids.highscores.v1';
const ONBOARDED = 'dit-dahsteroids.onboarded.v1';

function mapStore(initial: Record<string, string> = {}) {
  const entries = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    entries,
    writes,
    getItem: (k: string) => entries.get(k) ?? null,
    setItem: (k: string, v: string) => { writes.push(k); entries.set(k, v); },
    removeItem: (k: string) => { writes.push(k); entries.delete(k); },
  };
}

describe('retireOldScaleScores', () => {
  it('removes old-scale scores and keeps the player onboarded', () => {
    const store = mapStore({ [OLD_SCORES]: '[{"score":900,"at":1,"wpm":20}]' });
    retireOldScaleScores(store);
    expect(store.entries.has(OLD_SCORES)).toBe(false);
    expect(store.entries.get(ONBOARDED)).toBe('1');
  });

  it('writes nothing when there are no old-scale scores', () => {
    const store = mapStore();
    retireOldScaleScores(store);
    expect(store.writes).toEqual([]);
  });

  it('leaves config, callsign and theme untouched', () => {
    const kept = {
      'dit-dahsteroids.config.v1': '{"wpm":20}',
      'dit-dahsteroids.callsign.v1': 'K1ABC',
      'dit-dahsteroids.theme.v1': 'amber',
    };
    const store = mapStore({ ...kept, [OLD_SCORES]: '[]' });
    retireOldScaleScores(store);
    for (const [k, v] of Object.entries(kept)) expect(store.entries.get(k)).toBe(v);
  });
});
