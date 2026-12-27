// تحديثات آخر 6 ساعات في حسابات العمال أيضًا (v330)
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n=0,bad=0; const check=(name,ok)=>{n++; if(!ok){bad++;console.error('FAIL',name)} else console.log('ok',name)};
check('الإسناد بالاسم للعامل والمدير', app.includes("if (!(isAdmin() || isConfirmation()) || !order?.id) return '';"));
check('حذف من الشركة للعامل في التتبع', app.includes("const deleteShipBtn = (x) => (admin || confirmationView)"));
check('إسناد shipments للعامل', app.includes("if (!(admin || confirmationView) || !orderId) return '';") && app.includes('${shipAssignHtml(x)}'));
check('اعلانات ودعم في الناف بار لكل الأدوار', app.includes('data-annonces-link') && app.includes('data-no-loading="1"'));
check('فوتر العامل باسمه وAlgeria', app.includes('workerFooter') && app.includes('Algeria · COMMERCIAL'));
check('الخادم: حذف الشركة للعامل على شحنته فقط', server.includes("path === '/api/delivery/shipment/delete'") && server.includes("هذه الشحنة ليست من عملك"));
check('الخادم: إعادة إسناد العامل لطلبيته فقط', server.includes('orderWritableByWorker(order, user.id)'));
check('الخادم: قائمة العمال ومعرف الإسناد للعامل', server.includes("['admin','confirmation'].includes(user.role)") && server.includes("for (const f of ['assignment_source'"));
check('شحنات يدوية مرتبطة تظهر للعامل', server.includes('ids.has(x.order_id)'));
console.log(`${n-bad}/${n} worker-parity-328`); process.exit(bad?1:0);
