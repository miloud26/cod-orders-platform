import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const allowPrivate = () => process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1';

function isPrivateIp(ip) {
  const value = String(ip || '').toLowerCase();
  if (value === '::1' || value === '::' || value.startsWith('fe80:') || value.startsWith('fc') || value.startsWith('fd')) return true;
  const parts = value.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return false;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertSafeOutboundUrl(rawUrl, { label = 'الرابط الخارجي' } = {}) {
  let url;
  try { url = new URL(String(rawUrl || '')); } catch {
    throw Object.assign(new Error(`${label} غير صالح`), { status: 400 });
  }
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname.toLowerCase());
  if (url.protocol !== 'https:' && !(allowPrivate() && local && url.protocol === 'http:')) {
    throw Object.assign(new Error(`${label} يجب أن يبدأ بـ https://`), { status: 400 });
  }
  if (url.username || url.password) {
    throw Object.assign(new Error(`${label} لا يقبل بيانات دخول داخل الرابط`), { status: 400 });
  }
  if (!allowPrivate()) {
    if (local || url.hostname.toLowerCase().endsWith('.local')) {
      throw Object.assign(new Error(`${label} يشير إلى عنوان محلي/خاص مرفوض`), { status: 400 });
    }
    const addresses = isIP(url.hostname)
      ? [{ address: url.hostname }]
      : await lookup(url.hostname, { all: true, verbatim: true }).catch(() => {
        throw Object.assign(new Error(`تعذر التحقق من مضيف ${label}`), { status: 502 });
      });
    if (!addresses.length || addresses.some((x) => isPrivateIp(x.address))) {
      throw Object.assign(new Error(`${label} يشير إلى عنوان خاص مرفوض`), { status: 400 });
    }
  }
  return url;
}

export async function safeFetch(rawUrl, options = {}, { label = 'الرابط الخارجي', maxBytes = 10 * 1024 * 1024, maxRedirects = 5 } = {}) {
  let url = await assertSafeOutboundUrl(rawUrl, { label });
  let method = String(options.method || 'GET').toUpperCase();
  let body = options.body;
  let headers = { ...(options.headers || {}) };
  for (let redirect = 0; ; redirect++) {
    const res = await fetch(url, { ...options, method, body, headers, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(res.status)) {
      const declared = Number(res.headers.get('content-length') || 0);
      if (declared > maxBytes) throw Object.assign(new Error(`${label}: الرد أكبر من الحد المسموح`), { status: 502 });
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) throw Object.assign(new Error(`${label}: الرد أكبر من الحد المسموح`), { status: 502 });
      return new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    if (redirect >= maxRedirects) throw Object.assign(new Error(`${label}: إعادة توجيه كثيرة جدًا`), { status: 502 });
    const location = res.headers.get('location');
    if (!location) return res;
    const next = new URL(location, url);
    // لا تحمل أسرار الطلب إلى أصل آخر، ولا توكنًا في query عند التحويل.
    if (next.origin !== url.origin) {
      headers = Object.fromEntries(Object.entries(headers)
        .filter(([k]) => !['authorization', 'cookie', 'x-webhook-secret'].includes(k.toLowerCase())));
      for (const key of ['token', 'access_token', 'api_key', 'key']) next.searchParams.delete(key);
    }
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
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
    if (url.protocol !== 'https:') return false;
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
    const url = new URL(String(rawUrl || '').trim());
    return url.protocol === 'https:' ? url.toString() : '';
  } catch { return ''; }
}
