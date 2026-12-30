// v319: خبر جديد (شيت/شركة) أو تغيّر حالة = إشعار داخلي غير مقروء
// يرنّ بصوت مميز ويظهر بانرًا علويًا مع ×، وشارة بعدد غير المقروء.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3251, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-event319-'));
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
check('health v365', /version: 4[7-9][0-9]/.test(serverJs));
check('إشعار طلب جديد من الشيت', serverJs.includes("type: 'new_order'") && serverJs.includes('طلب جديد من الشيت'));
check('إشعار معلومة شركة التوصيل', serverJs.includes('carrierStatusEvent') && serverJs.includes("carrier_problem: 'shipment_failed'"));
check('تغيير الحالة بلا إشعار أبدًا (v390)', !serverJs.includes("type: 'order_status'"));
check('بانر علوي مع علامة إخفاء', appJs.includes('showEventBanner') && appJs.includes('event-banner-close') && css.includes('#event-banner-root'));
check('شارة عدد غير المقروء على الجرس', appJs.includes('notif-badge') && appJs.includes('unreadNotifs') && css.includes('.notif-badge'));
check('صوت خبر خارجي ونفس صوت كل تغيير حالة (v390)', appJs.includes("playEventSound('news')") && appJs.includes('playStatusChangeSound') && appJs.includes('1567.98') && appJs.includes('659.25'));
async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const server = spawn('node', ['server.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: join(tmp, 'main.db'), APP_SECRET: 'event-319-test-secret-0123456789abcdef' }, stdio: ['ignore', 'pipe', 'pipe'] });
try {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  let r = await call('/api/signup', { method: 'POST', body: { username: 'event-admin-319', password: 'Admin-pass-319', fullName: 'مدير أحداث' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);
  const csv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
    '27/12,منتج حدث,زبون حدث,0933333333,طرابلس,عين زارة,1,,100,15,115,'].join('\n');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد طلبية', r.data.inserted === 1, JSON.stringify(r.data));
  r = await call('/api/bootstrap', { cookie: admin });
  const order = r.data.orders.find((o) => o.product === 'منتج حدث');
  r = await call(`/api/orders/${order.id}`, { method: 'PATCH', cookie: admin, body: { status: 'مؤكدة' } });
  check('تغيير حالة ناجح', r.status === 200, `status=${r.status}`);
  r = await call('/api/bootstrap', { cookie: admin });
  const notif = (r.data.notifications || []).find((n) => n.type === 'order_status');
  check('تغيير الحالة لم يصنع أي إشعار (v390)', !notif, JSON.stringify(r.data.notifications));
} finally { server.kill('SIGTERM'); }
console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص v319 ناجحة');
process.exit(failures ? 1 : 0);
