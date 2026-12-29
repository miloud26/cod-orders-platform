// v428: قائمة مفتوحة لا تغلقها إعادة رسم صامتة، تاب المتجر يبقى بعد
// إعادة تحميل الإصدار، زر رؤية المنتج، ومسافات فصل الملتصق.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const shop = readFileSync(new URL('../frontend-src/storefront.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(cond ? '✓' : '✗', name); };

ok('busy guard covers modal/input/select/summary', /function korvexUiBusy\(\)[\s\S]*?#modal-root[\s\S]*?SUMMARY/.test(app));
ok('busy guard covers open details and menus', app.includes('#content details[open]') && app.includes('.assign-box.is-open'));
ok('version reload defers while busy', /korvexUiBusy\(\) \|\| Jt\(\)\) return;\s*\n\s*const n = `korvexUiReload/.test(app));
ok('silent bootstrap defers while busy', app.includes('t && korvexUiBusy() ? (_t = !0,'));
ok('store background fetch defers render while busy', app.includes('if (!explicit && korvexUiBusy() && document.querySelector(".store-admin")) return void (_t = !0);'));
ok('store render generation guard', app.includes('gen !== korvexStoreGen'));
ok('open details captured for restore', app.includes('querySelectorAll("details,.table-scroll'));
ok('store tab persisted', app.includes('sessionStorage.setItem("korvexStoreTab"') && app.includes('korvexSetStoreTab(e.dataset.storeTab)'));
ok('store tab restored after reload', app.includes('const n = K.storeTab || korvexStoreTab()'));
ok('view product button beside edit/delete', /store-row-actions"><a class="btn small outline" href="\$\{i\}\/product\/\$\{encodeURIComponent\(e\.code\)\}" target="_blank" rel="noopener">رؤية المنتج<\/a><button[^>]*data-store-edit/.test(app));
ok('row actions spacing', css.includes('.store-row-actions{display:flex;gap:var(--sp-2,8px)'));
ok('dashboard text spacing', css.includes('.store-admin p{margin:0 0 var(--sp-3,12px);line-height:1.85}'));
ok('popup text spacing', css.includes('.sp-grid .field .cell-sub'));
ok('storefront card spacing', shop.includes('.card-body{display:grid;gap:var(--sp-2)'));
ok('storefront text spacing', shop.includes('.cross-card p{margin:0 0 var(--sp-3)}'));
ok('phone placeholder RTL right', shop.includes('#f-phone::placeholder{direction:rtl;text-align:right}'));
const sf = readFileSync(new URL('../frontend-src/storefront.js', import.meta.url), 'utf8');
const srv = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok('bundle pick above price line', sf.indexOf('data-offer="bundle"') > -1 && sf.indexOf('data-offer="bundle"') < sf.indexOf('id="price-label"'));
ok('bundle not above description', sf.indexOf('data-offer="bundle"') > sf.indexOf('order-card'));
ok('offer radio cards structure', sf.includes('اختر العرض') && sf.includes('أفضل عرض') && sf.includes('توصيل مجاني لهذا العرض') && sf.includes('<s>${esc(p.bundleRegular)}'));
ok('bundle applies price and quantity', sf.includes('st.quantity = st.bundle ? Number(p.bundleQuantity) : 1') && sf.includes('st.bundle ? Number(p.bundlePrice)'));
ok('bundle sent with order', sf.includes('bundle: !!st.bundle'));
ok('server bundle price/qty from product', srv.includes('const quantity = bundle ? product.bundleQuantity') && srv.includes('bundle ? Number(product.bundlePrice)'));
ok('bundle in sheet and platform order', srv.includes('bundle: bundle ? bundleLabel') && srv.includes('notes: bundle ? bundleLabel'));
console.log(`\n${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
