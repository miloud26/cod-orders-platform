import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'public', 'styles.css'), 'utf8');
const src = readFileSync(join(ROOT, 'frontend-src', 'styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (name, ok) => { console.log(`${ok ? '✅' : '❌'} ${name}`); if (!ok) fails++; };
check('health v365', server.includes('version: 409'));
check('لا نسخة ثانية من كتلة الاسترجاع المعلّمة', !src.includes('طبقات مسترجعة من v326'));
check('نسخة الاسترجاع الأولى باقية مرة واحدة', src.split('v335: استعادة كتلة الستايل').length - 1 === 1);
check('حجم المصدر نقص ~63KB', Buffer.byteLength(src) < 245000 /* v409: +CSS المتجر والخط */);
check('حجم المنشور نقص ~62KB', Buffer.byteLength(css) < 220000);
for (const sel of ['.dorvilo-work-table{', 'body.dorvilo-admin', '.catalog-list', '.order-status-chip']) {
  check(`باقٍ في المنشور: ${sel}`, css.includes(sel));
}
check('الحسم قبل التوحيد وكلاهما بعد الاسترجاع',
  src.indexOf('حسم تعارضات الاسترجاع') > src.indexOf('v335: استعادة') &&
  src.indexOf('توحيد عام للستايل') > src.indexOf('حسم تعارضات الاسترجاع'));
if (fails) process.exit(1);
