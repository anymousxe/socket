import { evaluate, convert } from './calc.js';
import { asAddress, cleanUrl, engineById, fillTemplate, matchShortcut, normalizeUrl, tidyInput } from './url.js';

// Names match the desktop `command` events where one exists.
export const ACTIONS = Object.freeze([
  ['new-tab', 'New tab', 'open'],
  ['private-tab', 'New private tab', 'incognito secret'],
  ['close-tab', 'Close tab', ''],
  ['reopen-tab', 'Reopen closed tab', 'undo restore'],
  ['reload', 'Reload', 'refresh'],
  ['reader', 'Reader', 'reading view'],
  ['zap', 'Zap an element', 'remove hide'],
  ['trace', 'Trace', 'tree history map'],
  ['split', 'Split view', 'side by side'],
  ['find', 'Find in page', 'search page'],
  ['breakers', 'Breakers', 'ads javascript block fuses'],
  ['copy-link', 'Copy clean link', 'share url'],
  ['bookmarks', 'Bookmarks', 'saved'],
  ['history', 'History', 'visited'],
  ['theme', 'Light / dark', 'theme mode'],
].map(([action, title, words]) => Object.freeze({ action, title, words })));

const DEFAULT_LIMIT = 8;
const short = (url) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const text = (value) => (typeof value === 'string' ? value : '');
const list = (value) => (Array.isArray(value) ? value : []);

export function suggest(input, state, { limit = DEFAULT_LIMIT } = {}) {
  const prefs = state?.phone;
  const enabled = k => !prefs || prefs.sources.includes(k);
  const raw = tidyInput(input);
  const needle = raw.toLowerCase();
  const words = needle.split(/\s+/).filter(Boolean);
  const matches = (...fields) => {
    const hay = fields.join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const tabs = list(state?.tabs);
  const nodes = state?.nodes ?? {};
  const current = tabs.find((t) => t.id === state?.currentId);
  const out = [];
  const seen = new Set();
  const addPage = (kind, url, title, detail) => {
    const href = normalizeUrl(url);
    if (!href || seen.has(href)) return false;
    seen.add(href);
    out.push({ kind, title: text(title) || short(href), detail: detail ?? short(href), url: href });
    return true;
  };

  if (raw) {
    const sum = evaluate(raw);
    if (sum && sum.ops > 0) out.push({ kind: 'calc', title: `= ${sum.value}`, detail: raw, value: String(sum.value) });
    const unit = convert(raw);
    if (unit) {
      const result = `${unit.value} ${unit.to}`;
      out.push({ kind: 'convert', title: `= ${result}`, detail: `${unit.amount} ${unit.from}`, value: result });
    }

    // What pressing Enter would do, so it always sits right under any answer.
    const shortcut = enabled('shortcuts') && matchShortcut(raw, state?.settings?.engines,prefs?.shortcuts);
    let address = shortcut ? null : asAddress(raw);
    if (prefs?.https && /^http:/i.test(raw)) address=address?.replace(/^http:/,'https:');
    if (shortcut) {
      out.push({ kind: 'shortcut', title: shortcut.query, detail: shortcut.name, url: shortcut.url });
    } else if (address) {
      seen.add(address);
      out.push({ kind: 'url', title: short(address), detail: 'Open address', url: address });
    } else {
      const engine = engineById((current?.private && prefs?.privateEngine)||state?.settings?.engine, state?.settings?.engines);
      out.push({ kind: 'search', title: raw, detail: `Search ${engine.name}`, url: fillTemplate(engine.template, raw) });
    }
  }

  let count = 0;
  const openTabs = (enabled('tabs')?tabs:[])
    .filter((t) => t.id !== state?.currentId && (!t.private || current?.private))
    .sort((a, b) => b.lastUsed - a.lastUsed);
  for (const tab of openTabs) {
    const node = nodes[tab.atId];
    if (count >= 3 || !node?.url || !matches(node.title, node.url)) continue;
    out.push({ kind: 'tab', title: node.title || short(node.url), detail: 'Open tab', tabId: tab.id, url: node.url });
    seen.add(node.url);
    count++;
  }

  count = 0;
  if(enabled('bookmarks')) for (const mark of [...list(state?.pins), ...list(state?.bookmarks)]) {
    if (count >= 3) break;
    if (needle && matches(text(mark.title), text(mark.url)) && addPage('bookmark', mark.url, mark.title)) count++;
  }

  // Rank history by how often a page was opened; ties keep the newest first.
  const pages = new Map();
  if(enabled('history')) for (const entry of list(state?.history)) {
    const key = text(entry.url);
    if (!matches(text(entry.title), key)) continue;
    const page = pages.get(key);
    if (page) page.visits++;
    else pages.set(key, { entry, visits: 1, rank: pages.size });
  }
  const ranked = [...pages.values()];
  if (needle) {
    const starts = (p) => Number(short(p.entry.url).toLowerCase().startsWith(needle));
    ranked.sort((a, b) => starts(b) - starts(a) || b.visits - a.visits || a.rank - b.rank);
  }
  count = 0;
  for (const { entry } of ranked) {
    if (count >= 4) break;
    if (addPage('history', prefs?.strip===false?entry.url:cleanUrl(entry.url), entry.title)) count++;
  }

  if (needle.length >= 2) {
    count = 0;
    for (const { action, title, words: extra } of ACTIONS) {
      if (count >= 3) break;
      const starts = `${title} ${extra}`.toLowerCase().split(' ');
      if (!words.every((w) => starts.some((s) => s.startsWith(w)))) continue;
      out.push({ kind: 'action', title, detail: 'Action', action });
      count++;
    }
  }

  return out.slice(0, Math.max(0, limit));
}
