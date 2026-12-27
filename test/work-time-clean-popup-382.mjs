// ميلود 2026-12-27: خصائص المنطقة الزمنية مثل خصائص التتبع —
// البطاقة نظيفة (ملخص وزر تعديل فقط)، وكل الحقول في بوب أب عند
// التعديل، لا معروضة في البطاقة.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); console.log('✓', msg); n++; };

const cardStart = app.indexOf('id="work-monitor-card"');
const cardEnd = app.indexOf('id="telegram-card"', cardStart);
ok(cardStart >= 0 && cardEnd > cardStart, 'بطاقة وقت العمل والمنطقة الزمنية موجودة');
const card = app.slice(cardStart, cardEnd);
ok(app.slice(Math.max(0, cardStart - 80), cardStart).includes('isAdmin()'),
  'البطاقة للمدير فقط');
ok(card.includes('وقت العمل والمنطقة الزمنية')
  && card.includes('work-monitor-edit-btn')
  && card.includes('تعديل وقت العمل والمنطقة الزمنية'),
  'البطاقة فيها العنوان وزر التعديل');
ok(card.includes("state.settings.workMonitor?.start")
  && card.includes("state.settings.workMonitor?.end")
  && card.includes("state.settings.workMonitor?.timezone"),
  'البطاقة تعرض ملخص الساعات والمنطقة الحالية فقط');
ok(!card.includes('<form') && !card.includes('<input') && !card.includes('<select')
  && !card.includes('work-monitor-start') && !card.includes('work-monitor-timezone')
  && !card.includes('حفظ وقت العمل'),
  'لا حقول ولا قائمة مناطق ولا حفظ داخل البطاقة النظيفة');

const handlerStart = app.indexOf("$('#work-monitor-edit-btn')?.addEventListener('click'");
const handlerEnd = app.indexOf("$('#tracking-form')", handlerStart);
ok(handlerStart >= 0 && handlerEnd > handlerStart, 'زر التعديل مربوط بمعالج فتح البوب أب');
const popup = app.slice(handlerStart, handlerEnd);
ok(popup.includes('openModal(`<h2>🕘 وقت العمل والمنطقة الزمنية</h2>')
  && popup.includes('<form id="work-monitor-form">'),
  'الضغط على التعديل يفتح بوب أب فيه النموذج');
ok(popup.includes('id="work-monitor-start"')
  && popup.includes('id="work-monitor-end"')
  && popup.includes('id="work-monitor-timezone"')
  && popup.includes('workTimezoneOptionsHtml(state.settings.workMonitor?.timezone'),
  'بداية العمل ونهايته والمنطقة الزمنية المجمّعة داخل البوب أب');
ok(popup.includes('data-close-modal') && popup.includes('حفظ وقت العمل')
  && popup.includes("api('/api/settings', { method: 'PUT', body: { workMonitor } })")
  && popup.includes('closeModal()'),
  'البوب أب فيه إلغاء وحفظ عبر إعدادات الخادم ثم يُغلق');
ok((app.match(/id="work-monitor-form"/g) || []).length === 1
  && (app.match(/id="work-monitor-timezone"/g) || []).length === 1,
  'نموذج وقائمة منطقة واحدة فقط، في البوب أب لا مكررة في البطاقة');

console.log(`\n${n} فحصًا ناجحًا`);
