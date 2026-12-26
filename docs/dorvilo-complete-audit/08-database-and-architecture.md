# Database & Architecture
Node 24, zero runtime npm dependencies (terser is build-time devDependency v288),
SQLite per tenant + main registry, Turso backup/restore on Vercel /tmp, serial DB
lock, whole-DB copy sync, tenant BLOBs in main DB, bootstrap without pagination
(measured 20,800 orders -> 22MB, ~8s, RSS ~1GB). Frontend: static public/
minified bundle from frontend-src/ via scripts/build-frontend.mjs. Auth: scrypt,
HttpOnly SameSite=Lax cookie, HKDF-separated keys. Weaknesses: serial lock,
external sync holding lock, no app-level backup encryption, no delta bootstrap.
Detail: 08_ARCHITECTURE_MODULES.md.
