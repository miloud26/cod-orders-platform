// حذف قواعد الأتمتة بلا كود من الإعدادات (ميلود 2026-12-27):
// لا بطاقة ولا مفاتيح ولا نقاط تشغيل، وباقية مراقبة العمل وتيليغرام.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const bundle = readFileSync(join(ROOT, 'public/app.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('✅', n); } else { fail++; console.log('❌', n); } };
ok(!app.includes('قواعد الأتمتة بلا كود') && !app.includes('admin-automation-card')
  && !app.includes('automation-switch') && !app.includes('تشغيل الأتمتة الآن')
  && !app.includes('loadAdminAutomation'), 'لا بطاقة قواعد أتمتة بلا كود في الإعدادات');
ok(!bundle.includes('قواعد الأتمتة بلا كود') && !bundle.includes('automation-switch'),
  'الحزمة المنشورة بلا البطاقة');
ok(!server.includes('/api/crm/automation') && !server.includes('runCrmAutomations'),
  'لا نقاط تشغيل ولا تشغيل تلقائي للقواعد في الخادم');
ok(app.includes('وقت العمل والمنطقة الزمنية') && app.includes('ربط تيليغرام')
  && server.includes('workMonitorState') && server.includes('/api/telegram/link'),
  'مراقبة العمل وربط تيليغرام باقيان كما اتفقنا');
ok(server.includes('version: 384'), 'health v374');
console.log(`\n${pass} ناجح، ${fail} فاشل`);
process.exit(fail ? 1 : 0);
