// Tiny DOM helpers used by the view layer only.
export const $ = id => document.getElementById(id);

/** Create an element with an optional class and plain text (never parsed as HTML, so file names and OCR text are safe). */
export const h = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
};

/** Like h, but html is parsed as markup. Only pass fixed templates, never file names, OCR text or other user data. */
export const hMarkup = (tag, className, html) => {
  const el = h(tag, className);
  el.innerHTML = html;
  return el;
};

export const icon = id => `<svg class="ico"><use href="#${id}"/></svg>`;
