// Builds the radio-choice fieldset shared by the Difficulty and Characters pickers.
// Each choice has a label, an optional detail shown beside it, and an optional subtitle
// shown beneath it. Each row carries `data-value` with its choice value. A pane given for
// a choice is placed directly after that choice's row and is visible only while that
// choice is selected. The picker does not read or write config.

export interface PickerChoice<V extends string> {
  value: V;
  label: string;
  detail?: string;
  subtitle?: string;
}

export interface ChoicePickerOptions<V extends string> {
  name: string;
  legend: string;
  choices: readonly PickerChoice<V>[];
  selected: V;
  panes?: Partial<Record<V, HTMLElement>>;
  onSelect: (value: V) => void;
}

/**
 * Builds the fieldset. Each radio is named `name`. `onSelect` is called with the newly
 * selected value after the pane visibility is updated.
 */
export function choicePicker<V extends string>(opts: ChoicePickerOptions<V>): HTMLElement {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'picker';

  const legend = document.createElement('legend');
  legend.textContent = opts.legend;
  fieldset.append(legend);

  const panes: Partial<Record<V, HTMLElement>> = opts.panes ?? {};
  const paneValues = Object.keys(panes) as V[];
  const showPanesFor = (selected: V) => {
    for (const value of paneValues) {
      const pane = panes[value];
      if (pane) pane.hidden = value !== selected;
    }
  };
  for (const value of paneValues) panes[value]?.classList.add('pick-pane');
  showPanesFor(opts.selected);

  for (const choice of opts.choices) {
    const row = document.createElement('label');
    row.className = 'pick-choice';
    row.dataset.value = choice.value;

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = opts.name;
    radio.value = choice.value;
    radio.checked = choice.value === opts.selected;
    radio.addEventListener('change', () => {
      const selected = radio.value as V;
      showPanesFor(selected);
      opts.onSelect(selected);
    });

    const label = document.createElement('b');
    label.textContent = choice.label;
    row.append(radio, label);

    if (choice.detail !== undefined) {
      const detail = document.createElement('span');
      detail.className = 'pick-detail';
      detail.textContent = choice.detail;
      row.append(detail);
    }

    if (choice.subtitle !== undefined) {
      const subtitle = document.createElement('span');
      subtitle.className = 'pick-sub';
      subtitle.textContent = choice.subtitle;
      row.append(subtitle);
    }

    fieldset.append(row);
    const pane = panes[choice.value];
    if (pane) fieldset.append(pane);
  }

  return fieldset;
}
