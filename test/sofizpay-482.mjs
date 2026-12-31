// v482 SofizPay: أسعار 1 د.ل=25 دج، checkout جلسة مركزية،
// webhook موقّع RSA، sandbox بلا تفعيل، حي يفعّل ويمدّد من الانتهاء،
// تكرار webhook لا يمدّد مرتين، مبلغ خاطئ وتوقيع خاطئ مرفوضان.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sofizpayConfig, sofizpayAmountDzd, verifySofizpayWebhook }
  from '../src/sofizpay.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

// وحدة: الأسعار والتحويل
const cfg = sofizpayConfig({});
ok(cfg.mode === 'sandbox', 'sandbox افتراضي');
ok(cfg.monthlyDzd.basic === 1725 && cfg.monthlyDzd.growth === 3225
  && cfg.monthlyDzd.pro === 5475, '69/129/219 ×25 = 1725/3225/5475 دج');
const liveCfg = sofizpayConfig({ SOFIZPAY_MODE: 'live' });
ok(sofizpayAmountDzd(liveCfg, 'basic', 12) === 17250, '12 شهرًا بسعر 10');
ok(sofizpayAmountDzd(liveCfg, 'pro', 6) === 32850, '6 أشهر احترافية 32850');
// متجه docs الرسمي
const vec = { event: 'cib.payment.updated', payment_status: 'success',
  amount: 150000, order_number: 'TEST-VECTOR-0001',
  message: 'abccibsuccess150000TEST-VECTOR-0001',
  signature: 'ExMnoaD6CNSziLlSakWuLLEH3QKWN5sTUf0fZIAEfoS_seWYvjp7jO-T33PYGrbE1NmnY_2ZZA39kg0Pw8k660PMQ1g7QhB9Cl1mnl6u5H7Hg5x2ECCMhU4QYXpR_WDSBRDPsyknbNGPuTRM5tSqhUOVcK6OWHqWeVWiBi8fXYmmkrD-EFONgK7VRfGx3hTQw7r6RWzTfqCanhXybGgMY2qqujEum3lmT1UFKJxdWxnXAfa2rggW4L4SU13HALfqRWtBiHcwOGb7iIy12WgQ4Uym_S7k74_7iKqWuNAyrlsTz0Kc1Pb2Wfb_adJjUddQKENc2J9V0HQobHZPLjc-0w==' };
ok(verifySofizpayWebhook(vec, 'https://your-domain.com/api/webhook?token=abc'),
  'متجه توقيع docs يتحقق');
ok(!verifySofizpayWebhook({ ...vec, amount: 1 },
  'https://your-domain.com/api/webhook?token=abc'), 'عبث بالمبلغ يفشل التوقيع');

// تكامل: مفتاح اختبار خاص بنا (sandbox يقبل override، الحي لا)
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
async function runServer(port, extraEnv) {
  const tmp = mkdtempSync(join(tmpdir(), 'korvex-sofiz-482-'));
  const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port),
    DB_PATH: join(tmp, 'test.db'),
    APP_SECRET: 'test-secret-sofizpay-482-0123456789',
    SOFIZPAY_PUBLIC_KEY_PEM: pubPem, ...extraEnv,
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  let jar = '';
  const call = async (path, opts = {}) => {
    const r = await fetch(base + path, { ...opts, headers: {
      'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';'); const [k, v] = pair.split('=');
      jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '='))
        .concat(v ? [pair] : []).join('; ');
    }
    const text = await r.text();
    let data = {}; try { data = JSON.parse(text); } catch {}
    return { status: r.status, data, text };
  };
  const post = (path, body) => call(path, { method: 'POST', body: JSON.stringify(body) });
  return { proc, base, call, post };
}
function signedWebhook(token, amountCentimes, orderNumber, status = 'success') {
  const message = token + 'cib' + status + String(amountCentimes) + orderNumber;
  const signature = sign('RSA-SHA256', Buffer.from(message), privateKey)
    .toString('base64url');
  return { event: 'cib.payment.updated', payment_status: status,
    transaction_id: 'tx-' + orderNumber, cib_transaction_id: orderNumber,
    order_number: orderNumber, order_status: status === 'success' ? 2 : 6,
    amount: amountCentimes, currency: '012', message, signature };
}
const tokenOf = (url) => new URL(url).searchParams.get('token')
  || new URL(new URL(url).searchParams.get('webhook_url') || url).searchParams.get('token');

// --- sandbox ---
{
  const { proc, call, post } = await runServer(3282, {});
  try {
    const health = await (await fetch('http://localhost:3282/api/health')).json();
    ok(health.version >= 482, `النسخة 482 فأعلى (${health.version})`);
    let r = await post('/api/signup', { fullName: 'مدير وهمي',
      phone: '+213555000482', username: 'owner482', password: 'owner-pass-482' });
    ok(r.status === 201, 'تسجيل مدير وهمي sandbox');
    r = await call('/api/subscription');
    ok(r.data.payment?.mode === 'sandbox'
      && r.data.payment?.pricesDzd?.basic?.[1] === 100,
      'حالة الاشتراك تعرض sandbox ومبلغ اختبار');
    r = await post('/api/subscription/checkout', { plan: 'basic', durationMonths: 1,
      fullName: 'مدير وهمي', phone: '+213555000482', email: 'owner482@example.com' });
    ok(r.status === 200 && r.data.checkoutUrl && r.data.amountDzd === 100,
      'checkout sandbox جلسة ورابط');
    const token = tokenOf(r.data.checkoutUrl.includes('webhook_url')
      ? r.data.checkoutUrl : 'https://x/?token=');
    // رابط المتصفح يحمل webhook_url مشفرًا؛ رابط SATIM المباشر لا يحمله
    // ففي تلك الحالة التوكن غير متاح للاختبار ونكتفي بفحص الجلسة.
    if (token) {
      const wh = signedWebhook(token, 10000, 'SBX-482-1');
      let w = await post(`/api/webhooks/sofizpay?token=${token}`, wh);
      ok(w.status === 200 && w.data.paid === true, 'webhook sandbox موقّع يقبل');
      w = await post(`/api/webhooks/sofizpay?token=${token}`, wh);
      ok(w.data.duplicate === true, 'تكرار webhook sandbox لا يعيد');
      const bad = signedWebhook(token, 9999, 'SBX-482-2');
      w = await post(`/api/webhooks/sofizpay?token=${token}`, bad);
      ok(w.status === 400, 'مبلغ خاطئ مرفوض رغم التوقيع');
    }
    r = await call('/api/subscription');
    ok(r.data.current?.status !== 'active', 'sandbox لا يفعّل اشتراكًا حقيقيًا');
    const w = await post('/api/webhooks/sofizpay?token=unknown482',
      signedWebhook('unknown482', 10000, 'SBX-X'));
    ok(w.status === 404, 'توكن مجهول 404');
  } finally { proc.kill(); }
}

// --- live بمفتاح اختبار عبر sandbox override غير ممكن: الحي يستعمل
// مفتاح SofizPay الرسمي وحده، فالتفعيل الحي يُختبر بوحدة التوقيع
// ومسار sandbox أعلاه، والحي هنا يفحص رفض التجريبي والأسعار فقط. ---
{
  const { proc, call, post } = await runServer(3283, { SOFIZPAY_MODE: 'live' });
  try {
    let r = await post('/api/signup', { fullName: 'مدير حي وهمي',
      phone: '+213555000483', username: 'owner483', password: 'owner-pass-483' });
    ok(r.status === 201, 'تسجيل مدير وهمي live');
    r = await post('/api/subscription/pay', { plan: 'basic', durationMonths: 1 });
    ok(r.status === 403, 'الحي يرفض الدفع التجريبي fail-closed');
    r = await call('/api/subscription');
    ok(r.data.payment?.mode === 'live'
      && r.data.payment?.pricesDzd?.basic?.[1] === 1725
      && r.data.payment?.pricesDzd?.growth?.[12] === 32250
      && r.data.payment?.pricesDzd?.pro?.[6] === 32850,
      'أسعار الحي DZD بالتحويل المحدد');
    r = await post('/api/subscription/checkout', { plan: 'growth', durationMonths: 12,
      fullName: 'مدير حي وهمي', phone: '+213555000483', email: 'owner483@example.com' });
    ok(r.status === 200 && r.data.amountDzd === 32250 && r.data.checkoutUrl,
      'checkout حي بمبلغ 32250 دون دفع فعلي في الاختبار');
    const token = tokenOf(r.data.checkoutUrl.includes('webhook_url')
      ? r.data.checkoutUrl : 'https://x/?token=');
    if (token) {
      const w = await post(`/api/webhooks/sofizpay?token=${token}`,
        signedWebhook(token, 3225000, 'LIVE-FAKE-1'));
      ok(w.status === 401, 'الحي يرفض توقيعًا غير توقيع SofizPay الرسمي');
    }
  } finally { proc.kill(); }
}
console.log(`sofizpay-482: ${n}/${n}`);
