import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const db = readFileSync(join(ROOT, 'src/db.js'), 'utf8');
const start = app.indexOf('async function renderMembers()');
const end = app.indexOf('// خانة «نشط» تتحدث لايف', start);
assert.ok(start >= 0 && end > start, 'renderMembers segment exists');
const seg = app.slice(start, end);

let checks = 0;
const check = (name, ok) => { assert.ok(ok, name); checks += 1; };

check('المديرون وعمال التأكيد منفصلون بأسماء أدوار فقط بلا دفتر',
  seg.includes("title: 'المديرون'") && seg.includes("title: 'عمال التأكيد'")
  && !seg.includes('دفتر') && !seg.includes('دفاتر'));
check('فهرس الدفاتر صار كل الأعضاء',
  seg.includes('كل الأعضاء:') && !seg.includes('فهرس الدفاتر'));
check('بطاقة هادئة بلا لوحة ألوان ولا تدرج ولا كعب ملون',
  !seg.includes('memberPalette') && !seg.includes('--member-accent')
  && !css.includes('border-inline-start:9px')
  && !css.includes('.member-notebook-cover::before')
  && css.includes('.member-notebook{position:relative;scroll-margin-top:112px;border:1px'));
check('اسم العضو واضح مع الكود واسم المستخدم والدور فقط',
  seg.includes('<h4>${esc(personDisplayName(u))}')
  && seg.includes('@${esc(u.username')
  && seg.includes('member-notebook-tab">${esc(roleLabel)}'));
check('المدير الأصلي بلا تغيير دور ولا حذف ولا إيقاف في الواجهة',
  seg.includes("const originalAdmin = (u.original_role || u.role) === 'admin'")
  && seg.includes('member-role-static')
  && seg.includes('isSelf || originalAdmin'));
check('العامل المصعّد مديرًا يبقى له مبدّل الدور',
  seg.includes('class="role-sel"') && seg.includes('originalAdmin ?'));
check('الخادم يمنع تغيير دور المدير الأصلي وإزالته وإيقافه',
  server.includes("لا يمكن تغيير دور مدير أصلي")
  && server.includes("لا يمكن إزالة مدير أصلي")
  && server.includes("لا يمكن إيقاف مدير أصلي")
  && server.includes('targetOriginalAdmin'));
check('الدور الأصلي يُختم عند الإنشاء ويُرحَّل للقديم',
  db.includes('original_role') && server.includes('original_role, active'));
check('أدوات العامل باقية داخل بطاقته',
  seg.includes('class="prod-dropdown') && seg.includes('class="daily-cap"')
  && seg.includes('worker-details') && seg.includes('toggle-user')
  && seg.includes('pass-user') && seg.includes('del-user'));

check('ستايل التاب كامل: إضافة وبطاقات وحقول وقائمة منتجات وأزرار متناسقة',
  css.includes('.dorvilo-members{display:grid')
  && css.includes('.member-add-grid{display:grid')
  && css.includes('.member-cards{display:grid')
  && css.includes('.member-work-grid{display:grid')
  && css.includes('.prod-dropdown-menu{position:absolute')
  && css.includes('.member-actions{display:flex;flex-wrap:wrap')
  && css.includes('.member-notebook-cover{margin:-18px -18px 14px'));
console.log(`members-notebooks: ${checks} checks passed`);
