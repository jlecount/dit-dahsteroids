// Renders the Players panel (line chart with hover tooltip, chips, sortable table, footnote) into admin.html.
// Holds the panel's selection and sort state across renders.
import { bucketTicks, lineChartAxisMax, lineChartSvg, type ChartSeries } from './charts';
import { activeColumnLabel, bucketUnitText } from './range';
import {
  MAX_SELECTED,
  lastSeenText,
  durationText,
  reconcileSelection,
  sortPlayers,
  toggleSelection,
  utcDateText,
  type PlayerSelection,
  type PlayerSortKey,
  type SortDirection,
} from './players';
import type { AdminStats, PlayerStats, StatsBucket } from './statsTypes';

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
  buckets: StatsBucket[];
  width: number;
  cursor: SVGLineElement;
  tip: HTMLDivElement;
}

function requiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`admin.html is missing #${id}`);
  return element as T;
}

function elementWithText(tag: string, text: string, className = ''): HTMLElement {
  const element = document.createElement(tag);
  if (className !== '') element.className = className;
  element.textContent = text;
  return element;
}

const plotArea = requiredElement<HTMLDivElement>('players-area');
const yAxis = requiredElement<HTMLDivElement>('players-y');
const xAxis = requiredElement<HTMLDivElement>('players-x');
const chips = requiredElement<HTMLDivElement>('players-chips');
const tableHead = requiredElement<HTMLTableRowElement>('players-head');
const tableRows = requiredElement<HTMLTableSectionElement>('players-rows');
const unnamedNote = requiredElement<HTMLParagraphElement>('players-unnamed');

let current: { stats: AdminStats; now: number } | null = null;
let selection: PlayerSelection = new Map();
let sortKey: PlayerSortKey = 'activeBuckets';
let sortDirection: SortDirection = 'descending';
let drawn: DrawnChart | null = null;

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
  if (series.length === 0) plotArea.append(elementWithText('div', 'SELECT PLAYERS BELOW', 'plot-empty'));

  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  plotArea.append(tip);

  const cursor = plotArea.querySelector<SVGLineElement>('line.cursor');
  if (cursor === null) throw new Error('line chart SVG has no cursor line');
  drawn = { series, buckets: stats.buckets, width, cursor, tip };

  const axisMax = lineChartAxisMax(series);
  const yLabels: [number, string][] = [[100, '0'], [0, String(axisMax)]];
  if (axisMax % 2 === 0) yLabels.push([50, String(axisMax / 2)]);
  yAxis.replaceChildren(...yLabels.map(([top, text]) => {
    const label = elementWithText('span', text);
    label.style.top = `${top}%`;
    return label;
  }));

  xAxis.replaceChildren(...bucketTicks(stats.range, stats.buckets).map((tick) => {
    const label = elementWithText('span', tick.label);
    label.style.left = `${((tick.index + 0.5) / stats.buckets.length) * 100}%`;
    return label;
  }));
}

function moveCursor(cursor: SVGLineElement, x: number): void {
  cursor.setAttribute('x1', String(x));
  cursor.setAttribute('x2', String(x));
}

function hideTooltip(): void {
  if (drawn === null) return;
  drawn.tip.hidden = true;
  moveCursor(drawn.cursor, HIDDEN_CURSOR_X);
}

/** Moves the cursor to the bucket under the pointer and fills the tooltip with each selected player's count there. */
function showTooltipAt(clientX: number): void {
  if (drawn === null || drawn.series.length === 0) return;
  const { series, buckets, width, cursor, tip } = drawn;
  const bucketCount = buckets.length;
  const left = plotArea.getBoundingClientRect().left;
  const index = Math.min(bucketCount - 1, Math.max(0, Math.floor(((clientX - left) / width) * bucketCount)));
  const cursorX = ((index + 0.5) * width) / bucketCount;
  moveCursor(cursor, cursorX);

  const countAt = (line: ChartSeries): number => line.values[index] ?? 0;
  const rows = [...series].sort((a, b) => countAt(b) - countAt(a)).map((line) => {
    const row = document.createElement('div');
    const name = document.createElement('i');
    name.style.setProperty('--swatch', `var(--${line.colorVar})`);
    name.textContent = line.label;
    row.append(name, elementWithText('span', String(countAt(line))));
    return row;
  });
  tip.replaceChildren(elementWithText('b', buckets[index]?.label ?? ''), ...rows);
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

function renderTableHead(stats: AdminStats): void {
  tableHead.replaceChildren(...playerColumns(stats).map((column) => {
    const header = elementWithText('th', column.label, column.textual ? 'text' : '');
    if (column.key === sortKey) header.setAttribute('aria-sort', sortDirection);
    header.addEventListener('click', () => sortByColumn(column.key));
    return header;
  }));
}

function playerRow(player: PlayerStats, stats: AdminStats, now: number): HTMLTableRowElement {
  const row = document.createElement('tr');
  const colorVar = selection.get(player.name);
  if (colorVar !== undefined) {
    row.className = 'selected';
    row.style.setProperty('--swatch', `var(--${colorVar})`);
  }
  row.addEventListener('click', () => {
    selection = toggleSelection(selection, player.name);
    redraw();
  });

  const swatchCell = document.createElement('td');
  swatchCell.className = 'sel';
  swatchCell.append(document.createElement('span'));

  const callsignCell = elementWithText('td', player.name, 'text callsign');
  if (player.isNew) callsignCell.append(elementWithText('span', 'NEW', 'new-tag'));

  const bar = document.createElement('span');
  bar.className = 'days-bar';
  bar.style.width = `${(player.activeBuckets / stats.buckets.length) * ACTIVE_BAR_MAX_WIDTH}px`;
  const activeCell = elementWithText('td', '', 'days');
  activeCell.prepend(bar, String(player.activeBuckets));

  row.append(
    swatchCell,
    callsignCell,
    activeCell,
    elementWithText('td', String(player.games)),
    elementWithText('td', String(player.gamesAll)),
    elementWithText('td', utcDateText(player.firstSeen), 'dim'),
    elementWithText('td', lastSeenText(player.lastSeen, now)),
    elementWithText('td', durationText(player.secondsPlayed)),
    elementWithText('td', player.country ?? '–', 'text'),
  );
  return row;
}

function renderTableRows(stats: AdminStats, now: number): void {
  const sorted = sortPlayers(stats.players, sortKey, sortDirection, selection);
  tableRows.replaceChildren(...sorted.map((player) => playerRow(player, stats, now)));
}

/** Draws everything that depends on the selection, the sort, or the width of the chart. */
function redraw(): void {
  if (current === null) return;
  const { stats, now } = current;
  drawChart(stats);
  renderChips(selectedSeries(stats));
  renderTableHead(stats);
  renderTableRows(stats, now);
}

/** Renders the Players panel for a stats response. `now` is the epoch-millisecond time used to word "last seen". */
export function renderPlayers(stats: AdminStats, now: number): void {
  current = { stats, now };
  selection = reconcileSelection(selection, stats.players);

  requiredElement('players-count').textContent = `${stats.players.length} players`;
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
