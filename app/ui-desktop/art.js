// 1-bit pictures: real page shots pushed through a Bayer matrix, and a drawn pattern when there is no shot yet.
import { FACE, MOUTH } from './dom.js';
import { calm } from './motion.js';

const BAYER = (() => {
  let m = [[0]];
  for (let k = 0; k < 3; k++) {
    const n = m.length, o = Array.from({ length: n * 2 }, () => Array(n * 2));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = 4 * m[y][x]; o[y][x] = v; o[y][x + n] = v + 2; o[y + n][x] = v + 3; o[y + n][x + n] = v + 1; }
    m = o;
  }
  return m;
})();

const W = 168, H = 96;
const canvas = (w = W, h = H) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function print(ctx, value) {
  const { width: W, height: H } = ctx.canvas, im = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, on = value(x, y) > (BAYER[y % 8][x % 8] + 0.5) / 64;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = on ? 240 : 8; im.data[i + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
}

/** Real page screenshot -> small dithered print. */
export async function ditherShot(src, w = W, h = H, zoom = 1.25) {
  const img = new Image(); img.src = src; await img.decode();
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }), k = Math.max(w / img.width, h / img.height) * zoom; // a crop from the top reads better than a tiny whole page
  g.imageSmoothingQuality = 'high'; g.drawImage(img, (w - img.width * k) * 0.25, 0, img.width * k, img.height * k);
  const d = g.getImageData(0, 0, w, h).data, lum = new Float32Array(w * h);
  let lo = 1, hi = 0;
  for (let i = 0; i < lum.length; i++) { const v = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255; lum[i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const span = Math.max(0.15, hi - lo);
  print(g, (x, y) => (lum[y * w + x] - lo) / span);
  return c.toDataURL();
}

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };
const cloud = (x, y) => smooth(x, y) * 0.6 + smooth(x * 2.1, y * 2.1) * 0.27 + smooth(x * 4.3, y * 4.3) * 0.13;
const SCENES = [
  (x, y, a, b) => { const dx = x - 0.3 - a * 0.4, dy = (y - 0.5) * 0.57, r = 0.2 + b * 0.05, d = Math.hypot(dx, dy); if (d > r) return hash(Math.floor(x * 168), Math.floor(y * 96)) > 0.992 ? 1 : 0.04; const z = Math.sqrt(r * r - d * d); return Math.max(0, (-dx * 0.75 - dy * 0.35 + z * 0.5) / r) * (0.45 + cloud(dx * 14 + 4 + a * 9, dy * 14 + 9) * 0.95); },
  (x, y, a, b) => 0.46 + 0.3 * Math.sin(Math.hypot(x - 0.2 - a * 0.2, (y - 0.5) * 0.57) * 52) + 0.3 * Math.sin(Math.hypot(x - 0.6 - b * 0.3, (y - 0.4) * 0.57) * 52) - 0.2 * x,
  (x, y, a, b) => { let v = 0.03 + y * 0.35 + (Math.hypot(x - 0.2 - a * 0.6, (y - 0.27) * 0.57) < 0.07 ? 1 : 0); for (let i = 0; i < 3; i++) { const ridge = 0.5 + i * 0.15 + Math.sin(x * (3 + b * 3 + i) + i * 2.3 + a * 6) * 0.08 + cloud(x * 5 + i * 7 + a * 20, i) * 0.06; if (y > ridge) v = 0.45 - i * 0.18 + Math.max(0, 0.45 - (y - ridge) * 3.4); } return v; },
  (x, y, a, b) => { let f = 0; for (const [cx, cy, r] of [[0.25 + a * 0.2, 0.42, 0.12], [0.6, 0.6, 0.15], [0.75 - b * 0.1, 0.25, 0.08]]) f += (r * r) / ((x - cx) ** 2 + ((y - cy) * 0.57) ** 2 + 0.0001); return f > 1.6 ? Math.min(1, 0.3 + (f - 1.6) * 0.22 + (0.6 - y) * 0.6) : 0.05 + cloud(x * 9 + a * 30, y * 6) * 0.16; },
];
const drawn = new Map();
export function pattern(seed) {
  if (drawn.has(seed)) return drawn.get(seed);
  let n = 7; for (const ch of seed) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  const a = (n % 97) / 97, b = ((n >>> 7) % 89) / 89, scene = SCENES[(n >>> 3) % SCENES.length], c = canvas();
  print(c.getContext('2d'), (x, y) => scene(x / W, y / H, a, b));
  const url = c.toDataURL(); drawn.set(seed, url); return url;
}

/* ---------- the dot field: a face, or the time, made of dots that run from the pointer ---------- */
const facePaths = [new Path2D(FACE), new Path2D(MOUTH)];
export class Field {
  constructor(cv, { place, clock = false } = {}) {
    this.cv = cv; this.g = cv.getContext('2d'); this.place = place; this.clock = clock; this.ptr = null; this.dots = []; this.grid = []; this.raf = 0;
    this.observer = new ResizeObserver(() => this.size()); this.observer.observe(cv);
    this.timer = setInterval(() => { if (!cv.isConnected) return this.destroy(); const now = this.stamp(); if (this.clock && now !== this.shown) this.aim(); this.blink(); }, 4600);
  }
  destroy() { this.observer.disconnect(); clearInterval(this.timer); cancelAnimationFrame(this.raf); this.raf = 0; this.dead = true; }
  stamp() { return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); }
  point(x, y) { const r = this.cv.getBoundingClientRect(); this.ptr = { x: x - r.left, y: y - r.top }; this.run(); }
  leave() { this.ptr = null; this.run(); }
  size() {
    const w = this.cv.clientWidth, h = this.cv.clientHeight; if (!w || !h) return;
    const d = Math.min(2, devicePixelRatio); this.w = w; this.h = h;
    this.cv.width = w * d; this.cv.height = h * d; this.g.setTransform(d, 0, 0, d, 0, 0);
    this.grid = []; const s = 28; for (let y = (h % s) / 2; y < h; y += s) for (let x = (w % s) / 2; x < w; x += s) this.grid.push(x, y);
    this.aim();
  }
  toggle() { this.clock = !this.clock; this.aim(); this.burst(9); }
  aim() {
    const { x: cx, y: cy, size } = this.place(this.w, this.h), spots = [];
    if (this.clock) {
      this.shown = this.stamp();
      const cw = Math.min(this.w * 0.82, size * 2.1), ch = cw * 0.4, m = document.createElement('canvas'); m.width = Math.ceil(cw); m.height = Math.ceil(ch);
      const g = m.getContext('2d', { willReadFrequently: true }); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `800 ${cw * 0.385}px "Bricolage Grotesque", "Segoe UI", sans-serif`; g.fillText(this.shown, cw / 2, ch * 0.54);
      const px = g.getImageData(0, 0, m.width, m.height).data, step = Math.max(7, cw / 76);
      for (let y = step / 2; y < ch; y += step) for (let x = step / 2; x < cw; x += step) if (px[(Math.floor(y) * m.width + Math.floor(x)) * 4 + 3] > 120) spots.push({ x: cx - cw / 2 + x, y: cy - ch / 2 + y, lid: 0 });
      this.dot = step * 0.36;
    } else {
      const k = size / 100, step = size / 34, g = document.createElement('canvas').getContext('2d');
      for (let y = step / 2; y < size; y += step) for (let x = step / 2; x < size; x += step) {
        const u = x / k, v = y / k, eye = v > 30 && v < 55 && ((u > 30 && u < 41) || (u > 59 && u < 70));
        if (eye || g.isPointInPath(facePaths[0], u, v, 'evenodd') || g.isPointInPath(facePaths[1], u, v)) spots.push({ x: cx - size / 2 + x, y: cy - size / 2 + y, lid: eye ? cy - size / 2 + 42.5 * k : 0 });
      }
      this.dot = step * 0.35;
    }
    const fresh = !this.dots.length, old = this.dots;
    this.dots = spots.map((s, i) => {
      const from = old.length ? old[Math.floor((i / spots.length) * old.length)] : { x: this.w / 2 + (Math.random() - 0.5) * this.w * 1.5, y: this.h / 2 + (Math.random() - 0.5) * this.h * 1.5 };
      return { tx: s.x, ty: s.y, lid: s.lid, x: from.x, y: from.y, vx: 0, vy: 0 };
    });
    if (fresh && this.arrived) this.arrived();
    this.run();
  }
  burst(power = 18) { for (const d of this.dots) { const a = Math.atan2(d.y - this.h / 2, d.x - this.w / 2), f = power * (0.4 + Math.random()); d.vx += Math.cos(a) * f; d.vy += Math.sin(a) * f; } this.run(); }
  blink() { if (this.clock || calm() || document.hidden) return; this.shut = performance.now() + 130; this.run(); }
  run() { if (!this.raf && !this.dead) { this.then = performance.now(); this.raf = requestAnimationFrame((t) => this.tick(t)); } }
  tick(now) {
    this.raf = 0;
    if (!this.cv.isConnected) return this.destroy();
    const { g, w, h, ptr, dot } = this, still = calm(), shut = this.shut > now;
    const steps = Math.min(4, Math.max(1, Math.round((now - this.then) / 16.7))); this.then = now;
    let moving = shut || !!ptr;
    g.clearRect(0, 0, w, h); g.fillStyle = getComputedStyle(this.cv).color;
    g.globalAlpha = 0.17; g.beginPath();
    for (let i = 0; i < this.grid.length; i += 2) {
      const x = this.grid[i], y = this.grid[i + 1]; let r = 1.15;
      if (ptr && !still) { const d = Math.hypot(x - ptr.x, y - ptr.y); if (d < 150) r += (1 - d / 150) * 5.5; }
      g.moveTo(x + r, y); g.arc(x, y, r, 0, 6.284);
    }
    g.fill(); g.globalAlpha = 1; g.beginPath();
    const reach = 96;
    for (const d of this.dots) {
      const ty = shut && d.lid ? d.lid : d.ty;
      if (still) { d.x = d.tx; d.y = d.ty; }
      else for (let s = 0; s < steps; s++) {
        d.vx += (d.tx - d.x) * 0.05; d.vy += (ty - d.y) * 0.05;
        if (ptr) { const dx = d.x - ptr.x, dy = d.y - ptr.y, q = Math.hypot(dx, dy) || 1; if (q < reach) { const f = (1 - q / reach) * 6.5; d.vx += (dx / q) * f; d.vy += (dy / q) * f; } }
        d.vx *= 0.81; d.vy *= 0.81; d.x += d.vx; d.y += d.vy;
      }
      const speed = Math.abs(d.vx) + Math.abs(d.vy);
      if (speed > 0.03 || Math.abs(d.tx - d.x) > 0.3) moving = !still || moving;
      const r = Math.min(dot * 1.8, dot + speed * 0.14); g.moveTo(d.x + r, d.y); g.arc(d.x, d.y, r, 0, 6.284);
    }
    g.fill();
    if (moving) this.raf = requestAnimationFrame((t) => this.tick(t));
  }
}
