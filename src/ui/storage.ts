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

const NAME_KEY = 'dit-dahsteroids.callsign.v1';
export const loadCallsign = (): string => safe(() => cleanName(localStorage.getItem(NAME_KEY) ?? ''), '');
export const saveCallsign = (n: string): void => safe(() => (n ? localStorage.setItem(NAME_KEY, n) : localStorage.removeItem(NAME_KEY)), undefined);

const SCORES_KEY = 'dit-dahsteroids.highscores.v1';
export const loadHighScores = (): HighScore[] => safe(() => parseHighScores(localStorage.getItem(SCORES_KEY)), []);
export const saveHighScores = (t: HighScore[]): void => safe(() => localStorage.setItem(SCORES_KEY, JSON.stringify(t)), undefined);

const CONFIG_KEY_PRESENT = () => localStorage.getItem(CONFIG_KEY) !== null;
const ONBOARDED_KEY = 'dit-dahsteroids.onboarded.v1';
export const markOnboarded = (): void => safe(() => localStorage.setItem(ONBOARDED_KEY, '1'), undefined);
/** True once the setup intro was finished or skipped, or when any earlier profile data exists. */
export const isOnboarded = (): boolean =>
  safe(() => localStorage.getItem(ONBOARDED_KEY) !== null || CONFIG_KEY_PRESENT() || localStorage.getItem(NAME_KEY) !== null || localStorage.getItem(SCORES_KEY) !== null, true);
