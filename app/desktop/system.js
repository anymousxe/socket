// Socket and the computer it runs on: default browser, updates.
import { app, shell } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const HANDLER = 'SocketHTML';
const DESKTOP_FILE = 'socket-browser.desktop';

export async function isDefault() {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'], { windowsHide: true });
      return stdout.includes(HANDLER);
    }
    if (process.platform === 'linux') return (await run('xdg-settings', ['get', 'default-web-browser'])).stdout.trim() === DESKTOP_FILE;
    return app.isDefaultProtocolClient('https');
  } catch { return false; }
}

/** Windows lets nobody but the user pick a browser, so Socket signs up as a candidate and opens that page of Settings. */
export async function makeDefault() {
  if (!app.isPackaged) throw new Error('Only the installed app can be the default browser');
  if (process.platform === 'win32') {
    const exe = process.env.PORTABLE_EXECUTABLE_FILE ?? process.execPath;
    const set = (key, name, value) => run('reg.exe', ['add', `HKCU\\Software\\${key}`, ...(name ? ['/v', name] : ['/ve']), '/t', 'REG_SZ', '/d', value, '/f'], { windowsHide: true });
    const client = 'Clients\\StartMenuInternet\\Socket';
    for (const [key, name, value] of [
      [`Classes\\${HANDLER}`, '', 'Socket web page'], [`Classes\\${HANDLER}\\DefaultIcon`, '', `${exe},0`], [`Classes\\${HANDLER}\\shell\\open\\command`, '', `"${exe}" "%1"`],
      [client, '', 'Socket'], [`${client}\\DefaultIcon`, '', `${exe},0`], [`${client}\\shell\\open\\command`, '', `"${exe}"`],
      [`${client}\\Capabilities`, 'ApplicationName', 'Socket'], [`${client}\\Capabilities`, 'ApplicationDescription', 'A small black and white browser'],
      [`${client}\\Capabilities\\URLAssociations`, 'http', HANDLER], [`${client}\\Capabilities\\URLAssociations`, 'https', HANDLER],
      ['RegisteredApplications', 'Socket', `Software\\${client}\\Capabilities`],
    ]) await set(key, name, value);
    await shell.openExternal('ms-settings:defaultapps?registeredAppUser=Socket');
  } else if (process.platform === 'linux') await run('xdg-settings', ['set', 'default-web-browser', DESKTOP_FILE]);
  else app.setAsDefaultProtocolClient('https');
}

/** Updates come from the project's GitHub releases. Nothing is downloaded until the user says so. */
export function createUpdates(emit) {
  const packageType = path.join(process.resourcesPath ?? '', 'package-type');
  const supported = app.isPackaged && (process.platform === 'win32' ? !process.env.PORTABLE_EXECUTABLE_FILE : process.platform === 'linux' && (Boolean(process.env.APPIMAGE) || existsSync(packageType)));
  let updater = null;
  let state = 'current';
  async function load() {
    if (updater) return updater;
    updater = (await import('electron-updater')).default.autoUpdater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.logger = null;
    updater.on('error', () => { state = 'error'; emit('update', { state }); });
    updater.on('download-progress', ({ percent }) => emit('update', { state: 'available', percent: Math.round(percent) }));
    updater.on('update-downloaded', ({ version }) => { state = 'ready'; emit('update', { state, version }); });
    return updater;
  }
  return {
    async check() {
      if (!supported) return { state: 'unsupported' };
      try {
        const result = await (await load()).checkForUpdates();
        if (state === 'ready') return { state, version: result?.updateInfo.version };
        state = result?.isUpdateAvailable ? 'available' : 'current';
        return { state, version: result?.updateInfo.version };
      } catch { return { state: 'error' }; }
    },
    async install() {
      if (!supported) return;
      const tool = await load();
      if (state !== 'ready') await tool.downloadUpdate();
      tool.quitAndInstall();
    },
  };
}
