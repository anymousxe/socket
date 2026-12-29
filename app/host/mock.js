// A pretend native shell, so either interface runs from file:// in a plain browser.
// Pages are invented from their URL; nothing here touches the network.

const STORE_KEY = 'socket.mock.state';
const COOKIE_KEY = 'socket.mock.consent';
const DEFAULTS = { ads: false, js: true, images: true, autoplay: false, cookies: false };

const memory = new Map();
const disk = {
  get(key) {
    if (memory.has(key)) return memory.get(key);
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); memory.delete(key); } catch { memory.set(key, value); }
  },
};

/* ---------- invention ---------- */

function seeded(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  const next = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (list) => list[next.int(list.length)];
  return next;
}

const SUBJECTS = ['the night ferry', 'a clockmaker in Porto', 'rooftop beekeeping', 'the last payphone', 'slow bread', 'a map of quiet streets', 'the tide tables', 'paper radios', 'the lighthouse ledger', 'moss on brutalist walls', 'the municipal pigeon census', 'hand-set type'];
const HEADS = ['Notes on {s}', 'What nobody tells you about {s}', 'A short history of {s}', 'Living with {s}', 'The case for {s}', 'How we lost, then found, {s}'];
const LINES = [
  'It began with a notebook left on a bench, and three pages of very small handwriting.',
  'Nobody in the neighbourhood agrees on the year, but everyone remembers the weather.',
  'The work is mostly waiting, which turns out to be harder than it sounds.',
  'There is a rule here that is never written down: you put things back where you found them.',
  'By the second winter the routine had become something close to a ceremony.',
  'You can learn the whole method in an afternoon and spend a decade getting it right.',
  'What looks like stubbornness is, on closer inspection, a very patient kind of care.',
  'The older members keep records in pencil, so that mistakes can be corrected politely.',
  'On most days nothing happens at all, and that is the point.',
  'A neighbour once offered to automate it. The offer is still discussed, with some alarm.',
];
const LINKS = ['the full timetable', 'an older account', 'the workshop notes', 'a reader’s reply', 'the archive', 'a field guide', 'last year’s numbers', 'the neighbouring story'];
const SITES = ['lanternweekly.example', 'oddshelf.example', 'quietharbor.example', 'fieldnotes.example', 'papercrane.example'];
const AD_HOSTS = ['ad.doubleclick.net', 'pagead2.googlesyndication.com', 'www.google-analytics.com', 'ib.adnxs.com', 'sb.scorecardresearch.com', 'static.criteo.net', 'cdn.taboola.com', 'connect.facebook.net'];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const words = (s) => decodeSafe(s).replace(/\.\w+$/, '').replace(/[-_+]+/g, ' ').trim();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
function decodeSafe(s) { try { return decodeURIComponent(s); } catch { return s; } }

function paragraph(r, n = 3) {
  const pool = [...LINES];
  return Array.from({ length: n }, () => pool.splice(r.int(pool.length), 1)[0]).join(' ');
}

// 1-bit ordered dither, drawn as SVG so it can also live inside a snapshot.
function art(seed) {
  const r = seeded(seed);
  const W = 64, H = 40, bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const sx = r.int(W), sy = r.int(H / 2), sr = 6 + r.int(12), horizon = 22 + r.int(10), wave = 2 + r() * 5;
  let d = '';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = y / H * 0.55;
    if (Math.hypot(x - sx, y - sy) < sr) v = 0.95;
    if (y > horizon + Math.sin(x / wave) * 3) v = 0.12 + (y - horizon) / H;
    if (v * 16 > bayer[(y % 4) * 4 + (x % 4)]) d += `M${x} ${y}h1v1h-1z`;
  }
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges"><rect width="${W}" height="${H}" fill="#111"/><path d="${d}" fill="#eee"/></svg>`);
}

// A page is a title, a look, and a flat list of blocks.
function invent(url) {
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, '');
  const r = seeded(url);
  const name = cap(host.split('.').slice(0, -1).join(' ') || host);
  const parts = u.pathname.split('/').filter(Boolean);
  const q = u.searchParams.get('q') || u.searchParams.get('query') || u.searchParams.get('search_query');
  const at = (path) => new URL(path, url).href;
  const story = () => {
    const s = r.pick(SUBJECTS);
    const title = r.pick(HEADS).replace('{s}', s);
    return { title, url: `https://${r.pick(SITES)}/${slug(title)}`, art: art(title) };
  };
  const card = (extra) => ({ type: 'card', ...story(), ...extra });

  if (q) {
    const results = SITES.concat('encyclopedia.example').map((site, i) => ({
      type: 'result', site,
      title: [`${cap(q)}: a plain guide`, `Everything about ${q}`, `${cap(q)}, explained slowly`, `The ${q} notebook`, `Why people care about ${q}`, `${cap(q)} — Encyclopedia`][i],
      url: `https://${site}/${slug(q) || 'topic'}`, text: paragraph(r, 2),
    }));
    return { kind: 'search', dark: false, title: `${q} at ${name}`, description: `Results for ${q}`, blocks: [{ type: 'brand', text: name }, { type: 'query', text: q }, ...results] };
  }

  const topic = parts.length ? cap(words(parts[parts.length - 1])) : '';
  let kind = ['paper', 'journal', 'shop', 'forum'][seeded(host).int(4)];
  if (/youtube|youtu\.be|vimeo|video|twitch/.test(host)) kind = 'video';
  else if (/wiki|encyclopedia|docs|developer/.test(host)) kind = 'journal';
  else if (/news|times|post|weekly|guardian|bbc/.test(host)) kind = 'paper';
  else if (/shop|store|amazon|market|shelf/.test(host)) kind = 'shop';
  else if (/reddit|forum|github|news\.ycombinator/.test(host)) kind = 'forum';

  const head = topic || { paper: `The ${name} front page`, journal: `${name}, a working journal`, shop: `${name} general goods`, forum: `${name} boards`, video: `${name} screening room` }[kind];
  const title = topic ? `${topic} · ${name}` : head;
  const nav = { type: 'nav', links: ['Home', 'Archive', 'About'].map((t) => ({ text: t, url: at(t === 'Home' ? '/' : '/' + t.toLowerCase()) })) };
  const blocks = [{ type: 'brand', text: name }, nav, { type: 'h1', text: head }];
  const inline = () => {
    const text = r.pick(LINKS);
    return { type: 'p', text: paragraph(r, 2), link: { text, url: at(`/${slug(text)}`) }, after: paragraph(r, 1) };
  };

  if (kind === 'paper' || kind === 'journal') {
    blocks.push({ type: 'by', text: `${r.pick(['M. Okafor', 'Ines Vale', 'T. Brandt', 'Ada Moreau'])} · ${3 + r.int(9)} min read` });
    blocks.push({ type: 'img', src: art(url), alt: `Illustration for ${head}` }, inline(), { type: 'ad', host: r.pick(AD_HOSTS) }, inline());
    blocks.push({ type: 'h2', text: cap(r.pick(SUBJECTS)) }, { type: 'p', text: paragraph(r) }, inline(), { type: 'video', src: art(url + 'v') }, { type: 'p', text: paragraph(r) });
    blocks.push({ type: 'h2', text: 'Read next' }, card(), card(), card({ blank: true }), { type: 'ad', host: r.pick(AD_HOSTS) });
  } else if (kind === 'shop') {
    const things = ['Enamel mug', 'Brass plug', 'Canvas cord wrap', 'Pocket ledger', 'Reading lamp', 'Wool socks', 'Tin radio', 'Field pencil'];
    blocks.push({ type: 'p', text: paragraph(r, 2) }, { type: 'ad', host: r.pick(AD_HOSTS) });
    for (let i = 0; i < 6; i++) {
      const thing = things[(r.int(3) + i) % things.length];
      blocks.push({ type: 'card', title: thing, note: `€${8 + r.int(60)}`, art: art(url + thing), url: at(`/item/${slug(thing)}`) });
    }
    blocks.push(inline());
  } else if (kind === 'forum') {
    blocks.push({ type: 'ad', host: r.pick(AD_HOSTS) });
    for (let i = 0; i < 9; i++) {
      const s = story();
      blocks.push({ type: 'result', site: `${3 + r.int(240)} replies`, title: s.title, url: at(`/thread/${slug(s.title)}`), text: r.pick(LINES), blank: i === 2 });
    }
  } else {
    blocks.push({ type: 'video', src: art(url) }, { type: 'by', text: `${1 + r.int(900)}k views` }, { type: 'p', text: paragraph(r, 2) }, { type: 'ad', host: r.pick(AD_HOSTS) }, { type: 'h2', text: 'Up next' });
    for (let i = 0; i < 4; i++) { const s = story(); blocks.push({ type: 'card', ...s, url: at(`/watch/${slug(s.title)}`) }); }
  }
  blocks.push({ type: 'foot', text: `${host} · an invented page for the Socket mock` });

  const third = [...AD_HOSTS].sort(() => r() - 0.5).slice(0, 3 + r.int(5));
  for (const b of blocks) if (b.type === 'ad' && !third.includes(b.host)) third.push(b.host);
  return { kind, dark: kind === 'video', title, description: paragraph(seeded(url), 1), blocks, third };
}

/* ---------- drawing ---------- */

const CSS = `
:host{all:initial}
.scroll{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;background:#fbfbf9;color:#151515;font:16px/1.55 Georgia,serif;outline:0;container-type:inline-size;scrollbar-width:thin}
.scroll.dark{background:#141414;color:#eee}
.doc{max-width:680px;margin:0 auto;padding:20px 20px 72px}
.doc>*{margin:0 0 16px}
.brand{font:800 14px system-ui,sans-serif;letter-spacing:.18em;text-transform:uppercase;border-bottom:3px solid currentColor;padding-bottom:10px}
.nav{display:flex;gap:18px;font:13px system-ui,sans-serif}
h1{font:800 34px/1.08 system-ui,sans-serif;letter-spacing:-.03em}
h2{font:700 21px/1.2 system-ui,sans-serif;padding-top:10px}
.by,.foot,.site{font:12px ui-monospace,Consolas,monospace;opacity:.6}
a{color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
img{display:block;width:100%;height:220px;object-fit:cover;image-rendering:pixelated;border-radius:8px}
.noimg{border:1px dashed currentColor;padding:14px;font:12px system-ui,sans-serif}
.card{display:flex;gap:14px;align-items:center;text-decoration:none;font:600 15px/1.3 system-ui,sans-serif}
.card img{width:84px;height:84px;flex:none}
.card small{display:block;font-weight:400;opacity:.6}
.result a{display:block;font:700 18px/1.3 system-ui,sans-serif}
.query{border:2px solid currentColor;border-radius:30px;padding:10px 18px;font:16px system-ui,sans-serif}
.ad{background:#e4e4e0;color:#151515;border:1px solid #999;padding:22px;text-align:center;font:700 13px system-ui,sans-serif}
.video{position:relative}
.video button{position:absolute;left:12px;bottom:12px;background:#000;color:#fff;border:1px solid #fff;border-radius:20px;padding:6px 14px;font:600 13px system-ui,sans-serif;cursor:pointer}
.video.playing img{animation:pan 3s ease-in-out infinite alternate}
@keyframes pan{to{object-position:100% 100%;filter:invert(1)}}
.note{background:#eee;color:#111;padding:10px 14px;font:13px system-ui,sans-serif}
.banner{position:sticky;bottom:10px;margin:0 12px;background:#111;color:#fff;border:1px solid #fff;border-radius:14px;padding:14px;font:13px system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:space-between}
.banner button,.cover button{font:700 13px system-ui,sans-serif;border:1px solid currentColor;border-radius:20px;padding:8px 16px;background:#fff;color:#000;cursor:pointer}
.reader .nav,.reader .ad,.reader .banner,.reader .video,.reader .card,.reader .foot,.reader .brand{display:none}
.reader{background:#f4f1ea;color:#111;font-size:19px;line-height:1.7}
.reader.night{background:#0d0d0d;color:#ddd}
.zapping *{cursor:crosshair!important}
.zapping [data-z]:hover{outline:2px dashed currentColor}
.zapped{display:none!important}
.cover{position:absolute;inset:0;background:#000;color:#fff;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;font:16px system-ui,sans-serif;text-align:center;padding:20px}
`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function link(url, text, className, blank) {
  const a = el('a', className, text);
  a.href = url;
  a.dataset.href = url;
  if (blank) a.dataset.blank = '1';
  return a;
}

/* ---------- snapshot ---------- */

const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Traces the laid-out page into SVG: boxes, pictures, then each line of text where it really sits.
function trace(root) {
  const frame = root.getBoundingClientRect();
  const width = Math.round(root.offsetWidth) || 390, height = Math.round(root.offsetHeight) || 700;
  const scale = frame.width / width || 1;
  const box = (r) => ({ x: +((r.left - frame.left) / scale).toFixed(1), y: +((r.top - frame.top) / scale).toFixed(1), w: +(r.width / scale).toFixed(1), h: +(r.height / scale).toFixed(1) });
  const seen = (b) => b.w > 0 && b.h > 0 && b.y < height && b.y + b.h > 0;
  let out = '';
  const walk = (node) => {
    const style = getComputedStyle(node);
    if (style.display === 'none') return;
    const b = box(node.getBoundingClientRect());
    if (seen(b)) {
      const fill = style.backgroundColor;
      const border = parseFloat(style.borderTopWidth), under = parseFloat(style.borderBottomWidth);
      const radius = parseFloat(style.borderTopLeftRadius) || 0;
      if (fill !== 'rgba(0, 0, 0, 0)' || border) out += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${radius}" fill="${fill}"${border ? ` stroke="${style.borderTopColor}" stroke-width="${border}"` : ''}/>`;
      else if (under) out += `<rect x="${b.x}" y="${b.y + b.h - under}" width="${b.w}" height="${under}" fill="${style.borderBottomColor}"/>`;
      if (node.tagName === 'IMG') out += `<image x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="xMidYMid slice" href="${xml(node.src)}"/>`;
    }
    for (const child of node.childNodes) {
      if (child.nodeType === 1) walk(child);
      else if (child.nodeType === 3 && child.data.trim()) text(child, style);
    }
  };
  const text = (node, style) => {
    const range = document.createRange();
    let line = null;
    const flush = () => {
      if (line && seen(line)) {
        const value = style.textTransform === 'uppercase' ? line.t.toUpperCase() : line.t;
        out += `<text x="${line.x}" y="${(line.y + line.h * 0.79).toFixed(1)}" textLength="${(line.right - line.x).toFixed(1)}" lengthAdjust="spacingAndGlyphs" fill="${style.color}" font-family="${xml(style.fontFamily)}" font-size="${style.fontSize}" font-weight="${style.fontWeight}"${style.textDecorationLine === 'underline' ? ' text-decoration="underline"' : ''}>${xml(value)}</text>`;
      }
      line = null;
    };
    for (const m of node.data.matchAll(/\S+/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const b = box(range.getBoundingClientRect());
      if (!b.w) continue;
      if (line && Math.abs(b.y - line.y) < b.h / 2) { line.t += ' ' + m[0]; line.right = b.x + b.w; }
      else { flush(); line = { ...b, right: b.x + b.w, t: m[0] }; }
    }
    flush();
  };
  walk(root);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${out}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/* ---------- the host ---------- */

export function createMockHost() {
  const tabs = new Map();
  const listeners = new Map();
  let blocking = { rules: [], sites: {}, defaults: DEFAULTS };

  const emit = (event, payload) => {
    for (const cb of [...(listeners.get(event) || [])]) {
      try { cb(payload); } catch (error) { console.error(error); }
    }
  };

  function ensure(id, opts = {}) {
    let tab = tabs.get(id);
    if (!tab) {
      tab = { id, private: !!opts.private, stack: [], index: -1, view: null, timers: [], loading: false };
      tabs.set(id, tab);
    }
    return tab;
  }

  const entry = (tab) => tab.stack[tab.index];
  const nav = (tab) => emit('nav', { id: tab.id, canBack: tab.index > 0, canForward: tab.index < tab.stack.length - 1 });
  const later = (tab, ms, fn) => tab.timers.push(setTimeout(fn, ms));
  function cancel(tab) {
    tab.cancelBrake?.();tab.video=null;tab.find=null;
    tab.timers.forEach(clearTimeout);
    tab.timers = [];
    tab.finishZap?.(null);
    tab.finishCover?.('close');
  }

  function breakersFor(url) {
    const host = new URL(url).hostname;
    const sites = blocking.sites || {};
    return { ...DEFAULTS, ...blocking.defaults, ...(sites[host.replace(/^www\./, '')] || sites[host]) };
  }

  const matches = (domain, rules) => rules.some((rule) => domain === rule.domain || domain.endsWith('.' + rule.domain));

  function makeView(tab) {
    if (tab.view) return tab.view;
    const box = el('div');
    box.dataset.mockPage = tab.id;
    Object.assign(box.style, { position: 'fixed', left: '0px', top: '0px', width: '390px', height: '700px', overflow: 'hidden', zIndex: '2147483000', visibility: 'hidden', isolation: 'isolate', textAlign: 'left', userSelect: 'text' });
    const shadow = box.attachShadow({ mode: 'open' });
    const style = el('style', '', CSS);
    const scroll = el('div', 'scroll');
    scroll.tabIndex = 0;
    shadow.append(style, scroll);
    document.documentElement.append(box);
    tab.view = { box, shadow, scroll };

    let queued = false;
    scroll.addEventListener('scroll', () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (entry(tab)) entry(tab).y = scroll.scrollTop;
        emit('scroll', { id: tab.id, y: scroll.scrollTop });
      });
    }, { passive: true });

    const follow = (event) => {
      const a = event.target.closest?.('a[data-href]');
      if (!a) return;
      event.preventDefault();
      if (scroll.classList.contains('zapping')) return;
      const background = event.ctrlKey || event.metaKey || event.button === 1;
      if (background || event.shiftKey || a.dataset.blank) emit('newtab', { url: a.dataset.href, fromId: tab.id, background });
      else go(tab, a.dataset.href);
    };
    scroll.addEventListener('click', follow);
    scroll.addEventListener('auxclick', (e) => { if (e.button === 1) follow(e); });

    // Overscroll at the top, as the iOS shell reports it.
    let from = null, distance = 0;
    scroll.addEventListener('touchstart', (e) => { from = scroll.scrollTop <= 0 ? e.touches[0].clientY : null; distance = 0; }, { passive: true });
    scroll.addEventListener('touchmove', (e) => {
      if (from == null) return;
      const d = e.touches[0].clientY - from;
      if (d > 0 && scroll.scrollTop <= 0) { distance = d; emit('pull', { id: tab.id, distance, state: 'move' }); }
    }, { passive: true });
    const release = (state) => () => {
      if (distance) emit('pull', { id: tab.id, distance, state });
      from = null;
      distance = 0;
    };
    scroll.addEventListener('touchend', release('end'));
    scroll.addEventListener('touchcancel', release('cancel'));

    // Keys pressed while the page has focus belong to the shell, not to the interface around it.
    box.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      let name = null;
      if (mod && e.shiftKey) name = { t: 'reopen-tab', tab: 'prev-tab', r: 'reader', z: 'zap', s: 'split', e: 'trace' }[key];
      else if (mod) name = { t: 'new-tab', w: 'close-tab', l: 'focus-address', r: 'reload', '[': 'back', ']': 'forward', tab: 'next-tab', k: 'command-bar', f: 'find' }[key];
      else if (e.altKey) name = { arrowleft: 'back', arrowright: 'forward' }[key];
      else if (key === 'f5') name = 'reload';
      if (!name) return;
      e.preventDefault();
      e.stopPropagation();
      emit('command', { name });
    });
    return tab.view;
  }

  function render(tab, page, url) {
    const { scroll, shadow } = makeView(tab);
    const power = breakersFor(url);
    const site = new URL(url).hostname;
    const doc = el('div', 'doc');
    const picture = (src, alt) => {
      if (!power.images) return el('div', 'noimg', `Image off: ${alt}`);
      const img = el('img');
      img.src = src;
      img.alt = alt;
      return img;
    };

    if (!power.js) doc.append(el('div', 'note', 'JavaScript is off. Some parts of this page are missing.'));
    page.blocks.forEach((b, i) => {
      let node = null;
      if (b.type === 'brand') node = el('div', 'brand', b.text);
      else if (b.type === 'h1' || b.type === 'h2') node = el(b.type, '', b.text);
      else if (b.type === 'by' || b.type === 'foot') node = el('div', b.type, b.text);
      else if (b.type === 'query') node = el('div', 'query', b.text);
      else if (b.type === 'img') node = picture(b.src, b.alt);
      else if (b.type === 'nav') { node = el('div', 'nav'); node.append(...b.links.map((l) => link(l.url, l.text))); }
      else if (b.type === 'p') {
        node = el('p', '', b.text);
        if (b.link) node.append(' See ', link(b.link.url, b.link.text), '. ', b.after);
      } else if (b.type === 'card') {
        node = link(b.url, null, 'card', b.blank);
        const label = el('span', '', b.title);
        label.append(el('small', '', b.note || (b.blank ? 'opens in a new tab' : new URL(b.url).hostname)));
        node.append(picture(b.art, b.title), label);
      } else if (b.type === 'result') {
        node = el('div', 'result');
        node.append(el('div', 'site', b.site), link(b.url, b.title, '', b.blank), el('div', '', b.text));
      } else if (b.type === 'ad') {
        // an ad survives if ads have power, or if no rule covers its server
        if (power.ads || !matches(b.host, blocking.rules)) node = el('div', 'ad', `SPONSORED · Buy a second, louder thing · ${b.host}`);
      } else if (b.type === 'video') {
        node = el('div', 'video');
        node.append(picture(b.src, 'video'));
        if (power.js) {
          if (power.autoplay) node.classList.add('playing');
          const button = el('button', '', power.autoplay ? 'Pause' : 'Play');
          button.addEventListener('click', () => { button.textContent = node.classList.toggle('playing') ? 'Pause' : 'Play'; });
          node.append(button);
        }
      }
      if (!node) return;
      node.id = `z-${i}`;
      node.dataset.z = '1';
      doc.append(node);
    });
    shadow.querySelector('#custom')?.remove();tab.selection='';
    scroll.onpointerup=()=>{tab.selection=shadow.getSelection?.()?.toString()||''};
    scroll.replaceChildren(doc);

    const consented = power.cookies && (disk.get(COOKIE_KEY) || '').split(' ').includes(site);
    if (power.js && page.kind !== 'search' && !consented) {
      const banner = el('div', 'banner', 'We would like to remember you. Cookies, mostly.');
      const ok = el('button', '', 'Accept');
      ok.addEventListener('click', () => {
        banner.remove();
        if (power.cookies && !tab.private) disk.set(COOKIE_KEY, `${disk.get(COOKIE_KEY) || ''} ${site}`);
      });
      banner.append(ok);
      scroll.append(banner);
    }
    scroll.className = page.dark ? 'scroll dark' : 'scroll';
  }

  // Loads the current history entry.
  function load(tab) {
    cancel(tab);
    const item = entry(tab);
    const { id } = tab;
    const view = makeView(tab);
    const progress = (value, loading = true) => { tab.loading = loading; emit('loading', { id, loading, progress: value }); };
    progress(0.1);
    nav(tab);

    let url = item.url;
    const failing = /\.(invalid|fail)$|(^|\.)offline\./.test(new URL(url).hostname);
    later(tab, 90, () => {
      if (failing) {
        const doc = el('div', 'doc');
        doc.append(el('h1', '', 'No current.'), el('p', '', `Could not reach ${new URL(url).hostname}.`));
        view.scroll.className = 'scroll';
        view.scroll.replaceChildren(doc);
        emit('title', { id, title: new URL(url).hostname });
        emit('error', { id, url, message: 'The server could not be found.' });
        progress(1, false);
        return;
      }
      const page = invent(url);
      tab.page = page;
      render(tab, page, url);
      view.scroll.scrollTop = item.y || 0;
      emit('title', { id, title: page.title });
      progress(0.55);

      const blocked = breakersFor(url).ads ? [] : (page.third || []).filter((d) => matches(d, blocking.rules));
      blocked.forEach((domain, i) => later(tab, 40 + i * 45, () => emit('blocked', { id, count: i + 1, url: `https://${domain}/tag.js` })));
      const slow = breakersFor(url).ads ? 260 : 0; // ads cost time
      later(tab, 200 + slow, () => progress(0.85));
      later(tab, 380 + slow, () => { progress(1, false); nav(tab); });
    });
  }

  // A new navigation: from the interface or from a link.
  function go(tab, raw) {
    let url;
    try { url = new URL(raw); } catch { return; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (entry(tab)?.url !== url.href) {
      tab.stack.splice(tab.index + 1, Infinity, { url: url.href, y: 0 });
      tab.index = tab.stack.length - 1;
    }
    emit('url', { id: tab.id, url: url.href, replace: false });
    load(tab);
  }

  function step(id, by) {
    const tab = tabs.get(id);
    if (!tab || !tab.stack[tab.index + by]) return;
    tab.index += by;
    emit('url', { id, url: entry(tab).url, replace: false });
    load(tab);
  }

  function drop(tab) {
    cancel(tab);
    tab.view?.box.remove();
    tab.view = null;
    tab.page = null;
    tab.loading = false;
  }

  // evaluate() cannot run source under CSP, so it recognises each page script and acts it out.
  function pretend(tab, source) {
    const { scroll, shadow } = tab.view;
    // Only parse the JSON arguments of known page helpers. Never execute source.
    const tail=source.match(/\}\)\((.*)\);\s*\}\)\(\)\s*$/);
    let args=[];try{if(tail)args=JSON.parse('['+tail[1]+']')}catch{}
    const value=args[0];
    if(source.includes('function siteStylePage')){
      if(!value)return null;
      const doc=scroll.querySelector('.doc');
      doc.style.fontSize=value.size+'%';doc.style.fontFamily={mono:'monospace',sans:'sans-serif',serif:'serif'}[value.font]||'';
      scroll.classList.toggle('dark',value.dark||tab.page.dark);
      let custom=shadow.querySelector('#custom');
      if(!custom){custom=el('style');custom.id='custom';shadow.append(custom)}
      custom.textContent=value.css;
      return {active:!!(value.css||value.dark||value.size!==100||value.font!=='site')};
    }
    if(source.includes('function unlockPage')){scroll.style.userSelect=value?'text':'';return {active:!!value}}
    if(source.includes('function videoPage')){
      const video=scroll.querySelector('.video');if(!video)return {found:false};
      const v=tab.video??={found:true,speed:1,loop:false,muted:false,time:0,duration:180};
      if(value?.speed!=null)v.speed=value.speed;
      if(value?.mute!=null)v.muted=value.mute;
      if(value?.seek!=null)v.time=value.seek;
      if(value?.loop!=null)v.loop=value.loop;
      video.querySelector('img')?.style.setProperty('animation-duration',3/v.speed+'s');
      return v;
    }
    if(source.includes('function findPage')){
      const query=String(value||'').toLowerCase(),step=args[1];
      const list=[...scroll.querySelectorAll('p,h1,h2,.card')].filter(x=>query&&step!=='clear'&&x.textContent.toLowerCase().includes(query));
      const i=list.length?step==='first'?0:((tab.find||0)+(step==='prev'?-1:1)+list.length)%list.length:-1;
      tab.find=i;scroll.querySelectorAll('[data-hit]').forEach(x=>{x.style.outline='';delete x.dataset.hit});
      if(i>=0){list[i].dataset.hit='1';list[i].style.outline='3px solid';list[i].scrollIntoView({block:'center'})}
      return {index:i,count:list.length};
    }
    if(source.includes('function highlightPage')){
      const text=tab.selection||shadow.getSelection?.()?.toString();
      return {mark:text?{text,before:'',after:''}:null};
    }
    if(source.includes('function showHighlightsPage')){
      let shown=0;
      scroll.querySelectorAll('p,h1,h2').forEach(x=>{
        const hit=value?.some(m=>x.textContent.includes(m.text));if(hit)shown++;
        x.style.textDecoration=hit?'underline':'';
      });return {shown};
    }
    if(source.includes('function scrollBrakePage')){
      tab.cancelBrake?.();
      if(!value)return 'off';
      return new Promise(resolve=>{
        let last=scroll.scrollTop,travel=0;
        const check=()=>{
          travel+=Math.max(0,scroll.scrollTop-last);last=scroll.scrollTop;
          if(travel>=value*scroll.clientHeight){
            scroll.removeEventListener('scroll',check);
            resolve(pretend(tab,"fuse 'more'"));
          }
        };
        tab.cancelBrake=()=>{scroll.removeEventListener('scroll',check);resolve('off')};
        scroll.addEventListener('scroll',check);
      });
    }
    if (/requestPictureInPicture/.test(source)) return { active: !!shadow.querySelector('.video') };
    if (/wordCount/.test(source) && !/active/.test(source)) {
      return { text:scroll.textContent.slice(0,3000),title: tab.page?.title || '', description: tab.page?.description || '', wordCount: scroll.textContent.split(/\s+/).filter(Boolean).length };
    }
    if (/fuse/i.test(source) && /['"`]more['"`]/.test(source)) {
      return new Promise((resolve) => {
        tab.finishCover?.('close');
        const cover = el('div', 'cover');
        const finish = (answer) => { tab.finishCover = null; cover.remove(); resolve(answer); };
        tab.finishCover = finish;
        const more = el('button', '', '5 more minutes'), close = el('button', '', 'Close');
        more.addEventListener('click', () => finish('more'));
        close.addEventListener('click', () => finish('close'));
        cover.append(el('h1', '', 'The fuse blew.'), el('p', '', new URL(entry(tab).url).hostname), more, close);
        shadow.append(cover);
      });
    }
    if (/socket\.zap['"]/.test(source)) {
      return new Promise((resolve) => {
        tab.finishZap?.(null);
        const done = new AbortController();
        const finish = (result) => { done.abort(); tab.finishZap = null; scroll.classList.remove('zapping'); resolve(result); };
        tab.finishZap = finish;
        scroll.classList.add('zapping');
        scroll.addEventListener('click', (e) => {
          const target = e.target.closest('[data-z], .banner');
          if (!target) return;
          e.preventDefault();
          e.stopPropagation();
          target.classList.add('zapped');
          finish({ selector: target.id ? `#${target.id}` : '.banner' });
        }, { capture: true, signal: done.signal });
        window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); finish(null); } }, { capture: true, signal: done.signal });
      });
    }
    if (/reader/i.test(source) && /active/.test(source)) {
      const active = scroll.classList.toggle('reader');
      scroll.classList.toggle('night', active && /\(\s*['"]dark['"]\s*\)|theme\s*=\s*['"]dark['"]|,\s*['"]dark['"]\s*\)\s*;?\s*$/.test(source));
      return { active };
    }
    const zaps = source.match(/#z-\d+/g);
    if (zaps) {
      for (const selector of zaps) scroll.querySelector(selector)?.classList.add('zapped');
      return null;
    }
    if (/cookie|consent/i.test(source)) shadow.querySelector('.banner')?.remove();
    else if (/autoplay|\.pause\(/i.test(source)) {
      for (const video of scroll.querySelectorAll('.video.playing')) {
        video.classList.remove('playing');
        video.querySelector('button').textContent = 'Play';
      }
    }
    return null;
  }

  async function copy(text) {
    memory.set('clipboard',text);
    try { await navigator.clipboard.writeText(text); return; } catch { /* file:// or no permission */ }
    const area = el('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    try { document.execCommand('copy'); } catch { /* nothing else to try */ }
    area.remove();
  }

  return {
    platform: 'mock',
    async info(){return {version:'2 demo',os:'win32',packaged:false,secrets:true}},
    async zoom(id,step){const t=tabs.get(id);if(!t)return 100;t.percent=step?Math.min(300,Math.max(50,(t.percent||100)+step*10)):100;if(t.view)t.view.scroll.style.zoom=t.percent+'%';return t.percent},
    async mute(id,on){emit('audio',{id,playing:false,muted:on})},
    async print(){window.print()},
    async savePage(id){const t=tabs.get(id);return !!t?.view&&this.saveFile('page.txt',t.view.scroll.innerText)},
    async capture(id){const src=await this.snapshot(id);if(!src)return false;const a=document.createElement('a');a.href=src;a.download='page.png';a.click();return true},
    async isDefault(){return disk.get('mock.default')==='yes'},
    async makeDefault(){disk.set('mock.default','yes')},
    async openFile(kind){return new Promise(resolve=>{
      const f=document.createElement('input');f.type='file';f.accept=kind==='bookmarks'?'.html,.htm':'.json';
      f.oncancel=()=>resolve(null);f.onchange=async()=>{const file=f.files[0];resolve(file&&file.size<=32*1024*1024?{name:file.name,text:await file.text()}:null)};f.click()
    })},
    async saveFile(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);return true},
    logins:{
      entries:[{id:'demo',username:'demo',site:'example.org'}],
      async all(){return this.entries.slice()},
      async list(id){return this.entries.filter(x=>tabs.get(id)?.view?.box.innerText.includes(x.site))},
      async fill(id,key){return (await this.list(id)).some(x=>x.id===key)},
      async save(){return null},async copy(){await copy('demo')},
      async remove(key){this.entries=this.entries.filter(x=>x.id!==key)},
      async import(){return null}
    },
    update:{async check(){return {state:'unsupported'}},async install(){throw Error('Demo build')}},
    async aiKeys(){return Object.fromEntries(['gemini','openai','groq','openrouter','anthropic','custom'].filter(p=>disk.get('mock.has.'+p)==='yes').map(p=>[p,true]))},
    async setAiKey(provider,key){if(!key) throw Error();disk.set('mock.has.'+provider,'yes')},
    async clearAiKey(provider){disk.set('mock.has.'+provider,'no')},
    async ai(provider,{method,body}){
      await new Promise(resolve=>setTimeout(resolve,method==='GET'?250:1500));
      const reply=(data,status=200)=>({status,body:JSON.stringify(data)});
      if(!(await this.aiKeys())[provider]) return reply({},401);
      const data=['pocket','studio'].map(id=>({id:provider+'-'+id}));
      if(method==='GET') return reply({data,models:data.map(m=>({name:'models/'+m.id,supportedGenerationMethods:['generateContent']}))});
      const request=JSON.parse(body);
      const web=request.tools||request.plugins;
      const text='This is a demo reply. Socket keeps your key outside the profile. Questions go to the provider you choose.\n>> How do I switch providers?\n>> What gets backed up?';
      const source={url:'https://developer.apple.com/documentation/security/keychain-services',title:'Keychain Services · Apple Developer'};
      const sources=web?[source]:[];
      return reply({content:[{type:'text',text,citations:sources}],output:[{type:'message',content:[{type:'output_text',text,annotations:sources.map(s=>({...s,type:'url_citation'}))}]}],
        candidates:[{content:{parts:[{text}]},groundingMetadata:{groundingChunks:sources.map(s=>({web:{uri:s.url,title:s.title}}))}}],
        choices:[{message:{content:text,annotations:sources.map(url_citation=>({type:'url_citation',url_citation}))}}]});
    },
    async unlock(reason){return window.confirm('Mock Face ID · '+reason)},
    async clearSiteData(){disk.set(COOKIE_KEY,'');return {restart:false}},
    async paste(){try{return await navigator.clipboard.readText()}catch{return memory.get('clipboard')||''}},
    async createTab(id, opts) { ensure(id, opts); },
    async destroyTab(id) {
      const tab = tabs.get(id);
      if (!tab) return;
      drop(tab);
      tabs.delete(id);
    },
    async navigate(id, url) { go(ensure(id), url); },
    async back(id) { step(id, -1); },
    async forward(id) { step(id, 1); },
    async reload(id) {
      const tab = tabs.get(id);
      if (tab && entry(tab)) load(tab);
    },
    async stop(id) {
      const tab = tabs.get(id);
      if (!tab?.loading) return;
      cancel(tab);
      tab.loading = false;
      emit('loading', { id, loading: false, progress: 1 });
    },
    async show(views) {
      const wanted = new Map(views.map((v) => [v.id, v]));
      for (const tab of tabs.values()) {
        if (!tab.view) continue;
        const v = wanted.get(tab.id);
        const { style } = tab.view.box;
        if (v) {
          Object.assign(style, { left: `${v.rect.x}px`, top: `${v.rect.y}px`, width: `${v.rect.width}px`, height: `${v.rect.height}px`, borderRadius: `${v.radius || 0}px`, visibility: 'visible' });
        } else style.visibility = 'hidden';
      }
    },
    async snapshot(id) {
      const view = tabs.get(id)?.view;
      return view && view.scroll.childElementCount ? trace(view.scroll) : null;
    },
    async sleep(id) {
      const tab = tabs.get(id);
      if (tab) drop(tab);
    },
    async evaluate(id, source) {
      const tab = tabs.get(id);
      return tab?.view && tab.page ? pretend(tab, String(source)) : null;
    },
    async setBlocking(config) {
      blocking = { rules: config?.rules || [], sites: config?.sites || {}, defaults: { ...DEFAULTS, ...config?.defaults } };
    },
    async load() { return disk.get(STORE_KEY) ?? null; },
    async save(json) { disk.set(STORE_KEY, String(json)); },
    copy,
    async share(url) { await copy(url); },
    haptic(kind) {
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.({ light: 8, medium: 18, success: [10, 40, 10] }[kind] || 8);
    },
    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(callback);
      return () => listeners.get(event).delete(callback);
    },
  };
}
