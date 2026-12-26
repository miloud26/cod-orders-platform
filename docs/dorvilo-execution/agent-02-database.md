# Agent 02 — Database Engineer: فحص قاعدة بيانات KORVEX

- التاريخ: 2026-12-26
- النطاق: `~/workspace/cod-orders-platform` — فحص `schema / indexes / constraints / transactions / backup` فقط.
- البيئة: معزولة واصطناعية بالكامل. أُنشئت قواعد مؤقتة في `/tmp` عبر `openDb()` و`ensureCrmTables()`، وزُرعت بيانات وهمية، وشُغّل `node test/turso-backup.mjs` بمحاكاة Turso المحلية داخل الاختبار. **لم تُفتح قاعدة الإنتاج، ولم يُلمس `app.db` المحلي، ولم تُقرأ أي أسرار، ولم يُعدَّل أي كود مشترك.** هذا الملف هو المخرج الوحيد.
- التمييز: «مؤكد» = نتيجة تشغيل فعلي على قاعدة مؤقتة أو دليل مباشر من الكود. «توصية» = إصلاح مقترح لم يُطبَّق.

## 1) ملخص تنفيذي

القاعدة SQLite عبر `node:sqlite` (`DatabaseSync`)، ملف واحد للقاعدة الرئيسية، وقاعدة SQLite مستقلة لكل workspace تُحفظ كـBLOB داخل الرئيسية، ونسخ احتياطي بنقل **ملف القاعدة كاملًا** إلى Turso كقطع base64 مع أجيال محفوظة وحماية CAS.

نقاط قوة مؤكدة: WAL مفعّل، `foreign_keys=ON` في `openDb()`، `synchronous=2` (FULL)، مفاتيح عدم تكرار حقيقية (`orders.dedupe_key`، SKU غير الفارغ، `person_code` غير الفارغ في قاعدة جديدة)، سحبات غير قابلة للتعديل/الحذف بـtriggers، نسخ Turso بـ`VACUUM INTO` + sha256 + مؤشر CAS لا يتحرك قبل اكتمال الأجزاء + حفظ جيل التعارض بدل الكتابة فوقه، واختبار النسخ المعزول ناجح كليًا.

العيوب الأهم مؤكدة بالتشغيل: **لا ترحيلات مُصدَّرة ولا ذرّية** (أخطاء `ALTER` تُبتلع، وقاعدة قديمة ناقصة الأعمدة قد تفشل في الفتح أصلًا)، **قيود سلامة شبه غائبة** (FK في 8 جداول فقط من 36، وCHECK في جدولين فقط؛ قيم سالبة/يتيمة/مكررة منطقيًا تُقبل)، **معاملات يدوية هشّة** (`BEGIN` مؤجلة فقط، بلا `busy_timeout`، بلا savepoints، وكتابات مالية متعددة خارج أي معاملة)، و**نسخ كامل عند كل تعديل** بكلفة O(حجم القاعدة) وتخزين يقارب 40× حجمها في Turso.

## 2) ما شُغّل فعليًا (أدلة)

| الفحص | الطريقة | النتيجة |
|---|---|---|
| إنشاء مخطط جديد | `openDb()` على ملف مؤقت + `ensureCrmTables()` + DDL سجل `workspaces` كما في `server.js:50-74` (دون استيراد الخادم) | 36 جدولًا، 492 عمودًا، 46 فهرسًا (24 صريحًا + 22 تلقائيًا من PK/UNIQUE)، 3 triggers، 0 views |
| سلامة | `PRAGMA integrity_check` + `foreign_key_check` | `ok`، ولا انتهاكات FK في القاعدة الجديدة |
| إعادة الفتح | إغلاق ثم `openDb()` + CRM + registry مرة ثانية ومقارنة `sqlite_master` | المخطط مستقر حرفيًا (idempotent) على قاعدة جديدة |
| حجم/خطط استعلام | زرع 30,000 طلب + 30,000 شحنة شركة + 10,000 شحنة + 30,000 حدث (ملف ~15.7MB) ثم `EXPLAIN QUERY PLAN` | انظر §5: مسح كامل (SCAN) في 9 من 14 استعلامًا ممثلًا |
| قيود | مجسّات إدخال/حذف داخل savepoints على بيانات اصطناعية | انظر §6: أغلب القيم الفاسدة قُبلت |
| معاملات | اتصالان على نفس الملف المؤقت + حذف طلب مرتبط بسحب | انظر §7: `database is locked`، وتراجع كامل صحيح عند انتهاك FK |
| قاعدة قديمة | قاعدة دنيا (`users/orders/products` بأعمدة ناقصة) ثم `openDb()` | **فشل الفتح**: `no such column: product` |
| `person_code` مكرر سابق | حذف الفهرس، إدخال تكرار، إعادة فتح | أُعيد الفتح بصمت والفهرس الفريد **غائب** والتكرار باقٍ |
| نسخ/استعادة | `node test/turso-backup.mjs` (mock Hrana، بلا شبكة) | ✅ ناجح: نسخ أول، لا نسخ بلا تغيير، فشل منتصف نسخة لا يدمر السابقة، استعادة، أجيال محفوظة، معاينة سليمة، لقطة pre-restore، رفض نسخة خادم قديمة واستعادة الأحدث |

ملاحظة منهجية: أرقام الجداول/الأعمدة أعلاه لقاعدة **جديدة** بالمسار الكامل (core + CRM + registry). قاعدة الإنتاج الفعلية قد تختلف (أعمدة/فهارس ناقصة بسبب ابتلاع أخطاء الترحيل، §4) — لم تُفحص ولم يُدَّعَ شيء عنها.

## 3) خريطة المخطط (مؤكد)

- `openDb()` وحده (`src/db.js:5-562`) ينشئ **31 جدولًا**. جداول CRM الأربعة (`notifications`, `callback_reminders`, `automation_rules`, `automation_runs`) تأتي فقط من `ensureCrmTables()` في `src/crm.js:17`، وجدول `workspaces` وفهرس `lower(username)` فقط من `ensureWorkspaceRegistry()` في `server.js:49-75`. أي مستهلك يستدعي `openDb()` دون الخطوتين الأخريين يحصل على مخطط ناقص بصمت.
- الجداول الـ36: `users, sessions, revoked_sessions, orders, order_events, shipments, company_shipments, company_paid_shipments, company_webhook_notes, company_shipment_history, company_full_sync_runs, company_full_sync_items, sales_channels, deleted_orders, settings, products, product_variants, product_campaigns, catalog_stats_snapshots, meta_ads_connections, meta_spend_snapshots, payouts, payout_shipments, push_subscriptions, login_attempts, crm_tasks, audit_log, worker_compensation, phone_profiles, worker_account_resets, workspace_subscription, notifications, callback_reminders, automation_rules, automation_runs, workspaces`.
- أعرض الجداول: `company_shipments` ‏56 عمودًا، `orders` ‏42، `payout_shipments` ‏39، `company_paid_shipments` ‏38، `shipments` ‏25، `users` ‏22. حقول لقطة الشحنة نفسها مكررة عبر أربعة جداول، و`raw_json/detail_raw_json/history_raw_json` نصوص خام متوازية — تضخم حجم يضرب مباشرة كلفة النسخ الكامل (§8).
- المال كله `REAL` (عشرات الأعمدة: أسعار/رسوم/مستحقات/سحبات/عمولات). لا أعمدة صحيحة بالسنتيم. التقريب `roundMoney` في التطبيق يخفف، لكن القاعدة نفسها لا تمنع كسورًا أدق من سنتيم ولا قيمًا سالبة (§6).
- JSON محفوظ كنص بلا `json_valid` check: `raw_json` بأنواعه، `sheet_data`، `assigned_products`، `campaigns_json/errors_json/accounts_json`، `names/duplicates/history` في `phone_profiles`، `config` في `automation_rules`.
- لا جدول `STRICT` ولا `WITHOUT ROWID` إطلاقًا؛ التواريخ/الأيام نصوص حرة؛ البوليان `INTEGER` بلا قيد 0/1.
- `AUTOINCREMENT` في أغلب الجداول: يمنع إعادة استعمال المعرفات (مفيد لهوية الجلسات/السجلات) بكلفة جدول `sqlite_sequence` إضافي — مقبول، لا عيب.

### PRAGMAs الفعلية على اتصال `openDb()` (مؤكد بالقياس)

| الإعداد | القيمة | الحكم |
|---|---|---|
| `journal_mode` | `wal` | جيد |
| `foreign_keys` | `1` | جيد — لكن فقط لمن يفتح عبر `openDb()`؛ فتحات `new DatabaseSync` المباشرة في `src/turso-backup.js:204,984` و`server.js:3271` تعمل بـFK مطفأة افتراضيًا |
| `synchronous` | `2` (FULL) | آمن للديمومة، أبطأ كتابة — قرار واعٍ مقبول مع WAL |
| `busy_timeout` | **`0`** | عيب (§7): أي قفل كتابة من اتصال/عملية أخرى = خطأ فوري |
| `user_version` / `application_id` | `0 / 0` | لا إصدار مخطط إطلاقًا (§4) |
| `page_size / encoding / auto_vacuum` | `4096 / UTF-8 / 0` | طبيعي؛ بلا auto_vacuum الملف لا ينكمش إلا بـVACUUM (يحدث ضمنيًا في لقطة النسخ فقط، لا في الملف الحي) |
| `wal_autocheckpoint` | `1000` صفحة | افتراضي |
| `cache_size / mmap_size` | `-2000` ‏(~2MB) / `0` | افتراضي محافظ؛ رفع الكاش مكسب سهل لقاعدة بهذا الحجم |

## 4) الترحيلات (مؤكد — أخطر عيب بنيوي)

1. **لا سجل ترحيلات ولا إصدار مخطط**: `user_version=0`، ولا جدول migrations. الترحيل = `CREATE TABLE IF NOT EXISTS` + 32 موضع `ALTER TABLE` في `src/db.js` (بعضها حلقات على قوائم أعمدة) + مواضع إضافية في `src/orders.js:53,295` و`src/workers.js` و`src/crm.js:19` و`server.js:53-55,83,132-133`، تُنفَّذ عند كل فتح.
2. **ابتلاع الأخطاء**: كل `ALTER` داخل `try { ... } catch { /* موجود */ }`. الخطأ المتوقع الوحيد هو «العمود موجود»، لكن نفس الابتلاع يخفي قفلًا، امتلاء قرص، فساد ملف، أو تعارض نوع — فيكمل الخادم بمخطط ناقص ويفشل لاحقًا في استعلامات بعيدة عن السبب. مؤكد عمليًا: قاعدة فيها `person_code` مكرر أُعيد فتحها بصمت وبقي فهرس `idx_users_person_code` الفريد غائبًا (`src/db.js:561`) والتكرار قائمًا — لا تنبيه ولا إصلاح.
3. **قاعدة قديمة ناقصة قد لا تُفتح أصلًا**: مجسّ القاعدة الدنيا فشل في `openDb()` بـ`no such column: product`، لأن إنشاء فهارس `orders(product/day/status)` (`src/db.js:70-72`) يسبق ترحيلات الأعمدة، و`CREATE TABLE IF NOT EXISTS` لا يضيف أعمدة أساسية ناقصة (`created_at` إلخ ليست في قوائم ALTER). أي قاعدة أقدم من شكل الجدول الحالي أو منقولة جزئيًا = إقلاع فاشل، لا ترحيل.
4. **الترحيل غير ذرّي**: عشرات DDL منفصلة بلا معاملة واحدة؛ انقطاع في المنتصف يترك مخططًا هجينًا لا يعرف أي كود أيَّ شكل هو. (DDL في SQLite معاملاتي أصلًا — الغياب اختيار لا قيد.)
5. **انحراف شكل بين جديد ومُرحَّل**: `CREATE TABLE users` الجديد (`src/db.js:12-30`) يفتقد `phone/password_prompt_seen` اللذين يضيفهما ALTER لاحقًا؛ النتيجة النهائية واحدة اليوم، لكن أي تعديل مستقبلي على أحد المسارين دون الآخر يصنع مخططين مختلفين لاسم واحد. نفس النمط في `orders` وجداول الشركة.
6. إصلاحات بيانات لمرة واحدة بأعلام في `settings` مدمجة في مسار الفتح/الإقلاع (خارج نطاق هذا الفحص تفصيلًا، لكنها تعني أن «فتح القاعدة» ليس عملية قراءة مخطط بريئة).

**توصية**: جدول `schema_migrations(version, applied_at)` + `PRAGMA user_version`، ترحيلات مرقمة داخل معاملة واحدة لكل إصدار، فشل صاخب (لا ابتلاع إلا لفحص وجود عمود صريح عبر `PRAGMA table_info` قبل ALTER)، وفحص مخطط عند الإقلاع يقارن الأعمدة/الفهارس المتوقعة ويُبلغ عن الناقص بدل اكتشافه عند أول استعلام.

## 5) الفهارس وخطط الاستعلام (مؤكد)

الفهارس الصريحة الـ24 موجودة في: `orders(product/day/status/assigned_to_id/worked_by_id)`، `order_events(order_id)`، `product_variants(product_id, sku فريد جزئي)`، `product_campaigns(product_id)`، `payouts(period/payout_date)`، `payout_shipments(payout_id/code)`، `audit_log(created_at)`، `company_shipment_history(code, company_created_at)`، `company_full_sync_items(run_id,status)`، `crm_tasks(status,due_at)`، `worker_account_resets(user_id,reset_at)`، `users(person_code فريد جزئي, lower(username) غير فريد في الرئيسية)`، `notifications(dedupe فريد جزئي, user_id/read_at/created_at)`، `callback_reminders(state,due_at,assignee_id)`، `automation_runs(dedupe فريد جزئي)`.

على 30 ألف طلب/شحنة اصطناعية، خطط `EXPLAIN QUERY PLAN`:

| الاستعلام الممثل (موضعه في الكود) | الخطة |
|---|---|
| `orders WHERE status=? AND day=?` | SEARCH بفهرس `status` فقط، و`day` ترشيح لاحق |
| `orders WHERE phone=?` (بحث/بصمات الهاتف) | **SCAN كامل** |
| `orders WHERE channel_id=?` | **SCAN كامل** |
| `orders WHERE assigned_to_id=? OR worked_by_id=? OR confirmed_by_id=?` (`src/workers.js:847`، `src/crm.js:150`) | **SCAN كامل** — لا فهرس `confirmed_by_id` أصلًا، فانهار استعمال الفهرسين الموجودين |
| `orders WHERE assigned_to_id=? AND status=?` | SEARCH بفهرس الإسناد فقط |
| `company_shipments WHERE status_code=?` (مزامنة/أرباح، مواضع كثيرة) | **SCAN كامل** |
| `company_shipments WHERE recipient_mobile=?` | **SCAN كامل** |
| `shipments WHERE code=?` (`server.js:1302,1682,3018,4082` — مسار webhook/ربط ساخن) | **SCAN كامل** |
| `shipments WHERE status_code='DTR'` (`src/workers.js:240`) | **SCAN كامل** |
| `order_events WHERE type=? AND created_at>=?` (`server.js:3316`) | **SCAN كامل** |
| `sessions WHERE user_id=?` (إبطال جلسات) | **SCAN كامل** |
| `audit_log WHERE created_at>=?` | SEARCH بفهرس `created_at` ✅ |
| `crm_tasks WHERE assignee_id=? OR created_by_id=? ORDER BY due_at` (`server.js:3136`) | **SCAN + TEMP B-TREE** |
| `users WHERE lower(username)=lower(?) AND workspace_id=?` | SEARCH بفهرس `lower(username)`، و`workspace_id` ترشيح لاحق |

لا `sqlite_stat1` (لا `ANALYZE` ولا `PRAGMA optimize` في أي موضع) — المخطط يعمل بلا إحصائيات.

**توصية فهارس** (تُقاس قبل/بعد، وكل فهرس كلفة كتابة + حجم نسخ): `orders(phone, product)` أو عمود مفتاح هاتف مطبّع مفهرس، `orders(status, day, id)`، `orders(channel_id, day)`، `orders(confirmed_by_id)`، `orders(assigned_to_id, status, day)`، `company_shipments(status_code, company_created_at)`، `company_shipments(recipient_mobile)`، `company_shipments(sku)`، `company_shipments(ref_number)`، `shipments(code)` (فريد جزئي `WHERE code<>''` إن كان الكود فريدًا منطقيًا — §6)، `shipments(status_code, order_id)`، `sessions(user_id)`، `sessions(expires_at)`، `revoked_sessions(expires_at)`، `order_events(type, created_at)`، `audit_log(entity, entity_id, created_at)`، `crm_tasks(assignee_id, status, due_at)`، `crm_tasks(order_id)`، `payout_shipments(order_id)`، `company_paid_shipments(payout_id)`، `users(workspace_id, lower(username))` فريدًا (§6). ثم `ANALYZE` دوري.

## 6) القيود وسلامة البيانات (مؤكد بالمجسّات)

### ما يعمل فعلًا
- FK موجودة في **8 جداول فقط**: `sessions→users`، `order_events→orders`، `shipments→orders`، `callback_reminders→orders`، `product_variants→products`، `product_campaigns→products`، `company_full_sync_items→runs` (كلها `ON DELETE CASCADE`)، و`payout_shipments→payouts/orders` (`NO ACTION`). مجسّ جلسة يتيمة رُفض بـFK، وحذف طلب مرتبط بـ`payout_shipments` رُفض وتراجعت المعاملة كاملة (الطلبان بقيا، صفر شواهد حذف) — سلوك صحيح، وإن كان يعني أن طلبًا له تخصيص سحب **لا يمكن حذفه أبدًا** عبر `deleteOrders` ولا رسالة مخصصة لذلك.
- CHECK في **جدولين فقط**: `payouts.amount > 0` و`workspace_subscription.id = 1`. مجسّ سحب بمبلغ 0 رُفض.
- triggers السحبات: تعديل/حذف `payouts` رُفضا برسائل عربية صريحة.
- فريدة: `orders.dedupe_key`، `users.username` (حساس لحالة الأحرف)، `products.sheet_name`، SKU غير الفارغ، `person_code` غير الفارغ (قاعدة جديدة)، `(payout_id, code)`، `(code, history_key)`، dedupe الإشعارات/الأتمتة غير الفارغ. مجسّا تكرار SKU و`person_code` رُفضا.

### ما قُبل وهو فاسد (كلها مؤكدة بالتشغيل)
1. **اسم مستخدم مكرر بحالة أحرف مختلفة في القاعدة الرئيسية**: `Alice` + `alice` قُبلا معًا. فهرس الرئيسية `idx_users_lower_username` غير فريد (`server.js:74`) بينما فهرس المستأجر فريد (`server.js:133`) — عدم اتساق. التطبيق يفحص قبل الإدخال، لكن القاعدة لا تضمن؛ سباق نسختين أو كتابة مباشرة يصنع حسابين يتصادمان في كل بحث `lower(username)`.
2. **مستخدم فاسد كليًا**: `role='superroot'`, `active=99`, `daily_cap=-5`, `assigned_products='not-json'`, `workspace_id=999` (لا FK إلى `workspaces`) — قُبل. ونصوص في أعمدة INTEGER (`active='yes'`, `daily_cap='many'`) قُبلت وبقيت نصوصًا (type affinity بلا STRICT).
3. **طلب فاسد كليًا**: `quantity=-5`, `hour=99`, `price=-100`, `total=999999` غير متسق، `day='not-a-date'`, `status='nonsense'`, هاتف ومنتج فارغان — قُبل. و`quantity='two'` قُبل نصًا.
4. **مراجع يتيمة بلا FK** — ثماني كتابات قُبلت دفعة واحدة: `push_subscriptions.user_id`، `notifications.user_id`، `crm_tasks.assignee_id/order_id`، `worker_compensation.user_id` (بمبلغ ‎-100)، `worker_account_resets.user_id`، `company_paid_shipments.payout_id` (بمبلغ ‎-50)، `orders.assigned_to_id/channel_id`، `company_shipments.attributed_worker_id` — كلها بقيمة 999999 غير الموجودة.
5. **حذف مستخدم يترك يتامى**: trigger الحذف ينظف `sessions` و`push_subscriptions` فقط (مؤكد: 0 و0)، بينما بقي `worker_compensation` و`notifications` وطلبات مسندة (`assigned_to_id` يشير لمحذوف) — إسناد/أرباح/إشعارات معلقة بلا صاحب، وإعادة إنشاء حساب بنفس المعرف قد ترثها.
6. **تكرارات منطقية مقبولة**: `catalog_stats_snapshots` بصفين `product_id=NULL` ونفس `variant_key` (UNIQUE لا يمنع NULL) و`variant_id` يتيم؛ حملة مكررة لنفس المنتج مرتين؛ متغيران بـSKU فارغ (مقصود جزئيًا) مع سعر شراء ومخزون سالبين؛ منتج بسعر/مخزون سالبين؛ شحنتان لطلبين مختلفين بنفس `shipments.code`؛ قناتا بيع متماثلتان برابط غير صالح و`start_row=-10`, `active=99`.
7. **تخصيص سحب سالب**: `payout_shipments.amount=-999`, `shipment_amount=-1000`, `order_id=NULL` — قُبل. حماية السحبات (CHECK + triggers) لا تمتد لجدول تخصيصها، وهو الجدول الذي تُحسب منه الأرباح فعليًا.

**توصية**: قيود تدريجية بعد تنظيف البيانات القائمة وقياسها (إضافتها على بيانات مخالفة تفشل): FK أو فهارس+تنظيف دوري للمراجع اليتيمة بحسب قرار حذف/إبقاء لكل علاقة؛ CHECK للأدوار/الحالات/البوليان/الكميات/الأسعار/المخزون/الساعة؛ `json_valid` على أعمدة JSON؛ فهرس فريد `(workspace_id, lower(username))` في الرئيسية كما في المستأجر؛ مفتاح فريد بديل لقطات الكتالوج يعالج NULL (`COALESCE(product_id,-1)` في فهرس تعبيري)؛ واعتبار أعمدة مال صحيحة بالسنتيم في أي جدول مالي جديد.

## 7) المعاملات والتزامن (مؤكد)

- 14 موضع `db.exec('BEGIN')` في `src/orders.js` (6)، `src/workers.js` (4)، `src/products.js` (1)، `server.js` (3). **صفر** `BEGIN IMMEDIATE` وصفر `SAVEPOINT` في الكود كله. لا مساعد معاملة موحد (`withTransaction`) — كل موضع يدوي.
- **التداخل يفشل**: مجسّ `BEGIN` داخل `BEGIN` أعطى `cannot start a transaction within a transaction`. أي دالة معاملاتية تُستدعى من داخل معاملة أخرى تنهار؛ لا حماية ولا إعادة استعمال. (في مجسّ أولي، `deleteOrders` داخل savepoint فشل لهذا السبب بالضبط.)
- **BEGIN مؤجلة + busy_timeout=0**: مجسّ اتصالين — اتصال بدأ `BEGIN` وقرأ، فكتب اتصال ثانٍ بنجاح، ثم كتابة الاتصال الأول أعطت **`database is locked`** فورًا بلا انتظار. داخل عملية واحدة القفل التسلسلي في `server.js` يخفي هذا غالبًا، لكن أي عملية/نسخة ثانية على نفس الملف (نشر متداخل، أداة صيانة، مستأجر يُفتح بملف مشترك) تصطدم به. `BEGIN IMMEDIATE` + `busy_timeout` (مثلًا 5000ms) هو الإصلاح القياسي.
- **تراجع غير محروس يخفي الخطأ الأصلي**: نمط `catch (e) { db.exec('ROLLBACK'); throw e; }` في `src/orders.js` و`src/products.js` و`server.js` — إن لم تكن معاملة نشطة (فشل BEGIN نفسه، أو commit ضمني سابق) رمى ROLLBACK خطأ `cannot rollback - no transaction is active` (مؤكد بالمجسّ) وحجب السبب الحقيقي. `src/workers.js` يحرسه بـtry داخلي — عدم اتساق.
- **خطة قبل المعاملة (TOCTOU)**: دوال تحسب خطتها ثم تفتح BEGIN: `cleanupDuplicateOrders` (`src/orders.js:462-463`)، `confirmOrderByPhone` ‏(`605-607`)، `fixTodayDuplicateCounts` ‏(`768-769`)، `autoHideCancelledOrders` ‏(`69-70`). بين الحساب والكتابة قد تتغير البيانات (طلب متزامن عبر القفل التسلسلي أقل خطرًا داخل عملية واحدة؛ عبر نسختين خطر حقيقي) فتُطبق خطة قديمة.
- **كتابات متعددة خارج أي معاملة** — أخطرها ماليًا: إنشاء سحب يدوي يُدخل `payouts` ثم يخصص في `allocateManualPayoutShipments` (`server.js:3610-3619`) بلا معاملة؛ فشل في المنتصف يترك سحبًا **غير قابل للحذف/التعديل** (triggers) بتخصيص جزئي. نفس النمط في `recordDetectedCompanyPayout` (`server.js:1485-1500`: سحب + `company_paid_shipments` + `payout_shipments` بلا معاملة)، وفي مزامنة سجل مستخدمي المستأجر (`server.js:80-103`: تحديثات/إدخالات/حذوفات متتابعة بلا معاملة)، وفي `persistActiveWorkspace` (كتابة BLOB ثم مزامنة سجل — قاعدتان، لا ذرّية ممكنة أصلًا، والترتيب الحالي يترك السجل قديمًا عند انقطاع بينهما).
- ما يعمل: `upsertOrders` و`deleteOrders` ودمج المكررات وحفظ منتج وإعادة إسناد العمال كلها داخل معاملة واحدة مع تراجع عند الخطأ (مؤكد بحذف الطلب المرتبط بسحب: لا حذف جزئي ولا شواهد يتيمة).

**توصية**: مساعد واحد `tx(db, fn)` يستعمل `BEGIN IMMEDIATE`، savepoint عند التداخل، rollback محروس لا يحجب الخطأ، و`busy_timeout=5000` في `openDb()`؛ لفّ مساري السحبات ومزامنة السجل به؛ ونقل حساب الخطة داخل المعاملة حيث تُبنى الكتابة عليها.

## 8) النسخ الاحتياطي والاستعادة — Turso (مؤكد)

### التصميم كما هو
- لقطة بـ`VACUUM INTO` لملف مؤقت (`src/turso-backup.js:269-281`)، sha256 + حجم + `dbVersion` من داخل اللقطة.
- تُرفع base64 بقطع 200,000 حرف في جدول `__db_backup_v2`، ويُسجل الجيل في `__db_backup_history` بحارس عدّ أجزاء، ثم يتحرك مؤشر `__db_backup_meta` بـCAS على الجيل/الإصدار السابقين وبشرط اكتمال الأجزاء ووجود history (`686-717`). فشل الأجزاء لا يحرك المؤشر؛ خسارة CAS تحفظ الجيل المحلي في history وتستعيد الأحدث؛ تعارض متفرع يُحفظ كجيل قبل أي استبدال. عقد نتائج fail-closed (`status/action/safeToProceed`).
- الاحتفاظ بآخر **30 جيلًا** (`BACKUP_GENERATIONS_KEPT`)، تنظيف كل 10 دقائق خارج مسار الرد.
- تنزيل جيل يدوي للمعاينة يتحقق sha256/حجم/ترويسة SQLite + `PRAGMA integrity_check` + عدّات جداول (`904-940`) دون لمس الحية. استرجاع يدوي من الواجهة يأخذ لقطة pre-restore أولًا (`server.js:3252`).
- اختبار `test/turso-backup.mjs` المعزول ناجح كليًا (§2) ويغطي: فشل منتصف الرفع، الاستعادة، الأجيال، رفض القديمة، قاعدة فارغة لا تمنع الاستعادة.

### عيوب مؤكدة
1. **نسخ كامل عند كل تعديل**: كل كتابة فعلية ترفع الملف كله قبل إنهاء الرد (`server.js:2683-2688`). و`backupDb()` يرفع `dbVersion` دائمًا قبل النسخ (`server.js:282`) فحتى نسخ بلا تغيير فعلي يغيّر البصمة ويرفع كاملًا. الكلفة O(حجم القاعدة) لكل تعديل، وسقف مهلة النقل 15 ثانية مهما كبر الحجم (`transferTimeoutMs`، `src/turso-backup.js:36-37`) — عند حجم معين يصبح النسخ مستحيلًا بنيويًا لا بطيئًا فقط.
2. **تضخم تخزين**: base64 ‏(+33%) × 30 جيلًا ≈ **40× حجم القاعدة** في Turso، والقاعدة الرئيسية تحمل BLOBs قواعد المستأجرين داخلها فتتضاعف الكلفة مع كل مستأجر. القطع في طلب pipeline واحد: نسخ ذاكرة متعددة (buffer + base64 + JSON) بحجم القاعدة كله.
3. **لا تشفير من جهة العميل**: القطع base64 صريحة لملف القاعدة كاملًا (بيانات زبائن، بصمات كلمات مرور، أسرار إعدادات مشفرة بمفتاح الخادم). وصول Turso = وصول القاعدة كاملة؛ التوكن يجب أن يُعامل كمعادل للقاعدة نفسها (تدوير، أقل صلاحية، فصل بيئات). تشفير المزود عند الراحة غير مُتحقق منه هنا ولا يُدَّعى.
4. **الاستعادة التلقائية بلا فحص سلامة بنيوي**: `restoreRemote`/`tursoRestoreDetailed` يتحققان الحجم/sha256/الترويسة فقط (`283-290`) ثم `renameSync` فوق الحية (`458`, `975`). لا `integrity_check` ولا `foreign_key_check` ولا فحص مخطط قبل التركيب — جيل بصمته مطابقة لكنه فاسد داخليًا أو مخالف FK (كُتب من نسخة معطوبة) يُركَّب كما هو. المعاينة اليدوية تفحص integrity لكن لا FK أيضًا.
5. **لا fsync**: كتابة ملف الاستعادة المؤقت و`renameSync` بلا `fsync` للملف/المجلد (`309`, `458`) — على قرص دائم، انقطاع طاقة قد يترك ملفًا ناقصًا باسم القاعدة. (على Vercel ‏/tmp مؤقت أصلًا والديمومة من Turso؛ العيب يخص النشر بقرص دائم/Docker.)
6. **تسرب أجزاء يتيمة**: التنظيف يحذف أجزاء أجيال موجودة في history فقط (`362-366`)؛ جيل فشل رفعه في المنتصف غير مسجل في history فأجزاؤه لا تُحذف أبدًا. والحذفان (أجزاء ثم history) بلا معاملة: فشل الثاني يترك history يشير لأجزاء محذوفة — جيل يظهر في القائمة ولا يُستعاد. أول تنظيف مؤجل 10 دقائق من إقلاع العملية (`lastPruneAt` يبدأ الآن).
7. **`dbVersion` خارج معاملة التعديل**: يُرفع في غلاف الطلب بعد تنفيذ المعالج (`server.js:2687`) ثم مرة أخرى في `backupDb`. انقطاع بين commit التعديل ورفع الإصدار/النسخ يترك تعديلًا محليًا بإصدار يساوي الأصل، فيُصنَّف «current» ويُتبنّى بلا مقارنة بصمة (`adoptCurrent`) حتى تعديل لاحق. وفشل النسخ بعد تعديل ناجح لا يغيّر رد النجاح للعميل (تنبيه فقط) — الديمومة غير مضمونة رغم رد 2xx.
8. **كشف التعديل بـ`total_changes()`**: يفوّت تغييرات DDL وحدها وكتابات اتصال/عملية أخرى، ويستثني نبضة الحضور عمدًا (`server.js:2683`) فتُنسخ مع تعديل لاحق لا وحدها — مقبول كقرار، لكنه يعني أن «آخر نشاط» قد يضيع مع نسخة العملية.

### قاعدة المستأجر كـBLOB (مؤكد من الكود)
- `persistActiveWorkspace` (`server.js:105-113`): `wal_checkpoint(TRUNCATE)` **ونتيجته تُهمل** — إن كان checkpoint مشغولًا (قارئ مفتوح) قُرئ الملف الرئيسي وحده فقد ينقصه ما في WAL، وحُفظ BLOB قديم/ناقص بصمت. ثم يُكتب BLOB ويُزامَن سجل المستخدمين بلا ذرّية بينهما.
- `activateWorkspace` (`server.js:115-136`): يكتب BLOB فوق ملف المستأجر مباشرة بـ`writeFileSync` (اقتطاع فوري) بلا ملف مؤقت/rename وبلا `integrity_check`/`foreign_key_check` قبل الفتح؛ BLOB فاسد يدمر النسخة المحلية ويُكتشف عند أول استعلام. البصمة المحفوظة في الذاكرة للكشف عن التغيير فقط، لا للتحقق من السلامة.

**توصية**: نسخ تزايدي/صفحات أو نقل القاعدة الحية إلى libSQL نفسه بدل نقل ملف؛ تشفير أجيال من جهة العميل؛ `integrity_check + foreign_key_check` قبل أي تركيب استعادة؛ fsync ملف+مجلد؛ تنظيف أجزاء يتيمة بمسح أجيال غير مسجلة؛ checkpoint يُفحص نتيجته ويُعاد/يُفشل صراحة؛ كتابة ملف مستأجر مؤقت + فحص + rename؛ ورفع سقف مهلة النقل بما يتناسب مع الحجم أو تقسيم الرفع لطلبات متعددة قابلة للاستئناف.

## 9) أولويات إصلاح مقترحة (لم يُطبَّق شيء)

| الأولوية | الإصلاح | الدليل |
|---|---|---|
| P0 | ترحيلات مرقمة ذرّية + فشل صاخب + فحص مخطط عند الإقلاع | §4: فتح قاعدة قديمة فشل، فهرس فريد غاب بصمت |
| P0 | معاملة حول إنشاء/تخصيص السحبات (يدوي وشركة) | §7: سحب غير قابل للحذف بتخصيص جزئي عند فشل منتصف |
| P0 | فحص نتيجة WAL checkpoint قبل حفظ BLOB مستأجر + كتابة مؤقتة/فحص/rename عند التفعيل | §8: BLOB ناقص/فاسد بصمت |
| P1 | `busy_timeout` + `BEGIN IMMEDIATE` + مساعد معاملة بـsavepoints وrollback محروس | §7: `database is locked` فوري، تداخل ينهار |
| P1 | فهرس فريد `(workspace_id, lower(username))` في الرئيسية + قيود CHECK/FK تدريجية بعد تنظيف | §6: تكرار حالة أحرف، يتامى، قيم سالبة مقبولة |
| P1 | `integrity_check + foreign_key_check` قبل تركيب أي استعادة + fsync | §8.4-5 |
| P2 | فهارس §5 المقترحة + `ANALYZE`، بقياس قبل/بعد | §5: SCAN في مسارات ساخنة (webhook code، حالة شركة) |
| P2 | تقليل كلفة النسخ: لا رفع dbVersion بلا تغيير، تنظيف أجزاء يتيمة، مهلة نقل متناسبة، وتقييم نسخ تزايدي/تشفير عميل | §8.1-3,6 |

## 10) حدود هذا الفحص

- لم تُفحص قاعدة الإنتاج ولا Turso الحقيقي ولا أي بيانات حقيقية؛ كل الأرقام من قاعدة اصطناعية جديدة وزرع وهمي، فلا تُعمَّم على حجم/أداء الإنتاج.
- خطط الاستعلام على توزيع بيانات اصطناعي منتظم؛ توزيع الإنتاج قد يغيّر اختيار المخطط، لكن غياب الفهرس نفسه مؤكد من المخطط.
- لم يُشغَّل `npm test` الكامل (smoke يفتح خوادم/منافذ)؛ شُغّل اختبار النسخ المعزول فقط لأنه داخل النطاق وبلا شبكة.
- مجسّات القواعد المؤقتة كانت في `/tmp` وحُذفت بعد التشغيل؛ النتائج ملخصة حرفيًا في هذا التقرير.
