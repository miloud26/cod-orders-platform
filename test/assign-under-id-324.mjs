// الإسناد تحت معرف قاعدة البيانات: اسم العامل فقط عاديًا، وعند
// الضغط تنفتح في مكانها قائمة كل العمال بمساحة واسعة — بلا بوب أب
// وبلا تأكيد، الاختيار يحفظ فورًا.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('زر الاسم فقط للمدير والعامل', app.includes('const assignBoxHtml') && app.includes('if (!(isAdmin() || isConfirmation()) || !order?.id) return') && app.includes('class="assign-name') && app.includes('assign-name-text'));
check('قائمة كل العمال تنفتح في مكانها', app.includes('class="assign-list" role="listbox"') && app.includes('hidden><div class="assign-list-head"') && app.includes('اختر العامل') && app.includes("box.classList.toggle('is-open', !open)"));
check('بلا بوب أب تأكيد وبلا select قديم', !app.includes('تغيير إسناد الطلبية #${id} إلى ${name}؟') && !app.includes('assign-sel') && !app.includes('assignSelectHtml'));
check('تحت المعرف في جدول الطلبات', app.includes('class="dorvilo-sel-wrap"') && app.includes('</div>${assignBoxHtml(o, en)}</div>'));
check('ليس في خلية الإجراءات', !app.includes('${assignBoxHtml(o, en)}\n    </div>`'));
check('في الطلبات والتتبع تحت زري حذف وتتبع', (app.match(/تتبع<\/span><span class="track-btn-arrow" aria-hidden="true">↗<\/span><\/a>` : ''\}\$\{shipAssignHtml\(x\)\}<\/div><\/td>/g) || []).length === 2
  && app.includes("${shipAssignHtml(x)}\n    </article>`")
  && !app.includes('${shipAssignHtml(x)}</td>'));
check('الاختيار يحفظ فورًا عبر نقطة الإسناد', app.includes('api(`/api/orders/${id}/assign`') && app.includes('body: { workerId }') && app.includes('is-current'));
check('إغلاق بالضغط خارجها وEscape', app.includes("if (!e.target.closest('.assign-box')) closeAll()") && app.includes("e.key === 'Escape'"));
check('الاسم فقط في الطلبات وحبة في التتبع v337', css.includes('.assign-box{width:auto;min-width:0;text-align:center}') && css.includes('.assign-opt{width:100%;min-height:42px') && css.includes('.ship-actions .assign-box{flex-basis:100%') && css.includes('.assign-name{display:inline-flex;align-items:center;padding:2px 0;border:0;border-radius:0;background:transparent;box-shadow:none') && !css.includes('.assign-chev') && !app.includes('assign-chev') && !css.includes('.assign-sel'));
console.log(`${n - bad}/${n} assign-under-id-324`);
process.exit(bad ? 1 : 0);
