import { describe, expect, it } from 'vitest';
import { HOW_TO_PLAY_SECTIONS } from '../src/ui/howToPlayContent';
import { compareVersions, isVersion, parsePlayerNews, PLAYER_NEWS } from '../src/news/playerNewsLog';
import { checkPlayerNewsLog } from '../src/news/playerNewsParser';
import { playerNewsBuildCheck } from '../src/news/playerNewsBuildCheck';
import rawPlayerNews from '../PLAYER_NEWS.md?raw';

const LAUNCH_ENTRY = `# Player news

## 1.7.0 · 2026-12-19
### Feature: Claim your callsign
Registering your callsign makes it yours alone, and it follows you to any computer you play on.
More details: how-to-play#registering-your-callsign
`;

describe('parsePlayerNews', () => {
  it('parses an entry', () => {
    expect(parsePlayerNews(LAUNCH_ENTRY)).toEqual([
      {
        version: '1.7.0',
        date: '2026-12-19',
        title: 'Claim your callsign',
        copy: ['Registering your callsign makes it yours alone, and it follows you to any computer you play on.'],
        detailsSectionId: 'registering-your-callsign',
      },
    ]);
  });

  it('keeps multiple copy lines and allows no details link', () => {
    const markdown = `# Player news

## 1.8.0 · 2026-12-20
### Feature: Two lines
First line of copy.

Second line of copy.
`;
    expect(parsePlayerNews(markdown)).toEqual([
      {
        version: '1.8.0',
        date: '2026-12-20',
        title: 'Two lines',
        copy: ['First line of copy.', 'Second line of copy.'],
        detailsSectionId: null,
      },
    ]);
  });

  it('accepts two entries with the same version', () => {
    const markdown = `# Player news

## 1.8.0 · 2026-12-20
### Feature: First
Copy one.

## 1.8.0 · 2026-12-20
### Feature: Second
Copy two.
`;
    const entries = parsePlayerNews(markdown);
    expect(entries.map((entry) => entry.title)).toEqual(['First', 'Second']);
  });

  it('accepts entries oldest first', () => {
    const markdown = `# Player news

## 1.7.0 · 2026-12-19
### Feature: Older
Copy older.

## 1.8.0 · 2026-12-20
### Feature: Newer
Copy newer.
`;
    expect(parsePlayerNews(markdown).map((entry) => [entry.version, entry.title])).toEqual([
      ['1.7.0', 'Older'],
      ['1.8.0', 'Newer'],
    ]);
  });

  it('refuses malformed entries', () => {
    const entry = (heading: string, feature = '### Feature: Title', copy = 'Copy.', tail = '') =>
      `# Player news\n\n${heading}\n${feature}\n${copy}\n${tail}`;
    const cases: Array<[string, string, string]> = [
      ['missing # Player news heading', `## 1.7.0 · 2026-12-19\n### Feature: Title\nCopy.\n`, 'expected "# Player news"'],
      ['version with two parts', entry('## 1.7 · 2026-12-19'), 'expected "## <x.y.z> · <yyyy-mm-dd>"'],
      ['impossible calendar date', entry('## 1.7.0 · 2026-13-40'), 'a real calendar date'],
      ['heading with no date', entry('## 1.7.0'), 'expected "## <x.y.z> · <yyyy-mm-dd>"'],
      ['heading with no feature line', `# Player news\n\n## 1.7.0 · 2026-12-19\nCopy.\n`, 'expected "### Feature: <title>"'],
      ['feature line with empty title', entry('## 1.7.0 · 2026-12-19', '### Feature:   '), 'a non-empty title'],
      [
        'entry with no copy lines',
        `# Player news\n\n## 1.7.0 · 2026-12-19\n### Feature: Title\nMore details: how-to-play#registering-your-callsign\n`,
        'has no copy lines',
      ],
      ['unknown link kind', entry('## 1.7.0 · 2026-12-19', undefined, undefined, 'More details: settings#x\n'), 'expected "More details: how-to-play#<section-id>"'],
      [
        'line after More details',
        entry('## 1.7.0 · 2026-12-19', undefined, undefined, 'More details: how-to-play#x\nTrailing copy.\n'),
        'no lines may follow it',
      ],
      [
        'later entry older than the one above',
        `# Player news\n\n## 1.8.0 · 2026-12-20\n### Feature: A\nCopy.\n\n## 1.7.0 · 2026-12-19\n### Feature: B\nCopy.\n`,
        'not older than 1.8.0',
      ],
      ['file with no entries', `# Player news\n`, 'has no entries'],
    ];
    for (const [name, markdown, fragment] of cases) {
      expect(() => parsePlayerNews(markdown), name).toThrow(fragment);
    }
  });
});

describe('compareVersions', () => {
  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.7.0', '1.7.0')).toBe(0);
    expect(compareVersions('1.6.0', '1.7.0')).toBeLessThan(0);
  });
});

describe('isVersion', () => {
  it('accepts three numeric parts only', () => {
    expect(isVersion('1.7.0')).toBe(true);
    expect(isVersion('1.7')).toBe(false);
    expect(isVersion('1.7.0-beta')).toBe(false);
  });
});

describe('shipped player news log', () => {
  it('has at least one entry and links only to existing How to Play sections', () => {
    expect(PLAYER_NEWS.length).toBeGreaterThanOrEqual(1);
    const sectionIds = HOW_TO_PLAY_SECTIONS.map((section) => section.id);
    for (const entry of PLAYER_NEWS) {
      if (entry.detailsSectionId !== null) {
        expect(sectionIds).toContain(entry.detailsSectionId);
      }
    }
  });
});

describe('build-time check', () => {
  const sectionIds = ['registering-your-callsign'];

  it('accepts the shipped log', () => {
    expect(() => checkPlayerNewsLog(rawPlayerNews, sectionIds.concat(HOW_TO_PLAY_SECTIONS.map((s) => s.id)))).not.toThrow();
  });

  it('rejects a malformed log', () => {
    expect(() => checkPlayerNewsLog('# Player news\n\n## nope\n', sectionIds)).toThrow(/player news line 3/);
  });

  it('rejects a link to an unknown How to Play section', () => {
    expect(() => checkPlayerNewsLog(LAUNCH_ENTRY.replace('registering-your-callsign', 'missing'), sectionIds)).toThrow(/unknown How to Play section "missing"/);
  });

  it('plugin throws from buildStart on a malformed log and passes a valid one', async () => {
    const plugin = playerNewsBuildCheck();
    (plugin.configResolved as (c: { root: string }) => void)({ root: '/site' });
    const buildStart = plugin.buildStart as (this: unknown) => Promise<void>;
    const contextReading = (text: string) => ({ fs: { readFile: async (path: string) => { expect(path).toBe('/site/PLAYER_NEWS.md'); return text; } } });
    await expect(buildStart.call(contextReading('# Player news\n\n## nope\n'))).rejects.toThrow(/player news line 3/);
    await expect(buildStart.call(contextReading(rawPlayerNews))).resolves.toBeUndefined();
  });
});
