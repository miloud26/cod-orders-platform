import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHIPMENT_STATUS_AR, CARRIER_STATUS_TELEGRAM, carrierStatusEvent } from '../src/accuratess.js';
import { normalizeTelegramFeatures, TELEGRAM_FEATURES } from '../src/telegram.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');

// الإشعارات الحقيقية فقط (v392): بقية الحالات بصمت
const codes = Object.keys(SHIPMENT_STATUS_AR);
ok(codes.length === 19, '19 حالة موثقة عند شركة التوصيل');
ok(Object.keys(CARRIER_STATUS_TELEGRAM).sort().join(',') === 'DEX,DTR,PKD,PKH,RJCT,RTRN'
  && Object.values(CARRIER_STATUS_TELEGRAM).every((f) => TELEGRAM_FEATURES.includes(f)),
  'الحالات المشعِرة هي الحقيقية فقط');
ok(carrierStatusEvent('PKH').type === 'carrier_pkh'
  && carrierStatusEvent('PKD').type === 'carrier_pkd'
  && carrierStatusEvent('RJCT').type === 'carrier_problem'
  && carrierStatusEvent('DEX').type === 'carrier_problem',
  'تأجيل/تم الاستلام فرادى، ومرفوضة+تعذر مجموعة مشاكل');
ok(carrierStatusEvent('DTR').feature === 'shipment_delivered'
  && carrierStatusEvent('RTRN').feature === 'shipment_returned',
  'سُلّمت/تم إرجاعها بخصائصها');
ok(['PKR','PKM','RITS','PRP','PRPD','BMT','BMR','STD','OTD','HTR','RTS','RCV','OTR','XYZ']
  .every((c) => carrierStatusEvent(c) === null),
  'بقية الحالات والمجهولة لا تُشعِر أبدًا');
ok(normalizeTelegramFeatures(null).shipment_pickup_deferred.enabled === false
  && normalizeTelegramFeatures({ shipment_received: { enabled: true } })
    .shipment_received.enabled === true,
  'خصائص الحالات الحقيقية تُفعَّل وتُحفظ باختيار صاحب البزنس');
ok(app.includes("['shipment_pickup_deferred'") && !app.includes("['shipment_progress'"),
  'الخصائص الحقيقية ظاهرة في بوب أب تيليغرام والمحذوفة غائبة');

// المزامنة والويبهوك والإنشاء كلها تمر بنفس الربط
ok(server.includes('carrierStatusEvent(r.status.code')
  && server.includes('carrierStatusEvent(body.shipmentStatusCode)')
  && server.includes('carrierStatusEvent(statusCode'),
  'مزامنة الشركة والويبهوك وإنشاء الشحنة بنفس ربط الحالات');
ok(server.includes("carrier_problem: 'shipment_failed'"),
  'حدث المشاكل يصل تيليغرام بخاصيته');
ok(server.includes('whPrevCode !== body.shipmentStatusCode'),
  'تكرار نفس الحالة في الويبهوك لا يُشعِر ثانية');
ok(server.includes("->${ev.code}:${r.updatedAt"),
  'مفتاح المزامنة بالانتقال ووقت الشركة: الدورات تُشعِر كل مرة');
ok(server.includes('version: 392'), 'health v382');
console.log(`\n${n} فحصًا ناجحًا`);
