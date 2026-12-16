import { scryptSync, randomBytes, timingSafeEqual, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { nowIso } from './db.js';

export const ROLES = ['admin', 'confirmation', 'shipping', 'viewer'];

// صلاحيات كل دور (تُفرض في الخادم)
export const PERMISSIONS = {
  read: ['admin', 'confirmation', 'shipping', 'viewer'],
  confirm: ['admin', 'confirmation'],          // حالات ما قبل الشحن والملاحظات
  ship: ['admin', 'shipping'],                  // الرفع والأسعار والتتبع
  sync: ['admin', 'confirmation', 'shipping'],  // مزامنة/استيراد الطلبات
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
export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?,?,?,?)')
    .run(tokenHash, userId, expires, nowIso());
  return { token, expires };
}
export function userFromSession(db, token) {
  if (!token) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const row = db.prepare(`SELECT u.id, u.username, u.role, u.active, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash);
  if (!row || !row.active || row.expires_at < nowIso()) return null;
  return { id: row.id, username: row.username, role: row.role, active: !!row.active };
}
export function destroySession(db, token) {
  if (!token) return;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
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
