/**
 * Bonus sprites drawn as 16×16 pixel art in the spirit of classic arcade/console pick-ups.
 * Each is an ASCII grid plus a palette, baked once to a tiny canvas and scaled up without smoothing.
 * Variants (frame index → palette overrides, or a mutator) give the flashing/animated ones.
 */
import { letter, type SpriteFn, type SpriteOpts } from './sprites';
import type { Theme } from './theme';

type Pal = Record<string, string>;
interface RetroDef {
  rows: string[];
  pal: Pal;
  /** Colour of the glow around the sprite. */
  glow: string;
  /** Number of animation frames and how fast they advance (frames per second). */
  frames?: number;
  fps?: number;
  /** Per-frame tweak: palette overrides and/or grid edits. */
  variant?: (frame: number, pal: Pal, grid: string[][]) => void;
}

const BLANK = '................';

export const RETRO: Record<string, RetroDef> = {
  cherries: {
    glow: '#ff3040',
    pal: { R: '#ff2a2a', W: '#ffffff', D: '#a01020', G: '#34c030', S: '#b07a35' },
    rows: [
      '..........GG....',
      '.........GGGG...',
      '........SGGG....',
      '.......S.S......',
      '......S..S......',
      '.....S....S.....',
      '....S.....S.....',
      '...S.......S....',
      '..RRRR.....S....',
      '.RRRRRR..RRRR...',
      'RRWRRRRRRRRRRRR.',
      'RRWRRRDRRWRRRRD.',
      'RRRRRRDRRRRRRRD.',
      '.RRRRDD.RRRRRDD.',
      '..RRDD..RRRRDD..',
      '.........RDDD...',
    ],
  },
  mushroom: {
    glow: '#ff5a4a',
    pal: { k: '#000000', R: '#e52521', W: '#ffffff', C: '#fcd8a8', e: '#000000' },
    rows: [
      BLANK,
      '.....kkkkkk.....',
      '...kkRRWWRRkk...',
      '..kRRRWWWWRRRk..',
      '.kRRWWRRRRWWRRk.',
      '.kRWWWRRRRWWWRk.',
      'kRRWWWRRRRWWWRRk',
      'kRRRWWRRRRWWRRRk',
      'kRRRRRRRRRRRRRRk',
      '.kkkkkkkkkkkkkk.',
      '..kCCCCCCCCCCk..',
      '..kCCeCCCCeCCk..',
      '..kCCeCCCCeCCk..',
      '..kCCCCCCCCCCk..',
      '...kkCCCCCCkk...',
      '.....kkkkkk.....',
    ],
  },
  star: {
    glow: '#ffd23a',
    pal: { k: '#000000', Y: '#fcc400', e: '#000000' },
    frames: 4,
    fps: 8,
    variant: (f, pal) => {
      pal.Y = ['#fcc400', '#f8f8f8', '#e45c10', '#fcd860'][f]!;
    },
    rows: [
      '.......kk.......',
      '......kYYk......',
      '......kYYk......',
      '.....kYYYYk.....',
      'kkkkkkYYYYkkkkkk',
      'kYYYYYYYYYYYYYYk',
      '.kYYYYeYYeYYYYk.',
      '.kYYYYeYYeYYYYk.',
      '..kYYYYYYYYYYk..',
      '..kYYYYYYYYYYk..',
      '...kYYYYYYYYk...',
      '...kYYYkkYYYk...',
      '..kYYYk..kYYYk..',
      '..kYYk....kYYk..',
      '..kkk......kkk..',
      BLANK,
    ],
  },
  heart: {
    glow: '#ff3a2a',
    pal: { k: '#000000', R: '#d82800', W: '#fcfcfc' },
    frames: 2,
    fps: 3,
    variant: (f, pal) => {
      if (f) pal.R = '#fc7460';
    },
    rows: [
      BLANK,
      '..kkkk....kkkk..',
      '.kRRRRk..kRRRRk.',
      'kRRWWRRkkRRRRRRk',
      'kRWWRRRRRRRRRRRk',
      'kRWRRRRRRRRRRRRk',
      'kRRRRRRRRRRRRRRk',
      'kRRRRRRRRRRRRRRk',
      '.kRRRRRRRRRRRRk.',
      '..kRRRRRRRRRRk..',
      '...kRRRRRRRRk...',
      '....kRRRRRRk....',
      '.....kRRRRk.....',
      '......kRRk......',
      '.......kk.......',
      BLANK,
    ],
  },
  fireflower: {
    glow: '#ff7a2a',
    pal: { k: '#000000', R: '#e45c10', Y: '#fcb800', W: '#fcfcfc', O: '#d82800', G: '#00a800' },
    frames: 4,
    fps: 7,
    variant: (f, pal) => {
      const cyc = [
        ['#e45c10', '#fcb800', '#fcfcfc', '#d82800'],
        ['#d82800', '#fcfcfc', '#fcb800', '#e45c10'],
        ['#fcb800', '#d82800', '#e45c10', '#fcfcfc'],
        ['#fcfcfc', '#e45c10', '#d82800', '#fcb800'],
      ][f]!;
      [pal.R, pal.Y, pal.W, pal.O] = cyc as [string, string, string, string];
    },
    rows: [
      '......kkkk......',
      '....kkRRRRkk....',
      '...kRRYYYYRRk...',
      '..kRYYWWWWYYRk..',
      '..kRYWWOOWWYRk..',
      '..kRYWOOOOWYRk..',
      '..kRYWWOOWWYRk..',
      '..kRRYYYYYYRRk..',
      '...kkRRRRRRkk...',
      '....kkkGGkkk....',
      '.kkk..kGGk..kkk.',
      'kGGGkkkGGkkkGGGk',
      'kGGGGGkGGkGGGGGk',
      '.kGGGGkGGkGGGGk.',
      '..kkkkkGGkkkkk..',
      '......kkkk......',
    ],
  },
  strawberry: {
    glow: '#ff3040',
    pal: { k: '#000000', G: '#34c030', R: '#ff2a2a', W: '#ffffff' },
    rows: [
      '.......kk.......',
      '......kGGk......',
      '...kk.kGGk.kk...',
      '..kGGkkGGkkGGk..',
      '...kGGGGGGGGk...',
      '..kkRRGGGGRRkk..',
      '.kRRRRkGGkRRRRk.',
      '.kRRWRRRRRRWRRk.',
      '.kRRRRRWRRRRRRk.',
      '.kRWRRRRRRWRRRk.',
      '..kRRRRWRRRRRk..',
      '..kRRWRRRRWRRk..',
      '...kRRRRWRRRk...',
      '....kRRRRRRk....',
      '.....kkRRkk.....',
      '.......kk.......',
    ],
  },
  block: {
    glow: '#ffb02a',
    pal: { k: '#000000', O: '#f0a020', D: '#a05000', W: '#fcf0b0' },
    rows: [
      'kkkkkkkkkkkkkkkk',
      'kOOOOOOOOOOOOOOk',
      'kODOOOOOOOOOODOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kOOOOOOOOOOOOOOk',
      'kODOOOOOOOOOODOk',
      'kDDDDDDDDDDDDDDk',
      'kkkkkkkkkkkkkkkk',
    ],
    frames: 1,
    variant: (_f, _pal, g) => {
      const q = ['.WWWW.', 'WW..WW', 'WW..WW', '....WW', '...WW.', '..WW..', '..WW..', '......', '..WW..'];
      q.forEach((row, y) => {
        [...row].forEach((c, x) => {
          if (c === 'W' && g[3 + y + 1]![5 + x + 1] === 'O') g[3 + y + 1]![5 + x + 1] = 'D';
        });
      });
      q.forEach((row, y) => {
        [...row].forEach((c, x) => {
          if (c === 'W') g[3 + y]![5 + x] = 'W';
        });
      });
    },
  },
  ghost: {
    glow: '#ff2a2a',
    pal: { R: '#ff1a1a', W: '#ffffff', B: '#2121de' },
    frames: 2,
    fps: 5,
    variant: (f, _pal, g) => {
      const bottom = f ? '..RRR.RRRR.RRR..' : '.RR..RRRRRR..RR.';
      g[14] = [...bottom];
    },
    rows: [
      BLANK,
      '.....RRRRRR.....',
      '...RRRRRRRRRR...',
      '..RRRRRRRRRRRR..',
      '.RRRWWRRRRWWRRR.',
      '.RRWWWWRRWWWWRR.',
      '.RRWWBBRRWWBBRR.',
      '.RRRWBBRRRWBBRR.',
      '.RRRRRRRRRRRRRR.',
      '.RRRRRRRRRRRRRR.',
      '.RRRRRRRRRRRRRR.',
      '.RRRRRRRRRRRRRR.',
      '.RRRRRRRRRRRRRR.',
      '.RRRRRRRRRRRRRR.',
      '.RR..RRRRRR..RR.',
      BLANK,
    ],
  },
  centimushroom: {
    glow: '#ff3c8c',
    pal: { M: '#ff3c8c', C: '#3cf0ff', S: '#ffe0a0' },
    rows: [
      BLANK,
      BLANK,
      BLANK,
      '.....MMMMMM.....',
      '...MMMMMMMMMM...',
      '..MMCCMMMMCCMM..',
      '.MMMCCMMMMCCMMM.',
      '.MMMMMMCCMMMMMM.',
      'MMCCMMMCCMMMCCMM',
      'MMCCMMMMMMMMCCMM',
      'MMMMMMMMMMMMMMMM',
      '.....SSSSSS.....',
      '.....SSSSSS.....',
      '.....SSSSSS.....',
      '....SSSSSSSS....',
      BLANK,
    ],
  },
};

export type RetroName = keyof typeof RETRO;

const cache = new Map<string, HTMLCanvasElement>();

function bake(name: string, frame: number): HTMLCanvasElement {
  const key = `${name}:${frame}`;
  let cv = cache.get(key);
  if (cv) return cv;
  const def = RETRO[name]!;
  const pal = { ...def.pal };
  const grid = def.rows.map((r) => [...r]);
  def.variant?.(frame, pal, grid);
  cv = document.createElement('canvas');
  cv.width = 16;
  cv.height = 16;
  const c = cv.getContext('2d')!;
  grid.forEach((row, y) =>
    row.forEach((ch, x) => {
      const col = pal[ch];
      if (!col) return;
      c.fillStyle = col;
      c.fillRect(x, y, 1, 1);
    }),
  );
  cache.set(key, cv);
  return cv;
}

function makeRetro(name: string): SpriteFn {
  const def = RETRO[name]!;
  return (ctx: CanvasRenderingContext2D, t: Theme, o: SpriteOpts) => {
    const px = 7 * (o.scale ?? 1);
    const frame = def.frames ? Math.floor(o.time * (def.fps ?? 6)) % def.frames : 0;
    const img = bake(name, frame);
    const bob = Math.sin(o.time * 3) * 3;
    ctx.save();
    ctx.translate(0, bob);
    ctx.imageSmoothingEnabled = false;
    ctx.shadowColor = def.glow;
    ctx.shadowBlur = 16 * Math.max(0.5, t.glow);
    ctx.drawImage(img, -8 * px, -8 * px, 16 * px, 16 * px);
    ctx.shadowBlur = 0;
    ctx.restore();
    ctx.save();
    letter(ctx, t, o, -8 * px - 16);
    ctx.restore();
  };
}

export const RETRO_FNS = Object.fromEntries(Object.keys(RETRO).map((n) => [n, makeRetro(n)])) as Record<RetroName, SpriteFn>;
