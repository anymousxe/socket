// Scripts injected into web pages. Each export returns ONE expression (no leading newline, no
// trailing semicolon), so both shells can run it: Electron `executeJavaScript(src)` and WKWebView
// `callAsyncJavaScript("return await " + src)`.
//
// The page side is written as ordinary functions and serialised with toString(), so a page function
// may only use its arguments and the other functions listed in the same build() call.
// Pages are hostile: DOM building and textContent only, styles through CSSOM, our UI in a closed
// shadow root.

const build = (main, helpers, ...args) =>
  `(() => {\n${helpers.join('\n')}\nreturn (${main})(${args.map((a) => JSON.stringify(a ?? null)).join(', ')});\n})()`;

// ───────────────────────── shared page helpers ─────────────────────────

function css(node, styles) {
  for (const key in styles) node.style.setProperty(key, String(styles[key]));
  return node;
}

function make(tag, styles, text) {
  const node = document.createElement(tag);
  if (styles) css(node, styles);
  if (text != null) node.textContent = text;
  return node;
}

/** A full-viewport layer in the top layer, out of reach of the page's stylesheets. */
function makeLayer(styles) {
  const host = document.createElement('socket-layer');
  const base = {
    all: 'initial', display: 'block', position: 'fixed', inset: '0', width: '100%', height: '100%',
    'max-width': 'none', 'max-height': 'none', margin: '0', padding: '0', border: '0', overflow: 'hidden',
    'z-index': '2147483647', background: 'transparent', visibility: 'visible', opacity: '1', transform: 'none',
    filter: 'none', 'pointer-events': 'auto', direction: 'ltr', ...styles,
  };
  for (const key in base) host.style.setProperty(key, base[key], 'important');
  const root = host.attachShadow({ mode: 'closed' });
  const show = () => {
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (host.showPopover) {
      try { host.setAttribute('popover', 'manual'); host.showPopover(); } catch {}
    }
  };
  show();
  return { host, root, show };
}

function socketFace(size, color, mood) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const set = (node, attrs) => { for (const k in attrs) node.setAttribute(k, attrs[k]); return node; };
  const add = (tag, attrs) => svg.appendChild(set(document.createElementNS(NS, tag), attrs));
  set(svg, { viewBox: '0 0 100 100', width: size, height: size, fill: color, 'aria-hidden': 'true' });
  css(svg, { display: 'block', flex: 'none' });
  add('path', { 'fill-rule': 'evenodd', d: 'M32 2h36c20 0 30 10 30 30v36c0 20-10 30-30 30H32C12 98 2 88 2 68V32C2 12 12 2 32 2zm1 11c-14 0-20 6-20 20v34c0 14 6 20 20 20h34c14 0 20-6 20-20V33c0-14-6-20-20-20z' });
  const eyes = [30, 59].map((x) => add('rect', { class: 'eye', x, y: 30, width: 11, height: 25, rx: 5.5 }));
  add('path', { d: 'M38 75a12 11 0 0 1 24 0q0 3-3 3H41q-3 0-3-3z' });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && eyes[0].animate) {
    for (const eye of eyes) {
      css(eye, { 'transform-box': 'fill-box', 'transform-origin': 'center' });
      if (mood === 'out') {
        eye.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.12)', offset: .2 }, { transform: 'scaleY(1)', offset: .35 }, { transform: 'scaleY(.12)' }], { duration: 900, delay: 200, fill: 'forwards' });
      } else {
        eye.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(1)', offset: .94 }, { transform: 'scaleY(.1)', offset: .96 }, { transform: 'scaleY(1)' }], { duration: 5500, iterations: Infinity });
      }
    }
  } else if (mood === 'out') {
    for (const eye of eyes) set(eye, { y: 41, height: 4, rx: 2 });
  }
  return svg;
}

/**
 * On phones, lock the page to a device-width, unzoomed viewport while we cover it: desktop-width or
 * pinch-zoomed pages would otherwise shrink or crop our full-screen views. Returns the undo.
 */
function fitViewport() {
  if (!matchMedia('(pointer: coarse)').matches) return () => {};
  const metas = document.querySelectorAll('meta[name="viewport" i]');
  let meta = metas[metas.length - 1]; // the last one wins
  const before = meta?.getAttribute('content');
  const added = !meta;
  if (added) {
    meta = document.createElement('meta');
    meta.name = 'viewport';
    (document.head || document.documentElement).appendChild(meta);
  }
  meta.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, viewport-fit=cover');
  return () => {
    // Removing a viewport meta does not re-apply the default, so set it first.
    meta.setAttribute('content', before ?? 'width=980');
    if (added) setTimeout(() => meta.remove(), 50);
  };
}

/** Takes the page's own scrollbar away while we cover it, so there are not two. Returns the undo. */
function lockScroll() {
  const style = document.documentElement.style;
  const before = [style.getPropertyValue('overflow'), style.getPropertyPriority('overflow')];
  style.setProperty('overflow', 'hidden', 'important');
  return () => style.setProperty('overflow', ...before);
}

function unlockScroll() {
  for (const node of [document.documentElement, document.body]) {
    if (!node) continue;
    const style = getComputedStyle(node);
    if (/hidden|clip/.test(style.overflowY)) node.style.setProperty('overflow', 'auto', 'important');
    if (node === document.body && style.position === 'fixed') {
      const top = parseInt(style.top, 10) || 0;
      node.style.setProperty('position', 'static', 'important');
      if (top < 0) window.scrollTo(0, -top);
    }
    if (style.touchAction === 'none') node.style.setProperty('touch-action', 'auto', 'important');
  }
}

// ───────────────────────── article finding ─────────────────────────
// Uses only tagName, children, childNodes, parentElement, getAttribute and textContent.

function classHint(node) {
  const names = `${node.getAttribute('id') || ''} ${node.getAttribute('class') || ''} ${node.getAttribute('role') || ''}`;
  // "layout has-sidebar" describes a wrapper that contains one, not the sidebar itself.
  const words = names.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/\b(has|with|no|without)[-_]+[a-z]+/gi, '');
  const has = (list) => new RegExp(`(^|[\\s_-])(${list})($|[\\s_-])`, 'i').test(words);
  if (has('comments?|disqus|respond|replies')) return 'comments';
  if (has('ad|ads|advert|advertisement|sponsored?|promo|related|recirc|recommended|share|sharing|social|newsletter|subscribe|sidebar|rail|widget|breadcrumbs?|pagination|popup|modal|cookie|consent|outbrain|taboola|footer|menu|navigation|navbar|complementary|toolbar')) return 'junk';
  return '';
}

function isSkipped(node) {
  return /^(script|style|noscript|template|svg|canvas|iframe|object|embed|form|button|input|select|textarea|dialog|nav|aside|footer)$/i.test(node.tagName)
    || node.getAttribute('hidden') !== null || node.getAttribute('aria-hidden') === 'true';
}

/** Returns { node, chars } for the element holding the article, or null. */
function findArticle(body, isHidden) {
  const stats = new Map(); // element -> { text, links, weight, score }
  const walk = (node, inLink, weight) => {
    const tag = node.tagName.toLowerCase();
    const link = inLink || tag === 'a';
    const hint = node === body || tag === 'article' || tag === 'main' ? '' : classHint(node);
    const w = weight * (hint ? 0.05 : 1);
    const own = { text: 0, links: 0, prose: 0, weight: 0, score: 0 };
    let direct = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const t = child.textContent.replace(/\s+/g, ' ').trim();
        direct += t;
        own.text += t.length;
        if (link) own.links += t.length;
      } else if (child.nodeType === 1 && !isSkipped(child) && !isHidden(child)) {
        const sub = walk(child, link, w);
        own.text += sub.text;
        own.links += sub.links;
        own.prose += sub.prose;
        own.weight += sub.weight;
        if (/^(a|em|strong|b|i|span|code|sup|sub|mark|u|font)$/i.test(child.tagName)) direct += child.textContent;
      }
    }
    stats.set(node, own);
    const paragraph = /^(p|pre|blockquote)$/.test(tag) || (/^(div|section|article|td|font|main|body)$/.test(tag) && direct.length >= 80);
    if (paragraph) {
      const length = /^(p|pre|blockquote)$/.test(tag) ? own.text - own.links : direct.length;
      if (length >= 25) {
        const points = (1 + (direct.match(/[,，、]/g) || []).length + Math.min(3, length / 100)) * w;
        own.prose += length;
        own.weight += length * w;
        // A block holding its own loose text (<br><br> articles) is a candidate itself.
        let target = /^(div|section|article|td|font|main|body)$/.test(tag) ? node : node.parentElement;
        for (let level = 0; target && level < 4; level++, target = target.parentElement) {
          const bucket = target === node ? own : (target.socketScore ??= new Map());
          const add = points / (level === 0 ? 1 : level * 2);
          if (bucket === own) own.score += add;
          else bucket.set(node, add);
          if (target === body) break;
        }
      }
    }
    return own;
  };
  walk(body, false, 1);

  let best = null;
  let bestScore = 0;
  for (const [node, s] of stats) {
    if (node.socketScore) {
      for (const add of node.socketScore.values()) s.score += add;
      delete node.socketScore;
    }
    const tag = node.tagName.toLowerCase();
    const bonus = tag === 'article' || node.getAttribute('itemprop') === 'articleBody' ? 1.3 : tag === 'main' ? 1.15 : 1;
    const score = s.score * bonus * (1 - (s.text ? s.links / s.text : 0)) * (node !== body && classHint(node) ? 0.2 : 1);
    if (score > bestScore) { best = node; bestScore = score; }
  }
  if (!best) return null;

  // Articles split over several wrappers: climb while the parent holds notably more real prose.
  for (let up = best; up !== body && up.parentElement && stats.has(up.parentElement); up = up.parentElement) {
    const parent = stats.get(up.parentElement);
    if (parent.weight > stats.get(best).weight * 1.2 && parent.links / (parent.text || 1) < 0.35) best = up.parentElement;
  }
  const s = stats.get(best);
  const chars = s.text - s.links;
  if (chars < 250 || s.links / s.text > 0.5 || s.prose < 200) return null;
  return { node: best, chars };
}

function isInvisible(node) {
  const style = getComputedStyle(node);
  return style.display === 'none' || style.visibility === 'hidden';
}

function metaContent(...names) {
  for (const name of names) {
    const value = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content')?.trim();
    if (value) return value;
  }
  return '';
}

function pageTitle(article) {
  const clean = (t) => (t || '').replace(/\s+/g, ' ').trim();
  const h1 = clean((article?.querySelector('h1') || document.querySelector('article h1, main h1, h1'))?.textContent);
  const meta = clean(metaContent('og:title', 'twitter:title'));
  const doc = clean(document.title);
  // Prefer the visible headline when the document title agrees with it (logos are often the first h1).
  if (h1.length > 8 && (doc.includes(h1) || meta.includes(h1) || article?.querySelector('h1'))) return h1;
  return meta || doc.split(/\s+[|–—·]\s+|\s+-\s+/)[0] || h1;
}

// ───────────────────────── reader ─────────────────────────

/** Copies the readable parts of `source` into `target` using a fixed set of tags and our own styles. */
function copyArticle(source, target, colors, title) {
  const serif = 'Charter, "Iowan Old Style", "Sitka Text", Cambria, Georgia, serif';
  const sans = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const mono = 'ui-monospace, Consolas, monospace';
  const styles = {
    p: { margin: '0 0 1.15em' },
    h2: { font: `800 1.55em/1.15 ${sans}`, 'letter-spacing': '-.025em', margin: '1.7em 0 .6em' },
    h3: { font: `750 1.25em/1.25 ${sans}`, 'letter-spacing': '-.015em', margin: '1.6em 0 .5em' },
    h4: { font: `700 1.05em/1.3 ${sans}`, margin: '1.5em 0 .4em' },
    ul: { margin: '0 0 1.15em', 'padding-left': '1.3em' },
    ol: { margin: '0 0 1.15em', 'padding-left': '1.5em' },
    li: { margin: '0 0 .45em' },
    blockquote: { margin: '1.4em 0', 'padding-left': '18px', 'border-left': `4px solid ${colors.text}`, 'font-style': 'italic' },
    pre: { font: `.8em/1.55 ${mono}`, background: colors.panel, padding: '16px', 'border-radius': '16px', overflow: 'auto', margin: '0 0 1.3em', 'white-space': 'pre' },
    code: { font: `.86em ${mono}`, background: colors.panel, 'border-radius': '5px', padding: '1px 4px' },
    figure: { margin: '1.6em 0' },
    figcaption: { font: `13px/1.5 ${mono}`, color: colors.dim, 'margin-top': '10px' },
    // The light backing only shows through transparent pictures, so black line art survives the dark theme.
    img: { display: 'block', 'max-width': '100%', height: 'auto', margin: '0 auto', 'border-radius': '18px', background: '#f1f1ee' },
    a: { color: 'inherit', 'text-decoration': 'underline', 'text-underline-offset': '3px', 'text-decoration-thickness': '1.5px' },
    table: { display: 'block', 'overflow-x': 'auto', 'border-collapse': 'collapse', margin: '0 0 1.3em', font: `.85em/1.45 ${sans}` },
    td: { border: `1px solid ${colors.line}`, padding: '8px 10px', 'vertical-align': 'top' },
    th: { border: `1px solid ${colors.line}`, padding: '8px 10px', 'text-align': 'left' },
    hr: { border: '0', 'border-top': `2px solid ${colors.line}`, width: '64px', margin: '2em auto' },
    sup: { 'line-height': '0' }, sub: { 'line-height': '0' },
    em: {}, strong: {}, b: {}, i: {}, br: {}, mark: {}, s: {}, tr: {}, thead: {}, tbody: {}, dl: {}, dt: { 'font-weight': '700' }, dd: { margin: '0 0 .8em 1em' },
  };
  const rename = { h1: 'h2', h5: 'h4', h6: 'h4', del: 's' };
  const total = source.textContent.length || 1;
  const seenImages = new Set();
  let budget = 8000;
  let titleDropped = false;

  const webUrl = (value) => {
    try {
      const url = new URL(value, document.baseURI);
      return /^https?:$/.test(url.protocol) || /^data:image\//i.test(url.href) ? url.href : '';
    } catch { return ''; }
  };
  const imageUrl = (img) => {
    const set = img.getAttribute('data-srcset') || img.getAttribute('srcset') || img.parentElement?.querySelector('source[srcset]')?.getAttribute('srcset') || '';
    const widest = set.split(/,\s+/).map((part) => part.trim().split(/\s+/)).filter((p) => p[0])
      .sort((a, b) => (parseFloat(b[1]) || 0) - (parseFloat(a[1]) || 0))[0]?.[0];
    const lazy = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original');
    const current = img.currentSrc || img.getAttribute('src') || '';
    const placeholder = !current || (current.startsWith('data:') && current.length < 2000) || /blank|spacer|placeholder|1x1/i.test(current);
    return webUrl(placeholder ? lazy || widest || '' : current);
  };
  const hasBlocks = (node) => !!node.querySelector('p,div,section,ul,ol,table,figure,blockquote,pre,h1,h2,h3,h4,img,picture');

  const copy = (node, into, pre) => {
    if (budget <= 0) return;
    if (node.nodeType === 3) {
      const text = pre ? node.textContent : node.textContent.replace(/\s+/g, ' ');
      if (text) into.appendChild(document.createTextNode(text));
      return;
    }
    if (node.nodeType !== 1) return;
    let tag = node.tagName.toLowerCase();
    if (tag !== 'aside' && tag !== 'footer' ? isSkipped(node) : true) return;
    if (tag !== 'img' && isInvisible(node)) return;
    const hint = classHint(node);
    const size = node.textContent.length;
    const linked = [...node.querySelectorAll('a')].reduce((n, a) => n + a.textContent.length, 0);
    if (hint && size < total * (hint === 'comments' ? 0.6 : 0.3)) return;
    if (/^(div|section|ul|ol|header)$/.test(tag) && size > 0 && linked / size > 0.6 && (tag === 'header' || size > 40)) return;
    tag = rename[tag] || tag;
    budget--;
    // At most one blank line, however many <br>s the page stacked up.
    if (tag === 'br') {
      const solid = [...into.childNodes].filter((n) => n.nodeType !== 3 || n.textContent.trim()).slice(-2);
      if (solid.length === 2 && solid.every((n) => n.nodeName === 'BR')) return;
    }

    if (tag === 'img') {
      const src = imageUrl(node);
      const width = Number(node.getAttribute('width')) || node.naturalWidth || 0;
      const height = Number(node.getAttribute('height')) || node.naturalHeight || 0;
      if (!src || seenImages.has(src) || (width && width < 100) || (height && height < 60)) return;
      seenImages.add(src);
      const img = make('img', styles.img);
      img.alt = node.getAttribute('alt') || '';
      img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      img.src = src;
      into.appendChild(img);
      return;
    }
    if (!titleDropped && /^h[234]$/.test(tag) && node.textContent.replace(/\s+/g, ' ').trim() === title) {
      titleDropped = true;
      return;
    }

    let out = null;
    if (Object.prototype.hasOwnProperty.call(styles, tag)) out = make(tag, styles[tag]);
    else if (/^(div|section)$/.test(tag) && !hasBlocks(node) && node.textContent.trim()) out = make('p', styles.p);
    if (tag === 'a') {
      const href = webUrl(node.getAttribute('href') || '');
      if (!node.getAttribute('href') || !href.startsWith('http')) out = null;
      else { out.href = href; out.rel = 'noreferrer'; }
    }
    if (out && /^(td|th)$/.test(tag)) {
      if (node.colSpan > 1) out.colSpan = node.colSpan;
      if (node.rowSpan > 1) out.rowSpan = node.rowSpan;
    }
    for (const child of node.childNodes) copy(child, out || into, pre || tag === 'pre');
    if (out && (/^(br|hr|td|th)$/.test(tag) || out.textContent.trim() || out.querySelector('img,br'))) into.appendChild(out);
  };

  // Loose text and <br> runs become paragraphs.
  let paragraph = null;
  for (const child of source.childNodes) {
    const inline = child.nodeType === 3 || /^(a|em|strong|b|i|span|code|sup|sub|mark|u|font)$/i.test(child.tagName || '');
    if (inline) {
      if (!child.textContent.trim() && !paragraph) continue;
      if (!paragraph) paragraph = target.appendChild(make('p', styles.p));
      copy(child, paragraph);
    } else {
      paragraph = null;
      if (child.tagName !== 'BR') copy(child, target);
    }
  }
}

function readerPage(theme) {
  const key = Symbol.for('socket.reader');
  if (window[key]) { window[key](); return { active: false }; }
  const found = document.body && findArticle(document.body, isInvisible);
  if (!found) return { active: false };

  const colors = theme === 'light'
    ? { bg: '#f1f1ee', text: '#0b0b0b', dim: '#62625e', panel: '#e6e6e2', line: '#d2d2cd' }
    : { bg: '#000000', text: '#ecece9', dim: '#8d8d92', panel: '#17171a', line: '#2a2a2f' };
  const sans = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const restoreViewport = fitViewport();
  const restoreScroll = lockScroll();
  const { host, root } = makeLayer({ background: colors.bg });

  const scroller = make('div', {
    position: 'absolute', inset: '0', overflow: 'auto', 'overscroll-behavior': 'contain', background: colors.bg,
    color: colors.text, outline: 'none', '-webkit-text-size-adjust': '100%', 'color-scheme': theme === 'light' ? 'light' : 'dark',
    '-webkit-user-select': 'text', 'user-select': 'text',
  });
  scroller.tabIndex = -1;
  const column = make('article', {
    display: 'block', 'box-sizing': 'border-box', 'max-width': '720px', margin: '0 auto', 'overflow-wrap': 'break-word',
    padding: '24px 22px calc(env(safe-area-inset-bottom) + 96px)', font: `19px/1.66 Charter, "Iowan Old Style", "Sitka Text", Cambria, Georgia, serif`,
  });
  const top = make('div', { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', margin: 'env(safe-area-inset-top) 0 44px' });
  const done = make('button', {
    all: 'unset', cursor: 'pointer', font: `600 15px ${sans}`, padding: '11px 20px', 'border-radius': '22px',
    background: colors.panel, color: colors.text,
  }, 'Done');
  top.append(socketFace(30, colors.text), done);

  const title = pageTitle(found.node);
  const heading = make('h1', { font: `800 clamp(32px, 6vw, 46px)/1.04 ${sans}`, 'letter-spacing': '-.04em', margin: '0 0 16px', 'text-wrap': 'balance' }, title);
  const author = (metaContent('author', 'article:author') || document.querySelector('[rel="author"], [itemprop="author"], .byline')?.textContent || '').replace(/\s+/g, ' ').trim();
  const stamp = new Date(metaContent('article:published_time') || document.querySelector('time[datetime]')?.getAttribute('datetime') || '');
  const byline = make('div', {
    font: '12px/1.6 ui-monospace, Consolas, monospace', color: colors.dim, 'padding-bottom': '22px',
    'margin-bottom': '30px', 'border-bottom': `2px solid ${colors.line}`,
  }, [
    author && !/^https?:/.test(author) && author.length < 80 ? author : '',
    Number.isNaN(stamp.getTime()) ? '' : stamp.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    `${Math.max(1, Math.round(found.chars / 1200))} min read`,
    location.hostname.replace(/^www\./, ''),
  ].filter(Boolean).join('  ·  '));

  const content = make('div');
  copyArticle(found.node, content, colors, title);
  column.append(top, heading, byline, content);
  scroller.appendChild(column);
  root.appendChild(scroller);

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  };
  const close = () => {
    removeEventListener('keydown', onKey, true);
    host.remove();
    restoreViewport();
    restoreScroll();
    delete window[key];
  };
  addEventListener('keydown', onKey, true);
  for (const type of ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'keydown', 'wheel']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  done.addEventListener('click', close);
  window[key] = close;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
    column.animate([{ transform: 'translateY(26px)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.9,.25,1)' });
  }
  scroller.focus({ preventScroll: true });
  return { active: true };
}

// ───────────────────────── zap ─────────────────────────

/** Class and id names that survive a reload (not generated hashes or state flags). */
function isStableName(name) {
  if (!name || name.length > 40) return false;
  if (/\d{3,}|^(css|sc|jsx|svelte|emotion|tw)-|__[a-z0-9]{5}$/i.test(name)) return false;
  if (/(^|[-_])(active|hover|focus|open|closed|visible|hidden|show|selected|current|loaded|lazyloaded|animate|in-view)($|[-_])/i.test(name)) return false;
  // Mixed-case or letter/digit soup such as "kXyZqB" or "a1b2c3".
  if (/^[a-z0-9]{5,}$/i.test(name) && (/\d[a-z]+\d/i.test(name) || /[a-z][A-Z]{2}|^[a-z]{1,2}[A-Z][a-z]?[A-Z]/.test(name))) return false;
  return true;
}

/** Shortest selector that matches exactly this element and is likely to keep doing so. */
function selectorFor(node, doc) {
  const esc = CSS.escape;
  const only = (selector) => {
    const list = doc.querySelectorAll(selector);
    return list.length === 1 && list[0] === node;
  };
  const describe = (el) => {
    const tag = esc(el.localName);
    const id = el.getAttribute('id');
    if (id && isStableName(id)) return `#${esc(id)}`;
    for (const attr of ['data-testid', 'data-test', 'data-ad-slot', 'data-component', 'aria-label', 'name']) {
      const value = el.getAttribute(attr);
      if (value && value.length < 60 && !/\d{4,}|[\n\r]/.test(value)) return `${tag}[${attr}="${esc(value)}"]`;
    }
    const classes = (el.getAttribute('class') || '').split(/\s+/).filter(isStableName).slice(0, 3);
    return tag + classes.map((c) => `.${esc(c)}`).join('');
  };
  const path = [];
  for (let el = node; el && el !== doc.documentElement; el = el.parentElement) {
    const step = describe(el);
    path.unshift(step);
    if (only(path.join(' > '))) return path.join(' > ');
    const twins = el.parentElement ? [...el.parentElement.children].filter((c) => c.localName === el.localName) : [];
    if (twins.length > 1 && !step.startsWith('#')) {
      path[0] = `${step}:nth-of-type(${twins.indexOf(el) + 1})`;
      if (only(path.join(' > '))) return path.join(' > ');
    }
  }
  return path.join(' > ');
}

function zapPage() {
  const key = Symbol.for('socket.zap');
  if (window[key]) { window[key](); return null; }
  if (!document.body) return null;

  return new Promise((resolve) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = matchMedia('(pointer: coarse)').matches;
    // Zoomed-out and pinch-zoomed pages: keep our controls a constant size inside the visible part.
    const view = window.visualViewport;
    const seen = () => ({ x: view?.offsetLeft ?? 0, y: view?.offsetTop ?? 0, w: view?.width ?? innerWidth, h: view?.height ?? innerHeight, k: 1 / (view?.scale || 1) });
    const sans = 'system-ui, -apple-system, "Segoe UI", sans-serif';
    const { host, root } = makeLayer({});
    let target = null;
    let picked = false;
    let finished = false;

    const shield = make('div', { position: 'absolute', inset: '0', cursor: 'crosshair', 'touch-action': 'pan-x pan-y', '-webkit-user-select': 'none', 'user-select': 'none', '-webkit-tap-highlight-color': 'transparent' });
    const box = make('div', {
      position: 'absolute', left: '0', top: '0', 'box-sizing': 'border-box', 'pointer-events': 'none', opacity: '0', 'border-radius': '10px',
      border: '2px dashed #fff', outline: '2px solid #000',
      transition: still ? 'none' : 'transform .22s cubic-bezier(.3,1.35,.5,1), width .22s cubic-bezier(.3,1.35,.5,1), height .22s cubic-bezier(.3,1.35,.5,1), opacity .12s',
    });
    const tag = make('div', {
      position: 'absolute', left: '0', top: '0', 'pointer-events': 'none', opacity: '0', background: '#fff', color: '#000',
      border: '1px solid #000', 'border-radius': '6px', padding: '3px 7px', font: '11px/1.3 ui-monospace, Consolas, monospace', 'white-space': 'nowrap', 'transform-origin': '0 0',
    });
    const bar = make('div', {
      position: 'absolute', left: '0', top: '0', width: 'max-content', 'transform-origin': '0 0', display: 'flex',
      'align-items': 'center', gap: '8px', background: '#000', color: '#f4f4f2', border: '1px solid #3a3a3e', 'border-radius': '32px',
      padding: '7px 7px 7px 16px', font: `600 15px/1 ${sans}`, 'white-space': 'nowrap', cursor: 'default',
    });
    const hint = make('span', { padding: '0 6px', 'min-width': '0' });
    const button = (label, styles) => make('button', {
      all: 'unset', cursor: 'pointer', 'box-sizing': 'border-box', height: '44px', padding: '0 17px', 'border-radius': '22px',
      background: '#1a1a1d', 'text-align': 'center', ...styles,
    }, label);
    const cancel = button('Cancel', {});
    const wider = button('Wider', { display: 'none' });
    const zap = button('Zap', { display: 'none', background: '#f4f4f2', color: '#000', padding: '0 24px' });
    const face = socketFace(26, '#f4f4f2');
    bar.append(face, hint, cancel, wider, zap);
    root.append(shield, box, tag, bar);

    const pickable = (el) => el && el !== document.body && el !== document.documentElement && el !== host;
    const describe = () => {
      hint.textContent = picked ? 'Zap this?' : coarse ? 'Tap what should go' : 'Click what should go';
      const width = seen().w / seen().k; // room in our own, unscaled pixels
      const tight = picked && width < 400;
      hint.style.display = tight ? 'none' : '';
      face.style.display = picked && !tight && width < 460 ? 'none' : 'block';
      wider.style.display = zap.style.display = picked ? 'inline-block' : 'none';
      if (picked) wider.style.opacity = pickable(target?.parentElement) ? '1' : '.35';
      box.style.borderStyle = picked ? 'solid' : 'dashed';
      box.style.boxShadow = picked ? '0 0 0 200vmax rgba(0,0,0,.55)' : '0 0 0 200vmax rgba(0,0,0,.18)';
    };
    const dock = () => {
      const v = seen();
      // Bottom centre of what is visible, clear of a phone's home indicator.
      bar.style.transform = `translate(${v.x + v.w / 2}px, ${v.y + v.h - (coarse ? 30 : 18) * v.k}px) scale(${v.k}) translate(-50%, -100%)`;
    };
    const place = () => {
      dock();
      if (!target || !target.isConnected) { box.style.opacity = tag.style.opacity = '0'; return; }
      const r = target.getBoundingClientRect();
      box.style.opacity = tag.style.opacity = '1';
      box.style.transform = `translate(${r.left - 2}px, ${r.top - 2}px)`;
      box.style.width = `${r.width + 4}px`;
      box.style.height = `${r.height + 4}px`;
      tag.textContent = `${target.localName}  ${Math.round(r.width)}×${Math.round(r.height)}`;
      const v = seen();
      const x = Math.max(v.x + 4, Math.min(r.left, v.x + v.w - 140 * v.k));
      const y = r.top - v.y > 30 * v.k ? r.top - 26 * v.k : Math.max(v.y + 4, r.top + 6);
      tag.style.transform = `translate(${x}px, ${y}px) scale(${v.k})`;
    };
    const select = (el) => { target = el; describe(); place(); };
    const under = (x, y) => {
      let el = document.elementsFromPoint(x, y).find((n) => n !== host);
      if (!pickable(el)) return null;
      if (el.ownerSVGElement) el = el.closest('svg') || el;
      // Take the outermost wrapper with the same footprint, so no empty shell is left behind.
      const a = el.getBoundingClientRect();
      while (pickable(el.parentElement)) {
        const b = el.parentElement.getBoundingClientRect();
        if (Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2) break;
        el = el.parentElement;
      }
      return el;
    };

    const finish = (result) => {
      if (finished) return;
      finished = true;
      removeEventListener('keydown', onKey, true);
      removeEventListener('scroll', place, true);
      removeEventListener('resize', place);
      view?.removeEventListener('resize', place);
      view?.removeEventListener('scroll', place);
      delete window[key];
      host.remove();
      resolve(result);
    };
    const confirm = () => {
      if (finished || !target?.isConnected) return;
      const el = target;
      const selector = selectorFor(el, document);
      const covering = getComputedStyle(el).position === 'fixed';
      const gone = () => {
        el.style.setProperty('display', 'none', 'important');
        if (covering) unlockScroll();
        finish({ selector });
      };
      if (still || !el.animate) return gone();
      // The wrapper stops further input while the element powers down.
      shield.style.pointerEvents = bar.style.pointerEvents = 'none';
      tag.style.opacity = bar.style.opacity = '0';
      box.animate([{ opacity: 1, background: '#fff' }, { opacity: 0, background: '#fff' }], { duration: 200, fill: 'forwards' });
      el.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.03, .04)', opacity: 1, offset: .7 }, { transform: 'scale(0, .02)', opacity: 0 }], { duration: 230, easing: 'ease-in' });
      setTimeout(gone, 220); // a timer, not onfinish: hidden views do not run animations
    };
    const onKey = (e) => {
      const act = { Escape: () => finish(null), Enter: () => picked && confirm(), ArrowUp: () => picked && pickable(target.parentElement) && select(target.parentElement) }[e.key];
      if (!act) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      act();
    };

    const hover = (e) => {
      if (picked) return;
      const el = under(e.clientX, e.clientY);
      if (el && el !== target) select(el);
    };
    shield.addEventListener('pointermove', hover);
    shield.addEventListener('pointerdown', hover);
    shield.addEventListener('click', (e) => {
      e.preventDefault();
      if (!e.isTrusted) return;
      const el = under(e.clientX, e.clientY);
      if (picked && target) {
        const r = target.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return confirm();
      }
      picked = !!el;
      select(el);
    });
    cancel.addEventListener('click', (e) => e.isTrusted && finish(null));
    wider.addEventListener('click', (e) => e.isTrusted && pickable(target?.parentElement) && select(target.parentElement));
    zap.addEventListener('click', (e) => e.isTrusted && confirm());
    for (const type of ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'contextmenu']) {
      host.addEventListener(type, (e) => e.stopPropagation());
    }
    addEventListener('keydown', onKey, true);
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    view?.addEventListener('resize', place);
    view?.addEventListener('scroll', place);
    window[key] = () => finish(null);
    describe();
    dock();
    if (!still) bar.animate([{ translate: '0 90px' }, { translate: '0 0' }], { duration: 380, easing: 'cubic-bezier(.3,1.4,.5,1)' });
    window.focus();
  });
}

// ───────────────────────── apply zaps ─────────────────────────

/** Runs `sweep` now and after page changes, at most once per `delay` ms. */
function watchPage(sweep, delay) {
  let pending = 0;
  const observer = new MutationObserver(() => {
    if (!pending) pending = setTimeout(() => { pending = 0; sweep(); }, delay);
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'id', 'open'] });
  sweep();
  return () => { observer.disconnect(); clearTimeout(pending); };
}

function applyZapsPage(selectors) {
  const key = Symbol.for('socket.zaps');
  const previous = window[key];
  previous?.stop();
  const hidden = previous?.hidden ?? new Map(); // element -> [value, priority] before we hid it
  for (const [el, [value, priority]] of hidden) el.style.setProperty('display', value, priority);
  hidden.clear();

  const list = Array.isArray(selectors) ? selectors.filter((s) => typeof s === 'string' && s) : [];
  const sweep = () => {
    for (const selector of list) {
      let found;
      try { found = document.querySelectorAll(selector); } catch { continue; }
      for (const el of found) {
        if (el === document.body || el === document.documentElement || !el.style) continue;
        if (el.style.getPropertyValue('display') === 'none' && el.style.getPropertyPriority('display') === 'important') continue;
        hidden.set(el, [el.style.getPropertyValue('display'), el.style.getPropertyPriority('display')]);
        el.style.setProperty('display', 'none', 'important');
      }
    }
  };
  window[key] = { hidden, stop: list.length ? watchPage(sweep, 60) : () => {} };
  return { hidden: hidden.size };
}

// ───────────────────────── cookie banners ─────────────────────────

/** True when the wording reads like a consent notice rather than, say, a cookie recipe. */
function isConsentText(text) {
  return /(we|this (web ?)?site|our (web ?)?site|and our partners)[^.]{0,60}\b(use|uses|using|store|process)\b[^.]{0,60}(cookies|personal data|your data)|accept (all )?(the )?cookies|cookie (policy|settings|preferences|consent|notice)|consent to (the use of )?cookies|manage (your )?(consent|cookie)|we (value|respect|care about) your privacy|wir (verwenden|nutzen) cookies|nous utilisons des cookies|utilizamos cookies|utilizziamo i cookie/i.test(text);
}

function cookiePage() {
  const key = Symbol.for('socket.cookies');
  if (window[key]) return { hidden: window[key].count() };

  const known = [
    '#onetrust-consent-sdk', '#onetrust-banner-sdk', '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay', '.qc-cmp2-container',
    '#didomi-host', '#usercentrics-root', '#usercentrics-cmp-ui', '#truste-consent-track', '.truste_overlay', '.truste_box_overlay',
    '[id^="sp_message_container"]', '.cky-consent-container', '.cky-overlay', '.osano-cm-window', '#cookie-notice', '#cookie-law-info-bar',
    '#cmplz-cookiebanner-container', '.cmplz-cookiebanner', '#iubenda-cs-banner', '.cc-window.cc-banner', '.cc-window.cc-floating',
    '#BorlabsCookieBox', '#cookiescript_injected', '.fc-consent-root', '#ccc-overlay', '#termly-code-snippet-support', '.klaro .cookie-notice',
    '#cookie-banner', '.cookie-banner', '#cookiebanner', '.cookiebanner', '#gdpr-banner', '.gdpr-banner', '#cookie-consent', '.cookie-consent',
  ].join(',');
  const hidden = new WeakSet();
  let count = 0;
  const hide = (el) => {
    if (hidden.has(el) && el.style.getPropertyValue('display') === 'none') return;
    if (!hidden.has(el)) { hidden.add(el); count++; }
    el.style.setProperty('display', 'none', 'important');
  };
  const safe = (el) => el !== document.body && el !== document.documentElement && !el.matches('main, article')
    && !el.querySelector('main, article, h1, input[type="password"], input[type="email"]');

  const sweep = () => {
    for (const el of document.querySelectorAll(known)) if (safe(el)) hide(el);
    const candidates = document.querySelectorAll('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="gdpr" i], [class*="gdpr" i], body > div, body > section, body > aside, body > * > div');
    for (const el of candidates) {
      if (hidden.has(el) || !safe(el)) continue;
      const text = el.textContent;
      if (text.length > 6000 || !isConsentText(text)) continue;
      const style = getComputedStyle(el);
      // Only things that float over the page; inline prose about cookies stays.
      if (style.display !== 'none' && (/fixed|sticky/.test(style.position) || el.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]'))) hide(el);
    }
    if (!count) return;
    for (const el of document.querySelectorAll('[class*="backdrop" i], [class*="overlay" i], [id*="overlay" i], body > div')) {
      if (hidden.has(el) || el.textContent.trim() || el.querySelector('img, video, canvas, iframe, svg')) continue;
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (style.position === 'fixed' && r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95 && style.backgroundColor !== 'rgba(0, 0, 0, 0)') hide(el);
    }
    unlockScroll();
  };
  window[key] = { count: () => count };
  watchPage(sweep, 250);
  return { hidden: count };
}

// ───────────────────────── autoplay ─────────────────────────

function autoplayPage() {
  const key = Symbol.for('socket.autoplay');
  if (window[key]) return true;
  window[key] = true;
  const approved = new WeakSet();
  let gesture = -Infinity;
  const recent = () => performance.now() - gesture < 1500;
  for (const type of ['pointerup', 'click', 'keydown']) {
    addEventListener(type, (e) => { if (e.isTrusted && e.key !== 'Escape') gesture = performance.now(); }, true);
  }
  const allowed = (media) => {
    if (recent()) approved.add(media);
    return approved.has(media);
  };
  const stop = (media) => {
    media.autoplay = false;
    media.removeAttribute('autoplay');
    media.pause();
  };
  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play() {
    if (allowed(this)) return nativePlay.call(this);
    return Promise.reject(new DOMException('Autoplay is switched off', 'NotAllowedError'));
  };
  document.addEventListener('play', (e) => { if (!allowed(e.target)) stop(e.target); }, true);
  watchPage(() => {
    for (const media of document.querySelectorAll('video, audio')) {
      if (approved.has(media)) continue;
      if (media.autoplay || !media.paused) stop(media);
    }
  }, 100);
  return true;
}

// ───────────────────────── fuse timer ─────────────────────────

/** `words` swaps the texts, for the scroll brake. */
function fusePage(hostname, minutes, words) {
  const key = Symbol.for('socket.fuse');
  if (window[key]) {
    if (!window[key].done) return window[key].promise;
    window[key].remove();
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const restoreViewport = fitViewport();
  const restoreScroll = lockScroll();
  const sans = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const mono = 'ui-monospace, Consolas, monospace';
  const layer = makeLayer({ background: '#000' });
  const { host, root } = layer;
  const state = { done: false };
  let settle;
  state.promise = new Promise((resolve) => { settle = resolve; });

  const screenBox = make('div', {
    position: 'absolute', inset: '0', overflow: 'auto', display: 'flex', background: '#000', color: '#f4f4f2',
    'overscroll-behavior': 'contain', 'touch-action': 'pan-y', font: `16px/1.45 ${sans}`, 'text-align': 'center', outline: 'none',
  });
  screenBox.setAttribute('role', 'alertdialog');
  screenBox.setAttribute('aria-label', words?.title ?? 'The fuse blew');
  screenBox.tabIndex = -1;
  const stack = make('div', { margin: 'auto', padding: '32px 24px', display: 'flex', 'flex-direction': 'column', 'align-items': 'center', width: '100%', 'max-width': '440px', 'box-sizing': 'border-box' });

  // A glass cartridge fuse whose wire has parted.
  const NS = 'http://www.w3.org/2000/svg';
  const shape = (parent, tag, attrs) => {
    const node = document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    return parent.appendChild(node);
  };
  const fuse = make('div', { margin: '28px 0 30px', width: '220px', height: '56px' });
  const svg = shape(fuse, 'svg', { viewBox: '0 0 220 56', width: 220, height: 56, fill: 'none', stroke: '#f4f4f2', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  shape(svg, 'rect', { x: 42, y: 10, width: 136, height: 36, rx: 6, stroke: '#4a4a50' });
  for (const x of [8, 178]) shape(svg, 'rect', { x, y: 6, width: 34, height: 44, rx: 9, fill: '#f4f4f2' });
  const left = shape(svg, 'path', { d: 'M42 28h28l10-7 9 11 8-6' });
  const right = shape(svg, 'path', { d: 'M178 28h-30l-9 8-10-10-6 4' });

  const heading = make('h1', { font: `800 44px/1 ${sans}`, 'letter-spacing': '-.045em', margin: '0 0 14px', color: '#f4f4f2' }, words?.title ?? 'The fuse blew.');
  const count = Math.max(1, Math.round(Number(minutes) || 1));
  const line = make('p', { font: `13px/1.7 ${mono}`, color: '#8d8d92', margin: '0 0 36px', 'overflow-wrap': 'anywhere' },
    words?.line ?? `Your ${count} ${count === 1 ? 'minute' : 'minutes'} on ${hostname} ${count === 1 ? 'is' : 'are'} up.`);
  const button = (label, styles) => make('button', {
    all: 'unset', cursor: 'pointer', 'box-sizing': 'border-box', width: '100%', height: '54px', 'border-radius': '27px',
    'text-align': 'center', font: `700 16px ${sans}`, 'margin-top': '10px', ...styles,
  }, label);
  const close = button('Close tab', { background: '#f4f4f2', color: '#000' });
  const more = button(words?.more ?? '5 more minutes', { background: '#1a1a1d', color: '#f4f4f2' });
  stack.append(socketFace(96, '#f4f4f2', 'out'), fuse, heading, line, close, more);
  screenBox.appendChild(stack);
  root.appendChild(screenBox);

  const silence = () => { for (const media of document.querySelectorAll('video, audio')) media.pause(); };
  const onPlay = (e) => e.target.pause?.();
  // Keys must not drive the page underneath (space, arrows, site shortcuts).
  const onKey = (e) => {
    e.stopImmediatePropagation();
    if (e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (e.type !== 'keydown' || !e.isTrusted) return;
    if (e.key === 'Tab') (root.activeElement === close ? more : close).focus();
    else if (e.key === 'Enter' || e.key === ' ') (root.activeElement === more ? more : root.activeElement === close ? close : null)?.click();
  };
  const guard = new MutationObserver(() => { if (!host.isConnected) layer.show(); });
  const release = () => {
    guard.disconnect();
    removeEventListener('keydown', onKey, true);
    removeEventListener('keyup', onKey, true);
    removeEventListener('keypress', onKey, true);
    document.removeEventListener('play', onPlay, true);
  };
  state.remove = () => { release(); host.remove(); restoreViewport(); restoreScroll(); delete window[key]; };
  const answer = (value) => {
    if (state.done) return;
    state.done = true;
    // On 'close' the cover stays up so the page does not flash before the tab goes.
    if (value === 'more') state.remove(); else release();
    settle(value);
  };
  close.addEventListener('click', (e) => e.isTrusted && answer('close'));
  more.addEventListener('click', (e) => e.isTrusted && answer('more'));
  for (const type of ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'wheel']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close(); // a modal would make us inert
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onKey, true);
  addEventListener('keypress', onKey, true);
  document.addEventListener('play', onPlay, true);
  guard.observe(document.documentElement, { childList: true });
  silence();
  document.activeElement?.blur?.();
  screenBox.focus({ preventScroll: true });
  window[key] = state;

  if (!still) {
    // Mains flicker, then the wire parts.
    host.animate([{ opacity: 0 }, { opacity: 1, offset: .25 }, { opacity: .35, offset: .4 }, { opacity: 1, offset: .55 }, { opacity: .7, offset: .7 }, { opacity: 1 }], { duration: 420 });
    for (const [wire, dx] of [[left, -1], [right, 1]]) {
      wire.animate([{ transform: `translate(${-dx * 6}px, 0)` }, { transform: 'none' }], { duration: 500, delay: 380, easing: 'cubic-bezier(.3,2.2,.5,1)', fill: 'backwards' });
    }
    [heading, line, close, more].forEach((node, i) => node.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 260 + i * 60, easing: 'cubic-bezier(.2,.9,.25,1)', fill: 'backwards' }));
  }
  return state.promise;
}

// ───────────────────────── picture in picture, page text ─────────────────────────

async function pipPage() {
  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture().catch(() => {});
    return { active: false };
  }
  const area = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
  const videos = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0).sort((a, b) => area(b) - area(a));
  const inPip = videos.find((v) => v.webkitPresentationMode === 'picture-in-picture');
  if (inPip) { inPip.webkitSetPresentationMode('inline'); return { active: false }; }
  const video = videos.find((v) => !v.paused && !v.ended) || videos[0];
  if (!video) return { active: false, reason: 'no video' };
  try {
    video.removeAttribute('disablepictureinpicture');
    if (video.webkitSupportsPresentationMode?.('picture-in-picture')) video.webkitSetPresentationMode('picture-in-picture');
    else await video.requestPictureInPicture();
    return { active: true };
  } catch (error) {
    return { active: false, reason: String(error?.message || error) };
  }
}

function countWords(text) {
  let count = 0;
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    for (const part of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) if (part.isWordLike) count++;
    return count;
  }
  return (text.match(/\S+/g) || []).length;
}

function pageTextPage() {
  const found = document.body && findArticle(document.body, isInvisible);
  const text = (found ? found.node.innerText : document.body?.innerText) || '';
  return {
    title: pageTitle(found?.node).slice(0, 300),
    description: (metaContent('description', 'og:description', 'twitter:description')
      || [...(found?.node.querySelectorAll('p') ?? [])].map((p) => p.textContent.trim()).find((t) => t.length > 60) || '').replace(/\s+/g, ' ').slice(0, 500),
    wordCount: countWords(text.slice(0, 300000)),
    text: text.replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, 3000),
  };
}

// ───────────────────────── exports ─────────────────────────

const finder = [classHint, isSkipped, findArticle, isInvisible, metaContent, pageTitle];

export const readerScript = (theme) =>
  build(readerPage, [css, make, makeLayer, socketFace, fitViewport, lockScroll, ...finder, copyArticle], theme === 'light' ? 'light' : 'dark');
export const zapScript = () =>
  build(zapPage, [css, make, makeLayer, socketFace, unlockScroll, isStableName, selectorFor]);
export const applyZapsScript = (selectors) => build(applyZapsPage, [watchPage], selectors);
export const cookieScript = () => build(cookiePage, [unlockScroll, watchPage, isConsentText]);
export const autoplayScript = () => build(autoplayPage, [watchPage]);
export const fuseBlownScript = (hostname, minutes) =>
  build(fusePage, [css, make, makeLayer, socketFace, fitViewport, lockScroll], String(hostname), Number(minutes));
export const pipScript = () => build(pipPage, []);
export const pageTextScript = () => build(pageTextPage, [...finder, countWords]);

/** The page-side pure functions, for tests. */
export const internals = { findArticle, classHint, isStableName, selectorFor, isConsentText, countWords };

export { build, css, make, makeLayer, socketFace, fitViewport, lockScroll, fusePage };
export * from './tools.js';
