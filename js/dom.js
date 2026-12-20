// Tiny DOM helpers used by the view layer only.
export const $ = id => document.getElementById(id);

/** Create an element with an optional class and innerHTML (only pass trusted markup as html). */
export const h = (tag, className, html) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (html != null) el.innerHTML = html;
  return el;
};

export const icon = id => `<svg class="ico"><use href="#${id}"/></svg>`;
