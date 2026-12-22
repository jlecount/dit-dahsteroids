import type { Config, KeyerMode } from '../config';
import { normalizeConfig } from '../config';
import { THEMES } from '../render/theme';
import type { TrainingLog } from '../training/log';
import { MAX_NAME_LENGTH, cleanName } from '../training/highscores';
import type { Difficulty, PresetDifficulty } from '../../shared/scoring/scoring.js';
import { CURRENT_SCORING_VERSION, getScoringVersion } from '../../shared/scoring/scoring.js';
import { esc } from './escape';
import { difficultyPicker } from './difficulty';
import { characterChoices, characterSetFor, charactersPicker, startingChoice, type CharacterChoice } from './characters';
import type { AccountResult } from '../training/accountApi';
import { emailStatusLine, nudgeText, registeredElsewhereParts, registeredElsewhereText, resendLabel, signInLinkLabel, unexpectedFailureText } from './accountText';
import { resendResultText } from './accountPanels';
import type { TitleNewsPrompt } from '../news/playerNewsSeen';

/** How long the welcome-back line shows before setup finishes. */
const WELCOME_BACK_MS = 1500;

const ARCADE_SLIDERS = ['asteroidSpeed', 'spawnInterval', 'maxAsteroids', 'asteroidSize'] as const;

/**
 * Arcade-style title screen: the scores block (see leaderboardPanel.ts), a blinking prompt, and links.
 * Any key (handled in main) starts. `syncNote` is the offline line; empty hides it. `signIn` is null when signed in.
 * `news.prompt` other than 'none' shows the pulsing What's New item above the prompt; with 'none', a plain What's new link is listed.
 * Both call `news.onOpen`.
 */
export function splashPanel(
  scoresBlock: HTMLElement,
  onHowToPlay: () => void,
  onSettings: () => void,
  onProgress: () => void,
  syncNote: string,
  signIn: { onSignIn: () => void } | null,
  news: { prompt: TitleNewsPrompt; onOpen: () => void },
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'splash';
  const newsPulseText = { 'new-features': '★ NEW FEATURES SINCE YOU LAST PLAYED ★', 'first-visit': '★ WHAT\'S NEW IN THE GAME ★', none: null }[news.prompt];
  const newsPulse = newsPulseText ? `<button type="button" class="news-pulse">${newsPulseText}</button>` : '';
  const newsLink = newsPulseText ? '' : '<button id="whatsnew" type="button" class="link">What\'s new</button>';
  el.innerHTML = `
    <h1 class="logo">DIT-DAHSTEROIDS</h1>
    <p class="tag">Learn Morse by ear. Shoot what you hear.</p>
    <p class="sync-note" ${syncNote ? '' : 'hidden'}>${esc(syncNote)}</p>
    <div class="scores-slot"></div>
    ${newsPulse}
    <p class="blink">HIT ANY KEY TO START</p>
    <p class="help"><kbd>Tab</kbd> select · <kbd>Space</kbd> replay Morse · <kbd>Enter</kbd> thrust · <kbd>Shift+Enter</kbd> reverse thrust · <kbd>Esc</kbd> pause</p>
    <p class="help task">type the character you hear, or key the character you see</p>
    <div class="links"><button id="howto" type="button" class="link">How to play</button>${newsLink}<button id="cfg" type="button" class="link">Settings</button>${signIn ? `<button id="signin" type="button" class="link">${esc(signInLinkLabel)}</button>` : ''}<button id="prog" type="button" class="link">Progress <kbd>F3</kbd></button><a class="link" href="mailto:qsp@dit-dah.net?subject=Dit-Dahsteroids%20feedback">Feedback / Bug report</a></div>`;
  el.querySelector('.scores-slot')!.replaceWith(scoresBlock);
  el.querySelector('#howto')!.addEventListener('click', onHowToPlay);
  el.querySelector('.news-pulse')?.addEventListener('click', news.onOpen);
  el.querySelector('#whatsnew')?.addEventListener('click', news.onOpen);
  el.querySelector('#cfg')!.addEventListener('click', onSettings);
  el.querySelector('#prog')!.addEventListener('click', onProgress);
  el.querySelector('#signin')?.addEventListener('click', () => signIn?.onSignIn());
  return el;
}

/** The account state the Settings panel shows, and the check it runs before applying a different callsign. */
export interface SettingsAccount {
  /** The callsign of the signed-in session, or null when signed out. */
  signedInAs: string | null;
  /** Resolves true when the callsign has an account that the browser's session does not own. */
  isRegisteredElsewhere: (callsign: string) => Promise<boolean>;
  /** Ends the session. Rejects when the request cannot be made. */
  onSignOut: () => Promise<void>;
  /**
   * Resolves the confirmed and pending emails of a signed-in password account, or null when the account has no email to
   * change (Google, or signed out). Either email may be null: a migrated account can have only a pending one.
   */
  passwordAccountEmails: () => Promise<{ email: string | null; pendingEmail: string | null } | null>;
  /** Mails a confirmation link for the account's pending email. */
  onResendConfirmation: () => Promise<AccountResult>;
  /** Opens the change-email screen. */
  onChangeEmail: () => void;
}

export function settingsPanel(
  config: Config,
  themeId: string,
  callsign: string,
  account: SettingsAccount,
  onApply: (c: Config, themeId: string, callsign: string) => void,
  onClose: () => void,
  onClearHistory: () => Promise<void>,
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
      <select id="keyer"><option value="b" ${config.keyer === 'b' ? 'selected' : ''}>Iambic B</option><option value="a" ${config.keyer === 'a' ? 'selected' : ''}>Iambic A</option><option value="single" ${config.keyer === 'single' ? 'selected' : ''}>Single-paddle (no squeeze)</option><option value="straight" ${config.keyer === 'straight' ? 'selected' : ''}>Straight key</option></select>
      <label for="device">Paddle interface</label>
      <select id="device"><option value="both" ${config.paddleDevice === 'both' ? 'selected' : ''}>Lakey / VBand / Vail (auto)</option><option value="keys" ${config.paddleDevice === 'keys' ? 'selected' : ''}>Keyboard keys only</option><option value="mouse" ${config.paddleDevice === 'mouse' ? 'selected' : ''}>Mouse buttons only</option></select>
      <label for="reverse">Paddle levers</label>
      <select id="reverse"><option value="no" ${config.paddleReverse ? '' : 'selected'}>Left = dit, right = dah</option><option value="yes" ${config.paddleReverse ? 'selected' : ''}>Reversed</option></select>
      ${slider('repeatGap', 'Repeat gap (s)', 0.3, 6, 0.1, config.repeatGap)}
      <label for="callsign">Callsign</label><div><input id="callsign" type="text" value="${esc(callsign)}" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="used on the high score table" ${account.signedInAs !== null ? 'readonly' : ''}>${account.signedInAs !== null ? `<p class="account-small">Signed in as ${esc(account.signedInAs)} · <button id="sign-out" type="button" class="link">Sign out</button><span id="change-email-slot" hidden> · <button id="change-email" type="button" class="link">Change email</button></span></p><p class="account-small" id="email-pending" hidden><span id="email-pending-text"></span> · <button id="resend-confirmation" type="button" class="link">${esc(resendLabel)}</button></p><p class="account-small" id="resend-status" role="status"></p>` : ''}</div>
      <label for="theme">Theme</label><select id="theme">${themeOptions}</select>
      <label for="clear-history">Training history</label><div><button id="clear-history" type="button">Clear history</button></div>
    </div>
    <p id="err" style="color:var(--danger)" role="alert"></p>
    <p id="clear-status" role="status"></p>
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
  let characters: CharacterChoice = startingChoice({ pool: config.pool, kochLength: config.kochLength, customPool: config.customPool });
  q('characters-slot').replaceWith(charactersPicker('settings-chars', characters, (chosen) => { characters = chosen; }));
  for (const r of el.querySelectorAll<HTMLInputElement>('input[type=range]')) {
    r.addEventListener('input', () => { q(r.id + '-v').textContent = r.value; });
  }
  q('apply').addEventListener('click', () => {
    if (characters.pool.length < 1) { q('err').textContent = 'The character pool needs at least one supported character.'; return; }
    const typed = cleanName(q<HTMLInputElement>('callsign').value);
    if (!typed) { q('err').textContent = 'A callsign is required: letters, digits, / or -.'; return; }
    const n = (id: string) => Number(q<HTMLInputElement>(id).value);
    const next = normalizeConfig({
      mode: q<HTMLSelectElement>('mode').value, playback: q<HTMLSelectElement>('playback').value, pool: characters.pool, customPool: characters.customPool,
      wpm: n('wpm'), sidetone: n('sidetone'), volume: n('volume'), sfx: q<HTMLSelectElement>('sfx').value === 'on', sfxVolume: n('sfxVolume'), repeatGap: n('repeatGap'),
      sendWpm: n('sendWpm'), keyer: q<HTMLSelectElement>('keyer').value, paddleDevice: q<HTMLSelectElement>('device').value, paddleReverse: q<HTMLSelectElement>('reverse').value === 'yes',
      maxRepeats: config.maxRepeats, extraCharUnits: config.extraCharUnits, kochLength: characters.kochLength,
      asteroidSpeed: n('asteroidSpeed'), speedVariation: config.speedVariation,
      spawnInterval: n('spawnInterval'), maxAsteroids: n('maxAsteroids'), asteroidSize: n('asteroidSize'),
      difficulty, progressive: q<HTMLSelectElement>('progressive').value === 'on',
      hints: q<HTMLSelectElement>('hints').value === 'on',
    });
    const themeId = q<HTMLSelectElement>('theme').value;
    if (account.signedInAs !== null || typed === callsign) { onApply(next, themeId, typed); return; }
    q('err').textContent = '';
    account.isRegisteredElsewhere(typed).then(
      (registered) => { if (registered) q('err').textContent = registeredElsewhereText; else onApply(next, themeId, typed); },
      (err: unknown) => { console.error('settings: callsign check failed', err); q('err').textContent = unexpectedFailureText; },
    );
  });
  if (account.signedInAs !== null) {
    q('sign-out').addEventListener('click', () => {
      q('err').textContent = '';
      account.onSignOut().catch((err: unknown) => {
        console.error('settings: sign out failed', err);
        q('err').textContent = unexpectedFailureText;
      });
    });
  }
  if (account.signedInAs !== null) {
    account.passwordAccountEmails().then(
      (emails) => {
        if (emails === null) return;
        q('change-email-slot').hidden = false;
        const line = emailStatusLine(emails.email, emails.pendingEmail);
        if (line !== null) {
          q('email-pending-text').textContent = line;
          q('email-pending').hidden = false;
        }
      },
      (err: unknown) => console.error('settings: account email read failed', err),
    );
    q('change-email').addEventListener('click', account.onChangeEmail);
    q('resend-confirmation').addEventListener('click', () => {
      account.onResendConfirmation().then(
        (result) => {
          const line = resendResultText(result);
          q('resend-status').textContent = line.text;
          q('resend-status').classList.toggle('error', line.isError);
        },
        (err: unknown) => {
          console.error('settings: confirmation resend failed', err);
          q('resend-status').textContent = unexpectedFailureText;
          q('resend-status').classList.add('error');
        },
      );
    });
  }
  q('cancel').addEventListener('click', onClose);
  q('clear-history').addEventListener('click', () => {
    if (!confirm('Delete all saved training history?')) return;
    q('err').textContent = '';
    q('clear-status').textContent = '';
    onClearHistory().then(
      () => { q('clear-status').textContent = 'Training history cleared.'; },
      () => { q('err').textContent = 'Could not clear training history.'; },
    );
  });
  return el;
}

/**
 * The game-over card. `nudge` is the claim line for an unregistered callsign, or null. `notice` is the sync line; empty hides it.
 */
export function gameOverPanel(
  score: number,
  rank: number,
  log: TrainingLog,
  onAgain: () => void,
  onSettings: () => void,
  onProgress: () => void,
  onTitle: () => void,
  nudge: { callsign: string; onClaim: () => void } | null,
  notice: string,
): HTMLElement {
  const s = log.summary();
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `
    <h2>GAME OVER</h2>
    <p>Final score: <b style="color:var(--gold)">${score}</b>${rank >= 0 ? ` · <b style="color:var(--accent)">${rank === 0 ? 'NEW HIGH SCORE!' : `#${rank + 1} on the high score table`}</b>` : ''}</p>
    <table class="stats">
      <tr><td>Responses</td><td>${s.attempts}</td></tr>
      <tr><td>Correct</td><td>${s.correct} (${pct(s.accuracy)})</td></tr>
      <tr><td>Median latency</td><td>${s.medianLatency === null ? '—' : s.medianLatency.toFixed(2) + ' s after the tone ended'}</td></tr>
    </table>
    ${nudge ? `<p class="account-nudge" style="color:var(--accent)">${esc(nudgeText(nudge.callsign))}  <a href="#" class="nudge-claim">CLAIM IT ›</a></p>` : ''}
    <p class="sync-note" ${notice ? '' : 'hidden'}>${esc(notice)}</p>
    <div class="row"><button id="again" type="button">Play again</button><button id="cfg" type="button">Settings</button><button id="prog" type="button">Progress</button><button id="title" type="button">Title</button></div>`;
  el.querySelector('#title')!.addEventListener('click', onTitle);
  el.querySelector('#again')!.addEventListener('click', onAgain);
  el.querySelector('#cfg')!.addEventListener('click', onSettings);
  el.querySelector('#prog')!.addEventListener('click', onProgress);
  el.querySelector('.nudge-claim')?.addEventListener('click', (event) => {
    event.preventDefault();
    nudge?.onClaim();
  });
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
  id: string; title: string; blurb: string; controls: () => Ctl[];
  /** Small print under the controls; a function when it depends on the player's choices. */
  note?: string | (() => string);
  /** Caption over the demo: what it is showing right now. */
  legend?: () => string;
  /** Bulleted list under the blurb: one [term, description] pair per option the step offers. */
  points?: () => [string, string][];
  /** When present and false, Next is disabled (Enter does nothing either). */
  canAdvance?: () => boolean;
  /** Extra markup placed after the controls. Receives this step so its rows can report legend changes. */
  body?: (s: Step) => HTMLElement;
  /** A whole page that replaces the step's usual layout. Receives the function that moves to the next step. */
  page?: (next: () => void) => HTMLElement;
}

export interface OnboardingHooks {
  config: () => Config;
  callsign: string;
  /** A live change to settings; the demo above reacts straight away. */
  onChange: (patch: Partial<Config>) => void;
  onCallsign: (name: string) => void;
  /** Next was pressed on the callsign step. Resolves true when the callsign has stored settings, now applied: the panel then welcomes the player back and finishes setup. */
  onCallsignEntered: (callsign: string) => Promise<boolean>;
  /** Resolves true when the callsign has an account the browser's session does not own. Next then stays on the callsign step. */
  isRegisteredElsewhere: (callsign: string) => Promise<boolean>;
  /** The Sign in link in the registered-elsewhere message was pressed: leave setup for the sign-in page. */
  onSignIn: () => void;
  /** Resolves true when the register step follows the callsign step. Setup then continues there, even on the welcome-back path. */
  needsRegistrationStep: (callsign: string) => Promise<boolean>;
  /** The registration page for the callsign. `onDone` runs when the player registers or skips. */
  registration: (callsign: string, onDone: () => void) => HTMLElement;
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
  let inputType: 'keyboard' | KeyerMode = 'keyboard';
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
      id: 'register', title: 'Claim your callsign', blurb: '',
      controls: () => [],
      // On the welcome-back path, finishing the register step finishes setup; the wizard's settings were not uploaded.
      page: (next) => h.registration(callsign, finishSetupAfterRegistration ? h.onDone : next),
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
            options: [['b', 'Iambic B paddle'], ['a', 'Iambic A paddle'], ['single', 'Single-paddle key (no squeeze)'], ['straight', 'Straight key']],
            apply: (v) => { inputType = v as typeof inputType; h.onChange({ keyer: v as KeyerMode }); } } as Ctl,
          select('paddleDevice', 'Connected through', [['both', 'Lakey / VBand / Vail (auto-detect)'], ['keys', 'Keyboard keys only (Ctrl or [ ])'], ['mouse', 'Mouse buttons only (left = dit, right = dah)']]),
        ] : []),
      ],
      note: () => inputType === 'straight' ? 'A straight key works on either line: Ctrl or [ ] keys, or either Lakey button. Hold under two dits for a dit, longer for a dah.'
        : paddle() ? 'Keys: left Ctrl or [ = dit, right Ctrl or ] = dah. Lakey: left button = dit, right button = dah.' : 'Type the character you hear. You can switch to a paddle any time in Settings.',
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
        const start: CharacterChoice = { pool: h.config().pool, kochLength: h.config().kochLength, customPool: h.config().customPool };
        return charactersPicker('ob-chars', start, (c) => {
          draftPool = c.pool;
          if (c.pool.length > 0) h.onChange({ pool: c.pool, kochLength: c.kochLength, customPool: c.customPool });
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
    if (!p) return;
    const mouse = (e as CustomEvent<string>).detail === 'mouse';
    const what = inputType === 'straight' ? 'key' : 'paddle';
    p.textContent = mouse
      ? `✔ Heard your Lakey (mouse buttons)${inputType === 'straight' ? '' : ': left = dit, right = dah'}`
      : `✔ Heard your ${what} on the keyboard keys (VBand / Vail / Ctrl / [ ])`;
  });
  let at = 0;
  /** Set on the welcome-back path: the register step then finishes setup instead of leading into the wizard. */
  let finishSetupAfterRegistration = false;
  const visible = () => steps.filter((s) => s.id !== 'paddle' || paddle());
  /** Moves to the next step, or finishes setup on the last one. */
  const advance = (): void => {
    if (at === visible().length - 1) h.onDone();
    else { at++; render(); }
  };
  const render = (): void => {
    const list = visible();
    at = Math.min(at, list.length - 1);
    const s = list[at]!;
    if (s.page) {
      h.onStep(s.id);
      h.onLegend('');
      el.replaceChildren(s.page(advance));
      return;
    }
    const note = typeof s.note === 'function' ? s.note() : s.note;
    el.innerHTML = `
      <div class="ob-head"><span class="ob-n">SETUP ${at + 1}/${list.length}</span><h2>${esc(s.title)}</h2>${at === 0 ? '' : '<button id="ob-skip" type="button" class="link">Skip setup</button>'}</div>
      <p>${esc(s.blurb)}</p>
      ${s.points ? `<ul class="ob-points">${s.points().map(([term, text]) => `<li><b>${esc(term)}</b>: ${esc(text)}</li>`).join('')}</ul>` : ''}
      <div class="grid" id="ob-grid"></div>
      <p class="ob-message" role="alert"></p>
      ${s.id === 'input' && paddle() ? '<p class="ob-detect" id="ob-detect">Press your paddle…</p>' : ''}
      ${note ? `<p class="ob-note">${esc(note)}</p>` : ''}
      <div class="row"><button id="ob-back" type="button" ${at === 0 ? 'disabled' : ''}>Back</button><button id="ob-next" type="button" ${s.canAdvance?.() === false ? 'disabled' : ''}>${at === list.length - 1 ? 'Start playing' : 'Next'}</button></div>`;
    const grid = el.querySelector('#ob-grid')!;
    s.controls().forEach((c, i) => grid.append(...controlRow(c, 'ob-c' + i, s)));
    if (s.body) grid.append(s.body(s));
    // A body can reset the state canAdvance reads, so re-check Next after building it.
    syncNext();
    el.querySelector('#ob-back')!.addEventListener('click', () => { at--; render(); });
    el.querySelector('#ob-next')!.addEventListener('click', () => {
      if (s.id === 'callsign') void enterCallsign();
      else advance();
    });
    // Page 1 has no Skip: the callsign is required before anything else.
    el.querySelector('#ob-skip')?.addEventListener('click', h.onDone);
    h.onStep(s.id);
    h.onLegend(s.legend?.() ?? '');
    const focusTarget = (grid.querySelector<HTMLElement>('input[type=radio]:checked') ?? grid.querySelector<HTMLElement>('input,select') ?? el.querySelector<HTMLElement>('#ob-next'))!;
    // The first render runs before the caller mounts the panel; focus() on a detached element is a no-op.
    queueMicrotask(() => focusTarget.focus());
  };
  /** Asks the hook whether the callsign has stored settings; if so welcomes the player back, else goes to the next step. */
  const enterCallsign = async (): Promise<void> => {
    const next = el.querySelector<HTMLButtonElement>('#ob-next')!;
    const message = el.querySelector<HTMLElement>('.ob-message')!;
    next.disabled = true;
    message.textContent = '';
    try {
      if (await h.isRegisteredElsewhere(callsign)) {
        const signIn = document.createElement('button');
        signIn.type = 'button';
        signIn.className = 'link';
        signIn.textContent = registeredElsewhereParts.link;
        signIn.addEventListener('click', h.onSignIn);
        message.replaceChildren(registeredElsewhereParts.before, signIn, registeredElsewhereParts.after);
        next.disabled = false;
        return;
      }
    } catch (err) {
      console.error('setup: could not check the callsign registration', err);
    }
    let welcomeBack = false;
    try {
      welcomeBack = await h.onCallsignEntered(callsign);
    } catch (err) {
      console.error('setup: could not look up the callsign', err);
    }
    // An unknown registration status keeps the step, so the player can register or skip.
    let registrationNeeded = true;
    try {
      registrationNeeded = await h.needsRegistrationStep(callsign);
    } catch (err) {
      console.error('setup: could not read the callsign registration', err);
    }
    if (welcomeBack && !registrationNeeded) {
      el.innerHTML = `<h2>Welcome back, ${esc(callsign)}</h2>`;
      setTimeout(h.onDone, WELCOME_BACK_MS);
    } else {
      finishSetupAfterRegistration = welcomeBack;
      advance();
    }
  };
  // Enter advances, except on a button, which Enter already activates.
  // Enter inside a form belongs to that form (the registration page), so it does not advance.
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.repeat || e.target instanceof HTMLButtonElement) return;
    if (e.target instanceof Element && e.target.closest('form')) return;
    e.preventDefault();
    el.querySelector<HTMLButtonElement>('#ob-next')?.click();
  });
  render();
  return el;
}
