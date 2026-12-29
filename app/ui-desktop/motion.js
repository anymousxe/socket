// Springs you can grab mid-flight, and one drag helper. Everything that moves goes through here.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const calm = () => reduced.matches || document.documentElement.classList.contains('reduce');

const running = new Set();
let raf = 0, last = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const s of [...running]) s.step(dt);
  raf = running.size ? requestAnimationFrame(frame) : 0;
}

export const FEEL = {
  snap: { k: 620, c: 44 },
  soft: { k: 300, c: 30 },
  bounce: { k: 420, c: 24 },
  heavy: { k: 190, c: 25 },
};

/** A set of named values chasing their targets. Retargeting keeps the velocity. */
export class Spring {
  constructor(values, draw, feel = FEEL.soft) {
    this.x = { ...values }; this.goal = { ...values }; this.v = {};
    for (const key in values) this.v[key] = 0;
    this.draw = draw; this.feel = feel; this.waiting = [];
  }
  set(values) { Object.assign(this.x, values); Object.assign(this.goal, values); for (const k in values) this.v[k] = 0; this.draw(this.x); return this; }
  /** Moves towards the target. Resolves true at rest, false if something else took over. */
  to(values, feel) {
    if (feel) this.feel = feel;
    Object.assign(this.goal, values);
    this.interrupt();
    if (calm()) { this.set(values); return Promise.resolve(true); }
    if (!running.has(this)) { running.add(this); if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    return new Promise((done) => this.waiting.push(done));
  }
  kick(velocities) { if (calm()) return; for (const k in velocities) this.v[k] += velocities[k]; this.to({}); }
  interrupt() { const w = this.waiting; this.waiting = []; w.forEach((f) => f(false)); }
  halt() { running.delete(this); this.interrupt(); for (const k in this.v) this.v[k] = 0; Object.assign(this.goal, this.x); }
  step(dt) {
    const { k, c } = this.feel, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    let still = true;
    for (const key in this.x) {
      let x = this.x[key], v = this.v[key];
      const g = this.goal[key], size = Math.max(1, Math.abs(g - x));
      for (let i = 0; i < n; i++) { v += (k * (g - x) - c * v) * h; x += v * h; }
      const fine = Math.abs(g) <= 2 && size <= 2 ? 0.002 : 0.08;
      if (Math.abs(g - x) < fine && Math.abs(v) < fine * 20) { x = g; v = 0; } else still = false;
      this.x[key] = x; this.v[key] = v;
    }
    if (still) running.delete(this);
    this.draw(this.x);
    if (still) { const w = this.waiting; this.waiting = []; w.forEach((f) => f(true)); }
  }
}

/** Pointer drag with velocity. `start` runs once the pointer has really moved. A drag never becomes a click. */
export function drag(el, { slop = 5, down, start, move, end }) {
  el.addEventListener('dragstart', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || down?.(e) === false) return;
    const g = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: 0, dy: 0, vx: 0, vy: 0, t: e.timeStamp, on: slop === 0, event: e };
    if (g.on) { el.setPointerCapture(e.pointerId); start?.(g); }
    const onMove = (m) => {
      if (m.pointerId !== e.pointerId) return;
      const dt = Math.max(1, m.timeStamp - g.t);
      g.vx = g.vx * 0.4 + ((m.clientX - g.x) / dt) * 600; g.vy = g.vy * 0.4 + ((m.clientY - g.y) / dt) * 600;
      g.x = m.clientX; g.y = m.clientY; g.dx = g.x - g.x0; g.dy = g.y - g.y0; g.t = m.timeStamp; g.event = m;
      if (!g.on) {
        if (Math.hypot(g.dx, g.dy) < slop) return;
        g.on = true; el.setPointerCapture(e.pointerId); start?.(g);
      }
      move?.(g);
    };
    const onEnd = (u) => {
      if (u.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', onMove); removeEventListener('pointerup', onEnd); removeEventListener('pointercancel', onEnd);
      if (!g.on) return;
      if (u.timeStamp - g.t > 90) g.vx = g.vy = 0;
      g.cancelled = u.type === 'pointercancel';
      if (!g.cancelled) {
        const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
        addEventListener('click', eat, { capture: true, once: true });
        setTimeout(() => removeEventListener('click', eat, { capture: true }), 0);
      }
      end?.(g);
    };
    addEventListener('pointermove', onMove); addEventListener('pointerup', onEnd); addEventListener('pointercancel', onEnd);
  });
}

export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
