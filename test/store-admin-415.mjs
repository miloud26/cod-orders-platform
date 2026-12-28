import assert from 'node:assert';
import { readFileSync } from 'node:fs';
// v415: تاب المتجر هيئة لوحة تحكم متجر معروفة داخل نفس الصفحة
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
for (const label of ['نظرة عامة','طلبات المتجر','المنتجات','المجموعات',
  'التخصيص والقالب','الشحن','الإعدادات','أحدث طلبات المتجر','إعداد متجرك',
  'الأكثر طلبًا','عرض مباشر للمتجر'])
  assert(app.includes(label), `missing ${label}`);
assert(app.includes('store-admin') && app.includes('store-nav-item'), 'admin layout');
assert(app.includes('store-prod-search') && app.includes('store-order-search'), 'search/filter');
// زر العرض المباشر وحده _blank داخل تاب المتجر
const storeFn = app.slice(app.indexOf('async function Ns()'), app.indexOf('async function Gs()'));
assert(app.includes('"store" === e'), 'store nav new window');
assert(storeFn.includes('store-dashboard-mode'), 'dedicated dashboard');
assert(storeFn.includes('مسجل الدخول'), 'same account shown');
assert(css.includes('.store-admin') && css.includes('#031A38'), 'KORVEX style');
assert(server.includes('recentOrders') && server.includes('topProducts')
  && server.includes('version: 415'), 'server stats v415');
console.log('✓ تاب المتجر هيئة لوحة تحكم كاملة داخل نفس الصفحة');
