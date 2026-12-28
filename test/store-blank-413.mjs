import assert from 'node:assert';
import { readFileSync } from 'node:fs';
// v413: تاب المتجر كان فارغًا حرفيًا بسبب store.ownerUsername
// (متغير غير موجود) في نظرة المتجر، فينهار الرسم قبل أي عرض.
const src = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
assert(!src.includes('store.ownerUsername'), 'store.ownerUsername must not exist');
assert(src.includes('data.ownerUsername'), 'owner username from data');
console.log('✓ تاب المتجر لا ينهار بمتغير غير موجود');
