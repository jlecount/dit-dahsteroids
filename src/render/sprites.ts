/**
 * Bonus sprites besides the kitten: crow, cow, toaster, disco ball, duck.
 * Same conventions as kitten.ts: neon-outlined vector art in local space (about ±70 units),
 * the caller translates; `angle` tumbles the whole sprite and `char` floats above it.
 */
import type { Theme } from './theme';

export interface SpriteOpts {
  time: number;
  angle: number;
  scale?: number;
  char?: string;
}
export type SpriteFn = (ctx: CanvasRenderingContext2D, t: Theme, o: SpriteOpts) => void;

interface Pen {
  glow: number;
  /** Fill the current path and neon-stroke it. */
  shape(fill: string, stroke: string, w?: number, blur?: number): void;
  stroke(color: string, w?: number, blur?: number): void;
  fill(color: string): void;
}

function pen(ctx: CanvasRenderingContext2D, t: Theme): Pen {
  const glow = Math.max(0.5, t.glow);
  const stroke = (color: string, w = 3, blur = 10): void => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * glow;
    ctx.stroke();
    ctx.shadowBlur = 0;
  };
  const fill = (color: string): void => {
    ctx.fillStyle = color;
    ctx.fill();
  };
  return {
    glow,
    stroke,
    fill,
    shape(f, s, w = 3, blur = 10) {
      fill(f);
      stroke(s, w, blur);
    },
  };
}

function begin(ctx: CanvasRenderingContext2D, o: SpriteOpts): void {
  ctx.save();
  ctx.rotate(o.angle);
  const s = o.scale ?? 1;
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
}

export function letter(ctx: CanvasRenderingContext2D, t: Theme, o: SpriteOpts, y: number): void {
  if (!o.char) return;
  const ly = y + Math.sin(o.time * 3) * 1.5;
  ctx.font = 'bold 30px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = t.fg;
  ctx.shadowColor = t.select.halo;
  ctx.shadowBlur = 14 * Math.max(0.5, t.glow);
  ctx.fillText(o.char, 0, ly);
  ctx.shadowBlur = 0;
}

function wing(ctx: CanvasRenderingContext2D, p: Pen, x: number, y: number, flap: number, dir: 1 | -1, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir * 1.2, 1.2);
  ctx.rotate(0.75 + flap * 0.6);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(8, -26, 34, -34, 46, -22);
  ctx.bezierCurveTo(38, -20, 36, -14, 30, -12);
  ctx.bezierCurveTo(26, -10, 24, -6, 18, -5);
  ctx.bezierCurveTo(14, -3, 8, 0, 0, 0);
  ctx.closePath();
  p.shape('rgba(235,250,255,.92)', color, 2.2, 8);
  ctx.restore();
}

// ───────────────────────────── Gentleman crow ─────────────────────────────
export const drawCrow: SpriteFn = (ctx, t, o) => {
  const p = pen(ctx, t);
  const time = o.time;
  begin(ctx, o);
  const BODY = '#2b2f5c';
  const WING = '#3d4388';
  const EDGE = '#b69cff';
  const flap = Math.sin(time * 7);
  const bob = Math.sin(time * 3.5 + 1) * 2;
  ctx.translate(0, bob);

  const wing = (fill: string, ph: number, sx: number): void => {
    ctx.save();
    ctx.translate(sx, -6);
    ctx.rotate(-0.25 + Math.sin(time * 7 + ph) * 0.75);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-10, -38, -40, -54, -64, -44);
    ctx.lineTo(-54, -37);
    ctx.lineTo(-60, -30);
    ctx.lineTo(-47, -26);
    ctx.lineTo(-50, -18);
    ctx.lineTo(-35, -14);
    ctx.lineTo(-30, -5);
    ctx.lineTo(-12, 8);
    ctx.closePath();
    p.shape(fill, EDGE, 2.5, 10);
    ctx.restore();
  };

  // far wing, a beat behind
  wing('#232850', 0.9, 4);
  // tail
  ctx.beginPath();
  ctx.moveTo(-24, 4);
  ctx.lineTo(-58, -4);
  ctx.lineTo(-52, 4);
  ctx.lineTo(-62, 12);
  ctx.lineTo(-50, 16);
  ctx.lineTo(-54, 26);
  ctx.lineTo(-24, 22);
  ctx.closePath();
  p.shape(BODY, EDGE, 2.5, 8);
  // feet tucked up
  for (const x of [-6, 8]) {
    ctx.beginPath();
    ctx.moveTo(x, 22);
    ctx.lineTo(x + 4, 32);
    ctx.moveTo(x + 4, 32);
    ctx.lineTo(x + 12, 34);
    ctx.moveTo(x + 4, 32);
    ctx.lineTo(x + 8, 38);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#ffb066';
    ctx.stroke();
  }
  // body
  ctx.beginPath();
  ctx.ellipse(2, 6, 32, 19, -0.12, 0, Math.PI * 2);
  p.shape(BODY, EDGE, 3, 12);
  // belly sheen
  ctx.beginPath();
  ctx.arc(8, 12, 14, 0.2, Math.PI - 0.6);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(190,170,255,.5)';
  ctx.stroke();

  // head
  const hx = 30;
  const hy = -12;
  ctx.beginPath();
  ctx.arc(hx, hy, 14, 0, Math.PI * 2);
  p.shape(BODY, EDGE, 3, 10);
  // beak
  ctx.beginPath();
  ctx.moveTo(hx + 9, hy - 7);
  ctx.lineTo(hx + 31, hy + 1);
  ctx.lineTo(hx + 9, hy + 6);
  ctx.closePath();
  p.shape('#1b1d33', '#ffb066', 2.2, 8);
  // stolen shiny ring, dangling from the beak
  const rx = hx + 30;
  const ry = hy + 12 + Math.sin(time * 4) * 1.5;
  ctx.beginPath();
  ctx.arc(rx, ry, 7, 0, Math.PI * 2);
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = '#ffd23a';
  ctx.shadowColor = '#ffd23a';
  ctx.shadowBlur = 10 * p.glow;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo(rx, ry - 7);
  ctx.lineTo(rx + 5, ry - 12);
  ctx.lineTo(rx, ry - 17);
  ctx.lineTo(rx - 5, ry - 12);
  ctx.closePath();
  p.shape('#8cf8ff', '#ffffff', 1.5, 8);
  const tw = (Math.sin(time * 6) + 1) / 2;
  ctx.beginPath();
  ctx.moveTo(rx + 10 - tw * 3, ry - 18);
  ctx.lineTo(rx + 10 + tw * 3, ry - 18);
  ctx.moveTo(rx + 10, ry - 18 - tw * 3);
  ctx.lineTo(rx + 10, ry - 18 + tw * 3);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  // eye: greedy glint towards the ring
  ctx.beginPath();
  ctx.arc(hx + 4, hy - 3, 5, 0, Math.PI * 2);
  p.fill('#ffe23a');
  ctx.beginPath();
  ctx.arc(hx + 6, hy - 2, 2.6, 0, Math.PI * 2);
  p.fill('#0a0a14');
  ctx.beginPath();
  ctx.arc(hx + 5, hy - 4, 1, 0, Math.PI * 2);
  p.fill('#fff');
  // monocle
  ctx.beginPath();
  ctx.arc(hx + 4, hy - 3, 8, 0, Math.PI * 2);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#ffd23a';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(hx + 4, hy + 5);
  ctx.quadraticCurveTo(hx + 2, hy + 18, hx - 8, hy + 22);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(255,210,58,.7)';
  ctx.stroke();

  // tiny top hat
  ctx.save();
  ctx.translate(hx - 3, hy - 13);
  ctx.rotate(-0.18 + flap * 0.04);
  ctx.beginPath();
  ctx.ellipse(0, 0, 16, 4.5, 0, 0, Math.PI * 2);
  p.shape('#1a1030', '#ff4fa3', 2.2, 8);
  ctx.beginPath();
  ctx.roundRect(-10, -22, 20, 22, 2);
  p.shape('#1a1030', '#ff4fa3', 2.2, 8);
  ctx.beginPath();
  ctx.roundRect(-10, -7, 20, 5, 1);
  p.fill('#ff4fa3');
  ctx.restore();

  // near wing on top
  wing(WING, 0, 2);

  letter(ctx, t, o, hy - 62);
  ctx.restore();
};

// ───────────────────────────── Cow in a UFO ─────────────────────────────
export const drawCow: SpriteFn = (ctx, t, o) => {
  const p = pen(ctx, t);
  const time = o.time;
  begin(ctx, o);
  const HULL = '#9aa7c4';
  const EDGE = '#9dffb0';
  const bob = Math.sin(time * 2.4) * 2.5;
  ctx.translate(0, bob);
  ctx.rotate(Math.sin(time * 1.7) * 0.05);

  // tractor beam shimmer
  const beam = ctx.createLinearGradient(0, 36, 0, 78);
  beam.addColorStop(0, 'rgba(157,255,176,.35)');
  beam.addColorStop(1, 'rgba(157,255,176,0)');
  ctx.beginPath();
  ctx.moveTo(-22, 36);
  ctx.lineTo(22, 36);
  ctx.lineTo(40 + Math.sin(time * 5) * 3, 78);
  ctx.lineTo(-40 - Math.sin(time * 5) * 3, 78);
  ctx.closePath();
  ctx.fillStyle = beam;
  ctx.fill();

  // lower hull
  ctx.beginPath();
  ctx.ellipse(0, 30, 28, 10, 0, 0, Math.PI * 2);
  p.shape('#6c7896', EDGE, 2.5, 8);

  // ---- the cow (head and shoulders), drawn before the dome glass
  ctx.save();
  ctx.translate(0, -12);
  ctx.scale(0.8, 0.8);
  const cx = 0;
  const cy = -6;
  // shoulders
  ctx.beginPath();
  ctx.ellipse(cx, cy + 22, 20, 13, 0, Math.PI, 0);
  p.shape('#fdfdfd', '#cfd8e8', 2, 4);
  ctx.beginPath();
  ctx.ellipse(cx - 10, cy + 20, 6, 5, 0, 0, Math.PI * 2);
  p.fill('#262a3a');
  // cowbell
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy + 19);
  ctx.lineTo(cx + 5, cy + 19);
  ctx.lineTo(cx + 7, cy + 27);
  ctx.lineTo(cx - 7, cy + 27);
  ctx.closePath();
  p.shape('#ffd23a', '#fff0a0', 1.5, 6);
  // horns
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * 10, cy - 14);
    ctx.quadraticCurveTo(cx + sx * 16, cy - 20, cx + sx * 14, cy - 28);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#f3e2b3';
    ctx.stroke();
  }
  // floppy ears
  for (const sx of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + sx * 17, cy - 6);
    ctx.rotate(sx * (0.5 + Math.sin(time * 3 + sx) * 0.12));
    ctx.beginPath();
    ctx.ellipse(sx * 5, 0, 10, 5, 0, 0, Math.PI * 2);
    p.shape(sx < 0 ? '#262a3a' : '#fdfdfd', '#cfd8e8', 2, 4);
    ctx.restore();
  }
  // head
  ctx.beginPath();
  ctx.ellipse(cx, cy, 16, 15, 0, 0, Math.PI * 2);
  p.shape('#fdfdfd', '#cfd8e8', 2.5, 6);
  // spot over one eye
  ctx.beginPath();
  ctx.ellipse(cx - 7, cy - 6, 7, 6, -0.3, 0, Math.PI * 2);
  p.fill('#262a3a');
  // muzzle
  ctx.beginPath();
  ctx.ellipse(cx, cy + 8, 11, 7.5, 0, 0, Math.PI * 2);
  p.shape('#ffb3cf', '#ff7fb0', 2, 6);
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + sx * 4, cy + 8, 1.7, 2.4, 0, 0, Math.PI * 2);
    p.fill('#a02a5a');
  }
  // eyes with pilot goggles
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + sx * 7, cy - 4, 6, 0, Math.PI * 2);
    p.shape('rgba(130,230,255,.35)', '#ff9a2a', 2.2, 6);
    ctx.beginPath();
    ctx.arc(cx + sx * 7 + 0.8, cy - 3.5, 2.4, 0, Math.PI * 2);
    p.fill('#10203a');
  }
  ctx.beginPath();
  ctx.moveTo(cx - 1, cy - 4);
  ctx.lineTo(cx + 1, cy - 4);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#ff9a2a';
  ctx.stroke();
  // hooves on the controls
  const wob = Math.sin(time * 6) * 2;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + sx * 20, cy + 26 + (sx > 0 ? wob : -wob), 4.5, 0, Math.PI * 2);
    p.shape('#262a3a', '#8896aa', 1.5, 4);
  }

  ctx.restore();

  // ---- dome glass
  ctx.beginPath();
  ctx.ellipse(0, 14, 38, 54, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(150,235,255,.16)';
  ctx.fill();
  p.stroke('#8be9ff', 2.5, 12);
  ctx.beginPath();
  ctx.ellipse(0, 14, 31, 46, 0, Math.PI * 1.12, Math.PI * 1.36);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,.7)';
  ctx.stroke();

  // saucer rim over the dome base
  ctx.beginPath();
  ctx.ellipse(0, 16, 60, 15, 0, 0, Math.PI * 2);
  p.shape(HULL, EDGE, 3, 12);
  ctx.beginPath();
  ctx.ellipse(0, 13, 52, 9, 0, Math.PI * 1.05, Math.PI * 1.95);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,.55)';
  ctx.stroke();
  // chasing rim lights
  const cols = ['#ff4fa3', '#f4ff3a', '#3cf0ff'];
  for (let i = 0; i < 7; i++) {
    const x = -42 + i * 14;
    const y = 18 + Math.cos((x / 60) * 1.45) * 3.2;
    const on = Math.floor(time * 5 + i) % 3 === 0;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = on ? cols[i % 3]! : 'rgba(30,40,70,.9)';
    ctx.shadowColor = cols[i % 3]!;
    ctx.shadowBlur = on ? 10 * p.glow : 0;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  letter(ctx, t, o, -62);
  ctx.restore();
};

// ───────────────────────────── Flying toaster ─────────────────────────────
export const drawToaster: SpriteFn = (ctx, t, o) => {
  const p = pen(ctx, t);
  const time = o.time;
  const flap = Math.sin(time * 8);
  begin(ctx, o);
  const CHROME = '#cfe3f2';
  const EDGE = '#6fe0ff';

  wing(ctx, p, -10, -8, flap, -1, EDGE);
  wing(ctx, p, 10, -8, flap, 1, EDGE);

  // toast popping out of the slots
  for (const [i, x] of [[0, -14], [1, 14]] as const) {
    const pop = Math.max(0, Math.sin(time * 2.6 + i * 2.2)) * 14;
    ctx.save();
    ctx.translate(x, -14 - pop);
    ctx.rotate((i ? 1 : -1) * 0.1 * Math.sin(time * 3));
    ctx.beginPath();
    ctx.moveTo(-11, 10);
    ctx.lineTo(-11, -4);
    ctx.bezierCurveTo(-16, -8, -12, -20, -3, -17);
    ctx.bezierCurveTo(0, -21, 2, -21, 3, -17);
    ctx.bezierCurveTo(12, -20, 16, -8, 11, -4);
    ctx.lineTo(11, 10);
    ctx.closePath();
    p.shape('#e9a85c', '#ffd28a', 2.2, 8);
    ctx.beginPath();
    ctx.roundRect(-7, -12, 14, 15, 4);
    ctx.fillStyle = 'rgba(255,224,160,.75)';
    ctx.fill();
    ctx.restore();
  }
  // body
  ctx.beginPath();
  ctx.roundRect(-40, -8, 80, 44, 12);
  p.shape(CHROME, EDGE, 3, 12);
  // shiny highlight
  ctx.beginPath();
  ctx.moveTo(-32, 4);
  ctx.lineTo(-10, 4);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.stroke();
  // slot shadows at the top edge
  for (const x of [-14, 14]) {
    ctx.beginPath();
    ctx.roundRect(x - 13, -10, 26, 6, 3);
    p.fill('#18283a');
  }
  // dial + lever
  ctx.beginPath();
  ctx.arc(26, 20, 6, 0, Math.PI * 2);
  p.shape('#18283a', '#ff4fa3', 2, 6);
  ctx.beginPath();
  ctx.moveTo(26, 20);
  ctx.lineTo(26 + Math.cos(time) * 4.5, 20 + Math.sin(time) * 4.5);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#f4ff3a';
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(-38, 12, 12, 6, 3);
  p.fill('#ff4fa3');
  // happy face
  for (const ex of [-8, 8]) {
    ctx.beginPath();
    ctx.arc(ex, 16, 2.6, 0, Math.PI * 2);
    p.fill('#10203a');
  }
  ctx.beginPath();
  ctx.arc(0, 19, 5, 0.2, Math.PI - 0.2);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#10203a';
  ctx.stroke();
  // feet
  for (const x of [-28, 28]) {
    ctx.beginPath();
    ctx.roundRect(x - 7, 36, 14, 5, 2);
    p.fill('#18283a');
  }

  letter(ctx, t, o, -64);
  ctx.restore();
};

// ───────────────────────────── Disco ball ─────────────────────────────
export const drawDisco: SpriteFn = (ctx, t, o) => {
  const p = pen(ctx, t);
  const time = o.time;
  begin(ctx, o);
  const R = 36;
  const cy = 4;
  ctx.translate(0, cy);

  // coloured light spots flung outward
  for (let i = 0; i < 10; i++) {
    const a = time * 0.7 + (i / 10) * Math.PI * 2;
    const d = R + 20 + ((i * 7) % 5) * 6;
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    const col = ['#ff4fa3', '#f4ff3a', '#3cf0ff', '#8cff5a'][i % 4]!;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (R + 4), Math.sin(a) * (R + 4));
    ctx.lineTo(x, y);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 10 * p.glow;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // chain + motor cap
  ctx.beginPath();
  ctx.moveTo(0, -R - 26);
  ctx.lineTo(0, -R + 2);
  ctx.lineWidth = 2.5;
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = '#dfe8f5';
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.roundRect(-8, -R - 8, 16, 8, 2);
  p.shape('#8896aa', '#e6f4ff', 2, 6);

  // ball: silver base, then a grid of square mirror tiles that wrap around it
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  p.shape('#c9d6e6', '#ffffff', 3, 14);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.5, 0, Math.PI * 2);
  ctx.clip();
  const cols = 12;
  const rows = 9;
  const roll = time * 1.2;
  for (let r = 0; r < rows; r++) {
    const lat0 = -Math.PI / 2 + (r / rows) * Math.PI;
    const lat1 = -Math.PI / 2 + ((r + 1) / rows) * Math.PI;
    for (let c = 0; c < cols; c++) {
      const lon0 = roll + (c / cols) * Math.PI * 2;
      const lon1 = roll + ((c + 1) / cols) * Math.PI * 2;
      if (Math.cos((lon0 + lon1) / 2) < -0.05) continue;
      const g = 0.18; // gap between tiles
      const la0 = lat0 + (lat1 - lat0) * g;
      const la1 = lat1 - (lat1 - lat0) * g;
      const lo0 = lon0 + (lon1 - lon0) * g;
      const lo1 = lon1 - (lon1 - lon0) * g;
      ctx.beginPath();
      for (const [k, [lo, la]] of ([[lo0, la0], [lo1, la0], [lo1, la1], [lo0, la1]] as const).entries()) {
        const x = Math.sin(lo) * Math.cos(la) * R;
        const y = Math.sin(la) * R;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      // Each tile flashes at its own time: mostly silver, now and then a hot spot of colour.
      const flash = Math.max(0, Math.sin(time * 4.5 + r * 2.9 + c * 1.3));
      const lit = flash > 0.93;
      const base = 62 + ((r * 5 + c * 3) % 4) * 6;
      ctx.fillStyle = lit ? `hsl(${(c * 70 + r * 40) % 360},95%,72%)` : `hsl(215,18%,${base}%)`;
      ctx.fill();
    }
  }
  // sphere shading + specular
  const sh = ctx.createRadialGradient(-13, -15, 3, 0, 0, R);
  sh.addColorStop(0, 'rgba(255,255,255,.45)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(10,20,50,.55)');
  ctx.fillStyle = sh;
  ctx.fillRect(-R, -R, R * 2, R * 2);
  ctx.restore();

  // glints on the surface
  for (let i = 0; i < 4; i++) {
    const a = i * 2.1 + time * 0.8;
    const rr = R * (0.35 + 0.5 * ((i * 0.37) % 1));
    const x = Math.cos(a) * rr * 0.9;
    const y = Math.sin(a) * rr * 0.9;
    const s = 3 + ((Math.sin(time * 6 + i * 2) + 1) / 2) * 6;
    ctx.beginPath();
    ctx.moveTo(x - s, y);
    ctx.lineTo(x + s, y);
    ctx.moveTo(x, y - s);
    ctx.lineTo(x, y + s);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 8 * p.glow;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  letter(ctx, t, o, -R - 46);
  ctx.restore();
};

// ───────────────────────────── Rubber duck in a spacesuit ─────────────────────────────
export const drawDuck: SpriteFn = (ctx, t, o) => {
  const p = pen(ctx, t);
  const time = o.time;
  begin(ctx, o);
  const YEL = '#ffe23a';
  const YEL_D = '#e8b81a';
  const SUIT = '#f2f6fb';
  const bob = Math.sin(time * 2) * 2;
  ctx.translate(0, bob);

  // jet pack puffs
  for (let i = 0; i < 4; i++) {
    const ph = (time * 1.6 + i / 4) % 1;
    ctx.beginPath();
    ctx.arc(-40 - ph * 26, 20 + Math.sin(ph * 7 + i) * 4, 5 - ph * 3.5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,${Math.round(190 - ph * 120)},80,${0.85 * (1 - ph)})`;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.roundRect(-44, 4, 14, 28, 5);
  p.shape('#8896aa', '#cfdcf0', 2.2, 6);

  // tail feathers
  ctx.beginPath();
  ctx.moveTo(-30, 24);
  ctx.quadraticCurveTo(-46, 18, -42, 8);
  ctx.quadraticCurveTo(-32, 12, -26, 16);
  p.shape(YEL, YEL_D, 2, 6);
  // body suit (rubber-duck round)
  ctx.beginPath();
  ctx.ellipse(0, 20, 34, 26, 0, 0, Math.PI * 2);
  p.shape(SUIT, '#9fe7ff', 3, 12);
  // suit stripe + chest panel
  ctx.beginPath();
  ctx.roundRect(-10, 16, 22, 14, 3);
  p.shape('#223049', '#ff4fa3', 2, 6);
  for (const [x, c] of [[-4, '#f4ff3a'], [3, '#3cf0ff'], [9, '#ff4fa3']] as const) {
    ctx.beginPath();
    ctx.arc(x, 23, 1.8, 0, Math.PI * 2);
    p.fill(c);
  }
  // flipper arm waving + webbed boots
  const wv = Math.sin(time * 5) * 0.35;
  ctx.save();
  ctx.translate(28, 14);
  ctx.rotate(-0.9 + wv);
  ctx.beginPath();
  ctx.ellipse(10, 0, 13, 6, 0, 0, Math.PI * 2);
  p.shape(SUIT, '#9fe7ff', 2.2, 6);
  ctx.beginPath();
  ctx.arc(22, 0, 5, 0, Math.PI * 2);
  p.shape('#ffd0ec', '#ff9fd0', 1.8, 4);
  ctx.restore();
  for (const x of [-12, 12]) {
    ctx.beginPath();
    ctx.moveTo(x - 9, 43);
    ctx.lineTo(x + 11, 43);
    ctx.lineTo(x + 8, 49);
    ctx.lineTo(x - 6, 49);
    ctx.closePath();
    p.shape(YEL_D, '#ffe97a', 2, 6);
  }

  // head (overlarge, inside the bubble)
  const hy = -24;
  ctx.beginPath();
  ctx.arc(0, hy, 24, 0, Math.PI * 2);
  p.shape(YEL, YEL_D, 2, 6);
  // head tuft
  ctx.beginPath();
  ctx.moveTo(-2, hy - 23);
  ctx.quadraticCurveTo(-8, hy - 34, 0, hy - 36);
  ctx.quadraticCurveTo(-1, hy - 30, 4, hy - 26);
  p.shape(YEL, YEL_D, 1.8, 4);
  // bill
  ctx.beginPath();
  ctx.ellipse(18, hy + 8, 17, 8, 0.12, 0, Math.PI * 2);
  p.shape('#ff9a2a', '#ffd08a', 2.2, 6);
  ctx.beginPath();
  ctx.moveTo(6, hy + 8);
  ctx.lineTo(32, hy + 9);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#a24d08';
  ctx.stroke();
  // eye, with a blink
  const blink = (time % 3.4) < 0.14;
  if (blink) {
    ctx.beginPath();
    ctx.moveTo(4, hy - 5);
    ctx.lineTo(14, hy - 5);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#10203a';
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(9, hy - 5, 4.4, 0, Math.PI * 2);
    p.fill('#10203a');
    ctx.beginPath();
    ctx.arc(10.4, hy - 6.4, 1.4, 0, Math.PI * 2);
    p.fill('#fff');
  }
  // cheek
  ctx.beginPath();
  ctx.arc(-4, hy + 8, 4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,120,120,.5)';
  ctx.fill();
  // helmet bubble: noticeably too big
  ctx.beginPath();
  ctx.arc(2, hy - 1, 35, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(130,230,255,.12)';
  ctx.fill();
  p.stroke('#8be9ff', 3, 14);
  ctx.beginPath();
  ctx.arc(2, hy - 1, 28, Math.PI * 1.08, Math.PI * 1.42);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(255,255,255,.75)';
  ctx.stroke();
  // collar ring
  ctx.beginPath();
  ctx.ellipse(0, 8, 24, 6, 0, 0, Math.PI * 2);
  p.shape('#aab6c8', '#e8f1ff', 2.2, 6);
  // antenna
  ctx.beginPath();
  ctx.moveTo(-18, hy - 28);
  ctx.lineTo(-24, hy - 46);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#cfdcf0';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-24, hy - 48, 3.4, 0, Math.PI * 2);
  p.shape(Math.sin(time * 6) > 0 ? '#ff4fa3' : '#5a1a40', '#ff9fd0', 1.5, 8);

  letter(ctx, t, o, hy - 62);
  ctx.restore();
};

export const SPRITE_FNS = {
  crow: drawCrow,
  cow: drawCow,
  toaster: drawToaster,
  disco: drawDisco,
  duck: drawDuck,
} as const;
