import { afterEach, describe, expect, it } from 'vitest';
import { CwAudio } from '../src/cw/audio';

/**
 * A fake AudioParam that enforces the Web Audio rule Firefox enforces:
 * an automation event may not start inside a value curve that is still scheduled.
 * `cancelScheduledValues(t)` removes only events whose start time is >= t.
 */
class FakeParam {
  value = 1;
  private curves: { start: number; end: number }[] = [];
  private events: number[] = [];
  private assertFree(t: number): void {
    if (this.curves.some((c) => t > c.start && t < c.end)) {
      throw new Error("Can't add events during a curve event");
    }
  }
  setValueAtTime(_v: number, t: number): void {
    this.assertFree(t);
    this.events.push(t);
  }
  setValueCurveAtTime(_v: Float32Array, t: number, d: number): void {
    this.assertFree(t);
    this.curves.push({ start: t, end: t + d });
  }
  setTargetAtTime(_v: number, t: number): void {
    this.assertFree(t);
    this.events.push(t);
  }
  cancelScheduledValues(t: number): void {
    this.curves = this.curves.filter((c) => c.start < t);
    this.events = this.events.filter((e) => e < t);
  }
}

class FakeNode {
  connect<T>(n: T): T {
    return n;
  }
  disconnect(): void {}
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeOscillator extends FakeNode {
  type = 'sine';
  frequency = new FakeParam();
  onended: (() => void) | null = null;
  start(): void {}
  stop(): void {}
}

class FakeAudioContext {
  currentTime = 0;
  state = 'running';
  destination = new FakeNode();
  createGain(): FakeGain {
    return new FakeGain();
  }
  createOscillator(): FakeOscillator {
    return new FakeOscillator();
  }
}

const g = globalThis as unknown as { AudioContext?: unknown };
const original = g.AudioContext;
afterEach(() => {
  g.AudioContext = original;
});

describe('CwAudio tone sink', () => {
  it('cancels a tone while its rising edge is still sounding', () => {
    let ctx!: FakeAudioContext;
    g.AudioContext = class extends FakeAudioContext {
      constructor() {
        super();
        ctx = this;
      }
    };
    const sink = new CwAudio().createSink();
    sink.tone(1, 0.1, 600);
    ctx.currentTime = 1.002; // inside the 5 ms rise curve
    expect(() => sink.cancel()).not.toThrow();
  });

  it('cancels a tone while its falling edge is still sounding', () => {
    let ctx!: FakeAudioContext;
    g.AudioContext = class extends FakeAudioContext {
      constructor() {
        super();
        ctx = this;
      }
    };
    const sink = new CwAudio().createSink();
    sink.tone(1, 0.1, 600);
    ctx.currentTime = 1.098; // inside the 5 ms fall curve
    expect(() => sink.cancel()).not.toThrow();
  });
});
