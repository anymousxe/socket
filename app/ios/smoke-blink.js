// Runs in the interface on a simulator: does everyday browsing work on Blink?
const host = window.socketHost, seen = [], facts = {};
for (const name of ['url', 'title', 'loading', 'nav', 'error', 'newtab']) host.on(name, (e) => {
  (facts[e.id] ??= {})[name] = e;
  if (name !== 'loading' && seen.length < 60) seen.push([Math.round(performance.now()), e.id, name, e.url ?? e.title ?? e.message ?? `${e.canBack}/${e.canForward}`]);
});
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (test, ms) => { for (const end = Date.now() + ms; Date.now() < end; await pause(150)) if (await test()) return true; return false; };
const show = (id) => host.show([{ id, rect: { x: 0, y: 100, width: innerWidth, height: innerHeight - 200 }, radius: 20 }]);
const run = (id, source) => Promise.race([host.evaluate(id, source).catch((e) => `failed: ${e}`), pause(6000).then(() => 'no answer')]);
const report = [];
const check = (name, ok, more = '') => report.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${more}`}`);

await pause(1500);
await host.createTab('one');
await host.navigate('one', 'https://example.com/');
await show('one');
const first = await until(() => facts.one?.title?.title === 'Example Domain', 30000);
check('a page loads', first, JSON.stringify(facts.one));
if (first) {
  await until(() => facts.one.loading?.loading === false, 8000);
  check('a page tool answers', (await run('one', 'document.title')) === 'Example Domain', await run('one', 'document.title'));
  report.push(`     engine: ${await run('one', 'navigator.userAgent')} ${await run('one', '"chrome" in window ? "chrome object" : (window.CSS && CSS.supports("-webkit-touch-callout","none") ? "looks like WebKit" : "not WebKit")')}`);
  await host.createTab('two');
  await host.navigate('two', 'https://www.iana.org/help/example-domains');
  await show('two');
  check('a second tab loads', await until(() => /Example Domains/.test(facts.two?.title?.title ?? ''), 30000), JSON.stringify(facts.two));
  await show('one'); await pause(1500);
  check('the first tab is still there', (await run('one', 'location.hostname')) === 'example.com', await run('one', 'location.hostname'));
  await host.navigate('one', 'https://www.iana.org/domains/reserved');
  check('it goes somewhere else', await until(() => /iana\.org/.test(facts.one.url?.url ?? ''), 30000), JSON.stringify(facts.one.url));
  await pause(1500); await host.back('one');
  check('back works', await until(() => /example\.com/.test(facts.one.url?.url ?? ''), 15000), JSON.stringify(facts.one.url));
  await pause(2500);
}
return `${report.some((line) => line.startsWith('FAIL')) ? 'NOT OK' : 'ALL OK'}\n${report.join('\n')}\nseen: ${JSON.stringify(seen)}`;
