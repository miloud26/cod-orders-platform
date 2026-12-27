import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const start = app.indexOf('async function renderMembers()');
const end = app.indexOf('// خانة «نشط» تتحدث لايف', start);
assert.ok(start >= 0 && end > start, 'renderMembers segment exists');
const seg = app.slice(start, end);

let checks = 0;
const check = (name, ok) => { assert.ok(ok, name); checks += 1; };

check('المديرون وعمال التأكيد منفصلون في أقسام دفاتر',
  seg.includes("title: 'دفاتر المديرين'")
  && seg.includes("title: 'دفاتر عمال التأكيد'")
  && seg.includes("users.filter((u) => u.role === 'admin')")
  && seg.includes("users.filter((u) => u.role === 'confirmation')"));
check('كل عامل دفتر مستقل مرقم داخل قسمه',
  seg.includes('دفتر العامل ${groupIndex + 1}')
  && seg.includes('id="member-notebook-${u.id}"')
  && seg.includes('member-notebook-${u.role}'));
check('اسم العامل واضح وكبير على غلاف الدفتر مع الكود واسم المستخدم',
  seg.includes('<h4>${esc(personDisplayName(u))}')
  && seg.includes('@${esc(u.username')
  && seg.includes('member-notebook-cover')
  && css.includes('.member-notebook-name h4{')
  && css.includes('font-size:24px'));
check('لكل دفتر لون ثابت يميزه عن غيره',
  seg.includes('const memberPalette')
  && seg.includes('--member-accent:${accent}')
  && css.includes('border-inline-start:9px solid var(--member-accent)'));
check('فهرس دفاتر سريع ينقل للدفتر ويبرزه',
  seg.includes('فهرس الدفاتر:')
  && seg.includes('data-member-jump="${u.id}"')
  && seg.includes('scrollIntoView')
  && seg.includes('is-highlighted')
  && css.includes('.member-notebook.is-highlighted'));
check('كل أدوات التعامل مع العامل باقية داخل دفتره',
  seg.includes('class="role-sel"')
  && seg.includes('class="prod-dropdown')
  && seg.includes('class="daily-cap"')
  && seg.includes('worker-details')
  && seg.includes('toggle-user')
  && seg.includes('pass-user')
  && seg.includes('del-user'));
check('شكل الدفتر والهاتف والداكن موجود',
  css.includes('.member-notebook-cover::before')
  && css.includes('body.dark .member-notebook-cover')
  && css.includes('@media(max-width:640px)')
  && css.includes('.member-notebook-name h4{font-size:21px}'));

console.log(`members-notebooks: ${checks} checks passed`);
