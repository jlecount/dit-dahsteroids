/**
 * The scores block of the title screen: the local table when offline, or the server board with its browse row and
 * detail panel. Owns the DOM of the board list, the detail panel and the cyclers; board rules live in leaderboard.ts.
 */
import { MAX_HIGH_SCORES, type HighScore } from '../training/highscores';
import {
  axisLabel,
  boardLabel,
  boardOffer,
  boardSettings,
  createBoardLoader,
  cycleBoard,
  entryDetail,
  slotText,
  type Board,
  type BoardAxis,
  type BoardEntry,
  type EntryDetail,
  type PlayerBoardSettings,
  type RowFields,
} from '../training/leaderboard';

/**
 * Board parts that the title screen starts with: the board, its entries, whether the Learning note applies, and the
 * player's settings that the offer line compares the board against.
 */
export interface InitialBoard {
  board: Board;
  entries: BoardEntry[];
  learningNote: boolean;
  player: PlayerBoardSettings;
}

const AXES: readonly BoardAxis[] = ['mode', 'difficulty', 'progressive'];
const LEARNING_NOTE = 'Learning mode has no board. Showing Receive.';
const LOAD_FAILED = 'Could not load this board.';
/** Index in EntryDetail.facts of the group holding the Character set fact; the character grid follows it. */
const CHARACTER_SET_GROUP = 1;

/** The offline title block: the local top scores, with no board label, browse row or detail panel. */
export function localScoresBlock(scores: HighScore[]): HTMLElement {
  const block = el('div', 'scores-block');
  block.append(heading('LOCAL SCORES (unofficial)'), rowTable(padSlots(scores)));
  return block;
}

/**
 * The server board block. Each cycler change requests the board it names; a response that a later change has
 * superseded is dropped. A failed request shows LOAD_FAILED in place of the rows.
 */
export function serverBoardBlock(
  initial: InitialBoard,
  load: (board: Board) => Promise<BoardEntry[] | null>,
  onAdoptBoard: (board: Board) => void,
): HTMLElement {
  const loadBoard = createBoardLoader(load);
  let board = initial.board;
  let player = initial.player;

  const block = el('div', 'scores-block');
  const grid = el('div', 'board-grid');
  const list = el('div', 'board-list');
  const label = el('p', 'board-label');
  const note = el('p', 'board-note');
  note.textContent = LEARNING_NOTE;
  note.hidden = !initial.learningNote;
  const rowsArea = el('div', 'board-rows');
  const detail = el('div', 'board-detail');
  list.append(heading('HIGH SCORES'), label, note, rowsArea);
  grid.append(list, detail);

  const valueElements = new Map<BoardAxis, HTMLElement>();
  const cyclers = el('div', 'cyclers');
  for (const axis of AXES) {
    const value = el('span', 'cycler-value');
    valueElements.set(axis, value);
    const group = el('div', 'cycler');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', axis);
    group.append(
      stepButton('◀', `Previous ${axis}`, () => void step(axis, -1)),
      value,
      stepButton('▶', `Next ${axis}`, () => void step(axis, 1)),
    );
    cyclers.append(group);
  }
  const browse = el('div', 'board-browse');
  browse.textContent = 'BROWSE LEADERBOARDS';
  const offer = el('button', 'board-offer') as HTMLButtonElement;
  offer.type = 'button';
  offer.addEventListener('click', () => {
    if (!offer.classList.contains('shown')) return;
    onAdoptBoard(board);
    player = boardSettings(board);
    note.hidden = true;
    showOffer();
  });

  function showBoardText(): void {
    label.textContent = boardLabel(board);
    for (const axis of AXES) valueElements.get(axis)!.textContent = axisLabel(board, axis);
    showOffer();
  }

  function showOffer(): void {
    const text = boardOffer(player, board);
    offer.textContent = text ?? '';
    offer.classList.toggle('shown', text !== null);
    offer.tabIndex = text === null ? -1 : 0;
  }

  function hideDetail(): void {
    detail.classList.remove('shown');
  }

  function showDetail(content: EntryDetail): void {
    detail.replaceChildren(...detailNodes(content));
    detail.classList.add('shown');
  }

  function renderBoard(shown: Board, entries: BoardEntry[] | null): void {
    hideDetail();
    if (entries === null) {
      const message = el('p', 'board-error');
      message.textContent = LOAD_FAILED;
      rowsArea.replaceChildren(message);
      return;
    }
    rowsArea.replaceChildren(
      rowTable(padSlots(entries), (row, entry) => {
        row.tabIndex = 0;
        row.classList.add('entry');
        const open = () => showDetail(entryDetail(entry, shown, formatDate));
        row.addEventListener('mouseenter', open);
        row.addEventListener('focus', open);
        row.addEventListener('mouseleave', hideDetail);
        row.addEventListener('blur', hideDetail);
      }),
    );
  }

  async function step(axis: BoardAxis, direction: 1 | -1): Promise<void> {
    board = cycleBoard(board, axis, direction);
    showBoardText();
    note.hidden = true;
    const result = await loadBoard(board);
    if (result === 'stale') return;
    renderBoard(result.board, result.entries);
  }

  showBoardText();
  renderBoard(initial.board, initial.entries);
  block.append(grid, browse, cyclers, offer);
  return block;
}

function padSlots<T>(items: T[]): (T | null)[] {
  return Array.from({ length: MAX_HIGH_SCORES }, (_, i) => items[i] ?? null);
}

/**
 * A MAX_HIGH_SCORES-row table. Filled slots show rank, name, score and WPM; empty slots show the placeholder row.
 * `attachEntry` runs for each filled slot, so only rows with a board entry become focusable.
 */
function rowTable<T extends RowFields>(slots: (T | null)[], attachEntry?: (row: HTMLTableRowElement, fields: T) => void): HTMLTableElement {
  const table = el('table', 'hiscores') as HTMLTableElement;
  slots.forEach((fields, i) => {
    const row = document.createElement('tr');
    const text = slotText(fields);
    row.append(cell('rk', `${i + 1}.`), cell('nm', text.name), cell('sc', text.score), cell('dt', text.wpm));
    if (text.empty) row.classList.add('empty');
    if (fields && attachEntry) attachEntry(row, fields);
    table.append(row);
  });
  return table;
}

function detailNodes(content: EntryDetail): Node[] {
  const nodes: Node[] = [];
  const title = el('h3');
  title.textContent = content.name;
  nodes.push(title);
  content.facts.forEach((group, index) => {
    if (index > 0) nodes.push(el('hr'));
    const list = el('dl');
    for (const [label, value] of group) {
      const term = el('dt');
      term.textContent = `${label}:`;
      const description = el('dd');
      description.textContent = value;
      list.append(term, description);
    }
    nodes.push(list);
    if (index === CHARACTER_SET_GROUP) nodes.push(characterGrid(content.characters));
  });
  return nodes;
}

function characterGrid(characters: string[]): HTMLElement {
  const grid = el('div', 'board-chars');
  for (const ch of characters) {
    const span = el('span');
    span.textContent = ch;
    grid.append(span);
  }
  return grid;
}

function stepButton(glyph: string, accessibleName: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', 'cycler-step') as HTMLButtonElement;
  button.type = 'button';
  button.textContent = glyph;
  button.setAttribute('aria-label', accessibleName);
  button.addEventListener('click', onClick);
  return button;
}

function heading(text: string): HTMLElement {
  const h = el('h2', 'hs');
  h.textContent = text;
  return h;
}

function cell(className: string, text: string): HTMLTableCellElement {
  const td = el('td', className) as HTMLTableCellElement;
  td.textContent = text;
  return td;
}

function el(tag: string, className?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function formatDate(at: number): string {
  return new Date(at).toLocaleDateString();
}
