// إشعارات طلبات وهمية + داخل المنصة فقط (ميلود 2026-12-27):
// صف ناقص/قديم لا يظهر «طلب جديد»، ولا Push على الحاسوب أبدًا.
import { openDb } from '../src/db.js';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { upsertOrders } from '../src/orders.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const swJs = readFileSync(join(ROOT, 'frontend-src/sw.js'), 'utf8');

check('لا Push من notifyEvent/القنوات/الأتمتة', !/notifyPushLater\(\{/.test(serverJs));
check('حارس الطلب الوهمي: هاتف+منتج+طابع كامل ≤60 وخط أساس صامت (v420)',
  serverJs.includes('sheetOrderNotifyDecision') && serverJs.includes('realPhone')
  && serverJs.includes('baseline_done'));
check('بانر للحديث فقط في الواجهة', appJs.includes('10 * 60 * 1000'));
check('لا إشعار حاسوب في Service Worker', !swJs.includes('showNotification'));
check('إلغاء اشتراك Push القديم عند الدخول', appJs.includes('sub.unsubscribe()'));

// صف ناقص منزاح: يدخل مرة واحدة ولا يعود وهميًا عند تحرك صفه
const db = openDb(join(mkdtempSync(join(tmpdir(), 'korvex-notif335-')), 'test.db'));
const incomplete = { sheet_row: 50, date_raw: '27/12 - 09H : 00M', day: '2026-12-27', hour: 9,
  product: '', customer_name: 'زبون', phone: '123', wilaya: '', commune: '', quantity: 1,
  variant: '', offer: '', price: null, delevery: null, total: 0, status: '', calls: '',
  notes: '', signals: '', sheet_status: '', sheet_notes: '', sheet_data: '[]' };
const first = upsertOrders(db, [incomplete], { source: 'sheet', insertOnly: true });
const shifted = upsertOrders(db, [{ ...incomplete, sheet_row: 51 }], { source: 'sheet', insertOnly: true });
check('الصف الناقص دخل مرة واحدة', first.inserted === 1, JSON.stringify(first));
check('انزياح الصف لا يعيده وهميًا', shifted.inserted === 0 && shifted.duplicateSkipped === 1, JSON.stringify(shifted));
const real = { ...incomplete, sheet_row: 52, product: 'منتج حقيقي', phone: '0912345678' };
const realFirst = upsertOrders(db, [real], { source: 'sheet', insertOnly: true });
const realAgain = upsertOrders(db, [{ ...real, sheet_row: 53 }], { source: 'sheet', insertOnly: true });
check('الحقيقي يدخل مرة ولا يتكرر', realFirst.inserted === 1 && realAgain.inserted === 0);

console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص الإشعارات الوهمية/داخل المنصة ناجحة');
process.exit(failures ? 1 : 0);
