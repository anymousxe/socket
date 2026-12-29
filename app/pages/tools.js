// Page tools: restyle a site, unlock copying, drive videos, find, highlight, brake endless scrolling.
// Same rules as index.js: page functions are serialised, so they use only their arguments and the
// helpers named in their build() call.
import { build, css, make, makeLayer, socketFace, fitViewport, lockScroll, fusePage } from './index.js';

/** One shared, page-visible record of what Socket has switched on in this page. */
function toolbox() {
  const key = Symbol.for('socket.tools');
  if (!window[key]) Object.defineProperty(window, key, { value: {}, configurable: true });
  return window[key];
}

/** A stylesheet that page security policies do not block. Empty text removes it. */
function setSheet(name, text) {
  const box = toolbox();
  const sheets = box.sheets ??= {};
  let sheet = sheets[name];
  if (!text) {
    if (sheet) document.adoptedStyleSheets = [...document.adoptedStyleSheets].filter((s) => s !== sheet);
    delete sheets[name];
    return;
  }
  sheet ??= sheets[name] = new CSSStyleSheet();
  sheet.replaceSync(text);
  if (![...document.adoptedStyleSheets].includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

// ───────────────────────── rewire: a site's look ─────────────────────────

/** Lightness 0..1 of what the page paints behind everything; unpainted pages are white. */
function pageLightness() {
  for (const node of [document.body, document.documentElement]) {
    const parts = node && getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number);
    if (parts?.length >= 3 && (parts[3] ?? 1) > .5) return (.299 * parts[0] + .587 * parts[1] + .114 * parts[2]) / 255;
  }
  return getComputedStyle(document.documentElement).colorScheme === 'dark' ? 0 : 1;
}

function siteStylePage(options) {
  const box = toolbox();
  const paint = () => {
    // Look at the page's own colours, not at ours.
    setSheet('style', '');
    const rules = [];
    if (options.dark && pageLightness() > .4) {
      rules.push(
        'html{filter:invert(.93) hue-rotate(180deg) !important;background:#fff !important}',
        'img,video,canvas,picture,iframe,embed,object,svg image,[style*="background-image"]:not(html):not(body){filter:invert(1) hue-rotate(180deg) !important}',
        'picture img,[style*="background-image"] img,[style*="background-image"] video{filter:none !important}',
        ':fullscreen{filter:none !important}',
      );
    }
    if (options.size !== 100) rules.push(`body{zoom:${options.size / 100} !important}`);
    const fonts = {
      sans: 'system-ui,-apple-system,"Segoe UI",sans-serif', serif: 'ui-serif,Georgia,serif', mono: 'ui-monospace,Menlo,Consolas,monospace',
    };
    if (fonts[options.font]) {
      // Icon fonts turn into gibberish in any other font.
      rules.push(`body,body :not(i):not(svg):not(svg *):not(code):not(pre):not(kbd):not([class*="icon" i]):not([class*="material" i]):not([class*="fa-"]){font-family:${fonts[options.font]} !important}`);
    }
    if (options.css) rules.push(options.css);
    setSheet('style', rules.join('\n'));
    return rules.length > 0;
  };
  clearTimeout(box.repaint);
  const active = paint();
  // Pages often get their real background a moment after they start.
  if (options.dark) {
    const again = () => { box.repaint = setTimeout(paint, 120); };
    if (document.readyState === 'complete') again(); else addEventListener('load', again, { once: true });
  }
  return { active };
}

// ───────────────────────── unlock copying ─────────────────────────

function unlockPage(on) {
  const box = toolbox();
  box.unlock?.();
  box.unlock = null;
  setSheet('unlock', on ? '*:not(button):not([role=button]){-webkit-user-select:text !important;user-select:text !important;-webkit-touch-callout:default !important}' : '');
  if (!on) return { active: false };
  const free = (e) => e.stopImmediatePropagation();
  // Editors handle their own paste, so only plain fields are freed.
  const freePaste = (e) => { if (e.target?.matches?.('input, textarea')) e.stopImmediatePropagation(); };
  const types = ['copy', 'cut', 'contextmenu', 'selectstart', 'dragstart'];
  for (const type of types) window.addEventListener(type, free, true);
  window.addEventListener('paste', freePaste, true);
  box.unlock = () => {
    for (const type of types) window.removeEventListener(type, free, true);
    window.removeEventListener('paste', freePaste, true);
  };
  return { active: true };
}

// ───────────────────────── video ─────────────────────────

/** The video someone is most likely watching: playing first, then the largest. */
function mainVideo() {
  const found = [];
  const search = (root) => {
    found.push(...root.querySelectorAll('video'));
    for (const node of root.querySelectorAll('*')) if (node.shadowRoot) search(node.shadowRoot);
    for (const frame of root.querySelectorAll('iframe')) {
      try { if (frame.contentDocument) search(frame.contentDocument); } catch { /* another site's frame */ }
    }
  };
  search(document);
  const area = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
  return found.filter((v) => v.readyState > 0 || v.currentSrc).sort((a, b) => (a.paused - b.paused) || area(b) - area(a))[0] ?? null;
}

function videoPage(change) {
  const video = mainVideo();
  if (!video) return { found: false, speed: 1, loop: false, muted: false, time: 0, duration: 0 };
  const box = toolbox();
  if (change.speed != null) {
    box.speed?.();
    const speed = change.speed;
    video.playbackRate = video.defaultPlaybackRate = speed;
    if ('preservesPitch' in video) video.preservesPitch = true;
    // Players like to put the speed back when a new clip starts.
    const hold = () => { if (video.playbackRate !== speed) video.playbackRate = speed; };
    if (speed !== 1) video.addEventListener('ratechange', hold);
    video.addEventListener('loadeddata', hold);
    box.speed = () => { video.removeEventListener('ratechange', hold); video.removeEventListener('loadeddata', hold); };
  }
  if (change.loop != null) video.loop = change.loop;
  if (change.mute != null) video.muted = change.mute;
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  if (change.seek != null) video.currentTime = Math.max(0, duration ? Math.min(duration, video.currentTime + change.seek) : video.currentTime + change.seek);
  return { found: true, speed: video.playbackRate, loop: video.loop, muted: video.muted, time: video.currentTime, duration };
}

// ───────────────────────── text on the page ─────────────────────────

/** All readable text as one string, with the way back to the text nodes. */
function readText() {
  const nodes = [], starts = [];
  let text = '', block = null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!node.data || !parent || parent.closest('script,style,noscript,template,textarea,select,socket-layer')) return NodeFilter.FILTER_REJECT;
      return !parent.checkVisibility || parent.checkVisibility({ visibilityProperty: true }) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  for (let node = walker.nextNode(); node && text.length < 2e6; node = walker.nextNode()) {
    let owner = node.parentElement;
    while (owner !== document.body && getComputedStyle(owner).display.startsWith('inline')) owner = owner.parentElement ?? document.body;
    // Words in different blocks are not one phrase.
    if (block && owner !== block) text += '\n';
    block = owner;
    nodes.push(node); starts.push(text.length);
    text += node.data.replace(/\s/g, ' ');
  }
  return { nodes, starts, text };
}

function rangeAt(page, from, to) {
  const place = (at) => {
    let low = 0, high = page.starts.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (page.starts[mid] <= at) low = mid; else high = mid - 1; }
    return [page.nodes[low], Math.min(page.nodes[low].length, at - page.starts[low])];
  };
  const range = document.createRange();
  const [last, offset] = place(to - 1);
  range.setStart(...place(from));
  range.setEnd(last, Math.min(last.length, offset + 1));
  return range;
}

/** Lower case with every character kept in its place. */
function fold(text) {
  const low = text.toLowerCase();
  return low.length === text.length ? low : [...text].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('');
}

function paintRanges(name, ranges, style) {
  if (!window.CSS?.highlights) return false;
  if (!ranges.length) { CSS.highlights.delete(name); setSheet(name, ''); return true; }
  CSS.highlights.set(name, new Highlight(...ranges));
  setSheet(name, `::highlight(${name}){${style}}`);
  return true;
}

function findPage(query, step) {
  const box = toolbox();
  const paint = () => {
    const { ranges, index } = box.find;
    paintRanges('socket-find', ranges.filter((_, i) => i !== index), 'background-color:#d6d6d6;color:#000');
    const now = ranges[index];
    if (!paintRanges('socket-find-now', now ? [now] : [], 'background-color:#000;color:#fff') && now) {
      const picked = getSelection(); picked.removeAllRanges(); picked.addRange(now);
    }
    const rect = now?.getBoundingClientRect();
    if (rect && (rect.top < 80 || rect.bottom > innerHeight - 160)) {
      now.startContainer.parentElement.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    return { count: ranges.length, index };
  };
  const wanted = fold(query.replace(/\s/g, ' '));
  if (step === 'clear' || !wanted.trim() || !document.body) {
    box.find = { ranges: [], index: -1 };
    return paint();
  }
  if (step === 'first' || box.find?.query !== wanted) {
    const page = readText(), text = fold(page.text), ranges = [];
    for (let at = text.indexOf(wanted); at >= 0 && ranges.length < 2000; at = text.indexOf(wanted, at + wanted.length)) ranges.push(rangeAt(page, at, at + wanted.length));
    // Start from what is on screen, not from the top of a long page.
    const here = ranges.findIndex((r) => r.getBoundingClientRect().bottom > 0);
    box.find = { query: wanted, ranges, index: ranges.length ? Math.max(0, here) : -1 };
  } else if (box.find.ranges.length) {
    const { ranges, index } = box.find;
    box.find.index = (index + (step === 'prev' ? -1 : 1) + ranges.length) % ranges.length;
  }
  return paint();
}

function highlightPage() {
  const picked = getSelection();
  if (!picked?.rangeCount || picked.isCollapsed || !document.body) return { mark: null };
  const chosen = picked.getRangeAt(0), page = readText();
  let from = -1, to = -1;
  page.nodes.forEach((node, i) => {
    if (!chosen.intersectsNode(node)) return;
    const start = node === chosen.startContainer ? chosen.startOffset : 0;
    const end = node === chosen.endContainer ? chosen.endOffset : node.length;
    if (end <= start) return;
    if (from < 0) from = page.starts[i] + start;
    to = page.starts[i] + end;
  });
  if (from < 0) return { mark: null };
  while (from < to && /\s/.test(page.text[from])) from++;
  while (to > from && /\s/.test(page.text[to - 1])) to--;
  to = Math.min(to, from + 1000);
  if (to === from) return { mark: null };
  const box = toolbox();
  (box.marks ??= []).push(rangeAt(page, from, to));
  paintRanges('socket-mark', box.marks, 'background-color:#000;color:#fff');
  picked.removeAllRanges();
  return { mark: { text: page.text.slice(from, to), before: page.text.slice(Math.max(0, from - 40), from), after: page.text.slice(to, to + 40) } };
}

/** How many characters agree, counted outward from the mark. */
function agreement(a, b, backwards) {
  let same = 0;
  while (same < a.length && same < b.length && (backwards ? a.at(-1 - same) === b.at(-1 - same) : a[same] === b[same])) same++;
  return same;
}

function showHighlightsPage(marks) {
  const box = toolbox();
  box.marks = [];
  if (document.body && marks.length) {
    const page = readText();
    for (const mark of marks) {
      // The same words can appear many times; the text around them tells which one was meant.
      let best = -1, score = -1;
      for (let at = page.text.indexOf(mark.text), tries = 0; at >= 0 && tries < 500; at = page.text.indexOf(mark.text, at + 1), tries++) {
        const end = at + mark.text.length;
        const fits = agreement(mark.before, page.text.slice(Math.max(0, at - 40), at), true) + agreement(mark.after, page.text.slice(end, end + 40), false);
        if (fits > score) { score = fits; best = at; }
      }
      if (best >= 0) box.marks.push(rangeAt(page, best, best + mark.text.length));
    }
  }
  paintRanges('socket-mark', box.marks, 'background-color:#000;color:#fff');
  return { shown: box.marks.length };
}

// ───────────────────────── scroll brake ─────────────────────────

function scrollBrakePage(screens, hostname) {
  const box = toolbox();
  box.brake?.();
  box.brake = null;
  if (!(screens > 0)) return 'off';
  return new Promise((resolve) => {
    const last = new WeakMap();
    let travelled = 0;
    const onScroll = (e) => {
      const node = e.target === document ? document.scrollingElement : e.target;
      if (!node || node.clientHeight < innerHeight / 2) return; // small boxes and carousels
      const before = last.get(node);
      last.set(node, node.scrollTop);
      // Only going down counts, and a jump to an anchor is not scrolling.
      const by = before == null ? 0 : node.scrollTop - before;
      if (by > 0 && by < innerHeight * 2) travelled += by;
      if (travelled < screens * innerHeight) return;
      stop();
      box.brake = null;
      resolve(fusePage(hostname, 1, {
        title: 'That’s the floor.', line: `You scrolled ${screens} screens of ${hostname}.`, more: `${screens} more screens`,
      }));
    };
    const stop = () => document.removeEventListener('scroll', onScroll, true);
    box.brake = () => { stop(); resolve('off'); };
    last.set(document.scrollingElement, document.scrollingElement?.scrollTop ?? 0);
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  });
}

// ───────────────────────── exports ─────────────────────────

const number = (value, low, high, usual) => (Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : usual);
const line = (value, max) => String(value ?? '').slice(0, max);

export const siteStyleScript = ({ dark, size, font, css: own } = {}) => build(siteStylePage, [toolbox, setSheet, pageLightness], {
  dark: dark === true, size: number(size, 50, 200, 100), font: ['sans', 'serif', 'mono'].includes(font) ? font : 'site', css: line(own, 20000),
});
export const unlockScript = (on) => build(unlockPage, [toolbox, setSheet], on === true);
export const videoScript = ({ speed, loop, mute, seek } = {}) => build(videoPage, [toolbox, mainVideo], {
  speed: Number.isFinite(speed) ? number(speed, .25, 4) : null, loop: typeof loop === 'boolean' ? loop : null,
  mute: typeof mute === 'boolean' ? mute : null, seek: Number.isFinite(seek) ? seek : null,
});
export const findScript = (text, step = 'first') =>
  build(findPage, [toolbox, setSheet, readText, rangeAt, fold, paintRanges], line(text, 200), ['next', 'prev', 'clear'].includes(step) ? step : 'first');
export const highlightScript = () => build(highlightPage, [toolbox, setSheet, readText, rangeAt, paintRanges]);
export const showHighlightsScript = (marks) => build(showHighlightsPage, [toolbox, setSheet, readText, rangeAt, paintRanges, agreement],
  (Array.isArray(marks) ? marks : []).slice(0, 200).map((m) => ({ text: line(m?.text, 1000), before: line(m?.before, 40), after: line(m?.after, 40) })).filter((m) => m.text));
export const clearHighlightsScript = () => showHighlightsScript([]);
export const scrollBrakeScript = (screens, hostname = 'this site') =>
  build(scrollBrakePage, [toolbox, css, make, makeLayer, socketFace, fitViewport, lockScroll, fusePage], number(Math.round(screens), 0, 500, 0), line(hostname, 200));
