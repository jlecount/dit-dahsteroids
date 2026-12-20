// Decides which player news entries are unseen and which version to store once they are seen.
// Owns the seen-version rules, including the baseline for players onboarded before news shipped.
// Does not own storage (src/ui/storage.ts) or rendering.

import { compareVersions, isVersion, type PlayerNewsEntry } from './playerNewsLog';

/** Players onboarded before the news feature shipped are treated as having seen this version. */
export const ONBOARDED_BEFORE_NEWS_VERSION = '1.3.0';

/**
 * Number of entries newer than the player's seen version.
 * stored: the raw stored value, or null. A value that is not a version is treated as null.
 * With no usable stored value, onboarded players count entries newer than ONBOARDED_BEFORE_NEWS_VERSION,
 * and players who have not finished setup count none.
 */
export function unseenNewsCount(entries: readonly PlayerNewsEntry[], stored: string | null, onboarded: boolean): number {
  const seenVersion = stored !== null && isVersion(stored) ? stored : null;
  if (seenVersion === null && !onboarded) return 0;
  const baseline = seenVersion ?? ONBOARDED_BEFORE_NEWS_VERSION;
  return entries.filter((entry) => compareVersions(entry.version, baseline) > 0).length;
}

/**
 * Which What's New item the title screen shows.
 * new-features: entries are unseen. first-visit: the visitor has not finished setup and has never opened What's New.
 * none: neither; the title screen lists a plain link.
 */
export type TitleNewsPrompt = 'new-features' | 'first-visit' | 'none';

export function titleNewsPrompt(entries: readonly PlayerNewsEntry[], stored: string | null, onboarded: boolean): TitleNewsPrompt {
  if (unseenNewsCount(entries, stored, onboarded) > 0) return 'new-features';
  const neverOpened = stored === null || !isVersion(stored);
  return !onboarded && neverOpened ? 'first-visit' : 'none';
}

/** The version to store once the player has seen every entry: the newest entry's version. */
export function newestNewsVersion(entries: readonly PlayerNewsEntry[]): string {
  const newest = entries[entries.length - 1];
  if (!newest) throw new Error('newestNewsVersion: the player news list is empty');
  return newest.version;
}
