import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  WORK_MONITOR_TIMEZONES, saveWorkMonitorConfig, getWorkMonitorConfig,
} from '../src/work-monitor.js';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); console.log('✓', msg); n++; };

ok(WORK_MONITOR_TIMEZONES.length > 400,
  `مناطق زمنية كثيرة في بطاقة وقت العمل (${WORK_MONITOR_TIMEZONES.length} منطقة)`);
ok(new Set(WORK_MONITOR_TIMEZONES).size === WORK_MONITOR_TIMEZONES.length, 'بلا مناطق مكررة');
ok(WORK_MONITOR_TIMEZONES[0] === 'Africa/Algiers'
  && WORK_MONITOR_TIMEZONES[1] === 'Africa/Tripoli'
  && WORK_MONITOR_TIMEZONES.includes('UTC'),
  'الأكثر استعمالًا أولًا: الجزائر وليبيا وUTC');
for (const tz of ['Africa/Nouakchott', 'Africa/Khartoum', 'Asia/Jerusalem', 'Asia/Tehran',
  'Asia/Kabul', 'Asia/Karachi', 'Asia/Dhaka', 'Asia/Jakarta', 'Asia/Tokyo',
  'Australia/Sydney', 'Pacific/Auckland', 'Pacific/Chatham', 'America/Toronto',
  'America/Mexico_City', 'America/Sao_Paulo', 'Europe/Istanbul', 'Europe/Moscow']) {
  ok(WORK_MONITOR_TIMEZONES.includes(tz), `موجودة: ${tz}`);
}
ok(WORK_MONITOR_TIMEZONES.every((tz) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }).format(); return true; }
  catch { return false; }
}), 'كل منطقة في القائمة صالحة فعليًا عند Intl');

// منطقة بعيدة تُحفظ وتُقرأ كما هي في إعدادات وقت العمل.
const db = new DatabaseSync(':memory:');
db.exec("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '')");
const saved = saveWorkMonitorConfig(db, { start: '09:00', end: '19:00', timezone: 'Pacific/Auckland' });
ok(!saved.error && getWorkMonitorConfig(db).timezone === 'Pacific/Auckland',
  'حفظ منطقة بعيدة (Pacific/Auckland) وقراءتها كما هي');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
ok(app.includes('function workTimezoneOptionsHtml')
  && app.includes('الأكثر استعمالًا')
  && app.includes('<optgroup'),
  'القائمة مجمّعة في الواجهة: الأكثر استعمالًا ثم حسب القارة');
ok(app.includes('workTimezoneOptionsHtml(state.settings.workMonitor?.timezone'),
  'بوب أب تعديل وقت العمل يستعمل القائمة المجمّعة والمنطقة المحفوظة مختارة');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(server.includes('workMonitorTimezones: WORK_MONITOR_TIMEZONES')
  && server.includes('version: 382'),
  'الخادم يرسل القائمة الكاملة في v373');
console.log(`\n${n} فحصًا ناجحًا`);
