// Ask: the user's own API keys, and requests that go to the provider a key belongs to and nowhere else.
import { net } from 'electron';
import { buildRequest, cleanBase, known } from './ask-pure.js';

const MAX = 8 * 1024 * 1024;

export function createAsk(file) {
  return {
    async keys() { return Object.fromEntries(Object.keys(await file.load()).map((provider) => [provider, true])); },
    async setKey(provider, key, base) {
      known(provider);
      const clean = String(key ?? '').trim();
      if (!/^[\x21-\x7e]{1,512}$/.test(clean)) throw new TypeError('That does not look like a key');
      const entry = provider === 'custom' ? { key: clean, base: cleanBase(base) } : { key: clean };
      await file.update((all) => { all[provider] = entry; });
    },
    async clearKey(provider) { known(provider); await file.update((all) => { delete all[provider]; }); },
    async send(provider, options) {
      const entry = (await file.load())[known(provider)];
      if (!entry) throw new Error('Add a key first');
      const { url, init } = buildRequest(provider, entry, options);
      // A redirect could carry the key to another server.
      const response = await net.fetch(url, { ...init, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(90_000) });
      const parts = [];
      let size = 0;
      for await (const part of response.body ?? []) {
        size += part.length;
        if (size > MAX) throw new Error('The answer was too large');
        parts.push(part);
      }
      return { status: response.status, body: Buffer.concat(parts).toString('utf8') };
    },
  };
}
