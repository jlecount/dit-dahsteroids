import { drawBonusSprite } from './bonus';
import { almostThereMessage, almostThereTimeline } from './almostThere';
import { levelUpBanner } from './levelBanner';
import { drawPlayfieldStatus, playfieldStatus } from './playfieldStatus';
import { showsCharacters, type Config } from '../config';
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
  /** Wall-clock seconds, for blinking. */
  clock: number;
  /** Seconds since last forward/reverse thrust, and its direction. */
  thrustAge: number;
  thrustDir: 1 | -1;
  paused: boolean;
  /** Median response time of recent correct answers, in seconds; null before the first. */
  responseSeconds: number | null;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private backdrop: HTMLCanvasElement | null = null;
  private backdropTheme = '';
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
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

  clear(): void {
    const { width, height } = this.ctx.canvas;
    this.ctx.clearRect(0, 0, width, height);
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
    if (engine.bonus) drawBonusSprite(ctx, t, engine.bonus, showsCharacters(st.config.mode));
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
    drawPlayfieldStatus(ctx, t, playfieldStatus(engine.firstTryAccuracy, engine.levelProgress(), st.responseSeconds), W, st.clock, this.reducedMotion.matches);
    if (engine.levelIntro) this.drawLevelIntro(engine.levelIntro.newChar, W, H);
    else this.drawAlmostThere(engine, W, H);
  }

  /**
   * Almost-there message: headline pops at field centre with two ring bursts, glides to
   * the top edge while shrinking, holds on a see-through plate with the sentence, then fades.
   * Stage boundaries come from almostThereTimeline.
   */
  private drawAlmostThere(engine: Engine, W: number, H: number): void {
    const almostThere = engine.almostThere;
    if (almostThere === null) return;
    const timeline = almostThereTimeline(engine.time - almostThere.at);
    if (timeline === null) return;
    const { ctx, theme: t } = this;
    const { stage, progress } = timeline;
    const { headline, sentence } = almostThereMessage(almostThere.close, almostThere.mode);

    const centreY = H * 0.46;
    const topY = 30;
    const sentenceY = topY + 26;
    const headlinePx = 34;
    const restingHeadlineScale = 0.5;
    const glide = stage === 'glide' ? progress * progress * (3 - 2 * progress) : stage === 'pop' ? 0 : 1;
    const y = centreY + (topY - centreY) * glide;
    let scale = 1 - (1 - restingHeadlineScale) * glide;
    let alpha = 1;
    if (stage === 'pop') {
      // Overshoot to 1.25, undershoot to 0.95, settle at 1.
      if (progress < 0.45) scale = 0.3 + 0.95 * (1 - (1 - progress / 0.45) ** 2);
      else if (progress < 0.78) scale = 1.25 - 0.3 * ((progress - 0.45) / 0.33);
      else scale = 0.95 + 0.05 * ((progress - 0.78) / 0.22);
    } else if (stage === 'fade') {
      alpha = 1 - progress;
    }

    ctx.save();
    // Drop the screen-shake translation so the message stays steady.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = alpha;

    if (stage === 'pop') {
      const rings: Array<[string, number]> = [[t.gold, progress], [t.pink, Math.max(0, (progress - 0.13) / 0.87)]];
      ctx.lineWidth = 3;
      for (const [colour, p] of rings) {
        if (p <= 0) continue;
        ctx.globalAlpha = 0.9 * (1 - p);
        ctx.strokeStyle = colour;
        ctx.beginPath();
        ctx.arc(W / 2, centreY, 8 + p * 230, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = alpha;
    }

    const sentenceFont = 'bold 15px ui-monospace, Menlo, Consolas, monospace';
    if (stage !== 'pop') {
      const sentenceAlpha = stage === 'glide' ? progress : 1;
      ctx.font = sentenceFont;
      // Minimum 200px keeps the plate from collapsing around short sentences.
      const plateWidth = Math.max(ctx.measureText(sentence).width, 200) + 36;
      const plateTop = 8;
      const plateHeight = sentenceY + 16 - plateTop;
      ctx.globalAlpha = alpha * sentenceAlpha;
      ctx.fillStyle = rgba(t.bg, 0.75);
      ctx.strokeStyle = t.gold;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(W / 2 - plateWidth / 2, plateTop, plateWidth, plateHeight, 6);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = t.fg;
      ctx.fillText(sentence, W / 2, sentenceY);
    }

    ctx.globalAlpha = alpha;
    ctx.shadowColor = t.select.halo;
    // Floor of 0.5 keeps some glow on low-glow (light) themes, as in drawLevelIntro.
    ctx.shadowBlur = 18 * Math.max(0.5, t.glow);
    ctx.font = `bold ${headlinePx}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = t.gold;
    ctx.translate(W / 2, y);
    ctx.scale(scale, scale);
    ctx.fillText(headline, 0, 0);
    ctx.restore();
  }

  /** Centred banner naming the character added by the level change. Shown in every mode. */
  private drawLevelIntro(newChar: string, W: number, H: number): void {
    const { ctx, theme: t } = this;
    const banner = levelUpBanner(newChar);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = t.select.halo;
    ctx.shadowBlur = 14 * Math.max(0.5, t.glow);
    ctx.font = 'bold 20px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = t.gold;
    ctx.fillText(banner.title, W / 2, H / 2 - 70);
    ctx.font = 'bold 44px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = t.fg;
    ctx.fillText(banner.detail, W / 2, H / 2 - 10);
    ctx.font = 'bold 36px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = t.mode;
    ctx.fillText(banner.pattern, W / 2, H / 2 + 50);
    ctx.restore();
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

    if (showsCharacters(st.config.mode) || a.hinted) {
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
    ctx.lineJoin = 'round';
    for (const p of engine.pulses) {
      const e = 1 - p.life / p.maxLife; // 0 -> 1
      const col = t.select.halo;
      const len = Math.hypot(p.dx, p.dy) || 1;
      const ux = p.dx / len;
      const uy = p.dy / len;
      const nx = -uy;
      const ny = ux;
      const glow = (c: string, blur: number): void => {
        ctx.shadowColor = c;
        ctx.shadowBlur = blur * Math.max(0.5, t.glow);
      };
      const line = (pts: [number, number][], color: string, w: number, blur: number): void => {
        glow(color, blur);
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      };
      const dot = (x: number, y: number, r: number, color: string, blur: number): void => {
        glow(color, blur);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      };
      const hash = (n: number): number => {
        const v = Math.sin(n * 12.9898 + p.seed * 78.233) * 43758.5453;
        return v - Math.floor(v);
      };
      const at = (f: number): [number, number] => [p.x + p.dx * f, p.y + p.dy * f];
      switch (p.style) {
        case 'lightning': {
          // Jagged arc re-rolled ~30x/s, fading out.
          ctx.globalAlpha = 1 - e * e;
          const frame = Math.floor(e * 7);
          const pts: [number, number][] = [at(0)];
          const n = Math.max(6, Math.floor(len / 28));
          for (let i = 1; i < n; i++) {
            const [x, y] = at(i / n);
            const j = (hash(i + frame * 31) - 0.5) * 34;
            pts.push([x + nx * j, y + ny * j]);
          }
          pts.push(at(1));
          line(pts, col, 7, 22);
          line(pts, '#ffffff', 2, 0);
          // Branches.
          for (let k = 0; k < 3; k++) {
            const [bx, by] = pts[1 + Math.floor(hash(k + frame * 5) * (pts.length - 3))];
            const s = hash(k * 3 + frame) > 0.5 ? 1 : -1;
            line([[bx, by], [bx + (ux * 0.6 + nx * s) * 40, by + (uy * 0.6 + ny * s) * 40]], col, 2, 10);
          }
          break;
        }
        case 'missile': {
          const f = Math.min(1, e / 0.85);
          const ease = f * f * (3 - 2 * f);
          const sway = Math.sin(f * Math.PI) * 38 * (hash(1) > 0.5 ? 1 : -1);
          const pos = (g: number): [number, number] => {
            const [x, y] = at(g);
            const s = Math.sin(g * Math.PI) * sway;
            return [x + nx * s, y + ny * s];
          };
          ctx.globalAlpha = e > 0.85 ? 1 - (e - 0.85) / 0.15 : 1;
          const trail: [number, number][] = [];
          for (let i = 0; i <= 10; i++) trail.push(pos(Math.max(0, ease - 0.22) + (0.22 * i) / 10));
          line(trail, col, 5, 14);
          const [hx, hy] = pos(ease);
          dot(hx, hy, 6, '#ffffff', 16);
          break;
        }
        case 'beam': {
          // Instant full-length beam that thins out.
          const w = 1 - e;
          ctx.globalAlpha = Math.min(1, w * 1.6);
          const grow = Math.min(1, e / 0.15);
          line([at(0), at(grow)], col, 4 + 20 * w * w, 28);
          line([at(0), at(grow)], '#ffffff', 1 + 6 * w * w, 0);
          dot(...at(grow), 4 + 12 * w, '#ffffff', 24);
          break;
        }
        case 'orb': {
          const f = Math.min(1, e / 0.8);
          const [x, y] = at(f * f);
          ctx.globalAlpha = e > 0.8 ? 1 - (e - 0.8) / 0.2 : 1;
          const r = 8 + Math.sin(e * 40) * 1.5 + (e > 0.8 ? (e - 0.8) * 90 : 0);
          dot(x, y, r * 1.8, col, 30);
          dot(x, y, r, '#ffffff', 10);
          for (let k = 0; k < 3; k++) {
            const a = e * 22 + (k * Math.PI * 2) / 3;
            dot(x + Math.cos(a) * r * 2.2, y + Math.sin(a) * r * 2.2, 2.5, col, 8);
          }
          break;
        }
        case 'lance': {
          // Expanding shockwave arcs travelling along the line.
          ctx.globalAlpha = 1 - e * 0.6;
          for (let k = 0; k < 4; k++) {
            const f = e * 1.25 - k * 0.1;
            if (f < 0 || f > 1) continue;
            const [x, y] = at(f);
            const w = 14 + f * 26;
            ctx.globalAlpha = (1 - f) * 0.9 + 0.1;
            line([[x - nx * w + ux * 12, y - ny * w + uy * 12], [x + ux * 22, y + uy * 22], [x + nx * w + ux * 12, y + ny * w + uy * 12]], k % 2 ? col : '#ffffff', 3.5, 16);
          }
          break;
        }
        default: {
          const head = Math.min(1, e / 0.7); // bolt arrives at 70% of its life
          const settle = Math.max(0, (e - 0.7) / 0.3);
          ctx.globalAlpha = 1 - settle;
          const tailT = Math.max(0, head - 0.35) + 0.35 * settle;
          line([at(tailT), at(head)], col, 7, 22);
          line([at(tailT), at(head)], '#ffffff', 2.5, 0);
          dot(...at(head), 5, '#ffffff', 0);
        }
      }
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

}
