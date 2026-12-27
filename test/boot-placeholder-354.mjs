// ميلود 2026-12-27 (v359): عند التحميل يظهر لوغو وشعار المنصة فقط
// بأنيميشن premium في وسط الصفحة، دون أي أشياء أخرى.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const index = readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8');
const boot = readFileSync(join(ROOT, 'frontend-src/boot-skeleton.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0; const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; };
ok(index.includes('korvex-loading-logo dorvilo-logo-img'), 'boot logo first paint');
ok(index.includes('korvex-loading-slogan">منصة تسيير وتنظيم طلبيات التجارة الإلكترونية'), 'boot slogan first paint');
ok(!index.includes('boot-head') && !index.includes('boot-title') && !index.includes('boot-bar'), 'nothing else during loading');
ok(!index.includes('korvex-logo.png'), 'no undeployed logo file reference');
ok(index.includes('html.boot-dark .korvex-loading-slogan'), 'dark slogan');
ok(index.includes('id="boot-retry"') && index.includes('إعادة المحاولة'), 'retry button present hidden');
ok(index.includes('<noscript>'), 'noscript message');
ok(!index.includes('html.boot-dark html.boot-dark'), 'no invalid nested css');
ok(!index.includes('scrollbar-gutter:stable'), 'no reserved scrollbar gutter');
ok(!index.includes('boot-spin') && !index.includes('boot-block'), 'no spinner/blocks');
ok(boot.includes("getElementById('boot-retry')") && boot.includes('15000'), 'slow-load fallback timer');
ok(!boot.includes('boot-filters') && !boot.includes('boot-cards'), 'no skeleton shapes');
ok(server.includes('version: 396'), 'health v365');
console.log(`boot-placeholder-354: ${n}/${n}`);
