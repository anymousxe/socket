// Everything a site asks for is refused unless it is harmless or the user says yes in a dialog.
import { dialog } from 'electron';

const HARMLESS = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'screen-wake-lock']);
const ASK = {
  geolocation: 'know your location',
  'geolocation-approximate': 'know your approximate location',
  notifications: 'show notifications',
  'clipboard-read': 'read what you have copied',
  'local-network': 'connect to devices on your network',
  'local-network-access': 'connect to devices on your network',
  'loopback-network': 'connect to other programs on this computer',
};
const EXTERNAL = new Set(['mailto:', 'tel:', 'sms:', 'zoommtg:', 'msteams:', 'slack:', 'discord:', 'spotify:', 'steam:', 'vscode:']);

const originOf = (url) => { try { return new URL(url).origin; } catch { return 'null'; } };

export const isExternal = (url) => { try { return EXTERNAL.has(new URL(url).protocol); } catch { return false; } };

export function setupPermissions(session, { getWindow, findTab }) {
  const answers = new Map();   // `${origin} ${what}` -> boolean, forgotten when Socket closes
  let queue = Promise.resolve();

  // One dialog at a time. It closes itself (as a no) when the page that asked goes away.
  function ask(tab, message, detail, allow) {
    const doc = tab.doc;
    const run = async () => {
      const window = getWindow();
      if (!window || doc.gone || !tab.visible) return null;   // never asked, so nothing to remember
      const abort = new AbortController();
      doc.onGone.add(() => abort.abort());
      const { response } = await dialog.showMessageBox(window, {
        type: 'question', title: 'Socket', message, detail, buttons: [allow, 'Block'], defaultId: 1, cancelId: 1, noLink: true, signal: abort.signal,
      });
      return doc.gone ? null : response === 0;
    };
    const result = queue.then(run, run).catch(() => null);
    queue = result;
    return result;
  }

  async function decide(contents, permission, details) {
    if (HARMLESS.has(permission)) return true;
    const tab = findTab(contents);
    if (!tab?.doc) return false;
    const top = originOf(contents.getURL());
    const origin = originOf(details.securityOrigin || details.requestingUrl);

    if (permission === 'openExternal') {
      if (!isExternal(details.externalURL)) return false;
      // One question at a time, and after a no the user has to touch the page again before the next one.
      if (tab.askingExternal || (tab.refusedExternal && !(tab.lastInput > tab.refusedExternal))) return false;
      const url = new URL(details.externalURL);
      const shown = details.externalURL.length > 120 ? details.externalURL.slice(0, 120) + '…' : details.externalURL;
      tab.askingExternal = true;
      const answer = await ask(tab, `${new URL(contents.getURL()).host} wants to open another app`, `It is trying to open a "${url.protocol.slice(0, -1)}" link:\n${shown}`, 'Open it');
      tab.askingExternal = false;
      if (answer === false) tab.refusedExternal = Date.now();
      return answer === true;
    }

    // Embedded frames from other sites do not get to ask.
    if (origin === 'null' || origin !== top) return false;
    const wants = [];
    if (permission === 'media') {
      if (details.mediaTypes?.includes('video')) wants.push(['camera', 'use your camera']);
      if (details.mediaTypes?.includes('audio')) wants.push(['microphone', 'use your microphone']);
    } else if (ASK[permission]) wants.push([permission, ASK[permission]]);
    if (!wants.length) return false;

    const keys = wants.map(([what]) => `${origin} ${what}`);
    if (keys.every((key) => answers.get(key) === true)) return true;
    if (keys.some((key) => answers.get(key) === false)) return false;
    const yes = await ask(tab, `${new URL(origin).host} wants to ${wants.map(([, text]) => text).join(' and ')}`, 'Your answer is kept until you close Socket.', 'Allow');
    if (yes !== null) for (const key of keys) answers.set(key, yes);
    return yes === true;
  }

  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    decide(contents, permission, details).then(callback, () => callback(false));
  });
  session.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) => {
    if (HARMLESS.has(permission)) return true;
    const what = permission === 'media' ? { video: 'camera', audio: 'microphone' }[details.mediaType] : permission;
    return answers.get(`${originOf(requestingOrigin)} ${what}`) === true;
  });
  session.setDevicePermissionHandler(() => false);
  return { forget: () => answers.clear() };
}
