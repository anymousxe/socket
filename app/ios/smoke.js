// Body of an async function that CI runs inside the interface page on a simulator. It uses the
// real window.socketHost and returns "OK ..." or throws.
const host = window.socketHost;
const id = 'smoke';
const seen = { url: [], title: [], loading: [], nav: [], blocked: [], error: [] };
for (const name of Object.keys(seen)) host.on(name, (e) => { if (e.id === id) seen[name].push(e); });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const passed = [];
const check = async (what, test) => {
  for (let i = 0; i < 100; i++) {
    if (await test()) { passed.push(what); return; }
    await pause(200);
  }
  throw new Error(`${what} failed after: ${passed.join(', ')}. Seen: ${JSON.stringify(seen)}`);
};
const last = (name) => seen[name].at(-1);

await host.createTab(id);
await host.navigate(id, 'https://example.com');
await check('load', () => last('title')?.title === 'Example Domain' && last('loading')?.loading === false);
await check('url', () => last('url')?.url === 'https://example.com/' && last('url').replace === false);
await check('expression', async () => (await host.evaluate(id, 'document.querySelector("h1").textContent')) === 'Example Domain');
await check('promise', async () => (await host.evaluate(id, 'new Promise((r) => setTimeout(() => r(42), 20))')) === 42);
await check('statements', async () => (await host.evaluate(id, 'const n = 2; n * 3;')) === 6);
await check('no bridge in pages', async () => (await host.evaluate(id, 'typeof window.socketHost')) === 'undefined');

await host.evaluate(id, 'history.pushState(null, "", "/one")');
await check('pushState', () => last('url').url.endsWith('/one') && last('url').replace === false);
await host.evaluate(id, 'history.replaceState(null, "", "/two")');
await check('replaceState', () => last('url').url.endsWith('/two') && last('url').replace === true);
await host.back(id);
await check('back', () => last('url').url === 'https://example.com/' && last('nav')?.canForward === true);

await check('snapshot', async () => {
  await host.show([{ id, rect: { x: 0, y: 100, width: innerWidth, height: innerHeight - 200 }, radius: 20 }]);
  return (await host.snapshot(id))?.startsWith('data:image/jpeg;base64,');
});

await host.sleep(id);
await check('sleep', async () => (await host.snapshot(id)) === null);
seen.title.length = 0;
await host.navigate(id, 'https://example.com/');
await check('wake', () => last('title')?.title === 'Example Domain');

await host.setBlocking({ rules: [{ domain: 'example.org' }], sites: {}, defaults: { ads: false, js: true, images: true, autoplay: false, cookies: false } });
await host.evaluate(id, 'new Promise((done) => { const i = new Image(); i.onload = i.onerror = () => done(true); i.src = "https://www.example.org/ad.png?" + Date.now(); })');
await check('blocking', () => last('blocked')?.count === 1);

await host.destroyTab(id);
return `OK ${passed.join(', ')}`;
