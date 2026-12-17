// Inline SVG bar charts for the /admin page.
// Owns the geometry and escaping of chart markup. Does not fetch data or touch the DOM.

const WIDTH = 600;
const HEIGHT = 120;
const LABEL_BAND = 16;
const GAP_RATIO = 0.25;

export interface ChartSeries {
  label: string;
  values: number[];
  colorVar: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function svgOpen(): string {
  return `<svg class="chart" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img">`;
}

function barRect(x: number, y: number, width: number, height: number, colorVar: string, title: string): string {
  return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="var(--${escapeHtml(colorVar)})"><title>${escapeHtml(title)}</title></rect>`;
}

function dayLabels(days: string[]): string {
  if (days.length === 0) return '';
  const label = (x: number, anchor: string, value: string) =>
    `<text x="${x.toFixed(2)}" y="${HEIGHT - 2}" text-anchor="${anchor}">${escapeHtml(value)}</text>`;
  const first = label(0, 'start', days[0]);
  return days.length === 1 ? first : first + label(WIDTH, 'end', days[days.length - 1]);
}

/**
 * Stacked bars: one column per day, one segment per series in order from the bottom.
 * Each non-zero segment is a rect with a title "<label> <day>: <value>".
 */
export function stackedBarsSvg(days: string[], series: ChartSeries[]): string {
  const slot = days.length === 0 ? WIDTH : WIDTH / days.length;
  const barWidth = slot * (1 - GAP_RATIO);
  const plotHeight = HEIGHT - LABEL_BAND;
  const totals = days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const maxTotal = Math.max(0, ...totals);
  const scale = maxTotal > 0 ? plotHeight / maxTotal : 0;

  const rects: string[] = [];
  days.forEach((day, i) => {
    const x = i * slot + (slot - barWidth) / 2;
    let stackTop = plotHeight;
    for (const s of series) {
      const value = s.values[i] ?? 0;
      if (value === 0) continue;
      const height = value * scale;
      stackTop -= height;
      rects.push(barRect(x, stackTop, barWidth, height, s.colorVar, `${s.label} ${day}: ${value}`));
    }
  });
  return `${svgOpen()}${rects.join('')}${dayLabels(days)}</svg>`;
}

/** Single-series bars: one column per label, titled "<label>: <value>". */
export function barsSvg(labels: string[], values: number[], colorVar: string): string {
  const slot = labels.length === 0 ? WIDTH : WIDTH / labels.length;
  const barWidth = slot * (1 - GAP_RATIO);
  const plotHeight = HEIGHT - LABEL_BAND;
  const maxValue = Math.max(0, ...values);
  const scale = maxValue > 0 ? plotHeight / maxValue : 0;

  const rects: string[] = [];
  labels.forEach((label, i) => {
    const value = values[i] ?? 0;
    if (value === 0) return;
    const height = value * scale;
    const x = i * slot + (slot - barWidth) / 2;
    rects.push(barRect(x, plotHeight - height, barWidth, height, colorVar, `${label}: ${value}`));
  });
  return `${svgOpen()}${rects.join('')}${dayLabels(labels)}</svg>`;
}
