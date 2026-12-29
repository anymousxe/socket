// The panel on the right. The page stays live beside it, so flipping a breaker shows its effect at once.

import { h, icon, iconButton, letterOf } from './dom.js';
import { Spring, drag, clamp, FEEL } from './motion.js';
import { dockWidth, TOP, GAP } from './stage.js';

const LEVERS = [
  ['ads', 'Ads', 'ads', 'Ads and trackers: banners, pixels, scripts that follow you around.'],
  ['js', 'Scripts', 'js', 'JavaScript. Menus and web apps need it, most articles do not.'],
  ['images', 'Images', 'images', 'Pictures. Cut them to save data or to concentrate.'],
  ['autoplay', 'Autoplay', 'play', 'Video and sound that start without being asked.'],
  ['cookies', 'Consent', 'cookie', 'Cookie pop-ups. Off means they get cleared out of the way.'],
];
const FUSE = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];

export function createDock(app) {
  const el = document.getElementById('dock');
  const spring = new Spring({ x: dockWidth() + 40 }, ({ x }) => { el.style.transform = `translateX(${x}px)`; }, FEEL.soft);
  let name = null, refresh = null, everywhere = false;
  const fit = () => { el.style.width = `${dockWidth()}px`; };
  fit(); addEventListener('resize', fit);
  el.style.top = `${TOP}px`; el.style.right = `${GAP}px`; el.style.bottom = `${GAP}px`;

  function open(what,title,content) {
    if(what==='settings')return app.settings();
    if(what==='library')return app.library();
    app.hideSettings?.(); app.dismissPanel?.();
    const was = name; name = what; refresh = null; el.hidden = false; everywhere = false;
    el.replaceChildren(h('div', { class: 'dock-head' }, h('h2', {}, title || { breakers: 'Breakers', library: 'Library', settings: 'Settings', downloads: 'Downloads' }[what]), iconButton('close', 'Close (Esc)', close)));
    if(content)el.append(content);else ({ breakers, downloads })[what]();
    if (!was) spring.set({ x: dockWidth() + 40 });
    spring.to({ x: 0 }, FEEL.soft); app.render();
  }
  function close() {
    if (!name) return; app.dismissPanel?.(); name = null; refresh = null;
    spring.to({ x: dockWidth() + 40 }, FEEL.snap).then((ok) => { if (ok && !name) { el.hidden = true; el.replaceChildren(); app.render(); } });
    app.render();
  }

  /* ---------- breakers ---------- */
  function breakers() {
    const big = h('b', {}), where = h('span', {}), chips = h('div', { class: 'chips' }), note = h('p', { class: 'note-line', 'aria-live': 'polite' });
    const scope = seg([['site', 'This site'], ['all', 'Everywhere']], 'site', (v) => { everywhere = v === 'all'; refresh(); }), IDLE = 'Up lets it through. Down cuts it.';
    const levers = LEVERS.map(([key, label, ic, about]) => {
      const knob = h('i', { class: 'knob' }, icon(ic)), track = h('span', { class: 'track' }, knob);
      const b = h('button', { type: 'button', role: 'switch', class: 'lever', 'aria-label': label, on: { click: () => set(b.getAttribute('aria-checked') !== 'true'), pointerenter: () => (note.textContent = about), focus: () => (note.textContent = about), pointerleave: () => (note.textContent = IDLE) } }, track, h('span', {}, label));
      const s = new Spring({ y: 0 }, ({ y }) => { knob.style.transform = `translateY(${y}px)`; }, FEEL.bounce), THROW = 48;
      let held = false, y0 = 0;
      const set = (on) => { b.setAttribute('aria-checked', on); s.to({ y: on ? 0 : THROW }); app.flip(key, on, everywhere); };
      drag(track, { slop: 3, start() { held = true; y0 = s.x.y; s.halt(); }, move(g) { s.set({ y: clamp(y0 + g.dy, -4, THROW + 4) }); }, end(g) { held = false; const on = s.x.y + g.vy * 0.05 < THROW / 2; if (String(on) !== b.getAttribute('aria-checked')) set(on); else s.to({ y: on ? 0 : THROW }); } });
      return { b, sync(on, jump) { if (held) return; b.setAttribute('aria-checked', on); const y = on ? 0 : THROW; if (jump) s.set({ y }); else if (s.goal.y !== y) s.to({ y }); }, key };
    });
    const range = h('input', { type: 'range', min: 0, max: FUSE.length - 1, step: 1, 'aria-label': 'Minutes a day on this site' }), fuseText = h('b', {}), fuseLeft = h('small', {});
    const fuseBox = h('div', { class: 'fusebox' }, h('div', { class: 'line' }, h('h3', {}, 'Fuse'), fuseText), range, fuseLeft,h('button',{class:'pill',on:{click:()=>app.run('brake')}},'Scroll brake…'));
    range.addEventListener('input', () => { const m = FUSE[range.value]; range.style.setProperty('--at', `${(range.value / (FUSE.length - 1)) * 100}%`); fuseText.textContent = m ? `${m} min a day` : 'none'; });
    range.addEventListener('change', () => { const { url } = app.node(); if (!url) return; app.resetFuse(app.hostnameOf(url)); app.store.setTimer(url, FUSE[range.value] || null); });
    const mend = h('div', { class: 'mend' });
    note.textContent = IDLE;
    el.append(h('div', { class: 'dock-body' }, h('div', { class: 'meter' }, big, where), chips, scope.el, h('div', { class: 'board' }, levers.map((l) => l.b)), note, fuseBox, mend));
    let first = true, shown = 0; const roll = new Spring({ n: 0 }, ({ n }) => { big.textContent = Math.max(0, Math.round(n)); }, FEEL.soft); roll.set({ n: 0 });
    refresh = () => {
      const id = app.currentId(), n = app.node(id), f = app.fact(id), site = app.hostnameOf(n.url), all = everywhere || !site;
      const power = all ? app.store.state.settings.defaults : app.store.breakersFor(n.url);
      levers.forEach((l) => l.sync(!!power[l.key], first)); first = false;
      scope.set(all ? 'all' : 'site'); scope.disable('site', !site);
      if (shown !== f.blocked) { shown = f.blocked; roll.to({ n: shown }); }
      where.replaceChildren('blocked', h('small', {}, site || 'no page open'));
      const top = [...f.culprits].sort((a, b) => b[1] - a[1]), key = JSON.stringify(top);
      if (chips.dataset.key !== key) { chips.dataset.key = key; chips.replaceChildren(...(top.length ? [...top.slice(0, 9).map(([d, c]) => h('s', {}, d, c > 1 ? h('em', {}, ` ×${c}`) : null)), top.length > 9 ? h('span', {}, `and ${top.length - 9} more`) : null].filter(Boolean) : [h('span', {}, !site ? 'These are the rules for every site you visit.' : power.ads ? 'Ads have power here, so nothing is stopped.' : 'Nothing has tried anything on this page.')])); }
      const minutes = app.store.state.timers[site] ?? 0, left = app.fuse(id); fuseBox.hidden = !site || everywhere;
      if (document.activeElement !== range || !range.matches(':active')) { let i = FUSE.findIndex((m) => m >= minutes); if (i < 0) i = FUSE.length - 1; range.value = i; range.style.setProperty('--at', `${(i / (FUSE.length - 1)) * 100}%`); fuseText.textContent = minutes ? `${minutes} min a day` : 'none'; }
      fuseLeft.textContent = left ? `${Math.ceil(left.left / 60)} min left today. Then the page goes dark.` : 'Burns down while you are here, then the page goes dark.';
      const zaps = app.store.state.zaps[site]?.length ?? 0, custom = !!app.store.state.sites[site], mk = `${site}${zaps}${custom}${everywhere}`;
      if (mend.dataset.key !== mk) { mend.dataset.key = mk; mend.replaceChildren(...(everywhere ? [] : [
        zaps ? h('button', { type: 'button', class: 'line-btn', on: { click: () => { app.store.clearZaps(n.url); app.reload(); } } }, h('span', {}, `${zaps} ${zaps === 1 ? 'thing' : 'things'} zapped here`), h('b', {}, 'Put back')) : null,
        custom ? h('button', { type: 'button', class: 'line-btn', on: { click: async () => { app.store.resetSite(n.url); await app.pushBlocking(); app.reload(); } } }, h('span', {}, 'This site has its own rules'), h('b', {}, 'Reset')) : null].filter(Boolean))); }
    };
  }

  function downloads() {
    const list = h('div', { class: 'files' });
    el.append(h('div', { class: 'dock-body' }, list, h('p', { class: 'note-line' }, 'Files are saved in your Downloads folder.')));
    let key = '';
    refresh = () => {
      const now = app.downloads.stamp(); if (now === key) return; key = now;
      const rows = app.downloads.rows();
      list.replaceChildren(...(rows.length ? rows : [h('p', { class: 'empty' }, 'Nothing yet.')]));
    };
    refresh();
  }

  return { open, close, toggle: (what) => (name === what ? close() : open(what)), update: () => refresh?.(), meter: () => name === 'breakers' && refresh?.(), get name() { return name; } };
}

/** Segmented control with a thumb that slides. */
function seg(options, value, change) {
  const thumb = h('i', {}), buttons = options.map(([id, label]) => h('button', { type: 'button', data: { id }, on: { click: () => { set(id); change(id); } } }, label));
  const el = h('div', { class: 'seg', style: { '--n': options.length } }, thumb, buttons);
  const s = new Spring({ x: 0 }, ({ x }) => { thumb.style.transform = `translateX(${x * 100}%)`; }, FEEL.bounce); let now = null;
  function set(id) { if (now === id) return; const i = options.findIndex((o) => o[0] === id); buttons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id)); now === null ? s.set({ x: i }) : s.to({ x: i }); now = id; }
  set(value); return { el, set, disable: (id, off) => { buttons.find((b) => b.dataset.id === id).disabled = off; } };
}
/** Destructive buttons ask once, in place. */
function sure(label, ask, run) {
  let armed = 0; const b = h('button', { type: 'button', class: 'pill', on: { click: () => { if (armed) { clearTimeout(armed); return run(); } b.textContent = ask; b.classList.add('solid'); armed = setTimeout(() => { armed = 0; b.textContent = label; b.classList.remove('solid'); }, 3000); } } }, label); return b;
}
