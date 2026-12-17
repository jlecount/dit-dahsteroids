// Client for /admin. Owns fetching the stats and maintenance state and rendering them into admin.html.
// Chart SVG comes from charts.ts with its text escaped; all other text is set with textContent.
import { barsSvg, dayTicks, dayTotals, niceAxisMax, stackedBarsSvg, zeroFilledBuckets } from './charts';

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
const maintenanceTile = requiredElement<HTMLElement>('maintenance-tile');
const maintenanceState = requiredElement<HTMLElement>('maintenance-state');
const maintenanceSince = requiredElement<HTMLElement>('maintenance-since');
const putUpButton = requiredElement<HTMLButtonElement>('put-up');
const dismissButton = requiredElement<HTMLButtonElement>('dismiss');
const sentryLink = requiredElement<HTMLAnchorElement>('sentry-link');

function setStatus(message: string): void {
  statusLine.textContent = message;
}

function textElement(tag: string, className: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–';
}

/** "YYYY-MM-DD HH:MM UTC" for an epoch-millisecond time. */
function utcMinute(time: number): string {
  return `${new Date(time).toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

/** One row per entry: name, a bar proportional to the largest count in the list, the count, and its share of the total. */
function meterRows(list: HTMLElement, entries: [string, number][]): void {
  if (entries.length === 0) {
    list.replaceChildren(textElement('li', 'meters-empty', 'NO DATA'));
    return;
  }
  const largest = Math.max(...entries.map(([, count]) => count));
  const total = sum(entries.map(([, count]) => count));
  list.replaceChildren(
    ...entries.map(([name, count]) => {
      const item = document.createElement('li');
      const share = percent(count, total);
      item.title = `${name}: ${count} (${share})`;
      const track = document.createElement('span');
      track.className = 'meter-track';
      const fill = document.createElement('span');
      fill.className = 'meter-fill';
      fill.style.width = largest > 0 ? `${(count / largest) * 100}%` : '0';
      track.append(fill);
      item.append(
        textElement('span', 'meter-label', name),
        track,
        textElement('strong', 'meter-count', String(count)),
        textElement('span', 'meter-share', share),
      );
      return item;
    }),
  );
}

function renderMaintenance(maintenance: AdminStatsResponse['maintenance']): void {
  maintenanceState.textContent = maintenance.up ? 'on' : 'off';
  maintenanceTile.dataset.maintenance = maintenance.up ? 'on' : 'off';
  maintenanceSince.textContent = maintenance.up && maintenance.since !== null
    ? `since ${utcMinute(maintenance.since)}`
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
  const text = days.length === 0 ? '' : `${days[0]} → ${days[days.length - 1]} UTC`;
  requiredElement<HTMLSpanElement>('games-range').textContent = text;
  requiredElement<HTMLSpanElement>('ips-range').textContent = text;
}

/**
 * Fills a .plot container with a title, y-axis labels for 0, half and the top of the axis, the chart SVG,
 * and day ticks under it. `largest` is the largest value the SVG scales to; the axis top is niceAxisMax of it.
 */
function renderDayPlot(container: HTMLElement, title: string, swatch: string, svg: string, largest: number, days: string[]): void {
  const axisMax = niceAxisMax(largest);

  const heading = document.createElement('div');
  heading.className = 'plot-title';
  const swatchMark = document.createElement('span');
  swatchMark.className = 'swatch';
  swatchMark.style.setProperty('--swatch', swatch);
  heading.append(swatchMark, document.createTextNode(title));

  const yAxis = document.createElement('div');
  yAxis.className = 'plot-y';
  yAxis.setAttribute('aria-hidden', 'true');
  const yLabels: [number, string][] = [[100, '0']];
  if (axisMax > 0) yLabels.push([0, String(axisMax)]);
  if (axisMax > 0 && axisMax % 2 === 0) yLabels.push([50, String(axisMax / 2)]);
  yAxis.append(...yLabels.map(([top, text]) => {
    const label = document.createElement('span');
    label.style.top = `${top}%`;
    label.textContent = text;
    return label;
  }));

  const area = document.createElement('div');
  area.className = 'plot-area';
  area.innerHTML = svg;
  if (axisMax === 0) area.append(textElement('div', 'plot-empty', 'NO DATA'));

  const xAxis = document.createElement('div');
  xAxis.className = 'plot-x';
  xAxis.setAttribute('aria-hidden', 'true');
  xAxis.append(...dayTicks(days).map((tick) => {
    const label = document.createElement('span');
    label.style.left = `${((tick.index + 0.5) / days.length) * 100}%`;
    label.textContent = tick.label;
    return label;
  }));

  const grid = document.createElement('div');
  grid.className = 'plot-grid';
  grid.append(yAxis, area, xAxis);
  container.replaceChildren(heading, grid);
}

/** "10–35 WPM, 5 per row" for the buckets shown, or '' when there are none. */
function wpmRangeText(buckets: { from: number }[], bucketWidth: number): string {
  if (buckets.length === 0) return '';
  const lowest = buckets[0].from;
  const highest = buckets[buckets.length - 1].from + bucketWidth;
  return `${lowest}–${highest} WPM, ${bucketWidth} per row`;
}

function renderCharts(stats: AdminStats): void {
  const { days, gamesPerDay, uniqueIpsPerDay } = stats;
  renderDayRange(days);
  renderDayPlot(
    requiredElement('games-started-chart'), 'Started', 'var(--started)',
    barsSvg(days, gamesPerDay.started, 'started', 'Games started per day'),
    Math.max(0, ...gamesPerDay.started), days,
  );
  const outcomes = [
    { label: 'finished', values: gamesPerDay.finished, colorVar: 'finished' },
    { label: 'quit', values: gamesPerDay.quit, colorVar: 'quit' },
    { label: 'abandoned', values: gamesPerDay.abandoned, colorVar: 'abandoned' },
  ];
  renderDayPlot(
    requiredElement('games-outcome-chart'), 'Finished · quit · abandoned', 'var(--finished)',
    stackedBarsSvg(days, outcomes, 'Games finished, quit and abandoned per day'),
    Math.max(0, ...dayTotals(days, outcomes)), days,
  );
  renderDayPlot(
    requiredElement('ips-chart'), 'Unique IPs', 'var(--ips)',
    barsSvg(days, uniqueIpsPerDay, 'ips', 'Unique IPs per day'),
    Math.max(0, ...uniqueIpsPerDay), days,
  );
  renderOutcomeLegend();
}

function renderKpis(stats: AdminStats): void {
  const { gamesPerDay, uniqueIpsPerDay } = stats;
  const started = sum(gamesPerDay.started);
  const finished = sum(gamesPerDay.finished);
  requiredElement('kpi-started').textContent = String(started);
  requiredElement('kpi-started-today').textContent = `${gamesPerDay.started.at(-1) ?? 0} today`;
  requiredElement('kpi-finished').textContent = String(finished);
  requiredElement('kpi-finished-share').textContent = `${percent(finished, started)} of started`;
  requiredElement('kpi-ips-today').textContent = String(uniqueIpsPerDay.at(-1) ?? 0);
  requiredElement('kpi-ips-peak').textContent = `peak ${Math.max(0, ...uniqueIpsPerDay)} / day`;
}

function renderCountries(countries: AdminStats['countries']): void {
  const list = requiredElement<HTMLUListElement>('countries');
  meterRows(list, countries.map((entry): [string, number] => [entry.country, entry.uniqueIps]));
}

function renderSettings(settings: AdminStats['settings']): void {
  meterRows(requiredElement('settings-mode'), Object.entries(settings.mode));
  meterRows(requiredElement('settings-difficulty'), Object.entries(settings.difficulty));
  meterRows(requiredElement('settings-progressive'), [
    ['on', settings.progressive.on],
    ['off', settings.progressive.off],
    ['unknown', settings.progressive.unknown],
  ]);
  meterRows(requiredElement('settings-hints'), [
    ['used', settings.hints.used],
    ['none', settings.hints.none],
  ]);
  const wpmBucketWidth = settings.wpmBucketWidth;
  if (!Number.isInteger(wpmBucketWidth) || wpmBucketWidth < 1) throw new Error('stats response has no wpmBucketWidth');
  const wpmBuckets = zeroFilledBuckets(settings.wpm, wpmBucketWidth);
  meterRows(
    requiredElement('settings-wpm'),
    wpmBuckets.map((bucket): [string, number] => [`${bucket.from}–${bucket.from + wpmBucketWidth}`, bucket.count]),
  );
  requiredElement<HTMLParagraphElement>('settings-wpm-range').textContent = wpmRangeText(wpmBuckets, wpmBucketWidth);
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
  renderKpis(stats);
  renderCharts(stats);
  renderCountries(stats.countries);
  renderSettings(stats.settings);
  requiredElement('loaded-at').textContent = `loaded ${utcMinute(Date.now())}`;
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
