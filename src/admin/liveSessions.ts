// Live sessions roster: which games count as live, their row order, and roster text. Owns the ordering and wording of the live sessions roster. No DOM.

import type { LiveSessionStatus, LiveTimelineGame } from './statsTypes';

const MS_PER_MINUTE = 60_000;

/** Live statuses in display order: playing, then paused, then silent. */
const LIVE_STATUS_ORDER: readonly LiveSessionStatus[] = ['playing', 'paused', 'silent'];

/** True for games still in a session: playing, paused or silent. */
export const isLive = (status: LiveSessionStatus): boolean => LIVE_STATUS_ORDER.includes(status);

/** Live games with the longest time on air first within each status; ended games with the newest last chunk first. */
export const orderLiveSessions = (
  games: LiveTimelineGame[],
): { live: LiveTimelineGame[]; ended: LiveTimelineGame[] } => {
  const live = games
    .filter((game) => isLive(game.status))
    .sort(
      (a, b) =>
        LIVE_STATUS_ORDER.indexOf(a.status) - LIVE_STATUS_ORDER.indexOf(b.status) || a.playedAt - b.playedAt,
    );
  const ended = games
    .filter((game) => !isLive(game.status))
    .sort((a, b) => b.lastChunkAt - a.lastChunkAt);
  return { live, ended };
};

/** A duration as "<1m", "Nm" or "Hh MMm", minutes floored. */
export const minutesText = (ms: number): string => {
  const totalMinutes = Math.floor(ms / MS_PER_MINUTE);
  if (totalMinutes < 1) return '<1m';
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = String(totalMinutes % 60).padStart(2, '0');
  return `${hours}h ${minutes}m`;
};

/** The status column: "playing", "paused" with its duration, "silent" with time since the last chunk, or the ended status word. */
export const statusText = (game: LiveTimelineGame, now: number): string => {
  switch (game.status) {
    case 'playing': return 'playing';
    case 'paused':
      if (game.pausedSince === null) throw new Error(`paused game ${game.gameId} has no pausedSince`);
      return `paused ${minutesText(now - game.pausedSince)}`;
    case 'silent': return `silent ${minutesText(now - game.lastChunkAt)}`;
    case 'finished':
    case 'quit':
    case 'abandoned':
      return game.status;
  }
};

/** The "for" column: time on air for live games, time since the last chunk for ended games. */
export const forText = (game: LiveTimelineGame, now: number): string =>
  isLive(game.status)
    ? minutesText(now - game.playedAt)
    : `${minutesText(now - game.lastChunkAt)} ago`;

/** Roster heading with the count of games playing or paused. */
export const liveHeadingText = (games: LiveTimelineGame[]): string => {
  const onAir = games.filter((game) => game.status === 'playing' || game.status === 'paused').length;
  return `Live sessions · ${onAir} on air`;
};
