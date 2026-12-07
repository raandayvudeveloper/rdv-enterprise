const STORAGE_KEY = 'rdv_api_base';
const TOKEN_KEY = 'rdv_lan_token';
let memLanToken = '';

export function getLanToken() {
  if (memLanToken) return memLanToken;
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setLanToken(tok) {
  const clean = typeof tok === 'string' ? tok.trim() : '';
  memLanToken = clean;
  try {
    if (!clean) sessionStorage.removeItem(TOKEN_KEY);
    else sessionStorage.setItem(TOKEN_KEY, clean);
  } catch {}
  return clean;
}

function isLoopbackOrLan(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]') return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  return false;
}

export function normalizeApiBase(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const bareLan = /^(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?(\/.*)?$/i;
  const candidate = !trimmed.includes('://') && bareLan.test(trimmed) ? `http://${trimmed}` : trimmed;
  let u;
  try {
    u = new URL(candidate);
  } catch {
    throw Error('Enter a valid URL (e.g. https://staging.example.com or http://192.168.1.50:3000)');
  }
  if (u.protocol === 'https:') {
    return `${u.origin}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}`;
  }
  if (u.protocol === 'http:' && isLoopbackOrLan(u.hostname)) {
    return `${u.origin}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}`;
  }
  throw Error('API server URL must use HTTPS (or HTTP only for localhost / private LAN)');
}

export function getApiBase() {
  try {
    const val = localStorage.getItem(STORAGE_KEY) || '';
    return val ? normalizeApiBase(val) : '';
  } catch {
    return '';
  }
}

export function setApiBase(raw) {
  const normalized = normalizeApiBase(raw);
  try {
    if (!normalized) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, normalized);
  } catch {}
  return normalized;
}

export function apiUrl(path) {
  const clean = String(path || '').replace(/^\/+/, '');
  const base = getApiBase();
  return `${base}/api/${clean}`;
}
