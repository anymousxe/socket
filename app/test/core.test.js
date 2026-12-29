import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import {
  ENGINES, BLOCK_RULES, calc, cleanUrl, createStore, hostnameOf, isBlocked, resolveInput, suggest,
} from '../core/index.js';

test('engines', () => {
  assert.deepEqual(ENGINES.map((e) => e.id), ['duckduckgo', 'brave', 'startpage', 'google', 'kagi', 'mojeek', 'qwant', 'ecosia']);
  for (const e of ENGINES) assert.match(e.template, /^https:\/\/.*%s/);
});

test('resolveInput: addresses', () => {
  const cases = {
    'example.com': 'https://example.com/',
    '  Example.com/Path?q=1#h ': 'https://example.com/Path?q=1#h',
    'http://example.com': 'http://example.com/',
    'HTTPS://example.com/a b': 'https://example.com/a%20b',
    'localhost:3000': 'http://localhost:3000/',
    '192.168.1.1/admin': 'http://192.168.1.1/admin',
    '[::1]:8080': 'http://[::1]:8080/',
    'example.com:8443/x': 'https://example.com:8443/x',
    'en.wikipedia.org/wiki/Moon': 'https://en.wikipedia.org/wiki/Moon',
    'münchen.de': 'https://xn--mnchen-3ya.de/',
  };
  for (const [input, url] of Object.entries(cases)) {
    assert.deepEqual(resolveInput(input, 'duckduckgo'), { type: 'url', url }, input);
  }
});

test('resolveInput: searches, engines and shortcuts', () => {
  for (const input of ['moon', 'what is node.js', 'node.js', '3.14', 'me@example.com', 'https://a.com is down', 'foo/bar', '999.999.999.999']) {
    assert.equal(resolveInput(input, 'duckduckgo').type, 'search', input);
  }
  assert.equal(resolveInput('a b&c', 'duckduckgo').url, 'https://duckduckgo.com/?q=a%20b%26c');
  assert.match(resolveInput('x', 'google').url, /^https:\/\/www\.google\.com\/search\?q=x$/);
  assert.match(resolveInput('x', 'unknown').url, /duckduckgo/);
  assert.match(resolveInput('w blue moon', 'google').url, /wikipedia\.org.*search=blue%20moon$/);
  assert.match(resolveInput('yt cats', 'google').url, /youtube\.com\/results\?search_query=cats$/);
  assert.match(resolveInput('gh socket', 'google').url, /github\.com\/search\?q=socket/);
  assert.match(resolveInput('r pics', 'google').url, /reddit\.com\/search\/\?q=pics$/);
  assert.match(resolveInput('m berlin', 'google').url, /openstreetmap\.org\/search\?query=berlin$/);
  assert.match(resolveInput('wow moon', 'google').url, /google/);
  assert.deepEqual(resolveInput('   ', 'google'), { type: 'url', url: '' });
});

const HOSTILE = [
  'javascript:alert(1)', 'JavaScript:alert(1)', '  javascript:alert(1)  ', 'java\nscript:alert(1)', 'java\tscript:alert(1)',
  '\u0000javascript:alert(1)', 'javascript://example.com/%0Aalert(1)', 'javascript:1', 'javascript.com:alert(1)',
  'data:text/html,<script>alert(1)</script>', 'data:1', 'DATA:text/html;base64,AAAA', 'file:///etc/passwd', 'file://C:/x',
  'vbscript:msgbox', 'about:blank', 'chrome://settings', 'blob:https://a.com/1', 'view-source:https://a.com',
  'intent://x#Intent;end', 'ftp://a.com/', '//evil.com', '\\\\server\\share', 'http://', 'https:// ', 'http://[', '%', '\ud800',
  'w \ud800', 'r javascript:alert(1)', 'x'.repeat(100000), 'constructor', '__proto__', '', null, undefined, 42, {},
];

test('hostile input only ever becomes an http(s) url', () => {
  for (const input of HOSTILE) {
    for (const engine of ['duckduckgo', 'google', '__proto__', undefined]) {
      const { type, url } = resolveInput(input, engine);
      assert.ok(type === 'url' || type === 'search');
      assert.ok(url === '' || /^https?:\/\//.test(url), `${String(input).slice(0, 40)} -> ${url.slice(0, 60)}`);
      assert.ok(url.length < 20000);
    }
    const state = createStore().state;
    for (const item of suggest(input, state)) {
      if (item.url !== undefined) assert.match(item.url, /^https?:\/\//);
    }
  }
  for (const input of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) {
    assert.equal(resolveInput(input, 'duckduckgo').type, 'search');
  }
});

test('calc parses arithmetic', () => {
  const cases = {
    '2+2': 4, '2 + 3 * 4': 14, '(2+3)*4': 20, '10/4': 2.5, '7-10': -3, '-2^2': -4, '(-2)^2': 4, '2^3^2': 512,
    '2**10': 1024, '0.1+0.2': 0.3, '1,000*3': 3000, '3 x 4': 12, '6×7': 42, '9÷3': 3, '10 % 3': 1, '50% of 200': 100,
    '200 + 10%': 220, '200-25%': 150, '2(3+4)': 14, 'sqrt(16)+1': 5, '√9': 3, '2pi': 6.2831853071796, '1e3+1': 1001,
    '.5*4=': 2, '5': 5,
  };
  for (const [input, value] of Object.entries(cases)) assert.equal(calc(input), value, input);
});

test('calc rejects everything else', () => {
  const bad = [
    '', ' ', 'moon', '1/0', '0/0', '9^9^9', '2+', '*2', '(2+3', '2+3)', '1 2', '1..2', '192.168.0.1', '1,00', '()',
    'alert(1)', 'process.exit()', 'constructor', '__proto__', 'constructor(1)', 'toString', '1;2', '`1`', '2+2; alert(1)',
    'this', 'globalThis', '[1]', '1+"1"', '('.repeat(5000), '-'.repeat(100000) + '1', '1+'.repeat(1000) + '1', null, 7, {},
  ];
  for (const input of bad) assert.equal(calc(input), null, String(input).slice(0, 30));
});

test('core uses no eval, Function or Node modules', async () => {
  const dir = new URL('../core/', import.meta.url);
  for (const file of await readdir(dir)) {
    const source = await readFile(new URL(file, dir), 'utf8');
    assert.doesNotMatch(source, /\beval\s*\(|new Function|\bFunction\s*\(\s*['"`]|from ['"]node:|require\(|\bdocument\./, file);
  }
});

test('cleanUrl strips tracking and leaves the rest alone', () => {
  const cases = [
    ['https://a.com/p?utm_source=x&id=5&UTM_Medium=y&fbclid=z#top', 'https://a.com/p?id=5#top'],
    ['https://a.com/?gclid=1', 'https://a.com/'],
    ['https://a.com/s?q=a+b&x=%2F&msclkid=1', 'https://a.com/s?q=a+b&x=%2F'],
    ['https://youtu.be/abc?si=123&t=42', 'https://youtu.be/abc?t=42'],
    ['https://x.com/u/status/1?s=20&t=abc', 'https://x.com/u/status/1'],
    ['https://www.amazon.de/dp/B000/ref=sr_1_1?qid=1&pd_rd_r=2&th=1', 'https://www.amazon.de/dp/B000?th=1'],
    ['https://a.com/?s=search&t=2&si=1', 'https://a.com/?s=search&t=2&si=1'],
    ['https://a.com', 'https://a.com'],
    ['not a url', 'not a url'],
    ['javascript:alert(1)?utm_source=1', 'javascript:alert(1)?utm_source=1'],
  ];
  for (const [input, output] of cases) assert.equal(cleanUrl(input), output, input);
});

test('hostnameOf', () => {
  assert.equal(hostnameOf('https://WWW.Example.com.:8080/x'), 'www.example.com');
  for (const bad of ['', 'example.com', 'javascript:alert(1)', 'file:///x', null, undefined]) assert.equal(hostnameOf(bad), '');
});

test('block list is sensible', () => {
  const domains = BLOCK_RULES.map((r) => r.domain);
  assert.ok(domains.length >= 300, `${domains.length} rules`);
  assert.equal(new Set(domains).size, domains.length);
  for (const d of domains) assert.match(d, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, d);
  const needed = [
    'stripe.com', 'js.stripe.com', 'paypal.com', 'paypalobjects.com', 'braintreegateway.com', 'adyen.com', 'klarna.com',
    'accounts.google.com', 'apis.google.com', 'gstatic.com', 'googleapis.com', 'imasdk.googleapis.com', 'google.com',
    'recaptcha.net', 'hcaptcha.com', 'connect.facebook.net', 'appleid.cdn-apple.com', 'login.microsoftonline.com',
    'youtube.com', 'googlevideo.com', 'ytimg.com', 'vimeo.com', 'jwplayer.com', 'brightcove.net', 'akamaihd.net',
    'cloudfront.net', 'cloudflare.com', 'jsdelivr.net', 'unpkg.com',
  ];
  for (const host of needed) assert.equal(isBlocked(`https://${host}/x`, 'https://shop.example/'), false, host);
});

test('isBlocked: third party only, subdomains included', () => {
  const page = 'https://news.example/';
  assert.equal(isBlocked('https://doubleclick.net/x', page), true);
  assert.equal(isBlocked('https://stats.g.doubleclick.net/x', page), true);
  assert.equal(isBlocked('wss://ws.hotjar.com/x', page), true);
  assert.equal(isBlocked('https://notdoubleclick.net/x', page), false);
  assert.equal(isBlocked('https://doubleclick.net.evil.example/x', page), false);
  assert.equal(isBlocked('https://static.criteo.net/x', 'https://www.criteo.net/'), false, 'first party');
  assert.equal(isBlocked('https://example.com/x', page), false);
  for (const bad of ['', 'data:,x', 'javascript:1', null]) {
    assert.equal(isBlocked(bad, page), false);
    assert.equal(isBlocked('https://doubleclick.net/', bad), false);
  }
});

function sample() {
  const store = createStore();
  const id = store.tab().id;
  store.visit(id, 'https://moon.example/');
  store.setTitle(id, 'The Moon');
  store.visit(id, 'https://dunes.example/?utm_source=a');
  store.setTitle(id, 'Dunes');
  store.newTab({ url: 'https://radio.example/' });
  store.setTitle(store.tab().id, 'Radio');
  store.toggleBookmark('https://forum.example/', 'Desk club');
  store.newTab();
  return store;
}
const kinds = (items) => items.map((i) => i.kind);

test('suggest: answers, then what Enter would do', () => {
  const { state } = sample();
  const [sum, next] = suggest('12*12', state);
  assert.deepEqual([sum.kind, sum.value, next.kind], ['calc', '144', 'search']);
  assert.equal(suggest('10 km to mi', state)[0].value, '6.21371 mi');
  assert.equal(suggest('100 f in c', state)[0].value, '37.7778 °C');
  assert.equal(suggest('5 in to cm', state)[0].value, '12.7 cm');
  assert.ok(!kinds(suggest('2024', state)).includes('calc'), 'a lone number is not a sum');
  assert.ok(!kinds(suggest('5 kg to km', state)).includes('convert'));
  assert.equal(suggest('w moon', state)[0].kind, 'shortcut');
  assert.equal(suggest('example.com', state)[0].kind, 'url');
  assert.equal(suggest('hello', state)[0].detail, 'Search DuckDuckGo');
});

test('suggest: tabs, bookmarks, history, actions and limit', () => {
  const { state } = sample();
  const radio = suggest('radio', state);
  assert.ok(radio.find((i) => i.kind === 'tab' && i.tabId));
  assert.equal(radio.filter((i) => i.url === 'https://radio.example/').length, 1, 'no duplicate rows');
  assert.ok(suggest('desk', state).some((i) => i.kind === 'bookmark'));
  const moon = suggest('the moon', state).find((i) => i.kind === 'history');
  assert.equal(moon.url, 'https://moon.example/');
  assert.ok(suggest('new', state).some((i) => i.kind === 'action' && i.action === 'new-tab'));
  assert.ok(suggest('reader', state).some((i) => i.action === 'reader'));
  assert.ok(suggest('', state).length > 0);
  assert.ok(!kinds(suggest('', state)).includes('search'));
  assert.equal(suggest('e', state, { limit: 2 }).length, 2);
  assert.ok(suggest('e', state).length <= 8);
  assert.deepEqual(suggest('x', null).map((i) => i.kind), ['search']);
});

test('suggest: private tabs stay out of sight from normal ones', () => {
  const store = sample();
  const normal = store.tab().id;
  const secret = store.newTab({ url: 'https://secret.example/', private: true }).id;
  store.selectTab(normal);
  assert.ok(!suggest('secret', store.state).some((i) => i.tabId === secret));
  store.newTab({ private: true });
  assert.ok(suggest('secret', store.state).some((i) => i.tabId === secret));
});

test('search engines you add yourself', async () => {
  const { createStore, resolveInput, customEngine } = await import('../core/index.js');
  const mine = customEngine({ name: 'Mine', template: 'example.com/s?q=%s', key: 'mn' });
  assert.equal(mine.template, 'https://example.com/s?q=%s');
  assert.equal(customEngine({ name: 'No slot', template: 'https://example.com/' }), null);
  assert.equal(customEngine({ name: 'Bad', template: 'javascript:alert(%s)' }), null);
  assert.equal(resolveInput('mn two words', 'duckduckgo', [mine]).url, 'https://example.com/s?q=two%20words');
  assert.equal(resolveInput('cats', mine.id, [mine]).url, 'https://example.com/s?q=cats');
  const store = createStore();
  store.setSetting('engines', [mine]);
  store.setSetting('engine', mine.id);
  assert.equal(createStore(store.serialize()).state.settings.engine, mine.id);
  store.setSetting('engines', []);
  assert.equal(store.state.settings.engine, 'duckduckgo');
});
