# الثغرات المكتشفة وإصلاحاتها

## v285
هوية جلسة مستأجر بعد تغيير كلمة/اسم، كلمة >256 تقفل حسابًا، fallback كوكي/Bearer، CSRF Origin، تعداد توقيت signup، X-Forwarded-For غير موثوق، bulk count كاذب وحالة مخترعة، افتراضيات تكامل قديمة محليًا، مالية فاصلة/سالب/صفر، Code.gs بلا توكن/قفل/idempotency، عزل مساحة 1، Meta paging أصل غريب مع توكن، قفل DB يتسرب بجسم ضخم.

## v286 (عالٍ أولًا)
- عالٍ: روابط Apps Script كاملة واسم Accuratess مضمّنة وتتفعل على Vercel → حذفت، fail-closed من env/إعدادات؛ التاريخ يبقى، التدوير إلزامي.
- عالٍ: APP_SECRET ضعيف وسر واحد للجلسة/التشفير → رفض <32/placeholder، HKDF منفصل، enc2 مع فك enc القديم.
- عالٍ: safeFetch يعيد جسم POST حساسًا عبر redirect أصل مختلف 307/308 → رفض؛ 301/302/303 GET فارغ بلا ترويسات حساسة.
- متوسط-عالٍ SSRF: نطاقات محجوزة/IPv6 mapped/DNS timeout → تصنيف كامل وحجب .local/.internal وغيرها؛ DNS-rebinding TOCTOU باقٍ.
- توكن 14 يومًا في localStorage → كوكي HttpOnly فقط، حذف القديم، Bearer توافق فقط.
- توكن موقّع بلا صف جلسة/بلا jti → jti عشوائي وصف حي إلزامي للجدد، legacy fallback ≤14 يومًا.
- لا حدود معدل signup/username-check/webhook/رش IP → buckets وRetry-After، لكل instance لا عالمية.
- CSRF/content-type على login/signup → رفض Origin غريب وtext/plain ‏415 وSec-Fetch cross-site.
- إكراه أنواع كلمة المرور وكلمات شائعة → strings فقط وسياسة موسعة، scrypt async.
- روابط بلا حق سقوط صامت → 302 دخول / 403 عربي برابط آمن / 404 عربي، محليًا وVercel.
- CSP inline scripts → سكربتات خارجية وscript-src self؛ style unsafe-inline باقٍ.
- تسربات داخل الشركة (هاتف/شحنات زميل/sheet_data) → نطاق العامل فقط وحذف حقول.
- webhook تعداد/تراجع نهائي/توقيت → 401 عام، timing-safe، نهائيات لا ترجع.
- Push سرقة اشتراك وtracking_url javascript: → allowlist/409 وتنظيف HTTPS فقط.
- جسم بطيء يحجب API → جسم قبل القفل، حدود endpoint، طابور 250/30s ثم 503.
- Docker بلا تصليب → read-only، cap_drop ALL، no-new-privileges، healthcheck.

كل إصلاح أمني أعيد استغلاله في test/security-286.mjs ‏71/71. التفاصيل: ../dorvilo-final-readiness/01_SECURITY_REEXPLOIT.md
