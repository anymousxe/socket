// Tiny DOM builder. Text always goes in as text, so page titles and addresses can never become markup.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key.startsWith('aria-') && typeof value === 'boolean') { el.setAttribute(key, String(value)); continue; }
    if (value == null || value === false) continue;
    if (key === 'on') for (const [type, fn] of Object.entries(value)) el.addEventListener(type, fn);
    else if (key === 'style') for (const [p, v] of Object.entries(value)) p.startsWith('--') ? el.style.setProperty(p, v) : (el.style[p] = v);
    else if (key === 'data') Object.assign(el.dataset, value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
}

const constant = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstElementChild; };

const ICONS = {
  back: '<path d="M14.500 5.500 8 12l6.500 6.500"/>',
  forward: '<path d="M9.500 5.500 16 12l-6.500 6.500"/>',
  reload: '<path d="M19 12a7 7 0 1 1-2.200-5.100M19 4v4h-4"/>',
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  side: '<rect x="3.500" y="5" width="17" height="14" rx="4"/><path d="M9.500 5v14"/>',
  split: '<rect x="3.500" y="5" width="17" height="14" rx="4"/><path d="M12 5v14"/>',
  trace: '<circle cx="5.500" cy="12" r="2.500"/><circle cx="18" cy="6" r="2.500"/><circle cx="18" cy="18" r="2.500"/><path d="M7.900 11l7.800-4M7.900 13l7.800 4"/>',
  bolt: '<path d="M13 3 6 13h5l-1 8 8-11h-5z"/>',
  moon: '<path d="M19 14.500A8 8 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/>',
  star: '<path d="M7 4h10v16l-5-4-5 4z"/>',
  starred: '<path d="M7 4h10v16l-5-4-5 4z" fill="currentColor"/>',
  chain: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>',
  swap: '<path d="M4 9h15l-4-4M20 15H5l4 4"/>',
  copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="3"/><path d="M15.500 5.500a2 2 0 0 0-2-1h-6a3 3 0 0 0-3 3v6a2 2 0 0 0 1 2"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m15.500 15.500 4 4"/>',
  up: '<path d="M6 14.500 12 8.500l6 6"/>',
  down: '<path d="M6 9.500l6 6 6-6"/>',
  history: '<path d="M5 12a7 7 0 1 0 2.200-5.100M5 4v4h4M12 8.500V12l2.500 2"/>',
  gear: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  more: '<path d="M5 8h14M5 12h14M5 16h9"/>',
  fit: '<path d="M5 9V5h4M15 5h4v4M19 15v4h-4M9 19H5v-4"/>',
  read: '<path d="M5 6h14M5 10h14M5 14h14M5 18h8"/>',
  zap: '<path d="M4 12h4M16 12h4M12 4v4M12 16v4"/><circle cx="12" cy="12" r="1"/>',
  pip: '<rect x="3.500" y="5" width="17" height="14" rx="4"/><rect x="11.500" y="11.500" width="6" height="4.500" rx="1.500" fill="currentColor"/>',
  mask: '<path d="M4 8c5-2 11-2 16 0 0 6-2 9-5 9-2 0-2-2-3-2s-1 2-3 2c-3 0-5-3-5-9z"/>',
  images: '<rect x="4" y="5" width="16" height="14" rx="4"/><path d="m5 16 4-4 4 4 2-2 4 4"/>',
  js: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  play: '<path d="M8 5.500v13l10.500-6.500z"/>',
  cookie: '<path d="M20 12a8 8 0 1 1-8-8 4 4 0 0 0 4 4 4 4 0 0 0 4 4z"/><path d="M9 10h.01M10 15h.01M14 14h.01"/>',
  ads: '<path d="M4 10v4h3l8 4V6l-8 4zM18.500 10v4"/>',
};
export const icon = (name) => constant(`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);

export const FACE = 'M32 2h36c20 0 30 10 30 30v36c0 20-10 30-30 30H32C12 98 2 88 2 68V32C2 12 12 2 32 2zm1 11c-14 0-20 6-20 20v34c0 14 6 20 20 20h34c14 0 20-6 20-20V33c0-14-6-20-20-20z';
export const MOUTH = 'M38 75a12 11 0 0 1 24 0q0 3-3 3H41q-3 0-3-3z';
export const face = () => constant(`<svg class="face" viewBox="0 0 100 100" aria-hidden="true"><path fill-rule="evenodd" d="${FACE}"/><rect class="eye" x="30" y="30" width="11" height="25" rx="5.500"/><rect class="eye" x="59" y="30" width="11" height="25" rx="5.500"/><path d="${MOUTH}"/></svg>`);
export const svg = constant;

export const iconButton = (name, label, onClick, extra = {}) =>
  h('button', { type: 'button', class: 'ib', 'aria-label': label, title: label, on: { click: onClick }, ...extra }, icon(name));

/** The letter people know a site by: W for en.wikipedia.org, B for news.bbc.co.uk. */
export function letterOf(host, title) {
  const parts = (host ?? '').split('.'), n = parts.length;
  const name = /^[\d.]+$/.test(host ?? '') || n < 2 ? host : parts[n > 2 && parts[n - 2].length <= 3 && parts[n - 1].length === 2 ? n - 3 : n - 2];
  return ([...(name || title || '?')][0]).toUpperCase();
}
