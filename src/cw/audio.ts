import type { Clock, ToneSink } from './transmitter';

const RAMP_SECONDS = 0.005;
const CURVE_POINTS = 24;

/** Half-cosine edge shape, 0 → 1, which keeps key clicks out of the sidetone. */
const RISE = Float32Array.from({ length: CURVE_POINTS }, (_, i) =>
  0.5 - 0.5 * Math.cos((Math.PI * i) / (CURVE_POINTS - 1)),
);
const FALL = Float32Array.from(RISE).reverse();

export type SfxKind = 'explode' | 'wrong' | 'shipLost' | 'pulse';

/** Owns the AudioContext and master volume; hands out independent tone sinks. */
export class CwAudio implements Clock {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly sfxBus: GainNode;
  private noise: AudioBuffer | null = null;
  sfxEnabled = true;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.6;
    this.sfxBus.connect(this.master);
  }

  setSfx(enabled: boolean, volume: number): void {
    this.sfxEnabled = enabled;
    this.sfxBus.gain.value = Math.min(1, Math.max(0, volume));
  }

  private noiseBuffer(): AudioBuffer {
    if (!this.noise) {
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    return this.noise;
  }

  /**
   * Effects are low-passed and kept below the sidetone range so they colour the
   * moment without masking the Morse. Fire-and-forget; independent of the CW sinks.
   */
  sfx(kind: SfxKind): void {
    if (!this.sfxEnabled || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (kind === 'pulse') {
      // Short descending zap, quiet and brief so the answer's feedback follows cleanly.
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1100, t);
      o.frequency.exponentialRampToValueAtTime(220, t + 0.12);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0, t);
      pg.gain.linearRampToValueAtTime(0.35, t + 0.005);
      pg.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      o.connect(pg).connect(this.sfxBus);
      o.start(t);
      o.stop(t + 0.15);
      return;
    }
    const big = kind === 'shipLost';
    const dur = kind === 'wrong' ? 0.18 : big ? 1.3 : 0.75;
    const peak = kind === 'wrong' ? 0.5 : big ? 1 : 0.8;
    const vary = 0.9 + Math.random() * 0.2;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const f0 = kind === 'wrong' ? 1400 : big ? 1500 : 2200;
    filter.frequency.setValueAtTime(f0 * vary, t);
    filter.frequency.exponentialRampToValueAtTime(kind === 'wrong' ? 300 : 90, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);

    // Low thump under the noise.
    const osc = ctx.createOscillator();
    osc.type = kind === 'wrong' ? 'square' : 'sine';
    const o0 = kind === 'wrong' ? 150 : big ? 80 : 110;
    osc.frequency.setValueAtTime(o0 * vary, t);
    osc.frequency.exponentialRampToValueAtTime(kind === 'wrong' ? 70 : 28, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(kind === 'wrong' ? 0.2 : 0.9, t + 0.01);
    og.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(og).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** For synthesized effects outside the game (the intro): the audio context and the effects bus. */
  rig(): { ctx: AudioContext; out: AudioNode } {
    return { ctx: this.ctx, out: this.sfxBus };
  }

  now(): number {
    return this.ctx.currentTime;
  }

  /** Must be called from a user gesture. */
  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  /** Freeze all sound (tones, effects, tails) until `resume()`; used while paused or in a menu. */
  async suspend(): Promise<void> {
    if (this.ctx.state === 'running') await this.ctx.suspend();
  }

  setVolume(v: number): void {
    this.master.gain.value = Math.min(1, Math.max(0, v));
  }

  /** A live, hand-keyed sidetone: `on` opens the tone, `off` closes it, both with a short edge to avoid clicks. */
  createKeyTone(): { on(frequency: number): void; off(): void } {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    let osc: OscillatorNode | null = null;
    return {
      on(frequency) {
        if (!osc) {
          osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.connect(gain);
          osc.start();
        }
        osc.frequency.value = frequency;
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setTargetAtTime(1, ctx.currentTime, RAMP_SECONDS / 3);
      },
      off() {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setTargetAtTime(0, ctx.currentTime, RAMP_SECONDS / 3);
      },
    };
  }

  createSink(): ToneSink {
    /** `envelope` carries the keying curves; `release` has no curves, so a cancel can always fade it. */
    const live = new Set<{ osc: OscillatorNode; release: GainNode; end: number }>();
    const ctx = this.ctx;
    const out = this.master;

    return {
      tone(start, duration, frequency) {
        const ramp = Math.min(RAMP_SECONDS, duration / 2);
        const osc = ctx.createOscillator();
        const envelope = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = frequency;
        envelope.gain.setValueAtTime(0, 0);
        envelope.gain.setValueCurveAtTime(RISE, start, ramp);
        envelope.gain.setValueAtTime(1, start + ramp);
        envelope.gain.setValueCurveAtTime(FALL, start + duration - ramp, ramp);
        envelope.gain.setValueAtTime(0, start + duration);
        const release = ctx.createGain();
        osc.connect(envelope).connect(release).connect(out);
        const entry = { osc, release, end: start + duration };
        live.add(entry);
        osc.onended = () => {
          live.delete(entry);
          osc.disconnect();
          envelope.disconnect();
          release.disconnect();
        };
        osc.start(start);
        osc.stop(start + duration + 0.02);
      },
      cancel() {
        const now = ctx.currentTime;
        for (const e of live) {
          // Short fade from wherever the envelope is, then stop.
          e.release.gain.setTargetAtTime(0, now, 0.004);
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
