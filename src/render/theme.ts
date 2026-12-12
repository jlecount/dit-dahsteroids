export interface Theme {
  id: string;
  name: string;
  /** Glow strength multiplier (light themes want less). */
  glow: number;
  bg: string;
  fg: string;
  dim: string;
  edge: string;
  panel: string;
  nebulae: [x: number, y: number, r: number, color: string, alpha: number][];
  stars: string[];
  ship: { stroke: string; glow: string; flame1: string; flame2: string };
  asteroids: string[];
  select: { halo: string; outline: string };
  gold: string;
  mode: string;
  wpm: string;
  ref: { color: string; tint: string; panel: string; text: string };
  shield: string;
  danger: string;
  boomA: string[];
  boomB: string[];
}

export const THEMES: Theme[] = [
  {
    id: 'candy', name: 'Poison Candy', glow: 1,
    bg: '#04201a', fg: '#f1fff6', dim: '#9fe0bd', edge: '#1fa86a', panel: 'rgba(3,28,20,.85)',
    nebulae: [[230, 150, 520, '#0f9d58', 0.34], [1060, 580, 560, '#0d6b8f', 0.3], [820, 40, 330, '#ff4fa3', 0.16], [130, 670, 330, '#d4ff3a', 0.12], [640, 380, 420, '#0a4a2a', 0.25]],
    stars: ['#ffffff', '#ffd1ec', '#d9ffe6', '#fff7b0', '#c8f4ff'],
    ship: { stroke: '#e9fff2', glow: '#5dffa8', flame1: '#ff4fa3', flame2: '#fff35a' },
    asteroids: ['#ff4fa3', '#ff8a3c', '#ff7ad9', '#ffb184', '#ff6b8a'],
    select: { halo: '#f4ff3a', outline: '#ffffff' },
    gold: '#f4ff3a', mode: '#7dffc4', wpm: '#ff8a3c',
    ref: { color: '#3d7bff', tint: 'rgba(40,90,255,.18)', panel: 'rgba(6,20,90,.95)', text: '#dfe8ff' },
    shield: '#3cf0ff', danger: '#ff2d2d',
    boomA: ['#ffffff', '#f4ff3a', '#ff8a3c', '#ff4fa3'], boomB: ['#ffffff', '#7dffc4', '#3cf0ff', '#ff4fa3'],
  },
  {
    id: 'sunset', name: 'Sunset Cabinet', glow: 1,
    bg: '#150805', fg: '#ffeccc', dim: '#e0b48a', edge: '#7a3a1c', panel: 'rgba(24,9,4,.84)',
    nebulae: [[230, 150, 520, '#c2410c', 0.34], [1060, 580, 560, '#8f1d4f', 0.32], [820, 40, 330, '#ffb000', 0.12], [130, 670, 330, '#ff5a1f', 0.14], [640, 380, 420, '#5a1a08', 0.2]],
    stars: ['#fff3d6', '#ffd9a0', '#ffc2a0', '#ffe9b0', '#ffffff'],
    ship: { stroke: '#ffe9b0', glow: '#ffb000', flame1: '#ff6a1f', flame2: '#fff0a0' },
    asteroids: ['#ff9a1f', '#ffc247', '#ff7a45', '#e6a86a', '#ffb48a'],
    select: { halo: '#fff3c8', outline: '#ffffff' },
    gold: '#ffd34d', mode: '#ffb866', wpm: '#ff9a1f',
    ref: { color: '#39ff5a', tint: 'rgba(40,255,90,.12)', panel: 'rgba(2,26,8,.95)', text: '#c8ffc0' },
    shield: '#35e8ff', danger: '#ff2b2b',
    boomA: ['#ffffff', '#fff0a0', '#ff9a1f', '#c2410c'], boomB: ['#ffffff', '#ffe9b0', '#ff5a1f', '#7a1d0a'],
  },
  {
    id: 'sonar', name: 'Sonar Deep', glow: 1,
    bg: '#021218', fg: '#e3f8ff', dim: '#8fcbd9', edge: '#1d6a7c', panel: 'rgba(2,22,30,.84)',
    nebulae: [[230, 150, 520, '#0e7490', 0.38], [1060, 580, 560, '#0b3d91', 0.34], [820, 40, 330, '#2dd4bf', 0.12], [130, 670, 330, '#38bdf8', 0.12], [640, 380, 420, '#064e3b', 0.2]],
    stars: ['#e6fbff', '#a8e8ff', '#b6ffe8', '#d2f1ff', '#ffffff'],
    ship: { stroke: '#d9fcff', glow: '#4ee3ff', flame1: '#ffb23a', flame2: '#fff2a8' },
    asteroids: ['#2dd4bf', '#38bdf8', '#7ee8b5', '#60a5fa', '#a5f3fc'],
    select: { halo: '#fff7a8', outline: '#ffffff' },
    gold: '#f6f2b0', mode: '#8fe9ff', wpm: '#7ee8b5',
    ref: { color: '#ffa51f', tint: 'rgba(255,150,20,.13)', panel: 'rgba(40,20,0,.95)', text: '#ffe2b0' },
    shield: '#b79bff', danger: '#ff3550',
    boomA: ['#ffffff', '#bff6ff', '#38bdf8', '#0b3d91'], boomB: ['#ffffff', '#d6ffe9', '#2dd4bf', '#064e3b'],
  },
  {
    id: 'klein', name: 'Klein Signal', glow: 0.8,
    bg: '#0a22e0', fg: '#ffffff', dim: '#d2dbff', edge: '#8fa3ff', panel: 'rgba(4,10,90,.9)',
    nebulae: [[230, 150, 520, '#2b4dff', 0.5], [1060, 580, 560, '#000a8a', 0.55], [820, 40, 330, '#ff2d95', 0.15], [130, 670, 330, '#00e5ff', 0.12], [640, 380, 420, '#0010a0', 0.3]],
    stars: ['#ffffff', '#ffffff', '#ffe600', '#ffffff', '#ffb3d9'],
    ship: { stroke: '#ffffff', glow: '#ffffff', flame1: '#ffe600', flame2: '#ff2d95' },
    asteroids: ['#ff7ab8', '#8ff0ff', '#ffb36b', '#b9c6ff', '#9dffcf'],
    select: { halo: '#ffe600', outline: '#ffffff' },
    gold: '#ffe600', mode: '#8ff0ff', wpm: '#ffb36b',
    ref: { color: '#ffffff', tint: 'rgba(0,0,0,.5)', panel: 'rgba(0,0,0,.95)', text: '#ffffff' },
    shield: '#00ff9d', danger: '#ff3b14',
    boomA: ['#ffffff', '#ffe600', '#ff7ab8', '#2b4dff'], boomB: ['#ffffff', '#8ff0ff', '#00ff9d', '#2b4dff'],
  },
  {
    id: 'plotter', name: 'Pen Plotter', glow: 0.25,
    bg: '#f1e8cf', fg: '#1a1530', dim: '#4a4268', edge: '#1a1530', panel: 'rgba(250,244,226,.9)',
    nebulae: [[230, 150, 520, '#ffb38a', 0.35], [1060, 580, 560, '#8ec5e8', 0.38], [820, 40, 330, '#f6a6c1', 0.25], [130, 670, 330, '#b9d98a', 0.3], [640, 380, 420, '#e8d59a', 0.3]],
    stars: ['#1a1f3a', '#3a2f5a', '#1f3a4a', '#4a3a2a', '#1a1a1a'],
    ship: { stroke: '#14122b', glow: '#14122b', flame1: '#ff4d00', flame2: '#ffb000' },
    asteroids: ['#2b3fb8', '#0b7a75', '#8a2b7a', '#5e6b12', '#4a5a78'],
    select: { halo: '#ff7a00', outline: '#000000' },
    gold: '#7a2e00', mode: '#14409c', wpm: '#7a2e00',
    ref: { color: '#1f3fff', tint: 'rgba(31,63,255,.16)', panel: 'rgba(12,24,110,.96)', text: '#ffffff' },
    shield: '#00964f', danger: '#d4001f',
    boomA: ['#ffe600', '#ff7a00', '#d4001f', '#5a0a1a'], boomB: ['#ffe600', '#ff2e93', '#8a2b7a', '#2b3fb8'],
  },
];

export const DEFAULT_THEME_ID = 'candy';

export function themeById(id: string | null | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]!;
}

/** Push theme colours into CSS variables for the HTML UI. */
export function applyThemeVars(t: Theme, root: HTMLElement = document.documentElement): void {
  const v: Record<string, string> = {
    bg: t.bg, fg: t.fg, dim: t.dim, edge: t.edge, panel: t.panel, gold: t.gold, mode: t.mode,
    wpm: t.wpm, danger: t.danger, shield: t.shield, accent: t.asteroids[0]!, halo: t.select.halo,
    'ref-color': t.ref.color, 'ref-panel': t.ref.panel, 'ref-text': t.ref.text, 'ref-tint': t.ref.tint,
  };
  for (const [k, val] of Object.entries(v)) root.style.setProperty(`--${k}`, val);
}
