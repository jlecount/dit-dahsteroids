import type { Config } from './config';
import { CwAudio } from './cw/audio';
import { Director } from './director';
import { Engine } from './game/engine';
import { Renderer } from './render/renderer';
import { applyThemeVars, themeById } from './render/theme';
import { TrainingLog } from './training/log';
import { gameOverPanel, pausedPanel, settingsPanel, startPanel } from './ui/panels';
import { loadConfig, loadThemeId, saveConfig, saveThemeId } from './ui/storage';

/** TODO: replace with the real repository URL once one exists (AGPL source offer). */
const SOURCE_URL = 'https://github.com/jlecount/dit-dahsteroids';

const WORLD = { width: 1280, height: 720 };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let config: Config = loadConfig();
let theme = themeById(loadThemeId());
const renderer = new Renderer($<HTMLCanvasElement>('game'), theme);
const overlay = $('overlay');

let audio: CwAudio | null = null;
let director: Director | null = null;
let engine: Engine | null = null;
let log = new TrainingLog();
let state: 'menu' | 'playing' | 'paused' | 'over' = 'menu';
let referenceMode = false;
let lastLookup = '';
let thrustAt = -10;
let thrustDir: 1 | -1 = 1;
let last = performance.now();
let wall = 0;

$<HTMLAnchorElement>('source-link').href = SOURCE_URL;

function applyTheme(): void {
  applyThemeVars(theme);
  renderer.setTheme(theme);
}

function show(panel: HTMLElement | null): void {
  overlay.replaceChildren(...(panel ? [panel] : []));
}

function updateHud(): void {
  $('score').textContent = String(engine?.score ?? 0);
  $('lives').textContent = '▲'.repeat(Math.max(0, engine?.lives ?? 0)) || '—';
  $('mode').textContent =
    (config.mode === 'receive' ? 'RECEIVE' : 'VISIBLE') + (config.playback === 'once' ? ' · ONCE' : ' · REPEAT');
  $('wpm').textContent = String(config.wpm);
  $('refflag').hidden = !referenceMode;
}

function newGame(): void {
  if (!audio) {
    audio = new CwAudio();
  }
  void audio.resume();
  audio.setVolume(config.volume);
  director?.stopAll();
  log = new TrainingLog();
  director = new Director(audio.createSink(), audio.createSink(), audio, log, config);
  const d = director;
  engine = new Engine(config, WORLD, Math.random, {
    selected: (a) => d.select(a),
    gameOver: () => {
      d.stopAll();
      state = 'over';
      referenceMode = false;
      d.setReferenceMode(false);
      show(gameOverPanel(engine!.score, log, newGame, openSettings));
    },
  });
  referenceMode = false;
  lastLookup = '';
  state = 'playing';
  show(null);
}

function openSettings(): void {
  if (state === 'playing') state = 'paused';
  const resumeState = engine && !engine.gameOver ? 'paused' : state;
  show(
    settingsPanel(
      config,
      theme.id,
      (next, themeId) => {
        config = next;
        saveConfig(config);
        theme = themeById(themeId);
        saveThemeId(theme.id);
        applyTheme();
        audio?.setVolume(config.volume);
        engine?.setConfig(config);
        director?.setConfig(config);
        if (engine && !engine.gameOver) resume();
        else show(state === 'over' ? gameOverPanel(engine!.score, log, newGame, openSettings) : startPanel(newGame, openSettings));
      },
      () => {
        if (resumeState === 'paused') show(pausedPanel(resume, openSettings));
        else show(state === 'over' ? gameOverPanel(engine!.score, log, newGame, openSettings) : startPanel(newGame, openSettings));
      },
    ),
  );
}

function pause(): void {
  if (state !== 'playing') return;
  state = 'paused';
  director?.stopAll();
  show(pausedPanel(resume, openSettings));
}

function resume(): void {
  if (state !== 'paused' || !engine) return;
  state = 'playing';
  show(null);
  // Re-announce the selection so the target's tone restarts after a pause.
  director?.select(engine.selected);
  last = performance.now();
}

function setReference(on: boolean): void {
  referenceMode = on;
  director?.setReferenceMode(on);
}

function typeable(e: KeyboardEvent): boolean {
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ';
}

window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  const inForm = target instanceof HTMLInputElement || target instanceof HTMLSelectElement;

  if (e.key === 'Escape') {
    e.preventDefault();
    if (state === 'playing') pause();
    else if (state === 'paused') resume();
    return;
  }
  if (state !== 'playing' || !engine || inForm) return;

  switch (e.key) {
    case 'F2':
      e.preventDefault();
      if (!e.repeat) setReference(!referenceMode);
      return;
    case ' ': // replay the selected asteroid
      e.preventDefault();
      if (!e.repeat) director?.replay();
      return;
    case 'Tab': { // Tab selects farther, Shift+Tab selects nearer.
      e.preventDefault();
      if (e.repeat) return;
      engine.select(e.shiftKey ? -1 : 1);
      return;
    }
    case 'Enter': { // Enter = forward thrust, Shift+Enter = reverse
      e.preventDefault();
      if (e.repeat) return;
      thrustDir = e.shiftKey ? -1 : 1;
      thrustAt = wall;
      engine.thrust(thrustDir);
      return;
    }
  }
  if (!typeable(e) || e.repeat || !audio) return;
  e.preventDefault();
  if (referenceMode) {
    if (director?.lookup(e.key)) lastLookup = e.key.toUpperCase();
    return;
  }
  // Log first: a correct answer re-selects, which retargets the log.
  log.recordAttempt(audio.now(), e.key);
  engine.submit(e.key);
});

window.addEventListener('blur', () => pause());

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  wall += dt;
  if (engine && (state === 'playing' || state === 'over')) {
    engine.update(dt);
    director?.update();
  }
  if (engine) {
    renderer.draw(engine, {
      config, referenceMode, lastLookup, clock: wall,
      thrustAge: wall - thrustAt, thrustDir, paused: state === 'paused',
    });
    updateHud();
  }
  requestAnimationFrame(frame);
}

applyTheme();
updateHud();
show(startPanel(newGame, openSettings));
requestAnimationFrame(frame);
