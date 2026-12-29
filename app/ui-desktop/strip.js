// The power strip: every tab is a plug. Pull one out a little and it sleeps, pull it onto the page and it opens beside.
import { h, icon, iconButton, letterOf, face, svg } from './dom.js';
import { Spring, drag, clamp, FEEL } from './motion.js';
import { createMenu } from './menu.js';

const PITCH = 46, PAD = 8, OUT = 13;

export function createStrip(app) {
  const side = document.getElementById('side'), rows = new Map();
  const body = h('div', { class: 'body' }), run = h('div', { class: 'run', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Tabs' }, body), list = h('div', { class: 'outlets' }, run);
  const spare = h('button', { type: 'button', class: 'spare', title: 'New tab (Ctrl T)', on: { click: () => app.newTab() } }, h('i', {}, icon('plus')), h('span', {}, 'New tab'));
  const rocker = h('button', { type: 'button', class: 'rocker', role: 'switch', 'aria-label': 'Master switch: sleep every other tab', on: { click: () => app.master() } }, h('i', {}));
  const load = h('div', { class: 'load' }, h('b', {}), h('small', {}));
  const foldBtn = iconButton('side', 'Fold the strip (Ctrl B)', () => fold());
  const grip = h('div', { class: 'side-grip', 'aria-hidden': 'true' }), menu = createMenu(app);
  run.append(spare);
  side.append(
    h('div', { class: 'side-head' }, h('span', { class: 'word' }, face(), 'socket'), foldBtn),
    list,
    h('div', { class: 'side-foot' }, rocker, load, iconButton('history', 'History and bookmarks (Ctrl H)', () => app.dock.toggle('library')), iconButton('gear', 'Settings (Ctrl ,)', () => app.run('settings'))),
    grip);

  const bodySpring = new Spring({ h: PITCH }, ({ h: v }) => { body.style.height = `${v}px`; }, FEEL.soft);
  const spareSpring = new Spring({ y: PAD }, ({ y }) => { spare.style.transform = `translateY(${y}px)`; }, FEEL.soft);
  let started = false;

  function makeRow(t, index) {
    const letter = h('i', { class: 'letter' }), name = h('span', { class: 'name' });
    const close = h('button', { type: 'button', class: 'x', tabindex: -1, 'aria-label': 'Close tab', on: { click: (e) => { e.stopPropagation(); app.closeTab(t.id); } } }, icon('close'));
    const group=h('button',{class:'group-label',hidden:true,on:{click:e=>{e.stopPropagation();app.collapse(app.store.state.phone.groups.find(g=>g.id===app.tab(t.id).group))}}});
    const audio=h('button',{class:'audio',hidden:true,on:{click:e=>{e.stopPropagation();app.host.mute(t.id,!app.fact(t.id).muted).catch(()=>app.feedback('Couldn’t change audio'))}}});
    const plug = h('div', { class: 'plug', role: 'tab', tabindex: -1 }, h('span', { class: 'prongs' }), letter, group, name, audio, close);
    const el = h('div', { class: 'row' }, h('i', { class: 'led' }), h('i', { class: 'slot' }), h('div', { class: 'bay' }, plug)), row = { el, plug, group, audio, letter, name, close, id: t.id, rest: 0, held: false };
    row.spring = new Spring({ y: PAD + index * PITCH, x: started ? 70 : 0, o: started ? 0 : 1 }, ({ y, x, o }) => { el.style.transform = `translateY(${y}px)`; plug.style.transform = `translateX(${x}px)`; el.style.opacity = o; app.cords?.draw(); }, FEEL.bounce);
    row.spring.set({});
    plug.addEventListener('click', () => app.activate(t.id));
    plug.addEventListener('dblclick', () => { if (app.stage.kind(t.id) !== 'start') app.tab(t.id)?.asleep ? app.activate(t.id) : app.sleep(t.id); });
    plug.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); app.closeTab(t.id); } });
    plug.addEventListener('pointerdown', (e) => { if (e.button === 1) e.preventDefault(); });
    plug.addEventListener('contextmenu', (e) => { e.preventDefault(); menu.open(e.clientX, e.clientY, tabMenu(t.id)); });
    plug.addEventListener('keydown', (e) => keys(e, t.id));
    grab(row); return row;
  }
  function tabMenu(id) {
    const t = app.tab(id), n = app.node(id), { tabs, currentId } = app.store.state;
    return [
      t.asleep ? ['Plug back in', () => app.activate(id), 'bolt'] : ['Put to sleep', () => app.sleep(id), 'moon', !n.url],
      ['Open beside this page', () => app.openSplit(currentId, id), 'split', id === currentId || !!app.partner(id)],
      ['See its Trace', () => { app.activate(id); app.trace.open(); }, 'trace'],
      ...(app.host.mute&&n.url?[[app.fact(id).muted?'Unmute':'Mute',()=>app.host.mute(id,!app.fact(id).muted).catch(()=>app.feedback('Couldn’t change audio')),'play']]:[]),
      ['Tab group…',()=>app.group(id),'side'],
      ['Duplicate', () => app.newTab({ url: n.url, isPrivate: t.private }), 'copy'],
      null,
      ['Close the others', () => { tabs.filter((x) => x.id !== id).map((x) => x.id).forEach((x) => app.closeTab(x)); app.activate(id); app.feedback('Closed the others', 'Reopen last', app.reopen); }, 'close', tabs.length < 2],
      ['Close', () => app.closeTab(id), 'close'],
    ];
  }
  function keys(e, id) {
    const tabs = shown(), i = tabs.findIndex((t) => t.id === id);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); app.moveTab(id,app.store.state.tabs.indexOf(tabs[clamp(to,0,tabs.length-1)])); }
    else if (to !== undefined && !e.ctrlKey) { e.preventDefault(); rows.get(tabs[clamp(to, 0, tabs.length - 1)].id)?.plug.focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); app.activate(id); }
    else if (e.key === 'Delete') { e.preventDefault(); app.closeTab(id); }
  }

  /* ---------- grabbing a plug: up and down to sort, right to pull it out, further to open beside ---------- */
  function grab(row) {
    let base = 0, index = 0, index0 = 0, mode = '', ghost = null, popped = false, side0 = null;
    drag(row.plug, {
      down: (e) => !e.target.closest('button'),
      start(g) { base = row.spring.x.y; index = index0 = app.store.state.tabs.findIndex((t) => t.id === row.id); mode = Math.abs(g.dy) > Math.abs(g.dx) ? 'sort' : 'pull'; popped = !!app.tab(row.id).asleep; row.held = true; row.el.classList.add('held'); row.spring.halt(); },
      move(g) {
        const outside = g.x > app.stage.sideWidth() + 14;
        if (outside && !ghost) {
          ghost = h('div', { class: 'plug ghost' }, h('span', { class: 'prongs' }), h('i', { class: 'letter' }, row.letter.textContent), h('span', { class: 'name' }, row.name.textContent));
          document.body.append(ghost); row.el.classList.add('away'); app.stage.hold('drag'); mode = 'beside'; app.moveTab(row.id, index0); index = index0;
        } else if (!outside && ghost) { ghost.remove(); ghost = null; row.el.classList.remove('away'); app.stage.endAim(); app.stage.release('drag'); mode = 'pull'; }
        if (ghost) { ghost.style.transform = `translate(${g.x - 40}px,${g.y - 19}px) rotate(${clamp(g.vx * 0.006, -9, 9)}deg)`; side0 = app.stage.aimAt(g.x, g.y); return; }
        if (mode === 'pull' && Math.abs(g.dy) > PITCH * 0.7) mode = 'sort';
        if (mode === 'sort') {
          const visible=shown(),n = visible.length, y = clamp(base + g.dy, PAD - 10, PAD + (n - 1) * PITCH + 10), to = clamp(Math.round((y - PAD) / PITCH), 0, n - 1);
          row.spring.set({ y, x: row.rest });
          const target=app.store.state.tabs.indexOf(visible[to]);if(target!==index){index=target;app.moveTab(row.id,target)}
        } else {
          const d = g.dx + (popped ? OUT + 24 : 0), x = d < 0 ? d * 0.12 : d < 30 ? d * 0.3 : 9 + (d - 30) * 0.75; // the prongs hold on, then let go
          row.el.classList.toggle('free', d >= 30);
          row.spring.set({ x });
        }
      },
      end(g) {
        const x = row.spring.x.x; row.held = false; row.el.classList.remove('held', 'away', 'free');
        if (ghost) {
          ghost.remove(); ghost = null; app.stage.endAim();
          if (side0 && !g.cancelled) {
            const { currentId, tabs } = app.store.state;
            let mate = row.id === currentId ? app.partner(row.id) ?? tabs.filter((t) => t.id !== row.id).sort((a, b) => b.lastUsed - a.lastUsed)[0]?.id : currentId;
            if (!mate) { mate = app.store.newTab().id; }
            side0 === 'left' ? app.openSplit(row.id, mate) : app.openSplit(mate, row.id);
            app.activate(row.id);
          }
          app.stage.release('drag');
        } else if (mode === 'pull' && !g.cancelled) {
          if (x > 24 && !app.tab(row.id).asleep && app.node(row.id).url) app.sleep(row.id);
          else if (x < 6 && popped) app.activate(row.id);
        }
        side0 = null; settle(row, app.store.state.tabs.findIndex((t) => t.id === row.id));
      },
    });
  }
  const settle = (row, i) => row.spring.to({ y: PAD + i * PITCH, x: row.rest, o: 1 }, FEEL.bounce);

  /* ---------- drawing ---------- */
  function shown(){
    const {tabs,phone,currentId}=app.store.state;
    const collapsed=new Set(phone.groups.filter(g=>g.collapsed).map(g=>g.id));
    const seen=new Set(),active=app.tab(currentId)?.group;
    return tabs.filter(t=>!collapsed.has(t.group)||(t.group===active?t.id===currentId:!seen.has(t.group)&&seen.add(t.group)));
  }
  function update() {
    const { tabs, currentId } = app.store.state, mate = app.partner(currentId);
    side.style.width = `${app.stage.sideWidth()}px`; side.classList.toggle('rail', app.stage.sideWidth() <= 96);
    for (const [id, row] of rows) if (!app.has(id)) { rows.delete(id); row.el.classList.add('gone'); row.spring.to({ x: 90, o: 0 }, FEEL.snap).then(() => row.el.remove()); }
    const view=shown(),ids=new Set(view.map(t=>t.id));
    for(const row of rows.values())row.el.hidden=!ids.has(row.id);
    view.forEach((t, i) => {
      let row = rows.get(t.id); if (!row) { row = makeRow(t, i); rows.set(t.id, row); run.append(row.el); }
      const n = app.node(t.id), f = app.fact(t.id), title = app.titleOf(t.id), on = t.id === currentId;
      const group=app.store.state.phone.groups.find(g=>g.id===t.group);
      row.group.hidden=!group;
      if(group){row.group.textContent=(group.collapsed?'▸ ':'▾ ')+group.name;row.group.title=(group.collapsed?'Expand ':'Collapse ')+group.name}
      row.audio.hidden=!app.host.mute||!(f.playing||f.muted);
      row.audio.textContent=f.muted?'×♪':'♪';row.audio.title=f.muted?'Unmute':'Mute';
      if (row.name.textContent !== title) row.name.textContent = title;
      const letter = n.url ? letterOf(app.hostnameOf(n.url), title) : '';
      if (row.mark !== letter) { row.mark = letter; row.letter.replaceChildren(letter || face()); }
      row.plug.title = app.stage.sideWidth() <= 96 ? title : '';
      row.plug.setAttribute('aria-selected', on); row.plug.setAttribute('aria-label', `${title}${t.asleep ? ', asleep' : ''}`); row.plug.tabIndex = on ? 0 : -1;
      row.el.className = `row${on ? ' on' : ''}${t.id === mate ? ' mate' : ''}${t.asleep ? ' asleep' : ''}${t.private ? ' private' : ''}${f.loading ? ' busy' : ''}${row.held ? ' held' : ''}`;
      row.rest = t.asleep ? OUT : 0;
      const g = row.spring.goal, y = PAD + i * PITCH;
      if (!row.held && (g.y !== y || g.x !== row.rest || g.o !== 1)) settle(row, i);
    });
    const height = PAD * 2 + (view.length + 1) * PITCH - 8, y = PAD + view.length * PITCH;
    run.style.height = `${height}px`;
    if (started) { bodySpring.to({ h: height }); spareSpring.to({ y }); } else { bodySpring.set({ h: height }); spareSpring.set({ y }); started = true; }
    const awake = tabs.filter((t) => !t.asleep).length, asleep = tabs.length - awake;
    rocker.setAttribute('aria-checked', app.masterOn());
    load.firstChild.textContent = `${awake} live`; load.lastChild.textContent = (asleep ? `${asleep} asleep` : (awake < app.store.state.settings.maxAwake ? (app.store.state.settings.maxAwake-awake)+' free' : 'full'));
    if (update.seen !== currentId) { update.seen = currentId; const top = PAD + view.findIndex((t) => t.id === currentId) * PITCH; if (top < list.scrollTop) list.scrollTop = top - PAD; else if (top + PITCH > list.scrollTop + list.clientHeight) list.scrollTop = top + PITCH + PAD - list.clientHeight; }
  }
  /** Where a cord leaves its plug. */
  function anchor(id) {
    const row = rows.get(id); if (!row) return null;
    const box = list.getBoundingClientRect(), at = (y) => clamp(box.top + y + 19 - list.scrollTop, box.top + 14, box.bottom - 14);
    return { x: app.stage.sideWidth() - 8 - row.rest + row.spring.x.x, y: at(row.spring.x.y), goal: at(row.spring.goal.y) };
  }
  list.addEventListener('scroll', () => app.cords.update(), { passive: true });
  run.addEventListener('dblclick', (e) => { if (e.target === run) app.newTab(); });

  /* ---------- width ---------- */
  function fold() { app.prefs.rail = !app.prefs.rail; app.keep(); app.render(); }
  let width0 = 0;
  drag(grip, { slop: 2, start() { width0 = app.stage.sideWidth(); app.stage.hold('side'); grip.classList.add('held'); },
    move(g) { const w = width0 + g.dx; app.prefs.rail = w < 150; if (!app.prefs.rail) app.prefs.side = clamp(w, 200, 420); app.render(); },
    end() { grip.classList.remove('held'); app.keep(); app.render(); setTimeout(() => app.stage.release('side'), 30); } });
  grip.addEventListener('dblclick', fold);

  /* ---------- drop a link on the strip and it becomes a tab ---------- */
  side.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].some((t) => t === 'text/uri-list' || t === 'text/plain')) { e.preventDefault(); side.classList.add('catching'); } });
  side.addEventListener('dragleave', (e) => { if (!side.contains(e.relatedTarget)) side.classList.remove('catching'); });
  side.addEventListener('drop', (e) => { e.preventDefault(); side.classList.remove('catching'); const text = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).split('\n')[0].trim(); if (text) app.submit(text, 'background'); });

  return { reset(){for(const row of rows.values())row.el.remove();rows.clear();update.seen=null},update, anchor, fold, closeMenu: menu.close };
}
