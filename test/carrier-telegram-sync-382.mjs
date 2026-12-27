import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHIPMENT_STATUS_AR, CARRIER_STATUS_TELEGRAM, carrierStatusEvent } from '../src/accuratess.js';
import { normalizeTelegramFeatures, TELEGRAM_FEATURES } from '../src/telegram.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');

// كل حالات Accuratess الموثقة الـ19 مربوطة بخاصية تيليغرام موجودة
const codes = Object.keys(SHIPMENT_STATUS_AR);
ok(codes.length === 19, '19 حالة موثقة عند شركة التوصيل');
ok(codes.every((c) => CARRIER_STATUS_TELEGRAM[c]
  && TELEGRAM_FEATURES.includes(CARRIER_STATUS_TELEGRAM[c])),
  'كل حالة مربوطة بخاصية تيليغرام حقيقية، لا حالة تضيع');
ok(carrierStatusEvent('PKR').feature === 'shipment_progress'
  && carrierStatusEvent('RJCT').feature === 'shipment_progress'
  && carrierStatusEvent('BMR').feature === 'shipment_progress',
  'طلب شحن/مرفوضة/وصلت الفرع ضمن خاصية تغيّر حالة الشحنة');
ok(carrierStatusEvent('HTR').feature === 'shipment_failed'
  && carrierStatusEvent('DEX').feature === 'shipment_failed',
  'تعذر التسليم وانتظار إعادة التوصيل خاصية واحدة');
ok(carrierStatusEvent('OTD').feature === 'shipment_out_for_delivery'
  && carrierStatusEvent('DTR').feature === 'shipment_delivered'
  && carrierStatusEvent('RTRN').feature === 'shipment_returned',
  'خرجت/سُلّمت/رجعت بخصائصها');
ok(carrierStatusEvent('XYZ').feature === 'shipment_progress',
  'حالة جديدة غير معروفة لا تضيع: تصل بخاصية تغيّر الحالة');

// الخاصية قابلة للتفعيل والحفظ كغيرها، ومطفأة افتراضيًا ضد الإزعاج
ok(normalizeTelegramFeatures(null).shipment_progress.enabled === false
  && normalizeTelegramFeatures({ shipment_progress: { enabled: true } })
    .shipment_progress.enabled === true,
  'خاصية تغيّر حالة الشحنة تُفعَّل وتُحفظ باختيار صاحب البزنس');
ok(app.includes("['shipment_progress'"), 'الخاصية ظاهرة في بوب أب تيليغرام');

// المزامنة والويبهوك والإنشاء كلها تمر بنفس الربط
ok(server.includes('carrierStatusEvent(r.status.code')
  && server.includes('carrierStatusEvent(body.shipmentStatusCode)')
  && server.includes('carrierStatusEvent(statusCode'),
  'مزامنة الشركة والويبهوك وإنشاء الشحنة بنفس ربط الحالات');
ok(server.includes("carrier_progress: 'shipment_progress'"),
  'حدث التقدم يصل تيليغرام بخاصيته');
ok(server.includes('whPrevCode !== body.shipmentStatusCode'),
  'تكرار نفس الحالة في الويبهوك لا يُشعِر ثانية');
ok(server.includes("->${ev.code}:${r.updatedAt"),
  'مفتاح المزامنة بالانتقال ووقت الشركة: الدورات تُشعِر كل مرة');
ok(server.includes('version: 383'), 'health v382');
console.log(`\n${n} فحصًا ناجحًا`);
