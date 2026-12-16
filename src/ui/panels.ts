import type { Config } from '../config';
import { normalizeConfig } from '../config';
import { THEMES } from '../render/theme';
import type { TrainingLog } from '../training/log';
import type { CharStats } from '../training/history';
import { MAX_HIGH_SCORES, MAX_NAME_LENGTH, cleanName, type HighScore } from '../training/highscores';
import type { Difficulty, PresetDifficulty } from '../../shared/scoring/scoring.js';
import { CURRENT_SCORING_VERSION, getScoringVersion } from '../../shared/scoring/scoring.js';
import { difficultyPicker } from './difficulty';
import { characterChoices, characterSetFor, charactersPicker, type CharacterChoice } from './characters';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ARCADE_SLIDERS = ['asteroidSpeed', 'spawnInterval', 'maxAsteroids', 'asteroidSize'] as const;

/** Arcade-style title screen: scores, a blinking prompt, and links. Any key (handled in main) starts. */
export function splashPanel(scores: HighScore[], onHowToPlay: () => void, onSettings: () => void, onProgress: () => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'splash';
  const rows = Array.from({ length: MAX_HIGH_SCORES }, (_, i) => {
    const h = scores[i];
    const when = h ? new Date(h.at).toLocaleDateString() : '';
    return `<tr><td class="rk">${i + 1}.</td><td class="nm">${h ? esc(h.name ?? '———') : ''}</td><td class="sc">${h ? h.score : '- - - - -'}</td><td class="dt">${h ? `${h.wpm} WPM · ${when}` : ''}</td></tr>`;
  }).join('');
  el.innerHTML = `
    <h1 class="logo">DIT-DAHSTEROIDS</h1>
    <p class="tag">Learn Morse by ear. Shoot what you hear.</p>
    <h2 class="hs">HIGH SCORES</h2>
    <table class="hiscores">${rows}</table>
    <p class="blink">HIT ANY KEY TO START</p>
    <p class="help"><kbd>Tab</kbd> select · <kbd>Space</kbd> replay · <kbd>Enter</kbd> thrust · type the character you hear · <kbd>Esc</kbd> pause</p>
    <div class="links"><button id="howto" type="button" class="link">How to play</button><button id="cfg" type="button" class="link">Settings</button><button id="prog" type="button" class="link">Progress</button><a class="link" href="mailto:qsp@dit-dah.net?subject=Dit-Dahsteroids%20feedback">Feedback / Bug report</a></div>`;
  el.querySelector('#howto')!.addEventListener('click', onHowToPlay);
  el.querySelector('#cfg')!.addEventListener('click', onSettings);
  el.querySelector('#prog')!.addEventListener('click', onProgress);
  return el;
}

export function settingsPanel(
  config: Config,
  themeId: string,
  callsign: string,
  onApply: (c: Config, themeId: string, callsign: string) => void,
  onClose: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  const themeOptions = THEMES.map((t) => `<option value="${t.id}" ${t.id === themeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  const slider = (id: string, label: string, min: number, max: number, step: number, v: number) =>
    `<label for="${id}">${label}</label><div><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${v}"><span class="val" id="${id}-v">${v}</span></div>`;
  el.innerHTML = `
    <h2>Settings</h2>
    <div class="grid">
      <div id="difficulty-slot"></div>
      <label for="progressive">Progressive</label>
      <select id="progressive"><option value="off" ${config.progressive ? '' : 'selected'}>Off</option><option value="on" ${config.progressive ? 'selected' : ''}>On (gets harder every minute)</option></select>
      <label for="mode">Mode</label>
      <select id="mode"><option value="receive" ${config.mode === 'receive' ? 'selected' : ''}>Receive (listen)</option><option value="send" ${config.mode === 'send' ? 'selected' : ''}>Send (see it, key it with a paddle)</option><option value="learning" ${config.mode === 'learning' ? 'selected' : ''}>Learning (see it and hear it)</option></select>
      <label for="playback">Playback</label>
      <select id="playback"><option value="continuous" ${config.playback === 'continuous' ? 'selected' : ''}>Continuous (repeats)</option><option value="once" ${config.playback === 'once' ? 'selected' : ''}>On selection only (Space replays)</option></select>
      <label for="hints">Allow hints when the ~ key is pressed</label>
      <select id="hints"><option value="off" ${config.hints ? '' : 'selected'}>Off</option><option value="on" ${config.hints ? 'selected' : ''}>On</option></select>
      <div id="characters-slot"></div>
      ${slider('wpm', 'CW speed (WPM)', 5, 40, 1, config.wpm)}
      ${slider('sidetone', 'Tone (Hz)', 300, 1000, 10, config.sidetone)}
      ${slider('volume', 'Volume', 0, 1, 0.05, config.volume)}
      <label for="sfx">Sound effects</label>
      <select id="sfx"><option value="on" ${config.sfx ? 'selected' : ''}>On</option><option value="off" ${config.sfx ? '' : 'selected'}>Off</option></select>
      ${slider('sfxVolume', 'Effects volume', 0, 1, 0.05, config.sfxVolume)}
      ${slider('sendWpm', 'Paddle speed (WPM)', 5, 40, 1, config.sendWpm)}
      <label for="keyer">Keyer</label>
      <select id="keyer"><option value="b" ${config.keyer === 'b' ? 'selected' : ''}>Iambic B</option><option value="a" ${config.keyer === 'a' ? 'selected' : ''}>Iambic A</option><option value="single" ${config.keyer === 'single' ? 'selected' : ''}>Single-paddle (no squeeze)</option></select>
      <label for="device">Paddle interface</label>
      <select id="device"><option value="both" ${config.paddleDevice === 'both' ? 'selected' : ''}>Lakey / Vail (auto)</option><option value="keys" ${config.paddleDevice === 'keys' ? 'selected' : ''}>Keyboard keys only</option><option value="mouse" ${config.paddleDevice === 'mouse' ? 'selected' : ''}>Mouse buttons only</option></select>
      <label for="reverse">Paddle levers</label>
      <select id="reverse"><option value="no" ${config.paddleReverse ? '' : 'selected'}>Left = dit, right = dah</option><option value="yes" ${config.paddleReverse ? 'selected' : ''}>Reversed</option></select>
      ${slider('repeatGap', 'Repeat gap (s)', 0.3, 6, 0.1, config.repeatGap)}
      <label for="callsign">Callsign</label><input id="callsign" type="text" value="${esc(callsign)}" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="used on the high score table">
      <label for="theme">Theme</label><select id="theme">${themeOptions}</select>
    </div>
    <p id="err" style="color:var(--danger)" role="alert"></p>
    <div class="row"><button id="apply" type="button">Apply &amp; resume</button><button id="cancel" type="button">Cancel</button></div>`;

  const q = <T extends HTMLElement>(id: string) => el.querySelector<T>('#' + id)!;
  const setSlider = (id: string, v: number) => {
    q<HTMLInputElement>(id).value = String(v);
    q(id + '-v').textContent = String(v);
  };
  // The arcade sliders sit in a pane that the picker shows only for Custom.
  const arcadePane = document.createElement('div');
  arcadePane.innerHTML = [
    slider('asteroidSpeed', 'Asteroid speed', 10, 200, 5, config.asteroidSpeed),
    slider('spawnInterval', 'Spawn interval (s)', 0.5, 10, 0.5, config.spawnInterval),
    slider('maxAsteroids', 'Max asteroids', 1, 12, 1, config.maxAsteroids),
    slider('asteroidSize', 'Asteroid size', 0.6, 1.6, 0.05, config.asteroidSize),
  ].join('');
  let difficulty: Difficulty = config.difficulty;
  // Choosing a preset fills in its four values. Custom keeps the values the sliders already hold.
  // Setting .value from code fires no 'input' event, so the picker's selection is the only difficulty state.
  q('difficulty-slot').replaceWith(difficultyPicker('settings-difficulty', difficulty, arcadePane, (chosen) => {
    difficulty = chosen;
    if (chosen === 'custom') return;
    const preset = getScoringVersion(CURRENT_SCORING_VERSION).presets[chosen as PresetDifficulty];
    for (const id of ARCADE_SLIDERS) setSlider(id, preset[id]);
  }));
  let characters: CharacterChoice = { pool: [...config.pool], kochLength: config.kochLength };
  q('characters-slot').replaceWith(charactersPicker('settings-chars', characters, (chosen) => { characters = chosen; }));
  for (const r of el.querySelectorAll<HTMLInputElement>('input[type=range]')) {
    r.addEventListener('input', () => { q(r.id + '-v').textContent = r.value; });
  }
  q('apply').addEventListener('click', () => {
    if (characters.pool.length < 1) { q('err').textContent = 'The character pool needs at least one supported character.'; return; }
    const n = (id: string) => Number(q<HTMLInputElement>(id).value);
    const next = normalizeConfig({
      mode: q<HTMLSelectElement>('mode').value, playback: q<HTMLSelectElement>('playback').value, pool: characters.pool,
      wpm: n('wpm'), sidetone: n('sidetone'), volume: n('volume'), sfx: q<HTMLSelectElement>('sfx').value === 'on', sfxVolume: n('sfxVolume'), repeatGap: n('repeatGap'),
      sendWpm: n('sendWpm'), keyer: q<HTMLSelectElement>('keyer').value, paddleDevice: q<HTMLSelectElement>('device').value, paddleReverse: q<HTMLSelectElement>('reverse').value === 'yes',
      maxRepeats: config.maxRepeats, extraCharUnits: config.extraCharUnits, kochLength: characters.kochLength,
      asteroidSpeed: n('asteroidSpeed'), speedVariation: config.speedVariation,
      spawnInterval: n('spawnInterval'), maxAsteroids: n('maxAsteroids'), asteroidSize: n('asteroidSize'),
      difficulty, progressive: q<HTMLSelectElement>('progressive').value === 'on',
      hints: q<HTMLSelectElement>('hints').value === 'on',
    });
    onApply(next, q<HTMLSelectElement>('theme').value, cleanName(q<HTMLInputElement>('callsign').value));
  });
  q('cancel').addEventListener('click', onClose);
  return el;
}

export function gameOverPanel(score: number, rank: number, askName: boolean, onName: (name: string) => void, log: TrainingLog, onAgain: () => void, onSettings: () => void, onProgress: () => void, onTitle: () => void): HTMLElement {
  const s = log.summary();
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `
    <h2>GAME OVER</h2>
    <p>Final score: <b style="color:var(--gold)">${score}</b>${rank >= 0 ? ` · <b style="color:var(--accent)">${rank === 0 ? 'NEW HIGH SCORE!' : `#${rank + 1} on the high score table`}</b>` : ''}</p>
    ${askName ? `<form id="nameform" class="row"><label for="nm">Enter your callsign or name for the table:</label><input id="nm" type="text" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false" style="text-transform:uppercase"><button type="submit">Save</button><button id="skip" type="button">Skip</button></form>` : ''}
    <table class="stats">
      <tr><td>Responses</td><td>${s.attempts}</td></tr>
      <tr><td>Correct</td><td>${s.correct} (${pct(s.accuracy)})</td></tr>
      <tr><td>Median latency</td><td>${s.medianLatency === null ? '—' : s.medianLatency.toFixed(2) + ' s after the tone ended'}</td></tr>
    </table>
    <div class="row"><button id="again" type="button">Play again</button><button id="cfg" type="button">Settings</button><button id="prog" type="button">Progress</button><button id="title" type="button">Title</button></div>`;
  el.querySelector('#title')!.addEventListener('click', onTitle);
  el.querySelector('#again')!.addEventListener('click', onAgain);
  el.querySelector('#cfg')!.addEventListener('click', onSettings);
  el.querySelector('#prog')!.addEventListener('click', onProgress);
  const form = el.querySelector<HTMLFormElement>('#nameform');
  if (form) {
    const input = el.querySelector<HTMLInputElement>('#nm')!;
    const done = (name: string) => { form.remove(); onName(name); (el.querySelector('#again') as HTMLButtonElement).focus(); };
    form.addEventListener('submit', (e) => { e.preventDefault(); done(cleanName(input.value)); });
    el.querySelector('#skip')!.addEventListener('click', () => done(''));
    input.focus();
  } else (el.querySelector('#again') as HTMLButtonElement).focus();
  return el;
}

export function pausedPanel(onResume: () => void, onSettings: () => void, onNewGame: () => void, onQuit: () => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `<h2>Paused</h2><p>Press <kbd>Esc</kbd> to resume.</p><div class="row"><button id="r" type="button">Resume</button><button id="s" type="button">Settings</button><button id="n" type="button">New game</button><button id="q" type="button">Quit</button></div>`;
  el.querySelector('#r')!.addEventListener('click', onResume);
  el.querySelector('#s')!.addEventListener('click', onSettings);
  el.querySelector('#n')!.addEventListener('click', onNewGame);
  el.querySelector('#q')!.addEventListener('click', onQuit);
  return el;
}

export function progressPanel(stats: CharStats[], onBack: () => void, onClear: () => void): HTMLElement {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const trend = (t: number | null) => (t === null ? '—' : t > 0.05 ? '▲' : t < -0.05 ? '▼' : '►');
  const rows = stats
    .map(
      (c) =>
        `<tr><td>${esc(c.char)}</td><td>${c.presentations}</td><td>${pct(c.accuracy)}</td><td>${c.medianLatency === null ? '—' : c.medianLatency.toFixed(2) + ' s'}</td><td>${pct(c.firstHearingRate)}</td><td>${trend(c.trend)}</td></tr>`,
    )
    .join('');
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `
    <h2>Progress</h2>
    ${
      stats.length
        ? `<table class="stats"><tr><td>Char</td><td>Heard</td><td>Accuracy</td><td>Median</td><td>First try</td><td>Trend</td></tr>${rows}</table>`
        : '<p>No training history yet. Play a round and it will appear here.</p>'
    }
    <div class="row"><button id="back" type="button">Back</button><button id="clr" type="button">Clear history</button></div>`;
  el.querySelector('#back')!.addEventListener('click', onBack);
  el.querySelector('#clr')!.addEventListener('click', () => {
    if (confirm('Delete all saved training history?')) onClear();
  });
  (el.querySelector('#back') as HTMLButtonElement).focus();
  return el;
}

type Opt = [value: string, label: string];
interface Ctl {
  id: string;
  label: string;
  type: 'range' | 'select' | 'text';
  min?: number; max?: number; step?: number;
  options?: Opt[];
  value: () => string;
  apply: (v: string) => void;
}
interface Step {
  id: string; title: string; blurb: string; controls: () => Ctl[]; note?: string;
  /** Caption over the demo: what it is showing right now. */
  legend?: () => string;
  /** Bulleted list under the blurb: one [term, description] pair per option the step offers. */
  points?: () => [string, string][];
  /** When present and false, Next is disabled (Enter does nothing either). */
  canAdvance?: () => boolean;
  /** Extra markup placed after the controls. Receives this step so its rows can report legend changes. */
  body?: (s: Step) => HTMLElement;
}

export interface OnboardingHooks {
  config: () => Config;
  callsign: string;
  /** A live change to settings; the demo above reacts straight away. */
  onChange: (patch: Partial<Config>) => void;
  onCallsign: (name: string) => void;
  /** The step on screen changed (the demo stops auto-answering on the input steps). */
  onStep: (id: string) => void;
  /** What the demo is currently showing ('' = no caption). */
  onLegend: (text: string) => void;
  onDone: () => void;
}

/** First-run setup: one setting at a time, each tried out live against the demo above. */
export function onboardingPanel(h: OnboardingHooks): HTMLElement {
  const el = document.createElement('div');
  el.className = 'onboard';
  let inputType: 'keyboard' | 'a' | 'b' | 'single' = 'keyboard';
  const paddle = () => inputType !== 'keyboard';
  let callsign = cleanName(h.callsign);
  /** Disables Next while the current step's canAdvance check fails. */
  const syncNext = (): void => {
    const s = visible()[at]!;
    el.querySelector<HTMLButtonElement>('#ob-next')!.disabled = s.canAdvance?.() === false;
  };
  const range =(id: keyof Config, label: string, min: number, max: number, step: number): Ctl => ({
    id, label, type: 'range', min, max, step,
    value: () => String(h.config()[id]),
    apply: (v) => h.onChange({ [id]: Number(v) } as Partial<Config>),
  });
  const select = (id: keyof Config, label: string, options: Opt[], map?: (v: string) => unknown, show?: (c: Config) => string): Ctl => ({
    id, label, type: 'select', options,
    value: () => (show ? show(h.config()) : String(h.config()[id])),
    apply: (v) => h.onChange({ [id]: map ? map(v) : v } as Partial<Config>),
  });
  /** One labelled control for a step. `inputId` is the id of the control element. */
  const controlRow = (c: Ctl, inputId: string, s: Step): [HTMLLabelElement, HTMLDivElement] => {
    const lab = document.createElement('label');
    lab.htmlFor = inputId;
    lab.textContent = c.label;
    const wrap = document.createElement('div');
    if (c.type === 'select') {
      const sel = document.createElement('select');
      sel.id = inputId;
      for (const [v, t] of c.options!) sel.add(new Option(t, v, false, v === c.value()));
      sel.addEventListener('change', () => { c.apply(sel.value); h.onLegend(s.legend?.() ?? ''); });
      wrap.append(sel);
    } else if (c.type === 'range') {
      const inp = document.createElement('input');
      inp.type = 'range'; inp.id = inputId;
      inp.min = String(c.min); inp.max = String(c.max); inp.step = String(c.step); inp.value = c.value();
      const val = document.createElement('span');
      val.className = 'val'; val.textContent = inp.value;
      inp.addEventListener('input', () => { val.textContent = inp.value; c.apply(inp.value); h.onLegend(s.legend?.() ?? ''); });
      wrap.append(inp, val);
    } else {
      const inp = document.createElement('input');
      inp.type = 'text'; inp.id = inputId; inp.maxLength = MAX_NAME_LENGTH;
      inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = c.value(); inp.style.textTransform = 'uppercase';
      inp.addEventListener('input', () => { c.apply(inp.value); syncNext(); });
      wrap.append(inp);
    }
    return [lab, wrap];
  };

  /** The pool the characters picker last reported; may be empty while the Custom box is cleared. */
  let draftPool: string[] = h.config().pool;

  const steps: Step[] = [
    {
      id: 'callsign', title: 'Welcome, operator',
      blurb: 'Let’s tune the game to you. Above is a live demo; every setting you change here takes effect in it straight away.',
      controls: () => [{ id: 'callsign', label: 'Callsign or name', type: 'text', value: () => callsign, apply: (v) => { callsign = cleanName(v); h.onCallsign(callsign); } }],
      canAdvance: () => callsign !== '',
      note: 'Used on the high score table.',
    },
    {
      id: 'input', title: 'Do you want to use a paddle or key?',
      blurb: 'If not, you can use the keyboard.',
      legend: () => (paddle() ? 'Your turn: key the letter you hear with your paddle' : 'Your turn: type the letter you hear'),
      // The paddle questions appear only after the player answers Yes.
      controls: () => [
        { id: 'usePaddle', label: 'Paddle or key', type: 'select', value: () => (paddle() ? 'yes' : 'no'),
          options: [['no', 'No, I’ll use the keyboard'], ['yes', 'Yes']],
          apply: (v) => {
            inputType = v === 'yes' ? h.config().keyer : 'keyboard';
            if (!paddle()) h.onChange({ mode: h.config().mode === 'send' ? 'receive' : h.config().mode });
            render();
          } },
        ...(paddle() ? [
          { id: 'keyer', label: 'Paddle type', type: 'select', value: () => inputType,
            options: [['b', 'Iambic B paddle'], ['a', 'Iambic A paddle'], ['single', 'Single-paddle key (no squeeze)']],
            apply: (v) => { inputType = v as typeof inputType; h.onChange({ keyer: v as 'a' | 'b' | 'single' }); } } as Ctl,
          select('paddleDevice', 'Connected through', [['both', 'Lakey / Vail (auto-detect)'], ['keys', 'Keyboard keys only (Ctrl or [ ])'], ['mouse', 'Mouse buttons only (left = dit, right = dah)']]),
        ] : []),
      ],
      note: paddle() ? 'Keys: left Ctrl or [ = dit, right Ctrl or ] = dah. Lakey: left button = dit, right button = dah.' : 'Type the character you hear. You can switch to a paddle any time in Settings.',
    },
    { id: 'wpm', title: 'CW speed', legend: () => `Here’s how the letters sound at ${h.config().wpm} WPM`, blurb: 'How fast the characters are sent. Slower is easier to copy by ear.', controls: () => [range('wpm', 'Speed (WPM)', 5, 40, 1)] },
    { id: 'tone', title: 'Tone', legend: () => `Here’s how a ${h.config().sidetone} Hz tone sounds`, blurb: 'Pitch and loudness of the Morse. Pick whatever is easiest on your ears.', controls: () => [range('sidetone', 'Tone (Hz)', 300, 1000, 10), range('volume', 'Volume', 0, 1, 0.05)] },
    {
      id: 'spacing', title: 'Spacing',
      legend: () => (h.config().playback === 'once' ? 'Here’s how it plays: once when a rock is selected' : `Here’s how it plays: repeating, with a ${h.config().repeatGap} s pause`),
      blurb: 'Each asteroid is a single character, so spacing means how it is repeated: once on selection (Space replays), or over and over with a pause.',
      controls: () => [
        select('playback', 'Playback', [['once', 'On selection only'], ['continuous', 'Repeats continuously']]),
        range('repeatGap', 'Pause between repeats (s)', 0.3, 6, 0.1),
      ],
    },
    {
      id: 'difficulty', title: 'Difficulty',
      legend: () => `Here’s ${h.config().difficulty} difficulty`,
      blurb: 'What difficulty would you like? You can change it any time in Settings.',
      note: "You'll get more points for harder difficulty, as well as working with more characters.",
      controls: () => [],
      // The four arcade sliders appear only under Custom; each one patches config live, as the other controls do.
      body: (s) => {
        const pane = document.createElement('div');
        const arcade: Ctl[] = [
          range('asteroidSpeed', 'Asteroid speed', 10, 200, 5),
          range('spawnInterval', 'Spawn interval (s)', 0.5, 10, 0.5),
          range('maxAsteroids', 'Max asteroids', 1, 12, 1),
          range('asteroidSize', 'Asteroid size', 0.6, 1.6, 0.05),
        ];
        pane.append(...arcade.flatMap((c) => controlRow(c, 'ob-arcade-' + c.id, s)));
        return difficultyPicker('ob-difficulty', h.config().difficulty, pane, (chosen) => { h.onChange({ difficulty: chosen }); render(); });
      },
    },
    {
      id: 'characters',
      title: 'What characters do you want to play with?',
      blurb: 'You can change these any time in Settings.',
      note: 'Working with more characters earns you a higher score.',
      legend: () => `Here’s the game with ${characterChoices(h.config().kochLength).find((c) => c.value === characterSetFor(h.config().pool, h.config().kochLength))!.label}`,
      controls: () => [],
      canAdvance: () => draftPool.length > 0,
      // The picker does not re-render this step on change, so focus stays in the Custom box while typing.
      body: (s) => {
        draftPool = [...h.config().pool];
        const start: CharacterChoice = { pool: h.config().pool, kochLength: h.config().kochLength };
        return charactersPicker('ob-chars', start, (c) => {
          draftPool = c.pool;
          if (c.pool.length > 0) h.onChange({ pool: c.pool, kochLength: c.kochLength });
          h.onLegend(s.legend?.() ?? '');
          syncNext();
        });
      },
    },
    {
      id: 'progressive', title: 'Progressive',
      blurb: 'Do you want the game to become more challenging as you progress?',
      controls: () => [select('progressive', 'Progressive', [['no', 'No, keep the difficulty steady'], ['yes', 'Yes, get harder every minute of play']], (v) => v === 'yes', (c) => (c.progressive ? 'yes' : 'no'))],
    },
    {
      id: 'mode', title: 'Game mode',
      legend: () => ({ receive: 'Here’s receive mode: you only hear the letter', learning: 'Here’s learning mode: you see and hear the letter', send: 'Here’s send mode: the letter is shown, you key it' })[h.config().mode],
      blurb: 'How each character reaches you:',
      points: () => [
        ['Receive', 'you only hear it.'],
        ['Learning', 'you see and hear it, so you learn it as you go.'],
        paddle()
          ? ['Send', 'it is shown and you key it with your paddle.']
          : ['Send', 'not available, because no paddle is set up. Choose a paddle on the “Do you want to use a paddle or key?” page to use it.'],
      ],
      controls: () => [select('mode', 'Mode', [['receive', 'Receive (listen)'], ['learning', 'Learning (see it and hear it)'], ...(paddle() ? [['send', 'Send (see it, key it)'] as Opt] : [])])],
    },
    {
      id: 'paddle', title: 'Paddle options',
      legend: () => `Here’s keying at ${h.config().sendWpm} WPM: key the letter you hear`,
      blurb: 'Your keying speed is separate from the speed you receive at. Try keying the letter you hear.',
      controls: () => [
        range('sendWpm', 'Paddle speed (WPM)', 5, 40, 1),
        select('paddleReverse', 'Levers', [['no', 'Left = dit, right = dah'], ['yes', 'Reversed']], (v) => v === 'yes', (c) => (c.paddleReverse ? 'yes' : 'no')),
      ],
    },
    { id: 'ready', title: 'You’re set', legend: () => 'All set. This is the game.', blurb: 'All of this lives in Settings, so you can change it any time. Good hunting.', controls: () => [] },
  ];

  // main.ts reports which device the player's presses came from.
  el.addEventListener('paddle-detected', (e) => {
    const p = el.querySelector('#ob-detect');
    if (p) p.textContent = (e as CustomEvent<string>).detail === 'mouse' ? '✔ Heard your Lakey (mouse buttons): left = dit, right = dah' : '✔ Heard your paddle on the keyboard keys (Vail / Ctrl / [ ])';
  });
  let at = 0;
  const visible = () => steps.filter((s) => s.id !== 'paddle' || paddle());
  const render = (): void => {
    const list = visible();
    at = Math.min(at, list.length - 1);
    const s = list[at]!;
    el.innerHTML = `
      <div class="ob-head"><span class="ob-n">SETUP ${at + 1}/${list.length}</span><h2>${esc(s.title)}</h2>${at === 0 ? '' : '<button id="ob-skip" type="button" class="link">Skip setup</button>'}</div>
      <p>${esc(s.blurb)}</p>
      ${s.points ? `<ul class="ob-points">${s.points().map(([term, text]) => `<li><b>${esc(term)}</b>: ${esc(text)}</li>`).join('')}</ul>` : ''}
      <div class="grid" id="ob-grid"></div>
      ${s.id === 'input' && paddle() ? '<p class="ob-detect" id="ob-detect">Press your paddle…</p>' : ''}
      ${s.note ? `<p class="ob-note">${esc(s.note)}</p>` : ''}
      <div class="row"><button id="ob-back" type="button" ${at === 0 ? 'disabled' : ''}>Back</button><button id="ob-next" type="button" ${s.canAdvance?.() === false ? 'disabled' : ''}>${at === list.length - 1 ? 'Start playing' : 'Next'}</button></div>`;
    const grid = el.querySelector('#ob-grid')!;
    s.controls().forEach((c, i) => grid.append(...controlRow(c, 'ob-c' + i, s)));
    if (s.body) grid.append(s.body(s));
    // A body can reset the state canAdvance reads, so re-check Next after building it.
    syncNext();
    el.querySelector('#ob-back')!.addEventListener('click', () => { at--; render(); });
    el.querySelector('#ob-next')!.addEventListener('click', () => { if (at === list.length - 1) h.onDone(); else { at++; render(); } });
    // Page 1 has no Skip: the callsign is required before anything else.
    el.querySelector('#ob-skip')?.addEventListener('click', h.onDone);
    h.onStep(s.id);
    h.onLegend(s.legend?.() ?? '');
    const focusTarget = (grid.querySelector<HTMLElement>('input[type=radio]:checked') ?? grid.querySelector<HTMLElement>('input,select') ?? el.querySelector<HTMLElement>('#ob-next'))!;
    // The first render runs before the caller mounts the panel; focus() on a detached element is a no-op.
    queueMicrotask(() => focusTarget.focus());
  };
  // Enter advances, except on a button, which Enter already activates.
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.repeat || e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    el.querySelector<HTMLButtonElement>('#ob-next')!.click();
  });
  render();
  return el;
}
