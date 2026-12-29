// Trace: where you have been in this tab, as a map you can pan, zoom and search.
import { h, iconButton, icon, face } from './dom.js';
import { Spring, drag, clamp, FEEL } from './motion.js';

const NW = 212, NH = 132, DX = 292, DY = 156, NS = 'http://www.w3.org/2000/svg';

export function createTrace(app) {
  const root = document.getElementById('stage');
  const wires = document.createElementNS(NS, 'svg'), world = h('div', { class: 'world' }, wires);
  const title = h('h2', {}, 'Trace'), sub = h('small', {}), q = h('input', { type: 'search', placeholder: 'Find a step', 'aria-label': 'Find a step', spellcheck: 'false' });
  const zoomText = h('button', { type: 'button', class: 'pill', title: 'Fit everything', on: { click: () => fit() } }, '100%');
  const el = h('section', { class: 'trace', 'aria-label': 'Trace' }, world,
    h('div', { class: 'trace-head' }, h('div', {}, title, sub), h('label', { class: 'seek' }, icon('search'), q)),
    h('div', { class: 'trace-foot' }, h('span', {}, 'Drag to move, scroll to zoom. Click a step to go there, Shift+click to open it beside.'), h('div', {}, zoomText, h('button', { type: 'button', class: 'pill solid', on: { click: () => close() } }, 'Done'))));
  const view = new Spring({ x: 0, y: 0, z: 1 }, ({ x, y, z }) => {
    world.style.transform = `translate(${x}px,${y}px) scale(${z})`; zoomText.textContent = `${Math.round(z * 100)}%`;
    el.style.backgroundPosition = `${x}px ${y}px`; const s = 28 * z * (z < 0.55 ? 2 : 1); el.style.backgroundSize = `${s}px ${s}px`;
  }, FEEL.soft);
  const enter = new Spring({ o: 0 }, ({ o }) => { el.style.opacity = o; }, FEEL.snap);
  let isOpen = false, places = new Map(), size = { w: 0, h: 0 }, focusId = null, tabId = null;

  function plan() {
    const tree = app.store.tree(tabId), out = new Map(); let leaf = 0, deep = 0;
    // Written with a stack so a very long path cannot overflow.
    const order = [], stack = [[tree, 0, null]];
    while (stack.length) { const [t, d, p] = stack.pop(); const spot = { node: t.node, d, p, kids: [], row: 0 }; order.push(spot); if (p) p.kids.push(spot); deep = Math.max(deep, d); for (let i = t.children.length - 1; i >= 0; i--) stack.push([t.children[i], d + 1, spot]); }
    for (const s of order) if (!s.kids.length) s.row = leaf++;
    for (const s of [...order].reverse()) if (s.kids.length) s.row = (s.kids[0].row + s.kids.at(-1).row) / 2;
    for (const s of order) { s.x = s.d * DX; s.y = s.row * DY; out.set(s.node.id, s); }
    size = { w: deep * DX + NW, h: (leaf - 1) * DY + NH }; return out;
  }
  function draw() {
    places = plan(); const here = app.node(tabId).id, path = new Set();
    for (let s = places.get(here); s; s = s.p) path.add(s.node.id);
    wires.setAttribute('width', size.w + 40); wires.setAttribute('height', size.h + 40); wires.replaceChildren();
    const nodes = [];
    const ordered = [...places.values()].sort((a, b) => path.has(a.node.id) - path.has(b.node.id));
    for (const s of ordered) {
      const on = path.has(s.node.id), delay = Math.min(s.d, 8) * 45;
      if (s.p) {
        const x1 = s.p.x + NW, y1 = s.p.y + NH / 2, x2 = s.x - 15, y2 = s.y + NH / 2, p = document.createElementNS(NS, 'path');
        p.setAttribute('d', `M${x1} ${y1}C${x1 + 42} ${y1} ${x2 - 42} ${y2} ${x2} ${y2}`); p.setAttribute('pathLength', 1); p.setAttribute('class', on ? 'on' : ''); p.style.animationDelay = `${delay}ms`; wires.append(p);
      }
      const n = s.node, name = n.url ? n.title || n.url : 'Start page';
      const box = h('button', { type: 'button', class: `step${on ? ' path' : ''}${n.id === here ? ' here' : ''}${n.url ? '' : ' first'}`, tabindex: n.id === here ? 0 : -1, title: n.url, 'aria-current': n.id === here ? 'page' : null, data: { id: n.id }, style: { left: `${s.x}px`, top: `${s.y}px`, 'animationDelay': `${delay}ms` }, on: { click: (e) => go(n, e), auxclick: (e) => e.button === 1 && n.url && app.newTab({ url: n.url, background: true, isPrivate: app.tab(tabId).private }) } },
        s.p ? h('i', { class: 'tail' }) : null, n.url ? h('img', { src: app.thumb(n.url), alt: '', draggable: 'false' }) : h('div', { class: 'blank' }, face()), h('b', {}, name), h('small', {}, n.url ? app.hostnameOf(n.url) : 'where this tab began'));
      s.el = box; nodes.push(box);
    }
    world.replaceChildren(wires, ...nodes); focusId = here;
    const steps = places.size - 1; sub.textContent = steps > 0 ? `${steps} ${steps === 1 ? 'step' : 'steps'} in this tab` : 'Open a link and your path starts drawing itself here';
  }
  function go(n, e) {
    if (e?.shiftKey && n.url) { close(); return app.partner(tabId) ? app.go(app.partner(tabId), n.url) : app.newTab({ url: n.url, beside: true, isPrivate: app.tab(tabId).private }); }
    close(); app.jump(tabId, n.id);
  }
  const box = () => el.getBoundingClientRect();
  function fit(jump) {
    const b = box(), z = clamp(Math.min((b.width - 120) / size.w, (b.height - 220) / size.h), 0.25, 1), to = { z, x: (b.width - size.w * z) / 2, y: Math.max(108, (b.height - size.h * z) / 2) };
    jump ? view.set(to) : view.to(to, FEEL.soft);
  }
  function center(id, jump) { const s = places.get(id), b = box(), z = view.goal.z, to = { z, x: b.width / 2 - (s.x + NW / 2) * z, y: b.height / 2 - (s.y + NH / 2) * z }; jump ? view.set(to) : view.to(to, FEEL.soft); }
  function zoomAt(px, py, factor, now) { const g = view.goal, z = clamp(g.z * factor, 0.25, 1.8), k = z / g.z, to = { z, x: px - (px - g.x) * k, y: py - (py - g.y) * k }; now ? view.set(to) : view.to(to, FEEL.snap); }

  async function open() {
    if (isOpen) return; isOpen = true; tabId = app.currentId(); q.value = '';
    app.top.update(); await app.stage.hold('trace'); if (!isOpen) return;
    root.append(el); place(); draw(); fit(true); if (view.x.z < 0.6) { view.x.z = view.goal.z = 0.75; center(focusId, true); }
    enter.set({ o: 0 }); enter.to({ o: 1 }); places.get(focusId)?.el.focus({ preventScroll: true });
  }
  function close() { if (!isOpen) return; isOpen = false; el.remove(); app.stage.release('trace'); app.top.update(); }
  function place() { const a = app.stage.area(); Object.assign(el.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${a.w}px`, height: `${a.h}px` }); }
  addEventListener('resize', () => isOpen && place());

  let from = null;
  drag(el, { slop: 4, down: (e) => !e.target.closest('input, .pill, .seek'), start() { view.halt(); from = { ...view.x }; el.classList.add('panning'); }, move(g) { view.set({ x: from.x + g.dx, y: from.y + g.dy }); }, end(g) { el.classList.remove('panning'); if (Math.hypot(g.vx, g.vy) > 60) view.to({ x: view.x.x + g.vx * 0.22, y: view.x.y + g.vy * 0.22 }, { k: 60, c: 16 }); } });
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); const b = box(), px = e.clientX - b.left, py = e.clientY - b.top;
    const notch = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50);
    if (e.ctrlKey) zoomAt(px, py, Math.exp(-e.deltaY * 0.01), !notch); else if (notch && !e.shiftKey) zoomAt(px, py, e.deltaY > 0 ? 1 / 1.18 : 1.18); else view.set({ x: view.x.x - e.deltaX, y: view.x.y - e.deltaY });
  }, { passive: false });
  el.addEventListener('dblclick', (e) => { if (e.target === el || e.target === wires) fit(); });
  q.addEventListener('input', () => {
    const s = q.value.trim().toLowerCase(); let first = null;
    for (const p of places.values()) { const hit = !s || `${p.node.title} ${p.node.url}`.toLowerCase().includes(s); p.el.classList.toggle('dimmed', !hit); if (hit && s) first ??= p; }
    if (first) { focusId = first.node.id; center(focusId); }
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); return close(); }
    if (e.target === q) { if (e.key === 'Enter' && q.value.trim()) go(places.get(focusId).node, e); return; }
    if (e.key === '/') { e.preventDefault(); return q.focus(); }
    const s = places.get(focusId); if (!s) return;
    const peers = [...places.values()].filter((p) => p.d === s.d).sort((a, b) => a.y - b.y), i = peers.indexOf(s);
    const to = { ArrowLeft: s.p, ArrowRight: s.kids[0], ArrowUp: peers[i - 1], ArrowDown: peers[i + 1] }[e.key];
    if (to) { e.preventDefault(); focusId = to.node.id; to.el.focus({ preventScroll: true }); center(focusId); }
  });
  // This is one tab's map: once you are on another tab, a click on it would move a page you cannot see.
  const follow = () => { if (isOpen && app.currentId() !== tabId) close(); };
  return { open, close, follow, toggle: () => (isOpen ? close() : open()), get isOpen() { return isOpen; } };
}
