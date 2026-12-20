// Parses and validates the text of the player news log (PLAYER_NEWS.md).
// Owns the entry format, the version ordering rule, and the More-details link check. Does not own
// loading the file, storage, or rendering. Has no ?raw import so the build config can use it too.

export interface PlayerNewsEntry {
  version: string;
  date: string;
  title: string;
  copy: string[];
  detailsSectionId: string | null;
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const ENTRY_HEADING_PATTERN = /^## (\d+\.\d+\.\d+) · (\d{4}-\d{2}-\d{2})$/;
const FEATURE_PATTERN = /^### Feature:\s*(.*)$/;
const DETAILS_PATTERN = /^More details: how-to-play#(\S+)$/;
const DETAILS_PREFIX = 'More details:';
const LOG_HEADING = '# Player news';

export function isVersion(s: string): boolean {
  return VERSION_PATTERN.test(s);
}

export function compareVersions(a: string, b: string): number {
  if (!isVersion(a)) throw new Error(`compareVersions: "${a}" is not a version`);
  if (!isVersion(b)) throw new Error(`compareVersions: "${b}" is not a version`);
  const partsA = a.split('.').map(Number);
  const partsB = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (partsA[i] !== partsB[i]) return partsA[i] - partsB[i];
  }
  return 0;
}

function isRealCalendarDate(date: string): boolean {
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

interface Line { number: number; text: string }

function fail(line: Line, expected: string): never {
  throw new Error(`player news line ${line.number}: expected ${expected}, got "${line.text}"`);
}

function parseEntry(heading: Line, lines: Line[], start: number): { entry: PlayerNewsEntry; next: number } {
  const match = ENTRY_HEADING_PATTERN.exec(heading.text);
  if (!match) fail(heading, '"## <x.y.z> · <yyyy-mm-dd>"');
  const [, version, date] = match;
  if (!isRealCalendarDate(date)) fail(heading, 'a real calendar date after "· "');

  let index = start;
  const featureLine = lines[index];
  const feature = featureLine ? FEATURE_PATTERN.exec(featureLine.text) : null;
  if (!featureLine || !feature) {
    throw new Error(`player news line ${featureLine?.number ?? heading.number + 1}: expected "### Feature: <title>" after line ${heading.number}`);
  }
  const title = feature[1].trim();
  if (title === '') fail(featureLine, 'a non-empty title after "### Feature: "');
  index++;

  const copy: string[] = [];
  let detailsSectionId: string | null = null;
  while (index < lines.length && !lines[index].text.startsWith('#')) {
    const line = lines[index];
    if (line.text.startsWith(DETAILS_PREFIX)) {
      const details = DETAILS_PATTERN.exec(line.text);
      if (!details) fail(line, '"More details: how-to-play#<section-id>"');
      detailsSectionId = details[1];
      index++;
      if (index < lines.length && !lines[index].text.startsWith('#')) {
        fail(lines[index], 'the next entry heading after "More details" (no lines may follow it)');
      }
      break;
    }
    copy.push(line.text);
    index++;
  }
  if (copy.length === 0) throw new Error(`player news line ${heading.number}: entry "${version}" has no copy lines`);

  return { entry: { version, date, title, copy, detailsSectionId }, next: index };
}

export function parsePlayerNews(markdown: string): PlayerNewsEntry[] {
  const lines: Line[] = markdown
    .split('\n')
    .map((text, i) => ({ number: i + 1, text: text.trimEnd() }))
    .filter((line) => line.text !== '');

  if (lines.length === 0 || lines[0].text !== LOG_HEADING) {
    throw new Error(`player news line 1: expected "${LOG_HEADING}"`);
  }

  const entries: PlayerNewsEntry[] = [];
  let index = 1;
  while (index < lines.length) {
    const heading = lines[index];
    if (!heading.text.startsWith('## ')) fail(heading, '"## <x.y.z> · <yyyy-mm-dd>" entry heading');
    const { entry, next } = parseEntry(heading, lines, index + 1);
    const previous = entries[entries.length - 1];
    if (previous && compareVersions(entry.version, previous.version) < 0) {
      fail(heading, `a version not older than ${previous.version} (entries are oldest first)`);
    }
    entries.push(entry);
    index = next;
  }

  if (entries.length === 0) throw new Error('player news: the log has no entries');
  return entries;
}

/** Throws unless the log parses and every More-details link names an existing How to Play section. */
export function checkPlayerNewsLog(markdown: string, howToPlaySectionIds: readonly string[]): void {
  for (const entry of parsePlayerNews(markdown)) {
    if (entry.detailsSectionId !== null && !howToPlaySectionIds.includes(entry.detailsSectionId)) {
      throw new Error(`player news ${entry.version}: More details links to unknown How to Play section "${entry.detailsSectionId}"`);
    }
  }
}
