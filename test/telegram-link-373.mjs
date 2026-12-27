import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  createTelegramLinkCode, consumeTelegramLinkCode, telegramLinkForWorkspace,
  unlinkTelegramWorkspace, publicTelegramStatus, linkedTelegramWorkspaceIds,
} from '../src/telegram.js';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); console.log('✓', msg); n++; };
const db = new DatabaseSync(':memory:');
const now = new Date('2026-12-27T12:00:00Z');

const a = createTelegramLinkCode(db, { workspaceId: 2, ownerUsername: 'shop-a', now });
ok(a.code.length >= 30 && !JSON.stringify(db.prepare('SELECT * FROM telegram_link_codes').all()).includes(a.code),
  'كود الربط عشوائي ولا يُخزن صريحًا');
const linkA = consumeTelegramLinkCode(db, a.code,
  { chatId: '111', telegramUserId: '111', telegramUsername: 'owner_a', now });
ok(linkA?.workspace_id === 2 && linkA.chat_id === '111', 'Start بالكود يربط صاحب البزنس بمحادثته');
ok(!consumeTelegramLinkCode(db, a.code, { chatId: '999', now }), 'الكود يستعمل مرة واحدة فقط');

const b = createTelegramLinkCode(db, { workspaceId: 3, ownerUsername: 'shop-b', now });
consumeTelegramLinkCode(db, b.code, { chatId: '222', telegramUsername: 'owner_b', now });
ok(telegramLinkForWorkspace(db, 2).chat_id === '111'
  && telegramLinkForWorkspace(db, 3).chat_id === '222',
  'كل صاحب بزنس مربوط بمحادثته وحدها');
ok(JSON.stringify(linkedTelegramWorkspaceIds(db)) === '[2,3]', 'المؤقت يعرف المساحات المربوطة كلها');

const expired = createTelegramLinkCode(db, { workspaceId: 4, ownerUsername: 'shop-c', now, ttlMs: 1000 });
ok(!consumeTelegramLinkCode(db, expired.code,
  { chatId: '333', now: new Date(now.getTime() + 2000) }), 'الكود المنتهي مرفوض');

ok(publicTelegramStatus(db, 2, {}).linked && !publicTelegramStatus(db, 2, {}).botConfigured,
  'الحالة تفرق بين الربط وضبط توكن الخادم');
ok(unlinkTelegramWorkspace(db, 2) && !telegramLinkForWorkspace(db, 2), 'إلغاء الربط يحذف محادثة صاحب البزنس');

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
ok(server.includes("path === '/api/telegram/link'") && server.includes('?start=${encodeURIComponent(code)}'),
  'زر الربط يولد رابط بوت بكود مخفي');
ok(server.includes("path === '/api/telegram/webhook'") && server.includes('x-telegram-bot-api-secret-token'),
  'الويبهوك محمي بسر تيليغرام');
ok(server.includes('linkedTelegramWorkspaceIds(mainDb)') && server.includes('telegramChatIdForWorkspace(activeWorkspaceId)'),
  'الأتمتة ترسل لكل صاحب بزنس مربوط في محادثته');
ok(app.includes('id="telegram-link-btn"') && app.includes('اضغط Start فقط'),
  'بطاقة ربط تيليغرام في الإعدادات');
ok(server.includes('version: 374'), 'الإصدار v373');
console.log(`\n${n} فحصًا ناجحًا`);
