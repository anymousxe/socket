// The real shell parts against a small local site, in a window nobody sees. Run with: npm run test:shell
const { app, BrowserWindow, protocol } = require('electron');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'socket-shell-'));
app.setPath('userData', dir);
app.enableSandbox();
let failed = 0;
const ok = (name, pass, got) => { if (!pass) failed++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : JSON.stringify(got)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(40)) { const value = await check(); if (value) return value; } return null; };
setTimeout(() => { console.log('FAIL timed out'); app.exit(1); }, 55_000);

const login = '<title>Sign in</title><form action="/done" method="post"><input name="email" type="email"><input name="pw" type="password"><button>Sign in</button></form>';
const pages = {
  '/': '<title>Home</title><h1>Hello</h1><div class="ad-box">ad</div><img id="ad" src="/banner/ad_728x90.js"><script>window.name="kept"</script>',
  '/login': login, '/done': '<title>Welcome</title>in', '/cookie': '<title>Cookie</title>',
};

app.whenReady().then(async () => {
  const server = http.createServer((req, res) => {
    const body = pages[req.url.split('?')[0]];
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/html', ...(req.url === '/cookie' ? { 'set-cookie': 'a=1; Max-Age=9999' } : {}) });
    res.end(body ?? '');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const root = `http://localhost:${server.address().port}`;
  const load = (name) => import(`../../desktop/${name}.js`);
  const [{ createBlocking }, { createSessions }, { createTabs }, { createLogins }, { createSecretFile, canKeepSecrets }, { createFilters }, { createAsk }] =
    await Promise.all(['blocking', 'sessions', 'tabs', 'logins', 'secrets', 'filters', 'ask'].map(load));

  const window = new BrowserWindow({ width: 900, height: 700, show: false });
  const events = [], emit = (name, payload) => events.push({ name, ...payload });
  const filters = createFilters(path.join(dir, 'filters')), blocking = createBlocking(filters);
  let logins;
  const sessions = createSessions({ blocking, getWindow: () => window, emit, findTab: (c) => tabs.findTab(c), onBlocked: (id, url) => tabs.countBlocked(id, url) });
  const tabs = createTabs({ getWindow: () => window, sessions, blocking, filters, emit, focusUI() {}, searchUrl: async () => root, onReady: (id) => logins.watch(id) });
  const file = path.join(dir, 'logins.bin');
  logins = createLogins(createSecretFile(file, { logins: [] }), { tabs, getWindow: () => window, emit });
  blocking.set({ rules: [], sites: {}, defaults: {} });

  const go = async (id, url) => { const from = events.length; await tabs.navigate(id, url); return until(() => events.slice(from).some((e) => e.name === 'loading' && e.id === id && !e.loading)); };
  tabs.create('a'); await go('a', root + '/');
  ok('a page loads', events.some((e) => e.name === 'title' && e.title === 'Home'));
  ok('page scripts run apart from the page', (await tabs.evaluate('a', 'typeof window.name + document.title')) === 'stringHome');
  tabs.show([{ id: 'a', bounds: { x: 0, y: 0, width: 900, height: 700 }, radius: 0 }]);
  ok('zoom steps and resets', tabs.zoom('a', 1) === 110 && tabs.zoom('a', 0) === 100);

  const secrets = await canKeepSecrets();
  console.log(secrets ? 'ok   this system can keep secrets' : 'skip passwords: no keyring here');
  if (secrets) {
    await go('a', root + '/login'); await wait(300);
    const page = tabs.contents('a');
    await page.executeJavaScript(`document.querySelector('[name=email]').value='sam@example.com';document.querySelector('[name=pw]').value='hunter-two';0`);
    // Sending leaves the page at once: the shell has to hear about it before the page is gone.
    await page.executeJavaScript(`document.querySelector('form').requestSubmit();0`);
    const asked = await until(() => events.find((e) => e.name === 'login'));
    ok('a sent login is noticed, without its password', asked?.username === 'sam@example.com' && !JSON.stringify(events).includes('hunter-two'), asked);
    const saved = await logins.save('a');
    ok('it can be saved', saved?.username === 'sam@example.com' && saved.updated === false, saved);
    ok('the file on disk gives nothing away', !fs.readFileSync(file).includes('hunter-two') && !fs.readFileSync(file).includes('sam@'));
    await go('a', root + '/login');
    const [entry] = await logins.list('a');
    ok('it is offered on its own site, name only', entry && Object.keys(entry).sort().join() === 'id,username', entry);
    ok('it fills the form', (await logins.fill('a', entry.id)) && (await page.executeJavaScript(`document.querySelector('[name=pw]').value`)) === 'hunter-two');
    await go('a', root.replace('localhost', '127.0.0.1') + '/login');
    ok('another host gets nothing', (await logins.fill('a', entry.id)) === false && !(await logins.list('a')).length && (await page.executeJavaScript(`document.querySelector('[name=pw]').value`)) === '');
    const ask = createAsk(createSecretFile(path.join(dir, 'keys.bin'), {}));
    await ask.setKey('groq', 'secret-key');
    ok('AI keys are listed, never returned', JSON.stringify(await ask.keys()) === '{"groq":true}');
    await ask.clearKey('groq'); ok('and can be removed', JSON.stringify(await ask.keys()) === '{}');
  }

  await go('a', root + '/cookie');
  const ses = sessions.for(false), before = (await ses.cookies.get({})).length;
  await sessions.clearAll();
  ok('clearing site data empties the jar', before > 0 && (await ses.cookies.get({})).length === 0, before);

  if (!process.env.SOCKET_OFFLINE) {
    await Promise.race([filters.start(), wait(30_000)]);
    ok('filter lists catch what the short list misses', filters.blocks('https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script', 'https://news.example/'));
    ok('and leave ordinary files alone', !filters.blocks('https://cdn.jsdelivr.net/npm/vue@3/dist/vue.global.js', 'script', 'https://news.example/') && !filters.blocks('https://example.com/style.css', 'stylesheet', 'https://example.com/'));
    ok('they survive a restart', await (async () => { const again = createFilters(path.join(dir, 'filters')); await again.start(); return again.blocks('https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script', 'https://news.example/'); })());
  }
  await tabs.clear(); server.close(); window.destroy();
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
  app.exit(failed ? 1 : 0);
});
app.on('window-all-closed', () => {});
