// First run. A sleepy wall on the right, three short steps on the left, and a real cord to plug in.
import { ENGINES } from '../core/index.js';
import { h, svg } from './dom.js';
import { Spring, drag, clamp, wait, calm, FEEL } from './motion.js';

const PLUG = { w: 168, h: 104, tipX: 122 };

export function runSetup(app) {
  if (app.settingUp) return; app.settingUp = true; app.command.close(); app.trace.close(); app.dock.close(); app.stage.hold('setup');
  let step = 0, plugged = false, over = false, raf = 0;
  const wallX = () => Math.round(innerWidth * 0.63), slotY = () => Math.round(innerHeight * 0.56);

  const pupils = svg('<svg class="wall-face" viewBox="0 0 300 220" aria-hidden="true"><g class="look"><g class="lid"><rect x="70" y="20" width="42" height="98" rx="21"/><rect x="188" y="20" width="42" height="98" rx="21"/></g><path class="lips" d="M106 190a44 40 0 0 1 88 0q0 10-10 10h-68q-10 0-10-10z"/></g></svg>');
  const holes = h('div', { class: 'holes' }, h('i', {}), h('i', {})), wall = h('div', { class: 'wall' }, pupils, holes);
  const rope = svg('<svg class="rope" aria-hidden="true"><path/></svg>'), line = rope.firstElementChild;
  const plug = h('button', { type: 'button', class: 'big-plug', 'aria-label': 'Plug in to finish' }, svg(`<svg viewBox="0 0 ${PLUG.w} ${PLUG.h}"><rect x="0" y="40" width="30" height="24" rx="7"/><rect x="20" y="4" width="${PLUG.tipX - 20}" height="96" rx="28"/><rect class="pin" x="${PLUG.tipX - 6}" y="24" width="50" height="13" rx="4"/><rect class="pin" x="${PLUG.tipX - 6}" y="67" width="50" height="13" rx="4"/></svg>`));
  // A card only advances from its own step, and ignores the second half of a double click: it stays on
  // screen while it fades, and impatient clicks must not skip a question.
  const next = (label, from) => h('button', { type: 'button', class: 'pill solid large', on: { click: (e) => { if (step === from && e.detail < 2) turn(from + 1); } } }, label);
  const cards = [
    h('div', { class: 'card' }, h('h1', { class: 'huge' }, 'socket.'), h('p', {}, 'A small browser. It loads the page, then gets out of your way.'), next('Set it up', 0)),
    h('div', { class: 'card' }, h('h1', {}, 'Who do you ask?'), h('div', { class: 'engines large', role: 'radiogroup', 'aria-label': 'Search engine' }, ENGINES.map((e) => h('button', { type: 'button', role: 'radio', 'aria-checked': e.id === app.store.state.settings.engine, on: { click: (ev) => { app.store.setSetting('engine', e.id); ev.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', b === ev.currentTarget)); } } }, e.name, h('i', {})))), next('Next', 1)),
    h('div', { class: 'card last' }, h('h1', {}, 'Now plug it in.'), h('p', {}, 'Drag the plug into the wall.')),
  ];
  const el = h('section', { class: 'setup', 'aria-label': 'Set up Socket' }, h('div', { class: 'setup-drag' }), wall, h('div', { class: 'cards' }, cards), rope, plug, h('button', { type: 'button', class: 'skip', on: { click: () => finish(true) } }, 'Skip'));
  document.body.append(el);

  const springs = cards.map((c, i) => { const s = new Spring({ x: i ? 90 : 0, o: i ? 0 : 1 }, ({ x, o }) => { c.style.transform = `translateX(${x}px)`; c.style.opacity = o; c.style.visibility = o < 0.02 ? 'hidden' : 'visible'; }, FEEL.soft); s.set({}); return s; });
  function turn(to) {
    if (to >= cards.length) return; const dir = Math.sign(to - step); springs[step].to({ x: -90 * dir, o: 0 }, FEEL.snap); step = to; springs[to].set({ x: 90 * dir, o: 0 }); springs[to].to({ x: 0, o: 1 });
    if (step === 2) { pos.set({ x: -PLUG.w - 60, y: home().y }); el.classList.add('plugging'); pos.to(home(), { k: 120, c: 15 }); setTimeout(() => plug.focus({ preventScroll: true }), 50); } else cards[step].querySelector('button')?.focus({ preventScroll: true });
  }

  /* ---------- plug and cord ---------- */
  const home = () => ({ x: Math.max(70, wallX() * 0.34), y: slotY() + 24 });
  const goal = () => ({ x: wallX() - PLUG.tipX, y: slotY() - PLUG.h / 2 });
  const near = () => Math.hypot(pos.x.x - goal().x, pos.x.y - goal().y) < 130;
  let tilt = 0;
  const pos = new Spring({ x: -400, y: 300 }, () => {}, FEEL.soft);
  const N = 26, pts = Array.from({ length: N }, () => ({ x: -40, y: innerHeight * 0.9, px: -40, py: innerHeight * 0.9 }));
  let then = performance.now();
  function tick(now) {
    if (!el.isConnected) return; raf = requestAnimationFrame(tick);
    const steps = clamp(Math.round((now - then) / 8.3), 1, 5); then = now;
    if (step !== 2) return;
    const want = near() || plugged ? 0 : clamp(pos.v.x * 0.006 + (pos.x.y - home().y) * 0.02, -16, 16); tilt += (want - tilt) * 0.18;
    const a = (tilt * Math.PI) / 180, cx = pos.x.x + PLUG.w / 2, cy = pos.x.y + PLUG.h / 2, ex = cx - (PLUG.w / 2 - 6) * Math.cos(a), ey = cy - (PLUG.w / 2 - 6) * Math.sin(a);
    const anchor = { x: -30, y: innerHeight - 70 }, seg = Math.max(innerWidth * 0.86, 700) / N;
    for (let s = 0; s < steps; s++) {
      for (const p of pts) { const vx = (p.x - p.px) * 0.985, vy = (p.y - p.py) * 0.985; p.px = p.x; p.py = p.y; p.x += vx; p.y += vy + 0.32; const floor = innerHeight - 16; if (p.y > floor) { p.y = floor; p.px = p.x - vx * 0.6; } }
      for (let k = 0; k < 14; k++) {
        pts[0].x = anchor.x; pts[0].y = anchor.y; const t = pts[N - 1], u = pts[N - 2]; t.x = ex; t.y = ey; u.x = ex - seg * 0.8 * Math.cos(a); u.y = ey - seg * 0.8 * Math.sin(a);
        for (let i = 1; i < N; i++) { const p = pts[i - 1], q = pts[i], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, f = ((d - seg) / d) * 0.5; p.x += dx * f; p.y += dy * f; q.x -= dx * f; q.y -= dy * f; }
      }
    }
    pts[N - 1].x = ex; pts[N - 1].y = ey;
    let d = `M${pts[0].x} ${pts[0].y}`; for (let i = 1; i < N - 1; i++) d += `Q${pts[i].x} ${pts[i].y} ${(pts[i].x + pts[i + 1].x) / 2} ${(pts[i].y + pts[i + 1].y) / 2}`;
    line.setAttribute('d', `${d}L${ex} ${ey}`); plug.style.transform = `translate(${pos.x.x}px,${pos.x.y}px) rotate(${tilt}deg)`;
  }
  raf = requestAnimationFrame(tick);
  let grabAt = null;
  drag(plug, { slop: 3, down: () => !plugged, start() { pos.halt(); grabAt = { ...pos.x }; el.classList.add('grabbing'); },
    move(g) { pos.set({ x: Math.min(grabAt.x + g.dx, goal().x + 4), y: grabAt.y + g.dy }); pos.v.x = g.vx; wall.classList.toggle('near', near()); },
    end(g) { el.classList.remove('grabbing'); if (near() && !g.cancelled) plugIn(); else { wall.classList.remove('near'); pos.v.x = g.vx; pos.v.y = g.vy; pos.to(home(), { k: 130, c: 13 }); } } });
  plug.addEventListener('click', () => plugIn());

  /* ---------- the wall looks at you, half asleep ---------- */
  const look = pupils.querySelector('.look'), gaze = new Spring({ x: 0, y: 0 }, ({ x, y }) => { look.style.transform = `translate(${x}px,${y}px)`; }, FEEL.heavy);
  el.addEventListener('pointermove', (e) => { const b = pupils.getBoundingClientRect(); gaze.to({ x: clamp((e.clientX - b.left - b.width / 2) / 60, -14, 14), y: clamp((e.clientY - b.top - b.height / 2) / 50, -10, 10) }); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(true); if (e.key === 'ArrowRight' && step < 2) turn(step + 1); if (e.key === 'ArrowLeft' && step > 0) turn(step - 1); });

  async function plugIn() {
    if (plugged) return; plugged = true; el.classList.add('grabbing'); const g = goal();
    await pos.to({ x: g.x - 58, y: g.y }, FEEL.snap); wall.classList.add('near'); await wait(calm() ? 0 : 60);
    await pos.to({ x: g.x, y: g.y }, { k: 1500, c: 62 });
    app.host.haptic('success'); wall.classList.remove('near'); wall.classList.add('awake');
    new Spring({ x: 0 }, ({ x }) => { el.style.transform = `translateX(${x}px)`; }, { k: 900, c: 16 }).kick({ x: 420 });
    cards[2].querySelector('h1').textContent = 'There we go.'; cards[2].querySelector('p').textContent = '';
    await wait(calm() ? 200 : 820); finish();
  }
  function finish(skipped) {
    if (over) return; over = true; app.store.setSetting('setupDone', true);
    const done = () => { cancelAnimationFrame(raf); el.remove(); app.settingUp = false; app.stage.release('setup'); app.render(); setTimeout(() => app.stage.burst(app.currentId()), 60); };
    if (calm()) return done();
    // White floods out of the wall, then opens onto the start page.
    const at = `${wallX()}px ${slotY()}px`, flood = h('div', { class: 'flood' }); el.append(flood);
    const flow = skipped ? Promise.resolve() : flood.animate([{ clipPath: `circle(0px at ${at})` }, { clipPath: `circle(140vmax at ${at})` }], { duration: 420, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'both' }).finished;
    if (skipped) flood.remove();
    flow.then(() => el.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: 420, easing: 'cubic-bezier(.65,0,.25,1)', fill: 'forwards' }).finished).then(done, done);
  }
  cards[0].querySelector('button').focus({ preventScroll: true });
}
