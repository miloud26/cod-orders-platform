// v315: صفحة الطلبيات بلا عنصر ملخص الفترة بسطريه، وفترتها ثابتة
// «الكل» لعرض جميع الطلبات المتاحة للعمل الآن.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const bundle = readFileSync(join(ROOT, 'public/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ' — ' + extra}`);
  if (!ok) failures++;
};

const start = app.indexOf('function buildWorkOrders(');
const end = app.indexOf('function bindWorkOrders(', start);
const section = app.slice(start, end);
check('عنصر الملخص مشروط بمنتج محدد فقط',
  section.includes("${scopedProduct ? `<div class=\"card dorvilo-orders-summary\"")
    && section.includes("const periodSummary = scopedProduct ? periodOrdersSummary("));
check('صفحة الطلبيات العامة بلا سطري الملخص',
  section.includes("periodSummary = scopedProduct")
    && !section.includes('const periodSummary = periodOrdersSummary(\n    scopedProduct'));
check('جدول الطلبيات كل الوقت بلا فلتر فترة',
  section.includes('const baseAll = state.orders.filter((o) => !o.hidden_from_table && !isCancelledExpired(o));')
    && section.includes("bubble('', L('الكل (كل الوقت)', 'All (all time)'), base.length"));
check('الحزمة المنشورة فيها شرط الحذف وكل الوقت',
  bundle.includes('الكل (كل الوقت)') && bundle.includes('dorvilo-orders-summary'));
check('health v365', server.includes('version: 409'));

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ طلبيات الكل v315 ناجح');
process.exit(failures ? 1 : 0);
