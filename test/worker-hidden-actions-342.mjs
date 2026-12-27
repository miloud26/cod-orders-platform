// v342: عامل التأكيد لا يرى تغيير الإسناد/التصدير/الدعم/حذف من
// الشركة/فلتر عمال التتبع، والخادم يمنعها عنه أيضًا.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('health v366', server.includes('version: 393'));
check('إسناد جدول الطلبات والتتبع للمدير فقط', app.includes("if (!isAdmin() || !order?.id) return ''")
  && app.includes('if (!admin || !orderId) return'));
check('زر التصدير للمدير فقط', app.includes('${isAdmin() ? `<button type="button" class="order-status-chip bulk-inline-btn export-selected-btn"'));
check('أيقونة الدعم للمدير فقط', app.includes('${isAdmin() ? `<button type="button" class="drovia-icon-btn" data-admin-panel="support"'));
check('حذف من الشركة للمدير فقط', app.includes('const deleteShipBtn = (x) => admin'));
check('فلتر عمال التتبع للمدير فقط', app.includes('const shipWorkerFilter = admin ?')
  && !app.includes('workerBubblesHtml(csBase,'));
check('الخادم يمنع العامل من التصدير والإسناد والحذف',
  server.includes("تصدير الطلبات غير متاح لعامل التأكيد")
  && server.includes('تغيير الإسناد للمدير فقط')
  && server.includes('حذف من الشركة للمدير فقط'));
console.log(`${n - bad}/${n} worker-hidden-actions-342`);
process.exit(bad ? 1 : 0);
