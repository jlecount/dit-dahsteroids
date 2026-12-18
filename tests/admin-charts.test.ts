import { describe, expect, it } from 'vitest';
import {
  barsSvg, bucketTicks, bucketTotals, lineChartAxisMax, lineChartSvg, niceAxisMax, stackedBarsSvg, timelineGameName,
  timelineStripSvg, TIMELINE_MARK_WIDTH, VIEW_WIDTH, zeroFilledBuckets,
} from '../src/admin/charts';
import type { StatsBucket } from '../src/admin/statsTypes';

const countRects = (svg: string) => (svg.match(/<rect /g) ?? []).length;

const hourBuckets = (lastLabel: string, count: number, stepHours: number): StatsBucket[] => {
  const last = Date.parse(`${lastLabel.replace(' ', 'T')}:00Z`);
  return Array.from({ length: count }, (_, i) => {
    const start = last - (count - 1 - i) * stepHours * 3_600_000;
    const iso = new Date(start).toISOString();
    return { start, label: stepHours >= 24 ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 13)}:00` };
  });
};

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

  it('escapes series labels and bucket labels in titles', () => {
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

describe('bucketTotals', () => {
  it('sums the series for each bucket', () => {
    expect(bucketTotals(2, [
      { label: 'x', values: [1, 0], colorVar: 'x' },
      { label: 'y', values: [2, 3], colorVar: 'y' },
    ])).toEqual([3, 3]);
  });
});

describe('bucketTicks', () => {
  it('1d: every 4 hours back from the last, as HH:00', () => {
    const ticks = bucketTicks('1d', hourBuckets('2026-12-16 22:00', 24, 1));
    expect(ticks.map((t) => t.index)).toEqual([3, 7, 11, 15, 19, 23]);
    expect(ticks[0].label).toBe('02:00');
    expect(ticks.at(-1)!.label).toBe('22:00');
  });

  it('3d: once per day back from the last block, as Mon D HH:00', () => {
    const ticks = bucketTicks('3d', hourBuckets('2026-12-16 21:00', 24, 3));
    expect(ticks).toEqual([
      { index: 7, label: 'Dec 14 21:00' }, { index: 15, label: 'Dec 15 21:00' }, { index: 23, label: 'Dec 16 21:00' },
    ]);
  });

  it.each([['7d', 7, 7], ['30d', 30, 5], ['90d', 90, 7]] as const)('%s: %i days give %i ticks ending on the last day', (range, days, tickCount) => {
    const ticks = bucketTicks(range, hourBuckets('2026-12-16 00:00', days, 24));
    expect(ticks).toHaveLength(tickCount);
    expect(ticks.at(-1)).toEqual({ index: days - 1, label: 'Dec 16' });
  });

  it('returns no ticks for no buckets', () => {
    expect(bucketTicks('7d', [])).toEqual([]);
  });
});

describe('lineChartSvg', () => {
  const lines = [
    { label: 'ALPHA', values: [0, 2], colorVar: 'started' },
    { label: 'B<R>', values: [1, 1], colorVar: 'quit' },
  ];

  it('draws one polyline per line, scaled to the axis', () => {
    const svg = lineChartSvg(100, 50, lines, 'Games per player');
    expect((svg.match(/<polyline /g) ?? []).length).toBe(2);
    expect(svg).toContain('points="25.00,50.00 75.00,0.00"');
    expect(lineChartAxisMax(lines)).toBe(2);
  });

  it('draws a dot for each non-zero value only', () => {
    expect((lineChartSvg(100, 50, lines, 'x').match(/<circle /g) ?? []).length).toBe(3);
  });

  it('escapes labels and the accessible name', () => {
    const svg = lineChartSvg(100, 50, lines, 'a<b>');
    expect(svg).toContain('<title>B&lt;R&gt;</title>');
    expect(svg).toContain('aria-label="a&lt;b&gt;"');
    expect(svg).not.toContain('B<R>');
  });

  it('uses an axis of 1 and draws no lines when there are none', () => {
    expect(lineChartAxisMax([])).toBe(1);
    expect(lineChartSvg(100, 50, [], 'x')).not.toContain('<polyline');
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

describe('timelineStripSvg', () => {
  const START = Date.parse('2026-12-18T11:00:00Z');
  const END = Date.parse('2026-12-18T12:00:00Z');
  const MIDPOINT = START + (END - START) / 2;

  it('draws one mark per chunk', () => {
    const svg = timelineStripSvg([
      { receivedAt: START, paused: false },
      { receivedAt: MIDPOINT, paused: false },
      { receivedAt: END, paused: true },
    ], START, END, 'Game');
    expect(countRects(svg)).toBe(3);
  });

  it('places marks by time, leaving room for the mark width at the right edge', () => {
    const svg = timelineStripSvg([
      { receivedAt: START, paused: false },
      { receivedAt: MIDPOINT, paused: false },
    ], START, END, 'Game');
    expect(svg).toContain('x="0.00"');
    expect(svg).toContain(`x="${((VIEW_WIDTH - TIMELINE_MARK_WIDTH) / 2).toFixed(2)}"`);
  });

  it('colors and titles marks by state in UTC', () => {
    const noon = Date.parse('2026-12-18T12:00:00Z');
    const svg = timelineStripSvg([
      { receivedAt: noon, paused: false },
      { receivedAt: noon + 30_000, paused: true },
    ], noon, noon + 60_000, 'Game');
    expect(svg).toContain('fill="var(--running)"');
    expect(svg).toContain('fill="var(--paused)"');
    expect(svg).toContain('<title>running 12:00:00</title>');
    expect(svg).toContain('<title>paused 12:00:30</title>');
  });

  it('escapes the name in the accessible name', () => {
    const svg = timelineStripSvg([], START, END, '<b>');
    expect(svg).toContain('aria-label="&lt;b&gt;"');
    expect(svg).not.toContain('<b>');
  });

  it('names an unnamed game as (unnamed)', () => {
    const svg = timelineStripSvg([], START, END, '');
    expect(svg).toContain('aria-label="(unnamed)"');
  });

  it('draws an empty strip when there are no chunks', () => {
    const svg = timelineStripSvg([], START, END, 'Game');
    expect(countRects(svg)).toBe(0);
    expect(svg).toMatch(/^<svg/);
  });

  it('rejects a window that does not advance in time', () => {
    expect(() => timelineStripSvg([], END, START, 'Game')).toThrow();
  });
});

describe('timelineGameLabel', () => {
  it('shows (unnamed) for an empty name and the name otherwise', () => {
    expect(timelineGameName('')).toBe('(unnamed)');
    expect(timelineGameName('Ace')).toBe('Ace');
  });
});
