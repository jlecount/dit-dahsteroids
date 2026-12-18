import { describe, expect, it } from 'vitest';
import {
  forText, isLive, liveHeadingText, minutesText, orderLiveSessions, statusText,
} from '../src/admin/liveSessions';
import type { LiveTimelineGame, LiveSessionStatus } from '../src/admin/statsTypes';

const NOW = Date.parse('2026-12-18T20:34:00Z');
const MINUTE = 60_000;
const ago = (minutes: number): number => NOW - minutes * MINUTE;

const game = (
  gameId: string,
  status: LiveSessionStatus,
  overrides: Partial<LiveTimelineGame> = {},
): LiveTimelineGame => ({
  gameId,
  name: gameId,
  status,
  playedAt: NOW,
  lastChunkAt: NOW,
  pausedSince: null,
  abandonedAt: null,
  segments: [],
  ...overrides,
});

describe('isLive', () => {
  it('is true for playing, paused and silent only', () => {
    expect(isLive('playing')).toBe(true);
    expect(isLive('paused')).toBe(true);
    expect(isLive('silent')).toBe(true);
    expect(isLive('finished')).toBe(false);
    expect(isLive('quit')).toBe(false);
    expect(isLive('abandoned')).toBe(false);
  });
});

describe('orderLiveSessions', () => {
  it('orders live games playing, paused, silent, each longest on air first, and ended games newest first', () => {
    const shuffled = [
      game('silent-5', 'silent', { playedAt: ago(5), lastChunkAt: ago(4) }),
      game('playing-2', 'playing', { playedAt: ago(2), lastChunkAt: ago(0) }),
      game('finished-20', 'finished', { playedAt: ago(60), lastChunkAt: ago(20) }),
      game('paused-14', 'paused', { playedAt: ago(14), lastChunkAt: ago(1), pausedSince: ago(1) }),
      game('playing-40', 'playing', { playedAt: ago(40), lastChunkAt: ago(0) }),
      game('abandoned-25', 'abandoned', { playedAt: ago(70), lastChunkAt: ago(25), abandonedAt: ago(10) }),
      game('quit-51', 'quit', { playedAt: ago(55), lastChunkAt: ago(51) }),
    ];
    const { live, ended } = orderLiveSessions(shuffled);
    expect(live.map((g) => g.gameId)).toEqual(['playing-40', 'playing-2', 'paused-14', 'silent-5']);
    expect(ended.map((g) => g.gameId)).toEqual(['finished-20', 'abandoned-25', 'quit-51']);
  });

  it('returns empty lists for no games', () => {
    expect(orderLiveSessions([])).toEqual({ live: [], ended: [] });
  });
});

describe('minutesText', () => {
  it('uses <1m under a minute, Nm under an hour, and Hh MMm from an hour', () => {
    expect(minutesText(30_000)).toBe('<1m');
    expect(minutesText(0)).toBe('<1m');
    expect(minutesText(40 * MINUTE)).toBe('40m');
    expect(minutesText(65 * MINUTE)).toBe('1h 05m');
    expect(minutesText(85 * MINUTE + 59_000)).toBe('1h 25m');
  });
});

describe('statusText', () => {
  it('describes each status', () => {
    expect(statusText(game('a', 'playing'), NOW)).toBe('playing');
    expect(statusText(game('b', 'paused', { pausedSince: ago(75) }), NOW)).toBe('paused 1h 15m');
    expect(statusText(game('c', 'silent', { lastChunkAt: ago(4) }), NOW)).toBe('silent 4m');
    expect(statusText(game('d', 'finished'), NOW)).toBe('finished');
    expect(statusText(game('e', 'quit'), NOW)).toBe('quit');
    expect(statusText(game('f', 'abandoned'), NOW)).toBe('abandoned');
  });
});

describe('forText', () => {
  it('shows time on air for live games and time since the last chunk for ended games', () => {
    expect(forText(game('a', 'playing', { playedAt: ago(85) }), NOW)).toBe('1h 25m');
    expect(forText(game('b', 'finished', { lastChunkAt: ago(20) }), NOW)).toBe('20m ago');
  });
});

describe('liveHeadingText', () => {
  it('counts playing and paused games only', () => {
    expect(liveHeadingText([
      game('a', 'playing'), game('b', 'paused'), game('c', 'silent'), game('d', 'finished'),
    ])).toBe('Live sessions · 2 on air');
    expect(liveHeadingText([game('d', 'finished')])).toBe('Live sessions · 0 on air');
  });
});
