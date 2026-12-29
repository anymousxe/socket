// Decides what a page may load. Pure logic: no Electron in here, so it can be tested with plain Node.

export const DEFAULTS = Object.freeze({ ads: false, js: true, images: true, autoplay: false, cookies: false });
const KEYS = Object.keys(DEFAULTS);
const HOST = /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?)*$/;

// Enough of the public suffix list to tell "same site" from "third party" without shipping 200 KB.
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gob', 'gouv', 'nom', 'mil', 'sch', 'ltd', 'plc', 'me']);
const SHARED_HOSTS = ['github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'herokuapp.com',
  'web.app', 'firebaseapp.com', 'blogspot.com', 'cloudfront.net', 'appspot.com', 'azurewebsites.net', 'fly.dev', 'onrender.com', 'glitch.me', 's3.amazonaws.com'];

export function hostOf(url) {
  try {
    const u = new URL(url);
    return /^(https?|wss?):$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.$/, '') : '';
  } catch { return ''; }
}

export function siteOf(host) {
  if (!host || host.includes(':') || host.startsWith('[') || /^[\d.]+$/.test(host)) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const shared = SHARED_HOSTS.find((s) => host.endsWith('.' + s));
  if (shared) return parts.slice(-(shared.split('.').length + 1)).join('.');
  const twoPart = parts.at(-1).length === 2 && SECOND_LEVEL.has(parts.at(-2));
  return parts.slice(twoPart ? -3 : -2).join('.');
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function readBreakers(input, base) {
  const out = { ...base };
  for (const key of KEYS) if (typeof input?.[key] === 'boolean') out[key] = input[key];
  return out;
}

/** `lists` is the full set of public filter lists, once they are there (filters.js). */
export function createBlocking(lists = null) {
  let rules = new Set();
  let sites = new Map();
  let defaults = { ...DEFAULTS };

  function set(config) {
    if (!isObject(config)) throw new TypeError('setBlocking: expected an object');
    const { rules: list = [], sites: map = {}, defaults: base = {} } = config;
    if (!Array.isArray(list) || list.length > 300_000) throw new TypeError('setBlocking: bad rules');
    if (!isObject(map) || !isObject(base)) throw new TypeError('setBlocking: bad sites or defaults');
    const nextDefaults = readBreakers(base, DEFAULTS);
    const nextRules = new Set();
    for (const rule of list) {
      const domain = typeof rule?.domain === 'string' ? rule.domain.toLowerCase() : '';
      if (HOST.test(domain)) nextRules.add(domain);
    }
    const nextSites = new Map();
    for (const [host, value] of Object.entries(map).slice(0, 50_000)) {
      if (isObject(value)) nextSites.set(host.toLowerCase(), readBreakers(value, nextDefaults));
    }
    rules = nextRules; sites = nextSites; defaults = nextDefaults;
  }

  // The interface may store "example.com" for www.example.com, or the other way round.
  function breakersFor(host) {
    return sites.get(host) ?? sites.get(host.replace(/^www\./, '')) ?? sites.get('www.' + host) ?? defaults;
  }

  const isThirdParty = (host, pageHost) => siteOf(host) !== siteOf(pageHost);

  function isAd(host, pageHost) {
    if (!isThirdParty(host, pageHost)) return false;
    for (let part = host; part; part = part.slice(part.indexOf('.') + 1)) {
      if (rules.has(part)) return pageHost !== part && !pageHost.endsWith('.' + part);
      if (!part.includes('.')) return false;
    }
    return false;
  }

  // Returns the name of the breaker that stops this request, or null to let it through.
  function decide(url, type, pageHost, pageUrl = '') {
    if (type === 'mainFrame') return null;
    const host = hostOf(url);
    if (!host || !pageHost) return null;
    const allowed = breakersFor(pageHost);
    if (!allowed.ads && (isAd(host, pageHost) || lists?.blocks(url, type, pageUrl || `https://${pageHost}/`))) return 'ads';
    if (!allowed.js && type === 'script') return 'js';
    if (!allowed.images && type === 'image') return 'images';
    return null;
  }

  return { set, breakersFor, decide, isThirdParty };
}
