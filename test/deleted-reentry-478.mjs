// v478 ميلود: طلبية حُذفت نهائيًا من قاعدة البيانات ليست مكررة؛
// إذا عادت من القنوات المعروفة أو الإضافة اليدوية تدخل عاديًا.
// شاهد الحذف لا يحجبها، ومنع تكرار طلبية موجودة يبقى كما هو.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { channelRowsToOrders, upsertOrders, deleteOrders } from '../src/orders.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const tmp = mkdtempSync(join(tmpdir(), 'korvex-478-'));
const db = openDb(join(tmp, 't.db'));
const header = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity',
  'Variant', 'price', 'delevery', 'total', 'حالة الطلب', 'عدد الاتصالات', 'ملاحظات'];
const row = ['30/12 - 10H : 00M', 'كرسي الصلاة المريح لكبار السن', 'زبون وهمي',
  '0941550550', 'البيضاء', 'البيضاء', 1, '', 799, 80, 879, '', '', ''];
const pullChannel = () => upsertOrders(db,
  channelRowsToOrders([header, row], { id: 1, name: 'قناة وهمية', start_row: 2 }),
  { source: 'channel', insertOnly: true });
const count = () => db.prepare('SELECT COUNT(*) n FROM orders').get().n;

// 1) دخول من قناة معروفة ثم حذف نهائي ثم عودة نفس الصف: تدخل عاديًا
let r = pullChannel();
ok(r.inserted === 1 && count() === 1, 'دخلت من القناة أول مرة');
const firstId = r.insertedIds[0];
ok(deleteOrders(db, [firstId], 'مدير وهمي') === 1 && count() === 0,
  'حُذفت نهائيًا من قاعدة البيانات');
ok(db.prepare('SELECT COUNT(*) n FROM deleted_orders').get().n > 0,
  'شاهد الحذف موجود سجل تدقيق');
r = pullChannel();
ok(r.inserted === 1 && count() === 1 && r.insertedIds[0] !== firstId,
  'عادت من القناة بعد الحذف النهائي ودخلت عاديًا بمعرف جديد');
ok(!r.deletedSkipped, 'لا حاجز شاهد حذف يمنع العودة');

// 2) وهي موجودة: نفس الصف/الهاتف+المنتج مكرر حقيقي لا يدخل ثانية
r = pullChannel();
ok(r.inserted === 0 && count() === 1 && r.duplicateSkipped >= 1,
  'الموجودة لا تدخل ثانية بهوية هاتف+منتج');

// 3) حذف نهائي ثم إضافة يدوية بنفس الهاتف والمنتج: تدخل عاديًا
const secondId = db.prepare('SELECT id FROM orders').get().id;
ok(deleteOrders(db, [secondId], 'مدير وهمي') === 1 && count() === 0,
  'حُذفت نهائيًا مرة ثانية');
const manualOrders = channelRowsToOrders([header, row], { id: null, name: '', start_row: 2 });
manualOrders[0].sheet_row = null;
r = upsertOrders(db, manualOrders, { source: 'manual', insertOnly: true });
ok(r.inserted === 1 && count() === 1,
  'الإضافة اليدوية بعد الحذف النهائي دخلت عاديًا (حالة لقطة ميلود)');

// 4) يدويًا وهي موجودة: مرفوضة كتكرار حقيقي
const manualAgain = channelRowsToOrders([header, row], { id: null, name: '', start_row: 2 });
manualAgain[0].sheet_row = null;
r = upsertOrders(db, manualAgain, { source: 'manual', insertOnly: true });
ok(r.inserted === 0 && count() === 1,
  'الإضافة اليدوية لنفس الهاتف والمنتج وهي موجودة لا تدخل ثانية');

// 5) الخادم لم يعد يرفض الإضافة اليدوية بسبب حذف سابق، والنسخة 478
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
ok(!server.includes('حُذفت نهائيًا من قبل، فلا تعود'),
  'لا رسالة رفض بسبب حذف نهائي سابق في الخادم');
ok(/version: (47[8-9]|4[8-9]\d|[5-9]\d\d)/.test(server), 'النسخة 478 فأعلى');

console.log(`\ndeleted-reentry-478: ${n}/${n}`);
