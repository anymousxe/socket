// Address handling. Everything that leaves this file as a navigable URL is http(s).

const MAX_URL = 32768;
const MAX_QUERY = 2000;

export const ENGINES = Object.freeze([
  { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { id: 'brave', name: 'Brave Search', template: 'https://search.brave.com/search?q=%s' },
  { id: 'startpage', name: 'Startpage', template: 'https://www.startpage.com/sp/search?query=%s' },
  { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { id: 'kagi', name: 'Kagi', template: 'https://kagi.com/search?q=%s' },
  { id: 'mojeek', name: 'Mojeek', template: 'https://www.mojeek.com/search?q=%s' },
  { id: 'qwant', name: 'Qwant', template: 'https://www.qwant.com/?q=%s' },
  { id: 'ecosia', name: 'Ecosia', template: 'https://www.ecosia.org/search?q=%s' },
].map(Object.freeze));

export const MAX_ENGINES = 20;

/** A search engine someone typed in, tidied; null when it cannot work. The keyword is optional. */
export function customEngine(value) {
  if (typeof value?.name!=='string'||typeof value.template!=='string') return null;
  const name = tidyInput(value.name).slice(0, 40);
  let template = tidyInput(value?.template);
  if (template && !/^[a-z][a-z0-9+.-]*:/i.test(template)) template = `https://${template}`;
  if (!name || !template.includes('%s') || !parseHttp(template.replace('%s', 'x'))) return null;
  const key = tidyInput(typeof value.key==='string'?value.key:'').toLowerCase();
  const id = `own-${name.toLowerCase()}`;
  return /^[a-z0-9]{1,8}$/.test(key) ? { id, name, template, key } : { id, name, template };
}

export const SHORTCUTS = Object.freeze({
  w: { name: 'Wikipedia', template: 'https://en.wikipedia.org/w/index.php?search=%s' },
  yt: { name: 'YouTube', template: 'https://www.youtube.com/results?search_query=%s' },
  gh: { name: 'GitHub', template: 'https://github.com/search?q=%s&type=repositories' },
  r: { name: 'Reddit', template: 'https://www.reddit.com/search/?q=%s' },
  m: { name: 'Maps', template: 'https://www.openstreetmap.org/search?query=%s' },
});

export function engineById(id, own = []) {
  return ENGINES.find((e) => e.id === id) ?? own.find((e) => e.id === id) ?? ENGINES[0];
}

/** Parsed URL object for a valid http(s) address, otherwise null. */
export function parseHttp(url) {
  if (typeof url !== 'string' || url.length > MAX_URL) return null;
  try {
    const u = new URL(url);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null;
    return u;
  } catch {
    return null;
  }
}

export function normalizeUrl(url) {
  const href = parseHttp(url)?.href;
  return href && href.length <= MAX_URL ? href : null;
}

export function hostnameOf(url) {
  return parseHttp(url)?.hostname.replace(/\.$/, '') ?? '';
}

/** Drops lone surrogates (they make encodeURIComponent throw) and control characters. */
export function tidyInput(text) {
  return String(text ?? '')
    .slice(0, MAX_URL)
    .replace(/\p{Surrogate}/gu, '\uFFFD')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim();
}

export function fillTemplate(template, query) {
  const safe = query.slice(0, MAX_QUERY).replace(/\p{Surrogate}/gu, '\uFFFD');
  return template.replace('%s', () => encodeURIComponent(safe));
}

export function matchShortcut(text, own = [], shortcuts) {
  const m = /^([a-z0-9]{1,8}) +(\S.*)$/i.exec(text);
  if (!m) return null;
  const key = m[1].toLowerCase();
  const found = own.find((e) => e.key === key) ?? (shortcuts ? shortcuts.find(e=>e.key===key) : Object.hasOwn(SHORTCUTS, key) ? SHORTCUTS[key] : null);
  if (!found) return null;
  const { name, template } = found;
  return { key, name, query: m[2], url: fillTemplate(template, m[2]) };
}

// Endings people type as file names, never meant as web addresses when nothing follows.
const FILE_ENDINGS = new Set(['js', 'jsx', 'ts', 'tsx', 'css', 'json', 'htm', 'html', 'txt', 'exe', 'png', 'jpg', 'jpeg', 'gif', 'pdf']);

function isIpv4(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.split('.').every((n) => Number(n) <= 255);
}

function isLocal(host) {
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '[::1]' ||
    (isIpv4(host) && /^(127|10|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(host));
}

/** "example.com/path" -> "https://example.com/path"; null when it does not look like an address. */
function bareAddress(text) {
  if (/\s/.test(text)) return null;
  const authority = text.split(/[/?#]/, 1)[0];
  if (authority.includes('@') || authority.includes('\\')) return null;
  const m = /^(\[[0-9a-f:.]+\]|[^:[\]]+)(:\d{1,5})?$/i.exec(authority);
  if (!m) return null;
  const host = m[1].toLowerCase().replace(/\.$/, '');
  let ok = host === 'localhost' || host.startsWith('[') || isIpv4(host);
  if (!ok) {
    const labels = host.split('.');
    const tld = labels[labels.length - 1];
    ok = labels.length >= 2 &&
      labels.every((l) => /^[\p{L}\p{M}\p{N}_-]+$/u.test(l)) &&
      /^(\p{L}[\p{L}\p{M}]+|xn--[a-z0-9-]+)$/u.test(tld) &&
      !(FILE_ENDINGS.has(tld) && text.length === authority.length && !host.startsWith('www.'));
  }
  if (!ok) return null;
  return normalizeUrl(`${isLocal(host) ? 'http' : 'https'}://${text}`);
}

/** The address the text stands for, or null when it should be searched instead. */
export function asAddress(text) {
  if (/^https?:/i.test(text)) {
    const authority = text.slice(text.indexOf(':') + 1).replace(/^[/\\]*/, '').split(/[/\\?#]/, 1)[0];
    return authority && !/\s/.test(authority) ? normalizeUrl(text) : null;
  }
  // Any other scheme (javascript:, data:, file:) fails the host/port shape and ends up as a search.
  return bareAddress(text);
}

export function resolveInput(text, engineId, own = []) {
  const input = tidyInput(text);
  if (!input) return { type: 'url', url: '' };
  const shortcut = matchShortcut(input, own);
  if (shortcut) return { type: 'search', url: shortcut.url };
  const address = asAddress(input);
  if (address) return { type: 'url', url: address };
  return { type: 'search', url: fillTemplate(engineById(engineId, own).template, input) };
}

const TRACKING = new Set([
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'msclkid', 'yclid', 'ysclid',
  'twclid', 'ttclid', 'li_fat_id', 'igshid', 'igsh', 'mc_cid', 'mc_eid', 'mkt_tok', '_hsenc', '_hsmi', '__hstc', '__hssc',
  '__hsfp', 'hsctatracking', 'vero_id', 'vero_conv', 'oly_anon_id', 'oly_enc_id', 'rb_clickid', 's_cid', 'srsltid',
  '_ga', '_gl', '_openstat', 'wickedid', 'ml_subscriber', 'ml_subscriber_hash', 'ref_src', 'ref_url', 'epik',
]);

// Names that are only tracking on particular sites.
const SITE_TRACKING = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, ['si', 'feature', 'pp']],
  [/(^|\.)spotify\.com$/, ['si', 'nd']],
  [/(^|\.)(twitter\.com|x\.com)$/, ['s', 't']],
  [/(^|\.)instagram\.com$/, ['ig_rid', 'img_index_source']],
  [/(^|\.)linkedin\.com$/, ['trk', 'trackingid', 'refid', 'lipi']],
  [/(^|\.)tiktok\.com$/, ['_r', '_t', 'is_from_webapp', 'sender_device']],
  [/(^|\.)amazon\.[a-z.]{2,6}$/, ['ref', 'ref_', 'qid', 'sr', 'content-id', '_encoding', 'sprefix', 'crid', 'dib', 'dib_tag']],
];

export function cleanUrl(url) {
  const u = parseHttp(url);
  if (!u) return url;
  const host = u.hostname.replace(/\.$/, '');
  const extra = SITE_TRACKING.find(([re]) => re.test(host))?.[1] ?? [];
  const amazon = /(^|\.)amazon\.[a-z.]{2,6}$/.test(host);
  const isTracking = (pair) => {
    let name = pair.split('=', 1)[0];
    try { name = decodeURIComponent(name); } catch { /* keep the raw name */ }
    name = name.toLowerCase();
    return name.startsWith('utm_') || TRACKING.has(name) || extra.includes(name) ||
      (amazon && (name.startsWith('pd_rd_') || name.startsWith('pf_rd_')));
  };
  // Filter the raw pairs so the parameters that stay keep their exact encoding.
  const pairs = u.search.slice(1).split('&').filter(Boolean);
  const kept = pairs.filter((p) => !isTracking(p));
  const path = amazon ? u.pathname.replace(/\/ref=[^/]*$/, '') : u.pathname;
  if (kept.length === pairs.length && path === u.pathname) return url;
  u.pathname = path;
  u.search = kept.length ? `?${kept.join('&')}` : '';
  return u.href;
}
