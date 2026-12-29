// Runs in the interface on a simulator: does a page really load on Blink?
const host = window.socketHost, id = 'smoke', seen = [];
for (const name of ['url', 'title', 'loading', 'nav', 'error', 'newtab']) host.on(name, (e) => { if (seen.length < 60) seen.push([Math.round(performance.now()), name, e.url ?? e.title ?? e.progress ?? e.message ?? '']); });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
await pause(1500);
await host.createTab(id);
await host.navigate(id, 'https://example.com/');
await host.show([{ id, rect: { x: 0, y: 100, width: innerWidth, height: innerHeight - 200 }, radius: 20 }]);
let ok = false;
for (let i = 0; i < 150 && !ok; i++) { await pause(200); ok = seen.some(([, name, v]) => name === 'title' && v === 'Example Domain'); }
let script = 'not tried';
if (ok) script = await Promise.race([host.evaluate(id, 'document.title + "|" + navigator.userAgent').catch((e) => 'failed: ' + e), pause(8000).then(() => 'no answer')]);
await pause(1500);
return `${ok ? 'OK' : 'NO PAGE'} script: ${script} seen: ${JSON.stringify(seen)}`;
