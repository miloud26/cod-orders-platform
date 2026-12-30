// بوب أب جانبي فيه معلومات الطلب مهما كان مصدر الإشعار (ميلود
// 2026-12-27): شيت/شركة توصيل/حالة/مؤجلة/أي شيء، والهاتف وكود
// التتبع قابلان للنسخ، وبلا اختراع لغير المرتبط بطلبية.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log('✓', name); } else { fail++; console.log('✗', name); } };

check('health v373', /version: 4[7-9][0-9]/.test(server));
check('resolver exists', app.includes('function notifOrderInfo(n)'));
check('order resolved by entity/body', app.includes('const orderId = notifOrderId(n);')
  && app.includes("(state.orders || []).find((o) => Number(o.id) === orderId)"));
check('shipment resolved by code', app.includes("n.entity === 'shipment'")
  && app.includes('trackingCodeOfOrder(order)') && app.includes('codeFromBody'));
check('order fields shown', ['الطلبية', 'الزبون', 'الهاتف', 'المنتج', 'الكمية', 'المنطقة', 'الحالة', 'الإجمالي', 'كود التتبع']
  .every((x) => app.includes(`add('${x}'`)));
check('phone copyable', app.includes("add('الهاتف', phoneCopyHtml(order.phone))")
  && app.includes("add('الهاتف', phoneCopyHtml(x.recipient_mobile))"));
check('tracking copyable', app.includes("add('كود التتبع', trackingCopyHtml(shipCode))"));
check('shipment-only fields', app.includes("add('كود الشحنة', trackingCopyHtml(shipCode))")
  && app.includes("add('حالة الشركة'"));
check('no invented order for unlinked', app.includes("add('المعرف', esc(n.entity_id))"));
check('banner title only, info in popup on click', app.includes('text.append(kicker, title);')
  && !app.includes('const infoHtml = notifOrderInfoHtml(n);'));
check('copy click does not open order', app.includes("e.target.closest('.copy-text')) return;"));
check('panel rows title only', app.includes('<span class="unread-notif-text"><b>${esc(n.title')
  && !app.includes('${notifOrderInfoHtml(n)}</span>'));
check('banner 8s + hover pause', app.includes("progress.style.animationDuration = '8s'")
  && app.includes("addEventListener('mouseenter'"));
check('css side popup order card', css.includes('.event-banner-order{')
  && css.includes('.event-banner-order-row{') && css.includes('.notif-detail .event-banner-order{'));
check('all sources use same banner', app.includes('fresh.slice(0, 4).forEach(showEventBanner)')
  && app.includes("type: 'deferred_due'"));

console.log(`\n${pass} ناجح، ${fail} فاشل`);
process.exit(fail ? 1 : 0);
