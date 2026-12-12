import type { Clock, ToneSink } from './transmitter';

const RAMP_SECONDS = 0.005;
const CURVE_POINTS = 24;

/** Half-cosine edge shape, 0 → 1, which keeps key clicks out of the sidetone. */
const RISE = Float32Array.from({ length: CURVE_POINTS }, (_, i) =>
  0.5 - 0.5 * Math.cos((Math.PI * i) / (CURVE_POINTS - 1)),
);
const FALL = Float32Array.from(RISE).reverse();

/** Owns the AudioContext and master volume; hands out independent tone sinks. */
export class CwAudio implements Clock {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
  }

  now(): number {
    return this.ctx.currentTime;
  }

  /** Must be called from a user gesture. */
  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  setVolume(v: number): void {
    this.master.gain.value = Math.min(1, Math.max(0, v));
  }

  createSink(): ToneSink {
    const live = new Set<{ osc: OscillatorNode; gain: GainNode; end: number }>();
    const ctx = this.ctx;
    const out = this.master;

    return {
      tone(start, duration, frequency) {
        const ramp = Math.min(RAMP_SECONDS, duration / 2);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0, 0);
        gain.gain.setValueCurveAtTime(RISE, start, ramp);
        gain.gain.setValueAtTime(1, start + ramp);
        gain.gain.setValueCurveAtTime(FALL, start + duration - ramp, ramp);
        gain.gain.setValueAtTime(0, start + duration);
        osc.connect(gain).connect(out);
        const entry = { osc, gain, end: start + duration };
        live.add(entry);
        osc.onended = () => {
          live.delete(entry);
          osc.disconnect();
          gain.disconnect();
        };
        osc.start(start);
        osc.stop(start + duration + 0.02);
      },
      cancel() {
        const now = ctx.currentTime;
        for (const e of live) {
          e.gain.gain.cancelScheduledValues(now);
          // Short fade from wherever we are, then stop.
          e.gain.gain.setTargetAtTime(0, now, 0.004);
          try {
            e.osc.stop(now + 0.03);
          } catch {
            /* already stopped */
          }
        }
        live.clear();
      },
    };
  }
}
