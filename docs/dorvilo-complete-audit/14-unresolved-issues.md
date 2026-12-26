# Unresolved Issues Register
| ID | Issue | Severity | Blocking |
|---|---|---|---|
| ISSUE-01 | GitHub repo PUBLIC: original source + history exposed; make private (owner action) | High | YES for source secrecy |
| ISSUE-02 | APP_SECRET short in Vercel; rotation needs migration plan | High | No (warns, runs) |
| ISSUE-03 | Apps Script legacy links in git history; rotate + redeploy Code.gs | High | No |
| ISSUE-04 | DNS-rebinding TOCTOU in safeFetch | Medium | No |
| ISSUE-05 | Rate limits per-instance, Bearer compat, legacy tokens <=14d | Medium | No |
| ISSUE-06 | No MFA/invitations/password recovery; forced change not enforced | Medium | No (current scope) |
| ISSUE-07 | No fine RBAC, billing/entitlements, subscription enforcement | Medium | YES for wide SaaS |
| ISSUE-08 | Bootstrap pagination/delta, serial lock, whole-DB sync | Medium | YES for scale |
| ISSUE-09 | Minification is obfuscation not encryption; JS must ship to browser | Info | No |
| ISSUE-10 | frontend-src local only: tests/build need it; clone cannot rebuild | Medium | No |
| ISSUE-11 | Real business data missing (SKU/prices/stock/campaigns/pricing) | Medium | No |
| ISSUE-12 | 200/500 concurrency, multi-instance, Docker build NOT TESTED | Medium | No |
