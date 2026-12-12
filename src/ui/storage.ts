import type { Config } from '../config';
import { parseConfig, serializeConfig } from '../config';

const CONFIG_KEY = 'dit-dahsteroids.config.v1';
const THEME_KEY = 'dit-dahsteroids.theme.v1';

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

export const loadConfig = (): Config => safe(() => parseConfig(localStorage.getItem(CONFIG_KEY)), parseConfig(null));
export const saveConfig = (c: Config): void => safe(() => localStorage.setItem(CONFIG_KEY, serializeConfig(c)), undefined);
export const loadThemeId = (): string | null => safe(() => localStorage.getItem(THEME_KEY), null);
export const saveThemeId = (id: string): void => safe(() => localStorage.setItem(THEME_KEY, id), undefined);
