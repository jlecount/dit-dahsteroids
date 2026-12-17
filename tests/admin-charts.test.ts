import { describe, expect, it } from 'vitest';
import { barsSvg, dayTicks, dayTotals, niceAxisMax, stackedBarsSvg, zeroFilledBuckets } from '../src/admin/charts';

const countRects = (svg: string) => (svg.match(/<rect /g) ?? []).length;

describe('stackedBarsSvg', () => {
  it('draws one rect per non-zero value with a title', () => {
    const svg = stackedBarsSvg(['2026-12-14', '2026-12-15'], [
      { label: 'finished', values: [1, 0], colorVar: 'finished' },
      { label: 'quit', values: [2, 3], colorVar: 'quit' },
    ], 'Games per day');
    expect(svg).toMatch(/^<svg/);
    expect(countRects(svg)).toBe(3);
    expect(svg).toContain('<title>finished 2026-12-14: 1</title>');
    expect(svg).toContain('<title>quit 2026-12-15: 3</title>');
  });

  it('draws an empty chart for all-zero data', () => {
    const svg = stackedBarsSvg(['2026-12-14'], [{ label: 'finished', values: [0], colorVar: 'finished' }], 'Games per day');
    expect(countRects(svg)).toBe(0);
    expect(svg).toMatch(/^<svg/);
  });

  it('escapes series labels and days in titles', () => {
    const svg = stackedBarsSvg(['<d>'], [{ label: '<x>', values: [1], colorVar: 'a' }], 'Games');
    expect(svg).toContain('<title>&lt;x&gt; &lt;d&gt;: 1</title>');
    expect(svg).not.toContain('<x>');
  });

  it('names the chart with an escaped aria-label and draws no in-SVG text', () => {
    const svg = stackedBarsSvg(['2026-12-14'], [{ label: 'finished', values: [1], colorVar: 'finished' }], 'Games <per> day');
    expect(svg).toContain('aria-label="Games &lt;per&gt; day"');
    expect(svg).not.toContain('<text');
  });

  it('fills the container width', () => {
    const svg = stackedBarsSvg(['2026-12-14'], [{ label: 'finished', values: [1], colorVar: 'finished' }], 'Games');
    expect(svg).toContain('preserveAspectRatio="none"');
  });
});

describe('barsSvg', () => {
  it('escapes labels in titles', () => {
    const svg = barsSvg(['<x>'], [4], 'ips', 'IPs');
    expect(svg).toContain('<title>&lt;x&gt;: 4</title>');
    expect(svg).not.toContain('<x>');
  });

  it('fills bars with the given color variable', () => {
    const svg = barsSvg(['a'], [4], 'ips', 'IPs');
    expect(svg).toContain('fill="var(--ips)"');
  });

  it('names the chart with an accessible label', () => {
    expect(barsSvg(['a'], [4], 'ips', 'Unique IPs per day')).toContain('aria-label="Unique IPs per day"');
  });
});

describe('zeroFilledBuckets', () => {
  it('returns empty for no buckets', () => {
    expect(zeroFilledBuckets([], 5)).toEqual([]);
  });

  it('fills the gaps between the lowest and highest bucket with zero counts', () => {
    expect(zeroFilledBuckets([{ from: 10, count: 2 }, { from: 25, count: 1 }], 5)).toEqual([
      { from: 10, count: 2 },
      { from: 15, count: 0 },
      { from: 20, count: 0 },
      { from: 25, count: 1 },
    ]);
  });

  it('keeps a single bucket as it is', () => {
    expect(zeroFilledBuckets([{ from: 40, count: 7 }], 5)).toEqual([{ from: 40, count: 7 }]);
  });
});

describe('niceAxisMax', () => {
  it('is 0 when there is no data', () => {
    expect(niceAxisMax(0)).toBe(0);
  });

  it('rounds up to 1, 2 or 5 times a power of ten', () => {
    expect([1, 2, 3, 6, 11, 20, 21, 480].map(niceAxisMax)).toEqual([1, 2, 5, 10, 20, 20, 50, 500]);
  });
});

describe('dayTotals', () => {
  it('sums the series for each day', () => {
    expect(dayTotals(['a', 'b'], [
      { label: 'x', values: [1, 0], colorVar: 'x' },
      { label: 'y', values: [2, 3], colorVar: 'y' },
    ])).toEqual([3, 3]);
  });
});

describe('dayTicks', () => {
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 17 + i)).toISOString().slice(0, 10));

  it('marks every seventh day counting back from the last', () => {
    expect(dayTicks(days).map((tick) => tick.index)).toEqual([1, 8, 15, 22, 29]);
  });

  it('labels a tick with the UTC month and day', () => {
    expect(dayTicks(days).at(-1)).toEqual({ index: 29, label: 'Dec 16' });
  });

  it('returns no ticks for no days', () => {
    expect(dayTicks([])).toEqual([]);
  });
});

describe('chart scale and timeline', () => {
  it('scales bars to the rounded axis maximum', () => {
    // max 3 rounds to an axis of 5, so a 3 is 3/5 of the 120-unit view height.
    expect(barsSvg(['a', 'b'], [3, 0], 'ips', 'IPs')).toContain('height="72.00"');
  });

  it('marks a baseline slot for every label, including zero values', () => {
    const svg = barsSvg(['a', 'b', 'c'], [0, 0, 1], 'ips', 'IPs');
    const slots = svg.match(/<path class="chart-slots" d="([^"]*)"/);
    expect(slots).not.toBeNull();
    expect((slots![1].match(/M/g) ?? []).length).toBe(3);
  });

  it('draws gridlines on an empty stacked chart', () => {
    const svg = stackedBarsSvg(['a'], [{ label: 'x', values: [0], colorVar: 'x' }], 'Games');
    expect(svg).toContain('class="chart-grid"');
  });
});
