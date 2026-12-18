// Inline SVG charts for the /admin page: bar charts, line charts, live timeline strips, and range-aware axis ticks.
// Owns the geometry, escaping and accessible names of chart markup, the axis scale, bucket ticks, and gap-filling
// of histogram buckets. Does not fetch data or touch the DOM. Axis and tick labels are rendered by the page,
// not inside the SVG, because the SVG stretches to the container width and its text would stretch with it.
// Line charts use pixel coordinates instead, because the page re-renders them on resize.

import type { LiveTimelineChunk, StatsBucket, StatsRange } from './statsTypes';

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

/** Width in view units of one chunk mark in a timeline strip. Marks are placed so that the last one ends at the right edge. */
export const TIMELINE_MARK_WIDTH = 3;
/** Height in view units of a timeline strip. */
const TIMELINE_STRIP_HEIGHT = 24;

/** The name a game is shown under: the name itself, or "(unnamed)" when the server sent an empty name. */
export function timelineGameName(name: string): string {
  return name === '' ? '(unnamed)' : name;
}

/** The UTC clock time "HH:MM:SS" of an epoch-millisecond time. */
const utcClock = (time: number): string => new Date(time).toISOString().slice(11, 19);

/**
 * One strip per game: a mark per chunk placed by its time within [start, end], colored by whether the game was
 * paused when the chunk arrived. Each mark is titled "running HH:MM:SS" or "paused HH:MM:SS" in UTC.
 * `name` is the accessible name, shown as "(unnamed)" when empty. Throws when the window does not advance in time.
 */
export function timelineStripSvg(chunks: LiveTimelineChunk[], start: number, end: number, name: string): string {
  if (!(end > start)) throw new Error(`Timeline window must advance in time: ${start} to ${end}`);
  const span = end - start;
  const marks = chunks.map((chunk) => {
    const x = ((chunk.receivedAt - start) / span * (VIEW_WIDTH - TIMELINE_MARK_WIDTH)).toFixed(2);
    const state = chunk.paused ? 'paused' : 'running';
    return `<rect x="${x}" y="0" width="${TIMELINE_MARK_WIDTH}" height="${TIMELINE_STRIP_HEIGHT}" fill="var(--${state})">`
      + `<title>${state} ${utcClock(chunk.receivedAt)}</title></rect>`;
  });
  return `<svg class="timeline-strip" viewBox="0 0 ${VIEW_WIDTH} ${TIMELINE_STRIP_HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(timelineGameName(name))}">`
    + marks.join('') + '</svg>';
}
