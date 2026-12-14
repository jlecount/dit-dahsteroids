import { describe, expect, it } from 'vitest';
import { PAGES, charDelay, introStartPage, parseMarkup } from '../src/ui/intro';

describe('intro', () => {
  it('has the scripted dialog in order', () => {
    expect(PAGES[0]!.lines.map((l) => l.who)).toEqual(['CAPT', 'ENG', 'CAPT', 'ENG', 'CAPT', 'PILOT']);
    expect(PAGES[0]!.lines.some((l) => /astroid/i.test(l.text))).toBe(false);
  });
  it('pauses longer on punctuation', () => {
    expect(charDelay('a')).toBeLessThan(charDelay(','));
    expect(charDelay(',')).toBeLessThan(charDelay('.'));
  });
  it('parses *emphasis* into segments', () => {
    expect(parseMarkup('*RIGHT* now?')).toEqual([{ text: 'RIGHT', em: true }, { text: ' now?', em: false }]);
    expect(parseMarkup('plain')).toEqual([{ text: 'plain', em: false }]);
  });
});

describe('intro start page', () => {
  it('maps the query string to a page', () => {
    expect(introStartPage('', PAGES)).toBe(0);
    expect(introStartPage('?intro=console', PAGES)).toBe(PAGES.length - 1);
    expect(introStartPage('?intro=2', PAGES)).toBe(1);
    expect(introStartPage('?intro=99', PAGES)).toBe(PAGES.length - 1);
    expect(introStartPage('?intro=junk', PAGES)).toBe(0);
  });
});

describe('intro swarm', () => {
  it('never lets a rock into the ship zone', async () => {
    const { makeRocks, stepRocks, dangerLimit } = await import('../src/ui/introScene');
    const { seeded } = await import('../src/rng');
    const h = 360;
    const rocks = makeRocks(seeded(7), 70, h);
    for (let n = 0; n < 2000; n++) {
      stepRocks(rocks, 1 / 30, h);
      for (const k of rocks) expect(k.y + k.r).toBeLessThanOrEqual(dangerLimit(h) + 1e-6);
    }
  });
});
