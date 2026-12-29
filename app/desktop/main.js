// Socket's desktop shell: one window, one trusted interface, and web pages that get nothing but the web.
import { app, BrowserWindow, Menu, clipboard, dialog, nativeTheme, protocol, session } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBlocking } from './blocking.js';
import { createSessions, cleanUserAgent } from './sessions.js';
import { createStorage } from './storage.js';
import { createTabs, webUrl } from './tabs.js';
import { activeDownloads } from './downloads.js';
import { createAsk } from './ask.js';
import { createFilters } from './filters.js';
import { createLogins } from './logins.js';
import { canKeepSecrets, createSecretFile } from './secrets.js';
import { createUpdates, isDefault, makeDefault } from './system.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const UI_URL = 'socket-ui://app/';
const UI_FILE = (!app.isPackaged && process.env.SOCKET_UI) || path.join(here, '..', 'dist', 'desktop.html');
const BAR_HEIGHT = 38;

app.enableSandbox();
// Chromium's guess about covered windows sometimes leaves a page view blank after it is hidden and shown again.
const disabled = app.commandLine.getSwitchValue('disable-features');
app.commandLine.appendSwitch('disable-features', [disabled, 'CalculateNativeWinOcclusion'].filter(Boolean).join(','));
cleanUserAgent();
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'app.socket.browser' : process.execPath);
protocol.registerSchemesAsPrivileged([{ scheme: 'socket-ui', privileges: { standard: true, secure: true } }]);

let window = null;
let uiReady = false;
let quitting = false;
const waitingLinks = [];
const storage = createStorage(app.getPath('userData'));
const filters = createFilters(path.join(app.getPath('userData'), 'filters'));
const blocking = createBlocking(filters);

const getWindow = () => (window && !window.isDestroyed() ? window : null);
const emit = (name, payload) => { if (getWindow() && !window.webContents.isDestroyed()) window.webContents.send('socket:event', name, payload); };
const focusUI = () => { getWindow()?.webContents.focus(); };

const sessions = createSessions({
  blocking, getWindow, emit,
  findTab: (contents) => tabs.findTab(contents),
  onBlocked: (contentsId, url) => tabs.countBlocked(contentsId, url),
});
const tabs = createTabs({ getWindow, sessions, blocking, filters, emit, focusUI, searchUrl, onReady: (id) => logins.watch(id) });
const ask = createAsk(createSecretFile(path.join(app.getPath('userData'), 'keys.bin'), {}));
const logins = createLogins(createSecretFile(path.join(app.getPath('userData'), 'logins.bin'), { logins: [] }), { tabs, getWindow, emit });
const updates = createUpdates(emit);

// --- small facts read out of the interface's saved state ---

let settings = {};
function readSettings(json) {
  try {
    const saved = JSON.parse(json);
    settings = (saved?.version === 2 && Array.isArray(saved.profiles) ? saved.profiles[saved.active]?.data : saved)?.settings ?? {};
  } catch { settings = {}; }
  nativeTheme.themeSource = ['light', 'system'].includes(settings.theme) ? settings.theme : 'dark';
}

// Mid grey reads on black and on white: the interface puts either one behind the window buttons.
const BAR = { color: '#00000000', symbolColor: '#808080', height: BAR_HEIGHT };

async function searchUrl(text) {
  try {
    const { resolveInput } = await import('../core/index.js');
    return resolveInput(text, settings.engine ?? 'duckduckgo', Array.isArray(settings.engines) ? settings.engines : []).url;
  } catch { return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`; }
}

// --- the Host API, arguments checked one by one ---

const fail = (what) => { throw new TypeError(what); };
const isId = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : fail('bad tab id'));
const isText = (v, max) => (typeof v === 'string' && v.length <= max ? v : fail('bad text'));

function readViews(list) {
  if (!Array.isArray(list) || list.length > 8) fail('show: expected a short list');
  return list.map((entry) => {
    const { x, y, width: w, height: h } = entry?.rect ?? {};
    if (![x, y, w, h].every(Number.isFinite)) fail('show: bad rectangle');
    // Round the edges, not the sizes, so neighbours never leave a gap. Not clamped to the window: a
    // minimised one measures 0 by 0, and a page placed then would stay blank when it comes back.
    const clamp = (v) => Math.round(Math.max(0, Math.min(v, 32_000)));
    const left = clamp(x), top = clamp(y);
    const bounds = { x: left, y: top, width: clamp(x + w) - left, height: clamp(y + h) - top };
    const radius = Number.isFinite(entry.radius) ? Math.round(Math.max(0, Math.min(entry.radius, 200))) : 0;
    return { id: isId(entry.id), bounds, radius };
  });
}

// --- files the user picks ---

const FILES = {
  bookmarks: { title: 'Import bookmarks', filters: [{ name: 'Bookmarks', extensions: ['html', 'htm'] }] },
  backup: { title: 'Open a Socket backup', filters: [{ name: 'Socket backup', extensions: ['json', 'txt'] }] },
};
async function openFile(kind) {
  if (!Object.hasOwn(FILES, kind)) fail('openFile: unknown kind');
  const { canceled, filePaths: [file] } = await dialog.showOpenDialog(getWindow(), { ...FILES[kind], properties: ['openFile'] });
  if (canceled) return null;
  if ((await stat(file)).size > 32 * 1024 * 1024) throw new Error('That file is too large');
  return { name: path.basename(file), text: await readFile(file, 'utf8') };
}
const safeName = (name) => name.replace(/[<>:"/\\|?*\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120) || 'page';
async function askWhere(name, extension) {
  const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
    defaultPath: path.join(app.getPath('downloads'), safeName(name) + (extension ? `.${extension}` : '')), ...(extension ? { filters: [{ name: extension.toUpperCase(), extensions: [extension] }] } : {}),
  });
  return canceled ? null : filePath;
}

let lastBreakers = '';
const api = {
  createTab: (id, isPrivate) => { tabs.create(isId(id), isPrivate === true); },
  destroyTab: (id) => { logins.forget(isId(id)); return tabs.destroy(id); },
  navigate: (id, url) => tabs.navigate(isId(id), url),
  back: (id) => tabs.back(isId(id)),
  forward: (id) => tabs.forward(isId(id)),
  reload: (id) => tabs.reload(isId(id)),
  stop: (id) => tabs.stop(isId(id)),
  show: (views) => tabs.show(readViews(views)),
  snapshot: (id) => tabs.snapshot(isId(id)),
  sleep: (id) => tabs.sleep(isId(id)),
  evaluate: (id, source) => tabs.evaluate(isId(id), isText(source, 4_000_000)),
  async setBlocking(config) {
    blocking.set(config);
    const breakers = JSON.stringify([config.sites, config.defaults]);
    if (breakers === lastBreakers) return;
    lastBreakers = breakers;
    tabs.markStale();
    if (config.defaults?.js === false) await sessions.dropServiceWorkers();
    else for (const [host, value] of Object.entries(config.sites ?? {})) if (value?.js === false) await sessions.dropServiceWorkers(host);
  },
  async load() { const json = await storage.load(); if (json) readSettings(json); return json; },
  save: (json) => { const done = storage.save(json); readSettings(json); return done; },
  copy: (text) => clipboard.writeText(isText(text, 10_000_000)),
  paste: () => clipboard.readText(),
  aiKeys: () => ask.keys(),
  setAiKey: (provider, key, base) => ask.setKey(provider, key, base),
  clearAiKey: (provider) => ask.clearKey(provider),
  ai: (provider, options) => ask.send(provider, options),
  async clearSiteData() { await sessions.clearAll(); return { restart: false }; },
  info: async () => ({ version: app.getVersion(), os: process.platform, packaged: app.isPackaged, secrets: await canKeepSecrets() }),
  zoom: (id, step) => tabs.zoom(isId(id), [1, -1, 0].includes(step) ? step : fail('bad step')),
  mute: (id, on) => tabs.mute(isId(id), on === true),
  print: (id) => { tabs.contents(isId(id))?.print({}, () => {}); },
  async savePage(id) {
    const contents = tabs.contents(isId(id));
    const file = contents && await askWhere(contents.getTitle(), 'mhtml');
    if (!file || contents.isDestroyed()) return false;
    await contents.savePage(file, 'MHTML');
    return true;
  },
  async capture(id) {
    const contents = tabs.contents(isId(id));
    const image = await contents?.capturePage();
    const file = image && !image.isEmpty() && await askWhere(contents.getTitle(), 'png');
    if (file) await writeFile(file, image.toPNG());
    return Boolean(file);
  },
  isDefault, makeDefault, openFile,
  async saveFile(name, text) {
    const file = await askWhere(isText(name, 200));
    if (file) await writeFile(file, isText(text, 32 * 1024 * 1024), 'utf8');
    return Boolean(file);
  },
  'logins.list': (id) => logins.list(isId(id)),
  'logins.all': () => logins.all(),
  'logins.fill': (id, login) => logins.fill(isId(id), isId(login)),
  'logins.save': (id) => logins.save(isId(id)),
  'logins.copy': (login) => logins.copy(isId(login)),
  'logins.remove': async (login) => { await logins.remove(isId(login)); },
  'logins.import': () => logins.import(),
  'update.check': () => updates.check(),
  'update.install': () => updates.install(),
};

function fromInterface(event) {
  const contents = getWindow()?.webContents;
  return Boolean(contents && event.sender === contents && event.senderFrame && event.senderFrame === contents.mainFrame && event.senderFrame.url.startsWith(UI_URL));
}

// --- window ---

function linksIn(argv) {
  return argv.slice(1).filter((arg) => /^https?:\/\//i.test(arg)).map(webUrl).filter(Boolean);
}
function openLinks(links) {
  if (!uiReady) { waitingLinks.push(...links); return; }
  for (const url of links) emit('newtab', { url, fromId: null, background: false });
}

function serveInterface(ses) {
  ses.protocol.handle('socket-ui', async (request) => {
    const { host, pathname } = new URL(request.url);
    if (host !== 'app' || pathname !== '/') return new Response(null, { status: 404 });
    return new Response(await readFile(UI_FILE), { headers: { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff' } });
  });
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (event) => event.preventDefault());
}

function createWindow() {
  const ses = session.fromPartition('persist:interface');
  serveInterface(ses);
  window = new BrowserWindow({
    name: 'main', windowStatePersistence: true,
    width: 1280, height: 820, minWidth: 720, minHeight: 480, show: false,
    title: 'Socket', icon: path.join(here, '..', 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#ffffff',
    titleBarStyle: 'hidden', ...(process.platform === 'darwin' ? {} : { titleBarOverlay: BAR }),
    webPreferences: {
      session: ses, preload: path.join(here, 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, navigateOnDragDrop: false, spellcheck: false,
    },
  });
  const contents = window.webContents;
  contents.ipc.handle('socket:call', (event, method, args) => {
    if (!fromInterface(event)) throw new Error('refused');
    if (typeof method !== 'string' || !Object.hasOwn(api, method) || !Array.isArray(args)) throw new TypeError('unknown call');
    return api[method](...args);
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { event.preventDefault(); window.setFullScreen(!window.isFullScreen()); }
    if (input.key === 'F12' && !app.isPackaged) { event.preventDefault(); contents.toggleDevTools(); }
  });
  contents.on('did-finish-load', () => {
    uiReady = true;
    openLinks(waitingLinks.splice(0));
    // Only now: at start they would hold up the window itself.
    filters.start(10_000).catch(() => {});
  });
  contents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || quitting) return;
    uiReady = false;
    setImmediate(() => { tabs.clear(); contents.reload(); });
  });
  // Back and forward buttons on mice and keyboards.
  window.on('app-command', (_event, command) => {
    if (command === 'browser-backward') emit('command', { name: 'back' });
    if (command === 'browser-forward') emit('command', { name: 'forward' });
  });
  window.once('ready-to-show', () => window.show());
  window.on('close', (event) => {
    const count = activeDownloads();
    if (!count) return;
    const answer = dialog.showMessageBoxSync(window, {
      type: 'question', title: 'Socket', message: count === 1 ? 'A download is still running' : `${count} downloads are still running`,
      detail: 'Closing Socket stops it.', buttons: ['Close anyway', 'Keep downloading'], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (answer === 1) event.preventDefault();
  });
  window.on('closed', () => { window = null; tabs.clear(); });
  contents.loadURL(UI_URL).catch((error) => {
    dialog.showErrorBox('Socket could not start', `The interface is missing. Run "npm run build" first.\n\n${UI_FILE}\n${error.message}`);
    app.quit();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv) => {
    if (!getWindow()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    openLinks(linksIn(argv));
  });
  app.on('window-all-closed', () => app.quit());
  // By default Electron answers a server that asks for a client certificate with the first one it finds.
  app.on('select-client-certificate', (event, _contents, _url, _certificates, callback) => { event.preventDefault(); callback(); });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { try { storage.flushSync(); } catch (error) { console.error('Could not save on exit:', error); } });
  waitingLinks.push(...linksIn(process.argv));
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);   // its hidden shortcuts would close and reload the interface
    readSettings(await storage.load());   // so the first frame already has the right colour
    createWindow();
  });
}
