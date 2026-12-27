// v382 (ميلود 2026-12-27): لا تُعرض تفاصيل خصائص التتبع في
// الإعدادات؛ البطاقة نظيفة فقط (عنوان وسطر وزر تعديل)، وعند
// التعديل تظهر بوب أب فيها كل المفاتيح والعتبات والحفظ.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };

// البطاقة في الإعدادات نظيفة: عنوان وسطر حالة وزر تعديل فقط،
// بلا مفاتيح ولا عتبات ولا نموذج معروض فيها.
const cardStart = app.indexOf('id="tracking-card"');
const card = app.slice(cardStart, app.indexOf('</div>` : \'\'}\n    </div>', cardStart));
check('بطاقة خصائص التتبع موجودة للمدير فقط',
  cardStart > 0 && app.slice(cardStart - 80, cardStart).includes('isAdmin()'));
check('البطاقة نظيفة: زر تعديل فقط بلا مفاتيح/عتبات/حفظ',
  card.includes('id="tracking-edit-btn"') && card.includes('تعديل خصائص التتبع')
  && !card.includes('data-tracking-toggle') && !card.includes('data-tracking-threshold')
  && !card.includes('حفظ خصائص التتبع') && !card.includes('<form'));
check('سطر حالة البطاقة يبين مفعّلة/معطّلة',
  card.includes('مراقبة التتبع مفعّلة') && card.includes('مراقبة التتبع معطّلة حاليًا'));

// الضغط على التعديل يفتح بوب أب فيها كل التفاصيل والحفظ.
const popupStart = app.indexOf("$('#tracking-edit-btn')?.addEventListener('click'");
const popup = app.slice(popupStart, app.indexOf("$('#telegram-link-btn')", popupStart));
check('زر التعديل يفتح بوب أب خصائص التتبع',
  popupStart > 0 && popup.includes('openModal(`<h2>📡 خصائص التتبع</h2>'));
check('البوب أب فيها كل المفاتيح الستة',
  ['enabled', 'bubbleAnimation', 'rowAnimation', 'priorityFirst', 'platformNotifications', 'notificationSound']
    .every((k) => popup.includes(`toggle('${k}'`)));
check('البوب أب فيها كل عتبات الوقت السبعة',
  ['newIdleMinutes', 'confirmedMinutes', 'deferredMinutes', 'otherHours', 'stuckHours', 'stuckAttempts', 'noUpdateHours']
    .every((k) => popup.includes(`num('${k}'`)));
check('البوب أب فيها إغلاق وحفظ، والحفظ يغلقها ويحدّث البطاقة',
  popup.includes('data-close-modal') && popup.includes('حفظ خصائص التتبع')
  && popup.includes("body: { tracking }") && popup.includes('closeModal()')
  && popup.includes("toast('حُفظت خصائص التتبع')"));
check('لا نموذج تتبع معروض خارج البوب أب',
  (app.match(/id="tracking-form"/g) || []).length === 1
  && app.indexOf('id="tracking-form"') > popupStart);

console.log(`${n - bad}/${n} tracking-clean-card-382`);
if (bad) process.exit(1);
