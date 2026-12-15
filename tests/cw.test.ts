import { describe, expect, it } from 'vitest';
import { decodePattern, patternFor } from '../src/cw/alphabet';
import { ditSeconds, render } from '../src/cw/encoder';
import type { Clock, ToneSink } from '../src/cw/transmitter';
import { Transmitter } from '../src/cw/transmitter';

class Rec implements ToneSink {
  tones: { start: number; duration: number }[] = [];
  cancels = 0;
  tone(start: number, duration: number) { this.tones.push({ start, duration }); }
  cancel() { this.cancels++; this.tones = []; }
}

describe('encoder', () => {
  it('uses 1200/wpm ms dits', () => {
    expect(ditSeconds(20)).toBeCloseTo(0.06);
  });
  it('lays out K (-.-) with standard gaps', () => {
    const r = render('K', { wpm: 20 });
    const u = 0.06;
    expect(r.tones.map((t) => t.duration / u)).toEqual([3, 1, 3]);
    expect(r.tones[1]!.start / u).toBeCloseTo(4);
    expect(r.duration / u).toBeCloseTo(9);
  });
  it('separates characters by 3 units plus extra', () => {
    const u = 0.06;
    const r = render('EE', { wpm: 20, extraCharUnits: 2 });
    expect(r.tones[1]!.start / u).toBeCloseTo(1 + 5);
  });
  it('round-trips the table', () => {
    for (const ch of 'AZ09?') expect(decodePattern(patternFor(ch)!)).toBe(ch);
  });
});

describe('Transmitter', () => {
  it('repeats with a gap and cancels', () => {
    const sink = new Rec();
    const clock = { t: 0, now() { return this.t; } } satisfies Clock & { t: number };
    const tx = new Transmitter(sink, clock);
    const ends: number[] = [];
    tx.start('E', { wpm: 20, frequency: 600, repeatGap: 1, maxPresentations: 0, onComplete: (i) => ends.push(i.end) });
    expect(sink.tones).toHaveLength(1);
    clock.t = 0.07;
    tx.update();
    expect(ends).toEqual([0.06]);
    expect(sink.tones).toHaveLength(2);
    expect(sink.tones[1]!.start).toBeCloseTo(1.06);
    tx.cancel();
    expect(sink.cancels).toBe(1);
    expect(tx.active).toBe(false);
  });

  it('reports each presentation once, when the clock reaches its start', () => {
    const clock = { t: 0, now() { return this.t; } } satisfies Clock & { t: number };
    const tx = new Transmitter(new Rec(), clock);
    const starts: { start: number; count: number }[] = [];
    tx.start('E', { wpm: 20, frequency: 600, repeatGap: 1, maxPresentations: 0, delay: 0.2, onStart: (s) => starts.push(s) });
    clock.t = 0.1;
    tx.update();
    expect(starts).toEqual([]); // scheduled, not sounding yet
    clock.t = 0.2;
    tx.update();
    clock.t = 0.25;
    tx.update();
    expect(starts).toEqual([{ start: 0.2, count: 1 }]); // once, not on every update
    clock.t = 0.27; // first presentation ends at 0.26; the next starts at 1.26
    tx.update();
    clock.t = 1.3;
    tx.update();
    expect(starts).toHaveLength(2);
    expect(starts[1]!.start).toBeCloseTo(1.26);
    expect(starts[1]!.count).toBe(2);
  });

  it('never reports a presentation cancelled before it sounds', () => {
    const clock = { t: 0, now() { return this.t; } } satisfies Clock & { t: number };
    const tx = new Transmitter(new Rec(), clock);
    const starts: number[] = [];
    tx.start('E', { wpm: 20, frequency: 600, repeatGap: 1, maxPresentations: 0, delay: 0.2, onStart: (s) => starts.push(s.start) });
    clock.t = 0.1;
    tx.update();
    tx.cancel(); // the target changed within the select delay
    clock.t = 0.5;
    tx.update();
    expect(starts).toEqual([]);
  });

  it('reports the start before the end when one update passes both', () => {
    const clock = { t: 0, now() { return this.t; } } satisfies Clock & { t: number };
    const tx = new Transmitter(new Rec(), clock);
    const seen: string[] = [];
    tx.start('E', {
      wpm: 20, frequency: 600, repeatGap: 1, maxPresentations: 1,
      onStart: () => seen.push('start'), onComplete: () => seen.push('end'),
    });
    clock.t = 0.5; // a long frame: past both the start (0) and the end (0.06)
    tx.update();
    expect(seen).toEqual(['start', 'end']);
  });
});
