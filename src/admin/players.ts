// Players panel logic: which players are selected and their colours, table sorting, and cell text. No DOM.

import type { PlayerStats } from './statsTypes';

export const PLAYER_COLOR_VARS = ['started', 'finished', 'quit', 'abandoned', 'ips', 'wpm'] as const;
export const MAX_SELECTED = 6;
export const DEFAULT_SELECTED = 5;

/** Callsign to colour variable name, in selection order. */
export type PlayerSelection = ReadonlyMap<string, string>;

export type PlayerSortKey =
  | 'selected'
  | 'name'
  | 'activeBuckets'
  | 'games'
  | 'gamesAll'
  | 'firstSeen'
  | 'lastSeen'
  | 'secondsPlayed'
  | 'country';

export type SortDirection = 'ascending' | 'descending';

const MS_PER_UTC_DAY = 86_400_000;

const compareNames = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const firstFreeColor = (selection: PlayerSelection): string => {
  const inUse = new Set(selection.values());
  const free = PLAYER_COLOR_VARS.find((colorVar) => !inUse.has(colorVar));
  if (free === undefined) throw new Error('no free player colour');
  return free;
};

/** The top players by active buckets, then games, then name, each given the next colour in palette order. */
export const defaultSelection = (players: PlayerStats[]): PlayerSelection => {
  const ranked = [...players].sort(
    (a, b) => b.activeBuckets - a.activeBuckets || b.games - a.games || compareNames(a.name, b.name),
  );
  return new Map(
    ranked.slice(0, DEFAULT_SELECTED).map((player, i) => [player.name, PLAYER_COLOR_VARS[i]!]),
  );
};

/** Keeps the previous selection entries whose players are still present, or the default selection when none remain. */
export const reconcileSelection = (previous: PlayerSelection, players: PlayerStats[]): PlayerSelection => {
  const present = new Set(players.map((player) => player.name));
  const kept = [...previous].filter(([name]) => present.has(name));
  return kept.length > 0 ? new Map(kept) : defaultSelection(players);
};

/** Removes the player when selected; otherwise adds them with the first free colour, unless the selection is full. */
export const toggleSelection = (selection: PlayerSelection, name: string): PlayerSelection => {
  if (selection.has(name)) {
    return new Map([...selection].filter(([selectedName]) => selectedName !== name));
  }
  if (selection.size >= MAX_SELECTED) return selection;
  return new Map([...selection, [name, firstFreeColor(selection)]]);
};

const numericSortValue = (player: PlayerStats, key: PlayerSortKey, selection: PlayerSelection): number => {
  switch (key) {
    case 'selected': return selection.has(player.name) ? 1 : 0;
    case 'activeBuckets': return player.activeBuckets;
    case 'games': return player.games;
    case 'gamesAll': return player.gamesAll;
    case 'firstSeen': return player.firstSeen;
    case 'lastSeen': return player.lastSeen;
    case 'secondsPlayed': return player.secondsPlayed;
    case 'name':
    case 'country':
      throw new Error(`sort key ${key} is not numeric`);
  }
};

const comparePrimary = (
  a: PlayerStats,
  b: PlayerStats,
  key: PlayerSortKey,
  direction: SortDirection,
  selection: PlayerSelection,
): number => {
  const sign = direction === 'ascending' ? 1 : -1;
  if (key === 'name') return sign * compareNames(a.name, b.name);
  if (key === 'country') {
    if (a.country === null || b.country === null) {
      if (a.country === b.country) return 0;
      return a.country === null ? 1 : -1;
    }
    return sign * compareNames(a.country, b.country);
  }
  return sign * (numericSortValue(a, key, selection) - numericSortValue(b, key, selection));
};

/** A new array sorted by the key and direction. Ties fall back to name ascending; a missing country sorts last. */
export const sortPlayers = (
  players: PlayerStats[],
  key: PlayerSortKey,
  direction: SortDirection,
  selection: PlayerSelection,
): PlayerStats[] =>
  [...players].sort(
    (a, b) => comparePrimary(a, b, key, direction, selection) || compareNames(a.name, b.name),
  );

/** Whole UTC days between the last-seen time and now, worded as today, yesterday or N days ago. */
export const lastSeenText = (lastSeen: number, now: number): string => {
  // The server and the browser clocks differ, so lastSeen can fall on a later UTC day than now.
  const days = Math.max(0, Math.floor(now / MS_PER_UTC_DAY) - Math.floor(lastSeen / MS_PER_UTC_DAY));
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
};

/** Hours and minutes, minutes floored: 3725 seconds is "1h 02m". */
export const durationText = (seconds: number): string => {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = String(totalMinutes % 60).padStart(2, '0');
  return `${hours}h ${minutes}m`;
};

/** The UTC calendar date as YYYY-MM-DD. */
export const utcDateText = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** Amateur radio callsign: 1–2 letter prefix, one digit, 1–3 letter suffix (1x1 through 2x3). */
const CALLSIGN_PATTERN = /^[A-Z]{1,2}[0-9][A-Z]{1,3}$/i;

/** The QRZ.com lookup URL for a name shaped like a callsign, otherwise null. */
export const qrzUrl = (name: string): string | null =>
  CALLSIGN_PATTERN.test(name) ? `https://www.qrz.com/db/${name.toUpperCase()}` : null;

/** "YYYY-MM-DD HH:MM ZZZ" for an epoch-millisecond time in the given IANA time zone, 24-hour clock. */
export const localTimeText = (time: number, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(new Date(time));
  const part = (type: Intl.DateTimeFormatPartTypes): string => {
    const found = parts.find((entry) => entry.type === type);
    if (found === undefined) throw new Error(`date format has no ${type} part`);
    return found.value;
  };
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')} ${part('timeZoneName')}`;
};

const countedList = (entries: { label: string; games: number }[]): string =>
  entries.length === 0 ? 'none' : entries.map(({ label, games }) => `${label} (${games})`).join(', ');

/** Hover text for a player row: callsign, last and first game in `timeZone`, and the range's IPs and countries. */
export const playerDetailText = (player: PlayerStats, range: string, timeZone: string): string =>
  [
    player.name,
    `Last game: ${localTimeText(player.lastSeen, timeZone)}`,
    `First game: ${localTimeText(player.firstSeen, timeZone)}`,
    `IPs · ${range}: ${countedList(player.ips.map(({ ip, games }) => ({ label: ip, games })))}`,
    `Countries · ${range}: ${countedList(player.countries.map(({ country, games }) => ({ label: country, games })))}`,
  ].join('\n');
