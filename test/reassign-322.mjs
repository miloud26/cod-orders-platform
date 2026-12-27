// إعادة الإسناد: قائمة موظفين في جدول الطلبات وفي التتبع،
// للمدير فقط، بتأكيد قبل الحفظ عبر نقطة الإسناد في الخادم.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('قائمة إسناد للمدير فقط بالمسند الحالي', app.includes('const assignSelectHtml') && app.includes('if (!isAdmin() || !order?.id) return') && app.includes('المسند إليه'));
check('في جدول الطلبات وبطاقاته', app.includes('${assignSelectHtml(o, en)}'));
check('في التتبع من مرجع ORD', app.includes('const shipAssignHtml') && app.includes('${shipAssignHtml(x)}${deleteShipBtn(x)}') && app.includes('adminCard ? shipAssignHtml(x)'));
check('تأكيد قبل التغيير وإرجاع عند الإلغاء', app.includes('تغيير إسناد الطلبية #${id} إلى ${name}؟') && app.includes('el.value = prev; return;'));
check('حفظ فعلي عبر نقطة الإسناد', app.includes('api(`/api/orders/${id}/assign`') && app.includes('body: { workerId }'));
check('ربط القوائم في الجدولين', (app.match(/bindAssignSelects\(/g) || []).length >= 3);
check('الخادم: مدير فقط وعامل نشط وحدث إسناد', server.includes("if (!need('admin')) return;") && server.includes("role='confirmation' AND active=1") && server.includes("type: 'assignment'"));
check('تنسيق القائمة', css.includes('.assign-sel{') && css.includes('.ship-actions .assign-wrap'));
console.log(`${n - bad}/${n} reassign-322`);
process.exit(bad ? 1 : 0);
