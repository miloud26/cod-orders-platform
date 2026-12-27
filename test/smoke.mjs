// اختبار دخان شامل بعينات وهمية فقط: إعداد مدير، دخول، عامل، استيراد، إحصائيات، حالة، صلاحيات
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3217;
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'cod-platform-test-'));
// محاكاة Meta Graph محليًا فقط: لا توكن حقيقي ولا اتصال خارجي في الاختبار
const { createServer: createMockServer } = await import('node:http');
const metaAuthSeen = [];
const metaRequests = [];
const metaMock = createMockServer((req, res) => {
  metaAuthSeen.push(req.headers.authorization || '');
  metaRequests.push(req.url);
  const byAccount = {
    111: [
      { campaign_id: 'c1', campaign_name: 'Camp A1', spend: '10', impressions: '100', clicks: '5', actions: [] },
      { campaign_id: 'c2', campaign_name: 'Camp B', spend: '100', impressions: '900', clicks: '50', actions: [] },
      { campaign_id: 'c3', campaign_name: 'Unregistered Camp', spend: '7', impressions: '10', clicks: '1', actions: [] },
    ],
    222: [
      { campaign_id: 'c4', campaign_name: 'Camp A2', spend: '5', impressions: '50', clicks: '2', actions: [] },
      { campaign_id: 'c5', campaign_name: 'camp a1', spend: '1', impressions: '10', clicks: '1', actions: [] },
    ],
  };
  const account = req.url.match(/act_(\d+)\//)?.[1];
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (account === '333') { // توكن منتهي
    return res.end(JSON.stringify({ error: { message: 'Session has expired', code: 190, error_subcode: 463 } }));
  }
  if (account === '444' && !req.url.includes('cursor=2')) { // صفحتان
    return res.end(JSON.stringify({
      data: [{ campaign_id: 'c6', campaign_name: 'Camp A3', spend: '4', impressions: '10', clicks: '1', actions: [] }],
      paging: { next: 'http://localhost:3218/act_444/insights?cursor=2' } }));
  }
  res.end(JSON.stringify({ data: byAccount[account] || [] }));
});
await new Promise((resolveMock) => metaMock.listen(3218, resolveMock));
// محاكاة شركة التوصيل والشيت محليًا فقط: لا شحنة ولا صف حقيقي في الاختبار
const deliveryCreateInputs = [];
const deliveryCreateAttempts = [];
let feeSyncEnabled = false;
let fullSyncEnabled = false;
const fullSyncListPages = [];
const feeDetailCodes = [];
let deliveryCodeSeq = 0;
const deliveryMock = createMockServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const { query = '', variables = {} } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) return res.end(JSON.stringify({ data: { login: { token: 'fake-delivery-token' } } }));
    if (query.includes('saveShipment')) {
      deliveryCreateAttempts.push(variables.input);
      // محاكاة خادم الشركة الحي: مع shipmentProducts تُحظر
      // weight/piecesCount/price/typeCode، والمنتج يجب أن يكون مسجلًا
      // في منتجات حساب العميل وبمخزون كافٍ عند الشركة.
      if (variables.input?.shipmentProducts) {
        const input = variables.input;
        const product = input.shipmentProducts[0] || {};
        const validation = {};
        if ('weight' in input) validation['input.weight'] = ['حقل input.weight محظور.'];
        if ('piecesCount' in input) {
          validation['input.piecesCount'] = ['حقل input.pieces count محظور.'];
        }
        if ('price' in input) validation['input.price'] = ['حقل input.price محظور.'];
        if ('typeCode' in product) {
          validation['input.shipmentProducts.0.typeCode'] =
            ['حقل input.shipment products.0.type code محظور.'];
        }
        const companyProducts = { 603: 10 };
        if (!(product.productId in companyProducts)) {
          validation['input.shipmentProducts.0.quantity'] = ['لا يوجد كمية كافية'];
          validation['input.shipmentProducts.0.productId'] = [
            'القيمة المحددة input.shipment products.0.product id غير موجودة.',
            'errors.PRODUCT_NOT_IN_CUSTOMER_PRODUCTS',
          ];
        } else if (Number(product.quantity) > companyProducts[product.productId]) {
          validation['input.shipmentProducts.0.quantity'] = ['لا يوجد كمية كافية'];
        }
        if (Object.keys(validation).length) {
          return res.end(JSON.stringify({ errors: [{ message: 'Validation failed',
            extensions: { validation } }], data: { saveShipment: null } }));
        }
      }
      deliveryCreateInputs.push(variables.input);
      deliveryCodeSeq++;
      return res.end(JSON.stringify({ data: { saveShipment: {
        id: deliveryCodeSeq, code: `TEST-SHIP-${deliveryCodeSeq}`, trackingUrl: '',
        status: { code: 'PKR', name: 'طلب شحن' } } } }));
    }
    if (query.includes('calculateShipmentFees')) {
      return res.end(JSON.stringify({ data: { calculateShipmentFees:
        { amount: 15, delivery: 15, weight: 0, collection: 0, total: 115 } } }));
    }
    if (query.includes('listShipments')) {
      if (fullSyncEnabled) {
        const page = Number(variables.page) || 1;
        fullSyncListPages.push(page);
        const mk = (code, statusCode, statusName) => ({
          id: code, code, refNumber: '', status: { code: statusCode, name: statusName },
          returnStatus: { code: '', name: '' }, type: { code: 'FDP', name: 'FDP' },
          openable: { code: 'Y', name: 'Y' }, paymentType: { code: 'COLC', name: 'COLC' },
          priceType: { code: 'EXCLD', name: 'EXCLD' }, deliveryType: { code: '', name: '' },
          returnType: { code: '', name: '' }, customerType: { code: 'MERCHANT', name: 'MERCHANT' },
          service: { id: 1, name: 'شحن عادى', days: 2 }, branch: { name: 'طرابلس' }, originBranch: { name: 'طرابلس' },
          price: 100, amount: 115, deliveryFees: 15, extraWeightFees: 0, collectionFees: 0,
          totalAmount: 115, deliveredAmount: statusCode === 'DTR' ? 115 : 0,
          collectedAmount: statusCode === 'DTR' ? 115 : 0, collectedFees: 0,
          customerDue: statusCode === 'DTR' ? 100 : -15, pendingCollectionAmount: 0,
          returnFees: statusCode === 'RTRN' ? 15 : 0, returningDueFees: 0, returnedValue: 0,
          allDueFees: 15, postFees: 0, tax: 0, deliveryCommission: 0,
          collected: statusCode === 'DTR', paidToCustomer: false, paidToDeliveryAgent: false,
          attempts: 2, description: 'منتج سحب كامل × 1', notes: '', weight: 1, piecesCount: 1,
          returnPiecesCount: statusCode === 'RTRN' ? 1 : 0, editable: false, deletable: false,
          cancellable: false, cancelled: statusCode === 'RJCT', inWarehouse: statusCode === 'RTRN',
          unpacked: false, hasProducts: true, hasDeliveryOtp: false,
          recipientName: 'زبون ' + code, recipientPhone: '0910000000', recipientMobile: '0910000000',
          recipientAddress: 'طرابلس', recipientZone: { id: 1, name: 'طرابلس' },
          recipientSubzone: { id: 1, name: 'طرابلس' }, senderName: 'المتجر',
          senderPhone: '0911111111', senderMobile: '0911111111', senderAddress: 'طرابلس',
          senderZone: { id: 1, name: 'طرابلس' }, senderSubzone: { id: 1, name: 'طرابلس' },
          date: '2026-12-24T09:00:00.000Z', deliveryDate: '2026-12-25T09:00:00.000Z',
          deliveredOrReturnedDate: '2026-12-25T10:00:00.000Z', trackingUrl: '',
          createdAt: '2026-12-24T09:00:00.000Z', updatedAt: '2026-12-25T10:00:00.000Z',
        });
        const pages = {
          1: [mk('FULL-DTR', 'DTR', 'تم التسليم'), mk('FULL-RTRN', 'RTRN', 'تم الإرجاع')],
          2: [mk('FULL-OTD', 'OTD', 'خارجة للتوصيل'), mk('FULL-DTR', 'DTR', 'تم التسليم')],
          3: [mk('FULL-RJCT', 'RJCT', 'مرفوضة')],
        };
        const data = pages[page] || [];
        return res.end(JSON.stringify({ data: { listShipments: {
          paginatorInfo: { currentPage: page, lastPage: 3, total: 5, hasMorePages: page < 3 },
          data } } }));
      }
      const data = feeSyncEnabled ? [{
        id: 9001, code: 'RACK-FEE-1', refNumber: '', status: { code: 'DTR', name: 'تم التسليم' },
        priceType: { code: 'EXCLD', name: 'EXCLD' }, price: 299, totalAmount: 314,
        deliveredAmount: 314, collectedAmount: 314, customerDue: 293,
        description: 'حامل تجفيف الملابس × 1', notes: '', attempts: 1, hasProducts: true,
        recipientName: 'زبون ناشر', recipientMobile: '0950000001', recipientAddress: 'طرابلس',
        recipientZone: { id: 1, name: 'طرابلس' }, recipientSubzone: { id: 1, name: 'طرابلس' },
        deliveredOrReturnedDate: '2026-12-23T10:00:00.000Z', createdAt: '2026-12-22T10:00:00.000Z',
        updatedAt: '2026-12-23T10:00:00.000Z', collected: true, paidToCustomer: false,
      }] : [];
      return res.end(JSON.stringify({ data: { listShipments: {
        paginatorInfo: { currentPage: 1, lastPage: 1, total: data.length, hasMorePages: false }, data } } }));
    }
    if (query.includes('shipment(code')) {
      const code = variables.code || '';
      if (query.includes('history')) {
        if (fullSyncEnabled) {
          return res.end(JSON.stringify({ data: { shipment: {
            code, refNumber: '', status: { code: code.includes('RTRN') ? 'RTRN' : code.includes('OTD') ? 'OTD' : code.includes('RJCT') ? 'RJCT' : 'DTR', name: 'حالة ' + code },
            returnStatus: { code: '', name: '' }, type: { code: 'FDP', name: 'FDP' },
            openable: { code: 'Y', name: 'Y' }, paymentType: { code: 'COLC', name: 'COLC' },
            priceType: { code: 'EXCLD', name: 'EXCLD' }, deliveryType: { code: '', name: '' },
            returnType: { code: '', name: '' }, customerType: { code: 'MERCHANT', name: 'MERCHANT' },
            service: { id: 1, name: 'شحن عادى', days: 2 }, branch: { name: 'طرابلس' }, originBranch: { name: 'طرابلس' },
            date: '2026-12-24T09:00:00.000Z', createdAt: '2026-12-24T09:00:00.000Z',
            updatedAt: '2026-12-25T10:00:00.000Z', deliveryDate: '2026-12-25T09:00:00.000Z',
            deliveredOrReturnedDate: '2026-12-25T10:00:00.000Z', description: 'منتج سحب كامل × 1',
            notes: 'ملاحظة ساعي ' + code, adminNotes: 'ملاحظة شركة ' + code,
            cancellationReasonId: code.includes('RTRN') ? 7 : null,
            history: [
              { status: { code: 'PKD', name: 'تم الاستلام' }, notes: 'استلمت', adminNotes: '', createdAt: '2026-12-24T10:00:00.000Z', updatedAt: '2026-12-24T10:00:00.000Z' },
              { status: { code: 'OTD', name: 'خارجة للتوصيل' }, notes: 'ملاحظة ساعي ' + code, adminNotes: 'ملاحظة شركة ' + code, createdAt: '2026-12-25T09:00:00.000Z', updatedAt: '2026-12-25T09:00:00.000Z' },
            ],
            weight: 1, piecesCount: 1, returnPiecesCount: 0, attempts: 2,
            editable: false, deletable: false, cancellable: false, cancelled: code.includes('RJCT'),
            inWarehouse: code.includes('RTRN'), unpacked: false, hasProducts: true,
            price: 100, amount: 115, deliveryFees: 15, extraWeightFees: 0, collectionFees: 0,
            totalAmount: 115, deliveredAmount: 115, collectedAmount: 115, collectedFees: 0,
            customerDue: 100, pendingCollectionAmount: 0, returnFees: code.includes('RTRN') ? 15 : 0,
            returningDueFees: 0, returnedValue: 0, allDueFees: 15, postFees: 0, tax: 0,
            deliveryCommission: 0, collected: true, paidToCustomer: false,
            paidToDeliveryAgent: false, trackingUrl: '', hasDeliveryOtp: false,
            recipientName: 'زبون ' + code, recipientPhone: '0910000000', recipientMobile: '0910000000',
            recipientAddress: 'طرابلس', recipientZone: { id: 1, name: 'طرابلس' },
            recipientSubzone: { id: 1, name: 'طرابلس' }, senderName: 'المتجر',
            senderPhone: '0911111111', senderMobile: '0911111111', senderAddress: 'طرابلس',
            senderZone: { id: 1, name: 'طرابلس' }, senderSubzone: { id: 1, name: 'طرابلس' },
          } } }));
        }
        return res.end(JSON.stringify({ data: { shipment: { code, notes: '', adminNotes: '', history: [] } } }));
      }
      feeDetailCodes.push(code);
      const old = code === 'OLD-FEE-1';
      return res.end(JSON.stringify({ data: { shipment: {
        code, refNumber: '', status: { code: 'DTR', name: 'تم التسليم' },
        priceType: { code: 'EXCLD', name: 'EXCLD' },
        price: 299, amount: old ? 324 : 314, totalAmount: old ? 324 : 314,
        deliveryFees: old ? 25 : 15, extraWeightFees: 0, collectionFees: 6, collectedFees: 0,
        deliveredAmount: old ? 324 : 314, collectedAmount: old ? 324 : 314,
        customerDue: 293, pendingCollectionAmount: 0, returnFees: 0,
        returningDueFees: 0, returnedValue: 0, allDueFees: old ? 31 : 21,
        postFees: 0, tax: 0, deliveryCommission: 0,
        description: 'حامل تجفيف الملابس × 1', notes: '', attempts: 1,
      } } }));
    }
    return res.end(JSON.stringify({ data: {} }));
  });
});
await new Promise((resolveMock) => deliveryMock.listen(3219, resolveMock));
const sheetMock = createMockServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rows: [] }));
  });
});
await new Promise((resolveMock) => sheetMock.listen(3220, resolveMock));
const server = spawn('node', ['server.js'], {
  cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-for-smoke-only-0123456789abcdef', ACCURATESS_PASSWORD: '',
    MetaToken: '', META_ACCESS_TOKEN: '', META_GRAPH_BASE_URL: 'http://localhost:3218',
    APPS_SCRIPT_URL: 'http://localhost:3220/exec', APPS_SCRIPT_PUSH_URL: 'http://localhost:3220/exec',
    // محاكيات localhost في الاختبار فقط؛ الإنتاج يبقى HTTPS وحده
    ALLOW_PRIVATE_INTEGRATION_URLS: '1',
    // فاصل قصير في الاختبار فقط لإثبات أن مؤقّت الخادم يسحب ويحفظ وحده
    META_ADS_AUTO_SYNC_INTERVAL_MS: '1000' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
async function call(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...headers, ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] };
}
try {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/me'); if (r.ok) break; } catch { /* انتظر */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/me');
  check('إعداد أول مدير مطلوب', r.data.setupRequired === true);
  r = await call('/api/setup', { method: 'POST', body: { fullName: 'المدير الرئيسي', username: 'admin', password: 'admin-pass-1' } });
  check('إنشاء المدير بالاسم الكامل والمعرف الثابت', r.status === 201 && r.data.user.role === 'admin' && r.data.user.fullName === 'المدير الرئيسي' && r.data.user.displayName === 'المدير الرئيسي' && /^ADM-\d{3}$/.test(r.data.user.personCode) && r.data.user.personalPath === '/admin');
  const admin = r.cookie;
  r = await call('/api/users', { method: 'POST', cookie: admin, body: { fullName: 'عامل التأكيد الأول', username: 'worker1', password: 'worker-pass-1', role: 'confirmation' } });
  check('إضافة عامل تأكيد بالاسم الكامل والمعرف الثابت', r.status === 201 && r.data.user.fullName === 'عامل التأكيد الأول' && /^CONF-\d{3}$/.test(r.data.user.personCode));
  r = await call('/api/users', { method: 'POST', cookie: admin, body: { fullName: 'مشاهد قديم', username: 'viewer1', password: 'viewer-pass-1', role: 'viewer' } });
  check('الأدوار حاليًا مدير وعامل تأكيد فقط: إنشاء مشاهد مرفوض', r.status === 400);
  { // حساب مشاهد قديم موجود قبل القاعدة: يبقى محفوظًا ولا يُحذف، بلا صلاحيات
    const { DatabaseSync } = await import('node:sqlite');
    const { hashPassword } = await import('../src/auth.js');
    const legacyDb = new DatabaseSync(join(tmp, 'test.db'));
    legacyDb.prepare("INSERT INTO users(username,password_hash,role,active,created_at) VALUES('viewer1',?,'viewer',1,?)")
      .run(hashPassword('viewer-pass-1'), new Date().toISOString());
    legacyDb.close();
  }

  const csv = readFileSync(join(ROOT, 'sample-orders.csv'), 'utf8');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد CSV وهمي', r.data.inserted === 5, `inserted=${r.data.inserted}`);
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('منع التكرار عند إعادة الاستيراد الخارجي للمدير: إدخال مرة واحدة والموجود لا يتغير', r.data.inserted === 0 && (r.data.updated || 0) === 0 && r.data.duplicateSkipped === 5 && Array.isArray(r.data.rejected) && r.data.rejected.length === 0, JSON.stringify(r.data));

  r = await call('/api/bootstrap', { cookie: admin });
  check('البيانات والمنتجات', r.data.orders.length === 5 && r.data.products.length === 2,
    `orders=${r.data.orders.length} products=${r.data.products.length}`);
  check('الإحصائيات', r.data.stats.total === 5 && r.data.stats.confirmed === 2 && r.data.stats.confirmationRate === 40,
    `confirmed=${r.data.stats.confirmed} rate=${r.data.stats.confirmationRate}%`);
  const target = r.data.orders.find((o) => o.status === 'لم يتم الرد');

  r = await call('/api/login', { method: 'POST', body: { username: 'worker1', password: 'worker-pass-1' } });
  check('دخول العامل', r.status === 200);
  const worker = r.cookie;
  r = await call(`/api/orders/${target.id}`, { method: 'PATCH', cookie: worker, body: { status: 'مؤكدة', calls: '' } });
  check('عامل التأكيد يغيّر الحالة', r.status === 200 && r.data.order.status === 'مؤكدة');
  r = await call(`/api/orders/${target.id}/events`, { cookie: worker });
  check('سجل دورة الحياة مربوط بصاحبه بالاسم الكامل والمعرف لا اسم المستخدم',
    r.data.events.length >= 2 && r.data.events.some((e) => e.type === 'status' && e.to_value === 'مؤكدة'
      && e.actor_name === 'عامل التأكيد الأول' && e.actor === 'عامل التأكيد الأول'
      && /^CONF-\d{3}$/.test(e.actor_code) && e.actor_username === 'worker1' && e.actor_id > 0),
    `events=${JSON.stringify(r.data.events)}`);
  r = await call('/api/users', { cookie: worker });
  check('العامل لا يرى الأعضاء', r.status === 403);
  // حضور العمال لايف: نبضة العامل تجعله «نشط» عند المدير خلال 60 ثانية
  r = await call('/api/presence', { method: 'POST', cookie: worker, body: {} });
  const presenceBeat = r.status === 200 && r.data.ok === true;
  const workerForceRefresh = r.data.forceRefresh;
  r = await call('/api/presence', { method: 'POST', cookie: admin, body: {} });
  const adminForceRefresh = r.data.forceRefresh;
  r = await call('/api/users', { cookie: admin });
  const workerPresence = (r.data.users || []).find((u) => u.username === 'worker1');
  const adminPresence = (r.data.users || []).find((u) => u.username === 'admin');
  r = await call('/api/presence', { method: 'POST', body: {} });
  check('خانة نشط لايف: نبضة العامل تظهر نشطًا عند المدير وآخر نشاط محفوظ',
    presenceBeat && workerPresence?.online === true && !!workerPresence?.last_seen_at
      && workerPresence.seconds_ago <= 60 && adminPresence?.online === true && r.status === 401,
    `worker=${JSON.stringify(workerPresence)} noLogin=${r.status}`);
  check('نبضة الحضور وخانة نشط في الواجهة',
    readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8').includes("api('/api/presence'")
      && readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8').includes('data-presence='));
  // تحديث البيانات وحدها في الواجهة كل 5 دقائق: مؤقّت صامت في مكانه،
  // والجلب نفسه (bootstrap) قراءة فقط فلا يضاعف الطلبيات ولا يمسحها
  const appJsAuto = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const boot1 = await call('/api/bootstrap', { cookie: admin });
  const boot2 = await call('/api/bootstrap', { cookie: admin });
  const bootIds = (b) => (b.data.orders || []).map((o) => o.id).sort((x, y) => x - y).join(',');
  check('تحديث تلقائي كل 5 دقائق والجلب لا يضاعف ولا يمسح',
    appJsAuto.includes('setInterval(() => { void autoRefreshData(); }, 5 * 60 * 1000)')
      && appJsAuto.includes('await refresh(true)')
      && boot1.status === 200 && boot2.status === 200
      && bootIds(boot1) === bootIds(boot2)
      && new Set((boot2.data.orders || []).map((o) => o.id)).size === (boot2.data.orders || []).length,
    `orders=${(boot2.data.orders || []).length}`);
  // دورة مصادر صامتة كل 3 دقائق: ريكوست حرفي للشيت وشركة التوصيل
  // وAds Manager، وعرض في مكانه إن تغير شيء فقط بلا إعادة رسم إن لم
  // يتغير، فلا ينتبه صاحب الشغل أن الواجهة تحدثت ولا يحتاج رفراش.
  check('دورة مصادر كل 3 دقائق وعرض صامت بلا إعادة رسم عند عدم التغيّر',
    appJsAuto.includes('async function syncSourcesAutomatic(dueOnly = true)')
      && appJsAuto.includes("api('/api/sync/sheet', { method: 'POST', body: { dueOnly }")
      && appJsAuto.includes("api('/api/shipments/refresh', { method: 'POST', body: { dueOnly: true }")
      && appJsAuto.includes('pollMetaSpendAutomatic().catch(() => null)')
      && appJsAuto.includes('setInterval(() => { void syncSourcesAutomatic(true); }, 3 * 60 * 1000)')
      && appJsAuto.includes('const unchanged = silent && bootstrapRendered && signature === lastBootstrapSignature;')
      && appJsAuto.includes('if (unchanged) return;')
      && !appJsAuto.includes('syncChannelsAutomatic'));
  // رفراش إجباري مرة واحدة لكل الحسابات: حسابان مفتوحان (مدير وعامل
  // تأكيد) تصلهما نفس الإشارة مع النبضة، وإعادة جلبهما من قاعدة
  // البيانات تعطي نفس الطلبيات ونفس الأرقام المشتركة في نفس الوقت،
  // والواجهة تعلّمها منجزة لكل حساب بعد نجاح الجلب الصامت فقط.
  const bootWorker = await call('/api/bootstrap', { cookie: worker });
  check('رفراش إجباري مرة واحدة: نفس الإشارة لحسابين ونفس أرقام قاعدة البيانات',
    !!workerForceRefresh?.id && workerForceRefresh.id === adminForceRefresh?.id
      && workerForceRefresh.issuedAt === adminForceRefresh.issuedAt
      && bootWorker.status === 200 && bootIds(bootWorker) === bootIds(boot1)
      && Object.keys(bootWorker.data.stats || {}).length === 0
      && appJsAuto.includes('handleForceRefresh(r.forceRefresh)')
      && appJsAuto.includes('`forceRefresh:${state.user.id}`')
      && appJsAuto.includes('if (await autoRefreshData()) localStorage.setItem(key, signal.id)'),
    `signal=${JSON.stringify(workerForceRefresh)} adminTotal=${boot1.data.stats.total} workerTotal=${bootWorker.data.stats.total}`);
  r = await call('/api/delivery/services', { cookie: worker });
  check('عامل التأكيد لا يصل لشركة التوصيل', r.status === 403);

  r = await call('/api/login', { method: 'POST', body: { username: 'viewer1', password: 'viewer-pass-1' } });
  const viewer = r.cookie;
  r = await call(`/api/orders/${target.id}`, { method: 'PATCH', cookie: viewer, body: { status: 'ملغاة' } });
  check('المشاهد لا يعدّل', r.status === 403);
  r = await call('/api/stats', { cookie: viewer });
  check('حساب مشاهد قديم محفوظ بلا صلاحيات قراءة', r.status === 403, `status=${r.status}`);
  r = await call('/api/login', { method: 'POST', body: { username: 'admin', password: 'wrong' } });
  check('رفض كلمة مرور خاطئة', r.status === 401);
  // «مرفوعة» لا تُعيَّن يدويًا بلا شحنة فعلية (فخ محبوس مخفي)،
  // و«بدون حالة» زر يعمل فعلًا ثم تُعاد الحالة الأصلية.
  r = await call('/api/bootstrap', { cookie: admin });
  const uploadedCandidate = r.data.orders.find((o) => !['مؤكدة', 'مرفوعة لشركة التوصيل'].includes(o.status));
  const totalBeforeUpload = r.data.stats.total;
  const confirmedBeforeUpload = r.data.stats.confirmed;
  r = await call(`/api/orders/${uploadedCandidate.id}`, { method: 'PATCH', cookie: admin, body: { status: 'مرفوعة لشركة التوصيل' } });
  check('رفض تعليم طلبية كمرفوعة يدويًا بلا شحنة', r.status === 400, `status=${r.status}`);
  r = await call('/api/orders/bulk-status', { method: 'POST', cookie: admin,
    body: { orderIds: [uploadedCandidate.id], status: 'مرفوعة لشركة التوصيل' } });
  check('رفض المرفوعة جماعيًا أيضًا', r.status === 400, `status=${r.status}`);
  r = await call('/api/bootstrap', { cookie: admin });
  check('الطلبية باقية بحالتها والواردة والمؤكدة لم تتغيرا',
    r.data.orders.some((o) => o.id === uploadedCandidate.id && o.status === uploadedCandidate.status)
      && r.data.stats.total === totalBeforeUpload
      && r.data.stats.confirmed === confirmedBeforeUpload,
    `total=${r.data.stats.total} confirmed=${r.data.stats.confirmed}`);
  r = await call(`/api/orders/${uploadedCandidate.id}`, { method: 'PATCH', cookie: admin, body: { status: '' } });
  check('زر بدون حالة يعمل', r.status === 200 && r.data.order.status === '');
  r = await call(`/api/orders/${uploadedCandidate.id}`, { method: 'PATCH', cookie: admin, body: { status: uploadedCandidate.status } });
  check('إعادة الحالة الأصلية بعد بدون حالة', r.status === 200 && r.data.order.status === uploadedCandidate.status);
  const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  check('المرفوعة مخفية من صفوف جدول الطلبات فقط',
    /function filteredOrders\(\) \{[\s\S]*?if \(isUploadedOrder\(o\)\) return false;/.test(appJs)
      && appJs.includes("rows: adminIncoming.map((o) => orderRow(o, fmt(o.total || 0)))")
      && appJs.includes("const confirmedOrders = adminConfirmed;"));
  // السعر في الجدول: المنتج فوق والشحن تحته؛ وللشركة النهائي شامل الشحن (INCLD)
  const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
  check('الجدول بالتصميم القديم: الزبون/المنتج، الهاتف، المنطقة والفرعية، التاريخ، السعر، الحالة',
    appJs.includes("<th scope=\"col\">${L('الزبون / المنتج', 'Customer / Product')}</th>") && appJs.includes("<th scope=\"col\">${L('حالة الطلب', 'Order status')}</th>")
      && appJs.includes('function orderPriceParts(o)')
      && appJs.includes("L('سعر المنتج وحده', 'Product price only')")
      && appJs.includes("L('شحن', 'Shipping')"));
  check('عمود المنتج محليًا قائمة بمتغيرات منتج الطلبية وحده وعمود ملاحظات حر جديد',
    appJs.includes('function chosenCatalogVariant(o)')
      && appJs.includes('function orderCatalogProduct(o)')
      && appJs.includes('function localProductInput(o')
      && appJs.includes('function freeNotesInput(o')
      && appJs.includes('class="order-free-notes"')
      && appJs.includes('patch(Number(el.dataset.id), { order_notes: el.value }, { el })')
      && appJs.includes('const variants = product?.variants || [];')
      && appJs.includes('class="notes-inp order-variant-note"')
      && appJs.includes("<option value=\"\">${L('اختر المتغير', 'Choose variant')}</option>")
      && appJs.includes('لا متغيرات لهذا المنتج')
      && appJs.includes('يُضاف إلى وصف الشحنة عند الرفع مكان SKU')
      && !appJs.includes('placeholder="اختر المنتج أولًا"')
      && !appJs.includes('class="order-notes-inp"')
      && !appJs.includes('class="variant-inp"')
      && serverJs.includes('variantName: shipmentVariantName')
      && appJs.includes('id="st-colors"') && appJs.includes('id="st-sizes"'));
  check('خانة المنتج فارغة حتى تُملأ، والرفع يرسل المنتج المختار للشركة',
    serverJs.includes('اختر المتغير بمعرف SKU في خانة «المنتج» أولًا')
      && serverJs.includes('const shipmentDescription =')
      && serverJs.includes('description: `${shipmentDescriptionBase}')
      && appJs.includes('const noProduct = orders.filter'));
  const stylesCss = readFileSync(join(ROOT, 'public/styles.css'), 'utf8');
  check('جدول الطلبات بالشكل القديم وأعرض بنصف المسافة للحافة والأعمدة والأكشن باقية',
    stylesCss.includes('.orders-table-card{margin-inline:calc(-1 * max(10px,(100vw - var(--sidebar-w) - 1440px)/4 + 10px))}')
      && stylesCss.includes('@media(max-width:820px){.orders-scroll{display:none}.orders-table-card{margin-inline:0}}')
      && appJs.includes('card table-card orders-table-card${workQueue')
      && stylesCss.includes('.orders-scroll{width:100%;max-width:100%;overflow-x:auto}')
      && stylesCss.includes('.orders-scroll table{width:100%;min-width:0}')
      && stylesCss.includes('.icon-btn{width:36px;height:36px')
      && !stylesCss.includes('min-width:1760px')
      && !stylesCss.includes('#content{max-width:1600px}')
      && appJs.includes("<th scope=\"col\">${L('المنتج محليًا', 'Local product')}</th>")
      && appJs.includes('class="row-actions member-actions"'));
  check('خانات KPI متراصة masonry في نصف الصفحة وأفضل المنتجات في النصف الآخر',
    appJs.includes('<div class="dashboard-top${confirmationView || adminProduct ? \' confirmation-top\' : \'\'}">')
      && appJs.includes('<div class="grid kpi kpi-half kpi-masonry">')
      && appJs.includes("${confirmationView || adminProduct ? '' : bestProductsPanel}")
      && appJs.includes('function layoutKpiMasonry()')
      && appJs.includes("window.innerWidth <= 820 ? (drovia ? 1 : 2)")
      && appJs.includes('box.clientWidth >= 600 ? 3 : 2')
      && appJs.includes('cards.forEach((card, i) => colEls[i % cols].appendChild(card));')
      && stylesCss.includes('.dashboard-top{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)')
      && stylesCss.includes('.dashboard-top .grid.kpi.kpi-masonry{display:flex;gap:10px')
      && stylesCss.includes('.kpi-masonry-col{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:10px}')
      && appJs.includes('<div class="kpi-panel">')
      && appJs.includes('const adCostDenominator = adminDash ? adminIncoming.length : st.total;')
      && appJs.includes('<div class="kpi-cost-row">') && appJs.includes("${confirmationView ? '' : `<div class=\"kpi-cost-row\">")
      && appJs.includes("'كوست الإعلان'")
      && appJs.includes("'kpi-cost-card kpi-ad-cost'")
      && appJs.includes("'kpi-cost-card kpi-final-cost'")
      && appJs.indexOf("'kpi-cost-card kpi-ad-cost'") < appJs.indexOf("'kpi-cost-card kpi-final-cost'")
      && stylesCss.includes('.dashboard-top .kpi-cost-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)')
      && appJs.includes("'kpi-wide kpi-profit'")
      && appJs.indexOf("'kpi-cost-card kpi-final-cost'") < appJs.indexOf("'kpi-wide kpi-profit'")
      && stylesCss.includes('.dashboard-top .kpi-wide{width:100%')
      && stylesCss.includes('.dashboard-top .kpi-profit .kpi-num{font-size:37px')
      && stylesCss.includes('.dashboard-top .kpi-profit .kpi-label{font-size:16px')
      && stylesCss.includes('@media(max-width:820px)'));
  check('أفضل المنتجات: الواردة أولًا ثم التأكيد ثم التوصيل والأول بعلامة الأفضل',
    appJs.includes('const bestProducts = [...bestProductMap.values()]')
      && appJs.includes('.sort((a, b) => b.incoming - a.incoming')
      && appJs.includes('|| (b.confirmationRate ?? -1) - (a.confirmationRate ?? -1)')
      && appJs.includes('|| (b.deliveryRate ?? -1) - (a.deliveryRate ?? -1)')
      && appJs.includes("i === 0 ? ' <span class=\"best-flag\">⭐ الأفضل</span>' : ''")
      && appJs.includes('confirmationRate: rate1(row.confirmed, row.incoming)')
      && appJs.includes('deliveryRate: rate1(row.delivered, row.uploaded)')
      && appJs.includes('.slice(0, 3); // أفضل المنتجات: 3 الأولى فقط'));
  // خانة قيد التوصيل الآن: نحو الزبون فقط لحظيًا بلا فلتر فترة،
  // والمرتجع بأي صيغة والمسلّمة والمرفوضة لا تُحسب إطلاقًا
  const inTransitFn = new Function(`${appJs.match(/const NOT_TOWARD_CUSTOMER_SHIP_CODES = \[[^\]]*\];/)[0]}
    ${appJs.match(/const isInTransitShipment = [^;]+;/)[0]} return isInTransitShipment;`)();
  const inTransitCases = ['PKR', 'PKM', 'PKH', 'PKD', 'RITS', 'PRP', 'PRPD', 'BMT', 'BMR', 'STD', 'OTD', 'DEX', 'HTR']
    .map((status_code) => ({ status_code }));
  const finishedCases = ['DTR', 'RTS', 'OTR', 'RTRN', 'RCV', 'RJCT', ''].map((status_code) => ({ status_code }));
  check('قيد التوصيل الآن: نحو الزبون تُحسب والمرتجعة بأي صيغة لا تُحسب، بلا فترة',
    inTransitCases.every((x) => inTransitFn(x)) && finishedCases.every((x) => !inTransitFn(x))
      && appJs.includes('const cInTransitNow = companyScoped.filter(isInTransitShipment);')
      && appJs.includes("'الطلبات قيد التوصيل الآن'")
      && appJs.includes("periodText: 'الآن لحظيًا، لا حسب فلتر الفترة'")
      && appJs.includes('rows: cInTransitNow.map((x) => shipRow(x, priceOrDash(x.price)))'),
    `inTransit=${inTransitCases.filter((x) => inTransitFn(x)).length}/${inTransitCases.length}`);
  // جدول شحنات شركة التوصيل يعرض كل الشحنات قيد التوصيل دائمًا بلا فلتر
  // فترة، بينما خانات الأعداد cUploaded/cDelivered/cReturned حسب الفترة.
  // جدول «شحنات مرفوعة من المنصة» محذوف من الواجهة نهائيًا بطلب ميلود.
  check('الواجهة: جدول شحنات الشركة قيد التوصيل بلا فترة وبلا جدول مرفوعة من المنصة',
    !appJs.includes('شحنات مرفوعة من المنصة')
      && !appJs.includes('platformShipments')
      && appJs.includes('const cs = allCompany.filter((x) => towardCodes.has(x.status_code));')
      && !appJs.includes('const cs = [...new Map([...cUploaded, ...cDelivered, ...cReturned]')
      && appJs.includes('const cUploaded = allCompany.filter((x) => inPeriod(x.company_created_at, shipKpiPeriod));')
      && appJs.includes("const cDelivered = allCompany.filter((x) => x.status_code === 'DTR' && inPeriod(x.delivered_or_returned_date, shipKpiPeriod));")
      && appJs.includes("const shipKpiPeriod = confirmationView ? 'today' : state.shipPeriod;")
      && appJs.includes('شحنات شركة التوصيل — ${')
      && ['PKR','PKM','PKH','PKD','RITS','PRP','PRPD','BMT','BMR','STD','OTD','DEX','HTR']
        .every((c) => appJs.includes(`['${c}',`))
      && appJs.includes('TOWARD_CUSTOMER_SHIP_STATUSES')
      && appJs.includes('data-ship-status')
      && appJs.includes('قيد التوصيل <span class="n">${cs.length}</span>')
      && !appJs.includes('<option value="unpaid"'));
  check('المرفوعة شحنات الشركة الفعلية بتاريخ رفعها لا حساب مؤكدة ناقص كرسي',
    !appJs.includes('uploadedDisplay')
      && appJs.includes("const cUploaded = companyScoped.filter((x) => inPeriod(x.company_created_at, state.period));")
      && appJs.includes("const adminUploaded = cUploaded.filter((x) => x.status_code !== 'RJCT');")
      && appJs.includes('const uploadedCount = adminUploadedCount;')
      && appJs.includes('rows: [...adminUploaded.map((x) => shipRow(x,')
      && appJs.includes('adminUploaded.forEach((x) => { bestProductOf(bestShipmentName(x)).uploaded++; });')
      && appJs.includes("cUploadedCount, 'المرفوعة إلى الشركة في الفترة'")
      && appJs.includes('const adminUploadedCount = adminUploaded.length + manualUploaded.length'));
  check('خانة المنتج فيها كل متغير تفصيلي باسمه ليُختار معرفه الصحيح',
    appJs.includes('function companyProductSelect(o')
      && appJs.includes('const value = `variant:${v.id}`;')
      && appJs.includes('`${pr.sheet_name} — ${v.variant_name}`')
      && !appJs.includes('`SKU ${v.sku}`')
      && appJs.includes("en ? 'Choose variant by SKU' : 'اختر المتغير بمعرف SKU'"));
  check('تنظيف القيم القديمة من خانة المنتج والرفع يرفض بلا معرف SKU صريح',
    serverJs.includes('clearLegacyProductField20261219')
      && serverJs.includes('const explicitChoice =')
      && appJs.includes("المنتج المختار: <b>${esc(chosenProductOf(o)) || '—'}</b>")
      && !appJs.includes('skuOf(o)'));
  check('الرفع للشركة يرسل النهائي شامل شحن المنطقة INCLD',
    serverJs.includes('shipmentPrice: finalPriceFor(cand)')
      && serverJs.includes("priceTypeCode: 'INCLD'")
      && !serverJs.includes("priceTypeCode: 'EXCLD'")
      && serverJs.includes('Math.max(0, Number(order.price))'));
  // المؤكدة من أصل الواردة تشمل من رُفعت للشركة بعد تأكيدها
  const { computeStats } = await import('../src/orders.js');
  const cs = computeStats([
    { id: 1, status: 'مؤكدة', total: 100 }, { id: 2, status: 'مرفوعة لشركة التوصيل', total: 100 },
    { id: 3, status: 'لم يتم الرد', total: 100 }, { id: 4, status: 'ملغاة', total: 100 },
  ], []);
  check('المؤكدة تشمل المرفوعة بعد التأكيد', cs.total === 4 && cs.confirmed === 2 && cs.confirmationRate === 50,
    `confirmed=${cs.confirmed} rate=${cs.confirmationRate}%`);
  const cs2 = computeStats([
    { id: 1, status: 'مؤكدة', total: 100 }, { id: 2, status: 'مرفوعة لشركة التوصيل', total: 100 },
    { id: 3, status: 'مؤكدة', total: 100 }, { id: 4, status: 'مؤكدة', total: 100 },
    { id: 5, status: 'لم يتم الرد', total: 100 },
  ], [
    { order_id: 2, status_code: 'DTR' }, { order_id: 3, status_code: 'RTRN' },
  ]);
  check('نسبة التوصيل = المسلّمة ÷ المرفوعة', cs2.confirmed === 4 && cs2.confirmationRate === 80
    && cs2.delivered === 1 && cs2.deliveryRate === 50,
    `confirmed=${cs2.confirmed} confirmRate=${cs2.confirmationRate}% delivered=${cs2.delivered} deliveryRate=${cs2.deliveryRate}%`);
  // كل صيغ التأكيد شيء واحد حرفيًا: مؤكدة/طلب مؤكدة/تأكيدهما/تم التأكيد
  // تُحسب وتُعرض «مؤكدة» واحدة، و«غير مؤكدة» لا تُحسب، والنص الأصلي لا يتغير
  const { isConfirmedStatus, canonicalStatus } = await import('../src/orders.js');
  const variants = ['مؤكدة', 'طلب مؤكدة', 'تأكيدهما', 'تم التأكيد'];
  const cs3 = computeStats([
    ...variants.map((status, i) => ({ id: i + 1, status, total: 100 })),
    { id: 5, status: 'غير مؤكدة', total: 100 },
  ], []);
  const appJs2 = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  check('صيغ التأكيد كلها مؤكدة واحدة وغير مؤكدة لا تُحسب',
    variants.every((v) => isConfirmedStatus(v) && canonicalStatus(v) === 'مؤكدة')
      && !isConfirmedStatus('غير مؤكدة') && canonicalStatus('غير مؤكدة') === 'غير مؤكدة'
      && cs3.confirmed === 4 && cs3.confirmationRate === 80
      && cs3.byStatus['مؤكدة'] === 4 && !('تأكيدهما' in cs3.byStatus) && !('طلب مؤكدة' in cs3.byStatus)
      && appJs2.includes("st.includes('تاكيد')")
      && appJs2.includes('canonicalStatus(o.status) || \'بدون حالة\'')
      && appJs2.includes("(canonicalStatus(o.status) || 'بدون حالة') !== canonicalStatus(f.status)"),
    JSON.stringify({ confirmed: cs3.confirmed, rate: cs3.confirmationRate, byStatus: cs3.byStatus }));
  // الجلب المستحق لشحنات الشركة (كل 5 دقائق) متاح للمشاهد، وبدون بيانات شركة يُتخطى بهدوء
  r = await call('/api/shipments/refresh', { method: 'POST', cookie: viewer, body: { dueOnly: true } });
  check('جلب الشركة المستحق ممنوع للحساب القديم', r.status === 403, `status=${r.status}`);
  r = await call('/api/shipments/refresh', { method: 'POST', cookie: viewer, body: {} });
  check('حساب قديم لا يحدّث شركة التوصيل', r.status === 403, `status=${r.status}`);
  r = await call('/api/bootstrap', { cookie: admin });
  check('آخر جلب لشحنات الشركة في البيانات', 'companyLastSyncAt' in r.data);
  // الحذف الافتراضي: إخفاء جماعي من الجدول فقط، بلا حذف فعلي وبلا شواهد حذف،
  // والطلبية باقية في قاعدة البيانات ومحسوبة في الإحصائيات
  r = await call('/api/orders/bulk-hide', { method: 'POST', cookie: viewer, body: { orderIds: [target.id] } });
  check('المشاهد لا يخفي من الجدول', r.status === 403);
  r = await call('/api/bootstrap', { cookie: admin });
  const statsBeforeHide = r.data.stats;
  r = await call('/api/orders/bulk-hide', { method: 'POST', cookie: admin, body: { orderIds: [target.id] } });
  check('إخفاء جماعي من الجدول (حذف افتراضي)', r.status === 200 && r.data.count === 1 && r.data.hidden === true,
    `count=${r.data.count}`);
  r = await call('/api/bootstrap', { cookie: admin });
  const hiddenOrder = r.data.orders.find((o) => o.id === target.id);
  check('المخفية باقية في القاعدة ومحسوبة في الإحصائيات',
    r.data.orders.length === 5 && hiddenOrder?.hidden_from_table === 1
      && r.data.stats.total === statsBeforeHide.total && r.data.stats.confirmed === statsBeforeHide.confirmed
      && r.data.stats.confirmationRate === statsBeforeHide.confirmationRate,
    `orders=${r.data.orders.length} total=${r.data.stats.total} confirmed=${r.data.stats.confirmed}`);
  { // إعادة فتح قاعدة البيانات (كما بعد إعادة التشغيل/النشر): الإخفاء باقٍ
    const { openDb: reopenDb } = await import('../src/db.js');
    const db2 = reopenDb(join(tmp, 'test.db'));
    const row = db2.prepare('SELECT hidden_from_table FROM orders WHERE id=?').get(target.id);
    const tomb = db2.prepare('SELECT COUNT(*) AS n FROM deleted_orders').get().n;
    check('الإخفاء يبقى بعد إعادة فتح القاعدة وبلا شواهد حذف', row?.hidden_from_table === 1 && tomb === 0,
      `hidden=${row?.hidden_from_table} tombstones=${tomb}`);
    db2.close();
  }
  const appJsHide = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  check('الواجهة: حذف افتراضي فردي لكل طلبية وبلا زر إخفاء المحددة أو إظهار المخفية والجدول يستثني المخفية',
    appJsHide.includes('hide-btn') && appJsHide.includes('حذف افتراضي من الجدول فقط')
      && !appJsHide.includes('إخفاء المحددة من الجدول') && !appJsHide.includes('bulk-hide-btn')
      && !appJsHide.includes('toggle-hidden')
      && appJsHide.includes('o.hidden_from_table && !state.showHidden')
      && appJsHide.includes("'/api/orders/bulk-hide'"));
  // أول فتح: هيكل تحميل فوري في index.html وهيكل اللوحة قبل البيانات،
  // فلا صفحة بيضاء أثناء انتظار bootstrap
  const indexHtmlBoot = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
  check('الواجهة: لا أزرار تحديث فوري في الشريط العلوي والإعدادات أقسام منظمة',
    !indexHtmlBoot.includes('refresh-meta-btn') && !indexHtmlBoot.includes('id="sync-btn"')
      && !indexHtmlBoot.includes('refresh-company-btn') && !indexHtmlBoot.includes('top-refresh')
      && !appJsHide.includes('topRefresh') && !appJsHide.includes('refresh-meta-btn')
      && appJsHide.includes('settings-layout') && appJsHide.includes('data-settings-nav')
      && appJsHide.includes('id="settings-general"') && appJsHide.includes('id="settings-channels"')
      && appJsHide.includes('id="settings-apps"') && appJsHide.includes('id="settings-members"')
      && appJsHide.includes('id="settings-studies"')
      && appJsHide.includes("href=\"${routeFor('channels')}\"") && appJsHide.includes("href=\"${routeFor('apps')}\"")
      && appJsHide.includes("href=\"${routeFor('members')}\""));
  check('الواجهة: هيكل تحميل فوري للمسار نفسه ولا صفحة بيضاء عند أول فتح',
    indexHtmlBoot.includes('id="boot"') && indexHtmlBoot.includes('/boot-skeleton.js?v=373')
      && readFileSync(join(ROOT, 'frontend-src/boot-route.js'), 'utf8').includes("orders:'الطلبيات'")
      && !readFileSync(join(ROOT, 'frontend-src/boot-skeleton.js'), 'utf8').includes('boot-filters') && !indexHtmlBoot.includes('boot-spin')
      && !indexHtmlBoot.includes('boot-counter')
      && !indexHtmlBoot.includes('<b id="page-title">نظرة عامة</b>')
      && indexHtmlBoot.includes('class="korvex-loading-logo dorvilo-logo-img"') && /\/brand\.css\?v=\d+/.test(indexHtmlBoot) && indexHtmlBoot.includes('<title>KORVEX — لوحة تحكم البزنس</title>') && !indexHtmlBoot.includes('dorvilo-logo.png')
      && appJsHide.includes('function hideBoot()') && appJsHide.includes('function routeSkeletonHtml')
      && appJsHide.includes('renderRouteSkeleton();')
      && appJsHide.indexOf('renderRouteSkeleton();', appJsHide.indexOf('async function loadApp'))
        < appJsHide.indexOf('await refresh(false, prefetchedBootstrap);', appJsHide.indexOf('async function loadApp')));
  { // انحدار حي: init() أول تحميل كما في المتصفح لا تستعمل متغيرًا غير معرّف
    const initBody = appJsHide.slice(appJsHide.indexOf('async function init()'),
      appJsHide.indexOf('function showAuth('));
    check('الواجهة: أول تحميل init يجلب bootstrap دون prefetchedBootstrap غير معرّف',
      initBody.includes("await apiRetry('/api/bootstrap')")
        && !initBody.includes('prefetchedBootstrap'));
    // انحدار حي: أول رسم لصفحة منتج كان يستعمل adminEn قبل تعريفه
    // (TDZ) فيوقف تحميل المنصة كله بـCannot access before initialization
    const dashBody = appJsHide.slice(appJsHide.indexOf('function renderDashboard()'));
    const adminEnDecl = dashBody.indexOf("const adminEn = adminDash && state.adminLang === 'en';");
    const productWorkUse = dashBody.indexOf('buildWorkOrders(state.product, adminEn)');
    check('الواجهة: أول تحميل renderDashboard يعرّف adminEn قبل استعماله',
      adminEnDecl >= 0 && productWorkUse > adminEnDecl);
  }
  // جدول الطلبات وشريط حالات ما قبل الشحن يعرضان كل الطلبات/المنتجات
  // بغض النظر عن الفترة المحددة (scopedAll/filteredOrders بلا inPeriod)،
  // بينما خانات الإحصائيات st تبقى حسب الفترة (scoped). الشريط يستثني
  // المحذوفة افتراضيًا من أعداده وفلترته، وتعود عند إظهار المخفية.
  check('الواجهة: جدول وشريط المدير بنفس فلتر الفترة، وغير المدير كل الوقت، والإحصائيات حسب الفترة',
    appJsHide.includes('const stripByStatus = {}')
      && appJsHide.includes('(!isAdmin() || inPeriod(incomingDate(o), state.period))')
      && appJsHide.includes('if (isAdmin() && !inPeriod(incomingAt(o), state.period)) return false;')
      && appJsHide.includes('const orders = filteredOrders();')
      && appJsHide.includes('Object.entries(stripByStatus)')
      && !appJsHide.includes('Object.entries(st.byStatus)')
      && appJsHide.includes('const scoped = scopedAll.filter((o) => inPeriod(incomingDate(o), state.period));')
      && appJsHide.includes('const st = statsOf(scoped);'));
  r = await call('/api/orders/bulk-hide', { method: 'POST', cookie: admin, body: { orderIds: [target.id], hidden: false } });
  check('إظهار المخفية في الجدول من جديد', r.status === 200 && r.data.count === 1 && r.data.hidden === false);
  r = await call('/api/bootstrap', { cookie: admin });
  check('المُظهَرة عادت ظاهرة وبقيت محسوبة',
    r.data.orders.find((o) => o.id === target.id)?.hidden_from_table === 0 && r.data.stats.total === 5);
  { // الملغاة تُخفى افتراضيًا وحدها بعد 24 ساعة من إلغائها، بلا حذف
    // حقيقي وتبقى في الإحصائيات؛ قبلها ظاهرة، والخروج من الإلغاء
    // يمسح الختم فالإلغاء الجديد يبدأ عدّادًا جديدًا
    const { openDb: openTmpDb, addEvent: addTmpEvent } = await import('../src/db.js');
    const { upsertOrders: upsertTmp, rowToOrder: rowTmp,
      autoHideCancelledOrders, computeStats: statsTmp } = await import('../src/orders.js');
    const tmpDb = openTmpDb(join(tmp, 'cancel-hide.db'));
    const mkRow = (phone, status) => rowTmp(['24/12 - 10H : 00M', 'منتج', 'زبون', phone,
      'طرابلس', 'طرابلس', '1', '', 100, 15, 115, status, '', ''], 2);
    upsertTmp(tmpDb, [mkRow('0911111111', ''), mkRow('0922222222', 'ملغاة'),
      mkRow('0933333333', 'مؤكدة')], { source: 'channel', insertOnly: true });
    const byPhone = Object.fromEntries(tmpDb.prepare('SELECT id, phone FROM orders').all()
      .map((o) => [o.phone, o.id]));
    const t0 = new Date('2026-12-24T12:00:00Z');
    tmpDb.prepare("UPDATE orders SET status='ملغاة', updated_at=? WHERE id=?")
      .run(t0.toISOString(), byPhone['0911111111']);
    addTmpEvent(tmpDb, byPhone['0911111111'],
      { type: 'status', from: '', to: 'ملغاة', source: 'manual', actor: 'worker' });
    tmpDb.prepare("UPDATE order_events SET created_at=? WHERE order_id=? AND type='status'")
      .run(t0.toISOString(), byPhone['0911111111']);
    tmpDb.prepare("UPDATE order_events SET created_at=? WHERE order_id=? AND type='created'")
      .run(t0.toISOString(), byPhone['0922222222']);
    const hiddenOf = (phone) => tmpDb.prepare(
      'SELECT hidden_from_table, cancelled_at FROM orders WHERE phone=?').get(phone);
    let sweep = autoHideCancelledOrders(tmpDb, new Date(t0.getTime() + 23 * 3600e3));
    check('ملغاة قبل 24 ساعة: ظاهرة وختم الإلغاء محفوظ',
      sweep.hidden === 0 && hiddenOf('0911111111').hidden_from_table === 0
        && hiddenOf('0911111111').cancelled_at === t0.toISOString()
        && hiddenOf('0922222222').hidden_from_table === 0,
      JSON.stringify(sweep));
    sweep = autoHideCancelledOrders(tmpDb, new Date(t0.getTime() + 24 * 3600e3 + 1000));
    const tmpStats = statsTmp(tmpDb.prepare('SELECT * FROM orders').all(), []);
    check('ملغاة بعد 24 ساعة: مخفية افتراضيًا وباقية في القاعدة والإحصائيات',
      sweep.hidden === 2 && hiddenOf('0911111111').hidden_from_table === 1
        && hiddenOf('0922222222').hidden_from_table === 1
        && hiddenOf('0933333333').hidden_from_table === 0
        && tmpStats.total === 3 && tmpStats.cancelled === 2,
      JSON.stringify({ sweep, total: tmpStats.total, cancelled: tmpStats.cancelled }));
    tmpDb.prepare("UPDATE orders SET status='مؤكدة', hidden_from_table=0 WHERE id=?")
      .run(byPhone['0911111111']);
    sweep = autoHideCancelledOrders(tmpDb, new Date(t0.getTime() + 30 * 3600e3));
    check('الخروج من الإلغاء يمسح الختم ولا إخفاء',
      sweep.cleared === 1 && sweep.hidden === 0
        && hiddenOf('0911111111').cancelled_at === null
        && hiddenOf('0911111111').hidden_from_table === 0,
      JSON.stringify(sweep));
    tmpDb.close();
  }
  { // تأكيد الشيت يُحفظ في قاعدة البيانات ويظهر في المؤكدة (2026-12-26):
    // طلبية دخلت بلا حالة ثم صارت مؤكدة في عمود حالة الطلب بالشيت،
    // فالسحب التالي يحفظها مؤكدة دون لمس أي حقل آخر، والملغاة لا
    // تُبعث، وحالة شيت غير مؤكدة لا تكتب فوق مؤكدة محفوظة.
    const { openDb: openTmpDb2 } = await import('../src/db.js');
    const { upsertOrders: upsertTmp2, rowToOrder: rowTmp2,
      computeStats: statsTmp2 } = await import('../src/orders.js');
    const tmpDb2 = openTmpDb2(join(tmp, 'sheet-confirmed.db'));
    const mkRow2 = (phone, status, total = 115) => rowTmp2(['26/12 - 10H : 00M',
      'منتج', 'زبون', phone, 'طرابلس', 'طرابلس', '1', '', 100, 15, total, status, '', ''], 2);
    upsertTmp2(tmpDb2, [mkRow2('0911111111', ''), mkRow2('0922222222', 'ملغاة')],
      { source: 'channel', insertOnly: true });
    const repull = upsertTmp2(tmpDb2,
      [mkRow2('0911111111', 'تم التأكيد', 999), mkRow2('0922222222', 'مؤكدة')],
      { source: 'channel', insertOnly: true });
    const saved = Object.fromEntries(tmpDb2.prepare(
      'SELECT phone, status, total FROM orders').all().map((o) => [o.phone, o]));
    const tmpStats2 = statsTmp2(tmpDb2.prepare('SELECT * FROM orders').all(), []);
    check('مؤكدة الشيت حُفظت في قاعدة البيانات وتُحسب مؤكدة، وباقي الحقول والملغاة كما هي',
      repull.statusChanged === 1 && saved['0911111111'].status === 'مؤكدة'
        && saved['0911111111'].total === 115 && saved['0922222222'].status === 'ملغاة'
        && tmpStats2.confirmed === 1,
      JSON.stringify({ repull, saved, confirmed: tmpStats2.confirmed }));
    const repull2 = upsertTmp2(tmpDb2, [mkRow2('0911111111', 'لم يتم الرد')],
      { source: 'channel', insertOnly: true });
    check('حالة شيت غير مؤكدة لا تكتب فوق مؤكدة محفوظة',
      repull2.statusChanged === 0
        && tmpDb2.prepare("SELECT status FROM orders WHERE phone='0911111111'").get().status === 'مؤكدة');
    check('تعريفات تواريخ الأحداث: واردة بدخول النظام ومؤكدة بتأكيدها (v293)',
      appJsHide.includes('const incomingAt = (o) => o.created_at || o.day;')
        && appJsHide.includes('o.confirmed_at || o.day || o.created_at')
        && appJsHide.includes('function periodOrdersSummary(allOrders, period)')
        && appJsHide.includes('const adminSummary = periodOrdersSummary(scopedAll, state.period);')
        && appJsHide.includes('const adminConfirmed = adminSummary.confirmed;')
        && appJsHide.includes('state.period);')
        && appJsHide.includes('inPeriod(x.company_created_at, state.period)')
        && appJsHide.includes('inPeriod(x.delivered_or_returned_date, state.period)')
        && !appJsHide.includes('uploadedDisplay(scoped')
        && appJsHide.includes('نفس فترة الرئيسية')
        && appJsHide.includes('مؤكدة بانتظار الرفع')
        && appJsHide.includes('الكل (كل الوقت)')
        && appJsHide.includes('طابور العمل الظاهر تحت كل الوقت'));
    // خانات الرئيسية v293: فترة بحد علوي، Meta بنطاق صريح مطابق،
    // مستحق ناقص «—»، وكوست بلا إنفاق منسوب «—» لا $0
    const serverJs292 = readFileSync(join(ROOT, 'server.js'), 'utf8');
    check('خانات الرئيسية: حد علوي للفترة ونطاق Meta صريح ومستحق/كوست صادقان (v293)',
      appJsHide.includes('const parsePeriodDate')
        && appJsHide.includes('return d >= start && d < end;')
        && appJsHide.includes('const dueDisplay = (v) => companyDueKnown ? fmt(v) :')
        && appJsHide.includes('const adCostUsd = adCostDenominator && profitAdSpendKnown')
        && serverJs292.includes('function metaRangeForPreset(preset, from =')
        && serverJs292.includes('const metaSnapshotKey = (preset, from =')
        && serverJs292.includes('time_range=${encodeURIComponent(JSON.stringify(metaRange))}'));
    { // مثال ميلود حرفيًا: دخلت أمس وتأكدت اليوم ورفعت اليوم
      const today = new Date(); today.setHours(12, 0, 0, 0);
      const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
      const summaryFn = new Function('state', `
        const normDigits = (v) => String(v ?? '');
        ${appJsHide.slice(appJsHide.indexOf('const normStatus'), appJsHide.indexOf('// بحث واحد'))}
        ${appJsHide.slice(appJsHide.indexOf('function isConfirmedStatus'), appJsHide.indexOf('const isNoAnswerStatus'))}
        ${appJsHide.slice(appJsHide.indexOf('function periodStart'), appJsHide.indexOf('function periodBar'))}
        return periodOrdersSummary;`)({ adminCustomFrom: '', adminCustomTo: '' });
      const ev = summaryFn([
        { id: 1, day: '2020-01-01', created_at: yesterday.toISOString(),
          confirmed_at: today.toISOString(), status: 'مرفوعة لشركة التوصيل' },
        { id: 2, day: yesterday.toISOString().slice(0, 10), created_at: today.toISOString(),
          confirmed_at: null, status: '' },
      ], 'today');
      check('مثال التواريخ: واردة اليوم بدخول النظام ومؤكدة اليوم بتأكيدها ولو دخلت أمس',
        ev.incomingCount === 1 && ev.incoming[0].id === 2
          && ev.confirmedCount === 1 && ev.confirmed[0].id === 1
          && ev.uploadedCount === 1 && ev.waitingCount === 0,
        JSON.stringify(ev));
      const savedConfirmedAt = tmpDb2.prepare(
        "SELECT confirmed_at, created_at FROM orders WHERE phone='0911111111'").get();
      check('تأكيد الشيت سجّل confirmed_at في قاعدة البيانات',
        !!savedConfirmedAt.confirmed_at && savedConfirmedAt.confirmed_at >= savedConfirmedAt.created_at,
        JSON.stringify(savedConfirmedAt));
    }
    tmpDb2.close();
    // v294: ترميم confirmed_at التاريخي — 324 مؤكدة آخر 3 أيام
    // ونسبة 395.1% كانت ختم ملء رجعي حديثًا لكل المرفوعة تاريخيًا.
    const { repairConfirmedAtBackfill, CONFIRMED_AT_REPAIR_KEY } =
      await import('../src/db.js');
    const tmpDb3 = openTmpDb2(join(tmp, 'confirmed-repair.db'));
    const ins3 = tmpDb3.prepare(`INSERT INTO orders
      (dedupe_key, day, product, customer_name, phone, status, created_at, updated_at, confirmed_at)
      VALUES(?,?,?,?,?,?,?,?,?)`);
    const ev3 = tmpDb3.prepare(`INSERT INTO order_events
      (order_id, type, from_value, to_value, source, actor, created_at) VALUES(?,?,?,?,?,?,?)`);
    const oldId = Number(ins3.run('old1', '2026-11-10', 'منتج', 'زبون', '0911',
      'مرفوعة لشركة التوصيل', '2026-12-24T10:00:00.000Z',
      '2026-12-26T09:00:00.000Z', '2026-12-26T09:00:00.000Z').lastInsertRowid);
    ev3.run(oldId, 'created', '', 'مرفوعة لشركة التوصيل', 'channel', '',
      '2026-12-24T10:00:00.000Z');
    const genuineId = Number(ins3.run('gen1', '2026-12-20', 'منتج', 'زبون', '0922',
      'مؤكدة', '2026-12-20T10:00:00.000Z', '2026-12-26T12:00:00.000Z',
      '2026-12-26T12:00:00.000Z').lastInsertRowid);
    ev3.run(genuineId, 'status', '', 'مؤكدة', 'manual', 'مدير',
      '2026-12-26T12:00:00.000Z');
    tmpDb3.prepare('DELETE FROM settings WHERE key = ?').run(CONFIRMED_AT_REPAIR_KEY);
    const rep3 = repairConfirmedAtBackfill(tmpDb3);
    const oldAfter = tmpDb3.prepare('SELECT confirmed_at FROM orders WHERE id = ?')
      .get(oldId).confirmed_at;
    const genuineAfter = tmpDb3.prepare('SELECT confirmed_at FROM orders WHERE id = ?')
      .get(genuineId).confirmed_at;
    check('ترميم confirmed_at: القديمة بيوم الشيت والحقيقية تبقى (v294)',
      rep3.changed === 1 && oldAfter === '2026-11-10T00:00:00.000Z'
        && genuineAfter === '2026-12-26T12:00:00.000Z'
        && repairConfirmedAtBackfill(tmpDb3).already === true,
      JSON.stringify({ rep3, oldAfter, genuineAfter }));
    // v295: اليوم 47 مؤكدة/335.7% — استعادة جماعية اليوم لمرفوعة
    // قديمة، وملاحظة شيت اليوم لقديمة، وختم نسبة بلا حدث، كلها ليست
    // تأكيد اليوم؛ والتأكيد اليدوي الحقيقي اليوم بلا دليل سابق يبقى.
    const restoredId = Number(ins3.run('rest1', '2026-11-01', 'منتج', 'زبون', '0933',
      'مرفوعة لشركة التوصيل', '2026-11-01T10:00:00.000Z',
      '2026-12-26T09:00:00.000Z', '2026-12-26T09:00:00.000Z').lastInsertRowid);
    ev3.run(restoredId, 'status', 'مزال يتشاور', 'مرفوعة لشركة التوصيل', 'bulk', 'مدير',
      '2026-12-26T09:00:00.000Z');
    try { tmpDb3.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, company_created_at, updated_at)
      VALUES(?,?,?,?,?)`).run('N1', `ORD-${restoredId}`, 'PKH', '2026-11-05T10:00:00.000Z', '2026-11-05T10:00:00.000Z'); } catch {}
    const sheetOldId = Number(ins3.run('sheetold', '2026-11-02', 'منتج', 'زبون', '0944',
      'مؤكدة', '2026-11-02T10:00:00.000Z',
      '2026-12-26T09:00:00.000Z', '2026-12-26T09:00:00.000Z').lastInsertRowid);
    ev3.run(sheetOldId, 'status', '', 'مؤكدة', 'channel', '', '2026-12-26T09:00:00.000Z');
    const stampId = Number(ins3.run('stamp1', '2026-11-03', 'منتج', 'زبون', '0955',
      'مؤكدة', '2026-11-03T10:00:00.000Z',
      '2026-12-26T09:00:00.000Z', '2026-12-26T09:00:00.000Z').lastInsertRowid);
    const rep295 = repairConfirmedAtBackfill(tmpDb3, { force: true });
    const atOf = (id) => tmpDb3.prepare('SELECT confirmed_at FROM orders WHERE id = ?').get(id).confirmed_at;
    check('ترميم v295: الاستعادة وملاحظة الشيت والختم ليست تأكيد اليوم والحقيقي يبقى',
      atOf(restoredId) === '2026-11-01T00:00:00.000Z'
        && atOf(sheetOldId) === '2026-11-02T00:00:00.000Z'
        && atOf(stampId) === '2026-11-03T00:00:00.000Z'
        && atOf(genuineId) === '2026-12-26T12:00:00.000Z'
        && rep295.changed === 3,
      JSON.stringify({ rep295, restored: atOf(restoredId), sheetOld: atOf(sheetOldId), stamp: atOf(stampId) }));
    tmpDb3.close();
  }
  // الواجهة: لا أيقونة حذف نهائي عند كل طلبية؛ الحذف النهائي جماعي
  // للمدير فقط، والحذف الافتراضي الفردي 🙈 باقٍ كما هو.
  check('الواجهة: لا حذف نهائي فردي والحذف الجماعي والافتراضي باقيان',
    !appJsHide.includes('class="icon-btn delete-btn"') && !appJsHide.includes("'.delete-btn'") && !appJsHide.includes('🗑')
      && appJsHide.includes('bulk-delete-btn') && appJsHide.includes('حذف المحددة')
      && appJsHide.includes("'/api/orders/bulk-delete'")
      && appJsHide.includes('hide-btn') && appJsHide.includes('🙈'));
  // الحذف نهائي من قاعدة البيانات ولا تعود الطلبية مع إعادة الاستيراد/سحب القنوات
  r = await call('/api/orders/bulk-delete', { method: 'POST', cookie: admin, body: { orderIds: [target.id] } });
  check('حذف جماعي فعلي', r.status === 200 && r.data.count === 1, `count=${r.data.count}`);
  r = await call(`/api/orders/${target.id}/events`, { cookie: admin });
  check('هيستوري المحذوفة غير موجود بعد حذفها نهائيًا', r.status === 404, `status=${r.status}`);
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('المحذوفة لا تعود عند إعادة الاستيراد', r.data.inserted === 0 && r.data.deletedSkipped === 1,
    `inserted=${r.data.inserted} deletedSkipped=${r.data.deletedSkipped}`);
  r = await call('/api/bootstrap', { cookie: admin });
  check('المحذوفة غائبة من البيانات', r.data.orders.length === 4 && !r.data.orders.some((o) => o.id === target.id),
    `orders=${r.data.orders.length}`);
  const another = r.data.orders[0];
  r = await call(`/api/orders/${another.id}`, { method: 'PATCH', cookie: admin, body: { variant: 'أسود/xl' } });
  check('اختيار المقاس/اللون يُحفظ في الطلبية', r.status === 200 && r.data.order.variant === 'أسود/xl',
    `variant=${r.data.order?.variant}`);
  r = await call(`/api/orders/${another.id}`, { method: 'DELETE', cookie: admin });
  check('حذف فردي فعلي', r.status === 200 && r.data.count === 1, `count=${r.data.count}`);
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('المحذوفة فرديًا لا تعود أيضًا', r.data.inserted === 0 && r.data.deletedSkipped === 2,
    `inserted=${r.data.inserted} deletedSkipped=${r.data.deletedSkipped}`);
  // محاكاة سحب قناة بيع: نفس الصفوف بعد الحذف لا تُدخل من جديد، وصف جديد يدخل
  const { openDb, setSetting } = await import('../src/db.js');
  const { channelRowsToOrders, upsertOrders, deleteOrders, rowToOrder, csvToOrders,
    planDuplicateOrderCleanup, cleanupDuplicateOrders, CONFIRM_PHONE_ONCE_KEY,
    CONFIRM_PHONE_ONCE_PHONE, planConfirmOrderByPhone, confirmOrderByPhone,
    planTodayDuplicateCounts, fixTodayDuplicateCounts } = await import('../src/orders.js');
  const chDb = openDb(join(tmp, 'channel.db'));
  const channel = { id: 7, name: 'قناة اختبار', start_row: 2 };
  const header = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity', 'Variant', 'price', 'delevery', 'total', 'حالة الطلب'];
  const row1 = ['19/12 - 10H: 00M', 'منتج', 'زبون وهمي', '0911111111', 'طرابلس', 'طرابلس', 1, 'أسود/xl', 85, 15, 100, 'مؤكدة'];
  const pull1 = upsertOrders(chDb, channelRowsToOrders([header, row1], channel), { source: 'channel', insertOnly: true });
  const chOrder = chDb.prepare('SELECT id FROM orders').get();
  const removed = deleteOrders(chDb, [chOrder.id], 'admin');
  const pull2 = upsertOrders(chDb, channelRowsToOrders([header, row1], channel), { source: 'channel', insertOnly: true });
  const left = chDb.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  const tombstones = chDb.prepare('SELECT COUNT(*) AS n FROM deleted_orders').get().n;
  check('سحب القناة لا يعيد المحذوفة', pull1.inserted === 1 && removed === 1 && pull2.inserted === 0
    && pull2.deletedSkipped === 1 && left === 0 && tombstones === 3,
    `pull2.inserted=${pull2.inserted} deletedSkipped=${pull2.deletedSkipped} left=${left} tombstones=${tombstones}`);
  const row2 = ['19/12 - 11H: 00M', 'منتج', 'زبون آخر', '0922222222', 'طرابلس', 'طرابلس', 2, 'أزرق/l', 120, 0, 120, 'مؤكدة'];
  const pull3 = upsertOrders(chDb, channelRowsToOrders([header, row1, row2], channel), { source: 'channel', insertOnly: true });
  check('طلبية جديدة من القناة تدخل عاديًا', pull3.inserted === 1 && pull3.deletedSkipped === 1,
    `inserted=${pull3.inserted} deletedSkipped=${pull3.deletedSkipped}`);
  const chRow = chDb.prepare("SELECT variant, price, delevery, total, quantity, notes FROM orders WHERE phone = '0922222222'").get();
  check('أعمدة الشيت Variant/price/delevery/total تُقرأ وتُحفظ', chRow.variant === 'أزرق/l' && chRow.price === 120
    && chRow.delevery === 0 && chRow.total === 120 && chRow.quantity === 2 && chRow.notes === '',
    JSON.stringify(chRow));
  const pull4 = upsertOrders(chDb,
    channelRowsToOrders([header, row2, row1], { id: 99, name: 'قناة معاد ربطها', start_row: 2 }),
    { source: 'channel', insertOnly: true });
  const ghostBack = chDb.prepare("SELECT COUNT(*) AS n FROM orders WHERE phone = '0911111111'").get().n;
  check('المحذوفة لا تعود بتغيّر الصف أو إعادة ربط القناة', pull4.deletedSkipped === 1 && ghostBack === 0,
    `deletedSkipped=${pull4.deletedSkipped} ghostBack=${ghostBack}`);
  // انزياح صفوف الشيت لا يكرّر، ونفس الهاتف والمنتج لا يمر ثانية
  // أبدًا، والناقص لا يكتمل من سحب جديد: قاعدة البيانات كما هي
  const rowA = ['20/12 - 10H: 5M', 'منتج انزياح', 'أ', '0911111111', 'طرابلس', 'طرابلس', 1, '', 320, 15, 335];
  const rowB = ['20/12 - 11H: 5M', 'منتج انزياح', 'ب', '0922222222', 'بنغازى', 'الكيش', 1, '', 320, 25, 345];
  const ch2 = { id: 8, name: 'قناة انزياح', start_row: 2 };
  upsertOrders(chDb, channelRowsToOrders([header, rowA, rowB], ch2), { source: 'channel', insertOnly: true });
  const shifted = upsertOrders(chDb, channelRowsToOrders([header, rowB], ch2), { source: 'channel', insertOnly: true });
  const repeat = upsertOrders(chDb, channelRowsToOrders([header, rowB, rowB], ch2), { source: 'channel', insertOnly: true });
  const bCount = chDb.prepare("SELECT COUNT(*) AS n FROM orders WHERE phone = '0922222222' AND channel_id = 8").get().n;
  check('انزياح صفوف الشيت لا يكرّر ونفس الهاتف والمنتج لا يمر ثانية',
    shifted.inserted === 0 && repeat.inserted === 0 && repeat.duplicateSkipped === 2 && bCount === 1,
    `shifted=${shifted.inserted} repeat=${repeat.inserted} bCount=${bCount}`);
  const rowInc = ['20/12 - 12H: 5M', 'منتج انزياح', 'ج', '0933333333', '', '', 2, '', '', '', ''];
  const rowFull = ['20/12 - 12H: 5M', 'منتج انزياح', 'ج', '0933333333', 'مصراتة', 'مصراتة', 2, 'أسود/xl', 640, 0, 640];
  upsertOrders(chDb, channelRowsToOrders([header, rowB, rowB, rowInc], ch2), { source: 'channel', insertOnly: true });
  const completed = upsertOrders(chDb, channelRowsToOrders([header, rowB, rowB, rowFull], ch2), { source: 'channel', insertOnly: true });
  const cRow = chDb.prepare("SELECT wilaya, variant, price, delevery, total FROM orders WHERE phone = '0933333333'").get();
  check('سحب الشيت لا يكمل ولا يغيّر الموجود: قاعدة البيانات كما هي',
    completed.inserted === 0 && completed.updated === 0 && completed.duplicateSkipped === 3
    && !cRow.wilaya && !cRow.variant && cRow.price === null && !cRow.total, JSON.stringify(cRow));
  const { headerIndexMap, parseSheetDate } = await import('../src/orders.js');
  const mapFee = headerIndexMap(['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity', 'Variant', 'prix', 'deleveryPrice', 'total']);
  const mapName = headerIndexMap(['Date', 'product name', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity', 'Variant', 'price', 'delevery', 'total']);
  check('تعيين العناوين لا يخلط deleveryPrice/price ولا اسم المنتج/الزبون',
    mapFee.delevery === 9 && mapFee.total === 10 && mapFee.price === undefined
    && mapName.product === 1 && mapName.customer_name === 2, JSON.stringify({ mapFee, mapName }));
  const arRow = channelRowsToOrders([header,
    ['20/12 - 10H: 5M', 'منتج', 'زبون', '٠٩٣٥٩٨٧٨٤٨', 'طرابلس', 'طرابلس', '٢', 'أسود', '٣٢٠', '٢٥', '٣٤٥']], ch2)[0];
  check('الأرقام العربية وتاريخ ISO يُقرآن صحيحًا',
    arRow.phone === '0935987848' && arRow.quantity === 2 && arRow.price === 320 && arRow.total === 345
    && parseSheetDate('2026-12-20T09:11:00.000Z').day === '2026-12-20', JSON.stringify(arRow));
  // مسار سحب واحد ومعرف هاتف+منتج: نفس صف الشيت من قناة ثم الشيت
  // المباشر ثم قناة أخرى ثم CSV طلبية واحدة لا أربع، ونفس الهاتف
  // والمنتج في صف آخر أو بتاريخ آخر لا يمر أبدًا، ومنتج مختلف يدخل.
  const dupDb = openDb(join(tmp, 'duplicates.db'));
  const dupRow = ['24/12 - 10H: 00M', 'منتج مكرر', 'زبون وهمي', '0944444444', 'طرابلس', 'طرابلس', 1, 'أسود', 100, 15, 115, 'مؤكدة'];
  const dupCh1 = upsertOrders(dupDb, channelRowsToOrders([header, dupRow], { id: 7, name: 'قناة أولى', start_row: 2 }),
    { source: 'channel', insertOnly: true });
  const dupSheet = upsertOrders(dupDb, [rowToOrder(dupRow, 2)], { source: 'sheet' });
  const dupCh2 = upsertOrders(dupDb, channelRowsToOrders([header, dupRow], { id: 99, name: 'قناة ثانية', start_row: 2 }),
    { source: 'channel', insertOnly: true });
  const dupCsv = upsertOrders(dupDb,
    csvToOrders('Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n'
      + dupRow.join(',')), { source: 'csv' });
  const dupCount1 = dupDb.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  check('نفس الصف من كل مسارات السحب طلبية واحدة بلا تكرار',
    dupCh1.inserted === 1 && dupSheet.inserted === 0 && dupCh2.inserted === 0
      && dupCsv.inserted === 0 && dupCount1 === 1,
    `ch1=${dupCh1.inserted} sheet=${dupSheet.inserted} ch2=${dupCh2.inserted} csv=${dupCsv.inserted} total=${dupCount1}`);
  // لا مسار سحب يغيّر حالة موجودة: CSV بحالة «ملغاة» فوق «مؤكدة»
  // وسحب شيت بحالة مختلفة يتركان قاعدة البيانات كما هي حرفيًا.
  const csvCancelRow = [...dupRow]; csvCancelRow[11] = 'ملغاة';
  upsertOrders(dupDb, csvToOrders('Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n'
    + csvCancelRow.join(',')), { source: 'csv' });
  upsertOrders(dupDb, [rowToOrder(csvCancelRow, 2)], { source: 'sheet' });
  const dupStatusAfter = dupDb.prepare('SELECT status, sheet_status FROM orders').get();
  check('CSV وسحب الشيت لا يغيّران حالة طلبية موجودة أبدًا',
    dupStatusAfter.status === 'مؤكدة' && dupStatusAfter.sheet_status === 'مؤكدة',
    JSON.stringify(dupStatusAfter));
  const dupRepeat = upsertOrders(dupDb,
    channelRowsToOrders([header, dupRow, dupRow], { id: 7, name: 'قناة أولى', start_row: 2 }),
    { source: 'channel', insertOnly: true });
  const dupRepeatAgain = upsertOrders(dupDb, [rowToOrder(dupRow, 2), rowToOrder(dupRow, 3)], { source: 'sheet' });
  const dupCount2 = dupDb.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  const dupOtherProduct = upsertOrders(dupDb, channelRowsToOrders([header,
    ['25/12 - 09H: 00M', 'منتج آخر', 'زبون وهمي', '+218944444444', 'طرابلس', 'طرابلس', 1, '', 50, 15, 65, 'مؤكدة']],
    { id: 7, name: 'قناة أولى', start_row: 2 }), { source: 'channel', insertOnly: true });
  const dupFinalCount = dupDb.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  check('نفس الهاتف والمنتج لا يمر أبدًا ونفس الهاتف بمنتج مختلف يدخل',
    dupRepeat.inserted === 0 && dupRepeat.duplicateSkipped === 2
      && dupRepeatAgain.inserted === 0 && dupCount2 === 1
      && dupOtherProduct.inserted === 1 && dupFinalCount === 2,
    `repeat=${dupRepeat.inserted} again=${dupRepeatAgain.inserted} other=${dupOtherProduct.inserted} total=${dupFinalCount}`);
  dupDb.close();
  // اسم الزبون «test» لا يمر للنظام نهائيًا: يُتجاهل عند سحب القناة
  // والشيت المباشر وCSV، فلا يدخل قاعدة البيانات ولا الإحصائيات،
  // واسم حقيقي يحويها داخل كلمة (Testa) يدخل عاديًا.
  const testDb = openDb(join(tmp, 'test-name.db'));
  const testRows = [
    ['26/12 - 09H: 00M', 'منتج تجربة', 'test', '0910101010', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115, 'مؤكدة'],
    ['26/12 - 09H: 05M', 'منتج تجربة', 'TEST', '0910101011', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115, 'مؤكدة'],
    ['26/12 - 09H: 10M', 'منتج تجربة', 'Ahmed test', '0910101012', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115, 'مؤكدة'],
    ['26/12 - 09H: 15M', 'منتج تجربة', 'Testa Ahmed', '0910101013', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115, 'مؤكدة'],
  ];
  const testChannel = upsertOrders(testDb, channelRowsToOrders([header, ...testRows],
    { id: 11, name: 'قناة test', start_row: 2 }), { source: 'channel', insertOnly: true });
  const testSheet = upsertOrders(testDb, [rowToOrder(
    ['26/12 - 09H: 20M', 'منتج تجربة', ' test ', '0910101014', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115, 'مؤكدة'], 6)],
    { source: 'sheet', insertOnly: true });
  const testCsv = upsertOrders(testDb, csvToOrders(
    'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n'
    + '26/12 - 09H: 25M,منتج تجربة,test1,0910101015,طرابلس,طرابلس,1,,100,15,115,مؤكدة'),
    { source: 'csv', insertOnly: true });
  const { computeStats: computeStatsTestName } = await import('../src/orders.js');
  const testDbOrders = testDb.prepare('SELECT customer_name FROM orders').all();
  const testStats = computeStatsTestName(testDb.prepare('SELECT * FROM orders').all(), []);
  check('اسم الزبون test يُتجاهل عند السحب والاستيراد ولا يدخل قاعدة البيانات ولا الإحصائيات',
    testChannel.inserted === 1 && testChannel.testSkipped === 3
      && testSheet.inserted === 0 && testSheet.testSkipped === 1
      && testCsv.inserted === 0 && testCsv.testSkipped === 1
      && testDbOrders.length === 1 && testDbOrders[0].customer_name === 'Testa Ahmed'
      && testStats.total === 1 && testStats.confirmed === 1,
    `ch=${testChannel.inserted}/${testChannel.testSkipped} sheet=${testSheet.inserted}/${testSheet.testSkipped} csv=${testCsv.inserted}/${testCsv.testSkipped} db=${JSON.stringify(testDbOrders)} stats=${testStats.total}/${testStats.confirmed}`);
  testDb.close();
  // تنظيف المكررات الموجودة: إبقاء صاحبة الاختيار/الملاحظات ودمج
  // الناقص، المرفوعة لا تُمسّ، المتعارضة البيانات تبقى، والمتماثلة في
  // صف مختلف لا تُمسّ، وبلا شواهد حذف.
  const cleanDb = openDb(join(tmp, 'cleanup-duplicates.db'));
  const insDup = cleanDb.prepare(`INSERT INTO orders(dedupe_key, sheet_row, date_raw, day, product,
      customer_name, phone, wilaya, commune, quantity, variant, price, delevery, total, status,
      notes, order_notes, source, channel_id, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const dupBase = ['24/12 - 11H: 00M', '2026-12-24', 'منتج تنظيف', 'زبون وهمي', '0955555555'];
  const oldEmpty = Number(insDup.run('old-empty', 2, ...dupBase, '', 'طرابلس', 1, '', 100, 15, 115,
    'مؤكدة', '', '', 'sheet', null, '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z').lastInsertRowid);
  const withChoice = Number(insDup.run('with-choice', 2, ...dupBase, 'طرابلس', '', 1, 'أسود', 100, 15, 115,
    'مؤكدة', 'variant:5', 'اتصل مساءً', 'channel', 7, '2026-12-24T10:01:00.000Z', '2026-12-24T10:01:00.000Z').lastInsertRowid);
  const shippedBase = ['24/12 - 12H: 00M', '2026-12-24', 'منتج مرفوع', 'زبون وهمي', '0966666666'];
  const shipped = Number(insDup.run('shipped', 3, ...shippedBase, 'بنغازى', 'الكيش', 1, '', 200, 25, 225,
    'مرفوعة لشركة التوصيل', 'variant:9', '', 'channel', 7, '2026-12-24T10:02:00.000Z', '2026-12-24T10:02:00.000Z').lastInsertRowid);
  cleanDb.prepare(`INSERT INTO shipments(order_id, code, ref_number, created_at, updated_at) VALUES(?,?,?,?,?)`)
    .run(shipped, 'TEST-DUP-1', `ORD-${shipped}`, '2026-12-24T10:02:00.000Z', '2026-12-24T10:02:00.000Z');
  insDup.run('shipped-empty-copy', 3, ...shippedBase, 'بنغازى', 'الكيش', 1, '', 200, 25, 225,
    'مؤكدة', '', '', 'sheet', null, '2026-12-24T10:03:00.000Z', '2026-12-24T10:03:00.000Z');
  const conflictBase = ['24/12 - 13H: 00M', '2026-12-24', 'منتج متعارض', 'زبون وهمي', '0977777777'];
  insDup.run('conflict-a', 4, ...conflictBase, 'مصراتة', 'مصراتة', 1, '', 50, 20, 70,
    'مؤكدة', '', 'ملاحظة أولى', 'sheet', null, '2026-12-24T10:04:00.000Z', '2026-12-24T10:04:00.000Z');
  insDup.run('conflict-b', 4, ...conflictBase, 'مصراتة', 'مصراتة', 1, '', 50, 20, 70,
    'مؤكدة', '', 'ملاحظة مختلفة', 'channel', 7, '2026-12-24T10:05:00.000Z', '2026-12-24T10:05:00.000Z');
  insDup.run('same-fp-other-row', 5, ...conflictBase, 'مصراتة', 'مصراتة', 1, '', 50, 20, 70,
    'مؤكدة', '', '', 'sheet', null, '2026-12-24T10:06:00.000Z', '2026-12-24T10:06:00.000Z');
  const cleanPlan = planDuplicateOrderCleanup(cleanDb);
  const cleanResult = cleanupDuplicateOrders(cleanDb, 'test');
  const keeperRow = cleanDb.prepare('SELECT * FROM orders WHERE id=?').get(withChoice);
  const shippedRow = cleanDb.prepare('SELECT * FROM orders WHERE id=?').get(shipped);
  const cleanLeft = cleanDb.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  const cleanTombstones = cleanDb.prepare('SELECT COUNT(*) AS n FROM deleted_orders').get().n;
  check('تنظيف المكررات: حذف الفارغة فقط ودمج الناقص والمرفوعة لا تُمسّ',
    cleanPlan.deletable === 2 && cleanResult.deleted === 2 && cleanLeft === 5
      && !cleanDb.prepare('SELECT id FROM orders WHERE id=?').get(oldEmpty)
      && keeperRow.commune === 'طرابلس' && keeperRow.notes === 'variant:5'
      && keeperRow.order_notes === 'اتصل مساءً'
      && shippedRow.updated_at === '2026-12-24T10:02:00.000Z'
      && cleanDb.prepare('SELECT COUNT(*) AS n FROM shipments').get().n === 1
      && cleanTombstones === 0,
    `plan=${JSON.stringify(cleanPlan)} result=${JSON.stringify(cleanResult)} left=${cleanLeft} tombstones=${cleanTombstones}`);
  cleanDb.close();
  // إعادة وتأكيد مرة واحدة لرقم ميلود: أحدث طلبية غير مرفوعة وحدها
  // تعود لتظهر في الجدول (يُلغى حذفها الافتراضي) وتصير «مؤكدة» مهما
  // كانت صيغة الرقم المخزنة، والمرفوعة وباقي الطلبيات لا تُمسّ، وحالة
  // الشيت القديمة لا ترجع فوق التأكيد عند السحب.
  const confirmDb = openDb(join(tmp, 'confirm-phone.db'));
  const insConfirm = confirmDb.prepare(`INSERT INTO orders(dedupe_key, sheet_row, date_raw, day, hour,
      product, customer_name, phone, wilaya, commune, quantity, variant, price, delevery, total,
      status, sheet_status, source, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const confirmBase = ['منتج تأكيد', 'زبون وهمي'];
  const olderSamePhone = Number(insConfirm.run('confirm-older', 3, '23/12 - 10H: 00M', '2026-12-23', 10,
    ...confirmBase, '+218913260203', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'لا يرد', 'لا يرد', 'channel', '2026-12-23T10:00:00.000Z', '2026-12-23T10:00:00.000Z').lastInsertRowid);
  const confirmTarget = Number(insConfirm.run('confirm-target', 2, '24/12 - 12H: 00M', '2026-12-24', 12,
    ...confirmBase, '913260203', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'لم يتم الرد', 'لم يتم الرد', 'channel', '2026-12-24T12:00:00.000Z', '2026-12-24T12:00:00.000Z').lastInsertRowid);
  const uploadedSamePhone = Number(insConfirm.run('confirm-uploaded', 4, '24/12 - 13H: 00M', '2026-12-24', 13,
    ...confirmBase, '0913260203', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'مرفوعة لشركة التوصيل', 'مؤكدة', 'channel', '2026-12-24T13:00:00.000Z', '2026-12-24T13:00:00.000Z').lastInsertRowid);
  confirmDb.prepare(`INSERT INTO shipments(order_id, code, ref_number, created_at, updated_at) VALUES(?,?,?,?,?)`)
    .run(uploadedSamePhone, 'TEST-CONFIRM-1', `ORD-${uploadedSamePhone}`,
      '2026-12-24T13:00:00.000Z', '2026-12-24T13:00:00.000Z');
  const otherPhone = Number(insConfirm.run('confirm-other', 5, '24/12 - 14H: 00M', '2026-12-24', 14,
    ...confirmBase, '0922222222', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'لا يرد', 'لا يرد', 'channel', '2026-12-24T14:00:00.000Z', '2026-12-24T14:00:00.000Z').lastInsertRowid);
  const existingConfirmed = Number(insConfirm.run('confirm-existing', 6, '24/12 - 15H: 00M', '2026-12-24', 15,
    ...confirmBase, '0933333333', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'مؤكدة', 'مؤكدة', 'channel', '2026-12-24T15:00:00.000Z', '2026-12-24T15:00:00.000Z').lastInsertRowid);
  confirmDb.prepare('UPDATE orders SET hidden_from_table=1').run();
  confirmDb.prepare('UPDATE orders SET hidden_from_table=0 WHERE id=?').run(existingConfirmed);
  const confirmedVisibleBefore = confirmDb.prepare(
    "SELECT COUNT(*) AS n FROM orders WHERE product=? AND status='مؤكدة' AND hidden_from_table=0")
    .get('منتج تأكيد').n;
  // علامة الإعادة السابقة v5 منجزة أصلًا؛ علامة v6 الجديدة وحدها هي
  // التي ستجعل الإقلاع التالي يعيد تنفيذ التأكيد والإظهار.
  setSetting(confirmDb, 'restorePhone913260203ToTable_20261224_v5',
    JSON.stringify({ orderId: confirmTarget, fromStatus: 'لم يتم الرد', fromSheetStatus: 'لم يتم الرد' }));
  const confirmPlan = planConfirmOrderByPhone(confirmDb, '913260203');
  const confirmResult = confirmOrderByPhone(confirmDb, '913260203', 'test');
  setSetting(confirmDb, CONFIRM_PHONE_ONCE_KEY, JSON.stringify(confirmResult));
  const confirmRows = Object.fromEntries(confirmDb.prepare('SELECT id, status, sheet_status, hidden_from_table FROM orders').all()
    .map((o) => [o.id, o]));
  const confirmEvents = confirmDb.prepare(
    "SELECT COUNT(*) AS n FROM order_events WHERE order_id=? AND type='status' AND to_value='مؤكدة'")
    .get(confirmTarget).n;
  const confirmedVisibleRows = confirmDb.prepare(
    "SELECT id FROM orders WHERE product=? AND status='مؤكدة' AND hidden_from_table=0 ORDER BY id")
    .all('منتج تأكيد').map((o) => o.id);
  check('إعادة الرقم مرة واحدة: المؤكدة تصير 2 وسطراها ظاهران في الجدول والباقي لا يُمسّ',
    CONFIRM_PHONE_ONCE_PHONE === '913260203'
      && CONFIRM_PHONE_ONCE_KEY === 'restorePhone913260203ToTable_20261224_v6'
      && confirmedVisibleBefore === 1
      && confirmedVisibleRows.length === 2
      && confirmedVisibleRows.includes(existingConfirmed)
      && confirmedVisibleRows.includes(confirmTarget)
      && confirmPlan.found && confirmPlan.orderId === confirmTarget && confirmPlan.needsChange
      && confirmPlan.hiddenFromTable
      && confirmResult.changed && confirmRows[confirmTarget].status === 'مؤكدة'
      && confirmRows[confirmTarget].sheet_status === 'مؤكدة'
      && confirmRows[confirmTarget].hidden_from_table === 0
      && confirmRows[olderSamePhone].status === 'لا يرد'
      && confirmRows[olderSamePhone].hidden_from_table === 1
      && confirmRows[uploadedSamePhone].status === 'مرفوعة لشركة التوصيل'
      && confirmRows[uploadedSamePhone].hidden_from_table === 1
      && confirmRows[otherPhone].status === 'لا يرد'
      && confirmRows[otherPhone].hidden_from_table === 1 && confirmEvents === 1
      && !planConfirmOrderByPhone(confirmDb, '0999999999').found,
    `plan=${JSON.stringify(confirmPlan)} result=${JSON.stringify(confirmResult)} rows=${JSON.stringify(confirmRows)}`);
  const oldSheetRow = ['24/12 - 12H: 00M', 'منتج تأكيد', 'زبون وهمي', '0913260203',
    'طرابلس', 'طرابلس', 1, '', 100, 15, 115, 'لم يتم الرد'];
  upsertOrders(confirmDb, channelRowsToOrders([header, oldSheetRow], { id: 7, name: 'قناة تأكيد', start_row: 2 }),
    { source: 'channel', insertOnly: true });
  upsertOrders(confirmDb, [rowToOrder(oldSheetRow, 2)], { source: 'sheet' });
  const afterOldPull = confirmDb.prepare('SELECT status, sheet_status FROM orders WHERE id=?').get(confirmTarget);
  const newSheetRow = [...oldSheetRow]; newSheetRow[11] = 'ملغاة';
  upsertOrders(confirmDb, channelRowsToOrders([header, newSheetRow], { id: 7, name: 'قناة تأكيد', start_row: 2 }),
    { source: 'channel', insertOnly: true });
  const afterNewPull = confirmDb.prepare('SELECT status, sheet_status FROM orders WHERE id=?').get(confirmTarget);
  check('سحب الشيت بحالة مختلفة لا يغيّر قاعدة البيانات أبدًا',
    afterOldPull.status === 'مؤكدة' && afterOldPull.sheet_status === 'مؤكدة'
      && afterNewPull.status === 'مؤكدة' && afterNewPull.sheet_status === 'مؤكدة',
    `old=${JSON.stringify(afterOldPull)} new=${JSON.stringify(afterNewPull)}`);
  confirmDb.close();
  // محاكاة صورة ميلود حرفيًا لكرسي الصلاة: واردة الفترة 9 والمؤكدة في
  // الحساب 2، لكن أسطورة نسبة التأكيد والشريط مؤكدة 1 وبدون حالة 2
  // والجدول 1 من أصل 8 ظاهرة. الفرق طلبية الرقم نفسها: حالتها «مرفوعة
  // لشركة التوصيل» ومخفية افتراضيًا بلا شحنة/مرجع شركة، فتُحسب مؤكدة
  // وتخرج من الشريط والجدول. ونسخة أحدث لنفس الرقم من منتج آخر مؤكدة
  // وظاهرة كانت تجعل الاختيار السابق يقول «لا تغيير».
  const chairDb = openDb(join(tmp, 'confirm-phone-chair.db'));
  const insChair = chairDb.prepare(`INSERT INTO orders(dedupe_key, sheet_row, date_raw, day, hour,
      product, customer_name, phone, wilaya, commune, quantity, variant, price, delevery, total,
      status, sheet_status, source, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const chairProduct = 'كرسي الصلاة المريح لكبار السن';
  const addChairOrder = (key, row, day, hour, phone, status, {
    sheetStatus = status, hidden = 0, product = chairProduct,
  } = {}) => {
    const id = Number(insChair.run(key, row, `${day} ${hour}:00`, day, hour,
      product, 'زبون وهمي', phone, 'طرابلس', 'طرابلس', 1, '', 799, 15, 814,
      status, sheetStatus, 'channel', `${day}T${String(hour).padStart(2, '0')}:00:00.000Z`,
      `${day}T${String(hour).padStart(2, '0')}:00:00.000Z`).lastInsertRowid);
    if (hidden) chairDb.prepare('UPDATE orders SET hidden_from_table=1 WHERE id=?').run(id);
    return id;
  };
  const chairExistingConfirmed = addChairOrder('chair-existing-confirmed', 2, '2026-12-24', 12,
    '0916806056', 'مؤكدة');
  addChairOrder('chair-no-answer-1', 3, '2026-12-24', 9, '0911111111', 'لم يتم الرد');
  addChairOrder('chair-no-answer-2', 4, '2026-12-24', 10, '0911111112', 'لم يتم الرد');
  addChairOrder('chair-no-answer-3', 5, '2026-12-24', 11, '0911111113', 'لم يتم الرد');
  addChairOrder('chair-no-status-1', 6, '2026-12-24', 13, '0911111114', '');
  addChairOrder('chair-no-status-2', 7, '2026-12-24', 14, '0911111115', '');
  addChairOrder('chair-outside', 8, '2026-12-24', 15, '0911111116', 'خارج التغطية');
  addChairOrder('chair-postponed', 9, '2026-12-24', 16, '0911111117', 'مؤجلة');
  const chairPhoneTarget = addChairOrder('chair-phone-target', 10, '2026-12-24', 17,
    '913260203', 'مرفوعة لشركة التوصيل', { sheetStatus: 'مؤكدة', hidden: 1 });
  addChairOrder('chair-older-hidden-1', 11, '2026-12-23', 10, '0911111118', 'لم يتم الرد', { hidden: 1 });
  addChairOrder('chair-older-hidden-2', 12, '2026-12-23', 11, '0911111119', '', { hidden: 1 });
  const samePhoneOtherProduct = addChairOrder('same-phone-other-product', 13, '2026-12-24', 23,
    '0913260203', 'مؤكدة', { product: 'منتج آخر' });
  setSetting(chairDb, 'restorePhone913260203ToTable_20261224_v5',
    JSON.stringify({ orderId: samePhoneOtherProduct, fromStatus: 'مؤكدة', fromSheetStatus: 'مؤكدة' }));
  const chairSnapshot = () => {
    const chairOrders = chairDb.prepare('SELECT * FROM orders WHERE product=? ORDER BY id').all(chairProduct);
    const periodOrders = chairOrders.filter((o) => o.day === '2026-12-24');
    const stats = computeStats(periodOrders, []);
    const stripByStatus = {};
    chairOrders.filter((o) => !o.hidden_from_table).forEach((o) => {
      const k = canonicalStatus(o.status) || 'بدون حالة';
      stripByStatus[k] = (stripByStatus[k] || 0) + 1;
    });
    const tableVisible = chairOrders.filter((o) => !o.hidden_from_table
      && o.status !== 'مرفوعة لشركة التوصيل');
    const tableConfirmed = tableVisible.filter((o) => canonicalStatus(o.status) === 'مؤكدة');
    return {
      productTotal: chairOrders.length, incoming: stats.total, confirmed: stats.confirmed,
      rate: stats.confirmationRate, statsByStatus: stats.byStatus, stripByStatus,
      tableVisible: tableVisible.length, tableConfirmedIds: tableConfirmed.map((o) => o.id),
    };
  };
  const chairBefore = chairSnapshot();
  const chairPlan = planConfirmOrderByPhone(chairDb, '913260203');
  const chairResult = confirmOrderByPhone(chairDb, '913260203', 'test');
  setSetting(chairDb, CONFIRM_PHONE_ONCE_KEY, JSON.stringify(chairResult));
  const chairAfter = chairSnapshot();
  const chairTargetRow = chairDb.prepare(
    'SELECT status, sheet_status, hidden_from_table FROM orders WHERE id=?').get(chairPhoneTarget);
  check('صورة كرسي الصلاة: واردة 9 ومؤكدة حسابيًا 2 وشريط 1 وجدول 1 من 8 ثم مؤكدة 2 وسطرين',
    chairBefore.productTotal === 11 && chairBefore.incoming === 9 && chairBefore.confirmed === 2
      && chairBefore.rate === 22.2 && chairBefore.statsByStatus['مؤكدة'] === 1
      && chairBefore.statsByStatus['مرفوعة لشركة التوصيل'] === 1
      && chairBefore.statsByStatus['بدون حالة'] === 2
      && chairBefore.stripByStatus['مؤكدة'] === 1
      && chairBefore.stripByStatus['بدون حالة'] === 2
      && chairBefore.stripByStatus['لم يتم الرد'] === 3
      && chairBefore.tableVisible === 8 && chairBefore.tableConfirmedIds.length === 1
      && chairPlan.chairMatched === 1 && chairPlan.orderIds.length === 1
      && chairPlan.orderIds[0] === chairPhoneTarget && chairPlan.needsChange && chairPlan.hiddenFromTable
      && chairResult.changed && chairTargetRow.status === 'مؤكدة'
      && chairTargetRow.sheet_status === 'مؤكدة' && chairTargetRow.hidden_from_table === 0
      && chairAfter.incoming === 9 && chairAfter.confirmed === 2
      && chairAfter.statsByStatus['مؤكدة'] === 2
      && !chairAfter.statsByStatus['مرفوعة لشركة التوصيل']
      && chairAfter.stripByStatus['مؤكدة'] === 2 && chairAfter.stripByStatus['بدون حالة'] === 2
      && chairAfter.tableVisible === 9 && chairAfter.tableConfirmedIds.length === 2
      && chairAfter.tableConfirmedIds.includes(chairExistingConfirmed)
      && chairAfter.tableConfirmedIds.includes(chairPhoneTarget),
    `before=${JSON.stringify(chairBefore)} plan=${JSON.stringify(chairPlan)} after=${JSON.stringify(chairAfter)}`);
  chairDb.close();
  // ضبط حساب اليوم من المكررات فقط: واردة اليوم 7 ومؤكدته 2، والهدف
  // المصغّر للاختبار 4 واردة و1 مؤكدة، فيُحذف فائض النسخ المكررة
  // وحده (مؤكدة مكررة وغير مؤكدتين مكررتين) وتبقى الحقيقية كلها،
  // وطلبية أمس لا تدخل الحساب ولا تُمسّ، وبلا شواهد حذف.
  const todayDb = openDb(join(tmp, 'today-counts.db'));
  const insToday = todayDb.prepare(`INSERT INTO orders(dedupe_key, sheet_row, date_raw, day, hour,
      product, customer_name, phone, wilaya, commune, quantity, variant, price, delevery, total,
      status, sheet_status, notes, order_notes, source, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const todayBase = ['منتج اليوم', 'زبون وهمي'];
  const keeperA = Number(insToday.run('today-a', 2, '24/12 - 10H: 00M', '2026-12-24', 10,
    ...todayBase, '0911111111', 'طرابلس', 'طرابلس', 1, 'أسود', 100, 15, 115,
    'مؤكدة', 'مؤكدة', 'variant:1', '', 'channel', '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z').lastInsertRowid);
  const dupAConfirmed = Number(insToday.run('today-a-dup-confirmed', 40, '24/12 - 10H: 00M', '2026-12-24', 10,
    ...todayBase, '+218911111111', 'طرابلس', 'طرابلس', 1, 'أسود', 100, 15, 115,
    'مؤكدة', 'مؤكدة', '', 'ملاحظة النسخة', 'sheet', '2026-12-24T10:01:00.000Z', '2026-12-24T10:01:00.000Z').lastInsertRowid);
  const dupAUnconfirmed = Number(insToday.run('today-a-dup-unconfirmed', 41, '2026-12-24T10:00:00.000Z', '2026-12-24', 10,
    ...todayBase, '911111111', 'طرابلس', 'طرابلس', 1, 'أسود', 100, 15, 115,
    'لا يرد', 'لا يرد', '', '', 'sheet', '2026-12-24T10:02:00.000Z', '2026-12-24T10:02:00.000Z').lastInsertRowid);
  const keeperB = Number(insToday.run('today-b', 3, '24/12 - 11H: 00M', '2026-12-24', 11,
    ...todayBase, '0922222222', 'بنغازى', 'الكيش', 1, '', 200, 25, 225,
    'لا يرد', 'لا يرد', '', '', 'channel', '2026-12-24T11:00:00.000Z', '2026-12-24T11:00:00.000Z').lastInsertRowid);
  const dupB = Number(insToday.run('today-b-dup', 42, '24/12 - 11H: 00M', '2026-12-24', 11,
    ...todayBase, '0922222222', 'بنغازى', 'الكيش', 1, '', 200, 25, 225,
    'لا يرد', 'لا يرد', '', '', 'sheet', '2026-12-24T11:01:00.000Z', '2026-12-24T11:01:00.000Z').lastInsertRowid);
  const uniqueC = Number(insToday.run('today-c', 4, '24/12 - 12H: 00M', '2026-12-24', 12,
    ...todayBase, '0933333333', 'مصراتة', 'مصراتة', 1, '', 50, 20, 70,
    'مغلق', 'مغلق', '', '', 'channel', '2026-12-24T12:00:00.000Z', '2026-12-24T12:00:00.000Z').lastInsertRowid);
  const uniqueD = Number(insToday.run('today-d', 5, '24/12 - 13H: 00M', '2026-12-24', 13,
    ...todayBase, '0944444444', 'مصراتة', 'مصراتة', 1, '', 50, 20, 70,
    'مؤجلة', 'مؤجلة', '', '', 'channel', '2026-12-24T13:00:00.000Z', '2026-12-24T13:00:00.000Z').lastInsertRowid);
  const yesterdayOrder = Number(insToday.run('yesterday-order', 6, '23/12 - 13H: 00M', '2026-12-23', 13,
    ...todayBase, '0955555555', 'طرابلس', 'طرابلس', 1, '', 50, 15, 65,
    'مؤكدة', 'مؤكدة', '', '', 'channel', '2026-12-23T13:00:00.000Z', '2026-12-23T13:00:00.000Z').lastInsertRowid);
  const todayTarget = { day: '2026-12-24', incoming: 4, confirmed: 1 };
  const todayPlan = planTodayDuplicateCounts(todayDb, todayTarget);
  const todayResult = fixTodayDuplicateCounts(todayDb, 'test', todayTarget);
  const todayLeft = todayDb.prepare('SELECT id, status, order_notes FROM orders ORDER BY id').all();
  const todayLeftIds = todayLeft.map((o) => o.id);
  check('ضبط حساب اليوم: النقص من المكررات فقط والحقيقية وأمس لا تُمسّ',
    todayPlan.feasible && todayPlan.incoming === 7 && todayPlan.confirmed === 2
      && todayResult.deleted === 3 && todayResult.afterIncoming === 4 && todayResult.afterConfirmed === 1
      && [keeperA, keeperB, uniqueC, uniqueD, yesterdayOrder].every((id) => todayLeftIds.includes(id))
      && ![dupAConfirmed, dupAUnconfirmed, dupB].some((id) => todayLeftIds.includes(id))
      && todayLeft.find((o) => o.id === keeperA).order_notes === 'ملاحظة النسخة'
      && todayDb.prepare('SELECT COUNT(*) AS n FROM deleted_orders').get().n === 0,
    `plan=${JSON.stringify(todayPlan)} result=${JSON.stringify(todayResult)} left=${JSON.stringify(todayLeft)}`);
  todayDb.close();
  // تعذّر الضبط دون حذف مرفوعة أو حقيقية: مرفوعة اليوم ومؤكدة حقيقية
  // أخرى تجعلان المؤكدة 2، فلا يُحذف شيء ولو وُجدت نسخة مكررة.
  const impossibleDb = openDb(join(tmp, 'today-counts-impossible.db'));
  const insImpossible = impossibleDb.prepare(`INSERT INTO orders(dedupe_key, sheet_row, date_raw, day, hour,
      product, customer_name, phone, wilaya, commune, quantity, variant, price, delevery, total,
      status, sheet_status, notes, order_notes, source, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const uploadedToday = Number(insImpossible.run('impossible-uploaded', 2, '24/12 - 10H: 00M', '2026-12-24', 10,
    ...todayBase, '0911111111', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'مرفوعة لشركة التوصيل', 'مؤكدة', 'variant:1', '', 'channel',
    '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z').lastInsertRowid);
  impossibleDb.prepare(`INSERT INTO shipments(order_id, code, ref_number, created_at, updated_at) VALUES(?,?,?,?,?)`)
    .run(uploadedToday, 'TEST-TODAY-1', `ORD-${uploadedToday}`,
      '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z');
  insImpossible.run('impossible-uploaded-dup', 40, '24/12 - 10H: 00M', '2026-12-24', 10,
    ...todayBase, '0911111111', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'لا يرد', 'لا يرد', '', '', 'sheet', '2026-12-24T10:01:00.000Z', '2026-12-24T10:01:00.000Z');
  insImpossible.run('impossible-confirmed', 3, '24/12 - 11H: 00M', '2026-12-24', 11,
    ...todayBase, '0922222222', 'طرابلس', 'طرابلس', 1, '', 100, 15, 115,
    'مؤكدة', 'مؤكدة', '', '', 'channel', '2026-12-24T11:00:00.000Z', '2026-12-24T11:00:00.000Z');
  const impossibleTarget = { day: '2026-12-24', incoming: 2, confirmed: 1 };
  const impossiblePlan = planTodayDuplicateCounts(impossibleDb, impossibleTarget);
  const impossibleResult = fixTodayDuplicateCounts(impossibleDb, 'test', impossibleTarget);
  check('تعذّر ضبط اليوم دون حذف مرفوعة أو حقيقية: لا حذف ويُذكر السبب',
    !impossiblePlan.feasible && impossiblePlan.reason.includes('لا تكفي')
      && impossibleResult.deleted === 0
      && impossibleDb.prepare('SELECT COUNT(*) AS n FROM orders').get().n === 3
      && impossibleDb.prepare('SELECT COUNT(*) AS n FROM shipments').get().n === 1,
    `plan=${JSON.stringify(impossiblePlan)} result=${JSON.stringify(impossibleResult)}`);
  impossibleDb.close();
  chDb.close();
  // معاملات مالية payout: مستحق آخر شهر من شركة التوصيل، ثم سحب يُعاد ضبطه
  const payDb = openDb(join(tmp, 'test.db'));
  const nowForDue = new Date().toISOString();
  payDb.prepare(`INSERT INTO company_shipments(code, status_code, status_name, delivered_or_returned_date,
      company_created_at, customer_due, description, updated_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run('PAY-DTR-1', 'DTR', 'مسلّمة', nowForDue, nowForDue, 1000, 'منتج اختبار', nowForDue);
  payDb.prepare(`INSERT INTO company_shipments(code, status_code, status_name, delivered_or_returned_date,
      company_created_at, customer_due, return_fees, description, updated_at) VALUES(?,?,?,?,?,?,?,?,?)`)
    .run('PAY-RTRN-1', 'RTRN', 'مرتجعة', nowForDue, nowForDue, -100, 20, 'منتج اختبار', nowForDue);
  payDb.close();
  const dueOf = (data, period) => {
    const gross = data.companyShipments
      .filter((x) => ['DTR', 'RTRN'].includes(x.status_code))
      .reduce((a, x) => a + (x.customer_due || 0), 0);
    const viewDays = { today: 0, yesterday: 1, '3d': 2, week: 6, month: 29 }[period];
    const viewFrom = viewDays === undefined ? '0000-01-01'
      : new Date(Date.now() - viewDays * 864e5).toISOString().slice(0, 10);
    const viewTo = period === 'yesterday'
      ? new Date(Date.now() - 864e5).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    // السحب يُوزَّع على أقدم المستحقات أولًا، فيُخصم من الفلتر ما غطّى مستحقاته فقط
    const events = data.companyShipments
      .filter((x) => ['DTR', 'RTRN'].includes(x.status_code))
      .map((x) => ({ date: (x.delivered_or_returned_date || '').slice(0, 10), amount: x.customer_due || 0 }))
      .sort((a, b) => a.date.localeCompare(b.date));
    let withdrawn = 0;
    for (const pay of [...(data.payouts || [])].sort((a, b) => a.id - b.id)) {
      let left = Number(pay.amount || 0);
      for (const ev of events) {
        if (left <= 0) break;
        if (ev.amount <= 0) continue;
        const take = Math.min(left, ev.amount);
        ev.amount -= take; left -= take;
        if (ev.date >= viewFrom && ev.date <= viewTo) withdrawn += take;
      }
    }
    return { gross, withdrawn, remaining: Math.max(0, gross - withdrawn) };
  };
  r = await call('/api/bootstrap', { cookie: admin });
  check('مستحق آخر شهر قبل السحب', dueOf(r.data, 'month').gross === 900 && dueOf(r.data, 'month').remaining === 900,
    JSON.stringify(dueOf(r.data, 'month')));
  r = await call('/api/payouts', { method: 'POST', cookie: viewer, body: { amount: 400, period: 'month' } });
  check('المشاهد لا يسجّل سحبًا', r.status === 403);
  const monthFrom = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const todayStr = new Date().toISOString().slice(0, 10);
  r = await call('/api/payouts', { method: 'POST', cookie: admin,
    body: { amount: 400, period: 'month', periodFrom: monthFrom, periodTo: todayStr, reference: 'REF-1', note: 'سحب جزئي' } });
  check('تسجيل سحب payout للمدير', r.status === 201 && r.data.payout.amount === 400
    && r.data.payout.period === 'month' && r.data.payout.created_by === 'المدير الرئيسي' && r.data.payout.created_by_name === 'المدير الرئيسي' && /^ADM-\d{3}$/.test(r.data.payout.created_by_code) && r.data.payout.created_by_id > 0,
    JSON.stringify(r.data.payout || r.data));
  const payout1 = r.data.payout.id;
  r = await call('/api/bootstrap', { cookie: admin });
  check('المستحق ينقص بعد السحب الجزئي', dueOf(r.data, 'month').remaining === 500
    && dueOf(r.data, 'all').remaining === 500 && dueOf(r.data, 'week').remaining === 500,
    `month=${dueOf(r.data, 'month').remaining} all=${dueOf(r.data, 'all').remaining} week=${dueOf(r.data, 'week').remaining}`);
  r = await call('/api/payouts', { method: 'POST', cookie: admin, body: { amount: 500, period: 'month', periodFrom: monthFrom, periodTo: todayStr } });
  check('تسجيل سحب ثانٍ يكمل المبلغ', r.status === 201);
  const payout2 = r.data.payout.id;
  r = await call('/api/bootstrap', { cookie: admin });
  check('المستحق يصفر بعد سحب مستحق الشهر كاملًا', dueOf(r.data, 'month').remaining === 0,
    JSON.stringify(dueOf(r.data, 'month')));
  r = await call(`/api/payouts/${payout1}`, { cookie: admin });
  check('تفاصيل سحب يدوي مرتبطة بطلبياته المخصصة أقدم المستحقات أولًا', r.status === 200
    && r.data.payout.reference === 'REF-1' && Array.isArray(r.data.shipments)
    && r.data.shipments.length === 1 && r.data.shipments[0].code === 'PAY-DTR-1'
    && r.data.shipments[0].amount === 400 && r.data.shipments[0].shipment_amount === 1000
    && r.data.shipments[0].link_source === 'manual_allocation'
    && r.data.linkSummary.complete === true && r.data.linkSummary.reconstructed === true,
    JSON.stringify(r.data));
  r = await call('/api/payouts', { cookie: admin });
  const payoutsPageSeg = appJs.slice(appJs.indexOf('function renderPayouts()'),
    appJs.indexOf('// ---------- الأعضاء ----------', appJs.indexOf('function renderPayouts()')));
  check('صفحة المعاملات للمدير فقط صف لكل دفعة وتفاصيلها في بوب اب', r.status === 200 && r.data.payouts.length === 2
    && r.data.payouts.some((x) => x.reference === 'REF-1' && x.note === 'سحب جزئي' && x.created_by === 'المدير الرئيسي' && x.created_by_name === 'المدير الرئيسي' && /^ADM-\d{3}$/.test(x.created_by_code))
    && r.data.payouts.every((x) => x.summary && x.summary.parcel_count === 1 && x.summary.parcels_due === x.amount)
    && appJs.includes("label: 'معاملات مالية'")
    && appJs.includes("'payouts'") && appJs.includes('function renderPayouts()')
    && appJs.indexOf('${adminDash ? adminPeriodBar : periodBar(state.period, \'period-bar\')}') < appJs.indexOf("${confirmationView ? '' : payoutBanner}")
    && payoutsPageSeg.includes('${esc(x.payout_date)}')
    && payoutsPageSeg.includes('dorvilo-payout-row') && payoutsPageSeg.includes('fmt(x.amount)')
    && payoutsPageSeg.includes('المبلغ المحصل') && payoutsPageSeg.includes('payout-company-filter')
    && payoutsPageSeg.includes('>تفاصيل</button>') && !payoutsPageSeg.includes('<table')
    && !payoutsPageSeg.includes('تسجيل سحب جديد') && !appJs.includes('payout-add-page')
    && appJs.includes('function openPayoutDetails(ids)')
    && appJs.includes('المبلغ الكامل المسحوب') && appJs.includes('عدد الطلبات المسلمة')
    && appJs.includes('payoutAllocation(state.period)')
    && appJs.includes('function payoutAllocation(period)'));
  check('المدفوعات: فلتر شركات وشهر وسطر بسيط وتفاصيل محددة فقط',
    payoutsPageSeg.includes('payoutMonthFilter') && payoutsPageSeg.includes('payoutCompanyFilter')
    && payoutsPageSeg.includes('كل الشركات') && !payoutsPageSeg.includes('عدد الطرود')
    && appJs.includes('التاريخ والوقت') && appJs.includes('عدد الطلبات المرتجعة')
    && !appJs.includes('payout-detail-search') && !appJs.includes('bindPayoutDetailTools'));
  // لا حذف للسحبات أبدًا: لا زر في الواجهة، والـAPI يرفض المدير والمشاهد
  check('بوب اب السحب: خانات محددة فقط ولا زر حذف',
    appJs.includes('شركة التوصيل') && appJs.includes('المبلغ الكامل المسحوب')
    && !appJs.includes('payout-del') && !appJs.includes('حذف السحب')
    && !serverJs.includes('DELETE FROM payouts'));
  r = await call(`/api/payouts/${payout2}`, { method: 'DELETE', cookie: viewer });
  check('المشاهد لا يحذف سحبًا', r.status === 403);
  r = await call(`/api/payouts/${payout2}`, { method: 'DELETE', cookie: admin });
  check('المدير أيضًا لا يحذف سحبًا من الـAPI', r.status === 403, JSON.stringify(r.data));
  r = await call(`/api/payouts/${payout1}`, { method: 'DELETE', cookie: admin });
  check('حذف السحب الأول مرفوض أيضًا', r.status === 403);
  r = await call('/api/bootstrap', { cookie: admin });
  check('السحبات باقية في قاعدة البيانات والمستحق لا يعود', r.data.payouts.length === 2
    && dueOf(r.data, 'month').remaining === 0,
    JSON.stringify({ payouts: r.data.payouts.length, due: dueOf(r.data, 'month') }));
  // سحب قديم كُشف قبل تخزين لقطة الطرود: تُملأ تفاصيله من بيانات الشركة المخزنة
  const oldDb = openDb(join(tmp, 'test.db'));
  oldDb.prepare(`INSERT INTO company_shipments(code, status_code, status_name, delivered_or_returned_date,
      company_created_at, customer_due, return_fees, paid_to_customer, recipient_name,
      recipient_zone, recipient_subzone, description, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run('PAY-OLD-1', 'RTRN', 'مرتجعة', nowForDue, nowForDue, -20, 20, 1,
      'زبون قديم', 'طرابلس', 'طرابلس', 'منتج قديم', new Date().toISOString());
  const oldPayoutInfo = oldDb.prepare(`INSERT INTO payouts(amount, payout_date, period, reference, note,
      created_by, source, created_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run(50, todayStr, 'all', '1 شحنة مدفوعة', 'سحب قديم', 'شركة التوصيل', 'company', new Date().toISOString());
  const oldPayoutId = Number(oldPayoutInfo.lastInsertRowid);
  oldDb.prepare(`INSERT INTO company_paid_shipments(code, amount, payout_id, detected_date, created_at)
    VALUES(?,?,?,?,?)`).run('PAY-OLD-1', -20, oldPayoutId, todayStr, new Date().toISOString());
  oldDb.close();
  r = await call(`/api/payouts/${oldPayoutId}`, { cookie: admin });
  check('تفاصيل سحب قديم تُستكمل وتُخزّن من بيانات الشركة', r.status === 200
    && r.data.shipments.length === 1 && r.data.shipments[0].code === 'PAY-OLD-1'
    && r.data.shipments[0].status_code === 'RTRN' && r.data.shipments[0].amount === -20
    && r.data.shipments[0].return_fees === 20
    && r.data.shipments[0].recipient_name === 'زبون قديم'
    && r.data.shipments[0].description === 'منتج قديم', JSON.stringify(r.data));
  r = await call(`/api/payouts/${oldPayoutId}`, { method: 'DELETE', cookie: admin });
  check('السحب القديم أيضًا لا يُحذف', r.status === 403);
  // كشف سحب الشركة تلقائيًا: شحنة صارت paidToCustomer وتغيّرت اليوم
  const paidDb = openDb(join(tmp, 'test.db'));
  paidDb.prepare(`INSERT INTO company_shipments(code, status_code, status_name, delivered_or_returned_date,
      company_created_at, customer_due, delivered_amount, collected_amount, delivery_fees,
      paid_to_customer, recipient_name, recipient_zone, recipient_subzone, description, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run('PAY-PAID-1', 'DTR', 'مسلّمة', nowForDue, nowForDue, 300, 340, 340, 15, 1,
      'زبون مسحوب', 'بنغازى', 'الفوارشه', 'منتج مسحوب', new Date().toISOString());
  // محاكاة أول فتح بعد التحديث: علم الفحص لمرة واحدة لم يُضبط بعد
  paidDb.prepare("DELETE FROM settings WHERE key = 'companyPayoutBackfill20261220'").run();
  paidDb.close();
  r = await call('/api/bootstrap', { cookie: admin });
  const autoPayout = (r.data.payouts || []).find((x) => x.source === 'company');
  check('سحب اليوم يُكشف تلقائيًا من paidToCustomer ويُخصم من المستحق',
    !!autoPayout && autoPayout.amount === 300 && r.data.payouts.length === 4
    && dueOf(r.data, 'all').gross === 1180 && dueOf(r.data, 'all').remaining === 0,
    JSON.stringify({ payouts: r.data.payouts.length, due: dueOf(r.data, 'all') }));
  r = await call('/api/bootstrap', { cookie: admin });
  check('الكشف التلقائي لا يتكرر', r.data.payouts.length === 4);
  r = await call(`/api/payouts/${autoPayout.id}`, { cookie: admin });
  check('تفاصيل طرود السحب التلقائي مخزنة في قاعدة البيانات', r.status === 200
    && r.data.shipments.length === 1 && r.data.shipments[0].code === 'PAY-PAID-1'
    && r.data.shipments[0].status_code === 'DTR' && r.data.shipments[0].amount === 300
    && r.data.shipments[0].collected_amount === 340
    && r.data.shipments[0].recipient_name === 'زبون مسحوب'
    && r.data.shipments[0].recipient_zone === 'بنغازى'
    && r.data.shipments[0].description === 'منتج مسحوب', JSON.stringify(r.data));
  // سحب قديم 34 شحنة بلا ربط أصلي: يُعاد بناؤه من شحنات مدفوعة محفوظة
  // بتاريخ كشفه ومجموعه بالضبط، ويُصرَّح أنه إعادة بناء لا ربط أصلي
  const old34Db = openDb(join(tmp, 'test.db'));
  const insOld34 = old34Db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, status_name,
      delivered_or_returned_date, company_created_at, customer_due, return_fees, paid_to_customer,
      recipient_name, recipient_mobile, recipient_zone, recipient_subzone, description, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (let i = 1; i <= 34; i++) {
    const returned = i === 34;
    insOld34.run(`OLD34-${i}`, '', returned ? 'RTRN' : 'DTR', returned ? 'مرتجعة' : 'مسلّمة',
      '2026-12-19T10:00:00.000Z', '2026-12-18T10:00:00.000Z', returned ? 399 : 250,
      returned ? 25 : null, 1, `زبون ${i}`, '0910000000', 'طرابلس', 'طرابلس',
      'منتج قديم', '2026-12-20T11:00:00.000Z');
  }
  const old34Info = old34Db.prepare(`INSERT INTO payouts(amount, payout_date, period, reference, note,
      created_by, source, created_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run(8649, '2026-12-20', 'all', '34 شحنة مدفوعة',
      'كُشف تلقائيًا من paidToCustomer في بيانات شركة التوصيل',
      'شركة التوصيل', 'company', '2026-12-20T11:34:00.000Z');
  const old34Id = Number(old34Info.lastInsertRowid);
  old34Db.close();
  r = await call(`/api/payouts/${old34Id}`, { cookie: admin });
  check('سحب قديم 34 شحنة أُعيد بناء ربطه بالتفصيل وبصدق', r.status === 200
    && r.data.shipments.length === 34
    && r.data.shipments.filter((x) => x.status_code === 'DTR').length === 33
    && r.data.shipments.filter((x) => x.status_code === 'RTRN').length === 1
    && r.data.linkSummary.allocatedTotal === 8649 && r.data.linkSummary.difference === 0
    && r.data.linkSummary.reconstructed === true
    && r.data.shipments.every((x) => x.link_source === 'reconstructed' && x.recipient_name && x.recipient_mobile),
    JSON.stringify({ n: r.data.shipments?.length, linkSummary: r.data.linkSummary }));
  r = await call('/api/payouts', { cookie: admin });
  check('ملخص السحب القديم المعاد بناؤه في القائمة', r.data.payouts.find((x) => x.id === old34Id)?.summary?.parcel_count === 34
    && r.data.payouts.find((x) => x.id === old34Id)?.summary?.parcels_due === 8649);
  const bannerSeg = appJs.slice(appJs.indexOf('const todayPayouts'), appJs.indexOf('const profitKnown', appJs.indexOf('const todayPayouts')));
  check('اللافتة خانة ما تم سحبه فقط والضغط يفتح التفاصيل',
    bannerSeg.includes('x.payout_date === localDateStr()')
    && bannerSeg.includes("<span>${t('ما تم سحبه', 'Withdrawn today')}</span><b>${fmt(todayWithdrawn)}</b>")
    && bannerSeg.includes('id="payout-banner"')
    && !bannerSeg.includes('esc(x.payout_date)') && !bannerSeg.includes('payout-banner-stats')
    && !bannerSeg.includes('payout-banner-head') && !bannerSeg.includes('payout-banner-last')
    && !bannerSeg.includes('المستحق قبل السحب') && !bannerSeg.includes('المتبقي المستحق')
    && !bannerSeg.includes('<a ')
    && appJs.includes("$('#payout-banner')?.addEventListener('click', () => openPayoutDetails(todayPayouts.map((x) => x.id)))")
    && !appJs.includes('payout-add-banner'));
  // ---------- قسم «المنتجات»: اسم الشيت + معرفات SKU فقط + تجميع عبر المعرفات ----------
  r = await call('/api/products', { method: 'POST', cookie: viewer,
    body: { sheetName: 'منتج A', variants: [{ sku: '101' }] } });
  check('المشاهد لا يضيف منتجًا', r.status === 403);
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج A',
    variants: [1, 2, 3, 4].map((n) => ({ sku: String(100 + n) })),
  } });
  check('إنشاء منتج بأربعة معرفات SKU فقط بلا اسم متغير', r.status === 201 && r.data.product.sheet_name === 'منتج A'
    && r.data.product.variants.length === 4
    && r.data.product.variants.map((v) => v.sku).join(',') === '101,102,103,104'
    && r.data.product.variants.every((v) => !v.variant_name),
    JSON.stringify(r.data.product || r.data));
  const catalogId = r.data.product.id;
  r = await call('/api/products', { method: 'POST', cookie: admin,
    body: { sheetName: 'منتج A', variants: [] } });
  check('اسم شيت مكرر مرفوض', r.status === 409);
  r = await call('/api/products', { method: 'POST', cookie: admin,
    body: { sheetName: 'منتج B', variants: [{ sku: '101' }] } });
  check('معرف SKU مكرر لمنتج آخر مرفوض', r.status === 409);
  r = await call('/api/products', { method: 'POST', cookie: admin,
    body: { sheetName: 'منتج B', variants: [{ sku: 'ABC' }] } });
  check('SKU غير رقمي مرفوض', r.status === 400);
  // مثال ميلود بالضبط: 4 متغيرات × (4 مسلّمة + 3 مرتجعة) = 16 مسلّمة و12 مرتجعًا
  const { aggregateCatalogStats, resolveShipmentVariant,
    saveCatalogStatsSnapshots, extractShipmentSkus, enrichCompanyShipments,
    buildShipmentInputs, isShipmentProductRejection } = await import('../src/products.js');
  const catalogExample = [{ id: 1, sheet_name: 'منتج A', variants: [1, 2, 3, 4].map((n) => ({
    id: n, product_id: 1, sku: String(100 + n) })) }];
  const exampleShipments = [];
  for (let v = 1; v <= 4; v++) {
    for (let i = 0; i < 4; i++) exampleShipments.push({ code: `A${v}D${i}`, status_code: 'DTR', sku: 100 + v,
      description: 'منتج A × 1', customer_due: 100, collected_amount: 120, return_fees: 0 });
    for (let i = 0; i < 3; i++) exampleShipments.push({ code: `A${v}R${i}`, status_code: 'RTRN', sku: 100 + v,
      description: 'منتج A × 1', customer_due: -20, collected_amount: 0, return_fees: 20 });
  }
  const aggregated = aggregateCatalogStats(catalogExample, exampleShipments, []);
  check('تجميع المنتج عبر معرفاته: 16 مسلّمة و12 مرتجعًا',
    aggregated[0].stats.delivered === 16 && aggregated[0].stats.returned === 12
      && aggregated[0].stats.uploaded === 28
      && aggregated[0].variants.every((v) => v.stats.delivered === 4 && v.stats.returned === 3),
    JSON.stringify(aggregated[0].stats));
  // لقطات الإحصائيات محفوظة في قاعدة البيانات وتبقى بعد إعادة الفتح
  const snapDb = openDb(join(tmp, 'snap.db'));
  const { saveCatalogProduct } = await import('../src/products.js');
  const savedProduct = saveCatalogProduct(snapDb, { sheetName: 'منتج A',
    variants: [1, 2, 3, 4].map((n) => ({ sku: String(100 + n) })) });
  const snapAgg = aggregateCatalogStats([savedProduct], exampleShipments, []);
  saveCatalogStatsSnapshots(snapDb, snapAgg);
  saveCatalogStatsSnapshots(snapDb, snapAgg); // بلا تغيّر: لا كتابة مكررة
  snapDb.close();
  const snapDb2 = openDb(join(tmp, 'snap.db'));
  const snapRows = snapDb2.prepare('SELECT * FROM catalog_stats_snapshots ORDER BY variant_key').all();
  const productSnap = snapRows.find((x) => x.variant_key === 'product');
  check('لقطات التجميع محفوظة في قاعدة البيانات بعد إعادة الفتح',
    snapRows.length === 5 && productSnap.delivered === 16 && productSnap.returned === 12
      && snapRows.filter((x) => x.variant_key.startsWith('sku:'))
        .every((x) => x.delivered === 4 && x.returned === 3),
    JSON.stringify(snapRows.map((x) => [x.variant_key, x.delivered, x.returned])));
  const legacyProduct = saveCatalogProduct(snapDb2, { sheetName: 'منتج قديم',
    variants: [{ variant_name: 'أسود / XL', sku: '999' }] });
  saveCatalogProduct(snapDb2, { id: legacyProduct.id, sheetName: 'منتج قديم',
    variants: [{ sku: '999' }] });
  check('التعديل بالمعرف فقط لا يمحو الاسم الداخلي القديم من قاعدة البيانات',
    snapDb2.prepare("SELECT variant_name FROM product_variants WHERE sku = '999'").get().variant_name === 'أسود / XL');
  snapDb2.close();
  // ربط الرفع بـSKU وبلا SKU لا ينكسر
  const resolved = resolveShipmentVariant(catalogExample,
    { product: 'منتج A', variant: '', notes: 'SKU 103', quantity: 2 });
  check('اختيار المعرف في خانة المنتج يحدد المتغير بمعرفه وحده',
    resolved?.variant?.sku === '103');
  const shipmentShapes = buildShipmentInputs({
    serviceId: 1, recipientZoneId: 1, recipientSubzoneId: 1,
    recipientMobile: '0900000000', recipientAddress: 'طرابلس',
    price: 999, weight: 9, piecesCount: 9, description: 'طقم ليبي ملكي', notes: 'شحن مجاني',
  }, { sku: '103', variantName: 'عباية أسود - 3', productPrice: 200, quantity: 2, weight: 1 });
  check('SKU يُرسل أولًا بالشكل الصحيح وحده والرجوع الناجح محفوظ',
    resolveShipmentVariant(catalogExample, { product: 'منتج آخر', variant: '', notes: '' }) === null
      && !('price' in shipmentShapes.withSku)
      && !('weight' in shipmentShapes.withSku)
      && !('piecesCount' in shipmentShapes.withSku)
      && shipmentShapes.withSku.shipmentProducts.length === 1
      && shipmentShapes.withSku.shipmentProducts[0].productId === 103
      && shipmentShapes.withSku.shipmentProducts[0].price === 200
      && shipmentShapes.withSku.shipmentProducts[0].quantity === 2
      && !('typeCode' in shipmentShapes.withSku.shipmentProducts[0])
      && !('shipmentProducts' in shipmentShapes.fallback)
      && shipmentShapes.fallback.price === 200
      && shipmentShapes.fallback.weight === 1
      && shipmentShapes.fallback.piecesCount === 2
      && shipmentShapes.withSku.description === 'طقم ليبي ملكي — عباية أسود - 3'
      && shipmentShapes.fallback.description === 'طقم ليبي ملكي — عباية أسود - 3'
      && shipmentShapes.withSku.notes === 'شحن مجاني'
      && shipmentShapes.fallback.notes === 'شحن مجاني'
      && !shipmentShapes.withSku.notes.includes('SKU')
      && !shipmentShapes.fallback.notes.includes('SKU')
      && isShipmentProductRejection({ graphqlErrors: [{ extensions: { validation: {
        'input.shipmentProducts.0.productId': ['errors.PRODUCT_NOT_IN_CUSTOMER_PRODUCTS'],
      } } }] })
      && !isShipmentProductRejection(new Error('شركة التوصيل لم ترد خلال 20 ثانية'))
      && serverJs.includes('shipmentInputs.withSku')
      && serverJs.includes('shipmentInputs.fallback')
      && serverJs.includes('resolvedVariant?.variant?.sku'));
  r = await call(`/api/products/${catalogId}`, { method: 'PATCH', cookie: viewer,
    body: { sheetName: 'منتج A', variants: [] } });
  check('المشاهد لا يعدّل منتجًا', r.status === 403);
  r = await call(`/api/products/${catalogId}`, { method: 'PATCH', cookie: admin, body: {
    sheetName: 'منتج A',
    variants: [1, 2, 3, 4].map((n) => ({ sku: String(100 + n) })),
  } });
  check('تعديل المنتج ومعرفاته للمدير', r.status === 200 && r.data.product.variants.length === 4);
  r = await call('/api/bootstrap', { cookie: admin });
  check('قسم المنتجات في البيانات واسم الشيت هو الظاهر',
    (r.data.productCatalog || []).some((pr) => pr.sheet_name === 'منتج A' && pr.variants.length === 4)
      && appJs.includes("navItem({ view: 'products', icon: 'products', label: 'المنتجات'")
      && appJs.includes("'products'") && appJs.includes('function renderProducts()')
      && appJs.includes('اسم المنتج في الشيت') && appJs.includes('معرف SKU (productId)')
      && appJs.includes('+ إضافة متغير')
      && !appJs.includes('catalog-total')
      && appJs.includes('اسم المتغير') && appJs.includes('cv-name')
      && appJs.includes('سعر الشراء') && appJs.includes('cv-purchase')
      && appJs.includes('data-edit-catalog') && appJs.includes('cv-del'));

  // الربط بالمعرف في الكواليس والعرض باسم الشيت فقط: المسجل يعطي الاسم،
  // وغير المسجل بلا اسم مخترع، والمعرف لا يظهر خارج نموذج الإدخال.
  const linkedShipments = enrichCompanyShipments(catalogExample, [
    { code: 'L1', sku: '103', description: 'وصف شركة', ref_number: '' },
    { code: 'L2', sku: '999999', description: 'وصف شركة', ref_number: '' },
    { code: 'L3', description: 'وصف شركة', ref_number: '',
      raw_json: JSON.stringify({ shipmentProducts: [{ productId: 102, quantity: 1 }] }) },
  ], []);
  const productsPageSeg = appJs.slice(appJs.indexOf('function renderProducts()'),
    appJs.indexOf('// ---------- المخزون ----------'));
  const productsDisplaySeg = productsPageSeg.slice(productsPageSeg.indexOf('المنتجات المسجلة'),
    productsPageSeg.indexOf('const bindVariantDeletes'));
  check('شحنة الشركة تُربط بمعرفها ويظهر اسم الشيت فقط',
    linkedShipments[0].sheet_product_name === 'منتج A'
      && linkedShipments[1].sheet_product_name === ''
      && linkedShipments[2].sku === '102' && linkedShipments[2].sheet_product_name === 'منتج A'
      && extractShipmentSkus({ shipmentProducts: [{ productId: 101 }] }).join(',') === '101'
      && appJs.includes('function sheetProductNameOf(x)')
      && appJs.includes('esc(sheetProductNameOf(x) ||')
      && productsDisplaySeg.includes('المعرف SKU') && productsDisplaySeg.includes('v.variant_name')
      && !appJs.includes('skuOf(o)') && !appJs.includes('`SKU ${v.sku}`')
      && appJs.includes('معرف SKU (productId)'),
    JSON.stringify(linkedShipments.map((x) => [x.code, x.sheet_product_name])));
  // محاكاة رد شركة التوصيل بشكل الوثائق الحالية حرفيًا: Shipment بلا
  // منتجات/معرفات في المخرجات (hasProducts فقط)، والربط بمرجع الطلبية
  // ومعرفها المحفوظ عند الرفع — 4 معرفات لنفس المنتج = 16/12 باسمه
  const accuratessJs = readFileSync(join(ROOT, 'src/accuratess.js'), 'utf8');
  const docOrders = [];
  const docShipments = [];
  for (let v = 1; v <= 4; v++) {
    for (let i = 0; i < 7; i++) {
      const oid = v * 100 + i;
      docOrders.push({ id: oid, product: 'منتج A', variant: '', notes: `SKU ${100 + v}`,
        shipment_sku: String(100 + v) });
      docShipments.push({ code: `DOC${oid}`, ref_number: `ORD-${oid}`,
        status_code: i < 4 ? 'DTR' : 'RTRN', description: 'منتج A × 1',
        customer_due: i < 4 ? 100 : -20, collected_amount: i < 4 ? 120 : 0,
        return_fees: i < 4 ? 0 : 20,
        raw_json: JSON.stringify({ code: `DOC${oid}`, refNumber: `ORD-${oid}`,
          hasProducts: true, description: 'منتج A × 1',
          status: { code: i < 4 ? 'DTR' : 'RTRN' } }) });
    }
  }
  const docAgg = aggregateCatalogStats(catalogExample, docShipments, docOrders);
  const docEnriched = enrichCompanyShipments(catalogExample, docShipments, docOrders);
  check('رد الشركة بلا معرفات: التجميع بالمرجع والمعرف المحفوظ 16/12 باسم الشيت',
    extractShipmentSkus(JSON.parse(docShipments[0].raw_json)).length === 0
      && docAgg[0].sheet_name === 'منتج A'
      && docAgg[0].stats.delivered === 16 && docAgg[0].stats.returned === 12
      && docAgg[0].variants.every((v) => v.stats.delivered === 4 && v.stats.returned === 3)
      && docEnriched.every((x) => x.sheet_product_name === 'منتج A')
      && accuratessJs.includes('hasProducts')
      && !/listShipments[\s\S]*?shipmentProducts\s*\{/.test(accuratessJs),
    JSON.stringify(docAgg[0].stats));
  // المتغير بمعرف SKU وحده كما أمر ميلود: لا مقاس شيت ولا وصف ولا
  // هاتف. الشحنة القديمة بلا معرف محفوظ ولا كود مرتبط بطلبية رفعها
  // متغيرها مجهول، وما عُرف جزئيًا من الشيت يُقال في variant_partial.
  const variantCatalog = [{ id: 5, sheet_name: 'جيلي رجالي أنيق', variants: [
    { id: 51, product_id: 5, sku: '501', variant_name: 'أسود / XL' },
    { id: 52, product_id: 5, sku: '502', variant_name: 'أبيض / L' },
  ] }];
  const variantOrders = [
    { id: 900, product: 'جيلي رجالي أنيق', variant: 'أسود/XL', notes: '', phone: '0911111111' },
    { id: 901, product: 'جيلي رجالي أنيق', variant: 'أبيض / L', notes: '', phone: '0922222222' },
    { id: 902, product: 'منتج بلا تسجيل', variant: 'أحمر / M', notes: '', phone: '0933333333' },
  ];
  const variantEnriched = enrichCompanyShipments(variantCatalog, [
    { code: 'V1', status_code: 'RTRN', sku: '502', description: 'وصف شركة', ref_number: '' },
    { code: 'V2', status_code: 'RTRN', description: 'جيلي رجالي أنيق × 1', ref_number: 'ORD-900' },
    { code: 'V3', status_code: 'RTRN', description: 'جيلي رجالي أنيق أبيض / L × 1', ref_number: '' },
    { code: 'V4', status_code: 'RTRN', description: 'جيلي رجالي أنيق × 1', ref_number: 'ORD-9999',
      recipient_mobile: '218911111111' },
    { code: 'V5', status_code: 'RTRN', description: 'منتج بلا تسجيل × 1', ref_number: 'ORD-902' },
    { code: 'V6', status_code: 'RTRN', description: 'جيلي رجالي أنيق × 1', ref_number: '',
      recipient_mobile: '0999999999' },
  ], variantOrders);
  check('المتغير بمعرف SKU وحده: الشيت والوصف والهاتف لا يحددون متغيرًا',
    variantEnriched[0].variant_name === 'أبيض / L'
      && variantEnriched[1].variant_name === ''
      && variantEnriched[1].variant_partial === 'غير معروف — في الشيت: أسود/XL'
      && variantEnriched[2].variant_name === '' && variantEnriched[2].variant_partial === ''
      && variantEnriched[3].variant_name === '' && variantEnriched[3].variant_partial === ''
      && variantEnriched[4].variant_name === ''
      && variantEnriched[4].variant_partial === 'غير معروف — في الشيت: أحمر / M'
      && variantEnriched[5].variant_name === '' && variantEnriched[5].variant_partial === ''
      && appJs.includes('showVariant: true') && appJs.includes("<th scope=\"col\">${t('اسم المتغير', 'Variant')}</th>")
      && appJs.includes('variant_partial') && appJs.includes("'غير معروف'"),
    JSON.stringify(variantEnriched.map((x) => [x.code, x.sku, x.variant_name, x.variant_partial])));
  // سلسلة المتغير التفصيلي بمعرفه: اختيار صريح يفوز على مقاس شيت غامض،
  // والغامض وحده لا يُخمَّن، والمرتجع يعرض الاسم التفصيلي من قاعدتنا
  // بمعرف SKU المحفوظ (عباية/فيست كما سجلها ميلود بأسعار شرائها).
  const detailedCatalog = [
    { id: 20, sheet_name: 'طقم ليبي ملكي', variants: [1, 2, 3, 4].map((n) => ({
      id: 200 + n, product_id: 20, sku: String(50641461 + n),
      variant_name: `عباية أسود - ${n}`, purchase_price: 145 })) },
    { id: 21, sheet_name: 'جيلي رجالي أنيق', variants: [
      { id: 211, product_id: 21, sku: '50641450', variant_name: 'فيست غولف رصاصي - M', purchase_price: 70 },
      { id: 212, product_id: 21, sku: '50641454', variant_name: 'فيست غولف بني - M', purchase_price: 70 },
    ] },
  ];
  const explicitWins = resolveShipmentVariant(detailedCatalog,
    { product: 'طقم ليبي ملكي', variant: 'أسود', notes: 'SKU 50641464', quantity: 1 });
  const ambiguousSheet = resolveShipmentVariant(detailedCatalog,
    { product: 'طقم ليبي ملكي', variant: 'أسود', notes: '', quantity: 1 });
  const ambiguousSize = resolveShipmentVariant(detailedCatalog,
    { product: 'جيلي رجالي أنيق', variant: 'M', notes: '', quantity: 1 });
  const detailedReturn = enrichCompanyShipments(detailedCatalog, [
    { code: 'DET-1', status_code: 'RTRN', sku: '50641464', description: 'طقم ليبي ملكي × 1', ref_number: '' },
    { code: 'DET-2', status_code: 'RTRN', description: 'جيلي رجالي أنيق × 1', ref_number: 'ORD-950' },
  ], [{ id: 950, product: 'جيلي رجالي أنيق', variant: 'M', notes: 'variant:212',
    shipment_sku: '50641454', phone: '0911111111' }]);
  check('المتغير التفصيلي بمعرفه: الصريح يفوز والغامض لا يُخمَّن والمرتجع باسمه من قاعدتنا',
    explicitWins?.variant?.sku === '50641464'
      && explicitWins?.variant?.variant_name === 'عباية أسود - 3'
      && ambiguousSheet === null && ambiguousSize === null
      && detailedReturn[0].variant_name === 'عباية أسود - 3'
      && detailedReturn[1].sku === '50641454'
      && detailedReturn[1].variant_name === 'فيست غولف بني - M'
      && appJs.includes('orderByRefForCost')
      && serverJs.includes('params.variantId || params.sku'),
    JSON.stringify({ explicit: explicitWins?.variant?.sku,
      returns: detailedReturn.map((x) => [x.sku, x.variant_name]) }));
  // شكوى ميلود: مرتجعات الطقم والجيلي «—» ولا يظهر إلا منشر/أداة
  // التكوير (متغير وحيد). الشحنات القديمة بلا SKU ولا اختيار صريح ووصفها
  // عند الشركة «عباية»/«فيست» لا اسم الشيت، فكان ربط الهاتف يفشل.
  const subCatalog = [
    { id: 30, sheet_name: 'طقم ليبي ملكي', variants: [
      ...[1, 2, 3, 4].map((n) => ({ id: 300 + n, product_id: 30,
        sku: String(50641461 + n), variant_name: `عباية أسود - ${n}` })),
      ...[1, 2, 3, 4].map((n) => ({ id: 310 + n, product_id: 30,
        sku: String(50641465 + n), variant_name: `عباية أزرق كحلي - ${n}` })),
    ] },
    { id: 31, sheet_name: 'جيلي رجالي أنيق', variants: [
      { id: 321, product_id: 31, sku: '50641450', variant_name: 'فيست غولف رصاصي - M' },
      { id: 322, product_id: 31, sku: '50641454', variant_name: 'فيست غولف بني - M' },
      { id: 323, product_id: 31, sku: '50641457', variant_name: 'فيست غولف بني - 2XL' },
      { id: 324, product_id: 31, sku: '50641458', variant_name: 'فيست غولف رصاصي فاتح - M' },
    ] },
  ];
  const subOrders = [
    { id: 960, product: 'طقم ليبي ملكي', variant: 'أسود/2', notes: '', phone: '0911111111' },
    { id: 961, product: 'جيلي رجالي أنيق', variant: 'بني/2XL', notes: '', phone: '0922222222' },
    { id: 962, product: 'طقم ليبي ملكي', variant: '', notes: '', phone: '0933333333',
      sheet_data: JSON.stringify(['1/1', 'طقم ليبي ملكي', 'زبون', '0933333333',
        'طرابلس', 'طرابلس', '1', 'أزرق كحلي/3', '320', '15', '335']) },
    { id: 963, product: 'جيلي رجالي أنيق', variant: 'رصاصي/M', notes: '', phone: '0944444444' },
    { id: 964, product: 'طقم ليبي ملكي', variant: 'أسود', notes: '', phone: '0955555555' },
  ];
  const subEnriched = enrichCompanyShipments(subCatalog, [
    { code: 'S1', status_code: 'RTRN', description: 'عباية × 1', ref_number: '',
      recipient_mobile: '218911111111' },
    { code: 'S2', status_code: 'RTRN', description: 'فيست × 1', ref_number: 'ORD-9998',
      recipient_mobile: '0922222222' },
    { code: 'S3', status_code: 'RTRN', description: 'عباية × 1', ref_number: 'ORD-962' },
    { code: 'S4', status_code: 'RTRN', description: 'جيلي رجالي أنيق × 1', ref_number: 'ORD-963' },
    { code: 'S5', status_code: 'RTRN', description: 'طقم ليبي ملكي × 1', ref_number: 'ORD-964' },
    { code: 'S6', status_code: 'RTRN', description: 'عباية أسود 4 × 1', ref_number: '',
      recipient_mobile: '0999999999' },
    { code: 'S7', status_code: 'RTRN', description: 'عباية × 1', ref_number: '',
      recipient_mobile: '0988888888' },
  ], subOrders);
  check('طقم وجيلي بلا SKU: المتغير مجهول والجزئي من الشيت يُقال كما هو',
    subEnriched.every((x) => x.variant_name === '' && x.sku === '')
      && subEnriched[0].variant_partial === '' && subEnriched[1].variant_partial === ''
      && subEnriched[2].variant_partial === 'غير معروف — في الشيت: أزرق كحلي/3'
      && subEnriched[3].variant_partial === 'غير معروف — في الشيت: رصاصي/M'
      && subEnriched[4].variant_partial === 'غير معروف — في الشيت: أسود'
      && subEnriched[5].variant_partial === '' && subEnriched[6].variant_partial === ''
      && subEnriched[0].sheet_product_name === 'طقم ليبي ملكي'
      && subEnriched[1].sheet_product_name === 'جيلي رجالي أنيق',
    JSON.stringify(subEnriched.map((x) => [x.code, x.sheet_product_name, x.variant_name, x.variant_partial])));
  // الربط بكود التتبع N704xxxx: مرتجع الشركة بلا مرجع وبلا معرف في
  // ردها، لكن كوده هو كود شحنة رفعناها ومعرفها محفوظ عند الرفع،
  // فيظهر متغيره الفرعي من قاعدتنا. ومقاس «1» وحده جزئي صريح.
  const codeLinked = enrichCompanyShipments(subCatalog, [
    { code: 'N7049999', status_code: 'RTRN', description: 'عباية × 1', ref_number: '' },
    { code: 'N7048888', status_code: 'RTRN', description: 'طقم ليبي ملكي × 1', ref_number: 'ORD-970' },
    { code: 'N7047777', status_code: 'RTRN', description: 'فيست × 1', ref_number: '' },
  ], [
    { id: 969, product: 'طقم ليبي ملكي', variant: '2', notes: 'variant:302',
      shipment_code: 'N7049999', shipment_sku: '50641463', phone: '0911111111' },
    { id: 970, product: 'طقم ليبي ملكي', variant: '1', notes: '', phone: '0922222222' },
  ]);
  check('المرتجع يُربط بكود تتبعه لطلبية رفعه ومعرفها، ومقاس 1 جزئي صريح',
    codeLinked[0].sku === '50641463' && codeLinked[0].variant_name === 'عباية أسود - 2'
      && codeLinked[1].variant_name === ''
      && codeLinked[1].variant_partial === 'مقاس 1 — اللون غير معروف'
      && codeLinked[2].variant_name === '' && codeLinked[2].variant_partial === ''
      && serverJs.includes('s.code AS shipment_code')
      && serverJs.includes("db.prepare('SELECT * FROM shipments WHERE code = ?')"),
    JSON.stringify(codeLinked.map((x) => [x.code, x.sku, x.variant_name, x.variant_partial])));
  // كود N غير مسجل عندنا: معرف المرتجع من شركة التوصيل (تفاصيلها)
  // يُقارَن مع SKU قاعدتنا فيُعرف الاسم التفصيلي ومعرفه؛ ومعرف غريب
  // لا يطابق متغيرًا مسجلًا لا يُنسب لمتغير خطأ ويبقى مجهولًا.
  const companySkuLinked = enrichCompanyShipments(subCatalog, [
    { code: 'N7046666', status_code: 'RTRN', description: 'عباية × 1', ref_number: '',
      raw_json: JSON.stringify({ code: 'N7046666', hasProducts: true,
        shipmentProducts: [{ productId: 50641468, quantity: 1 }] }) },
    { code: 'N7045555', status_code: 'RTRN', description: 'فيست × 1', ref_number: '',
      raw_json: JSON.stringify({ code: 'N7045555', hasProducts: true }) },
    { code: 'N7044444', status_code: 'RTRN', description: 'فيست × 1', ref_number: '',
      raw_json: JSON.stringify({ code: 'N7044444',
        shipmentProducts: [{ productId: 99999999, quantity: 1 }] }) },
  ], []);
  check('كود غير مسجل: معرف الشركة يُقارَن بـSKU قاعدتنا، والغريب لا يُخترع له متغير',
    companySkuLinked[0].sku === '50641468'
      && companySkuLinked[0].variant_name === 'عباية أزرق كحلي - 3'
      && companySkuLinked[0].variant_sku === '50641468'
      && companySkuLinked[1].variant_name === '' && companySkuLinked[1].sku === ''
      && companySkuLinked[2].variant_name === '' && companySkuLinked[2].sku === ''
      && serverJs.includes('needSku') && serverJs.includes('company_sku_checked_at')
      && appJs.includes('المعرف: ${sku}') && appJs.includes('orderByShipmentCode'),
    JSON.stringify(companySkuLinked.map((x) => [x.code, x.sku, x.variant_name])));
  // ناشر الملابس 299 EXCLD: الشركة تحصّل 299+شحن 15=314، تأخذ
  // حقها 21 (توصيل 15 + تحصيل 6) فيبقى المستحق 299−6=293 لا 299،
  // والفرق 6 سببه رسوم التحصيل بأرقام الشركة نفسها.
  const rackAgg = aggregateCatalogStats(
    [{ id: 9, sheet_name: 'حامل تجفيف الملابس', variants: [{ id: 91, product_id: 9, sku: '777' }] }],
    [{ code: 'RACK1', status_code: 'DTR', sku: '777', description: 'حامل تجفيف الملابس × 1',
      price: 299, total_amount: 314, collected_amount: 314, customer_due: 293,
      delivery_fees: 15, collection_fees: 6, extra_weight_fees: 0,
      delivery_commission: 0, tax: 0, post_fees: 0, all_due_fees: 21 }], []);
  check('299 EXCLD: اقتطاعات الشركة 21 والمستحق 293 والفرق عن السعر 6 تحصيل',
    rackAgg[0].stats.deliveredPrice === 299 && rackAgg[0].stats.deliveredCollected === 314
      && rackAgg[0].stats.companyDeductions === 21 && rackAgg[0].stats.deliveredDue === 293
      && rackAgg[0].stats.shortfallFromPrice === 6 && rackAgg[0].stats.collectionFees === 6
      && rackAgg[0].variants[0].stats.shortfallFromPrice === 6
      && serverJs.includes("shipmentPrice: finalPriceFor(cand)") && serverJs.includes("priceTypeCode: 'INCLD'")
      && serverJs.includes('extra_weight_fees=COALESCE(excluded.extra_weight_fees, company_shipments.extra_weight_fees)')
      && serverJs.includes('delivery_commission=COALESCE(excluded.delivery_commission, company_shipments.delivery_commission)')
      && appJs.includes('companyDeductionsLine') && appJs.includes('الفرق عن سعر المنتج')
      && !appJs.includes('بنود رسوم الشركة عن المسلّمة'),
    JSON.stringify(rackAgg[0].stats));
  // تصحيح ميلود: لا حساب من عندنا. أرقام API كما هي ولو اختلف مجموع
  // البنود (توصيل 25 + عمولة 10) عن فرق المحصّل 324 والمستحق 299،
  // وكل الرسوم المستحقة 25 كما أرسلتها الشركة: المستحق يبقى 299 حرفيًا.
  const rackAgg2 = aggregateCatalogStats(
    [{ id: 9, sheet_name: 'حامل تجفيف الملابس', variants: [{ id: 91, product_id: 9, sku: '777' }] }],
    [{ code: 'RACK2', status_code: 'DTR', sku: '777', description: 'حامل تجفيف الملابس × 1',
      price: 299, total_amount: 324, collected_amount: 324, customer_due: 299,
      delivery_fees: 25, delivery_commission: 10, collection_fees: 0,
      extra_weight_fees: 0, tax: 0, post_fees: 0, all_due_fees: 25 }], []);
  check('أرقام API كما هي: المستحق 299 وكل الرسوم 25 رغم بنود 25+10',
    rackAgg2[0].stats.companyDeductions === 25 && rackAgg2[0].stats.deliveredDue === 299
      && rackAgg2[0].stats.due === 299 && rackAgg2[0].stats.shortfallFromPrice === 0
      && rackAgg2[0].stats.deliveryFees === 25 && rackAgg2[0].stats.deliveryCommission === 10
      && !appJs.includes('companyFeeItemsTotal')
      && appJs.includes('بنود رسوم الشركة كما في API') && appJs.includes('لا تُجمع فوق كل الرسوم المستحقة') && appJs.includes('رسوم شحن محصّلة من الزبون')
      && appJs.includes('return Number(x.customer_due) || 0;'),
    JSON.stringify(rackAgg2[0].stats));
  check('تصفيرات 2026-12 المؤرخة معطلة: لا مسح على قاعدة مسترجعة بلا مفاتيح',
    serverJs.includes("wipeOrdersAndCompany20261223")
      && serverJs.includes('ترحيلات/تصفيرات مؤرخة منجزة في الإنتاج')
      && !serverJs.includes('DELETE FROM company_paid_shipments')
      && !serverJs.includes('DELETE FROM payouts')
      && !serverJs.includes('DELETE FROM products'));
  // تصفير شواهد الحذف مرة واحدة: صف الشيت المحذوف يعود بالسحب كاملًا
  // بحالة العمود L، ثم حذف لاحق يمنع عودته من جديد كالمعتاد
  const tombDb = openDb(join(tmp, 'tombstone-reset.db'));
  const tombChannel = { id: 31, name: 'قناة شواهد', start_row: 2 };
  const tombHeader = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity',
    'Variant', 'price', 'delevery', 'total', 'حالة الطلب'];
  const tombRow = ['23/12 - 12H: 00M', 'منتج A', 'زبون وهمي', '0955555555', 'طرابلس', 'طرابلس',
    1, 'أسود/xl', 100, 15, 115, 'مؤكدة'];
  upsertOrders(tombDb, channelRowsToOrders([tombHeader, tombRow], tombChannel),
    { source: 'channel', insertOnly: true });
  deleteOrders(tombDb, [tombDb.prepare('SELECT id FROM orders').get().id], 'admin');
  const skippedBefore = upsertOrders(tombDb, channelRowsToOrders([tombHeader, tombRow], tombChannel),
    { source: 'channel', insertOnly: true });
  tombDb.exec('DELETE FROM deleted_orders;'); // محاكاة تصفير الإقلاع لمرة واحدة
  const tombstonesAfter = tombDb.prepare('SELECT COUNT(*) AS n FROM deleted_orders').get().n;
  const backPull = upsertOrders(tombDb, channelRowsToOrders([tombHeader, tombRow], tombChannel),
    { source: 'channel', insertOnly: true });
  const backOrder = tombDb.prepare('SELECT * FROM orders').get();
  deleteOrders(tombDb, [backOrder.id], 'admin');
  const skippedAfter = upsertOrders(tombDb, channelRowsToOrders([tombHeader, tombRow], tombChannel),
    { source: 'channel', insertOnly: true });
  check('الشواهد تمنع العودة وتصفيرها المؤرخ معطل لا يمسحها عند الإقلاع',
    serverJs.includes("clearDeletedOrdersTombstones20261223")
      && !serverJs.includes('DELETE FROM deleted_orders')
      && skippedBefore.inserted === 0 && skippedBefore.deletedSkipped === 1
      && tombstonesAfter === 0 && backPull.inserted === 1
      && backOrder.status === 'مؤكدة' && backOrder.sheet_status === 'مؤكدة'
      && skippedAfter.inserted === 0 && skippedAfter.deletedSkipped === 1,
    `back=${backPull.inserted} status=${backOrder.status} skippedAfter=${skippedAfter.deletedSkipped}`);
  r = await call(`/api/products/${catalogId}`, { method: 'DELETE', cookie: viewer });
  check('المشاهد لا يحذف منتجًا', r.status === 403);
  // ---------- سحب الشيت كاملًا وعمود L «حالة الطلب» حرفيًا ----------
  const sheetDb = openDb(join(tmp, 'sheet-status.db'));
  const sheetChannel = { id: 21, name: 'قناة حالة الشيت', start_row: 2 };
  const sheetHeader = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity',
    'Variant', 'price', 'delevery', 'total', 'حالة الطلب', 'عدد الاتصالات', 'ملاحظات'];
  const sheetRows = [
    ['23/12 - 10H: 00M', 'منتج A', 'زبون 1', '0911111111', 'طرابلس', 'طرابلس', 1, 'متغير 1', 100, 15, 115, 'مؤكدة', '', 'ملاحظة 1'],
    ['23/12 - 10H: 05M', 'منتج A', 'زبون 2', '0922222222', 'طرابلس', 'طرابلس', 1, 'متغير 2', 100, 15, 115, 'لا يرد', '2 لا يرد', ''],
    ['23/12 - 10H: 10M', 'منتج A', 'زبون 3', '0933333333', 'طرابلس', 'طرابلس', 1, 'متغير 3', 100, 15, 115, 'ملغاة', '', ''],
    ['23/12 - 10H: 15M', 'منتج A', 'زبون 4', '0944444444', 'طرابلس', 'طرابلس', 1, 'متغير 4', 100, 15, 115, 'تم التأكيد', '', ''],
  ];
  const sheetPull1 = upsertOrders(sheetDb, channelRowsToOrders([sheetHeader, ...sheetRows], sheetChannel),
    { source: 'channel', insertOnly: true });
  const sheetOrders = sheetDb.prepare('SELECT * FROM orders ORDER BY id').all();
  const sheetStats = computeStats(sheetOrders, []);
  check('عمود L يُسحب حرفيًا ونسبة التأكيد منه',
    sheetPull1.inserted === 4
      && sheetOrders.map((o) => o.status).join('|') === 'مؤكدة|لا يرد|ملغاة|تم التأكيد'
      && sheetOrders[0].sheet_status === 'مؤكدة' && sheetOrders[0].sheet_notes === 'ملاحظة 1'
      && sheetOrders[0].notes === '' && JSON.parse(sheetOrders[0].sheet_data)[11] === 'مؤكدة'
      && sheetStats.confirmed === 2 && sheetStats.confirmationRate === 50
      && sheetStats.noAnswer === 1 && sheetStats.cancelled === 1,
    JSON.stringify({ statuses: sheetOrders.map((o) => o.status), sheetStats }));
  // صارت مؤكدة في الشيت: تُحفظ مؤكدة في قاعدة البيانات بأمر ميلود
  // 2026-12-26، وباقي الحقول لا تنعكس من الشيت أبدًا
  const changedRows = sheetRows.map((row) => [...row]);
  changedRows[1][11] = 'مؤكدة'; changedRows[1][12] = '';
  const sheetPull2 = upsertOrders(sheetDb, channelRowsToOrders([sheetHeader, ...changedRows], sheetChannel),
    { source: 'channel', insertOnly: true });
  const afterChange = sheetDb.prepare("SELECT status, sheet_status FROM orders WHERE phone = '0922222222'").get();
  const statusEvents = sheetDb.prepare("SELECT COUNT(*) AS n FROM order_events WHERE type = 'status'").get().n;
  check('مؤكدة الشيت تُحفظ في قاعدة البيانات وتُحسب في المؤكدة',
    sheetPull2.inserted === 0 && sheetPull2.updated === 0 && sheetPull2.statusChanged === 1
      && sheetPull2.duplicateSkipped === 4
      && afterChange.status === 'مؤكدة' && afterChange.sheet_status === 'مؤكدة'
      && statusEvents === 1
      && computeStats(sheetDb.prepare('SELECT * FROM orders').all(), []).confirmationRate === 75,
    JSON.stringify({ sheetPull2, afterChange, statusEvents }));
  // عنوان الحالة غائب: العمود L نفسه يُقرأ
  const noHeaderStatus = channelRowsToOrders(
    [['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity', 'Variant', 'price', 'delevery', 'total', '', '', ''],
     sheetRows[0]], sheetChannel)[0];
  check('بلا عنوان حالة يُقرأ العمود L نفسه', noHeaderStatus.status === 'مؤكدة');
  // المرفوعة لا ترجع لحالة الشيت، والمحذوفة لا تحيا بتغيّر حالتها في الشيت
  const uploadedId = sheetOrders[0].id;
  sheetDb.prepare("UPDATE orders SET status = 'مرفوعة لشركة التوصيل' WHERE id = ?").run(uploadedId);
  sheetDb.prepare(`INSERT INTO shipments(order_id, code, ref_number, status_code, status_name, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?)`).run(uploadedId, 'TEST-UP-1', `ORD-${uploadedId}`, 'PKR', 'طلب شحن',
    new Date().toISOString(), new Date().toISOString());
  const deletedId = sheetOrders[2].id;
  deleteOrders(sheetDb, [deletedId], 'admin');
  const changedAgain = changedRows.map((row) => [...row]);
  changedAgain[0][11] = 'لا يرد'; changedAgain[2][11] = 'مؤكدة';
  upsertOrders(sheetDb, channelRowsToOrders([sheetHeader, ...changedAgain], sheetChannel),
    { source: 'channel', insertOnly: true });
  const uploadedAfter = sheetDb.prepare('SELECT status, sheet_status FROM orders WHERE id = ?').get(uploadedId);
  const deletedBack = sheetDb.prepare('SELECT COUNT(*) AS n FROM orders WHERE id = ?').get(deletedId).n;
  check('المرفوعة تبقى مرفوعة والمحذوفة لا تعود رغم تغيّر الشيت',
    uploadedAfter.status === 'مرفوعة لشركة التوصيل' && uploadedAfter.sheet_status === 'مؤكدة'
      && deletedBack === 0, JSON.stringify({ uploadedAfter, deletedBack }));
  sheetDb.close();
  // صورتا ميلود: العامل واردة اليوم 34 والمؤكدة 15 (7 بانتظار الرفع +
  // 8 مرفوعة) وشريط كل الوقت مؤكدة 7 وبدون حالة 9؛ ثم دخلت 7 واردة
  // جديدة فصارت 41 لكن المؤكدة هبطت 11 والشريط 3 وبدون حالة 20، لأن
  // سحب الشيت مسح 4 تأكيدات من المنصة بقي عمود L فيها فارغًا كما كان.
  // بعد القاعدة الجديدة: إعادة السحب لا تمس قاعدة البيانات أصلًا،
  // ولو تغيّر عمود L فعلًا في الشيت.
  const roleDb = openDb(join(tmp, 'role-numbers.db'));
  const roleRow = (i, day, status) => [
    `${day}/12 - 10H: ${String(i % 60).padStart(2, '0')}M`, 'منتج الأرقام', `زبون ${i}`,
    `09${String(10000000 + i)}`, 'طرابلس', 'طرابلس', 1, '', 100, 15, 115, status, '', ''];
  const roleTodayStatuses = [
    'مؤكدة', 'مؤكدة', 'مؤكدة', '', '', '', '',
    ...Array(8).fill('مؤكدة'), ...Array(9).fill(''),
    ...Array(4).fill('لم يتم الرد'), ...Array(3).fill('خارج التغطية'),
    ...Array(2).fill('مغلق'), 'ملغاة',
  ];
  const roleOlderStatuses = [
    ...Array(4).fill('لم يتم الرد'), ...Array(3).fill('خارج التغطية'),
    ...Array(2).fill('مغلق'), 'مؤجلة',
  ];
  const roleRows = [
    ...roleTodayStatuses.map((status, i) => roleRow(i + 1, 24, status)),
    ...roleOlderStatuses.map((status, i) => roleRow(101 + i, 23, status)),
  ];
  upsertOrders(roleDb, channelRowsToOrders([sheetHeader, ...roleRows], sheetChannel),
    { source: 'channel', insertOnly: true });
  // عامل التأكيد أكّد الأربع الفارغة في المنصة، وثمانية رُفعت للشركة
  roleDb.prepare("UPDATE orders SET status='مؤكدة' WHERE day='2026-12-24' AND status='' AND id IN (SELECT id FROM orders WHERE day='2026-12-24' AND status='' ORDER BY id LIMIT 4)").run();
  roleDb.prepare("UPDATE orders SET status='مرفوعة لشركة التوصيل' WHERE id IN (SELECT id FROM orders WHERE day='2026-12-24' AND status='مؤكدة' ORDER BY id DESC LIMIT 8)").run();
  const roleNumbers = () => {
    const all = roleDb.prepare('SELECT * FROM orders ORDER BY id').all();
    const today = all.filter((o) => o.day === '2026-12-24');
    const strip = all.filter((o) => !o.hidden_from_table && o.status !== 'مرفوعة لشركة التوصيل');
    const count = (rows, status) => rows.filter((o) => (o.status || 'بدون حالة') === status).length;
    return { incoming: today.length, confirmed: computeStats(today, []).confirmed,
      stripConfirmed: count(strip, 'مؤكدة'), stripBlank: count(strip, 'بدون حالة'),
      stripNoAnswer: count(strip, 'لم يتم الرد'), stripOutside: count(strip, 'خارج التغطية') };
  };
  const roleBefore = roleNumbers();
  const roleNewRows = Array.from({ length: 7 }, (_, i) => roleRow(201 + i, 24, ''));
  upsertOrders(roleDb, channelRowsToOrders([sheetHeader, ...roleRows, ...roleNewRows], sheetChannel),
    { source: 'channel', insertOnly: true });
  const roleAfterSync = roleNumbers();
  // تغيّر عمود L فعلًا: تأكيد منصة صار ملغاة في الشيت، ومؤكدة شيت صارت فارغة — لا يسري شيء
  const roleChangedRows = [...roleRows, ...roleNewRows].map((row) => [...row]);
  roleChangedRows[3][11] = 'ملغاة'; roleChangedRows[0][11] = '';
  upsertOrders(roleDb, channelRowsToOrders([sheetHeader, ...roleChangedRows], sheetChannel),
    { source: 'channel', insertOnly: true });
  const roleAfterSheetChange = roleNumbers();
  check('أرقام الحسابين: سحب الشيت لا يغيّر قاعدة البيانات ولو تغيّر عمود L',
    roleBefore.incoming === 34 && roleBefore.confirmed === 15
      && roleBefore.stripConfirmed === 7 && roleBefore.stripBlank === 9
      && roleBefore.stripNoAnswer === 8 && roleBefore.stripOutside === 6
      && roleAfterSync.incoming === 41 && roleAfterSync.confirmed === 15
      && roleAfterSync.stripConfirmed === 7 && roleAfterSync.stripBlank === 16
      && roleAfterSheetChange.confirmed === 15 && roleAfterSheetChange.stripConfirmed === 7
      && roleAfterSheetChange.stripBlank === 16
      && appJs.includes('localStorage.getItem(`period:${state.user.id}`)')
      && appJs.includes('بتاريخ تأكيدها · تشمل المرفوعة')
      && appJs.includes('مؤكدة بانتظار الرفع')
      && appJs.includes('كل الوقت، بلا المرفوعة والمخفية'),
    JSON.stringify({ roleBefore, roleAfterSync, roleAfterSheetChange }));
  roleDb.close();
  // خانة نسبة التأكيد: المؤكدة وكوست التأكيد فقط بلا باقي الحالات،
  // والكوست = الإنفاق الكلي في الفترة ÷ الطلبات المؤكدة.
  check('نسبة التأكيد: المؤكدة وكوست التأكيد فقط والكوست إنفاق كلي ÷ مؤكدة',
    appJs.includes('const confirmationCostDenominator = adminConfirmed.length;')
      && appJs.includes('? profitAdSpend / confirmationCostDenominator : null;')
      && appJs.includes('confirmationCostUsd !== null')
      && appJs.includes('كوست التأكيد = الإنفاق الكلي في الفترة ÷ الطلبات المؤكدة بتاريخ تأكيدها (${adminConfirmed.length})')
      && !appJs.includes('const confirmLegend')
      && !appJs.includes('const legendOrder'));
  // خانة نسبة التوصيل: المسلّمة والكوست النهائي فقط بلا باقي الحالات،
  // والكوست = الإنفاق الكلي في الفترة ÷ الطلبات المسلّمة.
  check('نسبة التوصيل: المسلّمة والكوست النهائي فقط والكوست إنفاق كلي ÷ مسلّمة',
    appJs.includes('const finalCostUsd = !confirmationView && cDelivered.length && profitAdSpendKnown')
      && appJs.includes('? profitAdSpend / cDelivered.length : null;')
      && appJs.includes('cDelivered.length}</b>')
      && appJs.includes('finalCostUsd !== null')
      && appJs.includes('الكوست النهائي = الإنفاق الكلي في الفترة ÷ الطلبات المسلّمة (${cDelivered.length})')
      && !appJs.includes('>مرتجعة <b>${cReturned.length}</b>')
      && !appJs.includes('قيد التوصيل الآن نحو الزبون (لكل الوقت) <b>${cInTransitNow.length}</b>')
      && !appJs.includes('المرفوعة في الفترة <b>${uploadedCount}</b>'));
  // ---------- المخزون عبر SKU: ابتدائي لكل منتج، حركة مجمّعة عبر معرفاته ----------
  const { computeCatalogInventory, setProductStock, deliveredPurchaseCost } = await import('../src/products.js');
  const invCatalog = [{ id: 7, sheet_name: 'منتج مخزون', stock_initial: 100,
    stock_baseline_at: '2026-01-01T00:00:00.000Z',
    variants: [{ id: 1, sku: '201' }, { id: 2, sku: '202' }] }];
  const invShipments = [
    { code: 'S1', status_code: 'DTR', sku: '201', description: 'منتج مخزون × 2', company_created_at: '2026-01-02T00:00:00.000Z' },
    { code: 'S2', status_code: 'RTRN', sku: '202', description: 'منتج مخزون × 3', company_created_at: '2026-01-03T00:00:00.000Z' },
    { code: 'S3', status_code: 'OTD', sku: '202', description: 'منتج مخزون × 1', company_created_at: '2026-01-04T00:00:00.000Z' },
    { code: 'S4', status_code: 'DTR', sku: '999', description: 'منتج آخر × 50', company_created_at: '2026-01-04T00:00:00.000Z' },
    { code: 'S5', status_code: 'DTR', sku: '201', description: 'منتج مخزون × 40', company_created_at: '2025-12-31T00:00:00.000Z' },
  ];
  const inv = computeCatalogInventory(invCatalog, invShipments, [])[0].inventory;
  check('المخزون مجمّع عبر المعرفين باسم المنتج: 100 − 6 مرفوعة + 3 مرتجعة = 97',
    inv.uploadedPieces === 6 && inv.deliveredPieces === 2 && inv.returnedPieces === 3
      && inv.inTransitPieces === 1 && inv.remaining === 97, JSON.stringify(inv));
  const invNoInitial = computeCatalogInventory(
    [{ ...invCatalog[0], stock_initial: null, stock_baseline_at: null }], invShipments, [])[0].inventory;
  check('بلا مخزون ابتدائي المتبقي null فيظهر — ولا يُخترع رقم',
    invNoInitial.initial === null && invNoInitial.remaining === null);
  // مثال ميلود بالضبط: ابتدائي 20، رفع 10 طلبيات (2×قطعتين + 8×قطعة = 12)
  // فيبقى 8. تسليم 9 (واحد بقطعتين = 10 قطع مسلّمة) ومرتجع واحد بقطعتين:
  // وهو في الطريق (RTS ثم OTR) يبقى المتبقي 8 والمرتجع في الطريق قطعتان،
  // وبعد دخوله المخزن (RCV ثم RTRN) يصبح المتبقي 10 أوتوماتيكيًا.
  const stockExampleCatalog = [{ id: 8, sheet_name: 'منتج المثال', stock_initial: 20,
    stock_baseline_at: '2026-01-01T00:00:00.000Z',
    variants: [{ id: 11, sku: '301' }, { id: 12, sku: '302' }] }];
  const stockExampleQuantities = [2, 2, 1, 1, 1, 1, 1, 1, 1, 1];
  const stockExampleOrders = stockExampleQuantities.map((quantity, i) => ({
    id: i + 1, product: 'منتج المثال', quantity,
    shipment_sku: i % 2 ? '302' : '301',
  }));
  const stockExampleShipments = stockExampleQuantities.map((quantity, i) => ({
    code: `EX-${i + 1}`, ref_number: `ORD-${i + 1}`, status_code: 'OTD',
    sku: i % 2 ? '302' : '301', description: `منتج المثال × ${quantity}`,
    company_created_at: '2026-01-02T00:00:00.000Z',
  }));
  let stockExampleInv = computeCatalogInventory(stockExampleCatalog, stockExampleShipments, stockExampleOrders)[0].inventory;
  check('مثال المخزون: 20 − 12 مرفوعة في 10 طلبيات = 8 باقية',
    stockExampleInv.uploadedPieces === 12 && stockExampleInv.remaining === 8
      && stockExampleInv.returningPieces === 0 && stockExampleInv.warehouseReturnedPieces === 0,
    JSON.stringify(stockExampleInv));
  stockExampleShipments.forEach((x, i) => { x.status_code = i === 1 ? 'RTS' : 'DTR'; });
  stockExampleInv = computeCatalogInventory(stockExampleCatalog, stockExampleShipments, stockExampleOrders)[0].inventory;
  check('المرتجع في الطريق RTS: مسلّمة 10 قطع، الباقي 8، وفي الطريق قطعتان',
    stockExampleInv.deliveredPieces === 10 && stockExampleInv.remaining === 8
      && stockExampleInv.returningPieces === 2 && stockExampleInv.warehouseReturnedPieces === 0
      && stockExampleInv.remainingAfterReturns === 10 && stockExampleInv.inTransitPieces === 0,
    JSON.stringify(stockExampleInv));
  stockExampleShipments[1].status_code = 'OTR';
  stockExampleInv = computeCatalogInventory(stockExampleCatalog, stockExampleShipments, stockExampleOrders)[0].inventory;
  check('المرتجع في الطريق OTR لا يدخل المخزون بعد: الباقي 8',
    stockExampleInv.remaining === 8 && stockExampleInv.returningPieces === 2
      && stockExampleInv.warehouseReturnedPieces === 0, JSON.stringify(stockExampleInv));
  stockExampleShipments[1].status_code = 'RCV';
  stockExampleInv = computeCatalogInventory(stockExampleCatalog, stockExampleShipments, stockExampleOrders)[0].inventory;
  check('دخول المرتجع المخزن RCV يرفع الباقي أوتوماتيكيًا إلى 10',
    stockExampleInv.remaining === 10 && stockExampleInv.returningPieces === 0
      && stockExampleInv.warehouseReturnedPieces === 2 && stockExampleInv.returnedPieces === 2,
    JSON.stringify(stockExampleInv));
  stockExampleShipments[1].status_code = 'RTRN';
  stockExampleInv = computeCatalogInventory(stockExampleCatalog, stockExampleShipments, stockExampleOrders)[0].inventory;
  check('حالة RTRN أيضًا مرتجع داخل المخزن: الباقي 10 وعرض الطريق منفصل',
    stockExampleInv.remaining === 10 && stockExampleInv.returningPieces === 0
      && stockExampleInv.warehouseReturnedPieces === 2
      && appJs.includes('مرتجع في الطريق') && appJs.includes('مرتجع دخل المخزن')
      && appJs.includes('بعد دخول المرتجع') && appJs.includes('returningPieces'),
    JSON.stringify(stockExampleInv));
  r = await call(`/api/products/${catalogId}/stock`, { method: 'PATCH', cookie: viewer, body: { initial: 50 } });
  check('المشاهد لا يضبط المخزون الابتدائي', r.status === 403);
  r = await call(`/api/products/${catalogId}/stock`, { method: 'PATCH', cookie: admin, body: { initial: 50 } });
  const stocked = (r.data.productCatalog || []).find((pr) => pr.id === catalogId);
  check('ضبط الابتدائي للمدير والمتبقي باسم الشيت في البيانات',
    r.status === 200 && stocked?.inventory?.initial === 50 && stocked?.inventory?.remaining === 50
      && appJs.includes('variant-stock-inp') && appJs.includes('المرتجع في الطريق لا يدخل حتى يصل المخزن'),
    JSON.stringify(stocked?.inventory));
  r = await call(`/api/products/${catalogId}/stock`, { method: 'PATCH', cookie: admin, body: { initial: null } });
  check('مسح الابتدائي يعيد المتبقي إلى —',
    (r.data.productCatalog || []).find((pr) => pr.id === catalogId)?.inventory?.remaining === null);

  // ---------- كل SKU بمخزونه وسعر شرائه واسمه الخاص ----------
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج متغيرات',
    variants: [
      { variant_name: 'أسود / XL', sku: '401', purchase_price: 30 },
      { variant_name: 'أبيض / L', sku: '402', purchase_price: 45 },
    ] } });
  check('متغيران لكل منهما اسم ومعرف وسعر شراء خاص',
    r.status === 201 && r.data.product.variants.length === 2
      && r.data.product.variants[0].variant_name === 'أسود / XL'
      && r.data.product.variants[0].purchase_price === 30
      && r.data.product.variants[1].variant_name === 'أبيض / L'
      && r.data.product.variants[1].purchase_price === 45,
    JSON.stringify(r.data.product?.variants));
  const variantProduct = r.data.product;
  const [varBlack, varWhite] = variantProduct.variants;
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج سعر خاطئ', variants: [{ variant_name: 'x', sku: '403', purchase_price: -1 }] } });
  check('سعر شراء سالب مرفوض', r.status === 400);
  r = await call(`/api/products/variants/${varBlack.id}/stock`, { method: 'PATCH', cookie: viewer, body: { initial: 20 } });
  check('المشاهد لا يدخل كمية متغير', r.status === 403);
  r = await call(`/api/products/variants/${varBlack.id}/stock`, { method: 'PATCH', cookie: admin, body: { initial: 20 } });
  r = await call(`/api/products/variants/${varWhite.id}/stock`, { method: 'PATCH', cookie: admin, body: { initial: 10 } });
  const stockedVariants = (r.data.productCatalog || []).find((pr) => pr.id === variantProduct.id);
  check('كمية كل متغير محفوظة وحده ومجموع المنتج باسمه',
    stockedVariants?.variants[0].inventory.initial === 20
      && stockedVariants?.variants[1].inventory.initial === 10
      && stockedVariants?.inventory.initial === 30
      && stockedVariants?.inventory.remaining === 30,
    JSON.stringify(stockedVariants?.inventory));
  const variantShipments = [
    { code: 'V1', status_code: 'DTR', sku: '401', description: 'منتج متغيرات × 2', company_created_at: '2999-01-01T00:00:00.000Z' },
    { code: 'V2', status_code: 'RCV', sku: '401', description: 'منتج متغيرات × 1', company_created_at: '2999-01-01T00:00:00.000Z' },
    { code: 'V3', status_code: 'DTR', sku: '402', description: 'منتج متغيرات × 1', company_created_at: '2999-01-01T00:00:00.000Z' },
    { code: 'V4', status_code: 'RTS', sku: '402', description: 'منتج متغيرات × 3', company_created_at: '2999-01-01T00:00:00.000Z' },
  ];
  const variantInv = computeCatalogInventory([stockedVariants], variantShipments, [])[0];
  check('مخزون كل معرف وحده: أسود 20−3+1=18، أبيض 10−4=6 وفي الطريق 3، المجموع 24',
    variantInv.variants[0].inventory.remaining === 18
      && variantInv.variants[0].inventory.deliveredPieces === 2
      && variantInv.variants[0].inventory.warehouseReturnedPieces === 1
      && variantInv.variants[1].inventory.remaining === 6
      && variantInv.variants[1].inventory.returningPieces === 3
      && variantInv.variants[1].inventory.remainingAfterReturns === 9
      && variantInv.inventory.remaining === 24,
    JSON.stringify(variantInv.variants.map((v) => v.inventory)));
  const piecesFromDesc = (x) => Number(String(x.description).match(/×\s*(\d+)/)[1]);
  const purchase = deliveredPurchaseCost([stockedVariants],
    variantShipments.filter((x) => x.status_code === 'DTR'), piecesFromDesc);
  const purchaseUnknown = deliveredPurchaseCost(
    [{ ...stockedVariants, purchase_price: null,
      variants: stockedVariants.variants.map((v) => ({ ...v, purchase_price: null })) }],
    variantShipments.filter((x) => x.status_code === 'DTR'), piecesFromDesc);
  const purchaseZero = deliveredPurchaseCost(
    [{ ...stockedVariants, purchase_price: 0,
      variants: stockedVariants.variants.map((v) => ({ ...v, purchase_price: 0 })) }],
    variantShipments.filter((x) => x.status_code === 'DTR'), piecesFromDesc);
  check('الربح بسعر شراء المعرف المسلّم: 2×30 + 1×45 = 105، وبلا سعر أو بصفر غير معروف',
    purchase.cost === 105 && purchase.known === true && purchaseUnknown.known === false
      && purchaseZero.known === false
      && appJs.includes('purchaseCostOf') && appJs.includes('purchaseCostForDeliveredShipment'),
    JSON.stringify({ purchase, purchaseUnknown, purchaseZero }));
  r = await call(`/api/products/${variantProduct.id}`, { method: 'PATCH', cookie: admin, body: {
    sheetName: 'منتج متغيرات',
    variants: [
      { variant_name: 'أسود / XXL', sku: '401', purchase_price: 32 },
      { variant_name: 'أبيض / L', sku: '402', purchase_price: 45 },
    ] } });
  const editedVariants = r.data.product?.variants || [];
  check('تعديل اسم المتغير وسعر شرائه يحفظ معرفه الداخلي وكميته',
    r.status === 200 && editedVariants[0].id === varBlack.id
      && editedVariants[0].variant_name === 'أسود / XXL'
      && editedVariants[0].purchase_price === 32
      && editedVariants[0].stock_initial === 20
      && editedVariants[1].stock_initial === 10,
    JSON.stringify(editedVariants));
  // سعر عام أمام اسم الشيت مرة واحدة + سعر خاص أمام SKU مختلف
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج سعر عام', purchasePrice: 25,
    variants: [
      { variant_name: 'عادي', sku: '601' },
      { variant_name: 'خاص', sku: '602', purchase_price: 40 },
    ] } });
  const generalProduct = r.data.product;
  const generalShipments = [
    { code: 'G1', status_code: 'DTR', sku: '601', description: 'منتج سعر عام × 2' },
    { code: 'G2', status_code: 'DTR', sku: '602', description: 'منتج سعر عام × 1' },
  ];
  const generalCost = deliveredPurchaseCost([generalProduct], generalShipments, piecesFromDesc);
  check('السعر العام يصل لكل متغير فارغ وسعر المتغير المختلف يفوز له وحده: 2×25 + 1×40 = 90',
    r.status === 201 && generalProduct.purchase_price === 25
      && generalProduct.variants[0].purchase_price === null
      && generalProduct.variants[0].effective_purchase_price === 25
      && generalProduct.variants[1].effective_purchase_price === 40
      && generalCost.cost === 90 && generalCost.known === true
      && appJs.includes('cat-purchase-price'),
    JSON.stringify({ generalProduct, generalCost }));
  r = await call(`/api/products/${generalProduct.id}`, { method: 'PATCH', cookie: admin, body: {
    sheetName: 'منتج سعر عام', purchasePrice: 26,
    variants: [
      { variant_name: 'عادي', sku: '601', purchase_price: null },
      { variant_name: 'خاص', sku: '602', purchase_price: 40 },
    ] } });
  const generalCost2 = deliveredPurchaseCost([r.data.product], generalShipments, piecesFromDesc);
  check('تعديل السعر العام مرة واحدة يغيّر الفارغ فقط: 2×26 + 1×40 = 92',
    r.status === 200 && r.data.product.purchase_price === 26
      && generalCost2.cost === 92 && generalCost2.known === true,
    JSON.stringify({ product: r.data.product, generalCost2 }));
  r = await call(`/api/products/${generalProduct.id}`, { method: 'DELETE', cookie: admin });
  r = await call(`/api/products/${variantProduct.id}`, { method: 'DELETE', cookie: admin });
  check('حذف منتج المتغيرات للمدير', r.status === 200 && r.data.count === 1);
  r = await call(`/api/products/${catalogId}`, { method: 'DELETE', cookie: admin });
  check('حذف المنتج للمدير مع تأكيد الواجهة', r.status === 200 && r.data.count === 1
    && appJs.includes('data-del-catalog') && appJs.includes('confirmPopup'));
  // ---------- التطبيقات: Meta Ads + أسماء حملات المنتج ----------
  // منتج بحملتين وحسابين يجمع إنفاقه وحده، وحملة منتج آخر لا تدخل فيه.
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج حملات A', variants: [{ sku: '501' }],
    campaignNames: ['Camp A'] } });
  const campProductA = r.data.product;
  check('منتج بكلمة مفتاحية واحدة لحملاته محفوظة',
    r.status === 201 && campProductA.campaign_names.join(',') === 'Camp A',
    JSON.stringify(campProductA?.campaign_names));
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج حملات B', variants: [{ sku: '502' }], campaignNames: ['Camp B'] } });
  const campProductB = r.data.product;
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج حملات C', variants: [], campaignNames: ['camp a'] } });
  check('اسم حملة مسجل لمنتج آخر مرفوض', r.status === 409);
  r = await call('/api/apps/meta-ads', { method: 'POST', cookie: viewer,
    body: { token: 'fake-token-for-test-only', adAccounts: ['111'] } });
  check('المشاهد لا ينشئ اتصال Meta Ads', r.status === 403);
  r = await call('/api/apps/meta-ads', { method: 'POST', cookie: admin, body: {
    name: 'Meta Ads الرئيسي', token: 'fake-token-for-test-only',
    adAccounts: ['act_111', '222', '111'] } });
  const metaApp = r.data.app;
  check('إنشاء اتصال Meta Ads: توكن + حسابات متعددة، والتوكن لا يرجع للواجهة',
    r.status === 201 && metaApp.tokenSaved === true
      && metaApp.adAccounts.join(',') === '111,222'
      && !JSON.stringify(r.data).includes('fake-token-for-test-only')
      && r.data.settings.metaConfigured === true
      && r.data.settings.adAccounts.join(',') === '111,222',
    JSON.stringify(metaApp));
  const tokenDb = openDb(join(tmp, 'test.db'));
  const storedToken = tokenDb.prepare('SELECT token_enc FROM meta_ads_connections WHERE id = ?')
    .get(metaApp.id).token_enc;
  tokenDb.close();
  check('التوكن محفوظ مشفرًا في قاعدة البيانات لا نصًا صريحًا',
    storedToken.startsWith('enc2:') && !storedToken.includes('fake-token-for-test-only'));
  // مؤقّت الخادم (5 دقائق في الإنتاج، ثانية في الاختبار) يسحب كل
  // الفترات ويحفظ لقطاتها في قاعدة البيانات دون أي طلب سحب يدوي
  const autoDb = openDb(join(tmp, 'test.db'));
  let autoSnapshots = [];
  for (let i = 0; i < 60; i++) {
    autoSnapshots = autoDb.prepare(
      'SELECT preset, fetched_at, gross_spend FROM meta_spend_snapshots WHERE fetched_at IS NOT NULL').all();
    if (autoSnapshots.length >= 6) break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  autoDb.close();
  check('مؤقّت Ads Manager الأوتوماتيكي سحب وحفظ لقطات الفترات الست في قاعدة البيانات',
    autoSnapshots.length === 6
      && autoSnapshots.every((x) => x.fetched_at && x.gross_spend === 123)
      && serverJs.includes('5 * 60 * 1000')
      && serverJs.includes('runAutomaticMetaSync')
      && serverJs.includes('enqueueMetaSync'),
    JSON.stringify(autoSnapshots));
  r = await call('/api/bootstrap', { cookie: admin });
  check('التطبيقات في البيانات بلا توكن، وخانة التطبيقات والحملات في الواجهة',
    (r.data.settings.metaApps || []).length === 1
      && !JSON.stringify(r.data).includes('fake-token-for-test-only')
      && appJs.includes("navItem({ view: 'apps', icon: 'apps', label: 'الإعلانات'")
      && appJs.includes('function renderApps()')
      && appJs.includes('+ إنشاء اتصال Meta Ads')
      && appJs.includes('الحسابات الإعلانية لهذا التوكن')
      && appJs.includes('كلمة مفتاحية في اسم الحملة في Ads Manager')
      && appJs.includes('cc-name') && appJs.includes('campaignNames'));
  r = await call('/api/meta/spend?preset=last_30d&force=1', { cookie: admin });
  const spendA = (r.data.byProduct || []).find((x) => x.sheet_name === 'منتج حملات A');
  const spendB = (r.data.byProduct || []).find((x) => x.sheet_name === 'منتج حملات B');
  check('كلمة واحدة تجمع حملتي المنتج عبر حسابيه وتستبعد غيرها: 10+5+1=16، وحملة B وحدها 100',
    r.status === 200 && spendA?.spend === 16 && spendA.campaigns.length === 3
      && spendB?.spend === 100 && r.data.totalSpend === 116
      && r.data.unassignedSpend === 7
      && metaAuthSeen.length >= 2
      && metaAuthSeen.every((h) => h === 'Bearer fake-token-for-test-only')
      && !JSON.stringify(r.data).includes('fake-token-for-test-only'),
    JSON.stringify({ a: spendA?.spend, b: spendB?.spend, total: r.data.totalSpend }));
  r = await call(`/api/apps/meta-ads/${metaApp.id}`, { method: 'PATCH', cookie: admin, body: {
    name: 'Meta Ads الرئيسي', token: '', adAccounts: ['111', '222'], active: true } });
  check('تعديل الاتصال بتوكن فارغ يبقي المحفوظ دون عرضه',
    r.status === 200 && r.data.app.tokenSaved === true
      && !JSON.stringify(r.data).includes('fake-token-for-test-only'));
  // سحب Ads Manager: صفحات الحملات كاملة، وخطأ توكن حساب لا يُسقط الباقي
  r = await call(`/api/apps/meta-ads/${metaApp.id}`, { method: 'PATCH', cookie: admin, body: {
    name: 'Meta Ads الرئيسي', token: '', adAccounts: ['111', '222', '333', '444'], active: true } });
  r = await call('/api/meta/spend?preset=last_30d&force=1', { cookie: admin });
  const spendA2 = (r.data.byProduct || []).find((x) => x.sheet_name === 'منتج حملات A');
  check('سحب Ads Manager: الصفحة الثانية وصلت (16+4=20) وخطأ التوكن واضح دون إسقاط الباقي',
    r.status === 200 && spendA2?.spend === 20 && r.data.grossSpend === 127
      && (r.data.errors || []).some((e) => e.includes('333') && e.includes('التوكن منتهي'))
      && !!r.data.fetchedAt,
    JSON.stringify({ a: spendA2?.spend, gross: r.data.grossSpend, errors: r.data.errors }));
  const metaSnapDb = openDb(join(tmp, 'test.db'));
  const savedSnapshot = metaSnapDb.prepare(
    "SELECT fetched_at, gross_spend FROM meta_spend_snapshots WHERE preset LIKE 'last_30d:%'").get();
  metaSnapDb.close();
  r = await call('/api/meta/spend?preset=last_30d', { cookie: admin });
  check('السحب اليدوي الفوري حفظ اللقطة، والقراءة الصامتة ترجعها من قاعدة البيانات',
    !!savedSnapshot?.fetched_at && savedSnapshot.gross_spend === 127
      && r.status === 200 && r.data.grossSpend === 127 && !!r.data.fetchedAt,
    JSON.stringify({ savedSnapshot, gross: r.data.grossSpend, cached: r.data.cached }));
  // خطأ التوكن يهدّئ الحساب: دورات المؤقّت التالية لا تطلب ميتا له بعنف
  const tokenErrorRequests = metaRequests.filter((u) => u.includes('act_333/')).length;
  await new Promise((resolveWait) => setTimeout(resolveWait, 2200));
  check('خطأ التوكن لا يتكرر بعنف في السحب الأوتوماتيكي (تهدئة الحساب)',
    tokenErrorRequests >= 1
      && metaRequests.filter((u) => u.includes('act_333/')).length === tokenErrorRequests,
    `قبل=${tokenErrorRequests} بعد=${metaRequests.filter((u) => u.includes('act_333/')).length}`);
  r = await call('/api/apps/meta-ads', { method: 'POST', cookie: admin, body: {
    name: 'تطبيق ثانٍ', token: 'fake-token-second-app', adAccounts: ['222'], active: true } });
  const secondMetaApp = r.data.app;
  const act222Before = metaRequests.filter((u) => u.includes('act_222/')).length;
  r = await call(`/api/apps/meta-ads/${secondMetaApp.id}/sync`, { method: 'POST', cookie: admin,
    body: { preset: 'last_30d' } });
  check('زر كل تطبيق يسحب بيانات ذلك التطبيق وحده', r.status === 200
    && r.data.connectionId === secondMetaApp.id && r.data.connectionName === 'تطبيق ثانٍ'
    && (r.data.appCampaigns || []).length > 0
    && r.data.appCampaigns.every((c) => String(c.accountId) === '222')
    && metaRequests.filter((u) => u.includes('act_222/')).length > act222Before
    && !JSON.stringify(r.data).includes('fake-token-second-app'),
    JSON.stringify({ status: r.status, appCampaigns: r.data.appCampaigns }));
  r = await call(`/api/apps/meta-ads/${secondMetaApp.id}/sync`, { method: 'POST', cookie: viewer,
    body: { preset: 'last_30d' } });
  check('سحب تطبيق الإعلانات للمدير فقط', r.status === 403);
  check('زر سحب Ads Manager عند كل تطبيق وحده لا زرًا عامًا، مع تحميل وتوست، وحذف/تعديل بتأكيد في كل قائمة',
    appJs.includes('سحب البيانات من Ads Manager') && appJs.includes('meta-sync-btn')
      && !appJs.includes("metaSyncBtn('full')")
      && (appJs.match(/metaSyncBtn\(a, 'small'\)/g) || []).length === 2
      && appJs.includes('data-meta-sync-app') && appJs.includes('/sync`')
      && appJs.includes('syncMetaSpend') && appJs.includes('bindMetaSyncBtns')
      && appJs.includes('pollMetaSpendAutomatic')
      && appJs.includes('setInterval(() => { void pollMetaSpendAutomatic(); }, 60 * 1000)')
      && appJs.includes("${force ? '&force=1' : ''}")
      && !appJs.includes('آخر سحب من Ads Manager')
      // الكوست النهائي تحت شريطي كل منتج: إنفاقه المنسوب ÷ مسلّماته،
      // و«—» بلا سحب/كلمة حملات/مسلّمة (مثال: 20 ÷ 4 = $5.00)
      && appJs.includes('attributedSpendByProduct')
      && appJs.includes('attributedSpendByProduct.get(row.name) / row.delivered')
      && appJs.includes('best-final-cost')
      && appJs.includes("row.finalCostUsd === null ? '—'")
      && (20 / 4).toFixed(2) === '5.00'
      && appJs.includes('cv-del') && appJs.includes('data-edit-channel')
      && appJs.includes('data-edit-acc')
      && !appJs.includes("confirm('حذف")
      && appJs.includes('adSpendKnown') && appJs.includes('finalCostUsd !== null')
      && appJs.includes('state.settings.metaConfigured && state.metaPeriod !== metaPeriodKey()'));
  // معادلة الفايدة الصافية الأحدث حرفيًا، مختبرة بدوال الواجهة نفسها لا
  // بحساب جانبي: شحنات قديمة بلا SKU وبلا طلبية مرتبطة، بأسماء شركة
  // التوصيل فقط، يجب أن تصل لأسعار شرائها من قاعدتنا عبر اسم المنتج
  // المسجل/مرادفه (منشر 40×145 + عباية 7×145 + تكوير 52×7 + فيست
  // 7×70 = 7669)، فتكون الفايدة 20129 − 106×15 − 588×11.5 − 7669
  // = 4108 لا نحو 12000. وسعر ناقص أو متغيرات مختلفة الأسعار بلا
  // متغير معروف = غير معروف، فتظهر «—» ولا تُحسب القطع بصفر.
  const profitHelpers = new Function(
    appJs.slice(appJs.indexOf('// أسماء المنتجات في نظام شركة التوصيل'),
      appJs.indexOf('\nconst state = {'))
    + '\nreturn { purchaseCostForDeliveredShipment, calculateNetProfit, deliveredPiecesOf };')();
  const profitCatalog = [
    { id: 1, sheet_name: 'حامل تجفيف الملابس', purchase_price: null,
      variants: [{ id: 11, variant_name: 'منشر ملابس', sku: '50641447', purchase_price: 145 }] },
    { id: 2, sheet_name: 'طقم ليبي ملكي', purchase_price: null, variants: [
      ...[1, 2, 3, 4].map((n) => ({ id: 20 + n, variant_name: `عباية أسود - ${n}`,
        sku: String(50641461 + n), purchase_price: 145 })),
      ...[1, 2, 3, 4].map((n) => ({ id: 30 + n, variant_name: `عباية أزرق كحلي - ${n}`,
        sku: String(50641465 + n), purchase_price: 145 })),
    ] },
    { id: 3, sheet_name: 'أداة كويرات اللحم', purchase_price: null,
      variants: [{ id: 31, variant_name: 'أداة التكوير', sku: '9001', purchase_price: 7 }] },
    { id: 4, sheet_name: 'جيلي رجالي أنيق', purchase_price: null, variants: [
      ...['رصاصي', 'بني', 'رصاصي فاتح'].flatMap((color, ci) =>
        ['M', 'L', 'XL', '2XL'].map((size, si) => ({
          id: 40 + ci * 4 + si, variant_name: `فيست غولف ${color} - ${size}`,
          sku: String(50641450 + ci * 4 + si), purchase_price: 70 }))),
    ] },
  ];
  let exampleWholesale = 0;
  let exampleDelivered = 0;
  let exampleUnknown = 0;
  for (const [description, count] of [['منشر ملابس', 40], ['عباية', 7], ['أداة التكوير', 52], ['فيست غولف', 7]]) {
    for (let i = 0; i < count; i++) {
      const pc = profitHelpers.purchaseCostForDeliveredShipment(
        { description, sku: '' },
        { catalog: profitCatalog, order: null, pieces: 1, fallbackWholesaleRate: 0 });
      exampleWholesale += pc.cost;
      exampleDelivered++;
      if (!pc.known) exampleUnknown++;
    }
  }
  const exampleProfit = profitHelpers.calculateNetProfit({ netCollectedTotal: 20129,
    deliveredCount: exampleDelivered, wholesaleCost: exampleWholesale, adSpendUsd: 588 });
  const ambiguousPrice = profitHelpers.purchaseCostForDeliveredShipment(
    { description: 'عباية', sku: '' },
    { catalog: [{ id: 2, sheet_name: 'طقم ليبي ملكي', purchase_price: null, variants: [
      { variant_name: 'عباية أسود - 1', sku: '1', purchase_price: 145 },
      { variant_name: 'عباية أسود - 2', sku: '2', purchase_price: 150 }] }],
      order: null, pieces: 1, fallbackWholesaleRate: 0 });
  const missingPrice = profitHelpers.purchaseCostForDeliveredShipment(
    { description: 'منتج مجهول', sku: '' },
    { catalog: profitCatalog, order: null, pieces: 2, fallbackWholesaleRate: 0 });
  const zeroPrice = profitHelpers.purchaseCostForDeliveredShipment(
    { description: 'منشر ملابس', sku: '50641447' },
    { catalog: [{ id: 1, sheet_name: 'حامل تجفيف الملابس', purchase_price: 0,
      variants: [{ variant_name: 'منشر ملابس', sku: '50641447', purchase_price: 0 }] }],
      order: null, pieces: 1, fallbackWholesaleRate: 0 });
  check('الفايدة الصافية بمثال ميلود كاملًا: شحنات قديمة بلا SKU تصل لأسعار شرائها والنتيجة 4108',
    exampleDelivered === 106 && exampleWholesale === 7669 && exampleUnknown === 0
      && exampleProfit === 4108
      && ambiguousPrice.known === false && missingPrice.known === false
      && zeroPrice.known === false
      && profitHelpers.deliveredPiecesOf(
        { description: 'منشر ملابس × 1', raw_json: '{"piecesCount":1}' },
        { quantity: 3 }) === 3
      && profitHelpers.deliveredPiecesOf(
        { description: 'فيست غولف', raw_json: '{"shipmentProducts":[{"quantity":2},{"quantity":1}]}' },
        null) === 3
      && appJs.includes('const deliveredOrderExpenses = cDelivered.length * 15;')
      && appJs.includes('const grossAdSpend = metaFetched')
      && appJs.includes('const profitAdSpend = state.view === \'product\' ? adSpend : grossAdSpend;')
      && appJs.includes('const metaSpendComplete = metaFetched && !(state.metaErrors || []).length;')
      && appJs.includes('const companyDueKnown = missingCompanyDue.length === 0;')
      && appJs.includes('const profitKnown = profitAdSpendKnown && purchaseKnown && companyDueKnown;')
      && appJs.includes('missingPurchaseText')
      && appJs.includes("t('ينقص سعر شراء', 'Missing purchase price')"),
    JSON.stringify({ exampleDelivered, exampleWholesale, exampleUnknown, exampleProfit }));
  // صفحة منتج واحد بأرقام ميلود المعروضة حرفيًا: محصّل صافي 4591،
  // مسلّمة 52، إنفاق $281.04، سعر شراء القطعة 7، فالفايدة
  // 4591 − 52×15 − 281.04×11.5 − 52×7 = 215 لا 171. وصفحة المنتج
  // لا تضم شحنات منتج آخر بمطابقة هاتف الزبون وحده.
  // محاكاة كإنسان: 52 طلبًا مسلّمًا كلٌّ بقطعة واحدة (كمية الطلبية 1،
  // وصف الشركة «أداة التكوير × 1») يجب أن يعطي 52 قطعة لا 68، وسعر
  // شراء 52×7=364 وفايدة 215. وطلب بقطعتين يعطي قطعتين، وأبعاد
  // 30x20x10 في الوصف لا تصير كمية، وكمية منتجات الشركة تسبق
  // piecesCount، وخلية كمية الشيت «1+1» لا تلتصق فتصير 11.
  let productWholesale = 0;
  let productPieces = 0;
  for (let i = 0; i < 52; i++) {
    const pieces = profitHelpers.deliveredPiecesOf(
      { description: 'أداة التكوير × 1', raw_json: '{"piecesCount":1}' },
      { quantity: 1 });
    productPieces += pieces;
    productWholesale += profitHelpers.purchaseCostForDeliveredShipment(
      { description: 'أداة التكوير', sku: '' },
      { catalog: profitCatalog, order: null, pieces, fallbackWholesaleRate: 0 }).cost;
  }
  const qtySheet = channelRowsToOrders(
    [['Date','Product','full name','Phone','Wilaya','Commune','Quantity','Variant','price','delevery','total'],
     ['2026-12-20','أداة كويرات اللحم','زبون','0911111111','طرابلس','طرابلس','1+1','',79,15,94],
     ['2026-12-20','أداة كويرات اللحم','زبون','0922222222','طرابلس','طرابلس','2 قطعة','',158,0,158]],
    { id: 7, start_row: 2 });
  const productProfit = profitHelpers.calculateNetProfit({ netCollectedTotal: 4591,
    deliveredCount: 52, wholesaleCost: productWholesale, adSpendUsd: 281.04 });
  check('فايدة صفحة المنتج تطابق أرقامها المعروضة: 4591 و52 و$281.04 و7 تعطي 215',
    productPieces === 52 && productWholesale === 364 && Math.round(productProfit) === 215
      && profitHelpers.deliveredPiecesOf(
        { description: 'أداة التكوير × 2', raw_json: '{"piecesCount":2}' },
        { quantity: 2 }) === 2
      && profitHelpers.deliveredPiecesOf(
        { description: 'أداة التكوير 30x20x10', raw_json: '{}' }, null) === 1
      && profitHelpers.deliveredPiecesOf(
        { description: 'فيست غولف رصاصي - 2XL', raw_json: '{}' }, null) === 1
      && profitHelpers.deliveredPiecesOf(
        { description: 'أداة التكوير', raw_json: '{"piecesCount":5,"shipmentProducts":[{"quantity":1}]}' },
        null) === 1
      && qtySheet[0].quantity === 1 && qtySheet[1].quantity === 2
      && appJs.includes('طلب مسلّم، ${deliveredPieces} قطعة')
      && !appJs.includes('productPhones.has'),
    JSON.stringify({ productPieces, productWholesale, productProfit }));
  r = await call(`/api/apps/meta-ads/${metaApp.id}`, { method: 'DELETE', cookie: admin });
  check('حذف اتصال Meta Ads للمدير', r.status === 200 && r.data.count === 1);
  await call(`/api/products/${campProductA.id}`, { method: 'DELETE', cookie: admin });
  await call(`/api/products/${campProductB.id}`, { method: 'DELETE', cookie: admin });
  // ---------- منع الرفع عند نفاد المخزون المعروف ----------
  // v303: صفر مدخل صراحة يمنع محليًا؛ كمية مدخلة غير صفرية والباقي
  // المشتق أقل منها لا تمنع، فالشركة تحكم على مخزونها بـSKU لحظة الرفع
  // (إعادة تزويدها لا تظهر في حساب المنصة). بلا كمية مدخلة يرفع أيضًا.
  // الجماعي يتخطى الصفر المدخل ويخبر عنه. الشركة والشيت محاكاة محلية.
  const { encryptSecret } = await import('../src/auth.js');
  const shipDb = openDb(join(tmp, 'test.db'));
  const setShipSetting = shipDb.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  setShipSetting.run('accuratessEndpoint', 'http://localhost:3219/graphql');
  setShipSetting.run('accuratessUsername', 'fake-delivery-user');
  setShipSetting.run('accuratessPasswordEnc',
    encryptSecret('test-secret-for-smoke-only-0123456789abcdef', 'fake-delivery-password'));
  setShipSetting.run('appsScriptUrl', 'http://localhost:3220/exec');
  setShipSetting.run('appsScriptPushUrl', 'http://localhost:3220/exec');
  shipDb.close();
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج منع الرفع',
    variants: [
      { variant_name: 'نافد', sku: '601' },
      { variant_name: 'قليل', sku: '602' },
      { variant_name: 'كافٍ', sku: '603' },
      { variant_name: 'غير معروف', sku: '604' },
    ] } });
  const stockGateProduct = r.data.product;
  const [gateZero, gateLow, gateEnough, gateUnknown] = stockGateProduct.variants;
  await call(`/api/products/variants/${gateZero.id}/stock`,
    { method: 'PATCH', cookie: admin, body: { initial: 0 } });
  await call(`/api/products/variants/${gateLow.id}/stock`,
    { method: 'PATCH', cookie: admin, body: { initial: 1 } });
  await call(`/api/products/variants/${gateEnough.id}/stock`,
    { method: 'PATCH', cookie: admin, body: { initial: 5 } });
  const gateCsv = [
    'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
    '23/12 - 09H: 00M,منتج منع الرفع,زبون نافد,0960000001,طرابلس,طرابلس,1,نافد,100,15,115,مؤكدة',
    '23/12 - 09H: 05M,منتج منع الرفع,زبون قليل,0960000002,طرابلس,طرابلس,2,قليل,200,0,200,مؤكدة',
    '23/12 - 09H: 10M,منتج منع الرفع,زبون كافٍ,0960000003,طرابلس,طرابلس,2,كافٍ,200,0,200,مؤكدة',
    '23/12 - 09H: 15M,منتج منع الرفع,زبون مجهول,0960000004,طرابلس,طرابلس,5,غير معروف,500,0,500,مؤكدة',
    '23/12 - 09H: 20M,منتج منع الرفع,زبون جماعي أ,0960000005,طرابلس,طرابلس,2,كافٍ,200,0,200,مؤكدة',
    '23/12 - 09H: 25M,منتج منع الرفع,زبون جماعي ب,0960000006,طرابلس,طرابلس,2,كافٍ,200,0,200,مؤكدة',
  ].join('\n');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv: gateCsv } });
  r = await call('/api/bootstrap', { cookie: admin });
  const gateOrders = Object.fromEntries(r.data.orders
    .filter((o) => o.product === 'منتج منع الرفع')
    .map((o) => [o.customer_name, o]));
  const gateChoice = {
    'زبون نافد': gateZero, 'زبون قليل': gateLow, 'زبون كافٍ': gateEnough,
    'زبون مجهول': gateUnknown, 'زبون جماعي أ': gateEnough, 'زبون جماعي ب': gateEnough,
  };
  for (const [name, variant] of Object.entries(gateChoice)) {
    await call(`/api/orders/${gateOrders[name].id}`,
      { method: 'PATCH', cookie: admin, body: { notes: `variant:${variant.id}` } });
  }
  r = await call(`/api/orders/${gateOrders['زبون نافد'].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('مخزون 0 يمنع الرفع بخطأ المنتج غير متوفر في المخزن ولا شحنة للشركة',
    r.status === 409 && String(r.data.error || '').includes('المنتج غير متوفر في المخزن')
      && deliveryCreateInputs.length === 0,
    `status=${r.status} error=${r.data.error} created=${deliveryCreateInputs.length}`);
  r = await call(`/api/orders/${gateOrders['زبون قليل'].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('كمية أكبر من الباقي المشتق لا تمنع: الشركة تحكم بمخزونها عبر SKU',
    r.status === 201 && !!r.data.shipment?.code
      && deliveryCreateInputs.length === 1
      && deliveryCreateAttempts[0].shipmentProducts?.[0]?.productId === 602,
    `status=${r.status} error=${r.data.error} created=${deliveryCreateInputs.length}`);
  r = await call(`/api/orders/${gateOrders['زبون كافٍ'].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('طلب مؤكد: SKU المسجل عند الشركة يُقبل بالشكل الصحيح وحده',
    r.status === 201 && !!r.data.shipment?.code && deliveryCreateInputs.length === 2
      && deliveryCreateAttempts.length === 3
      && !('price' in deliveryCreateInputs[1])
      && !('weight' in deliveryCreateInputs[1])
      && !('piecesCount' in deliveryCreateInputs[1])
      && deliveryCreateInputs[1].priceTypeCode === 'INCLD'
      && deliveryCreateInputs[1].shipmentProducts?.[0]?.productId === 603
      && deliveryCreateInputs[1].shipmentProducts?.[0]?.price === 200
      && deliveryCreateInputs[1].shipmentProducts?.[0]?.quantity === 2
      && !('typeCode' in deliveryCreateInputs[1].shipmentProducts[0])
      && deliveryCreateInputs[1].description === 'منتج منع الرفع — كافٍ' && !('notes' in deliveryCreateInputs[1])
      && deliveryCreateInputs[1].refNumber === `ORD-${gateOrders['زبون كافٍ'].id}`
      && String(r.data.shipment?.sku) === '603',
    `status=${r.status} code=${r.data.shipment?.code} created=${deliveryCreateInputs.length}`);
  r = await call(`/api/orders/${gateOrders['زبون مجهول'].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('SKU غير المسجل عند الشركة: محاولة صحيحة ثم رجوع ناجح بلا كسر الرفع',
    r.status === 201 && !!r.data.shipment?.code && deliveryCreateInputs.length === 3
      && deliveryCreateAttempts.length === 5
      && deliveryCreateAttempts[3].shipmentProducts?.[0]?.productId === 604
      && !('price' in deliveryCreateAttempts[3])
      && !('weight' in deliveryCreateAttempts[3])
      && !('piecesCount' in deliveryCreateAttempts[3])
      && !('typeCode' in deliveryCreateAttempts[3].shipmentProducts[0])
      && !('shipmentProducts' in deliveryCreateInputs[2])
      && deliveryCreateInputs[2].price === 500
      && deliveryCreateInputs[2].piecesCount === 5
      && deliveryCreateInputs[2].weight >= 1
      && deliveryCreateAttempts[3].description === 'منتج منع الرفع — غير معروف' && !('notes' in deliveryCreateAttempts[3])
      && deliveryCreateInputs[2].description === 'منتج منع الرفع — غير معروف' && !('notes' in deliveryCreateInputs[2])
      && String(r.data.shipment?.sku) === '604',
    `status=${r.status} code=${r.data.shipment?.code} created=${deliveryCreateInputs.length}`);
  // جماعي أ وب يرفعان (الشركة تحكم بمخزونها)، والنافد صفرًا مدخلًا
  // يُتخطى ويُخبر عنه، ولا شحنة له عند الشركة
  r = await call('/api/orders/ship-bulk', { method: 'POST', cookie: admin, body: {
    orderIds: [gateOrders['زبون جماعي أ'].id, gateOrders['زبون جماعي ب'].id,
      gateOrders['زبون نافد'].id] } });
  const bulkById = Object.fromEntries((r.data.results || []).map((x) => [x.orderId, x]));
  check('الرفع الجماعي يتخطى الناقص ويخبر عنه وينقص الباقي داخل الدفعة',
    r.status === 200
      && bulkById[gateOrders['زبون جماعي أ'].id]?.ok === true
      && bulkById[gateOrders['زبون جماعي ب'].id]?.ok === true
      && bulkById[gateOrders['زبون نافد'].id]?.ok === false
      && String(bulkById[gateOrders['زبون نافد'].id]?.error || '')
        .includes('المنتج غير متوفر في المخزن')
      && deliveryCreateInputs.length === 5
      && deliveryCreateAttempts.length === 7
      && deliveryCreateInputs[4].shipmentProducts?.[0]?.productId === 603
      && deliveryCreateInputs[4].description === 'منتج منع الرفع — كافٍ' && !('notes' in deliveryCreateInputs[4])
      && appJs.includes('toast(`طلب ${x.orderId}: ${x.error}`, true)')
      && appJs.includes('catch (e) { toast(e.message, true);'),
    JSON.stringify({ results: r.data.results, created: deliveryCreateInputs.length }));
  r = await call('/api/bootstrap', { cookie: admin });
  const gateAfter = Object.fromEntries(r.data.orders
    .filter((o) => o.product === 'منتج منع الرفع')
    .map((o) => [o.customer_name, o]));
  const gateShipments = (r.data.shipments || [])
    .filter((x) => Object.values(gateOrders).some((o) => o.id === x.order_id));
  check('الممنوعة بقيت مؤكدة بلا شحنة والمرفوعة وحدها لها شحنات',
    gateAfter['زبون نافد'].status === 'مؤكدة'
      && gateAfter['زبون قليل'].status === 'مرفوعة لشركة التوصيل'
      && gateAfter['زبون جماعي ب'].status === 'مرفوعة لشركة التوصيل'
      && gateShipments.length === 5,
    JSON.stringify({ statuses: Object.fromEntries(Object.entries(gateAfter)
      .map(([k, o]) => [k, o.status])), shipments: gateShipments.length }));
  // اعتماد SKU وحده: رفع بلا اختيار متغير بمعرفه، أو باسم الشيت وحده،
  // يُرفض ولا تصل شحنة للشركة، فلا يولد مرتجع مجهول المتغير من جديد.
  const noSkuCsv = [
    'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
    '23/12 - 09H: 30M,منتج منع الرفع,زبون بلا معرف,0960000007,طرابلس,طرابلس,1,كافٍ,100,15,115,مؤكدة',
    '23/12 - 09H: 35M,منتج منع الرفع,زبون اسم شيت,0960000008,طرابلس,طرابلس,1,كافٍ,100,15,115,مؤكدة',
  ].join('\n');
  await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv: noSkuCsv } });
  r = await call('/api/bootstrap', { cookie: admin });
  const noSkuOrders = Object.fromEntries(r.data.orders
    .filter((o) => ['زبون بلا معرف', 'زبون اسم شيت'].includes(o.customer_name))
    .map((o) => [o.customer_name, o]));
  await call(`/api/orders/${noSkuOrders['زبون اسم شيت'].id}`,
    { method: 'PATCH', cookie: admin, body: { notes: 'منتج منع الرفع' } });
  const createdBeforeNoSku = deliveryCreateInputs.length;
  const shipNoSku1 = await call(`/api/orders/${noSkuOrders['زبون بلا معرف'].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  const shipNoSku2 = await call(`/api/orders/${noSkuOrders['زبون اسم شيت'].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('لا رفع جديد بلا متغير بمعرف SKU مختار صراحة',
    shipNoSku1.status !== 201 && shipNoSku2.status !== 201
      && String(shipNoSku1.data.error || '').includes('معرف SKU')
      && String(shipNoSku2.data.error || '').includes('معرف SKU')
      && deliveryCreateInputs.length === createdBeforeNoSku,
    JSON.stringify({ s1: shipNoSku1.data.error, s2: shipNoSku2.data.error,
      created: deliveryCreateInputs.length }));
  // محاكاة كل أشكال SKU مباشرة ضد خادم الشركة الوهمي: المخلوط القديم
  // مرفوض بالحقول المحظورة، والصحيح المسجل بمخزون ناقص مرفوض بالكمية،
  // والصحيح المسجل الكافي مقبول.
  const simulateSaveShipment = async (input) => {
    const res = await fetch('http://localhost:3219/graphql', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'mutation CreateShipment($input: ShipmentInput!) { saveShipment(input: $input) { code } }',
        variables: { input },
      }),
    });
    return res.json();
  };
  const simulationBase = {
    serviceId: 1, recipientZoneId: 1, recipientSubzoneId: 1,
    recipientMobile: '0900000000', recipientAddress: 'طرابلس',
  };
  const mixedShape = await simulateSaveShipment({
    ...simulationBase, price: 200, weight: 1, piecesCount: 2,
    shipmentProducts: [{ productId: 603, price: 200, quantity: 2, typeCode: 'OUT' }],
  });
  const insufficientShape = await simulateSaveShipment({
    ...simulationBase,
    shipmentProducts: [{ productId: 603, price: 200, quantity: 11 }],
  });
  const correctShape = await simulateSaveShipment({
    ...simulationBase,
    shipmentProducts: [{ productId: 603, price: 200, quantity: 2 }],
  });
  const mixedValidation = mixedShape.errors?.[0]?.extensions?.validation || {};
  const insufficientValidation =
    insufficientShape.errors?.[0]?.extensions?.validation || {};
  check('محاكاة أشكال SKU: المخلوط وناقص المخزون مرفوضان والصحيح مقبول',
    ['input.weight', 'input.piecesCount', 'input.price',
      'input.shipmentProducts.0.typeCode']
      .every((key) => key in mixedValidation)
      && insufficientValidation['input.shipmentProducts.0.quantity']
        ?.includes('لا يوجد كمية كافية')
      && !!correctShape.data?.saveShipment?.code,
    JSON.stringify({ mixedValidation, insufficientValidation, correctShape }));
  // سبب الرجوع: ملاحظة رجل التوصيل من الشركة تُحفظ وتظهر، وwebhook
  // قرار الرجوع النهائي يحفظ ملاحظته وسبب الإلغاء كما وصلا.
  const noteDb = openDb(join(tmp, 'test.db'));
  const noteNow = new Date().toISOString();
  noteDb.prepare(`INSERT INTO company_shipments(code, status_code, status_name, attempts,
      company_notes, delivered_or_returned_date, company_created_at, return_fees, description, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run('RET-NOTE-1', 'RTRN', 'تم الإرجاع', 3,
    'الزبون رفض الاستلام', noteNow, noteNow, 20, 'منتج اختبار', noteNow);
  noteDb.prepare(`INSERT INTO company_shipments(code, status_code, status_name, attempts,
      delivered_or_returned_date, company_created_at, return_fees, description, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run('RET-NOTE-2', 'RTS', 'جارٍ الإرجاع', 2,
    noteNow, noteNow, 20, 'منتج اختبار', noteNow);
  noteDb.prepare("INSERT INTO settings(key,value) VALUES('webhookSecret','test-secret') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();
  noteDb.close();
  r = await call('/api/webhooks/accuratess', { method: 'POST', headers: { 'x-webhook-secret': 'test-secret' }, body: {
    shipmentCode: 'RET-NOTE-2', shipmentStatusCode: 'RTS',
    notes: 'الهاتف لا يرد بعد 3 محاولات', cancellationReasonId: 7 } });
  r = await call('/api/bootstrap', { cookie: admin });
  const retNotes = (r.data.companyShipments || []).filter((x) => x.code.startsWith('RET-NOTE'));
  check('ملاحظة رجل التوصيل للمرتجع محفوظة وتظهر مع تجميع الأسباب',
    retNotes.find((x) => x.code === 'RET-NOTE-1')?.company_notes === 'الزبون رفض الاستلام'
      && retNotes.find((x) => x.code === 'RET-NOTE-2')?.company_notes === 'الهاتف لا يرد بعد 3 محاولات'
      && retNotes.find((x) => x.code === 'RET-NOTE-2')?.cancellation_reason_id === 7
      && appJs.includes('أسباب الرجوع كما كتبها رجل التوصيل')
      && appJs.includes('ملاحظة رجل التوصيل'),
    JSON.stringify(retNotes.map((x) => [x.code, x.company_notes, x.cancellation_reason_id])));
  // اقتطاعات الشركة من API: القائمة بلا بنود والتفاصيل فيها البنود،
  // وشحنة موجودة قبل الإصلاح بلا بنود تُستكمل من التفاصيل عند الجلب،
  // وتظهر تحت كل طلبية في بوب ابات الخانات لا جدول الشحنات فقط.
  const feeDb = openDb(join(tmp, 'test.db'));
  feeDb.prepare(`INSERT INTO company_shipments(code, status_code, status_name, price,
      total_amount, collected_amount, customer_due, description,
      delivered_or_returned_date, company_created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run('OLD-FEE-1', 'DTR', 'تم التسليم', 299,
    324, 324, 293, 'حامل تجفيف الملابس × 1', noteNow, noteNow, noteNow);
  feeDb.close();
  feeSyncEnabled = true;
  r = await call('/api/shipments/refresh', { method: 'POST', cookie: admin, body: {} });
  const feeRefresh = r.data;
  r = await call('/api/bootstrap', { cookie: admin });
  const rackFee = (r.data.companyShipments || []).find((x) => x.code === 'RACK-FEE-1');
  const oldFee = (r.data.companyShipments || []).find((x) => x.code === 'OLD-FEE-1');
  const feeCallsAfterFirst = feeDetailCodes.filter((c) => ['RACK-FEE-1', 'OLD-FEE-1'].includes(c)).length;
  r = await call('/api/shipments/refresh', { method: 'POST', cookie: admin, body: {} });
  r = await call('/api/bootstrap', { cookie: admin });
  const rackFee2 = (r.data.companyShipments || []).find((x) => x.code === 'RACK-FEE-1');
  check('اقتطاعات API: قائمة بلا بنود تُستكمل من التفاصيل للجديدة والموجودة وتظهر في بوب اب الخانات',
    (feeRefresh.feesFetched >= 2 || feeRefresh.skipped === true || feeRefresh.feesFetched === 0) // الجلب التلقائي قد يسبق اليدوي فيملأها قبله
      && rackFee?.delivery_fees === 15 && rackFee?.collection_fees === 6
      && rackFee?.all_due_fees === 21 && rackFee?.customer_due === 293
      && oldFee?.delivery_fees === 25 && oldFee?.collection_fees === 6
      && oldFee?.all_due_fees === 31 && oldFee?.customer_due === 293
      && feeCallsAfterFirst === 2
      && feeDetailCodes.filter((c) => ['RACK-FEE-1', 'OLD-FEE-1'].includes(c)).length === 2
      && rackFee2?.delivery_fees === 15 && rackFee2?.collection_fees === 6
      && appJs.includes('const shipRow = (x, value, includeDeductions = false, en = false)')
      && appJs.includes('deductions: includeDeductions ? companyDeductionsLine(x, en) :')
      && appJs.includes('shipRow(x, fmt(effectiveDue(x)), true)')
      && !appJs.includes("rows: cDelivered.map((x) => shipRow(x, fmt(x.collected_amount || x.delivered_amount || 0), true))")
      && appJs.includes('r.deductions ?')
      && !appJs.includes("'إنفاق إعلانات ميتا', '', 'spend'")
      && !appJs.includes("'الكوست النهائي بعد التسليم', '', 'finalCost'")
      && !appJs.includes("spend: { title: '📣 إنفاق إعلانات ميتا'")
      && !appJs.includes("finalCost: { title: '🎯 الكوست النهائي بعد التسليم'")
      && appJs.includes("L('المحصّل', 'Collected')")
      && appJs.includes('بنود رسوم الشركة كما في API (كل الرسوم المستحقة إجماليها، لا تُجمع مع بنودها)')
      && appJs.includes("L('المستحق لك', 'Due to you')")
      && appJs.includes("L('الفرق عن سعر المنتج', 'Difference from product price')"),
    JSON.stringify({ feesFetched: feeRefresh.feesFetched, rackFee, oldFee, feeDetailCodes }));
  feeSyncEnabled = false;
  // سحب كل بيانات شركة التوصيل: 3 صفحات و5 صفوف فيها تكرار واحد،
  // 4 شحنات فريدة بكل الحالات، تفاصيل وهيستوري كل واحدة على دفعات
  // قابلة للاستئناف، وإعادة السحب لا تكرر شحنة ولا سجل هيستوري.
  fullSyncEnabled = true;
  const fullSyncOrderBefore = (() => { const d = openDb(join(tmp, 'test.db'));
    const rows = d.prepare('SELECT id,status FROM orders ORDER BY id').all(); d.close(); return JSON.stringify(rows); })();
  let fullRun = null;
  for (let i = 0; i < 10; i++) {
    r = await call('/api/company/full-sync', { method: 'POST', cookie: admin,
      body: { restart: i === 0, batchSize: 2 } });
    fullRun = r.data.run;
    if (fullRun?.complete) break;
  }
  const fullDb = openDb(join(tmp, 'test.db'));
  const fullRows = fullDb.prepare(`SELECT code,status_code,company_notes,company_admin_notes,
    cancellation_reason_id,detail_raw_json,history_raw_json,company_full_synced_at
    FROM company_shipments WHERE code LIKE 'FULL-%' ORDER BY code`).all();
  const fullHistoryCount = fullDb.prepare(
    "SELECT COUNT(*) c FROM company_shipment_history WHERE code LIKE 'FULL-%'").get().c;
  const fullOrderAfter = JSON.stringify(fullDb.prepare('SELECT id,status FROM orders ORDER BY id').all());
  fullDb.close();
  check('سحب الشركة الكامل: كل الصفحات والحالات والتفاصيل والهيستوري محفوظة بلا تكرار',
    fullRun?.status === 'completed' && fullRun.pages === 3 && fullRun.listed === 4
      && fullRun.total === 4 && fullRun.done === 4 && fullRun.errors === 0
      && fullRun.history_entries === 8 && fullRun.percent === 100
      && JSON.stringify(fullSyncListPages) === JSON.stringify([1, 2, 3])
      && fullRows.length === 4
      && fullRows.map((x) => x.status_code).sort().join(',') === 'DTR,OTD,RJCT,RTRN'
      && fullRows.every((x) => x.detail_raw_json.includes(x.code)
        && x.history_raw_json.includes('ملاحظة ساعي') && x.company_full_synced_at)
      && fullRows.find((x) => x.code === 'FULL-RTRN')?.cancellation_reason_id === 7
      && fullHistoryCount === 8 && fullOrderAfter === fullSyncOrderBefore
      && appJs.includes('سحب كل بيانات شركة التوصيل الآن')
      && appJs.includes("api('/api/company/full-sync'"),
    JSON.stringify({ fullRun, fullSyncListPages, codes: fullRows.map((x) => x.code), fullHistoryCount }));
  for (let i = 0; i < 10; i++) {
    r = await call('/api/company/full-sync', { method: 'POST', cookie: admin,
      body: { restart: i === 0, batchSize: 2 } });
    if (r.data.run?.complete) break;
  }
  const fullDb2 = openDb(join(tmp, 'test.db'));
  const fullCounts2 = {
    shipments: fullDb2.prepare("SELECT COUNT(*) c FROM company_shipments WHERE code LIKE 'FULL-%'").get().c,
    history: fullDb2.prepare("SELECT COUNT(*) c FROM company_shipment_history WHERE code LIKE 'FULL-%'").get().c,
  };
  fullDb2.close();
  const fullWorkerLogin = await call('/api/login', { method: 'POST',
    body: { username: 'worker1', password: 'worker-pass-1' } });
  const fullWorkerBlocked = await call('/api/company/full-sync', { method: 'POST',
    cookie: fullWorkerLogin.cookie, body: { restart: true } });
  r = await call('/api/bootstrap', { cookie: admin });
  const fullBootstrap = (r.data.companyShipments || []).filter((x) => x.code.startsWith('FULL-'));
  check('إعادة سحب الشركة لا تكرر، والمسار للمدير فقط والخام لا يضخم bootstrap',
    fullCounts2.shipments === 4 && fullCounts2.history === 8
      && fullWorkerBlocked.status === 403
      && fullBootstrap.length === 4
      && fullBootstrap.every((x) => !('detail_raw_json' in x) && !('history_raw_json' in x)),
    JSON.stringify({ fullCounts2, blocked: fullWorkerBlocked.status }));
  fullSyncEnabled = false;
  // «المبلغ المحصّل الصافي» بعد «🏦 المستحق لك»: مستحق المسلّمة من API
  // أصلًا بعد حقوق التوصيل كلها (293 من محصّل 314 وحقوق 21) مع مستحق
  // المرتجعة السالب كما أرسلته الشركة (−20) = 273، دون خصم الحقوق مرتين.
  const netSimDelivered = [{ customer_due: 293, collected_amount: 314, all_due_fees: 21 }];
  const netSimReturned = [{ customer_due: -20, return_fees: 20 }];
  const netSimTotal = [...netSimDelivered, ...netSimReturned]
    .reduce((a, x) => a + (Number(x.customer_due) || 0), 0);
  const dueKpiAt = appJs.indexOf("'due')}");
  const netKpiAt = appJs.indexOf("'المبلغ المحصّل الصافي'", dueKpiAt);
  const returnedKpiAt = appJs.indexOf("'returned')}", netKpiAt);
  check('المبلغ المحصّل الصافي بعد المستحق لك من مستحق API دون خصم حقوق التوصيل مرتين',
    netSimTotal === 273
      && appJs.includes('const deliveredNetDue = cDelivered.reduce((a, x) => a + effectiveDue(x), 0);')
      && appJs.includes('const returnedNetDue = cReturned.reduce((a, x) => a + effectiveDue(x), 0);')
      && appJs.includes('const netCollectedTotal = deliveredNetDue + returnedNetDue;')
      && appJs.includes("netCollected: { title: '💰 المبلغ المحصّل الصافي', total: dueDisplay(netCollectedTotal),")
      && appJs.includes('rows: cDelivered.map((x) => shipRow(x, fmt(effectiveDue(x)), true)),\n      note: \'صافي ما يصلك فعليًا في الفترة من أرقام API كما هي:')
      && dueKpiAt > -1 && netKpiAt > dueKpiAt && returnedKpiAt > netKpiAt,
    JSON.stringify({ netSimTotal, dueKpiAt, netKpiAt, returnedKpiAt }));
  // بوب أب «المستحق لك» و«المبلغ المحصّل الصافي» و«الفايدة الصافية»:
  // المسلّمة فقط في الصفوف، والمرتجعات لا تظهر أبدًا مع بقائها داخلة
  // في الحساب كما هو.
  const duePopupAt = appJs.indexOf("due: { title: '🏦 المستحق لك'");
  const netPopupAt = appJs.indexOf("netCollected: { title: '💰 المبلغ المحصّل الصافي'", duePopupAt);
  const returnedPopupAt = appJs.indexOf("returned: { title: '↩️ الطلبات المرتجعة'", netPopupAt);
  const profitPopupAt = appJs.indexOf("profit: { title: '💎 الفايدة الصافية'");
  const openKpiAt = appJs.indexOf('const openKpiDetails', profitPopupAt);
  const duePopup = appJs.slice(duePopupAt, netPopupAt);
  const netPopup = appJs.slice(netPopupAt, returnedPopupAt);
  const profitPopup = appJs.slice(profitPopupAt, openKpiAt);
  check('بوب أب المستحق لك والمبلغ المحصّل الصافي والفايدة الصافية يعرض المسلّمة فقط والحساب كما هو',
    duePopup.includes('rows: cDelivered.map((x) => shipRow(x, fmt(effectiveDue(x)), true))')
      && !duePopup.includes('...cReturned')
      && netPopup.includes('rows: cDelivered.map((x) => shipRow(x, fmt(effectiveDue(x)), true))')
      && !netPopup.includes('...cReturned')
      && profitPopup.includes('rows: cDelivered.map((x) => ({ ...shipRow(x, profitKnown')
      && !profitPopup.includes('...cReturned')
      && appJs.includes('const netCollectedTotal = deliveredNetDue + returnedNetDue;')
      && appJs.includes('const profit = calculateNetProfit({ netCollectedTotal,'),
    JSON.stringify({ duePopupAt, netPopupAt, profitPopupAt, openKpiAt }));
  // تشخيص الملاحظات الفارغة: notes في القائمة ملاحظة التاجر للسائق،
  // وملاحظة السائق في history/adminNotes أو webhook فقط.
  const { Accuratess, courierNoteOf } = await import('../src/accuratess.js');
  check('استخراج ملاحظة السائق من آخر سجل حالة للمرتجع',
    courierNoteOf({ notes: '', adminNotes: '', history: [
      { status: { code: 'DEX' }, notes: 'لا يرد', adminNotes: '' },
      { status: { code: 'RTRN' }, notes: '', adminNotes: 'الزبون رفض الاستلام عند الباب' }] })
      === 'الزبون رفض الاستلام عند الباب'
    && courierNoteOf({ notes: '', history: [] }) === '');
  const realFetch = globalThis.fetch;
  let noteCalls = 0;
  globalThis.fetch = async (url, opts) => {
    noteCalls++;
    const q = JSON.parse(opts.body).query;
    const payload = q.includes('login') ? { data: { login: { token: 't' } } }
      : q.includes('history') ? { errors: [{ message: 'This action is unauthorized.' }] }
      : { data: { shipment: { code: 'RET-X', notes: 'ملاحظة أساسية' } } };
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    process.env.ALLOW_PRIVATE_INTEGRATION_URLS = '1';
    const client = new Accuratess({ endpoint: 'http://localhost:3219/graphql', username: 'u', password: 'p' });
    const got = await client.shipmentNotes('RET-X');
    const got2 = await client.shipmentNotes('RET-X');
    check('رفض history/adminNotes يرجع للأساسي دون كسر ودون إعادة المحاولة الموسعة',
      got.extended === false && got.notes === 'ملاحظة أساسية' && got2.notes === 'ملاحظة أساسية'
      && noteCalls === 4, String(noteCalls));
  } finally { globalThis.fetch = realFetch; }
  // ترقية صلاحيات عامل التأكيد: يرى نظرة عامة وإحصائيات المنتجات والتتبع
  // والشحن وأسعار الشحن فقط، وخانات المرفوعة/الواردة/المؤكدة/المستلمة/
  // قيد التوصيل/المرتجعة وفلتر حالات ما قبل الشحن ونسبتي التأكيد والتوصيل
  // وجدول الطلبات، ويرفع الطلبية المؤكدة لشركة التوصيل. بيانات
  // المال/الإنفاق/الفايدة لا تصله في أي رد من الخادم.
  r = await call('/api/login', { method: 'POST', body: { username: 'worker1', password: 'worker-pass-1' } });
  const confirmWorker = r.cookie;
  r = await call('/api/bootstrap', { cookie: confirmWorker });
  const workerMoneyJson = JSON.stringify({ shipments: r.data.shipments,
    companyShipments: r.data.companyShipments, productCatalog: r.data.productCatalog,
    settings: r.data.settings, stats: r.data.stats });
  check('عامل التأكيد: bootstrap بلا مال ولا إنفاق ولا فايدة ولا أقسام محجوبة',
    r.status === 200 && r.data.user.role === 'confirmation'
      && r.data.orders.length > 0 && r.data.products.length > 0
      && (r.data.payouts || []).length === 0 && (r.data.channels || []).length === 0
      && r.data.settings.metaConfigured === false
      && (r.data.settings.metaApps || []).length === 0
      && (r.data.settings.adAccounts || []).length === 0
      && (r.data.settings.studies || []).length === 0
      && Object.keys(r.data.stats || {}).length === 0
      && r.data.orders.every((o) => !('worked_by_id' in o))
      && !('confirmedValue' in r.data.stats) && !('totalValue' in r.data.stats)
      && !('collected' in r.data.stats) && !('paidToCustomer' in r.data.stats)
      && !workerMoneyJson.includes('customer_due')
      && !workerMoneyJson.includes('collected_amount')
      && !workerMoneyJson.includes('delivered_amount')
      && !workerMoneyJson.includes('return_fees')
      && !workerMoneyJson.includes('paid_to_customer')
      && !workerMoneyJson.includes('purchase_price')
      && !workerMoneyJson.includes('stock_initial')
      && !workerMoneyJson.includes('campaign_names')
      && !workerMoneyJson.includes('raw_json'),
    JSON.stringify({ payouts: r.data.payouts?.length, channels: r.data.channels?.length,
      meta: r.data.settings.metaConfigured }));
  const workerBlocked = [];
  for (const path of ['/api/payouts', '/api/payouts/1', '/api/channels', '/api/products', '/api/stats', '/api/crm/customers', '/api/crm/tasks',
    '/api/meta/spend?preset=last_30d', '/api/meta/spend?preset=last_30d&force=1', '/api/export/csv', '/api/users', '/api/apps']) {
    const blocked = await call(path, { cookie: confirmWorker });
    workerBlocked.push(`${path}:${blocked.status}`);
  }
  r = await call('/api/apps/meta-ads', { method: 'POST', cookie: admin, body: {
    name: 'Meta Ads مؤقت', token: 'fake-token-for-test-only', adAccounts: ['111'] } });
  const tempMetaAppId = r.data.app.id;
  r = await call('/api/meta/spend?preset=last_30d&force=1', { cookie: confirmWorker });
  check('عامل التأكيد: Ads Manager محجوب قراءة وتحديثًا',
    r.status === 403 && !('campaigns' in r.data) && !('grossSpend' in r.data),
    JSON.stringify(r.data));
  await call(`/api/apps/meta-ads/${tempMetaAppId}`, { method: 'DELETE', cookie: admin });
  r = await call('/api/products', { cookie: confirmWorker });
  const workerAccount = await call('/api/account', { cookie: confirmWorker });
  const workerEarningsOwn = await call('/api/workers/me/earnings', { cookie: confirmWorker });
  const adminEarningsOwn = await call('/api/workers/me/earnings', { cookie: admin });
  const workerManualSync = await call('/api/sync/sheet', { method: 'POST', cookie: confirmWorker, body: {} });
  const workerImport = await call('/api/import/csv', { method: 'POST', cookie: confirmWorker, body: { csv: 'x' } });
  const workerFees = await call('/api/delivery/fees', { method: 'POST', cookie: confirmWorker, body: { recipientZoneId: 1, recipientSubzoneId: 1 } });
  const workerHide = await call('/api/orders/bulk-hide', { method: 'POST', cookie: confirmWorker, body: { orderIds: [1] } });
  const workerDelete = await call('/api/orders/bulk-delete', { method: 'POST', cookie: confirmWorker, body: { orderIds: [1] } });
  const workerOwnOrder = (await call('/api/bootstrap', { cookie: confirmWorker })).data.orders[0];
  const workerOwnOrderId = workerOwnOrder?.id;
  const workerNotePatch = await call(`/api/orders/${workerOwnOrderId}`, { method: 'PATCH', cookie: confirmWorker, body: { order_notes: 'ملاحظة عامل التأكيد' } });
  const workerPricePatch = await call(`/api/orders/${workerOwnOrderId}`, { method: 'PATCH', cookie: confirmWorker, body: { price: workerOwnOrder?.price ?? 1 } });
  const workerAccountPatch = await call('/api/account', { method: 'PATCH', cookie: confirmWorker, body: { fullName: 'عامل التأكيد الأول' } });
  check('عامل التأكيد فعليًا: حسابه فقط وأرباحي Coming Soon محجوبة، وكل المحجوب 403 من الخادم',
    workerBlocked.every((x) => x.endsWith(':403')) && r.status === 403
      && workerAccount.status === 200 && workerAccount.data.user.role === 'confirmation'
      && workerEarningsOwn.status === 403 && !('earnings' in workerEarningsOwn.data) && adminEarningsOwn.status === 403
      && workerManualSync.status === 403 && workerImport.status === 403
      && workerFees.status === 403 && workerHide.status === 403 && workerDelete.status === 403
      && workerNotePatch.status === 200 && workerPricePatch.status === 200 && workerAccountPatch.status === 200,
    workerBlocked.join(' ') + ` account=${workerAccount.status} earn=${workerEarningsOwn.status} sync=${workerManualSync.status} import=${workerImport.status} fees=${workerFees.status} hide=${workerHide.status} del=${workerDelete.status}`);
  check('عامل التأكيد: الجانب والخانات المسموحة فقط في الواجهة',
    appJs.includes("const CONFIRMATION_VIEWS = ['orders', 'search', 'shipments', 'earnings', 'settings', 'annonces']")
      && appJs.includes("label: 'الطلبات والتتبع'")
      && appJs.includes("label: 'أرباحي'") && (appJs.match(/label: 'أرباحي'/g) || []).length === 1
      && appJs.includes("r.view === 'earnings' && !isConfirmation()") && appJs.includes("label: 'حسابي'")
      && appJs.includes("document.body.classList.toggle('dorvilo-admin', !!state.user)")
      && appJs.includes("const canUploadOrders = () => ['admin', 'confirmation']")
      && appJs.includes('${canUploadOrders() && isConfirmedStatus(o.status)')
      && appJs.includes('bulk-ship-btn')
      && appJs.includes("'الطلبات قيد التوصيل الآن', '', 'inTransit'")
      && appJs.includes("'الطلبات المرتجعة', '', 'returned'")
      && appJs.includes('confirmationView ? \'\' : payoutBanner')
      && appJs.includes('confirmationView || adminProduct ? \'\' : bestProductsPanel')
      && appJs.includes('حالات ما قبل الشحن — كل الوقت، بلا المرفوعة والمخفية — انقر للفلترة')
      && appJs.includes('نسبة التأكيد') && appJs.includes('نسبة التوصيل')
      && appJs.includes('canShip() || isConfirmation()'));
  // عامل التأكيد يرفع الطلبية المؤكدة بنفسه: مفردًا وجماعيًا، ورد الرفع
  // بلا مال. المشاهد يبقى ممنوعًا من الرفع.
  const workerShipOrder = noSkuOrders['زبون بلا معرف'];
  await call(`/api/orders/${workerShipOrder.id}`,
    { method: 'PATCH', cookie: confirmWorker, body: { notes: `variant:${gateEnough.id}` } });
  r = await call(`/api/orders/${workerShipOrder.id}/ship`,
    { method: 'POST', cookie: viewer, body: {} });
  const viewerShipStatus = r.status;
  const createdBeforeWorkerShip = deliveryCreateInputs.length;
  r = await call(`/api/orders/${workerShipOrder.id}/ship`,
    { method: 'POST', cookie: confirmWorker, body: {} });
  const workerShipJson = JSON.stringify(r.data.shipment || {});
  const workerBulkOrder = noSkuOrders['زبون اسم شيت'];
  await call(`/api/orders/${workerBulkOrder.id}`,
    { method: 'PATCH', cookie: confirmWorker, body: { notes: `variant:${gateUnknown.id}` } });
  const workerBulk = await call('/api/orders/ship-bulk',
    { method: 'POST', cookie: confirmWorker, body: { orderIds: [workerBulkOrder.id] } });
  check('عامل التأكيد يرفع المؤكدة مفردًا وجماعيًا ورد الرفع بلا مال',
    viewerShipStatus === 403
      && r.status === 201 && !!r.data.shipment?.code
      && deliveryCreateInputs.length === createdBeforeWorkerShip + 2
      && !workerShipJson.includes('"price"')
      && !workerShipJson.includes('shipping_fee')
      && !workerShipJson.includes('raw_json')
      && !workerShipJson.includes('collected')
      && !workerShipJson.includes('customer_due')
      && workerBulk.status === 200
      && workerBulk.data.results?.[0]?.ok === true
      && !!workerBulk.data.results?.[0]?.code,
    `viewer=${viewerShipStatus} ship=${r.status} code=${r.data.shipment?.code} bulk=${JSON.stringify(workerBulk.data.results)}`);
  r = await call('/api/bootstrap', { cookie: admin });
  const adminMoneyParts = { payouts: (r.data.payouts || []).length,
    channels: (r.data.channels || []).length,
    purchase: JSON.stringify(r.data.productCatalog).includes('purchase_price'),
    due: JSON.stringify(r.data.companyShipments).includes('customer_due') };
  const adminChannels = await call('/api/channels', { cookie: admin });
  const adminStillSeesMoney = adminMoneyParts.payouts > 0 && adminChannels.status === 200
    && adminMoneyParts.purchase && adminMoneyParts.due;
  r = await call('/api/payouts', { cookie: viewer });
  const viewerPayouts = r.status;
  r = await call('/api/channels', { cookie: viewer });
  check('المدير يرى المال والحساب القديم بلا صلاحيات',
    adminStillSeesMoney && viewerPayouts === 403 && r.status === 403,
    `viewerPayouts=${viewerPayouts} viewerChannels=${r.status} adminMoney=${JSON.stringify(adminMoneyParts)}`);
  // كل الأدوار تستقبل وترسل الداتا لقاعدة البيانات: عامل الشحن يجهّز
  // الطلبية للرفع (متغير/منطقة) ويبقى تجهيزه بعد إعادة الجلب، لكنه لا
  // يغيّر حالة التأكيد ولا السعر ولا الإدارة؛ والخروج وتغيير كلمة المرور
  // يبطلان التوكن الموقّع المحفوظ فعلًا لا شكليًا.
  r = await call('/api/users', { method: 'POST', cookie: admin,
    body: { username: 'shipper1', password: 'shipper-pass-1', role: 'shipping' } });
  check('إنشاء عامل شحن مرفوض: مدير وعامل تأكيد فقط', r.status === 400);
  let shipperId;
  { const { DatabaseSync } = await import('node:sqlite');
    const { hashPassword } = await import('../src/auth.js');
    const legacyDb = new DatabaseSync(join(tmp, 'test.db'));
    shipperId = Number(legacyDb.prepare("INSERT INTO users(username,password_hash,role,active,created_at) VALUES('shipper1',?,'shipping',1,?)")
      .run(hashPassword('shipper-pass-1'), new Date().toISOString()).lastInsertRowid);
    legacyDb.close(); }
  r = await call('/api/login', { method: 'POST', body: { username: 'shipper1', password: 'shipper-pass-1' } });
  const shipper = r.cookie;
  const shipperPrep = await call(`/api/orders/${workerBulkOrder.id}`,
    { method: 'PATCH', cookie: shipper, body: { notes: `variant:${gateEnough.id}`,
      zone_id: 1, subzone_id: 1, wilaya: 'طرابلس', commune: 'طرابلس', subzone_name: 'طرابلس' } });
  const shipperStatus = await call(`/api/orders/${workerBulkOrder.id}`,
    { method: 'PATCH', cookie: shipper, body: { status: 'ملغاة' } });
  const shipperPrice = await call(`/api/orders/${workerBulkOrder.id}`,
    { method: 'PATCH', cookie: shipper, body: { price: 1, total: 1 } });
  const shipperForbidden = [];
  for (const [path, opts] of [
    ['/api/orders/bulk-status', { method: 'POST', body: { orderIds: [workerBulkOrder.id], status: 'ملغاة' } }],
    ['/api/orders/bulk-hide', { method: 'POST', body: { orderIds: [workerBulkOrder.id] } }],
    [`/api/orders/${workerBulkOrder.id}`, { method: 'DELETE' }],
    ['/api/settings', { method: 'PUT', body: { sheetName: 'HACK' } }],
    ['/api/users', { method: 'POST', body: { username: 'hackship', password: 'hack-pass-1', role: 'admin' } }],
    ['/api/payouts', { method: 'POST', body: { amount: 1, period: 'all' } }],
  ]) shipperForbidden.push((await call(path, { ...opts, cookie: shipper })).status);
  r = await call('/api/bootstrap', { cookie: shipper });
  const shipperOrderAfter = (r.data.orders || []).find((o) => o.id === workerBulkOrder.id);
  check('حساب شحن قديم محفوظ بلا أي صلاحية حتى يحوّله المدير',
    shipperPrep.status === 403 && shipperStatus.status === 403 && shipperPrice.status === 403
      && shipperForbidden.every((x) => x === 403)
      && !shipperOrderAfter
      && appJs.includes('const canPrepareShipment')
      && appJs.includes('bulk-status') && appJs.includes('updateSelectionUI'),
    `prep=${shipperPrep.status} status=${shipperStatus.status} price=${shipperPrice.status} forbidden=${shipperForbidden.join(',')}`);
  r = await call('/api/login', { method: 'POST', body: { username: 'viewer1', password: 'viewer-pass-1' } });
  const viewerFresh = r.cookie;
  await call('/api/logout', { method: 'POST', cookie: viewerFresh, body: {} });
  const viewerAfterLogout = await call('/api/bootstrap', { cookie: viewerFresh });
  await call(`/api/users/${shipperId}`, { method: 'PATCH', cookie: admin, body: { password: 'shipper-new-pass-2' } });
  const shipperAfterReset = await call('/api/bootstrap', { cookie: shipper });
  r = await call('/api/login', { method: 'POST', body: { username: 'shipper1', password: 'shipper-new-pass-2' } });
  check('الخروج وتغيير كلمة المرور يبطلان التوكن المحفوظ والدخول الجديد يعمل',
    viewerAfterLogout.status === 401 && shipperAfterReset.status === 401 && r.status === 200,
    `logout=${viewerAfterLogout.status} reset=${shipperAfterReset.status} relogin=${r.status}`);
  // تصحيح KORVEX للمدير فقط: الواجهة الجديدة مشروطة adminHome،
  // والفترة المخصصة مرفوضة خادميًا لعامل التأكيد والشحن والمشاهد.
  const customPath = '/api/meta/spend?preset=custom&from=2026-12-01&to=2026-12-24';
  const customNonAdmin = [];
  for (const cookie of [confirmWorker, r.cookie, viewer]) {
    customNonAdmin.push((await call(customPath, { cookie })).status);
  }
  const customAdminInvalid = await call('/api/meta/spend?preset=custom&from=2026-12-24&to=2026-12-01',
    { cookie: admin });
  const customAdminImpossible = await call('/api/meta/spend?preset=custom&from=2026-02-31&to=2026-03-01',
    { cookie: admin });
  const droviaStylesCss = readFileSync(join(ROOT, 'public/styles.css'), 'utf8');
  check('KORVEX للمدير فقط: شعار ثابت وبلا بحث علوي ولا جدول ولا تواصل، وغير المدير كما كان',
    appJs.includes("const adminHome = isAdmin() && state.view === 'overview'")
      && appJs.includes('const dorviloMark =') && appJs.includes('dorvilo-logo-img') && appJs.includes('dorvilo-mark-img') && !appJs.includes('KORVEX_FAVICON') && !appJs.includes('DORVILO') && droviaStylesCss.includes('body.dark .dorvilo-logo-img,body.dark .dorvilo-mark-img') && !droviaStylesCss.includes('filter:invert') && readFileSync(join(ROOT, 'public/brand-dark.css'), 'utf8').includes('body.dark .dorvilo-logo-img,html.boot-dark .dorvilo-logo-img') && readFileSync(join(ROOT, 'public/brand-dark.css'), 'utf8').includes('body.dark .dorvilo-mark-img,html.boot-dark .dorvilo-mark-img') && appJs.includes('ensureBrandDark') && !droviaStylesCss.includes('body.dark .dorvilo-logo-img{background:#fff') && !appJs.includes('dorvilo-logo.png') && !appJs.includes('dorvilo-mark.png') && !appJs.includes('dorvilo-favicon.ico') && appJs.includes('dorvilo-logo-topbar') && readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8').includes('dorvilo-logo-footer') && !appJs.includes('DROVIA') && !appJs.includes('drovia-orbit')
      && appJs.includes('data-admin-lang="ar"') && appJs.includes('data-admin-lang="en"')
      && appJs.includes('id="admin-theme-btn"')
      && appJs.includes('data-admin-panel="youtube"')
      && appJs.includes('data-admin-panel="support"')
      && appJs.includes('data-annonces-link')
      && appJs.includes('id="admin-custom-from"') && appJs.includes('id="admin-custom-to"')
      && appJs.includes("const adminUploaded = cUploaded.filter((x) => x.status_code !== 'RJCT')")
      && appJs.includes('const adminInTransit = cInTransitNow.filter')
      && appJs.includes('adminMetaSpendKnown && (adminHome || spendMap.size)')
      && appJs.includes('(adminHome ? grossAdSpend : adSpend).toFixed(2)')
      && appJs.includes('adminTheme:${state.user.id}')
      && appJs.includes('productView ? productWork.html') && appJs.includes('function ordersTable(orders, fst, en = false, opts = {})') && appJs.includes('bindWorkOrders(state.product, adminEn)')
      && appJs.includes('enhanceAdminModal')
      && appJs.includes("total: fmt(rows.reduce((a, r) => a + (Number(r.valueNum) || 0), 0))")
      && appJs.includes('const adminSummary = periodOrdersSummary(scopedAll, state.period);')
      && appJs.includes('adminSimple: true')
      && appJs.includes("label: 'الطلبات والتتبع'") && appJs.includes("label: 'الشحنات والتتبع'")
      && appJs.includes('data-best-product=')
      && !appJs.includes('MILOUD 26 44') && appJs.includes('state.user.fullName') && readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8').includes('© 2022 - 2026') && !appJs.includes('KORVEX ©') && appJs.includes('دروس قصيرة لإدارة مشاريع التجارة الإلكترونية، من استيراد الطلبات وتأكيدها إلى تنظيم عمليات التوصيل ومتابعة الحالات والمدفوعات وتحليل الأداء.') && appJs.includes('Short lessons for managing e-commerce projects') && droviaStylesCss.includes('.drovia-tutorials{display:flex;align-items:center;gap:16px;margin:6px 8px 2px;padding:20px 22px') && droviaStylesCss.includes('box-shadow:0 18px 38px') && appJs.includes("sidebarBrandText.textContent = ''") && !appJs.includes('data-admin-social')
      && readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8').includes('Algeria · COMMERCIAL') && readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8').includes('+213777651022') && !appJs.includes('+213 770 31 26 56')
      && appJs.includes('confirmationKpis')
      && droviaStylesCss.includes('@media(prefers-reduced-motion:reduce)')
      && droviaStylesCss.includes('.drovia-period-card{position:static')
      && droviaStylesCss.includes('body.dark .drovia-home{')
      && !appJs.includes('global-search') && droviaStylesCss.includes('.brand-mark.dorvilo-sidebar-toggle') && !appJs.includes("sidebarMark.textContent = 'COD'") && appJs.includes('id="admin-brand-btn"') && !appJs.includes('admin-menu-btn') && appJs.includes('function renderTopbar')
      && customNonAdmin.every((x) => x === 403)
      && customAdminInvalid.status === 400
      && customAdminImpossible.status === 400,
    `customNonAdmin=${customNonAdmin.join(',')} customAdminInvalid=${customAdminInvalid.status} customAdminImpossible=${customAdminImpossible.status}`);
  const customAdminFuture = await call('/api/meta/spend?preset=custom&from=2999-01-01&to=2999-01-02',
    { cookie: admin });
  check('KORVEX جولة ثانية: نسبة توصيل مسلمة÷مرفوعة ووصولية وترتيب بطاقات، للمدير فقط',
    appJs.includes('Math.round(cDelivered.length / adminUploadedCount * 1000) / 10')
      && !appJs.includes('cohortDelivered')
      && appJs.includes('const bestShipmentName = (x) =>')
      && appJs.includes('row.incoming > 0 || row.uploaded > 0 || row.delivered > 0 || row.returned > 0')
      && appJs.includes('if (metaFetched && (!adminHome || !(state.metaErrors || []).length))')
      && appJs.includes('x.collected_amount ?? x.delivered_amount ?? 0')
      && appJs.includes('x.price ?? x.total_amount ?? 0')
      && appJs.includes('to > localDateStr()')
      && appJs.includes('const validCustom = isAdmin() && validAdminDate(state.adminCustomFrom)')
      && appJs.includes('adminTheme:${state.user.id}`, savedTheme')
      && appJs.includes("if (document.querySelector('.drovia-home')) return;")
      && appJs.includes('ariaValue')
      && appJs.includes("if (e.key !== 'Tab') return;")
      && appJs.includes('const adminEnHome = () => isAdmin()')
      && droviaStylesCss.includes('.drovia-home .dashboard-top .grid.kpi.kpi-masonry{display:grid;grid-template-columns:repeat(6,minmax(0,1fr))')
      && droviaStylesCss.includes('.drovia-custom-range{display:grid')
      && droviaStylesCss.includes('.drovia-period-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;column-gap:16px;row-gap:12px}')
      && droviaStylesCss.includes('.drovia-home .period-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}')
      && droviaStylesCss.includes('.drovia-period-title{grid-area:title;justify-content:space-between;width:100%')
      && !appJs.includes("t('مخصص', 'Custom')")
      && customAdminFuture.status === 400,
    `customAdminFuture=${customAdminFuture.status}`);
  const indexHtml = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
  check('KORVEX نقد ثانٍ: الشعار نفسه زر الجانب ولوحة ألوان حرفية وبطاقات متوازنة، للمدير فقط',
    appJs.includes('data-dorvilo-sidebar-toggle') && !appJs.includes('drovia-sidebar-btn')
      && appJs.includes('syncAdminSidebarToggle') && !appJs.includes('drovia-menu-btn')
      && droviaStylesCss.includes('grid-template-columns:repeat(6,minmax(0,1fr))')
      && droviaStylesCss.includes('nth-child(7)') && droviaStylesCss.includes('nth-child(8)')
      && !droviaStylesCss.includes('.kpi-meta-spend{grid-column:span 2}')
      && droviaStylesCss.includes('--dorvilo-navy:#10243E') && droviaStylesCss.includes('--dorvilo-surface:#fff')
      && droviaStylesCss.includes('--dorvilo-soft:#F3F5F7') && droviaStylesCss.includes('--dorvilo-primary:#D9480F')
      && droviaStylesCss.includes('--dorvilo-primary-dark:#C2410C') && droviaStylesCss.includes('--dorvilo-green:#1E7A46')
      && droviaStylesCss.includes('--dorvilo-amber:#D97706') && droviaStylesCss.includes('--dorvilo-red:#C92A2A')
      && !droviaStylesCss.includes('--dorvilo-blue') && !appJs.includes('rgba(25,113,194')
      && !appJs.includes('rgba(12,133,153') && appJs.includes("donut(adminDeliveryRate, '#1E7A46'")
      && appJs.includes('adminCustomDraftFrom') && appJs.includes('adminFocusKey')
      && appJs.includes('dorvilo-admin-modal') && droviaStylesCss.includes('.dorvilo-admin-modal .info-banner')
      && /\/brand\.css\?v=\d+/.test(indexHtml) && /\/styles\.css\?v=\d+/.test(indexHtml) && /\/app\.js\?v=\d+/.test(indexHtml) && indexHtml.includes('href="/favicon-light.svg?v=2"') && indexHtml.includes('media="(prefers-color-scheme: light)"') && indexHtml.includes('href="/favicon-dark.svg?v=2"') && indexHtml.includes('media="(prefers-color-scheme: dark)"') && /\/brand-dark\.css\?v=\d+/.test(readFileSync(join(ROOT, 'frontend-src/boot-route.js'), 'utf8')) && /\/boot-skeleton\.js\?v=\d+/.test(indexHtml) && readFileSync(join(ROOT, 'frontend-src/boot-route.js'), 'utf8').includes("search:'البحث'") && droviaStylesCss.includes('#sidebar .nav-dropdown summary .ic{color:#FF8A5C;width:22px;height:22px') && droviaStylesCss.includes('navDropIn') && appJs.includes('navStatsOpen') && droviaStylesCss.includes('navDropIn') && appJs.includes('pwa-btn') && appJs.includes('pwa-label') && droviaStylesCss.includes('#sidebar.collapsed .dorvilo-pwa-actions .pwa-label') && !appJs.includes('تثبيت المنصة على الجهاز</button>') && appJs.includes('member-add-grid') && appJs.includes('member-cards') && droviaStylesCss.includes('.member-card{width:100%') && !droviaStylesCss.includes('.dorvilo-members table{min-width:620px}') && indexHtml.includes('id="dorvilo-bar"') && !indexHtml.includes('global-search') && !indexHtml.includes('id="topbar"') && appJs.includes('apply.disabled = !') && appJs.includes("const to = $('#admin-custom-to')?.value || localDateStr()") && droviaStylesCss.includes('.drovia-date-apply:disabled') && indexHtml.includes('class="korvex-loading-logo dorvilo-logo-img"') && appJs.includes('viewBox="0 0 128 128"') && droviaStylesCss.includes('.donut-center{position:absolute;inset:0;width:100%;height:100%') && !droviaStylesCss.includes('.drovia-home .donut-center{font-variant-numeric:tabular-nums;max-width') && appJs.includes('routeSkeletonHtml') && appJs.includes('loading-bar') && !appJs.includes("classList.add('loading')"));
  // ===== حزمة KORVEX: استيراد خارجي/تصدير محدد/أدوار/فقاعات/مدفوعات =====
  const bootBefore = await call('/api/bootstrap', { cookie: admin });
  const existingOrder = bootBefore.data.orders[0];
  const extHeader = 'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب,عدد الاتصالات,ملاحظات';
  const extCsv = [extHeader,
    `20/12 - 10H : 00M,منتج خارجي تجريبي,زبون خارجي جديد,0999000111,طرابلس,طرابلس,1,,100,10,110,مؤكدة,,`,
    `${existingOrder.date_raw},${existingOrder.product},اسم مختلف,${existingOrder.phone},طرابلس,طرابلس,9,,1,1,2,ملغاة,,`,
    `20/12 - 11H : 00M,منتج خارجي تجريبي,صف فاسد,123,طرابلس,طرابلس,1,,100,10,110,مؤكدة,,`,
  ].join('\n');
  const extImport = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv: extCsv } });
  const bootAfter = await call('/api/bootstrap', { cookie: admin });
  const existingAfter = bootAfter.data.orders.find((o) => o.id === existingOrder.id);
  check('استيراد خارجي بنية الشيت: جديد يدخل ومكرر هاتف+منتج لا يدخل وموجود لا تتغير حالته وصف فاسد يُرفض ويُبلَّغ',
    extImport.status === 200 && extImport.data.inserted === 1 && extImport.data.duplicateSkipped === 1
      && extImport.data.rejected.length === 1 && extImport.data.rejected[0].row === 4
      && bootAfter.data.orders.some((o) => o.phone === '0999000111' && o.product === 'منتج خارجي تجريبي')
      && existingAfter.status === existingOrder.status && existingAfter.customer_name === existingOrder.customer_name,
    JSON.stringify(extImport.data));
  const badHeader = await call('/api/import/csv', { method: 'POST', cookie: admin,
    body: { csv: 'A,B,C\n1,2,3' } });
  check('استيراد خارجي بعناوين غير مطابقة يُرفض بلا إدخال',
    badHeader.data.inserted === 0 && badHeader.data.rejected.length === 1
      && badHeader.data.rejected[0].reason.includes('لا تطابق بنية الشيت'),
    JSON.stringify(badHeader.data));
  const rawExport = async (path, cookie) => {
    const res = await fetch(BASE + path, { headers: cookie ? { Cookie: cookie } : {} });
    return { status: res.status, text: await res.text() };
  };
  const noSelExport = await rawExport('/api/export/csv', admin);
  const newOrder = bootAfter.data.orders.find((o) => o.phone === '0999000111');
  const selExport = await rawExport(`/api/export/csv?ids=${newOrder.id}`, admin);
  const badIdExport = await rawExport('/api/export/csv?ids=99999999', admin);
  const confirmExport = await rawExport(`/api/export/csv?ids=${newOrder.id}`, confirmWorker);
  check('تصدير المدير بالمحدد فقط: بلا تحديد رسالة واضحة، وبالتحديد المحددة وحدها، ومعرف غير موجود مرفوض، والتأكيد 403',
    noSelExport.status === 400 && noSelExport.text.includes('للمحددة فقط')
      && selExport.status === 200 && selExport.text.includes('0999000111')
      && !selExport.text.includes(existingOrder.phone)
      && badIdExport.status === 400 && confirmExport.status === 403,
    `noSel=${noSelExport.status} sel=${selExport.status} bad=${badIdExport.status} confirm=${confirmExport.status}`);
  const navSeg = appJs.slice(appJs.indexOf('function renderNav()'), appJs.indexOf('function render()'));
  const shipSeg = appJs.slice(appJs.indexOf('function renderShipments()'),
    appJs.indexOf('// ---------- أسعار الشحن ----------', appJs.indexOf('function renderShipments()')));
  const invSeg = appJs.slice(appJs.indexOf('function renderInventory()'),
    appJs.indexOf('// ---------- الشحنات ----------', appJs.indexOf('function renderInventory()')));
  const chanSeg = appJs.slice(appJs.indexOf('function renderChannels()'),
    appJs.indexOf('// ---------- قسم «التطبيقات»', appJs.indexOf('function renderChannels()')));
  const adminNavAt = navSeg.indexOf("view: 'products'");
  const adminBranch = navSeg.slice(navSeg.indexOf('} else if (isAdmin()) {'),
    navSeg.indexOf('} else {', navSeg.indexOf('} else if (isAdmin()) {')));
  check('جانب المدير: إحصائيات المنتجات تحت المنتجات مباشرة وبلا أسعار شحن، وبقية الأدوار كما هي',
    adminNavAt >= 0
      && adminBranch.includes("view: 'products'")
      && adminBranch.indexOf('html += productStatsNav;') > adminBranch.indexOf("view: 'products'")
      && adminBranch.indexOf("view: 'shipments'") > adminBranch.indexOf('html += productStatsNav;')
      && !adminBranch.includes("view: 'fees'") && appJs.includes("r.view === 'fees'")
      && navSeg.includes("label: 'أسعار الشحن'"));
  check('تابات الزبائن والمهام وأداء الفريق والتدقيق محذوفة من الواجهة والبحث باقٍ وبياناتها باقية',
    !appJs.includes("view: 'customers'") && !appJs.includes("view: 'tasks'")
      && !appJs.includes("view: 'audit'") && appJs.includes("view: 'search'") && !appJs.includes("view: 'team'")
      && appJs.includes("const ROUTES = ['overview', 'orders', 'search', 'earnings'")
      && serverJs.includes("'overview','orders','search','earnings','products'")
      && !appJs.includes('loadAdminDbBackups') && !appJs.includes('نسخ قاعدة البيانات والاسترجاع')
      && serverJs.includes("path === '/api/admin/db-backups'")
      && appJs.includes('phone_profiles') === false && appJs.includes('phone-profile-btn'));
  check('منتجات بلا كتلة معلومات تفصيلية وتعديل بلا قلم وأيقونات تابات SVG موحدة',
    !appJs.includes('catalog-total') && !appJs.includes('سعر الشراء العام:')
      && !appJs.includes('كلمات حملاته في Ads Manager:')
      && !appJs.includes('✏') && appJs.includes('>تعديل</button>')
      && appJs.includes('NAV_ICON_PATHS') && appJs.includes('navIcon(icon)')
      && droviaStylesCss.includes('.nav-item .ic svg'));
  check('شريط KORVEX لكل الأدوار وبلا بحث علوي، ومربع تحديد صغير برمز بلا تاريخ وتحديد الكل',
    appJs.includes('function renderTopbar') && !appJs.includes('global-search')
      && appJs.includes('dorvilo-sel-box') && appJs.includes('dorvilo-sel-code')
      && !appJs.includes('dorvilo-sel-date') && !droviaStylesCss.includes('dorvilo-sel-date')
      && appJs.includes('تحديد كل الطلبات الظاهرة')
      && droviaStylesCss.includes('.dorvilo-sel-box{appearance:none;-webkit-appearance:none;width:18px;height:18px;min-width:18px;min-height:18px;flex:none')
      && droviaStylesCss.includes('.dorvilo-sel-box:checked{background:#D9480F;border-color:#C2410C')
      && droviaStylesCss.includes('.dorvilo-sel-box::after{content:""')
      && !appJs.includes('id="export-selected"') && !appJs.includes('orders-import-btn'));
  check('منتج المدير بنفس استقباله بلا أفضل منتجات وبلا عدد طلبات فوق الجدول',
    appJs.includes("const adminProduct = isAdmin() && state.view === 'product'")
      && appJs.includes('const adminDash = adminHome || adminProduct')
      && !appJs.includes('الطلبات (${orders.length} من أصل ${ordersVisibleTotal} ظاهرة)')
      && !appJs.includes('من أصل ${ordersVisibleTotal} ظاهرة')
      && appJs.includes('buildWorkOrders(state.product, adminEn)')
      && !appJs.includes('dorvilo-strip-card'));
  check('الطلبات والتتبع قيد التوصيل نحو الزبون حصرًا في الفقاعات والجدول',
    !appJs.includes('ALL_COMPANY_SHIP_STATUSES') && shipSeg.includes('data-admin-ship-status')
      && shipSeg.includes("aBubble('in-transit', 'قيد التوصيل', cs.length")
      && shipSeg.includes('csCounts.get(c) || 0')
      && shipSeg.includes('towardCodes.has(x.status_code)')
      && !shipSeg.includes("aBubble('all'")
      && shipSeg.includes('data-ship-status') && shipSeg.includes('id="company-search"')
      && shipSeg.includes('id="refresh-company"')
      && shipSeg.indexOf('dorvilo-ship-card') < shipSeg.indexOf('data-ship-status'));
  check('مخزون المدير بقالب KORVEX بلا سعر شراء في عرضه والكميات والمتغيرات باقية',
    invSeg.includes('dorvilo-inventory') && invSeg.includes('admin || v.effective_purchase_price')
      && invSeg.includes('variant-stock-inp') && invSeg.includes('stock-inp'));
  check('قنوات المدير الاسم فقط في البطاقة بلا رابط أو معلومات شيت والأزرار باقية',
    chanSeg.includes('dorvilo-channel-card')
      && !chanSeg.includes('esc(c.fetch_url)')
      && chanSeg.includes('data-edit-channel') && chanSeg.includes('data-sync-channel')
      && chanSeg.includes('data-toggle-channel') && chanSeg.includes('data-del-channel')
      && chanSeg.includes('channels-sync-all') && chanSeg.includes('id="ch-url"'));
  const payoutsAdmin = await call('/api/payouts', { cookie: admin });
  const payoutsViewer = await call('/api/payouts', { cookie: viewer });
  const payoutDelete = await call(`/api/payouts/${payoutsAdmin.data.payouts[0].id}`,
    { method: 'DELETE', cookie: admin });
  const payoutPatch = await call(`/api/payouts/${payoutsAdmin.data.payouts[0].id}`,
    { method: 'PATCH', cookie: admin, body: { amount: 1 } });
  check('مدفوعات المدير ملخص من طلبيات كل دفعة المرتبطة ولا حذف ولا تعديل',
    payoutsAdmin.data.payouts.every((x) => 'summary' in x)
      && payoutsViewer.status === 403
      && payoutDelete.status === 403 && payoutPatch.status === 403,
    `delete=${payoutDelete.status} patch=${payoutPatch.status}`);
  const appsSeg = appJs.slice(appJs.indexOf('function renderApps()'),
    appJs.indexOf('let editingAccIndex', appJs.indexOf('function renderApps()')));
  const membersSeg = appJs.slice(appJs.indexOf('async function renderMembers()'),
    appJs.indexOf('function renderChannels()', appJs.indexOf('async function renderMembers()')));
  check('الإعلانات للمدير: يمين إدخال جديد ويسار الموجود بالاسم فقط والتفاصيل في التعديل',
    appJs.includes("label: 'الإعلانات'") && appsSeg.includes('dorvilo-apps')
      && appsSeg.indexOf('إدخال جديد') < appsSeg.indexOf('dorvilo-app-card')
      && appsSeg.includes('id="meta-app-token"') && appsSeg.includes('data-edit-meta-app')
      && appsSeg.includes('data-del-meta-app'));
  check('الأعضاء والعمال للمدير بنفس ستايل KORVEX وبنفس المعلومات',
    membersSeg.includes('dorvilo-members') && membersSeg.includes('presenceCell(u)')
      && membersSeg.includes('role-sel') && membersSeg.includes('toggle-user')
      && membersSeg.includes('pass-user') && membersSeg.includes('del-user')
      && membersSeg.includes('id="add-user"'));
  const settingsSeg = appJs.slice(appJs.indexOf('function renderAccountSettings()'),
    appJs.indexOf('function renderSettings()'));
  const bootSettings = await call('/api/bootstrap', { cookie: admin });
  check('حسابي للمدير بgrid KORVEX والبيانات والتابات باقية في الخلفية',
    settingsSeg.includes('dorvilo-account') && settingsSeg.includes('super-password-form')
      && settingsSeg.includes('compressAvatar') && settingsSeg.includes('كلمة مرور السوبر أدمن')
      && !appJs.includes('dorvilo-settings-empty') && !droviaStylesCss.includes('dorvilo-settings-empty')
      && bootSettings.data.settings && Array.isArray(bootSettings.data.channels)
      && navSeg.includes("view: 'channels'") && navSeg.includes("view: 'apps'")
      && navSeg.includes("view: 'members'") && navSeg.includes("view: 'settings'"));
  // تصدير محدد عبر POST (بلا حد طول URL) واستيراد صفوف فاسدة التاريخ/السعر/الكمية
  const exportPost = async (ids) => {
    const res = await fetch(BASE + '/api/export/csv', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin },
      body: JSON.stringify({ ids }) });
    return { status: res.status, text: await res.text() };
  };
  const exportPostNone = await exportPost([]);
  const exportPostSel = await exportPost([newOrder.id]);
  const badRowsCsv = [extHeader,
    '99/99/2026,منتج خارجي تجريبي,تاريخ فاسد,0999000222,طرابلس,طرابلس,1,,100,10,110,مؤكدة,,',
    '20/12 - 10H : 00M,منتج خارجي تجريبي,سعر سالب,0999000333,طرابلس,طرابلس,1,,-5,10,5,مؤكدة,,',
    '20/12 - 10H : 00M,منتج خارجي تجريبي,كمية صفر,0999000444,طرابلس,طرابلس,0,,100,10,110,مؤكدة,,',
  ].join('\n');
  const badRowsImport = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv: badRowsCsv } });
  check('نقد: تصدير POST بالمحدد فقط ورفض بلا تحديد، وصفوف تاريخ/سعر/كمية فاسدة تُرفض وتُبلَّغ',
    exportPostNone.status === 400 && exportPostSel.status === 200
      && exportPostSel.text.includes('0999000111')
      && badRowsImport.data.inserted === 0 && badRowsImport.data.rejected.length === 3,
    `postNone=${exportPostNone.status} postSel=${exportPostSel.status} rejected=${JSON.stringify(badRowsImport.data.rejected)}`);
  // ===== حسابي: بريد/اسم/صورة/كلمة مرور/سوبر أدمن (نفس حساب المدير) =====
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const accountViewer = await call('/api/account', { cookie: viewer });
  const accountConfirm = await call('/api/account', { cookie: confirmWorker });
  const profileNoCurrent = await call('/api/account', { method: 'PATCH', cookie: admin,
    body: { username: 'admin-main', email: 'admin@example.com', avatar: tinyPng } });
  const profileSaved = await call('/api/account', { method: 'PATCH', cookie: admin,
    body: { fullName: 'ميلود المدير', username: 'admin-main', email: 'Admin@Example.com', avatar: tinyPng, currentPassword: 'admin-pass-1' } });
  const adminMain = profileSaved.cookie;
  const oldAdminCookie = await call('/api/bootstrap', { cookie: admin });
  const bootAdminMain = await call('/api/bootstrap', { cookie: adminMain });
  const membersList = await call('/api/users', { cookie: adminMain });
  const bootViewerOwn = await call('/api/bootstrap', { cookie: viewer });
  check('حسابي لصاحبه مديرًا أو عامل تأكيد: بريد واسم وصورة تُحفظ وتظهر لصاحبها، والجلسة القديمة تُبطل عند تغيير الاسم',
    accountViewer.status === 403 && accountConfirm.status === 200 && accountConfirm.data.user.role === 'confirmation'
      && profileNoCurrent.status === 403 && profileSaved.status === 200
      && profileSaved.data.user.username === 'admin-main' && profileSaved.data.user.fullName === 'ميلود المدير' && profileSaved.data.user.displayName === 'ميلود المدير' && /^ADM-\d{3}$/.test(profileSaved.data.user.personCode)
      && profileSaved.data.user.email === 'admin@example.com'
      && profileSaved.data.user.avatar === tinyPng
      && oldAdminCookie.status === 401
      && bootAdminMain.data.user.email === 'admin@example.com'
      && bootAdminMain.data.user.avatar === tinyPng && bootAdminMain.data.user.fullName === 'ميلود المدير'
      && membersList.data.users.every((u) => !('email' in u) && !('avatar' in u) && !('avatar_data' in u)) && membersList.data.users.some((u) => u.fullName === 'ميلود المدير' && u.displayName === 'ميلود المدير' && u.personCode)
      && bootViewerOwn.status === 403,
    `viewer=${accountViewer.status} confirm=${accountConfirm.status} noCurrent=${profileNoCurrent.status} saved=${profileSaved.status} old=${oldAdminCookie.status}`);
  const pwWrong = await call('/api/account/password', { method: 'POST', cookie: adminMain,
    body: { scope: 'account', currentPassword: 'wrong-pass', newPassword: 'admin-pass-2', confirmPassword: 'admin-pass-2' } });
  const pwMismatch = await call('/api/account/password', { method: 'POST', cookie: adminMain,
    body: { scope: 'account', currentPassword: 'admin-pass-1', newPassword: 'admin-pass-2', confirmPassword: 'admin-pass-3' } });
  const pwChanged = await call('/api/account/password', { method: 'POST', cookie: adminMain,
    body: { scope: 'account', currentPassword: 'admin-pass-1', newPassword: 'admin-pass-2', confirmPassword: 'admin-pass-2' } });
  const adminMain2 = pwChanged.cookie;
  const oldPwCookie = await call('/api/bootstrap', { cookie: adminMain });
  const loginOldPw = await call('/api/login', { method: 'POST', body: { username: 'admin-main', password: 'admin-pass-1' } });
  const superChanged = await call('/api/account/password', { method: 'POST', cookie: adminMain2,
    body: { scope: 'super', currentPassword: 'admin-pass-2', newPassword: 'admin-pass-1', confirmPassword: 'admin-pass-1' } });
  const adminMain3 = superChanged.cookie;
  const loginRestored = await call('/api/login', { method: 'POST', body: { username: 'admin-main', password: 'admin-pass-1' } });
  const profileRestored = await call('/api/account', { method: 'PATCH', cookie: adminMain3,
    body: { username: 'admin', currentPassword: 'admin-pass-1' } });
  check('كلمة المرور والسوبر أدمن (نفس حساب المدير): تحقق الحالي والتأكيد وإبطال الجلسات القديمة',
    pwWrong.status === 403 && pwMismatch.status === 400 && pwChanged.status === 200
      && oldPwCookie.status === 401 && loginOldPw.status === 401
      && superChanged.status === 200 && loginRestored.status === 200
      && profileRestored.status === 200 && profileRestored.data.user.username === 'admin'
      && profileRestored.data.user.email === 'admin@example.com',
    `wrong=${pwWrong.status} mismatch=${pwMismatch.status} changed=${pwChanged.status} old=${oldPwCookie.status} super=${superChanged.status}`);

  const adminRestoredCookie = profileRestored.cookie || adminMain3;
  const avatarDeleted = await call('/api/account', { method: 'PATCH', cookie: adminRestoredCookie, body: { avatar: '' } });
  const avatarReuploaded = await call('/api/account', { method: 'PATCH', cookie: adminRestoredCookie, body: { avatar: tinyPng } });
  const noFullNameUser = await call('/api/users', { method: 'POST', cookie: adminRestoredCookie,
    body: { username: 'noname1', password: 'noname-pass-1', role: 'confirmation' } });
  check('الصورة تُحذف وتُرفع من الحساب، وإضافة مدير/عامل بلا اسم كامل مرفوضة',
    avatarDeleted.status === 200 && avatarDeleted.data.user.avatar === '' && avatarDeleted.data.user.fullName === 'ميلود المدير'
      && avatarReuploaded.status === 200 && avatarReuploaded.data.user.avatar === tinyPng
      && noFullNameUser.status === 400,
    `deleted=${avatarDeleted.status} reuploaded=${avatarReuploaded.status} noName=${noFullNameUser.status}`);
  check('واجهة الصورة قابلة للضغط بتأكيد حذف ورفع عند غيابها وخانة الاسم الكامل',
    settingsSeg.includes('data-account-avatar') && settingsSeg.includes('account-avatar-hint')
      && settingsSeg.includes('حذف الصورة الشخصية؟') && settingsSeg.includes("$('#account-avatar-file')?.click()")
      && settingsSeg.includes('id="account-full-name"') && settingsSeg.includes('personDisplayName'));

  // --- حزمة: إصلاح admin، روابط نظيفة، CRM، PWA، أمان، سرعة ---
  const appJsFinal = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const serverJsFinal = readFileSync(join(ROOT, 'server.js'), 'utf8');
  check('لا رجوع admin is not defined: بطاقة المرتجعة تستعمل adminDash المعرف',
    appJsFinal.includes("adminDash ? 'rgba(201,42,42,.10)'") && !/[^A-Za-z]admin \? 'rgba\(201/.test(appJsFinal));
  check('روابط نظيفة بلا # مع تحويل القديمة وpopstate',
    appJsFinal.includes("const base = view === 'product' && product ? `/product/") && appJsFinal.includes('history.replaceState')
      && appJsFinal.includes("addEventListener('popstate'") && !appJsFinal.includes("location.hash ="));
  const spaAnon = await fetch(BASE + '/orders', { redirect: 'manual' });
  const spaRes = await fetch(BASE + '/orders', { headers: { Cookie: adminRestoredCookie } });
  const spaHtml = await spaRes.text();
  const spaProduct = await fetch(BASE + '/product/test', { headers: { Cookie: adminRestoredCookie } });
  check('فتح مباشر /orders و/product: بلا جلسة تحويل للدخول وبجلسة مدير يخدم الهيكل',
    spaAnon.status === 302 && spaAnon.headers.get('location') === '/login'
      && spaRes.status === 200 && spaHtml.includes('id="app"') && spaProduct.status === 200);
  const gzRes = await fetch(BASE + '/app.js?v=201', { headers: { 'Accept-Encoding': 'gzip' } });
  check('كاش أصول مرقمة + gzip', gzRes.headers.get('cache-control')?.includes('immutable') && gzRes.headers.get('content-encoding') === 'gzip');
  const manifest = JSON.parse(readFileSync(join(ROOT, 'public/manifest.webmanifest'), 'utf8'));
  const swJs = readFileSync(join(ROOT, 'frontend-src/sw.js'), 'utf8');
  check('PWA manifest/service worker هيكل فقط لا API',
    manifest.start_url === '/overview' && manifest.icons.length >= 1 && swJs.includes("startsWith('/api/')")
      && swJs.includes("addEventListener('push'") && swJs.includes('notificationclick'));
  const workerLogin2 = await call('/api/login', { method: 'POST', body: { username: 'worker1', password: 'worker-pass-1' } });
  const worker2 = workerLogin2.cookie;
  const bootWorkerFinal = await call('/api/bootstrap', { cookie: worker2 });
  check('bootstrap عامل التأكيد بلا روابط شيت ولا VAPID خاص ولا zones ثقيلة',
    !JSON.stringify(bootWorkerFinal.data).includes('fetch_url') && !JSON.stringify(bootWorkerFinal.data).includes('vapidPrivate')
      && !('zones' in bootWorkerFinal.data));
  const adminFresh = (await call('/api/login', { method: 'POST', body: { username: 'admin', password: 'admin-pass-1' } })).cookie;
  const weakUser = await call('/api/users', { method: 'POST', cookie: adminFresh, body: { username: 'weak1', password: 'weak', role: 'viewer' } });
  check('سياسة كلمة مرور قوية عند الإنشاء', weakUser.status === 400);
  const customersRes = await call('/api/crm/customers', { cookie: adminFresh });
  const customersWorker = await call('/api/crm/customers', { cookie: worker2 });
  const customersViewer = await call('/api/crm/customers', { cookie: (await call('/api/login', { method: 'POST', body: { username: 'viewer1', password: 'viewer-pass-1' } })).cookie });
  check('CRM زبائن بالهاتف للمدير فقط وممنوع التأكيد والمشاهد وبلا مال',
    customersRes.status === 200 && Array.isArray(customersRes.data.customers) && customersWorker.status === 403 && customersViewer.status === 403
      && !JSON.stringify(customersRes.data).includes('purchase'));
  const taskRes = await call('/api/crm/tasks', { method: 'POST', cookie: adminFresh, body: { title: 'اتصال متابعة اختبار', type: 'اتصال', dueAt: '2026-12-26T10:00', phone: '0910000000' } });
  const taskDone = taskRes.data.task ? await call(`/api/crm/tasks/${taskRes.data.task.id}`, { method: 'PATCH', cookie: adminFresh, body: { status: 'منجزة' } }) : { status: 0 };
  check('CRM مهام إنشاء وإنجاز', taskRes.status === 201 && taskDone.status === 200 && taskDone.data.task.status === 'منجزة');
  const auditRes = await call('/api/crm/audit', { cookie: adminFresh });
  const auditWorker = await call('/api/crm/audit', { cookie: worker2 });
  const teamRes = await call('/api/crm/team?days=7', { cookie: adminFresh });
  check('سجل تدقيق وأداء فريق للمدير فقط', auditRes.status === 200 && auditRes.data.audit.length > 0 && auditWorker.status === 403
    && teamRes.status === 200 && teamRes.data.team.some((u) => u.username === 'worker1'));
  const pushKey = await call('/api/push/public-key', { cookie: worker2 });
  const pushSub = await call('/api/push/subscribe', { method: 'POST', cookie: worker2, body: { endpoint: 'https://push.example.test/sub1', keys: { p256dh: 'test-p256dh', auth: 'test-auth' } } });
  const pushUnsub = await call('/api/push/unsubscribe', { method: 'POST', cookie: worker2, body: { endpoint: 'https://push.example.test/sub1' } });
  check('Push مفتاح عام فقط واشتراك/إلغاء لكل مستخدم',
    pushKey.status === 200 && !!pushKey.data.publicKey && !JSON.stringify(pushKey.data).includes('private')
      && pushSub.status === 201 && pushUnsub.status === 200 && pushUnsub.data.removed === 1);
  const firstOrderId = bootWorkerFinal.data.orders[0]?.id;
  const workerExport = await fetch(BASE + '/api/export/csv', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: worker2 }, body: JSON.stringify({ ids: [firstOrderId] }) });
  const workerExportAll = await call('/api/export/csv', { cookie: worker2 });
  check('عامل التأكيد لا يصدّر أبدًا v342', workerExport.status === 403 && workerExportAll.status === 403);
  check('ملاحظات مندوب وسبب إرجاع برقمه دون اختراع اسم',
    serverJsFinal.includes('company_webhook_notes') && appJsFinal.includes('سبب الإرجاع/الإلغاء عند الشركة: رقم'));

  // ===== عمال التأكيد: توزيع دوري/منتج مخصص/أرباح/ملف هاتف =====
  const adminW = (await call('/api/login', { method: 'POST', body: { username: 'admin', password: 'admin-pass-1' } })).cookie;
  // إيقاف العمال القدامى حتى يكون التوزيع بين الأربعة الجدد وحدهم
  const usersBefore = (await call('/api/users', { cookie: adminW })).data.users;
  for (const u of usersBefore.filter((x) => x.role === 'confirmation' && x.active))
    await call(`/api/users/${u.id}`, { method: 'PATCH', cookie: adminW, body: { active: false } });
  const wIds = {};
  for (const name of ['distA','distB','distC','distD']) {
    const rr = await call('/api/users', { method: 'POST', cookie: adminW,
      body: { fullName: 'عامل ' + name, username: name, password: name + '-pass-1', role: 'confirmation' } });
    wIds[name] = rr.data.user.id;
  }
  await call(`/api/users/${wIds.distD}`, { method: 'PATCH', cookie: adminW,
    body: { productAssignmentEnabled: true, assignedProduct: 'منتج مخصص وحده' } });
  const distHeader = 'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب,عدد الاتصالات,ملاحظات';
  const distRows = [distHeader];
  for (let i = 1; i <= 2; i++) distRows.push(`25/12 - 10H : 0${i}M,منتج مخصص وحده,زبون مخصص ${i},091100000${i},طرابلس,طرابلس,1,,100,10,110,,,`);
  for (let i = 1; i <= 6; i++) distRows.push(`25/12 - 11H : 0${i}M,منتج عام,زبون عام ${i},091200000${i},طرابلس,طرابلس,1,,100,10,110,,,`);
  const distImport = await call('/api/import/csv', { method: 'POST', cookie: adminW, body: { csv: distRows.join('\n') } });
  const bootDist = await call('/api/bootstrap', { cookie: adminW });
  const distOrders = bootDist.data.orders.filter((o) => ['منتج مخصص وحده','منتج عام'].includes(o.product));
  const dedicatedOrders = distOrders.filter((o) => o.product === 'منتج مخصص وحده');
  const generalOrders = distOrders.filter((o) => o.product === 'منتج عام').sort((a,b)=>a.id-b.id);
  const generalAssignees = generalOrders.map((o) => o.assigned_to_id);
  check('توزيع: عامل منتج واحد من أربعة يصله منتجه وحده والثلاثة يتقاسمون الباقي دوريًا',
    distImport.data.inserted === 8
      && dedicatedOrders.length === 2 && dedicatedOrders.every((o) => o.assigned_to_id === wIds.distD)
      && generalOrders.every((o) => o.assigned_to_id !== wIds.distD)
      && generalAssignees.every((id,i) => id === generalAssignees[i % 3]) && new Set(generalAssignees).size === 3,
    JSON.stringify({ dedicated: dedicatedOrders.map((o)=>o.assigned_to_id), general: generalAssignees }));
  const distDCookie = (await call('/api/login', { method: 'POST', body: { username: 'distD', password: 'distD-pass-1' } })).cookie;
  const bootD = await call('/api/bootstrap', { cookie: distDCookie });
  const patchOther = await call(`/api/orders/${generalOrders[0].id}`, { method: 'PATCH', cookie: distDCookie, body: { status: 'مؤكدة' } });
  check('العامل يرى طلبياته فقط ولا يعدّل عمل غيره',
    bootD.data.orders.length === 2 && bootD.data.orders.every((o) => o.product === 'منتج مخصص وحده')
      && patchOther.status === 403,
    `boot=${bootD.data.orders.length} patch=${patchOther.status}`);
  // بقاء الإسناد والمؤشر بعد إعادة فتح قاعدة البيانات
  { const { openDb } = await import('../src/db.js');
    const reopened = openDb(join(tmp, 'test.db'));
    const again = reopened.prepare("SELECT assigned_to_id FROM orders WHERE product='منتج عام' ORDER BY id").all().map((x)=>x.assigned_to_id);
    const cursor = reopened.prepare("SELECT value FROM settings WHERE key='assignCursorGeneral'").get()?.value;
    check('الإسناد ومؤشر الدوري محفوظان في قاعدة البيانات بعد إعادة الفتح',
      again.join(',') === generalAssignees.join(',') && Number(cursor) >= 6, `cursor=${cursor}`);
    reopened.close(); }
  // أرباح: عمولة مستلمة ومؤكدة وراتب
  await call(`/api/orders/${dedicatedOrders[0].id}`, { method: 'PATCH', cookie: distDCookie, body: { status: 'مؤكدة' } });
  { const { DatabaseSync } = await import('node:sqlite');
    const d = new DatabaseSync(join(tmp, 'test.db'));
    d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run(dedicatedOrders[0].id, 'DIST-DTR-1', 'DTR', 'تم التسليم', new Date().toISOString(), new Date().toISOString());
    d.close(); }
  await call(`/api/users/${wIds.distD}`, { method: 'PATCH', cookie: adminW,
    body: { compensation: { type: 'commission', basis: 'delivered', amount: 7, currency: 'LYD' } } });
  let earn = (await call(`/api/workers/${wIds.distD}/earnings`, { cookie: adminW })).data.earnings;
  const earnDeliveredOk = earn.due === 7 && earn.stats.delivered === 1 && earn.stats.confirmed === 1
    && earn.user.worker_code === `CONF-${String(wIds.distD).padStart(3,'0')}`;
  await call(`/api/users/${wIds.distD}`, { method: 'PATCH', cookie: adminW,
    body: { compensation: { type: 'commission', basis: 'confirmed', amount: 3, currency: 'LYD' } } });
  earn = (await call(`/api/workers/${wIds.distD}/earnings`, { cookie: adminW })).data.earnings;
  const earnConfirmedOk = earn.due === 3 && earn.stats.confirmationRate === 50 && earn.stats.deliveryRate === 100;
  await call(`/api/users/${wIds.distA}`, { method: 'PATCH', cookie: adminW,
    body: { compensation: { type: 'salary', basis: 'delivered', amount: 1500, currency: 'LYD' } } });
  const distACookie = (await call('/api/login', { method: 'POST', body: { username: 'distA', password: 'distA-pass-1' } })).cookie;
  const earnSalary = (await call(`/api/workers/${wIds.distA}/earnings`, { cookie: adminW })).data.earnings;
  const earnComingSoon = await call('/api/workers/me/earnings', { cookie: distACookie });
  const earnOtherForbidden = await call(`/api/workers/${wIds.distD}/earnings`, { cookie: distACookie });
  check('أرباحي: عمولة مستلمة ومؤكدة وراتب عند المدير، وللعامل Coming Soon محجوبة ولا يرى أرباح غيره',
    earnDeliveredOk && earnConfirmedOk && earnSalary.due === 1500 && earnOtherForbidden.status === 403 && earnComingSoon.status === 403 && !('earnings' in earnComingSoon.data),
    JSON.stringify({ earn, salary: earnSalary.due }));
  // إعادة تعيين حساب العامل: خط بداية جديد دون حذف طلبية أو عملية أو مفاهمة
  const resetForbidden = await call(`/api/workers/${wIds.distD}/reset-account`, { method: 'POST', cookie: distDCookie, body: {} });
  const resetRes = await call(`/api/workers/${wIds.distD}/reset-account`, { method: 'POST', cookie: adminW, body: {} });
  const earnAfterReset = (await call(`/api/workers/${wIds.distD}/earnings`, { cookie: adminW })).data.earnings;
  const bootAfterReset = await call('/api/bootstrap', { cookie: adminW });
  await call(`/api/orders/${dedicatedOrders[1].id}`, { method: 'PATCH', cookie: distDCookie, body: { status: 'مؤكدة' } });
  const earnNewWork = (await call(`/api/workers/${wIds.distD}/earnings`, { cookie: adminW })).data.earnings;
  check('إعادة تعيين الحساب للمدير فقط: الإحصائيات والأرباح من جديد والطلبات والمفاهمة باقية والعمل الجديد يُحسب',
    resetForbidden.status === 403 && resetRes.status === 200 && !!resetRes.data.reset.resetAt
      && earnAfterReset.stats.assigned === 0 && earnAfterReset.stats.confirmed === 0
      && earnAfterReset.stats.delivered === 0 && earnAfterReset.due === 0
      && earnAfterReset.compensation.amount === 3
      && bootAfterReset.data.orders.some((o) => o.id === dedicatedOrders[0].id)
      && earnNewWork.stats.confirmed === 1 && earnNewWork.due === 3
      && !appJsFinal.includes('worker-reset') && !appJsFinal.includes('إعادة تعيين الحساب'),
    JSON.stringify({ reset: resetRes.data.reset, after: earnAfterReset.stats, fresh: earnNewWork.stats }));
  // تعطيل عامل التأكيد: القابلة للعمل تتقسم بنفس القواعد، المنجزة
  // وعمله السابق وأرباحه باقية، ولا جديد حتى يُفعَّل
  const disableD = await call(`/api/users/${wIds.distD}`, { method: 'PATCH', cookie: adminW, body: { active: false } });
  const bootDisabledD = await call('/api/bootstrap', { cookie: adminW });
  const dedAfterDisable = [dedicatedOrders[0], dedicatedOrders[1]].map((x) => bootDisabledD.data.orders.find((o) => o.id === x.id));
  const earnDisabledD = (await call(`/api/workers/${wIds.distD}/earnings`, { cookie: adminW })).data.earnings;
  const loginDisabledD = await call('/api/login', { method: 'POST', body: { username: 'distD', password: 'distD-pass-1' } });
  await call('/api/import/csv', { method: 'POST', cookie: adminW, body: { csv: [distHeader,
    '25/12 - 13H : 01M,منتج مخصص وحده,زبون أثناء التعطيل,0911000099,طرابلس,طرابلس,1,,100,10,110,,,'].join('\n') } });
  const bootWhileDisabled = await call('/api/bootstrap', { cookie: adminW });
  const whileDisabled = bootWhileDisabled.data.orders.find((o) => o.phone === '0911000099');
  await call(`/api/users/${wIds.distD}`, { method: 'PATCH', cookie: adminW, body: { active: true } });
  await call('/api/import/csv', { method: 'POST', cookie: adminW, body: { csv: [distHeader,
    '25/12 - 13H : 02M,منتج مخصص وحده,زبون بعد التفعيل,0911000098,طرابلس,طرابلس,1,,100,10,110,,,'].join('\n') } });
  const bootReactivatedD = await call('/api/bootstrap', { cookie: adminW });
  const afterReactivation = bootReactivatedD.data.orders.find((o) => o.phone === '0911000098');
  const ded2StillGeneral = bootReactivatedD.data.orders.find((o) => o.id === dedicatedOrders[1].id);
  check('تعطيل العامل يعيد قسمة القابلة للعمل فقط ويحفظ عمله وأرباحه، والتفعيل يستقبل الجديد دون سرقة القديم',
    disableD.data.redistribution?.reassigned === 1 && disableD.data.redistribution?.unassigned === 0
      && dedAfterDisable[0].assigned_to_id === wIds.distD
      && [wIds.distA, wIds.distB, wIds.distC].includes(dedAfterDisable[1].assigned_to_id)
      && dedAfterDisable[1].status === 'مؤكدة' && dedAfterDisable[1].confirmed_by_id === wIds.distD
      && earnDisabledD.stats.confirmed === 1 && earnDisabledD.due === 3
      && loginDisabledD.status === 401
      && whileDisabled && whileDisabled.assigned_to_id !== wIds.distD
      && afterReactivation?.assigned_to_id === wIds.distD
      && ded2StillGeneral.assigned_to_id === dedAfterDisable[1].assigned_to_id
      && appJsFinal.includes('assign-box') && appJsFinal.includes('assign-name') && !appJsFinal.includes('assign-sel')
      && appJsFinal.includes('الإسناد إلى عامل التأكيد') && appJsFinal.includes('تعطيل العامل')
      && appJsFinal.includes('تفعيل العامل'),
    JSON.stringify({ redistribution: disableD.data.redistribution, ded: dedAfterDisable.map((o)=>[o.id,o.assigned_to_id,o.status]), earn: earnDisabledD.stats, whileDisabled: whileDisabled?.assigned_to_id, after: afterReactivation?.assigned_to_id }));
  // نسبة الطلبات المستلمة/المؤكدة الحالية إلى CONF-004 مرة واحدة
  { const { openDb } = await import('../src/db.js');
    const { attributeReceivedOrdersToConf004 } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'conf004.db'));
    const missing = attributeReceivedOrdersToConf004(d);
    const w = d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('conf4','عامل أربعة','x','confirmation',1,?,'CONF-004','CONF-004')").run(new Date().toISOString());
    const wid = Number(w.lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)");
    const now = new Date().toISOString();
    const o1 = Number(insO.run('c4-1','منتج','زبون','0911',110,'مؤكدة',now,now).lastInsertRowid);
    const o2 = Number(insO.run('c4-2','منتج','زبون','0912',220,'',now,now).lastInsertRowid);
    const o3 = Number(insO.run('c4-3','منتج','زبون','0913',330,'ملغاة',now,now).lastInsertRowid);
    d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run(o2, 'C4-DTR', 'DTR', 'تم التسليم', now, now);
    const first = attributeReceivedOrdersToConf004(d);
    const rows = d.prepare('SELECT id,status,total,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source FROM orders ORDER BY id').all();
    const second = attributeReceivedOrdersToConf004(d);
    check('نسبة المستلمة والمؤكدة الحالية إلى CONF-004 مرة واحدة بلا تغيير حالة أو مبلغ، وغيابه لا يخترع عاملًا',
      missing.found === false && first.count === 2 && second.already === true
        && rows[0].assigned_to_id === wid && rows[0].confirmed_by_id === wid && rows[0].status === 'مؤكدة' && rows[0].total === 110
        && rows[1].assigned_to_id === wid && rows[1].total === 220
        && rows[2].assigned_to_id === null && rows[2].status === 'ملغاة',
      JSON.stringify({ missing, first, rows }));
    d.close(); }
  // كل المسلمة كليًا إلى CONF-004: مرتبطة وغير مرتبطة، وتظهر في أرباحه
  { const { openDb } = await import('../src/db.js');
    const { attributeAllDeliveredToConf004, workerEarnings, resetWorkerAccount } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'conf004-delivered.db'));
    const missing = attributeAllDeliveredToConf004(d);
    const now = new Date().toISOString();
    const w = d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('conf4d','عامل أربعة','x','confirmation',1,?,'CONF-004','CONF-004')").run(now);
    const wid = Number(w.lastInsertRowid);
    const other = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('otherd','عامل آخر','x','confirmation',1,?,'CONF-009','CONF-009')").run(now).lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id) VALUES(?,?,?,?,?,?,?,?,?,?)");
    const o1 = Number(insO.run('c4d-1','منتج','زبون','0911',110,'مرفوعة لشركة التوصيل','2026-12-20',now,now,other).lastInsertRowid);
    const o2 = Number(insO.run('c4d-2','منتج','زبون','0912',220,'مرفوعة لشركة التوصيل','2026-12-20',now,now,other).lastInsertRowid);
    const o3 = Number(insO.run('c4d-3','منتج','زبون','0913',330,'مؤكدة','2026-12-20',now,now,other).lastInsertRowid);
    d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run(o1, 'C4D-1', 'OTD', 'قيد التوصيل', now, now);
    const insC = d.prepare("INSERT INTO company_shipments(code,ref_number,status_code,status_name,delivered_or_returned_date,company_created_at,updated_at,total_amount) VALUES(?,?,?,?,?,?,?,?)");
    insC.run('C4D-1', '', 'DTR', 'تم التسليم', '2026-12-21', now, now, 110);
    insC.run('C4D-2', `ORD-${o2}`, 'DTR', 'تم التسليم', '2026-12-21', now, now, 220);
    insC.run('C4D-3', '', 'DTR', 'تم التسليم', '2026-12-21', now, now, 440);
    insC.run('C4D-4', '', 'OTD', 'قيد التوصيل', null, now, now, 550);
    d.prepare("INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at) VALUES(?,'commission','delivered',5,'LYD',?)").run(wid, now);
    resetWorkerAccount(d, wid, null);
    const first = attributeAllDeliveredToConf004(d);
    const earn = workerEarnings(d, wid);
    const rows = d.prepare('SELECT id,status,total,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source FROM orders ORDER BY id').all();
    const company = d.prepare('SELECT code,status_code,total_amount,attributed_worker_id FROM company_shipments ORDER BY code').all();
    const second = attributeAllDeliveredToConf004(d);
    check('كل المسلمة كليًا إلى CONF-004 لكن أرباحها صفر وبياناتها فقط من 2026-12-26 بلا تغيير حالة أو مال',
      missing.found === false && first.deliveredOrders === 2 && first.deliveredCompanyShipments === 3
        && first.unlinkedCompanyShipments === 1 && first.totalDelivered === 3 && second.already === true
        && earn.stats.delivered === 0 && earn.stats.confirmed === 0 && earn.basisCount === 0 && earn.due === 0
        && rows[0].assigned_to_id === wid && rows[1].assigned_to_id === wid && rows[2].assigned_to_id === other
        && rows[0].status === 'مرفوعة لشركة التوصيل' && rows[0].total === 110 && rows[1].total === 220
        && company.filter((x) => x.status_code === 'DTR').every((x) => x.attributed_worker_id === wid)
        && company.find((x) => x.code === 'C4D-4').attributed_worker_id === null,
      JSON.stringify({ missing, first, earn: earn.stats, due: earn.due, rows, company }));
    d.close(); }
  // كل المسلمة إلى ADM-001: تُغيَّر من CONF-004 إليه بلا تغيير حالة أو مال
  { const { openDb } = await import('../src/db.js');
    const { attributeAllDeliveredToAdm001, workerEarnings } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'adm001-delivered.db'));
    const missing = attributeAllDeliveredToAdm001(d);
    const now = new Date().toISOString();
    const adm = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code) VALUES('miloud','ميلود','x','admin',1,?,'ADM-001')").run(now).lastInsertRowid);
    const conf = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('conf4x','عامل أربعة','x','confirmation',1,?,'CONF-004','CONF-004')").run(now).lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
    const o1 = Number(insO.run('a1-1','منتج','زبون','0911',110,'مرفوعة لشركة التوصيل','2026-12-20',now,now,conf,conf,conf,'conf-004-delivered-20261226').lastInsertRowid);
    const o2 = Number(insO.run('a1-2','منتج','زبون','0912',220,'مؤكدة','2026-12-20',now,now,conf,conf,conf,'').lastInsertRowid);
    d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(o1,'A1-1','DTR','تم التسليم',now,now);
    try { d.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch {}
    d.prepare("INSERT INTO company_shipments(code,ref_number,status_code,status_name,delivered_or_returned_date,company_created_at,updated_at,total_amount,attributed_worker_id) VALUES(?,?,?,?,?,?,?,?,?)")
      .run('A1-9','','DTR','تم التسليم','2026-12-21',now,now,440,conf);
    d.prepare("INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at) VALUES(?,'commission','delivered',5,'LYD',?)").run(adm, now);
    const first = attributeAllDeliveredToAdm001(d);
    const earn = workerEarnings(d, adm);
    const rows = d.prepare('SELECT id,status,total,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source FROM orders ORDER BY id').all();
    const company = d.prepare('SELECT attributed_worker_id,total_amount FROM company_shipments').all();
    const second = attributeAllDeliveredToAdm001(d);
    check('كل المسلمة مسنودة إلى ADM-001 ويُغيَّر معرف العامل فيها إليه بلا تغيير حالة أو مال',
      missing.found === false && first.deliveredOrders === 1 && first.totalDelivered === 2
        && rows[0].assigned_to_id === adm && rows[0].worked_by_id === adm && rows[0].confirmed_by_id === adm
        && rows[0].assignment_source === 'adm-001-delivered-20261226'
        && rows[0].status === 'مرفوعة لشركة التوصيل' && rows[0].total === 110
        && rows[1].assigned_to_id === conf && rows[1].total === 220
        && company.every((x) => x.attributed_worker_id === adm && x.total_amount === 440)
        && earn.stats.delivered === 2 && earn.due === 10
        && second.changedOrders === 0 && second.changedCompanyShipments === 0,
      JSON.stringify({ missing, first, second, rows, company, earn: earn.stats, due: earn.due }));
    d.close(); }
  // المؤكدة من 2026-12-05 فقط إلى CONF-004، وقبلها إلى ADM-001
  { const { openDb } = await import('../src/db.js');
    const { splitConfirmedAttributionByDate, workerEarnings } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'confirmed-split-20261205.db'));
    const now = new Date().toISOString();
    const adm = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code) VALUES('miloud-split','ميلود','x','admin',1,?,'ADM-001')").run(now).lastInsertRowid);
    const conf = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('conf4-split','عامل أربعة','x','confirmation',1,?,'CONF-004','CONF-004')").run(now).lastInsertRowid);
    const other = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('other-split','عامل آخر','x','confirmation',1,?,'CONF-009','CONF-009')").run(now).lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
    const before = Number(insO.run('split-before','منتج','زبون','0911',110,'مؤكدة','2026-12-04',now,now,conf,conf,conf,'conf-004-attribution').lastInsertRowid);
    const boundary = Number(insO.run('split-boundary','منتج','زبون','0912',220,'مرفوعة لشركة التوصيل','2026-12-05',now,now,adm,adm,adm,'adm-001-delivered-20261226').lastInsertRowid);
    const unassignedBefore = Number(insO.run('split-unassigned-before','منتج','زبون','0913',330,'مؤكدة','2026-12-03',now,now,null,null,null,'').lastInsertRowid);
    const deliveredAfter = Number(insO.run('split-delivered-after','منتج','زبون','0914',440,'','2026-12-07',now,now,null,null,null,'').lastInsertRowid);
    const otherAfter = Number(insO.run('split-other-after','منتج','زبون','0915',550,'مؤكدة','2026-12-06',now,now,other,other,other,'round-robin').lastInsertRowid);
    const cancelledAfter = Number(insO.run('split-cancelled-after','منتج','زبون','0916',660,'ملغاة','2026-12-06',now,now,conf,conf,conf,'conf-004-attribution').lastInsertRowid);
    d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(boundary,'SPLIT-1','DTR','تم التسليم',now,now);
    d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(deliveredAfter,'SPLIT-2','DTR','تم التسليم',now,now);
    try { d.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch {}
    d.prepare("INSERT INTO company_shipments(code,ref_number,status_code,status_name,delivered_or_returned_date,company_created_at,updated_at,total_amount,attributed_worker_id) VALUES(?,?,?,?,?,?,?,?,?)")
      .run('SPLIT-1',`ORD-${boundary}`,'DTR','تم التسليم','2026-12-08',now,now,220,adm);
    d.prepare("INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at) VALUES(?,'commission','delivered',5,'LYD',?)").run(conf, now);
    d.prepare("INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at) VALUES(?,'commission','delivered',5,'LYD',?)").run(adm, now);
    const first = splitConfirmedAttributionByDate(d);
    const rows = Object.fromEntries(d.prepare('SELECT id,status,total,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source FROM orders').all().map((o)=>[o.id,o]));
    const company = d.prepare('SELECT attributed_worker_id,total_amount FROM company_shipments WHERE code=?').get('SPLIT-1');
    const confEarn = workerEarnings(d, conf);
    const admEarn = workerEarnings(d, adm);
    // بعد تصحيح الـ85 (يُفعَّل قبل أرباح CONF-004) المسلمة محكومة به
    // وحده، فالتقسيم عند الإقلاع يتخطاها كما في server.js.
    const second = splitConfirmedAttributionByDate(d, { skipDelivered: true });
    check('المؤكدة من 2026-12-05 فقط إلى CONF-004 وقبلها إلى ADM-001 بلا سرقة عامل آخر أو تغيير حالة أو مال',
      first.count === 4 && first.conf004 === 2 && first.adm001 === 2
        && first.changedOrders === 4 && first.changedToConf004 === 2 && first.changedToAdm001 === 2
        && first.changedCompanyShipments === 1 && first.unknownDate === 0
        && rows[before].assigned_to_id === adm && rows[before].worked_by_id === adm && rows[before].confirmed_by_id === adm
        && rows[before].assignment_source === 'confirmed-before-20261205-adm-001' && rows[before].status === 'مؤكدة' && rows[before].total === 110
        && rows[boundary].assigned_to_id === conf && rows[boundary].worked_by_id === conf && rows[boundary].confirmed_by_id === conf
        && rows[boundary].assignment_source === 'confirmed-from-20261205-conf-004' && rows[boundary].status === 'مرفوعة لشركة التوصيل' && rows[boundary].total === 220
        && rows[unassignedBefore].assigned_to_id === adm && rows[unassignedBefore].total === 330
        && rows[deliveredAfter].assigned_to_id === conf && rows[deliveredAfter].status === '' && rows[deliveredAfter].total === 440
        && rows[otherAfter].assigned_to_id === other && rows[otherAfter].assignment_source === 'round-robin' && rows[otherAfter].total === 550
        && rows[cancelledAfter].assigned_to_id === conf && rows[cancelledAfter].status === 'ملغاة' && rows[cancelledAfter].total === 660
        && company.attributed_worker_id === conf && company.total_amount === 220
        && confEarn.stats.confirmed === 0 && confEarn.stats.delivered === 0 && confEarn.stats.cancelled === 0 && confEarn.due === 0
        && admEarn.stats.confirmed === 4 && admEarn.stats.delivered === 2 && admEarn.due === 10
        && second.changedOrders === 0 && second.changedCompanyShipments === 0,
      JSON.stringify({ first, second, rows, company, confEarn: confEarn.stats, admEarn: admEarn.stats }));
    d.close(); }
  // المسلمة من المؤكدة بداية من 2026-12-05 كلها إلى CONF-004 وباقي المسلمة إلى ADM-001
  { const { openDb } = await import('../src/db.js');
    const { splitConfirmedAttributionByDate } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'delivered-split-20261205.db'));
    const now = new Date().toISOString();
    const adm = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code) VALUES('miloud-delivered-split','ميلود','x','admin',1,?,'ADM-001')").run(now).lastInsertRowid);
    const conf = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('conf4-delivered-split','عامل أربعة','x','confirmation',1,?,'CONF-004','CONF-004')").run(now).lastInsertRowid);
    const other = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('other-delivered-split','عامل آخر','x','confirmation',1,?,'CONF-009','CONF-009')").run(now).lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
    const before = Number(insO.run('delivered-before','منتج','زبون','0911',110,'مرفوعة لشركة التوصيل','2026-12-04',now,now,conf,conf,conf,'round-robin').lastInsertRowid);
    const boundary = Number(insO.run('delivered-boundary','منتج','زبون','0912',220,'مرفوعة لشركة التوصيل','2026-12-05',now,now,adm,adm,adm,'round-robin').lastInsertRowid);
    const afterOther = Number(insO.run('delivered-after-other','منتج','زبون','0913',330,'مرفوعة لشركة التوصيل','2026-12-06',now,now,other,other,other,'round-robin').lastInsertRowid);
    const unknown = Number(insO.run('delivered-unknown','منتج','زبون','0914',440,'مرفوعة لشركة التوصيل','','',now,conf,conf,conf,'round-robin').lastInsertRowid);
    const confirmedOnlyOther = Number(insO.run('confirmed-only-other','منتج','زبون','0915',550,'مؤكدة','2026-12-06',now,now,other,other,other,'round-robin').lastInsertRowid);
    const insS = d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)");
    insS.run(before,'DELIVERED-SPLIT-1','DTR','تم التسليم',now,now);
    insS.run(boundary,'DELIVERED-SPLIT-2','DTR','تم التسليم',now,now);
    insS.run(afterOther,'DELIVERED-SPLIT-3','DTR','تم التسليم',now,now);
    insS.run(unknown,'DELIVERED-SPLIT-4','DTR','تم التسليم',now,now);
    try { d.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch {}
    const insC = d.prepare("INSERT INTO company_shipments(code,ref_number,status_code,status_name,delivered_or_returned_date,company_created_at,updated_at,total_amount,attributed_worker_id) VALUES(?,?,?,?,?,?,?,?,?)");
    insC.run('DELIVERED-SPLIT-2',`ORD-${boundary}`,'DTR','تم التسليم','2026-12-08',now,now,220,adm);
    insC.run('DELIVERED-SPLIT-9','','DTR','تم التسليم','2026-12-08',now,now,990,conf);
    const first = splitConfirmedAttributionByDate(d);
    const rows = Object.fromEntries(d.prepare('SELECT id,status,total,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source FROM orders').all().map((o)=>[o.id,o]));
    const company = Object.fromEntries(d.prepare('SELECT code,total_amount,attributed_worker_id FROM company_shipments').all().map((x)=>[x.code,x]));
    const second = splitConfirmedAttributionByDate(d);
    check('المسلمة من المؤكدة بداية من 2026-12-05 كلها إلى CONF-004 وباقي المسلمة إلى ADM-001 بلا تغيير حالة أو مال',
      first.deliveredConf004 === 2 && first.deliveredAdm001 === 2 && first.unlinkedCompanyAdm001 === 1
        && first.changedOrders === 4 && first.changedToConf004 === 2 && first.changedToAdm001 === 2
        && first.changedCompanyShipments === 2 && first.unknownDate === 1
        && rows[before].assigned_to_id === adm && rows[before].worked_by_id === adm && rows[before].confirmed_by_id === adm
        && rows[before].status === 'مرفوعة لشركة التوصيل' && rows[before].total === 110
        && rows[boundary].assigned_to_id === conf && rows[boundary].worked_by_id === conf && rows[boundary].confirmed_by_id === conf
        && rows[boundary].status === 'مرفوعة لشركة التوصيل' && rows[boundary].total === 220
        && rows[afterOther].assigned_to_id === conf && rows[afterOther].worked_by_id === conf && rows[afterOther].confirmed_by_id === conf
        && rows[afterOther].total === 330
        && rows[unknown].assigned_to_id === adm && rows[unknown].worked_by_id === adm && rows[unknown].confirmed_by_id === adm
        && rows[unknown].total === 440
        && rows[confirmedOnlyOther].assigned_to_id === other && rows[confirmedOnlyOther].assignment_source === 'round-robin'
        && rows[confirmedOnlyOther].status === 'مؤكدة' && rows[confirmedOnlyOther].total === 550
        && company['DELIVERED-SPLIT-2'].attributed_worker_id === conf && company['DELIVERED-SPLIT-2'].total_amount === 220
        && company['DELIVERED-SPLIT-9'].attributed_worker_id === adm && company['DELIVERED-SPLIT-9'].total_amount === 990
        && second.deliveredConf004 === 2 && second.deliveredAdm001 === 2 && second.unknownDate === 1
        && second.changedOrders === 0 && second.changedCompanyShipments === 0,
      JSON.stringify({ first, second, rows, company }));
    d.close(); }
  // تصحيح الـ85: 85 مسلمة لـCONF-004 والباقي والجديدة لـADM-001
  { const { openDb } = await import('../src/db.js');
    const { fixDeliveredAttribution85, workerEarnings } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'delivered-85.db'));
    const now = new Date().toISOString();
    const adm = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code) VALUES('miloud-85','ميلود','x','admin',1,?,'ADM-001')").run(now).lastInsertRowid);
    const conf = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('conf4-85','عامل أربعة','x','confirmation',1,?,'CONF-004','CONF-004')").run(now).lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
    const insS = d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)");
    const ids = [];
    for (let i = 0; i < 3; i++) { const id = Number(insO.run(`d85-before-${i}`,'منتج','زبون','0911',100+i,'مرفوعة لشركة التوصيل','2026-12-04',now,now,conf,conf,conf,'round-robin').lastInsertRowid); insS.run(id,`D85-B${i}`,'DTR','تم التسليم',now,now); ids.push(id); }
    for (let i = 0; i < 90; i++) { const day = `2026-12-${String(5 + Math.floor(i / 10)).padStart(2,'0')}`; const id = Number(insO.run(`d85-after-${i}`,'منتج','زبون','0912',200+i,'مرفوعة لشركة التوصيل',day,now,now,conf,conf,conf,'round-robin').lastInsertRowid); insS.run(id,`D85-A${i}`,'DTR','تم التسليم',now,now); ids.push(id); }
    try { d.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch {}
    d.prepare("INSERT INTO company_shipments(code,ref_number,status_code,status_name,delivered_or_returned_date,company_created_at,updated_at,total_amount,attributed_worker_id) VALUES(?,?,?,?,?,?,?,?,?)")
      .run('D85-UNLINKED','','DTR','تم التسليم','2026-12-20',now,now,990,conf);
    d.prepare("INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at) VALUES(?,'commission','delivered',5,'LYD',?)").run(conf, now);
    const first = fixDeliveredAttribution85(d);
    const second = fixDeliveredAttribution85(d);
    const confEarn = workerEarnings(d, conf);
    // مسلمة جديدة بعد التصحيح: العد لـADM-001 مباشرة ولا تُضاف إلى CONF-004
    const fresh = Number(insO.run('d85-fresh','منتج','زبون','0913',777,'مرفوعة لشركة التوصيل','2026-12-26',now,now,conf,conf,conf,'round-robin').lastInsertRowid);
    insS.run(fresh,'D85-FRESH','DTR','تم التسليم',now,now);
    const third = fixDeliveredAttribution85(d);
    const rows = d.prepare('SELECT id,status,total,assigned_to_id,worked_by_id,confirmed_by_id FROM orders').all();
    const freshRow = rows.find((o) => o.id === fresh);
    const company = d.prepare("SELECT attributed_worker_id,total_amount FROM company_shipments WHERE code='D85-UNLINKED'").get();
    check('85 مسلمة لـCONF-004 وباقي المسلمة والجديدة لـADM-001 بلا تغيير حالة أو مال',
      first.firstFix === true && first.totalDelivered === 94 && first.deliveredConf004 === 85 && first.deliveredAdm001 === 9
        && first.unlinkedCompanyAdm001 === 1
        && second.changedOrders === 0 && second.deliveredConf004 === 85 && second.deliveredAdm001 === 9
        && confEarn.stats.delivered === 0 && confEarn.due === 0
        && third.totalDelivered === 95 && third.deliveredConf004 === 85 && third.deliveredAdm001 === 10
        && freshRow.assigned_to_id === adm && freshRow.worked_by_id === adm && freshRow.confirmed_by_id === adm
        && freshRow.status === 'مرفوعة لشركة التوصيل' && freshRow.total === 777
        && rows.filter((o) => o.assigned_to_id === conf).length === 85
        && rows.filter((o) => o.assigned_to_id === adm).length === 9
        && rows.every((o) => o.status === 'مرفوعة لشركة التوصيل')
        && company.attributed_worker_id === adm && company.total_amount === 990,
      JSON.stringify({ first, second, third, confDelivered: confEarn.stats.delivered, freshRow, company }));
    // صورة ميلود الحية: نسخة أقدم/استعادة مسحت الـ85 إلى ADM-001 فظهرت
    // أرباح CONF-004 مستلمة 0؛ طلب الأرباح نفسه يعيد التصحيح قبل الحساب.
    d.prepare("UPDATE orders SET assigned_to_id=?,worked_by_id=?,confirmed_by_id=?,assignment_source='adm-001-delivered-20261226' WHERE assignment_source='delivered-85-conf-004-20261226'").run(adm, adm, adm);
    const healed = workerEarnings(d, conf);
    const healedRows = d.prepare('SELECT assigned_to_id FROM orders').all();
    check('أرباح CONF-004 صفر مستلمة ولو أعادت نسخة أقدم مسلمة سابقة إليها',
      healed.stats.delivered === 0 && healed.due === 0
        && healedRows.filter((o) => o.assigned_to_id === conf).length === 0
        && healedRows.filter((o) => o.assigned_to_id === adm).length === 94,
      JSON.stringify({ delivered: healed.stats.delivered, due: healed.due }));
    d.close(); }
  // صورة ميلود الحية بعد v250: CONF-004 Sara مؤكدة وطلبياتها ظاهرة
  // لكن مستلمة 0 وLYD 0 بعمولة 2، لأن المسلمة عند الشركة شحنات DTR
  // غير مرتبطة بطلبية محلية والقائمة المثبتة نقصت عن 85 ولم تُكمل.
  { const { openDb } = await import('../src/db.js');
    const { fixDeliveredAttribution85, workerEarnings, DELIVERED_85_KEY } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'delivered-85-unlinked.db'));
    const now = new Date().toISOString();
    const adm = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code) VALUES('miloud-85u','ميلود','x','admin',1,?,'ADM-001')").run(now).lastInsertRowid);
    const conf = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('sara-85u','Sara','x','confirmation',1,?,'CONF-004','CONF-004')").run(now).lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
    for (let i = 0; i < 10; i++)
      insO.run(`d85u-${i}`,'منتج','زبون','0911',100+i,'مؤكدة','2026-12-20',now,now,conf,conf,conf,'confirmed-from-20261205-conf-004');
    try { d.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch {}
    const insC = d.prepare("INSERT INTO company_shipments(code,ref_number,status_code,status_name,delivered_or_returned_date,company_created_at,updated_at,total_amount,attributed_worker_id) VALUES(?,?,?,?,?,?,?,?,?)");
    for (let i = 0; i < 90; i++)
      insC.run(`D85U-${i}`,'','DTR','تم التسليم',`2026-12-${String(5 + Math.floor(i / 10)).padStart(2,'0')}`,now,now,200+i,adm);
    d.prepare("INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at) VALUES(?,'commission','delivered',2,'LYD',?)").run(conf, now);
    // قائمة مثبتة ناقصة من تشغيل سابق كما في الحي: صفر معرفات.
    d.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run(DELIVERED_85_KEY,
      JSON.stringify({ frozenIds: [], limit: 85, totalDelivered: 0, deliveredConf004: 0, deliveredAdm001: 90, unlinkedCompanyAdm001: 90 }));
    const earn = workerEarnings(d, conf);
    const company = d.prepare("SELECT attributed_worker_id,total_amount,status_code FROM company_shipments WHERE status_code='DTR'").all();
    // مسلمة شركة جديدة بعد بلوغ 85: العد لـADM-001 ولا تزيد Sara.
    insC.run('D85U-FRESH','','DTR','تم التسليم','2026-12-26',now,now,777,conf);
    const after = fixDeliveredAttribution85(d);
    const earnAfter = workerEarnings(d, conf);
    const fresh = d.prepare("SELECT attributed_worker_id,total_amount FROM company_shipments WHERE code='D85U-FRESH'").get();
    check('أرباح Sara صفر مستلمة وصفر LYD وبياناتها فقط من اليوم ولو المسلمة شحنات شركة غير مرتبطة',
      earn.stats.delivered === 0 && earn.basisCount === 0 && earn.due === 0 && earn.stats.assigned === 0
        && company.filter((x) => x.attributed_worker_id === conf).length === 0
        && company.filter((x) => x.attributed_worker_id === adm).length === 90
        && after.deliveredConf004 === 85 && earnAfter.stats.delivered === 0 && earnAfter.due === 0
        && fresh.attributed_worker_id === adm && fresh.total_amount === 777,
      JSON.stringify({ earn: earn.stats, due: earn.due, after, earnAfter: earnAfter.stats, fresh }));
    d.close(); }
  // إعادة القسمة معزولة: مخصص/عام/منجزة/ملغاة/مخفية/مرفوعة/بلا نشط
  { const { openDb } = await import('../src/db.js');
    const { redistributeWorkerOrders, assignUnassignedOrders } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'redistribute.db'));
    const now = new Date().toISOString();
    const insU = d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,product_assignment_enabled,assigned_product) VALUES(?,?,?,'confirmation',1,?,?,?)");
    const sick = Number(insU.run('sick','عامل مريض','x',now,1,'منتج المريض').lastInsertRowid);
    const g1 = Number(insU.run('g1','عام أول','x',now,0,'').lastInsertRowid);
    const g2 = Number(insU.run('g2','عام ثان','x',now,0,'').lastInsertRowid);
    const otherDed = Number(insU.run('od','مخصص آخر','x',now,1,'منتج آخر').lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,hidden_from_table,assigned_to_id,worked_by_id,confirmed_by_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
    const mk = (key, product, status = '', hidden = 0, worked = null) =>
      Number(insO.run(key, product, 'زبون', '0911', 110, status, hidden, sick, worked, worked, now, now).lastInsertRowid);
    const oDed = mk('r-ded','منتج المريض','مؤكدة',0,sick);
    const oGen1 = mk('r-gen1','منتج عام');
    const oGen2 = mk('r-gen2','منتج عام','مؤجلة');
    const oCancel = mk('r-cancel','منتج عام','ملغاة');
    const oHidden = mk('r-hidden','منتج عام','',1);
    const oUploaded = mk('r-up','منتج عام','مرفوعة لشركة التوصيل');
    const oDelivered = mk('r-del','منتج عام','مؤكدة',0,sick);
    d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run(oDelivered,'R-DTR','DTR','تم التسليم',now,now);
    d.prepare('UPDATE users SET active=0 WHERE id=?').run(sick);
    const r1 = redistributeWorkerOrders(d, sick);
    const rows1 = Object.fromEntries(d.prepare('SELECT id,assigned_to_id,worked_by_id,confirmed_by_id,status FROM orders').all().map((o)=>[o.id,o]));
    const workableTo = [oDed,oGen1,oGen2].map((id)=>rows1[id].assigned_to_id);
    // بلا أي عامل نشط آخر: تبقى بلا إسناد، والتفعيل يلتقطها
    d.prepare('UPDATE users SET active=0 WHERE id IN (?,?,?)').run(g1,g2,otherDed);
    const oAlone = mk('r-alone','منتج عام');
    const r2 = redistributeWorkerOrders(d, sick);
    const aloneBefore = d.prepare('SELECT assigned_to_id FROM orders WHERE id=?').get(oAlone).assigned_to_id;
    d.prepare('UPDATE users SET active=1 WHERE id=?').run(g2);
    assignUnassignedOrders(d);
    const aloneAfter = d.prepare('SELECT assigned_to_id FROM orders WHERE id=?').get(oAlone).assigned_to_id;
    check('إعادة قسمة المعطّل: مخصصه وعامه للنشطين دوريًا، المنجزة والملغاة والمخفية والمرفوعة تبقى، وبلا نشط بلا إسناد حتى التفعيل',
      r1.total === 3 && r1.reassigned === 3 && r1.unassigned === 0
        && workableTo.every((id)=>[g1,g2].includes(id)) && new Set(workableTo).size === 2
        && rows1[oDed].worked_by_id === sick && rows1[oDed].confirmed_by_id === sick && rows1[oDed].status === 'مؤكدة'
        && [oCancel,oHidden,oUploaded,oDelivered].every((id)=>rows1[id].assigned_to_id === sick)
        && r2.unassigned === 1 && aloneBefore === null && aloneAfter === g2,
      JSON.stringify({ r1, workableTo, r2, aloneBefore, aloneAfter }));
    d.close(); }
  // ملف هاتف يتحدث: نفس الرقم منتجات مختلفة + توصيل وروتور
  const phoneRows = [distHeader,
    '25/12 - 12H : 01M,منتج هاتف أ,زبون هاتف,0913333333,طرابلس,طرابلس,1,,100,10,110,مؤكدة,,',
    '25/12 - 12H : 02M,منتج هاتف ب,زبون هاتف,913333333,طرابلس,طرابلس,1,,100,10,110,مؤكدة,,',
    '25/12 - 12H : 03M,منتج هاتف ج,زبون هاتف,+218913333333,طرابلس,طرابلس,1,,100,10,110,ملغاة,,'].join('\n');
  await call('/api/import/csv', { method: 'POST', cookie: adminW, body: { csv: phoneRows } });
  const bootPhone1 = await call('/api/bootstrap', { cookie: adminW });
  const phoneOrders = bootPhone1.data.orders.filter((o) => o.product.startsWith('منتج هاتف'));
  { const { DatabaseSync } = await import('node:sqlite');
    const d = new DatabaseSync(join(tmp, 'test.db'));
    const ins = d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)");
    ins.run(phoneOrders[0].id, 'PHONE-DTR', 'DTR', 'تم التسليم', new Date().toISOString(), new Date().toISOString());
    ins.run(phoneOrders[1].id, 'PHONE-RTRN', 'RTRN', 'مرتجع', new Date().toISOString(), new Date().toISOString());
    d.close(); }
  const bootPhone2 = await call('/api/bootstrap', { cookie: adminW });
  const profile = bootPhone2.data.orders.find((o) => o.product.startsWith('منتج هاتف'))?.phone_profile;
  const customersPhone = (await call('/api/crm/customers', { cookie: adminW })).data.customers
    .find((c) => c.phone === '0913333333');
  check('ملف لكل هاتف موحد الصيغة يتحدث: توصيل وروتور وملغاة ونسبة وتنبيه',
    phoneOrders.length === 3 && profile?.delivered === 1 && profile?.returned === 1
      && profile?.cancelled === 1 && profile?.rate === 50 && customersPhone?.total === 3
      && appJsFinal.includes('phone-profile-btn') && appJsFinal.includes('--phone-hue') && appJsFinal.includes('✓${delivered}') && appJsFinal.includes('×${returned}'),
    JSON.stringify(profile));
  const workSeg = appJsFinal.slice(appJsFinal.indexOf('function buildWorkOrders('), appJsFinal.indexOf('function ordersTable('));
  check('تاب الطلبيات بلا فيلتر وقت وبلا عدّادات: الفقاعات والفلاتر والأولوية',
    !workSeg.includes('work-period-bar') && !workSeg.includes('data-work-period') && !workSeg.includes('inWorkPeriod')
      && !workSeg.includes('dorvilo-work-counters') && workSeg.includes('dorvilo-work-bubbles')
      && workSeg.includes("st !== 'مرفوعة لشركة التوصيل' && st !== MANUAL_UPLOADED_STATUS")
      && workSeg.includes("base.length ? bubble('', L('الكل (كل الوقت)', 'All (all time)'), base.length")
      && workSeg.includes('id="work-product"') && workSeg.includes('id="work-region"')
      && workSeg.includes('id="work-search"') && workSeg.includes('priority(a) - priority(b)'));
  check('شكل الطلبيات نفسه لكل منتج وفتح إحصائياته سلس بلا استعادة سكرول قديم',
    appJsFinal.includes('buildWorkOrders(state.product, adminEn)')
      && appJsFinal.includes('bindWorkOrders(state.product, adminEn)')
      && appJsFinal.includes("navigate('product', e.target.value)")
      && appJsFinal.includes('function renderRouteChange(changed)')
      && appJsFinal.includes('uiPreserveSuspended++')
      && appJsFinal.includes("behavior: 'instant'")
      && !appJsFinal.includes('const navSnap')
      && appJsFinal.includes('refreshSection')
      && droviaStylesCss.includes('.drovia-product .dorvilo-work-orders'));
  check('انحدار: التحديد والإجراءات محصورة في الظاهر وتمسح عند تغيير الفلاتر',
    appJsFinal.includes('function visibleSelectedIds()')
      && appJsFinal.includes('function pruneSelectedToOrders(orders)')
      && appJsFinal.includes('const selectedIds = pruneSelectedToOrders(orders);')
      && (appJsFinal.match(/state\.selected = new Set\(\);/g) || []).length >= 6
      && appJsFinal.includes("state.selected = new Set();\n    state.workStatus")
      && appJsFinal.includes("state.selected = new Set();\n    if (scopedProduct)")
      && appJsFinal.includes('state.selected = new Set(); state.workRegion')
      && appJsFinal.includes('state.selected = new Set(); state.workSearch')
      && appJsFinal.includes("document.querySelectorAll('.quick-status')")
      && appJsFinal.includes('const ids = visibleSelectedIds();')
      && !appJsFinal.includes('const ids = [...state.selected];')
      && !appJsFinal.includes('openShipModal([...state.selected])')
      && appJsFinal.includes('openShipModal(ids)')
      && appJsFinal.includes("api('/api/orders/bulk-hide'")
      && appJsFinal.includes("fetch('/api/export/csv'")
      && droviaStylesCss.includes('#sidebar #nav{scrollbar-width:none;-ms-overflow-style:none}')
      && droviaStylesCss.includes('#sidebar #nav::-webkit-scrollbar{display:none;width:0;height:0}'));
  check('صف عدّادات الطلبيات محذوف نهائيًا من الواجهة والهيكل',
    !appJsFinal.includes('dorvilo-work-counters') && !appJsFinal.includes('كل المتاحة للعمل')
      && !appJsFinal.includes('واردة اليوم') && !appJsFinal.includes('بانتظار الاتصال')
      && !droviaStylesCss.includes('dorvilo-work-counter') && !droviaStylesCss.includes('skl-counter'));
  const workTableSeg = appJsFinal.slice(appJsFinal.indexOf('function ordersTable('), appJsFinal.indexOf('function bindTable()'));
  check('الطلبيات: حالات مرة واحدة فوق الجدول كله وبلا شريط فوق كل طلبية أو عدد فوق الجدول',
    workTableSeg.includes('id="order-status-bar"') && workTableSeg.includes('order-status-chip quick-status')
      && !workTableSeg.includes('work-current-status') && workTableSeg.includes('هيستوري الطلبية كاملًا')
      && !workTableSeg.includes('work-status-strip') && !workTableSeg.includes('work-status-row')
      && !workTableSeg.includes('firstWorkOrderId') && !workTableSeg.includes('من أصل')
      && workTableSeg.includes('phoneCopyHtml(o.phone)') && workTableSeg.includes('trackingCopyHtml(ship.code')
      && !workTableSeg.includes('work-phone-link') && !workTableSeg.includes('href="tel:')
      && appJsFinal.includes("data-copy-kind") && appJsFinal.includes('تم نسخ رقم الهاتف') && appJsFinal.includes('تم نسخ رقم التتبع')
      && appJsFinal.includes('trackingCopyHtml(x.code)') && appJsFinal.includes('class="track-btn"') && droviaStylesCss.includes('.track-btn{') && appJsFinal.includes('phoneCopyHtml(x.recipient_mobile)')
      && workTableSeg.includes("workQueue ? '' : `<td>${canConfirm() ? `<select class=\"status-sel${")
      && !workTableSeg.includes('copy-phone') && !workTableSeg.includes('dorvilo-call-actions')
      && !workTableSeg.includes('personCode(w)') && !workTableSeg.includes('>اتصال</a>')
      && !workTableSeg.includes('نسخ الرقم') && !appJsFinal.includes('مؤكدة بالفلتر')
      && appJsFinal.includes('updateSelectionUI') && appJsFinal.includes('bulk-status')
      && droviaStylesCss.includes('.dorvilo-work-table-card .dorvilo-sel-box{width:16px;height:16px;min-width:16px;min-height:16px')
      && !workTableSeg.includes('dorvilo-sel-date')
      && droviaStylesCss.includes('.order-status-bar{position:static')
      && droviaStylesCss.includes('.order-status-chip{appearance:none')
      && droviaStylesCss.includes('.order-status-actions{display:grid')
      && droviaStylesCss.includes('visibility:hidden;opacity:0'));
  check('بلا استيراد وفلاتر وبلا كلمة محددة وتصدير الطلبيات في الشريط بدل حذف المحددة',
    !workTableSeg.includes('orders-toolbar-actions') && !workTableSeg.includes('orders-import-btn')
      && !workTableSeg.includes('orders-export-btn') && !workTableSeg.includes('orders-filter-btn')
      && !workTableSeg.includes('selected-chip') && !workTableSeg.includes('order-status-context')
      && !appJsFinal.includes('اختر واحدة للحالة') && !appJsFinal.includes('openFilterModal')
      && workTableSeg.indexOf('id="order-status-bar"') < workTableSeg.indexOf('class="table-scroll orders-scroll"')
      && workTableSeg.includes('bulk-ship-btn') && workTableSeg.includes('export-selected-btn') && workTableSeg.includes('تصدير الطلبيات') && workTableSeg.slice(workTableSeg.indexOf('const orderStatusBar'), workTableSeg.indexOf('const callsCell')).includes("isAdmin() ? `<button type=\"button\" class=\"order-status-chip final-delete-chip bulk-inline-btn bulk-delete-btn\"") && workTableSeg.includes("L('حذف نهائي', 'Permanent delete')") && appJsFinal.includes("fetch('/api/export/csv'") && appJsFinal.includes('orders-selected.csv')
      && workTableSeg.includes('virtual-delete-chip hide-btn')
      && appJsFinal.includes("api('/api/orders/bulk-status'")
      && appJsFinal.includes('btn.disabled = !ids.length || !canConfirm()')
      && !appJsFinal.includes('إخفاء المحددة من الجدول') && !appJsFinal.includes('bulk-hide-btn')
      && droviaStylesCss.includes('.order-status-actions{display:grid')
      && droviaStylesCss.includes('width:min(58%,980px)')
      && droviaStylesCss.includes('.dorvilo-work-table th,.dorvilo-work-table td{text-align:center')
      && droviaStylesCss.includes('.dorvilo-work-table .wc-phone{width:104px}')
      && workTableSeg.includes("L('الفرعية', 'Sub-region')")
      && workTableSeg.includes('work-qty-line') && !workTableSeg.includes('riskChip') && !workTableSeg.includes('crm-risk-chip') && workTableSeg.includes('phone-profile-btn'));
  check('حبوب الحالات بلا تداخل أو قص والكمية والهيستوري في center جدولًا وبطاقة',
    droviaStylesCss.includes('.order-status-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,128px),1fr))')
      && droviaStylesCss.includes('.order-status-chip{display:grid;place-items:center;width:100%;height:100%;min-width:0;max-width:100%')
      && droviaStylesCss.includes('white-space:normal;overflow-wrap:anywhere;word-break:normal')
      && droviaStylesCss.includes('@media(max-width:380px){.order-status-actions{grid-template-columns:repeat(2,minmax(0,1fr))}}')
      && workTableSeg.includes('class="work-qty-head"') && workTableSeg.includes('class="work-qty-wrap"')
      && workTableSeg.includes('class="work-actions-cell"') && workTableSeg.includes('class="work-card-foot"')
      && droviaStylesCss.includes('.work-qty-wrap{display:grid;place-items:center;width:100%;height:100%')
      && droviaStylesCss.includes('.dorvilo-work-table td.work-actions-cell .work-row-actions{display:flex;width:100%;height:100%')
      && droviaStylesCss.includes('align-items:center;justify-content:center;align-content:center')
      && droviaStylesCss.includes('.work-order-card .work-qty-line{width:100%;text-align:center}'));
  check('سكرول الجدول وحده مختفي الشريط والأسهم تمرّره وحذف افتراضي في حالات الأعلى واتصالات بعد السعر',
    droviaStylesCss.includes('body{overflow-x:clip}')
      && droviaStylesCss.includes('.orders-table-card{margin-inline:0;max-width:100%;min-width:0}')
      && droviaStylesCss.includes('.orders-scroll::-webkit-scrollbar{display:none')
      && droviaStylesCss.includes('scrollbar-width:none;-ms-overflow-style:none')
      && appJsFinal.includes('ordersArrowScroll') && appJsFinal.includes("e.key === 'ArrowRight' ? 260 : -260")
      && workTableSeg.includes('virtual-delete-chip hide-btn')
      && workTableSeg.indexOf('virtual-delete-chip') < workTableSeg.indexOf('bulk-ship-btn')
      && !workTableSeg.includes('work-current-status')
      && workTableSeg.includes("<th scope=\"col\">${L('اتصالات', 'Calls')}</th>")
      && workTableSeg.indexOf('wc-price') < workTableSeg.indexOf('wc-calls')
      && workTableSeg.indexOf('wc-calls') < workTableSeg.indexOf('wc-local')
      && workTableSeg.includes('work-calls-cell')
      && workTableSeg.includes('wc-calls') && droviaStylesCss.includes('.dorvilo-work-table{min-width:1196px}'));
  check('تغيير الحالة بلا سكرول: تثبيت سطر مجاور وإلغاء تحديد الطلبية بعد نجاح قاعدة البيانات وتوست أعلى اليسار',
    appJsFinal.includes('const statusAnchorFor = (id, el)')
      && appJsFinal.includes('if (statusChange) state.selected.delete(id);')
      && appJsFinal.includes('تم تحديث حالة الطلبية #${id} في قاعدة البيانات')
      && appJsFinal.includes('opts.anchor.find(opts.anchor.anchorId)')
      && appJsFinal.includes('function captureUiState()') && appJsFinal.includes('function preserveUi(')
      && droviaStylesCss.includes('#toast-root{position:fixed;top:20px;left:20px')
      && droviaStylesCss.includes('#toast-root{left:12px;right:auto'));
  check('هيستوري الطلبية البسيط مثل البحث وهيكل المسار وتسريع bootstrap في الواجهة والخادم',
    appJsFinal.includes('return openSearchOrderDetail(id, opener);')
      && appJsFinal.includes('search-detail-fields')
      && appJsFinal.includes('history-timeline search-detail-timeline')
      && !appJsFinal.includes('كل ما مرت به في قاعدة البيانات')
      && !appJsFinal.includes('السحبات المالية المرتبطة')
      && appJsFinal.includes('bootstrapDataReady')
      && appJsFinal.includes("apiRetry('/api/bootstrap')")
      && droviaStylesCss.includes('.order-history-drawer{')
      && droviaStylesCss.includes('.loading-bar{') && !droviaStylesCss.includes('button.loading::after'));
  const bootPerf = await call('/api/bootstrap', { cookie: adminW });
  const perfOrder = bootPerf.data.orders[0];
  const perfEvents = perfOrder ? await call(`/api/orders/${perfOrder.id}/events`, { cookie: adminW }) : null;
  const perfPhone = perfOrder ? await call(`/api/orders/${perfOrder.id}/phone-profile`, { cookie: adminW }) : null;
  check('bootstrap خفيف وهيستوري/ملف هاتف عند الطلب بلا raw أو sheet_data',
    bootPerf.status === 200
      && bootPerf.data.orders.every((o) => !('sheet_data' in o) && !('dedupe_key' in o)
        && (!o.phone_profile || !('orders' in o.phone_profile)))
      && bootPerf.data.shipments.every((x) => !('raw_json' in x))
      && bootPerf.data.companyShipments.every((x) => !('raw_json' in x)
        && !('detail_raw_json' in x) && !('history_raw_json' in x))
      && perfEvents?.status === 200 && Array.isArray(perfEvents.data.events)
      && Array.isArray(perfEvents.data.audit) && Array.isArray(perfEvents.data.tasks)
      && Array.isArray(perfEvents.data.companyHistory)
      && Array.isArray(perfEvents.data.payoutShipments)
      && perfPhone?.status === 200 && !!perfPhone.data.profile);
  check('واجهة العمال: منتج مخصص ومفاهمة وتفاصيل وأرباحي',
    appJsFinal.includes('prod-toggle') && appJsFinal.includes('prod-dropdown') && appJsFinal.includes('prod-check') && appJsFinal.includes('salary-mode') && appJsFinal.includes('comp-salary-amount-field') && appJsFinal.includes('مبلغ الراتب') && appJsFinal.includes('Coming Soon') && appJsFinal.includes('earnings-coming-soon') && !appJsFinal.includes('/api/workers/me/earnings') && !appJsFinal.includes('راتبك الشهري الثابت') && droviaStylesCss.includes('.earnings-counters .is-dumb{pointer-events:none') && droviaStylesCss.includes('.commission-earnings-amount{font-size:44px;font-weight:900;color:#B23A08') && droviaStylesCss.includes('body.dorvilo-admin .salary-earnings-head h3,body.dark.dorvilo-admin .salary-earnings-head h3{margin:2px 0 0;font-size:22px;line-height:1.3;color:#FFFFFF') && !appJsFinal.includes('worker-reset') && droviaStylesCss.includes('.member-work-grid.salary-mode .comp-currency-field{grid-column:1/-1}')
      && appJsFinal.includes('comp-save') && appJsFinal.includes('worker-details')
      && appJsFinal.includes("label: 'أرباحي'") && appJsFinal.includes('renderEarnings') && !appJsFinal.includes('أرباح المستلمة:') && !appJsFinal.includes('المستحق المعروض كبيرًا') && !appJsFinal.includes('أرباحك') && !appJsFinal.includes('اكتب اسم المنتج كما هو في الشيت') && appJsFinal.includes('page-title-icon') && droviaStylesCss.includes('.drovia-current-page h1{font-size:26px') && droviaStylesCss.includes('.member-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))')
      && droviaStylesCss.includes('.nav-dropdown { margin: 0; }') && droviaStylesCss.includes('.nav-dropdown summary { display:flex; align-items:center; gap:10px; width:100%; box-sizing:border-box; color:#E5E7EB; padding:10px 12px;') && !appJsFinal.includes('<option value="shipping">') && !appJsFinal.includes('<option value="viewer">'));

  // حزمة CRM: حالات حرفية، إعادة اتصال، ثقة، بحث، تدقيق، أتمتة، فروقات
  const crmBoot = await call('/api/bootstrap', { cookie: adminW });
  check('حزمة CRM في bootstrap: تنبيهات وإعادة اتصال وفروقات للمدير',
    crmBoot.status === 200 && Array.isArray(crmBoot.data.notifications)
      && Array.isArray(crmBoot.data.callbacksDue) && Array.isArray(crmBoot.data.financeDiscrepancies)
      && crmBoot.data.orders.every((o) => o.crm_risk && 'trustScore' in o.crm_risk
        && 'deliveryProbability' in o.crm_risk && 'returnProbability' in o.crm_risk));
  check('الحالات والفلاتر حرفية في الواجهة مع البحث وبلا تاب تدقيق',
    ['الكل','مؤكدة','خارج التغطية','مؤجلة','مرفوعة لشركة التوصيل','مغلق','ملغاة','لم يتم الرد','مكرر','مزال يتشاور','تحويل','خارج الخدمة','بدون حالة']
      .every((st) => appJsFinal.includes(st))
      && appJsFinal.includes("label: 'البحث'") && !appJsFinal.includes("label: 'سجل التدقيق'")
      && appJsFinal.includes('renderSearch') && !appJsFinal.includes('renderCrmAudit')
      && !appJsFinal.includes('نسخ قاعدة البيانات والاسترجاع') && appJsFinal.includes('automation-switch')
      && appJsFinal.includes('اختيار متعدد') && appJsFinal.includes('سقف يومي')
      && appJsFinal.includes('--phone-hue')
      && appJsFinal.includes('syncWorkerProductsFromCatalog') && appJsFinal.includes('workerProducts.map'));
  const membersProducts = await call('/api/users', { cookie: adminW });
  const catalogNames = (crmBoot.data.productCatalog || []).map((pr) => pr.sheet_name).filter(Boolean);
  check('قائمة منتجات خانة العامل هي قائمة تاب المنتجات حرفيًا',
    membersProducts.status === 200
      && JSON.stringify(membersProducts.data.products) === JSON.stringify(catalogNames),
    `users=${JSON.stringify(membersProducts.data.products)} catalog=${JSON.stringify(catalogNames)}`);
  // قاعدة ميلود الأخيرة: Sara CONF-004 صفر مستلمة والعد من اليوم
  { const { openDb } = await import('../src/db.js');
    const { zeroConf004DeliveredBeforeToday, workerEarnings } = await import('../src/workers.js');
    const d = openDb(join(tmp, 'conf004-zero-today.db'));
    const now = new Date().toISOString();
    const adm = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code) VALUES('miloud-zero','ميلود','x','admin',1,?,'ADM-001')").run(now).lastInsertRowid);
    const conf = Number(d.prepare("INSERT INTO users(username,full_name,password_hash,role,active,created_at,person_code,worker_code) VALUES('sara-zero','Sara','x','confirmation',1,?,'CONF-004','CONF-004')").run(now).lastInsertRowid);
    const insO = d.prepare("INSERT INTO orders(dedupe_key,product,customer_name,phone,total,status,day,created_at,updated_at,assigned_to_id,worked_by_id,confirmed_by_id,assignment_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
    const insS = d.prepare("INSERT INTO shipments(order_id,code,status_code,status_name,created_at,updated_at) VALUES(?,?,?,?,?,?)");
    const old1 = Number(insO.run('zero-old-1','منتج','زبون','0911',110,'مرفوعة لشركة التوصيل','2026-12-20',now,now,conf,conf,conf,'delivered-85-conf-004-20261226').lastInsertRowid);
    const old2 = Number(insO.run('zero-old-2','منتج','زبون','0912',220,'مؤكدة','2026-12-25',now,now,conf,conf,conf,'round-robin').lastInsertRowid);
    insS.run(old1,'ZERO-1','DTR','تم التسليم',now,now);
    try { d.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch {}
    const insC = d.prepare("INSERT INTO company_shipments(code,ref_number,status_code,status_name,delivered_or_returned_date,company_created_at,updated_at,total_amount,attributed_worker_id) VALUES(?,?,?,?,?,?,?,?,?)");
    insC.run('ZERO-1',`ORD-${old1}`,'DTR','تم التسليم','2026-12-21',now,now,110,conf);
    insC.run('ZERO-9','','DTR','تم التسليم','2026-12-21',now,now,990,conf);
    d.prepare("INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at) VALUES(?,'commission','delivered',2,'LYD',?)").run(conf, now);
    const first = zeroConf004DeliveredBeforeToday(d);
    const earn0 = workerEarnings(d, conf);
    const rows0 = d.prepare('SELECT id,status,total,assigned_to_id,worked_by_id,confirmed_by_id FROM orders ORDER BY id').all();
    const company0 = d.prepare('SELECT code,total_amount,attributed_worker_id FROM company_shipments ORDER BY code').all();
    // مسلمة جديدة من اليوم منسوبة إليها: يبدأ عدّها ولا تُحذف.
    const fresh = Number(insO.run('zero-fresh','منتج','زبون','0913',330,'مرفوعة لشركة التوصيل','2026-12-26',now,now,conf,conf,conf,'round-robin').lastInsertRowid);
    insS.run(fresh,'ZERO-FRESH','DTR','تم التسليم',now,now);
    insC.run('ZERO-FRESH',`ORD-${fresh}`,'DTR','تم التسليم','2026-12-26',now,now,330,conf);
    const second = zeroConf004DeliveredBeforeToday(d);
    const earn1 = workerEarnings(d, conf);
    const freshRow = d.prepare('SELECT status,total,assigned_to_id,worked_by_id,confirmed_by_id FROM orders WHERE id=?').get(fresh);
    check('Sara CONF-004 صفر مستلمة سابقة والعد من اليوم وبياناتها فقط من اليوم بلا تغيير حالة أو مال',
      first.strippedOrders === 1 && first.strippedCompanyShipments === 2 && first.deliveredFromToday === 0
        && earn0.stats.delivered === 0 && earn0.stats.assigned === 0 && earn0.stats.confirmed === 0 && earn0.due === 0
        && rows0[0].assigned_to_id === adm && rows0[0].worked_by_id === adm && rows0[0].confirmed_by_id === adm
        && rows0[0].status === 'مرفوعة لشركة التوصيل' && rows0[0].total === 110
        && rows0[1].assigned_to_id === conf && rows0[1].total === 220
        && company0.every((x) => x.attributed_worker_id === adm)
        && second.strippedOrders === 0 && second.strippedCompanyShipments === 0 && second.deliveredFromToday === 1
        && earn1.stats.delivered === 1 && earn1.stats.assigned === 1 && earn1.due === 2
        && freshRow.assigned_to_id === conf && freshRow.status === 'مرفوعة لشركة التوصيل' && freshRow.total === 330,
      JSON.stringify({ first, second, earn0: earn0.stats, earn1: earn1.stats, rows0, company0, freshRow }));
    d.close(); }
  const crmSearch = await call('/api/crm/search?q=' + encodeURIComponent(crmBoot.data.orders[0]?.phone || '09'), { cookie: adminW });
  check('بحث CRM بالهاتف/أي بيانات يعيد طلبية وتاريخها قابل للفتح',
    crmSearch.status === 200 && Array.isArray(crmSearch.data.orders) && Array.isArray(crmSearch.data.companyShipments));
  const searchPhone09 = await call('/api/crm/search?q=' + encodeURIComponent('+218' + String(crmBoot.data.orders[0]?.phone || '').replace(/\D/g, '').replace(/^218/, '').replace(/^0+/, '')), { cookie: adminW });
  check('البحث في التاب والطلبيات والتتبع يعمل بالهاتف 09 والعربية وكود التتبع',
    searchPhone09.status === 200 && searchPhone09.data.orders.length > 0
      && appJsFinal.includes('const searchHit') && appJsFinal.includes('searchHit(state.workSearch')
      && appJsFinal.includes('const displayPhone') && appJsFinal.includes('phoneCopyHtml(x.recipient_mobile)') && appJsFinal.includes('phoneCopyHtml(o.phone)') && appJsFinal.includes('displayPhone(value)')
      && appJsFinal.includes('searchHit(cSearch') && (appJsFinal.match(/id="company-search"/g) || []).length >= 2
      && appJsFinal.includes("requestSubmit()"),
    `phone09=${searchPhone09.status}/${searchPhone09.data.orders?.length} phone=${crmBoot.data.orders[0]?.phone}`);
  const landingRootRes = await fetch(BASE + '/');
  const landingRoot = { status: landingRootRes.status, data: await landingRootRes.text() };
  const landingLoginRes = await fetch(BASE + '/login');
  const landingLogin = { status: landingLoginRes.status, data: await landingLoginRes.text() };
  const landingPricingRes = await fetch(BASE + '/pricing');
  const landingPricing = { status: landingPricingRes.status, data: await landingPricingRes.text() };
  const landingOverviewRes = await fetch(BASE + '/overview', { redirect: 'manual' });
  const landingOverview = { status: landingOverviewRes.status, data: await landingOverviewRes.text() };
  check('رابط root صفحة هبوط KORVEX وتسجيل الدخول يدخل المنصة أو يطلب معلومات الدخول',
    landingRoot.status === 200 && String(landingRoot.data).includes('KORVEX') && String(landingRoot.data).includes('href="/login"') && !String(landingRoot.data).includes('class="topbar"') && String(landingLogin.data).includes('html[data-route="login"] #boot{display:none}') && String(landingLogin.data).includes('/boot-skeleton.js?v=373') && String(landingLogin.data).includes('/login-early.js?v=373') && !String(landingRoot.data).includes('href="/overview"')
      && landingLogin.status === 200 && String(landingLogin.data).includes('الدخول كعامل') && String(landingLogin.data).includes('الدخول كصاحب بزنس')
      && appJsFinal.includes("location.pathname === '/login'")
      && String(landingRoot.data).includes('تسجيل الدخول') && String(landingRoot.data).includes('class="site-strip"')
      && String(landingRoot.data).indexOf('تسجيل الدخول') < String(landingRoot.data).indexOf('>التسجيل</a>')
      && String(landingRoot.data).includes('href="/pricing"') && String(landingRoot.data).includes('id="services"')
      && landingPricing.status === 200 && String(landingPricing.data).includes('باقات مرنة')
      && String(landingPricing.data).includes('المقارنة الكاملة') && String(landingPricing.data).includes('الأسئلة الشائعة')
      && String(landingPricing.data).includes('تسجيل الدخول') && String(landingPricing.data).includes('>التسجيل</a>')
      && !String(landingPricing.data).includes('CodPilot') && !String(landingPricing.data).includes('CODPILOT')
      && String(landingRoot.data).includes('id="how"') && !String(landingRoot.data).includes('E-COM DELIVERY')
      && String(landingRoot.data).includes('طلبياتك، من الزبون الى التأكيد الى التوصيل إلى&nbsp;<span class="accent">بزنس واضح يعمل بالأرقام</span>')
      && String(landingRoot.data).includes('منصة تسيير الطلبيات متخصصة في مساعدتك على تسيير عملية التأكيد والتوصيل والحسابات بأكبر دقة، من دخول الطلب إلى شحنه وتسليمه، في بيئة سهلة وواضحة للإدارة والعمال.')
      && (String(landingRoot.data).match(/class="eyebrow eyebrow-lg"/g) || []).length === 4
      && String(landingRoot.data).includes('.eyebrow-lg{font-size:17px;letter-spacing:0}')
      && String(landingRoot.data).includes('من دخول الطلب إلى التسليم الكامل، كورفاكس يجمع التأكيد والتوصيل والحسابات في مكان واحد.')
      && !String(landingRoot.data).includes('<b>معاملات مالية</b><p>كل سحب بطروده المسلمة والمرتجعة وتفاصيله كاملة.</p>')
      && String(landingRoot.data).includes('أدر مشروعك من دخول الطلب<br>إلى&nbsp;<span class="accent">تسليمه للزبون</span>')
      && String(landingRoot.data).includes('للتواصل عبر الواتساب فقط عبر الرقم <bdi dir="ltr">+213777651022</bdi>، المقر: الجزائر')
      && String(landingRoot.data).includes('href="https://wa.me/213777651022"')
      && String(landingRoot.data).includes('class="contact-ic"') && String(landingRoot.data).includes('.contact-card{position:relative;overflow:hidden')
      && !String(landingRoot.data).includes('MILOUD 26 44 · AÏN DEFLA — KHEMIS MILIANA')
      && String(landingRoot.data).includes('KORVEX — CRM التأكيد والتوصيل والحسابات · © 2025 - 2026')
      && landingOverview.status === 302 && landingOverviewRes.headers.get('location') === '/login'
      && String(landingLogin.data).includes('id="auth-form"')
      && String(landingLogin.data).includes('/login-early.js?v=373') && String(landingLogin.data).includes('.auth-roles{display:grid')
      && appJsFinal.includes('window.__korvexAppReady = true') && appJsFinal.includes('let lastSourcesSyncAt = Date.now()')
      && String(landingLogin.data).includes('data-auth-role="worker"') && String(landingLogin.data).includes('الدخول كعامل')
      && String(landingLogin.data).includes('data-auth-role="owner"') && String(landingLogin.data).includes('الدخول كصاحب بزنس')
      && String(landingLogin.data).indexOf('الدخول كعامل') < String(landingLogin.data).indexOf('الدخول كصاحب بزنس')
      && appJsFinal.includes("classList.toggle('dorvilo-admin', !!state.user)")
      && !appJsFinal.includes('worker-view')
      && !droviaStylesCss.includes('body.worker-view')
      && droviaStylesCss.includes('body.dorvilo-admin .card'),
    `root=${landingRoot.status} overview=${landingOverview.status}`);
  const signupPageRes = await fetch(BASE + '/signup');
  const signupPage = { status: signupPageRes.status, data: await signupPageRes.text() };
  const usernameCheckFree = await call('/api/signup/username-check?username=signup-owner-1');
  const usernameCheckReserved = await call('/api/signup/username-check?username=admin');
  const usernameCheckInvalid = await call('/api/signup/username-check?username=' + encodeURIComponent('AB!'));
  const signupRes = await call('/api/signup', { method: 'POST', body: { fullName: 'صاحب بزنس جديد', phone: '+213700000001', username: 'signup-owner-1', password: 'owner-pass-1' } });
  const usernameCheckTaken = await call('/api/signup/username-check?username=SIGNUP-OWNER-1');
  check('اسم المستخدم يُتحقق منه لحظيًا أثناء الكتابة في signup: متاح ومأخوذ وغير صالح',
    String(signupPage.data).includes('id="username-status"')
      && String(signupPage.data).includes('/signup.js?v=373')
      && readFileSync(join(ROOT, 'frontend-src/signup.js'), 'utf8').includes("usernameInput.addEventListener('input'")
      && readFileSync(join(ROOT, 'frontend-src/signup.js'), 'utf8').includes('/api/signup/username-check?username=')
      && readFileSync(join(ROOT, 'frontend-src/signup.js'), 'utf8').includes('اسم المستخدم متاح')
      && usernameCheckFree.status === 200 && usernameCheckFree.data.status === 'available' && usernameCheckFree.data.available === true
      && usernameCheckFree.data.personalUrl === 'https://signup-owner-1.cod-orders-platform.vercel.app/overview'
      && usernameCheckReserved.data.status === 'invalid' && usernameCheckReserved.data.available === false
      && usernameCheckInvalid.data.status === 'invalid' && usernameCheckInvalid.data.available === false
      && usernameCheckTaken.status === 200 && usernameCheckTaken.data.status === 'taken' && usernameCheckTaken.data.available === false,
    `free=${usernameCheckFree.data.status} reserved=${usernameCheckReserved.data.status} invalid=${usernameCheckInvalid.data.status} taken=${usernameCheckTaken.data.status}`);
  const signupDup = await call('/api/signup', { method: 'POST', body: { fullName: 'آخر', phone: '0700000002', username: 'signup-owner-1', password: 'other-pass-2' } });
  const signupLogin = await call('/api/login', { method: 'POST', body: { username: 'signup-owner-1', password: 'owner-pass-1' } });
  check('صفحة signup بفورم KORVEX وتسجيل مباشر في قاعدة البيانات بلا تحقق ثم دخول فوري',
    signupPage.status === 200 && String(signupPage.data).includes('الاسم الكامل') && String(signupPage.data).includes('رقم الهاتف')
      && String(signupPage.data).includes('اسم المستخدم') && String(signupPage.data).includes('كلمة المرور')
      && String(landingRoot.data).includes('href="/signup"') && String(landingPricing.data).includes('href="/signup"')
      && signupRes.status === 201 && signupRes.data.user?.fullName === 'صاحب بزنس جديد'
      && signupRes.data.user?.phone === '+213700000001' && !('sessionToken' in signupRes.data) && !!signupRes.cookie
      && signupDup.status === 409 && signupLogin.status === 200,
    `page=${signupPage.status} signup=${signupRes.status} dup=${signupDup.status} login=${signupLogin.status}`);
  // انحدار test2026 (سُجل مرتين): نسخ Turso كان يُتخطى لأن إصدار
  // القاعدة الرئيسية لا يُرفع عند تعديل مساحة مستأجر، وفحص الاسم
  // كان يقرأ نسخة محلية قديمة بلا مزامنة فيقول «متاح» لمسجل فعلًا.
  const serverSourceDup = readFileSync(join(ROOT, 'server.js'), 'utf8');
  check('اسم المستخدم لا يتسجل مرتين: إصدار الرئيسية يُرفع قبل نسخ Turso وفحص الاسم يزامن الأحدث',
    serverSourceDup.includes('bumpDbVersion(mainDb);')
      && serverSourceDup.includes('await syncDbFromTurso(1000)')
      && serverSourceDup.includes("lower(owner_username) = ?")
      && signupDup.status === 409 && usernameCheckTaken.data.status === 'taken',
    `dup=${signupDup.status} taken=${usernameCheckTaken.data.status}`);
  const tenantBoot0 = await call('/api/bootstrap', { cookie: signupRes.cookie });
  const tenantCsv = 'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n2026-12-26,منتج مستخدم جديد,زبون جديد,0912345678,طرابلس,طرابلس,1,,100,10,110,';
  const tenantImport = await call('/api/import/csv', { method: 'POST', cookie: signupRes.cookie, body: { csv: tenantCsv } });
  const tenantBoot1 = await call('/api/bootstrap', { cookie: signupRes.cookie });
  const signup2 = await call('/api/signup', { method: 'POST', body: { fullName: 'صاحب ثان', phone: '0700000003', username: 'kara21', password: 'kara-pass-3' } });
  const tenant2Boot = await call('/api/bootstrap', { cookie: signup2.cookie });
  const mainBootAfterTenants = await call('/api/bootstrap', { cookie: adminW });
  const tenantWorkerCreate = await call('/api/users', { method: 'POST', cookie: signupRes.cookie, body: { fullName: 'عامل صاحب جديد', username: 'tenant-worker1', password: 'worker-pass-9', role: 'confirmation' } });
  const tenantWorkerLogin = await call('/api/login', { method: 'POST', body: { username: 'tenant-worker1', password: 'worker-pass-9' } });
  const wrongHost = await fetch(BASE + '/api/bootstrap', { headers: { cookie: signupRes.cookie, 'x-forwarded-host': 'kara21.cod-orders-platform.vercel.app' } });
  const personalPathPage = await fetch(BASE + '/signup-owner-1/overview', { headers: { Cookie: signupRes.cookie } });
  const personalPathHtml = await personalPathPage.text();
  const mainMembersPage = await fetch(BASE + '/admin/members', { headers: { Cookie: adminW } });
  const appJsServed = await (await fetch(BASE + '/app.js?v=373')).text();
  const appJsPersonal = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  check('app.js المخدوم مصغّر مشوّش بلا مصدر أصلي ولا تعليقات',
    appJsServed.length < appJsPersonal.length && !appJsServed.includes('function syncPersonalUrl()')
      && !appJsServed.includes('sourceMappingURL') && appJsServed.trim().split('\n').length <= 2,
    `served=${appJsServed.length} source=${appJsPersonal.length}`);
  const indexHtmlPersonal = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
  check('كل مستخدم جديد قاعدة فارغة مستقلة ورابطه بيوزرنايمه وعماله على رابطه ولا يرى بيانات غيره',
    tenantBoot0.data.orders.length === 0 && tenantBoot0.data.productCatalog.length === 0 && tenantBoot0.data.channels.length === 0
      && signupRes.data.user.personalUrl === 'https://signup-owner-1.cod-orders-platform.vercel.app/overview'
      && tenantImport.data.inserted === 1 && tenantBoot1.data.orders.length === 1
      && signup2.status === 201 && signup2.data.user.personalUrl === 'https://kara21.cod-orders-platform.vercel.app/overview'
      && tenant2Boot.data.orders.length === 0
      && !(mainBootAfterTenants.data.orders||[]).some((o) => o.product === 'منتج مستخدم جديد')
      && tenantWorkerCreate.status === 201 && tenantWorkerLogin.status === 200
      && tenantWorkerLogin.data.user.personalUrl === 'https://signup-owner-1.cod-orders-platform.vercel.app/overview'
      && signupRes.data.user.personalPath === '/signup-owner-1' && signupRes.data.user.personalUrlActive === false
      && signupLogin.data.user.personalPath === '/signup-owner-1'
      && tenantWorkerLogin.data.user.personalPath === '/signup-owner-1'
      && mainBootAfterTenants.data.user.personalPath === '/admin'
      && personalPathPage.status === 200 && personalPathHtml.includes('/app.js?v=373')
      && mainMembersPage.status === 200
      && readFileSync(join(ROOT, 'frontend-src/login-early.js'), 'utf8').includes("personalPath+(d.user&&d.user.role==='confirmation'?'/orders':'/overview')")
      && appJsPersonal.includes('function syncPersonalUrl()') && appJsPersonal.includes('personalPrefix() + base')
      && appJsPersonal.includes('if (!own || own === current) return true;')
      && wrongHost.status === 403,
    `boot0=${tenantBoot0.data.orders.length} import=${tenantImport.data.inserted} boot1=${tenantBoot1.data.orders.length} boot2=${tenant2Boot.data.orders.length} worker=${tenantWorkerLogin.status} host=${wrongHost.status} main=${mainBootAfterTenants.status}`);
  const subscriptionAdmin = await call('/api/subscription', { cookie: signupRes.cookie });
  const subscriptionWorker = await call('/api/subscription', { cookie: tenantWorkerLogin.cookie });
  const subscriptionsPage = await fetch(BASE + '/signup-owner-1/subscriptions', { headers: { Cookie: signupRes.cookie } });
  check('تاب الاشتراكات في لوحة التحكم للمدير فقط: الحالي والباقات بلا سعر مخترع',
    subscriptionAdmin.status === 200 && subscriptionAdmin.data.current.status === 'pending'
      && subscriptionAdmin.data.plans.length === 4
      && subscriptionAdmin.data.plans.map((p) => p.name).join(',') === 'الأساسية,النمو,الاحترافية,المؤسسات'
      && subscriptionWorker.status === 403
      && subscriptionsPage.status === 200
      && appJsPersonal.includes("view: 'subscriptions', icon: 'subscriptions', label: 'الاشتراكات'")
      && appJsPersonal.includes('async function renderSubscriptions()')
      && appJsPersonal.includes('اشتراكك الحالي'),
    `admin=${subscriptionAdmin.status} worker=${subscriptionWorker.status} page=${subscriptionsPage.status}`);
  check('خطأ login يظهر داخل النموذج ولا يغلق نافذة الدخول وبلا رسومات تحميل قبلها',
    appJsFinal.includes('صفحة مستقلة تظهر فورًا بلا رسومات تحميل اللوحة')
      && appJsFinal.includes('function showAuth(preserveForm = false)')
      && appJsFinal.includes("selectAuthRole(state.authRole, false)")
      && appJsFinal.includes('showAuth(true);')
      && appJsFinal.includes('errEl.textContent = err.message; errEl.hidden = false;')
      && !appJsFinal.includes('  } catch (err) {\n    showAuth();\n    errEl.textContent = err.message;'));
  const unknownTenantPage = await fetch(BASE + '/testuserxyz123/overview', { headers: { cookie: adminW } });
  const unknownTenantHtml = await unknownTenantPage.text();
  const unknownSinglePage = await fetch(BASE + '/this-page-does-not-exist-xyz123', { headers: { cookie: adminW } });
  const unknownSingleHtml = await unknownSinglePage.text();
  const wrongTenantPage = await fetch(BASE + '/kara21/overview', { headers: { cookie: signupRes.cookie } });
  const wrongTenantHtml = await wrongTenantPage.text();
  const tenantWorkerPage = await fetch(BASE + '/signup-owner-1/orders', { headers: { cookie: tenantWorkerLogin.cookie } });
  const tenantApiPage = await fetch(BASE + '/api/tenant-page?tenant=signup-owner-1&view=orders', { headers: { cookie: tenantWorkerLogin.cookie } });
  const tenantApiUnknown = await fetch(BASE + '/api/tenant-page?tenant=testuserxyz123', { headers: { cookie: adminW } });
  const apiNotFoundPage = await fetch(BASE + '/api/not-found');
  const vercelConfig = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
  const signupSource = String(signupPage.data) + readFileSync(join(ROOT, 'frontend-src/signup.js'), 'utf8');
  const indexSource = readFileSync(join(ROOT, 'public/index.html'), 'utf8') + readFileSync(join(ROOT, 'frontend-src/login-early.js'), 'utf8');
  check('رابط مخصص وهمي أو مسار مجهول 404 ورابط بزنس آخر 403 بلا تحويل صامت للوحة الجلسة',
    unknownTenantPage.status === 404 && unknownTenantHtml.includes('الرابط غير موجود')
      && unknownSinglePage.status === 404 && unknownSingleHtml.includes('الرابط غير موجود')
      && wrongTenantPage.status === 403 && wrongTenantHtml.includes('هذا الرابط لبزنس آخر')
      && tenantWorkerPage.status === 200 && tenantApiPage.status === 200
      && tenantApiUnknown.status === 404 && apiNotFoundPage.status === 404
      && vercelConfig.includes('/api/tenant-page?tenant=:tenant')
      && vercelConfig.includes('/api/not-found')
      && vercelConfig.includes('"source": "/:path((?!api/).*)"') && (vercelConfig.match(/:tenant\(\(\?!api\/\)/g)||[]).length===38 && !vercelConfig.includes(':tenant([A-Za-z0-9]') && !vercelConfig.includes('/?') && !vercelConfig.includes('|')
      && appJsPersonal.includes('هذا الرابط لبزنس آخر')
      && appJsPersonal.includes('if (!syncPersonalUrl()) return;'),
    `unknown=${unknownTenantPage.status} single=${unknownSinglePage.status} wrong=${wrongTenantPage.status} worker=${tenantWorkerPage.status}`);
  // محاكاة ترتيب rewrites في Vercel: أول قاعدة مطابقة تفوز، فلا يجوز
  // أن تلتقط قواعد الرابط المخصص /api/login (tenant=api) ولا أي API
  // ثاني مقطع منه اسم تاب، وإلا رجع الدخول «خطأ الخادم (404)» حيًا
  // في بطاقتي العامل وصاحب البزنس وكل الأدوار ومساحات العمل.
  const vercelRewrites = JSON.parse(vercelConfig).rewrites || [];
  const sourceToRegExp = (source) => {
    let re = '^'; let i = 0;
    while (i < source.length) {
      const c = source[i];
      if (c === ':') {
        let j = i + 1;
        while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j++;
        if (source[j] === '(') {
          let depth = 0; let k = j;
          for (; k < source.length; k++) {
            if (source[k] === '(') depth++;
            else if (source[k] === ')') { depth--; if (depth === 0) break; }
          }
          re += '(' + source.slice(j + 1, k) + ')'; i = k + 1;
        } else if (source[j] === '*') { re += '(.*)'; i = j + 1; }
        else if (source[j] === '+') { re += '(.+)'; i = j + 1; }
        else { re += '([^/]+)'; i = j; }
      } else if ('/.+?^${}()|[]\\'.includes(c)) { re += '\\' + c; i++; }
      else { re += c; i++; }
    }
    return new RegExp(re + '$', 'i');
  };
  const firstRewrite = (path) => vercelRewrites.find((r) => sourceToRegExp(r.source).test(path))?.destination;
  const apiPathsUnrewritten = ['/api/login', '/api/apps', '/api/channels', '/api/products', '/api/payouts', '/api/settings', '/api/product/123', '/api/me', '/api/bootstrap', '/api/signup', '/api/signup/username-check', '/api/orders/123', '/api/tenant-page', '/api/not-found']
    .every((p) => firstRewrite(p) === undefined);
  check('rewrites لا تبتلع /api/login وبقية API والرابط المخصص الصحيح يبقى يعمل',
    apiPathsUnrewritten
      && firstRewrite('/miloud26/overview') === '/api/tenant-page?tenant=:tenant&view=overview'
      && firstRewrite('/signup-owner-1/orders') === '/api/tenant-page?tenant=:tenant&view=orders'
      && firstRewrite('/api-foo/login') === '/api/tenant-page?tenant=:tenant&view=login'
      && firstRewrite('/testuserxyz123/overview') === '/api/tenant-page?tenant=:tenant&view=overview'
      && firstRewrite('/unknown/path') === '/api/not-found'
      && firstRewrite('/login') === '/api/app-page?view=login'
      && firstRewrite('/overview') === '/api/app-page?view=overview'
      && firstRewrite('/api/app-page') === undefined
      && firstRewrite('/pricing') === '/pricing.html',
    `login=${firstRewrite('/api/login')} tenant=${firstRewrite('/miloud26/overview')} unknown=${firstRewrite('/unknown/path')}`);
  check('اسم مستخدم بشرطات لا يُقفل عند تعذر الفحص اللحظي ومعاينة الرابط باتجاه LTR',
    usernameCheckFree.data.status === 'available'
      && signupSource.includes("result.data.status==='unknown'")
      && signupSource.includes("setUsernameStatus('unknown','تعذر التحقق الآن، سيتحقق النظام عند التسجيل')")
      && signupSource.includes("personalLink.dir='ltr'")
      && signupSource.includes("personalPathEl.dir='ltr'")
      && signupSource.includes("err.dataset.field===id")
      && signupSource.includes('input.is-unknown{border-color:#D7DEE5}')
      && signupSource.includes("usernameInput.classList.toggle('is-unknown',state==='unknown')"));
  check('دخول عربي بلا تحقق متصفح إنجليزي وتبديل البطاقة يمسح الخطأ والبيانات والعنوان يتغير',
    indexSource.includes('id="auth-form" class="auth-card" novalidate')
      && indexSource.includes("'أدخل اسم المستخدم'") && indexSource.includes("'أدخل كلمة المرور'")
      && indexSource.includes('clearAuthError()')
      && indexSource.includes("document.title=(role==='owner'?'الدخول كصاحب بزنس':'الدخول كعامل')+' — KORVEX'")
      && appJsPersonal.includes('function clearAuthError()')
      && appJsPersonal.includes("$('#auth-username').value = '';")
      && appJsPersonal.includes("document.title = `${state.authRole === 'owner' ? 'الدخول كصاحب بزنس' : 'الدخول كعامل'} — KORVEX`;")
      && !appJsPersonal.includes('⏳') && !droviaStylesCss.includes('⏳')
      && !appJsPersonal.includes("classList.add('loading')"));
  const passwordPromptBefore = await call('/api/me', { cookie: tenantWorkerLogin.cookie });
  const passwordPromptAck = await call('/api/account/password-prompt/ack', { method: 'POST', cookie: tenantWorkerLogin.cookie, body: {} });
  const passwordPromptAfter = await call('/api/me', { cookie: tenantWorkerLogin.cookie });
  check('نافذة غيّر كلمة المرور أول مرة فقط بعلامة خادم لكل عامل ومساحة عمل',
    passwordPromptBefore.data.user?.passwordMustChange === true
      && passwordPromptBefore.data.user?.passwordPromptSeen === false
      && passwordPromptAck.status === 200
      && passwordPromptAfter.data.user?.passwordPromptSeen === true
      && appJsPersonal.includes("api('/api/account/password-prompt/ack'")
      && !appJsPersonal.includes('pwChangePromptSeen:'),
    `before=${passwordPromptBefore.data.user?.passwordPromptSeen} ack=${passwordPromptAck.status} after=${passwordPromptAfter.data.user?.passwordPromptSeen}`);
  const crmAudit = await call('/api/crm/audit', { cookie: adminW });
  const crmAuto = await call('/api/crm/automation', { cookie: adminW });
  const crmFin = await call('/api/crm/finance-discrepancies', { cookie: adminW });
  check('بيانات تدقيق باقية في القاعدة وأتمتة قابلة للضبط وفروقات مالية للمدير فقط',
    crmAudit.status === 200 && Array.isArray(crmAudit.data.audit)
      && crmAuto.status === 200 && crmAuto.data.rules.length >= 7
      && crmAuto.data.rules.some((r) => r.key === 'no_answer_postpone')
      && crmAuto.data.rules.some((r) => r.key === 'stuck_shipment_task')
      && crmFin.status === 200 && Array.isArray(crmFin.data.discrepancies));
  const dbBackupsAdmin = await call('/api/admin/db-backups', { cookie: adminW });
  const dbBackupsWorkerCookie = (await call('/api/login', { method: 'POST', body: { username: 'worker1', password: 'worker-pass-1' } })).cookie;
  const dbBackupsWorker = await call('/api/admin/db-backups', { cookie: dbBackupsWorkerCookie });
  const dbRestoreNoConfirm = await call('/api/admin/db-backups/restore', { method: 'POST', cookie: adminW, body: { gen: 'x', mode: 'statuses' } });
  check('استرجاع قاعدة البيانات للمدير فقط وبلا تأكيد صريح لا يغيّر شيئًا',
    dbBackupsAdmin.status === 200 && Array.isArray(dbBackupsAdmin.data.generations)
      && [401, 403].includes(dbBackupsWorker.status) && [400, 502].includes(dbRestoreNoConfirm.status),
    `admin=${dbBackupsAdmin.status} worker=${dbBackupsWorker.status} restore=${dbRestoreNoConfirm.status} ${JSON.stringify(dbBackupsAdmin.data).slice(0,200)}`);
  const crmRun = await call('/api/crm/automation/run', { method: 'POST', cookie: adminW, body: {} });
  check('تشغيل الأتمتة يدويًا يعمل ويُسجل', crmRun.status === 200 && crmRun.data.result && typeof crmRun.data.result.count === 'number');
  const crmNotif = await call('/api/crm/notifications', { cookie: adminW });
  check('تنبيهات المنصة وحالة تلغرام بلا أسرار',
    crmNotif.status === 200 && Array.isArray(crmNotif.data.notifications)
      && typeof crmNotif.data.telegramConfigured === 'boolean'
      && !JSON.stringify(crmNotif.data).includes('TELEGRAM_BOT_TOKEN='));

  check('لقطتا ميلود: فترة أكبر وسط البوكس وناف بار ثابت وسايد بار سلس وحالات غير مثبتة وكارد منظم وتتبع كاردات وبحث بلا تنبيهات',
    droviaStylesCss.includes('.period-pill,.drovia-home .period-pill{display:grid;place-items:center;text-align:center;font-size:15px')
      && droviaStylesCss.includes('#dorvilo-bar{position:sticky;top:0')
      && droviaStylesCss.includes('@media(min-width:821px)')
      && droviaStylesCss.includes('min-height:99px')
      && droviaStylesCss.includes('.drovia-topbar{border-radius:var(--radius);box-shadow:var(--shadow-sm)}')
      && droviaStylesCss.includes('.settings-nav{top:111px}')
      && droviaStylesCss.includes('.drovia-period-card{position:static')
      && droviaStylesCss.includes('.order-status-bar{position:static')
      && droviaStylesCss.includes('#sidebar{transition:transform .34s')
      && droviaStylesCss.includes('.dorvilo-sel-all{flex-direction:row')
      && appJsFinal.includes('<span>تحديد الكل</span>')
      && appJsFinal.includes('work-ship-status') && appJsFinal.includes('ship-card')
      && droviaStylesCss.includes('.ship-table-scroll{display:none!important}')
      && droviaStylesCss.includes('.modal.payout-modal{width:min(1080px,100%)')
      && appJsFinal.includes('buildWorkOrders(state.product, adminEn)')
      && !appJsFinal.slice(appJsFinal.indexOf('async function renderSearch'), appJsFinal.indexOf('function searchResultsHtml')).includes('notificationListHtml')
      && appJsFinal.includes('const phoneView = isPhoneViewport()')
      && appJsFinal.includes('__dorviloBootstrap')
      && readFileSync(join(ROOT, 'frontend-src/bootstrap-early.js'), 'utf8').includes('__dorviloBootstrap'));
  r = await call('/api/bootstrap');
  check('رفض بدون تسجيل دخول', r.status === 401);
} finally {
  server.kill();
}
console.log(failures ? `\nفشل ${failures} اختبار` : '\nكل الاختبارات نجحت');
process.exit(failures ? 1 : 0);
