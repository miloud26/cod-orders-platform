// v442 ميلود: معلومات عامل التأكيد في المكان الأوسع (خلية
// الزبون/المنتج وخلية المستلم/المنتج)، لا مضغوطة تحت الرقم/الإجراءات.
// الضغط عند المدير يفتح قائمة العمال في مكانها ويحفظ فورًا بلا تأكيد.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('معلومات كاملة: الاسم والمعرف واسم المستخدم والحالة',
  app.includes('korvexWorkerLabel') && app.includes('assigned_worker')
  && app.includes('عامل التأكيد:') && app.includes('korvex-worker-info-wide'));
check('قائمة كل العمال تنفتح في مكانها عند المدير',
  app.includes('class="assign-list" role="listbox"') && app.includes('اختر العامل')
  && app.includes('classList.toggle("is-open"'));
check('بلا بوب أب تأكيد وبلا select قديم',
  !app.includes('assign-sel') && !app.includes('assignSelectHtml'));
check('في خلية الزبون/المنتج الأوسع لا تحت الرقم',
  app.includes('work-customer-cell') && app.includes('${Ne(e, n)}</td>')
  && !app.includes('}</div>${Ne(e, n)}</div>'));
check('في التتبع في خلية المستلم/المنتج لا في الإجراءات',
  (app.match(/\$\{N\(e\)\}<\/td>/g) || []).length === 2
  && !app.includes('${N(e)}</div></td>'));
check('الاختيار يحفظ فورًا عبر نقطة الإسناد',
  app.includes('/assign`') && app.includes('workerId: i') && app.includes('is-current'));
check('إغلاق بالضغط خارجها وEscape',
  app.includes('closest(".assign-box")') && app.includes('"Escape"'));
check('تنسيق واسع لا مضغوط', css.includes('.korvex-worker-info-wide{width:100%')
  && css.includes('white-space:normal'));
console.log(`${n - bad}/${n} assign-wide-442`);
process.exit(bad ? 1 : 0);
