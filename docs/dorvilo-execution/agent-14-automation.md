# الوكيل 14 — Automation / Queue Engineer

**التاريخ:** 2026-12-26  
**النطاق:** `~/workspace/cod-orders-platform`  
**الطريقة:** فحص ثابت للكود + اختبارات اصطناعية معزولة فقط. لم يُعدَّل كود مشترك، ولم تُستخدم بيانات أو حسابات حية، ولا يحتوي هذا التقرير على أسرار.  
**الملفات المفحوصة أساسًا:** `server.js`، `src/*.js`، `public/app.js`، `public/sw.js`، `api/[...path].js`، `vercel.json`، `google-apps-script/Code.gs`، `test/smoke.mjs`، `test/turso-backup.mjs`.

## 1. الحكم التنفيذي

النظام الحالي **ليس Queue/Job system عامًا**. هو تركيبة من:

1. مؤقّتات `setTimeout/setInterval` داخل عملية Node.
2. استطلاع من المتصفح أثناء فتح الواجهة.
3. أقفال وأعلام `running` في ذاكرة العملية.
4. منع تكرار مجالي قوي نسبيًا داخل SQLite: مفاتيح فريدة، `ON CONFLICT`، شواهد حذف، مفاتيح dedupe للإشعارات والأتمتة.
5. حالة قابلة للاستئناف لحالة خاصة واحدة هي `company_full_sync_runs/items`.
6. نسخ Turso بجيل/CAS/history قوي في `src/turso-backup.js`، لكن طبقة الخادم لا تفرض عقد `fail-closed` الذي يعلنه ذلك الملف في أغلب المسارات.

أهم النتائج:

- **لا توجد Vercel Cron Jobs** في `vercel.json`، ولا توجد جداول `job_runs` أو `outbox` أو `webhook_events` أو `idempotency_keys` أو DLQ في الكود المفحوص. الدالة مضبوطة على `maxDuration: 60` فقط (`vercel.json:3-6`). لذلك الجدولة تعتمد على بقاء نسخة الخادم حية أو على متصفح مفتوح؛ تعليقات الكود نفسها تقر باحتمال تجميد نسخة Vercel بعد الرد (`server.js:2655-2657`) وبأن أتمتة CRM تعمل ما دامت النسخة حية (`server.js:2159-2161`).
- **المؤقّتات الخادمية تخدم مساحة العمل الرئيسية عمليًا**، لا كل المستأجرين. قنوات/شركة/Meta تُفعّل `activateMainDb()` أو `workspaceId: 1`، وCRM/auto-hide يمران عبر `syncDbFromTurso()` الذي يعيد التفعيل إلى الرئيسية. المستأجر يعتمد على فتح الواجهة ومسارات `dueOnly`/bootstrap.
- **أخطر فجوة idempotency خارجية:** إنشاء شحنة Accuratess. لا توجد نية/حجز دائم قبل الـmutation، ولا بحث استرداد بـ`refNumber` قبل إعادة المحاولة. timeout غامض أو سباق نسختين قد ينشئ شحنة خارجية مكررة/يتيمة.
- **أخطر فجوة recovery مالية:** كشف payout يعتمد على انتقال `paidToCustomer` أثناء مزامنة واحدة. انقطاع بعد حفظ `paid_to_customer=1` وقبل تسجيل payout قد يجعل الانتقال غير قابل للاكتشاف في المزامنة التالية.
- **Webhook واحد فقط** لشركة التوصيل، بلا event ID/timestamp/ترتيب/سجل أحداث. التكرار آمن جزئيًا في الحالة والملاحظة، لكنه قد يكرر Push، والحدث القديم قد يرجع بالحالة/الملاحظة إلى الوراء، والحدث لشحنة غير موجودة يرد `200` حتى لو لم يُحفظ منه إلا ملاحظة/سبب.
- **الآثار الجانبية الخارجية بعد الكتابة المحلية ليست outbox:** كتابة Sheet، إلحاق طلبية مرفوعة بالSheet، Push، Telegram. الفشل غالبًا `console.warn` أو صمت، ولا توجد إعادة محاولة دائمة أو حالة تسليم قابلة للفحص.
- **لا توجد سياسة retry موحدة:** بعض المسارات تعيد بعد دقيقة بلا backoff، وبعضها ينتظر يومًا بعد أي خطأ تفاصيل، وMeta لديها cooldown انتقائي، والمتصفح يعيد GET فقط. لا jitter ولا `Retry-After` ولا circuit breaker عام.

## 2. خريطة الأعمال الخلفية والمجدولة

| العمل | المشغّل والفاصل | النطاق | منع التداخل | الحالة الدائمة | عند الفشل |
|---|---|---|---|---|---|
| مزامنة شركة التوصيل | فحص كل 60ث، أول تشغيل بعد 45ث؛ الجلب الفعلي عند الاستحقاق كل 5د (`server.js:1531-1538,2033-2050`) | الرئيسية | `companySyncRunning` + قفل DB العام | `companyShipmentsLastSyncAt` بعد نجاح كامل؛ بيانات الشحنات upsert | لا `lastSync` عند فشل القائمة، فيبقى مستحقًا ويُعاد بعد دقيقة بلا backoff |
| قنوات البيع / Sheet | كل 3د، أول تشغيل بعد 30ث؛ الاستحقاق عند ~150ث (`server.js:2097-2139`) | الرئيسية خادميًا؛ المستأجر من الواجهة | `channelSyncRunning` + قفل DB | `sales_channels.last_sync_at/last_result` | يُحدَّث `last_sync_at` حتى عند الخطأ، فتتأجل إعادة due نحو 150ث؛ لا عدّاد محاولات |
| إخفاء الملغاة بعد 24س | كل 15د + الإقلاع + bootstrap maintenance (`server.js:2141-2157,3375-3382`) | الرئيسية بالمؤقّت؛ أي مساحة عند bootstrap | قفل DB | حالة الطلبية نفسها | إعادة طبيعية في الدورة التالية؛ العملية idempotent غالبًا |
| CRM automations | كل 60ث، أول تشغيل بعد 60ث؛ أيضًا bootstrap/notifications/status (`server.js:658-670,2162-2176`) | الرئيسية بالمؤقّت؛ مساحة المستخدم عند الطلب | `lastAutomationAt` داخل العملية + قفل DB للطلب/المؤقّت | `automation_rules/runs`، `notifications`، `callback_reminders` | dedupe يمنع التكرار، لكنه قد يمنع إعادة إجراء فشل بعد تسجيل log |
| Meta Ads | افتراضيًا كل 5د؛ أول تشغيل حتى 45ث (`server.js:2186-2191,2446-2470`) | الرئيسية تلقائيًا؛ يدويًا مساحة الطلب | Promise queue داخل العملية + `metaAutoCycleRunning` | snapshot لكل preset + cooldowns في settings | cooldown للتوكن/الصلاحية 60د ولحد المعدل 30د؛ أخطاء الشبكة بلا cooldown خاص |
| Company full-sync | يدوي من الواجهة على دفعات 25؛ الواجهة تكرر الطلب حتى الاكتمال (`public/app.js:4663-4689`) | مساحة الطلب، admin | `companySyncRunning` داخل العملية + قفل DB لكل طلب | `company_full_sync_runs/items` (`src/db.js:478-496`) | كل عنصر حتى 3 محاولات؛ لا مشغّل خلفي يستأنف وحده |
| نسخ Turso | بعد كل طلب معدِّل قبل إنهاء الرد، وبعد أعمال مؤقّتة غيّرت DB (`server.js:2652-2667`) | قاعدة المنصة الرئيسية وblobs المستأجرين داخلها | قفل DB + coalescing داخل `tursoBackupNow` | أجيال/history/CAS في Turso | النتيجة غالبًا لا تغيّر رد الطلب؛ لا retry job دائم |
| تنظيف أجيال Turso | fire-and-forget بعد نسخ ناجح، بحد مرة/10د داخل العملية (`src/turso-backup.js:359-373`) | Turso | `lastPruneAt` ذاكرة | history | فشل يُسجَّل فقط؛ الأجيال الزائدة تبقى |
| حضور/presence | المتصفح كل 15ث (`public/app.js:1463-1490`) | المستخدم المفتوح | لا قفل خاص؛ طلب API عادي | `last_seen_at` مموّه | صامت؛ النبضة التالية تعوّض |
| مصادر الواجهة | كل 3د + focus/visibility؛ Sheet وشركة وMeta (`public/app.js:6124-6150`) | مساحة المستخدم | `sourcesAutoSyncRunning` في التبويب + due في الخادم | due timestamps في DB | صامت؛ المحاولة التالية بعد 3د أو عند الرجوع |
| Meta polling | كل 60ث + focus/visibility (`public/app.js:6152-6160`) | مساحة المستخدم | `metaBackgroundRunning` في التبويب | snapshot خادمي | يعرض/يبقي خطأ الخلفية؛ لا retry فوري |
| تحديث بيانات الواجهة | كل 5د + رجوع التبويب (`public/app.js:6162-6180`) | مساحة المستخدم | `autoDataRefreshRunning` | لا شيء | صامت؛ الدورة التالية |

### ملاحظات جدولة مهمة

1. **لا scheduler دائم ولا lease موزع.** أعلام مثل `companySyncRunning` (`server.js:1534`) و`channelSyncRunning` (`server.js:2081`) وMeta queue (`server.js:2190-2196`) تمنع التداخل داخل نسخة واحدة فقط. نسختان يمكنهما رؤية العمل مستحقًا وتنفيذه معًا؛ dedupe المحلي يخفف الضرر ولا يلغي الحمل أو Push المكرر.
2. **فحص الاستحقاق قد يقرأ مساحة غير الرئيسية قبل المزامنة.** `runAutomaticCompanySync` يفعّل الرئيسية ثم يفحص due، وهذا سليم. أما `runAutomaticChannelSync` فيفحص `allChannels()` قبل `syncDbFromTurso()` (`server.js:2122-2130`)؛ إن كانت آخر مساحة نشطة مستأجرًا، قد يقرر التخطي أو الدخول بناءً على قنوات المستأجر ثم يزامن الرئيسية. القفل يمنع التوازي داخل العملية، لكنه لا يجعل `db/activeWorkspaceId` حالة محلية لكل مهمة.
3. **حالة عالمية قابلة للتلوث بين المساحات:** `db` و`activeWorkspaceId` و`tenantDb` متغيرات module-level (`server.js:43-48`)، و`lastBootstrapMaintenanceAt` واحد لكل المساحات (`server.js:2476`؛ الاستعمال `server.js:3375-3382`). هذا يجعل أي background task مستقبلي خارج قفل DB خطرًا مباشرًا على عزل المستأجرين.
4. **Meta queue غير محدودة ولا coalescing.** كل preset/custom/connection يدخل Promise chain (`server.js:2192-2196,2442-2443`). لا حد لطول الطابور، ولا دمج لطلبات preset نفسه، ولا أولوية، ولا إلغاء عند انقطاع العميل.
5. **لا توجد مهمة reconciliation دورية** للشحنات اليتيمة، payout المدفوع بلا ربط، Sheet write الفاشل، webhook الناقص، أو full-sync العالق. بعض الفروقات تُحسب عند الطلب في `financeDiscrepancies` (`src/crm.js:173-196`) لكنها لا تُصلح ولا تُجدول.

## 3. القفل العام والاختناق

`acquireDbLock()` سلسلة Promise FIFO داخل العملية (`server.js:297-303`). كل طلب API تقريبًا يمسكها من قبل فحص Turso حتى انتهاء الرد والنسخ (`server.js:2605-2667`)، والمؤقّتات تمسكها أيضًا. Meta وحده يحررها أثناء طلبات Graph ثم يستعيدها للحفظ (`server.js:2288-2310,2395-2432`).

المزايا:

- يحمي تبديل ملف DB واستعادة Turso من استخدام مقبض مغلق.
- يبسّط عزل المستأجرين في نموذج `db` العالمي.
- يمنع سباقات كثيرة داخل نسخة واحدة.

المخاطر:

- **Head-of-line blocking:** مزامنة شركة بكل الصفحات ثم حتى 25 ملاحظة + 25 رسوم + 25 SKU تسلسليًا (`server.js:1568-1800`)، أو قنوات تسلسلية، أو ship-bulk حتى 500 طلبية تسلسليًا (`server.js:4116-4132`)، كلها تحجز بقية API والمؤقّتات.
- مهلات العميل أطول من حد الدالة: الواجهة تنتظر 90ث للكتابة و120ث لشركة/Meta (`public/app.js:826-845,986-995,6131-6132`) بينما Vercel `maxDuration=60`. قد ينقطع التنفيذ خادميًا قبل أن يعلن العميل timeout، مع بقاء نتيجة خارجية غامضة.
- لا timeout لانتظار القفل ولا مقياس queue depth/lock wait.
- إغلاق العميل لا يلغي fetch الخارجي؛ `res.on('close')` لا يحرر القفل إلا إن كان الرد قد انتهى (`server.js:2622-2624`). العمل يستمر حتى مهلاته الداخلية أو قتل الدالة.
- القفل لا يحمي نسخ Vercel المتعددة. الحماية العابرة للنسخ تأتي فقط من Turso CAS عند النسخ، بعد أن يكون العمل الخارجي قد حدث.

## 4. Retries والمهلات وbackoff

| المسار | المهلة | إعادة المحاولة | ملاحظة |
|---|---:|---|---|
| GET الواجهة عبر `apiRetry` | 25ث افتراضيًا | 4 محاولات عند network/429/5xx، انتظار 0.7/1.4/2.1ث (`public/app.js:856-866`) | لا jitter ولا `Retry-After`؛ الكتابات لا تُعاد، وهذا صحيح بلا idempotency key |
| Accuratess | 20ث لكل GraphQL (`src/accuratess.js:24-38`) | login + إعادة query مرة عند unauthenticated؛ لا إعادة mutation (`src/accuratess.js:50-58`) | قرار سليم للـmutation، لكن لا retry للقراءات العابرة |
| Apps Script | 30ث (`src/appscript.js:6-17`) | لا retry داخلي | قناة تعاد بالمؤقّت/الواجهة؛ كتابة Sheet لا تعاد |
| Google Sheets API | 20ث token و20ث طلب (`src/sheets.js:35-68`) | لا retry؛ token cache ذاكرة | لا in-flight dedupe لتجديد token |
| Meta Graph | 20ث لكل صفحة، حتى 20 صفحة/حساب (`server.js:2336-2368`) | لا retry فوري؛ cooldown انتقائي | لا قراءة `Retry-After`؛ 5xx/network يعاد في دورة 5د |
| Web Push | 15ث لكل اشتراك، بالتوازي (`src/push.js:65-80`, `server.js:637-657`) | لا retry | حذف الاشتراك عند 404/410 فقط؛ 429/5xx تضيع |
| Telegram | **لا timeout صريح** (`src/crm.js:104-113`) | لا retry | الاختبار اليدوي ينتظره؛ التنبيهات `void` لكنها قد تبقى معلقة حتى قتل النسخة |
| Turso pipeline | meta 1.5ث، كتابة صغيرة 2.5ث، نقل حتى 15ث (`src/turso-backup.js:35-41,46-75`) | تصنيف retryable؛ استعادة التنزيل تحاول جيلًا أحدث مرة؛ لا loop عام | القوة في CAS/history، لا في retry |
| Company detail enrichment | 20ث/طلب | checked_at/status؛ إعادة عند تغيّر الحالة أو بعد يوم (`server.js:1717-1799`) | خطأ عابر قد يؤجل الاستكمال يومًا إن لم تتغير الحالة |
| Full-sync item | 20ث/تفاصيل، 4 workers داخل batch | حتى attempts<3 (`server.js:1982-2016`) | لا backoff بين المحاولات داخل دفعات الواجهة المتتابعة |

### أنماط فشل متكرر

- **شركة التوصيل:** فشل صفحة متأخرة يترك كتابات الصفحات السابقة ملتزمة جزئيًا، ولا يُحدَّث `lastSync`؛ المؤقّت يعيد من الصفحة الأولى بعد دقيقة. لا transaction شاملة ولا checkpoint صفحات. الإعادة آمنة غالبًا بسبب upsert، لكنها مكلفة وقد تكرر Push/اكتشافات جانبية.
- **القنوات:** خطأ قناة لا يوقف بقية القنوات (`server.js:2101-2115`)، وهذا جيد. لكن لا تمييز بين خطأ دائم (رابط/صلاحية) وعابر؛ الرابط الفاسد يُضرب كل دورة للأبد.
- **Direct Sheet:** `directSheetLastSyncAt` يُكتب بعد النجاح فقط (`server.js:3923-3945`). عند فشل المصدر، لا negative cache؛ كل عميل مفتوح قد يحاول في دورته، والقفل يسرّبها تسلسليًا.
- **CRM:** خطأ في قاعدة مبكرة يوقف بقية القواعد في نفس التشغيل لأن `runAutomations` لا يعزل كل rule بـtry/catch (`src/crm.js:246-322`)، والخادم يلتقط الخطأ كله (`server.js:659-670`). ترتيب القواعد يجعل callback/no-answer/confirmed قبل stuck/low/stale؛ فشل stuck يمنع low/stale في تلك الدورة.
- **Meta:** فشل حساب لا يمسح حملاته القديمة من snapshot (`server.js:2378-2410`)، وهذا استرداد جيد. لكن `lastAttemptAt` يتقدم حتى عند فشل الكل، فيؤجل due التلقائي 5د؛ اليدوي force يتجاوز.

## 5. Webhooks

### الموجود فعليًا

يوجد endpoint واحد: `POST /api/webhooks/accuratess` (`server.js:2938-3027`). لا توجد webhooks واردة أخرى في الكود المفحوص، ولا outbound webhook dispatcher عام. Apps Script وTelegram وPush استدعاءات صادرة مباشرة، لا نظام webhook.

خصائص جيدة:

- سر إلزامي؛ غيابه يعطي 503، وعدم تطابقه 401 (`server.js:2950-2952`).
- توجيه مساحة عمل عبر subdomain أو header/body username، مع 404 لمساحة غير موجودة (`server.js:2942-2949`).
- تحقق نوع/طول للحقول الأساسية (`server.js:2953-2980`).
- ملاحظة/سبب إلغاء لشحنة لم تصل بعد يُحفظان في `company_webhook_notes` بمفتاح code (`src/db.js:432-442`) ويُدمجان عند مزامنة الشركة (`server.js:1539-1553,1715`).
- تحديث حالة الشحنة المحلية لا يكتب ولا يضيف event إن لم يتغير شيء فعليًا (`server.js:1194-1228`).
- إشعار ملاحظة الساعي dedupe بمفتاح code+hash مقتطع من الملاحظة (`src/crm.js:324-335`)، فلا يتكرر Push/Telegram لنفس الملاحظة عادة.

### الفجوات

1. **لا هوية حدث ولا ترتيب:** لا `event_id`، لا timestamp من المرسل، لا sequence/version. الجدول يحتفظ بآخر ملاحظة/سبب فقط لكل code، و`received_at` وقت الوصول لا وقت الحدث. حدث قديم متأخر يستطيع خفض حالة `shipments` أو استبدال ملاحظة أحدث أو سبب إلغاء أحدث (`server.js:2981-3008`).
2. **حالة شحنة غير موجودة لا تُحفظ كاملة:** إن لم توجد `shipments`، لا يُنشأ سجل حالة/مبلغ. `company_webhook_notes.status_code` يُحفظ فقط إن وُجدت ملاحظة أو سبب، و`applyCompanyWebhookNotes` يدمج الملاحظة/السبب فقط لا الحالة/المبلغ. الرد يبقى `200 {ok:true}`، فلا يعرف المرسل أن يعيد لاحقًا. مزامنة الشركة التالية هي شبكة الأمان إن كانت مهيأة وتعمل.
3. **تكرار Push للحالة:** Push لفشل/رجوع يُرسل في كل webhook مطابق، بلا فحص هل تغيرت الحالة أو هل سبق التنبيه (`server.js:3018-3025`). وسم Push نفسه يساعد الجهاز على الاستبدال، لكنه ليس dedupe خادميًا.
4. **لا سجل تدقيق/إعادة تشغيل:** لا payload hash، لا نتيجة معالجة، لا عدد محاولات، لا DLQ. بعد الرد لا يمكن إثبات ما وصل أو إعادة معالجته إلا من آثار جانبية.
5. **المقارنة السرية غير ثابتة الزمن:** `!==` مباشرة (`server.js:2952`). هذه ملاحظة أمنية مجاورة، لكنها تؤثر في قبول webhook؛ الأفضل hash + `timingSafeEqual` مع إبقاء السر خارج السجلات.
6. **لا حماية replay/rate limit خاصة:** السر وحده هو الحاجز. إعادة إرسال payload صحيح قديمة مقبولة كحدث جديد.
7. **`deliveredAmount` يُستخدم delivered وcollected معًا** (`server.js:2984-2988`). إن اختلفا عند الشركة، webhook يطمس الفرق حتى تصححه المزامنة.
8. **المعالجة متزامنة داخل قفل DB العام** ثم نسخ Turso قبل الرد إن تغير شيء. بطء Turso قد يجعل المرسل يعيد الإرسال؛ dedupe الحالي يخفف الحالة/الملاحظة ولا يمنع Push الحالة.

### الحكم

Webhook الحالي **best-effort notification + note preservation**، وليس مصدر حقيقة موثوقًا. مزامنة Accuratess الدورية ضرورية للتصحيح، ويجب ألا يُبنى payout أو قرار مالي نهائي على webhook وحده بصيغته الحالية.

## 6. Idempotency: ما هو قوي وما هو مفقود

### قوي أو مقبول

| العملية | آلية عدم التكرار | الدليل |
|---|---|---|
| إدخال طلبات Sheet/channel/CSV | transaction واحدة؛ dedupe key = row+phone+date+product؛ هوية phone+product؛ fingerprint؛ tombstones للمحذوف؛ insert-only لمسارات Sheet | `src/orders.js:280-324,845-972` |
| حذف الطلبات | tombstone بمفاتيح dedupe/fingerprint/phone-product داخل transaction | `src/orders.js:326-360` |
| شحنة شركة في DB | `code` مفتاح أساسي وupsert؛ تخطي raw_json غير المتغير | `src/db.js:113-143`, `server.js:1588-1621` |
| تاريخ شحنة كامل | `UNIQUE(code,history_key)` وhistory_key hash للمحتوى | `src/db.js:467-476`, `server.js:1820-1845` |
| Full-sync items | PK `(run_id,code)` و`INSERT OR IGNORE` | `src/db.js:488-496`, `server.js:1969-1972` |
| إشعارات/automation | unique partial index على dedupe_key غير الفارغ | `src/crm.js:21-45,82-88,241-245` |
| Callback | صف واحد لكل order وupsert يعيد الجدولة | `src/crm.js:32-36,113-127` |
| Meta snapshot | PK preset وupsert؛ حساب مكرر داخل الدورة يُتخطى | `src/db.js:205-214`, `server.js:2316-2326,2403-2410` |
| Payout links | `company_paid_shipments.code` PK و`UNIQUE(payout_id,code)` وinsert-or-ignore | `src/db.js:260-301`, `server.js:1288-1300,1458-1482` |
| Push subscription | endpoint PK وupsert | `src/db.js:409-417`, `server.js:3043-3048` |
| Turso backup | generation chunks + history guard + CAS على gen/version + hash/size | `src/turso-backup.js:316-357,642-790` |
| Username claim في Turso | claim ID و`ON CONFLICT DO NOTHING`/نتائج idempotent في وحدة Turso | `src/turso-backup.js:1081-1143` |

### مفقود أو جزئي

1. **لا `Idempotency-Key` لأي API كتابة.** البحث في الخادم والواجهة لا يجد إلا `idempotencyKey` المرسل إلى Apps Script (`src/appscript.js:93`). الواجهة محقة في عدم إعادة الكتابات تلقائيًا، لكن timeout بعد تنفيذ الخادم يترك المستخدم أمام إعادة يدوية قد تكرر إنشاءات مثل payout/channel/signup/ship.
2. **إنشاء شحنة Accuratess غير idempotent من طرفنا:** فحص `shipments` المحلي ثم mutation خارجية ثم إدخال محلي (`server.js:1018-1023,1118-1180`). `shipments.order_id UNIQUE` (`src/db.js:90-91`) يحمي DB المحلية فقط. لا reservation قبل mutation، ولا lookup بـ`refNumber=ORD-<id>` عند الغموض، ولا transaction تجمع shipment/company/order/event بعد النجاح.
   - نقطة جيدة: fallback من شكل SKU إلى الشكل العادي لا يحدث إلا عند رفض منتج صريح، لا عند timeout (`src/products.js:349-360`)، وAccuratess لا يعيد mutation عند unauthenticated (`src/accuratess.js:50-58`).
   - لكن إعادة المستخدم بعد timeout، أو نسختان متزامنتان، ما زالتا قادرتين على إنشاء خارجي ثانٍ بنفس ref.
3. **Apps Script append:** العميل يرسل `idempotencyKey=order-<id>-<phone>-<product>` (`src/appscript.js:92-98`)، لكن قالب `google-apps-script/Code.gs` المرفق لا يقرأه ولا يستخدم `LockService` ولا يخزن مفاتيح معالجة؛ كما أنه يفترض JSON في `doPost` بينما `sendOrderToSheet` يرسل form-urlencoded (`google-apps-script/Code.gs:43-80`). قد تكون النسخة المنشورة فعليًا مختلفة، لكن **المستودع لا يثبت idempotency للـappend**.
4. **Sheet update:** كتابة status/calls/notes إلى صف معروف قابلة للإعادة من حيث القيمة، لكن بلا version/sequence؛ كتابتان خارج الترتيب قد تجعلان القديمة آخر ما يظهر. الفشل لا يُحفظ ولا يُعاد (`server.js:3812-3821`).
5. **CRM log-before-action:** في stuck/stale/no-answer يُسجل `automation_runs` قبل إتمام الإجراء أو قبل الإشعار (`src/crm.js:260-320`). إن فشل الإجراء بعد log، يمنع dedupe إعادة المحاولة لنفس المفتاح. هذا مثبت اصطناعيًا أدناه.
6. **Callback notified flag:** الإشعار يُنشأ ثم يُحدَّث `notified_at`، وPush يُرسل فقط إن `created=true` (`src/crm.js:249-256`, `server.js:663-668`). انقطاع بين إنشاء الإشعار وPush يجعل المحاولة التالية ترى `created=false` فلا ترسل Push، رغم بقاء callback مستحقًا في القائمة.
7. **Payout detection:** مفاتيح الربط قوية بعد التسجيل، لكن إنشاء payout وصفوف الربط ليس transaction واحدة (`server.js:1458-1482`). انقطاع في المنتصف قد يترك payout بلا روابط أو يسمح بإنشاء ثانٍ عند إعادة الاكتشاف.
8. **Manual payout/channel/signup:** لا مفتاح عملية من العميل. signup محمي جزئيًا باسم مستخدم فريد وفحص ما بعد Turso (`server.js:2700-2740`)، لكن إعادة طلب بعد نجاح غامض تعطي conflict لا نتيجة العملية الأصلية.

## 7. Recovery بعد الانقطاع

### سيناريوهات مثبتة من الكود

| الانقطاع | النتيجة الحالية | الاسترداد |
|---|---|---|
| أثناء `upsertOrders` | rollback كامل للدفعة | إعادة السحب؛ dedupe يجعلها آمنة |
| بعد إدخال قناة وقبل `last_sync_at` | الطلبات موجودة والقناة ما زالت due | إعادة سحب بلا تكرار phone+product |
| أثناء صفحات شركة التوصيل | كتابات جزئية باقية؛ `lastSync` لا يتقدم | إعادة من البداية؛ upsert يصحح، لكن payout/Push قد يتأثران |
| بعد `paid_to_customer=1` وقبل `recordDetectedCompanyPayout` | الانتقال يختفي من ذاكرة الدورة؛ التالية تراه مدفوعًا أصلًا | لا reconciliation تلقائي؛ `detectStoredCompanyPayoutOnce` مرة واحدة بعلم setting (`server.js:1484-1492,1804`) |
| أثناء `recordDetectedCompanyPayout` | payout وروابطه قد ينفصلان | لا transaction ولا job إصلاح؛ finance discrepancies تكشف بعض الحالات فقط |
| بعد إنشاء شحنة خارجية وقبل حفظها محليًا | شحنة خارجية يتيمة وطلبية ما زالت قابلة للرفع | مزامنة الشركة قد تربط ref/code لاحقًا، لكن إعادة الرفع قبلها قد تكرر |
| بعد حفظ shipment وقبل تحديث order/event | retry يرفض لوجود shipment؛ حالة الطلبية قد لا تصبح مرفوعة | مزامنة الشركة تحدث shipment، ولا توجد مهمة تصلح order/event |
| أثناء full-sync batch | العناصر غير المنتهية تبقى pending/error؛ attempts لا يزيد إلا بعد نتيجة | الواجهة تستأنف؛ لا استئناف خلفي |
| قتل أثناء إنشاء full-sync run/list | run قد يبقى `running` بلا items | batch لاحق قد يكمله فارغًا؛ `restart=true` يُتجاهل ما دام run running موجودًا (`server.js:1955-1980`) |
| بعد CRM log وقبل task/redistribution | dedupe يمنع retry لنفس المفتاح | انتظار تغيّر المفتاح/اليوم أو تدخل يدوي |
| بعد كتابة DB وقبل Sheet/Push/Telegram | الأثر الخارجي قد يضيع أو يصل رغم rollback لاحق من Turso conflict | لا outbox ولا فحص تسليم |
| Turso conflict أثناء رد طلب | المحلي قد يُحفظ كجيل ويُستعاد الأحدث، لكن رد الطلب الأصلي يخرج كما هو غالبًا | لا 409/retry تلقائي في طبقة HTTP |

### Turso: قوة الوحدة وحدود الدمج

وحدة Turso نفسها متقدمة:

- تصنيف current/local-ahead/clean-restore/conflict باستعمال base generation/version/hash (`src/turso-backup.js:240-266,583-640`).
- حفظ المحلي المتعارض كجيل history قبل الاستعادة، وعدم الاستبدال إن فشل الحفظ (`src/turso-backup.js:487-526`).
- تحقق hash/size/integrity قبل تركيب التنزيل، وحارس تغيّر محلي أثناء الاستعادة (`src/turso-backup.js:268-315,375-486`).
- CAS يمنع مؤشرًا قديمًا من الكتابة فوق أحدث، والنتيجة الغامضة تُعلَّم `outcomeUnknown` (`src/turso-backup.js:685-790`).
- الاحتفاظ بآخر 30 جيلًا (`src/turso-backup.js:34,88-95,359-373`).
- عقد صريح: عند conflict/error لا يجوز ادعاء حفظ تعديل الطلب، وعلى الخادم الرد 409/إعادة المحاولة (`src/turso-backup.js:3-20,214-237`).

لكن الدمج في `server.js` لا يفرض العقد:

- `syncDbFromTurso()` يعيد النتيجة، لكن بداية الطلب تتجاهلها وتتابع حتى عند error/conflict (`server.js:252-262,2625-2632`).
- غلاف `res.end` ينتظر `backupDb()` لكنه يتجاهل `result.ok/status` ثم يرسل الرد الأصلي (`server.js:2652-2667`). signup استثناء جيد يفحص النتيجة وبقاء الحساب (`server.js:2720-2735`).
- استرجاع DB الكامل يفحص لقطة ما قبل الاسترجاع، لكنه لا يفحص نجاح نشر النسخة المسترجعة قبل رد `ok:true`؛ يكتفي بعرض `published.action` (`server.js:3208-3245`).
- المؤقّتات تنفذ آثارًا خارجية أثناء المزامنة قبل معرفة نجاح النسخ النهائي؛ Push قد يعلن تغييرًا ثم تستعيد Turso قاعدة لا تحتويه.
- `tursoBackupSoon` موجود لكنه غير مستعمل في `server.js` بحسب البحث؛ المسار الفعلي نسخ متزامن قبل الرد.

**اختبار اصطناعي منفذ:** `node test/turso-backup.mjs` نجح. يغطي نسخًا أول، unchanged، فشل إدخال جزئي، استعادة، أجيالًا، snapshot، ورفض نسخة قديمة. لا يغطي تجاهل الخادم لنتيجة conflict في رد HTTP.

## 8. Observability والتشغيل

الموجود:

- `sales_channels.last_result` و`last_sync_at`.
- `companyShipmentsLastSyncAt` ونتائج refresh اليدوية.
- Meta snapshot: fetched/lastAttempt/errors/accounts + cooldowns.
- `automation_runs` للإجراءات الناجحة/المسجلة، و`audit_log` لبعض الأفعال اليدوية.
- full-sync progress/error items حتى 20.
- إشعار admin عند فشل Turso backup، dedupe كل ساعة/خطأ (`server.js:281-292`).
- `console.warn/error` في المؤقّتات والآثار الجانبية.

المفقود:

- لا `job_runs` موحد: job/workspace/trigger/started/finished/duration/status/attempt/next_retry/error code/counts.
- لا health/readiness endpoint للمجدول، ولا مؤشر آخر نجاح لكل مصدر في مكان واحد.
- لا تنبيه عند توقف قناة/شركة/Meta/CRM لفترة، رغم وجود timestamps جزئية.
- لا مقاييس lock wait، queue depth، webhook lag، outbox age، DLQ count.
- أخطاء المؤقّتات لا تُحفظ دائمًا؛ company/CRM/auto-hide/Meta تذهب إلى console فقط.
- `automation_runs` لا يسجل فشل rule أو تخطيها أو مدتها؛ هو سجل dedupe/إجراء أكثر منه سجل تشغيل.

## 9. ما تثبته الاختبارات الحالية وما لا تثبته

### مثبت جزئيًا في `test/smoke.mjs`

- إعادة استيراد/سحب الطلبات لا تكرر phone+product ولا تعدل الموجود في مسارات insert-only (أمثلة حول `test/smoke.mjs:271,780-810,1825-1840,3075-3085`).
- webhook ملاحظة/سبب لشحنة موجودة في company_shipments يظهر بعد bootstrap (`test/smoke.mjs:2607-2635`). لا يختبر تكرار webhook، ترتيبه، شحنة مجهولة، أو Push مكرر.
- full-sync: صفحات متعددة، دفعات، إعادة تشغيل كاملة بلا تكرار شحنات/history، وحظر worker (`test/smoke.mjs:2675-2735`). لا يختبر قتلًا أثناء list/batch، run عالقًا، attempts=3، أو نسختين متزامنتين.
- CRM automation endpoint/run يعملان ويعيدان count (`test/smoke.mjs:4247-4265`). لا يختبر فشل إجراء بعد log أو عزل rule فاشلة.
- وجود `apiRetry` ومسارات sync في الواجهة يُفحص نصيًا في مواضع متعددة، لا بسلوك شبكة متقطعة.

### اختبار اصطناعي إضافي نفذته في هذه المراجعة

أنشأت DB مؤقتة وشحنة synthetic متعثرة، حذفت `crm_tasks` لمحاكاة فشل الإجراء بعد تسجيل automation log، ثم أعدت إنشاء الجدول وشغلت الأتمتة ثانية. النتيجة:

```json
{"firstError":"no such table: crm_tasks","secondActions":[],"tasks":0,"logs":1}
```

هذا يثبت أن `stuck_shipment_task` قد يُستهلك dedupe key دون إنشاء المهمة ودون retry في التشغيل التالي.

### فجوات اختبار ذات أولوية

1. Webhook duplicate/out-of-order/unknown/replay/workspace routing.
2. Ship timeout بعد إنشاء خارجي، وسباق نسختين، وانقطاع بين الحفظ المحلي وSheet append.
3. Payout crash قبل/أثناء/بعد التسجيل، وإعادة مزامنة.
4. Company sync فشل صفحة أخيرة، وdetail enrichment خطأ عابر.
5. Channel خطأ دائم/عابر وdirect Sheet negative cache.
6. Meta 429 مع `Retry-After`، 5xx، queue coalescing، cooldown عبر نسختين.
7. CRM فشل كل rule على حدة واستمرار بقية القواعد.
8. Turso conflict/error في بداية طلب وبعد كتابة، ورد HTTP المتوقع.
9. Full-sync stale run، list crash، batch kill، attempts exhaustion، restart صريح.
10. Tenant automation دون متصفح مفتوح.

## 10. التصميم المستهدف الأدنى

لا حاجة لاستبدال كل شيء بمنصة queues خارجية فورًا. الحد الأدنى الآمن داخل SQLite/Turso الحالي هو طبقة حالة دائمة صغيرة، مع مشغّل مجدول حقيقي خارج عمر نسخة Vercel.

### 10.1 جداول مقترحة

```text
job_runs(
  id, workspace_id, job_type, dedupe_key, status,
  trigger, attempt, max_attempts, run_after, lease_until, lease_owner,
  started_at, finished_at, last_error_code, last_error,
  counts_json, created_at, updated_at,
  UNIQUE(workspace_id, job_type, dedupe_key)
)

outbox_events(
  id, workspace_id, event_type, aggregate_type, aggregate_id,
  dedupe_key, payload_json, status, attempt, run_after,
  lease_until, lease_owner, last_error, created_at, sent_at,
  UNIQUE(workspace_id, event_type, dedupe_key)
)

webhook_events(
  id, workspace_id, provider, provider_event_id, payload_hash,
  shipment_code, event_at, received_at, status, attempt,
  last_error, processed_at,
  UNIQUE(workspace_id, provider, provider_event_id)
)

idempotency_keys(
  workspace_id, actor_id, route, key, request_hash,
  status, response_status, response_json, resource_type, resource_id,
  created_at, expires_at,
  PRIMARY KEY(workspace_id, actor_id, route, key)
)

shipment_intents(
  order_id PRIMARY KEY, ref_number UNIQUE, status,
  request_hash, external_code, attempt, last_error,
  created_at, updated_at
)
```

إن لم يوفر Accuratess event ID، يكون `provider_event_id` hashًا حتميًا من الحقول الدلالية + زمن الحدث إن وُجد؛ ويبقى فحص الترتيب منفصلًا لأن hash وحده لا يمنع حدثًا قديمًا مختلفًا.

### 10.2 قواعد التنفيذ

- كل مؤقّت يصبح **enqueue due job** لا تنفيذًا مباشرًا. Vercel Cron أو scheduler خارجي ينادي endpoint محميًا كل دقيقة؛ endpoint يطالب بـlease ذريًا ويعالج عددًا محدودًا ضمن مهلة أقل من 60ث.
- lease بـ`UPDATE ... WHERE status IN (...) AND run_after<=now AND (lease_until IS NULL OR lease_until<now)` مع owner token وheartbeat للمهام الطويلة.
- retry: exponential backoff مع jitter، سقف محاولات، تصنيف permanent/transient/ambiguous، واحترام `Retry-After`. بعد السقف: `dead` قابلة للعرض وإعادة التشغيل يدويًا.
- كل rule CRM في transaction أو savepoint مستقلة؛ لا log dedupe نهائي قبل نجاح الإجراء. الأفضل `automation_runs.status=running/done/failed` ومفتاح فريد، مع انتقال ذري.
- Sheet/Push/Telegram عبر outbox يُكتب في نفس transaction مع تغيير DB. المرسل يعيد المحاولة، وكل حدث له dedupe key وpayload version/sequence.
- Webhook: تحقق، خزّن الحدث أولًا، رد سريع، عالج async. طبّق فقط إن كان event_at/sequence أحدث من آخر مطبق للشحنة؛ الحدث المجهول يبقى pending/retry لا `200` ضائعًا دلاليًا.
- Ship: أنشئ `shipment_intent` قبل mutation. عند timeout/غموض، ابحث في Accuratess بـrefNumber/code قبل أي إنشاء جديد؛ إن تعذر الحسم، حالة `ambiguous` للمراجعة لا retry أعمى.
- Payout: اكتشاف وتسجيل payout+links في transaction واحدة، أو جدول `paid_shipment_detections` دائم يُكتب مع upsert الشركة ثم job يسجل payout idempotently. أضف reconciliation للمدفوع بلا `company_paid_shipments`.
- Company sync: checkpoint لكل run/page أو على الأقل تسجيل آخر صفحة ناجحة وعدّادات؛ لا Push نهائي قبل commit/نسخ ناجح أو عبر outbox.
- Meta: coalesce بمفتاح workspace+preset+connection، حد queue، cooldown موزع في DB، و`Retry-After`.
- Turso: فرض عقد fail-closed في HTTP: conflict/error بعد كتابة يعني 409/503 قابلًا لإعادة المحاولة بمفتاح idempotency، لا نجاحًا صامتًا. signup نموذج بداية جيد.
- عزل المستأجر: تمرير workspace context صريح لكل job وعدم الاعتماد على `db/activeWorkspaceId` العالميين أثناء await. إلى أن يحدث ذلك، إبقاء قفل DB وعدم تشغيل jobs متوازية.

### 10.3 ترتيب تنفيذ مقترح

**P0 — منع ضرر مالي/تكرار خارجي**

1. فرض نتيجة Turso في ردود الكتابة والاسترجاع.
2. `shipment_intents` + بحث ref عند الغموض + transaction محلية بعد النجاح.
3. payout detection دائم وtransaction/reconciliation.
4. webhook event store + ترتيب + dedupe Push + pending للمجهول.
5. outbox لSheet append/update على الأقل.

**P1 — جدولة موثوقة**

1. `job_runs` + leases + Cron endpoint + retry/backoff/DLQ.
2. نقل company/channel/CRM/auto-hide/Meta/full-sync resume إلى jobs.
3. تشغيل jobs لكل workspace، لا الرئيسية فقط.
4. عزل فشل CRM rules وإصلاح log-before-action.
5. Meta coalescing/cooldown موزع وTelegram timeout.

**P2 — تشغيل ومراقبة**

1. لوحة/endpoint لآخر نجاح وفشل وDLQ وoutbox age وlock/queue metrics.
2. تنبيهات staleness لكل مصدر.
3. سياسات احتفاظ وتنظيف job/webhook/idempotency records.
4. اختبارات fault injection اصطناعية للسيناريوهات في القسم 9.

## 11. الخلاصة للمنفذ التالي

- لا تبدأ بإضافة مؤقّتات أخرى؛ المشكلة ليست غياب `setInterval` بل غياب **حالة مهمة دائمة وlease وretry/outbox**.
- لا تعتمد على أعلام ذاكرة أو متصفح مفتوح كضمان جدولة.
- لا تعيد mutation خارجية غامضة؛ صالح/ابحث أولًا.
- لا تسجل dedupe نهائيًا قبل نجاح الإجراء.
- لا ترد نجاح HTTP إذا قال Turso إن الكتابة conflict/error.
- حافظ على قواعد المجال الحالية القوية: DB مصدر الحقيقة، Sheet insert-only، phone+product identity، tombstones، SKU وحده للمتغير، وبيانات الشركة كما أرسلتها الشركة.
