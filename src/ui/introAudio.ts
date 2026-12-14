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

    // Rocket rumble: a low roar of noise with a ragged, fast flutter, plus a gritty mid-band hiss on top.
    // Both swell with the power and start early enough to feel the build.
    const roar = ctx.createBufferSource();
    roar.buffer = this.noiseBuf();
    roar.loop = true;
    const roarLp = ctx.createBiquadFilter();
    roarLp.type = 'lowpass';
    roarLp.Q.value = 1.2;
    roarLp.frequency.setValueAtTime(160, t + 3);
    roarLp.frequency.exponentialRampToValueAtTime(640, end);
    const flutter = ctx.createGain();
    flutter.gain.value = 0.65;
    const flutterLfo = ctx.createOscillator();
    flutterLfo.type = 'sawtooth';
    flutterLfo.frequency.value = 23;
    const flutterDepth = ctx.createGain();
    flutterDepth.gain.value = 0.5;
    flutterLfo.connect(flutterDepth).connect(flutter.gain);
    const roarG = ctx.createGain();
    roarG.gain.setValueAtTime(0.0001, t + 3);
    roarG.gain.exponentialRampToValueAtTime(0.8, end);
    roar.connect(roarLp).connect(flutter).connect(roarG).connect(master);

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noiseBuf();
    hiss.loop = true;
    const hissBp = ctx.createBiquadFilter();
    hissBp.type = 'bandpass';
    hissBp.Q.value = 0.9;
    hissBp.frequency.setValueAtTime(500, t + 7);
    hissBp.frequency.exponentialRampToValueAtTime(2000, end);
    const hissG = ctx.createGain();
    hissG.gain.setValueAtTime(0.0001, t + 7);
    hissG.gain.exponentialRampToValueAtTime(0.11, end);
    hiss.connect(hissBp).connect(hissG).connect(master);

    // Growl: a saw-wave sub pushed through a soft clipper, with a slow gnarly tremolo, so it snarls instead of hums.
    const growl = ctx.createOscillator();
    growl.type = 'sawtooth';
    growl.frequency.setValueAtTime(34, t + 2);
    growl.frequency.exponentialRampToValueAtTime(78, end);
    const drive = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / (curve.length - 1)) * 2 - 1) * 5);
    drive.curve = curve;
    const growlLp = ctx.createBiquadFilter();
    growlLp.type = 'lowpass';
    growlLp.frequency.setValueAtTime(180, t + 2);
    growlLp.frequency.exponentialRampToValueAtTime(900, end);
    const growlAm = ctx.createGain();
    growlAm.gain.value = 0.6;
    const growlLfo = ctx.createOscillator();
    growlLfo.type = 'square';
    growlLfo.frequency.value = 31;
    const growlLfoG = ctx.createGain();
    growlLfoG.gain.value = 0.3;
    growlLfo.connect(growlLfoG).connect(growlAm.gain);
    const growlG = ctx.createGain();
    growlG.gain.setValueAtTime(0.0001, t + 2);
    growlG.gain.exponentialRampToValueAtTime(0.3, end);
    growl.connect(drive).connect(growlLp).connect(growlAm).connect(growlG).connect(master);

    const nodes: AudioScheduledSourceNode[] = [hum, whine, roar, flutterLfo, hiss, growl, growlLfo];
    nodes.forEach((n) => n.start(t));
    // The arc bursts are already scheduled with their own start times, so they are only collected for stopping.
    nodes.push(...this.arcs(master, t + 3, end + 5, end));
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

  /**
   * Electrical arcing in the background: random crackle bursts and the odd zap, thickening as the
   * power comes up, then settling to silence once it is steady. Returns the sources so they can be stopped.
   */
  private arcs(dest: AudioNode, from: number, to: number, peak: number): AudioScheduledSourceNode[] {
    const ctx = this.ctx;
    const made: AudioScheduledSourceNode[] = [];
    const crackle = (at: number, level: number): void => {
      const dur = 0.015 + Math.random() * 0.07;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf();
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1500 + Math.random() * 3000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(level, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + dur);
      src.connect(hp).connect(g).connect(dest);
      src.start(at, Math.random() * 0.5);
      src.stop(at + dur + 0.02);
      made.push(src);
    };
    const zap = (at: number, level: number): void => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const f0 = 2500 + Math.random() * 2500;
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(180 + Math.random() * 200, at + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(level, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
      o.connect(g).connect(dest);
      o.start(at);
      o.stop(at + 0.12);
      made.push(o);
    };
    let at = from;
    while (at < to) {
      // Builds to a peak as the power comes up, then dies away to nothing by `to`.
      const rise = Math.min(1, (at - from) / (peak - from));
      const fall = at > peak ? Math.max(0, 1 - (at - peak) / (to - peak)) : 1;
      const p = rise * fall;
      const level = (0.05 + 0.22 * rise) * fall;
      const burst = 1 + Math.floor(Math.random() * (1 + 3 * p));
      for (let i = 0; i < burst; i++) crackle(at + i * (0.01 + Math.random() * 0.03), level * (0.5 + Math.random() * 0.5));
      if (Math.random() < 0.12 + 0.18 * p) zap(at, level * 0.35);
      // Gaps shrink from about half a second to about a tenth as the power builds.
      at += (0.55 - 0.45 * p) * (0.4 + Math.random() * 1.2) + (1 - fall) * 0.6;
    }
    return made;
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
