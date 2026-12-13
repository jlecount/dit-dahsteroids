import { describe, expect, it } from 'vitest';
import { schedulePlays, MIN_GAP } from '../src/game/bonusSchedule';
import { seeded } from '../src/rng';

describe('bonus schedule', () => {
  it('averages 2.3 plays, always 2 or 3', () => {
    const rng = seeded(7);
    let total = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const p = schedulePlays(rng, 9, 0.8);
      expect([2, 3]).toContain(p.length);
      total += p.length;
    }
    expect(total / N).toBeCloseTo(2.3, 1);
  });
  it('keeps >= 1s after each play and finishes before exit', () => {
    const rng = seeded(3);
    for (let i = 0; i < 5000; i++) {
      const d = 1.2;
      const p = schedulePlays(rng, 9, d);
      expect(p[0]).toBeGreaterThanOrEqual(0);
      expect(p[p.length - 1] + d).toBeLessThanOrEqual(9 + 1e-9);
      for (let j = 1; j < p.length; j++) expect(p[j] - (p[j - 1] + d)).toBeGreaterThanOrEqual(MIN_GAP - 1e-9);
    }
  });
});
