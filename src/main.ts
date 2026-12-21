import { ATTACK_STYLES, type AttackStyle } from './game/particles';
import { applyConfigPatch, arcadeValuesOf, changedFields, changesGame, levelUpConfig, type Config } from './config';
import { CURRENT_SCORING_VERSION, arcadeMultiplier, getScoringVersion } from '../shared/scoring/scoring.js';
import { render as renderMorse } from './cw/encoder';
import { CwAudio } from './cw/audio';
import { Director } from './director';
import { PaddleInput, paddleForCode } from './input/paddle';
import { BONUS_DEFS, type BonusKind } from './game/bonus';
import { Engine, streakMultiplier } from './game/engine';
import { Renderer } from './render/renderer';
import { RESPONSE_TIME_WINDOW } from './render/playfieldStatus';
import { applyThemeVars, themeById } from './render/theme';
import { isKochPool, kochLevelRule } from './training/koch';
import { TrainingLog } from './training/log';
import { PAGES, introStartPage, playIntro } from './ui/intro';
import { gameOverPanel, onboardingPanel, pausedPanel, settingsPanel, splashPanel, type SettingsAccount } from './ui/panels';
import { changeEmailPanel, confirmEmailPanel, newPasswordPanel, passwordResetRequestPanel, registrationPanel, signInPanel } from './ui/accountPanels';
import { continueLabel, signedOutNotice, skipLine, unexpectedFailureText } from './ui/accountText';
import { AccountApi, type WhoAmIResult } from './training/accountApi';
import { AccountSessionState, callsignAfterWhoAmI, confirmTokenFromSearch, registrationStepRequired, resetTokenFromSearch, showNudge, signOutEndingGame } from './training/accountSession';
import { howToPlayPanel } from './ui/howToPlay';
import { courseLabel, formatMultiplier } from './ui/hud';
import { progressLoadErrorPanel, progressPanel } from './ui/progress';
import { IdbHistoryStore, toStored, type SessionMeta } from './training/history';
import { PlayerApi } from './training/playerApi';
import { IdbPlayerOutboxStore, PlayerOutbox } from './training/playerOutbox';
import { PlayerSettingsSync, clearTrainingHistory, localStorageMigrationMarker, migrateLocalHistory, settingsAfterCallsignSwitch, type SettingsRefresh } from './training/playerSync';
import { addHighScore, type HighScore } from './training/highscores';
import { fetchBoard } from './training/remote';
import { boardSettings, defaultBoard, type Board } from './training/leaderboard';
import { localScoresBlock, serverBoardBlock } from './ui/leaderboardPanel';
import { FLUSH_INTERVAL_MS, IdbChunkQueueStore, ChunkQueueSender, chunkRequestBody, deleteLegacyScoreQueue, postChunk } from './training/chunkQueue';
import { CHUNK_INTERVAL_MS, GameChunker } from './training/gameChunker';
import type { GameChunk } from '../shared/chunks/gameChunks';
import { clearConfirmToken, isOnboarded, loadAccountCallsign, loadConfirmToken, loadCallsign, loadConfig, loadHighScores, loadPlayerNewsSeen, loadThemeId, markOnboarded, retireOldScaleScores, saveAccountCallsign, saveCallsign, saveConfig, saveConfirmToken, saveHighScores, savePlayerNewsSeen, saveThemeId } from './ui/storage';
import { PLAYER_NEWS } from './news/playerNewsLog';
import { newestNewsVersion, titleNewsPrompt, unseenNewsCount, type TitleNewsPrompt } from './news/playerNewsSeen';
import { runNewsVisits } from './render/newsVisits';
import { whatsNewOpeningIndex, whatsNewPanel } from './ui/whatsNew';
import { startErrorReportingInBrowser } from './telemetry/errorReporting';

/** TODO: replace with the real repository URL once one exists (AGPL source offer). */
const SOURCE_URL = 'https://github.com/jlecount/dit-dahsteroids';

const WORLD = { width: 1280, height: 720 };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

startErrorReportingInBrowser();

let config: Config = loadConfig();
retireOldScaleScores();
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
  { wpm: config.sendWpm, mode: config.keyer, reverse: config.paddleReverse, device: config.paddleDevice },
);
const paddleOptions = () => ({ wpm: activeConfig().sendWpm, mode: activeConfig().keyer, reverse: activeConfig().paddleReverse, device: activeConfig().paddleDevice });
let engine: Engine | null = null;
/** Settings in effect for what is on screen: the running game's config, or the saved settings when no game runs. */
const activeConfig = (): Config => engine?.config ?? config;
let log = new TrainingLog();
/** Local training history: read only to upload it once and to clear it. Progress reads come from the server. */
const history = new IdbHistoryStore();
const playerApi = new PlayerApi();
const accountApi = new AccountApi();
/** The Google client ID from /api/client-config, read at startup. Account pages wait for it before they render. */
const googleClientIdLoaded: Promise<string> = loadGoogleClientId();
googleClientIdLoaded.catch((err: unknown) => console.error('account: client config read failed', err));
/** The account callsign and the signed-out notice flag. The notice is added to the title and game-over screens. */
const accountState = new AccountSessionState({ load: loadAccountCallsign, save: saveAccountCallsign });
/** The last registration read: whether `callsign` has an account. Null until a read succeeds. */
let registrationKnown: { callsign: string; registered: boolean } | null = null;
/** Ends the browser's signed-in state when the server refuses a queued write as signed out. The account callsign, scores and queued writes stay. */
const onSignedOut = (): void => {
  accountState.sessionEnded();
  updateSyncNote();
};
const playerOutbox = new PlayerOutbox(new IdbPlayerOutboxStore(), playerApi, loadAccountCallsign, onSignedOut);
const settingsSync = new PlayerSettingsSync(playerApi, playerOutbox);
const migrationMarker = localStorageMigrationMarker();
/** Offline line on the title screen; empty when the last settings read reached the server. */
let syncNote = '';
/** True when setup found stored settings for the callsign, so setup does not write settings over them. */
let welcomedBack = false;
/**
 * Stored settings read while a real game runs. They take effect when the next game starts, so the running game,
 * including a Koch level-up in it, keeps its own settings. A local settings write discards them: the newest write wins.
 */
let storedSettingsForNextGame: Extract<SettingsRefresh, { kind: 'applied' }> | null = null;
const realGameRunning = (): boolean => engine !== null && !engine.gameOver && state !== 'demo';
let session: SessionMeta | null = null;
let saved = true;
let state: 'menu' | 'playing' | 'paused' | 'over' | 'demo' = 'menu';
/** In the first-run demo the ship answers by itself, except on the steps where the player tries their own input. */
let botOn = true;
let botFor = -1;
let botAt = 0;
let replayTimer: ReturnType<typeof setTimeout> | null = null;
/** Playing for real, or in the setup demo: the player's input drives the game. */
const live = () => state === 'playing' || state === 'demo';
let splashActive = false;
/** True while the title or game-over screen is shown, when F3 opens Progress. */
let progressKeyActive = false;
let lastRank = -1;
/** Start time of the running round, in epoch milliseconds. Set in startRound for real games only. */
let roundStartedAt = 0;
/** The running real game's chunker. Null in the menu, the demo, and after the game's last chunk is queued. */
let chunker: GameChunker | null = null;
/** Timer that queues a tick chunk every CHUNK_INTERVAL_MS while a chunker is running. */
let chunkTimer: ReturnType<typeof setInterval> | null = null;
const chunkQueue = new IdbChunkQueueStore();
const chunkSender = new ChunkQueueSender(chunkQueue, postChunk, loadAccountCallsign, onSignedOut);
let thrustAt = -10;
let thrustDir: 1 | -1 = 1;
let last = performance.now();
let wall = 0;

$<HTMLAnchorElement>('source-link').href = SOURCE_URL;

function applyTheme(): void {
  applyThemeVars(theme);
  renderer.setTheme(theme);
}

/** What Esc does on the panel currently shown; cleared whenever another panel replaces it. */
let panelEscape: (() => void) | null = null;

function show(panel: HTMLElement | null, onEscape: (() => void) | null = null): void {
  splashActive = false;
  progressKeyActive = false;
  panelEscape = onEscape;
  overlay.replaceChildren(...(panel ? [panel] : []));
}

function updateHud(): void {
  const c = activeConfig();
  $('score').textContent = String(engine?.score ?? 0);
  const streak = engine?.streak ?? 0;
  $('streak').textContent = String(streak);
  // Multiplier the last kill earned (streak 24 -> x3.3)
  $('mult').textContent = formatMultiplier(streakMultiplier(streak));
  $('lives').textContent = '▲'.repeat(Math.max(0, engine?.lives ?? 0)) || '—';
  $('mode').textContent =
    (c.mode === 'receive' ? 'RECEIVE' : c.mode === 'send' ? 'SEND' : 'LEARNING') + (c.playback === 'once' ? ' · ONCE' : ' · REPEAT');
  const arcade = arcadeMultiplier(getScoringVersion(CURRENT_SCORING_VERSION), engine ? engine.effectiveArcade() : arcadeValuesOf(c));
  $('difficulty').textContent = c.difficulty.toUpperCase() + (c.progressive ? ' +PROGRESSIVE' : '') + ` · ×${arcade.toFixed(2)}`;
  $('wpm').textContent = String(c.wpm);
  $('course').textContent = courseLabel(c);
}

/** Persist the current round once; safe to call repeatedly. */
function saveSession(): void {
  if (saved || !session) return;
  saved = true;
  if (log.attempts.length === 0) return;
  playerOutbox
    .queueSession(loadCallsign(), { meta: session, attempts: toStored(session, log.attempts) })
    .then(flushPlayerOutbox, (err: unknown) => console.error('player outbox: could not store training session', err));
}

/** Sends queued settings and training sessions. A failure is logged and the items stay queued for the next pass. */
function flushPlayerOutbox(): void {
  playerOutbox.flush().catch((err: unknown) => console.error('player outbox: flush failed', err));
}

/** Writes the current settings and theme for the stored callsign to the server, through the outbox. */
function recordSettings(): void {
  storedSettingsForNextGame = null;
  settingsSync.record(loadCallsign(), config, theme.id).catch((err: unknown) => console.error('player sync: could not queue settings', err));
}

/** Reads a callsign's stored settings. A failed read is logged and treated as offline. */
async function readSettings(callsign: string): Promise<SettingsRefresh> {
  try {
    return await settingsSync.refresh(callsign);
  } catch (err) {
    console.error('player sync: settings read failed', err);
    return { kind: 'offline' };
  }
}

/** The sync line shown on the title and game-over screens: the signed-out notice, then the offline line. */
function syncLine(): string {
  return [accountState.signedOutNoticeShown() ? signedOutNotice : '', syncNote].filter((line) => line !== '').join(' ');
}

/** Refreshes the sync line on the screen showing it, if any. */
function updateSyncNote(): void {
  const noteEl = overlay.querySelector<HTMLElement>('.sync-note');
  if (noteEl) { noteEl.textContent = syncLine(); noteEl.hidden = syncLine() === ''; }
}

/** Reads whether a callsign has an account, for the game-over nudge. An offline read leaves the last known answer. */
function refreshRegistration(callsign: string): void {
  if (callsign === '') return;
  accountApi.isRegistered(callsign).then(
    (registered) => { if (registered !== 'offline') registrationKnown = { callsign, registered }; },
    (err: unknown) => console.error('account: registration read failed', err),
  );
}

/** True when the callsign has an account that the browser's session does not own. An offline read does not block. */
async function isRegisteredElsewhere(callsign: string): Promise<boolean> {
  if (callsign === accountState.signedInCallsign()) return false;
  return (await accountApi.isRegistered(callsign)) === true;
}

/** Reads the Google client ID from /api/client-config. A missing or unusable ID is an error. */
async function loadGoogleClientId(): Promise<string> {
  const response = await fetch('./api/client-config');
  if (!response.ok) throw new Error(`client-config: HTTP ${response.status}`);
  const body = (await response.json()) as { googleClientId?: unknown };
  if (typeof body.googleClientId !== 'string' || body.googleClientId === '') throw new Error('client-config: googleClientId is missing');
  return body.googleClientId;
}

/**
 * Builds an account page once the Google client ID is known. The container is returned at once, so the caller can place
 * it in the document before the page's Google button renders. A failed config read shows the failure with a Continue
 * button that runs `back`.
 */
function accountPageWhenReady(build: (googleClientId: string) => HTMLElement, back: () => void): HTMLElement {
  const container = document.createElement('div');
  container.className = 'account-page';
  googleClientIdLoaded.then(
    (googleClientId) => container.replaceChildren(build(googleClientId)),
    (err: unknown) => {
      console.error('account: Google client ID is unavailable', err);
      const failure = document.createElement('div');
      failure.className = 'card account-panel';
      const message = document.createElement('p');
      message.className = 'account-message error';
      message.setAttribute('role', 'status');
      message.textContent = unexpectedFailureText;
      const continueButton = document.createElement('button');
      continueButton.type = 'button';
      continueButton.textContent = continueLabel;
      continueButton.addEventListener('click', back);
      failure.append(message, continueButton);
      container.replaceChildren(failure);
    },
  );
  return container;
}

/** Whether setup shows the registration step after the callsign: reads the callsign's registration status. */
async function needsRegistrationStep(callsign: string): Promise<boolean> {
  return registrationStepRequired(callsign, accountState.signedInCallsign(), await accountApi.isRegistered(callsign));
}

/** Reads the browser's session. A failed read is logged and treated as offline. */
async function readSession(): Promise<WhoAmIResult> {
  try {
    return await accountApi.whoAmI();
  } catch (err) {
    console.error('account: session read failed', err);
    return { kind: 'offline' };
  }
}

/**
 * Reads the session on load, then syncs the callsign it leaves in place. A signed-in session with another callsign
 * replaces the local one. A session that ended since the last visit clears the account callsign and shows the notice.
 */
async function startSession(): Promise<void> {
  const who = await readSession();
  if (who.kind === 'signed-in') accountState.signedIn(who.callsign);
  if (who.kind === 'signed-out' && loadAccountCallsign() !== '') onSignedOut();
  const { callsign, adopt } = callsignAfterWhoAmI(loadCallsign(), who);
  if (adopt) saveCallsign(callsign);
  updateSyncNote();
  if (!callsign) return;
  refreshRegistration(callsign);
  void readSettings(callsign).then(applyRefresh);
  migrateHistory(callsign);
  refreshPersonalBests(callsign);
}

/**
 * Runs after a sign-in or registration: the callsign becomes both the browser's and the account's, the server's settings
 * and personal bests replace the local ones, and queued writes are sent. Local settings are never uploaded here.
 */
function accountEstablished(callsign: string): void {
  saveCallsign(callsign);
  accountState.signedIn(callsign);
  registrationKnown = { callsign, registered: true };
  void readSettings(callsign).then(applyRefresh);
  refreshPersonalBests(callsign);
  migrateHistory(callsign);
  flushPlayerOutbox();
  flushChunks();
}

/** The registration page for a callsign. Registering runs accountEstablished; registering and Skip both call onDone. */
function registrationPage(callsign: string, onDone: () => void): HTMLElement {
  return accountPageWhenReady((googleClientId) => registrationPanel({
    callsign,
    googleClientId,
    api: accountApi,
    onRegistered: (registered) => { accountEstablished(registered); onDone(); },
    onSkip: onDone,
    skipLabel: skipLine(callsign),
  }), onDone);
}

/** Shows the registration page; Skip and a finished registration both return to `back`. */
function openRegistration(callsign: string, back: () => void): void {
  show(registrationPage(callsign, back), back);
}

/** Shows the sign-in page. `back` runs on Cancel; `afterSignIn` runs after a sign-in. */
function openSignIn(back: () => void = showStart, afterSignIn: () => void = back): void {
  show(accountPageWhenReady((googleClientId) => signInPanel({
    googleClientId,
    api: accountApi,
    browserCallsign: loadCallsign() || null,
    onSignedIn: accountEstablished,
    onSignInFinished: afterSignIn,
    onRegisterWithGoogle: () => openRegistration(loadCallsign(), showStart),
    // Registration is for a callsign: without one in this browser, setup asks for it first and offers registration.
    onRegister: () => (loadCallsign() ? openRegistration(loadCallsign(), back) : startOnboarding()),
    onForgot: () => openPasswordReset(back),
    onCancel: back,
  }), back), back);
}

/** Shows the password-reset request page; Back returns to sign-in. */
function openPasswordReset(back: () => void): void {
  const toSignIn = (): void => openSignIn(back);
  show(passwordResetRequestPanel({ api: accountApi, onDone: toSignIn }), toSignIn);
}

/** Shows the new-password page for a reset link. A finished reset goes to sign-in. */
function openNewPassword(token: string): void {
  show(newPasswordPanel({ token, api: accountApi, onDone: () => openSignIn(showStart) }), showStart);
}

/** Shows the change-email page for the signed-in password account; Back returns to Settings. */
function openChangeEmail(): void {
  readSession().then(
    (who) => {
      if (who.kind !== 'signed-in' || who.method !== 'password') { openSettings(); return; }
      show(changeEmailPanel({ api: accountApi, currentEmail: who.email, onDone: openSettings }), openSettings);
    },
    (err: unknown) => console.error('account: change email page failed', err),
  );
}

/** Shows the confirm-email page for a mailed confirmation link. Continue returns to the title screen. */
function openConfirmEmail(token: string): void {
  show(
    confirmEmailPanel({ api: accountApi, token, onDone: showStart, onSettled: clearConfirmToken }),
    () => { clearConfirmToken(); showStart(); },
  );
}

/** The title screen's Sign in link, or null while a session is signed in. */
const titleSignIn = (): { onSignIn: () => void } | null => (accountState.signedInCallsign() === '' ? { onSignIn: () => openSignIn(showStart) } : null);

/** The game-over claim line for the current callsign, or null when it is registered or its status is unknown. */
function nudgeFor(callsign: string): { callsign: string; onClaim: () => void } | null {
  const registered = registrationKnown?.callsign === callsign ? registrationKnown.registered : 'offline';
  return showNudge(callsign, registered) ? { callsign, onClaim: () => openRegistration(callsign, showOver) } : null;
}

/**
 * Takes the result of a settings read. Stored settings replace the local ones; the running real game keeps its
 * own settings, and the stored ones apply from the next game.
 */
function applyRefresh(r: SettingsRefresh): void {
  syncNote = r.kind === 'offline' ? 'Offline: settings and progress not synced' : '';
  updateSyncNote();
  if (r.kind !== 'applied') return;
  if (realGameRunning()) { storedSettingsForNextGame = r; return; }
  applyStoredSettings(r);
  applyConfig();
  updateHud();
}

/**
 * Replaces the local settings and theme with a callsign's stored ones. Does not push them into the engine or the
 * audio: the caller does that (applyConfig), or startRound builds the next game from them.
 */
function applyStoredSettings(r: Extract<SettingsRefresh, { kind: 'applied' }>): void {
  storedSettingsForNextGame = null;
  config = r.config;
  saveConfig(config);
  if (r.themeId !== null) {
    theme = themeById(r.themeId);
    saveThemeId(theme.id);
    applyTheme();
  }
}

/** Replaces the local personal-best table with the server's, when the server answers. */
function refreshPersonalBests(callsign: string): void {
  playerApi.readPersonalBests(callsign).then(
    (scores) => { if (scores !== null) saveHighScores(scores); },
    (err: unknown) => console.error('player sync: personal bests read failed', err),
  );
}

/** Uploads the local training history under the callsign, once per device. */
function migrateHistory(callsign: string): void {
  migrateLocalHistory(callsign, history, playerOutbox, migrationMarker)
    .catch((err: unknown) => console.error('player sync: history migration failed', err));
}

/** Posts queued chunks to the server. A failure is logged and the chunks stay queued for the next pass. */
function flushChunks(): Promise<void> {
  return chunkSender.flush().catch((err: unknown) => console.error('chunk queue: flush failed', err));
}

/** Stores one chunk in the queue, then posts the queue. A failed store is logged. Resolves when the post pass ends. */
function queueChunk(chunk: GameChunk): Promise<void> {
  return chunkQueue.add(chunk).then(flushChunks, (err: unknown) => console.error('chunk queue: could not store chunk', err));
}

/** Starts the running game's chunk stream: chunk 0 now, then a tick every CHUNK_INTERVAL_MS until endChunks. */
function startChunks(eng: Engine): void {
  const game = new GameChunker({
    gameId: crypto.randomUUID(),
    playedAt: roundStartedAt,
    scoringVersion: eng.scoringVersionId,
    name: loadCallsign(),
  });
  chunker = game;
  queueChunk(game.start(eng.gameRecord()));
  chunkTimer = setInterval(() => {
    if (chunker && engine) queueChunk(chunker.tick(engine.gameRecord(), state === 'paused'));
  }, CHUNK_INTERVAL_MS);
}

/** Stops the running game's periodic chunks and forgets its chunker. */
function endChunks(): void {
  if (chunkTimer !== null) clearInterval(chunkTimer);
  chunkTimer = null;
  chunker = null;
}

/**
 * Posts one chunk directly and also stores it in the queue. Used at pagehide, where a queued write may not finish before unload.
 * The direct post's rejection is ignored: unload rejects it even when the keepalive request lands, and the queued copy is the retry.
 */
function queueChunkOnPageHide(chunk: GameChunk): void {
  postChunk(chunkRequestBody(chunk, Date.now())).catch(() => {});
  chunkQueue.add(chunk).catch((err: unknown) => console.error('chunk queue: could not store chunk', err));
}

function openHowToPlay(): void {
  const screen = howToPlayPanel(showStart);
  show(screen.element, screen.back);
}

/** Entries the player has not seen yet, counted against the stored seen version. */
function unseenNewsCountNow(): number {
  return unseenNewsCount(PLAYER_NEWS, loadPlayerNewsSeen(), isOnboarded());
}

/** Which What's New item the title screen shows, counted against the stored seen version. */
function titleNewsPromptNow(): TitleNewsPrompt {
  return titleNewsPrompt(PLAYER_NEWS, loadPlayerNewsSeen(), isOnboarded());
}

/** The title screen's What's New item: pulsing for unseen entries or a first visit, otherwise a plain link. */
function titleNews(): { prompt: TitleNewsPrompt; onOpen: () => void } {
  return { prompt: titleNewsPromptNow(), onOpen: openWhatsNew };
}

/** Opens What's New from the title screen on the oldest unseen entry. The stored seen version moves to the newest entry, and the count shown is the one from before. */
function openWhatsNew(): void {
  const unseen = unseenNewsCountNow();
  const firstVisit = titleNewsPromptNow() === 'first-visit';
  savePlayerNewsSeen(newestNewsVersion(PLAYER_NEWS));
  showWhatsNew(unseen, firstVisit, whatsNewOpeningIndex(PLAYER_NEWS.length, unseen));
}

/** Shows What's New at `index`; More details opens How to Play on the linked section and returns here on back. */
function showWhatsNew(unseen: number, firstVisit: boolean, index: number): void {
  const screen = whatsNewPanel({
    entries: PLAYER_NEWS,
    unseen,
    firstVisit,
    startIndex: index,
    onClose: showStart,
    onDetails: (entryIndex, sectionId) => {
      const howTo = howToPlayPanel(() => showWhatsNew(unseen, firstVisit, entryIndex), sectionId);
      show(howTo.element, howTo.back);
    },
  });
  show(screen.element, screen.back);
  // The visits draw on the panel's canvas only after the panel is mounted; the loop ends when the canvas leaves the document.
  runNewsVisits(screen.element.querySelector('canvas.news-visits') as HTMLCanvasElement, theme, Math.random);
}

function showStart(): void {
  state = 'menu';
  engine = null;
  renderer.clear();
  updateHud();
  show(splashPanel(localScoresBlock(loadHighScores()), openHowToPlay, openSettings, openProgress, syncLine(), titleSignIn(), titleNews()));
  splashActive = true;
  progressKeyActive = true;
  // Swap the local table for the server board when the server answers and the player is still on the title screen.
  const { board, learningNote } = defaultBoard(config);
  void fetchBoard(board).then((entries) => {
    if (entries !== null && state === 'menu' && splashActive) {
      const onAdoptBoard = (adopted: Board): void => {
        config = applyConfigPatch(config, boardSettings(adopted));
        saveConfig(config);
        applyConfig();
        updateHud();
        recordSettings();
      };
      show(splashPanel(serverBoardBlock({ board, entries, learningNote, player: config }, fetchBoard, onAdoptBoard), openHowToPlay, openSettings, openProgress, syncLine(), titleSignIn(), titleNews()));
      splashActive = true; // show() clears it; the title screen is still up
      progressKeyActive = true;
    }
  });
}

function showOver(): void {
  show(gameOverPanel(engine!.score, lastRank, log, newGame, openSettings, openProgress, showStart, nudgeFor(loadCallsign()), syncLine()), showStart);
  // Focus after attach: an element not yet in the document ignores focus().
  (overlay.querySelector('#again') as HTMLButtonElement).focus();
  progressKeyActive = true;
}

function openProgress(): void {
  const back = state === 'over' ? showOver : showStart;
  const callsign = loadCallsign();
  if (!callsign) { show(progressPanel([]), back); return; }
  void playerApi.readProgress(callsign).then(
    (rows) => show(progressPanel(rows), back),
    (err: unknown) => {
      console.error('Could not load training history', err);
      show(progressLoadErrorPanel(), back);
    },
  );
}

/** The demo above the setup panels runs a little busier than the real game so each change shows quickly. */
const runConfig = (demo: boolean): Config => {
  if (demo) return { ...config, hints: false, spawnInterval: Math.min(config.spawnInterval, 2.5), maxAsteroids: Math.min(config.maxAsteroids, 4) };
  return config;
};

/** Starts a real game. Without a stored callsign the player is sent to the setup intro, whose first page requires one. */
function newGame(): void {
  if (!loadCallsign()) { startOnboarding(); return; }
  endDemo();
  void readSettings(loadCallsign()).then(applyRefresh);
  startRound(false);
}

/**
 * Plays the new character's level intro on director `d`, then begins the level on engine `eng`. The callback
 * acts only while `eng` is still the running game, so a callback left from an earlier game cannot reach a newer engine.
 */
function startLevelIntro(d: Director, eng: Engine, newChar: string): void {
  d.playLevelIntro(newChar, () => { if (engine === eng && state === 'playing') eng.beginLevel(); });
}

function startRound(demo: boolean): void {
  if (chunker) {
    queueChunk(chunker.final(engine!.gameRecord(), 'quit', state === 'paused'));
    endChunks();
  }
  if (!demo && storedSettingsForNextGame) applyStoredSettings(storedSettingsForNextGame);
  if (!demo) roundStartedAt = Date.now();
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
  saved = demo;
  session = demo ? null : {
    id: crypto.randomUUID(),
    startedAt: Date.now(),
    mode: config.mode,
    playback: config.playback,
    wpm: config.wpm,
    sidetone: config.sidetone,
    pool: [...config.pool],
    targeting: 'keyboard',
  };
  const cfg = runConfig(demo);
  director = new Director(audio.createSink(), audio.createSink(), audio, log, cfg, (target, at) => engine?.noteHeard(target, at), audio.createSink());
  const d = director;
  const levelSoon = new URLSearchParams(location.search).has('levelSoon'); // dev: level up after 2 answers per character
  const levelRule = !demo && isKochPool(cfg.pool, cfg.kochLength)
    ? kochLevelRule(levelSoon ? { minSeconds: 0, minAnswers: 2, minAccuracy: 0 } : undefined)
    : null;
  const eng = new Engine(cfg, WORLD, Math.random, audio, {
    selected: (a) => d.select(a),
    fired: () => audio?.sfx('pulse'),
    destroyed: () => audio?.sfx('explode'),
    wrong: () => audio?.sfx('wrong'),
    bonusPlay: (b) => d.playBonus(b),
    bonusCollected: () => { d.stopBonus(); audio?.sfx('explode'); },
    bonusGone: () => d.stopBonus(),
    shipLost: () => audio?.sfx('shipLost'),
    gameOver: () => {
      if (demo) return; // the demo tops its lives up and never ends
      d.stopAll();
      state = 'over';
      saveSession();
      const entry: HighScore = { score: engine!.score, at: Date.now(), wpm: engine!.config.wpm, hints: engine!.hintCount, name: loadCallsign() };
      // The engine ends a game only while it runs, so the game is not paused here.
      queueChunk(chunker!.final(engine!.gameRecord(), 'over', false));
      endChunks();
      const res = addHighScore(loadHighScores(), entry);
      lastRank = res.rank;
      saveHighScores(res.table);
      showOver();
    },
    levelUp: (change) => {
      config = levelUpConfig(config, change.pool);
      saveConfig(config);
      recordSettings();
      // The engine already holds the new pool when levelUp fires, so this setConfig does not hit the mid-level pool guard.
      eng.setConfig(runConfig(false));
      d.setConfig(runConfig(false));
      startLevelIntro(d, eng, change.newChar);
    },
  }, levelRule ? { levelRule } : {});
  engine = eng;
  if (!demo) startChunks(eng);
  paddle.setOptions(paddleOptions());
  const attack = new URLSearchParams(location.search).get('attack');
  if (attack && (ATTACK_STYLES as readonly string[]).includes(attack)) engine.attackStyle = attack as AttackStyle;
  const bonusSoon = new URLSearchParams(location.search).get('bonus');
  if (bonusSoon !== null) engine.setBonusInterval(2, 4); // dev: bring the bonus on quickly
  if (bonusSoon && bonusSoon in BONUS_DEFS) engine.setBonusKind(bonusSoon as BonusKind); // dev: /?bonus=duck forces a kind
  botFor = -1;
  if (demo) engine.setBonusInterval(1e6, 1e6);
  state = demo ? 'demo' : 'playing';
  if (!demo) show(null);
}

/** First run: demo on top, setup panels below. */
function startOnboarding(): void {
  renderer.clear();
  show(onboardingPanel({
    config: () => config,
    callsign: loadCallsign(),
    onChange: changeLive,
    onCallsign: saveCallsign,
    isRegisteredElsewhere,
    // Signing in finishes setup: the account's settings replace the ones setup would choose.
    onSignIn: () => openSignIn(startOnboarding, () => { markOnboarded(); savePlayerNewsSeen(newestNewsVersion(PLAYER_NEWS)); showStart(); }),
    needsRegistrationStep,
    registration: (callsign, onDone) => registrationPage(callsign, onDone),
    onCallsignEntered: async (callsign) => {
      saveCallsign(callsign);
      refreshRegistration(callsign);
      const refresh = await readSettings(callsign);
      applyRefresh(refresh);
      refreshPersonalBests(callsign);
      migrateHistory(callsign);
      welcomedBack = refresh.kind === 'applied';
      return welcomedBack;
    },
    onStep: (id) => {
      botOn = id !== 'input' && id !== 'paddle';
      botFor = -1;
      // The demo starts once the callsign is in; the first step has the whole screen to itself.
      if (id === 'callsign') { if (state === 'demo') endDemo(); }
      else if (state !== 'demo') { startRound(true); $('stage').classList.add('split'); }
    },
    onLegend: (text) => { legendEl.textContent = text; legendEl.hidden = !text; },
    onDone: () => {
      markOnboarded();
      savePlayerNewsSeen(newestNewsVersion(PLAYER_NEWS));
      if (!welcomedBack) recordSettings();
      welcomedBack = false;
      newGame();
    },
  }));
}

const legendEl = $('legend');
function detected(kind: 'keys' | 'mouse'): void {
  overlay.firstElementChild?.dispatchEvent(new CustomEvent('paddle-detected', { detail: kind }));
}

function endDemo(): void {
  $('stage').classList.remove('split');
  legendEl.hidden = true;
  if (state !== 'demo') return;
  director?.stopAll();
  paddle.reset();
  engine = null;
  renderer.clear();
  state = 'menu';
}

/** Apply a setting while the demo runs, and let the player hear the difference. */
function changeLive(patch: Partial<Config>): void {
  config = applyConfigPatch(config, patch);
  saveConfig(config);
  applyConfig();
  if ('wpm' in patch || 'sidetone' in patch || 'volume' in patch || 'repeatGap' in patch || 'playback' in patch) {
    if (replayTimer) clearTimeout(replayTimer);
    replayTimer = setTimeout(() => director?.replay(), 350);
  }
}

function applyConfig(): void {
  audio?.setVolume(config.volume);
  audio?.setSfx(config.sfx, config.sfxVolume);
  paddle.setOptions(paddleOptions());
  // A finished game keeps the settings it was played with; only a running game or the demo takes changes.
  if (engine && !engine.gameOver) engine.setConfig(runConfig(state === 'demo'));
  director?.setConfig(runConfig(state === 'demo'));
}

/** The demo ship answers the selected asteroid once its sound has played. */
function demoBot(): void {
  const a = engine?.selected;
  if (!engine || !a || !botOn) return;
  if (a.id !== botFor) {
    botFor = a.id;
    botAt = wall + renderMorse(a.char, { wpm: config.wpm, extraCharUnits: config.extraCharUnits }).duration + 1.6;
  } else if (wall >= botAt) {
    answer(a.char);
  }
}

/** Silence everything: Morse, held key tone, queued replays, and any effect tails. */
function silence(): void {
  if (replayTimer) { clearTimeout(replayTimer); replayTimer = null; }
  director?.stopAll();
  keyTone?.off();
  if (state !== 'demo') void audio?.suspend();
}

function openSettings(): void {
  if (state === 'playing') { state = 'paused'; }
  if (state === 'paused') silence();
  const resumeState = engine && !engine.gameOver ? 'paused' : state;
  const closeSettings = (): void => {
    if (resumeState === 'paused') show(showPaused());
    else (state === 'over' ? showOver : showStart)();
  };
  const configAtOpen = config;
  const themeAtOpen = theme.id;
  show(
    settingsPanel(
      config,
      theme.id,
      loadCallsign(),
      settingsAccount(),
      (next, themeId, callsign) => {
        applySettings(next, themeId, callsign, configAtOpen, themeAtOpen).catch((err: unknown) => console.error('settings: apply failed', err));
      },
      closeSettings,
      () => clearTrainingHistory(loadCallsign(), playerApi, playerOutbox, history, migrationMarker),
    ),
    closeSettings,
  );
}

/** The account state the Settings panel shows. Signing out reopens Settings, which then shows the signed-out fields. */
const settingsAccount = (): SettingsAccount => ({
  signedInAs: accountState.signedInCallsign() || null,
  isRegisteredElsewhere,
  passwordAccountEmails: async () => {
    const who = await readSession();
    return who.kind === 'signed-in' && who.method === 'password' ? { email: who.email, pendingEmail: who.pendingEmail } : null;
  },
  onResendConfirmation: () => accountApi.resendMyConfirmation(),
  onChangeEmail: openChangeEmail,
  onSignOut: async () => {
    const outcome = await signOutEndingGame({
      gameRunning: realGameRunning,
      confirmEndGame: () => confirm('You will have to abort your current game to sign out. Is this OK?'),
      endGame: async () => {
        await quit();
        // A flush already running when the final chunk was stored may have read the queue before it; this pass sends it.
        await flushChunks();
      },
      signOut: () => accountApi.signOut(),
    });
    if (outcome === 'cancelled') return;
    accountState.signedOut();
    openSettings();
  },
});

/**
 * Applies the Settings panel. Switching to another callsign first takes that callsign's stored settings and keeps the
 * fields edited in this Apply; the result is written to the server only when something was edited.
 */
async function applySettings(next: Config, themeId: string, callsign: string, configAtOpen: Config, themeAtOpen: string): Promise<void> {
  const switching = callsign !== loadCallsign();
  const abortMessage = 'You will have to abort your current game to change settings. Is this OK?';
  // A callsign switch ends a running game (its score belongs to the old callsign). Asked before anything changes,
  // so a cancel leaves the callsign, scores and settings as they were.
  const abortForSwitch = switching && realGameRunning();
  if (abortForSwitch && !confirm(abortMessage)) return;
  let final = { config: next, themeId };
  let record = true;
  if (switching) {
    saveCallsign(callsign);
    refreshRegistration(callsign);
    saveHighScores([]);
    const refresh = await readSettings(callsign);
    const result = settingsAfterCallsignSwitch(
      { config, themeId: theme.id },
      refresh,
      changedFields(configAtOpen, next),
      themeId !== themeAtOpen ? themeId : null,
    );
    final = { config: result.config, themeId: result.themeId };
    record = result.changed;
    syncNote = refresh.kind === 'offline' ? 'Offline: settings and progress not synced' : '';
    refreshPersonalBests(callsign);
    migrateHistory(callsign);
  }
  if (abortForSwitch || (realGameRunning() && changesGame(config, final.config))) {
    if (!abortForSwitch && !confirm(abortMessage)) return;
    // Stored before quit(): quit() scores with engine.config.wpm, the running game's value, not the saved config.
    storeSettings(final.config, final.themeId, callsign, record);
    quit();
    return;
  }
  storeSettings(final.config, final.themeId, callsign, record);
  applyConfig();
  if (engine && !engine.gameOver) resume();
  else (state === 'over' ? showOver : showStart)();
}

/** Saves the Settings panel's values, applies the theme and queues them for the server when `record`. Does not change the running game. */
function storeSettings(next: Config, themeId: string, callsign: string, record: boolean): void {
  storedSettingsForNextGame = null;
  saveCallsign(callsign);
  config = next;
  saveConfig(config);
  theme = themeById(themeId);
  saveThemeId(theme.id);
  applyTheme();
  if (record) recordSettings();
}

function showPaused(): HTMLElement {
  return pausedPanel(resume, openSettings, newGame, quit);
}

/** Leave a round in progress: bank its score, then return to the title screen. Resolves when the final chunk's post pass ends. */
function quit(): Promise<void> {
  silence();
  saveSession();
  if (engine) {
    const entry: HighScore = { score: engine.score, at: Date.now(), wpm: engine.config.wpm, hints: engine.hintCount, name: loadCallsign() };
    saveHighScores(addHighScore(loadHighScores(), entry).table);
  }
  let finalChunkPosted = Promise.resolve();
  if (chunker && engine) {
    finalChunkPosted = queueChunk(chunker.final(engine.gameRecord(), 'quit', state === 'paused'));
    endChunks();
  }
  showStart();
  return finalChunkPosted;
}

function pause(): void {
  if (state !== 'playing') return;
  state = 'paused';
  silence();
  paddle.reset();
  show(showPaused());
  if (chunker && engine) queueChunk(chunker.tick(engine.gameRecord(), true));
}

function resume(): void {
  if (state !== 'paused' || !engine) return;
  state = 'playing';
  show(null);
  last = performance.now();
  if (chunker) queueChunk(chunker.tick(engine.gameRecord(), false));
  // Un-freeze the audio, then re-announce the selection so the target's tone restarts after a pause.
  const eng = engine;
  void audio?.resume().then(() => {
    if (state !== 'playing') return;
    if (eng.levelIntro) startLevelIntro(director!, eng, eng.levelIntro.newChar);
    else director?.select(eng.selected);
  });
}

/** Route an answer from the keyboard or the paddle: a heard bonus letter first, otherwise the selected asteroid. */
function answer(ch: string): void {
  if (!live() || !engine || !audio) return;
  if (engine.levelIntro) return; // answers wait for the level intro to end
  if (engine.claimBonus(ch)) return; // a heard bonus letter is not an asteroid attempt
  // Log first: a correct answer re-selects, which retargets the log.
  log.recordAttempt(audio.now(), ch, engine.selected?.hinted === true);
  engine.submit(ch);
}

function typeable(e: KeyboardEvent): boolean {
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ';
}

window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  const inForm = target instanceof HTMLInputElement || target instanceof HTMLSelectElement;
  if (e.key === 'F3') { e.preventDefault(); if (progressKeyActive && !e.repeat && !inForm) openProgress(); return; }

  if (splashActive) {
    // Any real key starts; modifiers alone, Esc, and keys on the splash's own buttons, links and board rows don't.
    const modifier = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Escape', 'Tab'].includes(e.key);
    if (modifier || e.repeat || target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement || target instanceof HTMLTableRowElement) return;
    e.preventDefault();
    if (isOnboarded()) newGame();
    else startOnboarding();
    return;
  }

  if (state === 'demo') {
    // Only the player's answers; Tab, Space and Enter stay with the setup controls.
    if ((target instanceof HTMLInputElement && target.type === 'text') || e.ctrlKey && !paddleForCode(e.code)) return;
    if (paddle.key(e, true)) { e.preventDefault(); detected('keys'); return; }
    if (typeable(e) && !e.repeat && activeConfig().mode !== 'send') { e.preventDefault(); answer(e.key); }
    return;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    // A panel with its own Esc (Settings over Pause) closes before Pause resumes.
    if (state === 'playing') pause();
    else if (panelEscape) panelEscape();
    else if (state === 'paused') resume();
    return;
  }
  if (state !== 'playing' || !engine || inForm) return;
  if (paddle.key(e, true)) {
    e.preventDefault();
    return;
  }
  if (e.code === 'Backquote') { // the hint key never reaches answer(), whether or not hints are on
    e.preventDefault();
    if (!e.repeat) engine.hint();
    return;
  }

  switch (e.key) {
    case ' ': // replay the selected asteroid
      e.preventDefault();
      if (!e.repeat && director?.replay()) engine.noteReplay();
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
  if (activeConfig().mode === 'send') return; // send mode is answered with the paddle
  answer(e.key);
});

// Lakey-style paddles are a USB mouse. Only while playing, and never on real controls.
const isControl = (t: EventTarget | null) => t instanceof Element && !!t.closest('button, a, input, select, textarea');
// Never on real controls, so the Lakey can still press the panel's buttons.
const mouseLive = (t: EventTarget | null) => live() && !isControl(t);
window.addEventListener('mousedown', (e) => {
  if (!mouseLive(e.target)) return;
  if (paddle.mouse(e.button, true)) { e.preventDefault(); if (state === 'demo') detected('mouse'); }
}, true);
window.addEventListener('mouseup', (e) => {
  // Always release the contact so the keyer can't stick, but never cancel a release on a real control:
  // preventDefault on mouseup makes Firefox revert a dragged slider to where it started.
  if (paddle.mouse(e.button, false) && live() && !isControl(e.target)) e.preventDefault();
}, true);
window.addEventListener('contextmenu', (e) => {
  if (paddle.usesMouse && mouseLive(e.target)) e.preventDefault();
}, true);

window.addEventListener('keyup', (e) => {
  if (live() && paddle.key(e, false)) e.preventDefault();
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
  if (engine && state === 'demo') {
    if (engine.lives < 3) engine.lives = 3;
    demoBot();
  }
  if (engine && (live() || state === 'over')) {
    engine.update(dt);
    director?.update();
  }
  if (engine) {
    renderer.draw(engine, {
      config: engine.config, clock: wall,
      thrustAge: wall - thrustAt, thrustDir, paused: state === 'paused',
      responseSeconds: log.recentMedianLatency(RESPONSE_TIME_WINDOW),
    });
    updateHud();
  }
  requestAnimationFrame(frame);
}

applyTheme();
updateHud();
// A reset link opens the new-password page, and a confirmation link the confirm-email page, once the intro has finished.
// Each parameter is then removed from the address.
const resetToken = resetTokenFromSearch(location.search);
const confirmTokenInAddress = confirmTokenFromSearch(location.search);
// The token is kept for the tab, so reloading the confirm page reopens it instead of dropping the player on the title screen.
if (confirmTokenInAddress !== null) saveConfirmToken(confirmTokenInAddress);
const confirmToken = confirmTokenInAddress ?? loadConfirmToken();
if (resetToken !== null || confirmTokenInAddress !== null) {
  const addressWithoutLinkToken = new URL(location.href);
  if (resetToken !== null) addressWithoutLinkToken.searchParams.delete('reset');
  if (confirmTokenInAddress !== null) addressWithoutLinkToken.searchParams.delete('confirm');
  window.history.replaceState(window.history.state, '', addressWithoutLinkToken);
}
const openLinkedPageOrStart = (): void => {
  if (resetToken !== null) openNewPassword(resetToken);
  else if (confirmToken !== null) openConfirmEmail(confirmToken);
  else showStart();
};
playIntro($('stage'), PAGES, openLinkedPageOrStart, theme, () => {
  audio ??= new CwAudio();
  audio.setVolume(config.volume);
  audio.setSfx(config.sfx, config.sfxVolume);
  return audio;
}, introStartPage(location.search, PAGES));
addEventListener('pagehide', () => {
  saveSession();
  if (chunker && engine && !engine.gameOver) queueChunkOnPageHide(chunker.tick(engine.gameRecord(), state === 'paused'));
});
requestAnimationFrame(frame);
deleteLegacyScoreQueue();
flushChunks();
setInterval(flushChunks, FLUSH_INTERVAL_MS);
flushPlayerOutbox();
setInterval(flushPlayerOutbox, FLUSH_INTERVAL_MS);
void startSession();
