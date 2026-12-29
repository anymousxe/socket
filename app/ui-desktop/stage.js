// The page area: one or two panes, the coupling between them, and the freeze that lets us draw over live pages.
import { h, icon, iconButton, letterOf, face } from './dom.js';
import { Spring, drag, clamp, FEEL } from './motion.js';


export const TOP = 52, GAP = 10, GUTTER = 18, JOIN = 30, RADIUS = 14;
// Narrower in a small window, so that a page still fits beside it.
export const dockWidth = () => Math.max(300, Math.min(344, innerWidth - 394));
const MIN_PAGE = 260, RAIL = 96;

export function createStage(app) {
  const root = document.getElementById('stage'), panes = new Map(), holds = new Set();
  let frozen = Promise.resolve(), covered = false, run = 0, joint = null, lastViews = '';

  /* ---------- geometry ---------- */
  const sideWidth = () => {
    if (app.prefs.rail || innerWidth<850) return RAIL;
    const full = Math.round(Math.min(app.prefs.side, Math.max(200, innerWidth * 0.3)));
    // Pages are drawn over the interface: without room for the strip, a page and the panel, the strip gives way.
    return app.dock?.name && innerWidth - full - GUTTER - GAP * 2 - dockWidth() < MIN_PAGE ? RAIL : full;
  };
  function area() {
    const x = sideWidth() + GUTTER, w = innerWidth - x - GAP - (app.dock?.name ? dockWidth() + GAP : 0);
    const y=TOP+(app.shelfHeight||0); return { x, y, w: Math.max(MIN_PAGE, w), h: Math.max(160, innerHeight - y - GAP) };
  }
  const visible = () => { const id = app.currentId(), s = app.split; return s && (s.a === id || s.b === id) ? [s.a, s.b] : [id]; };
  function rects() {
    const a = area(), ids = visible();
    if (ids.length === 1) return new Map([[ids[0], a]]);
    const free = a.w - JOIN, min = Math.min(220, free / 2), left = Math.round(clamp(free * app.prefs.ratio, min, free - min));
    return new Map([[ids[0], { ...a, w: left }], [ids[1], { ...a, x: a.x + left + JOIN, w: free - left }]]);
  }
  const kind = (id) => { if (!app.has(id)) return 'gone'; const n = app.node(id); return !n.url ? 'start' : app.controls?.blocked(n.url) ? 'blocked' : app.tab(id).asleep ? 'asleep' : app.fact(id).error ? 'error' : 'page'; };

  /* ---------- freezing: swap live pages for pictures so the interface can be drawn on top ---------- */
  function push() {
    const rs = rects();
    const views = covered ? [] : [...rs].filter(([id]) => kind(id) === 'page' && app.live.has(id)).map(([id, r]) => ({ id, rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) }, radius: RADIUS }));
    const key = JSON.stringify(views); if (key === lastViews) return Promise.resolve();
    lastViews = key; return Promise.resolve(app.host.show(views)).catch(() => {});
  }
  /** A page view may come to life after we asked for it to be shown, so ask again. */
  const again = () => { lastViews = ''; return push(); };
  async function picture(id) {
    const pane = panes.get(id); if (!pane || kind(id) !== 'page') return;
    const src = await Promise.race([Promise.resolve(app.host.snapshot(id)).catch(() => null), new Promise((r) => setTimeout(r, 450, null))]);
    if (typeof src !== 'string' || !/^(data:image|blob:)/.test(src)) return;
    const img = h('img', { class: 'frozen', src, alt: '' }), r = rects().get(id);
    try { await img.decode(); } catch { return; }
    if (r) img.style.width = `${r.w}px`;
    pane.shot?.remove(); pane.shot = img; pane.el.append(img);
    if (!app.fact(id).loading) setTimeout(() => app.keepShot(id, src), 400);
  }
  function hold(name) {
    if (holds.has(name)) return frozen;
    holds.add(name); if (holds.size > 1) return frozen;
    const mine = ++run;
    return (frozen = Promise.all(visible().map(picture)).then(() => { if (mine !== run || !holds.size) return; covered = true; return push(); }));
  }
  function release(name) {
    if (!holds.delete(name) || holds.size) return;
    const mine = ++run; covered = false;
    push().then(() => setTimeout(() => { if (mine !== run) return; for (const p of panes.values()) { p.shot?.remove(); p.shot = null; } }, 90));
  }

  /* ---------- panes ---------- */
  function fill(pane, id, want) {
    pane.field?.destroy(); pane.field = null; pane.shot = null; pane.want = want; pane.el.replaceChildren(); pane.el.className = `pane ${want}`;
    pane.refresh=null;
    if (want === 'start') app.startPage(pane,id);
    if (want === 'blocked') pane.el.append(h('div',{class:'note'},face(),h('h2',{},'Unplugged.'),h('p',{},app.hostnameOf(app.node(id).url)),h('button',{class:'pill',on:{click:()=>app.run('focus')}},'Focus settings')));
    if (want === 'asleep') pane.el.append(
      h('img', { class: 'dream', src: app.dream(id), alt: '' }),
      h('div', { class: 'note' }, h('h2', {}, 'Unplugged.'), h('p', {}, app.titleOf(id)), h('button', { type: 'button', class: 'pill solid', on: { click: () => app.wake(id) } }, 'Plug it back in')));
    if (want.startsWith('error')) { const e = app.fact(id).error; pane.el.append(h('div', { class: 'note' }, face(), h('h2', {}, 'Nothing came through.'), h('p', {}, e.message || 'The site did not answer.'), h('code', {}, e.url), h('button', { type: 'button', class: 'pill solid', on: { click: () => app.reload(id) } }, 'Try again'))); }
  }
  function update() {
    const rs = rects(), current = app.currentId();
    for (const [id, pane] of panes) if (!rs.has(id)) { pane.field?.destroy(); pane.el.remove(); panes.delete(id); }
    for (const [id, r] of rs) {
      let pane = panes.get(id);
      if (!pane) { pane = { el: h('section', { data: { id } }) }; pane.el.addEventListener('pointerdown', () => focus(id), true); panes.set(id, pane); root.append(pane.el); }
      const k = kind(id), want = k === 'error' ? `error ${app.fact(id).error.url}` : k;
      if (pane.want !== want) { fill(pane, id, want); pane.el.className = `pane ${k}`; }
      pane.refresh?.();
      Object.assign(pane.el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      pane.el.classList.toggle('focus', rs.size > 1 && id === current);
      pane.el.setAttribute('aria-label', app.titleOf(id));
    }
    coupling(rs); push();
  }

  /* ---------- the coupling: drag to resize, chain the panes, swap or part them ---------- */
  function coupling(rs) {
    if (rs.size < 2) { joint?.el.remove(); joint = null; return; }
    const right = [...rs.values()][1];
    if (!joint) {
      const chain = iconButton('chain', 'Chain: links that open a new tab on the left open here on the right instead', () => { app.prefs.chain = !app.prefs.chain; app.keep(); app.render(); app.feedback(app.prefs.chain ? 'Chained: Ctrl+click on the left opens on the right' : 'Unchained'); });
      const grip = h('div', { class: 'grip', role: 'separator', tabindex: 0, 'aria-orientation': 'vertical', 'aria-label': 'Resize the two pages' });
      const el = h('div', { class: 'joint' }, h('div', { class: 'rail-line' }), h('div', { class: 'coupler' }, chain, grip, iconButton('swap', 'Swap sides', () => { const s = app.split; app.split = { a: s.b, b: s.a }; app.render(); }), iconButton('close', 'Back to one page', () => app.closeSplit())));
      const spring = new Spring({ r: app.prefs.ratio }, ({ r }) => { app.prefs.ratio = r; app.render(); }, FEEL.snap);
      let from = 0;
      const settle = (r) => spring.to({ r }, FEEL.bounce).then((ok) => { if (ok) { app.keep(); release('divider'); } });
      drag(el, { slop: 2, down: (e) => !e.target.closest('button'), start() { spring.halt(); from = app.prefs.ratio; el.classList.add('held'); hold('divider'); },
        move(g) { spring.set({ r: clamp(from + g.dx / (area().w - JOIN), 0.12, 0.88) }); },
        end(g) { el.classList.remove('held'); const free = area().w - JOIN, thrown = app.prefs.ratio + (g.vx * 0.12) / free, stop = [1 / 3, 1 / 2, 2 / 3].find((s) => Math.abs(s - thrown) < 0.035); settle(stop ?? clamp(thrown, 0.2, 0.8)); } });
      el.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) { spring.set({ r: app.prefs.ratio }); hold('divider'); settle(0.5); } });
      grip.addEventListener('keydown', (e) => { const d = { ArrowLeft: -0.04, ArrowRight: 0.04 }[e.key]; if (d) { e.preventDefault(); spring.set({ r: clamp(app.prefs.ratio + d, 0.2, 0.8) }); app.keep(); } });
      joint = { el, chain, grip }; root.append(el);
    }
    Object.assign(joint.el.style, { left: `${right.x - JOIN}px`, top: `${right.y}px`, height: `${right.h}px`, width: `${JOIN}px` });
    joint.chain.setAttribute('aria-pressed', app.prefs.chain); joint.grip.setAttribute('aria-valuenow', Math.round(app.prefs.ratio * 100));
  }

  /* ---------- which pane has your attention ---------- */
  function focus(id) { if (id !== app.currentId() && visible().includes(id)) app.activate(id); }
  // The desktop shell sends a `focus` event; the mock's pages live in this document, so a click is enough there.
  addEventListener('pointerdown', (e) => { const id = e.target.dataset?.mockPage; if (id) focus(id); }, true);

  /* ---------- dropping a plug from the strip onto a side ---------- */
  let zone = null;
  function aimAt(x, y) {
    const a = area(), inside = x > a.x && x < a.x + a.w && y > a.y - 30;
    if (!inside) { zone?.remove(); zone = null; return null; }
    const side = x < a.x + a.w / 2 ? 'left' : 'right';
    if (!zone) root.append((zone = h('div', { class: 'zone' }, h('span', {}))));
    if (zone.dataset.side !== side) { zone.dataset.side = side; zone.firstChild.textContent = `Plug in on the ${side}`; Object.assign(zone.style, { left: `${a.x + (side === 'left' ? 0 : a.w / 2 + JOIN / 2)}px`, top: `${a.y}px`, width: `${a.w / 2 - JOIN / 2}px`, height: `${a.h}px` }); }
    return side;
  }
  const endAim = () => { zone?.remove(); zone = null; };

  return { update, again, area, rects, visible, kind, hold, release, held: () => holds.size > 0, showing: (id) => visible().includes(id) && !holds.size, focus, aimAt, endAim, burst: (id) => panes.get(id)?.field?.burst(), sideWidth };
}

/* ---------- start page ---------- */
const greeting = () => { const n = new Date().getHours(); return n < 5 ? 'Up late?' : n < 12 ? 'Morning.' : n < 18 ? 'Afternoon.' : 'Evening.'; };
