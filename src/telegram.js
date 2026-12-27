import { createHash, randomBytes } from 'node:crypto';

export const TELEGRAM_BOT_USERNAME = 'korvex_platform_bot';
const hashCode = (code) => createHash('sha256').update(String(code)).digest('hex');

export function ensureTelegramTables(mainDb) {
  mainDb.exec(`CREATE TABLE IF NOT EXISTS telegram_links(
    workspace_id INTEGER PRIMARY KEY,
    owner_username TEXT NOT NULL DEFAULT '',
    chat_id TEXT NOT NULL UNIQUE,
    telegram_user_id TEXT NOT NULL DEFAULT '',
    telegram_username TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    linked_at TEXT NOT NULL,
    updated_at TEXT NOT NULL)`);
  mainDb.exec(`CREATE TABLE IF NOT EXISTS telegram_link_codes(
    code_hash TEXT PRIMARY KEY,
    workspace_id INTEGER NOT NULL,
    owner_username TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL)`);
  mainDb.exec('CREATE INDEX IF NOT EXISTS idx_telegram_link_codes_workspace ON telegram_link_codes(workspace_id, expires_at)');
}

export function telegramBotUsername(env = process.env) {
  const raw = String(env.TELEGRAM_BOT_USERNAME || TELEGRAM_BOT_USERNAME).replace(/^@/, '').trim();
  return /^[A-Za-z0-9_]{5,32}$/.test(raw) ? raw : TELEGRAM_BOT_USERNAME;
}

export function createTelegramLinkCode(mainDb, { workspaceId, ownerUsername = '', now = new Date(), ttlMs = 15 * 60 * 1000 } = {}) {
  ensureTelegramTables(mainDb);
  const code = randomBytes(24).toString('base64url');
  const expiresAt = new Date(now.getTime() + ttlMs);
  // رابط واحد حي لكل صاحب بزنس: طلب رابط جديد يلغي السابق غير المستعمل.
  mainDb.prepare('DELETE FROM telegram_link_codes WHERE workspace_id=? AND used_at IS NULL').run(Number(workspaceId));
  mainDb.prepare(`INSERT INTO telegram_link_codes(code_hash,workspace_id,owner_username,expires_at,used_at,created_at)
    VALUES(?,?,?,?,NULL,?)`).run(hashCode(code), Number(workspaceId), String(ownerUsername || ''),
      expiresAt.toISOString(), now.toISOString());
  return { code, expiresAt: expiresAt.toISOString() };
}

export function telegramLinkForWorkspace(mainDb, workspaceId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('SELECT * FROM telegram_links WHERE workspace_id=? AND active=1').get(Number(workspaceId)) || null;
}

export function telegramLinkForChat(mainDb, chatId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('SELECT * FROM telegram_links WHERE chat_id=? AND active=1').get(String(chatId)) || null;
}

export function consumeTelegramLinkCode(mainDb, code, { chatId, telegramUserId = '', telegramUsername = '', now = new Date() } = {}) {
  ensureTelegramTables(mainDb);
  const row = mainDb.prepare('SELECT * FROM telegram_link_codes WHERE code_hash=?').get(hashCode(code));
  if (!row || row.used_at || Date.parse(row.expires_at) <= now.getTime()) return null;
  const at = now.toISOString();
  mainDb.exec('BEGIN');
  try {
    const used = mainDb.prepare('UPDATE telegram_link_codes SET used_at=? WHERE code_hash=? AND used_at IS NULL')
      .run(at, row.code_hash);
    if (!used.changes) { mainDb.exec('ROLLBACK'); return null; }
    // محادثة تيليغرام واحدة لا تخدم صاحبَي بزنس في الوقت نفسه.
    mainDb.prepare('DELETE FROM telegram_links WHERE chat_id=? AND workspace_id<>?')
      .run(String(chatId), Number(row.workspace_id));
    mainDb.prepare(`INSERT INTO telegram_links(
      workspace_id,owner_username,chat_id,telegram_user_id,telegram_username,active,linked_at,updated_at)
      VALUES(?,?,?,?,?,1,?,?)
      ON CONFLICT(workspace_id) DO UPDATE SET owner_username=excluded.owner_username,
        chat_id=excluded.chat_id, telegram_user_id=excluded.telegram_user_id,
        telegram_username=excluded.telegram_username, active=1, linked_at=excluded.linked_at,
        updated_at=excluded.updated_at`)
      .run(Number(row.workspace_id), row.owner_username || '', String(chatId), String(telegramUserId || ''),
        String(telegramUsername || ''), at, at);
    mainDb.exec('COMMIT');
  } catch (e) {
    try { mainDb.exec('ROLLBACK'); } catch { /* لا معاملة */ }
    throw e;
  }
  return telegramLinkForWorkspace(mainDb, row.workspace_id);
}

export function unlinkTelegramWorkspace(mainDb, workspaceId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('DELETE FROM telegram_links WHERE workspace_id=?').run(Number(workspaceId)).changes > 0;
}

export function unlinkTelegramChat(mainDb, chatId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('DELETE FROM telegram_links WHERE chat_id=?').run(String(chatId)).changes > 0;
}

export function markTelegramChatInactive(mainDb, chatId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('UPDATE telegram_links SET active=0,updated_at=? WHERE chat_id=?')
    .run(new Date().toISOString(), String(chatId)).changes > 0;
}

export function linkedTelegramWorkspaceIds(mainDb) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('SELECT workspace_id FROM telegram_links WHERE active=1 ORDER BY workspace_id')
    .all().map((r) => Number(r.workspace_id));
}

export function publicTelegramStatus(mainDb, workspaceId, env = process.env) {
  const link = telegramLinkForWorkspace(mainDb, workspaceId);
  const fallback = Number(workspaceId) === 1 && !!env.TELEGRAM_CHAT_ID;
  return {
    botUsername: telegramBotUsername(env),
    botConfigured: !!env.TELEGRAM_BOT_TOKEN,
    linked: !!link || fallback,
    linkedViaBot: !!link,
    telegramUsername: link?.telegram_username || '',
    linkedAt: link?.linked_at || null,
  };
}
