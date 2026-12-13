/**
 * Smooth (non-pixelated) vector versions of the nine retro pick-ups, for A/B testing against retro.ts.
 * Same local space as the pixel sprites (about ±56 units) and the same glow colours.
 */
import { letter, type SpriteFn, type SpriteOpts } from './sprites';
import type { Theme } from './theme';

type Draw = (ctx: CanvasRenderingContext2D, time: number) => void;

const INK = '#1c0d14';

function outline(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, w = 3.5): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = w;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

function ball(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, light: string, dark: string): void {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  outline(ctx, g);
}

function shine(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = -0.6, a = 0.85): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(255,255,255,${a})`;
  ctx.fill();
}

function vgrad(ctx: CanvasRenderingContext2D, y0: number, y1: number, a: string, b: string): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  return g;
}

function eyes(ctx: CanvasRenderingContext2D, x: number, y: number, gap: number, rx = 4, ry = 7): void {
  ctx.fillStyle = INK;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + s * gap, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

const cherries: Draw = (ctx) => {
  ctx.strokeStyle = '#7a5226';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-22, 20);
  ctx.quadraticCurveTo(-18, -26, 14, -44);
  ctx.moveTo(24, 26);
  ctx.quadraticCurveTo(22, -20, 14, -44);
  ctx.stroke();
  ctx.beginPath(); // leaf
  ctx.moveTo(14, -44);
  ctx.bezierCurveTo(24, -58, 46, -54, 52, -40);
  ctx.bezierCurveTo(40, -30, 24, -32, 14, -44);
  outline(ctx, vgrad(ctx, -58, -32, '#6fe05a', '#2c9a30'), 3);
  ball(ctx, -22, 26, 22, '#ff7a6a', '#c0101c');
  ball(ctx, 24, 32, 22, '#ff7a6a', '#c0101c');
  shine(ctx, -29, 18, 5, 8);
  shine(ctx, 17, 24, 5, 8);
};

function cap(ctx: CanvasRenderingContext2D, light: string, dark: string): void {
  ctx.beginPath();
  ctx.moveTo(-48, 6);
  ctx.bezierCurveTo(-52, -34, -26, -52, 0, -52);
  ctx.bezierCurveTo(26, -52, 52, -34, 48, 6);
  ctx.bezierCurveTo(30, 12, -30, 12, -48, 6);
  ctx.closePath();
  outline(ctx, vgrad(ctx, -52, 12, light, dark));
}

function stem(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.beginPath();
  ctx.moveTo(-26, 6);
  ctx.bezierCurveTo(-26, 30, -22, 44, -10, 48);
  ctx.quadraticCurveTo(0, 52, 10, 48);
  ctx.bezierCurveTo(22, 44, 26, 30, 26, 6);
  ctx.quadraticCurveTo(0, 14, -26, 6);
  outline(ctx, vgrad(ctx, 6, 50, color, '#e8b888'));
}

const mushroom: Draw = (ctx) => {
  stem(ctx, '#fff0d0');
  eyes(ctx, 0, 26, 9);
  cap(ctx, '#ff5a4a', '#c81818');
  for (const [x, y, r] of [[-26, -8, 11], [0, -34, 12], [28, -10, 11]] as const) {
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.85, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
};

const centimushroom: Draw = (ctx) => {
  stem(ctx, '#ffe9b8');
  cap(ctx, '#ff6aa8', '#d01c6c');
  ctx.fillStyle = '#3cf0ff';
  for (const [x, y, r] of [[-26, -8, 9], [-2, -34, 9], [26, -12, 9], [4, -8, 6]] as const) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
};

const star: Draw = (ctx, time) => {
  const pulse = 0.5 + 0.5 * Math.sin(time * 8);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 24 : 54;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r + 3);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(-6, -10, 4, 0, 0, 56);
  g.addColorStop(0, pulse > 0.5 ? '#fffbd0' : '#fff2a0');
  g.addColorStop(1, pulse > 0.5 ? '#ffc400' : '#f0a000');
  outline(ctx, g, 4);
  eyes(ctx, 0, 2, 9, 4, 8);
  shine(ctx, -4, -26, 3, 6, 0.3, 0.7);
};

const heart: Draw = (ctx, time) => {
  const s = 1 + 0.06 * Math.sin(time * 6);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(0, 46);
  ctx.bezierCurveTo(-60, 6, -56, -42, -26, -42);
  ctx.bezierCurveTo(-12, -42, -2, -34, 0, -24);
  ctx.bezierCurveTo(2, -34, 12, -42, 26, -42);
  ctx.bezierCurveTo(56, -42, 60, 6, 0, 46);
  ctx.closePath();
  const g = ctx.createRadialGradient(-14, -16, 4, 0, 0, 62);
  g.addColorStop(0, '#ff7060');
  g.addColorStop(1, '#c80f1a');
  outline(ctx, g, 4);
  shine(ctx, -26, -20, 6, 12, 0.5);
};

const fireflower: Draw = (ctx, time) => {
  ctx.strokeStyle = '#1f9a2a';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(0, 52);
  ctx.stroke();
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 40);
    ctx.bezierCurveTo(s * 14, 22, s * 36, 26, s * 40, 36);
    ctx.bezierCurveTo(s * 30, 48, s * 12, 48, 0, 40);
    outline(ctx, '#2ec040', 3);
  }
  const cyc = ['#e45c10', '#fcb800', '#fff4d8'];
  const k = Math.floor(time * 6) % 3;
  const ring = (r: number, d: number, c: string, n: number): void => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + d;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r, -18 + Math.sin(a) * r, r * 0.55, 0, Math.PI * 2);
      outline(ctx, c, 3);
    }
  };
  ring(30, 0, cyc[k % 3]!, 8);
  ctx.beginPath();
  ctx.arc(0, -18, 26, 0, Math.PI * 2);
  outline(ctx, cyc[(k + 1) % 3]!, 3);
  ctx.beginPath();
  ctx.arc(0, -18, 17, 0, Math.PI * 2);
  outline(ctx, cyc[(k + 2) % 3]!, 3);
  ctx.save();
  ctx.translate(0, -18);
  eyes(ctx, 0, 0, 6, 3, 6);
  ctx.restore();
};

const strawberry: Draw = (ctx) => {
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.bezierCurveTo(22, -40, 50, -28, 46, -2);
  ctx.bezierCurveTo(42, 22, 18, 42, 0, 54);
  ctx.bezierCurveTo(-18, 42, -42, 22, -46, -2);
  ctx.bezierCurveTo(-50, -28, -22, -40, 0, -30);
  ctx.closePath();
  const g = ctx.createRadialGradient(-14, -14, 4, 0, 4, 60);
  g.addColorStop(0, '#ff6a6a');
  g.addColorStop(1, '#d4121e');
  outline(ctx, g, 4);
  ctx.fillStyle = '#ffe9a0';
  for (const [x, y] of [[-24, -10], [0, -14], [24, -10], [-14, 8], [14, 8], [-28, 12], [28, 12], [0, 18], [-8, 32], [8, 32], [0, 44]] as const) {
    ctx.beginPath();
    ctx.ellipse(x, y, 2.6, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // leafy crown
  for (const a of [-1.45, -0.75, 0.75, 1.45, 0]) {
    ctx.save();
    ctx.translate(0, -30);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(11, -10, 0, -24);
    ctx.quadraticCurveTo(-11, -10, 0, 0);
    outline(ctx, '#3cc83a', 3);
    ctx.restore();
  }
  shine(ctx, -28, -16, 4, 9, 0.5, 0.6);
};

const block: Draw = (ctx, time) => {
  ctx.translate(0, -Math.max(0, Math.sin(time * 5)) * 4);
  ctx.beginPath();
  ctx.roundRect(-44, -44, 88, 88, 9);
  outline(ctx, vgrad(ctx, -44, 44, '#ffc43a', '#e08a10'), 4.5);
  ctx.beginPath();
  ctx.roundRect(-34, -34, 68, 68, 5);
  ctx.strokeStyle = '#a05000';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#a05000';
  for (const [x, y] of [[-39, -39], [39, -39], [-39, 39], [39, 39]] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#a05000';
  ctx.fillText('?', 2, 5);
  ctx.fillStyle = '#fff4c0';
  ctx.fillText('?', 0, 2);
};

const ghost: Draw = (ctx, time) => {
  ctx.beginPath();
  ctx.moveTo(-42, 46);
  ctx.lineTo(-42, -6);
  ctx.bezierCurveTo(-42, -52, 42, -52, 42, -6);
  ctx.lineTo(42, 46);
  for (let i = 0; i < 4; i++) {
    const x0 = 42 - i * 21;
    ctx.quadraticCurveTo(x0 - 10.5, 66 + 4 * Math.sin(time * 9 + i * 1.7), x0 - 21, 46);
  }
  ctx.closePath();
  outline(ctx, vgrad(ctx, -48, 62, '#ff4a4a', '#d81414'), 4);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * 15, -8, 11, 14, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s * 15 + 3, -6, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#2121de';
    ctx.fill();
  }
};

export const SMOOTH: Record<string, { draw: Draw; glow: string }> = {
  cherries: { draw: cherries, glow: '#ff3040' },
  mushroom: { draw: mushroom, glow: '#ff5a4a' },
  star: { draw: star, glow: '#ffd23a' },
  heart: { draw: heart, glow: '#ff3a2a' },
  fireflower: { draw: fireflower, glow: '#ff7a2a' },
  strawberry: { draw: strawberry, glow: '#ff3040' },
  block: { draw: block, glow: '#ffb02a' },
  ghost: { draw: ghost, glow: '#ff2a2a' },
  centimushroom: { draw: centimushroom, glow: '#ff3c8c' },
};

function makeSmooth(name: string): SpriteFn {
  const { draw, glow } = SMOOTH[name]!;
  return (ctx: CanvasRenderingContext2D, t: Theme, o: SpriteOpts) => {
    const k = (o.scale ?? 1) * 1.15;
    ctx.save();
    ctx.translate(0, Math.sin(o.time * 3) * 3);
    ctx.scale(k, k);
    ctx.shadowColor = glow;
    ctx.shadowBlur = 16 * Math.max(0.5, t.glow);
    draw(ctx, o.time);
    ctx.restore();
    ctx.save();
    letter(ctx, t, o, -8 * 7 * (o.scale ?? 1) - 16);
    ctx.restore();
  };
}

export const SMOOTH_FNS = Object.fromEntries(Object.keys(SMOOTH).map((n) => [n, makeSmooth(n)])) as Record<string, SpriteFn>;
