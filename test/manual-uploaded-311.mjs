// v311: زر «تم الرفع إلى شركة التوصيل يدويًا» في شريط حالات الطلب
// (الطلبيات وصفحة المنتج): حالة مستقلة box border box، تعيين مفرد
// وجماعي، لا شحنة وهمية، ولا رفع فعلي مكرر بعدها.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalStatus, isConfirmedStatus, MANUAL_UPLOADED_STATUS } from '../src/orders.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3244, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-manual311-'));
let failures = 0;
const check = (n, c, x = '') => {
  console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`);
  if (!c) failures++;
};

check('الحالة اليدوية مؤكدة ومستقلة عن المرفوعة الفعلية',
  MANUAL_UPLOADED_STATUS === 'تم الرفع إلى شركة التوصيل يدويًا'
    && isConfirmedStatus(MANUAL_UPLOADED_STATUS)
    && canonicalStatus(MANUAL_UPLOADED_STATUS) === MANUAL_UPLOADED_STATUS);

async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data,
    cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

const server = spawn('node', ['server.js'], { cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 'main.db'),
    APP_SECRET: 'manual311-secret-0123456789abcdef0123456789' },
  stdio: ['ignore', 'pipe', 'pipe'] });
try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/health');
  check('health v312', r.data.version === 312, JSON.stringify(r.data));
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'manual-admin-311', password: 'Admin-pass-311', fullName: 'مدير يدوي' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);

  const csv = [
    'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
    '27/12,منتج يدوي,زبون أول,0911111111,طرابلس,عين زارة,1,,100,15,115,مؤكدة',
    '27/12,منتج يدوي,زبون ثان,0922222222,طرابلس,عين زارة,1,,100,15,115,مؤكدة',
    '27/12,منتج يدوي,زبون ثالث,0933333333,طرابلس,عين زارة,1,,100,15,115,مؤكدة',
  ].join('\n');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد 3 مؤكدة', r.data.inserted === 3, JSON.stringify(r.data));
  r = await call('/api/bootstrap', { cookie: admin });
  const orders = r.data.orders.filter((o) => o.product === 'منتج يدوي')
    .sort((a, b) => a.id - b.id);
  check('bootstrap فيه الحالات اليدوية القابلة للتعيين',
    (r.data.statuses || []).includes(MANUAL_UPLOADED_STATUS),
    JSON.stringify(r.data.statuses));

  r = await call(`/api/orders/${orders[0].id}`, { method: 'PATCH', cookie: admin,
    body: { status: MANUAL_UPLOADED_STATUS } });
  check('تعيين مفرد من شريط الحالات',
    r.status === 200 && r.data.order?.status === MANUAL_UPLOADED_STATUS,
    `status=${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);

  r = await call('/api/orders/bulk-status', { method: 'POST', cookie: admin,
    body: { orderIds: [orders[1].id, orders[2].id], status: MANUAL_UPLOADED_STATUS } });
  check('تعيين جماعي للمحددة فقط', r.status === 200 && r.data.count === 2,
    `status=${r.status} ${JSON.stringify(r.data)}`);

  r = await call(`/api/orders/${orders[0].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('لا رفع فعلي مكرر بعد التعليم اليدوي',
    r.status === 409 && (r.data.error || '').includes(MANUAL_UPLOADED_STATUS),
    `status=${r.status} error=${r.data.error}`);

  r = await call(`/api/orders/${orders[0].id}`, { method: 'PATCH', cookie: admin,
    body: { status: 'مرفوعة لشركة التوصيل' } });
  check('المرفوعة الفعلية ما زالت لا تُعيَّن يدويًا', r.status === 400,
    `status=${r.status} ${JSON.stringify(r.data)}`);

  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
  check('الزر في شريط الحالات المشترك وفلتر الحالات',
    app.includes("'تم الرفع إلى شركة التوصيل يدويًا'")
      && app.includes('manual-uploaded-chip')
      && app.includes('manual-uploaded-bubble')
      && app.includes('buildWorkOrders(scopedProduct, en)'));
  check('شكل box border box بإطار واضح',
    css.includes('.order-status-chip.manual-uploaded-chip{box-sizing:border-box;border:2px solid #7C3AED;border-radius:8px'));
} finally {
  server.kill('SIGTERM');
}
console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ الرفع اليدوي v311 ناجح');
process.exit(failures ? 1 : 0);
