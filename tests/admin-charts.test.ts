import { describe, expect, it } from 'vitest';
import { barsSvg, stackedBarsSvg, zeroFilledBuckets } from '../src/admin/charts';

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
