// المدفوعات: لا زر تسجيل سحب جديد، كل دفعة سطر بسيط (تاريخ/مبلغ محصل/
// تفاصيل)، فلتر شركات التوصيل، والتفاصيل خانات محددة فقط.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
const seg = app.slice(app.indexOf('function renderPayouts()'), app.indexOf('// ---------- الأعضاء ----------'));
const details = app.slice(app.indexOf('function payoutDetailsHtml'), app.indexOf('async function openPayoutDetails'));
check('لا زر تسجيل سحب جديد', !app.includes('payout-add-page') && !seg.includes('تسجيل سحب جديد') && !app.includes('openPayoutModal'));
check('فلتر شركات التوصيل فوق', seg.includes('payout-company-filter') && seg.includes('كل الشركات') && seg.includes('payoutCompanyFilter'));
check('سطر بسيط: تاريخ ومبلغ محصل وتفاصيل', seg.includes('${esc(x.payout_date)}') && seg.includes('المبلغ المحصل') && seg.includes('>تفاصيل</button>'));
check('لا خانات زائدة في السطر', !seg.includes('عدد الطرود') && !seg.includes('نسبة المسلمة') && !seg.includes('رسوم الإرجاع') && !seg.includes('مستلمة من الشركة'));
check('التفاصيل: التاريخ والوقت والشركة والمبلغ الكامل', details.includes('التاريخ والوقت') && details.includes('شركة التوصيل') && details.includes('المبلغ الكامل المسحوب'));
check('التفاصيل: عدد المسلمة والمرتجعة إن توفر', details.includes('عدد الطلبات المسلمة') && details.includes('عدد الطلبات المرتجعة') && details.includes('rows.length ?'));
check('لا تفاصيل أخرى في البوب اب', !details.includes('مرجع') && !details.includes('ملاحظة') && !details.includes('الفترة المرتبطة') && !details.includes('<table') && !details.includes('بحث'));
check('تنسيق السطر ثلاثي', css.includes('.dorvilo-payout-row{grid-template-columns:1fr auto 1fr'));
console.log(`${n - bad}/${n} payouts-simple`);
process.exit(bad ? 1 : 0);
