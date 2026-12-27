import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../frontend-src/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n += 1; };

// الزر في صف عنوان الصفحة، بعد العنوان، مخفي افتراضيًا
ok(html.includes('id="orders-instant-refresh"'), 'refresh button in page heading row');
ok(html.indexOf('id="page-title"') < html.indexOf('id="orders-instant-refresh"'), 'button after title');
ok(/id="orders-instant-refresh"[^>]*hidden/.test(html), 'hidden by default');
ok(html.includes('تحديث الآن'), 'Arabic label');

// v367: يظهر بجانب العنوان في كل الصفحات للعامل والأدمن
ok(app.includes('instantRefresh.hidden = !state.user'), 'all pages worker+admin');

// الجانب المقابل للعنوان + دوران عند الضغط
ok(css.includes('.orders-instant-refresh{margin-inline-start:auto'), 'opposite side of title');
ok(css.includes('.orders-instant-refresh.is-spinning .orders-instant-refresh-icon{animation:orders-refresh-spin'), 'spins while refreshing');
ok(css.includes('@keyframes orders-refresh-spin'), 'spin keyframes');

// الضغط يجلب البيانات فورًا: شيت + شركة توصيل ثم إعادة عرض
ok(app.includes('async function instantRefreshOrders'), 'instant refresh handler');
ok(app.includes("api('/api/sync/sheet', { method: 'POST', body: { instant: true }"), 'sheet pull now');
ok(app.includes("api('/api/shipments/refresh', { method: 'POST', body: { instant: true }"), 'carrier pull now');
ok(!app.includes('const dueOnly = isConfirmation()'), 'worker forced instant, not due-only');
ok(app.includes("btn.classList.add('is-spinning')") && app.includes("btn.classList.remove('is-spinning')"), 'spin on/off');
ok(app.includes("e.target.closest?.('#orders-instant-refresh')"), 'click wired');

ok(/version: (3[7-9][0-9]|[4-9][0-9][0-9])/.test(server), 'health >= v367');
console.log(`orders-instant-refresh-355: ${n}/${n}`);
