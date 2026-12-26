# المعمارية والوحدات الحالية

- Node.js 24، صفر npm dependencies، SQLite محلي، Vercel /tmp مع Turso backup/restore دائم.
- CRM فقط للتأكيد والتوصيل والحسابات — ليس متجرًا؛ لا واجهة متجر/landing منتج/pixel/abandoned-cart.
- وحدات: server.js، api/[...path].js، src/auth.js، db.js، orders.js، crm.js، workers.js، products.js، sheets.js، appscript.js، accuratess.js، meta-ads.js، push.js، turso-backup.js، url-safety.js، deliveryZones.json.
- واجهة: public/index.html، landing/pricing/signup.html، app.js، styles/brand.css، boot/login/bootstrap/signup/pricing scripts خارجية لأجل CSP، sw.js ‏korvex-shell-v286، manifest.
- أدوار خادمية: admin وconfirmation فقط؛ viewer/shipping قديمة تدخل بلا صلاحيات.
- حقائق بيانات: DB حقيقة الطلب، سحب يدخل غير المكرر phone+product أول مرة ولا يعدل قائمًا، test تُتجاهل، ملغاة تخفى بعد 24h، مال/توصيل من Accuratess كما أُرسل، SKU هوية متغير، stock 0 يحجب، مرتجع يعيد stock بعد RCV/RTRN فقط، payouts بلا حذف/تعديل.
- قيود بنيوية: قفل DB متسلسل، نسخ ملف DB كاملًا/Turso، BLOB مستأجرين في الرئيسية، bootstrap غير مرقّم.
