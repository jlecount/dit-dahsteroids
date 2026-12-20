import { describe, expect, it } from 'vitest';
import {
  CHASE_SHARE,
  DRIFT_CROSS_SECONDS,
  DRIFT_HEIGHT_FRACTION,
  VISIT_GAP_SECONDS,
  nextVisitGap,
  planVisit,
} from '../src/render/newsVisits';
import { seeded } from '../src/rng';

describe('news visit constants', () => {
  it('match the parade spec', () => {
    expect(VISIT_GAP_SECONDS).toEqual([20, 40]);
    expect(CHASE_SHARE).toBeCloseTo(1 / 6, 12);
    expect(DRIFT_CROSS_SECONDS).toEqual([12, 18]);
    expect(DRIFT_HEIGHT_FRACTION).toEqual([0.1, 0.8]);
  });
});

describe('nextVisitGap', () => {
  it('stays within the visit gap range', () => {
    const rng = seeded(5);
    for (let i = 0; i < 2000; i++) {
      const gap = nextVisitGap(rng);
      expect(gap).toBeGreaterThanOrEqual(20);
      expect(gap).toBeLessThanOrEqual(40);
    }
  });
});

describe('planVisit', () => {
  it('chooses the chase when the first draw is under the chase share', () => {
    expect(planVisit(() => 0.1)).toEqual({ kind: 'chase' });
  });

  it('chooses a drift when the first draw is above the chase share', () => {
    expect(planVisit(() => 0.5).kind).toBe('drift');
  });

  it('chases about one visit in six', () => {
    const rng = seeded(21);
    let chases = 0;
    const N = 6000;
    for (let i = 0; i < N; i++) if (planVisit(rng).kind === 'chase') chases++;
    const share = chases / N;
    expect(share).toBeGreaterThan(0.13);
    expect(share).toBeLessThan(0.2);
  });

  it('never drifts the kitten, and keeps every drift field in range', () => {
    const rng = seeded(8);
    for (let i = 0; i < 4000; i++) {
      const visit = planVisit(rng);
      if (visit.kind !== 'drift') continue;
      expect(visit.sprite).not.toBe('kitten');
      expect([1, -1]).toContain(visit.dir);
      expect(visit.heightFraction).toBeGreaterThanOrEqual(0.1);
      expect(visit.heightFraction).toBeLessThanOrEqual(0.8);
      expect(visit.crossSeconds).toBeGreaterThanOrEqual(12);
      expect(visit.crossSeconds).toBeLessThanOrEqual(18);
    }
  });
});
