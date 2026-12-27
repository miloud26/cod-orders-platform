// v337: اسم العامل (Sara) في التتبع بنفس طريقة الأزرار: حبة
// برتقالية KORVEX بنفس مقاس زري حذف من الشركة وتتبع، والضغط
// عليها يفتح قائمة العمال كما كان. في جدول الطلبات يبقى الاسم فقط.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const pub = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('health v365', server.includes('version: 391'));
check('حبة برتقالية بنفس مقاس الأزرار', css.includes('.ship-actions .assign-name,.ship-card .assign-name{justify-content:center;gap:6px;min-width:118px;min-height:34px;padding:6px 14px;border:1px solid #C2410C;border-radius:999px;background:#EA580C;color:#fff;font-size:12.5px;font-weight:900'));
check('نفس مقاس زر الحذف والتتبع', css.includes('.delete-ship-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:6px 14px') && css.includes('.track-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:6px 14px'));
check('hover وفتح القائمة وبلا إسناد', css.includes('.ship-actions .assign-name:hover') && css.includes('.ship-actions .assign-box.is-open .assign-name') && css.includes('.ship-actions .assign-name.is-empty'));
check('كارد الهاتف 40px كالأزرار', css.includes('.ship-card .assign-name{min-height:40px;padding:8px 16px}'));
check('الاسم فقط باقٍ في جدول الطلبات', css.includes('.assign-name{display:inline-flex;align-items:center;padding:2px 0;border:0;border-radius:0;background:transparent;box-shadow:none'));
check('الحبة في الحزمة المنشورة', pub.includes('background:#EA580C') && pub.includes('.ship-actions .assign-name'));
console.log(`${n - bad}/${n} assign-pill-337`);
process.exit(bad ? 1 : 0);
