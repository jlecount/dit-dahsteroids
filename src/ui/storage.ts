import type { Config } from '../config';
import { parseConfig, serializeConfig } from '../config';
import { cleanName, parseHighScores, type HighScore } from '../training/highscores';

const CONFIG_KEY = 'dit-dahsteroids.config.v1';
const THEME_KEY = 'dit-dahsteroids.theme.v1';

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

export const loadConfig = (): Config => safe(() => parseConfig(localStorage.getItem(CONFIG_KEY)), parseConfig(null));
export const saveConfig = (c: Config): void => safe(() => localStorage.setItem(CONFIG_KEY, serializeConfig(c)), undefined);
export const loadThemeId = (): string | null => safe(() => localStorage.getItem(THEME_KEY), null);
export const saveThemeId = (id: string): void => safe(() => localStorage.setItem(THEME_KEY, id), undefined);

const ACCOUNT_CALLSIGN_KEY = 'dit-dahsteroids.accountCallsign.v1';
/** The callsign of the last successful sign-in or registration. Kept across sign-out. */
export const loadAccountCallsign = (): string => safe(() => cleanName(localStorage.getItem(ACCOUNT_CALLSIGN_KEY) ?? ''), '');
export const saveAccountCallsign = (name: string): void => safe(() => localStorage.setItem(ACCOUNT_CALLSIGN_KEY, name), undefined);

const NAME_KEY = 'dit-dahsteroids.callsign.v1';
export const loadCallsign = (): string => safe(() => cleanName(localStorage.getItem(NAME_KEY) ?? ''), '');
export const saveCallsign = (n: string): void => safe(() => (n ? localStorage.setItem(NAME_KEY, n) : localStorage.removeItem(NAME_KEY)), undefined);

const SCORES_KEY = 'dit-dahsteroids.highscores.v2';
export const loadHighScores = (): HighScore[] => safe(() => parseHighScores(localStorage.getItem(SCORES_KEY)), []);
export const saveHighScores = (t: HighScore[]): void => safe(() => localStorage.setItem(SCORES_KEY, JSON.stringify(t)), undefined);

const ONBOARDED_KEY = 'dit-dahsteroids.onboarded.v1';
export const markOnboarded = (): void => safe(() => localStorage.setItem(ONBOARDED_KEY, '1'), undefined);

const PLAYER_NEWS_SEEN_KEY = 'dit-dahsteroids.player-news-seen.v1';
/** The version of the newest player news entry seen, as stored. Not validated here; see unseenNewsCount. */
export function loadPlayerNewsSeen(store?: Pick<Storage, 'getItem'>): string | null {
  return safe(() => (store ?? localStorage).getItem(PLAYER_NEWS_SEEN_KEY), null);
}
export function savePlayerNewsSeen(version: string, store?: Pick<Storage, 'setItem'>): void {
  safe(() => (store ?? localStorage).setItem(PLAYER_NEWS_SEEN_KEY, version), undefined);
}

const CONFIRM_TOKEN_KEY = 'dit-dahsteroids.confirm-token.v1';
/**
 * The token of a mailed confirmation link, kept for the life of the tab so a reload reopens the confirm page. The link's
 * address bar parameter is removed on arrival, so without this a reload would lose the token. Session storage, not
 * local storage: the token must not outlive the tab.
 */
export function loadConfirmToken(store?: Pick<Storage, 'getItem'>): string | null {
  const token = safe(() => (store ?? sessionStorage).getItem(CONFIRM_TOKEN_KEY), null);
  return token === '' ? null : token;
}
export function saveConfirmToken(token: string, store?: Pick<Storage, 'setItem'>): void {
  safe(() => (store ?? sessionStorage).setItem(CONFIRM_TOKEN_KEY, token), undefined);
}
export function clearConfirmToken(store?: Pick<Storage, 'removeItem'>): void {
  safe(() => (store ?? sessionStorage).removeItem(CONFIRM_TOKEN_KEY), undefined);
}

// Scores saved before the scoring rework are on a different scale. They are
// removed; a player who had them is recorded as onboarded so the intro does
// not reappear.
const OLD_SCALE_SCORES_KEY = 'dit-dahsteroids.highscores.v1';
type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function retireOldScaleScores(store?: KeyValueStore): void {
  safe(() => {
    const s = store ?? localStorage;
    if (s.getItem(OLD_SCALE_SCORES_KEY) === null) return;
    s.setItem(ONBOARDED_KEY, '1');
    s.removeItem(OLD_SCALE_SCORES_KEY);
  }, undefined);
}
/**
 * True when a callsign is stored and the setup intro was finished or skipped, or earlier profile data exists.
 * Without a callsign the player goes through the intro, whose first page requires one.
 */
export function isOnboarded(store?: Pick<Storage, 'getItem'>): boolean {
  return safe(() => {
    const s = store ?? localStorage;
    if (cleanName(s.getItem(NAME_KEY) ?? '') === '') return false;
    return s.getItem(ONBOARDED_KEY) !== null || s.getItem(CONFIG_KEY) !== null || s.getItem(SCORES_KEY) !== null;
  }, false);
}
