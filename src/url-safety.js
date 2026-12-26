import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

let warnedPrivate = false;
const allowPrivate = () => {
  const enabled = process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1';
  if (enabled && !warnedPrivate) {
    warnedPrivate = true;
    console.warn('تحذير أمني: ALLOW_PRIVATE_INTEGRATION_URLS=1 يسمح بروابط تكامل محلية/خاصة؛ لا تفعّله في الإنتاج');
  }
  return enabled;
};

function ipv4Parts(ip) {
  const parts = String(ip || '').split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return null;
  return parts.map(Number);
}
function isPrivateIpv4(ip) {
  const parts = ipv4Parts(ip);
  if (!parts) return true;
  const [a, b, c] = parts;
  return a === 0 || a === 10 || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && [0, 2].includes(c))
    || (a === 192 && b === 31 && c === 196)
    || (a === 192 && b === 52 && c === 193)
    || (a === 192 && b === 88 && c === 99)
    || (a === 192 && b === 168)
    || (a === 192 && b === 175 && c === 48)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113)
    || a >= 224;
}
function parseIpv6(ip) {
  let value = String(ip || '').trim().toLowerCase();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  if (!value || value.includes('%')) return null;
  const embedded = value.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (embedded) {
    const v4 = ipv4Parts(embedded[1]);
    if (!v4) return null;
    const hex = ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
    value = value.slice(0, -embedded[1].length) + hex;
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if ((halves.length === 1 && left.length !== 8) || left.length + right.length > 8) return null;
  const groups = halves.length === 2
    ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}
export function isPrivateIp(ip) {
  const value = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (isIP(value) === 4) return isPrivateIpv4(value);
  const g = parseIpv6(value);
  if (!g) return true;
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateIpv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  }
  if ((g[0] & 0xe000) !== 0x2000) return true;
  if (g[0] === 0x2001 && [0x0000, 0x0002, 0x0db8].includes(g[1])) return true;
  if (g[0] === 0x2001 && ((g[1] & 0xfff0) === 0x0010 || (g[1] & 0xfff0) === 0x0020)) return true;
  if (g[0] === 0x2002) return isPrivateIpv4(`${g[1] >> 8}.${g[1] & 255}.${g[2] >> 8}.${g[2] & 255}`);
  if (g[0] === 0x3fff && (g[1] & 0xf000) === 0) return true;
  if (g[0] === 0x5f00) return true;
  return false;
}
async function lookupWithTimeout(hostname, timeoutMs = 3000) {
  let timer;
  try {
    return await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('DNS timeout'), { code: 'DNS_TIMEOUT' })), timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally { clearTimeout(timer); }
}
export async function assertSafeOutboundUrl(rawUrl, { label = 'الرابط الخارجي' } = {}) {
  let url;
  try { url = new URL(String(rawUrl || '')); } catch {
    throw Object.assign(new Error(`${label} غير صالح`), { status: 400 });
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const local = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  if (url.protocol !== 'https:' && !(allowPrivate() && local && url.protocol === 'http:')) {
    throw Object.assign(new Error(`${label} يجب أن يبدأ بـ https://`), { status: 400 });
  }
  if (url.username || url.password) {
    throw Object.assign(new Error(`${label} لا يقبل بيانات دخول داخل الرابط`), { status: 400 });
  }
  if (!allowPrivate()) {
    if (local || /\.(local|internal|home|lan|intranet)$/.test(hostname)) {
      throw Object.assign(new Error(`${label} يشير إلى عنوان محلي/خاص مرفوض`), { status: 400 });
    }
    let addresses;
    try { addresses = isIP(hostname) ? [{ address: hostname }] : await lookupWithTimeout(hostname); }
    catch { throw Object.assign(new Error(`تعذر التحقق من مضيف ${label}`), { status: 502 }); }
    if (!addresses.length || addresses.some((x) => isPrivateIp(x.address))) {
      throw Object.assign(new Error(`${label} يشير إلى عنوان خاص مرفوض`), { status: 400 });
    }
  }
  return url;
}
export async function readLimitedResponse(res, maxBytes, label = 'الرابط الخارجي') {
  const declared = Number(res.headers?.get?.('content-length') || 0);
  if (declared > maxBytes) {
    try { await res.body?.cancel(); } catch { /* closed */ }
    throw Object.assign(new Error(`${label}: الرد أكبر من الحد المسموح`), { status: 502 });
  }
  if (!res.body?.getReader) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw Object.assign(new Error(`${label}: الرد أكبر من الحد المسموح`), { status: 502 });
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = []; let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* closed */ }
        throw Object.assign(new Error(`${label}: الرد أكبر من الحد المسموح`), { status: 502 });
      }
      chunks.push(Buffer.from(value));
    }
  } finally { try { reader.releaseLock(); } catch { /* cancelled */ } }
  return Buffer.concat(chunks, total);
}
export async function readLimitedJson(res, maxBytes, label = 'الرابط الخارجي') {
  const buf = await readLimitedResponse(res, maxBytes, label);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { return {}; }
}
const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization', 'x-webhook-secret', 'x-api-key', 'api-key', 'x-auth-token', 'x-access-token']);
const SECRET_QUERY_KEYS = ['token', 'access_token', 'api_key', 'apikey', 'key', 'secret', 'password', 'auth', 'signature', 'sig'];
export async function safeFetch(rawUrl, options = {}, { label = 'الرابط الخارجي', maxBytes = 10 * 1024 * 1024, maxRedirects = 5 } = {}) {
  let url = await assertSafeOutboundUrl(rawUrl, { label });
  let method = String(options.method || 'GET').toUpperCase();
  let body = options.body;
  let headers = { ...(options.headers || {}) };
  for (let redirect = 0; ; redirect++) {
    const res = await fetch(url, { ...options, method, body, headers, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(res.status)) {
      const buf = await readLimitedResponse(res, maxBytes, label);
      return new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    const location = res.headers.get('location');
    try { await res.body?.cancel(); } catch { /* redirect body unused */ }
    if (!location) return new Response(null, { status: res.status, statusText: res.statusText, headers: res.headers });
    if (redirect >= maxRedirects) throw Object.assign(new Error(`${label}: إعادة توجيه كثيرة جدًا`), { status: 502 });
    const next = new URL(location, url);
    const convertsToGet = res.status === 303
      || ((res.status === 301 || res.status === 302) && method === 'POST');
    if (next.origin !== url.origin) {
      const hasSensitiveHeader = Object.keys(headers).some((k) => SENSITIVE_HEADERS.has(k.toLowerCase()));
      // 301/302/303 (مسار Apps Script المعتاد) تتحول إلى GET ويُحذف الجسم
      // والرؤوس الحساسة قبل عبور النطاق؛ 307/308 تعيد الجسم كما هو فتُرفض.
      if (!convertsToGet && body !== undefined && body !== null && body !== '') {
        throw Object.assign(new Error(`${label}: رُفضت إعادة توجيه تحمل جسم طلب إلى نطاق آخر`), { status: 502 });
      }
      if (!convertsToGet && hasSensitiveHeader && !['GET', 'HEAD'].includes(method)) {
        throw Object.assign(new Error(`${label}: رُفضت إعادة توجيه حساسة إلى نطاق آخر`), { status: 502 });
      }
      headers = Object.fromEntries(Object.entries(headers).filter(([k]) =>
        !SENSITIVE_HEADERS.has(k.toLowerCase()) && !['content-type', 'content-length', 'host'].includes(k.toLowerCase())));
      for (const key of SECRET_QUERY_KEYS) next.searchParams.delete(key);
    }
    if (convertsToGet) {
      method = 'GET'; body = undefined;
      headers = Object.fromEntries(Object.entries(headers)
        .filter(([k]) => !['content-type', 'content-length'].includes(k.toLowerCase())));
    }
    url = await assertSafeOutboundUrl(next.toString(), { label });
  }
}
export function isAllowedPushEndpoint(rawUrl) {
  try {
    const url = new URL(String(rawUrl || ''));
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return host === 'fcm.googleapis.com'
      || host === 'updates.push.services.mozilla.com'
      || host === 'web.push.apple.com'
      || host.endsWith('.notify.windows.com')
      || (allowPrivate() && host === 'push.example.test');
  } catch { return false; }
}
export function safeTrackingUrl(rawUrl) {
  try {
    const raw = String(rawUrl || '').trim();
    if (!raw || raw.length > 2048) return '';
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : '';
  } catch { return ''; }
}
