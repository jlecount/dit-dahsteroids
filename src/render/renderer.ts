import type { Config } from '../config';
import { WRONG_FLASH_SECONDS } from '../game/engine';
import type { Engine } from '../game/engine';
import type { Asteroid } from '../game/asteroid';
import { SHIP_RADIUS } from '../game/ship';
import type { Theme } from './theme';

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(h: string, a: number): string {
  const [r, g, b] = hexRgb(h);
  return `rgba(${r},${g},${b},${a})`;
}
function ramp(stops: string[], t: number): string {
  const x = Math.min(0.999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const a = hexRgb(stops[i]!);
  const b = hexRgb(stops[i + 1]!);
  const f = x - i;
  return `rgb(${a.map((v, k) => Math.round(v + (b[k]! - v) * f)).join(',')})`;
}

export interface RenderState {
  config: Config;
  referenceMode: boolean;
  lastLookup: string;
  /** Wall-clock seconds, for blinking. */
  clock: number;
  /** Seconds since last forward/reverse thrust, and its direction. */
  thrustAge: number;
  thrustDir: 1 | -1;
  paused: boolean;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private backdrop: HTMLCanvasElement | null = null;
  private backdropTheme = '';
  theme: Theme;

  constructor(canvas: HTMLCanvasElement, theme: Theme) {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('Canvas 2D is unavailable');
    this.ctx = c;
    this.theme = theme;
  }

  setTheme(t: Theme): void {
    this.theme = t;
  }

  draw(engine: Engine, st: RenderState): void {
    const { ctx, theme: t } = this;
    const { width: W, height: H } = engine.world;
    if (this.backdropTheme !== t.id || !this.backdrop) this.buildBackdrop(W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this.backdrop!, 0, 0);
    if (engine.shake > 0) {
      const m = (engine.shake / engine.shakeDur) * engine.shakeAmp;
      ctx.translate(Math.sin(st.clock * 130) * m, Math.cos(st.clock * 110) * m);
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const selected = engine.selected;
    for (const a of engine.asteroids) this.drawAsteroid(a, a.id === selected?.id, st);
    if (engine.ship) this.drawShip(engine, st);
    this.drawPulses(engine);
    this.drawRings(engine);
    this.drawParticles(engine);
    this.drawAward(engine);
    this.drawWrong(engine);

    if (engine.hitFlash > 0) {
      ctx.fillStyle = rgba('#ff2d2d', engine.hitFlash * 0.5);
      ctx.fillRect(0, 0, W, H);
    }
    if (st.referenceMode) this.drawReferenceFrame(W, H, st);
  }

  private buildBackdrop(W: number, H: number): void {
    const t = this.theme;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = t.bg;
    g.fillRect(0, 0, W, H);
    for (const [x, y, r, col, al] of t.nebulae) {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, rgba(col, al));
      grad.addColorStop(1, rgba(col, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    }
    // Deterministic star field so it doesn't shimmer between rebuilds.
    let s = 12345;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 160; i++) {
      g.globalAlpha = 0.25 + r() * 0.7;
      g.fillStyle = t.stars[Math.floor(r() * t.stars.length)]!;
      const size = r() < 0.12 ? 2 : 1;
      g.fillRect(Math.floor(r() * W), Math.floor(r() * H), size, size);
    }
    this.backdrop = c;
    this.backdropTheme = t.id;
  }

  private drawAsteroid(orig: Asteroid, isSelected: boolean, st: RenderState): void {
    const { ctx, theme: t } = this;
    // Shake while flashing; draw a displaced copy so game state is untouched.
    const kk = orig.hit > 0 ? orig.hit / WRONG_FLASH_SECONDS : 0;
    let a = orig;
    if (kk > 0) {
      // Violent jolt that settles, plus a squash-and-recover pulse.
      const amp = 11 * kk * kk;
      const sc = 1 + 0.16 * kk * Math.abs(Math.sin(orig.hit * 40));
      a = {
        ...orig,
        x: orig.x + Math.sin(orig.hit * 110) * amp,
        y: orig.y + Math.cos(orig.hit * 90) * amp,
        radius: orig.radius * sc,
        shape: orig.shape.map((p) => ({ x: p.x * sc, y: p.y * sc })),
      };
    }
    const color = t.asteroids[a.id % t.asteroids.length]!;
    const path = () => {
      ctx.beginPath();
      const cos = Math.cos(a.angle);
      const sin = Math.sin(a.angle);
      a.shape.forEach((p, i) => {
        const x = a.x + p.x * cos - p.y * sin;
        const y = a.y + p.x * sin + p.y * cos;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
    };

    // Wrong-answer impact: brief white flash, with the outline jolting.
    const k = a.hit > 0 ? a.hit / WRONG_FLASH_SECONDS : 0;
    ctx.save();
    path();
    ctx.fillStyle = k > 0 ? rgba('#ffffff', 0.08 + 0.85 * Math.sqrt(k)) : rgba(color, 0.08);
    ctx.fill();
    ctx.shadowColor = color;
    ctx.shadowBlur = 8 * t.glow;
    ctx.strokeStyle = k > 0 ? '#ffffff' : color;
    ctx.lineWidth = 2 + 5 * k;
    if (k > 0) ctx.shadowBlur = (8 + 45 * k) * Math.max(0.5, t.glow);
    ctx.stroke();
    ctx.restore();

    if (k > 0) {
      // Expanding shockwave ring from the impact.
      ctx.save();
      const e = 1 - k;
      ctx.globalAlpha = k;
      ctx.strokeStyle = '#ffffff';
      ctx.shadowColor = t.select.halo;
      ctx.shadowBlur = 16 * Math.max(0.5, t.glow);
      ctx.lineWidth = 1 + 4 * k;
      ctx.beginPath();
      ctx.arc(a.x, a.y, a.radius * (1.1 + 1.4 * e), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (isSelected) {
      ctx.save();
      // Wide soft halo, then a crisp bright outline: visible at every size.
      path();
      ctx.shadowColor = t.select.halo;
      ctx.shadowBlur = 26 * Math.max(0.5, t.glow);
      ctx.strokeStyle = rgba(t.select.halo, 0.55);
      ctx.lineWidth = 7;
      ctx.stroke();
      path();
      ctx.shadowBlur = 10 * t.glow;
      ctx.strokeStyle = t.select.outline;
      ctx.lineWidth = 3;
      ctx.stroke();
      // Reticle brackets (non-hue cue): four corners, slowly counter-rotating.
      const rr = a.radius + 12;
      const rot = -st.clock * 0.8;
      ctx.shadowBlur = 0;
      ctx.strokeStyle = t.select.halo;
      ctx.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const base = rot + (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(a.x, a.y, rr, base - 0.22, base + 0.22);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (st.config.mode === 'visible') {
      ctx.save();
      ctx.font = `bold ${Math.round(a.radius * 1.1)}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = t.fg;
      ctx.shadowColor = color;
      ctx.shadowBlur = 8 * t.glow;
      ctx.fillText(a.char, a.x, a.y + a.radius * 0.05);
      ctx.restore();
    }
  }

  private drawShip(engine: Engine, st: RenderState): void {
    const { ctx, theme: t } = this;
    const s = engine.ship!;
    // Invulnerable: blink and ring (shape cue as well as colour).
    const blinkOff = s.invulnerable > 0 && Math.floor(st.clock * 8) % 2 === 0;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    if (s.invulnerable > 0) {
      ctx.save();
      ctx.rotate(-s.angle);
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = t.shield;
      ctx.shadowColor = t.shield;
      ctx.shadowBlur = 10 * t.glow;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, SHIP_RADIUS + 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (!blinkOff) {
      const r = SHIP_RADIUS;
      if (st.thrustAge < 0.18) {
        const dir = st.thrustDir;
        const len = (dir === 1 ? 14 : 8) * (1 - st.thrustAge / 0.18) + 4;
        ctx.beginPath();
        if (dir === 1) {
          ctx.moveTo(-r * 0.7, -r * 0.35);
          ctx.lineTo(-r * 0.7 - len, 0);
          ctx.lineTo(-r * 0.7, r * 0.35);
        } else {
          ctx.moveTo(r * 0.6, -r * 0.5);
          ctx.lineTo(r * 0.6 + len, -r * 0.6);
          ctx.moveTo(r * 0.6, r * 0.5);
          ctx.lineTo(r * 0.6 + len, r * 0.6);
        }
        ctx.strokeStyle = t.ship.flame1;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = t.ship.flame2;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(-r * 0.8, r * 0.7);
      ctx.lineTo(-r * 0.45, 0);
      ctx.lineTo(-r * 0.8, -r * 0.7);
      ctx.closePath();
      ctx.shadowColor = t.ship.glow;
      ctx.shadowBlur = 12 * t.glow;
      ctx.strokeStyle = t.ship.stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPulses(engine: Engine): void {
    const { ctx, theme: t } = this;
    ctx.save();
    ctx.lineCap = 'round';
    for (const p of engine.pulses) {
      const e = 1 - p.life / p.maxLife; // 0 -> 1
      const head = Math.min(1, e / 0.7); // bolt arrives at 70% of its life
      const settle = Math.max(0, (e - 0.7) / 0.3); // tail catches up once the head lands
      const fade = 1 - settle;
      const tailT = Math.max(0, head - 0.35) + 0.35 * settle;
      const x0 = p.x + p.dx * tailT;
      const y0 = p.y + p.dy * tailT;
      const x1 = p.x + p.dx * head;
      const y1 = p.y + p.dy * head;
      ctx.globalAlpha = fade;
      ctx.shadowColor = t.select.halo;
      ctx.shadowBlur = 22 * Math.max(0.5, t.glow);
      ctx.strokeStyle = t.select.halo;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x1, y1, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawRings(engine: Engine): void {
    const { ctx, theme: t } = this;
    ctx.save();
    for (const r of engine.rings) {
      const k = r.life / r.maxLife; // 1 -> 0
      const e = 1 - k;
      const radius = r.r0 + (r.r1 - r.r0) * (1 - k * k); // fast out, slow settle
      if (r.kind === 'flash') {
        const g = ctx.createRadialGradient(r.x, r.y, 0, r.x, r.y, radius);
        g.addColorStop(0, `rgba(255,255,255,${k})`);
        g.addColorStop(0.45, ramp(t.boomA, 0.3 + 0.4 * e).replace('rgb(', 'rgba(').replace(')', `,${0.7 * k})`));
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const col = ramp(r.strong ? t.boomA : t.boomB, 0.2 + 0.6 * e);
        ctx.globalAlpha = Math.min(1, k * 1.4);
        ctx.strokeStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 18 * Math.max(0.5, t.glow);
        ctx.lineWidth = 1 + 6 * k;
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawParticles(engine: Engine): void {
    const { ctx, theme: t } = this;
    ctx.save();
    for (const p of engine.particles) {
      const k = p.life / p.maxLife;
      ctx.globalAlpha = Math.min(1, k * 1.5);
      const col = ramp(p.kind === 'line' ? t.boomB : t.boomA, 1 - k * (0.6 + p.tint * 0.4));
      if (p.kind === 'chunk') {
        // Tumbling rock shard: a small jagged outline that cools as it fades.
        const rot = p.rot ?? 0;
        const r = p.size;
        ctx.strokeStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 8 * Math.max(0.4, t.glow);
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = rot + (i / 5) * Math.PI * 2;
          const rr = r * (i % 2 ? 0.55 : 1);
          const x = p.x + Math.cos(a) * rr;
          const y = p.y + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      } else if (p.kind === 'line') {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.cos(p.angle) * 12 * k, p.y + Math.sin(p.angle) * 12 * k);
        ctx.stroke();
      } else {
        ctx.fillStyle = col;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size * k + 0.5, p.size * k + 0.5);
      }
    }
    ctx.restore();
  }

  private drawWrong(engine: Engine): void {
    const w = engine.lastWrong;
    if (!w) return;
    const age = engine.time - w.at;
    const life = 1.6;
    if (age > life) return;
    const { ctx, theme: t } = this;
    const text = `That was ${/^[AEFHILMNORSX8]/.test(w.char) ? 'an' : 'a'} ${w.char}`;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (life - age) / 0.4);
    ctx.font = 'bold 26px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = t.fg;
    ctx.shadowColor = t.select.halo;
    ctx.shadowBlur = 12 * Math.max(0.5, t.glow);
    ctx.fillText(text, engine.world.width / 2, 40);
    ctx.restore();
  }

  private drawAward(engine: Engine): void {
    const aw = engine.lastAward;
    if (!aw) return;
    const age = engine.time - aw.at;
    if (age > 1.1) return;
    const { ctx, theme: t } = this;
    ctx.save();
    ctx.globalAlpha = 1 - age / 1.1;
    ctx.font = 'bold 18px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = t.gold;
    ctx.shadowColor = t.gold;
    ctx.shadowBlur = 8 * t.glow;
    ctx.fillText(`+${aw.points}`, aw.x, aw.y - 18 - age * 30);
    ctx.restore();
  }

  private drawReferenceFrame(W: number, H: number, st: RenderState): void {
    const { ctx, theme: t } = this;
    ctx.save();
    ctx.fillStyle = t.ref.tint;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = t.ref.color;
    ctx.lineWidth = 6;
    ctx.setLineDash([18, 10]);
    ctx.strokeRect(3, 3, W - 6, H - 6);
    ctx.setLineDash([]);
    const bw = 520;
    const bh = 54;
    const x = (W - bw) / 2;
    const y = H - bh - 18;
    ctx.fillStyle = t.ref.panel;
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = t.ref.color;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, bw, bh);
    ctx.fillStyle = t.ref.text;
    ctx.font = 'bold 18px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lookup = st.lastLookup ? `   last: ${st.lastLookup}` : '';
    ctx.fillText(`REFERENCE MODE — type a character to hear it${lookup}`, W / 2, y + bh / 2 - 8);
    ctx.font = '13px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('F2 to return to play', W / 2, y + bh / 2 + 14);
    ctx.restore();
  }
}
