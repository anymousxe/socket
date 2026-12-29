// Files go to the Downloads folder. Programs, and downloads nobody clicked for, ask first.
import { app, dialog, Notification, shell } from 'electron';
import { existsSync } from 'node:fs';
import { writeFile, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

const RISKY = /\.(exe|msi|msp|mst|msu|msix|msixbundle|appx|appxbundle|appinstaller|appref-ms|ps1xml|psd1|chm|xll|vsix|diagcab|website|theme|themepack|ppkg|ws|wsc|sct|py|pyw|sh|command|desktop|dmg|pkg|app|deb|rpm|appimage|apk|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|dll|jar|reg|lnk|url|iso|img|vhdx?|inf|msc|gadget|application|settingcontent-ms|library-ms|search-ms)$/i;
const active = new Map();
let nextKey = 1;

export const activeDownloads = () => active.size;

function freePath(dir, name) {
  // Runs of spaces would push the real ending out of sight in the question.
  const clean = path.basename(name).replace(/\s+/g, ' ').replace(/[<>:"/\\|?*\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/[. ]+$/, '') || 'download';
  const { name: stem, ext } = path.parse(clean.slice(-180));
  const taken = new Set([...active.values()].map((item) => item.getSavePath().toLowerCase()));
  for (let n = 0; ; n++) {
    const candidate = path.join(dir, n ? `${stem} (${n})${ext}` : stem + ext);
    if (!existsSync(candidate) && !taken.has(candidate.toLowerCase())) return candidate;
  }
}

// Tell Windows the file came from the web, so SmartScreen and Office treat it with care.
async function markFromWeb(file) {
  if (process.platform !== 'win32') return;
  try { await stat(file + ':Zone.Identifier'); } catch {
    await writeFile(file + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});
  }
}

function showProgress(window) {
  if (!window) return;
  let received = 0, total = 0, unknown = false;
  for (const item of active.values()) {
    received += item.getReceivedBytes();
    total += item.getTotalBytes();
    if (!item.getTotalBytes()) unknown = true;
  }
  if (!active.size) window.setProgressBar(-1);
  else if (unknown || !total) window.setProgressBar(2);
  else window.setProgressBar(Math.min(received / total, 1));
}

export function setupDownloads(session, { getWindow, findTab, emit }) {
  session.on('will-download', (event, item, contents) => {
    if (!/^(https?|blob|data):/i.test(item.getURL())) return event.preventDefault();
    const file = freePath(app.getPath('downloads'), item.getFilename());
    const name = path.basename(file);
    const key = `d${nextKey++}`;
    const tab = findTab(contents);
    const mustAsk = RISKY.test(name) || !item.hasUserGesture();
    // A page cannot stack up questions, or repeat one the user said no to without being touched again.
    if (mustAsk && tab && (tab.askingDownload || (tab.refusedDownload && !(tab.lastInput > tab.refusedDownload)))) return event.preventDefault();
    const id = tab?.id ?? null;
    let refused = false;
    item.setSavePath(file);
    active.set(key, item);

    const report = (state) => {
      emit('download', { key, id, name, state, received: item.getReceivedBytes(), total: item.getTotalBytes() });
      showProgress(getWindow());
    };

    if (mustAsk) {
      item.pause();
      if (tab) tab.askingDownload = true;
      let host = '';
      try { host = new URL(contents?.getURL() || item.getURL()).host; } catch { /* unnamed source */ }
      const window = getWindow();
      const options = {
        type: 'question', title: 'Socket', message: `Save ${name}?`, buttons: ['Save', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        detail: `${host || 'This page'} wants to put this file in your Downloads folder.${RISKY.test(name) ? ' It is a program: only save it if you trust where it came from.' : ''}`,
      };
      (window ? dialog.showMessageBox(window, options) : Promise.resolve({ response: 1 })).then(({ response }) => {
        if (tab) { tab.askingDownload = false; if (response !== 0) tab.refusedDownload = Date.now(); }
        if (response === 0) { if (active.has(key)) item.resume(); return; }
        refused = true;
        // A tiny file can be finished before the answer comes.
        if (active.has(key)) item.cancel(); else unlink(file).catch(() => {});
      });
    }

    report('progress');
    let last = 0, retries = 0;
    item.on('updated', (_event, state) => {
      // A dropped connection is never "done" on its own: try again a few times, then give up out loud.
      if (state === 'interrupted') {
        if (item.canResume() && retries++ < 3) setTimeout(() => { if (active.has(key)) item.resume(); }, 1500);
        else item.cancel();
        return;
      }
      if (Date.now() - last < 200) return;
      last = Date.now();
      report('progress');
    });
    item.once('done', async (_event, state) => {
      report(state === 'completed' ? 'done' : 'failed');
      active.delete(key);
      showProgress(getWindow());
      if (state !== 'completed' || refused) return;
      await markFromWeb(file);
      if (!Notification.isSupported()) return;
      const note = new Notification({ title: 'Download finished', body: name, silent: true });
      note.on('click', () => shell.showItemInFolder(file));
      note.show();
    });
  });
}
