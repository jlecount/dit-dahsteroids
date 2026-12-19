import { describe, expect, it } from 'vitest';
import {
  almostThereMessage,
  almostThereTimeline,
  ALMOST_THERE_SECONDS,
} from '../src/render/almostThere';

describe('almostThereMessage', () => {
  it('counts down seconds for a time close', () => {
    expect(almostThereMessage({ kind: 'time', secondsLeft: 30 }, 'receive')).toEqual({
      headline: 'ALMOST THERE!',
      sentence: '30 more seconds to unlock the next letter',
    });
  });

  it('names the letter in learning and send modes', () => {
    const close = { kind: 'letter', char: 'M', moreRight: 2 } as const;
    for (const mode of ['learning', 'send'] as const) {
      expect(almostThereMessage(close, mode)).toEqual({
        headline: 'SO CLOSE!',
        sentence: 'Get 2 more M right to unlock the next letter',
      });
    }
  });

  it('never names the letter in receive mode', () => {
    const message = almostThereMessage({ kind: 'letter', char: 'M', moreRight: 2 }, 'receive');
    expect(message).toEqual({
      headline: 'SO CLOSE!',
      sentence: 'Get 2 more right to unlock the next letter',
    });
    expect(message.sentence).not.toMatch(/\bM\b/);
  });

  it('uses the singular count of one', () => {
    expect(almostThereMessage({ kind: 'letter', char: 'M', moreRight: 1 }, 'send').sentence).toBe(
      'Get 1 more M right to unlock the next letter',
    );
  });
});

describe('almostThereTimeline', () => {
  it('starts with the pop stage', () => {
    expect(almostThereTimeline(0)).toEqual({ stage: 'pop', progress: 0 });
    const mid = almostThereTimeline(0.45);
    expect(mid?.stage).toBe('pop');
    expect(mid?.progress).toBeCloseTo(0.5);
  });

  it('moves through glide, hold and fade at the stage boundaries', () => {
    expect(almostThereTimeline(0.9)).toEqual({ stage: 'glide', progress: 0 });
    expect(almostThereTimeline(1.3)).toEqual({ stage: 'hold', progress: 0 });
    expect(almostThereTimeline(5.6)).toEqual({ stage: 'fade', progress: 0 });
  });

  it('ends at the total duration and is null outside the timeline', () => {
    expect(ALMOST_THERE_SECONDS).toBe(6.1);
    expect(almostThereTimeline(6.1)).toBeNull();
    expect(almostThereTimeline(-0.1)).toBeNull();
    expect(almostThereTimeline(7)).toBeNull();
  });
});
