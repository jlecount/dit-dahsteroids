import type { Config } from '../config';
import { PRESETS, normalizeConfig } from '../config';
import { isSupported } from '../cw/alphabet';
import { THEMES } from '../render/theme';
import type { TrainingLog } from '../training/log';
import type { CharStats } from '../training/history';
import { MAX_HIGH_SCORES, MAX_NAME_LENGTH, cleanName, type HighScore } from '../training/highscores';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Arcade-style title screen: scores, a blinking prompt, and links. Any key (handled in main) starts. */
export function splashPanel(scores: HighScore[], onSettings: () => void, onProgress: () => void): HTMLElement {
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
    <p class="help"><kbd>Tab</kbd> select · <kbd>Space</kbd> replay · <kbd>Enter</kbd> thrust · type the character you hear · <kbd>F2</kbd> reference · <kbd>Esc</kbd> pause</p>
    <div class="links"><button id="cfg" type="button" class="link">Settings</button><button id="prog" type="button" class="link">Progress</button></div>`;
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
  const presetOptions = Object.keys(PRESETS).map((k) => `<option>${esc(k)}</option>`).join('');
  const themeOptions = THEMES.map((t) => `<option value="${t.id}" ${t.id === themeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  const slider = (id: string, label: string, min: number, max: number, step: number, v: number) =>
    `<label for="${id}">${label}</label><div><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${v}"><span class="val" id="${id}-v">${v}</span></div>`;
  el.innerHTML = `
    <h2>Settings</h2>
    <div class="grid">
      <label for="mode">Mode</label>
      <select id="mode"><option value="receive" ${config.mode === 'receive' ? 'selected' : ''}>Receive (listen)</option><option value="send" ${config.mode === 'send' ? 'selected' : ''}>Send (see it, key it with a paddle)</option><option value="visible" ${config.mode === 'visible' ? 'selected' : ''}>Visible (test aid)</option></select>
      <label for="playback">Playback</label>
      <select id="playback"><option value="continuous" ${config.playback === 'continuous' ? 'selected' : ''}>Continuous (repeats)</option><option value="once" ${config.playback === 'once' ? 'selected' : ''}>On selection only (Space replays)</option></select>
      <label for="preset">Preset</label>
      <select id="preset"><option value="">— choose to fill pool —</option>${presetOptions}</select>
      <label for="pool">Character pool</label><input id="pool" type="text" value="${esc(config.pool.join(''))}" autocomplete="off" spellcheck="false">
      ${slider('wpm', 'CW speed (WPM)', 5, 40, 1, config.wpm)}
      ${slider('sidetone', 'Tone (Hz)', 300, 1000, 10, config.sidetone)}
      ${slider('volume', 'Volume', 0, 1, 0.05, config.volume)}
      <label for="sfx">Sound effects</label>
      <select id="sfx"><option value="on" ${config.sfx ? 'selected' : ''}>On</option><option value="off" ${config.sfx ? '' : 'selected'}>Off</option></select>
      ${slider('sfxVolume', 'Effects volume', 0, 1, 0.05, config.sfxVolume)}
      ${slider('sendWpm', 'Paddle speed (WPM)', 5, 40, 1, config.sendWpm)}
      <label for="keyer">Keyer</label>
      <select id="keyer"><option value="b" ${config.keyer === 'b' ? 'selected' : ''}>Iambic B</option><option value="a" ${config.keyer === 'a' ? 'selected' : ''}>Iambic A</option></select>
      <label for="reverse">Paddle levers</label>
      <select id="reverse"><option value="no" ${config.paddleReverse ? '' : 'selected'}>Left = dit, right = dah</option><option value="yes" ${config.paddleReverse ? 'selected' : ''}>Reversed</option></select>
      ${slider('repeatGap', 'Repeat gap (s)', 0.3, 6, 0.1, config.repeatGap)}
      ${slider('asteroidSpeed', 'Asteroid speed', 10, 200, 5, config.asteroidSpeed)}
      ${slider('spawnInterval', 'Spawn interval (s)', 0.5, 10, 0.5, config.spawnInterval)}
      ${slider('maxAsteroids', 'Max asteroids', 1, 12, 1, config.maxAsteroids)}
      ${slider('asteroidSize', 'Asteroid size', 0.6, 1.6, 0.1, config.asteroidSize)}
      <label for="callsign">Callsign</label><input id="callsign" type="text" value="${esc(callsign)}" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="used on the high score table">
      <label for="theme">Theme</label><select id="theme">${themeOptions}</select>
    </div>
    <p id="err" style="color:var(--danger)" role="alert"></p>
    <div class="row"><button id="apply" type="button">Apply &amp; resume</button><button id="cancel" type="button">Cancel</button></div>`;

  const q = <T extends HTMLElement>(id: string) => el.querySelector<T>('#' + id)!;
  for (const r of el.querySelectorAll<HTMLInputElement>('input[type=range]')) {
    r.addEventListener('input', () => { q(r.id + '-v').textContent = r.value; });
  }
  q<HTMLSelectElement>('preset').addEventListener('change', (e) => {
    const p = PRESETS[(e.target as HTMLSelectElement).value];
    if (p) q<HTMLInputElement>('pool').value = p.join('');
  });
  q('apply').addEventListener('click', () => {
    const pool = [...new Set([...q<HTMLInputElement>('pool').value.toUpperCase()].filter(isSupported))];
    if (pool.length < 1) { q('err').textContent = 'The character pool needs at least one supported character.'; return; }
    const n = (id: string) => Number(q<HTMLInputElement>(id).value);
    const next = normalizeConfig({
      mode: q<HTMLSelectElement>('mode').value, playback: q<HTMLSelectElement>('playback').value, pool,
      wpm: n('wpm'), sidetone: n('sidetone'), volume: n('volume'), sfx: q<HTMLSelectElement>('sfx').value === 'on', sfxVolume: n('sfxVolume'), repeatGap: n('repeatGap'),
      sendWpm: n('sendWpm'), keyer: q<HTMLSelectElement>('keyer').value, paddleReverse: q<HTMLSelectElement>('reverse').value === 'yes',
      maxRepeats: config.maxRepeats, extraCharUnits: config.extraCharUnits,
      asteroidSpeed: n('asteroidSpeed'), speedVariation: config.speedVariation,
      spawnInterval: n('spawnInterval'), maxAsteroids: n('maxAsteroids'), asteroidSize: n('asteroidSize'),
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
      <tr><td>Reference lookups</td><td>${s.referenceUses}</td></tr>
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
        `<tr><td>${esc(c.char)}</td><td>${c.presentations}</td><td>${pct(c.accuracy)}</td><td>${c.medianLatency === null ? '—' : c.medianLatency.toFixed(2) + ' s'}</td><td>${pct(c.firstHearingRate)}</td><td>${pct(c.referenceRate)}</td><td>${trend(c.trend)}</td></tr>`,
    )
    .join('');
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `
    <h2>Progress</h2>
    ${
      stats.length
        ? `<table class="stats"><tr><td>Char</td><td>Heard</td><td>Accuracy</td><td>Median</td><td>First try</td><td>Ref used</td><td>Trend</td></tr>${rows}</table>`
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
