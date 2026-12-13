import { ATTACK_STYLES, type AttackStyle } from './game/particles';
import type { Config } from './config';
import { CwAudio } from './cw/audio';
import { Director } from './director';
import { PaddleInput } from './input/paddle';
import { BONUS_DEFS, type BonusKind } from './game/bonus';
import { Engine, streakMultiplier } from './game/engine';
import { Renderer } from './render/renderer';
import { applyThemeVars, themeById } from './render/theme';
import { TrainingLog } from './training/log';
import { gameOverPanel, pausedPanel, progressPanel, settingsPanel, splashPanel } from './ui/panels';
import { IdbHistoryStore, charStats, toStored, type SessionMeta } from './training/history';
import { addHighScore, type HighScore } from './training/highscores';
import { loadCallsign, loadConfig, loadHighScores, loadThemeId, saveCallsign, saveConfig, saveHighScores, saveThemeId } from './ui/storage';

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
let keyTone: { on(f: number): void; off(): void } | null = null;
const paddle = new PaddleInput(
  {
    toneOn: () => keyTone?.on(config.sidetone),
    toneOff: () => keyTone?.off(),
    character: (ch) => answer(ch),
  },
  { wpm: config.sendWpm, mode: config.keyer, reverse: config.paddleReverse },
);
const paddleOptions = () => ({ wpm: config.sendWpm, mode: config.keyer, reverse: config.paddleReverse });
let engine: Engine | null = null;
let log = new TrainingLog();
const history = new IdbHistoryStore();
let session: SessionMeta | null = null;
let saved = true;
let state: 'menu' | 'playing' | 'paused' | 'over' = 'menu';
let referenceMode = false;
let splashActive = false;
let lastRank = -1;
/** A placed score waiting for the player to give a name (no callsign saved yet). */
let pendingScore: HighScore | null = null;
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
  splashActive = false;
  overlay.replaceChildren(...(panel ? [panel] : []));
}

function updateHud(): void {
  $('score').textContent = String(engine?.score ?? 0);
  const mult = streakMultiplier(engine?.streak ?? 0);
  $('streak').textContent = `${engine?.streak ?? 0}` + (mult > 1 ? ` · ×${mult}` : '');
  $('lives').textContent = '▲'.repeat(Math.max(0, engine?.lives ?? 0)) || '—';
  $('mode').textContent =
    (config.mode === 'receive' ? 'RECEIVE' : config.mode === 'send' ? 'SEND' : 'VISIBLE') + (config.playback === 'once' ? ' · ONCE' : ' · REPEAT');
  $('wpm').textContent = String(config.wpm);
  $('refflag').hidden = !referenceMode;
}

/** Persist the current round once; safe to call repeatedly. */
function saveSession(): void {
  if (saved || !session) return;
  saved = true;
  if (log.attempts.length === 0) return;
  void history.saveSession(session, toStored(session, log.attempts)).catch(() => {});
}

/** Leaving the game-over screen without naming a score: bank it anonymously. */
function flushPendingScore(): void {
  if (!pendingScore) return;
  saveHighScores(addHighScore(loadHighScores(), pendingScore).table);
  pendingScore = null;
}

function showStart(): void {
  flushPendingScore();
  state = 'menu';
  engine = null;
  renderer.clear();
  updateHud();
  show(splashPanel(loadHighScores(), openSettings, openProgress));
  splashActive = true;
}

function showOver(): void {
  const pending = pendingScore;
  show(gameOverPanel(engine!.score, lastRank, pending !== null, (name) => {
    if (!pending) return;
    pendingScore = null;
    if (name) saveCallsign(name);
    saveHighScores(addHighScore(loadHighScores(), name ? { ...pending, name } : pending).table);
  }, log, newGame, openSettings, openProgress, showStart));
}

function openProgress(): void {
  const back = state === 'over' ? showOver : showStart;
  void history.loadAttempts().catch(() => []).then((rows) => {
    show(
      progressPanel(
        charStats(rows),
        back,
        () => void history.clear().then(openProgress, openProgress),
      ),
    );
  });
}

function newGame(): void {
  flushPendingScore();
  if (!audio) {
    audio = new CwAudio();
  }
  keyTone ??= audio.createKeyTone();
  paddle.reset();
  void audio.resume();
  audio.setVolume(config.volume);
  audio.setSfx(config.sfx, config.sfxVolume);
  director?.stopAll();
  saveSession();
  log = new TrainingLog();
  saved = false;
  session = {
    id: crypto.randomUUID(),
    startedAt: Date.now(),
    mode: config.mode,
    playback: config.playback,
    wpm: config.wpm,
    sidetone: config.sidetone,
    pool: [...config.pool],
    targeting: 'keyboard',
  };
  director = new Director(audio.createSink(), audio.createSink(), audio, log, config, audio.createSink());
  const d = director;
  engine = new Engine(config, WORLD, Math.random, {
    selected: (a) => d.select(a),
    fired: () => audio?.sfx('pulse'),
    destroyed: () => audio?.sfx('explode'),
    wrong: () => audio?.sfx('wrong'),
    bonusPlay: (b) => d.playBonus(b.char),
    bonusCollected: () => { d.stopBonus(); audio?.sfx('explode'); },
    bonusGone: () => d.stopBonus(),
    shipLost: () => audio?.sfx('shipLost'),
    gameOver: () => {
      d.stopAll();
      state = 'over';
      referenceMode = false;
      d.setReferenceMode(false);
      saveSession();
      const callsign = loadCallsign();
      const entry: HighScore = { score: engine!.score, at: Date.now(), wpm: config.wpm, ...(callsign ? { name: callsign } : {}) };
      const res = addHighScore(loadHighScores(), entry);
      lastRank = res.rank;
      pendingScore = null;
      if (res.rank >= 0 && !callsign) pendingScore = entry; // ask who to credit before saving
      else saveHighScores(res.table);
      showOver();
    },
  });
  const attack = new URLSearchParams(location.search).get('attack');
  if (attack && (ATTACK_STYLES as readonly string[]).includes(attack)) engine.attackStyle = attack as AttackStyle;
  const bonusSoon = new URLSearchParams(location.search).get('bonus');
  if (bonusSoon !== null) engine.setBonusInterval(2, 4); // dev: bring the bonus on quickly
  if (bonusSoon && bonusSoon in BONUS_DEFS) engine.setBonusKind(bonusSoon as BonusKind); // dev: /?bonus=duck forces a kind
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
      loadCallsign(),
      (next, themeId, callsign) => {
        saveCallsign(callsign);
        config = next;
        saveConfig(config);
        theme = themeById(themeId);
        saveThemeId(theme.id);
        applyTheme();
        audio?.setVolume(config.volume);
        audio?.setSfx(config.sfx, config.sfxVolume);
        paddle.setOptions(paddleOptions());
        engine?.setConfig(config);
        director?.setConfig(config);
        if (engine && !engine.gameOver) resume();
        else (state === 'over' ? showOver : showStart)();
      },
      () => {
        if (resumeState === 'paused') show(showPaused());
        else (state === 'over' ? showOver : showStart)();
      },
    ),
  );
}

function showPaused(): HTMLElement {
  return pausedPanel(resume, openSettings, newGame, quit);
}

/** Leave a round in progress: bank its score, then return to the title screen. */
function quit(): void {
  director?.stopAll();
  saveSession();
  if (engine) {
    const callsign = loadCallsign();
    const res = addHighScore(loadHighScores(), { score: engine.score, at: Date.now(), wpm: config.wpm, ...(callsign ? { name: callsign } : {}) });
    saveHighScores(res.table);
  }
  showStart();
}

function pause(): void {
  if (state !== 'playing') return;
  state = 'paused';
  director?.stopAll();
  paddle.reset();
  show(showPaused());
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

/** Route an answer from the keyboard or the paddle: a heard bonus letter first, otherwise the selected asteroid. */
function answer(ch: string): void {
  if (state !== 'playing' || !engine || !audio) return;
  if (referenceMode) {
    if (director?.lookup(ch)) lastLookup = ch.toUpperCase();
    return;
  }
  if (engine.claimBonus(ch)) return; // a heard bonus letter is not an asteroid attempt
  // Log first: a correct answer re-selects, which retargets the log.
  log.recordAttempt(audio.now(), ch);
  engine.submit(ch);
}

function typeable(e: KeyboardEvent): boolean {
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ';
}

window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  const inForm = target instanceof HTMLInputElement || target instanceof HTMLSelectElement;

  if (splashActive) {
    // Any real key starts; modifiers alone, Esc, and keys on the splash's own links don't.
    const modifier = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Escape', 'Tab'].includes(e.key);
    if (modifier || e.repeat || target instanceof HTMLButtonElement) return;
    e.preventDefault();
    newGame();
    return;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    if (state === 'playing') pause();
    else if (state === 'paused') resume();
    return;
  }
  if (state !== 'playing' || !engine || inForm) return;
  if (paddle.key(e, true)) {
    e.preventDefault();
    return;
  }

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
  if (config.mode === 'send' && !referenceMode) return; // send mode is answered with the paddle
  answer(e.key);
});

// Lakey-style paddles are a USB mouse. Only while playing, and never on real controls.
const isControl = (t: EventTarget | null) => t instanceof Element && !!t.closest('button, a, input, select, textarea');
window.addEventListener('mousedown', (e) => {
  if (state !== 'playing' || isControl(e.target)) return;
  if (paddle.mouse(e.button, true)) e.preventDefault();
}, true);
window.addEventListener('mouseup', (e) => {
  if (paddle.mouse(e.button, false) && state === 'playing') e.preventDefault();
}, true);
window.addEventListener('contextmenu', (e) => {
  if (state === 'playing') e.preventDefault();
}, true);

window.addEventListener('keyup', (e) => {
  if (state === 'playing' && paddle.key(e, false)) e.preventDefault();
});

$('settings-btn').addEventListener('click', () => {
  (document.activeElement as HTMLElement | null)?.blur();
  if (state === 'playing') pause();
  else if (state === 'menu' || state === 'over') openSettings();
});

window.addEventListener('blur', () => { paddle.reset(); pause(); });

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
showStart();
addEventListener('pagehide', saveSession);
requestAnimationFrame(frame);
