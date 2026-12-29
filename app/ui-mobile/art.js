// The socket face, the dot field, and 1-bit pictures drawn in code.
import { RM } from './motion.js';

export const MARK = '<svg class="face" viewBox="0 0 100 100" aria-hidden="true"><path fill-rule="evenodd" d="M32 2h36c20 0 30 10 30 30v36c0 20-10 30-30 30H32C12 98 2 88 2 68V32C2 12 12 2 32 2zm1 11c-14 0-20 6-20 20v34c0 14 6 20 20 20h34c14 0 20-6 20-20V33c0-14-6-20-20-20z"/><rect class="eye" x="30" y="30" width="11" height="25" rx="5.5"/><rect class="eye" x="59" y="30" width="11" height="25" rx="5.5"/><path d="M38 75a12 11 0 0 1 24 0q0 3-3 3H41q-3 0-3-3z"/></svg>';

const BAYER = (() => {
  let m = [[0]];
  for (let k = 0; k < 3; k++) {
    const n = m.length, o = Array.from({ length: n * 2 }, () => Array(n * 2));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = 4 * m[y][x]; o[y][x] = v; o[y][x + n] = v + 2; o[y + n][x] = v + 3; o[y + n][x + n] = v + 1; }
    m = o;
  }
  return m;
})();
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
const fbm = (x, y) => noise(x, y) * .55 + noise(x * 2.1, y * 2.1) * .3 + noise(x * 4.3, y * 4.3) * .15;
// s and p are 0..1 and belong to the site, so every address keeps its own picture.
const SHADERS = [
  (x, y, s, p) => { // moon
    const dx = x - (.3 + s * .4), dy = (y - (.36 + p * .28)) * .82, r = .22 + p * .13, d = Math.hypot(dx, dy);
    if (d > r) return hash(Math.floor(x * 190), Math.floor(y * 150)) > .994 ? 1 : .03 + .12 * Math.max(0, 1 - (d - r) * 7);
    const z = Math.sqrt(r * r - d * d), lit = Math.max(0, (dx * (s < .5 ? .75 : -.75) - dy * .35 + z * .5) / r);
    return lit * (.45 + fbm(dx * 14 + 4 + s * 9, dy * 14 + 9) * .95);
  },
  (x, y, s, p) => { // dunes
    const sun = Math.hypot(x - (.2 + s * .6), (y - (.2 + p * .12)) * .8);
    let v = sun < .1 ? 1 : .02 + y * .42 + Math.max(0, .2 - sun);
    [[.52, .07, 5, .5], [.64, .09, 3.4, .28], [.8, .08, 4.6, .1]].forEach(([base, amp, f, tone], i) => {
      const a = x * f + i * 2.3 + s * 6, ridge = base + Math.sin(a) * amp + fbm(x * 5 + i * 7, i + p * 5) * .06;
      if (y > ridge) v = tone + Math.max(0, .45 - (y - ridge) * 3.4) * (Math.cos(a) > 0 ? 1 : .35);
    });
    return v;
  },
  (x, y, s, p) => { // two stations
    const a = Math.hypot(x - (.1 + s * .3), (y - .55) * .8), b = Math.hypot(x - (.65 + p * .25), (y - .4) * .8), k = 34 + s * 26;
    return .46 + .3 * Math.sin(a * k) + .3 * Math.sin(b * k) - .3 * Math.min(a, b);
  },
  (x, y, s, p) => { // blobs
    let f = 0;
    [[.3 + s * .1, .42, .17], [.62, .5 + p * .12, .21], [.7 - s * .2, .27, .1]].forEach(([cx, cy, r]) => { f += r * r / ((x - cx) ** 2 + ((y - cy) * .8) ** 2 + .0001); });
    return f > 1.7 ? Math.min(1, .25 + (f - 1.7) * .22 + (.6 - y) * .7) : .05 + fbm(x * 9, y * 9) * .14;
  },
];

const cache = new Map();
/** A made-up picture for a site we have no picture of. */
export function art(seed) {
  if (cache.has(seed)) return cache.get(seed);
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = (h ^ (h >>> 13)) >>> 0;
  const shade = SHADERS[h % 4], s = ((h >>> 4) % 97) / 96, p = ((h >>> 12) % 89) / 88;
  const c = document.createElement('canvas'), w = c.width = 170, hh = c.height = 140, g = c.getContext('2d'), im = g.createImageData(w, hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const v = shade(x / w, y / hh, s, p) > (BAYER[y % 8][x % 8] + .5) / 64 ? 238 : 8, i = (y * w + x) * 4;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const url = c.toDataURL();
  cache.set(seed, url);
  return url;
}

/** The top of a real page, reduced to black and white dots. */
export async function dither(src, w = 190, h = 296) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, w * (img.naturalHeight || h) / (img.naturalWidth || w));
  const im = g.getImageData(0, 0, w, h), d = im.data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = (d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114) / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const near = (lum[x ? i - 1 : i] + lum[x < w - 1 ? i + 1 : i] + lum[y ? i - w : i] + lum[y < h - 1 ? i + w : i]) / 4;
    const v = lum[i] + (lum[i] - near) * 1.4; // sharpen, so text survives
    const on = (v - .5) * 1.15 + .5 > (BAYER[y % 8][x % 8] + .5) / 64 ? 238 : 8;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = on; d[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c.toDataURL();
}

const PATHS = [...new DOMParser().parseFromString(MARK, 'text/html').querySelectorAll('path')].map((p) => new Path2D(p.getAttribute('d')));

/** The mark made of dots that run from your finger. */
export class Field {
  constructor(cv) {
    this.cv = cv; cv.field = this; this.g = cv.getContext('2d'); this.ptr = null; this.last = 0; this.idle = 0; this.blinked = false;
    this.size();
    cv.addEventListener('pointermove', (e) => this.point(e));
    cv.addEventListener('pointerdown', (e) => this.point(e));
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((t) => cv.addEventListener(t, () => { this.ptr = null; }));
    requestAnimationFrame((t) => this.tick(t));
  }
  point(e) { const r = this.cv.getBoundingClientRect(); this.ptr = { x: (e.clientX - r.left) * this.w / r.width, y: (e.clientY - r.top) * this.h / r.height }; this.idle = 0; }
  size() {
    const w = this.w = this.cv.clientWidth || 394, h = this.h = this.cv.clientHeight || 322, d = Math.min(2.5, devicePixelRatio);
    this.cv.width = w * d; this.cv.height = h * d; this.g.setTransform(d, 0, 0, d, 0, 0);
    const S = Math.min(w, h) * .7, ox = (w - S) / 2, oy = (h - S) / 2, k = S / 100, step = 8.6;
    const mg = document.createElement('canvas').getContext('2d');
    this.dots = []; this.idle = 0;
    const add = (x, y, eye) => this.dots.push({ tx: x, ty: y, eye, x: w / 2 + (Math.random() - .5) * w * 1.6, y: h / 2 + (Math.random() - .5) * h * 1.6, vx: 0, vy: 0, r: 2.9 });
    for (let y = step / 2; y < S; y += step) for (let x = step / 2; x < S; x += step) {
      const u = x / k, v = y / k, eye = v > 30 && v < 55 && ((u > 30 && u < 41) || (u > 59 && u < 70));
      if (eye || mg.isPointInPath(PATHS[0], u, v, 'evenodd') || mg.isPointInPath(PATHS[1], u, v)) add(ox + x, oy + y, eye ? oy + 42.5 * k : 0);
    }
    this.grid = [];
    for (let y = 12; y < h; y += 24) for (let x = (w % 24) / 2 + 12; x < w; x += 24) this.grid.push({ x, y });
  }
  burst() {
    this.idle = 0;
    this.dots.forEach((d) => { const a = Math.atan2(d.y - this.h / 2, d.x - this.w / 2), f = 9 + Math.random() * 16; d.vx += Math.cos(a) * f; d.vy += Math.sin(a) * f; });
  }
  tick(now) {
    if (!this.cv.isConnected) return;
    requestAnimationFrame((t) => this.tick(t));
    const blink = !RM && now % 5200 < 140;
    if (blink !== this.blinked) { this.blinked = blink; this.idle = 0; }
    if (this.idle > 40 && !this.ptr) { this.last = now; return; } // settled: nothing to redraw
    const steps = Math.min(3, Math.max(0, Math.round((now - (this.last || now - 16.7)) / 16.7)));
    if (!steps) return; // 120 Hz screens run the same physics
    this.last = now;
    const { ptr } = this;
    let energy = 0;
    for (let s = 0; s < steps; s++) for (const d of this.dots) {
      const ty = blink && d.eye ? d.eye : d.ty;
      d.vx += (d.tx - d.x) * .045; d.vy += (ty - d.y) * .045;
      if (ptr) {
        const dx = d.x - ptr.x, dy = d.y - ptr.y, q = Math.hypot(dx, dy) || 1;
        if (q < 78) { const f = (1 - q / 78) * 6.5; d.vx += dx / q * f; d.vy += dy / q * f; }
      }
      d.vx *= .82; d.vy *= .82; d.x += d.vx; d.y += d.vy;
      if (RM) { d.x = d.tx; d.y = d.ty; d.vx = d.vy = 0; }
      energy = Math.max(energy, Math.abs(d.vx) + Math.abs(d.vy));
    }
    this.idle = energy < .02 ? this.idle + 1 : 0;
    this.draw();
  }
  draw() {
    const { g, w, h, ptr } = this;
    g.clearRect(0, 0, w, h);
    g.fillStyle = getComputedStyle(this.cv).color;
    g.globalAlpha = .16; g.beginPath();
    for (const p of this.grid) {
      let r = 1.1;
      if (ptr) { const d = Math.hypot(p.x - ptr.x, p.y - ptr.y); if (d < 120) r += (1 - d / 120) * 5; }
      g.moveTo(p.x + r, p.y); g.arc(p.x, p.y, r, 0, 7);
    }
    g.fill();
    g.globalAlpha = 1; g.beginPath();
    for (const d of this.dots) {
      const r = Math.min(5.4, d.r + Math.hypot(d.vx, d.vy) * .18);
      g.moveTo(d.x + r, d.y); g.arc(d.x, d.y, r, 0, 7);
    }
    g.fill();
  }
}
