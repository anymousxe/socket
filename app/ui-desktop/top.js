import {findScript} from '../pages/index.js';
// The top bar: moving around, the address, and the few buttons worth a permanent place.
import { h, icon, iconButton, face } from './dom.js';

export function createTop(app) {
  const root = document.getElementById('top');
  const back = iconButton('back', 'Back (Alt ←)', () => app.back()), forward = iconButton('forward', 'Forward (Alt →)', () => app.forward()), reload = iconButton('reload', 'Reload (Ctrl R)', () => app.reload());
  back.addEventListener('contextmenu', (e) => { e.preventDefault(); app.trace.open(); });
  const count = h('b', {}), mark = h('button', { type: 'button', class: 'mark', title: 'Breakers for this site (Ctrl Shift B)', 'aria-label': 'Breakers', on: { click: () => app.dock.toggle('breakers') } }, face(), count);
  // A long host loses its start, never its end: the real domain is what must stay in view.
  const host = h('bdi', { dir: 'ltr' }), rest = h('span', {}), text = h('button', { type: 'button', class: 'where', title: 'Search or go somewhere (Ctrl L)', on: { click: () => app.command.open('address') } }, h('b', {}, host), rest);
  const copy = iconButton('copy', 'Copy clean link (Ctrl Shift C)', () => app.copyLink()), star = iconButton('star', 'Bookmark (Ctrl D)', () => app.bookmark());
  const fill = h('i', { class: 'progress' }), wire = h('i', { class: 'fusewire' });
  const q = h('input', { type: 'text', placeholder: 'Find on this page', 'aria-label': 'Find on this page', spellcheck: 'false' }), tally = h('small', {});
  const findRow = h('div', { class: 'find' }, icon('search'), q, tally, iconButton('up', 'Previous', () => find(true)), iconButton('down', 'Next', () => find()), iconButton('close', 'Done', () => closeFind()));
  const capsule = h('div', { class: 'capsule' }, fill, mark, text, h('button',{id:'zoomPct',hidden:true,title:'Reset zoom',on:{click:()=>app.run('zoom-reset')}}), h('button',{id:'stickyLink',hidden:true,on:{click:()=>app.run('note')}},'✎'), copy, star, findRow, wire);
  const split = iconButton('split', 'Split view (Ctrl Shift S)', () => app.run('split')), trace = iconButton('trace', 'Trace (Ctrl Shift E)', () => app.run('trace')), more = iconButton('more', 'Everything else (Ctrl K)', () => app.command.toggle());
  root.append(h('div', { class: 'nav' }, back, forward, reload), capsule, h('div', { class: 'tools' }, app.downloads.button, trace, split, more));

  let last = '';
  function update() {
    const id = app.currentId(), n = app.node(id), t = app.tab(id), f = app.fact(id);
    root.style.left = `${app.stage.sideWidth() + 18}px`;
    back.disabled = !app.store.canBack(id); forward.disabled = !app.store.canForward(id);
    const busy = f.loading ? 'close' : 'reload'; if (reload.dataset.icon !== busy) { reload.dataset.icon = busy; reload.replaceChildren(icon(busy)); reload.title = f.loading ? 'Stop' : 'Reload (Ctrl R)'; }
    let a = '', b = '';
    if (app.zapping === id) { a = 'Click anything on the page to remove it'; b = '  Esc to stop'; }
    else if (n.url) { try { const u = new URL(n.url); a = u.host.replace(/^www\./, ''); b = decodeSafe((u.pathname === '/' && !u.search && !u.hash ? '' : u.pathname) + u.search + u.hash); } catch { a = n.url; } if (n.url.startsWith('http:')) b = `${b}  not encrypted`; }
    else b = t.private ? 'Private. Search or type a site' : 'Search or type a site';
    if (last !== a + '\n' + b) { last = a + '\n' + b; host.textContent = a; rest.textContent = b; }
    capsule.classList.toggle('private', !!t.private); capsule.classList.toggle('loading', f.loading); capsule.classList.toggle('zapping', app.zapping === id); capsule.classList.toggle('blank', !n.url);
    capsule.classList.toggle('finding', app.finding);
    fill.style.transform = `scaleX(${f.loading ? Math.max(0.08, f.progress) : 1})`;
    count.textContent = f.blocked ? (f.blocked > 999 ? '999' : f.blocked) : ''; mark.setAttribute('aria-pressed', app.dock?.name === 'breakers');
    const marked = !!n.url && app.isBookmarked(n.url); if (star.dataset.on !== String(marked)) { star.dataset.on = marked; star.replaceChildren(icon(marked ? 'starred' : 'star')); }
    split.setAttribute('aria-pressed', app.stage.visible().length > 1); trace.setAttribute('aria-pressed', !!app.trace?.isOpen);
    const z=document.getElementById('zoomPct'),note=document.getElementById('stickyLink');
    z.hidden=!n.url||!f.zoom||f.zoom===100;z.textContent=f.zoom+'%';
    note.title=app.controls?.style(id)?.note||'';note.hidden=!note.title;
    fuse();
  }
  function fuse() { const f = app.fuse(); wire.style.visibility = f ? 'visible' : 'hidden'; if (f) { wire.style.transform = `scaleX(${f.part})`; wire.classList.toggle('low', f.left < 60); } }
  const decodeSafe = (s) => { try { return decodeURI(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ''); } catch { return s; } };

  /* ---------- find on page: takes over the address while you use it ---------- */
  let target = null;
  function openFind() { target = app.currentId(); app.finding = true; app.render(); capsule.classList.add('finding'); q.focus(); q.select(); if (q.value) find(); }
  function closeFind() { if (!app.finding) return; app.finding = false; tally.textContent = ''; q.blur(); if (app.live.has(target)) app.host.evaluate(target, findScript('', 'clear')).catch(() => {}); app.render(); }
  async function find(backwards = false, restart = false) {
    const s=q.value,id=target,source=findScript(s,!s?'clear':restart?'first':backwards?'prev':'next');
    const r = await Promise.resolve(app.host.evaluate(id, source)).catch(() => null);
    if (q.value !== s) return;
    tally.textContent = s ? (r?.count ? (Number(r.index)+1)+' / '+Number(r.count) : '0') : '';
  }
  q.addEventListener('input', () => find(false, true));
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey); } if (e.key === 'Escape') { e.stopPropagation(); closeFind(); } });

  return { update, fuse, openFind, closeFind, capsule };
}
