// الدعم: بوب أب فقط، بلا سبين لودينغ وبلا تحديث عند الفتح/الإغلاق.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('زر الدعم مستثنى من اللودينغ', app.includes('data-admin-panel="support" data-no-loading="1"'));
check('لا سبينر لودينغ عام على الأزرار أصلًا (v344)', !app.includes("classList.add('loading')"));
check('بوب أب الدعم بلا تحديث عند الإغلاق', app.includes("'support-modal', { noRefreshOnClose: true }"));
check('إغلاق المودال يحترم منع التحديث', app.includes('if (pendingSilentRefresh && !modalNoRefreshOnClose)'));
console.log(`${n - bad}/${n} support-popup-no-loading`);
process.exit(bad ? 1 : 0);
