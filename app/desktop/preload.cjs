// The only door between the interface and the shell. Web pages never get this file.
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['url', 'title', 'loading', 'nav', 'blocked', 'newtab', 'error', 'command', 'focus', 'download', 'audio', 'login', 'update'];
const listeners = new Map(EVENTS.map((name) => [name, new Set()]));
const early = [];   // links opened from outside before the interface is listening

ipcRenderer.on('socket:event', (_event, name, payload) => {
  const set = listeners.get(name);
  if (!set) return;
  if (!set.size) { if (name === 'newtab') early.push(payload); return; }
  for (const callback of [...set]) {
    try { callback(payload); } catch (error) { console.error(error); }
  }
});

const call = (method, ...args) => ipcRenderer.invoke('socket:call', method, args);

contextBridge.exposeInMainWorld('socketHost', {
  platform: 'desktop',
  createTab: (id, opts) => call('createTab', id, opts?.private === true),
  destroyTab: (id) => call('destroyTab', id),
  navigate: (id, url) => call('navigate', id, url),
  back: (id) => call('back', id),
  forward: (id) => call('forward', id),
  reload: (id) => call('reload', id),
  stop: (id) => call('stop', id),
  show: (views) => call('show', views),
  snapshot: (id) => call('snapshot', id),
  sleep: (id) => call('sleep', id),
  evaluate: (id, source) => call('evaluate', id, source),
  setBlocking: (config) => call('setBlocking', config),
  load: () => call('load'),
  save: (json) => call('save', json),
  copy: (text) => call('copy', text),
  paste: () => call('paste'),
  aiKeys: () => call('aiKeys'),
  setAiKey: (provider, key, base) => call('setAiKey', provider, key, base),
  clearAiKey: (provider) => call('clearAiKey', provider),
  ai: (provider, { path, method, body }) => call('ai', provider, { path, method, body }),
  clearSiteData: () => call('clearSiteData'),
  info: () => call('info'),
  zoom: (id, step) => call('zoom', id, step),
  mute: (id, on) => call('mute', id, on),
  print: (id) => call('print', id),
  savePage: (id) => call('savePage', id),
  capture: (id) => call('capture', id),
  isDefault: () => call('isDefault'),
  makeDefault: () => call('makeDefault'),
  openFile: (kind) => call('openFile', kind),
  saveFile: (name, text) => call('saveFile', name, text),
  logins: {
    list: (id) => call('logins.list', id), all: () => call('logins.all'), fill: (id, login) => call('logins.fill', id, login),
    save: (id) => call('logins.save', id), copy: (login) => call('logins.copy', login), remove: (login) => call('logins.remove', login), import: () => call('logins.import'),
  },
  update: { check: () => call('update.check'), install: () => call('update.install') },
  share: (url) => call('copy', url),
  haptic: () => {},
  on: (name, callback) => {
    const set = listeners.get(name);
    if (!set || typeof callback !== 'function') return () => {};
    set.add(callback);
    if (name === 'newtab') for (const payload of early.splice(0)) callback(payload);
    return () => { set.delete(callback); };
  },
});
