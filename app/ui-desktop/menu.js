import { h, icon } from './dom.js';
import { Spring, FEEL, clamp } from './motion.js';

export function createMenu(app) {
  const over = document.getElementById('over');
  let shade = null, back = null;
  function close() { if (!shade) return; shade.remove(); shade = null; app.stage.release('menu'); back?.focus?.(); }
  function open(x, y, items) {
    close(); back = document.activeElement; app.stage.hold('menu');
    const box = h('div', { class: 'menu', role: 'menu' }, items.map((it) => it === null ? h('hr') : h('button', { type: 'button', role: 'menuitem', disabled: !!it[3], on: { click: () => { back = null; close(); it[1](); } } }, icon(it[2]), it[0])));
    shade = h('div', { class: 'catch', on: { pointerdown: (e) => { if (!box.contains(e.target)) close(); }, contextmenu: (e) => e.preventDefault(), keydown: (e) => {
      const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); }
    } } }, box);
    over.append(shade);
    box.style.left = `${clamp(x, 8, innerWidth - box.offsetWidth - 8)}px`; box.style.top = `${clamp(y, 8, innerHeight - box.offsetHeight - 8)}px`;
    new Spring({ s: 0.92, o: 0 }, ({ s, o }) => { box.style.transform = `scale(${s})`; box.style.opacity = o; }, FEEL.snap).to({ s: 1, o: 1 });
    box.querySelector('button:not(:disabled)')?.focus();
  }
  return { open, close };
}
