/**
 * Bonus object: a kitten knitting a scarf while tumbling.
 * Pure canvas vector art in the same neon-outline style as the asteroids.
 * Drawn in a local space roughly ±75 units; caller scales/translates.
 */
import type { Theme } from './theme';

export interface KittenOpts {
  /** Seconds, drives knitting, tail, blink, scarf wave. */
  time: number;
  /** Tumble angle in radians (whole sprite). */
  angle: number;
  /** Overall scale multiplier. */
  scale?: number;
  /** 0..1 scarf length progress (grows as it knits). */
  scarf?: number;
  /** Character shown between the ears, rotating with the kitten. */
  char?: string;
}

const FUR = '#ffb36b';
const FUR_DARK = '#e0803a';
const BELLY = '#fff0d6';
const SCARF_A = '#ff4fa3';
const SCARF_B = '#f4ff3a';
const YARN = '#3cf0ff';

export function drawKitten(ctx: CanvasRenderingContext2D, t: Theme, o: KittenOpts): void {
  const s = o.scale ?? 1;
  const time = o.time;
  const glow = Math.max(0.5, t.glow);

  ctx.save();
  ctx.rotate(o.angle);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const outline = (color: string, w = 3, blur = 10): void => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * glow;
    ctx.stroke();
    ctx.shadowBlur = 0;
  };
  const fillDark = (color: string): void => {
    ctx.fillStyle = color;
    ctx.fill();
  };

  // Knitting rhythm: needles tap alternately.
  const k = time * 5.2;
  const tapL = Math.sin(k);
  const tapR = Math.sin(k + Math.PI);

  // ---- Tail (swishes)
  const sw = Math.sin(time * 2.4) * 14;
  ctx.beginPath();
  ctx.moveTo(22, 38);
  ctx.bezierCurveTo(50, 44, 58 + sw, 20, 48 + sw, -2);
  ctx.lineWidth = 9;
  ctx.strokeStyle = FUR;
  ctx.shadowColor = FUR;
  ctx.shadowBlur = 8 * glow;
  ctx.stroke();
  ctx.shadowBlur = 0;
  // tail tip
  ctx.beginPath();
  ctx.arc(48 + sw, -2, 5.5, 0, Math.PI * 2);
  fillDark(BELLY);

  // ---- Yarn ball (bottom-left) with thread to the needles
  const bob = Math.sin(time * 5.2 * 0.5) * 1.5;
  const yx = -46, yy = 44 + bob;
  ctx.beginPath();
  ctx.arc(yx, yy, 15, 0, Math.PI * 2);
  fillDark('rgba(10,60,70,.85)');
  outline(YARN, 3, 12);
  ctx.save();
  ctx.translate(yx, yy);
  ctx.rotate(time * 1.4);
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.clip();
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 15, 6 + i * 3, 0.5 + i * 0.35, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = YARN;
    ctx.stroke();
  }
  ctx.restore();
  // thread
  ctx.beginPath();
  ctx.moveTo(yx + 12, yy - 8);
  ctx.bezierCurveTo(-36, 20, -34, 8, -22, 12);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = YARN;
  ctx.shadowColor = YARN;
  ctx.shadowBlur = 6 * glow;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // ---- Body
  ctx.beginPath();
  ctx.ellipse(0, 22, 32, 30, 0, 0, Math.PI * 2);
  fillDark('rgba(70,30,6,.9)');
  outline(FUR, 3.5, 12);
  // belly patch
  ctx.beginPath();
  ctx.ellipse(0, 28, 17, 19, 0, 0, Math.PI * 2);
  ctx.fillStyle = BELLY;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.globalAlpha = 1;
  // back-leg bumps
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(sx * 22, 48, 11, 7, 0, 0, Math.PI * 2);
    fillDark('rgba(70,30,6,.95)');
    outline(FUR, 3, 8);
  }

  // ---- Scarf (in front of body, knitted off the needle tips, drapes to lower right)
  const drawScarf = (): void => {
  const prog = o.scarf ?? 0.75;
  const len = 40 + 70 * prog;
  const SEG = 22;
  const pts: { x: number; y: number; nx: number; ny: number }[] = [];
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG;
    const d = u * len;
    const x = -2 + d * 0.8;
    const y = 26 + d * 0.6 + Math.sin(u * 5 - time * 3) * (4 + u * 9);
    pts.push({ x, y, nx: 0, ny: 1 });
  }
  for (let i = 0; i <= SEG; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(SEG, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    pts[i].nx = -dy / l;
    pts[i].ny = dx / l;
  }
  const half = 9;
  for (let i = 0; i < SEG; i++) {
    const a = pts[i], b = pts[i + 1];
    ctx.beginPath();
    ctx.moveTo(a.x + a.nx * half, a.y + a.ny * half);
    ctx.lineTo(b.x + b.nx * half, b.y + b.ny * half);
    ctx.lineTo(b.x - b.nx * half, b.y - b.ny * half);
    ctx.lineTo(a.x - a.nx * half, a.y - a.ny * half);
    ctx.closePath();
    ctx.fillStyle = Math.floor(i / 2) % 2 === 0 ? SCARF_A : SCARF_B;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // scarf edge glow
  ctx.beginPath();
  for (let i = 0; i <= SEG; i++) ctx.lineTo(pts[i].x + pts[i].nx * half, pts[i].y + pts[i].ny * half);
  for (let i = SEG; i >= 0; i--) ctx.lineTo(pts[i].x - pts[i].nx * half, pts[i].y - pts[i].ny * half);
  ctx.closePath();
  outline('#ffffff', 2, 8);
  // fringe
  const end = pts[SEG];
  for (let f = -2; f <= 2; f++) {
    ctx.beginPath();
    const bx = end.x + end.nx * f * 3.4, by = end.y + end.ny * f * 3.4;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + 5 + Math.sin(time * 4 + f) * 1.5, by + 7);
    outline(SCARF_B, 2, 4);
  }
  };

  drawScarf();

  // ---- Needles (cross in front of the belly), behind paws
  const needle = (px: number, py: number, ang: number, color: string): void => {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const x0 = px - dx * 22, y0 = py - dy * 22;
    const x1 = px + dx * 52, y1 = py + dy * 52;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    outline(color, 3.2, 8);
    ctx.beginPath();
    ctx.arc(x1, y1, 4.2, 0, Math.PI * 2);
    fillDark(color);
    outline('#ffffff', 1.5, 4);
  };
  // left needle leans up-left→down-right; right mirrors. Tap = angle wobble.
  const pawLx = -17 + tapL * 2.5, pawLy = 24 + tapL * 3;
  const pawRx = 17 + tapR * -2.5, pawRy = 24 + tapR * 3;
  needle(pawLx, pawLy, -Math.PI * 0.72 + tapL * 0.07, '#e9fff2');
  needle(pawRx, pawRy, -Math.PI * 0.28 - tapR * 0.07, '#e9fff2');

  // knitted stitches between needles (little loops)
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(-9 + i * 6, 15 + ((i + Math.floor(k / 3)) % 2) * 2, 2.6, Math.PI, 0);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = SCARF_A;
    ctx.stroke();
  }

  // ---- Paws holding needles
  for (const [px, py] of [[pawLx, pawLy], [pawRx, pawRy]]) {
    ctx.beginPath();
    ctx.arc(px, py, 7.5, 0, Math.PI * 2);
    fillDark(FUR);
    outline(FUR_DARK, 2, 4);
    ctx.beginPath();
    ctx.arc(px - 2.5, py - 1, 1, 0, Math.PI * 2);
    ctx.arc(px + 2.5, py - 1, 1, 0, Math.PI * 2);
    ctx.fillStyle = FUR_DARK;
    ctx.fill();
  }

  // ---- Head
  const hy = -22 + Math.sin(k) * 0.8; // slight nod with the tapping
  // ears
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx * 10, hy - 18);
    ctx.lineTo(sx * 26, hy - 40);
    ctx.lineTo(sx * 30, hy - 8);
    ctx.closePath();
    fillDark('rgba(70,30,6,.95)');
    outline(FUR, 3.2, 10);
    ctx.beginPath();
    ctx.moveTo(sx * 15, hy - 18);
    ctx.lineTo(sx * 25, hy - 33);
    ctx.lineTo(sx * 26, hy - 14);
    ctx.closePath();
    ctx.fillStyle = '#ff7ab8';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(0, hy, 28, 24, 0, 0, Math.PI * 2);
  fillDark('rgba(70,30,6,.95)');
  outline(FUR, 3.5, 14);
  // forehead tabby stripes
  for (const dx of [-7, 0, 7]) {
    ctx.beginPath();
    ctx.moveTo(dx, hy - 23);
    ctx.lineTo(dx * 0.8, hy - 14);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = FUR_DARK;
    ctx.stroke();
  }
  // muzzle
  ctx.beginPath();
  ctx.ellipse(0, hy + 9, 11, 8, 0, 0, Math.PI * 2);
  ctx.fillStyle = BELLY;
  ctx.globalAlpha = 0.95;
  ctx.fill();
  ctx.globalAlpha = 1;

  // eyes: look down at the work, blink every ~3.5s
  const blinkPhase = (time % 3.5);
  const blink = blinkPhase > 3.3 ? 1 - Math.abs((blinkPhase - 3.4) / 0.1) : 0;
  const eyeOpen = Math.max(0.08, 1 - Math.max(0, blink));
  for (const sx of [-1, 1]) {
    const ex = sx * 11, ey = hy - 1;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 6, 6.6 * eyeOpen, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#d4ff3a';
    ctx.shadowColor = '#d4ff3a';
    ctx.shadowBlur = 8 * glow;
    ctx.fill();
    ctx.shadowBlur = 0;
    if (eyeOpen > 0.35) {
      ctx.beginPath();
      ctx.ellipse(ex + tapL * 0.8, ey + 1.8, 2.2, 4.2 * eyeOpen, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#0a0a14';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex - 1.2, ey - 1.2, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
    }
  }
  // nose + mouth
  ctx.beginPath();
  ctx.moveTo(-3, hy + 6);
  ctx.lineTo(3, hy + 6);
  ctx.lineTo(0, hy + 9.5);
  ctx.closePath();
  ctx.fillStyle = '#ff4fa3';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, hy + 9.5);
  ctx.lineTo(0, hy + 12);
  ctx.moveTo(-5.5, hy + 12);
  ctx.quadraticCurveTo(-2.7, hy + 15, 0, hy + 12);
  ctx.quadraticCurveTo(2.7, hy + 15, 5.5, hy + 12);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#5a1a08';
  ctx.stroke();
  // whiskers
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  for (const sx of [-1, 1]) {
    for (const dy of [-2, 2.5]) {
      ctx.beginPath();
      ctx.moveTo(sx * 11, hy + 9 + dy * 0.5);
      ctx.lineTo(sx * 30, hy + 7 + dy * 2.2);
      ctx.stroke();
    }
  }

  // ---- Letter floating between the ears
  if (o.char) {
    const ly = hy - 47 + Math.sin(time * 3) * 1.5;
    ctx.font = 'bold 30px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = t.fg;
    ctx.shadowColor = t.select.halo;
    ctx.shadowBlur = 14 * glow;
    ctx.fillText(o.char, 0, ly);
    ctx.shadowBlur = 0;
  }

  ctx.restore();
}
