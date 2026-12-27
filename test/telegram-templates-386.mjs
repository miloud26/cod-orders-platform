// قوالب تيليغرام في أفضل شكل (ميلود 2026-12-27): عنوان عريض
// بأيقونة، فاصل، عدد عريض، بطاقة طلبية بهاتف/كود قابلين للنسخ،
// خطوة تالية، هروب HTML لمحتوى الزبون، وسقوط آمن لنص عادي.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { escTelegram, tgBold, formatTelegramMessage, telegramRefCard } from '../src/telegram.js';
import { orderRefLine } from '../src/work-monitor.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('✓', m); };

ok(escTelegram('<b>&"x"</b>') === '&lt;b&gt;&amp;"x"&lt;/b&gt;', 'محتوى الزبون يُهرَّب فلا يكسر HTML ولا يحقن وسومًا');
const card = telegramRefCard({ id: 899, phone: '0930711726', trackingCode: 'N7042096' });
ok(card.includes('<b>طلبية #899</b>') && card.includes('📞 الهاتف: <code>0930711726</code>')
  && card.includes('🚚 كود التتبع: <code>N7042096</code>'),
  'بطاقة الطلبية: معرف عريض وهاتف وكود تتبع داخل code يُنسخان بضغطة');
ok(!telegramRefCard({ id: 5, phone: '0912345678' }).includes('كود التتبع'),
  'قبل الشحن لا يُذكر كود تتبع غير متوفر');
ok(orderRefLine({ id: 7, phone: '0911111111', tracking_code: '' }).includes('<b>طلبية #7</b>'),
  'مرجع مراقبة العمل يستعمل نفس البطاقة');
const msg = formatTelegramMessage({ icon: '🚚', title: 'شحنات عالقة',
  summary: `يوجد ${tgBold(55)} شحنة`, lines: [card], hint: 'اتصل بالزبائن.' });
ok(msg.startsWith('🚚 <b>شحنات عالقة</b>\n━━') && msg.includes('يوجد <b>55</b> شحنة')
  && msg.endsWith('👉 اتصل بالزبائن.'), 'الرسالة: أيقونة وعنوان عريض وفاصل وعدد عريض وخطوة تالية');

const crm = readFileSync(new URL('../src/crm.js', import.meta.url), 'utf8');
ok(crm.includes("parse_mode:'HTML'") && crm.includes('link_preview_options')
  && /400&&\/parse\|entit\//.test(crm), 'الإرسال HTML بلا معاينة روابط، ورفض التنسيق يعيد نصًا عاديًا');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok((server.match(/formatTelegramMessage\(/g) || []).length >= 8
  && server.includes('<blockquote>') && server.includes("tgCode('/unlink')"),
  'كل قوالب الخادم موحدة: أحداث وملاحظة ساعي وردود بوت واختبار');
const wm = readFileSync(new URL('../src/work-monitor.js', import.meta.url), 'utf8');
ok((wm.match(/hint:/g) || []).length >= 7 && wm.includes('escTelegram(o.customer_name)'),
  'تنبيهات المجموعات بخطوة تالية واسم زبون مهرب');
console.log(`\n${n} فحصًا ناجحًا`);
