// إعادة الإسناد: قائمة موظفين في جدول الطلبات وفي التتبع،
// للمدير فقط، بتأكيد قبل الحفظ عبر نقطة الإسناد في الخادم.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('قائمة إسناد للمدير والعامل بالمسند الحالي', app.includes('const assignBoxHtml') && app.includes('if (!(isAdmin() || isConfirmation()) || !order?.id) return') && app.includes('assign-name-text'));
check('في جدول الطلبات وبطاقاته تحت المعرف', app.includes('${assignBoxHtml(o, en)}'));
check('في التتبع من مرجع ORD تحت زري حذف وتتبع', app.includes('const shipAssignHtml') && app.includes("${shipAssignHtml(x)}</div></td>") && app.includes('shipAssignHtml(x)'));
check('بلا بوب أب تأكيد، الاختيار يحفظ فورًا', !app.includes('تغيير إسناد الطلبية #${id} إلى ${name}؟') && app.includes('اختر العامل'));
check('حفظ فعلي عبر نقطة الإسناد', app.includes('api(`/api/orders/${id}/assign`') && app.includes('body: { workerId }'));
check('ربط القوائم في الجدولين', (app.match(/bindAssignBoxes\(/g) || []).length >= 3);
check('الخادم: إسناد مقيد وعامل نشط وحدث إسناد', server.includes('orderWritableByWorker(order, user.id)') && server.includes("role='confirmation' AND active=1") && server.includes("type: 'assignment'"));
check('تنسيق القائمة الواسعة', css.includes('.assign-list{') && css.includes('.assign-opt{'));
console.log(`${n - bad}/${n} reassign-322`);
process.exit(bad ? 1 : 0);
