import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearConfirmToken, isOnboarded, loadAccountCallsign, loadConfirmToken, retireOldScaleScores, saveAccountCallsign, saveConfirmToken } from '../src/ui/storage';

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

describe('isOnboarded', () => {
  const CALLSIGN = 'dit-dahsteroids.callsign.v1';

  it('is true once onboarded with a callsign', () => {
    expect(isOnboarded(mapStore({ [ONBOARDED]: '1', [CALLSIGN]: 'K1ABC' }))).toBe(true);
  });

  it('is true for an earlier profile that has a callsign', () => {
    expect(isOnboarded(mapStore({ 'dit-dahsteroids.config.v1': '{}', [CALLSIGN]: 'K1ABC' }))).toBe(true);
  });

  it('is false without a callsign, even when onboarded or holding earlier profile data', () => {
    expect(isOnboarded(mapStore({ [ONBOARDED]: '1' }))).toBe(false);
    expect(isOnboarded(mapStore({ 'dit-dahsteroids.config.v1': '{}', 'dit-dahsteroids.highscores.v2': '[]' }))).toBe(false);
  });

  it('is false when the stored callsign cleans to nothing', () => {
    expect(isOnboarded(mapStore({ [ONBOARDED]: '1', [CALLSIGN]: '!!' }))).toBe(false);
  });
});

describe('account callsign storage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads an empty string when nothing is saved', () => {
    vi.stubGlobal('localStorage', mapStore());
    expect(loadAccountCallsign()).toBe('');
  });

  it('round-trips the saved callsign under its own key', () => {
    const store = mapStore();
    vi.stubGlobal('localStorage', store);
    saveAccountCallsign('K1ABC');
    expect(store.entries.get('dit-dahsteroids.accountCallsign.v1')).toBe('K1ABC');
    expect(loadAccountCallsign()).toBe('K1ABC');
  });
});

describe('the confirmation link token', () => {
  it('is recalled after it is saved, and gone after it is cleared', () => {
    const store = mapStore();
    expect(loadConfirmToken(store)).toBeNull();
    saveConfirmToken('abc', store);
    expect(loadConfirmToken(store)).toBe('abc');
    clearConfirmToken(store);
    expect(loadConfirmToken(store)).toBeNull();
  });

  it('is null when storage is unavailable', () => {
    const broken = { getItem: () => { throw new Error('denied'); } };
    expect(loadConfirmToken(broken)).toBeNull();
  });
});
