// إعادة الإسناد في تاب shipments بالاسم فقط بلا مربع ولا زر واضح،
// حتى للشحنات بلا مرجع ORD (رفع يدوي عند الشركة).
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('الخادم يربط شحنة الشركة بطلبيتها', server.includes('attachShipmentOrderLink') && server.includes('byCode.get(x.code)') && server.includes('assigned_to_id: order.assigned_to_id'));
check('ربط هاتف+منتج وحيد فقط', server.includes('cands.length === 1') && server.includes('normalizePhone(x.recipient_mobile)'));
check('shipments يستعمل order_id قبل المرجع', app.includes('const orderId = Number(x.order_id || (m ? m[1] : 0))') && app.includes('shipAssignHtml(x)'));
check('الاسم فقط بلا مربع ولا زر واضح', css.includes('.assign-name{display:inline-flex;align-items:center;padding:2px 0;border:0;border-radius:0;background:transparent;box-shadow:none') && !app.includes('assign-chev') && !css.includes('border-radius:999px;font-size:12.5px'));
console.log(`${n - bad}/${n} assign-shipments-327`);
process.exit(bad ? 1 : 0);
