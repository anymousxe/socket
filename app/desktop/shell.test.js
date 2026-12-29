// The parts of the shell that run without Electron.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBlocking, siteOf } from './blocking.js';
import { createStorage } from './storage.js';
import { commandFor } from './keys.js';
import { wantsKeys, needsGesture } from './scripts.js';
import * as pages from '../pages/index.js';

test('siteOf separates sites', () => {
  assert.equal(siteOf('a.b.example.com'), 'example.com');
  assert.equal(siteOf('news.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(siteOf('me.github.io'), 'me.github.io');
  assert.equal(siteOf('127.0.0.1'), '127.0.0.1');
  assert.equal(siteOf('localhost'), 'localhost');
});

test('ads are blocked by domain, on third-party pages only', () => {
  const b = createBlocking();
  b.set({ rules: [{ domain: 'ads.com' }, { domain: 'track.shop.com' }, { domain: '../bad' }, null], sites: { 'ok.org': { ads: true } } });
  assert.equal(b.decide('https://x.ads.com/a.js', 'script', 'news.org'), 'ads');
  assert.equal(b.decide('https://notads.com/a.js', 'script', 'news.org'), null);
  assert.equal(b.decide('https://x.ads.com/a.js', 'script', 'www.ads.com'), null);
  assert.equal(b.decide('https://track.shop.com/p', 'image', 'www.shop.com'), null);
  assert.equal(b.decide('https://x.ads.com/a.js', 'script', 'ok.org'), null);
  assert.equal(b.decide('https://x.ads.com/a.js', 'script', 'www.ok.org'), null);
  assert.equal(b.decide('https://x.ads.com/', 'mainFrame', 'news.org'), null);
});

test('site breakers fall back to the defaults, and bad input is refused', () => {
  const b = createBlocking();
  b.set({ rules: [], sites: { 'a.com': { js: false, images: 'no' } }, defaults: { images: false } });
  assert.deepEqual(b.breakersFor('a.com'), { ads: false, js: false, images: false, autoplay: false, cookies: false });
  assert.equal(b.decide('https://a.com/x.js', 'script', 'a.com'), 'js');
  assert.equal(b.decide('https://b.com/x.png', 'image', 'b.com'), 'images');
  for (const bad of [null, [], { rules: 'x' }, { sites: [] }]) assert.throws(() => b.set(bad), TypeError);
  assert.equal(b.breakersFor('a.com').js, false);
});

test('saving is atomic, ordered and survives a damaged file', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'socket-'));
  const file = path.join(dir, 'socket.json');
  const store = createStorage(dir);
  assert.equal(await store.load(), null);
  await Promise.all([1, 2, 3].map((n) => store.save(JSON.stringify({ n }))));
  assert.equal(await readFile(file, 'utf8'), '{"n":3}');
  assert.throws(() => store.save('{'), SyntaxError);
  assert.equal(await createStorage(dir).load(), '{"n":3}');
  await writeFile(file, '{"n":');
  assert.equal(await createStorage(dir).load(), '{"n":3}');
  store.save('{"n":4}');
  store.flushSync();
  assert.equal(await readFile(file, 'utf8'), '{"n":4}');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await readFile(file, 'utf8'), '{"n":4}');
  await rm(dir, { recursive: true });
});

test('AltGr and plain typing never trigger a command', () => {
  const press = (key, mods = {}) => commandFor({ type: 'keyDown', key, control: false, shift: false, alt: false, meta: false, ...mods });
  assert.equal(press('t'), null);
  assert.equal(press('\\', { control: true, alt: true }), null);
  assert.equal(press('T', { control: true, shift: true }), 'reopen-tab');
  assert.equal(press('constructor', { control: true }), null);
  assert.equal(press('b', { control: true }), null);
});

test('only the picture in picture script gets a user gesture, whatever a page puts in a selector', () => {
  assert.equal(needsGesture(pages.pipScript()), true);
  assert.equal(wantsKeys(pages.zapScript()), true);
  assert.equal(wantsKeys(pages.readerScript('dark')), true);
  const bait = ['requestPictureInPicture', 'x\nreturn (async function pipPage(', 'x\u2028return (async function pipPage(', 'function zapPage'];
  const zaps = pages.applyZapsScript(bait);
  assert.equal(needsGesture(zaps), false);
  assert.equal(wantsKeys(zaps), false);
  for (const script of [pages.zapScript(), pages.readerScript('dark'), pages.cookieScript(), pages.autoplayScript(), pages.pageTextScript(), pages.fuseBlownScript('a.com', 1)]) {
    assert.equal(needsGesture(script), false);
  }
});

test('logins belong to one exact host over https', async () => {
  const { loginSite, readLogins } = await import('./logins-pure.js');
  assert.equal(loginSite('https://www.example.com/login?x=1'), 'example.com');
  assert.equal(loginSite('https://evil.example.com/'), 'evil.example.com');
  assert.equal(loginSite('http://example.com/'), null);
  assert.equal(loginSite('http://localhost:3000/'), 'localhost:3000');
  assert.equal(loginSite('javascript:alert(1)'), null);
  const chrome = readLogins('name,url,username,password,note\r\nA,https://a.example/x,sam,"p,""w\nx",\r\nB,android://app,sam,pw,\r\n');
  assert.deepEqual(chrome, { logins: [{ site: 'a.example', username: 'sam', password: 'p,"w\nx' }], skipped: 1 });
  assert.equal(readLogins('url,username,password\nhttps://b.example,me,pw').logins.length, 1);
  assert.equal(readLogins('folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,C,,,0,https://c.example,me,pw,').logins[0].site, 'c.example');
  assert.equal(readLogins('hello,world\n1,2'), null);
});

test('an API key only travels to its own provider', async () => {
  const { buildRequest, cleanBase } = await import('./ask-pure.js');
  const ok = buildRequest('openai', { key: 'k' }, { path: '/v1/models' });
  assert.equal(ok.url, 'https://api.openai.com/v1/models');
  assert.equal(ok.init.headers.authorization, 'Bearer k');
  for (const path of ['//evil.example/x', '@evil.example/', 'https://evil.example/', '.evil.example/']) assert.throws(() => buildRequest('openai', { key: 'k' }, { path }));
  assert.throws(() => buildRequest('custom', { key: 'k', base: 'https://a.example/v1' }, { path: '/x', method: 'PUT' }));
  assert.throws(() => cleanBase('http://a.example'));
  assert.throws(() => cleanBase('https://u:p@a.example'));
  assert.equal(cleanBase('https://a.example/v1/'), 'https://a.example/v1');
});

test('daily keys reach the interface', () => {
  const press = (key, more = {}) => commandFor({ type: 'keyDown', key, control: true, shift: false, alt: false, meta: false, ...more });
  assert.equal(press('='), 'zoom-in');
  assert.equal(press('0'), 'zoom-reset');
  assert.equal(press('p'), 'print');
  assert.equal(press('L', { shift: true }), 'fill-login');
});
