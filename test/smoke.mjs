// اختبار دخان شامل بعينات وهمية فقط: إعداد مدير، دخول، عامل، استيراد، إحصائيات، حالة، صلاحيات
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3217;
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'cod-platform-test-'));
const server = spawn('node', ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-for-smoke-only', ACCURATESS_PASSWORD: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] };
}
try {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/me'); if (r.ok) break; } catch { /* انتظر */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/me');
  check('إعداد أول مدير مطلوب', r.data.setupRequired === true);
  r = await call('/api/setup', { method: 'POST', body: { username: 'admin', password: 'admin-pass-1' } });
  check('إنشاء المدير', r.status === 201 && r.data.user.role === 'admin');
  const admin = r.cookie;
  r = await call('/api/users', { method: 'POST', cookie: admin, body: { username: 'worker1', password: 'worker-pass-1', role: 'confirmation' } });
  check('إضافة عامل تأكيد', r.status === 201);
  r = await call('/api/users', { method: 'POST', cookie: admin, body: { username: 'viewer1', password: 'viewer-pass-1', role: 'viewer' } });
  check('إضافة مشاهد', r.status === 201);

  const csv = readFileSync(join(ROOT, 'sample-orders.csv'), 'utf8');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد CSV وهمي', r.data.inserted === 5, `inserted=${r.data.inserted}`);
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('منع التكرار عند إعادة الاستيراد', r.data.inserted === 0 && r.data.updated === 5);

  r = await call('/api/bootstrap', { cookie: admin });
  check('البيانات والمنتجات', r.data.orders.length === 5 && r.data.products.length === 2,
    `orders=${r.data.orders.length} products=${r.data.products.length}`);
  check('الإحصائيات', r.data.stats.total === 5 && r.data.stats.confirmed === 2 && r.data.stats.confirmationRate === 40,
    `confirmed=${r.data.stats.confirmed} rate=${r.data.stats.confirmationRate}%`);
  const target = r.data.orders.find((o) => o.status === 'لم يتم الرد');

  r = await call('/api/login', { method: 'POST', body: { username: 'worker1', password: 'worker-pass-1' } });
  check('دخول العامل', r.status === 200);
  const worker = r.cookie;
  r = await call(`/api/orders/${target.id}`, { method: 'PATCH', cookie: worker, body: { status: 'مؤكدة', calls: '' } });
  check('عامل التأكيد يغيّر الحالة', r.status === 200 && r.data.order.status === 'مؤكدة');
  r = await call(`/api/orders/${target.id}/events`, { cookie: worker });
  check('سجل دورة الحياة', r.data.events.length >= 2 && r.data.events.some((e) => e.type === 'status' && e.to_value === 'مؤكدة'),
    `events=${r.data.events.length}`);
  r = await call('/api/users', { cookie: worker });
  check('العامل لا يرى الأعضاء', r.status === 403);
  r = await call('/api/delivery/services', { cookie: worker });
  check('عامل التأكيد لا يصل لشركة التوصيل', r.status === 403);

  r = await call('/api/login', { method: 'POST', body: { username: 'viewer1', password: 'viewer-pass-1' } });
  const viewer = r.cookie;
  r = await call(`/api/orders/${target.id}`, { method: 'PATCH', cookie: viewer, body: { status: 'ملغاة' } });
  check('المشاهد لا يعدّل', r.status === 403);
  r = await call('/api/stats', { cookie: viewer });
  check('المشاهد يرى الإحصائيات', r.status === 200 && r.data.confirmed === 3, `confirmed=${r.data.confirmed}`);
  r = await call('/api/login', { method: 'POST', body: { username: 'admin', password: 'wrong' } });
  check('رفض كلمة مرور خاطئة', r.status === 401);
  // المؤكدة من أصل الواردة تشمل من رُفعت للشركة بعد تأكيدها
  const { computeStats } = await import('../src/orders.js');
  const cs = computeStats([
    { id: 1, status: 'مؤكدة', total: 100 }, { id: 2, status: 'مرفوعة لشركة التوصيل', total: 100 },
    { id: 3, status: 'لم يتم الرد', total: 100 }, { id: 4, status: 'ملغاة', total: 100 },
  ], []);
  check('المؤكدة تشمل المرفوعة بعد التأكيد', cs.confirmed === 2 && cs.confirmationRate === 50,
    `confirmed=${cs.confirmed} rate=${cs.confirmationRate}%`);
  // الجلب المستحق لشحنات الشركة (كل ساعة) متاح للمشاهد، وبدون بيانات شركة يُتخطى بهدوء
  r = await call('/api/shipments/refresh', { method: 'POST', cookie: viewer, body: { dueOnly: true } });
  check('جلب الشركة المستحق يُتخطى دون إعدادات', r.status === 200 && r.data.skipped === true, `status=${r.status}`);
  r = await call('/api/shipments/refresh', { method: 'POST', cookie: viewer, body: {} });
  check('الجلب اليدوي الكامل لعامل الشحن فقط', r.status === 403);
  r = await call('/api/bootstrap', { cookie: admin });
  check('آخر جلب لشحنات الشركة في البيانات', 'companyLastSyncAt' in r.data);
  r = await call('/api/bootstrap');
  check('رفض بدون تسجيل دخول', r.status === 401);
} finally {
  server.kill();
}
console.log(failures ? `\nفشل ${failures} اختبار` : '\nكل الاختبارات نجحت');
process.exit(failures ? 1 : 0);
