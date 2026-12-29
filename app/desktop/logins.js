// Saved passwords. The interface only ever learns sites and usernames; passwords go from this process
// straight into the page they were saved for.
import { clipboard, dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { loginSite, readLogins } from './logins-pure.js';

// ----- the parts that run in a page, in Socket's own JavaScript world -----

function fields() {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 8 && r.height > 8 && !e.disabled && getComputedStyle(e).visibility !== 'hidden'; };
  const inputs = [...document.querySelectorAll('input')].filter(seen);
  const secrets = inputs.filter((e) => e.type === 'password');
  // A form asking for a new password twice is a sign-up or a change: the first box is the one that counts.
  const password = secrets.find((e) => e.autocomplete === 'current-password') ?? secrets[0] ?? null;
  const names = inputs.filter((e) => ['text', 'email', 'tel', ''].includes(e.type) && !/search|otp|one-time/i.test(`${e.name} ${e.autocomplete} ${e.role ?? ''}`));
  const named = names.find((e) => /username|email/i.test(e.autocomplete));
  const before = password ? names.filter((e) => e.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING && (!password.form || e.form === password.form)).at(-1) : null;
  return { password, username: before ?? named ?? (password ? null : names.find((e) => /user|mail|login/i.test(`${e.name} ${e.id}`)) ?? null) };
}
function readForm() {
  const { password, username } = fields();
  return password?.value ? { username: username?.value ?? '', password: password.value } : null;
}
function fillForm(login) {
  const { password, username } = fields();
  const put = (field, value) => {
    if (!field || field.readOnly) return false;
    field.focus();
    // Frameworks watch the real setter, not the property on their own element.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
    return true;
  };
  const named = login.username ? put(username, login.username) : false;
  return put(password, login.password) || named;
}
/** Answers once, when someone sends a login form. */
function watchForm() {
  const key = Symbol.for('socket.login');
  return window[key] ??= new Promise((resolve) => {
    let name = '';
    const look = () => { const found = readForm(); if (found) resolve({ ...found, username: found.username || name }); };
    // Some sites ask for the name on one screen and the password on the next.
    addEventListener('change', (e) => { if (e.isTrusted && e.target?.matches?.('input[type=email],input[autocomplete*=username],input[name*=user i],input[name*=email i]')) name = e.target.value; }, true);
    addEventListener('submit', look, true);
    addEventListener('keydown', (e) => { if (e.isTrusted && e.key === 'Enter' && e.target?.matches?.('input')) look(); }, true);
    addEventListener('click', (e) => {
      const button = e.isTrusted && e.target?.closest?.('button,input[type=submit],[role=button]');
      if (button && (!button.type || button.type === 'submit' || /log.?in|sign.?in|continue|next/i.test(button.textContent))) look();
    }, true);
  });
}
const script = (main, ...args) => `(() => {\n${[fields, readForm].join('\n')}\nreturn (${main})(${args.map((a) => JSON.stringify(a)).join(', ')});\n})()`;

export function createLogins(file, { tabs, getWindow, emit }) {
  const pending = new Map();   // tab id -> a login that was just used and is not saved yet
  let clearing = null;

  const site = (id) => loginSite(tabs.address(id));
  const same = (a, b) => a.site === b.site && a.username === b.username;

  async function watch(id) {
    const where = site(id);
    if (!where || tabs.isPrivate(id)) return;
    const typed = await tabs.runInPage(id, script(watchForm)).catch(() => null);
    if (!typed?.password || typeof typed.password !== 'string' || typeof typed.username !== 'string') return;
    const login = { site: where, username: typed.username.slice(0, 500), password: typed.password.slice(0, 2000) };
    const saved = await file.load().catch(() => null);
    if (!saved || saved.logins.some((l) => same(l, login) && l.password === login.password)) return;
    pending.set(id, login);
    setTimeout(() => { if (pending.get(id) === login) pending.delete(id); }, 5 * 60_000);
    emit('login', { id, site: login.site, username: login.username });
  }

  return {
    watch,
    forget: (id) => pending.delete(id),
    async list(id) {
      const where = site(id);
      return where ? (await file.load()).logins.filter((l) => l.site === where).map(({ id: key, username }) => ({ id: key, username })) : [];
    },
    async all() {
      return (await file.load()).logins.map(({ id, site: where, username }) => ({ id, site: where, username })).sort((a, b) => a.site.localeCompare(b.site));
    },
    async fill(tabId, loginId) {
      const login = (await file.load()).logins.find((l) => l.id === loginId);
      if (!login || site(tabId) !== login.site) return false;
      return (await tabs.runInPage(tabId, script(fillForm, { username: login.username, password: login.password }), login.site)) === true;
    },
    async save(tabId) {
      let login = pending.get(tabId);
      if (!login) {
        const where = site(tabId);
        const typed = where ? await tabs.runInPage(tabId, script(readForm)) : null;
        if (!typed?.password) return null;
        login = { site: where, username: String(typed.username).slice(0, 500), password: String(typed.password).slice(0, 2000) };
      }
      const updated = await file.update((data) => {
        const old = data.logins.find((l) => same(l, login));
        if (old) old.password = login.password; else data.logins.push({ id: randomUUID(), ...login });
        return Boolean(old);
      });
      pending.delete(tabId);
      return { site: login.site, username: login.username, updated };
    },
    async copy(loginId) {
      const login = (await file.load()).logins.find((l) => l.id === loginId);
      if (!login) return;
      await clipboard.writeText(login.password);
      clearTimeout(clearing);
      clearing = setTimeout(async () => { if ((await clipboard.readText().catch(() => '')) === login.password) clipboard.clear(); }, 30_000);
    },
    remove: (loginId) => file.update((data) => { data.logins = data.logins.filter((l) => l.id !== loginId); }),
    async import() {
      const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { title: 'Import passwords', filters: [{ name: 'Password export', extensions: ['csv'] }], properties: ['openFile'] });
      if (canceled) return null;
      if ((await stat(filePaths[0])).size > 32 * 1024 * 1024) throw new Error('That file is too large');
      const read = readLogins(await readFile(filePaths[0], 'utf8'));
      if (!read) throw new Error('That is not a password export Socket can read');
      return file.update((data) => {
        let added = 0;
        const have = new Map(data.logins.map((l) => [`${l.site}\n${l.username}`, l]));
        for (const login of read.logins) {
          const key = `${login.site}\n${login.username}`;
          if (have.has(key)) { read.skipped++; continue; }   // what is saved here may be newer
          const entry = { id: randomUUID(), ...login };
          have.set(key, entry); data.logins.push(entry); added++;
        }
        return { added, skipped: read.skipped };
      });
    },
  };
}
