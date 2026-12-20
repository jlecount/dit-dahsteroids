// How To Play screen: a menu of sections, with one section shown at a time.
// Esc is not handled here. main's panelEscape calls back(), so the screen works after focus leaves it.

import { HOW_TO_PLAY_INTRO, HOW_TO_PLAY_SECTIONS, type HowToPlayBlock, type HowToPlaySection } from './howToPlayContent';

export interface HowToPlayScreen {
  element: HTMLElement;
  /** Section -> menu; menu -> onClose(). */
  back(): void;
}

const MENU_HINT_HTML = '<kbd>↑</kbd> <kbd>↓</kbd> choose · <kbd>Enter</kbd> open · <b><kbd>Esc</kbd> back to title</b>';
const SECTION_HINT_HTML = '<b><kbd>Esc</kbd> back</b>';

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Renders a space-separated key list: each token is a key, and a token with `+` is a chord of keys. */
function keyNodes(text: string): Node[] {
  return text.split(' ').flatMap((token, i) => {
    const keys = token.split('+').map((key) => make('kbd', undefined, key));
    const nodes: Node[] = keys.flatMap((kbd, j) => (j === 0 ? [kbd] : [document.createTextNode('+'), kbd]));
    return i === 0 ? nodes : [document.createTextNode(' '), ...nodes];
  });
}

function blockNodes(block: HowToPlayBlock): Node[] {
  switch (block.kind) {
    case 'terms': {
      const list = make('dl');
      for (const row of block.rows) {
        const term = make('dt');
        if (row.keys) term.append(...keyNodes(row.term));
        else term.textContent = row.term;
        list.append(term, make('dd', row.points ? 'pts' : undefined, row.text));
      }
      return [list];
    }
    case 'text':
      return [make('p', block.note ? 'note' : undefined, block.text)];
    case 'list': {
      const list = make('ul');
      list.append(...block.items.map((item) => make('li', undefined, item)));
      return [list];
    }
  }
}

function sectionPage(section: HowToPlaySection): HTMLElement {
  const page = make('div', 'page');
  page.hidden = true;
  // A non-breaking space keeps the heading block the same height on sections without a location.
  page.append(make('h2', undefined, section.title), make('p', 'where', section.where ?? ' '));
  for (const block of section.blocks) page.append(...blockNodes(block));
  return page;
}

/**
 * With `openAt`, the panel opens on that section and back() from it calls onClose without showing the menu.
 * An id that names no section throws.
 */
export function howToPlayPanel(onClose: () => void, openAt?: string): HowToPlayScreen {

  const root = make('div', 'howto');
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'How to play');

  const sections = HOW_TO_PLAY_SECTIONS.map((section) => {
    const button = make('button', undefined, section.title);
    button.type = 'button';
    return { section, button, page: sectionPage(section) };
  });
  const menuButtons = sections.map((s) => s.button);

  const openingSection = openAt === undefined ? undefined : sections.find((s) => s.section.id === openAt);
  if (openAt !== undefined && openingSection === undefined) {
    throw new Error(`howToPlayPanel: no How to Play section has id "${openAt}"`);
  }

  const menu = make('div');
  menu.append(make('h1', undefined, 'HOW TO PLAY'));
  HOW_TO_PLAY_INTRO.forEach((line, i) => {
    menu.append(make('p', i === HOW_TO_PLAY_INTRO.length - 1 ? 'story last' : 'story', line));
  });
  const menuList = make('ul', 'menu');
  for (const button of menuButtons) {
    const item = make('li');
    item.append(button);
    menuList.append(item);
  }
  const menuHint = make('p', 'hint');
  menuHint.innerHTML = MENU_HINT_HTML;
  menu.append(menuList, menuHint);

  const sectionHint = make('p', 'hint');
  sectionHint.innerHTML = SECTION_HINT_HTML;
  sectionHint.hidden = true;

  root.append(menu, ...sections.map((s) => s.page), sectionHint);

  /** The menu item whose section was opened last; back() returns focus here. */
  let lastChosen = menuButtons[0]!;
  /** False when the panel opened straight on a section, so the menu has never been shown. */
  let menuShownOnce = openingSection === undefined;

  const showMenu = (): void => {
    menuShownOnce = true;
    for (const s of sections) s.page.hidden = true;
    sectionHint.hidden = true;
    menu.hidden = false;
    lastChosen.focus();
  };

  const showSection = (chosen: (typeof sections)[number]): void => {
    lastChosen = chosen.button;
    menu.hidden = true;
    for (const s of sections) s.page.hidden = s !== chosen;
    sectionHint.hidden = false;
    root.focus();
  };

  sections.forEach((s) => s.button.addEventListener('click', () => showSection(s)));

  root.addEventListener('keydown', (e) => {
    if (menu.hidden || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const current = Math.max(0, menuButtons.indexOf(document.activeElement as HTMLButtonElement));
    const step = e.key === 'ArrowDown' ? 1 : menuButtons.length - 1;
    menuButtons[(current + step) % menuButtons.length]!.focus();
  });

  if (openingSection) showSection(openingSection);

  // The panel is mounted by the caller after this returns; focus() on a detached element is a no-op.
  // A panel opened on a section focuses its root, since the menu button for that section is hidden.
  queueMicrotask(() => (openingSection ? root.focus() : lastChosen.focus()));

  return {
    element: root,
    back: () => {
      if (menu.hidden && menuShownOnce) showMenu();
      else onClose();
    },
  };
}
