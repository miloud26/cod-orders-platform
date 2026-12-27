// v301: بطء الرفراش — attachOrderRisk لا يمسح شحنات المنطقة/المنتج
// لكل طلبية، وكاش bootstrap لا ينتهي بعد 20 ثانية، وقفل القاعدة
// يقدّم المستخدم على مؤقّتات الخلفية مع تنازلها قبل الجلب الخارجي،
// وهيكل الصفحة يأتي فورًا من SW لنفس الرابط الموافق عليه.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { attachOrderRisk } from '../src/crm.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? '✅' : '❌'} ${name}`); if (!ok) failures++; };

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE phone_profiles (phone TEXT, delivered INTEGER, returned INTEGER, delivery_rate REAL, flag TEXT);
  CREATE TABLE company_shipments (status_code TEXT, recipient_mobile TEXT, recipient_zone TEXT, sheet_product_name TEXT, description TEXT);`);
const insShip = db.prepare('INSERT INTO company_shipments VALUES (?,?,?,?,?)');
for (let i = 0; i < 350; i++) {
  insShip.run(i % 3 ? 'OTW' : 'DTR', '0912' + (100000 + i), 'طرابلس', 'حامل تجفيف الملابس', '');
}
// منطقة محسومة معروفة: 4 مسلمة + 1 مرتجعة في بنغازي
for (let i = 0; i < 4; i++) insShip.run('DTR', '092200000' + i, 'بنغازي', 'منتج آخر', '');
insShip.run('RTRN', '0922000009', 'بنغازي', 'منتج آخر', '');
const orders = Array.from({ length: 1000 }, (_, i) => ({
  id: i + 1, phone: '0912' + (100000 + i), wilaya: 'طرابلس', commune: '', product: 'حامل تجفيف الملابس', status: 'لم يتم الرد',
}));
orders.push({ id: 9999, phone: '0933000000', wilaya: 'بنغازي', commune: '', product: 'منتج آخر', status: 'لم يتم الرد' });

const t0 = performance.now();
const out = attachOrderRisk(db, orders, { role: 'admin' });
const ms = performance.now() - t0;
check(`attachOrderRisk على 1001 طلبية/355 شحنة سريع (${ms.toFixed(1)}ms < 100ms)`, ms < 100);
const benghazi = out.find((o) => o.id === 9999);
check('إحصائيات المنطقة المحسوبة مرة واحدة صحيحة (بنغازي 4/5 = 80%)',
  benghazi.crm_risk.deliveryProbability === 80 && benghazi.crm_risk.basis.includes('منطقة 5'));

const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
check('كاش bootstrap لا ينتهي بعد 20 ثانية', server.includes('bootHit.at < 300000') && !server.includes('bootHit.at < 20000'));
check('قفل القاعدة بأولوية: مستخدم 1 وخلفية -1 مع تنازل قبل الجلب',
  server.includes('acquireDbLock(30000, 1)') && server.includes('acquireDbLock(120000, -1)')
  && server.includes('makeDbLockYielder') && server.includes('yieldLock: makeDbLockYielder(holder)'));
check('فحص Turso للقراءة كل 30 ثانية لا 10', server.includes("else if (req.method === 'GET') await syncDbFromTurso(30000)"));

const sw = readFileSync(join(ROOT, 'frontend-src/sw.js'), 'utf8');
check('SW: الشبكة أولًا فلا ستايل قديم بعد النشر، والكاش للانقطاع فقط',
  sw.includes('isAppRoute') && sw.includes('الشبكة أولًا دائمًا')
    && sw.includes('await fetch(e.request)') && sw.includes('cache.match(e.request)')
    && !sw.includes('e.waitUntil(network'));
check('SW: البيانات لا تُخزَّن أبدًا', sw.includes("url.pathname.startsWith('/api/')"));

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ أداء الرفراش v301 ناجح');
process.exit(failures ? 1 : 0);
