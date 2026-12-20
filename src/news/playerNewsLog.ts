// Loads the player news log (PLAYER_NEWS.md) that feeds the What's New screen.
// Owns bundling the file and exposing the parsed entries. Format rules live in playerNewsParser.ts.

import rawPlayerNews from '../../PLAYER_NEWS.md?raw';
import { parsePlayerNews, type PlayerNewsEntry } from './playerNewsParser';

export { compareVersions, isVersion, parsePlayerNews, type PlayerNewsEntry } from './playerNewsParser';

export const PLAYER_NEWS: readonly PlayerNewsEntry[] = parsePlayerNews(rawPlayerNews);
