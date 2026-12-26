# الوكيل 19 — DevOps / Reliability

- التاريخ: 2026-12-26
- النطاق: فحص قراءة فقط لـ `env / deployment / HTTPS / CI / health / logs / backups / rollback / vercel.json` في `~/workspace/cod-orders-platform`.
- لم يُعدَّل أي كود مشترك، لم يُنشر شيء، لم تُقرأ أي أسرار (`.env` و`.app-secret` لم يُفتحا؛ الأسماء فقط).
- ملاحظة منهجية: كل ما يلي «مُتحقق من الكود/الملفات محليًا» ما لم يُذكر أنه غير مُتحقق حيًا. حالة Vercel/Turso الحية (قيم env الفعلية، الدومين، الشهادة، آخر نشر) **غير مُتحققة** في هذا الفحص المعزول.

## الخلاصة التنفيذية

المنصة قابلة للنشر على Vercel كدالة واحدة + ملفات ثابتة، ولها نسخ احتياطي Turso ناضج بشكل غير معتاد (أجيال، CAS، تعارضات محفوظة، معاينة قبل الاسترجاع). الفجوات الأساسية تشغيلية لا وظيفية: **لا CI إطلاقًا**، **لا تحقق إلزامي من env عند الإقلاع** (غياب `APP_SECRET`/`TURSO_*` يمرّ بتحذير أو بصمت)، **health سطحي** لا يفحص القاعدة ولا Turso، **logs غير منظمة وبلا request-id ولا تنبيهات**، و**لا runbook rollback** موثق رغم توفر آلياته. أخطر مخاطرة: تشغيل إنتاج على Vercel دون Turso مربوط = قاعدة في `/tmp` مؤقتة.

## 1) Environment

### ما هو موجود (دليل)
- `.env.example` يوثق: `PORT`, `APP_SECRET`, `ADMIN_USERNAME/PASSWORD` (اختياري), `SPREADSHEET_ID`, `SHEET_NAME`, `GOOGLE_SERVICE_ACCOUNT_PATH/JSON`, `ACCURATESS_ENDPOINT/USERNAME/PASSWORD`, `DB_PATH`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`، مع تحذير صريح بعدم رفع `.env`.
- محمّل `.env` يدوي بلا تبعيات في `server.js:25-29` (لا يكتب فوق متغيرات البيئة الحقيقية — أولوية صحيحة لبيئة النشر).
- `.gitignore` يستبعد: `.env`, `data/*.db*`, `data/.app-secret`, `*service-account*.json`, `google-credentials*.json`, `*.log`, `/app.db*`, `/.app-secret`. تغطية جيدة.
- `docker-compose.yml:7-9` يفرض `APP_SECRET` بصيغة `${APP_SECRET:?…}` — فشل صريح عند الغياب (النموذج الصحيح، غير مطبق في مسار Vercel).

### فجوات
1. **[عالية] لا fail-fast عند الإقلاع على Vercel:** غياب `APP_SECRET` لا يوقف الخادم؛ يُولَّد سر محلي في مجلد البيانات مع `console.warn` فقط (`server.js:560-568`). على Vercel مجلد البيانات `/tmp` مؤقت (`server.js:33-37`)، فسرّ متغير بين النسخ يعني أن الأسرار المشفرة في القاعدة (كلمة مرور شركة التوصيل وغيرها) قد تصبح غير قابلة للفك بعد إعادة النشر/تبديل النسخة، دون أي خطأ ظاهر عند الإقلاع.
2. **[عالية] Turso اختياري صامتًا:** `tursoConfigured()` في `src/turso-backup.js:29-31` يعيد false عند غياب أيٍّ من المتغيرين، وعندها النسخ/المزامنة `disabled` و`durable:false` دون تحذير إقلاع. لا يوجد فحص «في الإنتاج يجب أن يكون Turso مربوطًا». النتيجة المحتملة: نشر إنتاجي يعمل ظاهريًا وقاعدته في `/tmp` تُفقد عند تبديل النسخة (التحذير موجود في `README.md:130-134` و`server.js:31-32` لكنه وثائقي لا تنفيذي).
3. **[متوسطة] `.env.example` ناقص مقابل الكود:** متغيرات مستخدمة فعليًا وغير موثقة فيه: `ADMIN_FULL_NAME`, `APPS_SCRIPT_URL/TOKEN/PUSH_URL`, `MetaToken`/`META_ACCESS_TOKEN`, `META_GRAPH_BASE_URL`, `META_ADS_AUTO_SYNC_INTERVAL_MS`, `TELEGRAM_BOT_TOKEN/CHAT_ID`, `PUBLIC_BASE_DOMAIN`, `WILDCARD_DOMAIN_ACTIVE`, `TRUST_PROXY`, `VAPID_SUBJECT`, `ALLOW_LEGACY_INTEGRATION_DEFAULTS`, `ALLOW_PRIVATE_INTEGRATION_URLS` (من مسح `process.env.*` في `server.js` و`src/*.js`: 28 اسمًا). من ينشر من الصفر لن يعرفها، وبعضها أمني الحساسية (`ALLOW_PRIVATE_INTEGRATION_URLS` في `src/url-safety.js:4`، `TRUST_PROXY` في `server.js:929`).
4. **[منخفضة] لا فصل بيئات موثق** (production/preview/development) ولا قائمة «أي متغير لأي بيئة»؛ و`ADMIN_PASSWORD` في env يبقى صالحًا لإنشاء أول مدير فقط (`server.js:596-600`) لكن لا توثيق لإزالته بعدها.
5. **[منخفضة] ملفات قاعدة/سر محلية في جذر المشروع** (`app.db*`, `.app-secret`, `:memory:` ظاهرة في قائمة الملفات): مستبعدة من git عبر `.gitignore`، لكن وجودها بجانب الكود يرفع خطر الرفع اليدوي الخاطئ؛ الأفضل حصرها في `data/`.

## 2) Deployment

### ما هو موجود (دليل)
- Vercel: دالة واحدة `api/[...path].js` (5 أسطر) تستورد `server.js` وتعيد توجيه الطلب؛ الملفات الثابتة في `public/` يخدمها Vercel مباشرة (تعليق الملف نفسه). `server.js:4613-4614`: لا `listen` على Vercel، وتصدير الخادم.
- `vercel.json`: `functions.api/[...path].js.maxDuration=60`، `regions=["fra1"]` (منطقة واحدة)، rewrites شاملة للتبويبات وروابط المستأجرين `/:tenant/…` إلى `/api/tenant-page`، وcatch-all أخير إلى `/api/not-found`.
- بدائل موثقة في `README.md:73-98`: VPS + Nginx/Caddy، Docker، Render/Railway بقرص دائم.
- `Dockerfile`: `node:24-alpine`، مستخدم غير root (`USER node`)، `VOLUME /app/data`، و`docker-compose.yml` بـ `restart: unless-stopped` وvolume لـ `./data`. أساس سليم.
- `package.json`: `engines.node=24.x`، صفر تبعيات إنتاجية (لا `dependencies`) — سطح هجوم وسلسلة توريد شبه معدومة، ونشر سريع.

### فجوات
1. **[عالية] لا lockfile** (`package-lock.json` غير موجود): اليوم لا تبعيات فالأثر معدوم عمليًا، لكن أول تبعية مستقبلية ستدخل بلا تثبيت إصدارات. إنشاء lockfile الآن رخيص.
2. **[متوسطة] منطقة واحدة `fra1`** + دالة واحدة: أي عطل منطقة/دالة = توقف كامل، ولا توثيق لقرار المنطقة مقابل موقع المستخدمين وقاعدة Turso (قرب Turso من `fra1` غير مُتحقق). كذلك `maxDuration=60` سقف صلب لعمليات المزامنة الطويلة (سحب شركة/شيت) — تجاوزه يقطع الطلب في المنتصف؛ لا توثيق لما يحدث عندها.
3. **[متوسطة] مهام دورية بـ `setInterval(...).unref()` داخل عملية الخادم** (`server.js:2069` شركة كل دقيقة، `:2158` قنوات كل 3 دقائق، `:2176` إخفاء ملغاة كل 15 دقيقة، `:2195` CRM كل دقيقة، `:2489` Meta كل 5 دقائق افتراضيًا). على serverless لا ضمان لبقاء العملية بين الطلبات، فهذه المزامنات «عندما توجد نسخة دافئة» لا مجدولة؛ و`vercel.json` بلا `crons`. إما توثيق ذلك صراحة كمقبول (المزامنة عند الطلب موجودة أيضًا) أو نقلها إلى Vercel Cron يستدعي endpoint محميًا.
4. **[متوسطة] Docker بلا healthcheck** وبلا حدود موارد، والمنفذ 3000 مكشوف HTTP صريحًا في compose (`docker-compose.yml:4-5`) — الاعتماد كله على أن المشغّل يضع reverse proxy كما في README؛ لا تحذير داخل compose نفسه.
5. **[منخفضة] النسخة المحلية بلا أي commit** (`git status`: كل الملفات untracked على master) — هذا وصف للنسخة المحلية المفحوصة فقط، لا للمستودع البعيد؛ لكنه يعني أن rollback من هذه النسخة غير ممكن وأن مصدر الحقيقة للنشر غير واضح محليًا. يُنصح بتأكيد أن ما يُنشر يأتي من مستودع ملتزم (committed) لا من رفع يدوي.
6. **[منخفضة] `README.md:130` قديم جزئيًا:** يقول إن `vercel.json` «يوجّه كل الطلبات إلى server.js» بينما الواقع الحالي rewrites مفصلة + ثابتات مباشرة + Turso؛ وقسم البنية (`README.md:113-126`) لا يذكر `src/turso-backup.js` ولا `api/`. تحديثه يمنع قرارات نشر مبنية على صورة قديمة (خصوصًا تحذير `/tmp` الذي تجاوزه Turso جزئيًا).

## 3) HTTPS / ترويسات الأمان

### ما هو موجود (دليل)
- ترويسات على كل رد يمر بالخادم (`server.js:2497-2503`): `X-Content-Type-Options: nosniff`، `Referrer-Policy: strict-origin-when-cross-origin`، `X-Frame-Options: DENY`، `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'`، و`Strict-Transport-Security: max-age=31536000; includeSubDomains` عند `VERCEL` أو `x-forwarded-proto: https`.
- كوكي الجلسة (`server.js:893-895`): `HttpOnly; SameSite=Lax` و`Secure` عند `x-forwarded-proto: https`.
- أخطاء 5xx لا تسرب التفاصيل للعميل (`server.js:4595-4606`).

### فجوات
1. **[متوسطة] الترويسات الأمنية لا تغطي الملفات الثابتة على Vercel:** `public/` يُخدم مباشرة من Vercel (لا يمر بـ `server.js`)، و`vercel.json` headers فيها `Cache-Control` فقط. إذن `landing.html` و`app.js` و`styles.css` بلا HSTS/CSP/nosniff من هذا المستودع (قد يضيف Vercel بعضها افتراضيًا — غير مُتحقق حيًا). الحل: نقل الترويسات إلى `vercel.json` بمصدر `/(.*)` لتشمل الثابت والدالة معًا.
2. **[متوسطة] CSP جزئية:** لا `default-src`/`script-src` — الحالية تمنع التأطير والـ object فقط. قد يكون مقصودًا لتجنب كسر الواجهة، لكنه يستحق قرارًا موثقًا لا افتراضًا.
3. **[منخفضة] `Secure` للكوكي مشروط بـ `x-forwarded-proto`** بينما HSTS مشروط أيضًا بـ `VERCEL`: على Vercel إن غاب الترويسة لأي سبب سقط `Secure` بصمت. توحيد الشرط (`VERCEL || proto=https`) أسلم. وكوكي تسجيل الخروج (`server.js:2840`) بلا `Secure`/`SameSite` — أثره صغير لكنه غير متسق.
4. **[منخفضة] HSTS بلا `preload`** — مقبول، يُذكر كقرار لا كعيب.
5. شهادة TLS والدومين الفعلي وإعادة توجيه HTTP→HTTPS: مسؤولية المنصة/الوكيل، **غير مُتحققة حيًا** في هذا الفحص.

## 4) CI / اختبارات

### ما هو موجود (دليل)
- اختبارات حقيقية في `test/`: `smoke.mjs`, `turso-backup.mjs`, `regressions-285.mjs`, `operations-100.mjs`, `agent16-http-ui.mjs`, `agent16-ui-contract.mjs`.
- `package.json` scripts: `start` و`test` فقط؛ و`test` يشغّل `smoke` + `turso-backup` فقط.

### فجوات
1. **[عالية] لا CI إطلاقًا:** لا `.github/workflows` ولا أي ملف CI آخر في المشروع. النشر إلى Vercel (إن كان مربوطًا بـ git) لا يسبقه أي بوابة آلية؛ كسرٌ في `server.js` يصل للإنتاج مباشرة ويُكتشف من المستخدمين.
2. **[متوسطة] `npm test` لا يشغّل 4 من 6 ملفات اختبار** (منها regressions وoperations) — إما إضافتها للسكريبت أو توثيق سبب استبعادها (بطء؟ بيئة؟).
3. **[منخفضة] لا lint/format/typecheck** — مقبول لمشروع بلا تبعيات، لكن `node --check` على الملفات في CI كحد أدنى رخيص ويمسك أخطاء الصياغة قبل النشر.

مقترح حد أدنى (لا يُنفذ هنا): workflow واحد عند push/PR: Node 24 → `node --check server.js src/*.js` → `npm test` → باقي الاختبارات إن أمكن، وحماية فرع الإنتاج به.

## 5) Health

### ما هو موجود (دليل)
- `GET /api/health` → `{ ok: true, version: 285 }` (`server.js:2565-2567`)، قبل أي مصادقة، ورقم الإصدار يطابق `app.js?v=285` في `public/index.html` حاليًا.

### فجوات
1. **[متوسطة] health سطحي (liveness فقط):** لا يفحص فتح القاعدة، ولا `tursoConfigured`، ولا آخر نسخ ناجح، ولا مساحة `/tmp`. نسخة حية بقاعدة ميتة أو Turso منقطع ترد `ok:true`. لا يوجد readiness منفصل.
2. **[منخفضة] `version: 285` مكتوب يدويًا** في الكود (ومكرر كـ `?v=285` في HTML): نسيان تحديث أحدهما يجعل health يكذب عن الإصدار المنشور فعليًا — وهو بالضبط ما يُعتمد عليه للتحقق بعد النشر/الrollback. الأفضل حقنه من متغير نشر (مثل commit SHA من بيئة Vercel) أو مصدر واحد.
3. **[منخفضة] لا مراقبة خارجية موثقة** (uptime check على `/api/health` + تنبيه) — وجود endpoint بلا من يستدعيه لا يعطي تنبيهًا.

## 6) Logs / Observability

### ما هو موجود (دليل)
- 39 استدعاء `console.log/warn/error` موزعة: `server.js` 32، `src/turso-backup.js` 6، `src/workers.js` 1؛ رسائل عربية وصفية لأحداث مهمة (نسخ Turso، استعادة، تعارض، فشل مزامنة).
- خطأ 5xx غير المتوقع يُسجل كاملًا خادميًا ولا يتسرب للعميل (`server.js:4604`).

### فجوات
1. **[متوسطة] logs غير منظمة:** نص حر بلا مستوى موحد/طابع زمني صريح/request-id/مسار/زمن استجابة، ولا سجل طلبات (access log) أصلًا. تتبع طلب مستخدم واحد عبر Vercel logs شبه مستحيل، وقياس البطء (p95) غير ممكن من logs.
2. **[متوسطة] لا تنبيهات ولا تجميع أخطاء** (Sentry أو ما يعادله، ولا حتى تنبيه Telegram رغم وجود قناة Telegram في الكود لغير ذلك): فشل نسخ Turso المتكرر يظهر فقط إن فتح أحد الـ logs.
3. **[منخفضة] لا معالجات `uncaughtException`/`unhandledRejection` ولا إيقاف رشيق `SIGTERM/SIGINT`** (غير موجودة في المسح): على VPS/Docker قد يُقتل الخادم أثناء كتابة/نسخ؛ على Vercel الأثر أقل. كذلك بعض رسائل log تتضمن معرّفات طلبات/أكواد شحنات — ليست أسرارًا لكنها بيانات تشغيلية تستحق سياسة احتفاظ/وصول موثقة لمن يقرأ logs المنصة.
4. **[منخفضة] `*.log` في `.gitignore`** جيد، لكن لا توثيق لمكان logs في كل بيئة (Vercel مقابل Docker مقابل VPS) ولا مدة احتفاظها.

## 7) Backups

### ما هو موجود (دليل) — نقطة القوة الأبرز
- `src/turso-backup.js`: نسخ SQLite كامل إلى Turso عبر HTTP مقسمًا أجزاء، مع SHA-256 وحجم وإصدار قاعدة في الميتا، وCAS على مؤشر الجيل الحالي فلا كتابة فوق نسخة أحدث، وحفظ أجيال history حتى `BACKUP_GENERATIONS_KEPT = 30` (`:33`) مع تنظيف دوري خارج مسار الرد (`schedulePrune`).
- عقد نتائج صارم fail-closed: `success/restored/conflict/error` مع `safeToProceed`؛ التعارض يحفظ التعديل المحلي كجيل قبل استعادة الأحدث، فلا فقد صامت (`:1-24` و`makeResult`).
- تحقق سلامة عند التنزيل: حجم + بصمة + ترويسة SQLite (`verifyBackupBuffer`) و`PRAGMA integrity_check` + عدّ جداول عند المعاينة (`tursoDownloadGeneration`).
- واجهة مدير فقط: `GET /api/admin/db-backups`، و`POST …/preview` و`…/restore` (`server.js:3218-3285`): مقيدة بـ `need('admin')` ومساحة العمل 1، الاسترجاع يتطلب `confirm: 'RESTORE'`، وضعان `statuses` (حالات الطلبيات فقط داخل transaction) و`full` (استبدال كامل)، ولقطة `pre-restore` قسرية قبل أي تغيير وإلا توقف بلا تغيير.
- مهلات مدروسة للمسار الساخن (ميتا 1500ms، اسم مستخدم 1200ms) متناسبة مع `maxDuration=60`.

### فجوات
1. **[عالية] النسخ كله مشروط بـ Turso مربوط:** بدونه لا نسخ إطلاقًا ولا تحذير (انظر §1.2). وREADME ما زال ينصح يدويًا بنسخ `data/app.db` (`README.md:104`) دون ذكر Turso — وثائق متأخرة عن الكود.
2. **[متوسطة] لا نسخة خارج Turso (off-site مستقل):** كل الأجيال الـ30 في قاعدة Turso نفسها؛ فقدان حساب/توكن Turso أو حذفه = فقدان النسخ والإنتاج معًا. لا تصدير دوري لملف في تخزين آخر، ولا اختبار استعادة مجدول موثق (المعاينة موجودة لكن تشغيلها يدوي).
3. **[متوسطة] لا RPO/RTO معلنة:** النسخ يحدث مع الكتابات/المزامنة، لكن لا رقم موثق لأقصى فقد مقبول ولا زمن استعادة مستهدف، ولا مؤشر «آخر نسخ ناجح منذ متى» ظاهر للمدير خارج logs.
4. **[منخفضة] احتفاظ 30 جيلًا بالعدد لا بالزمن:** في يوم كثيف الكتابات قد تغطي الأجيال ساعات فقط؛ سياسة زمنية (يومي/أسبوعي) غير موجودة.

## 8) Rollback

### ما هو موجود (دليل)
- قاعدة البيانات: استرجاع أي جيل من الـ30 عبر الواجهة أعلاه، مع لقطة ما قبل الاسترجاع — rollback بيانات حقيقي وقابل للعكس.
- هجرات القاعدة إضافية النمط: `CREATE TABLE IF NOT EXISTS` و`ALTER TABLE … ADD COLUMN` داخل try/catch (`src/db.js:10-12, 315-366`) — كود أقدم يعمل غالبًا فوق قاعدة أحدث، ما يجعل rollback الكود دون rollback القاعدة ممكنًا عادة.
- كاش ثابتات بإصدار `?v=` وimmutable لسنة (`vercel.json` headers + `server.js` static cache) و`sw.js` بـ `no-cache`: rollback لا يعلق على أصول قديمة بشرط رفع رقم `?v=` مع كل تغيير واجهة.

### فجوات
1. **[عالية] لا runbook rollback موثق إطلاقًا:** لا خطوات «نشر كسر الإنتاج → ماذا نفعل بالترتيب» (إرجاع نشر Vercel السابق؟ متى نسترجع قاعدة؟ من يقرر؟ كيف نتحقق بـ health؟). الآليات موجودة، الإجراء غير مكتوب، ووقت الحادث ليس وقت الارتجال.
2. **[متوسطة] rollback الكود يعتمد على منصة النشر** (Vercel instant rollback / إعادة نشر commit سابق) وهو غير موثق ولا مُتحقق هنا؛ والنسخة المحلية بلا commits (§2.5) لا تصلح مصدرًا له.
3. **[متوسطة] لا علامة إصدار موحدة:** `package.json` يقول `1.0.1`، وhealth/الأصول يقولان `285`، ولا tag/commit مذكور في أيٍّ منهما — ربط «الإصدار المنشور الآن» بـ commit بعينه غير ممكن من داخل التطبيق.
4. **[منخفضة] استرجاع `full` يرفع `dbVersion` فوق الحالي** (`server.js:3280-3285`) حتى لا تعيده نسخة أخرى — صحيح، لكنه يعني أن rollback القاعدة نفسه غير قابل للتراجع إلا بلقطة `pre-restore`؛ يستحق سطرًا في الـ runbook.

## 9) vercel.json — ملاحظات مركزة

- سليم بنيويًا: rewrites التبويبات والمستأجرين مفصلة ومتناظرة (مع/بلا `/` أخيرة)، والـ catch-all الأخير إلى `/api/not-found` يمنع تسرب مسارات مجهولة لهيكل التطبيق.
- `Cache-Control: immutable` لسنة مشروط بوجود `?v=` لخمسة أصول فقط (`app.js`, `styles.css`, `brand.css`, `brand-dark.css`, `zones.json`)؛ أصول أخرى (شعارات، `manifest.webmanifest`) بلا سياسة كاش صريحة هنا فتخضع لافتراضي Vercel.
- لا `crons`، لا ترويسات أمان (انظر §3.1)، لا `redirects` لتوحيد الدومين (www/apex) — قد تكون مضبوطة في لوحة Vercel، غير مُتحققة من المستودع.
- `maxDuration: 60` و`regions: ["fra1"]` قراران تشغيليان بلا تعليق/توثيق سبب — يُنصح بتوثيقهما في README حتى لا يُغيَّرا عرضًا.

## أولويات مقترحة (ترتيب تنفيذ، لا تنفيذ هنا)

1. **Fail-fast عند الإقلاع في الإنتاج:** غياب `APP_SECRET` أو `TURSO_DATABASE_URL/AUTH_TOKEN` على Vercel = توقف صريح برسالة واضحة، لا تحذير. (يمس كودًا مشتركًا — يحتاج موافقة منفصلة.)
2. **CI أدنى + بوابة نشر:** workflow يشغّل كل اختبارات `test/` الستة و`node --check`، وحماية فرع الإنتاج.
3. **Runbook صفحة واحدة:** نشر، تحقق (`/api/health` + فحص نسخ)، rollback كود، rollback قاعدة (`statuses` قبل `full`)، ومتى يُصعَّد.
4. **ترويسات أمان في `vercel.json`** لتشمل الثابتات، وتوحيد شرط `Secure` للكوكي.
5. **Health أعمق + مراقبة خارجية:** فحص قاعدة + `tursoConfigured` + عمر آخر نسخ، وتنبيه عند الفشل؛ وحقن إصدار النشر آليًا بدل `285` اليدوي.
6. **Logs منظمة بـ request-id** وتنبيه عند فشل نسخ Turso المتكرر.
7. **توثيق env كامل** في `.env.example` (الأسماء الناقصة في §1.3) وتحديث README (Turso، بنية المشروع، قرارا المنطقة والمهلة).
8. **نسخة off-site دورية** خارج Turso + اختبار استعادة مجدول، وسياسة احتفاظ زمنية بجانب الـ30 جيلًا.
9. Lockfile، وhealthcheck في Docker، وتوضيح مصير مهام `setInterval` على serverless (توثيق أو Vercel Cron).

## ما لم يُتحقق منه (حدود هذا الفحص)

- قيم env الفعلية على Vercel/Turso، حالة آخر نشر، الدومين والشهادة، إعدادات لوحة Vercel (redirects، حماية الفروع، ربط git)، وقرب منطقة Turso من `fra1`.
- سلوك حي لأي endpoint (لم يُشغَّل الخادم ولم تُشغَّل الاختبارات التزامًا بالعزل وعدم تعديل/نشر).
- حالة المستودع البعيد وcommits الإنتاج؛ ملاحظة «لا commits» تخص النسخة المحلية المفحوصة فقط.
