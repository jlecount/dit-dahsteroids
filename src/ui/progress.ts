// Progress screen: BY DAY, BY CHARACTER and MOST MISSED views over stored attempts.
// Esc is not handled here. main's panelEscape calls back(), so the screen works after focus leaves it.

import type { StoredAttempt } from '../training/history';
import {
  MOST_MISSED_MIN_ANSWERS,
  dayLabel,
  mostMissed,
  progressByCharacter,
  progressByDay,
  type CharacterProgressTable,
  type DayProgress,
  type MissedCharacter,
} from '../training/progress';
import { esc } from './escape';

export type ProgressView = 'day' | 'char' | 'miss';
export const PROGRESS_VIEWS: readonly ProgressView[] = ['day', 'char', 'miss'];

const VIEW_TITLES: Record<ProgressView, string> = { day: 'BY DAY', char: 'BY CHARACTER', miss: 'MOST MISSED' };
const BAR_CELLS = 12;
const MISS_CELLS_PER_UNIT_RATE = 24;
const SPARK_BLOCKS = '▁▂▃▄▅▆▇█';
const NO_HISTORY_HTML = '<p class="empty">No training history yet. Play a round and it will appear here.</p>';
const NO_MISSES_HTML = `<p class="empty">No misses yet. A character shows here after ${MOST_MISSED_MIN_ANSWERS} answers.</p>`;
const VIEW_HINT_HTML = '<kbd>←</kbd> <kbd>→</kbd> switch view · <b><kbd>Esc</kbd> back</b>';
const LOAD_ERROR_HTML = '<p class="empty">Could not load training history.</p>';
const BACK_HINT_HTML = '<b><kbd>Esc</kbd> back</b>';

/** Steps through the views in order, wrapping at both ends. */
export function nextProgressView(view: ProgressView, step: 1 | -1): ProgressView {
  const i = PROGRESS_VIEWS.indexOf(view);
  return PROGRESS_VIEWS[(i + step + PROGRESS_VIEWS.length) % PROGRESS_VIEWS.length]!;
}

/** Twelve cells: filled for the accuracy rounded to a whole cell, shaded for the rest. */
export function accuracyBar(acc: number): string {
  const filled = Math.round(acc * BAR_CELLS);
  return '█'.repeat(filled) + '░'.repeat(BAR_CELLS - filled);
}

/** Filled cells only, one cell per 1/24 of miss rate, at most twelve. */
export function missBar(missRate: number): string {
  return '█'.repeat(Math.min(BAR_CELLS, Math.round(missRate * MISS_CELLS_PER_UNIT_RATE)));
}

/** One block per day, mapped from accuracy 0.5 (lowest block) to 1 (highest). A day with no answers is a dot. */
export function sparkline(daily: (number | null)[]): string {
  return daily
    .map((acc) => {
      if (acc === null) return '·';
      const level = Math.min(SPARK_BLOCKS.length - 1, Math.max(0, Math.round(((acc - 0.5) / 0.5) * (SPARK_BLOCKS.length - 1))));
      return SPARK_BLOCKS[level]!;
    })
    .join('');
}

const percent = (v: number): string => `${Math.round(v * 100)}%`;

function dayTableHtml(rows: DayProgress[]): string {
  const body = rows
    .map(
      (r) =>
        `<tr><td class="key">${dayLabel(r.day)}</td><td>${r.answers}</td><td class="l bar">${accuracyBar(r.accuracy)}</td>` +
        `<td>${percent(r.accuracy)}</td><td>${r.medianLatency === null ? '—' : `${r.medianLatency.toFixed(2)} s`}</td></tr>`,
    )
    .join('');
  return (
    '<table class="progress-table"><tr><th class="l">DATE</th><th>ANSWERS</th><th class="l">ACCURACY</th><th></th><th>MEDIAN</th></tr>' +
    `${body}</table>`
  );
}

function charTableHtml(table: CharacterProgressTable): string {
  const first = dayLabel(table.days[0]!);
  const last = dayLabel(table.days[table.days.length - 1]!);
  const body = table.rows
    .map((r) => {
      const change =
        r.change === null
          ? '<td>—</td>'
          : `<td class="${r.change >= 0 ? 'up' : 'down'}">${r.change >= 0 ? '▲' : '▼'} ${Math.abs(r.change)}</td>`;
      return (
        `<tr><td class="ch">${esc(r.char)}</td><td class="key">${dayLabel(r.firstDay)}</td>` +
        `<td class="l spark">${sparkline(r.daily)}</td><td>${percent(r.now)}</td>${change}</tr>`
      );
    })
    .join('');
  return (
    '<table class="progress-table"><tr><th>CHAR</th><th class="l">SINCE</th>' +
    `<th class="l">ACCURACY ${first} → ${last}</th><th>NOW</th><th>CHANGE</th></tr>${body}</table>`
  );
}

function missTableHtml(rows: MissedCharacter[]): string {
  const body = rows
    .map(
      (r) =>
        `<tr><td class="ch">${esc(r.char)}</td><td>${r.misses} / ${r.answers}</td>` +
        `<td class="l bar down">${missBar(r.missRate)}</td><td>${percent(r.missRate)}</td>` +
        `<td class="l">${r.typedInstead.map((t) => `<span class="ch-inline">${esc(t.typed)}</span> ×${t.count}`).join('&nbsp;&nbsp; ')}</td></tr>`,
    )
    .join('');
  return (
    '<table class="progress-table"><tr><th>CHAR</th><th>MISSED</th><th class="l">MISS RATE</th><th></th>' +
    `<th class="l">TYPED INSTEAD</th></tr>${body}</table>`
  );
}

/** Body HTML for each view. With no history every view shows the same empty message. */
function viewBodiesHtml(attempts: StoredAttempt[]): Record<ProgressView, string> {
  const days = progressByDay(attempts);
  if (days.length === 0) return { day: NO_HISTORY_HTML, char: NO_HISTORY_HTML, miss: NO_HISTORY_HTML };
  const missed = mostMissed(attempts);
  return {
    day: dayTableHtml(days),
    char: charTableHtml(progressByCharacter(attempts)),
    miss: missed.length > 0 ? missTableHtml(missed) : NO_MISSES_HTML,
  };
}

/** The Progress dialog: the PROGRESS heading, the given body and a hint line. */
function progressFrame(bodyHtml: string, hintHtml: string): HTMLElement {
  const root = document.createElement('div');
  root.className = 'howto';
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Progress');
  root.innerHTML = `<div class="page wide"><h2>PROGRESS</h2>${bodyHtml}</div><p class="hint">${hintHtml}</p>`;
  return root;
}

/** Progress when stored history could not be read. Esc returns from it like any Progress view. */
export function progressLoadErrorPanel(): HTMLElement {
  const root = progressFrame(LOAD_ERROR_HTML, BACK_HINT_HTML);
  // The panel is mounted by the caller after this returns; focus() on a detached element is a no-op.
  queueMicrotask(() => root.focus());
  return root;
}

export function progressPanel(attempts: StoredAttempt[]): HTMLElement {
  const bodies = viewBodiesHtml(attempts);
  const tabsHtml = PROGRESS_VIEWS.map((v) => `<button type="button" data-view="${v}">${VIEW_TITLES[v]}</button>`).join('');
  const viewsHtml = PROGRESS_VIEWS.map((v) => `<div class="progress-view" data-view="${v}">${bodies[v]}</div>`).join('');
  const root = progressFrame(`<p class="tabs">${tabsHtml}</p>${viewsHtml}`, VIEW_HINT_HTML);

  const tabOf = new Map<ProgressView, HTMLButtonElement>();
  const viewOf = new Map<ProgressView, HTMLElement>();
  for (const v of PROGRESS_VIEWS) {
    tabOf.set(v, root.querySelector<HTMLButtonElement>(`.tabs button[data-view="${v}"]`)!);
    viewOf.set(v, root.querySelector<HTMLElement>(`.progress-view[data-view="${v}"]`)!);
  }

  let current: ProgressView = 'day';
  const showView = (view: ProgressView): void => {
    current = view;
    for (const v of PROGRESS_VIEWS) {
      viewOf.get(v)!.hidden = v !== view;
      tabOf.get(v)!.classList.toggle('on', v === view);
    }
  };
  showView(current);

  for (const v of PROGRESS_VIEWS) tabOf.get(v)!.addEventListener('click', () => showView(v));

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    showView(nextProgressView(current, e.key === 'ArrowRight' ? 1 : -1));
  });

  // The panel is mounted by the caller after this returns; focus() on a detached element is a no-op.
  queueMicrotask(() => root.focus());

  return root;
}
