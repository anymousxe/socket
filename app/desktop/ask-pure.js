// Where a key may go. No Electron here.

const ORIGINS = {
  gemini: 'https://generativelanguage.googleapis.com', openai: 'https://api.openai.com', anthropic: 'https://api.anthropic.com',
  openrouter: 'https://openrouter.ai', groq: 'https://api.groq.com', custom: null,
};
export const known = (provider) => { if (typeof provider !== 'string' || !Object.hasOwn(ORIGINS, provider)) throw new TypeError('unknown provider'); return provider; };

export function cleanBase(text) {
  const url = new URL(String(text).trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new TypeError('The address must start with https:// and have no ? or # in it');
  return url.href.replace(/\/+$/, '');
}

export function buildRequest(provider, { key, base }, options) {
  const root = ORIGINS[provider] ?? base;
  const { path, method = 'GET', body } = options ?? {};
  if (!root || typeof path !== 'string' || !/^\/(?!\/)/.test(path) || !['GET', 'POST'].includes(method)) throw new TypeError('bad request');
  const url = new URL(root + path);
  if (url.origin !== new URL(root).origin || url.username) throw new TypeError('bad request address');
  const headers = { accept: 'application/json' };
  if (method === 'POST') headers['content-type'] = 'application/json';
  if (provider === 'gemini') headers['x-goog-api-key'] = key;
  else if (provider === 'anthropic') Object.assign(headers, { 'x-api-key': key, 'anthropic-version': '2026-10-21' });
  else headers.authorization = `Bearer ${key}`;
  return { url: url.href, init: { method, headers, body: method === 'POST' ? String(body ?? '{}') : undefined } };
}
