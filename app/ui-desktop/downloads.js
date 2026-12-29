// What is coming down the wire: a button that shows up with the first file, and a ring that fills.
// The shell only reports; finished files are in the Downloads folder.
import { h, svg } from './dom.js';

const size = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1e3)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`);

export function createDownloads(app) {
  const items = new Map(); // key -> the latest report; memory only, so a private tab's files are not written down
  let unseen = false;
  const art = svg('<svg viewBox="0 0 28 28" aria-hidden="true"><circle class="track" cx="14" cy="14" r="12"/><circle class="arc" cx="14" cy="14" r="12" pathLength="1"/><path class="drop" d="M14 8v11M9.500 14.500 14 19l4.500-4.500"/></svg>');
  const button = h('button', { type: 'button', class: 'ib dl', hidden: true, on: { click: () => app.dock.toggle('downloads') } }, art);

  const running = () => [...items.values()].filter((d) => d.state === 'progress');
  /** 0..1 over everything still running, or null when a size is unknown. */
  const part = (list) => (list.every((d) => d.total > 0) ? list.reduce((n, d) => n + d.received, 0) / list.reduce((n, d) => n + d.total, 0) : null);

  function update() {
    if (app.dock?.name === 'downloads') unseen = false;
    button.hidden = !items.size;
    const now = running(), done = now.length ? part(now) : 1;
    button.classList.toggle('busy', !!now.length);
    button.classList.toggle('unknown', done === null);
    button.classList.toggle('unseen', unseen && !now.length);
    art.querySelector('.arc').style.strokeDashoffset = done === null ? 0.7 : 1 - Math.min(1, done);
    button.title = now.length ? `${now.length === 1 ? now[0].name : `${now.length} files`}: ${done === null ? 'saving' : `${Math.floor(done * 100)}%`}` : 'Downloads';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', app.dock?.name === 'downloads');
  }

  function report({ key, name, state, received, total }) {
    const id = String(key ?? name), was = items.get(id)?.state;
    items.set(id, { key: id, name: String(name ?? 'download'), state, received: Number(received) || 0, total: Number(total) || 0 });
    if (state !== 'progress' && was !== state) {
      unseen = true;
      app.feedback(state === 'done' ? `Saved ${name}` : `${name} did not finish`);
    }
    app.render();
  }

  const status = (d) => (d.state === 'done' ? `saved, ${size(d.received)}` : d.state === 'failed' ? 'did not finish' : d.total ? `${size(d.received)} of ${size(d.total)}` : `${size(d.received)} so far`);

  /** Rows for the side panel, newest first. */
  const rows = () => [...items.values()].reverse().map((d) => h('div', { class: `file is-${d.state}` },
    h('b', { title: d.name }, d.name), h('small', {}, status(d)),
    d.state === 'progress' ? h('i', { class: d.total ? '' : 'unknown' }, h('u', { style: { transform: `scaleX(${d.total ? Math.min(1, d.received / d.total) : 0.3})` } })) : null));
  const stamp = () => JSON.stringify([...items.values()]);

  return { button, report, update, rows, stamp };
}
