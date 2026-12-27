// تصحيح ميلود 2026-12-27: ست طلبيات رُفعت البارحة وظهرت في مرفوعة
// اليوم؛ يرجع تاريخ رفعها إلى 2026-12-26 وحده، بلا حذف شحنة حقيقية.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, repairUploadedDate20261227 } from '../src/db.js';

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failures++;
};
const tmp = mkdtempSync(join(tmpdir(), 'korvex-uploaded-date-'));
try {
  const db = openDb(join(tmp, 'app.db'));
  const now = '2026-12-27T07:30:00.000Z'; // 08:30 Africa/Algiers
  db.prepare(`INSERT INTO users(username, password_hash, role, created_at)
    VALUES('miloud26', 'x', 'admin', ?)`).run(now);
  const ids = [926, 915, 911, 905, 903, 899];
  const insOrder = db.prepare(`INSERT INTO orders
    (id, dedupe_key, product, customer_name, phone, status, manual_uploaded_at, created_at, updated_at)
    VALUES(?, ?, 'منتج', 'زبون', '0912345678', ?, ?, ?, ?)`);
  for (const id of ids) {
    insOrder.run(id, `repair-${id}`, 'تم الرفع إلى شركة التوصيل يدويًا', now, now, now);
    db.prepare(`INSERT INTO company_shipments
      (code, ref_number, status_code, company_created_at, updated_at)
      VALUES(?, ?, 'PKR', ?, ?)`).run(`N704${id}`, `ORD-${id}`, now, now);
    db.prepare(`INSERT INTO shipments
      (order_id, code, ref_number, status_code, created_at, updated_at)
      VALUES(?, ?, ?, 'PKR', ?, ?)`).run(id, `N704${id}`, `ORD-${id}`, now, now);
  }
  // طلبية أخرى اليوم لا تُمس، وطلبية من الست بحالة فعلية بلا ختم يدوي
  insOrder.run(927, 'repair-927', 'تم الرفع إلى شركة التوصيل يدويًا', now, now, now);
  db.prepare("UPDATE orders SET status='مرفوعة لشركة التوصيل', manual_uploaded_at=NULL WHERE id=899").run();

  const first = repairUploadedDate20261227(db);
  check('التصحيح مس الستة فقط', first.changed === 17, JSON.stringify(first));
  const manual = db.prepare(
    `SELECT id, manual_uploaded_at FROM orders WHERE id IN (${ids.join(',')}) AND id <> 899`).all();
  check('الختم اليدوي رجع إلى 2026-12-26',
    manual.length === 5 && manual.every((o) => o.manual_uploaded_at === '2026-12-26T07:30:00.000Z'),
    JSON.stringify(manual));
  const company = db.prepare(
    `SELECT code, status_code, company_created_at FROM company_shipments
     WHERE ref_number IN (${ids.map((id) => `'ORD-${id}'`).join(',')})`).all();
  check('شحنات الشركة الحقيقية باقية وتاريخها البارحة',
    company.length === 6 && company.every((s) => s.status_code === 'PKR'
      && s.company_created_at === '2026-12-26T07:30:00.000Z'),
    JSON.stringify(company));
  const local = db.prepare(
    `SELECT order_id, code, created_at FROM shipments WHERE order_id IN (${ids.join(',')})`).all();
  check('الشحنات المحلية باقية وتاريخها البارحة',
    local.length === 6 && local.every((s) => s.created_at === '2026-12-26T07:30:00.000Z'),
    JSON.stringify(local));
  check('طلبية 927 اليوم لم تُمس',
    db.prepare('SELECT manual_uploaded_at FROM orders WHERE id=927').get().manual_uploaded_at === now);
  check('حالة 899 الفعلية لم تتغير',
    db.prepare('SELECT status FROM orders WHERE id=899').get().status === 'مرفوعة لشركة التوصيل');
  const second = repairUploadedDate20261227(db);
  check('إعادة التصحيح لا ترجع يومًا ثانيًا', second.changed === 0, JSON.stringify(second));
  db.close();

  const tenant = openDb(join(tmp, 'tenant.db'));
  tenant.prepare(`INSERT INTO orders
    (id, dedupe_key, product, status, manual_uploaded_at, created_at, updated_at)
    VALUES(899, 'tenant-899', 'منتج', 'تم الرفع إلى شركة التوصيل يدويًا', ?, ?, ?)`).run(now, now, now);
  const skipped = repairUploadedDate20261227(tenant);
  check('قاعدة بلا حساب miloud26 لا تُمس', skipped.skipped && skipped.changed === 0
    && tenant.prepare('SELECT manual_uploaded_at FROM orders WHERE id=899').get().manual_uploaded_at === now);
  tenant.close();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ تصحيح تاريخ المرفوعة ناجح');
process.exit(failures ? 1 : 0);
