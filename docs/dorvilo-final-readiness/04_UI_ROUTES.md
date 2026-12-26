# UI والروابط — v286

- محليًا: هبوط/أسعار بشرطات «— DZD/month» بلا أسعار مخترعة، signup بفحص اسم لحظي، بطاقتا دخول عامل/صاحب بزنس، خطأ دخول داخل النموذج.
- روابط: بلا جلسة على محمي → 302 /login؛ عامل على رابط مدير → 403 عربي برابط آمن لصفحته؛ بزنس آخر → 403؛ وهمي/مجهول → 404؛ صحيح → 200. واجهة العامل نفسها تعرض access-denied بدل السقوط الصامت السابق.
- CSP ‏script-src 'self': كل inline scripts استُخرجت إلى boot-route/boot-skeleton/login-early/bootstrap-early/signup/pricing؛ style-src ما زال unsafe-inline لانتشار الأنماط المضمّنة.
- agent16 UI contract + HTTP/UI ناجحان في npm test.
- لم يُتحقق حيًا بعد في هذه الجولة: متصفح فعلي بعد دفع v286 (CSP console، service worker/Push، تابات مدير/عامل، جوال). هذا على الوكيل الأب/المتصفح بعد النشر، ولا يُدّعى هنا.
