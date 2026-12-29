import { createStore, resolveInput, cleanUrl, BLOCK_RULES, hostnameOf } from '../core/index.js';
import { createMockHost } from '../host/mock.js';
import { readerScript, zapScript, applyZapsScript, cookieScript, autoplayScript, fuseBlownScript, pipScript } from '../pages/index.js';
import { ditherShot, pattern } from './art.js';
import { createStage } from './stage.js';
import { createStrip } from './strip.js';
import { createTop } from './top.js';
import { createCords } from './cords.js';
import { createCommand } from './command.js';
import { createTrace } from './trace.js';
import { createDock } from './dock.js';
import { createDownloads } from './downloads.js';
import { runSetup } from './setup.js';
import {desktopProfiles,serializeProfiles} from '../core/profiles.js';
import {install} from './workbench.js';

const host = window.socketHost ?? createMockHost();
const quiet = (p) => Promise.resolve(p).catch(() => null);
const isWeb = (url) => { try { return /^https?:$/.test(new URL(url).protocol); } catch { return false; } };

/* ---------- things only this interface remembers ---------- */
const prefs={};
const keep=()=>save();
const legacy=k=>{try{return localStorage.getItem(k)}catch{return null}};
const app = { host, prefs, keep, hostnameOf, isWeb, store: null, split: null, zapping: null, finding: false };

/* ---------- per-tab facts that come from the host ---------- */
const facts = new Map(), live = new Set();
const fresh = () => ({ loading: false, progress: 0, blocked: 0, culprits: new Map(), error: null, trail: [], at: -1, step: 0, reader: false });
app.fact = (id) => { if (!facts.has(id)) facts.set(id, fresh()); return facts.get(id); };
app.live = live;
app.tab = (id) => app.store.tab(id);
app.node = (id) => app.store.node(id);
app.currentId = () => app.store.state.currentId;
app.has = (id) => app.store.state.tabs.some((t) => t.id === id);
// An untitled page is named after its host, and a long host keeps its end: that is the part that says whose it is.
const short = (name) => (name.length > 24 ? `…${name.slice(-23)}` : name);
app.titleOf = (id) => { const n = app.node(id); return n.title || (n.url ? short(hostnameOf(n.url)) || n.url : app.tab(id).private ? 'Private tab' : 'New tab'); };

/* ---------- small pictures of pages, dithered, kept in memory only ---------- */
const thumbs = new Map();
app.thumb = (url) => thumbs.get(url) ?? pattern(hostnameOf(url) || url || 'socket');
const dreams = new Map(); // the last look of a sleeping tab, printed larger
app.dream = (id) => dreams.get(id) ?? app.thumb(app.node(id).url);
app.keepShot = async (id, src) => {
  if (!src || !app.has(id) || app.tab(id).private) return;
  const url = app.node(id).url;
  try { thumbs.set(url, await ditherShot(src)); } catch { return; }
  if (thumbs.size > 240) thumbs.delete(thumbs.keys().next().value);
};
const shotSoon = (id) => setTimeout(async () => {
  if (live.has(id) && !app.fact(id).loading && app.stage.showing(id) && !app.stage.held()) app.keepShot(id, await quiet(host.snapshot(id)));
}, 900);

/* ---------- drawing ---------- */
let queued = false;
app.render = () => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; draw(); }); };
function draw() {
  if(app.switching)return;
  if (app.split && !(app.has(app.split.a) && app.has(app.split.b))) app.split = null;
  document.documentElement.dataset.theme = theme();
  app.layout();app.trace.follow();
  app.stage.update(); app.strip.update(); app.top.update(); app.downloads.update(); app.dock.update(); app.cords.update();
}
const theme = () => { const t = app.store.state.settings.theme; return t === 'light' || t === 'dark' ? t : t === 'system' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; };
app.theme = theme;

/* ---------- power: which tabs are awake ---------- */
function ensure(id) {
  const n = app.node(id);
  if (!n.url || live.has(id)) return;
  load(id, n.url);
}
function load(id, url) {
  if(app.controls.blocked(url)){if(live.has(id))cutPower(id);app.render();return}
  const f = app.fact(id); f.error = null; f.loading = true; f.progress = 0.08; f.reader = false; f.blocked = 0; f.culprits.clear();
  live.add(id);
  quiet(host.createTab(id, { private: !!app.tab(id).private }).then(() => host.navigate(id, url)).then(() => app.stage.again()));
}
function cutPower(id) {
  if(live.has(id)&&app.has(id)&&!app.tab(id).private)app.controls.remember("slept"); live.delete(id); facts.set(id, fresh());
  return quiet(host.sleep(id));
}
app.sleep = async (id) => {
  if (app.tab(id).asleep) return;
  if (live.has(id) && app.stage.showing(id)) {
    const src = await quiet(host.snapshot(id)), a = app.stage.rects().get(id);
    if (src) { app.keepShot(id, src); try { dreams.set(id, await ditherShot(src, Math.round(a.w / 3), Math.round(a.h / 3), 1)); } catch { /* the small print will do */ } }
  }
  if (!app.has(id)) return;
  app.store.sleepTab(id); cutPower(id); app.render();
};
app.wake = (id) => {
  dreams.delete(id);
  const must = app.store.wakeTab(id) ?? [];
  for (const other of must) if (other !== id && other !== app.partner(id)) cutPower(other);
  ensure(id); app.render();
};
app.partner = (id) => (app.split ? (app.split.a === id ? app.split.b : app.split.b === id ? app.split.a : null) : null);
app.activate = (id) => {
  if (!app.has(id)) return;
  app.hideSettings();
  if(id!==app.currentId()&&app.dock.name==='panel')app.dock.close();
  const mate = app.partner(id);
  if (app.finding && id !== app.currentId()) app.top.closeFind();
  app.store.selectTab(id);
  if (mate) app.wake(mate);
  app.wake(id);
};
let slept = [];
app.master = () => {
  const { tabs, currentId } = app.store.state, visible = [currentId, app.partner(currentId)];
  const awake = tabs.filter((t) => !t.asleep && !visible.includes(t.id));
  if (awake.length) { slept = awake.map((t) => t.id); awake.forEach((t) => app.sleep(t.id)); }
  else { slept.filter((id) => app.has(id)).forEach((id) => app.wake(id)); slept = []; app.wake(currentId); }
};
app.masterOn = () => { const { tabs, currentId } = app.store.state; return tabs.some((t) => !t.asleep && t.id !== currentId && t.id !== app.partner(currentId)); };

/* ---------- tabs ---------- */
app.newTab = ({ url = '', isPrivate = false, background = false, beside = false } = {}) => {
  const before = app.currentId(), t = app.store.newTab({ url, private: isPrivate });
  if (beside) app.openSplit(before, t.id);
  if (background) { app.wake(t.id); app.store.selectTab(before); app.render(); } else app.activate(t.id);
  return t;
};
app.closeTab = (id = app.currentId()) => {
  const blank = !app.node(id).url && !app.store.canForward(id);
  const title = app.titleOf(id), secret = app.tab(id).private, wasSplit = app.split, mate = app.partner(id);
  if (mate) { app.split = null; if (id === app.currentId()) app.store.selectTab(mate); }
  const undo = app.store.closeTab(id);
  live.delete(id); facts.delete(id); dreams.delete(id); quiet(host.destroyTab(id));
  app.activate(app.currentId());
  if (!blank) app.feedback(`Unplugged ${secret ? 'a private tab' : `“${title}”`}`, 'Undo', () => { undo(); if (app.has(id)) { if (mate && app.has(mate)) app.split = wasSplit; app.activate(id); } });
};
app.reopen = () => { const t = app.store.reopenTab(); if (t) app.activate(t.id); else app.feedback('Nothing left to bring back'); };
app.cycle = (dir) => { const { tabs, currentId } = app.store.state; app.activate(tabs[(tabs.findIndex((t) => t.id === currentId) + dir + tabs.length) % tabs.length].id); };
app.moveTab = (id, to) => {
  const list = app.store.state.tabs, from = list.findIndex((t) => t.id === id);
  if (from < 0 || from === to) return;
  list.splice(to, 0, ...list.splice(from, 1)); save(); app.render();
};

/* ---------- two pages side by side ---------- */
app.openSplit = (a, b) => { if (a === b || !app.has(a) || !app.has(b)) return; app.split = { a, b }; app.wake(a); app.wake(b); app.render(); };
app.closeSplit = () => { app.split = null; app.render(); };
app.toggleSplit = () => {
  if (app.split) return app.closeSplit();
  const { tabs, currentId } = app.store.state;
  const other = [...tabs].filter((t) => t.id !== currentId && !t.asleep).sort((x, y) => y.lastUsed - x.lastUsed)[0];
  other ? app.openSplit(currentId, other.id) : app.newTab({ beside: true });
};

/* ---------- going places ---------- */
app.go = (id, url) => {
  app.hideSettings();
  if (!isWeb(url)) return app.feedback('Only web addresses can be opened');
  if (app.tab(id).asleep) app.wake(id);
  app.store.visit(id, url); load(id, url); app.render();
};
/** where: 'here' | 'tab' | 'background' | 'beside' */
app.open = (url, where = 'here') => {
  const id = app.currentId();
  if(!isWeb(url)) return;
  if(app.store.state.phone.strip){
    const clean=cleanUrl(url);
    if(clean!==url&&!app.tab().private){
      app.store.updatePhone({stripped:app.store.state.phone.stripped+1});app.controls.remember('cleaned');
    }
    url=clean;
  }
  if (where === 'here') return app.go(id, url);
  if (where === 'beside' && app.partner(id)) return app.go(app.partner(id), url);
  app.newTab({ url, background: where === 'background', beside: where === 'beside', isPrivate: !!app.tab(id).private });
};
app.submit = (text, where) => { const r = resolveInput(text, app.store.state.settings.engine,app.store.state.settings.engines); if (r?.url) app.open(r.url, where); };
app.travel = (id, url, step = 0) => {
  const f = app.fact(id);
  if (!url) { live.delete(id); facts.set(id, fresh()); quiet(host.sleep(id)); return app.render(); }
  if (step && live.has(id) && !f.error && f.trail[f.at + step] === url) { f.step = step; quiet(step < 0 ? host.back(id) : host.forward(id)); } else load(id, url);
  app.render();
};
app.back = (id = app.currentId()) => { if (app.store.canBack(id)) app.travel(id, app.store.back(id), -1); };
app.forward = (id = app.currentId()) => { if (app.store.canForward(id)) app.travel(id, app.store.forward(id), 1); };
app.jump = (id, nodeId) => { if (app.node(id).id !== nodeId || app.fact(id).error) app.travel(id, app.store.jump(id, nodeId)); };
app.reload = (id = app.currentId()) => {
  const n = app.node(id), f = app.fact(id);
  if (!n.url) return app.stage.burst(id);
  if (app.tab(id).asleep || !live.has(id) || f.error) { app.wake(id); if (f.error) load(id, n.url); return app.render(); }
  if (f.loading) { quiet(host.stop(id)); f.loading = false; return app.render(); }
  quiet(host.reload(id));
};

/* ---------- what we do to a page once it is there ---------- */
function groom(id) {
  const url = app.node(id).url; if (!url) return;
  app.controls.early(id);
  const power = app.store.breakersFor(url), zaps = app.store.state.zaps[hostnameOf(url)] ?? [];
  if (!power.cookies) quiet(host.evaluate(id, cookieScript()));
  if (!power.autoplay) quiet(host.evaluate(id, autoplayScript()));
  if (zaps.length) quiet(host.evaluate(id, applyZapsScript(zaps)));
}
const onPage = () => { const id = app.currentId(); if (app.stage.kind(id) === 'page') return id; app.feedback('Open a page first'); return null; };
// One at a time: "was it on?" is only true once the last press has answered.
let reading = Promise.resolve();
app.reader = () => {
  const id = onPage(); if (!id) return;
  return (reading = reading.then(async () => {
    if (!app.has(id)) return;
    const was = app.fact(id).reader, r = await quiet(host.evaluate(id, readerScript(theme())));
    app.fact(id).reader = !!r?.active; app.render();
    if (!r?.active && !was) app.feedback('No article to read here');
  }));
};
app.zap = async () => {
  const old = app.zapping;
  if (old) {
    app.zapping = null; app.render();
    await quiet(host.evaluate(old, zapScript())); // asking again calls it off
    if (old === app.currentId()) return; // a picker left open on another tab: start one here instead
  }
  const id = onPage(); if (!id) return;
  app.zapping = id; app.render();
  const url = app.node(id).url, r = await quiet(host.evaluate(id, zapScript()));
  if (app.zapping === id) app.zapping = null;
  app.render();
  if (typeof r?.selector !== 'string' || r.selector.length > 600 || !app.has(id)) return;
  app.store.addZap(url, r.selector);
  app.feedback('Gone, and it stays gone', 'Zap another', app.zap);
};
app.pip = async () => { const id = onPage(); if (!id) return; const r = await quiet(host.evaluate(id, pipScript())); if (r === null || r === false || r?.active === false) app.feedback('No video playing here'); };
app.copyLink = async () => {
  const { url } = app.node(); if (!url) return app.feedback('Nothing to copy yet');
  const clean = cleanUrl(url); await quiet(host.copy(clean));
  const cut = url.length - clean.length; app.feedback(cut > 0 ? `Clean link copied, ${cut} characters of tracking cut` : 'Link copied');
};
app.bookmark = () => { const n = app.node(); if (!n.url) return; const had = app.isBookmarked(n.url); app.store.toggleBookmark(n.url, n.title || hostnameOf(n.url)); app.feedback(had ? 'Bookmark removed' : 'Bookmarked'); };
app.isBookmarked = (url) => app.store.state.bookmarks.some((b) => b.url === url);
app.pin = () => { const n = app.node(); if (!n.url) return; const had = app.isPinned(n.url); app.store.togglePin(n.url, n.title || hostnameOf(n.url)); app.feedback(had ? 'Taken off the start page' : 'Pinned to the start page'); };
app.isPinned = (url) => app.store.state.pins.some((p) => p.url === url);
app.flipTheme = () => app.store.setSetting('theme', theme() === 'light' ? 'dark' : 'light');

/* ---------- breakers ---------- */
app.pushBlocking = () => {
  const { settings, sites } = app.store.state, full = {};
  for (const name in sites) full[name] = { ...settings.defaults, ...sites[name] };
  return quiet(host.setBlocking({ rules: BLOCK_RULES, sites: full, defaults: settings.defaults }));
};
app.flip = async (key, value, everywhere) => {
  const { url } = app.node();
  if (everywhere || !url) app.store.setSetting('defaults', { ...app.store.state.settings.defaults, [key]: value }); else app.store.setBreaker(url, key, value);
  await app.pushBlocking();
  for (const id of app.stage.visible()) if (live.has(id)) quiet(host.reload(id));
};

/* ---------- the fuse: minutes per site per day ---------- */
const today = () => new Date().toDateString();
const empty = () => ({ day: today(), used: {}, extra: {} });
let spent;
// Time in a private tab counts down like any other, but lives here: no site name of it reaches the disk.
const secret = empty();
const sum = (kind, name) => (spent[kind][name] ?? 0) + (secret[kind][name] ?? 0);
app.fuse = (id = app.currentId()) => {
  const name = hostnameOf(app.node(id).url), minutes = app.store.state.timers[name];
  if (!name || !minutes) return null;
  const total = (minutes + sum('extra', name)) * 60, used = sum('used', name);
  return { name, minutes, left: Math.max(0, total - used), part: Math.max(0, 1 - used / total) };
};
app.resetFuse = (name) => { for (const map of [spent.used, spent.extra, secret.used, secret.extra]) delete map[name]; };
const keepFuse = saveSoon; function saveSoon(){save()}
const blowing = new Set();
setInterval(() => {
  if (document.hidden || !app.stage || app.switching) return;
  if (spent.day !== today()) { Object.assign(spent, empty()); Object.assign(secret, empty()); }
  const seen = new Set();
  for (const id of app.stage.visible()) {
    const f = app.fuse(id); if (!f || app.stage.kind(id) !== 'page' || blowing.has(id)) continue;
    const book = app.tab(id).private ? secret : spent;
    // A blown fuse stops counting, or "5 more minutes" would be spent before it was asked for.
    if (f.left > 0 && !seen.has(f.name)) { seen.add(f.name); book.used[f.name] = (book.used[f.name] ?? 0) + 1; }
    if (f.left <= 1) blow(id, f, book);
  }
  if (seen.size) { app.controls.remember("seconds"); app.top.fuse(); keepFuse(); }
}, 1000);
// Not awaited by the clock: the cover waits for as long as the user does.
async function blow(id, f, book) {
  blowing.add(id);
  const answer = await quiet(host.evaluate(id, fuseBlownScript(f.name, f.minutes)));
  blowing.delete(id);
  if (answer === 'more') { book.extra[f.name] = (book.extra[f.name] ?? 0) + 5; keepFuse(); app.top.fuse(); }
  else if (answer === 'close' && app.has(id)) app.closeTab(id);
}

/* ---------- every command, once: menu, shortcuts and Ctrl+K all read this ---------- */
app.commands = [
  { id: 'new-tab', name: 'New tab', keys: 'Ctrl T', icon: 'plus', run: () => app.newTab() },
  { id: 'private-tab', name: 'New private tab', words: 'incognito', keys: 'Ctrl Shift N', icon: 'mask', run: () => app.newTab({ isPrivate: true }) },
  { id: 'split', name: 'Split view', words: 'side by side two pages', keys: 'Ctrl Shift S', icon: 'split', run: app.toggleSplit },
  { id: 'trace', name: 'Trace', words: 'history map tree', keys: 'Ctrl Shift E', icon: 'trace', run: () => app.trace.toggle() },
  { id: 'breakers', name: 'Breakers', words: 'ads block javascript images cookies permissions', keys: 'Ctrl Shift B', icon: 'bolt', run: () => app.dock.toggle('breakers') },
  { id: 'reader', name: 'Reader', words: 'reading view article', keys: 'Ctrl Shift R', icon: 'read', run: () => app.reader() },
  { id: 'zap', name: 'Zap something off the page', words: 'remove hide element', keys: 'Ctrl Shift Z', icon: 'zap', run: () => app.zap() },
  { id: 'find', name: 'Find on this page', words: 'search text', keys: 'Ctrl F', icon: 'search', run: () => { if (onPage()) app.top.openFind(); } },
  { id: 'copy', name: 'Copy clean link', words: 'url share tracking', keys: 'Ctrl Shift C', icon: 'copy', run: () => app.copyLink() },
  { id: 'bookmark', name: 'Bookmark this page', words: 'save star', keys: 'Ctrl D', icon: 'star', run: () => app.bookmark() },
  { id: 'pin', name: 'Pin to the start page', words: 'unpin favourite', icon: 'plus', run: () => app.pin() },
  { id: 'pip', name: 'Pop the video out', words: 'picture in picture pip', icon: 'pip', run: () => app.pip() },
  { id: 'fuse', name: 'Set a fuse for this site', words: 'timer limit minutes', icon: 'bolt', run: () => app.dock.open('breakers') },
  { id: 'master', name: 'Sleep every other tab', words: 'unplug memory master switch', icon: 'moon', run: () => app.master() },
  { id: 'library', name: 'History and bookmarks', words: 'library', keys: 'Ctrl H', icon: 'history', run: () => app.dock.toggle('library') },
  { id: 'downloads', name: 'Downloads', words: 'files saved', icon: 'down', run: () => app.dock.toggle('downloads') },
  { id: 'settings', name: 'Settings', words: 'preferences engine shortcuts keys', keys: 'Ctrl ,', icon: 'gear', run: () => app.settings() },
  { id: 'theme', name: 'Flip light and dark', words: 'theme', icon: 'sun', run: () => app.flipTheme() },
  { id: 'side', name: 'Fold the strip', words: 'sidebar collapse hide', keys: 'Ctrl B', icon: 'side', run: () => app.strip.fold() },
  { id: 'close-tab', name: 'Close tab', words: 'unplug', keys: 'Ctrl W', icon: 'close', run: () => app.closeTab() },
  { id: 'reopen-tab', name: 'Bring back the last closed tab', words: 'reopen undo', keys: 'Ctrl Shift T', icon: 'history', run: () => app.reopen() },
];
const plain = {
  'focus-address': () => app.command.open('address'), 'command-bar': () => app.command.toggle(), reload: () => app.reload(), back: () => app.back(), forward: () => app.forward(),
  'next-tab': () => app.cycle(1), 'prev-tab': () => app.cycle(-1),
};
app.run = (name) => {
  if (app.settingUp||app.switching) return;
  app.strip.closeMenu(); if (name !== 'find') app.top.closeFind();
  if (name !== 'command-bar' && name !== 'focus-address') app.command.close();
  if (name !== 'trace' && !['next-tab', 'prev-tab'].includes(name)) app.trace.close();
  (plain[name] ?? app.commands.find((c) => c.id === name)?.run)?.();
};
const KEYS = {
  'c+f4':'close-tab','+f6':'focus-address','c+pagedown':'next-tab','c+pageup':'prev-tab','c+p':'print','c+s':'save-page','c+=':'zoom-in','cs++':'zoom-in','c+-':'zoom-out','c+0':'zoom-reset','cs+l':'fill-login','cs+a':'tab-search','c+t': 'new-tab', 'c+w': 'close-tab', 'cs+t': 'reopen-tab', 'cs+n': 'private-tab', 'c+l': 'focus-address', 'a+d': 'focus-address', 'c+k': 'command-bar', 'c+r': 'reload', '+f5': 'reload',
  'a+arrowleft': 'back', 'a+arrowright': 'forward', 'c+[': 'back', 'c+]': 'forward', 'c+tab': 'next-tab', 'cs+tab': 'prev-tab', 'cs+r': 'reader', 'cs+z': 'zap', 'cs+e': 'trace', 'cs+s': 'split', 'c+\\': 'split',
  'c+f': 'find', 'cs+b': 'breakers', 'c+b': 'side', 'c+d': 'bookmark', 'c+h': 'library', 'c+,': 'settings', 'cs+c': 'copy',
};
addEventListener('keydown', (e) => {
  if (app.settingUp||app.switching) return;
  const mod = (e.ctrlKey || e.metaKey ? 'c' : '') + (e.altKey ? 'a' : '') + (e.shiftKey ? 's' : '');
  const name = KEYS[`${mod}+${e.key.toLowerCase()}`];
  if (name) { e.preventDefault(); return app.run(name); }
  if (mod === 'c' && /^[1-9]$/.test(e.key)) { e.preventDefault(); const { tabs } = app.store.state, t = e.key === '9' ? tabs.at(-1) : tabs[e.key - 1]; if (t) app.activate(t.id); return; }
  if (e.key === 'Escape' && app.dock.name && !app.command.isOpen && !app.trace.isOpen && !app.finding) return app.dock.close();
  if(app.escape(e)||app.screenOpen())return;
  // On a start page you can just type.
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (!mod.replace('s', '') && e.key.length === 1 && e.key !== ' ' && !typing && !app.command.isOpen && !app.trace.isOpen && app.stage.kind(app.currentId()) === 'start') { e.preventDefault(); app.command.open('address', e.key); }
});

/* ---------- listening to the host ---------- */
function listen() {
  const on = (type, fn) => host.on(type, (p) => { if (p.id === undefined || app.has(p.id)) fn(p); });
  on('url', ({ id, url, replace }) => {
    if (!isWeb(url) || !live.has(id)) return;
    if(id===app.currentId()&&app.dock.name==='panel'&&app.node(id).url!==url)app.dock.close();
    const f = app.fact(id), step = f.step; f.step = 0;
    if (replace && f.at >= 0) f.trail[f.at] = url;
    else if (step && f.trail[f.at + step] !== undefined) { f.at += step; f.trail[f.at] = url; }
    else if (f.trail[f.at] !== url) { f.trail.splice(f.at + 1); f.trail.push(url); f.at = f.trail.length - 1; }
    const n = app.node(id);
    if (n.url !== url) app.store.visit(id, url, { replace: !!replace && !!n.url });
    if(app.controls.blocked(url)){cutPower(id);app.render();return}
    f.error = null; f.reader = false;
    groom(id); if (id === app.currentId() && app.finding) app.top.closeFind(); app.render();
  });
  on('title', ({ id, title }) => { if (live.has(id)) app.store.setTitle(id, String(title ?? '').slice(0, 300)); app.stage.again(); });
  on('loading', ({ id, loading, progress }) => {
    if (!live.has(id)) return;
    const f = app.fact(id); if (loading && !f.loading) { f.blocked = 0; f.culprits.clear(); }
    f.loading = !!loading; f.progress = progress ?? (loading ? 0.3 : 1);
    if (!loading) { groom(id);app.controls.loaded(id); shotSoon(id); app.stage.again(); }
    app.render();
  });
  on('blocked', ({ id, count, url }) => {
    const f = app.fact(id); if (count <= f.blocked || count === 1) f.culprits.clear();
    f.blocked = count; const name = hostnameOf(url); if (name) f.culprits.set(name, (f.culprits.get(name) ?? 0) + 1);
    app.top.update(); app.dock.meter();
  });
  on('newtab', ({ url, fromId, background }) => {
    if (!isWeb(url)) return;
    const mate = app.has(fromId) ? app.partner(fromId) : null;
    if (mate && prefs.chain && fromId === app.split.a) return app.go(mate, url);
    app.newTab({ url, background: !!background, isPrivate: app.has(fromId) && !!app.tab(fromId).private });
  });
  on('error', ({ id, url, message }) => { if (!live.has(id)) return; const f = app.fact(id); f.loading = false; f.error = { url: String(url ?? app.node(id).url), message: String(message ?? '') }; app.render(); });
  host.on('download', (p) => app.downloads.report(p)); // only the desktop shell sends these
  on('command', ({ name }) => app.run(name));
  on('focus', ({ id }) => app.stage.focus(id));
}

/* ---------- saving ---------- */
let saveTimer = 0;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 350); };
const flush = () => { clearTimeout(saveTimer); saveTimer = 0; return quiet(host.save(serializeProfiles(app.book))); };
addEventListener('pagehide', () => saveTimer && flush());

/* ---------- start ---------- */
async function start() {
  const book=app.book=desktopProfiles(await quiet(host.load()),legacy('socket-desktop'),legacy('socket-fuse'));
  let unsubscribe;
  function bindProfile(){
    const current=book.list[book.active];
    app.store=current.store;
    Object.assign(prefs,current.desktop);current.desktop=prefs;
    spent=current.burn;if(spent.day!==today())Object.assign(spent,empty());
    unsubscribe=app.store.subscribe(()=>{save();app.render()});
  }
  bindProfile();
  app.change=async(index,remove=false)=>{
    if(app.switching||!book.list[index])return;
    if(index===book.active)return app.hideSettings();
    app.switching=true;
    const before=book.list[book.active],next=book.list[index];
    const list=book.list.filter(p=>!remove||p!==before),active=list.indexOf(next);
    try{
      await host.save(serializeProfiles({...book,list,active}));
    }catch{
      app.switching=false;app.feedback('Couldn’t save the profile. Check disk space.');return;
    }
    document.body.inert=true;
    try{
      unsubscribe();app.command.close();app.trace.close();app.dock.close();app.top.closeFind();
      app.split=null;app.zapping=null;slept=[];blowing.clear();
      Object.assign(secret,empty());
      const old=app.store.state.tabs.map(t=>t.id);
      live.clear();facts.clear();thumbs.clear();dreams.clear();
      await Promise.all(old.map(id=>quiet(host.destroyTab(id))));
      before.desktop={...prefs};before.store=createStore(before.store.serialize());
      book.list=list;book.active=active;bindProfile();
      app.strip.reset();app.stage.reset();app.rebind();app.archive();
      await app.pushBlocking();
      app.hideSettings();app.activate(app.currentId());save();
    }finally{app.switching=false;document.body.inert=false}
  };
  app.unload=cutPower;app.ensure=ensure;
  app.dispose=id=>{live.delete(id);facts.delete(id);dreams.delete(id);quiet(host.destroyTab(id))};


  const { state } = app.store;
  for (const t of state.tabs) if (t.id !== state.currentId && !t.asleep && app.node(t.id).url) app.store.sleepTab(t.id); // restored tabs stay cold until you want them
  await app.pushBlocking();
  app.cords = createCords(app); app.stage = createStage(app); app.strip = createStrip(app); app.downloads = createDownloads(app); app.top = createTop(app);
  app.command = createCommand(app); app.trace = createTrace(app); app.dock = createDock(app);
  await install(app);
  app.archive();
  if(state.phone.launch==='start'&&app.node().url)app.store.newTab({});
  listen(); draw(); app.activate(state.currentId);
  addEventListener('resize', () => draw());
  app.setup = () => runSetup(app);
  if (!state.settings.setupDone) app.setup();
  document.documentElement.classList.add('ready');
}
start();
