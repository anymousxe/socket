// One native view per awake tab. Everything a page does arrives here and leaves as a Host API event.
import { WebContentsView, dialog } from 'electron';
import { commandFor, NEEDS_UI } from './keys.js';
import { wantsKeys, needsGesture } from './scripts.js';
import { isExternal } from './permissions.js';
import { showPageMenu } from './menu.js';

const ABORTED = -3;
const ERRORS = [
  [/NAME_NOT_RESOLVED|DNS/, 'No site lives at that address.'],
  [/INTERNET_DISCONNECTED|NETWORK_CHANGED/, 'You are offline.'],
  [/CONNECTION_REFUSED|ADDRESS_UNREACHABLE/, 'The site is not accepting connections.'],
  [/TIMED_OUT/, 'The site took too long to answer.'],
  [/CONNECTION_(RESET|CLOSED|ABORTED)|EMPTY_RESPONSE/, 'The site hung up.'],
  [/CERT|SSL/, 'The connection is not safe, so Socket stopped it.'],
  [/TOO_MANY_REDIRECTS/, 'The site keeps redirecting in circles.'],
];

export function webUrl(input) {
  if (typeof input !== 'string' || input.length > 200_000) return null;
  try {
    const url = new URL(input);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

export function createTabs({ getWindow, sessions, blocking, filters, emit, focusUI, searchUrl, onReady }) {
  const tabs = new Map();        // id -> tab
  const byContents = new Map();  // webContents.id -> tab
  let shown = new Map();         // id -> {bounds, radius}: what the interface last asked for
  let focusNext = null;          // tab that takes the keyboard when it appears
  let fullscreen = null;         // tab whose page fills the screen
  const destroyed = new Set();   // ids closed for good, until createTab asks for them again

  const findTab = (contents) => (contents ? byContents.get(contents.id) ?? null : null);
  const contentsOf = (tab) => (tab?.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null);

  function create(id, isPrivate = false) {
    destroyed.delete(id);
    let tab = tabs.get(id);
    if (!tab) {
      tab = {
        id, private: isPrivate, view: null, url: '', visible: false,
        doc: null,          // the committed document; `gone` once the page has left it
        ready: false, failed: false, pending: null, index: -1, waiters: new Set(),
        blocked: 0, blockedUrl: '', blockedTimer: null, asleep: null, stale: false, lastInput: 0,
      };
      tabs.set(id, tab);
    }
    return tab;
  }

  function settle(tab) {
    for (const wake of [...tab.waiters]) wake();
    tab.waiters.clear();
  }

  function endDocument(tab) {
    const doc = tab.doc;
    tab.doc = null;
    if (!doc) return;
    doc.gone = true;
    for (const callback of doc.onGone) callback();
    doc.onGone.clear();
  }

  function dropView(tab) {
    const view = tab.view;
    if (!view) return;
    if (fullscreen === tab) leaveFullscreen(tab);
    if (view.webContents?.isFocused?.()) focusUI();
    tab.view = null;
    tab.visible = false;
    tab.ready = false;
    tab.pending = null;
    tab.index = -1;
    clearTimeout(tab.blockedTimer);
    tab.blockedTimer = null;
    endDocument(tab);
    settle(tab);
    getWindow()?.contentView.removeChildView(view);
    byContents.delete(tab.contentsId);
    // A view does not take its page down with it: the page has to be closed, or it stays in memory.
    if (view.webContents && !view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false });
  }

  function sendNav(tab) {
    const history = contentsOf(tab)?.navigationHistory;
    if (history) emit('nav', { id: tab.id, canBack: history.canGoBack(), canForward: history.canGoForward() });
  }

  function sendUrl(tab, url) {
    const target = webUrl(url);
    const contents = contentsOf(tab);
    if (!target || !contents) return;
    const index = contents.navigationHistory.getActiveIndex();
    const asked = tab.pending;
    tab.pending = null;
    // The interface asked for one address and landed on another: announce the first, then correct it.
    if (asked && webUrl(asked) !== target) {
      emit('url', { id: tab.id, url: asked, replace: false });
      emit('url', { id: tab.id, url: target, replace: true });
    } else emit('url', { id: tab.id, url: target, replace: !asked && index === tab.index });
    tab.index = index;
    tab.url = target;
    sendNav(tab);
  }

  const progress = (tab, value) => emit('loading', { id: tab.id, loading: value < 1, progress: value });

  function openElsewhere(tab, url, background) {
    const target = webUrl(url);
    if (target) emit('newtab', { url: target, fromId: tab?.id ?? null, background });
  }

  function place(tab) {
    const spot = shown.get(tab.id);
    if (!tab.view) return;
    if (!spot) {
      if (!tab.visible) return;
      tab.visible = false;
      if (fullscreen === tab) leaveFullscreen(tab);
      const hadFocus = tab.view.webContents.isFocused();
      tab.view.setVisible(false);
      if (hadFocus) { focusNext = tab.id; focusUI(); }
      return;
    }
    if (fullscreen !== tab) {
      tab.view.setBorderRadius(spot.radius);
      tab.view.setBounds(spot.bounds);
    }
    if (!tab.visible) { tab.visible = true; tab.view.setVisible(true); }
    if (focusNext === tab.id) { focusNext = null; tab.view.webContents.focus(); }
  }

  function enterFullscreen(tab) {
    const window = getWindow();
    if (!window || !tab.visible) return;
    fullscreen = tab;
    const fill = () => {
      if (fullscreen !== tab || !tab.view) return;
      const { width, height } = window.getContentBounds();
      tab.view.setBorderRadius(0);
      tab.view.setBounds({ x: 0, y: 0, width, height });
    };
    window.contentView.addChildView(tab.view);   // to the top
    window.on('resize', fill);
    tab.stopFill = () => window.off('resize', fill);
    if (!window.isFullScreen()) { tab.madeFullscreen = true; window.setFullScreen(true); }
    fill();
  }

  function leaveFullscreen(tab) {
    if (fullscreen !== tab) return;
    fullscreen = null;
    tab.stopFill?.();
    const window = getWindow();
    if (tab.madeFullscreen && window?.isFullScreen()) window.setFullScreen(false);
    tab.madeFullscreen = false;
    if (tab.view) place(tab);
  }

  function ensureView(tab) {
    if (tab.view) return tab.view;
    const view = new WebContentsView({
      webPreferences: {
        session: sessions.for(tab.private),
        sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
        webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false, safeDialogs: true,
        focusOnNavigation: false,   // a page loading in the background must not steal the keyboard
        plugins: true,              // the built-in PDF reader
        autoplayPolicy: 'document-user-activation-required',
      },
    });
    const contents = view.webContents;
    tab.view = view;
    tab.contentsId = contents.id;
    byContents.set(contents.id, tab);
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    getWindow().contentView.addChildView(view);
    contents.setWebRTCIPHandlingPolicy('default_public_interface_only');
    listen(tab, contents);
    place(tab);
    return view;
  }

  function listen(tab, contents) {
    const live = (handler) => (...args) => { if (tab.view?.webContents === contents) handler(...args); };
    const on = (name, handler) => contents.on(name, live(handler));

    // --- where a page may go ---
    contents.setWindowOpenHandler(({ url, disposition }) => {
      // Pages may open tabs when the user just did something, not whenever they like.
      if (tab.view?.webContents === contents && Date.now() - tab.lastInput < 3000 && webUrl(url)) {
        tab.lastInput = 0;   // one click or key press opens one tab, not as many as the page can ask for
        openElsewhere(tab, url, disposition === 'background-tab');
      }
      return { action: 'deny' };
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
    // Without a listener Electron hands the page the first Bluetooth device it finds.
    contents.on('select-bluetooth-device', (event, _devices, callback) => { event.preventDefault(); callback(''); });
    const guard = (event) => {
      if (!event.isMainFrame || webUrl(event.url) || isExternal(event.url)) return;   // other apps go through a permission dialog
      event.preventDefault();
    };
    contents.on('will-frame-navigate', guard);
    contents.on('will-redirect', guard);
    contents.on('will-prevent-unload', (event) => {
      const window = getWindow();
      const stay = window && tab.visible && dialog.showMessageBoxSync(window, {
        type: 'question', title: 'Socket', message: 'Leave this page?', detail: 'Changes you made may not be saved.', buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1, noLink: true,
      }) === 1;
      if (!stay) event.preventDefault();   // "prevent" here means: ignore the page's objection
      else tab.pending = null;
    });

    // --- loading ---
    on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) progress(tab, 0.1);
    });
    on('did-navigate', (_event, url) => {
      endDocument(tab);
      tab.doc = { gone: false, onGone: new Set() };
      tab.ready = false;
      tab.failed = false;
      tab.stale = false;
      tab.blocked = 0;
      emit('blocked', { id: tab.id, count: 0, url: '' });
      sendUrl(tab, url);
      progress(tab, 0.5);
      allowAutoplay(tab, contents);
      tidy(tab, contents);
    });
    on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      // Some sites rewrite their own address to the same thing over and over.
      if (url === tab.url && contents.navigationHistory.getActiveIndex() === tab.index) return;
      sendUrl(tab, url);
    });
    on('dom-ready', () => {
      tab.ready = true;
      progress(tab, 0.8);
      settle(tab);
      onReady?.(tab.id);
    });
    on('did-stop-loading', () => {
      if (contents.isLoadingMainFrame()) return;
      progress(tab, 1);
      sendNav(tab);
      settle(tab);
    });
    on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame) return;
      if (code !== ABORTED) {
        endDocument(tab);
        tab.failed = true;
        tab.ready = false;
        tab.url = webUrl(url) ?? tab.url;
        const [, message] = ERRORS.find(([pattern]) => pattern.test(description)) ?? [null, 'The page did not load.'];
        emit('error', { id: tab.id, url: tab.url, message: `${message} (${description || code})` });
      }
      tab.pending = null;
      settle(tab);
    });
    on('audio-state-changed', () => sendAudio(tab));
    on('page-title-updated', (_event, title) => { if (!tab.failed) emit('title', { id: tab.id, title: String(title).slice(0, 1000) }); });
    on('render-process-gone', (_event, { reason }) => {
      if (reason === 'clean-exit') return;
      const url = tab.url;
      tab.failed = true;
      // Not from inside the crashed page's own event.
      setImmediate(() => { dropView(tab); progress(tab, 1); emit('error', { id: tab.id, url, message: 'The page crashed.' }); });
    });

    // --- hands on the page ---
    on('focus', () => emit('focus', { id: tab.id }));
    on('before-input-event', (event, input) => {
      if (input.type === 'keyDown') tab.lastInput = Date.now();
      if (shellKey(contents, input)) return event.preventDefault();
      const name = commandFor(input);
      if (!name) return;
      if (name === 'zap') {   // Ctrl+Shift+Z is also redo
        if (tab.passKey) { tab.passKey = false; return; }
        event.preventDefault();
        return void zapOrRedo(tab, contents);
      }
      event.preventDefault();
      if (NEEDS_UI.has(name)) focusUI();
      emit('command', { name });
    });
    on('before-mouse-event', (_event, mouse) => { if (mouse.type === 'mouseDown' || mouse.type === 'mouseUp') tab.lastInput = Date.now(); });
    on('input-event', (_event, input) => { if (/^(mouseDown|mouseUp|touchStart|touchEnd|gestureTap|rawKeyDown|keyDown)$/.test(input.type)) tab.lastInput = Date.now(); });
    on('zoom-changed', (_event, direction) => emit('command', { name: direction === 'in' ? 'zoom-in' : 'zoom-out' }));
    on('context-menu', (_event, params) => {
      const window = getWindow();
      if (window && tab.visible) showPageMenu({ window, contents, params, emit, searchUrl, open: (url, background) => openElsewhere(tab, url, background) });
    });
    on('enter-html-full-screen', () => enterFullscreen(tab));
    on('leave-html-full-screen', () => leaveFullscreen(tab));
  }

  // Pages start with autoplay off. Where the user allowed it, count the visit itself as a user gesture.
  function allowAutoplay(tab, contents) {
    let host = '';
    try { host = new URL(tab.url).hostname; } catch { return; }
    if (blocking.breakersFor(host).autoplay) contents.mainFrame.executeJavaScript('0', true).catch(() => {});
  }

  // Hides the empty boxes blocked ads leave behind.
  function tidy(tab, contents) {
    let host = '';
    try { host = new URL(tab.url).hostname; } catch { return; }
    const css = blocking.breakersFor(host).ads ? '' : filters.styles(tab.url);
    if (css) contents.insertCSS(css, { cssOrigin: 'user' }).catch(() => {});
  }

  function sendAudio(tab) {
    const contents = contentsOf(tab);
    if (contents) emit('audio', { id: tab.id, playing: contents.isCurrentlyAudible(), muted: contents.isAudioMuted() });
  }

  // While the user is typing, give the key back to the page.
  async function zapOrRedo(tab, contents) {
    const typing = await contents.mainFrame.executeJavaScript("(() => { const e = document.activeElement; return !!e && (e.isContentEditable || /^(input|textarea|iframe|frame)$/i.test(e.tagName)); })()").catch(() => false);
    if (contents.isDestroyed()) return;
    if (!typing) return emit('command', { name: 'zap' });
    tab.passKey = true;
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers: ['control', 'shift'] });
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers: ['control', 'shift'] });
    setTimeout(() => { tab.passKey = false; }, 100);
  }

  function zoom(contents, step) {
    contents.setZoomLevel(step === 0 ? 0 : Math.max(-5, Math.min(6, contents.getZoomLevel() + step)));
  }

  // Keys the shell answers itself. The interface has no part in them.
  function shellKey(contents, input) {
    if (input.type !== 'keyDown') return false;
    const { control, shift, alt, key } = input;
    if (key === 'F11' && !control && !alt) {
      const window = getWindow();
      if (fullscreen) contents.mainFrame.executeJavaScript('document.exitFullscreen().catch(() => {})').catch(() => {});
      else window?.setFullScreen(!window.isFullScreen());
      return true;
    }
    if (key === 'F12' || (control && shift && !alt && key.toLowerCase() === 'i')) { contents.toggleDevTools(); return true; }
    if (!control || alt) return false;
    if (key === 'F5') { contents.reloadIgnoringCache(); return true; }
    return false;
  }

  async function navigate(id, url) {
    const target = webUrl(url);
    if (!target) throw new TypeError('navigate: only http and https addresses');
    // A navigate that was still on its way when the tab closed would reopen it outside its private session.
    if (destroyed.has(id)) return;
    const tab = create(id);
    const saved = tab.asleep;
    tab.asleep = null;
    const contents = ensureView(tab).webContents;
    tab.pending = url;
    tab.failed = false;
    tab.ready = false;
    tab.url = target;
    if (tab.visible) contents.focus(); else focusNext = id;
    // Waking the same page brings back its scroll position, form text and history.
    if (saved && saved.entries[saved.index]?.url === target) contents.navigationHistory.restore(saved).catch(() => {});
    else contents.loadURL(target).catch(() => {});   // failures arrive through did-fail-load
  }

  function whenReady(tab) {
    if (tab.ready || tab.failed || !tab.view) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(done, 20_000);
      function done() { clearTimeout(timer); tab.waiters.delete(done); resolve(); }
      tab.waiters.add(done);
    });
  }

  // Socket's page scripts run in their own JavaScript world: the same page, but the page cannot reach their
  // state or their built-ins, so it can neither answer the fuse for the user nor make up what was zapped.
  // Asked through the debugger, because Electron's own isolated-world call waits for the page to finish
  // loading, and some pages never do.
  async function runApart(contents, doc, expression, userGesture) {
    const tools = contents.debugger;
    if (!tools.isAttached()) tools.attach('1.3');
    doc.world ??= tools.sendCommand('Page.getFrameTree')
      .then(({ frameTree }) => tools.sendCommand('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'socket' }))
      .then(({ executionContextId }) => executionContextId);
    const contextId = await doc.world;
    const { result, exceptionDetails } = await tools.sendCommand('Runtime.evaluate', { expression, contextId, userGesture, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value ?? null;
  }

  return {
    findTab,
    create,
    navigate,
    destroy(id) {
      destroyed.add(id);
      const tab = tabs.get(id);
      if (!tab) return;
      dropView(tab);
      tabs.delete(id);
      shown.delete(id);
      if (focusNext === id) focusNext = null;
      if (tab.private && ![...tabs.values()].some((other) => other.private)) return sessions.forgetPrivate();
    },
    back(id) { const h = contentsOf(tabs.get(id))?.navigationHistory; if (h?.canGoBack()) h.goBack(); },
    forward(id) { const h = contentsOf(tabs.get(id))?.navigationHistory; if (h?.canGoForward()) h.goForward(); },
    reload(id) {
      const tab = tabs.get(id);
      if (!tab?.url) return;
      const contents = contentsOf(tab);
      if (!contents || tab.failed) return navigate(id, tab.url);
      // After a breaker changed, cached copies would still show what it is meant to stop.
      if (tab.stale) contents.reloadIgnoringCache(); else contents.reload();
    },
    stop(id) { contentsOf(tabs.get(id))?.stop(); },
    contents: (id) => contentsOf(tabs.get(id)),
    address: (id) => (tabs.get(id)?.failed ? '' : contentsOf(tabs.get(id))?.mainFrame.url ?? ''),
    isPrivate: (id) => tabs.get(id)?.private === true,
    zoom(id, step) {
      const contents = contentsOf(tabs.get(id));
      if (!contents) return 100;
      zoom(contents, step * 0.5);
      return Math.round(1.2 ** contents.getZoomLevel() * 100);
    },
    mute(id, on) { const tab = tabs.get(id); contentsOf(tab)?.setAudioMuted(on); if (tab) sendAudio(tab); },
    /** For the shell's own scripts. Gives up when the page is left, and never runs in the one that follows. */
    async runInPage(id, source) {
      const tab = tabs.get(id), contents = contentsOf(tab), doc = tab?.doc;
      if (!contents || !doc || tab.failed) return null;
      return Promise.race([runApart(contents, doc, source, false), new Promise((resolve) => doc.onGone.add(() => resolve(null)))]);
    },
    show(views) {
      shown = new Map(views.map((v) => [v.id, v]));
      if (views.length && focusNext && !shown.has(focusNext)) focusNext = null;
      // Hide first, so focus and pixels never land on a page that is on its way out.
      for (const tab of tabs.values()) if (!shown.has(tab.id)) place(tab);
      for (const tab of tabs.values()) if (shown.has(tab.id)) place(tab);
    },
    async snapshot(id) {
      const tab = tabs.get(id);
      const contents = contentsOf(tab);
      if (!contents || !tab.visible) return null;
      const image = await Promise.race([contents.capturePage(), new Promise((r) => setTimeout(r, 1000, null))]).catch(() => null);
      return image && !image.isEmpty() ? `data:image/jpeg;base64,${image.toJPEG(88).toString('base64')}` : null;
    },
    sleep(id) {
      const tab = tabs.get(id);
      const contents = contentsOf(tab);
      if (!contents) return;
      const history = contents.navigationHistory;
      if (!tab.failed && tab.doc) tab.asleep = { entries: history.getAllEntries(), index: history.getActiveIndex() };
      dropView(tab);
    },
    async evaluate(id, source) {
      const tab = tabs.get(id);
      if (!tab?.view) return null;
      await whenReady(tab);
      const contents = contentsOf(tab);
      const doc = tab.doc;
      if (!contents || !doc || tab.failed) return null;
      if (wantsKeys(source)) { if (tab.visible) contents.focus(); else focusNext = id; }
      // Scripts can wait on the user for minutes. If the page leaves first, they never answer: we do.
      return Promise.race([
        runApart(contents, doc, source, needsGesture(source)),
        new Promise((resolve) => doc.onGone.add(() => resolve(null))),
      ]);
    },
    countBlocked(contentsId, url) {
      const tab = byContents.get(contentsId);
      if (!tab) return;
      tab.blocked++;
      tab.blockedUrl = url;
      tab.blockedTimer ??= setTimeout(() => {
        tab.blockedTimer = null;
        emit('blocked', { id: tab.id, count: tab.blocked, url: tab.blockedUrl });
      }, 80);
    },
    markStale() { for (const tab of tabs.values()) tab.stale = true; },
    clear() {
      for (const tab of tabs.values()) dropView(tab);
      tabs.clear(); destroyed.clear(); shown = new Map(); focusNext = null;
      return sessions.forgetPrivate();   // no private tab is left to own what private browsing stored
    },
  };
}
