import { describe, expect, it } from 'vitest';
import { barsSvg, stackedBarsSvg } from '../src/admin/charts';

const countRects = (svg: string) => (svg.match(/<rect /g) ?? []).length;

describe('stackedBarsSvg', () => {
  it('draws one rect per non-zero value with a title', () => {
    const svg = stackedBarsSvg(['2026-12-14', '2026-12-15'], [
      { label: 'finished', values: [1, 0], colorVar: 'finished' },
      { label: 'quit', values: [2, 3], colorVar: 'quit' },
    ]);
    expect(svg).toMatch(/^<svg/);
    expect(countRects(svg)).toBe(3);
    expect(svg).toContain('<title>finished 2026-12-14: 1</title>');
    expect(svg).toContain('<title>quit 2026-12-15: 3</title>');
  });

  it('draws an empty chart for all-zero data', () => {
    const svg = stackedBarsSvg(['2026-12-14'], [{ label: 'finished', values: [0], colorVar: 'finished' }]);
    expect(countRects(svg)).toBe(0);
    expect(svg).toMatch(/^<svg/);
  });

  it('escapes labels and days', () => {
    const svg = stackedBarsSvg(['<d>'], [{ label: '<x>', values: [1], colorVar: 'a' }]);
    expect(svg).toContain('&lt;x&gt; &lt;d&gt;: 1');
    expect(svg).not.toContain('<x>');
  });
});

describe('barsSvg', () => {
  it('escapes labels', () => {
    const svg = barsSvg(['<x>'], [4], 'ips');
    expect(svg).toContain('&lt;x&gt;: 4');
    expect(svg).not.toContain('<x>');
  });

  it('fills bars with the given color variable', () => {
    const svg = barsSvg(['a'], [4], 'ips');
    expect(svg).toContain('fill="var(--ips)"');
  });
});
