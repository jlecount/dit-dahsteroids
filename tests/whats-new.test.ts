import { describe, expect, it } from 'vitest';
import { isUnseenNewsIndex, newsCountText, stepNewsPage, whatsNewOpeningIndex } from '../src/ui/whatsNew';

describe('newsCountText', () => {
  it('states the number of unseen entries', () => {
    expect(newsCountText(0)).toBe('No new changes since your last visit');
    expect(newsCountText(1)).toBe('1 new change since your last visit');
    expect(newsCountText(5)).toBe('5 new changes since your last visit');
    expect(newsCountText(12)).toBe('12 new changes since your last visit');
  });
});

describe('stepNewsPage', () => {
  it('moves one entry in either direction', () => {
    expect(stepNewsPage(2, 1, 5)).toBe(3);
    expect(stepNewsPage(2, -1, 5)).toBe(1);
  });

  it('holds at both ends without wrapping', () => {
    expect(stepNewsPage(0, -1, 5)).toBe(0);
    expect(stepNewsPage(4, 1, 5)).toBe(4);
    expect(stepNewsPage(0, 1, 1)).toBe(0);
  });
});

describe('isUnseenNewsIndex', () => {
  it('marks the last `unseen` entries, since entries are oldest first', () => {
    expect([0, 1, 2, 3, 4].map((i) => isUnseenNewsIndex(i, 5, 2))).toEqual([false, false, false, true, true]);
  });

  it('marks none when nothing is unseen and all when everything is', () => {
    expect([0, 1, 2].map((i) => isUnseenNewsIndex(i, 3, 0))).toEqual([false, false, false]);
    expect([0, 1, 2].map((i) => isUnseenNewsIndex(i, 3, 3))).toEqual([true, true, true]);
  });
});

describe('whatsNewOpeningIndex', () => {
  it('opens on the oldest unseen entry', () => {
    expect(whatsNewOpeningIndex(5, 2)).toBe(3);
    expect(whatsNewOpeningIndex(5, 5)).toBe(0);
    expect(whatsNewOpeningIndex(5, 1)).toBe(4);
  });

  it('opens on the first entry when nothing is unseen', () => {
    expect(whatsNewOpeningIndex(5, 0)).toBe(0);
  });
});
