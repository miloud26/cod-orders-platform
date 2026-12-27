// ميلود 2026-12-27: أثناء التحميل لا شيء إلا لوغو وشعار المنصة
// بأنيميشن premium في وسط الصفحة — في الإقلاع وفي تحميل الصفحات.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const index = readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const boot = readFileSync(join(ROOT, 'frontend-src/boot-skeleton.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0; const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; };
const bootHtml = index.slice(index.indexOf('<div id="boot"'), index.indexOf('<script src="/boot-skeleton.js'));
ok(bootHtml.includes('korvex-loading-logo dorvilo-logo-img'), 'boot logo');
ok(bootHtml.includes('منصة تسيير وتنظيم طلبيات التجارة الإلكترونية'), 'boot slogan');
ok(!/boot-head|boot-title|boot-sub|boot-bar|boot-skeleton|جارٍ التحميل…|لحظة واحدة/.test(bootHtml), 'nothing else during boot loading');
ok(index.includes('#boot,.korvex-loading{position:fixed;inset:0;z-index:999;display:grid;place-items:center'), 'centered full page');
ok(index.includes('@keyframes korvexLogoIn') && index.includes('@keyframes korvexGlow') && index.includes('@keyframes korvexLine'), 'premium animation');
ok(index.includes('prefers-reduced-motion:reduce'), 'reduced motion respected');
ok(app.includes('class="korvex-loading"') && app.includes('korvex-loading-slogan'), 'route loading same premium screen');
ok(!app.includes('route-loading" aria-label="جارٍ تحميل الصفحة"'), 'no old page loading bar');
ok(css.includes('.korvex-loading{position:fixed;inset:0') && css.includes('@keyframes korvexLogoIn'), 'styles carry premium loading');
ok(!css.includes('.boot-head{') && !css.includes('.boot-spin{'), 'old boot shapes deleted');
ok(boot.includes('15000') && !boot.includes('boot-title') && !boot.includes('boot-sub'), 'retry only after slow load');
ok(server.includes('version: 385'), 'health v365');
console.log(`premium-loading-362: ${n}/${n}`);
