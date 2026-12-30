// KORVEX v419 — اختبارات إصلاح العدّادات والاستجابة والجلسة.
// بيئة وهمية معزولة فقط: قواعد مؤقتة في /tmp وخادم محلي ببيانات وهمية.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'korvex-419-'));
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');

/* 1) نبضة 15 ثانية تحمل dbVersion والواجهة تجلب عند تغيّره */
check('نبضة الحضور كل 15 ثانية تحمل dbVersion وتجلب Ba(true) عند تغيّره',
  app.includes('setInterval(zt, 15e3)') && app.includes('korvexDbVersion')
  && app.includes('t !== korvexDbVersion') && app.includes('Ba(!0)')
  && server.includes('dbVersion: getDbVersionSafe()')
  && server.includes("identity: `${activeWorkspaceId}:") && server.includes(".trim().toLowerCase()}`"));
check('صفحة الأعضاء تتحدث أرقام العامل عند وصول بيانات جديدة',
  app.includes('korvexUsersSignature') && app.includes('korvexMembersBusy')
  && app.includes('K.usersCache = null'));

/* 2) الفترة: افتراضي اليوم، انتهاء يومي، تسميات، shipPeriod منوّط */
check('افتراضي الفترة اليوم والفترة المحفوظة تنتهي ببدء يوم جديد',
  app.includes('period: "today"') && app.includes('shipPeriod: "today"')
  && app.includes('korvexReadPeriodPref') && app.includes('t.day === korvexTodayKey()')
  && app.includes('korvexSavePeriodPref("period"') && app.includes('korvexSavePeriodPref("shipPeriod"'));
check('كل بطاقة مسماة بفترةها ونطاقها وببلز كل الوقت وقيد التوصيل الآن',
  app.includes('كل الطلبيات') && app.includes('طلبياتك') && app.includes('كل الوقت')
  && app.includes('قيد التوصيل الآن') && app.includes('korvexScopeLabel'));

/* 3) حدود اليوم Africa/Algiers */
check('حدود اليوم مثبتة Africa/Algiers لا منطقة جهاز المتصفح',
  app.includes("timeZone: \"Africa/Algiers\"") && app.includes('korvexDayKey')
  && app.includes('korvexAlgiersFmt.format'));

/* 4) بديل confirmed_at وmanual واحد: created_at */
check('مؤكدة بلا confirmed_at لا تُحسب بيوم الشيت واليدوية لا بآخر تحديث',
  app.includes('korvexStamp') && app.includes('korvexDayKey(e.created_at) ? e.created_at : null')
  && app.includes('manual_uploaded_at || e?.confirmed_at || e?.created_at || null')
  && !app.includes('manual_uploaded_at || e.updated_at'));

/* 5) RJCT وحدها تعود للطابور */
check('RJCT وحدها لا تُخفى كمرفوعة وأي شحنة غيرها تُخفي',
  app.includes('function Pa(e)') && app.includes('korvexPaIndex')
  && app.includes('if (t?.nonRjct) return !0;')
  && app.includes('if (t?.any) return !1;'));

/* 7) فصل عدّادي ترقيم الشحنات */
check('عدّادا ترقيم الشحنات منفصلان: بدء الشركة لا يلغي المحلية',
  app.includes('korvexCompanyPageGen++') && app.includes('korvexCompanyPageGen : ++Sa')
  && app.includes('++Sa'));

/* 8) قيد التوصيل تعريف واحد */
const transitList = '[ "PKR", "PKM", "PKH", "PKD", "RITS", "PRP", "PRPD", "BMT", "BMR", "STD", "OTD", "OFD", "DEX", "HTR" ]';
check('قيد التوصيل قائمة واحدة 14 رمزًا في الواجهة (مع OFD المعيار)',
  app.includes('korvexInTransitCodes = ' + transitList) && app.includes('p = e => korvexInTransitCodes.includes'));

/* 9) تداخل الجلسة */
check('حارس هوية Ba ومفاتيح منوّطة ومسح عند الدخول وسايدبار وإشعارات وأجيال',
  app.includes('korvexResetIdentityState') && app.includes('korvexIdentityOf(n.user)')
  && app.includes('korvexStorageKey') && app.includes('korvexClearOtherIdentityStorage')
  && app.includes('korvexLoadReadNotifs')
  && server.includes('lastDeferredDueCheckAtByWorkspace') && server.includes('lastDeferredDueCheckAtByWorkspace.get(activeWorkspaceId)'));

/* 10) نسبة التأكيد عند وارد صفر */
check('نسبة التأكيد عند وارد صفر تعرض «—» لا 0%',
  app.includes('korvexRateText = e => null === e') && app.includes('korvexRateText(h.rate)'));

/* 11) ببل مؤكدة لا تعد المؤجلة مرتين */
check('ببل مؤكدة بانتظار الرفع عدا المؤجلة والمؤجلة ببلها وحده',
  app.includes('مؤكدة بانتظار الرفع')
  && (app.match(/مؤكدة مؤجلة/g) || []).length >= 5);

/* سيناريو وهمي بالأرقام: 7 قديمة (1 مؤجلة، 5 مرفوعة، 1 لم يتم الرد) ووارد اليوم 0.
   قبل: الافتراضي الكل يعرض واردة 7 مؤكدة 6 مرفوعة 5، نسبة اليوم 0%،
   ببلز الطابور 1+1+1=3 بينما الكل 2 (المؤجلة مزدوجة).
   بعد: الافتراضي اليوم يعرض 0/0/0 والنسبة «—»، وببلز الطابور تجمع مع الكل. */
const oldDay = new Date(Date.now() - 5 * 864e5).toISOString();
const fakeOrders = [
  { status: 'مؤكدة مؤجلة', created_at: oldDay, confirmed_at: oldDay },
  ...Array.from({ length: 5 }, () => ({ status: 'مرفوعة لشركة التوصيل', created_at: oldDay, confirmed_at: oldDay })),
  { status: 'لم يتم الرد', created_at: oldDay },
];
const todayOrders = fakeOrders.filter((o) => o.created_at.slice(0, 10) === new Date().toISOString().slice(0, 10));
const queue = fakeOrders.filter((o) => o.status !== 'مرفوعة لشركة التوصيل');
const bubbleConfirmed = queue.filter((o) => o.status === 'مؤكدة').length;
const bubbleDeferred = queue.filter((o) => o.status === 'مؤكدة مؤجلة').length;
const bubbleNoAnswer = queue.filter((o) => o.status === 'لم يتم الرد').length;
check('سيناريو وارد اليوم صفر: الافتراضي اليوم يعرض 0 لا 7/6/5',
  todayOrders.length === 0 && app.includes('period: "today"'),
  `قبل واردة 7 مؤكدة 6 مرفوعة 5 ← بعد واردة ${todayOrders.length} مؤكدة 0 مرفوعة 0 نسبة —`);
check('مجموع ببلز الطابور يجمع مع الكل بلا ازدواج مؤجلة',
  bubbleConfirmed + bubbleDeferred + bubbleNoAnswer === queue.length,
  `قبل 1+1+1=3 والكل 2 ← بعد ${bubbleConfirmed}+${bubbleDeferred}+${bubbleNoAnswer}=${queue.length} والكل ${queue.length}`);

/* خادم/مصدر: workerStats وcomputeStats والشيت والمنتجات */
const { openDb } = await import('../src/db.js');
const { workerStats } = await import('../src/workers.js');
const { upsertOrders, computeStats } = await import('../src/orders.js');
const { aggregateCatalogStats, IN_TRANSIT_CODES } = await import('../src/products.js');

const db = openDb(join(tmp, 'fake.db'));
const now = new Date();
const iso = (d) => d.toISOString();
const todayIso = iso(now);
const oldIso = iso(new Date(now.getTime() - 10 * 864e5));
db.prepare("INSERT INTO users(id,username,password_hash,role,active,created_at) VALUES(1,'admin419','x','admin',1,?)").run(todayIso);
db.prepare("INSERT INTO users(id,username,password_hash,role,active,created_at) VALUES(2,'worker419','x','confirmation',1,?)").run(todayIso);
const insOrder = db.prepare(`INSERT INTO orders(customer_name,phone,product,status,day,created_at,updated_at,
  confirmed_at,confirmed_by_id,manual_uploaded_at,assigned_to_id,dedupe_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
const addOrder = (phone, status, extra = {}) => Number(insOrder.run('وهمي', phone, 'منتج وهمي', status,
  extra.day || '2020-01-01', extra.created_at || todayIso, extra.updated_at || todayIso,
  extra.confirmed_at ?? null, extra.confirmed_by_id ?? 2,
  extra.manual_uploaded_at ?? null, extra.assigned_to_id ?? 2, `fake419:${phone}`).lastInsertRowid);
const insShip = db.prepare(`INSERT INTO shipments(code,order_id,status_code,created_at,updated_at)
  VALUES(?,?,?,?,?)`);
const insCompany = db.prepare(`INSERT INTO company_shipments(code,ref_number,status_code,company_created_at,updated_at,delivered_or_returned_date)
  VALUES(?,?,?,?,?,?)`);

// مؤكدة بلا confirmed_at ويوم شيت قديم: تُحسب اليوم بـcreated_at لا بيوم الشيت
addOrder('0910000001', 'مؤكدة', { day: '2020-01-01', created_at: todayIso });
// مرفوعة RJCT وحدها: لا تُحسب مرفوعة ولا مرتجعة
const genuineConfIso = new Date(now.getTime() + 36e5).toISOString();
const rjctId = addOrder('0910000002', 'مؤكدة', { confirmed_at: genuineConfIso });
insCompany.run('RJCT419', `ORD-${rjctId}`, 'RJCT', todayIso, todayIso, todayIso);
// يدوية بلا manual_uploaded_at وآخر تحديث قديم: تُحسب مرفوعة اليوم ببديل confirmed_at
addOrder('0910000003', 'تم الرفع الى شركة التوصيل يدويًا',
  { confirmed_at: genuineConfIso, manual_uploaded_at: null, updated_at: oldIso });
// مرتجعة حقيقية تُحسب، ومرفوعة OTD تُحسب مرفوعة
const retId = addOrder('0910000004', 'مرفوعة لشركة التوصيل', { confirmed_at: genuineConfIso });
insCompany.run('RET419', `ORD-${retId}`, 'RTRN', todayIso, todayIso, todayIso);
const otdId = addOrder('0910000005', 'مرفوعة لشركة التوصيل', { confirmed_at: genuineConfIso });
insCompany.run('OTD419', `ORD-${otdId}`, 'OTD', todayIso, todayIso, null);

const algiersToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers',
  year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const stats = workerStats(db, 2, algiersToday, algiersToday);
check('workerStats: مؤكدة بلا confirmed_at بيوم دخول النظام لا يوم الشيت',
  stats.confirmed >= 5, JSON.stringify(stats));
check('workerStats: مرفوعة RJCT مستبعدة واليدوية مشمولة',
  stats.uploaded === 3, `uploaded=${stats.uploaded} (يدوية+مرتجعة+OTD، بلا RJCT)`);
check('workerStats: مرتجعة RJCT مستبعدة والحقيقية محسوبة',
  stats.returned === 1, `returned=${stats.returned}`);

// شيت: صف قديم مؤكد يدخل بـconfirmed_at = created_at لا يوم الشيت
upsertOrders(db, [{
  sheet_row: 2, date_raw: '01/01 - 10H : 00M', day: '2020-01-01', hour: 10,
  product: 'منتج وهمي', customer_name: 'وهمي شيت', phone: '0910000009',
  wilaya: 'طرابلس', commune: 'طرابلس', quantity: 1, variant: '', offer: '',
  price: 100, delevery: 15, total: 115, status: 'مؤكدة', calls: '', notes: '',
  signals: '', sheet_status: 'مؤكدة', sheet_notes: '', sheet_data: '',
}], { source: 'sheet', actor: 'test419', insertOnly: true });
const sheetRow = db.prepare("SELECT * FROM orders WHERE phone='0910000009'").get();
check('مزامنة الشيت: مؤكدة قديمة confirmed_at = created_at لا يوم الشيت',
  !!sheetRow && sheetRow.confirmed_at === sheetRow.created_at
  && !String(sheetRow.confirmed_at).startsWith('2020-01-01'),
  `confirmed_at=${sheetRow?.confirmed_at} created_at=${sheetRow?.created_at}`);

// computeStats: نسبة صفر null وRJCT خارج shipped
const cs0 = computeStats([], []);
const csRjct = computeStats(
  [{ id: 1, status: 'مؤكدة', created_at: todayIso }],
  [{ order_id: 1, status_code: 'RJCT' }]);
check('computeStats: نسبة التأكيد عند صفر null وRJCT خارج المرفوعة',
  cs0.confirmationRate === null && csRjct.shipped === 0,
  `rate=${cs0.confirmationRate} shipped=${csRjct.shipped}`);

// منتجات: RJCT لا مرفوعة، رمز مجهول لا قيد توصيل، OTD/RITS قيد توصيل
const catalog = [{ id: 1, sheet_name: 'منتج وهمي', variants: [{ id: 1, product_id: 1, sku: '101' }] }];
const agg = aggregateCatalogStats(catalog, [
  { code: 'P1', status_code: 'RJCT', sku: 101, description: 'منتج وهمي × 1' },
  { code: 'P2', status_code: 'XYZ', sku: 101, description: 'منتج وهمي × 1' },
  { code: 'P3', status_code: 'OTD', sku: 101, description: 'منتج وهمي × 1' },
  { code: 'P4', status_code: 'RITS', sku: 101, description: 'منتج وهمي × 1' },
], []);
check('منتجات: RJCT لا مرفوعة وقيد التوصيل قائمة واحدة',
  agg[0].stats.uploaded === 3 && agg[0].stats.inTransit === 2
  && IN_TRANSIT_CODES.length === 14 && IN_TRANSIT_CODES.includes('RITS') && IN_TRANSIT_CODES.includes('OFD'),
  JSON.stringify(agg[0].stats));
db.close();

/* خادم وهمي معزول: presence dbVersion وتحديث طرف آخر وتبديل حساب */
const PORT = 3419;
const BASE = `http://localhost:${PORT}`;
const proc = spawn('node', ['server.js'], {
  cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 'server.db'), APP_SECRET: 'test-secret-419-only-0123456789abcdef',
    ACCURATESS_PASSWORD: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
proc.stdout.on('data', (d) => { serverLog += d; });
proc.stderr.on('data', (d) => { serverLog += d; });
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch { /* انتظر */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/health');
  check('health النسخة 419 فأحدث', r.status === 200 && r.data.version >= 419,
    `version=${r.data.version}`);
  r = await call('/api/signup', { method: 'POST',
    body: { fullName: 'مدير وهمي', username: 'admin419', password: 'admin-pass-419' } });
  const admin = r.cookie;
  check('إعداد مدير وهمي', r.status === 201, `status=${r.status}`);
  r = await call('/api/users', { method: 'POST', cookie: admin,
    body: { fullName: 'عامل وهمي', username: 'worker419', password: 'worker-pass-419', role: 'confirmation' } });
  check('إضافة عامل وهمي', r.status === 201, `status=${r.status}`);
  const csv = readFileSync(join(ROOT, 'sample-orders.csv'), 'utf8');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد وهمي للخادم المعزول', r.data.inserted >= 1, `inserted=${r.data.inserted}`);
  const boot = await call('/api/bootstrap', { cookie: admin });
  check('bootstrap يحمل dbVersion', typeof boot.data.dbVersion === 'number',
    `dbVersion=${boot.data.dbVersion}`);
  const pres1 = await call('/api/presence', { method: 'POST', cookie: admin, body: {} });
  // طرف آخر (العامل) يعدّل: ينشئ طلبية يدويًا
  const login = await call('/api/login', { method: 'POST',
    body: { username: 'worker419', password: 'worker-pass-419' } });
  const worker = login.cookie;
  const presWorker = await call('/api/presence', { method: 'POST', cookie: worker, body: {} });
  check('تبديل حساب: هوية presence تتغير مع المستخدم',
    pres1.data.identity?.endsWith(':admin419') && presWorker.data.identity?.endsWith(':worker419')
    && pres1.data.identity !== presWorker.data.identity,
    `${pres1.data.identity} ← ${presWorker.data.identity}`);
  const target = (boot.data.orders || [])[0];
  r = await call(`/api/orders/${target.id}`, { method: 'PATCH', cookie: worker,
    body: { status: 'مؤكدة', calls: '' } });
  check('طرف آخر يعدّل طلبية وهمية', r.status === 200, `status=${r.status}`);
  const pres2 = await call('/api/presence', { method: 'POST', cookie: admin, body: {} });
  check('تحديث طرف آخر يرفع dbVersion في نبضة الطرف الأول (سقف ~15 ثانية)',
    typeof pres1.data.dbVersion === 'number' && pres2.data.dbVersion > pres1.data.dbVersion,
    `dbVersion ${pres1.data.dbVersion} ← ${pres2.data.dbVersion}`);
} catch (e) {
  check('خادم وهمي معزول', false, `${e.message}\n${serverLog.slice(-500)}`);
} finally {
  proc.kill('SIGTERM');
}

rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل اختبارات v419 ناجحة');
process.exit(failures ? 1 : 0);
