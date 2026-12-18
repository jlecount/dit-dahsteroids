import { describe, expect, it } from 'vitest';
import {
  barsSvg, bucketTicks, bucketTitleText, bucketTotals, lineChartAxisMax, lineChartSvg, niceAxisMax, sessionBarSvg,
  stackedBarsSvg, timelineGameName, zeroFilledBuckets,
} from '../src/admin/charts';
import type { LiveTimelineGame, StatsBucket } from '../src/admin/statsTypes';

const LA = 'America/Los_Angeles';
const HOUR_MS = 3_600_000;

const countRects = (svg: string) => (svg.match(/<rect /g) ?? []).length;

/** `count` buckets ending at `lastStart`, each `stepMs` apart. */
const evenlySpacedBuckets = (lastStart: number, count: number, stepMs: number): StatsBucket[] =>
  Array.from({ length: count }, (_, i) => ({ start: lastStart - (count - 1 - i) * stepMs }));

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
  // The last 1d bucket starts at 10 PM PST on Dec 16.
  const LAST_HOURLY_1D = Date.parse('2026-12-17T06:00:00Z');
  // The last 3d bucket starts at 1 PM PST on Dec 16.
  const LAST_3H_3D = Date.parse('2026-12-16T21:00:00Z');
  // The last day bucket starts at local midnight PST on Dec 16.
  const LAST_DAY = Date.parse('2026-12-16T08:00:00Z');

  it('1d: every 4 hours back from the last, as the local hour', () => {
    const ticks = bucketTicks('1d', evenlySpacedBuckets(LAST_HOURLY_1D, 24, HOUR_MS), LA);
    expect(ticks.map((t) => t.index)).toEqual([3, 7, 11, 15, 19, 23]);
    expect(ticks[0].label).toBe('2 AM');
    expect(ticks.at(-1)!.label).toBe('10 PM');
  });

  it('1d: reads the hour in the given zone', () => {
    const ticks = bucketTicks('1d', evenlySpacedBuckets(LAST_HOURLY_1D, 24, HOUR_MS), 'UTC');
    expect(ticks.at(-1)!.label).toBe('6 AM');
  });

  it('3d: once per day back from the last block, as local Mon D hour', () => {
    const ticks = bucketTicks('3d', evenlySpacedBuckets(LAST_3H_3D, 24, 3 * HOUR_MS), LA);
    expect(ticks).toEqual([
      { index: 7, label: 'Dec 14 1 PM' }, { index: 15, label: 'Dec 15 1 PM' }, { index: 23, label: 'Dec 16 1 PM' },
    ]);
  });

  it.each([['7d', 7, 7], ['30d', 30, 5], ['90d', 90, 7]] as const)('%s: %i days give %i ticks ending on the last day', (range, days, tickCount) => {
    const ticks = bucketTicks(range, evenlySpacedBuckets(LAST_DAY, days, 24 * HOUR_MS), LA);
    expect(ticks).toHaveLength(tickCount);
    expect(ticks.at(-1)).toEqual({ index: days - 1, label: 'Dec 16' });
  });

  it('returns no ticks for no buckets', () => {
    expect(bucketTicks('7d', [], LA)).toEqual([]);
  });
});

describe('bucketTitleText', () => {
  it('names the local month, day and hour for 1d and 3d', () => {
    expect(bucketTitleText('1d', Date.parse('2026-12-17T06:00:00Z'), LA)).toBe('Dec 16 10 PM');
    expect(bucketTitleText('3d', Date.parse('2026-12-16T21:00:00Z'), LA)).toBe('Dec 16 1 PM');
  });

  it('names the local month and day for longer ranges', () => {
    expect(bucketTitleText('30d', Date.parse('2026-12-16T08:00:00Z'), LA)).toBe('Dec 16');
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

describe('chart scale', () => {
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

describe('sessionBarSvg', () => {
  const START = Date.parse('2026-12-18T20:00:00Z');
  const END = START + 3_600_000;
  const at = (minutes: number) => START + minutes * 60_000;

  const game = (overrides: Partial<LiveTimelineGame>): LiveTimelineGame => ({
    gameId: 'game-1',
    name: 'Ace',
    status: 'playing',
    playedAt: START,
    lastChunkAt: END,
    pausedSince: null,
    abandonedAt: null,
    segments: [],
    ...overrides,
  });

  it('is a labelled session bar in a 600 by 18 view', () => {
    const svg = sessionBarSvg(game({}), START, END, LA);
    expect(svg).toContain('<svg class="session-bar" viewBox="0 0 600 18" preserveAspectRatio="none" role="img" aria-label="Ace">');
  });

  it('places a running segment by time and colors it running while live', () => {
    const svg = sessionBarSvg(game({
      status: 'playing',
      segments: [{ from: at(30), to: END, paused: false }],
    }), START, END, LA);
    expect(svg).toContain('<rect x="300.00" y="0" width="300.00" height="18" fill="var(--running)"><title>running 12:30 PM–now</title></rect>');
  });

  it('titles a closed running segment with both clock times', () => {
    const svg = sessionBarSvg(game({
      status: 'playing',
      segments: [{ from: at(12), to: at(20), paused: false }],
    }), START, END, LA);
    expect(svg).toContain('<title>running 12:12 PM–12:20 PM</title>');
  });

  it('colors the same running segment as ended once the game has ended', () => {
    const svg = sessionBarSvg(game({
      status: 'finished',
      segments: [{ from: at(30), to: END, paused: false }],
      lastChunkAt: END,
    }), START, END, LA);
    expect(svg).toContain('fill="var(--ended-bar)"');
    expect(svg).not.toContain('fill="var(--running)"');
  });

  it('hatches paused segments and titles them up to now', () => {
    const svg = sessionBarSvg(game({
      status: 'paused',
      pausedSince: at(12),
      segments: [{ from: at(12), to: END, paused: true }],
    }), START, END, LA);
    expect(svg).toContain('fill="url(#paused-hatch)"');
    expect(svg).toContain('<title>paused 12:12 PM–now</title>');
  });

  it('titles a closed paused segment with both clock times', () => {
    const svg = sessionBarSvg(game({
      status: 'paused',
      pausedSince: at(12),
      segments: [{ from: at(12), to: at(20), paused: true }],
    }), START, END, LA);
    expect(svg).toContain('<title>paused 12:12 PM–12:20 PM</title>');
  });

  it('keeps a finished tick at the last chunk inside the right edge', () => {
    const svg = sessionBarSvg(game({ status: 'finished', lastChunkAt: END }), START, END, LA);
    expect(svg).toContain('<rect x="597.00" y="0" width="3.00" height="18" fill="var(--finished)">');
  });

  it('keeps a one-chunk segment at the window end inside the right edge', () => {
    const svg = sessionBarSvg(game({
      status: 'playing',
      segments: [{ from: END, to: END, paused: false }],
    }), START, END, LA);
    expect(svg).toContain('<rect x="598.00" y="0" width="2.00" height="18" fill="var(--running)">');
  });

  it('gives a one-chunk segment the minimum width', () => {
    const svg = sessionBarSvg(game({
      status: 'playing',
      segments: [{ from: at(10), to: at(10), paused: false }],
    }), START, END, LA);
    expect(svg).toContain('width="2.00"');
  });

  it('caps a finished game with a tick at its last chunk', () => {
    const svg = sessionBarSvg(game({ status: 'finished', lastChunkAt: at(14) }), START, END, LA);
    expect(svg).toContain('<rect x="140.00" y="0" width="3.00" height="18" fill="var(--finished)"><title>finished 12:14 PM</title></rect>');
  });

  it('caps a quit game with a tick at its last chunk', () => {
    const svg = sessionBarSvg(game({ status: 'quit', lastChunkAt: at(43) }), START, END, LA);
    expect(svg).toContain('<title>quit 12:43 PM</title>');
    expect(svg).toContain('fill="var(--quit)"');
  });

  it('draws a dashed abandoned tail from the last chunk to abandonedAt', () => {
    const svg = sessionBarSvg(game({
      status: 'abandoned',
      lastChunkAt: at(9),
      abandonedAt: at(19),
    }), START, END, LA);
    expect(svg).toContain(
      '<line x1="90.00" y1="9" x2="190.00" y2="9" stroke="var(--abandoned)" stroke-dasharray="3 3">'
      + '<title>no chunk since 12:09 PM — abandoned</title></line>',
    );
  });

  it('draws no end cap for playing, paused or silent games', () => {
    for (const status of ['playing', 'paused', 'silent'] as const) {
      const svg = sessionBarSvg(game({ status, pausedSince: status === 'paused' ? at(5) : null }), START, END, LA);
      expect(svg).not.toContain('stroke-dasharray');
      expect(svg).not.toContain('var(--finished)');
      expect(svg).not.toContain('var(--quit)');
    }
  });

  it('draws a gridline every 15 minutes and a now line at the right edge', () => {
    const svg = sessionBarSvg(game({}), START, END, LA);
    expect(svg.match(/class="grid"/g)).toHaveLength(4);
    expect(svg).toContain('<line class="grid" x1="0.00" y1="0" x2="0.00" y2="18"/>');
    expect(svg).toContain('<line class="grid" x1="150.00" y1="0" x2="150.00" y2="18"/>');
    expect(svg).toContain('<line class="grid" x1="300.00" y1="0" x2="300.00" y2="18"/>');
    expect(svg).toContain('<line class="grid" x1="450.00" y1="0" x2="450.00" y2="18"/>');
    expect(svg.match(/class="nowline"/g)).toHaveLength(1);
    expect(svg).toContain('<line class="nowline" x1="600.00" y1="0" x2="600.00" y2="18"/>');
  });

  it('draws the now line after the segments and end marker', () => {
    const svg = sessionBarSvg(game({ status: 'finished', lastChunkAt: at(14) }), START, END, LA);
    expect(svg.indexOf('class="nowline"')).toBeGreaterThan(svg.lastIndexOf('<rect'));
  });

  it('escapes the accessible name', () => {
    const svg = sessionBarSvg(game({ name: '<b>' }), START, END, LA);
    expect(svg).toContain('aria-label="&lt;b&gt;"');
    expect(svg).not.toContain('<b>');
  });

  it('names an unnamed game as (unnamed)', () => {
    const svg = sessionBarSvg(game({ name: '' }), START, END, LA);
    expect(svg).toContain('aria-label="(unnamed)"');
  });

  it('rejects a window that does not advance in time', () => {
    expect(() => sessionBarSvg(game({}), END, START, LA)).toThrow();
    expect(() => sessionBarSvg(game({}), START, START, LA)).toThrow();
  });
});

describe('timelineGameName', () => {
  it('shows (unnamed) for an empty name and the name otherwise', () => {
    expect(timelineGameName('')).toBe('(unnamed)');
    expect(timelineGameName('Ace')).toBe('Ace');
  });
});
