// جلب/دفع بيانات الشيت عبر Google Apps Script Web App (بديل Service Account)
// الكود الذي يُلصق في الشيت موجود في google-apps-script/Code.gs

async function callAppsScript(url, options = {}) {
  let res;
  try { res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30000), ...options }); }
  catch (e) { throw new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'Apps Script لم يرد خلال 30 ثانية' : 'تعذر الاتصال بـ Apps Script: ' + e.message); }
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch {
    throw new Error('رد Apps Script غير صالح — تأكد أن النشر Web App بصلاحية Anyone وأن الرابط ينتهي بـ /exec');
  }
  if (!res.ok || data.error) throw new Error(`Apps Script: ${data.error || res.status}`);
  return data;
}

// جلب كل صفوف الورقة: يعيد مصفوفة صفوف كما في الشيت (أول صف عناوين)
export async function fetchRowsViaAppsScript(url, token, sheetName = 'Sheet1') {
  const u = new URL(url);
  u.searchParams.set('action', 'rows');
  u.searchParams.set('sheet', sheetName);
  if (token) u.searchParams.set('token', token);
  const data = await callAppsScript(u.toString());
  // صيغ شائعة: {rows:[...]} أو {content:[...]} أو مصفوفة مباشرة
  return data.rows || data.content || data.data || (Array.isArray(data) ? data : []);
}

// دفع تحديث حالة ما قبل الشحن إلى صف الطلب في الشيت (K حالة، L اتصالات، M ملاحظات)
export async function pushUpdateViaAppsScript(url, token, sheetName, row, { status, calls, notes }) {
  return callAppsScript(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'update', token: token || '', sheet: sheetName, row, status, calls, notes }),
  });
}
