import { scryptSync, scrypt, randomBytes, timingSafeEqual, createHash, createHmac, createCipheriv, createDecipheriv, hkdfSync } from 'node:crypto';
import { nowIso } from './db.js';

export const ROLES = ['admin', 'confirmation'];
export const LEGACY_ROLES = ['shipping', 'viewer'];

// صلاحيات كل دور (تُفرض في الخادم)
export const PERMISSIONS = {
  read: ['admin', 'confirmation'],
  confirm: ['admin', 'confirmation'],          // حالات ما قبل الشحن والملاحظات
  ship: ['admin', 'confirmation'],                  // الرفع والأسعار والتتبع
  sync: ['admin'],  // مزامنة/استيراد الطلبات يدويًا للمدير فقط
  admin: ['admin'],                             // الأعضاء والإعدادات
};
export const can = (user, perm) => !!user && user.active && (PERMISSIONS[perm] || []).includes(user.role);

const SCRYPT_N = 32768; // تكلفة حديثة؛ التحقق يقبل القيم القديمة ضمن حدود آمنة
// حد Node الافتراضي لذاكرة scrypt هو 32MB، بينما N=32768 يحتاج
// أكثر منه فيفشل إنشاء أي حساب؛ نرفع الحد بما يناسب N فقط.
const scryptMaxmem = (n) => Math.max(64 * 1024 * 1024, 128 * n * 8 * 2);
export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 64, { N: SCRYPT_N, maxmem: scryptMaxmem(SCRYPT_N) }).toString('hex');
  return `scrypt:${SCRYPT_N}:${salt}:${hash}`;
}
export function verifyPassword(password, stored) {
  if (typeof password !== 'string') return false;
  try {
    const parts = String(stored).split(':');
    const [n, salt, hash] = parts.length === 4 ? [Number(parts[1]), parts[2], parts[3]] : [16384, parts[1], parts[2]];
    if (!Number.isInteger(n) || n < 1024 || n > 131072 || (n & (n - 1)) !== 0
      || !/^[0-9a-f]{16,128}$/i.test(String(salt)) || !/^[0-9a-f]{128}$/i.test(String(hash))
      || String(password).length > 256) return false;
    const candidate = scryptSync(String(password), salt, 64, { N: n, maxmem: scryptMaxmem(n) });
    return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
  } catch { return false; }
}

// تحقق غير متزامن لمسار الدخول: scryptSync كان يحجز event loop كله
// أثناء فيضان login فتتأخر حتى /api/health ثوانيَ. نفس المعلمات والحدود.
export function verifyPasswordAsync(password, stored) {
  if (typeof password !== 'string') return Promise.resolve(false);
  try {
    const parts = String(stored).split(':');
    const [n, salt, hash] = parts.length === 4 ? [Number(parts[1]), parts[2], parts[3]] : [16384, parts[1], parts[2]];
    if (!Number.isInteger(n) || n < 1024 || n > 131072 || (n & (n - 1)) !== 0
      || !/^[0-9a-f]{16,128}$/i.test(String(salt)) || !/^[0-9a-f]{128}$/i.test(String(hash))
      || password.length > 256) return Promise.resolve(false);
    return new Promise((resolve) => {
      scrypt(password, salt, 64, { N: n, maxmem: scryptMaxmem(n) }, (err, candidate) => {
        resolve(!err && timingSafeEqual(candidate, Buffer.from(hash, 'hex')));
      });
    });
  } catch { return Promise.resolve(false); }
}

const SESSION_DAYS = 14;
// جلسة موقّعة بـ APP_SECRET: تبقى صالحة حتى لو صُفّرت قاعدة البيانات المؤقتة
// (Vercel /tmp) عند إعادة النشر، فلا يُطلب تسجيل الدخول من جديد بعد كل تحديث.
// التوقيع يمنع تزوير الهوية/الدور، والانتهاء بعد 14 يومًا كما قبل.
// التوكن وصف الجلسة مربوطان بهوية الحساب بعينه (id + username +
// created_at + workspace + session_epoch): حذف حساب وإعادة إنشائه بنفس
// اسم المستخدم (ولو بنفس id) لا يورّثه جلسات/توكنات سلفه أبدًا.
function derivedKey(secret, info) {
  return Buffer.from(hkdfSync('sha256', String(secret), 'korvex-v286', info, 32));
}
function signPayload(secret, payloadB64) {
  return createHmac('sha256', derivedKey(secret, 'korvex-session-signing-v1')).update(payloadB64).digest('base64url');
}
function legacySignPayload(secret, payloadB64) {
  return createHmac('sha256', String(secret)).update(payloadB64).digest('base64url');
}
function identityRow(db, userId, username) {
  try {
    return db.prepare(`SELECT id, username, role, active, session_epoch, workspace_id, created_at
      FROM users WHERE id = ? AND username = ?`).get(userId, username) || null;
  } catch {
    try {
      return db.prepare(`SELECT id, username, role, active, session_epoch, created_at
        FROM users WHERE id = ? AND username = ?`).get(userId, username) || null;
    } catch { return null; }
  }
}
const identityOf = (row) => row ? `${row.id}|${row.username}|${row.created_at || ''}|${Number(row.workspace_id) || 1}` : '';
export function createSession(db, user, secret = '') {
  const userId = typeof user === 'object' ? user.id : user;
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  let row = typeof user === 'object' && user.username ? identityRow(db, userId, user.username) : null;
  if (!row && userId) {
    try { const byId = db.prepare('SELECT username FROM users WHERE id = ?').get(userId);
      if (byId) row = identityRow(db, userId, byId.username); } catch { /* لا حساب */ }
  }
  let token;
  if (secret && row && ROLES.includes(row.role)) {
    const payload = Buffer.from(JSON.stringify({
      u: row.username, r: row.role, e: Number(row.session_epoch) || 0,
      uid: row.id, w: Number(row.workspace_id) || 1, c: row.created_at || '', exp: expires,
      j: randomBytes(16).toString('hex'),
    })).toString('base64url');
    token = `v2.${payload}.${signPayload(secret, payload)}`;
  } else {
    token = randomBytes(32).toString('base64url');
  }
  const tokenHash = createHash('sha256').update(token).digest('hex');
  try { db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso()); } catch { /* تنظيف فقط */ }
  try {
    db.prepare(`INSERT OR REPLACE INTO sessions(token_hash, user_id, expires_at, created_at, user_identity, session_epoch)
      VALUES(?,?,?,?,?,?)`).run(tokenHash, userId, expires, nowIso(),
      identityOf(row), row ? Number(row.session_epoch) || 0 : null);
  } catch {
    db.prepare('INSERT OR REPLACE INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?,?,?,?)')
      .run(tokenHash, userId, expires, nowIso());
  }
  return { token, expires };
}
function userFromSignedToken(db, token, secret) {
  if (!secret || !String(token).startsWith('v2.')) return null;
  const [, payload, sig] = String(token).split('.');
  if (!payload || !sig) return null;
  const expected = signPayload(secret, payload);
  const legacyExpected = legacySignPayload(secret, payload);
  const sigOk = (sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))
    || (sig.length === legacyExpected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(legacyExpected)));
  if (!sigOk) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  // توكن قديم بلا ربط هوية (uid/created_at) لا يُقبل: لا يمكن تمييزه
  // عن توكن حساب محذوف أُعيد إنشاؤه بنفس الاسم، فيُطلب دخول جديد مرة.
  if (!data.u || !data.uid || data.c === undefined
    || ![...ROLES, ...LEGACY_ROLES].includes(data.r) || !data.exp || data.exp < nowIso()) return null;
  const existing = identityRow(db, data.uid, data.u);
  if (existing) {
    // تغيير كلمة المرور يرفع جيل الجلسة فيبطل كل توكن موقّع سابق،
    // حتى لو بقي التوكن محفوظًا في متصفح العامل.
    if ((Number(data.e) || 0) !== (Number(existing.session_epoch) || 0)) return null;
    if (String(data.c || '') !== String(existing.created_at || '')) return null;
    if ((Number(data.w) || 1) !== (Number(existing.workspace_id) || 1)) return null;
    return existing.active ? { id: existing.id, username: existing.username, role: existing.role, active: true, workspaceId: Number(existing.workspace_id) || 1 } : null;
  }
  return null;
}
export function userFromSession(db, token, secret = '') {
  if (!token) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  try {
    const revoked = db.prepare('SELECT token_hash FROM revoked_sessions WHERE token_hash = ? AND expires_at >= ?')
      .get(tokenHash, nowIso());
    if (revoked) return null;
  } catch { /* قاعدة قديمة بلا جدول الإلغاء */ }
  let row = null;
  try {
    row = db.prepare(`SELECT u.id, u.username, u.role, u.active, u.workspace_id, u.created_at,
        u.session_epoch, s.expires_at, s.user_identity, s.session_epoch AS session_row_epoch
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash);
  } catch {
    row = db.prepare(`SELECT u.id, u.username, u.role, u.active, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash);
  }
  if (row) {
    if (!row.active || row.expires_at < nowIso()) return null;
    // صف جلسة بلا هوية مربوطة أو بهوية حساب آخر (حُذف وأُعيد إنشاؤه)
    // لا يفتح الحساب الجديد؛ التوكن الموقّع يُفحص بهويته هو أيضًا.
    if (row.user_identity !== undefined
      && row.user_identity !== identityOf(row)) return userFromSignedToken(db, token, secret);
    if (row.session_row_epoch !== undefined && row.session_row_epoch !== null
      && Number(row.session_row_epoch) !== (Number(row.session_epoch) || 0)) {
      return userFromSignedToken(db, token, secret);
    }
    return { id: row.id, username: row.username, role: row.role, active: !!row.active, workspaceId: Number(row.workspace_id) || 1 };
  }
  // v406 إصلاح دخول ميلود الحقيقي: صف الجلسة قد يختفي عند استعادة
  // جيل Turso أقدم أو انتقال الطلب لنسخة خادم أخرى لم يصلها النسخ بعد،
  // فكان الدخول الصحيح ينجح ثم يرجع «سجّل الدخول أولًا» بلا جلسة.
  // التوكن الموقّع نفسه هو إثبات الجلسة: التوقيع + هوية الحساب +
  // session_epoch + الانتهاء + فحص الإلغاء أعلاه، فغياب الصف وحده
  // لا يطرد صاحب الحساب. حذف الحساب/تغيير كلمته/تعطيله ما زال يبطله.
  return userFromSignedToken(db, token, secret);
}
export function destroySession(db, token) {
  if (!token) return;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  // التوكن الموقّع صالح بذاته حتى بعد حذف صف الجلسة، فيُسجَّل ملغيًا
  // صراحة حتى لا يعود تسجيل الخروج شكليًا والتوكن يعمل من جديد.
  try {
    const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
    db.prepare('INSERT OR REPLACE INTO revoked_sessions(token_hash, expires_at, created_at) VALUES(?,?,?)')
      .run(tokenHash, expires, nowIso());
    db.prepare('DELETE FROM revoked_sessions WHERE expires_at < ?').run(nowIso());
  } catch { /* قاعدة قديمة بلا جدول الإلغاء */ }
}
export function revokeUserSessions(db, userId) {
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
  try {
    db.prepare('UPDATE users SET session_epoch = COALESCE(session_epoch, 0) + 1 WHERE id=?').run(userId);
  } catch { /* قاعدة قديمة بلا عمود الجيل */ }
}

// تشفير أسرار التكاملات قبل حفظها في قاعدة البيانات (AES-256-GCM).
// enc2: مفتاح HKDF منفصل السياق عن توقيع الجلسات. enc: صيغة قديمة
// تُقرأ للتوافق فقط، والنص الصريح لا يُقبل أبدًا من حقل مشفر.
function legacyKeyFromSecret(secret) { return createHash('sha256').update(String(secret)).digest(); }
export function encryptSecret(secret, plain) {
  if (!plain) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derivedKey(secret, 'korvex-secret-encryption-v1'), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `enc2:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}
export function decryptSecret(secret, stored) {
  if (!stored) return '';
  const value = String(stored);
  const isV2 = value.startsWith('enc2:');
  if (!isV2 && !value.startsWith('enc:')) return '';
  try {
    const [, iv, tag, data] = value.split(':');
    const key = isV2 ? derivedKey(secret, 'korvex-secret-encryption-v1') : legacyKeyFromSecret(secret);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}
export function decryptSecretStrict(secret, stored) {
  return decryptSecret(secret, stored);
}
