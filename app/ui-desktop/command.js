// One bar for everything: addresses, searches, open tabs, sums and commands.
import { suggest } from '../core/index.js';
import { h, icon, letterOf } from './dom.js';
import { Spring, FEEL } from './motion.js';

const ROW = 46, MAX = 9;
const SAME = { 'copy-link': 'copy', bookmarks: 'library', history: 'library' }; // core's action names -> ours

export function createCommand(app) {
  const over = document.getElementById('over');
  const input = h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'hits', 'aria-label': 'Search, address or command' });
  const cursor = h('div', { class: 'cursor' }), list = h('div', { id: 'hits', role: 'listbox' }, cursor), foot = h('div', { class: 'hints' });
  const panel = h('div', { class: 'command', role: 'dialog', 'aria-label': 'Command bar' }, h('div', { class: 'ask' }, icon('search'), input), list, foot);
  const shade = h('div', { class: 'shade command-shade' }, panel);
  const pose = new Spring({ y: -14, s: 0.97, o: 0 }, ({ y, s, o }) => { panel.style.transform = `translateY(${y}px) scale(${s})`; panel.style.opacity = o; }, FEEL.snap);
  const slide = new Spring({ y: 0 }, ({ y }) => { cursor.style.transform = `translateY(${y}px)`; }, { k: 900, c: 52 });
  const height = new Spring({ h: 0 }, ({ h: v }) => { list.style.height = `${v}px`; }, FEEL.snap);
  let isOpen = false, mode = 'all', rows = [], at = 0, back = null;

  function open(how = 'all', text) {
    mode = how; const { url } = app.node();
    input.placeholder = how === 'all' ? 'Go, search, calculate or do something' : 'Search or type a site';
    input.value = text ?? (how === 'address' ? url : '');
    if (!isOpen) { back = document.activeElement; isOpen = true; over.append(shade); pose.set({ y: -14, s: 0.97, o: 0 }); height.set({ h: 0 }); }
    // The live page is drawn above us until its picture is up: spring in once it can be seen.
    app.stage.hold('command').then(() => { if (isOpen) pose.to({ y: 0, s: 1, o: 1 }); });
    input.focus(); text === undefined ? input.select() : input.setSelectionRange(input.value.length, input.value.length);
    build(how === 'address' && text === undefined);
  }
  function close() {
    if (!isOpen) return; isOpen = false; input.blur(); shade.remove(); app.stage.release('command');
    if (back?.isConnected && back !== document.body) back.focus?.({ preventScroll: true }); back = null;
  }

  /* ---------- what to offer ---------- */
  const commandRow = (c) => ({ icon: c.icon, title: c.name, tag: c.keys ?? '', run: () => app.run(c.id), command: true });
  const link = (r, tag, letter = true) => ({ letter: letter ? letterOf(app.hostnameOf(r.url), r.title) : null, icon: 'search', title: r.title || r.url, tag, url: r.url });
  const tabRow = (id, title) => ({ letter: letterOf(app.hostnameOf(app.node(id).url), title), title, tag: app.tab(id).asleep ? 'asleep' : 'open tab', tabId: id, url: app.node(id).url });
  const matching = (s) => {
    const words = s.toLowerCase().split(/\s+/).filter(Boolean);
    return app.commands.map((c) => { const name = c.name.toLowerCase(), hay = `${name} ${c.words ?? ''}`.split(' '); return { c, score: name===words.join(' ')?3:name.startsWith(words.join(' ')) ? 2 : words.every((w) => hay.some((x) => x.startsWith(w))) ? 1 : 0 }; }).filter((x) => x.score).sort((a, b) => b.score - a.score).map((x) => x.c);
  };
  function build(untouched) {
    const s = input.value.trim(), { state } = app.store, me = app.tab();
    if (s.startsWith('>')) rows = (s.length > 1 ? matching(s.slice(1)) : app.commands).map(commandRow);
    else if (!s || untouched) {
      const tabs = state.phone.sources.includes("tabs")?state.tabs.filter((t) => t.id !== me.id && app.node(t.id).url && (!t.private || me.private)).sort((a, b) => b.lastUsed - a.lastUsed).slice(0, mode === 'all' ? 3 : 4).map((t) => tabRow(t.id, app.titleOf(t.id))):[];
      rows = mode === 'all' ? [...tabs, ...app.commands.filter((c) => c.id !== 'side' && c.id !== 'close-tab').map(commandRow)] : [...tabs, ...(state.phone.sources.includes('bookmarks')?state.pins:[]).slice(0, 4).map((p) => link(p, 'pinned'))];
      if (state.phone.sources.includes('history') && mode !== 'all' && rows.length < 5) { const have = new Set(rows.map((r) => r.url)); rows.push(...state.history.filter((n) => !have.has(n.url) && have.add(n.url)).slice(0, 5 - rows.length).map((n) => link(n, app.hostnameOf(n.url)))); }
    } else {
      const found = suggest(s, state, { limit: 8 });
      rows = found.filter((r) => r.kind !== 'action').map((r) => {
        if (r.kind === 'calc' || r.kind === 'convert') return { icon: 'copy', title: r.title, tag: 'Enter copies it', big: true, run: () => { app.host.copy(r.value); app.feedback(`Copied ${r.value}`); } };
        if (r.kind === 'tab') return tabRow(r.tabId, r.title);
        if (r.kind === 'search') return { icon: 'search', title: r.title, tag: r.detail, url: r.url };
        if (r.kind === 'shortcut') return { icon: 'forward', title: r.title, tag: r.detail, url: r.url };
        return link(r, r.detail);
      });
      const ids = new Set(found.filter((r) => r.kind === 'action').map((r) => SAME[r.action] ?? r.action));
      const does = s.length > 1 ? [...new Set([...matching(s), ...app.commands.filter((c) => ids.has(c.id))])].slice(0, 3).map(commandRow) : [];
      const sure = does[0]?.title.toLowerCase().startsWith(s.toLowerCase()) && mode === 'all';
      rows = sure ? [...does, ...rows] : [...rows.slice(0, 5), ...does, ...rows.slice(5)];
    }
    if(s&&!untouched&&!s.startsWith('>'))rows=app.extraRows(s,mode,rows);
    at = 0; draw(untouched);
  }
  function draw(untouched) {
    const items = rows.map((r, i) => h('div', { class: `hit${r.big ? ' big' : ''}`, role: 'option', id: `hit-${i}`, on: { pointermove: (e) => { if ((e.movementX || e.movementY) && at !== i) pick(i, true); }, click: (e) => fire(i, whereFrom(e)), auxclick: (e) => e.button === 1 && fire(i, 'background') } },
      h('i', {}, r.letter ?? icon(r.icon)), h('span', {}, r.title), h('small', {}, r.tag)));
    list.replaceChildren(cursor, ...items); list.scrollTop = 0;
    height.to({ h: Math.min(MAX, rows.length, Math.max(2, Math.floor((innerHeight * 0.87 - 140) / ROW))) * ROW }); cursor.style.visibility = rows.length ? 'visible' : 'hidden';
    if (untouched) { at = -1; cursor.style.visibility = 'hidden'; }
    slide.set({ y: Math.max(0, at) * ROW }); mark();
  }
  function mark() {
    [...list.querySelectorAll('.hit')].forEach((el, i) => { el.classList.toggle('on', i === at); el.setAttribute('aria-selected', i === at); });
    input.setAttribute('aria-activedescendant', at >= 0 ? `hit-${at}` : '');
    const r = rows[at], keys = r?.command || r?.big ? [['Enter', 'do it'], ['>', 'commands only']] : r?.tabId ? [['Enter', 'switch to it'], ['Ctrl Enter', 'put it beside']] : [['Enter', 'open'], ['Alt Enter', 'new tab'], ['Ctrl Enter', 'beside this page'], ['>', 'commands']];
    foot.replaceChildren(...keys.map(([k, what]) => h('span', {}, h('kbd', {}, k), what)));
  }
  function pick(i, mouse) {
    if (!rows.length) return;
    at = (i + rows.length) % rows.length; cursor.style.visibility = 'visible'; slide.to({ y: at * ROW }); mark();
    if (!mouse) list.querySelectorAll('.hit')[at].scrollIntoView({ block: 'nearest' });
  }
  const whereFrom = (e) => (e.ctrlKey || e.metaKey ? 'beside' : e.altKey ? 'tab' : e.shiftKey ? 'background' : 'here');
  function fire(i, where) {
    const r = rows[i], text = input.value.trim();
    if (!r) { if (text) { close(); app.submit(text, where); } return; }
    if (r.run) { close(); return r.run(); }
    if (r.tabId) { const me = app.currentId(); if (where === 'beside') app.openSplit(me, r.tabId); else app.activate(r.tabId); return close(); }
    app.open(r.url, where); close();
  }
  input.addEventListener('input', () => build());
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey)) { e.preventDefault(); pick(at + 1); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && !e.ctrlKey)) { e.preventDefault(); pick(at < 0 ? rows.length - 1 : at - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); fire(at, whereFrom(e)); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  shade.addEventListener('pointerdown', (e) => { if (e.target === shade) close(); });
  return { open, close, toggle: () => (isOpen ? close() : open('all')), get isOpen() { return isOpen; } };
}
