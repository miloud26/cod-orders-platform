import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const landing = readFileSync(new URL('../public/landing.html', import.meta.url), 'utf8');
const privacy = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

assert.match(landing, /<nav class="top-links"[^>]*>[\s\S]*?<a href="\/privacy">سياسة الخصوصية<\/a>/, 'privacy link in homepage navbar');
assert.match(privacy, /<title>سياسة الخصوصية — KORVEX<\/title>/);
for (const text of ['بيانات الحساب والاشتراك','بيانات الطلبات والزبائن والتوصيل','بيانات المتجر والمنتجات','بوابة الدفع','Google Sheet','Meta وTikTok','Telegram','حقوقك وخياراتك','+213777651022','عين السلطان، ولاية عين الدفلى، الجزائر']) {
  assert.ok(privacy.includes(text), `privacy page includes: ${text}`);
}
assert.match(server, /path === '\/privacy' \|\| path === '\/privacy\/' \? 'privacy\.html'/, 'server privacy route');
assert.ok(vercel.rewrites.some((r) => r.source === '/privacy' && r.destination === '/privacy.html'), 'vercel privacy rewrite');
assert.ok(vercel.rewrites.some((r) => r.source === '/privacy/' && r.destination === '/privacy.html'), 'vercel privacy slash rewrite');
console.log('privacy-470: ok');
