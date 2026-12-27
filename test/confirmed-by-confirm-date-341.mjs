// v342: المؤكدة تُحسب بتاريخ حالة تأكيدها لا تاريخ دخول الطلبية
// (ميلود 2026-12-27): عامل أكّد اليوم 2 دخلت بالأمس و5 دخلت اليوم
// فالنظام حسب 5 فقط. وحتى إذا رُفعت الطلبية لشركة التوصيل (فعلًا
// أو يدويًا) يبقى عدد المؤكدة كما هو لأنه لازم للحساب.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { workerStats } from '../src/workers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const check = (n, c, x = '') => {
  console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`);
  if (!c) fails++;
};
check('health v363', readFileSync(join(ROOT, 'server.js'), 'utf8').includes('version: 363'));

const tmp = mkdtempSync(join(tmpdir(), 'korvex-conf342-'));
const d = openDb(join(tmp, 'main.db'));
const now = '2026-12-27T09:00:00.000Z';
const wid = Number(d.prepare(
  "INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('sara342','Sara','x','confirmation',1,?,'CONF-004','CONF-004')",
).run(now).lastInsertRowid);
const insO = d.prepare(`INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id,worked_by_id,confirmed_by_id,confirmed_at,manual_uploaded_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
let seq = 0;
const add = ({ day, created, status = 'مؤكدة', confirmedAt, manualAt = null }) => Number(insO.run(
  `c342-${++seq}`, 'منتج', 'زبون', `09110000${seq}`, 100, status, day, created, now,
  wid, wid, wid, confirmedAt, manualAt).lastInsertRowid);

// 2 دخلتا بالأمس (يوم شيت أقدم) وأُكّدتا اليوم
add({ day: '2026-12-25', created: '2026-12-26T10:00:00.000Z', confirmedAt: '2026-12-27T08:00:00.000Z' });
add({ day: '2026-12-26', created: '2026-12-26T11:00:00.000Z', confirmedAt: '2026-12-27T08:05:00.000Z' });
// 5 دخلت اليوم وأُكّدت اليوم؛ واحدة رُفعت للشركة فعلًا وواحدة يدويًا
add({ day: '2026-12-27', created: '2026-12-27T07:00:00.000Z', confirmedAt: '2026-12-27T08:10:00.000Z' });
add({ day: '2026-12-27', created: '2026-12-27T07:01:00.000Z', confirmedAt: '2026-12-27T08:11:00.000Z' });
add({ day: '2026-12-27', created: '2026-12-27T07:02:00.000Z', confirmedAt: '2026-12-27T08:12:00.000Z' });
const uploadedId = add({ day: '2026-12-27', created: '2026-12-27T07:03:00.000Z',
  status: 'مرفوعة لشركة التوصيل', confirmedAt: '2026-12-27T08:13:00.000Z' });
add({ day: '2026-12-27', created: '2026-12-27T07:04:00.000Z',
  status: 'تم الرفع إلى شركة التوصيل يدويًا', confirmedAt: '2026-12-27T08:14:00.000Z',
  manualAt: '2026-12-27T08:20:00.000Z' });
d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)")
  .run(uploadedId, 'C342-1', 'OTD', 'قيد التوصيل', '2026-12-27T08:30:00.000Z', now);
// مؤكدة قبل حد Sara 2026-12-26 لا تُحسب أبدًا
add({ day: '2026-12-24', created: '2026-12-24T10:00:00.000Z', confirmedAt: '2026-12-25T08:00:00.000Z' });

const today = workerStats(d, wid, '2026-12-27', '2026-12-27');
check('مؤكدة اليوم 7 بتاريخ التأكيد ولو دخلت بالأمس والمرفوعة باقية فيها',
  today.confirmed === 7, JSON.stringify(today));
const all = workerStats(d, wid);
check('كل الوقت من 2026-12-26 مؤكدة 7 بلا مؤكدة قبل الحد',
  all.confirmed === 7, JSON.stringify(all));
const yesterday = workerStats(d, wid, '2026-12-26', '2026-12-26');
check('أمس صفر مؤكدة لأن التأكيد حدث اليوم لا يوم الدخول',
  yesterday.confirmed === 0, JSON.stringify(yesterday));
d.close();
if (fails) process.exit(1);
console.log('✅ المؤكدة بتاريخ تأكيدها v342 ناجح');
