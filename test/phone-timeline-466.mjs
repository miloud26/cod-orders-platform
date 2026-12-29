// v466: التعرف بالهاتف، خط زمني كامل، موثوقية الرقم. وهمي فقط.
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
process.env.KORVEX_DATA_DIR = mkdtempSync(join(tmpdir(), 'korvex466-'));
const { openDb } = await import('../src/db.js');
const { syncPhoneOutcomeHistory, refreshPhoneProfiles, normalizePhone } =
  await import('../src/workers.js');
const db = openDb(join(process.env.KORVEX_DATA_DIR, 't.db'));
db.exec(`CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, phone TEXT,
  customer_name TEXT, product TEXT, status TEXT, day TEXT, created_at TEXT,
  wilaya TEXT, commune TEXT, assigned_to_id INTEGER, worked_by_id INTEGER,
  confirmed_by_id INTEGER, updated_at TEXT);
CREATE TABLE IF NOT EXISTS shipments (id INTEGER PRIMARY KEY, order_id INTEGER,
  code TEXT, status_code TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS company_shipments (code TEXT PRIMARY KEY, ref_number TEXT,
  status_code TEXT, recipient_mobile TEXT, recipient_name TEXT,
  sheet_product_name TEXT, description TEXT, company_created_at TEXT,
  delivered_or_returned_date TEXT, updated_at TEXT, attributed_worker_id INTEGER);
CREATE TABLE IF NOT EXISTS phone_profiles (phone TEXT PRIMARY KEY, names TEXT,
  total_orders INTEGER, delivered INTEGER, returned INTEGER, cancelled INTEGER,
  confirmed INTEGER, delivery_rate INTEGER, flag TEXT, duplicates TEXT,
  history TEXT, last_order_at TEXT, updated_at TEXT);`);
const insO = db.prepare('INSERT INTO orders(id,dedupe_key,phone,customer_name,product,status,day,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)');
insO.run(1,'k1', '0912111054', 'أ', 'كرسي الصلاة', 'مؤكدة', '2026-12-20', '2026-12-20T10:00:00Z','2026-12-29T10:00:00Z');
insO.run(2,'k2', '+218912111054', 'أ', 'طقم ليبي ملكي', 'مؤكدة', '2026-12-25', '2026-12-25T10:00:00Z','2026-12-29T10:00:00Z');
insO.run(3,'k3', '0912111054', 'أ', 'منشر ملابس', 'مؤكدة', '2026-12-29', '2026-12-29T10:00:00Z','2026-12-29T10:00:00Z');
const insC = db.prepare('INSERT INTO company_shipments(code,ref_number,status_code,recipient_mobile,sheet_product_name,company_created_at,updated_at) VALUES(?,?,?,?,?,?,?)');
insC.run('N1', 'ORD-1', 'DTR', '0912111054', 'كرسي الصلاة', '2026-12-21', '2026-12-21');
insC.run('N2', 'ORD-2', 'RTS', '', 'طقم ليبي ملكي', '2026-12-26', '2026-12-26'); // بلا هاتف مستلم
insC.run('N3', '', 'DTR', '00218912111054', 'منشر ملابس', '2026-12-29', '2026-12-29');
syncPhoneOutcomeHistory(db);
const rows = db.prepare('SELECT phone,outcome FROM phone_outcome_history ORDER BY shipment_code').all();
ok(rows.length === 3 && rows.every(r => r.phone === '0912111054'),
  `كل نتيجة مربوطة برقم الهاتف الموحد حتى بلا هاتف مستلم (${JSON.stringify(rows)})`);
syncPhoneOutcomeHistory(db);
ok(db.prepare('SELECT COUNT(*) n FROM phone_outcome_history').get().n === 3,
  'إعادة المزامنة لا تضاعف النتائج');
const profiles = refreshPhoneProfiles(db);
const p = profiles.get(normalizePhone('0912111054'));
ok(p && p.delivered === 2 && p.returned === 1 && p.rate === 67,
  `موثوقية الرقم: مستلمة 2 مرتجعة 1 نسبة 67% (${p?.delivered}/${p?.returned}/${p?.rate})`);
ok(p.total === 3 && p.orders.length >= 3,
  'تاريخ الرقم: 3 طلبيات بصيغ هاتف مختلفة في ملف واحد');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(server.includes('phoneHistory') && server.includes('هاتف+منتج وحيد'),
  'الخادم: خط زمني يربط الشحنة اليدوية بالهاتف+المنتج ويرجع تاريخ الرقم');
ok(app.includes('تاريخ رقم الهاتف') && app.includes('موثوقية'),
  'الواجهة: قسم تاريخ الرقم وموثوقيته في تفاصيل الطلبية');
console.log(`\nphone-timeline-466: ${n} ناجح`);
