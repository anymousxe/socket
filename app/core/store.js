import {readPhone, marks, relocate} from './phone.js';
// The whole browser state. `store.state` keeps the same object identity and is mutated in place.
import { ENGINES, MAX_ENGINES, customEngine, hostnameOf, normalizeUrl } from './url.js';

export const DEFAULT_BREAKERS = Object.freeze({ ads: false, js: true, images: true, autoplay: false, cookies: false });

const BREAKER_KEYS = Object.keys(DEFAULT_BREAKERS);
const THEMES = ['dark', 'light', 'system'];
const MAX_HISTORY = 2000;
const MAX_NODES_PER_TAB = 300;
const MAX_TABS = 500;
const MAX_CLOSED = 25;
const MAX_MARKS = 1000;
const MAX_ZAPS = 200;
const MAX_TITLE = 500;
const MAX_SELECTOR = 1000;
const MAX_MINUTES = 1440;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const validId = (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v) && v !== '__proto__';
const validKey = (v) => typeof v === 'string' && v !== '' && v !== '__proto__';
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);
const titleOf = (v) => (typeof v === 'string' ? v.slice(0, MAX_TITLE) : '');
const finite = (v, fallback) => (Number.isFinite(v) ? v : fallback);

function pickBreakers(value) {
  const out = {};
  if (isObject(value)) {
    for (const key of BREAKER_KEYS) if (typeof value[key] === 'boolean') out[key] = value[key];
  }
  return out;
}

function cleanSelectors(value) {
  const good = list(value).filter((s) => typeof s === 'string' && s.trim() && s.length <= MAX_SELECTOR);
  return [...new Set(good)].slice(0, MAX_ZAPS);
}

function cleanMinutes(value) {
  return Number.isFinite(value) && value > 0 ? Math.min(MAX_MINUTES, Math.max(1, Math.round(value))) : null;
}

const validMaxAwake = (v) => Number.isInteger(v) && v >= 1 && v <= 50;

const SETTINGS = {
  // Own engines come first: the chosen engine may be one of them.
  engines: (v) => (Array.isArray(v) ? [...new Map(v.map(customEngine).filter(Boolean).map((e) => [e.id, e])).values()].slice(0, MAX_ENGINES) : undefined),
  engine: (v, settings) => ([...ENGINES, ...settings.engines].some((e) => e.id === v) ? v : undefined),
  theme: (v) => (THEMES.includes(v) ? v : undefined),
  maxAwake: (v) => (validMaxAwake(v) ? v : undefined),
  setupDone: (v) => (typeof v === 'boolean' ? v : undefined),
};

export function createStore(savedJson) {
  const state = {
    tabs: [],
    nodes: {},
    currentId: null,
    history: [],
    pins: [],
    bookmarks: [],
    settings: { engine: 'duckduckgo', engines: [], theme: 'dark', defaults: { ...DEFAULT_BREAKERS }, maxAwake: 6, setupDone: false },
    sites: {},
    zaps: {},
    timers: {},
  };
  const forwardOf = new Map(); // node id -> the child last left, for going forward again
  const closed = [];
  const spares = new Set(); // blank tabs made only because the last tab was closed
  const listeners = new Set();
  // Site settings touched from a private tab: host -> the value to save instead (undefined = none).
  const unsaved = { sites: new Map(), zaps: new Map(), timers: new Map() };
  let sequence = 0;
  let clock = 0;

  const tick = () => (clock = Math.max(clock + 1, Date.now()));
  const findTab = (id) => state.tabs.find((t) => t.id === id) ?? null;
  const currentTab = () => findTab(state.currentId);
  const nodesOf = (tabId) => Object.values(state.nodes).filter((n) => n.tabId === tabId);

  function newId(prefix) {
    let id;
    do id = `${prefix}${++sequence}`;
    while (prefix === 'n' ? Object.hasOwn(state.nodes, id) : findTab(id));
    return id;
  }

  function changed() {
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch (error) {
        console.error(error);
      }
    }
  }

  function addNode(tabId, url, parent) {
    const node = { id: newId('n'), tabId, url, title: '', parent, kids: [] };
    state.nodes[node.id] = node;
    return node;
  }

  function addTab(url, isPrivate) {
    const id = newId('t');
    const root = addNode(id, url, null);
    const tab = { id, rootId: root.id, atId: root.id, asleep: false, private: isPrivate, lastUsed: tick() };
    state.tabs.push(tab);
    return tab;
  }

  function removeNode(node) {
    const parent = node.parent && state.nodes[node.parent];
    if (parent) parent.kids = parent.kids.filter((k) => k !== node.id);
    forwardOf.delete(node.id);
    delete state.nodes[node.id];
  }

  // Old side branches go first; a single long chain loses its oldest page instead.
  function prune(tab) {
    const nodes = nodesOf(tab.id);
    let count = nodes.length;
    while (count > MAX_NODES_PER_TAB) {
      const leaf = Object.values(state.nodes).find((n) => n.tabId === tab.id && !n.kids.length && n.id !== tab.atId);
      if (leaf) {
        removeNode(leaf);
      } else {
        const root = state.nodes[tab.rootId];
        const next = state.nodes[root.kids[0]];
        next.parent = null;
        tab.rootId = next.id;
        root.kids = [];
        removeNode(root);
      }
      count--;
    }
  }

  function record(tab, node) {
    if (!state.phone.history || tab.private || !node.url) return;
    const top = state.history[0];
    if (top?.url === node.url) {
      top.time = Date.now();
      if (node.title) top.title = node.title;
      return;
    }
    state.history.unshift({ url: node.url, title: node.title, time: Date.now() });
    if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
  }

  // A redirect leaves only its destination behind.
  function rewriteHistory(tab, oldUrl, node) {
    if (tab.private || !state.phone.history) return;
    const entry = state.history.slice(0, 10).find((h) => h.url === oldUrl);
    if (!entry) return record(tab, node);
    entry.url = node.url;
    entry.title = node.title;
  }

  function moveTo(tab, node) {
    tab.atId = node.id;
    tab.lastUsed = tick();
    changed();
    return node.url;
  }

  // ---- closing and bringing back ----

  const isPristine = (tab) => {
    const root = state.nodes[tab.rootId];
    return root.url === '' && !root.kids.length;
  };

  function restore(entry, select) {
    if (entry.done) return false;
    entry.done = true;
    const at = closed.indexOf(entry);
    if (at >= 0) closed.splice(at, 1);
    for (const node of entry.nodes) state.nodes[node.id] = node;
    state.tabs.splice(Math.min(entry.index, state.tabs.length), 0, entry.tab);
    // Drop any untouched blank tab that was opened only because the last one was closed. Closing that
    // blank tab makes another, so it need not be the one this entry left behind.
    for (const id of spares) {
      const spare = findTab(id);
      if (spare && isPristine(spare)) {
        for (const node of nodesOf(id)) removeNode(node);
        state.tabs.splice(state.tabs.indexOf(spare), 1);
      }
      spares.delete(id);
    }
    if (select || !currentTab()) {
      state.currentId = entry.tab.id;
      entry.tab.asleep = false;
      entry.tab.lastUsed = tick();
    } else {
      entry.tab.asleep = true; // its page view was destroyed
    }
    return true;
  }

  // ---- per-site settings ----

  function editSite(map, url, edit) {
    const host = hostnameOf(url);
    if (!validKey(host)) return;
    const snapshot = () => JSON.stringify(own(state[map], host));
    const before = snapshot();
    const next = edit(own(state[map], host));
    if (next === undefined) delete state[map][host];
    else state[map][host] = next;
    if (snapshot() === before) return;
    if (!currentTab()?.private) unsaved[map].delete(host);
    else if (!unsaved[map].has(host)) unsaved[map].set(host, before);
    changed();
  }

  function savedSiteMap(map) {
    const out = { ...state[map] };
    for (const [host, json] of unsaved[map]) {
      if (json === undefined) delete out[host];
      else out[host] = JSON.parse(json);
    }
    return out;
  }

  function toggleMark(marks, url, title) {
    const href = normalizeUrl(url);
    if (!href) return false;
    const at = marks.findIndex((m) => m.url === href);
    if (at >= 0) marks.splice(at, 1);
    else if (marks.length < MAX_MARKS) marks.push({ url: href, title: titleOf(title) });
    else return false;
    changed();
    return at < 0;
  }

  const store = {
    state,

    newTab({ url, private: isPrivate = false } = {}) {
      const previous = currentTab();
      if (previous) previous.lastUsed = tick();
      const tab = addTab(normalizeUrl(url) ?? '', Boolean(isPrivate));
      state.currentId = tab.id;
      record(tab, state.nodes[tab.atId]);
      changed();
      return tab;
    },

    closeTab(id) {
      const tab = findTab(id);
      if (!tab) return () => {};
      const index = state.tabs.indexOf(tab);
      const wasCurrent = state.currentId === id;
      const nodes = nodesOf(id);
      state.tabs.splice(index, 1);
      for (const node of nodes) delete state.nodes[node.id];
      const entry = { tab, nodes, index, wasCurrent, done: false };
      if (!state.tabs.length) {
        const spare = addTab('', false);
        spares.add(spare.id);
        state.currentId = spare.id;
      } else if (wasCurrent) {
        const next = state.tabs[Math.min(index, state.tabs.length - 1)];
        state.currentId = next.id;
        next.lastUsed = tick();
      }
      if (!tab.private && (nodes.length > 1 || nodes[0].url)) {
        closed.push(entry);
        if (closed.length > MAX_CLOSED) closed.shift();
      }
      changed();
      return () => {
        if (restore(entry, wasCurrent)) changed();
      };
    },

    reopenTab() {
      const entry = closed.at(-1);
      if (!entry) return null;
      restore(entry, true);
      changed();
      return entry.tab;
    },

    selectTab(id) {
      const tab = findTab(id);
      if (!tab) return;
      const previous = currentTab();
      if (previous) previous.lastUsed = tick();
      tab.lastUsed = tick();
      if (previous === tab) return;
      state.currentId = id;
      changed();
    },

    tab(id = state.currentId) {
      return findTab(id);
    },

    node(tabId) {
      const tab = store.tab(tabId);
      return tab ? state.nodes[tab.atId] : null;
    },

    visit(tabId, url, { replace = false } = {}) {
      const tab = findTab(tabId);
      if (!tab) return null;
      const at = state.nodes[tab.atId];
      const target = url === '' ? '' : normalizeUrl(url);
      if (target === null || target === at.url) return at;

      const parent = at.parent ? state.nodes[at.parent] : null;
      let node;
      if (replace && at.url && target) {
        const oldUrl = at.url;
        at.url = target;
        node = at;
        // A redirect onto a page already next to this one joins it.
        const twin = !at.kids.length && parent &&
          (parent.url === target ? parent : parent.kids.map((k) => state.nodes[k]).find((k) => k !== at && k.url === target));
        if (twin) {
          removeNode(at);
          tab.atId = twin.id;
          node = twin;
        }
        rewriteHistory(tab, oldUrl, node);
      } else {
        if (parent && parent.url === target) {
          node = parent;
          forwardOf.set(parent.id, at.id);
        } else {
          node = at.kids.map((k) => state.nodes[k]).find((k) => k.url === target);
          if (!node) {
            node = addNode(tab.id, target, at.id);
            at.kids.push(node.id);
          }
          forwardOf.set(at.id, node.id);
        }
        tab.atId = node.id;
        prune(tab);
        record(tab, node);
      }
      changed();
      return node;
    },

    setTitle(tabId, title) {
      const tab = findTab(tabId);
      if (!tab || typeof title !== 'string') return;
      const node = state.nodes[tab.atId];
      const value = titleOf(title);
      if (!node.url || node.title === value) return;
      node.title = value;
      if (!tab.private && state.phone.history) {
        const entry = state.history.slice(0, 50).find((h) => h.url === node.url);
        if (entry) entry.title = value;
      }
      changed();
    },

    canBack(tabId) {
      return Boolean(store.node(tabId)?.parent);
    },

    back(tabId) {
      const tab = store.tab(tabId);
      const node = tab && state.nodes[tab.atId];
      if (!node?.parent) return null;
      forwardOf.set(node.parent, node.id);
      return moveTo(tab, state.nodes[node.parent]);
    },

    canForward(tabId) {
      return Boolean(store.node(tabId)?.kids.length);
    },

    forward(tabId) {
      const tab = store.tab(tabId);
      const node = tab && state.nodes[tab.atId];
      if (!node?.kids.length) return null;
      const last = forwardOf.get(node.id);
      return moveTo(tab, state.nodes[node.kids.includes(last) ? last : node.kids.at(-1)]);
    },

    jump(tabId, nodeId) {
      const tab = store.tab(tabId);
      const node = tab && own(state.nodes, nodeId);
      if (!node || node.tabId !== tab.id) return null;
      for (let n = node; n.parent; n = state.nodes[n.parent]) forwardOf.set(n.parent, n.id);
      return moveTo(tab, node);
    },

    tree(tabId) {
      const tab = store.tab(tabId);
      if (!tab) return null;
      const build = (id) => ({ node: state.nodes[id], children: state.nodes[id].kids.map(build) });
      return build(tab.rootId);
    },

    sleepTab(id) {
      const tab = findTab(id);
      if (!tab || tab.asleep) return;
      tab.asleep = true;
      changed();
    },

    wakeTab(id) {
      const tab = findTab(id);
      if (!tab) return [];
      tab.asleep = false;
      tab.lastUsed = tick();
      const awake = state.tabs.filter((t) => !t.asleep);
      const victims = awake
        .filter((t) => t !== tab && t.id !== state.currentId)
        .sort((a, b) => a.lastUsed - b.lastUsed)
        .slice(0, Math.max(0, awake.length - state.settings.maxAwake));
      for (const victim of victims) victim.asleep = true;
      changed();
      return victims.map((t) => t.id);
    },

    breakersFor(url) {
      return { ...state.settings.defaults, ...own(state.sites, hostnameOf(url)) };
    },

    setBreaker(url, key, value) {
      if (!BREAKER_KEYS.includes(key)) return;
      editSite('sites', url, (site) => {
        const next = { ...site, [key]: Boolean(value) };
        if (next[key] === state.settings.defaults[key]) delete next[key];
        return Object.keys(next).length ? next : undefined;
      });
    },

    resetSite(url) {
      editSite('sites', url, () => undefined);
    },

    setSetting(key, value) {
      if (key === 'defaults') {
        Object.assign(state.settings.defaults, pickBreakers(value));
      } else {
        const next = own(SETTINGS, key)?.(value, state.settings);
        if (next === undefined) return;
        state.settings[key] = next;
        if(key==='engines') state.phone=readPhone(state.phone,next);
        if (key === 'engines' && ![...ENGINES, ...next].some((e) => e.id === state.settings.engine)) state.settings.engine = ENGINES[0].id;
      }
      changed();
    },

    togglePin(url, title) {
      return toggleMark(state.pins, url, title);
    },

    toggleBookmark(url, title) {
      return toggleMark(state.bookmarks, url, title);
    },

    addZap(url, selector) {
      editSite('zaps', url, (selectors) => {
        const next = cleanSelectors([...list(selectors), selector]);
        return next.length ? next : undefined;
      });
    },

    clearZaps(url) {
      editSite('zaps', url, () => undefined);
    },

    setTimer(url, minutes) {
      editSite('timers', url, () => cleanMinutes(minutes) ?? undefined);
    },

    updatePhone(patch) {
      const {games,...rest}=state.phone;
      const next=readPhone({...rest,...patch},state.settings.engines);
      if(!Object.hasOwn(patch,'games')) next.games=games;
      state.phone=next;
      changed();
    },
    setMarks(kind,items) {
      if(!['pins','bookmarks','later','archive'].includes(kind)) return;
      state[kind]=marks(items,kind);
      changed();
    },
    moveMark(kind,i,j) {store.setMarks(kind,relocate(state[kind],i,j))},
    groupTab(id,group) {
      const t=findTab(id);
      if(!t) return;
      if(state.phone.groups.some(g=>g.id===group)) t.group=group;
      else delete t.group;
      changed();
    },
    closeMany(ids,group) {
      const before=state.phone.groups;
      const undo=ids.map(id=>store.closeTab(id));
      if(group) store.updatePhone({groups:before.filter(g=>g.id!==group)});
      return ()=>{
        if(group&&!state.phone.groups.some(g=>g.id===group)) store.updatePhone({groups:[...state.phone.groups,before.find(g=>g.id===group)]});
        while(undo.length) undo.pop()();
      };
    },
    archiveOld(now=Date.now()){
      const days=state.phone.days;
      if(!days) return [];
      const old=state.tabs.filter(t=>!t.private && t.id!==state.currentId && store.node(t.id).url && now-t.lastUsed>=days*86400000);
      const entries=old.map(t=>store.node(t.id));
      if(entries.length) store.setMarks('archive',[...entries,...state.archive]);
      old.forEach(t=>store.closeTab(t.id));
      return old.map(t=>t.id);
    },
    clearHistory(since=-Infinity) {
      state.history=state.history.filter(h=>h.time<since);
      closed.length = 0;
      changed();
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    serialize() {
      const tabs = state.tabs.filter((t) => !t.private);
      const ids = new Set(tabs.map((t) => t.id));
      const nodes = Object.fromEntries(Object.entries(state.nodes).filter(([, n]) => ids.has(n.tabId)));
      const current = ids.has(state.currentId)
        ? state.currentId
        : [...tabs].sort((a, b) => b.lastUsed - a.lastUsed)[0]?.id ?? null;
      return JSON.stringify({
        version: 1,
        phone: state.phone, later:state.later, archive:state.archive,
        tabs,
        nodes,
        currentId: current,
        forward: [...forwardOf].filter(([id]) => Object.hasOwn(nodes, id)),
        history: state.history,
        pins: state.pins,
        bookmarks: state.bookmarks,
        settings: state.settings,
        sites: savedSiteMap('sites'),
        zaps: savedSiteMap('zaps'),
        timers: savedSiteMap('timers'),
      });
    },
  };

  load(savedJson);
  return store;

  // ---- loading: trust nothing in the saved file ----

  function load(json) {
    let saved = null;
    try {
      saved = typeof json === 'string' ? JSON.parse(json) : null;
    } catch {
      saved = null;
    }
    if (!isObject(saved)) saved = {};

    const settings = isObject(saved.settings) ? saved.settings : {};
    for (const [key, check] of Object.entries(SETTINGS)) {
      const value = check(settings[key], state.settings);
      if (value !== undefined) state.settings[key] = value;
    }
    Object.assign(state.settings.defaults, pickBreakers(settings.defaults));

    state.phone=readPhone(saved.phone,state.settings.engines);
    loadTabs(saved);

    for (const entry of list(saved.history)) {
      if (state.history.length >= MAX_HISTORY) break;
      const url = normalizeUrl(entry?.url);
      if (url) state.history.push({ url, title: titleOf(entry.title), time: finite(entry.time, 0) });
    }
    for(const k of ['pins','bookmarks','later','archive']) state[k]=marks(saved[k],k);

    const siteMap = (key, clean) => {
      if (!isObject(saved[key])) return;
      for (const [host, value] of Object.entries(saved[key])) {
        const next = validKey(host) && hostnameOf('https://'+host)===host ? clean(value) : null;
        if (next !== null) state[key][host] = next;
      }
    };
    siteMap('sites', (v) => {
      const breakers = pickBreakers(v);
      return Object.keys(breakers).length ? breakers : null;
    });
    siteMap('zaps', (v) => {
      const selectors = cleanSelectors(v);
      return selectors.length ? selectors : null;
    });
    siteMap('timers', cleanMinutes);
  }

  function loadTabs(saved) {
    const source = isObject(saved.nodes) ? saved.nodes : {};
    for (const t of list(saved.tabs)) {
      if (state.tabs.length >= MAX_TABS) break;
      if (!isObject(t) || t.private || !validId(t.id) || findTab(t.id) || !validId(t.rootId)) continue;
      if (!isObject(own(source, t.rootId)) || Object.hasOwn(state.nodes, t.rootId)) continue;

      // Walk down from the root so cycles, orphans and shared children cannot get in.
      const queue = [[t.rootId, null]];
      for (let i = 0; i < queue.length && i < MAX_NODES_PER_TAB; i++) {
        const [id, parent] = queue[i];
        if (!validId(id) || Object.hasOwn(state.nodes, id)) continue;
        const raw = own(source, id);
        if (!isObject(raw)) continue;
        const url = raw.url === '' ? '' : normalizeUrl(raw.url);
        if (url === null && parent) continue;
        state.nodes[id] = { id, tabId: t.id, url: url ?? '', title: url ? titleOf(raw.title) : '', parent, kids: [] };
        if (parent) state.nodes[parent].kids.push(id);
        for (const kid of list(raw.kids)) if (queue.length < MAX_NODES_PER_TAB * 2) queue.push([kid, id]);
      }

      const atId = validId(t.atId) && own(state.nodes, t.atId)?.tabId === t.id ? t.atId : t.rootId;
      // Nothing has a page view yet, so every tab starts asleep (the current one is woken below).
      state.tabs.push({ id: t.id, rootId: t.rootId, atId, asleep: true, private: false, lastUsed: Math.max(0,Math.min(Date.now()+60000,finite(t.lastUsed, 0))), ...(state.phone.groups.some(g=>g.id===t.group)?{group:t.group}:{}) });
    }

    for (const id of [...state.tabs.map((t) => t.id), ...Object.keys(state.nodes)]) {
      const n = Number(/^[tn](\d{1,12})$/.exec(id)?.[1] ?? 0);
      sequence = Math.max(sequence, n);
    }
    clock = state.tabs.reduce((max, t) => Math.max(max, Math.min(t.lastUsed, Date.now())), 0);

    for (const pair of list(saved.forward)) {
      const [from, to] = list(pair);
      if (validId(from) && own(state.nodes, from)?.kids.includes(to)) forwardOf.set(from, to);
    }

    if (!state.tabs.length) {
      state.currentId = addTab('', false).id;
      return;
    }
    const current = findTab(saved.currentId) ?? [...state.tabs].sort((a, b) => b.lastUsed - a.lastUsed)[0];
    current.asleep = false;
    state.currentId = current.id;
  }
}
