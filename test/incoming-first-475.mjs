// v475 ميلود: طلبية دخلت من السيت تسجلت في مؤكدة وليست في واردة،
// والإشعار لم يرن. صف شيت حديث حالته «مؤكدة» كان يدخل مؤكدة فورًا،
// ومحاولة بنفس الهاتف والمنتج كانت تحوّل الموجودة مؤكدة بصمت بلا
// إدخال فلا إشعار. الآن: الحديثة واردة أولًا، والمكررة الحديثة ترن.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { channelRowsToOrders, upsertOrders, sheetOrderNotifyDecision } from '../src/orders.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const tmp = mkdtempSync(join(tmpdir(), 'korvex-475-'));
const db = openDb(join(tmp, 't.db'));
const header = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity',
  'Variant', 'price', 'delevery', 'total', 'حالة الطلب', 'عدد الاتصالات', 'ملاحظات'];
const alg = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Algiers', day: '2-digit',
  month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date());
const p = Object.fromEntries(alg.map((x) => [x.type, x.value]));
const today = `${p.year}-${p.month}-${p.day}`;
const freshRaw = `${Number(p.day)}/${Number(p.month)} - ${Number(p.hour)}H : ${Number(p.minute)}M`;
const pull = (row) => upsertOrders(db,
  channelRowsToOrders([header, row], { id: 1, name: 'قناة وهمية', start_row: 2 }),
  { source: 'channel', insertOnly: true });
const rowOf = (id) => db.prepare(
  'SELECT id, status, sheet_status, day, confirmed_at FROM orders WHERE id=?').get(id);

// 1) حديثة من السيت بحالة مؤكدة في الشيت: واردة أولًا
let r = pull([freshRaw, 'منتج حديث', 'زبون وهمي', '0912345671', 'طرابلس', 'طريق المطار',
  1, '', 100, 15, 115, 'مؤكدة', '', '']);
ok(r.inserted === 1, 'الحديثة دخلت');
let o = rowOf(r.insertedIds[0]);
ok(o.status === '' && o.confirmed_at === null, `الحديثة واردة بلا حالة لا مؤكدة (${o.status})`);
ok(o.day === today, `الحديثة في واردة اليوم (${o.day})`);
ok(sheetOrderNotifyDecision({ dateRaw: freshRaw }) === true, 'الحديثة ترن');
ok(sheetOrderNotifyDecision({ baseline: true, dateRaw: freshRaw }) === true,
  'الحديثة ترن حتى مع أول سحب خط الأساس');

// إعادة سحب نفس الصف: لا تحويل مؤكدة ولا إشعار مكرر
r = pull([freshRaw, 'منتج حديث', 'زبون وهمي', '0912345671', 'طرابلس', 'طريق المطار',
  1, '', 100, 15, 115, 'مؤكدة', '', '']);
o = rowOf(o.id);
ok(r.inserted === 0 && o.status === '' && !(r.duplicateFresh || []).length,
  'إعادة سحب نفس الصف لا تحوّل مؤكدة ولا ترن ثانية');

// 2) محاولة حديثة ثانية بنفس الهاتف والمنتج: لا تدخل ولا تحوّل، لكن ترن
const later = new Date(Date.now() + 2 * 60000);
const lp = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Algiers',
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(later).map((x) => [x.type, x.value]));
const laterRaw = `${Number(lp.day)}/${Number(lp.month)} - ${Number(lp.hour)}H : ${Number(lp.minute)}M`;
r = pull([laterRaw, 'منتج حديث', 'زبون وهمي', '0912345671', 'طرابلس', 'طريق المطار',
  1, '', 100, 15, 115, 'مؤكدة', '', '']);
o = rowOf(o.id);
ok(r.inserted === 0 && o.status === '' && o.confirmed_at === null,
  'المكررة الحديثة لا تدخل ثانية ولا تحوّل الموجودة مؤكدة');
ok((r.duplicateFresh || []).length === 1 && r.duplicateFresh[0].id === o.id,
  'المكررة الحديثة تُبلَّغ للإشعار فترن');
const dupKey = r.duplicateFresh[0].dedupeKey;
r = pull([laterRaw, 'منتج حديث', 'زبون وهمي', '0912345671', 'طرابلس', 'طريق المطار',
  1, '', 100, 15, 115, 'مؤكدة', '', '']);
ok((r.duplicateFresh || [])[0]?.dedupeKey === dupKey,
  'إعادة سحب المحاولة نفسها بنفس مفتاح الإشعار فلا رنين ثانٍ');

// 3) تاريخية مؤكدة في الشيت تبقى مؤكدة كما أمر ميلود 2026-12-26
r = pull(['20/12 - 10H : 00M', 'منتج تاريخي', 'زبون وهمي', '0912345672', 'طرابلس',
  'طريق المطار', 1, '', 100, 15, 115, 'مؤكدة', '', '']);
o = rowOf(r.insertedIds[0]);
ok(o.status === 'مؤكدة' && !!o.confirmed_at, 'التاريخية المؤكدة تبقى مؤكدة');
ok(sheetOrderNotifyDecision({ dateRaw: '20/12 - 10H : 00M' }) === false,
  'التاريخية لا ترن');

// 4) حديثة بلا حالة كما كانت: واردة وترن
r = pull([freshRaw, 'منتج بلا حالة', 'زبون وهمي', '0912345673', 'طرابلس', 'طريق المطار',
  1, '', 100, 15, 115, '', '', '']);
o = rowOf(r.insertedIds[0]);
ok(o.status === '' && o.day === today, 'الحديثة بلا حالة واردة اليوم كما كانت');

// 5) الخادم يرن للمكررة الحديثة ولا يصمت خط الأساس
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
ok(server.includes('duplicateFresh') && !server.includes('if (baseline) return;'),
  'الخادم: إشعار المكررة الحديثة وبلا صمت خط أساس شامل');
ok(/version: (47[5-9]|4[8-9]\d|[5-9]\d\d)/.test(server), 'النسخة 475 فأعلى');

console.log(`\n${n} فحصًا ناجحًا`);
