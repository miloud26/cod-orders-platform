import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  createTelegramLinkCode, consumeTelegramLinkCode, telegramLinkForWorkspace,
  publicTelegramStatus, telegramFeatureEnabled, normalizeTelegramFeatures,
} from '../src/telegram.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const db = new DatabaseSync(':memory:');
const now = new Date('2026-12-27T12:00:00Z');

// حفظ وربط: خصائص مختارة + كود وحيد يُنسخ ويُلصق في البوت
const chosen = { new_idle: true, confirmed_unuploaded: false, new_orders: true,
  status_changes: true, payouts: false, bogus: true }; // status_changes قديمة تُتجاهل (v390)
const a = createTelegramLinkCode(db, { workspaceId: 2, ownerUsername: 'shop-a', features: chosen, now });
ok(/^KORVEX-[A-F0-9]{6}-[A-F0-9]{6}-[A-F0-9]{6}$/.test(a.code), 'الكود الوحيد بصيغة تُنسخ وتُلصق في البوت');
ok(!JSON.stringify(db.prepare('SELECT * FROM telegram_link_codes').all()).includes(a.code),
  'الكود لا يُخزن صريحًا في قاعدة البيانات');
ok(a.features.new_orders.enabled && !a.features.confirmed_unuploaded.enabled && !('bogus' in a.features),
  'الخصائص المختارة تُطبّع وتُحفظ مع العملية');

// البوت يتحقق من الكود وصاحبه حتى بلا شرطات/حروف صغيرة
const link = consumeTelegramLinkCode(db, a.code.toLowerCase().replaceAll('-', ' '),
  { chatId: '111', telegramUsername: 'owner_a', now });
ok(link?.workspace_id === 2 && link.chat_id === '111', 'البوت تعرّف على صاحب الكود وربطه');
ok(telegramFeatureEnabled(db, 2, 'new_orders') && !telegramFeatureEnabled(db, 2, 'status_changes')
  && !telegramFeatureEnabled(db, 2, 'confirmed_unuploaded') && !telegramFeatureEnabled(db, 2, 'payouts'),
  'الإشعارات حسب الاختيارات المحفوظة في قاعدة البيانات');
ok(publicTelegramStatus(db, 2, {}).linked && publicTelegramStatus(db, 2, {}).features.new_orders.enabled,
  'المنصة تظهر تم الربط والخصائص المفعّلة');
ok(!consumeTelegramLinkCode(db, a.code, { chatId: '999', now }), 'الكود لشخص واحد وعملية واحدة فقط');

// تعديل: كود جديد وحيد لكل عملية يبدّل الخصائص
const b = createTelegramLinkCode(db, { workspaceId: 2, ownerUsername: 'shop-a',
  operation: 'edit', features: { ...chosen, new_orders: false, payouts: true }, now });
ok(b.code !== a.code, 'كل عملية تعديل لها كود وحيد جديد');
consumeTelegramLinkCode(db, b.code, { chatId: '111', telegramUsername: 'owner_a', now });
ok(!telegramFeatureEnabled(db, 2, 'new_orders') && telegramFeatureEnabled(db, 2, 'payouts'),
  'بعد التعديل والتحقق تتحدث الخصائص في قاعدة البيانات');
ok(telegramLinkForWorkspace(db, 2).chat_id === '111', 'التعديل لا يفقد الربط');
ok(normalizeTelegramFeatures(null).new_idle.enabled === true, 'الافتراضي خصائص مراقبة العمل مفعّلة');

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const wm = readFileSync(new URL('../src/work-monitor.js', import.meta.url), 'utf8');
ok(app.includes('id="telegram-link-btn"') && app.includes('تعديل تيليغرام')
  && !app.includes('telegram-test-btn') && !app.includes('telegram-webhook-btn'),
  'فقط زر ربط تيليغرام، وبعد الربط زر التعديل');
ok(app.includes('حفظ وربط') && app.includes('data-telegram-feature')
  && app.includes('telegram-copy-code-btn') && app.includes('تم الربط وتفعيل الخصائص'),
  'بوب أب الخصائص وحفظ وربط ونسخ الكود');
ok(server.includes('normalizeTelegramFeatures(body.features)')
  && server.includes('filterTelegramEventForFeatures(rawEvent,')
  && server.includes('telegramFeatureEnabled(mainDb, activeWorkspaceId, f)')
  && server.includes("new_order: 'new_orders'"),
  'الخادم يحفظ الخصائص ولا يرسل إلا المفعّلة');
ok(wm.includes("feature: 'new_idle'") && wm.includes("feature: 'other_statuses'"),
  'أحداث مراقبة العمل موسومة بخصائصها');
ok(server.includes('version: 420'), 'health v420');
console.log(`\n${n} فحصًا ناجحًا`);
