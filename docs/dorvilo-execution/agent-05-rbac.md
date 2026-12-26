# Agent 05 — RBAC Engineer (إعادة بعد 429)

تاريخ الفحص: 2026-12-26

## النطاق والطريقة وحدّ الدليل

- النطاق: صلاحيات `admin` و`confirmation` والأدوار القديمة `shipping`/`viewer`، وكل API حساس ظاهر في `server.js`، مع الملكية على مستوى الطلبية/الشحنة، وتنقية الحقول، وحدود مساحة العمل.
- لم يُعدَّل أي كود مشترك، ولم تُستخدم قاعدة المشروع الحالية أو أي حساب/سر حقيقي. هذا الملف هو المخرج الوحيد داخل المشروع.
- **حدّ مهم:** أول نتيجة أداة في هذه الإعادة فشلت في فحص مخاطر التنفيذ، فلم أُشغّل كود المشروع أو اختباراته في هذه الجولة. الدليل هنا: (1) تتبع ساكن كامل لمسارات API وحرّاسها في اللقطة أدناه، (2) جدول قرار اصطناعي مستقل نُفّذ خارج المشروع من نموذج `PERMISSIONS` المنسوخ يدويًا ونجحت تأكيداته، (3) إحالة إلى تأكيدات `test/smoke.mjs` الموجودة دون ادعاء إعادة تشغيلها. لذلك النتائج «مثبتة من الكود» لا «مثبتة HTTP في هذه الجولة»، ويُستحسن أن يعيد المنسّق تشغيل مصفوفة HTTP معزولة بعد زوال مانع التنفيذ.
- اللقطة عند الكتابة (الملف كان يتغير بعمل متوازٍ أثناء الفحص؛ أُعيد استخراج الحرّاس على اللقطة الأخيرة):
  - `server.js` sha256 `31aeb4ded49c949444cb902044af34e9b51d9065ac087399f75294397c3b3836`
  - `src/auth.js` sha256 `9d428b55f4c308eb30ff8967f2b7daf2242324a018c1ac936aa4322a0b66f7d8`
  - `src/crm.js` sha256 `6c89dba41b80318367870691e4d232594bf734fec298a80c7d7f820c9047da81`
  - `src/workers.js` sha256 `76401cdb7638f00880a2bac0881ff58e0d0c3388a81c9c92215e8d665b7bb626`
- الاستخراج الساكن: 62 مسار API حرفيًا و17 نمط مسار بمعاملات، و75 استدعاء `need(...)`: ‏`admin`×47، `read`×23، `sync`×3، `confirm`×1، `ship`×1، إضافة إلى فحوص دور/ملكية صريحة داخل المسارات.

## الخلاصة

النموذج الأساسي سليم الاتجاه ومفروض خادميًا: دورا عمل فقط، و`admin` وحده للإدارة والمال والمزامنة اليدوية، و`confirmation` مقيد بطلبياته في أغلب المسارات، والأدوار القديمة/المجهولة بلا أي صلاحية عمل. لا يوجد في التتبع مسار حساس بلا حارس يمنح `confirmation` أو legacy إدارة/مالًا مباشرة.

أهم عيب RBAC فعلي هو تسريب مجاميع هاتف عامة لعامل التأكيد عبر `phone_profile` و`crm_risk` وملف الهاتف، رغم وجود خيار نطاق عامل جاهز غير مستعمل في المستدعين. يليه بقاء وصول العامل السابق إلى طلبية أُعيد إسنادها لأنه «عمل عليها/أكّدها» تاريخيًا. الباقي ملاحظات دفاع-في-العمق واتساق.

## نموذج الصلاحيات

من `src/auth.js:4-15` و`server.js` (`need` قرب السطر 2708):

| الصلاحية | admin | confirmation | shipping/viewer/مجهول | بلا جلسة |
|---|---:|---:|---:|---:|
| `read` | نعم | نعم | 403 | 401 |
| `confirm` | نعم | نعم | 403 | 401 |
| `ship` | نعم | نعم | 403 | 401 |
| `sync` | نعم | 403 | 403 | 401 |
| `admin` | نعم | 403 | 403 | 401 |

- `can()` يشترط `user.active` أيضًا؛ الحساب المعطل لا يدخل أصلًا، وجلسة حساب عُطّل/حُذف لا تعود مستخدمًا صالحًا.
- إنشاء عضو بدور غير `admin`/`confirmation` مرفوض `400`، وتغيير دور عضو إلى legacy مرفوض `400`.
- جدول القرار الاصطناعي المستقل أكد: admin يمر في الخمس، confirmation يمر في `read/confirm/ship` فقط، و`shipping/viewer/unknown/inactive-admin` يفشلون في الخمس، وبلا جلسة `401`.

## مصفوفة API الحساسة

الرموز: ✅ مسموح، 🔒 مسموح بنطاق الملكية/الحساب نفسه، ⛔ 403، 👤 عام/بشرطه الخاص.

| المجموعة | admin | confirmation | legacy | ملاحظة دليل |
|---|---:|---:|---:|---|
| `GET /api/health`، `/api/not-found`، `/api/tenant-page` | 👤 | 👤 | 👤 | health يعيد `ok/version` فقط؛ tenant-page يفحص جلسة/مساحة |
| `GET /api/me` | ✅ | ✅ | ✅ حسابه فقط | بلا `need`؛ يعيد `user:null` بلا جلسة |
| `POST /api/setup` | 👤 مرة واحدة | 👤 | 👤 | 409 إن وُجد مستخدم؛ ينشئ admin أول |
| `POST /api/signup`، `GET /api/signup/username-check` | 👤 | 👤 | 👤 | signup ينشئ مساحة جديدة وصاحبها admin |
| `POST /api/login` / `logout` | ✅ | ✅ | ✅ دخول/خروج فقط | `roleIntent` غير المطابق 403؛ بلا intent يدخل legacy ثم يُمنع من العمل |
| `POST /api/webhooks/accuratess` | 👤 بسر | 👤 بسر | 👤 بسر | بلا سر مضبوط 503؛ سر خاطئ 401؛ اختيار workspace بالترويسة/الجسم قبل فحص سرّها |
| `GET /api/subscription` | ✅ | ⛔ | ⛔ | `need('admin')` |
| `GET/PATCH /api/account`، `POST /api/account/password`، `password-prompt/ack` | 🔒 نفسه | 🔒 نفسه | ⛔ | `need('read')`؛ لا معرّف هدف؛ `scope=super` للـadmin فقط؛ تغيير الاسم/البريد بكلمة المرور الحالية |
| Push: `public-key/subscribe/unsubscribe/test` | 🔒 | 🔒 | ⛔ | unsubscribe مقيد بـ`user_id`؛ subscribe يربط endpoint بالمستخدم الحالي |
| `GET /api/bootstrap` | ✅ كامل | 🔒 طلبياته/شحناته | ⛔ | confirmation: بلا payouts/channels/workers، settings/catalog/shipments منقاة، stats فارغة؛ لكن انظر RBAC-01 |
| `GET /api/crm/search` | ✅ | 🔒 طلبياته | ⛔ | orders/companyShipments مقيدة؛ حقول الإسناد محذوفة؛ لكن انظر RBAC-01 |
| `GET /api/orders/:id/phone-profile` | ✅ | 🔒 طلبيته | ⛔ | قائمة orders مقيدة، المجاميع ليست كذلك (RBAC-01) |
| `GET /api/orders/:id/events` | ✅ | 🔒 طلبيته | ⛔ | confirmation: بلا payoutShipments وأحداث سعر/إسناد، وشحنة/تفاصيل منقاة |
| `GET/POST /api/crm/notifications` + `/read` | 🔒 + بث admin | 🔒 إشعاراته فقط | ⛔ | النطاق بالهوية؛ callbacks للمسند إليه |
| `POST /api/presence` | 🔒 | 🔒 | ⛔ | نبضة حسابه |
| `POST /api/orders/bulk-status` | ✅ | 🔒 يفلتر غير طلبياته صامتًا | ⛔ | حالات ما قبل الشحن فقط |
| `PATCH /api/orders/:id` | ✅ | 🔒 طلبيته، بلا `price/delevery/total` | ⛔ | confirmation يستطيع الحالة/الاتصالات/الملاحظات/الكمية/المتغير/المنطقة |
| `POST /api/orders/:id/ship`، `ship-bulk` | ✅ | 🔒 طلبياته | ⛔ | رد confirmation بلا حقول مال الشركة |
| `GET /api/delivery/zones/subzones` | ✅ | ✅ (+رسوم فرعية) | ⛔ | بيانات ثابتة |
| `/api/delivery/products` | ✅ | 🔒 أسماء منتجات طلبياته | ⛔ | بلا كتالوج/مخزون |
| `/api/delivery/shipment?code=` | ✅ أي كود | 🔒 شحنة طلبيته فقط | ⛔ | تفاصيل confirmation منقاة من المال؛ بلا قيد method (RBAC-05) |
| `POST /api/channels/sync-all`، `/api/sync/sheet`، `/api/shipments/refresh` | ✅ يدوي | 🔒 `dueOnly` فقط | ⛔ | يدوي confirmation ‏403؛ الاستحقاق مفروض داخل دوال المزامنة |
| `GET/POST /api/export/csv` | 🔒 محددة فقط | 🔒 POST محددة من طلبياته فقط | ⛔ | GET للـconfirmation ‏403؛ أي طلبية غيره 403 |
| `GET /api/workers/me/earnings` | ⛔ Coming Soon | ⛔ Coming Soon | ⛔ | لا أرقام لأي دور من هذا المسار |
| CRM admin: `customers/tasks(+:id)/audit/team/automation(+:key/run)/finance-discrepancies/telegram/test` | ✅ | ⛔ | ⛔ | كلها `need('admin')` عند الباب |
| `GET/POST /api/admin/db-backups(+preview/restore)` | ✅ workspace 1 فقط | ⛔ | ⛔ | admin مستأجر أيضًا 403؛ restore يحتاج تأكيدًا صريحًا |
| Products: `GET/POST /api/products`، `PATCH/DELETE /:id`، stock للمنتج/المتغير | ✅ | ⛔ | ⛔ | أسعار الشراء/المخزون لا تصل confirmation؛ bootstrap يعطيه أسماء/SKU فقط |
| Apps/Meta: `GET /api/apps`، `POST/PATCH/DELETE /api/apps/meta-ads(/:id)`، `POST /:id/sync` | ✅ | ⛔ | ⛔ | التوكن لا يرجع؛ `tokenSaved` فقط |
| `GET /api/meta/spend` | ✅ | ⛔ حتى `force=1`/custom | ⛔ | فحص confirmation قبل أي سحب/رد إنفاق |
| Payouts: `GET/POST /api/payouts`، `GET /:id` | ✅ | ⛔ | ⛔ | `PATCH/DELETE /:id` ‏403 حتى للـadmin |
| `GET /api/stats` | ✅ | ⛔ | ⛔ | رغم وجود `confirmationStats` غير القابل للوصول |
| `POST /api/orders/bulk-hide`، `bulk-delete`، `DELETE /api/orders/:id` | ✅ | ⛔ | ⛔ | حذف/إخفاء جماعي admin فقط |
| Channels: `GET/POST /api/channels`، `PATCH/DELETE /:id`، `POST /:id/sync` | ✅ | ⛔ | ⛔ | sync المفرد `need('sync')`؛ رابط القناة يخرج للـadmin في GET فقط |
| `POST /api/import/csv` | ✅ | ⛔ | ⛔ | `need('sync')` |
| Delivery admin: `services/dropdowns`، `POST fees`، `GET/POST /api/company/full-sync` | ✅ | ⛔ | ⛔ | fees للـconfirmation ‏403 رغم رسوم subzones الثابتة المسموحة |
| Workers: `GET /api/workers/:id/earnings`، `POST /:id/reset-account`، `POST /api/orders/:id/assign` | ✅ | ⛔ | ⛔ | أرباح/إعادة تعيين/إسناد admin فقط |
| Users: `GET/POST /api/users`، `PATCH/DELETE /api/users/:id` | ✅ | ⛔ | ⛔ | حماية آخر admin ومنع حذف/تعطيل/تخفيض النفس؛ تغيير الدور/التعطيل/كلمة المرور يبطل الجلسات |
| `PUT /api/settings` | ✅ | ⛔ | ⛔ | أسرار التكامل تُشفّر ولا ترجع؛ `serviceAccountPath` لworkspace 1 فقط |

مسارات غير موجودة/طريقة غير مطابقة تسقط إلى `404` في نهاية الموجّه، باستثناء ملاحظات delivery في RBAC-05. واجهة `public/app.js` تخفي العروض حسب الدور، لكن الاعتماد الأمني على حرّاس الخادم أعلاه لا على الإخفاء.

## الملكية وتنقية الحقول — ما يعمل

- `orderBelongsToWorker` (`src/workers.js:194-195`): الطلبية للعامل إن كان `assigned_to_id` أو `worked_by_id` أو `confirmed_by_id` هو. تُستعمل في bootstrap/search/phone-profile/events/PATCH/bulk-status/export/ship/shipment.
- `visibleShipments` يقيد بشحنات طلبياته، و`visibleCompanyShipments` بمرجع طلبياته أو كود شحناته أو `attributed_worker_id` هو.
- `confirmationShipment`/`confirmationShipmentDetail` قائمتا سماح صريحتان بلا سعر/محصّل/مستحق/رسوم/دفع/raw.
- `confirmationSettings` يفرّغ `studies/productWeights/adAccounts/metaApps` ويخفي إعدادات الشركة/Meta؛ `confirmationCatalog` أسماء ومتغيرات وSKU بلا سعر شراء/مخزون.
- إشعارات confirmation لصاحبها بهويته فقط، ولا يرى بث admin/العام ولا يعلّم إشعارات غيره مقروءة (`src/crm.js` نطاق الإشعارات).
- كاش bootstrap مفتاحه workspace+user+role+إصدار+عدّادات، فلا يشارك رد admin مع عامل.
- حدود المستأجر: دور الجلسة يُعاد قراءته من قاعدة workspace، والنطاق الفرعي لغير صاحبه 403، ونسخ القاعدة/Telegram/حساب خدمة Google ومتغيرات تكامل المنصة محصورة بـworkspace 1.

## العيوب والملاحظات

### RBAC-01 — مجاميع هاتف عامة تتسرب لعامل التأكيد (متوسطة)

- **الدليل:** `refreshPhoneProfiles(db, {workerId})` يدعم النطاق صراحة وتعليقه يقول منع تسريب مجاميع/تاريخ غيره (`src/workers.js:738-750`)، لكن لا مستدعي يمرر `workerId`: ‏`attachPhoneProfiles` في `server.js:957`، وphone-profile قرب `server.js:3124`، وbootstrap/search يستعملان `attachPhoneProfiles` ثم `attachOrderRisk(db, ...)` بلا `user` (قرب `server.js:3349` و`3432`) رغم أن `attachOrderRisk` في `src/crm.js:137` لا يقيد مجاميع الهاتف إلا إن مُرّر user confirmation.
- **الأثر:** عامل يرى لرقم في طلبيته: أسماء مرتبطة، total/delivered/returned/cancelled/confirmed/rate/flag/duplicates/lastAt من كل طلبيات الرقم وشحنات شركة غير مرتبطة، و`crm_risk` بمجاميع هاتف/منطقة/منتج عامة. في phone-profile تُفلتر قائمة `orders` فقط وتبقى المجاميع والأسماء عامة. هذا يكسر قاعدة «ما يراه العامل من عمله فقط» وإن لم يكشف مالًا.
- **الإصلاح:** تمرير `{workerId: user.id}` و`user` في bootstrap/search/phone-profile/order-PATCH-response عند confirmation، أو فصل ملخص عام مقصود وموثّق إن كان قرار منتج. اختبار قبول: رقمان/عاملان وطلبية مشتركة الرقم، ولا تتغير مجاميع العامل بطلبية غيره.

### RBAC-02 — إعادة الإسناد لا تلغي وصول العامل السابق (متوسطة/قرار منتج)

- **الدليل:** الملكية تشمل `worked_by_id/confirmed_by_id` التاريخيين، لا `assigned_to_id` الحالي وحده. إعادة الإسناد اليدوية أو إعادة القسمة تغيّر `assigned_to_id` وتبقي worked/confirmed.
- **الأثر:** عامل سابق يبقى يرى الطلبية في bootstrap/search ويستطيع events/phone-profile/export/PATCH/ship ما دام حسابه نشطًا، حتى بعد نقلها لعامل آخر. قد يكون مقصودًا للأرباح/التتبع، لكنه أوسع من «طلبياتي الحالية» ويصعّب سحب الوصول عند نزاع/خطأ.
- **الإصلاح:** فصل نسبة الأرباح عن إذن الوصول: قراءة تاريخية محدودة إن لزم، وتعديل/شحن/تصدير للمسند الحالي (وadmin) فقط، مع اختبار إعادة إسناد.

### RBAC-03 — legacy/مجهول الدور يدخل بنجاح ثم يُمنع من كل عمل (منخفضة)

- **الدليل:** login لا يرفض الدور بحد ذاته؛ بلا `roleIntent` ينجح `shipping/viewer` وأي دور مخزن مجهول، و`/api/me` يعيد الحساب، وكل `need` يرد 403. `createSession` لا يصدر توكنًا موقّعًا إلا لدوري العمل فيعطي legacy توكن جلسة عشوائيًا، بينما مدقق التوكن الموقّع يقبل legacy نظريًا إن وُجد توكن موقّع له. إنشاء/تحويل عضو إلى legacy مرفوض.
- **الأثر:** تجربة «دخول ناجح بلا صلاحيات» ولبس تشغيلي، لا تصعيد صلاحية مثبت.
- **الإصلاح:** ترحيل/تعطيل legacy أو رفض login برسالة صريحة، وحذف قبول legacy من مدقق التوكن بعد جرد الحسابات.

### RBAC-04 — فروع ميتة خلف حرّاس admin خطرها عند أي تخفيف مستقبلي (منخفضة، دفاع في العمق)

- أمثلة: فروع confirmation داخل `crm/customers` و`crm/tasks` و`stats` و`bulk-hide` و`delivery/fees` و`meta/spend` (`refreshedOnly`) و`channels/:id/sync`، وفرع غير-admin في `import/csv`، والأخطر شكليًا فرع نهاية `export/csv` الذي يصدّر الكل لأي دور غير admin/confirmation لو وصل إليه — وهو غير قابل للوصول اليوم لأن `need('read')` يمنع legacy/المجهول وadmin/confirmation يُعالجان قبله.
- **الأثر:** لا تسريب حالي مثبت، لكن تعديل حارس واحد مستقبلًا قد يفعّل سلوكًا قديمًا أوسع دون انتباه.
- **الإصلاح:** حذف الفروع الميتة أو جعل الافتراضي رفضًا صريحًا، خصوصًا export: لا مسار «الكل» احتياطي أبدًا.

### RBAC-05 — مسارات delivery بلا قيد method، وGET يغيّر حالة (منخفضة)

- **الدليل:** كتلة delivery قرب `server.js:4065-4075` تلتقط كل `/api/delivery/*` وأي مسار ينتهي `/ship`؛ ‏`products/services/dropdowns/shipment/zones/subzones` داخلها بلا فحص method، فتعمل بطرق غير GET أيضًا ضمن حرّاسها. ‏`GET /delivery/shipment` يجلب من الشركة ويحفظ تفاصيل/SKU في القاعدة.
- **الأثر:** لا تجاوز دور مثبت (services/dropdowns يعيدان فحص admin، وshipment confirmation مقيد بملكيته)، لكن GET المعدِّل واتساع الالتقاط يخالفان مبدأ أقل صلاحية/طريقة.
- **الإصلاح:** قيد كل مسار فرعي بطريقته، و404 صريح لغير المعروف، ونقل حفظ التفاصيل إلى POST أو توثيقه كقراءة-مع-تخزين مقصودة.

### RBAC-06 — كشف وجود الطلبية من 404 مقابل 403 (منخفضة)

- **الدليل:** events/phone-profile/PATCH/ship يعيدون 404 لغير الموجود و403 لموجود ليس للعامل؛ export يعيد 400 بمعرفات «غير موجودة» قبل فحص الملكية.
- **الأثر:** عامل يستطيع تعداد وجود معرفات طلبيات لا يملكها، دون محتواها.
- **الإصلاح:** رد موحد 404 لغير المملوك/غير الموجود في مسارات العامل، وexport بلا تفصيل معرفات.

### RBAC-07 — قراءات confirmation تُشغّل أتمتة/صيانة نظامية (منخفضة)

- **الدليل:** `GET bootstrap` و`GET crm/notifications` يستدعيان `runCrmAutomations()`، وbootstrap قد يشغّل إخفاءً تلقائيًا وbackfill واكتشاف payout. الأتمتة قد تنشئ مهام/إشعارات وتعيد قسمة طلبيات عامل متوقف، وهي مهدّأة زمنيًا وليست بمعلمات من العامل.
- **الأثر:** دور قراءة يستطيع توقيت آثار نظامية جانبية، لا اختيارها أو توسيعها. مقبول إن كان مقصودًا كمحفز دوري، لكنه ليس RBAC نقيًا.
- **الإصلاح:** مؤقّت/مهمة نظامية مستقلة، أو توثيق أن أي جلسة صالحة محفز أتمتة.

### RBAC-08 — فجوات تدقيق لعمليات admin حساسة (منخفضة)

- **الدليل:** `logAudit` موجود لإضافة عضو وتخصص/تعطيل عامل وإعادة تعيين حسابه وإعادة إسناد وحذف طلبيات وتصدير ورفع شحنة، لكن لا يظهر لحذف عضو، تغيير دور، إعادة تعيين كلمة مرور عضو، `PUT settings`، منتجات/مخزون، قنوات، تطبيقات Meta، payouts، أو استرجاع قاعدة البيانات.
- **الأثر:** admin شرعي أو مخترق يستطيع تغييرات حساسة بلا أثر في سجل التدقيق المعروض.
- **الإصلاح:** تدقيق كل كتابة admin حساسة بلا تسجيل قيم الأسرار، مع actor/entity/قبل-بعد آمن.

### ملاحظات اتساق أصغر

- تعليق قسم account يقول «للمدير فقط» بينما الكود والاختبارات يسمحان confirmation بحسابه؛ السلوك معقول، التعليق مضلل.
- تعليق meta/spend يوحي أن confirmation يستطيع `force` تحديثًا بلا قراءة، بينما الكود الحالي يرد 403 قبل السحب؛ السلوك الحالي أضيق وأسلم.
- `POST /delivery/fees` للـadmin فقط، لكن رسوم subzones الثابتة تصل confirmation؛ إن كانت أسعار الشحن مقصودة للعامل فهذا اتساق منتج لا ثغرة.
- `visibleCompanyShipments` يضيف شحنات `attributed_worker_id` حتى بلا طلبية مملوكة؛ الحقول منقاة من المال لكن بيانات زبون الشحنة تظهر، فيلزم أن تكون النسبة موثوقة ومقصودة.

## تغطية اختبارات موجودة (لم تُعد في هذه الجولة)

`test/smoke.mjs` يتضمن تأكيدات RBAC واسعة، منها: منع confirmation من payouts/channels/products/stats/CRM/Meta/export الكلي/users/apps والمزامنة اليدوية والاستيراد والرسوم والإخفاء/الحذف وتعديل السعر؛ سماحه بحسابه وملاحظة طلبيته وتصدير المحددة ورفع شحنته؛ منع viewer/shipping من التعديل والإحصائيات والمال والمنتجات والمخزون وMeta والقنوات والإعدادات والأعضاء؛ رفض إنشاء shipping/viewer؛ وإبطال جلسة legacy عند الخروج/إعادة التعيين. لا يظهر تأكيد يغطي RBAC-01 (مجاميع هاتف عامل آخر) أو RBAC-02 (وصول بعد إعادة الإسناد).

## أولوية الإصلاح المقترحة

1. RBAC-01: تقييد phone profile/risk بنطاق العامل + اختبار عاملين.
2. RBAC-02: قرار صريح لفصل الأرباح عن وصول ما بعد إعادة الإسناد + اختبار.
3. RBAC-04: حذف فرع export الاحتياطي والفروع الميتة الحساسة.
4. RBAC-03/05/06/07/08: رفض legacy عند الدخول، قيد methods، رد وجود موحد، فصل محفز الأتمتة، وإكمال تدقيق admin.
5. إعادة مصفوفة HTTP معزولة فعليًا (admin/confirmation/shipping/viewer/مجهول/معطل/مستأجر) بعد زوال مانع تنفيذ هذه الجولة، وتسجيل النتائج بلا أسرار.
