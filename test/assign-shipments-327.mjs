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
check('shipments يستعمل order_id قبل المرجع ومعلومات العامل واسعة v441', app.includes('Number(e.order_id || (t ? t[1] : 0))') && app.includes('assigned_worker: e.assigned_worker') && app.includes('korvex-worker-info-wide'));
check('الاسم حبة بنفس طريقة الأزرار v337', css.includes('.ship-actions .assign-name,.ship-card .assign-name{justify-content:center') && css.includes('border-radius:999px;background:#EA580C') && !app.includes('assign-chev'));
console.log(`${n - bad}/${n} assign-shipments-327`);
process.exit(bad ? 1 : 0);
