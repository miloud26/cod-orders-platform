// الإشعار عنوان فقط، والضغط يفتح بوب أب بمعلومات الطلب (ميلود 2026-12-27).
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log('✓', name); } else { fail++; console.log('✗', name); } };

check('health v375', /version: 4[7-9][0-9]/.test(server));
check('panel row title only', app.includes('<span class="unread-notif-text"><b>${esc(n.title')
  && !app.includes('${esc(n.body || \'\')}</small>${notifOrderInfoHtml(n)}')
  && !app.includes('unread-notif-at'));
check('banner title only', app.includes('text.append(kicker, title);')
  && !app.includes('const infoHtml = notifOrderInfoHtml(n);'));
check('click opens popup with order info', app.includes("openModal(`<div class=\"notif-detail\">")
  && app.includes('${notifOrderInfoHtml(n)}')
  && app.includes("n.body ? `<p class=\"notif-detail-body\">"));
check('popup marks read', app.includes("api('/api/crm/notifications/read'"));
check('popup open-order button', app.includes('data-notif-go-order="${orderId}"')
  && app.includes("closeModal(); navigate('orders'); openOrderDetail(orderId);"));
check('banner click opens popup', app.includes('el.remove(); openNotification(n);'));
check('panel click opens popup', app.includes('if (n) openNotification(n);'));
check('phone copyable in popup info', app.includes("add('الهاتف', phoneCopyHtml(order.phone))"));
check('css detail card', css.includes('.notif-detail .event-banner-order{')
  && css.includes('.notif-detail-body{'));

console.log(`\n${pass} ناجح، ${fail} فاشل`);
process.exit(fail ? 1 : 0);
