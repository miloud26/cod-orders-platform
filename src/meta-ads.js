// تطبيق Meta Ads في قسم «التطبيقات» + نسبة إنفاق الحملات للمنتجات:
// كل منتج في قسم «المنتجات» له أسماء حملاته في Ads Manager، فعند سحب
// البيانات من الحساب الإعلاني يعرف النظام كل حملة لأي منتج، ويحسب فقط
// بيانات المنتج المناسب، وإن كانت أكثر من حملة (أو أكثر من حساب) جمعها
// كلها له. التوكن سر: يُحفظ مشفرًا في قاعدة البيانات ولا يرجع للواجهة
// أبدًا — يظهر «محفوظ» فقط.
import { nowIso } from './db.js';

// تطبيع اسم الحملة للمطابقة: حالة الأحرف والمسافات والتشكيل لا تفرّق
export const normCampaignName = (v) => String(v ?? '')
  .toLowerCase().replace(/[ً-ٰٟ]/g, '').replace(/\s+/g, ' ').trim();

export function cleanCampaignNames(names) {
  if (names === undefined) return undefined; // غياب الحقل: إبقاء المحفوظ
  if (!Array.isArray(names)) throw Object.assign(new Error('أسماء الحملات يجب أن تكون قائمة'), { status: 400 });
  if (names.length > 100) throw Object.assign(new Error('أسماء الحملات كثيرة جدًا (100 كحد أقصى)'), { status: 400 });
  const out = [];
  const seen = new Set();
  for (const raw of names) {
    const name = String(raw?.campaign_name ?? raw?.name ?? raw ?? '').trim().slice(0, 300);
    if (!name) continue; // صف فارغ في النموذج
    const key = normCampaignName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

// نسبة حملات Meta المسحوبة للمنتجات بأسماء حملاتها: المطابقة بالاسم
// الكامل أو باحتواء اسم الحملة المسحوبة للاسم المسجل (كما كلمات الدراسات
// قبلها)، وأطول اسم مسجل يفوز فتُحسب الحملة مرة واحدة لمنتج واحد فقط،
// وحملة منتج آخر أو غير مسجلة لا تدخل في حساب أي منتج.
export function attributeCampaignSpend(catalog, campaigns = []) {
  const byProduct = (catalog || []).map((p) => ({
    productId: p.id ?? null,
    sheet_name: p.sheet_name,
    campaignNames: cleanCampaignNames(p.campaign_names || p.campaignNames || []) || [],
    campaigns: [], spend: 0, impressions: 0, clicks: 0, purchases: 0,
  }));
  const matchers = [];
  byProduct.forEach((entry, i) => entry.campaignNames.forEach((name) => {
    matchers.push({ i, key: normCampaignName(name) });
  }));
  const unassigned = [];
  for (const c of campaigns || []) {
    const key = normCampaignName(c.name);
    const hit = key ? matchers
      .filter((m) => m.key && (key === m.key || key.includes(m.key)))
      .sort((a, b) => b.key.length - a.key.length)[0] : null;
    if (!hit) { unassigned.push(c); continue; }
    const entry = byProduct[hit.i];
    entry.campaigns.push(c);
    entry.spend += Number(c.spend) || 0;
    entry.impressions += Number(c.impressions) || 0;
    entry.clicks += Number(c.clicks) || 0;
    entry.purchases += Number(c.purchases) || 0;
  }
  return {
    byProduct,
    unassigned,
    totalSpend: byProduct.reduce((a, x) => a + x.spend, 0),
    unassignedSpend: unassigned.reduce((a, c) => a + (Number(c.spend) || 0), 0),
  };
}

// حسابات إعلانية متعددة لنفس التوكن: قائمة معرفات رقمية بلا تكرار
export function cleanAdAccountIds(input) {
  const raw = Array.isArray(input) ? input
    : String(input ?? '').split(/[\s,،;]+/);
  const out = [];
  for (const item of raw) {
    const id = String(item ?? '').trim().replace(/^act_/i, '');
    if (!id) continue;
    if (!/^\d+$/.test(id)) {
      throw Object.assign(new Error(`معرف حساب إعلاني غير صحيح: ${id}`), { status: 400 });
    }
    if (!out.includes(id)) out.push(id);
  }
  if (out.length > 100) throw Object.assign(new Error('الحسابات الإعلانية كثيرة جدًا (100 كحد أقصى)'), { status: 400 });
  return out;
}

// ما يرجع للواجهة من اتصال Meta Ads: بلا توكن أبدًا، «محفوظ» فقط
export function publicMetaConnection(row) {
  let adAccounts = [];
  try { adAccounts = JSON.parse(row.ad_account_ids || '[]'); } catch { /* قائمة فارغة */ }
  return {
    id: row.id,
    app: 'meta-ads',
    name: row.name || 'Meta Ads',
    adAccounts,
    tokenSaved: !!row.token_enc,
    active: row.active !== 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listMetaConnections(db) {
  return db.prepare('SELECT * FROM meta_ads_connections ORDER BY id').all();
}

// حفظ اتصال Meta Ads: tokenEnc مشفر جاهز من الخادم (بمفتاحه)، وغيابه
// عند التعديل يعني إبقاء التوكن المحفوظ كما هو دون عرضه.
export function saveMetaConnection(db, { id = null, name, tokenEnc, adAccounts, active } = {}) {
  if (name !== undefined && typeof name !== 'string') {
    throw Object.assign(new Error('اسم تطبيق Meta Ads يجب أن يكون نصًا'), { status: 400 });
  }
  const existingForDefaults = id
    ? db.prepare('SELECT * FROM meta_ads_connections WHERE id = ?').get(Number(id)) : null;
  if (id && !existingForDefaults) {
    throw Object.assign(new Error('اتصال Meta Ads غير موجود'), { status: 404 });
  }
  // غياب الاسم/الحسابات عند التعديل يعني إبقاء المحفوظ، لا استبداله
  const cleanName = name === undefined && existingForDefaults
    ? (existingForDefaults.name || 'Meta Ads')
    : (String(name ?? '').trim().slice(0, 200) || 'Meta Ads');
  const accounts = adAccounts === undefined && existingForDefaults
    ? cleanAdAccountIds(JSON.parse(existingForDefaults.ad_account_ids || '[]'))
    : cleanAdAccountIds(adAccounts ?? []);
  if (!accounts.length) {
    throw Object.assign(new Error('أضف حسابًا إعلانيًا واحدًا على الأقل لهذا التوكن'), { status: 400 });
  }
  const isActive = active === undefined ? (existingForDefaults ? existingForDefaults.active : 1) : (active ? 1 : 0);
  if (id) {
    const existing = db.prepare('SELECT * FROM meta_ads_connections WHERE id = ?').get(Number(id));
    if (!existing) throw Object.assign(new Error('اتصال Meta Ads غير موجود'), { status: 404 });
    db.prepare(`UPDATE meta_ads_connections
      SET name=?, token_enc=?, ad_account_ids=?, active=?, updated_at=? WHERE id=?`)
      .run(cleanName, tokenEnc || existing.token_enc, JSON.stringify(accounts),
        isActive, nowIso(), Number(id));
    return publicMetaConnection(db.prepare('SELECT * FROM meta_ads_connections WHERE id = ?').get(Number(id)));
  }
  if (!tokenEnc) throw Object.assign(new Error('أدخل التوكن أولًا'), { status: 400 });
  const info = db.prepare(`INSERT INTO meta_ads_connections
    (name, token_enc, ad_account_ids, active, created_at, updated_at) VALUES(?,?,?,?,?,?)`)
    .run(cleanName, tokenEnc, JSON.stringify(accounts), isActive, nowIso(), nowIso());
  return publicMetaConnection(db.prepare('SELECT * FROM meta_ads_connections WHERE id = ?')
    .get(Number(info.lastInsertRowid)));
}

export function deleteMetaConnection(db, id) {
  const info = db.prepare('DELETE FROM meta_ads_connections WHERE id = ?').run(Number(id));
  return Number(info.changes || 0);
}

// v439: صف حملة مكرر (تصفح/لقطة قديمة/حساب مربوط مرتين) لا يُحسب
// مرتين. الهوية: الحساب + معرف الحملة، وبلا معرف: الصف الحرفي كاملًا.
export function dedupeMetaCampaigns(campaigns = []) {
  const byKey = new Map();
  for (const c of campaigns || []) {
    const accountId = String(c?.accountId ?? '');
    const key = c?.campaignId
      ? `${accountId}|${c.campaignId}`
      : `${accountId}|${normCampaignName(c?.name)}|${Number(c?.spend) || 0}|${Number(c?.impressions) || 0}|${Number(c?.clicks) || 0}`;
    byKey.set(key, c); // الأحدث يفوز
  }
  return [...byKey.values()];
}
// مجاميع كل حساب من حملاته بعد منع التكرار (بديل عند غياب مجموع
// مستوى الحساب من Meta)، حساب واحد مرة واحدة مهما تكرر ربطه.
export function metaAccountTotalsFromCampaigns(campaigns = []) {
  const byAccount = new Map();
  for (const c of dedupeMetaCampaigns(campaigns)) {
    const accountId = String(c?.accountId ?? '');
    if (!accountId) continue;
    const cur = byAccount.get(accountId) || { accountId, spend: 0,
      currency: c.currency || '', connectionId: c.connectionId ?? null };
    cur.spend += Number(c.spend) || 0;
    // v452: عملتان مختلفتان لنفس الحساب = عملة غير معروفة،
    // فلا يُعرض مجموعه بعملة واحدة مخترعة
    if (c.currency && cur.currency && c.currency !== cur.currency) {
      cur.currency = ''; cur.currencyConflict = true;
    } else if (!cur.currency && c.currency && !cur.currencyConflict) cur.currency = c.currency;
    byAccount.set(accountId, cur);
  }
  return [...byAccount.values()].map(({ currencyConflict, ...t }) => t);
}
export function dedupeMetaAccountTotals(totals = []) {
  const byAccount = new Map();
  for (const t of totals || []) {
    const accountId = String(t?.accountId ?? '');
    if (!accountId) continue;
    const prev = byAccount.get(accountId);
    // v452: نفس الحساب بعملتين في لقطتين = عملة غير معروفة
    const conflict = prev?.currencyConflict
      || !!(prev?.currency && t.currency && prev.currency !== t.currency);
    byAccount.set(accountId, { accountId, spend: Number(t.spend) || 0,
      currency: conflict ? '' : (t.currency || prev?.currency || ''),
      currencyConflict: conflict,
      connectionId: t.connectionId ?? null });
  }
  return [...byAccount.values()].map(({ currencyConflict, ...t }) => t);
}
// v452: المجموع الكلي لا يُجمع عدديًا عبر عملات مختلطة أو فارغة
// (10 USD + 20 EUR + 30 بلا عملة ليست 60)؛ عند الاختلاط/الفراغ
// null غير متاح، والتفصيل لكل حساب بعملته في accountTotals.
// بلا حسابات أصلًا المجموع صفر حقيقي لا اختلاط فيه.
export function metaSpendCurrency(totals = []) {
  const list = dedupeMetaAccountTotals(totals);
  if (!list.length) return null;
  const currencies = new Set(list.map((t) => String(t.currency || '').trim().toUpperCase()));
  return currencies.size === 1 && !currencies.has('') ? [...currencies][0] : null;
}
export function metaGrossSpend(totals = []) {
  const list = dedupeMetaAccountTotals(totals);
  if (!list.length) return 0;
  if (!metaSpendCurrency(list)) return null;
  return list.reduce((a, t) => a + (Number(t.spend) || 0), 0);
}
