// Runs in the interface page before anything else. Turns the native message handler into window.socketHost.
(() => {
  const port = window.webkit?.messageHandlers?.socket;
  if (!port || window.socketHost) return;

  const listeners = new Map();
  const call = (method, ...args) => port.postMessage(JSON.stringify({ method, args }));
  const tell = (method, ...args) => { call(method, ...args).catch(() => {}); };

  const web = (url) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new TypeError('Only http and https addresses can be opened');
    return parsed.href;
  };

  const host = {
    platform: 'ios', engine: 'blink',
    createTab: (id, opts) => call('createTab', id, { private: !!opts?.private }),
    navigate: async (id, url) => call('navigate', id, web(url)),
    show: (views) => call('show', views),
    evaluate: (id, source) => call('evaluate', id, String(source)),
    setBlocking: (config) => call('setBlocking', config),
    load: () => call('load'),
    save: (json) => call('save', String(json)),
    copy: (text) => call('copy', String(text)),
    share: async (url, title) => call('share', web(url), String(title ?? '')),
    haptic: (kind) => tell('haptic', kind),
    paste: () => call('paste'),
    aiKeys: () => call('aiKeys'),
    setAiKey: (provider, key, base) => call('setAiKey', provider, String(key), String(base ?? '')),
    clearAiKey: (provider) => call('clearAiKey', provider),
    ai: (provider, { path, method, body }) => call('ai', provider, { path, method, body }),
    unlock: (reason) => call('unlock', String(reason ?? '')),
    clearSiteData: () => call('clearSiteData'),
    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      const entry = { callback };
      listeners.get(event).add(entry);
      return () => { listeners.get(event).delete(entry); };
    },
  };
  for (const method of ['destroyTab', 'back', 'forward', 'reload', 'stop', 'snapshot', 'sleep']) host[method] = (id) => call(method, id);

  Object.defineProperty(window, 'socketHost', { value: Object.freeze(host) });
  Object.defineProperty(window, '__socketEmit', {
    value(batch) {
      for (const [event, payload] of batch) {
        for (const entry of [...(listeners.get(event) ?? [])]) {
          try { entry.callback(payload); } catch (error) { reportError(error); }
        }
      }
    },
  });

  addEventListener('error', (e) => tell('log', `${e.message} (${e.lineno}:${e.colno})`));
  addEventListener('unhandledrejection', (e) => tell('log', `Unhandled: ${e.reason?.message ?? e.reason}`));
})();
