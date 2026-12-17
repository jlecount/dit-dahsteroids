import { describe, expect, it } from 'vitest';
import {
  defaultSelection, durationText, lastSeenText, PLAYER_COLOR_VARS, reconcileSelection, sortPlayers, toggleSelection,
  utcDateText,
} from '../src/admin/players';
import type { PlayerStats } from '../src/admin/statsTypes';

const player = (name: string, overrides: Partial<PlayerStats> = {}): PlayerStats => ({
  name,
  perBucket: [],
  activeBuckets: 0,
  games: 0,
  gamesAll: 0,
  firstSeen: 0,
  lastSeen: 0,
  secondsPlayed: 0,
  country: null,
  isNew: false,
  ...overrides,
});

describe('defaultSelection', () => {
  it('takes the top 5 by active buckets, then games, then name, in palette order', () => {
    const players = [
      player('A', { activeBuckets: 1 }),
      player('B', { activeBuckets: 3, games: 4 }),
      player('C', { activeBuckets: 3, games: 9 }),
      player('D', { activeBuckets: 2 }),
      player('E', { activeBuckets: 2 }),
      player('F', { activeBuckets: 5 }),
    ];
    expect([...defaultSelection(players)]).toEqual([
      ['F', 'started'], ['C', 'finished'], ['B', 'quit'], ['D', 'abandoned'], ['E', 'ips'],
    ]);
  });
});

describe('toggleSelection', () => {
  it('adds with the first free colour and removes', () => {
    const selection = new Map([['A', 'started'], ['B', 'finished']]);
    const removed = toggleSelection(selection, 'A');
    expect([...removed]).toEqual([['B', 'finished']]);
    expect(toggleSelection(removed, 'C').get('C')).toBe('started');
  });

  it('adds nothing past 6', () => {
    const full = new Map(PLAYER_COLOR_VARS.map((colorVar, i) => [`P${i}`, colorVar]));
    expect(toggleSelection(full, 'X')).toBe(full);
  });
});

describe('reconcileSelection', () => {
  it('keeps present players with their colours', () => {
    const previous = new Map([['A', 'quit'], ['GONE', 'started']]);
    expect([...reconcileSelection(previous, [player('A'), player('B')])]).toEqual([['A', 'quit']]);
  });

  it('falls back to the default when none remain', () => {
    expect([...reconcileSelection(new Map([['GONE', 'quit']]), [player('B')])]).toEqual([['B', 'started']]);
  });
});

describe('sortPlayers', () => {
  const players = [
    player('B', { country: 'DE', games: 2 }),
    player('A', { country: null, games: 2 }),
    player('C', { country: 'AT', games: 5 }),
  ];
  const namesOf = (sorted: PlayerStats[]) => sorted.map((p) => p.name);

  it('sorts descending with name ties ascending', () => {
    expect(namesOf(sortPlayers(players, 'games', 'descending', new Map()))).toEqual(['C', 'A', 'B']);
  });

  it('puts a missing country last both ways', () => {
    expect(namesOf(sortPlayers(players, 'country', 'ascending', new Map()))).toEqual(['C', 'B', 'A']);
    expect(namesOf(sortPlayers(players, 'country', 'descending', new Map()))).toEqual(['B', 'C', 'A']);
  });

  it('sorts selected players first when descending', () => {
    expect(namesOf(sortPlayers(players, 'selected', 'descending', new Map([['C', 'quit']])))).toEqual(['C', 'A', 'B']);
  });
});

it('formats last seen and time played', () => {
  const now = Date.UTC(2026, 11, 16, 0, 5);
  expect(lastSeenText(Date.UTC(2026, 11, 16, 0, 1), now)).toBe('today');
  expect(lastSeenText(Date.UTC(2026, 11, 15, 23, 59), now)).toBe('yesterday');
  expect(lastSeenText(Date.UTC(2026, 11, 12, 12), now)).toBe('4 days ago');
  expect(durationText(0)).toBe('0h 00m');
  expect(durationText(3725)).toBe('1h 02m');
  expect(utcDateText(Date.UTC(2026, 0, 5, 23))).toBe('2026-01-05');
});

it('reads a last-seen time on a later UTC day than now as today', () => {
  const now = Date.UTC(2026, 11, 15, 23, 58);
  expect(lastSeenText(Date.UTC(2026, 11, 16, 0, 3), now)).toBe('today');
});
