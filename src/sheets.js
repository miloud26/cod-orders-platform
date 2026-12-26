import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

// قراءة/كتابة Google Sheet عبر Service Account (JWT OAuth بمكتبات Node المدمجة فقط)
// شارك الشيت مع بريد حساب الخدمة (client_email) بصلاحية محرر للكتابة الراجعة.

const b64url = (buf) => Buffer.from(buf).toString('base64url');
let tokenCache = { token: '', expires: 0, email: '' };

export function loadServiceAccount({ json = '', path = '' } = {}) {
  const raw = json || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '';
  const file = path || process.env.GOOGLE_SERVICE_ACCOUNT_PATH || '';
  try {
    if (raw) return JSON.parse(raw);
    if (file) return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw Object.assign(new Error('حساب خدمة Google غير صالح: تعذر قراءة ملف/JSON حساب الخدمة من الإعدادات'), { status: 400 });
  }
  return null;
}

async function accessToken(sa) {
  if (tokenCache.token && tokenCache.email === sa.client_email && tokenCache.expires > Date.now() + 60000) {
    return tokenCache.token;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const jwt = `${header}.${claims}.${signer.sign(sa.private_key).toString('base64url')}`;
  let res;
  try { res = await fetch('https://oauth2.googleapis.com/token', { signal: AbortSignal.timeout(20000),
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  }); } catch (e) {
    throw Object.assign(new Error('تعذر الاتصال بـ Google للمصادقة: ' + e.message), { status: 502 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw Object.assign(new Error(`فشل مصادقة Google: ${data.error_description || data.error || res.status}`), { status: 502 });
  }
  tokenCache = { token: data.access_token, expires: Date.now() + (data.expires_in || 3600) * 1000, email: sa.client_email };
  return data.access_token;
}

async function sheetsFetch(sa, url, options = {}) {
  const token = await accessToken(sa);
  let res;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
  } catch (e) {
    throw Object.assign(new Error('تعذر الاتصال بـ Google Sheets: ' + e.message), { status: 502 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Google Sheets: ${data.error?.message || res.status}`), { status: 502 });
  return data;
}

export async function readSheetRows(sa, spreadsheetId, sheetName = 'Sheet1') {
  const range = encodeURIComponent(`${sheetName}!A1:P2000`);
  const data = await sheetsFetch(sa, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`);
  return data.values || [];
}

// كتابة راجعة: L حالة الطلب، M عدد الاتصالات، N ملاحظات؛ K مجموع لا يُمس
export async function writeOrderBack(sa, spreadsheetId, sheetName, sheetRow, { status, calls, notes }) {
  const range = encodeURIComponent(`${sheetName}!L${sheetRow}:N${sheetRow}`);
  await sheetsFetch(sa,
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ values: [[status ?? '', calls ?? '', notes ?? '']] }) });
}
