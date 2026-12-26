# Version History v281-v288
| Version | Objective | Key bugs/root cause | Commit | Production |
|---|---|---|---|---|
| v281/v282 | tenant links, signup, login UX | invalid vercel.json path-to-regexp, deploy failed | 0ae024c fix | Ready, live 404 verified |
| v283 | username check, personal links | catch-all swallowed /api/* | 0aa5f2a | live verified |
| v284 | login cards | tenant rewrite captured /api/login | ede43d5 | live verified |
| v285 | 20-agent audit, 100 users | see dorvilo-execution/ | adbe685 | live verified 10:32 CET |
| v286 | advanced security, route authz | secrets in code, localStorage token, SSRF, CSRF, rate limits | d0f026b | deployed, then 500 |
| v287 | restore production | APP_SECRET<32 boot refusal | 08d74cf | deployed |
| v288 | frontend source protection | readable app.js 482,627B public, zones.json public | recorded in 12-*.md after push | verified after push |
Tests per version in 13-complete-test-results.md. Remaining problems: 14-*.md.
