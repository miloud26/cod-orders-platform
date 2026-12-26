# v289 — إغلاق كشف المصدر: تقرير الأدلة

التاريخ: 2026-12-26. النطاق: GitHub + إنتاج Vercel + CDN/deployments قديمة + source maps.
لم يُغيَّر APP_SECRET. لا ادعاء أمان 100%.

## 1) السبب الجذري
- مستودع `miloud26/cod-orders-platform` **Public** (مؤكد بلا مصادقة وبـsearch_repositories: `private:false`)،
  فرع واحد `main`، 328 commit، بلا tags/releases، HEAD قبل v289 = `e18a1c3`.
- v288 أخفى مصدر الواجهة من الإنتاج فقط. المصدر الأصلي ما زال مكشوفًا في مكانين:
  1. **تاريخ GitHub العام**: `public/app.js` عند commit v287 (`08d74cf`) مقروء كاملًا بتعليقات عربية
     (تحقق فعلي بـget_file_contents). حذف/تصغير آخر نسخة لا يمحو التاريخ.
  2. **HEAD الحالي نفسه**: `server.js` و`src/` و`test/` و`docs/` مقروءة في المستودع العام.
- `frontend-src/` غير موجود في GitHub (search_code path:frontend-src = 0)، ولا `.map` (0)،
  ولا `.env` حقيقي (`.env.example` فقط)، ولا رابط Apps Script فعلي في HEAD (0).

## 2) ما لا تستطيع الأدوات فعله (BLOCKED، بيد المالك)
- لا أداة في GitHub MCP لتغيير visibility. محاولة إنشاء مستودع خاص احتياطي
  `cod-orders-platform-private` رُفضت: `403 Resource not accessible by integration`.
- موصّل Vercel غير متصل (`not_connected`)، فلا حذف deployments قديمة من هنا.
- **الخطوة الواحدة المطلوبة من ميلود** (تحل GitHub + التاريخ معًا، بلا إعادة كتابة تاريخ):
  GitHub ← `miloud26/cod-orders-platform` ← Settings ← Danger Zone ←
  Change repository visibility ← **Private**. بعدها تحقق: فتح الرابط بلا تسجيل دخول يجب أن يعطي 404،
  ثم دفع تجريبي صغير والتأكد أن Vercel ما زال ينشر (تكامل Vercel GitHub يعمل عادة مع الخاص إن كان مصرّحًا).
- حتى تنفيذها: معيار القبول «المستودع خاص» **غير محقق**، ولا يُدّعى إغلاق كامل.

## 3) إنتاج Vercel — قبل v289 (بلا مصادقة، 41 فحصًا)
الدليل: `evidence/v289-production-before.txt` + `.json`.
- `/app.js` و`?v=286/287/288/289`: كلها نفس الـbundle المصغّر الحالي 316,884 بايت، سطران،
  `x-vercel-cache: HIT` للنسخ القديمة — أي أن CDN يخدم الحالي المصغّر، لا المصدر القديم المقروء.
  لا علامات مصدر أصلي (`isAdmin` غائب)، لا أسرار، لا sourceMappingURL.
- `/app.js.map` و`/styles.css.map`: 404. `/frontend-src/*`، `/server.js`، `/package.json`،
  `/vercel.json`، `/.env*`، `/.git/*`، `/src/*`، `/docs/*`، `/test/*`، `/scripts/*`: كلها 404.
- `/zones.json`: 13 بايت فارغ. `/api/bootstrap` و`/api/delivery/zones?full=1`: 401 بلا مصادقة.
  `/api/me`: 200 مع `user:null` فقط. `/api/health`: version 288 قبل الدفع.
- رابط deployment قديم (v286) بلا مصادقة: يرجع صفحة حماية/دخول Vercel (HTML ‏~615KB)، لا ملفات التطبيق.
- CSS العام بلا تعليقات؛ تنسيقه مقروء جزئيًا (styles.css ‏2,276 سطرًا) — CSS بطبيعته عام،
  لا أسرار ولا منطق داخلي فيه، ولم يُصغّر أكثر تجنبًا لكسرة بصرية.

## 4) تغييرات v289
- رفع النسخة 288→289: health، `app.js?v=289` وكل أصول boot/signup/pricing، كاش SW `korvex-shell-v289`.
- `scripts/build-frontend.mjs`: حارس بناء يفشل إن تسربت علامات مصدر أصلي
  (`isAdmin`/`renderOverview`/`frontend-src`) أو أنماط أسرار إلى أي bundle.
- `test/source-exposure-289.mjs` جديد + `npm run test:exposure`: فحص آلي بلا مصادقة
  (41 URL: حالة/نوع/حجم/علامات مصدر/أنماط أسرار/maps/config/API).
- لا تغيير منطق أعمال، لا تغيير APP_SECRET، لا حذف بيانات.

## 5) اختبارات
- `npm run build:frontend`: ناجح، app.js مصدر 427,362 حرفًا ← bundle ‏288,146 حرفًا.
- `npm test` كامل: exit 0 (يشمل frontend-protection v289).
- فحص كشف محلي بلا مصادقة: 41/41، failures=0 (`evidence/v289-local-after.json`).
- فحص إنتاج بعد الدفع: يُحدَّث أدناه بالcommit والنتيجة الحية.

## 6) النشر والتحقق الحي
- دُفع v289 إلى `main`: commit `7820bd5393460e40ab0687b3855ae71152eba677` (143 ملفًا).
- تحقق حي بلا مصادقة بعد النشر: `/api/health` = `{"ok":true,"version":289}`،
  فحص الكشف 41/41 failures=0 (`evidence/v289-production-after.txt` + `.json`)،
  `/login` و`/sw.js` يشيران v289 فقط (0 مراجع v288)، `.map` ‏404،
  `app.js?v=286..289` كلها الـbundle المصغّر نفسه 316,884 بايت.
- دخول مدير/تابات: لم يُتحقق منها من هذا الوكيل (لا متصفح حي)؛ على الوكيل الأب.
  صفحات الهبوط/الدخول/الأسعار/التسجيل رجعت 200 في فحص الكشف.

## 7) مخاطر متبقية
1. **المستودع العام + تاريخه** (الأهم): حتى قلب Private، أي شخص يقرأ المصدر كاملًا من GitHub.
2. الـbundle المصغّر عام بطبيعته (المتصفح يحتاجه)؛ التصغير تشويش لا تشفير.
3. deployments قديمة محمية بـVercel SSO حسب الفحص، لكن حذفها يحتاج Vercel متصلًا/المالك.
4. APP_SECRET القصير: مهمة مستقلة لاحقة بخطة هجرة، لم تُمس هنا.
