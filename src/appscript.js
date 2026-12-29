import { safeFetch } from './url-safety.js';
import { createHash } from 'node:crypto';

// جلب/دفع بيانات الشيت عبر Google Apps Script Web App (بديل Service Account)
// الكود الذي يُلصق في الشيت موجود في google-apps-script/Code.gs

async function callAppsScript(url, options = {}) {
  let res;
  try { res = await safeFetch(url, { signal: AbortSignal.timeout(30000), ...options }, { label: 'رابط Apps Script', maxBytes: 20 * 1024 * 1024 }); }
  catch (e) { throw Object.assign(new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'Apps Script لم يرد خلال 30 ثانية' : 'تعذر الاتصال بـ Apps Script: ' + e.message), { status: 502 }); }
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch {
    throw Object.assign(new Error('رد Apps Script غير صالح — تأكد أن النشر Web App بصلاحية Anyone وأن الرابط ينتهي بـ /exec'), { status: 502 });
  }
  if (!res.ok || data.error) throw Object.assign(new Error(`Apps Script: ${data.error || res.status}`), { status: 502 });
  return data;
}

// جلب كل صفوف الورقة: يعيد مصفوفة صفوف كما في الشيت (أول صف عناوين)
export async function fetchRowsViaAppsScript(url, token, sheetName = 'Sheet1') {
  let u;
  try { u = new URL(url); } catch { throw Object.assign(new Error('رابط Apps Script غير صالح في الإعدادات/القناة'), { status: 400 }); }
  u.searchParams.set('action', 'rows');
  u.searchParams.set('sheet', sheetName);
  if (token) u.searchParams.set('token', token);
  const data = await callAppsScript(u.toString());
  // صيغ شائعة: {rows:[...]} أو {content:[...]} أو {values:[...]} أو مصفوفة مباشرة.
  // ردّ بشكل غير معروف كان يرجع [] بصمت فيبدو السحب ناجحًا بلا بيانات —
  // الآن خطأ صريح يظهر في نتيجة القناة بدل «0 جديد» المضللة.
  if (Array.isArray(data)) return data;
  for (const k of ['rows', 'content', 'data', 'values', 'result']) {
    if (Array.isArray(data?.[k])) return data[k];
  }
  throw Object.assign(new Error('رد Apps Script لا يحتوي صفوفًا بصيغة معروفة (rows/content/values) — مفاتيح الرد: '
    + Object.keys(data || {}).join(', ')), { status: 502 });
}

// دفع تحديث حالة ما قبل الشحن إلى صف الطلب في الشيت (L حالة، M اتصالات، N ملاحظات)
export async function pushUpdateViaAppsScript(url, token, sheetName, row, { status, calls, notes, phone = '', product = '', orderId = null }) {
  return callAppsScript(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'update', token: token || '', sheet: sheetName, row, status, calls, notes, phone, product, orderId }),
  });
}

// إرسال طلبية إلى الشيت بصيغة ميلود حرفيًا (appendRow عنده):
// date, product, name, phone, wilaya, commune, quantity, variant,
// price, deleveryPrice, total  (total = price + deleveryPrice)
// deleveryPrice سعر التوصيل حسب المنطقة الفرعية من deliveryZones.json.
// سعر الطلبية في المنصة (order.total) هو السعر النهائي للعميل مضمّنًا
// التوصيل، لذا price = total − deleveryPrice حتى لا يُحسب التوصيل مرتين.
// variant مثل "أسود/xl" من اللون/المقاس في ملاحظات الطلبية.
export async function sendOrderToSheet(url, token, sheetName, order, zones = []) {
  const zone = zones.find((z) => String(z.id) === String(order.zone_id))
    || zones.find((z) => z.name.trim() === String(order.wilaya || order.commune || '').trim());
  const subzone = zone?.subzones?.find((s) => String(s.id) === String(order.subzone_id))
    || zone?.subzones?.find((s) => s.name.trim() === String(order.subzone_name || order.commune || '').trim());
  // أعمدة الشيت المحفوظة أولًا (delevery قد يكون 0 عند التوصيل المجاني)، ثم رسم الفرعية
  const deleveryPrice = order.delevery !== null && order.delevery !== undefined && order.delevery !== ''
    ? Number(order.delevery)
    : (subzone && Number.isFinite(Number(subzone.fee)) ? Number(subzone.fee) : null);
  const total = Number(order.total) || 0;
  const price = order.price !== null && order.price !== undefined && order.price !== ''
    ? Number(order.price)
    : (deleveryPrice === null ? total : Math.max(0, total - deleveryPrice));
  let phone = String(order.phone || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\.0+$/, '').replace(/[^\d]/g, '');
  if (phone.startsWith('00218')) phone = phone.slice(5); else if (phone.startsWith('218')) phone = phone.slice(3);
  phone = phone.replace(/^0+/, '');
  if (phone.length > 9) phone = phone.slice(-9);
  const notes = String(order.notes || '');
  const color = (notes.match(/اللون:\s*([^|]+)/) || [])[1]?.trim() || order.color || '';
  const size = (notes.match(/المقاس:\s*([^|]+)/) || [])[1]?.trim() || order.size || '';
  const variant = order.variant || [color, size].filter(Boolean).join('/');
  const data = {
    date: order.date_raw || order.day || String(order.created_at || '').slice(0, 10),
    product: order.product || '',
    name: order.customer_name || '',
    phone: phone ? '0' + phone : '',
    wilaya: zone?.name?.trim() || order.wilaya || '',
    commune: subzone?.name?.trim() || order.subzone_name || order.commune || '',
    quantity: Math.max(1, Number(order.quantity) || 1),
    variant,
    price,
    bundle: order.bundle || '',
    offer: order.offer || '',
    deleveryPrice,
    total: deleveryPrice === null ? total : price + deleveryPrice,
  };
  const form = new URLSearchParams();
  Object.entries(data).forEach(([k, v]) => form.set(k, v === null || v === undefined ? '' : String(v)));
  form.set('action', 'appendOrder');
  form.set('token', token || '');
  form.set('sheet', sheetName || 'Sheet1');
  form.set('idempotencyKey', 'order-' + createHash('sha256').update(`${order.id || ''}|${data.phone}|${data.product}`).digest('hex'));
  return callAppsScript(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
}
