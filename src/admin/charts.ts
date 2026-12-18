// Inline SVG charts for the /admin page: bar charts, line charts, live session bars, and range-aware axis ticks.
// Owns the geometry, escaping and accessible names of chart markup, the axis scale, bucket ticks, and gap-filling
// of histogram buckets. Does not fetch data or touch the DOM. Axis and tick labels are rendered by the page,
// not inside the SVG, because the SVG stretches to the container width and its text would stretch with it.
// Line charts use pixel coordinates instead, because the page re-renders them on resize.

import { isLive } from './liveSessions';
import type { LiveSessionSegment, LiveTimelineGame, StatsBucket, StatsRange } from './statsTypes';

export const VIEW_WIDTH = 600;
const VIEW_HEIGHT = 120;
const GAP_RATIO = 0.25;
/** Height in view units of the baseline mark drawn under every slot, so empty buckets still show on the timeline. */
const SLOT_MARK_HEIGHT = 3;
/** Buckets between ticks, counted back from the last bucket, for each range. */
const TICK_STEP_BY_RANGE: Record<StatsRange, number> = { '1d': 4, '3d': 8, '7d': 1, '30d': 7, '90d': 14 };
const LINE_DOT_RADIUS = 2.6;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface ChartSeries {
  label: string;
  values: number[];
  colorVar: string;
}

export interface WpmBucket {
  from: number;
  count: number;
}

export interface AxisTick {
  index: number;
  label: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The top of a count axis: the smallest 1, 2 or 5 times a power of ten that is at least `maxValue`.
 * 0 when `maxValue` is 0 or less, which the page shows as an empty chart.
 */
export function niceAxisMax(maxValue: number): number {
  if (maxValue <= 0) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  for (const step of [1, 2, 5, 10]) {
    if (step * magnitude >= maxValue) return step * magnitude;
  }
  return 10 * magnitude;
}

/** The sum of all series for each bucket, in bucket order. */
export function bucketTotals(bucketCount: number, series: ChartSeries[]): number[] {
  return Array.from({ length: bucketCount }, (_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
}

const BUCKET_LABEL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):00)?$/;

/** "Mon D" from a matched bucket label `YYYY-MM-DD[ HH:00]`, read from the label text, which is UTC. */
function monthDayLabel(match: RegExpMatchArray): string {
  const month = Number(match[2]);
  const day = Number(match[3]);
  return `${MONTHS[month - 1]} ${day}`;
}

/** The axis text for a bucket of `range`: "HH:00" for 1d, "Mon D HH:00" for 3d, "Mon D" for longer ranges. */
function bucketTickLabel(range: StatsRange, bucketLabel: string): string {
  const match = bucketLabel.match(BUCKET_LABEL_PATTERN);
  if (!match) throw new Error(`Unexpected stats bucket label: ${bucketLabel}`);
  const hour = match[4];
  if (range === '1d') {
    if (hour === undefined) throw new Error(`Stats bucket label has no hour for 1d: ${bucketLabel}`);
    return `${hour}:00`;
  }
  if (range === '3d') {
    if (hour === undefined) throw new Error(`Stats bucket label has no hour for 3d: ${bucketLabel}`);
    return `${monthDayLabel(match)} ${hour}:00`;
  }
  return monthDayLabel(match);
}

/**
 * Ticks counted back from the last bucket, oldest first, every TICK_STEP_BY_RANGE[range] buckets.
 * Labels come from each bucket's label text.
 */
export function bucketTicks(range: StatsRange, buckets: StatsBucket[]): AxisTick[] {
  const step = TICK_STEP_BY_RANGE[range];
  const ticks: AxisTick[] = [];
  for (let index = buckets.length - 1; index >= 0; index -= step) {
    ticks.unshift({ index, label: bucketTickLabel(range, buckets[index].label) });
  }
  return ticks;
}

/** Gridlines at half and full axis height, the baseline, and a short mark under the centre of every slot. */
function chartFrame(slotCount: number): string {
  const half = VIEW_HEIGHT / 2;
  const grid = `<path class="chart-grid" d="M0 0.5H${VIEW_WIDTH}M0 ${half}H${VIEW_WIDTH}" vector-effect="non-scaling-stroke"/>`;
  const baseline = `<path class="chart-baseline" d="M0 ${VIEW_HEIGHT}H${VIEW_WIDTH}" vector-effect="non-scaling-stroke"/>`;
  const slot = slotCount === 0 ? VIEW_WIDTH : VIEW_WIDTH / slotCount;
  const marks = Array.from({ length: slotCount }, (_, i) => {
    const centre = (i * slot + slot / 2).toFixed(2);
    return `M${centre} ${VIEW_HEIGHT}V${VIEW_HEIGHT - SLOT_MARK_HEIGHT}`;
  }).join('');
  const slots = `<path class="chart-slots" d="${marks}" vector-effect="non-scaling-stroke"/>`;
  return grid + slots + baseline;
}

function svgOpen(name: string): string {
  return `<svg class="chart" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(name)}">`;
}

function barRect(x: number, y: number, width: number, height: number, colorVar: string, title: string): string {
  return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="var(--${escapeHtml(colorVar)})"><title>${escapeHtml(title)}</title></rect>`;
}

/**
 * Stacked bars: one column per bucket, one segment per series in order from the bottom, scaled to
 * niceAxisMax of the largest bucket total. Each non-zero segment is a rect with a title "<label> <bucket label>: <value>".
 * `name` is the chart's accessible name.
 */
export function stackedBarsSvg(labels: string[], series: ChartSeries[], name: string): string {
  const slot = labels.length === 0 ? VIEW_WIDTH : VIEW_WIDTH / labels.length;
  const barWidth = slot * (1 - GAP_RATIO);
  const axisMax = niceAxisMax(Math.max(0, ...bucketTotals(labels.length, series)));
  const scale = axisMax > 0 ? VIEW_HEIGHT / axisMax : 0;

  const rects: string[] = [];
  labels.forEach((label, i) => {
    const x = i * slot + (slot - barWidth) / 2;
    let stackTop = VIEW_HEIGHT;
    for (const s of series) {
      const value = s.values[i] ?? 0;
      if (value === 0) continue;
      const height = value * scale;
      stackTop -= height;
      rects.push(barRect(x, stackTop, barWidth, height, s.colorVar, `${s.label} ${label}: ${value}`));
    }
  });
  return `${svgOpen(name)}${chartFrame(labels.length)}${rects.join('')}</svg>`;
}

/**
 * Single-series bars: one column per label, scaled to niceAxisMax of the largest value, titled "<label>: <value>".
 * `name` is the chart's accessible name.
 */
export function barsSvg(labels: string[], values: number[], colorVar: string, name: string): string {
  const slot = labels.length === 0 ? VIEW_WIDTH : VIEW_WIDTH / labels.length;
  const barWidth = slot * (1 - GAP_RATIO);
  const axisMax = niceAxisMax(Math.max(0, ...values));
  const scale = axisMax > 0 ? VIEW_HEIGHT / axisMax : 0;

  const rects: string[] = [];
  labels.forEach((label, i) => {
    const value = values[i] ?? 0;
    if (value === 0) return;
    const height = value * scale;
    const x = i * slot + (slot - barWidth) / 2;
    rects.push(barRect(x, VIEW_HEIGHT - height, barWidth, height, colorVar, `${label}: ${value}`));
  });
  return `${svgOpen(name)}${chartFrame(labels.length)}${rects.join('')}</svg>`;
}

/**
 * Buckets from the lowest to the highest `from` in steps of `bucketWidth`, with count 0 for buckets the input
 * does not contain, so a gap in the histogram shows as an empty slot. Returns [] for no input.
 */
export function zeroFilledBuckets(buckets: WpmBucket[], bucketWidth: number): WpmBucket[] {
  if (buckets.length === 0) return [];
  const counts = new Map(buckets.map((bucket) => [bucket.from, bucket.count]));
  const froms = buckets.map((bucket) => bucket.from);
  const lowest = Math.min(...froms);
  const highest = Math.max(...froms);
  const filled: WpmBucket[] = [];
  for (let from = lowest; from <= highest; from += bucketWidth) {
    filled.push({ from, count: counts.get(from) ?? 0 });
  }
  return filled;
}

/** niceAxisMax of the largest value across all lines, and at least 1 so an empty chart still has an axis. */
export function lineChartAxisMax(lines: ChartSeries[]): number {
  const allValues = lines.flatMap((line) => line.values);
  return niceAxisMax(Math.max(1, ...allValues));
}

/**
 * A line per series over the buckets, in pixel coordinates of a `width` by `height` box, scaled to lineChartAxisMax.
 * Each line is a polyline titled with its label, and every non-zero value gets a dot in the line's color.
 * `name` is the chart's accessible name.
 */
export function lineChartSvg(width: number, height: number, lines: ChartSeries[], name: string): string {
  const bucketCount = lines[0]?.values.length ?? 0;
  const axisMax = lineChartAxisMax(lines);
  const x = (i: number): string => ((i + 0.5) * width / bucketCount).toFixed(2);
  const y = (value: number): string => (height - value / axisMax * height).toFixed(2);
  const half = height / 2;

  const grid = `<path class="chart-grid" d="M0 0.5H${width}" vector-effect="non-scaling-stroke"/>`
    + `<path class="chart-grid" d="M0 ${half}H${width}" vector-effect="non-scaling-stroke"/>`;
  const baseline = `<path class="chart-baseline" d="M0 ${height}H${width}" vector-effect="non-scaling-stroke"/>`;

  const polylines = lines.map((line) => {
    const points = line.values.map((value, i) => `${x(i)},${y(value)}`).join(' ');
    return `<polyline class="line" stroke="var(--${escapeHtml(line.colorVar)})" points="${points}">`
      + `<title>${escapeHtml(line.label)}</title></polyline>`;
  });

  const dots = lines.flatMap((line) => line.values.flatMap((value, i) => {
    if (value === 0) return [];
    return [`<circle class="dot" cx="${x(i)}" cy="${y(value)}" r="${LINE_DOT_RADIUS}" fill="var(--${escapeHtml(line.colorVar)})"/>`];
  }));

  const cursor = `<line class="cursor" x1="-10" x2="-10" y1="0" y2="${height}"/>`;
  return `<svg class="chart" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(name)}">`
    + grid + baseline + polylines.join('') + dots.join('') + cursor + '</svg>';
}

/** The name a game is shown under: the name itself, or "(unnamed)" when the server sent an empty name. */
export function timelineGameName(name: string): string {
  return name === '' ? '(unnamed)' : name;
}

/** The UTC clock time "HH:MM" of an epoch-millisecond time. The single clock helper for admin text. */
export const clockText = (time: number): string => new Date(time).toISOString().slice(11, 16);

/** Height in view units of a session bar. */
export const SESSION_BAR_HEIGHT = 18;
/** Narrowest a session segment is drawn, in view units, so a segment of one chunk stays visible. */
export const SESSION_MIN_WIDTH = 2;
/** Width in view units of the tick that marks a finished or quit game's last chunk. */
const SESSION_TICK_WIDTH = 3;
/** Minutes between the gridlines of a session bar. */
const SESSION_GRID_MINUTES = 15;
const MS_PER_MINUTE = 60_000;

/** Horizontal position in view units of `time` within [start, end], clamped to the bar. */
function sessionX(time: number, start: number, end: number): number {
  const fraction = (time - start) / (end - start);
  return Math.min(VIEW_WIDTH, Math.max(0, fraction * VIEW_WIDTH));
}

/** A gridline every SESSION_GRID_MINUTES from `start`. */
function sessionGridlines(start: number, end: number): string {
  const step = SESSION_GRID_MINUTES * MS_PER_MINUTE;
  const lines: string[] = [];
  for (let time = start; time < end; time += step) {
    const x = sessionX(time, start, end).toFixed(2);
    lines.push(`<line class="grid" x1="${x}" y1="0" x2="${x}" y2="${SESSION_BAR_HEIGHT}"/>`);
  }
  return lines.join('');
}

/** A line at the right edge marking now, drawn after the segments so it stays visible over them. */
function sessionNowline(): string {
  const nowX = VIEW_WIDTH.toFixed(2);
  return `<line class="nowline" x1="${nowX}" y1="0" x2="${nowX}" y2="${SESSION_BAR_HEIGHT}"/>`;
}

/** Left edge of a mark of `width` at horizontal position `x`, moved left when the mark would pass the right edge. */
function fitInBar(x: number, width: number): number {
  return Math.min(x, VIEW_WIDTH - width);
}

/**
 * Fill and title of a segment. A segment ending at the window end is titled "<kind> HH:MM UTC–now"; any other
 * segment is titled "<kind> HH:MM–HH:MM UTC".
 */
function sessionSegmentStyle(
  game: LiveTimelineGame,
  segment: LiveSessionSegment,
  end: number,
): { fill: string; title: string } {
  const kind = segment.paused ? 'paused' : 'running';
  const fill = segment.paused
    ? 'url(#paused-hatch)'
    : (isLive(game.status) ? 'var(--running)' : 'var(--ended-bar)');
  const title = segment.to === end
    ? `${kind} ${clockText(segment.from)} UTC–now`
    : `${kind} ${clockText(segment.from)}–${clockText(segment.to)} UTC`;
  return { fill, title };
}

/** A rect for one running or paused segment, at least SESSION_MIN_WIDTH wide and kept inside the bar. */
function sessionSegmentSvg(game: LiveTimelineGame, segment: LiveSessionSegment, start: number, end: number): string {
  const x1 = sessionX(segment.from, start, end);
  const x2 = sessionX(segment.to, start, end);
  const width = Math.max(SESSION_MIN_WIDTH, x2 - x1);
  const x = fitInBar(x1, width);
  const { fill, title } = sessionSegmentStyle(game, segment, end);
  return `<rect x="${x.toFixed(2)}" y="0" width="${width.toFixed(2)}" height="${SESSION_BAR_HEIGHT}" fill="${fill}">`
    + `<title>${title}</title></rect>`;
}

/**
 * The end marker of a game: a tick at the last chunk for finished and quit games, a dashed tail from the last chunk
 * to abandonedAt for abandoned games, and nothing for games still in a session.
 */
function sessionEndSvg(game: LiveTimelineGame, start: number, end: number): string {
  switch (game.status) {
    case 'finished':
    case 'quit': {
      const x = fitInBar(sessionX(game.lastChunkAt, start, end), SESSION_TICK_WIDTH).toFixed(2);
      const fill = game.status === 'finished' ? 'var(--finished)' : 'var(--quit)';
      return `<rect x="${x}" y="0" width="${SESSION_TICK_WIDTH.toFixed(2)}" height="${SESSION_BAR_HEIGHT}" fill="${fill}">`
        + `<title>${game.status} ${clockText(game.lastChunkAt)} UTC</title></rect>`;
    }
    case 'abandoned': {
      if (game.abandonedAt === null) throw new Error(`abandoned game ${game.gameId} has no abandonedAt`);
      const x1 = sessionX(game.lastChunkAt, start, end).toFixed(2);
      const x2 = sessionX(game.abandonedAt, start, end).toFixed(2);
      const middle = SESSION_BAR_HEIGHT / 2;
      return `<line x1="${x1}" y1="${middle}" x2="${x2}" y2="${middle}" stroke="var(--abandoned)" stroke-dasharray="3 3">`
        + `<title>no chunk since ${clockText(game.lastChunkAt)} UTC — abandoned</title></line>`;
    }
    case 'playing':
    case 'paused':
    case 'silent':
      return '';
  }
}

/**
 * One bar per game over the window [start, end]: a segment per running or paused stretch, an end marker, and
 * gridlines every 15 minutes with a line at the right edge for now, drawn last. Running segments are colored by whether the
 * game is live. `name` is the accessible name, shown as "(unnamed)" when empty. Throws when the window does not advance.
 * Contract: every segment intersects [start, end], because the server builds segments only from chunks inside the
 * window and ends them at or before now. Segments outside the window are not checked.
 */
export function sessionBarSvg(game: LiveTimelineGame, start: number, end: number): string {
  if (!(end > start)) throw new Error(`Session bar window must advance in time: ${start} to ${end}`);
  const segments = game.segments.map((segment) => sessionSegmentSvg(game, segment, start, end)).join('');
  const name = escapeHtml(timelineGameName(game.name));
  return `<svg class="session-bar" viewBox="0 0 ${VIEW_WIDTH} ${SESSION_BAR_HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${name}">`
    + sessionGridlines(start, end) + segments + sessionEndSvg(game, start, end) + sessionNowline() + '</svg>';
}
