// Shared by every game; pack.mjs copies it into each html file.
const $ = (s) => document.querySelector(s);
const G = (() => {
  const top = window.parent === window;
  const send = (type, extra) => { if (!top) window.parent.postMessage(Object.assign({ socketGame: 1, type }, extra), '*'); };
  let hooks = {}, started = false, pending = null, timer = 0, last = 0, endBack = null;
  const api = { paused: false, rm: false };

  const flush = () => {
    clearTimeout(timer); timer = 0;
    if (pending === null) return;
    const state = pending; pending = null; last = Date.now();
    if (JSON.stringify(state).length < 20000) send('save', { state });
  };
  // At most one save every 400 ms, and always the newest one.
  api.save = (state) => { pending = state; if (!timer) timer = setTimeout(flush, Math.max(0, 400 - (Date.now() - last))); };
  api.score = (value, best) => send('score', { value, best });
  api.buzz = (kind) => send('haptic', { kind: kind || 'light' });
  api.exit = () => { flush(); send('exit'); };

  api.int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  api.ints = (a, len, lo, hi) => Array.isArray(a) && a.length === len && a.every((v) => api.int(v, lo, hi));
  api.shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

  api.stat = (label, value) => {
    let el = document.getElementById('s-' + label);
    if (!el) {
      el = document.createElement('div'); el.className = 'stat'; el.id = 's-' + label;
      el.append(document.createElement('small'), document.createElement('span'));
      el.firstChild.textContent = label;
      $('header').append(el);
    }
    el.lastChild.textContent = value;
  };

  api.button = (label, fn, cls) => {
    const b = document.createElement('button');
    b.className = 'btn ' + (cls || ''); b.textContent = label; b.onclick = () => fn(b);
    $('footer').append(b);
    return b;
  };

  // A board of buttons; arrows move between them, Enter and Space press them.
  api.grid = (parent, cols, rows, press, label) => {
    const el = document.createElement('div');
    el.className = 'board';
    el.style.gridTemplateColumns = `repeat(${cols},var(--c))`;
    const cells = [];
    for (let i = 0; i < cols * rows; i++) {
      const b = document.createElement('button');
      b.className = 'cell'; b.tabIndex = i ? -1 : 0;
      b.setAttribute('aria-label', label ? label(i) : `row ${(i / cols | 0) + 1} column ${i % cols + 1}`);
      b.onclick = () => { focusCell(i, false); press(i); };
      el.append(b); cells.push(b);
    }
    const focusCell = (i, move) => { cells.forEach((c, k) => { c.tabIndex = k === i ? 0 : -1; }); if (move) cells[i].focus(); };
    el.addEventListener('keydown', (e) => {
      const i = cells.indexOf(document.activeElement), x = i % cols, y = i / cols | 0;
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (i < 0 || !d) return;
      e.preventDefault();
      focusCell((y + d[1] + rows) % rows * cols + (x + d[0] + cols) % cols, true);
    });
    parent.prepend(el);
    return { el, cells };
  };

  // Largest square cell that lets cols x rows fit inside the stage.
  api.fit = (el, cols, rows, reserve, max) => {
    const m = $('main'), gap = parseFloat(getComputedStyle(el).rowGap) || 0;
    const w = m.clientWidth - 16 - 10 - gap * (cols - 1), h = m.clientHeight - 12 - 10 - gap * (rows - 1) - (reserve || 0);
    el.style.setProperty('--c', Math.max(16, Math.floor(Math.min(w / cols, h / rows, max || 64))) + 'px');
  };

  api.end = (title, text, label, again) => {
    api.done();
    const box = document.createElement('div'), h = document.createElement('h2'), p = document.createElement('p'), nav = document.createElement('nav');
    h.textContent = title; p.textContent = text;
    const mk = (t, fn, cls) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = t; b.onclick = fn; nav.append(b); return b; };
    const go = mk(label, () => { api.done(); again(); }, '');
    mk('Board', () => { api.done(); }, 'ghost');
    mk('Unplug', api.exit, 'ghost');
    box.append(h, p, nav);
    const end = $('#end'); end.append(box); end.hidden = false;
    endBack = document.activeElement;
    go.focus({ preventScroll: true });
  };
  api.done = () => { const end = $('#end'); if (end.hidden) return; end.hidden = true; end.textContent = ''; if (endBack && endBack.isConnected) endBack.focus(); };

  api.init = (h) => {
    hooks = h;
    const begin = (m) => {
      started = true;
      document.documentElement.dataset.theme = m.theme === 'light' ? 'light' : 'dark';
      api.rm = !!m.reducedMotion;
      document.body.classList.toggle('rm', api.rm);
      api.done();
      hooks.start(m.state && typeof m.state === 'object' ? m.state : null);
      if (hooks.resize) hooks.resize();
    };
    window.addEventListener('message', (e) => {
      const m = e.data;
      if (e.source !== window.parent || !m || m.socketGame !== 1) return;
      if (m.type === 'start') begin(m);
      else if (m.type === 'pause') { api.paused = true; if (hooks.pause) hooks.pause(); flush(); }
      else if (m.type === 'resume') { api.paused = false; if (hooks.resume) hooks.resume(); }
    });
    window.addEventListener('resize', () => { if (started && hooks.resize) hooks.resize(); });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { if (!$('#end').hidden) api.done(); else api.exit(); } else if (hooks.key && !e.ctrlKey && !e.metaKey) hooks.key(e);
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    send('ready');
    setTimeout(() => { if (!started) begin({}); }, top ? 0 : 1500);
  };
  return api;
})();
