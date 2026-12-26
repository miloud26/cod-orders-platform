# Security Audit
Covered with re-exploit after fix (test/security-286.mjs 71/71): auth bypass,
password policy/scrypt, session jti+revocation, cookie-only session (no
localStorage token), CSRF/content-type, XSS/CSP script-src 'self', SQL injection
(parameterized), IDOR/BOLA + tenant isolation 215/215, privilege escalation,
rate limiting/brute force, enumeration (username-check intentional, rate-limited),
webhook timing-safe + terminal-state replay, SSRF/url-safety (DNS-rebinding TOCTOU
residual), push subscription theft, tracking_url sanitization, security headers,
slow-body DoS resilience (isolated). v288: frontend bundle minified/mangled, no
comments/source maps, .map/config 404, zones auth-only; no secrets found in
frontend audit (21 assets). Residuals: public GitHub repo, Bearer compat,
legacy tokens <=14d, per-instance rate limits, no MFA/recovery/invitations,
forced password change not server-enforced. Detail: 06_VULNERABILITIES_AND_FIXES.md,
../dorvilo-final-readiness/01_SECURITY_REEXPLOIT.md.
