import assert from 'node:assert';
import { readFileSync } from 'node:fs';
// v418: بنية لوحة تحكم متجر معروفة (قائمة مجمعة، شريط علوي، عروض،
// حماية، ربط) بستايل KORVEX، بلا نسخ علامة أو نصوص أي منافس.
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
for (const s of ['store-nav-group','store-topbar','الحماية من الطلبات الوهمية','الربط والتطبيقات','العروض','أسعار التوصيل','القالب والتخصيص'])
  assert(app.includes(s), 'missing '+s);
assert(!/kllix/i.test(app), 'no competitor brand in UI');
assert(css.includes('.store-nav-group') && css.includes('.store-topbar'), 'css');
assert(server.includes('version: 418'), 'server v418');
console.log('✓ بنية لوحة المتجر المجمعة بستايل KORVEX');
