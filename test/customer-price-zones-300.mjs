// v300: تعديل منطقة الطلبية من قائمة أسعار العميل المدعومة فقط
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3230, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-zones300-'));
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${x ? ' — ' + x : ''}`); if (!c) failures++; };

const list = JSON.parse(readFileSync(join(ROOT, 'src/deliveryZones.json'), 'utf8'));
check('قائمة أسعار العميل 133 منطقة / 481 فرعية',
  list.zones.length === 133 && list.zones.reduce((a, z) => a + z.subzones.length, 0) === 481,
  `${list.zones.length}/${list.zones.reduce((a, z) => a + z.subzones.length, 0)}`);
check('لا مناطق داخلية في القائمة',
  !list.zones.some((z) => [151, 153].includes(Number(z.id)) || /^دخل الشرك/.test(z.name.trim())));
check('كل فرعية برسوم', list.zones.every((z) => z.subzones.length
  && z.subzones.every((x) => Number.isFinite(Number(x.fee)))));
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
check('نافذة تعديل المنطقة تعرض قائمة العميل والرسم',
  app.includes('قائمة أسعار العميل المدعومة') && app.includes('د.ل'));

async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const server = spawn('node', ['server.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: join(tmp, 'main.db'), APP_SECRET: 'zones300-secret-0123456789abcdef0123456789' }, stdio: ['ignore', 'pipe', 'pipe'] });
try {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/me'); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  let r = await call('/api/signup', { method: 'POST', body: { username: 'zones-admin-300', password: 'Admin-pass-300', fullName: 'مدير مناطق' } });
  const admin = r.cookie; check('إعداد مدير', r.status === 201, `status=${r.status}`);
  r = await call('/api/delivery/zones?full=1', { cookie: admin });
  check('API المناطق = قائمة العميل فقط', r.status === 200 && r.data.zones.length === 133
    && r.data.zones.reduce((a, z) => a + z.subzones.length, 0) === 481
    && !r.data.zones.some((z) => [151, 153].includes(Number(z.id))));
  r = await call('/api/delivery/subzones?zoneId=151', { cookie: admin });
  check('فرعيات منطقة داخلية فارغة', r.status === 200 && r.data.subzones.length === 0);
  const csv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
    '26/12,منتج مناطق,زبون مناطق,0910000300,طرابلس,طرابلس,1,,100,15,115,مؤكدة'].join('\n');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد طلبية', r.data.inserted === 1, JSON.stringify(r.data));
  r = await call('/api/bootstrap', { cookie: admin });
  const id = r.data.orders[0].id;
  // منطقة داخلية غير مدعومة في قائمة العميل: مرفوضة
  r = await call(`/api/orders/${id}`, { method: 'PATCH', cookie: admin, body: { zone_id: 151, subzone_id: 1, wilaya: 'دخل الشركة', commune: 'x', subzone_name: 'x' } });
  check('منطقة داخلية خارج قائمة العميل مرفوضة', r.status === 400, `status=${r.status} ${JSON.stringify(r.data)}`);
  // فرعية لا تنتمي للمنطقة: مرفوضة
  const benghazi = list.zones.find((z) => z.name.trim() === 'بنغازى');
  r = await call(`/api/orders/${id}`, { method: 'PATCH', cookie: admin, body: { zone_id: 1, subzone_id: benghazi.subzones[0].id } });
  check('فرعية من منطقة أخرى مرفوضة', r.status === 400, `status=${r.status}`);
  // تعديل صحيح لبنغازي: الأسماء والرسم من القائمة رغم أسماء متصفح مزيفة
  const sub = benghazi.subzones[0];
  r = await call(`/api/orders/${id}`, { method: 'PATCH', cookie: admin, body: { zone_id: benghazi.id, subzone_id: sub.id, wilaya: 'مزيفة', commune: 'مزيفة', subzone_name: 'مزيفة' } });
  check('تعديل لمنطقة مدعومة يُحفظ بأسماء ورسم القائمة',
    r.status === 200 && r.data.order.wilaya === 'بنغازى'
    && r.data.order.subzone_name === sub.name.trim()
    && Number(r.data.order.delevery) === Number(sub.fee)
    && Number(r.data.order.total) === 100 + Number(sub.fee),
    JSON.stringify(r.data.order && { w: r.data.order.wilaya, s: r.data.order.subzone_name, d: r.data.order.delevery, t: r.data.order.total }));
} finally { server.kill('SIGTERM'); }
if (failures) process.exitCode = 1;
else console.log('✅ قائمة أسعار العميل في جدول الطلبيات v300 ناجحة');
