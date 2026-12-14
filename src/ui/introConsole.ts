/** The engineer's console: a still image brought to life with a scripted power-up. */

export const IMG_W = 1344;
export const IMG_H = 756;

export type Cue = 'click' | 'tube' | 'lock' | 'blip' | 'ready' | 'thunk';

/** Sound cues, in seconds from the start of the scene. */
export const CUES: readonly { t: number; kind: Cue }[] = [
  // Lights up, chillers kick in.
  { t: 1.2, kind: 'thunk' },
  { t: 2.4, kind: 'click' },
  { t: 4.8, kind: 'click' },
  { t: 7.0, kind: 'click' },
  // Gyrotrons ignite one at a time.
  { t: 9.0, kind: 'tube' },
  { t: 9.9, kind: 'tube' },
  { t: 10.8, kind: 'tube' },
  { t: 11.7, kind: 'tube' },
  { t: 12.6, kind: 'tube' },
  { t: 13.5, kind: 'tube' },
  // VFO digits lock.
  { t: 16.4, kind: 'lock' },
  { t: 17.2, kind: 'lock' },
  { t: 18.0, kind: 'lock' },
  { t: 18.7, kind: 'lock' },
  { t: 19.3, kind: 'lock' },
  { t: 19.8, kind: 'lock' },
  { t: 20.2, kind: 'lock' },
  // Status screen.
  { t: 23.4, kind: 'blip' },
  { t: 24.3, kind: 'blip' },
  { t: 25.2, kind: 'blip' },
  { t: 26.1, kind: 'blip' },
  { t: 27.0, kind: 'blip' },
  { t: 28.4, kind: 'ready' },
];

/** When the green screen says READY; the dialog's last line waits for this. */
export const READY_AT = 28.4;
/** Seconds the power-up bed builds for before it peaks. */
export const POWER_SECONDS = 21;

export const STATUS: readonly { t: number; text: string }[] = [
  { t: 23.4, text: 'CRYO ........ 4.2 K  OK' },
  { t: 24.3, text: 'GYROTRONS ... 6/6 ONLINE' },
  { t: 25.2, text: 'ELMER ....... AFT GALLEY' },
  { t: 26.1, text: 'PACEMAKER ... SHIELDED' },
  { t: 27.0, text: 'SWR ......... 1.1:1  GOOD' },
  { t: 28.4, text: 'STATUS: READY' },
];

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
/** Eased 0 → 1 between two times. */
const ramp = (t: number, a: number, b: number): number => smooth((t - a) / (b - a));

export const TUBE_TIMES = [9, 9.9, 10.8, 11.7, 12.6, 13.5] as const;
const LOCK_TIMES = [16.4, 17.2, 18, 18.7, 19.3, 19.8, 20.2] as const;
const FREQ_DIGITS = [2, 4, 5, 0, 0, 0, 0] as const;

export interface ConsoleState {
  /** Reactor monitor, percent of rated. */
  reactorPct: number;
  /** Capacitor bank, kV. */
  capKv: number;
  /** SF6 manifold pressure. */
  sf6: number;
  /** Forward power, GW. */
  powerGw: number;
  /** Reflected power, MW. */
  reflectedMw: number;
  /** Seven VFO digits (GHz.MHz.kHz), each 0-9. */
  vfo: number[];
  /** How many VFO digits have locked, left to right. */
  vfoLocked: number;
  tempK: number;
  tubes: boolean[];
  quenchBlink: boolean;
  /** Overall lights-up amount, 0 dark → 1 full. */
  lights: number;
  status: string[];
  /** Camera top edge as a fraction of the way from the top shot (0) to the bottom shot (1), plus the middle shot at 0.5. */
  camera: number;
  /** Tension 0..1 driving shake and flicker. */
  tension: number;
}

export function consoleState(t: number): ConsoleState {
  // Shot 1 (top): lights up, chillers, reactor, capacitors, gyrotrons. Shot 2: VFO, meters, status.
  const e = ramp(t, 2, 10);
  const settle = t > 10 ? 5 * Math.exp(-(t - 10) * 2) * Math.sin((t - 10) * 12) : 0;
  const reactorPct = 113 * e + settle;
  const pw = ramp(t, 14, 22);
  const powerGw = 1.21 * pw;
  const reflBump = 260 * ramp(t, 14, 20) * (0.7 + 0.3 * Math.sin(t * 6));
  const reflectedMw = t < 21 ? reflBump : reflBump * (1 - ramp(t, 21, 23)) + 30 * ramp(t, 21, 23);
  const locked = LOCK_TIMES.filter((x) => t >= x).length;
  const vfo = FREQ_DIGITS.map((d, i) => {
    if (i < locked) return d;
    if (t < 15.6) return 0;
    return Math.floor(((Math.sin((Math.floor(t * 14) + 1) * (i + 3.7)) + 1) / 2) * 9.99);
  });
  const tempK = 4.2 + (293 - 4.2) * (1 - ramp(t, 2.5, 8)) ** 2;
  const tubes = TUBE_TIMES.map((x) => t >= x);
  const quenchBlink = t > 1.5 && t < 9 && Math.floor(t * 4) % 2 === 0;
  const lights = 0.35 + 0.65 * ramp(t, 0, 3);
  const status = STATUS.filter((s) => t >= s.t).map((s) => s.text);
  const camera = 0.5 * ramp(t, 14.4, 16) + 0.5 * ramp(t, 21.5, 23);
  const tension = clamp01(0.15 + 0.85 * ramp(t, 0, 20)) * (t > 28 ? 1 - ramp(t, 28, 30) * 0.8 : 1);
  const capKv = 500 * ramp(t, 6, 13);
  const sf6 = 5.2 * ramp(t, 3, 11) + (t > 3 && t < 12 ? 0.15 * Math.sin(t * 8) : 0);
  return { reactorPct, capKv, sf6, powerGw, reflectedMw, vfo, vfoLocked: locked, tempK, tubes, quenchBlink, lights, status, camera, tension };
}

/** `2.450.000`-style text from seven digits. */
export function vfoText(vfo: number[]): string {
  return `${vfo[0]}.${vfo.slice(1, 4).join('')}.${vfo.slice(4).join('')}`;
}

// --- drawing ----------------------------------------------------------------

export interface ConsoleAssets {
  base: HTMLImageElement;
  small: HTMLImageElement;
  cap: HTMLImageElement;
  left: HTMLImageElement;
  right: HTMLImageElement;
  tubeLow: HTMLImageElement;
  tubeFull: HTMLImageElement;
  quenchLit: HTMLImageElement;
}

export function loadConsoleAssets(baseUrl: string): ConsoleAssets {
  const img = (path: string): HTMLImageElement => {
    const i = new Image();
    i.src = baseUrl + path;
    return i;
  };
  return {
    base: img('console_base.jpg'),
    small: img('intro/needle_small.png'),
    cap: img('intro/needle_cap.png'),
    left: img('intro/needle_left.png'),
    right: img('intro/needle_right.png'),
    tubeLow: img('intro/tube_low.png'),
    tubeFull: img('intro/tube_full.png'),
    quenchLit: img('intro/quench_lit.png'),
  };
}

const loaded = (i: HTMLImageElement): boolean => i.complete && i.naturalWidth > 0;
const allLoaded = (a: ConsoleAssets): boolean => Object.values(a).every(loaded);

/** A needle sprite: where its pivot screw sits, its resting angle and tip distance (all measured on the sprite). */
interface NeedleSprite { px: number; py: number; rest: number; tip: number }
const SPRITES = {
  small: { px: 133, py: 99, rest: 64.6, tip: 88.6 },
  cap: { px: 133, py: 99, rest: 67.6, tip: 86.5 },
  left: { px: 132, py: 140, rest: 118.4, tip: 138.7 },
  right: { px: 135, py: 140, rest: 61.2, tip: 139 },
} satisfies Record<string, NeedleSprite>;

/** Dial geometry in image pixels; angles in degrees counter-clockwise from +x. */
interface Dial { x: number; y: number; tipLen: number; angle: (v: number) => number; clip?: [number, number, number, number] }
const DIALS = {
  reactor: { x: 163, y: 204, tipLen: 58, angle: (v: number) => 136 - 0.596 * v },
  cap: { x: 338, y: 208, tipLen: 62, angle: (v: number) => 133 - (87 / 500) * v },
  sf6: { x: 1206.7, y: 150, tipLen: 38, angle: (v: number) => 223.5 - 26.87 * v },
  forward: { x: 529.5, y: 480, tipLen: 138, angle: (v: number) => 130.9 - (81.3 / 3) * v, clip: [398, 292, 650, 442] },
  reflect: { x: 814, y: 483.7, tipLen: 138, angle: (v: number) => 130.3 - (80.4 / 500) * v, clip: [705, 292, 945, 442] },
} satisfies Record<string, Dial>;

function drawNeedle(ctx: CanvasRenderingContext2D, img: HTMLImageElement, sp: NeedleSprite, d: Dial, value: number): void {
  const scale = d.tipLen / sp.tip;
  ctx.save();
  if (d.clip) {
    ctx.beginPath();
    ctx.rect(d.clip[0], d.clip[1], d.clip[2] - d.clip[0], d.clip[3] - d.clip[1]);
    ctx.clip();
  }
  ctx.translate(d.x, d.y);
  ctx.rotate(((sp.rest - d.angle(value)) * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(img, -sp.px, -sp.py);
  ctx.restore();
}

const SEGS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
};

/** A lit seven-segment digit; (x, y) is its top-left, w and h its size. */
function sevenSeg(ctx: CanvasRenderingContext2D, ch: string, x: number, y: number, w: number, h: number, color: string): void {
  const on = SEGS[ch];
  if (!on) return;
  const th = Math.max(2, w * 0.17);
  const m = h / 2;
  const seg = (k: string): [number, number, number, number] | null => {
    switch (k) {
      case 'a': return [x + th, y, w - 2 * th, th];
      case 'b': return [x + w - th, y + th, th, m - th * 1.5];
      case 'c': return [x + w - th, y + m + th * 0.5, th, m - th * 1.5];
      case 'd': return [x + th, y + h - th, w - 2 * th, th];
      case 'e': return [x, y + m + th * 0.5, th, m - th * 1.5];
      case 'f': return [x, y + th, th, m - th * 1.5];
      case 'g': return [x + th, y + m - th / 2, w - 2 * th, th];
      default: return null;
    }
  };
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = th * 2.2;
  for (const k of on) {
    const r = seg(k);
    if (r) ctx.fillRect(...r);
  }
  ctx.shadowBlur = 0;
}

/** Visible slice of the image for a panel `viewH` image-pixels tall. */
export function cameraTop(camera: number, viewH: number): number {
  const bottom = IMG_H - viewH;
  const mid = Math.min(bottom, 245);
  const c = clamp01(camera);
  const y = c < 0.5 ? mid * (c / 0.5) : mid + (bottom - mid) * ((c - 0.5) / 0.5);
  return Math.max(0, Math.min(bottom, y));
}

const CYAN = '#4fe8ff';
const AMBER = '#ffa83a';
const TUBE_X = [922.5, 961, 1000, 1039, 1077.5, 1115] as const;

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number): void {
  const g = ctx.createRadialGradient(x, y, 1, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.restore();
}

/** Draws the console at scene time `t` into the full image-space canvas (width IMG_W, height viewH). */
export function drawConsole(ctx: CanvasRenderingContext2D, assets: ConsoleAssets | null, t: number, viewH: number, manualTop: number | null = null): void {
  const s = consoleState(t);
  ctx.save();
  ctx.fillStyle = '#05080a';
  ctx.fillRect(0, 0, IMG_W, viewH);
  if (!assets || !allLoaded(assets)) {
    ctx.restore();
    return;
  }
  const a = assets;
  const shake = s.tension * 1.8;
  const top = (manualTop === null ? cameraTop(s.camera, viewH) : Math.max(0, Math.min(IMG_H - viewH, manualTop))) + Math.sin(t * 47) * shake * 0.5;
  ctx.translate(Math.sin(t * 61) * shake * 0.5, -top);
  ctx.drawImage(a.base, 0, 0, IMG_W, IMG_H);

  // Needles.
  const jit = Math.sin(t * 23) * 1.2 * s.tension;
  drawNeedle(ctx, a.small, SPRITES.small, DIALS.reactor, s.reactorPct + jit);
  drawNeedle(ctx, a.cap, SPRITES.cap, DIALS.cap, s.capKv + jit * 3);
  drawNeedle(ctx, a.small, SPRITES.small, DIALS.sf6, s.sf6);
  const tremble = (Math.sin(t * 37) * 0.05 + Math.sin(t * 13) * 0.03) * s.powerGw * (1 - ramp(t, 21, 23));
  drawNeedle(ctx, a.left, SPRITES.left, DIALS.forward, s.powerGw + tremble);
  drawNeedle(ctx, a.right, SPRITES.right, DIALS.reflect, Math.max(0, s.reflectedMw + Math.sin(t * 29) * 12 * s.tension));

  // Waveguide cryo readout: XX.X below 100 K, XXX above.
  const k = s.tempK;
  const digits = k >= 100 ? [String(Math.round(k)).padStart(3, ' '), false] as const : [(k < 10 ? ' ' : '') + k.toFixed(1).replace('.', ''), true] as const;
  const cells = [510, 553, 598];
  const [txt, dot] = digits;
  for (let i = 0; i < 3; i++) sevenSeg(ctx, txt[i]!, cells[i]!, 122, 36, 46, CYAN);
  if (dot) {
    ctx.fillStyle = CYAN;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 8;
    ctx.fillRect(594, 161, 6, 6);
    ctx.shadowBlur = 0;
  }
  ctx.font = 'bold 40px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = CYAN;
  ctx.shadowColor = CYAN;
  ctx.shadowBlur = 10;
  ctx.fillText('K', 665, 148);
  ctx.shadowBlur = 0;
  glow(ctx, 590, 145, 110, '60,220,255', 0.1 + 0.05 * Math.sin(t * 9));

  // Quench alarm.
  if (s.quenchBlink) {
    ctx.drawImage(a.quenchLit, 786 - 41, 143 - 41, 82, 82);
    glow(ctx, 786, 143, 95, '255,60,40', 0.55);
  }

  // Gyrotron tubes: baked unlit; warm up through the low sprite to full.
  TUBE_X.forEach((x, i) => {
    if (!s.tubes[i]) return;
    const age = t - TUBE_TIMES[i]!;
    const h = 89;
    const sc = h / 141;
    const w = 110 * sc;
    const dx = x - 54.5 * sc;
    const dy = 190 - 144 * sc;
    ctx.drawImage(a.tubeLow, 0, 0, 110, 148, dx, dy, w, 148 * sc);
    const full = clamp01(age / 1.2) * (0.85 + 0.15 * Math.sin(t * 40 + i * 2.1)) + (age < 0.2 ? 0.3 : 0);
    ctx.globalAlpha = clamp01(full);
    ctx.drawImage(a.tubeFull, 0, 0, 110, 148, dx, dy, w, 148 * sc);
    ctx.globalAlpha = 1;
    glow(ctx, x, 140, 62, '255,160,50', 0.32 * clamp01(0.3 + age / 1.2));
  });

  // VFO display, seven-segment: pitch 18.5 per digit, dots in between.
  const text = vfoText(s.vfo);
  let x = 112;
  let n = 0;
  for (const ch of text) {
    if (ch === '.') {
      ctx.fillStyle = AMBER;
      ctx.shadowColor = AMBER;
      ctx.shadowBlur = 5;
      ctx.fillRect(x - 1, 345, 3, 3);
      ctx.shadowBlur = 0;
      x += 5;
    } else {
      const locked = n < s.vfoLocked;
      sevenSeg(ctx, ch, x, 321, 15, 27, locked ? AMBER : '#a8641f');
      x += 18.5;
      n++;
    }
  }
  ctx.font = 'bold 17px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = s.vfoLocked >= 7 ? AMBER : '#a8641f';
  ctx.shadowColor = AMBER;
  ctx.shadowBlur = s.vfoLocked >= 7 ? 8 : 0;
  ctx.fillText('GHz', 261, 338);
  ctx.shadowBlur = 0;

  // Status screen.
  ctx.font = '19px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  s.status.forEach((line, i) => {
    const ready = line.startsWith('STATUS');
    ctx.font = `${ready ? 22 : 19}px ui-monospace, Menlo, Consolas, monospace`;
    digital(ctx, line, 526, 572 + i * 21, ready ? 22 : 19, ready ? '#b6ffc8' : '#39ff6e');
  });
  if (Math.floor(t * 2) % 2 === 0) {
    const last = s.status.at(-1) ?? '';
    ctx.font = `${last.startsWith('STATUS') ? 22 : 19}px ui-monospace, Menlo, Consolas, monospace`;
    digital(ctx, '█', 526 + ctx.measureText(last).width + 4, 572 + Math.max(0, s.status.length - 1) * 21, 19, '#39ff6e');
  }
  if (s.status.length > 0) glow(ctx, 675, 620, 200, '60,255,110', 0.06);

  ctx.restore();

  // Lights-down at the start, a nervous flicker throughout, and a vignette for atmosphere.
  const dark = (1 - s.lights) * 0.85 + (Math.sin(t * 53) > 0.82 ? 0.12 * s.tension : 0);
  ctx.fillStyle = `rgba(0,0,0,${clamp01(dark)})`;
  ctx.fillRect(0, 0, IMG_W, viewH);
  const v = ctx.createRadialGradient(IMG_W / 2, viewH / 2, viewH * 0.4, IMG_W / 2, viewH / 2, IMG_W * 0.65);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, IMG_W, viewH);
}

function digital(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string): void {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = size * 0.5;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
}

export interface ConsoleHooks {
  cue(kind: Cue): void;
  /** Called once when the green screen reaches READY. */
  ready(): void;
}

/** Stops the scene; `scrollBy` lets the viewer take over the camera and look around the whole console. */
export type ConsoleScene = (() => void) & { scrollBy(cssPixels: number): void };

/** Runs the console scene on `canvas` until the returned stop function is called. */
export function startConsoleScene(canvas: HTMLCanvasElement, assets: ConsoleAssets, hooks: ConsoleHooks): ConsoleScene {
  const ctx = canvas.getContext('2d');
  if (!ctx) return Object.assign(() => {}, { scrollBy: () => {} });
  let viewH = 300;
  /** Once the viewer scrolls, the camera is theirs (image-space top edge); until then the script pans. */
  let manualTop: number | null = null;
  let autoTop = 0;
  const fit = (): void => {
    const w = canvas.clientWidth || IMG_W;
    const h = canvas.clientHeight || 300;
    viewH = Math.min(IMG_H, Math.max(150, Math.round((IMG_W * h) / w)));
    canvas.width = IMG_W;
    canvas.height = viewH;
  };
  fit();
  window.addEventListener('resize', fit);
  let raf = 0;
  const t0 = performance.now();
  let prev = 0;
  let readyFired = false;
  const frame = (now: number): void => {
    const t = (now - t0) / 1000;
    for (const c of CUES) if (c.t > prev && c.t <= t) hooks.cue(c.kind);
    if (!readyFired && t >= READY_AT) {
      readyFired = true;
      hooks.ready();
    }
    prev = t;
    autoTop = cameraTop(consoleState(t).camera, viewH);
    drawConsole(ctx, assets, t, viewH, manualTop);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  const stop = (): void => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', fit);
  };
  const scrollBy = (cssPixels: number): void => {
    const scale = IMG_W / (canvas.clientWidth || IMG_W);
    manualTop = Math.max(0, Math.min(IMG_H - viewH, (manualTop ?? autoTop) + cssPixels * scale));
  };
  return Object.assign(stop, { scrollBy });
}
