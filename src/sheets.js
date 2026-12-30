import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readLimitedJson } from './url-safety.js';

// قراءة/كتابة Google Sheet عبر Service Account (JWT OAuth بمكتبات Node المدمجة فقط)
// شارك الشيت مع بريد حساب الخدمة (client_email) بصلاحية محرر للكتابة الراجعة.

const b64url = (buf) => Buffer.from(buf).toString('base64url');
let tokenCache = { token: '', expires: 0, email: '' };

export function loadServiceAccount({ json = '', path = '', env = process.env } = {}) {
  const raw = json || env.GOOGLE_SERVICE_ACCOUNT_JSON || '';
  const file = path || env.GOOGLE_SERVICE_ACCOUNT_PATH || '';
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
  const data = await readLimitedJson(res, 1024 * 1024, 'Google OAuth');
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
  const data = await readLimitedJson(res, 20 * 1024 * 1024, 'Google Sheets');
  if (!res.ok) throw Object.assign(new Error(`Google Sheets: ${data.error?.message || res.status}`), { status: 502 });
  return data;
}

function cleanSpreadsheetId(spreadsheetId) {
  const id = String(spreadsheetId || '').trim();
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) {
    throw Object.assign(new Error('معرف Google Sheet غير صالح'), { status: 400 });
  }
  return id;
}
function cleanSheetName(sheetName) {
  const name = String(sheetName || 'Sheet1').trim();
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw Object.assign(new Error('اسم ورقة Google Sheet غير صالح'), { status: 400 });
  }
  return name;
}
export async function readSheetRows(sa, spreadsheetId, sheetName = 'Sheet1') {
  const id = cleanSpreadsheetId(spreadsheetId);
  const name = cleanSheetName(sheetName);
  const out = [];
  const PAGE = 2000;
  for (let start = 1; start <= 100001; start += PAGE) {
    const range = encodeURIComponent(`${name}!A${start}:Z${start + PAGE - 1}`);
    const data = await sheetsFetch(sa,
      `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${range}`);
    // رد 200 بشكل فاسد ليس نهاية بيانات: خطأ صريح لا اقتطاع صامت.
    // غياب values وحده (نطاق فارغ) نهاية مشروعة.
    if (data.values !== undefined && !Array.isArray(data.values)) {
      throw Object.assign(new Error('رد Google Sheet بشكل غير صالح — لم يُسحب ناقصًا بصمت'), { status: 502 });
    }
    const values = Array.isArray(data.values) ? data.values : [];
    if (start > 100000) {
      if (!values.length) return out; // انتهى تمامًا عند الحد
      break;
    }
    out.push(...values);
    if (values.length < PAGE) return out;
  }
  throw Object.assign(new Error('Google Sheet أكبر من 100000 صف — لم يُسحب ناقصًا بصمت'),
    { status: 413 });
}

// كتابة راجعة: L حالة الطلب، M عدد الاتصالات، N ملاحظات؛ K مجموع لا يُمس
export async function writeOrderBack(sa, spreadsheetId, sheetName, sheetRow, { status, calls, notes, phone = '' }) {
  const row = Number(sheetRow);
  if (!Number.isInteger(row) || row < 2 || row > 1000000) {
    throw Object.assign(new Error('رقم صف Google Sheet غير صالح'), { status: 400 });
  }
  if (phone) {
    // تحقق هوية الصف بهاتف الزبون قبل الكتابة: انزياح الصفوف لا يكتب
    // حالة طلبية فوق طلبية أخرى.
    const phoneKey = (v) => {
      let d = String(v ?? '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
        .replace(/\.0+$/, '').replace(/\D/g, '');
      if (d.startsWith('00218')) d = d.slice(5);
      else if (d.startsWith('218') && d.length > 10) d = d.slice(3);
      return d.replace(/^0+/, '');
    };
    const checkRange = encodeURIComponent(`${cleanSheetName(sheetName)}!D${row}`);
    const check = await sheetsFetch(sa,
      `https://sheets.googleapis.com/v4/spreadsheets/${cleanSpreadsheetId(spreadsheetId)}/values/${checkRange}`);
    const sheetPhone = check.values?.[0]?.[0] ?? '';
    if (phoneKey(sheetPhone) !== phoneKey(phone)) {
      throw Object.assign(new Error('صف Google Sheet لا يطابق هاتف الطلبية — لم تُكتب الحالة'), { status: 409 });
    }
  }
  const range = encodeURIComponent(`${cleanSheetName(sheetName)}!L${row}:N${row}`);
  await sheetsFetch(sa,
    `https://sheets.googleapis.com/v4/spreadsheets/${cleanSpreadsheetId(spreadsheetId)}/values/${range}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ values: [[status ?? '', calls ?? '', notes ?? '']] }) });
}
