import type { CwAudio } from '../cw/audio';
import { render } from '../cw/encoder';
import type { Cue } from './introConsole';
import { POWER_SECONDS } from './introConsole';

/** Synthesized sound for the console scene: spin-up whine, relay clicks, status blips and the CW "READY". */
export class IntroAudio {
  private readonly ctx: AudioContext;
  private readonly out: AudioNode;
  private readonly sink: ReturnType<CwAudio['createSink']>;
  private readonly fx: boolean;
  private bed: { stop(): void } | null = null;
  private noise: AudioBuffer | null = null;

  constructor(private readonly audio: CwAudio) {
    const rig = audio.rig();
    this.ctx = rig.ctx;
    this.out = rig.out;
    this.sink = audio.createSink();
    this.fx = audio.sfxEnabled;
  }

  private noiseBuf(): AudioBuffer {
    if (!this.noise) {
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    return this.noise;
  }

  /** Begin the power-up bed: a rising hum and whine that peak as the power comes up. */
  startBed(): void {
    if (!this.fx || this.bed) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const end = t + POWER_SECONDS;
    const master = ctx.createGain();
    master.gain.value = 1;
    master.connect(this.out);

    const hum = ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(45, t);
    hum.frequency.exponentialRampToValueAtTime(110, end);
    const humLp = ctx.createBiquadFilter();
    humLp.type = 'lowpass';
    humLp.frequency.setValueAtTime(120, t);
    humLp.frequency.exponentialRampToValueAtTime(700, end);
    const humG = ctx.createGain();
    humG.gain.setValueAtTime(0.0001, t);
    humG.gain.exponentialRampToValueAtTime(0.22, end);
    hum.connect(humLp).connect(humG).connect(master);

    const whine = ctx.createOscillator();
    whine.type = 'sine';
    whine.frequency.setValueAtTime(140, t + 0.5);
    whine.frequency.exponentialRampToValueAtTime(1800, end);
    const whineG = ctx.createGain();
    whineG.gain.setValueAtTime(0.0001, t);
    whineG.gain.exponentialRampToValueAtTime(0.1, end);
    whine.connect(whineG).connect(master);

    // Gyrotron warble that enters about halfway.
    const warble = ctx.createOscillator();
    warble.type = 'triangle';
    warble.frequency.setValueAtTime(300, t + 8);
    warble.frequency.exponentialRampToValueAtTime(2400, end);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 9;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 40;
    lfo.connect(lfoG).connect(warble.frequency);
    const warbleG = ctx.createGain();
    warbleG.gain.setValueAtTime(0.0001, t + 5);
    warbleG.gain.exponentialRampToValueAtTime(0.06, end);
    warble.connect(warbleG).connect(master);

    const nodes = [hum, whine, warble, lfo];
    nodes.forEach((n) => n.start(t));
    this.bed = {
      stop: () => {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0, now, 0.15);
        nodes.forEach((n) => n.stop(now + 1));
      },
    };
    // Settle to a quiet idle once fully powered, so the READY beeps sit on top of a steady hum.
    master.gain.setValueAtTime(1, end);
    master.gain.linearRampToValueAtTime(0.35, end + 2);
  }

  stop(): void {
    this.bed?.stop();
    this.bed = null;
    this.sink.cancel();
  }

  private click(gain = 0.5): void {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    src.connect(hp).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.06);
  }

  private beep(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number): void {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  cue(kind: Cue): void {
    if (kind === 'ready') {
      // R-E-A-D-Y, quick, on the master bus like every other CW in the game.
      const r = render('READY', { wpm: 32 });
      const t0 = this.audio.now() + 0.05;
      for (const seg of r.tones) this.sink.tone(t0 + seg.start, seg.duration, 720);
      return;
    }
    if (!this.fx) return;
    switch (kind) {
      case 'click':
        this.click(0.6);
        break;
      case 'thunk':
        this.beep(70, 0.5, 'sine', 0.9, 30);
        this.click(0.4);
        break;
      case 'tube':
        this.click(0.5);
        this.beep(1500, 0.25, 'sine', 0.25, 600);
        this.beep(60, 0.3, 'sine', 0.5, 35);
        break;
      case 'lock':
        this.beep(1800, 0.05, 'square', 0.12);
        break;
      case 'blip':
        this.beep(880, 0.07, 'square', 0.14);
        break;
    }
  }
}
