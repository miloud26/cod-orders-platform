// v384 (ميلود 2026-12-27): كل منتج حسب عدد طلباته وحالاتها حرفيًا.
// فقاعات الأعداد وكمية الطلبيات وحدها تتحرك، وكل فقاعة حسب
// الطلبيات داخل عددها فقط؛ فقاعات/أزرار تغيير الحالة لا أنيميشن لها.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { evaluateWorkMonitor } from '../src/work-monitor.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY,customer_name TEXT,phone TEXT,product TEXT,status TEXT DEFAULT '',
  created_at TEXT,updated_at TEXT,assigned_to_id INTEGER,worked_by_id INTEGER,confirmed_by_id INTEGER,
  worked_at TEXT,confirmed_at TEXT,cancelled_at TEXT,deferred_upload_at TEXT,callback_at TEXT,
  hidden_from_table INTEGER DEFAULT 0);
CREATE TABLE order_events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER,type TEXT,from_value TEXT,to_value TEXT,actor_id INTEGER,created_at TEXT);
CREATE TABLE shipments(id INTEGER PRIMARY KEY,order_id INTEGER,code TEXT DEFAULT '');
CREATE TABLE company_shipments(code TEXT PRIMARY KEY,ref_number TEXT,status_code TEXT DEFAULT '',status_name TEXT DEFAULT '',
  attempts INTEGER,company_created_at TEXT,company_updated_at TEXT,updated_at TEXT,recipient_mobile TEXT DEFAULT '');
CREATE TABLE products(id INTEGER PRIMARY KEY,sheet_name TEXT);
CREATE TABLE product_variants(id INTEGER PRIMARY KEY,product_id INTEGER,variant_name TEXT,sku TEXT,stock_initial INTEGER);
INSERT INTO users VALUES(1,'owner','صاحب الشغل','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'sara','Sara','CONF-004','CONF-004','confirmation',1,1,NULL,'2026-01-01');
-- منتج 1: طلبيتان بلا حالة تجاوزتا ساعة العمل، ففقاعتا «الكل»
-- و«بدون حالة» لهذا المنتج وحده تستحقان الأنيميشن.
INSERT INTO orders VALUES(1,'أ','0911111111','منتج 1','','2026-12-27T11:00:00Z','2026-12-27T11:00:00Z',2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO orders VALUES(2,'ب','0922222222','منتج 1','','2026-12-27T11:30:00Z','2026-12-27T11:30:00Z',2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
-- منتج 2: طلبية بلا حالة حديثة لم تتجاوز العتبة، فلا أنيميشن له
-- ولو كان منتج 1 محتاجًا في اللحظة نفسها.
INSERT INTO orders VALUES(3,'ج','0933333333','منتج 2','','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z',2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
-- منتج 3: مؤكدة لم تُرفع منذ أكثر من نصف ساعة.
INSERT INTO orders VALUES(4,'د','0944444444','منتج 3','مؤكدة','2026-12-27T10:00:00Z','2026-12-27T12:00:00Z',2,NULL,2,'2026-12-27T12:00:00Z','2026-12-27T12:00:00Z',NULL,NULL,NULL,0);
-- منتج 4: مؤكدة حديثة، لا أنيميشن.
INSERT INTO orders VALUES(5,'هـ','0955555555','منتج 4','مؤكدة','2026-12-27T13:00:00Z','2026-12-27T13:45:00Z',2,NULL,2,'2026-12-27T13:45:00Z','2026-12-27T13:45:00Z',NULL,NULL,NULL,0);
-- شحنة محتاجة وأخرى طبيعية: كود المحتاجة وحدها يصل الواجهة.
INSERT INTO orders VALUES(10,'و','0966666666','منتج 1','مرفوعة لشركة التوصيل','2026-12-24T10:00:00Z','2026-12-24T10:00:00Z',2,NULL,NULL,'2026-12-24T10:00:00Z',NULL,NULL,NULL,NULL,0);
INSERT INTO company_shipments VALUES('N1','ORD-10','DEX','فشل التسليم',1,'2026-12-27T10:00:00Z','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z','0966666666');
INSERT INTO company_shipments VALUES('N2','ORD-10','PRP','جارٍ التحضير',0,'2026-12-27T12:00:00Z','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z','0966666666');
`);
const now = new Date('2026-12-27T14:00:00.000Z'); // 15:00 Algiers

let st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map() });
ok(st.bubbleAttentionOrderIds.join() === '1,2,4',
  'الخادم يرسل معرفات الطلبيات المحتاجة حرفيًا: منتج 1 ومؤكدة منتج 3 فقط');
ok(!st.bubbleAttentionOrderIds.includes(3) && !st.bubbleAttentionOrderIds.includes(5),
  'منتج 2 الحديث ومنتج 4 المؤكد حديثًا لا يدخلان الأنيميشن بسبب غيرهما');
ok(st.bubbleAttentionShipmentCodes.join() === 'N1',
  'الشحنة المحتاجة وحدها بكودها، والطبيعية خارج فقاعات العدد');

// أنيميشن الفقاعات مستقل عن أنيميشن الصفوف: إيقاف الصفوف لا يفرغ
// معرفات فقاعات العدد، وإيقاف الفقاعات يفرغها.
st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map(),
  tracking: { bubbleAnimation: true, rowAnimation: false } });
ok(st.bubbleAttentionOrderIds.join() === '1,2,4'
  && st.bubbleAttentionShipmentCodes.join() === 'N1'
  && !st.animatedOrderIds.length && !st.animatedShipmentCodes.length,
  'فقاعات العدد تعمل ولو أُوقف أنيميشن الصفوف');
st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map(),
  tracking: { bubbleAnimation: false, rowAnimation: true } });
ok(!st.bubbleAttentionOrderIds.length && !st.bubbleAttentionShipmentCodes.length,
  'إيقاف أنيميشن الفقاعات يفرغ معرفاتها كلها');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

ok(app.includes('const workCountBubbleAlert = (rows) =>')
  && app.includes('bubbleAttentionOrderIds')
  && app.includes('const workShipmentCountBubbleAlert = (rows) =>')
  && app.includes('bubbleAttentionShipmentCodes'),
  'الواجهة تحكم على فقاعة العدد من صفوفها الممثلة، لا من تنبيه عام');
ok(app.includes('const productOrders = state.orders.filter((o) => o.product === p)')
  && app.includes('count: productOrders.length, alert: workCountBubbleAlert(productOrders)'),
  'فقاعة عدد كل منتج في الجانب حسب طلبات ذلك المنتج وحدها');
ok(app.includes("const represented = !value ? base")
  && app.includes("value === 'مؤكدة' ? base.filter((o) => isConfirmedStatus(o.status))")
  && app.includes("base.filter((o) => (canonicalStatus(o.status) || 'بدون حالة') === value)")
  && app.includes('workCountBubbleAlert(represented)'),
  'فقاعات الطلبيات/المنتج: الكل والحالة والمؤكدة كل واحدة بعددها وطلباتها');
ok(app.includes('workShipmentCountBubbleAlert(value === \'in-transit\' ? cs : cs.filter((x) => x.status_code === value))')
  && app.includes('workShipmentCountBubbleAlert(cs.filter((x) => x.status_code === c))')
  && !app.slice(app.indexOf('const aWorkerBubble'), app.indexOf('const aWorkerBubbles'))
    .includes('work-monitor-pulse'),
  'فقاعات حالات التتبع حسب شحنات عددها، وفقاعات العمال بلا أنيميشن (v388)');
ok(!app.includes('workStatusChipAlert')
  && !app.includes('workBubbleAlert')
  && !app.includes('workShipmentBubbleAlert')
  && !app.includes('workShipmentWorkerBubbleAlert')
  && !app.includes('deferred-due-pulse'),
  'لا أنيميشن لأزرار/عناصر تغيير الحالة إطلاقًا');
const statusBar = app.slice(app.indexOf('const orderStatusBar'), app.indexOf('const callsCell'));
ok(statusBar.includes('order-status-chip quick-status') && !statusBar.includes('work-monitor-pulse'),
  'شريط تغيير الحالة نفسه بلا كلاس أنيميشن');
ok(css.includes('.status-pill.work-monitor-pulse,.nav-count.work-monitor-pulse')
  && !css.includes('.order-status-chip.work-monitor-pulse')
  && !css.includes('.deferred-due-pulse'),
  'CSS الأنيميشن لفقاعات العدد فقط');
ok(server.includes('version: 392'), 'health v384');
console.log(`\n${n} فحصًا ناجحًا`);
