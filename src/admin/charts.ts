// Inline SVG bar charts for the /admin page.
// Owns the geometry, escaping and accessible names of chart markup, the axis scale, day ticks, and gap-filling
// of histogram buckets. Does not fetch data or touch the DOM. Axis and tick labels are rendered by the page,
// not inside the SVG, because the SVG stretches to the container width and its text would stretch with it.

const VIEW_WIDTH = 600;
const VIEW_HEIGHT = 120;
const GAP_RATIO = 0.25;
/** Height in view units of the baseline mark drawn under every slot, so empty days still show on the timeline. */
const SLOT_MARK_HEIGHT = 3;
/** Days between ticks on a day axis, counted back from the last day. */
const DAY_TICK_STEP = 7;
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

export interface DayTick {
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

/** The sum of all series for each day, in day order. */
export function dayTotals(days: string[], series: ChartSeries[]): number[] {
  return days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
}

/** Ticks every seventh day counting back from the last day, oldest first, labelled "Mon D" in UTC. */
export function dayTicks(days: string[]): DayTick[] {
  const ticks: DayTick[] = [];
  for (let index = days.length - 1; index >= 0; index -= DAY_TICK_STEP) {
    const [, month, day] = days[index].split('-').map(Number);
    ticks.unshift({ index, label: `${MONTHS[month - 1]} ${day}` });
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
 * Stacked bars: one column per day, one segment per series in order from the bottom, scaled to
 * niceAxisMax of the largest day total. Each non-zero segment is a rect with a title "<label> <day>: <value>".
 * `name` is the chart's accessible name.
 */
export function stackedBarsSvg(days: string[], series: ChartSeries[], name: string): string {
  const slot = days.length === 0 ? VIEW_WIDTH : VIEW_WIDTH / days.length;
  const barWidth = slot * (1 - GAP_RATIO);
  const axisMax = niceAxisMax(Math.max(0, ...dayTotals(days, series)));
  const scale = axisMax > 0 ? VIEW_HEIGHT / axisMax : 0;

  const rects: string[] = [];
  days.forEach((day, i) => {
    const x = i * slot + (slot - barWidth) / 2;
    let stackTop = VIEW_HEIGHT;
    for (const s of series) {
      const value = s.values[i] ?? 0;
      if (value === 0) continue;
      const height = value * scale;
      stackTop -= height;
      rects.push(barRect(x, stackTop, barWidth, height, s.colorVar, `${s.label} ${day}: ${value}`));
    }
  });
  return `${svgOpen(name)}${chartFrame(days.length)}${rects.join('')}</svg>`;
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
