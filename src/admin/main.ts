// Client for /admin. Owns fetching the stats and maintenance state and rendering them into admin.html.
// Charts come from charts.ts as escaped SVG; all other text is set with textContent.
import { barsSvg, stackedBarsSvg, zeroFilledBuckets } from './charts';

interface AdminStats {
  days: string[];
  playingNow: number;
  gamesPerDay: { started: number[]; finished: number[]; quit: number[]; abandoned: number[] };
  uniqueIpsPerDay: number[];
  countries: { country: string; uniqueIps: number }[];
  settings: {
    mode: Record<string, number>;
    difficulty: Record<string, number>;
    progressive: { on: number; off: number; unknown: number };
    hints: { used: number; none: number };
    wpm: { from: number; count: number }[];
    wpmBucketWidth: number;
  };
}

interface AdminStatsResponse extends AdminStats {
  maintenance: { up: boolean; since: number | null };
  sentryIssuesUrl: string | null;
}

const ADMIN_HEADERS = { 'X-Admin-Request': '1' };

function requiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`admin.html is missing #${id}`);
  return element as T;
}

const statusLine = requiredElement<HTMLDivElement>('status');
const playingNow = requiredElement<HTMLElement>('playing-now');
const maintenanceState = requiredElement<HTMLElement>('maintenance-state');
const maintenanceSince = requiredElement<HTMLElement>('maintenance-since');
const putUpButton = requiredElement<HTMLButtonElement>('put-up');
const dismissButton = requiredElement<HTMLButtonElement>('dismiss');
const sentryLink = requiredElement<HTMLAnchorElement>('sentry-link');

function setStatus(message: string): void {
  statusLine.textContent = message;
}

function listItems(list: HTMLElement, entries: [string, number][]): void {
  list.replaceChildren(
    ...entries.map(([name, count]) => {
      const item = document.createElement('li');
      const nameCell = document.createElement('span');
      nameCell.textContent = name;
      const countCell = document.createElement('strong');
      countCell.textContent = String(count);
      item.append(nameCell, countCell);
      return item;
    }),
  );
}

function renderMaintenance(maintenance: AdminStatsResponse['maintenance']): void {
  maintenanceState.textContent = maintenance.up ? 'on' : 'off';
  maintenanceSince.textContent = maintenance.up && maintenance.since !== null
    ? `since ${new Date(maintenance.since).toISOString().replace('T', ' ').slice(0, 16)} UTC`
    : '';
}

function renderOutcomeLegend(): void {
  const legend = requiredElement<HTMLDivElement>('games-legend');
  const entries: [string, string][] = [
    ['started', 'var(--started)'],
    ['finished', 'var(--finished)'],
    ['quit', 'var(--quit)'],
    ['abandoned', 'var(--abandoned)'],
  ];
  legend.replaceChildren(
    ...entries.map(([label, swatch]) => {
      const item = document.createElement('span');
      item.textContent = label;
      item.style.setProperty('--swatch', swatch);
      return item;
    }),
  );
}

function renderDayRange(days: string[]): void {
  const text = days.length === 0 ? '' : `${days[0]} to ${days[days.length - 1]} (UTC)`;
  requiredElement<HTMLParagraphElement>('games-range').textContent = text;
  requiredElement<HTMLParagraphElement>('ips-range').textContent = text;
}

/** "10–35 WPM, 5 per bar" for the buckets shown, or '' when there are none. */
function wpmRangeText(buckets: { from: number }[], bucketWidth: number): string {
  if (buckets.length === 0) return '';
  const lowest = buckets[0].from;
  const highest = buckets[buckets.length - 1].from + bucketWidth;
  return `${lowest}–${highest} WPM, ${bucketWidth} per bar`;
}

function renderCharts(stats: AdminStats): void {
  const { days, gamesPerDay, uniqueIpsPerDay, settings } = stats;
  renderDayRange(days);
  requiredElement<HTMLDivElement>('games-started-chart').innerHTML = barsSvg(
    days, gamesPerDay.started, 'started', 'Games started per day',
  );
  requiredElement<HTMLDivElement>('games-outcome-chart').innerHTML = stackedBarsSvg(days, [
    { label: 'finished', values: gamesPerDay.finished, colorVar: 'finished' },
    { label: 'quit', values: gamesPerDay.quit, colorVar: 'quit' },
    { label: 'abandoned', values: gamesPerDay.abandoned, colorVar: 'abandoned' },
  ], 'Games finished, quit and abandoned per day');
  requiredElement<HTMLDivElement>('ips-chart').innerHTML = barsSvg(
    days, uniqueIpsPerDay, 'ips', 'Unique IPs per day',
  );
  const wpmBucketWidth = settings.wpmBucketWidth;
  if (!Number.isInteger(wpmBucketWidth) || wpmBucketWidth < 1) throw new Error('stats response has no wpmBucketWidth');
  const wpmBuckets = zeroFilledBuckets(settings.wpm, wpmBucketWidth);
  requiredElement<HTMLDivElement>('settings-wpm-chart').innerHTML = barsSvg(
    wpmBuckets.map((bucket) => `${bucket.from}–${bucket.from + wpmBucketWidth} WPM`),
    wpmBuckets.map((bucket) => bucket.count),
    'wpm',
    'Finished and quit games by CW speed',
  );
  requiredElement<HTMLParagraphElement>('settings-wpm-range').textContent = wpmRangeText(wpmBuckets, wpmBucketWidth);
  renderOutcomeLegend();
}

function renderCountries(countries: AdminStats['countries']): void {
  const list = requiredElement<HTMLUListElement>('countries');
  listItems(list, countries.map((entry): [string, number] => [entry.country, entry.uniqueIps]));
}

function renderSettings(settings: AdminStats['settings']): void {
  listItems(requiredElement('settings-mode'), Object.entries(settings.mode));
  listItems(requiredElement('settings-difficulty'), Object.entries(settings.difficulty));
  listItems(requiredElement('settings-progressive'), [
    ['on', settings.progressive.on],
    ['off', settings.progressive.off],
    ['unknown', settings.progressive.unknown],
  ]);
  listItems(requiredElement('settings-hints'), [
    ['used', settings.hints.used],
    ['none', settings.hints.none],
  ]);
}

/** The Sentry issues URL when it is a parseable https URL, otherwise null. */
function sentryHref(url: string | null): string | null {
  if (url === null) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return parsed.protocol === 'https:' ? parsed.href : null;
}

function renderSentryLink(url: string | null): void {
  const href = sentryHref(url);
  sentryLink.hidden = href === null;
  sentryLink.href = href ?? '#';
}

function render(stats: AdminStatsResponse): void {
  playingNow.textContent = String(stats.playingNow);
  renderMaintenance(stats.maintenance);
  renderSentryLink(stats.sentryIssuesUrl);
  renderCharts(stats);
  renderCountries(stats.countries);
  renderSettings(stats.settings);
}

async function loadStats(): Promise<void> {
  const response = await fetch('/admin/api/stats', { cache: 'no-store' });
  if (!response.ok) {
    setStatus(`Could not load stats: HTTP ${response.status}`);
    return;
  }
  render((await response.json()) as AdminStatsResponse);
}

async function postMaintenance(url: string): Promise<void> {
  setPending(true);
  try {
    const response = await fetch(url, { method: 'POST', headers: ADMIN_HEADERS });
    if (!response.ok) {
      setStatus(`Maintenance request failed: HTTP ${response.status}`);
      return;
    }
    setStatus('');
    await loadStats();
  } catch (error: unknown) {
    setStatus(`Request failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    setPending(false);
  }
}

function setPending(pending: boolean): void {
  putUpButton.disabled = pending;
  dismissButton.disabled = pending;
}

putUpButton.addEventListener('click', () => void postMaintenance('/admin/maintenance_page'));
dismissButton.addEventListener('click', () => void postMaintenance('/admin/maintenance_page?dismiss=true'));

loadStats().catch((error: unknown) => {
  setStatus(`Could not load stats: ${error instanceof Error ? error.message : String(error)}`);
});
