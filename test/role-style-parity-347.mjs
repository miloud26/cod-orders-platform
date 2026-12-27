// v347: ستايل لوحات تحكم المدير لكل الأدوار في كل الصفحات المتاحة، ستايل فقط.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src', 'styles.css'), 'utf8');
const pub = readFileSync(join(ROOT, 'public', 'styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; console.log(`${ok ? '✅' : '❌'} ${name}`); if (!ok) bad++; };
check('health v365', server.includes('version: 379'));
check('قالب المدير لكل دور مسجل', app.includes("classList.toggle('dorvilo-admin', !!state.user)"));
check('لا طبقة worker-view في الواجهة', !app.includes("toggle('worker-view'"));
check('لا قواعد worker-view مفرّقة في الستايل', !css.includes('body.worker-view') && !pub.includes('body.worker-view'));
check('طبقة التثبيت الأخيرة موجودة', css.includes('v347: ستايل لوحات تحكم المدير لكل الأدوار'));
check('بطاقات وجداول وحقول بقيم المدير', css.includes('body.dorvilo-admin .card,body.dorvilo-admin .table-card')
  && css.includes('body.dorvilo-admin table thead th{background:#F3F5F7')
  && css.includes('body.dark.dorvilo-admin .card'));
check('الصلاحيات لم تتغير: إخفاء أزرار العامل باقٍ', app.includes('isConfirmation()'));
console.log(`role-style-parity-347: ${n - bad}/${n}`);
if (bad) process.exit(1);
