import { scryptSync, randomBytes, timingSafeEqual, createHash, createHmac, createCipheriv, createDecipheriv } from 'node:crypto';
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

const SCRYPT_N = 8192; // أسرع على الخوادم الصغيرة مع بقاء الحماية جيدة
export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 64, { N: SCRYPT_N }).toString('hex');
  return `scrypt:${SCRYPT_N}:${salt}:${hash}`;
}
export function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split(':');
    const [n, salt, hash] = parts.length === 4 ? [Number(parts[1]), parts[2], parts[3]] : [16384, parts[1], parts[2]];
    const candidate = scryptSync(String(password), salt, 64, { N: n });
    return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
  } catch { return false; }
}

const SESSION_DAYS = 14;
// جلسة موقّعة بـ APP_SECRET: تبقى صالحة حتى لو صُفّرت قاعدة البيانات المؤقتة
// (Vercel /tmp) عند إعادة النشر، فلا يُطلب تسجيل الدخول من جديد بعد كل تحديث.
// التوقيع يمنع تزوير الهوية/الدور، والانتهاء بعد 14 يومًا كما قبل.
function signPayload(secret, payloadB64) {
  return createHmac('sha256', String(secret)).update(payloadB64).digest('base64url');
}
export function createSession(db, user, secret = '') {
  const userId = typeof user === 'object' ? user.id : user;
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  let token;
  if (secret && typeof user === 'object' && user.username && ROLES.includes(user.role)) {
    let epoch = Number(user.session_epoch) || 0;
    try {
      const row = db.prepare('SELECT session_epoch FROM users WHERE id = ? OR username = ?')
        .get(userId || -1, user.username);
      if (row) epoch = Number(row.session_epoch) || 0;
    } catch { /* قاعدة قديمة بلا عمود الجيل */ }
    const payload = Buffer.from(JSON.stringify({ u: user.username, r: user.role, e: epoch, exp: expires })).toString('base64url');
    token = `v2.${payload}.${signPayload(secret, payload)}`;
  } else {
    token = randomBytes(32).toString('base64url');
  }
  const tokenHash = createHash('sha256').update(token).digest('hex');
  db.prepare('INSERT OR REPLACE INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?,?,?,?)')
    .run(tokenHash, userId, expires, nowIso());
  return { token, expires };
}
function userFromSignedToken(db, token, secret) {
  if (!secret || !String(token).startsWith('v2.')) return null;
  const [, payload, sig] = String(token).split('.');
  if (!payload || !sig) return null;
  const expected = signPayload(secret, payload);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!data.u || ![...ROLES, ...LEGACY_ROLES].includes(data.r) || !data.exp || data.exp < nowIso()) return null;
  const existing = db.prepare('SELECT id, username, role, active, session_epoch, workspace_id FROM users WHERE username = ?').get(data.u);
  if (existing) {
    // تغيير كلمة المرور يرفع جيل الجلسة فيبطل كل توكن موقّع سابق،
    // حتى لو بقي التوكن محفوظًا في متصفح العامل.
    if ((Number(data.e) || 0) !== (Number(existing.session_epoch) || 0)) return null;
    return existing.active ? { id: existing.id, username: existing.username, role: existing.role, active: true, workspaceId: Number(existing.workspace_id) || 1 } : null;
  }
  // قاعدة مصفّرة تمامًا (لا مستخدمين): أعد إنشاء حساب صاحب الجلسة الموقّعة
  // حتى تعمل المنصة دون إعداد أول مدير من جديد. كلمة المرور غير معروفة هنا،
  // فيُعاد ضبطها من صفحة الأعضاء أو عبر ADMIN_USERNAME/ADMIN_PASSWORD.
  if (db.prepare('SELECT id FROM users LIMIT 1').get()) return null;
  const info = db.prepare('INSERT INTO users(username, password_hash, role, active, created_at, session_epoch) VALUES(?,?,?,?,?,?)')
    .run(data.u, 'session-restored', data.r, 1, nowIso(), Number(data.e) || 0);
  return { id: Number(info.lastInsertRowid), username: data.u, role: data.r, active: true };
}
export function userFromSession(db, token, secret = '') {
  if (!token) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  try {
    const revoked = db.prepare('SELECT token_hash FROM revoked_sessions WHERE token_hash = ? AND expires_at >= ?')
      .get(tokenHash, nowIso());
    if (revoked) return null;
  } catch { /* قاعدة قديمة بلا جدول الإلغاء */ }
  const row = db.prepare(`SELECT u.id, u.username, u.role, u.active, u.workspace_id, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash);
  if (row) {
    if (!row.active || row.expires_at < nowIso()) return null;
    return { id: row.id, username: row.username, role: row.role, active: !!row.active, workspaceId: Number(row.workspace_id) || 1 };
  }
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

// تشفير كلمة مرور شركة التوصيل قبل حفظها في قاعدة البيانات (AES-256-GCM)
function keyFromSecret(secret) { return createHash('sha256').update(String(secret)).digest(); }
export function encryptSecret(secret, plain) {
  if (!plain) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFromSecret(secret), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `enc:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}
export function decryptSecret(secret, stored) {
  if (!stored) return '';
  if (!String(stored).startsWith('enc:')) return stored;
  try {
    const [, iv, tag, data] = stored.split(':');
    const decipher = createDecipheriv('aes-256-gcm', keyFromSecret(secret), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}
