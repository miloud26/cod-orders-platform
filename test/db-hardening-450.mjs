// v450: تقوية قاعدة البيانات — نسخ >128KiB قابل للاستعادة،
// معاملات المتجر، إسناد القابل للعمل فقط، نتائج هاتف بلا تأرجح،
// مال صارم، وتفاصيل سحبات ثابتة. بيانات وهمية فقط.
import assert from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { saveStoreProduct, ensureStoreTables } from '../src/store.js';
import { assignUnassignedOrders, syncPhoneOutcomeHistory } from '../src/workers.js';
import { rowToOrder } from '../src/orders.js';

const dir = mkdtempSync(join(tmpdir(), 'korvex-db450-'));
const dbPath = join(dir, 'app.db');
const db = openDb(dbPath);
const now = new Date().toISOString();
db.prepare(`INSERT INTO users(username,password_hash,role,active,created_at,person_code)
  VALUES('admin450','x','admin',1,?,'ADM-450')`).run(now);
db.prepare(`INSERT INTO users(username,password_hash,role,active,created_at,person_code)
  VALUES('worker450','x','confirmation',1,?,'CONF-450')`).run(now);
const workerId = db.prepare("SELECT id FROM users WHERE username='worker450'").get().id;

// مال صارم: الفاسد لا يصير صفرًا/رقمًا ملتصقًا
const corrupt = rowToOrder(['2026-12-29','p','n','0912345678','طرابلس','x','1','','abc','15','خصم 50 ثم 299'], 2);
assert.equal(corrupt.price, null);
assert.equal(corrupt.total, 0);
const good = rowToOrder(['2026-12-29','p','n','0912345678','طرابلس','x','1','','1,250.50','15','1,265.50'], 3);
assert.equal(good.price, 1250.5);
assert.equal(good.total, 1265.5);
// سقف المال على النوع الرقمي أيضًا لا النص فقط
const hugeNum = rowToOrder(['2026-12-29','p','n','0912345678','طرابلس','x','1','',999999999,15,1e12], 4);
assert.equal(hugeNum.price, null);
assert.equal(hugeNum.total, 0);

// إسناد جماعي: القابلة للعمل فقط، لا مسلمة/ملغاة تمنح أرباحًا
const insOrderStmt = db.prepare(`INSERT INTO orders(phone,product,status,day,total,created_at,updated_at,dedupe_key)
  VALUES(?,?,?,?,?,?,?,?)`);
const insOrder = { run: (phone, product, ...rest) =>
  insOrderStmt.run(phone, product, ...rest, `${phone}|${product}`) };
insOrder.run('0911111111', 'workable', 'بدون حالة', '2026-12-29', 100, now, now);
insOrder.run('0922222222', 'cancelled', 'ملغاة', '2026-12-29', 100, now, now);
const deliveredId = Number(insOrder.run('0933333333', 'delivered', 'مرفوعة لشركة التوصيل',
  '2026-12-29', 100, now, now).lastInsertRowid);
db.prepare(`INSERT INTO shipments(order_id,code,status_code,created_at,updated_at)
  VALUES(?,'D450','DTR',?,?)`).run(deliveredId, now, now);
assignUnassignedOrders(db);
assert.equal(db.prepare("SELECT assigned_to_id FROM orders WHERE product='workable'").get().assigned_to_id, workerId);
assert.equal(db.prepare("SELECT assigned_to_id FROM orders WHERE product='cancelled'").get().assigned_to_id, null);
assert.equal(db.prepare("SELECT assigned_to_id FROM orders WHERE product='delivered'").get().assigned_to_id, null);

// نتائج هاتف: صف الشركة يغلب المحلي، ولا تأرجح/تكرار order+ship
db.prepare(`INSERT INTO company_shipments(code,ref_number,status_code,recipient_mobile,updated_at)
  VALUES('D450',?,'RTRN','0933333333',?)`).run(`ORD-${deliveredId}`, now);
syncPhoneOutcomeHistory(db);
syncPhoneOutcomeHistory(db);
const outcomes = db.prepare("SELECT * FROM phone_outcome_history WHERE shipment_code='D450'").all();
assert.equal(outcomes.length, 1);
assert.equal(outcomes[0].outcome, 'returned');

// متجر: تعديل جزئي يحفظ الغائب، وفشل الصور يتراجع كاملًا
ensureStoreTables(db);
const product = saveStoreProduct(db, {
  code: 'l-10', name: 'كرسي', price: 799, delevery: 999,
  description: 'وصف ثابت', phone: '0912345678',
  images: ['https://example.com/a.jpg'],
});
assert.equal(product.delevery, null); // عقد v422: لا سعر توصيل من جسم الحفظ
db.prepare('UPDATE store_products SET delevery=50 WHERE id=?').run(product.id); // كبذرة مخزنة
const edited = saveStoreProduct(db, { name: 'كرسي محدث', price: 800 }, product.id);
assert.equal(edited.code, 'l-10');
assert.equal(edited.delevery, 50);
assert.equal(edited.description, 'وصف ثابت');
assert.equal(edited.phone, '0912345678');
assert.deepEqual(edited.images, ['https://example.com/a.jpg']);
db.exec(`CREATE TRIGGER fail_store_image BEFORE INSERT ON store_product_images
  BEGIN SELECT RAISE(ABORT, 'injected'); END`);
assert.throws(() => saveStoreProduct(db, {
  name: 'يجب ألا يثبت', price: 1, images: ['https://example.com/b.jpg'],
}, product.id), /injected/);
db.exec('DROP TRIGGER fail_store_image');
const afterFail = db.prepare('SELECT name, price FROM store_products WHERE id=?').get(product.id);
assert.equal(afterFail.name, 'كرسي محدث');
assert.equal(afterFail.price, 800);

// تفاصيل سحبات ثابتة
const payoutId = Number(db.prepare(`INSERT INTO payouts(amount,payout_date,period,created_at)
  VALUES(100,'2026-12-29','all',?)`).run(now).lastInsertRowid);
db.prepare(`INSERT INTO payout_shipments(payout_id,code,order_id,amount,linked_at)
  VALUES(?,'D450',?,100,?)`).run(payoutId, deliveredId, now);
assert.throws(() => db.prepare("DELETE FROM payout_shipments WHERE code='D450'").run(),
  /حذف تفاصيل السحبات ممنوع/);
assert.throws(() => db.prepare("UPDATE payout_shipments SET code='X' WHERE code='D450'").run(),
  /ثابتة عدا مبلغ التخصيص/);
db.prepare("UPDATE payout_shipments SET amount=90 WHERE code='D450'").run();
db.prepare(`INSERT INTO company_paid_shipments(code,amount,payout_id,detected_date,created_at)
  VALUES('D450',100,NULL,'2026-12-29',?)`).run(now);
assert.throws(() => db.prepare('UPDATE company_paid_shipments SET payout_id=999999 WHERE code=?')
  .run('D450'), /ربطها بسحب موجود/);
db.prepare('UPDATE company_paid_shipments SET payout_id=? WHERE code=?').run(payoutId, 'D450');
assert.throws(() => db.prepare('DELETE FROM company_paid_shipments WHERE code=?').run('D450'),
  /حذف شحنات السحبات/);
// لقطة التفاصيل: ملء الفارغ مسموح، إعادة كتابة الموجود ممنوعة
db.prepare("UPDATE payout_shipments SET recipient_name='زبون حقيقي', price=100 WHERE code='D450'").run();
assert.throws(() => db.prepare("UPDATE payout_shipments SET recipient_name='مزور' WHERE code='D450'").run(),
  /ثابتة عدا مبلغ التخصيص/);
db.prepare("UPDATE company_paid_shipments SET price=100, status_code='DTR' WHERE code='D450'").run();
assert.throws(() => db.prepare("UPDATE company_paid_shipments SET price=1, status_code='RTRN' WHERE code='D450'").run(),
  /لقطة شحنة مدفوعة ثابتة/);
// فصل order_id إلى NULL عند حذف الطلبية مسموح وحده
db.prepare("UPDATE payout_shipments SET order_id=NULL WHERE code='D450'").run();
// إدخال company_paid بسحب وهمي ممنوع من القاعدة
assert.throws(() => db.prepare(`INSERT INTO company_paid_shipments(code,amount,payout_id,detected_date,created_at)
  VALUES('FAKE450',10,999999,'2026-12-29',?)`).run(now), /سحب غير موجود/);

// Turso وهمي: قاعدة أكبر من 400KB تُنسخ وتُستعاد، والمحلي التالف يُعزل
db.exec('CREATE TABLE blob450 (data BLOB)');
db.prepare('INSERT INTO blob450 VALUES (randomblob(400000))').run();
db.prepare("INSERT INTO settings(key,value) VALUES('dbVersion','450') ON CONFLICT(key) DO UPDATE SET value='450'").run();
db.close();

process.env.TURSO_DATABASE_URL = 'libsql://fake.turso.io';
process.env.TURSO_AUTH_TOKEN = 'fake-token';
const contentChunks = new Map();
const genChunks = new Map();
const history = new Map();
let meta = null;
globalThis.fetch = async (url, opts) => {
  const { requests } = JSON.parse(opts.body);
  const results = requests.map((r) => {
    if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
    const { sql, args } = r.stmt;
    const vals = args.map((a) => a.value);
    const ok = (rows = [], affected = 0) => ({ type: 'ok', response: { type: 'execute',
      result: { rows: rows.map((row) => row.map((v) => ({ type: 'text', value: String(v) }))),
        affected_row_count: affected } } });
    if (sql.startsWith('CREATE TABLE') || sql.startsWith('ALTER TABLE')) return ok();
    if (sql.startsWith('SELECT hash, length(chunk)')) {
      return ok(vals.filter((h) => contentChunks.has(h))
        .map((h) => [h, contentChunks.get(h).length]));
    }
    if (sql.startsWith('SELECT hash FROM __db_chunks')) {
      return ok([...contentChunks.keys()].map((h) => [h]));
    }
    if (sql.startsWith('INSERT INTO __db_chunks')) {
      contentChunks.set(vals[0], vals[1]); return ok();
    }
    if (sql.startsWith('INSERT INTO __db_gen_chunks')) {
      genChunks.set(`${vals[0]}:${vals[1]}`, vals[2]); return ok();
    }
    if (sql.startsWith('SELECT c.chunk')) {
      return ok([...genChunks.entries()]
        .filter(([k]) => k.startsWith(`${vals[0]}:`))
        .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1]))
        .filter(([, h]) => contentChunks.has(h))
        .map(([, h]) => [contentChunks.get(h)]));
    }
    if (sql.startsWith('INSERT OR REPLACE INTO __db_backup_history')) {
      // حارس الأجزاء الموجودة فعلًا
      const gen = vals[6];
      const manifest = [...genChunks.entries()].filter(([k]) => k.startsWith(`${gen}:`));
      const distinctPresent = new Set(manifest.map(([, h]) => h)
        .filter((h) => contentChunks.has(h))).size;
      if (manifest.length !== Number(vals[7]) || distinctPresent !== Number(vals[9])) {
        return ok([], 0);
      }
      history.set(vals[0], vals); return ok([], 1);
    }
    if (sql.startsWith('SELECT gen FROM __db_backup_history WHERE gen')) {
      return ok(history.has(vals[0]) ? [[vals[0]]] : []);
    }
    if (sql.startsWith('INSERT INTO __db_backup_meta')) {
      if (meta) return ok([], 0);
      meta = { gen: vals[0], sha256: vals[1], size: vals[2],
        version: Number(vals[3]), updatedAt: vals[4] };
      return ok([], 1);
    }
    if (sql.startsWith('SELECT gen, sha256, size, db_version, updated_at, label FROM __db_backup_history')) {
      return ok([...history.values()]);
    }
    if (sql.startsWith('SELECT gen, sha256, size, db_version')) {
      return ok(meta ? [[meta.gen, meta.sha256, meta.size, meta.version, meta.updatedAt]] : []);
    }
    if (sql.startsWith('SELECT chunk')) return ok([]);
    if (sql.startsWith('DELETE FROM')) return ok();
    throw new Error(`unexpected SQL: ${sql}`);
  });
  return new Response(JSON.stringify({ results }),
    { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const turso = await import('../src/turso-backup.js?db450=1');
const live = new DatabaseSync(dbPath);
const backed = await turso.tursoBackupNow(live, dbPath);
assert.equal(backed.action, 'backed-up', JSON.stringify(backed));
assert.ok(Number(meta.size) > 400000, `حجم النسخة ${meta.size}`);
live.close();
rmSync(dbPath);
const restoredResult = await turso.tursoRestoreDetailed(dbPath);
assert.equal(restoredResult.status, 'restored', JSON.stringify(restoredResult));
const restored = new DatabaseSync(dbPath, { readOnly: true });
assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
assert.equal(restored.prepare('SELECT length(data) AS n FROM blob450').get().n, 400000);
restored.close();
// محلي تالف: عزل + استعادة، لا قاعدة فارغة
writeFileSync(dbPath, 'not a database at all');
const corruptResult = await turso.tursoRestoreDetailed(dbPath);
assert.equal(corruptResult.status, 'restored', JSON.stringify(corruptResult));
assert.ok(corruptResult.quarantinedPath && existsSync(corruptResult.quarantinedPath));
const again = new DatabaseSync(dbPath, { readOnly: true });
assert.equal(again.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
again.close();

rmSync(dir, { recursive: true, force: true });
console.log('db-hardening-450: كل الاختبارات ناجحة');
