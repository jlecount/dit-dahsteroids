import { describe, expect, it } from 'vitest';
import type { PlayerNewsEntry } from '../src/news/playerNewsLog';
import { newestNewsVersion, titleNewsPrompt, unseenNewsCount } from '../src/news/playerNewsSeen';
import { loadPlayerNewsSeen, savePlayerNewsSeen } from '../src/ui/storage';

const SEEN_KEY = 'dit-dahsteroids.player-news-seen.v1';

function entry(version: string): PlayerNewsEntry {
  return { version, date: '2026-12-19', title: `Change ${version}`, copy: ['Copy.'], detailsSectionId: null };
}

// Oldest first, as the reader returns them.
const ENTRIES: PlayerNewsEntry[] = [entry('1.7.0'), entry('1.8.0'), entry('1.9.0')];

function mapStore(initial: Record<string, string> = {}) {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    getItem: (k: string) => entries.get(k) ?? null,
    setItem: (k: string, v: string) => { entries.set(k, v); },
  };
}

describe('unseenNewsCount', () => {
  it('counts entries newer than the stored version', () => {
    expect(unseenNewsCount(ENTRIES, '1.7.0', true)).toBe(2);
  });

  it('is zero when the stored version is the newest entry', () => {
    expect(unseenNewsCount(ENTRIES, '1.9.0', true)).toBe(0);
  });

  it('counts entries above 1.3.0 for an onboarded player with no stored version', () => {
    expect(unseenNewsCount(ENTRIES, null, true)).toBe(3);
    expect(unseenNewsCount([entry('1.3.0'), entry('1.4.0'), ...ENTRIES], null, true)).toBe(4);
  });

  it('is zero for a player who has not finished setup and has no stored version', () => {
    expect(unseenNewsCount(ENTRIES, null, false)).toBe(0);
  });

  it('treats a stored value that is not a version as missing', () => {
    expect(unseenNewsCount(ENTRIES, 'garbage', true)).toBe(3);
    expect(unseenNewsCount(ENTRIES, 'garbage', false)).toBe(0);
  });

  it('compares versions numerically', () => {
    expect(unseenNewsCount([entry('1.9.0')], '1.10.0', true)).toBe(0);
    expect(unseenNewsCount([entry('1.10.0')], '1.9.0', true)).toBe(1);
  });
});

describe('titleNewsPrompt', () => {
  it('is new-features when an onboarded player has unseen entries', () => {
    expect(titleNewsPrompt(ENTRIES, '1.7.0', true)).toBe('new-features');
    expect(titleNewsPrompt(ENTRIES, null, true)).toBe('new-features');
  });

  it('is first-visit for a visitor who has not finished setup and never opened What\'s New', () => {
    expect(titleNewsPrompt(ENTRIES, null, false)).toBe('first-visit');
    expect(titleNewsPrompt(ENTRIES, 'garbage', false)).toBe('first-visit');
  });

  it('is none once the visitor has opened What\'s New, or when nothing is unseen', () => {
    expect(titleNewsPrompt(ENTRIES, '1.9.0', false)).toBe('none');
    expect(titleNewsPrompt(ENTRIES, '1.9.0', true)).toBe('none');
  });
});

describe('newestNewsVersion', () => {
  it('returns the version of the newest entry', () => {
    expect(newestNewsVersion(ENTRIES)).toBe('1.9.0');
  });

  it('throws when there are no entries', () => {
    expect(() => newestNewsVersion([])).toThrow();
  });
});

describe('player news seen storage', () => {
  it('loads null when nothing is stored', () => {
    expect(loadPlayerNewsSeen(mapStore())).toBeNull();
  });

  it('round-trips the saved version under its own key', () => {
    const store = mapStore();
    savePlayerNewsSeen('1.7.0', store);
    expect(store.entries.get(SEEN_KEY)).toBe('1.7.0');
    expect(loadPlayerNewsSeen(store)).toBe('1.7.0');
  });
});
