// v313: الرفع اليدوي بنفس نظام الرفع — يُحسب في المرفوعة بتاريخ
// تعليمه (manual_uploaded_at) ويختفي من جدول الطلبيات، وزرا حذف
// الشركة والرفع اليدوي ظاهران في الحزمة المنشورة.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANUAL_UPLOADED_STATUS } from '../src/orders.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3245, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-manual313-'));
let failures = 0;
const check = (n, c, x = '') => {
  console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`);
  if (!c) failures++;
};
async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  const setCookie = r.headers.get('set-cookie') || '';
  return { status: r.status, data, cookie: setCookie.split(';')[0] };
}
const server = spawn('node', ['server.js'], { cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 'main.db'),
    APP_SECRET: 'manual313-test-secret-0123456789abcdef' },
  stdio: ['ignore', 'pipe', 'pipe'] });
try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/health');
  check('health v325', r.data.version === 325, JSON.stringify(r.data));
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'manual-admin-313', password: 'Admin-pass-313', fullName: 'مدير يدوي' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);
  const csv = [
    'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
    '27/12,منتج يدوي,زبون أول,0911111111,طرابلس,عين زارة,1,,100,15,115,مؤكدة',
    '27/12,منتج يدوي,زبون ثان,0922222222,طرابلس,عين زارة,1,,100,15,115,مؤكدة',
  ].join('\n');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد مؤكدتين', r.data.inserted === 2, JSON.stringify(r.data));
  r = await call('/api/bootstrap', { cookie: admin });
  const orders = r.data.orders.filter((o) => o.product === 'منتج يدوي')
    .sort((a, b) => a.id - b.id);

  r = await call(`/api/orders/${orders[0].id}`, { method: 'PATCH', cookie: admin,
    body: { status: MANUAL_UPLOADED_STATUS } });
  check('التعليم المفرد يختم manual_uploaded_at',
    r.status === 200 && !!r.data.order?.manual_uploaded_at,
    `status=${r.status} at=${r.data.order?.manual_uploaded_at}`);
  const stampedAt = r.data.order?.manual_uploaded_at;

  r = await call('/api/orders/bulk-status', { method: 'POST', cookie: admin,
    body: { orderIds: [orders[1].id], status: MANUAL_UPLOADED_STATUS } });
  check('التعليم الجماعي', r.status === 200 && r.data.count === 1, JSON.stringify(r.data));
  r = await call('/api/bootstrap', { cookie: admin });
  const manual = r.data.orders.filter((o) => o.status === MANUAL_UPLOADED_STATUS);
  check('كل مرفوعة يدويًا مختومة بتاريخ رفعها',
    manual.length === 2 && manual.every((o) => o.manual_uploaded_at),
    JSON.stringify(manual.map((o) => o.manual_uploaded_at)));

  r = await call(`/api/orders/${orders[0].id}`, { method: 'PATCH', cookie: admin,
    body: { status: 'مؤكدة' } });
  check('الرجوع لمؤكدة يمسح ختم الرفع اليدوي',
    r.status === 200 && !r.data.order?.manual_uploaded_at,
    `at=${r.data.order?.manual_uploaded_at} was=${stampedAt}`);

  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const bundle = readFileSync(join(ROOT, 'public/app.js'), 'utf8');
  check('المرفوعة يدويًا مخفية من الجدول كالمرفوعة فعلًا',
    app.includes('return o.status === \'مرفوعة لشركة التوصيل\' || isManualUploaded(o)')
      && app.includes('const visibleAll = baseAll.filter((o) => !isUploadedOrder(o))'));
  check('المرفوعة يدويًا محسوبة في خانة المرفوعة',
    app.includes('const adminUploadedCount = adminUploaded.length + manualUploaded.length')
      && app.includes('const cUploadedCount = cUploadedActual.length + cManualUploaded.length'));
  check('زر حذف الشركة في كل صفوف التتبع (جدول مدير/عامل وكاردات)',
    (app.match(/deleteShipBtn\(x\)/g) || []).length >= 3,
    `count=${(app.match(/deleteShipBtn\(x\)/g) || []).length}`);
  check('الزرّان في الحزمة المنشورة',
    bundle.includes('حذف من الشركة') && bundle.includes('تم الرفع إلى شركة التوصيل يدويًا'));
} finally {
  server.kill('SIGTERM');
}
console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ الرفع اليدوي v313 ناجح');
process.exit(failures ? 1 : 0);
