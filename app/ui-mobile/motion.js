// Springs and the one gesture recogniser everything on screen shares.
const media=matchMedia('(prefers-reduced-motion: reduce)');
export let RM=media.matches;
let manual=false;
export function reduce(on){manual=on; RM=on||media.matches;document.documentElement.classList.toggle('reduce',RM)}
media.addEventListener('change',()=>reduce(manual));

function springCurve(k, c) {
  let x = 0, v = 0, t = 0;
  const pts = [0], dt = 1 / 120;
  while (t < 2) {
    v += (k * (1 - x) - c * v) * dt; x += v * dt; t += dt;
    pts.push(+x.toFixed(4));
    if (Math.abs(1 - x) < .001 && Math.abs(v) < .02) break;
  }
  pts.push(1);
  return { easing: `linear(${pts.join(',')})`, duration: t * 1000 };
}
export const SNAP = springCurve(420, 34), SOFT = springCurve(260, 28), BOUNCE = springCurve(320, 22);

/** Sets the final style, then animates to it, so nothing is left held by the animation.
 *  Resolves false when something else took the element over. */
export function move(el, from, to, sp = SOFT, delay = 0) {
  Object.assign(el.style, to);
  const a = el.animate([from, to], { duration: RM ? 1 : sp.duration, easing: sp.easing, delay: RM ? 0 : delay, fill: 'backwards' });
  return a.finished.then(() => true, () => false);
}
export const stop = (...els) => els.forEach((e) => e.getAnimations().forEach((a) => a.cancel()));
export const frame = () => new Promise((r) => requestAnimationFrame(r));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function tween(ms, fn, ease = (t) => 1 - Math.pow(1 - t, 3)) {
  return new Promise((done) => {
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.max(0, Math.min(1, (now - t0) / (RM ? 1 : ms)));
      fn(ease(t), t);
      t < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
}

// A drag must not end in a click on whatever was under the finger.
let swallow = false;
export const swallowClick = () => { swallow = true; };
addEventListener('pointerdown', () => { swallow = false; }, true);
addEventListener('click', (e) => { if (swallow) { e.stopPropagation(); e.preventDefault(); swallow = false; } }, true);

export function gesture(el, { down, move: onMove, up, wants }) {
  let g = null;
  const mv = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const t = performance.now(), dt = Math.max(8, t - g.t);
    g.vx = (e.clientX - g.x) / dt; g.vy = (e.clientY - g.y) / dt;
    g.x = e.clientX; g.y = e.clientY; g.t = t; g.dx = g.x - g.x0; g.dy = g.y - g.y0;
    onMove(g, e);
    if (g?.claim) swallow = true;
  };
  const end = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const d = g; g = null;
    removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    if (performance.now() - d.t > 90) d.vx = d.vy = 0;
    d.cancelled = e.type === 'pointercancel';
    up(d, e);
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || g) return;
    const n = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: 0, dy: 0, vx: 0, vy: 0, t: performance.now(), target: e.target };
    if (down(n, e) === false) return;
    g = n;
    addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });
  el.addEventListener('touchmove', (e) => {
    if (!g || !e.cancelable) return;
    if (g.claim || wants?.(g, e.touches[0].clientX - g.x0, e.touches[0].clientY - g.y0)) e.preventDefault();
  }, { passive: false });
  el.addEventListener('dragstart', (e) => e.preventDefault());
}
