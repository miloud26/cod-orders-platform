// v487 ميلود: واتساب الزبائن ثلاث رسائل فقط، كل واحدة مرة واحدة:
// دخول الطلب، وصول الشحنة لمدينته، وعدم القدرة على التواصل هاتفيًا.
// لا رفع ولا تعذر تسليم ولا تسليم، وبلا توكن/رقم لا إرسال.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { WHATSAPP_EVENTS, WHATSAPP_SENDER, whatsappTemplateParams, normalizeWhatsAppPhone, whatsappEventForCarrierStatus, whatsappEventForOrderStatus,
  whatsappConfig, publicWhatsAppConfig, saveWhatsAppConfig, queueWhatsAppEvent, recentWhatsAppMessages } from '../src/whatsapp.js';

let n = 0;
const ok = (c, m) => { n++; if (!c) throw new Error(m); };

ok(WHATSAPP_EVENTS.length === 3, 'ثلاثة أحداث فقط');
ok(WHATSAPP_EVENTS.map(e => e.id).join(',') === 'order_received,arrived_city,contact_unreachable', 'الأحداث الثلاثة حرفيًا');
ok(normalizeWhatsAppPhone('0912345678') === '218912345678', 'ليبيا 09');
ok(normalizeWhatsAppPhone('+218 91 234 5678') === '218912345678', 'ليبيا دولي');
ok(normalizeWhatsAppPhone('0551234567') === '213551234567', 'الجزائر 05');
ok(normalizeWhatsAppPhone('123') === '', 'رقم قصير مرفوض');
ok(whatsappEventForCarrierStatus('BMR') === 'arrived_city', 'وصول مدينته');
ok(whatsappEventForCarrierStatus('OTD') === 'arrived_city', 'نفس رسالة الوصول لا ثانية');
ok(whatsappEventForCarrierStatus('DEX') === null, 'تعذر التسليم لا رسالة');
ok(whatsappEventForCarrierStatus('DEX', 'تعذر الاتصال بالزبون') === 'contact_unreachable', 'عامل التوصيل سجل تعذر الاتصال');
ok(WHATSAPP_SENDER.number === '+213557614826' && WHATSAPP_SENDER.phoneNumberId === '1065386499987519' && WHATSAPP_SENDER.messagingAccountId === '26629613713375099', 'رقم Oranos المسجل');
ok(WHATSAPP_EVENTS[0].body === 'لقد تم آستلام طلبيتك \nالاسم:{{1}}\nالمنتج:{{2}}\nالسعر الكلي ( مضمن مصاريف الشحن ) :{{3}}\n\nستم التوصل معك عبر رقم هاتفكم يرجى الرد لتاكيد طلبيتكم', 'قالب الدخول حرفيًا');
ok(WHATSAPP_EVENTS[1].body === 'طلبيتك الان في مدينتك \nالاسم:{{1}}\nالمنتج:{{2}}\n\nسيتم التواصل معك من طرف عامل التوصيل في اقل من 3 ساعات ليسلمك طلبيتك', 'قالب المدينة حرفيًا');
ok(WHATSAPP_EVENTS[2].body === 'لقد  تعدر التواصل معك لاستلام طلبيتك\nالاسم:{{1}}\nالمنتج:{{2}}\n\nسيتم اعادة الاتصال بك قريبا ليتم تسليم طلبيتك', 'قالب التواصل حرفيًا');
ok(whatsappTemplateParams('order_received',{name:'أ',product:'ب',total:'100 د.ل'}).length===3, 'دخول الطلب 3 متغيرات');
ok(whatsappTemplateParams('arrived_city',{name:'أ',product:'ب'}).length===2, 'المدينة متغيران');
ok(whatsappTemplateParams('contact_unreachable',{name:'أ',product:'ب'}).length===2, 'التواصل متغيران');
ok(whatsappEventForCarrierStatus('DTR') === null, 'التسليم لا رسالة');
for (const st of ['لم يتم الرد','مغلق','خارج التغطية','خارج الخدمة'])
  ok(whatsappEventForOrderStatus(st) === 'contact_unreachable', 'عدم تواصل: ' + st);
ok(whatsappEventForOrderStatus('مؤكدة') === null, 'المؤكدة لا رسالة تواصل');
ok(whatsappEventForCarrierStatus('PKD') === null, 'الاستلام لا رسالة زبون');

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT)');
const getSetting = (d, k, f = '') => d.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? f;
const setSetting = (d, k, v) => d.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
const nowIso = () => new Date().toISOString();

let config = whatsappConfig(getSetting, db, {});
ok(Object.values(config.events).every(Boolean), 'الأحداث مفعلة افتراضيًا');
let r = await queueWhatsAppEvent(db, config, { event: 'order_received', orderId: 7,
  phone: '0912345678', params: whatsappTemplateParams('order_received',{name:'أحمد',product:'منتج',total:'100 د.ل'}),
  dedupeKey: 'order_received:7', nowIso });
ok(r.status === 'not_configured', 'بلا إعدادات لا إرسال');
ok(recentWhatsAppMessages(db)[0].error.includes('توكن'), 'سبب عدم الإرسال مسجل');

saveWhatsAppConfig(setSetting, db, { token: 'test-token', phoneNumberId: '123456789',
  language: 'ar', countryCode: '218',
  events: { contact_unreachable: false }, templates: { order_received: 'korvex_order_received' } },
  { encryptToken: (t) => 'enc:' + t });
ok(getSetting(db, 'whatsappTokenEnc') === 'enc:test-token', 'التوكن يخزن مشفرًا');
config = whatsappConfig(getSetting, db, { token: 'test-token' });
ok(config.events.contact_unreachable === false && config.events.order_received === true, 'تفعيل كل حدث وحده');

let calls = 0; let payload = null; let auth = '';
const fakeFetch = async (url, opts) => {
  calls++; payload = JSON.parse(opts.body); auth = opts.headers.Authorization;
  return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.1' }] }) };
};
r = await queueWhatsAppEvent(db, config, { event: 'order_received', orderId: 7,
  phone: '0912345678', params: whatsappTemplateParams('order_received',{name:'أحمد',product:'منتج',total:'100 د.ل'}),
  dedupeKey: 'order_received:7', nowIso }, fakeFetch);
ok(r.status === 'sent' && calls === 1, 'بعد الإعدادات يُرسل نفس الحدث المسجل');
ok(payload.to === '218912345678' && payload.type === 'template'
  && payload.template.name === 'korvex_order_received'
  && payload.template.components[0].parameters.length === 3, 'حمولة القالب صحيحة');
ok(auth === 'Bearer test-token', 'التوكن في الترويسة فقط');
r = await queueWhatsAppEvent(db, config, { event: 'order_received', orderId: 7,
  phone: '0912345678', params: [], dedupeKey: 'order_received:7', nowIso }, fakeFetch);
ok(r.status === 'duplicate' && calls === 1, 'منع التكرار');
r = await queueWhatsAppEvent(db, config, { event: 'contact_unreachable', orderId: 7,
  phone: '0912345678', params: [], dedupeKey: 'contact_unreachable:7', nowIso }, fakeFetch);
ok(r.status === 'disabled' && calls === 1, 'الحدث المعطل لا يُرسل');
config = whatsappConfig(getSetting, db, { token: 'test-token' });
saveWhatsAppConfig(setSetting, db, { phoneNumberId: WHATSAPP_SENDER.phoneNumberId, language: 'ar', countryCode: '218', events: {}, templates: {} }, { encryptToken: (t) => 'enc:' + t });
config = whatsappConfig(getSetting, db, { token: 'test-token', envPhoneNumberId: WHATSAPP_SENDER.phoneNumberId });
ok(publicWhatsAppConfig(config).senderNumber === '+213557614826', 'الواجهة تعرف رقم الإرسال');
for (let i = 0; i < 20; i++) {
  r = await queueWhatsAppEvent(db, config, { event: 'contact_unreachable', orderId: 7,
    phone: '0912345678', params: whatsappTemplateParams('contact_unreachable',{name:'أحمد',product:'منتج'}),
    dedupeKey: 'contact_unreachable:shipment-' + i, nowIso }, fakeFetch);
}
ok(calls === 2 && r.status === 'duplicate', 'تعذر الاتصال 20 مرة = رسالة واحدة فقط');
for (const gone of ['order_uploaded','delivery_failed','delivered']) {
  r = await queueWhatsAppEvent(db, config, { event: gone, orderId: 7,
    phone: '0912345678', params: [], dedupeKey: gone + ':7', nowIso }, fakeFetch);
  ok(r.status === 'unknown_event' && calls === 2, 'حدث محذوف لا يُرسل: ' + gone);
}

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(/version: 487/.test(server), 'النسخة 487');
for (const hook of ["queueCustomerWhatsApp('order_received'",
  "queueCustomerWhatsApp('contact_unreachable'",
  'whatsappEventForCarrierStatus(r.status.code,', 'whatsappEventForCarrierStatus(body.shipmentStatusCode,',
  'whatsappEventForCarrierStatus(statusCode,', "'/api/apps/whatsapp'"])
  ok(server.includes(hook), 'خطاف موجود: ' + hook);
ok(!server.includes("queueCustomerWhatsApp('order_uploaded'"), 'لا خطاف رفع');
ok(!server.includes('delivery_failed:'), 'لا مفتاح تعذر تسليم يتكرر');
const front = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
ok(front.includes('whatsapp-form') && front.includes('واتساب الزبائن'), 'بطاقة واتساب في الواجهة المخدومة');
ok(server.includes('listMetaConnections(db).find') && server.includes('decryptSecret(APP_SECRET, metaConn.token_enc)'), 'نفس توكن تطبيق إطلاق الإعلانات المخزن');
ok(!front.includes('wa-token'), 'لا حقل توكن واتساب منفصل');
ok(front.includes('السعر الكلي شامل الشحن') && front.includes('20 مرة'), 'الواجهة تشرح القوالب ومنع التكرار');
console.log(`whatsapp-484: ${n}/${n}`);
