import { describe, expect, it } from 'vitest';
import { TrainingLog } from '../src/training/log';

/** Plays one target: the tone ends at `end`, the player types `typed` at `end + latency`. */
function answer(log: TrainingLog, id: number, char: string, typed: string, end: number, latency: number): void {
  log.selectTarget(id, char);
  log.presentationEnded(id, end);
  log.recordAttempt(end + latency, typed, false);
}

describe('TrainingLog.recentMedianLatency', () => {
  it('is null before any correct answer', () => {
    const log = new TrainingLog();
    expect(log.recentMedianLatency(10)).toBeNull();
    answer(log, 1, 'K', 'M', 0, 0.5);
    expect(log.recentMedianLatency(10)).toBeNull();
  });

  it('ignores wrong answers and correct answers made before any tone ended', () => {
    const log = new TrainingLog();
    answer(log, 1, 'K', 'K', 0, 0.4);
    answer(log, 2, 'M', 'R', 10, 3);
    log.selectTarget(3, 'R');
    log.recordAttempt(20, 'R', false);
    expect(log.recentMedianLatency(10)).toBeCloseTo(0.4);
  });

  it('takes the median of the most recent correct answers only', () => {
    const log = new TrainingLog();
    // Older slow answers, then three fast ones.
    answer(log, 1, 'K', 'K', 0, 2.8);
    answer(log, 2, 'K', 'K', 10, 2.9);
    answer(log, 3, 'K', 'K', 20, 0.6);
    answer(log, 4, 'K', 'K', 30, 0.9);
    answer(log, 5, 'K', 'K', 40, 0.7);
    expect(log.recentMedianLatency(3)).toBeCloseTo(0.7);
    expect(log.recentMedianLatency(4)).toBeCloseTo(0.8);
  });
});
