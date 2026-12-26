# وكيل 17 — Red Team (إعادة بعد 429): IDOR / XSS / CSRF / SQLi / SSRF محلي / Rate Limit / Session / File Upload / Mass Assignment

- التاريخ: 2026-12-26. النطاق: `~/workspace/cod-orders-platform` فقط، بموافقة صريحة، **معزول/اصطناعي فقط**. لم يُعدَّل أي كود مشترك؛ المخرَج الوحيد هذا الملف. لا أسرار في هذا التقرير (كل كلمات المرور/التوكنات اصطناعية مولّدة محليًا وغير مذكورة).
- العزل: نُسخ `server.js` + `src/` + `public/` + `package.json` إلى مجلدات `/tmp/agent17-*` (بلا `.env`، بلا `app.db` الحقيقية، بلا `.app-secret`)، وشُغّلت خوادم مؤقتة على `127.0.0.1` بمنافذ عشوائية وقواعد SQLite فارغة وبيئة نظيفة (`env` صريحة: `PORT/DB_PATH/APP_SECRET` اصطناعي/`ADMIN_*` اصطناعي فقط — لا Turso/Meta/Telegram/Accuratess/Apps Script/Vercel). كل الحسابات والطلبات والهواتف وهمية. أهداف SSRF الوحيدة مستمع TCP محلي خاص بالاختبار. لا إنتاج، لا متصفح، لا شبكة خارجية.
- بصمات الملفات المختبرة (sha256 أول 16): `server.js=31aeb4ded49c9494`، `src/auth.js=9d428b55f4c308eb`، `src/url-safety.js=67650452c378a8cd`، `public/app.js=a8e95d44a3bc35fe`. ملحوظة: وكلاء آخرون كانوا يعدّلون المشروع بالتوازي؛ أعد التحقق بعد الدمج.
- الحُزم المؤقتة (خارج المشروع): `/tmp/agent17/harness.mjs` (شامل)، `/tmp/agent17/mini.mjs` (SSRF/rate)، `/tmp/agent17/mini2.mjs` + `mini3.mjs` (إثبات DoS).

## الخلاصة التنفيذية

| # | الخطورة | النتيجة |
|---|---|---|
| F1 | **حرجة (P0)** | **DoS غير مصادق دائم**: طلب واحد بجسم >10MB أو Slowloris يسرّب قفل قاعدة البيانات (`dbLock`) فتعلّق **كل** طلبات `/api/*` إلى الأبد حتى إعادة تشغيل العملية، بينما `/api/health` والملفات الثابتة ترد 200 فتخفي العطل. مُثبت 3 مرات ببيئات نظيفة. |
| F2 | عالية (تصميم) | توكن الجلسة (14 يومًا) يُعاد في جسم JSON ويُحفظ في `localStorage` ويُقبل Bearer — أي XSS مستقبلي يسرق جلسة كاملة، وCSP بلا `script-src` لا يخفف. لم يُوجد XSS فعلي في هذا الفحص، لكن أثره مضخّم. |
| F3 | متوسطة | CSRF: الطلبات المصادقة بالكوكي مع `Origin` شرير تُرفض 403 (جيد)، لكن **Login CSRF وSignup CSRF مقبولان** (Origin شرير + `text/plain` أنشأ حساب مستأجر فعليًا 201)، ولا فرض `Content-Type`، وفحص Origin مشروط بوجوده وبثقة `X-Forwarded-Host`. |
| F4 | متوسطة | Rate limit: قفل الدخول لكل (مستخدم+IP) يعمل (8 فشل ← 429)، لكن لا حد لكل IP وحده (رش كلمات مرور بتدوير أسماء)، ولا حد/captcha على signup (3/3 نجحت فورًا)، و`username-check` يكشف taken/available (تعداد)، ولا حد عام على API (60/60). |
| F5 | منخفضة–متوسطة | SSRF محلي **محجوب فعليًا** في كل الصيغ المختبرة بما فيها IPv6-mapped — لكن الحجب جزئيًا بالصدفة (أقواس IPv6 تُفشل `isIP`/DNS فيُرفض fail-closed؛ إصلاح الأقواس وحده دون فحص IPv6 صحيح يفتح الثغرة). ثغرات كامنة: DNS-rebinding TOCTOU، `lookup` بلا مهلة، Meta `paging.next` يُجلب بـBearer بلا فحص أصل. |
| F6 | منخفضة | `tracking_url` من API الشركة يُخزن خامًا ويُعرض `href="${esc(...)}"` — `esc` لا يمنع `javascript:` (يحتاج نقرة + مصدر شركة مخترق/خبيث). `safeTrackingUrl` موجودة في `src/url-safety.js:91` وغير مستخدمة إطلاقًا. |
| — | ناجح | IDOR (عامل/مستأجر)، Mass Assignment، SQLi، تزوير/إبطال الجلسات، Path Traversal، Webhook بلا سر، رفع الملفات (SVG/مزيف/ضخم)، CSV formula injection — كلها صمدت في الاختبارات أدناه. |

---

## F1 — حرجة: تسريب قفل DB = DoS غير مصادق دائم (جسم ضخم / Slowloris)

### الدليل (3 بيئات نظيفة، خوادم محلية مؤقتة)

| التجربة | الطلب المهاجم | النتيجة بعده |
|---|---|---|
| A مصادق | `POST /api/import/csv` بجسم JSON ~11MB | العميل: `ECONNRESET` (لا 413 نظيفة)؛ `GET /api/health` = 200؛ `GET /api/me` مرتين + `POST /api/login` = **timeout 6s كلها** |
| B **غير مصادق** | `POST /api/login` بجسم ~11MB بلا أي توكن | رد 413 في 70ms؛ health=200؛ دخول شرعي بعده = **يعلّق حتى timeout** |
| C Slowloris غير مصادق | socket خام: headers + `Content-Length: 100000` + جسم جزئي، إبقاء 0.6s ثم قطع | أثناء الإبقاء: دخول شرعي timeout 2.5s؛ **بعد قطع socket أيضًا timeout 4s** — لا يتعافى |
| ضابط | JSON مشوّه صغير `{not json` | 400 ثم دخول شرعي 200 — القفل سليم |

هذا أيضًا ما علّق حزمة الاختبار الشاملة نفسها في أول تشغيلين (طلب لاحق بقي in-flight والخادم خامل) حتى شُخّص.

### الجذر (قراءة كود، أرقام أسطر تقريبية وقت الفحص)

1. كل طلب `/api/*` (عدا health/tenant-page/username-check) يمسك قفلًا تسلسليًا واحدًا للعملية كلها قبل قراءة الجسم: `acquireDbLock()` (`server.js:304-309`، بلا مهلة/lease) ثم `readBody(req)` (`server.js:~2662`) — أي قبل المصادقة، فالمهاجم لا يحتاج حسابًا.
2. `readBody` (`server.js:~855`): عند تجاوز 10MB يستدعي `req.destroy()` ويرفض؛ ولا يستمع لـ`aborted`/`close`، فانقطاع العميل أثناء الجسم قد لا يُنهي الوعد أبدًا (Slowloris).
3. تحرير القفل مربوط بـ`res.once('finish', releaseOnce)` و`res.once('close', () => { if (ended) releaseOnce(); })`، وغلاف `res.end` الذي يضبط `ended=true` يُركَّب **بعد** `readBody`. فإذا مات socket أثناء/بسبب قراءة الجسم، لا `finish` ولا `ended` — القفل لا يُحرَّر أبدًا، وكل طلب API لاحق (ومؤقّتات المزامنة) ينتظر خلفه للأبد. على Vercel قد تنجو نسخة دافئة واحدة معطّلة حتى تُستبدل؛ على VPS/محلي التعطل دائم حتى restart، وhealth الأخضر يخدع المراقبة.

### الإصلاح المقترح (لم يُنفَّذ — لا تعديل كود مشترك في هذه المهمة)

- اقرأ الجسم وقيّد حجمه/زمنه **قبل** مسك قفل DB، أو حرّر القفل في `finally` حول المعالج كله مهما كان مسار الخروج.
- `readBody`: مهلة زمنية، استماع `aborted`/`close`/`error`، وعند تجاوز الحد رد 413 ثم أغلق بأدب بدل `req.destroy()` الفوري؛ وارفض مبكرًا بـ`Content-Length` المعلن > الحد.
- قفل بمهلة/lease مع تنبيه، وhealth يفحص القفل فعليًا (أو endpoint جاهزية منفصل).
- اختبار regression: جسم 11MB غير مصادق + Slowloris، ثم دخول شرعي يجب أن ينجح.

## F2 — عالية (تصميم): توكن في localStorage + CSP بلا script-src

- الدليل: `POST /api/login` يرد `sessionToken` في الجسم + كوكي `HttpOnly; SameSite=Lax; Path=/` (بلا `Secure` على http المحلي؛ تُضاف عند `x-forwarded-proto=https`). الواجهة تحفظ التوكن: `localStorage.sessionToken` (`public/app.js:1221,1613,5783` و`public/index.html:224`, `public/signup.html:177`) وترسله `Authorization: Bearer` (`app.js:826-836`). الخادم يقبل الكوكي أو Bearer (`server.js:~876`).
- الأثر: حماية HttpOnly ملغاة عمليًا؛ أي XSS (حالي غير موجود في فحصنا، أو مستقبلي/من محتوى شركة/شيت) يقرأ توكن 14 يومًا ويخرجه. CSP الحالية: `frame-ancestors 'none'; base-uri 'self'; object-src 'none'` فقط — لا `default-src/script-src`، فلا تخفيف. بقية الترويسات جيدة: `X-Content-Type-Options: nosniff`، `X-Frame-Options: DENY`، `Referrer-Policy`، وHSTS عند https/Vercel.
- الإصلاح: كوكي HttpOnly فقط (حذف التوكن من الجسم وlocalStorage وBearer للمتصفح)، أو توكن قصير العمر + refresh بالكوكي؛ CSP صارمة بـnonce/hash بعد جرد السكربتات inline في `index.html`.

## F3 — متوسطة: CSRF جزئي

| الحالة (كوكي عامل، PATCH طلبية يملكها) | النتيجة |
|---|---|
| `Origin: https://evil.example` + JSON | **403** «مصدر غير مطابق» ✔ |
| نفسها + `Content-Type: text/plain` (شكل simple-request) | **403** ✔ (فحص Origin قبل النوع) |
| بلا `Origin` إطلاقًا | 200 (متصفح حديث يرسل Origin في POST، لكن الفحص مشروط بوجوده: `server.js:~2664`) |
| `Origin` شرير + `X-Forwarded-Host: evil.example` مزوّر | 200 — لا يُضبط من cross-site simple request، لكنه خطر إن مرّر البروكسي XFH من العميل؛ قارن بـ`Host` الموثوق فقط |
| Bearer بلا كوكي + Origin شرير | 200 — متوقع (Bearer ليست ambient) |
| **Login CSRF**: `POST /api/login` بـOrigin شرير + text/plain + بيانات صحيحة | **200 + Set-Cookie** |
| **Signup CSRF**: نفس الشكل إلى `/api/signup` | **201 وأُنشئ مستأجر فعلي** |
| مصادق PATCH بـ`text/plain` | 200 — لا فرض Content-Type في `readBody` (يُحلَّل JSON مهما كان النوع) |

`SameSite=Lax` يخفف CSRF الكلاسيكي عبر المواقع في المتصفحات الحديثة، لذا الخطورة متوسطة لا عالية. الإصلاح: فرض `application/json` على كل mutation، رفض Origin الغائب/غير المطابق للطلبات بالكوكي، تطبيق الفحص على login/signup أيضًا، وعدم ثقة `x-forwarded-host` إلا خلف بروكسي موثوق مضبوط.

## F4 — متوسطة: Rate limiting ناقص حول قفل دخول سليم

- 10 دخولات فاشلة لنفس المستخدم+IP: `401×8` ثم `429,429` ✔ (قفل 15 دقيقة بعد 8، `server.js:~2779`). تزوير `X-Forwarded-For` لم يتجاوز القفل (429×3) لأن `TRUST_PROXY` غير مضبوط محليًا — **تحقق من قيمة الإنتاج**: إن ضُبط `TRUST_PROXY=1` أو على Vercel (`IS_VERCEL` يثق XFF في `loginAttemptKey`) دون بروكسي ينقّي XFF، صار تجاوز القفل بتدوير XFF ممكنًا.
- تدوير أسماء مستخدمين (6 أسماء مختلفة، نفس IP): كلها 401 بلا حد — رش كلمات مرور غير محدود عمليًا، وكل محاولة تكلّف scrypt (N=32768) على الخادم (تضخيم CPU؛ يوجد dummy-hash ضد تعداد التوقيت ✔).
- `GET /api/signup/username-check`: يرد `taken`/`available` صراحة (تعداد أسماء/روابط مستأجرين) بلا حد ظاهر.
- 3 signup متتالية: `201,201,201` — لا حد ولا captcha ولا تحقق هاتف/بريد (قرار منتج مذكور في الكود، لكنه سطح إساءة/سبام مستأجرين). 60 طلب `GET /api/me` مصادق: 60/60 في 145ms — لا حد عام (مقبول داخليًا، يُذكر كحقيقة).
- الإصلاح: حد لكل IP (وحد عام) على login/signup/username-check، captcha أو تحقق عند signup، ومراجعة ثقة XFF في الإنتاج.

## F5 — SSRF محلي: محجوب اليوم، هش غدًا

اختُبر `assertSafeOutboundUrl` مباشرة + قناة بيع end-to-end (admin) + Push، ومستمع محلي لم يتلقَّ أي اتصال (0 hits):

| URL | النتيجة |
|---|---|
| `http://127.0.0.1:PORT` | محجوب (https إلزامي) |
| `https://127.0.0.1`, `2130706433`, `0x7f000001`, `0177.0.0.1` (تُطبَّع كلها إلى 127.0.0.1) | محجوب «عنوان محلي/خاص» |
| `https://10.0.0.1`, `169.254.169.254` (metadata), `0.0.0.0`, `localhost`, `user:pass@127.0.0.1` | محجوب |
| `https://[::1]`, `[::ffff:127.0.0.1]`, `[::ffff:7f00:1]`, `[0:0:0:0:0:ffff:127.0.0.1]`, `[::ffff:10.0.0.1]`, `[fe80::1]`, `[febf::1]`, `[fd00::1]`, `[64:ff9b::127.0.0.1]`, `[::]` | محجوب — لكن برسالة «تعذر التحقق من مضيف» (502): `new URL().hostname` يعيد `[::1]` بالأقواس، فـ`isIP('[::1]')=0` و`lookup('[::1]')` يفشل. أي **كل** IPv6 حرفي (حتى العام الشرعي) مرفوض fail-closed |
| قناة `fetchUrl=https://[::ffff:127.0.0.1]:PORT` | أُنشئت القناة 201 لكن sync فشل بالحجب، 0 اتصالات محلية. الحفظ نفسه يقبل أي `https://` (regex فقط في channels/settings) والبوابة عند الجلب |
| Push subscribe بـendpoint localhost ثم test | اشتراك 201 (regex https فقط) لكن الإرسال `sent=0`، 0 hits — قائمة السماح عند الإرسال (`isAllowedPushEndpoint`) تعمل؛ الأفضل رفض عند الاشتراك أيضًا |

كامن (قراءة كود، لم يُختبر حيًا لعدم وجود DNS خارجي في العزل):
- **DNS rebinding TOCTOU**: `assertSafeOutboundUrl` يحلّ DNS ويفحص، ثم `fetch` يحلّ من جديد (`src/url-safety.js:17-51`) — لا تثبيت IP. إعادة التوجيه تُعاد بوابتها وتُجرَّد أسرار Authorization/Cookie عند تغيير الأصل ✔، وحد الحجم/التوجيهات موجود ✔.
- `lookup` بلا مهلة: مضيف بطيء/معلّق يمسك قفل DB (قناة admin) — اربطه بمهلة وبالـAbortSignal.
- `isPrivateIp` نفسه لا يفهم IPv6-mapped/link-local كاملًا (`fe80:` فقط لا `fe80::/10`) — **إن أُصلحت الأقواس وحدها انفتح SSRF**؛ الإصلاحان معًا: جرّد الأقواس + فحص IPv6 كامل (mapped/compatible/ULA/link-local/NAT64) + اختبارات.
- Meta: `paging.next` من رد Graph يُجلب كما هو مع `Authorization: Bearer <token>` (`server.js:~2364`) بلا فحص أصل — يتطلب رد Meta مخترقًا/MITM، لكنه تسريب توكن محتمل؛ قيّده بـ`graph.facebook.com`.
- `serviceAccountPath` في الإعدادات: admin مساحة 1 يستطيع توجيه قراءة ملف محلي (`src/sheets.js:loadServiceAccount`) — المستأجر محجوب صراحة (403) ✔؛ يبقى سطحًا لمدير المنصة وحده، يُذكر للوعي.

## F6 — منخفضة: tracking_url وjavascript:

`tracking_url/trackingUrl` من API شركة التوصيل يُحفظ خامًا (`server.js` مواضع company_shipments/shipments) ويُعرض في 4 مواضع `href="${esc(x.tracking_url)}" target="_blank" rel="noopener"` (`public/app.js:3955,4574,4605,4616`). `esc` يهرب `&<>"'` ولا يفحص scheme، فـ`javascript:...` يبقى قابلًا للنقر. المصدر شركة خارجية لا مستخدم، والنقر مطلوب — منخفضة. الإصلاح سطر واحد: مرّر عبر `safeTrackingUrl` الموجودة أصلًا وغير المستخدمة، عند الحفظ و/أو العرض.

## ما صمد (أدلة)

### IDOR / RBAC / عزل المستأجرين
إعداد: admin + عاملا تأكيد A/B + مستأجر ثانٍ، طلبيات اصطناعية مُسندة A/B.
- عامل A ضد طلبية B: `GET events` 403، `GET phone-profile` 403، `PATCH` 403، `POST export` 403، `bulk-status` 400 (صُفّيت)، `DELETE` 403 — وبقيت طلبية B بلا تغيير (notes فارغة، الحالة كما هي، موجودة).
- عامل A ضد أقسام المدير: users/earnings عامل آخر/payouts/channels/products/crm-audit/crm-customers/settings PUT/users POST/users PATCH/import/db-backups — **كلها 403**.
- Bootstrap العامل: طلبياته فقط، بلا هاتف B، `payouts=[]`، `channels=[]`. بحث CRM بهاتف B: `orders=0` بلا تسريب اسم/هاتف (النطاق في `src/crm.js:searchCrm` يشمل companyShipments أيضًا). ملف هاتف طلبيته: مجاميع مقصورة على المرئي.
- مستأجر B: bootstrap فارغ بلا أي أثر لمساحة 1؛ `PATCH/GET` طلبية مساحة 1 = 404؛ `GET /api/users` يعيد مستخدميه فقط؛ `db-backups` = 403 (لصاحب المنصة فقط).

### Mass Assignment
- Signup مع `role/workspaceId/id/active/person_code` مزروعة: أُنشئ admin **لمساحته الجديدة فقط** (workspaceId=2، كود ADM-001 داخل مساحته) — لا تصعيد لمساحة 1.
- عامل `PATCH /api/account` مع role/workspaceId/person_code/id: بقي `confirmation`، مساحة 1، كوده الأصلي.
- عامل يعدّل طلبيته: حقول المال (price/total) = 403؛ `assigned_to_id/worked_by_id` مزروعة تُجاهل (بقي الإسناد له). `__proto__` في JSON: لا تلوث.

### SQLi
دخول بـ`' OR '1'='1` و`' UNION SELECT...` في الاسم وكلمة المرور: 401 بلا جلسة. بحث CRM وaudit بـ`' OR '1'='1` و`'; DROP TABLE orders;--`: 0 نتائج والخادم حي. معرف طلبية `1 OR 1=1` في المسار: 404. قراءة كود: الاستعلامات parameterized، والتراكيب النصية في SQL من قوائم بيضاء داخلية (أعمدة/جداول ثابتة) لا من إدخال مستخدم؛ LIKE في audit parameterized (وإن بقيت `%/_` wildcards بحثية لا حقنًا).

### XSS / محتوى مخزن
- CSV فيه `<img src=x onerror=alert(1)>` في الاسم والملاحظات: خُزن ورجع حرفيًا في bootstrap لكن بـ`Content-Type: application/json`، والواجهة تعرض عبر `esc()` (236 استعمالًا) و`highlightHtml` يهرب قبل التعليم، و`confirmPopup/toast` يهربان — لم يُوجد sink غير مهرب لحقول المستخدم في فحص static موجّه (بلا متصفح، فلا إثبات DOM تنفيذي؛ يُستكمل بفحص متصفح إن لزم).
- تصدير CSV لمنتج `=2+5+cmd...`: حُيّد بـ`'=2+5` (formula injection ✔). username-check يعكس الإدخال في JSON فقط؛ صفحة 404 للمستأجر لا تعكس `<script>` حرفيًا في HTML.

### Session
- كوكي: HttpOnly + SameSite=Lax + انتهاء 14 يومًا. توكن موقّع مُلاعب بدوره إلى admin بتوقيع قديم: مرفوض (user=null). توكن v2 مزوّر بتوقيع وهمي: مرفوض. بعد logout: Bearer والكوكي كلاهما ميتان (revoked_sessions ✔). تغيير كلمة المرور يبطل جلسات الأجهزة الأخرى (session_epoch ✔). Webhook بلا سر مضبوط: 503 fail-closed ✔.
- Path traversal: `/../server.js` وترميزاته و`/.env` و`/.app-secret`: كلها 404 بلا تسريب كود.

### File upload
لا multipart أصلًا (محاولة `shell.php` multipart إلى import = 400 JSON). الصورة الشخصية data-URI: SVG مرفوض 400، PNG مزيف (HTML bytes) مرفوض بفحص magic، PNG حقيقي 1×1 مقبول، ~533KB مرفوض، polyglot بـmagic PNG + ذيل script قُبل وخُزن data-URI يُعرض بـ`<img src=esc()>` ولا يُقدَّم كملف (خطر عملي شبه معدوم؛ فك ترميز/إعادة ترميز الصورة خادميًا أنظف). CSV >5MB = 413 نظيفة؛ جسم JSON >10MB = انقطاع اتصال + F1.

## أولويات الإصلاح المقترحة

1. **P0**: F1 — تحرير قفل DB في `finally` + قراءة جسم قبل القفل/بمهلة وحد نظيف + regression test (جسم ضخم وSlowloris غير مصادقين ثم دخول شرعي).
2. **P1**: F2 — إخراج التوكن من localStorage/الجسم، CSP بـscript-src. F3 — فرض JSON + Origin على login/signup وكل mutation بالكوكي.
3. **P2**: F4 — حدود IP على auth/signup/username-check + مراجعة ثقة XFF إنتاجيًا. F5 — إصلاح IPv6 (أقواس+فحص كامل معًا) + مهلة DNS + تقييد Meta paging. F6 — `safeTrackingUrl` عند العرض/الحفظ.

## حدود هذا الفحص

- لا متصفح: XSS حُكم عليه من التخزين/النوع/التهريب static، لا من تنفيذ DOM فعلي.
- DNS rebinding وMeta paging وXFF الإنتاجي: قراءة كود فقط (العزل منع شبكة خارجية/إنتاج).
- الكود كان يتحرك بتوازي وكلاء آخرين؛ البصمات أعلاه تثبّت ما اختُبر، وأعد تشغيل F1 تحديدًا بعد الدمج لأنه يمس مسار كل طلب.
