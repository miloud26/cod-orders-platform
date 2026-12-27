// v349: أزرار التتبع للمدير (حذف من الشركة/تتبع/اسم العامل) بسيطة
// وداخلة في السطر: سطر واحد بلا التفاف، حبات 26px هادئة بلا ظلال،
// والاسم لا يأخذ سطرًا ثانيًا بعرض كامل.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const pub = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
const layer = css.slice(css.indexOf('v349: أزرار التتبع'));
check('health v365', server.includes('version: 390'));
check('سطر واحد بلا التفاف', layer.includes('.ship-actions{display:flex;align-items:center;gap:6px;flex-wrap:nowrap'));
check('الاسم لا يأخذ سطرًا كاملًا', layer.includes('.ship-actions .assign-box{flex:0 0 auto;flex-basis:auto'));
check('حبات صغيرة 26px بلا ظلال', layer.includes('min-width:0;min-height:26px;padding:3px 10px') && layer.includes('font-size:11.5px;font-weight:800') && layer.includes('box-shadow:none'));
check('ألوان هادئة: حذف أحمر فاتح وتتبع كحلي فاتح واسم برتقالي فاتح',
  layer.includes('background:#FEF2F2') && layer.includes('color:#B91C1C')
  && layer.includes('background:#EEF2F7') && layer.includes('background:#FFF4EC') && layer.includes('color:#C2410C'));
check('ليلي هادئ أيضًا', layer.includes('body.dark .ship-actions .delete-ship-btn') && layer.includes('body.dark .ship-actions .assign-name'));
check('الطبقة بعد حبات v337 الكبيرة', css.indexOf('v349: أزرار التتبع') > css.indexOf('min-width:118px'));
check('في الحزمة المنشورة', pub.includes('.ship-actions{display:flex;align-items:center;gap:6px;flex-wrap:nowrap') && pub.includes('background:#FFF4EC'));
console.log(`${n - bad}/${n} ship-actions-compact-349`);
process.exit(bad ? 1 : 0);
