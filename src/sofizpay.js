// v481: SofizPay CIB/Edahabia — docs.sofizpay.com
// إنشاء معاملة GET (sandbox أو حي) + webhook موقّع RSA-SHA256.
// لا أسرار هنا: حساب الاستقبال عام، والمفتاح العام للتحقق وحده
// منشور في docs. أي سر مستقبلي من env فقط، وغيابه يفشل مغلقًا.
import { verify as cryptoVerify } from 'node:crypto';

export const SOFIZPAY_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1N+bDPxpqeB9QB0affr/
02aeRXAAnqHuLrgiUlVNdXtF7t+2w8pnEg+m9RRlc+4YEY6UyKTUjVe6k7v2p8Jj
UItk/fMNOEg/zY222EbqsKZ2mF4hzqgyJ3QHPXjZEEqABkbcYVv4ZyV2Wq0x0ykI
+Hy/5YWKeah4RP2uEML1FlXGpuacnMXpW6n36dne3fUN+OzILGefeRpmpnSGO5+i
JmpF2mRdKL3hs9WgaLSg6uQyrQuJA9xqcCpUmpNbIGYXN9QZxjdyRGnxivTE8awx
THV3WRcKrP2krz3ruRGF6yP6PVHEuPc0YDLsYjV5uhfs7JtIksNKhRRAQ16bAsj/
9wIDAQAB
-----END PUBLIC KEY-----`;

// حساب استقبال ميلود العام الموثق من لوحته (ليس سرًا)؛ env يغلبه.
const DEFAULT_ACCOUNT = 'GD2HA47WAGBVP5CZGXL6VIVTBRKNE6MVM2UJMB3TOIMDABGRUTUV57RZ';

export function sofizpayConfig(env = process.env) {
  const mode = String(env.SOFIZPAY_MODE || 'sandbox').trim().toLowerCase() === 'live'
    ? 'live' : 'sandbox';
  const account = String(env.SOFIZPAY_ACCOUNT || DEFAULT_ACCOUNT).trim();
  // ميلود حدد 2026-12-31: 1 دينار ليبي = 25 دج.
  // الأساسية 1725، النمو 3225، الاحترافية 5475 دج شهريًا.
  // env لكل باقة يغلب الافتراضي إن أراد تغيير سعر بعينه.
  const defaults = { basic: 1725, growth: 3225, pro: 5475 };
  const monthlyDzd = {};
  for (const id of ['basic', 'growth', 'pro']) {
    const v = Number(env[`SOFIZPAY_PRICE_DZD_${id.toUpperCase()}`]);
    monthlyDzd[id] = Number.isFinite(v) && v > 0 ? v : defaults[id];
  }
  const sandboxAmountDzd = Number(env.SOFIZPAY_SANDBOX_AMOUNT_DZD) > 0
    ? Number(env.SOFIZPAY_SANDBOX_AMOUNT_DZD) : 100;
  return { mode, account, monthlyDzd, sandboxAmountDzd,
    pricesConfigured: Object.values(monthlyDzd).every((v) => v != null) };
}

// مبلغ جلسة: حي = سعر DZD المحدد × (12 بسعر 10 كالمعروض) وبلا سعر
// يفشل مغلقًا؛ sandbox = مبلغ اختبار ثابت لا يفعّل اشتراكًا حقيقيًا.
export function sofizpayAmountDzd(config, planId, months) {
  if (config.mode === 'sandbox') return config.sandboxAmountDzd;
  const monthly = config.monthlyDzd[planId];
  if (monthly == null) return null;
  return monthly * (months === 12 ? 10 : months);
}

export function sofizpayCheckoutUrl(config, { amountDzd, fullName, phone, email,
  returnUrl, webhookUrl, invoiceId, memo, redirect = 'no' }) {
  const base = config.mode === 'live'
    ? 'https://sofizpay.com/make-cib-transaction/'
    : 'https://sofizpay.com/sandbox/make-cib-transaction/';
  const q = new URLSearchParams({
    account: config.account, amount: String(amountDzd),
    full_name: fullName, phone, email, redirect,
    return_url: returnUrl, webhook_url: webhookUrl,
    invoice_id: invoiceId, language: 'ar',
    memo: String(memo || '').slice(0, 28), keep_return_url: 'True',
  });
  return `${base}?${q.toString()}`;
}

// نص التوقيع كما في docs حرفيًا: قيم query رابط webhook المسجل
// (عدا order_id) ثم cib ثم قيم order_id، ثم الحالة والمبلغ ورقم الطلب.
export function sofizpaySignedMessage(payload, webhookUrl) {
  const groups = new Map();
  for (const [k, v] of new URL(webhookUrl).searchParams) {
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(v);
  }
  const values = [];
  for (const [k, vs] of groups) if (k !== 'order_id') values.push(...vs);
  values.push('cib');
  if (groups.has('order_id')) values.push(...groups.get('order_id'));
  return values.join('') + String(payload.payment_status || '')
    + String(payload.amount ?? '') + String(payload.order_number ?? '');
}

export function verifySofizpayWebhook(payload, webhookUrl,
  publicKeyPem = SOFIZPAY_PUBLIC_KEY_PEM) {
  try {
    if (!payload || payload.event !== 'cib.payment.updated') return false;
    const message = sofizpaySignedMessage(payload, webhookUrl);
    if (message !== String(payload.message || '')) return false;
    return cryptoVerify('RSA-SHA256', Buffer.from(message), publicKeyPem,
      Buffer.from(String(payload.signature || ''), 'base64url'));
  } catch { return false; }
}

export const sofizpayPaid = (payload) =>
  payload?.payment_status === 'success' && Number(payload?.order_status) === 2
  && String(payload?.currency || '') === '012';
