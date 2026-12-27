// ميلود 2026-12-27: عند التحميل يظهر شيء للناس قبل اكتمال التحميل
// دون أي أخطاء — لوغو وعنوان ونص تحميل في HTML نفسه مع أول رسم،
// بلا انتظار CSS/JS، وزر إعادة محاولة إن طال التحميل.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const index = readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8');
const boot = readFileSync(join(ROOT, 'frontend-src/boot-skeleton.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0; const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; };
ok(index.includes('id="boot-title">جارٍ التحميل…'), 'loading text in first paint html');
ok(index.includes('id="boot-sub">لحظة واحدة، نجهّز صفحتك'), 'loading subtitle in first paint html');
ok(index.includes('<img class="boot-logo dorvilo-logo-img" src="/korvex-logo.png"'), 'boot logo img, no css wait');
ok(existsSync(join(ROOT, 'public/korvex-logo.png')) && existsSync(join(ROOT, 'public/korvex-logo-dark.png')), 'logo files exist');
ok(index.includes('html.boot-dark #boot .boot-logo{content:url("/korvex-logo-dark.png")}'), 'dark boot logo');
ok(index.includes('id="boot-retry"') && index.includes('إعادة المحاولة'), 'retry button present');
ok(index.includes('<noscript>'), 'noscript message');
ok(!index.includes('html.boot-dark html.boot-dark'), 'no invalid nested css');
ok(!index.includes('scrollbar-gutter:stable'), 'no reserved scrollbar gutter');
ok(!index.includes('boot-spin') && !index.includes('boot-block'), 'no spinner/blocks (calm loading)');
ok(boot.includes("getElementById('boot-retry')") && boot.includes('15000'), 'slow-load fallback timer');
ok(boot.includes('التحميل يطول أكثر من المعتاد'), 'slow-load message');
ok(!boot.includes('boot-filters') && !boot.includes('boot-cards'), 'no skeleton shapes');
ok(server.includes('version: 355'), 'health v355');
console.log(`boot-placeholder-354: ${n}/${n}`);
