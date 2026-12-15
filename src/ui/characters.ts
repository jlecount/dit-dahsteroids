// Owns the character-set choices, their pools, and the characters picker shared by the
// Settings panel and first-run setup. The Custom text box belongs to this picker. The
// picker reports the current pool and does not read or write config; callers decide what
// an empty pool means.

import { DIGITS, LETTERS, isSupported } from '../cw/alphabet';
import { choicePicker, type PickerChoice } from './choicePicker';
import { isKochPool, kochPool } from '../training/koch';

export type CharacterSet = 'koch' | 'letters' | 'numbers' | 'lettersNumbers' | 'custom';

/** Fixed presets. The Koch course is not listed here because its pool depends on the saved length. */
export const CHARACTER_POOLS: Readonly<Record<'letters' | 'numbers' | 'lettersNumbers', readonly string[]>> = {
  letters: LETTERS,
  numbers: DIGITS,
  lettersNumbers: [...LETTERS, ...DIGITS],
};

/** The choices of the characters picker. The Koch choice shows the characters of the saved length. */
export function characterChoices(kochLength: number): PickerChoice<CharacterSet>[] {
  return [
    {
      value: 'koch',
      label: 'Koch course',
      detail: kochPool(kochLength).join(' '),
      subtitle: 'Starts with two; adds one as you learn them.',
    },
    { value: 'letters', label: 'Letters', detail: 'A–Z' },
    { value: 'numbers', label: 'Numbers', detail: '0–9' },
    { value: 'lettersNumbers', label: 'Letters and numbers', detail: 'A–Z, 0–9' },
    { value: 'custom', label: 'Custom', subtitle: 'Type the characters you want.' },
  ];
}

/** The pool a preset stands for at the given Koch length. */
export function presetPool(set: Exclude<CharacterSet, 'custom'>, kochLength: number): string[] {
  return set === 'koch' ? kochPool(kochLength) : [...CHARACTER_POOLS[set]];
}

/** The preset whose pool has the same members as `pool` (order ignored), else `custom`. */
export function characterSetFor(pool: readonly string[], kochLength: number): CharacterSet {
  if (isKochPool(pool, kochLength)) return 'koch';
  const members = new Set(pool);
  for (const set of Object.keys(CHARACTER_POOLS) as (keyof typeof CHARACTER_POOLS)[]) {
    const preset = CHARACTER_POOLS[set];
    const presetMembers = new Set(preset);
    if (presetMembers.size === members.size && preset.every((ch) => members.has(ch))) return set;
  }
  return 'custom';
}

/** Uppercases `text`, drops unsupported characters and repeats, and keeps first-seen order. */
export function cleanPool(text: string): string[] {
  return [...new Set([...text.toUpperCase()].filter(isSupported))];
}

/**
 * Builds the characters fieldset for a Koch course of `kochLength`. `onPool` is called with
 * the current pool whenever a preset is chosen or the Custom box changes. The box is not
 * rewritten while typing.
 */
export function charactersPicker(
  name: string,
  pool: readonly string[],
  kochLength: number,
  onPool: (pool: string[]) => void,
): HTMLElement {
  let current = [...pool];

  const customPane = document.createElement('div');
  const boxLabel = document.createElement('label');
  boxLabel.htmlFor = `${name}-custom`;
  boxLabel.textContent = 'Characters';

  const box = document.createElement('input');
  box.type = 'text';
  box.id = `${name}-custom`;
  box.autocomplete = 'off';
  box.spellcheck = false;
  box.style.textTransform = 'uppercase';
  box.value = pool.join('');
  box.addEventListener('input', () => {
    current = cleanPool(box.value);
    onPool(current);
  });

  customPane.append(boxLabel, box);

  return choicePicker<CharacterSet>({
    name,
    legend: 'Characters',
    choices: characterChoices(kochLength),
    selected: characterSetFor(pool, kochLength),
    customPane,
    onSelect: (set) => {
      if (set !== 'custom') current = presetPool(set, kochLength);
      box.value = current.join('');
      onPool(current);
    },
  });
}
