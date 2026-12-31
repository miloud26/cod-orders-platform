// v479 ميلود: زر «إضافة طلب» أمام زر «تحديث الآن» في ترويسة الصفحة،
// لا في شريط الحالات، ويظهر للمدير في صفحة الطلبيات فقط.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };
ok(html.indexOf('id="add-manual-order-btn"') > -1
  && html.indexOf('id="add-manual-order-btn"') < html.indexOf('id="orders-instant-refresh"'),
  'الزر أمام تحديث الآن في الترويسة');
ok((html.match(/id="add-manual-order-btn"/g) || []).length === 1
  && !app.includes('id="add-manual-order-btn"'), 'زر واحد فقط لا نسخة في شريط الحالات');
ok(app.includes('#add-manual-order-btn'), 'ربط الضغط بالبوب أب باقٍ');
ok(css.includes('.orders-add-manual'), 'تنسيق الزر موجود');
ok(/version: (479|4[8-9]\d|[5-9]\d\d)/.test(server), 'النسخة 479 فأعلى');
console.log(`add-order-top-479: ${n}/${n}`);
