// DOM helpers shared by the admin page modules: element lookup, text elements, axis tick placement.

/** The element with the given id, typed by the caller. Throws when admin.html does not contain it. */
export function requiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`admin.html is missing #${id}`);
  return element as T;
}

/** An element with the given text content, and a class name when `className` is not empty. */
export function textElement(tag: string, className: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  if (className !== '') element.className = className;
  element.textContent = text;
  return element;
}

/**
 * A label under the x-axis of a plot with `slotCount` buckets, centred on the slot of the tick's bucket.
 * `tick.index` is the bucket the label names; the position is a percentage of the axis width.
 */
export function tickLabelElement(tick: { index: number; label: string }, slotCount: number): HTMLSpanElement {
  const label = document.createElement('span');
  label.style.left = `${((tick.index + 0.5) / slotCount) * 100}%`;
  label.textContent = tick.label;
  return label;
}
