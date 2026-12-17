// Inline SVG bar charts for the /admin page.
// Owns the geometry, escaping and accessible names of chart markup, and gap-filling of histogram buckets.
// Does not fetch data or touch the DOM. Day ranges are rendered by the page, not inside the SVG, because
// the SVG stretches to the container width and its text would stretch with it.

const VIEW_WIDTH = 600;
const VIEW_HEIGHT = 120;
const GAP_RATIO = 0.25;

export interface ChartSeries {
  label: string;
  values: number[];
  colorVar: string;
}

export interface WpmBucket {
  from: number;
  count: number;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function svgOpen(name: string): string {
  return `<svg class="chart" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(name)}">`;
}

function barRect(x: number, y: number, width: number, height: number, colorVar: string, title: string): string {
  return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="var(--${escapeHtml(colorVar)})"><title>${escapeHtml(title)}</title></rect>`;
}

/**
 * Stacked bars: one column per day, one segment per series in order from the bottom.
 * Each non-zero segment is a rect with a title "<label> <day>: <value>". `name` is the chart's accessible name.
 */
export function stackedBarsSvg(days: string[], series: ChartSeries[], name: string): string {
  const slot = days.length === 0 ? VIEW_WIDTH : VIEW_WIDTH / days.length;
  const barWidth = slot * (1 - GAP_RATIO);
  const maxTotal = Math.max(0, ...days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)));
  const scale = maxTotal > 0 ? VIEW_HEIGHT / maxTotal : 0;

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
  return `${svgOpen(name)}${rects.join('')}</svg>`;
}

/** Single-series bars: one column per label, titled "<label>: <value>". `name` is the chart's accessible name. */
export function barsSvg(labels: string[], values: number[], colorVar: string, name: string): string {
  const slot = labels.length === 0 ? VIEW_WIDTH : VIEW_WIDTH / labels.length;
  const barWidth = slot * (1 - GAP_RATIO);
  const maxValue = Math.max(0, ...values);
  const scale = maxValue > 0 ? VIEW_HEIGHT / maxValue : 0;

  const rects: string[] = [];
  labels.forEach((label, i) => {
    const value = values[i] ?? 0;
    if (value === 0) return;
    const height = value * scale;
    const x = i * slot + (slot - barWidth) / 2;
    rects.push(barRect(x, VIEW_HEIGHT - height, barWidth, height, colorVar, `${label}: ${value}`));
  });
  return `${svgOpen(name)}${rects.join('')}</svg>`;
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
