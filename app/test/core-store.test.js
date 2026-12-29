import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, DEFAULT_BREAKERS } from '../core/index.js';

const A = 'https://a.example/';
const B = 'https://b.example/';
const C = 'https://c.example/';
const D = 'https://d.example/';
const urls = (tree) => [tree.node.url, tree.children.map(urls)];

test('a fresh store has one start page and the documented shape', () => {
  const { state } = createStore();
  assert.equal(state.tabs.length, 1);
  const [tab] = state.tabs;
  assert.deepEqual(Object.keys(tab).sort(), ['asleep', 'atId', 'id', 'lastUsed', 'private', 'rootId']);
  assert.equal(state.currentId, tab.id);
  assert.deepEqual(state.nodes[tab.atId], { id: tab.atId, tabId: tab.id, url: '', title: '', parent: null, kids: [] });
  assert.deepEqual(state.settings, {
    engine: 'duckduckgo', engines: [], theme: 'dark', defaults: { ...DEFAULT_BREAKERS }, maxAwake: 6, setupDone: false,
  });
  assert.deepEqual(DEFAULT_BREAKERS, { ads: false, js: true, images: true, autoplay: false, cookies: false });
});

test('corrupt saved data never throws and always leaves a usable store', () => {
  const inputs = [
    null, undefined, '', 'not json', '{', 'null', '1', '"x"', '[]', '{}', 42, {},
    '{"tabs":5,"nodes":[],"history":{},"pins":"x","sites":[1],"settings":7}',
    '{"tabs":[null,1,"a",{}],"nodes":{"n1":null}}',
    '{"tabs":[{"id":"t1","rootId":"nope","atId":"nope"}],"nodes":{}}',
    '{"tabs":[{"id":"__proto__","rootId":"constructor","atId":"toString"}],"nodes":{}}',
    '{"tabs":[{"id":"t1","rootId":"constructor","atId":"x"}]}',
    '{"history":[null,{"url":5},{"url":"javascript:alert(1)"}],"sites":{"__proto__":{"ads":true}},"timers":{"a":"x","b":-1}}',
    '{"settings":{"engine":"evil","theme":"<x>","maxAwake":1e99,"defaults":{"ads":"yes"},"setupDone":1}}',
  ];
  for (const input of inputs) {
    const store = createStore(input);
    assert.ok(store.tab(), String(input));
    assert.ok(store.node(), String(input));
    assert.equal(store.state.settings.engine, 'duckduckgo');
    assert.equal(store.state.settings.maxAwake, 6);
    assert.equal(store.state.settings.defaults.ads, false);
    assert.equal(store.state.history.length, 0);
    assert.deepEqual(store.state.sites, {});
    assert.deepEqual(store.state.timers, {});
    store.visit(store.tab().id, A);
    assert.equal(store.node().url, A);
  }
  assert.equal({}.ads, undefined);
});

test('loading drops cycles, orphans and hostile urls from the tree', () => {
  const store = createStore(JSON.stringify({
    tabs: [
      { id: 't1', rootId: 'n1', atId: 'n4', private: false },
      { id: 't2', rootId: 'n5', atId: 'n5', private: true },
    ],
    nodes: {
      n1: { url: 'javascript:alert(1)', title: 'bad', kids: ['n2', 'n3', 'n1', 'missing'] },
      n2: { url: A, title: 'A', kids: ['n1', 'n2'] },
      n3: { url: 'data:text/html,x', kids: ['n4'] },
      n4: { url: B, kids: [] },
      n5: { url: C, kids: [] },
      n9: { url: D, kids: [] },
    },
  }));
  assert.equal(store.state.tabs.length, 1);
  assert.deepEqual(urls(store.tree('t1')), ['', [[A, []]]]);
  assert.equal(store.tab('t1').atId, 'n1');
  assert.deepEqual(Object.keys(store.state.nodes).sort(), ['n1', 'n2']);
});

test('state survives a round trip and new ids do not collide', () => {
  const store = createStore();
  const id = store.tab().id;
  store.visit(id, A);
  store.setTitle(id, 'Alpha');
  store.visit(id, B);
  store.back(id);
  const second = store.newTab({ url: C });
  store.togglePin(A, 'Alpha');
  store.toggleBookmark(B, 'Beta');
  store.setSetting('engine', 'brave');
  store.setSetting('theme', 'light');
  store.setSetting('setupDone', true);
  store.setSetting('defaults', { images: false, junk: true });
  store.setBreaker(A, 'ads', true);
  store.addZap(A, '#banner');
  store.setTimer(B, 15);
  store.selectTab(id);

  const again = createStore(store.serialize());
  const comparable = (s) => {
    const saved = JSON.parse(s.serialize());
    for (const tab of saved.tabs) delete tab.asleep; // restarting puts background tabs to sleep
    return saved;
  };
  assert.deepEqual(comparable(again), comparable(store));
  assert.equal(again.state.currentId, id);
  assert.equal(again.tab(id).asleep, false);
  assert.equal(again.tab(second.id).asleep, true, 'other tabs have no page view after a restart');
  assert.equal(again.forward(id), B);
  assert.deepEqual(again.state.zaps, { 'a.example': ['#banner'] });
  assert.deepEqual(again.state.timers, { 'b.example': 15 });
  const fresh = again.newTab();
  assert.ok(![id, second.id].includes(fresh.id));
  assert.equal(new Set(Object.keys(again.state.nodes)).size, Object.keys(again.state.nodes).length);
  assert.equal(again.node(second.id).url, C);
});

test('private tabs are never serialized, nor anything they did', () => {
  const store = createStore();
  const open = store.tab().id;
  store.visit(open, A);
  store.setBreaker(A, 'js', false);
  const secret = store.newTab({ url: 'https://secret-root.test/', private: true });
  store.visit(secret.id, 'https://secret-next.test/path');
  store.setTitle(secret.id, 'SECRET TITLE');
  store.visit(secret.id, 'https://secret-redirect.test/', { replace: true });
  store.setBreaker('https://secret-root.test/', 'ads', true);
  store.addZap('https://secret-next.test/', '.secret-zap');
  store.setTimer('https://secret-next.test/', 10);
  store.setBreaker(A, 'ads', true); // change made while private to a site already saved

  const json = store.serialize();
  assert.doesNotMatch(json, /secret/i);
  const saved = JSON.parse(json);
  assert.equal(saved.tabs.length, 1);
  assert.equal(saved.currentId, open);
  assert.deepEqual(saved.sites, { 'a.example': { js: false } });
  assert.equal(store.state.history.length, 1);
  assert.equal(store.breakersFor('https://secret-root.test/x').ads, true, 'still applies for this session');

  store.closeTab(secret.id);
  assert.equal(store.reopenTab(), null, 'a closed private tab cannot be reopened');
  assert.doesNotMatch(store.serialize(), /secret/i);
});

test('only private tabs open: nothing about them is saved', () => {
  const store = createStore();
  const first = store.tab().id;
  store.newTab({ url: 'https://hidden.test/', private: true });
  store.closeTab(first);
  assert.doesNotMatch(store.serialize(), /hidden/);
  const again = createStore(store.serialize());
  assert.equal(again.state.tabs.length, 1);
  assert.equal(again.tab().private, false);
  assert.equal(again.node().url, '');
});

test('Trace: parent moves up, child moves down, anything else branches', () => {
  const store = createStore();
  const id = store.tab().id;
  const a = store.visit(id, A);
  const b = store.visit(id, B);
  assert.equal(b.parent, a.id);
  assert.equal(store.visit(id, A).id, a.id, 'visiting the parent url moves up');
  assert.equal(store.visit(id, B).id, b.id, 'visiting the child url moves down');
  store.visit(id, A);
  const c = store.visit(id, C);
  assert.equal(c.parent, a.id);
  assert.deepEqual(a.kids, [b.id, c.id]);
  assert.deepEqual(urls(store.tree(id)), ['', [[A, [[B, []], [C, []]]]]]);

  assert.equal(store.back(id), A);
  assert.equal(store.canForward(id), true);
  assert.equal(store.forward(id), C, 'forward follows the branch you came from');
  assert.equal(store.jump(id, b.id), B);
  assert.equal(store.back(id), A);
  assert.equal(store.forward(id), B);
  assert.equal(store.back(id), A);
  assert.equal(store.back(id), '', 'the start page is a real stop');
  assert.equal(store.canBack(id), false);
  assert.equal(store.back(id), null);
  assert.equal(store.forward(id), A);
  assert.equal(store.jump(id, 'nope'), null);
  assert.equal(store.jump(id, 'constructor'), null);
  assert.equal(store.jump(id, store.newTab().atId), null, 'a node from another tab');
});

test('visit ignores reloads and non-web urls, and normalises addresses', () => {
  const store = createStore();
  const id = store.tab().id;
  const a = store.visit(id, 'https://A.example');
  assert.equal(a.url, A);
  assert.equal(store.visit(id, A), a);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'about:blank', 'nonsense', null]) {
    assert.equal(store.visit(id, bad), a);
  }
  assert.equal(Object.keys(store.state.nodes).length, 2);
  assert.equal(store.visit('gone', A), null);
});

test('replace rewrites the page in place and in history', () => {
  const store = createStore();
  const id = store.tab().id;
  const first = store.visit(id, 'http://a.example/', { replace: true });
  assert.notEqual(first.parent, null, 'the start page is never overwritten');
  const node = store.visit(id, A, { replace: true });
  assert.equal(node.id, first.id);
  assert.deepEqual(store.state.history.map((h) => h.url), [A]);

  const login = store.visit(id, B);
  const back = store.visit(id, A, { replace: true }); // redirect back to the parent
  assert.equal(back.id, first.id);
  assert.equal(store.state.nodes[login.id], undefined);
  assert.equal(store.canForward(id), false);
});

test('titles land on the node and in history, not on the start page', () => {
  const store = createStore();
  const id = store.tab().id;
  store.setTitle(id, 'stale');
  assert.equal(store.node().title, '');
  store.visit(id, A);
  store.setTitle(id, 'x'.repeat(9000));
  assert.equal(store.node().title.length, 500);
  assert.equal(store.state.history[0].title.length, 500);
  store.setTitle(id, undefined);
  store.setTitle('gone', 'x');
});

test('a very long browsing session stays bounded', () => {
  const store = createStore();
  const id = store.tab().id;
  for (let i = 0; i < 700; i++) store.visit(id, `https://a.example/${i}`);
  assert.ok(Object.keys(store.state.nodes).length <= 300);
  assert.equal(store.node().url, 'https://a.example/699');
  assert.equal(store.tree(id).node.parent, null);
  assert.equal(createStore(store.serialize()).node().url, 'https://a.example/699');
});

test('six stay awake and the least recently used sleeps', () => {
  const store = createStore();
  const ids = [store.tab().id];
  assert.deepEqual(store.wakeTab(ids[0]), []);
  for (let i = 0; i < 5; i++) {
    ids.push(store.newTab().id);
    assert.deepEqual(store.wakeTab(ids.at(-1)), []);
  }
  store.selectTab(ids[0]); // the first tab is now recent, so the second is oldest
  ids.push(store.newTab().id);
  assert.deepEqual(store.wakeTab(ids[6]), [ids[1]]);
  assert.equal(store.tab(ids[1]).asleep, true);
  assert.equal(store.state.tabs.filter((t) => !t.asleep).length, 6);

  store.selectTab(ids[1]);
  assert.equal(store.tab().asleep, true, 'selecting does not wake, so the interface can tell');
  assert.deepEqual(store.wakeTab(ids[1]), [ids[2]]);
  assert.equal(store.state.tabs.filter((t) => !t.asleep).length, 6);
  assert.deepEqual(store.wakeTab('gone'), []);
});

test('maxAwake is honoured and the current tab is never put to sleep', () => {
  const store = createStore();
  const a = store.tab().id;
  const b = store.newTab().id;
  const c = store.newTab().id;
  store.setSetting('maxAwake', 1);
  store.selectTab(a);
  assert.deepEqual(store.wakeTab(b).sort(), [c]);
  assert.equal(store.tab(a).asleep, false);
  store.sleepTab(b);
  assert.equal(store.tab(b).asleep, true);
  store.sleepTab('gone');
});

test('closing keeps one tab, undo restores, reopen works', () => {
  const store = createStore();
  const id = store.tab().id;
  store.visit(id, A);
  store.visit(id, B);
  const tree = JSON.stringify(store.tree(id));

  const undo = store.closeTab(id);
  assert.equal(store.state.tabs.length, 1);
  assert.equal(store.node().url, '');
  assert.deepEqual(Object.values(store.state.nodes).map((n) => n.url), ['']);
  undo();
  assert.equal(store.state.tabs.length, 1, 'the stand-in tab is removed');
  assert.equal(store.state.currentId, id);
  assert.equal(JSON.stringify(store.tree(id)), tree);
  undo();
  assert.equal(store.state.tabs.length, 1);
  assert.equal(store.reopenTab(), null, 'already restored');

  const other = store.newTab({ url: C });
  store.closeTab(id);
  assert.equal(store.state.currentId, other.id);
  assert.equal(store.reopenTab().id, id);
  assert.equal(store.state.currentId, id);
  assert.equal(store.tab().asleep, false);
  assert.equal(store.back(id), A);
  assert.equal(store.reopenTab(), null);
  store.closeTab('gone')();
});

test('undo of a background tab keeps the selection and its place', () => {
  const store = createStore();
  const a = store.tab().id;
  const b = store.newTab({ url: B }).id;
  const c = store.newTab({ url: C }).id;
  const undo = store.closeTab(b);
  undo();
  assert.deepEqual(store.state.tabs.map((t) => t.id), [a, b, c]);
  assert.equal(store.state.currentId, c);
  assert.equal(store.tab(b).asleep, true);
});

test('breakers merge over defaults and reset', () => {
  const store = createStore();
  store.setBreaker(A, 'ads', true);
  assert.deepEqual(store.breakersFor(`${A}deep?x=1`), { ...DEFAULT_BREAKERS, ads: true });
  assert.deepEqual(store.state.sites, { 'a.example': { ads: true } });
  store.setBreaker(A, 'ads', false);
  assert.deepEqual(store.state.sites, {});
  store.setBreaker(A, 'js', false);
  store.resetSite(A);
  assert.deepEqual(store.breakersFor(A), { ...DEFAULT_BREAKERS });
  store.setBreaker('javascript:alert(1)', 'js', false);
  store.setBreaker(A, 'nope', true);
  store.setBreaker('http://__proto__/', 'ads', true);
  assert.deepEqual(store.state.sites, {});
  assert.deepEqual(store.breakersFor('http://constructor/'), { ...DEFAULT_BREAKERS });
  store.breakersFor(A).ads = true;
  assert.equal(store.state.settings.defaults.ads, false);
});

test('zaps, timers, marks, settings and history', () => {
  const store = createStore();
  store.addZap(A, '.ad');
  store.addZap(A, '.ad');
  store.addZap(A, '');
  store.addZap('http://constructor/', 'div');
  assert.deepEqual(store.state.zaps, { 'a.example': ['.ad'], constructor: ['div'] });
  store.clearZaps(A);
  assert.equal(store.state.zaps['a.example'], undefined);

  store.setTimer(A, 20);
  assert.equal(store.state.timers['a.example'], 20);
  store.setTimer(A, null);
  assert.deepEqual(store.state.timers, {});

  assert.equal(store.togglePin(A, 'A'), true);
  assert.equal(store.togglePin('https://a.example', 'A'), false);
  assert.equal(store.togglePin('javascript:alert(1)', 'x'), false);
  store.toggleBookmark(B, 'B');
  assert.deepEqual(store.state.bookmarks, [{ url: B, title: 'B' }]);
  assert.deepEqual(store.state.pins, []);

  store.setSetting('engine', 'nope');
  store.setSetting('constructor', 'x');
  store.setSetting('maxAwake', 0);
  assert.equal(store.state.settings.engine, 'duckduckgo');
  assert.equal(store.state.settings.maxAwake, 6);

  const id = store.tab().id;
  store.visit(id, A);
  store.visit(id, B);
  assert.deepEqual(store.state.history.map((h) => h.url), [B, A], 'newest first');
  store.closeTab(store.newTab({ url: C }).id);
  store.clearHistory();
  assert.deepEqual(store.state.history, []);
  assert.equal(store.reopenTab(), null);
});

test('subscribers hear changes, can leave, and cannot break the store', (t) => {
  t.mock.method(console, 'error', () => {});
  const store = createStore();
  let calls = 0;
  store.subscribe(() => { throw new Error('boom'); });
  const off = store.subscribe(() => calls++);
  store.visit(store.tab().id, A);
  assert.equal(calls, 1);
  store.visit(store.tab().id, A);
  store.sleepTab('gone');
  assert.equal(calls, 1, 'no change, no call');
  off();
  store.newTab();
  assert.equal(calls, 1);
});

test('mashing close on the last tab leaves no stray blank tab after reopening', () => {
  const store = createStore();
  store.visit(store.tab().id, 'https://example.com/');
  store.closeTab(store.tab().id);
  store.closeTab(store.tab().id); // the blank stand-in, which makes another one
  store.reopenTab();
  assert.equal(store.state.tabs.length, 1);
  assert.equal(store.node().url, 'https://example.com/');
});
