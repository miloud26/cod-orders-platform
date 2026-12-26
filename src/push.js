// Web Push بلا اعتماديات: VAPID (ES256) + تشفير aes128gcm (RFC 8291).
// المفتاح الخاص لا يخرج من الخادم أبدًا؛ يُحفظ مشفرًا في الإعدادات.
import {
  createCipheriv, createECDH, createPrivateKey,
  generateKeyPairSync, hkdfSync, randomBytes, sign,
} from 'node:crypto';
import { isAllowedPushEndpoint, safeFetch } from './url-safety.js';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const fromB64url = (v) => Buffer.from(String(v || ''), 'base64url');

export function generateVapidKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  const raw = Buffer.concat([
    Buffer.from([4]), fromB64url(pubJwk.x), fromB64url(pubJwk.y),
  ]);
  return { publicKey: b64url(raw), privateJwk: JSON.stringify(privJwk) };
}

function vapidJwt(endpoint, privateJwk, subject) {
  const aud = new URL(endpoint).origin;
  const header = b64url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64url(Buffer.from(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject,
  })));
  const data = `${header}.${payload}`;
  const key = createPrivateKey({ key: JSON.parse(privateJwk), format: 'jwk' });
  const signature = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `${data}.${b64url(signature)}`;
}

export function encryptPushPayload(subscription, payloadText) {
  const uaPublic = fromB64url(subscription.keys?.p256dh);
  const authSecret = fromB64url(subscription.keys?.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw Object.assign(new Error('اشتراك Push غير صالح'), { status: 400 });
  const ecdh = createECDH('prime256v1');
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = randomBytes(16);
  const info = Buffer.concat([
    Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic,
  ]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, info, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt,
    Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt,
    Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const plaintext = Buffer.concat([Buffer.from(payloadText, 'utf8'), Buffer.from([2])]);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.concat([
    salt, Buffer.from([0, 0, 16, 0]), Buffer.from([asPublic.length]), asPublic,
  ]);
  return Buffer.concat([header, ciphertext]);
}

export async function sendWebPush(subscription, payload, vapid, fetchImpl = null) {
  if (!isAllowedPushEndpoint(subscription.endpoint)) {
    throw Object.assign(new Error('نقطة Push غير مسموحة'), { status: 400 });
  }
  const body = encryptPushPayload(subscription, JSON.stringify(payload));
  const jwt = vapidJwt(subscription.endpoint, vapid.privateJwk,
    vapid.subject || 'mailto:admin@dorvilo.local');
  const res = await (fetchImpl || ((url, options) => safeFetch(url, options, { label: 'نقطة Push', maxBytes: 1024 * 1024 })))(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
    signal: AbortSignal.timeout(15000),
  });
  return { status: res.status, ok: res.status >= 200 && res.status < 300 };
}

