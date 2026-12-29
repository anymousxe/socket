import test from 'node:test';
import assert from 'node:assert/strict';
import * as pages from '../pages/index.js';

const { internals } = pages;
const scripts = {
  reader: pages.readerScript('dark'),
  zap: pages.zapScript(),
  applyZaps: pages.applyZapsScript(['#ad', '.x > p']),
  cookie: pages.cookieScript(),
  autoplay: pages.autoplayScript(),
  fuse: pages.fuseBlownScript('example.com', 10),
  pip: pages.pipScript(),
  pageText: pages.pageTextScript(),
  siteStyle: pages.siteStyleScript({ dark: true, size: 120, font: 'serif', css: 'p{color:red}' }),
  unlock: pages.unlockScript(true),
  video: pages.videoScript({ speed: 2 }),
  find: pages.findScript('word'),
  highlight: pages.highlightScript(),
  showHighlights: pages.showHighlightsScript([{ text: 'a', before: '', after: '' }]),
  scrollBrake: pages.scrollBrakeScript(10, 'example.com'),
};

test('every script is one expression both shells can run', () => {
  for (const [name, source] of Object.entries(scripts)) {
    assert.ok(source.startsWith('('), `${name}: "return " + source must not hit ASI`);
    assert.ok(!source.trimEnd().endsWith(';'), `${name}: no trailing semicolon`);
    // Compiles as an expression (WKWebView: return await <source>) without running.
    assert.doesNotThrow(() => new Function(`return async () => await ${source}`), name);
  }
});

test('no script injects HTML, evals, or loads anything', () => {
  for (const [name, source] of Object.entries(scripts)) {
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|\bfetch\(|XMLHttpRequest|createElement\(['"](script|style|link)['"]\)/, name);
  }
});

test('every page function finds its helpers', () => {
  // Run each script against a world where every DOM global is an inert stub: a missing helper is a ReferenceError.
  const stub = () => new Proxy(function () {}, {
    get: (_, p) => (p === 'nextNode' ? () => null : p === Symbol.toPrimitive ? () => 0 : p === 'then' ? undefined : p === Symbol.iterator ? function* () {} : stub()),
    apply: () => stub(), construct: () => stub(), set: () => true,
  });
  const names = ['window', 'document', 'location', 'screen', 'matchMedia', 'getComputedStyle', 'addEventListener', 'removeEventListener', 'MutationObserver', 'HTMLMediaElement', 'CSS', 'innerWidth', 'innerHeight', 'NodeFilter', 'CSSStyleSheet', 'Highlight', 'getSelection'];
  for (const [name, source] of Object.entries(scripts)) {
    const run = new Function(...names, `return ${source}`);
    try {
      const out = run(...names.map(stub));
      out?.catch?.((e) => assert.notEqual(e.name, 'ReferenceError', `${name}: ${e.message}`));
    } catch (error) {
      assert.notEqual(error.name, 'ReferenceError', `${name}: ${error.message}`);
    }
  }
});

test('arguments are data, never code', () => {
  const evil = `"); globalThis.pwned = 1; ("</script>`;
  for (const source of [pages.fuseBlownScript(evil, evil), pages.applyZapsScript([evil]), pages.readerScript(evil)]) {
    assert.doesNotThrow(() => new Function(`return ${source}`));
  }
  assert.ok(pages.fuseBlownScript(evil, 5).includes(JSON.stringify(evil)));
  assert.ok(pages.readerScript(evil).includes('("dark")'));
});

// A tiny DOM: just what findArticle reads.
function h(tag, attrs, ...kids) {
  const node = {
    nodeType: 1, tagName: tag.toUpperCase(), parentElement: null,
    childNodes: kids.flat().map((k) => (typeof k === 'string' ? { nodeType: 3, textContent: k } : k)),
    getAttribute: (name) => attrs?.[name] ?? null,
    get textContent() { return this.childNodes.map((c) => c.textContent).join(''); },
  };
  for (const child of node.childNodes) if (child.nodeType === 1) child.parentElement = node;
  return node;
}
const prose = 'The lamp post hummed all night, and nobody on the street seemed to mind, though the cat did. ';
const para = () => h('p', null, prose.repeat(2));
const links = (n) => Array.from({ length: n }, (_, i) => h('li', null, h('a', null, `Another story you might like number ${i}`)));
const find = (body) => internals.findArticle(body, () => false)?.node;

test('reader picks the article over navigation, sidebar and a longer comment thread', () => {
  const story = h('div', { class: 'post-body' }, para(), para(), para(), para());
  const comments = h('div', { id: 'comments' }, Array.from({ length: 30 }, () => h('div', { class: 'comment' }, para())));
  const body = h('body', null,
    h('nav', null, h('ul', null, links(20))),
    h('div', { class: 'layout has-sidebar' },
      h('div', { class: 'column' }, story, comments),
      h('div', { class: 'sidebar' }, h('ul', null, links(30)), para())));
  assert.ok(find(body) === story);
});

test('reader keeps an article that is split over several wrappers', () => {
  const article = h('article', null,
    h('section', null, para(), para()), h('div', { class: 'ad-slot' }, 'Buy now'),
    h('section', null, para(), para()), h('section', null, para(), para()));
  assert.ok(find(h('body', null, h('div', null, article), h('div', { class: 'related' }, h('ul', null, links(8))))) === article);
});

test('reader handles loose text with line breaks', () => {
  const old = h('div', null, prose, h('br'), h('br'), prose, h('br'), h('br'), prose, prose);
  assert.ok(find(h('body', null, h('table', null, h('tr', null, h('td', null, old))))) === old);
});

test('reader declines pages with no article', () => {
  assert.equal(find(h('body', null, h('ul', null, links(40)))), undefined);
  assert.equal(find(h('body', null, h('p', null, 'Sign in to continue.'))), undefined);
});

test('class hints match whole words only', () => {
  assert.equal(internals.classHint(h('div', { class: 'ad-slot' })), 'junk');
  assert.equal(internals.classHint(h('div', { class: 'articleComments' })), 'comments');
  for (const name of ['shadow', 'download', 'read-more-content', 'header', 'gradient']) {
    assert.equal(internals.classHint(h('div', { class: name })), '', name);
  }
});

test('generated and state class names are not put into zap selectors', () => {
  for (const name of ['sidebar', 'ad-slot', 'col2', 'mainContent', 'newsletterBox', 'promo_banner']) assert.ok(internals.isStableName(name), name);
  for (const name of ['css-1q2w3e', 'sc-bdfBwQ', 'ad-839201', 'is-active', 'Card__x7Gh2', 'a1b2c3', 'kXyZqB', '']) assert.ok(!internals.isStableName(name), name);
});

test('consent wording is told apart from cookies you can eat', () => {
  for (const text of ['We use cookies to improve your experience.', 'This website uses cookies', 'Accept all cookies', 'We value your privacy', 'We and our partners store cookies on your device']) assert.ok(internals.isConsentText(text), text);
  for (const text of ['Our best chocolate chip cookies', 'Sign in to your account', 'These cookies use brown butter']) assert.ok(!internals.isConsentText(text), text);
});

test('word count ignores punctuation', () => {
  assert.equal(internals.countWords('One, two -- three!'), 3);
  assert.equal(internals.countWords(''), 0);
});
