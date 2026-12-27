import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeTelegramFeatures, TELEGRAM_FEATURES } from '../src/telegram.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

// ترتيب رحلة الطلبية: قبل الشحن، بعد الشحن، أخبار عامة
ok(TELEGRAM_FEATURES.join(',') === [
  'new_idle', 'confirmed_unuploaded', 'deferred_confirmed', 'callback_due', 'other_statuses',
  'shipment_failed', 'shipment_stuck', 'shipment_no_update', 'shipment_out_for_delivery',
  'shipment_delivered', 'shipment_returned', 'shipment_progress',
  'new_orders', 'courier_notes', 'payouts', 'low_stock',
].join(','), '16 خاصية مرتبة بترتيب رحلة الطلبية، بلا تغيّر حالة طلبية (v390)');
ok(!TELEGRAM_FEATURES.includes('carrier_updates'), 'الخاصية العامة المكررة محذوفة');

// لا شروط زائدة بلا معنى، والشرط الوحيد رقم داخل الجملة
const f = normalizeTelegramFeatures({
  confirmed_unuploaded: { enabled: true, minutes: 30, minCount: 9 },
  shipment_failed: { enabled: true, minAttempts: 9 },
  shipment_delivered: { enabled: true, minAmount: 9 },
  new_orders: { enabled: true, minQuantity: 9 },
  payouts: { enabled: true, minAmount: 9 },
  shipment_stuck: { enabled: true, hours: 72, attempts: 5, modeAny: 0 },
});
ok(f.confirmed_unuploaded.minutes === 30 && !('minCount' in f.confirmed_unuploaded),
  'مؤكدة لم تُرفع: شرط الدقائق وحده');
ok(!('minAttempts' in f.shipment_failed) && !('minAmount' in f.shipment_delivered)
  && !('minQuantity' in f.new_orders) && !('minAmount' in f.payouts),
  'لا مبلغ/كمية/محاولات زائدة في الأخبار');
ok(f.shipment_stuck.hours === 72 && f.shipment_stuck.attempts === 5 && f.shipment_stuck.modeAny === 0,
  'شروط العالقة كما ضبطها صاحب البزنس');

// الواجهة: 3 مجموعات، جملة «نبّهني إذا»، اختيار واضح لا 1/0
ok(app.includes('١ · قبل الشحن') && app.includes('٢ · بعد الشحن') && app.includes('٣ · أخبار عامة'),
  'ثلاث مجموعات واضحة في البوب أب');
ok(app.includes('نبّهني إذا') && app.includes('الرقم داخل الجملة هو الشرط'),
  'كل خاصية جملة واحدة والرقم داخلها هو الشرط');
ok(app.includes('أي شرط يكفي') && app.includes('الشرطان معًا')
  && !app.includes('1 = أي شرط') && !app.includes('0 = أي'),
  'اختيار العالقة بكلمات واضحة لا أرقام مبهمة');
ok(!app.includes('معلومات شركة التوصيل الأخرى') && !app.includes('عند بلوغ العدد'),
  'التفاصيل غير المفهومة محذوفة من الواجهة');
ok(app.includes('data-telegram-row') && app.includes('el.disabled = !box.checked'),
  'الخاصية المطفأة باهتة وأرقامها معطلة');
ok(!server.includes('carrier_updates') && server.includes('version: 390'), 'الخادم بلا خاصية مكررة، v379');
console.log(`\n${n} فحصًا ناجحًا`);
