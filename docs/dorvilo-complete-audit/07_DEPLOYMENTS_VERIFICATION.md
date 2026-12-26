# النشر والتحقق

| إصدار | commit | GitHub | Vercel | حي |
|---|---|---|---|---|
| v280 | e2c4ed2 | نعم | Production Ready | نعم |
| v281/v282 أولًا | — | نعم | فشل path-to-regexp | بقي v280 |
| v282 إصلاح | 0ae024c | نعم | Production Ready | 404 وهمي/مجهول |
| v283 | 0aa5f2a | نعم | Production Ready | اسم بشرطات/رابط صحيح/404 |
| v284 | ede43d5 | نعم | Production Ready | دخول مدير وعامل وتابات |
| v285 | adbe685 | نعم | Production Ready | health 285، app.js?v=285 |
| v286 | d0f026b | نعم 2026-12-26 | بانتظار تحقق الأب | بانتظار تحقق الأب |

درس متكرر: commit وحده لا يثبت نشرًا؛ GitHub ثم Vercel Production لنفس commit ثم الحي.
بوابات v286 قبل/مع النشر: APP_SECRET ≥32 في Vercel، تدوير Apps Script وتوكن ≥24، Accuratess username مضبوط، تدوير webhook ≥32 عند أول تغيير. التفاصيل: ../dorvilo-final-readiness/05_DEPLOYMENT_ACTIONS.md
