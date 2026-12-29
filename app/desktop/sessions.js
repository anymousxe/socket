// Network rules for the two places web pages live: the normal profile and the in-memory private one.
import { app, session } from 'electron';
import { hostOf } from './blocking.js';
import { setupPermissions } from './permissions.js';
import { setupDownloads } from './downloads.js';

const NORMAL = 'persist:web';
const PRIVATE = 'private';   // no "persist:" prefix, so it never touches the disk

// The page a request belongs to. The frame's committed address can lag a moment behind a navigation,
// so for requests made by the page itself the initiator is the better witness.
function pageHostOf(details) {
  if (details.resourceType === 'mainFrame') return hostOf(details.url);
  try {
    const frame = details.frame;
    if (frame) {
      if (!frame.parent) return hostOf(details.initiatorOrigin) || hostOf(frame.url);
      return hostOf(frame.top?.url);
    }
  } catch { /* the frame is already gone */ }
  return hostOf(details.initiatorOrigin) || hostOf(details.referrer);   // service and shared workers
}

function editHeader(headers, name, change) {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  const next = change(key ? [].concat(headers[key]) : []);
  if (next.length) headers[key ?? name] = next;
  else if (key) delete headers[key];
}

export function createSessions({ blocking, getWindow, findTab, emit, onBlocked }) {
  function setup(partition, isPrivate) {
    const ses = session.fromPartition(partition);
    const { webRequest } = ses;

    webRequest.onBeforeRequest((details, callback) => {
      if (details.resourceType === 'mainFrame' && !/^(https?|devtools):/i.test(details.url)) return callback({ cancel: true });
      const pageHost = pageHostOf(details);
      const stopped = blocking.decide(details.url, details.resourceType, pageHost, details.referrer);
      if (stopped === 'ads') onBlocked(details.webContentsId, details.url);
      callback({ cancel: stopped !== null });
    });

    webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = details.requestHeaders;
      if (dropsCookies(details)) for (const key of Object.keys(headers)) if (key.toLowerCase() === 'cookie') delete headers[key];
      callback({ requestHeaders: headers });
    });

    webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...details.responseHeaders };
      let changed = false;
      if (dropsCookies(details)) {
        editHeader(headers, 'Set-Cookie', () => []);
        changed = true;
      }
      if (/^(main|sub)Frame$/.test(details.resourceType)) {
        const host = pageHostOf(details);
        // A second policy can only tighten the first one. Scripts Socket runs itself are not affected.
        if (host && !blocking.breakersFor(host).js) {
          editHeader(headers, 'Content-Security-Policy', (list) => [...list, "script-src 'none'; worker-src 'none'"]);
          changed = true;
        }
      }
      callback(changed ? { responseHeaders: headers } : {});
    });

    const permissions = setupPermissions(ses, { getWindow, findTab });
    setupDownloads(ses, { getWindow, findTab, emit, isPrivate });
    return { ses, permissions };
  }

  function dropsCookies(details) {
    if (details.resourceType === 'mainFrame') return false;
    const host = hostOf(details.url);
    const pageHost = pageHostOf(details);
    return Boolean(host && pageHost && blocking.isThirdParty(host, pageHost) && !blocking.breakersFor(pageHost).cookies);
  }

  let normal = null;
  let hidden = null;
  return {
    for(isPrivate) {
      if (isPrivate) return (hidden ??= setup(PRIVATE, true)).ses;
      return (normal ??= setup(NORMAL, false)).ses;
    },
    // The last private tab is gone: so is everything it left behind.
    async forgetPrivate() {
      if (!hidden) return;
      hidden.permissions.forget();
      await Promise.allSettled([hidden.ses.clearStorageData(), hidden.ses.clearCache(), hidden.ses.clearAuthCache(), hidden.ses.closeAllConnections()]);
    },
    /** Cookies, logins, caches: everything sites have left here. */
    async clearAll() {
      const sets = [normal ?? (normal = setup(NORMAL, false)), hidden].filter(Boolean);
      await Promise.all(sets.flatMap(({ ses, permissions }) => { permissions.forget(); return [ses.clearStorageData(), ses.clearCache(), ses.clearAuthCache()]; }));
    },
    // Pages answered by a service worker skip the network, and with it the JavaScript breaker.
    async dropServiceWorkers(host) {
      const sets = [normal, hidden].filter(Boolean);
      const origins = host ? [`https://${host}`, `http://${host}`] : [undefined];
      await Promise.allSettled(sets.flatMap(({ ses }) => origins.map((origin) => ses.clearStorageData({ origin, storages: ['serviceworkers'] }))));
    },
  };
}

// Sites that sniff for Electron serve broken pages or refuse sign-in, so present the plain Chromium underneath.
export function cleanUserAgent() {
  app.userAgentFallback = app.userAgentFallback.replace(/\s(?!Mozilla|AppleWebKit|Chrome|Safari)[^\s/()]+\/[\w.-]+(?=\s|$)/g, '');
}
