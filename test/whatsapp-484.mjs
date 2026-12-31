// v484 ميلود: واتساب الزبائن خمسة أحداث بقوالب معتمدة، إعدادات لكل
// حدث، سجل إرسال ومنع تكرار، وبلا توكن/رقم لا إرسال.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { WHATSAPP_EVENTS, normalizeWhatsAppPhone, whatsappEventForCarrierStatus,
  whatsappConfig, saveWhatsAppConfig, queueWhatsAppEvent, recentWhatsAppMessages } from '../src/whatsapp.js';

let n = 0;
const ok = (c, m) => { n++; if (!c) throw new Error(m); };

ok(WHATSAPP_EVENTS.length === 5, 'خمسة أحداث');
ok(normalizeWhatsAppPhone('0912345678') === '218912345678', 'ليبيا 09');
ok(normalizeWhatsAppPhone('+218 91 234 5678') === '218912345678', 'ليبيا دولي');
ok(normalizeWhatsAppPhone('0551234567') === '213551234567', 'الجزائر 05');
ok(normalizeWhatsAppPhone('123') === '', 'رقم قصير مرفوض');
ok(whatsappEventForCarrierStatus('BMR') === 'out_for_delivery', 'وصول الفرع');
ok(whatsappEventForCarrierStatus('OTD') === 'out_for_delivery', 'خارجة للتوصيل');
ok(whatsappEventForCarrierStatus('DEX') === 'delivery_failed', 'تعذر التسليم');
ok(whatsappEventForCarrierStatus('DTR') === 'delivered', 'تم التسليم');
ok(whatsappEventForCarrierStatus('PKD') === null, 'الاستلام لا رسالة زبون');

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT)');
const getSetting = (d, k, f = '') => d.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? f;
const setSetting = (d, k, v) => d.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
const nowIso = () => new Date().toISOString();

let config = whatsappConfig(getSetting, db, {});
ok(Object.values(config.events).every(Boolean), 'الأحداث مفعلة افتراضيًا');
let r = await queueWhatsAppEvent(db, config, { event: 'order_received', orderId: 7,
  phone: '0912345678', params: ['أحمد', 'منتج', '#7', '100 د.ل'],
  dedupeKey: 'order_received:7', nowIso });
ok(r.status === 'not_configured', 'بلا إعدادات لا إرسال');
ok(recentWhatsAppMessages(db)[0].error.includes('توكن'), 'سبب عدم الإرسال مسجل');

saveWhatsAppConfig(setSetting, db, { token: 'test-token', phoneNumberId: '123456789',
  language: 'ar', countryCode: '218',
  events: { delivered: false }, templates: { order_received: 'korvex_order_received' } },
  { encryptToken: (t) => 'enc:' + t });
ok(getSetting(db, 'whatsappTokenEnc') === 'enc:test-token', 'التوكن يخزن مشفرًا');
config = whatsappConfig(getSetting, db, { token: 'test-token' });
ok(config.events.delivered === false && config.events.order_received === true, 'تفعيل كل حدث وحده');

let calls = 0; let payload = null; let auth = '';
const fakeFetch = async (url, opts) => {
  calls++; payload = JSON.parse(opts.body); auth = opts.headers.Authorization;
  return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.1' }] }) };
};
r = await queueWhatsAppEvent(db, config, { event: 'order_received', orderId: 7,
  phone: '0912345678', params: ['أحمد', 'منتج', '#7', '100 د.ل'],
  dedupeKey: 'order_received:7', nowIso }, fakeFetch);
ok(r.status === 'sent' && calls === 1, 'بعد الإعدادات يُرسل نفس الحدث المسجل');
ok(payload.to === '218912345678' && payload.type === 'template'
  && payload.template.name === 'korvex_order_received'
  && payload.template.components[0].parameters.length === 4, 'حمولة القالب صحيحة');
ok(auth === 'Bearer test-token', 'التوكن في الترويسة فقط');
r = await queueWhatsAppEvent(db, config, { event: 'order_received', orderId: 7,
  phone: '0912345678', params: [], dedupeKey: 'order_received:7', nowIso }, fakeFetch);
ok(r.status === 'duplicate' && calls === 1, 'منع التكرار');
r = await queueWhatsAppEvent(db, config, { event: 'delivered', orderId: 7,
  phone: '0912345678', params: [], dedupeKey: 'delivered:N1', nowIso }, fakeFetch);
ok(r.status === 'disabled' && calls === 1, 'الحدث المعطل لا يُرسل');

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(/version: 485/.test(server), 'النسخة 485');
for (const hook of ["queueCustomerWhatsApp('order_received'", "queueCustomerWhatsApp('order_uploaded'",
  'whatsappEventForCarrierStatus(r.status.code)', 'whatsappEventForCarrierStatus(body.shipmentStatusCode)',
  'whatsappEventForCarrierStatus(statusCode)', "'/api/apps/whatsapp'"])
  ok(server.includes(hook), 'خطاف موجود: ' + hook);
const front = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
ok(front.includes('whatsapp-form') && front.includes('واتساب الزبائن'), 'بطاقة واتساب في الواجهة المخدومة');
ok(server.includes('listMetaConnections(db).find') && server.includes('decryptSecret(APP_SECRET, metaConn.token_enc)'), 'نفس توكن تطبيق إطلاق الإعلانات المخزن');
ok(!front.includes('wa-token'), 'لا حقل توكن واتساب منفصل');
console.log(`whatsapp-484: ${n}/${n}`);
