// تحديثات آخر 6 ساعات في حسابات العمال أيضًا (v330)
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n=0,bad=0; const check=(name,ok)=>{n++; if(!ok){bad++;console.error('FAIL',name)} else console.log('ok',name)};
check('الإسناد للمدير فقط لا العامل v342', app.includes("if (!isAdmin() || !order?.id) return ''"));
check('حذف من الشركة للمدير فقط v342', app.includes("const deleteShipBtn = (x) => admin"));
check('إسناد shipments للمدير فقط v342', app.includes("if (!admin || !orderId) return '';") && app.includes('${shipAssignHtml(x)}'));
check('اعلانات ودعم في الناف بار لكل الأدوار', app.includes('data-annonces-link') && app.includes('data-no-loading="1"'));
check('فوتر عام لكل الأدوار باسمه وAlgeria v360', app.includes('renderAppFooter') && !app.includes('workerFooter'));
check('الخادم: حذف الشركة للمدير فقط v342', server.includes("حذف من الشركة للمدير فقط"));
check('الخادم: إعادة الإسناد للمدير فقط v342', server.includes('تغيير الإسناد للمدير فقط'));
check('الخادم: قائمة العمال ومعرف الإسناد للعامل', server.includes("['admin','confirmation'].includes(user.role)") && server.includes("for (const f of ['assignment_source'"));
check('شحنات يدوية مرتبطة تظهر للعامل', server.includes('ids.has(x.order_id)'));
console.log(`${n-bad}/${n} worker-parity-328`); process.exit(bad?1:0);
