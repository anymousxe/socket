// Which site a login belongs to, and reading password exports. No Electron here.

/** The exact host a login belongs to. Only "www." is ignored: a.example.com never gets example.com's password. */
export function loginSite(address) {
  try {
    const url = new URL(address);
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    return url.host.replace(/^www\./, '');
  } catch { return null; }
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const source = text.replace(/^\ufeff/, '');
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

/** Reads what Chrome, Edge, Brave, Firefox and Bitwarden export. */
export function readLogins(text) {
  const [head, ...rows] = parseCsv(text);
  const names = (head ?? []).map((name) => name.trim().toLowerCase());
  const column = (...options) => names.findIndex((name) => options.includes(name));
  const url = column('url', 'login_uri', 'website'), user = column('username', 'login_username'), pass = column('password', 'login_password');
  if (url < 0 || user < 0 || pass < 0) return null;
  let skipped = 0;
  const logins = [];
  for (const row of rows) {
    const site = loginSite((row[url] ?? '').split(/[,\n]/)[0].trim());
    if (!site || !row[pass] || row[pass].length > 2000 || (row[user] ?? '').length > 500) { skipped++; continue; }
    logins.push({ site, username: row[user] ?? '', password: row[pass] });
  }
  return { logins, skipped };
}
