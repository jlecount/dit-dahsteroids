import { describe, expect, it } from 'vitest';
import {
  defaultSelection, durationText, lastSeenText, PLAYER_COLOR_VARS, playerDetailText, playersHeadingText, qrzUrl,
  reconcileSelection, sortPlayers, toggleSelection,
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
  ips: [],
  countries: [],
  registered: false,
  emailUnconfirmed: false,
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
      ['F', 'started'], ['C', 'finished'], ['B', 'gold'], ['D', 'abandoned'], ['E', 'ips'],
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
    const previous = new Map([['A', 'abandoned'], ['GONE', 'started']]);
    expect([...reconcileSelection(previous, [player('A'), player('B')])]).toEqual([['A', 'abandoned']]);
  });

  it('falls back to the default when none remain', () => {
    expect([...reconcileSelection(new Map([['GONE', 'abandoned']]), [player('B')])]).toEqual([['B', 'started']]);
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
    expect(namesOf(sortPlayers(players, 'selected', 'descending', new Map([['C', 'abandoned']])))).toEqual(['C', 'A', 'B']);
  });
});

describe('lastSeenText', () => {
  const LA = 'America/Los_Angeles';
  // 12:01 AM PST on Dec 18.
  const now = Date.UTC(2026, 11, 18, 8, 1);

  it('counts local calendar days between last seen and now', () => {
    expect(lastSeenText(Date.UTC(2026, 11, 18, 8, 0), now, LA)).toBe('1 minute ago');
    expect(lastSeenText(Date.UTC(2026, 11, 18, 7, 59), now, LA)).toBe('yesterday');
    expect(lastSeenText(Date.UTC(2026, 11, 14, 12), now, LA)).toBe('4 days ago');
  });

  it('reads a last-seen time after now as 0 minutes ago', () => {
    // 11:58 PM PST on Dec 17 is now; last seen is 1:00 AM PST on Dec 18.
    expect(lastSeenText(Date.UTC(2026, 11, 18, 9, 0), Date.UTC(2026, 11, 18, 7, 58), LA)).toBe('0 minutes ago');
  });

  it('words a last-seen time earlier today as hours and minutes ago', () => {
    // 3:45 PM PST on Dec 18.
    const afternoon = Date.UTC(2026, 11, 18, 23, 45);
    expect(lastSeenText(Date.UTC(2026, 11, 18, 23, 3), afternoon, LA)).toBe('42 minutes ago');
    expect(lastSeenText(Date.UTC(2026, 11, 18, 22, 45), afternoon, LA)).toBe('1 hour 0 minutes ago');
    expect(lastSeenText(Date.UTC(2026, 11, 18, 21, 44, 30), afternoon, LA)).toBe('2 hours 0 minutes ago');
    expect(lastSeenText(Date.UTC(2026, 11, 18, 10, 14), afternoon, LA)).toBe('13 hours 31 minutes ago');
  });
});

it('formats time played', () => {
  expect(durationText(0)).toBe('0h 00m');
  expect(durationText(3725)).toBe('1h 02m');
});

describe('qrzUrl', () => {
  it('links callsigns with a 1-2 letter prefix, one digit and a 1-3 letter suffix', () => {
    for (const callsign of ['K1A', 'W1AW', 'K1ABC', 'AB1C', 'AB1CD', 'AB1CDE']) {
      expect(qrzUrl(callsign)).toBe(`https://www.qrz.com/db/${callsign}`);
    }
  });

  it('upper-cases a lower-case callsign', () => {
    expect(qrzUrl('w1aw')).toBe('https://www.qrz.com/db/W1AW');
  });

  it('does not link other names', () => {
    for (const name of ['ALPHA', 'ABC1DE', 'W12AB', 'W1ABCD', '1AB', 'W1AW/P', 'K 1AB', '']) {
      expect(qrzUrl(name)).toBeNull();
    }
  });
});

describe('player detail text', () => {
  it('lists the last and first game in local time, then IPs and countries with game counts', () => {
    const detail = playerDetailText(
      player('W1AW', {
        lastSeen: Date.UTC(2026, 11, 17, 16, 42),
        firstSeen: Date.UTC(2026, 11, 1, 20, 0),
        ips: [{ ip: '2.2.2.2', games: 2 }, { ip: '1.1.1.1', games: 1 }],
        countries: [{ country: 'US', games: 3 }],
      }),
      '7d',
      'America/Los_Angeles',
    );
    expect(detail).toBe([
      'W1AW',
      'Last game: 2026-12-17 8:42 AM PST',
      'First game: 2026-12-01 12:00 PM PST',
      'IPs · 7d: 2.2.2.2 (2), 1.1.1.1 (1)',
      'Countries · 7d: US (3)',
    ].join('\n'));
  });

  it('says none when the range has no IPs or countries', () => {
    const detail = playerDetailText(player('ALPHA'), '1d', 'UTC');
    expect(detail.split('\n').slice(3)).toEqual(['IPs · 1d: none', 'Countries · 1d: none']);
  });
});

describe('playersHeadingText', () => {
  it('counts the listed players and how many of them are registered', () => {
    expect(playersHeadingText([player('W1AW', { registered: true }), player('K1ABC')])).toBe('2 players · 1 registered');
  });
});
