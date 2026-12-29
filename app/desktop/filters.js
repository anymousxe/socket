// EasyList and EasyPrivacy, the public filter lists most blockers share. Fetched from their own server,
// at most every four days, and only while blocking is on somewhere. Without them the built-in list still works.
import { FiltersEngine, Request } from '@ghostery/adblocker';
import { net } from 'electron';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const LISTS = ['https://easylist.to/easylist/easylist.txt', 'https://easylist.to/easylist/easyprivacy.txt'];
const AGE = 4 * 24 * 60 * 60 * 1000;
const OPTIONS = { enableCompression: true, loadGenericCosmeticsFilters: false, loadExtendedSelectors: false };

function compile(text) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./filters-worker.js', import.meta.url), { workerData: { text, options: OPTIONS } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`the worker ended early (${code})`)));   // after a message this changes nothing
  });
}

export function createFilters(dir) {
  const file = path.join(dir, 'filters.bin');
  let engine = null;

  async function fetchLists() {
    const texts = await Promise.all(LISTS.map(async (url) => {
      const response = await net.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(60_000) });
      const text = response.ok ? await response.text() : '';
      if (!/^\[Adblock/.test(text) || text.length < 100_000) throw new Error(`bad filter list: ${url}`);
      return text;
    }));
    const bytes = await compile(texts.join('\n'));
    engine = FiltersEngine.deserialize(bytes);
    await mkdir(dir, { recursive: true });
    await writeFile(file + '.tmp', bytes);
    await rename(file + '.tmp', file);
  }

  let started = null;
  return {
    /** Uses the lists already here at once, and looks for newer ones a while later. */
    start(patience = 0) { return started ??= this.open(patience); },
    async open(patience) {
      let age = Infinity;
      try {
        engine = FiltersEngine.deserialize(new Uint8Array(await readFile(file)));
        age = Date.now() - (await stat(file)).mtimeMs;
      } catch { /* never fetched, or written by another version */ }
      if (age <= AGE) return;
      await new Promise((resolve) => setTimeout(resolve, patience));
      await fetchLists().catch((error) => console.error('Filter lists:', error.message));
    },
    blocks(url, type, pageUrl) {
      if (!engine || type === 'mainFrame') return false;
      try { return engine.match(Request.fromRawDetails({ url, type, sourceUrl: pageUrl })).match; } catch { return false; }
    },
    /** Rules that hide the empty boxes ads leave behind on this site. */
    styles(url) {
      if (!engine) return '';
      try {
        const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' });
        return engine.getCosmeticsFilters({ url, hostname, domain, getBaseRules: false, getInjectionRules: false, getExtendedRules: false, getRulesFromDOM: false, getRulesFromHostname: true }).styles ?? '';
      } catch { return ''; }
    },
  };
}
