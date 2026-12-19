// Client for /admin. Owns fetching the stats and maintenance state and rendering them into admin.html.
// Chart SVG comes from charts.ts with its text escaped; all other text is set with textContent.
import {
  barsSvg, bucketTicks, bucketTitleText, bucketTotals, niceAxisMax, stackedBarsSvg, sessionBarSvg, timelineGameName,
  zeroFilledBuckets,
} from './charts';
import { forText, isLive, liveHeadingText, orderLiveSessions, statusText } from './liveSessions';
import { requiredElement, textElement, tickLabelElement } from './dom';
import { BROWSER_TIME_ZONE, dateTimeText } from './localTime';
import { renderPlayers } from './playersPanel';
import { bucketUnitText, rangeFromSearch, rangeWindowText } from './range';
import type { AdminStatsResponse, LiveSessionStatus, LiveTimeline, LiveTimelineGame, StatsBucket, StatsRange } from './statsTypes';

const ADMIN_HEADERS = { 'X-Admin-Request': '1' };

const statusLine = requiredElement<HTMLDivElement>('status');
const playingNow = requiredElement<HTMLElement>('playing-now');
const pausedNow = requiredElement<HTMLElement>('paused-now');
const maintenanceTile = requiredElement<HTMLElement>('maintenance-tile');
const maintenanceState = requiredElement<HTMLElement>('maintenance-state');
const maintenanceSince = requiredElement<HTMLElement>('maintenance-since');
const putUpButton = requiredElement<HTMLButtonElement>('put-up');
const dismissButton = requiredElement<HTMLButtonElement>('dismiss');
const sentryLink = requiredElement<HTMLAnchorElement>('sentry-link');
const rangeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.range-picker button'));

/** The range key the page shows, as typed by the URL or the picker. The server validates it and answers 400 when unknown. */
let currentRange: string = rangeFromSearch(location.search);
let latestStatsRequest = 0;

function setStatus(message: string): void {
  statusLine.textContent = message;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–';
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
    ? `since ${dateTimeText(maintenance.since, BROWSER_TIME_ZONE)}`
    : '';
}

function renderOutcomeLegend(): void {
  const legend = requiredElement<HTMLDivElement>('games-legend');
  const entries: [string, string][] = [
    ['started', 'var(--started)'],
    ['finished', 'var(--finished)'],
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

/**
 * Fills a .plot container with a title, y-axis labels for 0, half and the top of the axis, the chart SVG,
 * and bucket ticks under it. `largest` is the largest value the SVG scales to; the axis top is niceAxisMax of it.
 */
function renderBucketPlot(
  container: HTMLElement,
  title: string,
  swatch: string,
  svg: string,
  largest: number,
  range: StatsRange,
  buckets: StatsBucket[],
): void {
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
  xAxis.append(...bucketTicks(range, buckets, BROWSER_TIME_ZONE).map((tick) => tickLabelElement(tick, buckets.length)));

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

function renderCharts(stats: AdminStatsResponse): void {
  const { range, bucket, buckets, gamesPerBucket, uniqueIpsPerBucket } = stats;
  const unit = bucketUnitText(bucket);
  const labels = buckets.map((entry) => bucketTitleText(range, entry.start, BROWSER_TIME_ZONE));
  const windowText = rangeWindowText(range, buckets, Date.now(), BROWSER_TIME_ZONE);

  requiredElement('games-heading').textContent = `Games / ${unit}`;
  requiredElement('ips-heading').textContent = `Unique IPs / ${unit}`;
  requiredElement('games-range').textContent = windowText;
  requiredElement('ips-range').textContent = windowText;

  renderBucketPlot(
    requiredElement('games-started-chart'), 'Started', 'var(--started)',
    barsSvg(labels, gamesPerBucket.started, 'started', `Games started per ${unit}`),
    Math.max(0, ...gamesPerBucket.started), range, buckets,
  );
  const outcomes = [
    { label: 'finished', values: gamesPerBucket.finished, colorVar: 'finished' },
    { label: 'abandoned', values: gamesPerBucket.abandoned, colorVar: 'abandoned' },
  ];
  renderBucketPlot(
    requiredElement('games-outcome-chart'), 'Finished · abandoned', 'var(--finished)',
    stackedBarsSvg(labels, outcomes, `Games finished and abandoned per ${unit}`),
    Math.max(0, ...bucketTotals(labels.length, outcomes)), range, buckets,
  );
  renderBucketPlot(
    requiredElement('ips-chart'), 'Unique IPs', 'var(--ips)',
    barsSvg(labels, uniqueIpsPerBucket, 'ips', `Unique IPs per ${unit}`),
    Math.max(0, ...uniqueIpsPerBucket), range, buckets,
  );
  renderOutcomeLegend();
}

function renderKpis(stats: AdminStatsResponse): void {
  const { range, bucket, gamesPerBucket, uniqueIpsPerBucket, today, players } = stats;
  const started = sum(gamesPerBucket.started);
  const finished = sum(gamesPerBucket.finished);
  requiredElement('kpi-started-label').textContent = `Started · ${range}`;
  requiredElement('kpi-started').textContent = String(started);
  requiredElement('kpi-started-today').textContent = `${today.started} today`;
  requiredElement('kpi-finished-label').textContent = `Finished · ${range}`;
  requiredElement('kpi-finished').textContent = String(finished);
  requiredElement('kpi-finished-share').textContent = `${percent(finished, started)} of started`;
  requiredElement('kpi-ips-today').textContent = String(today.uniqueIps);
  requiredElement('kpi-ips-peak').textContent = `peak ${Math.max(0, ...uniqueIpsPerBucket)} / ${bucketUnitText(bucket)}`;
  requiredElement('kpi-players-label').textContent = `Players · ${range}`;
  requiredElement('kpi-players').textContent = String(players.length);
  requiredElement('kpi-players-new').textContent = `${players.filter((player) => player.isNew).length} new`;
  requiredElement('kpi-registered').textContent = String(stats.registeredCount);
  requiredElement('kpi-registered-sub').textContent = `of ${stats.callsignCount} callsigns · all time`;
}

function renderCountries(countries: AdminStatsResponse['countries']): void {
  const list = requiredElement<HTMLUListElement>('countries');
  meterRows(list, countries.map((entry): [string, number] => [entry.country, entry.uniqueIps]));
}

function renderSettings(settings: AdminStatsResponse['settings']): void {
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

/** Dot modifier class and CSS colour variable name for each roster status. */
const LIVE_DOT_STYLE: Record<LiveSessionStatus, { className: string; color: string }> = {
  playing: { className: '', color: 'running' },
  paused: { className: '', color: 'paused' },
  silent: { className: 'silent', color: 'running' },
  finished: { className: 'ended', color: 'finished' },
  abandoned: { className: 'ended', color: 'abandoned' },
};

/** The live sessions roster: live games, then a separator and the games that ended in the hour; an empty-state line when there are none. */
function renderLiveSessions(timeline: LiveTimeline): void {
  requiredElement<HTMLElement>('live-sessions-heading').textContent = liveHeadingText(timeline.games);
  const table = requiredElement<HTMLTableElement>('live-sessions-table');
  const body = requiredElement<HTMLTableSectionElement>('live-sessions-rows');
  const emptyNote = requiredElement<HTMLElement>('live-sessions-empty');
  table.hidden = timeline.games.length === 0;
  emptyNote.hidden = timeline.games.length > 0;
  const { live, ended } = orderLiveSessions(timeline.games);
  const rows = live.map((game) => liveSessionRow(game, timeline));
  if (ended.length > 0) {
    const separator = document.createElement('tr');
    separator.className = 'ended-heading';
    const cell = textElement('td', '', `Ended · ${ended.length}`);
    cell.setAttribute('colspan', '5');
    separator.append(cell);
    rows.push(separator, ...ended.map((game) => liveSessionRow(game, timeline)));
  }
  body.replaceChildren(...rows);
}

function liveSessionRow(game: LiveTimelineGame, timeline: LiveTimeline): HTMLTableRowElement {
  const row = document.createElement('tr');
  if (!isLive(game.status)) row.className = 'ended';
  const dot = document.createElement('i');
  const { className, color } = LIVE_DOT_STYLE[game.status];
  dot.className = `dot ${className}`.trim();
  dot.style.setProperty('--dot-color', `var(--${color})`);
  const dotCell = document.createElement('td');
  dotCell.append(dot);
  const barCell = document.createElement('td');
  barCell.className = 'bar-cell';
  barCell.innerHTML = sessionBarSvg(game, timeline.start, timeline.end, BROWSER_TIME_ZONE);
  row.append(
    dotCell,
    textElement('td', 'callsign', timelineGameName(game.name)),
    textElement('td', `status-${game.status}`, statusText(game, timeline.end)),
    textElement('td', 'num', forText(game, timeline.end)),
    barCell,
  );
  return row;
}

function render(stats: AdminStatsResponse): void {
  playingNow.textContent = String(stats.playingNow);
  pausedNow.textContent = String(stats.pausedNow);
  renderLiveSessions(stats.liveTimeline);
  renderMaintenance(stats.maintenance);
  renderSentryLink(stats.sentryIssuesUrl);
  renderKpis(stats);
  renderCharts(stats);
  requiredElement('countries-note').textContent = `unique IPs, ${stats.range}`;
  renderCountries(stats.countries);
  renderPlayers(stats, Date.now());
  requiredElement('settings-note').textContent = `finished games, ${stats.range}`;
  renderSettings(stats.settings);
  requiredElement('loaded-at').textContent = `loaded ${dateTimeText(Date.now(), BROWSER_TIME_ZONE)}`;
}

/** Loads and renders the stats for `currentRange`. A request superseded by a newer one renders and reports nothing. */
async function loadStats(): Promise<void> {
  const request = ++latestStatsRequest;
  try {
    const query = `range=${encodeURIComponent(currentRange)}&tz=${encodeURIComponent(BROWSER_TIME_ZONE)}`;
    const response = await fetch(`/admin/api/stats?${query}`, { cache: 'no-store' });
    if (request !== latestStatsRequest) return;
    if (!response.ok) {
      setStatus(`Could not load stats: HTTP ${response.status}`);
      return;
    }
    const stats = (await response.json()) as AdminStatsResponse;
    if (request !== latestStatsRequest) return;
    setStatus('');
    render(stats);
  } catch (error: unknown) {
    if (request !== latestStatsRequest) return;
    throw error;
  }
}

function reportStatsFailure(error: unknown): void {
  setStatus(`Could not load stats: ${error instanceof Error ? error.message : String(error)}`);
}

function rangeOfButton(button: HTMLButtonElement): string {
  const range = button.dataset.range;
  if (range === undefined) throw new Error('range picker button is missing data-range');
  return range;
}

function markPressedRangeButton(): void {
  for (const button of rangeButtons) {
    button.setAttribute('aria-pressed', String(rangeOfButton(button) === currentRange));
  }
}

function selectRange(range: string): void {
  currentRange = range;
  history.replaceState(null, '', '?range=' + currentRange);
  markPressedRangeButton();
  loadStats().catch(reportStatsFailure);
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

for (const button of rangeButtons) {
  button.addEventListener('click', () => selectRange(rangeOfButton(button)));
}
putUpButton.addEventListener('click', () => void postMaintenance('/admin/maintenance_page'));
dismissButton.addEventListener('click', () => void postMaintenance('/admin/maintenance_page?dismiss=true'));

markPressedRangeButton();
loadStats().catch(reportStatsFailure);
