// What's New screen: a count of entries new since the last visit, then one entry per card with Previous / Next.
// Esc is not handled here. main's panelEscape calls back(), so the screen works after focus leaves it.
// Owns the panel markup and paging. Does not own the seen-version storage or the background visit animation;
// it creates canvas.news-visits behind the card for that animation to draw on.

import type { PlayerNewsEntry } from '../news/playerNewsLog';

export interface WhatsNewScreen {
  element: HTMLElement;
  /** Calls onClose; the screen has no internal sub-view to return from. */
  back(): void;
}

export function newsCountText(unseen: number): string {
  if (unseen === 0) return 'No new changes since your last visit';
  if (unseen === 1) return '1 new change since your last visit';
  return `${unseen} new changes since your last visit`;
}

/** Index after a step of delta (-1 or +1), held within [0, length - 1]. */
export function stepNewsPage(index: number, delta: -1 | 1, length: number): number {
  return Math.min(length - 1, Math.max(0, index + delta));
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function keyCap(key: string): HTMLElement {
  return make('kbd', undefined, key);
}

/** Builds the date line, title, copy and optional details link for one entry. Text is set with textContent only. */
function entryNodes(entry: PlayerNewsEntry, isNew: boolean, openDetails: (sectionId: string) => void): Node[] {
  const date = make('p', 'news-date', entry.date);
  if (isNew) date.append(make('span', 'news-new', 'NEW'));
  const nodes: Node[] = [date, make('h3', 'news-title', `Feature: ${entry.title}`)];
  for (const line of entry.copy) nodes.push(make('p', 'news-copy', line));
  const sectionId = entry.detailsSectionId;
  if (sectionId !== null) {
    const details = make('button', 'news-details', 'More details here →');
    details.type = 'button';
    details.addEventListener('click', () => openDetails(sectionId));
    nodes.push(details);
  }
  return nodes;
}

/** Whether the entry at `index` is unseen. Entries are oldest first, so the unseen ones are the last `unseen`. */
export function isUnseenNewsIndex(index: number, entryCount: number, unseen: number): boolean {
  return index >= entryCount - unseen;
}

/** The entry What's New opens on: the oldest unseen entry, or the first entry when none is unseen. */
export function whatsNewOpeningIndex(entryCount: number, unseen: number): number {
  return unseen === 0 ? 0 : entryCount - unseen;
}

export function whatsNewPanel(o: {
  entries: readonly PlayerNewsEntry[];
  unseen: number;            // fixed when the screen first opens; the last `unseen` entries carry NEW
  firstVisit: boolean;        // the visitor has never played; the "since your last visit" count line is hidden and entries are not dimmed as seen
  startIndex: number;
  onClose: () => void;        // back() calls this
  onDetails: (index: number, sectionId: string) => void;
}): WhatsNewScreen {
  const { entries, unseen, firstVisit, startIndex, onClose, onDetails } = o;
  if (entries.length === 0) throw new Error('whatsNewPanel: entries must not be empty');
  if (!Number.isInteger(unseen) || unseen < 0 || unseen > entries.length) {
    throw new Error(`whatsNewPanel: unseen ${unseen} is outside 0..${entries.length}`);
  }
  if (!Number.isInteger(startIndex) || startIndex < 0 || startIndex >= entries.length) {
    throw new Error(`whatsNewPanel: startIndex ${startIndex} is outside 0..${entries.length - 1}`);
  }

  const root = make('div', 'whatsnew');
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', "What's new");

  const visits = make('canvas', 'news-visits');
  visits.setAttribute('aria-hidden', 'true');

  const count = make('p', 'news-count', newsCountText(unseen));
  count.hidden = firstVisit;
  const entryArea = make('div', 'news-entry');

  const previous = make('button', undefined, '← Previous');
  previous.type = 'button';
  const position = make('p', 'news-pos');
  const next = make('button', undefined, 'Next →');
  next.type = 'button';
  const pager = make('div', 'news-pager');
  pager.append(previous, position, next);

  const card = make('div', 'news-card');
  card.append(make('h2', undefined, "WHAT'S NEW"), count, entryArea, pager);

  const hint = make('p', 'news-hint');
  hint.append(keyCap('←'), ' ', keyCap('→'), ' page · ', keyCap('Esc'), ' back to title');

  root.append(visits, card, hint);

  let index = startIndex;

  const render = (): void => {
    const shown = index;
    const isNew = isUnseenNewsIndex(shown, entries.length, unseen);
    entryArea.classList.toggle('seen', !isNew && !firstVisit);
    entryArea.replaceChildren(
      ...entryNodes(entries[shown]!, isNew, (sectionId) => onDetails(shown, sectionId)),
    );
    position.textContent = `${index + 1} / ${entries.length}`;
    previous.disabled = index === 0;
    next.disabled = index === entries.length - 1;
  };

  const page = (delta: -1 | 1): void => {
    const target = stepNewsPage(index, delta, entries.length);
    if (target === index) return;
    index = target;
    const focusWasInside = root.contains(document.activeElement);
    render();
    // A focused control that was removed or disabled drops focus to the body; return it to the panel.
    if (focusWasInside && !root.contains(document.activeElement)) root.focus();
  };

  previous.addEventListener('click', () => page(-1));
  next.addEventListener('click', () => page(1));
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    page(e.key === 'ArrowLeft' ? -1 : 1);
  });

  render();

  // The panel is mounted by the caller after this returns; focus() on a detached element is a no-op.
  queueMicrotask(() => root.focus());

  return {
    element: root,
    back: () => onClose(),
  };
}
