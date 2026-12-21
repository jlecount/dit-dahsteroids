// Renders the Players panel (line chart with hover tooltip, chips, sortable table, footnote) into admin.html.
// Holds the panel's selection and sort state across renders.
import { bucketTicks, bucketTitleText, lineChartAxisMax, lineChartSvg, type ChartSeries } from './charts';
import { requiredElement, textElement, tickLabelElement } from './dom';
import { BROWSER_TIME_ZONE, dateText } from './localTime';
import { activeColumnLabel, bucketUnitText } from './range';
import {
  MAX_SELECTED,
  lastSeenText,
  durationText,
  playerDetailText,
  playersHeadingText,
  qrzUrl,
  reconcileSelection,
  sortPlayers,
  toggleSelection,
  type PlayerSelection,
  type PlayerSortKey,
  type SortDirection,
} from './players';
import type { AdminStats, PlayerStats, StatsBucket, StatsRange } from './statsTypes';

/** Pixel width of the active-buckets bar when it is full. */
const ACTIVE_BAR_MAX_WIDTH = 40;
/** Horizontal gap between the cursor and the tooltip, in pixels. */
const TOOLTIP_OFFSET = 12;
/** Position of the hidden cursor line, outside the plot. */
const HIDDEN_CURSOR_X = -10;

interface PanelColumn {
  key: PlayerSortKey;
  label: string;
  /** Left-aligned text column: callsign and country. */
  textual: boolean;
}

interface DrawnChart {
  series: ChartSeries[];
  range: StatsRange;
  buckets: StatsBucket[];
  width: number;
  cursor: SVGLineElement;
  tip: HTMLDivElement;
}

const plotArea = requiredElement<HTMLDivElement>('players-area');
const yAxis = requiredElement<HTMLDivElement>('players-y');
const xAxis = requiredElement<HTMLDivElement>('players-x');
const chips = requiredElement<HTMLDivElement>('players-chips');
const tableHead = requiredElement<HTMLTableRowElement>('players-head');
const tableRows = requiredElement<HTMLTableSectionElement>('players-rows');
const unnamedNote = requiredElement<HTMLParagraphElement>('players-unnamed');

let renderedStats: { stats: AdminStats; now: number } | null = null;
let selection: PlayerSelection = new Map();
let sortKey: PlayerSortKey = 'activeBuckets';
let sortDirection: SortDirection = 'descending';
let drawnChart: DrawnChart | null = null;

/** The selected players as chart lines, in selection order. */
function selectedSeries(stats: AdminStats): ChartSeries[] {
  const playersByName = new Map(stats.players.map((player) => [player.name, player]));
  return [...selection].map(([name, colorVar]) => {
    const player = playersByName.get(name);
    if (player === undefined) throw new Error(`selected player ${name} is not in the stats`);
    return { label: name, values: player.perBucket, colorVar };
  });
}

function drawChart(stats: AdminStats): void {
  const series = selectedSeries(stats);
  const width = plotArea.clientWidth;
  const height = plotArea.clientHeight;
  plotArea.innerHTML = lineChartSvg(width, height, series, `Games per ${bucketUnitText(stats.bucket)} by player`);
  if (series.length === 0) {
    const emptyMessage = stats.players.length === 0 ? 'NO PLAYERS IN RANGE' : 'SELECT PLAYERS BELOW';
    plotArea.append(textElement('div', 'plot-empty', emptyMessage));
  }

  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  plotArea.append(tip);

  const cursor = plotArea.querySelector<SVGLineElement>('line.cursor');
  if (cursor === null) throw new Error('line chart SVG has no cursor line');
  drawnChart = { series, range: stats.range, buckets: stats.buckets, width, cursor, tip };

  const axisMax = lineChartAxisMax(series);
  const yLabels: [number, string][] = [[100, '0'], [0, String(axisMax)]];
  if (axisMax % 2 === 0) yLabels.push([50, String(axisMax / 2)]);
  yAxis.replaceChildren(...yLabels.map(([top, text]) => {
    const label = textElement('span', '', text);
    label.style.top = `${top}%`;
    return label;
  }));

  xAxis.replaceChildren(
    ...bucketTicks(stats.range, stats.buckets, BROWSER_TIME_ZONE).map((tick) => tickLabelElement(tick, stats.buckets.length)),
  );
}

function moveCursor(cursor: SVGLineElement, x: number): void {
  cursor.setAttribute('x1', String(x));
  cursor.setAttribute('x2', String(x));
}

function hideTooltip(): void {
  if (drawnChart === null) return;
  drawnChart.tip.hidden = true;
  moveCursor(drawnChart.cursor, HIDDEN_CURSOR_X);
}

/** Moves the cursor to the bucket under the pointer and fills the tooltip with each selected player's count there. */
function showTooltipAt(clientX: number): void {
  if (drawnChart === null || drawnChart.series.length === 0) return;
  const { series, range, buckets, width, cursor, tip } = drawnChart;
  const bucketCount = buckets.length;
  const left = plotArea.getBoundingClientRect().left;
  const index = Math.min(bucketCount - 1, Math.max(0, Math.floor(((clientX - left) / width) * bucketCount)));
  const cursorX = ((index + 0.5) * width) / bucketCount;
  moveCursor(cursor, cursorX);

  const countAt = (line: ChartSeries): number => {
    const count = line.values[index];
    if (count === undefined) throw new Error(`no bucket at index ${index}`);
    return count;
  };
  const rows = [...series].sort((a, b) => countAt(b) - countAt(a)).map((line) => {
    const row = document.createElement('div');
    const name = document.createElement('i');
    name.style.setProperty('--swatch', `var(--${line.colorVar})`);
    name.textContent = line.label;
    row.append(name, textElement('span', '', String(countAt(line))));
    return row;
  });
  const bucket = buckets[index];
  if (bucket === undefined) throw new Error(`no bucket at index ${index}`);
  tip.replaceChildren(textElement('b', '', bucketTitleText(range, bucket.start, BROWSER_TIME_ZONE)), ...rows);
  tip.hidden = false;

  const tipLeft = cursorX + TOOLTIP_OFFSET;
  const flipped = cursorX - TOOLTIP_OFFSET - tip.offsetWidth;
  tip.style.left = `${tipLeft + tip.offsetWidth > width ? flipped : tipLeft}px`;
}

function renderChips(series: ChartSeries[]): void {
  chips.replaceChildren(...series.map((line) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = line.label;
    chip.style.setProperty('--swatch', `var(--${line.colorVar})`);
    chip.addEventListener('click', () => {
      selection = toggleSelection(selection, line.label);
      redraw();
    });
    return chip;
  }));
}

function playerColumns(stats: AdminStats): PanelColumn[] {
  return [
    { key: 'selected', label: '', textual: false },
    { key: 'name', label: 'Callsign', textual: true },
    { key: 'activeBuckets', label: `${activeColumnLabel(stats.bucket)} · ${stats.range}`, textual: false },
    { key: 'games', label: `Games · ${stats.range}`, textual: false },
    { key: 'gamesAll', label: 'Games · all', textual: false },
    { key: 'firstSeen', label: 'First seen', textual: false },
    { key: 'lastSeen', label: 'Last seen', textual: false },
    { key: 'secondsPlayed', label: `Time played · ${stats.range}`, textual: false },
    { key: 'country', label: 'Country', textual: true },
  ];
}

/** Clicking the active column flips its direction; clicking another column sorts by it, descending. */
function sortByColumn(key: PlayerSortKey): void {
  if (key === sortKey) {
    sortDirection = sortDirection === 'descending' ? 'ascending' : 'descending';
  } else {
    sortKey = key;
    sortDirection = 'descending';
  }
  redraw();
}

/** The R column header. It sorts nothing, so it has no click handler. */
function registeredHeader(): HTMLElement {
  const header = textElement('th', 'reg', 'R');
  header.title = 'Registered callsign. R/NC: registered, email not confirmed';
  return header;
}

function renderTableHead(stats: AdminStats): void {
  const [swatchColumn, ...sortableColumns] = playerColumns(stats);
  if (swatchColumn === undefined) throw new Error('player columns have no swatch column');
  const sortableHeader = (column: PanelColumn): HTMLElement => {
    const header = textElement('th', column.textual ? 'text' : '', column.label);
    if (column.key === sortKey) header.setAttribute('aria-sort', sortDirection);
    header.addEventListener('click', () => sortByColumn(column.key));
    return header;
  };
  tableHead.replaceChildren(
    sortableHeader(swatchColumn),
    registeredHeader(),
    ...sortableColumns.map(sortableHeader),
  );
}

/** A QRZ.com link opening in a new tab when the name is shaped like a callsign, otherwise the plain name. */
function callsignElement(name: string): HTMLElement {
  const href = qrzUrl(name);
  if (href === null) return textElement('span', '', name);
  const link = textElement('a', '', name) as HTMLAnchorElement;
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  // The row toggles the chart selection on click; following the link should not.
  link.addEventListener('click', (event) => event.stopPropagation());
  return link;
}

function playerRow(player: PlayerStats, stats: AdminStats, now: number): HTMLTableRowElement {
  const row = document.createElement('tr');
  const colorVar = selection.get(player.name);
  if (colorVar !== undefined) {
    row.className = 'selected';
    row.style.setProperty('--swatch', `var(--${colorVar})`);
  }
  row.title = playerDetailText(player, stats.range, BROWSER_TIME_ZONE);
  row.addEventListener('click', () => {
    selection = toggleSelection(selection, player.name);
    redraw();
  });

  const swatchCell = document.createElement('td');
  swatchCell.className = 'sel';
  swatchCell.append(document.createElement('span'));

  const registeredCell = textElement('td', 'reg', '');
  if (player.registered) {
    const tag = textElement('span', 'reg-tag', player.emailUnconfirmed ? 'R/NC' : 'R');
    tag.title = player.emailUnconfirmed ? 'Registered callsign, email not confirmed' : 'Registered callsign';
    registeredCell.append(tag);
  }

  const callsignCell = textElement('td', 'text callsign', '');
  callsignCell.append(callsignElement(player.name));
  if (player.isNew) callsignCell.append(textElement('span', 'new-tag', 'NEW'));

  const bar = document.createElement('span');
  bar.className = 'days-bar';
  bar.style.width = `${(player.activeBuckets / stats.buckets.length) * ACTIVE_BAR_MAX_WIDTH}px`;
  const activeCell = textElement('td', 'days', '');
  activeCell.prepend(bar, String(player.activeBuckets));

  row.append(
    swatchCell,
    registeredCell,
    callsignCell,
    activeCell,
    textElement('td', '', String(player.games)),
    textElement('td', '', String(player.gamesAll)),
    textElement('td', 'dim', dateText(player.firstSeen, BROWSER_TIME_ZONE)),
    textElement('td', '', lastSeenText(player.lastSeen, now, BROWSER_TIME_ZONE)),
    textElement('td', '', durationText(player.secondsPlayed)),
    textElement('td', 'text', player.country ?? '–'),
  );
  return row;
}

function renderTableRows(stats: AdminStats, now: number): void {
  const sorted = sortPlayers(stats.players, sortKey, sortDirection, selection);
  tableRows.replaceChildren(...sorted.map((player) => playerRow(player, stats, now)));
}

/** Draws everything that depends on the selection, the sort, or the width of the chart. */
function redraw(): void {
  if (renderedStats === null) return;
  const { stats, now } = renderedStats;
  drawChart(stats);
  renderChips(selectedSeries(stats));
  renderTableHead(stats);
  renderTableRows(stats, now);
}

/** Renders the Players panel for a stats response. `now` is the epoch-millisecond time used to word "last seen". */
export function renderPlayers(stats: AdminStats, now: number): void {
  renderedStats = { stats, now };
  selection = reconcileSelection(selection, stats.players);

  requiredElement('players-count').textContent = playersHeadingText(stats.players);
  requiredElement('players-note').textContent =
    `games per ${bucketUnitText(stats.bucket)}, ${stats.range} · click rows to add or remove lines (max ${MAX_SELECTED})`;
  unnamedNote.hidden = stats.unnamedGames === 0;
  unnamedNote.textContent =
    `${stats.unnamedGames} games from before callsigns were required have no name and are not listed`;

  redraw();
}

plotArea.addEventListener('mousemove', (event) => showTooltipAt(event.clientX));
plotArea.addEventListener('mouseleave', hideTooltip);
window.addEventListener('resize', redraw);
