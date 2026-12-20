// Vite plugin that fails the build when PLAYER_NEWS.md is malformed or links to a missing
// How to Play section. Owns build-time validation only; the rules come from playerNewsParser.ts.

import type { Plugin } from 'vite';
import { HOW_TO_PLAY_SECTIONS } from '../ui/howToPlayContent';
import { checkPlayerNewsLog } from './playerNewsParser';

export function playerNewsBuildCheck(): Plugin {
  let logPath = '';
  return {
    name: 'player-news-build-check',
    configResolved(config) {
      logPath = `${config.root}/PLAYER_NEWS.md`;
    },
    async buildStart() {
      const markdown = await this.fs.readFile(logPath, { encoding: 'utf8' });
      checkPlayerNewsLog(markdown, HOW_TO_PLAY_SECTIONS.map((section) => section.id));
    },
  };
}
