// Formats HUD values as text. No DOM access: main.ts writes the returned strings into the HUD elements.

import type { Config } from '../config';
import { isKochPool } from '../training/koch';

/** Accuracy as a whole percent, or an em dash before the first answer. */
export function formatAccuracy(accuracy: number | null): string {
  if (accuracy === null) return '—';
  return `${Math.round(accuracy * 100)}%`;
}

/** Score multiplier with one decimal place, e.g. ×1.0 or ×3.3. */
export function formatMultiplier(mult: number): string {
  return `×${mult.toFixed(1)}`;
}

/** Koch course with its current characters, or CUSTOM when the pool is not a Koch course. */
export function courseLabel(c: Pick<Config, 'pool' | 'kochLength'>): string {
  if (!isKochPool(c.pool, c.kochLength)) return 'CUSTOM';
  return `KOCH · ${c.pool.join(' ')}`;
}
